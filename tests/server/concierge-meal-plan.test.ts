import { describe, expect, it } from 'vitest'
import { planMeal, type MealRequest } from '../../supabase/functions/_shared/concierge/meal-planner.ts'
import { ConciergeV2CardSchema, type ConciergeV2MenuCandidate } from '../../supabase/functions/_shared/contracts/concierge-v2.ts'

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const menu: ConciergeV2MenuCandidate[] = ([
  ['Gà', 'Gà nướng muối ớt', 280, 300, true], ['Gà', 'Gà ủ muối', 300, 320, true], ['Gà', 'Gà luộc', 280, 300],
  ['Gà', 'Gà chiên nước mắm', 280, 300], ['Gà', 'Gà nấu nấm', 350, 400],
  ['Heo & Bò', 'Sườn nướng Tây Bắc', 200, 220, true], ['Heo & Bò', 'Sườn Thái chua cay', 250, 250, true],
  ['Heo & Bò', 'Bò nướng tảng', 200, 200], ['Heo & Bò', 'Dồi trường', 0, 0],
  ['Hải sản', 'Mực chiên xù', 200, 250], ['Hải sản', 'Nghêu hấp sả', 80, 100], ['Hải sản', 'Tôm hấp', 250, 300], ['Hải sản', 'Cua hấp', 0, 0],
  ['Cá', 'Cá trứng chiên giòn', 100, 110], ['Cá', 'Cá trứng chiên xù', 100, 110], ['Cá', 'Cá lăng kho tộ', 150, 150],
  ['Ếch & Lươn', 'Ếch chiên mắm', 130, 130], ['Ếch & Lươn', 'Lươn xào sả ớt', 160, 160], ['Ếch & Lươn', 'Ếch um chuối', 160, 160],
  ['Gỏi & Rau', 'Gỏi rau má tép đồng', 50, 60, true], ['Gỏi & Rau', 'Gỏi bắp bò rau thơm', 150, 200],
  ['Gỏi & Rau', 'Rau muống luộc', 50, 60], ['Gỏi & Rau', 'Rau muống xào bò', 100, 100], ['Gỏi & Rau', 'Khoai tây lắc bơ', 60, 70],
  ['Lẩu', 'Lẩu Thái', 250, 300], ['Lẩu', 'Lẩu cá lăng', 250, 300], ['Lẩu', 'Lẩu hải sản', 250, 300], ['Lẩu', 'Lẩu tôm', 300, 350],
  ['Cơm · Mì · Miến', 'Cơm lam', 22, 25, true], ['Cơm · Mì · Miến', 'Cơm chiên trứng', 50, 60], ['Cơm · Mì · Miến', 'Cơm chiên bò', 100, 100],
  ['Cơm · Mì · Miến', 'Mì / Miến xào lòng gà', 60, 70],
  ['Món phụ', 'Combo dồi sụn', 280, 300, true], ['Món phụ', 'Đậu hũ non hấp hành', 60, 70],
  ['Đồ uống', 'Rượu ba kích', 50, 50], ['Đồ uống', 'Rượu ba kích đặc biệt', 100, 100], ['Đồ uống', 'Rượu chuối hột', 20, 20],
] as [string, string, number, number, boolean?][]).map(([category_name, name, low, high, special], index) => ({
  id: `10000000-0000-4001-8000-${String(index + 1).padStart(12, '0')}`, name, category_name, price_vnd: low * 1000,
  pricing_mode: high === 0 ? 'market' : low === high ? 'fixed' : 'range',
  ...(low === high ? {} : { price_min: low * 1000, price_max: high * 1000 }),
  is_available: true, is_signature: special === true, safety_state: 'allergen_unknown', provenance: 'catalog:live_menu',
  tags: special ? ['Đặc sản Tiger 345'] : [],
}))
const id = (name: string) => menu.find((dish) => dish.name === name)!.id
const idsIn = (category: string) => menu.filter((dish) => dish.category_name === category).map((dish) => dish.id)
const adults = (count: number, children = 0) => ({ adults: count, children })
const run = (request: Omit<MealRequest, 'dishes'> & { dishes?: MealRequest['dishes'] }, seed = 1) =>
  planMeal({ dishes: menu, random: seeded(seed), ...request })
type Result = ReturnType<typeof planMeal>
const names = (result: Result) => result.plan!.lines.map((line) => line.item.name)
const inCategory = (result: Result, category: string) => result.plan!.lines.filter((line) => line.item.category_name === category)
const asCurrent = (result: Result) => result.plan!.lines.map((line) => ({ menu_item_id: line.item.id, quantity: line.quantity }))
const seeds = Array.from({ length: 15 }, (_, index) => index + 1)
const parties = [undefined, adults(1), adults(2), adults(4), adults(2, 2), adults(6), adults(10), adults(20), adults(30)]
const budgets = [85_000, 100_000, 200_000, 350_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 50_000_000]

