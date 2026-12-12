import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const cell = (page: Page, step: string, i: number) => page.locator(`[data-step="${step}"][data-index="${i}"]`);
const hexOf = async (page: Page, step: string) => (await page.locator(`[data-step="${step}"]`).allTextContents()).join('');
const EMPTY_PANEL = '点击任意字节或系数，查看它从哪里来';
const BADGE_OK = '与 @noble/post-quantum 一致 ✓';
// Same as DEFAULT in src/exchange.ts (ACVP keyGen tcId 26 d/z, encapsulation tcId 26 m).
const DEFAULT = {
  d: '662f991d44c84d2580dd89393968ec2ddd33b905195c3596ec5293cd714f78cb',
  z: 'c843f5583d31b7593c28859da3a127764d124352b6a7cc5b87d74ffc22894e05',
  m: 'e6fdbf2bfa64beeac0fc8b546bdf79004a222e0aa372258f1f403246603258de',
};
const keygenVector = (tcId: number) =>
  (JSON.parse(readFileSync('test/vectors/acvp-mlkem768-keygen.json', 'utf8')).tests as { tcId: number; d: string; z: string; ek: string; dk: string }[])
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
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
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
    // The headline names only the part of ek = ByteEncode₁₂(t̂) ‖ ρ that this byte comes from.
    await expect(panel.locator('p').first()).toHaveText('ek[1] ← ByteEncode₁₂(t̂)：t̂[0] 系数 0、1');
    await expect(panel.locator('[data-step]')).toHaveCount(0);
    // Level by level, each step names the steps it was computed from: d → ρ → Â and d → σ → s/e.
    const levels = panel.locator('ol.chain > li');
    await expect(levels).toHaveCount(5);
    await expect(levels.nth(0)).toContainText('t̂ = Â∘ŝ + ê ← Â、ŝ、ê');
    await expect(levels.nth(1)).toContainText('Â = SampleNTT(ρ‖j‖i) ← ρ');
    await expect(levels.nth(1)).toContainText('ŝ = NTT(s) ← s');
    await expect(levels.nth(2)).toContainText('ρ = G(d‖k) 的前 32 字节 ← d');
    await expect(levels.nth(2)).toContainText('s = SamplePolyCBD₂(PRF₂(σ, N)) ← σ');
    await expect(levels.nth(3)).toContainText('σ = G(d‖k) 的后 32 字节 ← d');
    await expect(levels.nth(4)).toContainText('d：32 字节随机种子（没有上游）');
    await expect(levels.nth(3).locator('a:not(.jump)')).toHaveAttribute('href', '#card-kg.d');
    const jump = panel.locator('a.jump[href="#card-kg.d"]');
    await expect(jump).toHaveCount(1);
    await jump.click();
    await expect(page.locator('#card-kg\\.d')).toBeInViewport();

    await cell(page, 'kg.ek', 1152).click();
    await expect(cell(page, 'kg.rho', 0)).toHaveClass(/\bsrc-direct\b/);
    await expect(page.locator('[data-step="kg.tHat"]:is(.selected, .src-direct, .src-indirect)')).toHaveCount(0);
    await expect(panel.locator('p').first()).toHaveText('ek[1152] ← ρ：ρ[0]');

    await page.keyboard.press('Escape');
    await expect(page.locator('.selected, .src-direct, .src-indirect')).toHaveCount(0);
    await expect(panel).toHaveText(EMPTY_PANEL);

    await cell(page, 'kg.d', 0).click();
    await expect(panel).toContainText('没有上游');
  });

  test('highlights stay distinguishable in grayscale', async ({ page }) => {
    await page.goto('./');
    await cell(page, 'kg.ek', 1).click();
    await page.mouse.move(0, 0);
    // Rec. 709 luma of the cell background, the weights CSS grayscale() uses; transparent = white page.
    const look = (step: string, i: number) => cell(page, step, i).evaluate((el) => {
      const cs = getComputedStyle(el);
      const [r, g, b, a = 1] = cs.backgroundColor.match(/[\d.]+/g)!.map(Number);
      return { gray: a === 0 ? 255 : 0.2126 * r + 0.7152 * g + 0.0722 * b, ring: cs.boxShadow };
    });
    const [selected, direct, indirect] = [await look('kg.ek', 1), await look('kg.tHat', 0), await look('kg.sHat', 0)];
    expect(255 - indirect.gray, 'indirect fill visible on white').toBeGreaterThanOrEqual(35);
    expect(indirect.gray - direct.gray, 'direct fill darker than indirect').toBeGreaterThanOrEqual(30);
    expect(indirect.ring).toBe('none');
    expect(direct.ring).toContain('1px');
    expect(selected.ring).toContain('2px');
  });
});

