/**
 * Proves the frame budget is real, without a browser.
 *
 * The development machine has no GPU, so no browser can be run here to count
 * draw calls on a real GPU. What this does instead is build every map at
 * three fixed seeds, count what the scene would submit the way three.js counts it,
 * and hold the result against the budget in `src/render/perf/budget.ts` -
 * the same budget the F3 overlay prints and the same one the adaptive
 * quality acts on.
 *
 * It also proves the two things only the code can prove: that the light
 * culling switches off the lights the player cannot see, and that the
 * adaptive quality gives the resolution up first, steps the quality down
 * when the frame is over the budget, and gives both back when it is under.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-perf.ts
 */

import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import {
  BEAM_ALPHA_GLSL,
  BEAM_NEAR,
  BEAM_NEAR_FADE,
  BEAM_OPACITY,
  RenderSystem,
  beamAlpha,
  qualityForRenderer,
} from '../src/render/renderer.js';
import { CONFIG } from '../src/core/config.js';
import { GhostAvatar } from '../src/game/player/ghost-avatar.js';
import { measureScene } from '../src/render/perf/scene.js';
import {
  collectLevelLights,
  cullLevelLights,
  ruleFor,
} from '../src/render/perf/lights.js';
import {
  CANDLE_POOL_POINTS,
  FRAME_BUDGET,
  GOVERNOR_QUALITY_FLIP_INTERVAL_MS,
  MIN_RENDER_SCALE,
  QUALITY_ORDER,
  lightsAllowed,
} from '../src/render/perf/budget.js';
import { PROP_FACTORIES } from '../src/game/props/index.js';
import { CANDLE_POOL_SIZE } from '../src/game/props/candle.js';
import { createBot, type BotContext } from '../src/bot/bot.js';
import { createEquipmentSystem } from '../src/game/equipment/index.js';
import type { EquipmentContext } from '../src/game/equipment/types.js';
import { AdaptiveQuality } from '../src/render/perf/adapt.js';
import { FrameMeter } from '../src/render/perf/measure.js';
import { formatPerf } from '../src/render/perf/overlay.js';
import type { PerfReading } from '../src/render/perf/measure.js';
import type { QualityAction } from '../src/render/perf/adapt.js';
import type { QualityLevel } from '../src/core/types.js';

/**
 * The seeds every map is measured at. Fixed and arbitrary, pinned so a
 * failure reproduces: 20251214 is the original measurement seed (every
 * number in this file's history was taken at it); the other two keep a
 * map that only fits the budget for one lucky layout from passing. The
 * full sweep runs at all three on all eight maps: the single-seed run
 * took ~11 s wall, so tripling the seeds stays near half a minute and
 * needs no sampling compromise.
 */
const SEEDS = [20251214, 987654321, 424242] as const;

/** The original seed, still used by the candle-pool section below. */
const seed = SEEDS[0];

/** The height of the investigator's eye. */
const EYE = 1.66;

const pad = (s: string | number, n: number): string => String(s).padEnd(n);
const num = (v: number): string => v.toLocaleString('en-US');

let failures = 0;

/**
 * Runs one check and prints its line.
 *
 * @param label what is being checked
 * @param ok whether it holds
 * @param detail the numbers it was checked against
 */
function check(label: string, ok: boolean, detail?: string): void {
  const line = label + (detail ? '  (' + detail + ')' : '');
  if (ok) {
    console.log('ok   ' + line);
    return;
  }
  failures++;
  console.error('FAIL ' + line);
}

/** The chain each quality is meant to run. */
const EXPECTED_CHAIN: Record<QualityLevel, string[]> = {
  low: ['render', 'grade', 'output'],
  medium: ['render', 'bloom', 'grade', 'output'],
  high: ['render', 'ssao', 'bloom', 'grade', 'output'],
  ultra: ['render', 'ssao', 'bloom', 'grade', 'output'],
};

/** What one map at one seed costs. */
interface MapReport {
  id: string;
  /** The seed this run was generated from. */
  seed: number;
  rooms: number;
  objects: number;
  meshes: number;
  drawCalls: number;
  triangles: number;
  /** The lights the building put in its scene. */
  lights: number;
  /** The lights the rule leaves lit at the high preset. */
  lightsDrawn: number;
  /** The lights that cast a shadow. */
  shadowCasters: number;
  /** The shadow-map draws measureScene counted at the yaw-sweep maximum. */
  shadowDrawCalls: number;
  /** The post-processing passes the high preset runs. */
  passes: number;
  /** The lights the culling switched off. */
  dropped: number;
  /** The farthest light the culling kept, and the nearest it dropped. */
  keptFarthest: number;
  droppedNearest: number;
}

/**
 * The shadow-map draws a level may cost in this measurement: the frozen
 * moon's structure casters only (wall/ceiling merged buckets + the
 * instanced door leaves = 3 meshes) plus the torch's cone.
 *
 * Round-9 perf audit: the old bound of 0 rested on stripping every
 * caster — true before 6d427f8, false since. The game now casts the
 * building shell into the moon (level-build.ts) so interiors occlude,
 * and freezes that map (autoUpdate=false; invalidated on level load,
 * quality resize and door swings). Measured structure-only shadow
 * draws at seed 20251214: max 6 per map (moon 3 + torch ≤3, no avatars
 * in the rig — the real game adds ≤4 avatars × 3 meshes, still inside
 * FRAME_BUDGET.shadowCasters). This bound now fails if a new caster
 * class appears, which is the point: justify it here, don't strip it.
 */
const SHADOW_DRAW_BOUND = 6;

const reports: MapReport[] = [];
let anyDropped = false;

/** Every map at every seed: the budget must hold for the worst layout, not the measured one. */
const MAP_SEED_RUNS = MAP_SPECS.flatMap((spec) =>
  SEEDS.map((runSeed) => ({ spec, runSeed })),
);

for (const { spec, runSeed } of MAP_SEED_RUNS) {
  const level = generateLevel(spec, runSeed);
  const system = new RenderSystem();
  // The high preset is the one the numbers are reported at.
  system.setQuality('high');
  system.scene.add(level.group);
  // The game's own caster policy (level-build.ts): structure only —
  // wall/ceiling/doorLeaves cast into the moon; wallAccent is a cosmetic
  // skin over the wall box and never casts (casting it measured 8 > 6).
  // Everything else stripped. The measurement applies the same
  // predicate instead of blanket-stripping, so a new caster class
  // shows up here.
  level.group.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; castShadow?: boolean; name?: string };
    if (!mesh.isMesh) return;
    mesh.castShadow =
      mesh.name === 'level:wall' ||
      mesh.name === 'level:ceiling' ||
      mesh.name === 'level:doorLeaves';
  });

  const camera = system.camera;
  camera.aspect = 16 / 9;
  camera.updateProjectionMatrix();

  // The places a player stands: the spawn, and the middle of every room.
  const spots: THREE.Vector3[] = [];
  const spawn = level.spawnPoints[0];
  if (spawn) spots.push(new THREE.Vector3(spawn.x, spawn.y + EYE, spawn.z));
  for (const room of level.rooms) {
    spots.push(new THREE.Vector3(room.pos.x, room.baseY + EYE, room.pos.z));
  }

  // The worst the map can cost: the most expensive place to stand in, and
  // the most expensive way to face from it. The old fixed -Z facing never
  // swept the long sightlines where merged geometry and loose props spike,
  // so the asserts below run on the MAX across yaws, per spot and per map.
  let drawCalls = 0;
  let triangles = 0;
  let objects = 0;
  let meshes = 0;
  let shadowDrawCalls = 0;
  for (const spot of spots) {
    for (const yawDeg of [0, 90, 180, 270]) {
      camera.position.copy(spot);
      camera.rotation.set(0, THREE.MathUtils.degToRad(yawDeg), 0);
      const cost = measureScene(system.scene, camera);
      drawCalls = Math.max(drawCalls, cost.drawCalls);
      triangles = Math.max(triangles, cost.triangles);
      objects = Math.max(objects, cost.objects);
      meshes = Math.max(meshes, cost.meshes);
      shadowDrawCalls = Math.max(shadowDrawCalls, cost.shadowDrawCalls);
    }
  }

  // The lights, culled from the spawn the way the game culls them.
  const lights = collectLevelLights(level.group);
  const cameraAt = spawn
    ? new THREE.Vector3(spawn.x, spawn.y + EYE, spawn.z)
    : new THREE.Vector3();
  const culled = cullLevelLights(lights, cameraAt, ruleFor('high'));

  // The lights the shader would carry at every preset.
  const drawnByQuality: Partial<Record<QualityLevel, number>> = {};
  for (const quality of QUALITY_ORDER) {
    cullLevelLights(lights, cameraAt, ruleFor(quality));
    camera.position.copy(cameraAt);
    drawnByQuality[quality] = measureScene(system.scene, camera).lightsDrawn;
  }

  // The shadow casters: the moon of the building and the torch of the player.
  camera.position.copy(cameraAt);
  const shadowCasters = measureScene(system.scene, camera).shadowCasters;

  const keptOfKind = (kind: string): number[] =>
    culled.kept.filter((l) => l.kind === kind).map((l) => l.distance);
  const droppedOfKind = (kind: string): number[] =>
    culled.droppedByDistance.filter((l) => l.kind === kind).map((l) => l.distance);

  const pointsKept = keptOfKind('point');
  const pointsDropped = droppedOfKind('point');
  const spotsKept = keptOfKind('spot');
  const spotsDropped = droppedOfKind('spot');

  // The culling switches off the far lights: every light it dropped is
  // farther away than every light of its kind it kept.
  const farEnough = (kept: number[], dropped: number[]): boolean => {
    if (dropped.length === 0) return true;
    if (kept.length === 0) return false;
    return Math.min(...dropped) > Math.max(...kept);
  };

  check(
    `map "${spec.id}" seed ${runSeed}: the scene builds and its draw calls are inside the budget`,
    drawCalls <= FRAME_BUDGET.drawCalls,
    `${drawCalls} of ${FRAME_BUDGET.drawCalls}`,
  );
  check(
    `map "${spec.id}" seed ${runSeed}: the triangles are inside the budget`,
    triangles <= FRAME_BUDGET.triangles,
    `${num(triangles)} of ${num(FRAME_BUDGET.triangles)}`,
  );
  check(
    `map "${spec.id}" seed ${runSeed}: the shadow-casting lights are inside the budget`,
    shadowCasters <= FRAME_BUDGET.shadowCasters,
    `${shadowCasters} of ${FRAME_BUDGET.shadowCasters}`,
  );
  check(
    `map "${spec.id}" seed ${runSeed}: the shadow-map draws are inside the bound`,
    shadowDrawCalls <= SHADOW_DRAW_BOUND,
    `${shadowDrawCalls} of ${SHADOW_DRAW_BOUND}`,
  );
  for (const quality of QUALITY_ORDER) {
    const drawn = drawnByQuality[quality] ?? 0;
    check(
      `map "${spec.id}" seed ${runSeed}: the lights drawn at ${quality} are inside the budget`,
      drawn <= lightsAllowed(quality),
      `${drawn} of ${lightsAllowed(quality)}`,
    );
  }
  check(
    `map "${spec.id}" seed ${runSeed}: the culling switches off the point lights that are far away`,
    farEnough(pointsKept, pointsDropped),
    pointsDropped.length
      ? `${pointsDropped.length} dropped, the nearest at ${pointsDropped
          .reduce((a, b) => Math.min(a, b))
          .toFixed(1)} m`
      : 'nothing to drop',
  );
  check(
    `map "${spec.id}" seed ${runSeed}: the culling switches off the spot lights that are far away`,
    farEnough(spotsKept, spotsDropped),
    spotsDropped.length
      ? `${spotsDropped.length} dropped, the nearest at ${spotsDropped
          .reduce((a, b) => Math.min(a, b))
          .toFixed(1)} m`
      : 'nothing to drop',
  );
  // The nearest room practical is guaranteed its slot: three nearer
  // generic points must not crowd the lamp of the room the camera stands
  // in out of the low preset, and the count must not move to do it.
  {
    const synthetic: LevelLight[] = [];
    const syntheticLight = (name: string, dist: number): LevelLight => {
      const light = new THREE.PointLight(0xffffff, 1);
      light.name = name;
      light.position.set(dist, 0, 0);
      return { light, kind: 'point', position: new THREE.Vector3(dist, 0, 0) };
    };
    for (const dist of [1, 2, 3]) synthetic.push(syntheticLight('candle-ish', dist));
    for (const dist of [5, 6, 7, 8])
      synthetic.push(syntheticLight(`level:practical:r${dist}`, dist));
    const reserved = cullLevelLights(
      synthetic,
      new THREE.Vector3(0, 0, 0),
      ruleFor('low'),
    );
    const nearestPractical = synthetic[3];
    const farPractical = synthetic[6];
    check(
      `map "${spec.id}" seed ${runSeed}: the nearest practical keeps its slot at low`,
      nearestPractical.light.visible &&
        !farPractical.light.visible &&
        reserved.points === ruleFor('low').points &&
        reserved.drawn === ruleFor('low').points,
      `points ${reserved.points} of ${ruleFor('low').points}, nearest practical ${nearestPractical.light.visible ? 'lit' : 'dark'}`,
    );
  }
  if (culled.dropped > 0) anyDropped = true;

  reports.push({
    id: spec.id,
    seed: runSeed,
    rooms: level.rooms.length,
    objects,
    meshes,
    drawCalls,
    triangles,
    lights: lights.length,
    lightsDrawn: culled.drawn,
    shadowCasters,
    shadowDrawCalls,
    passes: system.passNames().length,
    dropped: culled.dropped,
    keptFarthest: pointsKept.length ? Math.max(...pointsKept) : 0,
    droppedNearest: pointsDropped.length
      ? Math.min(...pointsDropped)
      : Number.POSITIVE_INFINITY,
  });
}

check(
  'the culling switches the far lights off on the maps that have them',
  anyDropped,
  'at least one map has lights beyond the rule',
);

const WORST_MAP_TRI_BUDGET = 265_000;
const worstMap = reports.reduce((a, b) => (b.triangles > a.triangles ? b : a));
check(
  'the worst map layout stays inside the headroom triangle budget',
  worstMap.triangles <= WORST_MAP_TRI_BUDGET,
  `map "${worstMap.id}" seed ${worstMap.seed}: ${num(worstMap.triangles)} of ${num(WORST_MAP_TRI_BUDGET)}`,
);

/* --------------------------------------------------------- the candle pool */

