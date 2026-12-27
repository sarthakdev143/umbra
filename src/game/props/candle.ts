/**
 * The candle the ghost can put out.
 *
 * The candle is the second tell: the ghost snuffs a lit candle and the room
 * loses a pool of warm light. The level's own candle props are baked into the
 * merged level meshes, so the flame that the player watches die has to be a
 * prop of its own: a candle the game layer spawns into the scene, with a real
 * light and a real emissive flame attached to it.
 *
 * THE MODEL
 * A lathed ceramic saucer, a tapered wax column with a melted drip lip and
 * runs down its side, a recessed pool of molten wax, a charred wick, and a
 * teardrop flame: an additive outer envelope (candle:flame) around an opaque
 * bright core (candle:flameCore). Parts are merged per material, so the whole
 * candle is six draw calls.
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
 * FLICKER
 * flicker(timeSeconds) is the per-frame flame animation hook. It drives the
 * flame and core emissive intensity and their scale, plus the borrowed light's
 * intensity when the pool gave this candle one. It never creates or moves a
 * light: past the pool a candle has no light and flicker still animates the
 * emissive teardrop, so the flame reads as lit with no point light at all.
 * Call it after setLit()/setPresence() each frame with a monotonically rising
 * time. At t = 0 the flame is in its rest pose and full strength.
 *
 * The light is deliberately weak. The candle is meant to be a small pool of
 * light in a dark room, not a second flashlight.
 */

import * as THREE from 'three';
import { Presence, disposeTree, mergedMesh, placed, trackMaterials } from './common.js';
import type { SpawnableProp } from './manifest.js';

/** Height of the candle from the dish to the tip of the flame, in metres. */
export const CANDLE_HEIGHT = 0.199;

/** Intensity of the candle's own light when it is burning. */
const FLAME_LIGHT_INTENSITY = 0.85;

/** Emissive strength of the outer flame and its core at rest. */
const FLAME_EMISSIVE_INTENSITY = 3.6;
const CORE_EMISSIVE_INTENSITY = 5.8;

/**
 * How many pooled candle lights exist. Round-9 perf audit, measured
 * against the tell's own constants: a witnessed candle lives 14.3 s
 * (fadeIn 0.8 + hold 12 + fadeOut 1.5) and the fastest refire is
 * 9.804 s base / (1 + 3 dead × 0.5) = 3.92 s (Onryo, 3 fallen of a
 * 4-seat room), so at most 4 candles can burn at once — spawns at
 * 0/3.92/7.84/11.76 s, the fifth lands after the first dies at 14.3 s.
 * Current content allows only 2 (maple_lodge's two campfires are the
 * only flame props in any map). 4 is the proven ceiling, not headroom
 * over a guess: the old 8 sat in the shader permanently once attached.
 * Past the pool a candle burns flame-only, with no light — the pool is
 * never grown at runtime.
 *
 * Must equal CANDLE_POOL_POINTS in src/render/perf/budget.ts: the pool
 * lights live in the scene permanently once attached, and three.js
 * evaluates every visible light per fragment, so the budget reserves for
 * them explicitly. The performance inspector asserts the two agree.
 */
export const CANDLE_POOL_SIZE = 4;

/** Where the light sits inside the candle group: at the flame's middle. */
const FLAME_LIGHT_OFFSET = new THREE.Vector3(0, 0.174, 0);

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

