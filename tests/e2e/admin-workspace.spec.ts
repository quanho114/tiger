import { test, expect } from '../fixtures/admin-e2e'
import type { Page } from '@playwright/test'

const user = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@example.test',
  role: 'authenticated',
  aud: 'authenticated',
  user_metadata: {},
  app_metadata: {},
}

async function seedAdminSession(page: Page) {
  await page.addInitScript(mockUser => {
    localStorage.setItem('tiger345_auth_token', JSON.stringify({
      access_token: 'mock-access', refresh_token: 'mock-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: mockUser,
    }))
  }, user)
}

test.beforeEach(async ({ page }) => {
  await page.route('**/auth/v1/user*', route => route.fulfill({ json: user }))
  await page.route('**/rest/v1/admin_profiles*', route => route.fulfill({
    json: [{ user_id: user.id, active: true, display_name: 'Quản trị thử nghiệm' }],
  }))
  await page.route('**/functions/v1/public-api/**', route => route.fulfill({ json: { data: { categories: [], items: [] } } }))
})

test('signs in from a protected deep link and navigates with touch controls', async ({ page }) => {
  let attempts = 0
  await page.route('**/auth/v1/token?*', route => {
    attempts += 1
    if (attempts === 1) return route.fulfill({ status: 400, json: { message: 'Invalid login credentials' } })
    expect(route.request().postDataJSON()).toMatchObject({ email: user.email, password: ' mock password ' })
    return route.fulfill({ json: {
      access_token: 'mock-admin-access', refresh_token: 'mock-admin-refresh',
      token_type: 'bearer', expires_in: 3600, user,
    } })
  })
  await page.route('**/auth/v1/logout*', route => route.fulfill({ status: 204 }))
  const searched: string[] = []
  await page.route(/\/functions\/v1\/admin-api\/orders(?:\?.*)?$/, route => {
    searched.push(new URL(route.request().url()).searchParams.get('search') ?? '')
    return route.fulfill({ json: { data: { items: [], total: 0 } } })
  })
  await page.route('**/functions/v1/admin-api/concierge/knowledge/profiles/coverage', route => route.fulfill({
    json: { data: { published: 0, ready: 0, partial: 0, empty: 0, kitchenVerified: 0, mealRolePct: 0, items: [] } },
  }))
  await page.route('**/functions/v1/admin-api/menu-items*', route => route.fulfill({ json: { data: { items: [] } } }))

  await page.goto('/admin/orders?status=pending')
  await expect(page).toHaveURL('/admin/login')
  await page.getByLabel('Email Quản trị viên').fill(user.email)
  const password = page.getByLabel('Mật khẩu', { exact: true })
  await password.fill(' mock password ')
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Ẩn mật khẩu' }).click()
  await expect(password).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Đăng nhập Hệ thống' }).click()
  await expect(page.getByRole('alert')).toContainText('Email hoặc mật khẩu không chính xác.')
  await page.getByRole('button', { name: 'Đăng nhập Hệ thống' }).click()
  await expect(page).toHaveURL('/admin/orders?status=pending')

  const dock = page.getByRole('navigation', { name: 'Điều hướng quản trị' })
  await expect(dock.getByRole('link', { name: 'Đơn hàng' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Tìm đơn hàng', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Từ khóa tìm đơn hàng' }).fill('TG-102')
  await page.getByRole('button', { name: 'Tìm', exact: true }).click()
  await expect(page).toHaveURL(/status=pending.*q=TG-102/)
  await expect.poll(() => searched.includes('TG-102')).toBe(true)
  await page.getByRole('button', { name: 'Tìm đơn hàng', exact: true }).click()
  await expect(page.getByRole('searchbox', { name: 'Từ khóa tìm đơn hàng' })).toHaveValue('TG-102')
  await page.getByRole('button', { name: 'Đóng tìm kiếm', exact: true }).click()

  await dock.getByRole('button', { name: 'Mở menu quản trị' }).click()
  const drawer = page.getByRole('dialog', { name: 'Menu quản trị' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByRole('link', { name: 'Cài đặt' })).toBeVisible()
  await drawer.getByRole('link', { name: 'Menu Intelligence' }).click()
  await expect(page).toHaveURL('/admin/menu-intelligence')
  await expect(page.getByRole('heading', { name: /Menu Intelligence/, level: 1 })).toBeVisible()
  await expect(page.getByText('Món đã đăng', { exact: true })).toBeVisible()
  await expect(page.getByText(/\bNaN\b/)).toHaveCount(0)
  await expect(drawer).toHaveCount(0)
  await dock.getByRole('button', { name: 'Mở menu quản trị' }).click()
  await expect(drawer.getByRole('link', { name: 'Menu Intelligence' })).toHaveAttribute('aria-current', 'page')
  await expect(drawer.getByRole('link', { name: 'Thực đơn', exact: true })).not.toHaveAttribute('aria-current')
  await drawer.getByRole('button', { name: 'Đóng menu quản trị' }).click()

  await page.getByRole('button', { name: 'Menu tài khoản quản trị' }).click()
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page).toHaveURL('/admin/login')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('dashboard retries a failed load and reports a failed quick confirmation before retrying', async ({ page }) => {
  await seedAdminSession(page)
  let loadingFailure = true
  let confirmed = false
  let submissions = 0
  await page.route(/\/admin-api\/orders\?/, route => {
    if (loadingFailure) return route.fulfill({ status: 503, json: { error: { message: 'Đơn hàng tạm ngưng' } } })
    return route.fulfill({ json: { data: { items: [{
      id: 'quick-order', code: 'TG-QUICK', order_type: 'dine_in', table_name_snapshot: 'Bàn 12',
      status: confirmed ? 'confirmed' : 'pending', payment_status: 'unpaid',
      total_vnd: 120000, item_count: 2, version: confirmed ? 5 : 4, created_at: new Date().toISOString(),
    }] } } })
  })
  for (const path of ['tables', 'reservations', 'invoices']) {
    await page.route(new RegExp(`/admin-api/${path}(?:\\?.*)?$`), route => route.fulfill({
      json: { data: { items: [] } },
    }))
  }
  await page.route(/\/admin-api\/orders\/quick-order\/transition$/, route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ target_status: 'confirmed', expected_version: 4 })
    submissions += 1
    if (submissions === 1) return route.fulfill({
      status: 503, json: { error: { code: 'MOCK_FAILURE', message: 'Chưa thể nhận đơn thử nghiệm' } },
    })
    confirmed = true
    return route.fulfill({ json: { data: { status: 'confirmed', version: 5 } } })
  })

  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Không thể kết nối máy chủ' })).toBeVisible()
  loadingFailure = false
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect(page.getByRole('heading', { name: /Tổng quan vận hành/ })).toBeVisible()
  await page.getByRole('button', { name: 'Nhận đơn', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Chưa thể nhận đơn thử nghiệm')
  await page.getByRole('button', { name: 'Nhận đơn', exact: true }).click()
  await expect(page.getByText('Đã nhận · Chờ bếp', { exact: true })).toBeVisible()
  expect(submissions).toBe(2)
})

test('backs off when the server rate-limits admin reads and recovers after Retry-After', async ({ page }) => {
  await seedAdminSession(page)
  let limited = true
  let observedRequests = 0
  await page.route(/\/admin-api\/dashboard$/, route => {
    observedRequests += 1
    if (!limited) return route.fallback()
    return route.fulfill({
      status: 429, headers: { 'Retry-After': '2', 'Access-Control-Expose-Headers': 'Retry-After' },
      json: { error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu' } },
    })
  })
  for (const path of ['orders', 'tables', 'reservations', 'invoices']) {
    await page.route(new RegExp(`/admin-api/${path}(?:\\?.*)?$`), route => route.fulfill({
      json: { data: { items: [] } },
    }))
  }

  await page.goto('/admin')
  const warning = page.getByText('Máy chủ đang giới hạn số yêu cầu.', { exact: false })
  await expect(warning).toBeVisible()
  await expect(page.getByRole('button', { name: 'Thử lại' })).toBeDisabled()
  limited = false
  await expect(warning).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /Tổng quan vận hành/ })).toBeVisible()
  expect(observedRequests).toBeGreaterThan(2)
})

