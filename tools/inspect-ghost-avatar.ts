/**
 * The ghost's body, one silhouette per roster id.
 *
 * The critique's ship-blocker #1: all thirty ghosts wore one hooded slug
 * mesh with chevron "^ ^" eyes (shot 09). This inspector measures the
 * actual geometry of every roster ghost and proves:
 *
 *   - every roster id has its own spec row;
 *   - every silhouette differs mechanically from every other (bbox
 *     proportions, height, hem, shoulders, eyes) - not only in tint;
 *   - eye shapes are real geometry (pits, slits, needles, single, rings,
 *     trio) with distinct vertex counts and bounds, never chevrons;
 *   - the classic Spirit default still satisfies the body shape contract the
 *     perf inspector pins;
 *   - a manifesting ghost is translucent at render time (shader alpha cap)
 *     even while the material opacity contract stays intact;
 *   - vertex counts stay low for integrated GPUs.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-ghost-avatar.ts
 */

import { readFileSync } from 'node:fs';
import type * as THREE from 'three';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import {
  GhostAvatar,
  GHOST_SILHOUETTES,
  HUNT_MANIFEST_ALPHA,
  MANIFEST_ALPHA,
  ghostAvatarSpec,
} from '../src/game/player/ghost-avatar.js';
import type { EyeShape, GhostSilhouette } from '../src/game/player/ghost-avatar.js';
import { repoPath } from './repo-root.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/** Expected vertex count of the merged eye geometry per eye shape. */
const EYE_VERTICES: Record<EyeShape, number> = {
  pits: 2 * 11 * 9, // two SphereGeometry(10, 8)
  slits: 2 * 11 * 7, // two flattened SphereGeometry(10, 6)
  needles: 2 * 9 * 9, // two tall SphereGeometry(8, 8)
  rings: 2 * 7 * 13, // two TorusGeometry(6, 12)
  single: 13 * 11, // one SphereGeometry(12, 10)
  trio: 3 * 9 * 7, // three SphereGeometry(8, 6)
};

interface Measured {
  id: string;
  spec: GhostSilhouette;
  bodyVertices: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  widthX: number;
  depthZ: number;
  hem: number;
  waist: number;
  shoulders: number;
  /** Robe depth at the shoulder line (y 1.30..1.40), clear of the sleeves. */
  shoulderDepth: number;
  /** Widest sleeve cap x at the upper arm (y 1.28..1.34). */
  armSpan: number;
  eyeVertices: number;
  eyeShape: EyeShape;
  eyeMinX: number;
  eyeMaxX: number;
  eyeMinY: number;
  eyeMaxY: number;
  eyeMinZ: number;
  eyeMaxZ: number;
  bodyMaterial: THREE.MeshStandardMaterial;
  voidMaterial: THREE.MeshStandardMaterial | undefined;
  eyeMaterial: THREE.MeshBasicMaterial | undefined;
  uniforms: Record<string, { value: unknown }> | null;
  meshes: number;
  callbackInjected: boolean;
}

