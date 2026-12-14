import { test, expect, type Page } from '@playwright/test';

/**
 * The core systems:
 *
 *   1. the host receives its own authoritative state on the relay transport, so the
 *      AI investigators and the world's events are visible to it,
 *   2. every tool in the loadout can be selected, including the ghost book and
 *      anything bought in the truck shop,
 *   3. what the shop sold survives a reload.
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

/** The state the debug handle exposes for these checks. */
interface CoreState {
  avatars: number;
  bots: number;
  carrying: string | null;
  inventory: string[];
  owned: Record<string, number>;
  upgrades: Record<string, number>;
  money: number;
}

const read = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: {
        avatars: Map<string, unknown>;
        bots: unknown[];
        equipment: {
          carrying: string | null;
          inventory: string[];
        } | null;
        economy: {
          money: number;
          owned: Record<string, number>;
          upgrades: Record<string, number>;
        } | null;
      };
    };
    return {
      avatars: g.G.avatars.size,
      bots: g.G.bots.length,
      carrying: g.G.equipment?.carrying ?? null,
      inventory: g.G.equipment?.inventory ?? [],
      owned: g.G.economy?.owned ?? {},
      upgrades: g.G.economy?.upgrades ?? {},
      money: g.G.economy?.money ?? -1,
    } as unknown as CoreState;
  });

/** Start a solo contract and wait for the HUD. */
const startSolo = async (page: Page) => {
  await boot(page, '?relay=' + encodeURIComponent(RELAY));
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
  await page.waitForTimeout(2000);
};

test.describe('the core systems', () => {
  test('the host sees the AI investigators that share its room', async ({ page }) => {
    test.setTimeout(480_000);
    await startSolo(page);

    // The bots travel in the authoritative snapshot. The relay never echoes a
    // broadcast back to its sender, so the host has to be given its own snapshot
    // locally or the investigators that share the room never appear.
    await expect
      .poll(async () => (await read(page)).avatars, {
        timeout: 60_000,
        intervals: [500],
      })
      .toBeGreaterThan(0);

    const state = await read(page);
    expect(state.bots).toBeGreaterThan(0);
  });

  test('every tool in the loadout can be selected', async ({ page }) => {
    test.setTimeout(480_000);
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    // Buy a tenth tool, so the loadout is longer than the keys alone reach.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, { timeout: 20_000 });
    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'CRUCIFIX' })
      .first();
    await expect(card).toHaveCount(1, { timeout: 20_000 });
    await card.locator('button').first().click();
    await page.click('#btn-shop-close');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await page.waitForTimeout(2000);

    const before = await read(page);
    // The standard kit is nine tools: the ghost book is the ninth, and the
    // crucifix the shop sold is the tenth.
    expect(before.inventory.length).toBeGreaterThanOrEqual(10);
    expect(before.inventory).toContain('book');
    expect(before.inventory[9]).toBe('crucifix');

    // The ninth slot has to be reachable, or the ghost book can never be used.
    await page.keyboard.press('Digit9');
    await expect
      .poll(async () => (await read(page)).carrying, {
        timeout: 20_000,
        intervals: [250],
      })
      .toBe('book');

    // The tenth slot is the zero key.
    await page.keyboard.press('Digit0');
    await expect
      .poll(async () => (await read(page)).carrying, {
        timeout: 20_000,
        intervals: [250],
      })
      .toBe('crucifix');

    // And the wheel walks through everything that is left.
    const carried = (await read(page)).carrying;
    await page.mouse.wheel(0, 120);
    await expect
      .poll(async () => (await read(page)).carrying, {
        timeout: 20_000,
        intervals: [250],
      })
      .not.toBe(carried);
  });

  test('what the shop sold survives a reload', async ({ page }) => {
    test.setTimeout(480_000);
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });

    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, { timeout: 20_000 });
    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'SMUDGE STICKS' })
      .first();
    await expect(card).toHaveCount(1, { timeout: 20_000 });
    await card.locator('button').first().click();
    await page.click('#btn-shop-close');

    const bought = await read(page);
    expect(bought.owned['smudge']).toBeGreaterThan(0);
    expect(bought.money).toBeLessThan(250);

    // The page comes back empty, and the wallet has to bring the purchase with it.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () =>
        (window as unknown as { __umbra?: { ready?: boolean } }).__umbra?.ready ===
        true,
      { timeout: 90_000 },
    );
    await page.waitForTimeout(2000);

    const reloaded = await read(page);
    expect(reloaded.owned['smudge']).toBe(bought.owned['smudge']);
    expect(reloaded.money).toBe(bought.money);
  });
});
