import type pg from 'pg'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { orchestrateGroundedTurn } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { ConciergeV2SessionMutableStateSchema, type ConciergeV2SessionMutableState } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

type Row = [name: string, category: string, min: number, max?: number, mode?: string]
const ROWS: Row[] = [
  ['Gà nướng muối ớt', 'Gà', 280, 300], ['Gà ủ muối', 'Gà', 300, 320], ['Gà luộc', 'Gà', 280, 300], ['Gà chiên nước mắm', 'Gà', 280, 300],
  ['Sườn nướng Tây Bắc', 'Heo & Bò', 200, 220], ['Sườn kho', 'Heo & Bò', 220], ['Bò nướng ống tre', 'Heo & Bò', 160], ['Bò nướng tảng', 'Heo & Bò', 200],
  ['Ốc nhồi ống tre', 'Hải sản', 150, 200], ['Cua hấp', 'Hải sản', 0, 0, 'market'], ['Tôm hấp', 'Hải sản', 250, 300], ['Nghêu hấp sả', 'Hải sản', 80, 100],
  ['Cá trứng chiên xù', 'Cá', 100, 110], ['Cá lăng kho tộ', 'Cá', 150],
  ['Ếch chiên mắm', 'Ếch & Lươn', 130], ['Ếch xào sả ớt', 'Ếch & Lươn', 130], ['Lươn xào sả ớt', 'Ếch & Lươn', 160], ['Lươn chiên giòn', 'Ếch & Lươn', 160],
  ['Gỏi rau má tép đồng', 'Gỏi & Rau', 50, 60], ['Gỏi bắp bò rau thơm', 'Gỏi & Rau', 150, 200], ['Rau muống luộc', 'Gỏi & Rau', 50, 60],
  ['Lẩu Thái', 'Lẩu', 250, 300], ['Lẩu hải sản', 'Lẩu', 250, 300], ['Lẩu cá lăng', 'Lẩu', 250, 300], ['Lẩu tôm', 'Lẩu', 300, 350],
  ['Cơm lam', 'Cơm · Mì · Miến', 22, 25], ['Cơm chiên trứng', 'Cơm · Mì · Miến', 50, 60], ['Mì / Miến xào lòng gà', 'Cơm · Mì · Miến', 60, 70],
  ['Combo dồi sụn', 'Món phụ', 280, 300], ['Rượu Minh Mạng', 'Đồ uống', 20], ['Rượu ba kích', 'Đồ uống', 50],
]
const CATALOG = ROWS.map(([name, category_name, min, max = min, mode], index) => ({
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, name, category_name, category_id: null, description: name === 'Lẩu Thái' ? 'Nước lẩu chua cay, nhúng bò, tôm mực và rau.' : null, price_vnd: min * 1000,
  pricing_mode: mode ?? (max > min ? 'range' : 'fixed'), price_min: max > min ? min * 1000 : null, price_max: max > min ? max * 1000 : null,
  is_available: true, spice_level: 0, image_path: null,
  tags: ['Gà nướng muối ớt', 'Gà ủ muối', 'Sườn nướng Tây Bắc', 'Combo dồi sụn', 'Ốc nhồi ống tre'].includes(name) ? ['Đặc sản Tiger 345'] : ['Tiger 345'],
}))

