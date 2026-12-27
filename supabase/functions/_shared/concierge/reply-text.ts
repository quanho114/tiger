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
