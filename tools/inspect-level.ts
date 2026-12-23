import {
  findPath,
  generateLevel,
  getFloorNavGrid,
  isWalkable,
} from '../src/game/level/index.js';
import type { LevelData, PlacedRoom } from '../src/game/level/index.js';
import type { DoorDef } from '../src/game/data/schema.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { FLOOR_HEIGHT } from '../src/game/level/rooms.js';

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

  console.log(
    JSON.stringify(
      {
        props: { total: level.props.length, throwables, kinds: counts.size },
        propDrops: { ...dropCounts, total: dropTotal },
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

  if (failures.length > 0) {
    console.error(failures.length + ' level check(s) failed.');
    process.exitCode = 1;
  } else {
    console.error('Every level check passed.');
  }
}
