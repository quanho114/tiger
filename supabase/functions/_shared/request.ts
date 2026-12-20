/**
 * Tiger 345 - Request Handling Utilities
 * Validates payload limits (64KB), extracts/generates request IDs, formats JSON responses.
 */

import crypto from 'node:crypto'
import net from 'node:net'
import { AppError } from './errors.ts'
import { getCorsHeaders } from './cors.ts'
import { isProductionRuntime, readEnv } from './environment.ts'
import type { ApiSuccessEnvelope } from './types.ts'

export const MAX_PAYLOAD_BYTES = 64 * 1024 // 64 KB
export const MAX_PAGINATION_OFFSET = 10_000
export const STRICT_UUID_PATTERN = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
export const STRICT_UUID_REGEX = new RegExp(`^${STRICT_UUID_PATTERN}$`)

export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

export function parseSafeOffset(raw: string | null, max = MAX_PAGINATION_OFFSET): number {
  if (raw === null || raw.trim() === '') return 0
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > max) {
    throw AppError.validation(`Tham số phân trang offset phải là số nguyên từ 0 đến ${max}`)
  }
  return parsed
}

export function parseTimestampUuidCursor(raw: string | null | undefined): { timestamp: string; id: string } | null {
  if (!raw) return null
  try {
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
    )
    const [ts, id] = decoded.split('|')
    if (!ts || !id || !STRICT_UUID_REGEX.test(id)) return null
    const parsedDate = new Date(ts)
    if (Number.isNaN(parsedDate.getTime())) return null
    return { timestamp: parsedDate.toISOString(), id }
  } catch {
    return null
  }
}

function isLoopbackOrUnspecifiedIp(ip: string): boolean {
  const normalized = ip.toLowerCase()
  return (
    normalized === '0.0.0.0' ||
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('127.') ||
    normalized.startsWith('::ffff:127.')
  )
}

export function getOrCreateRequestId(req: Request): string {
  const incoming = req.headers.get('x-request-id')
  // Validate incoming request ID: must be safe alphanumeric + dashes, max 64 chars
  if (incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)) {
    return incoming
  }
  return crypto.randomUUID()
}

/**
 * Client IP is used for RATE LIMITING and abuse detection ONLY.
 * It is NEVER an identity: guest sessions use a cryptographically random
 * capability (csc_*) and authenticated users use their verified JWT.
 * Proxy headers are untrusted input — validated, never trusted blindly.
 * In production, spoofable headers (such as client-supplied x-real-ip) are
 * ignored unless explicitly pinned via TRUSTED_PROXY_HEADER; by default only
 * Cloudflare's cf-connecting-ip (overwritten at Supabase edge) or the
 * rightmost hop of x-forwarded-for is consulted.
 * Missing/unresolvable IP returns a non-loopback sentinel so callers never
 * grant elevated (local-test) rate limits to unknown clients.
 */
export function getClientIp(req: Request): string {
  const production = isProductionRuntime()
  const xff = req.headers.get('x-forwarded-for')
  const xffParts = xff ? xff.split(',').map((part) => part.trim()).filter(Boolean) : []
  const xffCandidate = production ? xffParts[xffParts.length - 1] : xffParts[0]

  const configuredHeader = readEnv('TRUSTED_PROXY_HEADER')?.toLowerCase()
  let candidates: Array<string | null | undefined>
  if (configuredHeader === 'x-forwarded-for') {
    candidates = [xffCandidate]
  } else if (configuredHeader === 'cf-connecting-ip' || configuredHeader === 'x-real-ip') {
    candidates = [req.headers.get(configuredHeader)]
  } else if (production) {
    // Production default: trust Cloudflare edge header (if present) or rightmost XFF hop;
    // do NOT trust client-spoofable x-real-ip.
    candidates = [req.headers.get('cf-connecting-ip'), xffCandidate]
  } else {
    candidates = [req.headers.get('cf-connecting-ip'), req.headers.get('x-real-ip'), xffCandidate]
  }

  for (const raw of candidates) {
    const ip = raw?.trim()
    if (!ip || !isPlausibleIp(ip)) continue
    if (production && isLoopbackOrUnspecifiedIp(ip)) continue
    return ip
  }
  return '0.0.0.0'
}

function isPlausibleIp(value: string): boolean {
  if (value.length > 45) return false
  return net.isIP(value) !== 0
}

export async function readBoundedBytes(
  req: Request,
  maxBytes: number,
  exceededError: () => AppError
): Promise<Uint8Array> {
  const contentLength = req.headers.get('content-length')
  if (contentLength !== null) {
    const declared = Number(contentLength)
    if (!Number.isFinite(declared) || declared < 0) {
      throw AppError.validation('Header Content-Length không hợp lệ')
    }
    if (declared > maxBytes) {
      throw exceededError()
    }
  }

  if (!req.body) {
    return new Uint8Array(0)
  }

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw exceededError()
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export async function parseJsonBody<T = unknown>(req: Request): Promise<T> {
  const rawBytes = await readBoundedBytes(req, MAX_PAYLOAD_BYTES, () =>
    AppError.validation('Kích thước payload vượt quá giới hạn 64KB')
  )
  if (rawBytes.byteLength === 0) {
    return {} as T
  }

  const rawText = new TextDecoder().decode(rawBytes)
  if (!rawText || rawText.trim() === '') {
    return {} as T
  }

  try {
    return JSON.parse(rawText) as T
  } catch {
    throw AppError.validation('Dữ liệu JSON trong request body không hợp lệ')
  }
}

export function jsonResponse<T>(
  data: T,
  requestId: string,
  req: Request,
  status = 200,
  additionalHeaders?: HeadersInit
): Response {
  const payload: ApiSuccessEnvelope<T> = {
    data,
    request_id: requestId,
  }

  const headers = new Headers(getCorsHeaders(req))
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('X-Request-Id', requestId)

  if (additionalHeaders) {
    const extra = new Headers(additionalHeaders)
    extra.forEach((value, key) => {
      headers.set(key, value)
    })
  }

  return new Response(JSON.stringify(payload), {
    status,
    headers,
  })
}
