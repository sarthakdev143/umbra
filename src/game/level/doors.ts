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
import { GeoBuilder, boxGeometry, mergeWorldGeometries } from './props';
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

/** Width of a door jamb; the hinge sits just inside the left one. */
const JAMB = 0.085;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Tints for the leaf's joinery. The whole leaf is one instanced geometry on
 * the single `door` slot, so handles, hinges and panel mouldings are told
 * apart by vertex colour (which multiplies the wood material) rather than by
 * new material slots and draw calls.
 */
const LEAF_TINTS = {
  core: new THREE.Color(0.5, 0.48, 0.46),
  moulding: new THREE.Color(0.76, 0.74, 0.71),
  field: new THREE.Color(0.9, 0.87, 0.84),
  brass: new THREE.Color(2.3, 1.9, 1.15),
  hinge: new THREE.Color(0.45, 0.44, 0.42),
};

/**
 * Hinge-local leaf geometries, one per leaf size.
 *
 * The leaf is real joinery, not a slab: a recessed core behind stiles, rails
 * and a centre muntin, four raised panels with a stepped field on both faces,
 * lever handles on both faces and three hinge knuckles in the hinge gap. The
 * whole assembly is one instanced mesh built out from the hinge, so turning
 * the hinge swings it as one piece and every door of a size is one draw call.
 */
const leafShapes = new Map<string, THREE.BufferGeometry>();

function leafShape(leafW: number, leafH: number): THREE.BufferGeometry {
  const key = `${leafW.toFixed(3)}:${leafH.toFixed(3)}`;
  const cached = leafShapes.get(key);
  if (cached) return cached;

  const parts: { geo: THREE.BufferGeometry; color?: THREE.Color }[] = [];
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color?: THREE.Color,
  ): void => {
    const geo = boxGeometry(w, h, d);
    geo.translate(x, y, z);
    parts.push({ geo, color });
  };

  const stileW = clamp(leafW * 0.13, 0.07, 0.105);
  const muntinW = 0.055;
  const topRailH = 0.11;
  const bottomRailH = clamp(leafH * 0.1, 0.16, 0.22);
  const lockRailH = 0.13;
  const lockY = leafH * 0.47;
  const thickness = 0.045;
  const cx = leafW / 2;

  // Recessed core slab: the back of every panel opening.
  addBox(leafW, leafH, 0.018, cx, leafH / 2, 0, LEAF_TINTS.core);
  // Stiles, rails and the centre muntin stand proud of the core on both faces.
  for (const x of [stileW / 2, leafW - stileW / 2]) {
    addBox(stileW, leafH, thickness, x, leafH / 2, 0);
  }
  const railW = leafW - stileW * 2;
  addBox(railW, topRailH, thickness, cx, leafH - topRailH / 2, 0);
  addBox(railW, bottomRailH, thickness, cx, bottomRailH / 2, 0);
  addBox(railW, lockRailH, thickness, cx, lockY, 0);
  addBox(
    muntinW,
    leafH - topRailH - bottomRailH,
    thickness,
    cx,
    (bottomRailH + (leafH - topRailH)) / 2,
    0,
  );

  // Four raised panels with a stepped field; each box shows on both faces.
  const colW = (railW - muntinW) / 2;
  const rows = [
    { y0: bottomRailH, y1: lockY - lockRailH / 2 },
    { y0: lockY + lockRailH / 2, y1: leafH - topRailH },
  ];
  for (const colX of [stileW + colW / 2, leafW - stileW - colW / 2]) {
    for (const row of rows) {
      const cy = (row.y0 + row.y1) / 2;
      const openH = row.y1 - row.y0;
      const reveal = 0.014;
      const mouldW = colW - reveal * 2;
      const mouldH = openH - reveal * 2;
      addBox(mouldW, mouldH, 0.024, colX, cy, 0, LEAF_TINTS.moulding);
      addBox(mouldW - 0.05, mouldH - 0.05, 0.032, colX, cy, 0, LEAF_TINTS.field);
    }
  }

  // Lever handles on both faces, on the lock stile at rail height.
  const hx = leafW - stileW / 2;
  const face = thickness / 2;
  for (const side of [-1, 1]) {
    const rose = new THREE.CylinderGeometry(0.03, 0.03, 0.01, 8);
    rose.rotateX(Math.PI / 2);
    rose.translate(hx, lockY, side * (face + 0.005));
    parts.push({ geo: rose, color: LEAF_TINTS.brass });
    const spindle = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 6);
    spindle.rotateX(Math.PI / 2);
    spindle.translate(hx, lockY, side * (face + 0.0275));
    parts.push({ geo: spindle, color: LEAF_TINTS.brass });
    // The lever lies along the face, pointing back toward the hinge.
    addBox(
      0.095,
      0.018,
      0.02,
      hx - 0.038,
      lockY,
      side * (face + 0.048),
      LEAF_TINTS.brass,
    );
  }

  // Three hinge knuckles in the gap along the hinge edge.
  for (const hy of [0.2, leafH / 2, leafH - 0.2]) {
    const knuckle = new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6);
    knuckle.translate(-0.008, hy, 0);
    parts.push({ geo: knuckle, color: LEAF_TINTS.hinge });
  }

  const merged = mergeWorldGeometries(parts);
  leafShapes.set(key, merged);
  return merged;
}