async function talk(messages: string[], start: ConciergeV2SessionMutableState = emptyConciergeSession()) {
  const pool = { query: async (sql: string) => ({ rows: sql.includes('FROM public.menu_items m') ? CATALOG : [] }) } as unknown as pg.Pool
  let next = start
  const turns = []
  for (const [index, message] of messages.entries()) {
    const calls: { prompt: string; tools: number; exchanges: { name: string; result: unknown }[] }[] = []
    const llm = new ConciergeLlmOrchestrator({ provider: 'openai', apiKey: 'test', customAdapter: async (prompt, _history, context) => {
      calls.push({ prompt, tools: context.bounded!.tools.length, exchanges: context.bounded!.exchanges })
      return { reply_text: context.bounded!.tools.length || context.bounded!.exchanges.length ? 'Mình chưa có thông tin chắc chắn, bạn xem thẻ bên dưới nhé.'
        : 'Bạn cho mình biết thêm nhé?', tool_calls: [], tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }
    } })
    const now = new Date().toISOString()
    const turn = await orchestrateGroundedTurn({ protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message },
      { ...next, session_id: crypto.randomUUID(), capability_hash: 'x', state_version: index + 1, actor: { authenticated_user_id: null },
        created_at: now, idle_expires_at: now, absolute_expires_at: now, idempotency: [] }, pool, llm)
    next = ConciergeV2SessionMutableStateSchema.parse(JSON.parse(JSON.stringify(turn.next)))
    const plan = turn.result.cards.find((card) => card.type === 'meal_plan')
    turns.push({ calls, next, plan, cards: turn.result.cards, chips: turn.result.suggested_actions ?? [],
      dishes: plan?.lines.map((line) => line.item.name) ?? [], notes: JSON.stringify(calls.at(-1)?.exchanges[0]?.result ?? {}),
      listed: turn.result.cards.flatMap((card) => card.type === 'draft_suggestion' ? [card.item.name] : []) })
  }
  return turns
}
type Turn = Awaited<ReturnType<typeof talk>>[number]
const expectAsk = (turn: Turn) => {
  expect(turn.cards).toEqual([])
  expect(turn.calls).toHaveLength(1)
  expect(turn.calls[0]).toMatchObject({ tools: 0, exchanges: [] })
  expect(turn.calls[0].prompt).toContain('Ask ')
}
const expectPlan = (turn: Turn, max?: number) => {
  expect(turn.plan).toBeDefined()
  expect(turn.calls).toHaveLength(1)
  expect(turn.calls[0].exchanges[0].name).toBe('recommend_meal')
  if (max) expect(turn.plan!.subtotal_vnd).toBeLessThanOrEqual(max)
}
const kept = (before: Turn, after: Turn) => before.dishes.filter((name) => after.dishes.includes(name))
const isHotpot = (name: string) => name.startsWith('Lẩu')
const isDrink = (name: string) => name.startsWith('Rượu')

describe('asking once', () => {
  it.each(['tư vấn mâm cho mình', 'goi y mam', 'gợi ý mâm'])('%s asks for money and head count together', async (message) => {
    const [turn] = await talk([message])
    expectAsk(turn)
    expect(turn.calls[0].prompt).toMatch(/spend.*how many people/)
  })
  it.each(['4 người ăn gì', 'cả nhà 6 người đặt mâm nào', '4 ng ăn gì', 'combo cho nhóm 5', 'mâm cho 2 vợ chồng 1 bé'])('%s asks for money only', async (message) => {
    const [turn] = await talk([message])
    expectAsk(turn)
    expect(turn.calls[0].prompt).not.toContain('how many people')
  })
  it.each([['1 triệu', 1_000_000], ['500', 500_000], ['tầm 2 củ', 2_000_000], ['từ 1 đến 2 triệu', 2_000_000], ['1tr5', 1_500_000],
    ['không quá 800 nghìn', 800_000], ['2 củ rưỡi', 2_500_000]] as const)('plans on the answer %s', async (answer, budget) => {
    const [, turn] = await talk(['tư vấn mâm', answer])
    expectPlan(turn, budget * 1.05)
    expect(turn.next.constraints.budget_vnd).toBe(budget)
  })
  it.each(['tùy bạn', 'sao cũng được', 'không biết', 'ko biết nữa', 'bao nhiêu cũng được', '4 người thôi', 'gợi ý đi', 'không uống rượu', 'không'])(
    'never asks twice: %s', async (answer) => expectPlan((await talk(['tư vấn mâm', answer]))[1]))
  it('answers a change of subject and still understands the budget afterwards', async () => {
    const [, hotpots, plan] = await talk(['tư vấn mâm', 'có lẩu gì', '1 triệu'])
    expect(hotpots.listed.every(isHotpot) && hotpots.listed.length).toBe(4)
    expectPlan(plan, 1_050_000)
  })
  it('lets a declined mâm go', async () => {
    const [, , later] = await talk(['tư vấn mâm', 'thôi khỏi', '1 triệu'])
    expect(later.cards).toEqual([])
  })
  it('survives a trimmed transcript', async () => {
    const [asked] = await talk(['tư vấn mâm 4 người đi nhậu'])
    const [turn] = await talk(['1tr'], { ...asked.next, transcript: [] })
    expectPlan(turn, 1_050_000)
    expect(turn.dishes.some(isDrink)).toBe(true)
  })
})

