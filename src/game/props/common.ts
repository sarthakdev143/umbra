/**
 * Shared plumbing for the spawnable props.
 *
 * A spawnable prop is a small, self-contained THREE object the game layer puts
 * into the world at runtime: the voodoo doll the ghost manifests, a candle the
 * ghost can put out, a ball the ghost can push across the floor. The level
 * generator bakes its furniture into merged meshes, so anything that has to
 * move, fade or appear mid-match has to exist as its own object in the scene.
 *
 * Everything in this folder is procedural. There are no textures, no loaders
 * and no network payload: a prop is a handful of primitives and a handful of
 * MeshStandardMaterials, built the same way the objective items are built in
 * src/game/objectives/meshes.ts.
 *
 * Two rules hold for every prop:
 *
 *   NOTHING CASTS A SHADOW. Props are small; a hard shadow of a 30 cm doll
 *   on the floor reads as a rendering bug rather than as atmosphere, so every
 *   mesh is explicitly marked castShadow = false.
 *
 *   PRESENCE IS 0..1. It drives the emissive term of every material and the
 *   intensity of every light the prop owns, so a candle can be snuffed over
 *   half a second instead of snapping off. A prop whose body has to survive
 *   going dark fades only its flame, with setLit(), and never leaves the room.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A material whose emissive term follows the prop's presence. */
interface FadedMaterial {
  material: THREE.MeshStandardMaterial;
  emissive: THREE.Color;
  intensity: number;
  /** A flame-like material: setLit() drives it while the body stays put. */
  lit: boolean;
}

/** A light whose intensity follows the prop's presence. */
interface FadedLight {
  light: THREE.Light;
  intensity: number;
}

/**
 * Drives how alive a prop is.
 *
 * set() is the whole prop: at presence 1 it is fully lit and glowing, at
 * presence 0 the glow is gone and the prop is hidden, and everything in
 * between is a smooth fade, because a prop that dies in one frame looks like a
 * toggle. setLit() is only the burning part, for a prop that has to stay
 * visible when it goes dark: the flame dies, the wax and the wick do not.
 */
export class Presence {
  private readonly group: THREE.Group;
  private readonly materials: FadedMaterial[] = [];
  private readonly lights: FadedLight[] = [];
  private value = 1;

  constructor(group: THREE.Group) {
    this.group = group;
  }

  /**
   * Registers a material whose emissive term follows the presence. Pass `lit`
   * for a flame, which setLit() fades on its own.
   */
  trackMaterial(material: THREE.MeshStandardMaterial, lit = false): void {
    this.materials.push({
      material,
      emissive: material.emissive.clone(),
      intensity: material.emissiveIntensity,
      lit,
    });
  }

  /** Registers a light whose intensity follows the presence. */
  trackLight(light: THREE.Light): void {
    this.lights.push({ light, intensity: light.intensity });
  }

  /** The presence value currently applied, 0..1. */
  get current(): number {
    return this.value;
  }

  /** Fades the prop. 0 hides it and kills its glow, 1 restores everything. */
  set(value: number): void {
    const v = Math.min(1, Math.max(0, value));
    this.value = v;
    for (const m of this.materials) {
      m.material.emissive.copy(m.emissive).multiplyScalar(v);
      m.material.emissiveIntensity = m.intensity * v;
    }
    for (const l of this.lights) {
      l.light.intensity = l.intensity * v;
    }
    this.group.visible = v > 0;
  }

  /**
   * Fades only what burns: the materials registered as lit, and every tracked
   * light. The body of the prop keeps its materials and stays in the scene, so
   * a snuffed candle is still a candle — dark wax, dead wick — rather than a
   * hole in the room.
   */
  setLit(value: number): void {
    const v = Math.min(1, Math.max(0, value));
    for (const m of this.materials) {
      if (!m.lit) continue;
      m.material.emissive.copy(m.emissive).multiplyScalar(v);
      m.material.emissiveIntensity = m.intensity * v;
    }
    for (const l of this.lights) {
      l.light.intensity = l.intensity * v;
    }
  }
}

/**
 * Registers every standard material in a tree with a presence controller, so a
 * prop only has to build its materials and forget about them. `isLit` marks the
 * flame materials, which setLit() fades on its own.
 */
export function trackMaterials(
  presence: Presence,
  root: THREE.Object3D,
  isLit: (material: THREE.MeshStandardMaterial) => boolean = () => false,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const material = obj.material;
    if (material instanceof THREE.MeshStandardMaterial) {
      presence.trackMaterial(material, isLit(material));
    }
  });
}

/**
 * Positions a geometry in place for merging: rotate about X, Y, Z, then
 * translate. Scaling is done on the geometry before it is handed in.
 */
export function placed(
  geometry: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  if (rx !== 0) geometry.rotateX(rx);
  if (ry !== 0) geometry.rotateY(ry);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

/**
 * Merges transformed geometries into one mesh for one material. Props are
 * assembled from many small parts; merging them keeps each prop to a handful
 * of draw calls, which is what an HD 4000 notices.
 */
export function mergedMesh(
  geometries: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const merged = mergeGeometries(geometries, false);
  if (merged === null) throw new Error('prop geometry merge failed: ' + name);
  for (const geometry of geometries) geometry.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Disposes every geometry and material under a node and empties it.
 *
 * The prop is meant to be short lived — a doll that has been picked up again
 * is thrown away — so the whole subtree has to give its GPU memory back.
 */
export function disposeTree(root: THREE.Object3D): void {
  // A prop shares one material across several meshes (the doll's thread is
  // used by the mouth, the stitches, the ribbon and the pin head), so the
  // materials are collected first and each one is disposed exactly once.
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const material = obj.material;
      if (Array.isArray(material)) {
        for (const m of material) materials.add(m);
      } else {
        materials.add(material);
      }
    }
    if (obj instanceof THREE.Light) {
      obj.dispose();
    }
  });

  for (const material of materials) material.dispose();
  root.clear();
}
