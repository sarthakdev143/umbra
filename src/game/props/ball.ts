/**
 * The ghost's ball.
 *
 * The first tell: the ghost nudges a ball across the floor and the player has
 * to see it move. The level bakes its balls into the merged level meshes, so
 * a ball that has to travel needs to be an object of its own — this one.
 *
 * THE MODEL
 * A true sphere of radius 0.115 m, one draw call. Its two-tone panels are
 * six alternating leather gores (pale canvas and faded oxblood) written as
 * per-vertex colours on a non-indexed sphere, so the seams are crisp without
 * a second material or a protruding ring. The whole ball fits inside its
 * radius: nothing sticks out past 0.115 m. The origin is on the floor under
 * the ball, so its lowest point is at local y = 0.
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

/** Radius of the ball, in metres. Must equal the level ball's 0.115 m. */
export const BALL_RADIUS = 0.115;

/** The two panel tones: aged canvas and worn oxblood leather. */
const TONE_LIGHT = new THREE.Color(0xd6c9ad);
const TONE_DARK = new THREE.Color(0x93452f);

/** How many leather gores run pole to pole. */
const GORES = 6;

/** Builds the panel-coloured sphere geometry, centred on its own origin. */
function panelSphere(): THREE.BufferGeometry {
  const indexed = new THREE.SphereGeometry(BALL_RADIUS, 24, 16);
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const sectorWidth = (Math.PI * 2) / GORES;

  // Colour each triangle by its centroid's longitude, so every gore boundary
  // falls exactly on a column of vertices and the seam is sharp.
  for (let i = 0; i < positions.count; i += 3) {
    const cx = (positions.getX(i) + positions.getX(i + 1) + positions.getX(i + 2)) / 3;
    const cz = (positions.getZ(i) + positions.getZ(i + 1) + positions.getZ(i + 2)) / 3;
    const angle = Math.atan2(cz, cx);
    const sector = Math.floor((angle + Math.PI) / sectorWidth + 1e-6) % GORES;
    const tone = sector % 2 === 0 ? TONE_LIGHT : TONE_DARK;
    for (let k = 0; k < 3; k++) {
      const j = (i + k) * 3;
      colors[j] = tone.r;
      colors[j + 1] = tone.g;
      colors[j + 2] = tone.b;
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Builds the ball model.
 *
 * The origin is on the floor, under the ball, so the caller can place it with
 * `group.position.set(x, floorY, z)` exactly like the level's own ball prop.
 */
export function createBallMesh(): THREE.Group {
  const group = new THREE.Group();

  // An old leather-panelled ball, not a steel bearing: the shell is dull and
  // warm. The faint emissive keeps it findable in the dark without making it
  // a light source — and it is warm, because amber is the only colour that
  // glows in this game.
  const shell = new THREE.MeshStandardMaterial({
    name: 'ball:shell',
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    emissive: 0x241d13,
    emissiveIntensity: 0.22,
  });

  // The inner node spins about the centre of the sphere, so the ball rolls
  // instead of pivoting around its contact point with the floor.
  const spin = new THREE.Group();
  spin.name = 'ball:spin';
  spin.position.y = BALL_RADIUS;
  group.add(spin);

  const ball = new THREE.Mesh(panelSphere(), shell);
  ball.name = 'ball:shell';
  ball.castShadow = false;
  ball.receiveShadow = false;
  spin.add(ball);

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