describe('planning at once', () => {
  it.each([['gợi ý mâm dưới 1 triệu', 1_000_000], ['4 người ăn 500k', 525_000], ['tu van mam cho 4 nguoi toi da 1tr5', 1_500_000], ['700k thì ăn gì', 735_000]] as const)(
    '%s', async (message, max) => {
      const [turn] = await talk([message])
      expectPlan(turn, max)
      expect(turn.plan!.show_price).toBe(true)
      expect(turn.plan!.subtotal_min_vnd).toBeLessThanOrEqual(turn.plan!.subtotal_max_vnd!)
    })
  it('multiplies a budget per person, asking the party when unknown', async () => {
    const [known] = await talk(['300k một người, 4 người ăn gì'])
    expectPlan(known)
    expect(known.next.constraints.budget_vnd).toBe(1_200_000)
    const [ask, plan, more] = await talk(['mâm 300k/người', '4', 'thêm 2 người nữa'])
    expectAsk(ask)
    expect(ask.calls[0].prompt).toContain('only how many people')
    expect(plan.next.constraints).toMatchObject({ adults: 4, budget_vnd: 1_200_000 })
    expect(more.next.constraints).toMatchObject({ adults: 6, budget_vnd: 1_800_000 })
  })
  it('does not ask for money when any price is fine', async () => {
    expectPlan((await talk(['mâm cho bốn người, bao nhiêu cũng được']))[0])
    const [ask, plan] = await talk(['gợi ý mâm, không giới hạn', '4 ng'])
    expect(ask.calls[0].prompt).toContain('only how many people')
    expectPlan(plan)
    expect(plan.next.constraints.budget_vnd).toBeNull()
  })
  it('respects wishes', async () => {
    const [plain] = await talk(['mâm 4 người 1tr không lẩu không rượu'])
    expect(plain.dishes.filter((name) => isHotpot(name) || isDrink(name))).toEqual([])
    expect(plain.next.constraints.dislikes).toEqual([])
    const [family] = await talk(['mâm 4 người lớn 2 bé 1tr'])
    expect(family.next.constraints).toMatchObject({ adults: 4, children: 2 })
    expect(family.dishes.some(isDrink)).toBe(false)
    const [noSeafood] = await talk(['4 người không ăn hải sản, 1 triệu'])
    expect(noSeafood.dishes.filter((name) => /hải sản|[Tt]ôm|[Cc]á |Ốc|Nghêu|tép/.test(name))).toEqual([])
    const [named] = await talk(['mâm 4 người 1tr5 có gà ủ muối với cua hấp'])
    expect(named.dishes).toContain('Gà ủ muối')
    expect(named.notes).toContain('MARKET_PRICE: Cua hấp')
  })
  it('gives the model party, budget and notes', async () => {
    const [turn] = await talk(['mâm 4 người dưới 1 triệu'])
    expect(turn.calls[0].exchanges[0].result).toMatchObject({ party: { adults: 4, children: 0 }, budget: { max: 1_000_000, hard: true } })
  })
})

