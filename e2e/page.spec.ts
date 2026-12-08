import { expect, test, type Page } from '@playwright/test';

const cell = (page: Page, step: string, i: number) => page.locator(`[data-step="${step}"][data-index="${i}"]`);
const hexOf = async (page: Page, step: string) => (await page.locator(`[data-step="${step}"]`).allTextContents()).join('');
const EMPTY_PANEL = '点击任意字节或系数，查看它从哪里来';

test.describe('story1 smoke', () => {
  test('loads under base path', async ({ page }) => {
    await page.goto('./');
    await expect(page).toHaveTitle(/图解 ML-KEM/);
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('noscript notice', async ({ page }) => {
      await page.goto('./');
      // getByText skips everything inside <noscript>, so locate by CSS.
      const notice = page.locator('noscript p');
      await expect(notice).toHaveText('本页需要 JavaScript 在浏览器里实时计算 ML-KEM');
      await expect(notice).toBeVisible();
    });
  });
});

test.describe('story2 trace ek byte', () => {
  test('click ek bytes, follow the chain, clear with Escape', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#panel')).toContainText(EMPTY_PANEL);
    // ACVP keyGen tcId 26 d, rendered as lowercase hex bytes.
    expect(await hexOf(page, 'kg.d')).toBe('662f991d44c84d2580dd89393968ec2ddd33b905195c3596ec5293cd714f78cb');

    await cell(page, 'kg.ek', 1).click();
    await expect(cell(page, 'kg.ek', 1)).toHaveClass(/\bselected\b/);
    await expect(cell(page, 'kg.tHat', 0)).toHaveClass(/\bsrc-direct\b/);
    await expect(cell(page, 'kg.tHat', 1)).toHaveClass(/\bsrc-direct\b/);
    await expect(page.locator('[data-step="kg.tHat"].src-direct')).toHaveCount(2);
    for (const step of ['kg.A', 'kg.sHat', 'kg.eHat', 'kg.s', 'kg.e', 'kg.rho', 'kg.sigma', 'kg.d']) {
      expect(await page.locator(`[data-step="${step}"].src-indirect`).count(), step).toBeGreaterThan(0);
    }
    await expect(page.locator('[data-step="kg.z"]:is(.src-direct, .src-indirect)')).toHaveCount(0);
    const panel = page.locator('#panel');
    await expect(panel).toContainText('ek[1] ←');
    await expect(panel).toContainText('t̂[0] 系数 0、1');
    await expect(panel.locator('[data-step]')).toHaveCount(0);
    const jump = panel.locator('a.jump[href="#card-kg.d"]');
    await expect(jump).toHaveCount(1);
    await jump.click();
    await expect(page.locator('#card-kg\\.d')).toBeInViewport();

    await cell(page, 'kg.ek', 1152).click();
    await expect(cell(page, 'kg.rho', 0)).toHaveClass(/\bsrc-direct\b/);
    await expect(page.locator('[data-step="kg.tHat"]:is(.selected, .src-direct, .src-indirect)')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.locator('.selected, .src-direct, .src-indirect')).toHaveCount(0);
    await expect(panel).toHaveText(EMPTY_PANEL);

    await cell(page, 'kg.d', 0).click();
    await expect(panel).toContainText('没有上游');
  });
});
