/**
 * The voodoo doll: the ghost's third tell.
 *
 * The ghost manifests the doll in the room it is standing in. Nothing in the
 * level owns a doll — the level generator never bakes one — so the doll has to
 * be a real object that the game layer spawns into the scene when the
 * 'ghostDoll' world event arrives, and takes away again afterwards.
 *
 * THE MODEL
 * Built from primitives, the same way the bone, the urn and the relic are
 * built in src/game/objectives/meshes.ts: a handful of geometries and a
 * handful of MeshStandardMaterials, no textures and no loaders. It is an
 * articulated doll, not a sack:
 *
 *   torso     a narrow waisted linen sack, flattened front to back
 *   head      a large egg-shaped head on a short neck, with a burlap cap
 *   limbs     dark wooden sticks, two arms and two legs, each with a ball
 *             joint at shoulder, elbow, hip, knee, ankle, plus ball hands/feet
 *   wraps     coarse burlap bands and dark red thread cords around the torso,
 *             forearm, upper arm, thigh and shin, plus a neck ribbon
 *   face      two black button eyes with a thread cross each, five stitched
 *             mouth lines
 *   pins      three steel pins with red thread heads: two in the chest, one
 *             through the side of the head
 *
 * Parts are merged per material into six meshes, so the whole doll is six
 * draw calls rather than one per limb joint.
 *
 * The origin sits on the floor, so the lowest point of the model is at local
 * y = 0 and the caller can place it with `group.position.set(x, floorY, z)`.
 *
 * THE SIZE
 * About 29.4 cm tall to the cap, 18.7 cm across the hands and 7 cm deep, so
 * the silhouette is a humanoid with arms held out, not a rounded lump.
 *
 * THE LIGHT
 * Every material carries a weak emissive term — enough for the doll to catch
 * a torch sweep or a night-vision glance, far too weak to read as a beacon.
 * The button eyes carry a colder, slightly stronger term, so the one detail a
 * player actually stares at is the first thing they find in the dark. The
 * thread is a dark red that reads at two metres.
 */

import * as THREE from 'three';
import { Presence, disposeTree, mergedMesh, placed, trackMaterials } from './common.js';
import type { SpawnableProp } from './manifest.js';

/** Height of the doll from the soles to the crown, in metres. */
export const DOLL_HEIGHT = 0.294;

/** Radius of the button eyes, in metres. */
const EYE_RADIUS = 0.0068;

const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** A tapered limb stick between two joints. */
function stick(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number,
  sides = 6,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const length = dir.length();
  const geometry = new THREE.CylinderGeometry(radiusB, radiusA, length, sides);
  const quaternion = new THREE.Quaternion().setFromUnitVectors(
    UP,
    dir.clone().normalize(),
  );
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
    quaternion,
    new THREE.Vector3(1, 1, 1),
  );
  geometry.applyMatrix4(matrix);
  return geometry;
}

/** A torus band (or partial arc) around an axis, centred at `center`. */
function ringAround(
  center: THREE.Vector3,
  axis: THREE.Vector3,
  radius: number,
  tube: number,
  arc = Math.PI * 2,
  radial = 5,
  tubular = 12,
): THREE.BufferGeometry {
  const geometry = new THREE.TorusGeometry(radius, tube, radial, tubular, arc);
  const quaternion = new THREE.Quaternion().setFromUnitVectors(
    Z_AXIS,
    axis.clone().normalize(),
  );
  const matrix = new THREE.Matrix4().compose(
    center,
    quaternion,
    new THREE.Vector3(1, 1, 1),
  );
  geometry.applyMatrix4(matrix);
  return geometry;
}

/** A ball joint at a point. */
function joint(x: number, y: number, z: number, radius: number): THREE.BufferGeometry {
  return placed(new THREE.SphereGeometry(radius, 8, 6), x, y, z);
}

/**
 * Builds the voodoo doll model. The origin is on the floor, under the feet.
 */