/** Measures one avatar from the vertices it is actually drawn from. */
function measure(avatar: GhostAvatar): Measured {
  const meshes: THREE.Mesh[] = [];
  avatar.group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) meshes.push(mesh);
  });
  const body = meshes[0];
  const bodyPositions = body?.geometry.getAttribute('position') as
    THREE.BufferAttribute | undefined;
  const bodyMaterial = body?.material as THREE.MeshStandardMaterial;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let hem = 0;
  let waist = 0;
  let shoulders = 0;
  let shoulderDepth = 0;
  let armSpan = 0;
  if (bodyPositions) {
    for (let i = 0; i < bodyPositions.count; i++) {
      const x = bodyPositions.getX(i);
      const y = bodyPositions.getY(i);
      const z = bodyPositions.getZ(i);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      const radius = Math.hypot(x, z);
      if (y >= 0 && y <= 0.2) hem = Math.max(hem, radius);
      // Torso-only waist (round-10): the rebuilt sleeves now legitimately
      // pass through y 0.9-1.1 outboard of the robe, so the band's widest
      // radius measures arms, not waist. The robe is a surface of
      // revolution present at every height, so the torso radius is the
      // band's MINIMUM radius; sleeves only add wider vertices.
      if (y >= 0.9 && y <= 1.1) waist = waist === 0 ? radius : Math.min(waist, radius);
      if (y >= 1.3 && y <= 1.4) {
        shoulders = Math.max(shoulders, radius);
        shoulderDepth = Math.max(shoulderDepth, Math.abs(z));
      }
      // Capsule sleeves carry vertices only in their caps. The upper arm
      // cap sits at armY; the forearm caps sit lower and forward, so the
      // sleeve reach is the widest |x| across the whole arm band.
      if (y >= 0.95 && y <= 1.45) armSpan = Math.max(armSpan, Math.abs(x));
    }
  }

  const eyes = meshes.find(
    (mesh) => (mesh.material as THREE.Material).type === 'MeshBasicMaterial',
  );
  const hollow = meshes.find((mesh) => mesh !== body && mesh !== eyes);
  eyes?.geometry.computeBoundingBox();
  const box = eyes?.geometry.boundingBox ?? null;

  // Inject the body shader's onBeforeCompile into a fake shader to prove what
  // it actually contributes, without needing a WebGL context. The injected
  // uniform objects are kept so the pin can read what update() drives them to.
  let callbackInjected = false;
  let uniforms: Record<string, { value: unknown }> | null = null;
  if (bodyMaterial && typeof bodyMaterial.onBeforeCompile === 'function') {
    const fake = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader:
        '#include <common>\n#include <emissivemap_fragment>\n#include <alphatest_fragment>',
    };
    bodyMaterial.onBeforeCompile(
      fake as unknown as THREE.WebGLProgramParametersWithUniforms,
      {
        // Only the fields the callback touches are read.
      } as unknown as THREE.WebGLRenderer,
    );
    uniforms = fake.uniforms;
    callbackInjected =
      fake.uniforms.uManifest !== undefined &&
      fake.uniforms.uHemHigh !== undefined &&
      fake.uniforms.uRim !== undefined &&
      fake.fragmentShader.includes('diffuseColor.a *= uManifest;') &&
      fake.vertexShader.includes('transformed.x +=');
  }

  return {
    id: avatar.ghostId,
    spec: avatar.spec,
    bodyVertices: bodyPositions?.count ?? 0,
    minX,
    maxX,
    minY,
    maxY,
    widthX: maxX - minX,
    depthZ: maxZ - minZ,
    hem,
    waist,
    shoulders,
    shoulderDepth,
    armSpan,
    eyeVertices: eyes?.geometry.getAttribute('position')?.count ?? 0,
    eyeShape: avatar.spec.eyes.shape,
    eyeMinX: box?.min.x ?? 0,
    eyeMaxX: box?.max.x ?? 0,
    eyeMinY: box?.min.y ?? 0,
    eyeMaxY: box?.max.y ?? 0,
    eyeMinZ: box?.min.z ?? 0,
    eyeMaxZ: box?.max.z ?? 0,
    bodyMaterial,
    voidMaterial: hollow?.material as THREE.MeshStandardMaterial | undefined,
    eyeMaterial: eyes?.material as THREE.MeshBasicMaterial | undefined,
    uniforms,
    meshes: meshes.length,
    callbackInjected,
  };
}

/* ------------------------------------------------------------- the roster */

console.log('\nThe roster: every ghost has its own silhouette.');
check(
  'every roster ghost has a silhouette row and no extra rows exist',
  GHOST_ROSTER.length === 30 &&
    Object.keys(GHOST_SILHOUETTES).length === GHOST_ROSTER.length &&
    GHOST_ROSTER.every((ghost) => ghost.id in GHOST_SILHOUETTES),
  `${GHOST_ROSTER.length} roster ids, ${Object.keys(GHOST_SILHOUETTES).length} rows`,
);

const specRows = GHOST_ROSTER.map((ghost) => JSON.stringify(ghostAvatarSpec(ghost.id)));
check(
  'no two ghosts share the same parameter row',
  new Set(specRows).size === GHOST_ROSTER.length,
  `${new Set(specRows).size} distinct rows of ${specRows.length}`,
);

