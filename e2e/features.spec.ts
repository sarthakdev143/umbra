import { test, expect } from '@playwright/test';

/**
 * Feature-level checks for the objective item and the voice channel.
 *
 * The objective item must appear in the world AND at the same place on every client,
 * because both sides rebuild the level from the shared seed.
 */

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';

const boot = async (page: import('@playwright/test').Page, query: string) => {
  await page.goto(BASE + '/' + query, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await page.waitForFunction(
    () => (window as unknown as { __umbra?: unknown }).__umbra !== undefined,
    { timeout: 60_000 },
  );
};

interface ObjectiveProbe {
  id: string | null;
  kind: string | null;
  pos: { x: number; y: number; z: number } | null;
  destroyed: boolean;
}

const readObjective = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: { G: { objectives?: unknown } } })
      .__umbra;
    const sys = g.G.objectives as
      { item: ObjectiveProbe | null; destroyed(): boolean } | undefined;
    if (!sys) return null;
    const item = sys.item;
    return {
      id: item?.id ?? null,
      kind: item?.kind ?? null,
      pos: item ? { x: item.pos.x, y: item.pos.y, z: item.pos.z } : null,
      destroyed: sys.destroyed(),
    };
  });

test.describe('objective item', () => {
  test('the item is placed in the world, and in the same place on every client', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);
    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 30_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 30_000 });

    // Choose the bone contract before loading in.
    await a.selectOption('#lobby-objective', 'bone');
    await a.click('#btn-start');
    await expect(a.locator('#hud.active')).toHaveClass(/active/, { timeout: 120_000 });
    await expect(b.locator('#hud.active')).toHaveClass(/active/, { timeout: 120_000 });

    const itemA = await readObjective(a);
    const itemB = await readObjective(b);

    expect(itemA).not.toBeNull();
    expect(itemA?.kind).toBe('bone');
    // Determinism: both clients place the item in the same spot.
    expect(itemB?.pos).toEqual(itemA?.pos);

    await ctxA.close();
    await ctxB.close();
  });
});

test.describe('voice chat', () => {
  test('the microphone is acquired and push-to-talk engages', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);
    await boot(page, relay);
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 30_000 });

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (
              window as unknown as {
                __umbra: { G: { voice?: { enabled?: boolean; supported?: boolean } } };
              }
            ).__umbra;
            const v = g.G.voice;
            return v ? { supported: v.supported, enabled: v.enabled } : null;
          }),
        { timeout: 30_000 },
      )
      .toMatchObject({ supported: true, enabled: true });

    // Hold V and confirm the transmitting indicator appears.
    await page.keyboard.down('KeyV');
    await expect(page.locator('#voice')).toHaveClass(/active/, { timeout: 15_000 });
    await page.keyboard.up('KeyV');

    await ctx.close();
  });
});
