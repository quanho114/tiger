import { jsonResponse, parseJsonBody } from '../_shared/request.ts'
import { AppError } from '../_shared/errors.ts'
import { requireAdminRole } from '../_shared/auth.ts'
import { isProductionRuntime } from '../_shared/environment.ts'
import { processDeletionRetries } from '../_shared/account-deletion-worker.ts'
import type { RouteContext } from './context.ts'

export async function handleRetentionRoutes({
  req,
  path,
  actor,
  pool,
  supabaseAdmin,
  requestId,
}: RouteContext): Promise<Response | null> {
  // --------------------------------------------------------------------------
  // RETENTION CLEANUP ENDPOINTS (Task T19, Invariants V23 / D04)
  // --------------------------------------------------------------------------

  // GET /retention/dry-run - Reports count of expired records eligible for purge
  if (path === '/retention/dry-run' && req.method === 'GET') {
    requireAdminRole(actor, ['owner'])
    const res = await pool.query(`SELECT public.run_retention_cleanup(true) as result`)
    const sessions = await pool.query('SELECT count(*)::integer AS count FROM public.concierge_v2_sessions WHERE expires_at <= now()')
    return jsonResponse({ ...res.rows[0].result, concierge_sessions_purged: sessions.rows[0].count }, requestId, req, 200, {
      'Cache-Control': 'no-store',
    })
  }

  // POST /retention/retry-deletions - Retries pending/failed Auth deletions (F05 Remediation)
  if (
    (path === '/retention/retry-deletions' || path === '/account-deletions/retry') &&
    req.method === 'POST'
  ) {
    requireAdminRole(actor, ['owner'])
    const rawBody =
      (await parseJsonBody<Record<string, unknown>>(req).catch(
        () => ({}) as Record<string, unknown>
      )) || {}
    const rawLimit = rawBody.limit !== undefined ? Number(rawBody.limit) : 50
    const rawMaxRetries = rawBody.max_retries !== undefined ? Number(rawBody.max_retries) : 5
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 500) {
      throw AppError.validation('limit phải là số nguyên từ 1 đến 500')
    }
    if (!Number.isInteger(rawMaxRetries) || rawMaxRetries < 1 || rawMaxRetries > 20) {
      throw AppError.validation('max_retries phải là số nguyên từ 1 đến 20')
    }

    const retryReport = await processDeletionRetries(pool, supabaseAdmin, {
      limit: rawLimit,
      maxRetries: rawMaxRetries,
    })

    const isSystemActor = actor.userId === '00000000-0000-0000-0000-000000000000'
    await pool
      .query(
        `INSERT INTO public.audit_logs (admin_id, actor_kind, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'retention_retry_deletions', 'account_deletion_jobs', 'batch', $3::jsonb)`,
        [
          isSystemActor ? null : actor.userId,
          isSystemActor ? 'system' : 'admin',
          JSON.stringify({ limit: rawLimit, max_retries: rawMaxRetries }),
        ]
      )
      .catch(() => {})

    return jsonResponse(retryReport, requestId, req, 200, {
      'Cache-Control': 'no-store',
    })
  }

  // POST /retention/run - Executes destructive cleanup with D04 safeguards and retries pending deletions
  if (path === '/retention/run' && req.method === 'POST') {
    requireAdminRole(actor, ['owner'])
    const isProduction = isProductionRuntime()
    const rawBody = (await parseJsonBody<Record<string, unknown>>(req).catch(() => ({}))) || {}
    const body = rawBody as Record<string, unknown>
    const confirmProd = body.confirm_production_cleanup === true

    if (isProduction && !confirmProd) {
      throw new AppError(
        'PRODUCTION_CLEANUP_DISABLED',
        'Chính sách lưu trữ D04 chưa được xác nhận chính thức cho môi trường Production. Cần confirm_production_cleanup: true để thực hiện.',
        403
      )
    }

    const res = await pool.query(`SELECT public.run_retention_cleanup(false) as result`)
    const sessions = await pool.query('DELETE FROM public.concierge_v2_sessions WHERE expires_at <= now()')
    await pool.query('DELETE FROM public.concierge_turn_leases WHERE expires_at <= now()').catch(() => {})
    const retryReport = await processDeletionRetries(pool, supabaseAdmin)
    const combined = {
      ...res.rows[0].result,
      concierge_sessions_purged: sessions.rowCount ?? 0,
      deletion_retries: retryReport,
    }

    const isSystemActor = actor.userId === '00000000-0000-0000-0000-000000000000'
    await pool
      .query(
        `INSERT INTO public.audit_logs (admin_id, actor_kind, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'retention_run', 'retention', 'cleanup', $3::jsonb)`,
        [
          isSystemActor ? null : actor.userId,
          isSystemActor ? 'system' : 'admin',
          JSON.stringify({
            concierge_sessions_purged: sessions.rowCount ?? 0,
            confirm_production_cleanup: confirmProd,
          }),
        ]
      )
      .catch(() => {})

    return jsonResponse(combined, requestId, req, 200, {
      'Cache-Control': 'no-store',
    })
  }

  return null
}
