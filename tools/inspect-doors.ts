/**
 * Proves the doors and windows are real architecture, and that door state is
 * unchanged.
 *
 * NO BROWSER. What a picture would show is measured off the geometry itself:
 * the leaf is panelled joinery with hardware on both faces and hinges, the
 * window has a frame, cross muntins, dark glass, interior architrave and a
 * sill, both stay inside their triangle budget, and doors add no colliders
 * (the director's ruling: visual-only doors stand). The swing, slam, toggle,
 * proximity and snap state transitions run through the real doors.ts API with
 * the original timings.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-doors.ts
 */

import * as THREE from 'three';
import { Rng } from '../src/core/rng.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { generateLevel } from '../src/game/level/index.js';
import {
  DOOR_SLAM_SECONDS,
  DOOR_SWING_SECONDS,
  attachDoorLeaf,
  buildDoor,
  buildWindow,
  doorTargetOpen,
  snapDoor,
  swingDoor,
  toggleDoor,
  updateDoors,
  type OpeningPlacement,
} from '../src/game/level/doors.js';
import { GeoBuilder } from '../src/game/level/props.js';
import { MaterialLibrary } from '../src/game/level/materials.js';
import { WALL_THICKNESS } from '../src/game/level/rooms.js';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? '  (' + detail + ')' : ''));
  if (!ok) failures++;
}

function finite(geo: THREE.BufferGeometry): boolean {
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const attr = geo.getAttribute(name);
    if (!attr) return false;
    const arr = attr.array as ArrayLike<number>;
    for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
  }
  return true;
}

function triangles(geo: THREE.BufferGeometry): number {
  return geo.index ? geo.index.count / 3 : geo.getAttribute('position').count / 3;
}

const doorPlacement = (
  id: string,
  width = 0.95,
  height = 2.05,
  rotY = 0,
): OpeningPlacement => ({
  centre: { x: 0, y: 0, z: 0 },
  rotY,
  width,
  height,
  sill: 0,
  kind: 'door',
  id,
  baseY: 0,
});

/* ------------------------------------------------------------ the door leaf */

const LEAF_TRI_BUDGET = 420;
// Declared: 15 boxes x 12 (core, stiles, rails, muntin, 8 panel pieces) +
// 2 x (rose 32 + spindle 24 + lever 12) + 3 x hinge knuckle 24 = 388.
check(
  'the door leaf is panelled joinery, hardware both sides and hinges, in budget',
  (() => {
    const geo = new GeoBuilder();
    const built = buildDoor(geo, doorPlacement('leaf-check'), new Rng(7));
    const leaf = built.leaf;
    const leafW = 0.95 - 0.085 * 2 - 0.01;
    const leafH = 2.05 - 0.085 - 0.02;
    const pos = leaf.getAttribute('position');
    const col = leaf.getAttribute('color');
    leaf.computeBoundingBox();
    const box = leaf.boundingBox;
    let posSide = 0;
    let negSide = 0;
    let panelDark = 0;
    let brass = 0;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z > 0.023) posSide++;
      if (z < -0.023) negSide++;
      if (col.getX(i) < 0.85 && col.getX(i) > 0.6) panelDark++;
      if (col.getX(i) > 1.5) brass++;
    }
    const tris = triangles(leaf);
    check('leaf geometry is finite', finite(leaf));
    check(
      'leaf bounds match the doorway leaf with hinge knuckles proud of the edge',
      box !== null &&
        box.min.x < -0.005 &&
        Math.abs(box.max.x - leafW) < 0.002 &&
        box.min.y > -0.001 &&
        box.max.y < leafH + 0.001,
      box
        ? `x ${box.min.x.toFixed(3)}..${box.max.x.toFixed(3)}, y ${box.min.y.toFixed(3)}..${box.max.y.toFixed(3)}`
        : 'no box',
    );
    check(
      'handles protrude from both faces of the leaf',
      box !== null &&
        box.min.z < -0.055 &&
        box.max.z > 0.055 &&
        posSide > 0 &&
        posSide === negSide,
      box
        ? `z ${box.min.z.toFixed(3)}..${box.max.z.toFixed(3)}, ${posSide} / ${negSide} hardware vertices`
        : 'no box',
    );
    check(
      'the leaf carries darker panel joinery and brass hardware through vertex colour',
      panelDark > 0 && brass > 0,
      `${panelDark} moulding vertices, ${brass} brass vertices`,
    );
    check(
      'leaf triangles are declared and inside budget',
      tris > 68 && tris <= LEAF_TRI_BUDGET,
      `${tris} tris per door (was 68, budget ${LEAF_TRI_BUDGET})`,
    );
    const again = buildDoor(geo, doorPlacement('leaf-check-2'), new Rng(9));
    check(
      'same-size leaves share one instanced geometry',
      again.leaf === leaf,
      'geometry identity',
    );
    check(
      'a door adds no colliders (visual-only ruling)',
      geo.colliders.length === 0,
      `${geo.colliders.length} colliders`,
    );
    return finite(leaf) && tris <= LEAF_TRI_BUDGET && geo.colliders.length === 0;
  })(),
);

