/**
 * The mâm conversation: when to ask for money or head count (once), when to
 * plan, and what an edit such as "bỏ rượu" means for the mâm last shown.
 * Pure: reads the session, returns a decision and the constraints to store.
 */

import type { ConciergeV2SessionConstraints, ConciergeV2SessionMutableState } from '../../contracts/concierge-v2.ts'
import { extractPrimarySubjects } from '../menu-retrieval.ts'
import { isRestaurantFactQuestion, restaurantFactField } from '../restaurant-info.ts'
import { mergeConstraintDelta } from '../understanding/constraint-extractor.ts'
import { asksForOtherDishes, isSpecialtyQuestion, isVegetarianRequest, mentionsAllergy, parseFoodExclusions, withoutAllowedFoods } from '../understanding/food-language.ts'
import * as talk from '../understanding/meal-language.ts'
import type { MealEdit, MealMoney, MealParty } from '../understanding/meal-language.ts'
import { normalizeIntent } from '../understanding/normalizer.ts'
import type { TurnUnderstanding } from '../understanding/types.ts'
import { cookingStylesIn, namesDish } from './food-topic.ts'

type Missing = 'budget' | 'party'
export interface MealState {
  /** The one question about money or head count has been asked. */
  asked?: boolean
  awaiting?: Missing[]
  /** The stored budget was given for a mâm, so it says nothing about single dishes. */
  ownBudget?: boolean
  unlimited?: boolean
  min?: number
  perPerson?: { min?: number; max?: number; hard: boolean }
  hotpot?: 'avoid' | 'want'
  alcohol?: 'avoid' | 'want'
  vegetarian?: boolean
  /** Plain food or cooking words: "ga", "nuong", "dac san". */
  theme?: string[]
  themeOnly?: boolean
}

export interface MealTurn {
  kind: 'ask' | 'plan'
  missing: Missing[]
  op: 'new' | 'refresh' | 'adjust' | 'show'
  edits: MealEdit[]
  price?: 'lower' | 'higher'
  /** Party, budget or wishes changed, so the kept mâm must be fitted again. */
  refit: boolean
  constraints: ConciergeV2SessionConstraints
  state: MealState
  current: { menu_item_id: string; quantity: number }[]
  /** Guest messages that may name dishes to include. */
  requests: string[]
  partyOverLimit?: boolean
  /** "đổi món gà": the guest is done with that food. */
  rejectsFood?: boolean
}

// ── Session memory ───────────────────────────────────────────────────────────
// Kept in the long-standing optional text field `meal_purpose`: transcripts are trimmed after a few
// turns, and older code still reads these sessions.

export function readMealState(constraints: ConciergeV2SessionConstraints): MealState | null {
  if (!constraints.meal_purpose?.startsWith('set meal')) return null
  const state: MealState = {}
  for (const part of constraints.meal_purpose.split('; ').slice(1)) {
    const value = part.slice(part.indexOf(' ') + 1)
    if (part === 'asked once') state.asked = true
    else if (part.startsWith('awaiting ')) state.awaiting = value.split('+') as Missing[]
    else if (part === 'budget is for the set') state.ownBudget = true
    else if (part === 'any price') state.unlimited = true
    else if (part.startsWith('min ')) state.min = Number(value)
    else if (part.startsWith('each ')) {
      const [, min, max, hard] = /^(\d*)-(\d*)( hard)?$/.exec(value) ?? []
      state.perPerson = { ...(min && { min: Number(min) }), ...(max && { max: Number(max) }), hard: Boolean(hard) }
    } else if (part === 'no hotpot' || part === 'hotpot') state.hotpot = part === 'hotpot' ? 'want' : 'avoid'
    else if (part === 'no alcohol' || part === 'alcohol') state.alcohol = part === 'alcohol' ? 'want' : 'avoid'
    else if (part === 'vegetarian') state.vegetarian = true
    else if (part.startsWith('only ') || part.startsWith('mostly ')) { state.theme = value.split(', '); if (part.startsWith('only ')) state.themeOnly = true }
  }
  return state
}

