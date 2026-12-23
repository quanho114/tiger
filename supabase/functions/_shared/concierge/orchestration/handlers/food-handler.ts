/**
 * Tiger Agent V3 — Phase 4: Food handler.
 *
 * Owns menu search / item detail / meal recommendation presentation:
 * deterministic fallback selection, active-tool scoping, and observation
 * → cards/pending/phase mapping. Retrieval implementations live in
 * gateway executors (tool-runner); the model never supplies prices.
 */

import crypto from 'node:crypto'
import { V2_READ_TOOLS, V2_TOOL_REGISTRY } from '../../tool-registry.ts'
import type { ModelTool } from '../../context.ts'
import type { MenuItemCatalogExtended } from '../../menu-retrieval.ts'
import type { ToolExchange } from '../../context.ts'
import type { TurnScope } from '../turn-context.ts'
import type { ModelToolCall } from '../tool-runner.ts'

function showPrice(scope: TurnScope): boolean {
  const text = scope.understanding?.normalized.searchForm ?? ''
  return scope.next.constraints.budget_vnd != null ||
    /\b(?:gia(?! dinh| vi)|bao nhieu(?! nguoi| khach| phan)|tien|ngan sach|re|tiet kiem|binh dan|vua tui|vi mong|dat qua|price|cheap|cost|\d+\s*(?:k|trieu|dong|vnd))\b/.test(text)
}

export function buildFallbackCalls(
  scope: TurnScope,
  viewedItem: MenuItemCatalogExtended | undefined,
  namedExactItem: MenuItemCatalogExtended | undefined,
  faq: boolean,
  accountRead: boolean,
): ModelToolCall[] {
  const message = scope.request.message ?? ''
  const turnIntent = scope.understanding?.intent ?? null
  return viewedItem || namedExactItem
    ? [{ name: 'get_menu_item', arguments: { item_id: (viewedItem ?? namedExactItem)!.id } }]
    : [{ name: accountRead ? (turnIntent === 'order_history' ? 'get_recent_orders' : 'get_saved_addresses') : faq ? 'lookup_restaurant_info' :
      scope.next.constraints.party_size_confirmed ? 'recommend_meal' : 'search_menu_items',
      arguments: faq ? { query: message.slice(0, 200) } : {} }]
}

export function activeToolsFor(
  scope: TurnScope,
  faq: boolean,
  accountRead: boolean,
  factualQuestion: boolean,
): ModelTool[] {
  const turnIntent = scope.understanding?.intent ?? null
  return accountRead
    ? V2_READ_TOOLS.filter((tool) => tool.name === (turnIntent === 'order_history' ? 'get_recent_orders' : 'get_saved_addresses'))
    : faq || factualQuestion
      ? V2_READ_TOOLS.filter((tool) => tool.name === 'lookup_restaurant_info')
      : V2_READ_TOOLS.filter((tool) => tool.name === 'search_menu_items' || tool.name === 'get_menu_item' ||
        (tool.name === 'recommend_meal' && scope.next.constraints.party_size_confirmed))
}

export function applyMenuItemObservation(scope: TurnScope, exchange: ToolExchange): void {
  const message = scope.request.message ?? ''
  const text = scope.understanding ? scope.understanding.normalized.searchForm : message
  const verified = V2_TOOL_REGISTRY.get_menu_item.output.parse(exchange.result)
  const spiceOnly = /\bcay\b/.test(text) && !/\b(?:gom|nguyen lieu|thanh phan|gia|bao nhieu|mo ta)\b/.test(text)
  if (verified.item && !spiceOnly) {
    scope.result.cards.push({ type: 'menu_item_detail', show_price: showPrice(scope), item: verified.item, description: verified.description })
  }
}

export function applyCandidateObservation(scope: TurnScope, exchange: ToolExchange, committedStateVersion: number): void {
  const parsed = exchange.name === 'recommend_meal'
    ? V2_TOOL_REGISTRY.recommend_meal.output.parse(exchange.result)
    : V2_TOOL_REGISTRY.search_menu_items.output.parse(exchange.result)
  const plans = exchange.name === 'recommend_meal'
    ? (parsed as ReturnType<typeof V2_TOOL_REGISTRY.recommend_meal.output.parse>).plans
    : []
  const planCards = plans.map((plan) => {
    const planId = crypto.randomUUID()
    return { type: 'meal_plan' as const, show_price: showPrice(scope), plan_id: planId, lines: plan.lines.map((line) => ({ ...line,
      suggestion_id: crypto.randomUUID() })), subtotal_vnd: plan.subtotal_vnd,
      validation_status: plan.validation_status, warnings: plan.warnings }
  })
  const displayedCandidates = (exchange.name === 'recommend_meal'
    ? (parsed as ReturnType<typeof V2_TOOL_REGISTRY.recommend_meal.output.parse>).candidates
    : (parsed as ReturnType<typeof V2_TOOL_REGISTRY.search_menu_items.output.parse>).candidates).slice(0, 4)
  scope.next.pending_items = plans.length ? planCards.flatMap((card) => card.lines.map((line) => ({
    suggestion_id: line.suggestion_id, menu_item_id: line.item.id, name: line.item.name,
    quantity: line.quantity, plan_id: card.plan_id, state_version: committedStateVersion + 1,
  }))) : displayedCandidates.map((c) => ({ suggestion_id: crypto.randomUUID(), menu_item_id: c.id, name: c.name, quantity: 1, state_version: committedStateVersion + 1 }))
  scope.next.pending_suggestion_ids = scope.next.pending_items.map((p) => p.suggestion_id)
  scope.result.cards.push(...(plans.length ? planCards : displayedCandidates.map((item, index) => ({ type: 'draft_suggestion' as const, show_price: showPrice(scope), item, suggestion_id: scope.next.pending_items![index].suggestion_id }))))
  const allergyWarning = (exchange.result as { allergy_warning?: string }).allergy_warning
  if (allergyWarning) scope.result.warnings.push(allergyWarning)
  scope.result.phase = 'RECOMMENDATION'
}
