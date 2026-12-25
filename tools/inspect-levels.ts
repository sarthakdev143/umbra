/**
 * Checks that the eight maps are eight places and that every one of them is
 * a building a player can walk through.
 *
 * The level generator is the only thing that decides what a map looks like,
 * so the map roster and the generator are checked together: the maps must
 * offer different rooms, every room must have a light of its own, every room
 * must be reachable from the entrance, the doors must lead to the rooms the
 * map says they lead to, and no two maps may be the same building with a
 * different name.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-levels.ts
 */

import * as THREE from 'three';
import { generateLevel, findPath, getFloorNavGrid } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import type { DoorDef, MapSpec } from '../src/game/data/schema.js';
import type { PlacedRoom } from '../src/game/level/index.js';
import { ThrownProps } from '../src/game/props/thrown.js';
import { buildProp, boxGeometry, GeoBuilder } from '../src/game/level/props.js';
import {
  attachDoorLeaf,
  buildDoor,
  DOOR_SLAM_SECONDS,
  DOOR_SWING_SECONDS,
  doorTargetOpen,
  nearestDoorAt,
  snapDoor,
  swingDoor,
  toggleDoor,
  updateDoors,
} from '../src/game/level/doors.js';
import { Rng } from '../src/core/rng.js';
import { FLOOR_HEIGHT } from '../src/game/level/rooms.js';

const seed = 20251214;

/**
 * The kinds the Poltergeist picks up and throws.
 *
 * The list is the ghost's, not the level's: the ghost throws these and
 * nothing else, so a building has to hold them. The names are spelled out
 * here so that a regression cannot hide behind a kind the ghost ignores.
 */
const THROWABLE_KINDS = [
  'ball',
  'bottle',
  'can',
  'plate',
  'book',
  'shoe',
  'cup',
  'pan',
];

/** The least a building may hold for the ghost to have anything to throw. */
const MIN_THROWABLES = 8;

/** How close a waypoint has to pass to a door for the door to be used. */
const DOOR_REACH = 1.1;

const pad = (s: string | number, n: number): string => String(s).padEnd(n);

/** The rooms of a map, by kind. */
function kindsOf(spec: MapSpec): Set<string> {
  return new Set(spec.rooms.map((r) => r.type));
}

/** The recipe of a map: the rooms it is built from, in order. */
function recipeOf(spec: MapSpec): string {
  return spec.rooms
    .map((r) => `${r.type}:${r.size[0]}x${r.size[1]}x${r.count ?? 1}`)
    .join('|');
}

/** The archetype of a room, as the generator laid it out. */
function layoutOf(
  level: {
    props: Array<{ kind: string; pos: { x: number; z: number }; rotY: number }>;
  },
  room: PlacedRoom,
): string {
  return level.props
    .filter(
      (p) =>
        p.pos.x >= room.rect.minX - 0.4 &&
        p.pos.x <= room.rect.maxX + 0.4 &&
        p.pos.z >= room.rect.minZ - 0.4 &&
        p.pos.z <= room.rect.maxZ + 0.4,
    )
    .map(
      (p) =>
        `${p.kind}@${(p.pos.x - room.pos.x).toFixed(2)},${(p.pos.z - room.pos.z).toFixed(2)},${p.rotY.toFixed(2)}`,
    )
    .sort()
    .join(' ');
}

/** The doors that belong to a room. */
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

/**
 * True when a way runs through a door.
 *
 * The path is a polyline of waypoints and the string-pulling in the nav
 * grid may step over a waypoint, so the door is looked for against the line
 * between two waypoints and not against the waypoints themselves.
 */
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

/** True when a way runs through a door. */
function runsThrough(path: Array<{ x: number; z: number }>, door: DoorDef): boolean {
  return firstTouch(path, door) >= 0;
}

/** A walkable point inside a room, or null when the room is full of furniture. */
function standingIn(
  level: {
    nav: {
      cell: number;
      origin: { x: number; z: number };
      width: number;
      depth: number;
      walkable: Uint8Array;
    };
  },
  room: PlacedRoom,
): { x: number; z: number } | null {
  // The grid of the floor the room is on: the floors share their origin and
  // their size, so the ground floor's grid says nothing about the room
  // upstairs.
  const nav = getFloorNavGrid(level.nav, room.floor);
  const walk = (x: number, z: number): boolean => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return nav.walkable[cz * nav.width + cx] === 1;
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

/** Runs one check and prints its line. */
function check(name: string, run: () => string[]): string[] {
  const problems = run();
  for (const problem of problems) console.error('  x ' + problem);
  console.log(`CHECK: ${name}: ${problems.length === 0 ? 'yes' : 'NO'}`);
  return problems;
}

/* ------------------------------------------------- the maps are eight places */

const sets = MAP_SPECS.map((spec) => ({ spec, kinds: kindsOf(spec) }));
const allProblems: string[] = [];

allProblems.push(
  ...check('the eight maps offer different room sets', () => {
    const problems: string[] = [];
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const a = sets[i];
        const b = sets[j];
        const same =
          a.kinds.size === b.kinds.size && [...a.kinds].every((k) => b.kinds.has(k));
        if (same)
          problems.push(`maps "${a.spec.id}" and "${b.spec.id}" offer the same rooms`);
        const aInB = [...a.kinds].every((k) => b.kinds.has(k));
        const bInA = [...b.kinds].every((k) => a.kinds.has(k));
        if (aInB || bInA)
          problems.push(
            `map "${aInB ? a.spec.id : b.spec.id}" is a subset of "${aInB ? b.spec.id : a.spec.id}"`,
          );
      }
    }
    for (const { spec, kinds } of sets) {
      const own = [...kinds].filter((k) =>
        sets.every((other) => other.spec.id === spec.id || !other.kinds.has(k)),
      );
      if (own.length < 2)
        problems.push(
          `map "${spec.id}" has only ${own.length} room of its own (${own.join(', ') || 'none'})`,
        );
    }
    return problems;
  }),
);

