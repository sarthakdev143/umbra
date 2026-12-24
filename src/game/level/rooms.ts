/**
 * Building plan: room graph, layout, corridors, stair shafts and wall runs.
 *
 * The building is laid out on a 2 m grid. Rooms are distributed into BSP leaves,
 * corridors are carved through the free space between them, and every wall edge
 * is turned into a run of plaster with door and window openings cut into it.
 *
 * The plan is fully deterministic: the only source of randomness is the seeded Rng.
 */

import { Rng } from '../../core/rng';
import type { MapSpec } from '../data/schema';
import type {
  BuildingPlan,
  DoorwayEdge,
  FloorPlan,
  OpeningSpec,
  PlacedRoom,
  Rect,
  StairPlan,
  WallRun,
} from './types';
import { CellKind } from './types';
import { FALLBACK_ARCHETYPE, getArchetype } from './props';

/* --------------------------------------------------------------- constants */

export const CELL = 2.0;
export const FLOOR_HEIGHT = 3.0;
export const WALL_HEIGHT = 2.8;
export const WALL_THICKNESS = 0.16;
export const FLOOR_THICKNESS = 0.2;
export const CEIL_THICKNESS = 0.18;
export const DOOR_WIDTH = 0.95;
export const DOOR_HEIGHT = 2.05;
export const WINDOW_SILL = 0.95;
export const WINDOW_HEIGHT = 1.25;
export const STAIR_CELLS_X = 2;
export const STAIR_CELLS_Z = 4;
export const STAIR_STEPS = 12;
/** Cells reserved around the building so nothing touches the grid edge. */
const GRID_MARGIN = 1;

const VOID_SPACE = -1;
const OUTSIDE_SPACE = -2;
const STAIR_SPACE_BASE = 900;

/** Room archetypes that get exterior windows. */
const WINDOW_ROOMS = new Set([
  'living_room',
  'bedroom',
  'kitchen',
  'dining_room',
  'study',
  'library',
  'office',
  'lobby',
  'nursery',
  'classroom',
  'restaurant',
  'gym',
  'shrine',
  'workshop',
  'attic',
  'hallway',
]);

/* -------------------------------------------------------------- small utils */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cellIndex(width: number, gx: number, gz: number): number {
  return gz * width + gx;
}

/* -------------------------------------------------------------- room specs */

/**
 * Rooms that belong to the ground of the place.
 *
 * The cellar is under the house, the garage is beside it, the barn, the yard
 * and the pitch stand on the land. Putting them upstairs made a farmhouse
 * with a barn on the first floor and a campsite with its tents in the roof.
 */
const GROUND_ANCHORED = new Set([
  'basement',
  'garage',
  'yard',
  'courtyard',
  'path',
  'campsite',
  'campfire',
  'tent',
  'cabin',
  'barn',
  'stable',
  'greenhouse',
  'chicken_coop',
]);

/** Rooms that belong at the top of the place. */
const TOP_ANCHORED = new Set(['attic', 'hayloft']);

/** Rooms that belong where the stairs are. */
const MIDDLE_ANCHORED = new Set(['stairwell']);

interface RoomSpec {
  type: string;
  /** Footprint in layout cells. */
  cw: number;
  ch: number;
  /** This room's number among the rooms of its type, counting from one. */
  instance: number;
  /** How many rooms of this type the map has. */
  typeCount: number;
  /** The floor the room belongs to. */
  floor: number;
  index: number;
}

/** A run of rooms of one kind: the eight classrooms of a school. */
interface RecipeGroup {
  type: string;
  cw: number;
  ch: number;
  rooms: RoomSpec[];
}

/**
 * Expands the map recipes into individual room specs and spreads them over
 * the floors.
 *
 * The recipes of a map are listed in storey order, and the list is read that
 * way: the hall of a house stays on the ground floor and the bedrooms go
 * above it. The rooms that belong to a particular storey — the cellar, the
 * attic, the stairwell — are placed there whatever the list says.
 */
