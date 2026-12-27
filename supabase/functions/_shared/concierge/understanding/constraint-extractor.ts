/**
 * Tiger Agent V3 — Phase 3: Constraint extraction.
 *
 * Splits the legacy `applyTurnConstraints` into a pure parse step
 * (extractConstraintDelta — no session access) and a merge step
 * (mergeConstraintDelta — owns the legacy merge semantics verbatim).
 */

import type { ConciergeV2SessionConstraints } from '../../contracts/concierge-v2.ts'
import { normalizeIntent } from './normalizer.ts'
import type { ConstraintDelta } from './types.ts'
import { extractPrimarySubjects } from '../menu-retrieval.ts'
import { isSpecialtyQuestion, parseFoodExclusions, VEGETARIAN_PREFERENCE, vegetarianStatement, withoutAllowedFoods } from './food-language.ts'

/** "400.000đ" uses separators for thousands, while "1,5 triệu" uses one for decimals. */
function parseAmount(raw: string, multiplier: number): number {
  return Number(multiplier === 1 && /^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.'))
}

/** "món lẩu dưới 400k" limits each dish; "4 người dưới 400k" or "mâm dưới 400k" limits the meal. */
function isItemPriceQuestion(message: string, text: string): boolean {
  return !/\b(?:\d{1,2}\s*(?:nguoi|khach)|ngan sach|budget|mam|bua|tiec|combo|tong|ca nha)\b/.test(text) &&
    (/\bmon\b/.test(text) || isSpecialtyQuestion(message) || extractPrimarySubjects(message).length > 0)
}

const HARD_BUDGET_MARKERS = ['ngan sach', 'ngan sach con', 'toi da', 'duoi']

// "500k", "1 triệu rưỡi", "1tr5", "2 trăm rưỡi". A digit after "triệu" belongs to it unless it counts something else ("1 triệu 4 người").
const AMOUNT = String.raw`(\d+(?:[.,]\d+)*)\s*(trieu|tr(?=\d|\b)|tram|k|nghin|ngan|dong|vnd|d)(?:\s*(ruoi)\b|(?<=trieu|tr)\s*(\d{1,3})(?:\s*(?:k|nghin|ngan))?(?!\s*[a-z\d.,]*\s*(?:nguoi|khach|be|tre|con|mon|suat|phan|gio|h|k)\b)(?![\d.,]*\d)|\b)`
const PER_PORTION = String.raw`(?!\s*(?:\/|(?:cho\s+)?(?:moi|mot|tung|1)\s*)\s*(?:nguoi|khach|ng|dau nguoi|suat|phan|dia|con|kg|mon|ban)\b)`
const PARTY = String.raw`\d{1,2}\s*(?:nguoi|khach)`
const MARKERS = String.raw`(ngan sach(?: con)?|budget(?: con)?|con|toi da|duoi|khoang|tam)`
const RANGE_START = String.raw`(?:\d+(?:[.,]\d+)?\s*(?:trieu|tr|k)?\s*(?:-|den|toi)\s*)?`
const MARKED_AMOUNT = new RegExp(String.raw`\b${MARKERS}\s*${AMOUNT}${PER_PORTION}`)
// "4 người ăn 500k" / "500k cho 4 người": only connecting words may stand between, so "4 người, gà 300k" is not a meal budget.
const PARTY_THEN_AMOUNT = new RegExp(String.raw`\b(nguoi|khach)(?: lon)?[\s,:;-]+(?:(?:di|an|uong|nhau|het|co|voi|trong|tong|cong|du|muon|can|chi|tieu|bua|toi|nay|trua|thi|la|gia)\s+)*${RANGE_START}${AMOUNT}${PER_PORTION}`)
const AMOUNT_THEN_PARTY = new RegExp(String.raw`(?:^|[\s,(-])()${AMOUNT}[\s,]*(?:(?:cho|du|an|di|nhom|nha|ma)\s+)*${PARTY}\b`)
const PER_PERSON_FIRST = /\b(?:moi|mot|tung) (?:nguoi|khach|mon|suat|phan)(?: [a-z]+){0,3} \d/

function amountVnd(match: RegExpExecArray): number {
  const [, , digits, unit, half, tail] = match
  const multiplier = unit.startsWith('tr') ? unit === 'tram' ? 100_000 : 1_000_000 : ['k', 'nghin', 'ngan'].includes(unit) ? 1_000 : 1
  const extra = half ? 0.5 : tail ? Number(tail) / 10 ** tail.length : 0
  return Math.round((parseAmount(digits, multiplier) + extra) * multiplier)
}

/** Pure parse: raw signals from text, no state. Never mutates anything. */
export function extractConstraintDelta(message: string): ConstraintDelta {
  const delta: ConstraintDelta = {}
  const text = normalizeIntent(message)

  const party = /\b(\d{1,2})\s*(?:nguoi|khach)\b/.exec(text)
  if (party && Number(party[1]) >= 1 && Number(party[1]) <= 30) {
    delta.partyTotal = Number(party[1])
  }
  const child = /\b(co|them|voi)\s+(?:(\d{1,2})\s*)?(?:be|tre|con)(?:\s+\d{1,2}\s*tuoi)?\b/.exec(text)
  const shortChild = /^(\d{1,2})\s+(?:be|tre|con)(?:\s+\d{1,2}\s*tuoi)?$/.exec(text)
  if (child || shortChild) {
    delta.childCount = Math.min(30, Number(child?.[2] || shortChild?.[1] || 1))
    if (child?.[1]) delta.childVerb = child[1]
  } else {
    delta.childCount = null
  }

  if (/\b(?:an cay duoc|bo yeu cau khong cay)\b/.test(text)) delta.spice = 'clear'
  else if (/\bkhong cay\b/.test(text)) delta.spice = 'zero'

  const priceQuestion = /\b(?:gia|bao nhieu|mon nao|combo|phi ship|phi giao)\b/.test(text)
  const explicitCeiling = /\b(?:toi da|duoi)\s*\d/.test(text) && !/\b(?:phi|ship|giao hang)\b/.test(text)
  const deliveryFee = /\b(?:phi|ship|giao hang)\b/.test(text)
  const budget = (!priceQuestion || explicitCeiling ? MARKED_AMOUNT.exec(text) : null) ??
    (delta.partyTotal !== undefined && !deliveryFee && !PER_PERSON_FIRST.test(text) ? PARTY_THEN_AMOUNT.exec(text) ?? AMOUNT_THEN_PARTY.exec(text) : null)
  if (budget) {
    const vnd = amountVnd(budget)
    if (Number.isSafeInteger(vnd) && vnd >= 0) {
      if (explicitCeiling && ['toi da', 'duoi'].includes(budget[1]) && isItemPriceQuestion(message, text)) {
        delta.itemPriceCeilingVnd = vnd
      } else {
        delta.budgetVnd = vnd
        delta.budgetMarker = budget[1]
      }
    }
  }

  const foods = parseFoodExclusions(message)
  if (foods.dislikes.length) delta.dislikes = foods.dislikes
  if (foods.allowed.length) delta.allowedFoods = foods.allowed
  const vegetarian = vegetarianStatement(message)
  if (vegetarian !== undefined) delta.vegetarian = vegetarian
  return delta
}

/** Legacy merge semantics, verbatim. Returns a new object. */
export function mergeConstraintDelta(
  previous: ConciergeV2SessionConstraints,
  delta: ConstraintDelta,
): ConciergeV2SessionConstraints {
  const next = { ...previous }
  const childCount = delta.childCount ?? null
  if (delta.partyTotal !== undefined) {
    const total = delta.partyTotal
    next.party_size_confirmed = true
    if (childCount !== null && childCount < total) {
      next.children = childCount
      next.adults = total - childCount
    } else {
      next.children = Math.min(next.children, total - 1)
      next.adults = total - next.children
    }
  } else if (childCount !== null) {
    if (delta.childVerb === 'them') {
      next.children = Math.min(30, next.children + childCount)
    } else if (next.party_size_confirmed && childCount < next.adults + next.children) {
      next.adults = Math.max(1, next.adults + next.children - childCount)
      next.children = childCount
    } else {
      next.children = childCount
    }
  }
  if (delta.spice === 'clear') delete next.max_spice_level
  else if (delta.spice === 'zero') next.max_spice_level = 0
  if (delta.allowedFoods) next.dislikes = withoutAllowedFoods(next.dislikes, delta.allowedFoods)
  // At the cap the oldest entry goes: what the customer just said must survive.
  if (delta.dislikes) next.dislikes = [...new Set([...next.dislikes, ...delta.dislikes])].slice(-12)
  if (delta.vegetarian !== undefined) {
    const others = next.preferences.filter((preference) => preference !== VEGETARIAN_PREFERENCE)
    next.preferences = delta.vegetarian ? [...others, VEGETARIAN_PREFERENCE].slice(-12) : others
  }
  if (delta.budgetVnd !== undefined) {
    next.budget_vnd = delta.budgetVnd
    next.is_hard_budget = HARD_BUDGET_MARKERS.includes(delta.budgetMarker ?? '') ||
      (['con', 'budget con'].includes(delta.budgetMarker ?? '') && previous.is_hard_budget)
  }
  return next
}

/** Compat: exact legacy entry point. */
export function applyTurnConstraints(
  message: string,
  previous: ConciergeV2SessionConstraints,
): ConciergeV2SessionConstraints {
  return mergeConstraintDelta(previous, extractConstraintDelta(message))
}