allProblems.push(
  ...check('no two maps share a room recipe', () => {
    const problems: string[] = [];
    const recipes = new Map<string, string>();
    for (const spec of MAP_SPECS) {
      const recipe = recipeOf(spec);
      if (recipes.has(recipe))
        problems.push(
          `maps "${spec.id}" and "${recipes.get(recipe)}" share a room recipe`,
        );
      recipes.set(recipe, spec.id);
    }
    return problems;
  }),
);

/* ------------------------------------------------------------- every map */

interface MapReport {
  spec: MapSpec;
  rooms: PlacedRoom[];
  doors: DoorDef[];
  unlit: number;
  unreachable: string[];
  wrongDoors: string[];
  serviceDoors: number;
  sharedLayouts: string[];
  /** How many things in the building the ghost can throw. */
  throwables: number;
  /** How many props the building holds. */
  props: number;
  /** Which of the ghost's kinds the building holds. */
  throwableKinds: string[];
  /** How many of the rooms hold something worth throwing. */
  roomsWithThrowables: number;
}

const reports: MapReport[] = [];

for (const spec of MAP_SPECS) {
  const level = generateLevel(spec, seed);
  const rooms = level.rooms;
  const doors = level.doors;

  // Every room has a light of its own.
  let unlit = 0;
  for (const room of rooms) {
    const practical = level.practicals.find(
      (p) =>
        p.pos.x >= room.rect.minX - 0.6 &&
        p.pos.x <= room.rect.maxX + 0.6 &&
        p.pos.z >= room.rect.minZ - 0.6 &&
        p.pos.z <= room.rect.maxZ + 0.6 &&
        p.pos.y >= room.baseY - 0.5 &&
        p.pos.y <= room.baseY + 3.2,
    );
    if (!practical) unlit++;
  }

  // Every room is reachable from the entrance.
  const entrance = rooms
    .filter((r) => r.floor === 0)
    .reduce<PlacedRoom | null>(
      (best, r) => (!best || r.pos.z < best.pos.z ? r : best),
      null,
    );
  const unreachable: string[] = [];
  if (!entrance) {
    unreachable.push('no entrance room');
  } else {
    const from = standingIn(level, entrance);
    if (!from) {
      unreachable.push(`${entrance.name} (no floor to stand on)`);
    } else {
      for (const room of rooms) {
        if (room.id === entrance.id) continue;
        const to = standingIn(level, room);
        if (!to) {
          unreachable.push(`${room.name} (no floor to stand on)`);
          continue;
        }
        const path = findPath(
          level.nav,
          { x: from.x, y: entrance.baseY, z: from.z },
          { x: to.x, y: room.baseY, z: to.z },
        );
        if (!path) unreachable.push(room.name);
      }
    }
  }

  // The doors lead to the rooms the map says they lead to.
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string): void => {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
  };
  for (const recipe of spec.rooms) {
    for (const target of recipe.connects ?? []) link(recipe.type, target);
  }

  const wrongDoors: string[] = [];
  let serviceDoors = 0;
  /** Which rooms each door of each room leads to. */
  const doorTargets = new Map<string, Map<string, Set<string>>>();

  for (const room of rooms) {
    const roomDoors = doorsOf(doors, room);
    if (roomDoors.length === 0) {
      wrongDoors.push(`${room.name} has no door at all`);
      continue;
    }
    const wanted = adjacency.get(room.type);
    if (!wanted) continue;
    const here = standingIn(level, room);
    if (!here) continue;

    for (const kind of [...wanted].sort()) {
      const there = rooms.find(
        (r) => r.type === kind && r.floor === room.floor && r.id !== room.id,
      );
      if (!there) continue;
      const thereSpot = standingIn(level, there);
      if (!thereSpot) continue;
      const path = findPath(
        level.nav,
        { x: here.x, y: room.baseY, z: here.z },
        { x: thereSpot.x, y: there.baseY, z: thereSpot.z },
      );
      if (!path) continue;
      const touched = roomDoors.filter((d) => runsThrough(path, d));
      if (touched.length === 0) {
        wrongDoors.push(`${room.name} cannot reach ${there.name} through its own door`);
        continue;
      }
      // The door the way leaves by: the one the path meets first.
      let first: DoorDef | null = null;
      let bestIndex = Infinity;
      for (const d of touched) {
        const index = firstTouch(path, d);
        if (index >= 0 && index < bestIndex) {
          bestIndex = index;
          first = d;
        }
      }
      if (!first) continue;
      let targets = doorTargets.get(room.id);
      if (!targets) {
        targets = new Map();
        doorTargets.set(room.id, targets);
      }
      let set = targets.get(first.id);
      if (!set) {
        set = new Set();
        targets.set(first.id, set);
      }
      set.add(there.id);
    }

    // Two doors of one room must not lead to the same room: the second one
    // would be a door to nowhere.
    const targets = doorTargets.get(room.id);
    if (targets) {
      const seen = new Map<string, string>();
      for (const [doorId, kinds] of targets) {
        const key = [...kinds].sort().join(',');
        if (seen.has(key)) {
          wrongDoors.push(`${room.name} has two doors that lead to the same room`);
        } else {
          seen.set(key, doorId);
        }
      }
    }
  }

  // The doors the map did not ask for: the service corridors that reach the
  // stairs and tie the floors together. They are counted, not failed.
  const askedFor = new Set<string>();
  for (const targets of doorTargets.values()) {
    for (const doorId of targets.keys()) askedFor.add(doorId);
  }

  // The doors the map did not ask for: the service corridors that reach the
  // stairs and tie the floors together. They are counted, not failed.
  for (const door of doors) {
    if (askedFor.has(door.id)) continue;
    serviceDoors++;
  }

  // The things the ghost can throw.
  const throwableKinds = new Set<string>();
  let throwables = 0;
  for (const prop of level.props) {
    if (!THROWABLE_KINDS.includes(prop.kind)) continue;
    throwables++;
    throwableKinds.add(prop.kind);
  }
  const roomsWithThrowables = rooms.filter((room) =>
    level.props.some(
      (prop) =>
        THROWABLE_KINDS.includes(prop.kind) &&
        prop.pos.x >= room.rect.minX &&
        prop.pos.x <= room.rect.maxX &&
        prop.pos.z >= room.rect.minZ &&
        prop.pos.z <= room.rect.maxZ,
    ),
  ).length;

  reports.push({
    spec,
    rooms,
    doors,
    unlit,
    unreachable,
    wrongDoors,
    serviceDoors,
    sharedLayouts: [],
    throwables,
    props: level.props.length,
    throwableKinds: [...throwableKinds].sort(),
    roomsWithThrowables,
  });
}

