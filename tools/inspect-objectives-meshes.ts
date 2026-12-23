/**
 * The objective items as objects in the world: every mesh finite and inside
 * budget, each one reading as its named thing, and an item placed in a crate
 * resting proud of the rim instead of buried behind its walls.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-objectives-meshes.ts
 */

import * as THREE from 'three';
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import {
  ITEM_FLOOR_CLEARANCE,
  animateObjectiveItem,
  createObjectiveItem,
} from '../src/game/objectives/item.js';
import {
  createObjectiveMesh,
  type ObjectiveItemKind,
} from '../src/game/objectives/meshes.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

const KINDS: ObjectiveItemKind[] = ['bone', 'urn', 'relic', 'escape'];
const MAX_TRIS = 2000;
const MAX_DRAWS = 3;

/** True when the object and every ancestor is visible. */
function shown(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

interface MeshStats {
  meshes: THREE.Mesh[];
  triangles: number;
  min: THREE.Vector3;
  max: THREE.Vector3;
  finite: boolean;
  textured: boolean;
  standard: boolean;
}

function inspect(group: THREE.Group): MeshStats {
  const stats: MeshStats = {
    meshes: [],
    triangles: 0,
    min: new THREE.Vector3(Infinity, Infinity, Infinity),
    max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
    finite: true,
    textured: false,
    standard: true,
  };
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh)) return;
    stats.meshes.push(mesh);
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    stats.triangles += geo.index ? geo.index.count / 3 : pos.count / 3;
    for (let i = 0; i < pos.count; i++) {
      if (
        !Number.isFinite(pos.getX(i)) ||
        !Number.isFinite(pos.getY(i)) ||
        !Number.isFinite(pos.getZ(i))
      ) {
        stats.finite = false;
      }
    }
    if (nor) {
      for (let i = 0; i < nor.count; i++) {
        if (
          !Number.isFinite(nor.getX(i)) ||
          !Number.isFinite(nor.getY(i)) ||
          !Number.isFinite(nor.getZ(i))
        ) {
          stats.finite = false;
        }
      }
    }
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      box.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
      stats.min.min(box.min);
      stats.max.max(box.max);
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (!standard.isMeshStandardMaterial) stats.standard = false;
      for (const key of [
        'map',
        'normalMap',
        'roughnessMap',
        'metalnessMap',
        'aoMap',
        'emissiveMap',
      ] as const) {
        if (standard[key]) stats.textured = true;
      }
    }
  });
  return stats;
}

console.log('\nTHE MESHES');
const statsByKind = new Map<ObjectiveItemKind, MeshStats>();
for (const kind of KINDS) {
  const group = createObjectiveMesh(kind);
  const stats = inspect(group);
  statsByKind.set(kind, stats);
  const size = stats.max.clone().sub(stats.min);
  check(
    'the ' + kind + ' is a named procedural group',
    group.name === 'objective:' + kind &&
      stats.meshes.length > 0 &&
      stats.meshes.length <= MAX_DRAWS &&
      stats.triangles > 0 &&
      stats.triangles <= MAX_TRIS,
    `${stats.meshes.length} draw(s), ${stats.triangles} tris, ${size.x.toFixed(3)}x${size.y.toFixed(3)}x${size.z.toFixed(3)} m`,
  );
  check(
    'the ' + kind + ' has finite geometry with no external textures',
    stats.finite && !stats.textured && stats.standard,
  );
  check(
    'the ' + kind + ' rests on the floor and has real extents',
    stats.min.y >= -0.002 &&
      stats.min.y <= 0.004 &&
      size.x > 0.1 &&
      size.z > 0.05 &&
      size.y > 0.01,
    `minY=${stats.min.y.toFixed(4)}`,
  );
}

