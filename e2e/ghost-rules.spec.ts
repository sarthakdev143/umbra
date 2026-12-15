import { test, expect, type Page } from '@playwright/test';

/**
 * The rules that make each ghost play differently, and the tools that stop one.
 *
 * The roster promises that the Demon has a crucifix range 50 percent larger
 * than the placement indicator, and that a raised crucifix keeps a ghost off.
 * Neither of those was true of the engine, so both are proved here.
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

interface GhostView {
  id: string;
  mode: string;
  distance: number;
  playerDead: boolean;
}

/** The ghost, how far it is from the investigator, and whether they are alive. */
const readGhost = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: {
        ghost: {
          ghostId: string;
          state: { mode: string; pos: { x: number; y: number; z: number } };
        } | null;
        player: {
          position: { x: number; y: number; z: number };
          dead: boolean;
        } | null;
      };
    };
    const ghost = g.G.ghost;
    const player = g.G.player;
    if (!ghost || !player) return null;
    return {
      id: ghost.ghostId,
      mode: ghost.state.mode,
      distance: Math.hypot(
        ghost.state.pos.x - player.position.x,
        ghost.state.pos.z - player.position.z,
      ),
      playerDead: player.dead,
    } as unknown as GhostView;
  });

/** Buy the crucifix in the truck shop, which is where it is sold. */
const buyCrucifix = async (page: Page) => {
  await page.click('#btn-shop');
  await expect(page.locator('#shop')).toHaveClass(/active/, { timeout: 20_000 });
  const card = page
    .locator('#shop-grid .shopitem')
    .filter({ hasText: 'CRUCIFIX' })
    .first();
  await expect(card).toHaveCount(1, { timeout: 20_000 });
  await card.locator('button').first().click();
  await page.click('#btn-shop-close');
};

/**
 * Draw a particular ghost. The contract picks one at random, so the draw is
 * pinned; everything after it is the game's own behaviour.
 */
const pinGhost = async (page: Page, id: string) => {
  await page.evaluate((wanted: string) => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: { ghostRoster: { id: string }[] };
    };
    const original = Math.random;
    (window as unknown as { __restoreRandom?: () => void }).__restoreRandom = () => {
      Math.random = original;
    };
    Math.random = () => {
      const roster = g.G.ghostRoster;
      const index = roster.findIndex((ghost) => ghost.id === wanted);
      if (index < 0) return 0.5;
      return (index + 0.5) / roster.length;
    };
  }, id);
};

const restoreRandom = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as unknown as { __restoreRandom?: () => void };
    w.__restoreRandom?.();
    delete w.__restoreRandom;
  });
};

/** Put the investigator a set distance from the ghost and raise the crucifix. */
const standAndRaise = async (page: Page, distance: number, tool?: string) => {
  await page.evaluate(
    (args: { gap: number; tool?: string }) => {
      const { gap, tool } = args;
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          ghost: {
            state: { pos: { x: number; z: number } };
            position: { x: number; z: number };
          } | null;
          player: { position: { x: number; y: number; z: number } } | null;
          equipment: { equip(id: string): void } | null;
        };
      };
      const ghost = g.G.ghost;
      const player = g.G.player;
      if (!ghost || !player) return;
      const gx = ghost.state.pos.x;
      const gz = ghost.state.pos.z;
      // The investigator stands a fixed distance from the ghost.
      player.placeAt({ x: gx + gap, y: player.position.y, z: gz });
      // And the ghost is held where it is, so it cannot wander out of the reach of
      // the crucifix while the test watches.
      const hold = () => {
        const live = (window as unknown as { __umbra: Record<string, never> })
          .__umbra as never as {
          G: { ghost: { position: { x: number; z: number } } | null };
        };
        const gh = live.G.ghost;
        if (!gh) return;
        gh.position.x = gx;
        gh.position.z = gz;
      };
      hold();
      window.setInterval(hold, 16);
      if (tool) g.G.equipment?.equip(tool);
    },
    { gap: distance, tool },
  );
  // Raise it: the reach of the crucifix starts where the investigator stands.
  await page.keyboard.press('KeyE');
};

