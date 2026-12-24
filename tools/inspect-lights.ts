/**
 * Measures the light rig of the shipped map without a browser.
 *
 * The level generator builds a scene graph that only makes sense on screen,
 * so this reads the rig back out of it and measures it: for every room, how
 * many lights reach it, how much light they carry and where the floor is
 * brightest. The floor irradiance uses three.js's own distance falloff, so
 * these are the numbers the shader works with.
 *
 * The shipped map is measured room by room. Every map is then summarised, so
 * the light budget can be checked against the largest building in the game.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-lights.ts
 */

import { readFileSync } from 'node:fs';
import type * as THREE from 'three';
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import type { PlacedRoom } from '../src/game/level/index.js';
import { RenderSystem, TORCH_OFF_PRACTICAL_SCALE } from '../src/render/renderer.js';
import { repoPath } from './repo-root.js';

const seed = 20251214;

/** The point lights a level put in the scene. */
function pointLightsOf(level: { group: THREE.Group }): THREE.PointLight[] {
  const lights: THREE.PointLight[] = [];
  level.group.traverse((obj) => {
    const light = obj as THREE.Light & { isPointLight?: boolean };
    if (light.isPointLight) lights.push(light as THREE.PointLight);
  });
  return lights;
}

/**
 * True when the light reaches the room's floor: the same storey, and close
 * enough in plan for the light's own range to cover it.
 */
function reaches(light: THREE.PointLight, room: PlacedRoom): boolean {
  if (light.distance <= 0) return false;
  if (light.position.y < room.baseY - 0.05) return false;
  if (light.position.y > room.baseY + 3) return false;
  const dx = Math.max(
    room.rect.minX - light.position.x,
    0,
    light.position.x - room.rect.maxX,
  );
  const dz = Math.max(
    room.rect.minZ - light.position.z,
    0,
    light.position.z - room.rect.maxZ,
  );
  return Math.hypot(dx, dz) <= light.distance;
}

/**
 * The irradiance a floor point takes from a set of point lights.
 *
 * This is three.js's own maths: the distance falloff, the cutoff window at
 * the light's range and the Lambert term for a floor that faces up.
 */
function floorIrradiance(
  lights: THREE.PointLight[],
  x: number,
  y: number,
  z: number,
): number {
  let sum = 0;
  for (const light of lights) {
    const dx = light.position.x - x;
    const dy = light.position.y - y;
    const dz = light.position.z - z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) {
      sum += light.intensity;
      continue;
    }
    const dotNL = dy / d;
    if (dotNL <= 0) continue;
    let falloff = 1 / Math.max(Math.pow(d, light.decay), 0.01);
    if (light.distance > 0) {
      const cut = Math.min(1, Math.max(0, 1 - Math.pow(d / light.distance, 4)));
      falloff *= cut * cut;
    }
    sum += light.intensity * falloff * dotNL;
  }
  return sum;
}

/** The brightest point of a room's floor, found on a 25 cm grid. */
function brightestFloor(
  lights: THREE.PointLight[],
  room: PlacedRoom,
): { lux: number; x: number; z: number } {
  const step = 0.25;
  let best = { lux: 0, x: room.pos.x, z: room.pos.z };
  for (let x = room.rect.minX; x <= room.rect.maxX; x += step) {
    for (let z = room.rect.minZ; z <= room.rect.maxZ; z += step) {
      const lux = floorIrradiance(lights, x, room.baseY, z);
      if (lux > best.lux) best = { lux, x, z };
    }
  }
  return best;
}

interface RoomRow {
  name: string;
  type: string;
  floor: number;
  fitting: string;
  reach: number;
  sum: number;
  peak: number;
  peakX: number;
  peakZ: number;
  centre: number;
}

interface MapReport {
  rows: RoomRow[];
  pointLights: number;
  spotLights: number;
  darkest: RoomRow;
  brightest: RoomRow;
}

function measure(spec: (typeof MAP_SPECS)[number]): MapReport {
  const level = generateLevel(spec, seed);
  const pointLights = pointLightsOf(level);
  let spotLights = 0;
  level.group.traverse((obj) => {
    const light = obj as THREE.Light & { isSpotLight?: boolean };
    if (light.isSpotLight) spotLights++;
  });

  const rows: RoomRow[] = [];
  for (const room of level.rooms) {
    const reached = pointLights.filter((l) => reaches(l, room));
    const practical = pointLights.find((l) => l.name === `level:practical:${room.id}`);
    const peak = brightestFloor(reached, room);
    rows.push({
      name: room.name,
      type: room.type,
      floor: room.floor,
      fitting: String(practical?.userData.fitting ?? 'none'),
      reach: reached.length,
      sum: reached.reduce((a, l) => a + l.intensity, 0),
      peak: peak.lux,
      peakX: peak.x,
      peakZ: peak.z,
      centre: floorIrradiance(reached, room.pos.x, room.baseY, room.pos.z),
    });
  }
  const peaks = rows.map((r) => r.peak);
  return {
    rows,
    pointLights: pointLights.length,
    spotLights,
    darkest: rows[peaks.indexOf(Math.min(...peaks))],
    brightest: rows[peaks.indexOf(Math.max(...peaks))],
  };
}

const pad = (s: string | number, n: number): string => String(s).padEnd(n);
const num = (v: number, d = 2): string => v.toFixed(d);

const spec = MAP_SPECS[0];
const report = measure(spec);