const measured: Measured[] = [];
for (const ghost of GHOST_ROSTER) {
  const avatar = new GhostAvatar(ghost.id);
  const m = measure(avatar);
  measured.push(m);

  // Three meshes and finite, real geometry.
  const finite = m.bodyVertices > 0 && m.eyeVertices > 0 && Number.isFinite(m.maxY);
  check(
    `${ghost.id}: one body, one hollow, one eye mesh with finite geometry`,
    m.meshes === 3 && finite && m.callbackInjected,
    `${m.meshes} meshes, ${m.bodyVertices} body verts, ${m.eyeVertices} eye verts, ` +
      `height ${m.maxY.toFixed(2)} m, shape ${m.eyeShape}`,
  );

  // Low vertex budget for Intel HD 4000 class hardware.
  check(
    `${ghost.id}: vertex count is low enough for integrated graphics`,
    m.bodyVertices + m.eyeVertices <= 2600,
    `${m.bodyVertices + m.eyeVertices} vertices`,
  );

  // Body colour stays dark but visible to the torch (linear luminance).
  const lum =
    0.2126 * m.bodyMaterial.color.r +
    0.7152 * m.bodyMaterial.color.g +
    0.0722 * m.bodyMaterial.color.b;
  check(
    `${ghost.id}: body tint is dark but torch-lit`,
    lum > 0.008 && lum < 0.2,
    `luminance ${lum.toFixed(4)}`,
  );

  // Eye geometry matches the declared shape mechanically, and the eyes sit
  // in the head hollow inside the figure's bounds.
  check(
    `${ghost.id}: eye geometry matches its declared ${m.eyeShape} shape`,
    m.eyeVertices === EYE_VERTICES[m.eyeShape] &&
      m.eyeMinX >= m.minX - 1e-4 &&
      m.eyeMaxX <= m.maxX + 1e-4 &&
      m.eyeMinY >= m.minY + 0.5 * (m.maxY - m.minY) &&
      m.eyeMaxY <= m.maxY &&
      m.eyeMinZ < -0.02 &&
      m.eyeMaxZ < 0,
    `${m.eyeVertices} verts, expected ${EYE_VERTICES[m.eyeShape]}, ` +
      `x ${m.eyeMinX.toFixed(3)}..${m.eyeMaxX.toFixed(3)}, ` +
      `y ${m.eyeMinY.toFixed(3)}..${m.eyeMaxY.toFixed(3)}, ` +
      `z ${m.eyeMinZ.toFixed(3)}..${m.eyeMaxZ.toFixed(3)}`,
  );

  avatar.dispose();
}

/* ------------------------------------------------- mechanical distinctness */

console.log('\nDistinctness: measured geometry, not tint.');

const signatures = measured.map((m) =>
  [m.maxY, m.widthX, m.depthZ, m.hem, m.waist, m.shoulders, m.eyeShape, m.eyeVertices]
    .map((v) => (typeof v === 'number' ? v.toFixed(3) : v))
    .join('|'),
);
check(
  'all 30 silhouettes have different measured geometry signatures',
  new Set(signatures).size === measured.length,
  `${new Set(signatures).size} distinct signatures of ${measured.length}`,
);

const shapeCounts = new Map<string, number>();
for (const m of measured) {
  shapeCounts.set(m.eyeShape, (shapeCounts.get(m.eyeShape) ?? 0) + 1);
}
const allShapes: EyeShape[] = ['pits', 'slits', 'needles', 'single', 'rings', 'trio'];
check(
  'all six eye shapes are used and distinct eye vertex counts exist',
  allShapes.every((shape) => (shapeCounts.get(shape) ?? 0) >= 1) &&
    new Set(allShapes.map((shape) => EYE_VERTICES[shape])).size === allShapes.length,
  [...shapeCounts.entries()].map(([k, v]) => `${k}:${v}`).join(', '),
);
check(
  'no eye geometry is a chevron: every eye mesh is a sphere or torus primitive',
  measured.every((m) => EYE_VERTICES[m.eyeShape] === m.eyeVertices),
  'eye vertex counts match sphere/torus primitives only',
);

// Every pair must differ by at least 3 cm in a measured dimension, or in the
// eye geometry itself.
let closestPair = '';
let closestDiff = Infinity;
for (let i = 0; i < measured.length; i++) {
  for (let j = i + 1; j < measured.length; j++) {
    const a = measured[i];
    const b = measured[j];
    const dims = [
      Math.abs(a.maxY - b.maxY),
      Math.abs(a.widthX - b.widthX),
      Math.abs(a.depthZ - b.depthZ),
      Math.abs(a.hem - b.hem),
      Math.abs(a.shoulders - b.shoulders),
      Math.abs(a.waist - b.waist),
    ];
    const bodyDiff = Math.max(...dims);
    const eyeDiff = a.eyeShape !== b.eyeShape ? 1 : 0;
    const diff = eyeDiff > 0 ? Math.max(bodyDiff, 0.03) : bodyDiff;
    if (diff < closestDiff) {
      closestDiff = diff;
      closestPair = `${a.id} vs ${b.id}`;
    }
  }
}
check(
  'every pair of silhouettes differs by at least 3 cm or by eye shape',
  closestDiff >= 0.03,
  `closest pair ${closestPair} differs by ${closestDiff.toFixed(3)} m / eye shape`,
);

const heights = new Set(measured.map((m) => m.maxY.toFixed(2)));
check(
  'the roster spans a range of heights, not one tuned scale',
  Math.max(...measured.map((m) => m.maxY)) - Math.min(...measured.map((m) => m.maxY)) >
    0.5 && heights.size >= 15,
  `${heights.size} distinct heights from ${Math.min(...measured.map((m) => m.maxY)).toFixed(2)} to ` +
    `${Math.max(...measured.map((m) => m.maxY)).toFixed(2)} m`,
);
const widths = new Set(measured.map((m) => m.widthX.toFixed(2)));
check(
  'the roster spans a range of widths and depths',
  widths.size >= 10 && new Set(measured.map((m) => m.depthZ.toFixed(2))).size >= 10,
  `${widths.size} distinct widths`,
);

