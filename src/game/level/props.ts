/**
 * Procedural furniture.
 *
 * Every prop archetype is modelled from primitives into a set of merged
 * BufferGeometry parts (world space is applied later by the generator). Models use
 * rounded/bevelled slabs, tapered legs, lathed profiles and cushions so they read
 * as furniture rather than as a pile of boxes.
 *
 * This module also owns the room layout recipes: for every room archetype it says
 * which furniture goes where, which is what makes each room type recognisable.
 */

import * as THREE from 'three';
import type { Vec3 } from '../../core/types';
import type { Rng } from '../../core/rng';
import type { BoxCollider, MapSpec } from '../data/schema';
import type { MatSlot } from './materials';
import { ensureUv1, type MaterialLibrary } from './materials';
import type { SurfaceKind } from './types';

/**
 * The kind of place a map is.
 *
 * The archetype of a room depends on it: a corridor is a corridor of lockers
 * in a school and a corridor with a bench in a prison, and the same cell is a
 * cell in one and a padded cell in the other.
 */
export type BuildingStyle = MapSpec['buildingStyle'];

export const CEIL_HEIGHT = 2.8;

/* --------------------------------------------------------------- primitives */

export interface PropPart {
  slot: MatSlot;
  geo: THREE.BufferGeometry;
  color?: THREE.Color;
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3(1, 1, 1);

/** Places a geometry into prop local space (origin at the floor, +Y up). */
export function part(
  slot: MatSlot,
  geo: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  color?: THREE.Color,
): PropPart {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m.compose(_v.set(x, y, z), _q, _s);
  geo.applyMatrix4(_m);
  return { slot, geo, color };
}

/**
 * Builds a box without going through THREE.BoxGeometry.
 * A level contains well over a thousand boxes, and the generic constructor
 * dominates generation time, so the vertex data is written by hand.
 */
export function boxGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(36 * 3);
  const normals = new Float32Array(36 * 3);
  const uvs = new Float32Array(36 * 2);
  let p = 0;

  const face = (
    n: readonly [number, number, number],
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d2: readonly [number, number, number],
  ): void => {
    const tri = (
      v0: readonly [number, number, number],
      v1: readonly [number, number, number],
      v2: readonly [number, number, number],
    ): void => {
      for (const v of [v0, v1, v2]) {
        positions[p * 3] = v[0];
        positions[p * 3 + 1] = v[1];
        positions[p * 3 + 2] = v[2];
        normals[p * 3] = n[0];
        normals[p * 3 + 1] = n[1];
        normals[p * 3 + 2] = n[2];
        p++;
      }
    };
    tri(a, b, c);
    tri(a, c, d2);
  };

  face([1, 0, 0], [hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]);
  face([-1, 0, 0], [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]);
  face([0, 1, 0], [-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]);
  face([0, -1, 0], [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]);
  face([0, 0, 1], [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]);
  face([0, 0, -1], [hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]);

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

export function boxPart(
  slot: MatSlot,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  color?: THREE.Color,
): PropPart {
  return part(slot, boxGeometry(w, h, d), x, y, z, 0, ry, 0, color);
}

/** A slab with rounded corners and bevelled edges — the workhorse of the furniture set. */
export function rboxPart(
  slot: MatSlot,
  w: number,
  h: number,
  d: number,
  radius: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  color?: THREE.Color,
): PropPart {
  const bevel = Math.max(
    0.0015,
    Math.min(radius, d / 2 - 0.0015, w / 2 - 0.0015, h / 2 - 0.0015),
  );
  const shape = roundedRectShape(
    Math.max(0.01, w - 2 * bevel),
    Math.max(0.01, h - 2 * bevel),
    Math.max(0.001, radius - bevel),
  );
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, d - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: 0,
    bevelSegments: 1,
    curveSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -(d - 2 * bevel) / 2);
  return part(slot, geo, x, y, z, 0, ry, 0, color);
}

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  const rr = Math.max(0.0005, Math.min(r, w / 2 - 0.0005, h / 2 - 0.0005));
  const x = -w / 2;
  const y = -h / 2;
  shape.moveTo(x + rr, y);
  shape.lineTo(x + w - rr, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + rr);
  shape.lineTo(x + w, y + h - rr);
  shape.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  shape.lineTo(x + rr, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - rr);
  shape.lineTo(x, y + rr);
  shape.quadraticCurveTo(x, y, x + rr, y);
  return shape;
}

/**
 * A slab whose top face is smaller than its base — a cushion that has been sat
 * on. The sloping sides catch the light, so a seat reads as upholstery and not
 * as a crate, and it costs no more than a plain box.
 */
export function taperPart(
  slot: MatSlot,
  w: number,
  h: number,
  d: number,
  taper: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  color?: THREE.Color,
): PropPart {
  const geo = boxGeometry(w, h, d);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0) {
      pos.setX(i, pos.getX(i) * taper);
      pos.setZ(i, pos.getZ(i) * taper);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return part(slot, geo, x, y, z, 0, ry, 0, color);
}

export function cylPart(
  slot: MatSlot,
  rTop: number,
  rBottom: number,
  h: number,
  seg: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  color?: THREE.Color,
  open = false,
): PropPart {
  return part(
    slot,
    new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open),
    x,
    y,
    z,
    rx,
    ry,
    rz,
    color,
  );
}

export function spherePart(
  slot: MatSlot,
  r: number,
  x = 0,
  y = 0,
  z = 0,
  seg = 12,
  color?: THREE.Color,
): PropPart {
  return part(
    slot,
    new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)),
    x,
    y,
    z,
    0,
    0,
    0,
    color,
  );
}

export function lathePart(
  slot: MatSlot,
  profile: Array<[number, number]>,
  seg: number,
  x = 0,
  y = 0,
  z = 0,
  color?: THREE.Color,
): PropPart {
  const pts = profile.map(([px, py]) => new THREE.Vector2(px, py));
  return part(slot, new THREE.LatheGeometry(pts, seg), x, y, z, 0, 0, 0, color);
}

/** A hanging curtain panel with sinusoidal folds. */
export function wavyPanel(
  slot: MatSlot,
  w: number,
  h: number,
  folds: number,
  amp: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
  color?: THREE.Color,
): PropPart {
  // Height segments only subdivided the wave's constant direction: the
  // fold displacement depends on x alone, so 2 rows shade like 4.
  const geo = new THREE.PlaneGeometry(w, h, Math.max(10, folds * 6), 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const t = px / w + 0.5;
    pos.setZ(i, Math.sin(t * folds * Math.PI * 2) * amp);
  }
  geo.computeVertexNormals();
  return part(slot, geo, x, y, z, 0, ry, 0, color);
}

/* ------------------------------------------------------------ prop archetypes */

export interface PropModel {
  parts: PropPart[];
  /** Collision half extents (local AABB). */
  half: Vec3;
  collide: boolean;
  throwable: boolean;
  movable: boolean;
  light?: { color: number; intensity: number; distance: number; flicker?: boolean };
}

const C = {
  wood: new THREE.Color(0x8a6440),
  woodDark: new THREE.Color(0x4c3623),
  fabric: new THREE.Color(0x777067),
  fabricDark: new THREE.Color(0x4a4640),
  leather: new THREE.Color(0x54392a),
  metal: new THREE.Color(0x9aa0a6),
  dark: new THREE.Color(0x2f3338),
  ceramic: new THREE.Color(0xe8e6e0),
  glass: new THREE.Color(0xa9c4d2),
  plastic: new THREE.Color(0xc2c5c8),
  cardboard: new THREE.Color(0xa98358),
  leaf: new THREE.Color(0x47723f),
  soil: new THREE.Color(0x3a2e22),
  paper: new THREE.Color(0xd9d3c5),
  stone: new THREE.Color(0x8e8b85),
};

const legs = (
  parts: PropPart[],
  w: number,
  d: number,
  h: number,
  rTop = 0.032,
  rBot = 0.045,
  slot: MatSlot = 'trim',
  inset = 0.08,
): void => {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        cylPart(
          slot,
          rTop,
          rBot,
          h,
          6,
          sx * (w / 2 - inset),
          h / 2,
          sz * (d / 2 - inset),
        ),
      );
    }
  }
};

/* --- seating --- */

