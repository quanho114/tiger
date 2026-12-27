/**
 * How customers name food in Vietnamese: accent-aware word matching, foods they
 * will not eat, vegetarian and specialty questions, and "what else" follow-ups.
 * Pure and deterministic. No session, catalog or model access.
 */

import { normalizeIntent } from './normalizer.ts'
import { refusedInClauses } from './refusal-clauses.ts'

export interface FoodWord { raw: string; plain: string; canon: string; marked: boolean }
export interface FoodText { words: FoodWord[]; marked: boolean }

/** The assistant has no allergy support; this only spots the topic so guests are sent to staff. "không dị ứng gì" does not count. */
export const mentionsAllergy = (message: string) => /\b(?:di ung|allerg(?:y|ies|ic))\b/.test(
  normalizeIntent(message).replace(/\b(?:khong|ko|k|chua|het|not)(?: (?:ai|he|co|bi|con))* (?:di ung|allergic)\b/g, ' '))

/** Accent identity that ignores tone placement (hòa/hoà) and the common hỏi/ngã swap (lẩu/lẫu). */
function canonical(word: string): string {
  const letters = word.normalize('NFD')
  const tone = (/[\u0300\u0301\u0303\u0309\u0323]/.exec(letters)?.[0] ?? '').replace('\u0303', '\u0309')
  return letters.replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '').replace(/^my$/, 'mi') + tone
}

export function foodText(text: string | null | undefined): FoodText {
  const words = ((text ?? '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((raw) => {
    const plain = normalizeIntent(raw)
    return { raw, plain, canon: canonical(raw), marked: plain !== raw }
  })
  return { words, marked: words.some((word) => word.marked) }
}

/** Position of a whole-word phrase, or -1. `exact` still tolerates catalog text stored without accents. */
export function phraseIndex(text: FoodText, phrase: FoodText, exact = phrase.marked): number {
  const size = phrase.words.length
  if (!size) return -1
  const strict = exact && text.marked
  for (let start = 0; start + size <= text.words.length; start++) {
    if (phrase.words.every((word, offset) => strict
      ? text.words[start + offset].canon === word.canon
      : text.words[start + offset].plain === word.plain)) return start
  }
  return -1
}

const forms = (...items: string[]) => items.map((item) => foodText(item))

/** A customer phrase names this food when every accent they did type agrees with it. */
function namesFood(words: FoodWord[], start: number, food: FoodText): boolean {
  return start + food.words.length <= words.length &&
    food.words.every((word, offset) => {
      const typed = words[start + offset]
      return typed.marked ? typed.canon === word.canon : typed.plain === word.plain
    })
}

export function mentionsFood(text: FoodText, food: FoodText): boolean {
  return text.words.some((_, start) => namesFood(text.words, start, food))
}

// ── Foods a customer will not eat ────────────────────────────────────────────

const SEAFOOD = ['hải sản', 'tôm', 'mực', 'cá', 'ốc', 'hàu', 'sò', 'cua', 'ghẹ', 'nghêu', 'ngao', 'hến', 'tép', 'bạch tuộc', 'sứa', 'bào ngư']
const PORK = ['heo', 'lợn', 'sườn', 'giò heo', 'dồi trường', 'dồi sụn', 'ba chỉ', 'ba rọi']
const FAMILIES = [
  { names: forms('hải sản', 'đồ biển', 'seafood'), members: forms(...SEAFOOD), categories: forms('hải sản', 'cá') },
  { names: forms('heo', 'lợn'), members: forms(...PORK), categories: [] },
  { names: forms('thịt'), members: forms(...PORK, 'bò', 'gà', 'vịt', 'dê', 'le le'), categories: forms('gà') },
  // Mixed seafood dishes on this menu are shrimp and squid.
  { names: forms('tôm'), members: forms('tôm', 'hải sản'), categories: [] },
  { names: forms('mực'), members: forms('mực', 'hải sản'), categories: [] },
  { names: forms('nghêu', 'ngao'), members: forms('nghêu', 'ngao'), categories: [] },
]
// Order matters for unaccented input: "bo" is beef, "ca" is fish.
const KNOWN_FOODS = forms('hải sản', 'đồ biển', 'seafood', 'bạch tuộc', 'bào ngư', 'giò heo', 'dồi trường', 'dồi sụn', 'ba chỉ', 'ba rọi',
  'le le', 'đậu hũ', 'đậu phộng', 'đậu bắp', 'cà đắng', 'cà chua', 'hành lá', 'hành tây', 'rau muống', 'rau má', 'phô mai', 'nội tạng',
  'mắm tôm', 'nước mắm', 'thịt', 'bò', 'gà', 'heo', 'lợn', 'vịt', 'dê', 'tôm', 'mực', 'cá', 'ốc', 'hàu', 'sò', 'cua', 'ghẹ', 'nghêu',
  'ngao', 'hến', 'tép', 'lươn', 'ếch', 'sườn', 'lẩu', 'gỏi', 'cơm', 'mì', 'miến', 'cháo', 'bún', 'phở', 'rau', 'khoai', 'trứng', 'nấm',
  'măng', 'rượu', 'bia', 'hành', 'tỏi', 'ớt', 'gừng', 'sả', 'riềng', 'bơ', 'sữa', 'lòng')
