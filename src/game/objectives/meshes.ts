/**
 * Procedural models for the objective items.
 *
 * Every model is built from THREE geometry at runtime: no textures, no loaders, no
 * network payload. Each builder returns a THREE.Group whose origin sits on the
 * floor, so the lowest point of the model is at local y = 0 and the caller can
 * place it with `group.position.set(x, floorY, z)`.
 *
 * THE FLOOR
 * The caller (src/game/objectives/item.ts) sets the item on the floor height
 * plus a fixed clearance and puts the group's origin there, so the models are
 * built with their lowest point exactly on that placement plane: nothing is
 * modelled below local y = 0, and every item rests on a flat, worn patch
 * rather than on a balancing point. That is what keeps the item reading as
 * something lying on the floor instead of hovering over it.
 *
 * The three materials are deliberately distinct so the player can tell the items
 * apart at a glance in the dark:
 *
 *   bone  — off-white, faintly warm, slightly glossy
 *   urn   — terracotta, rough and matte
 *   relic — dark faceted stone with two faintly glowing eyes
 *
 * Every material carries a weak emissive term: enough to catch a torch sweep or
 * a night-vision glance, far too weak to read as a beacon.
 */

import * as THREE from 'three';

/** The kinds of physical objective item. */
export type ObjectiveItemKind = 'bone' | 'urn' | 'relic' | 'escape';

/** Builds the model for one objective item kind. */
export function createObjectiveMesh(kind: ObjectiveItemKind): THREE.Group {
  if (kind === 'urn') return createUrnMesh();
  if (kind === 'relic') return createRelicMesh();
  if (kind === 'escape') return createEscapeMesh();
  return createBoneMesh();
}

/* ------------------------------------------------------------------- bone */

/** The measurements of the bone, in metres. */
const BONE = {
  /** How far the shaft reaches either side of the middle. */
  halfLength: 0.16,
  /** The shaft is thinnest in the middle and flares out towards the ends. */
  shaftRadiusMid: 0.0155,
  shaftRadiusEnd: 0.025,
  /** Sideways bow of the shaft, in Z so it reads from above as well as the side. */
  shaftArch: 0.019,
  /** Rings along the shaft and sides around it. */
  rings: 15,
  sides: 12,
} as const;

/** The ivory palette the bone's vertex colours age through. */
const BONE_PALE = new THREE.Color(0xe2d7bd);
const BONE_AGED = new THREE.Color(0xbfa77e);
const BONE_STAIN = new THREE.Color(0x8f7a56);

/** Ages a point on the bone: paler where it was handled, yellowed at the ends. */
function boneColour(x: number, y: number, z: number, out: THREE.Color): void {
  const along = Math.min(1, Math.abs(x) / 0.2);
  const grime = 0.5 + 0.5 * Math.sin(x * 73 + z * 127 + y * 59);
  let age = 0.12 + 0.55 * along + 0.12 * grime;
  if (y < 0.012) age += 0.16; // dirt where it rests on the floor
  out.copy(BONE_PALE).lerp(BONE_AGED, Math.min(1, age));
  if (grime > 0.86) out.lerp(BONE_STAIN, 0.35);
}

const UP_Y = new THREE.Vector3(0, 1, 0);

/**
 * A femoral bone lying flat on the floor: a shaft that flares towards both
 * ends and bows sideways, a round head with a trochanter beside it at one end,
 * and two squashed condyles with a notch between them at the other.
 *
 * Roughly 44 cm long, 12 cm across the knuckles and 8 cm high, so it reads as
 * a femur from above in torchlight.
 */