/**
 * The candle light pool is inside the budget, not beside it.
 *
 * src/game/props/candle.ts borrows each candle's light from a shared pool
 * that stays in the scene permanently once attached (intensity 0 when
 * unused, so the shader's point-light count never moves mid-game). Those
 * lights are invisible to collectLevelLights and to the cull, so without
 * this section they would sit in the shader unbudgeted and unmeasured:
 * this spawns real candles into a measured scene and holds the total —
 * culled level lights plus the pool — against the pool-aware budget at
 * every preset, then proves the stability the pool exists for: the scene
 * point-light count does not move across a second spawn, a release or a
 * snuff, and a released candle's light goes dark instead of leaving.
 */
{
  const candleSystem = new RenderSystem();
  candleSystem.setQuality('high');
  const candleLevel = generateLevel(MAP_SPECS[0], seed);
  candleSystem.scene.add(candleLevel.group);
  const candleLevelLights = collectLevelLights(candleLevel.group);
  const candleSpawn = candleLevel.spawnPoints[0] ?? { x: 0, y: 0, z: 0 };
  const candleCam = new THREE.Vector3(
    candleSpawn.x,
    candleSpawn.y + EYE,
    candleSpawn.z,
  );

  const pointsInScene = (): number => {
    let n = 0;
    candleSystem.scene.traverse((obj) => {
      if ((obj as THREE.PointLight).isPointLight === true) n++;
    });
    return n;
  };
  const poolLights = (): THREE.PointLight[] => {
    const found: THREE.PointLight[] = [];
    candleSystem.scene.traverse((obj) => {
      if (obj.name === 'prop:candleLight') found.push(obj as THREE.PointLight);
    });
    return found;
  };
  const litPoolLights = (): number =>
    poolLights().filter((light) => light.intensity > 0.01).length;

  check(
    'the candle pool size and the budget reserve agree',
    CANDLE_POOL_SIZE === CANDLE_POOL_POINTS,
    `${CANDLE_POOL_SIZE} pooled lights, ${CANDLE_POOL_POINTS} reserved`,
  );

  // Right-sized, not just agreed (round-9 perf audit): the pool is the
  // tell's proven concurrency ceiling — 14.3 s candle life over a
  // 3.92 s minimum refire (Onryo base 9.804 s, 3 of 4 seats dead) = 4.
  // A bigger pool pays per-fragment lights forever for candles that
  // cannot exist; a smaller one drops real flames to flame-only.
  check(
    'the candle pool is exactly the proven concurrency ceiling (4)',
    CANDLE_POOL_SIZE === 4,
    `pool ${CANDLE_POOL_SIZE}; ceiling = ceil(14.3 / 3.92) = 4`,
  );

  const basePoints = pointsInScene();
  check(
    'no candle pool lights sit in the scene before the first candle',
    poolLights().length === 0,
    `${basePoints} point lights in the scene`,
  );

  const makeCandle = PROP_FACTORIES['candle'];
  check('the candle prop factory exists', typeof makeCandle === 'function');
  if (typeof makeCandle === 'function') {
    const spawnCandle = (dx: number) => {
      const prop = makeCandle();
      prop.setPosition({ x: candleSpawn.x + dx, y: candleSpawn.y, z: candleSpawn.z });
      candleSystem.scene.add(prop.group);
      const candle = prop as typeof prop & { setLit?: (v: number) => void };
      candle.setLit?.(1);
      return candle;
    };

    const first = spawnCandle(0);
    check(
      'the first lit candle attaches the whole pool at once',
      poolLights().length === CANDLE_POOL_SIZE &&
        pointsInScene() === basePoints + CANDLE_POOL_SIZE,
      `${poolLights().length} pool lights, ${pointsInScene()} point lights in the scene`,
    );

    const second = spawnCandle(2);
    check(
      'a second lit candle adds no lights',
      pointsInScene() === basePoints + CANDLE_POOL_SIZE && litPoolLights() === 2,
      `${pointsInScene()} point lights, ${litPoolLights()} pool lights lit`,
    );

    for (const quality of QUALITY_ORDER) {
      cullLevelLights(candleLevelLights, candleCam, ruleFor(quality));
      candleSystem.camera.position.copy(candleCam);
      const drawn = measureScene(candleSystem.scene, candleSystem.camera).lightsDrawn;
      check(
        `with lit candles, the lights drawn at ${quality} are inside the pool-aware budget`,
        drawn <= lightsAllowed(quality),
        `${drawn} of ${lightsAllowed(quality)}`,
      );
    }

    // Past the pool, a candle burns flame-only: the count cannot grow.
    // (One past the proven ceiling of 4; the old test spawned 8 extras
    // against the old pool of 8.)
    const extras = Array.from({ length: CANDLE_POOL_SIZE + 1 }, (_, i) =>
      spawnCandle(4 + i),
    );
    check(
      'candles past the pool burn flame-only and add no lights',
      poolLights().length === CANDLE_POOL_SIZE &&
        litPoolLights() === CANDLE_POOL_SIZE &&
        pointsInScene() === basePoints + CANDLE_POOL_SIZE,
      `${litPoolLights()} lit of ${poolLights().length} pooled, ${pointsInScene()} point lights in the scene`,
    );
    for (const extra of extras) extra.dispose();

    first.dispose();
    check(
      'releasing a candle removes no lights and darkens its light',
      pointsInScene() === basePoints + CANDLE_POOL_SIZE &&
        poolLights().length === CANDLE_POOL_SIZE &&
        litPoolLights() === 1,
      `${pointsInScene()} point lights, ${litPoolLights()} pool lights lit`,
    );

    second.setLit?.(0);
    check(
      'dousing the last candle keeps the count and leaves every pool light dark',
      pointsInScene() === basePoints + CANDLE_POOL_SIZE && litPoolLights() === 0,
      `${pointsInScene()} point lights, ${litPoolLights()} pool lights lit`,
    );
    second.dispose();
  }
}

/* --------------------------------------------- the GPU tier mapping */

{
  // Round-9 perf audit: unknown/AMD renderer strings used to fall
  // through to high/ultra (e.g. an HD4000 i7 without
  // WEBGL_debug_renderer_info got ultra). The mapping is pinned here
  // against representative strings; ultra must stay unreachable from
  // detection alone (only the ?quality= override may pick it).
  const cases: Array<[string, number, string]> = [
    [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero, SwiftShader Driver)), SwiftShader driver)',
      8,
      'low',
    ],
    ['llvmpipe (LLVM 15.0.7, 256 bits)', 8, 'low'],
    ['Microsoft Basic Render Driver', 8, 'low'],
    ['ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0)', 4, 'low'],
    ['ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0)', 8, 'low'],
    ['Intel(R) HD Graphics P4000', 8, 'low'],
    ['Intel(R) UHD Graphics 620', 4, 'low'],
    ['Intel(R) UHD Graphics 620', 8, 'medium'],
    ['AMD Radeon(TM) Vega 8 Graphics', 4, 'low'],
    ['AMD Radeon(TM) Vega 8 Graphics', 8, 'medium'],
    ['AMD Radeon(TM) Graphics', 4, 'low'],
    ['Apple M2', 8, 'medium'],
    ['Apple M1 Pro', 4, 'low'],
    ['', 4, 'medium'],
    ['', 8, 'medium'],
    ['Some Unknown GPU', 4, 'medium'],
    ['Some Unknown GPU', 8, 'medium'],
  ];
  const bad: string[] = [];
  for (const [renderer, cores, want] of cases) {
    const got = qualityForRenderer(renderer, cores);
    if (got !== want)
      bad.push(`"${renderer.slice(0, 28)}" ${cores}c -> ${got} (want ${want})`);
  }
  check(
    'qualityForRenderer never guesses high/ultra for unknown or integrated GPUs',
    bad.length === 0,
    bad.join('; ') || `${cases.length} renderer strings mapped`,
  );
}

/* ------------------------------------------------ the post-processing chain */

const chainSystem = new RenderSystem();
for (const quality of QUALITY_ORDER) {
  chainSystem.setQuality(quality);
  const chain = chainSystem.passNames();
  const expected = EXPECTED_CHAIN[quality];
  check(
    `the post-processing chain at ${quality} is the one the budget expects`,
    chain.join(',') === expected.join(',') && chain.length <= FRAME_BUDGET.passes,
    `${chain.join(' -> ')} (${chain.length} of ${FRAME_BUDGET.passes} passes)`,
  );
}

/* ------------------------------------------------------------ the torch beam */

/**
 * The beam has to be in front of the camera and never around it.
 *
 * The cone used to start at the lens, which put the camera inside it: every
 * fragment of the frame was behind the cone's surface, so the whole picture
 * carried the beam's colour and the beam read as a veil over the game.
 *
 * The proof does not need a picture. The camera is the origin of the beam's
 * own space, so the camera is inside the beam exactly when the beam's
 * geometry reaches the origin, and the beam draws nothing at the lens
 * exactly when the alpha there is zero.
 */

const beamSystem = new RenderSystem();
const beamMesh = beamSystem.torchBeam;
const beamGeometry = beamMesh.geometry;
beamGeometry.computeBoundingBox();
const beamBox = beamGeometry.boundingBox;

check(
  'the beam does not contain the camera',
  beamBox !== null &&
    beamBox.max.z < 0 &&
    !beamBox.containsPoint(new THREE.Vector3(0, 0, 0)),
  beamBox
    ? 'the beam reaches from z=' +
        beamBox.min.z.toFixed(2) +
        ' to z=' +
        beamBox.max.z.toFixed(2) +
        ', the camera is at z=0'
    : 'the beam has no bounds',
);

const beamPositions = beamGeometry.getAttribute('position');
let nearestVertex = Infinity;
let behindTheLens = 0;
let baseRadius = 0;
// The tip of the cone is the nearest point of it and its mouth the farthest.
let nearZ = -Infinity;
let farZ = Infinity;
for (let i = 0; i < beamPositions.count; i += 1) {
  const x = beamPositions.getX(i);
  const y = beamPositions.getY(i);
  const z = beamPositions.getZ(i);
  if (z > -BEAM_NEAR + 1e-6) behindTheLens += 1;
  nearestVertex = Math.min(nearestVertex, Math.hypot(x, y, z));
  nearZ = Math.max(nearZ, z);
  farZ = Math.min(farZ, z);
  baseRadius = Math.max(baseRadius, Math.hypot(x, y));
}

check(
  'every part of the beam is in front of the lens',
  behindTheLens === 0,
  beamPositions.count +
    ' vertices, the nearest is ' +
    nearestVertex.toFixed(2) +
    ' m from the camera',
);

// The cone's own half angle, from its tip to its mouth.
const halfAngle = (Math.atan2(baseRadius, nearZ - farZ) * 180) / Math.PI;
check(
  'the visible cone is as wide as the torch that lights it',
  Math.abs(halfAngle - CONFIG.flashlight.angleDeg / 2) < 0.5,
  halfAngle.toFixed(1) +
    ' degrees either side, the torch is ' +
    CONFIG.flashlight.angleDeg +
    ' degrees wide',
);

// The angle the beam takes up in the frame, from the lens.
const seenAngle = (Math.atan2(baseRadius, -farZ) * 180) / Math.PI;
check(
  'the beam takes up a part of the frame and not all of it',
  seenAngle < 45,
  seenAngle.toFixed(1) + ' degrees either side of the middle of the frame',
);

check(
  'the alpha at the camera is zero',
  beamAlpha(1, 0, 0) === 0 && beamAlpha(0, 1, 0) === 0,
  'the beam draws nothing at the lens, whatever else it is doing',
);

const beamMaterial = beamMesh.material as THREE.ShaderMaterial;
check(
  'the beam shader draws the same alpha the arithmetic does',
  beamMaterial.fragmentShader.includes(BEAM_ALPHA_GLSL) &&
    beamMaterial.fragmentShader.includes('length(vView)') &&
    beamMaterial.uniforms.uNearFade.value === BEAM_NEAR_FADE &&
    beamMaterial.uniforms.uOpacity.value === BEAM_OPACITY,
  'the near fade is ' + BEAM_NEAR_FADE + ' m and the peak opacity is ' + BEAM_OPACITY,
);

check(
  'the beam starts in front of the lens',
  BEAM_NEAR > 0 && BEAM_NEAR_FADE >= BEAM_NEAR,
  'the cone starts ' +
    BEAM_NEAR +
    ' m ahead of the lens and the alpha is fully up at ' +
    BEAM_NEAR_FADE +
    ' m',
);

/* --------------------------------------------------------------- the night sky */

