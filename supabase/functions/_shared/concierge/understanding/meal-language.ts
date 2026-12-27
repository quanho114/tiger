/**
 * How guests talk about a mâm (a set of dishes for the table): money, party
 * size, wishes and edits, with or without accents and in chat spelling.
 * Pure and deterministic. What to do with it is decided in orchestration/meal-flow.ts.
 */

import { normalizeIntent } from './normalizer.ts'
import { foodText } from './food-language.ts'

interface Token { raw: string; plain: string; canon: string; marked: boolean }

const canonOf = (word: string) => foodText(word).words[0].canon
/** Same word when typed with accents, same letters when typed without. */
const isWord = (token: Token | undefined, ...words: string[]) => Boolean(token) && words.some((word) =>
  token!.marked ? token!.canon === canonOf(word) : token!.plain === normalizeIntent(word))

const DIGITS: [string, number][] = [['một', 1], ['mốt', 1], ['hai', 2], ['ba', 3], ['bốn', 4], ['tư', 4], ['năm', 5], ['lăm', 5],
  ['sáu', 6], ['bảy', 7], ['bẩy', 7], ['tám', 8], ['chín', 9]]
const digitOf = (token: Token | undefined) => DIGITS.find(([word]) => isWord(token, word))?.[1]
// A number word only counts in front of something countable: "bốn người", never "bốn mùa" or "ba mẹ".
const COUNTED = ['người', 'ng', 'khách', 'đứa', 'bạn', 'mạng', 'vợ', 'bé', 'trẻ', 'cháu', 'nhóc', 'mình', 'anh', 'triệu', 'tr', 'củ',
  'trăm', 'nghìn', 'ngàn', 'k', 'món', 'phần', 'nồi', 'lẩu', 'con', 'em', 'thành']
const CHAT_WORDS: Record<string, string> = { ko: 'khong', kh: 'khong', khg: 'khong', hok: 'khong', hong: 'khong', hem: 'khong', 
  dc: 'duoc', cx: 'cung', cg: 'cung', cug: 'cung', ng: 'nguoi', nguoi: 'nguoi', mn: 'moi nguoi', j: 'gi', nhiu: 'nhieu', triu: 'trieu',
  tv: 'tu van', lun: 'luon', oke: 'ok', okie: 'ok', okela: 'ok', vnd: 'd', dong: 'd', nghin: 'k', ngan: 'k', '~': 'khoang', '<': 'duoi', '–': '-', '—': '-' }
// Same letters, different words: keep them apart in the plain form.
const HOMOGRAPHS: [string, string][] = [['mắm', 'nuocmam'], ['bàn', 'caiban'], ['tỏi', 'cutoi'], ['bò', 'thitbo'], ['tám', '8'], ['mức', 'mucgia']]

function tokenize(message: string): Token[] {
  return (message.normalize('NFC').toLowerCase().match(/\p{L}+|\d+(?:[.,]\d+)*|[^\s\p{L}\d]/gu) ?? []).map((raw) => {
    const word = /^\p{L}/u.test(raw) ? foodText(raw).words[0] : undefined
    return word ? { raw, plain: word.plain, canon: word.canon, marked: word.marked } : { raw, plain: raw, canon: raw, marked: false }
  })
}

/** Single-spaced, accent-free text with chat spelling and number words written out. */
export function mealText(message: string): string {
  const tokens = tokenize(message)
  const words: string[] = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    const next = (offset: number) => tokens[index + offset]
    // "mười hai người", "hai mươi người", "ba triệu"
    let value: number | undefined
    let used = 0
    const first = digitOf(token)
    if (isWord(token, 'mười', 'chục')) {
      value = 10 + (digitOf(next(1)) ?? 0)
      used = digitOf(next(1)) === undefined ? 1 : 2
    } else if (first !== undefined && isWord(next(1), 'mươi', 'chục')) {
      value = first * 10 + (digitOf(next(2)) ?? 0)
      used = digitOf(next(2)) === undefined ? 2 : 3
    } else if (first !== undefined) { value = first; used = 1 }
    if (value !== undefined && isWord(next(used), ...COUNTED)) {
      words.push(String(value))
      index += used - 1
      continue
    }
    const previous = words.at(-1) ?? ''
    const afterNumber = /^\d/.test(previous) || previous === 'tram'
    if (token.plain === 'k') words.push(afterNumber ? 'k' : 'khong')
    else if (token.plain === 'bn') words.push(previous === 'tuy' ? 'ban' : 'bao nhieu')
    else if (token.marked && HOMOGRAPHS.some(([word]) => isWord(token, word))) words.push(HOMOGRAPHS.find(([word]) => isWord(token, word))![1])
    else if (['nghin', 'ngan', 'dong', 'hong'].includes(token.plain) && !afterNumber) words.push(token.plain)
    else words.push(Object.hasOwn(CHAT_WORDS, token.plain) ? CHAT_WORDS[token.plain] : token.plain)
  }
  return words.join(' ').replace(/[!?]+/g, ' ? ').replace(/\s+/g, ' ').replace(/(?: [?.])+$/, '').trim()
}

