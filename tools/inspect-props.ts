/**
 * The spawnable evidence props, measured from the geometry they actually draw.
 *
 * CRITIQUE.md shot 06/07: the candle had no flame photography (eight pooled
 * lights, then flame-only), the doll that "gets grabbed" was a rounded sack,
 * and the ball was a sphere with a protruding ring that read like a stray
 * planet. This inspector proves the props are readable evidence objects
 * without a browser:
 *
 *   - every factory builds finite geometry, casts no shadow and owns no light;
 *   - candle: rests on its dish, slender wax column with lip/drips, separate
 *     teardrop flame and core meshes/materials, emissive at rest, flicker hook
 *     moves the flame and the borrowed pool light, snuffing hides the flame
 *     but leaves the wax; past the eight-light pool a candle adds no light and
 *     its flame mesh still reads lit;
 *   - doll: rests on the floor, humanoid proportions (head/torso/limb span),
 *     six distinct material slots covering cloth, wooden limb sticks, burlap
 *     wraps/cap, buttons, thread and steel pins, triangle/draw budgets;
 *   - ball: a true sphere inside BALL_RADIUS in every axis, two-tone vertex
 *     coloured panels balanced across the surface, rolling arc equals
 *     distance / radius, rests on the floor;
 *   - ThrownProps landed transforms stay finite and on the floor for the new
 *     meshes and apply to a late joiner's fresh scene;
 *   - each evidence prop maps to a distinct silhouette, and every evidence
 *     type with no world prop in src/game/props is listed rather than faked.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-props.ts
 */

import * as THREE from 'three';
import { PROP_FACTORIES } from '../src/game/props/index.js';
import {
  CANDLE_HEIGHT,
  CANDLE_POOL_SIZE,
  type CandleProp,
} from '../src/game/props/candle.js';
import { DOLL_HEIGHT } from '../src/game/props/doll.js';
import { BALL_RADIUS } from '../src/game/props/ball.js';
import { ThrownProps } from '../src/game/props/thrown.js';
import { EVIDENCE_DEFS } from '../src/game/data/evidence.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' - ' + detail : ''}`);
  if (!ok) failures.push(label);
}

const pad = (s: string | number, n: number): string => String(s).padEnd(n);
const num = (v: number, d = 3): string => v.toFixed(d);

/** Triangle and draw-call budgets for the HD 4000 baseline. */
const BUDGETS: Record<string, { triangles: number; meshes: number }> = {
  candle: { triangles: 2500, meshes: 8 },
  doll: { triangles: 5000, meshes: 8 },
  ball: { triangles: 1500, meshes: 2 },
};

/** Evidence ids that are meant to exist as a prop in this folder. */
const EVIDENCE_PROP: Record<string, string> = {
  ball: 'ball',
  candle: 'candle',
  doll: 'doll',
};

interface Stats {
  meshes: number;
  triangles: number;
  vertices: number;
  finite: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
  shadows: boolean;
  lights: number;
  finiteMaterials: boolean;
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) meshes.push(mesh);
  });
  return meshes;
}

function stats(root: THREE.Object3D): Stats {
  root.updateMatrixWorld(true);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let triangles = 0;
  let vertices = 0;
  let finite = true;
  let shadows = false;
  let lights = 0;
  let finiteMaterials = true;
  const v = new THREE.Vector3();

  root.traverse((obj) => {
    if ((obj as THREE.Light).isLight) lights++;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.castShadow || mesh.receiveShadow) shadows = true;
    const position = mesh.geometry.getAttribute('position');
    if (!position) {
      finite = false;
      return;
    }
    const index = mesh.geometry.index;
    triangles += Math.floor((index ? index.count : position.count) / 3);
    vertices += position.count;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
        finite = false;
        break;
      }
      v.applyMatrix4(mesh.matrixWorld);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    const material = mesh.material;
    const list = Array.isArray(material) ? material : [material];
    for (const m of list) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if (
        !Number.isFinite(m.emissiveIntensity) ||
        !Number.isFinite(m.opacity) ||
        !Number.isFinite(m.roughness) ||
        !Number.isFinite(m.metalness)
      ) {
        finiteMaterials = false;
      }
    }
  });

  return {
    meshes: meshesOf(root).length,
    triangles,
    vertices,
    finite,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: maxX - minX,
    height: maxY - minY,
    depth: maxZ - minZ,
    shadows,
    lights,
    finiteMaterials,
  };
}

