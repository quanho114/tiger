import { expect, it } from 'vitest'
import { alcoholWish, hasNoPreference, hotpotWish, isUnlimited, mealText, namesMeal, parseBareMoney, parseMealEdits, parseMealMoney, parseMealParty } from '../../supabase/functions/_shared/concierge/understanding/meal-language.ts'
import { parseFoodExclusions } from '../../supabase/functions/_shared/concierge/understanding/food-language.ts'
import { readMealState, writeMealState } from '../../supabase/functions/_shared/concierge/orchestration/meal-flow.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'

const money = (message: string) => parseMealMoney(mealText(message))
const party = (message: string) => parseMealParty(mealText(message))

it.each([['500k', 500_000], ['1tr5', 1_500_000], ['1 triệu rưỡi', 1_500_000], ['2 củ', 2_000_000], ['2 cu ruoi', 2_500_000], ['800 nghìn', 800_000], ['năm trăm nghìn', 500_000],
  ['hai triệu', 2_000_000], ['nửa triệu', 500_000], ['1.500.000', 1_500_000], ['1.200k', 1_200_000], ['1,5 triệu', 1_500_000], ['tầm 1tr', 1_000_000], ['khoảng 1tr2', 1_200_000]] as const)(
  '%s is a soft amount', (message, max) => expect(money(message)).toEqual({ max, hard: false }))
it.each(['dưới 1tr', 'tối đa 1 triệu', 'không quá 1tr', 'ko quá 1 củ', '1tr đổ lại', 'bớt tiền còn 1tr'])('%s is a ceiling', (message) =>
  expect(money(message)).toEqual({ max: 1_000_000, hard: true }))
it.each([['từ 1 đến 2 triệu', 1_000_000, 2_000_000], ['1-2tr', 1_000_000, 2_000_000], ['800-1tr', 800_000, 1_000_000], ['500k-1tr', 500_000, 1_000_000]] as const)(
  '%s is a range', (message, min, max) => expect(money(message)).toEqual({ min, max, hard: true }))
it('reads money per person, never per dish, fee or vegetable', () => {
  for (const message of ['300k một người', '300k/người', '300k/ng', 'mỗi người 300k', '4 người, 300k 1 người']) expect(money(message)).toMatchObject({ max: 300_000, perPerson: true })
  for (const message of ['gà 300k/con', 'mỗi món 200k', '2 củ khoai', 'phí ship 50k', '7h tối', 'củ sả']) expect(money(message)).toBeUndefined()
  expect(money('mâm cho nhà có trẻ con tầm 1 triệu')?.hard).toBe(false)
  expect(parseBareMoney('500')).toEqual({ max: 500_000, hard: false })
  expect(parseBareMoney('2')).toEqual({ max: 2_000_000, hard: false })
})
it.each([['4 ng', 4], ['bốn người', 4], ['mười hai người', 12], ['hai đứa', 2], ['nhóm 5', 5], ['5-6 người', 6], ['mâm cho 6', 6], ['4 bạn', 4], ['dưới 500k cho 4 người', 4]] as const)(
  '%s is a head count', (message, adults) => expect(party(message)).toEqual({ adults }))
it('reads children and changes, not seasons or parents', () => {
  expect(party('2 vợ chồng 1 bé')).toMatchObject({ adults: 2, children: 1 })
  expect(party('4 người lớn 2 trẻ em')).toMatchObject({ adults: 4, children: 2 })
  expect(party('6 người có 2 bé')).toEqual({ adults: 6, children: 2, childrenIncluded: true })
  expect(party('thêm 2 người nữa')).toEqual({ addAdults: 2 })
  expect(party('bớt 1 người')).toEqual({ addAdults: -1 })
  for (const message of ['bốn mùa', 'ba mẹ mình', '2 con gà', '300k một người', '4 bàn']) expect(party(message)).toBeUndefined()
})
it('tells "any price" from "you choose"', () => {
  for (const message of ['bao nhiêu cũng được', 'không giới hạn', 'giá nào cũng được', 'ko giới hạn', 'bao nhiu cx đc']) expect(isUnlimited(mealText(message))).toBe(true)
  for (const message of ['tùy bạn', 'sao cũng được', 'không biết']) {
    expect(isUnlimited(mealText(message))).toBe(false)
    expect(hasNoPreference(mealText(message))).toBe(true)
  }
  expect(hasNoPreference(mealText('mình chưa biết ăn gì'))).toBe(false)
})
it('tells mâm from mắm and combos from the dish named Combo', () => {
  for (const message of ['tư vấn mâm', 'mam 4 nguoi', 'combo cho 4 người', 'set 1tr']) expect(namesMeal(mealText(message))).toBe(true)
  for (const message of ['ếch chiên mắm', 'ech chien mam', 'ga chien nuoc mam', 'combo dồi sụn', 'đặt tiệc cưới']) expect(namesMeal(mealText(message))).toBe(false)
})
it('reads wishes', () => {
  expect(['không uống được rượu', 'ko nhậu', 'đi nhậu', 'có rượu'].map((message) => alcoholWish(mealText(message)))).toEqual(['avoid', 'avoid', 'want', 'want'])
  expect(['không lẩu', 'ko ăn lẩu', 'có lẩu'].map((message) => hotpotWish(mealText(message)))).toEqual(['avoid', 'avoid', 'want'])
})
it.each([['bỏ rượu', { op: 'remove', what: 'rượu' }], ['đổi lẩu khác', { op: 'replace', what: 'lẩu', another: true }], ['thêm món gà', { op: 'add', what: 'gà' }],
  ['bỏ món ếch chiên mắm', { op: 'remove', what: 'ếch chiên mắm' }], ['đổi ếch sang lươn', { op: 'replace', what: 'ếch', into: 'lươn' }],
  ['cho mình đổi lẩu khác nhé', { op: 'replace', what: 'lẩu', another: true }], ['thêm món nữa', { op: 'add', what: '' }]] as const)(
  '%s is one edit', (message, edit) => expect(parseMealEdits(message)).toMatchObject({ refresh: false, edits: [edit] }))
