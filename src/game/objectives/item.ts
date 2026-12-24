/**
 * The objective item: where it goes, what it is made of, how it behaves.
 *
 * An objective item is the physical half of a contract. The bone, the urn and the
 * relic all exist in the world as a real object that a player finds, picks up,
 * carries and drops again.
 *
 * PLACEMENT
 * The item must be in the same place on the host and on every client, because the
 * host and the clients rebuild the level from the same seed. Placement therefore
 * never touches Math.random or Date.now: it uses the seeded Rng from
 * src/core/rng, seeded from the contract seed mixed with the item kind, and it
 * picks a room out of level.rooms and then a point inside that room's footprint.
 * The point is verified against the room rectangle so the item can never end up
 * inside a wall.
 *
 * MESH
 * The model itself is built procedurally in ./meshes.ts. The mesh handed to the
 * caller is a THREE.Group whose origin sits on the floor, so the caller can add
 * it straight to the level group: `level.group.add(item.mesh)`.
 *
 * PHYSICS
 * The item has two physical states. Lying on the floor it rests on the finished
 * floor of the room it is in. Dropped, it falls the last few centimetres to that
 * floor and settles. The fall is cosmetic: the logical position (item.pos) always
 * reports where the item will come to rest, so the pickup range, the ghost check
 * and the HUD all agree.
 */

import * as THREE from 'three';
import { Rng, hashSeed } from '../../core/rng';
import type { Vec3 } from '../../core/types';
import type { LevelData, PlacedRoom, Rect } from '../level/types';
import { createObjectiveMesh, type ObjectiveItemKind } from './meshes.js';

/** The physical objective item. */
export interface ObjectiveItem {
  id: string;
  kind: 'bone' | 'urn' | 'relic' | 'escape';
  pos: Vec3;
  mesh: THREE.Object3D;
  carried: boolean;
  carrierId: string | null;
  destroyed: boolean;
}

/**
 * Rooms that suit each item. When a level has none of them the caller falls
 * back to any room, and when the level has no rooms at all it falls back to the
 * level bounds.
 */
const ROOM_PREFERENCE: Record<ObjectiveItemKind, readonly string[]> = {
  bone: ['study', 'living_room', 'bedroom', 'master_bedroom'],
  urn: ['attic', 'basement', 'utility_room', 'laundry_room'],
  relic: ['library', 'stairwell'],
  escape: ['foyer', 'hallway', 'kitchen', 'living_room'],
};

/** Clearance between the model and the floor so it never z-fights with it. */
export const ITEM_FLOOR_CLEARANCE = 0.02;

/** How fast the idle model turns, in radians per second. */
const SPIN_RATE: Record<ObjectiveItemKind, number> = {
  bone: 0.5,
  urn: 0.28,
  relic: 0.22,
  escape: 0.34,
};

/** Bob amplitude and frequency of the idle animation. */
const BOB_HEIGHT = 0.012;
const BOB_SPEED = 1.9;

const scratchVec = new THREE.Vector3();
const scratchMat = new THREE.Matrix4();

/**
 * Mixes the item kind into the contract seed so the three items of one contract
 * do not land on top of each other, while staying fully deterministic.
 */
export function mixObjectiveSeed(seed: number, kind: ObjectiveItemKind): number {
  return (seed ^ hashSeed(kind)) >>> 0;
}

/** True when the XZ point is inside the rectangle. */
export function isInsideRect(rect: Rect, x: number, z: number): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

/**
 * Picks the room the item lives in. Preferred rooms win; when the level has
 * none of them every room is fair game. Returns null when the level has no
 * rooms at all.
 */
export function chooseRoom(
  kind: ObjectiveItemKind,
  level: LevelData,
  rng: Rng,
): PlacedRoom | null {
  const preferred = ROOM_PREFERENCE[kind] ?? [];
  let pool = level.rooms.filter((room) => preferred.includes(room.type));
  if (pool.length === 0) pool = level.rooms.slice();
  if (pool.length === 0) return null;
  return rng.pick(pool);
}