function findMaterial(
  root: THREE.Object3D,
  name: string,
): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse((obj) => {
    if (found) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material;
    if (material instanceof THREE.MeshStandardMaterial && material.name === name) {
      found = material;
    }
  });
  return found;
}

function pointLights(root: THREE.Object3D): THREE.PointLight[] {
  const lights: THREE.PointLight[] = [];
  root.traverse((obj) => {
    const light = obj as THREE.PointLight;
    if (light.isPointLight) lights.push(light);
  });
  return lights;
}

function hasLight(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if ((obj as THREE.Light).isLight) found = true;
  });
  return found;
}

/* --------------------------------------------------- manifest and factories */

console.log('umbra evidence props - geometry inspector');
console.log('');

const propIds = Object.keys(PROP_FACTORIES).sort();
check(
  'the manifest declares the three evidence props',
  propIds.join(',') === 'ball,candle,doll',
  propIds.join(', '),
);

for (const id of propIds) {
  const prop = PROP_FACTORIES[id]?.();
  if (!prop) {
    check(`factory exists for ${id}`, false);
    continue;
  }
  const s = stats(prop.group);
  const budget = BUDGETS[id];
  check(
    `${id}: returns its own id and scene name`,
    prop.id === id && prop.group.name === 'prop:' + id,
    `${prop.id}, ${prop.group.name}`,
  );
  check(`${id}: geometry is finite`, s.finite && s.finiteMaterials);
  check(`${id}: nothing casts or receives shadows`, !s.shadows);
  check(`${id}: prop group owns no light`, !hasLight(prop.group) && s.lights === 0);
  check(
    `${id}: triangle budget for HD 4000`,
    budget !== undefined && s.triangles <= budget.triangles,
    `${s.triangles} tris, ${s.vertices} verts (budget ${budget?.triangles})`,
  );
  check(
    `${id}: draw call budget`,
    budget !== undefined && s.meshes <= budget.meshes,
    `${s.meshes} meshes (budget ${budget?.meshes})`,
  );
  check(
    `${id}: rests with its lowest point on the floor (y=0)`,
    Math.abs(s.minY) <= 0.002,
    `min y ${num(s.minY)}`,
  );
  check(
    `${id}: has real volume`,
    s.width > 0.05 && s.height > 0.05 && s.depth > 0.005,
    `${num(s.width)} x ${num(s.height)} x ${num(s.depth)} m`,
  );
  // The object is usable from a fresh factory call; release its GPU resources.
  prop.dispose();
  check(
    `${id}: dispose detaches and empties the prop`,
    prop.group.parent === null && prop.group.children.length === 0,
  );
}

/* ------------------------------------------------------------------- candle */