/**
 * The windows and the garden look onto a night sky: a moon disc on the
 * generator's moon ray and a seeded star dome. Both live on the renderer's
 * scene itself (not in the level group), so a level swap leaves them
 * standing; both draw with fog off and no depth writes so fog cannot erase
 * them and buildings still occlude them; neither adds a light or more than
 * one draw call.
 */
{
  const skySystem = new RenderSystem();
  const skyMoon = skySystem.scene.getObjectByName('sky:moon') as THREE.Mesh | undefined;
  const skyStars = skySystem.scene.getObjectByName('sky:stars') as
    THREE.Points | undefined;
  const moonMat = skyMoon?.material as THREE.MeshBasicMaterial | undefined;
  const starMat = skyStars?.material as THREE.PointsMaterial | undefined;
  const starPositions = skyStars?.geometry.getAttribute('position');
  let maxStarRadius = 0;
  let belowHorizon = 0;
  for (let i = 0; i < (starPositions?.count ?? 0); i++) {
    const x = starPositions!.getX(i);
    const y = starPositions!.getY(i);
    const z = starPositions!.getZ(i);
    maxStarRadius = Math.max(maxStarRadius, Math.hypot(x, y, z));
    if (y < 0) belowHorizon++;
  }
  const moonOk =
    skyMoon !== undefined &&
    moonMat !== undefined &&
    skyMoon.parent === skySystem.scene &&
    moonMat.fog === false &&
    moonMat.depthWrite === false &&
    moonMat.depthTest === true &&
    moonMat.toneMapped === false &&
    skyMoon.frustumCulled === false;
  const starsOk =
    skyStars !== undefined &&
    starMat !== undefined &&
    skyStars.parent === skySystem.scene &&
    starMat.fog === false &&
    starMat.depthWrite === false &&
    starMat.depthTest === true &&
    starMat.sizeAttenuation === false &&
    starMat.transparent === true &&
    starMat.opacity > 0 &&
    starMat.opacity < 1 &&
    skyStars.frustumCulled === false &&
    starPositions?.count === 300 &&
    Math.abs(maxStarRadius - 190) < 0.01 &&
    belowHorizon === 0;
  check(
    'the sky is one fog-free moon disc and a 300-point star dome on the scene, depth-safe',
    moonOk && starsOk,
    `moon ${moonOk ? 'ok' : 'bad'}, stars ${starPositions?.count ?? 0} at r=${maxStarRadius.toFixed(1)} (${belowHorizon} below horizon), ${starsOk ? 'ok' : 'bad'}`,
  );

  const secondSky = new RenderSystem();
  const secondStars = secondSky.scene.getObjectByName('sky:stars') as
    THREE.Points | undefined;
  const a = starPositions?.array ?? [];
  const b = secondStars?.geometry.getAttribute('position').array ?? [];
  check(
    'the star field is deterministic across renderer loads',
    a.length > 0 &&
      a.length === b.length &&
      Array.from(a).every((value, i) => value === b[i]),
    `${a.length / 3} stars, identical positions across two RenderSystems`,
  );

  // Placement against the real generator's moon: the disc sits 180 m from
  // the moon target along the light's own direction and faces back down it.
  const skyLevel = generateLevel(MAP_SPECS[0], seed);
  skySystem.scene.add(skyLevel.group);
  skySystem.setFog(0x05060a, 0.035);
  const levelMoon = skyLevel.group.getObjectByName('level:moon') as
    THREE.DirectionalLight | undefined;
  let expectedMoon: THREE.Vector3 | null = null;
  let facesLevel = false;
  if (levelMoon && skyMoon) {
    const origin = levelMoon.target.getWorldPosition(new THREE.Vector3());
    const direction = levelMoon
      .getWorldPosition(new THREE.Vector3())
      .sub(origin)
      .normalize();
    expectedMoon = origin.clone().addScaledVector(direction, 180);
    skyMoon.updateMatrixWorld(true);
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(skyMoon.matrixWorld);
    facesLevel = forward.dot(direction) < -0.999 && origin.equals(skyStars!.position);
  }
  check(
    'the moon disc hangs 180 m along the generator moon ray and faces the level',
    expectedMoon !== null &&
      skyMoon !== undefined &&
      skyMoon.position.distanceTo(expectedMoon) < 1e-4 &&
      facesLevel,
    skyMoon && expectedMoon
      ? `disc at ${skyMoon.position
          .toArray()
          .map((v) => v.toFixed(1))
          .join(', ')} m, target ${expectedMoon
          .toArray()
          .map((v) => v.toFixed(1))
          .join(', ')} m, face dot ${facesLevel ? 'aligned' : 'off'}`
      : 'no moon light or disc',
  );

  skySystem.scene.remove(skyLevel.group);
  check(
    'the sky stays on the scene after the level group leaves',
    skyMoon !== undefined &&
      skyStars !== undefined &&
      skyMoon.parent === skySystem.scene &&
      skyStars.parent === skySystem.scene &&
      skySystem.scene.getObjectByName('sky:moon') === skyMoon &&
      skySystem.scene.getObjectByName('sky:stars') === skyStars,
    'both sky objects remain scene children after the level group is removed',
  );

  if (skyMoon && skyStars) {
    const probe = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 220);
    probe.position.set(0, 2, 0);
    const withSky = measureScene(skySystem.scene, probe);
    skySystem.scene.remove(skyMoon, skyStars);
    const withoutSky = measureScene(skySystem.scene, probe);
    check(
      'the sky adds exactly two draw calls and no lights',
      withSky.drawCalls - withoutSky.drawCalls === 2 &&
        withSky.lightsDrawn === withoutSky.lightsDrawn,
      `${withSky.drawCalls - withoutSky.drawCalls} calls, ${withSky.lightsDrawn - withoutSky.lightsDrawn} lights, ${withSky.triangles - withoutSky.triangles} triangles added`,
    );
  }
}

/* ------------------------------------------------------- the ghost's figure */

/**
 * The silhouette has to read as a figure.
 *
 * The figure was five meshes: the robe, the cowl, the brow and the two
 * sleeves, each of them with its own cold rim around it and all of them
 * drawn over each other. What the player saw was therefore a set of
 * bright-edged pieces lying on top of one another rather than a person.
 *
 * Nothing here is a picture. What is measured is what a picture would show:
 * the figure is one surface and one draw call; it is the size and the shape of
 * a person, with a hem that flares, a waist that narrows and shoulders that
 * widen again; its eyes sit in the hollow where a face is; and the game's own
 * `update` makes it a solid body when it is near and a shape when it is far.
 */

/** What the figure's own vertices say about its size and its shape. */
interface FigureShape {
  minY: number;
  maxY: number;
  /** The widest the figure is at the hem, the waist and the shoulders. */
  hem: number;
  waist: number;
  shoulders: number;
}

/**
 * Measures the figure from the vertices it is drawn from.
 *
 * @param positions the body's position attribute
 * @returns the size of the figure and its width at three heights
 */
function measureFigure(positions: THREE.BufferAttribute): FigureShape {
  let minY = Infinity;
  let maxY = -Infinity;
  let hem = 0;
  let waist = 0;
  let shoulders = 0;
  for (let i = 0; i < positions.count; i += 1) {
    const radius = Math.hypot(positions.getX(i), positions.getZ(i));
    const y = positions.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    // The widest hem/shoulder radius, sleeves and all. The waist band
    // (y 0.9-1.1) is TORSO-ONLY since the round-10 sleeve rebuild: the
    // sleeves now pass that band outboard of the robe by design, so the
    // torso radius is the band's minimum (the robe is a surface of
    // revolution present at every height; sleeves only add wider
    // vertices). The old comment claimed capsules carry vertices only
    // in their caps so the band held the robe alone — stale.
    if (y >= 0 && y <= 0.2) hem = Math.max(hem, radius);
    if (y >= 0.9 && y <= 1.1) waist = waist === 0 ? radius : Math.min(waist, radius);
    if (y >= 1.3 && y <= 1.4) shoulders = Math.max(shoulders, radius);
  }
  return { minY, maxY, hem, waist, shoulders };
}

// The figure the game draws.
const avatar = new GhostAvatar();
const ghostMeshes: THREE.Mesh[] = [];
avatar.group.traverse((object) => {
  const mesh = object as THREE.Mesh;
  if (mesh.isMesh) ghostMeshes.push(mesh);
});
check(
  'the ghost is drawn as one body, one hollow and one pair of eyes',
  ghostMeshes.length === 3,
  ghostMeshes.length +
    ' meshes: ' +
    ghostMeshes.map((mesh) => mesh.material.type).join(', '),
);

// The body is one surface: the robe, the cowl, the brow and the sleeves were
// five meshes and are one now, so the rim belongs to the figure.
const body = ghostMeshes[0];
const bodyPositions = body?.geometry.getAttribute('position');
const bodyVertices = bodyPositions?.count ?? 0;
const bodyIsReal =
  bodyPositions !== undefined &&
  Array.from(bodyPositions.array).every((value) => Number.isFinite(value));
check(
  'the body is one surface and it is a real one',
  bodyVertices > 0 && bodyIsReal,
  bodyVertices + ' vertices in a single geometry',
);

// The body has to be dark, but not black: the torch's light has to land on
// something for the robe to be cloth.
const bodyMaterial = body?.material as THREE.MeshStandardMaterial | undefined;
const luminance = bodyMaterial
  ? 0.2126 * bodyMaterial.color.r +
    0.7152 * bodyMaterial.color.g +
    0.0722 * bodyMaterial.color.b
  : 0;
check(
  'the body is dark enough to be a ghost and light enough to be lit',
  luminance > 0.008 && luminance < 0.2,
  'the body reflects ' +
    luminance.toFixed(4) +
    ' of the light, a body in black reflects 0.0030',
);
// The figure has to be the size and the shape of a person. The numbers are
// read off the vertices the body is drawn from, so a profile edit that turns
// the figure into a column or a traffic cone fails here, not in a picture.
const shape = bodyPositions ? measureFigure(bodyPositions) : null;

check(
  'the figure is as tall as a person and its hem reaches below the floor',
  shape !== null && shape.maxY > 1.95 && shape.maxY < 2.01 && shape.minY <= -0.02,
  shape
    ? `the peak of the cowl is at ${shape.maxY.toFixed(3)} m and the hem at ` +
        `${shape.minY.toFixed(3)} m, ${(shape.maxY - shape.minY).toFixed(2)} m tall`
    : 'the body has no vertices',
);

check(
  'the hem is wide enough to read as a robe standing on the floor',
  shape !== null && shape.hem * 2 > 0.62,
  shape ? `${(shape.hem * 2).toFixed(2)} m across` : 'the body has no vertices',
);

// A figure that is as wide at the waist as at the hem is a column, and one
// that is wider at the waist than at the shoulders is a barrel.
check(
  'the waist is narrower than the hem and the shoulders',
  shape !== null &&
    shape.hem >= 0.3 &&
    shape.hem <= 0.36 &&
    shape.waist <= 0.26 &&
    shape.shoulders >= 0.26,
  shape
    ? `${(shape.hem * 2).toFixed(2)} m across the hem, ` +
        `${(shape.waist * 2).toFixed(2)} at the waist and ` +
        `${(shape.shoulders * 2).toFixed(2)} at the shoulders`
    : 'the body has no vertices',
);

// The eyes are the only bright thing on the figure, so they have to be where a
// face is: level with the hollow, set back inside it, one either side of the
// middle.
const eyes = ghostMeshes.find(
  (mesh) => (mesh.material as THREE.Material).type === 'MeshBasicMaterial',
);
const hollow = ghostMeshes.find((mesh) => mesh !== body && mesh !== eyes);
eyes?.geometry.computeBoundingBox();
const eyesBox = eyes?.geometry.boundingBox ?? null;
check(
  'the eyes sit in the hollow where a face is, one either side of the middle',
  eyesBox !== null &&
    eyesBox.min.y >= 1.52 &&
    eyesBox.max.y <= 1.6 &&
    eyesBox.max.z < -0.09 &&
    Math.abs(eyesBox.min.x + eyesBox.max.x) < 1e-6,
  eyesBox
    ? `y ${eyesBox.min.y.toFixed(3)}..${eyesBox.max.y.toFixed(3)}, ` +
        `z ${eyesBox.min.z.toFixed(3)}..${eyesBox.max.z.toFixed(3)}, ` +
        `x ${eyesBox.min.x.toFixed(3)}..${eyesBox.max.x.toFixed(3)}`
    : 'the eyes have no bounds',
);

check(
  'the figure is painted first, then the hollow, then the eyes',
  body !== undefined &&
    hollow !== undefined &&
    eyes !== undefined &&
    body.renderOrder < hollow.renderOrder &&
    hollow.renderOrder < eyes.renderOrder,
  `render order ${body?.renderOrder}, ${hollow?.renderOrder}, ${eyes?.renderOrder}`,
);

// The game's own `update` decides how solid the figure is. Close and hunting
// it is a body: nearly opaque, and it writes depth so its near side hides its
// far side. Far away it is a shape: see-through, and it blends with what is
// behind it instead of cutting a hole in it.
const HERE = { x: 0, y: 0, z: 0 };
// One long frame, so the fade has settled before it is read.
avatar.update(HERE, 'hunt', true, 1, { x: 0, y: 0, z: 1 });
check(
  'a ghost that is hunting and close to the player is a solid body',
  bodyMaterial !== undefined && bodyMaterial.opacity > 0.75 && bodyMaterial.depthWrite,
  bodyMaterial
    ? `opacity ${bodyMaterial.opacity.toFixed(2)}, depthWrite ${bodyMaterial.depthWrite}`
    : 'the body has no material',
);

avatar.update(HERE, 'roam', true, 1, { x: 0, y: 0, z: 40 });
check(
  'a ghost that is far away is a shape and not a body',
  bodyMaterial !== undefined && bodyMaterial.opacity < 0.75 && !bodyMaterial.depthWrite,
  bodyMaterial
    ? `opacity ${bodyMaterial.opacity.toFixed(2)}, depthWrite ${bodyMaterial.depthWrite}`
    : 'the body has no material',
);

check(
  'the hollow and the eyes never write depth, near or far',
  hollow !== undefined &&
    eyes !== undefined &&
    (hollow.material as THREE.Material).depthWrite === false &&
    (eyes.material as THREE.Material).depthWrite === false,
  `hollow ${(hollow?.material as THREE.Material | undefined)?.depthWrite}, ` +
    `eyes ${(eyes?.material as THREE.Material | undefined)?.depthWrite}`,
);

avatar.dispose();

/* ------------------------------------------------- the adaptive quality */

const system = new RenderSystem();
system.setQuality('high');
const governor = new AdaptiveQuality(system);

let clock = 0;
/**
 * A measurement of a frame that took the given milliseconds.
 *
 * @param frameMs the frame time the frame took
 * @returns the measurement
 */
function reading(frameMs: number): PerfReading {
  // The clock moves past the governor's cooldown every time, so a change
  // is never blocked by the last one.
  clock += 2000;
  return {
    fps: 1000 / frameMs,
    frameMs,
    jsMs: 1.2,
    render: null,
    quality: system.getQuality(),
    renderScale: system.getRenderScale(),
    at: clock,
  };
}

/**
 * Feeds a measurement to the governor and does what it asks for.
 *
 * @param frameMs the frame time the frame took
 * @returns what the governor asked for
 */
function step(frameMs: number): QualityAction | null {
  const action = governor.update(reading(frameMs));
  if (!action) return null;
  if (action.kind === 'scale') system.setRenderScale(action.value);
  else system.setEffectiveQuality(action.level);
  return action;
}

const startScale = system.getRenderScale();
const first = step(FRAME_BUDGET.frameMs * 2.4);
check(
  'the adaptive quality gives the resolution up first',
  first?.kind === 'scale' && system.getRenderScale() < startScale,
  `scale ${startScale} -> ${system.getRenderScale()}`,
);

let qualityAction: QualityAction | null = null;
for (let i = 0; i < 12; i++) {
  const action = step(FRAME_BUDGET.frameMs * 2.4);
  if (action?.kind === 'quality') {
    qualityAction = action;
    break;
  }
}
check(
  'the adaptive quality drops a level when the frame is over the budget',
  qualityAction?.kind === 'quality' && system.getQuality() === 'medium',
  `quality ${system.getQuality()}, scale ${system.getRenderScale()}`,
);

// Let the flip interval pass so the restore is not rate-limited.
clock += GOVERNOR_QUALITY_FLIP_INTERVAL_MS;
const restore = step(FRAME_BUDGET.frameMs * 0.4);
check(
  'the adaptive quality gives the level back when the frame is under the budget',
  restore?.kind === 'quality' && system.getQuality() === 'high',
  `quality ${system.getQuality()}`,
);

for (let i = 0; i < 12; i++) step(FRAME_BUDGET.frameMs * 0.4);
check(
  'the adaptive quality gives the resolution back when the frame is under the budget',
  system.getRenderScale() >= system.getMaxRenderScale() - 1e-6,
  `scale ${system.getRenderScale()} of ${system.getMaxRenderScale()}`,
);

/* ------------------------------------------- the governor flip interval */

