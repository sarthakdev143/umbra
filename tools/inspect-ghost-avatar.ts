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

import type * as THREE from 'three';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import {
  GhostAvatar,
  GHOST_SILHOUETTES,
  MANIFEST_ALPHA,
  ghostAvatarSpec,
} from '../src/game/player/ghost-avatar.js';
import type { EyeShape, GhostSilhouette } from '../src/game/player/ghost-avatar.js';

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
  eyeVertices: number;
  eyeShape: EyeShape;
  eyeMinX: number;
  eyeMaxX: number;
  eyeMinY: number;
  eyeMaxY: number;
  eyeMinZ: number;
  eyeMaxZ: number;
  bodyMaterial: THREE.MeshStandardMaterial;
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
      if (y >= 0.9 && y <= 1.1) waist = Math.max(waist, radius);
      if (y >= 1.3 && y <= 1.4) shoulders = Math.max(shoulders, radius);
    }
  }

  const eyes = meshes.find(
    (mesh) => (mesh.material as THREE.Material).type === 'MeshBasicMaterial',
  );
  eyes?.geometry.computeBoundingBox();
  const box = eyes?.geometry.boundingBox ?? null;

  // Inject the body shader's onBeforeCompile into a fake shader to prove what
  // it actually contributes, without needing a WebGL context.
  let callbackInjected = false;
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
    eyeVertices: eyes?.geometry.getAttribute('position')?.count ?? 0,
    eyeShape: avatar.spec.eyes.shape,
    eyeMinX: box?.min.x ?? 0,
    eyeMaxX: box?.max.x ?? 0,
    eyeMinY: box?.min.y ?? 0,
    eyeMaxY: box?.max.y ?? 0,
    eyeMinZ: box?.min.z ?? 0,
    eyeMaxZ: box?.max.z ?? 0,
    bodyMaterial,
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

console.log('\nManifestation: translucent and slightly wrong at every distance.');
spirit.update({ x: 0, y: 0, z: 0 }, 'hunt', true, 1, { x: 0, y: 0, z: 1 });
const nearOpacity = spiritMesh.bodyMaterial.opacity;
const effectiveAlpha = nearOpacity * MANIFEST_ALPHA;
check(
  'the material opacity contract is kept for callers and inspect-perf',
  nearOpacity > 0.75 && spiritMesh.bodyMaterial.depthWrite,
  `opacity ${nearOpacity.toFixed(2)}, depthWrite ${spiritMesh.bodyMaterial.depthWrite}`,
);
check(
  'the shader caps rendered alpha below opaque even when hunting up close',
  MANIFEST_ALPHA < 0.75 && effectiveAlpha < 0.75,
  `material opacity ${nearOpacity.toFixed(2)} x manifest ${MANIFEST_ALPHA} = ` +
    `${effectiveAlpha.toFixed(2)}`,
);
spirit.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1, { x: 0, y: 0, z: 40 });
check(
  'far away the ghost thins into a shape and does not write depth',
  spiritMesh.bodyMaterial.opacity < 0.75 && !spiritMesh.bodyMaterial.depthWrite,
  `opacity ${spiritMesh.bodyMaterial.opacity.toFixed(2)}, ` +
    `depthWrite ${spiritMesh.bodyMaterial.depthWrite}`,
);
spirit.dispose();

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery ghost avatar check passed.');
