import type pg from 'pg'
import { AppError } from '../errors.ts'
import { ConciergeV2SessionMutableStateSchema, type ConciergeV2Activity, type ConciergeV2SessionRecord, type ConciergeV2TurnRequest, type ConciergeV2StoredTurnResult } from '../contracts/concierge-v2.ts'
import { buildConciergeContext, TurnBudget, type ToolExchange } from './context.ts'
import { summarizeSession } from './session-summary.ts'
import { V2_READ_TOOLS, withToolTimeout } from './tool-registry.ts'
import { createTurnOrchestrator } from './llm-config.ts'
import type { ConciergeLlmOrchestrator } from './llm.ts'
import { normalizeIntent } from './understanding/normalizer.ts'
import { understandTurn } from './understanding/engine.ts'
import { mergeConstraintDelta } from './understanding/constraint-extractor.ts'
import { checkConversationReply, checkGroundedReply, PROBLEM_HINTS, type GuestFacts, type ReplyCheck } from './response-guard.ts'
import { suggestConciergeActions } from './suggested-actions.ts'
import { resolveCapabilityContext } from './capabilities/resolver.ts'
import { resolveRoute, isAccountRead } from './orchestration/capability-router.ts'
import { loadMainContext } from './orchestration/main-context.ts'
import { createTurnGateway, selectToolCalls, runModelTools, computeEvidenceStatus } from './orchestration/tool-runner.ts'
import { mentionsAllergy } from './understanding/food-language.ts'
import { ALLERGY_NOTICE, handleAllergyNotice, handleRefresh, handleConversation } from './orchestration/handlers/conversation-handler.ts'
import { handleAccountRefusal, applyAccountObservation } from './orchestration/handlers/account-handler.ts'
import { handleRestaurantFact, applyLookupObservation } from './orchestration/handlers/restaurant-handler.ts'
import { handleMealPlan, handleMealQuestion } from './orchestration/handlers/meal-handler.ts'
import { currentMeal, resolveMealTurn, settleMealState } from './orchestration/meal-flow.ts'
import { handleReservationCheck } from './orchestration/handlers/reservation-handler.ts'
import { buildFallbackCalls, activeToolsFor, applyMenuItemObservation, applyCandidateObservation } from './orchestration/handlers/food-handler.ts'
import type { TurnScope } from './orchestration/turn-context.ts'

function mergeConstraints(previous: string[], values: string[]) {
  return [...new Set([...previous, ...values])].slice(0, 12)
}