// An oscillating trace around the thresholds: without the flip interval
// every evaluation flips the quality level (each flip rebuilds the composer
// and recompiles), so flips must stay at most one per interval window.
clock += GOVERNOR_QUALITY_FLIP_INTERVAL_MS;
// Ramp the resolution to its floor so slow readings propose quality drops.
for (let i = 0; i < 8 && system.getRenderScale() > MIN_RENDER_SCALE + 1e-6; i++) {
  step(FRAME_BUDGET.frameMs * 2.4);
}
const flipTimes: number[] = [];
for (let i = 0; i < 18; i++) {
  const before = system.getQuality();
  step(i % 2 === 0 ? FRAME_BUDGET.frameMs * 2.4 : FRAME_BUDGET.frameMs * 0.4);
  if (system.getQuality() !== before) flipTimes.push(clock);
}
let minFlipGap = Number.POSITIVE_INFINITY;
for (let i = 1; i < flipTimes.length; i++) {
  minFlipGap = Math.min(minFlipGap, flipTimes[i] - flipTimes[i - 1]);
}
check(
  'governor quality flips are rate-limited under an oscillating trace',
  flipTimes.length >= 2 &&
    flipTimes.length <= 8 &&
    minFlipGap >= GOVERNOR_QUALITY_FLIP_INTERVAL_MS,
  `${flipTimes.length} flips in 18 oscillating evaluations, min gap ` +
    `${minFlipGap} ms of ${GOVERNOR_QUALITY_FLIP_INTERVAL_MS} ms`,
);

// Force one governor flip (scale to the floor, interval elapsed, one slow
// reading), then choose manually inside the interval: setQuality bypasses.
for (let i = 0; i < 8 && system.getRenderScale() > MIN_RENDER_SCALE + 1e-6; i++) {
  step(FRAME_BUDGET.frameMs * 2.4);
}
clock += GOVERNOR_QUALITY_FLIP_INTERVAL_MS;
step(FRAME_BUDGET.frameMs * 2.4);
const lastFlip = clock;
const governorFlipped = system.getQuality() !== 'high';
system.setQuality('low');
const manualApplied = system.getQuality() === 'low';
system.setQuality('high');
check(
  'manual setQuality bypasses the governor flip interval',
  governorFlipped && manualApplied && system.getQuality() === 'high',
  `manual choice applied ${clock - lastFlip} ms after a governor flip`,
);

/* ------------------------------------------- the lazy composer steady state */

/**
 * The composer chunk loads lazily, so until it lands (or after a preload
 * timeout discards its rebuild) the renderer draws direct: render() fills
 * the scene counters itself, frameReport() reads them with an empty built
 * chain, and the governor still acts on frame times alone. These pins run
 * that state through a fake renderer seam — the real WebGLRenderer needs a
 * canvas this harness does not have. The fake render() adds the frame
 * totals and the shadow draws the init() wrapper would have counted, so
 * the subtraction under test is render()'s own arithmetic.
 */
interface FakeRendererInternals {
  renderer: unknown;
  composerModules: unknown;
  composer: unknown;
  shadowDraws: { calls: number; triangles: number };
  optionalPassesPromise: Promise<void> | null;
  buildComposer(): void;
}

/** What the fake renderer's info counters look like to the renderer. */
interface FakeInfo {
  autoReset: boolean;
  reset(): void;
  render: { calls: number; triangles: number; points: number };
  memory: { textures: number };
}

/**
 * A stand-in WebGLRenderer: info counters, an inert shadow map, and a
 * render() that runs the given body against those counters.
 *
 * @param renderBody what one draw adds to the counters
 * @returns the fake renderer, shaped like the parts the renderer touches
 */
function fakeRenderer(renderBody: (info: FakeInfo) => void): Record<string, unknown> {
  const info: FakeInfo = {
    autoReset: true,
    reset(): void {},
    render: { calls: 0, triangles: 0, points: 0 },
    memory: { textures: 0 },
  };
  return {
    info,
    shadowMap: { enabled: true, render(): void {} },
    setPixelRatio(): void {},
    setSize(): void {},
    render(): void {
      renderBody(info);
    },
    dispose(): void {},
    compileAsync: async (): Promise<void> => undefined,
    getPixelRatio: (): number => 1,
  };
}

/**
 * Stand-in composer modules: a composer that counts its own constructions.
 *
 * @param onBuild called once per EffectComposer construction
 * @returns the module shape buildComposer builds from
 */
function fakeComposerModules(onBuild: () => void): Record<string, unknown> {
  class FakeComposer {
    constructor() {
      onBuild();
    }
    setPixelRatio(): void {}
    setSize(): void {}
    addPass(): void {}
    dispose(): void {}
    render(): void {}
  }
  class FakeOutputPass {}
  return {
    EffectComposer: FakeComposer,
    OutputPass: FakeOutputPass,
    createCountingRenderPass: (): { sceneCalls: number; sceneTriangles: number } => ({
      sceneCalls: 0,
      sceneTriangles: 0,
    }),
  };
}

// Direct mode: 13 frame calls of which 3 are shadow draws (and 130
// triangles of which 30), so the scene line must read 10 calls / 100
// triangles against a frame total that still carries the shadows, and the
// pass count must truthfully read zero — no chain is running.
{
  const direct = new RenderSystem();
  const directInternals = direct as unknown as FakeRendererInternals;
  directInternals.renderer = fakeRenderer((info) => {
    info.render.calls += 13;
    info.render.triangles += 130;
    directInternals.shadowDraws.calls += 3;
    directInternals.shadowDraws.triangles += 30;
  });
  // No composer modules: buildComposer leaves the plain counter render()
  // fills itself, which is the direct-mode steady state.
  directInternals.buildComposer();
  direct.render();
  const directReport = direct.frameReport();
  check(
    'direct render excludes shadow draws from the scene count and reports no passes',
    directReport !== null &&
      directReport.drawCalls === 10 &&
      directReport.triangles === 100 &&
      directReport.frameCalls === 13 &&
      directReport.frameTriangles === 130 &&
      directReport.passes === 0,
    directReport
      ? `${directReport.drawCalls} scene calls of ${directReport.frameCalls} frame calls, ${directReport.passes} passes`
      : 'no report',
  );
}

// The governor reads frame times, not the pass chain, so it keeps acting
// while builtChain is empty.
{
  const directGovernorSystem = new RenderSystem();
  directGovernorSystem.setQuality('high');
  const directGovernor = new AdaptiveQuality(directGovernorSystem);
  const directAction = directGovernor.update({
    fps: 17,
    frameMs: FRAME_BUDGET.frameMs * 2.4,
    jsMs: 1.2,
    render: null,
    quality: directGovernorSystem.getQuality(),
    renderScale: directGovernorSystem.getRenderScale(),
    at: 100000,
  });
  if (directAction?.kind === 'scale')
    directGovernorSystem.setRenderScale(directAction.value);
  check(
    'the governor still steps the scale while no composer chain is built',
    directGovernorSystem.builtPassNames().length === 0 &&
      directAction?.kind === 'scale' &&
      directGovernorSystem.getRenderScale() < 1,
    `built chain ${directGovernorSystem.builtPassNames().length} passes, scale ${directGovernorSystem.getRenderScale()}`,
  );
}

// After a preload timeout discards the rebuild, the chunk that lands late
// is retained (composerModules set, promise cleared) with no chain built.
// The next match load — preloadScene, the only adoption point on that
// path — must adopt it exactly once.
{
  const adopted = new RenderSystem();
  adopted.setQuality('low');
  const adoptedInternals = adopted as unknown as FakeRendererInternals;
  let adoptedBuilds = 0;
  adoptedInternals.renderer = fakeRenderer(() => undefined);
  adoptedInternals.composerModules = fakeComposerModules(() => {
    adoptedBuilds++;
  });
  const chainBeforeAdopt = adopted.builtPassNames().length;
  await adopted.preloadScene();
  check(
    'a match load after a composer timeout adopts the chunk that landed late',
    chainBeforeAdopt === 0 &&
      adopted.builtPassNames().join(',') === 'render,grade,output' &&
      adoptedBuilds === 1,
    `chain ${adopted.builtPassNames().join(' -> ') || 'none'}, composer built ${adoptedBuilds} time(s)`,
  );
  await adopted.preloadScene();
  check(
    'a further match load does not rebuild an already built chain',
    adoptedBuilds === 1 && adopted.builtPassNames().join(',') === 'render,grade,output',
    `composer built ${adoptedBuilds} time(s)`,
  );
}

