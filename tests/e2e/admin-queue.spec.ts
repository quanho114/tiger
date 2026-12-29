import { test, expect } from '../fixtures/admin-e2e'

// Mock Data
const mockAdminDashboardPayload = {
  data: {
    pending_orders_count: 2,
    preparing_orders_count: 1,
    delivering_orders_count: 1,
    active_tables_count: 2,
    settings: {
      accepting_orders: true,
      accepting_dine_in_orders: true,
      accepting_delivery_orders: true,
      booking_enabled: true,
      version: 1,
    },
    recent_pending_orders: [
      {
        id: 'ord-001',
        code: 'DIN-260919-001',
        order_type: 'dine_in',
        status: 'pending',
        payment_status: 'unpaid',
        total_vnd: 450000,
        item_count: 2,
        table_name_snapshot: 'Bàn 01 - Sân Vườn',
        customer_name: null,
        customer_phone: null,
        created_at: new Date().toISOString(),
        version: 1,
      },
      {
        id: 'ord-002',
        code: 'DEL-260919-002',
        order_type: 'delivery',
        status: 'pending',
        payment_status: 'unpaid',
        total_vnd: 250000,
        item_count: 1,
        table_name_snapshot: null,
        customer_name: 'Nguyễn Văn A',
        customer_phone: '0901234567',
        created_at: new Date().toISOString(),
        version: 1,
      },
    ],
  },
}

const mockOrdersListPayload = {
  data: { total: 2, items: [
    {
      id: 'ord-001',
      code: 'DIN-260919-001',
      order_type: 'dine_in',
      status: 'pending',
      payment_status: 'unpaid',
      total_vnd: 450000,
      item_count: 2,
      table_name_snapshot: 'Bàn 01 - Sân Vườn',
      customer_name: null,
      customer_phone: null,
      created_at: new Date().toISOString(),
      version: 1,
    },
    {
      id: 'ord-002',
      code: 'DEL-260919-002',
      order_type: 'delivery',
      status: 'confirmed',
      payment_status: 'paid',
      total_vnd: 250000,
      item_count: 1,
      table_name_snapshot: null,
      customer_name: 'Nguyễn Văn A',
      customer_phone: '0901234567',
      created_at: new Date().toISOString(),
      version: 2,
    },
  ] },
}

