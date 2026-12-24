/**
 * Geometry and navigation helpers for the ghost AI.
 *
 * Nothing here allocates on the hot path: callers pass in their own scratch
 * objects and the helpers mutate them in place, so the ghost controller can run
 * every frame without producing garbage.
 */

import type { Vec3 } from '../../core/types';
import type { DoorDef, LightInstance, PropInstance } from '../data/schema';
import type { LevelData, PlacedRoom } from '../level/types';

/** Horizontal (XZ) distance between two points. */
export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Squared horizontal distance — avoids the square root in tight loops. */
export function dist2DSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Full 3D distance between two points. */
export function dist3D(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Segment vs axis aligned box (Liang-Barsky). No allocation. */
function segmentHitsAabb(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): boolean {
  let tmin = 0;
  let tmax = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  if (dx === 0) {
    if (ax < minX || ax > maxX) return false;
  } else {
    const t1 = (minX - ax) / dx;
    const t2 = (maxX - ax) / dx;
    const lo = t1 < t2 ? t1 : t2;
    const hi = t1 < t2 ? t2 : t1;
    if (lo > tmin) tmin = lo;
    if (hi < tmax) tmax = hi;
    if (tmin > tmax) return false;
  }

  if (dy === 0) {
    if (ay < minY || ay > maxY) return false;
  } else {
    const t1 = (minY - ay) / dy;
    const t2 = (maxY - ay) / dy;
    const lo = t1 < t2 ? t1 : t2;
    const hi = t1 < t2 ? t2 : t1;
    if (lo > tmin) tmin = lo;
    if (hi < tmax) tmax = hi;
    if (tmin > tmax) return false;
  }

  if (dz === 0) {
    if (az < minZ || az > maxZ) return false;
  } else {
    const t1 = (minZ - az) / dz;
    const t2 = (maxZ - az) / dz;
    const lo = t1 < t2 ? t1 : t2;
    const hi = t1 < t2 ? t2 : t1;
    if (lo > tmin) tmin = lo;
    if (hi < tmax) tmax = hi;
    if (tmin > tmax) return false;
  }

  return true;
}

/** Segment vs a box that may be rotated around Y. */
function segmentHitsBox(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  rotY: number,
): boolean {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const dax = ax - cx;
  const daz = az - cz;
  const dbx = bx - cx;
  const dbz = bz - cz;
  // world -> box local (inverse Y rotation); the box only turns about Y, so
  // Y passes through untouched.
  const lax = dax * cos + daz * sin;
  const laz = -dax * sin + daz * cos;
  const lbx = dbx * cos + dbz * sin;
  const lbz = -dbx * sin + dbz * cos;
  return segmentHitsAabb(
    lax,
    ay - cy,
    laz,
    lbx,
    by - cy,
    lbz,
    -hx,
    -hy,
    -hz,
    hx,
    hy,
    hz,
  );
}

/** Cheap overlap test between the segment's bounding box and an axis aligned box. */
function segmentBoxOverlaps(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): boolean {
  const segMinX = ax < bx ? ax : bx;
  const segMaxX = ax < bx ? bx : ax;
  const segMinZ = az < bz ? az : bz;
  const segMaxZ = az < bz ? bz : az;
  return segMaxX >= minX && segMinX <= maxX && segMaxZ >= minZ && segMinZ <= maxZ;
}

/**
 * True when nothing opaque stands between the two points.
 *
 * Walls, furniture and closed doors block the view; the ghost uses this to know
 * whether a player can see it and whether it should stay out of sight.
 */
export function hasLineOfSight(level: LevelData, from: Vec3, to: Vec3): boolean {
  const colliders = level.colliders;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.occludes === false) continue;
    const r = Math.sqrt(c.half.x * c.half.x + c.half.z * c.half.z);
    if (
      !segmentBoxOverlaps(
        from.x,
        from.z,
        to.x,
        to.z,
        c.pos.x - r,
        c.pos.z - r,
        c.pos.x + r,
        c.pos.z + r,
      )
    ) {
      continue;
    }
    if (
      segmentHitsBox(
        from.x,
        from.y,
        from.z,
        to.x,
        to.y,
        to.z,
        c.pos.x,
        c.pos.y,
        c.pos.z,
        c.half.x,
        c.half.y,
        c.half.z,
        c.rotY,
      )
    ) {
      return false;
    }
  }

  const doors = level.doors;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.open) continue;
    const half = d.width * 0.5;
    const halfH = d.height * 0.5;
    if (
      segmentHitsBox(
        from.x,
        from.y,
        from.z,
        to.x,
        to.y,
        to.z,
        d.pos.x,
        d.pos.y + halfH,
        d.pos.z,
        half,
        halfH,
        0.12,
        d.rotY,
      )
    ) {
      return false;
    }
  }

  return true;
}

/** The room the point sits in, or null when it is in a corridor. */
export function roomAt(level: LevelData, pos: Vec3): PlacedRoom | null {
  const rooms = level.rooms;
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    const rect = r.rect;
    if (
      pos.x >= rect.minX &&
      pos.x <= rect.maxX &&
      pos.z >= rect.minZ &&
      pos.z <= rect.maxZ
    ) {
      return r;
    }
  }
  return null;
}