/* ------------------------------------------------- be-spoke parts present */

console.log('\nThe parts that make the silhouettes differ.');
const specList = measured.map((m) => m.spec);
check(
  'veils, mantles, horns, arms, hands, twins and hunches are each used',
  specList.filter((s) => s.veil > 0).length >= 5 &&
    specList.filter((s) => s.collar > 0).length >= 5 &&
    specList.filter((s) => s.horns > 0).length >= 4 &&
    specList.filter((s) => s.armLength > 0).length >= 15 &&
    specList.filter((s) => s.armLength === 0).length >= 3 &&
    specList.filter((s) => s.hand).length >= 8 &&
    specList.filter((s) => s.twin).length >= 1 &&
    specList.filter((s) => Math.abs(s.hunch) > 0.05).length >= 8 &&
    specList.filter((s) => Math.abs(s.lean) > 0.04).length >= 8,
  `veils ${specList.filter((s) => s.veil > 0).length}, ` +
    `mantles ${specList.filter((s) => s.collar > 0).length}, ` +
    `horns ${specList.filter((s) => s.horns > 0).length}, ` +
    `armless ${specList.filter((s) => s.armLength === 0).length}, ` +
    `hands ${specList.filter((s) => s.hand).length}, ` +
    `twins ${specList.filter((s) => s.twin).length}`,
);

/* --------------------------------------------- default Spirit contract */

console.log('\nThe Spirit default: the classic silhouette still holds.');
const spirit = new GhostAvatar();
const spiritMesh = measure(spirit);
check(
  'default avatar is the Spirit and keeps the perf contract shape',
  spirit.ghostId === 'spirit' &&
    spiritMesh.maxY > 1.95 &&
    spiritMesh.maxY < 2.01 &&
    spiritMesh.minY <= -0.02 &&
    spiritMesh.hem > 0.3 &&
    spiritMesh.hem <= 0.36 &&
    spiritMesh.waist <= 0.26 &&
    spiritMesh.shoulders >= 0.26,
  `peak ${spiritMesh.maxY.toFixed(3)} m, hem ${spiritMesh.minY.toFixed(3)} m, ` +
    `hem radius ${spiritMesh.hem.toFixed(3)}, waist ${spiritMesh.waist.toFixed(3)}, ` +
    `shoulders ${spiritMesh.shoulders.toFixed(3)}`,
);
check(
  'default eyes sit in the hollow where the perf contract expects them',
  spiritMesh.eyeMinY >= 1.52 &&
    spiritMesh.eyeMaxY <= 1.6 &&
    spiritMesh.eyeMaxZ < -0.09 &&
    Math.abs(spiritMesh.eyeMinX + spiritMesh.eyeMaxX) < 1e-6,
  `y ${spiritMesh.eyeMinY.toFixed(3)}..${spiritMesh.eyeMaxY.toFixed(3)}, ` +
    `z ${spiritMesh.eyeMinZ.toFixed(3)}..${spiritMesh.eyeMaxZ.toFixed(3)}, ` +
    `x ${spiritMesh.eyeMinX.toFixed(3)}..${spiritMesh.eyeMaxX.toFixed(3)}`,
);

/* ------------------------------------------------------- manifestation */

console.log(
  '\nManifestation: translucent while roaming, a solid apparition in the hunt.',
);
spirit.update({ x: 0, y: 0, z: 0 }, 'hunt', true, 1, { x: 0, y: 0, z: 1 });
const nearOpacity = spiritMesh.bodyMaterial.opacity;
const huntManifest = Number(spiritMesh.uniforms?.uManifest?.value);
const huntCentre = Number(spiritMesh.uniforms?.uCentreAlpha?.value);
const huntAlpha = huntManifest * huntCentre;
check(
  'the material opacity contract is kept for callers and inspect-perf',
  nearOpacity > 0.75 && spiritMesh.bodyMaterial.depthWrite,
  `opacity ${nearOpacity.toFixed(2)}, depthWrite ${spiritMesh.bodyMaterial.depthWrite}`,
);
check(
  'hunting raises the rendered alpha from the roam cap to near-solid',
  huntManifest === HUNT_MANIFEST_ALPHA &&
    HUNT_MANIFEST_ALPHA > 0.9 &&
    huntCentre >= 0.8 &&
    huntAlpha >= 0.8,
  `hunt manifest ${huntManifest} x centre ${huntCentre.toFixed(2)} = ` +
    `${huntAlpha.toFixed(2)} (roam cap was ${MANIFEST_ALPHA})`,
);
const voidColor = spiritMesh.voidMaterial?.color;
const voidLum = voidColor
  ? 0.2126 * voidColor.r + 0.7152 * voidColor.g + 0.0722 * voidColor.b
  : 1;