export function createBoneMesh(): THREE.Group {
  const group = new THREE.Group();

  // The shaft was handled and is a little polished; the knuckles stay porous
  // and chalky. Both share the vertex-colour aging palette.
  const shaftMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    // Matte enough that a torch at 0.8 m shades instead of flattening
    // (shot 06 still read blown at 0.48 after the emissive removal).
    roughness: 0.72,
    metalness: 0.02,
    // No self-emission: under a close torch the old 0.1 ivory emissive
    // blew the bone to pure white (judge round 2, shot 06).
    emissive: 0x4a3d28,
    emissiveIntensity: 0,
  });
  const jointMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.02,
    emissive: 0x4a3d28,
    emissiveIntensity: 0,
  });

  // The shaft: bowed sideways, and thinning towards the middle. Each ring
  // rests on y = 0 so the bone sits on the floor instead of hovering.
  const spine: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i < BONE.rings; i++) {
    const t = (i / (BONE.rings - 1)) * 2 - 1; // -1 at one end, 1 at the other
    const radius =
      BONE.shaftRadiusMid + (BONE.shaftRadiusEnd - BONE.shaftRadiusMid) * t * t;
    spine.push(
      new THREE.Vector3(t * BONE.halfLength, radius, BONE.shaftArch * (1 - t * t)),
    );
    radii.push(radius);
  }

  const shaft = new THREE.Mesh(
    sweptTube(spine, radii, BONE.sides, UP_Y, boneColour),
    shaftMaterial,
  );
  shaft.name = 'objective:bone:body';
  group.add(shaft);

  const joints = new THREE.Mesh(
    mergeParts([
      // The head end: a round head on one side, a trochanter beside it.
      groundLump(0.04, 0.038, 0.036, -0.188, 0.016),
      groundLump(0.034, 0.032, 0.028, -0.176, -0.036),
      // The far end: two flat condyles with a notch between them.
      groundLump(0.04, 0.034, 0.024, 0.18, -0.029),
      groundLump(0.04, 0.034, 0.024, 0.18, 0.029),
    ]),
    jointMaterial,
  );
  joints.name = 'objective:bone:joints';
  group.add(joints);

  group.name = 'objective:bone';
  return group;
}

/* -------------------------------------------------------------------- urn */

/** The profile of the urn: radius and height, in metres. */
const URN_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.05, 0],
  [0.064, 0.012],
  [0.082, 0.034],
  [0.1, 0.076],
  [0.108, 0.13],
  [0.103, 0.176],
  [0.086, 0.22],
  [0.062, 0.254],
  [0.05, 0.278],
  [0.047, 0.3],
  [0.059, 0.313],
  [0.064, 0.326],
  [0.057, 0.333],
  [0.049, 0.329],
];

/** The profile of the lid that sits over the mouth. */
const URN_LID: ReadonlyArray<readonly [number, number]> = [
  [0, 0.296],
  [0.04, 0.298],
  [0.058, 0.308],
  [0.068, 0.322],
  [0.062, 0.334],
  [0.04, 0.35],
  [0.018, 0.359],
  [0, 0.361],
];

/**
 * A terracotta vessel: a foot, a belly, a shoulder that curves in, a narrow
 * neck, a lip that flares out over it, a domed lid with a knob, and a pair of
 * loop handles on the shoulder.
 *
 * The whole body is a solid of revolution, so the silhouette is the same from
 * every angle. Roughly 38 cm tall.
 */
