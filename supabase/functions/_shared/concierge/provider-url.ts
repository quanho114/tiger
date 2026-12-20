import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { allowsLocalDefaults, readEnv } from '../environment.ts'

const DEFAULT_HOSTS = ['api.openai.com']

export function localProviderBaseUrl(): string | null {
  if (!allowsLocalDefaults()) return null
  const value = readEnv('CONCIERGE_LLM_DEV_BASE_URL')
  if (!value || value.length > 500 || [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' || !['host.docker.internal', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        !url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/v1') return null
    return url.href.replace(/\/+$/, '')
  } catch { return null }
}

function parseIpv6Groups(address: string): number[] | null {
  const normalized = address.toLowerCase()
  if (normalized.includes('%') || normalized.includes('.')) return null
  const halves = normalized.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - (left.length + right.length)
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null
  const full = [...left, ...Array<string>(missing).fill('0'), ...right]
  if (full.length !== 8) return null
  const groups: number[] = []
  for (const part of full) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null
    groups.push(parseInt(part, 16))
  }
  return groups
}

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [first, second] = address.split('.').map(Number)
    return first !== 0 && first !== 10 && first !== 127 && first < 224 &&
      !(first === 100 && second >= 64 && second <= 127) &&
      !(first === 169 && second === 254) &&
      !(first === 172 && second >= 16 && second <= 31) &&
      !(first === 192 && (second === 168 || second === 0)) &&
      !(first === 198 && (second === 18 || second === 19))
  }
  if (isIP(address) !== 6) return false
  const groups = parseIpv6Groups(address)
  if (!groups) return false
  const [g0, g1] = groups
  // Permit only global unicast 2000::/3 excluding special-use / tunneling ranges:
  // - 2001::/23 (IETF protocol assignments: Teredo 2001::/32, Benchmarking 2001:2::/48, etc.)
  // - 2001:db8::/32 (documentation)
  // - 2002::/16 (6to4 — can embed private/metadata IPv4 addresses)
  if ((g0 & 0xe000) !== 0x2000) return false
  if (g0 === 0x2002) return false
  if (g0 === 0x2001 && (g1 & 0xfe00) === 0x0000) return false
  if (g0 === 0x2001 && g1 === 0x0db8) return false
  return true
}

export function validateProviderBaseUrl(value: string, allowedHosts = readEnv('CONCIERGE_LLM_ALLOWED_HOSTS') ?? ''): string {
  if (!value.trim()) return ''
  if (value.length > 500 || [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))
    throw new Error('INVALID_PROVIDER_URL')
  let url: URL
  try { url = new URL(value) }
  catch { throw new Error('INVALID_PROVIDER_URL') }
  const localBase = localProviderBaseUrl()
  if (localBase && url.href.replace(/\/+$/, '') === localBase) return localBase
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  const hosts = [...DEFAULT_HOSTS, ...allowedHosts.split(',').map(host => host.trim().toLowerCase())]
  if (url.protocol !== 'https:' || (url.port && url.port !== '443') ||
      url.username || url.password || url.search || url.hash ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(hostname) ||
      !hosts.includes(hostname)) throw new Error('INVALID_PROVIDER_URL')
  return url.href.replace(/\/+$/, '')
}

export async function assertPublicProviderDestination(
  endpoint: string,
  resolve: (hostname: string) => Promise<string[]> = async hostname =>
    (await lookup(hostname, { all: true })).map(result => result.address),
): Promise<void> {
  const localBase = localProviderBaseUrl()
  if (localBase && endpoint === `${localBase}/chat/completions`) return
  const hostname = new URL(endpoint).hostname
  try {
    const addresses = await resolve(hostname)
    if (!addresses.length || !addresses.every(isPublicAddress)) throw new Error('UNSAFE_PROVIDER_DESTINATION')
  } catch {
    throw new Error('UNSAFE_PROVIDER_DESTINATION')
  }
}