/** Writes the centre of a room into `out`. */
export function roomCentre(room: PlacedRoom, out: Vec3): Vec3 {
  const rect = room.rect;
  out.x = (rect.minX + rect.maxX) * 0.5;
  out.y = room.baseY;
  out.z = (rect.minZ + rect.maxZ) * 0.5;
  return out;
}

/**
 * Nearest prop of one of the given kinds within `maxDist`, or null.
 *
 * `avoid` holds the props that have already been dealt with, so a ghost
 * that throws several objects at once picks a different one each time.
 */
export function nearestProp(
  level: LevelData,
  kinds: readonly string[],
  pos: Vec3,
  maxDist: number,
  avoid?: ReadonlySet<string>,
): PropInstance | null {
  const props = level.props;
  let best: PropInstance | null = null;
  let bestDist = maxDist * maxDist;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!kinds.includes(p.kind)) continue;
    if (avoid?.has(p.id)) continue;
    const d = dist2DSq(pos.x, pos.z, p.pos.x, p.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/** Nearest light source within `maxDist`, or null. */
export function nearestLight(
  level: LevelData,
  pos: Vec3,
  maxDist: number,
): LightInstance | null {
  const lights = level.lights;
  let best: LightInstance | null = null;
  let bestDist = maxDist * maxDist;
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    if (l.intensity <= 0.05) continue;
    const d = dist2DSq(pos.x, pos.z, l.pos.x, l.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = l;
    }
  }
  return best;
}

/** Nearest door within `maxDist`, or null. */
export function nearestDoor(
  level: LevelData,
  pos: Vec3,
  maxDist: number,
): DoorDef | null {
  const doors = level.doors;
  let best: DoorDef | null = null;
  let bestDist = maxDist * maxDist;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    const dd = dist2DSq(pos.x, pos.z, d.pos.x, d.pos.z);
    if (dd < bestDist) {
      bestDist = dd;
      best = d;
    }
  }
  return best;
}

/**
 * Walks `pos` along `path` and returns the index of the next waypoint.
 * The position is mutated in place; nothing is allocated.
 */
export function advancePath(
  path: readonly Vec3[],
  index: number,
  pos: Vec3,
  speed: number,
  dt: number,
): number {
  let remaining = speed * dt;
  let i = index;
  while (i < path.length && remaining > 1e-6) {
    const w = path[i];
    const dx = w.x - pos.x;
    const dz = w.z - pos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-4) {
      i++;
      continue;
    }
    const move = remaining < d ? remaining : d;
    pos.x += (dx / d) * move;
    pos.z += (dz / d) * move;
    // Follow the waypoint's height so the ghost can climb a staircase: without
    // this it is trapped on the floor it spawned on.
    pos.y += (w.y - pos.y) * (move / d);
    remaining -= move;
    if (move >= d - 1e-6) i++;
    else break;
  }
  return i;
}

/** Steers straight at `target` without a path. Returns the distance covered. */
export function steerTo(pos: Vec3, target: Vec3, speed: number, dt: number): number {
  const dx = target.x - pos.x;
  const dz = target.z - pos.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-5) return 0;
  const move = speed * dt < d ? speed * dt : d;
  pos.x += (dx / d) * move;
  pos.z += (dz / d) * move;
  // Rise or fall towards the target so a straight-line chase can still reach a
  // player on another floor.
  pos.y += (target.y - pos.y) * (move / d);
  return move;
}

/**
 * The temperature of each kind of room, in degrees Celsius.
 *
 * The game has no thermostat the ghost can read, so the room's own kind is
 * what decides: a cellar is below freezing, a boiler room is warm enough to
 * sweat in, and everything else is an ordinary house. The Hantu is the only
 * ghost that reads it.
 */
const ROOM_TEMPERATURE: Readonly<Record<string, number>> = {
  basement: -6,
  morgue: -4,
  cell: 1,
  cell_block: 3,
  yard: 3,
  path: 4,
  greenhouse: 24,
  hayloft: 5,
  campsite: 5,
  barn: 6,
  garage: 6,
  attic: 7,
  stable: 8,
  campfire: 15,
  bathroom: 19,
  dining_room: 19,
  kitchen: 22,
  laundry_room: 20,
  living_room: 20,
  utility_room: 27,
  boiler_room: 28,
};

/** The temperature of a room nobody has an opinion about. */
const DEFAULT_TEMPERATURE = 18;

/**
 * The temperature of the room a point is in, in degrees Celsius.
 *
 * A point in a corridor has no room, so it gets the ordinary house
 * temperature: a hallway is not a cellar and not a kitchen.
 */
export function temperatureAt(level: LevelData, pos: Vec3): number {
  const room = roomAt(level, pos);
  if (!room) return DEFAULT_TEMPERATURE;
  const found = ROOM_TEMPERATURE[normaliseRoomType(room.type)];
  return found === undefined ? DEFAULT_TEMPERATURE : found;
}

/** Room archetype names are compared without separators. */
export function normaliseRoomType(type: string): string {
  let out = '';
  for (let i = 0; i < type.length; i++) {
    const c = type.charCodeAt(i);
    const lower = c >= 65 && c <= 90 ? c + 32 : c;
    if (lower >= 97 && lower <= 122) out += String.fromCharCode(lower);
  }
  return out;
}