/** A door's hinge transform in world space, at swing angle `angle` (0 = closed, door.theta = open). */
function leafMatrixAt(door: DoorDef, angle: number): THREE.Matrix4 {
  const hinge = -door.width / 2 + JAMB;
  const cos = Math.cos(door.rotY);
  const sin = Math.sin(door.rotY);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(
      door.pos.x + hinge * cos,
      door.pos.y + 0.014,
      door.pos.z - hinge * sin,
    ),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, door.rotY + angle, 0)),
    new THREE.Vector3(1, 1, 1),
  );
}

/** A door's hinge transform in world space, at its open or closed angle. */
function leafMatrix(door: DoorDef, open: boolean): THREE.Matrix4 {
  return leafMatrixAt(door, open ? (door.theta ?? 0) : 0);
}

/** How long a door takes to swing between its endpoints, in seconds. */
export const DOOR_SWING_SECONDS = 0.75;

/**
 * How long a slammed door takes to shut, in seconds. A slam is a
 * jumpscare beat, not a swing: the leaf accelerates into the frame, hits
 * hard at 80% of the beat, rebounds a few degrees and settles shut by the
 * end of it.
 */
export const DOOR_SLAM_SECONDS = 0.15;

/** One doorway as built: its data, its leaf shape and the leaf's start transform. */
export interface BuiltDoor {
  door: DoorDef;
  /** Hinge-local leaf geometry, shared by every door of the same size. */
  leaf: THREE.BufferGeometry;
  /** World matrix of the leaf at its starting angle. */
  leafMatrix: THREE.Matrix4;
}