export async function orchestrateGroundedTurn(request: ConciergeV2TurnRequest, record: ConciergeV2SessionRecord, pool: pg.Pool,
  injected?: ConciergeLlmOrchestrator, onActivity?: (activity: ConciergeV2Activity) => void,
  onSafeText?: (text: string) => void, signal?: AbortSignal) {
  let next = summarizeSession(ConciergeV2SessionMutableStateSchema.parse(recordMutable(record)))
  const result: ConciergeV2StoredTurnResult = { response_id: crypto.randomUUID(), message: '', cards: [], warnings: [], phase: 'DISCOVERY' }
  const budget = new TurnBudget()
  let contextTrimmed = false
  let delegate: ConciergeLlmOrchestrator | undefined
  const getDelegate = async () => delegate ??= await createTurnOrchestrator(pool, injected)
  const askModel = async (prompt: string, tools: typeof V2_READ_TOOLS = [], exchanges: ToolExchange[] = [], retry = false) => {
    const context = buildConciergeContext({ state: scope.next, message: prompt, tools, exchanges, pageContext: request.page_context,
      targetTokens: budget.shareFor(tools.length ? 'plan' : retry ? 'retry' : 'reply') })
    contextTrimmed ||= context.trimmed
    budget.consume(context.inputTokens, retry)
    onActivity?.('thinking')
    const response = await withToolTimeout((await getDelegate()).orchestrateTurn(prompt, [], {
      bounded: context, signal, requestId: request.request_id,
    }), 11000)
    budget.recordUsage(response.tokens_used)
    return response
  }
  /** What the guest said or confirmed, so the reply may repeat it. */
  const guestFacts = (): GuestFacts => {
    const { adults, children, party_size_confirmed: confirmed, budget_vnd: amount } = scope.next.constraints
    return { message, quantities, party: confirmed ? [adults + children, adults, children] : [], budget: amount == null ? [] : [amount] }
  }
  const reply = async (prompt: string, exchanges: ToolExchange[], check: (text: string) => ReplyCheck, failure: string) => {
    let checked = check((await askModel(prompt, [], exchanges)).reply_text)
    if (checked.problem) {
      const retryPrompt = `${prompt}\n(The previous reply failed grounding checks: ${PROBLEM_HINTS[checked.problem]}. Write a new reply to the guest without mentioning this.)`
      checked = check((await askModel(retryPrompt, [], exchanges, true)).reply_text)
    }
    if (checked.reply === null) throw new AppError('UNSAFE_CONCIERGE_RESPONSE', failure, 502)
    result.message = checked.reply
    onSafeText?.(checked.reply)
  }
  const modelConversation = (prompt: string) =>
    reply(prompt, [], (text) => checkConversationReply(text, guestFacts()), 'Không thể tạo phản hồi an toàn từ câu trả lời của trợ lý.')
  const modelGroundedReply = (prompt: string, exchanges: ToolExchange[], evidenceStatus: 'known' | 'unknown' | 'unavailable' = 'known') => {
    const evidence = JSON.stringify(exchanges.map(exchange => exchange.result))
    return reply(prompt, compactToolExchanges(exchanges), (text) => checkGroundedReply(text, evidence, evidenceStatus, guestFacts()),
      'Trợ lý không tạo được câu trả lời có căn cứ.')
  }
  const finish = () => {
    result.suggested_actions = suggestConciergeActions(result, scope.next)
    if (request.message) scope.next.transcript.push({ role: 'user', content: request.message })
    if (result.message) scope.next.transcript.push({ role: 'assistant', content: result.message })
    scope.next = summarizeSession(scope.next)
    next = scope.next
    return { next, result, metrics: { model_calls: budget.calls, input_tokens: budget.inputTokens, tool_count: budget.tools,
      reported_input_tokens: budget.reportedInputTokens, output_tokens: budget.outputTokens, summary_used: Boolean(next.summary), context_trimmed: contextTrimmed,
      safety_blocks: result.warnings.length } }
  }

  const message = request.message ?? ''
  const understanding = message ? understandTurn(message, Boolean(next.pending_items?.length)) : null
  const text = understanding ? understanding.searchForm : normalizeIntent(message)
  const turnIntent = understanding?.intent ?? null
  const dishReply = understanding?.dishReply ?? 'none'
  // "lấy 2 ếch chiên giòn": the reply may repeat the customer's own small quantity.
  const quantities = dishReply === 'named' || dishReply === 'confirm' ? text.match(/\b\d{1,2}\b/g) ?? [] : []
  const meal = resolveMealTurn({ message, understanding, constraints: next.constraints, pending: next.pending_items, transcript: next.transcript })
  if (meal) next.constraints = meal.constraints
  else if (understanding) {
    next.constraints = settleMealState(mergeConstraintDelta(next.constraints, understanding.constraintsDelta), message,
      understanding.constraintsDelta.budgetVnd !== undefined)
  }
  const replacement = next.pending_items?.length && (!meal || meal.rejectsFood) ? /^(?:doi|thay)\s+mon\s+(.+?)(?:\s+(?:di|nhe|nha))?$/.exec(text) : null
  if (replacement) next.constraints.dislikes = mergeConstraints(next.constraints.dislikes, [replacement[1]])
  if (request.page_context?.order_mode) next.constraints.order_mode = request.page_context.order_mode

  const capability = resolveCapabilityContext({
    actorType: record.actor.authenticated_user_id ? 'customer' : 'guest',
    sessionId: record.session_id,
    userId: record.actor.authenticated_user_id ?? undefined,
  })
  if (dishReply === 'reject' || dishReply === 'reject_named') {
    // The mâm stays, so "bỏ rượu" still works after "để xem".
    next.pending_items = currentMeal(next.pending_items)
    next.pending_suggestion_ids = next.pending_items.map((item) => item.suggestion_id)
  }

  const scope: TurnScope = {
    request, record, pool, capability, understanding, next, result, budget,
    helpers: { askModel, modelConversation, modelGroundedReply, onActivity, onSafeText, signal },
    toolEvents: [], knowledge: null, catalog: [], reservationQuery: null, meal,
  }
  const gateway = createTurnGateway(scope)
  const route = resolveRoute({ request, record, understanding, message, meal })

  if (route === 'refresh') {
    await handleRefresh(scope)
    return finish()
  }
  if (route === 'allergy_notice') {
    handleAllergyNotice(scope)
    return finish()
  }
  // A booking or opening-hours question still gets its answer, with the notice alongside.
  if ((route === 'reservation' || route === 'restaurant_fact') && mentionsAllergy(message)) result.warnings.push(ALLERGY_NOTICE)
  if (route === 'account_refusal') {
    await handleAccountRefusal(scope, turnIntent === 'order_history' ? 'order_history' : 'saved_address')
    return finish()
  }
  if (route === 'restaurant_fact') {
    await handleRestaurantFact(scope, gateway)
    return finish()
  }
  if (route === 'reservation') {
    await handleReservationCheck(scope, gateway)
    return finish()
  }
  if (route === 'conversation') {
    await handleConversation(scope)
    return finish()
  }

  if (route === 'meal' && meal?.kind === 'ask') {
    await handleMealQuestion(scope, meal)
    return finish()
  }

  const accountRead = isAccountRead(turnIntent)
  if (!accountRead) onActivity?.(turnIntent === 'faq' ? 'checking_info' : 'checking_menu')
  const main = await loadMainContext(scope, accountRead)
  if (!main) return finish()

  if (route === 'meal' && meal) {
    await handleMealPlan(scope, gateway, meal)
    return finish()
  }

  if (request.action?.type === 'answer_clarification') {
    const { choice_field: field, choice_value: value } = request.action
    if (field === 'guests') { scope.next.constraints.adults = Number(value); scope.next.constraints.party_size_confirmed = true }
    else scope.next.constraints.appetite = value as 'light' | 'normal' | 'heavy'
  }

  const fallbackCalls = buildFallbackCalls(scope, main.viewedItem, main.namedExactItem, main.faq, accountRead)
  const activeTools = activeToolsFor(scope, main.faq, accountRead, main.factualQuestion)
  const plan = await askModel(message, activeTools)
  const calls = selectToolCalls(activeTools, plan.tool_calls, fallbackCalls)
  const exchanges = await runModelTools(scope, gateway, calls)
  for (const exchange of exchanges) {
    if (exchange.name === 'get_recent_orders' || exchange.name === 'get_saved_addresses') {
      applyAccountObservation(scope, exchange)
    } else if (exchange.name === 'lookup_restaurant_info') {
      applyLookupObservation(scope)
    } else if (exchange.name === 'get_menu_item') {
      applyMenuItemObservation(scope, exchange)
    } else {
      applyCandidateObservation(scope, exchange, record.state_version)
    }
  }
  await modelGroundedReply(message, exchanges, computeEvidenceStatus(exchanges))
  return finish()
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

/** Only what the reply can use: names, what sets a dish apart, and the totals it may mention. */
function compactMenuItem(value: unknown, brief = false) {
  const item = record(value)
  const mode = item.pricing_mode ?? 'fixed'
  const priceOnCard = mode === 'range' && item.price_min != null && item.price_max != null ? 'range' : mode === 'fixed' && item.price_vnd != null ? 'fixed' : 'not verified'
  return { name: item.name,
    ...(!(brief && priceOnCard !== 'not verified') && { price_on_card: priceOnCard }),
    ...(!brief && item.category_name !== undefined && { category_name: item.category_name }),
    ...(item.is_available === false && { is_available: false }),
    ...(Boolean(item.spice_level) && { spice_level: item.spice_level }) }
}

/** Facts behind the planner's note codes; the model rewords them, so no code can reach the guest. */
const MEAL_NOTES: Record<string, string> = {
  PORTIONS_ESTIMATED: 'amounts are only an estimate, the restaurant has not confirmed portions',
  NO_HOTPOT_BUDGET: 'no lẩu because of the budget',
  NO_HOTPOT_AVAILABLE: 'no suitable lẩu',
  NO_DRINK: 'no drink included',
  BUDGET_LEFT_OVER: 'part of the budget is unspent',
  NOT_ENOUGH_FOR_PARTY: 'clearly too little food for the group; say so honestly',
  OVER_SOFT_BUDGET: 'slightly above the budget',
  CHANGE_NOT_POSSIBLE: 'the requested change could not be made',
}

export function compactToolExchanges(exchanges: ToolExchange[]): ToolExchange[] {
  return exchanges.map(exchange => {
    const value = record(exchange.result)
    if (exchange.name === 'get_menu_item') return { ...exchange, result: { item: value.item ? compactMenuItem(value.item) : null, description: value.description } }
    if (exchange.name !== 'search_menu_items' && exchange.name !== 'recommend_meal') return { ...exchange, result: value }
    const { candidates: rawCandidates, plans: rawPlans, total_matching: total, relaxed_filters: relaxed,
      staff_confirmation_required: _staff, allergy_warning: _warning, notes, ...facts } = value
    const candidates = Array.isArray(rawCandidates) ? rawCandidates : []
    const plans = (Array.isArray(rawPlans) ? rawPlans : []).map(rawPlan => {
      const plan = record(rawPlan)
      const min = plan.subtotal_min_vnd ?? plan.subtotal_vnd, max = plan.subtotal_max_vnd ?? plan.subtotal_vnd
      return { dishes: (Array.isArray(plan.lines) ? plan.lines : []).map(line => `${record(line).quantity} × ${String(record(record(line).item).name)}`),
        ...(min === max ? { total_vnd: max } : { total_min_vnd: min, total_max_vnd: max }),
        ...(Array.isArray(plan.warnings) && plan.warnings.length && { warnings: plan.warnings }) }
    })
    return { ...exchange, result: {
      // The cards show the plan, so the dishes it was picked from would only invite talk of others.
      ...(plans.length ? { plans } : { candidates: candidates.map(item => compactMenuItem(item, candidates.length > 8)),
        ...(typeof total === 'number' && total > candidates.length && { total_matching: total }) }),
      ...(Array.isArray(relaxed) && relaxed.length && { relaxed_filters: relaxed }),
      ...(Array.isArray(notes) && notes.length && { notes: notes.map(note => MEAL_NOTES[String(note)] ?? note) }),
      ...facts } }
  })
}

export function recordMutable(record: ConciergeV2SessionRecord) {
  const { session_id: _id, capability_hash: _cap, state_version: _version, actor: _actor,
    created_at: _created, idle_expires_at: _idle, absolute_expires_at: _absolute, idempotency: _replay, ...mutable } = record
  return mutable
}
