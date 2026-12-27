/** Reading Vietnamese prose: accent-aware matching plus amounts, times and clauses. No policy lives here. */

/** Lowercase, composed, with one spelling for tone placement ("huỷ" and "hủy"). */
export function readable(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/uỷ/g, 'ủy').replace(/o([áàảãạ])(?!\p{L})/gu, (_, a: string) => `${'óòỏõọ'['áàảãạ'.indexOf(a)]}a`)
}

export function withoutAccents(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
}

const compiled = new Map<string, RegExp>()

/**
 * Finds whole words. "bàn" and "bạn" only look alike without accents, so a pattern written with
 * accents is matched with them unless the text itself has none.
 */
export function find(text: string, pattern: string): RegExpExecArray | null {
  const plain = withoutAccents(text) === text
  const key = plain ? withoutAccents(pattern) : pattern
  let regex = compiled.get(key)
  if (!regex) compiled.set(key, regex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${key})(?![\\p{L}\\p{N}])`, 'u'))
  return regex.exec(text)
}
export const says = (text: string, pattern: string): boolean => find(text, pattern) !== null

export interface Clause { text: string; sentence: string; question: boolean }

export function clausesOf(text: string): Clause[] {
  return text.split(/(?<=[!?…\n])|(?<=\.)(?=\s|$)/).flatMap((sentence) => {
    const parts = sentence.split(/,(?!\d)|[;()]|:(?!\d)|\s[–—-]\s(?!\d)|\s(?=(?:nhưng|vì|mà|nên)\s)/).filter((part) => /[\p{L}\p{N}]/u.test(part))
    return parts.map((part, index) => ({ text: part.trim(), sentence, question: index === parts.length - 1 && /\?\s*$/.test(sentence) }))
  })
}

export interface Amount { low: number; high: number; index: number; end: number }

const DIGIT_WORDS: Record<string, number> = { một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9, nửa: 0.5 }
const NUMBER_WORD = `${Object.keys(DIGIT_WORDS).join('|')}|mười|mươi|trăm|nghìn|ngàn|triệu|rưỡi|linh|lẻ`

function wordsValue(words: string[]): number {
  let total = 0, group = 0, digit = 0, scale = 0
  for (const word of words) {
    if (word === 'mười') group += 10
    else if (word === 'mươi') { group += digit * 10; digit = 0 }
    else if (word === 'trăm') { group += digit * 100; digit = 0 }
    else if (word === 'nghìn' || word === 'ngàn' || word === 'triệu') {
      scale = word === 'triệu' ? 1_000_000 : 1_000
      total += (group + digit) * scale
      group = digit = 0
    } else if (word === 'rưỡi') {
      if (group) group += 50
      else total += scale / 2
    } else digit += DIGIT_WORDS[word] ?? 0
  }
  if (group) return total + (group + digit) * 1_000
  return total + digit * (scale === 1_000_000 ? 100_000 : 100)
}

/** "hai trăm nghìn", "một triệu rưỡi" become digits so that spelled-out amounts are checked too. */
export function digitsForWords(text: string): string {
  const plain = withoutAccents(text) === text
  const vocabulary = NUMBER_WORD.split('|')
  const byForm = new Map(vocabulary.map((word) => [plain ? withoutAccents(word) : word, word]))
  const forms = [...byForm.keys()].join('|')
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms})(?:\\s+(?:${forms}))+(?![\\p{L}\\p{N}])(?!\\s*(?:g|gr|gram|gam|ml|kg|km)\\b)`, 'gu'), (run) => {
    const words = run.split(/\s+/).map((form) => byForm.get(form)!)
    return DIGIT_WORDS[words[0]] !== undefined && words.some((word) => ['trăm', 'nghìn', 'ngàn', 'triệu'].includes(word)) ? `${wordsValue(words)}đ` : run
  })
}

