import { test, expect } from '@playwright/test';

test.describe('Tiger 345 Route Smoke Tests', () => {
  test('The Tết welcome stays dismissed on navigation and reload in the same session', async ({ page, isMobile }) => {
    await page.clock.install();
    let resumeApp!: () => void;
    const pauseApp = new Promise<void>(resolve => { resumeApp = resolve; });
    await page.route('**/src/main.tsx', async route => {
      await pauseApp;
      await route.continue();
    });

    const splash = page.locator('#tet-startup');
    const artwork = splash.locator('img');

    try {
      await page.goto('/', { waitUntil: 'commit' });
      await expect(artwork).toBeVisible();
      const { width, height } = page.viewportSize()!;
      await expect(artwork).toHaveJSProperty('naturalWidth', width / height >= 0.6 ? 1672 : 900);
      expect(await artwork.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
      await expect(page.locator('#root')).toBeEmpty();
      await expect(page.locator('html')).toHaveAttribute('data-tet-startup', 'showing');
    } finally {
      resumeApp();
    }

    const continueButton = splash.getByRole('button', { name: 'Tiếp tục', exact: true });
    await expect(continueButton).toBeFocused();
    await page.clock.fastForward(5500);
    await expect(splash).toBeVisible();
    if (isMobile) {
      await continueButton.tap();
    } else {
      await page.keyboard.press('Enter');
    }

    await expect(splash).toHaveCount(0);
    const banner = page.getByRole('region', { name: 'Tết sum vầy ở Tiger 345' });
    await expect(banner).toBeVisible();
    await expect(page.getByRole('img', { name: /Tranh mâm ngũ quả Tết/ })).toHaveJSProperty('naturalWidth', 1200);

    await banner.getByRole('link', { name: 'Xem thực đơn', exact: true }).click();
    await expect(page).toHaveURL('/menu');
    await page.goBack();
    await expect(banner).toBeVisible();
    await expect(splash).toHaveCount(0);

    await page.reload();
    await expect(banner).toBeVisible();
    await expect(splash).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-tet-home', 'ready');
    await expect(banner.getByRole('link', { name: 'Đặt bàn đón Tết' })).toBeEnabled();
  });

  test('The Tết welcome fills a tablet after rotation and accepts a tap', async ({ page, hasTouch }) => {
    test.skip(!hasTouch, 'Touch viewport');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');
    const artwork = page.locator('#tet-startup img');
    const button = page.getByRole('button', { name: 'Tiếp tục', exact: true });
    await expect(button).toBeVisible();
    await expect(artwork).toHaveJSProperty('naturalWidth', 1672);
    await expect(artwork).toHaveCSS('object-fit', 'cover');
    expect(await artwork.boundingBox()).toEqual({ x: 0, y: 0, width: 768, height: 1024 });
    await expect(button).toBeInViewport({ ratio: 1 });

    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await artwork.boundingBox()).toEqual({ x: 0, y: 0, width: 1024, height: 768 });
    await button.tap();
    await expect(page.locator('#tet-startup')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Tết sum vầy ở Tiger 345' })).toBeVisible();
  });

  test('The first visit waits for homepage banner assets before revealing the homepage', async ({ page }) => {
    let resumeAssets!: () => void;
    const pauseAssets = new Promise<void>(resolve => { resumeAssets = resolve; });
    await page.route(/\/tet-fruit-tray\.webp$/, async route => {
      await pauseAssets;
      await route.continue();
    });

    const splash = page.locator('#tet-startup');
    const continueButton = splash.getByRole('button', { name: 'Tiếp tục', exact: true });
    const banner = page.locator('.tet-banner-layout');
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(splash).toBeVisible();
      await expect(continueButton).toBeHidden();
      await expect(banner).toBeAttached();
      await expect(banner).toBeHidden();
    } finally {
      resumeAssets();
    }

    await expect(continueButton).toBeVisible();
    await continueButton.click();
    await expect(splash).toHaveCount(0);
    await expect(banner).toBeVisible();
    await expect(banner.locator('.tet-banner-scene')).toHaveJSProperty('naturalWidth', 1200);
    await expect(banner.locator('.tet-banner-scene')).toHaveJSProperty('naturalHeight', 800);
    await expect(banner.getByRole('link', { name: 'Đặt bàn đón Tết' })).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(251, 249, 246)');
    await expect(page.locator('.tet-banner')).toHaveCSS('background-color', 'rgb(251, 249, 246)');
    await expect(page.locator('.tet-banner')).toHaveCSS('background-image', 'none');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
  });

  test('Tết homepage keeps actions reachable across rotations with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await expect(page.locator('#tet-startup')).toHaveCount(0);
    const banner = page.locator('.tet-banner');
    await expect(banner.locator('h1')).toHaveCSS('animation-name', 'none');
    await expect(banner.locator('.tet-petals i').first()).toHaveCSS('animation-name', 'none');
    await expect(page.locator('img[src$="tiger-bot-tet.webp"]')).toBeVisible();
    for (const [width, height] of [[280, 653], [320, 568], [568, 320], [425, 812], [812, 425], [768, 1024], [1024, 768], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const link of await banner.getByRole('link').all()) {
        await expect(link).toBeInViewport({ ratio: 1 });
        await link.click({ trial: true });
      }
      if (width >= 768) {
        const header = page.locator('header[data-home]');
        for (const link of await header.locator('nav a').all()) {
          await expect(link).toHaveCSS('white-space', 'nowrap');
        }
        await header.getByRole('button', { name: 'Đăng nhập' }).click({ trial: true });
        await header.getByRole('button', { name: 'Đặt bàn ngay' }).click({ trial: true });
      }
    }
  });

  test('Home page (/) loads successfully', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 });
    await page.goto('/');
    const continueButton = page.getByRole('button', { name: 'Tiếp tục', exact: true });
    await continueButton.click();
    const banner = page.getByRole('region', { name: 'Tết sum vầy ở Tiger 345' });
    await expect(banner).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Món ngon đặc trưng' })).toBeVisible();

    // Check main title / branding
    await expect(page).toHaveTitle(/Tiger 345/i);
    await expect(page.locator('h1, h2').first()).toBeVisible();

    const menuLink = banner.getByRole('link', { name: 'Xem thực đơn' });
    const bookingLink = banner.getByRole('link', { name: 'Đặt bàn đón Tết' });
    await expect(menuLink).toBeInViewport({ ratio: 1 });
    await expect(bookingLink).toHaveAttribute('href', '/reservation');

    const dock = page.getByRole('navigation', { name: 'Điều hướng chính trên điện thoại' });
    const dockTop = await dock.evaluate(element => element.getBoundingClientRect().top);
    await expect.poll(() => bookingLink.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(dockTop);

    const highlights = page.getByRole('region', { name: 'Món ngon đặc trưng' });
    const bannerBottom = await banner.evaluate(element => element.getBoundingClientRect().bottom);
    await expect.poll(() => highlights.evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bannerBottom);
    await expect(highlights.getByRole('listitem')).toHaveCount(3);
    await expect(highlights.getByRole('link', { name: 'Xem thực đơn', exact: true })).toHaveAttribute('href', '/menu');

    const visit = page.getByRole('region', { name: 'Ghé Tiger nhé.' });
    await expect(visit.getByRole('link', { name: /Hotline.*090\s*280\s*9929/i })).toHaveAttribute('href', 'tel:0902809929');
    await expect(visit.getByRole('link', { name: 'Facebook' })).toBeVisible();
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: /Tác giả website.*Minh Quân.*Zalo/ })).toHaveAttribute('href', 'https://zalo.me/0344123089');
    await expect(footer.locator('a[href^="tel:"]')).toHaveCount(0);
    await menuLink.click();
    await expect(page).toHaveURL('/menu');
  });

  test('Home featured dish rail opens a dish with a pointer', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

    const rail = page.getByRole('list', { name: 'Món ngon nổi bật' });
    await expect(rail).toBeVisible();
    const dishes = rail.getByRole('link', { name: /^Xem thực đơn:/ });
    await expect(dishes).toHaveCount(3);
    await dishes.nth(1).scrollIntoViewIfNeeded();
    await expect(dishes.nth(1)).toBeVisible();

    await dishes.nth(1).click();
    await expect(page).toHaveURL('/menu');
  });

  test('Home featured dishes scroll with a mouse drag on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

    const rail = page.getByRole('list', { name: 'Món ngon nổi bật' });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(rail).toHaveCSS('scroll-behavior', 'smooth');
    const dishes = rail.getByRole('link');
    const image = dishes.first().locator('img');
    await image.scrollIntoViewIfNeeded();
    const box = await image.boundingBox();
    if (!box) throw new Error('Expected the first featured dish image to be visible');

    const x = box.x + box.width - 18;
    const y = box.y + box.height / 2;
    const dragDistance = 168;
    const scrollLeft = () => rail.evaluate(element => element.scrollLeft);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - dragDistance, y, { steps: 12 });
    await expect(rail).toHaveCSS('scroll-behavior', 'auto');
    await expect.poll(scrollLeft).toBe(dragDistance);
    await page.mouse.up();

    await expect(page).toHaveURL('/');
    await expect(rail).toHaveCSS('scroll-behavior', 'smooth');
    await expect.poll(scrollLeft).toBeGreaterThan(200);
    await dishes.nth(1).click();
    await expect(page).toHaveURL('/menu');
  });

  test('Menu page (/menu) renders dishes and toggles modes', async ({ page }) => {
    await page.goto('/menu');

    // Heading verification
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Dish cards are present
    const dishCards = page.locator('[data-dish-id]');
    await expect(dishCards.first()).toBeVisible();

    const orderModeGroup = page.getByRole('group', { name: 'Chọn hình thức thưởng thức' });
    const deliveryMode = orderModeGroup.getByRole('radio', { name: 'Giao tận nơi' });
    await expect(deliveryMode).toBeVisible();
    await expect(deliveryMode).not.toBeChecked();
    await orderModeGroup.getByText('Giao tận nơi', { exact: true }).click();
    await expect(page).toHaveURL(/\/menu\?mode=delivery$/);
    await expect(deliveryMode).toBeChecked();
  });

  test('Menu categories scroll with a mouse drag and select on click', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 });
    await page.goto('/menu');

    const categories = page.getByRole('navigation', { name: 'Danh mục món ăn' });
    const chicken = categories.getByRole('button', { name: 'Gà', exact: true });
    const salad = categories.getByRole('button', { name: 'Gỏi & Rau', exact: true });
    await expect(chicken).toHaveAttribute('aria-current', 'location');
    const rail = chicken.locator('..');
    const box = await rail.boundingBox();
    if (!box) throw new Error('Expected the menu category bar to be visible');

    const x = Math.round(box.x + box.width - 24);
    const y = Math.round(box.y + box.height / 2);
    const scrollLeft = () => rail.evaluate(element => element.scrollLeft);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 225, y, { steps: 12 });
    expect(await scrollLeft()).toBe(225);
    await page.mouse.up();

    await expect(chicken).toHaveAttribute('aria-current', 'location');
    await expect(salad).toBeInViewport({ ratio: 1 });

    await page.mouse.down();
    await page.mouse.move(x - 125, y, { steps: 8 });
    expect(await scrollLeft()).toBe(125);
    await page.mouse.up();
    await expect(chicken).toHaveAttribute('aria-current', 'location');

    await salad.click();
    await expect(salad).toHaveAttribute('aria-current', 'location');
    await expect(page.getByRole('heading', { name: 'Gỏi & Rau', exact: true })).toBeVisible();
  });

  test('Menu bestseller cards drag horizontally and still open on click', async ({ page }) => {
    await page.setViewportSize({ width: 425, height: 812 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/menu');

    const featured = page.getByRole('region', { name: /Món bán chạy|Tiger gợi ý/ });
    const rail = featured.locator('[data-mouse-drag-scroll]');
    const cards = rail.getByRole('button');
    const first = cards.first();
    const next = cards.nth(1);
    await first.scrollIntoViewIfNeeded();
    const box = await first.boundingBox();
    const nextBox = await next.boundingBox();
    if (!box || !nextBox) throw new Error('Expected two featured dishes to be visible');

    const x = box.x + box.width - 12;
    const y = box.y + box.height / 3;
    const snapDistance = Math.round(nextBox.x - box.x);
    const dragDistance = Math.round(snapDistance * 0.75);
    const scrollLeft = () => rail.evaluate(element => element.scrollLeft);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - dragDistance, y, { steps: 12 });
    await expect(rail).toHaveCSS('scroll-behavior', 'auto');
    await expect.poll(scrollLeft).toBe(dragDistance);
    await page.mouse.up();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rail).toHaveCSS('scroll-behavior', 'smooth');
    await expect.poll(scrollLeft).toBe(snapDistance);
    await next.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('Mobile navigation opens reservations between cart and account', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/cart');
    const dock = page.getByRole('navigation', { name: 'Điều hướng chính trên điện thoại' });
    await expect(dock.getByRole('link')).toHaveText(['Trang chủ', 'Thực đơn', 'Giỏ hàng', 'Đặt bàn', 'Tài khoản']);
    const booking = dock.getByRole('link', { name: 'Đặt bàn' });
    await booking.tap();
    await expect(page).toHaveURL('/reservation');
    await expect(booking).toHaveAttribute('aria-current', 'page');
    await expect(page.getByLabel(/ngày dùng bữa/i)).toBeVisible();
  });

  test('Reservation page (/reservation) displays booking form and rules', async ({ page }) => {
    await page.goto('/reservation');

    await expect(page.getByRole('heading', { level: 1, name: 'Đặt bàn' })).toBeVisible();
    await expect(page.getByLabel(/ngày dùng bữa/i)).toBeVisible();
    await page.getByText('Lưu ý đặt bàn').click();
    await expect(page.getByText(/đặt trước ít nhất 30 phút/i)).toBeVisible();
    await page.getByRole('button', { name: /^Tiếp tục/ }).click();
    await expect(page.getByLabel('Họ và tên')).toBeVisible();
    await expect(page.getByLabel('Số điện thoại')).toBeVisible();
    await expect(page.getByLabel('Ghi chú')).toBeVisible();
    await expect(page.getByRole('button', { name: /gửi yêu cầu đặt bàn/i })).toBeVisible();
  });

  test('Reservation page accepts a time outside the suggested slots', async ({ page }) => {
    await page.goto('/reservation');
    await page.getByRole('button', { name: /^Mai / }).click();
    await page.getByRole('button', { name: 'Tối', exact: true }).click();
    await page.getByRole('button', { name: 'Chọn giờ khác' }).click();
    // 17:00 is before the evening shift and 21:05 is after the last booking.
    await page.getByRole('button', { name: '17 giờ' }).click();
    await expect(page.getByRole('button', { name: '00 phút' })).toBeDisabled();
    await page.getByRole('button', { name: '21 giờ' }).click();
    await expect(page.getByRole('button', { name: '05 phút' })).toBeDisabled();
    await page.getByRole('button', { name: '18 giờ' }).click();
    await page.getByRole('button', { name: '45 phút' }).click();
    await page.getByRole('button', { name: 'Xem giờ gợi ý' }).click();
    await expect(page.getByRole('button', { name: 'Giờ khác · 18:45' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Tiếp tục · 18:45 tối mai' }).click();
    await expect(page.getByText(/18:45 · 4 khách/)).toBeVisible();
  });

  test('Reservation page keeps the selected time on rotation and fits a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/reservation');
    await page.getByRole('button', { name: /^Mai / }).click();
    await page.getByRole('button', { name: 'Trưa', exact: true }).click();
    await page.getByRole('button', { name: '12:30', exact: true }).click();
    await page.setViewportSize({ width: 812, height: 425 });
    await expect(page.getByRole('button', { name: '12:30', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '13:00', exact: true }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.getByRole('button', { name: '13:00', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const next = page.getByRole('button', { name: 'Tiếp tục · 13:00 trưa mai' });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.tap();
    await expect(page.getByText(/13:00 · 4 khách/)).toBeVisible();
    const submit = page.getByRole('button', { name: 'Gửi yêu cầu đặt bàn' });
    await expect(submit).toBeInViewport({ ratio: 1 });
    await submit.tap({ trial: true });
  });

  test('Location page (/location) displays address, map, and contact channels', async ({ page }) => {
    await page.goto('/location');

    // Heading verification
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Address verification
    await expect(page.getByText(/Vĩnh An/i).first()).toBeVisible();

    // Hotline and Facebook links
    await expect(page.locator('a[href^="tel:0902809929"]').first()).toBeVisible();
    await expect(page.locator('a[href*="facebook.com/Tiger345HT"]').first()).toBeVisible();
  });
});
