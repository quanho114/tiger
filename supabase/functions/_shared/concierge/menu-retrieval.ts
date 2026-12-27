/** Menu search over the authoritative catalog: hard filters first, ranking second. Prices are never computed here. */

import type pg from 'pg'
import type { z } from 'zod'
import {
  CONCIERGE_MAX_LISTED_DISHES,
  type ConciergeV2MenuCandidate,
  ConciergeV2MenuRetrievalQuerySchema,
  type ConciergeV2MenuRetrievalResult,
  ConciergeV2MenuRetrievalResultSchema,
} from '../contracts/concierge-v2.ts'
import { SERVING_PROFILES } from './knowledge.ts'
import type { KnowledgeSnapshot } from './knowledge.ts'
import { sanitizeCatalogText } from './catalog-text.ts'
import { normalizeIntent } from './understanding/normalizer.ts'
import {
  type DishText, type FoodText, type FoodWord,
  dislikeMatcher, dishText, foodText, isSpecialtyDish, isSpecialtyQuestion, isVegetarianDish, isVegetarianRequest,
  isWholeText, mentionsFood, parseFoodExclusions, phraseIndex, stripGreeting,
} from './understanding/food-language.ts'

const MENU_QUERY_STOPWORDS = new Set([
  'quan', 'nha', 'hang', 'tiger', 'ben', 'minh', 'shop', 'co', 'khong', 'k', 'ko',
  'gi', 'the', 'nao', 'cac', 'nhung', 'loai', 'cho', 'toi', 'em', 'anh', 'chi', 'ban',
  'o', 'tai', 'mon', 'an', 'goi', 'y', 'tu', 'van', 'xem', 'thu', 'them', 'ngon', 'nhat',
  'hay', 'phu', 'hop', 'nhe', 'nha', 'ne', 'a', 'voi', 'va', 'hoac', 'duoc', 'muon',
  'can', 'tim', 'kiem', 've', 'nay', 'kia', 'do', 'di', 'nua', 'de', 'la', 'cua', 'trong',
  'thuc', 'don', 'menu', 'duoi', 'tren', 'khoang', 'tam', 'gia', 're', 'tiet', 'binh',
  'dan', 'bao', 'nhieu', 'tien', 'nguoi', 'khach', 'mam', 'bua', 'combo', 'set', 'tiec',
  'phan', 'suat', 'be', 'tre', 'con', 'dinh', 'nhom', 'da', 'it', 'nhieu', 'cay', 'chay',
  'ngan', 'sach', 'budget', 'vua', 'tui', 'dat', 'qua', 'moi', 'nhe', 'nhat', 'giup',
  // Conversation around a request, never a dish.
  'oi', 'alo', 'hello', 'hi', 'hey', 'xin', 'ad', 'admin', 'thi', 'vay', 'nhi', 'nen', 'sao', 'khac', 'day', 'kieu',
  'hom', 'doi', 'bung', 'troi', 'lanh', 'nong', 'nhau', 'ngoai', 'ra', 'roi', 'luon', 'thoi', 'dang', 'biet', 'hoi',
])
// Typed with accents, these are dish words even though their plain form is a stopword.
const ACCENTED_DISH_WORDS = new Set(foodText('tỏi cháy tái lá mắm mẻ dồi gỏi dê đắng bê').words
  .map((word) => word.canon))
const isStopword = (word: FoodWord) => MENU_QUERY_STOPWORDS.has(word.plain) && !(word.marked && ACCENTED_DISH_WORDS.has(word.canon))

const COOKING_MODIFIER_WORDS = new Set([
  'nuong', 'chien', 'xao', 'hap', 'luoc', 'kho', 'sot', 'rang', 'chay', 'cay',
  'chua', 'ngot', 'man', 'dam', 'muoi', 'ot', 'toi', 'sa', 'rieng', 'mat', 'ong',
  'me', 'tieu', 'gung', 'thai', 'tay', 'bac',
])