allProblems.push(
  ...check('every room of every map has a light of its own', () => {
    const problems: string[] = [];
    for (const report of reports) {
      if (report.unlit > 0)
        problems.push(
          `map "${report.spec.id}" has ${report.unlit} room(s) without a light`,
        );
    }
    return problems;
  }),
);

allProblems.push(
  ...check('every room of every map is reachable from the entrance', () => {
    const problems: string[] = [];
    for (const report of reports) {
      for (const name of report.unreachable)
        problems.push(`map "${report.spec.id}": room "${name}" cannot be reached`);
    }
    return problems;
  }),
);

allProblems.push(
  ...check(
    `every map holds at least ${MIN_THROWABLES} things the ghost can throw`,
    () => {
      const problems: string[] = [];
      for (const report of reports) {
        if (report.throwables < MIN_THROWABLES)
          problems.push(
            `map "${report.spec.id}" holds only ${report.throwables} throwable thing(s): ${report.throwableKinds.join(', ') || 'none'}`,
          );
        if (report.throwableKinds.length === 0)
          problems.push(`map "${report.spec.id}" holds nothing the ghost can throw`);
      }
      return problems;
    },
  ),
);

allProblems.push(
  ...check('the doors lead to the rooms the map says they lead to', () => {
    const problems: string[] = [];
    for (const report of reports) {
      for (const message of report.wrongDoors)
        problems.push(`map "${report.spec.id}": ${message}`);
    }
    return problems;
  }),
);

/* -------------------------------------------------- the same seed, the same place */

allProblems.push(
  ...check('the furniture stands in the room it belongs to', () => {
    const problems: string[] = [];
    for (const report of reports) {
      const level = generateLevel(report.spec, seed);
      for (const prop of level.props) {
        const model = buildProp(prop.kind);
        if (!model) continue;
        const half = model.half;
        const cos = Math.abs(Math.cos(prop.rotY));
        const sin = Math.abs(Math.sin(prop.rotY));
        const hx = (cos * half.x + sin * half.z) * prop.scale;
        const hz = (sin * half.x + cos * half.z) * prop.scale;
        const minX = prop.pos.x - hx;
        const maxX = prop.pos.x + hx;
        const minZ = prop.pos.z - hz;
        const maxZ = prop.pos.z + hz;
        // The room the prop stands in: the one its centre is in, or the
        // nearest when it is on the line between two. The storey matters:
        // the rooms of two floors stand on the same plan.
        // The storey the prop is on: the lamp hangs from the ceiling of
        // its room, so the floor is read from a metre above the floor.
        const floor = Math.round((prop.pos.y - 1.0) / FLOOR_HEIGHT);
        const onFloor = report.rooms.filter((r) => r.floor === floor);
        let room = onFloor.find(
          (r) =>
            prop.pos.x >= r.rect.minX &&
            prop.pos.x <= r.rect.maxX &&
            prop.pos.z >= r.rect.minZ &&
            prop.pos.z <= r.rect.maxZ,
        );
        if (!room) {
          let best = Infinity;
          for (const r of onFloor) {
            const dx = Math.max(r.rect.minX - prop.pos.x, 0, prop.pos.x - r.rect.maxX);
            const dz = Math.max(r.rect.minZ - prop.pos.z, 0, prop.pos.z - r.rect.maxZ);
            const gap = Math.hypot(dx, dz);
            if (gap < best) {
              best = gap;
              room = r;
            }
          }
        }
        if (!room) {
          problems.push(
            `map "${report.spec.id}": a ${prop.kind} stands outside every room`,
          );
          continue;
        }
        const slack = 0.4;
        if (
          minX < room.rect.minX - slack ||
          maxX > room.rect.maxX + slack ||
          minZ < room.rect.minZ - slack ||
          maxZ > room.rect.maxZ + slack
        ) {
          problems.push(
            `map "${report.spec.id}": a ${prop.kind} in ${room.name} stands through the wall (` +
              `at ${prop.pos.x.toFixed(1)},${prop.pos.z.toFixed(1)} in ` +
              `${room.rect.minX}..${room.rect.maxX} x ${room.rect.minZ}..${room.rect.maxZ}, ` +
              `it reaches ${minX.toFixed(1)}..${maxX.toFixed(1)} x ${minZ.toFixed(1)}..${maxZ.toFixed(1)})`,
          );
        }
      }
    }
    return problems;
  }),
);