// Disposing while the SSAO/Bloom chunk is still in flight must leave the
// late completion with nothing to rebuild: the chain and the composer
// count stay exactly as they were at dispose.
{
  const disposedSystem = new RenderSystem();
  disposedSystem.setQuality('high');
  const disposedInternals = disposedSystem as unknown as FakeRendererInternals;
  let disposedBuilds = 0;
  disposedInternals.renderer = fakeRenderer(() => undefined);
  disposedInternals.composerModules = fakeComposerModules(() => {
    disposedBuilds++;
  });
  // Builds the base chain now and kicks the optional-pass load. Through
  // the seam rather than setQuality: applyQuality reads
  // window.devicePixelRatio, which this harness does not have.
  disposedInternals.buildComposer();
  const chainAtDispose = disposedSystem.builtPassNames().join(',');
  const buildsAtDispose = disposedBuilds;
  const pendingOptional = disposedInternals.optionalPassesPromise;
  disposedSystem.dispose();
  if (pendingOptional !== null) {
    await Promise.race([
      pendingOptional,
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  await new Promise((resolve) => setTimeout(resolve, 25));
  check(
    'disposing during the optional-pass load leaves no late rebuild behind',
    buildsAtDispose === 1 &&
      disposedBuilds === buildsAtDispose &&
      disposedSystem.builtPassNames().join(',') === chainAtDispose,
    `chain ${chainAtDispose} at dispose, composer built ${disposedBuilds} time(s) after`,
  );
}

/* ------------------------------------- render scale in direct rendering */

/**
 * Direct mode has no composer to scale its render targets, so the render
 * scale rides on the renderer's pixel ratio: at scale 0.5 the backing
 * store halves while the logical size — and the CSS size, which
 * setSize(..., false) never touches — stays put. With a composer the
 * ratio goes back to the profile cap untouched and the composer takes
 * the scaled dims, exactly as it always has. One system walks the whole
 * lifecycle: direct at 1, direct at 0.5, composer at 0.5, back to 1. In
 * this harness there is no window, so the base ratio is the fallback 1
 * and the sizes are the renderer's fallback canvas.
 */
{
  interface RecordedSize {
    width: number;
    height: number;
    updateStyle: boolean;
  }
  const scaleSystem = new RenderSystem();
  scaleSystem.setQuality('high');
  const scaleInternals = scaleSystem as unknown as FakeRendererInternals;
  let pixelRatio = -1;
  const rendererSizes: RecordedSize[] = [];
  const composerSizes: { width: number; height: number }[] = [];
  scaleInternals.renderer = {
    setPixelRatio(value: number): void {
      pixelRatio = value;
    },
    getPixelRatio(): number {
      return pixelRatio;
    },
    setSize(width: number, height: number, updateStyle: boolean): void {
      rendererSizes.push({ width, height, updateStyle });
    },
  };
  // Direct steady state: no composer modules, plain scene counter.
  scaleInternals.buildComposer();
  scaleSystem.resize();
  const lastRendererSize = (): RecordedSize => rendererSizes[rendererSizes.length - 1];
  check(
    'direct mode at scale 1 keeps the base pixel ratio and the full logical size',
    pixelRatio === 1 &&
      lastRendererSize().width === 1280 &&
      lastRendererSize().height === 720 &&
      lastRendererSize().updateStyle === false,
    `pixel ratio ${pixelRatio}, logical ${lastRendererSize().width}x${lastRendererSize().height}`,
  );

  scaleSystem.setRenderScale(0.5);
  check(
    'direct mode at scale 0.5 halves the backing store through the pixel ratio only',
    pixelRatio === 0.5 &&
      lastRendererSize().width === 1280 &&
      lastRendererSize().height === 720 &&
      lastRendererSize().updateStyle === false,
    `pixel ratio ${pixelRatio}, logical ${lastRendererSize().width}x${lastRendererSize().height} (backing ${lastRendererSize().width * pixelRatio}x${lastRendererSize().height * pixelRatio})`,
  );

  class RecordingComposer {
    setPixelRatio(): void {}
    setSize(width: number, height: number): void {
      composerSizes.push({ width, height });
    }
    addPass(): void {}
    dispose(): void {}
    render(): void {}
  }
  class RecordingOutputPass {}
  scaleInternals.composerModules = {
    EffectComposer: RecordingComposer,
    OutputPass: RecordingOutputPass,
    createCountingRenderPass: (): { sceneCalls: number; sceneTriangles: number } => ({
      sceneCalls: 0,
      sceneTriangles: 0,
    }),
  };
  scaleInternals.buildComposer();
  scaleSystem.resize();
  const lastComposerSize = composerSizes[composerSizes.length - 1];
  check(
    'with a composer the renderer ratio is untouched and the composer takes the scaled dims',
    pixelRatio === 1 &&
      lastRendererSize().width === 1280 &&
      lastComposerSize !== undefined &&
      lastComposerSize.width === 640 &&
      lastComposerSize.height === 360,
    `pixel ratio ${pixelRatio}, composer ${lastComposerSize?.width}x${lastComposerSize?.height} at scale 0.5`,
  );

  scaleSystem.setRenderScale(1);
  const restoredComposerSize = composerSizes[composerSizes.length - 1];
  check(
    'scaling back to 1 restores the full size on both paths',
    pixelRatio === 1 &&
      restoredComposerSize !== undefined &&
      restoredComposerSize.width === 1280 &&
      restoredComposerSize.height === 720 &&
      lastRendererSize().width === 1280,
    `pixel ratio ${pixelRatio}, composer ${restoredComposerSize?.width}x${restoredComposerSize?.height}`,
  );

  check(
    'no sizing call in any mode touches the canvas CSS size',
    rendererSizes.every((size) => size.updateStyle === false),
    `${rendererSizes.length} renderer.setSize calls, all with updateStyle=false`,
  );
}

/* -------------------------------------- adoption sizes itself immediately */

/**
 * buildComposer sizes what it built, because the late-adoption sites
 * reach it with no paired resize(): a composer adopted out of scaled
 * direct mode would otherwise keep the constructor's target sizing —
 * renderer ratio at construction times logical size — until some later
 * resize. The recording composer captures the ratio its constructor saw
 * (as three's EffectComposer does) and every setSize it receives.
 */
{
  // Late adoption: direct at scale 0.5, chunk lands, next match load
  // adopts it through preloadScene — and the composer must already be
  // sized correctly when that returns, with no resize from the test.
  const adoptSystem = new RenderSystem();
  adoptSystem.setQuality('high');
  const adoptInternals = adoptSystem as unknown as FakeRendererInternals;
  let adoptRatio = -1;
  const adoptCtorRatios: number[] = [];
  const adoptComposerSizes: { width: number; height: number }[] = [];
  const adoptRenderer = {
    setPixelRatio(value: number): void {
      adoptRatio = value;
    },
    getPixelRatio(): number {
      return adoptRatio;
    },
    setSize(): void {},
    compileAsync: async (): Promise<void> => undefined,
  };
  adoptInternals.renderer = adoptRenderer;
  adoptInternals.buildComposer();
  adoptSystem.setRenderScale(0.5);
  class AdoptComposer {
    constructor() {
      adoptCtorRatios.push(adoptRenderer.getPixelRatio());
    }
    setPixelRatio(): void {}
    setSize(width: number, height: number): void {
      adoptComposerSizes.push({ width, height });
    }
    addPass(): void {}
    dispose(): void {}
    render(): void {}
  }
  class AdoptOutputPass {}
  adoptInternals.composerModules = {
    EffectComposer: AdoptComposer,
    OutputPass: AdoptOutputPass,
    createCountingRenderPass: (): { sceneCalls: number; sceneTriangles: number } => ({
      sceneCalls: 0,
      sceneTriangles: 0,
    }),
  };
  await adoptSystem.preloadScene();
  const adoptLast = adoptComposerSizes[adoptComposerSizes.length - 1];
  check(
    'late adoption sizes the composer immediately, out of scaled direct mode',
    adoptCtorRatios.join(',') === '0.5' &&
      adoptLast !== undefined &&
      adoptLast.width === 640 &&
      adoptLast.height === 360 &&
      adoptRatio === 1 &&
      adoptSystem.builtPassNames().join(',') === 'render,grade,output',
    `constructor saw ratio ${adoptCtorRatios.join(',')}, composer ${adoptLast?.width}x${adoptLast?.height} with no resize since adoption, renderer ratio ${adoptRatio}`,
  );

  // The paired path (applyQuality: buildComposer then resize) through
  // the seam — the real applyQuality reads window.devicePixelRatio,
  // which this harness does not have — ends at the same single-scaled
  // dims: the build's own resize and the caller's repeat it identically.
  const pairedSystem = new RenderSystem();
  pairedSystem.setQuality('high');
  const pairedInternals = pairedSystem as unknown as FakeRendererInternals;
  let pairedRatio = -1;
  const pairedComposerSizes: { width: number; height: number }[] = [];
  pairedInternals.renderer = {
    setPixelRatio(value: number): void {
      pairedRatio = value;
    },
    getPixelRatio(): number {
      return pairedRatio;
    },
    setSize(): void {},
  };
  pairedInternals.buildComposer();
  pairedSystem.setRenderScale(0.5);
  class PairedComposer {
    setPixelRatio(): void {}
    setSize(width: number, height: number): void {
      pairedComposerSizes.push({ width, height });
    }
    addPass(): void {}
    dispose(): void {}
    render(): void {}
  }
  class PairedOutputPass {}
  pairedInternals.composerModules = {
    EffectComposer: PairedComposer,
    OutputPass: PairedOutputPass,
    createCountingRenderPass: (): { sceneCalls: number; sceneTriangles: number } => ({
      sceneCalls: 0,
      sceneTriangles: 0,
    }),
  };
  pairedInternals.buildComposer();
  pairedSystem.resize();
  const pairedLast = pairedComposerSizes[pairedComposerSizes.length - 1];
  check(
    'a build followed by a resize ends at the same dims, not double-scaled',
    pairedLast !== undefined &&
      pairedLast.width === 640 &&
      pairedLast.height === 360 &&
      pairedRatio === 1,
    `composer ${pairedLast?.width}x${pairedLast?.height} after ${pairedComposerSizes.length} setSize calls at scale 0.5, renderer ratio ${pairedRatio}`,
  );
}

/* ------------------------------------------------ governor stability hunt */

/**
 * Scripted reading sequences through the real governor and renderer, at
 * the harness's 2000 ms reading cadence: alternating slow/fast readings,
 * a sustained 1 fps wall then a fast ramp, a lone JS spike among cheap
 * frames, sustained JS pressure under cheap frames, and the dead band
 * between restoreAt and dropAt.
 */
{
  interface GovernorSample {
    frameMs: number;
    jsMs?: number;
  }
  interface GovernorHarness {
    system: RenderSystem;
    governor: AdaptiveQuality;
  }
  const makeGovernor = (): GovernorHarness => {
    const system = new RenderSystem();
    system.setQuality('high');
    return { system, governor: new AdaptiveQuality(system) };
  };
  const driveGovernor = (
    harness: GovernorHarness,
    samples: GovernorSample[],
    startAt: number,
  ): {
    scales: number[];
    qualities: number[];
    actions: QualityAction[];
    endAt: number;
  } => {
    let at = startAt;
    const scales: number[] = [];
    const qualities: number[] = [];
    const actions: QualityAction[] = [];
    for (const sample of samples) {
      at += 2000;
      const action = harness.governor.update(
        {
          fps: 1000 / sample.frameMs,
          frameMs: sample.frameMs,
          jsMs: sample.jsMs ?? 1.2,
          render: null,
          quality: harness.system.getQuality(),
          renderScale: harness.system.getRenderScale(),
          at,
        },
        sample.jsMs,
      );
      if (action) {
        actions.push(action);
        if (action.kind === 'scale') harness.system.setRenderScale(action.value);
        else harness.system.setEffectiveQuality(action.level);
      }
      scales.push(harness.system.getRenderScale());
      qualities.push(QUALITY_ORDER.indexOf(harness.system.getQuality()));
    }
    return { scales, qualities, actions, endAt: at };
  };
  const directionReversals = (values: number[]): number => {
    let reversals = 0;
    let previous = 0;
    for (let i = 1; i < values.length; i++) {
      const step = Math.sign(values[i] - values[i - 1]);
      if (step !== 0) {
        if (previous !== 0 && step !== previous) reversals++;
        previous = step;
      }
    }
    return reversals;
  };
  const SLOW = FRAME_BUDGET.frameMs * 2.4;
  const FAST = FRAME_BUDGET.frameMs * 0.4;

  // Alternating readings: the quality rung is flip-gated, so the scale
  // rung must not pump up-down-up every other reading either.
  const alternating = makeGovernor();
  const alternatingSamples: GovernorSample[] = Array.from({ length: 40 }, (_, i) => ({
    frameMs: i % 2 === 0 ? SLOW : FAST,
  }));
  const alternatingRun = driveGovernor(alternating, alternatingSamples, 0);
  // A reversal is a scale step against the previous step's direction.
  // Sustained alternating input eventually reverses even a gated rung,
  // so the property is the quality rung's own: reversals are separated
  // by at least the flip interval, however long the trace runs.
  const reversalAts: number[] = [];
  {
    let previous = 0;
    for (let i = 1; i < alternatingRun.scales.length; i++) {
      const stepDir = Math.sign(
        alternatingRun.scales[i] - alternatingRun.scales[i - 1],
      );
      if (stepDir !== 0) {
        if (previous !== 0 && stepDir !== previous) reversalAts.push((i + 1) * 2000);
        previous = stepDir;
      }
    }
  }
  let minReversalGap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < reversalAts.length; i++) {
    minReversalGap = Math.min(minReversalGap, reversalAts[i] - reversalAts[i - 1]);
  }
  check(
    'alternating slow/fast readings do not pump the render scale faster than the flip interval',
    reversalAts.length <= 4 && minReversalGap >= GOVERNOR_QUALITY_FLIP_INTERVAL_MS,
    `${reversalAts.length} scale reversals in 40 alternating readings, min gap ${
      reversalAts.length > 1 ? minReversalGap : 'n/a'
    } ms of ${GOVERNOR_QUALITY_FLIP_INTERVAL_MS} ms`,
  );

  // Recovery from wherever the alternating trace left it: sustained fast
  // readings must bring quality and scale all the way back.
  const alternatingRecovery = driveGovernor(
    alternating,
    Array.from({ length: 40 }, () => ({ frameMs: FAST })),
    alternatingRun.endAt,
  );
  const alternatingRecoveredAt = alternatingRecovery.scales.findIndex(
    (_, i) =>
      alternatingRecovery.qualities[i] === QUALITY_ORDER.indexOf('high') &&
      alternatingRecovery.scales[i] >= alternating.system.getMaxRenderScale() - 1e-6,
  );
  check(
    'after alternating readings, sustained fast readings fully recover',
    alternatingRecoveredAt >= 0 && alternatingRecoveredAt < 25,
    alternatingRecoveredAt >= 0
      ? `back at high and full scale after ${alternatingRecoveredAt + 1} fast readings`
      : 'never recovered in 40 fast readings',
  );

  // Sustained 1 fps: everything is given up and stays given up; then a
  // fast ramp must recover rung by rung within a bounded count.
  const wallRun = makeGovernor();
  const wall = driveGovernor(
    wallRun,
    Array.from({ length: 30 }, () => ({ frameMs: 1000 })),
    0,
  );
  const wallActionsBeforeEnd = wall.actions.length;
  check(
    'sustained 1 fps frames reach the floor and stop there',
    wallRun.system.getQuality() === 'low' &&
      Math.abs(wallRun.system.getRenderScale() - MIN_RENDER_SCALE) < 1e-6 &&
      wall.actions.every((action, i) => i < wallActionsBeforeEnd),
    `quality ${wallRun.system.getQuality()}, scale ${wallRun.system.getRenderScale()}, ${wallActionsBeforeEnd} actions in 30 readings`,
  );
  const ramp = driveGovernor(
    wallRun,
    Array.from({ length: 40 }, () => ({ frameMs: FAST })),
    wall.endAt,
  );
  const recoveredAt = ramp.scales.findIndex(
    (_, i) =>
      ramp.qualities[i] === QUALITY_ORDER.indexOf('high') &&
      ramp.scales[i] >= wallRun.system.getMaxRenderScale() - 1e-6,
  );
  check(
    'a fast ramp recovers from the floor within a bounded count',
    recoveredAt >= 0 && recoveredAt < 25,
    recoveredAt >= 0
      ? `back at high and full scale after ${recoveredAt + 1} fast readings`
      : 'never recovered in 40 fast readings',
  );

  // One JS spike among cheap frames: at most a brief scale step, never
  // a quality drop, and the scale comes back.
  const spikeRun = makeGovernor();
  const spike = driveGovernor(
    spikeRun,
    [
      { frameMs: FAST, jsMs: FRAME_BUDGET.jsFrameMs * 10 },
      ...Array.from({ length: 19 }, () => ({ frameMs: FAST })),
    ],
    0,
  );
  check(
    'a lone JS spike among cheap frames costs no quality level and no lasting scale',
    spikeRun.system.getQuality() === 'high' &&
      spike.qualities.every((q) => q === QUALITY_ORDER.indexOf('high')) &&
      Math.abs(spikeRun.system.getRenderScale() - spikeRun.system.getMaxRenderScale()) <
        1e-6,
    `${spike.actions.length} actions, quality ${spikeRun.system.getQuality()}, scale ${spikeRun.system.getRenderScale()}`,
  );

  // Sustained JS pressure under cheap frames is still pressure: the
  // governor steps down monotonically and never fights itself.
  const jsRun = makeGovernor();
  const jsPressure = driveGovernor(
    jsRun,
    Array.from({ length: 20 }, () => ({
      frameMs: FAST,
      jsMs: FRAME_BUDGET.jsFrameMs * 3.75,
    })),
    0,
  );
  check(
    'sustained JS pressure under cheap frames steps down without fighting itself',
    QUALITY_ORDER.indexOf(jsRun.system.getQuality()) < QUALITY_ORDER.indexOf('high') &&
      Math.abs(jsRun.system.getRenderScale() - MIN_RENDER_SCALE) < 1e-6 &&
      directionReversals(jsPressure.scales) === 0 &&
      directionReversals(jsPressure.qualities) === 0,
    `quality ${jsRun.system.getQuality()}, scale ${jsRun.system.getRenderScale()} after 20 readings`,
  );

  // Dead band: pressure between restoreAt and dropAt changes nothing.
  const deadRun = makeGovernor();
  const deadBand = driveGovernor(
    deadRun,
    Array.from({ length: 30 }, () => ({ frameMs: FRAME_BUDGET.frameMs * 1.15 })),
    0,
  );
  check(
    'readings inside the dead band change nothing',
    deadBand.actions.length === 0 &&
      deadRun.system.getQuality() === 'high' &&
      deadRun.system.getRenderScale() === 1,
    `${deadBand.actions.length} actions in 30 readings at 1.15x the frame budget`,
  );
}

/* ------------------------------------- governor at the meter, raw frames */

/**
 * The wave-65 sequences were reading-level; production feeds the governor
 * from FrameMeter, one update per rendered frame on a 90-frame averaged
 * reading (main.ts governQuality). These pins drive raw per-frame times
 * through the real meter into the real governor and record the rung
 * trajectories the player would actually get.
 */
{
  interface RawFrame {
    ms: number;
    jsMs: number;
  }
  interface MeterRun {
    scales: number[];
    qualities: number[];
    actions: number;
  }
  const meterReversals = (values: number[]): number => {
    let reversals = 0;
    let previous = 0;
    for (let i = 1; i < values.length; i++) {
      const step = Math.sign(values[i] - values[i - 1]);
      if (step !== 0) {
        if (previous !== 0 && step !== previous) reversals++;
        previous = step;
      }
    }
    return reversals;
  };
  /**
   * Runs raw frames through a fresh meter and governor on a fresh system.
   *
   * @param frames the raw frame times and JS costs, one per rendered frame
   * @returns the per-frame scale and quality trajectories and action count
   */
  const driveMeter = (frames: RawFrame[]): MeterRun => {
    const system = new RenderSystem();
    system.setQuality('high');
    const governor = new AdaptiveQuality(system);
    let frameStamp = 0;
    let clockNow = 0;
    const meter = new FrameMeter(system, () => clockNow);
    const scales: number[] = [];
    const qualities: number[] = [];
    let actions = 0;
    for (const frame of frames) {
      frameStamp += frame.ms;
      clockNow = frameStamp;
      meter.beginFrame(frameStamp);
      clockNow += frame.jsMs;
      const reading = meter.endFrame();
      const action = governor.update(reading, reading?.jsMs);
      if (action) {
        actions++;
        if (action.kind === 'scale') system.setRenderScale(action.value);
        else system.setEffectiveQuality(action.level);
      }
      scales.push(system.getRenderScale());
      qualities.push(QUALITY_ORDER.indexOf(system.getQuality()));
    }
    return { scales, qualities, actions };
  };
  const atCeiling = (run: MeterRun, i: number): boolean =>
    run.qualities[i] === QUALITY_ORDER.indexOf('high') && run.scales[i] >= 1 - 1e-6;
  const atFloor = (run: MeterRun, i: number): boolean =>
    run.qualities[i] === 0 && Math.abs(run.scales[i] - MIN_RENDER_SCALE) < 1e-6;

  // (a) Pure alternating raw frames: the settled 90-frame mean sits at
  // 20.5 ms, inside the dead band. The one early action is the partial
  // window at stream start (periods 33, 8, 33 average 24.7 ms before
  // the window fills) — a single step, never a flap.
  const alternatingRaw = driveMeter(
    Array.from({ length: 600 }, (_, i) => ({ ms: i % 2 === 0 ? 8 : 33, jsMs: 2 })),
  );
  check(
    'meter level: alternating 8/33ms raw frames never flap the scale',
    alternatingRaw.actions <= 2 &&
      meterReversals(alternatingRaw.scales) === 0 &&
      alternatingRaw.qualities.every((q) => q === QUALITY_ORDER.indexOf('high')),
    `${alternatingRaw.actions} actions (partial-window step at stream start), ${meterReversals(alternatingRaw.scales)} reversals in 600 frames`,
  );

  // (b) Sustained 1 fps raw frames: everything is given up; record how
  // many frames relief takes to reach the floor.
  const wallRaw = driveMeter(
    Array.from({ length: 150 }, () => ({ ms: 1000, jsMs: 20 })),
  );
  const floorAt = wallRaw.scales.findIndex((_, i) => atFloor(wallRaw, i));
  check(
    'meter level: sustained 1fps reaches the floor fast',
    floorAt >= 0 && floorAt < 40 && meterReversals(wallRaw.scales) === 0,
    floorAt >= 0
      ? `at low + minimum scale from frame ${floorAt + 1}, ${wallRaw.actions} actions in 150 frames`
      : 'never reached the floor in 150 frames',
  );

  // (c) The same wall, then a fast ramp: recovery is bounded by the flip
  // interval and the meter window draining, not by anything sticking.
  const rampFrames: RawFrame[] = [
    ...Array.from({ length: 150 }, () => ({ ms: 1000, jsMs: 20 })),
    ...Array.from({ length: 1300 }, () => ({ ms: 1000 / 60, jsMs: 3 })),
  ];
  const rampRaw = driveMeter(rampFrames);
  const recoveredAt = rampRaw.scales.findIndex(
    (_, i) => i >= 150 && atCeiling(rampRaw, i),
  );
  check(
    'meter level: recovery from the floor completes within bounded frames',
    recoveredAt >= 150 &&
      recoveredAt - 150 < 1300 &&
      meterReversals(rampRaw.scales) <= 1,
    recoveredAt >= 150
      ? `back at high + full scale ${recoveredAt - 150 + 1} fast frames after the ramp`
      : 'never recovered in 1300 fast frames',
  );

  // (d) Alternating frames whose mean sits in the restore zone, with a
  // 600 ms spike every 120 frames: each spike transit pushes the window
  // mean over the drop line, each exit brings it back under restore —
  // the shape that pumped the scale at reading level.
  const spikeFrames: RawFrame[] = Array.from({ length: 720 }, (_, i) =>
    i % 120 === 119 ? { ms: 600, jsMs: 10 } : { ms: i % 2 === 0 ? 8 : 25, jsMs: 2 },
  );
  const spikeRaw = driveMeter(spikeFrames);
  const spikeReversals = meterReversals(spikeRaw.scales);
  check(
    'meter level: spike transits through the averaged window do not pump the scale',
    spikeReversals <= 1,
    `${spikeReversals} scale reversals and ${spikeRaw.actions} actions in 720 frames with a 600ms spike every 120`,
  );
}

/* ------------------------------ preload waits overlap, budgets intact */

/**
 * preloadScene races the composer import (5s) and runs the shader
 * precompile (2s). The two need only the renderer and the built scene,
 * so both must be in flight together: the precompile starts before the
 * import resolves, each front keeps its own budget, an import timeout
 * still bumps the epoch that discards the late rebuild, and a dispose
 * mid-preload settles quietly. The chunk import itself is stubbed with
 * a deferred promise at the seam — its real adoption path is pinned in
 * the lazy-composer section above.
 */
{
  type PreloadInternals = FakeRendererInternals & {
    composerEpoch: number;
    loadComposerModules(epoch: number): Promise<boolean>;
  };
  interface Deferred<T> {
    promise: Promise<T>;
    resolve(value: T): void;
  }
  const deferred = <T>(): Deferred<T> => {
    let resolveFn: (value: T) => void = () => undefined;
    const promise = new Promise<T>((resolve) => {
      resolveFn = resolve;
    });
    return { promise, resolve: (value) => resolveFn(value) };
  };
  const silenceWarns = (): { warns: string[]; restore(): void } => {
    const original = console.warn;
    const warns: string[] = [];
    console.warn = (...args: unknown[]): void => {
      warns.push(args.map(String).join(' '));
    };
    return {
      warns,
      restore(): void {
        console.warn = original;
      },
    };
  };

  // Concurrency: with the import still pending, the precompile has
  // already started — synchronously, before preloadScene even yields.
  {
    const system = new RenderSystem();
    const internals = system as unknown as PreloadInternals;
    const compileGate = deferred<void>();
    const importGate = deferred<boolean>();
    let compileStarted = false;
    internals.renderer = {
      compileAsync: (): Promise<void> => {
        compileStarted = true;
        return compileGate.promise;
      },
      dispose(): void {},
    };
    internals.loadComposerModules = (): Promise<boolean> => importGate.promise;
    const preloadPromise = system.preloadScene();
    const startedBeforeImportResolved = compileStarted;
    importGate.resolve(true);
    compileGate.resolve(undefined);
    await preloadPromise;
    check(
      'preload starts the precompile before the composer import resolves',
      startedBeforeImportResolved,
      startedBeforeImportResolved
        ? 'compileAsync was already called while the import was still pending'
        : 'compileAsync started only after the import resolved (sequential)',
    );
  }

  // Both fronts pending forever: the whole preload resolves on the
  // import budget alone (~5s, not the sequential ~7s), and the timeout
  // still discards the late rebuild by bumping the epoch.
  {
    const system = new RenderSystem();
    const internals = system as unknown as PreloadInternals;
    const compileGate = deferred<void>();
    const importGate = deferred<boolean>();
    internals.renderer = {
      compileAsync: (): Promise<void> => compileGate.promise,
      dispose(): void {},
    };
    internals.loadComposerModules = (): Promise<boolean> => importGate.promise;
    const epochBefore = internals.composerEpoch;
    const silenced = silenceWarns();
    const startedAt = Date.now();
    await system.preloadScene();
    const elapsed = Date.now() - startedAt;
    silenced.restore();
    importGate.resolve(true);
    compileGate.resolve(undefined);
    check(
      'preload worst case is the import budget, not the sum of both budgets',
      elapsed >= 4500 &&
        elapsed < 6500 &&
        internals.composerEpoch === epochBefore + 1 &&
        system.builtPassNames().length === 0,
      `resolved after ${elapsed} ms with the epoch bumped ${epochBefore} -> ${internals.composerEpoch} (discards the late rebuild), chain still ${system.builtPassNames().length} passes`,
    );
  }

  // The compile front keeps its own budget: import instant, compile
  // never finishing — preload resolves on the compile budget (~2s).
  {
    const system = new RenderSystem();
    const internals = system as unknown as PreloadInternals;
    const compileGate = deferred<void>();
    internals.renderer = {
      compileAsync: (): Promise<void> => compileGate.promise,
      dispose(): void {},
    };
    internals.loadComposerModules = (): Promise<boolean> => Promise.resolve(true);
    const silenced = silenceWarns();
    const startedAt = Date.now();
    await system.preloadScene();
    const elapsed = Date.now() - startedAt;
    silenced.restore();
    compileGate.resolve(undefined);
    check(
      'the precompile budget still bounds its front',
      elapsed >= 1500 && elapsed < 3500,
      `resolved after ${elapsed} ms against a compile that never finished`,
    );
  }

  // Dispose mid-preload: both fronts settle through their races, nothing
  // warns, nothing builds, and the awaited load call still returns.
  {
    const system = new RenderSystem();
    const internals = system as unknown as PreloadInternals;
    const compileGate = deferred<void>();
    const importGate = deferred<boolean>();
    internals.renderer = {
      compileAsync: (): Promise<void> => compileGate.promise,
      dispose(): void {},
    };
    internals.loadComposerModules = (): Promise<boolean> => importGate.promise;
    const silenced = silenceWarns();
    const preloadPromise = system.preloadScene();
    system.dispose();
    importGate.resolve(true);
    compileGate.resolve(undefined);
    const settled = await Promise.race([
      preloadPromise.then(() => 'resolved' as const),
      new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 3000)),
    ]);
    silenced.restore();
    check(
      'disposing mid-preload settles quietly with no rebuild',
      settled === 'resolved' &&
        silenced.warns.length === 0 &&
        system.builtPassNames().length === 0,
      `preload ${settled}, ${silenced.warns.length} warnings after dispose`,
    );
  }
}

