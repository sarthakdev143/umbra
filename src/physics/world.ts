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

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private occluders: Aabb[] = [];
  private props = new Map<string, PropBody>();
  private controller: RAPIER.KinematicCharacterController | null = null;
  private accumulator = 0;
  private readonly step = 1 / 60;

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({
      x: CONFIG.world.gravity,
      y: 0,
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

  /** Segment-vs-AABB occlusion. Returns 0 (clear) .. 1 (fully blocked). */
  occlusion(from: Vec3, to: Vec3): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return 0;
    let best = Infinity;
    for (const box of this.occluders) {
      const t = segmentAabbT(from, to, box);
      if (t !== null && t < best) best = t;
    }
    if (!isFinite(best)) return 0;
    // A blocker very close to the source counts as fully blocked.
    return Math.min(1, best / Math.max(len, 1e-3));
  }

  /** True when nothing solid sits between the two points. */
  hasLineOfSight(from: Vec3, to: Vec3): boolean {
    return this.occlusion(from, to) < 0.98;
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
      c.setMaxSlopeClimbAngle(
        THREE_DEG2RAD(CONFIG.world.maxSlopeDeg),
      );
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
 * Parametric t of the first intersection between a segment and an AABB, or null.
 * Uses the slab method.
 */
export function segmentAabbT(from: Vec3, to: Vec3, box: Aabb): number | null {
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
  return tmin;
}