/** Builds the door frame, the leaf and the DoorDef for one doorway. */
export function buildDoor(
  geo: GeoBuilder,
  placement: OpeningPlacement,
  rng: Rng,
): BuiltDoor {
  const { centre, rotY, width, height, baseY } = placement;
  const frameT = WALL_THICKNESS + 0.05;

  // Frame: two jambs and a head lining the opening through the wall.
  geo.add(
    'trim',
    localBox(
      'trim',
      JAMB,
      height,
      frameT,
      -width / 2 + JAMB / 2,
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
      JAMB,
      height,
      frameT,
      width / 2 - JAMB / 2,
      height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox('trim', width, JAMB, frameT, 0, height - JAMB / 2, 0, rotY, centre, baseY),
  );

  // Architrave on both faces of the wall, casing the opening past the jambs.
  const casing = 0.07;
  const casingT = 0.02;
  for (const side of [-1, 1]) {
    const z = side * (WALL_THICKNESS / 2 + casingT / 2);
    for (const sx of [-1, 1]) {
      geo.add(
        'trim',
        localBox(
          'trim',
          casing,
          height + casing,
          casingT,
          sx * (width / 2 + casing / 2),
          (height + casing) / 2,
          z,
          rotY,
          centre,
          baseY,
        ),
      );
    }
    geo.add(
      'trim',
      localBox(
        'trim',
        width + casing * 2,
        casing,
        casingT,
        0,
        height + casing / 2,
        z,
        rotY,
        centre,
        baseY,
      ),
    );
  }

  // Threshold strip across the foot of the doorway.
  geo.add(
    'trim',
    localBox('trim', width, 0.012, frameT, 0, 0.006, 0, rotY, centre, baseY),
    new THREE.Color(0.72, 0.7, 0.66),
  );

  // Leaf, hinged on the left jamb: an open door stands ajar, a closed one sits
  // in its frame.
  const leafW = width - JAMB * 2 - 0.01;
  const leafH = height - JAMB - 0.02;
  const open = rng.bool(0.55);
  // The angle the leaf swings through when it is opened. Every door carries
  // one, open or not, or a door the ghost opens would have nowhere to go.
  const theta = rng.float(0.22, 1.15);

  const startAngle = open ? theta : 0;
  const state = {
    open,
    angle: startAngle,
    from: startAngle,
    target: startAngle,
    elapsed: DOOR_SWING_SECONDS,
    duration: DOOR_SWING_SECONDS,
    owner: 'proximity' as 'ghost' | 'proximity',
    proxOpened: false,
    proxInside: false,
    proxBlocked: false,
  };
  const door: DoorDef = {
    id: placement.id,
    pos: { x: centre.x, y: baseY, z: centre.z },
    rotY,
    width,
    height,
    theta,
    get open(): boolean {
      return state.open;
    },
    // Anything that opens a door - the ghost, a net event - writes door.open,
    // so the write turns the leaf instead of a separate call having to be
    // remembered at every site.
    set open(value: boolean) {
      swingDoor(door, value);
    },
  };
  states.set(door, state);
  allDoors.add(door);
  return { door, leaf: leafShape(leafW, leafH), leafMatrix: leafMatrix(door, open) };
}

/** Where a door's leaf sits in the building's instanced leaf mesh. */
interface LeafSeat {
  mesh: THREE.InstancedMesh;
  index: number;
}

const seats = new WeakMap<DoorDef, LeafSeat>();

/** Per-door swing state for every door the generator built, behind its `open` accessor. */
interface DoorState {
  open: boolean;
  /** Current swing angle: 0 closed, door.theta open. */
  angle: number;
  /** Angle the current swing started from. */
  from: number;
  /** Angle the current swing is heading to. */
  target: number;
  /** Seconds elapsed in the current swing. */
  elapsed: number;
  /** Seconds the current swing takes in total. */
  duration: number;
  /** Who drives this leaf's target: ghost truth, or local proximity. */
  owner: 'ghost' | 'proximity';
  /** True when proximity opened this door (so proximity may close it). */
  proxOpened: boolean;
  /** Latched while the local player is inside the proximity range. */
  proxInside: boolean;
  /**
   * Set when the ghost acted while the player was inside: proximity
   * must not reopen until the player leaves range entirely.
   */
  proxBlocked: boolean;
}

/** Every door the generator built, for the proximity pass. */
const allDoors = new Set<DoorDef>();

/**
 * How close the local player must be to a closed door for it to swing
 * open on approach: a leaf is ~0.9 m wide and the player walks 2.6 m/s,
 * so at 1.6 m from the doorway centre the leaf is most of the way open
 * (0.75 s swing) before the capsule reaches it.
 */
export const PROXIMITY_RANGE = 1.6;

/** Extra distance beyond PROXIMITY_RANGE before proximity lets go. */
export const PROXIMITY_HYSTERESIS = 0.6;

const states = new WeakMap<DoorDef, DoorState>();

/** Doors mid-swing, advanced by updateDoors and dropped when settled. */
const swingingDoors = new Set<DoorDef>();

/**
 * Doors mid-write in swingDoor(), so a door with no state does not re-enter
 * itself forever through its own `open` setter.
 */
const swinging = new WeakSet<DoorDef>();

/** Puts a door in the instanced leaf mesh so swingDoor() can turn it. */
export function attachDoorLeaf(
  door: DoorDef,
  mesh: THREE.InstancedMesh,
  index: number,
): void {
  seats.set(door, { mesh, index });
}

/**
 * Opens or closes a door and turns its leaf to match.
 *
 * Every leaf is one instance of the same mesh, so the whole building's doors
 * cost one draw call; swinging one rewrites only its own instance matrix.
 */
/** Start (or retarget) a swing from the leaf's current angle. */
function beginSwing(
  door: DoorDef,
  state: DoorState,
  open: boolean,
  seconds: number,
): void {
  state.from = state.angle;
  state.target = open ? (door.theta ?? 0) : 0;
  state.elapsed = 0;
  state.duration =
    Number.isFinite(seconds) && seconds > 0 ? seconds : DOOR_SWING_SECONDS;
  swingingDoors.add(door);
}

export function swingDoor(
  door: DoorDef,
  open: boolean,
  seconds: number = DOOR_SWING_SECONDS,
): void {
  const state = states.get(door);
  if (state) {
    // Already heading to (or settled at) that destination: nothing to do.
    // The truth flag alone cannot decide this — proximity may have the
    // leaf travelling the other way while the truth flag stays put.
    if (state.open === open && state.target === (open ? (door.theta ?? 0) : 0)) return;
    state.open = open;
    // Ghost truth takes ownership: proximity must not reopen (or close)
    // this leaf again until the player has left its range entirely.
    state.owner = 'ghost';
    state.proxOpened = false;
    state.proxBlocked = state.proxInside;
    // Set the destination only: updateDoors eases the leaf there over
    // `seconds`, so a ghost toggle swings instead of snapping (and a
    // slam, at DOOR_SLAM_SECONDS, arrives as a snap of its own).
    beginSwing(door, state, open, seconds);
    return;
  }
  if (!swinging.has(door)) {
    // A door built elsewhere has no state, so the write re-enters this function.
    swinging.add(door);
    door.open = open;
    swinging.delete(door);
  }
  const seat = seats.get(door);
  if (!seat) return;
  seat.mesh.setMatrixAt(seat.index, leafMatrix(door, open));
  seat.mesh.instanceMatrix.needsUpdate = true;
  // The mesh culls as one bounding sphere, so it has to cover where the leaf is now.
  seat.mesh.computeBoundingSphere();
}

/**
 * Opens or closes a door at its endpoint immediately, with no swing.
 * For snapshot application: a door a late joiner receives must START at
 * its published angle, not swing there as a storm of animation.
 */
export function snapDoor(door: DoorDef, open: boolean): void {
  const state = states.get(door);
  if (!state) {
    swingDoor(door, open);
    return;
  }
  const angle = open ? (door.theta ?? 0) : 0;
  state.open = open;
  state.owner = 'ghost';
  state.proxOpened = false;
  state.proxBlocked = state.proxInside;
  state.angle = angle;
  state.from = angle;
  state.target = angle;
  state.elapsed = DOOR_SWING_SECONDS;
  state.duration = DOOR_SWING_SECONDS;
  swingingDoors.delete(door);
  const seat = seats.get(door);
  if (!seat) return;
  seat.mesh.setMatrixAt(seat.index, leafMatrixAt(door, angle));
  seat.mesh.instanceMatrix.needsUpdate = true;
  seat.mesh.computeBoundingSphere();
}

/** How close the local player must be to a door to be offered the toggle (mirrors the pickup reach). */
export const DOOR_INTERACT_RANGE = 2.4;

/** True when the door's leaf is heading open (its current destination). */
export function doorTargetOpen(door: DoorDef): boolean {
  const state = states.get(door);
  return state ? state.target > 0 : door.open;
}

/**
 * The door a player facing `yaw` from `pos` is looking at: the nearest
 * doorway within reach whose centre lies in the front half-cone
 * (cos ≥ 0.5, about 60°). Standing in the doorway counts as facing it.
 */
export function nearestDoorAt(
  doors: readonly DoorDef[],
  pos: Vec3,
  yaw: number,
  maxDist: number = DOOR_INTERACT_RANGE,
): DoorDef | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let best: DoorDef | null = null;
  let bestDist = Infinity;
  for (const door of doors) {
    const dx = door.pos.x - pos.x;
    const dz = door.pos.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d > maxDist || d >= bestDist) continue;
    if (d > 1e-4 && (dx * fx + dz * fz) / d < 0.5) continue;
    best = door;
    bestDist = d;
  }
  return best;
}