allProblems.push(
  ...check('nothing floats: elevated small props rest on furniture', () => {
    const problems: string[] = [];
    for (const spec of MAP_SPECS) {
      const level = generateLevel(spec, seed);
      const supporters = level.props
        .filter((q) => !THROWABLE_KINDS.includes(q.kind))
        .map((q) => {
          const model = buildProp(q.kind);
          return model
            ? {
                kind: q.kind,
                x: q.pos.x,
                z: q.pos.z,
                rotY: q.rotY,
                hx: model.half.x * q.scale,
                hz: model.half.z * q.scale,
                top: q.pos.y + model.half.y * 2 * q.scale,
              }
            : null;
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);
      for (const prop of level.props) {
        if (!THROWABLE_KINDS.includes(prop.kind)) continue;
        const floor = Math.round((prop.pos.y - 1.0) / FLOOR_HEIGHT);
        const room = level.rooms.find(
          (r) =>
            r.floor === floor &&
            prop.pos.x >= r.rect.minX &&
            prop.pos.x <= r.rect.maxX &&
            prop.pos.z >= r.rect.minZ &&
            prop.pos.z <= r.rect.maxZ,
        );
        if (!room) continue;
        const baseY = room.baseY;
        if (prop.pos.y < baseY + 0.05) continue;
        const supported = supporters.some((s) => {
          if (Math.abs(s.top - prop.pos.y) > 0.03) return false;
          const dx = prop.pos.x - s.x;
          const dz = prop.pos.z - s.z;
          const cos = Math.cos(s.rotY);
          const sin = Math.sin(s.rotY);
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;
          return Math.abs(lx) <= s.hx + 0.06 && Math.abs(lz) <= s.hz + 0.06;
        });
        if (!supported)
          problems.push(
            `map "${spec.id}": a ${prop.kind} floats at (${prop.pos.x.toFixed(1)}, ${prop.pos.z.toFixed(1)}) ` +
              `y=${prop.pos.y.toFixed(2)} in ${room.name} with no furniture top under it`,
          );
      }
    }
    return problems;
  }),
);

allProblems.push(
  ...check('the same seed builds the same building', () => {
    const problems: string[] = [];
    for (const spec of MAP_SPECS) {
      const a = generateLevel(spec, seed);
      const b = generateLevel(spec, seed);
      const same =
        a.rooms.length === b.rooms.length &&
        a.rooms.every(
          (r, i) =>
            r.id === b.rooms[i].id &&
            r.pos.x === b.rooms[i].pos.x &&
            r.pos.z === b.rooms[i].pos.z &&
            r.type === b.rooms[i].type,
        ) &&
        a.props.length === b.props.length &&
        a.doors.length === b.doors.length;
      if (!same) problems.push(`map "${spec.id}" is not built the same way twice`);
    }
    return problems;
  }),
);

/* --------------------------------------- the same archetype, a different room */

allProblems.push(
  ...check('the same archetype in two places is not the same room', () => {
    const problems: string[] = [];
    const seen = new Map<string, string>();
    for (const spec of MAP_SPECS) {
      const level = generateLevel(spec, seed);
      for (const room of level.rooms) {
        const signature = `${room.type}|${layoutOf(level, room)}`;
        const other = seen.get(signature);
        if (other !== undefined && other !== spec.id) {
          problems.push(
            `map "${spec.id}": ${room.name} is laid out exactly like "${other}"`,
          );
        } else {
          seen.set(signature, spec.id);
        }
      }
    }
    return problems;
  }),
);

/* ------------------------------------------- every box face is wound outward */

allProblems.push(
  ...check('every box face is wound to face outward', () => {
    const problems: string[] = [];
    interface VecAttrs {
      count: number;
      getX: (i: number) => number;
      getY: (i: number) => number;
      getZ: (i: number) => number;
    }
    const invertedByNormal = (pos: VecAttrs, nor: VecAttrs): Map<string, number> => {
      const bad = new Map<string, number>();
      for (let t = 0; t + 2 < pos.count; t += 3) {
        const u = [
          pos.getX(t + 1) - pos.getX(t),
          pos.getY(t + 1) - pos.getY(t),
          pos.getZ(t + 1) - pos.getZ(t),
        ];
        const w = [
          pos.getX(t + 2) - pos.getX(t),
          pos.getY(t + 2) - pos.getY(t),
          pos.getZ(t + 2) - pos.getZ(t),
        ];
        const gn = [
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ];
        const dn = [nor.getX(t), nor.getY(t), nor.getZ(t)];
        if (gn[0] * dn[0] + gn[1] * dn[1] + gn[2] * dn[2] <= 0) {
          const key = dn.map((x) => Math.round(x)).join(',');
          bad.set(key, (bad.get(key) ?? 0) + 1);
        }
      }
      return bad;
    };

    const unit = boxGeometry(2, 3, 4);
    const unitPos = unit.getAttribute('position');
    const unitNor = unit.getAttribute('normal');
    if (unitPos.count !== 36)
      problems.push(`a box has ${unitPos.count / 3} triangles, not 12`);
    for (const [normal, count] of invertedByNormal(unitPos, unitNor))
      problems.push(
        `boxGeometry: ${count} triangle(s) with declared normal (${normal}) are wound inward`,
      );

    const spec = MAP_SPECS.find((m) => m.id === 'tanglewood');
    if (!spec) {
      problems.push('map "tanglewood" is missing');
    } else {
      const level = generateLevel(spec, seed);
      let wallPos: VecAttrs | null = null;
      let wallNor: VecAttrs | null = null;
      level.group.traverse((obj) => {
        if (wallPos || (obj as { name?: string }).name !== 'level:wall') return;
        const geo = (obj as { geometry?: THREE.BufferGeometry }).geometry;
        if (!geo || geo.getIndex()) return;
        wallPos = geo.getAttribute('position');
        wallNor = geo.getAttribute('normal');
      });
      if (!wallPos || !wallNor) {
        problems.push('the tanglewood wall mesh was not found');
      } else {
        for (const [normal, count] of invertedByNormal(wallPos, wallNor))
          problems.push(
            `tanglewood wall mesh: ${count} triangle(s) with declared normal (${normal}) are wound inward`,
          );
      }
    }
    return problems;
  }),
);

/* ------------------------------------------- the light rig stays bounded */

allProblems.push(
  ...check('every level rig stays inside the light construction bounds', () => {
    const problems: string[] = [];
    // Construction bounds from the generator: one practical per room plus
    // at most the flicker tube and the TV glow; at most three moon shafts;
    // one moon and one fill; and exactly one level light casts a shadow
    // map — the moon, over structure only (level-build.ts keeps casters
    // to wall/ceiling/door leaves; the torch spotlight is player-side).
    // Shadowless moonlight flooded interiors at torch-off (CI
    // 51742211481: mean 30/255 vs the <=12 gate). The drawn counts are
    // the culling rule's business and are pinned in perf.
    for (const spec of MAP_SPECS) {
      for (const runSeed of [20251214, 987654321, 424242]) {
        const level = generateLevel(spec, runSeed);
        let points = 0;
        let spots = 0;
        let directional = 0;
        let hemisphere = 0;
        let shadowLights = 0;
        let moonCasters = 0;
        level.group.traverse((obj) => {
          const light = obj as THREE.Light & {
            isPointLight?: boolean;
            isSpotLight?: boolean;
            isDirectionalLight?: boolean;
            isHemisphereLight?: boolean;
            isLight?: boolean;
          };
          if (!light.isLight) return;
          if (light.isPointLight) points++;
          else if (light.isSpotLight) spots++;
          else if (light.isDirectionalLight) directional++;
          else if (light.isHemisphereLight) hemisphere++;
          if (light.castShadow) {
            shadowLights++;
            if (light.name === 'level:moon') moonCasters++;
          }
        });
        const at = `map "${spec.id}" seed ${runSeed}`;
        if (points > level.rooms.length + 2)
          problems.push(
            `${at}: ${points} point lights for ${level.rooms.length} rooms`,
          );
        if (spots > 3)
          problems.push(`${at}: ${spots} spot lights (moon shafts cap at 3)`);
        if (directional > 1) problems.push(`${at}: ${directional} directional lights`);
        if (hemisphere > 1) problems.push(`${at}: ${hemisphere} hemisphere lights`);
        if (shadowLights !== 1 || moonCasters !== 1)
          problems.push(
            `${at}: ${shadowLights} shadow-casting level light(s) (${moonCasters} moon), want exactly the moon`,
          );
      }
    }
    return problems;
  }),
);

/* ------------------------------------------------------------------ report */

console.log('');
console.log('umbra level report');
console.log('------------------');
console.log(
  pad('map', 16) +
    pad('rooms', 7) +
    pad('props', 7) +
    pad('doors', 7) +
    pad('kinds', 7) +
    pad('lit', 5) +
    pad('reach', 7) +
    pad('throw', 7) +
    pad('in rooms', 9) +
    pad('service', 9) +
    'rooms of its own',
);
for (const report of reports) {
  const own = [...kindsOf(report.spec)].filter((k) =>
    MAP_SPECS.every((other) => other.id === report.spec.id || !kindsOf(other).has(k)),
  );
  console.log(
    pad(report.spec.id, 16) +
      pad(report.rooms.length, 7) +
      pad(report.props, 7) +
      pad(report.doors.length, 7) +
      pad(kindsOf(report.spec).size, 7) +
      pad(report.unlit === 0 ? 'yes' : 'NO', 5) +
      pad(report.unreachable.length === 0 ? 'yes' : 'NO', 7) +
      pad(report.throwables, 7) +
      pad(report.roomsWithThrowables + '/' + report.rooms.length, 9) +
      pad(report.serviceDoors, 9) +
      own.join(', '),
  );
}
console.log('');
console.log('what the ghost can throw, by map:');
for (const report of reports) {
  console.log('  ' + pad(report.spec.id, 16) + report.throwableKinds.join(', '));
}
console.log('');

allProblems.push(
  ...check('a re-thrown prop follows only its newest flight', () => {
    const problems: string[] = [];
    const scene = new THREE.Scene();
    const prop = new THREE.Object3D();
    prop.name = 'prop:ball';
    prop.position.set(0, 0, 0);
    scene.add(prop);
    const thrown = new ThrownProps();
    thrown.throwAt(scene, 'ball', { x: 10, y: 0, z: 0 });
    thrown.update(0.2);
    const midX = prop.position.x;
    thrown.throwAt(scene, 'ball', { x: -10, y: 0, z: 0 });
    if (thrown.inFlight !== 1)
      problems.push(`expected one flight after re-throw, got ${thrown.inFlight}`);
    thrown.update(0.1);
    if (!(prop.position.x < midX))
      problems.push(
        `position follows the old flight: x=${prop.position.x.toFixed(2)} after re-throw from ${midX.toFixed(2)}`,
      );
    thrown.update(2);
    if (thrown.inFlight !== 0)
      problems.push(`flight never landed: ${thrown.inFlight} still active`);
    if (Math.abs(prop.position.x + 10) > 0.05)
      problems.push(`landed at x=${prop.position.x.toFixed(2)}, expected -10`);
    // Re-throw of a landed prop is unchanged: it flies again from rest.
    thrown.throwAt(scene, 'ball', { x: 0, y: 0, z: 0 });
    if (thrown.inFlight !== 1) problems.push('landed prop did not take a fresh flight');
    return problems;
  }),
);

allProblems.push(
  ...check('landed props remember where they came to rest', () => {
    const problems: string[] = [];
    const scene = new THREE.Scene();
    const prop = new THREE.Object3D();
    prop.name = 'prop:ball';
    prop.position.set(0, 0, 0);
    scene.add(prop);
    const thrown = new ThrownProps();

    thrown.throwAt(scene, 'ball', { x: 10, y: 0, z: 0 });
    thrown.update(2);
    const landed = thrown.landedTransforms();
    const entry = landed['ball'];
    if (!entry) {
      problems.push('no landed record after the flight landed');
    } else if (Math.abs(entry.pos.x - 10) > 0.05) {
      problems.push(`landed record at x=${entry.pos.x.toFixed(2)}, expected 10`);
    }
    // In the air again, the record is gone until it lands a second time.
    thrown.throwAt(scene, 'ball', { x: -5, y: 0, z: 0 });
    thrown.update(0.1);
    if ('ball' in thrown.landedTransforms())
      problems.push('landed record survived the re-throw');
    thrown.update(2);
    const relanded = thrown.landedTransforms()['ball'];
    if (!relanded || Math.abs(relanded.pos.x + 5) > 0.05)
      problems.push(
        `second landing recorded at x=${relanded?.pos.x.toFixed(2) ?? 'none'}`,
      );

    // applyLanded puts a reset (spawn-pose) prop back where it landed,
    // and reports honestly when the scene has no such object.
    prop.position.set(0, 0, 0);
    prop.rotation.set(0, 0, 0);
    const applied = thrown.applyLanded(scene);
    if (applied !== 1 || Math.abs(prop.position.x + 5) > 0.05)
      problems.push(`applyLanded ${applied}, prop at x=${prop.position.x.toFixed(2)}`);
    if (thrown.applyLanded(new THREE.Scene()) !== 0)
      problems.push('applyLanded on an empty scene must apply nothing');
    if (relanded && Math.abs(prop.rotation.x - relanded.rot.x) > 1e-9)
      problems.push('rotation was not restored from the landed record');

    // The getter is a copy: scribbling on it cannot move the record.
    const copy = thrown.landedTransforms();
    if (copy['ball']) copy['ball'].pos.x = 999;
    if (thrown.landedTransforms()['ball']?.pos.x === 999)
      problems.push('landedTransforms exposes the live record');
    return problems;
  }),
);

allProblems.push(
  ...check('a restored flight continues the identical curve', () => {
    const problems: string[] = [];
    const makeScene = () => {
      const scene = new THREE.Scene();
      const prop = new THREE.Object3D();
      prop.name = 'prop:ball';
      prop.position.set(0, 0, 0);
      scene.add(prop);
      return { scene, prop };
    };
    const a = makeScene();
    const thrownA = new ThrownProps();
    thrownA.throwAt(a.scene, 'ball', { x: 10, y: 0, z: 0 });
    thrownA.update(0.3);
    const snaps = thrownA.flightSnapshots();
    if (snaps.length !== 1) problems.push(`expected one snapshot, got ${snaps.length}`);
    const snap = snaps[0]!;

    const b = makeScene();
    const thrownB = new ThrownProps();
    if (!thrownB.restoreFlight(b.scene, snap))
      problems.push('valid snapshot was refused');
    // Duplicate restore replaces, never doubles (separate instance: a
    // second restore re-advances rotation from its throw-start pose, so
    // rotation equality below is judged on the single-restore path).
    const c = makeScene();
    const thrownC = new ThrownProps();
    thrownC.restoreFlight(c.scene, snap);
    thrownC.restoreFlight(c.scene, snap);
    if (thrownC.inFlight !== 1)
      problems.push(`duplicate restore left ${thrownC.inFlight} flights`);

    for (let sample = 0; sample < 3; sample++) {
      thrownA.update(0.15);
      thrownB.update(0.15);
      const dx = a.prop.position.x - b.prop.position.x;
      const dy = a.prop.position.y - b.prop.position.y;
      const dz = a.prop.position.z - b.prop.position.z;
      if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 || Math.abs(dz) > 1e-6)
        problems.push(
          `sample ${sample} diverged: A(${a.prop.position.x.toFixed(3)},${a.prop.position.y.toFixed(3)}) B(${b.prop.position.x.toFixed(3)},${b.prop.position.y.toFixed(3)})`,
        );
    }
    thrownA.update(2);
    thrownB.update(2);
    const landA = thrownA.landedTransforms()['ball'];
    const landB = thrownB.landedTransforms()['ball'];
    if (!landA || !landB) {
      problems.push('a flight never landed into the record');
    } else if (
      Math.abs(landA.pos.x - landB.pos.x) > 1e-6 ||
      Math.abs(landA.rot.x - landB.rot.x) > 1e-6
    ) {
      problems.push(
        `landed records differ: A(${landA.pos.x.toFixed(3)},rot${landA.rot.x.toFixed(3)}) B(${landB.pos.x.toFixed(3)},rot${landB.rot.x.toFixed(3)})`,
      );
    }

    const invalid: unknown[] = [
      { ...snap, duration: 0 },
      { ...snap, duration: Number.NaN },
      { ...snap, t: 1.5 },
      { ...snap, from: { x: Number.NaN, y: 0, z: 0 } },
      { ...snap, id: 'nope' },
      null,
    ];
    for (const bad of invalid) {
      let refused = false;
      try {
        refused = !thrownB.restoreFlight(b.scene, bad as never);
      } catch {
        problems.push('invalid snapshot threw instead of refusing');
      }
      if (!refused) problems.push('invalid snapshot was applied');
    }
    return problems;
  }),
);