const MULTIWORD_PRIMARY_SUBJECTS = [
  'hải sản', 'cơm lam', 'ba rọi', 'ba chỉ', 'giò heo', 'chân gà', 'cánh gà',
  'rau rừng', 'rau muống', 'rau má', 'đậu hũ', 'khoai tây', 'đậu bắp', 'bò tơ',
  'heo rừng', 'ba kích', 'chuối hột', 'minh mạng', 'cá tầm', 'cá lăng', 'cá chép',
  'cá lóc', 'cá diêu hồng', 'cá bống', 'cá kèo', 'cá rô', 'cà đắng', 'le le', 'bạch tuộc',
].map((phrase) => foodText(phrase))
const plainPhrase = (text: FoodText) => text.words.map((word) => word.plain).join(' ')

const SINGLE_SUBJECT_RULES: ReadonlyArray<{
  canonical: string
  accented: readonly string[]
  allowUnaccented?: boolean
  unaccentedDisallowAfter?: readonly string[]
  unaccentedDisallowBefore?: readonly string[]
}> = [
  { canonical: 'suon', accented: ['sườn'], allowUnaccented: true },
  { canonical: 'ga', accented: ['gà'], allowUnaccented: true },
  { canonical: 'bo', accented: ['bò'], allowUnaccented: true, unaccentedDisallowAfter: ['qua', 'di', 'mon', 'vao', 'ra', 'bot'] },
  { canonical: 'heo', accented: ['heo'], allowUnaccented: true },
  { canonical: 'lon', accented: ['lợn'], allowUnaccented: false },
  { canonical: 'ca', accented: ['cá'], allowUnaccented: true, unaccentedDisallowAfter: ['nha', 'mam', 'hai', 'ba', 'bon', 'nhom', 'ngay', 'dang', 'phe', 'chua', 'rot', 'ri'] },
  { canonical: 'tom', accented: ['tôm'], allowUnaccented: true },
  { canonical: 'muc', accented: ['mực'], allowUnaccented: true },
  { canonical: 'cua', accented: ['cua'], allowUnaccented: false },
  { canonical: 'ghe', accented: ['ghẹ'], allowUnaccented: true },
  { canonical: 'hau', accented: ['hàu'], allowUnaccented: true },
  { canonical: 'ech', accented: ['ếch'], allowUnaccented: true },
  { canonical: 'luon', accented: ['lươn'], allowUnaccented: false },
  { canonical: 'vit', accented: ['vịt'], allowUnaccented: true },
  { canonical: 'ngan', accented: ['ngan'], allowUnaccented: false },
  { canonical: 'lau', accented: ['lẩu'], allowUnaccented: true, unaccentedDisallowBefore: ['bao'] },
  { canonical: 'goi', accented: ['gỏi'], allowUnaccented: true, unaccentedDisallowAfter: ['y', 'mon', 'them', 'dien', 'lai', 'cho', 'ban'] },
  { canonical: 'rau', accented: ['rau'], allowUnaccented: true },
  { canonical: 'com', accented: ['cơm'], allowUnaccented: true },
  { canonical: 'mi', accented: ['mì', 'mỳ'], allowUnaccented: true },
  { canonical: 'mien', accented: ['miến'], allowUnaccented: true },
  { canonical: 'chao', accented: ['cháo'], allowUnaccented: false },
  { canonical: 'ruou', accented: ['rượu'], allowUnaccented: true },
  { canonical: 'bia', accented: ['bia'], allowUnaccented: true },
  { canonical: 'tra', accented: ['trà'], allowUnaccented: false },
  { canonical: 'bun', accented: ['bún'], allowUnaccented: false },
  { canonical: 'pho', accented: ['phở'], allowUnaccented: false },
  { canonical: 'oc', accented: ['ốc'], allowUnaccented: false },
  { canonical: 'so', accented: ['sò'], allowUnaccented: false },
  { canonical: 'mang', accented: ['măng'], allowUnaccented: false },
  { canonical: 'nam', accented: ['nấm'], allowUnaccented: false },
  { canonical: 'trung', accented: ['trứng'], allowUnaccented: false },
  { canonical: 'khoai', accented: ['khoai'], allowUnaccented: true },
  { canonical: 'dau', accented: ['đậu'], allowUnaccented: false },
  { canonical: 'bap', accented: ['bắp'], allowUnaccented: false },
  { canonical: 'de', accented: ['dê'], allowUnaccented: false },
  { canonical: 'ngheu', accented: ['nghêu'], allowUnaccented: true },
  { canonical: 'tep', accented: ['tép'], allowUnaccented: true },
  { canonical: 'doi', accented: ['dồi'], allowUnaccented: false },
]

