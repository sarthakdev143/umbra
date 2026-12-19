/**
 * The candle the ghost can put out.
 *
 * The candle is the second tell: the ghost snuffs a lit candle and the room
 * loses a pool of warm light. The level's own candle props are baked into the
 * merged level meshes, so the flame that the player watches die has to be a
 * prop of its own: a candle the game layer spawns into the scene, with a real
 * light and a real emissive flame attached to it.
 *
 * GOING OUT
 * The prop owns two emissive materials (the flame body and its bright core)
 * and borrows its THREE.PointLight from a small shared pool (see
 * pooledLights below) — a light created per candle would change the scene's
 * point-light count on every spawn and snuff, recompiling every material.
 * setPresence() drives the materials and the borrowed light at once:
 *
 *   presence 1   full light, full emissive — a burning candle
 *   presence 0   light intensity 0, emissive 0, the prop hidden
 *   in between   a smooth fade, so the wick can gutter out over half a second
 *
 * A candle that is snuffed, rather than removed, calls setLit() instead: the
 * flame, its core and the light die, and the wax, the dish and the wick stay in
 * the room, because a candle that vanishes when it goes out is a hole in the
 * floor, not a snuffed wick.
 *
 * The light is deliberately weak. The candle is meant to be a small pool of
 * light in a dark room, not a second flashlight.
 */

import * as THREE from 'three';
import { Presence, disposeTree, trackMaterials } from './common.js';
import type { SpawnableProp } from './manifest.js';

/** Height of the candle from the dish to the tip of the flame, in metres. */
export const CANDLE_HEIGHT = 0.181;

/** Intensity of the candle's own light when it is burning. */
const FLAME_LIGHT_INTENSITY = 0.85;

/**
 * How many pooled candle lights exist. The ghost-candle tell refires at
 * fastest about every 7 s (a 12 s base scaled by ghost aggression and
 * difficulty) and a witnessed candle lives about 14 s, so two or three burn
 * at once in practice; 8 is headroom over that. Past the pool a candle burns
 * flame-only, with no light — the pool is never grown at runtime.
 *
 * Must equal CANDLE_POOL_POINTS in src/render/perf/budget.ts: the pool
 * lights live in the scene permanently once attached, and three.js
 * evaluates every visible light per fragment, so the budget reserves for
 * them explicitly. The performance inspector asserts the two agree.
 */
export const CANDLE_POOL_SIZE = 8;

/** Where the light sits inside the candle group: at the flame tip. */
const FLAME_LIGHT_OFFSET = new THREE.Vector3(0, 0.186, 0);

interface PooledLight {
  light: THREE.PointLight;
  inUse: boolean;
}

/** Lazily created on the first candle; kept for the life of the module. */
let lightPool: PooledLight[] | null = null;

/** The node the pool lights are parented to, once a candle supplies one. */
let poolParent: THREE.Object3D | null = null;

let poolOverflowWarned = false;

const scratchWorld = new THREE.Vector3();

/**
 * The shared candle lights, created once. They stay in the scene graph for
 * good at intensity 0 when unused: three.js keys shader programs on the
 * point-light count, so adding or removing a light mid-game recompiles
 * every material. A constant light count costs a few idle lights and no
 * recompiles — that stability is the whole point of the pool.
 */
function pooledLights(): PooledLight[] {
  if (lightPool === null) {
    lightPool = Array.from({ length: CANDLE_POOL_SIZE }, () => {
      const light = new THREE.PointLight(0xffb469, 0, 3.4, 2);
      light.castShadow = false;
      light.name = 'prop:candleLight';
      return { light, inUse: false };
    });
  }
  return lightPool;
}

/** Takes a spare pooled light for a new candle, or null past the pool size. */
function acquirePooledLight(): THREE.PointLight | null {
  const slot = pooledLights().find((s) => !s.inUse);
  if (slot === undefined) {
    if (!poolOverflowWarned) {
      poolOverflowWarned = true;
      console.warn('candle light pool exhausted: burning flame-only (no point light)');
    }
    return null;
  }
  slot.inUse = true;
  // Presence.trackLight() captures the intensity it is handed, so the light
  // goes in at full flame intensity; release puts it back to 0.
  slot.light.intensity = FLAME_LIGHT_INTENSITY;
  return slot.light;
}

/** Returns a candle's light to the pool at intensity 0. It stays in the scene. */
function releasePooledLight(light: THREE.PointLight): void {
  light.intensity = 0;
  const slot = lightPool?.find((s) => s.light === light);
  if (slot !== undefined) slot.inUse = false;
}

/**
 * Parents the whole pool to the candle's parent the first time a candle in
 * that scene needs it — every light moves at once, so a scene's light count
 * changes at most once — then copies the candle's flame position onto this
 * candle's light. Runs from every setter, so the first call after the candle
 * reaches its scene attaches the pool even though spawn set the position
 * before the candle had a parent.
 */
function syncPooledLight(light: THREE.PointLight, group: THREE.Group): void {
  const parent = group.parent;
  if (parent === null) return;
  if (poolParent !== parent) {
    for (const slot of pooledLights()) parent.add(slot.light);
    poolParent = parent;
  }
  group.updateWorldMatrix(true, false);
  const flameWorld = scratchWorld
    .copy(FLAME_LIGHT_OFFSET)
    .applyMatrix4(group.matrixWorld);
  light.position.copy(parent.worldToLocal(flameWorld));
}