describe('editing the mâm on screen', () => {
  const start = 'mâm 4 người 1tr5 có lẩu thái'
  it('removes, swaps and adds only what was asked', async () => {
    const [first, noDrink, otherPot, chicken] = await talk([start, 'bỏ rượu', 'đổi lẩu khác', 'thêm món gà nướng muối ớt'])
    expect(first.dishes).toContain('Lẩu Thái')
    expect(noDrink.dishes).toEqual(first.dishes.filter((name) => !isDrink(name)))
    expect(otherPot.dishes.filter(isHotpot)).toHaveLength(1)
    expect(otherPot.dishes).not.toContain('Lẩu Thái')
    expect(kept(noDrink, otherPot)).toHaveLength(noDrink.dishes.length - 1)
    expect(chicken.dishes).toContain('Gà nướng muối ớt')
    for (const turn of [noDrink, otherPot, chicken]) expectPlan(turn)
  })
  it('understands edits without accents', async () => {
    const [, turn, next] = await talk(['mam 4 nguoi 1tr5 co lau thai', 'bo ruou di', 'doi lau khac'])
    expect(turn.dishes.some(isDrink)).toBe(false)
    expect(next.dishes.filter(isHotpot).length && !next.dishes.includes('Lẩu Thái')).toBe(true)
  })
  it('swaps one food for another', async () => {
    const [first, turn] = await talk(['mâm 4 người 1tr5 có ếch chiên mắm', 'đổi ếch chiên mắm sang lươn'])
    expect(turn.dishes).not.toContain('Ếch chiên mắm')
    expect(turn.dishes.some((name) => name.startsWith('Lươn'))).toBe(true)
    expect(kept(first, turn)).toHaveLength(first.dishes.length - 1)
    const [, grilled] = await talk([start, 'đổi món lẩu thành gà nướng'])
    expect(grilled.dishes.some(isHotpot)).toBe(false)
    expect(grilled.dishes).toContain('Gà nướng muối ớt')
    const [both, only] = await talk(['mâm 4 người 1tr5 có lẩu thái, gà nướng muối ớt', 'đổi món lẩu thành gà nướng muối ớt'])
    expect(both.dishes).toEqual(expect.arrayContaining(['Lẩu Thái', 'Gà nướng muối ớt']))
    expect(only.dishes).toEqual(both.dishes.filter((name) => !isHotpot(name)))
  })
  it('fits a new budget', async () => {
    const [first, cut, cheaper] = await talk([start, 'bớt tiền còn 800k', 'rẻ hơn chút'])
    expectPlan(cut, 800_000)
    expect(kept(first, cut).length).toBeGreaterThan(0)
    expect(cheaper.plan!.subtotal_vnd).toBeLessThan(cut.plan!.subtotal_vnd)
    expect(cheaper.next.constraints.is_hard_budget).toBe(true)
  })
  it('refreshes most of it', async () => {
    const [first, second] = await talk([start, 'đổi mâm khác đi'])
    expectPlan(second)
    expect(kept(first, second).length).toBeLessThan(first.dishes.length / 2)
  })
  it('asks for the total when people join an unknown party', async () => {
    const [, ask, plan] = await talk(['mâm 1 triệu', 'thêm 2 người nữa', '6'])
    expectAsk(ask)
    expectPlan(plan)
    expect(plan.next.constraints.adults).toBe(6)
  })
  it('explains what cannot be done and keeps the mâm', async () => {
    const [first, beer, crab] = await talk([start, 'thêm bia', 'thêm cua hấp'])
    expect(beer.notes).toContain('NOT_ON_MENU: bia')
    expect(crab.notes).toContain('MARKET_PRICE: Cua hấp')
    expect(crab.dishes).toEqual(first.dishes)
  })
  it('answers about the mâm without changing it', async () => {
    const turns = await talk([start, 'mâm này bao nhiêu tiền', 'đủ ăn không', 'mâm này đủ 4 người ăn không'])
    for (const turn of turns.slice(1)) expect(turn.dishes).toEqual(turns[0].dishes)
  })
  it('stays editable after a look at single dishes, and its budget does not hide them', async () => {
    const [first, hotpots, edited] = await talk(['mâm 4 người dưới 200k', 'có lẩu gì', 'đổi mâm khác'])
    expect(first.dishes.some(isHotpot)).toBe(false)
    expect(hotpots.listed).toHaveLength(4)
    expectPlan(edited, 200_000)
  })
  it('offers chips it understands', async () => {
    const [first] = await talk([start])
    expect(first.chips).toContain('Đổi mâm khác')
    expect(first.chips.includes('Bỏ rượu')).toBe(first.dishes.some(isDrink))
    for (const chip of first.chips) expectPlan((await talk([chip], first.next))[0])
    const [, dry] = await talk([start, 'bỏ rượu'])
    expect(dry.chips).not.toContain('Bỏ rượu')
  })
})