describe('planMeal', () => {
  it('keeps every plan inside a hard budget and the card limits', () => {
    for (const max of budgets) for (const party of parties) for (const seed of seeds.slice(0, 5)) {
      const { plan } = run({ party, budget: { max, hard: true } }, seed)
      expect(plan, `${max} ${JSON.stringify(party)}`).not.toBeNull()
      const maximum = plan!.lines.reduce((sum, { item, quantity }) => sum + (item.price_max ?? item.price_vnd) * quantity, 0)
      const minimum = plan!.lines.reduce((sum, { item, quantity }) => sum + (item.price_min ?? item.price_vnd) * quantity, 0)
      expect(maximum).toBeLessThanOrEqual(max)
      expect([plan!.subtotal_min_vnd, plan!.subtotal_max_vnd, plan!.subtotal_vnd]).toEqual([minimum, maximum, maximum])
      expect(plan!.lines.length).toBeGreaterThanOrEqual(2)
      expect(new Set(plan!.lines.map((line) => line.item.id)).size).toBe(plan!.lines.length)
      expect(plan!.lines.every((line) => line.item.pricing_mode !== 'market')).toBe(true)
      ConciergeV2CardSchema.parse({ type: 'meal_plan', plan_id: crypto.randomUUID(), ...plan!,
        lines: plan!.lines.map((line) => ({ ...line, suggestion_id: crypto.randomUUID() })) })
    }
  })

  it('exceeds a soft budget by at most 5% and says so', () => {
    for (const max of budgets) for (const seed of seeds) {
      const result = run({ party: adults(4), budget: { max, hard: false } }, seed)
      expect(result.plan!.subtotal_vnd).toBeLessThanOrEqual(max * 1.05)
      expect(result.notes.includes('OVER_SOFT_BUDGET')).toBe(result.plan!.subtotal_vnd > max)
    }
  })

  it.each([0, -5, 1_000, 40_000])('has no plan for %d', (max) =>
    expect(run({ party: adults(2), budget: { max, hard: true } }).plan).toBeNull())

  it('builds a sensible mâm of about 1 million for four', () => {
    let hotpots = 0
    for (const seed of seeds) {
      const result = run({ party: adults(4), budget: { max: 1_000_000, hard: true } }, seed)
      expect(result.plan!.subtotal_vnd).toBeGreaterThanOrEqual(750_000)
      expect(inCategory(result, 'Gỏi & Rau').length).toBeGreaterThan(0)
      expect(inCategory(result, 'Đồ uống').length).toBeLessThanOrEqual(1)
      expect(inCategory(result, 'Lẩu').length).toBeLessThanOrEqual(1)
      expect(names(result).filter((name) => name.startsWith('Cá trứng')).length).toBeLessThanOrEqual(1)
      expect(names(result).filter((name) => name.startsWith('Cơm chiên')).length).toBeLessThanOrEqual(1)
      expect(result.notes).toContain('PORTIONS_ESTIMATED')
      hotpots += inCategory(result, 'Lẩu').length
    }
    expect(hotpots).toBeGreaterThanOrEqual(seeds.length * 0.7)
  })

  it('stops at what the party can eat and reports the rest of the budget', () => {
    const result = run({ party: adults(2), budget: { max: 10_000_000, hard: true } })
    expect(result.plan!.subtotal_vnd).toBeLessThan(1_500_000)
    expect(result.notes).toContain('BUDGET_LEFT_OVER')
  })

  it('serves more food to larger parties and favours specialties without a budget', () => {
    for (const seed of seeds) {
      const [small, large] = [4, 20].map((count) => run({ party: adults(count), budget: { hard: false, unlimited: true } }, seed))
      expect(large.plan!.subtotal_vnd).toBeGreaterThan(small.plan!.subtotal_vnd * 2)
      expect(small.plan!.lines.some((line) => line.item.is_signature)).toBe(true)
      expect(large.notes).not.toContain('BUDGET_LEFT_OVER')
    }
  })

  it('explains a missing hotpot and never pours alcohol for children or those who avoid it', () => {
    for (const seed of seeds) {
      expect(run({ party: adults(2), budget: { max: 300_000, hard: true } }, seed).notes).toContain('NO_HOTPOT_BUDGET')
      expect(inCategory(run({ party: adults(2, 2) }, seed), 'Đồ uống')).toEqual([])
      expect(inCategory(run({ party: adults(4), alcohol: 'avoid', hotpot: 'avoid' }, seed), 'Đồ uống')).toEqual([])
      expect(inCategory(run({ party: adults(4), hotpot: 'avoid' }, seed), 'Lẩu')).toEqual([])
      expect(inCategory(run({ party: adults(2, 2), alcohol: 'want' }, seed), 'Đồ uống')).toHaveLength(1)
    }
    const withoutHotpot = menu.filter((dish) => dish.category_name !== 'Lẩu')
    expect(run({ dishes: withoutHotpot, party: adults(4) }).notes).toContain('NO_HOTPOT_AVAILABLE')
  })

  it('says when the food is clearly too little for a known party, but not for a light mâm', () => {
    const noted = (people: number | undefined, max: number, seed: number) =>
      run({ party: people ? adults(people) : undefined, budget: { max, hard: true } }, seed).notes.includes('NOT_ENOUGH_FOR_PARTY')
    for (const seed of seeds) {
      expect(noted(30, 100_000, seed)).toBe(true)
      expect(noted(10, 300_000, seed)).toBe(true)
      expect(noted(20, 200_000, seed)).toBe(true)
      expect(noted(10, 1_000_000, seed)).toBe(false)
      expect(noted(4, 500_000, seed)).toBe(false)
      expect(noted(2, 300_000, seed)).toBe(false)
      expect(noted(undefined, 100_000, seed)).toBe(false)
    }
    for (const max of budgets) for (const party of parties) {
      const { notes } = run({ party, budget: { max, hard: true } })
      expect(notes.includes('NOT_ENOUGH_FOR_PARTY') && notes.includes('BUDGET_LEFT_OVER')).toBe(false)
    }
  })

  it('honours the theme and named dishes', () => {
    for (const seed of seeds) {
      const budget = { max: 1_500_000, hard: true }
      const chicken = run({ party: adults(4), budget, theme: idsIn('Gà'), themeOnly: true }, seed)
      expect(inCategory(chicken, 'Gà').length).toBeGreaterThanOrEqual(2)
      for (const category of ['Heo & Bò', 'Hải sản', 'Cá', 'Ếch & Lươn', 'Lẩu']) expect(inCategory(chicken, category)).toEqual([])
      const named = run({ party: adults(4), budget, mustInclude: [id('Ếch um chuối'), id('Lẩu tôm')] }, seed)
      expect(names(named)).toEqual(expect.arrayContaining(['Ếch um chuối', 'Lẩu tôm']))
    }
    const tooDear = run({ party: adults(2), budget: { max: 200_000, hard: true }, mustInclude: [id('Lẩu tôm')] })
    expect(tooDear.notes).toContain('CHANGE_NOT_POSSIBLE')
    expect(tooDear.plan!.subtotal_vnd).toBeLessThanOrEqual(200_000)
    expect(run({ party: adults(4), mustInclude: [id('Cua hấp')] }).notes).toContain('CHANGE_NOT_POSSIBLE')
  })

  it('varies between calls and is deterministic for one seed', () => {
    const request = { party: adults(4), budget: { max: 1_000_000, hard: true } }
    const different = new Set(seeds.map((seed) => names(run(request, seed)).sort().join()))
    expect(different.size).toBeGreaterThanOrEqual(12)
    expect(run(request, 7)).toEqual(run(request, 7))
  })

  it('refreshes most dishes', () => {
    for (const seed of seeds) {
      const request = { party: adults(4), budget: { max: 1_000_000, hard: true } }
      const first = run(request, seed)
      const second = run({ ...request, current: asCurrent(first), change: { kind: 'refresh' } }, seed)
      const shared = names(second).filter((name) => names(first).includes(name))
      expect(shared.length).toBeLessThanOrEqual(Math.floor(names(second).length / 3))
    }
  })
})