test.describe('story3 keyboard and narrow', () => {
  test('keyboard: one tab stop per grid, arrows move, Enter selects, Escape clears', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const focusedBlock = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.block ?? '');
    for (let n = 0; n < 400 && (await focusedBlock()) !== 'kg.ek'; n++) await page.keyboard.press('Tab');
    expect(await focusedBlock()).toBe('kg.ek');
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none');

    const active = page.locator('[data-block="kg.ek"] .active');
    await page.keyboard.press('ArrowRight');
    await expect(active).toHaveAttribute('data-index', '1');
    await page.keyboard.press('Enter');
    await expect(cell(page, 'kg.ek', 1)).toHaveClass(/\bselected\b/);
    await expect(cell(page, 'kg.tHat', 0)).toHaveClass(/\bsrc-direct\b/);
    await expect(cell(page, 'kg.tHat', 1)).toHaveClass(/\bsrc-direct\b/);
    await expect(page.locator('#panel')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('#panel')).toContainText('ek[1] ←');
    await page.keyboard.press('Escape');
    await expect(page.locator('.selected, .src-direct, .src-indirect')).toHaveCount(0);
    await expect(page.locator('#panel')).toHaveText(EMPTY_PANEL);

    // Clamped at the edges.
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp']) await page.keyboard.press(key);
    await expect(active).toHaveAttribute('data-index', '0');
    await page.keyboard.press('ArrowDown');
    await expect(active).toHaveAttribute('data-index', '16');

    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-block="kg.ek"]'))).toBe(false);
  });

  // Review F-a2e0484d8077: returning keyboard focus to a grid scrolled away from its active cell must reveal that cell.
  test('keyboard focus reveals the active cell; a click is not scrolled away', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const grid = page.locator('[data-block="kg.ek"]');
    const activeVisible = () =>
      grid.evaluate((g) => {
        const a = g.querySelector<HTMLElement>('.active')!;
        return a.offsetTop >= g.scrollTop && a.offsetTop + a.offsetHeight <= g.scrollTop + g.clientHeight;
      });
    const focusedBlock = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.block ?? '');
    const tabToEk = async () => {
      for (let n = 0; n < 400 && (await focusedBlock()) !== 'kg.ek'; n++) await page.keyboard.press('Tab');
      expect(await focusedBlock()).toBe('kg.ek');
    };

    await tabToEk();
    await page.keyboard.press('ArrowRight');
    await expect(grid.locator('.active')).toHaveAttribute('data-index', '1');
    await grid.evaluate((g) => (g.scrollTop = g.scrollHeight));
    expect(await activeVisible()).toBe(false);
    await page.locator('#in-d').focus();
    await tabToEk();
    await expect(grid.locator('.active')).toHaveAttribute('data-index', '1');
    expect(await activeVisible()).toBe(true);

    // Mouse: the clicked cell is already on screen, so focusing the grid must not scroll it out from under the pointer.
    await page.locator('#in-d').focus();
    await grid.evaluate((g) => (g.scrollTop = g.scrollHeight));
    const before = await grid.evaluate((g) => g.scrollTop);
    await cell(page, 'kg.ek', 1183).click();
    await expect(cell(page, 'kg.ek', 1183)).toHaveClass(/\bselected\b/);
    expect(await grid.evaluate((g) => g.scrollTop)).toBe(before);
  });

  test.describe('375px viewport', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('no page-wide horizontal scroll, panel docked at the bottom, grids scroll inside', async ({ page }) => {
      await page.goto('./');
      await expect(page.locator('#badge')).toHaveText(BADGE_OK);
      const scrollWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
      expect(await scrollWidth()).toBeLessThanOrEqual(375);
      const box = (await page.locator('#panel').boundingBox())!;
      expect(Math.abs(box.y + box.height - 812)).toBeLessThanOrEqual(2);
      expect(box.width).toBeGreaterThanOrEqual(360);
      expect(await page.locator('[data-block="kg.A"]').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

      // ek[1100] packs t̂ coefficient 733 (poly 2, row 45, column 13): far outside the block's initial view.
      for (const [ek, t] of [[1100, 733], [1, 0]]) {
        await cell(page, 'kg.ek', ek).click();
        const target = cell(page, 'kg.tHat', t);
        await expect(target).toHaveClass(/\bsrc-direct\b/);
        const inside = await target.evaluate((el) => {
          const [c, g] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()];
          return c.top >= g.top - 1 && c.bottom <= g.bottom + 1 && c.left >= g.left - 1 && c.right <= g.right + 1;
        });
        expect(inside, `t̂[${t}] scrolled into view inside its block`).toBe(true);
      }

      await page.locator('#in-d').fill(DEFAULT.d.slice(1));
      await page.locator('#btn-run').click();
      await expect(page.locator('#err-d')).toHaveText('d 必须是 64 个十六进制字符（32 字节）');
      expect(await scrollWidth()).toBeLessThanOrEqual(375);
    });

    test('tabbing never leaves the focused element behind the bottom panel', async ({ page }) => {
      await page.goto('./');
      await expect(page.locator('#badge')).toHaveText(BADGE_OK);
      const hidden: string[] = [];
      let stops = 0;
      for (; stops < 100; stops++) {
        await page.keyboard.press('Tab');
        const r = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          if (el === document.body) return null;
          const [box, panel] = [el.getBoundingClientRect(), document.getElementById('panel')!.getBoundingClientRect()];
          return { name: el.dataset.block ?? el.dataset.copy ?? (el.id || el.tagName), obscured: box.bottom > panel.top + 1 };
        });
        if (!r) break;
        if (r.obscured) hidden.push(r.name);
      }
      expect(stops).toBeGreaterThan(60);
      expect(hidden).toEqual([]);
    });
  });
});

