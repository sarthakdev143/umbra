import * as THREE from 'three';
import {
  findPath,
  generateLevel,
  getFloorNavGrid,
  isWalkable,
} from '../src/game/level/index.js';
import type { LevelData, PlacedRoom } from '../src/game/level/index.js';
import type { DoorDef, MapSpec } from '../src/game/data/schema.js';
import { buildProp } from '../src/game/level/props.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { CELL, FLOOR_HEIGHT, WALL_THICKNESS } from '../src/game/level/rooms.js';
import { VAN_PAD, VAN_SIZE, VAN_WHEEL } from '../src/game/level/van.js';
import { SLOT_SPECS } from '../src/game/level/materials.js';
import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.error((ok ? 'ok  ' : 'FAIL') + ' ' + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

const spec = MAP_SPECS[0];
const seed = 20251214;
const level = generateLevel(spec, seed);

const boxes = level.colliders.map((c) => {
  const co = Math.abs(Math.cos(c.rotY));
  const si = Math.abs(Math.sin(c.rotY));
  const ex = c.half.x * co + c.half.z * si;
  const ez = c.half.x * si + c.half.z * co;
  return {
    min: { x: c.pos.x - ex, y: c.pos.y - c.half.y, z: c.pos.z - ez },
    max: { x: c.pos.x + ex, y: c.pos.y + c.half.y, z: c.pos.z + ez },
  };
});

function segT(from, to, box) {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  let tmin = 0;
  let tmax = 1;
  const axes = [
    ['x', from.x, box.min.x],
    ['y', from.y, box.min.y],
    ['z', from.z, box.min.z],
  ];
  const maxes = [
    ['x', box.max.x, from.x],
    ['y', box.max.y, from.y],
    ['z', box.max.z, from.z],
  ];
  for (let i = 0; i < 3; i++) {
    const [axis, o, lo] = axes[i];
    const [axis2, hi, o2] = maxes[i];
    const dd = d[axis];
    if (Math.abs(dd) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / dd;
    let t2 = (hi - o) / dd;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
    void axis2;
    void o2;
  }
  return { t0: tmin, t1: tmax };
}

const MIN_CHORD = 0.05;

/** The first hit distance, like PhysicsWorld.firstHitDistance. */
function firstHitDistance(from, to) {
  const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (len < 1e-4) return 0;
  let best = Infinity;
  for (const box of boxes) {
    const span = segT(from, to, box);
    if (!span) continue;
    // A graze is not a wall: the line has to swallow some of the box.
    if ((span.t1 - span.t0) * len < MIN_CHORD) continue;
    if (span.t0 < best) best = span.t0;
  }
  return best === Infinity ? Infinity : best * len;
}

const nav = level.nav;
const cell = nav.cell;

/** Unclamped walkability, as the game tests it: out of range is not walkable. */
function walkableAt(x: number, z: number): boolean {
  const cx = Math.floor((x - nav.origin.x) / cell);
  const cz = Math.floor((z - nav.origin.z) / cell);
  return isWalkable(nav, cx, cz);
}

// The game's insideSpawn measures from the first spawn point (the van outside).
const outside = level.spawnPoints[0];
const outsideSource = 'spawnPoints[0]';
const EYE = 1.66;

// --- the new spawn: ground floor, walkable centre, nearest the van
const ground = level.rooms.filter((r) => r.floor === 0);
let spawnRoom: PlacedRoom | null = null;
let spawnD = Infinity;
for (const room of ground) {
  if (!walkableAt(room.pos.x, room.pos.z)) continue;
  const d = Math.hypot(room.pos.x - outside.x, room.pos.z - outside.z);
  if (d >= spawnD) continue;
  spawnD = d;
  spawnRoom = room;
}

if (!spawnRoom) {
  check('S1 spawn room has a walkable centre', false, 'no walkable ground room');
  console.log(
    JSON.stringify(
      { error: 'no walkable ground room', spawnFrom: outsideSource },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else {
  const spawn = spawnRoom;
  const eye = { x: spawn.pos.x, y: nav.origin.y + EYE, z: spawn.pos.z };
  const centre = {
    x: (level.bounds.min.x + level.bounds.max.x) / 2,
    z: (level.bounds.min.z + level.bounds.max.z) / 2,
  };
  const tcx = centre.x - eye.x;
  const tcz = centre.z - eye.z;
  const tcl = Math.hypot(tcx, tcz) || 1;

  const REACH = 14;
  const rows = [];
  for (let i = 0; i < 48; i++) {
    const yaw = (i / 48) * Math.PI * 2;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const probe = { x: eye.x + fx * REACH, y: eye.y, z: eye.z + fz * REACH };
    const hit = firstHitDistance(eye, probe);
    const reach = Number.isFinite(hit) ? hit : REACH;
    const align = (fx * tcx + fz * tcz) / tcl;
    // Mirror of main.ts: a sightline that leaves the building without
    // hitting anything loses to any sightline that lands inside it.
    const inside = Number.isFinite(hit) && reach < REACH ? 1000 : 0;
    rows.push({ yaw, fx, fz, reach, align, score: inside + reach + align * 2 });
  }
  rows.sort((a, b) => b.score - a.score);

  const best = rows[0];
  const fx = best.fx;
  const fz = best.fz;
  const bestYawDeg = Math.round((best.yaw * 180) / Math.PI);
  // What the building is made of: the kinds of furniture it holds, and how many
  // of them the ghost could pick up and throw.
  const counts = new Map<string, number>();
  for (const prop of level.props) {
    counts.set(prop.kind, (counts.get(prop.kind) ?? 0) + 1);
  }
  const THROWABLE = new Set([
    'ball',
    'bottle',
    'can',
    'plate',
    'book',
    'shoe',
    'cup',
    'pan',
  ]);
  let throwables = 0;
  for (const [kind, n] of counts) {
    if (THROWABLE.has(kind)) throwables += n;
  }

  const farX = eye.x + fx * best.reach;
  const farZ = eye.z + fz * best.reach;
  const farEnd = {
    x: Math.round(farX * 10) / 10,
    z: Math.round(farZ * 10) / 10,
  };
  const roomAtFarEnd = level.rooms
    .filter(
      (r) =>
        Math.abs(r.pos.x - farX) < r.size.x / 2 &&
        Math.abs(r.pos.z - farZ) < r.size.z / 2,
    )
    .map((r) => r.type + '/' + r.floor);

  /* ------------------------------------------------------------ assertions */

  // S1: the spawn room is a ground-floor room whose centre cell is walkable.
  check(
    'S1 spawn room centre is walkable',
    walkableAt(spawn.pos.x, spawn.pos.z),
    `${spawn.type}/${spawn.floor} at ${spawn.pos.x},${spawn.pos.z}`,
  );

  // S2: the chosen spawn room is the nearest walkable ground-floor room to
  // level.spawnPoints[0], the same reference insideSpawn() uses.
  const walkableGround = ground.filter((r) => walkableAt(r.pos.x, r.pos.z));
  const minD = walkableGround.reduce(
    (m, r) => Math.min(m, Math.hypot(r.pos.x - outside.x, r.pos.z - outside.z)),
    Infinity,
  );
  const spawnDist = Math.hypot(spawn.pos.x - outside.x, spawn.pos.z - outside.z);
  check(
    'S2 spawn distance is the minimum over walkable ground rooms',
    Math.abs(spawnDist - minD) < 1e-9,
    `${outsideSource} at ${outside.x.toFixed(1)},${outside.z.toFixed(1)}; spawn=${spawnDist.toFixed(2)} m, min=${minD.toFixed(2)} m`,
  );

  // S3: the walkable test is unclamped, and the nav grid's origin y is the
  // spawn room's floor height.
  const rawCx = Math.floor((spawn.pos.x - nav.origin.x) / cell);
  const rawCz = Math.floor((spawn.pos.z - nav.origin.z) / cell);
  const rawInBounds =
    rawCx >= 0 && rawCz >= 0 && rawCx < nav.width && rawCz < nav.depth;
  const originNearBase = Math.abs(nav.origin.y - spawn.baseY) <= 0.05;
  check(
    'S3 spawn cell is walkable unclamped and nav origin.y matches baseY',
    rawInBounds && isWalkable(nav, rawCx, rawCz) && originNearBase,
    `cell ${rawCx},${rawCz}; nav.origin.y=${nav.origin.y}, baseY=${spawn.baseY}`,
  );

  // S4: the eye has solid ground beneath it, at standing height.
  const downHit = firstHitDistance(eye, {
    x: eye.x,
    y: eye.y - 2.5,
    z: eye.z,
  });
  check(
    'S4 downward ray hits the floor between 1.0 and 1.71 m',
    downHit >= 1.0 && downHit <= 1.71,
    `hit=${Number.isFinite(downHit) ? downHit.toFixed(2) + ' m' : 'none'}`,
  );

  // L1: the opening sightline has depth.
  check(
    'L1 best reach is at least 3.0 m',
    best.reach >= 3.0,
    `reach=${best.reach.toFixed(1)} m at yaw ${bestYawDeg}`,
  );

  // L2: the far end of the opening sightline lies inside the building. (A
  // corridor or wall band at the far end is fine — the sightline travelled
  // through the house; leaving the building through glass is the defect
  // AC-010 exists to exclude.)
  check(
    'L2 the far end of the opening sightline stays inside the building',
    farX >= level.bounds.min.x &&
      farX <= level.bounds.max.x &&
      farZ >= level.bounds.min.z &&
      farZ <= level.bounds.max.z,
    `${farEnd.x},${farEnd.z}: ${roomAtFarEnd.join(', ') || 'no room (corridor/wall band)'}`,
  );

  // P1: every room has a practical fitting of its own (inspect-levels predicate).
  const roomsWithoutPractical = level.rooms.filter(
    (room) =>
      !level.practicals.some(
        (p) =>
          p.pos.x >= room.rect.minX - 0.6 &&
          p.pos.x <= room.rect.maxX + 0.6 &&
          p.pos.z >= room.rect.minZ - 0.6 &&
          p.pos.z <= room.rect.maxZ + 0.6 &&
          p.pos.y >= room.baseY - 0.5 &&
          p.pos.y <= room.baseY + 3.2,
      ),
  );
  check(
    'P1 every room has a practical light',
    roomsWithoutPractical.length === 0,
    roomsWithoutPractical.map((r) => r.name).join(', ') ||
      `${level.rooms.length} rooms lit`,
  );

  // T1: every room holds something the ghost can throw, on its own storey.
  const roomsWithoutThrowable = level.rooms.filter(
    (room) =>
      !level.props.some(
        (prop) =>
          THROWABLE.has(prop.kind) &&
          prop.pos.x >= room.rect.minX &&
          prop.pos.x <= room.rect.maxX &&
          prop.pos.z >= room.rect.minZ &&
          prop.pos.z <= room.rect.maxZ &&
          Math.round((prop.pos.y - 1.0) / FLOOR_HEIGHT) === room.floor,
      ),
  );
  check(
    'T1 every room holds a throwable on its own storey',
    roomsWithoutThrowable.length === 0,
    roomsWithoutThrowable.map((r) => r.name).join(', ') ||
      `${level.rooms.length} rooms stocked`,
  );

  // A1: every room is dressed as a place, not left as an empty box: besides
  // its ceiling lamp and any wall picture it holds at least two kinds of
  // furniture (bed, sofa, cooker, shelves, ...).
  const bareRooms = level.rooms.filter((room) => {
    const kinds = new Set(
      level.props
        .filter(
          (prop) =>
            prop.pos.x >= room.rect.minX &&
            prop.pos.x <= room.rect.maxX &&
            prop.pos.z >= room.rect.minZ &&
            prop.pos.z <= room.rect.maxZ &&
            Math.round((prop.pos.y - 1.0) / FLOOR_HEIGHT) === room.floor &&
            prop.kind !== 'ceiling_lamp' &&
            prop.kind !== 'picture',
        )
        .map((prop) => prop.kind),
    );
    return kinds.size < 2;
  });
  check(
    'A1 every room holds at least two kinds of furnishing besides its lamp and picture',
    bareRooms.length === 0,
    bareRooms.map((r) => r.name).join(', ') || `${level.rooms.length} rooms furnished`,
  );

  /* ------------------------------------------------- furniture drop counts */

  // F1-F3: the building carries the generator's furniture-drop counters.
  const KNOWN_DROP_REASONS = [
    'unknown-kind',
    'density',
    'oversized',
    'doorway',
    'overlap',
  ] as const;
  const propDrops = level.propDrops;
  check(
    'F1 generated level carries propDrops',
    propDrops !== undefined,
    propDrops === undefined ? 'propDrops missing' : 'present',
  );
  const dropCounts: Record<string, number> = propDrops
    ? Object.fromEntries(Object.entries(propDrops))
    : {};
  const unknownDropKeys = Object.keys(dropCounts).filter(
    (k) => !(KNOWN_DROP_REASONS as readonly string[]).includes(k),
  );
  const missingDropKeys = KNOWN_DROP_REASONS.filter((k) => !(k in dropCounts));
  check(
    'F2 propDrops keys are known reasons',
    unknownDropKeys.length === 0 && missingDropKeys.length === 0,
    `unknown=[${unknownDropKeys.join(', ')}] missing=[${missingDropKeys.join(', ')}]`,
  );
  const dropSum = KNOWN_DROP_REASONS.reduce((sum, k) => sum + (dropCounts[k] ?? 0), 0);
  const dropTotal = Object.values(dropCounts).reduce((a, b) => a + b, 0);
  const dropValuesValid = Object.values(dropCounts).every(
    (n) => Number.isInteger(n) && n >= 0,
  );
  check(
    'F3 propDrops total equals the sum of its reasons',
    dropValuesValid && dropSum === dropTotal,
    `total=${dropTotal} sum=${dropSum}`,
  );

  /* -------------------------------------------------- navigation and doors */

  const DOOR_REACH = 1.1;

  function doorsOf(doors: DoorDef[], room: PlacedRoom): DoorDef[] {
    return doors.filter(
      (d) =>
        d.pos.x >= room.rect.minX - 0.45 &&
        d.pos.x <= room.rect.maxX + 0.45 &&
        d.pos.z >= room.rect.minZ - 0.45 &&
        d.pos.z <= room.rect.maxZ + 0.45 &&
        Math.abs(d.pos.y - room.baseY) < 1.5,
    );
  }

  function firstTouch(path: Array<{ x: number; z: number }>, door: DoorDef): number {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      const t = Math.max(
        0,
        Math.min(1, ((door.pos.x - a.x) * dx + (door.pos.z - a.z) * dz) / (len * len)),
      );
      const cx = a.x + dx * t;
      const cz = a.z + dz * t;
      if (Math.hypot(door.pos.x - cx, door.pos.z - cz) <= DOOR_REACH) return i;
    }
    return -1;
  }

  function runsThrough(path: Array<{ x: number; z: number }>, door: DoorDef): boolean {
    return firstTouch(path, door) >= 0;
  }

  function standingIn(
    levelData: LevelData,
    room: PlacedRoom,
  ): { x: number; z: number } | null {
    const grid = getFloorNavGrid(levelData.nav, room.floor);
    const walk = (x: number, z: number): boolean => {
      const cx = Math.floor((x - grid.origin.x) / grid.cell);
      const cz = Math.floor((z - grid.origin.z) / grid.cell);
      if (cx < 0 || cz < 0 || cx >= grid.width || cz >= grid.depth) return false;
      return grid.walkable[cz * grid.width + cx] === 1;
    };
    if (walk(room.pos.x, room.pos.z)) return { x: room.pos.x, z: room.pos.z };
    for (let r = 0.5; r < 6; r += 0.5) {
      for (let a = 0; a < 12; a++) {
        const angle = (a / 12) * Math.PI * 2;
        const x = room.pos.x + Math.sin(angle) * r;
        const z = room.pos.z + Math.cos(angle) * r;
        if (walk(x, z)) return { x, z };
      }
    }
    return null;
  }

  const standing = new Map<string, { x: number; z: number } | null>();
  for (const room of level.rooms) standing.set(room.id, standingIn(level, room));

  // R1: every room has somewhere a player can stand.
  const roomsWithoutStanding = level.rooms.filter((r) => standing.get(r.id) === null);
  check(
    'R1 every room has a walkable standing spot',
    roomsWithoutStanding.length === 0,
    roomsWithoutStanding.map((r) => r.name).join(', ') || `${level.rooms.length} rooms`,
  );

  // R2: every room is reachable on foot from the spawn.
  const spawnSpot = standing.get(spawn.id) ?? { x: spawn.pos.x, z: spawn.pos.z };
  const paths = new Map<string, { x: number; z: number }[] | null>();
  for (const room of level.rooms) {
    const spot = standing.get(room.id);
    paths.set(
      room.id,
      spot
        ? findPath(
            level.nav,
            { x: spawnSpot.x, y: spawn.baseY, z: spawnSpot.z },
            { x: spot.x, y: room.baseY, z: spot.z },
          )
        : null,
    );
  }
  const unreachable = level.rooms.filter((r) => !paths.get(r.id));
  check(
    'R2 every room is reachable from the spawn',
    unreachable.length === 0,
    unreachable.map((r) => r.name).join(', ') || `${level.rooms.length} rooms`,
  );

  // D1: every room has at least one door.
  const doorless = level.rooms.filter((r) => doorsOf(level.doors, r).length === 0);
  check(
    'D1 every room has a door',
    doorless.length === 0,
    doorless.map((r) => r.name).join(', ') || `${level.doors.length} doors`,
  );

  // D2: the path from the spawn to a room goes through that room's door.
  const doorsMissed: string[] = [];
  for (const room of level.rooms) {
    if (room.id === spawn.id) continue;
    const path = paths.get(room.id);
    if (!path) {
      doorsMissed.push(`${room.name} (no path)`);
      continue;
    }
    const roomDoors = doorsOf(level.doors, room);
    if (!roomDoors.some((d) => runsThrough(path, d))) doorsMissed.push(room.name);
  }
  check(
    'D2 the path from the spawn crosses each room door',
    doorsMissed.length === 0,
    doorsMissed.join(', ') || `${level.rooms.length - 1} rooms`,
  );

  /* --------------------------------------------------- room identity */

  // The signature props each high-traffic archetype has to show in torchlight,
  // by building style. A room is a place a player can name out loud when its
  // signature kinds are there in every map and on every seed.
  const SIGNATURES: Record<string, (style: MapSpec['buildingStyle']) => string[]> = {
    bedroom: () => ['bed'],
    // armchair: the rug used to claim the centre and drop it every time
    // (dressing audit, round 8); the floor-covering exemption restored it.
    master_bedroom: () => ['bed', 'armchair'],
    living_room: () => ['sofa', 'side_table', 'coffee_table', 'armchair'],
    kitchen: () => ['stove', 'counter', 'dining_table', 'chair'],
    bathroom: (style) =>
      style === 'prison' || style === 'school' || style === 'hospital'
        ? ['mirror']
        : ['bathtub', 'mirror'],
    classroom: () => ['blackboard', 'desk'],
    hallway: () => ['runner'],
    foyer: () => ['coat_stand', 'bench'],
    basement: () => ['shelf', 'barrel'],
    attic: () => ['shelf', 'barrel'],
    storage: () => ['shelf', 'barrel'],
  };
  // The colliding props this round added or moved (bench is newly placed in
  // the foyer): every doorway has to stay 0.85 m clear of their footprint in
  // XZ. Pre-existing furniture is held to the generator's own doorway rule.
  const SIGNATURE_DOOR_KINDS = new Set([
    'side_table',
    'counter',
    'coat_stand',
    'bench',
    'barrel',
    // Restored by the round-8 dressing fixes: they must still respect the
    // doorway rule now that they actually survive placement.
    'coffee_table',
    'armchair',
    'dining_table',
    'chair',
  ]);
  const sigStats: Record<
    string,
    {
      rooms: number;
      kinds: Record<string, number>;
      missing: number;
      failures: string[];
    }
  > = {};
  const doorStats = { checked: 0, min: Infinity, failures: [] as string[] };

  /* ----------------------------------------------------------- the van */

  // Every map at several seeds carries the parked investigator van at its
  // vanSpawn: real geometry, flat materials, van-like size, grounded, nose
  // pointed away from the building and beyond the walls and walkable grid.
  const VAN_SEEDS = [20251214, 987654321, 424242];
  const VAN_TRI_BUDGET = 3000;
  const VAN_MESH_PARTS = ['body', 'trim', 'glass', 'lamps', 'pad'];
  let vansChecked = 0;
  for (const mapSpec of MAP_SPECS) {
    for (const vanSeed of VAN_SEEDS) {
      const label = `VAN [${mapSpec.id}/${vanSeed}]`;
      const lv = generateLevel(mapSpec, vanSeed);
      const van = lv.group.getObjectByName('level:van');
      const problems: string[] = [];
      let detail = '';
      if (!van) {
        problems.push('no level:van in the level group');
      } else {
        van.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        const byName = new Map<string, THREE.Mesh>();
        van.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            meshes.push(obj as THREE.Mesh);
            byName.set(obj.name, obj as THREE.Mesh);
          }
        });
        // One mesh per material: body, trim, glass, lamps and the contact pad.
        const missingParts = VAN_MESH_PARTS.filter(
          (p) => !byName.has(`level:van:${p}`),
        );
        if (meshes.length !== VAN_MESH_PARTS.length || missingParts.length > 0) {
          problems.push(
            `${meshes.length} meshes (need ${VAN_MESH_PARTS.join('/')}; missing ${missingParts.join(',') || 'none'})`,
          );
        }
        // Flat standard materials, no external textures, and paint / rubber /
        // glass / lamps / pad stay separate and readable apart at night.
        const matOf = (part: string): THREE.MeshStandardMaterial | undefined =>
          byName.get(`level:van:${part}`)?.material as
            THREE.MeshStandardMaterial | undefined;
        for (const mesh of meshes) {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat.type !== 'MeshStandardMaterial') {
            problems.push(`${mesh.name} material ${mat.type}`);
          }
          if (mat.map || mat.normalMap || mat.roughnessMap || mat.aoMap) {
            problems.push(`${mesh.name} carries a texture`);
          }
        }
        {
          const paint = matOf('body');
          const trimMat = matOf('trim');
          const glassMat = matOf('glass');
          const lampMat = matOf('lamps');
          const padMat = matOf('pad');
          const lum = (m: THREE.MeshStandardMaterial): number =>
            0.2126 * m.color.r + 0.7152 * m.color.g + 0.0722 * m.color.b;
          if (paint && trimMat) {
            const tc = byName.get('level:van:trim')?.geometry.getAttribute('color');
            let trimSum = 0;
            if (tc) {
              for (let i = 0; i < tc.count; i++) {
                trimSum +=
                  0.2126 * tc.getX(i) + 0.7152 * tc.getY(i) + 0.0722 * tc.getZ(i);
              }
            }
            const trimMean = tc && tc.count > 0 ? trimSum / tc.count : 1;
            if (!(lum(paint) >= 0.2 && lum(paint) - trimMean >= 0.12)) {
              problems.push(
                `paint/trim too close (paint lum ${lum(paint).toFixed(2)}, trim mean ${trimMean.toFixed(2)})`,
              );
            }
            if (trimMat.vertexColors !== true) {
              problems.push('trim material is not vertex-tinted');
            }
            if (!(trimMat.roughness > paint.roughness)) {
              problems.push('trim is not rougher than paint');
            }
          }
          if (glassMat && !(glassMat.roughness <= 0.15 && glassMat.metalness >= 0.3)) {
            problems.push(
              `glass not glossy (roughness ${glassMat.roughness}, metalness ${glassMat.metalness})`,
            );
          }
          if (lampMat) {
            const e = lampMat.emissive;
            if (lampMat.vertexColors !== true || e.r + e.g + e.b <= 0) {
              problems.push('lamps lack vertex colour or emissive haze');
            }
          }
          if (padMat) {
            if (
              padMat.vertexColors !== true ||
              !(padMat.roughness >= 0.9) ||
              !(padMat.metalness <= 0.05)
            ) {
              problems.push(
                `pad material not matte vertex-coloured (roughness ${padMat.roughness}, metalness ${padMat.metalness})`,
              );
            }
          }
        }
        // World bounds (grounding, position) and local bounds (proportions).
        // The contact pad is ground dressing, so it is measured separately and
        // does not stretch the vehicle's own proportions.
        const padMesh = byName.get('level:van:pad');
        const vehicleMeshes = meshes.filter((m) => m !== padMesh);
        const world = new THREE.Box3().setFromObject(van);
        const vehicleWorld = new THREE.Box3();
        for (const mesh of vehicleMeshes) vehicleWorld.expandByObject(mesh);
        const localBox = new THREE.Box3();
        const p = new THREE.Vector3();
        let tris = 0;
        let nonFinite = 0;
        for (const mesh of meshes) {
          const posAttr = mesh.geometry.getAttribute('position');
          for (const name of ['position', 'normal', 'uv', 'color']) {
            const attr = mesh.geometry.getAttribute(name);
            if (!attr) continue;
            for (let i = 0; i < attr.array.length; i++) {
              if (!Number.isFinite(attr.array[i] as number)) nonFinite++;
            }
          }
          // Child meshes carry no transform of their own, so their vertex
          // positions are already in the van group's local space.
          if (mesh !== padMesh) {
            for (let i = 0; i < posAttr.count; i++) {
              p.fromBufferAttribute(posAttr, i);
              localBox.expandByPoint(p);
            }
          }
          tris += mesh.geometry.index
            ? mesh.geometry.index.count / 3
            : posAttr.count / 3;
        }
        if (nonFinite > 0) problems.push(`${nonFinite} non-finite attribute values`);
        if (tris < 100 || tris > VAN_TRI_BUDGET) {
          problems.push(`${tris} triangles (budget ${VAN_TRI_BUDGET})`);
        }
        // Grounded at vanSpawn: the tyres touch the van datum, the pad sits
        // VAN_PAD.y below it (1 cm above the exterior ground plane, which lies
        // 5 cm below the floor datum) and its AO gradient runs from near-black
        // under the body to lighter gravel at the rim.
        const groundY = lv.vanSpawn.y;
        if (Math.abs(vehicleWorld.min.y - groundY) > 0.02) {
          problems.push(
            `tyres at y=${vehicleWorld.min.y.toFixed(3)}, ground y=${groundY}`,
          );
        }
        {
          const padBox = padMesh ? new THREE.Box3().setFromObject(padMesh) : null;
          if (!padBox) {
            problems.push('no contact pad');
          } else {
            if (Math.abs(padBox.min.y - (groundY + VAN_PAD.y)) > 0.005) {
              problems.push(
                `pad at y=${padBox.min.y.toFixed(3)}, expected ${(groundY + VAN_PAD.y).toFixed(3)}`,
              );
            }
            const ext = lv.group.getObjectByName('level:exterior:ground');
            if (!ext) {
              problems.push('no level:exterior:ground to seat the pad on');
            } else {
              const surfaceY = new THREE.Box3().setFromObject(ext).min.y;
              const gap = padBox.min.y - surfaceY;
              if (gap < -0.005 || gap > 0.03) {
                problems.push(
                  `pad bottom ${padBox.min.y.toFixed(3)} vs exterior ground ${surfaceY.toFixed(3)} (gap ${gap.toFixed(3)}, need 0..0.03 above)`,
                );
              }
              if (
                padBox.max.x - padBox.min.x < VAN_SIZE.width + 1.0 ||
                padBox.max.z - padBox.min.z < VAN_SIZE.length + 1.0
              ) {
                problems.push(
                  `pad ${(padBox.max.x - padBox.min.x).toFixed(2)}x${(padBox.max.z - padBox.min.z).toFixed(2)} too small around the van`,
                );
              }
              const col = padMesh.geometry.getAttribute('color');
              if (!col) {
                problems.push('pad has no vertex colours');
              } else {
                let darkest = 1;
                let lightest = 0;
                for (let i = 0; i < col.count; i++) {
                  const l =
                    0.2126 * col.getX(i) + 0.7152 * col.getY(i) + 0.0722 * col.getZ(i);
                  darkest = Math.min(darkest, l);
                  lightest = Math.max(lightest, l);
                }
                if (!(darkest < 0.02 && lightest > 0.02 && lightest > darkest * 3)) {
                  problems.push(
                    `pad AO gradient weak (darkest ${darkest.toFixed(3)}, lightest ${lightest.toFixed(3)})`,
                  );
                }
              }
            }
          }
        }
        // Four wheels: each corner of the wheelbase carries a ground-touching
        // tyre, a hub face proud of it, and an arch flare over the top half.
        let wheelsFound = 0;
        {
          const trimMesh = byName.get('level:van:trim');
          const pos = trimMesh?.geometry.getAttribute('position');
          if (!trimMesh || !pos) {
            problems.push('no trim mesh to carry the wheels');
          } else {
            const found: string[] = [];
            for (const side of [-1, 1]) {
              for (const axle of VAN_WHEEL.axles) {
                let tyreVerts = 0;
                let tyreLow = Infinity;
                let hubVerts = 0;
                for (let i = 0; i < pos.count; i++) {
                  const dx = pos.getX(i) * side;
                  if (dx < 0.69 || dx > 0.999) continue;
                  const y = pos.getY(i);
                  const z = pos.getZ(i);
                  const r = Math.hypot(y - VAN_WHEEL.radius, z - axle);
                  if (r <= VAN_WHEEL.radius + 0.02) {
                    tyreVerts++;
                    tyreLow = Math.min(tyreLow, y);
                  }
                  if (dx >= 0.975 && r <= 0.24) hubVerts++;
                }
                if (tyreVerts >= 24 && tyreLow <= 0.02 && hubVerts >= 8) {
                  found.push(`${side < 0 ? 'L' : 'R'}@${axle}`);
                }
              }
            }
            wheelsFound = found.length;
            if (found.length !== VAN_WHEEL.count) {
              problems.push(
                `${found.length} wheels grounded with hubs (need ${VAN_WHEEL.count}: ${found.join(' ') || 'none'})`,
              );
            }
          }
        }
        const centre = vehicleWorld.getCenter(new THREE.Vector3());
        if (
          Math.abs(centre.x - lv.vanSpawn.x) > 0.05 ||
          Math.abs(centre.z - lv.vanSpawn.z) > 0.05
        ) {
          problems.push(
            `centre ${centre.x.toFixed(2)},${centre.z.toFixed(2)} != vanSpawn ${lv.vanSpawn.x.toFixed(2)},${lv.vanSpawn.z.toFixed(2)}`,
          );
        }
        // Van-like proportions: length ~4.6, width ~1.9-2.0, height ~2.1.
        const size = localBox.getSize(new THREE.Vector3());
        const length = Math.max(size.x, size.z);
        const width = Math.min(size.x, size.z);
        const height = size.y;
        if (
          length < 4.4 ||
          length > 4.8 ||
          width < 1.8 ||
          width > 2.0 ||
          height < 2.0 ||
          height > 2.2 ||
          !(length > width) ||
          !(length > height) ||
          !(height >= width - 0.05)
        ) {
          problems.push(
            `proportions ${length.toFixed(2)}x${width.toFixed(2)}x${height.toFixed(2)} (LxWxH)`,
          );
        }
        // Faces away from the nearest ground-floor room.
        let nearestRoom: PlacedRoom | undefined;
        let nearestD = Infinity;
        for (const room of lv.rooms) {
          if (room.floor !== 0) continue;
          const d = Math.hypot(lv.vanSpawn.x - room.pos.x, lv.vanSpawn.z - room.pos.z);
          if (d < nearestD) {
            nearestD = d;
            nearestRoom = room;
          }
        }
        const yaw = van.rotation.y;
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        if (nearestRoom) {
          const ax = (lv.vanSpawn.x - nearestRoom.pos.x) / nearestD;
          const az = (lv.vanSpawn.z - nearestRoom.pos.z) / nearestD;
          const dot = fx * ax + fz * az;
          if (dot < 0.5) {
            problems.push(`nose not facing away from room (dot ${dot.toFixed(2)})`);
          }
        }
        // The van footprint as an oriented rectangle; local bounds are width
        // on X and length on Z because the mesh is built nose towards -Z.
        const halfX = width / 2;
        const halfZ = length / 2;
        const cs = Math.cos(yaw);
        const sn = Math.sin(yaw);
        const localX = (dx: number, dz: number): number => dx * cs - dz * sn;
        const localZ = (dx: number, dz: number): number => dx * sn + dz * cs;

        // Locate the van's own collider, if its footprint reaches building
        // space; it must match the footprint and the van's yaw.
        const vanCollider = lv.colliders.find(
          (c) =>
            c.surface === 'metal' &&
            Math.abs(c.pos.x - lv.vanSpawn.x) < 0.05 &&
            Math.abs(c.pos.z - lv.vanSpawn.z) < 0.05 &&
            c.pos.y > groundY &&
            c.pos.y < groundY + 3 &&
            c.half.z > 2,
        );
        if (vanCollider) {
          const halfOk =
            Math.abs(vanCollider.half.x - halfX) < 0.05 &&
            Math.abs(vanCollider.half.z - halfZ) < 0.05 &&
            Math.abs(vanCollider.half.y - height / 2) < 0.08;
          const yOk = Math.abs(vanCollider.pos.y - (groundY + height / 2)) < 0.08;
          const yawOk =
            Math.abs(
              Math.atan2(
                Math.sin(vanCollider.rotY - yaw),
                Math.cos(vanCollider.rotY - yaw),
              ),
            ) < 0.01;
          if (!halfOk || !yOk || !yawOk) {
            problems.push(
              `van collider mismatch half ${vanCollider.half.x.toFixed(2)},${vanCollider.half.y.toFixed(2)},${vanCollider.half.z.toFixed(2)} posY ${vanCollider.pos.y.toFixed(2)} rot ${vanCollider.rotY.toFixed(2)} vs yaw ${yaw.toFixed(2)}`,
            );
          }
        }
        // Any other collider overlapping the van means the footprint reaches
        // building space and so must carry the van's own collider.
        let otherOverlap = false;
        for (const c of lv.colliders) {
          if (c === vanCollider) continue;
          const co = Math.abs(Math.cos(c.rotY));
          const si = Math.abs(Math.sin(c.rotY));
          const ex = c.half.x * co + c.half.z * si;
          const ez = c.half.x * si + c.half.z * co;
          const overlapX =
            c.pos.x + ex > vehicleWorld.min.x + 0.001 &&
            c.pos.x - ex < vehicleWorld.max.x - 0.001;
          const overlapY =
            c.pos.y + c.half.y > vehicleWorld.min.y + 0.001 &&
            c.pos.y - c.half.y < vehicleWorld.max.y - 0.001;
          const overlapZ =
            c.pos.z + ez > vehicleWorld.min.z + 0.001 &&
            c.pos.z - ez < vehicleWorld.max.z - 0.001;
          if (overlapX && overlapY && overlapZ) {
            otherOverlap = true;
            break;
          }
        }
        if (otherOverlap && !vanCollider) {
          problems.push('footprint overlaps building colliders without a van collider');
        }

        // The navigation grid must never walk through the van: no walkable
        // ground-floor nav cell centre may lie inside its footprint.
        const g = lv.nav;
        const walkThrough: string[] = [];
        for (let cz = 0; cz < g.depth && walkThrough.length === 0; cz++) {
          for (let cx = 0; cx < g.width; cx++) {
            if (!isWalkable(g, cx, cz)) continue;
            const wx = g.origin.x + (cx + 0.5) * g.cell;
            const wz = g.origin.z + (cz + 0.5) * g.cell;
            const lx = localX(wx - lv.vanSpawn.x, wz - lv.vanSpawn.z);
            const lz = localZ(wx - lv.vanSpawn.x, wz - lv.vanSpawn.z);
            if (Math.abs(lx) < halfX && Math.abs(lz) < halfZ) {
              walkThrough.push(`${cx},${cz}`);
              break;
            }
          }
        }
        if (walkThrough.length > 0) {
          problems.push(`nav cell inside van footprint ${walkThrough[0]}`);
        }

        // Footprint corners and centre never inside a ground-floor room rect
        // (upper storeys may overhang; only the van's own band is checked).
        for (const [lx, lz] of [
          [-halfX, -halfZ],
          [halfX, -halfZ],
          [halfX, halfZ],
          [-halfX, halfZ],
          [0, 0],
        ]) {
          const wx = lv.vanSpawn.x + lx * cs + lz * sn;
          const wz = lv.vanSpawn.z - lx * sn + lz * cs;
          for (const room of lv.rooms) {
            if (room.floor !== 0) continue;
            if (
              wx >= room.rect.minX &&
              wx <= room.rect.maxX &&
              wz >= room.rect.minZ &&
              wz <= room.rect.maxZ
            ) {
              problems.push(`footprint inside room ${room.name}`);
            }
          }
        }
        detail =
          `${meshes.length} meshes, ${Math.round(tris)} tris, ` +
          `${length.toFixed(2)}x${width.toFixed(2)}x${height.toFixed(2)} m, ` +
          `${wheelsFound} wheels at y=${vehicleWorld.min.y.toFixed(3)}, ` +
          `pad y=${padMesh ? new THREE.Box3().setFromObject(padMesh).min.y.toFixed(3) : 'none'} ` +
          `(vanSpawn ${groundY}), ` +
          `yaw=${((yaw * 180) / Math.PI).toFixed(0)} deg, ` +
          `collider ${vanCollider ? 'yes' : 'no'}`;
      }
      vansChecked++;
      check(
        `${label} van at vanSpawn, finite, wheeled, grounded, van-shaped, in budget`,
        problems.length === 0,
        problems.length ? problems.join('; ') : detail,
      );

      for (const room of lv.rooms) {
        const req = SIGNATURES[room.type];
        if (!req) continue;
        const roomProps = lv.props.filter(
          (p) =>
            p.pos.x >= room.rect.minX &&
            p.pos.x <= room.rect.maxX &&
            p.pos.z >= room.rect.minZ &&
            p.pos.z <= room.rect.maxZ &&
            Math.round((p.pos.y - 1.0) / FLOOR_HEIGHT) === room.floor,
        );
        const stat = (sigStats[room.type] ??= {
          rooms: 0,
          kinds: {},
          missing: 0,
          failures: [],
        });
        stat.rooms++;
        for (const p of roomProps) {
          stat.kinds[p.kind] = (stat.kinds[p.kind] ?? 0) + 1;
        }
        const roomKinds = new Set(roomProps.map((p) => p.kind));
        for (const kind of req(mapSpec.buildingStyle)) {
          if (roomKinds.has(kind)) continue;
          stat.missing++;
          if (stat.failures.length < 6) {
            stat.failures.push(
              `${mapSpec.id}/${vanSeed} ${room.type}#${room.floor} ${room.size.x}x${room.size.z} missing ${kind}`,
            );
          }
        }
        const roomDoors = doorsOf(lv.doors, room);
        for (const p of roomProps) {
          if (!SIGNATURE_DOOR_KINDS.has(p.kind)) continue;
          const model = buildProp(p.kind);
          if (!model || !model.collide || model.throwable) continue;
          const cos = Math.abs(Math.cos(p.rotY));
          const sin = Math.abs(Math.sin(p.rotY));
          const hx = (cos * model.half.x + sin * model.half.z) * p.scale;
          const hz = (sin * model.half.x + cos * model.half.z) * p.scale;
          for (const door of roomDoors) {
            const dx =
              door.pos.x - Math.max(p.pos.x - hx, Math.min(door.pos.x, p.pos.x + hx));
            const dz =
              door.pos.z - Math.max(p.pos.z - hz, Math.min(door.pos.z, p.pos.z + hz));
            const gap = Math.hypot(dx, dz);
            doorStats.checked++;
            doorStats.min = Math.min(doorStats.min, gap);
            if (gap < 0.85 - 1e-6) {
              doorStats.failures.push(
                `${mapSpec.id}/${vanSeed} ${p.kind} in ${room.type}#${room.floor} ${gap.toFixed(2)} m from a door`,
              );
            }
          }
        }
      }
    }
  }
  check(
    'VAN every map at three seeds was checked',
    vansChecked === MAP_SPECS.length * VAN_SEEDS.length,
    `${vansChecked} map-seed combinations`,
  );

  const sigTypes = Object.keys(SIGNATURES);
  const sigRooms = sigTypes.reduce((n, t) => n + (sigStats[t]?.rooms ?? 0), 0);
  const sigMissing = sigTypes.reduce((n, t) => n + (sigStats[t]?.missing ?? 0), 0);
  const sigFailures = sigTypes.flatMap((t) => sigStats[t]?.failures ?? []);
  const sigUnused = sigTypes.filter((t) => (sigStats[t]?.rooms ?? 0) === 0);
  check(
    'SIG every room of the signature archetypes carries its required props',
    sigRooms > 0 && sigMissing === 0,
    sigMissing === 0
      ? `${sigRooms} rooms across ${sigTypes.length} archetypes` +
          (sigUnused.length > 0 ? `, unused: ${sigUnused.join(', ')}` : '')
      : `${sigMissing} missing: ${sigFailures.slice(0, 8).join('; ')}`,
  );
  check(
    'SIG-D new colliding signature props leave every doorway 0.85 m clear',
    doorStats.checked > 0 && doorStats.failures.length === 0,
    doorStats.failures.length === 0
      ? `${doorStats.checked} door-prop pairs, min gap ${doorStats.min.toFixed(2)} m`
      : doorStats.failures.slice(0, 8).join('; '),
  );

  /* ------------------------------------------------------------ exterior */

  // The grounds the van and the windows look out on: every map at the same
  // three seeds carries the exterior group, finite and inside its budget, the
  // props clear of the building and its walkable cells, and the path joining
  // the van to the entrance front door. Ground is terrain 5 cm below the
  // floor, not a prop, so it is exempt from the outside-bounds test.
  const EXT_TRI_BUDGET = 15_000;
  const EXT_DRAW_BUDGET = 12;
  const EXT_MESHES = ['ground', 'path', 'wood', 'foliage', 'window'];
  let exteriorsChecked = 0;
  let missingFrontDoors = 0;
  for (const mapSpec of MAP_SPECS) {
    for (const extSeed of VAN_SEEDS) {
      const label = `EXT [${mapSpec.id}/${extSeed}]`;
      const lv = generateLevel(mapSpec, extSeed);
      const ext = lv.group.getObjectByName('level:exterior');
      const problems: string[] = [];
      let doorDetail = '';
      if (!ext) {
        problems.push('no level:exterior in the level group');
      } else {
        lv.group.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        let lights = 0;
        ext.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
          if ((obj as THREE.Light).isLight) lights++;
        });
        if (meshes.length === 0) problems.push('exterior has no meshes');
        if (meshes.length > EXT_DRAW_BUDGET) {
          problems.push(`${meshes.length} meshes (budget ${EXT_DRAW_BUDGET})`);
        }
        if (lights > 0) problems.push(`${lights} light(s) added by exterior`);
        for (const name of EXT_MESHES) {
          if (!meshes.some((m) => m.name === `level:exterior:${name}`)) {
            problems.push(`no level:exterior:${name} mesh`);
          }
        }
        const pathMesh = meshes.find((m) => m.name === 'level:exterior:path');
        const groundMesh = meshes.find((m) => m.name === 'level:exterior:ground');
        const windowMesh = meshes.find((m) => m.name === 'level:exterior:window');
        if (windowMesh) {
          const wm = windowMesh.material as THREE.MeshStandardMaterial;
          if (
            !wm.emissive ||
            wm.emissive.getHex() === 0 ||
            !(wm.emissiveIntensity > 0)
          ) {
            problems.push('neighbour window material is not emissive');
          }
        }
        const navWalkable = (x: number, z: number): boolean => {
          const cx = Math.floor((x - lv.nav.origin.x) / lv.nav.cell);
          const cz = Math.floor((z - lv.nav.origin.z) / lv.nav.cell);
          return isWalkable(lv.nav, cx, cz);
        };
        let tris = 0;
        let nonFinite = 0;
        const p = new THREE.Vector3();
        let pathVertices = 0;
        let propWalkableHits = 0;

        // The entrance room is the ground room reaching furthest to -Z; its
        // front door is cut in that room's -Z wall by rooms.ts.
        let entranceRoom: PlacedRoom | undefined;
        for (const room of lv.rooms) {
          if (room.floor !== 0) continue;
          if (!entranceRoom || room.rect.minZ < entranceRoom.rect.minZ) {
            entranceRoom = room;
          }
        }
        const baseY = entranceRoom?.baseY ?? 0;
        // Ground-floor footprint: the ground rooms plus their wall thickness.
        let footMinX = Infinity;
        let footMaxX = -Infinity;
        let footMinZ = Infinity;
        let footMaxZ = -Infinity;
        for (const room of lv.rooms) {
          if (room.floor !== 0) continue;
          footMinX = Math.min(footMinX, room.rect.minX - WALL_THICKNESS);
          footMaxX = Math.max(footMaxX, room.rect.maxX + WALL_THICKNESS);
          footMinZ = Math.min(footMinZ, room.rect.minZ - WALL_THICKNESS);
          footMaxZ = Math.max(footMaxZ, room.rect.maxZ + WALL_THICKNESS);
        }
        let frontDoor: DoorDef | undefined;
        let intendedDoor = { x: lv.vanSpawn.x, z: footMinZ };
        if (entranceRoom) {
          let bestDx = Infinity;
          for (const d of lv.doors) {
            if (Math.abs(d.pos.y - entranceRoom.baseY) > 0.5) continue;
            if (Math.abs(d.pos.z - entranceRoom.rect.minZ) > 0.25) continue;
            if (d.pos.x < entranceRoom.rect.minX) continue;
            if (d.pos.x > entranceRoom.rect.maxX) continue;
            const dx = Math.abs(d.pos.x - entranceRoom.pos.x);
            if (dx >= bestDx) continue;
            bestDx = dx;
            frontDoor = d;
          }
          // The wall midpoint where rooms.ts cuts the front door. It can be
          // dropped upstream when a corridor sits in front of the room.
          const rect = entranceRoom.rect;
          const gx0 = Math.round(rect.minX / CELL);
          const gx1 = Math.round(rect.maxX / CELL) - 1;
          const wallMidX =
            gx1 >= gx0
              ? (Math.floor((gx0 + gx1) / 2) + 0.5) * CELL
              : entranceRoom.pos.x;
          intendedDoor = frontDoor
            ? { x: frontDoor.pos.x, z: frontDoor.pos.z }
            : { x: wallMidX, z: rect.minZ };
        }

        for (const mesh of meshes) {
          const posAttr = mesh.geometry.getAttribute('position');
          for (const name of ['position', 'normal', 'uv', 'color']) {
            const attr = mesh.geometry.getAttribute(name);
            if (!attr) {
              problems.push(`${mesh.name} has no ${name}`);
              continue;
            }
            for (let i = 0; i < attr.array.length; i++) {
              if (!Number.isFinite(attr.array[i] as number)) nonFinite++;
            }
          }
          tris += mesh.geometry.index
            ? mesh.geometry.index.count / 3
            : posAttr.count / 3;
          if (mesh === pathMesh) pathVertices += posAttr.count;
          // Terrain lies under the building at 5 cm below the floor; every
          // prop has to clear the room bounds, the rooms and walkable cells.
          // The path is ground dressing too: it legitimately crosses the
          // corridor strip in front of the entrance room on its last metres
          // to reach the front door (it blocks nothing).
          if (mesh === groundMesh || mesh === pathMesh) continue;
          for (let i = 0; i < posAttr.count; i++) {
            p.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
            const inFootprint =
              p.x > footMinX - 0.01 &&
              p.x < footMaxX + 0.01 &&
              p.z > footMinZ - 0.01 &&
              p.z < footMaxZ + 0.01;
            if (inFootprint) {
              problems.push(`${mesh.name} vertex inside building footprint`);
              break;
            }
            let inRoom = '';
            for (const room of lv.rooms) {
              if (room.floor !== 0) continue;
              if (
                p.x > room.rect.minX + 0.01 &&
                p.x < room.rect.maxX - 0.01 &&
                p.z > room.rect.minZ + 0.01 &&
                p.z < room.rect.maxZ - 0.01
              ) {
                inRoom = room.name;
                break;
              }
            }
            if (inRoom) {
              problems.push(`${mesh.name} vertex inside room ${inRoom}`);
              break;
            }
            if (navWalkable(p.x, p.z)) propWalkableHits++;
          }
        }
        if (propWalkableHits > 0) {
          problems.push(`${propWalkableHits} prop vertices on walkable nav cells`);
        }
        if (nonFinite > 0) problems.push(`${nonFinite} non-finite attribute values`);
        if (tris <= 0 || tris > EXT_TRI_BUDGET) {
          problems.push(`${Math.round(tris)} triangles (budget ${EXT_TRI_BUDGET})`);
        }
        // Ground surrounds the building and sits at the ground floor's level.
        if (groundMesh) {
          const gb = new THREE.Box3().setFromObject(groundMesh);
          if (
            gb.min.x > footMinX - 20 ||
            gb.max.x < footMaxX + 20 ||
            gb.min.z > footMinZ - 20 ||
            gb.max.z < footMaxZ + 20
          ) {
            problems.push('exterior ground does not surround the building');
          }
          if (gb.max.y > baseY - 0.04 || gb.min.y < baseY - 0.1) {
            problems.push(
              `ground y ${gb.min.y.toFixed(2)}..${gb.max.y.toFixed(2)} not below baseY ${baseY.toFixed(2)}`,
            );
          }
        }
        // Path from the van spawn to the entrance front: measure the closest
        // point on the ribbon (its triangle edges) to each.
        let pathNearVan = Infinity;
        let pathNearDoor = Infinity;
        if (pathMesh) {
          const segDist = (
            px: number,
            pz: number,
            ax: number,
            az: number,
            bx: number,
            bz: number,
          ): number => {
            const dx = bx - ax;
            const dz = bz - az;
            const len2 = dx * dx + dz * dz;
            const t =
              len2 > 1e-9
                ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2))
                : 0;
            return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
          };
          const pathPos = pathMesh.geometry.getAttribute('position');
          const vtx = (idx: number): { x: number; z: number } => {
            p.fromBufferAttribute(pathPos, idx).applyMatrix4(pathMesh.matrixWorld);
            return { x: p.x, z: p.z };
          };
          for (let i = 0; i + 2 < pathPos.count; i += 3) {
            const a = vtx(i);
            const b = vtx(i + 1);
            const c = vtx(i + 2);
            for (const [q, r] of [
              [a, b],
              [b, c],
              [c, a],
            ]) {
              pathNearVan = Math.min(
                pathNearVan,
                segDist(lv.vanSpawn.x, lv.vanSpawn.z, q.x, q.z, r.x, r.z),
              );
              pathNearDoor = Math.min(
                pathNearDoor,
                segDist(intendedDoor.x, intendedDoor.z, q.x, q.z, r.x, r.z),
              );
            }
          }
          if (pathVertices < 12) problems.push('path has no ribbon geometry');
          if (pathNearVan > 0.25) {
            problems.push(`path starts ${pathNearVan.toFixed(2)} m from vanSpawn`);
          }
          // With a front door the ribbon edge reaches within ~0.4 m of it.
          // Without one (rooms.ts dropped it behind a wrapped corridor) the
          // path must still reach the building's front wall on that column.
          let allowedDoorGap = 1.3;
          if (!frontDoor && entranceRoom) {
            // Frontmost walkable nav cell on the door column: one 0.4 m wall
            // band lies in front of it, which is the layout's outer edge.
            const cx = Math.floor((intendedDoor.x - lv.nav.origin.x) / lv.nav.cell);
            const maxCz = Math.floor(
              (intendedDoor.z - 0.01 - lv.nav.origin.z) / lv.nav.cell,
            );
            let frontEdge = intendedDoor.z;
            for (let cz = 0; cz <= maxCz; cz++) {
              if (isWalkable(lv.nav, cx, cz)) {
                frontEdge = lv.nav.origin.z + cz * lv.nav.cell - 0.4;
                break;
              }
            }
            allowedDoorGap = intendedDoor.z - frontEdge + 1.3;
          }
          if (!entranceRoom) {
            problems.push('no ground-floor entrance room');
          } else if (pathNearDoor > allowedDoorGap) {
            problems.push(
              `path ends ${pathNearDoor.toFixed(2)} m from entrance front ` +
                `(${frontDoor ? 'door' : 'no door generated; wall'} at ` +
                `${intendedDoor.x.toFixed(1)},${intendedDoor.z.toFixed(1)}, ` +
                `allowed ${allowedDoorGap.toFixed(2)} m)`,
            );
          }
          doorDetail = frontDoor
            ? `door ${pathNearDoor.toFixed(2)} m`
            : `front wall, no door ${pathNearDoor.toFixed(2)} m`;
        }
        if (!frontDoor) {
          missingFrontDoors++;
          // A building with no front door is sealed: spawns sit outside and
          // payout delivery at the van can never be reached by walking in.
          // Regression pin (rooms.ts front-doorway indexing, 2026-12-24):
          // bleasdale/sunny_meadows @20251214 shipped exactly this.
          problems.push(
            `sealed building: no door in entrance room ${entranceRoom?.name ?? '?'} front wall`,
          );
          doorDetail = `SEALED ${pathNearDoor.toFixed(2)} m`;
        }
        const detail =
          ext === undefined
            ? ''
            : `${meshes.length} meshes, ${Math.round(tris)} tris, ` +
              `path van ${pathNearVan.toFixed(2)} m / ${doorDetail}`;
        if (ext !== undefined) {
          exteriorsChecked++;
          check(
            `${label} exterior grounds at baseY, finite, in budget, props outside building and nav, path joins van to front door`,
            problems.length === 0,
            problems.length ? problems.join('; ') : detail,
          );
          continue;
        }
      }
      exteriorsChecked++;
      check(
        `${label} exterior grounds at baseY, finite, in budget, props outside building and nav, path joins van to front door`,
        false,
        problems.join('; '),
      );
    }
  }
  check(
    'EXT every map at three seeds was checked',
    exteriorsChecked === MAP_SPECS.length * VAN_SEEDS.length,
    `${exteriorsChecked} map-seed combinations, caps ${EXT_DRAW_BUDGET} meshes / ${EXT_TRI_BUDGET} tris` +
      (missingFrontDoors > 0
        ? `, ${missingFrontDoors} without a generated front door (path ends at the front wall)`
        : ''),
  );
  console.log(
    JSON.stringify(
      {
        props: { total: level.props.length, throwables, kinds: counts.size },
        propDrops: { ...dropCounts, total: dropTotal },
        signatures: Object.fromEntries(
          sigTypes.map((t) => [
            t,
            {
              rooms: sigStats[t]?.rooms ?? 0,
              kinds: sigStats[t]?.kinds ?? {},
              missing: sigStats[t]?.missing ?? 0,
            },
          ]),
        ),
        signatureDoorways: {
          checked: doorStats.checked,
          minGap: Number.isFinite(doorStats.min)
            ? Math.round(doorStats.min * 100) / 100
            : null,
        },
        spawnRoom: {
          type: spawn.type,
          x: spawn.pos.x,
          z: spawn.pos.z,
          size: spawn.size.x + 'x' + spawn.size.z,
          dToSpawn: Math.round(spawnD * 10) / 10,
        },
        spawnPoint: { x: outside.x, y: outside.y, z: outside.z, from: outsideSource },
        eye,
        best: {
          yawDeg: bestYawDeg,
          reach: Math.round(best.reach * 10) / 10,
          align: Math.round(best.align * 100) / 100,
          score: Math.round(best.score * 100) / 100,
        },
        top5: rows.slice(0, 5).map((r) => ({
          yawDeg: Math.round((r.yaw * 180) / Math.PI),
          reach: Math.round(r.reach * 10) / 10,
          align: Math.round(r.align * 100) / 100,
          score: Math.round(r.score * 100) / 100,
        })),
        farEnd,
        roomAtFarEnd,
      },
      null,
      2,
    ),
  );

  // Interior studio pass (CTO round): the ceiling repeat must stay tight
  // enough that no single stain reads as mould, plaster relief must not
  // out-shout the albedo, and dark metal must stay readable in torchlight.
  {
    const ceil = SLOT_SPECS.ceiling;
    const wall = SLOT_SPECS.wall;
    const md = SLOT_SPECS.metalDark;
    const lum = (hex: number): number => {
      const r = ((hex >> 16) & 255) / 255;
      const g = ((hex >> 8) & 255) / 255;
      const b = (hex & 255) / 255;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    check(
      'ceiling texture tiles wide, plaster relief quiet, dark metal readable',
      ceil.tile >= 2.4 &&
        ceil.tile <= 3.2 &&
        ceil.normalScale <= 0.25 &&
        wall.normalScale <= 0.3 &&
        lum(md.color) >= 0.3,
      'ceiling tile ' +
        ceil.tile +
        ' normal ' +
        ceil.normalScale +
        ', wall normal ' +
        wall.normalScale +
        ', metalDark lum ' +
        lum(md.color).toFixed(3),
    );
    const src = readFileSync(
      repoPath('src', 'game', 'level', 'materials.ts'),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    check(
      'material values are the pinned ones (source)',
      src.includes('tile: 2.8') &&
        src.includes('normalScale: 0.08') &&
        src.includes('0x4a5158'),
      'source pin',
    );
  }

  if (failures.length > 0) {
    console.error(failures.length + ' level check(s) failed.');
    process.exitCode = 1;
  } else {
    console.error('Every level check passed.');
  }
}
