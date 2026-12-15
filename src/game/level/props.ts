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
import type { BoxCollider } from '../data/schema';
import type { MatSlot } from './materials';
import { ensureUv1, type MaterialLibrary } from './materials';
import type { SurfaceKind } from './types';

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

  face([1, 0, 0], [hw, -hh, hd], [hw, hh, -hd], [hw, hh, hd], [hw, -hh, -hd]);
  face([-1, 0, 0], [-hw, -hh, -hd], [-hw, hh, hd], [-hw, hh, -hd], [-hw, -hh, hd]);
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
    bevelSegments: 2,
    curveSegments: 3,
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
  const geo = new THREE.PlaneGeometry(w, h, Math.max(10, folds * 6), 4);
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
          8,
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
  // Books — small blocks with a bit of colour variation so the shelf does not read as a slab.
  const palette = [0x7a3b32, 0x3d5568, 0x5b5a3a, 0x6b4a6e, 0x8a6a34, 0x3f6350];
  let seed = 1;
  for (const shelfY of shelfYs.slice(0, 4)) {
    let bx = -w / 2 + 0.07;
    let i = 0;
    while (bx < w / 2 - 0.12) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const bw = 0.028 + (seed % 17) * 0.0026;
      const bh = 0.24 + ((seed >> 5) % 9) * 0.014;
      const col = new THREE.Color(palette[(seed >> 9) % palette.length]);
      p.push(
        boxPart(
          'paper',
          bw,
          bh,
          d - 0.09,
          bx + bw / 2,
          shelfY + bh / 2 + 0.018,
          0.01,
          0,
          col,
        ),
      );
      bx += bw + 0.004;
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
  p.push(boxPart('trim', 0.07, 0.26, 2.06, -0.785, 0.31, 0, 0, C.wood));
  p.push(boxPart('trim', 0.07, 0.26, 2.06, 0.785, 0.31, 0, 0, C.wood));
  p.push(boxPart('trim', 1.64, 0.26, 0.07, 0, 0.31, 1.0, 0, C.wood));
  p.push(boxPart('trim', 1.72, 0.74, 0.08, 0, 0.59, -1.07, 0, C.woodDark));
  p.push(rboxPart('fabric', 1.46, 0.46, 0.05, 0.02, 0, 0.62, -1.01, 0, C.fabric));
  p.push(rboxPart('fabric', 1.47, 0.24, 1.96, 0.06, 0, 0.53, 0, 0, C.paper));
  p.push(rboxPart('fabric', 1.54, 0.16, 1.3, 0.06, 0, 0.71, 0.32, 0, C.fabric));
  p.push(rboxPart('fabric', 1.54, 0.07, 0.26, 0.03, 0, 0.755, -0.32, 0, C.paper));
  p.push(rboxPart('fabric', 0.6, 0.15, 0.34, 0.07, -0.34, 0.72, -0.76, 0, C.paper));
  p.push(rboxPart('fabric', 0.6, 0.15, 0.34, 0.07, 0.34, 0.72, -0.76, 0, C.paper));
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
  p.push(rboxPart('ceramic', w, 0.08, d, 0.02, 0, 0.04, 0, 0, C.ceramic));
  p.push(rboxPart('ceramic', 0.08, h, d, 0.03, -w / 2 + 0.04, h / 2, 0, 0, C.ceramic));
  p.push(rboxPart('ceramic', 0.08, h, d, 0.03, w / 2 - 0.04, h / 2, 0, 0, C.ceramic));
  p.push(
    rboxPart('ceramic', w - 0.16, h, 0.08, 0.03, 0, h / 2, -d / 2 + 0.04, 0, C.ceramic),
  );
  p.push(
    rboxPart(
      'ceramic',
      w - 0.16,
      h * 0.55,
      0.08,
      0.03,
      0,
      h * 0.28,
      d / 2 - 0.04,
      0,
      C.ceramic,
    ),
  );
  p.push(cylPart('metal', 0.018, 0.018, 0.22, 8, -w / 2 + 0.22, h + 0.08, 0));
  p.push(
    cylPart(
      'metal',
      0.015,
      0.015,
      0.12,
      8,
      -w / 2 + 0.22,
      h + 0.16,
      0.06,
      Math.PI / 2,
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
  const geo = new THREE.SphereGeometry(0.13, 8, 6);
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
      16,
      0,
      0,
      0,
      C.stone,
    ),
  );
  p.push(cylPart('cardboard', 0.23, 0.23, 0.03, 14, 0, 0.4, 0, 0, 0, 0, C.soil));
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
  // A painting, not a white card. The canvas is dim and warm, so the torch
  // does not blow it out into a bright rectangle in the middle of the wall.
  p.push(
    rboxPart(
      'paper',
      w - 0.07,
      h - 0.07,
      0.02,
      0.004,
      0,
      0,
      0.012,
      0,
      new THREE.Color(0x6a6152),
    ),
  );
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
  p.push(spherePart('emissiveWarm', 0.05, 0, 0, 0, 10, new THREE.Color(0xfff0c4)));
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
      18,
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
      16,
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
      14,
      0,
      0,
      0,
      new THREE.Color(0x6f8a4a),
    ),
  );
  p.push(cylPart('metalDark', 0.016, 0.016, 0.02, 10, 0, 0.29, 0, 0, 0, 0, C.metal));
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
      18,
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
  bottle: bottleModel,
  can: canModel,
  plate: plateModel,
  crate: crateModel,
  workbench: workbenchModel,
  bench: benchModel,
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
}