// "không dị ứng gì, gợi ý món đi" says nothing about which dish to look for.
const NO_ALLERGY_CLAUSE = /(?:^|[\s,.;!?])(?:không|khong|ko|chưa|chua|hết|het)(?:\s+(?:ai|hề|he|có|co|bị|bi|còn|con))*\s+(?:dị ứng|di ung)[^,.;!?]*/giu

const stripNoAllergy = (raw: string) => raw.replace(NO_ALLERGY_CLAUSE, ' ')

function hasNormalizedPhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false
  return ` ${haystack} `.includes(` ${phrase} `)
}

export function isDrinkQuery(raw: string | null | undefined): boolean {
  if (!raw) return false
  const positive = normalizeIntent(stripNoAllergy(parseFoodExclusions(raw).rest))
  if (!positive || hasNormalizedPhrase(positive, 'nuoc mam')) return false
  return /\b(?:do uong|thuc uong|nuoc uong|nuoc giai khat|giai khat|uong gi|uong nao|drink|drinks|beverage|beverages)\b/.test(positive)
}

export function isDrinkCatalogItem(item: Pick<MenuItemCatalogExtended, 'name' | 'category_name' | 'tags'>): boolean {
  const categoryNorm = normalizeIntent(item.category_name || '')
  if (/\b(?:do uong|thuc uong|nuoc uong|giai khat|drink|drinks|beverage|beverages)\b/.test(categoryNorm)) {
    return true
  }
  const nameNorm = normalizeIntent(item.name)
  if (!nameNorm || hasNormalizedPhrase(nameNorm, 'nuoc mam')) return false
  return /\b(?:ruou|bia|soda|sinh to|nuoc ep|nuoc ngot|nuoc suoi|ca phe|coca|pepsi|7up|sting|heineken|tra dao|tra chanh|tra tac|tra da)\b/.test(nameNorm)
}

export function extractPrimarySubjects(raw: string | null | undefined): string[] {
  if (!raw) return []
  const text = foodText(stripNoAllergy(stripGreeting(parseFoodExclusions(raw).rest)))
  const subjects: string[] = []
  const add = (subject: string) => {
    if (!subjects.includes(subject)) subjects.push(subject)
  }

  for (const phrase of MULTIWORD_PRIMARY_SUBJECTS) {
    if (mentionsFood(text, phrase)) add(plainPhrase(phrase))
  }

  const normTokens = text.words.map((word) => word.plain)
  for (let index = 0; index < text.words.length; index++) {
    const typed = text.words[index]
    const normToken = typed.plain
    const prevNorm = normTokens[index - 1] ?? ''
    const nextNorm = normTokens[index + 1] ?? ''

    for (const rule of SINGLE_SUBJECT_RULES) {
      if (normToken !== rule.canonical) continue
      const matchesAccented = rule.accented.some((form) => foodText(form).words[0].canon === typed.canon)
      const isPlainAscii = !typed.marked
      const matchesUnaccented =
        Boolean(rule.allowUnaccented) &&
        isPlainAscii &&
        !rule.unaccentedDisallowAfter?.includes(nextNorm) &&
        !rule.unaccentedDisallowBefore?.includes(prevNorm)

      if (matchesAccented || matchesUnaccented) {
        add(rule.canonical)
      }
    }
  }

  return subjects
}

const SUBJECT_FORMS = new Map<string, FoodText[]>([
  ...SINGLE_SUBJECT_RULES.map((rule): [string, FoodText[]] => [rule.canonical, rule.accented.map((form) => foodText(form))]),
  ...MULTIWORD_PRIMARY_SUBJECTS.map((phrase): [string, FoodText[]] => [plainPhrase(phrase), [phrase]]),
])
/** Menu text is matched on the accented food, so "ca" finds cá and never cà. */
const hasSubject = (field: FoodText, subject: string) =>
  (SUBJECT_FORMS.get(subject) ?? []).some((form) => phraseIndex(field, form, true) >= 0)
const isSubjectCategory = (dish: DishText, subject: string) =>
  (SUBJECT_FORMS.get(subject) ?? []).some((form) => isWholeText(dish.category, form))

