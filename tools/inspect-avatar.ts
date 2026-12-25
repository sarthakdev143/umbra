/**
 * The remote investigator's avatar, measured headlessly.
 *
 * The old remote player was a blue capsule with a ball head. This inspector
 * measures the actual geometry of RemoteAvatar and proves the figure is a
 * person-sized investigator built from real parts, still cheap enough for
 * integrated graphics, and still obeys the pose contract the net and player
 * inspectors rely on.
 *
 *   - about 1.75 m tall, standing on the group origin (floor at y = 0);
 *   - two separate legs and dark boots, a tapered jacket with a collar and
 *     shoulders, two arms reaching hands at the sides, a skin head with a
 *     hair cap and face, a backpack and belt, a reflective band and a torch;
 *   - three meshes and at most five material slots/draw calls, under the
 *     ~2500 triangle budget, only the existing shadow flag;
 *   - per-investigator colour on the suit, fixed skin/gear/torch tones;
 *   - walk swing, crouch, pitch, torch lens, dead visibility and identity.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-avatar.ts
 */

import * as THREE from 'three';

import { RemoteAvatar, avatarLook } from '../src/game/player/avatar.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import { createToolMesh } from '../src/game/equipment/meshes.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/** A vertex in avatar space, with its vertex colour when the geometry has one. */
interface Sample {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

interface Part {
  mesh: THREE.Mesh;
  material: THREE.Material;
  samples: Sample[];
}

function emptyBounds(): Bounds {
  return {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  };
}

function extend(bounds: Bounds, x: number, y: number, z: number): void {
  bounds.minX = Math.min(bounds.minX, x);
  bounds.maxX = Math.max(bounds.maxX, x);
  bounds.minY = Math.min(bounds.minY, y);
  bounds.maxY = Math.max(bounds.maxY, y);
  bounds.minZ = Math.min(bounds.minZ, z);
  bounds.maxZ = Math.max(bounds.maxZ, z);
}

/** Collects vertices per material group inside a mesh, in avatar space. */
function sampleMesh(mesh: THREE.Mesh): Part[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const index = geometry.getIndex();
  // Split vertices into material groups when the mesh has several slots.
  const groups =
    geometry.groups.length && Array.isArray(mesh.material)
      ? geometry.groups.map((g) => ({
          material: materials[g.materialIndex ?? 0],
          start: g.start,
          count: g.count,
        }))
      : [{ material: materials[0], start: 0, count: Infinity }];

  const v = new THREE.Vector3();
  return groups.map(({ material, start, count }) => {
    const samples: Sample[] = [];
    const end = Math.min(start + count, index ? index.count : position.count);
    const seen = new Set<number>();
    for (let i = start; i < end; i++) {
      const vertex = index ? index.getX(i) : i;
      if (seen.has(vertex)) continue;
      seen.add(vertex);
      v.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
      samples.push({
        x: v.x,
        y: v.y,
        z: v.z,
        r: color ? color.getX(vertex) : 1,
        g: color ? color.getY(vertex) : 1,
        b: color ? color.getZ(vertex) : 1,
      });
    }
    return { mesh, material, samples };
  });
}

function boundsOf(samples: readonly Sample[]): Bounds {
  const bounds = emptyBounds();
  for (const s of samples) extend(bounds, s.x, s.y, s.z);
  return bounds;
}

/** Vertices inside a box, optionally matching a colour predicate. */
function inBox(
  samples: readonly Sample[],
  box: Bounds,
  colour?: (s: Sample) => boolean,
): Sample[] {
  return samples.filter(
    (s) =>
      s.x >= box.minX &&
      s.x <= box.maxX &&
      s.y >= box.minY &&
      s.y <= box.maxY &&
      s.z >= box.minZ &&
      s.z <= box.maxZ &&
      (!colour || colour(s)),
  );
}

/** Linear skin-tone test (warm, light, not suit-grey and not dark gear). */
const isSkin = (s: Sample): boolean =>
  s.r > 0.3 && s.r > s.g * 1.12 && s.g > s.b * 1.15;

/** Linear hi-vis amber test. */
const isHiVis = (s: Sample): boolean =>
  s.r > 0.8 && s.g > 0.3 && s.g < 0.7 && s.b < 0.15;

const baseLook = avatarLook('Tester');
const hs = baseLook.heightScale;
const bulk = baseLook.bulk;
const avatar = new RemoteAvatar(0x8fa3b8, 'Tester');
avatar.group.updateMatrixWorld(true);

const meshes: THREE.Mesh[] = [];
let sprites = 0;
let drawSlots = 0;
let triangles = 0;
avatar.group.traverse((object) => {
  if ((object as THREE.Mesh).isMesh) {
    const mesh = object as THREE.Mesh;
    meshes.push(mesh);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    drawSlots += materials.length;
    const index = mesh.geometry.getIndex();
    const count = index ? index.count : mesh.geometry.getAttribute('position').count;
    triangles += Math.floor(count / 3);
  } else if ((object as THREE.Sprite).isSprite) {
    sprites++;
  }
});

const parts: Part[] = meshes.flatMap(sampleMesh);
const allSamples: Sample[] = parts.flatMap((p) => p.samples);
const allBounds = boundsOf(allSamples);

console.log('\nThe figure: a person-sized investigator, not a capsule.');

check(
  'the avatar is three meshes plus the nameplate sprite, four material slots',
  meshes.length === 3 && sprites === 1 && drawSlots === 4,
  `${meshes.length} meshes, ${sprites} sprite, ${drawSlots} draw slots`,
);
check(
  'geometry is finite and cheap enough for integrated graphics',
  Number.isFinite(allBounds.minY) &&
    Number.isFinite(allBounds.maxY) &&
    triangles > 0 &&
    triangles <= 2500,
  `${triangles} triangles, ${allSamples.length} sampled vertices`,
);
check(
  'every body mesh casts shadows and only the existing flag is set',
  meshes.every(
    (mesh) =>
      mesh.castShadow === true &&
      mesh.receiveShadow === false &&
      mesh.frustumCulled === true,
  ),
  meshes.map((m) => `cast=${m.castShadow}`).join(' '),
);

const height = allBounds.maxY - allBounds.minY;
check(
  'the figure stands on the floor at its hashed height (1.68..1.86 m band)',
  Math.abs(allBounds.minY) < 0.04 &&
    height > 1.67 &&
    height <= 1.865 &&
    Math.abs(height - baseLook.height) < 0.015,
  `sole y=${allBounds.minY.toFixed(3)}, crown y=${allBounds.maxY.toFixed(3)}, height ${height.toFixed(3)} m, look ${baseLook.height.toFixed(2)} m`,
);
check(
  'the figure has human width and depth, not a 2 m cylinder',
  allBounds.maxX - allBounds.minX > 0.42 &&
    allBounds.maxX - allBounds.minX < 0.7 &&
    allBounds.maxZ - allBounds.minZ > 0.3 &&
    allBounds.maxZ - allBounds.minZ < 0.6,
  `width ${(allBounds.maxX - allBounds.minX).toFixed(3)} m, depth ${(allBounds.maxZ - allBounds.minZ).toFixed(3)} m`,
);

// Identify the meshes by their material slots rather than by field names.
const suitMesh = meshes.find(
  (m) =>
    !Array.isArray(m.material) &&
    m.material.vertexColors &&
    (m.material as THREE.MeshStandardMaterial).color.getHexString() === '8fa3b8',
);
const kitMesh = meshes.find((m) => Array.isArray(m.material));
const headMesh = meshes.find(
  (m) => m === (avatar as unknown as { headMesh: THREE.Mesh }).headMesh,
);
if (!suitMesh || !kitMesh || !headMesh) {
  check('the suit, kit and head meshes are identifiable', false);
  console.error('cannot identify avatar meshes');
  process.exit(1);
}

const suitParts = parts.filter((p) => p.mesh === suitMesh);
const kitParts = parts.filter((p) => p.mesh === kitMesh);
const headParts = parts.filter((p) => p.mesh === headMesh);
const suitSamples = suitParts.flatMap((p) => p.samples);
const kitSamples = kitParts.flatMap((p) => p.samples);
const headSamples = headParts.flatMap((p) => p.samples);

/* ---------------------------------------------------------------- limbs */

const legSamples = inBox(suitSamples, {
  minX: -Infinity,
  maxX: Infinity,
  minY: 0.2 * hs,
  maxY: 0.82 * hs,
  minZ: -Infinity,
  maxZ: Infinity,
});
const legLeft = legSamples.filter((s) => s.x > 0.02);
const legRight = legSamples.filter((s) => s.x < -0.02);
const legCentre = legSamples.filter((s) => Math.abs(s.x) <= 0.008);
check(
  'two separate trouser legs run from the hips to the boots',
  legLeft.length > 40 &&
    legRight.length > 40 &&
    legCentre.length === 0 &&
    boundsOf(legLeft).minY < 0.5 &&
    boundsOf(legRight).minY < 0.5,
  `${legLeft.length} left / ${legRight.length} right leg vertices, ${legCentre.length} in the gap`,
);

const bootSamples = suitSamples.filter(
  (s) => s.y < 0.2 * hs && s.r < 0.2 && s.g < 0.2 && s.b < 0.2,
);
const bootLeft = bootSamples.filter((s) => s.x > 0.02);
const bootRight = bootSamples.filter((s) => s.x < -0.02);
const bootBoundsL = boundsOf(bootLeft);
const bootBoundsR = boundsOf(bootRight);
check(
  'both legs end in dark boots with a toe projecting forward',
  bootLeft.length > 20 &&
    bootRight.length > 20 &&
    bootBoundsL.maxZ > 0.04 &&
    bootBoundsR.maxZ > 0.04 &&
    bootBoundsL.maxX - bootBoundsL.minX > 0.1 &&
    bootBoundsR.maxX - bootBoundsR.minX > 0.1,
  `${bootLeft.length}/${bootRight.length} boot vertices, toe z=${bootBoundsL.maxZ.toFixed(3)}`,
);

/* --------------------------------------------------------------- jacket */

const torso = inBox(suitSamples, {
  minX: -Infinity,
  maxX: Infinity,
  minY: 0.88 * hs,
  maxY: 1.48 * hs,
  minZ: -Infinity,
  maxZ: Infinity,
});
const torsoBounds = boundsOf(torso);
const shoulderZone = suitSamples.filter((s) => s.y >= 1.33 * hs && s.y <= 1.42 * hs);
const waistZone = suitSamples.filter((s) => s.y >= 1.05 * hs && s.y <= 1.12 * hs);
const shoulderDepth = boundsOf(shoulderZone).maxZ - boundsOf(shoulderZone).minZ;
const waistDepth = boundsOf(waistZone).maxZ - boundsOf(waistZone).minZ;
check(
  'the jacket has a tapered waist and broad shoulders, flattened front-to-back',
  torso.length > 120 &&
    torsoBounds.maxY - torsoBounds.minY > 0.5 &&
    torsoBounds.maxX - torsoBounds.minX > 0.36 &&
    torsoBounds.maxZ - torsoBounds.minZ < torsoBounds.maxX - torsoBounds.minX &&
    shoulderDepth > waistDepth + 0.02 &&
    shoulderZone.length > 20 &&
    waistZone.length > 20 &&
    `body width ${(torsoBounds.maxX - torsoBounds.minX).toFixed(2)} m, depth ${(torsoBounds.maxZ - torsoBounds.minZ).toFixed(2)} m, ` +
      `waist depth ${waistDepth.toFixed(3)} vs shoulder depth ${shoulderDepth.toFixed(3)}`,
);

const collar = inBox(suitSamples, {
  minX: -0.14,
  maxX: 0.14,
  minY: 1.44 * hs,
  maxY: 1.53 * hs,
  minZ: -0.12,
  maxZ: 0.12,
});
check(
  'a raised collar wraps the neck above the shoulders',
  collar.length > 12 && boundsOf(collar).maxY > 1.48 * hs,
  `${collar.length} collar vertices, top y=${boundsOf(collar).maxY.toFixed(3)}`,
);

/* ----------------------------------------------------------------- arms */

const leftShoulder = suitSamples.filter(
  (s) => s.x > 0.21 * bulk && s.y > 1.31 * hs && s.y < 1.48 * hs,
);
const rightShoulder = suitSamples.filter(
  (s) => s.x < -0.21 * bulk && s.y > 1.31 * hs && s.y < 1.48 * hs,
);
const sleevesMid = suitSamples.filter(
  (s) => s.y > 0.98 * hs && s.y < 1.15 * hs && Math.abs(s.x) > 0.16 * bulk,
);
const leftHand = kitSamples.filter(
  (s) => isSkin(s) && s.x > 0.12 * bulk && s.y > 0.72 * hs && s.y < 0.97 * hs,
);
const rightHand = kitSamples.filter(
  (s) => isSkin(s) && s.x < -0.12 * bulk && s.y > 0.72 * hs && s.y < 0.97 * hs,
);
check(
  'two arms hang from the shoulders with sleeves and skin-toned hands',
  leftShoulder.length > 10 &&
    rightShoulder.length > 10 &&
    sleevesMid.length > 20 &&
    leftHand.length > 15 &&
    rightHand.length > 15 &&
    boundsOf(leftHand).minY < boundsOf(leftShoulder).minY - 0.45 * hs,
  `shoulders ${leftShoulder.length}/${rightShoulder.length}, sleeves ${sleevesMid.length}, ` +
    `hands ${leftHand.length}/${rightHand.length} at y ${boundsOf(leftHand).minY.toFixed(2)}..${boundsOf(leftHand).maxY.toFixed(2)}`,
);

/* ----------------------------------------------------------------- head */

const headBounds = boundsOf(headSamples);
const hair = headSamples.filter((s) => s.y > 1.69 * hs && s.r < 0.15 && s.g < 0.12);
const eyes = headSamples.filter(
  (s) => s.y > 1.61 * hs && s.y < 1.68 * hs && s.z < -0.088 && s.r < 0.06 && s.g < 0.06,
);
const nose = headSamples.filter(
  (s) => s.y > 1.58 * hs && s.y < 1.67 * hs && s.z < -0.115,
);
const neck = headSamples.filter((s) => s.y < 1.5 * hs);
check(
  'a skin-toned head sits above the collar with hair, eyes and a projecting nose',
  headBounds.minY > 1.43 * hs &&
    headBounds.maxY > 1.72 * hs &&
    headBounds.maxY < 1.8 * hs &&
    neck.length > 10 &&
    (baseLook.hair === 'bald' ? hair.length === 0 : hair.length > 20) &&
    eyes.length > 8 &&
    nose.length > 4 &&
    headBounds.maxX - headBounds.minX > 0.18 &&
    headBounds.maxX - headBounds.minX < 0.28,
  `y ${headBounds.minY.toFixed(2)}..${headBounds.maxY.toFixed(2)}, width ${(headBounds.maxX - headBounds.minX).toFixed(3)}, ` +
    `neck ${neck.length}, hair ${hair.length} (${baseLook.hair}), eyes ${eyes.length}, nose ${nose.length}`,
);
const skinMaterial = headMesh.material as THREE.MeshStandardMaterial;
check(
  'the head material is the fixed skin tone, never the suit tint',
  skinMaterial.color.getHexString() === 'b9a48c',
  skinMaterial.color.getHexString(),
);

/* ----------------------------------------------------------- gear, band */

const pack = inBox(kitSamples, {
  minX: -0.22 * bulk,
  maxX: 0.22 * bulk,
  minY: 0.98 * hs,
  maxY: 1.4 * hs,
  minZ: 0.16,
  maxZ: 0.4,
});
const packBounds = boundsOf(pack);
const straps = kitSamples.filter(
  (s) =>
    s.y > 1.12 * hs &&
    s.y < 1.45 * hs &&
    s.z < -0.08 &&
    Math.abs(s.x) > 0.06 * bulk &&
    Math.abs(s.x) < 0.16 * bulk,
);
const belt = kitSamples.filter(
  (s) =>
    s.y > 0.93 * hs &&
    s.y < 1.01 * hs &&
    (s.r < 0.2 || s.r > 0.5) &&
    Math.hypot(s.x, s.z / 0.63) > 0.1 * bulk,
);
const band = kitSamples.filter(
  (s) =>
    isHiVis(s) &&
    s.y > 1.24 * hs &&
    s.y < 1.36 * hs &&
    Math.hypot(s.x, s.z / 0.63) > 0.14 * bulk,
);
check(
  'a haversack sits on the back with shoulder straps and a belt',
  (baseLook.pack === 'none'
    ? pack.length === 0
    : pack.length > 25 && packBounds.maxZ > 0.24 && packBounds.minZ > 0.1) &&
    straps.length > 10 &&
    belt.length > 20,
  `pack ${pack.length} verts z ${packBounds.minZ.toFixed(2)}..${packBounds.maxZ.toFixed(2)} (${baseLook.pack}), ` +
    `straps ${straps.length}, belt ${belt.length}`,
);
check(
  'an amber hi-vis band wraps the chest as vertex-coloured kit geometry',
  band.length > 20 &&
    kitSamples.some((s) => isHiVis(s)) &&
    !suitSamples.some((s) => isHiVis(s)),
  `${band.length} hi-vis vertices, radius ${Math.max(...band.map((s) => Math.hypot(s.x, s.z / 0.63))).toFixed(2)}`,
);

/* ---------------------------------------------------------------- torch */

const lensPart = kitParts.find(
  (p) => (p.material as THREE.MeshStandardMaterial).emissiveIntensity === 2.4,
);
const lensSamples = lensPart?.samples ?? [];
const lensBounds = boundsOf(lensSamples);
const barrel = kitSamples.filter(
  (s) =>
    s.x < -0.16 * bulk &&
    s.x > -0.25 * bulk &&
    s.y > 0.78 * hs &&
    s.y < 0.94 * hs &&
    s.z < -0.09 &&
    s.z > -0.22 &&
    !isSkin(s),
);
check(
  'the torch is a real barrel and lens carried in the right hand, not a floating light',
  lensPart !== undefined &&
    lensSamples.length > 6 &&
    lensBounds.minZ < -0.2 &&
    lensBounds.maxX < -0.16 * bulk &&
    barrel.length > 30 &&
    barrel.some((s) => s.z > -0.205),
  `lens ${lensSamples.length} verts at x ${lensBounds.minX.toFixed(2)}..${lensBounds.maxX.toFixed(2)}, z ${lensBounds.minZ.toFixed(2)}, barrel ${barrel.length}`,
);

/* ------------------------------------------------------------ rig + pose */

const av = avatar as unknown as {
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  body: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  torchLens: THREE.MeshStandardMaterial;
  torchGroup: THREE.Group;
  armLBone: THREE.Bone;
  armRBone: THREE.Bone;
  legLBone: THREE.Bone;
  legRBone: THREE.Bone;
};

check(
  'the skeleton shares one suit mesh across both arms and both legs',
  suitMesh instanceof THREE.SkinnedMesh &&
    (suitMesh as THREE.SkinnedMesh).skeleton.bones.length === 6 &&
    av.armL === suitMesh &&
    av.armR === suitMesh &&
    av.legL === suitMesh &&
    av.legR === suitMesh &&
    suitMesh.material === av.bodyMat,
  `${(suitMesh as THREE.SkinnedMesh).skeleton.bones.length} bones, one suit material`,
);

// Walk: arms and legs swing opposite around shoulders and hips.
avatar.setTarget(3, 0, 0, 0);
avatar.update(1 / 60);
let armX = 0;
let legX = 0;
let bootShift = 0;
const bootIndex = inBox(suitSamples, {
  minX: 0.02 * bulk,
  maxX: 0.2 * bulk,
  minY: -Infinity,
  maxY: 0.2 * hs,
  minZ: -Infinity,
  maxZ: Infinity,
}).length;
for (let i = 0; i < 12; i++) {
  avatar.setTarget(3, 0, 0, 0);
  avatar.update(1 / 60);
  armX = av.armLBone.rotation.x;
  legX = av.legLBone.rotation.x;
}
// The walk phase accumulates from dt (avatar.update), so stepping fixed
// 1/60s ticks deterministically walks the cycle to a readable swing — no
// wall-clock waiting (CI 51494482433 failed on the old sampling).
for (let i = 0; i < 240 && Math.abs(armX) <= 0.1; i++) {
  avatar.setTarget(3, 0, 0, 0);
  avatar.update(1 / 60);
  armX = av.armLBone.rotation.x;
  legX = av.legLBone.rotation.x;
}
avatar.group.updateMatrixWorld(true);
// Apply the real bone transforms to find where a left boot vertex ends up.
const skinned = suitMesh as THREE.SkinnedMesh;
const pos = skinned.geometry.getAttribute('position') as THREE.BufferAttribute;
let bootVertex = -1;
for (let i = 0; i < pos.count; i++) {
  const v = new THREE.Vector3().fromBufferAttribute(pos, i);
  if (v.x > 0.1 * bulk && v.y < 0.15 * hs) {
    bootVertex = i;
    break;
  }
}
const baked = new THREE.Vector3();
if (bootVertex >= 0) {
  const bind = new THREE.Vector3().fromBufferAttribute(pos, bootVertex);
  skinned.applyBoneTransform(bootVertex, baked);
  bootShift = Math.hypot(baked.x - bind.x, baked.y - bind.y, baked.z - bind.z);
}
check(
  'walking swings the arm bones and legs in opposite directions and moves the mesh',
  Math.abs(armX) > 0.05 &&
    Math.abs(legX) > 0.05 &&
    Math.sign(armX) === -Math.sign(legX) &&
    bootIndex > 0 &&
    bootShift > 0.01,
  `arm swing ${armX.toFixed(3)}, leg swing ${legX.toFixed(3)}, boot moved ${bootShift.toFixed(3)} m`,
);

// Crouch and dead semantics stay as the net and player contract expects.
avatar.setTarget(0, 0, 0, 0);
avatar.setCrouch(true);
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
check(
  'crouch sinks and compresses the body',
  av.body.position.y < -0.3 && av.body.scale.y < 0.8,
  `y=${av.body.position.y.toFixed(2)}, scaleY=${av.body.scale.y.toFixed(2)}`,
);
avatar.setCrouch(false);
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
avatar.setDead(true);
avatar.setVisible(true);
avatar.update(1 / 60);
check('a dead investigator is hidden', avatar.group.visible === false);
avatar.setDead(false);
avatar.update(1 / 60);
check('a revived investigator is visible again', avatar.group.visible === true);

// Pitch moves the head mesh and the torch pivots up together.
avatar.setPitch(0.5);
for (let i = 0; i < 120; i++) avatar.update(1 / 60);
check(
  'aim pitch pitches the head and lifts the torch from its carry angle',
  Math.abs(headMesh.rotation.x - 0.5) < 0.02 &&
    Math.abs(av.torchGroup.rotation.x - 0.38) < 0.02,
  `head=${headMesh.rotation.x.toFixed(2)}, torch=${av.torchGroup.rotation.x.toFixed(2)}`,
);

// Torch lens follows the flashlight flag.
avatar.setFlashlight(false);
avatar.update(1 / 60);
const darkLens = av.torchLens.emissiveIntensity;
avatar.setFlashlight(true);
avatar.update(1 / 60);
check(
  'the torch lens switches between lit and dark',
  darkLens === 0.05 && av.torchLens.emissiveIntensity === 2.4,
  `off=${darkLens}, on=${av.torchLens.emissiveIntensity}`,
);

// Identity recolours the suit while skin and gear stay fixed.
avatar.setIdentity('Riley', 0x6ea8fe);
const activeLook = avatarLook('Riley');
const expected = new THREE.Color(0x6ea8fe);
const handColour = rightHand[0];
check(
  'identity recolours the suit material, not the skin or gear',
  av.bodyMat.color.equals(expected) &&
    skinMaterial.color.getHexString() === 'b9a48c' &&
    handColour !== undefined &&
    isSkin(handColour),
  `suit=${av.bodyMat.color.getHexString()}, skin=${skinMaterial.color.getHexString()}`,
);

/* ------------------------------------------------------- carried tools */

type CarriedAvatar = {
  torchGroup: THREE.Group;
  torchLens: THREE.MeshStandardMaterial;
  kitMesh: THREE.Mesh;
  body: THREE.Group;
};

const carriedAv = avatar as unknown as CarriedAvatar;

interface GroupStats {
  tris: number;
  meshes: number;
  samples: number;
  finite: boolean;
  bounds: Bounds;
}

function groupStats(root: THREE.Object3D): GroupStats {
  root.updateMatrixWorld(true);
  const bounds = emptyBounds();
  let tris = 0;
  let meshes = 0;
  let samples = 0;
  let finite = true;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const index = mesh.geometry.getIndex();
    tris += (index ? index.count : mesh.geometry.getAttribute('position').count) / 3;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
        finite = false;
      }
      extend(bounds, v.x, v.y, v.z);
      samples++;
    }
  });
  return { tris, meshes, samples, finite, bounds };
}

