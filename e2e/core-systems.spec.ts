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
  // Default ceiling; the tests whose inner waits sum past it raise their own
  // ceiling in the test body, so an inner wait always times out first.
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
    // The waits inside this test sum past the describe's default ceiling:
    //   boot 180 + lobby 90 + shop 90 + card 90 + purchase 90 + hud 150 +
    //   three selection polls 270 = 960 s; 1200 s leaves 240 s of slack.
    test.setTimeout(1_200_000);
    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    // Buy the candle: the truck kit never hands it out, so its place in the
    // loadout can only come from the purchase.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'CANDLE' })
      .first();
    await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
    await card.locator('button').first().click();
    // The wallet takes the purchase before the contract starts.
    await expect
      .poll(async () => (await read(page)).owned['candle'] ?? 0, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBeGreaterThan(0);
    await page.click('#btn-shop-close');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    const before = await read(page);
    // The standard kit is nine tools (the ghost book is the ninth), the
    // truck hands out a crucifix as the tenth, and the candle the shop sold
    // is the eleventh.
    expect(before.inventory.length).toBeGreaterThanOrEqual(11);
    expect(before.inventory).toContain('book');
    expect(before.inventory[9]).toBe('crucifix');
    expect(before.inventory).toContain('candle');
    expect(before.owned['candle'] ?? 0).toBeGreaterThan(0);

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
    // The scroll happens over the game, the way a player scrolls: with the
    // cursor on the world. Where the browser holds the pointer the position
    // makes no difference, and where it does not, this is what puts the
    // scroll on the canvas instead of on a panel above it.
    const size = page.viewportSize();
    if (size) await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 120);
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .not.toBe(carried);
    // The wheel moves along the loadout, so the tool in the hand afterwards
    // is still one of the tools the investigator has - and not nothing at
    // all, which a check that only asks whether the tool changed accepts.
    const wheeled = await readCarrying(page);
    expect(wheeled, 'the wheel must leave a tool in the hand').not.toBeNull();
    expect(before.inventory).toContain(wheeled as string);
    // And it walked along the loadout: the tool in the hand is the one
    // after the tool that was there. That is the candle, the eleventh tool
    // in the belt, which no number key can reach - the whole reason the
    // wheel exists.
    const at = before.inventory.indexOf(carried as string);
    expect(at, 'the tool in the hand must be one of the loadout').toBeGreaterThan(-1);
    expect(before.inventory[(at + 1) % before.inventory.length]).toBe(wheeled);
  });

  test('what the shop sold survives a reload', async ({ page }) => {
    // The waits inside this test sum past the describe's default ceiling:
    //   boot 180 + lobby 90 + shop 90 + card 90 + purchase 90 + reload 180 +
    //   wallet 90 = 810 s; 1200 s leaves 390 s of slack.
    test.setTimeout(1_200_000);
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

    const readKit = () =>
      page.evaluate(() => {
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

    // The tier's grant is waited for instead of being read once the HUD
    // appears: the HUD coming up does not say the wallet and the loadout
    // were given the kit. The smudge is the tell because the truck kit never
    // hands one out.
    await expect
      .poll(
        async () => {
          const k = await readKit();
          return (
            k.catalogue.length > 5 &&
            k.inventory.includes('smudge') &&
            (k.owned['smudge'] ?? 0) > 0
          );
        },
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);

    const kit = await readKit();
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

  test('the kit the challenge tier hands out survives a reload', async ({ page }) => {
    // The waits inside this test sum past the describe's default ceiling:
    //   boot 180 + lobby 90 + hud 150 + grant 90 + reload 180 + wallet 90 =
    //   780 s; 1200 s leaves 420 s of slack.
    test.setTimeout(1_200_000);
    // The kit a tier hands out has to be in the player's wallet, not only in
    // the loadout: the shop and the loadout have to agree about what the
    // team has. And it has to come back when the page does, because the
    // wallet is the player's and not the page's.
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

    /** The wallet the page holds, the wallet it wrote down, and the roster. */
    const wallet = () =>
      page.evaluate(() => {
        const g = (
          window as unknown as {
            __umbra: {
              G: {
                economy: { owned: Record<string, number> } | null;
                toolCatalogue: { id: string }[];
              };
            };
          }
        ).__umbra;
        // The wallet the page is holding.
        const owned = { ...(g.G.economy?.owned ?? {}) };
        // The wallet the page wrote down, read straight out of storage: the
        // two have to be the same wallet, or the reload is reading a memory.
        const stored: Record<string, number> = {};
        try {
          const raw = localStorage.getItem('umbra.wallet');
          const parsed = raw ? (JSON.parse(raw) as { owned?: unknown }) : null;
          const record = parsed?.owned;
          if (record && typeof record === 'object') {
            for (const [id, count] of Object.entries(record)) {
              if (typeof count === 'number' && Number.isFinite(count)) {
                stored[id] = count;
              }
            }
          }
        } catch {
          /* storage may be unavailable */
        }
        return {
          owned,
          stored,
          catalogue: g.G.toolCatalogue.map((tool) => tool.id),
        };
      });

    // The kit is the whole roster but the medicine: a tier that forbids the
    // medicine must not hand the team a pill.
    const kit = (catalogue: string[]): string[] =>
      catalogue.filter((id) => id !== 'pills');

    // The tier's grant is waited for instead of being read once the HUD
    // appears: the HUD coming up does not say the wallet was given the kit.
    // The smudge is the tell because the truck kit never hands one out, and
    // it is polled in storage as well as in the page.
    await expect
      .poll(
        async () => {
          const w = await wallet();
          return (w.owned['smudge'] ?? 0) > 0 && (w.stored['smudge'] ?? 0) > 0;
        },
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);

    const before = await wallet();
    expect(kit(before.catalogue).length).toBeGreaterThan(5);

    // The grant happened: the wallet holds the whole kit...
    for (const id of kit(before.catalogue)) {
      expect(before.owned[id] ?? 0, 'the wallet must own the ' + id).toBeGreaterThan(0);
    }
    // ...and it did not hand the team the medicine the tier forbids.
    expect(before.owned['pills'] ?? 0, 'the tier must not hand out the pills').toBe(0);

    // ...and it was written down, so the reload has something to read. The
    // wallet in the page and the wallet in storage are the same wallet.
    for (const id of kit(before.catalogue)) {
      expect(
        before.stored[id] ?? 0,
        'the stored wallet must own the ' + id,
      ).toBeGreaterThan(0);
      expect(
        before.stored[id],
        'the stored count of the ' + id + ' must be the count the page holds',
      ).toBe(before.owned[id]);
    }

    // A mark on the old page, so the reload is proved and not assumed.
    await page.evaluate(() => {
      (window as unknown as { __umbraReloadMark?: string }).__umbraReloadMark =
        'the page before the reload';
    });

    // The page comes back empty: every bit of the old page's memory goes
    // with it, so the wallet this page shows can only have come out of
    // storage.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT });
    await page.waitForFunction(
      () =>
        (window as unknown as { __umbra?: { ready?: boolean } }).__umbra?.ready ===
        true,
      { timeout: BOOT_TIMEOUT },
    );

    // The old page really went.
    expect(
      await page.evaluate(
        () => (window as unknown as { __umbraReloadMark?: string }).__umbraReloadMark,
      ),
    ).toBeUndefined();

    // The wallet comes back, and it is waited for: the page reads its
    // wallet out of storage, and the storage is read on the page's own
    // boot.
    await expect
      .poll(async () => (await wallet()).owned, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toEqual(before.owned);

    const after = await wallet();
    // The kit is still there, with the counts it had.
    for (const id of kit(after.catalogue)) {
      expect(after.owned[id], 'the kit must survive the reload: ' + id).toBe(
        before.owned[id],
      );
    }
    expect(after.owned['pills'] ?? 0, 'the tier must not hand out the pills').toBe(0);
  });
});
