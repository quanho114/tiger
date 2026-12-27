/**
 * Tiger Agent V3 — Phase 3: Understanding Engine entry point.
 *
 * ONE canonical interpretation per turn. Pure, deterministic, offline.
 * The engine never touches the database.
 */

import { normalizeIntent } from './normalizer.ts'
import { classifyConciergeTurn, namedMenuQuery } from './intent-classifier.ts'
import { extractConstraintDelta } from './constraint-extractor.ts'
import type { DishReply, TurnUnderstanding } from './types.ts'

export type { TurnUnderstanding }

const PARTICLES = '(?: (?:nhe|nha|di|luon|a|ban|em|shop))*$'
const GENERIC_DISH = String.raw`(?: (?:\d{1,2}|het|tat ca|ca|cac|hai|mon|cai|mam|phan|suat|dia|to|chen))*`
const CONFIRM = new RegExp(
  '^(?:ok|okay|dong y|chot' +
  `|(?:(?:ok|okay|dong y),? )?(?:(?:cho (?:toi|minh)|toi|minh) )?(?:(?:lay|them|chon|chot)${GENERIC_DISH} (?:nay|do|kia|het|tat ca|phan|suat)|chot (?:mon|don|mam))` +
  `|xem lai|xem (?:lai )?gio(?: nhap| hang)?)${PARTICLES}`)
const REJECT = new RegExp(`^(?:khong|chua|chua chot|dung|de xem|nghe ngon)${PARTICLES}`)

/** Catalog-free reading of a reply about suggested dishes. */
function detectDishReply(searchForm: string, hasQuestionMark: boolean): DishReply {
  if (/^(?:goi y|tu van|tim|co mon)/.test(searchForm)) return 'none'
  if (CONFIRM.test(searchForm)) return hasQuestionMark ? 'none' : 'confirm'
  if (REJECT.test(searchForm)) return 'reject'
  if (/^khong (?:lay|chon|them) .+$/.test(searchForm)) return 'reject_named'
  if (!hasQuestionMark &&
      /^(?:cho (?:toi|minh) |toi |minh )?(?:lay|them|goi|bo|xoa|sua)\s+/.test(searchForm)) return 'named'
  return 'none'
}

export function understandTurn(message: string, hasPendingSuggestion = false): TurnUnderstanding {
  const searchForm = normalizeIntent(message)
  const intent = classifyConciergeTurn(message, hasPendingSuggestion)
  return {
    searchForm,
    intent,
    constraintsDelta: extractConstraintDelta(message),
    dishReply: detectDishReply(searchForm, message.includes('?')),
    entities: { namedMenuQuery: intent === 'food' ? namedMenuQuery(message) : null },
  }
}