function toolTris(id: string): number {
  const group = createToolMesh(id);
  if (!group) return -1;
  const stats = groupStats(group);
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[];
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat.dispose();
  });
  return stats.tris;
}

function visibleKitSamples(): Sample[] {
  return sampleMesh(carriedAv.kitMesh).flatMap((p) => p.samples);
}

function watchDispose(group: THREE.Group): {
  geometry: number;
  material: number;
  geometries: number;
  materials: number;
} {
  const counts = { geometry: 0, material: 0, geometries: 0, materials: 0 };
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry;
    counts.geometries++;
    geo.addEventListener('dispose', () => counts.geometry++);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      counts.materials++;
      mat.addEventListener('dispose', () => counts.material++);
    }
  });
  return counts;
}

const torchBarrelCount = (samples: readonly Sample[]): number => {
  const b = activeLook.bulk;
  const h = activeLook.heightScale;
  return samples.filter(
    (s) =>
      s.x < -0.16 * b &&
      s.x > -0.25 * b &&
      s.y > 0.78 * h &&
      s.y < 0.94 * h &&
      s.z < -0.09 &&
      s.z > -0.22 &&
      s.r < 0.3 &&
      s.g < 0.3 &&
      s.b < 0.3,
  ).length;
};

// Settle back to a known standing pose before carrying swaps. The walk
// checks above ease the avatar toward x=3; the carried-tool pins measure
// in avatar space at the origin, so walk it home first (same 60 ticks the
// settle below uses to reach the pose).
avatar.setTarget(0, 0, 0, 0);
for (let i = 0; i < 240; i++) avatar.update(1 / 60);
avatar.setPitch(0);
avatar.setCrouch(false);
avatar.setFlashlight(true);
avatar.setCarrying('flashlight');
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);

