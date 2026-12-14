/**
 * Doors, door frames, windows and staircases.
 *
 * Openings are cut into the wall runs by the planner; this module turns each
 * opening into real geometry (a frame, a leaf, glass) and records the interactive
 * DoorDef the physics and net layers need.
 */

import * as THREE from 'three';
import type { Vec3 } from '../../core/types';
import type { Rng } from '../../core/rng';
import type { DoorDef } from '../data/schema';
import type { OpeningSpec, StairPlan } from './types';
import { GeoBuilder, boxGeometry } from './props';
import { CELL, FLOOR_HEIGHT, STAIR_STEPS, WALL_THICKNESS } from './rooms';

export interface OpeningPlacement {
  /** Centre of the opening at floor level (world space). */
  centre: Vec3;
  /** Wall rotation: 0 = the wall runs along X, PI/2 = the wall runs along Z. */
  rotY: number;
  width: number;
  height: number;
  sill: number;
  kind: 'door' | 'window' | 'arch';
  id: string;
  /** Floor level of the opening. */
  baseY: number;
}

/** Places a box in the local frame of a wall that is rotated by `rotY` about Y. */
function localBox(
  slot: 'trim' | 'door' | 'glass' | 'metal' | 'metalDark',
  w: number,
  h: number,
  d: number,
  lx: number,
  ly: number,
  lz: number,
  rotY: number,
  centre: Vec3,
  baseY: number,
): THREE.BufferGeometry {
  const geo = boxGeometry(w, h, d);
  geo.rotateY(rotY);
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  // Local X axis maps to (cos, 0, -sin); local Z axis maps to (sin, 0, cos).
  geo.translate(
    centre.x + lx * cos + lz * sin,
    baseY + ly,
    centre.z - lx * sin + lz * cos,
  );
  return geo;
}