export function writeMealState(state: MealState): string {
  const parts = ['set meal', state.asked && 'asked once', state.awaiting?.length && `awaiting ${state.awaiting.join('+')}`,
    state.ownBudget && 'budget is for the set', state.unlimited && 'any price', state.min && `min ${state.min}`,
    state.perPerson && `each ${state.perPerson.min ?? ''}-${state.perPerson.max ?? ''}${state.perPerson.hard ? ' hard' : ''}`,
    state.hotpot && (state.hotpot === 'want' ? 'hotpot' : 'no hotpot'), state.alcohol && (state.alcohol === 'want' ? 'alcohol' : 'no alcohol'),
    state.vegetarian && 'vegetarian'].filter(Boolean) as string[]
  const theme = [...state.theme ?? []]
  for (; theme.length; theme.pop()) {
    const text = [...parts, `${state.themeOnly ? 'only' : 'mostly'} ${theme.join(', ')}`].join('; ')
    if (text.length <= 120) return text
  }
  return parts.join('; ').slice(0, 120)
}

const DECLINES = /^(?:(?:da|a|um|uh) )?(?:thoi|khoi|khong can|de (?:xem|sau|lat|minh xem)|bo di|huy)(?: (?:khoi|khong can|nua|di|nhe|nha|a|ban|shop|vay|da|nua dau))*$/

/** Mâm memory after a turn about something else. */
export function settleMealState(constraints: ConciergeV2SessionConstraints, message: string, statesBudget: boolean): ConciergeV2SessionConstraints {
  const state = readMealState(constraints)
  if (!state) return constraints
  // A budget stated outside the mâm replaces the mâm's own and limits single dishes again.
  if (statesBudget) Object.assign(state, { ownBudget: undefined, unlimited: undefined, min: undefined, perPerson: undefined })
  if (DECLINES.test(talk.mealText(message))) Object.assign(state, { awaiting: undefined, asked: undefined })
  return { ...constraints, meal_purpose: writeMealState(state) }
}

/** Lines of the mâm last shown; several cards may be pending, the newest comes first. */
export function currentMeal(pending: ConciergeV2SessionMutableState['pending_items']) {
  const planId = pending?.find((item) => item.plan_id)?.plan_id
  return planId ? pending!.filter((item) => item.plan_id === planId) : []
}

// ── Reading one message ──────────────────────────────────────────────────────

/** "gợi ý" typed as "goi y" is not gỏi. */
const withoutSuggest = (message: string) => message.replace(/(?<!\p{L})g[oợ]i\s+[yý](?!\p{L})/giu, ' ')
const ROLE_WORDS = /^(?:lau|ruou|bia|rau|goi|com|mi|mien|do uong|nuoc)$/
const DRINK_SUBJECTS = new Set(['ruou', 'bia', 'ba kich', 'chuoi hot', 'minh mang'])

function themeIn(message: string, text: string): string[] {
  const rest = withoutSuggest(parseFoodExclusions(message).rest)
  const subjects = extractPrimarySubjects(rest).filter((subject) => subject !== 'lau' && !DRINK_SUBJECTS.has(subject) &&
    !(subject === 'com' && /\b(?:mam|bua) com\b/.test(text)) && !(subject === 'muc' && /\bmuc (?:gia|\d|nao|chi)/.test(text)))
  return [...new Set([...subjects, ...cookingStylesIn(rest), ...(isSpecialtyQuestion(rest) ? ['dac san'] : [])])]
}

interface Reading {
  message: string
  text: string
  understanding: TurnUnderstanding
  money?: MealMoney
  party?: MealParty
  theme: string[]
  foods: string[]
}

