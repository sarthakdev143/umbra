import { test, expect, type Page } from '@playwright/test';
import { HUD_TIMEOUT, LOBBY_TIMEOUT, QUICK_TIMEOUT, boot, relayQuery } from './helpers';

/**
 * The opening:
 *
 *   1. the investigator starts on the ground floor, in a room, with the
 *      furniture clear of the spot they stand on,
 *   2. the first frame has depth in it, so the game does not open on a wall,
 *   3. the camera sits at a height a person could actually look from,
 *   4. the torch beam points away from the lens rather than behind it,
 *   5. the physics world reports walls, so the audio can be muffled by them.
 *
 * The runner renders in software, so the timeouts are generous.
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

/**
 * What the physics world knows about the level in front of the player.
 *
 * The occluders are the boxes the cheap line-of-sight tests use, so their
 * number says how much geometry the world is holding: one contract's worth,
 * or two contracts' worth if the old level was never thrown away.
 */
const readWorld = async (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: {
        level: { colliders: unknown[] } | null;
        physics: {
          occluderCount: number;
          firstHitDistance: (
            a: { x: number; y: number; z: number },
            b: { x: number; y: number; z: number },
          ) => number;
        } | null;
        render: { camera: { position: { x: number; y: number; z: number } } };
      };
      player: {
        yaw: number;
        position: { x: number; y: number; z: number };
      } | null;
    };
    const physics = g.G.physics;
    const player = g.player;
    const level = g.G.level;
    if (!physics || !player || !level) return null;
    const eye = {
      x: player.position.x,
      y: g.G.render.camera.position.y,
      z: player.position.z,
    };
    // The camera looks down -Z at yaw 0, so forward = (-sin(yaw), 0, -cos(yaw)).
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const REACH = 14;
    const hit = physics.firstHitDistance(eye, {
      x: eye.x + fx * REACH,
      y: eye.y,
      z: eye.z + fz * REACH,
    });
    return {
      occluders: physics.occluderCount,
      colliders: level.colliders.length,
      sight: Number.isFinite(hit) ? hit : REACH,
    };
  });
