/**
 * Tiger 345 - CORS & Security Headers
 */

import { isProductionRuntime, readEnv } from './environment.ts'

const PROD_ALLOWED_ORIGINS = [
  'https://tiger345.vn',
  'https://www.tiger345.vn',
  'https://tiger-alpha-five.vercel.app',
]

const DEV_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]

function extraConfiguredOrigins(): string[] {
  const raw = readEnv('CORS_ALLOWED_ORIGINS') ?? ''
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('https://'))
}

export function getCorsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') || ''
  const production = isProductionRuntime()
  const prodAllowlist = [...PROD_ALLOWED_ORIGINS, ...extraConfiguredOrigins()]
  // Production: strict HTTPS allowlist only — never allow localhost/127.0.0.1 or wildcard suffixes.
  const isAllowed = production
    ? prodAllowlist.includes(origin)
    : prodAllowlist.includes(origin) ||
      DEV_ALLOWED_ORIGINS.includes(origin) ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:') ||
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-request-id, idempotency-key, x-concierge-protocol-version, x-concierge-stream-version',
    'Access-Control-Expose-Headers': 'x-request-id, retry-after',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }

  if (isAllowed && origin) {
    headers['Access-Control-Allow-Origin'] = origin
  }

  return headers
}

export function handleCorsPreflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req),
    })
  }
  return null
}
