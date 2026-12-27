/**
 * Equipment device meshes and world evidence decals.
 *
 * CRITIQUE.md names two absences no HUD can fix: "the held tool" (a hand, a
 * torch, an EMF meter, a spirit box - none of it appeared in any frame) and
 * "evidence you can see" (evidence was rows and checkboxes, never a thing in
 * the room). This module builds both from primitives merged per material, the
 * same way the objective items and the spawnable props are built: no textures,
 * no loaders, no network payload, only flat MeshStandardMaterials.
 *
 * EVERY TOOL (createToolMesh) is one group of one to three meshes named
 * 'tool:<id>', resting on its own local floor: the lowest vertex is at y = 0,
 * so a caller places it with `group.position.set(x, floorY, z)` or mounts it
 * on a held-tool anchor. The triangle budget is 800 per tool and the bounding
 * boxes of the thirteen tools are pairwise distinct (see
 * tools/inspect-equipment.ts). Unknown ids return null rather than a
 * placeholder, so a caller drifted from the roster fails visibly.
 *
 * EVERY DECAL (createEvidenceDecal) lies on its local XZ plane with its origin
 * on the surface it marks and its lowest vertex at y = 0. A caller puts it on
 * a floor with position alone and on a wall or door with rotation. Decals are
 * merged per material; only the freezing breath is translucent. Unknown kinds
 * return null.
 *
 * Neither factory adds lights, shadows, textures or network state.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The kinds of world evidence decal this module can build. */
export const DECAL_KINDS = [
  'writing',
  'handprint',
  'footprints',
  'salt',
  'freezing',
] as const;

/** A decal kind: ghost writing, UV handprint, UV footprints, disturbed salt or freezing breath. */
export type DecalKind = (typeof DECAL_KINDS)[number];

/** Rotates a geometry about X, Y, Z in place and then translates it. */
function placed(
  geometry: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  if (rx !== 0) geometry.rotateX(rx);
  if (ry !== 0) geometry.rotateY(ry);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

/** Merges parts into one named, shadow-free mesh for one material. */
function merge(
  geometries: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const merged = mergeGeometries(geometries, false);
  if (merged === null) throw new Error('equipment geometry merge failed: ' + name);
  for (const geometry of geometries) geometry.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** A flat-coloured MeshStandardMaterial with a stable name. */
function standard(
  name: string,
  color: number,
  roughness: number,
  metalness = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness });
}

/** A low-poly cylinder stretched along Z from `z0` to `z1` at height `y`. */
function rodZ(
  rBack: number,
  rFront: number,
  z0: number,
  z1: number,
  y: number,
  segments: number,
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(rFront, rBack, z1 - z0, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, y, (z0 + z1) / 2);
  return geometry;
}

/* ------------------------------------------------------------------ tools */

function createFlashlightMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:flashlight';
  const body = new THREE.MeshStandardMaterial({
    name: 'tool:flashlight:body',
    color: 0x2c2e33,
    roughness: 0.5,
    metalness: 0.45,
  });
  const lens = new THREE.MeshStandardMaterial({
    name: 'tool:flashlight:lens',
    color: 0x3a2c17,
    roughness: 0.25,
    metalness: 0.1,
    emissive: 0xffcf86,
    emissiveIntensity: 2.4,
  });
  group.add(
    merge(
      [
        rodZ(0.022, 0.022, -0.085, 0.045, 0.022, 12),
        rodZ(0.0245, 0.0245, -0.05, -0.02, 0.0245, 12),
        rodZ(0.024, 0.032, 0.045, 0.1, 0.032, 12),
        rodZ(0.033, 0.033, 0.094, 0.104, 0.032, 12),
      ],
      body,
      'tool:flashlight:body',
    ),
    merge([rodZ(0.026, 0.026, 0.096, 0.102, 0.032, 12)], lens, 'tool:flashlight:lens'),
  );
  return group;
}

function createEmfMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:emf';
  const leds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    leds.push(
      placed(
        new THREE.BoxGeometry(0.007, 0.004, 0.008),
        -0.022 + i * 0.011,
        0.028,
        -0.02,
      ),
    );
  }
  group.add(
    merge(
      [
        placed(new THREE.BoxGeometry(0.072, 0.026, 0.115), 0, 0.013, 0),
        placed(new THREE.BoxGeometry(0.078, 0.01, 0.03), 0, 0.005, -0.035),
        placed(
          new THREE.CylinderGeometry(0.003, 0.003, 0.055, 8),
          -0.028,
          0.0535,
          -0.048,
          0,
          0,
          0.12,
        ),
      ],
      standard('tool:emf:body', 0x33363c, 0.6, 0.25),
      'tool:emf:body',
    ),
    merge(
      [placed(new THREE.BoxGeometry(0.036, 0.004, 0.032), 0.01, 0.028, 0.028)],
      // Green-lit screen (remote-tool audit, round 7): the old pale panel
      // was dead glass that made every boxy tool read as one dark box.
      new THREE.MeshStandardMaterial({
        name: 'tool:emf:screen',
        color: 0x0d2a16,
        roughness: 0.35,
        metalness: 0.05,
        emissive: 0x2aff66,
        emissiveIntensity: 0.9,
      }),
      'tool:emf:screen',
    ),
    merge(
      leds,
      new THREE.MeshStandardMaterial({
        name: 'tool:emf:leds',
        color: 0x1b1a12,
        roughness: 0.4,
        emissive: 0xffb020,
        emissiveIntensity: 1.6,
      }),
      'tool:emf:leds',
    ),
  );
  return group;
}

function createSpiritboxMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:spiritbox';
  // Speaker grille slats and the tuning knob share one trim material.
  const trim: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    trim.push(
      placed(new THREE.BoxGeometry(0.044, 0.004, 0.006), 0, 0.03, -0.005 + i * 0.01),
    );
  }
  trim.push(
    placed(new THREE.CylinderGeometry(0.01, 0.01, 0.014, 10), -0.02, 0.035, -0.042),
  );
  group.add(
    merge(
      [placed(new THREE.BoxGeometry(0.066, 0.028, 0.13), 0, 0.014, 0)],
      standard('tool:spiritbox:body', 0x2d2f35, 0.65, 0.2),
      'tool:spiritbox:body',
    ),
    merge(
      trim,
      standard('tool:spiritbox:trim', 0x6b6e74, 0.45, 0.35),
      'tool:spiritbox:trim',
    ),
    merge(
      [
        placed(new THREE.BoxGeometry(0.007, 0.003, 0.007), 0.02, 0.0295, -0.044),
        placed(new THREE.BoxGeometry(0.007, 0.003, 0.007), 0.009, 0.0295, -0.044),
        // Red signal bar across the top face (remote-tool audit): the two
        // dots alone vanished at partner distance.
        placed(new THREE.BoxGeometry(0.04, 0.003, 0.008), 0, 0.0295, 0.045),
      ],
      new THREE.MeshStandardMaterial({
        name: 'tool:spiritbox:led',
        color: 0x2a1010,
        roughness: 0.4,
        emissive: 0xff3d2a,
        emissiveIntensity: 1.6,
      }),
      'tool:spiritbox:led',
    ),
  );
  return group;
}

function createThermometerMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:thermometer';
  const tip = new THREE.ConeGeometry(0.005, 0.016, 8);
  tip.rotateX(-Math.PI / 2);
  tip.translate(0, 0.02, -0.108);
  group.add(
    merge(
      [
        placed(new THREE.BoxGeometry(0.07, 0.044, 0.085), 0, 0.022, 0.05),
        placed(new THREE.BoxGeometry(0.014, 0.004, 0.012), 0.02, 0.046, 0.022),
      ],
      standard('tool:thermometer:body', 0x2f3238, 0.6, 0.2),
      'tool:thermometer:body',
    ),
    merge(
      [
        rodZ(0.005, 0.005, -0.1, 0.012, 0.02, 8),
        rodZ(0.012, 0.012, 0.008, 0.02, 0.02, 8),
        tip,
      ],
      standard('tool:thermometer:probe', 0xb9bec4, 0.3, 0.85),
      'tool:thermometer:probe',
    ),
    merge(
      [placed(new THREE.BoxGeometry(0.046, 0.004, 0.046), -0.006, 0.046, 0.054)],
      // Blue-lit display (remote-tool audit): pale dead glass before.
      new THREE.MeshStandardMaterial({
        name: 'tool:thermometer:display',
        color: 0x0a1e35,
        roughness: 0.35,
        metalness: 0.05,
        emissive: 0x3d8bff,
        emissiveIntensity: 0.9,
      }),
      'tool:thermometer:display',
    ),
  );
  return group;
}

function createUVTorchMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:uv';
  group.add(
    merge(
      [
        rodZ(0.022, 0.022, -0.075, 0.035, 0.022, 12),
        rodZ(0.024, 0.024, -0.033, -0.007, 0.024, 12),
        rodZ(0.022, 0.029, 0.035, 0.08, 0.029, 12),
      ],
      standard('tool:uv:body', 0x24262b, 0.5, 0.4),
      'tool:uv:body',
    ),
    merge(
      [rodZ(0.025, 0.025, 0.078, 0.084, 0.029, 12)],
      new THREE.MeshStandardMaterial({
        name: 'tool:uv:lens',
        color: 0x2a1645,
        roughness: 0.2,
        metalness: 0.1,
        emissive: 0x8a4dff,
        emissiveIntensity: 2.6,
      }),
      'tool:uv:lens',
    ),
  );
  return group;
}

function createCameraMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:camera';
  group.add(
    merge(
      [
        placed(new THREE.BoxGeometry(0.1, 0.07, 0.13), 0, 0.035, -0.01),
        placed(new THREE.BoxGeometry(0.095, 0.012, 0.024), 0, 0.106, -0.02),
        placed(new THREE.BoxGeometry(0.014, 0.03, 0.024), -0.04, 0.085, -0.02),
        placed(new THREE.BoxGeometry(0.014, 0.03, 0.024), 0.04, 0.085, -0.02),
        placed(new THREE.BoxGeometry(0.032, 0.026, 0.028), -0.03, 0.083, -0.055),
        rodZ(0.03, 0.03, 0.052, 0.097, 0.045, 12),
        rodZ(0.035, 0.035, 0.088, 0.1, 0.045, 12),
      ],
      standard('tool:camera:body', 0x1f2125, 0.6, 0.3),
      'tool:camera:body',
    ),
    merge(
      [rodZ(0.024, 0.024, 0.098, 0.104, 0.045, 12)],
      standard('tool:camera:lens', 0x16222e, 0.15, 0.6),
      'tool:camera:lens',
    ),
    merge(
      [placed(new THREE.BoxGeometry(0.012, 0.006, 0.012), 0.034, 0.073, 0.05)],
      new THREE.MeshStandardMaterial({
        name: 'tool:camera:rec',
        color: 0x3a0a08,
        roughness: 0.4,
        emissive: 0xff2a1a,
        emissiveIntensity: 2.4,
      }),
      'tool:camera:rec',
    ),
  );
  return group;
}

function createDotsMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:dots';
  const stand: THREE.BufferGeometry[] = [
    placed(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), 0, 0.22, 0),
    placed(new THREE.BoxGeometry(0.1, 0.06, 0.09), 0, 0.265, 0),
  ];
  // Three splayed tripod legs, each ending in a pad that touches the floor.
  for (let k = 0; k < 3; k++) {
    const angle = (k * Math.PI * 2) / 3 + Math.PI / 2;
    const fx = Math.cos(angle) * 0.11;
    const fz = Math.sin(angle) * 0.11;
    const leg = new THREE.CylinderGeometry(0.006, 0.006, 0.225, 6);
    const dir = new THREE.Vector3(-fx, 0.225 - 0.008, -fz);
    leg.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir.clone().normalize(),
      ),
    );
    leg.translate(fx / 2, (0.225 + 0.008) / 2, fz / 2);
    stand.push(leg, placed(new THREE.SphereGeometry(0.008, 6, 4), fx, 0.008, fz));
  }
  group.add(
    merge(stand, standard('tool:dots:stand', 0x2a2c30, 0.5, 0.5), 'tool:dots:stand'),
    merge(
      [rodZ(0.024, 0.024, 0.045, 0.065, 0.265, 12)],
      new THREE.MeshStandardMaterial({
        name: 'tool:dots:lens',
        color: 0x0d2a17,
        roughness: 0.25,
        metalness: 0.1,
        emissive: 0x35ff6a,
        emissiveIntensity: 2.2,
      }),
      'tool:dots:lens',
    ),
  );
  return group;
}

function createCandleMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:candle';
  group.add(
    merge(
      [
        placed(new THREE.CylinderGeometry(0.054, 0.05, 0.012, 12), 0, 0.006, 0),
        placed(new THREE.CylinderGeometry(0.002, 0.002, 0.018, 6), 0, 0.136, 0),
      ],
      standard('tool:candle:dish', 0x4a3f2e, 0.55, 0.6),
      'tool:candle:dish',
    ),
    merge(
      [
        placed(new THREE.CylinderGeometry(0.026, 0.029, 0.115, 12), 0, 0.0695, 0),
        placed(new THREE.CylinderGeometry(0.03, 0.028, 0.01, 12), 0, 0.124, 0),
      ],
      standard('tool:candle:wax', 0xe8dcc0, 0.7),
      'tool:candle:wax',
    ),
    merge(
      [placed(new THREE.ConeGeometry(0.012, 0.046, 8), 0, 0.159, 0)],
      new THREE.MeshStandardMaterial({
        name: 'tool:candle:flame',
        color: 0x5a3410,
        roughness: 0.4,
        emissive: 0xffb04a,
        emissiveIntensity: 2.8,
      }),
      'tool:candle:flame',
    ),
  );
  return group;
}

function createCrucifixMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:crucifix';
  group.add(
    merge(
      [
        placed(new THREE.BoxGeometry(0.022, 0.165, 0.016), 0, 0.0965, 0),
        placed(new THREE.BoxGeometry(0.096, 0.022, 0.016), 0, 0.122, 0),
        placed(new THREE.BoxGeometry(0.062, 0.014, 0.044), 0, 0.007, 0),
      ],
      standard('tool:crucifix:metal', 0x7c6a45, 0.45, 0.75),
      'tool:crucifix:metal',
    ),
    merge(
      [
        rodZ(0.015, 0.015, -0.011, 0.011, 0.122, 10),
        placed(new THREE.BoxGeometry(0.034, 0.014, 0.006), 0, 0.16, 0.01),
      ],
      standard('tool:crucifix:iron', 0x2f2c29, 0.6, 0.6),
      'tool:crucifix:iron',
    ),
  );
  return group;
}

function createSmudgeMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:smudge';
  const sticks: THREE.BufferGeometry[] = [];
  const bundle: [number, number, number, number][] = [
    [0, 0.006, -0.006, 0.006],
    [-0.011, 0.017, 0.004, 0.006],
    [0.011, 0.017, -0.004, 0.006],
    [0, 0.028, 0.005, 0.006],
    [-0.005, 0.036, -0.004, 0.0052],
  ];
  for (const [, y, z, radius] of bundle)
    sticks.push(rodZ(radius, radius, z - 0.085, z + 0.085, y, 6));
  group.add(
    merge(sticks, standard('tool:smudge:sticks', 0x6b6a45, 0.95), 'tool:smudge:sticks'),
    merge(
      [placed(new THREE.TorusGeometry(0.019, 0.003, 5, 10), 0, 0.022, 0.022)],
      standard('tool:smudge:twine', 0x7a3b2e, 0.9),
      'tool:smudge:twine',
    ),
    merge(
      [placed(new THREE.SphereGeometry(0.011, 6, 4), 0, 0.019, 0.088)],
      new THREE.MeshStandardMaterial({
        name: 'tool:smudge:ember',
        color: 0x4a1c08,
        roughness: 0.6,
        emissive: 0xff6a1a,
        emissiveIntensity: 2.6,
      }),
      'tool:smudge:ember',
    ),
  );
  return group;
}

function createPillsMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:pills';
  group.add(
    merge(
      [placed(new THREE.CylinderGeometry(0.029, 0.03, 0.075, 12), 0, 0.0375, 0)],
      standard('tool:pills:bottle', 0xc27a32, 0.35, 0.05),
      'tool:pills:bottle',
    ),
    merge(
      [placed(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 12), 0, 0.086, 0)],
      standard('tool:pills:cap', 0xe8e3d8, 0.6),
      'tool:pills:cap',
    ),
    merge(
      [
        placed(
          new THREE.CylinderGeometry(0.0308, 0.0308, 0.04, 12, 1, true),
          0,
          0.04,
          0,
        ),
      ],
      standard('tool:pills:label', 0xefe6cf, 0.85),
      'tool:pills:label',
    ),
  );
  return group;
}

function createBookMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:book';
  const left = new THREE.BoxGeometry(0.118, 0.014, 0.176);
  left.rotateZ(0.1);
  left.translate(-0.065, 0.021, 0);
  const right = new THREE.BoxGeometry(0.118, 0.014, 0.176);
  right.rotateZ(-0.1);
  right.translate(0.065, 0.021, 0);
  group.add(
    merge(
      [
        placed(new THREE.BoxGeometry(0.27, 0.008, 0.19), 0, 0.004, 0),
        placed(new THREE.BoxGeometry(0.03, 0.014, 0.194), 0, 0.007, 0),
      ],
      standard('tool:book:cover', 0x3b2a20, 0.8),
      'tool:book:cover',
    ),
    merge([left, right], standard('tool:book:pages', 0xe9e0c8, 0.9), 'tool:book:pages'),
    merge(
      [placed(new THREE.BoxGeometry(0.012, 0.003, 0.07), 0.018, 0.01, 0.112)],
      standard('tool:book:ribbon', 0x8c2f2a, 0.85),
      'tool:book:ribbon',
    ),
  );
  return group;
}

/**
 * Builds the device mesh for a tool id, resting on local y = 0.
 *
 * Returns null for an unknown tool id: there is no generic placeholder
 * device, so a caller that has drifted from the roster fails visibly.
 */
export function createToolMesh(toolId: string): THREE.Group | null {
  switch (toolId) {
    case 'flashlight':
      return createFlashlightMesh();
    case 'emf':
      return createEmfMesh();
    case 'spiritbox':
      return createSpiritboxMesh();
    case 'thermometer':
      return createThermometerMesh();
    case 'salt':
      return createSaltMesh();
    case 'uv':
      return createUVTorchMesh();
    case 'camera':
      return createCameraMesh();
    case 'dots':
      return createDotsMesh();
    case 'candle':
      return createCandleMesh();
    case 'crucifix':
      return createCrucifixMesh();
    case 'smudge':
      return createSmudgeMesh();
    case 'pills':
      return createPillsMesh();
    case 'book':
      return createBookMesh();
    default:
      return null;
  }
}

function createSaltMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tool:salt';
  group.add(
    merge(
      [placed(new THREE.CylinderGeometry(0.037, 0.039, 0.072, 12), 0, 0.036, 0)],
      standard('tool:salt:shaker', 0x8b98a3, 0.8),
      'tool:salt:shaker',
    ),
    merge(
      [placed(new THREE.CylinderGeometry(0.041, 0.041, 0.018, 12), 0, 0.081, 0)],
      standard('tool:salt:cap', 0xa9adb2, 0.35, 0.75),
      'tool:salt:cap',
    ),
    merge(
      [
        placed(
          new THREE.CylinderGeometry(0.0395, 0.0395, 0.034, 12, 1, true),
          0,
          0.036,
          0,
        ),
      ],
      standard('tool:salt:label', 0xefe6cf, 0.85),
      'tool:salt:label',
    ),
  );
  return group;
}

/* ----------------------------------------------------------------- decals */

/** A flattened ellipsoid on the decal plane. */
function blob(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  rotationY = 0,
  widthSegments = 8,
  heightSegments = 6,
): THREE.BufferGeometry {
  return placed(
    new THREE.SphereGeometry(1, widthSegments, heightSegments).scale(rx, ry, rz),
    x,
    y,
    z,
    0,
    rotationY,
    0,
  );
}

/** One wavering ink stroke in the XZ plane, a tube and not a canvas. */
function scribbleStroke(
  zBase: number,
  phase: number,
  radius: number,
  length: number,
): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    points.push(
      new THREE.Vector3(
        -length / 2 + t * length,
        0.005 + Math.sin(t * Math.PI * 3 + phase) * 0.0012,
        zBase +
          Math.sin(t * Math.PI * 2.3 + phase) * 0.018 +
          Math.sin(t * Math.PI * 5 + phase * 1.7) * 0.006,
      ),
    );
  }
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points),
    14,
    radius,
    4,
    false,
  );
}

function createWritingDecal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decal:writing';
  const ink = new THREE.MeshStandardMaterial({
    name: 'decal:writing:ink',
    color: 0x14121a,
    roughness: 0.85,
    emissive: 0x4b3a66,
    emissiveIntensity: 0.45,
  });
  group.add(
    merge(
      [
        scribbleStroke(-0.042, 0.4, 0.0032, 0.15),
        scribbleStroke(0, 2.1, 0.003, 0.13),
        scribbleStroke(0.042, 4.3, 0.0034, 0.14),
      ],
      ink,
      'decal:writing:ink',
    ),
  );
  return group;
}

