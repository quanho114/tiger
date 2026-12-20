import { expect, test } from '@playwright/test'

const notice = 'Hẹn bạn trên điện thoại hoặc máy tính bảng'

test.describe('Desktop customer notice', () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1366, height: 900 } })

  test('blocks public entry points before the welcome, menu or table session loads', async ({ page }) => {
    const requests: string[] = []
    page.on('request', request => {
      const path = new URL(request.url()).pathname
      if (path.includes('/functions/v1/') || path.includes('tet-welcome')) requests.push(path)
    })
    for (const path of ['/', '/menu?mode=delivery', '/cart', '/reservation', '/login', '/account', '/table/example']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: notice })).toBeVisible()
      await expect(page.locator('#tet-startup')).toBeHidden()
      await expect(page.locator('header, nav, form, aside')).toHaveCount(0)
      await expect(page).toHaveURL(path)
    }
    expect(requests).toEqual([])
  })

  test('keeps the admin login accessible', async ({ page }) => {
    await page.goto('/admin/login')
    await expect(page.getByRole('heading', { name: 'Quản trị Tiger 345' })).toBeVisible()
    await expect(page.locator('.desktop-notice')).toHaveCount(0)
  })

  test('resizes from a phone preview during the welcome without leaving the page inert', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 })
    await page.goto('/')
    await expect(page.locator('#tet-continue')).toBeVisible()
    await page.setViewportSize({ width: 1366, height: 900 })
    await expect(page.getByRole('heading', { name: notice })).toBeVisible()
    await expect(page.locator('#tet-startup')).toHaveCount(0)
    await expect(page.locator('#root')).toHaveJSProperty('inert', false)
    await page.setViewportSize({ width: 425, height: 812 })
    await page.locator('.tet-banner-menu').click()
    await expect(page).toHaveURL('/menu')
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByRole('heading', { name: notice })).toBeVisible()
    await page.setViewportSize({ width: 812, height: 425 })
    await expect(page.locator('[data-dish-id]').first()).toBeVisible()
  })
})

test.describe('Wide tablet', () => {
  test.use({ viewport: { width: 1366, height: 1024 }, hasTouch: true })

  test('stays on the customer site through rotation', async ({ page }) => {
    await page.goto('/')
    await page.locator('#tet-continue').tap()
    for (const [width, height] of [[1366, 1024], [1024, 1366], [1280, 800]]) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('.tet-banner-menu')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.desktop-notice')).toHaveCount(0)
    }
  })
})
