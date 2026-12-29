import { test, expect } from '../fixtures/admin-e2e'

const mockSettingsPayload = {
  data: {
    id: 1,
    name: 'Tiger 345 Demo',
    phone: '0901234567',
    address: '345 Đường 30 Tháng 4, Cần Thơ',
    timezone: 'Asia/Ho_Chi_Minh',
    accepting_orders: true,
    accepting_dine_in_orders: true,
    accepting_delivery_orders: true,
    booking_enabled: true,
    min_delivery_order_vnd: 50000,
    reservation_min_notice_minutes: 120,
    reservation_max_days_ahead: 30,
    reservation_duration_minutes: 120,
    reservation_cancel_notice_minutes: 60,
    reservation_no_show_grace_minutes: 15,
    version: 1,
  },
}

const mockCategoriesPayload = {
  data: {
    items: [
      {
        id: 'cat-01',
        name: 'Món Nướng Đặc Sản',
        slug: 'mon-nuong-dac-san',
        sort_order: 1,
        active: true,
        item_count: 5,
        version: 1,
      },
      {
        id: 'cat-02',
        name: 'Lẩu Đồng Quê',
        slug: 'lau-dong-que',
        sort_order: 2,
        active: true,
        item_count: 3,
        version: 1,
      },
    ],
  },
}

const mockMenuItemsPayload = {
  data: {
    items: [
      {
        id: 'dish-01',
        category_id: 'cat-01',
        category_name: 'Món Nướng Đặc Sản',
        name: 'Sườn Nướng Tiger',
        slug: 'suon-nuong-tiger',
        description: 'Sườn sốt cay đậm vị miền Tây',
        price_vnd: 250000,
        image_path: null,
        published: true,
        available: true,
        allow_dine_in: true,
        allow_delivery: true,
        featured_rank: 1,
        version: 1,
      },
      {
        id: 'dish-02',
        category_id: 'cat-02',
        category_name: 'Lẩu Đồng Quê',
        name: 'Lẩu Cua Đồng',
        slug: 'lau-cua-dong',
        description: 'Nước dùng thanh ngọt rau muống đồng',
        price_vnd: 350000,
        image_path: null,
        published: true,
        available: false,
        allow_dine_in: true,
        allow_delivery: false,
        featured_rank: null,
        version: 2,
      },
    ],
  },
}

const mockHoursPayload = {
  data: {
    items: [
      {
        id: 'hour-01',
        weekday: 1,
        service_type: 'restaurant',
        open_time: '10:00:00',
        close_time: '22:30:00',
        active: true,
      },
      {
        id: 'hour-02',
        weekday: 1,
        service_type: 'delivery',
        open_time: '10:30:00',
        close_time: '21:30:00',
        active: true,
      },
    ],
  },
}

const mockClosuresPayload = {
  data: {
    items: [
      {
        id: 'close-01',
        date: '2026-12-31',
        service_type: 'all',
        reason: 'Nghỉ bảo trì cuối năm',
      },
    ],
  },
}

const mockSeatingAreasPayload = {
  data: {
    items: [
      {
        id: 'area-01',
        code: 'SAN-VUON',
        name: 'Khu Vực Sân Vườn Thoáng Mát',
        sort_order: 1,
        active: true,
        version: 1,
      },
      {
        id: 'area-02',
        code: 'PHONG-LANH',
        name: 'Phòng VIP Máy Lạnh',
        sort_order: 2,
        active: true,
        version: 1,
      },
    ],
  },
}

const mockDeliveryZonesPayload = {
  data: {
    items: [
      {
        id: 'zone-01',
        name: 'Quận Ninh Kiều (Nội Thành)',
        description: 'Giao nhanh 30 phút',
        fee_vnd: 15000,
        free_threshold_vnd: 250000,
        sort_order: 1,
        active: true,
        version: 1,
      },
    ],
  },
}

const mockFeedbacksPayload = {
  data: {
    items: [
      {
        id: 'fb-01',
        proposal_id: 'prop-12345678',
        proposal_version: 1,
        rating: 'perfect',
        feedback_text: 'Thực đơn gợi ý rất hợp khẩu vị gia đình',
        status: 'NEW',
        admin_notes: null,
        created_at: new Date().toISOString(),
      },
    ],
  },
}