check(
  'the hunt hollow is near-black and opaque behind the eyes',
  voidLum < 0.001 &&
    (spiritMesh.voidMaterial?.opacity ?? 0) > 0.95 &&
    (spiritMesh.voidMaterial?.emissiveIntensity ?? 1) <= 0.1,
  `void luminance ${voidLum.toFixed(6)}, opacity ` +
    `${(spiritMesh.voidMaterial?.opacity ?? 0).toFixed(2)}`,
);
const eyeColor = spiritMesh.eyeMaterial?.color;
const eyePeak = eyeColor ? Math.max(eyeColor.r, eyeColor.g, eyeColor.b) : 0;
check(
  'hunting eyes brighten to a focal glow',
  eyePeak > 1.0 && (spiritMesh.eyeMaterial?.opacity ?? 0) > 0.95,
  `eye peak channel ${eyePeak.toFixed(2)}, opacity ` +
    `${(spiritMesh.eyeMaterial?.opacity ?? 0).toFixed(2)}`,
);
spirit.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1, { x: 8, y: 0, z: 0 });
const roamManifest = Number(spiritMesh.uniforms?.uManifest?.value);
const roamEyePeak = eyeColor ? Math.max(eyeColor.r, eyeColor.g, eyeColor.b) : 0;
check(
  'roaming returns to the 0.62 manifest alpha contract and thins with distance',
  roamManifest === MANIFEST_ALPHA &&
    MANIFEST_ALPHA < 0.75 &&
    spiritMesh.bodyMaterial.opacity < 0.75 &&
    !spiritMesh.bodyMaterial.depthWrite &&
    roamEyePeak < eyePeak,
  `roam manifest ${roamManifest}, material opacity ` +
    `${spiritMesh.bodyMaterial.opacity.toFixed(2)}, eye peak ` +
    `${roamEyePeak.toFixed(2)} vs hunt ${eyePeak.toFixed(2)}`,
);
spirit.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1, { x: 0, y: 0, z: 40 });
check(
  'far away the ghost thins into a shape and does not write depth',
  spiritMesh.bodyMaterial.opacity < 0.75 && !spiritMesh.bodyMaterial.depthWrite,
  `opacity ${spiritMesh.bodyMaterial.opacity.toFixed(2)}, ` +
    `depthWrite ${spiritMesh.bodyMaterial.depthWrite}`,
);
check(
  'shoulders and sleeves are thickened so the apparition reads as a body',
  spiritMesh.shoulderDepth >= 0.3 && spiritMesh.armSpan >= 0.32,
  `shoulder half-depth ${spiritMesh.shoulderDepth.toFixed(3)} m, ` +
    `sleeve reach ${spiritMesh.armSpan.toFixed(3)} m`,
);
spirit.dispose();

/* -------------------------------------------- arms clear the robe skirt */