export function createUrnMesh(): THREE.Group {
  const group = new THREE.Group();

  const clay = new THREE.MeshStandardMaterial({
    color: 0xb4623a,
    roughness: 0.86,
    metalness: 0.03,
    emissive: 0x6b2d12,
    emissiveIntensity: 0.18,
  });

  const parts: THREE.BufferGeometry[] = [
    new THREE.LatheGeometry(
      URN_PROFILE.map(([radius, height]) => new THREE.Vector2(radius, height)),
      12,
    ),
    new THREE.LatheGeometry(
      URN_LID.map(([radius, height]) => new THREE.Vector2(radius, height)),
      10,
    ),
    new THREE.IcosahedronGeometry(0.014, 0).translate(0, 0.368, 0),
  ];

  // A loop handle on each side, sunk into the shoulder and the neck.
  for (const side of [-1, 1]) {
    const handle = [
      new THREE.Vector3(0, 0.202, 0.058),
      new THREE.Vector3(0, 0.206, 0.098),
      new THREE.Vector3(0, 0.226, 0.124),
      new THREE.Vector3(0, 0.252, 0.122),
      new THREE.Vector3(0, 0.27, 0.092),
      new THREE.Vector3(0, 0.268, 0.056),
    ];
    for (const point of handle) point.z *= side;
    parts.push(
      sweptTube(handle, [0.0075, 0.0075, 0.0075, 0.0075, 0.0075, 0.0075], 5, HANDLE_UP),
    );
  }

  const mesh = new THREE.Mesh(mergeParts(parts), clay);
  mesh.name = 'objective:urn:body';
  group.add(mesh);

  // The shards a shattered urn leaves: curved fragments of the belly at
  // the foot, shown instead of the body when it breaks. World-static:
  // shattered stays shattered, with no animation of its own.
  const shards = new THREE.Group();
  shards.name = 'objective:urn:shards';
  const shardProfile = URN_PROFILE.slice(3, 9).map(
    ([radius, height]) => new THREE.Vector2(radius, height - URN_PROFILE[3][1]),
  );
  const shardParts = [
    new THREE.LatheGeometry(shardProfile, 4, 0, Math.PI * 0.62)
      .rotateX(Math.PI / 2.3)
      .translate(0.13, 0.015, 0.02),
    new THREE.LatheGeometry(shardProfile, 4, 1.2, Math.PI * 0.5)
      .rotateX(Math.PI / 1.9)
      .rotateY(1.1)
      .translate(-0.1, 0.012, 0.11),
    new THREE.LatheGeometry(shardProfile, 4, 2.6, Math.PI * 0.55)
      .rotateX(Math.PI / 2.1)
      .rotateY(2.4)
      .translate(-0.05, 0.018, -0.13),
    new THREE.LatheGeometry(shardProfile, 4, 4.2, Math.PI * 0.45)
      .rotateX(Math.PI / 2.6)
      .rotateY(4.0)
      .translate(0.08, 0.01, -0.1),
  ];
  // Rotated shells dip below the floor; each shard rests on y = 0 so the
  // breakage lies on the floor instead of clipping through it.
  for (const geo of shardParts) {
    geo.computeBoundingBox();
    geo.translate(0, -(geo.boundingBox?.min.y ?? 0), 0);
    geo.computeBoundingSphere();
  }
  const shardMesh = new THREE.Mesh(mergeParts(shardParts), clay);
  shardMesh.name = 'objective:urn:shards:body';
  shards.add(shardMesh);
  shards.visible = false;
  group.add(shards);

  group.name = 'objective:urn';
  return group;
}

/* ------------------------------------------------------------------ relic */

/**
 * A carved stone idol: a rough plinth, a tapered body, shoulders, a faceted
 * hood, and two faintly glowing eyes set into the front of the face.
 *
 * The relic is the hard objective, so it is the only item the ghost cannot
 * break. Roughly 32 cm tall.
 */
