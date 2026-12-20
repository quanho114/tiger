import { test, expect } from '../fixtures/admin-e2e'
import type { AdminCategory, AdminMenuItem } from '../../src/features/admin/types'
import type { AiDraft, ProfileDetail } from '../../src/features/admin/menu-intelligence/types'

const category: AdminCategory = { id: 'cat-1', name: 'Món nướng', slug: 'mon-nuong', sort_order: 1, active: true, version: 1 }
const dish: AdminMenuItem = {
  id: 'dish-1', name: 'Gà nướng', slug: 'ga-nuong', category_id: category.id, category_name: category.name, description: '',
  published: true, available: true, price_vnd: 125500, pricing_mode: 'fixed',
  allow_dine_in: true, allow_delivery: true, version: 1,
}
const side: AdminMenuItem = { ...dish, id: 'dish-2', name: 'Cơm lam', slug: 'com-lam', pricing_mode: 'unknown', version: 2 }

const admin = { id: '00000000-0000-0000-0000-000000000001', email: 'menu-test@example.test', role: 'authenticated' }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(user => {
    window.localStorage.setItem('tiger345_auth_token', JSON.stringify({
      access_token: 'menu-mock-access', refresh_token: 'menu-mock-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }))
  }, admin)
  await page.route('**/auth/v1/user*', route => route.fulfill({ json: admin }))
  await page.route('**/rest/v1/admin_profiles*', route => route.fulfill({ json: [{ user_id: admin.id, active: true, role: 'owner', display_name: 'Admin kiểm thử' }] }))
  await page.route('**/functions/v1/public-api/menu', route => route.fulfill({ json: { data: { categories: [], items: [] } } }))
  await page.route('**/functions/v1/public-api/settings', route => route.fulfill({ status: 503, json: { error: { message: 'Mock offline' } } }))
})

test('Menu cards, filters, dish create/edit/archive and safe upload', async ({ page }) => {
  let items = [{ ...dish }, { ...side }]
  const requests: { method: string; id: string | undefined; body: Record<string, unknown> | null }[] = []
  let uploads = 0
  await page.route('**/functions/v1/admin-api/categories*', route => route.fulfill({ json: { data: { items: [category] } } }))
  await page.route('**/functions/v1/admin-api/media/upload', async route => {
    uploads += 1
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['content-type']).toContain('multipart/form-data')
    await route.fulfill({ json: { data: { url: '/images/menu/dishes/ga-nuong-muoi-ot.webp', path: 'ga-nuong.webp' } } })
  })
  await page.route('**/functions/v1/admin-api/menu-items**', async route => {
    const request = route.request()
    const id = new URL(request.url()).pathname.split('/menu-items/')[1]
    const method = request.method()
    if (method === 'GET') return route.fulfill({ json: { data: { items, total: items.length } } })
    const body = request.postDataJSON()
    requests.push({ method, id, body })
    if (method === 'POST') {
      items.push({ ...dish, ...body, id: 'created-dish' })
      return route.fulfill({ json: { data: items.at(-1) } })
    }
    const item = items.find(entry => entry.id === id)!
    if (method === 'DELETE') Object.assign(item, { published: false, available: false, version: item.version + 1 })
    else {
      expect(body.expected_version).toBe(item.version)
      Object.assign(item, body, { version: item.version + 1 })
    }
    return route.fulfill({ json: { data: item } })
  })

  await page.goto('/admin/menu')
  const cards = page.getByRole('list', { name: 'Danh sách món ăn' })
  await expect(cards.getByRole('listitem')).toHaveCount(2)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByLabel('Tìm món').fill('ga nuong')
  await expect(cards.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Xóa tìm kiếm món' }).click()
  await page.getByLabel('Lọc theo kiểu giá').selectOption('market')
  await expect(cards.getByText('Chưa niêm yết')).toBeVisible()
  await page.getByRole('button', { name: 'Xóa bộ lọc' }).click()
  await cards.getByRole('button', { name: 'Sửa món: Cơm lam' }).click()
  const editor = page.getByRole('dialog')
  await expect(editor.getByLabel(/Phương thức tính giá/)).toHaveValue('unknown')
  await editor.getByLabel(/Tên món ăn/).fill('Cơm lam lá chuối')
  await editor.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(cards.getByText('Cơm lam lá chuối')).toBeVisible()
  expect(requests.at(-1)?.body).not.toHaveProperty('pricing_mode')

  await cards.getByRole('button', { name: 'Còn món: Gà nướng' }).click()
  await expect(cards.getByRole('button', { name: 'Hết món: Gà nướng' })).toBeEnabled()
  await cards.getByRole('button', { name: 'Ẩn món: Gà nướng' }).click()
  await expect(cards.getByRole('button', { name: 'Hiện món: Gà nướng' })).toBeEnabled()
  expect(requests.slice(-2).map(request => request.body)).toEqual([
    { available: false, expected_version: 1 }, { published: false, expected_version: 2 },
  ])
  await cards.getByRole('button', { name: 'Hiện món: Gà nướng' }).click()
  await expect(cards.getByRole('button', { name: 'Ẩn món: Gà nướng' })).toBeEnabled()
  await cards.getByRole('button', { name: 'Hết món: Gà nướng' }).click()
  await expect(cards.getByRole('button', { name: 'Còn món: Gà nướng' })).toBeEnabled()

  await page.getByRole('button', { name: 'Thêm món mới' }).click()
  await editor.getByLabel(/Tên món ăn/).fill('Gỏi hoa chuối')
  await editor.getByLabel(/Đơn giá/).fill('91500')
  const upload = editor.locator('input[type=file]')
  await upload.setInputFiles({ name: 'not-an-image.png', mimeType: 'image/png', buffer: Buffer.from('Invalid PNG payload') })
  await expect(editor.getByRole('alert')).toContainText(/định dạng ảnh/i)
  expect(uploads).toBe(0)
  const chooser = page.waitForEvent('filechooser')
  await editor.getByRole('button', { name: 'Tải ảnh', exact: true }).click()
  await (await chooser).setFiles('public/images/menu/dishes/ga-nuong-muoi-ot.webp')
  await expect.poll(() => uploads).toBe(1)
  await expect(editor.getByLabel('Đường dẫn ảnh món')).toHaveValue('/images/menu/dishes/ga-nuong-muoi-ot.webp')
  await upload.setInputFiles('public/images/hero/botanical-details-clean.png')
  await expect.poll(() => uploads).toBe(2)
  await expect.poll(() => editor.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await editor.getByRole('button', { name: 'Tạo món ăn' }).click()
  await expect(cards.getByText('Gỏi hoa chuối')).toBeVisible()
  expect(requests.at(-1)).toMatchObject({ method: 'POST', body: { price_vnd: 91500, image_path: '/images/menu/dishes/ga-nuong-muoi-ot.webp' } })

  await cards.getByRole('button', { name: 'Sửa món: Gỏi hoa chuối' }).click()
  await editor.getByRole('button', { name: /lưu trữ món/i }).click()
  await editor.getByRole('button', { name: 'Giữ món' }).click()
  expect(requests.filter(request => request.method === 'DELETE')).toHaveLength(0)
  await editor.getByRole('button', { name: /lưu trữ món/i }).click()
  await editor.getByRole('button', { name: 'Xác nhận lưu trữ' }).click()
  await expect(editor).toHaveCount(0)
  await expect(cards.getByRole('button', { name: 'Hiện món: Gỏi hoa chuối' })).toBeVisible()
  await expect(cards.getByRole('button', { name: 'Hết món: Gỏi hoa chuối' })).toBeVisible()
})

test('Categories create, edit, delete empty and hide or restore linked dishes', async ({ page }) => {
  let categories = [{ ...category }]
  let deletions = 0
  await page.route('**/functions/v1/admin-api/menu-items**', route => route.fulfill({
    json: { data: { total: 1, items: [{ ...dish, category_active: categories.find(entry => entry.id === dish.category_id)!.active }] } },
  }))
  await page.route('**/functions/v1/admin-api/categories**', async route => {
    const request = route.request()
    const method = request.method()
    const id = new URL(request.url()).pathname.split('/categories/')[1]
    if (method === 'GET') return route.fulfill({ json: { data: { items: categories } } })
    const body = request.postDataJSON()
    if (method === 'POST') categories.push({ ...category, ...body, id: 'new-category' })
    if (method === 'PATCH') {
      const entry = categories.find(entry => entry.id === id)!
      expect(body.expected_version).toBe(entry.version)
      Object.assign(entry, body, { version: entry.version + 1 })
    }
    if (method === 'DELETE') {
      deletions += 1
      if (id === dish.category_id) {
        const entry = categories.find(entry => entry.id === id)!
        Object.assign(entry, { active: false, version: entry.version + 1 })
      } else {
        categories = categories.filter(entry => entry.id !== id)
      }
    }
    return route.fulfill({ json: { data: {} } })
  })
  await page.goto('/admin/menu')
  await page.getByRole('button', { name: 'Danh mục (1)', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Quản lý Danh mục Thực đơn' })
  await dialog.getByLabel('Tên danh mục').fill('Món theo mùa')
  await dialog.getByRole('button', { name: /Thêm nhóm/ }).click()
  await dialog.getByRole('button', { name: 'Sửa danh mục: Món theo mùa' }).click()
  await dialog.getByLabel('Tên danh mục').fill('Món khai vị')
  await dialog.getByRole('button', { name: 'Cập nhật' }).click()
  await dialog.getByRole('button', { name: 'Xóa danh mục: Món khai vị' }).click()
  expect(deletions).toBe(0)
  await dialog.getByRole('button', { name: 'Xác nhận xóa' }).click()
  await expect(dialog.getByText('Món khai vị', { exact: true })).toHaveCount(0)
  expect(deletions).toBe(1)

  await dialog.getByRole('button', { name: 'Ẩn danh mục: Món nướng' }).click()
  await dialog.getByRole('button', { name: 'Giữ danh mục' }).click()
  expect(deletions).toBe(1)
  await dialog.getByRole('button', { name: 'Ẩn danh mục: Món nướng' }).click()
  await dialog.getByRole('button', { name: 'Xác nhận ẩn' }).click()
  await expect(dialog.getByText('Đã ẩn', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Ẩn danh mục: Món nướng' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  const cards = page.getByRole('list', { name: 'Danh sách món ăn' })
  await page.getByRole('button', { name: 'Đang bán', exact: true }).click()
  await expect(cards).toHaveCount(0)
  await page.getByRole('button', { name: 'Đang ẩn (1)', exact: true }).click()
  await expect(cards.getByText('Danh mục đang ẩn')).toBeVisible()
  await page.getByRole('button', { name: 'Danh mục (1)', exact: true }).click()
  await dialog.getByRole('button', { name: 'Sửa danh mục: Món nướng' }).click()
  await dialog.getByRole('checkbox', { name: /Đang hoạt động/ }).check()
  await dialog.getByRole('button', { name: 'Cập nhật' }).click()
  await expect(dialog.getByText('Đã ẩn', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Đang bán', exact: true }).click()
  await expect(cards.getByText(dish.name, { exact: true })).toBeVisible()
})

test('A conflicting dish save preserves the draft and can reopen the latest version', async ({ page }) => {
  const current = { ...dish }
  const submitted: number[] = []
  await page.route('**/functions/v1/admin-api/categories*', route => route.fulfill({ json: { data: { items: [category] } } }))
  await page.route('**/functions/v1/admin-api/menu-items**', async route => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { data: { items: [current], total: 1 } } })
    const body = request.postDataJSON()
    submitted.push(body.expected_version)
    if (body.expected_version !== current.version) {
      return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Món đã được thay đổi' } } })
    }
    Object.assign(current, body, { version: current.version + 1 })
    return route.fulfill({ json: { data: current } })
  })
  await page.goto('/admin/menu')
  await page.getByRole('button', { name: `Sửa món: ${dish.name}` }).click()
  current.name = 'Gà nướng sả'
  current.version = 2
  const editor = page.getByRole('dialog')
  await editor.getByLabel(/Tên món ăn/).fill('Gà nướng mật ong')
  await editor.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(editor.getByRole('alert')).toContainText('cập nhật ở cửa sổ khác')
  await expect(editor.getByLabel(/Tên món ăn/)).toHaveValue('Gà nướng mật ong')
  await editor.getByRole('button', { name: 'Đóng hộp thoại món ăn' }).click()
  await page.getByRole('button', { name: 'Sửa món: Gà nướng sả' }).click()
  await expect(editor.getByLabel(/Tên món ăn/)).toHaveValue('Gà nướng sả')
  await editor.getByLabel(/Đơn giá/).fill('135500')
  await editor.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Danh sách món ăn' }).getByText('135.500đ')).toBeVisible()
  expect(submitted).toEqual([1, 2])
})

const detail: ProfileDetail = {
  status: 'PARTIAL', warnings: [],
  item: {
    id: dish.id, name: dish.name, description: null,
    serving: { unit: null, description: null, mealRole: 'main_protein', peopleMin: 1, peopleMax: 2, mealContext: 'shared' },
    taste: { spiceLevel: 1, richnessLevel: 1, tags: ['savory'] }, dietaryTags: ['ít dầu'],
    allergens: { states: {}, verified: false, source: 'unknown', kitchenNotes: '' },
    pairingItemIds: [], sources: { serving: 'manual', taste: 'manual', allergen: 'unknown' },
  },
}

const draft: AiDraft = {
  id: 'draft-1', menu_item_id: dish.id, status: 'pending', created_at: '2026-11-01T06:00:00Z',
  provider: null, model: null, created_by: null,
  payload: { people_min: 2, people_max: 3, taste_tags: ['smoky'], possible_allergens_for_review: ['sesame'] },
}

test('Profile retries, preserves dietary notes, and saves serving, taste and kitchen verification', async ({ page }) => {
  let attempts = 0
  const writes: { path: string; body: unknown }[] = []
  const profile = structuredClone(detail)
  await page.route('**/functions/v1/admin-api/menu-items**', route => route.fulfill({ json: { data: { items: [dish, side], total: 2 } } }))
  await page.route('**/functions/v1/admin-api/concierge/knowledge/profiles/coverage', route => route.fulfill({ json: { data: { published: 2, ready: profile.status === 'PARTIAL' ? 0 : 1, empty: 1, partial: 1, kitchenVerified: Number(profile.item.allergens.verified), mealRolePct: 50, items: [{ id: dish.id, status: profile.status }, { id: side.id, status: 'EMPTY' }] } } }))
  await page.route('**/functions/v1/admin-api/concierge/knowledge/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/coverage')) return route.fallback()
    if (request.method() === 'GET' && path.endsWith(`/profiles/${dish.id}`)) {
      attempts += 1
      if (attempts === 1) return route.fulfill({ status: 503, json: { error: { message: 'Tạm thời lỗi hồ sơ' } } })
      return route.fulfill({ json: { data: profile } })
    }
    if (request.method() === 'GET') return route.fallback()
    writes.push({ path, body: request.postDataJSON() })
    if (path.endsWith('/taste')) profile.status = 'READY_FOR_RECOMMENDATION'
    if (path.endsWith('/verify')) {
      profile.status = 'KITCHEN_VERIFIED'
      profile.item.allergens.verified = true
    }
    return route.fulfill({ json: { data: true } })
  })
  await page.goto('/admin/menu-intelligence')
  await page.getByRole('button', { name: /Gà nướng/ }).click()
  const editor = page.getByRole('dialog', { name: 'Gà nướng' })
  await expect(editor.getByRole('alert')).toHaveText('Tạm thời lỗi hồ sơ')
  await editor.getByRole('button', { name: 'Thử lại hồ sơ' }).click()
  await expect(editor.getByLabel(/Ghi chú ăn kiêng/)).toHaveValue('ít dầu')
  await editor.getByLabel(/từ \(người\)/).fill('2')
  await editor.getByLabel(/Đến \(người\)/).fill('3')
  await editor.getByRole('button', { name: 'Lưu khẩu phần' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0].body).toMatchObject({ people_min: 2, people_max: 3 })
  await editor.getByLabel(/Độ cay/).selectOption('')
  await editor.getByLabel('Món kết hợp', { exact: true }).selectOption(side.id)
  await editor.getByRole('button', { name: 'Thêm', exact: true }).click()
  await editor.getByRole('button', { name: 'Lưu vị & kết hợp' }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1].body).toMatchObject({ spice_level: null, dietary_tags: ['ít dầu'], pairing_item_ids: [side.id] })
  await expect(editor).toBeVisible()
  await editor.getByLabel('Dị ứng Mè').selectOption('contains')
  await editor.getByRole('button', { name: 'Lưu dị ứng' }).click()
  await expect.poll(() => writes.length).toBe(3)
  expect(writes[2].body).toMatchObject({ allergens: { sesame: 'contains' } })
  await expect(editor.getByText('CHƯA XÁC MINH', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Xác minh bởi bếp', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('bắt buộc')
  await editor.getByLabel('Ghi chú kiểm nghiệm của bếp').fill('Đã rà soát thành phần và dụng cụ bếp.')
  await editor.getByRole('button', { name: 'Xác minh bởi bếp', exact: true }).click()
  await expect(editor.getByText('ĐÃ XÁC MINH', { exact: true })).toBeVisible()
  expect(writes[3].body).toEqual({ kitchen_notes: 'Đã rà soát thành phần và dụng cụ bếp.' })
  await editor.getByRole('button', { name: 'Đóng hồ sơ món' }).click()
  await page.getByRole('button', { name: 'Bếp đã duyệt', exact: true }).click()
  await expect(page.getByRole('button', { name: /Gà nướng/ })).toBeVisible()
})

test('AI drafts reopen pending proposals and apply only selected sections in mocks', async ({ page }) => {
  let proposals = [{ ...draft, id: 'completed', status: 'accepted' }, { ...draft }, { ...draft, id: 'draft-2' }]
  const aiCalls: string[] = []
  const profile = structuredClone(detail)
  await page.route('**/functions/v1/admin-api/menu-items**', route => route.fulfill({ json: { data: { items: [dish], total: 1 } } }))
  await page.route('**/functions/v1/admin-api/concierge/knowledge/profiles/coverage', route => route.fulfill({ json: { data: { published: 1, ready: 0, empty: 0, partial: 1, kitchenVerified: 0, mealRolePct: 100, items: [{ id: dish.id, status: 'PARTIAL' }] } } }))
  await page.route(`**/functions/v1/admin-api/concierge/knowledge/profiles/${dish.id}`, route => route.fulfill({ json: { data: profile } }))
  await page.route('**/functions/v1/admin-api/concierge/knowledge/**/drafts', route => route.fulfill({ json: { data: proposals } }))
  await page.route('**/functions/v1/admin-api/concierge/knowledge/**/drafts/generate', route => {
    const generated = { ...draft, id: 'generated-1' }
    proposals.push(generated)
    aiCalls.push('generate')
    return route.fulfill({ json: { data: generated } })
  })
  await page.route('**/functions/v1/admin-api/concierge/knowledge/drafts/*/accept', route => {
    expect(route.request().postDataJSON()).toEqual({ only: ['taste'] })
    aiCalls.push('accept')
    profile.item.taste.tags = ['smoky']
    return route.fulfill({ json: { data: { appliedServing: false, appliedTaste: true, droppedPairings: [], rejectedTasteTags: [], allergenCandidatesNoted: ['sesame'] } } })
  })
  await page.route('**/functions/v1/admin-api/concierge/knowledge/drafts/*/reject', route => {
    aiCalls.push('reject')
    return route.fulfill({ json: { data: true } })
  })
  await page.goto('/admin/menu-intelligence')
  await page.getByRole('button', { name: /Gà nướng/ }).click()
  const editor = page.getByRole('dialog', { name: 'Gà nướng' })
  await editor.getByLabel(/từ \(người\)/).fill('3')
  await editor.getByRole('button', { name: 'Xem lại' }).click()
  await expect(editor.getByLabel('Chọn bản nháp')).toHaveValue(draft.id)
  await editor.getByRole('button', { name: 'Từ chối', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('Đã từ chối')
  await editor.getByRole('button', { name: 'Tạo gợi ý AI' }).click()
  await expect(editor.getByLabel('Chọn bản nháp')).toHaveValue('generated-1')
  await editor.getByRole('checkbox', { name: /Ứng viên dị ứng/ }).isDisabled().then(value => expect(value).toBe(true))
  await editor.getByRole('checkbox', { name: /Áp dụng phần khẩu phần/ }).uncheck()
  await editor.getByRole('button', { name: 'Chấp nhận phần đã chọn' }).click()
  await expect(editor.getByText('Kết quả áp dụng')).toBeVisible()
  await expect(editor.getByText('Vị & ghép món: đã áp dụng')).toBeVisible()
  await expect(editor.getByRole('button', { name: 'smoky', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(editor.getByRole('button', { name: 'savory', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(editor.getByLabel(/từ \(người\)/)).toHaveValue('3')
  expect(aiCalls).toEqual(['reject', 'generate', 'accept'])
})
