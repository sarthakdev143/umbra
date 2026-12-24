import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  boot,
  pinGhost,
  pinTierMislead,
  readCarrying,
  readJournal as readEntries,
  readReadings,
  type Reading,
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
  doors: { pos: Vec3 }[];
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
      /** How many uses of a consumable the team has left. */
      usesLeft(toolId: string): number;
    } | null;
    /**
     * The AI investigators' own kits.
     *
     * They are teammates and they spend the team's consumables, so a test
     * that burns the investigator's own sticks has to take the sticks out
     * of their kits first.
     */
    botEquipment: Map<string, { drop(id: string): void }>;
    liveProps: { prop: { group: unknown } }[];
    render: { scene: { children: unknown[] } };
    ghostRoster: { id: string; name: string; evidence: string[] }[];
  };
}

/**
 * The ghost this test pins, and the tell it performs.
 *
 * The Banshee leaves a ghost orb, so it pushes the ball across the floor.
 * The ghost inspector proves both halves of that in node: the Banshee does
 * the ball tell, and a ghost whose own roster does not name a ghost orb
 * never does.
 */
const TELL_GHOST = 'banshee';

/** The world event the ball tell publishes. */
const TELL_EVENT = 'ghostBall';

/** The evidence a witnessed ball tell is worth. */
const TELL_EVIDENCE = 'ball';

/**
 * How long the tell is given.
 *
 * The tell has a warm-up in game time - nine seconds of it, in
 * src/game/ghosts/tells.ts - and the runner stretches game time: the
 * simulation clamps a frame to fifty milliseconds and a frame takes about a
 * second on a machine that renders in software. Nine seconds of game time is
 * a hundred and eighty frames, so the warm-up alone is about 180 s of wall
 * clock, and a tell can only fire once the ghost is done with any hunt it
 * started first: one hunt runs 440-760 s of wall clock on the same runner.
 * Twenty minutes covers the warm-up and one full hunt (180 + 760 = 940 s)
 * with room to spare; the witnessed-tell test's own ceiling sits above the
 * sum of its waits so an inner wait always times out first (see the test).
 */
const TELL_TIMEOUT = 1_200_000;

/** Scratch state the test keeps inside the page. */
interface DeepState {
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

/**
 * The readings this page's investigator took.
 *
 * The equipment is shared, so a reading is only this investigator's when the
 * reading names them. When the transport has not published an id yet, the
 * readings are narrowed by tool instead - in a solo contract that is the same
 * set, and the fallback is visible here rather than guessed at the call site.
 */
const ownReadings = async (page: Page, tool: string): Promise<Reading[]> => {
  const id = await page.evaluate(
    () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.selfId ?? '',
  );
  const all = await readReadings(page, id === '' ? undefined : id);
  return all.filter((reading) => reading.tool === tool);
};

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
    // The tell has a warm-up in game time and the runner stretches game
    // time: the simulation clamps a frame to fifty milliseconds, and a frame
    // takes a second on a machine that renders in software. Nine seconds of
    // game time is a hundred and eighty frames, so the test is given room
    // for the wait and for a hunt that has to finish first.
    //
    // The ceiling sits above the sum of the waits inside this test, so an
    // inner wait always times out first and names its own step:
    //   boot 180 + lobby 90 + hud 150 + ghost 90 + torch 90 + tell 1200 +
    //   journal 90 = 1890 s; 2100 s leaves 210 s of slack.
    test.setTimeout(2_100_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // The draw is pinned, and the pin needs no building.
    //
    // The contract draws its ghost before the building is made, so a plan
    // that waits for the building to choose the ghost never reaches the
    // draw: the dice answered for every draw until the level was there, and
    // the ghost that answered was one with no tell in its own evidence.
    //
    // Only the draw is pinned: the tell still has to fire, the evidence
    // still has to be recorded and the prop still has to appear on its own.
    await pinGhost(page, TELL_GHOST);

    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

    // The ghost the draw gave is the one the test planned for.
    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(TELL_GHOST);
    // The draw has served its purpose; the game is back to its own luck.
    await restoreRandom(page);

    // The spot is found with the building in hand, and it is found
    // separately from the draw: the tell happens where the ghost's object
    // is, and the object is a thing of the building. Every building has a
    // ghost orb in it.
    const plan = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const level = g.G.level;
      if (!level) return null;
      const ball = level.props.find(
        (prop) =>
          prop.kind === 'ball' || prop.kind === 'ghost_orb' || prop.kind === 'orb',
      );
      if (!ball) return null;
      return { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    });
    expect(
      plan,
      'the building must have a ghost orb for the ball tell to happen at',
    ).not.toBeNull();
    const ball = plan as { x: number; y: number; z: number };

