import { z } from 'zod'
import { ConciergeV2MenuCandidateSchema, type ConciergeV2MenuCandidate } from '../contracts/concierge-v2.ts'
import type { KnowledgeSnapshot } from './knowledge.ts'
import { normalizeIntent } from './understanding/normalizer.ts'

export const MealPlanSchema = z.object({
  lines: z.array(z.object({ item: ConciergeV2MenuCandidateSchema, quantity: z.number().int().min(1).max(99) }).strict()).min(1).max(30),
  /** Highest possible total: a dish priced by range counts at its price_max. */
  subtotal_vnd: z.number().int().nonnegative(),
  subtotal_min_vnd: z.number().int().nonnegative(),
  subtotal_max_vnd: z.number().int().nonnegative(),
  validation_status: z.enum(['PASS', 'WARNING']),
  warnings: z.array(z.string().max(200)).max(3),
}).strict()
export const MealPlansSchema = z.array(MealPlanSchema).max(2)
export type MealPlan = z.infer<typeof MealPlanSchema>

// ---------------------------------------------------------------------------
// planMeal: pure mâm planner. It only returns facts (plan + notes); every
// sentence to the guest is written by the model.
//
// Size rule (the menu has no serving data, so this is an estimate):
// - Each dish has a weight: lẩu 2, a whole-chicken dish 1.5, other mains 1,
//   rice/noodles 0.8, gỏi/rau/side 0.7, one cơm lam 0.3, drinks 0.
// - A party of d diners (children and appetite scaled by the serving config)
//   needs about 0.8 + 0.95 * d; a rich budget may stretch it by 25%, then the
//   planner stops and the rest of the budget is left over.
// - About one lẩu per 4-5 diners, one cơm lam per person, one drink per 5
//   adults (per 3 when they want to drink). Other dishes get about one portion
//   per 7 diners, so big groups get larger quantities, not endless dish kinds.
// - Unknown party: one diner per 200k up to 2 million, then one per 350k.
// ---------------------------------------------------------------------------

export interface MealBudget { min?: number; max?: number; hard: boolean; unlimited?: boolean }
export type MealChange =
  | { kind: 'refresh' }
  | { kind: 'adjust'; removeIds?: string[]; replaceIds?: string[]; replaceWith?: string[]; addIds?: string[] }
export interface MealRequest {
  dishes: ConciergeV2MenuCandidate[]
  /** undefined = unknown */
  party?: { adults: number; children: number }
  appetite?: 'light' | 'normal' | 'heavy'
  budget?: MealBudget
  alcohol?: 'avoid' | 'want'
  hotpot?: 'avoid' | 'want'
  /** Dish ids the guest leans towards; themeOnly limits mains to them. */
  theme?: string[]
  themeOnly?: boolean
  mustInclude?: string[]
  /** The mâm being edited or replaced. */
  current?: { menu_item_id: string; quantity: number }[]
  /**
   * An adjust without ids refits the current mâm to a new party or budget;
   * with ids it touches only those lines unless the budget forces more.
   */
  change?: MealChange
  servingProfiles?: KnowledgeSnapshot['servingProfiles']
  servingConfig?: KnowledgeSnapshot['config']
  random?: () => number
}
export type MealNote = 'NO_HOTPOT_BUDGET' | 'NO_HOTPOT_AVAILABLE' | 'NO_DRINK' | 'BUDGET_LEFT_OVER' |
  'PORTIONS_ESTIMATED' | 'OVER_SOFT_BUDGET' | 'CHANGE_NOT_POSSIBLE' | 'NOT_ENOUGH_FOR_PARTY'

type Role = 'drink' | 'veg' | 'hotpot' | 'main' | 'side' | 'carb'
interface Dish {
  item: ConciergeV2MenuCandidate
  low: number
  high: number
  role: Role
  alcoholic: boolean
  perPerson: boolean
  weight: number
  peopleMax: number | null
  family: string
  cooking: string
  spicy: boolean
  special: boolean
  themed: boolean
  mood: number
}
interface Line { dish: Dish; quantity: number }

