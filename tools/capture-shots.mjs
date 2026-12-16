/**
 * Capture the game's screens on a hosted runner.
 *
 * The laptop this project is developed on has no GPU, so a browser here renders in
 * software at about one frame a second. Every visual check therefore happens on
 * GitHub Actions, where the shots are written to e2e-artifacts/shots and uploaded
 * as a build artifact.
 *
 * Usage: node tools/capture-shots.mjs [outDir]
 */

import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';
const OUT = process.argv[2] ?? join(process.cwd(), 'e2e-artifacts', 'shots');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--no-sandbox',
  ],
});

const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const problems = [];
// The problems are printed the moment they happen and are left where the
// page can be asked about them: a capture that dies on a timeout has to say
// what the page said before it died.
const note = (text) => {
  problems.push(text);
  console.log('PAGE PROBLEM: ' + text);
  try {
    window.__problems = problems.slice();
  } catch {
    /* the page may not be ready yet */
  }
};
page.on('pageerror', (e) => note('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') note('console: ' + m.text().slice(0, 300));
});

/**
 * What the page looks like right now: which screens are open, and which of
 * the game's systems are there at all.
 */
const diagnose = async (label) => {
  const state = await page.evaluate(() => {
    const g = window.__umbra;
    const screens = [...document.querySelectorAll('.screen')].map(
      (el) => el.id + (el.classList.contains('active') ? '*' : ''),
    );
    return {
      screens,
      ui: !!g?.G?.ui,
      economy: !!g?.G?.economy,
      money: g?.G?.economy?.money ?? null,
      tools: g?.G?.toolCatalogue?.length ?? -1,
      phase: g?.G?.phase ?? null,
      problems: window.__problems ?? [],
    };
  });
  console.log('diagnose ' + label + ' ' + JSON.stringify(state));
  return state;
};

await mkdir(OUT, { recursive: true });

let n = 0;
const shot = async (name) => {
  const file = join(OUT, String(++n).padStart(2, '0') + '-' + name + '.png');
  await page.screenshot({ path: file });
  console.log('shot', file);
};

const active = (sel) =>
  page.waitForFunction(
    (s) => document.querySelector(s)?.classList.contains('active'),
    sel,
    { timeout: 120_000 },
  );

await page.goto(BASE + '/?relay=' + encodeURIComponent(RELAY), {
  waitUntil: 'domcontentloaded',
  timeout: 120_000,
});
await page.waitForFunction(() => window.__umbra !== undefined, { timeout: 120_000 });
await wait(4000);
await shot('menu');

await page.click('#btn-create');
await active('#lobby');
await wait(2500);
await shot('lobby');

await diagnose('before the shop');
await page.click('#btn-shop');
await wait(1500);
await diagnose('after the shop');
await active('#shop');
await wait(1500);
await shot('shop');
await page.click('#btn-shop-close');
await wait(600);

// A contract that has something to carry out of the building.
await page.selectOption('#lobby-objective', 'bone');
await wait(500);

await page.click('#btn-start');
await active('#hud');
await wait(7000);
await shot('hud');

/**
 * The objective: the thing the team has to carry out of the building.
 *
 * The investigator stands a couple of metres from it and looks at it, so the
 * photograph is of the object and not of the room it is in.
 */
const objective = await page.evaluate(() => {
  const g = window.__umbra;
  const item = g.G.objectives?.item;
  const player = g.player;
  const level = g.G.level;
  const camera = g.G.render?.camera;
  if (!item?.pos || !player || !level || !camera) return null;
  const ox = item.pos.x;
  const oy = item.pos.y;
  const oz = item.pos.z;
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  // A step back, where the investigator can stand: the objective is on the
  // floor of a room, and half the time the middle of the room is inside a
  // wardrobe.
  let sx = ox - 1.1;
  let sz = oz;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = ox - Math.sin(a) * 1.1;
    const z = oz - Math.cos(a) * 1.1;
    if (!walkable(x, z)) continue;
    sx = x;
    sz = z;
    break;
  }
  // The investigator is held on the floor the objective is on, upstairs or
  // not, so the picture is of the object and not of a ceiling.
  const stand = () => player.placeAt({ x: sx, y: oy + 1.01, z: sz });
  stand();
  // The hold is released before the investigator picks the objective up, or
  // it puts them back where they were.
  window.__objectiveHold = window.setInterval(stand, 16);
  player.yaw = Math.atan2(-(ox - sx), -(oz - sz));
  // Looking down at the object: a positive pitch turns the camera up, so the
  // objective is below the investigator and the pitch is negative.
  player.pitch = -0.8;
  return { x: ox, y: oy, z: oz };
});
if (objective) {
  await wait(2500);
  await shot('objective');
  // Let the investigator go, then take the objective.
  await page.evaluate(() => {
    if (window.__objectiveHold) window.clearInterval(window.__objectiveHold);
  });
  await page.keyboard.press('KeyE');
  await wait(2000);
}