// Flashlight keeps the baked torch and never mounts a second torch mesh.
check(
  'flashlight and uv keep the single baked torch, no mounted tool, lens lit/dark',
  carriedAv.torchGroup.children.length === 0 &&
    torchBarrelCount(visibleKitSamples()) > 30 &&
    (() => {
      avatar.setFlashlight(false);
      avatar.update(1 / 60);
      const dark = carriedAv.torchLens.emissiveIntensity;
      avatar.setFlashlight(true);
      avatar.update(1 / 60);
      return dark === 0.05 && carriedAv.torchLens.emissiveIntensity === 2.4;
    })(),
  `${carriedAv.torchGroup.children.length} mounted groups, barrel ${torchBarrelCount(visibleKitSamples())} verts`,
);

avatar.setCarrying('uv');
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
check(
  'uv keeps the existing torch path without mounting a second mesh',
  carriedAv.torchGroup.children.length === 0 &&
    torchBarrelCount(visibleKitSamples()) > 30,
  `${carriedAv.torchGroup.children.length} mounted groups`,
);

// Every tool id mounts one finite hand-held group with its own triangle count.
const handZone: Bounds = {
  minX: -0.4,
  maxX: -0.02,
  minY: 0.66,
  maxY: 1.3,
  minZ: -0.42,
  maxZ: 0.22,
};
let maxToolTris = 0;
let worstTool = '';
const toolFailures: string[] = [];
for (const def of TOOL_DEFS) {
  const id = def.id;
  avatar.setCarrying(id);
  avatar.update(1 / 60);
  avatar.group.updateMatrixWorld(true);
  const children = [...carriedAv.torchGroup.children];
  const expected = toolTris(id);
  const torchSamples = visibleKitSamples();
  if (id === 'flashlight' || id === 'uv') {
    if (children.length !== 0 || torchBarrelCount(torchSamples) === 0) {
      toolFailures.push(`${id}: expected baked torch only`);
    }
    continue;
  }
  const group = children[0] as THREE.Group | undefined;
  const stats = group ? groupStats(group) : null;
  if (
    children.length !== 1 ||
    !group ||
    group.name !== `tool:${id}` ||
    !stats ||
    !stats.finite ||
    stats.samples === 0 ||
    stats.meshes < 1 ||
    stats.meshes > 3 ||
    stats.tris !== expected ||
    stats.tris > 800
  ) {
    toolFailures.push(
      `${id}: children=${children.length} name=${group?.name} meshes=${stats?.meshes} tris=${stats?.tris} expected=${expected} finite=${stats?.finite} samples=${stats?.samples}`,
    );
    continue;
  }
  if (torchBarrelCount(torchSamples) !== 0) {
    toolFailures.push(
      `${id}: torch barrel still drawn (${torchBarrelCount(torchSamples)} verts), groups ${carriedAv.kitMesh.geometry.groups.map((g) => g.count).join('/')}`,
    );
    continue;
  }
  const b = stats.bounds;
  if (
    b.minX < handZone.minX ||
    b.maxX > handZone.maxX ||
    b.minY < handZone.minY ||
    b.maxY > handZone.maxY ||
    b.minZ < handZone.minZ ||
    b.maxZ > handZone.maxZ
  ) {
    toolFailures.push(
      `${id}: out of hand zone x ${b.minX.toFixed(2)}..${b.maxX.toFixed(2)} y ${b.minY.toFixed(2)}..${b.maxY.toFixed(2)} z ${b.minZ.toFixed(2)}..${b.maxZ.toFixed(2)}`,
    );
    continue;
  }
  if (stats.tris > maxToolTris) {
    maxToolTris = stats.tris;
    worstTool = id;
  }
}
check(
  `every tool id mounts one finite held-tool group in the right hand (tris = tool mesh, <=800/tool budget)`,
  toolFailures.length === 0,
  toolFailures.length
    ? toolFailures.join('; ')
    : `${TOOL_DEFS.length} tools, max ${maxToolTris} tris on ${worstTool}, avatar base ${triangles} tris`,
);

