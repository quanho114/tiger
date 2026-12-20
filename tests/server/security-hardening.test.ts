import { afterEach, describe, expect, it, vi } from 'vitest'
import crypto from 'node:crypto'
import type pg from 'pg'
import { CustomerProfilePatchSchema } from '../../supabase/functions/_shared/contracts/customer.ts'
import {
  escapeIlikePattern,
  getClientIp,
  parseJsonBody,
  parseSafeOffset,
  parseTimestampUuidCursor,
} from '../../supabase/functions/_shared/request.ts'
import {
  createSignedToken,
  decryptSecret,
  encryptSecret,
  timingSafeEqualString,
  verifySignedToken,
} from '../../supabase/functions/_shared/crypto.ts'
import { signingSecret } from '../../supabase/functions/_shared/environment.ts'
import { requireAdminRole } from '../../supabase/functions/_shared/auth.ts'
import { authorizeCron } from '../../supabase/functions/_shared/cron-auth.ts'
import { isTrustedTestEnvironment } from '../../supabase/functions/_shared/schedule.ts'
import {
  isPublicAddress,
  validateProviderBaseUrl,
} from '../../supabase/functions/_shared/concierge/provider-url.ts'
import { withConciergeTurnLease } from '../../supabase/functions/_shared/concierge/turn-lease.ts'
import { redactObject, redactPii } from '../../supabase/functions/_shared/concierge/redact.ts'
import { ConciergeLlmOrchestrator } from '../../supabase/functions/_shared/concierge/llm.ts'
import { handleFinancialRoutes } from '../../supabase/functions/admin-api/financial-handlers.ts'
import { handleContentRoutes } from '../../supabase/functions/admin-api/content-handlers.ts'