console.log('\nTHE BONE');
{
  const group = createObjectiveMesh('bone');
  const stats = statsByKind.get('bone')!;
  const length = stats.max.x - stats.min.x;
  const width = stats.max.z - stats.min.z;
  const height = stats.max.y - stats.min.y;
  check(
    'the bone is femur-sized, about 45 cm long',
    length >= 0.42 && length <= 0.48,
    `length=${length.toFixed(3)} m`,
  );
  check(
    'the bone has femur proportions, not a rod or a dumbbell',
    length / width >= 3.2 &&
      length / width <= 5.2 &&
      length / height >= 4.5 &&
      length / height <= 8,
    `length:width=${(length / width).toFixed(2)}, length:height=${(length / height).toFixed(2)}`,
  );

  const vertices: THREE.Vector3[] = [];
  const shaft: THREE.Vector3[] = [];
  let luminanceMin = Infinity;
  let luminanceMax = -Infinity;
  const roughness = new Set<number>();
  let coloured = true;
  group.updateMatrixWorld(true);
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (!material.vertexColors) coloured = false;
    roughness.add(material.roughness);
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    const color = geo.getAttribute('color');
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(
        mesh.matrixWorld,
      );
      vertices.push(v);
      if (mesh.name === 'objective:bone:body') shaft.push(v);
      if (color) {
        const lum =
          0.2126 * color.getX(i) + 0.7152 * color.getY(i) + 0.0722 * color.getZ(i);
        luminanceMin = Math.min(luminanceMin, lum);
        luminanceMax = Math.max(luminanceMax, lum);
      }
    }
  });

  check(
    'the bone has aged ivory vertex colours and two roughnesses (shaft vs knuckles)',
    coloured &&
      luminanceMin < Infinity &&
      luminanceMax - luminanceMin > 0.08 &&
      roughness.size >= 2 &&
      Math.max(...roughness) - Math.min(...roughness) >= 0.2,
    `lum range ${luminanceMax.toFixed(2)}..${luminanceMin.toFixed(2)}, roughness ${[...roughness].join('/')}`,
  );

  // The shaft bows sideways (in Z), which is what a camera looking down sees.
  const mid = shaft.filter((v) => Math.abs(v.x) < 0.03);
  const ends = shaft.filter((v) => Math.abs(v.x) > 0.15);
  const meanZ = (list: THREE.Vector3[]) =>
    list.reduce((sum, v) => sum + v.z, 0) / Math.max(1, list.length);
  const midZ = meanZ(mid);
  const endZ = meanZ(ends);
  check(
    'the shaft bows sideways and returns to the axis at the ends',
    mid.length > 20 && ends.length > 20 && midZ > 0.012 && Math.abs(endZ) < 0.01,
    `mid z=${midZ.toFixed(3)}, ends z=${endZ.toFixed(3)}`,
  );

  // Knuckles at both ends: two lobes across Z at the distal end with a clear
  // notch between them, and an asymmetric head/trochanter pair proximally.
  const distal = vertices.filter((v) => v.x > 0.18);
  const notch = distal.filter((v) => Math.abs(v.z) < 0.004);
  const condyleA = distal.filter((v) => v.z > 0.018).length;
  const condyleB = distal.filter((v) => v.z < -0.018).length;
  check(
    'the distal end has two knobbed condyles with a notch between them',
    condyleA > 10 && condyleB > 10 && notch.length === 0 && condyleA + condyleB > 30,
    `lobes ${condyleA}/${condyleB}, notch verts ${notch.length}`,
  );

  const proximal = vertices.filter((v) => v.x < -0.188);
  const headSide = proximal.filter((v) => v.z > 0.018).length;
  const trochanterSide = proximal.filter((v) => v.z < -0.018).length;
  check(
    'the proximal end has a knuckled head and trochanter, not one ball',
    headSide > 10 && trochanterSide > 8,
    `head verts ${headSide}, trochanter verts ${trochanterSide}`,
  );
}

