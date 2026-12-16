import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LONG_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  boot,
  pinGhost,
  pinTierMislead,
  readCarrying,
  readJournal as readEntries,
  readReadings,
  relayQuery,
  restoreRandom,
  watchReadings,
} from './helpers';

/**
 * Deep checks for the parts of Umbra that the contract suite does not prove yet:
 *
 *   1. the ghost really performs its witnessed tells (the ball, the candle, the doll),
 *   2. a burned smudge really drives a hunting ghost away,
 *   3. an upgrade really changes how a tool behaves inside a live contract,
 *   4. two investigators really share a voice channel.
 *
 * The tests drive the game through its own interfaces — clicks, key presses and the
 * debug handle on window.__umbra — and read the state the game publishes. They are
 * slow in CI because the runner renders in software, so the timeouts are generous
 * and nothing is asserted on a frame count.
 */

/** The runner's environment, without pulling in the node type definitions. */

/* ------------------------------------------------------------- page shapes */

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The ghost controller, as the debug handle exposes it. */
interface UmbraGhost {
  ghostId: string;
  state: { mode: string; pos: Vec3 };
  position: Vec3;
  def: { evidence: string[] };
  forceHunt(): void;
  setTarget(id: string | null): void;
}

/** The equipment system, as the debug handle exposes it. */
interface UmbraEquipment {
  carrying: string | null;
  inventory: string[];
  equip(id: string): void;
  setUpgrades(levels: Record<string, number>): void;
  readout(): { label: string; value: string; level?: number } | null;
  upgradeLevels: Record<string, number>;
  appliedValues: Record<string, number>;
  protectedAt(pos: Vec3): boolean;
  smudgeStates: readonly { pos: Vec3; t: number; radius: number }[];
  saltPileStates: readonly {
    pos: Vec3;
    amount: number;
    radius: number;
    resistance: number;
  }[];
}

/** The level, as the debug handle exposes it. */
interface UmbraLevel {
  props: { id: string; kind: string; pos: Vec3; light?: { intensity: number } }[];
  lights: { pos: Vec3; intensity: number }[];
  rooms: { pos: Vec3; type: string }[];
}

/** The whole debug handle. */
interface Umbra {
  transport: { selfId: string; isHost: boolean } | null;
  session: {
    journal: { list(): { evidence: string }[] };
    emit(event: { kind: string; pos?: Vec3; id?: string }): void;
  } | null;
  phase: string;
  player: {
    position: Vec3;
    yaw: number;
    dead: boolean;
    flashlightOn: boolean;
    placeAt(pos: Vec3): void;
  } | null;
  G: {
    ghost: UmbraGhost | null;
    level: UmbraLevel | null;
    equipment: UmbraEquipment | null;
    economy: {
      money: number;
      owned: Record<string, number>;
      upgrades: Record<string, number>;
    } | null;
    liveProps: { prop: { group: unknown } }[];
    render: { scene: { children: unknown[] } };
    ghostRoster: { id: string; name: string; evidence: string[] }[];
  };
}

/** The three tells the ghost can perform. */
type TellKind = 'ball' | 'candle' | 'doll';

/** The world event each tell publishes. */
const TELL_EVENT: Record<TellKind, string> = {
  ball: 'ghostBall',
  candle: 'ghostCandle',
  doll: 'ghostDoll',
};

/** The evidence a witnessed tell is worth. */
const TELL_EVIDENCE: Record<TellKind, string> = {
  ball: 'ball',
  candle: 'candle',
  doll: 'doll',
};

/** Where the tell will happen, and which ghost performs it. */
interface TellPlan {
  tell: TellKind;
  evidence: string;
  x: number;
  z: number;
  ghostId: string;
}

/** Scratch state the test keeps inside the page. */
interface DeepState {
  restoreRandom: (() => void) | null;
  plan: TellPlan | null;
  events: string[];
  maxLiveProps: number;
  propInScene: boolean;
  timer: number | null;
}

/* ----------------------------------------------------------------- helpers */

/** The ghost, or null while the contract has not made one yet. */
const readGhost = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Umbra }).__umbra;
    const ghost = g.G.ghost;
    if (!ghost) return null;
    return {
      id: ghost.ghostId,
      mode: ghost.state.mode,
      x: ghost.position.x,
      y: ghost.position.y,
      z: ghost.position.z,
      evidence: ghost.def.evidence,
    };
  });

/** The evidence the shared journal holds. */
const readJournal = async (page: Page): Promise<string[]> =>
  (await readEntries(page)).map((entry) => entry.evidence);