// A narrow doorway must not fold the panels inside out.
{
  const geo = new GeoBuilder();
  const built = buildDoor(geo, doorPlacement('narrow', 0.7, 2.05), new Rng(13));
  built.leaf.computeBoundingBox();
  const box = built.leaf.boundingBox;
  const ok =
    finite(built.leaf) &&
    box !== null &&
    Math.abs(box.max.x - (0.7 - 0.17 - 0.01)) < 0.002 &&
    triangles(built.leaf) <= LEAF_TRI_BUDGET;
  check(
    'the narrowest doorway still builds a finite in-budget panelled leaf',
    ok,
    `x ${box?.min.x.toFixed(3)}..${box?.max.x.toFixed(3)}, ${triangles(built.leaf)} tris`,
  );
}

{
  const geo = new GeoBuilder();
  buildDoor(geo, doorPlacement('frame-check'), new Rng(5));
  const group = new THREE.Group();
  geo.build(MaterialLibrary.create(), group);
  const trimMesh = group.getObjectByName('level:trim') as THREE.Mesh | undefined;
  const tris = trimMesh ? triangles(trimMesh.geometry) : 0;
  check(
    'door frame is jambs, architrave on both wall faces and a threshold strip',
    trimMesh !== undefined && finite(trimMesh.geometry) && tris === 120,
    `${tris} trim tris (10 boxes)`,
  );
}

/* --------------------------------------------------------------- the window */

const WINDOW_TRIM_TRIS = 132; // 11 boxes: 4 frame, 2 muntins, sill, apron, 3 casings.
const WINDOW_GLASS_TRIS = 12;

