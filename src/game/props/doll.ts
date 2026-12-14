/**
 * The voodoo doll: the ghost's third tell.
 *
 * The ghost manifests the doll in the room it is standing in. Nothing in the
 * level owns a doll — the level generator never bakes one — so the doll has to
 * be a real object that the game layer spawns into the scene when the
 * 'ghostDoll' world event arrives, and takes away again afterwards.
 *
 * THE MODEL
 * Built from primitives, the same way the bone, the urn and the relic are
 * built in src/game/objectives/meshes.ts: a handful of geometries and a
 * handful of MeshStandardMaterials, no textures and no loaders.
 *
 *   legs      two short tapered stumps in dark cloth
 *   torso     a lathed cloth sack, widest just below the shoulders
 *   arms      tapered cloth tubes hanging out and down, with ball hands
 *   head      a slightly egg-shaped cloth ball on a short neck
 *   cap       a darker burlap patch stitched over the crown
 *   eyes      two black button eyes with a thread cross on each
 *   mouth     a thread line with five stitches across it
 *   ribbon    a dark red thread tie around the neck
 *   pin       a steel pin with a red head, driven into the chest
 *
 * The origin sits on the floor, so the lowest point of the model is at local
 * y = 0 and the caller can place it with `group.position.set(x, floorY, z)`.
 *
 * THE SIZE
 * Roughly 30 cm tall: 29.7 cm from the soles to the crown of the head, about
 * 15 cm across the outstretched hands and 9 cm deep. It reads as a doll that
 * stands on a table as well as one that stands on the floor.
 *
 * THE LIGHT
 * Every material carries a weak emissive term — enough for the doll to catch
 * a torch sweep or a night-vision glance, far too weak to read as a beacon.
 * The button eyes carry a colder, slightly stronger term, so the one detail a
 * player actually stares at is the first thing they find in the dark.
 */

import * as THREE from 'three';
import { Presence, disposeTree, trackMaterials } from './common.js';
import type { SpawnableProp } from './manifest.js';

/** Height of the doll from the soles to the crown, in metres. */
export const DOLL_HEIGHT = 0.297;

/** Radius of the button eyes, in metres. */
const EYE_RADIUS = 0.0085;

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
 * Builds the voodoo doll model. The origin is on the floor, under the feet.
 */