/** The card of one tool in the truck shop. */
const shopCard = (page: Page, name: string) =>
  page.locator('#shop-grid .shopitem').filter({ hasText: name }).first();

/** Buy one of a tool in the truck shop. */
const buyInShop = async (page: Page, name: string) => {
  const card = shopCard(page, name);
  await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
  await card.locator('button').first().click();
};

/** Buy the next upgrade level of a tool in the truck shop. */
const upgradeInShop = async (page: Page, name: string) => {
  const card = shopCard(page, name);
  await expect(card).toHaveCount(1, { timeout: QUICK_TIMEOUT });
  await card.locator('button').nth(1).click();
};

/* ------------------------------------------------------------------- tests */

test.describe('the ghost performs its tells', () => {
  test('a witnessed tell reaches the journal and puts a prop in the scene', async ({
    page,
  }) => {
    test.setTimeout(960_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // A contract draws its ghost at random and only some ghosts have a tell at all,
    // so the draw is pinned to a ghost that can perform one and the spot where that
    // tell can happen is worked out here. Only the draw is pinned: the tell still
    // has to fire, the evidence still has to be recorded and the prop still has to
    // appear on its own.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const original = Math.random;
      const store = {
        restoreRandom: null as (() => void) | null,
        plan: null as TellPlan | null,
        events: [] as string[],
        maxLiveProps: 0,
        propInScene: false,
        timer: null as number | null,
      };
      (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep = store;
      store.restoreRandom = () => {
        Math.random = original;
      };

      Math.random = () => {
        const roster = g.G.ghostRoster;
        const level = g.G.level;
        if (!roster || roster.length === 0 || !level) return 0.5;

        // The tells, fastest warm-up first: the ball (9 s), the candle (11 s), the
        // doll (28 s). Each one needs its object within reach of the ghost.
        const spots: { tell: TellKind; evidence: string; x: number; z: number }[] = [];
        for (const prop of level.props) {
          if (
            prop.kind === 'ball' ||
            prop.kind === 'ghost_orb' ||
            prop.kind === 'orb'
          ) {
            spots.push({
              tell: 'ball',
              evidence: 'ball',
              x: prop.pos.x,
              z: prop.pos.z,
            });
          }
        }
        for (const prop of level.props) {
          if (
            prop.kind !== 'candle' &&
            prop.kind !== 'candles' &&
            prop.kind !== 'campfire' &&
            prop.kind !== 'fire'
          ) {
            continue;
          }
          // A flame that is already dark cannot be snuffed.
          if (prop.light && prop.light.intensity <= 0.05) continue;
          spots.push({
            tell: 'candle',
            evidence: 'candle',
            x: prop.pos.x,
            z: prop.pos.z,
          });
        }
        for (const room of level.rooms) {
          spots.push({
            tell: 'doll',
            evidence: 'doll',
            x: room.pos.x,
            z: room.pos.z,
          });
        }

        for (const spot of spots) {
          const index = roster.findIndex((ghost) =>
            ghost.evidence.includes(spot.evidence),
          );
          if (index < 0) continue;
          store.plan = {
            tell: spot.tell,
            evidence: spot.evidence,
            x: spot.x,
            z: spot.z,
            ghostId: roster[index].id,
          };
          return (index + 0.5) / roster.length;
        }
        return 0.5;
      };
    });

    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

    // Watch the world from the start: record every event the game publishes and
    // note the props that appear in the scene.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const store = (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep;
      if (!store) return;

      const session = g.session;
      if (session) {
        const original = session.emit.bind(session);
        session.emit = (event: { kind: string }) => {
          store.events.push(event.kind);
          original(event);
        };
      }

      store.timer = window.setInterval(() => {
        // Hold the ghost where its tell can happen, once the spot is known.
        const plan = store.plan;
        const ghost = g.G.ghost;
        if (ghost && plan) {
          ghost.position.x = plan.x;
          ghost.position.z = plan.z;
        }
        const live = g.G.liveProps;
        if (live.length > 0) {
          store.maxLiveProps = Math.max(store.maxLiveProps, live.length);
          const group = live[live.length - 1].prop.group;
          if (g.G.render.scene.children.includes(group)) store.propInScene = true;
        }
      }, 16);
    });

    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeTruthy();

    // The random draw has served its purpose; the game is back to its own luck.
    await page.evaluate(() => {
      const store = (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep;
      store?.restoreRandom?.();
      if (store) store.restoreRandom = null;
    });

    const plan = await page.evaluate(() => {
      const store = (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep;
      return store?.plan ?? null;
    });
    expect(
      plan,
      'the contract must run a ghost that can perform a tell',
    ).not.toBeNull();
    const tell = plan as TellPlan;

    // Put the investigator where the tell happens, so the evidence is witnessed:
    // near enough to see it, far enough not to stand on top of it.
    await page.evaluate((plan: TellPlan) => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const player = g.player;
      if (!player) return;
      const dx = plan.x - player.position.x;
      const dz = plan.z - player.position.z;
      if (Math.hypot(dx, dz) > 5) {
        player.placeAt({
          x: plan.x - 3,
          y: player.position.y,
          z: plan.z,
        });
      }
      // Face away from the ghost. A torch beam on the ghost, or a player watching
      // it, freezes some ghosts for good, and a frozen ghost never performs a tell.
      player.yaw = Math.atan2(plan.x - player.position.x, plan.z - player.position.z);
    }, tell);

    // And the torch goes off, so no ghost is ever blinded by the beam.
    await page.keyboard.press('KeyF');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            return g.player ? g.player.flashlightOn : null;
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(false);

    // The ghost performs the tell on its own.
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const store = (window as unknown as { __umbraDeep?: DeepState })
              .__umbraDeep;
            const kinds = store?.events ?? [];
            return (
              kinds.includes('ghostBall') ||
              kinds.includes('ghostCandle') ||
              kinds.includes('ghostDoll')
            );
          }),
        { timeout: LONG_TIMEOUT, intervals: [1000] },
      )
      .toBe(true);

    const seen = await page.evaluate(() => {
      const store = (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep;
      return {
        events: store?.events ?? [],
        maxLiveProps: store?.maxLiveProps ?? 0,
        propInScene: store?.propInScene ?? false,
      };
    });

    // 1. the ghost published the world event for the tell it can perform
    expect(seen.events).toContain(TELL_EVENT[tell.tell]);
    // 2. the evidence landed in the shared journal.
    //
    // The journal is written a frame after the tell, and the runner draws at
    // about a frame a second, so the reading is waited for rather than read
    // once.
    await expect
      .poll(async () => (await readJournal(page)).includes(TELL_EVIDENCE[tell.tell]), {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(true);
    // 3. a prop really appeared in the scene
    expect(seen.maxLiveProps).toBeGreaterThan(0);
    expect(seen.propInScene).toBe(true);
  });
});