console.log('\nTHE OTHER KINDS');
{
  const urn = statsByKind.get('urn')!;
  const urnSize = urn.max.clone().sub(urn.min);
  check(
    'the urn is a tall vessel with a lid and handles',
    urnSize.y > 0.34 &&
      urnSize.y < 0.42 &&
      urnSize.x > 0.18 &&
      urnSize.x < 0.28 &&
      urnSize.z > 0.22 &&
      urnSize.z < 0.3,
    `${urnSize.x.toFixed(2)} x ${urnSize.z.toFixed(2)} m across, ${urnSize.y.toFixed(2)} m tall`,
  );
  // The breakage state: the shards replace the body when it shatters and must
  // lie on the floor, not dip through it.
  const broken = createObjectiveMesh('urn');
  const shards = broken.getObjectByName('objective:urn:shards')!;
  shards.visible = true;
  const body = broken.getObjectByName('objective:urn:body')!;
  body.visible = false;
  const shardStats = inspect(broken);
  check(
    'the urn shards are finite and rest on the floor when shown',
    shardStats.finite &&
      shardStats.triangles > 0 &&
      shardStats.triangles <= MAX_TRIS &&
      shardStats.min.y >= -0.002 &&
      shardStats.min.y <= 0.004 &&
      shardStats.max.x - shardStats.min.x > 0.25,
    `minY=${shardStats.min.y.toFixed(4)}, ${shardStats.triangles} tris, ${(shardStats.max.x - shardStats.min.x).toFixed(2)} m across`,
  );
  const burn = statsByKind.get('escape')!;
  const keySize = burn.max.clone().sub(burn.min);
  check(
    'the keys lie flat and span a readable ring',
    Math.max(keySize.x, keySize.z) > 0.14 &&
      Math.max(keySize.x, keySize.z) < 0.24 &&
      keySize.y < 0.03,
    `${keySize.x.toFixed(2)} x ${keySize.y.toFixed(2)} x ${keySize.z.toFixed(2)} m`,
  );
  const relic = statsByKind.get('relic')!;
  const relicSize = relic.max.clone().sub(relic.min);
  check(
    'the relic is a hooded idol on a plinth',
    relicSize.y > 0.3 && relicSize.y < 0.36 && relicSize.x > 0.12 && relicSize.x < 0.22,
    `${relicSize.x.toFixed(2)} m wide, ${relicSize.y.toFixed(2)} m tall`,
  );
}

console.log('\nTHE CONTAINER REST');
{
  let level = generateLevel(MAP_SPECS[0], 20251216);
  let crate = level.props.find((prop) => prop.kind === 'crate');
  for (let i = 1; !crate && i < MAP_SPECS.length; i++) {
    level = generateLevel(MAP_SPECS[i], 20251216);
    crate = level.props.find((prop) => prop.kind === 'crate');
  }
  check('a generated level holds a loose crate to place an item in', !!crate);
  if (crate) {
    level.group.updateMatrixWorld(true);
    const crateObject = level.group.getObjectByName('prop:' + crate.id);
    check('the crate prop has its own object in the level group', !!crateObject);
    if (crateObject) {
      const box = new THREE.Box3().setFromObject(crateObject);
      const spot = {
        x: crate.pos.x,
        y: crate.pos.y + ITEM_FLOOR_CLEARANCE,
        z: crate.pos.z,
      };
      const item = createObjectiveItem('bone', level, 4242, spot)!;
      check('the bone is created at the crate spot', item !== null);
      if (item) {
        check(
          'a bone placed in a crate sits proud of the crate rim',
          item.mesh.position.y >= box.max.y - 0.001,
          `mesh y=${item.mesh.position.y.toFixed(3)}, rim=${box.max.y.toFixed(3)}`,
        );
        check(
          'the logical position stays where the contract published it',
          item.pos.x === spot.x && item.pos.z === spot.z && item.pos.y === spot.y,
        );
        animateObjectiveItem(item, 0, false, 0);
        const restingY = item.mesh.position.y;
        check(
          'the animation keeps it on the rim while it lies there',
          restingY >= box.max.y - 0.001,
          `y=${restingY.toFixed(3)}`,
        );
        animateObjectiveItem(item, 0, true, 0);
        check(
          'carrying the bone drops the rim offset',
          item.mesh.position.y < box.max.y,
          `carried y=${item.mesh.position.y.toFixed(3)}`,
        );
        item.pos.x += 0.8;
        animateObjectiveItem(item, 0, false, 0);
        check(
          'a bone dropped away from the crate rests on the floor',
          Math.abs(item.mesh.position.y - item.pos.y) < 1e-6,
          `y=${item.mesh.position.y.toFixed(3)} against floor item ${item.pos.y.toFixed(3)}`,
        );
        item.pos.x -= 0.8;
        crateObject.position.x += 0.6;
        animateObjectiveItem(item, 0, false, 0);
        check(
          'if the crate is thrown away the bone stops floating on its rim',
          Math.abs(item.mesh.position.y - item.pos.y) < 1e-6,
          `y=${item.mesh.position.y.toFixed(3)}`,
        );
        crateObject.position.x -= 0.6;
      }
    }
  }
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' objective mesh check(s) failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('Every objective mesh check passed.');