const AMBIGUOUS_UNACCENTED = new Set(['goi', 'de', 'toi', 'sa', 'long', 'chao', 'so', 'thit'])
const MEAT_NAMES = new Set(['bo', 'ga', 'heo', 'lon', 'vit', 'de', 'ech', 'luon', 'le'])

const wordSet = (items: string) => {
  const words = foodText(items).words
  return { canon: new Set(words.map((word) => word.canon)), plain: new Set(words.map((word) => word.plain)) }
}
type WordSet = ReturnType<typeof wordSet>
const inSet = (set: WordSet, word: FoodWord | undefined) =>
  Boolean(word) && (word!.marked ? set.canon.has(word!.canon) : set.plain.has(word!.plain))

const NEGATIONS = wordSet('không ko k hông hổng hong hok hem khg kg chẳng')
const AFTER_NEGATION = wordSet('còn thể có muốn được thích hề quen hợp dám nên')
const DISLIKE_VERBS = wordSet('thích ưa khoái hợp')
const AVOID_VERBS = wordSet('ghét kiêng')
const FILLERS = wordSet('món đồ các loại những mấy được đc nổi quen ăn')
const CONNECTORS = wordSet('và hay hoặc với lẫn cùng')
const QUALIFIERS = wordSet('tươi sống biển sông đồng ta tơ')
const COOKING = wordSet('luộc nướng hấp chiên xào kho rán quay hầm nấu khô mặn tái lăng trứng chạch bớp lóc nhúng')
// Left out while cooking ("ếch chiên không hành"); not a reason to hide every dish that has some.
const SEASONINGS = wordSet('hành tỏi ớt gừng sả riềng')
// "bỏ lẩu", "bỏ rượu" change the dishes on the table, not what the guest eats.
const TABLE_ROLES = wordSet('lẩu rượu bia cơm mì miến rau gỏi')
// "lẩu hải sản" and "cơm gà" are one dish; "lươn ếch" is two foods.
const DISH_HEADS = wordSet('lẩu gỏi cơm mì miến cháo bún phở')
const PLAIN_MEATS = wordSet('hải bò gà heo lợn vịt dê tôm mực cá ốc hàu sò cua ghẹ nghêu ngao hến tép lươn ếch')
const PARTICLES = wordSet('nha nhé ạ nhe nhá nè đâu nữa được luôn rồi hết gì nào cả thôi lắm')
const STOPS = wordSet(`${'gợi ý tư vấn cho thì nên vì chỉ mà nhưng gì nào còn lấy làm được nữa đâu nha nhé ạ nhe nhá nè rồi lắm quá nhiều'}
  có không tôi mình em anh chị xin tìm muốn để bạn quán shop ơi nhỉ luôn hết ở tại khi lúc uống xem giúp thêm đổi đi này kia đó cả thôi hoàn toàn
  sáng trưa chiều tối đêm khuya kịp no mặn chay vặt hôm nay ngon là nhà nhóm người khách đặt ai sao giờ`)