it('keeps money, people and whole-mâm changes out of dish edits', () => {
  for (const message of ['thêm 2 người nữa', 'bớt tiền còn 800k', 'rẻ hơn chút', 'còn lẩu nào khác không']) expect(parseMealEdits(message).edits).toEqual([])
  for (const message of ['đổi mâm khác', 'món khác đi', 'gợi ý lại đi']) expect(parseMealEdits(message)).toEqual({ refresh: true, edits: [] })
  expect(parseMealEdits('bỏ rượu và thêm món gà').edits).toHaveLength(2)
})
it('stores the mâm memory in a field older sessions and older code already know', () => {
  const constraints = emptyConciergeSession().constraints
  expect(readMealState(constraints)).toBeNull()
  const state = { asked: true, awaiting: ['budget' as const, 'party' as const], perPerson: { min: 200_000, max: 300_000, hard: true }, hotpot: 'avoid' as const, theme: ['ga'], themeOnly: true }
  expect(readMealState({ ...constraints, meal_purpose: writeMealState(state) })).toEqual(state)
  expect(writeMealState({ ...state, ownBudget: true, unlimited: true, alcohol: 'avoid', vegetarian: true, theme: Array(12).fill('hai san') }).length).toBeLessThanOrEqual(120)
})
it.each([['mâm 1tr không hải sản', ['Hải sản']], ['mâm có lẩu không hải sản', ['Hải sản']], ['không gà không bò', ['Gà', 'Bò']], ['đừng cho gà, bò', ['Gà', 'Bò']], ['không gà thì có gì', ['Gà']],
  ['khong lay ga', ['Gà']], ['quán ơi đừng cho gà', ['Gà']], ['khỏi cá nha', ['Cá']], ['bo hai san ra', ['Hải sản']], ['không lẩu cá', ['Lẩu cá']], ['không thích lươn ếch', ['Lươn', 'Ếch']]] as const)(
  '%s refuses a food', (message, dislikes) => expect(parseFoodExclusions(message).dislikes).toEqual(dislikes))
it.each(['có gà không', 'gà không', 'co ga khong', 'có lẩu không vậy', 'quán không có gà à', 'quán không có gà', 'không có gà à', 'có hải sản không', 'không biết ăn gì', 'món gà không xương', 'lẩu không cay',
  'có gà không có lẩu không', 'co ga khong co lau khong', 'có gà không, có bò không', 'gà không bò không', 'đừng bỏ gà nha', 'không bỏ gà', 'ếch chiên không hành', 'loại gà nào ngon', 'sao quán không có bò', 'món này không có hải sản à',
  'món này không phải gà à', 'dung ga nuong', 'lay ga bo', 'miễn có gà là được', 'bỏ rượu', 'bỏ lẩu', 'bỏ món ếch chiên mắm', 'bò xông khói gà'])(
  '%s refuses nothing', (message) => expect(parseFoodExclusions(message).dislikes).toEqual([]))
it('reads a number of portions, not people or an extra dish', () => {
  expect(parseMealEdits('lấy 2 phần gỏi').edits).toEqual([{ op: 'set', what: 'gỏi', count: 2 }])
  expect(parseMealEdits('2 noi lau di').edits).toEqual([{ op: 'set', what: 'lau', count: 2 }])
  expect(parseMealEdits('thêm 2 phần gỏi').edits).toEqual([{ op: 'add', what: 'gỏi', count: 2 }])
  expect(parseMealEdits('2 phần cho 4 người').edits).toEqual([])
})
