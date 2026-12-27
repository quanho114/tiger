/**
 * Tiger Agent V3 — Phase 3: Understanding types.
 *
 * ONE canonical interpretation per customer turn. Deterministic only —
 * no LLM calls in this phase.
 */

/** Contract intent names — identical to the legacy classifier. */
export type ConciergeTurnIntent =
  | 'greeting' | 'identity' | 'thanks' | 'farewell' | 'reservation'
  | 'faq' | 'food' | 'constraints' | 'order_history' | 'saved_address' | 'other'

/** Pure parse output — a DELTA, never a session mutation. */
export interface ConstraintDelta {
  partyTotal?: number
  childCount?: number | null
  /** 'co' | 'them' | 'voi' — verb driving the child-count merge. */
  childVerb?: string
  spice?: 'zero' | 'clear'
  budgetVnd?: number
  /** Raw budget marker word (`ngan sach`, `toi da`, `con`, …) for hard-budget merge. */
  budgetMarker?: string
  /** Price ceiling for a single dish in this question; never a whole-meal budget. */
  itemPriceCeilingVnd?: number
  /** Foods the customer will not eat ("không ăn hải sản"), kept for the session. */
  dislikes?: string[]
  /** Earlier dislikes taken back ("ăn được hải sản rồi"). Never touches allergies. */
  allowedFoods?: string[]
  /** The customer says they eat vegetarian (true) or no longer do (false). */
  vegetarian?: boolean
}

/**
 * How the customer answers a dish suggestion. The assistant cannot change a cart,
 * so this only steers routing: `named` picks or drops a dish by name, `confirm` is
 * "ok"/"chốt"/"lấy món này", `reject` is "không"/"để xem", `reject_named` is "không lấy X".
 */
export type DishReply = 'none' | 'named' | 'confirm' | 'reject' | 'reject_named'

export interface TurnUnderstanding {
  /** Accent-free, lowercase match form of the message. */
  searchForm: string
  intent: ConciergeTurnIntent
  constraintsDelta: ConstraintDelta
  dishReply: DishReply
  entities: {
    /** Present when intent is food and the message names one specific dish. */
    namedMenuQuery: string | null
  }
}