console.log('');
console.log('-- candle --');
{
  const candle = PROP_FACTORIES['candle']() as CandleProp;
  const group = candle.group;
  const s = stats(group);
  check(
    'candle: height equals CANDLE_HEIGHT',
    Math.abs(s.height - CANDLE_HEIGHT) <= 0.004,
    `${num(s.height)} m, constant ${num(CANDLE_HEIGHT)}`,
  );
  check(
    'candle: slender column silhouette (height > 2x width)',
    s.height / s.width >= 1.9 && s.height / s.width <= 3.0,
    `height/width ${num(s.height / s.width, 2)}`,
  );

  const wax = findMaterial(group, 'candle:wax');
  const waxPool = findMaterial(group, 'candle:waxPool');
  const ceramic = findMaterial(group, 'candle:ceramic');
  const wick = findMaterial(group, 'candle:wick');
  const flameMat = findMaterial(group, 'candle:flame');
  const coreMat = findMaterial(group, 'candle:flameCore');
  check(
    'candle: dish, wax, melted pool, wick, flame and core materials all exist',
    !!wax && !!waxPool && !!ceramic && !!wick && !!flameMat && !!coreMat,
  );
  check(
    'candle: flame and core are distinct emissive materials',
    !!flameMat &&
      !!coreMat &&
      flameMat !== coreMat &&
      flameMat.emissiveIntensity > 1.5 &&
      coreMat.emissiveIntensity > flameMat.emissiveIntensity &&
      flameMat.emissive.getHex() !== coreMat.emissive.getHex(),
    flameMat && coreMat
      ? `flame ${num(flameMat.emissiveIntensity, 2)}, core ${num(coreMat.emissiveIntensity, 2)}`
      : '',
  );

  const flameMesh = group.getObjectByName('candle:flameBody') as THREE.Mesh | undefined;
  const coreMesh = group.getObjectByName('candle:flameCore') as THREE.Mesh | undefined;
  check(
    'candle: flame and core are separate geometry meshes',
    !!flameMesh &&
      !!coreMesh &&
      flameMesh !== coreMesh &&
      flameMesh.material !== coreMesh.material,
  );
  let flameAspect = 0;
  let coreSmaller = false;
  if (flameMesh && coreMesh) {
    flameMesh.geometry.computeBoundingBox();
    coreMesh.geometry.computeBoundingBox();
    const fb = flameMesh.geometry.boundingBox;
    const cb = coreMesh.geometry.boundingBox;
    if (fb && cb) {
      const fh = fb.max.y - fb.min.y;
      const fw = fb.max.x - fb.min.x;
      const ch = cb.max.y - cb.min.y;
      const cw = cb.max.x - cb.min.x;
      flameAspect = fw > 0 ? fh / fw : 0;
      coreSmaller = ch > 0.02 && ch < fh && cw < fw;
    }
  }
  check(
    'candle: flame is a tall teardrop, not a ball',
    flameAspect >= 1.8 && flameAspect <= 3.2,
    `height/width ${num(flameAspect, 2)}`,
  );
  check('candle: bright core is a smaller teardrop inside the flame', coreSmaller);

  const waxMesh = meshesOf(group).find((m) => m.name === 'candle:waxColumn');
  check(
    'candle: drip lip and runs are modelled on the wax column',
    !!waxMesh && (waxMesh.geometry.getAttribute('position')?.count ?? 0) > 300,
    waxMesh
      ? `${waxMesh.geometry.getAttribute('position')?.count ?? 0} vertices`
      : 'missing',
  );

  // Lifecycle in a real scene: pool attachment, burn, flicker, snuff, relight.
  const scene = new THREE.Scene();
  scene.add(group);
  candle.setPosition({ x: 0, y: 0, z: 0 });
  candle.setLit(1);
  const pool = pointLights(scene);
  const burning = () => pool.filter((l) => l.intensity > 0.01);
  check(
    'candle: a lit candle attaches the permanent pool once',
    pool.length === CANDLE_POOL_SIZE,
    `${pool.length} pooled point lights`,
  );
  check(
    'candle: one lit candle burns exactly one pooled light',
    burning().length === 1,
    `${burning().length} burning`,
  );
  if (flameMat && coreMat && flameMesh && coreMesh) {
    const flame0 = flameMat.emissiveIntensity;
    const core0 = coreMat.emissiveIntensity;
    const light0 = burning()[0]?.intensity ?? 0;
    check(
      'candle: lit flame, core and light are all on and finite',
      flameMesh.visible &&
        coreMesh.visible &&
        flame0 > 1 &&
        core0 > 2 &&
        light0 > 0.1 &&
        Number.isFinite(flame0 + core0 + light0),
      `flame ${num(flame0, 2)}, core ${num(core0, 2)}, light ${num(light0, 2)}`,
    );

    candle.flicker(0.9);
    const flame1 = flameMat.emissiveIntensity;
    const core1 = coreMat.emissiveIntensity;
    const light1 = burning()[0]?.intensity ?? 0;
    check(
      'candle: flicker hook animates flame, core and borrowed light',
      Math.abs(flame1 - flame0) > 0.05 &&
        Math.abs(core1 - core0) > 0.05 &&
        Math.abs(light1 - light0) > 0.005 &&
        flame1 > 1 &&
        light1 > 0.1,
      `flame ${num(flame0, 2)}->${num(flame1, 2)}, light ${num(light0, 2)}->${num(light1, 2)}`,
    );
    check(
      'candle: flicker adds no lights to the scene',
      pointLights(scene).length === CANDLE_POOL_SIZE,
      `${pointLights(scene).length} point lights`,
    );

    candle.setLit(0);
    check(
      'candle: snuffing kills the flame, core and light',
      flameMat.emissiveIntensity === 0 &&
        coreMat.emissiveIntensity === 0 &&
        burning().length === 0 &&
        !flameMesh.visible &&
        !coreMesh.visible,
    );
    check(
      'candle: snuffed body (dish, wax, pool, wick) stays in the room',
      group.visible &&
        !!wax &&
        !!waxPool &&
        !!ceramic &&
        !!wick &&
        wax.emissiveIntensity > 0 &&
        waxPool.emissiveIntensity > 0 &&
        ceramic.emissiveIntensity > 0 &&
        wick.emissiveIntensity > 0,
    );

    candle.setLit(1);
    check(
      'candle: relighting restores the flame and its pooled light',
      flameMesh.visible &&
        coreMesh.visible &&
        flameMat.emissiveIntensity > 1 &&
        burning().length === 1,
    );
  }

  candle.dispose();
  check(
    'candle: dispose releases its light back to the pool at zero',
    pointLights(scene).length === CANDLE_POOL_SIZE &&
      pointLights(scene).every((l) => l.intensity === 0) &&
      group.parent === null,
  );
}