/** Dishes about any subject: by name, tag or a category devoted to it, then by a shared category. */
export function filterBySubjects<T extends MenuItemCatalogExtended>(items: T[], subjects: string[]): T[] {
  const direct = items.filter((item) => {
    const dish = dishText(item)
    return subjects.some((subject) => hasSubject(dish.name, subject) || hasSubject(dish.tags, subject) || isSubjectCategory(dish, subject))
  })
  if (direct.length) return direct
  return items.filter((item) => subjects.some((subject) => hasSubject(dishText(item).category, subject)))
}

/** "có gà nướng không": every meaningful word must be on the dish. */
export function filterByDishName<T extends MenuItemCatalogExtended>(items: T[], entity: string): T[] {
  const typed = foodText(entity)
  const content = typed.words.filter((word) => !isStopword(word))
  const words = content.length ? content : typed.words
  const subjects = extractPrimarySubjects(entity)
  const forms = (word: FoodWord): FoodText[] => !word.marked && !typed.marked && SUBJECT_FORMS.get(word.plain) || [{ words: [word], marked: word.marked }]
  const loose = words.filter((word) => !subjects.some((subject) => subject.split(' ').includes(word.plain)))
  const matching = (fields: (dish: DishText) => FoodText[], exact: boolean) => items.filter((item) => {
    const dish = dishText(item)
    const inFields = fields(dish)
    return subjects.every((subject) => inFields.some((field) => hasSubject(field, subject)) || isSubjectCategory(dish, subject)) &&
      loose.every((word) => forms(word).some((form) => inFields.some((field) => phraseIndex(field, form, exact || form.marked) >= 0)))
  })
  const named = (dish: DishText) => [dish.name, dish.tags]
  const withCategory = (dish: DishText) => [dish.name, dish.tags, dish.category]
  for (const fields of [named, withCategory]) {
    // A word typed without accents inside an accented message is exact first ("cua"), then lenient ("ga").
    for (const exact of typed.marked ? [true, false] : [false]) {
      const found = matching(fields, exact)
      if (found.length) return found
    }
  }
  return []
}

export interface MenuItemCatalogExtended {
  id: string
  name: string
  price_vnd: number
  pricing_mode?: 'fixed' | 'range' | 'market' | 'unknown'
  price_min?: number | null
  price_max?: number | null
  is_available: boolean
  published?: boolean
  category_id?: string
  category_name?: string
  description?: string | null
  image_url?: string | null
  image_path?: string | null
  serving_size?: string | null
  spice_level?: number | null
  is_signature?: boolean
  allow_dine_in?: boolean
  allow_delivery?: boolean
  tags?: string[]
}

/**
 * Fetches current authoritative menu items from PostgreSQL.
 * Strict rules:
 * - Authoritative pricing from public.menu_items
 * - Only published items
 * - No parallel pricing engine
 */
export async function fetchAuthoritativeCatalog(pool: pg.Pool): Promise<MenuItemCatalogExtended[]> {
  const query = `
    SELECT
      m.id,
      m.name,
      m.description,
      m.price_vnd,
      m.pricing_mode,
      m.price_min,
      m.price_max,
      m.category_id,
      c.name as category_name,
      m.image_path,
      m.available as is_available,
      m.allow_dine_in,
      m.allow_delivery,
      m.serving_size,
      m.spice_level,
      m.is_signature,
      m.tags
    FROM public.menu_items m
    LEFT JOIN public.categories c ON m.category_id = c.id
    WHERE m.published = true
    ORDER BY c.sort_order ASC NULLS LAST, m.featured_rank ASC NULLS LAST, m.name ASC
  `
  const result = await pool.query(query)
  return result.rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    price_vnd: Number(row.price_vnd),
    pricing_mode: row.pricing_mode ?? 'fixed',
    price_min: row.price_min == null ? null : Number(row.price_min),
    price_max: row.price_max == null ? null : Number(row.price_max),
    is_available: Boolean(row.is_available),
    published: true,
    category_id: row.category_id ? String(row.category_id) : undefined,
    category_name: row.category_name ? String(row.category_name) : undefined,
    description: row.description ? String(row.description) : null,
    image_url: row.image_path ? String(row.image_path) : null,
    serving_size: row.serving_size ? String(row.serving_size) : null,
    spice_level: row.spice_level !== null && row.spice_level !== undefined ? Number(row.spice_level) : null,
    is_signature: Boolean(row.is_signature),
    allow_dine_in: row.allow_dine_in !== false,
    allow_delivery: row.allow_delivery !== false,
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
  }))
}

