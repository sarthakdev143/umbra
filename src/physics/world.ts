/**
 * Physics world built on Rapier (WASM).
 *
 * Static level geometry is a set of fixed cuboid colliders. Props that can be picked up
 * and thrown are dynamic rigid bodies with realistic restitution and friction. The player
 * uses Rapier's kinematic character controller so stairs, slopes and doorways behave
 * correctly instead of sliding through geometry.
 *
 * AABB occlusion tests are kept separate from Rapier: audio occlusion runs many times
 * per frame and must stay cheap.
 */

import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../core/types';
import { CONFIG } from '../core/config';

export type SurfaceKind =
  | 'wood'
  | 'carpet'
  | 'tile'
  | 'concrete'
  | 'stone'
  | 'gravel'
  | 'dirt'
  | 'grass'
  | 'water'
  | 'metal';

export interface Aabb {
  min: Vec3;
  max: Vec3;
  /** Surface type of the collider, used for footstep audio. */
  surface?: SurfaceKind;
}

export interface PropBody {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  kind: string;
  id: string;
}

/**
 * How much of a box a line has to swallow before the box counts as a wall.
 * A line that only clips the corner of a wall is not behind it.
 */
const MIN_CHORD = 0.05;

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private occluders: Aabb[] = [];
  private statics: RAPIER.RigidBody[] = [];
  private props = new Map<string, PropBody>();
  private controller: RAPIER.KinematicCharacterController | null = null;
  private accumulator = 0;
  private readonly step = 1 / 60;

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    // Gravity pulls down. The world used to pull along the x axis, which
    // threw anything loose sideways.
    const world = new RAPIER.World({
      x: 0,
      y: CONFIG.world.gravity,
      z: 0,
    });
    world.timestep = 1 / 60;
    return new PhysicsWorld(world);
  }

  /** Fixed-step accumulator so physics stays stable under frame-rate variation. */
  stepWorld(dt: number): void {
    this.accumulator += Math.min(dt, 0.25);
    let steps = 0;
    while (this.accumulator >= this.step && steps < 5) {
      this.world.step();
      this.accumulator -= this.step;
      steps++;
    }
  }

  addStaticBox(pos: Vec3, half: Vec3, rotY = 0, friction = 0.7): void {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(quatY(rotY)),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setFriction(friction)
        .setRestitution(0.02),
      body,
    );
    collider.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    this.statics.push(body);
  }

  /** Add an axis-aligned occluder used by cheap line-of-sight tests. */
  addOccluder(pos: Vec3, half: Vec3, rotY = 0, surface?: SurfaceKind): void {
    const c = Math.abs(Math.cos(rotY));
    const s = Math.abs(Math.sin(rotY));
    const ex = half.x * c + half.z * s;
    const ez = half.x * s + half.z * c;
    this.occluders.push({
      min: { x: pos.x - ex, y: pos.y - half.y, z: pos.z - ez },
      max: { x: pos.x + ex, y: pos.y + half.y, z: pos.z + ez },
      surface,
    });
  }

  /**
   * The surface directly beneath a point. Used to pick the right footstep sound.
   * Returns 'wood' when nothing is found, which is the common case indoors.
   */
  surfaceAt(pos: Vec3): SurfaceKind {
    let best: SurfaceKind = 'wood';
    let bestY = -Infinity;
    for (const box of this.occluders) {
      if (
        pos.x < box.min.x ||
        pos.x > box.max.x ||
        pos.z < box.min.z ||
        pos.z > box.max.z
      ) {
        continue;
      }
      if (box.max.y <= pos.y + 0.35 && box.max.y > bestY) {
        bestY = box.max.y;
        best = box.surface ?? 'wood';
      }
    }
    return best;
  }

  clearOccluders(): void {
    this.occluders.length = 0;
  }

  /** How many boxes the cheap line-of-sight tests know about. */
  get occluderCount(): number {
    return this.occluders.length;
  }

  /**
   * Throw the level away.

   * The physics world is built once and reused, so a second contract has to
   * start from a clean one. Without this the previous contract's walls stay
   * in the occluder list: every line of sight crosses two walls and is
   * blocked, every sound is muffled, and the new contract's geometry is
   * measured against the old one's.
   */
  clearLevel(): void {
    for (const body of this.statics) {
      this.world.removeRigidBody(body);
    }
    this.statics.length = 0;
    this.occluders.length = 0;
    for (const prop of this.props.values()) {
      this.world.removeRigidBody(prop.body);
    }
    this.props.clear();
  }

  /**
   * How much of the line between two points is blocked by solid geometry.
   *
   * The measure is the number of walls the line passes through: nothing in the
   * way is 0, one wall muffles a sound, two walls block it outright and
   * anything beyond that is as blocked as it gets.
   *
   * The old version divided the hit point by the length of the line, which
   * made every answer tiny. Every line of sight passed and every sound came
   * through the walls, so the torch pointed at the first thing it saw and the
   * directional audio had no walls in it at all.
   */
  occlusion(from: Vec3, to: Vec3): number {
    const walls = this.solidHits(from, to).length;
    if (walls === 0) return 0;
    if (walls === 1) return 0.5;
    if (walls === 2) return 0.75;
    return 1;
  }

  /** True when nothing solid sits between the two points. */
  hasLineOfSight(from: Vec3, to: Vec3): boolean {
    return this.occlusion(from, to) === 0;
  }

  /**
   * How far the line reaches before it meets something solid, in metres.
   *
   * Infinity when nothing is in the way. The opening view is chosen by looking
   * for the direction with the most room in it, and that needs a distance
   * rather than a yes or no.
   */
  firstHitDistance(from: Vec3, to: Vec3): number {
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (len < 1e-4) return 0;
    let best = Infinity;
    for (const hit of this.solidHits(from, to)) {
      if (hit.t0 < best) best = hit.t0;
    }
    return best === Infinity ? Infinity : best * len;
  }

  /**
   * The solid geometry a line passes through.
   *
   * A graze is not a wall: the line has to swallow some of the box before it
   * counts. The occlusion measure and the sight distance both read this, so
   * they can never disagree about the same ray.
   */
  private solidHits(from: Vec3, to: Vec3): { t0: number; t1: number }[] {
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (len < 1e-4) return [];
    const hits: { t0: number; t1: number }[] = [];
    for (const box of this.occluders) {
      const span = segmentAabbSpan(from, to, box);
      if (!span) continue;
      // A graze is not a wall: the line has to swallow some of it.
      if ((span.t1 - span.t0) * len < MIN_CHORD) continue;
      hits.push(span);
    }
    return hits;
  }

  /** Create a dynamic prop that can be grabbed and thrown. */
  addProp(id: string, kind: string, pos: Vec3, half: Vec3, mass = 1.2): PropBody {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setLinearDamping(0.25)
        .setAngularDamping(0.55)
        .setCcdEnabled(true),
    );
    body.setAdditionalMass(mass, true);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setDensity(0.6)
        .setFriction(0.62)
        .setRestitution(0.34),
      body,
    );
    const prop: PropBody = { body, collider, kind, id };
    this.props.set(id, prop);
    return prop;
  }

  getProp(id: string): PropBody | undefined {
    return this.props.get(id);
  }

  removeProp(id: string): void {
    const p = this.props.get(id);
    if (!p) return;
    this.world.removeRigidBody(p.body);
    this.props.delete(id);
  }

  propPositions(): Map<string, Vec3> {
    const out = new Map<string, Vec3>();
    for (const [id, p] of this.props) {
      const t = p.body.translation();
      out.set(id, { x: t.x, y: t.y, z: t.z });
    }
    return out;
  }

  /** Apply an impulse to a prop (throwing). */
  throwProp(id: string, impulse: Vec3, spin: Vec3): void {
    const p = this.props.get(id);
    if (!p) return;
    p.body.applyImpulse(impulse, true);
    p.body.applyTorqueImpulse(spin, true);
  }

  /** Rapier's kinematic character controller, shared by every player avatar. */
  getController(): RAPIER.KinematicCharacterController {
    if (!this.controller) {
      const c = this.world.createCharacterController(0.01);
      c.enableAutostep(CONFIG.world.maxStepHeight, 0.18, true);
      c.enableSnapToGround(0.4);
      c.setMaxSlopeClimbAngle(THREE_DEG2RAD(CONFIG.world.maxSlopeDeg));
      c.setMinSlopeSlideAngle(THREE_DEG2RAD(32));
      c.setApplyImpulsesToDynamicBodies(true);
      c.setCharacterMass(78);
      this.controller = c;
    }
    return this.controller;
  }

  dispose(): void {
    this.world.free();
  }
}