function expandRooms(spec: MapSpec): RoomSpec[][] {
  const floors = clamp(Math.floor(spec.floors) || 1, 1, 3);
  const buckets: RoomSpec[][] = Array.from({ length: floors }, () => []);

  const groups: RecipeGroup[] = [];
  let index = 0;
  for (const recipe of spec.rooms) {
    const count = Math.max(1, Math.floor(recipe.count ?? 1));
    const cw = Math.max(2, Math.round((recipe.size?.[0] ?? 6) / CELL));
    const ch = Math.max(2, Math.round((recipe.size?.[1] ?? 5) / CELL));
    const rooms: RoomSpec[] = [];
    for (let i = 0; i < count; i++) {
      rooms.push({
        type: recipe.type,
        cw,
        ch,
        instance: i,
        typeCount: count,
        floor: -1,
        index: index++,
      });
    }
    groups.push({ type: recipe.type, cw, ch, rooms });
  }
  if (groups.length === 0) return buckets;

  // The rooms that belong to a storey are placed there first.
  const topCount = groups.filter((g) => TOP_ANCHORED.has(g.type)).length;
  for (const group of groups) {
    for (const room of group.rooms) {
      if (GROUND_ANCHORED.has(group.type)) room.floor = 0;
      else if (TOP_ANCHORED.has(group.type)) room.floor = floors - 1;
      else if (MIDDLE_ANCHORED.has(group.type)) room.floor = Math.min(1, floors - 1);
    }
  }

  // The rest of the rooms are spread over the floors in the order the map
  // lists them. A group is never split: the eight classrooms of a school are
  // eight classrooms, not four upstairs and four down.
  const upper = Math.max(1, floors - (topCount > 0 ? 1 : 0));
  const rest = groups.filter((g) => g.rooms[0].floor < 0);
  // The fill is counted in rooms, not in recipes: a school has eight
  // classrooms and they weigh eight rooms, not one.
  const restRooms = rest.reduce((a, g) => a + g.rooms.length, 0);
  const fill = Math.max(1, Math.ceil(restRooms / upper));
  let floor = 0;
  let used = 0;
  for (const group of rest) {
    if (used >= fill && floor < upper - 1) {
      floor++;
      used = 0;
    }
    for (const room of group.rooms) room.floor = floor;
    used += group.rooms.length;
  }

  for (const group of groups) {
    for (const room of group.rooms) {
      const target = buckets[clamp(room.floor, 0, floors - 1)];
      target.push(room);
    }
  }
  return buckets;
}

/* --------------------------------------------------------- the room graph */

/**
 * The rooms a room should adjoin.
 *
 * The recipes name the rooms, not the doors: if the kitchen opens onto the
 * pantry, the pantry opens onto the kitchen. This is the shape of the
 * building the map asked for, and the corridors are cut to it.
 */
export function roomAdjacency(spec: MapSpec): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string): void => {
    let set = adjacency.get(a);
    if (!set) {
      set = new Set();
      adjacency.set(a, set);
    }
    set.add(b);
    set = adjacency.get(b);
    if (!set) {
      set = new Set();
      adjacency.set(b, set);
    }
    set.add(a);
  };
  for (const recipe of spec.rooms) {
    for (const target of recipe.connects ?? []) link(recipe.type, target);
  }
  return adjacency;
}

/** The key two rooms are filed under, whichever order they are given in. */
function pairKey(a: number, b: number): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * The rooms of a floor that are declared to open onto one another.
 *
 * The recipes name the kinds of room, so the rooms of a kind are paired:
 * every room gets one door for every kind of room it should adjoin, and the
 * pairing spreads the doors so that no room carries all of them. Two doors
 * of one room therefore lead to two different rooms.
 */
function declaredPairs(
  rooms: PlacedRoom[],
  adjacency: Map<string, Set<string>>,
): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  const linked = new Set<string>();
  const degree = new Array<number>(rooms.length).fill(0);
  const kinds = new Map<number, Set<string>>();

  const remember = (room: number, kind: string): void => {
    let set = kinds.get(room);
    if (!set) {
      set = new Set();
      kinds.set(room, set);
    }
    set.add(kind);
  };

  for (let i = 0; i < rooms.length; i++) {
    const wanted = adjacency.get(rooms[i].type);
    if (!wanted) continue;
    for (const kind of [...wanted].sort()) {
      if (kinds.get(i)?.has(kind)) continue;
      // The room of that kind with the fewest doors of its own.
      let best = -1;
      let bestDegree = Infinity;
      for (let j = 0; j < rooms.length; j++) {
        if (j === i || rooms[j].type !== kind) continue;
        if (linked.has(pairKey(i, j))) continue;
        if (degree[j] < bestDegree) {
          bestDegree = degree[j];
          best = j;
        }
      }
      if (best < 0) continue;
      linked.add(pairKey(i, best));
      degree[i]++;
      degree[best]++;
      pairs.push([i, best]);
      remember(i, kind);
      remember(best, rooms[i].type);
    }
  }
  return pairs;
}

/* ------------------------------------------------------------------ BSP */

interface Leaf {
  x: number;
  z: number;
  w: number;
  h: number;
}

/** Splits a region into `count` leaves by repeatedly cutting the largest leaf. */
function splitRegion(region: Leaf, count: number, rng: Rng): Leaf[] {
  const leaves: Leaf[] = [{ ...region }];
  let guard = 0;
  while (leaves.length < count && guard++ < 4096) {
    let best = -1;
    let bestArea = -1;
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      const area = l.w * l.h;
      const splittable = (l.w >= 8 && l.h >= 4) || (l.h >= 8 && l.w >= 4);
      if (splittable && area > bestArea) {
        bestArea = area;
        best = i;
      }
    }
    if (best < 0) {
      // Nothing can be split cleanly — carve the largest leaf anyway so the
      // remaining rooms still get somewhere to live.
      let biggest = 0;
      for (let i = 1; i < leaves.length; i++) {
        if (leaves[i].w * leaves[i].h > leaves[biggest].w * leaves[biggest].h)
          biggest = i;
      }
      const l = leaves[biggest];
      if (l.w < 2 && l.h < 2) break;
      if (l.w >= l.h) {
        const cut = Math.max(1, Math.floor(l.w / 2));
        leaves.splice(
          biggest,
          1,
          { ...l, w: cut },
          { ...l, x: l.x + cut, w: l.w - cut },
        );
      } else {
        const cut = Math.max(1, Math.floor(l.h / 2));
        leaves.splice(
          biggest,
          1,
          { ...l, h: cut },
          { ...l, z: l.z + cut, h: l.h - cut },
        );
      }
      continue;
    }
    const l = leaves[best];
    const ratio = rng.float(0.38, 0.62);
    // Both halves must stay at least 4 cells wide/tall so every room keeps a
    // one-cell margin and the corridor lattice around it stays connected.
    if (l.w >= l.h) {
      const cut = clamp(Math.round(l.w * ratio), 4, l.w - 4);
      leaves.splice(best, 1, { ...l, w: cut }, { ...l, x: l.x + cut, w: l.w - cut });
    } else {
      const cut = clamp(Math.round(l.h * ratio), 4, l.h - 4);
      leaves.splice(best, 1, { ...l, h: cut }, { ...l, z: l.z + cut, h: l.h - cut });
    }
  }
  return leaves;
}