const at = (words: FoodWord[], index: number, ...plain: string[]) => index >= 0 && index < words.length && plain.includes(words[index].plain)

export interface FoodExclusions {
  /** Stated for the customer or their party; belongs in the session. */
  dislikes: string[]
  /** "ngoài lẩu còn gì": left out of this answer only. */
  except: string[]
  /** "ăn được hải sản rồi": takes an earlier dislike back. */
  allowed: string[]
  /** The message without the foods above, so they never become the requested dish. */
  rest: string
}

export function parseFoodExclusions(message: string): FoodExclusions {
  // Punctuation is kept as its own token: it ends or continues a list of foods.
  const tokens = message.normalize('NFC').match(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]/gu) ?? []
  const words = tokens.map((raw): FoodWord => foodText(raw).words[0] ?? { raw, plain: raw, canon: raw, marked: false })
  const isPunctuation = (index: number) => index >= words.length || !/[\p{L}\p{N}]/u.test(words[index].raw)
  const result: FoodExclusions = { dislikes: [], except: [], allowed: [], rest: message }
  const removed = new Set<number>()
  const isQuestion = /\?\s*$/.test(message) || inSet(NEGATIONS, words.filter((_, index) => !isPunctuation(index)).at(-1)) ||
    /(?:^|\s)(?:à|hả|hở)\s*[?.!]*$/iu.test(message)

  const knownAt = (index: number) => KNOWN_FOODS.find((food) => namesFood(words, index, food) &&
    !(food.words.length === 1 && !words[index].marked && food.marked && AMBIGUOUS_UNACCENTED.has(words[index].plain)))

  /** Reads "hải sản, bò và gà luộc" from `start`; returns the foods and the end of the list. */
  const readFoods = (start: number, allowUnknown: boolean) => {
    const foods: string[] = []
    let index = start
    let end = start
    for (;;) {
      while (index < words.length && inSet(FILLERS, words[index]) && !knownAt(index)) index++
      if (at(words, index, 'thit') && at(words, index + 1, ...MEAT_NAMES)) index++
      const known = knownAt(index)
      const dish = inSet(DISH_HEADS, words[index])
      if (known) {
        const name = [known.words.map((word) => word.raw).join(' ')]
        index += known.words.length
        while (inSet(QUALIFIERS, words[index]) || inSet(COOKING, words[index])) {
          if (!inSet(QUALIFIERS, words[index])) name.push(words[index].raw.toLowerCase())
          index++
        }
        const next = knownAt(index)
        if (dish && next && inSet(PLAIN_MEATS, words[index])) {
          name.push(next.words.map((word) => word.raw).join(' '))
          index += next.words.length
        } else if (next && inSet(PLAIN_MEATS, known.words[0]) && inSet(PLAIN_MEATS, words[index])) {
          foods.push(name.join(' '))
          end = index
          allowUnknown = false
          continue
        }
        foods.push(name.join(' '))
        if (known.words[0].plain === 'thit' && knownAt(index)) { end = index; continue }
      } else if (allowUnknown && !foods.length) {
        const from = index
        while (!isPunctuation(index) && !inSet(STOPS, words[index]) && !inSet(CONNECTORS, words[index])) index++
        // Longer runs are ordinary prose, not the name of a food.
        if (index === from || index - from > 3) break
        foods.push(words.slice(from, index).map((word) => word.raw.toLowerCase()).join(' '))
      } else break
      end = index
      if (inSet(CONNECTORS, words[index])) { index++; allowUnknown = false; continue }
      if (at(words, index, ',', '/')) {
        const next = knownAt(index + 1)
        const after = index + 1 + (next?.words.length ?? 0)
        if (next && (isPunctuation(after) || inSet(CONNECTORS, words[after]) || inSet(PARTICLES, words[after]))) { index++; continue }
      }
      break
    }
    return { foods, end }
  }
  const take = (list: string[], from: number, start: number, allowUnknown: boolean) => {
    const { foods, end } = readFoods(start, allowUnknown)
    if (!foods.length) return from
    for (const food of foods) {
      const label = food.charAt(0).toUpperCase() + food.slice(1)
      if (!list.includes(label)) list.push(label)
    }
    for (let index = from; index < end; index++) removed.add(index)
    return end - 1
  }

  for (let index = 0; index < words.length; index++) {
    const word = words[index]
    const previous = words[index - 1]
    const negatedBefore = inSet(NEGATIONS, previous) || at(words, index - 1, 'het') ||
      (at(words, index - 1, 'con') && inSet(NEGATIONS, words[index - 2]))

    if (inSet(NEGATIONS, word) && !/^\d+$/.test(previous?.raw ?? '')) {
      // Only here may the food be one we do not know: "không ăn được rau mồng tơi".
      let verb = index + 1
      while (inSet(AFTER_NEGATION, words[verb]) && !at(words, verb, 'thich', 'hop')) verb++
      if (inSet(DISLIKE_VERBS, words[verb]) || at(words, verb, 'an')) index = take(result.dislikes, index, verb + 1, true)
    } else if (inSet(AVOID_VERBS, word)) {
      index = take(negatedBefore ? result.allowed : result.dislikes, index, index + 1, true)
    } else if (word.canon === canonical('trừ') || (word.plain === 'ngoai' && !at(words, index + 1, 'tru') && !(at(words, index - 1, 'gi') && at(words, index - 2, 'co') && inSet(NEGATIONS, words[index - 3])))) {
      index = take(result.except, index, index + 1, false)
    } else if (word.plain === 'an' && !isQuestion && !negatedBefore && !words.slice(Math.max(0, index - 4), index).some(({ raw }) => /^ch[ưu]a$/i.test(raw))) {
      if (at(words, index + 1, 'duoc', 'dc', 'lai') && !at(words, index + 2, 'tru', 'ngoai')) index = take(result.allowed, index, index + 2, true)
      else {
        const { foods, end } = readFoods(index + 1, false)
        if (foods.length && at(words, end, 'duoc') && (isPunctuation(end + 1) || at(words, end + 1, 'roi', 'ma', 'nha', 'nhe', 'lai', 'a', 'binh')))
          index = take(result.allowed, index, index + 1, false)
      }
    }
  }
  // Every other refusal: a food in the same clause as a refusing word.
  const refusable = (index: number) => {
    const size = knownAt(index)?.words.length ?? 0
    if (inSet(SEASONINGS, words[index])) return 0
    // "không lẩu cá" refuses one sort of lẩu, "không lẩu" is about the table.
    if (inSet(TABLE_ROLES, words[index])) return size && inSet(DISH_HEADS, words[index]) && inSet(PLAIN_MEATS, words[index + size]) ? size + 1 : 0
    return size
  }
  for (const { from, end, foods } of refusedInClauses(words, refusable, removed)) {
    for (const food of foods) take(result.dislikes, food, food, false)
    for (let index = from; index < end; index++) removed.add(index)
  }
  if (removed.size) result.rest = tokens.map((token, index) => removed.has(index) ? '' : token).filter(Boolean).join(' ')
  return result
}