test.describe('the opening', () => {
  test('the investigator starts in a room with the view open', async ({ page }) => {
    test.setTimeout(960_000);
    await startSolo(page);

    const opening = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          level: {
            rooms: { pos: { x: number; z: number }; type: string; floor?: number }[];
            nav: {
              cell: number;
              origin: { x: number; y: number; z: number };
              width: number;
              depth: number;
              walkable: Uint8Array;
            };
          } | null;
          physics: {
            firstHitDistance: (
              a: { x: number; y: number; z: number },
              b: { x: number; y: number; z: number },
            ) => number;
          } | null;
          render: { camera: { position: { x: number; y: number; z: number } } };
        };
        player: {
          yaw: number;
          position: { x: number; y: number; z: number };
        } | null;
      };

      const level = g.G.level;
      const player = g.player;
      if (!level || !player) return null;

      const eye = {
        x: player.position.x,
        y: g.G.render.camera.position.y,
        z: player.position.z,
      };
      // The camera looks down -Z at yaw 0, so forward = (-sin(yaw), 0, -cos(yaw)).
      const fx = -Math.sin(player.yaw);
      const fz = -Math.cos(player.yaw);
      const REACH = 14;
      const hit = g.G.physics
        ? g.G.physics.firstHitDistance(eye, {
            x: eye.x + fx * REACH,
            y: eye.y,
            z: eye.z + fz * REACH,
          })
        : 0;
      const sight = Number.isFinite(hit) ? hit : REACH;

      // How far the eye can see in every direction, so the test can say that
      // the view the investigator was given is the deepest the room offers.
      let best = 0;
      for (let i = 0; i < 48; i++) {
        const yaw = (i / 48) * Math.PI * 2;
        const sx = -Math.sin(yaw);
        const sz = -Math.cos(yaw);
        const sHit = g.G.physics
          ? g.G.physics.firstHitDistance(eye, {
              x: eye.x + sx * REACH,
              y: eye.y,
              z: eye.z + sz * REACH,
            })
          : 0;
        const s = Number.isFinite(sHit) ? sHit : REACH;
        if (s > best) best = s;
      }

      // Which room is the investigator standing in?
      let room: { type: string; floor?: number; d: number } | null = null;
      for (const r of level.rooms) {
        const d = Math.hypot(r.pos.x - eye.x, r.pos.z - eye.z);
        if (!room || d < room.d) room = { type: r.type, floor: r.floor, d };
      }

      // Is the spot under the investigator's feet solid ground?
      const nav = level.nav;
      const cx = Math.floor((eye.x - nav.origin.x) / nav.cell);
      const cz = Math.floor((eye.z - nav.origin.z) / nav.cell);
      const walkable =
        cx >= 0 && cz >= 0 && cx < nav.width && cz < nav.depth
          ? !!nav.walkable[cz * nav.width + cx]
          : false;

      return {
        room: room ? { type: room.type, floor: room.floor, d: room.d } : null,
        sight,
        best,
        eyeY: eye.y,
        walkable,
      };
    });

    expect(opening).not.toBeNull();
    if (!opening) return;

    // A room, on the ground floor, and the investigator is in it.
    expect(opening.room).not.toBeNull();
    expect(opening.room?.floor).toBe(0);
    expect(opening.room?.d).toBeLessThan(4);

    // The feet are on solid ground.
    expect(opening.walkable).toBe(true);

    // The first frame has depth: the view is not a wall at arm's length.
    expect(opening.sight).toBeGreaterThan(2.2);

    // And it is the deepest view the room offers, which is what the search
    // for it is for. The old search reported every direction as clear and
    // always picked the first one, so the investigator opened on a wall.
    // The tie break towards the middle of the building can give up a couple
    // of metres of depth for a better direction, so the margin is loose.
    expect(opening.sight).toBeGreaterThan(opening.best - 2.5);

    // The camera is at the height a person looks from.
    expect(opening.eyeY).toBeGreaterThan(1.5);
    expect(opening.eyeY).toBeLessThan(1.8);
  });

  test('the torch beam points away from the lens', async ({ page }) => {
    test.setTimeout(960_000);
    await startSolo(page);

    const beam = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          render: {
            camera: { position: { x: number; y: number; z: number } };
            torchBeam: {
              geometry: {
                boundingBox: { min: { z: number }; max: { z: number } } | null;
                computeBoundingBox: () => void;
              };
              updateWorldMatrix: (a: boolean, b: boolean) => void;
            };
          };
        };
      };
      const mesh = g.G.render.torchBeam;
      // The bounding box is not computed until it is asked for.
      mesh.geometry.computeBoundingBox();
      mesh.updateWorldMatrix(true, false);
      const box = mesh.geometry.boundingBox;
      if (!box) return null;
      // The camera looks down -Z, so a beam in front of it has negative Z.
      return { minZ: box.min.z, maxZ: box.max.z };
    });

    expect(beam).not.toBeNull();
    if (!beam) return;
    expect(beam.maxZ).toBeLessThanOrEqual(0);
  });

  test('the walls stop a line of sight and a sound', async ({ page }) => {
    test.setTimeout(960_000);
    await startSolo(page);

    const walls = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          level: { colliders: unknown[] } | null;
          physics: {
            occlusion: (
              a: { x: number; y: number; z: number },
              b: { x: number; y: number; z: number },
            ) => number;
          } | null;
        };
        player: { position: { x: number; y: number; z: number } } | null;
      };
      const physics = g.G.physics;
      const player = g.player;
      if (!physics || !player) return null;
      const eye = {
        x: player.position.x,
        y: player.position.y,
        z: player.position.z,
      };
      // A line that leaves the room and comes back through a wall.
      const through = physics.occlusion(eye, {
        x: eye.x + 40,
        y: eye.y,
        z: eye.z + 40,
      });
      return { through };
    });

    expect(walls).not.toBeNull();
    if (!walls) return;
    // A line out through the wall is blocked, not clear.
    expect(walls.through).toBeGreaterThan(0);
  });

  test('a second contract is built on fresh geometry', async ({ page }) => {
    test.setTimeout(960_000);
    await startSolo(page);

    const first = await readWorld(page);
    expect(first).not.toBeNull();
    if (!first) return;
    // One contract's worth of geometry: the boxes the cheap line-of-sight
    // tests use are the level's own colliders.
    expect(first.occluders).toBe(first.colliders);

    // Leave the contract the way a player does, then start another.
    await page.keyboard.press('Escape');
    await expect(page.locator('#pause')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await page.click('#btn-leave-contract');
    await expect(page.locator('#results')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await page.click('#btn-results-close');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    await page.waitForTimeout(2500);

    const second = await readWorld(page);
    expect(second).not.toBeNull();
    if (!second) return;
    // The previous contract's walls are gone: the world holds this
    // contract's geometry and nothing else. Left in place, every line of
    // sight crossed two walls and was blocked, so the ghost could never see
    // a player and every sound was muffled.
    expect(second.occluders).toBe(second.colliders);
    // And the opening is not blocked by them.
    expect(second.sight).toBeGreaterThan(2.2);
  });

  test('an investigator who falls out of the world is put back on their feet', async ({
    page,
  }) => {
    test.setTimeout(960_000);
    await startSolo(page);

    // Drop the player through the floor.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        player: {
          position: { x: number; y: number; z: number };
          placeAt: (p: { x: number; y: number; z: number }) => void;
        } | null;
      };
      const p = g.player;
      if (!p) return;
      p.placeAt({ x: p.position.x, y: -40, z: p.position.z });
    });
    // The rescue is waited for: it happens on a frame, and the runner
    // draws at about a frame a second.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { G: { fallRescues: number } };
                }
              ).__umbra.G.fallRescues,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(0);

    const rescued = await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          spawnPoint: { x: number; y: number; z: number } | null;
          fallRescues: number;
          render: { camera: { position: { x: number; y: number; z: number } } };
        };
        player: { position: { x: number; y: number; z: number } } | null;
      };
      const p = g.player;
      if (!p || !g.G.spawnPoint) return null;
      return {
        y: p.position.y,
        spawnY: g.G.spawnPoint.y,
        eyeY: g.G.render.camera.position.y,
        rescues: g.G.fallRescues,
      };
    });

    expect(rescued).not.toBeNull();
    if (!rescued) return;
    expect(rescued.rescues).toBeGreaterThan(0);
    // The feet are on the floor: the capsule sits a foot's height above the
    // spawn, and the camera is at eye height. The old code dropped the
    // player half a metre, which put the camera at chest height.
    expect(rescued.y - rescued.spawnY).toBeGreaterThan(0.9);
    expect(rescued.eyeY).toBeGreaterThan(1.5);
    expect(rescued.eyeY).toBeLessThan(1.8);
  });
});
