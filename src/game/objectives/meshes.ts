/**
 * Procedural models for the three objective items.
 *
 * Every model is built from THREE geometry at runtime: no textures, no loaders, no
 * network payload. Each builder returns a THREE.Group whose origin sits on the
 * floor, so the lowest point of the model is at local y = 0 and the caller can
 * place it with `group.position.set(x, floorY, z)`.
 *
 * The three materials are deliberately distinct so the player can tell the items
 * apart at a glance in the dark:
 *
 *   bone  — off-white, faintly warm, slightly glossy
 *   urn   — terracotta, rough and matte
 *   relic — dark faceted stone with two faintly glowing eyes
 *
 * Every material carries a weak emissive term: enough to catch a torch sweep or
 * a night-vision glance, far too weak to read as a beacon.
 */

import * as THREE from 'three';

/** The three kinds of physical objective item. */
export type ObjectiveItemKind = 'bone' | 'urn' | 'relic';

/** Builds the model for one objective item kind. */
export function createObjectiveMesh(kind: ObjectiveItemKind): THREE.Group {
  if (kind === 'urn') return createUrnMesh();
  if (kind === 'relic') return createRelicMesh();
  return createBoneMesh();
}

/* ------------------------------------------------------------------- bone */

/**
 * A long pale bone lying flat on the floor: a slim shaft with two knobby ends
 * and two swellings along the middle so the silhouette is not a plain tube.
 * Roughly 44 cm long.
 */
export function createBoneMesh(): THREE.Group {
  const group = new THREE.Group();

  const bone = new THREE.MeshStandardMaterial({
    color: 0xe8dfc9,
    roughness: 0.55,
    metalness: 0.02,
    emissive: 0x6a5f47,
    emissiveIntensity: 0.16,
  });

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.036, 0.3, 10, 1),
    bone,
  );
  shaft.rotation.z = Math.PI / 2; // lay the shaft along X
  shaft.position.y = 0.05;
  group.add(shaft);

  for (const side of [-1, 1]) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), bone);
    knob.scale.set(1.05, 0.92, 1);
    knob.position.set(side * 0.168, 0.05, 0);
    group.add(knob);
  }

  for (const x of [-0.062, 0.062]) {
    const swell = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), bone);
    swell.scale.set(0.85, 1, 1);
    swell.position.set(x, 0.05, 0);
    group.add(swell);
  }

  group.name = 'objective:bone';
  return group;
}

/* -------------------------------------------------------------------- urn */

/**
 * A rounded terracotta vessel: a lathed profile with a foot, a belly, a
 * shoulder, a narrow neck and a flared lip, closed by a conical lid with a
 * knob. Roughly 40 cm tall.
 */
export function createUrnMesh(): THREE.Group {
  const group = new THREE.Group();

  const clay = new THREE.MeshStandardMaterial({
    color: 0xb4623a,
    roughness: 0.86,
    metalness: 0.03,
    emissive: 0x6b2d12,
    emissiveIntensity: 0.18,
  });

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.075, 0.0),
    new THREE.Vector2(0.1, 0.025),
    new THREE.Vector2(0.124, 0.09),
    new THREE.Vector2(0.128, 0.15),
    new THREE.Vector2(0.115, 0.21),
    new THREE.Vector2(0.085, 0.26),
    new THREE.Vector2(0.058, 0.285),
    new THREE.Vector2(0.05, 0.3),
    new THREE.Vector2(0.052, 0.325),
    new THREE.Vector2(0.062, 0.335),
    new THREE.Vector2(0.058, 0.345),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 18), clay);
  group.add(body);

  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.06, 16), clay);
  lid.position.y = 0.372;
  group.add(lid);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), clay);
  knob.position.y = 0.406;
  group.add(knob);

  group.name = 'objective:urn';
  return group;
}

/* ------------------------------------------------------------------ relic */

/**
 * A small angular idol: a stone plinth, an upright tablet and a faceted hood,
 * with two faintly glowing eyes. Roughly 34 cm tall. The relic is the hard
 * objective, so it is the only item the ghost cannot break.
 */
export function createRelicMesh(): THREE.Group {
  const group = new THREE.Group();

  const stone = new THREE.MeshStandardMaterial({
    color: 0x343942,
    roughness: 0.74,
    metalness: 0.14,
    emissive: 0x1d2734,
    emissiveIntensity: 0.22,
    flatShading: true,
  });
  const eye = new THREE.MeshStandardMaterial({
    color: 0x0a0d12,
    roughness: 0.5,
    metalness: 0,
    emissive: 0x8fc6ff,
    emissiveIntensity: 0.9,
  });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.13), stone);
  plinth.position.y = 0.0225;
  group.add(plinth);

  const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.21, 0.04), stone);
  tablet.position.y = 0.15;
  group.add(tablet);

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.09, 4), stone);
  hood.rotation.y = Math.PI / 4;
  hood.position.y = 0.3;
  group.add(hood);

  for (const side of [-1, 1]) {
    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.006), eye);
    pupil.position.set(side * 0.024, 0.17, 0.021);
    group.add(pupil);
  }

  group.name = 'objective:relic';
  return group;
}
