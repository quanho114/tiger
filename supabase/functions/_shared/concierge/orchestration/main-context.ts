/**
 * Tiger Agent V3 — Phase 4: Main-context preparation.
 *
 * Loads the bounded context for food/faq/account routes:
 * knowledge snapshot → memory extract/merge → selective memory →
 * authoritative catalog → viewed-item resolution. Each load preserves
 * legacy scoping (account reads skip knowledge/memory/catalog) and
 * legacy failure messages. Early exits set result.message and return
 * null so the orchestrator can finish the turn unchanged.
 */

import { readEnv } from '../../environment.ts'
import { withToolTimeout } from '../tool-registry.ts'
import { loadKnowledgeSnapshot } from '../knowledge-repository.ts'
import { getMenuSnapshot, snapshotServingProfiles } from '../menu/domain.ts'
import { fetchAuthoritativeCatalog, type MenuItemCatalogExtended } from '../menu-retrieval.ts'
import { extractExplicitFacts } from '../memory-extractor.ts'
import { createConciergeV2MemoryRepository } from '../memory-repository.ts'
import { retrieveSelectiveMemory } from '../memory-retrieval.ts'
import { normalizeIntent } from '../understanding/normalizer.ts'
import { isRestaurantFactQuestion } from '../restaurant-info.ts'
import type { TurnScope } from './turn-context.ts'

function mergeConstraints(previous: string[], values: string[]) {
  return [...new Set([...previous, ...values])].slice(0, 12)
}

export interface MainContext {
  faq: boolean
  factualQuestion: boolean
  viewedItem: MenuItemCatalogExtended | undefined
  namedExactItem: MenuItemCatalogExtended | undefined
}

/** The one dish named inside a request such as "lấy 2 ếch chiên giòn"; null when none or several match. */
function dishNamedIn(text: string, catalog: MenuItemCatalogExtended[]): MenuItemCatalogExtended | undefined {
  const words = ` ${text.replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  const found = catalog.map((item) => ({ item, name: ` ${normalizeIntent(item.name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} ` }))
    .filter(({ name }) => name.trim() && words.includes(name))
  // "Lẩu ếch măng cay" also contains "Lẩu ếch"; keep the most specific name.
  const specific = found.filter(({ name }) => !found.some((other) => other.name !== name && other.name.includes(name)))
  return specific.length === 1 ? specific[0].item : undefined
}

/** Session constraints are collected even when durable memory is disabled. */
export function collectExplicitFacts(scope: TurnScope): void {
  const constraints = scope.next.constraints
  const extracted = extractExplicitFacts((scope.request.message ?? '').replace(/^(?:hôm nay|bữa nay|tối nay)[, ]*/iu, ''))
  for (const fact of extracted.facts) {
    const key = fact.memory_type === 'dislike' ? 'dislikes' : 'preferences'
    if (fact.is_correction) constraints[key] = constraints[key].filter((v) => normalizeIntent(v) !== normalizeIntent(fact.food))
    else constraints[key] = mergeConstraints(constraints[key], [fact.food])
  }
}

export async function loadMainContext(
  scope: TurnScope,
  accountRead: boolean,
): Promise<MainContext | null> {
  const { request, record, pool, next, result, understanding } = scope
  const message = request.message ?? ''
  const text = understanding ? understanding.searchForm : normalizeIntent(message)
  if (!accountRead) {
    try {
      scope.knowledge = await withToolTimeout(loadKnowledgeSnapshot(pool))
    } catch {
      result.message = 'Mình chưa kiểm tra được thông tin nhà hàng lúc này. Bạn thử lại sau nhé.'
      return null
    }
    try {
      // Phase 5: serving truth is menu_item_ai_profiles (cached
      // snapshot), not knowledge.ts seeds or KV overlay. Documents/config
      // still come from the knowledge snapshot.
      const menuSnapshot = await withToolTimeout(getMenuSnapshot(pool))
      scope.knowledge.servingProfiles = snapshotServingProfiles(menuSnapshot)
    } catch {
      // Safe degradation: unprofiled items (unknown serving, unverified
      // allergens) rather than seed fallback or turn failure.
      scope.knowledge.servingProfiles = {}
    }
  }
  const turnIntent = understanding?.intent ?? null
  const policyQuestion = /\b(?:chinh sach|quy dinh|hoan tien|huy don|doi tra|quy trinh)\b/.test(text)
  const factualQuestion = isRestaurantFactQuestion(message)
  const faq = policyQuestion || turnIntent === 'faq' || (turnIntent === 'other' && factualQuestion)
  collectExplicitFacts(scope)
  if (!faq && !accountRead && record.actor.authenticated_user_id && readEnv('CONCIERGE_MEMORY_DISABLED') !== 'true') {
    const repository = createConciergeV2MemoryRepository(pool, { role: 'customer', userId: record.actor.authenticated_user_id })
    const memory = await retrieveSelectiveMemory({ message, actor: record.actor, repository, currentSessionConstraints: next.constraints.dislikes })
    const currentConstraints = new Set((['preferences', 'dislikes'] as const).filter((key) => next.constraints[key].length))
    for (const fact of memory.facts) {
      const key = fact.memory_type === 'dislike' ? 'dislikes' : 'preferences'
      if (!currentConstraints.has(key)) next.constraints[key] = mergeConstraints(next.constraints[key], [fact.food])
    }
  }
  if (!faq && !accountRead) {
    try { scope.catalog = await withToolTimeout(fetchAuthoritativeCatalog(pool)) }
    catch {
      result.message = 'Mình chưa lấy được thông tin thực đơn lúc này. Bạn thử lại sau nhé.'
      return null
    }
  }
  const refersToViewedItem = Boolean(request.page_context?.menu_item_id &&
    /\b(?:mon nay|cai nay|mon dang xem)\b/.test(text) &&
    /\b(?:gom|nguyen lieu|thanh phan|cay|gia|bao nhieu|giao duoc|co gi|lam tu|mo ta)\b/.test(text))
  const viewedItem = refersToViewedItem ? scope.catalog.find((item) => item.id === request.page_context?.menu_item_id) : undefined
  const exactName = turnIntent === 'food' && !refersToViewedItem ? understanding?.entities.namedMenuQuery ?? null : null
  const namedExactItem = exactName ? scope.catalog.find((item) => normalizeIntent(item.name) === exactName)
    : understanding?.dishReply === 'named' && !refersToViewedItem ? dishNamedIn(text, scope.catalog) : undefined
  if (refersToViewedItem && !viewedItem) {
    result.message = 'Mình chưa kiểm tra được món bạn đang xem. Bạn thử mở lại thực đơn nhé.'
    return null
  }
  return { faq, factualQuestion, viewedItem, namedExactItem }
}