/**
 * Picks a point on the floor inside the room. The point is pulled away from the
 * walls by a margin so the item never reads as embedded in one, and it is checked
 * against the room rectangle before it is accepted.
 */
export function pointInsideRoom(room: PlacedRoom, rng: Rng): Vec3 {
  const width = room.rect.maxX - room.rect.minX;
  const depth = room.rect.maxZ - room.rect.minZ;
  const margin = Math.min(0.8, Math.max(0.15, Math.min(width, depth) * 0.25));

  const minX = room.rect.minX + margin;
  const maxX = room.rect.maxX - margin;
  const minZ = room.rect.minZ + margin;
  const maxZ = room.rect.maxZ - margin;

  const x = maxX > minX ? rng.float(minX, maxX) : (room.rect.minX + room.rect.maxX) / 2;
  const z = maxZ > minZ ? rng.float(minZ, maxZ) : (room.rect.minZ + room.rect.maxZ) / 2;

  if (!isInsideRect(room.rect, x, z)) {
    // Fall back to the middle of the room, which is always inside it.
    return {
      x: room.pos.x,
      y: room.baseY + ITEM_FLOOR_CLEARANCE,
      z: room.pos.z,
    };
  }

  return { x, y: room.baseY + ITEM_FLOOR_CLEARANCE, z };
}

/**
 * The height of the finished floor under an XZ point. When several floors
 * overlap in plan, the floor closest to the reference height wins.
 */
export function floorHeightAt(
  level: LevelData,
  x: number,
  z: number,
  fallback: number,
): number {
  let best = fallback;
  let bestDistance = Infinity;
  for (const room of level.rooms) {
    if (!isInsideRect(room.rect, x, z)) continue;
    const distance = Math.abs(room.baseY - fallback);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = room.baseY;
    }
  }
  return best;
}

/**
 * When the contract drops an item inside a loose container prop - rooms keep
 * crates at their centres and the bone can be placed on the same spot - the
 * model rests on the container's rim instead of being buried behind its walls.
 * The logical position stays where the contract published it; only the mesh
 * is lifted, and only while that prop stays where it was.
 */
function containerRest(
  level: LevelData,
  x: number,
  y: number,
  z: number,
): { restY: number; prop: THREE.Object3D; origin: THREE.Vector3 } | null {
  const bounds = new THREE.Box3();
  let best: { restY: number; prop: THREE.Object3D; origin: THREE.Vector3 } | null =
    null;
  level.group.updateMatrixWorld(true);
  for (const candidate of level.props) {
    // shortcut: only loose crates act as containers; add other kinds when they appear
    if (candidate.kind !== 'crate') continue;
    const object = level.group.getObjectByName('prop:' + candidate.id);
    if (!object) continue;
    bounds.setFromObject(object);
    if (
      x < bounds.min.x ||
      x > bounds.max.x ||
      z < bounds.min.z ||
      z > bounds.max.z ||
      bounds.max.y <= y + 0.01
    ) {
      continue;
    }
    if (!best || bounds.max.y + 0.004 > best.restY) {
      best = {
        restY: bounds.max.y + 0.004,
        prop: object,
        origin: object.position.clone(),
      };
    }
  }
  return best;
}

/** The rim height for an item still lying at the spot it was spawned on. */
function restHeightOf(item: ObjectiveItem): number | null {
  const data = item.mesh.userData;
  const restY = data.restY as number | undefined;
  const prop = data.restProp as THREE.Object3D | undefined;
  const origin = data.restOrigin as THREE.Vector3 | undefined;
  const spawn = data.restSpawn as { x: number; z: number } | undefined;
  if (restY === undefined || !prop || !origin || !spawn) return null;
  if (Math.abs(item.pos.x - spawn.x) > 0.02 || Math.abs(item.pos.z - spawn.z) > 0.02)
    return null;
  if (prop.position.distanceToSquared(origin) > 0.0025) return null;
  return restY;
}