function windowCase(
  label: string,
  placement: OpeningPlacement,
  outward: { x: number; z: number },
): void {
  const geo = new GeoBuilder();
  buildWindow(geo, placement, 'garden', outward);
  check(
    `${label}: the glass keeps its original non-occluding collider only`,
    geo.colliders.length === 1 &&
      geo.colliders[0].occludes === false &&
      geo.colliders[0].surface === 'metal' &&
      Math.abs(
        geo.colliders[0].pos.y -
          (placement.baseY + placement.sill + placement.height / 2),
      ) < 1e-6,
    `${geo.colliders.length} collider(s)`,
  );

  const group = new THREE.Group();
  geo.build(MaterialLibrary.create(), group);
  const trimMesh = group.getObjectByName('level:trim') as THREE.Mesh | undefined;
  const glassMesh = group.getObjectByName('level:glass') as THREE.Mesh | undefined;
  const names = group.children.map((c) => c.name).sort();
  // No view cards, trees, fences or sea lines: the window assembly is joinery
  // and glass only, and the real grounds (exterior.ts) show through the pane.
  const viewCardNames = [
    'level:exterior',
    'level:leaf',
    'level:metalDark',
    'level:sky',
  ];
  const viewCardNamesPresent = names.filter((n) => viewCardNames.includes(n));
  const viewCardMaterials = group.children
    .map((c) => (c as THREE.Mesh).material as THREE.Material | undefined)
    .map((m) => m?.name ?? '')
    .filter((n) => n === 'sky' || n === 'exterior');
  check(
    `${label}: no view-card meshes or materials in the window assembly`,
    viewCardNamesPresent.length === 0 &&
      viewCardMaterials.length === 0 &&
      names.length === 2 &&
      names.every((n) => n === 'level:glass' || n === 'level:trim'),
    `${names.join(', ')}${viewCardMaterials.length ? `; view materials: ${viewCardMaterials.join(', ')}` : ''}`,
  );
  check(
    `${label}: trim and glass meshes exist and are finite`,
    trimMesh !== undefined &&
      glassMesh !== undefined &&
      finite(trimMesh.geometry) &&
      finite(glassMesh.geometry),
    `${triangles(trimMesh?.geometry ?? new THREE.BufferGeometry())} trim / ${triangles(glassMesh?.geometry ?? new THREE.BufferGeometry())} glass tris`,
  );
  if (!trimMesh || !glassMesh) return;

  const trimTris = triangles(trimMesh.geometry);
  const glassTris = triangles(glassMesh.geometry);
  check(
    `${label}: frame, cross muntins, sill and architrave are pinned in triangles`,
    trimTris === WINDOW_TRIM_TRIS && glassTris === WINDOW_GLASS_TRIS,
    `${trimTris} / ${glassTris} tris`,
  );

  // Wall frame: local X runs along the wall, local Z is its normal.
  const nx = Math.sin(placement.rotY);
  const nz = Math.cos(placement.rotY);
  const outSign = outward.x * nx + outward.z * nz >= 0 ? 1 : -1;

  // Glass pane: size of the opening inside the frame, dark tint, glass slot.
  const innerW = placement.width - 0.06 * 2;
  const innerH = placement.height - 0.06 * 2;
  const glassMat = glassMesh.material as THREE.MeshStandardMaterial;
  const glassPos = glassMesh.geometry.getAttribute('position');
  const tint = glassMesh.geometry.getAttribute('color');
  let darkTint = true;
  let paneHalfW = 0;
  let paneHalfH = 0;
  let paneHalfT = 0;
  const midY = placement.baseY + placement.sill + placement.height / 2;
  for (let i = 0; i < glassPos.count; i++) {
    const dx = glassPos.getX(i) - placement.centre.x;
    const dz = glassPos.getZ(i) - placement.centre.z;
    paneHalfW = Math.max(paneHalfW, Math.abs(dx * nz - dz * nx));
    paneHalfH = Math.max(paneHalfH, Math.abs(glassPos.getY(i) - midY));
    paneHalfT = Math.max(paneHalfT, Math.abs(dx * nx + dz * nz));
    if (tint.getX(i) > 0.85 || tint.getY(i) > 0.85 || tint.getZ(i) > 0.85) {
      darkTint = false;
    }
  }
  check(
    `${label}: the glass pane fills the opening and is dark-tinted in the glass slot`,
    Math.abs(paneHalfW * 2 - innerW) < 0.002 &&
      Math.abs(paneHalfH * 2 - innerH) < 0.002 &&
      paneHalfT * 2 <= 0.02 &&
      glassMat.name === 'glass' &&
      glassMat.transparent === true &&
      glassMat.opacity > 0 &&
      glassMat.opacity <= 0.5 &&
      darkTint,
    `pane ${(paneHalfW * 2).toFixed(2)} x ${(paneHalfH * 2).toFixed(2)} x ${(paneHalfT * 2).toFixed(3)}, tint dark ${darkTint}, opacity ${glassMat.opacity}`,
  );

  // The merge has put the trim in world space, so project it back into the
  // wall frame: `along` along the wall, `across` along its normal.
  const trimPos = trimMesh.geometry.getAttribute('position');
  let interiorReach = 0;
  let exteriorReach = 0;
  let centreMuntin = 0;
  let crossMuntin = 0;
  const transomY =
    placement.baseY + placement.sill + 0.06 + (placement.height - 0.12) * 0.52;
  const bottomRailY = placement.baseY + placement.sill + 0.06;
  const topRailY = placement.baseY + placement.sill + placement.height - 0.06;
  let trimAllFinite = true;
  for (let i = 0; i < trimPos.count; i++) {
    const px = trimPos.getX(i);
    const py = trimPos.getY(i);
    const pz = trimPos.getZ(i);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      trimAllFinite = false;
    }
    const dx = px - placement.centre.x;
    const dz = pz - placement.centre.z;
    const across = dx * nx + dz * nz;
    const along = dx * nz - dz * nx;
    if (across * outSign < 0) {
      interiorReach = Math.max(interiorReach, -across * outSign);
    } else {
      exteriorReach = Math.max(exteriorReach, across * outSign);
    }
    // The muntins are the only trim inside the glazing depth (the frame sits
    // proud of it at |across| = frameT/2): the vertical muntin's ends meet the
    // top and bottom rails, the cross muntin sits on the transom line.
    const inGlazing = Math.abs(across) <= 0.021;
    if (
      inGlazing &&
      Math.abs(along) <= 0.017 &&
      (Math.abs(py - bottomRailY) < 0.01 || Math.abs(py - topRailY) < 0.01)
    ) {
      centreMuntin++;
    }
    if (inGlazing && Math.abs(py - transomY) <= 0.02 && Math.abs(along) > 0.2) {
      crossMuntin++;
    }
  }
  check(
    `${label}: cross muntins divide the panes inside the opening`,
    centreMuntin > 0 && crossMuntin > 0,
    `${centreMuntin} centre-muntin / ${crossMuntin} cross-muntin vertices`,
  );
  check(
    `${label}: sill and architrave project into the room only, frame shows outside`,
    trimAllFinite &&
      interiorReach >= WALL_THICKNESS / 2 + 0.14 &&
      exteriorReach <= WALL_THICKNESS / 2 + 0.011,
    `interior ${interiorReach.toFixed(3)} m, exterior ${exteriorReach.toFixed(3)} m of wall centre`,
  );
}

