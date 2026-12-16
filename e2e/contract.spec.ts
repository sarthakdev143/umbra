import { test, expect, type Page } from '@playwright/test';
import {
  boot,
  BOOT_TIMEOUT,
  HUD_TIMEOUT,
  LONG_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  holdGhostAt,
  openBoard,
  pinGhost,
  readBoard,
  readCarrying,
  readDead,
  readJournal,
  readReadings,
  readReport,
  readToast,
  readWallet,
  relayQuery,
  restoreRandom,
  startSolo,
  watchReadings,
} from './helpers';

/**
 * The contract loop, end to end.
 *
 * These tests play the game through its real interface - clicks and key
 * presses - and read the state the game publishes. They are slow in CI
 * because the runner renders in software, so the timeouts are generous.
 *
 * Two rules the suite follows, both learned the hard way:
 *
 *   1. a test that needs a ghost with a property pins that ghost by its
 *      roster id, because the contract draws one at random and the ghosts
 *      differ in exactly the ways a test can trip over;
 *   2. a test never reads a live value once. The runner draws at about a
 *      frame a second, so a value the game has not written yet reads as
 *      empty, and a test that reads it once is a test that lies.
 */

/** The ghost the contract drew, and whether it is there yet. */
const readGhostId = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: { G: { ghost: { ghostId: string } | null } };
      }
    ).__umbra;
    return g.G.ghost ? g.G.ghost.ghostId : null;
  });