/**
 * How much room the opening view has, in metres.
 *
 * The first frame decides what the player thinks of the game, so the capture
 * records how far the investigator can see before a wall stops them, and how
 * high the camera is standing.
 */
const opening = await page.evaluate(() => {
  const g = window.__umbra;
  const physics = g.G.physics;
  const camera = g.G.render?.camera;
  if (!physics || !camera) return null;
  const yaw = g.player?.yaw ?? 0;
  const eye = {
    x: camera.position.x,
    y: camera.position.y,
    z: camera.position.z,
  };
  // The camera looks down -Z, so forward = (-sin(yaw), 0, -cos(yaw)).
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const REACH = 14;
  const hit = physics.firstHitDistance(eye, {
    x: eye.x + fx * REACH,
    y: eye.y,
    z: eye.z + fz * REACH,
  });
  return {
    sight: Number.isFinite(hit) ? Math.round(hit * 10) / 10 : REACH,
    eyeY: Math.round(camera.position.y * 100) / 100,
  };
});
console.log('opening', JSON.stringify(opening));

/**
 * What a frame costs, and how long a frame really takes.
 *
 * The draw calls are the number that decides whether a browser can hold a frame
 * rate, and they do not depend on the machine. The frame time does, and the
 * runner renders in software, so it is only ever a lower bound.
 */