// Long tools lie along the torch axis; boxy tools face forward from the grip.
avatar.setCarrying('thermometer');
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const longTool = carriedAv.torchGroup.children[0] as THREE.Group;
const longMounted = longTool?.parent === carriedAv.torchGroup;
const longStats = longTool ? groupStats(longTool) : null;
avatar.setCarrying('camera');
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const boxyTool = carriedAv.torchGroup.children[0] as THREE.Group;
const boxyStats = boxyTool ? groupStats(boxyTool) : null;
check(
  'long tools lie along the hand and boxy devices turn their face forward',
  longMounted &&
    boxyTool?.parent === carriedAv.torchGroup &&
    Math.abs(longTool.rotation.y) < 1e-6 &&
    Math.abs(Math.abs(boxyTool.rotation.y) - Math.PI) < 1e-6 &&
    longTool.position.y > boxyTool.position.y &&
    (longStats?.bounds.maxZ ?? 1) - (longStats?.bounds.minZ ?? 0) > 0.15 &&
    (boxyStats?.bounds.maxY ?? 0) - (boxyStats?.bounds.minY ?? 1) > 0.05,
  `long mounted=${longMounted} y=${longTool?.position.y.toFixed(3)} ry=${longTool?.rotation.y.toFixed(2)} ` +
    `zspan ${((longStats?.bounds.maxZ ?? 0) - (longStats?.bounds.minZ ?? 0)).toFixed(3)} ` +
    `boxy y=${boxyTool?.position.y.toFixed(3)} ry=${boxyTool?.rotation.y.toFixed(2)} ` +
    `yspan ${((boxyStats?.bounds.maxY ?? 0) - (boxyStats?.bounds.minY ?? 0)).toFixed(3)}`,
);