/** Adds a mesh that never casts or receives a shadow. */
function part(
  group: THREE.Group,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  group.add(mesh);
  return mesh;
}

/**
 * Builds the burning candle model. The origin sits on the dish, on the
 * surface the candle stands on. Light-less on purpose: createCandle() lends
 * the finished prop a pooled light; a bare mesh must never mint its own.
 */
export function createCandleMesh(): THREE.Group {
  const group = new THREE.Group();

  // Cold wax: almost white, but never quite, because the wax has been
  // burning down the middle for a while.
  const wax = new THREE.MeshStandardMaterial({
    color: 0xe4d8bd,
    roughness: 0.72,
    metalness: 0,
    emissive: 0x2a2418,
    emissiveIntensity: 0.14,
  });
  // The ceramic dish the candle is stuck into.
  const ceramic = new THREE.MeshStandardMaterial({
    color: 0xe8e6e0,
    roughness: 0.55,
    metalness: 0.02,
    emissive: 0x26251f,
    emissiveIntensity: 0.12,
  });
  // The burnt wick.
  const wick = new THREE.MeshStandardMaterial({
    color: 0x231c16,
    roughness: 0.9,
    metalness: 0,
    emissive: 0x0b0806,
    emissiveIntensity: 0.1,
  });
  // The flame: dark in the diffuse term, bright in the emissive term. This is
  // the material that dies when the candle is snuffed, and its name is what
  // marks it as lit when the presence controller is attached.
  const flame = new THREE.MeshStandardMaterial({
    name: 'candle:flame',
    color: 0x120b04,
    roughness: 0.9,
    metalness: 0,
    emissive: 0xffb45c,
    emissiveIntensity: 3.2,
  });
  // The bright core inside the flame.
  const core = new THREE.MeshStandardMaterial({
    name: 'candle:flameCore',
    color: 0x1a1208,
    roughness: 0.9,
    metalness: 0,
    emissive: 0xfff0c0,
    emissiveIntensity: 5.5,
  });

  // Dish.
  part(group, new THREE.CylinderGeometry(0.03, 0.038, 0.026, 14), ceramic, 0, 0.013, 0);

  // Wax column.
  part(group, new THREE.CylinderGeometry(0.016, 0.019, 0.135, 12), wax, 0, 0.0935, 0);

  // The lip where the wax has run over the edge.
  const lip = part(
    group,
    new THREE.TorusGeometry(0.017, 0.0035, 6, 14),
    wax,
    0,
    0.161,
    0,
  );
  lip.rotation.x = Math.PI / 2;

  // Wick.
  part(group, new THREE.CylinderGeometry(0.0012, 0.0016, 0.012, 5), wick, 0, 0.165, 0);

  // Flame: a squashed teardrop.
  const flameBody = part(
    group,
    new THREE.SphereGeometry(0.011, 10, 10),
    flame,
    0,
    0.185,
    0,
  );
  flameBody.scale.set(0.55, 1.35, 0.55);

  // Bright core.
  part(group, new THREE.ConeGeometry(0.006, 0.016, 8), core, 0, 0.18, 0);

  group.name = 'prop:candle';
  return group;
}

/**
 * A candle: a spawnable prop whose flame can be put out while its body stays.
 */
export interface CandleProp extends SpawnableProp {
  /**
   * 0..1 — fades the flame, its core and the light, and nothing else. The wax,
   * the dish and the wick stay where they are, so a snuffed candle is still a
   * candle and not a hole in the room.
   */
  setLit(v: number): void;
}

/**
 * Creates a burning candle the game layer can put into the world and put out.
 */
export function createCandle(): CandleProp {
  const group = createCandleMesh();
  const presence = new Presence(group);
  // The flame and its core are named 'candle:flame*' where they are built, so
  // setLit() drives them and leaves the wax, the dish and the wick alone.
  trackMaterials(presence, group, (material) =>
    material.name.startsWith('candle:flame'),
  );

  // The light is borrowed from the shared pool, not owned by the candle:
  // null when the pool is exhausted, and the candle then burns flame-only.
  const light = acquirePooledLight();
  if (light !== null) presence.trackLight(light);
  const syncLight = (): void => {
    if (light !== null) syncPooledLight(light, group);
  };
  let lightReleased = false;

  return {
    id: 'candle',
    group,
    setPosition(p) {
      group.position.set(p.x, p.y, p.z);
      syncLight();
    },
    setPresence(v) {
      presence.set(v);
      syncLight();
    },
    setLit(v) {
      presence.setLit(v);
      syncLight();
    },
    dispose() {
      group.removeFromParent();
      // Return the borrowed light to the pool (intensity 0, still in the
      // scene graph). It is not part of the candle's own tree, so
      // disposeTree below can never dispose it under a later candle.
      if (light !== null && !lightReleased) {
        lightReleased = true;
        releasePooledLight(light);
      }
      disposeTree(group);
    },
  };
}