/** "ăn được hải sản" also takes back "Hải sản tươi" and, for a family, its members. */
export function withoutAllowedFoods(dislikes: string[], allowed: string[]): string[] {
  if (!allowed.length) return dislikes
  return dislikes.filter((dislike) => {
    const text = foodText(dislike)
    return !allowed.some((entry) => {
      const food = foodText(entry)
      return namesFood(text.words, 0, food) || namesFood(food.words, 0, text) && food.words.length === text.words.length ||
        FAMILIES.some(({ names, members }) => names.some((name) => name.words.length === food.words.length && namesFood(food.words, 0, name)) &&
          members.some((member) => member.words.length === text.words.length && namesFood(text.words, 0, member)))
    })
  })
}

export interface DishText { name: FoodText; category: FoodText; tags: FoodText; description: FoodText }
export interface DishLike { name: string; category_name?: string | null; tags?: string[] | null; description?: string | null }
const dishCache = new WeakMap<object, DishText>()
export function dishText(item: DishLike): DishText {
  let text = dishCache.get(item)
  if (!text) {
    text = { name: foodText(item.name), category: foodText(item.category_name), tags: foodText((item.tags ?? []).join(' ')), description: foodText(item.description) }
    dishCache.set(item, text)
  }
  return text
}

export const isWholeText = (text: FoodText, phrase: FoodText) => text.words.length === phrase.words.length && phraseIndex(text, phrase) === 0

