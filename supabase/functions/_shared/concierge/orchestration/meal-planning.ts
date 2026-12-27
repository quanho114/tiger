/**
 * Turns a mâm decision into planner requests: maps the guest's words to dishes
 * on the live menu, applies edits one by one and collects facts for the reply.
 */

import {
  extractPrimarySubjects,
  filterByDishName,
  filterBySubjects,
  filterServable,
  isDrinkCatalogItem,
  isDrinkQuery,
  type MenuItemCatalogExtended,
  retrieveMenuCandidates,
  toMenuCandidate,
} from '../menu-retrieval.ts'
import { MealPlanSchema, type MealChange, type MealPlan, type MealRequest, planMeal } from '../meal-planner.ts'
import { dislikeMatcher, dishText, foodText, isSpecialtyDish, isSpecialtyQuestion, mentionsFood, parseFoodExclusions, VEGETARIAN_PREFERENCE } from '../understanding/food-language.ts'
import { normalizeIntent } from '../understanding/normalizer.ts'
import type { MealTurn } from './meal-flow.ts'
import { readMealState, writeMealState } from './meal-flow.ts'
import type { TurnScope } from './turn-context.ts'

type Lines = { menu_item_id: string; quantity: number }[]
const FIXED_OR_RANGE = ['fixed', 'range'] as const

/** Dishes whose full name is in the text; "lẩu ếch măng" does not also name "lẩu ếch". */
function dishesNamed(text: string, items: MenuItemCatalogExtended[]): MenuItemCatalogExtended[] {
  const typed = foodText(text)
  const found = items.filter((item) => dishText(item).name.words.length > 1 && mentionsFood(typed, dishText(item).name))
  return found.filter((item) => !found.some((other) => other !== item && dishText(other).name.words.length > dishText(item).name.words.length &&
    mentionsFood(dishText(other).name, dishText(item).name)))
}

/** Dishes a guest's phrase stands for: "lẩu", "món gà", "ếch chiên mắm", "đồ uống". */
function dishesFor(phrase: string, items: MenuItemCatalogExtended[]): MenuItemCatalogExtended[] {
  const named = dishesNamed(phrase, items)
  if (named.length) return named
  if (isDrinkQuery(phrase)) return items.filter(isDrinkCatalogItem)
  if (isSpecialtyQuestion(phrase)) return items.filter(isSpecialtyDish)
  const byName = filterByDishName(items, phrase)
  if (byName.length) return byName
  const subjects = extractPrimarySubjects(phrase)
  return subjects.length ? filterBySubjects(items, subjects) : []
}

function themeDishes(theme: string[], items: MenuItemCatalogExtended[]): MenuItemCatalogExtended[] {
  const styles = theme.filter((word) => ['nuong', 'chien', 'xao', 'hap', 'luoc', 'kho', 'um', 'sot me'].includes(word))
  const subjects = theme.filter((word) => word !== 'dac san' && !styles.includes(word))
  const named = (item: MenuItemCatalogExtended, word: string) => ` ${normalizeIntent(item.name)} `.includes(` ${word} `)
  const about = subjects.length ? filterBySubjects(items, subjects) : []
  const cooked = styles.length ? items.filter((item) => styles.some((style) => named(item, style))) : []
  const both = about.filter((item) => cooked.includes(item))
  const special = theme.includes('dac san') ? items.filter(isSpecialtyDish) : []
  const found = [...new Set([...(both.length ? both : [...about, ...cooked]), ...special])]
  // A seafood mâm means seafood mains, not just a seafood rice; specialties come in every kind.
  const mains = found.filter((item) => kindOf(item) === 'main')
  return mains.length && !special.length ? mains : found
}

