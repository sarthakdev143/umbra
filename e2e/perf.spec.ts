import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, LOBBY_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery } from './helpers';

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

/** Start a solo contract and wait for the HUD. */
const startSolo = async (page: Page) => {
  await boot(page, relayQuery());
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, {
    timeout: LOBBY_TIMEOUT,
  });
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
  await page.waitForTimeout(2000);
};

test.describe('the performance overlay', () => {
  test('it reports the frame rate and what the frame costs', async ({ page }) => {
    test.setTimeout(720_000);
    await startSolo(page);

    // It is hidden until it is asked for.
    await expect(page.locator('#perf')).toBeHidden();

    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeVisible({ timeout: QUICK_TIMEOUT });

    // The numbers arrive once the overlay has measured a few frames.
    await expect
      .poll(async () => page.locator('#perf').textContent(), {
        timeout: LOBBY_TIMEOUT,
        intervals: [500],
      })
      .toMatch(/fps/);
    const text = (await page.locator('#perf').textContent()) ?? '';
    expect(text).toMatch(/draw calls/);
    expect(text).toMatch(/tris/);

    // And it goes away again.
    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeHidden({ timeout: QUICK_TIMEOUT });
  });
});