console.log(`umbra light rig - ${spec.name} (${spec.id}), seed ${seed}`);
console.log('');
console.log(
  `scene lights: ${report.pointLights} point, ${report.spotLights} spot, 1 hemisphere, 1 directional`,
);
console.log(
  'point lights shaded at once (main.ts cullLights): low 3 / medium 6 / high 10 / ultra 16',
);
console.log(
  `most lights reaching one room: ${Math.max(...report.rows.map((r) => r.reach))}`,
);
console.log('');
console.log(
  pad('room', 22) +
    pad('fl', 4) +
    pad('fitting', 9) +
    pad('reach', 7) +
    pad('sum I', 8) +
    pad('peak lux', 10) +
    pad('peak (x, z)', 20) +
    'centre lux',
);
for (const row of report.rows) {
  console.log(
    pad(row.name, 22) +
      pad(row.floor + 1 + 'F', 4) +
      pad(row.fitting, 9) +
      pad(row.reach, 7) +
      pad(num(row.sum), 8) +
      pad(num(row.peak), 10) +
      pad(`(${num(row.peakX, 1)}, ${num(row.peakZ, 1)})`, 20) +
      num(row.centre),
  );
}

console.log('');
console.log(
  `BUILDING TOTAL: ${report.rows.length} rooms, ${report.pointLights} point lights ` +
    `(${num(report.pointLights / report.rows.length)} per room), ` +
    `summed intensity ${num(report.rows.reduce((a, r) => a + r.sum, 0))}`,
);
console.log(
  `  darkest room: ${report.darkest.name} (${report.darkest.type}) peak ${num(report.darkest.peak)} lux | ` +
    `brightest room: ${report.brightest.name} (${report.brightest.type}) peak ${num(report.brightest.peak)} lux`,
);
console.log(
  `  rooms with no light at all: ${report.rows.filter((r) => r.reach === 0).length}`,
);

console.log('');
console.log(`every map, seed ${seed}:`);
console.log(
  pad('map', 16) +
    pad('rooms', 7) +
    pad('point lights', 13) +
    pad('per room', 9) +
    pad('max reach', 11) +
    pad('darkest peak lux', 18) +
    'unlit rooms',
);
let unlitRooms = 0;
for (const other of MAP_SPECS) {
  const m = measure(other);
  const unlit = m.rows.filter((r) => r.reach === 0).length;
  unlitRooms += unlit;
  console.log(
    pad(other.id, 16) +
      pad(m.rows.length, 7) +
      pad(m.pointLights, 13) +
      pad(num(m.pointLights / m.rows.length), 9) +
      pad(Math.max(...m.rows.map((r) => r.reach)), 11) +
      pad(num(m.darkest.peak), 18) +
      unlit,
  );
}
console.log('');
console.log(
  'CHECK: every room of every map has a light: ' + (unlitRooms === 0 ? 'yes' : 'NO'),
);
if (unlitRooms > 0) {
  console.error('FAIL: ' + unlitRooms + ' rooms have no light at all');
  process.exitCode = 1;
}

/* ------------------------------------------- the torch-off ceiling lamp grade */

console.log('');
console.log('THE TORCH-OFF LAMP GRADE');
const render = new RenderSystem();
const lampLevel = generateLevel(MAP_SPECS[0], seed);
const warmMesh = lampLevel.group.getObjectByName('level:emissiveWarm') as
  THREE.Mesh | undefined;
const warm = warmMesh?.material as THREE.MeshStandardMaterial | undefined;
const practical = pointLightsOf(lampLevel).find((l) =>
  l.name.startsWith('level:practical:'),
);
const authoredEmissive = warm?.emissiveIntensity ?? -1;
const authoredPractical = practical?.userData.baseIntensity as number | undefined;
const basePractical = authoredPractical ?? 0;
render.scene.add(lampLevel.group);
render.setTorchLit(false);
const offEmissive = warm?.emissiveIntensity ?? -1;
const offPractical = practical?.intensity ?? -1;
render.setTorchLit(true);
const onEmissive = warm?.emissiveIntensity ?? -1;
const onPractical = practical?.intensity ?? -1;
const hasLamp = authoredEmissive > 1 && authoredPractical !== undefined;
const lampParity =
  hasLamp &&
  Math.abs(offEmissive - authoredEmissive * TORCH_OFF_PRACTICAL_SCALE) < 1e-6 &&
  Math.abs(onEmissive - authoredEmissive) < 1e-6 &&
  Math.abs(offPractical - basePractical * TORCH_OFF_PRACTICAL_SCALE) < 1e-6 &&
  Math.abs(onPractical - basePractical) < 1e-6;
console.log(
  (lampParity ? 'ok   ' : 'FAIL ') +
    'torch-off grades the ceiling lamp bulb emissive with the room practical' +
    ` - bulb ${authoredEmissive} -> off ${offEmissive.toFixed(2)} -> on ${onEmissive.toFixed(2)}, practical off ${offPractical.toFixed(2)}`,
);
if (!lampParity) process.exitCode = 1;

const rendererSrc = readFileSync(repoPath('src', 'render', 'renderer.ts'), 'utf8');
const torchStart = rendererSrc.indexOf('setTorchLit(lit: boolean)');
const torchEnd = rendererSrc.indexOf('get torchIsLit()', torchStart);
const torchCode = rendererSrc
  .slice(torchStart, torchEnd)
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const lampPin =
  torchStart >= 0 &&
  torchEnd > torchStart &&
  torchCode.includes("getObjectByName('level:emissiveWarm')") &&
  /emissiveIntensity\s*=\s*authored\s*\*\s*\(lit\s*\?\s*1\s*:\s*TORCH_OFF_PRACTICAL_SCALE\)/.test(
    torchCode,
  );
console.log(
  (lampPin ? 'ok   ' : 'FAIL ') +
    'setTorchLit grades level:emissiveWarm by TORCH_OFF_PRACTICAL_SCALE',
);
if (!lampPin) process.exitCode = 1;