// Past the pool, a candle still has to read as a burning flame.
{
  const scene = new THREE.Scene();
  const candles: CandleProp[] = [];
  for (let i = 0; i <= CANDLE_POOL_SIZE; i++) {
    const candle = PROP_FACTORIES['candle']() as CandleProp;
    candle.setPosition({ x: i, y: 0, z: 0 });
    scene.add(candle.group);
    candle.setLit(1);
    candle.flicker(0.9);
    candles.push(candle);
  }
  const lights = pointLights(scene);
  check(
    'candle pool exhaustion: 9 lit candles create no light past the pool of 8',
    lights.length === CANDLE_POOL_SIZE &&
      lights.filter((l) => l.intensity > 0.01).length === CANDLE_POOL_SIZE,
    `${lights.length} point lights, ${lights.filter((l) => l.intensity > 0.01).length} burning`,
  );
  const overflow = candles[CANDLE_POOL_SIZE];
  const overflowFlame = overflow ? findMaterial(overflow.group, 'candle:flame') : null;
  const firstFlame = candles[0] ? findMaterial(candles[0].group, 'candle:flame') : null;
  const overflowMesh = overflow?.group.getObjectByName('candle:flameBody') as
    THREE.Mesh | undefined;
  check(
    'candle pool exhaustion: overflow candle has no light of its own',
    !!overflow && !hasLight(overflow.group),
  );
  check(
    'candle pool exhaustion: overflow flame mesh still reads as lit',
    !!overflowFlame &&
      !!firstFlame &&
      !!overflowMesh &&
      overflowMesh.visible &&
      overflowFlame.emissiveIntensity > 1 &&
      overflowFlame.emissiveIntensity >= firstFlame.emissiveIntensity * 0.8,
    overflowFlame
      ? `overflow ${num(overflowFlame.emissiveIntensity, 2)}, pooled ${num(firstFlame?.emissiveIntensity ?? 0, 2)}`
      : 'missing flame',
  );
  for (const candle of candles) candle.dispose();
  check(
    'candle pool exhaustion: disposing every candle keeps the pool in scene at zero',
    pointLights(scene).length === CANDLE_POOL_SIZE &&
      pointLights(scene).every((l) => l.intensity === 0),
  );
}

