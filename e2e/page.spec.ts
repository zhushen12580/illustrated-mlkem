import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const cell = (page: Page, step: string, i: number) => page.locator(`[data-step="${step}"][data-index="${i}"]`);
const hexOf = async (page: Page, step: string) => (await page.locator(`[data-step="${step}"]`).allTextContents()).join('');
const EMPTY_PANEL = '点击任意字节或系数，查看它从哪里来';
const BADGE_OK = '与 @noble/post-quantum 一致 ✓';
const keygenVector = (tcId: number) =>
  (JSON.parse(readFileSync('test/vectors/acvp-mlkem768-keygen.json', 'utf8')).tests as { tcId: number; ek: string }[])
    .find((t) => t.tcId === tcId)!;

test.describe('story1 default exchange', () => {
  test('renders the NIST-vector exchange with badge, references and no errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    await page.goto('./');
    await expect(page.locator('#card-de\\.K')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);

    await expect(page.locator('main h2')).toHaveText(['KeyGen', 'Encaps', 'Decaps', 'TLS 中的 X25519MLKEM768']);
    await expect(page.locator('#kg-source')).toContainText('NIST ACVP ML-KEM-keyGen-FIPS203 tcId=26');
    await expect(page.locator('body')).toContainText('哈希类步骤（G、H、J、PRF、SampleNTT、CBD）的来源是整个输入');
    for (const [id, size] of [['kg.ek', '1184 字节'], ['kg.dk', '2400 字节'], ['en.c', '1088 字节'], ['en.K', '32 字节']]) {
      await expect(page.locator(`#card-${id.replace('.', '\\.')} .size`)).toHaveText(size);
    }
    expect(await hexOf(page, 'kg.ek')).toBe(keygenVector(26).ek.toLowerCase());

    const fips = await page.locator('#keygen .fips, #encaps .fips, #decaps .fips').allTextContents();
    expect(fips.length).toBeGreaterThan(30);
    for (const f of fips) expect(f).toMatch(/^Alg\. \d+ /);
    await expect(page.locator('#card-kg\\.tHat .fips')).toHaveText('Alg. 13 第 18 行');

    expect(await hexOf(page, 'en.K')).toBe(await hexOf(page, 'de.K'));
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    await expect(page.locator('#panel')).toHaveText(EMPTY_PANEL);
    await expect(page.locator('#encaps a[href="#card-kg.A"]')).toHaveCount(1);
    await expect(page.locator('#de-verdict')).toContainText('c′ = c → 采用 K′');

    const footer = page.locator('footer');
    for (const ref of ['FIPS 203', 'ACVP', 'draft-ietf-tls-ecdhe-mlkem', 'RFC 7748', '教学实现，非常数时间，勿用于生产']) {
      await expect(footer).toContainText(ref);
    }

    // Review focus 3: BFS from the most downstream cell updates the panel within 1 s.
    await cell(page, 'de.K', 0).click();
    await expect(page.locator('#panel')).toContainText('K[0] ←', { timeout: 1000 });
    expect(await page.locator('[data-step="kg.d"].src-indirect').count()).toBeGreaterThan(0);
  });
});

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