test.describe('a smudge drives the ghost away', () => {
  test('a burned smudge breaks the hunt and stops the ghost closing in', async ({
    page,
  }) => {
    test.setTimeout(960_000);

    await boot(page, relayQuery());
    // The smudge reading belongs to the ghost that was blinded by the smoke,
    // and only the ghosts whose evidence lists it leave that reading behind.
    // The draw is pinned to one of them.
    await pinGhost(page, 'spirit');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // Smudge sticks come from the truck, the way a player buys them.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await buyInShop(page, 'SMUDGE');
    await page.click('#btn-shop-close');

    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeTruthy();

    // The hotbar only has eight slots and the standard kit fills them, so the stick
    // is taken out of the inventory directly.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.equip('smudge');
    });

    // The torch goes off: a beam on the ghost freezes some ghosts for good, and a
    // frozen ghost never starts a hunt.
    await page.keyboard.press('KeyF');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            return g.player ? g.player.flashlightOn : null;
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(false);

    // Send the ghost after this investigator, from a room away.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const ghost = g.G.ghost;
      const player = g.player;
      if (!ghost || !player) return;
      ghost.position.x = player.position.x + 12;
      ghost.position.y = player.position.y;
      ghost.position.z = player.position.z;
      // Look the other way: a player watching the ghost freezes some ghosts.
      player.yaw = Math.atan2(12, 0);
      let started = false;
      window.setInterval(() => {
        const live = (window as unknown as { __umbra: Umbra }).__umbra;
        const g2 = live.G.ghost;
        if (!g2) return;
        g2.setTarget(live.transport?.selfId ?? null);
        if (!started) {
          g2.forceHunt();
          started = true;
        }
      }, 16);
    });

    // The moment the ghost is hunting, burn the smudge.
    let sawHunt = false;
    let burned = false;
    await expect
      .poll(
        async () => {
          const ghost = await readGhost(page);
          if (ghost?.mode === 'hunt' && !sawHunt) {
            sawHunt = true;
            burned = true;
            await page.keyboard.press('KeyE');
          }
          return sawHunt && burned;
        },
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);
    expect(sawHunt, 'the ghost must be hunting before the smudge').toBe(true);

    // The hunt is broken: the ghost is blinded and stands still.
    await expect
      .poll(async () => (await readGhost(page))?.mode ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe('frozen');

    const blinded = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const ghost = g.G.ghost;
      const player = g.player;
      if (!ghost || !player) return null;
      return {
        mode: ghost.state.mode,
        x: ghost.position.x,
        z: ghost.position.z,
        distance: Math.hypot(
          ghost.position.x - player.position.x,
          ghost.position.z - player.position.z,
        ),
      };
    });
    expect(blinded).not.toBeNull();
    const frozen = blinded as {
      mode: string;
      x: number;
      z: number;
      distance: number;
    };

    // Give the ghost a few frames to carry on hunting if it still can.
    await page.waitForTimeout(2000);

    const after = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const ghost = g.G.ghost;
      const player = g.player;
      if (!ghost || !player) return null;
      return {
        mode: ghost.state.mode,
        x: ghost.position.x,
        z: ghost.position.z,
        distance: Math.hypot(
          ghost.position.x - player.position.x,
          ghost.position.z - player.position.z,
        ),
      };
    });
    expect(after).not.toBeNull();
    const later = after as {
      mode: string;
      x: number;
      z: number;
      distance: number;
    };

    // It is not hunting any more, it has not moved and it has not closed in.
    expect(later.mode).not.toBe('hunt');
    expect(Math.hypot(later.x - frozen.x, later.z - frozen.z)).toBeLessThan(0.05);
    expect(later.distance).toBeGreaterThanOrEqual(frozen.distance - 0.05);

    // And the smudge itself is a reading in the journal. It is recorded a
    // frame or two after the stick is burned, so the journal is waited for:
    // the runner draws at about a frame a second.
    await expect
      .poll(async () => (await readJournal(page)).includes('smudge'), {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(true);
  });
});

