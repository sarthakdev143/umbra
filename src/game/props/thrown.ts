/**
 * Umbra — the objects the ghost throws.
 *
 * The level keeps its throwables out of the merged furniture, so each one is
 * an object of its own and can be picked up and thrown across the room. A
 * thrown object arcs from where it stood to the investigator it was aimed at,
 * turns on the way and stays where it lands.
 *
 * Depends on three.js and the shared Vec3 type.
 */

import * as THREE from 'three';
import type { Vec3 } from '../../core/types';

interface Flight {
  object: THREE.Object3D;
  /** The prop id (without the 'prop:' prefix), for the landed record. */
  id: string;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** How far through the flight it is, 0 .. 1. */
  t: number;
  /** How long the flight takes, in seconds. */
  duration: number;
  /** How high the object goes at the top of its arc, in metres. */
  arc: number;
  spin: THREE.Vector3;
}

/** How fast a thrown object travels, in metres a second. */
const THROW_SPEED = 13;

/** The turn a thrown object makes on the way. */
const SPIN = new THREE.Vector3(6.2, 4.4, 8.1);

/**
 * One flight as plain data, for a late joiner to resume mid-air.
 * `t` mirrors the internal fraction (0..1 through the flight), so
 * elapsed seconds are `t * duration`. Spin is not carried: every flight
 * uses the same fixed spin vector, re-derived on restore.
 */
export interface FlightSnapshot {
  id: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  /** Fraction of the flight elapsed, 0..1 (the internal `t`). */
  t: number;
  duration: number;
  arc: number;
}

/** Where a thrown prop came to rest, keyed by prop id. */
export interface LandedTransform {
  pos: { x: number; y: number; z: number };
  rot: { x: number; y: number; z: number };
}

/** The objects in flight. */
export class ThrownProps {
  private readonly flights: Flight[] = [];
  /** Landed transforms by prop id: where each thrown prop came to rest. */
  private readonly landed = new Map<string, LandedTransform>();

  /** How many objects are in the air. */
  get inFlight(): number {
    return this.flights.length;
  }

  /**
   * Throw an object at a target.
   *
   * Returns false when there is no such object to throw.
   */
  throwAt(scene: THREE.Object3D, id: string, to: Vec3): boolean {
    const object = scene.getObjectByName('prop:' + id);
    if (!object) return false;
    // A re-throw replaces the flight already carrying this object: two
    // flights writing one position would snap it back along the old arc
    // when the older one lands.
    for (let i = this.flights.length - 1; i >= 0; i--) {
      if (this.flights[i]!.object === object) this.flights.splice(i, 1);
    }
    // In the air again: no longer landed where it last came down.
    this.landed.delete(id);
    const from = object.position.clone();
    const target = new THREE.Vector3(to.x, from.y, to.z);
    const distance = from.distanceTo(target);
    this.flights.push({
      object,
      id,
      from,
      to: target,
      t: 0,
      duration: Math.max(0.35, distance / THROW_SPEED),
      arc: Math.min(1.4, 0.2 + distance * 0.11),
      spin: SPIN.clone(),
    });
    return true;
  }