test.describe('story4 recompute', () => {
  test('random seed recomputes every byte behind a busy state', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const before = { ek: await hexOf(page, 'kg.ek'), c: await hexOf(page, 'en.c'), K: await hexOf(page, 'en.K') };
    await page.evaluate(() => {
      const w = window as unknown as { __busySeen?: boolean };
      new MutationObserver(() => {
        const busy = ['btn-run', 'btn-random', 'btn-reset'].every((id) => (document.getElementById(id) as HTMLButtonElement).disabled);
        if (busy && document.getElementById('status')!.textContent!.includes('计算中…')) w.__busySeen = true;
      }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    });

    await page.locator('#btn-random').click();
    await expect(page.locator('#in-d')).not.toHaveValue(DEFAULT.d, { timeout: 5000 });
    await expect(page.locator('#status')).toHaveText('', { timeout: 5000 });
    expect(await page.evaluate(() => (window as unknown as { __busySeen?: boolean }).__busySeen)).toBe(true);

    await expect(page.locator('#in-z')).not.toHaveValue(DEFAULT.z);
    await expect(page.locator('#in-m')).not.toHaveValue(DEFAULT.m);
    expect(await hexOf(page, 'kg.d')).toBe(await page.locator('#in-d').inputValue());
    expect(await hexOf(page, 'kg.ek')).not.toBe(before.ek);
    expect(await hexOf(page, 'en.c')).not.toBe(before.c);
    expect(await hexOf(page, 'en.K')).not.toBe(before.K);
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    expect(await hexOf(page, 'en.K')).toBe(await hexOf(page, 'de.K'));
    await expect(page.locator('#kg-source')).toContainText('随机种子（浏览器 crypto.getRandomValues）');
    // The intro must not claim the exchange below still runs on the NIST vector.
    await expect(page.locator('.intro')).not.toContainText('下面是一次用 NIST 官方测试向量跑完的');
    await expect(page.locator('.intro')).toContainText('默认例子用 NIST 官方测试向量');
    for (const id of ['btn-run', 'btn-random', 'btn-reset']) await expect(page.locator(`#${id}`)).toBeEnabled();
  });

  test('invalid seeds keep the old result; reset restores the NIST vector', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const ek = await hexOf(page, 'kg.ek');
    const K = await hexOf(page, 'de.K');

    await page.locator('#in-d').fill(DEFAULT.d.slice(1));
    await page.locator('#btn-run').click();
    await expect(page.locator('#err-d')).toHaveText('d 必须是 64 个十六进制字符（32 字节）');
    await expect(page.locator('#in-d')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#btn-run')).toBeEnabled();
    expect(await hexOf(page, 'kg.ek')).toBe(ek);
    expect(await hexOf(page, 'de.K')).toBe(K);

    await page.locator('#in-z').fill('');
    await page.locator('#btn-run').click();
    await expect(page.locator('#err-z')).toHaveText('z 不能为空');

    await page.locator('#in-m').fill('g'.repeat(64));
    await page.locator('#btn-run').click();
    await expect(page.locator('#err-m')).toContainText('只能包含 0-9、a-f');
    expect(await hexOf(page, 'kg.ek')).toBe(ek);

    await page.locator('#btn-reset').click();
    await expect(page.locator('#err-d, #err-z, #err-m')).toHaveText(['', '', '']);
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
    await expect(page.locator('#in-d')).toHaveValue(DEFAULT.d);
    await expect(page.locator('#in-z')).toHaveValue(DEFAULT.z);
    await expect(page.locator('#in-m')).toHaveValue(DEFAULT.m);
    expect(await hexOf(page, 'kg.ek')).toBe(keygenVector(26).ek.toLowerCase());
    expect(await hexOf(page, 'de.K')).toBe(K);
    await expect(page.locator('#kg-source')).toHaveText('来源：NIST ACVP ML-KEM-keyGen-FIPS203 tcId=26');
  });

  test('recompute clears the old selection and tracing still works', async ({ page }) => {
    await page.goto('./');
    await cell(page, 'kg.ek', 1).click();
    await expect(page.locator('[data-step="kg.tHat"].src-direct')).toHaveCount(2);

    await page.locator('#btn-random').click();
    await expect(page.locator('#in-d')).not.toHaveValue(DEFAULT.d, { timeout: 5000 });
    await expect(page.locator('#status')).toHaveText('', { timeout: 5000 });
    await expect(page.locator('.selected, .src-direct, .src-indirect')).toHaveCount(0);
    await expect(page.locator('#panel')).toHaveText(EMPTY_PANEL);

    await cell(page, 'kg.ek', 1).click();
    await expect(cell(page, 'kg.tHat', 0)).toHaveClass(/\bsrc-direct\b/);
    await expect(cell(page, 'kg.tHat', 1)).toHaveClass(/\bsrc-direct\b/);
    await expect(page.locator('[data-step="kg.tHat"].src-direct')).toHaveCount(2);
  });
});