export function createDollMesh(): THREE.Group {
  const group = new THREE.Group();

  // Dirty linen for the body: the cloth of a doll that has been in the bag
  // with the other one for a long time.
  const cloth = new THREE.MeshStandardMaterial({
    color: 0xb5a78d,
    roughness: 0.94,
    metalness: 0,
    emissive: 0x2e2618,
    emissiveIntensity: 0.18,
  });
  // Darker cloth for the legs and the shoulder caps.
  const clothDark = new THREE.MeshStandardMaterial({
    color: 0x4a4036,
    roughness: 0.96,
    metalness: 0,
    emissive: 0x140f0a,
    emissiveIntensity: 0.12,
  });
  // Coarse burlap for the patch over the crown.
  const burlap = new THREE.MeshStandardMaterial({
    color: 0x7c6c52,
    roughness: 0.97,
    metalness: 0,
    emissive: 0x241c12,
    emissiveIntensity: 0.14,
  });
  // Black buttons, glossy enough to catch a highlight.
  const button = new THREE.MeshStandardMaterial({
    color: 0x121418,
    roughness: 0.32,
    metalness: 0.08,
    emissive: 0x0e141c,
    emissiveIntensity: 0.5,
  });
  // Dark red thread: the mouth, the stitches, the ribbon and the pin head.
  const thread = new THREE.MeshStandardMaterial({
    color: 0x6b1f1c,
    roughness: 0.85,
    metalness: 0,
    emissive: 0x1c0706,
    emissiveIntensity: 0.22,
  });
  // Steel for the pin.
  const steel = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    roughness: 0.34,
    metalness: 0.72,
    emissive: 0x0b0e12,
    emissiveIntensity: 0.12,
  });

  // Legs: two stumps, so the doll stands rather than floats.
  for (const side of [-1, 1]) {
    part(
      group,
      new THREE.CylinderGeometry(0.014, 0.017, 0.055, 8),
      clothDark,
      side * 0.018,
      0.0275,
      0,
    );
  }

  // Torso: a lathed sack, widest a little below the shoulders.
  const torsoProfile = [
    new THREE.Vector2(0.0, 0.055),
    new THREE.Vector2(0.026, 0.055),
    new THREE.Vector2(0.042, 0.068),
    new THREE.Vector2(0.048, 0.095),
    new THREE.Vector2(0.047, 0.125),
    new THREE.Vector2(0.038, 0.15),
    new THREE.Vector2(0.024, 0.166),
    new THREE.Vector2(0.016, 0.175),
    new THREE.Vector2(0.0, 0.175),
  ];
  part(group, new THREE.LatheGeometry(torsoProfile, 16), cloth);

  // Shoulders, arms and hands.
  for (const side of [-1, 1]) {
    part(group, new THREE.SphereGeometry(0.015, 10, 8), cloth, side * 0.038, 0.16, 0);

    const arm = part(
      group,
      new THREE.CylinderGeometry(0.01, 0.013, 0.072, 8),
      cloth,
      side * 0.05,
      0.13,
      0,
    );
    arm.rotation.z = side * 0.38;

    part(group, new THREE.SphereGeometry(0.011, 10, 8), cloth, side * 0.064, 0.095, 0);
  }

  // Neck.
  part(group, new THREE.CylinderGeometry(0.014, 0.016, 0.024, 10), cloth, 0, 0.185, 0);

  // Ribbon around the neck.
  const ribbon = part(
    group,
    new THREE.TorusGeometry(0.019, 0.0035, 6, 14),
    thread,
    0,
    0.196,
    0,
  );
  ribbon.rotation.x = Math.PI / 2;

  // Head: an egg, a little taller than it is wide and flattened front to back.
  const head = part(group, new THREE.SphereGeometry(0.046, 18, 14), cloth, 0, 0.246, 0);
  head.scale.set(1, 1.1, 0.94);

  // Burlap patch over the crown. It covers a little more than a third of
  // the head, so it reads as a patch sewn on rather than as a hat.
  const cap = part(
    group,
    new THREE.SphereGeometry(0.0468, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.32),
    burlap,
    0,
    0.246,
    0,
  );
  cap.scale.set(1, 1.1, 0.94);

  // Button eyes, each with a thread cross sewn over it.
  for (const side of [-1, 1]) {
    const eye = part(
      group,
      new THREE.CylinderGeometry(EYE_RADIUS, EYE_RADIUS, 0.004, 14),
      button,
      side * 0.0165,
      0.252,
      0.0385,
    );
    eye.rotation.x = Math.PI / 2;

    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const cross = part(
        group,
        new THREE.BoxGeometry(0.013, 0.0016, 0.0016),
        thread,
        side * 0.0165,
        0.252,
        0.0406,
      );
      cross.rotation.z = angle;
    }
  }

  // Stitched mouth: a thread line with five stitches across it.
  part(group, new THREE.BoxGeometry(0.028, 0.0032, 0.0026), thread, 0, 0.2215, 0.0372);

  for (let i = 0; i < 5; i++) {
    const stitch = part(
      group,
      new THREE.BoxGeometry(0.0022, 0.011, 0.0022),
      thread,
      -0.011 + i * 0.0055,
      0.2225,
      0.0386,
    );
    stitch.rotation.z = i % 2 === 0 ? 0.5 : -0.5;
  }

  // A pin driven into the chest, red head up. The shaft stands a centimetre
  // proud of the cloth, so it is visible from across a room.
  const pin = part(
    group,
    new THREE.CylinderGeometry(0.0011, 0.0016, 0.03, 6),
    steel,
    0.005,
    0.113,
    0.044,
  );
  pin.rotation.x = Math.PI / 2 - 0.3;
  part(group, new THREE.SphereGeometry(0.0038, 8, 6), thread, 0.005, 0.117, 0.0585);

  group.name = 'prop:doll';
  return group;
}

/**
 * Creates a voodoo doll the game layer can put into the world.
 *
 * The returned prop owns its own geometry and materials; dispose() gives both
 * back to the GPU.
 */
export function createDoll(): SpawnableProp {
  const group = createDollMesh();
  const presence = new Presence(group);
  trackMaterials(presence, group);

  return {
    id: 'doll',
    group,
    setPosition(p) {
      group.position.set(p.x, p.y, p.z);
    },
    setPresence(v) {
      presence.set(v);
    },
    dispose() {
      group.removeFromParent();
      disposeTree(group);
    },
  };
}
