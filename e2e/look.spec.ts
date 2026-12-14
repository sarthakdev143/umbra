import { test, expect, type Page } from '@playwright/test';

/**
 * The look of the game:
 *
 *   1. the colour grade is alive — the grain moves and the picture answers
 *      the investigator's fear,
 *   2. the prompt says what the key actually does.
 *
 * The grade used to sit at its defaults for the whole session: the grain was
 * frozen and the sanity never reached it.
 *
 * The runner renders in software at about a frame a second, so the test waits
 * for the picture to change rather than for a number of milliseconds.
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
  await page.waitForTimeout(2500);
};

interface Grade {
  time: number;
  grain: number;
  vignette: number;
  aberration: number;
  hallucination: number;
}

const readGrade = async (page: Page): Promise<Grade> =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: {
        render: {
          gradePass: {
            material: {
              uniforms: {
                uTime: { value: number };
                uGrain: { value: number };
                uVignette: { value: number };
                uAberration: { value: number };
                uHallucination: { value: number };
              };
            };
          };
          setDread: (v: number) => void;
        };
      };
    };
    const u = g.G.render.gradePass.material.uniforms;
    return {
      time: u.uTime.value,
      grain: u.uGrain.value,
      vignette: u.uVignette.value,
      aberration: u.uAberration.value,
      hallucination: u.uHallucination.value,
    };
  });

test.describe('the look of the game', () => {
  test('the colour grade moves and answers the fear', async ({ page }) => {
    test.setTimeout(480_000);
    await startSolo(page);

    const first = await readGrade(page);

    // The grain moves. A frozen grain reads as dirt on the lens.
    await expect
      .poll(async () => (await readGrade(page)).time, {
        timeout: 60_000,
        intervals: [500],
      })
      .toBeGreaterThan(first.time);

    const calm = await readGrade(page);

    // The fear turns the picture: the corners close in, the colours bleed
    // apart and the image warps. The grade follows the investigator's
    // sanity, so the sanity is what the test takes away.
    await expect
      .poll(
        async () => {
          await page.evaluate(() => {
            const g = (window as unknown as { __umbra: Record<string, never> })
              .__umbra as never as {
              G: { player: { sanity: number } | null };
            };
            // Low, but not zero: at zero the investigator dies.
            if (g.G.player) g.G.player.sanity = 10;
          });
          return (await readGrade(page)).grain;
        },
        { timeout: 90_000, intervals: [500] },
      )
      .toBeGreaterThan(calm.grain);

    const afraid = await readGrade(page);
    expect(afraid.vignette).toBeGreaterThan(calm.vignette);
    expect(afraid.aberration).toBeGreaterThan(calm.aberration);
    expect(afraid.hallucination).toBeGreaterThan(calm.hallucination);
  });

  test('the prompt tells the truth about the torch', async ({ page }) => {
    test.setTimeout(480_000);
    await startSolo(page);

    const prompt = async (): Promise<string> =>
      page.evaluate(() =>
        (document.getElementById('prompt')?.textContent ?? '').trim(),
      );

    const before = await prompt();
    expect(before.toLowerCase()).toContain('torch');

    // Switch the torch off and the prompt asks for the other thing.
    await page.keyboard.press('KeyF');
    await expect.poll(prompt, { timeout: 60_000, intervals: [500] }).not.toBe(before);

    const after = await prompt();
    expect(after.toLowerCase()).toContain('torch');
  });
});