describe('what is not a mâm', () => {
  it.each(['có lẩu gì', 'món lẩu dưới 400k', 'lẩu thái bao nhiêu 1 nồi', 'đặc sản quán là gì', 'gợi ý món gà', 'ếch chiên mắm giá bao nhiêu', 'combo dồi sụn bao nhiêu',
    'món gà nào ngon'])('%s lists dishes, known party or not', async (message) => {
    for (const turn of [(await talk([message]))[0], (await talk(['4 người', message]))[1], (await talk(['mâm 4 người 1tr', message]))[1]]) {
      expect(turn.plan).toBeUndefined()
      expect(turn.cards.length).toBeGreaterThan(0)
    }
  })
  it('keeps the price of one dish apart from the mâm budget', async () => {
    const [, turn] = await talk(['mâm 4 người 1tr', 'món lẩu dưới 400k'])
    expect(turn.next.constraints.budget_vnd).toBe(1_000_000)
    expect(turn.listed.every(isHotpot)).toBe(true)
  })
  it.each(['4 người, còn bàn không', 'đặt bàn tối mai 7h 4 người', 'quán có nhận đặt tiệc cưới không', 'giao mâm 1 triệu tới nhà được không', 'cảm ơn', 'mình dị ứng tôm, mâm 4 người 1tr'])(
    '%s is answered as before', async (message) => {
      const [turn] = await talk([message])
      expect(turn.plan).toBeUndefined()
      expect(turn.next.constraints.meal_purpose).toBeUndefined()
    })
})

describe('foods the guest refuses', () => {
  afterEach(() => vi.restoreAllMocks())
  const seed = (value: number) => {
    let state = value
    vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 16807 + 11) % 2147483647) / 2147483647)
  }
  const SEAFOOD = /tôm|mực|cá(?!c)|ốc|sò|cua|nghêu|hải sản|tép|Lẩu Thái/iu
  it.each([
    ['mâm 1 triệu không hải sản', SEAFOOD], ['mam 1 trieu khong hai san', SEAFOOD], ['mâm 1tr đừng có hải sản nha', SEAFOOD], ['mâm 1tr ko có hải sản', SEAFOOD],
    ['mâm 1tr trừ hải sản', SEAFOOD], ['mâm 1tr k hải sản', SEAFOOD], ['mâm 1tr bỏ hải sản ra', SEAFOOD], ['mâm 1tr không hải sản được không', SEAFOOD],
    ['mam 1tr dung cho hai san', SEAFOOD], ['mâm 1tr không gà', /gà/iu], ['mâm 1tr không có bò', /bò/iu], ['mâm 1tr đừng cho ếch', /ếch/iu],
    ['mâm 1tr không lấy gà', /gà/iu], ['mâm 1tr không bò không gà', /bò|gà/iu], ['4 người 1tr, không thích lươn ếch', /lươn|ếch/iu],
  ] as const)('%s holds for the mâm and the next one', async (message, refused) => {
    for (let value = 1; value <= 8; value++) {
      seed(value * 7919)
      for (const turn of await talk([message, 'đổi mâm khác'])) {
        expectPlan(turn)
        expect(turn.dishes.filter((name) => refused.test(name))).toEqual([])
      }
    }
  })
  it.each([['bỏ hải sản ra', SEAFOOD], ['trừ hải sản', SEAFOOD], ['đừng có gà nữa', /gà/iu], ['khong lay ga nua', /gà/iu], ['không hải sản không bò', /bò|tôm|cá|ốc|nghêu|hải sản|tép|Lẩu Thái/iu]] as const)(
    '%s changes the mâm on screen', async (message, refused) => {
      for (let value = 1; value <= 8; value++) {
        seed(value * 104729)
        const [, edited, next] = await talk(['mâm 4 người 1tr2 có gà nướng muối ớt', message, 'đổi mâm khác'])
        for (const turn of [edited, next]) {
          expectPlan(turn)
          expect(turn.dishes.filter((name) => refused.test(name))).toEqual([])
          expect(turn.dishes.length).toBeGreaterThan(2)
        }
      }
    })
  it('takes a refusal back when the food is asked for again', async () => {
    const [, turn] = await talk(['mâm 1tr không hải sản', 'mâm hải sản 1tr'])
    expect(turn.next.constraints.dislikes).toEqual([])
    expect(turn.dishes.some((name) => SEAFOOD.test(name))).toBe(true)
  })
  it('refuses one sort of lẩu without refusing lẩu', async () => {
    const [turn] = await talk(['mâm 4 người 1tr không lẩu hải sản'])
    expect(turn.dishes).not.toContain('Lẩu hải sản')
    expect(turn.next.constraints.meal_purpose).not.toContain('hotpot')
    expect(turn.notes).not.toContain('NOT_SUITABLE')
  })
  it('answers what is in the mâm without changing it', async () => {
    const [first, turn] = await talk(['mâm 4 người 1tr2 có gà nướng muối ớt', 'mâm này không có gà à'])
    expect(turn.dishes).toEqual(first.dishes)
    expect(turn.next.constraints.dislikes).toEqual([])
  })
  it.each([['đừng cho món gà, gợi ý món khác', /gà/iu], ['món gì không phải hải sản', SEAFOOD], ['gợi ý món đừng có bò nha', /bò/iu], ['không gà thì có gì?', /gà/iu]] as const)(
    'also counts outside a mâm: %s', async (message, refused) => {
      const [turn] = await talk([message])
      expect(turn.listed.length).toBeGreaterThan(0)
      expect(turn.listed.filter((name) => refused.test(name))).toEqual([])
    })
})