test.describe('upgrades change how a tool behaves', () => {
  test('a bought upgrade changes the tool in a live contract', async ({ page }) => {
    test.setTimeout(960_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // The truck shop: buy the tools and one upgrade level of each of three tracks.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await buyInShop(page, 'SMUDGE');
    await buyInShop(page, 'CRUCIFIX');
    await upgradeInShop(page, 'CRUCIFIX');
    await upgradeInShop(page, 'SMUDGE');
    await upgradeInShop(page, 'SALT');
    await page.click('#btn-shop-close');

    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeTruthy();

    // The purchase reached the economy and the contract applied it to the loadout.
    const state = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      return {
        economy: g.G.economy ? { ...g.G.economy.upgrades } : {},
        levels: g.G.equipment ? { ...g.G.equipment.upgradeLevels } : {},
        values: g.G.equipment ? { ...g.G.equipment.appliedValues } : {},
      };
    });

    expect(state.economy['crucifix']).toBe(1);
    expect(state.economy['smudge']).toBe(1);
    expect(state.economy['salt']).toBe(1);
    expect(state.levels['crucifix']).toBe(1);
    expect(state.levels['smudge']).toBe(1);
    expect(state.levels['salt']).toBe(1);

    // The resolved numbers are the base values plus the upgrade.
    expect(state.values['crucifix.protectionRadius']).toBeCloseTo(4.5, 3);
    expect(state.values['smudge.burnDuration']).toBeCloseTo(72, 3);
    expect(state.values['smudge.burnArea']).toBeCloseTo(3.25, 3);
    expect(state.values['salt.saltAmount']).toBeCloseTo(0.65, 3);

    /* --- the crucifix covers more ground --------------------------------- */
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.equip('crucifix');
    });
    await page.keyboard.press('KeyE');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const player = g.player;
            const equipment = g.G.equipment;
            if (!player || !equipment) return null;
            // A spot just outside the unupgraded radius and inside the upgraded one.
            const probe = {
              x: player.position.x + 4.2,
              y: player.position.y,
              z: player.position.z,
            };
            return equipment.protectedAt(probe);
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);

    // Without the upgrade the very same spot is not protected any more.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ crucifix: 0 });
    });
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const player = g.player;
            const equipment = g.G.equipment;
            if (!player || !equipment) return null;
            return equipment.protectedAt({
              x: player.position.x + 4.2,
              y: player.position.y,
              z: player.position.z,
            });
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(false);

    /* --- the smudge burns longer and wider -------------------------------- */
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ smudge: 1 });
      g.G.equipment?.equip('smudge');
    });
    await page.keyboard.press('KeyE');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const piles = g.G.equipment?.smudgeStates ?? [];
            if (piles.length === 0) return null;
            const pile = piles[piles.length - 1];
            return { radius: pile.radius, t: pile.t };
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toMatchObject({ radius: 3.25 });

    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ smudge: 0 });
    });
    await page.keyboard.press('KeyE');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const piles = g.G.equipment?.smudgeStates ?? [];
            if (piles.length < 2) return null;
            const pile = piles[piles.length - 1];
            return { radius: pile.radius, t: pile.t };
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toMatchObject({ radius: 3 });

    /* --- the salt pile covers more floor ----------------------------------- */
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ salt: 1 });
      g.G.equipment?.equip('salt');
    });
    await page.keyboard.press('KeyE');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const piles = g.G.equipment?.saltPileStates ?? [];
            if (piles.length === 0) return null;
            const pile = piles[piles.length - 1];
            return { radius: pile.radius, amount: pile.amount };
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toMatchObject({ radius: 1.32 });

    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ salt: 0 });
    });
    await page.keyboard.press('KeyE');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const piles = g.G.equipment?.saltPileStates ?? [];
            if (piles.length < 2) return null;
            const pile = piles[piles.length - 1];
            return { radius: pile.radius, amount: pile.amount };
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toMatchObject({ radius: 1.2 });

    /* --- and the purchased levels are back in force ------------------------ */
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      g.G.equipment?.setUpgrades({ crucifix: 1, smudge: 1, salt: 1 });
    });
    const restored = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      return g.G.equipment ? { ...g.G.equipment.appliedValues } : {};
    });
    expect(restored['crucifix.protectionRadius']).toBeCloseTo(4.5, 3);
    expect(restored['smudge.burnDuration']).toBeCloseTo(72, 3);
    expect(restored['salt.saltAmount']).toBeCloseTo(0.65, 3);
  });
});