/** Words that only look like the food: garlic cloves, hen eggs, "không cay". */
function isFalseFriend(text: FoodText, start: number, food: FoodText): boolean {
  const before = text.words[start - 1]?.canon
  const after = text.words[start + food.words.length]?.canon
  const name = food.words.map((word) => word.raw).join(' ')
  return before === canonical('không') || (name === 'gà' && before === canonical('trứng')) ||
    (name === 'tép' && (after === canonical('tỏi') || after === canonical('sả'))) || (name === 'mực' && before === canonical('đúng'))
}

function containsFood(text: FoodText, food: FoodText, exact: boolean): boolean {
  let offset = 0
  for (;;) {
    const found = phraseIndex({ ...text, words: text.words.slice(offset) }, food, exact)
    if (found < 0) return false
    if (!isFalseFriend(text, offset + found, food)) return true
    offset += found + 1
  }
}

/** Builds a test for dishes the customer does not want. */
export function dislikeMatcher(dislikes: string[]): (item: DishLike) => boolean {
  const rules = dislikes.map((dislike) => {
    let term = foodText(dislike)
    const familyOf = () => FAMILIES.find(({ names }) => names.some((name) => namesFood(term.words, 0, name) &&
      (name.words.length === term.words.length || name.words.length > 1)))
    while (term.words.length > 1 && inSet(FILLERS, term.words[0]) && !familyOf()) term = { ...term, words: term.words.slice(1) }
    const family = familyOf()
    if (family) return { foods: family.members, categories: family.categories, exact: true }
    const known = term.marked ? undefined : KNOWN_FOODS.find((food) => food.words.length === term.words.length && namesFood(term.words, 0, food))
    const food = known ?? term
    // "cua" has no accents of its own but must still not match "của".
    const exact = food.marked || Boolean(known)
    return { foods: food.words.length ? [food] : [], categories: food.words.length ? [food] : [], exact }
  })
  return (item) => {
    const text = dishText(item)
    return rules.some(({ foods, categories, exact }) =>
      foods.some((food) => containsFood(text.name, food, exact) || containsFood(text.tags, food, exact) || (exact && containsFood(text.description, food, true))) ||
      categories.some((category) => isWholeText(text.category, category)))
  }
}

// ── Vegetarian ───────────────────────────────────────────────────────────────

export const VEGETARIAN_PREFERENCE = 'Ăn chay'
const VEGETARIAN_CONTEXT = ['mon', 'an', 'do', 'com', 'lau', 'bun', 'mi', 'mien', 'pho', 'goi', 'don', 'menu', 'co', 'quan', 'gi', 'nao', 'thuan']

/** "món chay", never "cháy tỏi" or "bán chạy". */
export function isVegetarianRequest(message: string): boolean {
  const { words, marked } = foodText(message)
  return words.some((word, index) => {
    if (word.raw === 'vegetarian' || word.raw === 'vegan') return true
    if (word.raw !== 'chay' || at(words, index - 1, 'ban')) return false
    if (inSet(NEGATIONS, words[index - 1]) || (at(words, index - 1, 'an') && [2, 3].some((back) => inSet(NEGATIONS, words[index - back])))) return false
    if (marked || words.length === 1) return true
    return at(words, index - 1, ...VEGETARIAN_CONTEXT) && !at(words, index + 1, 'toi', 'rieng', 'hang')
  })
}