allProblems.push(
  ...check('seedLanded restores a landed record and skips invalid entries', () => {
    const problems: string[] = [];
    const scene = new THREE.Scene();
    const prop = new THREE.Object3D();
    prop.name = 'prop:ball';
    scene.add(prop);
    const thrown = new ThrownProps();
    const record = {
      ball: { pos: { x: 7, y: 1, z: 7 }, rot: { x: 0, y: 0, z: 0 } },
      broken: { pos: { x: Number.NaN, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } },
    };
    thrown.seedLanded(record as never);
    // Defensive copy in: scribbling on the caller's record cannot move ours.
    record.ball.pos.x = 999;
    const applied = thrown.applyLanded(scene);
    if (applied !== 1) problems.push(`seed+apply applied ${applied}, expected 1`);
    if (Math.abs(prop.position.x - 7) > 1e-9)
      problems.push(`seeded prop at x=${prop.position.x}, expected 7`);
    if ('broken' in thrown.landedTransforms())
      problems.push('invalid seeded entry was kept');
    return problems;
  }),
);
allProblems.push(
  ...check('a swung door eases to its exact endpoint and settles', () => {
    const problems: string[] = [];
    const geo = new GeoBuilder();
    const built = buildDoor(
      geo,
      {
        centre: { x: 0, y: 0, z: 0 },
        rotY: 0,
        width: 1,
        height: 2.1,
        sill: 0,
        kind: 'door',
        id: 'd1',
        baseY: 0,
      },
      new Rng(7),
    );
    const mesh = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
    attachDoorLeaf(built.door, mesh, 0);
    const read = (): number[] => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      return [...m.elements];
    };
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);

    snapDoor(built.door, false);
    const closed = read();
    snapDoor(built.door, true);
    const opened = read();
    snapDoor(built.door, false);

    swingDoor(built.door, true);
    updateDoors(0.2);
    const mid = read();
    if (same(mid, closed) || same(mid, opened))
      problems.push('mid-swing matrix sits at an endpoint, not between');
    updateDoors(DOOR_SWING_SECONDS);
    if (!same(read(), opened))
      problems.push('settled matrix differs from the snap endpoint');
    const settled = read();
    updateDoors(1);
    if (!same(read(), settled))
      problems.push('settled door matrix changed on a later tick');
    snapDoor(built.door, false);
    if (!same(read(), closed))
      problems.push('snap apply did not land instantly on the closed endpoint');
    return problems;
  }),
);