// Weights are rough, so only a mâm below half the estimated need is called too
// little; a light one (10 people for 1 million reaches about 70%) is not.
const NOT_ENOUGH_SHARE = 0.5
const ROLE_ORDER: Role[] = ['drink', 'veg', 'hotpot', 'main', 'side', 'carb']
const MAX_LINES = 30
const COOKING: [string, RegExp][] = [
  ['grill', /\bnuong\b/], ['fry', /\b(?:chien|lac)\b/], ['steam', /\b(?:hap|luoc)\b/], ['stirfry', /\bxao (?!mang)/],
  ['soup', /\b(?:nau|um|xao mang|nhung|chao)\b/], ['braise', /\b(?:kho|gia cay)\b/], ['sauce', /\bsot\b/],
  ['garlic', /\bchay\b/], ['salad', /\bgoi\b/],
]
const COOKING_WORD = /\s(?:nuong|chien|hap|luoc|xao|nau|um|nhung|kho|gia|sot|chay|bop|lac|nhoi|thai|nup|tai)\b.*$/

/** Price bounds, or null when the price is not known well enough to add up. */
function priceBounds(item: ConciergeV2MenuCandidate): [number, number] | null {
  const mode = item.pricing_mode ?? 'fixed'
  if (mode === 'fixed') return item.price_vnd > 0 ? [item.price_vnd, item.price_vnd] : null
  if (mode !== 'range' || !item.price_max) return null
  const low = item.price_min ?? item.price_vnd
  return [Math.min(low, item.price_max), Math.max(item.price_vnd, item.price_max)]
}

function describeDish(item: ConciergeV2MenuCandidate, request: MealRequest, theme: Set<string>, random: () => number): Dish | null {
  const bounds = priceBounds(item)
  if (!bounds || item.is_available === false) return null
  const name = normalizeIntent(item.name)
  const category = normalizeIntent(item.category_name ?? '')
  const profile = request.servingProfiles?.[item.id]
  const serving = profile?.confidence === 'restaurant_defined' && profile.people_max > 0 ? profile : null
  const profileRole: string | undefined = serving?.meal_role ?? item.meal_role
  let role: Role
  if (/\b(?:do uong|nuoc uong|ruou|bia)\b/.test(category) || ['drink', 'alcohol'].includes(profileRole ?? '')) role = 'drink'
  else if (/\blau\b/.test(category) || /^lau\b/.test(name)) role = 'hotpot'
  else if (/\b(?:goi|rau)\b/.test(category)) role = /^khoai\b/.test(name) ? 'side' : 'veg'
  else if (/\b(?:com|mi|mien)\b/.test(category)) role = 'carb'
  // The side category also holds full dishes; their price gives them away.
  else if (/\b(?:mon phu|trang mieng)\b/.test(category)) role = bounds[1] >= 150_000 ? 'main' : 'side'
  else if (profileRole === 'soup_hotpot') role = 'hotpot'
  else if (profileRole === 'vegetable') role = 'veg'
  else if (profileRole === 'carb') role = 'carb'
  else if (profileRole === 'side' || profileRole === 'dessert') role = 'side'
  else role = 'main'
  const perPerson = /^com lam\b/.test(name)
  const base = role === 'drink' ? 0 : role === 'hotpot' ? 2 : perPerson ? 0.3 : role === 'carb' ? 0.8
    : role === 'veg' || role === 'side' ? 0.7 : /^ga\b/.test(name) ? 1.5 : 1
  return {
    item, low: bounds[0], high: bounds[1], role, perPerson,
    alcoholic: role === 'drink' && /\b(?:ruou|bia|vodka|whisky|vang)\b/.test(name),
    weight: serving && !perPerson ? base * Math.min(3, Math.max(0.3, serving.people_max / 4)) : base,
    peopleMax: serving?.people_max ?? null,
    family: role === 'drink' || role === 'hotpot' ? role : role === 'veg' || (role === 'carb' && !perPerson)
      ? name.split(' ')[0] : name.replace(COOKING_WORD, ''),
    cooking: role === 'drink' || role === 'hotpot' ? role : COOKING.find(([, pattern]) => pattern.test(name))?.[0] ?? name,
    spicy: /\b(?:ot|cay|sa te|thai)\b/.test(name) || (item.spice_level ?? 0) > 1,
    special: item.is_signature === true || item.tags?.some(tag => /\bdac san\b/.test(normalizeIntent(tag))) === true,
    themed: theme.has(item.id),
    // One random taste per call: different calls prefer different dishes.
    mood: (random() - 0.5) * 2.4,
  }
}