/**
 * A player's manual toggle: flips the leaf's destination (not the truth
 * flag alone, so a proximity-opened door closes on E) and claims
 * authoritative ownership, exactly as a ghost swing does — proximity
 * will not fight it while the player stands in the doorway. Returns
 * the new destination state. Doors are cosmetic (no colliders), so
 * this needs no host validation: forged spam only reverses swings.
 */
export function toggleDoor(door: DoorDef): boolean {
  const state = states.get(door);
  if (!state) {
    door.open = !door.open;
    return door.open;
  }
  const nowOpen = !(state.target > 0);
  state.open = nowOpen;
  state.owner = 'ghost';
  state.proxOpened = false;
  state.proxBlocked = state.proxInside;
  beginSwing(door, state, nowOpen, DOOR_SWING_SECONDS);
  return nowOpen;
}

/**
 * Eased fraction of the way from `from` to `target` for the current swing.
 *
 * A normal swing is a cubic ease-in-out: the leaf starts from rest and
 * settles without a jolt. A closing slam accelerates into the frame, reaches
 * the stop at 80% of the beat, rebounds a few degrees and settles by the end,
 * so the impact reads even at DOOR_SLAM_SECONDS. Both end on the exact target.
 */
function swingFraction(state: DoorState): number {
  const k = Math.min(1, state.elapsed / (state.duration ?? DOOR_SWING_SECONDS));
  const slam = state.duration <= DOOR_SLAM_SECONDS + 1e-6 && state.target < state.from;
  if (!slam) {
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  }
  const impact = 0.8;
  if (k <= impact) return Math.pow(k / impact, 2.2);
  const since = (k - impact) / (1 - impact);
  return 1 - 0.06 * Math.sin(Math.PI * since);
}