const kindOf = (item: MenuItemCatalogExtended) => {
  const category = normalizeIntent(item.category_name ?? '')
  return isDrinkCatalogItem(item) ? 'drink' : /\blau\b/.test(category) ? 'hotpot' : /\b(?:goi|rau)\b/.test(category) ? 'veg' :
    /\b(?:com|mi|mien)\b/.test(category) ? 'carb' : 'main'
}
/** "thêm món gà" means a chicken dish, not noodles with chicken, unless that is all there is. */
function bestSort(phrase: string, items: MenuItemCatalogExtended[]): MenuItemCatalogExtended[] {
  if (/\b(?:lau|com|mi|mien|goi|rau|ruou|uong|bia)\b/.test(normalizeIntent(phrase)) || dishesNamed(phrase, items).length) return items
  const mains = items.filter((item) => kindOf(item) === 'main')
  return mains.length ? mains : items
}
const highPrice = (item: MenuItemCatalogExtended) => item.pricing_mode === 'range' ? Math.max(item.price_max ?? 0, item.price_vnd) : item.price_vnd
const lowPrice = (item: MenuItemCatalogExtended) => item.pricing_mode === 'range' ? item.price_min ?? item.price_vnd : item.price_vnd
const toLines = (plan: MealPlan): Lines => plan.lines.map(({ item, quantity }) => ({ menu_item_id: item.id, quantity }))
const sameLines = (a: Lines, b: Lines) => a.length === b.length && a.every((line) => b.some((other) => other.menu_item_id === line.menu_item_id && other.quantity === line.quantity))

/** The model may call the tool on its own; then the stored constraints are all there is. */
const defaultTurn = (scope: TurnScope): MealTurn => ({ kind: 'plan', missing: [], op: 'new', edits: [], refit: false, constraints: scope.next.constraints,
  state: readMealState(scope.next.constraints) ?? {}, current: [], requests: [scope.request.message ?? ''] })