test.describe('story5 another vector', () => {
  test.describe('with clipboard', () => {
    test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

    test('pasted tcId 27 seeds reproduce ek/dk and copy as hex', async ({ page }) => {
      const v = keygenVector(27);
      await page.goto('./');
      await expect(page.locator('#badge')).toHaveText(BADGE_OK);
      await page.locator('#in-d').fill('  ' + v.d.toUpperCase() + ' ');
      await page.locator('#in-z').fill(v.z.toLowerCase());
      await page.locator('#btn-run').click();
      await expect(page.locator('#kg-source')).toContainText('手动输入');
      expect(await hexOf(page, 'kg.ek')).toBe(v.ek.toLowerCase());
      expect(await hexOf(page, 'kg.dk')).toBe(v.dk.toLowerCase());
      await expect(page.locator('#badge')).toHaveText(BADGE_OK);

      for (const [id, len] of [['kg.ek', 2368], ['kg.dk', 4800]] as const) {
        const btn = page.locator(`#card-${id.replace('.', '\\.')} .copy`);
        await btn.click();
        await expect(btn).toHaveText('已复制');
        const text = await page.evaluate(() => navigator.clipboard.readText());
        expect(text).toBe((id === 'kg.ek' ? v.ek : v.dk).toLowerCase());
        expect(text).toHaveLength(len);
        await expect(btn).toHaveText('复制', { timeout: 3000 });
      }
    });
  });

  test('clipboard failure shows an inline fallback', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
    });
    await page.goto('./');
    await page.locator('#card-kg\\.ek .copy').click();
    await expect(page.locator('#card-kg\\.ek .copy-msg')).toHaveText('复制失败，请手动选中');
    await expect(page.locator('#card-kg\\.ek .copy')).toHaveText('复制');
  });
});