/* -------------------------------------------------------------- main plan */

export function planBuilding(spec: MapSpec, rng: Rng): BuildingPlan {
  const roomBuckets = expandRooms(spec);
  const floorCount = roomBuckets.length;

  // Grid size derived from the busiest floor so every floor fits its rooms.
  let needed = 0;
  for (const bucket of roomBuckets) {
    let sum = 0;
    for (const r of bucket) sum += (r.cw + 2) * (r.ch + 2);
    needed = Math.max(needed, sum);
  }
  // Generous headroom: the region has to hold every room *plus* the corridor
  // lattice that links them, otherwise the floor plan falls apart.
  const area = Math.max(160, needed * 2.4);
  const gridW = clamp(Math.ceil(Math.sqrt(area * 1.5)), 18, 40);
  const gridD = clamp(Math.ceil(Math.sqrt(area / 1.5)), 14, 32);

  // The stair shafts occupy a strip on the left edge of the region on every floor.
  const shaftCount = Math.max(0, floorCount - 1);
  const region: Leaf = {
    x: GRID_MARGIN,
    z: GRID_MARGIN,
    w: gridW - GRID_MARGIN * 2,
    h: gridD - GRID_MARGIN * 2,
  };
  const shaftX = region.x;
  // The column east of the shafts is kept free.
  //
  // The stairs open into it, and a room built over the opening left the
  // stairwell with no door at all: the flight could be walked but the
  // landing could not be reached, and the upper floors of the building were
  // cut off from the ground floor.
  const stairDoorColumn = shaftCount > 0 ? 1 : 0;
  const roomRegion: Leaf = {
    x: region.x + (shaftCount > 0 ? STAIR_CELLS_X + stairDoorColumn : 0),
    z: region.z,
    w: region.w - (shaftCount > 0 ? STAIR_CELLS_X + stairDoorColumn : 0),
    h: region.h,
  };

  const floors: FloorPlan[] = [];
  for (let f = 0; f < floorCount; f++) {
    floors.push({
      floor: f,
      baseY: f * FLOOR_HEIGHT,
      width: gridW,
      depth: gridD,
      cells: new Uint8Array(gridW * gridD),
      space: new Int32Array(gridW * gridD).fill(-1),
      rooms: [],
      roomSpace: [],
    });
  }

  const stairs: StairPlan[] = [];
  for (let i = 0; i < shaftCount; i++) {
    stairs.push({
      gx: shaftX,
      gz: region.z + i * STAIR_CELLS_Z,
      cellsX: STAIR_CELLS_X,
      cellsZ: STAIR_CELLS_Z,
      fromFloor: i,
      toFloor: i + 1,
    });
  }

  // --- reserve the shafts -------------------------------------------------
  const shaftSpaceId = (floor: number): number => STAIR_SPACE_BASE + floor;
  for (const stair of stairs) {
    for (const plan of floors) {
      for (let dz = 0; dz < stair.cellsZ; dz++) {
        for (let dx = 0; dx < stair.cellsX; dx++) {
          const idx = cellIndex(plan.width, stair.gx + dx, stair.gz + dz);
          plan.cells[idx] = CellKind.Stair;
          plan.space[idx] = shaftSpaceId(plan.floor);
        }
      }
    }
  }

  // --- place rooms --------------------------------------------------------
  for (let f = 0; f < floorCount; f++) {
    const plan = floors[f];
    const bucket = roomBuckets[f];
    if (bucket.length === 0) continue;
    const leaves = splitRegion(roomRegion, bucket.length, rng);
    const order = leaves
      .map((leaf, i) => ({ leaf, i }))
      .sort((a, b) => b.leaf.w * b.leaf.h - a.leaf.w * a.leaf.h);
    const sortedRooms = bucket.slice().sort((a, b) => b.cw * b.ch - a.cw * a.ch);

    const free = leaves.map(() => true);
    for (const room of sortedRooms) {
      let pick = -1;
      for (let i = 0; i < order.length; i++) {
        if (!free[i]) continue;
        const leaf = order[i].leaf;
        if (room.cw + 2 <= leaf.w && room.ch + 2 <= leaf.h) {
          pick = i;
          break;
        }
      }
      if (pick < 0) {
        for (let i = 0; i < order.length; i++) {
          if (free[i]) {
            pick = i;
            break;
          }
        }
      }
      if (pick < 0) break;
      free[pick] = false;

      const leaf = order[pick].leaf;
      const cw = clamp(room.cw, 2, Math.max(2, leaf.w - 2));
      const ch = clamp(room.ch, 2, Math.max(2, leaf.h - 2));
      const marginX = Math.max(0, Math.floor((leaf.w - cw) / 2));
      const marginZ = Math.max(0, Math.floor((leaf.h - ch) / 2));
      const gx = leaf.x + marginX;
      const gz = leaf.z + marginZ;

      const archetype = getArchetype(room.type, spec.buildingStyle);
      // A room whose type has no archetype of its own is named after its
      // type, so the floor plan reads "Hobby Room" and not "Room 5".
      const label =
        archetype === FALLBACK_ARCHETYPE
          ? room.type
              .split(/[_\s-]+/)
              .filter(Boolean)
              .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
              .join(' ') || 'Room'
          : archetype.name;
      // The rooms of one kind are numbered among themselves. The second
      // classroom of a school is "Classroom 2", not "Room 7", and a room
      // that is the only one of its kind carries no number at all.
      const name = room.typeCount > 1 ? `${label} ${room.instance + 1}` : label;
      const minX = gx * CELL;
      const maxX = (gx + cw) * CELL;
      const minZ = gz * CELL;
      const maxZ = (gz + ch) * CELL;
      const spaceId = plan.roomSpace.length + 1;

      const placed: PlacedRoom = {
        id: `${spec.id}-f${f}-r${plan.rooms.length}`,
        type: room.type,
        name,
        pos: { x: (minX + maxX) / 2, y: plan.baseY, z: (minZ + maxZ) / 2 },
        size: { x: maxX - minX, y: WALL_HEIGHT, z: maxZ - minZ },
        floor: f,
        surface: archetype.surface,
        rect: { minX, maxX, minZ, maxZ },
        baseY: plan.baseY,
        tint: 0,
        purpose: archetype.purpose,
      };
      plan.rooms.push(placed);
      plan.roomSpace.push(spaceId);

      for (let dz = 0; dz < ch; dz++) {
        for (let dx = 0; dx < cw; dx++) {
          const idx = cellIndex(plan.width, gx + dx, gz + dz);
          plan.cells[idx] = CellKind.Room;
          plan.space[idx] = spaceId;
        }
      }
    }
  }

  // --- carve corridors ----------------------------------------------------
  const doorways: DoorwayEdge[] = [];
  const adjacency = roomAdjacency(spec);
  for (const plan of floors) {
    carveFloor(plan, stairs, doorways, rng, adjacency);
  }

  // --- the front door -----------------------------------------------------
  // The room whose wall reaches furthest towards the -Z edge becomes the
  // entrance, and the door is cut in that wall: the wall the van is parked
  // against. The door used to be cut in the far wall of the same room, so
  // the truck stood on the wrong side of the building and the investigators
  // had to walk round it to get in.
  const ground = floors[0];
  if (ground.rooms.length > 0) {
    let best = 0;
    for (let i = 1; i < ground.rooms.length; i++) {
      if (ground.rooms[i].rect.minZ < ground.rooms[best].rect.minZ) best = i;
    }
    const room = ground.rooms[best];
    const gx0 = Math.round(room.rect.minX / CELL);
    const gx1 = Math.round(room.rect.maxX / CELL) - 1;
    const gz0 = Math.round(room.rect.minZ / CELL);
    if (gx1 >= gx0) {
      const gxMid = Math.floor((gx0 + gx1) / 2);
      const cell = cellIndex(ground.width, gxMid, gz0);
      // The wall builder generates each shared edge from ONE side (the
      // lower cell index). When a corridor wraps in front of the entrance
      // room, that side is the corridor cell, and a doorway indexed only
      // under the room cell never matches the edge — the front door
      // silently never exists and the building ships sealed
      // (bleasdale/sunny_meadows @20251214). Index the doorway under the
      // cell in front of the room as well, like every interior doorway:
      // whichever side builds the edge, the candidates are there.
      doorways.push({
        a: cell,
        b: gz0 > 0 ? cellIndex(ground.width, gxMid, gz0 - 1) : -1,
        floor: ground.floor,
        axis: 'x',
        fixed: room.rect.minZ,
        along: (gxMid + 0.5) * CELL,
      });
    }
  }

  // --- walls --------------------------------------------------------------
  const walls = buildWallRuns(floors, stairs, doorways, rng);

  // --- bounds -------------------------------------------------------------
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const plan of floors) {
    for (const room of plan.rooms) {
      minX = Math.min(minX, room.rect.minX);
      maxX = Math.max(maxX, room.rect.maxX);
      minZ = Math.min(minZ, room.rect.minZ);
      maxZ = Math.max(maxZ, room.rect.maxZ);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minZ = 0;
    maxX = CELL;
    maxZ = CELL;
  }
  minX -= WALL_THICKNESS;
  minZ -= WALL_THICKNESS;
  maxX += WALL_THICKNESS;
  maxZ += WALL_THICKNESS;

  return {
    floors,
    stairs,
    width: gridW,
    depth: gridD,
    doorways,
    walls,
    bounds: {
      min: { x: minX, y: 0, z: minZ },
      max: { x: maxX, y: floorCount * FLOOR_HEIGHT, z: maxZ },
    },
  };
}