/** A teardrop profile for a lathe flame: closed tip at both ends. */
function flameProfile(width: number, height: number): THREE.Vector2[] {
  const p = (x: number, y: number) => new THREE.Vector2(x * width, y * height);
  return [
    p(0, 0),
    p(0.49, 0.042),
    p(0.84, 0.167),
    p(1, 0.333),
    p(0.94, 0.5),
    p(0.69, 0.667),
    p(0.37, 0.833),
    p(0.12, 0.958),
    p(0, 1),
  ];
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
    name: 'candle:wax',
    color: 0xe4d8bd,
    roughness: 0.72,
    metalness: 0,
    emissive: 0x2a2418,
    emissiveIntensity: 0.14,
  });
  // The hot pool of melted wax inside the lip.
  const waxPool = new THREE.MeshStandardMaterial({
    name: 'candle:waxPool',
    color: 0xecd9b0,
    roughness: 0.5,
    metalness: 0,
    emissive: 0x4a3418,
    emissiveIntensity: 0.3,
  });
  // The ceramic dish the candle is stuck into.
  const ceramic = new THREE.MeshStandardMaterial({
    name: 'candle:ceramic',
    color: 0xd9d2c4,
    roughness: 0.65,
    metalness: 0.02,
    emissive: 0x1d1a14,
    emissiveIntensity: 0.1,
  });
  // The burnt wick.
  const wick = new THREE.MeshStandardMaterial({
    name: 'candle:wick',
    color: 0x1c1510,
    roughness: 0.95,
    metalness: 0,
    emissive: 0x090604,
    emissiveIntensity: 0.08,
  });
  // The flame: an additive outer envelope around the core. Dark in the
  // diffuse term, bright in the emissive term. This material dies when the
  // candle is snuffed, and its name is what marks it as lit.
  const flame = new THREE.MeshStandardMaterial({
    name: 'candle:flame',
    color: 0x1a0d03,
    roughness: 0.9,
    metalness: 0,
    emissive: 0xff9f34,
    emissiveIntensity: FLAME_EMISSIVE_INTENSITY,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  // The bright core inside the flame.
  const core = new THREE.MeshStandardMaterial({
    name: 'candle:flameCore',
    color: 0x2a1c0a,
    roughness: 0.9,
    metalness: 0,
    emissive: 0xfff0bd,
    emissiveIntensity: CORE_EMISSIVE_INTENSITY,
  });

  // Ceramic saucer, lathed with a raised rim and a shallow well.
  const saucerProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.03, 0),
    new THREE.Vector2(0.038, 0.004),
    new THREE.Vector2(0.04, 0.01),
    new THREE.Vector2(0.038, 0.016),
    new THREE.Vector2(0.033, 0.018),
    new THREE.Vector2(0.031, 0.015),
    new THREE.Vector2(0.028, 0.014),
    new THREE.Vector2(0, 0.014),
  ];
  group.add(
    mergedMesh([new THREE.LatheGeometry(saucerProfile, 18)], ceramic, 'candle:dish'),
  );

  // Wax column: slightly wider at the foot, straight through the middle.
  const waxParts: THREE.BufferGeometry[] = [
    placed(new THREE.CylinderGeometry(0.0165, 0.02, 0.118, 18), 0, 0.073, 0),
    // The melted drip lip around the top rim.
    placed(new THREE.TorusGeometry(0.0168, 0.0036, 6, 18), 0, 0.132, 0, Math.PI / 2),
  ];
  // Runs of wax over the lip and down the side, one with a bead at its foot.
  const drips: Array<[number, number, number]> = [
    [0.5, 0.121, 2.8],
    [2.1, 0.126, 2.0],
    [3.4, 0.1285, 1.45],
    [4.8, 0.125, 2.2],
    [5.9, 0.129, 1.3],
  ];
  for (const [angle, y, stretch] of drips) {
    waxParts.push(
      placed(
        new THREE.SphereGeometry(0.0032, 6, 6).scale(0.75, stretch, 0.75),
        Math.cos(angle) * 0.0182,
        y,
        Math.sin(angle) * 0.0182,
      ),
    );
  }
  waxParts.push(
    placed(
      new THREE.SphereGeometry(0.0028, 6, 6),
      Math.cos(0.5) * 0.0182,
      0.111,
      Math.sin(0.5) * 0.0182,
    ),
  );
  group.add(mergedMesh(waxParts, wax, 'candle:waxColumn'));

  // Molten pool inside the lip.
  group.add(
    mergedMesh(
      [placed(new THREE.CylinderGeometry(0.0148, 0.0148, 0.004, 16), 0, 0.132, 0)],
      waxPool,
      'candle:waxPool',
    ),
  );

  // Charred wick standing out of the pool.
  group.add(
    mergedMesh(
      [
        placed(new THREE.CylinderGeometry(0.001, 0.0015, 0.018, 6), 0, 0.142, 0),
        placed(new THREE.SphereGeometry(0.0013, 6, 4), 0, 0.1505, 0),
      ],
      wick,
      'candle:wick',
    ),
  );

  // Teardrop flame, 4.8 cm tall, base on the wick tip at y = 0.151.
  const flameBody = new THREE.Mesh(
    new THREE.LatheGeometry(flameProfile(0.0102, 0.048), 12),
    flame,
  );
  flameBody.name = 'candle:flameBody';
  flameBody.position.y = 0.151;
  flameBody.castShadow = false;
  flameBody.receiveShadow = false;
  group.add(flameBody);

  // Bright inner core: a shorter, narrower teardrop floating inside it.
  const flameCore = new THREE.Mesh(
    new THREE.LatheGeometry(flameProfile(0.0052, 0.036), 12),
    core,
  );
  flameCore.name = 'candle:flameCore';
  flameCore.position.y = 0.154;
  flameCore.castShadow = false;
  flameCore.receiveShadow = false;
  group.add(flameCore);

  group.name = 'prop:candle';
  return group;
}