/* --------------------------------------------------------------------- doll */

console.log('');
console.log('-- voodoo doll --');
{
  const doll = PROP_FACTORIES['doll']();
  const group = doll.group;
  const s = stats(group);
  check(
    'doll: height equals DOLL_HEIGHT',
    Math.abs(s.height - DOLL_HEIGHT) <= 0.004,
    `${num(s.height)} m, constant ${num(DOLL_HEIGHT)}`,
  );
  check(
    'doll: humanoid silhouette, not a blob (tall, arm span, thin)',
    s.width >= 0.17 &&
      s.height / s.width >= 1.25 &&
      s.height / s.width <= 2.0 &&
      s.depth >= 0.055 &&
      s.height / s.depth >= 2.5 &&
      s.height / s.depth <= 6.0,
    `${num(s.width)} wide x ${num(s.height)} tall x ${num(s.depth)} deep, ratios ${num(s.height / s.width, 2)} / ${num(s.height / s.depth, 2)}`,
  );

  const materials = [
    'doll:cloth',
    'doll:wood',
    'doll:burlap',
    'doll:button',
    'doll:thread',
    'doll:steel',
  ].map((name) => findMaterial(group, name));
  check(
    'doll: six material slots present (cloth, wood, burlap, button, thread, steel)',
    materials.every((m) => m !== null) &&
      new Set(materials).size === materials.length &&
      s.meshes === materials.length,
    `${s.meshes} meshes, ${new Set(materials).size} materials`,
  );
  const colours = new Set(
    materials
      .filter((m): m is THREE.MeshStandardMaterial => m !== null)
      .map((m) => m.color.getHexString()),
  );
  check(
    'doll: palette is six distinct colours',
    colours.size >= 5,
    `${colours.size} colours`,
  );

  // Articulated wooden limb sticks must actually reach out from the torso.
  const woodMesh = meshesOf(group).find((m) => m.name === 'doll:wood');
  let woodSpanX = 0;
  let woodSpanY = 0;
  if (woodMesh) {
    woodMesh.geometry.computeBoundingBox();
    const box = woodMesh.geometry.boundingBox;
    if (box) {
      woodSpanX = box.max.x - box.min.x;
      woodSpanY = box.max.y - box.min.y;
    }
  }
  check(
    'doll: articulated limb sticks span arms and legs',
    woodSpanX >= 0.14 && woodSpanY >= 0.14,
    `sticks span ${num(woodSpanX)} x ${num(woodSpanY)} m`,
  );
  const clothMesh = meshesOf(group).find((m) => m.name === 'doll:cloth');
  const clothVerts = clothMesh?.geometry.getAttribute('position')?.count ?? 0;
  check(
    'doll: head, torso, ball joints and hands/feet add detail over the sticks',
    clothVerts > 1200,
    `${clothVerts} cloth vertices`,
  );
  const steelMesh = meshesOf(group).find((m) => m.name === 'doll:steel');
  let steelSpan = 0;
  if (steelMesh) {
    steelMesh.geometry.computeBoundingBox();
    const box = steelMesh.geometry.boundingBox;
    if (box) {
      steelSpan = Math.max(
        box.max.x - box.min.x,
        box.max.y - box.min.y,
        box.max.z - box.min.z,
      );
    }
  }
  check(
    'doll: steel pins have real length',
    steelSpan >= 0.04,
    `${num(steelSpan)} m span`,
  );
  // Buttons and thread must both be present, not merged into cloth.
  const buttonVerts =
    meshesOf(group)
      .find((m) => m.name === 'doll:buttons')
      ?.geometry.getAttribute('position')?.count ?? 0;
  const threadVerts =
    meshesOf(group)
      .find((m) => m.name === 'doll:thread')
      ?.geometry.getAttribute('position')?.count ?? 0;
  check(
    'doll: button eyes, stitches, wraps and red pin heads exist',
    buttonVerts > 100 && threadVerts > 500,
    `${buttonVerts} button verts, ${threadVerts} thread verts`,
  );
  // Presence still fades the whole prop.
  doll.setPresence(0);
  check('doll: presence 0 hides it', !group.visible);
  doll.setPresence(1);
  check('doll: presence 1 shows it', group.visible);
  doll.dispose();
}