describe('portions, superlatives and vegetarian mâm', () => {
  const portions = (turn: Turn, name: RegExp) => turn.plan!.lines.filter((line) => name.test(line.item.name)).reduce((sum, line) => sum + line.quantity, 0)
  it('sets the number of portions', async () => {
    const [first, salad, pots] = await talk(['mâm 4 người 1tr5 có lẩu thái, gỏi bắp bò rau thơm', 'lấy 2 phần gỏi', '2 nồi lẩu đi'])
    expect(portions(salad, /^Gỏi/)).toBe(2)
    expect(portions(pots, /^Lẩu/)).toBe(2)
    expect(pots.dishes).toEqual(first.dishes)
  })
  it('keeps a ceiling when more portions are asked for', async () => {
    const [first, turn] = await talk(['mâm 4 người dưới 900k có lẩu thái', '5 nồi lẩu đi'])
    expect(portions(turn, /^Lẩu/)).toBe(portions(first, /^Lẩu/))
    expect(turn.notes).toContain('OVER_BUDGET_LIMIT')
  })
  it('adds the most expensive priced dish or says why not', async () => {
    const [first, turn] = await talk(['mâm 4 người khoảng 1 triệu không lẩu', 'thêm món đắt nhất'])
    expect(turn.dishes).toHaveLength(first.dishes.length + 1)
    expect(turn.notes).toContain('PRICIEST_PRICED_DISH')
    const [, capped] = await talk(['mâm dưới 300k', 'thêm món đắt nhất'])
    expect(capped.notes).toContain('OVER_BUDGET_LIMIT')
    expect(capped.plan!.subtotal_vnd).toBeLessThanOrEqual(300_000)
  })
  it('tells the model that no dish is marked chay', async () => {
    const [turn] = await talk(['mâm chay 500k'])
    expect(turn.cards).toEqual([])
    expect(turn.calls).toHaveLength(1)
    expect(turn.calls[0].prompt).toContain('no dish marked chay')
  })
})
