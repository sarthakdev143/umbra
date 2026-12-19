/**
 * The ghost's ball.
 *
 * The first tell: the ghost nudges a ball across the floor and the player has
 * to see it move. The level bakes its balls into the merged level meshes, so
 * a ball that has to travel needs to be an object of its own — this one.
 *
 * ROLLING
 * setPosition() does not only move the ball: it also rolls it. The ball is
 * built around a second, inner node whose origin sits at the centre of the
 * sphere, and every move rotates that inner node about the axis perpendicular
 * to the direction of travel by the distance travelled over the radius. A ball
 * that slides sideways without turning looks like a prop being teleported; a
 * ball that turns as it goes looks like it was pushed.
 */

import * as THREE from 'three';
import { Presence, disposeTree, trackMaterials } from './common.js';
import type { SpawnableProp } from './manifest.js';

/** Radius of the ball, in metres. */
const BALL_RADIUS = 0.115;

/**
 * Builds the ball model.
 *
 * The origin is on the floor, under the ball, so the caller can place it with
 * `group.position.set(x, floorY, z)` exactly like the level's own ball prop.
 */
export function createBallMesh(): THREE.Group {
  const group = new THREE.Group();

  // An old rubber ball, not a steel bearing: the shell is dull and warm,
  // and the band round it is a worn leather strap. The faint emissive keeps
  // it findable in the dark without making it a light source — and it is
  // warm, because amber is the only colour that glows in this game.
  const shell = new THREE.MeshStandardMaterial({
    color: 0xc7bda9,
    roughness: 0.82,
    metalness: 0.0,
    emissive: 0x241d13,
    emissiveIntensity: 0.22,
  });
  const band = new THREE.MeshStandardMaterial({
    color: 0x6e5c46,
    roughness: 0.74,
    metalness: 0.12,
    emissive: 0x1a140b,
    emissiveIntensity: 0.2,
  });

  // The inner node spins about the centre of the sphere, so the ball rolls
  // instead of pivoting around its contact point with the floor.
  const spin = new THREE.Group();
  spin.position.y = BALL_RADIUS;
  group.add(spin);

  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 18, 14), shell);
  ball.castShadow = false;
  ball.receiveShadow = false;
  spin.add(ball);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(BALL_RADIUS - 0.002, 0.016, 6, 20),
    band,
  );
  ring.rotation.x = Math.PI / 2;
  ring.castShadow = false;
  ring.receiveShadow = false;
  spin.add(ring);

  group.name = 'prop:ball';
  return group;
}

/**
 * Creates the ghost's ball. Move it with setPosition(); it rolls as it goes.
 */
export function createBall(): SpawnableProp {
  const group = createBallMesh();
  const presence = new Presence(group);
  trackMaterials(presence, group);

  const spin = group.children[0];
  const axis = new THREE.Vector3();

  return {
    id: 'ball',
    group,
    setPosition(p) {
      const dx = p.x - group.position.x;
      const dz = p.z - group.position.z;
      group.position.set(p.x, p.y, p.z);

      const travelled = Math.hypot(dx, dz);
      if (travelled <= 1e-6 || !(spin instanceof THREE.Group)) return;

      // Roll about the axis perpendicular to the direction of travel.
      axis.set(dz, 0, -dx).normalize();
      spin.rotateOnWorldAxis(axis, travelled / BALL_RADIUS);
    },
    setPresence(v) {
      presence.set(v);
    },
    dispose() {
      group.removeFromParent();
      disposeTree(group);
    },
  };
}