/**
 * Builds the item for a contract: the mesh, the deterministic spawn point and
 * the initial state. Returns null when the kind needs no physical item.
 */
export function createObjectiveItem(
  kind: ObjectiveItemKind,
  level: LevelData,
  seed: number,
  place?: Vec3,
): ObjectiveItem | null {
  if (kind !== 'bone' && kind !== 'urn' && kind !== 'relic' && kind !== 'escape')
    return null;

  const rng = new Rng(seed >>> 0);
  const room = chooseRoom(kind, level, rng);

  let pos: Vec3;
  if (place) {
    // The contract says where the item goes: the generator put it in a room
    // the investigators can walk to, so the objective can be finished.
    pos = { x: place.x, y: place.y, z: place.z };
  } else if (room) {
    pos = pointInsideRoom(room, rng);
  } else {
    // No rooms at all: fall back to the level bounds.
    const bounds = level.bounds;
    pos = {
      x: rng.float(bounds.min.x, bounds.max.x),
      y: bounds.min.y + ITEM_FLOOR_CLEARANCE,
      z: rng.float(bounds.min.z, bounds.max.z),
    };
  }

  const mesh = createObjectiveMesh(kind);
  mesh.name = `objective:${kind}`;
  mesh.position.set(pos.x, pos.y, pos.z);
  const rest = containerRest(level, pos.x, pos.y, pos.z);
  if (rest) {
    mesh.userData.restY = rest.restY;
    mesh.userData.restProp = rest.prop;
    mesh.userData.restOrigin = rest.origin;
    mesh.userData.restSpawn = { x: pos.x, z: pos.z };
    mesh.position.y = rest.restY;
  }

  return {
    id: `objective-${kind}-${(seed >>> 0).toString(36)}`,
    kind,
    pos,
    mesh,
    carried: false,
    carrierId: null,
    destroyed: false,
  };
}

/**
 * Writes a world position onto the mesh. The mesh may be parented to the
 * carrier's avatar or to the level group; converting through the parent's
 * world matrix keeps the item in the same place in the world either way.
 */
function setWorldPosition(mesh: THREE.Object3D, x: number, y: number, z: number): void {
  scratchVec.set(x, y, z);
  const parent = mesh.parent;
  if (parent) {
    parent.updateWorldMatrix(true, false);
    scratchMat.copy(parent.matrixWorld).invert();
    scratchVec.applyMatrix4(scratchMat);
  }
  mesh.position.copy(scratchVec);
}

/**
 * The idle animation: a slow turn and a small bob, so a player sweeping a room
 * with a torch notices the item. The turn is a pure function of the match time,
 * so host and clients agree on it. `lift` raises the model while it falls after
 * a drop.
 */
export function animateObjectiveItem(
  item: ObjectiveItem,
  time: number,
  carried: boolean,
  lift: number,
  sealed?: boolean,
): void {
  const bob = carried ? 0 : Math.sin(time * BOB_SPEED) * BOB_HEIGHT;
  item.mesh.rotation.y = time * SPIN_RATE[item.kind] * (carried ? 0.35 : 1);
  const restY = carried ? null : restHeightOf(item);
  setWorldPosition(
    item.mesh,
    item.pos.x,
    (restY ?? item.pos.y) + bob + lift,
    item.pos.z,
  );
  // The relic's eyes are the seal made visible: dim while the readings
  // gate holds, bright when it lifts. Callers that pass no sealed state
  // leave the material at its authored intensity, as before.
  if (sealed !== undefined && item.kind === 'relic') {
    const eyes = item.mesh.getObjectByName('objective:relic:eyes') as
      THREE.Mesh | undefined;
    const mat = eyes?.material as THREE.MeshStandardMaterial | undefined;
    if (mat) mat.emissiveIntensity = sealed ? 0.15 : 0.9;
  }
}