/* ------------------------------------------------------------- corridors */

interface SpaceConn {
  id: number;
  /** free cell -> the space cell it touches. */
  border: Map<number, number>;
}

function carveFloor(
  plan: FloorPlan,
  stairs: StairPlan[],
  doorways: DoorwayEdge[],
  rng: Rng,
  adjacency: Map<string, Set<string>>,
): void {
  const { width, depth, cells, space } = plan;
  const total = width * depth;
  const free = new Uint8Array(total);
  for (let i = 0; i < total; i++) free[i] = cells[i] === CellKind.Empty ? 1 : 0;

  const conns: SpaceConn[] = [];
  // Which space each room of the floor is, so that the doors can be cut
  // between the rooms the map names even when a room has no corridor at all
  // and the spaces and the rooms no longer count the same.
  const roomConn: number[] = [];

  // Rooms.
  for (let r = 0; r < plan.rooms.length; r++) {
    const conn: SpaceConn = { id: plan.roomSpace[r], border: new Map() };
    for (let gz = 0; gz < depth; gz++) {
      for (let gx = 0; gx < width; gx++) {
        const idx = cellIndex(width, gx, gz);
        if (cells[idx] !== CellKind.Room || space[idx] !== conn.id) continue;
        for (const [dx, dz] of NEIGHBOURS) {
          const nx = gx + dx;
          const nz = gz + dz;
          if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
          const nIdx = cellIndex(width, nx, nz);
          if (free[nIdx]) conn.border.set(nIdx, idx);
        }
      }
    }
    roomConn.push(conn.border.size > 0 ? conns.length : -1);
    if (conn.border.size > 0) conns.push(conn);
  }

  // The stairwell of this floor: one space for every door of it.
  //
  // The middle floor of a building has two doors into the stairwell — the
  // top of the flight below and the bottom of the flight above — and they
  // have to be joined by a corridor, or the two landings are two rooms with
  // no way between them.
  const shaftDoorCells: Array<{ stair: StairPlan; gz: number }> = [];
  for (const stair of stairs) {
    if (stair.fromFloor === plan.floor) shaftDoorCells.push({ stair, gz: stair.gz });
    if (stair.toFloor === plan.floor)
      shaftDoorCells.push({ stair, gz: stair.gz + STAIR_CELLS_Z - 1 });
  }
  let shaftDoor = 0;
  for (const { stair, gz } of shaftDoorCells) {
    const eastX = stair.gx + stair.cellsX;
    if (eastX >= width) continue;
    const shaftCell = cellIndex(width, eastX - 1, gz);
    const freeCell = cellIndex(width, eastX, gz);
    if (cells[freeCell] !== CellKind.Empty) continue;
    const conn: SpaceConn = {
      id: STAIR_SPACE_BASE + plan.floor + shaftDoor,
      border: new Map(),
    };
    shaftDoor++;
    conn.border.set(freeCell, shaftCell);
    doorways.push(makeDoorway(plan, shaftCell, freeCell));
    conns.push(conn);
  }

  if (conns.length === 0) return;

  // BFS over the free cells from every space, then connect the spaces.
  interface Link {
    a: number;
    b: number;
    length: number;
    path: number[];
  }
  const links: Link[] = [];

  for (let s = 0; s < conns.length; s++) {
    const source = conns[s];
    const dist = new Map<number, number>();
    const parent = new Map<number, number>();
    const queue: number[] = [];
    for (const cell of source.border.keys()) {
      if (!dist.has(cell)) {
        dist.set(cell, 0);
        queue.push(cell);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head];
      const gx = idx % width;
      const gz = Math.floor(idx / width);
      const d = dist.get(idx) as number;
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
        const nIdx = cellIndex(width, nx, nz);
        if (!free[nIdx] || dist.has(nIdx)) continue;
        dist.set(nIdx, d + 1);
        parent.set(nIdx, idx);
        queue.push(nIdx);
      }
    }

    for (let t = s + 1; t < conns.length; t++) {
      const target = conns[t];
      let bestCell = -1;
      let bestLen = Infinity;
      for (const cell of target.border.keys()) {
        const d = dist.get(cell);
        if (d === undefined) continue;
        if (d < bestLen) {
          bestLen = d;
          bestCell = cell;
        }
      }
      if (bestCell < 0) continue;
      const path: number[] = [];
      let cur: number | undefined = bestCell;
      while (cur !== undefined) {
        path.push(cur);
        cur = parent.get(cur);
      }
      path.reverse();
      links.push({ a: s, b: t, length: path.length, path });
    }
  }

  if (links.length === 0) return;

  // The doors the map asked for.
  //
  // Every room opens onto the rooms its recipe names, and the corridors are
  // cut to reach them, so the floor plan reads as the building the map
  // describes rather than as a set of boxes with doors between them.
  const parent = new Array<number>(conns.length).fill(0).map((_, i) => i);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    while (parent[x] !== root) {
      const next = parent[x];
      parent[x] = root;
      x = next;
    }
    return root;
  };
  const join = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const chosen: Link[] = [];
  const used = new Set<Link>();
  const byPair = new Map<string, Link>();
  for (const link of links) byPair.set(pairKey(link.a, link.b), link);

  for (const [a, b] of declaredPairs(plan.rooms, adjacency)) {
    const roomA = roomConn[a];
    const roomB = roomConn[b];
    if (roomA < 0 || roomB < 0) continue;
    const link = byPair.get(pairKey(roomA, roomB));
    if (!link) continue;
    chosen.push(link);
    used.add(link);
    join(link.a, link.b);
  }

  // Whatever is still apart is joined by the shortest corridors there are:
  // the stairs have to reach the floor and no room may be sealed off. These
  // are the service corridors, and they are the only doors the map did not
  // ask for.
  //
  // What is left is counted in rooms rather than in corridors: the doors the
  // map asked for already join most of the building, and a budget of
  // corridors ran out before the stairwell had been reached.
  let parts = new Set(conns.map((_, i) => find(i))).size;
  const sorted = [...links].sort((a, b) => a.length - b.length);
  for (const link of sorted) {
    if (parts <= 1) break;
    if (used.has(link)) continue;
    const ra = find(link.a);
    const rb = find(link.b);
    if (ra === rb) continue;
    parent[ra] = rb;
    chosen.push(link);
    used.add(link);
    parts--;
  }

  // Carve.
  for (const link of chosen) {
    const a = conns[link.a];
    const b = conns[link.b];
    for (const cell of link.path) {
      cells[cell] = CellKind.Corridor;
      space[cell] = -3;
      free[cell] = 0;
    }
    const first = link.path[0];
    const last = link.path[link.path.length - 1];
    const aCell = a.border.get(first);
    const bCell = b.border.get(last);
    if (aCell !== undefined) {
      doorways.push(makeDoorway(plan, aCell, first));
    }
    if (bCell !== undefined) {
      doorways.push(makeDoorway(plan, bCell, last));
    }
  }

  // Merge touching corridors into shared spaces so they do not wall each other off.
  const corridorSpace = new Map<number, number>();
  let nextSpace = plan.roomSpace.length + 1000;
  for (let idx = 0; idx < total; idx++) {
    if (cells[idx] !== CellKind.Corridor) continue;
    if (corridorSpace.has(idx)) continue;
    const id = nextSpace++;
    const stack = [idx];
    corridorSpace.set(idx, id);
    while (stack.length > 0) {
      const cur = stack.pop() as number;
      const gx = cur % width;
      const gz = Math.floor(cur / width);
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
        const nIdx = cellIndex(width, nx, nz);
        if (cells[nIdx] !== CellKind.Corridor || corridorSpace.has(nIdx)) continue;
        corridorSpace.set(nIdx, id);
        stack.push(nIdx);
      }
    }
  }
  for (const [idx, id] of corridorSpace) space[idx] = id;
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Builds the doorway record for the edge between two adjacent cells. */
function makeDoorway(plan: FloorPlan, a: number, b: number): DoorwayEdge {
  const width = plan.width;
  const ax = a % width;
  const az = Math.floor(a / width);
  const bx = b % width;
  const bz = Math.floor(b / width);
  if (Math.abs(ax - bx) === 1) {
    // Vertical edge: the wall runs along Z.
    const fixed = Math.max(ax, bx) * CELL;
    return { a, b, floor: plan.floor, axis: 'z', fixed, along: (az + 0.5) * CELL };
  }
  const fixed = Math.max(az, bz) * CELL;
  return { a, b, floor: plan.floor, axis: 'x', fixed, along: (ax + 0.5) * CELL };
}

