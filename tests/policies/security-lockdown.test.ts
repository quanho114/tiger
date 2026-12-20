import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import pg from 'pg'
import { FIXTURE_USERS, seedFixtureUsers } from '../fixtures/auth-users.js'

const { Pool } = pg

const connectionString =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

describe('Security Lockdown — RPC Execution, Server-Only Tables & Column Boundaries', () => {
  let pool: pg.Pool
  let publishedMenuItemId: string

  beforeAll(async () => {
    pool = new Pool({ connectionString })
    await seedFixtureUsers(pool)
    const itemRes = await pool.query(
      'SELECT id FROM public.menu_items WHERE published = true ORDER BY id ASC LIMIT 1'
    )
    publishedMenuItemId = itemRes.rows[0].id
  })

  afterAll(async () => {
    await pool.query(
      'UPDATE public.customer_profiles SET deletion_requested_at = NULL, avatar_url = NULL WHERE user_id = $1',
      [FIXTURE_USERS.customerB.id]
    )
    await pool.query('DELETE FROM public.customer_addresses WHERE user_id = $1', [
      FIXTURE_USERS.customerB.id,
    ])
    await pool.end()
  })

  async function runAs(
    role: 'anon' | 'authenticated',
    userId: string | undefined,
    callback: (client: pg.PoolClient) => Promise<void>
  ): Promise<void> {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SET LOCAL ROLE ${role}`)
      await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(userId ? { sub: userId, role } : { role: 'anon' }),
      ])
      await callback(client)
      await client.query('ROLLBACK')
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  async function expectPermissionDenied(client: pg.PoolClient, sql: string, params: unknown[] = []) {
    await client.query('SAVEPOINT sp_sec')
    try {
      await client.query(sql, params)
      expect.fail(`Expected permission denied for SQL: ${sql}`)
    } catch (err: unknown) {
      await client.query('ROLLBACK TO SAVEPOINT sp_sec')
      const message = err instanceof Error ? err.message : String(err)
      expect(message).toMatch(/permission denied/i)
    }
  }

  it('blocks anon and authenticated roles from executing internal SECURITY DEFINER RPCs', async () => {
    const forbiddenCalls = [
      `SELECT public.settle_table_visit_payment(gen_random_uuid(), 1, '[]'::jsonb, 'cash', gen_random_uuid())`,
      `SELECT public.settle_table_visit(gen_random_uuid(), 1, '[]'::jsonb, 'cash', gen_random_uuid())`,
      `SELECT public.replace_business_hours(1, '[]'::jsonb, gen_random_uuid())`,
      `SELECT public.replace_business_closures(1, '[]'::jsonb, gen_random_uuid())`,
      `SELECT public.delete_customer_address('${FIXTURE_USERS.customerA.id}'::uuid, gen_random_uuid())`,
      `SELECT public.cancel_customer_reservation('${FIXTURE_USERS.customerA.id}'::uuid, gen_random_uuid(), 1, 'test')`,
    ]

    await runAs('anon', undefined, async (client) => {
      for (const sql of forbiddenCalls) {
        await expectPermissionDenied(client, sql)
      }
      await expectPermissionDenied(client, `SELECT public.is_admin('${FIXTURE_USERS.admin.id}'::uuid)`)
    })

    await runAs('authenticated', FIXTURE_USERS.customerA.id, async (client) => {
      for (const sql of forbiddenCalls) {
        await expectPermissionDenied(client, sql)
      }
    })
  })

  it('prevents admin UUID enumeration via public.is_admin(other_user_id) while preserving own-admin check', async () => {
    await runAs('authenticated', FIXTURE_USERS.customerA.id, async (client) => {
      const probeAdmin = await client.query('SELECT public.is_admin($1::uuid) AS is_adm', [
        FIXTURE_USERS.admin.id,
      ])
      expect(probeAdmin.rows[0].is_adm).toBe(false)

      const ownCustomer = await client.query('SELECT public.is_admin() AS is_adm')
      expect(ownCustomer.rows[0].is_adm).toBe(false)
    })

    await runAs('authenticated', FIXTURE_USERS.admin.id, async (client) => {
      const ownAdmin = await client.query('SELECT public.is_admin() AS is_adm')
      expect(ownAdmin.rows[0].is_adm).toBe(true)
    })
  })

  it('blocks anon and authenticated roles from reading server-only tables', async () => {
    const serverOnlyTables = [
      'concierge_llm_config',
      'concierge_turn_leases',
      'audit_logs',
      'table_qr_tokens',
      'table_visits',
      'order_payment_events',
      'idempotency_requests',
      'concierge_events',
      '_test_isolation_marker',
    ]

    for (const role of ['anon', 'authenticated'] as const) {
      const uid = role === 'authenticated' ? FIXTURE_USERS.customerA.id : undefined
      await runAs(role, uid, async (client) => {
        for (const tbl of serverOnlyTables) {
          await expectPermissionDenied(client, `SELECT * FROM public.${tbl} LIMIT 1`)
        }
      })
    }
  })

  it('blocks reading internal menu_items.review_note and concierge staff columns while allowing public columns', async () => {
    await runAs('anon', undefined, async (client) => {
      const okRes = await client.query(
        'SELECT id, name, price_vnd FROM public.menu_items WHERE id = $1',
        [publishedMenuItemId]
      )
      expect(okRes.rows.length).toBe(1)

      await expectPermissionDenied(
        client,
        'SELECT id, review_note FROM public.menu_items WHERE id = $1',
        [publishedMenuItemId]
      )
    })

    await runAs('authenticated', FIXTURE_USERS.customerA.id, async (client) => {
      await expectPermissionDenied(
        client,
        'SELECT id, review_note FROM public.menu_items WHERE id = $1',
        [publishedMenuItemId]
      )
      await expectPermissionDenied(
        client,
        'SELECT id, admin_notes FROM public.concierge_feedback LIMIT 1'
      )
      await expectPermissionDenied(
        client,
        'SELECT id, session_token FROM public.concierge_conversations LIMIT 1'
      )
      await expectPermissionDenied(
        client,
        'SELECT id, actor_scope FROM public.concierge_proposals LIMIT 1'
      )
    })
  })

  it('blocks direct PostgREST writes on customer tables and enforces DB URL/role constraints', async () => {
    await runAs('authenticated', FIXTURE_USERS.customerB.id, async (client) => {
      await expectPermissionDenied(
        client,
        'UPDATE public.customer_profiles SET deletion_requested_at = NULL WHERE user_id = $1',
        [FIXTURE_USERS.customerB.id]
      )
      await expectPermissionDenied(
        client,
        `UPDATE public.customer_profiles SET display_name = 'Direct Write' WHERE user_id = $1`,
        [FIXTURE_USERS.customerB.id]
      )
      await expectPermissionDenied(
        client,
        `INSERT INTO public.customer_addresses (user_id, label, recipient_name, phone, address_line)
         VALUES ($1, 'Nhà', 'Khách B', '0922000002', '123 Đường Test')`,
        [FIXTURE_USERS.customerB.id]
      )
      await expectPermissionDenied(
        client,
        `INSERT INTO public.customer_favorites (user_id, menu_item_id) VALUES ($1, $2)`,
        [FIXTURE_USERS.customerB.id, publishedMenuItemId]
      )
    })

    // Safe avatar URL CHECK constraint still enforced at the DB level
    await expect(
      pool.query(
        `UPDATE public.customer_profiles SET avatar_url = 'javascript:alert(1)' WHERE user_id = $1`,
        [FIXTURE_USERS.customerB.id]
      )
    ).rejects.toThrow(/chk_customer_profiles_safe_avatar_url/)

    // Admin RBAC role CHECK constraint enforced at the DB level
    await expect(
      pool.query(
        `UPDATE public.admin_profiles SET role = 'superadmin' WHERE user_id = $1`,
        [FIXTURE_USERS.admin.id]
      )
    ).rejects.toThrow(/chk_admin_profiles_role/)
  })
})
