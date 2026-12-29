import { test, expect } from '@playwright/test'

// Mock Data
const mockReservationReceipt = {
  data: {
    id: 'resv-e2e-001',
    code: 'RES-20260920-ABCD',
    status: 'pending',
    customer_name: 'Nguyễn Văn A',
    customer_phone: '0901234567',
    starts_at: '2026-09-20T11:30:00.000Z',
    ends_at: '2026-09-20T13:30:00.000Z',
    guest_count: 4,
    seating_area_id: '20000000-0000-0000-0000-000000000003',
    area_name_snapshot: 'Phòng VIP Riêng Tư',
    note: 'Bàn kỷ niệm gia đình',
    created_at: new Date().toISOString(),
    version: 1,
  },
}

const mockAdminReservationList = {
  data: {
    items: [
      {
        id: 'resv-e2e-001',
        code: 'RES-20260920-ABCD',
        status: 'pending',
        customer_name: 'Nguyễn Văn A',
        customer_phone: '0901234567',
        starts_at: '2026-09-20T11:30:00.000Z',
        ends_at: '2026-09-20T13:30:00.000Z',
        guest_count: 4,
        seating_area_id: '20000000-0000-0000-0000-000000000003',
        area_name_snapshot: 'Phòng VIP Riêng Tư',
        note: 'Bàn kỷ niệm gia đình',
        internal_note: '',
        contact_outcome: null as string | null,
        contacted_at: null as string | null,
        customer_user_id: null as string | null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        version: 1,
      },
    ],
    next_cursor: null,
  },
}