// Swapping A -> B -> null disposes every geometry and material of the old tool.
avatar.setCarrying('camera');
avatar.update(1 / 60);
const swapA = carriedAv.torchGroup.children[0] as THREE.Group;
const disposeA = watchDispose(swapA);
avatar.setCarrying('book');
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const swapB = carriedAv.torchGroup.children[0] as THREE.Group;
const disposeB = watchDispose(swapB);
const aGone = !carriedAv.torchGroup.children.includes(swapA);
const bMounted = swapB !== swapA && swapB?.name === 'tool:book';
avatar.setCarrying(null);
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const nullSamples = visibleKitSamples();
check(
  'swapping camera -> book -> null disposes the old tool geometries and materials',
  aGone &&
    bMounted &&
    disposeA.geometry === disposeA.geometries &&
    disposeA.material === disposeA.materials &&
    disposeA.geometry > 0 &&
    disposeA.material > 0 &&
    disposeB.geometry === disposeB.geometries &&
    disposeB.material === disposeB.materials &&
    disposeB.geometry > 0 &&
    disposeB.material > 0 &&
    carriedAv.torchGroup.children.length === 0 &&
    torchBarrelCount(nullSamples) === 0 &&
    nullSamples.some((s) => isSkin(s)),
  `A geo=${disposeA.geometry}/${disposeA.geometries} mat=${disposeA.material}/${disposeA.materials}, ` +
    `B geo=${disposeB.geometry}/${disposeB.geometries} mat=${disposeB.material}/${disposeB.materials}, ` +
    `torch hidden=${torchBarrelCount(nullSamples) === 0}, hand still visible=${nullSamples.some((s) => isSkin(s))}`,
);

// An unknown id leaves the bare hand with no placeholder mounted.
avatar.setCarrying('not-a-tool');
avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const unknownSamples = visibleKitSamples();
check(
  'an unknown tool id mounts nothing and keeps the baked torch hidden',
  carriedAv.torchGroup.children.length === 0 &&
    torchBarrelCount(unknownSamples) === 0 &&
    unknownSamples.some((s) => isSkin(s)),
  `${carriedAv.torchGroup.children.length} mounted groups`,
);

