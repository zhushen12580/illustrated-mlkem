import { expect, test } from '@playwright/test';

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