/* ---------------------------------------------------------------- walls */

interface RawEdge {
  axis: 'x' | 'z';
  fixed: number;
  along: number;
  exterior: boolean;
  farSpace: number;
  /** Index of the room that owns this edge, -1 for corridors and shafts. */
  owner: number;
  opening?: OpeningSpec;
}

function buildWallRuns(
  floors: FloorPlan[],
  stairs: StairPlan[],
  doorways: DoorwayEdge[],
  rng: Rng,
): WallRun[] {
  const runs: WallRun[] = [];

  // Centre of the building in world space — used to decide which faces are "outward".
  let cx = 0;
  let cz = 0;
  let count = 0;
  for (const plan of floors) {
    for (const room of plan.rooms) {
      cx += room.pos.x;
      cz += room.pos.z;
      count++;
    }
  }
  if (count > 0) {
    cx /= count;
    cz /= count;
  }

  // A cell can carry more than one doorway, so keep a list per cell.
  const doorwayByCell = new Map<string, DoorwayEdge[]>();
  const indexDoorway = (cell: number, door: DoorwayEdge): void => {
    const key = `${cell}`;
    const list = doorwayByCell.get(key);
    if (list) list.push(door);
    else doorwayByCell.set(key, [door]);
  };
  for (const d of doorways) {
    indexDoorway(d.a, d);
    // The wall edge may be generated from either side of the doorway, so index
    // both cells of the pair.
    if (d.b >= 0) indexDoorway(d.b, d);
  }

  for (const plan of floors) {
    const { width, depth, cells, space } = plan;
    const edges: RawEdge[] = [];

    for (let gz = 0; gz < depth; gz++) {
      for (let gx = 0; gx < width; gx++) {
        const idx = cellIndex(width, gx, gz);
        const kind = cells[idx];
        if (kind === CellKind.Empty || kind === CellKind.Stair) continue;
        const mySpace = space[idx];

        for (const [dx, dz, axis] of DIRECTIONS) {
          const nx = gx + dx;
          const nz = gz + dz;
          const outside = nx < 0 || nz < 0 || nx >= width || nz >= depth;
          const nIdx = outside ? -1 : cellIndex(width, nx, nz);
          const nKind = outside ? CellKind.Empty : cells[nIdx];
          if (!outside && nKind === CellKind.Stair) continue; // shafts own their walls
          if (!outside && nKind !== CellKind.Empty) {
            // Shared edge between two spaces: only build it once.
            if (nIdx < idx) continue;
            if (space[nIdx] === mySpace) continue;
          }

          const fixed =
            axis === 'z' ? Math.max(gx, nx) * CELL : Math.max(gz, nz) * CELL;
          const along = axis === 'z' ? gz : gx;
          const farSpace = outside
            ? OUTSIDE_SPACE
            : nKind === CellKind.Empty
              ? VOID_SPACE
              : space[nIdx];
          const edge: RawEdge = {
            axis,
            fixed,
            along,
            exterior: true,
            farSpace,
            owner: kind === CellKind.Room ? roomIndexAt(plan, idx) : -1,
          };

          // Doorway?
          const candidates = doorwayByCell.get(`${idx}`);
          const door = candidates?.find((d) => matchesEdge(d, axis, fixed, along));
          if (door) {
            edge.opening = {
              offset: 0,
              width: DOOR_WIDTH,
              sill: 0,
              height: DOOR_HEIGHT,
              kind: 'door',
            };
          } else if (
            kind === CellKind.Room &&
            farSpace !== mySpace &&
            nKind === CellKind.Empty &&
            WINDOW_ROOMS.has(roomTypeAt(plan, idx))
          ) {
            // Window: only on faces that look away from the building centre.
            const room = roomAt(plan, idx);
            const outward = room ? outwardness(room, axis, dx, dz, cx, cz) : 0;
            if (outward > 0.15) {
              edge.opening = {
                offset: 0,
                width: Math.min(1.3, CELL - 0.6),
                sill: WINDOW_SILL,
                height: WINDOW_HEIGHT,
                kind: 'window',
                // Which way is out of the window: the way the cell outside
                // the wall lies from the room.
                outward: {
                  x: axis === 'z' ? dx : 0,
                  z: axis === 'x' ? dz : 0,
                },
              };
            }
          }
          edges.push(edge);
        }
      }
    }

    // Shaft walls: the shaft keeps its own perimeter so the stairwell stays open.
    for (const stair of stairs) {
      const touches = stair.fromFloor === plan.floor || stair.toFloor === plan.floor;
      if (!touches) continue;
      const doorRow =
        stair.fromFloor === plan.floor ? stair.gz : stair.gz + STAIR_CELLS_Z - 1;
      const x0 = stair.gx * CELL;
      const x1 = (stair.gx + stair.cellsX) * CELL;
      const z0 = stair.gz * CELL;
      const z1 = (stair.gz + stair.cellsZ) * CELL;

      // West side.
      runs.push({
        axis: 'z',
        fixed: x0,
        start: z0,
        end: z1,
        baseY: plan.baseY,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: false,
        farSpace: VOID_SPACE,
        roomIndex: -1,
        floor: plan.floor,
        openings: [],
      });
      // North side.
      runs.push({
        axis: 'x',
        fixed: z1,
        start: x0,
        end: x1,
        baseY: plan.baseY,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: false,
        farSpace: VOID_SPACE,
        roomIndex: -1,
        floor: plan.floor,
        openings: [],
      });
      // South side.
      runs.push({
        axis: 'x',
        fixed: z0,
        start: x0,
        end: x1,
        baseY: plan.baseY,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: false,
        farSpace: VOID_SPACE,
        roomIndex: -1,
        floor: plan.floor,
        openings: [],
      });
      // East side, split around the doorway row.
      //
      // The opening is part of the run and not only a record of a doorway:
      // the run is what is built and what the navigation grid reads, so a
      // stairwell whose wall run had no opening in it was a stairwell with
      // no way in, and the flight above it could not be reached at all.
      const eastFixed = x1;
      const doorZ = (doorRow + 0.5) * CELL;
      runs.push({
        axis: 'z',
        fixed: eastFixed,
        start: z0,
        end: doorZ + DOOR_WIDTH / 2,
        baseY: plan.baseY,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: false,
        farSpace: VOID_SPACE,
        roomIndex: -1,
        floor: plan.floor,
        openings: [
          {
            offset: doorZ - z0,
            width: DOOR_WIDTH,
            sill: 0,
            height: DOOR_HEIGHT,
            kind: 'door',
          },
        ],
      });
      runs.push({
        axis: 'z',
        fixed: eastFixed,
        start: doorZ + DOOR_WIDTH / 2,
        end: z1,
        baseY: plan.baseY,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: false,
        farSpace: VOID_SPACE,
        roomIndex: -1,
        floor: plan.floor,
        openings: [],
      });
    }

    // Merge collinear edges into continuous runs.
    for (const run of mergeEdges(edges)) {
      run.baseY = plan.baseY;
      run.floor = plan.floor;
      runs.push(run);
    }
  }

  // Nudge the window placement with the seeded rng so no two maps look identical.
  for (const run of runs) {
    for (const opening of run.openings) {
      if (opening.kind === 'window') {
        opening.width = clamp(opening.width + rng.float(-0.08, 0.08), 0.7, CELL - 0.4);
      }
    }
  }

  return runs;
}