const mockOrderDetailPayload = {
  data: {
    order: {
      id: 'ord-001',
      code: 'DIN-260919-001',
      order_type: 'dine_in',
      status: 'pending',
      payment_status: 'unpaid',
      subtotal_vnd: 450000,
      shipping_fee_vnd: 0,
      total_vnd: 450000,
      customer_name: null,
      customer_phone: null,
      delivery_address: null,
      table_name_snapshot: 'Bàn 01 - Sân Vườn',
      customer_note: 'Cho ít ớt',
      internal_note: 'Bàn quen của quản lý',
      version: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    items: [
      {
        id: 'item-row-1',
        menu_item_id: 'dish-1',
        item_name: 'Sườn nướng sốt cay',
        item_name_snapshot: 'Sườn nướng sốt cay',
        name_snapshot: 'Sườn nướng sốt cay',
        unit_price_vnd: 250000,
        price_vnd: 250000,
        quantity: 1,
        line_total_vnd: 250000,
        subtotal_vnd: 250000,
        note: 'Cay vừa',
        customer_note: 'Cay vừa',
      },
      {
        id: 'item-row-2',
        menu_item_id: 'dish-2',
        item_name: 'Lẩu bò nhúng dấm',
        item_name_snapshot: 'Lẩu bò nhúng dấm',
        name_snapshot: 'Lẩu bò nhúng dấm',
        unit_price_vnd: 200000,
        price_vnd: 200000,
        quantity: 1,
        line_total_vnd: 200000,
        subtotal_vnd: 200000,
        note: '',
        customer_note: '',
      },
    ],
    status_history: [
      {
        id: 'hist-1',
        from_status: null,
        to_status: 'pending',
        reason: 'Khách tạo đơn tại bàn',
        created_at: new Date().toISOString(),
        actor_name: 'Khách hàng',
      },
    ],
    timeline: [
      {
        id: 'hist-1',
        from_status: null,
        to_status: 'pending',
        reason: 'Khách tạo đơn tại bàn',
        created_at: new Date().toISOString(),
        actor_name: 'Khách hàng',
      },
    ],
  },
}

const mockTablesPayload = {
  data: [
    {
      id: 'tbl-1',
      code: 'T01',
      name: 'Bàn 01',
      active: true,
      area_name: 'Sân Vườn',
      current_visit_id: 'vis-1',
      active_qr_token: 'valid-hmac-qr-token-demo',
      visit_opened_at: new Date().toISOString(),
      unpaid_orders_count: 1,
      unpaid_total_vnd: 450000,
      version: 2,
    },
    {
      id: 'tbl-2',
      code: 'T02',
      name: 'Bàn 02',
      active: true,
      area_name: 'Phòng Lạnh',
      current_visit_id: null,
      active_qr_token: null,
      visit_opened_at: null,
      unpaid_orders_count: 0,
      unpaid_total_vnd: 0,
      version: 1,
    },
  ],
}

const mockSettingsPayload = {
  data: {
    accepting_orders: true,
    accepting_dine_in_orders: true,
    accepting_delivery_orders: true,
    booking_enabled: true,
    version: 1,
  },
}

const mockMenuItemsPayload = {
  data: [
    {
      id: 'dish-1',
      name: 'Sườn nướng sốt cay',
      description: 'Sườn heo tươi ướp sốt cay đặc biệt',
      price_vnd: 250000,
      available: true,
      allow_dine_in: true,
      allow_delivery: true,
    },
    {
      id: 'dish-2',
      name: 'Lẩu bò nhúng dấm',
      description: 'Nước lẩu chua thanh kèm bắp bò hoa',
      price_vnd: 200000,
      available: false,
      allow_dine_in: true,
      allow_delivery: false,
    },
  ],
}

test.describe('Tiger 345 Admin Queue, Tables, & Operations E2E (Task T08, Invariants V11, V24)', () => {
  test.beforeEach(async ({ page }) => {
    // Inject mock session into localStorage to simulate logged-in admin state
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

    // Mock Supabase Auth / User call and Admin Profile query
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
          display_name: 'Tổng Quản Lý',
        }),
      })
    })

    for (const endpoint of ['categories', 'settings/hours', 'settings/closures', 'seating-areas', 'delivery-zones', 'audit', 'invoices', 'reservations']) {
      await page.route(`**/functions/v1/admin-api/${endpoint}*`, route =>
        route.fulfill({ json: { data: { items: [] } } }))
    }
    await page.route('**/functions/v1/admin-api/concierge/feedback*', route =>
      route.fulfill({ json: { data: { data: [] } } }))

    // Route admin-api endpoints
    await page.route('**/functions/v1/admin-api/dashboard*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockAdminDashboardPayload),
      })
    })

    await page.route(/\/functions\/v1\/admin-api\/orders/, async (route) => {
      const url = route.request().url()
      if (url.includes('/orders/ord-001')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockOrderDetailPayload),
        })
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockOrdersListPayload),
        })
      }
    })

    await page.route('**/functions/v1/admin-api/tables*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockTablesPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/settings', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSettingsPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/menu-items*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockMenuItemsPayload),
      })
    })
  })

  test('Admin Layout Isolation: Public Header, Footer, CartDrawer, and ContactHub are NOT rendered', async ({
    page,
  }) => {
    await page.goto('/admin')

    // Admin UI is visible
    await expect(page.getByRole('heading', { name: /Tổng quan vận hành/i })).toBeVisible()

    // Public chrome must NOT be rendered
    await expect(page.locator('header.site-header, .customer-header')).toHaveCount(0)
    await expect(page.locator('footer.site-footer, .customer-footer')).toHaveCount(0)
    await expect(page.locator('[data-testid="contact-hub"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="cart-drawer"]')).toHaveCount(0)
  })

  test('Admin Dashboard renders metrics and the orders that need work', async ({
    page,
  }) => {
    await page.goto('/admin')

    await expect(page.getByText('Đơn chờ', { exact: true })).toBeVisible()
    await expect(page.getByText('Đơn chờ', { exact: true }).locator('..').getByText('2', { exact: true })).toBeVisible()
    await expect(page.getByText('Đang chế biến', { exact: true })).toBeVisible()
    await expect(page.getByText('Bàn đang phục vụ')).toBeVisible()
    await expect(page.getByText('DIN-260919-001')).toBeVisible()
    await expect(page.getByText('Bàn 01 - Sân Vườn')).toBeVisible()
    const queue = page.getByRole('list', { name: 'Đơn cần xử lý' })
    await expect(queue.getByRole('listitem').filter({ hasText: 'DIN-260919-001' }).getByRole('button', { name: 'Nhận đơn' })).toBeEnabled()
    await expect(queue.getByRole('listitem').filter({ hasText: 'DEL-260919-002' }).getByRole('button', { name: 'Chuyển bếp' })).toBeEnabled()
  })

  test('Admin Orders Queue displays orders, filters by type/status, and opens Order Detail Modal', async ({
    page,
  }) => {
    await page.goto('/admin/orders')

    await expect(page.getByRole('heading', { name: /hàng đợi đơn hàng/i })).toBeVisible()
    await expect(page.getByText('DIN-260919-001')).toBeVisible()
    await expect(page.getByText('DEL-260919-002')).toBeVisible()

    const status = page.getByRole('group', { name: 'Trạng thái đơn' })
    await expect(status.getByRole('button', { name: 'Cần làm' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByText('Lọc thêm', { exact: true }).click()
    const channel = page.getByRole('group', { name: 'Kênh bán' })
    await channel.getByRole('button', { name: 'Giao hàng' }).click()
    await expect(channel.getByRole('button', { name: 'Giao hàng' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/type=delivery/)
    await page.getByRole('group', { name: 'Trạng thái khác' }).getByRole('button', { name: 'Từ chối', exact: true }).click()
    await expect(page).toHaveURL(/status=rejected/)
    await channel.getByRole('button', { name: 'Tất cả' }).click()
    await status.getByRole('button', { name: 'Cần làm' }).click()
    await expect(page).toHaveURL('/admin/orders')

    // Click "Chi tiết" or row to open Order Detail modal
    await page.getByRole('button', { name: 'Chi tiết', exact: true }).first().click()

    // Modal is opened
    await expect(page.getByRole('heading', { name: /Chi tiết Đơn hàng.*DIN-260919-001/i })).toBeVisible()
    await expect(page.getByText('Sườn nướng sốt cay')).toBeVisible()
    await expect(page.getByText('Lẩu bò nhúng dấm')).toBeVisible()
    await expect(page.locator('textarea').first()).toHaveValue('Bàn quen của quản lý')

    // State transition action buttons for pending order
    await expect(page.getByRole('button', { name: /tiếp nhận đơn/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /từ chối đơn/i })).toBeVisible()

    // Close modal
    await page.getByRole('button', { name: 'Đóng chi tiết đơn hàng', exact: true }).click()
    await expect(page.getByRole('heading', { name: /Chi tiết Đơn hàng.*DIN-260919-001/i })).not.toBeVisible()
  })

  test('Admin order-note conflict preserves the draft and displays the latest saved version', async ({ page }) => {
    const orderId = '00000000-0000-4000-8000-000000000101'
    const order = { ...mockOrderDetailPayload.data.order, id: orderId }
    let attempts = 0

    await page.route(`**/functions/v1/admin-api/orders/${orderId}`, route =>
      route.fulfill({ json: { data: { ...mockOrderDetailPayload.data, order } } }))
    await page.route(`**/functions/v1/admin-api/orders/${orderId}/note`, async route => {
      expect(route.request().method()).toBe('PATCH')
      const body = route.request().postDataJSON()
      expect(body).toEqual({ internal_note: 'Bếp chuẩn bị phần riêng', expected_version: order.version })
      if (++attempts === 1) {
        order.internal_note = 'Quản lý đã xác nhận dị ứng'
        order.version++
        return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Đơn đã thay đổi' } } })
      }

      order.internal_note = body.internal_note
      order.version++
      return route.fulfill({ json: { data: order } })
    })

    await page.goto(`/admin/orders?orderId=${orderId}`)
    const dialog = page.getByRole('dialog', { name: /Chi tiết đơn hàng/i })
    const note = dialog.getByRole('textbox', { name: /Ghi chú nội bộ/i })
    await expect(note).toHaveValue('Bàn quen của quản lý')
    await note.fill('Bếp chuẩn bị phần riêng')
    const save = dialog.getByRole('button', { name: 'Lưu ghi chú' })
    await save.click()
    await expect(dialog.getByRole('alert')).toContainText('Đối chiếu ghi chú')
    await expect(dialog.getByText('Quản lý đã xác nhận dị ứng')).toBeVisible()
    await expect(note).toHaveValue('Bếp chuẩn bị phần riêng')
    await save.click()
    await expect(dialog).toContainText('Đã lưu ghi chú nội bộ thành công')
    await expect(dialog.getByText('Quản lý đã xác nhận dị ứng')).toHaveCount(0)
    expect(attempts).toBe(2)
  })

  test('Admin creates an order at a newly opened table and keeps the selected portion price', async ({ page }) => {
    const table = { id: 'table-new', code: 'B02', name: 'Bàn 02', active: true, version: 7, current_visit_id: null as string | null }
    let opened = 0
    let created = 0
    await page.route('**/functions/v1/admin-api/tables', route =>
      route.fulfill({ json: { data: { items: [table] } } }))
    await page.route('**/functions/v1/admin-api/tables/table-new/visits', route => {
      expect(route.request().method()).toBe('POST')
      expect(route.request().postDataJSON()).toEqual({ expected_table_version: 7 })
      opened += 1
      table.current_visit_id = 'visit-new'
      return route.fulfill({ status: 201, json: { data: { id: 'visit-new', status: 'open' } } })
    })
    await page.route('**/functions/v1/admin-api/menu-items?*', route => route.fulfill({
      json: { data: { total: 1, items: [{
        id: 'range-dish', category_id: 'grill', category_name: 'Món nướng', name: 'Gà nướng',
        pricing_mode: 'range', price_vnd: 280000, price_min: 280000, price_max: 300000,
        allow_dine_in: true, allow_delivery: false,
      }] } },
    }))
    await page.route(/\/functions\/v1\/admin-api\/orders$/, route => {
      expect(route.request().method()).toBe('POST')
      expect(route.request().postDataJSON()).toMatchObject({
        order_type: 'dine_in',
        table_id: 'table-new',
        items: [{ menu_item_id: 'range-dish', quantity: 1, unit_price_vnd: 300000 }],
      })
      expect(route.request().headers()['idempotency-key']).toBeTruthy()
      created += 1
      return route.fulfill({ status: 201, json: { data: { receipt: { id: 'ord-001' } } } })
    })

    await page.goto('/admin/orders?action=new')
    const form = page.getByRole('dialog', { name: /tạo đơn/i })
    await form.getByRole('button', { name: '300.000đ', exact: true }).click()
    await expect(form.getByRole('spinbutton', { name: 'Số lượng Gà nướng' })).toHaveValue('1')
    await form.getByRole('button', { name: 'Tại bàn', exact: true }).click()
    await expect(form.getByRole('spinbutton', { name: 'Số lượng Gà nướng' })).toHaveValue('1')
    await form.getByRole('button', { name: /Mở B02/ }).click()
    await expect(form.getByRole('combobox', { name: 'Bàn đang phục vụ' })).toHaveValue('table-new')
    const submit = form.getByRole('button', { name: 'Gửi đơn hàng' })
    await expect(submit).toBeInViewport()
    await submit.click()
    await expect(page.getByRole('dialog', { name: /Chi tiết đơn hàng.*DIN-260919-001/i })).toBeVisible()
    expect(opened).toBe(1)
    expect(created).toBe(1)
  })

  for (const type of ['delivery', 'takeaway'] as const) {
    test(`Admin creates a ${type} order and recovers an uncertain request after reload`, async ({ page }) => {
      await page.route('**/functions/v1/admin-api/tables', route =>
        route.fulfill({ json: { data: { items: [] } } }))
      await page.route('**/functions/v1/admin-api/delivery-zones', route => route.fulfill({
        json: { data: { items: [{ id: 'zone-1', name: 'Nội thành', fee_vnd: 20000, active: true }] } },
      }))
      await page.route('**/functions/v1/admin-api/menu-items?*', route => route.fulfill({
        json: { data: { total: 1, items: [mockMenuItemsPayload.data[0]] } },
      }))

      let attempts = 0
      let firstKey: string | undefined
      await page.route(/\/functions\/v1\/admin-api\/orders$/, route => {
        expect(route.request().method()).toBe('POST')
        expect(route.request().postDataJSON()).toEqual({
          order_type: type,
          customer_name: 'Khách kiểm thử',
          customer_phone: '0901234567',
          note: '',
          items: [{ menu_item_id: 'dish-1', quantity: 1, unit_price_vnd: 250000 }],
          ...(type === 'delivery'
            ? { delivery_zone_id: 'zone-1', address: '10 Đường Kiểm Thử' }
            : { pickup_time: '18:30' }),
        })
        const key = route.request().headers()['idempotency-key']
        expect(key).toBeTruthy()
        if (++attempts === 1) {
          firstKey = key
          return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Tạm thời mất kết nối' } } })
        }
        expect(key).toBe(firstKey)
        return route.fulfill({ status: 201, json: { data: { receipt: { id: 'ord-001' } } } })
      })

      await page.goto(`/admin/orders?action=new&createType=${type}`)
      const form = page.getByRole('dialog', { name: /Tạo đơn hàng/i })
      await form.getByRole('spinbutton', { name: 'Số lượng Sườn nướng sốt cay' }).fill('1')
      await form.getByLabel('Tên khách').fill('Khách kiểm thử')
      await form.getByLabel('Số điện thoại').fill('090 123 4567')
      if (type === 'delivery') {
        await form.getByLabel('Khu vực giao').selectOption('zone-1')
        await form.getByLabel('Địa chỉ', { exact: true }).fill('10 Đường Kiểm Thử')
        await expect(form.getByText('270.000 đ', { exact: true })).toBeInViewport()
      } else {
        await form.getByLabel(/Giờ hẹn lấy món/).fill('18:30')
        await expect(form.getByText('250.000 đ', { exact: true })).toBeInViewport()
      }
      await form.getByRole('button', { name: 'Gửi đơn hàng' }).click()
      await expect(form.getByRole('alert')).toContainText('Tạm thời mất kết nối')
      await page.reload()
      const retry = form.getByRole('button', { name: /kiểm tra \/ thử lại yêu cầu/i })
      await expect(retry).toBeInViewport()
      await retry.click()
      await expect(page.getByRole('dialog', { name: /Chi tiết đơn hàng.*DIN-260919-001/i })).toBeVisible()
      expect(attempts).toBe(2)
    })
  }

  test('Admin Tables page renders occupancy, allows viewing QR link, and enforces payment check before closing', async ({
    page,
  }) => {
    await page.goto('/admin/tables')

    await expect(page.getByText('Quản lý Bàn & Mã QR')).toBeVisible()
    await expect(page.getByText('Bàn 01')).toBeVisible()
    await expect(page.getByRole('article', { name: 'Bàn 01', exact: true }).getByText('Có khách', { exact: true })).toBeVisible()

    // An unpaid table offers payment only; closing happens after settlement, inside the visit dialog.
    await expect(page.getByText(/Chưa trả/)).toBeVisible()
    await expect(page.getByRole('button', { name: /Đóng/ })).toHaveCount(0)

    // Click QR button to view generated QR capability link
    await page.getByRole('button', { name: 'Tùy chọn Bàn 01' }).click()
    await page.getByRole('button', { name: 'Xem mã QR', exact: true }).click()
    const qr = page.getByRole('dialog', { name: 'Mã QR / Liên kết gọi món (Bàn 01)' })
    await expect(qr.getByText(/valid-hmac-qr-token-demo/)).toBeVisible()

    // Close modal
    await qr.getByRole('button', { name: 'Đóng', exact: true }).click()
  })

  test('Admin Settings page displays operational controls and menu item availability switches', async ({
    page,
  }) => {
    await page.goto('/admin/settings')

    await expect(page.getByRole('heading', { name: /cài đặt & cấu hình quán/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /chế độ vận hành & tiếp nhận đơn hàng|công tắc hoạt động quán/i })).toBeVisible()

    // Switch to Menu Content Tab
    await page.getByRole('button', { name: /thực đơn & danh mục/i }).click()

    // Menu items
    await expect(page.getByText('Sườn nướng sốt cay')).toBeVisible()
    await expect(page.getByText('● Còn món')).toBeVisible()
    await expect(page.getByText('Lẩu bò nhúng dấm')).toBeVisible()
    await expect(page.getByText('○ Hết món')).toBeVisible()
  })
})