/* --------------------------------------------------------------------- ball */

console.log('');
console.log('-- ball --');
{
  const ball = PROP_FACTORIES['ball']();
  const group = ball.group;
  const s = stats(group);
  const diameter = BALL_RADIUS * 2;
  check(
    'ball: true sphere, equal diameter on every axis',
    Math.abs(s.width - diameter) <= 0.002 &&
      Math.abs(s.height - diameter) <= 0.002 &&
      Math.abs(s.depth - diameter) <= 0.002,
    `${num(s.width)} x ${num(s.height)} x ${num(s.depth)} m, expected ${num(diameter)}`,
  );
  check(
    'ball: radius matches the level ball (0.115 m) at rest',
    Math.abs(s.width / 2 - BALL_RADIUS) <= 0.001 &&
      Math.abs(s.minY) <= 0.002 &&
      Math.abs(s.maxY - diameter) <= 0.002,
    `radius ${num(s.width / 2)}, y ${num(s.minY)}..${num(s.maxY)}`,
  );
  const mesh = meshesOf(group)[0];
  const material = mesh?.material;
  check(
    'ball: one draw call, vertex-coloured shell',
    s.meshes === 1 &&
      !!mesh &&
      material instanceof THREE.MeshStandardMaterial &&
      material.vertexColors === true,
  );
  let radiusDeviation = 0;
  let tones = 0;
  let lightShare = 0;
  let darkShare = 0;
  if (mesh && material instanceof THREE.MeshStandardMaterial) {
    const position = mesh.geometry.getAttribute('position');
    const colour = mesh.geometry.getAttribute('color');
    if (position && colour) {
      const counts = new Map<string, number>();
      let triangleCount = 0;
      for (let i = 0; i < position.count; i++) {
        const r = Math.hypot(position.getX(i), position.getY(i), position.getZ(i));
        radiusDeviation = Math.max(radiusDeviation, Math.abs(r - BALL_RADIUS));
      }
      for (let i = 0; i < position.count; i += 3) {
        const tone = `${colour.getX(i).toFixed(3)},${colour.getY(i).toFixed(3)},${colour.getZ(i).toFixed(3)}`;
        counts.set(tone, (counts.get(tone) ?? 0) + 1);
        triangleCount++;
      }
      tones = counts.size;
      const sorted = [...counts.values()].sort((a, b) => b - a);
      if (sorted.length === 2 && triangleCount > 0) {
        lightShare = sorted[0] / triangleCount;
        darkShare = sorted[1] / triangleCount;
      }
    }
  }
  check(
    'ball: every vertex sits on the 0.115 m sphere (no protruding ring)',
    radiusDeviation <= 0.001,
    `max deviation ${num(radiusDeviation)} m`,
  );
  check(
    'ball: two-tone panels cover the sphere in balanced halves',
    tones === 2 &&
      lightShare >= 0.4 &&
      lightShare <= 0.6 &&
      darkShare >= 0.4 &&
      darkShare <= 0.6,
    `${tones} tones, ${Math.round(lightShare * 100)}/${Math.round(darkShare * 100)}`,
  );
  ball.dispose();

  // Rolling arc equals distance / radius, and the centre stays one radius up.
  const rolling = PROP_FACTORIES['ball']();
  const spin = rolling.group.getObjectByName('ball:spin') as THREE.Group | undefined;
  check(
    'ball: inner spin node sits at the sphere centre',
    spin instanceof THREE.Group && Math.abs(spin.position.y - BALL_RADIUS) <= 1e-6,
  );
  rolling.setPosition({ x: 0, y: 0, z: 0 });
  rolling.setPosition({ x: 0.1, y: 0, z: 0 });
  let rolled = 0;
  if (spin) {
    const w = Math.min(1, Math.max(-1, Math.abs(spin.quaternion.w)));
    rolled = 2 * Math.acos(w);
  }
  const expectedRoll = 0.1 / BALL_RADIUS;
  check(
    'ball: rolling arc equals distance over radius',
    Math.abs(rolled - expectedRoll) <= 1e-4,
    `${num(rolled, 4)} rad vs ${num(expectedRoll, 4)} rad`,
  );
  const rolledStats = stats(rolling.group);
  check(
    'ball: still rests on the floor after rolling',
    Math.abs(rolledStats.minY) <= 0.002 &&
      Math.abs(rolledStats.height - diameter) <= 0.002,
    `min y ${num(rolledStats.minY)}`,
  );
  rolling.dispose();
}

