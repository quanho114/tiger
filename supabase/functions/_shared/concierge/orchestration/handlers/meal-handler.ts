/**
 * Asks for what is missing before a mâm can be planned, or plans it on the
 * server and lets the model write the reply. Either way one model call.
 */

import type { ToolGateway } from '../../tools/gateway.ts'
import { collectExplicitFacts } from '../main-context.ts'
import type { MealTurn } from '../meal-flow.ts'
import { computeEvidenceStatus, runModelTools } from '../tool-runner.ts'
import type { TurnScope } from '../turn-context.ts'
import { applyCandidateObservation } from './food-handler.ts'

export async function handleMealQuestion(scope: TurnScope, turn: MealTurn): Promise<void> {
  collectExplicitFacts(scope)
  const both = turn.missing.length === 2
  const wanted = both ? 'roughly how much they want to spend on the whole meal and how many people are eating, together in one short natural question'
    : turn.missing[0] === 'party' ? `only how many people are eating${turn.op === 'adjust' ? ' in total now' : ''}` : 'only roughly how much they want to spend on the whole meal'
  await scope.helpers.modelConversation(`${scope.request.message ?? ''}\n(Server note, not from the guest: they want a set of dishes (mâm) for the table. Ask ${wanted}. ` +
    'Make clear a rough answer is fine or that you can simply suggest something. Do not name dishes, prices or example amounts yet.)')
}

// The planner's own notes are explained where tool results are compacted; these codes come from the flow.
const NOTES: Record<string, string> = {
  UNCHANGED: 'the set stayed as it was',
  THEME_NOT_AVAILABLE: 'nothing suitable matches the kind of food they asked for',
  PARTY_OVER_30: 'sized for 30 guests at most; suggest contacting the restaurant for a bigger group',
  NO_SET_FITS_BUDGET: 'no set could be put together for this budget; the listed dishes are the closest',
  NO_VEGETARIAN_DISHES: 'the menu has no dish marked chay (vegetarian); say so plainly and suggest asking the staff what the kitchen can make',
  OVER_BUDGET_LIMIT: 'that would go over the most they want to spend, so it was not changed',
  PRICIEST_PRICED_DISH: 'the dish added is the most expensive one with a listed price; market-price dishes are not counted',
  NO_MATCHING_DISHES: 'no dish matches their restrictions',
  MARKET_PRICE: 'that dish is sold at a daily market price, so it cannot be added to a priced set; they can ask staff',
  NOT_ON_MENU: 'that is not on the menu',
  NOT_SUITABLE: 'that dish conflicts with what they said earlier',
  NOT_IN_THIS_SET: 'that dish is not in the set',
}
const DONE: Record<MealTurn['op'], string> = {
  new: 'The server planned the set below for this request.',
  refresh: 'The server planned a different set, as they asked.',
  adjust: 'The server changed the set as they asked and kept the rest.',
  show: 'They ask about the set already on screen, which is repeated below; answer the question about it.',
}

function planPrompt(scope: TurnScope, turn: MealTurn, result: unknown): string {
  const { notes = [], plans = [], candidates = [] } = result as { notes?: string[]; plans?: unknown[]; candidates?: unknown[] }
  const explained = notes.map((note) => {
    const [code, detail] = note.split(': ')
    return NOTES[code] ? `${detail ? `${detail}: ` : ''}${NOTES[code]}` : null
  }).filter(Boolean)
  return `${scope.request.message ?? ''}\n(Server note, not from the guest: ${plans.length ? DONE[turn.op] : candidates.length ? 'No set could be planned; only single dishes are listed.' : 'No set could be planned and no dishes are shown.'} ` +
    `${plans.length ? 'Reply in two to four friendly sentences about why it suits them; you may name a few dishes and give the total exactly as in the tool result.'
      : 'Reply in one to three friendly sentences and say why.'}` +
    `${turn.kind === 'plan' && plans.length ? ' Do not ask for budget or party size.' : ''}${explained.length ? ` Mention what matters: ${explained.join('; ')}.` : ''})`
}

export async function handleMealPlan(scope: TurnScope, gateway: ToolGateway, turn: MealTurn): Promise<void> {
  const exchanges = await runModelTools(scope, gateway, [{ name: 'recommend_meal', arguments: {} }])
  for (const exchange of exchanges) applyCandidateObservation(scope, exchange, scope.record.state_version)
  await scope.helpers.modelGroundedReply(planPrompt(scope, turn, exchanges[0].result), exchanges, computeEvidenceStatus(exchanges))
}