const cost = await page.evaluate(async () => {
  const g = window.__umbra;
  const stats = g.G.render?.stats?.() ?? null;
  const frames = [];
  await new Promise((resolve) => {
    let last = performance.now();
    let count = 0;
    const tick = () => {
      const now = performance.now();
      frames.push(now - last);
      last = now;
      count += 1;
      if (count >= 90) resolve(undefined);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  frames.sort((a, b) => a - b);
  const median = frames[Math.floor(frames.length / 2)] ?? 0;
  return { stats, medianFrameMs: Math.round(median * 10) / 10 };
});
console.log('render cost', JSON.stringify(cost));

/**
 * The camera looks down -Z, so facing a target is atan2(-dx, -dz).
 *
 * The pitch is levelled as well: the shot before this one looked at the
 * objective on the floor and left the camera pointing at the floorboards, so
 * the picture of the building was of the boards.
 */
const face = async (tx, tz) => {
  await page.evaluate(
    ([x, z]) => {
      const g = window.__umbra;
      const p = g.player;
      if (!p) return;
      p.yaw = Math.atan2(-(x - p.position.x), -(z - p.position.z));
      p.pitch = 0;
    },
    [tx, tz],
  );
};

/** Stand in the middle of the building and look across it. */
const view = await page.evaluate(() => {
  const g = window.__umbra;
  const level = g.G.level;
  const player = g.player;
  const physics = g.G.physics;
  if (!level || !player) return null;
  const rooms = level.rooms ?? [];
  if (rooms.length < 2) return null;
  const here = rooms[0];
  let far = rooms[1];
  let farD = -1;
  for (const r of rooms) {
    const d = Math.hypot(r.pos.x - here.pos.x, r.pos.z - here.pos.z);
    if (d > farD) {
      farD = d;
      far = r;
    }
  }
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  // Stand where the investigator can stand and where the far room is in
  // sight: a photograph of a wall is not a photograph of the building.
  let spot = null;
  for (let i = 0; i < 24 && !spot; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = here.pos.x + Math.sin(a) * 1.6;
    const z = here.pos.z + Math.cos(a) * 1.6;
    if (!walkable(x, z)) continue;
    if (physics) {
      const gap = Math.hypot(far.pos.x - x, far.pos.z - z);
      const reach = physics.firstHitDistance(
        { x, y: 1.6, z },
        { x: far.pos.x, y: 1.6, z: far.pos.z },
      );
      if (reach < gap - 0.4) continue;
    }
    spot = { x, z };
  }
  if (!spot) spot = { x: here.pos.x, z: here.pos.z };
  player.placeAt({ x: spot.x, y: player.position.y, z: spot.z });
  return {
    from: here.type,
    to: far.type,
    distance: Math.round(farD),
    x: far.pos.x,
    z: far.pos.z,
  };
});
console.log('view', JSON.stringify(view));
if (view) {
  await face(view.x, view.z);
  await wait(4000);
  await shot('across-the-building');
}

/** The torch off, so the difference the beam makes is visible. */
await page.keyboard.press('KeyF');
await wait(4000);
await shot('torch-off');
await page.keyboard.press('KeyF');
await wait(2000);

/**
 * Stand where the ghost can be seen, and look straight at it.
 *
 * The spot matters: standing a fixed two metres back from a ghost that is
 * against a wall puts the investigator inside the wall, and the picture is
 * of plaster. So the spot has solid floor under it and a clear line to the
 * ghost, and the ghost is held where it is, because it roams fast enough to
 * walk out of frame while the picture is taken.
 */
const ghost = await page.evaluate(() => {
  const g = window.__umbra;
  const ghost = g.G.ghost;
  const player = g.player;
  const level = g.G.level;
  const physics = g.G.physics;
  const camera = g.G.render?.camera;
  // The height of the investigator's eye, so the ghost can be held on the
  // floor they are standing on.
  const eyeY = camera ? camera.position.y : 1.6;
  if (!ghost || !player || !level) return null;
  const px = player.position.x;
  const py = player.position.y;
  const pz = player.position.z;

  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };

  // The ghost is put in front of the investigator, on the investigator's own
  // floor.
  //
  // It used to be photographed where it was roaming, and it roams: on a
  // building with three floors it was often a storey above, so the camera
  // aimed up at the ceiling and the picture was of a lamp. The ghost is
  // held instead, and it is held where the investigator can see it.
  const floorY = eyeY - 1.62;
  let spot = null;
  for (const r of [2.2, 2.6, 1.8, 3.0, 3.4]) {
    for (let i = 0; i < 24 && !spot; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = px - Math.sin(a) * r;
      const z = pz - Math.cos(a) * r;
      if (!walkable(x, z)) continue;
      // The ghost has to be in sight from the investigator, or the picture is
      // of a wall.
      if (physics) {
        const reach = physics.firstHitDistance(
          { x: px, y: eyeY, z: pz },
          { x, y: floorY + 1.15, z },
        );
        if (reach < r - 0.3) continue;
      }
      spot = { x, z, r };
    }
    if (spot) break;
  }
  if (!spot) spot = { x: px, z: pz, r: 2 };
  const gx = spot.x;
  const gy = floorY;
  const gz = spot.z;

  player.placeAt({ x: px, y: py, z: pz });
  // The investigator's nerve is put back before the picture.
  //
  // With the ghost this close the nerve drains and the sanity effect takes
  // the whole frame: the photograph was of the effect and not of the ghost.
  player.sanity = 100;
  player.yaw = Math.atan2(-(gx - px), -(gz - pz));
  // Aim at the ghost's chest, not at the floor it stands on.
  //
  // The ghost's origin is its feet, so aiming at its position points the
  // camera at the floorboards and the picture is of a wall.
  player.pitch = Math.atan2(gy + 1.15 - eyeY, spot.r);

  // The ghost is held where it is, so it cannot wander out of the picture, and
  // on the floor the investigator is standing on, so the picture is of a ghost
  // and not of a ceiling.
  const hold = () => {
    const live = window.__umbra;
    const gh = live.G.ghost;
    if (!gh) return;
    gh.position.x = gx;
    gh.position.z = gz;
    gh.position.y = gy;
  };
  hold();
  window.setInterval(hold, 16);

  // The ghost is made to hunt.
  //
  // A ghost that walks the building has no body: it is only a silhouette
  // the beam can find, so a photograph of one is a photograph of nothing.
  // A hunting ghost manifests, and that is the thing the player is meant to
  // see.
  ghost.forceHunt?.();

  return {
    id: ghost.ghostId,
    mode: ghost.state.mode,
    visible: ghost.state.visible,
    // How far the ghost was held in front of the investigator.
    distance: Math.round(spot.r * 10) / 10,
    eyeY,
  };
});
console.log('ghost', JSON.stringify(ghost));
await wait(4000);
await diagnose('at the ghost');
await shot('ghost');

/**
 * What is actually in front of the camera.
 *
 * The ghost is the one thing in the game the player looks for, so the capture
 * says what is in the middle of the frame: the name, the geometry, the colour
 * and the opacity. A picture of the game that shows a white rectangle where
 * the ghost should be has to be explainable.
 */
const inFrame = await page.evaluate(() => {
  const g = window.__umbra;
  const render = g.G.render;
  const scene = render.scene;
  const camera = render.camera;
  const out = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.getWorldPosition(o.position.clone());
    const d = p.distanceTo(camera.position);
    if (d > 4) return;
    const v = p.clone().project(camera);
    if (Math.abs(v.x) > 0.35 || Math.abs(v.y) > 0.35) return;
    out.push({
      name: o.name || o.type,
      parent: o.parent?.name || '',
      d: Math.round(d * 10) / 10,
      geo: o.geometry?.type || '',
      color: o.material?.color?.getHexString?.() || '',
      opacity: o.material?.opacity,
      blending: o.material?.blending,
    });
  });
  return out;
});
console.log('inframe', JSON.stringify(inFrame));