// Hand pose rides the torch bone: pitch and crouch carry the tool with it.
avatar.setCarrying('emf');
avatar.setPitch(0);
avatar.setCrouch(false);
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);
const held = carriedAv.torchGroup.children[0] as THREE.Group;
const heldAt = (): THREE.Vector3 => {
  avatar.group.updateMatrixWorld(true);
  // A point on the tool body, not the bone origin the tool pivots around.
  return held.localToWorld(new THREE.Vector3(0, 0.06, 0.05));
};
const p0 = heldAt();
avatar.setPitch(0.5);
for (let i = 0; i < 120; i++) avatar.update(1 / 60);
const pPitch = heldAt();
avatar.setPitch(0);
avatar.setCrouch(true);
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
const pCrouch = heldAt();
check(
  'aim pitch and crouch move the held tool with the torch bone (bone-parented)',
  held.parent === carriedAv.torchGroup &&
    held.parent.parent !== null &&
    p0.distanceTo(pPitch) > 0.02 &&
    pPitch.y > p0.y + 0.01 &&
    p0.distanceTo(pCrouch) > 0.1 &&
    pCrouch.y < p0.y - 0.1,
  `pitch moved ${p0.distanceTo(pPitch).toFixed(3)} m (dy ${(pPitch.y - p0.y).toFixed(3)}), ` +
    `crouch moved ${p0.distanceTo(pCrouch).toFixed(3)} m (dy ${(pCrouch.y - p0.y).toFixed(3)})`,
);

avatar.setCrouch(false);
avatar.setPitch(0);
avatar.setCarrying('flashlight');
for (let i = 0; i < 60; i++) avatar.update(1 / 60);
avatar.group.updateMatrixWorld(true);

/* ------------------------------------------- per-identity build & gait */

type Look = ReturnType<typeof avatarLook>;

interface Figure {
  root: RemoteAvatar;
  name: string;
  look: Look;
  meshes: THREE.Mesh[];
  samples: Sample[];
  suitSamples: Sample[];
  kitSamples: Sample[];
  headSamples: Sample[];
  bounds: Bounds;
  height: number;
  width: number;
  depth: number;
  tris: number;
  drawSlots: number;
  sprites: number;
  fingerprint: string;
  bodyMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  kitMats: THREE.Material[];
}

/** Hash of geometry, vertex colours, indices and rest bones — not material tint. */
function geometryFingerprint(root: THREE.Object3D): string {
  let h = 2166136261 >>> 0;
  let count = 0;
  const feed = (value: number): void => {
    const n = Math.round(value * 10000) | 0;
    for (let shift = 0; shift < 24; shift += 8) {
      h ^= (n >>> shift) & 0xff;
      h = Math.imul(h, 16777619) >>> 0;
    }
    count++;
  };
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      feed(position.getX(i));
      feed(position.getY(i));
      feed(position.getZ(i));
    }
    const colour = mesh.geometry.getAttribute('color');
    if (colour) {
      for (let i = 0; i < colour.count; i++) {
        feed(colour.getX(i));
        feed(colour.getY(i));
        feed(colour.getZ(i));
      }
    }
    const index = mesh.geometry.getIndex();
    if (index) {
      for (let i = 0; i < index.count; i++) feed(index.getX(i));
    }
    const skinned = mesh as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      for (const bone of skinned.skeleton.bones) {
        feed(bone.position.x);
        feed(bone.position.y);
        feed(bone.position.z);
      }
    }
  });
  return `${h.toString(16)}:${count}`;
}

function pinFigure(root: RemoteAvatar, name: string): Figure {
  const look = avatarLook(name);
  root.group.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  let sprites = 0;
  let drawSlots = 0;
  let tris = 0;
  root.group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      meshes.push(mesh);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      drawSlots += mats.length;
      const index = mesh.geometry.getIndex();
      const count = index ? index.count : mesh.geometry.getAttribute('position').count;
      tris += Math.floor(count / 3);
    } else if ((object as THREE.Sprite).isSprite) {
      sprites++;
    }
  });
  const parts = meshes.flatMap(sampleMesh);
  const samples = parts.flatMap((p) => p.samples);
  const bounds = boundsOf(samples);
  const bodyMat = (root as unknown as { bodyMat: THREE.MeshStandardMaterial }).bodyMat;
  const headMesh = (root as unknown as { headMesh: THREE.Mesh }).headMesh;
  const kitMesh = (root as unknown as { kitMesh: THREE.SkinnedMesh }).kitMesh;
  const suitMesh = meshes.find((m) => m.material === bodyMat);
  if (!suitMesh) throw new Error(`cannot find suit mesh for ${name}`);
  const suitSamples = parts
    .filter((p) => p.mesh === suitMesh)
    .flatMap((p) => p.samples);
  const kitSamples = parts.filter((p) => p.mesh === kitMesh).flatMap((p) => p.samples);
  const headSamples = parts
    .filter((p) => p.mesh === headMesh)
    .flatMap((p) => p.samples);
  return {
    root,
    name,
    look,
    meshes,
    samples,
    suitSamples,
    kitSamples,
    headSamples,
    bounds,
    height: bounds.maxY - bounds.minY,
    width: bounds.maxX - bounds.minX,
    depth: bounds.maxZ - bounds.minZ,
    tris,
    drawSlots,
    sprites,
    fingerprint: geometryFingerprint(root.group),
    bodyMat,
    headMat: headMesh.material as THREE.MeshStandardMaterial,
    kitMats: Array.isArray(kitMesh.material) ? kitMesh.material : [kitMesh.material],
  };
}

console.log('\nPer-identity variation (hashed from the name, deterministic):');

const pool = [
  'Riley',
  'Morgan',
  'Casey',
  'Rowan',
  'Alex',
  'Jordan',
  'Sam',
  'Taylor',
  'Quinn',
  'Avery',
  'Blake',
  'Drew',
  'Ellis',
  'Finley',
  'Harper',
  'Jesse',
  'Kai',
  'Logan',
  'Marley',
  'Noor',
  'Oakley',
  'Parker',
  'Reese',
  'Sage',
  'Tessa',
  'Uma',
  'Vale',
  'Wren',
  'Xen',
  'Yuri',
  'Zane',
  'Arden',
  'Briar',
  'Cedar',
  'Devon',
  'Emery',
  'Flynn',
  'Greer',
  'Hollis',
  'Indigo',
  ...Array.from({ length: 24 }, (_, i) => `Investigator ${i + 1}`),
];
const poolLooks = pool.map((name) => ({ name, look: avatarLook(name) }));
const selectedNames = new Set<string>(['Riley', 'Morgan', 'Casey', 'Rowan']);
const addFirst = (pred: (look: Look) => boolean): void => {
  const hit =
    poolLooks.find(({ name, look }) => !selectedNames.has(name) && pred(look)) ??
    poolLooks.find(({ look }) => pred(look));
  if (hit) selectedNames.add(hit.name);
};
for (const hair of ['cap', 'short', 'bald'] as const) {
  addFirst((l) => l.hair === hair);
}
for (const pack of ['none', 'small', 'large'] as const) {
  addFirst((l) => l.pack === pack);
}
for (const band of [0xffb454, 0xffd24a, 0xff9f45]) {
  addFirst((l) => l.band === band);
}
const byHeight = [...poolLooks].sort((a, b) => a.look.height - b.look.height);
const byBulk = [...poolLooks].sort((a, b) => a.look.bulk - b.look.bulk);
selectedNames.add(byHeight[0]!.name);
selectedNames.add(byHeight[byHeight.length - 1]!.name);
selectedNames.add(byBulk[0]!.name);
selectedNames.add(byBulk[byBulk.length - 1]!.name);