test.describe('voice chat', () => {
  test('two investigators share a voice channel', async ({ browser }) => {
    test.setTimeout(960_000);

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    await ctxA.grantPermissions(['microphone']);
    await ctxB.grantPermissions(['microphone']);
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = relayQuery();
    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    // The microphone is acquired on the client side.
    const voice = (page: Page) =>
      page.evaluate(() => {
        const g = (
          window as unknown as {
            __umbra: {
              G: {
                voice?: {
                  supported: boolean;
                  enabled: boolean;
                  talking: boolean;
                  peers: readonly { id: string; talking: boolean; level: number }[];
                };
              };
            };
          }
        ).__umbra;
        const v = g.G.voice;
        if (!v) return null;
        return {
          supported: v.supported,
          enabled: v.enabled,
          talking: v.talking,
          peers: v.peers.map((peer) => ({
            id: peer.id,
            talking: peer.talking,
            level: peer.level,
          })),
        };
      });

    await expect
      .poll(async () => voice(a), { timeout: QUICK_TIMEOUT, intervals: [1000] })
      .toMatchObject({ supported: true, enabled: true });
    await expect
      .poll(async () => voice(b), { timeout: QUICK_TIMEOUT, intervals: [1000] })
      .toMatchObject({ supported: true, enabled: true });

    const speakerId = await a.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      return g.transport?.selfId ?? '';
    });
    expect(speakerId.length).toBeGreaterThan(0);

    // Push to talk: the local state follows the key.
    await a.keyboard.down('KeyV');
    await expect
      .poll(async () => (await voice(a))?.talking ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(true);

    // The other investigator sees the speaker in its peers list.
    await expect
      .poll(
        async () =>
          b.evaluate((id: string) => {
            const g = (
              window as unknown as {
                __umbra: {
                  G: {
                    voice?: {
                      peers: readonly { id: string; talking: boolean }[];
                    };
                  };
                };
              }
            ).__umbra;
            const peers = g.G.voice?.peers ?? [];
            return peers.some((peer) => peer.id === id && peer.talking);
          }, speakerId),
        { timeout: QUICK_TIMEOUT, intervals: [1000] },
      )
      .toBe(true);

    // Releasing the key stops the transmission, and the far side sees it.
    await a.keyboard.up('KeyV');
    await expect
      .poll(async () => (await voice(a))?.talking ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(false);
    await expect
      .poll(
        async () =>
          b.evaluate((id: string) => {
            const g = (
              window as unknown as {
                __umbra: {
                  G: {
                    voice?: {
                      peers: readonly { id: string; talking: boolean }[];
                    };
                  };
                };
              }
            ).__umbra;
            const peers = g.G.voice?.peers ?? [];
            return peers.some((peer) => peer.id === id && !peer.talking);
          }, speakerId),
        { timeout: QUICK_TIMEOUT, intervals: [1000] },
      )
      .toBe(true);

    await ctxA.close();
    await ctxB.close();
  });
});