/** The evidence board, with something on it. */
await page.evaluate(() => {
  const g = window.__umbra;
  const session = g.G.session;
  if (!session) return;
  // Two readings that a good many ghosts share, so the board has something to
  // say without giving the ghost away.
  session.recordEvidence('uv', 'uv', 1, g.G.selfId);
  session.recordEvidence('writing', 'book', 1, g.G.selfId);
});
await wait(1500);
await page.keyboard.press('Tab');
await wait(2000);
await shot('journal');
await page.keyboard.press('Tab');
await wait(1500);

/** The floor plan. */
await page.keyboard.press('KeyM');
await wait(1500);
await shot('floor-plan');
await page.keyboard.press('KeyM');
await wait(600);

/** The pause menu. */
await page.keyboard.press('Escape');
await wait(2000);
await shot('pause');
// The pause menu is over the results screen, so it is closed first.
await page.keyboard.press('Escape');
await wait(1500);

/**
 * The end of the contract.
 *
 * The objective is picked up and carried out to the truck, which is how a
 * contract is won, so the photograph is of a won contract and not of an
 * abandoned one.
 */
await page.evaluate(() => {
  const g = window.__umbra;
  const item = g.G.objectives?.item;
  const player = g.player;
  if (!item?.pos || !player) return;
  // Stand on the item, so it is picked up.
  player.placeAt({ x: item.pos.x, y: player.position.y, z: item.pos.z });
});
await wait(2500);
await page.evaluate(() => {
  const g = window.__umbra;
  const player = g.player;
  const van = g.G.level?.vanSpawn;
  if (!player || !van) return;
  // And carry it out to the truck.
  player.placeAt({ x: van.x, y: player.position.y, z: van.z });
});
// The contract ends when the objective reaches the truck.
await page
  .waitForFunction(
    () => document.getElementById('results')?.classList.contains('active'),
    { timeout: 30_000 },
  )
  .catch(() => undefined);
await wait(1500);
await shot('results');

if (problems.length) {
  console.log('--- PAGE PROBLEMS ---');
  for (const p of problems.slice(0, 30)) console.log(p);
} else {
  console.log('no page errors');
}

await browser.close();
console.log('done');