windowCase(
  'window rotY 0, outward +Z',
  {
    centre: { x: 0, y: 0, z: 0 },
    rotY: 0,
    width: 1.3,
    height: 1.25,
    sill: 0.95,
    kind: 'window',
    id: 'w1',
    baseY: 0,
  },
  { x: 0, z: 1 },
);
windowCase(
  'window rotY PI/2, outward -X',
  {
    centre: { x: 4, y: 0, z: 2 },
    rotY: Math.PI / 2,
    width: 1.24,
    height: 1.25,
    sill: 0.95,
    kind: 'window',
    id: 'w2',
    baseY: 0,
  },
  { x: -1, z: 0 },
);

/* ------------------------------------------------------- door state machine */

const readMatrix = (mesh: THREE.InstancedMesh): number[] => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(0, m);
  return [...m.elements];
};
const same = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);
/** Angle of a leaf hinged on a rotY = 0 doorway, read from its instance matrix. */
const readAngle = (mesh: THREE.InstancedMesh): number => {
  const e = readMatrix(mesh);
  return Math.atan2(-e[2], e[0]);
};

check(
  'the swing and slam timings are unchanged',
  DOOR_SWING_SECONDS === 0.75 && DOOR_SLAM_SECONDS === 0.15,
  `${DOOR_SWING_SECONDS}s swing / ${DOOR_SLAM_SECONDS}s slam`,
);

{
  const geo = new GeoBuilder();
  const built = buildDoor(geo, doorPlacement('state'), new Rng(11));
  const mesh = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
  attachDoorLeaf(built.door, mesh, 0);
  const door = built.door;

  snapDoor(door, false);
  const closed = readMatrix(mesh);
  snapDoor(door, true);
  const opened = readMatrix(mesh);
  snapDoor(door, false);
  check('snapDoor lands exactly on its endpoints', same(readMatrix(mesh), closed));

  swingDoor(door, true);
  updateDoors(0.2);
  const mid = readMatrix(mesh);
  check(
    'a normal swing is still travelling at 0.2 s',
    !same(mid, closed) && !same(mid, opened),
  );
  updateDoors(DOOR_SWING_SECONDS);
  check(
    'a normal swing settles exactly on the open endpoint',
    same(readMatrix(mesh), opened),
  );
  const settled = readMatrix(mesh);
  updateDoors(1);
  check('a settled door does not move on later ticks', same(readMatrix(mesh), settled));

  snapDoor(door, false);
  const nowOpen = toggleDoor(door);
  check(
    'toggleDoor flips truth and destination',
    nowOpen && door.open === true && doorTargetOpen(door),
  );
  updateDoors(DOOR_SWING_SECONDS);
  check(
    'a toggled door settles exactly on the open endpoint',
    same(readMatrix(mesh), opened),
  );

  snapDoor(door, false);
  updateDoors(0.05, { x: 1, y: 0, z: 0 });
  updateDoors(DOOR_SWING_SECONDS, { x: 1, y: 0, z: 0 });
  check('proximity opens a door on approach', same(readMatrix(mesh), opened));
  for (let i = 0; i < 48; i++) updateDoors(1 / 60, { x: 2.7, y: 0, z: 0 });
  check('proximity closes its own door on leaving', same(readMatrix(mesh), closed));
}