const DIRECTIONS: ReadonlyArray<readonly [number, number, 'x' | 'z']> = [
  [1, 0, 'z'],
  [-1, 0, 'z'],
  [0, 1, 'x'],
  [0, -1, 'x'],
];

function matchesEdge(
  door: DoorwayEdge,
  axis: 'x' | 'z',
  fixed: number,
  along: number,
): boolean {
  if (door.axis !== axis) return false;
  if (Math.abs(door.fixed - fixed) > 0.001) return false;
  const cellAlong = Math.floor(door.along / CELL);
  return cellAlong === along;
}

function roomAt(plan: FloorPlan, cellIdx: number): PlacedRoom | undefined {
  const spaceId = plan.space[cellIdx];
  for (let i = 0; i < plan.rooms.length; i++) {
    if (plan.roomSpace[i] === spaceId) return plan.rooms[i];
  }
  return undefined;
}

function roomTypeAt(plan: FloorPlan, cellIdx: number): string {
  return roomAt(plan, cellIdx)?.type ?? '';
}

/** Index of the room that owns a cell, -1 when the cell is not part of a room. */
function roomIndexAt(plan: FloorPlan, cellIdx: number): number {
  const spaceId = plan.space[cellIdx];
  for (let i = 0; i < plan.rooms.length; i++) {
    if (plan.roomSpace[i] === spaceId) return i;
  }
  return -1;
}

