/**
 * Tiger Agent V3 — Phase 4: Tool runner.
 *
 * Registers per-turn gateway executors (DB/retrieval implementations live
 * here, never in handlers) and runs model-selected read tools through the
 * Tool Gateway: registry → schema → capability → ownership → timeout →
 * output schema → projection → event. Handlers only interpret the safe
 * observations (cards/pending/phase).
 */

import crypto from 'node:crypto'
import { V2_TOOL_REGISTRY, validateV2Tool } from '../tool-registry.ts'
import type { ModelTool } from '../context.ts'
import { TOOL_POLICIES } from '../policy/confirmation-policy.ts'
import { ToolGateway, type ToolObservation } from '../tools/gateway.ts'
import {
  extractPrimarySubjects,
  filterByDishName,
  filterBySubjects,
  isDrinkCatalogItem,
  isDrinkQuery,
  type MenuItemCatalogExtended,
  retrieveMenuCandidates,
} from '../menu-retrieval.ts'
import {
  dislikeMatcher,
  dishText,
  foodText,
  isSpecialtyDish,
  isSpecialtyQuestion,
  isVegetarianDish,
  isVegetarianRequest,
  mentionsFood,
  parseFoodExclusions,
  stripGreeting,
  VEGETARIAN_PREFERENCE,
} from '../understanding/food-language.ts'
import { CONCIERGE_MAX_LISTED_DISHES } from '../../contracts/concierge-v2.ts'
import { namesDish, resolveFoodTopic, wantsAllSpecialties } from './food-topic.ts'
import { sanitizeCatalogText } from '../catalog-text.ts'
import { buildMealPlans } from '../meal-planner.ts'
import { getRestaurantInfo, restaurantFactField } from '../restaurant-info.ts'
import { loadKnowledgeSnapshot } from '../knowledge-repository.ts'
import { searchRestaurantKnowledge } from '../rag.ts'
import { checkReservationAvailability } from '../reservation-availability.ts'
import { normalizeIntent } from '../understanding/normalizer.ts'
import { namedMenuQuery } from '../understanding/intent-classifier.ts'
import type { TurnScope } from './turn-context.ts'
import type { ToolExchange } from '../context.ts'

async function lookupRestaurantEvidence(pool: TurnScope['pool'], query: string) {
  const field = restaurantFactField(query)
  if (field) {
    const info = await getRestaurantInfo(pool, field, query)
    return V2_TOOL_REGISTRY.lookup_restaurant_info.output.parse({
      status: info.status,
      source: 'operational_settings',
      answer: info.answer,
    })
  }
  const knowledge = await loadKnowledgeSnapshot(pool)
  const found = searchRestaurantKnowledge(query, 0.25, new Date(), knowledge.documents.filter(doc =>
    !(['doc-001', 'doc-002', 'doc-003'].includes(doc.id) && doc.source.startsWith('tiger-'))))
  const document = found.results[0]?.document
  return V2_TOOL_REGISTRY.lookup_restaurant_info.output.parse({
    status: document ? 'known' : 'unknown',
    source: document ? 'approved_knowledge' : null,
    answer: document?.content.trim().slice(0, 2000) ?? 'No verified restaurant information matched this question.',
  })
}

function requireKnowledge(scope: TurnScope) {
  if (!scope.knowledge) throw new Error('MISSING_KNOWLEDGE')
  return scope.knowledge
}

/** The accented form of what namedMenuQuery found: "bò", not "bo". */
function namedDishWords(text: string): string | null {
  const entity = namedMenuQuery(text)
  if (!entity) return null
  const words = foodText(stripGreeting(text)).words
  const wanted = foodText(entity).words
  const start = words.findIndex((_, index) => wanted.every((word, offset) => words[index + offset]?.plain === word.plain))
  return start < 0 ? entity : words.slice(start, start + wanted.length).map((word) => word.raw).join(' ')
}