const mockAuditLogsPayload = {
  data: {
    items: [
      {
        id: 'audit-01',
        admin_id: '00000000-0000-0000-0000-000000000001',
        admin_name: 'Quản Trị Viên',
        actor_kind: 'admin',
        action: 'replace_business_hours',
        entity_type: 'restaurant_settings',
        entity_id: '1',
        metadata: { hours_count: 2, new_version: 2 },
        created_at: new Date().toISOString(),
      },
    ],
  },
}

const mockTablesPayload = {
  data: {
    items: [
      {
        id: 'tbl-01',
        code: 'B01',
        name: 'Bàn Sân Vườn 01',
        area_id: 'area-01',
        area_name: 'Khu Vực Sân Vườn Thoáng Mát',
        sort_order: 1,
        active: true,
        version: 1,
        current_visit_id: null,
        active_qr_token: 'valid-qr-token-demo',
      },
    ],
  },
}

test.describe('Tiger 345 Admin Content, Settings, Storage & QR E2E (Task T13, Invariants V17, V07, V24)', () => {
  test.beforeEach(async ({ page }) => {
    // Inject mock session into localStorage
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

    // Mock Supabase Auth & Admin Profile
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
        body: JSON.stringify([
          {
            user_id: '00000000-0000-0000-0000-000000000001',
            role: 'owner',
            active: true,
            display_name: 'Quản Trị Viên',
          },
        ]),
      })
    })

    // Mock Admin API Endpoints
    await page.route('**/functions/v1/admin-api/settings/hours*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockHoursPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/settings/closures*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockClosuresPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/settings', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSettingsPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/categories*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockCategoriesPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/menu-items*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockMenuItemsPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/seating-areas*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSeatingAreasPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/delivery-zones*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockDeliveryZonesPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/concierge/feedback*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockFeedbacksPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/audit*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockAuditLogsPayload),
      })
    })

    await page.route('**/functions/v1/admin-api/tables*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockTablesPayload),
      })
    })
  })

  test('1. Loads Admin Settings Page with full navigation tabs and version badge', async ({ page }) => {
    const paths: string[] = []
    page.on('request', request => {
      const [, path] = new URL(request.url()).pathname.split('/admin-api')
      if (path && path !== '/dashboard') paths.push(path)
    })
    await page.goto('/admin/settings')

    // Expect header & version
    await expect(page.getByRole('heading', { name: /Cài Đặt & Cấu Hình Quán/i })).toBeVisible()
    await expect(page.getByText('v1')).toBeVisible()

    // Expect all 4 tab buttons
    await expect(page.getByRole('button', { name: /Vận Hành & Giờ Mở Cửa/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Thực Đơn & Danh Mục/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Khu Vực & Phí Vận Chuyển/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Phản Hồi & Nhật Ký/i })).toBeVisible()
    expect([...new Set(paths)].sort()).toEqual(['/settings', '/settings/closures', '/settings/hours'])
  })

  test('2. Switches between settings tabs and displays corresponding content', async ({ page }) => {
    await page.goto('/admin/settings')

    // Tab 2: Menu & Categories
    await page.getByRole('button', { name: /Thực Đơn & Danh Mục/i }).click()
    await expect(page.getByRole('cell', { name: 'Món Nướng Đặc Sản' })).toBeVisible()
    await expect(page.getByText('Sườn Nướng Tiger')).toBeVisible()
    await expect(page.getByText(/250\.000/)).toBeVisible()

    // Tab 3: Areas & Zones
    await page.getByRole('button', { name: /Khu Vực & Phí Vận Chuyển/i }).click()
    await expect(page.getByText('Khu Vực Sân Vườn Thoáng Mát')).toBeVisible()
    await expect(page.getByText('Quận Ninh Kiều (Nội Thành)')).toBeVisible()
    await expect(page.getByText(/15\.000/)).toBeVisible()

    // Tab 4: Feedback & Audit Logs
    await page.getByRole('button', { name: /Phản Hồi & Nhật Ký/i }).click()
    await expect(page.getByText(/Thực đơn gợi ý rất hợp khẩu vị gia đình/i)).toBeVisible()
    await expect(page.getByText('replace_business_hours')).toBeVisible()
  })

  test('3. Tables Management: Displays table QR action and opens rotate confirmation', async ({ page }) => {
    await page.goto('/admin/tables')

    await expect(page.getByRole('heading', { name: /Quản lý Bàn & Mã QR/i })).toBeVisible()
    await expect(page.getByText('Bàn Sân Vườn 01')).toBeVisible()

    // Verify QR actions exist
    await page.getByRole('button', { name: /^Tùy chọn/ }).click()
    const rotateButton = page.getByRole('button', { name: /Đổi mã QR/i })
    await expect(rotateButton).toBeVisible()
    await rotateButton.click()

    // Modal confirmation opens
    const dialog = page.getByRole('dialog', { name: /Đổi mã QR/i })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/thẻ bàn cũ sẽ hết hiệu lực ngay/i)).toBeVisible()
  })
  test('saves operating settings, hours and closures with successive versions', async ({ page }) => {
    let settings = { ...mockSettingsPayload.data }
    await page.route(/\/admin-api\/settings$/, async route => {
      if (route.request().method() === 'PATCH') {
        const { expected_version, ...patch } = route.request().postDataJSON()
        expect(expected_version).toBe(settings.version)
        expect(patch.accepting_orders).toBe(false)
        settings = { ...settings, ...patch, version: settings.version + 1 }
      }
      await route.fulfill({ json: { data: settings } })
    })

    let hours = structuredClone(mockHoursPayload.data.items)
    await page.route(/\/admin-api\/settings\/hours$/, async route => {
      if (route.request().method() !== 'PUT') return route.fulfill({ json: { data: { items: hours } } })
      const payload = route.request().postDataJSON()
      expect(payload.expected_settings_version).toBe(2)
      expect(payload.hours).toContainEqual({
        weekday: 2, service_type: 'restaurant', open_time: '10:00', close_time: '22:00', active: true,
      })
      hours = payload.hours
      settings.version += 1
      await route.fulfill({ json: { data: { new_settings_version: settings.version } } })
    })

    let closures = structuredClone(mockClosuresPayload.data.items)
    await page.route(/\/admin-api\/settings\/closures$/, async route => {
      if (route.request().method() !== 'PUT') return route.fulfill({ json: { data: { items: closures } } })
      const payload = route.request().postDataJSON()
      expect(payload.expected_settings_version).toBe(3)
      expect(payload.closures).toContainEqual({ date: '2030-05-17', service_type: 'all', reason: 'Nghỉ kiểm tra' })
      closures = payload.closures
      settings.version += 1
      await route.fulfill({ json: { data: { new_settings_version: settings.version } } })
    })

    await page.goto('/admin/settings')
    const orders = page.getByRole('checkbox', { name: /Nhận đơn hàng chung/ })
    await orders.uncheck()
    await page.getByRole('button', { name: 'Lưu Cài Đặt Vận Hành' }).click()
    await expect(page.getByText('Đã lưu cấu hình hoạt động.')).toBeVisible()
    await expect(page.getByText('v2', { exact: true })).toBeVisible()

    await page.getByLabel('Thứ trong tuần').selectOption('2')
    await page.getByRole('button', { name: 'Thêm Khung Giờ' }).click()
    await page.getByRole('button', { name: 'Lưu Lịch Hoạt Động' }).click()
    await expect(page.getByText('Đã lưu giờ phục vụ.')).toBeVisible()
    await expect(page.getByText('v3', { exact: true })).toBeVisible()

    await page.getByLabel('Ngày đóng cửa').fill('2030-05-17')
    await page.getByLabel('Lý do nghỉ').fill('Nghỉ kiểm tra')
    await page.getByRole('button', { name: 'Thêm Ngày Nghỉ' }).click()
    await page.getByRole('button', { name: 'Lưu Danh Sách Nghỉ' }).click()
    await expect(page.getByText('Đã lưu ngày nghỉ.')).toBeVisible()
    await page.reload()
    await expect(orders).toBeVisible()
    await expect(orders).not.toBeChecked()
    await expect(page.getByText('Nghỉ kiểm tra')).toBeVisible()
  })

  test('protects a stale settings draft until the user explicitly reloads', async ({ page }) => {
    let version = 1
    await page.route(/\/admin-api\/settings$/, async route => {
      if (route.request().method() === 'PATCH') {
        expect(route.request().postDataJSON().expected_version).toBe(1)
        version = 2
        return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Đã có phiên bản mới' } } })
      }
      await route.fulfill({ json: { data: { ...mockSettingsPayload.data, version } } })
    })
    await page.goto('/admin/settings')
    const phone = page.getByLabel('Số điện thoại hotline')
    const save = page.getByRole('button', { name: 'Lưu Cài Đặt Vận Hành' })
    await phone.fill('0901234560')
    await save.click()
    await expect(page.getByRole('alert')).toContainText('Cài đặt đã thay đổi.')
    await expect(phone).toHaveValue('0901234560')
    await expect(save).toBeDisabled()
    await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
    await expect(page.getByText('v2', { exact: true })).toBeVisible()
    await expect(phone).toHaveValue(mockSettingsPayload.data.phone)
    await expect(save).toBeEnabled()
  })

  test('shows a failed schedule load without enabling a destructive empty replacement', async ({ page }) => {
    await page.route('**/functions/v1/admin-api/settings/hours', route => route.fulfill({
      status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Tạm thời không tải được' } },
    }))
    await page.goto('/admin/settings')
    await expect(page.getByRole('alert')).toContainText('Chưa tải được giờ phục vụ')
    await expect(page.getByRole('button', { name: 'Lưu Lịch Hoạt Động' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Lưu Cài Đặt Vận Hành' })).toBeEnabled()
  })

  test('creates, updates and removes seating and delivery zones', async ({ page }) => {
    for (const collection of ['seating-areas', 'delivery-zones']) {
      const isArea = collection === 'seating-areas'
      const items = isArea ? [...mockSeatingAreasPayload.data.items] : [...mockDeliveryZonesPayload.data.items]
      await page.route(new RegExp(`/admin-api/${collection}(?:/new-id)?$`), async route => {
        const request = route.request()
        if (request.method() === 'GET') return route.fulfill({ json: { data: { items } } })
        if (request.method() === 'POST') {
          const payload = request.postDataJSON()
          expect(payload).toMatchObject(isArea
            ? { code: 'SAN-THUONG', name: 'Sân thượng' }
            : { name: 'Vĩnh An', fee_vnd: 12500, free_threshold_vnd: 0 })
          const item = { ...payload, id: 'new-id', version: 1 }
          items.push(item)
          return route.fulfill({ status: 201, json: { data: item } })
        }
        expect(new URL(request.url()).pathname).toMatch(/\/new-id$/)
        if (request.method() === 'PATCH') {
          const { expected_version, ...payload } = request.postDataJSON()
          expect(expected_version).toBe(1)
          expect(payload.name).toBe(isArea ? 'Sân thượng mới' : 'Vĩnh An mới')
          const item = { ...payload, id: 'new-id', version: 2 }
          items[items.findIndex(entry => entry.id === item.id)] = item
          return route.fulfill({ json: { data: item } })
        }
        expect(request.method()).toBe('DELETE')
        items.splice(items.findIndex(item => item.id === 'new-id'), 1)
        return route.fulfill({ json: { data: { id: 'new-id' } } })
      })
    }

    await page.goto('/admin/settings')
    await page.getByRole('button', { name: 'Khu vực & Phí vận chuyển' }).click()
    const dialog = page.getByRole('dialog')
    await page.getByRole('button', { name: 'Thêm Khu Vực', exact: true }).click()
    await dialog.getByLabel('Mã khu vực (Code)').fill('san-thuong')
    await dialog.getByLabel('Tên hiển thị khu vực').fill('Sân thượng')
    await dialog.getByRole('button', { name: 'Lưu Khu Vực' }).click()
    await page.getByRole('button', { name: 'Sửa Sân thượng', exact: true }).click()
    await dialog.getByLabel('Tên hiển thị khu vực').fill('Sân thượng mới')
    await dialog.getByRole('button', { name: 'Lưu Khu Vực' }).click()
    page.once('dialog', confirmation => confirmation.accept())
    await page.getByRole('button', { name: 'Xóa Sân thượng mới' }).click()
    await expect(page.getByRole('heading', { name: 'Sân thượng mới' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Thêm Khu Vực Ship' }).click()
    await dialog.getByLabel('Tên khu vực ship').fill('Vĩnh An')
    await dialog.getByLabel('Phí giao hàng (VNĐ)').fill('12500')
    await dialog.getByLabel('Miễn ship từ (VNĐ)').fill('0')
    await dialog.getByRole('button', { name: 'Lưu Vùng Giao' }).click()
    await page.getByRole('button', { name: 'Sửa Vĩnh An', exact: true }).click()
    await expect(dialog.getByLabel('Miễn ship từ (VNĐ)')).toHaveValue('0')
    await dialog.getByLabel('Tên khu vực ship').fill('Vĩnh An mới')
    await dialog.getByRole('button', { name: 'Lưu Vùng Giao' }).click()
    page.once('dialog', confirmation => confirmation.accept())
    await page.getByRole('button', { name: 'Xóa Vĩnh An mới' }).click()
    await expect(page.getByRole('heading', { name: 'Vĩnh An mới' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  })

  test('reviews a customer note and filters the audit history', async ({ page }) => {
    let feedback = mockFeedbacksPayload.data.items[0]
    await page.route(/\/admin-api\/concierge\/feedback$/, route => route.fulfill({
      json: { data: { items: [feedback] } },
    }))
    await page.route(/\/admin-api\/feedback\/concierge\/fb-01$/, route => {
      expect(route.request().method()).toBe('PATCH')
      const patch = route.request().postDataJSON()
      expect(patch).toEqual({ status: 'REVIEWED', admin_notes: 'Đã ghi nhận góp ý' })
      feedback = { ...feedback, ...patch }
      return route.fulfill({ json: { data: feedback } })
    })
    await page.goto('/admin/settings')
    await page.getByRole('button', { name: /Phản hồi & Nhật ký/ }).click()
    await page.getByLabel('Lọc trạng thái phản hồi').selectOption('NEW')
    await page.getByRole('button', { name: 'Xem xét', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Xử Lý Phản Hồi Trợ Lý' })
    await dialog.getByLabel('Ghi chú của quản trị viên').fill('Đã ghi nhận góp ý')
    await dialog.getByRole('button', { name: 'Lưu Xem Xét' }).click()
    await expect(page.getByText('Chưa có phản hồi nào phù hợp với bộ lọc')).toBeVisible()
    await page.getByLabel('Lọc trạng thái phản hồi').selectOption('REVIEWED')
    await expect(page.getByText('Đã ghi nhận góp ý')).toBeVisible()
    const auditFilter = page.getByLabel('Lọc đối tượng nhật ký')
    await auditFilter.selectOption('restaurant_settings')
    await expect(page.getByText('replace_business_hours')).toBeVisible()
  })

  test('validates provider settings buttons against simulated responses', async ({ page }) => {
    let model = 'mock-model'
    let version = 1
    let checks = 0
    await page.route(/\/admin-api\/llm-config$/, route => {
      if (route.request().method() === 'PATCH') {
        const patch = route.request().postDataJSON()
        expect(patch).toEqual({ provider: 'openai', model: 'mock-updated', enabled: true, base_url: '', expected_version: 1 })
        model = patch.model
        version += 1
      }
      return route.fulfill({ json: { data: {
        model, version, provider: 'openai', enabled: true, base_url: '', has_key: true,
        api_key_masked: '••••', configuration_valid: true, local_gateway_enabled: false,
      } } })
    })
    await page.route(/\/admin-api\/llm-config\/test$/, route => {
      expect(route.request().method()).toBe('POST')
      expect(route.request().postDataJSON()).toEqual({ provider: 'openai', model: 'mock-updated' })
      checks += 1
      return checks === 1
        ? route.fulfill({ status: 502, json: { error: { code: 'MOCK_FAILURE', message: 'Kết nối mô phỏng lỗi' } } })
        : route.fulfill({ json: { data: { ok: true, provider: 'openai', model, latency_ms: 12 } } })
    })
    await page.goto('/admin/settings')
    await page.getByRole('button', { name: 'Chatbot AI', exact: true }).click()
    const modelField = page.getByRole('textbox', { name: 'Model', exact: true })
    await expect(modelField).toHaveValue('mock-model')
    await modelField.fill('mock-updated')
    const check = page.getByRole('button', { name: 'Kiểm tra kết nối' })
    await check.click()
    await expect(page.getByRole('alert')).toContainText('Kết nối mô phỏng lỗi')
    await page.getByRole('button', { name: 'Lưu & áp dụng cho toàn hệ thống' }).click()
    await expect.poll(() => version).toBe(2)
    await check.click()
    await expect(page.getByText('Kết nối OK (openai/mock-updated, 12ms)')).toBeVisible()
  })
})
