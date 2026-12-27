/**
 * Strips prompt-injection patterns, malicious tags, and control characters from menu descriptions.
 */
export function sanitizeCatalogText(text: string | null | undefined): string {
  if (!text) return ''
  return text
    // oxlint-disable-next-line no-control-regex
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<\s*script[^>]*>.*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/(?:system\s*instruction|ignore\s+(?:all\s+)?previous\s+instructions?)/gi, '[REDACTED]')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .trim()
    .slice(0, 500)
}
