/**
 * The investigator's van.
 *
 * Parked outside the front door where the crew spawns: one merged mesh per
 * flat material (paint, rubber/trim, glass, lamps) plus one gravel contact pad
 * under the wheels, so the genre's home base reads as a parked vehicle instead
 * of a box pasted on the night without costing more than a handful of draw
 * calls. Local +Y is up, -Z is the nose, origin is the ground under the centre
 * of the van. Roughly 4.6 m long, 2.0 m wide over the wheels and 2.16 m tall.
 */

import * as THREE from 'three';
import { boxGeometry, mergeWorldGeometries, type GeoItem } from './props';
import type { MaterialLibrary, MatSlot } from './materials';

const VAN_PARTS = ['body', 'trim', 'glass', 'lamps', 'pad'] as const;
type VanPart = (typeof VAN_PARTS)[number];

/** Overall extents of the vehicle in metres (local X, Y, Z = width, height, length). */
export const VAN_SIZE = { width: 1.9, height: 2.16, length: 4.6 } as const;

/** Wheel layout: four tyres stand proud of the body sides so they read in a 3/4 view. */
export const VAN_WHEEL = {
  count: 4,
  radius: 0.37,
  width: 0.28,
  /** Local X of each hub centre; the outer hub face sits at 0.985. */
  hubX: 0.84,
  axles: [-1.42, 1.38] as const,
} as const;

/**
 * Gravel apron under the van. The exterior ground plane sits 5 cm below the
 * floor datum, so the pad's top lies 1 cm above it and its rim is visible
 * around the body, carrying the baked contact shadow.
 */
export const VAN_PAD = { halfX: 1.8, halfZ: 3.15, y: -0.04 } as const;

const MATERIAL_PARAMS: Record<VanPart, THREE.MeshStandardMaterialParameters> = {
  // Cool steel-blue paint: reads as a panel under torchlight without blowing out.
  body: { color: 0x8f9ca6, roughness: 0.48, metalness: 0.24 },
  // Rubber, bumpers, seams, rack and steel bits, tinted per vertex.
  trim: {
    color: 0xffffff,
    roughness: 0.7,
    metalness: 0.16,
    vertexColors: true,
  },
  // Dark tinted glass; opaque so the van is one surface and no interior shows.
  glass: { color: 0x0e1a24, roughness: 0.08, metalness: 0.45 },
  // Lenses are vertex-coloured (pale headlights, amber markers, red tail
  // lights). The emissive term is a faint warm haze, not a lit headlamp: the
  // crew is inside.
  lamps: {
    color: 0xffffff,
    roughness: 0.28,
    metalness: 0.1,
    vertexColors: true,
    emissive: 0x1c1810,
    emissiveIntensity: 0.45,
  },
  // Matte gravel/dirt pad with vertex-colour contact AO.
  pad: {
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    vertexColors: true,
  },
};

/** Vertex tints for the shared trim/lamps materials. */
const TRIM = new THREE.Color(0x1b1f24);
const TYRE = new THREE.Color(0x0f1114);
const STEEL = new THREE.Color(0x8b9197);
const PLATE = new THREE.Color(0xb6b2a4);
const PALE = new THREE.Color(0xe9e3d0);
const RED = new THREE.Color(0x8a2019);
const AMBER = new THREE.Color(0xc9862c);

/* ---------------------------------------------------------------- layout */

const HALF_W = 0.9;
const BODY_BOTTOM = 0.36;
const CAB_ROOF = 1.94;
const CARGO_ROOF = 2.1;
const FRONT_AXLE = VAN_WHEEL.axles[0];
const REAR_AXLE = VAN_WHEEL.axles[1];
const AXLES = VAN_WHEEL.axles;
const WHEEL_R = VAN_WHEEL.radius;
const HUB_X = VAN_WHEEL.hubX;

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