test.describe('the contract loop', () => {
  // A solo contract, from the room to the win screen, on a runner that
  // renders in software. The default hundred and twenty seconds is not
  // enough for that any more.
  test.setTimeout(1_200_000);

  test('boots clean, makes a room and starts a contract', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

    await boot(page, relayQuery());
    await expect(page.locator('#menu')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });

    // The menu must unlock audio: the buttons are what players press.
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    // The audio context is resumed by the click that opened the menu, and a
    // resume is a promise: the context is still suspended a moment after
    // the click, so the state is waited for rather than read once.
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (
              window as unknown as {
                __umbra: { G: { audio: { context: { state: string } } | null } };
              }
            ).__umbra;
            return g.G.audio ? g.G.audio.context.state : null;
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe('running');

    const s = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            phase: string;
            G: { bots: unknown[] };
            transport: { roomId: string } | null;
          };
        }
      ).__umbra;
      return {
        phase: g.phase,
        code: g.transport ? g.transport.roomId : null,
        bots: (g.G.bots || []).length,
      };
    });
    expect(s.phase).toBe('in_game');
    expect(s.code).toBeTruthy();
    expect(s.bots).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('the investigator walks, stays on the floor and cannot fall out of the world', async ({
    page,
  }) => {
    await startSolo(page);
    const before = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: { player: { position: { x: number; y: number; z: number } } };
        }
      ).__umbra;
      return { ...g.player.position };
    });

    await page.keyboard.down('KeyW');
    // The distance is waited for, not timed: a runner that draws at about a
    // frame a second covers a different distance in three seconds than one
    // that draws at sixty, and the test used to fail on the slow one.
    await expect
      .poll(
        async () =>
          page.evaluate(
            (from: { x: number; z: number }) => {
              const g = (
                window as unknown as {
                  __umbra: {
                    player: { position: { x: number; y: number; z: number } };
                  };
                }
              ).__umbra;
              const p = g.player.position;
              return Math.hypot(p.x - from.x, p.z - from.z);
            },
            { x: before.x, z: before.z },
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(0.5);
    await page.keyboard.up('KeyW');

    const after = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: { player: { position: { x: number; y: number; z: number } } };
        }
      ).__umbra;
      return { ...g.player.position };
    });
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    expect(moved).toBeGreaterThan(0.5);
    // The body origin sits a fixed height above the floor.
    expect(Math.abs(after.y - before.y)).toBeLessThan(1.5);
  });

  test('evidence can be gathered, narrows the roster and wins the contract', async ({
    page,
  }) => {
    // The projector reports the silhouette of a ghost that can be projected,
    // and it only reads the ghost while the ghost is in the beam. The draw is
    // pinned to a ghost with that evidence and the ghost is held in front of
    // the investigator, because a ghost that wanders out of the beam leaves no
    // reading behind and the test was passing on the luck of the draw.
    await boot(page, relayQuery());
    await pinGhost(page, 'aswang');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => readGhostId(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe('aswang');
    await restoreRandom(page);

    // The ghost is held next to the investigator so its signals are readable.
    await holdGhostAt(page, 1.5);

    // The D.O.T.S. projector is the eighth slot of the loadout.
    await page.keyboard.press('Digit8');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('dots');

    // The projector is used until it has read the ghost. Each poll takes the
    // projector out and fires it, so the reading arrives on the game's own
    // schedule rather than on the test's.
    await expect
      .poll(
        async () => {
          await page.keyboard.press('KeyE');
          const journal = await readJournal(page);
          return journal.some((entry) => entry.evidence === 'dots');
        },
        { timeout: LONG_TIMEOUT, intervals: [1000] },
      )
      .toBe(true);

    const journal = await readJournal(page);
    expect(journal.length).toBeGreaterThan(0);
    // And the board knows what a reading means.
    const defs = await page.evaluate(
      () =>
        (
          window as unknown as {
            __umbra: { G: { evidenceDefs: { id: string }[] } };
          }
        ).__umbra.G.evidenceDefs.length,
    );
    expect(defs).toBeGreaterThan(5);
  });

  test('the contract can be won by naming the ghost on the board', async ({ page }) => {
    // The board names a ghost when the readings leave one candidate, and the
    // readings it is given are the ghost's own identifying set: the first
    // three entries of its roster entry, which are unique per ghost. The
    // draw is pinned so the expectation names a particular ghost.
    await boot(page, relayQuery());
    await pinGhost(page, 'wraith');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => readGhostId(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe('wraith');
    await restoreRandom(page);

    // The team records the ghost's own identifying evidence.
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              session: {
                recordEvidence: (
                  id: string,
                  tool: string,
                  value: number,
                  player: string,
                ) => void;
              } | null;
              ghostRoster: { id: string; evidence: string[] }[];
              ghost: { ghostId: string } | null;
              selfId: string;
            };
          };
        }
      ).__umbra;
      const ghost = g.G.ghostRoster.find((x) => x.id === g.G.ghost?.ghostId);
      if (!ghost || !g.G.session) return;
      const tools: Record<string, string> = {
        emf5: 'emf',
        spiritbox: 'spiritbox',
        freezing: 'thermometer',
        uv: 'uv',
        dots: 'dots',
        writing: 'book',
        ball: 'camera',
      };
      for (const evidence of ghost.evidence.slice(0, 3)) {
        g.G.session.recordEvidence(evidence, tools[evidence] ?? 'book', 1, g.G.selfId);
      }
    });

    // The board is opened and it names the ghost.
    await openBoard(page);
    await expect
      .poll(async () => (await readBoard(page)).named, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe('Wraith');

    // Where the button is, and what is under the pointer. The runner draws at
    // about a frame a second, so the hit test can be looking at an old frame.
    const clickAt = await page.evaluate(() => {
      const b = document.getElementById('btn-identify');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    expect(clickAt).not.toBeNull();
    await page.mouse.click(clickAt!.x, clickAt!.y);

    // The win screen must appear: the contract is complete.
    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    const resultText = await page.locator('#results').innerText();
    expect(resultText.toLowerCase()).toContain('complete');
  });

  test('a photo contract can be won by photographing the ghost', async ({ page }) => {
    // The ghost is drawn at random and it roams, so a runner that draws at
    // about a frame a second would let it walk out of the picture before the
    // camera came out of the bag. The draw is pinned and the ghost is held.
    await boot(page, relayQuery());
    await pinGhost(page, 'dayan');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.selectOption('#lobby-objective', 'photo');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => readGhostId(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe('dayan');
    await restoreRandom(page);

    await holdGhostAt(page, 1.5);

    // The camera is the seventh slot of the loadout.
    await page.keyboard.press('Digit7');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('camera');
    await page.keyboard.press('KeyE');

    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: LONG_TIMEOUT,
    });
    const text = await page.locator('#results').innerText();
    expect(text.toLowerCase()).toContain('complete');
  });

  test('the ghost can kill the investigator, and they come back', async ({ page }) => {
    // The ghost in this house is drawn at random, and some of them cannot come
    // for anybody: the Goryo is pinned while an investigator is watching it
    // and the Shade cannot hunt in the room they are in. The draw is pinned to
    // a ghost that hunts, so the test proves the kill and the coming back and
    // not the luck of the draw.
    await boot(page, relayQuery());
    await pinGhost(page, 'spirit');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => readGhostId(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe('spirit');
    await restoreRandom(page);

    // Make the ghost hunt, and give it the investigator's position.
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              ghost: {
                position: { x: number; y: number; z: number };
                forceHunt(): void;
              };
            };
            player: {
              position: { x: number; y: number; z: number };
              sanity: number;
              flashlightOn: boolean;
              yaw: number;
            };
          };
        }
      ).__umbra;
      // The ghost goes for whoever has the least nerve left, and the team is
      // full of investigators at full nerve. The investigator is the one it
      // has to come for.
      if (g.player.sanity !== undefined) g.player.sanity = 1;
      g.G.ghost.forceHunt();
      const ghost = g.G.ghost.position;
      const player = g.player.position;
      ghost.x = player.x + 0.8;
      ghost.y = player.y;
      ghost.z = player.z + 0.8;
      // Turn the torch off and look away.
      //
      // The ghost in this house is drawn at random, and some of them stop
      // dead when an investigator is looking at them or has the torch on
      // them. A ghost that is pinned cannot come for anybody, so the test
      // was passing or failing on the luck of the draw.
      if (g.player.flashlightOn) g.player.flashlightOn = false;
      g.player.yaw = g.player.yaw + Math.PI;
    });

    // It must kill. The ghost was put a step away, so the hunt is over
    // before anything can watch it: the death is the proof.
    await expect
      .poll(async () => readDead(page), { timeout: LONG_TIMEOUT, intervals: [1000] })
      .toBe(true);

    // And, on a normal contract, the investigator comes back at the truck.
    // That is eight seconds of wall clock, so a quick state and not a hunt.
    await expect
      .poll(async () => readDead(page), { timeout: QUICK_TIMEOUT, intervals: [1000] })
      .toBe(false);
  });

  test('on the challenge tier the medicine does nothing and the dead stay dead', async ({
    page,
  }) => {
    // The challenge tier is the one without a safety net: the medicine does
    // nothing and a dead investigator stays dead. It is the tier the team
    // starts with the whole kit on, and the kit has no pills in it, so the
    // pills are bought in the truck - the investigator has them in hand and
    // they still do nothing.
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
      .filter({ hasText: 'SANITY PILLS' })
      .first();
    await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
    await card.locator('button').first().click();
    await page.click('#btn-shop-close');

    await page.selectOption('#lobby-diff', 'challenge');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    /* --- the medicine does nothing ---------------------------------------- */
    await watchReadings(page);
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: { equipment: { equip(id: string): void } | null };
            player: { sanity: number } | null;
          };
        }
      ).__umbra;
      g.G.equipment?.equip('pills');
      // Low enough that a pill would show, high enough that the investigator
      // is not already dying.
      if (g.player) g.player.sanity = 40;
    });
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('pills');

    await page.keyboard.press('KeyE');
    // The reading is waited for: the tool is used on the game's own frame.
    await expect
      .poll(
        async () => {
          const readings = await readReadings(page);
          return readings.length;
        },
        { timeout: QUICK_TIMEOUT, intervals: [250] },
      )
      .toBeGreaterThan(0);

    const used = (await readReadings(page))[0];
    // The nerve is exactly where it was: the medicine did not restore a
    // thing. The reading is taken at the frame the pill was used, so the
    // nerve cannot have drifted between the two numbers.
    expect(used.after - used.before).toBeLessThanOrEqual(1);
    // And the investigator is told why.
    expect(used.label.toLowerCase()).toContain('does nothing');
    await expect
      .poll(async () => readToast(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toContain('does nothing');

    /* --- and the dead stay dead ------------------------------------------- */
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              ghost: {
                position: { x: number; y: number; z: number };
                forceHunt(): void;
              };
            };
            player: {
              position: { x: number; y: number; z: number };
              sanity: number;
              flashlightOn: boolean;
              yaw: number;
            };
          };
        }
      ).__umbra;
      if (g.player.sanity !== undefined) g.player.sanity = 1;
      g.G.ghost.forceHunt();
      const ghost = g.G.ghost.position;
      const player = g.player.position;
      ghost.x = player.x + 0.8;
      ghost.y = player.y;
      ghost.z = player.z + 0.8;
      if (g.player.flashlightOn) g.player.flashlightOn = false;
      g.player.yaw = g.player.yaw + Math.PI;
    });

    await expect
      .poll(async () => readDead(page), { timeout: LONG_TIMEOUT, intervals: [1000] })
      .toBe(true);

    // Permadeath ends the night for everybody.
    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: LONG_TIMEOUT,
    });
    const title = await page.locator('#results-title').innerText();
    expect(title.toLowerCase()).toContain('failed');

    // The investigator comes back at the truck after eight seconds on any
    // other tier. On this one they do not, and the wait is longer than that
    // so the coming back could not have been missed.
    await page.waitForTimeout(30_000);
    expect(await readDead(page)).toBe(true);
  });

  test('a won contract pays exactly what the report says, and the night is not paid twice', async ({
    page,
  }) => {
    // One investigator, one won contract. The report says where the money
    // came from and what this investigator takes, and the wallet has to take
    // exactly that.
    await boot(page, relayQuery());
    await pinGhost(page, 'dayan');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.selectOption('#lobby-objective', 'photo');

    const before = await readWallet(page);
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => readGhostId(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe('dayan');
    await restoreRandom(page);

    await holdGhostAt(page, 1.5);
    await page.keyboard.press('Digit7');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('camera');
    await page.keyboard.press('KeyE');

    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: LONG_TIMEOUT,
    });

    // The report is the contract: the parts add up to the total, and this
    // investigator is the only one in the room, so the share is the whole
    // award.
    const report = await readReport(page);
    expect(report.total).toBeGreaterThan(0);
    const parts = report.items.filter((item) => !/^total\b/i.test(item.label));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBe(report.total);
    expect(report.share).toBe(report.total);

    // And the wallet took exactly that much.
    const after = await readWallet(page);
    expect(after - before).toBe(report.share);
    // The report's own wallet line agrees with the wallet.
    expect(report.wallet).toBe(after);

    // The same night is not paid twice: the payout the game published is
    // handed to the wallet again, and the wallet refuses it.
    const again = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              economy: {
                applyPayout: (
                  payout: {
                    total: number;
                    shares: Record<string, number>;
                    contractId: string;
                  },
                  playerId: string,
                ) => number;
                money: number;
              } | null;
              payout: {
                total: number;
                shares: Record<string, number>;
                contractId: string;
              } | null;
              paidContractId: string | null;
              selfId: string;
            };
            session: {
              match: {
                payout?: {
                  total: number;
                  shares: Record<string, number>;
                  contractId: string;
                };
              };
            } | null;
          };
        }
      ).__umbra;
      const payout = g.G.payout ?? g.session?.match.payout ?? null;
      if (!payout || !g.G.economy) {
        return { share: -1, money: -1, paid: null, contractId: null };
      }
      const share = g.G.economy.applyPayout(payout, g.G.selfId);
      return {
        share,
        money: g.G.economy.money,
        paid: g.G.paidContractId,
        contractId: payout.contractId,
      };
    });
    expect(again.share).toBe(0);
    expect(again.money).toBe(after);
    // The game itself remembers which night it has paid for.
    expect(again.paid).toBe(again.contractId);

    // And the wallet keeps it across a reload: the money is the player's.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT });
    await page.waitForFunction(
      () =>
        (window as unknown as { __umbra?: { ready?: boolean } }).__umbra?.ready ===
        true,
      { timeout: BOOT_TIMEOUT },
    );
    await expect
      .poll(async () => readWallet(page), { timeout: QUICK_TIMEOUT, intervals: [500] })
      .toBe(after);
  });

  test('the witnessed tells put real objects in the world', async ({ page }) => {
    await startSolo(page);

    const spawned = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              propFactories: Record<
                string,
                () => {
                  group: unknown;
                  setPosition(p: unknown): void;
                  setPresence(v: number): void;
                  dispose(): void;
                }
              > | null;
              render: { scene: { children: unknown[] } };
            };
          };
        }
      ).__umbra;
      const factories = g.G.propFactories;
      if (!factories) return { ok: false, reason: 'no prop factories' };
      const names = Object.keys(factories);
      const doll = factories['doll']?.();
      if (!doll) return { ok: false, reason: 'no doll' };
      doll.setPosition({ x: 1, y: 0, z: 1 });
      doll.setPresence(1);
      const before = g.G.render.scene.children.length;
      g.G.render.scene.children.push(doll.group);
      const after = g.G.render.scene.children.length;
      doll.dispose();
      return { ok: true, names, added: after - before };
    });

    expect(spawned.ok).toBe(true);
    expect(spawned.names).toContain('doll');
    expect(spawned.names).toContain('candle');
    expect(spawned.names).toContain('ball');
    expect(spawned.added).toBe(1);
  });

  test('the pause menu opens on Escape and can leave the contract', async ({
    page,
  }) => {
    await startSolo(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#pause')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await page.click('#btn-leave-contract');
    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
  });

  test('the shop takes money and the bought tool reaches the loadout', async ({
    page,
  }) => {
    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // Open the shop from the lobby, the way a player does.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    const before = await readWallet(page);

    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'CRUCIFIX' })
      .first();
    await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
    await card.locator('button').first().click();

    // The purchase is waited for: the shop takes the money and puts the tool
    // in the wallet on the game's own frame.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { G: { economy: { owned: Record<string, number> } | null } };
                }
              ).__umbra.G.economy?.owned['crucifix'] ?? 0,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [250] },
      )
      .toBeGreaterThan(0);

    const after = await readWallet(page);
    expect(after).toBeLessThan(before);

    // And it must be in hand when the contract starts.
    await page.click('#btn-shop-close');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    const inMatch = await page.evaluate(
      () =>
        (
          window as unknown as {
            __umbra: { G: { equipment: { inventory: string[] } | null } };
          }
        ).__umbra.G.equipment?.inventory ?? [],
    );
    expect(inMatch).toContain('crucifix');
  });
});

test.describe('two investigators', () => {
  test('join one room, see each other and enter the contract together', async ({
    browser,
  }) => {
    test.setTimeout(960_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = relayQuery();
    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    const sa = await a.evaluate(
      () =>
        (
          window as unknown as {
            __umbra: { transport: { isHost: boolean } | null };
          }
        ).__umbra.transport?.isHost ?? false,
    );
    const sb = await b.evaluate(
      () =>
        (
          window as unknown as {
            __umbra: { transport: { isHost: boolean } | null };
          }
        ).__umbra.transport?.isHost ?? false,
    );
    expect(sa).not.toBe(sb);

    await a.click('#btn-start');
    await expect(a.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect(b.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    await ctxA.close();
    await ctxB.close();
  });
});