/** Dishes a request is about; the whole catalog when it names nothing in particular. */
function dishesAbout(catalog: MenuItemCatalogExtended[], text: string, modelQuery?: string): MenuItemCatalogExtended[] {
  const { rest, except } = parseFoodExclusions(text)
  const typed = foodText(rest)
  const fullNames = catalog.filter((item) => dishText(item).name.words.length > 0 && mentionsFood(typed, dishText(item).name))
  let pool = catalog
  if (except.length) {
    const isExcepted = dislikeMatcher(except)
    pool = pool.filter((item) => !isExcepted(item))
  }
  const specialty = isSpecialtyQuestion(text)
  // Without accents "com chay" may be the full name of a crispy rice dish.
  const vegetarian = isVegetarianRequest(text) && (typed.marked || !fullNames.length)
  if (specialty) pool = pool.filter(isSpecialtyDish)
  if (vegetarian) pool = pool.filter(isVegetarianDish)
  const named = namedDishWords(text)?.replace(/(?<!\p{L})chay(?!\p{L})/gu, (word) => vegetarian ? '' : word).trim()
  if (!specialty && !vegetarian && (isDrinkQuery(text) || isDrinkQuery(modelQuery) || isDrinkQuery(named))) {
    return pool.filter((item) => isDrinkCatalogItem(item))
  }
  if (named && named !== 'cay') {
    const found = filterByDishName(pool, named)
    pool = found.length ? found : pool.filter((item) => fullNames.includes(item))
  } else if (fullNames.length && !specialty && !vegetarian) pool = pool.filter((item) => fullNames.includes(item))
  const plain = normalizeIntent(text)
  if (/\b(?:mon|an|thich|vi) cay\b/.test(plain) && !/\b(?:khong|dung|tranh|kieng)\b/.test(plain)) {
    pool = pool.filter((item) => (item.spice_level ?? 0) > 0)
  }
  const subjects = extractPrimarySubjects(text)
  return subjects.length ? filterBySubjects(pool, subjects) : pool
}