/** How strongly a wall faces away from the building centre (1 = fully outward). */
function outwardness(
  room: PlacedRoom,
  axis: 'x' | 'z',
  dx: number,
  dz: number,
  cx: number,
  cz: number,
): number {
  const roomX = room.pos.x;
  const roomZ = room.pos.z;
  if (axis === 'z') {
    const dir = dx > 0 ? 1 : -1;
    const dist = roomX - cx;
    return dist === 0 ? 0 : dir * Math.sign(dist) * Math.min(1, Math.abs(dist) / 6);
  }
  const dir = dz > 0 ? 1 : -1;
  const dist = roomZ - cz;
  return dist === 0 ? 0 : dir * Math.sign(dist) * Math.min(1, Math.abs(dist) / 6);
}

/** Groups collinear edges into continuous wall runs. */
function mergeEdges(edges: RawEdge[]): WallRun[] {
  const groups = new Map<string, RawEdge[]>();
  for (const edge of edges) {
    const key = `${edge.axis}|${edge.fixed}|${edge.exterior ? 1 : 0}|${edge.farSpace}|${edge.owner}`;
    const list = groups.get(key);
    if (list) list.push(edge);
    else groups.set(key, [edge]);
  }

  const runs: WallRun[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.along - b.along);
    let current: RawEdge[] = [];
    const flush = (): void => {
      if (current.length === 0) return;
      const first = current[0];
      const last = current[current.length - 1];
      const axis = first.axis;
      const start = first.along * CELL;
      const end = (last.along + 1) * CELL;
      const openings: OpeningSpec[] = [];
      for (const edge of current) {
        if (!edge.opening) continue;
        openings.push({ ...edge.opening, offset: (edge.along + 0.5) * CELL - start });
      }
      runs.push({
        axis,
        fixed: first.fixed,
        start,
        end,
        baseY: 0,
        height: WALL_HEIGHT,
        thickness: WALL_THICKNESS,
        exterior: first.exterior,
        farSpace: first.farSpace,
        roomIndex: first.owner,
        floor: 0,
        openings,
      });
      current = [];
    };

    for (const edge of list) {
      if (current.length === 0) {
        current.push(edge);
        continue;
      }
      const prev = current[current.length - 1];
      const contiguous = edge.along === prev.along + 1;
      const bothSolid = !prev.opening && !edge.opening;
      if (contiguous && bothSolid) current.push(edge);
      else {
        flush();
        current.push(edge);
      }
    }
    flush();
  }
  return runs;
}

/* --------------------------------------------------------------- helpers */

/** True when the cell is inside the given world rect. */
export function rectContains(rect: Rect, x: number, z: number): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}