test.describe('story6 implicit rejection', () => {
  test('tampered ciphertext yields K = J(z||c), untick restores K', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const enK = await hexOf(page, 'en.K');

    await page.getByLabel('篡改密文（翻转 c[0] 最低位）').check();
    await expect(page.locator('#de-verdict')).toContainText('c′ ≠ c → 隐式拒绝，K = K̄ = J(z‖c)');
    await expect(cell(page, 'de.c', 0)).toHaveClass(/\btampered\b/);
    await expect(page.locator('.tampered')).toHaveCount(1);
    const [dc0, ec0] = [await cell(page, 'de.c', 0).textContent(), await cell(page, 'en.c', 0).textContent()];
    expect(parseInt(dc0!, 16) ^ parseInt(ec0!, 16)).toBe(1);
    const [z, c, K] = [await hexOf(page, 'kg.z'), await hexOf(page, 'de.c'), await hexOf(page, 'de.K')];
    expect(K).not.toBe(enK);
    expect(K).toBe(await hexOf(page, 'de.Kbar'));
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    expect(createHash('shake256', { outputLength: 32 }).update(Buffer.from(z + c, 'hex')).digest('hex')).toBe(K);
    // For the manual Python cross-check in Task 14.
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/story6-zc.txt', `${z}\n${c}\n${K}\n`);

    await page.locator('#tamper').uncheck();
    await expect(page.locator('#de-verdict')).toContainText('c′ = c → 采用 K′');
    await expect(page.locator('.tampered')).toHaveCount(0);
    expect(await hexOf(page, 'de.K')).toBe(enK);
  });

  test('tamper switch follows the shown exchange when a seed is invalid', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    await page.locator('#in-d').fill('a');
    await page.locator('#tamper').click();
    await expect(page.locator('#err-d')).toHaveText('d 必须是 64 个十六进制字符（32 字节）');
    await expect(page.locator('#tamper')).not.toBeChecked();
    await expect(page.locator('#de-verdict')).toContainText('c′ = c → 采用 K′');
    await expect(page.locator('.tampered')).toHaveCount(0);

    // And the other way round: a tampered exchange stays ticked.
    await page.locator('#in-d').fill(DEFAULT.d);
    await page.locator('#tamper').check();
    await expect(page.locator('.tampered')).toHaveCount(1);
    await page.locator('#in-z').fill('');
    await page.locator('#tamper').click();
    await expect(page.locator('#err-z')).toHaveText('z 不能为空');
    await expect(page.locator('#tamper')).toBeChecked();
    await expect(page.locator('#de-verdict')).toContainText('c′ ≠ c → 隐式拒绝');
    await expect(page.locator('.tampered')).toHaveCount(1);
  });
});

test.describe('story7 tls key share', () => {
  test('key share is 11ec04c0 ‖ ek ‖ X25519 key and traces back to ek', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const ks = await hexOf(page, 'tls.keyShare');
    expect(ks).toHaveLength(2440);
    expect(ks.slice(0, 8)).toBe('11ec04c0');
    expect(ks.slice(8, 8 + 2368)).toBe(await hexOf(page, 'kg.ek'));
    expect(ks.slice(-64)).toMatch(/^8520f009[0-9a-f]{52}4e6a$/);
    await expect(page.locator('#card-tls\\.keyShare .size')).toHaveText('1220 字节');

    await cell(page, 'tls.keyShare', 4).click();
    await expect(cell(page, 'kg.ek', 0)).toHaveClass(/\bsrc-direct\b/);
    await page.locator('#panel a.jump[href="#card-kg.ek"]').click();
    await expect(page.locator('#card-kg\\.ek')).toBeInViewport();

    await cell(page, 'tls.keyShare', 1219).click();
    await expect(cell(page, 'tls.xPub', 31)).toHaveClass(/\bsrc-direct\b/);

    await cell(page, 'tls.keyShare', 0).click();
    await expect(page.locator('#panel')).toContainText('没有上游');

    const notes = page.locator('#tls .note');
    await expect(notes).toContainText(['1120 字节']);
    await expect(notes).toContainText(['64 字节']);

    await page.locator('#btn-random').click();
    await expect(page.locator('#in-d')).not.toHaveValue(DEFAULT.d, { timeout: 5000 });
    await expect(page.locator('#status')).toHaveText('', { timeout: 5000 });
    const ks2 = await hexOf(page, 'tls.keyShare');
    expect(ks2.slice(8, 8 + 2368)).not.toBe(ks.slice(8, 8 + 2368));
    expect(ks2.slice(8, 8 + 2368)).toBe(await hexOf(page, 'kg.ek'));
    expect(ks2.slice(0, 8) + ks2.slice(-64)).toBe(ks.slice(0, 8) + ks.slice(-64));
  });
});

