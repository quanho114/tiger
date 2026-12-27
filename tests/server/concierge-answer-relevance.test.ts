import type pg from 'pg'
import { describe, expect, it } from 'vitest'
import { ConciergeLlmOrchestrator, type LlmToolCall } from '../../supabase/functions/_shared/concierge/llm.ts'
import { orchestrateGroundedTurn } from '../../supabase/functions/_shared/concierge/orchestrator.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import type { ConciergeV2SessionMutableState } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

const SPECIALTY = ['Đặc sản Tiger 345', 'Bếp trưởng khuyên dùng']
type Row = [name: string, category: string, min: number, max?: number, tags?: string[], description?: string]
const ROWS: Row[] = [
  ['Gà nướng muối ớt', 'Gà', 280, 300, SPECIALTY], ['Gà ủ muối', 'Gà', 300, 320, SPECIALTY], ['Gà luộc', 'Gà', 280, 300],
  ['Gà nấu cháo', 'Gà', 350, 400], ['Gà nấu nấm', 'Gà', 350, 400, undefined, 'Vị ngọt của gà ta cho cả bàn tiệc, thơm ngào ngạt'],
  ['Sườn nướng Tây Bắc', 'Heo & Bò', 200, 220, SPECIALTY], ['Sườn Thái chua cay', 'Heo & Bò', 250, 250, SPECIALTY],
  ['Bò nướng tảng', 'Heo & Bò', 200], ['Sườn cháy riềng', 'Heo & Bò', 220],
  ['Ốc nhồi ống tre', 'Hải sản', 150, 200, SPECIALTY], ['Hàu tái', 'Hải sản', 160], ['Mực cháy tỏi', 'Hải sản', 200, 250],
  ['Sò huyết cháy tỏi', 'Hải sản', 200], ['Tôm hấp', 'Hải sản', 250, 300], ['Nghêu hấp sả', 'Hải sản', 80, 100], ['Cua hấp', 'Hải sản', 300],
  ['Cá lăng nướng muối ớt', 'Cá', 150], ['Cá trứng chiên xù', 'Cá', 100, 110],
  ['Ếch um cà đắng', 'Ếch & Lươn', 160], ['Lươn xào sả ớt', 'Ếch & Lươn', 160],
  ['Gỏi rau má tép đồng', 'Gỏi & Rau', 50, 60, SPECIALTY], ['Gỏi cà đắng', 'Gỏi & Rau', 80, 100], ['Khoai tây lắc bơ', 'Gỏi & Rau', 60, 70],
  ['Rau muống xào bò', 'Gỏi & Rau', 100], ['Rau muống luộc', 'Gỏi & Rau', 60],
  ['Lẩu Thái', 'Lẩu', 250, 300, undefined, 'Nhúng thịt bò, tôm, mực và rau'], ['Lẩu hải sản', 'Lẩu', 250, 300], ['Lẩu tôm', 'Lẩu', 300, 350],
  ['Lẩu cá lăng', 'Lẩu', 250, 300], ['Lẩu cua đồng', 'Lẩu', 250, 300], ['Lẩu gà lá é', 'Lẩu', 250, 300],
  ['Cơm lam', 'Cơm · Mì · Miến', 22, 25, SPECIALTY], ['Cơm chiên hải sản', 'Cơm · Mì · Miến', 70, 80], ['Cơm chiên trứng', 'Cơm · Mì · Miến', 50],
  ['Combo dồi sụn', 'Món phụ', 280, 300, SPECIALTY], ['Rượu Minh Mạng', 'Đồ uống', 20],
]
const toRow = ([name, category_name, min, max = min, tags = ['Tiger 345'], description]: Row, index: number) => ({
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, name, category_name, category_id: null, description: description ?? null,
  price_vnd: min * 1000, pricing_mode: max > min ? 'range' : 'fixed', price_min: max > min ? min * 1000 : null, price_max: max > min ? max * 1000 : null,
  is_available: true, is_signature: tags === SPECIALTY, tags, spice_level: null, image_path: null,
})
const CATALOG = ROWS.map(toRow)
const SPECIALTIES = ROWS.filter((row) => row[4] === SPECIALTY).map((row) => row[0]).sort()