/* --------------------- enterMatch: physics load overlaps the build */

/**
 * enterMatch starts ensurePhysics() without awaiting it, so the Rapier
 * import and world creation run alongside buildLevel's independent
 * fronts (the level-data import and generation, which consume no
 * physics). buildLevel awaits the promise after generation and before
 * clearing the old geometry, touching the scene, or registering
 * colliders — the first point physics is actually needed — so a failed
 * load still aborts with the scene untouched, and the enter-match head keeps
 * its old false-plus-toast outcome. main.ts is not node-driveable (DOM side
 * effects at module scope), so this pins the await structure in the
 * enter-match-head seam by source proximity; the browser path itself is
 * CI-proven.
 */
{
  const headSrc = readFileSync(repoPath('src', 'game', 'enter-match-head.ts'), 'utf8');
  const buildSrc = readFileSync(repoPath('src', 'game', 'level-build.ts'), 'utf8');
  const enterStart = headSrc.indexOf('export async function beginEnterMatchHead');
  const enterEnd = headSrc.indexOf('export function spawnEnterMatchPlayer', enterStart);
  const enterSlice = headSrc.slice(enterStart, enterEnd);
  const buildStart = buildSrc.indexOf('export async function buildLevel(');
  const buildSlice = buildSrc.slice(buildStart, buildStart + 6000);
  const at = (text: string, marker: string): number => text.indexOf(marker);
  const physicsStart = at(enterSlice, 'const physicsReady = view.ensurePhysics()');
  const buildCall = at(
    enterSlice,
    'await buildLevel(levelBuildView, mapId, seed, physicsReady)',
  );
  const physicsCheck = at(enterSlice, '!(await physicsReady)');
  check(
    'enterMatch starts the physics load overlapped with the build, checks it after',
    enterStart >= 0 &&
      enterEnd > enterStart &&
      physicsStart >= 0 &&
      physicsStart < buildCall &&
      buildCall < physicsCheck &&
      !enterSlice.includes('await view.ensurePhysics()'),
    'ensurePhysics() is created before buildLevel runs and awaited only after it returns',
  );
  const dataImport = at(buildSlice, "await import('./data/index.js')");
  const generation = at(buildSlice, 'levelGen.generateLevel(resolved, seed)');
  const physicsAwait = at(buildSlice, 'await physicsReady');
  const clearLevel = at(buildSlice, 'clearLevel()');
  const sceneAdd = at(buildSlice, 'scene.add(level.group)');
  const colliders = at(buildSlice, 'addStaticBox');
  check(
    'buildLevel awaits physics after generation, before any physics or scene mutation',
    dataImport >= 0 &&
      dataImport < generation &&
      generation < physicsAwait &&
      physicsAwait < clearLevel &&
      clearLevel < colliders &&
      physicsAwait < sceneAdd,
    'data import and generation run physics-free; the await guards clearLevel, the scene add, and collider registration',
  );
}

/* -------------------- quality-change preloads: debounce, exact counts */

/**
 * A live-play quality change schedules a debounced preloadScene whose
 * compileAsync (in three 0.187) walks the scene synchronously issuing
 * any new programs, then polls. These pins count compileAsync starts at
 * the fake seam: a burst of flips inside the debounce window coalesces
 * into one precompile, a same-profile re-issue schedules none, and a
 * spaced second flip starts its own precompile no sooner than the
 * debounce — the first compile's poll still pending is the superseded
 * case, bounded by the debounce and by three's program cache (already
 * issued programs are not re-issued). The hitch magnitude itself needs
 * a real GL context and is CI-proven only.
 */
{
  interface CompileGate {
    startedAt: number;
    resolve(): void;
  }
  type PreloadInternalsAlias = FakeRendererInternals;
  const windowStub = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720 };
  (globalThis as unknown as { window?: unknown }).window = windowStub;
  const makePreloadSystem = (): {
    system: RenderSystem;
    compiles: CompileGate[];
  } => {
    const system = new RenderSystem();
    const internals = system as unknown as PreloadInternalsAlias;
    const compiles: CompileGate[] = [];
    class FakeComposer {
      setPixelRatio(): void {}
      setSize(): void {}
      addPass(): void {}
      dispose(): void {}
      render(): void {}
    }
    class FakeOutputPass {}
    internals.renderer = {
      setPixelRatio(): void {},
      setSize(): void {},
      dispose(): void {},
      shadowMap: { enabled: true },
      compileAsync: (): Promise<void> => {
        let resolveFn: () => void = () => undefined;
        const promise = new Promise<void>((resolve) => {
          resolveFn = resolve;
        });
        compiles.push({ startedAt: Date.now(), resolve: () => resolveFn() });
        return promise;
      },
    };
    internals.composerModules = {
      EffectComposer: FakeComposer,
      OutputPass: FakeOutputPass,
      createCountingRenderPass: (): { sceneCalls: number; sceneTriangles: number } => ({
        sceneCalls: 0,
        sceneTriangles: 0,
      }),
    };
    return { system, compiles };
  };
  const settle = async (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

  // A burst of profile-changing flips inside one debounce window starts
  // exactly one precompile, after the quiet gap, for the final profile.
  {
    const { system, compiles } = makePreloadSystem();
    system.setQuality('high');
    system.setQuality('low');
    system.setQuality('ultra');
    system.setQuality('medium');
    const startedDuringBurst = compiles.length;
    await settle(300);
    const startedAfterBurst = compiles.length;
    compiles.forEach((gate) => gate.resolve());
    // Re-issuing the profile already running schedules nothing.
    system.setQuality('medium');
    await settle(300);
    check(
      'a burst of quality flips coalesces into one debounced precompile',
      startedDuringBurst === 0 &&
        startedAfterBurst === 1 &&
        compiles.length === 1 &&
        system.getQuality() === 'medium',
      `${startedAfterBurst} precompile(s) after a 4-flip burst, ${compiles.length} after a same-profile re-issue`,
    );
  }

  // A second, spaced flip starts its own precompile while the superseded
  // compile is still polling — but never sooner than the debounce, so
  // preload starts cannot pile up faster than one per quiet window.
  {
    const { system, compiles } = makePreloadSystem();
    system.setQuality('high');
    await settle(300);
    const firstStartedAt = compiles[0]?.startedAt ?? -1;
    system.setQuality('low');
    const startedImmediately = compiles.length;
    await settle(300);
    const secondStartedAt = compiles[1]?.startedAt ?? -1;
    compiles.forEach((gate) => gate.resolve());
    check(
      'a spaced flip starts its precompile no sooner than the debounce',
      firstStartedAt > 0 &&
        startedImmediately === 1 &&
        compiles.length === 2 &&
        secondStartedAt - firstStartedAt >= 140,
      `second precompile started ${secondStartedAt - firstStartedAt} ms after the first (debounce 150 ms), first still pending`,
    );
  }
  delete (globalThis as unknown as { window?: unknown }).window;
}