/** true: the guest says they eat vegetarian; false: they take it back. */
export function vegetarianStatement(message: string): boolean | undefined {
  const text = normalizeIntent(message)
  if (/\b(?:khong|het|thoi) (?:con )?an chay\b(?! duoc)|\ban man (?:duoc|binh thuong|lai|nha|nhe)\b/.test(text)) return false
  return /^(?:(?:toi|minh|em|anh|chi|to|ca nha|nha minh|nhom minh) )?(?:(?:hom nay|bua nay|toi nay|dang|la nguoi|thi|chi) )*an chay\b(?! (?:duoc )?(?:khong|k|ko)\b)/.test(text) &&
    isVegetarianRequest(message) ? true : undefined
}

const VEGETARIAN = foodText('chay')
/** Only what the menu itself says: accents must match exactly. */
export function isVegetarianDish(item: DishLike): boolean {
  const text = dishText(item)
  return [text.name, text.category, text.tags, text.description].some((field) =>
    field.words.some((word, index) => word.canon === VEGETARIAN.words[0].canon && !inSet(NEGATIONS, field.words[index - 1])))
}

// ── Specialties ──────────────────────────────────────────────────────────────

const SPECIALTY = foodText('đặc sản')
export const isSpecialtyQuestion = (message: string) => mentionsFood(foodText(message), SPECIALTY)
export const isSpecialtyDish = (item: DishLike) => phraseIndex(dishText(item).tags, SPECIALTY) >= 0

// ── Follow-ups ───────────────────────────────────────────────────────────────

/** "còn món nào nữa không", "món khác đi": dishes beyond the ones already shown. */
export function asksForOtherDishes(message: string): boolean {
  const text = normalizeIntent(message).replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (/\b(?:ban|phong|gio|ngay|cho ngoi|chi nhanh|khuyen mai|voucher|dia chi) (?:nao |gi )?(?:khac|nua)\b/.test(text)) return false
  return /(?:^|(?<!khong )(?<!het )\b)con (?:co )?(?:nhung |cac )?(?:mon|gi|loai|cai|thu)\b.{0,25}\b(?:khac|nua)\b/.test(text) ||
    /\bcon (?:lau|ga|bo|ca|tom|muc|goi|com|mi|mien|rau|oc|cua|ech|luon|suon|hai san|dac san|do uong)\b.{0,20}\b(?:khac|nua)\b/.test(text) ||
    /\b(?:mon|loai|cai) (?:(?:gi|nao) )?khac\b(?! (?:nhau|gi|biet|the nao|cho nao))/.test(text) ||
    /\b(?:co|goi y|cho xem|xem) (?:them )?(?:gi )?khac\b(?! (?:nhau|gi|biet))/.test(text) ||
    /\bmon nua\b/.test(text) ||
    /^(?:nua di|khac di|xem them(?: mon)?|goi y them(?: mon)?|con nua (?:khong|k|ko)|con gi (?:khong|k|ko))(?: (?:di|nha|nhe|a))?$/.test(text)
}

// ── Greeting ─────────────────────────────────────────────────────────────────

const ADDRESSEES = wordSet('bạn shop ad admin tiger em anh chị bác cô chú mọi người bot quán ơi nhé nha ạ buổi sáng trưa chiều')

/** Removes a leading greeting so "chào shop" is never read as "cháo". */
export function stripGreeting(message: string): string {
  const parts = message.normalize('NFC').match(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]/gu) ?? []
  const words = parts.map((raw): FoodWord => foodText(raw).words[0] ?? { raw, plain: '', canon: raw, marked: false })
  let index = 0
  while (at(words, index, 'da', 'xin', 'e', 'nay')) index++
  const greets = at(words, index, 'hi', 'hello', 'hey', 'alo') || (at(words, index, 'chao') && (words[index].canon === canonical('chào') ||
    (!words[index].marked && (index > 0 || words[index + 1] === undefined || words[index + 1].plain === '' || inSet(ADDRESSEES, words[index + 1]) || at(words, index + 1, 'nha', 'ca')))))
  if (!greets) return message
  index++
  while (inSet(ADDRESSEES, words[index]) || (at(words, index, 'nha') && at(words, index + 1, 'hang')) || (at(words, index, 'ca') && at(words, index + 1, 'nha'))) {
    index += at(words, index, 'nha', 'ca') && at(words, index + 1, 'hang', 'nha') ? 2 : 1
  }
  return parts.slice(index).join(' ')
}