export interface ServableFilter {
  pricing_modes: ReadonlyArray<NonNullable<MenuItemCatalogExtended['pricing_mode']>>
  order_mode?: 'dine_in' | 'delivery'
  max_spice_level?: number | null
  dislikes?: string[]
  vegetarian?: boolean
}

/** Dishes that can be offered to this guest at all, whatever they are looking for. */
export function filterServable(catalog: MenuItemCatalogExtended[], filter: ServableFilter): MenuItemCatalogExtended[] {
  const dislikes = (filter.dislikes ?? []).filter((food) => food.trim())
  const isDisliked = dislikes.length ? dislikeMatcher(dislikes) : () => false
  return catalog.filter((item) => {
    if (!item.is_available || !filter.pricing_modes.includes(item.pricing_mode ?? 'fixed')) return false
    if (filter.order_mode === 'dine_in' && item.allow_dine_in === false) return false
    if (filter.order_mode === 'delivery' && item.allow_delivery === false) return false
    // An unknown spice level is not "không cay".
    if (filter.max_spice_level != null && (item.spice_level == null || item.spice_level > filter.max_spice_level)) return false
    return !isDisliked(item) && (!filter.vegetarian || isVegetarianDish(item))
  })
}

/** Bounded DTO for cards and the model. */
export function toMenuCandidate(item: MenuItemCatalogExtended, servingProfile?: (typeof SERVING_PROFILES)[string]): ConciergeV2MenuCandidate {
  return {
    id: item.id,
    name: sanitizeCatalogText(item.name),
    price_vnd: Math.round(item.price_vnd),
    pricing_mode: item.pricing_mode ?? 'fixed',
    ...(item.price_min != null ? { price_min: Math.round(item.price_min) } : {}),
    ...(item.price_max != null ? { price_max: Math.round(item.price_max) } : {}),
    category_id: item.category_id,
    category_name: item.category_name ? sanitizeCatalogText(item.category_name) : undefined,
    image_url: item.image_url ? sanitizeCatalogText(item.image_url) : null,
    serving_size: item.serving_size ? sanitizeCatalogText(item.serving_size) : servingProfile?.pieces_or_weight || null,
    meal_role: servingProfile?.meal_role,
    spice_level: item.spice_level ?? null,
    is_signature: Boolean(item.is_signature),
    is_available: Boolean(item.is_available),
    safety_state: 'allergen_unknown', // required by the v2 contract; nothing is checked
    provenance: 'catalog:live_menu',
    tags: (item.tags || []).map(sanitizeCatalogText).slice(0, 10),
  }
}

/**
 * Retrieves bounded menu candidates (8 unless a limit is given) with authoritative pricing
 * and hard constraint filtering. Allergens are not considered.
 */