export async function planTurnMeal(scope: TurnScope) {
  if (!scope.knowledge) throw new Error('MISSING_KNOWLEDGE')
  const knowledge = scope.knowledge
  const turn = scope.meal ?? defaultTurn(scope)
  const { state } = turn
  const constraints = scope.next.constraints
  const vegetarian = state.vegetarian === true || constraints.preferences.includes(VEGETARIAN_PREFERENCE)
  const servable = filterServable(scope.catalog, { pricing_modes: FIXED_OR_RANGE, order_mode: constraints.order_mode,
    max_spice_level: constraints.max_spice_level, dislikes: constraints.dislikes, vegetarian }).filter((item) => highPrice(item) > 0)
  const onMenu = new Map(scope.catalog.map((item) => [item.id, item]))
  const canServe = new Set(servable.map((item) => item.id))
  const ids = (items: MenuItemCatalogExtended[]) => items.map((item) => item.id)
  const notes = new Set<string>()

  let current: Lines = turn.current.map(({ menu_item_id, quantity }) => ({ menu_item_id, quantity }))
  const original = current
  const shown = current.flatMap((line) => onMenu.get(line.menu_item_id) ?? [])
  const total = current.reduce((sum, line) => sum + (onMenu.has(line.menu_item_id) ? highPrice(onMenu.get(line.menu_item_id)!) * line.quantity : 0), 0)

  // "rẻ hơn chút" is measured against the mâm on screen and becomes the new budget.
  if (turn.price && total > 0) {
    const known = constraints.budget_vnd ?? total
    constraints.budget_vnd = turn.price === 'lower' ? Math.max(10_000, Math.floor(Math.min(total, known) * 0.85 / 10_000) * 10_000)
      : Math.ceil(Math.max(total, known) * 1.25 / 10_000) * 10_000
    constraints.is_hard_budget = turn.price === 'lower'
    Object.assign(state, { ownBudget: true, min: undefined, unlimited: undefined, perPerson: undefined })
    constraints.meal_purpose = writeMealState(state)
  }
  const party = constraints.party_size_confirmed ? { adults: constraints.adults, children: constraints.children } : undefined
  const budget = state.unlimited ? { hard: false, unlimited: true }
    : constraints.budget_vnd != null || state.min ? { ...(state.min && { min: state.min }), ...(constraints.budget_vnd != null && { max: constraints.budget_vnd }),
      hard: constraints.budget_vnd != null && constraints.is_hard_budget } : undefined

  // Name what the guest asked for but cannot get, with the reason.
  const explainMissing = (phrase: string) => {
    const found = dishesFor(phrase, scope.catalog.filter((item) => item.is_available))
    const market = found.filter((item) => !FIXED_OR_RANGE.includes((item.pricing_mode ?? 'fixed') as 'fixed'))
    if (market.length) notes.add(`MARKET_PRICE: ${market.slice(0, 3).map((item) => item.name).join(', ')}`)
    else notes.add(`${found.length ? 'NOT_SUITABLE' : 'NOT_ON_MENU'}: ${phrase.slice(0, 40)}`)
  }

  const wanted = new Set<string>()
  let theme = themeDishes(state.theme ?? [], servable)
  if (turn.op === 'new' || turn.op === 'refresh') for (const request of turn.requests.map((message) => parseFoodExclusions(message).rest)) {
    for (const item of dishesNamed(request, scope.catalog)) if (canServe.has(item.id)) wanted.add(item.id); else explainMissing(item.name)
    // "lẩu cá" leans towards the fish hotpots without forcing all of them in.
    if (state.hotpot === 'want' && !wanted.size) {
      const foods = extractPrimarySubjects(request).filter((food) => food !== 'lau')
      const hotpots = servable.filter((item) => kindOf(item) === 'hotpot')
      const special = foods.length ? hotpots.filter((item) => filterBySubjects([item], foods).length && foods.some((food) => ` ${normalizeIntent(item.name)} `.includes(` ${food} `))) : []
      if (special.length && !state.themeOnly && new RegExp(`\\blau (?:${foods.join('|')})\\b`).test(normalizeIntent(request))) theme = special
    }
  }
  // Words of a dish named in full are not a theme for the rest.
  if ((wanted.size || notes.size) && !state.themeOnly) theme = []
  else if (state.theme?.length && !theme.length) notes.add('THEME_NOT_AVAILABLE')

  const request: Omit<MealRequest, 'current' | 'change'> = {
    dishes: servable.map((item) => toMenuCandidate(item, knowledge.servingProfiles[item.id])),
    ...(party && { party }), appetite: constraints.appetite, ...(budget && { budget }),
    // A child at the table without a known head count still rules out rượu.
    alcohol: state.alcohol ?? (constraints.children > 0 ? 'avoid' : undefined), hotpot: state.hotpot,
    ...(theme.length && { theme: ids(theme), themeOnly: state.themeOnly }),
    servingProfiles: knowledge.servingProfiles, servingConfig: knowledge.config,
  }

  let plan: MealPlan | null = null
  const run = (change?: MealChange, mustInclude?: string[], swapsHotpot = false): boolean => {
    // "đổi lẩu thành gà nướng" also means no lẩu, but the pot must still be there to be swapped.
    const outcome = planMeal({ ...request, ...(swapsHotpot && { hotpot: undefined }), ...(change && { current, change }), ...(mustInclude?.length && { mustInclude }) })
    // A plain refit names no dish, so failing to grow is not a refused request.
    const refitOnly = change?.kind === 'adjust' && !change.addIds && !change.removeIds && !change.replaceIds
    if (!refitOnly && outcome.notes.includes('CHANGE_NOT_POSSIBLE')) notes.add('CHANGE_NOT_POSSIBLE')
    if (!outcome.plan) return false
    plan = outcome.plan
    finalNotes = outcome.notes.filter((note) => note !== 'CHANGE_NOT_POSSIBLE')
    if (change) current = toLines(outcome.plan)
    return true
  }
  let finalNotes: string[] = []
  const add = (addIds: string[]) => run({ kind: 'adjust', addIds })

  if (turn.op === 'adjust' && current.length) {
    // Dishes the guest no longer wants give way to something of the same kind.
    const stale = shown.filter((item) => !canServe.has(item.id))
    // "bỏ gà" takes that dish away; when a refusal empties half the table, the gaps are filled.
    const removals = turn.edits.filter((edit) => edit.op === 'remove').map((edit) => ids(dishesFor(edit.what, shown)))
    const removedByGuest = new Set(stale.length > 1 ? [] : removals.flat())
    current = current.filter((line) => canServe.has(line.menu_item_id))
    if (current.length || stale.length) {
      for (const item of stale) {
        if (removedByGuest.has(item.id)) continue
        const kind = kindOf(item)
        if (kind === 'hotpot' && state.hotpot === 'avoid' || kind === 'drink' && request.alcohol === 'avoid') continue
        const same = servable.filter((other) => kindOf(other) === kind && !current.some((line) => line.menu_item_id === other.id))
        const options = same.length ? same : servable.filter((other) => kindOf(other) === 'main' && !current.some((line) => line.menu_item_id === other.id))
        if (!options.length) notes.add('CHANGE_NOT_POSSIBLE')
        else if (current.length) add(ids(options))
        else run(undefined, undefined)
      }
      for (const edit of turn.edits) {
        const onTable = shown.filter((item) => current.some((line) => line.menu_item_id === item.id) || !canServe.has(item.id))
        if (edit.op === 'set') {
          const amount = Math.min(30, edit.count ?? 1)
          let matches = dishesFor(edit.what, onTable).filter((item) => canServe.has(item.id))
          if (!matches.length) {
            const options = bestSort(edit.what, dishesFor(edit.what, servable))
            if (!options.length) { explainMissing(edit.what); continue }
            if (!add(ids(options))) continue
            matches = options.filter((item) => current.some((line) => line.menu_item_id === item.id))
          }
          const others = current.filter((line) => matches.slice(1).some((item) => item.id === line.menu_item_id)).reduce((sum, line) => sum + line.quantity, 0)
          const changed = current.map((line) => line.menu_item_id === matches[0]?.id ? { ...line, quantity: Math.max(1, amount - others) } : line)
          const cost = changed.reduce((sum, line) => sum + highPrice(onMenu.get(line.menu_item_id)!) * line.quantity, 0)
          const ceiling = state.unlimited ? null : constraints.budget_vnd
          if (ceiling != null && cost > ceiling && constraints.is_hard_budget) { notes.add(`OVER_BUDGET_LIMIT: ${edit.what.slice(0, 40)}`); continue }
          current = changed
          plan = keepLines(current)
          finalNotes = ['PORTIONS_ESTIMATED', ...(ceiling != null && cost > ceiling ? ['OVER_SOFT_BUDGET'] : [])]
          continue
        }
        const best = edit.op === 'add' ? /^(?:(dat|mac)|(re)|(?:ngon|noi tieng|dac biet))(?: tien)? nhat$/.exec(normalizeIntent(edit.what)) : null
        if (best) {
          const food = servable.filter((item) => kindOf(item) !== 'drink' && !current.some((line) => line.menu_item_id === item.id))
          const ranked = best[1] ? food.sort((a, b) => highPrice(b) - highPrice(a)) : best[2] ? food.sort((a, b) => highPrice(a) - highPrice(b)) : food.filter(isSpecialtyDish)
          const picked = best[1] || best[2] ? ranked.slice(0, 1) : ranked
          if (picked.length) add(ids(picked))
          else notes.add('CHANGE_NOT_POSSIBLE')
          if (best[1] && picked.length) {
            const added = current.some((line) => line.menu_item_id === picked[0].id)
            notes.add(added ? 'PRICIEST_PRICED_DISH' : `OVER_BUDGET_LIMIT: ${picked[0].name}`)
          }
          continue
        }
        if (edit.op === 'add') {
          const anything = !edit.what
          const options = anything ? servable.filter((item) => kindOf(item) !== 'drink' && kindOf(item) !== 'hotpot')
            : bestSort(edit.what, dishesFor(edit.what, servable))
          // A dish named in full must not turn into a similar one: "cua hấp" is not lẩu cua.
          const exact = anything ? [] : dishesNamed(edit.what, scope.catalog)
          if (!options.length || (exact.length && !exact.some((item) => canServe.has(item.id)))) { explainMissing(edit.what); continue }
          const named = anything ? [] : dishesNamed(edit.what, options)
          if (named.length > 1) for (const item of named) add([item.id])
          else for (let index = 0; index < Math.min(5, edit.count ?? 1); index++) {
            const fresh = options.filter((item) => !current.some((line) => line.menu_item_id === item.id))
            if (!add(ids(fresh.length ? fresh : options))) break
          }
          continue
        }
        const targets = /^(?:hai san|do bien)$/.test(normalizeIntent(edit.what)) ? onTable.filter(dislikeMatcher([edit.what]))
          : edit.what ? dishesFor(edit.what, onTable)
          : onTable.filter((item) => kindOf(item) === 'main').slice(-1)
        const live = (edit.op === 'replace' && edit.what ? bestSort(edit.what, targets) : targets).filter((item) => canServe.has(item.id))
        // Dishes that broke the refusal have been dealt with above.
        if (!targets.length && edit.op === 'remove' && stale.length) continue
        if (!targets.length) { notes.add(`NOT_IN_THIS_SET: ${edit.what.slice(0, 40)}`); continue }
        if (edit.op === 'remove') {
          if (live.length === current.length && live.length) notes.add('CHANGE_NOT_POSSIBLE')
          else if (live.length) run({ kind: 'adjust', removeIds: ids(live) })
          continue
        }
        if (!live.length) continue
        let choices: MenuItemCatalogExtended[] | undefined
        if (edit.into) {
          choices = bestSort(edit.into, dishesFor(edit.into, servable))
          if (!choices.length) { explainMissing(edit.into); continue }
        } else if (edit.another || edit.what) {
          const named = dishesNamed(edit.what, live).length > 0
          const sort = named ? servable.filter((item) => item.category_name === live[0].category_name) : bestSort(edit.what, dishesFor(edit.what, servable))
          choices = sort.filter((item) => !targets.includes(item))
        }
        // "đổi 1 món" about several matches changes them all unless a number was given.
        const replaced = live.slice(0, edit.count ?? live.length)
        // The dish to swap in is already on the table: the old one goes and that dish gets another portion.
        if (edit.into && choices?.every((item) => current.some((line) => line.menu_item_id === item.id)) && replaced.length < current.length) {
          if (run({ kind: 'adjust', removeIds: ids(replaced) })) add(ids(choices))
          continue
        }
        run({ kind: 'adjust', replaceIds: ids(replaced), ...(choices?.length && { replaceWith: ids(choices) }) }, undefined, state.hotpot === 'avoid')
      }
      if (turn.refit && current.length) {
        run({ kind: 'adjust' })
        // More money or "giá nào cũng được" should show on the table, within reason.
        const planned = () => current.reduce((sum, line) => sum + highPrice(onMenu.get(line.menu_item_id)!) * line.quantity, 0)
        const roomier = state.unlimited || turn.price === 'higher' || (constraints.budget_vnd ?? 0) > total * 1.2
        for (let extra = 0; roomier && !party && extra < 2 || roomier && sameLines(current, original) && extra < 2; extra++) {
          if (!state.unlimited && planned() > (constraints.budget_vnd ?? 0) * 0.8) break
          if (!add(ids(servable.filter((item) => kindOf(item) === 'main' && !current.some((line) => line.menu_item_id === item.id))))) break
        }
      }
    }
    if (!plan && current.length) {
      plan = keepLines(current)
      finalNotes = ['PORTIONS_ESTIMATED']
    }
  } else if (turn.op === 'show' && current.length) plan = keepLines(current)

  function keepLines(lines: Lines): MealPlan | null {
    const items = lines.flatMap((line) => onMenu.has(line.menu_item_id) ? [{ item: onMenu.get(line.menu_item_id)!, quantity: line.quantity }] : [])
    if (!items.length) return null
    const high = items.reduce((sum, line) => sum + highPrice(line.item) * line.quantity, 0)
    return MealPlanSchema.parse({ lines: items.map(({ item, quantity }) => ({ item: toMenuCandidate(item, knowledge.servingProfiles[item.id]), quantity })),
      subtotal_vnd: high, subtotal_max_vnd: high, subtotal_min_vnd: items.reduce((sum, line) => sum + lowPrice(line.item) * line.quantity, 0),
      validation_status: 'PASS', warnings: [] })
  }

  if (!plan) {
    if (turn.op === 'refresh' && current.length) run({ kind: 'refresh' }, [...wanted])
    else run(undefined, [...wanted])
  }
  for (const note of finalNotes) notes.add(note)
  const result = plan as MealPlan | null
  if (result && turn.op === 'adjust' && sameLines(toLines(result), original)) notes.add('UNCHANGED')
  if (turn.partyOverLimit) notes.add('PARTY_OVER_30')
  if (turn.op === 'show') { notes.clear(); notes.add('PORTIONS_ESTIMATED') }

  const facts = { ...(party && { party }), ...(budget && { budget }) }
  if (result) return { candidates: [], total_matching: 0, relaxed_filters: [], staff_confirmation_required: false, plans: [result], notes: [...notes].slice(0, 12), ...facts }

  // Nothing could be put together: list what comes closest and say why.
  const list = (ceiling?: number) => retrieveMenuCandidates(servable, { query: '', limit: 4, diversify_categories: true, include_variable_pricing: true,
    ...(ceiling !== undefined && { max_budget_vnd: ceiling }) }, knowledge)
  let listed = await list(budget && 'max' in budget ? budget.max : undefined)
  if (!listed.candidates.length) listed = await list()
  notes.add(servable.length ? 'NO_SET_FITS_BUDGET' : vegetarian ? 'NO_VEGETARIAN_DISHES' : 'NO_MATCHING_DISHES')
  return { ...listed, plans: [], notes: [...notes].slice(0, 12), ...facts }
}