/** Builds the door frame, the leaf and the DoorDef for one doorway. */
export function buildDoor(
  geo: GeoBuilder,
  placement: OpeningPlacement,
  rng: Rng,
): DoorDef {
  const { centre, rotY, width, height, baseY } = placement;
  const frameT = WALL_THICKNESS + 0.05;
  const jamb = 0.085;

  // Frame.
  geo.add(
    'trim',
    localBox(
      'trim',
      jamb,
      height,
      frameT,
      -width / 2 + jamb / 2,
      height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox(
      'trim',
      jamb,
      height,
      frameT,
      width / 2 - jamb / 2,
      height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox('trim', width, jamb, frameT, 0, height - jamb / 2, 0, rotY, centre, baseY),
  );

  // Leaf, hinged on the left jamb and standing slightly open.
  const leafW = width - jamb * 2 - 0.01;
  const leafH = height - jamb - 0.02;
  const theta = rng.float(0.22, 1.15);
  const hinge = -width / 2 + jamb;
  const leaf = boxGeometry(leafW, leafH, 0.045);
  leaf.translate(leafW / 2, leafH / 2, 0);
  leaf.rotateY(theta);
  leaf.rotateY(rotY);
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  leaf.translate(centre.x + hinge * cos, baseY + 0.01, centre.z - hinge * sin);
  geo.add('door', leaf);

  // Panelled detail so the leaf does not read as a slab.
  const panelW = leafW - 0.16;
  const panelH = leafH * 0.36;
  for (const py of [leafH * 0.3, leafH * 0.68]) {
    const panel = boxGeometry(panelW, panelH, 0.012);
    panel.translate(leafW / 2, py, 0);
    panel.rotateY(theta);
    panel.rotateY(rotY);
    panel.translate(centre.x + hinge * cos, baseY + 0.01, centre.z - hinge * sin);
    // The panels are a shade darker than the leaf, or the door reads as a
    // flat slab of paint with no joinery on it.
    geo.add('door', panel, new THREE.Color(0x8a8a8a));
  }

  // Handle.
  const handle = new THREE.CylinderGeometry(0.016, 0.016, 0.11, 8);
  handle.rotateX(Math.PI / 2);
  handle.translate(leafW - 0.07, leafH * 0.45, 0.05);
  handle.rotateY(theta);
  handle.rotateY(rotY);
  handle.translate(centre.x + hinge * cos, baseY + 0.01, centre.z - hinge * sin);
  geo.add('metal', handle);

  return {
    id: placement.id,
    pos: { x: centre.x, y: baseY, z: centre.z },
    rotY,
    width,
    height,
    open: rng.bool(0.55),
    locked: false,
  };
}

/** Builds a window frame, glass and sill. The glass gets a collider. */
export function buildWindow(geo: GeoBuilder, placement: OpeningPlacement): void {
  const { centre, rotY, width, height, sill, baseY } = placement;
  const frameT = WALL_THICKNESS + 0.06;
  const bar = 0.055;

  geo.add(
    'trim',
    localBox('trim', width, bar, frameT, 0, sill + bar / 2, 0, rotY, centre, baseY),
  );
  geo.add(
    'trim',
    localBox(
      'trim',
      width,
      bar,
      frameT,
      0,
      sill + height - bar / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox(
      'trim',
      bar,
      height,
      frameT,
      -width / 2 + bar / 2,
      sill + height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox(
      'trim',
      bar,
      height,
      frameT,
      width / 2 - bar / 2,
      sill + height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  // Central mullion.
  geo.add(
    'trim',
    localBox(
      'trim',
      0.035,
      height - bar * 2,
      frameT * 0.7,
      0,
      sill + height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );

  // Glass.
  const glass = localBox(
    'glass',
    width - bar * 2,
    height - bar * 2,
    0.016,
    0,
    sill + height / 2,
    0,
    rotY,
    centre,
    baseY,
  );
  geo.add('glass', glass);

  // Interior sill board.
  geo.add(
    'trim',
    localBox('trim', width + 0.12, 0.05, 0.2, 0, sill - 0.025, 0, rotY, centre, baseY),
  );

  // The glass stops the player walking through the opening.
  geo.addCollider({
    pos: { x: centre.x, y: baseY + sill + height / 2, z: centre.z },
    half: {
      x: Math.abs(Math.cos(rotY)) * (width / 2) + 0.02,
      y: height / 2,
      z: Math.abs(Math.sin(rotY)) * (width / 2) + 0.02,
    },
    rotY,
    surface: 'metal',
    occludes: false,
  });
}

export interface StairGeometry {
  /** Landing centre on the lower floor. */
  bottom: Vec3;
  /** Landing centre on the upper floor. */
  top: Vec3;
  /** Points sampled along the flight, bottom to top. */
  flight: Vec3[];
}

/**
 * Builds a staircase: treads, risers, a handrail and the landing slabs.
 * The treads are solid blocks so the physics engine gets a proper stepped
 * collider (BoxCollider cannot express a pitched box).
 */
export function buildStaircase(
  geo: GeoBuilder,
  stair: StairPlan,
  rng: Rng,
): StairGeometry {
  const x0 = stair.gx * CELL;
  const x1 = (stair.gx + stair.cellsX) * CELL;
  const z0 = stair.gz * CELL;
  const z1 = (stair.gz + stair.cellsZ) * CELL;
  const width = x1 - x0;
  const cx = (x0 + x1) / 2;

  const bottomY = stair.fromFloor * FLOOR_HEIGHT;
  const topY = stair.toFloor * FLOOR_HEIGHT;

  const landingDepth = CELL;
  const flightStart = z0 + landingDepth;
  const flightEnd = z1 - landingDepth;
  const run = flightEnd - flightStart;
  const going = run / STAIR_STEPS;
  const rise = FLOOR_HEIGHT / STAIR_STEPS;
  const treadWidth = width - WALL_THICKNESS * 2 - 0.04;

  // Treads and risers.
  for (let i = 0; i < STAIR_STEPS; i++) {
    const z = flightStart + i * going;
    const h = (i + 1) * rise;
    const tread = boxGeometry(treadWidth, h, going);
    tread.translate(cx, bottomY + h / 2, z + going / 2);
    geo.add('floorWood', tread);
    geo.addCollider({
      pos: { x: cx, y: bottomY + h / 2, z: z + going / 2 },
      half: { x: treadWidth / 2, y: h / 2, z: going / 2 },
      rotY: 0,
      surface: 'wood',
    });
  }

  // Handrail on both sides.
  const slope = Math.atan2(FLOOR_HEIGHT, run);
  for (const side of [-1, 1]) {
    const rail = boxGeometry(0.07, 0.07, Math.hypot(run, FLOOR_HEIGHT));
    rail.rotateX(-slope);
    rail.translate(
      cx + side * (treadWidth / 2 - 0.05),
      bottomY + FLOOR_HEIGHT / 2 + 0.95,
      (flightStart + flightEnd) / 2,
    );
    geo.add('trim', rail);
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      const z = flightStart + t * run;
      const post = boxGeometry(0.05, 0.95, 0.05);
      post.translate(
        cx + side * (treadWidth / 2 - 0.05),
        bottomY + t * FLOOR_HEIGHT + 0.47,
        z,
      );
      geo.add('trim', post);
    }
  }

  // Landing slabs: the whole shaft at the bottom, the top landing on the upper floor.
  const bottomSlab = boxGeometry(width, 0.2, z1 - z0);
  bottomSlab.translate(cx, bottomY - 0.1, (z0 + z1) / 2);
  geo.add('floorConcrete', bottomSlab);
  geo.addCollider({
    pos: { x: cx, y: bottomY - 0.1, z: (z0 + z1) / 2 },
    half: { x: width / 2, y: 0.1, z: (z1 - z0) / 2 },
    rotY: 0,
    surface: 'concrete',
  });

  const topSlab = boxGeometry(width, 0.2, landingDepth);
  topSlab.translate(cx, topY - 0.1, z1 - landingDepth / 2);
  geo.add('floorConcrete', topSlab);
  geo.addCollider({
    pos: { x: cx, y: topY - 0.1, z: z1 - landingDepth / 2 },
    half: { x: width / 2, y: 0.1, z: landingDepth / 2 },
    rotY: 0,
    surface: 'concrete',
  });

  const bottom: Vec3 = { x: cx, y: bottomY, z: z0 + landingDepth * 0.5 };
  const top: Vec3 = { x: cx, y: topY, z: z1 - landingDepth * 0.5 };
  const flight: Vec3[] = [];
  const samples = 4;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    flight.push({
      x: cx,
      y: bottomY + t * FLOOR_HEIGHT,
      z: flightStart + t * run,
    });
  }
  void rng;
  return { bottom, top, flight };
}

/** Where a wall run's opening sits in world space. */
export function openingCentre(
  axis: 'x' | 'z',
  fixed: number,
  start: number,
  offset: number,
  baseY: number,
): { centre: Vec3; rotY: number } {
  const along = start + offset;
  if (axis === 'x') {
    return { centre: { x: along, y: baseY, z: fixed }, rotY: 0 };
  }
  return { centre: { x: fixed, y: baseY, z: along }, rotY: Math.PI / 2 };
}

/** Converts an opening spec into a placement ready for the builders. */
export function toPlacement(
  axis: 'x' | 'z',
  fixed: number,
  start: number,
  baseY: number,
  opening: OpeningSpec,
  id: string,
): OpeningPlacement {
  const { centre, rotY } = openingCentre(axis, fixed, start, opening.offset, baseY);
  return {
    centre,
    rotY,
    width: opening.width,
    height: opening.height,
    sill: opening.sill,
    kind: opening.kind,
    id,
    baseY,
  };
}
