/**
 * Tiger 345 - Cryptographic Utilities
 * Semantic hashing (SHA-256 with salt) and signed tokens with kid/expiration.
 */

import crypto from 'node:crypto'
import { Buffer } from 'node:buffer'
import { configuredValue, readEnv } from './environment.ts'

const ENCRYPTED_SECRET_PREFIX = 'enc:v1:'

function resolveDefaultSalt(): string {
  return configuredValue('HASH_SALT', readEnv('HASH_SALT'), 'tiger345-secure-hash-salt-2026')
}

function resolveSecretEncryptionKey(): Buffer {
  const raw = configuredValue(
    'LLM_CONFIG_ENCRYPTION_KEY',
    readEnv('LLM_CONFIG_ENCRYPTION_KEY'),
    'tiger345-local-llm-config-encryption-key-2026'
  )
  return crypto.createHash('sha256').update(`tiger345:aes256gcm:${raw}`).digest()
}

/**
 * Encrypts a secret string at rest using AES-256-GCM (random 96-bit IV).
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) return ''
  if (plaintext.startsWith(ENCRYPTED_SECRET_PREFIX)) return plaintext
  const key = resolveSecretEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${ENCRYPTED_SECRET_PREFIX}${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`
}

/**
 * Decrypts a secret encrypted with encryptSecret().
 * Legacy plaintext values (without the enc:v1: prefix) are returned as-is
 * so existing rows remain readable until rotated/re-saved.
 */
export function decryptSecret(stored: string): string {
  if (!stored) return ''
  if (!stored.startsWith(ENCRYPTED_SECRET_PREFIX)) return stored
  const payload = stored.slice(ENCRYPTED_SECRET_PREFIX.length)
  const parts = payload.split('.')
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload')
  }
  const [ivB64, tagB64, dataB64] = parts
  const key = resolveSecretEncryptionKey()
  const iv = Buffer.from(ivB64, 'base64url')
  const authTag = Buffer.from(tagB64, 'base64url')
  const ciphertext = Buffer.from(dataB64, 'base64url')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

/**
 * Constant-time comparison for hex/UTF-8 hash strings.
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

/**
 * Creates a salted SHA-256 hash (e.g. for IP addresses, tokens, idempotency keys)
 */
export function hashWithSalt(input: string, salt = resolveDefaultSalt()): string {
  return crypto
    .createHmac('sha256', salt)
    .update(input)
    .digest('hex')
}

/**
 * Standard SHA-256 hash (hex digest)
 */
export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex')
}

/**
 * Generates cryptographically secure random token (base64url encoded)
 */
export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url')
}

export interface SignedTokenPayload {
  exp: number
  iat: number
  [key: string]: unknown
}

export interface TokenHeader {
  alg: 'HS256'
  typ: 'JWT'
  kid: string
}

export interface TokenOptions {
  expiresInSeconds?: number
  kid?: string
}

/**
 * Signs a structured payload with HMAC-SHA256, expiration, and key ID (kid)
 */
export function createSignedToken<T extends Record<string, unknown>>(
  payload: T,
  secret: string,
  options?: TokenOptions | number,
  kidParam = 'v1'
): string {
  if (!secret || !secret.trim()) {
    throw new Error('Missing signing secret')
  }
  const expiresInSeconds =
    typeof options === 'number'
      ? options
      : options?.expiresInSeconds ?? 3600
  const kid =
    typeof options === 'object' && options?.kid
      ? options.kid
      : kidParam

  const header: TokenHeader = { alg: 'HS256', typ: 'JWT', kid }
  const now = Math.floor(Date.now() / 1000)
  const fullPayload: SignedTokenPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  }

  const b64Url = (obj: object) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url')

  const content = `${b64Url(header)}.${b64Url(fullPayload)}`
  const signature = crypto
    .createHmac('sha256', secret)
    .update(content)
    .digest('base64url')

  return `${content}.${signature}`
}

/**
 * Verifies a signed HMAC-SHA256 token, ensuring signature and expiration validity
 */
export function verifySignedToken<T extends Record<string, unknown>>(
  token: string,
  secret: string,
  options?: { ignoreExpiration?: boolean }
):
  | { valid: true; payload: T & SignedTokenPayload; kid: string; expired: boolean }
  | { valid: false; error: string } {
  try {
    if (!secret || !secret.trim()) {
      return { valid: false, error: 'Missing signing secret' }
    }
    const parts = token.split('.')
    if (parts.length !== 3) {
      return { valid: false, error: 'Malformed token structure' }
    }

    const [headerB64, payloadB64, signatureB64] = parts
    const content = `${headerB64}.${payloadB64}`

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(content)
      .digest('base64url')

    const sigA = Buffer.from(signatureB64, 'base64url')
    const sigB = Buffer.from(expectedSignature, 'base64url')

    if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
      return { valid: false, error: 'Invalid token signature' }
    }

    const header = JSON.parse(
      Buffer.from(headerB64, 'base64url').toString('utf8')
    ) as TokenHeader
    if (!header || typeof header !== 'object' || header.alg !== 'HS256') {
      return { valid: false, error: 'Unsupported token algorithm' }
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as T & SignedTokenPayload
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, error: 'Malformed token payload' }
    }

    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= 0) {
      return { valid: false, error: 'Missing or invalid token expiration' }
    }

    const now = Math.floor(Date.now() / 1000)
    const isExpired = payload.exp < now
    if (isExpired && !options?.ignoreExpiration) {
      return { valid: false, error: 'Token has expired' }
    }

    return {
      valid: true,
      payload,
      kid: header.kid || 'v1',
      expired: isExpired,
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { valid: false, error: `Token verification failed: ${msg}` }
  }
}
