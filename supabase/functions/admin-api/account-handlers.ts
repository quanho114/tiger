import type pg from 'pg'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { requireAdminRole } from '../_shared/auth.ts'
import type { AuthActor } from '../_shared/types.ts'
import { AppError } from '../_shared/errors.ts'
import { jsonResponse, parseJsonBody } from '../_shared/request.ts'

const adminRoleSchema = z.enum(['owner', 'manager', 'staff'])

const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  role: adminRoleSchema.default('staff'),
}).strict()

const patchSchema = z.object({
  active: z.boolean().optional(),
  role: adminRoleSchema.optional(),
}).strict().refine((v) => v.active !== undefined || v.role !== undefined, {
  message: 'Cần truyền active hoặc role để cập nhật.',
})

export async function handleAccountRoutes(req: Request, path: string, actor: AuthActor, pool: pg.Pool, auth: SupabaseClient, requestId: string): Promise<Response | null> {
  if (path !== '/accounts' && !/^\/accounts\/[0-9a-f-]+$/i.test(path)) return null
  requireAdminRole(actor, ['owner'])

  if (path === '/accounts' && req.method === 'GET') {
    const result = await pool.query(`SELECT a.user_id AS id, a.display_name AS name, u.email,
      a.role, a.active, u.last_sign_in_at, a.created_at FROM public.admin_profiles a
      JOIN auth.users u ON u.id = a.user_id ORDER BY a.created_at, a.user_id`)
    return jsonResponse({ items: result.rows }, requestId, req, 200, { 'Cache-Control': 'no-store' })
  }
  if (path === '/accounts' && req.method === 'POST') {
    const parsed = createSchema.safeParse(await parseJsonBody(req))
    if (!parsed.success) throw AppError.validation('Tên tối thiểu 2 ký tự, email hợp lệ và mật khẩu tối thiểu 12 ký tự.')
    const { name, email, password, role } = parsed.data
    const { data, error } = await auth.auth.admin.createUser({ email, password, email_confirm: true })
    if (error || !data.user) throw AppError.validation('Không thể tạo tài khoản. Kiểm tra email và yêu cầu mật khẩu.')
    try {
      await pool.query(`WITH inserted AS (
        INSERT INTO public.admin_profiles (user_id, display_name, role) VALUES ($1, $2, $3) RETURNING id
      ) INSERT INTO public.audit_logs (admin_id, actor_kind, action, entity_type, entity_id, metadata)
        SELECT $4, 'admin', 'create_admin_account', 'admin_profiles', id::text, $5::jsonb FROM inserted`,
        [data.user.id, name, role, actor.userId, JSON.stringify({ role })])
    } catch (err) {
      await auth.auth.admin.deleteUser(data.user.id)
      throw err
    }
    return jsonResponse({ id: data.user.id, role }, requestId, req, 201, { 'Cache-Control': 'no-store' })
  }
  if (path !== '/accounts' && req.method === 'PATCH') {
    const id = path.split('/')[2]
    if (!z.string().uuid().safeParse(id).success) throw AppError.validation()
    const parsed = patchSchema.safeParse(await parseJsonBody(req))
    if (!parsed.success) throw AppError.validation()
    if (id === actor.userId && parsed.data.active === false) {
      throw AppError.forbidden('Không thể tự khóa tài khoản đang sử dụng.')
    }
    if (id === actor.userId && parsed.data.role && parsed.data.role !== 'owner') {
      throw AppError.forbidden('Không thể tự hạ quyền chủ quản trị của chính mình.')
    }
    let updatedActive = false
    let updatedRole = 'staff'
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      // Serialize account changes and recheck the caller after acquiring the lock.
      await client.query('LOCK TABLE public.admin_profiles IN SHARE ROW EXCLUSIVE MODE')
      const caller = await client.query('SELECT active, role FROM public.admin_profiles WHERE user_id = $1', [actor.userId])
      if (!caller.rows[0]?.active || caller.rows[0]?.role !== 'owner') throw AppError.forbidden()

      const targetRes = await client.query('SELECT active, role FROM public.admin_profiles WHERE user_id = $1', [id])
      if (!targetRes.rowCount) throw AppError.notFound()
      const current = targetRes.rows[0] as { active: boolean; role: string }
      const nextActive = parsed.data.active ?? current.active
      const nextRole = parsed.data.role ?? current.role

      // Never allow locking or demoting the last active owner.
      if (current.role === 'owner' && current.active && (!nextActive || nextRole !== 'owner')) {
        const otherOwners = await client.query(
          `SELECT count(*)::int AS cnt FROM public.admin_profiles WHERE role = 'owner' AND active = true AND user_id <> $1`,
          [id]
        )
        if (otherOwners.rows[0].cnt === 0) {
          throw AppError.forbidden('Không thể khóa hoặc hạ quyền chủ quản trị hoạt động cuối cùng.')
        }
      }

      const result = await client.query(
        'UPDATE public.admin_profiles SET active = $2, role = $3 WHERE user_id = $1 RETURNING user_id, active, role',
        [id, nextActive, nextRole]
      )
      updatedActive = result.rows[0].active
      updatedRole = result.rows[0].role
      await client.query(`INSERT INTO public.audit_logs (admin_id, actor_kind, action, entity_type, entity_id, metadata)
        VALUES ($1, 'admin', 'update_admin_access', 'admin_profiles', $2, $3::jsonb)`,
        [actor.userId, id, JSON.stringify({ active: updatedActive, role: updatedRole })])
      await client.query('COMMIT')
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally { client.release() }

    // Revoke / restore Supabase Auth login capability when admin active status changes.
    if (parsed.data.active !== undefined && auth?.auth?.admin?.updateUserById) {
      await auth.auth.admin
        .updateUserById(id, { ban_duration: updatedActive ? 'none' : '876000h' })
        .catch(() => {})
    }

    return jsonResponse({ id, active: updatedActive, role: updatedRole }, requestId, req, 200, { 'Cache-Control': 'no-store' })
  }
  return null
}
