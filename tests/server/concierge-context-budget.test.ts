import { describe, it, expect } from 'vitest'
import { buildConciergeContext, TurnBudget, ContextBudgetError } from '../../supabase/functions/_shared/concierge/context.ts'
import { summarizeSession } from '../../supabase/functions/_shared/concierge/session-summary.ts'
import { compactToolExchanges } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import type { ConciergeV2SessionMutableState } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'
import { V2_READ_TOOLS } from '../../supabase/functions/_shared/concierge/tool-registry.ts'

describe('bounded context across long sessions', () => {
  it('retains dislikes and pending suggestions through 50 turns without duplicating the current instruction', () => {
    const itemId = crypto.randomUUID()
    const pending_items = [{ suggestion_id: crypto.randomUUID(), menu_item_id: itemId, name: 'Ếch chiên giòn', quantity: 2, state_version: 2 }]
    let state: ConciergeV2SessionMutableState = { ...emptyConciergeSession(), pending_items, constraints: { ...emptyConciergeSession().constraints, dislikes: ['đậu phộng'], budget_vnd: 300000 } }
    for (let i = 0; i < 50; i++) {
      const message = `Lượt ${i}: Hãy gợi ý món ăn`
      const context = buildConciergeContext({ state, message, tools: V2_READ_TOOLS })
      expect(context.inputTokens).toBeLessThanOrEqual(6000)
      expect(context.messages.filter(m => m.content === message)).toHaveLength(1)
      expect(context.system).toContain('đậu phộng')
      expect(context.system).toContain('300000')
      expect(context.system).toContain('Ếch chiên giòn')
      expect(state.pending_items).toEqual(pending_items)
      expect(context.system).not.toContain('csc_')
      state = summarizeSession({ ...state, transcript: [...state.transcript, { role: 'user', content: message }, { role: 'assistant', content: 'Gợi ý từ thực đơn.' }] })
    }
    expect(state.transcript.length).toBeLessThan(20)
    expect(state.summary).not.toContain('Lượt')
  })
  it('never drops essential constraints to fit the cap', () => {
    const state = emptyConciergeSession() as ConciergeV2SessionMutableState
    state.constraints.dislikes = Array.from({ length: 12 }, () => 'hành tây '.repeat(100))
    expect(() => buildConciergeContext({ state, message: 'món ăn', tools: V2_READ_TOOLS })).toThrow(ContextBudgetError)
  })
  it('limits total model input, calls and tool rounds', () => {
    const budget = new TurnBudget()
    budget.consume(6000); budget.consume(6000)
    expect(() => budget.consume(1)).toThrow(ContextBudgetError)
    expect(() => budget.consume(3001, true)).toThrow(ContextBudgetError)
    for (let i = 0; i < 6; i++) budget.consumeTool()
    expect(() => budget.consumeTool()).toThrow(ContextBudgetError)
  })
})

describe('a rejected reply can always be retried', () => {
  const longName = (index: number) => `Gà nướng lá chanh số ${index}`
  const candidate = (index: number) => ({ id: crypto.randomUUID(), name: longName(index), category_name: 'Gà nướng & quay', price_vnd: 200_000, price_min: 200_000,
    price_max: 250_000, pricing_mode: 'range', is_available: true, spice_level: 1, image_url: 'https://example.com/a-long-image-name.jpg', provenance: 'catalog:live_menu', tags: ['Đặc sản Tiger 345'] })
  const dishes = Array.from({ length: 30 }, (_, index) => candidate(index + 1))
  const meal = { id: 'call_1234567890', name: 'recommend_meal', arguments: {}, result: { candidates: dishes.slice(0, 8), total_matching: 80, relaxed_filters: [],
    plans: [{ lines: dishes.map(item => ({ item, quantity: 2 })), subtotal_vnd: 15_000_000, subtotal_min_vnd: 12_000_000, subtotal_max_vnd: 15_000_000, validation_status: 'WARNING',
      warnings: ['Khẩu phần chưa được nhà hàng xác nhận cho số khách này; hãy kiểm tra trước khi chọn.'] }],
    notes: ['PORTIONS_ESTIMATED', 'BUDGET_LEFT_OVER', 'NO_HOTPOT_AVAILABLE'], party: { adults: 26, children: 4 }, budget: { max: 16_000_000, hard: true } } }
  const listed = { id: 'call_1234567890', name: 'search_menu_items', arguments: { query: 'đặc sản của quán' }, result: { candidates: dishes, total_matching: 30, relaxed_filters: [] } }
  const state = { ...emptyConciergeSession(), transcript: Array.from({ length: 8 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: 'Mình muốn ăn món nướng và món lẩu. '.repeat(6) })),
    pending_items: dishes.slice(0, 8).map(item => ({ suggestion_id: crypto.randomUUID(), menu_item_id: item.id, name: item.name, quantity: 2, state_version: 2 })) } as ConciergeV2SessionMutableState
  state.constraints = { ...state.constraints, adults: 26, children: 4, party_size_confirmed: true, budget_vnd: 16_000_000, dislikes: ['hải sản', 'mắm tôm'] }

  it.each([['a 30-line mâm', meal], ['30 listed specialties', listed]])('%s fits planning, a reply and its retry', (_name, exchange) => {
    const budget = new TurnBudget()
    const message = 'Nhà mình 30 người có 4 bé, lên giúp mâm khoảng 16 triệu, không ăn hải sản nhé'
    const call = (kind: 'plan' | 'reply' | 'retry', prompt: string) => {
      const context = buildConciergeContext({ state, message: prompt, tools: kind === 'plan' ? V2_READ_TOOLS.slice(0, 3) : [],
        exchanges: kind === 'plan' ? [] : compactToolExchanges([exchange]), targetTokens: budget.shareFor(kind) })
      budget.consume(context.inputTokens, kind === 'retry')
      return context
    }
    call('plan', message)
    const instruction = 'x'.repeat(300) // per-turn note from the food flow
    expect(JSON.stringify(call('reply', `${message}\n${instruction}`).exchanges)).toContain(longName(30))
    call('retry', `${message}\n${instruction}\n${'y'.repeat(380)}`)
    expect(budget.calls).toBe(3)
  })
  it('gives the reply totals, notes and names but no price of a single dish', () => {
    const text = JSON.stringify(compactToolExchanges([meal])[0].result)
    for (const fact of ['12000000', '15000000', 'part of the budget is unspent', `2 × ${longName(3)}`]) expect(text).toContain(fact)
    for (const waste of ['price', 'image', 'allergen']) expect(text).not.toContain(waste)
  })
  it('carries the no-cart rule on every kind of call', () => {
    for (const [tools, exchanges] of [[V2_READ_TOOLS, []], [[], []], [[], [meal]], [[], [listed]]] as const) {
      const { system } = buildConciergeContext({ state: emptyConciergeSession(), message: 'x', tools: [...tools], exchanges: compactToolExchanges([...exchanges]) })
      expect(system).toContain('You cannot add, remove, save or order dishes')
      expect(system).toContain('/menu')
    }
  })
})
