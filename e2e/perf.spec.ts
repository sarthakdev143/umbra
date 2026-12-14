import { test, expect, type Page } from '@playwright/test';

/**
 * The performance overlay.
 *
 * Every frame rate this repository has measured came from software rendering
 * on a hosted runner, so the numbers on a real machine have never been read.
 * The overlay lets a player read them, and the draw call and triangle counts
 * are the numbers that decide whether a browser can hold a frame rate.
 *
 * The runner renders in software, so the timeouts are generous.
 */

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';

const boot = async (page: Page, query = '') => {
  await page.goto(BASE + '/' + query, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  await page.waitForFunction(
    () => (window as unknown as { __umbra?: unknown }).__umbra !== undefined,
    { timeout: 90_000 },
  );
};

/** Start a solo contract and wait for the HUD. */
const startSolo = async (page: Page) => {
  await boot(page, '?relay=' + encodeURIComponent(RELAY));
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
  await page.waitForTimeout(2000);
};

test.describe('the performance overlay', () => {
  test('it reports the frame rate and what the frame costs', async ({ page }) => {
    test.setTimeout(480_000);
    await startSolo(page);

    // It is hidden until it is asked for.
    await expect(page.locator('#perf')).toBeHidden();

    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeVisible({ timeout: 20_000 });

    // The numbers arrive once the overlay has measured a few frames.
    await expect
      .poll(async () => page.locator('#perf').textContent(), {
        timeout: 60_000,
        intervals: [500],
      })
      .toMatch(/fps/);
    const text = (await page.locator('#perf').textContent()) ?? '';
    expect(text).toMatch(/draw calls/);
    expect(text).toMatch(/tris/);

    // And it goes away again.
    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeHidden({ timeout: 20_000 });
  });
});
