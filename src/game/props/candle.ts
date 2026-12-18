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
 * The prop owns a THREE.PointLight and two emissive materials (the flame body
 * and its bright core). setPresence() drives all three at once:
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
 * surface the candle stands on.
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

  // The light the candle actually casts.
  const light = new THREE.PointLight(0xffb469, FLAME_LIGHT_INTENSITY, 3.4, 2);
  light.position.set(0, 0.186, 0);
  light.castShadow = false;
  group.add(light);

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

  const light = group.children.find((child) => child instanceof THREE.Light);
  if (light instanceof THREE.Light) presence.trackLight(light);

  return {
    id: 'candle',
    group,
    setPosition(p) {
      group.position.set(p.x, p.y, p.z);
    },
    setPresence(v) {
      presence.set(v);
    },
    setLit(v) {
      presence.setLit(v);
    },
    dispose() {
      group.removeFromParent();
      disposeTree(group);
    },
  };
}
