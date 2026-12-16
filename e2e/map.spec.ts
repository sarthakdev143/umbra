import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, LOBBY_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery } from './helpers';

/**
 * The floor plan:
 *
 *   1. it opens with M during a contract and closes with the same key,
 *   2. it is drawn from the level's own rooms, so it is the building and not
 *      a picture of one,
 *   3. it says which floor it is drawing.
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
  await page.waitForTimeout(2500);
};

test.describe('the floor plan', () => {
  test('the plan opens, draws the building and closes again', async ({ page }) => {
    test.setTimeout(720_000);
    await startSolo(page);

    // It opens with M.
    await page.keyboard.press('KeyM');
    await expect(page.locator('#map')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    // The plan is drawn on a frame, so the sheet is waited for: the
    // runner draws at about a frame a second.
    const readPlan = async () =>
      page.evaluate(() => {
        const canvas = document.getElementById(
          'map-canvas',
        ) as HTMLCanvasElement | null;
        if (!canvas) return null;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        // The sheet is a near-black background; the rooms are a slate grey and
        // the marks are bright. Counting both says the plan was really drawn.
        let drawn = 0;
        let rooms = 0;
        for (let i = 0; i < data.length; i += 4) {
          const sum = data[i] + data[i + 1] + data[i + 2];
          if (sum > 60) drawn += 1;
          if (
            Math.abs(data[i] - 24) < 8 &&
            Math.abs(data[i + 1] - 34) < 8 &&
            Math.abs(data[i + 2] - 44) < 8
          ) {
            rooms += 1;
          }
        }
        const summary =
          document.getElementById('map-summary')?.textContent?.trim() ?? '';
        return { drawn, rooms, width: canvas.width, height: canvas.height, summary };
      });

    await expect
      .poll(async () => (await readPlan())?.rooms ?? 0, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeGreaterThan(2000);

    const plan = await readPlan();
    expect(plan).not.toBeNull();
    if (!plan) return;

    // The sheet is a real canvas.
    expect(plan.width).toBeGreaterThan(100);
    expect(plan.height).toBeGreaterThan(100);

    // The building's rooms are on it.
    expect(plan.rooms).toBeGreaterThan(2000);

    // And the marks are on it.
    expect(plan.drawn).toBeGreaterThan(plan.rooms);

    // It says which floor it is drawing.
    expect(plan.summary).toContain('floor');

    // The same key closes it again.
    await page.keyboard.press('KeyM');
    await expect(page.locator('#map')).not.toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
  });

  test('the plan does not open outside a contract', async ({ page }) => {
    test.setTimeout(720_000);
    await boot(page, relayQuery());

    // At the menu there is no building to draw, so the plan stays shut.
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(800);
    const open = await page.evaluate(
      () => !!document.getElementById('map')?.classList.contains('active'),
    );
    expect(open).toBe(false);
  });
});
