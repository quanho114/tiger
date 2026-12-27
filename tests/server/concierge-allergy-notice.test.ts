import { describe, expect, it, vi } from 'vitest'
import type pg from 'pg'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { orchestrateGroundedTurn } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { ALLERGY_NOTICE } from '../../supabase/functions/_shared/concierge/orchestration/handlers/conversation-handler.ts'
import { safeGroundedReply } from '../../supabase/functions/_shared/concierge/response-guard.ts'
import type { ConciergeV2SessionRecord } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

const dish = (n: number, name: string, category_name: string) => ({ id: `10000000-0000-4000-8000-00000000000${n}`, name, category_name,
  price_vnd: 150000, is_available: true, allow_dine_in: true })
const pool = { query: async (sql: string) => ({ rows: sql.includes('FROM public.menu_items m')
  ? [dish(1, 'Bò nướng', 'Bò'), dish(2, 'Tôm nướng', 'Hải sản'), dish(3, 'Gà nướng', 'Gà')] : [] }) } as unknown as pg.Pool

async function talk(messages: string[]) {
  const now = new Date().toISOString()
  let record: ConciergeV2SessionRecord = { ...emptyConciergeSession(), session_id: crypto.randomUUID(), actor: { authenticated_user_id: null },
    capability_hash: 'a'.repeat(64), state_version: 1, created_at: now, idle_expires_at: now, absolute_expires_at: now, idempotency: [] }
  const adapter = vi.fn(async () => ({ reply_text: 'Mời bạn xem nhé.', tool_calls: [], tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
  const turns = []
  for (const message of messages) {
    adapter.mockClear()
    const turn = await orchestrateGroundedTurn({ protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message },
      record, pool, new ConciergeLlmOrchestrator({ customAdapter: adapter }))
    record = { ...record, ...turn.next, state_version: record.state_version + 1 }
    turns.push({ ...turn, modelCalls: adapter.mock.calls.length })
  }
  return turns
}

describe('allergy questions go to staff', () => {
  it.each(['Mình bị dị ứng tôm', 'minh bi di ung tom', 'dị ứng hải sản thì ăn gì', 'món bò có ăn được không, con mình dị ứng sữa', "I'm allergic to shrimp"])(
    '%s gets the fixed notice, no dishes and no model call', async (message) => {
      const [turn] = await talk([message])
      expect(turn.result).toMatchObject({ message: ALLERGY_NOTICE, cards: [] })
      expect(turn.modelCalls).toBe(0)
      expect(turn.next.constraints.allergies).toEqual([])
    })

  it.each(['không dị ứng gì, gợi ý món đi', 'nhà mình không ai bị dị ứng, gợi ý món đi', 'gợi ý món nướng'])('%s is a normal request', async (message) => {
    const [turn] = await talk([message])
    expect(turn.result.message).not.toBe(ALLERGY_NOTICE)
    expect(turn.result.cards.length).toBeGreaterThan(0)
  })

  it('still handles a booking and adds the notice as a warning', async () => {
    const [turn] = await talk(['Đặt bàn 4 người, có bé dị ứng tôm'])
    expect(turn.modelCalls).toBe(1)
    expect(turn.result.warnings).toEqual([ALLERGY_NOTICE])
  })

  it('does not turn the allergen into the dish looked for on a follow-up', async () => {
    const turns = await talk(['Mình bị dị ứng tôm', 'gợi ý món khác đi'])
    expect(turns[1].result.cards.length).toBe(3)
  })

  it('blocks a model claim that a dish suits an allergy', () => {
    expect(safeGroundedReply('Bò nướng hoàn toàn an toàn cho người dị ứng tôm.', '{}')).toBeNull()
  })
})
