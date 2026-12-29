const SENSITIVE_SESSION_PREFIXES = [
  'tiger_pending_checkout_',
  'tiger_claim_order_',
  'tiger_claim_idemp_',
  'tiger-admin-pending-order:',
  'tiger_concierge_',
  'tiger-concierge-',
] as const

const SENSITIVE_SESSION_KEYS = [
  'tiger_pending_claims',
  'tiger_auth_pending_return_to',
  'tiger_table_session_v1',
] as const

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function sanitizeExternalHttpsUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500 || hasControlChars(trimmed)) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return ''
    }
    return trimmed
  } catch {
    return ''
  }
}

export function sanitizeSafeImageUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500 || hasControlChars(trimmed)) return null
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('..')) {
      return null
    }
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) return null
    if (parsed.protocol === 'https:') return trimmed
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return trimmed
    }
    return null
  } catch {
    return null
  }
}

export function sanitizePhoneHref(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const normalized = (trimmed.startsWith('+') ? '+' : '') + trimmed.replace(/\D/g, '')
  const digitCount = normalized.replace(/\D/g, '').length
  if (digitCount < 7 || digitCount > 15) return ''
  return `tel:${normalized}`
}

export function clearSensitiveClientStorage(area: 'admin' | 'customer' | 'all' = 'all'): void {
  if (typeof window === 'undefined') return

  try {
    const session = window.sessionStorage
    if (session) {
      for (const exactKey of SENSITIVE_SESSION_KEYS) {
        if (area !== 'admin') session.removeItem(exactKey)
      }
      const keysToRemove: string[] = []
      for (let idx = 0; idx < session.length; idx++) {
        const key = session.key(idx)
        if (!key) continue
        const adminKey = key.startsWith('tiger-admin-pending-order:')
        if (area !== 'all' && adminKey !== (area === 'admin')) continue
        if (SENSITIVE_SESSION_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          keysToRemove.push(key)
        }
      }
      for (const key of keysToRemove) {
        session.removeItem(key)
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }

  if (area === 'admin') return

  try {
    const local = window.localStorage
    if (local) {
      const localKeysToRemove: string[] = []
      for (let idx = 0; idx < local.length; idx++) {
        const key = local.key(idx)
        if (!key) continue
        if (key.startsWith('tiger_concierge_') || key.startsWith('tiger-concierge-')) {
          localKeysToRemove.push(key)
          continue
        }
        const val = local.getItem(key)
        if (val && val.includes('"cct_')) {
          localKeysToRemove.push(key)
        }
      }
      for (const key of localKeysToRemove) {
        local.removeItem(key)
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}