const figures = [...selectedNames].map((name) =>
  pinFigure(new RemoteAvatar(0x8fa3b8, name), name),
);
console.log(
  'name           height  width  depth  bulk  hair   pack   band    sleeve boot            temp    tris',
);
for (const f of figures) {
  console.log(
    `${f.name.padEnd(14)} ${f.height.toFixed(3)}  ${f.width.toFixed(3)}  ${f.depth.toFixed(3)}  ${f.look.bulk.toFixed(2)}  ` +
      `${f.look.hair.padEnd(6)} ${f.look.pack.padEnd(6)} #${f.look.band.toString(16).padStart(6, '0')} ` +
      `${f.look.sleeveShade.toFixed(2)}   ${f.look.bootShade.toFixed(2)}/+${f.look.bootWarm.toFixed(3)}  ` +
      `${f.look.temperament.padEnd(6)}  ${f.tris}`,
  );
}

const maxFigureTris = Math.max(...figures.map((f) => f.tris));
const budgetFiguresOk = figures.every(
  (f) =>
    f.meshes.length === 3 &&
    f.sprites === 1 &&
    f.drawSlots === 4 &&
    f.tris <= 2600 &&
    Number.isFinite(f.bounds.minY) &&
    Math.abs(f.bounds.minY) < 0.04 &&
    f.height >= 1.67 &&
    f.height <= 1.865 &&
    Math.abs(f.height - f.look.height) < 0.015,
);
check(
  'every hashed identity keeps 3 meshes + nameplate, 4 slots, <=2600 tris and its height band',
  budgetFiguresOk,
  `${figures.length} identities, max ${maxFigureTris} tris, heights ${Math.min(...figures.map((f) => f.height)).toFixed(3)}..${Math.max(...figures.map((f) => f.height)).toFixed(3)} m`,
);

const figureHeights = figures.map((f) => f.height);
const figureWidths = figures.map((f) => f.width);
const heightSpread = Math.max(...figureHeights) - Math.min(...figureHeights);
const widthSpread = Math.max(...figureWidths) - Math.min(...figureWidths);
const proportions = new Set(figures.map((f) => (f.height / f.width).toFixed(2)));
check(
  'distinct names produce measurably different bbox proportions (height and width)',
  heightSpread > 0.05 &&
    widthSpread > 0.04 &&
    new Set(figureHeights.map((v) => v.toFixed(2))).size >= 3 &&
    new Set(figureWidths.map((v) => v.toFixed(2))).size >= 3 &&
    proportions.size >= 3,
  `height spread ${heightSpread.toFixed(3)} m, width spread ${widthSpread.toFixed(3)} m, ${proportions.size} height/width ratios`,
);

const firstMorgan = pinFigure(new RemoteAvatar(0x111111, 'Morgan'), 'Morgan');
const secondMorgan = pinFigure(new RemoteAvatar(0x222222, 'Morgan'), 'Morgan');
const rebuiltMorgan = new RemoteAvatar(0x333333, 'Tester');
rebuiltMorgan.setIdentity('Morgan', 0x6ea8fe);
const rebuiltFigure = pinFigure(rebuiltMorgan, 'Morgan');
check(
  'same name twice — and rebuilt through setIdentity — is the identical person',
  firstMorgan.fingerprint === secondMorgan.fingerprint &&
    firstMorgan.fingerprint === rebuiltFigure.fingerprint &&
    firstMorgan.height === secondMorgan.height &&
    firstMorgan.width === secondMorgan.width &&
    firstMorgan.height === rebuiltFigure.height &&
    JSON.stringify(avatarLook('Morgan')) === JSON.stringify(avatarLook('Morgan')),
  `fingerprint ${firstMorgan.fingerprint}, height ${firstMorgan.height.toFixed(3)} m`,
);

const recolour = pinFigure(new RemoteAvatar(0x112233, 'Morgan'), 'Morgan');
const recolourBefore = recolour.fingerprint;
recolour.root.setIdentity('Morgan', '#6ea8fe');
recolour.root.group.updateMatrixWorld(true);
const recolourAfter = geometryFingerprint(recolour.root.group);
const gearUntinted = figures.every(
  (f) =>
    f.bodyMat.color.getHexString() === '8fa3b8' &&
    f.headMat.color.getHexString() === 'b9a48c' &&
    f.kitMats.some(
      (m) =>
        (m as THREE.MeshStandardMaterial).vertexColors &&
        (m as THREE.MeshStandardMaterial).color.getHexString() === 'ffffff',
    ),
);
check(
  'identity colour still tints the suit only, never skin or gear',
  gearUntinted &&
    recolour.bodyMat.color.getHexString() === '6ea8fe' &&
    recolour.headMat.color.getHexString() === 'b9a48c' &&
    recolour.kitMats.some(
      (m) =>
        (m as THREE.MeshStandardMaterial).vertexColors &&
        (m as THREE.MeshStandardMaterial).color.getHexString() === 'ffffff',
    ) &&
    recolourAfter === recolourBefore,
  `suit=${recolour.bodyMat.color.getHexString()}, head=${recolour.headMat.color.getHexString()}, geometry fingerprint unchanged`,
);

const capFigure = figures.find((f) => f.look.hair === 'cap');
const shortFigure = figures.find((f) => f.look.hair === 'short');
const baldFigure = figures.find((f) => f.look.hair === 'bald');
const darkHairOf = (f: Figure): number =>
  f.headSamples.filter(
    (s) => s.y > 1.69 * f.look.heightScale && s.r < 0.15 && s.g < 0.12,
  ).length;
const darkTotalOf = (f: Figure): number =>
  f.headSamples.filter((s) => s.r < 0.15 && s.g < 0.12).length;
