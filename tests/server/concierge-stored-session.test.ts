import { expect, it, vi } from 'vitest'
import type pg from 'pg'
import { sha256 } from '../../supabase/functions/_shared/crypto.ts'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { setConciergeFeatureFlagsForTesting } from '../../supabase/functions/_shared/concierge/flags.ts'
import { emptyConciergeSession, processConciergeTurn, productionConciergeSessionStore } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { claimGuestSession } from '../../supabase/functions/_shared/concierge/session-claim.ts'
import { parseStoredSession } from '../../supabase/functions/_shared/concierge/stored-session.ts'

const capability = 'csc_' + 'a'.repeat(64)
const actor = { authenticated_user_id: null }
const replayed = { protocol_version: 'concierge-v2' as const, request_id: crypto.randomUUID(), message: 'lấy bò nướng' }

/** A record exactly as the previous version wrote it, with every retired field filled in. */
function legacyRecord() {
  const line = { line_id: crypto.randomUUID(), menu_item_id: crypto.randomUUID() }
  const draft = { draft_id: crypto.randomUUID(), version: 3, review_state: 'exported', subtotal_vnd: 200000, exported_version: 2,
    items: [{ ...line, quantity: 1, note: '', unit_price_vnd: 200000 }],
    blocked_items: [{ ...line, reason: 'PRICE_CHANGED', current_unit_price_vnd: 210000, message: 'Giá đã thay đổi.' }] }
  const handoff = { handoff_id: 'handoff_' + 'b'.repeat(32), draft_id: draft.draft_id, draft_version: 2, replay: false,
    expires_at: new Date().toISOString(), lines: [{ menu_item_id: line.menu_item_id, name: 'Bò nướng', quantity: 1, note: '', price_vnd: 200000,
      availability: 'available', price_status: 'current', allergy_status: 'not_requested' }] }
  const session = { session_id: crypto.randomUUID(), session_capability: capability }
  // Same fields, same order as runtime.ts: undefined keys disappear from the JSON.
  const operation_hash = sha256(JSON.stringify({ message: replayed.message, expected_state_version: 3 }))
  const result = (phase: string) => ({ response_id: crypto.randomUUID(), phase, message: 'Phản hồi cũ.', cards: [], warnings: [], draft, handoff })
  const record = { ...emptyConciergeSession(), draft, handoff, session_id: session.session_id, capability_hash: sha256(capability), actor,
    summary: JSON.stringify({ source: 'session_state', draft_id: draft.draft_id, accepted: [line.menu_item_id] }),
    transcript: [{ role: 'user', content: 'lấy bò nướng' }],
    state_version: 4, created_at: new Date().toISOString(), idle_expires_at: new Date(Date.now() + 600_000).toISOString(),
    absolute_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    idempotency: [{ request_id: replayed.request_id, operation_hash, result: result('BUILDING_DRAFT') },
      { request_id: crypto.randomUUID(), operation_hash: 'c'.repeat(64), result: result('HANDOFF_TO_CART') }] }
  return { session, record }
}

function fakePool(initial: object) {
  const stored = { record: JSON.stringify(initial) }
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('SELECT record FROM public.concierge_v2_sessions')) return { rows: [stored] }
    if (sql.includes('UPDATE public.concierge_v2_sessions')) { stored.record = params!.find(value => String(value).startsWith('{')) as string; return { rows: [], rowCount: 1 } }
    if (sql.includes('concierge_v2_claim_tickets') && sql.startsWith('SELECT')) return { rows: [{ session_id: params![0], expires_at: new Date(Date.now() + 60_000) }] }
    if (sql.includes('INSERT INTO public.concierge_turn_leases')) return { rows: [], rowCount: 1 }
    return { rows: [], rowCount: 0 }
  })
  const pool = { query, connect: async () => ({ query, release: vi.fn() }) } as unknown as pg.Pool
  return { pool, query, stored }
}

it('loads a session stored with a draft, answers a turn and stops storing the draft', async () => {
  setConciergeFeatureFlagsForTesting({})
  const { session, record } = legacyRecord()
  const { pool, query, stored } = fakePool(record)
  const adapter = vi.fn(async () => ({ reply_text: 'Mình nghe đây, bạn cần gì thêm?', tool_calls: [],
    tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
  const dependencies = { pool, store: productionConciergeSessionStore(pool), orchestrator: new ConciergeLlmOrchestrator({ customAdapter: adapter }) }

  const replay = await processConciergeTurn({ ...replayed, session, expected_state_version: 3 }, actor, dependencies)
  expect(replay).toMatchObject({ phase: 'DISCOVERY', message: 'Phản hồi cũ.' })
  expect(adapter).not.toHaveBeenCalled()

  const answer = await processConciergeTurn({ protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message: 'ok',
    session, expected_state_version: 4 }, actor, dependencies)
  expect(answer).toMatchObject({ message: 'Mình nghe đây, bạn cần gì thêm?', session: { state_version: 5 } })
  for (const completion of [replay, answer]) expect(Object.keys(completion)).not.toEqual(expect.arrayContaining(['draft']))
  expect(stored.record).not.toMatch(/draft|handoff/i)
  expect(JSON.parse(stored.record).transcript[0]).toEqual({ role: 'user', content: 'lấy bò nướng' })
  expect(query.mock.calls.some(([sql]) => sql.includes('DELETE FROM public.concierge_v2_sessions'))).toBe(false)
  setConciergeFeatureFlagsForTesting(null)
})

it('lets a guest claim a session stored with a draft', async () => {
  const { record } = legacyRecord()
  const { pool, stored } = fakePool(record)
  const claimed = await claimGuestSession(pool, 'cct_' + 'd'.repeat(64), crypto.randomUUID())
  expect(claimed.transcript).toEqual(record.transcript)
  expect(claimed).not.toHaveProperty('draft')
  expect(stored.record).not.toMatch(/draft|handoff/i)
})

it('still rejects unknown fields and broken records', () => {
  const { record } = legacyRecord()
  expect(parseStoredSession(JSON.stringify(record))).not.toBeNull()
  expect(parseStoredSession(JSON.stringify({ ...record, session_capability: capability }))).toBeNull()
  expect(parseStoredSession('not json')).toBeNull()
  expect(parseStoredSession('null')).toBeNull()
})
