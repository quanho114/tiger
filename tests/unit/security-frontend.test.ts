import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearSensitiveClientStorage,
  sanitizeExternalHttpsUrl,
  sanitizePhoneHref,
  sanitizeSafeImageUrl,
} from '@/shared/lib/security'
import { getSiteInfo } from '@/features/restaurant/site'
import { safeAdminReturnTo, safeReturnTo } from '@/features/auth'
import { generateClaimSecret } from '@/features/ordering/claims/claimStorage'
import { downloadCsv } from '@/features/admin/utils/downloadCsv'
import { apiClient } from '@/shared/lib/api/client'

describe('Frontend Security Controls — URL Sanitization, Redirects, CSPRNG & Sign-Out Purge', () => {
  beforeEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  it('blocks dangerous protocols and credentials in external and image URLs', () => {
    expect(sanitizeExternalHttpsUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeExternalHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(sanitizeExternalHttpsUrl('http://zalo.me/0900000000')).toBe('')
    expect(sanitizeExternalHttpsUrl('https://user:pass@zalo.me/0900000000')).toBe('')
    expect(sanitizeExternalHttpsUrl('https://zalo.me/0902809929')).toBe('https://zalo.me/0902809929')

    expect(sanitizeSafeImageUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeSafeImageUrl('//evil.example.com/x.png')).toBeNull()
    expect(sanitizeSafeImageUrl('/images/../secret.png')).toBeNull()
    expect(sanitizeSafeImageUrl('/images/hero/dish.png')).toBe('/images/hero/dish.png')
    expect(sanitizeSafeImageUrl('https://images.unsplash.com/photo-1')).toBe('https://images.unsplash.com/photo-1')

    expect(sanitizePhoneHref('javascript:alert(1)')).toBe('')
    expect(sanitizePhoneHref('0902 809 929')).toBe('tel:0902809929')
  })

  it('strips unsafe URLs in getSiteInfo before rendering links', () => {
    const site = getSiteInfo({
      name: 'Tiger 345',
      phone: 'javascript:alert(1)',
      zalo: 'javascript:alert(1)',
      facebook: 'data:text/html,evil',
      maps_url: 'http://insecure.example.com/map',
      address: 'Đường Số 1, Vĩnh An',
      timezone: 'Asia/Ho_Chi_Minh',
      accepting_orders: true,
      accepting_dine_in_orders: true,
      accepting_delivery_orders: true,
      booking_enabled: true,
      min_delivery_order_vnd: 0,
      reservation_policy: {
        min_notice_minutes: 30,
        max_days_ahead: 30,
        duration_minutes: 120,
        cancel_notice_minutes: 60,
        no_show_grace_minutes: 15,
      },
      business_hours: [],
      business_closures: [],
      delivery_zones: [],
      seating_areas: [],
    })

    expect(site.phoneHref).toBe('')
    expect(site.zalo).toBe('')
    expect(site.facebook).toBe('')
    expect(site.mapsUrl).toBe('')
  })

  it('blocks encoded open-redirect bypasses and restricts admin returnTo to /admin', () => {
    expect(safeReturnTo('/%2fevil.com')).toBe('/')
    expect(safeReturnTo('/%5cevil.com')).toBe('/')
    expect(safeReturnTo('/menu/%2e%2e/evil')).toBe('/')

    expect(safeAdminReturnTo('//evil.com')).toBe('/admin')
    expect(safeAdminReturnTo('/menu')).toBe('/admin')
    expect(safeAdminReturnTo('/admin/orders')).toBe('/admin/orders')
  })

  it('purges sensitive checkout PII, claim secrets, and concierge tickets on sign-out', () => {
    sessionStorage.setItem('tiger_pending_checkout_delivery', '{"phone":"0900000000"}')
    sessionStorage.setItem('tiger_claim_order_123', 'secret')
    sessionStorage.setItem('tiger_claim_idemp_abc', 'secret')
    sessionStorage.setItem('tiger_pending_claims', '[{"orderId":"123"}]')
    sessionStorage.setItem('tiger_auth_pending_return_to', '/account')
    sessionStorage.setItem('tiger_table_session_v1', '{"visit_capability":"tok"}')
    sessionStorage.setItem('tiger-concierge-claim-ticket', '{"ticket":"cct_abc"}')
    sessionStorage.setItem('tiger-admin-pending-order:u1', '{"items":[]}')
    localStorage.setItem('custom_claim_slot', JSON.stringify({ ticket: 'cct_' + 'a'.repeat(64) }))
    localStorage.setItem('unrelated_ui_pref', 'keep')

    clearSensitiveClientStorage()

    expect(sessionStorage.getItem('tiger_pending_checkout_delivery')).toBeNull()
    expect(sessionStorage.getItem('tiger_claim_order_123')).toBeNull()
    expect(sessionStorage.getItem('tiger_claim_idemp_abc')).toBeNull()
    expect(sessionStorage.getItem('tiger_pending_claims')).toBeNull()
    expect(sessionStorage.getItem('tiger_auth_pending_return_to')).toBeNull()
    expect(sessionStorage.getItem('tiger_table_session_v1')).toBeNull()
    expect(sessionStorage.getItem('tiger-concierge-claim-ticket')).toBeNull()
    expect(sessionStorage.getItem('tiger-admin-pending-order:u1')).toBeNull()
    expect(localStorage.getItem('custom_claim_slot')).toBeNull()
    expect(localStorage.getItem('unrelated_ui_pref')).toBe('keep')
  })

  it('keeps pending data in the other area when signing out', () => {
    const order = 'tiger-admin-pending-order:u1'
    const table = 'tiger_table_session_v1'
    sessionStorage.setItem(order, 'draft')
    sessionStorage.setItem(table, 'visit')
    clearSensitiveClientStorage('admin')
    expect(sessionStorage.getItem(order)).toBeNull()
    expect(sessionStorage.getItem(table)).toBe('visit')
    sessionStorage.setItem(order, 'draft')
    clearSensitiveClientStorage('customer')
    expect(sessionStorage.getItem(order)).toBe('draft')
    expect(sessionStorage.getItem(table)).toBeNull()
    sessionStorage.removeItem(order)
  })

  it('neutralizes CSV formula injection including leading whitespace and newlines', async () => {
    let capturedBlob: Blob | null = null
    const origCreateObjectURL = URL.createObjectURL
    const origRevokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = ((blob: Blob) => {
      capturedBlob = blob
      return 'blob:test'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = () => {}
    try {
      downloadCsv('test.csv', [[' =1+1', '\n+cmd', '\t@SUM(A1)', 'normal']])
      expect(capturedBlob).not.toBeNull()
      const csvText = await capturedBlob!.text()
      expect(csvText).toContain(`"' =1+1"`)
      expect(csvText).toContain(`"'\n+cmd"`)
      expect(csvText).toContain(`"'\t@SUM(A1)"`)
      expect(csvText).toContain(`"normal"`)
    } finally {
      URL.createObjectURL = origCreateObjectURL
      URL.revokeObjectURL = origRevokeObjectURL
    }
  })

  it('generates 64-hex-character CSPRNG claim secrets', () => {
    const s1 = generateClaimSecret()
    const s2 = generateClaimSecret()
    expect(s1).toMatch(/^[0-9a-f]{64}$/)
    expect(s2).toMatch(/^[0-9a-f]{64}$/)
    expect(s1).not.toBe(s2)
  })

  it('does not send bearer tokens to an absolute URL outside the configured API origin', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await expect(apiClient('https://attacker.example/collect')).rejects.toThrow(/Invalid API endpoint origin/i)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
