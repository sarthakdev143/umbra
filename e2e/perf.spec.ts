import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, LOBBY_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery } from './helpers';

/**
 * The performance overlay.
 *
 * Every frame rate this repository has measured came from software rendering
 * on a hosted runner, so the numbers on a real machine have never been read.
 * The overlay is what lets a player read them, and the draw call and
 * triangle counts are the numbers that decide whether a browser can hold a
 * frame rate at all.
 *
 * The runner renders in software, so the timeouts are generous. What the
 * runner can prove is that the overlay reports what it measured, with its
 * units, and that it says so when a number is missing.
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
  test('it reports what the frame costs on this machine', async ({ page }) => {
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

    // The frame rate and the frame time, in the units they are measured in.
    expect(text).toMatch(/\d+ fps/);
    expect(text).toMatch(/\d+\.\d ms\/frame/);

    // The JavaScript the game's own frame work cost, against its budget.
    expect(text).toMatch(/JS \d+\.\d ms/);

    // The draw calls and the triangles of the frame that was drawn last.
    expect(text).toMatch(/scene \d+ calls/);
    expect(text).toMatch(/\d+\.\dk tris/);

    // The frame's own totals, the post-processing chain included.
    expect(text).toMatch(/frame \d+ calls/);
    expect(text).toMatch(/\d+ passes/);

    // The lights the shader carried, and the ones that cast a shadow.
    expect(text).toMatch(/\d+ lights/);
    expect(text).toMatch(/\d+ shadow casters/);

    // The budget every number was measured against.
    expect(text).toMatch(/budget/);

    // The preset and the resolution the picture is drawn at.
    expect(text).toMatch(/quality (low|medium|high|ultra)/);
    expect(text).toMatch(/scale \d\.\d/);

    // And it goes away again.
    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeHidden({ timeout: QUICK_TIMEOUT });
  });
});