test('refreshes an admin session rejected by the server and reloads the dashboard', async ({ page }) => {
  await seedAdminSession(page)
  let refreshes = 0
  let rejected = 0
  await page.route('**/auth/v1/token?grant_type=refresh_token', route => {
    refreshes += 1
    return route.fulfill({ json: {
      access_token: 'rotated-mock-access',
      refresh_token: 'rotated-mock-refresh',
      token_type: 'bearer', expires_in: 3600, user,
    } })
  })
  await page.route(/\/admin-api\/dashboard$/, route => {
    if (route.request().headers().authorization === 'Bearer rotated-mock-access') {
      return route.fallback()
    }
    rejected += 1
    return route.fulfill({ status: 401, json: { error: { code: 'AUTH_REQUIRED' } } })
  })
  for (const path of ['orders', 'tables', 'reservations', 'invoices']) {
    await page.route(new RegExp(`/admin-api/${path}(?:\\?.*)?$`), route => route.fulfill({
      json: { data: { items: [] } },
    }))
  }

  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: /Tổng quan vận hành/ })).toBeVisible()
  expect(rejected).toBeGreaterThan(0)
  expect(refreshes).toBe(1)
  await expect(page).toHaveURL('/admin')
})

test('returns to login once when the previous admin session cannot be renewed', async ({ page }) => {
  await seedAdminSession(page)
  let refreshes = 0
  let signedIn = false
  await page.route('**/auth/v1/token?*', route => {
    if (new URL(route.request().url()).searchParams.get('grant_type') === 'refresh_token') {
      refreshes += 1
      return route.fulfill({
        status: 400, json: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
      })
    }
    signedIn = true
    return route.fulfill({ json: {
      access_token: 'new-mock-access', refresh_token: 'new-mock-refresh',
      token_type: 'bearer', expires_in: 3600, user,
    } })
  })
  await page.route('**/auth/v1/logout*', route => {
    expect(new URL(route.request().url()).searchParams.get('scope')).toBe('local')
    return route.fulfill({ status: 204 })
  })
  await page.route(/\/admin-api\/dashboard$/, route => signedIn
    ? route.fallback()
    : route.fulfill({ status: 401, json: { error: { code: 'AUTH_REQUIRED' } } }))
  await page.route(/\/admin-api\/orders\?/, route => route.fulfill({
    json: { data: { items: [], total: 0 } },
  }))

  await page.goto('/admin/orders?status=pending')
  await expect(page).toHaveURL('/admin/login')
  await expect(page.getByLabel('Email Quản trị viên')).toBeVisible()
  expect(refreshes).toBe(1)
  await page.getByLabel('Email Quản trị viên').fill(user.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('mock-password')
  await page.getByRole('button', { name: 'Đăng nhập Hệ thống' }).click()
  await expect(page).toHaveURL('/admin/orders?status=pending')
  expect(refreshes).toBe(1)
})