export async function retrieveMenuCandidates(
  poolOrCatalog: pg.Pool | MenuItemCatalogExtended[],
  input: z.input<typeof ConciergeV2MenuRetrievalQuerySchema>,
  knowledge?: Pick<KnowledgeSnapshot, 'servingProfiles'>,
): Promise<ConciergeV2MenuRetrievalResult> {
  const rawQuery = ConciergeV2MenuRetrievalQuerySchema.parse(input)
  const catalog = Array.isArray(poolOrCatalog) ? poolOrCatalog : await fetchAuthoritativeCatalog(poolOrCatalog)

  const limit = Math.max(1, Math.min(rawQuery.limit || 8, CONCIERGE_MAX_LISTED_DISHES))
  const rawQueryText = (rawQuery.query || '').trim()
  const exclusions = parseFoodExclusions(rawQueryText)
  const userDislikes = [...(rawQuery.dislikes || []), ...exclusions.dislikes, ...exclusions.except].filter((food) => food.trim())
  const vegetarianIntent = isVegetarianRequest(rawQueryText)
  const specialtyIntent = isSpecialtyQuestion(rawQueryText)

  const relaxedFilters: string[] = []

  // 1. Availability, pricing, ordering mode, spice and dislikes (whole foods with accents: "bò" never removes "bơ")
  let candidates = filterServable(catalog, {
    pricing_modes: rawQuery.include_variable_pricing ? ['fixed', 'range', 'market'] : ['fixed'],
    order_mode: rawQuery.order_mode, max_spice_level: rawQuery.max_spice_level, dislikes: userDislikes, vegetarian: vegetarianIntent,
  })

  // 2. Filter by category if requested
  if (rawQuery.category_id) {
    candidates = candidates.filter((item) => item.category_id === rawQuery.category_id)
  }

  // 3. Filter by signature if requested
  if (rawQuery.is_signature) {
    candidates = candidates.filter((item) => item.is_signature)
  }

  // 4. Filter by budget if requested
  if (rawQuery.max_budget_vnd !== undefined && rawQuery.max_budget_vnd !== null) {
    candidates = candidates.filter((item) => {
      const mode = item.pricing_mode ?? 'fixed'
      if (mode === 'market' || mode === 'unknown') return false
      // A range starting exactly at the ceiling has no useful price below it.
      if (mode === 'range' && item.price_min != null && item.price_max != null && item.price_max > item.price_min) {
        return item.price_min < rawQuery.max_budget_vnd!
      }
      const effectivePrice = mode === 'range' && item.price_min != null ? item.price_min : item.price_vnd
      return effectivePrice <= rawQuery.max_budget_vnd!
    })
  }

  if (specialtyIntent) candidates = candidates.filter(isSpecialtyDish)

  // 5. Text Match & Scoring (diacritic-insensitive, primary-subject-first, zero-match exclusion)
  interface ScoredCandidate {
    item: MenuItemCatalogExtended
    servingProfile: (typeof SERVING_PROFILES)[string] | undefined
    matchScore: number
    bonusScore: number
    score: number
  }

  const requestText = stripNoAllergy(stripGreeting(exclusions.rest))
  const request = foodText(requestText)
  const drinkIntent = isDrinkQuery(rawQueryText)
  const primarySubjects = drinkIntent ? [] : extractPrimarySubjects(rawQueryText)
  const queryTokens = request.words.filter((word) => word.plain.length >= 2 && !isStopword(word) &&
    !/^\d+(?:k|tr\d*|trieu|d|dong|vnd)?$/.test(word.plain) &&
    !(specialtyIntent && ['dac', 'san'].includes(word.plain)))
  const hasSpecificQuery = drinkIntent || primarySubjects.length > 0 || queryTokens.length > 0

  // In an accented message a word without accents is meant exactly, unless the menu has no such word.
  const exactTokens = new Set(queryTokens.filter((word) => word.marked || (request.marked && candidates.some((item) => {
    const dish = dishText(item)
    return [dish.name, dish.category, dish.tags, dish.description].some((field) => field.words.some((entry) => entry.canon === word.canon))
  }))))
  const hasToken = (field: FoodText, word: FoodWord) => phraseIndex(field, { words: [word], marked: word.marked }, exactTokens.has(word)) >= 0

  let scored: ScoredCandidate[] = candidates.map((item) => {
    const servingProfile = (knowledge?.servingProfiles ?? SERVING_PROFILES)[item.id]
    let matchScore = 0
    const { name, category, tags, description } = dishText(item)

    if (drinkIntent) {
      if (isDrinkCatalogItem(item)) {
        matchScore += 100
        for (const token of queryTokens) {
          if (['do', 'thuc', 'nuoc', 'uong', 'giai', 'khat', 'drink', 'drinks', 'beverage', 'beverages'].includes(token.plain)) continue
          if (hasToken(name, token)) matchScore += 30
          else if (hasToken(tags, token)) matchScore += 15
        }
      }
    } else if (hasSpecificQuery) {
      const phraseAt = phraseIndex(name, request)
      if (isWholeText(name, request)) matchScore += 150
      else if (phraseAt === 0) matchScore += 100
      else if (phraseAt > 0) matchScore += 60
      if (phraseIndex(category, request) >= 0) matchScore += 45
      if (phraseIndex(tags, request) >= 0) matchScore += 25
      if (phraseIndex(description, request) >= 0) matchScore += 15

      for (const subject of primarySubjects) {
        if (hasSubject(name, subject)) matchScore += 70
        else if (hasSubject(category, subject)) matchScore += 55
        else if (hasSubject(tags, subject)) matchScore += 35
        else if (hasSubject(description, subject)) matchScore += 15
      }

      for (const token of queryTokens) {
        if (primarySubjects.includes(token.plain)) continue
        const isModifier = COOKING_MODIFIER_WORDS.has(token.plain)
        if (hasToken(name, token)) matchScore += isModifier ? 12 : 24
        else if (hasToken(category, token)) matchScore += isModifier ? 8 : 18
        else if (hasToken(tags, token)) matchScore += isModifier ? 6 : 12
        else if (!isModifier && hasToken(description, token)) matchScore += 6
      }
    } else {
      // Generic browsing / no specific dish keywords
      matchScore = 50
    }

    const bonusScore = item.is_signature ? 20 : 0

    return {
      item,
      servingProfile,
      matchScore,
      bonusScore,
      score: matchScore + bonusScore,
    }
  })

  if (drinkIntent) {
    scored = scored.filter((entry) => entry.matchScore > 0)
  } else if (primarySubjects.length > 0) {
    const items = scored.map((entry) => entry.item)
    const matching = new Set(filterBySubjects(items, primarySubjects))
    scored = scored.filter((entry) => matching.size ? matching.has(entry.item)
      : primarySubjects.some((subject) => hasSubject(dishText(entry.item).description, subject)))
  } else if (hasSpecificQuery && !specialtyIntent && !vegetarianIntent && !rawQuery.diversify_categories) {
    scored = scored.filter((entry) => entry.matchScore > 0)
  }

  // With a ceiling, dishes that may exceed it follow those fully inside it. Requested
  // words still come first so "gà nướng dưới 290k" does not bury grilled chicken.
  const ceiling = rawQuery.max_budget_vnd
  const requestedHits = (item: MenuItemCatalogExtended) => {
    const { name } = dishText(item)
    return primarySubjects.filter((subject) => hasSubject(name, subject)).length +
      queryTokens.filter((token) => !primarySubjects.includes(token.plain) && hasToken(name, token)).length
  }
  const mayExceedCeiling = (item: MenuItemCatalogExtended) =>
    ceiling != null && item.pricing_mode === 'range' && (item.price_max ?? 0) > ceiling

  // 6. Sort by score descending, then signature, then price ascending, then id for stability
  scored.sort((a, b) => {
    if (ceiling != null) {
      const order = requestedHits(b.item) - requestedHits(a.item) ||
        Number(mayExceedCeiling(a.item)) - Number(mayExceedCeiling(b.item))
      if (order) return order
    }
    if (b.score !== a.score) return b.score - a.score
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore
    if (Boolean(b.item.is_signature) !== Boolean(a.item.is_signature)) {
      return b.item.is_signature ? 1 : -1
    }
    if (a.item.price_vnd !== b.item.price_vnd) return a.item.price_vnd - b.item.price_vnd
    return a.item.id.localeCompare(b.item.id)
  })

  const totalMatching = scored.length
  const topCandidates = rawQuery.diversify_categories ? (() => {
    const distinct: ScoredCandidate[] = []
    const seenCategories = new Set<string>()
    for (const entry of scored) {
      const category = entry.item.category_id ?? entry.item.category_name ?? entry.item.id
      if (seenCategories.has(category)) continue
      seenCategories.add(category)
      distinct.push(entry)
      if (distinct.length === limit) break
    }
    for (const entry of scored) {
      if (distinct.length === limit) break
      if (!distinct.includes(entry)) distinct.push(entry)
    }
    return distinct
  })() : scored.slice(0, limit)

  // 7. Map to bounded DTOs conforming to ConciergeV2MenuCandidateSchema
  const resultCandidates = topCandidates.map(({ item, servingProfile }) => toMenuCandidate(item, servingProfile))

  const result: ConciergeV2MenuRetrievalResult = {
    candidates: resultCandidates,
    total_matching: totalMatching,
    relaxed_filters: relaxedFilters.slice(0, 5),
    staff_confirmation_required: false,
  }

  // Validate with Zod before returning to guarantee contract integrity
  return ConciergeV2MenuRetrievalResultSchema.parse(result)
}