{
  const geo = new GeoBuilder();
  const built = buildDoor(geo, doorPlacement('slam'), new Rng(23));
  const mesh = new THREE.InstancedMesh(built.leaf, new THREE.MeshBasicMaterial(), 1);
  attachDoorLeaf(built.door, mesh, 0);
  const door = built.door;
  const theta = door.theta ?? 0;
  snapDoor(door, true);
  const opened = readMatrix(mesh);
  snapDoor(door, false);
  const closed = readMatrix(mesh);
  snapDoor(door, true);

  swingDoor(door, false, DOOR_SLAM_SECONDS);
  let angleAtHalf = 0;
  let impactAngle = 1;
  let rebound = 0;
  let beforeImpact = 0;
  // 200 Hz steps over the 0.15 s beat: i=12 is 40% in, i=24 is the 80%
  // impact point, i=25..29 are the rebound.
  const halfStep = Math.round(30 * 0.4);
  const impactStep = Math.round(30 * 0.8);
  for (let i = 1; i <= 30; i++) {
    updateDoors(1 / 200);
    const a = readAngle(mesh);
    if (i < impactStep) beforeImpact = a;
    if (i === halfStep) angleAtHalf = a;
    if (i === impactStep) impactAngle = a;
    if (i > impactStep && i < 30) rebound = Math.max(rebound, a);
  }
  check(
    'a slam accelerates into the frame and arrives at the stop on its impact beat',
    angleAtHalf > theta * 0.5 &&
      angleAtHalf < theta * 0.98 &&
      beforeImpact > impactAngle &&
      Math.abs(impactAngle) < 0.01,
    `half ${angleAtHalf.toFixed(3)} rad, impact ${impactAngle.toFixed(3)} rad of theta ${theta.toFixed(2)}`,
  );
  check(
    'a slam rebounds a few degrees and settles shut exactly at the end of its beat',
    rebound > 0.01 && rebound < theta * 0.12 && same(readMatrix(mesh), closed),
    `rebound ${rebound.toFixed(3)} rad (${((rebound * 180) / Math.PI).toFixed(1)} deg)`,
  );
  // Existing pins: settled closed by 0.2 s cumulative; swing not.
  snapDoor(door, true);
  swingDoor(door, false, DOOR_SLAM_SECONDS);
  updateDoors(0.2);
  check(
    'a slam has settled on the exact closed endpoint by 0.2 s',
    same(readMatrix(mesh), closed),
  );
  swingDoor(door, true);
  updateDoors(0.2);
  check(
    'a normal swing at the same 0.2 s is still travelling',
    !same(readMatrix(mesh), closed) && !same(readMatrix(mesh), opened),
  );
  updateDoors(DOOR_SWING_SECONDS);
  check(
    'the normal swing still lands on the open endpoint',
    same(readMatrix(mesh), opened),
  );
}

/* ------------------------------------------------------- every map's doors */

// Declared leaf spend per map: 388 tris x at most ~82 doors, replacing the
// old 68-tri slab (4,964 tris on the worst map measured, 28,324 now).
const MAP_TRI_BUDGET = 32_000;
let mapDoors = 0;
let mapLeafMeshes = 0;
let mapErrors = 0;
let worstLeafTris = 0;
let worstMap = '';