/** A half-torus wheel-arch flare over the top of a wheel, in the YZ plane. */
function arch(
  radius: number,
  tube: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(radius, tube, 4, 10, Math.PI);
  geo.rotateY(Math.PI / 2);
  return place(geo, x, y, z);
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
 * A convex (z, y) profile, listed clockwise in (z, y), extruded across X.
 * Flat normals: used for the sloped cab greenhouse so no wedge gap opens
 * behind the windshield.
 */
function prism(
  profile: ReadonlyArray<readonly [number, number]>,
  halfWidth: number,
): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const tri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    n: readonly [number, number, number],
  ): void => {
    position.push(...a, ...b, ...c);
    normal.push(...n, ...n, ...n);
  };
  const n = profile.length;
  // Profile pairs are [z, y]; position triples are [x, y, z] - emit y second.
  const at = (x: number, p: readonly [number, number]): [number, number, number] => [
    x,
    p[1],
    p[0],
  ];
  for (let i = 1; i + 1 < n; i++) {
    const p0 = profile[0];
    const p1 = profile[i];
    const p2 = profile[i + 1];
    tri(at(halfWidth, p0), at(halfWidth, p1), at(halfWidth, p2), [1, 0, 0]);
    tri(at(-halfWidth, p0), at(-halfWidth, p2), at(-halfWidth, p1), [-1, 0, 0]);
  }
  for (let i = 0; i < n; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % n];
    const dz = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dz, dy) || 1;
    const nrm: [number, number, number] = [0, dz / len, -dy / len];
    tri(at(-halfWidth, a), at(-halfWidth, b), at(halfWidth, b), nrm);
    tri(at(-halfWidth, a), at(halfWidth, b), at(halfWidth, a), nrm);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return geo;
}

/**
 * The gravel apron under the van, with its contact shadow baked into the
 * vertex colours: near-black under the body and each tyre, fading to lighter
 * gravel at the rim where the torch reaches it.
 */