allProblems.push(
  ...check('a slammed door settles fast, a normal swing is still travelling', () => {
    const problems: string[] = [];
    const geo = new GeoBuilder();
    const built = buildDoor(
      geo,
      {
        centre: { x: 0, y: 0, z: 0 },
        rotY: 0,
        width: 1,
        height: 2.1,
        sill: 0,
        kind: 'door',
        id: 'd2',
        baseY: 0,
      },
      new Rng(11),
    );
    const mesh = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
    attachDoorLeaf(built.door, mesh, 0);
    const read = (): number[] => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      return [...m.elements];
    };
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);

    snapDoor(built.door, false);
    const closed = read();
    snapDoor(built.door, true);
    const opened = read();

    // Slam: settled on the exact closed endpoint within 0.2s cumulative.
    swingDoor(built.door, false, DOOR_SLAM_SECONDS);
    updateDoors(0.2);
    if (!same(read(), closed))
      problems.push('slam had not settled on the closed endpoint by 0.2s');

    // Normal swing at the same cumulative 0.2s is still travelling.
    swingDoor(built.door, true);
    updateDoors(0.2);
    const mid = read();
    if (same(mid, closed) || same(mid, opened))
      problems.push('normal swing settled too fast at 0.2s');
    updateDoors(DOOR_SWING_SECONDS);
    if (!same(read(), opened))
      problems.push('normal swing endpoint differs from snap endpoint');
    return problems;
  }),
);