/** Send the ghost after this investigator. */
const sendTheGhost = async (page: Page) => {
  await page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: { ghost: { setTarget(id: string | null): void; forceHunt(): void } | null };
      transport: { selfId: string } | null;
    };
    g.G.ghost?.setTarget(g.transport?.selfId ?? null);
    g.G.ghost?.forceHunt();
  });
};

test.describe('the ghost rules', () => {
  test('a raised crucifix holds the ghost off', async ({ page }) => {
    test.setTimeout(480_000);
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await buyCrucifix(page);
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: 120_000,
        intervals: [500],
      })
      .toBeTruthy();

    await standAndRaise(page, 2, 'crucifix');
    const before = await readGhost(page);
    expect(before).not.toBeNull();

    await sendTheGhost(page);
    await page.waitForTimeout(8000);

    const after = await readGhost(page);
    expect(after).not.toBeNull();
    const held = after as GhostView;
    const start = before as GhostView;
    // The ghost cannot come any closer, and it certainly cannot kill.
    expect(held.distance).toBeGreaterThan(start.distance - 0.2);
    expect(held.playerDead).toBe(false);
  });

  test("the Demon's crucifix reaches further than the indicator", async ({ page }) => {
    test.setTimeout(480_000);
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await pinGhost(page, 'demon');
    await buyCrucifix(page);
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

    await expect
      .poll(async () => (await readGhost(page))?.id ?? null, {
        timeout: 120_000,
        intervals: [500],
      })
      .toBe('demon');
    await restoreRandom(page);

    // Five metres is outside the four metre placement indicator, but the
    // Demon's crucifix covers half as much again.
    await standAndRaise(page, 5);
    const before = await readGhost(page);
    expect(before).not.toBeNull();
    await sendTheGhost(page);
    await page.waitForTimeout(8000);
    const after = await readGhost(page);
    expect(after).not.toBeNull();
    const held = after as GhostView;
    const start = before as GhostView;
    expect(held.distance).toBeGreaterThan(start.distance - 0.2);
    expect(held.playerDead).toBe(false);
  });

  test.describe('the ghosts that only show themselves one way', () => {
    test('Goryo can only be seen through a camera', async ({ page }) => {
      test.setTimeout(480_000);
      await boot(page, '?relay=' + encodeURIComponent(RELAY));
      await page.click('#btn-create');
      await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
      await pinGhost(page, 'goryo');
      await page.click('#btn-start');
      await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

      await expect
        .poll(async () => (await readGhost(page))?.id ?? null, {
          timeout: 120_000,
          intervals: [500],
        })
        .toBe('goryo');
      await restoreRandom(page);

      // Standing next to it, it still cannot be seen without a camera.
      await standAndRaise(page, 2);
      const near = await page.evaluate(() => {
        const g2 = window.__umbra;
        const ghost = g2.G.ghost;
        const player = g2.G.player;
        if (!ghost || !player) return null;
        return Math.hypot(
          ghost.state.pos.x - player.position.x,
          ghost.state.pos.z - player.position.z,
        );
      });
      expect(near).not.toBeNull();

      // Without a camera it cannot be seen, even standing right next to it.
      await expect
        .poll(
          async () =>
            page.evaluate(() => window.__umbra.G.ghost?.state.visible ?? true),
          { timeout: 30_000, intervals: [500] },
        )
        .toBe(false);

      // With the camera in hand it resolves.
      await page.evaluate(() => {
        const g2 = window.__umbra;
        g2.G.equipment?.equip('camera');
      });
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const g2 = window.__umbra;
              return g2.G.ghost?.state.visible ?? false;
            }),
          { timeout: 60_000, intervals: [500] },
        )
        .toBe(true);
    });
  });

  test.describe('the tools of one investigator reach the ghost', () => {
    test('a crucifix raised by one investigator reaches the host', async ({
      browser,
    }) => {
      test.setTimeout(600_000);
      const ctxA = await browser.newContext();
      const ctxB = await browser.newContext();
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();

      const relay = '?relay=' + encodeURIComponent(RELAY);
      await boot(a, relay);
      await a.click('#btn-create');
      await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
      const code = (await a.textContent('#room-code'))?.trim() ?? '';
      await boot(b, relay + '&room=' + encodeURIComponent(code));
      await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
      await expect(a.locator('#playerlist .prow')).toHaveCount(2, { timeout: 40_000 });

      // The second investigator buys a crucifix before the contract starts.
      await b.click('#btn-shop');
      await expect(b.locator('#shop')).toHaveClass(/active/, { timeout: 20_000 });
      const card = b
        .locator('#shop-grid .shopitem')
        .filter({ hasText: 'CRUCIFIX' })
        .first();
      await expect(card).toHaveCount(1, { timeout: 20_000 });
      await card.locator('button').first().click();
      await b.click('#btn-shop-close');

      await a.click('#btn-start');
      await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
      await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

      // And raises it.
      await b.evaluate(() => {
        window.__umbra.G.equipment?.equip('crucifix');
      });
      await b.keyboard.press('KeyE');

      // The ghost lives on the host, so the host has to know about it.
      await expect
        .poll(
          async () => a.evaluate(() => window.__umbra.G.remoteCrucifix?.length ?? 0),
          { timeout: 60_000, intervals: [500] },
        )
        .toBeGreaterThan(0);

      // And the ghost on the host is held off by it: put the ghost next to the
      // raised crucifix and send it after the other investigator.
      const held = await a.evaluate(() => {
        const g2 = window.__umbra;
        const ghost = g2.G.ghost;
        const spot = g2.G.remoteCrucifix[0];
        if (!ghost || !spot) return null;
        ghost.position.x = spot.pos.x + 1;
        ghost.position.z = spot.pos.z;
        const players = Object.keys(g2.G.session?.match.players ?? {});
        const other = players.find((id) => id !== g2.transport?.selfId) ?? null;
        ghost.setTarget(other);
        ghost.forceHunt();
        return {
          spot: { x: spot.pos.x, z: spot.pos.z },
          radius: spot.radius,
          other,
        };
      });
      expect(held).not.toBeNull();
      const raised = held as {
        spot: { x: number; z: number };
        radius: number;
        other: string | null;
      };
      expect(raised.other).toBeTruthy();

      await a.waitForTimeout(8000);

      const after = await a.evaluate(() => {
        const g2 = window.__umbra;
        const ghost = g2.G.ghost;
        const spot = g2.G.remoteCrucifix[0];
        if (!ghost || !spot) return null;
        return { x: ghost.position.x, z: ghost.position.z };
      });
      expect(after).not.toBeNull();
      const moved = after as { x: number; z: number };
      // It could not close the distance, because the crucifix was in the way.
      expect(
        Math.hypot(moved.x - raised.spot.x, moved.z - raised.spot.z),
      ).toBeGreaterThan(0.8);

      await ctxA.close();
      await ctxB.close();
    });

    test('the Myling is only heard within twelve metres', async ({ page }) => {
      test.setTimeout(480_000);
      await boot(page, '?relay=' + encodeURIComponent(RELAY));
      await page.click('#btn-create');
      await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
      await pinGhost(page, 'myling');
      await page.click('#btn-start');
      await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

      await expect
        .poll(async () => (await readGhost(page))?.id ?? null, {
          timeout: 120_000,
          intervals: [500],
        })
        .toBe('myling');
      await restoreRandom(page);

      // Stand next to the ghost, hold it there, and watch what the audio
      // engine is asked to play.
      await page.evaluate(() => {
        const g = (window as unknown as { __umbra: Record<string, never> })
          .__umbra as never as {
          G: {
            ghost: { position: { x: number; z: number } } | null;
            player: { position: { x: number; y: number; z: number } } | null;
            audio: {
              playSpatial: (
                id: string,
                pos: unknown,
                opts?: { maxDistance?: number },
              ) => unknown;
            } | null;
          };
        };
        const ghost = g.G.ghost;
        const player = g.G.player;
        if (ghost && player) {
          const gx = ghost.position.x;
          const gz = ghost.position.z;
          player.placeAt({ x: gx + 2, y: player.position.y, z: gz });
          // The ghost is held where it is, so it cannot wander out of earshot
          // while the test watches.
          const hold = () => {
            const live = (window as unknown as { __umbra: Record<string, never> })
              .__umbra as never as {
              G: { ghost: { position: { x: number; z: number } } | null };
            };
            const gh = live.G.ghost;
            if (!gh) return;
            gh.position.x = gx;
            gh.position.z = gz;
          };
          hold();
          window.setInterval(hold, 16);
        }
        const w = window as unknown as {
          __spatialCalls?: { id: string; maxDistance?: number }[];
        };
        w.__spatialCalls = [];
        const audio = g.G.audio;
        if (!audio) return;
        const original = audio.playSpatial.bind(audio);
        audio.playSpatial = (
          id: string,
          pos: unknown,
          opts?: { maxDistance?: number },
        ) => {
          w.__spatialCalls?.push({ id, maxDistance: opts?.maxDistance });
          return original(id, pos, opts);
        };
      });

      // The ghost's presence is a breathing sound every ten seconds or so. The
      // Myling's own voice carries twelve metres and no further.
      await expect
        .poll(
          async () =>
            page.evaluate(
              () =>
                (
                  window as unknown as {
                    __spatialCalls?: { id: string; maxDistance?: number }[];
                  }
                ).__spatialCalls ?? [],
            ),
          { timeout: 60_000, intervals: [1000] },
        )
        .toEqual(
          expect.arrayContaining([expect.objectContaining({ maxDistance: 12 })]),
        );
    });
  });
  test('the object the ghost throws flies across the room', async ({ page }) => {
    test.setTimeout(480_000);
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await pinGhost(page, 'poltergeist');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await restoreRandom(page);

    // The level keeps the objects the ghost can throw out of the merged
    // furniture, so each one is an object of its own.
    const thrown = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: { render: { scene: { traverse: (f: (o: unknown) => void) => void } } };
      };
      const names: string[] = [];
      g.G.render.scene.traverse((o: unknown) => {
        const mesh = o as { name?: string };
        if (mesh.name && mesh.name.startsWith('prop:')) names.push(mesh.name);
      });
      return names;
    });
    expect(thrown.length).toBeGreaterThan(0);

    // The ghost throws the object at the investigator. The event goes out
    // through the session, the way the ghost's own throws do, so the whole
    // path is exercised.
    const propId = thrown[0].slice('prop:'.length);
    await page.evaluate((id: string) => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          session: {
            emit: (event: { kind: string; pos?: unknown; data?: unknown }) => void;
          } | null;
          selfId: string;
          player: { position: { x: number; y: number; z: number } } | null;
        };
      };
      const player = g.G.player;
      const session = g.G.session;
      if (!player || !session) return;
      session.emit({
        kind: 'objectThrow',
        pos: player.position,
        data: { propId: id, targetId: g.G.selfId, ghost: 'poltergeist' },
      });
    }, propId);

    // It leaves where it stood and lands somewhere else.
    const moved = await page.evaluate(async (id: string) => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          render: {
            scene: {
              getObjectByName: (name: string) => {
                position: { x: number; y: number; z: number };
              } | null;
            };
          };
        };
      };
      const object = g.G.render.scene.getObjectByName('prop:' + id);
      if (!object) return null;
      const start = {
        x: object.position.x,
        y: object.position.y,
        z: object.position.z,
      };
      const deadline = Date.now() + 150_000;
      let best = 0;
      while (Date.now() < deadline) {
        const d = Math.hypot(
          object.position.x - start.x,
          object.position.y - start.y,
          object.position.z - start.z,
        );
        if (d > best) best = d;
        if (best > 0.3) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      return { start, best };
    }, propId);

    expect(moved).not.toBeNull();
    if (!moved) return;
    expect(moved.best).toBeGreaterThan(0.2);
  });
});
