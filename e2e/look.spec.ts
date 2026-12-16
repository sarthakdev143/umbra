import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, LOBBY_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery } from './helpers';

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
    test.setTimeout(720_000);
    await startSolo(page);

    const first = await readGrade(page);

    // The grain moves. A frozen grain reads as dirt on the lens.
    await expect
      .poll(async () => (await readGrade(page)).time, {
        timeout: LOBBY_TIMEOUT,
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
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(calm.grain);

    // The grade is lerped towards the fear, so each of the three is
    // waited for rather than read once: a runner that draws at about a frame
    // a second has not caught up by the time the grain has.
    const afraid = async (): Promise<Grade> => {
      await page.evaluate(() => {
        const g = (window as unknown as { __umbra: Record<string, never> })
          .__umbra as never as {
          G: { player: { sanity: number } | null };
        };
        // Low, but not zero: at zero the investigator dies.
        if (g.G.player) g.G.player.sanity = 10;
      });
      return readGrade(page);
    };

    await expect
      .poll(async () => (await afraid()).vignette, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeGreaterThan(calm.vignette);
    await expect
      .poll(async () => (await afraid()).aberration, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeGreaterThan(calm.aberration);
    await expect
      .poll(async () => (await afraid()).hallucination, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeGreaterThan(calm.hallucination);
  });

  test('the prompt tells the truth about the torch', async ({ page }) => {
    test.setTimeout(720_000);
    await startSolo(page);

    const prompt = async (): Promise<string> =>
      page.evaluate(() =>
        (document.getElementById('prompt')?.textContent ?? '').trim(),
      );

    const before = await prompt();
    expect(before.toLowerCase()).toContain('torch');

    // Switch the torch off and the prompt asks for the other thing.
    await page.keyboard.press('KeyF');
    await expect
      .poll(prompt, { timeout: LOBBY_TIMEOUT, intervals: [500] })
      .not.toBe(before);

    const after = await prompt();
    expect(after.toLowerCase()).toContain('torch');
  });
});