allProblems.push(
  ...check('proximity swings only its own doors and respects the slam', () => {
    const problems: string[] = [];
    const geo = new GeoBuilder();
    const built = buildDoor(
      geo,
      {
        centre: { x: 0, y: 0, z: 0 },
        rotY: 0,
        width: 1,
        height: 2.1,
        sill: 0,
        kind: 'door',
        id: 'd3',
        baseY: 0,
      },
      new Rng(23),
    );
    const mesh = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
    attachDoorLeaf(built.door, mesh, 0);
    const read = (): number[] => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      return [...m.elements];
    };
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    const loop = (pos: { x: number }, seconds: number) => {
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps; i++) updateDoors(1 / 60, { x: pos.x, y: 0, z: 0 });
    };

    snapDoor(built.door, false);
    const closed = read();
    snapDoor(built.door, true);
    const opened = read();
    snapDoor(built.door, false);

    // Approach inside range: the door swings open on its own.
    loop({ x: 1 }, 0.05);
    loop({ x: 1 }, DOOR_SWING_SECONDS);
    if (!same(read(), opened))
      problems.push('proximity approach did not open the door');

    // Inside the hysteresis band it stays open; beyond it, proximity
    // closes only the door proximity itself opened.
    loop({ x: 1.9 }, 0.8);
    if (!same(read(), opened)) problems.push('door closed inside the hysteresis band');
    loop({ x: 2.5 }, 0.8);
    if (!same(read(), closed))
      problems.push('proximity-opened door did not close on exit');

    // Slam guard: approach opens it, a ghost slam while the player is
    // inside must not be undone by proximity until the player leaves.
    loop({ x: 1 }, 0.05);
    loop({ x: 1 }, DOOR_SWING_SECONDS);
    swingDoor(built.door, false, DOOR_SLAM_SECONDS);
    loop({ x: 1 }, 0.5);
    if (!same(read(), closed)) problems.push('proximity reopened a slammed door');
    loop({ x: 5 }, 0.1);
    loop({ x: 1 }, 0.05);
    loop({ x: 1 }, DOOR_SWING_SECONDS);
    if (!same(read(), opened))
      problems.push('door did not reopen after exit and return');

    // Snap ownership: a snapshot close while inside likewise blocks
    // proximity until exit.
    snapDoor(built.door, false);
    loop({ x: 1 }, 0.5);
    if (!same(read(), closed)) problems.push('proximity reopened a snapped door');
    return problems;
  }),
);