// Round-10 regression pin (scoping lane): the old arm transforms put
// every hand 4.6-16.3 cm INSIDE the robe. The merged mesh cannot tag
// hand vertices, so this recomputes buildBody's arm joints analytically
// from the spec (same constants) and asserts hand-centre and wrist
// radial clearance over the robe radius at that height. A transform
// regression (wrong pivot, inward swing, wrong factor) fails here even
// though the merged-geometry pins above stay green.
console.log('\nArms: hands and wrists clear the robe skirt.');
{
  const ROBE: Array<[number, number]> = [
    [0.0, -0.03],
    [0.14, -0.02],
    [0.24, 0.005],
    [0.305, 0.06],
    [0.335, 0.16],
    [0.33, 0.27],
    [0.288, 0.42],
    [0.252, 0.6],
    [0.224, 0.78],
    [0.208, 0.94],
    [0.21, 1.06],
    [0.222, 1.17],
    [0.252, 1.27],
    [0.285, 1.35],
    [0.282, 1.39],
    [0.25, 1.43],
    [0.195, 1.46],
    [0.15, 1.475],
  ];
  const sstep = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const bandNear = (y: number, c: number, w: number): number =>
    sstep(c - w, c, y) * (1 - sstep(c, c + w, y));
  const offenders: string[] = [];
  for (const m of measured) {
    const spec = m.spec;
    if (spec.armLength <= 0) continue;
    const ys = spec.height / (1.4 + (1.99 - 1.4) * spec.hoodRise);
    const radius = 0.072 * spec.bulk;
    const spreadX = spec.armSpread * spec.bulk * spec.shoulder;
    const upperLen = spec.armLength * 0.55 * ys;
    const foreLen = spec.armLength * 0.45 * ys;
    const robeAt = (yc: number): number => {
      let r = ROBE[ROBE.length - 1][0];
      for (let i = 1; i < ROBE.length; i++) {
        if (yc <= ROBE[i][1]) {
          const [r0, y0] = ROBE[i - 1];
          const [r1, y1] = ROBE[i];
          r = r0 + ((r1 - r0) * (yc - y0)) / Math.max(1e-6, y1 - y0);
          break;
        }
      }
      r *= spec.bulk;
      r *= 1 + (spec.shoulder - 1) * bandNear(yc, 1.34, 0.16);
      r *= 1 + 0.08 * bandNear(yc, 1.34, 0.18);
      r *= 1 + (spec.hemFlare - 1) * (1 - sstep(0.05, 0.75, yc));
      return r;
    };
    const yTop = 1.32 * ys;
    const xTop = Math.max(robeAt(1.32) - 0.15 * radius, spreadX);
    const elbow = {
      x: xTop + Math.sin(0.26) * upperLen,
      y: yTop - Math.cos(0.26) * upperLen,
      z: -Math.sin(0.12) * upperLen,
    };
    const wrist = {
      x: elbow.x + Math.sin(0.34) * foreLen,
      y: elbow.y - Math.cos(0.34) * foreLen,
      z: elbow.z - Math.sin(0.12) * foreLen,
    };
    // Surface clearance, not centre clearance (review finding): subtract
    // the cuff's own radius (0.68*1.22*R) at the wrist and the hand's
    // horizontal semi-axis (0.9*HAND_RADIUS*bulk) at the hand, so the
    // 3 cm bar is measured from the actual surface.
    const foreR = radius * 0.68;
    const cuffR = foreR * 1.22;
    const handSemi = 0.9 * 0.07 * spec.bulk;
    const wristClear =
      Math.hypot(wrist.x, wrist.z) -
      cuffR -
      robeAt(wrist.y / ys) *
        (1 + (spec.waist - 1) * bandNear(wrist.y / ys, 0.94, 0.34));
    if (wristClear < 0.03)
      offenders.push(`${m.id} wrist-surface ${wristClear.toFixed(3)}`);
    if (spec.hand) {
      const hand = {
        x: wrist.x + Math.sin(0.34) * 0.05 * ys,
        y: wrist.y - Math.cos(0.34) * 0.05 * ys - 0.015 * ys,
        z: wrist.z - Math.sin(0.12) * 0.05 * ys - 0.01,
      };
      const handClear =
        Math.hypot(hand.x, hand.z) -
        handSemi -
        robeAt(hand.y / ys) *
          (1 + (spec.waist - 1) * bandNear(hand.y / ys, 0.94, 0.34));
      if (handClear < 0.03)
        offenders.push(`${m.id} hand-surface ${handClear.toFixed(3)}`);
    }
  }
  check(
    'every wrist and hand surface sits at least 3 cm proud of the robe',
    offenders.length === 0,
    offenders.join('; ') || 'all armed ghosts clear (surface-measured)',
  );
}

/* ------------------------------------------- rim is silhouette-only */

{
  const src = readFileSync(
    repoPath('src', 'game', 'player', 'ghost-avatar.ts'),
    'utf8',
  );
  check(
    'the rim is silhouette-only (pow 6) with a vLocalY interior term',
    src.includes('pow(1.0 - facing, 6.0)') &&
      src.includes('rim * 0.55') &&
      src.includes('smoothstep(0.15, 1.05, vLocalY)') &&
      src.includes('mix(0.72, 1.0, smoothstep(0.2, 0.9, noise))'),
    'pow6 + 0.55 gain + vertical form + stronger interior erosion',
  );
}

/* ---------------------------------------------------- ghost shot staging */

console.log('\nGhost shot staging: the hold spot clears every ceiling lamp.');
{
  // The lamp shade hangs at the held ghost's crown height, so the capture's
  // hold-spot search has to reject spots under a ceiling_lamp prop. Read the
  // real placement block from the capture and prove the rejection is there
  // and sits inside the radius/angle search, before the line-of-sight test.
  const capture = readFileSync(repoPath('tools', 'capture-shots.mjs'), 'utf8');
  const start = capture.indexOf("const ghost = await ask('ghost placement'");
  const end = capture.indexOf("console.log('ghost'", start);
  const block = start >= 0 && end > start ? capture.slice(start, end) : '';
  const clearance = Number(/const LAMP_CLEARANCE = ([\d.]+);/.exec(block)?.[1] ?? NaN);
  const usesFixtures =
    /filter\(\(p\) => p\.kind === 'ceiling_lamp'\)/.test(block) &&
    /lamps\.every\(\(l\) => Math\.hypot\(l\.pos\.x - x, l\.pos\.z - z\) >= LAMP_CLEARANCE\)/.test(
      block,
    );
  const rejectsInSearch =
    /for \(const r of \[2\.6, 3\.0, 3\.4, 2\.2, 1\.8\]\)[\s\S]*?if \(!clearOfLamps\(x, z\)\) continue;[\s\S]*?const reach = physics\.firstHitDistance/.test(
      block,
    );
  check(
    'the hold-spot search rejects spots within 1.5 m of a ceiling_lamp prop',
    clearance >= 1.4 && clearance <= 1.6 && usesFixtures && rejectsInSearch,
    `clearance ${clearance} m, fixture filter ${usesFixtures}, ` +
      `rejection inside search ${rejectsInSearch}`,
  );
}