/**
 * Advances every swinging door toward its target (see swingFraction),
 * writing instance matrices only for doors still moving. Settled doors are
 * dropped from the set and never touched again until swung.
 */
export function updateDoors(dt: number, playerPos?: Vec3): void {
  // Proximity pass (local visual only): the local player's approach may
  // swing a door it owns open, and leaving the hysteresis band closes
  // only doors proximity itself opened. Ghost/snapshot state is never
  // written here — `state.open` stays the replicated truth, and remote
  // avatars never trigger this (main passes only the local player).
  // A peer therefore sees this avatar walk through a leaf that is
  // closed on their screen if they approached it: accepted cosmetic
  // divergence, of the same kind swing transients already have.
  if (playerPos) {
    for (const door of allDoors) {
      const st = states.get(door);
      if (!st) continue;
      const d = Math.hypot(playerPos.x - door.pos.x, playerPos.z - door.pos.z);
      if (!st.proxInside && d <= PROXIMITY_RANGE) {
        st.proxInside = true;
        if (!st.proxBlocked && st.target === 0) {
          st.owner = 'proximity';
          st.proxOpened = true;
          beginSwing(door, st, true, DOOR_SWING_SECONDS);
        }
      } else if (st.proxInside && d > PROXIMITY_RANGE + PROXIMITY_HYSTERESIS) {
        st.proxInside = false;
        st.proxBlocked = false;
        if (st.owner === 'proximity' && st.proxOpened) {
          st.proxOpened = false;
          beginSwing(door, st, false, DOOR_SWING_SECONDS);
        } else if (st.owner === 'ghost') {
          st.owner = 'proximity';
        }
      }
    }
  }
  if (swingingDoors.size === 0) return;
  for (const door of [...swingingDoors]) {
    const state = states.get(door);
    if (!state) {
      swingingDoors.delete(door);
      continue;
    }
    state.elapsed += dt;
    const eased = swingFraction(state);
    state.angle = state.from + (state.target - state.from) * eased;
    if (state.elapsed >= (state.duration ?? DOOR_SWING_SECONDS)) {
      state.angle = state.target;
      swingingDoors.delete(door);
    }
    const seat = seats.get(door);
    if (!seat) continue;
    seat.mesh.setMatrixAt(seat.index, leafMatrixAt(door, state.angle));
    seat.mesh.instanceMatrix.needsUpdate = true;
    seat.mesh.computeBoundingSphere();
  }
}

/**
 * What is out of the window.
 *
 * A window is a hole in a wall with nothing behind it, and a hole with
 * nothing behind it reads as a black rectangle. The view is the cheapest
 * thing that says where the building is: a forest for a camp, a yard for a
 * prison, the sea for the lighthouse.
 */