if (!capFigure || !shortFigure || !baldFigure) {
  check('hair styles cap, short and bald appear among names', false);
} else {
  const capDark = darkHairOf(capFigure);
  const shortDark = darkHairOf(shortFigure);
  const baldDark = darkHairOf(baldFigure);
  const capTotal = darkTotalOf(capFigure);
  const shortTotal = darkTotalOf(shortFigure);
  const baldTotal = darkTotalOf(baldFigure);
  const baldScalp = baldFigure.headSamples.filter(
    (s) =>
      s.y > 1.69 * baldFigure.look.heightScale && s.r > 0.5 && s.r < 0.99 && s.g > 0.5,
  ).length;
  const capMinZ = boundsOf(capFigure.headSamples).minZ;
  const shortMinZ = boundsOf(shortFigure.headSamples).minZ;
  check(
    'hair variants differ in geometry: cap brim, short crop, skull-toned bald scalp',
    capTotal > shortTotal &&
      shortTotal - baldTotal > 40 &&
      capDark > 20 &&
      shortDark > 20 &&
      baldDark === 0 &&
      baldScalp > 20 &&
      capFigure.headSamples.length > shortFigure.headSamples.length &&
      capMinZ < shortMinZ - 0.005,
    `dark hair above scalp cap=${capDark}/short=${shortDark}/bald=${baldDark}, dark totals ${capTotal}/${shortTotal}/${baldTotal}, scalp=${baldScalp}, cap minZ=${capMinZ.toFixed(3)} vs short ${shortMinZ.toFixed(3)}`,
  );
}

const bandHexes = new Set(figures.map((f) => f.look.band));
const bandFiguresOk = figures.every((f) => {
  const bandSamples = f.kitSamples.filter(isHiVis);
  const expectedTone = new THREE.Color(f.look.band);
  const matchesTint = bandSamples.some(
    (s) =>
      Math.abs(s.r - expectedTone.r) < 0.002 &&
      Math.abs(s.g - expectedTone.g) < 0.002 &&
      Math.abs(s.b - expectedTone.b) < 0.002,
  );
  return bandSamples.length > 20 && matchesTint && !f.suitSamples.some(isHiVis);
});
check(
  'the hi-vis band wraps every chest in its hashed tint, kit-only vertex colour',
  bandFiguresOk && bandHexes.size >= 2,
  `${bandHexes.size} tints: ${[...bandHexes].map((h) => '#' + h.toString(16)).join(', ')}`,
);

const packInfo = (f: Figure): { count: number; maxZ: number; straps: number } => {
  const h = f.look.heightScale;
  const b = f.look.bulk;
  const packSamples = f.kitSamples.filter(
    (s) =>
      !isHiVis(s) && s.r < 0.2 && s.g < 0.2 && s.b < 0.2 && s.y > 1.0 * h && s.z > 0.09,
  );
  const straps = f.kitSamples.filter(
    (s) =>
      s.y > 1.12 * h &&
      s.y < 1.45 * h &&
      s.z < -0.08 &&
      Math.abs(s.x) > 0.06 * b &&
      Math.abs(s.x) < 0.16 * b,
  );
  return {
    count: packSamples.length,
    maxZ: packSamples.length ? Math.max(...packSamples.map((s) => s.z)) : 0,
    straps: straps.length,
  };
};
const nonePack = figures.find((f) => f.look.pack === 'none');
const smallPack = figures.find((f) => f.look.pack === 'small');
const largePack = figures.find((f) => f.look.pack === 'large');
if (!nonePack || !smallPack || !largePack) {
  check('pack styles none, small and large appear among names', false);
} else {
  const noneInfo = packInfo(nonePack);
  const smallInfo = packInfo(smallPack);
  const largeInfo = packInfo(largePack);
  check(
    'backpack presence and size follow the identity hash, straps stay on the jacket',
    noneInfo.count === 0 &&
      smallInfo.count > 20 &&
      largeInfo.count > 20 &&
      largeInfo.maxZ > smallInfo.maxZ + 0.02 &&
      figures.every((f) => packInfo(f).straps > 10),
    `none=${noneInfo.count} verts, small=${smallInfo.count} verts maxZ ${smallInfo.maxZ.toFixed(3)}, large=${largeInfo.count} verts maxZ ${largeInfo.maxZ.toFixed(3)}`,
  );
}

const sleeveColours = new Set<string>();
let sleeveMatched = true;
const bootColours = new Set<string>();
let bootsDark = true;
for (const f of figures) {
  const h = f.look.heightScale;
  const b = f.look.bulk;
  const sleeves = f.suitSamples.filter(
    (s) => s.y > 0.98 * h && s.y < 1.15 * h && Math.abs(s.x) > 0.16 * b,
  );
  if (
    !sleeves.some(
      (s) =>
        Math.abs(s.r - f.look.sleeveShade) < 0.004 &&
        Math.abs(s.g - f.look.sleeveShade) < 0.004 &&
        Math.abs(s.b - f.look.sleeveShade) < 0.004,
    )
  ) {
    sleeveMatched = false;
  }
  for (const s of sleeves) {
    sleeveColours.add(`${s.r.toFixed(3)},${s.g.toFixed(3)},${s.b.toFixed(3)}`);
  }
  const boots = f.suitSamples.filter(
    (s) => s.y < 0.2 * h && s.r < 0.2 && s.g < 0.2 && s.b < 0.2,
  );
  if (boots.length < 20) bootsDark = false;
  for (const s of boots) {
    if (s.r >= 0.2 || s.g >= 0.2 || s.b >= 0.2) bootsDark = false;
    bootColours.add(`${s.r.toFixed(3)},${s.g.toFixed(3)},${s.b.toFixed(3)}`);
  }
}
check(
  'sleeve and boot vertex tones jitter with the identity hash',
  sleeveMatched && sleeveColours.size > 2 && bootsDark && bootColours.size > 1,
  `${sleeveColours.size} sleeve tones (all match look), ${bootColours.size} dark boot tones`,
);

const botNames = ['Riley', 'Morgan', 'Casey', 'Rowan'];
const botTemperaments = ['steady', 'sharp', 'nervy', 'dry'];
const botLooks = botNames.map((name) => avatarLook(name));
const botLeans = botNames.map((name) => {
  const bot = new RemoteAvatar(0x6ea8fe, name);
  bot.setTarget(3, 0, 0, 0);
  bot.update(1 / 60);
  const body = (bot as unknown as { body: THREE.Group }).body;
  const lean = body.rotation.x;
  bot.dispose();
  return lean;
});
check(
  'bot temperaments (steady/sharp/nervy/dry) read out as distinct mechanical gaits',
  botLooks.every((l, i) => l.temperament === botTemperaments[i]) &&
    new Set(
      botLooks.map(
        (l) => `${l.gait.swing}/${l.gait.cadence}/${l.gait.bob}/${l.gait.sway}`,
      ),
    ).size === 4 &&
    new Set(botLeans.map((v) => v.toFixed(3))).size === 4 &&
    botLeans.every((v, i) => Math.abs(v - botLooks[i]!.gait.lean) < 1e-6),
  botNames
    .map(
      (name, i) =>
        `${name}=${botLooks[i]!.temperament} lean ${botLeans[i]!.toFixed(3)} cadence ${botLooks[i]!.gait.cadence}`,
    )
    .join(', '),
);

for (const f of [...figures, firstMorgan, secondMorgan, rebuiltFigure, recolour]) {
  f.root.dispose();
}

avatar.dispose();

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery remote avatar check passed.');
