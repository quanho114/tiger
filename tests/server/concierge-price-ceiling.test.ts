import type pg from 'pg'
import { expect, it } from 'vitest'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { retrieveMenuCandidates, type MenuItemCatalogExtended } from '../../supabase/functions/_shared/concierge/menu-retrieval.ts'
import { orchestrateGroundedTurn } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import type { ConciergeV2SessionMutableState } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

const dish = (n: number, name: string, category_name: string, min: number, max = min): MenuItemCatalogExtended => ({
  id: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, category_name, price_vnd: min,
  pricing_mode: max > min ? 'range' : 'fixed', price_min: max > min ? min : null, price_max: max > min ? max : null,
  is_available: true, tags: ['Tiger 345'],
})
const catalog = [
  dish(1, 'Lẩu Thái', 'Lẩu', 250_000, 300_000), dish(2, 'Lẩu tôm', 'Lẩu', 300_000, 350_000),
  dish(3, 'Lẩu cá lăng', 'Lẩu', 250_000, 300_000), dish(4, 'Lẩu nấm', 'Lẩu', 200_000, 240_000),
  dish(5, 'Lẩu gà', 'Lẩu', 280_000, 300_000), dish(6, 'Lẩu cua', 'Lẩu', 250_000, 280_000),
  dish(7, 'Gà ủ muối', 'Gà', 300_000, 320_000), dish(8, 'Gà nướng muối ớt', 'Gà', 280_000, 300_000),
  dish(9, 'Gà hấp lá chanh', 'Gà', 200_000, 220_000), dish(10, 'Cơm lam', 'Cơm', 22_000, 25_000),
]
const search = async (query: string, max_budget_vnd: number) =>
  (await retrieveMenuCandidates(catalog, { query, max_budget_vnd, include_variable_pricing: true })).candidates.map((c) => c.name)

it('keeps dishes straddling the ceiling after dishes fully inside it', async () => {
  const names = await search('lẩu', 280_000)
  expect(names.slice(0, 2).sort()).toEqual(['Lẩu cua', 'Lẩu nấm'])
  expect(names.slice(2).sort()).toEqual(['Lẩu Thái', 'Lẩu cá lăng'])
})

it('drops a range that only starts at the ceiling', async () => {
  const names = await search('gà', 300_000)
  expect(names).toContain('Gà nướng muối ớt')
  expect(names).not.toContain('Gà ủ muối')
})

it('keeps the requested cooking style ahead of price fit', async () => {
  expect((await search('gà nướng', 290_000))[0]).toBe('Gà nướng muối ớt')
})

const rows = catalog.map((item) => ({ ...item, image_path: null, updated_at: new Date() }))
const pool = { query: async (sql: string) => ({ rows: sql.includes('FROM public.menu_items m') ? rows : [] }) } as unknown as pg.Pool

async function ask(message: string, state: ConciergeV2SessionMutableState) {
  const llm = new ConciergeLlmOrchestrator({ provider: 'openai', apiKey: 'test',
    customAdapter: async () => ({ reply_text: 'Mình chưa có thông tin khác, bạn xem thẻ nhé.', tool_calls: [],
      tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) })
  const now = new Date().toISOString()
  const turn = await orchestrateGroundedTurn(
    { protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message },
    { ...state, session_id: crypto.randomUUID(), capability_hash: 'x', state_version: 1, actor: { authenticated_user_id: null },
      created_at: now, idle_expires_at: now, absolute_expires_at: now, idempotency: [] }, pool, llm)
  return { next: turn.next, cards: turn.result.cards, names: turn.result.cards.map((card) => card.type === 'draft_suggestion' ? card.item.name : card.type) }
}

it('answers a price follow-up about the dish type just discussed, four at most', async () => {
  const first = await ask('có món lẩu gì', emptyConciergeSession())
  expect(first.names).toHaveLength(4)
  for (const message of ['dưới 400k có món lẩu gì', 'dưới 400k thì sao']) {
    const { names } = await ask(message, first.next)
    expect(names).toHaveLength(4)
    expect(names.every((name) => name.startsWith('Lẩu'))).toBe(true)
  }
})

it('lists dishes instead of a meal plan when a known party asks for a dish price', async () => {
  const party = await ask('4 người', emptyConciergeSession())
  const { names, next } = await ask('món lẩu dưới 280k', party.next)
  expect(names).toHaveLength(4)
  expect(names).not.toContain('Lẩu tôm')
  expect(next.constraints.budget_vnd).toBeNull()
})

it('shows the price range on the card however the ceiling is written', async () => {
  for (const message of ['món lẩu dưới 280k', 'món lẩu dưới 280.000đ']) {
    const { cards } = await ask(message, emptyConciergeSession())
    expect(cards.at(-1)).toMatchObject({ type: 'draft_suggestion', show_price: true, item: { price_min: 250_000, price_max: 300_000 } })
  }
})