/** "đi 4 người ăn gì", "tư vấn mâm": wants a set for the table, not a list of dishes. */
function asksForMeal(read: Reading, partyKnown: boolean): boolean {
  const { text, message, understanding, money, party, foods } = read
  if (understanding.dishReply === 'reject_named' || understanding.constraintsDelta.itemPriceCeilingVnd !== undefined && !talk.namesMeal(text)) return false
  if (talk.namesMeal(text)) return !/\b(?:mam|set|combo) (?:nay|do|kia|vua)\b/.test(text)
  if (understanding.dishReply === 'named' || talk.asksPortion(text) || /\b(?:dat truoc|dat cho|xem menu|xem thuc don)\b/.test(text)) return false
  if (party?.adults !== undefined) {
    if (foods.length) {
      // "4 người ăn lẩu" sets the table; "món gà nào cho 4 người" looks for dishes.
      return /\b(?:an|nhau)\b/.test(text) && !/\bmon\b/.test(text) && !talk.asksWhich(text) && !talk.asksCost(text)
    }
    return talk.isEating(text) || money !== undefined || understanding.intent === 'food'
  }
  if (foods.length || namesDish(withoutSuggest(message))) return false
  if (talk.isGroupWithoutSize(text) && talk.asksWhatToEat(text)) return true
  if (/\bmon\b/.test(text) && (talk.asksWhich(text) || /\bmon (?:khong )?(?:cay|chay|re|khac|moi|nua)\b/.test(text)) || asksForOtherDishes(message)) return false
  if (money && !money.hard && (money.max ?? money.min ?? 0) >= 300_000 && talk.asksWhatToEat(text) && !/\bmon\b/.test(text)) return true
  return partyKnown && understanding.intent === 'food' && talk.asksWhatToEat(text) && !money
}

/** A message that only makes sense as the answer to our question, or that ignores it and wants the mâm anyway. */
function answersQuestion(read: Reading): boolean {
  const { text, message, understanding, money, party, foods } = read
  const delta = understanding.constraintsDelta
  if (delta.itemPriceCeilingVnd !== undefined) return false
  if (money || party || talk.leavesItToUs(text) || talk.isUnlimited(text)) return !(foods.length && (talk.asksCost(text) || talk.asksPortion(text)))
  if (/\bbao nhieu(?: tien)? (?:thi|la) (?:du|vua|on|hop ly|duoc|tam)/.test(text)) return true
  if (talk.asksWhich(text) && !/\b(?:goi y|tu van)\b/.test(text)) return false
  if (talk.alcoholWish(text) || talk.hotpotWish(text) || delta.spice || delta.dislikes || delta.allowedFoods || delta.vegetarian) return true
  return !namesDish(withoutSuggest(message)) && /\b(?:goi y|tu van|chon|len)\b/.test(text)
}

const heads = (constraints: ConciergeV2SessionConstraints) => constraints.adults + constraints.children

function applyParty(constraints: ConciergeV2SessionConstraints, party: MealParty | undefined, understanding: TurnUnderstanding) {
  if (!party) return { constraints, over: false }
  const next = { ...constraints }
  let { adults, children } = next
  if (party.addAdults !== undefined || party.addChildren !== undefined) {
    adults += party.addAdults ?? 0
    children += party.addChildren ?? 0
  } else if (party.adults !== undefined) {
    const kept = party.children ?? Math.min(children, party.adults - 1)
    const included = party.children === undefined || party.childrenIncluded
    adults = party.adults - (included ? kept : 0)
    children = kept
    next.party_size_confirmed = true
  } else {
    // "có 1 bé": existing rules decide whether the child joins or was already counted.
    const { childVerb } = understanding.constraintsDelta
    return { constraints: mergeConstraintDelta(constraints, { childCount: party.children, ...(childVerb && { childVerb }) }), over: false }
  }
  const over = adults > 30 || children > 30
  next.adults = Math.min(30, Math.max(1, adults))
  next.children = Math.min(30, Math.max(0, children))
  return { constraints: next, over }
}