// ── Money ────────────────────────────────────────────────────────────────────

export interface MealMoney { min?: number; max?: number; hard: boolean; perPerson?: boolean }

const UNIT = String.raw`(?:trieu|tr|cu(?! (?:khoai|sa|cutoi|hanh|gung|rieng|cai|ca|sen|nang|mi|dau|den)\b)|tram(?: k)?|(?:lit|xi)(?! (?:ruou|bia|nuoc))|k|d)\b`
const COUNT_NOUN = String.raw`(?:nguoi|khach|dua|ban|be|tre|con|chau|nhoc|vo|mon|suat|phan|gio|h|mang|noi|mam|tuoi)\b`
const AMOUNT = String.raw`(?:(\d[\d.,]*) (${UNIT})(?: (ruoi)\b| (\d{1,3})(?: k)?(?![\d.,])(?! (?:${UNIT}|${COUNT_NOUN}|-)))?|(nua|)(?:^|(?<= )|(?<=nua) )(trieu)(?: (ruoi))?|(\d{1,3}(?:[.,]\d{3}){1,3}|\d{5,9})(?! ?${COUNT_NOUN}))`

function amountOf(digits: string, unit: string, half?: string, tail?: string): number {
  const multiplier = /^(?:trieu|tr|cu)$/.test(unit) ? 1_000_000 : /^(?:tram|lit|xi)/.test(unit) ? 100_000 : unit === 'k' ? 1_000 : 1
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(digits) && multiplier <= 1_000
  const value = Number(grouped ? digits.replace(/[.,]/g, '') : digits.replace(',', '.'))
  return Math.round((value + (half ? 0.5 : tail ? Number(tail) / 10 ** tail.length : 0)) * multiplier)
}
function readAmount(match: RegExpExecArray, at = 1): number {
  const [digits, unit, half, tail, halfMillion, million, millionHalf, plain] = match.slice(at, at + 8)
  if (digits) return amountOf(digits, unit, half, tail)
  if (million) return halfMillion ? 500_000 : millionHalf ? 1_500_000 : 1_000_000
  return Number(plain.replace(/[.,]/g, ''))
}
const RANGE = new RegExp(String.raw`(?:(?<![\d.,])(\d[\d.,]*)(?: ${UNIT}(?: \d{1,3}| ruoi)?)?) (?:-|den|toi) ${AMOUNT}`)
const SINGLE = new RegExp(AMOUNT, 'g')
const PER_PERSON_AFTER = /^ (?:(?:\/|cho|tren|tinh|\() )*(?:(?:moi|1|mot|tung|dau) )*(?:nguoi|khach|dau nguoi|suat)\b/
const PER_DISH_AFTER = /^ (?:(?:\/|cho|tren) )*(?:(?:moi|1|mot|tung) )*(?:mon|phan|dia|noi|con|kg|lang|chai|ly)\b/
const PER_PERSON_BEFORE = /\b(?:(?:moi|1|tung|dau) (?:nguoi|khach|suat)|binh quan|trung binh)(?: [a-z]+){0,4} $/
const SOFT = /\b(?:khoang|tam|co|chung|gan|loanh quanh|xap xi|quanh)(?: (?:khoang|tam|chung))? $/
const CEILING = /\b(?:duoi|toi da|(?:khong|dung) (?:qua|hon|vuot|vuot qua)|max|trong vong|ngan sach(?: con| la)?|budget(?: con| la)?|(?<!(?:tre|be|chau) )con|xuong|xuong con|bot con|giam con)(?: (?:khoang|tam))? $/
const FLOOR = /(?<!(?:khong|dung) )\b(?:tren|hon|it nhat|toi thieu) $/
const CEILING_AFTER = /^ (?:do |tro )(?:lai|xuong)\b/
const FLOOR_AFTER = /^ (?:do |tro )len\b/

/** Money for the whole mâm (or per person). Prices of one dish and fees are ignored. */
export function parseMealMoney(text: string): MealMoney | undefined {
  if (/\b(?:phi|ship|giao hang)\b/.test(text)) return undefined
  const range = RANGE.exec(text)
  if (range) {
    const max = readAmount(range, 2)
    const unit = new RegExp(String.raw`^${range[1].replace(/[.,]/g, '[.,]')} (${UNIT})(?: (ruoi)| (\d{1,3}))?`).exec(range[0])
    // "1-2tr" shares the unit; in "800-1tr" only thousands make sense.
    let min = unit ? amountOf(range[1], unit[1], unit[2], unit[3]) : amountOf(range[1], range[3] ?? 'd')
    if (!unit && min >= max) min = amountOf(range[1], 'k')
    const after = text.slice(range.index + range[0].length)
    if (max > 0 && !PER_DISH_AFTER.test(after)) return { ...(min > 0 && min < max && { min }), max, hard: true,
      ...((PER_PERSON_AFTER.test(after) || PER_PERSON_BEFORE.test(text.slice(0, range.index))) && { perPerson: true }) }
  }
  for (const match of text.matchAll(SINGLE)) {
    const value = readAmount(match as RegExpExecArray)
    const before = text.slice(0, match.index)
    const after = text.slice(match.index + match[0].length)
    if (!Number.isSafeInteger(value) || value < 10_000 || PER_DISH_AFTER.test(after) || /\bmoi (?:mon|phan|dia|noi) (?:[a-z]+ ){0,3}$/.test(before)) continue
    const perPerson = (PER_PERSON_AFTER.test(after) || PER_PERSON_BEFORE.test(before)) && { perPerson: true }
    if (FLOOR_AFTER.test(after) || FLOOR.test(before)) return { min: value, hard: false, ...perPerson }
    return { max: value, hard: CEILING_AFTER.test(after) || (CEILING.test(before) && !SOFT.test(before)) || CEILING.test(before.replace(SOFT, '')), ...perPerson }
  }
  return undefined
}

/** "500", "800 thôi", "2": only readable as money right after money was the topic. */
export function parseBareMoney(text: string): MealMoney | undefined {
  const match = /^(?:(?:da|thi|khoang|tam|co|chac|cu|con|bot con|giam con|xuong|len|toi da|duoi|chung) )*(\d[\d.,]*)(?: (?:thoi|a|nhe|nha|di|do|luon|la duoc|la ok|vay|ban|shop|em))*$/.exec(text)
  if (!match) return undefined
  const value = Number(/^\d{1,3}(?:[.,]\d{3})+$/.test(match[1]) ? match[1].replace(/[.,]/g, '') : match[1].replace(',', '.'))
  const vnd = value <= 20 ? value * 1_000_000 : value >= 10_000 ? value : value >= 50 ? value * 1_000 : 0
  return vnd > 0 ? { max: Math.round(vnd), hard: /\b(?:duoi|toi da|con|xuong)\b/.test(text) } : undefined
}

const ANY_PRICE = /\b(?:bao nhieu|gia nao|gia sao|may tien|gia bao nhieu)(?: (?:tien|gia))?(?: (?:cung|deu))(?: (?:duoc|ok|chiu|choi|on|chi))|\bkhong (?:gioi han|quan trong|tiec|ngai|lo|thanh van de|quan tam)(?: (?:ve|gi|den))*(?: (?:gia|tien|ngan sach|chi phi|kinh phi|budget|tien bac))?\b|\b(?:gia|tien|ngan sach|chi phi|budget|kinh phi|tien bac)(?: (?:ca|thi|la|minh))*(?: (?:khong|thoai mai|vo tu|sao cung))(?: (?:quan trong|thanh van de|gioi han|thanh|duoc|ok|phai lo))?$|\b(?:thoai mai|vo tu) (?:tien|ngan sach|chi phi|gia)\b|\bkhoi lo (?:gia|tien)\b/
export const isUnlimited = (text: string) => ANY_PRICE.test(text) && !/\bkhong (?:quan trong|lo|ngai) (?:so )?nguoi\b/.test(text)

const NO_PREFERENCE = /\btuy (?:ban|shop|quan|em|anh|chi|ad|y|nha hang|tiger|bep|minh|ben)\b|\b(?:sao|gi|nao|the nao|mon gi|mon nao)(?: (?:minh|toi|em))? cung (?:duoc|ok|an|on|chiu)\b|\b(?:khong|chua) (?:biet|ro|nghi|tinh|chac|co y tuong)\b(?! (?:an|chon|goi|len|dat|lam|nen)\b)|\bkhong co ngan sach\b/
const GO_AHEAD = /\b(?:ban|shop|em|ad|quan)(?: (?:cu|tu))? (?:chon|quyet|goi y|quyet dinh|len|xem)(?: (?:giup|ho|di|dum|gium|cho|luon|mam|minh|toi))+|\bcu (?:goi y|chon|len|tu van)\b|^(?:khong|chua|tuy|sao cung duoc|dai dai|goi y di|len di|ok|u|uh|um|duoc)(?: (?:nhe|nha|a|di|thoi|ban|co))*$/
/** Declines to name a budget, even unasked: "tùy bạn", "sao cũng được". */
export const hasNoPreference = (text: string) => NO_PREFERENCE.test(text)
/** Leaves it to us once we have asked: also "gợi ý đi", "không". */
export const leavesItToUs = (text: string) => hasNoPreference(text) || GO_AHEAD.test(text)

// ── Party ────────────────────────────────────────────────────────────────────

export interface MealParty {
  adults?: number
  children?: number
  /** Children are part of `adults` ("6 người có 2 bé"). */
  childrenIncluded?: boolean
  /** Change to a party that is already known ("thêm 2 người nữa"). */
  addAdults?: number
  addChildren?: number
}

const KIDS = String.raw`(?:be|tre(?: (?:em|con|nho))?|em be|em nho|chau(?: (?:nho|be))?|nhoc|dua (?:tre|nho|be|con)|con nho|con be|con(?! (?:ga|ca|tom|muc|cua|ech|vit|gi|nao|mon|lau|ban|cho|thitbo|heo|luon|khong|hau|oc|ruou|bia)\b))`
const PEOPLE = String.raw`(?:nguoi|khach|dua(?! (?:tre|nho|be|con))|ban(?! an)|mang|anh em|chi em|ae|thanh vien|(?<=2 )minh)`
const EACH = String.raw`(?<!(?:moi|tung|/|dau|tren) )`
const PARTY_AFTER_MONEY = /(?:k|tr|trieu|cu|ruoi|d) (?:cho )?1 (?:nguoi|khach)\b/

export function parseMealParty(text: string): MealParty | undefined {
  const plain = text.replace(PARTY_AFTER_MONEY, ' ').replace(/\b(?:moi|tung|\/) (?:1 )?(?:nguoi|khach)\b/g, ' ')
  const change = new RegExp(String.raw`\b(them|bot|giam|\+|tru)(?: (?:khoang|co|duoc|mat))? (\d{1,2}) (${KIDS}|${PEOPLE})\b`).exec(plain) ??
    new RegExp(String.raw`()\b(\d{1,2}) (${KIDS}|${PEOPLE}) nua\b`).exec(plain)
  if (change) {
    const amount = Number(change[2]) * (['bot', 'giam', 'tru'].includes(change[1]) ? -1 : 1)
    return new RegExp(`^${KIDS}$`).test(change[3]) ? { addChildren: amount } : { addAdults: amount }
  }
  const kidsMatch = new RegExp(String.raw`(?:\b(co|voi|gom|trong do|trong do co|va|cong|kem|\+|them) )?(?<!/ )\b(\d{1,2}) ${KIDS}\b`).exec(plain)
  const someKids = !kidsMatch && /\b(?:co|kem|dan theo|cho|voi|nha) (?:be|tre(?: (?:em|con|nho))?|em be|con nho|chau nho|tre nho|em nho|may (?:be|nhoc|dua nho))\b/.test(plain) &&
    !/\bkhong (?:co|dan|kem) (?:be|tre|em be|con nho)\b/.test(plain)
  const children = kidsMatch ? Number(kidsMatch[2]) : someKids ? 1 : undefined
  const grown = /\b(\d{1,2}) nguoi lon\b/.exec(plain)
  const couple = /(?:\b2 )?\bvo chong\b|\bcap doi\b/.test(plain)
  const people = new RegExp(String.raw`${EACH}(?<![\d.,])\b(\d{1,3}) ${PEOPLE}\b(?! lon)`).exec(plain)
  const group = /\b(?:nhom|nha|ca nha|gia dinh|doan|team|hoi|mam cho|mam|di|tiec|set cho|combo cho|set|combo|nha minh|nhom minh|nhom em)(?: (?:co|khoang|tam|di|em|minh))* (\d{1,2})(?= (?:di|an|nhau|thi|tam|khoang|duoi|,|\?|nha|nhe|a|gia|ngan|voi|co|khong)\b|$| ,)/.exec(plain)
  if (grown) return { adults: Number(grown[1]), children: children ?? 0 }
  if (couple && !people) return { adults: 2, children: children ?? 0 }
  const total = people ? Number(people[1]) : group ? Number(group[1]) : undefined
  if (total !== undefined && total >= 1) {
    const included = children !== undefined && children < total && (someKids || /^(?:co|voi|gom|trong do|trong do co)$/.test(kidsMatch?.[1] ?? ''))
    return { adults: total, ...(children !== undefined && { children, childrenIncluded: included }) }
  }
  return children !== undefined ? { children, childrenIncluded: true } : undefined
}

/** "4", "4 thôi": a head count right after it was asked for. */
export function parseBareParty(text: string): MealParty | undefined {
  const match = /^(?:(?:da|di|co|khoang|tam|chac) )*(\d{1,2})(?: (?:thoi|a|nhe|nha|em|ban))*$/.exec(text)
  return match && Number(match[1]) >= 1 ? { adults: Number(match[1]) } : undefined
}

// ── Wishes ───────────────────────────────────────────────────────────────────

const NOT = String.raw`\b(?:khong|dung|khoi|mien|het|kieng|bo|loai|chang)(?: (?:ai|co|can|lay|muon|thich|goi|them|uong|duoc|an|biet|kem|mon|ca|nhau|cho))*`
const ALCOHOL = String.raw`(?:ruou|bia|con|do uong(?: co con)?|nhau)`
const WITHOUT_ALCOHOL = new RegExp(String.raw`${NOT} ${ALCOHOL}\b|\bkhong (?:ai )?(?:biet )?(?:uong|nhau)(?: duoc)?(?= |$)(?! nuoc)`)
const WITH_ALCOHOL = /\b(?:nhau|lai rai|ruou|bia|lam vai (?:ly|chen|chai)|nhap moi|moi nhau)\b/
export const alcoholWish = (text: string): 'avoid' | 'want' | undefined =>
  WITHOUT_ALCOHOL.test(text) ? 'avoid' : WITH_ALCOHOL.test(text) ? 'want' : undefined
// "không lẩu hải sản" refuses one sort of lẩu, not lẩu as such.
const WITHOUT_HOTPOT = new RegExp(String.raw`${NOT} lau\b(?! (?:hai san|thai|thap cam|ca|cua|tom|muc|ga|thitbo|ech|luon)\b)`)
const WITHOUT_ONE_HOTPOT = new RegExp(String.raw`${NOT} lau\b`, 'g')
export const hotpotWish = (text: string): 'avoid' | 'want' | undefined =>
  WITHOUT_HOTPOT.test(text) ? 'avoid' : /\blau\b/.test(text.replace(WITHOUT_ONE_HOTPOT, ' ')) ? 'want' : undefined
export const isOnlyTheme = (text: string) => /\b(?:toan|chi|rieng|full|thuan|moi mon)\b/.test(text)

// ── Requests ─────────────────────────────────────────────────────────────────

const MEAL_WORD = /(?<!\b(?:nuoc|chien|sot|kho|xoc|xao|cham|rang) )\bmam\b(?! (?:tom|nem|ruoc|nhi|ca|cay|toi|me)\b)|\b(?:set|combo)(?= (?:an|mon|cho|nao|gi|gia dinh|nhom|\d|duoi|tam|khoang|khac|nay|do|di|re|ca)\b|$)|\b(?:thuc don|menu)(?: (?:an|mon))? (?:cho|tam|khoang|duoi) (?:nhom|ca|gia|nha|\d)|\b(?:goi y|tu van|len|chon|sap xep)(?: (?:giup|cho|minh|toi|em|1|mot|bua|cai))* (?:tiec|bua (?:an|tiec|toi|trua|com|nhau|lien hoan)|thuc don|menu|ban tiec|ban nhau)\b/
/** The guest speaks of a mâm, set or combo rather than of single dishes. */
export const namesMeal = (text: string) => MEAL_WORD.test(text) && !/\b(?:tiec cuoi|dam cuoi|to chuc|nhan (?:dat )?tiec|combo doi)\b/.test(text)

const EATING = /\b(?:an|nhau|goi y|tu van|goi mon|goi gi|nen goi|len mon|chon mon|lien hoan|lai rai|dai tiec|an uong)\b/
export const isEating = (text: string) => EATING.test(text)
export const asksWhatToEat = (text: string) =>
  /\b(?:an|nhau|goi|chon|len)(?: (?:duoc|mon|nhung|thi|do))* (?:gi|sao|the nao|nao)\b|\b(?:goi y|tu van)\b/.test(text)
export const isGroupWithoutSize = (text: string) => /\b(?:ca nha|nhom|gia dinh|ca team|hoi ban|dong nguoi|nha (?:minh|em|toi)(?= (?:muon|dinh|an|nhau|nen|di)\b)|anh em|may nguoi|co quan|cong ty)\b/.test(text)
export const asksPortion = (text: string) => /\b(?:du|vua)(?: (?:cho|an|\d+ nguoi|khong|suc|no))+\b|\bmay nguoi an\b|\bcho may nguoi\b|\ban (?:het|noi)\b(?! bao nhieu)/.test(text)
export const asksCost = (text: string) => /\b(?:bao nhieu|het may|may tien|gia)\b/.test(text)
/** "món nào", "lẩu gì", "có X không": a question about dishes, not about a set. */
export const asksWhich = (text: string) => /\b(?:nao|gi|khong)(?: (?:vay|a|ban|shop|the|nhi|ngon|re|nhat|\?))*$|\?$/.test(text) || /\b(?:co|con) .+ khong\b/.test(text)

// ── Edits of the mâm on screen ───────────────────────────────────────────────

export interface MealEdit {
  /** `set`: "lấy 2 phần gỏi" states how many of a dish there should be. */
  op: 'remove' | 'replace' | 'add' | 'set'
  /** The guest's own words for the dish, accents kept; empty for "một món". */
  what: string
  /** "đổi X sang Y" */
  into?: string
  /** "đổi lẩu khác": another one of the same sort. */
  another?: boolean
  count?: number
}

export interface MealEdits {
  refresh: boolean
  edits: MealEdit[]
  price?: 'lower' | 'higher'
}

const LEAD = ['dạ', 'vậy', 'thế', 'thì', 'thôi', 'à', 'ạ', 'ê', 'em', 'mình', 'tôi', 'cho', 'giúp', 'bạn', 'shop', 'ơi', 'muốn', 'có', 'thể', 'nhờ', 'hãy', 'ok',
  'ừ', 'uh', 'um', 'cũng', 'cứ', 'với', 'và', 'rồi', 'nhưng', 'mà', 'anh', 'chị', 'được', 'không', 'tui', 'làm', 'ơn', 'nữa', 'hoặc', 'nên', 'mâm', 'này', 'đó']
const TAIL = ['đi', 'nhé', 'nha', 'nhá', 'ạ', 'à', 'giúp', 'mình', 'với', 'nữa', 'luôn', 'cho', 'được', 'không', 'ko', 'k', 'bạn', 'shop', 'ra', 'khỏi', 'mâm', 'này', 'đó', 'kia',
  'trong', 'dùm', 'giùm', 'em', 'tôi', 'thôi', 'nè', 'hen', 'vào', 'đc', 'dc', 'hộ', 'thế', 'ngon', 'gì', 'nào']
const DISH_FILLER = new Set(['het', 'tat', 'mon', 'cac', 'may', 'cai', 'phan', 'dia', 'noi', 'suat', 'it', 'chut', 'vai', 'nhung', 'con', 'chai', 'loai'])
const GENERIC = /^(?:mon|cai|dia|phan)?$/

function readDish(tokens: Token[]): { what: string; another: boolean; count?: number } {
  let words = [...tokens]
  let another = false
  let count: number | undefined
  const trim = () => {
    // Typed without accents, a lone "luon" is lươn and "chien mam" is a dish.
    while (words.length && ((isWord(words.at(-1), ...TAIL) && !(words.at(-1)!.raw === 'luon' && words.length === 1) &&
      !(words.at(-1)!.raw === 'mam' && /^(?:chien|nuoc|xao)$/.test(words.at(-2)?.plain ?? ''))) || !/[\p{L}\d]/u.test(words.at(-1)!.raw))) words.pop()
  }
  trim()
  if (words.at(-1)?.plain === 'khac') { another = true; words = words.slice(0, -1); trim() }
  while (words.length) {
    const number = /^\d{1,2}$/.test(words[0].raw) ? Number(words[0].raw) : words.length > 1 && !isWord(words[0], 'ba') ? digitOf(words[0]) : undefined
    if (number !== undefined) count = number
    else if (!DISH_FILLER.has(words[0].plain)) break
    words = words.slice(1)
  }
  const what = words.map((word) => word.raw).join(' ')
  return { what: GENERIC.test(what) ? '' : what, another, ...(count !== undefined && { count }) }
}

const INTO = ['thành', 'sang', 'bằng', 'qua', 'lấy', 'làm']

const PORTIONS = ['phần', 'nồi', 'đĩa', 'dĩa', 'suất', 'chai', 'tô', 'chén', 'ly', 'bình', 'ống']

function readEdit(tokens: Token[]): MealEdit | null {
  let start = 0
  // "không lấy lẩu", "khỏi rượu": the negation is the verb.
  const isRemoval = (at: number) => isWord(tokens[at], 'bỏ', 'xoá', 'xóa', 'khỏi', 'đừng', 'loại', 'trừ', 'bớt') ||
    ((isWord(tokens[at], 'không', 'ko', 'k', 'hok', 'hông')) && isWord(tokens[at + 1], 'lấy', 'cần', 'uống', 'muốn', 'gọi', 'thích', 'rượu', 'lẩu', 'có'))
  const isVerb = (at: number) => isRemoval(at) || isWord(tokens[at], 'đổi', 'thay', 'thêm') || (isWord(tokens[at], 'bổ') && isWord(tokens[at + 1], 'sung'))
  while (start < tokens.length && !isVerb(start) && isWord(tokens[start], ...LEAD)) start++
  if (isWord(tokens[start], 'gọi', 'lấy') && isWord(tokens[start + 1], 'thêm')) start++
  if (!isVerb(start)) {
    let at = start
    while (isWord(tokens[at], 'lấy', 'gọi', 'đặt', 'cho', 'làm', 'để', 'mình', 'tăng', 'lên')) at++
    const amount = /^\d{1,2}$/.test(tokens[at]?.raw ?? '') ? Number(tokens[at].raw) : digitOf(tokens[at])
    if (amount && isWord(tokens[at + 1], ...PORTIONS)) {
      const { what } = readDish(tokens.slice(at + 2))
      if (what) return { op: 'set', what, count: amount }
    }
    // "lẩu khác đi": naming a sort of dish plus "khác" asks for a swap.
    const { what, another } = readDish(tokens.slice(start))
    return another && what && !isWord(tokens[start], 'còn', 'có') && what.split(' ').length <= 3 ? { op: 'replace', what, another } : null
  }
  let rest = tokens.slice(start + 1)
  if (isRemoval(start)) {
    while (rest.length && isWord(rest[0], 'lấy', 'cần', 'uống', 'muốn', 'gọi', 'thích', 'bớt', 'có', 'đi', 'ăn', 'thêm', 'được') && rest.length > 1) rest = rest.slice(1)
    const { what, count } = readDish(rest)
    if (!what && !isWord(tokens[start], 'bỏ', 'bớt')) return null
    return { op: 'remove', what, ...(count !== undefined && { count }) }
  }
  if (isWord(tokens[start], 'thêm') || isWord(tokens[start], 'bổ')) {
    if (isWord(tokens[start], 'bổ')) rest = rest.slice(1)
    const { what, count } = readDish(rest)
    return { op: 'add', what, ...(count !== undefined && { count }) }
  }
  const split = rest.findIndex((token, index) => index > 0 && isWord(token, ...INTO))
  if (split > 0) {
    const into = readDish(rest.slice(split + 1)).what
    return { op: 'replace', what: readDish(rest.slice(0, split)).what, ...(into && { into }) }
  }
  const { what, another } = readDish(rest)
  return { op: 'replace', what, another }
}

const REFRESH = /\b(?:mam|set|combo|thuc don|bo mon) (?:gi |nao )?khac\b|\bdoi (?:het|mam|lai|ca mam|(?:sang )?(?:mon|cai|goi y|set|combo|toan bo) khac|khac|toan bo|set|combo)\b|\b(?:goi y|len|lam|chon|tu van) lai\b|^(?:(?:cho|xem|goi y|co|minh|them|toi) )*(?:mon|cai|goi y|loai)? ?khac(?: (?:di|nhe|nha|xem|khong|duoc))*$|\bkhong (?:thich|ung|hop|ung y) (?:mam|set|may mon|cac mon|combo|cai nay|lam)\b|\b(?:mam|set) (?:nay|do) (?:khong (?:ung|thich|hop|ngon)|chan)/
const CHEAPER = /\bre (?:hon|re|bot)\b|\b(?:dat|mac) (?:qua|the|vay|nhi)\b|\bhoi (?:dat|mac|cao)\b|\b(?:bot|giam)(?: (?:bot|lai|xuong|it|chut))* (?:tien|gia|chi phi)\b|\btiet kiem hon\b|\bgiam gia xuong\b/
const PRICIER = /\b(?:xin|sang|day dan|hoanh trang|cao cap|dat tien) hon\b|\b(?:tang|them|nang)(?: (?:them|len))* (?:tien|ngan sach|budget)\b/

export function parseMealEdits(message: string): MealEdits {
  const text = mealText(message)
  const refresh = REFRESH.test(text)
  const price = CHEAPER.test(text) ? 'lower' as const : PRICIER.test(text) ? 'higher' as const : undefined
  const edits: MealEdit[] = []
  const tokens = tokenize(message)
  let segment: Token[] = []
  const flush = () => {
    const edit = segment.length ? readEdit(segment) : null
    const words = segment.map((token) => token.plain).join(' ')
    // Party, money and whole-mâm changes are read elsewhere.
    if (edit && (edit.what || edit.op !== 'replace') && !/\b(?:nguoi|ng|khach|tien|ngan sach|be|mam khac|gia)\b|\d ?(?:k|tr|trieu|cu)\b/.test(words) &&
      !(refresh && (edit.op === 'replace' && !edit.into && /^(?:hết|het|lại|lai|toàn bộ|toan bo|set|combo|gợi ý|goi y)$/.test(edit.what)))) edits.push(edit)
    segment = []
  }
  for (const [index, token] of tokens.entries()) {
    const startsVerb = isWord(tokens[index + 1], 'bỏ', 'đổi', 'thay', 'thêm', 'bớt', 'xóa')
    if (/^[,;.!?]$/.test(token.raw) || (isWord(token, 'và', 'rồi', 'với') && startsVerb)) flush()
    else {
      if (segment.length > 1 && isWord(token, 'thêm', 'đổi', 'thay') && !isWord(tokens[index - 1], 'gọi', 'lấy', 'cho')) flush()
      segment.push(token)
    }
  }
  flush()
  return { refresh, edits, ...(price && { price }) }
}