export interface RoomLayoutCtx {
  /** Room width along X. */
  w: number;
  /** Room depth along Z. */
  d: number;
  rng: Rng;
  /** 0..1 prop density multiplier. */
  density: number;
}

export interface RoomArchetype {
  name: string;
  surface: SurfaceKind;
  layout: (ctx: RoomLayoutCtx) => PropBlueprint[];
}

const lampY = CEIL_HEIGHT - 0.55;

function lamp(x: number, z: number): PropBlueprint {
  return { kind: 'ceiling_lamp', x, z, rotY: 0, y: lampY };
}

/** Keeps a blueprint inside the room (used by the generator as a final clamp). */
export const ROOM_ARCHETYPES: Record<string, RoomArchetype> = {
  foyer: {
    name: 'Foyer',
    surface: 'tile',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'rug', x: 0, z: 0.3, rotY: 0 });
      out.push({ kind: 'dresser', x: -w / 2 + 0.35, z: -d / 2 + 0.3, rotY: 0 });
      out.push({
        kind: 'picture',
        x: -w / 2 + 0.35,
        z: -d / 2 + 0.07,
        rotY: 0,
        y: 1.65,
      });
      out.push({
        kind: 'candles',
        x: -w / 2 + 0.35,
        z: -d / 2 + 0.3,
        rotY: 0,
        y: 0.84,
      });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.45,
        z: -d / 2 + 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.45,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  hallway: {
    name: 'Hallway',
    surface: 'wood',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'rug', x: 0, z: 0, rotY: 0, scale: 0.6 });
      out.push({ kind: 'picture', x: 0, z: -d / 2 + 0.06, rotY: 0, y: 1.6 });
      out.push({ kind: 'picture', x: 0, z: d / 2 - 0.06, rotY: Math.PI, y: 1.6 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.4,
        z: -d / 2 + 0.45,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  living_room: {
    name: 'Living Room',
    surface: 'carpet',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'rug', x: 0, z: 0.35, rotY: 0, scale: 1.15 });
      out.push({ kind: 'sofa', x: 0, z: -d / 2 + 0.55, rotY: 0 });
      out.push({ kind: 'coffee_table', x: 0, z: -d / 2 + 1.55, rotY: 0 });
      out.push({
        kind: 'armchair',
        x: -w / 2 + 0.65,
        z: 0.5,
        rotY: Math.PI / 2 + 0.35,
      });
      out.push({ kind: 'television', x: w / 2 - 0.22, z: 0.1, rotY: -Math.PI / 2 });
      out.push({
        kind: 'bookshelf',
        x: -w / 2 + 0.22,
        z: d / 2 - 0.6,
        rotY: Math.PI / 2,
      });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  dining_room: {
    name: 'Dining Room',
    surface: 'wood',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'dining_table', x: 0, z: 0, rotY: 0 });
      const seats = 6;
      for (let i = 0; i < seats; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const idx = Math.floor(i / 2);
        out.push({
          kind: 'chair',
          x: side * 0.68,
          z: -0.62 + idx * 0.62,
          rotY: side > 0 ? Math.PI : 0,
        });
      }
      out.push({ kind: 'dresser', x: -w / 2 + 0.32, z: -d / 2 + 0.3, rotY: 0 });
      out.push({ kind: 'plate', x: -0.3, z: -0.12, rotY: rng.float(0, 6.28), y: 0.76 });
      out.push({ kind: 'plate', x: 0.34, z: 0.16, rotY: rng.float(0, 6.28), y: 0.76 });
      out.push({ kind: 'candles', x: 0, z: 0, rotY: 0, y: 0.76 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.45,
        z: d / 2 - 0.45,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  kitchen: {
    name: 'Kitchen',
    surface: 'tile',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'sink', x: -w / 2 + 0.45, z: -d / 2 + 0.35, rotY: 0 });
      out.push({ kind: 'stove', x: 0, z: -d / 2 + 0.35, rotY: 0 });
      out.push({ kind: 'fridge', x: w / 2 - 0.4, z: -d / 2 + 0.38, rotY: 0 });
      out.push({ kind: 'dresser', x: w / 2 - 0.3, z: d / 2 - 0.3, rotY: Math.PI });
      out.push({ kind: 'dining_table', x: -w / 4, z: d / 4, rotY: 0, scale: 0.66 });
      out.push({ kind: 'chair', x: -w / 4 - 0.52, z: d / 4, rotY: Math.PI / 2 });
      out.push({ kind: 'chair', x: -w / 4 + 0.52, z: d / 4, rotY: -Math.PI / 2 });
      out.push({ kind: 'can', x: w / 4, z: -d / 2 + 0.3, rotY: 0, y: 0.94 });
      out.push({
        kind: 'plate',
        x: -w / 4,
        z: d / 4,
        rotY: rng.float(0, 6.28),
        y: 0.51,
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  bedroom: {
    name: 'Bedroom',
    surface: 'wood',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'bed', x: 0, z: -d / 2 + 1.15, rotY: 0 });
      out.push({ kind: 'nightstand', x: -1.05, z: -d / 2 + 0.3, rotY: 0 });
      out.push({ kind: 'nightstand', x: 1.05, z: -d / 2 + 0.3, rotY: 0 });
      out.push({ kind: 'candles', x: -1.05, z: -d / 2 + 0.3, rotY: 0, y: 0.58 });
      out.push({ kind: 'wardrobe', x: w / 2 - 0.35, z: d / 4, rotY: -Math.PI / 2 });
      out.push({ kind: 'dresser', x: -w / 2 + 0.3, z: d / 2 - 0.3, rotY: Math.PI });
      out.push({ kind: 'rug', x: 0, z: d / 2 - 0.9, rotY: 0, scale: 0.8 });
      out.push({ kind: 'picture', x: 0, z: -d / 2 + 0.06, rotY: 0, y: 1.9 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.5,
        z: d / 2 - 0.45,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  bathroom: {
    name: 'Bathroom',
    surface: 'tile',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'bathtub', x: 0, z: -d / 2 + 0.45, rotY: 0 });
      out.push({ kind: 'toilet', x: w / 2 - 0.5, z: -d / 2 + 0.5, rotY: Math.PI });
      out.push({ kind: 'sink_basin', x: -w / 2 + 0.4, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'shower', x: w / 2 - 0.55, z: d / 2 - 0.55, rotY: Math.PI });
      out.push({ kind: 'picture', x: -w / 2 + 0.06, z: 0, rotY: Math.PI / 2, y: 1.55 });
      out.push({ kind: 'candles', x: -w / 2 + 0.4, z: 0, rotY: 0, y: 0.9 });
      out.push({ kind: 'rug', x: -w / 2 + 0.4, z: 0.8, rotY: 0, scale: 0.45 });
      if (rng.bool(0.4))
        out.push({ kind: 'bottle', x: w / 2 - 0.5, z: -d / 2 + 0.5, rotY: 0, y: 0.9 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  study: {
    name: 'Study',
    surface: 'wood',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'desk', x: -w / 2 + 0.55, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'chair', x: -w / 2 + 1.25, z: 0, rotY: -Math.PI / 2 });
      out.push({
        kind: 'bookshelf',
        x: w / 2 - 0.2,
        z: -d / 2 + 0.4,
        rotY: -Math.PI / 2,
      });
      out.push({
        kind: 'bookshelf',
        x: w / 2 - 0.2,
        z: d / 2 - 0.4,
        rotY: -Math.PI / 2,
      });
      out.push({ kind: 'armchair', x: w / 4, z: d / 4, rotY: Math.PI * 0.75 });
      out.push({ kind: 'coffee_table', x: w / 4 - 0.7, z: d / 4 - 0.3, rotY: 0.2 });
      out.push({ kind: 'rug', x: w / 4, z: d / 4, rotY: 0, scale: 0.75 });
      out.push({
        kind: 'plant',
        x: -w / 2 + 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  library: {
    name: 'Library',
    surface: 'carpet',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({
        kind: 'bookshelf',
        x: -w / 2 + 0.2,
        z: -d / 2 + 0.5,
        rotY: Math.PI / 2,
      });
      out.push({
        kind: 'bookshelf',
        x: -w / 2 + 0.2,
        z: d / 2 - 0.5,
        rotY: Math.PI / 2,
      });
      out.push({ kind: 'bookshelf', x: w / 2 - 0.2, z: 0, rotY: -Math.PI / 2 });
      out.push({ kind: 'armchair', x: -0.6, z: 0, rotY: Math.PI * 0.25 });
      out.push({ kind: 'armchair', x: 0.6, z: 0, rotY: -Math.PI * 0.75 });
      out.push({ kind: 'coffee_table', x: 0, z: 0, rotY: 0 });
      out.push({ kind: 'rug', x: 0, z: 0, rotY: 0, scale: 0.9 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.45,
        z: -d / 2 + 0.45,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  office: {
    name: 'Office',
    surface: 'carpet',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'desk', x: 0, z: -d / 2 + 0.5, rotY: 0 });
      out.push({ kind: 'chair', x: 0, z: -d / 2 + 1.25, rotY: Math.PI });
      out.push({ kind: 'bookshelf', x: -w / 2 + 0.2, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'dresser', x: w / 2 - 0.3, z: 0, rotY: -Math.PI / 2 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  garage: {
    name: 'Garage',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'workbench', x: -w / 2 + 0.5, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'shelf', x: w / 2 - 0.25, z: -d / 2 + 0.4, rotY: -Math.PI / 2 });
      out.push({ kind: 'crate', x: w / 4, z: d / 2 - 0.6, rotY: rng.float(0, 1.57) });
      out.push({
        kind: 'crate',
        x: w / 4 + 0.7,
        z: d / 2 - 0.6,
        rotY: rng.float(0, 1.57),
      });
      out.push({ kind: 'ball', x: -w / 4, z: d / 2 - 0.5, rotY: 0 });
      out.push({ kind: 'can', x: w / 4 + 0.2, z: d / 2 - 0.9, rotY: 0 });
      out.push({ kind: 'bottle', x: w / 4 + 0.36, z: d / 2 - 0.9, rotY: 0 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  basement: {
    name: 'Basement',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'shelf', x: -w / 2 + 0.25, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'crate', x: w / 4, z: -d / 2 + 0.6, rotY: rng.float(0, 1.57) });
      out.push({
        kind: 'crate',
        x: w / 4 + 0.75,
        z: -d / 2 + 0.6,
        rotY: rng.float(0, 1.57),
      });
      out.push({ kind: 'crate', x: w / 4, z: -d / 2 + 1.35, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'urn', x: -w / 2 + 0.7, z: d / 2 - 0.7, rotY: 0 });
      out.push({ kind: 'bone', x: 0.2, z: d / 2 - 0.4, rotY: rng.float(0, 6.28) });
      out.push({ kind: 'bottle', x: -w / 2 + 0.5, z: d / 2 - 0.3, rotY: 0 });
      out.push({ kind: 'can', x: -w / 2 + 0.7, z: d / 2 - 0.35, rotY: 0 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  utility: {
    name: 'Utility Room',
    surface: 'tile',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'washer', x: -w / 2 + 0.4, z: -d / 2 + 0.4, rotY: 0 });
      out.push({ kind: 'sink', x: w / 2 - 0.5, z: -d / 2 + 0.35, rotY: 0 });
      out.push({ kind: 'shelf', x: w / 2 - 0.25, z: d / 2 - 0.4, rotY: -Math.PI / 2 });
      out.push({ kind: 'crate', x: -w / 4, z: d / 2 - 0.5, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'bottle', x: w / 2 - 0.4, z: -d / 2 + 0.35, rotY: 0, y: 0.92 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  workshop: {
    name: 'Workshop',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'workbench', x: 0, z: -d / 2 + 0.45, rotY: 0 });
      out.push({ kind: 'shelf', x: -w / 2 + 0.25, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'crate', x: w / 3, z: d / 2 - 0.6, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'can', x: -w / 4, z: d / 2 - 0.4, rotY: 0 });
      out.push({ kind: 'can', x: -w / 4 + 0.2, z: d / 2 - 0.45, rotY: 0 });
      out.push({ kind: 'bottle', x: w / 3 + 0.4, z: d / 2 - 0.4, rotY: 0 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  classroom: {
    name: 'Classroom',
    surface: 'tile',
    layout: ({ w, d }) => {
      const out: PropBlueprint[] = [];
      const cols = Math.max(2, Math.floor(w / 2.2));
      const rows = Math.max(2, Math.floor(d / 2.4));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = -w / 2 + 1.1 + c * ((w - 2.2) / Math.max(1, cols - 1));
          const z = -d / 2 + 1.2 + r * ((d - 2.4) / Math.max(1, rows - 1));
          out.push({ kind: 'desk', x, z, rotY: 0, scale: 0.82 });
          out.push({ kind: 'chair', x, z: z + 0.65, rotY: Math.PI, scale: 0.92 });
        }
      }
      out.push({
        kind: 'picture',
        x: 0,
        z: -d / 2 + 0.06,
        rotY: 0,
        y: 1.75,
        scale: 1.8,
      });
      out.push({
        kind: 'bookshelf',
        x: w / 2 - 0.2,
        z: d / 2 - 0.4,
        rotY: -Math.PI / 2,
      });
      out.push(lamp(0, 0));
      out.push(lamp(-w / 3, d / 3));
      return out;
    },
  },
  cell: {
    name: 'Cell',
    surface: 'concrete',
    layout: ({ w, d }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'bed', x: 0, z: -d / 2 + 1.0, rotY: 0, scale: 0.85 });
      out.push({ kind: 'toilet', x: w / 2 - 0.4, z: d / 2 - 0.45, rotY: Math.PI });
      out.push({
        kind: 'sink_basin',
        x: -w / 2 + 0.35,
        z: d / 2 - 0.4,
        rotY: Math.PI / 2,
      });
      out.push({
        kind: 'shelf',
        x: w / 2 - 0.2,
        z: -d / 2 + 0.4,
        rotY: -Math.PI / 2,
        scale: 0.8,
      });
      out.push({ kind: 'picture', x: 0, z: -d / 2 + 0.06, rotY: 0, y: 1.7 });
      return out;
    },
  },
  warehouse: {
    name: 'Warehouse',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      for (let i = 0; i < 2; i++) {
        out.push({
          kind: 'shelf',
          x: -w / 4 + i * (w / 2),
          z: -d / 2 + 0.3,
          rotY: 0,
          scale: 0.9,
        });
        out.push({
          kind: 'shelf',
          x: -w / 4 + i * (w / 2),
          z: d / 2 - 0.3,
          rotY: 0,
          scale: 0.9,
        });
      }
      for (let i = 0; i < 4; i++) {
        out.push({
          kind: 'crate',
          x: -w / 3 + (i % 2) * 0.8,
          z: -d / 4 + Math.floor(i / 2) * 0.8,
          rotY: rng.float(0, 1.57),
        });
      }
      out.push(lamp(0, 0));
      return out;
    },
  },
  lobby: {
    name: 'Lobby',
    surface: 'tile',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'sofa', x: -w / 4, z: -d / 2 + 0.55, rotY: 0 });
      out.push({ kind: 'armchair', x: w / 4, z: -d / 2 + 0.6, rotY: 0 });
      out.push({ kind: 'coffee_table', x: 0, z: -d / 2 + 1.5, rotY: 0 });
      out.push({ kind: 'rug', x: 0, z: -d / 2 + 1.5, rotY: 0 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push({
        kind: 'plant',
        x: -w / 2 + 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push({ kind: 'picture', x: 0, z: d / 2 - 0.07, rotY: Math.PI, y: 1.7 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  restaurant: {
    name: 'Restaurant',
    surface: 'tile',
    layout: ({ w, d }) => {
      const out: PropBlueprint[] = [];
      for (let i = 0; i < 2; i++) {
        const z = -d / 4 + i * (d / 2);
        out.push({ kind: 'dining_table', x: -w / 4, z, rotY: 0, scale: 0.85 });
        out.push({ kind: 'chair', x: -w / 4 - 0.6, z, rotY: Math.PI / 2 });
        out.push({ kind: 'chair', x: -w / 4 + 0.6, z, rotY: -Math.PI / 2 });
      }
      out.push({ kind: 'dresser', x: w / 2 - 0.3, z: 0, rotY: -Math.PI / 2 });
      out.push(lamp(-w / 4, -d / 4));
      out.push(lamp(-w / 4, d / 4));
      return out;
    },
  },
  nursery: {
    name: 'Nursery',
    surface: 'carpet',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'crib', x: -w / 4, z: -d / 4, rotY: 0 });
      out.push({
        kind: 'dresser',
        x: w / 2 - 0.3,
        z: -d / 2 + 0.3,
        rotY: -Math.PI / 2,
      });
      out.push({ kind: 'rug', x: 0, z: d / 4, rotY: 0, scale: 0.8 });
      out.push({ kind: 'chair', x: -w / 4 + 0.7, z: -d / 4 + 0.6, rotY: 0.5 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.45,
        z: d / 2 - 0.45,
        rotY: rng.float(0, 6.28),
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  shower_room: {
    name: 'Shower Room',
    surface: 'tile',
    layout: ({ w, d }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'shower', x: -w / 2 + 0.55, z: -d / 2 + 0.55, rotY: 0 });
      out.push({ kind: 'shower', x: w / 2 - 0.55, z: -d / 2 + 0.55, rotY: 0 });
      out.push({ kind: 'toilet', x: w / 2 - 0.45, z: d / 2 - 0.45, rotY: Math.PI });
      out.push({
        kind: 'sink_basin',
        x: -w / 2 + 0.4,
        z: d / 2 - 0.4,
        rotY: Math.PI / 2,
      });
      out.push(lamp(0, 0));
      return out;
    },
  },
  gym: {
    name: 'Gym',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'bench', x: -w / 4, z: -d / 5, rotY: 0 });
      out.push({ kind: 'ball', x: w / 4, z: d / 4, rotY: 0 });
      out.push({ kind: 'ball', x: w / 4, z: -d / 4, rotY: 0 });
      out.push({ kind: 'shelf', x: -w / 2 + 0.25, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'crate', x: w / 3, z: d / 3, rotY: rng.float(0, 1.57) });
      out.push(lamp(0, 0));
      return out;
    },
  },
  balcony: {
    name: 'Balcony',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'chair', x: -w / 4, z: 0, rotY: 0.4 });
      out.push({ kind: 'rug', x: -w / 4, z: 0, rotY: 0, scale: 0.6 });
      out.push({
        kind: 'plant',
        x: w / 2 - 0.5,
        z: d / 2 - 0.5,
        rotY: rng.float(0, 6.28),
      });
      out.push({ kind: 'crate', x: w / 3, z: -d / 3, rotY: rng.float(0, 1.57) });
      return out;
    },
  },
  shrine: {
    name: 'Shrine',
    surface: 'tile',
    layout: ({ w, d }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'urn', x: 0, z: -d / 2 + 0.6, rotY: 0 });
      out.push({ kind: 'candles', x: -0.5, z: -d / 2 + 0.4, rotY: 0 });
      out.push({ kind: 'candles', x: 0.5, z: -d / 2 + 0.4, rotY: 0 });
      out.push({ kind: 'picture', x: 0, z: -d / 2 + 0.06, rotY: 0, y: 1.8 });
      out.push(lamp(0, 0));
      return out;
    },
  },
  storage: {
    name: 'Storage',
    surface: 'concrete',
    layout: ({ w, d, rng }) => {
      const out: PropBlueprint[] = [];
      out.push({ kind: 'shelf', x: -w / 2 + 0.25, z: 0, rotY: Math.PI / 2 });
      out.push({ kind: 'crate', x: 0, z: 0, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'crate', x: 0.7, z: 0.1, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'crate', x: 0.35, z: 0.75, rotY: rng.float(0, 1.57) });
      out.push({ kind: 'urn', x: w / 2 - 0.5, z: d / 2 - 0.5, rotY: 0 });
      out.push(lamp(0, 0));
      return out;
    },
  },
};

/** Generic fallback layout for room types outside the known vocabulary. */
export const FALLBACK_ARCHETYPE: RoomArchetype = {
  name: 'Room',
  surface: 'wood',
  layout: ({ w, d, rng }) => {
    const out: PropBlueprint[] = [];
    out.push({ kind: 'dresser', x: -w / 2 + 0.3, z: -d / 2 + 0.3, rotY: 0 });
    out.push({
      kind: 'bookshelf',
      x: w / 2 - 0.2,
      z: -d / 2 + 0.4,
      rotY: -Math.PI / 2,
    });
    out.push({ kind: 'crate', x: w / 4, z: d / 4, rotY: rng.float(0, 1.57) });
    out.push({
      kind: 'plant',
      x: w / 2 - 0.5,
      z: d / 2 - 0.5,
      rotY: rng.float(0, 6.28),
    });
    out.push(lamp(0, 0));
    return out;
  },
};

/** Looks up a room archetype, falling back to a generic layout. */
export function getArchetype(type: string): RoomArchetype {
  return ROOM_ARCHETYPES[type] ?? FALLBACK_ARCHETYPE;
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
      for (const part of obj.parts) {
        const mesh = new THREE.Mesh(
          mergeWorldGeometries([{ geo: part.geo, color: part.color }]),
          lib.get(part.slot),
        );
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