const THREE_DEG2RAD = (deg: number): number => (deg * Math.PI) / 180;

function quatY(yaw: number): { x: number; y: number; z: number; w: number } {
  const h = yaw * 0.5;
  return { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) };
}

/**
 * The parametric interval of a segment that lies inside an AABB, or null when
 * the segment misses the box. Uses the slab method.
 */
export function segmentAabbSpan(
  from: Vec3,
  to: Vec3,
  box: Aabb,
): { t0: number; t1: number } | null {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  let tmin = 0;
  let tmax = 1;
  const axes: Array<['x' | 'y' | 'z', number, number]> = [
    ['x', from.x, box.min.x],
    ['y', from.y, box.min.y],
    ['z', from.z, box.min.z],
  ];
  const maxes: Array<['x' | 'y' | 'z', number, number]> = [
    ['x', box.max.x, from.x],
    ['y', box.max.y, from.y],
    ['z', box.max.z, from.z],
  ];
  for (let i = 0; i < 3; i++) {
    const [axis, o, lo] = axes[i];
    const [axis2, hi, o2] = maxes[i];
    const dd = d[axis];
    if (Math.abs(dd) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / dd;
    let t2 = (hi - o) / dd;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
    void axis2;
    void o2;
  }
  return { t0: tmin, t1: tmax };
}

/**
 * Parametric t of the first intersection between a segment and an AABB, or null.
 * Uses the slab method.
 */
export function segmentAabbT(from: Vec3, to: Vec3, box: Aabb): number | null {
  const span = segmentAabbSpan(from, to, box);
  return span ? span.t0 : null;
}