/* --------------------- info counters: reset semantics, both modes */

/**
 * three 0.187 resets info at the START of WebGLRenderer.render() when
 * autoReset is on (three.module.js:17567, before the shadow-map render
 * at 17573), defaults autoReset to true (4188), and no postprocessing
 * pass touches info at all — so with RenderSystem's autoReset=false +
 * explicit reset at the frame top, counters accumulate across the
 * whole frame and the counting pass's snapshot (taken inside the first
 * pass) cannot be disturbed by later passes drawing the scene again.
 * The fake renderer here mirrors those semantics line for line: reset
 * at render start iff autoReset, shadows counted before scene draws.
 */
{
  interface FaithfulInfo {
    autoReset: boolean;
    render: { calls: number; triangles: number; points: number; lines: number };
    reset(): void;
  }
  interface FaithfulInternals extends FakeRendererInternals {
    ssaoModule: unknown;
  }
  const makeFaithfulRenderer = (): {
    renderer: Record<string, unknown>;
    info: FaithfulInfo;
    autoResetAtDraw: { value: boolean | null };
  } => {
    const info: FaithfulInfo = {
      autoReset: true,
      render: { calls: 0, triangles: 0, points: 0, lines: 0 },
      reset(): void {
        info.render.calls = 0;
        info.render.triangles = 0;
        info.render.points = 0;
        info.render.lines = 0;
      },
    };
    const autoResetAtDraw: { value: boolean | null } = { value: null };
    const renderer: Record<string, unknown> = {
      info,
      shadowMap: { enabled: true, render(): void {} },
      setPixelRatio(): void {},
      setSize(): void {},
      dispose(): void {},
      compileAsync: async (): Promise<void> => undefined,
      // Mirrors WebGLRenderer.render: reset first iff autoReset (17567),
      // then the draw body runs (shadows at 17573, then scene draws).
      render(body?: () => void): void {
        if (info.autoReset) info.reset();
        autoResetAtDraw.value = info.autoReset;
        body?.();
      },
    };
    return { renderer, info, autoResetAtDraw };
  };
  // One pass's draws in three's order: shadow submissions counted apart
  // (the init() wrapper's delta arithmetic), then the scene's own draws.
  const addPassDraws = (
    internals: FaithfulInternals,
    info: FaithfulInfo,
    sceneCalls: number,
    sceneTriangles: number,
    shadowCalls: number,
    shadowTriangles: number,
  ): void => {
    const callsBefore = info.render.calls;
    const trianglesBefore = info.render.triangles;
    info.render.calls += shadowCalls;
    info.render.triangles += shadowTriangles;
    internals.shadowDraws.calls += info.render.calls - callsBefore;
    internals.shadowDraws.triangles += info.render.triangles - trianglesBefore;
    info.render.calls += sceneCalls;
    info.render.triangles += sceneTriangles;
  };

  // Direct mode: our post-render read sees the full frame — three has
  // no end-of-render reset, and autoReset is already off by draw time.
  {
    const system = new RenderSystem();
    const internals = system as unknown as FaithfulInternals;
    const fake = makeFaithfulRenderer();
    internals.renderer = fake.renderer;
    internals.buildComposer();
    const info = fake.info;
    fake.renderer.render = (): void => {
      if (info.autoReset) info.reset();
      fake.autoResetAtDraw.value = info.autoReset;
      addPassDraws(internals, info, 10, 100, 3, 30);
    };
    system.render();
    const report = system.frameReport();
    check(
      'direct mode counts survive the read (no reset after the draw)',
      fake.autoResetAtDraw.value === false &&
        report !== null &&
        report.drawCalls === 10 &&
        report.triangles === 100 &&
        report.frameCalls === 13 &&
        report.frameTriangles === 130 &&
        report.passes === 0,
      `autoReset at draw ${fake.autoResetAtDraw.value}, scene ${report?.drawCalls} of ${report?.frameCalls} frame calls`,
    );
  }

  // Composer mode: the counting pass snapshots inside the first pass;
  // the SSAO-style second scene draw and quad passes afterwards move
  // only the frame totals, never the snapshot.
  {
    const system = new RenderSystem();
    system.setQuality('high');
    const internals = system as unknown as FaithfulInternals;
    const fake = makeFaithfulRenderer();
    internals.renderer = fake.renderer;
    const renderFake = fake.renderer.render as (body?: () => void) => void;
    interface TaggedPass {
      __tag?: string;
      render(renderer: Record<string, unknown>): void;
    }
    class FakeSsaoPass {
      __tag = 'ssao';
      constructor() {}
      render(): void {
        renderFake(() => addPassDraws(internals, fake.info, 10, 100, 3, 30));
      }
    }
    internals.ssaoModule = FakeSsaoPass;
    class FakeComposer {
      private readonly passes: TaggedPass[] = [];
      addPass(pass: TaggedPass): void {
        this.passes.push(pass);
      }
      setPixelRatio(): void {}
      setSize(): void {}
      dispose(): void {}
      render(): void {
        for (const pass of this.passes) {
          if (pass.__tag === 'counting' || pass.__tag === 'ssao') {
            pass.render(fake.renderer);
          } else {
            // Grade/output stand-ins: one fullscreen quad draw each.
            renderFake(() => {
              fake.info.render.calls += 1;
              fake.info.render.triangles += 2;
            });
          }
        }
      }
    }
    class FakeOutputPass {}
    internals.composerModules = {
      EffectComposer: FakeComposer,
      OutputPass: FakeOutputPass,
      createCountingRenderPass: (
        _scene: unknown,
        _camera: unknown,
        shadows: { calls: number; triangles: number },
      ): TaggedPass & { sceneCalls: number; sceneTriangles: number } => {
        const pass = {
          __tag: 'counting',
          sceneCalls: 0,
          sceneTriangles: 0,
          render(): void {
            renderFake(() => addPassDraws(internals, fake.info, 10, 100, 3, 30));
            pass.sceneCalls = fake.info.render.calls - shadows.calls;
            pass.sceneTriangles = fake.info.render.triangles - shadows.triangles;
          },
        };
        return pass;
      },
    };
    // Synchronous build + render: no await for the optional-pass import
    // to land and rebuild between them.
    internals.buildComposer();
    system.render();
    const report = system.frameReport();
    check(
      'composer mode snapshot is taken in the render pass, immune to later passes',
      fake.autoResetAtDraw.value === false &&
        report !== null &&
        report.drawCalls === 10 &&
        report.triangles === 100 &&
        report.frameCalls === 28 &&
        report.frameTriangles === 264,
      `scene ${report?.drawCalls} calls vs frame ${report?.frameCalls} (render pass + SSAO redraw + quads), autoReset at draw ${fake.autoResetAtDraw.value}`,
    );
  }
}

/* ------------------- shadow policy: per-frame, by proof, not habit */

/**
 * Two shadow policies, one per light (round-9 perf audit):
 *
 * - Torch (flashlight): camera-parented, its shadow camera moves on
 *   any look input, casters include moving avatars — per-frame
 *   autoUpdate stays. Pin below guards against freezing it.
 * - Moon: casters are the static building shell plus door leaves
 *   (structure only, level-build.ts), so its map is frozen
 *   (autoUpdate=false) and invalidated on level load, quality resize
 *   (renderer.ts) and every door-leaf write (doors.ts). The ghost
 *   casts into neither map.
 *
 * The old pin claimed the moon cast nothing; that was stale since
 * 6d427f8 and hid a 2048² static map re-rendering every frame (twice
 * under SSAO on high/ultra).
 */
{
  const shadowSystem = new RenderSystem();
  check(
    'the flashlight casts with a per-frame auto-updating shadow',
    shadowSystem.flashlight.castShadow === true &&
      shadowSystem.flashlight.shadow.autoUpdate === true,
    'camera-parented spotlight: its shadow POV changes on any look input',
  );

  const shadowGhost = new GhostAvatar();
  let ghostCasts = false;
  shadowGhost.group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && (object as THREE.Mesh).castShadow) {
      ghostCasts = true;
    }
  });
  shadowGhost.dispose();
  check(
    'the ghost casts no shadow',
    ghostCasts === false,
    'no ghost mesh has castShadow set, so its motion never forces a map update',
  );

  const rendererSrc = readFileSync(repoPath('src', 'render', 'renderer.ts'), 'utf8');
  check(
    'the renderer keeps the torch shadow map per-frame (no global freeze)',
    rendererSrc.includes('shadowMap.enabled = this.profile.shadows') &&
      rendererSrc.includes('PCFShadowMap') &&
      !rendererSrc.includes('shadowMap.autoUpdate = false') &&
      !rendererSrc.includes('shadowMap.needsUpdate'),
    'enabled/type come from the profile; the GLOBAL shadowMap is never frozen (that would stale torch shadows)',
  );

  // The moon freeze lives outside the renderer (level-build.ts sets it,
  // doors.ts invalidates it, renderer.ts re-invalidates on resize).
  const levelBuildSrc = readFileSync(repoPath('src', 'game', 'level-build.ts'), 'utf8');
  const doorsSrc = readFileSync(repoPath('src', 'game', 'level', 'doors.ts'), 'utf8');
  check(
    'the moon shadow map is frozen at load and invalidated on door moves and resizes',
    levelBuildSrc.includes('moon.shadow.autoUpdate = false') &&
      levelBuildSrc.includes('moon.shadow.needsUpdate = true') &&
      doorsSrc.includes('invalidateMoonShadow') &&
      (doorsSrc.match(/invalidateMoonShadow\(seat\.mesh\)/g)?.length ?? 0) >= 3 &&
      rendererSrc.includes('moon.shadow.needsUpdate = true'),
    'freeze once per level; invalidate on every leaf write + quality resize',
  );
}

/* ---------------- per-frame allocations: bot ctx and lights reused */

/**
 * The frame loop's bot section used to allocate a BotContext literal,
 * four closures, a teammate snapshot (collect + filter + map) per bot
 * per frame, plus a merged lights array spread per frame. The bot
 * behaviour copies what it keeps (level, carrying, smudge anchor) and
 * reads the rest synchronously during update, so main now reuses one
 * scratch context and one pre-loop snapshot, and a scratch lights
 * list. The behavioral half drives the real bot behaviour with ONE
 * context object mutated in place between updates — the exact contract
 * the reuse relies on — and inspect-bots proves the wider equivalence.
 * main.ts itself is not node-driveable, so the loop structure is
 * pinned by source proximity.
 */
{
  const mainSrc = readFileSync(repoPath('src', 'main.ts'), 'utf8');
  const frameStart = mainSrc.indexOf('function frame(now: number): void {');
  // The frame tail moved to src/game/frame-tail.ts; the slice ends at the
  // host's call into it instead of the render that used to sit in frame().
  const frameSlice = mainSrc.slice(
    frameStart,
    mainSrc.indexOf('runFrameTail(frameTailView);', frameStart),
  );
  // The frame middle moved to src/game/frame-middle.ts; the bot loop slice
  // follows it there, and main stays pinned to call it from frame().
  const frameMiddleSrc = readFileSync(
    repoPath('src', 'game', 'frame-middle.ts'),
    'utf8',
  );
  const middleStart = frameMiddleSrc.indexOf('export function runFrameMiddle(');
  const middleSlice = frameMiddleSrc.slice(middleStart);
  const botStart = middleSlice.indexOf('// AI investigators.');
  const botSlice = middleSlice.slice(
    botStart,
    middleSlice.indexOf('updateRemoteAvatars(view.remoteAvatars(), dt);', botStart),
  );
  const botFrameSrc = readFileSync(repoPath('src', 'game', 'bot-frame.ts'), 'utf8');
  const updateAt = botFrameSrc.indexOf('export function updateBotFrame(');
  const updateSlice = updateAt >= 0 ? botFrameSrc.slice(updateAt) : '';
  const collectCalls = botSlice.split('view.collectPlayers()').length - 1;
  check(
    'the bot loop reuses one context and one snapshot per frame',
    collectCalls === 1 &&
      botSlice.includes('updateBotFrame(view.botFrame(), botFrameStates, dt)') &&
      updateSlice.includes('bot.update(dt, botCtxScratch)') &&
      !updateSlice.includes('const botCtx = {') &&
      updateSlice.includes('botTeammates.length = 0'),
    `${collectCalls} collectPlayerStates() call(s) in the bot loop, scratch context reused`,
  );
  // The host ghost beat moved to src/game/ghost-beat.ts (seam extraction);
  // the ghost snapshot reuse pin follows it there, and main stays pinned to
  // CALL it inside the host gate.
  const ghostBeatSrc = readFileSync(repoPath('src', 'game', 'ghost-beat.ts'), 'utf8');
  // The frame head moved to src/game/frame-head.ts; its sanity read slice
  // follows it there, and main stays pinned to call the head inside frame().
  const frameHeadSrc = readFileSync(repoPath('src', 'game', 'frame-head.ts'), 'utf8');
  check(
    'the sanity light read reuses its list and the ghost reuses the host snapshot',
    !frameHeadSrc.includes('...(G.level?.practicals') &&
      frameHeadSrc.includes('lightScratch.length = 0') &&
      frameSlice.includes('runFrameHead(frameHeadView, now)') &&
      frameSlice.includes('runFrameMiddle(frameMiddleView, dt)') &&
      middleSlice.includes(
        'if (view.isHost()) updateHostGhost(view.ghostBeat(), dt)',
      ) &&
      ghostBeatSrc.includes('ghostContext(ghostView, players)') &&
      ghostBeatSrc.includes('const players = view.collectPlayers()'),
    'no per-frame lights spread; ghostContext receives the already-collected players',
  );

  const reuseBot = createBot({
    id: 'reuse-bot',
    name: 'Reuse',
    color: 0,
    spawn: { x: 0, y: 0, z: 0 },
  });
  const mates: { x: number; y: number; z: number }[] = [];
  const reusedCtx: BotContext = {
    level: { rooms: [], nav: null } as unknown as BotContext['level'],
    dt: 1 / 60,
    ghostPos: { x: 100, y: 0, z: 100 },
    ghostBlinded: false,
    noMedication: false,
    lastGhostPos: null,
    contractComplete: false,
    vanPos: { x: 0, y: 0, z: 0 },
    findPath: () => null,
    random: () => 0.5,
    carrying: 'flashlight',
    tools: ['flashlight'],
    teammatePositions: mates,
  };
  for (let i = 0; i < 5; i++) reuseBot.update(1 / 60, reusedCtx);
  // Mutate the same object in place, as main does between bots/frames:
  // the behaviour must see the new ghost position on the next update.
  reusedCtx.ghostPos = { x: reuseBot.state.pos.x + 1, y: 0, z: reuseBot.state.pos.z };
  reuseBot.update(1 / 60, reusedCtx);
  const fledFromNearGhost = reuseBot.mode === 'flee';
  mates.push({ x: reuseBot.state.pos.x + 3, y: 0, z: reuseBot.state.pos.z });
  reusedCtx.ghostPos = { x: 1000, y: 0, z: 1000 };
  for (let i = 0; i < 30; i++) reuseBot.update(1 / 60, reusedCtx);
  check(
    'bot behaviour reads a reused, in-place-mutated context synchronously',
    fledFromNearGhost &&
      Number.isFinite(reuseBot.state.pos.x) &&
      Number.isFinite(reuseBot.state.pos.z),
    fledFromNearGhost
      ? `mode went to flee when the reused ctx ghostPos moved adjacent; still updating after in-place teammate push`
      : 'mode did not react to the mutated ghostPos',
  );
}