describe('Backend Security Hardening Regressions', () => {
  const savedNodeEnv = process.env.NODE_ENV
  const savedEnv = process.env.ENVIRONMENT

  afterEach(() => {
    vi.restoreAllMocks()
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = savedNodeEnv
    if (savedEnv === undefined) delete process.env.ENVIRONMENT
    else process.env.ENVIRONMENT = savedEnv
  })

  it('aborts chunked request streams exceeding 64KB even without Content-Length header', async () => {
    const chunk = new Uint8Array(24 * 1024).fill(65)
    let pulls = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        controller.enqueue(chunk)
        if (pulls >= 10) controller.close()
      },
    })

    const req = new Request('http://localhost/test', {
      method: 'POST',
      body: stream,
      // @ts-expect-error Node fetch duplex option for ReadableStream body
      duplex: 'half',
    })

    await expect(parseJsonBody(req)).rejects.toThrow(/64KB/)
    expect(pulls).toBeLessThanOrEqual(4)
  })

  it('validates strict IP syntax and prevents loopback/leftmost XFF spoofing in production', () => {
    expect(getClientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '999.999.999.999' } }))).toBe(
      '0.0.0.0'
    )
    expect(getClientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '..' } }))).toBe('0.0.0.0')

    process.env.NODE_ENV = 'production'
    delete process.env.ENVIRONMENT

    expect(
      getClientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '127.0.0.1' } }))
    ).toBe('0.0.0.0')
    expect(
      getClientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '::1' } }))
    ).toBe('0.0.0.0')
    expect(
      getClientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.42' } }))
    ).toBe('203.0.113.42')
    expect(
      getClientIp(
        new Request('http://x/', {
          headers: {
            'cf-connecting-ip': '198.51.100.7',
            'x-forwarded-for': '1.1.1.1, 203.0.113.42',
          },
        })
      )
    ).toBe('198.51.100.7')
  })

  it('rejects dangerous schemes in CustomerProfilePatchSchema.avatar_url', () => {
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'javascript:alert(1)' }).success).toBe(false)
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'data:text/html,<script>alert(1)</script>' }).success).toBe(false)
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'http://evil.example.com/a.png' }).success).toBe(false)
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'https://user:pass@example.com/a.png' }).success).toBe(false)
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'https://images.example.com/avatar.webp' }).success).toBe(true)
    expect(CustomerProfilePatchSchema.safeParse({ avatar_url: 'http://127.0.0.1:54321/storage/v1/object/public/a.png' }).success).toBe(true)
  })

  it('fails closed on blank HMAC signing secrets and unsupported token algorithms', () => {
    expect(() => createSignedToken({ sub: '1' }, '   ')).toThrow(/Missing signing secret/)
    const valid = createSignedToken({ sub: '1' }, 'super-secret-signing-key')
    expect(verifySignedToken(valid, '')).toEqual({ valid: false, error: 'Missing signing secret' })
  })

  it('authorizes cron endpoints with fixed-length digest comparison and blocks non-cron paths', () => {
    const okReq = new Request('http://localhost/retention/run', {
      method: 'POST',
      headers: { 'x-cron-secret': 'cron-secret-value' },
    })
    expect(authorizeCron(okReq, '/retention/run', 'cron-secret-value')).toBe(true)
    expect(authorizeCron(okReq, '/retention/run', 'short')).toBe(false)
    expect(authorizeCron(okReq, '/retention/run', '')).toBe(false)
    expect(() => authorizeCron(okReq, '/orders', 'cron-secret-value')).toThrow(/Cron credentials/)
  })

  it('sends Gemini API key in x-goog-api-key header and never in URL query string', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Xin chào quý khách!' }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4, totalTokenCount: 9 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const orchestrator = new ConciergeLlmOrchestrator({
      provider: 'gemini',
      apiKey: 'AIzaTestDoNotLeakInUrl12345',
      model: 'gemini-2.0-flash',
    })

    const result = await orchestrator.orchestrateTurn('Xin chào')
    expect(result.reply_text).toBe('Xin chào quý khách!')
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]
    expect(String(calledUrl)).not.toContain('AIzaTestDoNotLeakInUrl12345')
    expect(String(calledUrl)).not.toContain('key=')
    const headers = new Headers(calledInit?.headers)
    expect(headers.get('x-goog-api-key')).toBe('AIzaTestDoNotLeakInUrl12345')
  })

  it('enforces admin RBAC hierarchy via requireAdminRole (H1)', () => {
    expect(() =>
      requireAdminRole({ role: 'admin', userId: 'u1', adminRole: 'owner' }, ['owner'])
    ).not.toThrow()
    expect(() =>
      requireAdminRole({ role: 'admin', userId: 'u2', adminRole: 'staff' }, ['owner'])
    ).toThrow(/không đủ quyền/i)
    expect(() =>
      requireAdminRole({ role: 'admin', userId: 'u3', adminRole: 'manager' }, ['owner'])
    ).toThrow(/không đủ quyền/i)
    expect(() =>
      requireAdminRole({ role: 'admin', userId: 'u4' }, ['owner'])
    ).toThrow(/không đủ quyền/i)
  })

  it('keeps financial reports inside the manager/owner authorization boundary', async () => {
    const query = vi.fn()
    const pool = { query } as unknown as pg.Pool
    const request = new Request('http://localhost/admin-api/reports?range=today')

    await expect(
      handleFinancialRoutes(
        request,
        '/reports',
        { role: 'admin', userId: 'staff-user', adminRole: 'staff' },
        pool,
        'req-security-test',
      ),
    ).rejects.toThrow(/không đủ quyền/i)
    expect(query).not.toHaveBeenCalled()
  })

  it('blocks staff from mutating catalog and restaurant configuration', async () => {
    const query = vi.fn()
    const pool = { query, connect: vi.fn() } as unknown as pg.Pool
    const request = new Request('http://localhost/admin-api/categories', { method: 'POST' })

    await expect(
      handleContentRoutes(
        request,
        '/categories',
        { role: 'admin', userId: 'staff-user', adminRole: 'staff' },
        pool,
        {} as never,
        'req-security-test',
      ),
    ).rejects.toThrow(/không đủ quyền/i)
    expect(query).not.toHaveBeenCalled()
  })

  it('encrypts and decrypts secrets at rest with AES-256-GCM while tolerating legacy plaintext (H2)', () => {
    const sampleKey = 'test-provider-' + 'secret-123456'
    const encrypted = encryptSecret(sampleKey)
    expect(encrypted.startsWith('enc:v1:')).toBe(true)
    expect(encrypted).not.toContain(sampleKey)
    expect(decryptSecret(encrypted)).toBe(sampleKey)
    expect(decryptSecret('legacy-plaintext-key')).toBe('legacy-plaintext-key')
  })

  it('ignores spoofable x-real-ip in production unless TRUSTED_PROXY_HEADER is configured (H3)', () => {
    process.env.NODE_ENV = 'production'
    delete process.env.ENVIRONMENT
    delete process.env.TRUSTED_PROXY_HEADER

    const req = new Request('http://x/', {
      headers: {
        'x-real-ip': '198.51.100.99',
        'x-forwarded-for': '203.0.113.10, 198.51.100.5',
      },
    })
    expect(getClientIp(req)).toBe('198.51.100.5')
  })

  it('acquires and releases Concierge turn leases without holding a pg.PoolClient connection (H5)', async () => {
    const connect = vi.fn()
    const query = vi.fn(async (sql: string) => {
      const acquired = sql.includes('RETURNING session_key')
      return { rows: acquired ? [{ session_key: 'sess-1' }] : [], rowCount: acquired ? 1 : 0 }
    })
    const fakePool = { query, connect } as unknown as pg.Pool

    const out = await withConciergeTurnLease(fakePool, 'sess-1', async () => 'done')
    expect(out).toBe('done')
    expect(connect).not.toHaveBeenCalled()
    expect(query).toHaveBeenCalledTimes(2)
    expect(query.mock.calls[0][0]).toContain('INSERT INTO public.concierge_turn_leases')
    expect(query.mock.calls[1][0]).toContain('DELETE FROM public.concierge_turn_leases')

    const busyPool = { query: vi.fn(async () => ({ rows: [], rowCount: 0 })), connect } as unknown as pg.Pool
    await expect(withConciergeTurnLease(busyPool, 'sess-1', async () => 'nope')).rejects.toThrow(
      /STATE_CONFLICT/
    )
  })

  it('rejects tokens missing exp or with exp=0 and separates production signing keys (M4)', () => {
    const secret = 'test-hmac-secret-key'
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'v1' })).toString('base64url')
    for (const badPayload of [{ sub: '1' }, { sub: '1', exp: 0 }]) {
      const payload = Buffer.from(JSON.stringify(badPayload)).toString('base64url')
      const sig = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
      expect(verifySignedToken(`${header}.${payload}.${sig}`, secret)).toEqual({
        valid: false,
        error: 'Missing or invalid token expiration',
      })
    }

    process.env.NODE_ENV = 'production'
    delete process.env.ENVIRONMENT
    const savedQuote = process.env.QUOTE_SECRET
    delete process.env.QUOTE_SECRET
    try {
      expect(() => signingSecret('QUOTE_SECRET', 'local-default')).toThrow(
        /Missing required server configuration: QUOTE_SECRET/
      )
    } finally {
      if (savedQuote !== undefined) process.env.QUOTE_SECRET = savedQuote
    }
  })

  it('blocks non-443 provider HTTPS ports and special IPv6 ranges (M8)', () => {
    expect(() => validateProviderBaseUrl('https://api.openai.com:8443/v1')).toThrow(/INVALID_PROVIDER_URL/)
    expect(validateProviderBaseUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1')
    expect(isPublicAddress('2002:7f00:0001::1')).toBe(false)
    expect(isPublicAddress('2001:0000:4136:e378::1')).toBe(false)
    expect(isPublicAddress('2001:db8::1')).toBe(false)
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true)
  })

  it('disables X-Test-Now clock override unconditionally in production (L1)', () => {
    process.env.NODE_ENV = 'production'
    const savedFlag = process.env.ENABLE_TEST_CLOCK
    process.env.ENABLE_TEST_CLOCK = 'true'
    try {
      expect(isTrustedTestEnvironment()).toBe(false)
    } finally {
      if (savedFlag === undefined) delete process.env.ENABLE_TEST_CLOCK
      else process.env.ENABLE_TEST_CLOCK = savedFlag
    }
  })

  it('escapes ILIKE wildcards, bounds offsets, validates cursors, and compares hashes in constant time (L3)', () => {
    expect(escapeIlikePattern('50%_off\\deal')).toBe('50\\%\\_off\\\\deal')
    expect(parseSafeOffset('100')).toBe(100)
    expect(() => parseSafeOffset('999999')).toThrow(/offset/i)
    expect(() => parseSafeOffset('-1')).toThrow(/offset/i)

    const validCursor = Buffer.from(
      '2026-12-10T10:00:00.000Z|11111111-1111-4111-8111-111111111111'
    ).toString('base64')
    expect(parseTimestampUuidCursor(validCursor)).toEqual({
      timestamp: '2026-12-10T10:00:00.000Z',
      id: '11111111-1111-4111-8111-111111111111',
    })
    expect(parseTimestampUuidCursor(Buffer.from('bad-ts|not-a-uuid').toString('base64'))).toBeNull()

    expect(timingSafeEqualString('abcdef', 'abcdef')).toBe(true)
    expect(timingSafeEqualString('abcdef', 'abcdeg')).toBe(false)
    expect(timingSafeEqualString('abc', 'abcdef')).toBe(false)
  })

  it('redacts capability tokens, provider API keys, and sensitive object keys (L4)', () => {
    const sample = [
      'cap=csc_' + '0123456789abcdef'.repeat(2),
      'ticket=cct_' + '0123456789abcdef'.repeat(2),
      'openai=sk-' + 'proj-12345678901234567890',
      'gemini=AI' + 'zaSyA1234567890123456789012345',
    ].join(' ')
    const redacted = redactPii(sample)
    expect(redacted).not.toContain('csc_0123')
    expect(redacted).not.toContain('cct_0123')
    expect(redacted).not.toContain('sk-proj-')
    expect(redacted).not.toContain('AIza')

    const redactedObj = redactObject({
      api_key: 'secret-1',
      session_capability: 'csc_abc',
      visit_capability: 'tok',
      claim_secret: 'claim',
      safe: 'visible',
    })
    expect(redactedObj).toEqual({
      api_key: '[REDACTED_SECRET]',
      session_capability: '[REDACTED_SECRET]',
      visit_capability: '[REDACTED_SECRET]',
      claim_secret: '[REDACTED_SECRET]',
      safe: 'visible',
    })
  })
})