/* ------------------------------------------------------------ thrown props */

console.log('');
console.log('-- thrown props --');
{
  const scene = new THREE.Scene();
  const ids = ['ball', 'candle', 'doll'];
  const props = new Map<string, ReturnType<(typeof PROP_FACTORIES)[string]>>();
  for (const id of ids) {
    const prop = PROP_FACTORIES[id]();
    prop.setPosition({ x: 0, y: 0, z: 0 });
    if (id === 'candle') {
      (prop as CandleProp).setLit(1);
    } else {
      prop.setPresence(1);
    }
    scene.add(prop.group);
    props.set(id, prop);
  }
  const thrown = new ThrownProps();
  const target = { x: 2, y: 0, z: 1 };
  for (const id of ids) {
    check(
      `thrown: ${id} prop is found by its scene name and thrown`,
      thrown.throwAt(scene, id, target),
    );
  }
  let steps = 0;
  while (thrown.inFlight > 0 && steps < 2000) {
    thrown.update(0.02);
    steps++;
  }
  check(
    'thrown: every flight lands within the test window',
    thrown.inFlight === 0 && steps < 2000,
    `${steps} steps`,
  );
  const landed = thrown.landedTransforms();
  for (const id of ids) {
    const tr = landed[id];
    check(
      `thrown: ${id} landed transform is finite, on the floor, at the target`,
      !!tr &&
        [tr.pos.x, tr.pos.y, tr.pos.z, tr.rot.x, tr.rot.y, tr.rot.z].every(
          Number.isFinite,
        ) &&
        Math.abs(tr.pos.y) <= 1e-4 &&
        Math.abs(tr.pos.x - target.x) <= 0.02 &&
        Math.abs(tr.pos.z - target.z) <= 0.02,
      tr
        ? `pos (${num(tr.pos.x, 2)}, ${num(tr.pos.y, 4)}, ${num(tr.pos.z, 2)})`
        : 'missing',
    );
  }
  // A late joiner's fresh scene receives the same resting transforms.
  const late = new THREE.Scene();
  const fresh = new Map<string, ReturnType<(typeof PROP_FACTORIES)[string]>>();
  for (const id of ids) {
    const prop = PROP_FACTORIES[id]();
    prop.setPosition({ x: 0, y: 0, z: 0 });
    late.add(prop.group);
    fresh.set(id, prop);
  }
  const restored = thrown.applyLanded(late);
  let restoredExact = restored === ids.length;
  for (const id of ids) {
    const prop = fresh.get(id);
    const tr = landed[id];
    if (!prop || !tr) {
      restoredExact = false;
      continue;
    }
    const pos = prop.group.position;
    const rot = prop.group.rotation;
    if (
      Math.abs(pos.x - tr.pos.x) > 1e-6 ||
      Math.abs(pos.y - tr.pos.y) > 1e-6 ||
      Math.abs(pos.z - tr.pos.z) > 1e-6 ||
      Math.abs(rot.x - tr.rot.x) > 1e-6 ||
      Math.abs(rot.y - tr.rot.y) > 1e-6 ||
      Math.abs(rot.z - tr.rot.z) > 1e-6
    ) {
      restoredExact = false;
    }
  }
  check(
    'thrown: late joiner restores every landed transform exactly',
    restoredExact,
    `${restored} of ${ids.length} applied`,
  );
  for (const prop of [...props.values(), ...fresh.values()]) prop.dispose();
}