test.describe('Tiger 345 Public & Admin Reservation E2E (Task T12, Invariants V13, V15, V16, V24)', () => {
  test('Public customer reservation submission displays honest pending receipt without leaking PII to storage', async ({ page }) => {
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
    const startsAt = new Date(`${tomorrow}T18:30:00+07:00`).toISOString()
    const area = { id: mockReservationReceipt.data.seating_area_id, code: 'vip', name: 'Phòng VIP Riêng Tư' }
    await page.route('**/functions/v1/public-api/settings*', route => route.fulfill({
      json: { data: { name: 'Tiger 345', business_hours: [], seating_areas: [area] } },
    }))

    let submitted = 0
    await page.route('**/functions/v1/public-api/reservations', async (route) => {
      submitted++
      expect(route.request().headers()['idempotency-key']).toBeTruthy()
      expect(route.request().postDataJSON()).toMatchObject({
        customer_name: 'Nguyễn Văn A',
        customer_phone: '0901234567',
        starts_at: startsAt,
        guest_count: 5,
        seating_area_id: area.id,
        note: 'Bàn kỷ niệm gia đình',
      })
      await route.fulfill({
        json: { data: { ...mockReservationReceipt.data, starts_at: startsAt, guest_count: 5,
          ends_at: new Date(Date.parse(startsAt) + 7_200_000).toISOString() } },
      })
    })

    await page.goto('/reservations')
    await expect(page.getByRole('heading', { level: 1, name: 'Đặt bàn', exact: true })).toBeVisible()
    await page.getByRole('button', { name: /^Mai / }).click()
    await page.getByRole('button', { name: 'Tối', exact: true }).click()
    await page.getByRole('button', { name: '18:30', exact: true }).click()
    await page.getByRole('button', { name: 'Tăng số khách' }).click()
    await page.getByRole('button', { name: /^Tiếp tục · 18:30 tối mai/ }).click()
    await expect(page.getByText(/18:30 · 5 khách/)).toBeVisible()
    await page.getByRole('button', { name: area.name }).click()
    await page.getByLabel('Họ và tên').fill('Nguyễn Văn A')
    await page.getByLabel('Số điện thoại').fill('0901234567')
    await page.getByLabel('Ghi chú').fill('Bàn kỷ niệm gia đình')

    await page.getByRole('button', { name: 'Sửa', exact: true }).click()
    await expect(page.getByLabel('Ngày dùng bữa')).toHaveValue(tomorrow)
    await expect(page.getByRole('button', { name: '18:30', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: /^Tiếp tục · 18:30 tối mai/ }).click()
    await expect(page.getByRole('button', { name: area.name })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('Ghi chú')).toHaveValue('Bàn kỷ niệm gia đình')
    expect(submitted).toBe(0)
    await page.getByRole('button', { name: 'Gửi yêu cầu đặt bàn' }).click()

    // A request is pending until the restaurant confirms it.
    await expect(page.getByRole('heading', { name: 'Đã nhận yêu cầu đặt bàn' })).toBeVisible()
    expect(submitted).toBe(1)
    await expect(page.getByText('Chờ nhà hàng xác nhận')).toBeVisible()
    await expect(page.getByText('RES-20260920-ABCD')).toBeVisible()
    await expect(page.getByText('Nguyễn Văn A · 0901234567')).toBeVisible()
    await expect(page.getByText(area.name)).toBeVisible()

    // Invariant V13: Verify customer phone and name are NOT leaked to localStorage or sessionStorage
    const localStorageData = await page.evaluate(() => JSON.stringify(window.localStorage))
    const sessionStorageData = await page.evaluate(() => JSON.stringify(window.sessionStorage))

    expect(localStorageData).not.toContain('0901234567')
    expect(sessionStorageData).not.toContain('0901234567')
    expect(localStorageData).not.toContain('Nguyễn Văn A')
    expect(sessionStorageData).not.toContain('Nguyễn Văn A')
  })

  test('Admin can view reservation queue, transition status, and record contact outcome', async ({ page }) => {
    // Inject mock session
    await page.addInitScript(() => {
      const mockSession = {
        access_token: 'mock-admin-bearer-token-e2e',
        refresh_token: 'mock-refresh-token',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: '00000000-0000-0000-0000-000000000001',
          email: 'admin@tiger345.com',
          role: 'authenticated',
        },
      }
      window.localStorage.setItem('tiger345_admin_auth_token', JSON.stringify(mockSession))
    })

    await page.route('**/auth/v1/user*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-0000-0000-000000000001',
          email: 'admin@tiger345.com',
          role: 'authenticated',
        }),
      })
    })

    await page.route('**/rest/v1/admin_profiles*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user_id: '00000000-0000-0000-0000-000000000001',
          active: true,
          display_name: 'Admin Tiger',
        }),
      })
    })

    let currentResv = { ...mockAdminReservationList.data.items[0] }

    // Mock admin reservations list
    await page.route('**/functions/v1/admin-api/reservations?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            items: [currentResv],
            next_cursor: null,
          },
        }),
      })
    })

    await page.route('**/functions/v1/admin-api/reservations', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            items: [currentResv],
            next_cursor: null,
          },
        }),
      })
    })

    // Mock single reservation detail
    await page.route('**/functions/v1/admin-api/reservations/resv-e2e-001', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: currentResv,
        }),
      })
    })

    // Mock transition
    await page.route('**/functions/v1/admin-api/reservations/resv-e2e-001/transition', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}')
      currentResv = {
        ...currentResv,
        status: body.target_status,
        version: currentResv.version + 1,
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: currentResv,
        }),
      })
    })

    // Mock contact outcome update
    await page.route('**/functions/v1/admin-api/reservations/resv-e2e-001/contact', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}')
      currentResv = {
        ...currentResv,
        contact_outcome: body.outcome,
        contacted_at: new Date().toISOString(),
        version: currentResv.version + 1,
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: currentResv,
        }),
      })
    })

    await page.goto('/admin/reservations')

    // Verify reservation table
    await expect(page.getByRole('heading', { name: /Quản lý Đặt bàn/ })).toBeVisible()
    await expect(page.locator('text=RES-20260920-ABCD')).toBeVisible()
    await expect(page.locator('text=Nguyễn Văn A')).toBeVisible()

    // Click Chi tiết to open modal
    await page.click('button:has-text("Chi tiết")')

    // Verify modal opened
    await expect(page.locator('h3:has-text("RES-20260920-ABCD")')).toBeVisible()

    // Transition to confirmed
    await page.click('button:has-text("Xác nhận đặt bàn")')
    await expect(page.locator('text=Đã chuyển trạng thái sang "Đã xác nhận"')).toBeVisible()

    // Record contact outcome
    await page.fill('input[placeholder*="Đã gọi xác nhận"]', 'Đã gọi xác nhận 4 người lớn')
    await page.click('button:has-text("Lưu liên hệ")')
    await expect(page.locator('text=Đã cập nhật kết quả liên hệ')).toBeVisible()
  })
})
