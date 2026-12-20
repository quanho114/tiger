import type pg from 'pg'
import { generateSecureToken, sha256 } from '../crypto.ts'

const LEASE_TTL_SECONDS = 35

/**
 * Short-lived row-level lease backed by public.concierge_turn_leases.
 * Acquires and releases the lease via fast single statements so no PostgreSQL
 * connection or transaction is held open across external LLM HTTP I/O,
 * preventing DB connection-pool exhaustion DoS.
 */
export async function withConciergeTurnLease<T>(
  pool: pg.Pool,
  sessionId: string,
  work: (queryPool: pg.Pool) => Promise<T>
): Promise<T> {
  const sessionKey = sha256(`concierge-v2:${sessionId}`)
  const leaseOwner = generateSecureToken(16)

  const acquired = await pool.query(
    `INSERT INTO public.concierge_turn_leases (session_key, lease_owner, expires_at)
     VALUES ($1, $2, now() + ($3::int * interval '1 second'))
     ON CONFLICT (session_key) DO UPDATE
       SET lease_owner = EXCLUDED.lease_owner,
           expires_at = EXCLUDED.expires_at
       WHERE public.concierge_turn_leases.expires_at <= now()
     RETURNING session_key`,
    [sessionKey, leaseOwner, LEASE_TTL_SECONDS]
  )
  if (acquired.rowCount !== 1) {
    throw new Error('STATE_CONFLICT')
  }

  try {
    return await work(pool)
  } finally {
    await pool
      .query(
        'DELETE FROM public.concierge_turn_leases WHERE session_key = $1 AND lease_owner = $2',
        [sessionKey, leaseOwner]
      )
      .catch(() => {})
  }
}