describe('planMeal adjust', () => {
  const current = ['Rượu ba kích đặc biệt', 'Gỏi bắp bò rau thơm', 'Lẩu cá lăng', 'Sườn nướng Tây Bắc', 'Ếch chiên mắm']
    .map((name) => ({ menu_item_id: id(name), quantity: 1 }))
  const base = { party: adults(4), budget: { max: 1_000_000, hard: true }, current }
  const without = (name: string) => current.filter((line) => line.menu_item_id !== id(name))

  it('removes only the drink', () => {
    const removed = run({ ...base, change: { kind: 'adjust', removeIds: idsIn('Đồ uống') } })
    expect(asCurrent(removed)).toEqual(without('Rượu ba kích đặc biệt'))
    expect(removed.notes).not.toContain('CHANGE_NOT_POSSIBLE')
    expect(asCurrent(run({ ...base, alcohol: 'avoid', change: { kind: 'adjust' } }))).toEqual(without('Rượu ba kích đặc biệt'))
  })

  it('swaps only the hotpot, also when every hotpot id is passed', () => {
    for (const seed of seeds) {
      const swapped = run({ ...base, change: { kind: 'adjust', replaceIds: idsIn('Lẩu'), replaceWith: idsIn('Lẩu') } }, seed)
      expect(inCategory(swapped, 'Lẩu')).toHaveLength(1)
      expect(names(swapped)).not.toContain('Lẩu cá lăng')
      expect(asCurrent(swapped).filter((line) => !idsIn('Lẩu').includes(line.menu_item_id))).toEqual(without('Lẩu cá lăng'))
      expect(swapped.plan!.subtotal_vnd).toBeLessThanOrEqual(1_000_000)
    }
  })

  it('adds one chicken dish when the budget allows, and says so when it does not', () => {
    const change = { kind: 'adjust' as const, addIds: idsIn('Gà') }
    const added = run({ ...base, budget: { max: 1_500_000, hard: true }, change })
    expect(asCurrent(added).slice(0, 5)).toEqual(current)
    expect(inCategory(added, 'Gà')).toHaveLength(1)
    const refused = run({ ...base, change })
    expect(asCurrent(refused)).toEqual(current)
    expect(refused.notes).toContain('CHANGE_NOT_POSSIBLE')
    const soft = run({ ...base, budget: { max: 1_000_000, hard: false }, change })
    expect(asCurrent(soft).slice(0, 5)).toEqual(current)
    expect(soft.notes).toContain('OVER_SOFT_BUDGET')
    // A later small edit must not undo the accepted overrun.
    const later = run({ ...base, budget: { max: 1_000_000, hard: false }, current: asCurrent(soft),
      change: { kind: 'adjust', removeIds: idsIn('Đồ uống') } })
    expect(asCurrent(later)).toEqual(asCurrent(soft).slice(1))
  })

  it('reports a change that cannot be made', () => {
    const nothing = run({ ...base, change: { kind: 'adjust', replaceIds: [id('Lẩu cá lăng')], replaceWith: [] } })
    expect(asCurrent(nothing)).toEqual(current)
    expect(nothing.notes).toContain('CHANGE_NOT_POSSIBLE')
    expect(run({ ...base, change: { kind: 'adjust', removeIds: [id('Gà luộc')] } }).notes).toContain('CHANGE_NOT_POSSIBLE')
  })

  it('fits a lower budget while keeping most dishes', () => {
    for (const seed of seeds) {
      const cheaper = run({ ...base, budget: { max: 800_000, hard: true }, change: { kind: 'adjust' } }, seed)
      expect(cheaper.plan!.subtotal_vnd).toBeLessThanOrEqual(800_000)
      expect(asCurrent(cheaper).filter((line) => current.some((old) => old.menu_item_id === line.menu_item_id)).length).toBeGreaterThanOrEqual(3)
    }
  })

  it('says after an edit or refit that the mâm is too little for the party', () => {
    const refit = run({ ...base, party: adults(20), change: { kind: 'adjust' } })
    expect(refit.notes).toContain('NOT_ENOUGH_FOR_PARTY')
    const small = [id('Gỏi rau má tép đồng'), id('Cơm chiên trứng'), id('Ếch chiên mắm')].map((dish) => ({ menu_item_id: dish, quantity: 1 }))
    const edited = { party: adults(4), budget: { max: 150_000, hard: true }, current: small }
    expect(run({ ...edited, change: { kind: 'adjust', removeIds: [id('Ếch chiên mắm')] } }).notes).toContain('NOT_ENOUGH_FOR_PARTY')
    const roomy = run({ ...edited, budget: { max: 1_000_000, hard: true }, change: { kind: 'adjust', removeIds: [id('Ếch chiên mắm')] } })
    expect(roomy.notes).toContain('BUDGET_LEFT_OVER')
    expect(roomy.notes).not.toContain('NOT_ENOUGH_FOR_PARTY')
    expect(run({ ...base, change: { kind: 'adjust', removeIds: idsIn('Đồ uống') } }).notes).not.toContain('NOT_ENOUGH_FOR_PARTY')
  })

  it('only adds food for more people', () => {
    for (const seed of seeds) {
      const grown = run({ ...base, party: adults(8), budget: { max: 2_000_000, hard: true }, change: { kind: 'adjust' } }, seed)
      for (const line of current)
        expect(asCurrent(grown).find((next) => next.menu_item_id === line.menu_item_id)?.quantity ?? 0).toBeGreaterThanOrEqual(line.quantity)
      expect(grown.plan!.subtotal_vnd).toBeGreaterThan(1_000_000)
      expect(grown.plan!.subtotal_vnd).toBeLessThanOrEqual(2_000_000)
    }
  })
})