/** Per-turn gateway: executors close over scope and read it at execute time. */
export function registerTurnExecutors(gateway: ToolGateway, scope: TurnScope): void {
  const read = (name: keyof typeof V2_TOOL_REGISTRY & string) => ({
    kind: 'read' as const,
    inputSchema: V2_TOOL_REGISTRY[name].input,
    outputSchema: V2_TOOL_REGISTRY[name].output,
    requiredCapabilities: TOOL_POLICIES[name]?.requiredCapabilities ?? [],
    ownershipScope: (name === 'get_recent_orders' || name === 'get_saved_addresses' ? 'self' : 'none') as 'self' | 'none',
    timeoutMs: 4000,
    budgetCost: 1,
    modelVisible: true,
  })

  gateway.register({
    ...read('get_menu_item'),
    name: 'get_menu_item',
    execute: async (args) => {
      const knowledge = requireKnowledge(scope)
      const item = scope.catalog.find((entry) => entry.id === (args as { item_id: string }).item_id)
      return V2_TOOL_REGISTRY.get_menu_item.output.parse({ item: item ? {
        id: item.id, name: sanitizeCatalogText(item.name), price_vnd: item.price_vnd,
        pricing_mode: item.pricing_mode ?? 'fixed', price_min: item.price_min ?? null, price_max: item.price_max ?? null,
        category_id: item.category_id, category_name: item.category_name ? sanitizeCatalogText(item.category_name) : undefined,
        image_url: item.image_url ?? null, serving_size: item.serving_size ?? null,
        meal_role: knowledge.servingProfiles[item.id]?.meal_role, spice_level: item.spice_level ?? null,
        is_signature: Boolean(item.is_signature), is_available: item.is_available &&
          (scope.next.constraints.order_mode === 'delivery' ? item.allow_delivery !== false :
            scope.next.constraints.order_mode === 'dine_in' ? item.allow_dine_in !== false : true),
        safety_state: 'allergen_unknown', // required by the v2 contract; nothing is checked
        provenance: 'catalog:live_menu', tags: (item.tags ?? []).map(sanitizeCatalogText).slice(0, 10),
      } : null, description: item?.description ? sanitizeCatalogText(item.description) : null })
    },
  })

  gateway.register({
    ...read('get_recent_orders'),
    name: 'get_recent_orders',
    execute: async () => {
      // Identity comes from the trusted principal, never from model input.
      const userId = scope.capability.principal.userId
      if (!userId) throw new Error('UNAUTHORIZED_TOOL')
      const recent = await scope.pool.query(`SELECT id, code, status, order_type, created_at
        FROM public.orders WHERE customer_user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 3`, [userId])
      const orders = recent.rows.map((row) => ({ id: row.id, code: row.code, status: row.status,
        order_type: row.order_type, created_at: new Date(row.created_at).toISOString() }))
      return V2_TOOL_REGISTRY.get_recent_orders.output.parse({ orders })
    },
  })

  gateway.register({
    ...read('get_saved_addresses'),
    name: 'get_saved_addresses',
    execute: async () => {
      const userId = scope.capability.principal.userId
      if (!userId) throw new Error('UNAUTHORIZED_TOOL')
      const saved = await scope.pool.query(`SELECT id, label, address_line, ward, district, province, is_default
        FROM public.customer_addresses WHERE user_id = $1
        ORDER BY is_default DESC, updated_at DESC, id DESC LIMIT 3`, [userId])
      return V2_TOOL_REGISTRY.get_saved_addresses.output.parse({ addresses: saved.rows })
    },
  })

  gateway.register({
    ...read('lookup_restaurant_info'),
    name: 'lookup_restaurant_info',
    execute: async (args) => {
      const query = (args as { query: string }).query
      return lookupRestaurantEvidence(scope.pool, query || scope.request.message?.slice(0, 200) || '')
    },
  })

  const searchMenu = async (args: unknown) => {
    const knowledge = requireKnowledge(scope)
    const message = scope.request.message ?? ''
    const text = scope.understanding ? scope.understanding.searchForm : normalizeIntent(message)
    const search = args as { query?: string; limit?: number; category_id?: string }
    const refersToViewedItem = Boolean(scope.request.page_context?.menu_item_id &&
      /\b(?:mon nay|cai nay|mon dang xem)\b/.test(text) &&
      /\b(?:gom|nguyen lieu|thanh phan|cay|gia|bao nhieu|giao duoc|co gi|lam tu|mo ta)\b/.test(text))
    const viewedItem = refersToViewedItem
      ? scope.catalog.find((item) => item.id === scope.request.page_context?.menu_item_id) : undefined
    const topic = resolveFoodTopic(scope)
    const constraints = scope.next.constraints
    const listsSpecialties = wantsAllSpecialties(topic)
    const pending = scope.next.pending_items ?? []
    const shown = new Set(pending.map((item) => item.menu_item_id))
    const notShown = (items: MenuItemCatalogExtended[]) => items.filter((item) => !shown.has(item.id))
    const vegetarianGuest = constraints.preferences.includes(VEGETARIAN_PREFERENCE) && !namesDish(topic.text)

    // Pools to try in order; only a replacement may move on when its topic runs dry.
    const pools: Array<{ items: MenuItemCatalogExtended[]; query: string }> = []
    if (viewedItem) pools.push({ items: [viewedItem], query: viewedItem.name })
    else if (topic.replacement) {
      const related = topic.carried ? dishesAbout(scope.catalog, topic.text) : scope.catalog
      pools.push({ items: notShown(related), query: '' })
      pools.push({ items: related, query: '' })
      if (topic.carried) pools.push({ items: notShown(scope.catalog), query: '' }, { items: scope.catalog, query: '' })
    } else {
      const ownRequest = !topic.carried && !topic.others && !listsSpecialties && !isVegetarianRequest(topic.text)
      let items = topic.lost ? scope.catalog : dishesAbout(scope.catalog, topic.text, ownRequest ? search.query : undefined)
      if (topic.lost) {
        const categories = new Set(scope.catalog.filter((item) => shown.has(item.id)).map((item) => item.category_name))
        if (categories.size === 1) items = items.filter((item) => categories.has(item.category_name))
      }
      if (topic.others) items = notShown(items)
      const customerQuery = topic.lost ? '' : topic.text.slice(0, 200)
      const modelQuery = ownRequest ? search.query : undefined
      if (modelQuery) pools.push({ items, query: modelQuery })
      // The model may search for words the menu does not use; the customer's own words are the second try.
      pools.push({ items, query: customerQuery })
    }

    // Money for a whole mâm says nothing about the price of one dish.
    const mealCeiling = constraints.is_hard_budget ? constraints.budget_vnd ?? undefined : undefined
    const retrieve = (pool: typeof pools[number]) =>
      retrieveMenuCandidates(vegetarianGuest ? pool.items.filter(isVegetarianDish) : pool.items, {
        query: pool.query,
        limit: listsSpecialties ? CONCIERGE_MAX_LISTED_DISHES : Math.min(search.limit ?? 4, 4),
        category_id: topic.others || topic.replacement || listsSpecialties ? undefined : search.category_id,
        include_variable_pricing: true,
        dislikes: constraints.dislikes,
        order_mode: constraints.order_mode,
        max_budget_vnd: topic.itemPriceCeilingVnd ?? mealCeiling,
        max_spice_level: constraints.max_spice_level }, knowledge)
    let candidates = await retrieve(pools[0])
    for (const pool of pools.slice(1)) {
      if (candidates.candidates.length) break
      candidates = await retrieve(pool)
    }
    return candidates
  }

  gateway.register({
    ...read('search_menu_items'),
    name: 'search_menu_items',
    execute: async (args) => {
      return V2_TOOL_REGISTRY.search_menu_items.output.parse(await searchMenu(args))
    },
  })

  gateway.register({
    ...read('recommend_meal'),
    name: 'recommend_meal',
    execute: async () => {
      const candidates = await retrieveMenuCandidates(scope.catalog, {
        limit: 8, diversify_categories: true, dislikes: scope.next.constraints.dislikes,
        order_mode: scope.next.constraints.order_mode, max_spice_level: scope.next.constraints.max_spice_level,
      }, requireKnowledge(scope))
      const plans = buildMealPlans(candidates.candidates, scope.next.constraints, requireKnowledge(scope))
      return V2_TOOL_REGISTRY.recommend_meal.output.parse({ ...candidates, plans })
    },
  })

  gateway.register({
    ...read('check_reservation_availability'),
    name: 'check_reservation_availability',
    execute: async () => {
      const query = scope.reservationQuery
      if (!query) throw new Error('MISSING_RESERVATION_QUERY')
      const startsAt = new Date(query.startsAt)
      try {
        const availability = await checkReservationAvailability(scope.pool, startsAt, query.guests)
        return V2_TOOL_REGISTRY.check_reservation_availability.output.parse(availability)
      } catch {
        return V2_TOOL_REGISTRY.check_reservation_availability.output.parse({
          status: 'unverified', starts_at: startsAt.toISOString(), guest_count: query.guests,
          reason: 'Reservation availability could not be verified.',
        })
      }
    },
  })
}

