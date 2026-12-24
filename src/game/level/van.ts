/**
 * The investigator's van.
 *
 * Parked outside the front door where the crew spawns: one merged mesh per
 * flat material (body, dark trim, glass, lamps), so the genre's home base
 * reads as a vehicle instead of an empty spawn point without costing more
 * than a handful of draw calls. Local +Y is up, -Z is the nose, origin is the
 * ground under the centre of the van. Roughly 4.6 m long, 1.9 m wide and
 * 2.1 m tall.
 */

import * as THREE from 'three';
import { boxGeometry, mergeWorldGeometries, type GeoItem } from './props';
import type { MaterialLibrary, MatSlot } from './materials';

const VAN_PARTS = ['body', 'trim', 'glass', 'lamps'] as const;
type VanPart = (typeof VAN_PARTS)[number];

/** Overall extents of the van mesh in metres (local X, Y, Z = width, height, length). */
export const VAN_SIZE = { width: 1.9, height: 2.05, length: 4.6 } as const;

const MATERIAL_PARAMS: Record<VanPart, THREE.MeshStandardMaterialParameters> = {
  // Off-white paint: readable in torchlight and moonlight without glowing.
  body: { color: 0xc9c5b8, roughness: 0.58, metalness: 0.12 },
  // Rubber, bumpers, seams, rack: charcoal with a little sheen.
  trim: { color: 0x1c2024, roughness: 0.74, metalness: 0.18 },
  // Dark tinted glass; opaque so the van is one surface and no interior shows.
  glass: { color: 0x0d1720, roughness: 0.12, metalness: 0.35 },
  // Lenses are vertex-coloured (pale headlights, red tail lights). The
  // emissive term is a faint warm haze, not a lit headlamp: the crew is inside.
  lamps: {
    color: 0xffffff,
    roughness: 0.28,
    metalness: 0.1,
    vertexColors: true,
    emissive: 0x1c1810,
    emissiveIntensity: 0.45,
  },
};

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);