allProblems.push(
  ...check('door targeting, toggle truth and ownership compose', () => {
    const problems: string[] = [];
    const geo = new GeoBuilder();
    const mkDoor = (id: string, x: number, z: number) =>
      buildDoor(
        geo,
        {
          centre: { x, y: 0, z },
          rotY: 0,
          width: 1,
          height: 2.1,
          sill: 0,
          kind: 'door',
          id,
          baseY: 0,
        },
        new Rng(31),
      ).door;
    const doorHere = mkDoor('here', 0, -1.5);
    const doorFar = mkDoor('far', 1.5, -2.2);
    const at = { x: 0, y: 0, z: 0 };

    const ahead = nearestDoorAt([doorFar, doorHere], at, 0);
    if (ahead !== doorHere)
      problems.push(`facing -z picks the nearer door, got ${ahead?.id ?? 'none'}`);
    if (nearestDoorAt([doorHere], at, Math.PI) !== null)
      problems.push('a door behind the player was targeted');
    if (nearestDoorAt([doorFar], at, 0) !== null)
      problems.push('a door beyond interact range was targeted');

    const built = buildDoor(
      geo,
      {
        centre: { x: 0, y: 0, z: 0 },
        rotY: 0,
        width: 1,
        height: 2.1,
        sill: 0,
        kind: 'door',
        id: 'toggle2',
        baseY: 0,
      },
      new Rng(41),
    );
    const door = built.door;
    const mesh2 = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
    attachDoorLeaf(door, mesh2, 0);
    const read = (): number[] => {
      const m = new THREE.Matrix4();
      mesh2.getMatrixAt(0, m);
      return [...m.elements];
    };
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);

    snapDoor(door, false);
    const closed = read();
    snapDoor(door, true);
    const opened = read();
    snapDoor(door, false);

    // Manual toggle flips the truth flag and swings to the exact endpoint.
    const nowOpen = toggleDoor(door);
    if (!nowOpen || door.open !== true)
      problems.push(
        `toggle truth flag stale: returned ${nowOpen}, door.open=${door.open}`,
      );
    if (!doorTargetOpen(door)) problems.push('toggle destination is not open');
    updateDoors(DOOR_SWING_SECONDS);
    if (!same(read(), opened))
      problems.push('toggle did not settle on the open endpoint');

    // Proximity-open, then manual close claims ownership: proximity
    // does not reopen it while the player stands inside.
    snapDoor(door, false);
    updateDoors(0.05, at);
    updateDoors(DOOR_SWING_SECONDS, at);
    toggleDoor(door);
    updateDoors(DOOR_SWING_SECONDS, at);
    updateDoors(0.5, at);
    if (!same(read(), closed))
      problems.push('proximity reopened a manually closed door');
    return problems;
  }),
);

if (allProblems.length > 0) {
  console.error('FAIL: ' + allProblems.length + ' level check(s) failed');
  process.exitCode = 1;
} else {
  console.log('Every level check passed.');
}