function createHandprintDecal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decal:handprint';
  const uv = new THREE.MeshStandardMaterial({
    name: 'decal:handprint:uv',
    color: 0x5a35a8,
    roughness: 0.7,
    emissive: 0x9a5cff,
    emissiveIntensity: 1.5,
  });
  const parts: THREE.BufferGeometry[] = [blob(0.036, 0.011, 0.042, 0, 0.011, 0.022)];
  const fingers: [number, number, number, number][] = [
    [-0.029, -0.046, 0.18, 0.034],
    [-0.01, -0.054, 0.06, 0.038],
    [0.009, -0.05, -0.08, 0.035],
    [0.026, -0.04, -0.24, 0.028],
    [-0.049, 0.008, 0.95, 0.03],
  ];
  for (const [x, z, angle, length] of fingers) {
    parts.push(blob(0.0098, 0.008, length, x, 0.008, z, angle));
  }
  group.add(merge(parts, uv, 'decal:handprint:uv'));
  return group;
}

function createFootprintsDecal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decal:footprints';
  const uv = new THREE.MeshStandardMaterial({
    name: 'decal:footprints:uv',
    color: 0x5b4a9a,
    roughness: 0.75,
    emissive: 0x8a6cff,
    emissiveIntensity: 1,
  });
  const parts: THREE.BufferGeometry[] = [];
  const feet: [number, number, number][] = [
    [-0.052, -0.03, 0.06],
    [0.052, 0.03, -0.08],
  ];
  for (const [x, z, turn] of feet) {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    // Sole and heel are placed in the foot's own frame, then turned and moved.
    parts.push(
      blob(0.04, 0.0045, 0.095, x, 0.0045, z, turn),
      blob(0.028, 0.0045, 0.036, x + 0.105 * sin, 0.0045, z + 0.105 * cos, turn),
    );
  }
  group.add(merge(parts, uv, 'decal:footprints:uv'));
  return group;
}

function createSaltDecal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decal:salt';
  const grains: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 22; i++) {
    const u = (i * 0.6180339887) % 1;
    const v = (i * 0.3819660113 + 0.17) % 1;
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (0.03 + u * 0.1);
    const z = (v - 0.5) * 0.14;
    const r = 0.004 + ((i * 7) % 5) * 0.001;
    grains.push(
      placed(new THREE.OctahedronGeometry(r, 0).scale(1, 0.6, 1), x, r * 0.6, z),
    );
  }
  group.add(
    merge(
      [blob(0.105, 0.006, 0.032, 0, 0.006, 0, 0, 10, 6)],
      standard('decal:salt:groove', 0x22201d, 0.95),
      'decal:salt:groove',
    ),
    merge(grains, standard('decal:salt:grains', 0xf2eee4, 0.9), 'decal:salt:grains'),
  );
  return group;
}

function createFreezingDecal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decal:freezing';
  const breath = new THREE.MeshStandardMaterial({
    name: 'decal:freezing:breath',
    color: 0xdfeef7,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    emissive: 0x9fc4dd,
    emissiveIntensity: 0.35,
  });
  group.add(
    merge(
      [
        blob(0.085, 0.022, 0.055, 0, 0.022, 0),
        blob(0.06, 0.028, 0.045, -0.075, 0.028, 0.015, 0.3),
        blob(0.065, 0.018, 0.05, 0.07, 0.018, -0.01, -0.25),
        blob(0.045, 0.02, 0.035, 0.02, 0.02, 0.055, 0.2),
        blob(0.04, 0.016, 0.03, -0.03, 0.016, -0.05, 0.45),
      ],
      breath,
      'decal:freezing:breath',
    ),
  );
  return group;
}

/**
 * Builds a world evidence decal lying on the local XZ plane, origin on the
 * surface. Returns null for an unknown decal kind.
 */
export function createEvidenceDecal(kind: string): THREE.Group | null {
  switch (kind) {
    case 'writing':
      return createWritingDecal();
    case 'handprint':
      return createHandprintDecal();
    case 'footprints':
      return createFootprintsDecal();
    case 'salt':
      return createSaltDecal();
    case 'freezing':
      return createFreezingDecal();
    default:
      return null;
  }
}
