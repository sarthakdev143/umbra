import { test, expect, type Page } from '@playwright/test';
import {
  boot,
  BOOT_TIMEOUT,
  HUD_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  readCarrying,
  readWallet,
  relayQuery,
  startSolo,
} from './helpers';

/**
 * The core systems:
 *
 *   1. the host receives its own authoritative state on the relay transport, so the
 *      AI investigators and the world's events are visible to it,
 *   2. every tool in the loadout can be selected, including the ghost book and
 *      anything bought in the truck shop,
 *   3. what the shop sold survives a reload,
 *   4. a tier that hands the team the whole kit really hands it over.
 *
 * The runner renders in software, so the timeouts are generous.
 */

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

test.describe('the core systems', () => {
  test.setTimeout(720_000);

  test('the host sees the AI investigators that share its room', async ({ page }) => {
    await startSolo(page);

    // The bots travel in the authoritative snapshot. The relay never echoes a
    // broadcast back to its sender, so the host has to be given its own snapshot
    // locally or the investigators that share the room never appear.
    await expect
      .poll(async () => (await read(page)).avatars, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeGreaterThan(0);

    const state = await read(page);
    expect(state.bots).toBeGreaterThan(0);
  });

  test('every tool in the loadout can be selected', async ({ page }) => {
    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    // Buy a tenth tool, so the loadout is longer than the keys alone reach.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'CRUCIFIX' })
      .first();
    await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
    await card.locator('button').first().click();
    await page.click('#btn-shop-close');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    const before = await read(page);
    // The standard kit is nine tools: the ghost book is the ninth, and the
    // crucifix the shop sold is the tenth.
    expect(before.inventory.length).toBeGreaterThanOrEqual(10);
    expect(before.inventory).toContain('book');
    expect(before.inventory[9]).toBe('crucifix');

    // The ninth slot has to be reachable, or the ghost book can never be used.
    await page.keyboard.press('Digit9');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('book');

    // The tenth slot is the zero key.
    await page.keyboard.press('Digit0');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('crucifix');

    // And the wheel walks through everything that is left.
    const carried = (await read(page)).carrying;
    await page.mouse.wheel(0, 120);
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .not.toBe(carried);
  });

  test('what the shop sold survives a reload', async ({ page }) => {
    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'SMUDGE STICKS' })
      .first();
    await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
    await card.locator('button').first().click();
    await page.click('#btn-shop-close');

    // The purchase is waited for: the shop takes the money and puts the tool
    // in the wallet on the game's own frame.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: {
                    G: { economy: { owned: Record<string, number> } | null };
                  };
                }
              ).__umbra.G.economy?.owned['smudge'] ?? 0,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [250] },
      )
      .toBeGreaterThan(0);

    const bought = await read(page);
    expect(bought.owned['smudge']).toBeGreaterThan(0);
    expect(bought.money).toBeLessThan(250);

    // The page comes back empty, and the wallet has to bring the purchase with it.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT });
    await page.waitForFunction(
      () =>
        (window as unknown as { __umbra?: { ready?: boolean } }).__umbra?.ready ===
        true,
      { timeout: BOOT_TIMEOUT },
    );

    await expect
      .poll(async () => readWallet(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe(bought.money);
    const reloaded = await read(page);
    expect(reloaded.owned['smudge']).toBe(bought.owned['smudge']);
    expect(reloaded.money).toBe(bought.money);
  });

  test('the challenge tier hands the team the whole kit', async ({ page }) => {
    // A challenge contract is played with everything: the team starts with
    // the whole roster instead of picking a loadout. The kit goes into the
    // wallet as well as into the hand, so the shop and the loadout agree
    // about what the team has - and the sanity pills are left out, because a
    // challenge contract has no medicine in it.
    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.selectOption('#lobby-diff', 'challenge');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    const kit = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              equipment: { inventory: string[] } | null;
              economy: { owned: Record<string, number> } | null;
              toolCatalogue: { id: string; name: string }[];
            };
          };
        }
      ).__umbra;
      return {
        inventory: g.G.equipment ? g.G.equipment.inventory : [],
        owned: g.G.economy ? g.G.economy.owned : {},
        catalogue: g.G.toolCatalogue.map((tool) => tool.id),
      };
    });

    expect(kit.catalogue.length).toBeGreaterThan(5);
    for (const tool of kit.catalogue) {
      if (tool === 'pills') {
        // The medication is not part of a challenge kit: the tier forbids it.
        expect(kit.inventory).not.toContain('pills');
        continue;
      }
      expect(kit.inventory, 'the challenge kit must carry the ' + tool).toContain(tool);
      // And the wallet knows about it, so the shop agrees with the loadout.
      expect(kit.owned[tool] ?? 0, 'the wallet must own the ' + tool).toBeGreaterThan(
        0,
      );
    }
  });
});