function applyBudget(constraints: ConciergeV2SessionConstraints, state: MealState, money: MealMoney | undefined, unlimited: boolean) {
  if (money) {
    const { min, max, hard } = money
    Object.assign(state, { ownBudget: true, unlimited: undefined, min: undefined, perPerson: undefined })
    if (money.perPerson) state.perPerson = { min, max, hard }
    else {
      state.min = min
      constraints.budget_vnd = max ?? null
      constraints.is_hard_budget = max !== undefined && hard
    }
  } else if (unlimited) {
    Object.assign(state, { ownBudget: undefined, unlimited: true, min: undefined, perPerson: undefined })
    constraints.budget_vnd = null
    constraints.is_hard_budget = false
  }
  if (state.perPerson) {
    const people = constraints.party_size_confirmed ? heads(constraints) : 0
    constraints.budget_vnd = people && state.perPerson.max ? state.perPerson.max * people : null
    constraints.is_hard_budget = constraints.budget_vnd !== null && state.perPerson.hard
    state.min = people && state.perPerson.min ? state.perPerson.min * people : undefined
  }
}

export interface MealTurnInput {
  message: string
  understanding: TurnUnderstanding | null
  constraints: ConciergeV2SessionConstraints
  pending: ConciergeV2SessionMutableState['pending_items']
  transcript: ConciergeV2SessionMutableState['transcript']
}