export type ViewStyle = 'forest' | 'field' | 'yard' | 'sea' | 'garden';

/** The colours of the world beyond a window, per view. */
const VIEW_COLOURS: Record<ViewStyle, { sky: number; ground: number; far: number }> = {
  forest: { sky: 0x111a26, ground: 0x121d0e, far: 0x1b2e1c },
  field: { sky: 0x141c28, ground: 0x1a1c12, far: 0x232a1a },
  yard: { sky: 0x10161f, ground: 0x1b1f22, far: 0x2b3138 },
  sea: { sky: 0x0d1420, ground: 0x0a141c, far: 0x16263a },
  garden: { sky: 0x131a26, ground: 0x171a12, far: 0x1f2a1c },
};

/**
 * A card with a vertical gradient, for what is out of the window.
 *
 * The colours are in the vertices, so the sky is at the top of the card and
 * the ground at the bottom of it, and the card is the same wherever it is
 * put.
 */
function viewCard(
  width: number,
  height: number,
  top: number,
  bottom: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const positions = geo.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const sky = new THREE.Color(top);
  const ground = new THREE.Color(bottom);
  for (let i = 0; i < positions.count; i++) {
    const t = (positions.getY(i) + height / 2) / height;
    const colour = ground.clone().lerp(sky, t);
    colours[i * 3] = colour.r;
    colours[i * 3 + 1] = colour.g;
    colours[i * 3 + 2] = colour.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geo;
}

/**
 * The world beyond a window: a card of sky and ground, and the shape that
 * says where it is — trees, a fence, a line of sea.
 */
function buildView(
  geo: GeoBuilder,
  placement: OpeningPlacement,
  outward: { x: number; z: number },
  view: ViewStyle,
): void {
  const colours = VIEW_COLOURS[view];
  const rotY = Math.atan2(outward.x, outward.z) + Math.PI;
  const away = 1.9;

  // The card: the sky above, the ground below, and it faces the window.
  // Two halves so the ground can take the gravel map through the exterior
  // slot while the sky stays a clean vertex-colour gradient through the
  // sky slot. The split is at the card's mid-height and colour-continuous:
  // each half carries its share of the same linear gradient.
  const mid = new THREE.Color(colours.ground).lerp(new THREE.Color(colours.sky), 0.5);
  const skyCard = viewCard(5.2, 1.7, colours.sky, mid.getHex());
  skyCard.translate(0, 0.85, 0);
  skyCard.rotateY(rotY);
  skyCard.translate(
    placement.centre.x + outward.x * away,
    placement.baseY + placement.sill + placement.height / 2,
    placement.centre.z + outward.z * away,
  );
  geo.add('sky', skyCard);
  const groundCard = viewCard(5.2, 1.7, mid.getHex(), colours.ground);
  groundCard.translate(0, -0.85, 0);
  groundCard.rotateY(rotY);
  groundCard.translate(
    placement.centre.x + outward.x * away,
    placement.baseY + placement.sill + placement.height / 2,
    placement.centre.z + outward.z * away,
  );
  geo.add('exterior', groundCard);

  // The shape that says where it is.
  const near = 1.25;
  const at = (dx: number, dz: number): { x: number; z: number } => ({
    x:
      placement.centre.x +
      outward.x * near +
      (outward.z !== 0 ? dx : 0) +
      (outward.x !== 0 ? dz : 0),
    z:
      placement.centre.z +
      outward.z * near +
      (outward.x !== 0 ? dx : 0) +
      (outward.z !== 0 ? dz : 0),
  });

  if (view === 'forest' || view === 'garden') {
    const trees = view === 'forest' ? 4 : 2;
    for (let i = 0; i < trees; i++) {
      const spot = at((i - (trees - 1) / 2) * 1.5, 0);
      const height = 2.4 + (i % 2) * 0.8;
      const cone = new THREE.ConeGeometry(0.85, height, 7);
      cone.rotateY(rotY);
      cone.translate(
        spot.x,
        placement.baseY + placement.sill + height / 2 - 0.6,
        spot.z,
      );
      geo.add('leaf', cone);
    }
  } else if (view === 'yard' || view === 'field') {
    // A fence: posts and a rail.
    for (let i = -2; i <= 2; i++) {
      const spot = at(i * 1.3, 0);
      const post = boxGeometry(0.09, 2.2, 0.09);
      post.rotateY(rotY);
      post.translate(spot.x, placement.baseY + placement.sill + 0.6, spot.z);
      geo.add('metalDark', post);
    }
    const rail = boxGeometry(4.2, 0.07, 0.07);
    rail.rotateY(rotY);
    const middle = at(0, 0);
    rail.translate(middle.x, placement.baseY + placement.sill + 1.1, middle.z);
    geo.add('metalDark', rail);
  } else if (view === 'sea') {
    // The horizon: a line of water under the sky.
    const line = boxGeometry(5.0, 0.05, 0.05);
    line.rotateY(rotY);
    const middle = at(0, 0);
    line.translate(middle.x, placement.baseY + placement.sill + 0.25, middle.z);
    geo.add('metalDark', line);
  }
}

/** Builds a window frame, cross muntins, dark glass, architrave and sill. The glass gets a collider. */
export function buildWindow(
  geo: GeoBuilder,
  placement: OpeningPlacement,
  view: ViewStyle = 'garden',
  outward: { x: number; z: number } = { x: 0, z: 1 },
): void {
  const { centre, rotY, width, height, sill, baseY } = placement;
  const frameT = WALL_THICKNESS + 0.02;
  const bar = 0.06;
  const casing = 0.085;
  const casingT = 0.02;
  const muntin = 0.032;
  const muntinT = 0.04;

  // Outer frame: jambs, head and bottom rail spanning the wall thickness.
  for (const sx of [-1, 1]) {
    geo.add(
      'trim',
      localBox(
        'trim',
        bar,
        height,
        frameT,
        sx * (width / 2 - bar / 2),
        sill + height / 2,
        0,
        rotY,
        centre,
        baseY,
      ),
    );
  }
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

  // Cross muntins dividing the glass into four panes.
  const innerW = width - bar * 2;
  const innerH = height - bar * 2;
  const transomY = sill + bar + innerH * 0.52;
  geo.add(
    'trim',
    localBox(
      'trim',
      muntin,
      innerH,
      muntinT,
      0,
      sill + height / 2,
      0,
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox('trim', innerW, muntin, muntinT, 0, transomY, 0, rotY, centre, baseY),
  );

  // Dark glass: still translucent so the view behind it reads through, but
  // tinted down toward night glass.
  const glass = localBox(
    'glass',
    innerW,
    innerH,
    0.014,
    0,
    sill + height / 2,
    0,
    rotY,
    centre,
    baseY,
  );
  geo.add('glass', glass, new THREE.Color(0.62, 0.68, 0.76));

  // Which wall face is the room: the side the world beyond is not on.
  const outZ = outward.x * Math.sin(rotY) + outward.z * Math.cos(rotY);
  const inside = outZ >= 0 ? -1 : 1;

  // Interior sill board over the opening, and the apron under it.
  const wallFace = WALL_THICKNESS / 2;
  geo.add(
    'trim',
    localBox(
      'trim',
      width + 0.18,
      0.045,
      0.2,
      0,
      sill - 0.0225,
      inside * (wallFace + 0.05),
      rotY,
      centre,
      baseY,
    ),
  );
  geo.add(
    'trim',
    localBox(
      'trim',
      width + casing * 2,
      0.055,
      0.018,
      0,
      sill - 0.0725,
      inside * (wallFace + 0.009),
      rotY,
      centre,
      baseY,
    ),
  );

  // Interior architrave: side casings running up to the head casing.
  for (const sx of [-1, 1]) {
    geo.add(
      'trim',
      localBox(
        'trim',
        casing,
        height + casing,
        casingT,
        sx * (width / 2 + casing / 2),
        sill + (height + casing) / 2,
        inside * (wallFace + casingT / 2),
        rotY,
        centre,
        baseY,
      ),
    );
  }
  geo.add(
    'trim',
    localBox(
      'trim',
      width + casing * 2,
      casing,
      casingT,
      0,
      sill + height + casing / 2,
      inside * (wallFace + casingT / 2),
      rotY,
      centre,
      baseY,
    ),
  );

  // The world beyond the window.
  buildView(geo, placement, outward, view);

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