test.describe('integration', () => {
  test('last ACVP keygen case end to end', async ({ page }) => {
    const v = keygenVector(50);
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    await page.locator('#in-d').fill(v.d);
    await page.locator('#in-z').fill(v.z);
    await page.locator('#in-m').fill('a'.repeat(64));
    await page.locator('#btn-run').click();
    await expect(page.locator('#kg-source')).toHaveText('来源：手动输入的种子');
    expect(await hexOf(page, 'kg.ek')).toBe(v.ek.toLowerCase());
    expect(await hexOf(page, 'kg.dk')).toBe(v.dk.toLowerCase());
    expect(await hexOf(page, 'en.m')).toBe('a'.repeat(64));
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const enK = await hexOf(page, 'en.K');
    expect(await hexOf(page, 'de.K')).toBe(enK);
    await expect(page.locator('#de-verdict')).toHaveText('c′ = c → 采用 K′');

    await page.locator('#tamper').check();
    await expect(page.locator('#de-verdict')).toHaveText('c′ ≠ c → 隐式拒绝，K = K̄ = J(z‖c)');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    expect(await hexOf(page, 'de.K')).not.toBe(enK);
    expect(await hexOf(page, 'kg.ek')).toBe(v.ek.toLowerCase());
  });

  test('error then successful retry', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    const ek = await hexOf(page, 'kg.ek');
    const d = page.locator('#in-d');
    await d.fill(DEFAULT.d.slice(1));
    await page.locator('#btn-run').click();
    await expect(page.locator('#err-d')).toHaveText('d 必须是 64 个十六进制字符（32 字节）');
    await expect(d).toHaveAttribute('aria-invalid', 'true');

    await d.press('End');
    await d.press('0');
    await page.locator('#btn-run').click();
    await expect(page.locator('#kg-source')).toHaveText('来源：手动输入的种子');
    await expect(page.locator('#err-d')).toHaveText('');
    await expect(d).not.toHaveAttribute('aria-invalid', 'true');
    expect(await hexOf(page, 'kg.d')).toBe(DEFAULT.d.slice(1) + '0');
    expect(await hexOf(page, 'kg.ek')).not.toBe(ek);
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
  });

  test('screenshots', async ({ page }) => {
    for (const { width, height } of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.locator('#badge')).toHaveText(BADGE_OK);
      const shot = (state: string) => page.screenshot({ path: `test-results/shots/${width}x${height}-${state}.png` });
      await shot('default');

      await cell(page, 'kg.ek', 1).click();
      await expect(page.locator('#panel')).toContainText('ek[1] ←');
      await shot('select-ek1');
      await page.keyboard.press('Escape');

      await page.locator('#in-d').fill(DEFAULT.d.slice(1));
      await page.locator('#btn-run').click();
      await expect(page.locator('#err-d')).toHaveText('d 必须是 64 个十六进制字符（32 字节）');
      await shot('d-error');

      await page.locator('#btn-reset').click();
      await expect(page.locator('#err-d')).toHaveText('');
      await page.locator('#tamper').check();
      await expect(page.locator('#de-verdict')).toContainText('隐式拒绝');
      await page.locator('#card-de\\.c').evaluate((el) => el.scrollIntoView());
      await shot('tampered');
    }
  });

  test('timings', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#badge')).toHaveText(BADGE_OK);
    // ms from clicking `trigger` until `target` mutates, measured inside the page.
    const timeUntil = (trigger: string, target: string) =>
      page.evaluate(([trigger, target]) => new Promise<number>((resolve) => {
        const t0 = performance.now();
        new MutationObserver((_, o) => { o.disconnect(); resolve(performance.now() - t0); })
          .observe(document.querySelector(target)!, { subtree: true, childList: true, characterData: true });
        document.querySelector<HTMLElement>(trigger)!.click();
      }), [trigger, target] as const);

    const recompute = await timeUntil('#btn-random', '#badge');
    const trace = await timeUntil('[data-step="de.K"][data-index="0"]', '#panel');
    console.log(`random reseed -> badge: ${recompute.toFixed(0)} ms; click de.K[0] -> panel: ${trace.toFixed(0)} ms`);
    expect(recompute).toBeLessThan(5000);
    expect(trace).toBeLessThan(1000);
  });
});