/** Plays a conversation; `call` is what the model would ask the search tool for. */
async function talk(messages: string[], options: { call?: LlmToolCall; catalog?: object[]; state?: ConciergeV2SessionMutableState } = {}) {
  const pool = { query: async (sql: string) => ({ rows: sql.includes('FROM public.menu_items m') ? options.catalog ?? CATALOG : [] }) } as unknown as pg.Pool
  const llm = new ConciergeLlmOrchestrator({ provider: 'openai', apiKey: 'test', customAdapter: async (_message, _history, context) => ({
    reply_text: 'Mình chưa có thông tin chắc chắn, bạn xem thẻ bên dưới nhé.',
    tool_calls: options.call && context.bounded?.tools.length ? [options.call] : [],
    tokens_used: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) })
  let next = options.state ?? emptyConciergeSession()
  const turns: Array<{ names: string[]; cards: Awaited<ReturnType<typeof orchestrateGroundedTurn>>['result']['cards']; next: ConciergeV2SessionMutableState }> = []
  for (const [index, message] of messages.entries()) {
    const now = new Date().toISOString()
    const turn = await orchestrateGroundedTurn({ protocol_version: 'concierge-v2', request_id: crypto.randomUUID(), message },
      { ...next, session_id: crypto.randomUUID(), capability_hash: 'x', state_version: index + 1, actor: { authenticated_user_id: null },
        created_at: now, idle_expires_at: now, absolute_expires_at: now, idempotency: [] }, pool, llm)
    next = turn.next
    turns.push({ next, cards: turn.result.cards, names: turn.result.cards.flatMap((card) => card.type === 'draft_suggestion' ? [card.item.name]
      : card.type === 'meal_plan' ? card.lines.map((line) => line.item.name) : card.type === 'menu_item_detail' ? [card.item.name] : []) })
  }
  return turns
}
const ask = async (message: string, options?: Parameters<typeof talk>[1]) => (await talk([message], options))[0]
const search = (args: object): LlmToolCall => ({ id: 'model', name: 'search_menu_items', arguments: args as Record<string, unknown> })
const SEAFOOD = /hải sản|tôm|mực|cá(?!\p{L})|ốc|hàu|sò|cua|nghêu|tép|Lẩu Thái/iu

describe('dislikes', () => {
  it.each(['không ăn hải sản', 'tôi không ăn hải sản, gợi ý món', 'khong an hai san', 'mình kiêng hải sản nha', 'gợi ý món không có hải sản'])(
    '%s filters this turn and later ones', async (message) => {
      const turns = await talk([message, 'gợi ý món đi', 'gợi ý mâm cho 4 người 1 triệu'])
      expect(turns[0].next.constraints.dislikes).toEqual(['Hải sản'])
      for (const { names } of turns) {
        expect(names.length).toBeGreaterThan(0)
        expect(names.filter((name) => SEAFOOD.test(name))).toEqual([])
      }
    })
  it('keeps accents apart: bò is not bơ, cá is not cà, cua is not "của"', async () => {
    const beef = await talk(['không ăn bò', 'có khoai tây không', 'có rau muống không'])
    expect(beef[1].names).toEqual(['Khoai tây lắc bơ'])
    expect(beef[2].names).toEqual(['Rau muống luộc'])
    const fish = await talk(['khong an ca', 'có cà đắng không', 'có cá không'])
    expect(fish[1].names.sort()).toEqual(['Gỏi cà đắng', 'Ếch um cà đắng'])
    expect(fish[2].names).toEqual([])
    expect((await talk(['không ăn cua', 'có gà nấu nấm không']))[1].names).toEqual(['Gà nấu nấm'])
  })
  it('does not read a question as a dislike', async () => {
    for (const message of ['có hải sản không', 'quán không có hải sản à?', 'có ăn được hải sản không?', 'không ăn gì']) {
      expect((await ask(message)).next.constraints.dislikes).toEqual([])
    }
    expect((await ask('có hải sản không')).names.length).toBeGreaterThan(0)
  })
  it('takes a dislike back', async () => {
    const turns = await talk(['không ăn hải sản', 'ăn được hải sản rồi'])
    expect(turns[0].next.constraints.dislikes).toEqual(['Hải sản'])
    expect(turns[1].next.constraints.dislikes).toEqual([])
  })
  it('holds when the model searches with its own words', async () => {
    const { names } = await ask('tôi không ăn hải sản, gợi ý món', { call: search({ query: 'món không hải sản' }) })
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((name) => SEAFOOD.test(name))).toEqual([])
  })
})