const totalHigh = (lines: Line[]) => lines.reduce((sum, line) => sum + line.dish.high * line.quantity, 0)

export function planMeal(request: MealRequest): { plan: MealPlan | null; notes: MealNote[] } {
  const random = request.random ?? Math.random
  const notes = new Set<MealNote>()
  const budget = request.budget?.unlimited ? undefined : request.budget
  const max = budget?.max
  if (max !== undefined && !(max > 0)) return { plan: null, notes: [] }
  const floor = budget?.min && budget.min > 0 ? Math.min(budget.min, max ?? Infinity) : 0
  let ceiling = max === undefined ? Infinity : budget!.hard ? max : Math.floor(max * 1.05)

  const adults = request.party?.adults ?? 0
  const children = request.party?.children ?? 0
  const partyKnown = adults + children > 0
  const config = request.servingConfig
  const reference = max ?? (floor || 800_000)
  const guessed = Math.min(150, Math.max(1, reference <= 2_000_000 ? reference / 200_000 : 10 + (reference - 2_000_000) / 350_000))
  const heads = partyKnown ? adults + children : Math.max(1, Math.round(guessed))
  const drinkers = partyKnown ? adults : heads
  const appetite = config?.appetite_factors[request.appetite ?? 'normal'] ??
    { light: 0.8, normal: 1, heavy: 1.25 }[request.appetite ?? 'normal']
  const diners = Math.max(0.6, (partyKnown
    ? adults * (config?.adult_factor ?? 1) + children * (config?.child_factor ?? 0.6) : guessed) * appetite)
  const targetWeight = 0.8 + 0.95 * diners
  const perKind = Math.max(1, diners / 7)
  const maxKinds = Math.min(11, 3 + Math.ceil(Math.min(diners, 10) * 0.7))

  const theme = new Set(request.theme ?? [])
  const all: Dish[] = []
  const byId = new Map<string, Dish>()
  for (const item of request.dishes) {
    if (byId.has(item.id)) continue
    const dish = describeDish(item, request, theme, random)
    if (dish) { all.push(dish); byId.set(item.id, dish) }
  }
  const mustDishes: Dish[] = []
  for (const id of new Set(request.mustInclude ?? [])) {
    const dish = byId.get(id)
    if (dish) mustDishes.push(dish)
    else notes.add('CHANGE_NOT_POSSIBLE')
  }

  const themeOnly = request.themeOnly === true && all.some(dish => dish.themed)
  const drinksAllowed = request.alcohol === 'want' || (request.alcohol !== 'avoid' && children === 0)
  const pool = all.filter(dish => {
    if (dish.high > ceiling) return false
    if (dish.role === 'drink') return !dish.alcoholic || drinksAllowed
    if (dish.role === 'hotpot') return request.hotpot !== 'avoid' && (!themeOnly || dish.themed || request.hotpot === 'want')
    return dish.role !== 'main' || !themeOnly || dish.themed
  })

  const idealQuantity = (dish: Dish): number => {
    if (dish.role === 'drink') return Math.max(1, Math.ceil(drinkers / (request.alcohol === 'want' ? 3 : 5)))
    if (dish.perPerson) return heads
    if (dish.peopleMax) return Math.max(1, Math.ceil(diners / dish.peopleMax))
    if (dish.role === 'hotpot') return Math.max(1, Math.round(diners / 4.5))
    return perKind
  }
  const wholeQuantity = (dish: Dish) => Math.min(99, Math.max(1, Math.round(idealQuantity(dish))))
  const maxQuantity = (dish: Dish) => Math.min(99, dish.perPerson ? heads : Math.ceil(idealQuantity(dish) * 1.35))

  const refreshing = request.change?.kind === 'refresh'
  const currentIds = new Set((request.current ?? []).map(line => line.menu_item_id))
  const cheapestHotpot = Math.min(...all.filter(dish => dish.role === 'hotpot').map(dish => dish.high))

  /** Higher is better. Money above the ceiling is never acceptable. */
  const score = (lines: Line[]): number => {
    const cost = totalHigh(lines)
    if (cost > ceiling || lines.length > MAX_LINES) return -Infinity
    let result = 0
    let weight = 0
    let specials = 0
    let themed = 0
    let hotpots = 0
    const kinds: Record<Role, number> = { drink: 0, veg: 0, hotpot: 0, main: 0, side: 0, carb: 0 }
    for (let i = 0; i < lines.length; i++) {
      const { dish, quantity } = lines[i]
      kinds[dish.role]++
      weight += dish.weight * quantity
      result += dish.mood
      if (dish.special) specials += dish.role === 'main' ? 1 : 0.4
      if (dish.themed) themed++
      if (dish.role === 'hotpot') hotpots += quantity
      else {
        const ideal = idealQuantity(dish)
        result -= (dish.perPerson ? 2.5 : dish.role === 'drink' ? 0.6 : 1.4) * Math.abs(quantity - ideal) / ideal
        // One cơm lam for a whole table, or one plate for thirty people, helps nobody.
        if (quantity < ideal / 2) result -= dish.perPerson ? 4 : 1
      }
      if (children > 0 && dish.spicy) result -= 0.5
      if (request.alcohol === 'want' && (dish.cooking === 'grill' || dish.cooking === 'fry')) result += 0.4
      if (refreshing && currentIds.has(dish.item.id)) result -= dish.role === 'drink' ? 2 : 5
      for (let j = 0; j < i; j++) {
        const other = lines[j].dish
        if (dish.role === 'drink' || other.role === 'drink' || dish.role === 'hotpot' && other.role === 'hotpot') continue
        const bothThemed = dish.themed && other.themed
        const sameCooking = dish.cooking === other.cooking
        if (dish.family === other.family) result -= sameCooking ? 6 : bothThemed ? 0.3 : diners > 8 ? 2 : 4
        else if (dish.item.category_name === other.item.category_name && !bothThemed) result -= 0.6
        if (sameCooking && !bothThemed) result -= 0.7
        // A soupy dish next to a lẩu is more broth than anyone wants.
        if (dish.role === 'hotpot' && other.cooking === 'soup' || other.role === 'hotpot' && dish.cooking === 'soup') result -= 1.2
      }
    }
    const foods = lines.length - kinds.drink
    if (lines.length < 2) result -= 30
    if (foods < 2) result -= 22
    if (kinds.veg) result += 2.5
    if (kinds.main) result += 2.5
    else if (!kinds.hotpot) result -= 2
    if (kinds.carb) result += 0.8
    if (kinds.drink) result += request.alcohol === 'want' ? 8 : 1.5
    if (kinds.hotpot) {
      result += request.hotpot === 'want' ? 10 : diners < 1.5 ? -1.5 : cheapestHotpot > ceiling * 0.65 ? 1.2 : 3.5
      const ideal = Math.max(1, Math.round(diners / 4.5))
      result -= 1.5 * Math.abs(hotpots - ideal) / ideal
      if (kinds.hotpot > 1) for (const { dish, quantity } of lines)
        if (dish.role === 'hotpot') result -= 0.8 * Math.abs(quantity - hotpots / kinds.hotpot)
    }
    result -= 5 * Math.max(0, kinds.hotpot - (diners >= 9 ? 2 : 1))
    result -= 6 * Math.max(0, kinds.drink - 1)
    result -= 2.5 * Math.max(0, kinds.carb - (diners >= 8 ? 2 : 1))
    result -= 1.5 * Math.max(0, kinds.side - 1)
    result -= 1.5 * Math.max(0, kinds.veg - (diners >= 6 ? 2 : 1))
    result -= 1.5 * Math.max(0, lines.length - maxKinds)
    result += (max === undefined ? 1.4 : 0.8) * Math.min(specials, 3)
    if (theme.size) result += 2.5 * Math.min(themed, Math.max(2, maxKinds - 4))
    // Size: too little food is bad, more than they can eat is worse.
    result -= 7 * Math.max(0, targetWeight - weight) / targetWeight
    const roomy = floor > 0 && cost < floor ? 1.6 : max === undefined ? 1.05 : 1.25
    result -= 14 * Math.max(0, weight - targetWeight * roomy) / targetWeight
    if (max !== undefined) {
      result -= 9 * Math.max(0, 0.88 - cost / max)
      if (cost > max) result -= 2 + 20 * (cost / max - 1)
    }
    if (floor > 0) result -= 9 * Math.max(0, 1 - cost / floor)
    return result
  }

  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]
  const has = (lines: Line[], dish: Dish) => lines.some(line => line.dish === dish)
  /** Largest quantity up to the wish that the money still allows; 0 = none. */
  const affordable = (dish: Dish, wish: number, spent: number) => Math.min(wish, Math.floor((ceiling - spent) / dish.high))

  /** Random small edits, keeping the ones that improve the mâm. */
  const improve = (start: Line[], locked: Set<Dish>, steps: number, rate: (lines: Line[]) => number): Line[] => {
    let best = start
    let bestScore = rate(start)
    for (let step = 0; step < steps; step++) {
      const next = best.slice()
      const at = Math.floor(random() * next.length)
      const line = next[at]
      const move = random()
      if (!line || move < 0.2) {
        const dish = pick(pool)
        if (!dish || has(next, dish)) continue
        const quantity = affordable(dish, wholeQuantity(dish), totalHigh(next))
        if (quantity < 1) continue
        next.push({ dish, quantity })
      } else if (move < 0.65) {
        if (locked.has(line.dish)) continue
        const dish = pick(pool)
        if (has(next, dish)) continue
        next.splice(at, 1)
        const quantity = affordable(dish, wholeQuantity(dish), totalHigh(next))
        if (quantity < 1) continue
        next.splice(at, 0, { dish, quantity })
      } else if (move < 0.75) {
        if (locked.has(line.dish)) continue
        next.splice(at, 1)
      } else {
        const quantity = line.quantity + (random() < 0.5 ? 1 : -1)
        if (quantity < 1 || quantity > maxQuantity(line.dish)) continue
        next[at] = { dish: line.dish, quantity }
      }
      const nextScore = rate(next)
      if (nextScore > bestScore) { best = next; bestScore = nextScore }
    }
    return best
  }

  const composeFresh = (): Line[] | null => {
    const required: Line[] = []
    // A dish the guest named outranks a soft budget, never a hard one.
    if (max !== undefined && !budget!.hard)
      ceiling = Math.max(ceiling, mustDishes.reduce((sum, dish) => sum + dish.high, 0))
    for (const dish of mustDishes) {
      if (affordable(dish, 1, totalHigh(required)) >= 1) required.push({ dish, quantity: 1 })
      else notes.add('CHANGE_NOT_POSSIBLE')
    }
    const locked = new Set(required.map(line => line.dish))
    let best: Line[] = []
    let bestScore = -Infinity
    for (let attempt = 0; attempt < 6; attempt++) {
      const lines = required.slice()
      for (const role of ['veg', 'hotpot', 'main', 'drink', 'main', 'carb'] as Role[]) {
        const options = pool.filter(dish => dish.role === role && !has(lines, dish))
        if (!options.length || (role !== 'main' && lines.some(line => line.dish.role === role))) continue
        const dish = pick(options)
        const quantity = affordable(dish, wholeQuantity(dish), totalHigh(lines))
        if (quantity >= 1) lines.push({ dish, quantity })
      }
      const improved = improve(lines, locked, 350, score)
      const value = score(improved)
      if (value > bestScore) { best = improved; bestScore = value }
    }
    const foods = best.filter(line => line.dish.role !== 'drink').length
    if (foods >= 2 || (required.length > 0 && best.length > 0)) return best
    // Very little money: two dishes to eat go before one dish and a drink.
    const cheap = pool.filter(dish => dish.role !== 'drink' && dish.high < ceiling)
    const pairs = cheap.flatMap((first, index) => cheap.slice(index + 1)
      .filter(second => first.family !== second.family && first.high + second.high <= ceiling)
      .map(second => [{ dish: first, quantity: 1 }, { dish: second, quantity: 1 }]))
    if (pairs.length) return pick(pairs)
    if (best.length >= 2 && foods) return best
    return null
  }

  const adjust = (change: Extract<MealChange, { kind: 'adjust' }>): Line[] | null => {
    let lines: Line[] = []
    // Dishes that left the menu or now break a dislike are no longer in `dishes`.
    for (const { menu_item_id, quantity } of request.current ?? []) {
      const dish = byId.get(menu_item_id)
      if (dish && !has(lines, dish)) lines.push({ dish, quantity: Math.min(99, Math.max(1, Math.round(quantity))) })
    }
    const removeIds = new Set(change.removeIds ?? [])
    const replaceIds = new Set((change.replaceIds ?? []).filter(id => !removeIds.has(id)))
    const targeted = removeIds.size + replaceIds.size + (change.addIds?.length ?? 0) > 0
    const lengthBefore = lines.length
    if (removeIds.size && ![...removeIds].some(id => currentIds.has(id))) notes.add('CHANGE_NOT_POSSIBLE')
    lines = lines.filter(({ dish }) => !removeIds.has(dish.item.id) &&
      !(request.alcohol === 'avoid' && dish.alcoholic) && !(request.hotpot === 'avoid' && dish.role === 'hotpot'))
    const removed = lines.length < lengthBefore
    // An earlier edit may have passed a soft budget on purpose; a small edit must
    // not undo that. Edits without a target are the ones that refit the budget.
    if ((targeted || removed) && max !== undefined && !budget!.hard) ceiling = Math.max(ceiling, totalHigh(lines))
    let inserted = false
    const protectedDishes = new Set<Dish>()

    /** Best allowed dish to put in; `at` replaces that line. */
    const insert = (options: Dish[], at?: number): boolean => {
      const rest = at === undefined ? lines : lines.filter((_, index) => index !== at)
      const old = at === undefined ? undefined : lines[at]
      const spent = totalHigh(rest)
      const fresh = options.filter(dish => !has(lines, dish))
      let choice: { line: Line; value: number } | null = null
      const limit = ceiling
      for (const soft of [false, true]) {
        // An explicit request may pass a soft budget; a hard one never moves.
        if (soft && (choice || !fresh.length || max === undefined || budget!.hard)) break
        if (soft) ceiling = Math.max(limit, spent + Math.min(...fresh.map(dish => dish.high)))
        // When untouched lines alone are over budget, fitting happens afterwards.
        const overAlready = spent >= ceiling
        for (const dish of fresh) {
          const wish = old && old.dish.role === dish.role && old.dish.perPerson === dish.perPerson ? old.quantity : wholeQuantity(dish)
          const quantity = overAlready ? 1 : affordable(dish, wish, spent)
          if (quantity < 1) continue
          const line = { dish, quantity }
          const value = overAlready ? dish.mood - dish.high / 50_000 : score([...rest, line]) - (wish - quantity) * 0.5
          if (!choice || value > choice.value) choice = { line, value }
        }
      }
      if (!choice) { ceiling = limit; return false }
      if (at === undefined) lines = [...lines, choice.line]
      else lines = lines.map((line, index) => index === at ? choice!.line : line)
      protectedDishes.add(choice.line.dish)
      inserted = true
      return true
    }

    const allowed = change.replaceWith && new Set(change.replaceWith)
    let replaced = false
    for (const id of replaceIds) {
      const at = lines.findIndex(line => line.dish.item.id === id)
      if (at < 0) continue
      const role = lines[at].dish.role
      const options = (allowed ? all.filter(dish => allowed.has(dish.item.id)) : pool.filter(dish => dish.role === role))
        .filter(dish => !(replaceIds.has(dish.item.id) && currentIds.has(dish.item.id)) && !removeIds.has(dish.item.id))
      if (insert(options, at)) replaced = true
      else notes.add('CHANGE_NOT_POSSIBLE')
    }
    if (replaceIds.size && !replaced) notes.add('CHANGE_NOT_POSSIBLE')

    if (change.addIds?.length) {
      const wanted = change.addIds.map(id => byId.get(id)).filter((dish): dish is Dish => !!dish && !removeIds.has(dish.item.id))
      if (!insert(wanted)) {
        // Everything asked for is on the table already: one more portion.
        const line = wanted.every(dish => has(lines, dish)) ? lines.find(entry => wanted.includes(entry.dish)) : undefined
        if (line && line.quantity < 99 && totalHigh(lines) + line.dish.high <= ceiling) {
          lines = lines.map(entry => entry === line ? { ...entry, quantity: entry.quantity + 1 } : entry)
          protectedDishes.add(line.dish)
        } else notes.add('CHANGE_NOT_POSSIBLE')
      }
    }
    for (const dish of mustDishes) {
      if (has(lines, dish)) protectedDishes.add(dish)
      else if (!removeIds.has(dish.item.id) && !replaceIds.has(dish.item.id) && !insert([dish])) notes.add('CHANGE_NOT_POSSIBLE')
    }
    for (const role of ['drink', 'hotpot'] as const) {
      const wanted = !targeted && (role === 'drink' ? request.alcohol : request.hotpot) === 'want'
      if (wanted && !lines.some(line => line.dish.role === role) && !insert(pool.filter(dish => dish.role === role)))
        notes.add('CHANGE_NOT_POSSIBLE')
    }
    if (!lines.length) { notes.add('CHANGE_NOT_POSSIBLE'); return null }

    const kept = new Map(lines.map(line => [line.dish, line.quantity]))
    const weight = lines.reduce((sum, line) => sum + line.dish.weight * line.quantity, 0)
    const refit = !targeted && !removed && !inserted
    const overBudget = totalHigh(lines) > ceiling
    if (overBudget || (refit && weight > targetWeight * 1.4)) {
      // Fit the money or a smaller party with as few changes as possible.
      const rate = (next: Line[]) => {
        let value = score(next)
        for (const line of next) if (kept.has(line.dish)) value += (overBudget ? 5 : 2.5) - 2 * Math.abs(line.quantity - kept.get(line.dish)!) / kept.get(line.dish)!
        for (const dish of protectedDishes) if (has(next, dish)) value += 8
        return value
      }
      let best: Line[] | null = null
      let bestValue = -Infinity
      for (let attempt = 0; attempt < 12; attempt++) {
        let next = lines.slice()
        while (next.length && totalHigh(next) > ceiling) {
          const loose = next.filter(line => !protectedDishes.has(line.dish))
          const line = pick(loose.length ? loose : next)
          next = line.quantity > 1 && random() < 0.7
            ? next.map(entry => entry === line ? { ...entry, quantity: entry.quantity - 1 } : entry)
            : next.filter(entry => entry !== line)
        }
        next = improve(next, new Set(), 150, rate)
        const value = rate(next)
        if (next.length && value > bestValue) { best = next; bestValue = value }
      }
      if (!best || [...protectedDishes].some(dish => !has(best!, dish))) notes.add('CHANGE_NOT_POSSIBLE')
      const position = (line: Line) => [...kept.keys()].indexOf(line.dish) + 1 || MAX_LINES + 1
      return best && [...best].sort((a, b) => position(a) - position(b))
    }
    const short = weight < targetWeight * 0.92
    if (refit && (short || (max !== undefined && totalHigh(lines) < max * 0.8 && weight < targetWeight * 1.1))) {
      // More people or money: only add food, never take anything off the table.
      const rate = (next: Line[]) => {
        for (const [dish, quantity] of kept) if ((next.find(line => line.dish === dish)?.quantity ?? 0) < quantity) return -Infinity
        return score(next)
      }
      const grown = improve(lines, new Set(kept.keys()), 700, rate)
      if (grown === lines && short) notes.add('CHANGE_NOT_POSSIBLE')
      return grown
    }
    return lines
  }

  const adjusting = request.change?.kind === 'adjust' && currentIds.size > 0 ? request.change : null
  const lines = adjusting ? adjust(adjusting) : composeFresh()
  if (!lines?.length) return { plan: null, notes: [...notes] }
  if (!adjusting) lines.sort((a, b) => ROLE_ORDER.indexOf(a.dish.role) - ROLE_ORDER.indexOf(b.dish.role) || b.dish.high - a.dish.high)
  if (refreshing && currentIds.size && lines.every(line => currentIds.has(line.dish.item.id))) notes.add('CHANGE_NOT_POSSIBLE')

  const high = totalHigh(lines)
  if (request.hotpot !== 'avoid' && !themeOnly && !lines.some(line => line.dish.role === 'hotpot')) {
    if (!all.some(dish => dish.role === 'hotpot')) notes.add('NO_HOTPOT_AVAILABLE')
    else if (max !== undefined && cheapestHotpot > max * 0.5) notes.add('NO_HOTPOT_BUDGET')
  }
  if (request.alcohol !== 'avoid' && !lines.some(line => line.dish.role === 'drink')) notes.add('NO_DRINK')
  if (max !== undefined && high < max * 0.8 && !(floor > 0 && high >= floor)) notes.add('BUDGET_LEFT_OVER')
  const planned = lines.reduce((sum, line) => sum + line.dish.weight * line.quantity, 0)
  const enough = targetWeight * NOT_ENOUGH_SHARE
  // Money left over is the useful fact only when spending it could feed them.
  if (partyKnown && planned < enough && !(notes.has('BUDGET_LEFT_OVER') && planned * max! / high >= enough)) {
    notes.delete('BUDGET_LEFT_OVER')
    notes.add('NOT_ENOUGH_FOR_PARTY')
  }
  if (max !== undefined && high > max) notes.add('OVER_SOFT_BUDGET')
  const warnings: string[] = []
  if (!partyKnown || lines.some(line => line.dish.role !== 'drink' && !line.dish.peopleMax)) {
    notes.add('PORTIONS_ESTIMATED')
    warnings.push('Khẩu phần là ước tính, chưa được nhà hàng xác nhận cho số khách này.')
  }
  if (notes.has('OVER_SOFT_BUDGET')) warnings.push('Tổng món vượt ngân sách tham khảo.')
  const plan = MealPlanSchema.parse({
    lines: lines.map(line => ({ item: line.dish.item, quantity: line.quantity })),
    subtotal_vnd: high,
    subtotal_min_vnd: lines.reduce((sum, line) => sum + line.dish.low * line.quantity, 0),
    subtotal_max_vnd: high,
    validation_status: warnings.length ? 'WARNING' : 'PASS', warnings,
  })
  return { plan, notes: [...notes] }
}