function sofaModel(): PropModel {
  const p: PropPart[] = [];
  // The frame is what makes a sofa read as a sofa: a plinth, a wooden deck
  // let into the frame, cushions that taper towards the front, a back that
  // stands behind the seat, and arms that overhang both. Every junction has
  // a reveal, so the torch light breaks the silhouette instead of bouncing
  // off one upholstered slab.
  p.push(rboxPart('fabric', 1.86, 0.26, 0.82, 0.035, 0, 0.28, 0, 0, C.fabricDark));
  p.push(rboxPart('trim', 1.62, 0.08, 0.78, 0.014, 0, 0.45, 0, 0, C.wood));
  p.push(taperPart('fabric', 0.81, 0.16, 0.6, 0.95, -0.415, 0.57, 0.1, 0, C.fabric));
  p.push(taperPart('fabric', 0.81, 0.16, 0.6, 0.95, 0.415, 0.57, 0.1, 0, C.fabric));
  p.push(rboxPart('fabric', 1.86, 0.5, 0.18, 0.05, 0, 0.61, -0.32, 0, C.fabricDark));
  p.push(taperPart('fabric', 0.81, 0.34, 0.16, 0.92, -0.415, 0.7, -0.19, 0, C.fabric));
  p.push(taperPart('fabric', 0.81, 0.34, 0.16, 0.92, 0.415, 0.7, -0.19, 0, C.fabric));
  p.push(rboxPart('fabric', 0.19, 0.46, 0.88, 0.08, -0.935, 0.5, 0, 0, C.fabric));
  p.push(rboxPart('fabric', 0.19, 0.46, 0.88, 0.08, 0.935, 0.5, 0, 0, C.fabric));
  // Scatter cushions and a throw over one arm: the sofa reads as lived in
  // under the torch from across the room.
  p.push(
    rboxPart(
      'fabric',
      0.34,
      0.32,
      0.14,
      0.065,
      -0.55,
      0.79,
      -0.1,
      0.28,
      new THREE.Color(0x7a4a36),
    ),
  );
  p.push(
    rboxPart(
      'fabric',
      0.32,
      0.3,
      0.14,
      0.065,
      0.52,
      0.78,
      -0.1,
      -0.24,
      new THREE.Color(0x8a7444),
    ),
  );
  p.push(
    rboxPart(
      'fabric',
      0.21,
      0.05,
      0.5,
      0.02,
      0.935,
      0.75,
      0.02,
      0,
      new THREE.Color(0x4a5a52),
    ),
  );
  p.push(
    rboxPart(
      'fabric',
      0.12,
      0.36,
      0.42,
      0.03,
      0.99,
      0.57,
      0.04,
      0,
      new THREE.Color(0x4a5a52),
    ),
  );
  legs(p, 1.86, 0.82, 0.15, 0.032, 0.045);
  return {
    parts: p,
    half: { x: 1.06, y: 0.42, z: 0.46 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function armchairModel(): PropModel {
  const p: PropPart[] = [];
  // The same construction as the sofa, one size down: a plinth, a wooden
  // seat deck let into the frame, a tapered seat cushion, a back that stands
  // behind it and arms that overhang the frame on both sides.
  p.push(rboxPart('fabric', 0.8, 0.24, 0.76, 0.03, 0, 0.29, 0, 0, C.fabricDark));
  p.push(rboxPart('trim', 0.58, 0.07, 0.6, 0.012, 0, 0.445, 0, 0, C.wood));
  p.push(taperPart('fabric', 0.56, 0.15, 0.52, 0.95, 0, 0.555, 0.06, 0, C.fabric));
  p.push(rboxPart('fabric', 0.8, 0.54, 0.16, 0.05, 0, 0.62, -0.3, 0, C.fabricDark));
  p.push(taperPart('fabric', 0.56, 0.32, 0.15, 0.92, 0, 0.71, -0.18, 0, C.fabric));
  p.push(rboxPart('fabric', 0.16, 0.42, 0.8, 0.07, -0.37, 0.49, 0, 0, C.fabric));
  p.push(rboxPart('fabric', 0.16, 0.42, 0.8, 0.07, 0.37, 0.49, 0, 0, C.fabric));
  legs(p, 0.8, 0.76, 0.17, 0.028, 0.038);
  return {
    parts: p,
    half: { x: 0.44, y: 0.44, z: 0.42 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function chairModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('trim', 0.46, 0.055, 0.44, 0.015, 0, 0.45, 0, 0, C.wood));
  p.push(rboxPart('fabric', 0.42, 0.05, 0.4, 0.02, 0, 0.49, 0, 0, C.fabric));
  p.push(rboxPart('trim', 0.44, 0.48, 0.05, 0.015, 0, 0.71, -0.2, 0, C.wood));
  p.push(rboxPart('trim', 0.3, 0.16, 0.035, 0.012, 0, 0.82, -0.2, 0, C.woodDark));
  legs(p, 0.42, 0.4, 0.45, 0.022, 0.028, 'trim', 0.03);
  return {
    parts: p,
    half: { x: 0.23, y: 0.46, z: 0.24 },
    collide: true,
    throwable: false,
    movable: true,
  };
}

/* --- tables --- */

function coffeeTableModel(): PropModel {
  const p: PropPart[] = [];
  // The top was a slab floating on four dowels. It now has a chamfered
  // under-edge, an apron on all four sides and a shelf let between the legs.
  p.push(rboxPart('trim', 1.18, 0.055, 0.62, 0.02, 0, 0.395, 0, 0, C.wood));
  p.push(rboxPart('trim', 1.12, 0.03, 0.56, 0.012, 0, 0.352, 0, 0, C.woodDark));
  p.push(boxPart('trim', 1.06, 0.06, 0.035, 0, 0.31, -0.27, 0, C.woodDark));
  p.push(boxPart('trim', 1.06, 0.06, 0.035, 0, 0.31, 0.27, 0, C.woodDark));
  p.push(boxPart('trim', 0.035, 0.06, 0.48, -0.53, 0.31, 0, 0, C.woodDark));
  p.push(boxPart('trim', 0.035, 0.06, 0.48, 0.53, 0.31, 0, 0, C.woodDark));
  p.push(rboxPart('trim', 1.0, 0.03, 0.46, 0.01, 0, 0.265, 0, 0, C.wood));
  legs(p, 1.1, 0.54, 0.36, 0.026, 0.036, 'trim', 0.03);
  return {
    parts: p,
    half: { x: 0.59, y: 0.22, z: 0.31 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function diningTableModel(): PropModel {
  const p: PropPart[] = [];
  // A plank on four dowels. Now the plank sits on a banded under-edge and a
  // full apron frame, with a stretcher between the legs, so the table reads
  // as a piece of joinery rather than a floating surface.
  p.push(rboxPart('trim', 1.92, 0.065, 0.96, 0.02, 0, 0.72, 0, 0, C.wood));
  p.push(rboxPart('trim', 1.86, 0.025, 0.9, 0.01, 0, 0.68, 0, 0, C.woodDark));
  p.push(boxPart('trim', 1.7, 0.1, 0.04, 0, 0.61, -0.41, 0, C.woodDark));
  p.push(boxPart('trim', 1.7, 0.1, 0.04, 0, 0.61, 0.41, 0, C.woodDark));
  p.push(boxPart('trim', 0.04, 0.1, 0.78, -0.86, 0.61, 0, 0, C.woodDark));
  p.push(boxPart('trim', 0.04, 0.1, 0.78, 0.86, 0.61, 0, 0, C.woodDark));
  p.push(boxPart('trim', 1.72, 0.05, 0.05, 0, 0.2, 0, 0, C.woodDark));
  legs(p, 1.78, 0.84, 0.67, 0.038, 0.052);
  return {
    parts: p,
    half: { x: 0.96, y: 0.38, z: 0.48 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function deskModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('trim', 1.46, 0.06, 0.74, 0.015, 0, 0.75, 0, 0, C.wood));
  p.push(rboxPart('trim', 0.46, 0.42, 0.66, 0.015, 0.48, 0.5, 0, 0, C.woodDark));
  p.push(rboxPart('trim', 0.42, 0.14, 0.03, 0.01, 0.48, 0.6, 0.33, 0, C.wood));
  p.push(
    cylPart(
      'metal',
      0.012,
      0.012,
      0.12,
      6,
      0.48,
      0.6,
      0.36,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  legs(p, 1.36, 0.66, 0.72, 0.03, 0.038, 'trim', 0.05);
  // An open exercise book and a pencil, so a row of desks reads as a class.
  p.push(
    rboxPart(
      'cardboard',
      0.38,
      0.008,
      0.24,
      0.004,
      -0.22,
      0.787,
      0.02,
      0,
      new THREE.Color(0x5a3b2a),
    ),
  );
  p.push(boxPart('paper', 0.17, 0.012, 0.22, -0.31, 0.797, 0.02, 0, C.paper));
  p.push(boxPart('paper', 0.17, 0.012, 0.22, -0.13, 0.797, 0.02, 0, C.paper));
  p.push(
    boxPart(
      'trim',
      0.17,
      0.012,
      0.016,
      0.22,
      0.792,
      0.12,
      0,
      new THREE.Color(0xc79a3a),
    ),
  );
  return {
    parts: p,
    half: { x: 0.73, y: 0.38, z: 0.37 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

/* --- storage --- */

function wardrobeModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('trim', 1.26, 1.96, 0.62, 0.015, 0, 1.06, 0, 0, C.woodDark));
  p.push(rboxPart('trim', 0.6, 1.84, 0.04, 0.012, -0.31, 1.08, 0.32, 0, C.wood));
  p.push(rboxPart('trim', 0.6, 1.84, 0.04, 0.012, 0.31, 1.08, 0.32, 0, C.wood));
  p.push(cylPart('metal', 0.014, 0.014, 0.16, 6, -0.05, 1.08, 0.36));
  p.push(cylPart('metal', 0.014, 0.014, 0.16, 6, 0.05, 1.08, 0.36));
  p.push(rboxPart('trim', 1.2, 0.09, 0.56, 0.01, 0, 0.09, 0, 0, C.woodDark));
  return {
    parts: p,
    half: { x: 0.63, y: 1.03, z: 0.31 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function bookshelfModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.94;
  const h = 1.86;
  const d = 0.34;
  p.push(rboxPart('trim', 0.035, h, d, 0.008, -w / 2 + 0.02, h / 2, 0, 0, C.wood));
  p.push(rboxPart('trim', 0.035, h, d, 0.008, w / 2 - 0.02, h / 2, 0, 0, C.wood));
  p.push(
    rboxPart('trim', w - 0.06, h, 0.02, 0.005, 0, h / 2, -d / 2 + 0.01, 0, C.woodDark),
  );
  const shelfYs = [0.05, 0.46, 0.87, 1.28, 1.66];
  for (const y of shelfYs) {
    p.push(rboxPart('trim', w - 0.06, 0.035, d - 0.02, 0.006, 0, y, 0, 0, C.wood));
  }
  // Books with spines, not coloured slabs: each book gets a paler label and
  // rule on its spine, a different depth on the shelf, and the odd gap where
  // a book has been taken out, so the shelf has visible joins between books.
  const palette = [
    0x6a352c, 0x324b5c, 0x4d5034, 0x5a3d5c, 0x7a5b2e, 0x37584a, 0x2e2925, 0x7d6a48,
  ];
  const labelPalette = [0xcbb98d, 0xb39a63, 0xbfb4a0, 0x9c8862];
  let seed = 17;
  for (const shelfY of shelfYs.slice(0, 4)) {
    let bx = -w / 2 + 0.07;
    let i = 0;
    while (bx < w / 2 - 0.12) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if ((seed & 7) === 0) {
        bx += 0.035;
        continue;
      }
      const bw = 0.026 + (seed % 15) * 0.003;
      const bh = 0.235 + ((seed >> 5) % 9) * 0.013;
      const col = new THREE.Color(palette[(seed >> 9) % palette.length]);
      const bd = d - 0.085 - ((seed >> 13) & 3) * 0.011;
      const bz = 0.008 + (((seed >> 17) & 3) - 1) * 0.006;
      const cx = bx + bw / 2;
      const base = shelfY + 0.018;
      p.push(boxPart('paper', bw, bh, bd, cx, base + bh / 2, bz, 0, col));
      // Spine label and a thin rule below it, a hair proud of the spine.
      const spineZ = bz + bd / 2 + 0.0025;
      const label = new THREE.Color(labelPalette[(seed >> 20) % labelPalette.length]);
      p.push(
        boxPart(
          'paper',
          bw * 0.72,
          0.03,
          0.005,
          cx,
          base + bh * 0.72,
          spineZ,
          0,
          label,
        ),
      );
      p.push(
        boxPart(
          'paper',
          bw * 0.86,
          0.008,
          0.004,
          cx,
          base + bh * 0.24,
          spineZ + 0.001,
          0,
          label,
        ),
      );
      bx += bw + 0.004 + ((seed >> 23) & 1) * 0.003;
      i++;
      if (i > 24) break;
    }
  }
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function dresserModel(): PropModel {
  const p: PropPart[] = [];
  const w = 1.28;
  const h = 0.84;
  const d = 0.52;
  // The carcass is built from separate panels: two sides, a bottom and a
  // top that overhangs them, so the drawer fronts sit in a frame with a
  // reveal around every one of them instead of being painted on a slab.
  p.push(rboxPart('trim', w + 0.04, 0.05, d + 0.04, 0.012, 0, h - 0.025, 0, 0, C.wood));
  p.push(boxPart('trim', 0.045, 0.67, d, -w / 2 + 0.0225, 0.455, 0, 0, C.wood));
  p.push(boxPart('trim', 0.045, 0.67, d, w / 2 - 0.0225, 0.455, 0, 0, C.wood));
  p.push(boxPart('trim', w - 0.09, 0.05, d - 0.02, 0, 0.145, -0.01, 0, C.wood));
  for (const y of [0.282, 0.481, 0.68]) {
    p.push(
      rboxPart(
        'trim',
        w - 0.11,
        0.175,
        0.03,
        0.008,
        0,
        y,
        d / 2 - 0.028,
        0,
        C.woodDark,
      ),
    );
    p.push(
      cylPart(
        'metal',
        0.018,
        0.022,
        0.032,
        8,
        0,
        y,
        d / 2 - 0.008,
        Math.PI / 2,
        0,
        0,
        C.metal,
      ),
    );
  }
  legs(p, w - 0.08, d - 0.06, 0.12, 0.026, 0.034, 'trim', 0.06);
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function nightstandModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.48;
  const h = 0.58;
  const d = 0.42;
  // Two sides, a shelf, a back and a top that overhangs them, with the
  // drawer set into the frame above an open cubby. It used to be one box
  // with a plate glued to the front of it.
  p.push(
    rboxPart('trim', w + 0.03, 0.035, d + 0.03, 0.01, 0, h - 0.0175, 0, 0, C.wood),
  );
  p.push(boxPart('trim', 0.035, 0.45, d, -w / 2 + 0.0175, 0.32, 0, 0, C.wood));
  p.push(boxPart('trim', 0.035, 0.45, d, w / 2 - 0.0175, 0.32, 0, 0, C.wood));
  p.push(boxPart('trim', w - 0.07, 0.035, d - 0.03, 0, 0.1125, -0.015, 0, C.wood));
  p.push(
    boxPart('trim', w - 0.07, 0.45, 0.025, 0, 0.32, -d / 2 + 0.0125, 0, C.woodDark),
  );
  p.push(
    rboxPart(
      'trim',
      w - 0.07,
      0.19,
      0.028,
      0.006,
      0,
      0.42,
      d / 2 - 0.02,
      0,
      C.woodDark,
    ),
  );
  p.push(
    cylPart(
      'metal',
      0.014,
      0.018,
      0.026,
      8,
      0,
      0.42,
      d / 2 + 0.002,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  legs(p, w - 0.06, d - 0.06, 0.095, 0.02, 0.026, 'trim', 0.035);
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function lockerModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.46;
  const h = 1.85;
  const d = 0.52;
  p.push(rboxPart('metalDark', w, h, d, 0.012, 0, h / 2, 0, 0, C.metal));
  p.push(
    rboxPart(
      'metalDark',
      w - 0.04,
      h - 0.06,
      0.03,
      0.008,
      0,
      h / 2,
      d / 2 + 0.005,
      0,
      C.metal,
    ),
  );
  for (let i = 0; i < 4; i++) {
    p.push(
      boxPart(
        'metalDark',
        w - 0.14,
        0.012,
        0.02,
        0,
        h - 0.12 - i * 0.05,
        d / 2 + 0.022,
      ),
    );
  }
  p.push(cylPart('metal', 0.012, 0.012, 0.1, 6, w / 2 - 0.06, 1.05, d / 2 + 0.03));
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function shelfModel(): PropModel {
  const p: PropPart[] = [];
  const w = 1.26;
  const h = 1.95;
  const d = 0.44;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.push(
        boxPart(
          'metal',
          0.03,
          h,
          0.03,
          sx * (w / 2 - 0.02),
          h / 2,
          sz * (d / 2 - 0.02),
          0,
          C.metal,
        ),
      );
    }
  }
  for (const y of [0.08, 0.55, 1.02, 1.49, 1.92]) {
    p.push(boxPart('metal', w, 0.025, d, 0, y, 0, 0, C.metal));
  }
  // Stored boxes on the shelves, so a rack reads as storage and not as an
  // empty frame.
  const boxes: Array<[number, number, number, number, number, number]> = [
    [-0.32, 0.08, 0.5, 0.26, 0.32, 0xa98358],
    [0.28, 0.55, 0.42, 0.22, 0.3, 0x9a7b56],
    [-0.35, 1.02, 0.3, 0.2, 0.26, 0xa98358],
    [0.3, 1.49, 0.36, 0.18, 0.28, 0x8f7250],
  ];
  for (const [bx, by, bw, bh, bd, shade] of boxes) {
    const cy = by + 0.0125 + bh / 2;
    p.push(
      rboxPart('cardboard', bw, bh, bd, 0.012, bx, cy, 0, 0, new THREE.Color(shade)),
    );
    p.push(
      boxPart('paper', bw * 0.38, bh * 0.22, 0.006, bx, cy, bd / 2 + 0.003, 0, C.paper),
    );
  }
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

/* --- beds --- */

function bedModel(): PropModel {
  const p: PropPart[] = [];
  // A bed is a frame, not a slab: two side rails and a foot rail with the
  // mattress nested inside them, a headboard with a padded panel, and a
  // duvet turned back at the top so the sheet shows as a separate band.
  const blanket = new THREE.Color(0x7c4a3f);
  const throwCloth = new THREE.Color(0x3f5a52);
  p.push(boxPart('trim', 0.07, 0.26, 2.06, -0.785, 0.31, 0, 0, C.wood));
  p.push(boxPart('trim', 0.07, 0.26, 2.06, 0.785, 0.31, 0, 0, C.wood));
  p.push(boxPart('trim', 1.64, 0.26, 0.07, 0, 0.31, 1.0, 0, C.wood));
  p.push(boxPart('trim', 1.72, 0.74, 0.08, 0, 0.59, -1.07, 0, C.woodDark));
  // Headboard posts with caps: a dressed bed reads from the door.
  for (const sx of [-1, 1]) {
    p.push(boxPart('trim', 0.08, 1.14, 0.1, sx * 0.8, 0.57, -1.08, 0, C.woodDark));
    p.push(rboxPart('trim', 0.13, 0.06, 0.14, 0.02, sx * 0.8, 1.16, -1.08, 0, C.wood));
  }
  p.push(rboxPart('fabric', 1.46, 0.46, 0.05, 0.02, 0, 0.62, -1.01, 0, C.fabric));
  p.push(rboxPart('fabric', 1.47, 0.24, 1.96, 0.06, 0, 0.53, 0, 0, C.paper));
  p.push(rboxPart('fabric', 1.54, 0.16, 1.3, 0.06, 0, 0.71, 0.32, 0, blanket));
  p.push(rboxPart('fabric', 1.54, 0.07, 0.26, 0.03, 0, 0.755, -0.32, 0, C.paper));
  // A folded throw across the foot, in a second colour.
  p.push(rboxPart('fabric', 1.5, 0.06, 0.32, 0.025, 0, 0.762, 0.9, 0, throwCloth));
  p.push(rboxPart('fabric', 0.6, 0.15, 0.34, 0.07, -0.34, 0.72, -0.76, 0, C.paper));
  p.push(rboxPart('fabric', 0.6, 0.15, 0.34, 0.07, 0.34, 0.72, -0.76, 0, C.paper));
  for (const sx of [-0.34, 0.34]) {
    p.push(boxPart('fabric', 0.02, 0.012, 0.3, sx, 0.798, -0.76, 0, C.fabricDark));
    p.push(boxPart('fabric', 0.5, 0.012, 0.018, sx, 0.798, -0.76, 0, C.fabricDark));
  }
  legs(p, 1.5, 1.94, 0.18, 0.035, 0.05);
  return {
    parts: p,
    half: { x: 0.87, y: 0.4, z: 1.08 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function cribModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.74;
  const d = 1.34;
  const h = 0.92;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.push(
        cylPart(
          'trim',
          0.026,
          0.03,
          h,
          8,
          sx * (w / 2 - 0.03),
          h / 2,
          sz * (d / 2 - 0.03),
        ),
      );
    }
  }
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    for (const sz of [-1, 1]) {
      p.push(
        cylPart(
          'trim',
          0.014,
          0.014,
          h - 0.22,
          6,
          -w / 2 + 0.06 + t * (w - 0.12),
          (h - 0.22) / 2 + 0.2,
          sz * (d / 2 - 0.03),
        ),
      );
    }
  }
  p.push(rboxPart('fabric', w - 0.08, 0.12, d - 0.1, 0.05, 0, 0.46, 0, 0, C.paper));
  p.push(rboxPart('trim', w - 0.08, 0.06, d - 0.1, 0.02, 0, 0.4, 0, 0, C.woodDark));
  return {
    parts: p,
    half: { x: w / 2, y: 0.46, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

/* --- appliances & plumbing --- */

function televisionModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('plastic', 1.12, 0.66, 0.055, 0.012, 0, 0.62, 0, 0, C.plastic));
  // The screen is a television in a dark house, not a light box. The
  // emissive material ignored the colour, so the panel glowed white however
  // dark the paint on it was; it is a dark screen now.
  p.push(
    rboxPart(
      'plastic',
      1.04,
      0.58,
      0.012,
      0.004,
      0,
      0.62,
      0.032,
      0,
      new THREE.Color(0x141c26),
    ),
  );
  p.push(rboxPart('metalDark', 0.28, 0.06, 0.16, 0.01, 0, 0.28, -0.02, 0, C.metal));
  p.push(cylPart('metalDark', 0.022, 0.022, 0.2, 6, 0, 0.38, -0.02));
  p.push(rboxPart('metalDark', 0.5, 0.03, 0.26, 0.01, 0, 0.015, -0.02, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.58, y: 0.35, z: 0.14 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function fridgeModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.72;
  const h = 1.84;
  const d = 0.7;
  // The cabinet sits on a recessed kick, and each door stands proud of a
  // dark gasket that shows as an outline around it. The handles are bar
  // handles held off the door, not ridges painted onto it.
  p.push(
    rboxPart('metal', w, h - 0.07, d, 0.022, 0, 0.07 + (h - 0.07) / 2, 0, 0, C.plastic),
  );
  p.push(
    rboxPart('metalDark', w - 0.07, 0.07, d - 0.09, 0.006, 0, 0.035, 0, 0, C.dark),
  );
  for (const door of [
    { y: 1.45, dh: 0.62 },
    { y: 0.72, dh: 0.6 },
  ]) {
    p.push(
      rboxPart(
        'metalDark',
        w - 0.02,
        door.dh + 0.02,
        0.008,
        0.004,
        0,
        door.y,
        d / 2 + 0.004,
        0,
        C.dark,
      ),
    );
    p.push(
      rboxPart(
        'metal',
        w - 0.04,
        door.dh,
        0.04,
        0.014,
        0,
        door.y,
        d / 2 + 0.005,
        0,
        C.plastic,
      ),
    );
    p.push(
      cylPart(
        'metal',
        0.015,
        0.015,
        door.dh * 0.55,
        8,
        w / 2 - 0.1,
        door.y,
        d / 2 + 0.05,
        0,
        0,
        0,
        C.metal,
      ),
    );
    p.push(
      cylPart(
        'metal',
        0.012,
        0.012,
        0.05,
        6,
        w / 2 - 0.1,
        door.y,
        d / 2 + 0.022,
        Math.PI / 2,
        0,
        0,
        C.metal,
      ),
    );
  }
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function stoveModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.62;
  const h = 0.9;
  const d = 0.62;
  // A white box with discs on top. Now the cabinet stands on a dark kick,
  // the oven door is a separate panel with a glass light and a bar handle
  // across it, and the knobs sit on a dark control fascia.
  p.push(
    rboxPart('metal', w, h - 0.07, d, 0.014, 0, 0.07 + (h - 0.07) / 2, 0, 0, C.plastic),
  );
  p.push(
    rboxPart('metalDark', w - 0.06, 0.07, d - 0.06, 0.005, 0, 0.035, 0, 0, C.dark),
  );
  p.push(
    rboxPart(
      'metalDark',
      w - 0.05,
      h * 0.55,
      0.035,
      0.01,
      0,
      h * 0.36,
      d / 2 + 0.008,
      0,
      C.metal,
    ),
  );
  p.push(
    rboxPart(
      'glass',
      w - 0.13,
      0.16,
      0.02,
      0.005,
      0,
      h * 0.36,
      d / 2 + 0.032,
      0,
      C.glass,
    ),
  );
  p.push(
    cylPart(
      'metal',
      0.016,
      0.016,
      w - 0.12,
      8,
      0,
      h * 0.36 + 0.2,
      d / 2 + 0.03,
      0,
      0,
      Math.PI / 2,
      C.metal,
    ),
  );
  p.push(
    rboxPart(
      'metalDark',
      w - 0.05,
      0.16,
      0.02,
      0.006,
      0,
      h * 0.8,
      d / 2 + 0.002,
      0,
      C.dark,
    ),
  );
  for (let i = 0; i < 4; i++) {
    const x = -w / 4 + (i % 2) * (w / 2);
    const z = -d / 4 + Math.floor(i / 2) * (d / 2);
    p.push(
      cylPart('metalDark', 0.07, 0.05, 0.022, 12, x, h + 0.011, z, 0, 0, 0, C.metal),
    );
  }
  for (let i = 0; i < 4; i++) {
    p.push(
      cylPart(
        'metalDark',
        0.022,
        0.022,
        0.025,
        8,
        -w / 4 + i * (w / 6),
        h * 0.8,
        d / 2 + 0.02,
        Math.PI / 2,
        0,
        0,
        C.metal,
      ),
    );
  }
  p.push(rboxPart('metalDark', w, 0.03, 0.05, 0.008, 0, h + 0.015, -d / 2 + 0.03));
  // A kettle on the back burner: the silhouette that says kitchen range.
  const enamel = new THREE.Color(0x4e6660);
  p.push(
    cylPart('metal', 0.075, 0.095, 0.15, 14, 0.12, h + 0.075, -0.14, 0, 0, 0, enamel),
  );
  p.push(
    cylPart('metal', 0.055, 0.075, 0.025, 14, 0.12, h + 0.16, -0.14, 0, 0, 0, enamel),
  );
  p.push(
    cylPart('metal', 0.015, 0.026, 0.12, 8, 0.03, h + 0.06, -0.14, 0, 0, 0.9, enamel),
  );
  p.push(spherePart('metal', 0.022, 0.12, h + 0.185, -0.14, 8, C.metal));
  p.push(
    part(
      'metalDark',
      new THREE.TorusGeometry(0.065, 0.012, 6, 12, Math.PI),
      0.12,
      h + 0.155,
      -0.14,
      0,
      0,
      0,
      C.metal,
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function sinkCabinetModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.88;
  const h = 0.92;
  const d = 0.64;
  // A cabinet, not a block: a recessed toe kick the worktop overhangs, two
  // doors with a reveal between them and knobs, a stone counter with a
  // splashback, and a real basin bowl instead of a painted rectangle.
  p.push(
    rboxPart('trim', w, h - 0.12, d, 0.012, 0, 0.12 + (h - 0.12) / 2, 0, 0, C.wood),
  );
  p.push(
    rboxPart('trim', w - 0.07, 0.12, d - 0.08, 0.006, 0, 0.06, -0.03, 0, C.woodDark),
  );
  p.push(
    rboxPart('stone', w + 0.02, 0.05, d + 0.02, 0.012, 0, h - 0.025, 0, 0, C.stone),
  );
  p.push(
    rboxPart(
      'stone',
      w + 0.02,
      0.14,
      0.03,
      0.008,
      0,
      h + 0.07,
      -d / 2 + 0.015,
      0,
      C.stone,
    ),
  );
  for (const sx of [-1, 1]) {
    p.push(
      rboxPart(
        'trim',
        0.39,
        0.66,
        0.03,
        0.008,
        sx * 0.205,
        0.47,
        d / 2 - 0.01,
        0,
        C.woodDark,
      ),
    );
    p.push(
      cylPart(
        'metal',
        0.013,
        0.017,
        0.026,
        8,
        sx * 0.205,
        0.47,
        d / 2 + 0.014,
        Math.PI / 2,
        0,
        0,
        C.metal,
      ),
    );
  }
  const bowl = lathePart(
    'ceramic',
    [
      [0, 0],
      [0.14, 0],
      [0.175, 0.03],
      [0.178, 0.055],
      [0.162, 0.06],
      [0.14, 0.028],
      [0, 0.016],
    ],
    18,
    0,
    h - 0.005,
    0.02,
    C.ceramic,
  );
  // The lathe is round; a kitchen basin is an oval, so it is stretched.
  bowl.geo.scale(1.7, 1, 1);
  p.push(bowl);
  p.push(cylPart('metal', 0.018, 0.018, 0.3, 8, 0, h + 0.14, -d / 2 + 0.1));
  p.push(
    cylPart(
      'metal',
      0.016,
      0.016,
      0.16,
      8,
      0,
      h + 0.27,
      -d / 2 + 0.18,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  p.push(
    cylPart(
      'metal',
      0.014,
      0.014,
      0.08,
      6,
      0,
      h + 0.22,
      -d / 2 + 0.25,
      0,
      0,
      0,
      C.metal,
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function toiletModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'ceramic',
      [
        [0, 0],
        [0.13, 0],
        [0.15, 0.06],
        [0.11, 0.22],
        [0.13, 0.36],
        [0.2, 0.4],
      ],
      14,
      0,
      0,
      0,
      C.ceramic,
    ),
  );
  p.push(
    lathePart(
      'ceramic',
      [
        [0, 0.4],
        [0.2, 0.4],
        [0.23, 0.46],
        [0.2, 0.5],
        [0.0, 0.48],
      ],
      14,
      0,
      0,
      0.02,
      C.ceramic,
    ),
  );
  p.push(cylPart('ceramic', 0.2, 0.17, 0.045, 16, 0, 0.52, 0.02, 0, 0, 0, C.paper));
  p.push(rboxPart('ceramic', 0.38, 0.44, 0.19, 0.02, 0, 0.66, -0.26, 0, C.ceramic));
  p.push(rboxPart('ceramic', 0.4, 0.03, 0.21, 0.01, 0, 0.89, -0.26, 0, C.ceramic));
  p.push(cylPart('metal', 0.018, 0.018, 0.06, 8, 0.12, 0.72, -0.18, 0, 0, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.24, y: 0.45, z: 0.36 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function bathtubModel(): PropModel {
  const p: PropPart[] = [];
  const w = 1.74;
  const d = 0.78;
  const h = 0.58;
  const lift = 0.14;
  const top = lift + h;
  const iron = new THREE.Color(0x38342f);
  // A freestanding roll-top tub on four claw feet, so its silhouette is not
  // another white cabinet.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.push(
        cylPart(
          'metalDark',
          0.045,
          0.075,
          0.15,
          8,
          sx * (w / 2 - 0.2),
          0.075,
          sz * (d / 2 - 0.18),
          0,
          0,
          0,
          iron,
        ),
      );
    }
  }
  p.push(rboxPart('ceramic', w, 0.08, d, 0.02, 0, lift + 0.04, 0, 0, C.ceramic));
  p.push(
    rboxPart('ceramic', 0.08, h, d, 0.03, -w / 2 + 0.04, lift + h / 2, 0, 0, C.ceramic),
  );
  p.push(
    rboxPart('ceramic', 0.08, h, d, 0.03, w / 2 - 0.04, lift + h / 2, 0, 0, C.ceramic),
  );
  p.push(
    rboxPart(
      'ceramic',
      w - 0.16,
      h,
      0.08,
      0.03,
      0,
      lift + h / 2,
      -d / 2 + 0.04,
      0,
      C.ceramic,
    ),
  );
  p.push(
    rboxPart(
      'ceramic',
      w - 0.16,
      h * 0.55,
      0.08,
      0.03,
      0,
      lift + h * 0.28,
      d / 2 - 0.04,
      0,
      C.ceramic,
    ),
  );
  // Rolled lip around the top edge.
  for (const sz of [-1, 1]) {
    p.push(
      rboxPart(
        'ceramic',
        w,
        0.045,
        0.09,
        0.02,
        0,
        top + 0.015,
        sz * (d / 2 - 0.04),
        0,
        C.ceramic,
      ),
    );
  }
  p.push(cylPart('metal', 0.018, 0.018, 0.22, 8, -w / 2 + 0.22, top + 0.08, 0));
  p.push(
    cylPart(
      'metal',
      0.015,
      0.015,
      0.12,
      8,
      -w / 2 + 0.22,
      top + 0.16,
      0.06,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: (top + 0.04) / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function showerModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.96;
  const d = 0.96;
  p.push(rboxPart('ceramic', w, 0.08, d, 0.02, 0, 0.04, 0, 0, C.ceramic));
  p.push(rboxPart('ceramic', 0.06, 1.9, d, 0.015, -w / 2 + 0.03, 1.0, 0, 0, C.ceramic));
  p.push(rboxPart('ceramic', 0.06, 1.9, d, 0.015, w / 2 - 0.03, 1.0, 0, 0, C.ceramic));
  p.push(
    rboxPart('glass', w - 0.12, 1.85, 0.02, 0.006, 0, 1.0, d / 2 - 0.05, 0, C.glass),
  );
  p.push(
    rboxPart(
      'metal',
      0.03,
      1.9,
      0.03,
      0.006,
      w / 2 - 0.06,
      1.0,
      d / 2 - 0.05,
      0,
      C.metal,
    ),
  );
  p.push(
    cylPart(
      'metal',
      0.014,
      0.014,
      0.28,
      8,
      0,
      1.98,
      -d / 2 + 0.14,
      0,
      0,
      Math.PI / 2,
      C.metal,
    ),
  );
  p.push(cylPart('metal', 0.06, 0.05, 0.03, 12, 0, 1.97, -0.06, 0, 0, 0, C.metal));
  return {
    parts: p,
    half: { x: w / 2, y: 1.0, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function basinModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'ceramic',
      [
        [0, 0],
        [0.14, 0],
        [0.12, 0.2],
        [0.1, 0.6],
        [0.12, 0.72],
      ],
      14,
      0,
      0,
      0,
      C.ceramic,
    ),
  );
  p.push(
    lathePart(
      'ceramic',
      [
        [0, 0.72],
        [0.12, 0.72],
        [0.28, 0.8],
        [0.3, 0.86],
        [0.26, 0.88],
        [0.1, 0.78],
        [0, 0.76],
      ],
      16,
      0,
      0,
      0,
      C.ceramic,
    ),
  );
  p.push(cylPart('metal', 0.016, 0.016, 0.16, 8, 0, 0.94, -0.16));
  p.push(
    cylPart('metal', 0.013, 0.013, 0.11, 8, 0, 1.0, -0.11, Math.PI / 2, 0, 0, C.metal),
  );
  return {
    parts: p,
    half: { x: 0.31, y: 0.45, z: 0.24 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function washerModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.62;
  const h = 0.88;
  const d = 0.62;
  p.push(rboxPart('plastic', w, h, d, 0.02, 0, h / 2, 0, 0, C.plastic));
  p.push(
    cylPart(
      'metalDark',
      0.19,
      0.19,
      0.06,
      18,
      0,
      h * 0.45,
      d / 2 - 0.01,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  p.push(
    cylPart(
      'glass',
      0.15,
      0.15,
      0.03,
      18,
      0,
      h * 0.45,
      d / 2 + 0.02,
      Math.PI / 2,
      0,
      0,
      C.glass,
    ),
  );
  p.push(
    rboxPart(
      'plastic',
      w - 0.08,
      0.09,
      0.03,
      0.008,
      0,
      h - 0.1,
      d / 2 + 0.005,
      0,
      C.plastic,
    ),
  );
  p.push(
    cylPart(
      'plastic',
      0.028,
      0.028,
      0.02,
      10,
      w / 2 - 0.14,
      h - 0.1,
      d / 2 + 0.025,
      Math.PI / 2,
      0,
      0,
      C.plastic,
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function boilerModel(): PropModel {
  const p: PropPart[] = [];
  p.push(cylPart('metalDark', 0.36, 0.36, 1.5, 18, 0, 0.85, 0, 0, 0, 0, C.metal));
  p.push(cylPart('metalDark', 0.3, 0.38, 0.16, 18, 0, 1.66, 0, 0, 0, 0, C.metal));
  p.push(cylPart('metal', 0.06, 0.06, 1.2, 10, 0.36, 1.0, 0, 0, 0, 0, C.metal));
  p.push(cylPart('metal', 0.04, 0.04, 0.7, 8, -0.2, 0.35, 0.3, 0.5, 0, 0, C.metal));
  p.push(rboxPart('metalDark', 0.3, 0.2, 0.06, 0.008, 0, 1.2, 0.36, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.38, y: 0.9, z: 0.38 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

/* --- soft goods and decor --- */

function rugModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('fabric', 2.4, 0.022, 1.7, 0.01, 0, 0.011, 0, 0, C.fabricDark));
  p.push(rboxPart('fabric', 2.1, 0.012, 1.45, 0.006, 0, 0.026, 0, 0, C.fabric));
  return {
    parts: p,
    half: { x: 1.2, y: 0.02, z: 0.85 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

/**
 * A leaf for the plant.
 *
 * Flattened and pointed, so it reads as a leaf and not as a ball of green.
 */
function leafPart(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  scale: number,
  color: THREE.Color,
): PropPart {
  const geo = new THREE.SphereGeometry(0.13, 6, 4);
  geo.scale(scale, scale * 0.12, scale * 0.45);
  geo.rotateX(pitch);
  geo.rotateY(yaw);
  return part('leaf', geo, x, y, z, 0, 0, 0, color);
}

function plantModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'stone',
      [
        [0, 0],
        [0.19, 0],
        [0.23, 0.06],
        [0.26, 0.36],
        [0.27, 0.4],
        [0.24, 0.4],
        [0.23, 0.06],
        [0.17, 0.03],
        [0, 0.03],
      ],
      12,
      0,
      0,
      0,
      C.stone,
    ),
  );
  p.push(cylPart('cardboard', 0.23, 0.23, 0.03, 10, 0, 0.4, 0, 0, 0, 0, C.soil));
  // Stems, fanning out of the soil.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    p.push(
      cylPart(
        'leaf',
        0.012,
        0.02,
        0.52,
        6,
        Math.cos(a) * 0.06,
        0.64,
        Math.sin(a) * 0.06,
        Math.sin(a) * 0.18,
        0,
        -Math.cos(a) * 0.18,
        C.leaf,
      ),
    );
  }

  // Leaves. A ball of green on a stick reads as a lollipop, so the leaves
  // are flattened and pointed and hang at different angles and heights.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.3;
    const tier = i % 4;
    const h = 0.6 + tier * 0.15;
    const r = 0.1 + (tier % 2) * 0.12;
    const scale = 0.85 + (i % 3) * 0.18;
    p.push(
      leafPart(
        Math.cos(a) * r,
        h,
        Math.sin(a) * r,
        a,
        -0.5 - tier * 0.18,
        scale,
        i % 2 === 0 ? C.leaf : new THREE.Color(0x557f43),
      ),
    );
  }
  return {
    parts: p,
    half: { x: 0.3, y: 0.6, z: 0.3 },
    collide: true,
    throwable: false,
    movable: true,
  };
}

function curtainModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    cylPart('metal', 0.018, 0.018, 1.9, 8, 0, 2.18, 0, 0, 0, Math.PI / 2, C.metal),
  );
  p.push(wavyPanel('fabric', 0.72, 2.05, 5, 0.055, -0.45, 1.1, 0.02, 0, C.fabricDark));
  p.push(wavyPanel('fabric', 0.72, 2.05, 5, 0.055, 0.45, 1.1, 0.02, 0, C.fabricDark));
  for (const sx of [-1, 1]) {
    p.push(spherePart('metal', 0.035, sx * 0.96, 2.18, 0, 8, C.metal));
  }
  return {
    parts: p,
    half: { x: 0.96, y: 1.1, z: 0.08 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

function pictureModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.58;
  const h = 0.44;
  // A dark oil portrait in a wooden frame, not an empty white card. The
  // ground is a warm umber, the sitter a pale oval with dark hair and coat:
  // under the paper slot and its map the ground stays a dark painting while
  // the face and collar catch the torchlight.
  const ground = new THREE.Color(0x4a4032);
  const coat = new THREE.Color(0x2a2521);
  const hair = new THREE.Color(0x221b16);
  const skin = new THREE.Color(0xc2ab8e);
  const collar = new THREE.Color(0xcfc4ad);
  const neck = new THREE.Color(0xa48c71);
  const feature = new THREE.Color(0x171310);
  const brow = new THREE.Color(0x3a2c22);
  const nose = new THREE.Color(0x9c8267);
  const mouth = new THREE.Color(0x5a342c);
  p.push(rboxPart('paper', w - 0.07, h - 0.07, 0.02, 0.004, 0, 0, 0.012, 0, ground));
  // Sitter: narrower shoulders, neck, collar, an oval face with a hair mass
  // behind it. All lie in front of the canvas (z 0.022) and behind the
  // frame's front face (z 0.0315), in the paper slot so no draw call is added.
  p.push(taperPart('paper', 0.3, 0.15, 0.006, 0.55, 0, -0.115, 0.023, 0, coat));
  p.push(boxPart('paper', 0.085, 0.028, 0.004, 0, -0.048, 0.027, 0, collar));
  p.push(boxPart('paper', 0.044, 0.042, 0.004, 0, -0.03, 0.0245, 0, neck));
  const hairGeo = new THREE.SphereGeometry(1, 8, 6);
  hairGeo.scale(0.066, 0.084, 0.005);
  p.push(part('paper', hairGeo, 0, 0.038, 0.021, 0, 0, 0, hair));
  const faceGeo = new THREE.SphereGeometry(1, 8, 6);
  faceGeo.scale(0.05, 0.062, 0.004);
  p.push(part('paper', faceGeo, 0, 0.02, 0.0225, 0, 0, 0, skin));
  for (const side of [-1, 1]) {
    p.push(
      boxPart('paper', 0.017, 0.007, 0.003, side * 0.019, 0.032, 0.029, 0, feature),
    );
    p.push(boxPart('paper', 0.024, 0.004, 0.003, side * 0.019, 0.047, 0.029, 0, brow));
  }
  p.push(boxPart('paper', 0.009, 0.03, 0.003, 0, 0.016, 0.029, 0, nose));
  p.push(boxPart('paper', 0.026, 0.005, 0.003, 0, -0.011, 0.029, 0, mouth));
  p.push(boxPart('trim', w, 0.05, 0.035, 0, h / 2 - 0.025, 0.014, 0, C.woodDark));
  p.push(boxPart('trim', w, 0.05, 0.035, 0, -h / 2 + 0.025, 0.014, 0, C.woodDark));
  p.push(
    boxPart('trim', 0.05, h - 0.1, 0.035, -w / 2 + 0.025, 0, 0.014, 0, C.woodDark),
  );
  p.push(boxPart('trim', 0.05, h - 0.1, 0.035, w / 2 - 0.025, 0, 0.014, 0, C.woodDark));
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: 0.03 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

function ceilingLampModel(): PropModel {
  const p: PropPart[] = [];
  // Origin sits on the bulb: the shade and cord rise above it.
  p.push(spherePart('emissiveWarm', 0.05, 0, 0, 0, 8, new THREE.Color(0xfff0c4)));
  p.push(
    lathePart(
      'metal',
      [
        [0.06, 0.06],
        [0.2, 0.2],
        [0.21, 0.21],
        [0.07, 0.07],
      ],
      14,
      0,
      0,
      0,
      C.plastic,
    ),
  );
  p.push(cylPart('metalDark', 0.008, 0.008, 0.3, 6, 0, 0.36, 0));
  p.push(rboxPart('metalDark', 0.08, 0.02, 0.08, 0.006, 0, 0.52, 0));
  return {
    parts: p,
    half: { x: 0.21, y: 0.1, z: 0.21 },
    collide: false,
    throwable: false,
    movable: false,
    light: { color: 0xffd9a0, intensity: 2.6, distance: 7.5 },
  };
}

function candlesModel(): PropModel {
  const p: PropPart[] = [];
  p.push(cylPart('metalDark', 0.09, 0.11, 0.02, 14, 0, 0.01, 0, 0, 0, 0, C.metal));
  const xs = [-0.05, 0, 0.05];
  for (let i = 0; i < 3; i++) {
    const h = 0.16 + i * 0.05;
    p.push(
      cylPart('ceramic', 0.018, 0.021, h, 8, xs[i], h / 2 + 0.02, 0, 0, 0, 0, C.paper),
    );
    p.push(
      cylPart(
        'emissiveWarm',
        0.006,
        0.011,
        0.045,
        6,
        xs[i],
        h + 0.04,
        0,
        0,
        0,
        0,
        new THREE.Color(0xffc27a),
      ),
    );
  }
  return {
    parts: p,
    half: { x: 0.11, y: 0.19, z: 0.11 },
    collide: true,
    throwable: true,
    movable: true,
    light: { color: 0xffb469, intensity: 0.7, distance: 3.2 },
  };
}

/**
 * The small things a ghost can pick up and throw.
 *
 * The Poltergeist hunts by throwing things at the investigators, so every
 * building has to hold things worth throwing: a book off a shelf, a cup off
 * a table, a can off a workbench, a shoe by the door. They are the only
 * props that carry no collider, because a thrown plate must not trip the
 * people it is thrown at.
 */
function bookModel(): PropModel {
  const p: PropPart[] = [];
  // A book that has been read: a block of pages with a cover a little
  // larger than the pages it holds.
  p.push(rboxPart('paper', 0.15, 0.034, 0.215, 0.004, 0, 0.017, 0, 0, C.paper));
  p.push(
    rboxPart(
      'cardboard',
      0.158,
      0.006,
      0.224,
      0.003,
      0,
      0.037,
      0,
      0,
      new THREE.Color(0x6b3f2a),
    ),
  );
  p.push(
    rboxPart(
      'cardboard',
      0.158,
      0.006,
      0.224,
      0.003,
      0,
      0.003,
      0,
      0,
      new THREE.Color(0x6b3f2a),
    ),
  );
  return {
    parts: p,
    half: { x: 0.08, y: 0.021, z: 0.113 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function cupModel(): PropModel {
  const p: PropPart[] = [];
  p.push(cylPart('ceramic', 0.038, 0.03, 0.085, 10, 0, 0.0425, 0, 0, 0, 0, C.ceramic));
  // The handle.
  p.push(
    part(
      'ceramic',
      new THREE.TorusGeometry(0.026, 0.007, 4, 8),
      0.04,
      0.05,
      0,
      0,
      Math.PI / 2,
      0,
      C.ceramic,
    ),
  );
  return {
    parts: p,
    half: { x: 0.075, y: 0.043, z: 0.04 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function shoeModel(): PropModel {
  const p: PropPart[] = [];
  // A sole with a toe and a heel on it.
  p.push(rboxPart('leather', 0.26, 0.028, 0.1, 0.012, 0, 0.014, 0, 0, C.leather));
  p.push(rboxPart('leather', 0.13, 0.055, 0.095, 0.02, -0.055, 0.055, 0, 0, C.leather));
  return {
    parts: p,
    half: { x: 0.13, y: 0.04, z: 0.05 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function panModel(): PropModel {
  const p: PropPart[] = [];
  p.push(cylPart('metalDark', 0.11, 0.09, 0.05, 16, 0, 0.025, 0, 0, 0, 0, C.metal));
  p.push(boxPart('metalDark', 0.16, 0.022, 0.032, 0.15, 0.028, 0, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.23, y: 0.03, z: 0.11 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function urnModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'stone',
      [
        [0, 0],
        [0.13, 0],
        [0.16, 0.04],
        [0.14, 0.1],
        [0.22, 0.28],
        [0.24, 0.44],
        [0.19, 0.6],
        [0.16, 0.66],
        [0.19, 0.68],
        [0.17, 0.72],
        [0.12, 0.72],
        [0.12, 0.66],
        [0, 0.66],
      ],
      12,
      0,
      0,
      0,
      C.stone,
    ),
  );
  p.push(
    cylPart(
      'stone',
      0.13,
      0.13,
      0.02,
      10,
      0,
      0.64,
      0,
      0,
      0,
      0,
      new THREE.Color(0x2a231c),
    ),
  );
  return {
    parts: p,
    half: { x: 0.24, y: 0.36, z: 0.24 },
    collide: true,
    throwable: false,
    movable: true,
  };
}

function boneModel(): PropModel {
  const p: PropPart[] = [];
  // A long bone is thicker at the ends than in the middle, so the shaft is
  // two shallow cones meeting in the middle rather than a pipe.
  p.push(
    cylPart(
      'ceramic',
      0.014,
      0.0105,
      0.095,
      10,
      -0.047,
      0.016,
      0,
      0,
      0,
      Math.PI / 2,
      C.paper,
    ),
  );
  p.push(
    cylPart(
      'ceramic',
      0.0105,
      0.014,
      0.095,
      10,
      0.047,
      0.016,
      0,
      0,
      0,
      Math.PI / 2,
      C.paper,
    ),
  );
  // One end is a knuckle: a wide condyle with a smaller bump beside it. The
  // other is two flatter condyles with a notch between them. Two balls on a
  // stick is a dumbbell, and the objective bone is a bone.
  p.push(spherePart('ceramic', 0.026, -0.108, 0.026, 0, 12, C.paper));
  p.push(spherePart('ceramic', 0.015, -0.086, 0.026, 0.03, 10, C.paper));
  p.push(spherePart('ceramic', 0.021, 0.104, 0.026, 0.017, 10, C.paper));
  p.push(spherePart('ceramic', 0.021, 0.104, 0.026, -0.017, 10, C.paper));
  return {
    parts: p,
    half: { x: 0.135, y: 0.028, z: 0.036 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function ballModel(): PropModel {
  const p: PropPart[] = [];
  p.push(spherePart('plastic', 0.115, 0, 0.115, 0, 14, new THREE.Color(0xd9d5cc)));
  p.push(
    part(
      'metalDark',
      new THREE.TorusGeometry(0.113, 0.016, 6, 20),
      0,
      0.115,
      0,
      Math.PI / 2,
      0,
      0,
      C.metal,
    ),
  );
  return {
    parts: p,
    half: { x: 0.12, y: 0.12, z: 0.12 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function bottleModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'glass',
      [
        [0, 0],
        [0.036, 0],
        [0.04, 0.02],
        [0.04, 0.16],
        [0.036, 0.19],
        [0.015, 0.23],
        [0.014, 0.29],
        [0, 0.29],
      ],
      10,
      0,
      0,
      0,
      new THREE.Color(0x6f8a4a),
    ),
  );
  p.push(cylPart('metalDark', 0.016, 0.016, 0.02, 8, 0, 0.29, 0, 0, 0, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.04, y: 0.15, z: 0.04 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function canModel(): PropModel {
  const p: PropPart[] = [];
  p.push(cylPart('metal', 0.038, 0.038, 0.12, 14, 0, 0.06, 0, 0, 0, 0, C.metal));
  p.push(cylPart('metal', 0.036, 0.036, 0.012, 14, 0, 0.126, 0, 0, 0, 0, C.metal));
  p.push(cylPart('metalDark', 0.03, 0.03, 0.004, 12, 0, 0.132, 0, 0, 0, 0, C.metal));
  return {
    parts: p,
    half: { x: 0.038, y: 0.065, z: 0.038 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function plateModel(): PropModel {
  const p: PropPart[] = [];
  p.push(
    lathePart(
      'ceramic',
      [
        [0, 0],
        [0.1, 0.004],
        [0.13, 0.022],
        [0.135, 0.028],
        [0.115, 0.02],
        [0.09, 0.006],
        [0, 0.006],
      ],
      12,
      0,
      0,
      0,
      C.ceramic,
    ),
  );
  return {
    parts: p,
    half: { x: 0.135, y: 0.015, z: 0.135 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function crateModel(): PropModel {
  const p: PropPart[] = [];
  const s = 0.62;
  const t = 0.035;
  for (const sy of [0.12, 0.34, 0.56]) {
    p.push(boxPart('cardboard', s, 0.16, t, 0, sy, -s / 2 + t / 2, 0, C.cardboard));
    p.push(boxPart('cardboard', s, 0.16, t, 0, sy, s / 2 - t / 2, 0, C.cardboard));
    p.push(
      boxPart('cardboard', t, 0.16, s - 2 * t, -s / 2 + t / 2, sy, 0, 0, C.cardboard),
    );
    p.push(
      boxPart('cardboard', t, 0.16, s - 2 * t, s / 2 - t / 2, sy, 0, 0, C.cardboard),
    );
  }
  p.push(boxPart('cardboard', s, 0.03, s, 0, 0.015, 0, 0, new THREE.Color(0x8f6f47)));
  return {
    parts: p,
    half: { x: s / 2, y: 0.31, z: s / 2 },
    collide: true,
    throwable: true,
    movable: true,
  };
}

function workbenchModel(): PropModel {
  const p: PropPart[] = [];
  const w = 1.72;
  const d = 0.74;
  p.push(rboxPart('trim', w, 0.08, d, 0.012, 0, 0.88, 0, 0, C.woodDark));
  p.push(boxPart('trim', w - 0.1, 0.04, d - 0.1, 0, 0.32, 0, 0, C.wood));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.push(
        boxPart(
          'trim',
          0.09,
          0.84,
          0.09,
          sx * (w / 2 - 0.08),
          0.42,
          sz * (d / 2 - 0.08),
          0,
          C.woodDark,
        ),
      );
    }
  }
  p.push(
    rboxPart('metalDark', 0.22, 0.18, 0.3, 0.02, -w / 2 + 0.24, 1.01, 0, 0, C.metal),
  );
  p.push(
    cylPart(
      'metal',
      0.018,
      0.018,
      0.3,
      6,
      -w / 2 + 0.24,
      1.01,
      0,
      0,
      0,
      Math.PI / 2,
      C.metal,
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: 0.46, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function benchModel(): PropModel {
  const p: PropPart[] = [];
  p.push(rboxPart('trim', 1.28, 0.06, 0.42, 0.015, 0, 0.44, 0, 0, C.wood));
  for (const sx of [-1, 1]) {
    p.push(boxPart('trim', 0.06, 0.42, 0.36, sx * 0.54, 0.21, 0, 0, C.woodDark));
  }
  return {
    parts: p,
    half: { x: 0.64, y: 0.24, z: 0.21 },
    collide: true,
    throwable: false,
    movable: true,
  };
}

/* --- signature room props --- */

function sideTableModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.58;
  const d = 0.44;
  const h = 0.58;
  p.push(rboxPart('trim', w, 0.045, d, 0.015, 0, h - 0.0225, 0, 0, C.wood));
  p.push(
    rboxPart('trim', w - 0.04, 0.03, d - 0.04, 0.01, 0, h - 0.06, 0, 0, C.woodDark),
  );
  p.push(rboxPart('trim', w - 0.1, 0.025, d - 0.1, 0.008, 0, 0.2, 0, 0, C.wood));
  legs(p, w - 0.08, d - 0.08, h - 0.05, 0.024, 0.032, 'trim', 0.04);
  // A stack of books left on the lamp table.
  p.push(
    boxPart(
      'cardboard',
      0.24,
      0.03,
      0.17,
      -0.06,
      h + 0.015,
      0.01,
      0.18,
      new THREE.Color(0x6b3f2a),
    ),
  );
  p.push(boxPart('paper', 0.22, 0.02, 0.15, -0.06, h + 0.04, 0.01, 0.18, C.paper));
  p.push(
    boxPart(
      'cardboard',
      0.2,
      0.028,
      0.14,
      -0.05,
      h + 0.064,
      -0.01,
      -0.12,
      new THREE.Color(0x3f4e5a),
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: 0.33, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function counterModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.78;
  const h = 0.92;
  const d = 0.62;
  p.push(
    rboxPart('trim', w, h - 0.12, d, 0.012, 0, 0.12 + (h - 0.12) / 2, 0, 0, C.wood),
  );
  p.push(
    rboxPart('trim', w - 0.06, 0.12, d - 0.08, 0.006, 0, 0.06, -0.03, 0, C.woodDark),
  );
  p.push(
    rboxPart('stone', w + 0.02, 0.05, d + 0.02, 0.012, 0, h - 0.025, 0, 0, C.stone),
  );
  for (const sx of [-1, 1]) {
    p.push(
      rboxPart(
        'trim',
        0.36,
        0.62,
        0.03,
        0.008,
        sx * 0.19,
        0.47,
        d / 2 - 0.01,
        0,
        C.woodDark,
      ),
    );
    p.push(
      cylPart(
        'metal',
        0.013,
        0.017,
        0.026,
        8,
        sx * 0.19,
        0.47,
        d / 2 + 0.014,
        Math.PI / 2,
        0,
        0,
        C.metal,
      ),
    );
  }
  // The worktop is in use: a chopping board and a lidded pot.
  p.push(rboxPart('trim', 0.32, 0.025, 0.22, 0.01, -0.1, h + 0.0125, 0, 0, C.woodDark));
  p.push(
    cylPart(
      'metal',
      0.1,
      0.11,
      0.12,
      14,
      0.15,
      h + 0.06,
      0,
      0,
      0,
      0,
      new THREE.Color(0x4a5158),
    ),
  );
  p.push(
    cylPart('metalDark', 0.105, 0.105, 0.02, 14, 0.15, h + 0.13, 0, 0, 0, 0, C.metal),
  );
  return {
    parts: p,
    half: { x: w / 2, y: (h + 0.14) / 2, z: d / 2 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function mirrorModel(): PropModel {
  const p: PropPart[] = [];
  const w = 0.74;
  const h = 1.0;
  p.push(rboxPart('trim', w, h, 0.035, 0.012, 0, 0, 0, 0, C.woodDark));
  p.push(rboxPart('trim', w, 0.07, 0.05, 0.012, 0, h / 2 - 0.035, 0.005, 0, C.wood));
  p.push(rboxPart('trim', w, 0.07, 0.05, 0.012, 0, -h / 2 + 0.035, 0.005, 0, C.wood));
  p.push(
    rboxPart('trim', 0.07, h - 0.14, 0.05, 0.012, -w / 2 + 0.035, 0, 0.005, 0, C.wood),
  );
  p.push(
    rboxPart('trim', 0.07, h - 0.14, 0.05, 0.012, w / 2 - 0.035, 0, 0.005, 0, C.wood),
  );
  p.push(
    rboxPart(
      'glass',
      w - 0.16,
      h - 0.16,
      0.014,
      0.006,
      0,
      0,
      0.022,
      0,
      new THREE.Color(0xb9cdd4),
    ),
  );
  p.push(
    part(
      'glass',
      boxGeometry(0.035, 0.66, 0.006),
      -0.11,
      0.02,
      0.031,
      0,
      0,
      -0.55,
      new THREE.Color(0xdbe8ea),
    ),
  );
  p.push(
    part(
      'glass',
      boxGeometry(0.02, 0.5, 0.006),
      0.03,
      0.02,
      0.031,
      0,
      0,
      -0.55,
      new THREE.Color(0xdbe8ea),
    ),
  );
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: 0.04 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

function blackboardModel(): PropModel {
  const p: PropPart[] = [];
  const w = 2.06;
  const h = 1.08;
  const slate = new THREE.Color(0x232a28);
  const chalk = new THREE.Color(0xc8c8bc);
  p.push(rboxPart('trim', w, h, 0.04, 0.012, 0, 0, 0, 0, C.woodDark));
  p.push(rboxPart('paper', w - 0.18, h - 0.18, 0.02, 0.006, 0, 0, 0.022, 0, slate));
  p.push(rboxPart('trim', w, 0.07, 0.06, 0.015, 0, h / 2 - 0.035, 0.01, 0, C.wood));
  p.push(rboxPart('trim', w, 0.07, 0.06, 0.015, 0, -h / 2 + 0.035, 0.01, 0, C.wood));
  p.push(
    rboxPart('trim', 0.07, h - 0.14, 0.06, 0.015, -w / 2 + 0.035, 0, 0.01, 0, C.wood),
  );
  p.push(
    rboxPart('trim', 0.07, h - 0.14, 0.06, 0.015, w / 2 - 0.035, 0, 0.01, 0, C.wood),
  );
  // Chalk tray, two sticks of chalk and the eraser.
  p.push(
    rboxPart('trim', w - 0.2, 0.035, 0.08, 0.01, 0, -h / 2 - 0.005, 0.04, 0, C.wood),
  );
  p.push(
    boxPart(
      'paper',
      0.08,
      0.018,
      0.018,
      -0.4,
      -h / 2 + 0.022,
      0.045,
      0,
      new THREE.Color(0xe2e0d6),
    ),
  );
  p.push(
    boxPart(
      'paper',
      0.06,
      0.018,
      0.018,
      -0.28,
      -h / 2 + 0.022,
      0.05,
      0,
      new THREE.Color(0xe2e0d6),
    ),
  );
  p.push(
    rboxPart(
      'cardboard',
      0.14,
      0.04,
      0.055,
      0.012,
      0.45,
      -h / 2 + 0.022,
      0.045,
      0,
      new THREE.Color(0x6a5a4c),
    ),
  );
  // Chalked working lines on the board.
  p.push(boxPart('paper', 0.62, 0.012, 0.004, -0.42, 0.25, 0.034, 0, chalk));
  p.push(boxPart('paper', 0.46, 0.012, 0.004, -0.5, 0.16, 0.034, 0, chalk));
  p.push(boxPart('paper', 0.52, 0.012, 0.004, -0.47, 0.07, 0.034, 0, chalk));
  p.push(boxPart('paper', 0.38, 0.012, 0.004, 0.42, 0.25, 0.034, 0, chalk));
  p.push(boxPart('paper', 0.28, 0.012, 0.004, 0.47, 0.13, 0.034, 0, chalk));
  return {
    parts: p,
    half: { x: w / 2, y: h / 2, z: 0.06 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

function runnerModel(): PropModel {
  const p: PropPart[] = [];
  const length = 4.4;
  const width = 1.1;
  const border = new THREE.Color(0x4a2624);
  const field = new THREE.Color(0x6f5340);
  const gold = new THREE.Color(0xb59a6c);
  const ink = new THREE.Color(0x3d3a34);
  p.push(rboxPart('fabric', length, 0.024, width, 0.015, 0, 0.012, 0, 0, border));
  p.push(
    rboxPart('fabric', length - 0.36, 0.012, width - 0.34, 0.01, 0, 0.026, 0, 0, field),
  );
  for (const sx of [-1, 1]) {
    p.push(
      rboxPart('fabric', 0.18, 0.014, width - 0.34, 0.004, sx * 1.85, 0.029, 0, 0, ink),
    );
  }
  for (let i = -2; i <= 2; i++) {
    p.push(
      rboxPart('fabric', 0.24, 0.014, 0.24, 0.02, i * 0.72, 0.03, 0, Math.PI / 4, gold),
    );
  }
  return {
    parts: p,
    half: { x: length / 2, y: 0.04, z: width / 2 },
    collide: false,
    throwable: false,
    movable: false,
  };
}

function barrelModel(): PropModel {
  const p: PropPart[] = [];
  const wood = new THREE.Color(0x765234);
  const woodDark = new THREE.Color(0x5a3d27);
  p.push(
    lathePart(
      'trim',
      [
        [0, 0],
        [0.25, 0],
        [0.29, 0.1],
        [0.32, 0.34],
        [0.29, 0.58],
        [0.24, 0.66],
        [0, 0.66],
      ],
      16,
      0,
      0,
      0,
      wood,
    ),
  );
  // Iron hoops around the staves.
  p.push(cylPart('metalDark', 0.292, 0.3, 0.04, 16, 0, 0.07, 0, 0, 0, 0, C.dark));
  p.push(cylPart('metalDark', 0.326, 0.328, 0.045, 16, 0, 0.34, 0, 0, 0, 0, C.dark));
  p.push(cylPart('metalDark', 0.298, 0.306, 0.04, 16, 0, 0.59, 0, 0, 0, 0, C.dark));
  p.push(cylPart('trim', 0.22, 0.22, 0.02, 16, 0, 0.668, 0, 0, 0, 0, woodDark));
  p.push(cylPart('metalDark', 0.026, 0.026, 0.03, 8, 0.08, 0.685, 0, 0, 0, 0, C.dark));
  return {
    parts: p,
    half: { x: 0.33, y: 0.34, z: 0.33 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

function coatStandModel(): PropModel {
  const p: PropPart[] = [];
  const coat = new THREE.Color(0x3b4654);
  const coatDark = new THREE.Color(0x2b333d);
  const scarf = new THREE.Color(0x8a3f34);
  const hat = new THREE.Color(0x2e2a26);
  p.push(cylPart('trim', 0.022, 0.028, 1.72, 8, 0, 0.86, 0, 0, 0, 0, C.woodDark));
  // Tripod feet splayed to the floor.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    p.push(
      cylPart(
        'trim',
        0.018,
        0.036,
        0.36,
        6,
        dx * 0.12,
        0.16,
        dz * 0.12,
        -dz * 0.42,
        0,
        dx * 0.42,
        C.woodDark,
      ),
    );
  }
  // Pegs around the crown.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.2;
    p.push(
      boxPart(
        'metal',
        0.16,
        0.022,
        0.022,
        Math.cos(a) * 0.1,
        1.57 + (i % 2) * 0.07,
        Math.sin(a) * 0.1,
        -a,
        C.metal,
      ),
    );
  }
  // A coat left hanging, a scarf and a hat on the pole.
  p.push(wavyPanel('fabric', 0.46, 1.0, 4, 0.045, 0.15, 1.08, 0.06, 0.35, coat));
  p.push(rboxPart('fabric', 0.48, 0.16, 0.22, 0.06, 0.06, 1.56, 0.03, 0.35, coatDark));
  p.push(rboxPart('fabric', 0.06, 0.82, 0.025, 0.01, 0.16, 1.04, 0.17, 0.35, scarf));
  p.push(cylPart('fabric', 0.19, 0.19, 0.025, 14, 0.02, 1.7, 0, 0.12, 0, 0, hat));
  p.push(
    cylPart('fabric', 0.105, 0.115, 0.13, 12, 0.02, 1.775, 0.008, 0.12, 0, 0, hat),
  );
  return {
    parts: p,
    half: { x: 0.4, y: 0.95, z: 0.4 },
    collide: true,
    throwable: false,
    movable: false,
  };
}

/* ------------------------------------------------------------- model registry */

type ModelFactory = () => PropModel;

const MODELS: Record<string, ModelFactory> = {
  sofa: sofaModel,
  armchair: armchairModel,
  chair: chairModel,
  coffee_table: coffeeTableModel,
  dining_table: diningTableModel,
  desk: deskModel,
  wardrobe: wardrobeModel,
  bookshelf: bookshelfModel,
  dresser: dresserModel,
  nightstand: nightstandModel,
  locker: lockerModel,
  shelf: shelfModel,
  bed: bedModel,
  crib: cribModel,
  television: televisionModel,
  fridge: fridgeModel,
  stove: stoveModel,
  sink: sinkCabinetModel,
  toilet: toiletModel,
  bathtub: bathtubModel,
  shower: showerModel,
  sink_basin: basinModel,
  washer: washerModel,
  boiler: boilerModel,
  rug: rugModel,
  plant: plantModel,
  curtain: curtainModel,
  picture: pictureModel,
  ceiling_lamp: ceilingLampModel,
  candles: candlesModel,
  urn: urnModel,
  bone: boneModel,
  ball: ballModel,
  book: bookModel,
  cup: cupModel,
  shoe: shoeModel,
  pan: panModel,
  bottle: bottleModel,
  can: canModel,
  plate: plateModel,
  crate: crateModel,
  workbench: workbenchModel,
  bench: benchModel,
  side_table: sideTableModel,
  counter: counterModel,
  mirror: mirrorModel,
  blackboard: blackboardModel,
  runner: runnerModel,
  barrel: barrelModel,
  coat_stand: coatStandModel,
};

const modelCache = new Map<string, PropModel>();

/** All prop kinds this module can actually build. */
export const PROP_KINDS: readonly string[] = Object.keys(MODELS).sort();

/** Returns the model for a prop kind, or undefined when the kind is unknown. */
export function buildProp(kind: string): PropModel | undefined {
  const cached = modelCache.get(kind);
  if (cached) return cached;
  const factory = MODELS[kind];
  if (!factory) return undefined;
  const model = factory();
  modelCache.set(kind, model);
  return model;
}

/** True when the kind maps to a buildable archetype. */
export function isPropKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(MODELS, kind);
}

/* --------------------------------------------------------- room layout recipes */

export interface PropBlueprint {
  kind: string;
  /** Offset from the room centre on X, metres. */
  x: number;
  /** Offset from the room centre on Z, metres. */
  z: number;
  rotY: number;
  scale?: number;
  /** Height above the room floor, metres. */
  y?: number;
  /**
   * Clutter.
   *
   * The furniture a room is *for* is always there: a kitchen always has its
   * sink and its table, a bathroom always has its bath. The clutter around it
   * — the cans, the bottles, the plates — is what a sparse map loses, so the
   * room still reads as the room it is even when it is nearly empty.
   */
  clutter?: boolean;
}

export interface RoomLayoutCtx {
  /** Room width along X. */
  w: number;
  /** Room depth along Z. */
  d: number;
  rng: Rng;
  /** 0..1 prop density multiplier. */
  density: number;
  /** The kind of place the room belongs to. */
  style: BuildingStyle;
  /** The map the room belongs to. */
  mapId: string;
  /**
   * The doors of the room, as offsets from its centre.
   *
   * The small things that lie about belong where people walk: a shoe by the
   * door is by the door, not in the middle of the floor.
   */
  doors: Array<{ x: number; z: number }>;
}

export interface RoomArchetype {
  name: string;
  surface: SurfaceKind;
  /**
   * What the room is for, in a sentence.
   *
   * The game can read it: the floor plan names the room, and the reason the
   * room holds what it holds is written down here rather than being a list of
   * coordinates nobody can check.
   */
  purpose: string;
  layout: (ctx: RoomLayoutCtx) => PropBlueprint[];
}

/* --------------------------------------------------------------- furnishing */

/** Which wall of the room a run of furniture stands against. */
export type WallSide = 'north' | 'south' | 'west' | 'east';

/** One thing standing against a wall. */
export interface WallItem {
  kind: string;
  scale?: number;
  /** Height above the room floor, metres. */
  y?: number;
  /** Turn away from the wall, radians. */
  turn?: number;
  clutter?: boolean;
}

/** A run of furniture against one wall. */
export interface WallRun {
  side: WallSide;
  items: WallItem[];
}

/**
 * A small thing that lies about, or lies on, the furniture of the room.
 *
 * These are the things a ghost picks up and throws, so they belong where
 * people leave them: the book on the shelf, the cup on the table, the can
 * on the workbench, the shoe by the door.
 */
export interface ClutterItem {
  kind: string;
  /** The furniture it lies on: the first of that kind in the room. */
  on?: string;
  /** Offset from the host, in metres. */
  dx?: number;
  dz?: number;
  /** Height above the room floor. The top of the host when it lies on one. */
  y?: number;
  /** How many of them. */
  count?: number;
  /** Lying by a door of the room, where people take their shoes off. */
  byDoor?: boolean;
  rotY?: number;
}

/** A thing standing in the middle of the room. */
export interface CentreItem {
  kind: string;
  x?: number;
  z?: number;
  rotY?: number;
  scale?: number;
  y?: number;
  clutter?: boolean;
}

/**
 * A grid of the same thing: desks in a classroom, beds in a ward.
 *
 * The grid is what makes a room read as an institution rather than as a
 * house: the desks are in rows and every row faces the same way.
 */
export interface GridSpec {
  kind: string;
  cols: number;
  rows: number;
  scale?: number;
  /** What goes with each cell of the grid. */
  with?: {
    kind: string;
    dx?: number;
    dz?: number;
    rotY?: number;
    scale?: number;
    clutter?: boolean;
  };
  /** Where the grid sits: -1 is one side of the room, +1 the other. */
  at?: { x?: number; z?: number };
}

/**
 * What a room is for, and what stands in it.
 *
 * A furnishing is the recipe of a room: the work surfaces along one wall,
 * the bed against another, the grid in the middle. The generator reads the
 * recipe and puts the furniture where the recipe says it goes, so the
 * furniture sits against the walls instead of floating in the middle.
 */
export interface Furnishing {
  /** The name the floor plan uses. */
  name: string;
  /** What the room is for, in a sentence. */
  purpose: string;
  /** The floor of the room. */
  surface: SurfaceKind;
  /** Runs of furniture against the walls. */
  walls?: WallRun[];
  /** Furniture standing in the middle of the room. */
  centre?: CentreItem[];
  /** A grid of the same thing. */
  grid?: GridSpec;
  /** The small things that lie about in the room. */
  clutter?: ClutterItem[];
  /** Where the fitting of the room hangs. */
  lamp?: { x?: number; z?: number };
}

/** A furnishing that depends on the kind of place the room belongs to. */
export type PlaceFurnishing = Furnishing | ((style: BuildingStyle) => Furnishing);

/**
 * How each wall of the room lies and which way a thing against it faces.
 *
 * North is the far side of the room (-Z) and a thing against it faces back
 * into the room, so the models are turned the same way the room is.
 */
const WALL_GEOMETRY: Record<WallSide, { along: 'x' | 'z'; rotY: number }> = {
  north: { along: 'x', rotY: 0 },
  south: { along: 'x', rotY: Math.PI },
  west: { along: 'z', rotY: Math.PI / 2 },
  east: { along: 'z', rotY: -Math.PI / 2 },
};

/** The half extents of a model, or a guess when the kind is unknown. */
function halfOf(kind: string): Vec3 {
  const model = buildProp(kind);
  return model ? model.half : { x: 0.3, y: 0.3, z: 0.3 };
}

/**
 * Places the furniture of a room.
 *
 * Wall furniture is pushed against the wall it belongs to and spaced along
 * it; a run that is longer than its wall keeps the furniture that fits and
 * loses the rest, because a chest of drawers standing in the middle of a
 * room is worse than a room without one.
 */
function furnish(spec: Furnishing, ctx: RoomLayoutCtx): PropBlueprint[] {
  const out: PropBlueprint[] = [];
  const { w, d, rng } = ctx;
  // The furniture that has been placed, so that the small things can lie on
  // it: a book on the shelf, a cup on the table.
  const placed: Array<{
    kind: string;
    x: number;
    z: number;
    rotY: number;
    y0: number;
    scale: number;
    top: number;
  }> = [];

  for (const run of spec.walls ?? []) {
    const geometry = WALL_GEOMETRY[run.side];
    const span = geometry.along === 'x' ? w : d;
    const items = run.items.filter((item) => item.kind.length > 0);
    if (items.length === 0) continue;

    const measured = items.map((item) => {
      const half = halfOf(item.kind);
      return {
        item,
        along: (geometry.along === 'x' ? half.x : half.z) * 2,
        depth: geometry.along === 'x' ? half.z : half.x,
      };
    });

    const room = span - 0.5;
    const sum = measured.reduce((a, m) => a + m.along, 0);
    let kept = measured;
    if (sum > room) {
      // Too long for the wall: keep what fits, from the left.
      let used = 0;
      kept = [];
      for (const m of measured) {
        if (used + m.along > room) break;
        kept.push(m);
        used += m.along;
      }
      if (kept.length === 0) kept = [measured[0]];
    }

    const keptSum = kept.reduce((a, m) => a + m.along, 0);
    const gaps = Math.max(0, kept.length - 1);
    const gap = gaps > 0 ? Math.max(0.08, Math.min(0.4, (room - keptSum) / gaps)) : 0;

    let cursor = -keptSum / 2;
    for (const m of kept) {
      const centre = cursor + m.along / 2 + rng.float(-0.06, 0.06);
      cursor += m.along + gap;
      const depth = m.depth + 0.05;
      let x = 0;
      let z = 0;
      if (geometry.along === 'x') {
        x = centre;
        z = run.side === 'north' ? -d / 2 + depth : d / 2 - depth;
      } else {
        x = run.side === 'west' ? -w / 2 + depth : w / 2 - depth;
        z = centre;
      }
      out.push({
        kind: m.item.kind,
        x,
        z,
        rotY: geometry.rotY + (m.item.turn ?? 0),
        scale: m.item.scale,
        y: m.item.y,
        clutter: m.item.clutter,
      });
      placed.push({
        kind: m.item.kind,
        x,
        z,
        rotY: geometry.rotY + (m.item.turn ?? 0),
        y0: m.item.y ?? 0,
        scale: m.item.scale ?? 1,
        top: halfOf(m.item.kind).y * 2 * (m.item.scale ?? 1),
      });
    }
  }

  for (const item of spec.centre ?? []) {
    const x = (item.x ?? 0) + rng.float(-0.12, 0.12);
    const z = (item.z ?? 0) + rng.float(-0.12, 0.12);
    const rotY = item.rotY ?? rng.float(-0.22, 0.22);
    out.push({
      kind: item.kind,
      x,
      z,
      rotY,
      scale: item.scale,
      y: item.y,
      clutter: item.clutter,
    });
    placed.push({
      kind: item.kind,
      x,
      z,
      rotY,
      y0: item.y ?? 0,
      scale: item.scale ?? 1,
      top: halfOf(item.kind).y * 2 * (item.scale ?? 1),
    });
  }

  const grid = spec.grid;
  if (grid) {
    const areaW = w * 0.6;
    const areaD = d * 0.58;
    const ox = (grid.at?.x ?? 0) * Math.max(0, w / 2 - areaW / 2);
    const oz = (grid.at?.z ?? 0) * Math.max(0, d / 2 - areaD / 2);
    const stepX = grid.cols > 1 ? areaW / (grid.cols - 1) : 0;
    const stepZ = grid.rows > 1 ? areaD / (grid.rows - 1) : 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const x = ox + (grid.cols > 1 ? -areaW / 2 + c * stepX : 0);
        const z = oz + (grid.rows > 1 ? -areaD / 2 + r * stepZ : 0);
        out.push({
          kind: grid.kind,
          x,
          z,
          rotY: 0,
          scale: grid.scale,
        });
        placed.push({
          kind: grid.kind,
          x,
          z,
          rotY: 0,
          y0: 0,
          scale: grid.scale ?? 1,
          top: halfOf(grid.kind).y * 2 * (grid.scale ?? 1),
        });
        if (grid.with) {
          out.push({
            kind: grid.with.kind,
            x: x + (grid.with.dx ?? 0),
            z: z + (grid.with.dz ?? 0),
            rotY: grid.with.rotY ?? 0,
            scale: grid.with.scale,
            clutter: grid.with.clutter,
          });
        }
      }
    }
  }

  // Whether a placed piece of furniture survives downstream placement.
  // buildProps (generator) drops what is oversized for the room, what
  // blocks a doorway and what overlaps something placed before it; hero
  // furniture is never density-thinned and throwables are exempt, so
  // those three checks are the whole story. Anything that hosts small
  // things must pass here first, or the small things are left floating
  // at the top of a host that was dropped after furnish() returned.
  const survives = (p: (typeof placed)[number]): boolean => {
    const half = halfOf(p.kind);
    const cos = Math.abs(Math.cos(p.rotY));
    const sin = Math.abs(Math.sin(p.rotY));
    const hx = (cos * half.x + sin * half.z) * p.scale;
    const hz = (sin * half.x + cos * half.z) * p.scale;
    if (hx > w / 2 - 0.12 || hz > d / 2 - 0.12) return false;
    const cx = Math.max(-(w / 2 - hx - 0.12), Math.min(w / 2 - hx - 0.12, p.x));
    const cz = Math.max(-(d / 2 - hz - 0.12), Math.min(d / 2 - hz - 0.12, p.z));
    if (ctx.doors.some((door) => Math.hypot(door.x - cx, door.z - cz) < hx + 0.85))
      return false;
    // Floor coverings lie under furniture and claim no space (mirrors the
    // generator's exemption, so a host standing on a rug survives here too).
    const floorCovering = (kind: string, y0: number, top: number): boolean => {
      const m = buildProp(kind);
      return !!m && !m.collide && !m.throwable && y0 + top <= 0.09;
    };
    if (floorCovering(p.kind, p.y0, p.top)) return true;
    const before = placed.indexOf(p);
    for (let i = 0; i < before; i++) {
      const o = placed[i];
      if (floorCovering(o.kind, o.y0, o.top)) continue;
      const oh = halfOf(o.kind);
      const oc = Math.abs(Math.cos(o.rotY));
      const os = Math.abs(Math.sin(o.rotY));
      const ohx = (oc * oh.x + os * oh.z) * o.scale;
      const ohz = (os * oh.x + oc * oh.z) * o.scale;
      if (Math.abs(cx - o.x) >= hx + ohx + 0.04) continue;
      if (Math.abs(cz - o.z) >= hz + ohz + 0.04) continue;
      if (p.y0 >= o.y0 + o.top - 0.01 || o.y0 >= p.y0 + p.top - 0.01) continue;
      return false;
    }
    return true;
  };

  // The small things that lie about.
  //
  // These are what a ghost picks up and throws, so they are never thinned
  // out: a room the Poltergeist hunts has to hold something worth throwing.
  for (const item of spec.clutter ?? []) {
    const count = Math.max(1, Math.floor(item.count ?? 1));
    for (let n = 0; n < count; n++) {
      let x = item.dx ?? 0;
      let z = item.dz ?? 0;
      let y = item.y;
      if (item.byDoor && ctx.doors.length > 0) {
        const door = ctx.doors[n % ctx.doors.length];
        x = door.x + rng.float(-0.35, 0.35);
        z = door.z + rng.float(-0.35, 0.35);
        y = 0;
      } else if (item.on) {
        const host = placed.find((p) => p.kind === item.on && survives(p));
        if (!host) continue;
        x = host.x + (item.dx ?? 0);
        z = host.z + (item.dz ?? 0);
        if (y === undefined) y = host.top;
      }
      if (y === undefined) y = 0;
      out.push({
        kind: item.kind,
        x: x + (item.on ? 0 : rng.float(-0.06, 0.06)),
        z: z + (item.on ? 0 : rng.float(-0.06, 0.06)),
        rotY: item.rotY ?? rng.float(0, 6.28),
        y,
        clutter: true,
      });
    }
  }

  // The scatter: small things on the furniture and along the walls, so a room
  // reads lived-in at eye level and not as hero pieces in a void. Placement
  // reuses the placed-furniture list above: surface items snap to a host's
  // top inside a conservative radius (the hosts are rotated), floor items
  // keep clear of every footprint and doorway. Anything that cannot be
  // placed cleanly after a few tries is simply left out.
  const SURFACE_HOSTS = [
    'coffee_table',
    'dining_table',
    'desk',
    'bookshelf',
    'dresser',
    'nightstand',
    'workbench',
  ];
  const SURFACE_KINDS = ['book', 'cup', 'plate', 'bottle', 'can'];
  const FLOOR_KINDS = ['shoe', 'book', 'can', 'bottle'];
  const SIDES = ['north', 'south', 'east', 'west'] as const;
  const clearOfDoors = (x: number, z: number, dist: number): boolean =>
    ctx.doors.every((door) => Math.hypot(door.x - x, door.z - z) > dist);
  const hosts = placed.filter((p) => SURFACE_HOSTS.includes(p.kind) && survives(p));
  const onTop: Array<{ x: number; z: number; r: number; top: number }> = [];
  const onFloor: Array<{ x: number; z: number; r: number }> = [];
  // Per-map scatter targets, capped by draw calls: every scattered thing is
  // its own draw call, so calls are the binding budget, not triangles.
  // Measured worst-seed maxima (3 seeds): brownstone 180 calls / 235,260
  // tris at target 4 (triangle headroom allowed 4; calls bound it there,
  // one more per room breaches), sunny_meadows 177 calls at its unchanged
  // target 3 (bound at baseline, before any raise), maple_lodge 175 at the
  // default 6. The rule held throughout: at least 10% call headroom
  // (180 of 200) and 21% triangle headroom on every map.
  const SCATTER_BY_MAP: Record<string, number> = {
    brownstone: 4,
    sunny_meadows: 3,
    prison: 4,
    bleasdale: 4,
    tanglewood: 7,
    grafton: 7,
    point_hope: 7,
  };
  const target = Math.max(1, (SCATTER_BY_MAP[ctx.mapId] ?? 6) + rng.int(-1, 1));
  let scattered = 0;
  for (let attempt = 0; attempt < target * 4 && scattered < target; attempt++) {
    if (hosts.length > 0 && rng.float() < 0.6) {
      const host = hosts[rng.int(0, hosts.length - 1)];
      const kind = SURFACE_KINDS[rng.int(0, SURFACE_KINDS.length - 1)];
      const itemHalf = halfOf(kind);
      const itemR = Math.max(itemHalf.x, itemHalf.z);
      const hostHalf = halfOf(host.kind);
      const reach = Math.min(hostHalf.x, hostHalf.z) - itemR - 0.03;
      if (reach < 0) continue;
      const x = host.x + rng.float(-reach, reach);
      const z = host.z + rng.float(-reach, reach);
      const blocked = onTop.some(
        (o) =>
          Math.abs(o.top - host.top) < 0.02 &&
          Math.hypot(o.x - x, o.z - z) < o.r + itemR + 0.03,
      );
      if (blocked) continue;
      out.push({ kind, x, z, rotY: rng.float(0, 6.28), y: host.top, clutter: true });
      onTop.push({ x, z, r: itemR, top: host.top });
      scattered++;
    } else {
      const side = SIDES[rng.int(0, 3)];
      const geometry = WALL_GEOMETRY[side];
      const span = geometry.along === 'x' ? w : d;
      const kind = FLOOR_KINDS[rng.int(0, FLOOR_KINDS.length - 1)];
      const itemHalf = halfOf(kind);
      const itemR = Math.max(itemHalf.x, itemHalf.z);
      const along = rng.float(-span / 2 + 0.45, span / 2 - 0.45);
      const x =
        geometry.along === 'x'
          ? along
          : (side === 'west' ? -w / 2 : w / 2) +
            (side === 'west' ? itemR + 0.05 : -itemR - 0.05);
      const z =
        geometry.along === 'x'
          ? (side === 'north' ? -d / 2 : d / 2) +
            (side === 'north' ? itemR + 0.05 : -itemR - 0.05)
          : along;
      if (!clearOfDoors(x, z, 0.75)) continue;
      const blocked =
        placed.some((p) => {
          const ph = halfOf(p.kind);
          return Math.hypot(p.x - x, p.z - z) < Math.max(ph.x, ph.z) + itemR + 0.04;
        }) || onFloor.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + itemR + 0.04);
      if (blocked) continue;
      out.push({ kind, x, z, rotY: rng.float(0, 6.28), y: 0, clutter: true });
      onFloor.push({ x, z, r: itemR });
      scattered++;
    }
  }

  // One picture on a wall the doors leave alone, where the layout did not
  // already hang one.
  const hasPicture = (spec.walls ?? []).some((run) =>
    run.items.some(
      (i) => i.kind === 'picture' || i.kind === 'mirror' || i.kind === 'blackboard',
    ),
  );
  if (!hasPicture) {
    const picHalf = halfOf('picture');
    const start = rng.int(0, 3);
    let hung = false;
    for (let s = 0; s < 4 && !hung; s++) {
      const side = SIDES[(start + s) % 4];
      const geometry = WALL_GEOMETRY[side];
      const span = geometry.along === 'x' ? w : d;
      const inset = (geometry.along === 'x' ? picHalf.z : picHalf.x) + 0.03;
      for (
        let a = -span / 2 + 0.9 + rng.float(0, 0.5);
        a <= span / 2 - 0.9;
        a += 0.55
      ) {
        const x =
          geometry.along === 'x' ? a : side === 'west' ? -w / 2 + inset : w / 2 - inset;
        const z =
          geometry.along === 'x'
            ? side === 'north'
              ? -d / 2 + inset
              : d / 2 - inset
            : a;
        if (!clearOfDoors(x, z, 1.4)) continue;
        const behindTall = placed.some(
          (p) => p.top > 1.45 && Math.hypot(p.x - x, p.z - z) < 0.85,
        );
        if (behindTall) continue;
        out.push({ kind: 'picture', x, z, rotY: geometry.rotY, y: 1.65 });
        hung = true;
        break;
      }
    }
  }

  out.push(lamp(spec.lamp?.x ?? 0, spec.lamp?.z ?? 0));
  return out;
}

const lampY = CEIL_HEIGHT - 0.55;

function lamp(x: number, z: number): PropBlueprint {
  return { kind: 'ceiling_lamp', x, z, rotY: 0, y: lampY };
}

/**
 * The recipes of the rooms.
 *
 * Every archetype the maps use is here, and each one says what the room is
 * for and what stands in it. The rooms a place shares with another place —
 * the corridor, the bathroom, the cell — change with the place: a school
 * corridor is a corridor of lockers and a prison cell has a bunk and a
 * toilet, while the same cell in an institution is padded.
 */
export const FURNISHINGS: Record<string, PlaceFurnishing> = {
  /* --- the house and the rooms of a home --- */
  foyer: {
    name: 'Foyer',
    purpose: 'The way in: a bench, a coat stand and the door to the street.',
    surface: 'tile',
    walls: [
      { side: 'west', items: [{ kind: 'dresser' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'bench', z: -1.25, rotY: 0 },
      { kind: 'coat_stand', x: 0.55, z: -0.2, rotY: 0 },
      // A free corner, not packed behind the dresser on the west run
      // (dressing audit: 17 of 24 foyer plants died to that packing).
      { kind: 'plant', x: 1.45, z: 1.9, rotY: 0 },
      { kind: 'rug', z: 1.2, scale: 0.6, rotY: 0 },
    ],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },
  hallway: (style) => ({
    name: 'Hallway',
    purpose:
      style === 'school'
        ? 'A school corridor: a bank of lockers and a notice board.'
        : style === 'hospital'
          ? 'A ward corridor: a trolley, a bench and painted walls.'
          : style === 'prison'
            ? 'A prison corridor: a bench, a gate and a strip light.'
            : 'The spine of the house: a long runner and pictures.',
    surface:
      style === 'school' || style === 'hospital' || style === 'prison'
        ? 'tile'
        : 'wood',
    walls:
      style === 'school'
        ? [
            {
              side: 'north',
              items: [{ kind: 'locker' }, { kind: 'locker' }, { kind: 'locker' }],
            },
            { side: 'south', items: [{ kind: 'picture', y: 1.6 }] },
          ]
        : style === 'hospital'
          ? [
              { side: 'north', items: [{ kind: 'shelf' }] },
              { side: 'south', items: [{ kind: 'bench' }] },
            ]
          : style === 'prison'
            ? [
                { side: 'north', items: [{ kind: 'bench' }] },
                { side: 'south', items: [{ kind: 'locker' }] },
              ]
            : [
                {
                  side: 'north',
                  items: [
                    { kind: 'picture', y: 1.6 },
                    { kind: 'picture', y: 1.6 },
                  ],
                },
              ],
    centre: [{ kind: 'runner', rotY: 0 }],
    clutter: [{ kind: 'shoe', byDoor: true }],
  }),
  living_room: {
    name: 'Living Room',
    purpose:
      'Where the household sits: a sofa facing the fire, chairs and a low table.',
    surface: 'carpet',
    walls: [
      { side: 'north', items: [{ kind: 'plant' }] },
      { side: 'east', items: [{ kind: 'television' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'rug', z: 0.8, scale: 1.1, rotY: 0 },
      { kind: 'coffee_table', z: 0.5 },
      { kind: 'armchair', x: -1.5, z: 0.7, rotY: 0.9 },
      { kind: 'sofa', z: -1.2, rotY: 0 },
      { kind: 'side_table', x: 1.7, z: -1.2, rotY: 0 },
    ],
    clutter: [
      { kind: 'cup', on: 'coffee_table', dx: 0.12, dz: 0.05 },
      { kind: 'book', on: 'bookshelf', dx: 0.15, dz: 0.2 },
    ],
  },
  dining_room: {
    name: 'Dining Room',
    purpose: 'Where the family eats: a long table and chairs around it.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'dresser' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'dining_table' },
      { kind: 'chair', x: -1.35, z: -0.6, rotY: Math.PI },
      { kind: 'chair', x: 1.35, z: -0.6, rotY: Math.PI },
      { kind: 'chair', x: -1.35, z: 0.6, rotY: 0 },
      { kind: 'chair', x: 1.35, z: 0.6, rotY: 0 },
    ],
    clutter: [
      { kind: 'plate', on: 'dining_table', dx: -0.28, dz: 0.08 },
      { kind: 'cup', on: 'dining_table', dx: 0.32, dz: -0.08 },
    ],
  },
  kitchen: (style) => ({
    name: 'Kitchen',
    purpose:
      style === 'school'
        ? 'The kitchen behind the canteen: ranges, sinks and a serving counter.'
        : 'Where the food is made: a run of work surfaces, a sink, a range and a table.',
    surface: 'tile',
    walls:
      style === 'school'
        ? [
            {
              side: 'north',
              items: [
                { kind: 'sink' },
                { kind: 'shelf' },
                { kind: 'counter' },
                { kind: 'stove' },
              ],
            },
            { side: 'east', items: [{ kind: 'dresser' }] },
          ]
        : [
            {
              side: 'north',
              items: [
                { kind: 'sink' },
                { kind: 'stove' },
                { kind: 'counter' },
                { kind: 'fridge' },
              ],
            },
            { side: 'east', items: [{ kind: 'dresser' }] },
            { side: 'west', items: [{ kind: 'shelf' }] },
          ],
    // Centre furniture, measured across all 24 inspector map-seeds
    // (round-8 fate probe): table centred (x 0, z 1.1) clears every
    // doorway — the old x -0.7/z -0.3 spot died to point_hope's west
    // door (-2,0) in the 4-wide kitchen, and z 0.9+ keeps the south
    // doors (z +3) and the interior door (1,-1) beyond hx+0.85. Chairs
    // sit at the table's SHORT ends, ±1.3 m: the gap to the table
    // footprint (hx 0.73 max at scale 0.7 + chair 0.24 + 0.04 rule)
    // survives the ±0.12 centre jitter on both pieces, which the old
    // coordinates (centres inside the footprint) and the first fix
    // (±0.97, gap 0.00) never did. An east chair may still drop in the
    // 4-wide kitchen against the east dresser; the west chair carries
    // the signature there.
    centre: [
      { kind: 'dining_table', x: 0, z: 1.1, scale: 0.7 },
      { kind: 'chair', x: -1.3, z: 1.1, rotY: Math.PI / 2 },
      { kind: 'chair', x: 1.3, z: 1.1, rotY: -Math.PI / 2 },
    ],
    clutter: [
      { kind: 'can', on: 'dresser', dx: 0.2, dz: 0.05 },
      { kind: 'bottle', on: 'sink', dx: 0.12, dz: 0 },
    ],
  }),
  bedroom: {
    name: 'Bedroom',
    purpose: 'Where someone sleeps: a bed, a wardrobe and a lamp beside it.',
    surface: 'wood',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'bed' }, { kind: 'nightstand' }, { kind: 'nightstand' }],
      },
      { side: 'east', items: [{ kind: 'wardrobe' }] },
      { side: 'west', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'rug', z: 1.3, scale: 0.8 }],
    clutter: [
      { kind: 'shoe', byDoor: true },
      { kind: 'book', on: 'nightstand', dx: 0, dz: 0.12 },
    ],
  },
  master_bedroom: {
    name: 'Master Bedroom',
    purpose: 'The best room in the house: a wide bed, a wardrobe and a dressing table.',
    surface: 'wood',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'bed', scale: 1.05 }, { kind: 'nightstand' }],
      },
      { side: 'east', items: [{ kind: 'wardrobe' }] },
      // Armchair on the SOUTH wall beside the rug: the old centre spot
      // (x 1.4, z 0.8) sat inside the west door's clearance on every seed,
      // and the west wall run puts it inside the dresser's span in a
      // 6-deep room (round-8 probe). The south wall is door-free in the
      // probed seeds and the rug is a floor covering, so this survives.
      { side: 'south', items: [{ kind: 'armchair' }] },
    ],
    centre: [{ kind: 'rug', z: 1.4, scale: 1 }],
    clutter: [
      { kind: 'book', on: 'nightstand', dx: 0, dz: 0.1 },
      { kind: 'shoe', byDoor: true },
    ],
  },
  bathroom: (style) => ({
    name: 'Bathroom',
    purpose:
      style === 'prison'
        ? 'Where they wash: a shower, a basin and a toilet.'
        : style === 'school'
          ? 'A school washroom: rows of basins and cubicles.'
          : style === 'hospital'
            ? 'A ward washroom: tiled basins and a row of toilets.'
            : 'Where someone washes: a bath, a basin and a mirror.',
    surface: 'tile',
    walls:
      style === 'prison'
        ? [
            { side: 'north', items: [{ kind: 'shower' }] },
            { side: 'east', items: [{ kind: 'toilet' }] },
            { side: 'west', items: [{ kind: 'sink_basin' }] },
            { side: 'south', items: [{ kind: 'mirror', y: 1.55 }] },
          ]
        : style === 'school' || style === 'hospital'
          ? [
              {
                side: 'north',
                items: [
                  { kind: 'sink_basin' },
                  { kind: 'sink_basin' },
                  { kind: 'toilet' },
                ],
              },
              { side: 'east', items: [{ kind: 'toilet' }] },
              { side: 'south', items: [{ kind: 'mirror', y: 1.55 }] },
            ]
          : [
              { side: 'east', items: [{ kind: 'toilet' }] },
              { side: 'west', items: [{ kind: 'sink_basin' }] },
              { side: 'south', items: [{ kind: 'mirror', y: 1.55 }] },
            ],
    centre:
      style === 'prison' || style === 'school' || style === 'hospital'
        ? [{ kind: 'rug', clutter: true }]
        : [{ kind: 'bathtub', rotY: 0 }],
    clutter: [{ kind: 'bottle', on: 'sink_basin' }],
  }),
  study: {
    name: 'Study',
    purpose: 'Where someone reads and writes: a desk, a chair and books.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }, { kind: 'bookshelf' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'chair', x: -0.2, z: 1.3, rotY: Math.PI },
      { kind: 'armchair', x: 1.3, z: 1.1, rotY: 2.4 },
    ],
    clutter: [
      { kind: 'book', on: 'desk', dx: 0.22, dz: 0.08 },
      { kind: 'cup', on: 'desk', dx: -0.34, dz: -0.1 },
    ],
  },
  library: {
    name: 'Library',
    purpose: 'Where the books are: shelves on three walls and a chair to read in.',
    surface: 'carpet',
    walls: [
      { side: 'west', items: [{ kind: 'bookshelf' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
      { side: 'north', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'armchair', x: -0.8, z: 0, rotY: 0.9 },
      { kind: 'armchair', x: 0.8, z: 0, rotY: -0.9 },
      { kind: 'coffee_table' },
    ],
    clutter: [{ kind: 'book', on: 'bookshelf', count: 2 }],
  },
  hobby_room: {
    name: 'Hobby Room',
    purpose:
      'Where something is made: a bench, tools and a job that was never finished.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }, { kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'crate', clutter: true },
      { kind: 'chair', x: 0.9, z: 0.6, rotY: 2.2 },
    ],
    clutter: [{ kind: 'can', on: 'workbench', dx: 0.2, dz: 0 }],
  },
  work_room: {
    name: 'Work Room',
    purpose: 'Where the work gets done: a long bench, tools and plans.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }, { kind: 'shelf' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'desk', x: 1.2, z: 0.7, rotY: 0.5 },
      { kind: 'chair', x: 1.2, z: 1.5, rotY: Math.PI + 0.5 },
    ],
    clutter: [
      { kind: 'bottle', on: 'workbench', dx: -0.2, dz: 0 },
      { kind: 'can', on: 'workbench', dx: 0.35, dz: 0.1 },
    ],
  },
  attic: {
    name: 'Attic',
    purpose: 'Where the house keeps what it does not use: boxes and an old trunk.',
    surface: 'wood',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'shelf' }, { kind: 'crate' }, { kind: 'crate' }],
      },
      { side: 'west', items: [{ kind: 'wardrobe' }] },
      { side: 'east', items: [{ kind: 'dresser' }] },
    ],
    centre: [
      { kind: 'barrel', x: 1.3, z: 0.3 },
      { kind: 'crate', clutter: true },
    ],
    clutter: [{ kind: 'book', on: 'crate', dx: 0.1, dz: 0 }],
  },
  basement: {
    name: 'Basement',
    purpose: 'Where the house keeps its cold things: shelves, crates and the boiler.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }, { kind: 'shelf' }] },
      { side: 'west', items: [{ kind: 'boiler' }] },
    ],
    centre: [
      { kind: 'barrel' },
      { kind: 'crate', x: -1.3, clutter: true },
      { kind: 'urn', x: 1.3, clutter: true },
    ],
    clutter: [{ kind: 'can', on: 'shelf', dx: 0.2, dz: 0 }],
  },
  garage: {
    name: 'Garage',
    purpose: 'Where the car stands: a bench, a workbench and a chest of tools.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'can', on: 'workbench', dx: 0.25, dz: 0 }],
  },
  utility_room: {
    name: 'Utility Room',
    purpose: 'Where the hot water comes from: a boiler, a sink and shelves.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'boiler' }, { kind: 'sink' }] },
      { side: 'east', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'bottle', on: 'shelf', dx: 0.15, dz: 0 }],
  },
  laundry_room: {
    name: 'Laundry Room',
    purpose: 'Where the washing happens: a washer, a sink and a basket.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'washer' }, { kind: 'sink' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'bottle', on: 'washer', dx: 0.12, dz: 0 }],
  },
  pantry: {
    name: 'Pantry',
    purpose: 'Where the food is kept: shelves, a sack and the cold of the room.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }, { kind: 'shelf' }] },
      { side: 'west', items: [{ kind: 'crate' }] },
      { side: 'east', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'can', clutter: true }],
    clutter: [
      { kind: 'can', on: 'shelf', dx: 0.15, dz: 0 },
      { kind: 'bottle', on: 'shelf', dx: 0.5, dz: 0.1 },
    ],
  },
  stairwell: {
    name: 'Stairwell',
    purpose: 'The way up: a landing, a banister and a tall window.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'picture', y: 1.8 }] },
      { side: 'west', items: [{ kind: 'plant' }] },
    ],
    centre: [{ kind: 'rug', scale: 0.7 }],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },

  /* --- the school --- */
  classroom: {
    name: 'Classroom',
    purpose: 'Where they are taught: desks in rows, every row facing the board.',
    surface: 'tile',
    grid: {
      kind: 'desk',
      cols: 4,
      rows: 3,
      scale: 0.82,
      with: { kind: 'chair', dz: 0.62, rotY: Math.PI, scale: 0.92 },
      at: { z: 0.3 },
    },
    walls: [
      { side: 'north', items: [{ kind: 'blackboard', y: 1.55 }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    clutter: [{ kind: 'book', on: 'desk', dx: 0.18, dz: 0.05 }],
  },
  science_lab: {
    name: 'Science Lab',
    purpose: 'Where they experiment: benches with sinks, stools and glassware.',
    surface: 'tile',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'workbench' }, { kind: 'sink' }],
      },
      { side: 'west', items: [{ kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [
      { kind: 'bottle', clutter: true },
      { kind: 'bottle', clutter: true },
      { kind: 'chair', x: 1.1, z: 0.8, rotY: 2.6 },
    ],
    clutter: [{ kind: 'bottle', on: 'workbench', dx: 0.2, dz: 0 }],
  },
  gym: {
    name: 'Gym',
    purpose: 'For games: a bench, the balls and the smell of the floor.',
    surface: 'concrete',
    walls: [
      { side: 'west', items: [{ kind: 'bench' }] },
      { side: 'north', items: [{ kind: 'shelf' }] },
    ],
    centre: [
      { kind: 'ball' },
      { kind: 'ball', x: 0.9, z: 0.8 },
      { kind: 'crate', clutter: true },
    ],
    clutter: [{ kind: 'ball', dx: 0.9, dz: 0.8 }],
  },
  principal_office: {
    name: "Headmaster's Office",
    purpose: 'Where the school is run: a desk, a chair and the files of the school.',
    surface: 'carpet',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
      { side: 'west', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: -0.3, dz: 0.1 }],
  },
  cafeteria: {
    name: 'Cafeteria',
    purpose: 'Where the school eats: long tables and a serving counter.',
    surface: 'tile',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'dresser' }, { kind: 'dresser' }],
      },
      { side: 'east', items: [{ kind: 'shelf' }] },
    ],
    centre: [
      { kind: 'dining_table', x: -1.4, z: -0.7, scale: 0.85 },
      { kind: 'dining_table', x: 1.4, z: 0.7, scale: 0.85 },
      { kind: 'chair', x: -2.2, z: -0.7, rotY: Math.PI / 2 },
      { kind: 'chair', x: 2.2, z: 0.7, rotY: -Math.PI / 2 },
    ],
    clutter: [
      { kind: 'plate', on: 'dining_table', dx: -0.24, dz: 0.06 },
      { kind: 'cup', on: 'dining_table', dx: 0.28, dz: -0.06 },
    ],
  },
  locker_room: {
    name: 'Locker Room',
    purpose: 'Where the school keeps its kit: banks of lockers and a bench.',
    surface: 'concrete',
    walls: [
      {
        side: 'north',
        items: [{ kind: 'locker' }, { kind: 'locker' }, { kind: 'locker' }],
      },
      { side: 'west', items: [{ kind: 'bench' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },

  /* --- the prison --- */
  cell_block: {
    name: 'Cell Block',
    purpose: 'The wing of cells: a landing, a gate and a bench in the middle.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'bench' }, { kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'locker' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },
  cell: (style) => ({
    name: style === 'prison' ? 'Cell' : 'Padded Cell',
    purpose:
      style === 'prison'
        ? 'A cell: a bunk, a toilet and a basin.'
        : 'A padded cell: a bed, a basin and walls that give.',
    surface: 'concrete',
    walls:
      style === 'prison'
        ? [
            { side: 'north', items: [{ kind: 'bed', scale: 0.85 }] },
            { side: 'east', items: [{ kind: 'toilet' }] },
            { side: 'west', items: [{ kind: 'sink_basin' }] },
          ]
        : [
            { side: 'north', items: [{ kind: 'bed', scale: 0.9 }] },
            { side: 'west', items: [{ kind: 'sink_basin' }] },
          ],
    centre: [{ kind: 'picture', y: 1.7, clutter: true }],
    clutter: [{ kind: 'cup', on: 'sink_basin' }],
  }),
  guard_office: {
    name: "Guard's Office",
    purpose: "The guard's desk: a desk, a chair and a board of keys.",
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'east', items: [{ kind: 'locker' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: 0.3, dz: 0.1 }],
  },
  warden_office: {
    name: "Warden's Office",
    purpose: "The warden's room: a desk, a filing cabinet and the keys of the prison.",
    surface: 'carpet',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }] },
      { side: 'east', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: -0.25, dz: 0.12 }],
  },
  visitation_room: {
    name: 'Visitation Room',
    purpose:
      'Where families meet: a table with chairs on both sides and a wire between.',
    surface: 'tile',
    walls: [{ side: 'north', items: [{ kind: 'shelf' }] }],
    centre: [
      { kind: 'dining_table', scale: 0.8 },
      { kind: 'chair', x: -1.1, z: -0.5, rotY: Math.PI },
      { kind: 'chair', x: -1.1, z: 0.5, rotY: Math.PI },
      { kind: 'chair', x: 1.1, z: -0.5, rotY: 0 },
      { kind: 'chair', x: 1.1, z: 0.5, rotY: 0 },
    ],
    clutter: [{ kind: 'cup', on: 'dining_table', dx: 0.3, dz: 0.1 }],
  },
  infirmary: {
    name: 'Infirmary',
    purpose: 'Where the sick are treated: beds, a trolley and a screen.',
    surface: 'tile',
    walls: [
      { side: 'west', items: [{ kind: 'bed' }, { kind: 'bed' }] },
      { side: 'north', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'chair', x: 1.2, z: 0.6, rotY: 2.4 }],
    clutter: [{ kind: 'bottle', on: 'shelf', dx: 0.15, dz: 0 }],
  },
  security_office: {
    name: 'Security Office',
    purpose: 'The control room: a bank of screens and a chair that never rests.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'east', items: [{ kind: 'television' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: 0.28, dz: -0.1 }],
  },
  yard: {
    name: 'Yard',
    purpose: 'The open yard: a bench, a crate and the light of the moon.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'bench' }] },
      { side: 'west', items: [{ kind: 'crate' }] },
    ],
    centre: [{ kind: 'plant', clutter: true }],
    clutter: [{ kind: 'ball', dx: 1.1, dz: 1.0 }],
  },

  /* --- the farm --- */
  barn: {
    name: 'Barn',
    purpose: 'The big shed: hay, a bench and the smell of the animals.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'crate' }, { kind: 'crate' }] },
      { side: 'west', items: [{ kind: 'workbench' }] },
      { side: 'east', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'urn', clutter: true }],
    clutter: [{ kind: 'can', on: 'workbench', dx: 0.22, dz: 0 }],
  },
  stable: {
    name: 'Stable',
    purpose: 'Where the animals stand: stalls, a tack bench and a lantern.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'workbench' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'can', on: 'workbench', dx: 0.18, dz: 0.1 }],
  },
  greenhouse: {
    name: 'Greenhouse',
    purpose: 'Where the plants grow: benches of pots and a water butt.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }, { kind: 'shelf' }] },
      { side: 'west', items: [{ kind: 'plant' }, { kind: 'plant' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'bottle', on: 'shelf', dx: 0.16, dz: 0 }],
  },
  chicken_coop: {
    name: 'Chicken Coop',
    purpose: 'Where the hens live: nesting boxes and a perch.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }] },
      { side: 'east', items: [{ kind: 'crate' }] },
    ],
    centre: [],
    clutter: [{ kind: 'can', on: 'shelf', dx: 0.15, dz: 0 }],
  },
  hayloft: {
    name: 'Hayloft',
    purpose: 'Where the hay is kept: bales and a hatch to the loft.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'crate' }, { kind: 'crate' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [],
    clutter: [{ kind: 'book', on: 'shelf', dx: 0.12, dz: 0.1 }],
  },

  /* --- the camp --- */
  campsite: {
    name: 'Campsite',
    purpose: 'A pitch: a fire ring, a tent and a log to sit on.',
    surface: 'gravel',
    walls: [
      { side: 'north', items: [{ kind: 'tent' }] },
      { side: 'east', items: [{ kind: 'bench' }] },
    ],
    centre: [{ kind: 'campfire', clutter: false }],
    clutter: [{ kind: 'can', on: 'bench', dx: 0.15, dz: 0 }],
  },
  campfire: {
    name: 'Fire Pit',
    purpose: 'The fire: stones, logs and the kettle that never comes off.',
    surface: 'gravel',
    walls: [
      { side: 'north', items: [{ kind: 'crate' }] },
      { side: 'west', items: [{ kind: 'bench' }] },
    ],
    centre: [{ kind: 'candles', y: 0.06 }],
    clutter: [{ kind: 'can', on: 'crate', dx: 0.1, dz: 0 }],
  },
  cabin: {
    name: 'Cabin',
    purpose: 'The cabin: a stove, a bed and a table with the map on it.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'bed' }] },
      { side: 'east', items: [{ kind: 'stove' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [{ kind: 'dining_table', scale: 0.8 }],
    clutter: [{ kind: 'cup', on: 'dining_table', dx: 0.25, dz: 0.1 }],
  },
  tent: {
    name: 'Tent',
    purpose: 'A tent: a bedroll, a pack and a lantern that is still lit.',
    surface: 'gravel',
    walls: [
      { side: 'north', items: [{ kind: 'bed', scale: 0.8 }] },
      { side: 'east', items: [{ kind: 'crate' }] },
    ],
    centre: [],
    clutter: [{ kind: 'can', on: 'crate', dx: 0.1, dz: 0.05 }],
  },
  reception: {
    name: 'Reception',
    purpose: 'The desk at the gate: a counter, a rack of leaflets and a chair.',
    surface: 'wood',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
      { side: 'west', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'book', on: 'desk', dx: 0.2, dz: 0.1 }],
  },
  path: {
    name: 'Path',
    purpose: 'The path through the trees: a signpost and a bench to rest on.',
    surface: 'gravel',
    walls: [
      { side: 'north', items: [{ kind: 'bench' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'plant', clutter: true }],
    clutter: [{ kind: 'can', on: 'bench', dx: 0.18, dz: 0 }],
  },

  /* --- the institution --- */
  ward: {
    name: 'Ward',
    purpose: 'Where they are cared for: beds along the wall and a trolley.',
    surface: 'tile',
    walls: [
      { side: 'west', items: [{ kind: 'bed' }, { kind: 'bed' }] },
      { side: 'north', items: [{ kind: 'shelf' }] },
    ],
    centre: [
      { kind: 'chair', x: 1.3, z: 0.6, rotY: 2.4 },
      { kind: 'rug', clutter: true },
    ],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },
  dormitory: {
    name: 'Dormitory',
    purpose: 'Where they sleep in rows: beds along the wall and their lockers.',
    surface: 'tile',
    walls: [
      { side: 'west', items: [{ kind: 'bed' }, { kind: 'bed' }] },
      { side: 'east', items: [{ kind: 'locker' }, { kind: 'locker' }] },
    ],
    centre: [],
    clutter: [{ kind: 'shoe', byDoor: true }],
  },
  day_room: {
    name: 'Day Room',
    purpose:
      'Where they spend the day: chairs around a table and a room that is watched.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'bookshelf' }] },
      { side: 'east', items: [{ kind: 'television' }] },
    ],
    centre: [
      { kind: 'dining_table', scale: 0.8 },
      { kind: 'chair', x: -1.1, z: -0.5, rotY: Math.PI },
      { kind: 'chair', x: 1.1, z: -0.5, rotY: 0 },
      { kind: 'armchair', x: 0, z: 1.3, rotY: Math.PI },
    ],
    clutter: [{ kind: 'ball', dx: 1.2, dz: 1.1 }],
  },
  operating_room: {
    name: 'Operating Room',
    purpose: 'Where they operate: a table, a trolley and a lamp that never goes out.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }] },
      { side: 'east', items: [{ kind: 'shelf' }] },
    ],
    centre: [
      { kind: 'dining_table', scale: 0.9 },
      { kind: 'crate', clutter: true },
    ],
    clutter: [{ kind: 'bottle', on: 'shelf', dx: 0.14, dz: 0 }],
  },
  morgue: {
    name: 'Mortuary',
    purpose: 'Where they keep the dead: a slab, a drawer and a room that is cold.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'urn', clutter: true }],
    clutter: [{ kind: 'bottle', on: 'workbench', dx: 0.2, dz: 0 }],
  },
  courtyard: {
    name: 'Courtyard',
    purpose: 'The open court: benches, a tree and the one place the sun reaches.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'bench' }] },
      { side: 'west', items: [{ kind: 'plant' }, { kind: 'plant' }] },
    ],
    centre: [],
    clutter: [{ kind: 'ball', dx: 1.4, dz: 1.3 }],
  },
  nurse_station: {
    name: 'Nurse Station',
    purpose: 'The desk where the ward is run: a counter, a chart rack and a chair.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'east', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: 0.26, dz: 0.1 }],
  },

  /* --- rooms of the vocabulary the maps do not use yet --- */
  office: {
    name: 'Office',
    purpose: 'Where the work is done: a desk, a chair and the files.',
    surface: 'carpet',
    walls: [
      { side: 'north', items: [{ kind: 'desk' }] },
      { side: 'west', items: [{ kind: 'bookshelf' }] },
    ],
    centre: [{ kind: 'chair', z: 1.1, rotY: Math.PI }],
    clutter: [{ kind: 'cup', on: 'desk', dx: -0.3, dz: 0.1 }],
  },
  warehouse: {
    name: 'Warehouse',
    purpose: 'Where the stock is: shelving and crates.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'shelf' }, { kind: 'shelf' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
    clutter: [{ kind: 'can', on: 'shelf', dx: 0.16, dz: 0 }],
  },
  lobby: {
    name: 'Lobby',
    purpose: 'Where people arrive: a sofa, a table and a plant by the door.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'sofa' }] },
      { side: 'east', items: [{ kind: 'plant' }] },
    ],
    centre: [{ kind: 'rug' }, { kind: 'coffee_table' }],
    clutter: [{ kind: 'book', on: 'bookshelf', dx: 0.15, dz: 0.1 }],
  },
  restaurant: {
    name: 'Restaurant',
    purpose: 'Where people eat: tables laid out and chairs pushed in.',
    surface: 'tile',
    walls: [{ side: 'east', items: [{ kind: 'dresser' }] }],
    centre: [
      { kind: 'dining_table', x: -2.2, z: -1.6, scale: 0.85 },
      { kind: 'dining_table', x: -2.2, z: 1.6, scale: 0.85 },
    ],
  },
  nursery: {
    name: 'Nursery',
    purpose: 'Where the children sleep: a crib, a chair and a rug.',
    surface: 'carpet',
    walls: [
      { side: 'north', items: [{ kind: 'crib' }] },
      { side: 'east', items: [{ kind: 'dresser' }] },
    ],
    centre: [{ kind: 'rug', scale: 0.8 }],
    clutter: [{ kind: 'ball', dx: 1.0, dz: 0.9 }],
  },
  shower_room: {
    name: 'Shower Room',
    purpose: 'Where they shower: a row of cubicles and a basin.',
    surface: 'tile',
    walls: [
      { side: 'north', items: [{ kind: 'shower' }, { kind: 'shower' }] },
      { side: 'east', items: [{ kind: 'toilet' }] },
    ],
    centre: [],
    clutter: [{ kind: 'plate', on: 'dining_table', dx: 0.2, dz: 0.1 }],
  },
  balcony: {
    name: 'Balcony',
    purpose: 'A balcony: a chair, a plant and the drop.',
    surface: 'concrete',
    walls: [{ side: 'east', items: [{ kind: 'plant' }] }],
    centre: [{ kind: 'chair', x: -1.6, rotY: 0.4 }],
  },
  shrine: {
    name: 'Shrine',
    purpose: 'A shrine: an urn, two candles and a picture.',
    surface: 'tile',
    walls: [{ side: 'north', items: [{ kind: 'urn' }, { kind: 'candles' }] }],
    centre: [],
  },
  storage: {
    name: 'Storage',
    purpose: 'Where things are stored: shelving and crates.',
    surface: 'concrete',
    walls: [
      { side: 'west', items: [{ kind: 'shelf' }] },
      { side: 'north', items: [{ kind: 'crate' }] },
    ],
    centre: [{ kind: 'barrel' }, { kind: 'crate', x: 1.2, z: 0.4, clutter: true }],
    clutter: [{ kind: 'can', on: 'shelf', dx: 0.15, dz: 0 }],
  },
  workshop: {
    name: 'Workshop',
    purpose: 'A workshop: a bench, tools and a bench that is in the way.',
    surface: 'concrete',
    walls: [
      { side: 'north', items: [{ kind: 'workbench' }] },
      { side: 'west', items: [{ kind: 'shelf' }] },
    ],
    centre: [{ kind: 'crate', clutter: true }],
  },
};

/** Generic fallback layout for room types outside the known vocabulary. */
export const FALLBACK_ARCHETYPE: RoomArchetype = {
  name: 'Room',
  surface: 'wood',
  purpose: 'A room with nothing yet to say what it is for.',
  layout: (ctx) =>
    furnish(
      {
        name: 'Room',
        purpose: 'A room with nothing yet to say what it is for.',
        surface: 'wood',
        walls: [
          { side: 'north', items: [{ kind: 'dresser' }] },
          { side: 'east', items: [{ kind: 'bookshelf' }] },
        ],
        centre: [{ kind: 'crate', clutter: true }],
      },
      ctx,
    ),
};

/**
 * Looks up a room archetype.
 *
 * The style decides the name and the recipe: a cell is a cell in a prison and
 * a padded cell in an institution, and the floor plan says so.
 */
export function getArchetype(
  type: string,
  style: BuildingStyle = 'house',
): RoomArchetype {
  const spec = FURNISHINGS[type];
  if (spec) {
    const resolved = typeof spec === 'function' ? spec(style) : spec;
    return {
      name: resolved.name,
      surface: resolved.surface,
      purpose: resolved.purpose,
      layout: (ctx) => furnish(resolved, ctx),
    };
  }
  return FALLBACK_ARCHETYPE;
}

/* ------------------------------------------------------------ geo builder */

export interface GeoItem {
  geo: THREE.BufferGeometry;
  color?: THREE.Color;
}

/**
 * Projects UVs from world space onto the dominant axis of each triangle.
 * The result is UVs measured in metres, so a material repeat of 1/2 means the
 * texture tiles every 2 m no matter how the geometry was authored.
 */
export function applyWorldUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const src = pos.array as Float32Array;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const i0 = i * 3;
    const i1 = i0 + 3;
    const i2 = i0 + 6;
    const ax = src[i0];
    const ay = src[i0 + 1];
    const az = src[i0 + 2];
    const ux = src[i1] - ax;
    const uy = src[i1 + 1] - ay;
    const uz = src[i1 + 2] - az;
    const vx = src[i2] - ax;
    const vy = src[i2 + 1] - ay;
    const vz = src[i2 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const anx = Math.abs(nx);
    const any = Math.abs(ny);
    const anz = Math.abs(nz);
    const top = any >= anx && any >= anz;
    for (let k = 0; k < 3; k++) {
      const o = i0 + k * 3;
      const px = src[o];
      const py = src[o + 1];
      const pz = src[o + 2];
      let u: number;
      let w: number;
      if (top) {
        u = px;
        w = pz;
      } else if (anx >= anz) {
        u = pz;
        w = py;
      } else {
        u = px;
        w = py;
      }
      uv[(i + k) * 2] = u;
      uv[(i + k) * 2 + 1] = w;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Concatenates a list of world-space geometries into one buffer geometry. */
export function mergeWorldGeometries(items: GeoItem[]): THREE.BufferGeometry {
  const prepared = items.map((item) => {
    const geo = applyWorldUV(item.geo);
    ensureUv1(geo);
    if (!geo.getAttribute('color')) {
      const count = geo.getAttribute('position').count;
      const colors = new Float32Array(count * 3).fill(1);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    return { geo, color: item.color };
  });

  let total = 0;
  for (const { geo } of prepared) total += geo.getAttribute('position').count;

  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const uv1 = new Float32Array(total * 2);
  const color = new Float32Array(total * 3);

  let offset = 0;
  for (const { geo, color: tint } of prepared) {
    const count = geo.getAttribute('position').count;
    position.set(geo.getAttribute('position').array as ArrayLike<number>, offset * 3);
    normal.set(geo.getAttribute('normal').array as ArrayLike<number>, offset * 3);
    uv.set(geo.getAttribute('uv').array as ArrayLike<number>, offset * 2);
    uv1.set(geo.getAttribute('uv1').array as ArrayLike<number>, offset * 2);
    const src = geo.getAttribute('color').array as ArrayLike<number>;
    if (tint) {
      for (let i = 0; i < count; i++) {
        color[(offset + i) * 3] = src[i * 3] * tint.r;
        color[(offset + i) * 3 + 1] = src[i * 3 + 1] * tint.g;
        color[(offset + i) * 3 + 2] = src[i * 3 + 2] * tint.b;
      }
    } else {
      color.set(src, offset * 3);
    }
    offset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/**
 * Collects level geometry per material slot and merges it into one mesh per
 * slot, which keeps a full map comfortably under a few hundred draw calls.
 */
/**
 * An object that keeps its own mesh instead of being merged into the level.
 *
 * A merged mesh is one draw call for the whole room, which is what keeps the
 * scene cheap. An object the ghost can pick up and throw cannot be part of
 * it, so it keeps a mesh of its own and is moved by hand.
 */
export interface LooseObject {
  /** The name the object is found by in the scene. */
  name: string;
  /** The pieces the object is made of, in the object's own space. */
  parts: { slot: MatSlot; geo: THREE.BufferGeometry; color?: THREE.Color }[];
  position: THREE.Vector3;
  rotY: number;
  scale: number;
}

export class GeoBuilder {
  private readonly buckets = new Map<MatSlot, GeoItem[]>();
  private readonly loose: LooseObject[] = [];
  readonly colliders: BoxCollider[] = [];

  /** Adds geometry that is already positioned in world space. */
  add(slot: MatSlot, geo: THREE.BufferGeometry, color?: THREE.Color): void {
    const list = this.buckets.get(slot);
    if (list) list.push({ geo, color });
    else this.buckets.set(slot, [{ geo, color }]);
  }

  /** Adds an object that keeps its own mesh and can be moved later. */
  addLoose(obj: LooseObject): void {
    this.loose.push(obj);
  }

  addCollider(collider: BoxCollider): void {
    this.colliders.push(collider);
  }

  /** Merges every bucket and parents the resulting meshes to `target`. */
  build(lib: MaterialLibrary, target: THREE.Group): void {
    for (const obj of this.loose) {
      const group = new THREE.Group();
      group.name = obj.name;
      group.position.copy(obj.position);
      group.rotation.y = obj.rotY;
      group.scale.setScalar(obj.scale);
      const bySlot = new Map<MatSlot, GeoItem[]>();
      for (const part of obj.parts) {
        const item = { geo: part.geo, color: part.color };
        const list = bySlot.get(part.slot);
        if (list) list.push(item);
        else bySlot.set(part.slot, [item]);
      }
      for (const [slot, items] of bySlot) {
        const mesh = new THREE.Mesh(mergeWorldGeometries(items), lib.get(slot));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      target.add(group);
    }
    this.loose.length = 0;

    for (const [slot, items] of this.buckets) {
      if (items.length === 0) continue;
      const merged = mergeWorldGeometries(items);
      const mesh = new THREE.Mesh(merged, lib.get(slot));
      mesh.name = `level:${slot}`;
      mesh.castShadow =
        slot !== 'ceiling' &&
        slot !== 'floorWood' &&
        slot !== 'floorTile' &&
        slot !== 'floorCarpet' &&
        slot !== 'floorConcrete';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      target.add(mesh);
    }
    this.buckets.clear();
  }
}