describe('vegetarian', () => {
  it.each(['có món chay không', 'tôi ăn chay', 'co mon chay khong', 'quán có đồ chay không'])('%s returns nothing when no dish says chay', async (message) => {
    expect((await ask(message)).names).toEqual([])
    expect((await ask(message, { call: search({ query: 'rau' }) })).names).toEqual([])
  })
  it('finds dishes the menu calls chay and remembers the guest', async () => {
    const catalog = [...CATALOG, toRow(['Đậu hũ sốt nấm chay', 'Món phụ', 60], 90)]
    expect((await ask('có món chay không', { catalog })).names).toEqual(['Đậu hũ sốt nấm chay'])
    expect((await talk(['mình ăn chay', 'gợi ý món đi'], { catalog }))[1].names).toEqual(['Đậu hũ sốt nấm chay'])
  })
  it('leaves cháy and bán chạy alone', async () => {
    expect((await ask('món cháy tỏi')).names).toEqual(expect.arrayContaining(['Sò huyết cháy tỏi', 'Mực cháy tỏi']))
    expect((await ask('muc chay toi gia bao nhieu')).names).toEqual(['Mực cháy tỏi'])
    for (const message of ['món nào bán chạy', 'mon nao ban chay']) expect((await ask(message)).names).toHaveLength(4)
  })
})

describe('greetings and accents', () => {
  it.each(['chào shop, có món gì ngon', 'chao shop, co mon gi ngon', 'shop ơi có món gì ngon'])('%s is an open question', async (message) => {
    const { names } = await ask(message)
    expect(names).toHaveLength(4)
    expect(names).not.toContain('Gà nấu cháo')
  })
  it.each(['có cháo không', 'co chao ga khong', 'chào shop, có cháo không'])('%s finds the porridge', async (message) => {
    expect((await ask(message)).names).toEqual(['Gà nấu cháo'])
  })
  it('matches the food that was typed', async () => {
    for (const message of ['có cá không', 'co ca khong']) {
      const { names } = await ask(message)
      expect(names).toEqual(expect.arrayContaining(['Cá lăng nướng muối ớt', 'Cá trứng chiên xù']))
      expect(names.filter((name) => name.includes('cà đắng'))).toEqual([])
    }
    for (const message of ['có bò không', 'co bo khong']) expect((await ask(message)).names.sort()).toEqual(['Bò nướng tảng', 'Rau muống xào bò'])
    expect((await ask('có bơ không')).names).toEqual(['Khoai tây lắc bơ'])
    expect((await ask('ga nuong muoi ot gia bao nhieu')).names).toEqual(['Gà nướng muối ớt'])
    expect((await ask('có lẫu không')).names).toHaveLength(4)
    expect((await ask('có phở không')).names).toEqual([])
  })
})