/* --------------------------------------------------------------- the gait */

console.log('\nGait: every ghost moves its own way.');

/** What a simulated walk did to the body child. */
interface GaitRun {
  minY: number;
  maxY: number;
  maxAbsY: number;
  maxRoll: number;
  maxPitch: number;
  finite: boolean;
  endX: number;
  endY: number;
  endZ: number;
}

/**
 * Drives the avatar along `speed` metres a second for `seconds`, in `mode`,
 * and reports the visual body-child offsets over the last two seconds (after
 * the pace and hunt blend have settled). The group position is the
 * authoritative follow() position and must match across every ghost.
 */
function runGait(
  avatar: GhostAvatar,
  mode: string,
  speed: number,
  seconds: number,
  fromX: number,
): GaitRun {
  const dt = 1 / 60;
  const frames = Math.round(seconds * 60);
  const warm = Math.round((seconds - 2) * 60);
  const body = avatar.group.children[0];
  let minY = Infinity;
  let maxY = -Infinity;
  let maxAbsY = 0;
  let maxRoll = 0;
  let maxPitch = 0;
  let finite = true;
  for (let i = 0; i < frames; i++) {
    const t = (i + 1) * dt;
    const x = speed === 0 ? fromX : fromX + t * speed;
    avatar.update({ x, y: 0, z: 0 }, mode, true, dt);
    if (i < warm) continue;
    const y = body.position.y;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    maxAbsY = Math.max(maxAbsY, Math.abs(y));
    maxRoll = Math.max(maxRoll, Math.abs(body.rotation.z));
    maxPitch = Math.max(maxPitch, Math.abs(body.rotation.x));
    if (
      !Number.isFinite(y) ||
      !Number.isFinite(body.rotation.x) ||
      !Number.isFinite(body.rotation.z)
    ) {
      finite = false;
    }
  }
  return {
    minY,
    maxY,
    maxAbsY,
    maxRoll,
    maxPitch,
    finite,
    endX: avatar.group.position.x,
    endY: avatar.group.position.y,
    endZ: avatar.group.position.z,
  };
}

interface GaitSample {
  id: string;
  gait: GhostAvatar['gait'];
  idle: GaitRun;
  roam: GaitRun;
  hunt: GaitRun;
}

const gaitSamples: GaitSample[] = [];
for (const ghost of GHOST_ROSTER) {
  const avatar = new GhostAvatar(ghost.id);
  const idle = runGait(avatar, 'roam', 0, 3, 0);
  const roam = runGait(avatar, 'roam', 1.35, 4, 0);
  const hunt = runGait(avatar, 'hunt', 3.15, 4, 5.4);
  gaitSamples.push({ id: ghost.id, gait: avatar.gait, idle, roam, hunt });
  avatar.dispose();
}

const gaitRows = gaitSamples.map((s) => JSON.stringify(s.gait));
check(
  'every ghost has its own gait row',
  new Set(gaitRows).size === GHOST_ROSTER.length &&
    gaitSamples.every((s) =>
      Object.values(s.gait).every((v) => typeof v === 'number' && Number.isFinite(v)),
    ),
  `${new Set(gaitRows).size} distinct gait rows of ${gaitRows.length}`,
);

check(
  'gait offsets are finite and hem-safe on every ghost',
  gaitSamples.every(
    (s) =>
      s.idle.finite &&
      s.roam.finite &&
      s.hunt.finite &&
      [s.idle, s.roam, s.hunt].every(
        (r) =>
          r.minY >= -0.0295 &&
          r.maxY <= 0.03 &&
          r.maxRoll <= 0.0451 &&
          r.maxPitch <= 0.2801,
      ),
  ),
  `max lift ${Math.max(
    ...gaitSamples.map((s) => Math.max(s.idle.maxY, s.roam.maxY, s.hunt.maxY)),
  ).toFixed(4)} m (hem modelled at -0.03 m)`,
);