for (const spec of MAP_SPECS) {
  const level = generateLevel(spec, 20251214);
  const leafMeshes: THREE.InstancedMesh[] = [];
  level.group.traverse((obj) => {
    if (
      (obj as THREE.InstancedMesh).isInstancedMesh === true &&
      obj.name === 'level:doorLeaves'
    ) {
      leafMeshes.push(obj as THREE.InstancedMesh);
    }
  });
  let instances = 0;
  let tris = 0;
  const problems: string[] = [];
  for (const mesh of leafMeshes) {
    instances += mesh.count;
    const geo = mesh.geometry;
    if (!finite(geo)) problems.push('non-finite leaf geometry');
    const t = triangles(geo);
    tris += t * mesh.count;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name !== 'door') problems.push(`leaf material ${mat.name}`);
    if (!mat.vertexColors) problems.push('leaf material ignores vertex colour');
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (!m.elements.every((v) => Number.isFinite(v)))
        problems.push('non-finite instance');
    }
  }
  if (leafMeshes.length !== 1) problems.push(`${leafMeshes.length} leaf meshes`);
  if (instances !== level.doors.length) {
    problems.push(`${instances} instances for ${level.doors.length} doors`);
  }
  if (tris > MAP_TRI_BUDGET) problems.push(`${tris} leaf tris over ${MAP_TRI_BUDGET}`);
  // Windows look out on the real grounds (exterior.ts), not view cards. Prove
  // per floor that the terrain ring surrounds that floor's rooms with room to
  // spare: windows are cut only in room walls facing outside, so every window
  // on every floor looks over the ring rather than off its edge. The ring is
  // a continuous plane 5 cm below the ground floor, so any downward ray from a
  // window hits terrain; above the horizon the renderer's night sky shows.
  const levelMeshes: THREE.Mesh[] = [];
  level.group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) levelMeshes.push(obj as THREE.Mesh);
  });
  const cardMeshes = levelMeshes.filter((m) => {
    const mat = m.material as THREE.Material;
    return (
      m.name === 'level:sky' ||
      m.name === 'level:exterior' ||
      mat.name === 'sky' ||
      mat.name === 'exterior'
    );
  });
  const groundMesh = level.group.getObjectByName('level:exterior:ground') as
    THREE.Mesh | undefined;
  const floorCoverage: string[] = [];
  let ringCoversEveryFloor = groundMesh !== undefined;
  if (groundMesh) {
    const gb = new THREE.Box3().setFromObject(groundMesh);
    const groundY = level.rooms.find((r) => r.floor === 0)?.baseY ?? 0;
    ringCoversEveryFloor = gb.max.y <= groundY - 0.04 && gb.min.y >= groundY - 0.1;
    const floors = [...new Set(level.rooms.map((r) => r.floor))].sort((a, b) => a - b);
    for (const floor of floors) {
      const rooms = level.rooms.filter((r) => r.floor === floor);
      let margin = Infinity;
      for (const room of rooms) {
        margin = Math.min(
          margin,
          room.rect.minX - WALL_THICKNESS - gb.min.x,
          gb.max.x - (room.rect.maxX + WALL_THICKNESS),
          room.rect.minZ - WALL_THICKNESS - gb.min.z,
          gb.max.z - (room.rect.maxZ + WALL_THICKNESS),
        );
      }
      floorCoverage.push(
        `floor ${floor} (${rooms.length} rooms, ${margin.toFixed(1)} m ring margin)`,
      );
      if (!(margin >= 20)) ringCoversEveryFloor = false;
    }
    ringCoversEveryFloor = ringCoversEveryFloor && floors.length > 0;
  }
  check(
    `map "${spec.id}": no window view cards; terrain ring covers every floor's windows`,
    cardMeshes.length === 0 && ringCoversEveryFloor,
    cardMeshes.length
      ? `${cardMeshes.length} view-card mesh(es): ${cardMeshes.map((m) => m.name).join(', ')}`
      : floorCoverage.join('; ') || 'no exterior ground mesh',
  );

  mapDoors += level.doors.length;
  mapLeafMeshes += leafMeshes.length;
  mapErrors += problems.length;
  if (tris > worstLeafTris) {
    worstLeafTris = tris;
    worstMap = spec.id;
  }
  check(
    `map "${spec.id}": ${level.doors.length} doors are one finite instanced leaf mesh inside budget`,
    problems.length === 0,
    problems.length
      ? problems.join('; ')
      : `${leafMeshes.length} mesh, ${tris} leaf tris`,
  );
}

check(
  'all eight maps build finite door leaves with one draw call each and finite swing matrices',
  mapErrors === 0 && mapDoors > 0,
  `${mapDoors} doors, ${mapLeafMeshes} leaf meshes, worst ${worstMap} ${worstLeafTris} tris`,
);

if (failures > 0) {
  console.error(`FAIL: ${failures} door/window check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('Every door and window check passed.');
}