describe('specialties', () => {
  it.each(['món đặc sản của quán', 'đặc sản ở đây là gì', 'quán có đặc sản gì', 'quan co dac san gi', 'dac san o day la gi'])('%s lists all of them', async (message) => {
    expect((await ask(message)).names.sort()).toEqual(SPECIALTIES)
    expect((await talk(['4 người', message]))[1].names.sort()).toEqual(SPECIALTIES)
  })
  it.each([{ query: 'đặc sản', limit: 1 }, { query: 'gà' }, {}])('ignores the model limit and query %j', async (args) => {
    const { names, next } = await ask('đặc sản ở đây là gì', { call: search(args) })
    expect(names.sort()).toEqual(SPECIALTIES)
    expect(next.pending_items).toHaveLength(8)
  })
  it('has room for more than eight', async () => {
    const catalog = [...CATALOG, ...['Heo rẫy nướng', 'Cá suối nướng'].map((name, index) => toRow([name, 'Món phụ', 200, 200, SPECIALTY], 90 + index))]
    expect((await ask('quán có đặc sản gì', { catalog })).names).toHaveLength(10)
  })
  it('still applies price and dislikes', async () => {
    expect((await ask('đặc sản dưới 200k')).names.sort()).toEqual(['Cơm lam', 'Gỏi rau má tép đồng', 'Ốc nhồi ống tre'].sort())
    expect((await talk(['không ăn gà', 'có đặc sản gì']))[1].names.sort()).toEqual(SPECIALTIES.filter((name) => !name.startsWith('Gà')))
  })
  it('keeps every other search at four', async () => {
    for (const message of ['có món gì ngon', 'gợi ý món lẩu', 'có hải sản không']) {
      expect((await ask(message, { call: search({ query: 'món', limit: 8 }) })).names).toHaveLength(4)
    }
    expect((await ask('có món gì ngon', { call: search({ query: 'đặc sản', limit: 8 }) })).names).toHaveLength(4)
  })
})

describe('follow-ups', () => {
  const isHotpot = (name: string) => name.startsWith('Lẩu')
  it.each(['còn món nào nữa không', 'món khác đi', 'còn gì khác không', 'con mon nao khac khong'])('%s continues the hotpot topic', async (message) => {
    const [first, second, third, fourth] = await talk(['gợi ý món lẩu', message, 'còn gì khác không', message])
    expect(first.names).toHaveLength(4)
    expect(second.names).toHaveLength(2)
    expect([...first.names, ...second.names].every(isHotpot)).toBe(true)
    expect(second.names.filter((name) => first.names.includes(name))).toEqual([])
    expect([third.names, fourth.names]).toEqual([[], []])
  })
  it('works for a known party and past an unrelated question', async () => {
    const turns = await talk(['4 người', 'gợi ý món lẩu', 'cảm ơn shop', 'món khác đi'])
    expect(turns[1].names).toHaveLength(4)
    expect(turns[3].names).toHaveLength(2)
    expect(turns[3].names.every(isHotpot)).toBe(true)
  })
  it('does not leak an old topic into a new one', async () => {
    const turns = await talk(['gợi ý món lẩu', 'có món gà nào', 'món khác đi', 'có món gì ngon', 'ngoài lẩu còn gì khác không'])
    expect(turns[2].names.length).toBeGreaterThan(0)
    expect(turns[2].names.every((name) => /gà/iu.test(name))).toBe(true)
    expect(turns[3].names.some(isHotpot)).toBe(false)
    expect(turns[4].names.length).toBeGreaterThan(0)
    expect(turns[4].names.some(isHotpot)).toBe(false)
  })
  it('keeps the price ceiling of the topic', async () => {
    const [, second] = await talk(['món gà dưới 340k', 'còn món nào nữa không'])
    expect(second.names).toEqual([])
  })
  it('falls back to the last shown dishes when the transcript was trimmed', async () => {
    const [first] = await talk(['gợi ý món lẩu'])
    const { names } = await ask('món khác đi', { state: { ...first.next, transcript: [] } })
    expect(names).toHaveLength(2)
    expect(names.every(isHotpot)).toBe(true)
  })
})

describe('replacing a suggestion', () => {
  it('offers other dishes on the same topic', async () => {
    const [first, second] = await talk(['gợi ý món lẩu', 'đổi món lẩu thái'])
    expect(second.names.length).toBeGreaterThan(0)
    expect(second.names.every((name) => name.startsWith('Lẩu') && name !== 'Lẩu Thái' && !first.names.includes(name))).toBe(true)
  })
  it('moves on when the topic itself is rejected, whatever the model searches for', async () => {
    const [, second] = await talk(['có bò không', 'đổi món bò nướng tảng'], { call: search({ query: 'bò nướng tảng' }) })
    expect(second.names.length).toBeGreaterThan(0)
    expect(second.names).not.toContain('Bò nướng tảng')
    const [open, replaced] = await talk(['có món gì ngon', 'đổi món cơm lam'])
    expect(replaced.names).toHaveLength(4)
    expect(replaced.names.filter((name) => open.names.includes(name))).toEqual([])
  })
})
