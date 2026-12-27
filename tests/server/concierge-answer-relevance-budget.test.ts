import { expect, it } from 'vitest'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { classifyConciergeTurn } from '../../supabase/functions/_shared/concierge/understanding/intent-classifier.ts'
import { applyTurnConstraints } from '../../supabase/functions/_shared/concierge/understanding/constraint-extractor.ts'

const base = emptyConciergeSession().constraints

it.each([
  ['4 người ăn 500k', 4, 500_000], ['6 người ăn 1 triệu rưỡi', 6, 1_500_000], ['10 người ăn 2tr', 10, 2_000_000],
  ['10 người 2tr rưỡi', 10, 2_500_000], ['6 người 1tr5', 6, 1_500_000], ['6 nguoi an 1 trieu ruoi', 6, 1_500_000],
  ['500k cho 4 người', 4, 500_000], ['4 người, 500k', 4, 500_000], ['1 triệu 4 người ăn gì', 4, 1_000_000], ['4 người ăn 100.000đ', 4, 100_000],
])('%s is a soft whole-meal budget', (message, party, budget_vnd) => {
  expect(classifyConciergeTurn(message)).toBe('food')
  const next = applyTurnConstraints(message, base)
  expect(next).toMatchObject({ budget_vnd, is_hard_budget: false, party_size_confirmed: true })
  expect(next.adults + next.children).toBe(party)
})

it('keeps explicit ceilings hard', () => {
  for (const message of ['tối đa 500k cho 4 người', '4 người dưới 500k', '4 người ngân sách 500k']) {
    expect(applyTurnConstraints(message, base)).toMatchObject({ budget_vnd: 500_000, is_hard_budget: true })
  }
  expect(applyTurnConstraints('tối đa 1 triệu rưỡi', base).budget_vnd).toBe(1_500_000)
})

it.each(['gà 300k/người', '4 người 300k/người', '4 người, mỗi người 200k', '4 người 200k một người', '4 người gà 300k', '4 người phí ship 50k', '4 người ăn 2 món'])(
  '%s is not guessed', (message) => expect(applyTurnConstraints(message, base).budget_vnd).toBeNull())