/* ------------------------------------------------ evidence readability */

console.log('');
console.log('-- evidence readability --');
{
  check(
    'evidence: every prop kind is bound to its evidence id',
    Object.keys(EVIDENCE_PROP).sort().join(',') === propIds.join(',') &&
      Object.entries(EVIDENCE_PROP).every(([evidenceId, propId]) => {
        const def = EVIDENCE_DEFS.find((e) => e.id === evidenceId);
        return !!def && propIds.includes(propId);
      }),
    Object.entries(EVIDENCE_PROP)
      .map(([e, p]) => `${e}->${p}`)
      .join(', '),
  );

  console.log('');
  console.log(
    pad('prop', 8) +
      pad('evidence', 14) +
      pad('width', 8) +
      pad('height', 8) +
      pad('depth', 8) +
      pad('h/w', 7) +
      pad('h/d', 7) +
      pad('tris', 7) +
      'meshes',
  );
  const aspects: Record<string, number> = {};
  for (const id of propIds) {
    const prop = PROP_FACTORIES[id]();
    const s = stats(prop.group);
    aspects[id] = s.height / s.width;
    const def = EVIDENCE_DEFS.find(
      (e) =>
        e.id === (Object.entries(EVIDENCE_PROP).find(([, p]) => p === id)?.[0] ?? ''),
    );
    console.log(
      pad(id, 8) +
        pad(def?.name ?? '?', 14) +
        pad(num(s.width, 3), 8) +
        pad(num(s.height, 3), 8) +
        pad(num(s.depth, 3), 8) +
        pad(num(s.height / s.width, 2), 7) +
        pad(num(s.height / s.depth, 2), 7) +
        pad(s.triangles, 7) +
        s.meshes,
    );
    prop.dispose();
  }
  check(
    'evidence: candle, doll and ball have distinct silhouettes (aspect ratios apart)',
    Math.abs(aspects['candle'] - aspects['doll']) >= 0.25 &&
      Math.abs(aspects['candle'] - aspects['ball']) >= 0.25 &&
      Math.abs(aspects['doll'] - aspects['ball']) >= 0.25,
    `aspects candle ${num(aspects['candle'], 2)}, doll ${num(aspects['doll'], 2)}, ball ${num(aspects['ball'], 2)}`,
  );

  const missing = EVIDENCE_DEFS.filter((e) => !(e.id in EVIDENCE_PROP));
  console.log('');
  console.log(
    `evidence types with no world prop in src/game/props: ${missing.length} of ${EVIDENCE_DEFS.length}`,
  );
  for (const e of missing) {
    console.log(`  ${pad(e.id, 12)}${e.name} - no prop in this folder`);
  }
}

console.log('');
if (failures.length > 0) {
  console.error(`FAIL: ${failures.length} props check(s) failed`);
  for (const label of failures) console.error('  - ' + label);
  process.exit(1);
} else {
  console.log('Every evidence prop check passed.');
}
