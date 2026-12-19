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

/** The objects in flight. */
export class ThrownProps {
  private readonly flights: Flight[] = [];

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
    const from = object.position.clone();
    const target = new THREE.Vector3(to.x, from.y, to.z);
    const distance = from.distanceTo(target);
    this.flights.push({
      object,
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
      if (flight.t >= 1) this.flights.splice(i, 1);
    }
  }

  /** Forget every object in the air. */
  clear(): void {
    this.flights.length = 0;
  }
}
