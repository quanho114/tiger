import { describe, expect, it, vi } from 'vitest'
import type pg from 'pg'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { orchestrateGroundedTurn } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { safeConversationReply, safeGroundedReply } from '../../supabase/functions/_shared/concierge/response-guard.ts'
import type { ConciergeV2SessionRecord } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

const FROG = { id: '10000000-0000-4000-8000-000000000001', name: 'Ếch chiên giòn', category_name: 'Ếch', price_vnd: 150000, is_available: true, allow_dine_in: true }
const PLAIN_FROG = { id: '10000000-0000-4000-8000-000000000002', name: 'Ếch chiên', category_name: 'Ếch', price_vnd: 120000, is_available: true, allow_dine_in: true }
const BEEF = { id: '10000000-0000-4000-8000-000000000003', name: 'Bò nướng', category_name: 'Bò', price_vnd: 200000, is_available: true, allow_dine_in: true }
const OTHER_BEEF = { id: '10000000-0000-4000-8000-000000000004', name: 'Bò lúc lắc', category_name: 'Bò', price_vnd: 180000, is_available: true, allow_dine_in: true }
const pool = { query: async (sql: string) => ({ rows: sql.includes('FROM public.concierge_knowledge') ? [] : [FROG, PLAIN_FROG, BEEF, OTHER_BEEF] }) } as unknown as pg.Pool
const HONEST = 'Mình chưa thêm món giúp bạn được. Bạn mở trang thực đơn (/menu) để tự thêm món nhé.'

/** One suggestion (beef) is waiting for an answer, like after a normal recommendation. */
function pendingRecord(): ConciergeV2SessionRecord {
  const now = new Date().toISOString()
  const suggestion_id = crypto.randomUUID()
  return { ...emptyConciergeSession(), session_id: crypto.randomUUID(), actor: { authenticated_user_id: null }, capability_hash: 'a'.repeat(64),
    state_version: 2, created_at: now, idle_expires_at: now, absolute_expires_at: now, idempotency: [],
    pending_suggestion_ids: [suggestion_id],
    pending_items: [{ suggestion_id, menu_item_id: BEEF.id, name: BEEF.name, quantity: 1, state_version: 2 }] }
}

async function ask(message: string, replies: string[] = [HONEST], record = pendingRecord()) {
  let next = 0
  const systems: string[] = []
  const adapter = vi.fn(async (_message: string, _history: unknown, context: { bounded?: { system: string; tools: unknown[] } }) => {
    systems.push(context.bounded!.system)
    return { reply_text: context.bounded!.tools.length ? '' : replies[Math.min(next++, replies.length - 1)], tool_calls: [],
      tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }
  })
  const turn = await orchestrateGroundedTurn({ protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message },
    record, pool, new ConciergeLlmOrchestrator({ customAdapter: adapter }))
  return { ...turn, adapter, systems }
}

describe('dish replies without a draft cart', () => {
  it.each(['lấy 2 ếch chiên giòn', 'thêm ếch chiên giòn', 'bỏ ếch chiên giòn'])('%s shows that dish and keeps the model wording', async message => {
    const { result, systems } = await ask(message)
    expect(result.cards).toMatchObject([{ type: 'menu_item_detail', item: { name: 'Ếch chiên giòn' } }])
    expect(result.message).toBe(HONEST)
    expect(systems.every(system => system.includes('You cannot add, remove, save or order dishes') && system.includes('/menu'))).toBe(true)
  })

  it.each(['chốt', 'ok', 'lấy món này'])('%s is answered by the model without unrelated dish cards', async message => {
    const { result, next, adapter } = await ask(message)
    expect(result).toMatchObject({ message: HONEST, cards: [] })
    expect(next.pending_items).toHaveLength(1)
    expect(adapter).toHaveBeenCalledTimes(1)
  })

  it.each(['không', 'chưa', 'để xem'])('%s clears the pending suggestion', async message => {
    const { next, result } = await ask(message, ['Không sao, bạn cứ thong thả nhé.'])
    expect(next.pending_items).toEqual([])
    expect(next.pending_suggestion_ids).toEqual([])
    expect(result.cards).toEqual([])
  })

  it('still swaps a suggested dish for "đổi món X"', async () => {
    const { next, result } = await ask('đổi món bò nướng', ['Mình gợi ý bạn vài món khác trong thẻ bên dưới nhé.'])
    expect(next.constraints.dislikes).toEqual(['bo nuong'])
    const names = result.cards.map(card => card.type === 'draft_suggestion' ? card.item.name : card.type)
    expect(names.length).toBeGreaterThan(0)
    expect(names).not.toContain('Bò nướng')
    expect(next.pending_items?.map(item => item.name)).toEqual(names)
  })

  it.each(['chốt', 'lấy 2 ếch chiên giòn'])('asks again when the model claims a cart change after "%s"', async message => {
    const { result } = await ask(message, ['Mình đã thêm 2 phần ếch chiên giòn vào giỏ rồi nhé!', HONEST])
    expect(result.message).toBe(HONEST)
    await expect(ask(message, ['Đã chốt đơn cho bạn!'])).rejects.toMatchObject({ code: 'UNSAFE_CONCIERGE_RESPONSE' })
  })
})

describe('response guard for cart claims', () => {
  const both = (reply: string, quantities: string[] = []) => [safeConversationReply(reply, quantities), safeGroundedReply(reply, '[]', 'known', quantities)]
  it.each(['Mình đã thêm ếch chiên giòn vào giỏ.', 'Đã thêm món cho bạn!', 'Mình vừa chốt đơn cho bạn.', 'Mình đã bỏ ếch chiên giòn khỏi giỏ hàng.',
    'Ok bạn, đã lưu món này vào giỏ hàng.', 'Mình đã giúp bạn thêm món vào giỏ.'])('rejects %s', reply => {
    expect(both(reply)).toEqual([null, null])
  })
  it.each([HONEST, 'Mình không thêm món vào giỏ được, bạn bấm Thêm món ở trang thực đơn nhé.',
    'Sau khi bạn đã thêm món vào giỏ, bạn kiểm tra lại rồi đặt nhé.', 'Mình đã tìm được vài lựa chọn hợp ý bạn.'])('keeps %s', reply => {
    expect(both(reply)).toEqual([reply, reply])
  })
  it('lets the reply repeat only the quantity the customer wrote', () => {
    const reply = 'Mình chưa thêm 2 phần ếch chiên giòn giúp bạn được, bạn thêm ở trang thực đơn nhé.'
    expect(both(reply)).toEqual([null, null])
    expect(both(reply, ['2'])).toEqual([reply, reply])
    expect(both('Ếch chiên giòn 2k một phần.', ['2'])).toEqual([null, null])
  })
})