/* ------------- ctx constructions left in wave 72: retention verdicts */

/**
 * Retention-audited in wave 73: objectives and the audio director read
 * their contexts synchronously and store nothing of them, and the
 * equipment system reads its context during tick/use (its emit path
 * reenters only event handling, never equipment) — so those three get
 * the same scratch treatment as the bot context, with stable closures
 * where capture-safe. The ghost controller RETAINS its context
 * (this.ctx, read outside update params), so ghostContext is
 * deliberately not scratched. The local player's equipmentContext()
 * also keeps its fresh literal: inspect-bots pins its restoreSanity
 * shape as written. main.ts is not node-driveable, so the loop
 * structure is source-pinned; the equipment half is also driven
 * behaviorally with one reused context object.
 */
{
  // The director/objectives fill moved to the frame-parts seam; the
  // scratch-reuse pins follow it there. main stays pinned to CALL it.
  const mainSrc = readFileSync(repoPath('src', 'main.ts'), 'utf8');
  const botFrameSrc = readFileSync(repoPath('src', 'game', 'bot-frame.ts'), 'utf8');
  const framePartsSrc = readFileSync(repoPath('src', 'game', 'frame-parts.ts'), 'utf8');
  const framePartsStart = framePartsSrc.indexOf('export function updateFrameParts(');
  const frameSlice = framePartsSrc.slice(framePartsStart);
  check(
    'objectives and director contexts are reused scratch, not per-frame literals',
    frameSlice.includes('objectives.update(dt, objectivesCtxScratch)') &&
      frameSlice.includes('director?.update(directorCtxScratch)') &&
      !frameSlice.includes('ghostNear: (pos: Vec3)') &&
      !frameSlice.includes('pendingEvents.splice(0)') &&
      frameSlice.includes('reliableScratch.length = 0'),
    'objectives/director updates take the reused scratch contexts; events drained into the reused list',
  );
  // equipmentContextAt moved to src/game/equipment-context.ts (seam
  // extraction); the scratch ownership pins follow it there, and main is
  // pinned to CALL it through the stable equipmentView instead.
  const equipCtxSrc = readFileSync(
    repoPath('src', 'game', 'equipment-context.ts'),
    'utf8',
  );
  const equipAtStart = equipCtxSrc.indexOf('function equipmentContextAt(');
  const equipAtSlice = equipCtxSrc.slice(equipAtStart, equipAtStart + 3000);
  check(
    'equipmentContextAt returns the reused scratch, filled per call',
    equipAtSlice.includes('return equipmentCtxAtScratch') &&
      equipAtSlice.includes('equipmentCtxAtScratch.playerId =') &&
      !equipAtSlice.includes('hasLineOfSight(pos, to)') &&
      botFrameSrc.includes('equipmentContextAt(equipmentView') &&
      !mainSrc.includes('function equipmentContextAt('),
    'one scratch context serves every bot tick/use; lineOfSight reads the current position field; host calls the extracted module',
  );

  const equipment = createEquipmentSystem();
  equipment.equip('emf');
  const reusedEquipCtx = {
    upgrades: {},
    signals: new Map<string, number>([['emf', 0]]),
    ghostDistance: 100,
    random: () => 0.5,
    emit: () => undefined,
    position: { x: 0, y: 0, z: 0 },
  } as unknown as EquipmentContext;
  for (let i = 0; i < 60; i++) equipment.tick(1 / 60, reusedEquipCtx);
  const beforeLevel = equipment.readout()?.level ?? -1;
  reusedEquipCtx.signals.set('emf', 1);
  for (let i = 0; i < 120; i++) equipment.tick(1 / 60, reusedEquipCtx);
  const afterLevel = equipment.readout()?.level ?? -1;
  check(
    'equipment reads a reused context synchronously, field mutations visible next tick',
    afterLevel > beforeLevel && afterLevel >= 3,
    `EMF level ${beforeLevel} at zero signal, ${afterLevel} after the same ctx signals map was mutated in place`,
  );
}

/* ---------------- ghost context: no retained ctx, scratch in main */

/**
 * Wave 74: the ghost controller no longer stores the full context —
 * update-flow helpers take it as a parameter and only the getter
 * fields (level, players, speaking, carrying, roomTemperature) are
 * kept between frames — so main's ghostContext can build into one
 * reused scratch object. inspect-ghosts proves the two-frame
 * freshness behaviorally; this pins the structure.
 */
{
  const controllerSrc = readFileSync(
    repoPath('src', 'game', 'ghosts', 'controller.ts'),
    'utf8',
  );
  const mainSrc = readFileSync(repoPath('src', 'main.ts'), 'utf8');
  check(
    'the ghost controller retains no full context',
    !controllerSrc.includes('private ctx') &&
      !controllerSrc.includes('this.ctx') &&
      controllerSrc.includes('private retainFrames') &&
      controllerSrc.includes('betweenFramesCtx'),
    'only the five getter fields are kept between frames; helpers take ctx as a parameter',
  );
  // ghostContext moved to src/game/ghost-context.ts (seam extraction); the
  // scratch ownership pins follow it there, and main is pinned to CALL it
  // through the stable ghostView instead.
  const ghostCtxSrc = readFileSync(repoPath('src', 'game', 'ghost-context.ts'), 'utf8');
  const ghostCtxAt = ghostCtxSrc.indexOf('function ghostContext(');
  const ghostCtxSlice = ghostCtxSrc.slice(ghostCtxAt, ghostCtxAt + 3500);
  check(
    'main builds the ghost context into reused scratch',
    ghostCtxSlice.includes('return ghostCtxScratch') &&
      ghostCtxSlice.includes('ghostCarryingScratch.clear()') &&
      ghostCtxSlice.includes('ghostSaltScratch.length = 0') &&
      mainSrc.includes('ghostContext(ghostView') &&
      !mainSrc.includes('function ghostContext('),
    'carrying map, salt/protected/smudge lists and speaking set are refilled in place; host calls the extracted module',
  );
}

/* ---------------- local equipment context: scratch, spend ordering */

/**
 * Wave 75: the local player's equipmentContext() was the last
 * fresh-literal ctx in the frame loop. The equipment system reads its
 * context synchronously in tick/use and stores nothing of it (the one
 * assignment from ctx is a spirit-box boolean), and its emit path
 * reenters only event handling, never equipment — so the local ctx is
 * a reused scratch like the bot one, with restoreSanity keeping its
 * exact spend-before-write ordering in a stable closure.
 */
{
  const mainSrc = readFileSync(repoPath('src', 'main.ts'), 'utf8');
  // equipmentContext() moved to src/game/equipment-context.ts with the
  // equipment-context seam; its scratch return is pinned there. The pill
  // spend-before-restore ordering now lives in main's equipmentView
  // restoreSanity and is pinned in place (same regions, same order check).
  const equipCtxSrc = readFileSync(
    repoPath('src', 'game', 'equipment-context.ts'),
    'utf8',
  );
  const ctxStart = equipCtxSrc.indexOf('function equipmentContext(');
  const ctxSlice = equipCtxSrc.slice(ctxStart, ctxStart + 2200);
  const restoreAt = mainSrc.indexOf('restoreSanity: (amount: number)');
  const restoreRegion = restoreAt >= 0 ? mainSrc.slice(restoreAt, restoreAt + 600) : '';
  const spendAt = restoreRegion.indexOf("spend('pills')");
  const writeAt = restoreRegion.indexOf('G.player.sanity =');
  check(
    'local equipmentContext returns the reused scratch with spend before restore',
    ctxSlice.includes('return equipmentCtxScratch') &&
      mainSrc.includes('equipmentContext(equipmentView)') &&
      spendAt >= 0 &&
      writeAt > spendAt,
    'restoreSanity closure spends the pill before writing sanity, exactly as the literal did',
  );

  // The contract the scratch relies on, driven on the real equipment
  // system: one reused ctx object, mutated in place between uses, with
  // a spend-gated restoreSanity — sanity rises only on paid pills and
  // a refused spend restores nothing.
  const pillPlayer = { sanity: 50 };
  let pillSpends = 0;
  let pillAffords = true;
  const pillCtx = {
    upgrades: {},
    signals: new Map<string, number>(),
    ghostDistance: Infinity,
    random: () => 0.99,
    emit: () => undefined,
    position: { x: 0, y: 0, z: 0 },
    restoreSanity: (amount: number): boolean => {
      if (pillPlayer.sanity >= 100) return false;
      if (!pillAffords) return false;
      pillSpends++;
      pillPlayer.sanity = Math.min(100, pillPlayer.sanity + amount);
      return true;
    },
  } as unknown as EquipmentContext;
  const pillEquipment = createEquipmentSystem();
  pillEquipment.setLoadout(['pills']);
  pillEquipment.equip('pills');
  pillEquipment.use('pills', pillCtx);
  const afterFirst = pillPlayer.sanity;
  pillEquipment.use('pills', pillCtx);
  const afterSecond = pillPlayer.sanity;
  pillAffords = false;
  pillEquipment.use('pills', pillCtx);
  check(
    'a reused equipment ctx spends per pill use and a refused spend restores nothing',
    pillSpends === 2 &&
      afterFirst > 50 &&
      afterSecond === 100 &&
      pillPlayer.sanity === 100,
    `sanity 50 -> ${afterFirst} -> ${afterSecond} (capped), spends ${pillSpends}, refused third use left sanity ${pillPlayer.sanity}`,
  );
}

/* ------------------------------------------------------------ the overlay */

const sampleReading: PerfReading = {
  fps: 60,
  frameMs: 16.7,
  jsMs: 2.5,
  render: {
    drawCalls: 71,
    triangles: 85100,
    frameCalls: 156,
    frameTriangles: 170200,
    lightsDrawn: 17,
    shadowCasters: 2,
    passes: 5,
  },
  quality: 'high',
  renderScale: 1,
  at: 0,
};

const overlayText = formatPerf(sampleReading);
check(
  'the overlay reports the frame rate, the frame time and the units',
  /\d+ fps/.test(overlayText) &&
    /ms\/frame/.test(overlayText) &&
    /\d+ calls/.test(overlayText) &&
    /tris/.test(overlayText) &&
    /\d+ lights/.test(overlayText) &&
    /shadow casters/.test(overlayText),
  overlayText.replace(/\n/g, ' | '),
);

const missingText = formatPerf({ ...sampleReading, render: null });
check(
  'the overlay says so when the measurement is not there',
  missingText.includes('not measured') && !/\b0 calls/.test(missingText),
  missingText.replace(/\n/g, ' | '),
);

check(
  'the overlay says it is measuring before it has a reading',
  formatPerf(null) === 'measuring…',
  formatPerf(null),
);

/* -------------------------------------------------------------- the meter */

const meterClock = 0;
const meter = new FrameMeter(null, () => meterClock);
meter.beginFrame(0);
meter.endFrame();
check(
  'the meter refuses to report a frame rate from a single frame',
  meter.latestReading() === null,
  'one frame is not a frame rate',
);
meter.beginFrame(16.7);
meter.endFrame();
check(
  'the meter refuses to report a frame rate from one period',
  meter.latestReading() === null,
  'one period is not a frame rate',
);
meter.beginFrame(33.4);
meter.endFrame();
const meterReading = meter.latestReading();
check(
  'the meter reports once it has two periods',
  meterReading !== null && Math.abs(meterReading.frameMs - 16.7) < 0.001,
  meterReading ? meterReading.frameMs.toFixed(2) + ' ms' : 'no reading',
);

/* --------------------------------------------------------------- the report */

console.log('');
console.log('umbra frame budget');
console.log('------------------');
console.log(
  `budget: ${FRAME_BUDGET.drawCalls} draw calls · ${num(FRAME_BUDGET.triangles)} triangles · ` +
    `${FRAME_BUDGET.shadowCasters} shadow casters · ${FRAME_BUDGET.passes} passes · ` +
    `${FRAME_BUDGET.jsFrameMs} ms of JavaScript · ${FRAME_BUDGET.targetFps} fps target`,
);
console.log('');
console.log(
  pad('map', 16) +
    pad('seed', 11) +
    pad('rooms', 7) +
    pad('objects', 9) +
    pad('meshes', 8) +
    pad('calls', 7) +
    pad('triangles', 11) +
    pad('lights', 8) +
    pad('drawn', 7) +
    pad('shadow', 8) +
    pad('shadraw', 9) +
    pad('passes', 8) +
    pad('dropped', 9) +
    'against the budget',
);
for (const report of reports) {
  console.log(
    pad(report.id, 16) +
      pad(report.seed, 11) +
      pad(report.rooms, 7) +
      pad(report.objects, 9) +
      pad(report.meshes, 8) +
      pad(report.drawCalls, 7) +
      pad(num(report.triangles), 11) +
      pad(report.lights, 8) +
      pad(report.lightsDrawn, 7) +
      pad(report.shadowCasters, 8) +
      pad(report.shadowDrawCalls, 9) +
      pad(report.passes, 8) +
      pad(report.dropped, 9) +
      `${FRAME_BUDGET.drawCalls} calls · ${num(FRAME_BUDGET.triangles)} tris`,
  );
}
console.log('');
{
  // The menu renders direct until the composer chunk lands; init kicks
  // that load so the menu upgrades to the graded chain within a frame or
  // two instead of staying ungraded until the first match preload.
  // Source-proximity pin: init() itself needs a canvas, so the boot path
  // is asserted on the slice that contains it.
  const rendererSource = readFileSync(repoPath('src/render/renderer.ts'), 'utf8');
  const initStart = rendererSource.indexOf('async init(');
  const initSlice = rendererSource.slice(initStart, initStart + 3000);
  check(
    'init kicks the composer load so the menu upgrades to graded rendering',
    initStart >= 0 && initSlice.includes('this.buildComposer(true)'),
  );
}

console.log('the lights the shader would carry, by preset:');
for (const quality of QUALITY_ORDER) {
  console.log(
    '  ' +
      pad(quality, 8) +
      pad(lightsAllowed(quality), 5) +
      'lights allowed  (' +
      ruleFor(quality).points +
      ' point, ' +
      ruleFor(quality).spots +
      ' spot, 3 carried, 2 always)',
  );
}
console.log('');

if (failures > 0) {
  console.error('FAIL: ' + failures + ' performance check(s) failed');
  process.exit(1);
} else {
  console.log('Every performance check passed.');
}