test.describe('the camera on the board', () => {
  test('a photograph puts the ghost orb on the board, and the camera puts nothing else there', async ({
    page,
  }) => {
    test.setTimeout(960_000);

    await boot(page, relayQuery());
    // The tier's lie is switched off: this test is about what the camera
    // says, not about what the tier does to what it says.
    await pinTierMislead(page, 0);
    await pinGhost(page, 'dayan');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe('dayan');
    await restoreRandom(page);

    // The ghost orb: the prop the orb hovers over. Without one the camera
    // has nothing to photograph.
    const orb = await page.evaluate(() => {
      const level = (
        window as unknown as {
          __umbra: {
            G: { level: { props: { kind: string; pos: Vec3 }[] } | null };
          };
        }
      ).__umbra.G.level;
      const prop = level?.props.find(
        (p) => p.kind === 'ball' || p.kind === 'ghost_orb' || p.kind === 'orb',
      );
      return prop ? { x: prop.pos.x, y: prop.pos.y, z: prop.pos.z } : null;
    });
    expect(
      orb,
      'the map must place a ghost orb for the camera to have anything to photograph',
    ).not.toBeNull();

    // The ghost stands over the orb and the investigator stands next to it.
    // The ghost is held there: a runner that draws at about a frame a second
    // would let it drift out of the picture before the camera came out of
    // the bag.
    await page.evaluate((pos: Vec3) => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const hold = { x: pos.x, y: pos.y, z: pos.z };
      (window as unknown as { __umbraHold?: Vec3 }).__umbraHold = hold;
      const player = g.player;
      if (!player) return;
      player.placeAt({ x: pos.x + 1.5, y: player.position.y, z: pos.z });
      window.setInterval(() => {
        const live = (window as unknown as { __umbra: Umbra }).__umbra;
        const ghost = live.G.ghost;
        const where = (window as unknown as { __umbraHold?: Vec3 }).__umbraHold;
        if (!ghost || !where) return;
        ghost.position.x = where.x;
        ghost.position.y = where.y;
        ghost.position.z = where.z;
      }, 16);
    }, orb as Vec3);

    // Watch every reading the camera makes.
    await watchReadings(page);

    // The camera is the seventh slot of the loadout.
    await page.keyboard.press('Digit7');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('camera');
    await page.keyboard.press('KeyE');

    await expect
      .poll(async () => (await readReadings(page)).length, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBeGreaterThan(0);
    const first = (await readReadings(page))[0];
    // The reading is the ghost orb, and it is the camera's own.
    expect(first.evidence).toBe('ball');
    expect(first.negative).toBe(false);
    expect(first.unreliable).toBe(false);

    // And it is on the board.
    await expect
      .poll(
        async () => {
          const entries = await readEntries(page);
          return entries.some(
            (entry) => entry.evidence === 'ball' && entry.tool === 'camera',
          );
        },
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);
    // The projector reading is not on the board: the camera never puts it there.
    const journal = await readEntries(page);
    expect(journal.filter((entry) => entry.evidence === 'dots')).toHaveLength(0);

    // Now the ghost is out of the picture: the camera has nothing to report.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const hold = (window as unknown as { __umbraHold?: Vec3 }).__umbraHold;
      const player = g.player;
      if (!hold || !player) return;
      hold.x = player.position.x + 40;
      hold.y = player.position.y;
      hold.z = player.position.z;
    });
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (window as unknown as { __umbra: Umbra }).__umbra;
            const ghost = g.G.ghost;
            const player = g.player;
            if (!ghost || !player) return -1;
            return Math.hypot(
              ghost.position.x - player.position.x,
              ghost.position.z - player.position.z,
            );
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(20);

    await page.keyboard.press('KeyE');
    await expect
      .poll(async () => (await readReadings(page)).length, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe(2);
    const second = (await readReadings(page))[1];
    // The camera said there was nothing in the frame...
    expect(second.evidence).toBe('ball');
    expect(second.negative).toBe(true);
    // ...and nothing new is on the board.
    const after = await readEntries(page);
    expect(after.filter((entry) => entry.tool === 'camera')).toHaveLength(1);
  });
});
