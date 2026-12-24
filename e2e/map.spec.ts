import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery, startSolo } from './helpers';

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

/** What the plan shows, and what it should show. */
interface PlanReading {
  /** Pixels painted with the plan's room fill, INK.room (#223140). */
  roomPixels: number;
  /** Pixels brighter than the sheet's near-black ground. */
  drawnPixels: number;
  width: number;
  height: number;
  /** The line the plan prints under its title. */
  summary: string;
  /** The floor name the investigator's own height implies. */
  expectedFloor: string;
}

/**
 * Wait until there is a building to draw and a live contract to draw it in.
 *
 * The plan is built from the level, and M only opens it during a contract:
 * a key pressed at the menu is a toast, not a plan.
 */
const waitForPlan = async (page: Page): Promise<void> => {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const g = (
            window as unknown as {
              __umbra: { phase: string; G: { map: unknown; level: unknown } };
            }
          ).__umbra;
          return g.phase === 'in_game' && !!g.G.map && !!g.G.level;
        }),
      { timeout: HUD_TIMEOUT, intervals: [500] },
    )
    .toBe(true);
};

test.describe('the floor plan', () => {
  test('the plan opens, draws the building and closes again', async ({ page }) => {
    test.setTimeout(720_000);
    await startSolo(page);
    await waitForPlan(page);

    // It opens with M.
    await page.keyboard.press('KeyM');
    await expect(page.locator('#map')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    // The plan is drawn on a frame, so the sheet is waited for: the
    // runner draws at about a frame a second.
    const readPlan = async (): Promise<PlanReading | null> =>
      page.evaluate(() => {
        const canvas = document.getElementById(
          'map-canvas',
        ) as HTMLCanvasElement | null;
        if (!canvas) return null;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        // The sheet is a near-black ground, the rooms are the plan's own room
        // fill, and everything else on it - the hall floor, the grid, the
        // edges, the marks - is a different shade. Counting the room fill says
        // the level's rooms were really drawn; a colour the sheet does not use
        // would count something else and say nothing.
        let roomPixels = 0;
        let drawnPixels = 0;
        for (let i = 0; i < data.length; i += 4) {
          const sum = data[i] + data[i + 1] + data[i + 2];
          if (sum > 60) drawnPixels += 1;
          if (
            Math.abs(data[i] - 34) < 8 &&
            Math.abs(data[i + 1] - 49) < 8 &&
            Math.abs(data[i + 2] - 64) < 8
          ) {
            roomPixels += 1;
          }
        }
        const summary =
          document.getElementById('map-summary')?.textContent?.trim() ?? '';
        // The floor the plan should name is the one the investigator stands
        // on: the room floor nearest their height, named the way the plan
        // names a floor. It is worked out here from the player's own position
        // and the level's own rooms, not read back off the plan.
        const g = (
          window as unknown as {
            __umbra: {
              player: { position: { y: number } } | null;
              G: {
                level: { rooms: { floor: number; baseY: number }[] } | null;
              };
            };
          }
        ).__umbra;
        const y = g.player ? g.player.position.y : 0;
        const rooms = g.G.level?.rooms ?? [];
        let floor = 0;
        let bestGap = Infinity;
        for (const room of rooms) {
          const gap = Math.abs(room.baseY - y);
          if (gap < bestGap) {
            bestGap = gap;
            floor = room.floor;
          }
        }
        const expectedFloor =
          floor === 0 ? 'Ground floor' : floor === 1 ? 'Upstairs' : 'Floor ' + floor;
        return {
          roomPixels,
          drawnPixels,
          width: canvas.width,
          height: canvas.height,
          summary,
          expectedFloor,
        };
      });

    await expect
      .poll(async () => (await readPlan())?.roomPixels ?? 0, {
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
    expect(plan.roomPixels).toBeGreaterThan(2000);

    // And the rest of the sheet is drawn as well, not just the rooms.
    expect(plan.drawnPixels).toBeGreaterThan(plan.roomPixels);

    // It says which floor it is drawing, and it is the floor the investigator
    // is standing on - not just any floor.
    expect(plan.summary).toMatch(new RegExp('^' + plan.expectedFloor + '(\\s|$)'));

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
    // The wait has to outlast a plan that was going to open: the plan is
    // drawn on a frame, and the runner draws at about a frame a second, so
    // eight hundred milliseconds was not long enough for a slow open to
    // have happened and the check could not have failed.
    await page.waitForTimeout(10_000);
    const open = await page.evaluate(
      () => !!document.getElementById('map')?.classList.contains('active'),
    );
    expect(open).toBe(false);
  });
});