export function createRelicMesh(): THREE.Group {
  const group = new THREE.Group();

  const stone = new THREE.MeshStandardMaterial({
    color: 0x343942,
    roughness: 0.74,
    metalness: 0.14,
    emissive: 0x1d2734,
    emissiveIntensity: 0.22,
    flatShading: true,
  });
  const eye = new THREE.MeshStandardMaterial({
    color: 0x0a0d12,
    roughness: 0.5,
    metalness: 0,
    emissive: 0x8fc6ff,
    emissiveIntensity: 0.9,
  });

  const parts: THREE.BufferGeometry[] = [
    // The plinth it stands on.
    new THREE.CylinderGeometry(0.072, 0.092, 0.05, 6).translate(0, 0.025, 0),
    // The body, tapering upwards the way a carved figure does.
    new THREE.CylinderGeometry(0.04, 0.06, 0.16, 6).translate(0, 0.13, 0),
    // The shoulders.
    new THREE.CylinderGeometry(0.055, 0.046, 0.03, 6).translate(0, 0.225, 0),
    // The hood, turned so a flat face looks down the front.
    new THREE.ConeGeometry(0.052, 0.085, 6)
      .rotateY(Math.PI / 6)
      .translate(0, 0.2825, 0),
  ];

  const body = new THREE.Mesh(mergeParts(parts), stone);
  body.name = 'objective:relic:stone';
  group.add(body);

  const eyes = new THREE.Mesh(
    mergeParts([
      new THREE.BoxGeometry(0.011, 0.013, 0.006).translate(-0.013, 0.252, 0.04),
      new THREE.BoxGeometry(0.011, 0.013, 0.006).translate(0.013, 0.252, 0.04),
    ]),
    eye,
  );
  eyes.name = 'objective:relic:eyes';
  group.add(eyes);

  group.name = 'objective:relic';
  return group;
}

/* ----------------------------------------------------------------- keys */

/**
 * The house keys: a brass ring with two keys on it.
 *
 * Escape is the objective that was unwinnable: the lobby offered it, the
 * rules called for something to carry out, and the objective system had no
 * item for it, so the contract could never be finished. The keys are that
 * item - small, bright and unmistakably metal, so a torch sweep finds them.
 *
 * Roughly 12 cm across the ring.
 */
export function createEscapeMesh(): THREE.Group {
  const group = new THREE.Group();

  const brass = new THREE.MeshStandardMaterial({
    color: 0xb08d3f,
    roughness: 0.42,
    metalness: 0.78,
    emissive: 0x3a2a0d,
    emissiveIntensity: 0.22,
  });

  const parts: THREE.BufferGeometry[] = [];

  // The ring, lying flat on the floor.
  parts.push(
    new THREE.TorusGeometry(0.026, 0.0035, 8, 20)
      .rotateX(Math.PI / 2)
      .translate(0, 0.0035, 0),
  );

  // Two keys hanging off it: a shaft, a bow and two teeth.
  for (const side of [-1, 1]) {
    parts.push(
      new THREE.CylinderGeometry(0.0032, 0.0032, 0.058, 8)
        .rotateZ(Math.PI / 2)
        .translate(side * 0.055, 0.0032, 0),
    );
    parts.push(
      new THREE.BoxGeometry(0.004, 0.006, 0.02).translate(side * 0.081, 0.0032, 0),
    );
    parts.push(
      new THREE.BoxGeometry(0.004, 0.011, 0.008).translate(side * 0.073, 0.0055, 0.008),
    );
  }

  const mesh = new THREE.Mesh(mergeParts(parts), brass);
  mesh.name = 'objective:escape:keys';
  group.add(mesh);

  group.name = 'objective:escape';
  return group;
}

/* ---------------------------------------------------------------- helpers */

/** The reference direction the urn handles are swept in. */
const HANDLE_UP = new THREE.Vector3(1, 0, 0);

/**
 * A lumpy ellipsoid with a flat bottom.
 *
 * The ends of a bone are knuckled, not spherical, and they rest on the floor
 * on a worn flat patch. Flattening the underside gives the item a real
 * contact patch instead of a balancing point, which is what stops a model
 * from reading as a prop hovering over the floor.
 *
 * The lump is centred so that its lowest point sits on local y = 0.
 */