/**
 * The flame's brightness multiplier at a given time. Three incommensurate
 * sines so the flicker never repeats on a short loop; at t = 0 it is 1.
 */
function flickerWave(time: number): number {
  return (
    1 +
    0.06 * Math.sin(time * 11.3) +
    0.035 * Math.sin(time * 19.7) +
    0.02 * Math.sin(time * 5.1)
  );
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
  /**
   * Per-frame flame animation hook in seconds. Scales the flame and core and
   * modulates the emissive strength and the borrowed light; creates no lights.
   * Safe to call past the light pool: the flame mesh still reads as lit.
   */
  flicker(timeSeconds: number): void;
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

  const flameMesh = group.getObjectByName('candle:flameBody') as THREE.Mesh | null;
  const coreMesh = group.getObjectByName('candle:flameCore') as THREE.Mesh | null;
  if (flameMesh === null || coreMesh === null) {
    throw new Error('candle model is missing its flame meshes');
  }
  const flameMaterial = flameMesh.material as THREE.MeshStandardMaterial;
  const coreMaterial = coreMesh.material as THREE.MeshStandardMaterial;

  // The light is borrowed from the shared pool, not owned by the candle:
  // null when the pool is exhausted, and the candle then burns flame-only.
  const light = acquirePooledLight();
  if (light !== null) presence.trackLight(light);
  const syncLight = (): void => {
    if (light !== null) syncPooledLight(light, group);
  };
  let lightReleased = false;
  let lit = 1;
  let time = 0;

  const applyLook = (): void => {
    const wave = flickerWave(time);
    const level = lit;
    flameMaterial.emissiveIntensity = FLAME_EMISSIVE_INTENSITY * level * wave;
    coreMaterial.emissiveIntensity =
      CORE_EMISSIVE_INTENSITY * level * wave * (1 + 0.06 * Math.sin(time * 17.3));
    const stretch = 1 + 0.35 * (wave - 1);
    const width = 1 + 0.45 * (wave - 1);
    flameMesh.scale.set(width, stretch, width);
    coreMesh.scale.set(width, stretch, width);
    const lean = 0.035 * Math.sin(time * 6.3);
    flameMesh.rotation.z = lean;
    coreMesh.rotation.z = lean;
    const burning = level > 0.001;
    flameMesh.visible = burning;
    coreMesh.visible = burning;
    if (light !== null) light.intensity = FLAME_LIGHT_INTENSITY * level * wave;
  };
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  applyLook();

  return {
    id: 'candle',
    group,
    setPosition(p) {
      group.position.set(p.x, p.y, p.z);
      syncLight();
    },
    setPresence(v) {
      const level = clamp(v);
      presence.set(level);
      lit = level;
      syncLight();
      applyLook();
    },
    setLit(v) {
      const level = clamp(v);
      presence.setLit(level);
      lit = level;
      syncLight();
      applyLook();
    },
    flicker(timeSeconds) {
      if (!Number.isFinite(timeSeconds)) return;
      time = timeSeconds;
      applyLook();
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