export interface ModelToolCall {
  id?: string
  name: string
  arguments: unknown
}

/** Legacy pre-filter (allowed set + registry read-kind) then gateway enforcement. */
export function selectToolCalls(
  activeTools: ModelTool[],
  planCalls: ModelToolCall[],
  fallbackCalls: ModelToolCall[],
): ModelToolCall[] {
  const allowedToolNames = new Set(activeTools.map((tool) => tool.name))
  const modelCalls = planCalls.filter((call) => {
    if (!allowedToolNames.has(call.name) || !Object.hasOwn(V2_TOOL_REGISTRY, call.name)) return false
    try { return validateV2Tool(call.name, call.arguments).tool.kind === 'read' }
    catch { return false }
  })
  return modelCalls.length ? modelCalls : fallbackCalls
}

export async function runModelTools(
  scope: TurnScope,
  gateway: ToolGateway,
  calls: ModelToolCall[],
): Promise<ToolExchange[]> {
  const exchanges: ToolExchange[] = []
  for (const call of calls) {
    const checked = validateV2Tool(call.name, call.arguments)
    if (checked.tool.kind !== 'read') throw new Error('UNAUTHORIZED_TOOL_MUTATION')
    scope.budget.consumeTool()
    const exchangeId = 'id' in call && typeof call.id === 'string' ? call.id : `server_${crypto.randomUUID()}`
    const observation: ToolObservation = await gateway.execute(call.name, checked.args, {
      principal: scope.capability.principal,
      ownerUserId: scope.capability.principal.userId,
      signal: scope.helpers.signal,
    })
    exchanges.push({ id: exchangeId, name: call.name, arguments: checked.args, result: observation.data })
  }
  return exchanges
}

export function createTurnGateway(scope: TurnScope): ToolGateway {
  const gateway = new ToolGateway((event) => scope.toolEvents.push(event))
  registerTurnExecutors(gateway, scope)
  return gateway
}

export function computeEvidenceStatus(exchanges: ToolExchange[]): 'known' | 'unknown' | 'unavailable' {
  return exchanges.some((exchange) => {
    const value = exchange.result as { status?: string; plans?: unknown[]; candidates?: unknown[]; item?: unknown; orders?: unknown[]; addresses?: unknown[] } | null
    return value?.status === 'unknown' || value?.status === 'unavailable' ||
      (Array.isArray(value?.candidates) && value.candidates.length === 0 && !value.plans?.length) ||
      ('item' in (value ?? {}) && value?.item === null) ||
      (Array.isArray(value?.orders) && value.orders.length === 0) ||
      (Array.isArray(value?.addresses) && value.addresses.length === 0)
  }) ? 'unknown' : 'known'
}