/** Null when the turn is not about a mâm; the ordinary routes then answer it. */
export function resolveMealTurn(input: MealTurnInput): MealTurn | null {
  const { message, understanding, constraints: previous, pending } = input
  if (!message || !understanding || mentionsAllergy(message)) return null
  if (['reservation', 'order_history', 'saved_address', 'greeting', 'identity', 'thanks', 'farewell', 'faq'].includes(understanding.intent)) return null
  const text = talk.mealText(message)
  const before = readMealState(previous)
  const awaiting = before?.awaiting ?? []
  const lines = currentMeal(pending)
  const planIsLatest = Boolean(pending?.[0]?.plan_id)
  const mealWord = talk.namesMeal(text)

  let money = talk.parseMealMoney(text)
  let party = talk.parseMealParty(text)
  if (!money && !party && awaiting.length) {
    const count = awaiting.includes('party') ? talk.parseBareParty(text) : undefined
    if (count) party = count
    else money = talk.parseBareMoney(text)
  } else if (!money && !party && planIsLatest) {
    const bare = talk.parseBareMoney(text)
    if (bare?.max && !/^\d{1,2}$/.test(text.replace(/\D/g, ''))) money = bare
  }
  const foods = extractPrimarySubjects(parseFoodExclusions(message).rest).filter((food) => !(food === 'com' && /\b(?:mam|bua) com\b/.test(text)))
  const read: Reading = { message, text, understanding, money, party, foods, theme: themeIn(message, text) }
  const delta = understanding.constraintsDelta

  // Facts about the restaurant are answered as such, whatever was being discussed.
  if (restaurantFactField(message) || (isRestaurantFactQuestion(message) && !mealWord && !(party && talk.asksWhatToEat(text)))) return null

  // "mâm 1tr trừ hải sản" holds for the whole mâm, not just for one answer.
  const refused = [...new Set([...delta.dislikes ?? [], ...parseFoodExclusions(message).except])]
  const parsed = talk.parseMealEdits(message)
  const wantsMeal = asksForMeal(read, previous.party_size_confirmed === true)
  let op: MealTurn['op'] | null = null
  let { edits } = parsed
  // "2 nồi lẩu đi" after a list of dishes is about that list.
  // "mâm này không có gà à" asks what is in it.
  const asksContents = /\b(?:mam|set|combo)(?: (?:nay|do|kia|tren))? khong co\b/.test(text) && (/\b(?:mam|set|combo) (?:nay|do|kia|tren) khong co\b/.test(text) || /(?:\?|(?:^| )(?:à|hả))\s*$/iu.test(message))
  if (asksContents) edits = []
  if (!planIsLatest && !mealWord) edits = edits.filter((edit) => edit.op !== 'set')
  let price: MealTurn['price']
  let refit = false
  const confirms = understanding.dishReply === 'confirm'
  if (lines.length && !confirms) {
    const aboutShown = /\b(?:mam|set|combo)(?: (?:nay|do|tren|kia|vua roi|vua))\b/.test(text) || (planIsLatest && !foods.length)
    const statesChange = Boolean(money || party || talk.isUnlimited(text) || talk.alcoholWish(text) || talk.hotpotWish(text) ||
      delta.spice || delta.dislikes || delta.allowedFoods || delta.vegetarian !== undefined)
    const swapsShownList = edits.some((edit) => edit.op === 'replace') && !planIsLatest && !mealWord
    if (parsed.refresh && (mealWord || planIsLatest)) {
      // "không ăn bò, gợi ý lại" wants the same mâm without beef.
      const onlyAgain = delta.dislikes && !mealWord && !/\bkhac\b/.test(text)
      op = onlyAgain ? 'adjust' : 'refresh'
      refit = Boolean(onlyAgain)
      if (!onlyAgain) edits = edits.filter((edit) => edit.op !== 'replace')
    } else if (edits.length && !swapsShownList) {
      op = 'adjust'
      refit = Boolean(money || party || talk.isUnlimited(text) || parsed.price)
      price = parsed.price
    } else if (parsed.price && !money && (mealWord || planIsLatest) && !foods.length && !/\bmon\b/.test(text)) {
      op = 'adjust'
      price = parsed.price
      refit = true
    } else if (aboutShown && !wantsMeal && !statesChange && (talk.asksCost(text) || talk.asksPortion(text) || /\b(?:cay|co gi|gom|may mon)\b/.test(text)) && !asksForOtherDishes(message) && !/\bmon\b.*\bnao\b/.test(text)) {
      op = 'show'
    } else if (aboutShown && !wantsMeal && (talk.asksPortion(text) || asksContents)) op = 'show'
    else if (planIsLatest && !wantsMeal && statesChange && !foods.length && delta.itemPriceCeilingVnd === undefined && !talk.asksWhich(text)) {
      op = 'adjust'
      refit = true
    } else if (planIsLatest && !wantsMeal && delta.dislikes && !talk.asksWhich(text)) { op = 'adjust'; refit = true }
  }
  if (!op && !confirms && wantsMeal) op = 'new'
  if (!op && awaiting.length && answersQuestion(read)) op = 'new'
  if (!op && awaiting.length && confirms) op = 'new'
  if (!op) return null
  if (op !== 'adjust') edits = op === 'refresh' ? edits : []

  // ── What to remember ──
  const state: MealState = { ...before, awaiting: undefined }
  const answering = op === 'new' && awaiting.length > 0
  const base = { ...delta, ...(refused.length && { dislikes: refused }), partyTotal: undefined, childCount: null, childVerb: undefined, budgetVnd: undefined, budgetMarker: undefined }
  // "4 người, không lẩu" is about this mâm, not a food the guest never eats.
  if (base.dislikes && !/\b(?:khong an|ghet|kieng|so)\b/.test(text)) base.dislikes = base.dislikes.filter((food) => !/^(?:lau|ruou|bia)$/.test(normalizeIntent(food)))
  let { constraints, over } = applyParty(mergeConstraintDelta(previous, base), party, understanding)
  constraints = { ...constraints }
  // Asking for a food again takes an earlier refusal back.
  if (op !== 'show' && foods.length) constraints.dislikes = withoutAllowedFoods(constraints.dislikes, foods)
  if (op === 'show') return { kind: 'plan', missing: [], op, edits: [], refit: false, constraints: previous, state: before ?? {}, current: lines, requests: [] }

  // "mâm dưới 800k" about the mâm on screen keeps its character; a request with its own party starts over.
  if (op === 'new' && !answering && !(planIsLatest && !party)) {
    delete state.theme
    delete state.themeOnly
    if (state.hotpot === 'want') delete state.hotpot
    if (state.alcohol === 'want') delete state.alcohol
  }
  if (op !== 'adjust' && read.theme.length) {
    state.theme = read.theme
    state.themeOnly = talk.isOnlyTheme(text) || undefined
  }
  if (refused.length && state.theme) {
    state.theme = withoutAllowedFoods(state.theme, refused)
    if (!state.theme.length) { delete state.theme; delete state.themeOnly }
  }
  if (op !== 'adjust' || !edits.length) {
    state.alcohol = talk.alcoholWish(text) ?? state.alcohol
    state.hotpot = talk.hotpotWish(text) ?? state.hotpot
  }
  for (const edit of edits) {
    const what = normalizeIntent(edit.what)
    const role = /^(?:lau)$/.test(what) ? 'hotpot' : /^(?:ruou|bia|do uong|do uong co con)$/.test(what) ? 'alcohol' : null
    if (edit.op === 'remove' && role) state[role] = 'avoid'
    if (edit.op === 'replace' && role === 'hotpot' && edit.into && !/\blau\b/.test(normalizeIntent(edit.into))) state.hotpot = 'avoid'
    if (edit.op === 'add') {
      if (/\blau\b/.test(what)) state.hotpot = 'want'
      if (/\bruou\b/.test(what)) state.alcohol = 'want'
    }
    const welcome = edit.op === 'add' ? edit.what : edit.into
    if (welcome) constraints.dislikes = withoutAllowedFoods(constraints.dislikes, [welcome])
  }
  if (isVegetarianRequest(message) && op !== 'adjust') state.vegetarian = true
  if (delta.vegetarian === false) delete state.vegetarian
  const unlimited = !money && talk.isUnlimited(text)
  applyBudget(constraints, state, money, unlimited)

  let missing: Missing[] = []
  if (op === 'new') {
    const partyUnknown = !constraints.party_size_confirmed
    const budgetKnown = constraints.budget_vnd != null || state.unlimited || state.min !== undefined || state.perPerson !== undefined
    // Without the head count neither "300k một người" nor "giá nào cũng được" says how much food to plan.
    if (partyUnknown && state.perPerson && !(awaiting.length === 1 && awaiting[0] === 'party')) missing = ['party']
    else if (partyUnknown && state.unlimited && !state.asked) missing = ['party']
    else if (!budgetKnown && !state.asked && !talk.hasNoPreference(text) && !(party && talk.asksCost(text))) missing = partyUnknown ? ['budget', 'party'] : ['budget']
  }
  // "thêm 2 người nữa" on top of an unknown head count.
  if (op === 'adjust' && (party?.addAdults !== undefined || party?.addChildren !== undefined) && !previous.party_size_confirmed && !awaiting.includes('party')) {
    missing = ['party']
    constraints.adults = previous.adults
    constraints.children = previous.children
  }
  if (missing.length) Object.assign(state, { asked: true, awaiting: missing })
  constraints.meal_purpose = writeMealState(state)

  const swapped = edits.find((edit) => edit.op === 'replace')
  const asked = answering ? input.transcript.filter((entry) => entry.role === 'user').slice(-4).map((entry) => entry.content)
    .filter((content) => talk.namesMeal(talk.mealText(content)) || talk.parseMealParty(talk.mealText(content)) !== undefined) : []
  return { kind: missing.length ? 'ask' : 'plan', missing, op, edits, ...(price && { price }), refit, constraints, state, current: lines,
    requests: op === 'adjust' ? [] : [...asked, message], ...(over && { partyOverLimit: true }),
    rejectsFood: Boolean(swapped && !swapped.another && !swapped.into && !ROLE_WORDS.test(normalizeIntent(swapped.what))) }
}