/** Moves a geometry into van local space. */
function place(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m.compose(_v.set(x, y, z), _q, _one);
  geo.applyMatrix4(_m);
  return geo;
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return place(boxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

/** A wheel or hub lying on the X axis. */
function drum(
  radius: number,
  width: number,
  segments: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  return place(
    new THREE.CylinderGeometry(radius, radius, width, segments, 1),
    x,
    y,
    z,
    0,
    0,
    Math.PI / 2,
  );
}

/** A vertical rod: antenna, antenna base. */
function rod(
  radius: number,
  height: number,
  segments: number,
  x: number,
  yBottom: number,
  z: number,
): THREE.BufferGeometry {
  return place(
    new THREE.CylinderGeometry(radius, radius, height, segments, 1),
    x,
    yBottom + height / 2,
    z,
  );
}

/**
 * Builds the van group, positioned and rotated by the caller.
 *
 * When a material library is given, the van's flat materials are registered in
 * it so the level's existing `materials.dispose()` releases them with the rest
 * of the building on unload.
 */
export function createVanMesh(lib?: MaterialLibrary): THREE.Group {
  const buckets: Record<VanPart, GeoItem[]> = {
    body: [],
    trim: [],
    glass: [],
    lamps: [],
  };
  const add = (part: VanPart, geo: THREE.BufferGeometry, color?: THREE.Color): void => {
    buckets[part].push({ geo, color });
  };

  const HALF_W = 0.9;
  const ROOF = 2.0;
  const BODY_BOTTOM = 0.38;
  const WHEEL_R = 0.36;
  const FRONT_AXLE = -1.42;
  const REAR_AXLE = 1.38;

  /* ---------------------------------------------------------------- body */

  // Underbody and chassis.
  add('trim', box(1.56, 0.2, 3.9, 0, 0.34, 0));

  // Cargo box.
  add(
    'body',
    box(HALF_W * 2, ROOF - BODY_BOTTOM, 2.52, 0, (ROOF + BODY_BOTTOM) / 2, 0.99),
  );

  // Cab lower body and hood.
  add('body', box(1.8, 0.76, 1.93, 0, 0.76, -1.235));
  add('body', box(1.7, 0.06, 0.95, 0, 1.155, -1.72));

  // Cab upper.
  add('body', box(1.76, ROOF - 1.14, 1.28, 0, (ROOF + 1.14) / 2, -0.91));

  // Sloped windshield and its A-pillars.
  const WINDSHIELD_TILT = 0.4;
  add('glass', box(1.6, 0.84, 0.035, 0, 1.54, -1.735, WINDSHIELD_TILT));
  add('body', box(0.1, 0.86, 0.06, -0.85, 1.54, -1.735, WINDSHIELD_TILT));
  add('body', box(0.1, 0.86, 0.06, 0.85, 1.54, -1.735, WINDSHIELD_TILT));

  // Side windows (cab).
  for (const side of [-1, 1]) {
    add('glass', box(0.035, 0.5, 0.78, side * 0.895, 1.56, -0.92));
  }

  /* ----------------------------------------------------------- wheel wells */

  // Dark wheel arch bands on the body sides above each wheel.
  for (const side of [-1, 1]) {
    for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      add('trim', box(0.035, 0.28, 0.92, side * 0.902, 0.72, axle));
    }
  }

  // Wheels: four tyres and four body-coloured hubcaps, standing proud of the
  // body sides so they read in profile.
  for (const side of [-1, 1]) {
    for (const axle of [FRONT_AXLE, REAR_AXLE]) {
      add('trim', drum(WHEEL_R, 0.24, 14, side * 0.82, WHEEL_R, axle));
      add('body', drum(0.17, 0.23, 8, side * 0.835, WHEEL_R, axle));
      // Mudflap behind each wheel.
      add('trim', box(0.28, 0.22, 0.035, side * 0.8, 0.3, axle + 0.395));
    }
  }

  /* ------------------------------------------------------------- trim/detail */

  // Front and rear bumpers.
  add('trim', box(1.88, 0.18, 0.12, 0, 0.42, -2.24));
  add('trim', box(1.88, 0.18, 0.12, 0, 0.42, 2.24));

  // Grille.
  add('trim', box(0.96, 0.2, 0.04, 0, 0.94, -2.205));

  // Cab door outlines and handles, both sides.
  for (const side of [-1, 1]) {
    const x = side * 0.905;
    add('trim', box(0.02, 0.96, 0.025, x, 0.92, -0.44));
    add('trim', box(0.02, 0.96, 0.025, x, 0.92, -1.46));
    add('trim', box(0.02, 0.025, 1.02, x, 1.4, -0.95));
    add('trim', box(0.02, 0.025, 1.02, x, 0.44, -0.95));
    add('trim', box(0.024, 0.05, 0.16, side * 0.908, 1.12, -0.62));
  }

  // Sliding cargo door outline and handle on the right side.
  add('trim', box(0.02, 1.08, 0.025, HALF_W - 0.005, 1.18, 0.18));
  add('trim', box(0.02, 1.08, 0.025, HALF_W - 0.005, 1.18, 1.12));
  add('trim', box(0.02, 0.025, 0.95, HALF_W - 0.005, 1.72, 0.65));
  add('trim', box(0.02, 0.025, 0.95, HALF_W - 0.005, 0.64, 0.65));
  add('trim', box(0.02, 0.05, 0.16, HALF_W - 0.002, 1.15, 0.98));

  // Rear door split seam and handles.
  add('trim', box(0.022, 1.34, 0.02, 0, 1.19, 2.256));
  for (const side of [-1, 1]) {
    add('trim', box(0.14, 0.04, 0.025, side * 0.1, 1.02, 2.258));
    // Rear door windows.
    add('glass', box(0.56, 0.44, 0.025, side * 0.42, 1.66, 2.252));
  }

  // Wing mirrors (outer face at x = 0.95: the van's full width).
  for (const side of [-1, 1]) {
    add('trim', box(0.06, 0.03, 0.04, side * 0.905, 1.4, -1.52));
    add('trim', box(0.1, 0.13, 0.07, side * 0.9, 1.42, -1.52));
  }

  // Roof rack: two rails and three crossbars.
  for (const side of [-1, 1]) {
    add('trim', box(0.05, 0.05, 2.0, side * 0.7, 2.025, 0.98));
  }
  for (const z of [0.25, 0.98, 1.71]) {
    add('trim', box(1.46, 0.04, 0.06, 0, 2.03, z));
  }

  // Whip antenna on the left front cowl.
  add('trim', rod(0.03, 0.05, 6, -0.84, 1.14, -1.85));
  add('trim', rod(0.012, 0.86, 6, -0.84, 1.19, -1.85));

  /* --------------------------------------------------------------- lamps */

  const pale = new THREE.Color(0xe8e2cc);
  const red = new THREE.Color(0x7a1b16);
  // Headlights (off: pale lens only).
  add('lamps', box(0.3, 0.22, 0.05, -0.69, 0.94, -2.205), pale);
  add('lamps', box(0.3, 0.22, 0.05, 0.69, 0.94, -2.205), pale);
  // Tail lights.
  add('lamps', box(0.14, 0.34, 0.04, -0.83, 0.94, 2.26), red);
  add('lamps', box(0.14, 0.34, 0.04, 0.83, 0.94, 2.26), red);

  /* ------------------------------------------------------------ assembly */

  const group = new THREE.Group();
  group.name = 'level:van';
  for (const part of VAN_PARTS) {
    const items = buckets[part];
    if (items.length === 0) continue;
    const material = new THREE.MeshStandardMaterial(MATERIAL_PARAMS[part]);
    material.name = `van:${part}`;
    const mesh = new THREE.Mesh(mergeWorldGeometries(items), material);
    mesh.name = `level:van:${part}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (lib) lib.materials.set(`van:${part}` as MatSlot, material);
  }
  return group;
}