function contactPad(): THREE.BufferGeometry {
  const base = new THREE.Color(0x59534b);
  const rim = new THREE.Color(0x423e37);
  const shade = new THREE.Color(0x070808);
  const c = new THREE.Color();
  const colourAt = (x: number, z: number): THREE.Color => {
    const q = Math.min(1, Math.hypot(x / VAN_PAD.halfX, z / VAN_PAD.halfZ));
    c.copy(base).lerp(rim, q * q);
    // Deterministic grain so the apron does not read as flat paint.
    const grain = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    c.multiplyScalar(0.86 + (grain - Math.floor(grain)) * 0.28);
    // Soft box shadow under the body, deepened under each tyre.
    const dx = Math.max(Math.abs(x) - 1.02, 0);
    const dz = Math.max(Math.abs(z) - 2.34, 0);
    let ao = Math.max(0, 1 - Math.hypot(dx, dz) / 0.62);
    ao = ao * ao * (3 - 2 * ao);
    for (const side of [-1, 1]) {
      for (const axle of AXLES) {
        const e = Math.hypot((x - side * 0.86) / 0.42, (z - axle) / 0.66);
        const k = Math.max(0, 1 - e);
        ao = Math.max(ao, k * k * (3 - 2 * k));
      }
    }
    c.lerp(shade, Math.min(1, ao) * 0.94);
    return c;
  };
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const push = (x: number, z: number): void => {
    position.push(x, VAN_PAD.y, z);
    normal.push(0, 1, 0);
    const v = colourAt(x, z);
    color.push(v.r, v.g, v.b);
  };
  const SEG = 24;
  const RINGS = [0.36, 0.58, 0.76, 0.9, 1];
  const at = (t: number, k: number): [number, number] => {
    const a = (k / SEG) * Math.PI * 2;
    return [Math.cos(a) * VAN_PAD.halfX * t, Math.sin(a) * VAN_PAD.halfZ * t];
  };
  for (let k = 0; k < SEG; k++) {
    const a = at(RINGS[0], k);
    const b = at(RINGS[0], k + 1);
    push(0, 0);
    push(b[0], b[1]);
    push(a[0], a[1]);
  }
  for (let r = 0; r + 1 < RINGS.length; r++) {
    for (let k = 0; k < SEG; k++) {
      const i0 = at(RINGS[r], k);
      const i1 = at(RINGS[r], k + 1);
      const o0 = at(RINGS[r + 1], k);
      const o1 = at(RINGS[r + 1], k + 1);
      push(i0[0], i0[1]);
      push(i1[0], i1[1]);
      push(o1[0], o1[1]);
      push(i0[0], i0[1]);
      push(o1[0], o1[1]);
      push(o0[0], o0[1]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geo;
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
    pad: [],
  };
  const body = (geo: THREE.BufferGeometry): void => {
    buckets.body.push({ geo });
  };
  const trim = (geo: THREE.BufferGeometry, color: THREE.Color = TRIM): void => {
    buckets.trim.push({ geo, color });
  };
  const glass = (geo: THREE.BufferGeometry): void => {
    buckets.glass.push({ geo });
  };
  const lamp = (geo: THREE.BufferGeometry, color: THREE.Color): void => {
    buckets.lamps.push({ geo, color });
  };

  /* ------------------------------------------------------------ chassis */

  // Underbody, inset from the body sides so a dark gap reads under the sills.
  trim(box(1.5, 0.22, 4.0, 0, 0.34, 0), TYRE);

  /* --------------------------------------------------------------- body */

  // Cargo box: the tall rear volume, roof 16 cm above the cab.
  body(
    box(
      HALF_W * 2,
      CARGO_ROOF - BODY_BOTTOM,
      2.4,
      0,
      (CARGO_ROOF + BODY_BOTTOM) / 2,
      1.04,
    ),
  );

  // Cab greenhouse: wedge from the windshield base up to the cab roof.
  body(
    prism(
      [
        [-1.82, 1.14],
        [-1.53, CAB_ROOF],
        [-0.15, CAB_ROOF],
        [-0.15, 1.16],
      ],
      0.87,
    ),
  );

  // Cab lower body and short hood shelf.
  body(box(HALF_W * 2, 0.8, 1.96, 0, 0.76, -1.2));
  for (const side of [-1, 1]) {
    body(box(0.06, 0.02, 0.32, side * 0.5, 1.17, -2.0));
  }

  // Windshield, A-pillars and cowl vent.
  body(box(0.09, 0.88, 0.085, -0.825, 1.544, -1.692, 0.348));
  body(box(0.09, 0.88, 0.085, 0.825, 1.544, -1.692, 0.348));
  glass(box(1.56, 0.84, 0.04, 0, 1.544, -1.686, 0.348));
  trim(box(1.58, 0.03, 0.1, 0, 1.172, -1.9));

  // Side windows, split by a B-pillar strip.
  for (const side of [-1, 1]) {
    glass(box(0.03, 0.46, 0.86, side * 0.873, 1.6, -0.74));
    trim(box(0.035, 0.48, 0.06, side * 0.875, 1.6, -0.74));
  }

  // Dark seam between cab and cargo box, up to the cargo roof.
  trim(box(HALF_W * 2 + 0.02, 1.71, 0.045, 0, 1.215, -0.19));

  /* ------------------------------------------------------------ wheels */

  for (const side of [-1, 1]) {
    for (const axle of AXLES) {
      // Arch flare over the top half of the wheel.
      trim(arch(0.445, 0.045, side * 0.905, WHEEL_R, axle));
      // Tyre, steel hub and dark centre cap, proud of the body side.
      trim(drum(WHEEL_R, VAN_WHEEL.width, 16, side * HUB_X, WHEEL_R, axle), TYRE);
      trim(drum(0.215, 0.03, 10, side * (HUB_X + 0.13), WHEEL_R, axle), STEEL);
      trim(drum(0.075, 0.05, 8, side * (HUB_X + 0.13), WHEEL_R, axle), TRIM);
      // Mudflap behind the wheel.
      trim(box(0.26, 0.24, 0.035, side * 0.86, 0.27, axle + 0.47), TYRE);
    }
  }

  /* -------------------------------------------------------- side panels */

  for (const side of [-1, 1]) {
    // Rocker step between the arches and a full-length rub strip.
    trim(box(0.06, 0.11, 1.7, side * 0.895, 0.415, -0.02));
    trim(box(0.025, 0.09, 3.5, side * 0.902, 0.95, 0.34));
    // Cab door seams and handle.
    trim(box(0.02, 0.7, 0.025, side * 0.902, 0.79, -1.28));
    trim(box(0.02, 0.7, 0.025, side * 0.902, 0.79, -0.36));
    trim(box(0.035, 0.05, 0.17, side * 0.912, 1.1, -0.56), STEEL);
  }

  // Sliding cargo door on the right-hand side.
  trim(box(0.02, 1.32, 0.03, 0.902, 1.22, 0.22));
  trim(box(0.02, 1.32, 0.03, 0.902, 1.22, 1.12));
  trim(box(0.02, 0.03, 0.9, 0.902, 1.88, 0.67));
  trim(box(0.02, 0.03, 0.66, 0.902, 0.56, 0.55));
  trim(box(0.03, 0.055, 0.18, 0.912, 1.16, 0.96), STEEL);
  // Rear quarter panel seam on the right.
  trim(box(0.02, 0.92, 0.025, 0.902, 1.46, 1.68));

  // Left-hand cargo panel seams and fuel filler cap.
  trim(box(0.02, 0.98, 0.025, -0.902, 1.42, 0.78));
  trim(box(0.02, 0.98, 0.025, -0.902, 1.42, 1.62));
  trim(box(0.025, 0.16, 0.16, -0.906, 0.8, 0.06));

  /* ------------------------------------------------------------- front */

  // Bumper with skid insert, air dam, plate.
  trim(box(1.9, 0.26, 0.15, 0, 0.46, -2.24));
  trim(box(1.5, 0.14, 0.1, 0, 0.25, -2.21), TYRE);
  trim(box(1.2, 0.07, 0.02, 0, 0.4, -2.322), STEEL);
  trim(box(0.44, 0.13, 0.02, 0, 0.62, -2.324), PLATE);
  // Grille with two steel slats, headlights and amber indicators.
  trim(box(0.96, 0.2, 0.05, 0, 0.88, -2.19));
  trim(box(0.9, 0.025, 0.02, 0, 0.93, -2.216), STEEL);
  trim(box(0.9, 0.025, 0.02, 0, 0.84, -2.216), STEEL);
  lamp(box(0.34, 0.19, 0.045, -0.68, 0.88, -2.196), PALE);
  lamp(box(0.34, 0.19, 0.045, 0.68, 0.88, -2.196), PALE);
  lamp(box(0.16, 0.07, 0.045, -0.72, 0.68, -2.196), AMBER);
  lamp(box(0.16, 0.07, 0.045, 0.72, 0.68, -2.196), AMBER);

  /* -------------------------------------------------------------- rear */

  trim(box(1.9, 0.22, 0.15, 0, 0.45, 2.24));
  trim(box(0.03, 1.5, 0.02, 0, 1.24, 2.248));
  trim(box(0.44, 0.13, 0.02, 0, 0.62, 2.252), PLATE);
  lamp(box(0.14, 0.36, 0.045, -0.82, 1.0, 2.252), RED);
  lamp(box(0.14, 0.36, 0.045, 0.82, 1.0, 2.252), RED);
  lamp(box(0.32, 0.045, 0.03, 0, 2.02, 2.247), RED);
  for (const side of [-1, 1]) {
    glass(box(0.58, 0.42, 0.025, side * 0.4, 1.72, 2.247));
    trim(box(0.15, 0.045, 0.025, side * 0.11, 1.14, 2.25), STEEL);
  }

  /* ------------------------------------------------- mirrors and roof */

  for (const side of [-1, 1]) {
    trim(box(0.09, 0.035, 0.05, side * 0.895, 1.36, -1.44));
    trim(box(0.11, 0.18, 0.075, side * 0.925, 1.4, -1.44));
    glass(box(0.085, 0.132, 0.015, side * 0.925, 1.4, -1.398));
    // Roof drip rails and rack rails.
    trim(box(0.04, 0.035, 2.36, side * 0.89, 2.095, 1.04));
    trim(box(0.05, 0.05, 1.9, side * 0.66, 2.12, 1.08));
  }
  for (const z of [0.3, 1.08, 1.86]) {
    trim(box(1.38, 0.04, 0.06, 0, 2.145, z));
  }

  // Whip antenna on the left front cowl.
  trim(rod(0.028, 0.06, 6, -0.82, 1.16, -1.78));
  trim(rod(0.012, 0.8, 6, -0.82, 1.22, -1.78));

  /* -------------------------------------------------------------- pad */

  buckets.pad.push({ geo: contactPad() });

  /* ----------------------------------------------------------- assembly */

  const group = new THREE.Group();
  group.name = 'level:van';
  for (const part of VAN_PARTS) {
    const items = buckets[part];
    if (items.length === 0) continue;
    const material = new THREE.MeshStandardMaterial(MATERIAL_PARAMS[part]);
    material.name = `van:${part}`;
    const mesh = new THREE.Mesh(mergeWorldGeometries(items), material);
    mesh.name = `level:van:${part}`;
    mesh.castShadow = part !== 'pad';
    mesh.receiveShadow = true;
    group.add(mesh);
    if (lib) lib.materials.set(`van:${part}` as MatSlot, material);
  }
  return group;
}