export function createDollMesh(): THREE.Group {
  const group = new THREE.Group();

  // Dirty linen for the body: the cloth of a doll that has been in the bag
  // with the other one for a long time.
  const cloth = new THREE.MeshStandardMaterial({
    name: 'doll:cloth',
    color: 0xb5a78d,
    roughness: 0.94,
    metalness: 0,
    emissive: 0x2e2618,
    emissiveIntensity: 0.18,
  });
  // The dark wooden limb sticks, so the limbs read against the pale torso.
  const wood = new THREE.MeshStandardMaterial({
    name: 'doll:wood',
    color: 0x5f4a33,
    roughness: 0.9,
    metalness: 0,
    emissive: 0x17110b,
    emissiveIntensity: 0.12,
  });
  // Coarse burlap for the cap and the wrapped bands.
  const burlap = new THREE.MeshStandardMaterial({
    name: 'doll:burlap',
    color: 0x8a7654,
    roughness: 0.97,
    metalness: 0,
    emissive: 0x241c12,
    emissiveIntensity: 0.14,
  });
  // Black buttons, glossy enough to catch a highlight.
  const button = new THREE.MeshStandardMaterial({
    name: 'doll:button',
    color: 0x121418,
    roughness: 0.32,
    metalness: 0.08,
    emissive: 0x0e141c,
    emissiveIntensity: 0.5,
  });
  // Dark red thread: mouth, stitches, ribbons, bands and pin heads.
  const thread = new THREE.MeshStandardMaterial({
    name: 'doll:thread',
    color: 0x8a2320,
    roughness: 0.85,
    metalness: 0,
    emissive: 0x260807,
    emissiveIntensity: 0.28,
  });
  // Steel for the pins.
  const steel = new THREE.MeshStandardMaterial({
    name: 'doll:steel',
    color: 0x9aa0a6,
    roughness: 0.34,
    metalness: 0.72,
    emissive: 0x0b0e12,
    emissiveIntensity: 0.12,
  });

  const clothParts: THREE.BufferGeometry[] = [];
  const woodParts: THREE.BufferGeometry[] = [];
  const burlapParts: THREE.BufferGeometry[] = [];
  const buttonParts: THREE.BufferGeometry[] = [];
  const threadParts: THREE.BufferGeometry[] = [];
  const steelParts: THREE.BufferGeometry[] = [];

  // Torso: a lathed sack, narrower at the waist, flattened front to back.
  const torsoProfile = [
    new THREE.Vector2(0, 0.1),
    new THREE.Vector2(0.02, 0.1),
    new THREE.Vector2(0.026, 0.108),
    new THREE.Vector2(0.0285, 0.122),
    new THREE.Vector2(0.029, 0.14),
    new THREE.Vector2(0.0275, 0.158),
    new THREE.Vector2(0.029, 0.176),
    new THREE.Vector2(0.031, 0.19),
    new THREE.Vector2(0.026, 0.198),
    new THREE.Vector2(0.018, 0.204),
    new THREE.Vector2(0, 0.204),
  ];
  clothParts.push(new THREE.LatheGeometry(torsoProfile, 16).scale(1, 1, 0.76));

  // Neck and head. The head is deliberately large: doll proportions.
  clothParts.push(
    placed(new THREE.CylinderGeometry(0.0105, 0.0115, 0.022, 10), 0, 0.205, 0),
  );
  const HEAD_Y = 0.252;
  clothParts.push(
    placed(new THREE.SphereGeometry(0.038, 16, 12).scale(1, 1.08, 0.95), 0, HEAD_Y, 0),
  );

  // Ribbon around the neck.
  threadParts.push(
    ringAround(new THREE.Vector3(0, 0.209, 0), UP, 0.016, 0.0028, Math.PI * 2, 5, 14),
  );

  // Burlap cap over the crown, covering a little over a third of the head.
  burlapParts.push(
    placed(
      new THREE.SphereGeometry(0.0386, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.34).scale(
        1,
        1.08,
        0.95,
      ),
      0,
      HEAD_Y,
      0,
    ),
  );

  // Torso wraps: a coarse burlap waist band and a thin thread chest cord.
  burlapParts.push(
    ringAround(
      new THREE.Vector3(0, 0.14, 0),
      UP,
      0.0288,
      0.0032,
      Math.PI * 2,
      5,
      16,
    ).scale(1, 1, 0.76),
  );
  threadParts.push(
    ringAround(
      new THREE.Vector3(0, 0.186, 0),
      UP,
      0.0305,
      0.0018,
      Math.PI * 2,
      5,
      16,
    ).scale(1, 1, 0.76),
  );

  // Arms: shoulder, elbow, wrist/hand; sticks with ball joints.
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Vector3(side * 0.03, 0.19, 0);
    const elbow = new THREE.Vector3(side * 0.062, 0.158, 0.004);
    const wrist = new THREE.Vector3(side * 0.081, 0.124, 0.011);
    const hand = new THREE.Vector3(side * 0.085, 0.115, 0.013);
    woodParts.push(stick(shoulder, elbow, 0.0058, 0.0052));
    woodParts.push(stick(elbow, wrist, 0.0052, 0.0048));
    clothParts.push(
      joint(shoulder.x, shoulder.y, shoulder.z, 0.0106),
      joint(elbow.x, elbow.y, elbow.z, 0.0088),
      joint(hand.x, hand.y, hand.z, 0.0115),
    );
  }

  // Legs: hip, knee, ankle, foot; sticks with ball joints.
  for (const side of [-1, 1]) {
    const hip = new THREE.Vector3(side * 0.02, 0.104, 0);
    const knee = new THREE.Vector3(side * 0.024, 0.063, 0.004);
    const ankle = new THREE.Vector3(side * 0.026, 0.026, 0.001);
    woodParts.push(stick(hip, knee, 0.0064, 0.0058));
    woodParts.push(stick(knee, ankle, 0.0058, 0.0052));
    clothParts.push(
      joint(hip.x, hip.y, hip.z, 0.0098),
      joint(knee.x, knee.y, knee.z, 0.0084),
      joint(ankle.x, ankle.y, ankle.z, 0.0072),
      placed(
        new THREE.SphereGeometry(0.0105, 8, 6).scale(0.95, 1, 1.5),
        side * 0.026,
        0.0105,
        0.009,
      ),
    );
  }

  // Limb wraps: alternating burlap strips and thin thread cords, partial arcs
  // so they read as thread wound around a limb.
  const forearmBand = new THREE.Vector3().lerpVectors(
    new THREE.Vector3(0.062, 0.158, 0.004),
    new THREE.Vector3(0.081, 0.124, 0.011),
    0.55,
  );
  burlapParts.push(
    ringAround(
      forearmBand,
      new THREE.Vector3(0.081 - 0.062, 0.124 - 0.158, 0.011 - 0.004),
      0.0066,
      0.0018,
      Math.PI * 1.65,
      5,
      10,
    ),
  );
  const upperArmBand = new THREE.Vector3().lerpVectors(
    new THREE.Vector3(-0.03, 0.19, 0),
    new THREE.Vector3(-0.062, 0.158, 0.004),
    0.5,
  );
  threadParts.push(
    ringAround(
      upperArmBand,
      new THREE.Vector3(-0.062 + 0.03, 0.158 - 0.19, 0.004),
      0.0072,
      0.0018,
      Math.PI * 1.6,
      5,
      10,
    ),
  );
  const shinBand = new THREE.Vector3().lerpVectors(
    new THREE.Vector3(0.024, 0.063, 0.004),
    new THREE.Vector3(0.026, 0.026, 0.001),
    0.55,
  );
  burlapParts.push(
    ringAround(
      shinBand,
      new THREE.Vector3(0.026 - 0.024, 0.026 - 0.063, 0.001 - 0.004),
      0.0066,
      0.0018,
      Math.PI * 1.6,
      5,
      10,
    ),
  );
  const thighBand = new THREE.Vector3().lerpVectors(
    new THREE.Vector3(-0.02, 0.104, 0),
    new THREE.Vector3(-0.024, 0.063, 0.004),
    0.5,
  );
  threadParts.push(
    ringAround(
      thighBand,
      new THREE.Vector3(-0.024 + 0.02, 0.063 - 0.104, 0.004),
      0.0072,
      0.0018,
      Math.PI * 1.6,
      5,
      10,
    ),
  );

  // Button eyes, each with a thread cross sewn over it.
  for (const side of [-1, 1]) {
    buttonParts.push(
      placed(
        new THREE.CylinderGeometry(EYE_RADIUS, EYE_RADIUS, 0.0034, 14),
        side * 0.0145,
        0.258,
        0.0328,
        Math.PI / 2,
      ),
    );
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      threadParts.push(
        placed(
          new THREE.BoxGeometry(0.011, 0.0015, 0.0015),
          side * 0.0145,
          0.258,
          0.0346,
          0,
          0,
          angle,
        ),
      );
    }
  }

  // Stitched mouth: a thread line with five stitches across it.
  threadParts.push(
    placed(new THREE.BoxGeometry(0.024, 0.0028, 0.0022), 0, 0.2435, 0.0355),
  );
  for (let i = 0; i < 5; i++) {
    threadParts.push(
      placed(
        new THREE.BoxGeometry(0.002, 0.01, 0.0022),
        -0.009 + i * 0.0045,
        0.244,
        0.0362,
        0,
        0,
        i % 2 === 0 ? 0.4 : -0.4,
      ),
    );
  }

  // Pins driven into the doll, red thread heads proud of the cloth so they
  // read at two metres. Each shaft starts inside the body and runs out.
  const pins: Array<[THREE.Vector3, THREE.Vector3, number]> = [
    [
      new THREE.Vector3(0.006, 0.172, 0.0215),
      new THREE.Vector3(0.15, 0.45, 0.88),
      0.03,
    ],
    [
      new THREE.Vector3(-0.013, 0.15, 0.0205),
      new THREE.Vector3(-0.25, 0.15, 0.956),
      0.027,
    ],
    [new THREE.Vector3(0.03, 0.27, 0.012), new THREE.Vector3(0.72, 0.55, 0.42), 0.026],
  ];
  for (const [surface, direction, length] of pins) {
    const dir = direction.clone().normalize();
    const start = surface.clone().addScaledVector(dir, -0.008);
    const tip = surface.clone().addScaledVector(dir, length);
    steelParts.push(stick(start, tip, 0.0009, 0.001, 5));
    threadParts.push(
      placed(new THREE.SphereGeometry(0.0034, 8, 6), tip.x, tip.y, tip.z),
    );
  }

  group.add(mergedMesh(clothParts, cloth, 'doll:cloth'));
  group.add(mergedMesh(woodParts, wood, 'doll:wood'));
  group.add(mergedMesh(burlapParts, burlap, 'doll:burlap'));
  group.add(mergedMesh(buttonParts, button, 'doll:buttons'));
  group.add(mergedMesh(threadParts, thread, 'doll:thread'));
  group.add(mergedMesh(steelParts, steel, 'doll:steel'));

  group.name = 'prop:doll';
  return group;
}

/**
 * Creates a voodoo doll the game layer can put into the world.
 *
 * The returned prop owns its own geometry and materials; dispose() gives both
 * back to the GPU.
 */
export function createDoll(): SpawnableProp {
  const group = createDollMesh();
  const presence = new Presence(group);
  trackMaterials(presence, group);

  return {
    id: 'doll',
    group,
    setPosition(p) {
      group.position.set(p.x, p.y, p.z);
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