  /** Move the objects that are in the air. */
  update(dt: number): void {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const flight = this.flights[i];
      flight.t = Math.min(1, flight.t + dt / flight.duration);
      const t = flight.t;
      const p = flight.from.clone().lerp(flight.to, t);
      p.y += Math.sin(t * Math.PI) * flight.arc;
      flight.object.position.copy(p);
      flight.object.rotation.x += flight.spin.x * dt;
      flight.object.rotation.y += flight.spin.y * dt;
      flight.object.rotation.z += flight.spin.z * dt;
      if (flight.t >= 1) {
        this.flights.splice(i, 1);
        this.landed.set(flight.id, {
          pos: {
            x: flight.object.position.x,
            y: flight.object.position.y,
            z: flight.object.position.z,
          },
          rot: {
            x: flight.object.rotation.x,
            y: flight.object.rotation.y,
            z: flight.object.rotation.z,
          },
        });
      }
    }
  }

  /**
   * Where every thrown prop came to rest, keyed by prop id. A defensive
   * copy: callers may publish or mutate the result without touching the
   * record the next flight will overwrite.
   */
  landedTransforms(): Record<string, LandedTransform> {
    const out: Record<string, LandedTransform> = {};
    for (const [id, tr] of this.landed) {
      out[id] = { pos: { ...tr.pos }, rot: { ...tr.rot } };
    }
    return out;
  }

  /**
   * Replace the landed record with a seeded one (a late joiner's first
   * sync): entries with non-finite numbers are skipped, the rest are
   * copied in, so mutating the caller's record cannot move ours.
   */
  seedLanded(record: Record<string, LandedTransform>): void {
    this.landed.clear();
    for (const [id, tr] of Object.entries(record ?? {})) {
      if (!id || !tr?.pos || !tr?.rot) continue;
      const { pos, rot } = tr;
      if (![pos.x, pos.y, pos.z, rot.x, rot.y, rot.z].every(Number.isFinite)) continue;
      this.landed.set(id, {
        pos: { x: pos.x, y: pos.y, z: pos.z },
        rot: { x: rot.x, y: rot.y, z: rot.z },
      });
    }
  }

  /**
   * The flights in the air right now, as plain data. Bounded by the
   * level's throwable count (one flight per prop, by the re-throw rule).
   */
  flightSnapshots(): FlightSnapshot[] {
    return this.flights.map((f) => ({
      id: f.id,
      from: { x: f.from.x, y: f.from.y, z: f.from.z },
      to: { x: f.to.x, y: f.to.y, z: f.to.z },
      t: f.t,
      duration: f.duration,
      arc: f.arc,
    }));
  }

  /**
   * Resume one flight from a snapshot (a late joiner meeting a prop
   * already in the air). The curve is a pure function of from/to/t/
   * duration/arc, and rotation is spin × elapsed, so restoring those
   * continues the identical trajectory and lands into the landed
   * record normally. The object's rotation is advanced by the elapsed
   * part, which assumes it still stands at its throw-start pose — true
   * of a freshly built scene. Invalid snapshots and missing objects
   * are refused (false), never thrown. A duplicate restore for the
   * same prop replaces the flight already carrying it.
   */
  restoreFlight(scene: THREE.Object3D, snap: FlightSnapshot): boolean {
    const s = snap as FlightSnapshot | null;
    if (!s || typeof s.id !== 'string' || s.id.length === 0) return false;
    const finiteVec = (v: { x: number; y: number; z: number } | undefined) =>
      !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    if (!finiteVec(s.from) || !finiteVec(s.to)) return false;
    if (!Number.isFinite(s.t) || s.t < 0 || s.t > 1) return false;
    if (!Number.isFinite(s.duration) || s.duration <= 0) return false;
    if (!Number.isFinite(s.arc) || s.arc < 0) return false;
    const object = scene.getObjectByName('prop:' + s.id);
    if (!object) return false;
    for (let i = this.flights.length - 1; i >= 0; i--) {
      if (this.flights[i]!.object === object) this.flights.splice(i, 1);
    }
    this.landed.delete(s.id);
    const spin = SPIN.clone();
    const elapsed = s.t * s.duration;
    object.rotation.x += spin.x * elapsed;
    object.rotation.y += spin.y * elapsed;
    object.rotation.z += spin.z * elapsed;
    this.flights.push({
      object,
      id: s.id,
      from: new THREE.Vector3(s.from.x, s.from.y, s.from.z),
      to: new THREE.Vector3(s.to.x, s.to.y, s.to.z),
      t: s.t,
      duration: s.duration,
      arc: s.arc,
      spin,
    });
    return true;
  }

  /**
   * Put every landed prop where it came to rest in this scene (a late
   * joiner whose props still stand at their spawn poses). Returns how
   * many were applied; ids with no such object are skipped.
   */
  applyLanded(scene: THREE.Object3D): number {
    let applied = 0;
    for (const [id, tr] of this.landed) {
      const object = scene.getObjectByName('prop:' + id);
      if (!object) continue;
      object.position.set(tr.pos.x, tr.pos.y, tr.pos.z);
      object.rotation.set(tr.rot.x, tr.rot.y, tr.rot.z);
      applied++;
    }
    return applied;
  }

  /** Forget every object in the air, and where any of them landed. */
  clear(): void {
    this.flights.length = 0;
    this.landed.clear();
  }
}