const NUMBER = String.raw`\d+(?:[.,]\d+)*`
const UNIT = String.raw`(?:triệu|trieu|tr|củ(?!\s*(?:sen|khoai|hành|cải))|cu(?!\s*(?:sen|khoai|hanh|cai))|(?:trăm|tram)(?:\s*(?:nghìn|ngàn|nghin|ngan|k))?|nghìn|ngàn|nghin|ngan|k|đồng|dong|vnđ|vnd|đ|d)(?!\p{L})`
const COUNTED = String.raw`(?:người|nguoi|khách|khach|ng|bé|be|trẻ|tre|món|mon|phần|phan|suất|suat|con|h|giờ|gio)`
const AMOUNT = new RegExp(String.raw`(?<![\p{L}\p{N}.,])(?:(${NUMBER})\s*(${UNIT})?\s*(?:-|–|—|~|đến|den|tới|toi)\s*)?(${NUMBER})\s*(${UNIT})(?:\s*(rưỡi|ruoi)(?!\p{L})|(?<=(?:triệu|trieu|tr|củ|cu))\s*(\d{1,3})(?:\s*(?:k|nghìn|ngàn|nghin|ngan)(?!\p{L}))?(?![\d.,]*\d|\p{L})(?!\s*${COUNTED}(?!\p{L})))?`, 'gu')
const GROUPED = /(?<![\p{L}\p{N}.,])(?:([1-9]\d{0,2}(?:[.,]\d{3})+)\s*(?:-|–|—|~|đến|den|tới|toi)\s*)?([1-9]\d{0,2}(?:[.,]\d{3})+|[1-9]\d*000)(?![\d.,]*\d)/gu

const multiplier = (unit: string) => /^(?:tri|tr$|c)/.test(unit) ? 1_000_000 : /^tr[ăa]m/.test(unit) ? 100_000 : /^(?:ngh|ng|k)/.test(unit) ? 1_000 : 1

function numberOf(raw: string, unit: number): number {
  return Number(unit < 1_000_000 && /^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.'))
}

/** Every sum of money: "830–950k", "1tr5", "1 triệu rưỡi", "1.000.000đ". `rest` is the text without them. */
export function readAmounts(text: string): { amounts: Amount[]; rest: string } {
  const amounts: Amount[] = []
  let rest = text.replace(AMOUNT, (match, from, fromUnit, digits, unit, half, tail, index: number) => {
    const unitValue = multiplier(unit)
    const extra = half ? 0.5 : tail ? Number(tail) / 10 ** tail.length : 0
    const high = Math.round((numberOf(digits, unitValue) + extra) * unitValue)
    const lowUnit = fromUnit ? multiplier(fromUnit) : from && /^\d{1,3}(?:[.,]\d{3})+$/.test(from) && numberOf(from, 1) >= 10_000 ? 1 : unitValue
    amounts.push({ low: from ? Math.round(numberOf(from, lowUnit) * lowUnit) : high, high, index, end: index + match.length })
    return ' '.repeat(match.length)
  })
  rest = rest.replace(GROUPED, (match, from, digits, index: number) => {
    const high = numberOf(digits, 1)
    amounts.push({ low: from ? numberOf(from, 1) : high, high, index, end: index + match.length })
    return ' '.repeat(match.length)
  })
  return { amounts: amounts.sort((a, b) => a.index - b.index), rest }
}

const DAY_PART = String.raw`(?:\s*(sáng|sang|trưa|trua|chiều|chieu|tối|đêm|dem|khuya|am|pm)(?!\p{L}))?`
const TIME = new RegExp(String.raw`(?<![\p{L}\p{N}.,:])(\d{1,2})\s*(?:(:|h|g)(\d{2})(?!\d)|(?:h|giờ|gio(?!\s*hang))(?:\s*(\d{2})(?!\d)|\s*(rưỡi|ruoi))?(?!\p{L}))${DAY_PART}`, 'gu')

/** Minutes since midnight each clock time can mean; "7h" may be morning or evening unless the text says which. */
export function readTimes(text: string, clock24 = false): { times: number[][]; rest: string } {
  const times: number[][] = []
  const hours = text.replace(/(?<![\p{L}\p{N}.,:/])(\d{1,2})(\s*(?:-|–|—|đến|den|tới|toi)\s*\d{1,2}\s*(?:h|giờ|gio)(?!\p{L}))/gu, '$1h$2')
  const rest = hours.replace(TIME, (match, hour, mark, minutes, looseMinutes, half, part) => {
    const h = Number(hour), m = half ? 30 : Number(minutes ?? looseMinutes ?? 0)
    if (h > 24 || m > 59) return match
    const evening = h < 12 ? h + 12 : h
    const options = !part ? clock24 || mark === ':' || h >= 12 ? [h % 24] : [h, evening]
      : /^(?:s|am)/.test(part) ? [h % 12] : /^tr/.test(part) ? [h < 4 ? h + 12 : h]
        : /^(?:đ|d|k)/.test(part) ? [h === 12 ? 0 : h < 5 ? h : evening] : [h === 12 ? 12 : evening]
    times.push(options.map((value) => (value % 24) * 60 + m))
    return ' '.repeat(match.length)
  })
  return { times, rest }
}