const surgeGhosts = gaitSamples.filter((s) => s.gait.surge > 1.1);
let weakestSurge = Infinity;
let weakestSurgeId = '';
for (const s of surgeGhosts) {
  const ratio = s.hunt.maxAbsY / Math.max(1e-6, s.roam.maxAbsY);
  if (ratio < weakestSurge) {
    weakestSurge = ratio;
    weakestSurgeId = s.id;
  }
}
check(
  'hunt surges the gait for every surge ghost',
  surgeGhosts.length >= 25 &&
    surgeGhosts.every(
      (s) => s.hunt.maxAbsY > s.roam.maxAbsY && s.hunt.maxAbsY >= s.roam.maxAbsY * 1.05,
    ),
  `${surgeGhosts.length} surge ghosts, weakest ${weakestSurgeId} at ` +
    `${weakestSurge.toFixed(2)}x hunt/roam lift`,
);

check(
  'bob is coupled to drawn speed, and standing still is quieter than walking',
  gaitSamples.every((s) => s.idle.maxAbsY < s.roam.maxAbsY && s.roam.maxAbsY > 0.001),
  `Spirit idle ${gaitSamples
    .filter((s) => s.id === 'spirit')
    .map((s) => s.idle.maxAbsY.toFixed(4))
    .join('')} m vs roam ${gaitSamples
    .filter((s) => s.id === 'spirit')
    .map((s) => s.roam.maxAbsY.toFixed(4))
    .join('')} m`,
);

const twins = gaitSamples.find((s) => s.id === 'the_twins');
const deogen = gaitSamples.find((s) => s.id === 'deogen');
const revenant = gaitSamples.find((s) => s.id === 'revenant');
const wraith = gaitSamples.find((s) => s.id === 'wraith');
check(
  'The Twins limp in an uneven bob no other ghost has',
  twins !== undefined &&
    twins.gait.uneven > 0.5 &&
    gaitSamples.filter((s) => s.gait.uneven > 0).length === 1,
  `uneven ${twins?.gait.uneven.toFixed(2) ?? 'missing'}`,
);
check(
  'the Deogen stops dead and lurches: zero idle bob, heavy walking bob',
  deogen !== undefined &&
    deogen.gait.idle === 0 &&
    deogen.idle.maxAbsY <= 0.0001 &&
    deogen.roam.maxAbsY > 0.015 &&
    gaitSamples.filter((s) => s.gait.idle === 0).length === 1,
  deogen
    ? `idle ${deogen.idle.maxAbsY.toFixed(4)} m, roam ${deogen.roam.maxAbsY.toFixed(4)} m`
    : 'missing',
);
check(
  'the Revenant has the strongest hunt surge',
  revenant !== undefined &&
    revenant.gait.surge > 1.6 &&
    gaitSamples.every(
      (s) => s.id === 'revenant' || s.gait.surge <= revenant.gait.surge,
    ),
  `surge ${revenant?.gait.surge.toFixed(2) ?? 'missing'}`,
);
check(
  'the Wraith is the near-static drift, smallest bob of the roster',
  wraith !== undefined &&
    gaitSamples.every((s) => s.id === 'wraith' || s.gait.bobAmp > wraith.gait.bobAmp) &&
    wraith.roam.maxAbsY < 0.006 &&
    wraith.gait.sway <= 0.005,
  wraith
    ? `bobAmp ${wraith.gait.bobAmp.toFixed(4)} m, roam lift ${wraith.roam.maxAbsY.toFixed(4)} m`
    : 'missing',
);

const spiritGait = gaitSamples.find((s) => s.id === 'spirit');
check(
  'the Spirit baseline stays in the old drift envelope while roaming',
  spiritGait !== undefined &&
    spiritGait.roam.maxAbsY <= 0.025 + 1e-6 &&
    spiritGait.roam.maxRoll <= 0.018 + 1e-6,
  spiritGait
    ? `lift ${spiritGait.roam.maxAbsY.toFixed(4)} m (was 0.025), ` +
        `roll ${spiritGait.roam.maxRoll.toFixed(4)} rad (was 0.018)`
    : 'missing',
);

const first = gaitSamples[0];
check(
  'gait is visual only: every ghost follows the same authoritative path',
  first !== undefined &&
    gaitSamples.every(
      (s) =>
        Math.abs(s.roam.endX - first.roam.endX) < 1e-9 &&
        Math.abs(s.hunt.endX - first.hunt.endX) < 1e-9 &&
        Math.abs(s.hunt.endY - first.hunt.endY) < 1e-9 &&
        Math.abs(s.hunt.endZ - first.hunt.endZ) < 1e-9,
    ),
  `end of walk x=${first?.hunt.endX.toFixed(3) ?? '?'} m for all ${gaitSamples.length} ghosts`,
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery ghost avatar check passed.');