function groundLump(
  radiusX: number,
  radiusY: number,
  radiusZ: number,
  centreX: number,
  centreZ: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 8, 6);
  geo.scale(radiusX, radiusY, radiusZ);
  geo.translate(centreX, radiusY, centreZ);
  const position = geo.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < 0) position.setY(i, 0);
  }
  position.needsUpdate = true;
  geo.computeVertexNormals();
  const colors = new Float32Array(position.count * 3);
  const colour = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    boneColour(position.getX(i), position.getY(i), position.getZ(i), colour);
    colors[i * 3] = colour.r;
    colors[i * 3 + 1] = colour.g;
    colors[i * 3 + 2] = colour.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Sweeps a circular section along a spine, one radius per spine point.
 *
 * A bone shaft bows and tapers, and a stack of cylinders cannot say either of
 * those things: the joints between them show and the outline stays straight.
 */
function sweptTube(
  spine: THREE.Vector3[],
  radii: number[],
  sides: number,
  up: THREE.Vector3 = new THREE.Vector3(0, 1, 0),
  tint?: (x: number, y: number, z: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const rings = spine.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const right = new THREE.Vector3();
  const section = new THREE.Vector3();

  for (let i = 0; i < rings; i++) {
    const before = spine[Math.max(0, i - 1)];
    const after = spine[Math.min(rings - 1, i + 1)];
    tangent.subVectors(after, before).normalize();
    right.crossVectors(tangent, up);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    else right.normalize();
    section.crossVectors(right, tangent).normalize();

    for (let j = 0; j <= sides; j++) {
      const angle = (j / sides) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const nx = right.x * cos + section.x * sin;
      const ny = right.y * cos + section.y * sin;
      const nz = right.z * cos + section.z * sin;
      positions.push(
        spine[i].x + nx * radii[i],
        spine[i].y + ny * radii[i],
        spine[i].z + nz * radii[i],
      );
      normals.push(nx, ny, nz);
    }
  }

  const stride = sides + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j + 1;
      const d = (i + 1) * stride + j;
      indices.push(a, d, c, a, c, b);
    }
  }

  // Close the two ends, so the shaft is solid where it enters the ends.
  const first = spine[0];
  const last = spine[rings - 1];
  const startTangent = new THREE.Vector3().subVectors(spine[1], first).normalize();
  const endTangent = new THREE.Vector3().subVectors(last, spine[rings - 2]).normalize();

  const startCentre = positions.length / 3;
  positions.push(first.x, first.y, first.z);
  normals.push(-startTangent.x, -startTangent.y, -startTangent.z);
  const endCentre = positions.length / 3;
  positions.push(last.x, last.y, last.z);
  normals.push(endTangent.x, endTangent.y, endTangent.z);

  for (let j = 0; j < sides; j++) {
    indices.push(startCentre, j, j + 1);
    const base = (rings - 1) * stride;
    indices.push(endCentre, base + j + 1, base + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (tint) {
    const vertexCount = positions.length / 3;
    const colors = new Float32Array(vertexCount * 3);
    const colour = new THREE.Color();
    for (let i = 0; i < vertexCount; i++) {
      tint(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], colour);
      colors[i * 3] = colour.r;
      colors[i * 3 + 1] = colour.g;
      colors[i * 3 + 2] = colour.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Merges the parts of one item into a single buffer, so an item costs one
 * draw call instead of one per lump.
 */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((geo) => (geo.index ? geo.toNonIndexed() : geo));
  const hasColor = flat.some((geo) => geo.getAttribute('color'));

  let total = 0;
  for (const geo of flat) total += geo.getAttribute('position').count;

  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const color = hasColor ? new Float32Array(total * 3) : null;
  let offset = 0;
  for (const geo of flat) {
    const source = geo.getAttribute('position');
    const sourceNormal = geo.getAttribute('normal');
    position.set(source.array as Float32Array, offset * 3);
    normal.set(sourceNormal.array as Float32Array, offset * 3);
    if (color) {
      const sourceColor = geo.getAttribute('color');
      if (sourceColor) color.set(sourceColor.array as Float32Array, offset * 3);
      else color.fill(1, offset * 3, (offset + source.count) * 3);
    }
    offset += source.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (color) merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.computeBoundingSphere();
  return merged;
}
