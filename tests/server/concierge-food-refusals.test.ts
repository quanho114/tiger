import { describe, expect, it } from 'vitest'
import { dislikeMatcher, parseFoodExclusions } from '../../supabase/functions/_shared/concierge/understanding/food-language.ts'
import { NOT_REFUSALS, REFUSALS } from './fixtures/food-refusals.ts'

const DISHES: Record<string, string> = { ga: 'Gà luộc', bo: 'Bò nướng tảng', heo: 'Sườn kho', ca: 'Cá lăng kho tộ', tom: 'Tôm hấp', muc: 'Mực chiên xù',
  oc: 'Ốc nhồi ống tre', cua: 'Cua hấp', ngheu: 'Nghêu hấp sả', ech: 'Ếch chiên giòn', luon: 'Lươn chiên giòn' }
const SEAFOOD = ['ca', 'tom', 'muc', 'oc', 'cua', 'ngheu']
/** Foods whose plain dish would be hidden after this message, for good or for one answer. */
export function refusedFoods(message: string): string[] {
  const { dislikes, except } = parseFoodExclusions(message)
  const isRefused = dislikeMatcher([...dislikes, ...except])
  return Object.keys(DISHES).filter((food) => isRefused({ name: DISHES[food] })).sort()
}
const expected = (foods: string) => [...new Set(foods.split(',').flatMap((food) => food === 'haisan' ? SEAFOOD : [food]))].sort()

describe.each(['developed', 'heldOut'] as const)('%s phrasings', (half) => {
  it.each(REFUSALS[half])('%s refuses %s', (message, foods) => expect(refusedFoods(message)).toEqual(expected(foods)))
  it.each(NOT_REFUSALS[half])('%s refuses nothing', (message) => expect(refusedFoods(message)).toEqual([]))
})
