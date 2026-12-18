import { test, expect } from '@playwright/test';
import { LOBBY_TIMEOUT, QUICK_TIMEOUT, startSolo } from './helpers';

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
 * units, that it says so when a number is missing, and that the format is
 * the one the renderer writes - the overlay is not allowed to invent a
 * second format of its own.
 */

/**
 * The overlay's six lines, in the order the renderer writes them.
 *
 * The separator is the middle dot the renderer prints between a number and
 * its unit, so the lines are matched as they are written and not as a bag
 * of words: a line that loses its separator, or its budget, is a different
 * format and not the same one.
 */
const OVERLAY_LINES: readonly RegExp[] = [
  /^\d+ fps \u00b7 \d+\.\d ms\/frame \(target \d+\.\d ms\)$/,
  /^JS \d+\.\d ms \(budget \d+ ms\)$/,
  /^scene \d+ calls \u00b7 \d+\.\dk tris \(budget \d+ \u00b7 \d+\.\dk\)$/,
  /^frame \d+ calls \u00b7 \d+\.\dk tris \u00b7 \d+ passes$/,
  /^\d+ lights \u00b7 \d+ shadow casters \(budget \d+ \u00b7 \d+\)$/,
  /^quality (low|medium|high|ultra) \u00b7 scale \d+\.\d{2}$/,
];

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
      .toMatch(/quality (low|medium|high|ultra)/);

    const text = (await page.locator('#perf').textContent()) ?? '';
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    // Six lines, and every one of them the line the renderer writes.
    expect(lines).toHaveLength(OVERLAY_LINES.length);
    for (let index = 0; index < OVERLAY_LINES.length; index += 1) {
      expect(lines[index], 'overlay line ' + (index + 1)).toMatch(OVERLAY_LINES[index]);
    }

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

    // The numbers are not zero. A frame that drew nothing and lit nothing
    // still prints scene 0 calls and 0 lights, and the checks above are
    // happy with both.
    const sceneCalls = Number(/^scene (\d+) calls/.exec(lines[2])?.[1] ?? 0);
    expect(sceneCalls).toBeGreaterThan(0);

    const sceneTris = Number(/([\d.]+)k tris/.exec(lines[2])?.[1] ?? 0);
    expect(sceneTris).toBeGreaterThan(0);

    const frameCalls = Number(/^frame (\d+) calls/.exec(lines[3])?.[1] ?? 0);
    expect(frameCalls).toBeGreaterThan(0);

    // The lights the frame carried: a building with no light in it is a
    // building the game has not built.
    const lights = Number(/^(\d+) lights/.exec(lines[4])?.[1] ?? 0);
    expect(lights).toBeGreaterThan(0);

    // The preset and the resolution the picture is drawn at.
    expect(text).toMatch(/quality (low|medium|high|ultra)/);
    expect(text).toMatch(/scale \d\.\d/);

    // And it goes away again.
    await page.keyboard.press('F3');
    await expect(page.locator('#perf')).toBeHidden({ timeout: QUICK_TIMEOUT });
  });
});