    // Watch the world from the start: record every event the game publishes
    // and note the props that appear in the scene.
    await page.evaluate((spot: { x: number; y: number; z: number }) => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const store: DeepState = {
        events: [],
        maxLiveProps: 0,
        propInScene: false,
        timer: null,
      };
      (window as unknown as { __umbraDeep?: DeepState }).__umbraDeep = store;

      const session = g.session;
      if (session) {
        const original = session.emit.bind(session);
        session.emit = (event: { kind: string }) => {
          store.events.push(event.kind);
          original(event);
        };
      }

      store.timer = window.setInterval(() => {
        // Hold the ghost where its tell can happen: a tell needs its object
        // within reach, and a ghost that walks out of the room before the
        // warm-up is over never performs one.
        const ghost = g.G.ghost;
        if (ghost) {
          ghost.position.x = spot.x;
          ghost.position.z = spot.z;
        }
        const live = g.G.liveProps;
        if (live.length > 0) {
          store.maxLiveProps = Math.max(store.maxLiveProps, live.length);
          const group = live[live.length - 1].prop.group;
          if (g.G.render.scene.children.includes(group)) store.propInScene = true;
        }
      }, 16);
    }, ball);

    // Put the investigator where the tell happens, so the evidence is
    // witnessed: near enough to see it, far enough not to stand on top of
    // it. The evidence is recorded when the investigator is within seven
    // metres of the tell.
    await page.evaluate((spot: { x: number; y: number; z: number }) => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      const player = g.player;
      if (!player) return;
      const dx = spot.x - player.position.x;
      const dz = spot.z - player.position.z;
      if (Math.hypot(dx, dz) > 5) {
        player.placeAt({
          x: spot.x - 3,
          y: player.position.y,
          z: spot.z,
        });
      }
      // Face away from the ghost. A torch beam on the ghost, or a player watching
      // it, freezes some ghosts for good, and a frozen ghost never performs a tell.
      player.yaw = Math.atan2(spot.x - player.position.x, spot.z - player.position.z);
    }, ball);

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
    //
    // The warm-up is nine seconds of game time, and the runner stretches
    // game time: a frame is fifty milliseconds of game time and about a
    // second of wall clock, so the wait is given twenty minutes for a
    // hundred and eighty frames and for one hunt that has to finish first.
    await expect
      .poll(
        async () =>
          page.evaluate((event: string) => {
            const store = (window as unknown as { __umbraDeep?: DeepState })
              .__umbraDeep;
            const kinds = store?.events ?? [];
            return kinds.includes(event);
          }, TELL_EVENT),
        { timeout: TELL_TIMEOUT, intervals: [1000] },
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
    expect(seen.events).toContain(TELL_EVENT);
    // 2. the evidence landed in the shared journal.
    //
    // The journal is written a frame after the tell, and the runner draws at
    // about a frame a second, so the reading is waited for rather than read
    // once.
    await expect
      .poll(async () => (await readJournal(page)).includes(TELL_EVIDENCE), {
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
    // The ceiling is the realistic budget, not the sum of the inner waits
    // (boot 180 + lobby 90 + shop 90 + card 90 + hud 150 + ghost 90 + torch
    // 90 + hunt 90 + frozen 90 + frames 90 + journal 90 = 1140 s). That sum
    // is the worst case in which every single wait hangs; a ceiling above it
    // would let one stuck step hold the runner for nineteen minutes. When
    // the game behaves, every poll resolves in a frame or two (a frame is
    // about a second on the runner), so the run is the boot and the level
    // load, not the polls. 480 s is several times that. The cost of a
    // ceiling below the sum is that a hang is reported against the test
    // rather than the inner step; the trace still shows the last step reached.
    test.setTimeout(480_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    // The smudge reading belongs to the ghost that was blinded by the smoke,
    // and only the ghosts whose evidence lists it leave that reading behind.
    // The draw is pinned to one of them.
    await pinGhost(page, 'spirit');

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
    //
    // Two wall-clock seconds is not a wait on this runner: a frame takes
    // about a second here and a fiftieth of one on a workstation, so a sleep
    // buys two simulation steps in CI and a hundred and twenty on a fast
    // machine. The page's own draw loop is counted instead, and the ghost is
    // read again once five more frames have gone by: five simulation steps on
    // every machine - more than the sleep bought on the runner, and the same
    // wait everywhere.
    const framesAtFreeze = await page.evaluate(() => {
      const w = window as unknown as { __umbraFrames?: number };
      if (typeof w.__umbraFrames !== 'number') {
        w.__umbraFrames = 0;
        const count = (): void => {
          const live = window as unknown as { __umbraFrames?: number };
          live.__umbraFrames = (live.__umbraFrames ?? 0) + 1;
          window.requestAnimationFrame(count);
        };
        window.requestAnimationFrame(count);
      }
      return w.__umbraFrames;
    });
    await expect
      .poll(
        async () =>
          page.evaluate((origin: number) => {
            const live = window as unknown as { __umbraFrames?: number };
            return (live.__umbraFrames ?? 0) - origin;
          }, framesAtFreeze),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThanOrEqual(5);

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
    // Realistic budget, not the sum of the inner waits (boot 180 + lobby 90 +
    // shop 90 + five cards 450 + hud 150 + ghost 90 + six polls 540 = 1590
    // s). Every poll resolves in a frame or two when the upgrade works (a
    // frame is about a second on the runner), so 480 s is several times the
    // passing run and a stuck step cannot hold the runner for half an hour.
    // A hang is reported against the test rather than the inner step; the
    // trace still shows the last step reached.
    test.setTimeout(480_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // The truck shop: buy the tools and one upgrade level of each of three tracks.
    // Two smudge containers are needed: each burn spends one stick, and the
    // test burns one upgraded and one unupgraded.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await buyInShop(page, 'SMUDGE');
    await buyInShop(page, 'SMUDGE');
    await buyInShop(page, 'CRUCIFIX');
    await upgradeInShop(page, 'CRUCIFIX');
    await upgradeInShop(page, 'SMUDGE');
    await upgradeInShop(page, 'SALT');
    await page.click('#btn-shop-close');

    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

    // The team shares one wallet: the AI investigators burn the team's
    // consumables as well, and they burn them as soon as the ghost is near
    // them. The investigator's own two sticks were gone before the second
    // burn, so the second pile was never laid and the test read an empty
    // floor. The bots are not part of this test, so their copies of the
    // consumables are taken away before they can spend them, and the
    // investigator burns what the investigator bought.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      for (const kit of g.G.botEquipment?.values() ?? []) {
        kit.drop('smudge');
        kit.drop('salt');
      }
    });
    // The sticks are the investigator's own: two containers, one stick each,
    // and the salt the truck handed out.
    const sticks = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Umbra }).__umbra;
      return {
        smudge: g.G.economy?.usesLeft('smudge') ?? 0,
        salt: g.G.economy?.usesLeft('salt') ?? 0,
      };
    });
    expect(sticks.smudge, 'the investigator must have sticks to burn').toBe(2);
    expect(sticks.salt, 'the truck kit must leave salt to pour').toBeGreaterThan(0);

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
    // Realistic budget, not the sum of the inner waits (two boots 360 + three
    // lobby waits 270 + six voice polls 540 = 1170 s). The voice state
    // settles in a frame or two and the polls run at a second's interval, so
    // 360 s covers two boots and a slow relay without letting a hung poll
    // hold the runner for twenty minutes. A hang is reported against the
    // test rather than the inner step; the trace still shows the last step
    // reached.
    test.setTimeout(360_000);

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
    // Realistic budget, not the sum of the inner waits (boot 180 + lobby 90 +
    // hud 150 + six polls 540 = 960 s). Each poll resolves in a frame or two
    // when the camera behaves (a frame is about a second on the runner), so
    // 480 s is several times the passing run and a stuck step cannot hold
    // the runner for sixteen minutes. A hang is reported against the test
    // rather than the inner step; the trace still shows the last step
    // reached.
    test.setTimeout(480_000);

    await boot(page, relayQuery());
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    // The tier's lie is switched off: this test is about what the camera
    // says, not about what the tier does to what it says.
    await pinTierMislead(page, 0);
    await pinGhost(page, 'dayan');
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
      // A door in reach takes the E press before the tool does (pickup, then
      // door, then tool), and some buildings put the orb next to a doorway.
      // The player is put on the side of the orb no door is within reach of,
      // facing the orb, so the shutter always reaches the camera.
      const doors = (g.G.level?.doors ?? []) as { pos: Vec3 }[];
      const nearDoor = (x: number, z: number) =>
        doors.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) < 2.4);
      const side = nearDoor(pos.x + 1.5, pos.z) ? -1 : 1;
      player.placeAt({ x: pos.x + side * 1.5, y: player.position.y, z: pos.z });
      player.yaw = Math.atan2(pos.x - player.position.x, pos.z - player.position.z);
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
      .poll(async () => (await ownReadings(page, 'camera')).length, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBeGreaterThan(0);
    const first = (await ownReadings(page, 'camera'))[0];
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
            // Wait for the published snapshot the equipment context reads,
            // not the controller's raw position: the two agree only once the
            // ghost has ticked.
            return Math.hypot(
              ghost.state.pos.x - player.position.x,
              ghost.state.pos.z - player.position.z,
            );
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(20);

    await page.keyboard.press('KeyE');
    await expect
      .poll(async () => (await ownReadings(page, 'camera')).length, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe(2);
    const second = (await ownReadings(page, 'camera'))[1];
    // The camera said there was nothing in the frame...
    expect(second.evidence).toBe('ball');
    expect(second.negative).toBe(true);
    // ...and nothing new is on the board.
    const after = await readEntries(page);
    expect(after.filter((entry) => entry.tool === 'camera')).toHaveLength(1);
  });
});
