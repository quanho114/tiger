import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../fixtures/admin-e2e'

const selfId = '00000000-0000-4000-8000-000000000001'
const tomorrowInVietnam = '2026-12-11'
const reservationsUrl = '**/functions/v1/admin-api/reservations'
const reservation = {
  id: '00000000-0000-4000-8000-000000000201', code: 'RES-201', customer_name: 'Khách Đặt Bàn', customer_phone: '0901234567',
  starts_at: '2026-12-10T11:30:00.000Z', ends_at: '2026-12-10T13:30:00.000Z', guest_count: 4, area_name_snapshot: 'Sân vườn',
  status: 'pending', note: 'Bàn gia đình', contact_outcome: '', internal_note: '', contacted_at: null as string | null,
  created_at: '2026-12-09T10:00:00.000Z', version: 1,
}

async function expectNoPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T23:30:00Z'))
  await page.addInitScript((id) => {
    const user = { id, email: 'owner@example.test', role: 'authenticated' }
    localStorage.setItem('tiger345_admin_auth_token', JSON.stringify({
      access_token: 'mock-local-access-token', refresh_token: 'mock-local-refresh-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }))
  }, selfId)
  await page.route('**/auth/v1/user*', route => route.fulfill({ json: { id: selfId, email: 'owner@example.test', role: 'authenticated' } }))
  await page.route('**/rest/v1/admin_profiles*', route => route.fulfill({ json: [{ user_id: selfId, active: true, role: 'owner', display_name: 'Chủ quán' }] }))
  await page.route('**/functions/v1/public-api/**', route => route.fulfill({ json: { data: {
    categories: [], items: [], business_hours: [], seating_areas: [], delivery_zones: [],
  } } }))
})

test('management reservations filters, follows history, paginates, and saves detail changes', async ({ page }) => {
  let current = { ...reservation }
  const additional = { ...reservation, id: '00000000-0000-4000-8000-000000000202', code: 'RES-202', customer_name: 'Khách Trang Hai' }
  await page.route(`${reservationsUrl}?*`, route => {
    const query = new URL(route.request().url()).searchParams
    const cursor = query.get('cursor')
    const term = query.get('search')
    const status = query.get('status')
    const matching = (!term || current.code.includes(term)) && (!status || current.status === status)
    const items = cursor ? [additional] : matching ? [current] : []
    return route.fulfill({ json: { data: { items, next_cursor: !cursor && !term && !status ? 'second-page' : null } } })
  })
  await page.route(`${reservationsUrl}/${current.id}`, route => route.fulfill({ json: { data: current } }))
  await page.route(`${reservationsUrl}/${current.id}/transition`, route => {
    expect(route.request().method()).toBe('POST')
    const body = route.request().postDataJSON()
    expect(body.expected_version).toBe(current.version)
    current = { ...current, status: body.target_status, version: current.version + 1 }
    return route.fulfill({ json: { data: { id: current.id, status: current.status, version: current.version } } })
  })
  await page.route(`${reservationsUrl}/${current.id}/contact`, route => {
    expect(route.request().method()).toBe('PATCH')
    const body = route.request().postDataJSON()
    expect(body).toEqual({ expected_version: 2, outcome: 'Đã gọi xác nhận' })
    current = { ...current, contact_outcome: body.outcome, contacted_at: '2026-12-10T08:00:00Z', version: 3 }
    return route.fulfill({ json: { data: { id: current.id, version: 3 } } })
  })
  await page.route(`${reservationsUrl}/${current.id}/note`, route => {
    expect(route.request().method()).toBe('PATCH')
    const body = route.request().postDataJSON()
    expect(body).toEqual({ expected_version: 3, internal_note: 'Xếp bàn gần cửa' })
    current = { ...current, internal_note: body.internal_note, version: 4 }
    return route.fulfill({ json: { data: { id: current.id, version: 4 } } })
  })

  await page.goto('/admin/reservations')
  const list = page.getByRole('list', { name: 'Danh sách đặt bàn' })
  await expect(list.getByRole('button', { name: 'Chi tiết RES-201' })).toBeVisible()
  await expectNoPageOverflow(page)
  await page.getByRole('button', { name: 'Ngày mai' }).click()
  await expect(page.getByLabel('Ngày:')).toHaveValue(tomorrowInVietnam)
  await page.getByRole('button', { name: 'Hôm nay' }).click()
  await expect(page.getByLabel('Ngày:')).toHaveValue('2026-12-10')
  const search = page.getByRole('textbox', { name: /Tìm mã đặt bàn/ })
  await search.fill('RES-999')
  await expect(list.getByRole('button', { name: 'Chi tiết RES-201' })).toBeVisible()
  await page.getByRole('button', { name: 'Tìm', exact: true }).click()
  await expect(page.getByText('Không có đặt bàn nào phù hợp.')).toBeVisible()
  await page.goBack()
  await expect(search).toHaveValue('')
  await page.getByRole('button', { name: 'Đã xác nhận', exact: true }).click()
  await expect(page.getByText('Không có đặt bàn nào phù hợp.')).toBeVisible()
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click()
  await page.getByRole('button', { name: 'Tải thêm đặt bàn' }).click()
  await expect(list.getByRole('button', { name: 'Chi tiết RES-202' })).toBeVisible()

  await page.getByRole('button', { name: 'Chi tiết RES-201' }).click()
  const dialog = page.getByRole('dialog', { name: 'Chi tiết đặt bàn' })
  await expect(dialog.getByRole('link', { name: '0901234567' })).toHaveAttribute('href', 'tel:0901234567')
  await dialog.getByRole('button', { name: 'Xác nhận đặt bàn' }).click()
  await expect(dialog.getByRole('status')).toContainText('Đã xác nhận')
  await dialog.getByLabel('Ghi nhận liên hệ khách hàng').fill('Đã gọi xác nhận')
  await dialog.getByRole('button', { name: 'Lưu liên hệ' }).click()
  await expect(dialog.getByRole('status')).toContainText('Đã cập nhật kết quả liên hệ')
  await dialog.getByLabel('Ghi chú nội bộ', { exact: true }).fill('Xếp bàn gần cửa')
  await dialog.getByRole('button', { name: 'Lưu ghi chú' }).click()
  await expect(dialog.getByRole('status')).toContainText('Đã cập nhật ghi chú nội bộ')
  await dialog.getByRole('button', { name: 'Hủy bàn', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Xác nhận hủy bàn' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Quay lại' }).click()
  await expect(dialog.getByRole('button', { name: 'Xác nhận hủy bàn' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Khách đã đến (Vào bàn)' }).click()
  await expect(dialog.getByRole('status')).toContainText('Đã vào bàn')
  await dialog.getByRole('button', { name: 'Hoàn tất bữa ăn' }).click()
  await expect(dialog.getByText(/đã ở trạng thái kết thúc/)).toContainText('Hoàn tất')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(list.getByRole('button', { name: 'Chi tiết RES-202' })).toBeVisible()
  await expect(list.getByText('Đã gọi xác nhận')).toBeVisible()
  await page.getByRole('button', { name: 'Chi tiết RES-201' }).click()
  await expect(dialog.getByLabel('Ghi chú nội bộ', { exact: true })).toHaveValue('Xếp bàn gần cửa')
})

for (const [name, status, initial] of [
  ['Từ chối', 'rejected', 'pending'], ['Hủy bàn', 'cancelled', 'pending'], ['Báo vắng mặt', 'no_show', 'confirmed'],
] as const) {
  test(`management reservations ${name} confirms a terminal transition and recovers a version conflict`, async ({ page }) => {
    let current = { ...reservation, status: initial as string }
    let writes = 0
    await page.route(`${reservationsUrl}?*`, route => route.fulfill({ json: { data: { items: [current], next_cursor: null } } }))
    await page.route(`${reservationsUrl}/${current.id}`, route => route.fulfill({ json: { data: current } }))
    await page.route(`${reservationsUrl}/${current.id}/transition`, route => {
      const payload = route.request().postDataJSON()
      expect(payload.target_status).toBe(status)
      expect(payload.expected_version).toBe(current.version)
      expect(payload.reason).toBeTruthy()
      writes += 1
      current = { ...current, version: current.version + 1 }
      if (writes === 1) return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Lượt đặt đã được cập nhật.' } } })
      current.status = status
      return route.fulfill({ json: { data: { id: current.id, version: current.version } } })
    })
    await page.goto(`/admin/reservations?id=${current.id}`)
    const dialog = page.getByRole('dialog', { name: 'Chi tiết đặt bàn' })
    const confirmLabel = ({ rejected: 'Xác nhận từ chối', cancelled: 'Xác nhận hủy bàn', no_show: 'Xác nhận vắng mặt' })[status]
    const confirm = async () => {
      await dialog.getByRole('button', { name, exact: true }).click()
      expect(writes).toBeLessThanOrEqual(1)
      if (status === 'rejected') {
        await expect(dialog.getByRole('button', { name: confirmLabel })).toBeDisabled()
        await dialog.getByRole('textbox', { name: 'Lý do từ chối' }).fill('Đã hết chỗ')
      }
      await dialog.getByRole('button', { name: confirmLabel }).click()
    }
    await confirm()
    await expect(dialog.getByRole('alert')).toContainText('Lượt đặt đã được cập nhật.')
    await expect(dialog.getByRole('button', { name: confirmLabel })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Tải lại chi tiết' }).click()
    await confirm()
    await expect(dialog.getByText(/đã ở trạng thái kết thúc/)).toBeVisible()
    expect(writes).toBe(2)
  })
}

const invoice = {
  id: 'invoice-1', code: 'HD-001', order_type: 'dine_in', table_name: 'Bàn 01',
  customer_name: 'Khách dùng tại quán', customer_phone: '0901234567', cashier_name: 'Thu ngân A',
  paid_at: '2026-12-10T08:30:00.000Z', payment_method: 'cash', total_vnd: 150000, subtotal_vnd: 150000,
  items: [{ name: 'Cơm lam', quantity: 3, unit_price_vnd: 50000, line_total_vnd: 150000 }],
}
const secondInvoice = { ...invoice, id: 'invoice-2', code: 'HD-002', order_type: 'takeaway', payment_method: 'bank_transfer', table_name: null, customer_name: 'Khách mang đi' }

test('management invoices fetches all pages, filters, exports, and prints with mocked browser print', async ({ page }) => {
  let settingsAttempt = 0
  await page.route('**/functions/v1/admin-api/invoices?*', route => {
    const params = new URL(route.request().url()).searchParams
    if (params.get('range') === 'yesterday') return route.fulfill({ json: { data: { items: [], has_more: false } } })
    const first = params.get('offset') === '0'
    return route.fulfill({ json: { data: { items: first ? [invoice] : [secondInvoice], has_more: first } } })
  })
  await page.route('**/functions/v1/admin-api/settings', route => {
    settingsAttempt += 1
    return settingsAttempt === 1
      ? route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Lỗi mạng' } } })
      : route.fulfill({ json: { data: { name: 'Tiger Mock', address: 'Địa chỉ kiểm thử', phone: '0901234567' } } })
  })
  await page.goto('/admin/invoices')
  const list = page.getByRole('list', { name: 'Danh sách hóa đơn' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expectNoPageOverflow(page)
  await page.getByText('Lọc thêm', { exact: true }).click()
  await page.getByLabel('Hình thức', { exact: true }).selectOption('takeaway')
  await page.getByLabel('Thanh toán', { exact: true }).selectOption('bank_transfer')
  await expect(list).toContainText('HD-002')
  await expect(list).not.toContainText('HD-001')
  await page.getByRole('searchbox', { name: 'Tìm hóa đơn' }).fill('không có')
  await expect(page.getByText('Không có hóa đơn phù hợp.')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Tìm hóa đơn' }).fill('HD-002')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Xuất CSV' }).click()])
  expect(download.suggestedFilename()).toBe('hoa-don.csv')
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv).toContain('HD-002')
  expect(csv).not.toContain('HD-001')

  await page.getByRole('button', { name: 'Xem hóa đơn HD-002' }).click()
  const dialog = page.getByRole('dialog', { name: 'Chi tiết hóa đơn' })
  await expect(dialog.getByRole('button', { name: 'In hóa đơn' })).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('Không thể tải thông tin quán để in.')
  await dialog.getByRole('button', { name: 'Thử lại' }).click()
  await expect(dialog.getByRole('heading', { name: 'Tiger Mock' })).toBeVisible()
  await expect(dialog.getByText('Cơm lam')).toBeVisible()
  await page.evaluate(() => {
    const appendChild = document.body.appendChild.bind(document.body)
    document.body.appendChild = node => {
      const appended = appendChild(node)
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        node.contentWindow.print = () => {
          document.body.dataset.printed = node.contentDocument?.title
          node.contentWindow?.dispatchEvent(new Event('afterprint'))
        }
      }
      return appended
    }
  })
  await dialog.getByRole('button', { name: 'In hóa đơn' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'HD-002')
  await dialog.getByRole('button', { name: 'Đóng hóa đơn' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Hôm qua' }).click()
  await expect(page.getByText('Không có hóa đơn phù hợp.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xuất CSV' })).toBeDisabled()
})

test('management accounts creates a staff profile, changes its role and locks and unlocks it', async ({ page }) => {
  const id = '00000000-0000-4000-8000-000000000851'
  const owner = { id: selfId, name: 'Chủ quán', email: 'owner@example.test', active: true, role: 'owner', last_sign_in_at: null }
  let accounts = [owner]
  let createAttempts = 0
  const patches: unknown[] = []
  await page.route('**/functions/v1/admin-api/accounts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: { items: accounts } } })
    expect(route.request().method()).toBe('POST')
    const { name, email, role } = route.request().postDataJSON()
    expect({ name, email, role }).toEqual({ name: 'Nhân viên A', email: 'staff@example.test', role: 'staff' })
    if (++createAttempts === 1) {
      return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Dịch vụ tài khoản đang bận' } } })
    }
    accounts = [...accounts, { id, name, email, role, active: true, last_sign_in_at: null }]
    return route.fulfill({ status: 201, json: { data: { id, role } } })
  })
  await page.route(`**/functions/v1/admin-api/accounts/${id}`, route => {
    expect(route.request().method()).toBe('PATCH')
    const body = route.request().postDataJSON()
    patches.push(body)
    accounts = accounts.map(account => account.id === id ? { ...account, ...body } : account)
    const updated = accounts.find(account => account.id === id)!
    return route.fulfill({ json: { data: { id, active: updated.active, role: updated.role } } })
  })
  await page.goto('/admin/accounts')
  await expect(page.getByText('Tài khoản đang sử dụng')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Chỉnh sửa Chủ quán' })).toHaveCount(0)
  await expectNoPageOverflow(page)
  await page.getByRole('button', { name: 'Thêm tài khoản admin' }).click()
  const create = page.getByRole('dialog', { name: 'Thêm tài khoản admin' })
  await create.getByLabel('Họ tên').fill('Nhân viên A')
  await create.getByLabel('Email').fill('staff@example.test')
  await create.getByLabel(/Mật khẩu/).fill('local-mock-passphrase')
  await expect(create.getByLabel('Vai trò')).toHaveValue('staff')
  await create.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(create.getByRole('alert')).toHaveText('Dịch vụ tài khoản đang bận')
  await create.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(page.getByText('Đã tạo tài khoản')).toBeVisible()
  const staff = page.getByRole('listitem').filter({ hasText: 'staff@example.test' })
  await expect(staff).toContainText('Đang hoạt động')
  await staff.getByRole('button', { name: 'Chỉnh sửa Nhân viên A' }).click()
  const edit = page.getByRole('dialog', { name: 'Cập nhật Nhân viên A' })
  await edit.getByLabel('Vai trò').selectOption('manager')
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(staff).toContainText('Quản lý')
  await staff.getByRole('button', { name: 'Chỉnh sửa Nhân viên A' }).click()
  await edit.getByLabel('Trạng thái truy cập').selectOption('locked')
  await expect(edit.getByText(/mất quyền truy cập/)).toBeVisible()
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(staff).toContainText('Đã khóa')
  await expect(staff).toContainText('Quản lý')
  await staff.getByRole('button', { name: 'Chỉnh sửa Nhân viên A' }).click()
  await edit.getByLabel('Trạng thái truy cập').selectOption('active')
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(staff).toContainText('Đang hoạt động')
  expect(patches).toEqual([{ role: 'manager' }, { active: false }, { active: true }])
})

test('management reports adapts to touch screens, retries and exports the selected period', async ({ page }) => {
  let monthRequests = 0
  await page.route('**/functions/v1/admin-api/reports?*', route => {
    const period = new URL(route.request().url()).searchParams.get('range')
    if (period === 'month' && ++monthRequests === 1) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Báo cáo đang bận' } } })
    return route.fulfill({ json: { data: {
      net_revenue: 150000, received: 200000, reversed: 50000, payment_count: 2, cash: 150000, bank_transfer: 0,
      daily: period === 'today' ? [] : [{ day: '2026-12-10', revenue: 150000 }],
      by_order_type: [{ order_type: 'dine_in', order_count: 2, revenue_vnd: 150000 }],
      top_items: [{ item_name: 'Cơm lam', quantity_sold: 3, revenue_vnd: 150000 }],
    } } })
  })
  await page.goto('/admin/reports')
  await expect(page.getByText('Chưa có giao dịch thanh toán trong khoảng thời gian này.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xuất CSV' })).toBeDisabled()
  await expectNoPageOverflow(page)
  await page.getByRole('button', { name: '7 ngày qua' }).click()
  await expect(page.getByRole('cell', { name: '2026-12-10' })).toBeVisible()
  await expect(page.getByText('Cơm lam')).toBeVisible()
  await page.getByRole('button', { name: 'Tháng này' }).click()
  await expect(page.getByRole('alert')).toContainText('Báo cáo đang bận')
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect(page.getByRole('button', { name: 'Tháng này' })).toHaveAttribute('aria-pressed', 'true')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Xuất CSV' }).click()])
  expect(download.suggestedFilename()).toBe('bao-cao.csv')
  expect(await readFile((await download.path())!, 'utf8')).toContain('"2026-12-10","150000"')
})
