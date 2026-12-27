/**
 * What a food turn is about. "món khác đi" or "dưới 400k thì sao" only make
 * sense together with the earlier request, which is read from the transcript.
 */

import { extractPrimarySubjects, isDrinkQuery } from '../menu-retrieval.ts'
import { extractConstraintDelta } from '../understanding/constraint-extractor.ts'
import { asksForOtherDishes, isSpecialtyQuestion, isVegetarianRequest, mentionsAllergy, mentionsFood, foodText, parseFoodExclusions } from '../understanding/food-language.ts'
import { classifyConciergeTurn, namedMenuQuery } from '../understanding/intent-classifier.ts'
import { normalizeIntent } from '../understanding/normalizer.ts'
import type { TurnScope } from './turn-context.ts'

export interface FoodTopic {
  /** The customer message that names what to look for. */
  text: string
  /** The customer wants dishes beyond the ones already shown. */
  others: boolean
  /** "đổi món X" about a shown suggestion. */
  replacement: boolean
  /** Subject carried from an earlier message rather than this one. */
  carried: boolean
  /** No earlier request could be found; judge by the dishes last shown. */
  lost: boolean
  itemPriceCeilingVnd?: number
}

const COOKING_STYLES = ['nướng', 'chiên', 'xào', 'hấp', 'luộc', 'kho', 'gỏi', 'um', 'sốt me'].map((word) => foodText(word))

/** Cooking words in the message, in plain form: "nuong", "chien". */
export function cookingStylesIn(message: string): string[] {
  const text = foodText(message)
  return COOKING_STYLES.filter((style) => mentionsFood(text, style)).map((style) => style.words.map((word) => word.plain).join(' '))
}

export function namesDish(message: string): boolean {
  const { rest } = parseFoodExclusions(message)
  return extractPrimarySubjects(rest).length > 0 || namedMenuQuery(message) !== null || isSpecialtyQuestion(message) ||
    isVegetarianRequest(message) || isDrinkQuery(message) || cookingStylesIn(rest).length > 0
}

const isReplacement = (message: string) => /^(?:doi|thay)\s+mon\s+(?!khac\b).+/.test(normalizeIntent(message))
const asksPriceOnly = (message: string) => {
  const delta = extractConstraintDelta(message)
  return delta.partyTotal === undefined && (delta.itemPriceCeilingVnd !== undefined || delta.budgetVnd !== undefined) && !namesDish(message)
}

export function resolveFoodTopic(scope: TurnScope): FoodTopic {
  const message = scope.request.message ?? ''
  const delta = scope.understanding?.constraintsDelta
  const replacement = Boolean(scope.next.pending_items?.length) && isReplacement(message)
  const others = !replacement && asksForOtherDishes(message)
  const topic: FoodTopic = { text: message, others, replacement, carried: false, lost: false, itemPriceCeilingVnd: delta?.itemPriceCeilingVnd }
  // "ngoài lẩu còn gì khác" opens a new search rather than continuing the hotpot one.
  if (!replacement && (namesDish(message) || parseFoodExclusions(message).except.length)) return topic
  const priceOnly = !others && !replacement && asksPriceOnly(message)
  if (!others && !replacement && !priceOnly) return topic

  for (const entry of [...scope.next.transcript].reverse()) {
    if (entry.role !== 'user') continue
    const earlier = entry.content
    // "mình dị ứng tôm" names a food the guest cannot eat, never one to look for.
    if (mentionsAllergy(earlier)) continue
    const contextual = !namesDish(earlier) && (asksForOtherDishes(earlier) || asksPriceOnly(earlier))
    if (contextual || isReplacement(earlier)) {
      topic.itemPriceCeilingVnd ??= extractConstraintDelta(earlier).itemPriceCeilingVnd
      continue
    }
    // Opening hours or a thank-you in between do not change what "món khác" means.
    if (!priceOnly && classifyConciergeTurn(earlier) !== 'food') continue
    if (priceOnly && !namesDish(earlier)) return topic
    return { ...topic, text: earlier, carried: true,
      itemPriceCeilingVnd: topic.itemPriceCeilingVnd ?? extractConstraintDelta(earlier).itemPriceCeilingVnd }
  }
  return { ...topic, lost: !priceOnly }
}

/** "gợi ý mâm đặc sản" still wants a set; any other specialty question wants the full list. */
export function wantsAllSpecialties(topic: FoodTopic): boolean {
  return !topic.replacement && isSpecialtyQuestion(topic.text) && !/\b(?:mam|bua|tiec)\b/.test(normalizeIntent(topic.text))
}
