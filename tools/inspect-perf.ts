/**
 * Proves the frame budget is real, without a browser.
 *
 * The development machine has no GPU, so no browser can be run here to count
 * draw calls on a real GPU. What this does instead is build every map
 * headlessly, count what the scene would submit the way three.js counts it,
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
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { RenderSystem } from '../src/render/renderer.js';
import { measureScene } from '../src/render/perf/scene.js';
import {
  collectLevelLights,
  cullLevelLights,
  ruleFor,
} from '../src/render/perf/lights.js';
import {
  FRAME_BUDGET,
  QUALITY_ORDER,
  lightsAllowed,
} from '../src/render/perf/budget.js';
import { AdaptiveQuality } from '../src/render/perf/adapt.js';
import { FrameMeter } from '../src/render/perf/measure.js';
import { formatPerf } from '../src/render/perf/overlay.js';
import type { PerfReading } from '../src/render/perf/measure.js';
import type { QualityAction } from '../src/render/perf/adapt.js';
import type { QualityLevel } from '../src/core/types.js';

const seed = 20251214;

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

/** What one map costs. */
interface MapReport {
  id: string;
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
  /** The post-processing passes the high preset runs. */
  passes: number;
  /** The lights the culling switched off. */
  dropped: number;
  /** The farthest light the culling kept, and the nearest it dropped. */
  keptFarthest: number;
  droppedNearest: number;
}

const reports: MapReport[] = [];
let anyDropped = false;

for (const spec of MAP_SPECS) {
  const level = generateLevel(spec, seed);
  const system = new RenderSystem();
  // The high preset is the one the numbers are reported at.
  system.setQuality('high');
  system.scene.add(level.group);
  // The game turns the building's shadow casting off when it loads it, so
  // the measurement does the same: it has to measure the game.
  level.group.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; castShadow?: boolean };
    if (mesh.isMesh) mesh.castShadow = false;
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

  // The worst the map can cost: the most expensive place to stand in.
  let drawCalls = 0;
  let triangles = 0;
  let objects = 0;
  let meshes = 0;
  for (const spot of spots) {
    camera.position.copy(spot);
    camera.rotation.set(0, 0, 0);
    const cost = measureScene(system.scene, camera);
    drawCalls = Math.max(drawCalls, cost.drawCalls);
    triangles = Math.max(triangles, cost.triangles);
    objects = Math.max(objects, cost.objects);
    meshes = Math.max(meshes, cost.meshes);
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
    `map "${spec.id}": the scene builds and its draw calls are inside the budget`,
    drawCalls <= FRAME_BUDGET.drawCalls,
    `${drawCalls} of ${FRAME_BUDGET.drawCalls}`,
  );
  check(
    `map "${spec.id}": the triangles are inside the budget`,
    triangles <= FRAME_BUDGET.triangles,
    `${num(triangles)} of ${num(FRAME_BUDGET.triangles)}`,
  );
  check(
    `map "${spec.id}": the shadow-casting lights are inside the budget`,
    shadowCasters <= FRAME_BUDGET.shadowCasters,
    `${shadowCasters} of ${FRAME_BUDGET.shadowCasters}`,
  );
  for (const quality of QUALITY_ORDER) {
    const drawn = drawnByQuality[quality] ?? 0;
    check(
      `map "${spec.id}": the lights drawn at ${quality} are inside the budget`,
      drawn <= lightsAllowed(quality),
      `${drawn} of ${lightsAllowed(quality)}`,
    );
  }
  check(
    `map "${spec.id}": the culling switches off the point lights that are far away`,
    farEnough(pointsKept, pointsDropped),
    pointsDropped.length
      ? `${pointsDropped.length} dropped, the nearest at ${pointsDropped
          .reduce((a, b) => Math.min(a, b))
          .toFixed(1)} m`
      : 'nothing to drop',
  );
  check(
    `map "${spec.id}": the culling switches off the spot lights that are far away`,
    farEnough(spotsKept, spotsDropped),
    spotsDropped.length
      ? `${spotsDropped.length} dropped, the nearest at ${spotsDropped
          .reduce((a, b) => Math.min(a, b))
          .toFixed(1)} m`
      : 'nothing to drop',
  );
  if (culled.dropped > 0) anyDropped = true;

  reports.push({
    id: spec.id,
    rooms: level.rooms.length,
    objects,
    meshes,
    drawCalls,
    triangles,
    lights: lights.length,
    lightsDrawn: culled.drawn,
    shadowCasters,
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
    pad('rooms', 7) +
    pad('objects', 9) +
    pad('meshes', 8) +
    pad('calls', 7) +
    pad('triangles', 11) +
    pad('lights', 8) +
    pad('drawn', 7) +
    pad('shadow', 8) +
    pad('passes', 8) +
    pad('dropped', 9) +
    'against the budget',
);
for (const report of reports) {
  console.log(
    pad(report.id, 16) +
      pad(report.rooms, 7) +
      pad(report.objects, 9) +
      pad(report.meshes, 8) +
      pad(report.drawCalls, 7) +
      pad(num(report.triangles), 11) +
      pad(report.lights, 8) +
      pad(report.lightsDrawn, 7) +
      pad(report.shadowCasters, 8) +
      pad(report.passes, 8) +
      pad(report.dropped, 9) +
      `${FRAME_BUDGET.drawCalls} calls · ${num(FRAME_BUDGET.triangles)} tris`,
  );
}
console.log('');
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
