/**
 * Level generator entry point.
 *
 * Turns a MapSpec plus a seed into a walkable, lit, collidable building:
 * rooms and corridors, walls with real thickness, doors and windows, staircases,
 * procedural furniture, a night-time light rig and a navigation grid.
 *
 * The same seed always produces the same building.
 */

import * as THREE from 'three';
import { Rng, hashSeed } from '../../core/rng';
import type { Vec3 } from '../../core/types';
import type {
  BoxCollider,
  DoorDef,
  LightInstance,
  MapSpec,
  PropInstance,
} from '../data/schema';
import type {
  BuildingPlan,
  FloorPlan,
  LevelData,
  PlacedRoom,
  PropDropReason,
  Rect,
  SurfaceKind,
  WallRun,
} from './types';
import { createMaterialLibrary } from './materials';
import { GeoBuilder, boxGeometry, buildProp, getArchetype } from './props';
import {
  CEIL_THICKNESS,
  CELL,
  FLOOR_HEIGHT,
  FLOOR_THICKNESS,
  WALL_HEIGHT,
  WALL_THICKNESS,
  planBuilding,
} from './rooms';
import {
  attachDoorLeaf,
  buildDoor,
  buildStaircase,
  buildWindow,
  toPlacement,
  type ViewStyle,
} from './doors';
import { buildNavGrid, getFloorNavGrid, type NavBlocker } from './navgrid';
import { createVanMesh, VAN_SIZE } from './van';
import { createExterior } from './exterior';

/**
 * True when a yaw-rotated rectangle overlaps any occupied layout cell of a
 * floor. The van's spawn sits outside on most seeds, but a corridor can wrap
 * in front of the entrance room on a few; this is that check.
 */
function footprintHitsFloor(
  cx: number,
  cz: number,
  yaw: number,
  halfX: number,
  halfZ: number,
  floor: FloorPlan,
): boolean {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // Local +X and +Z in world space.
  const ux = { x: c, z: -s };
  const uz = { x: s, z: c };
  const axes = [{ x: 1, z: 0 }, { x: 0, z: 1 }, ux, uz];
  for (let gz = 0; gz < floor.depth; gz++) {
    for (let gx = 0; gx < floor.width; gx++) {
      if (floor.cells[gz * floor.width + gx] === 0) continue;
      const dx = (gx + 0.5) * CELL - cx;
      const dz = (gz + 0.5) * CELL - cz;
      let hit = true;
      for (const a of axes) {
        const dist = Math.abs(dx * a.x + dz * a.z);
        const obbR =
          halfX * Math.abs(ux.x * a.x + ux.z * a.z) +
          halfZ * Math.abs(uz.x * a.x + uz.z * a.z);
        const rectR = (CELL / 2) * (Math.abs(a.x) + Math.abs(a.z));
        if (dist > obbR + rectR) {
          hit = false;
          break;
        }
      }
      if (hit) return true;
    }
  }
  return false;
}

const SURFACE_SLOT: Record<
  SurfaceKind,
  'floorWood' | 'floorTile' | 'floorCarpet' | 'floorConcrete'
> = {
  wood: 'floorWood',
  carpet: 'floorCarpet',
  tile: 'floorTile',
  concrete: 'floorConcrete',
  gravel: 'floorConcrete',
  metal: 'floorConcrete',
  water: 'floorTile',
};

const CONCRETE_STYLES = new Set([
  'school',
  'prison',
  'hospital',
  'asylum',
  'camp',
  'farm',
]);

/**
 * The mood of a place.
 *
 * The palette of the map says what colour the plaster is; the mood says
 * what colour the light is and what is out of the window. A hospital is
 * colder and flatter than a farmhouse, and the player should be able to say
 * which building they are in from the light alone.
 */
interface Mood {
  /** The colour of the light in the rooms of the place. */
  fitting: number;
  /** The colour of the fog and of the night behind the windows. */
  fog: number;
  /** The colour behind everything. */
  background: number;
  /** What is out of the window. */
  view: ViewStyle;
}

const MOODS: Record<MapSpec['buildingStyle'], Mood> = {
  // A house is warm and low and the garden outside is dark and green.
  house: { fitting: 0xffd9a8, fog: 0x0a0d14, background: 0x05070b, view: 'garden' },
  // A mansion is warmer still, and older.
  mansion: { fitting: 0xffcf94, fog: 0x0c0d12, background: 0x06060a, view: 'garden' },
  // A farm is lit by the same light as the house, and looks out on a field.
  farm: { fitting: 0xffd2a0, fog: 0x0b0d11, background: 0x05070a, view: 'field' },
  // A school is lit by flat, cold tubes.
  school: { fitting: 0xd8e6e8, fog: 0x0b0e14, background: 0x06080d, view: 'field' },
  // A prison is hard and blue, and the yard outside is wire and floodlight.
  prison: { fitting: 0xa9c4e0, fog: 0x090c12, background: 0x05070b, view: 'yard' },
  // A camp is lit by firelight.
  camp: { fitting: 0xffb066, fog: 0x0b0c0e, background: 0x060605, view: 'forest' },
  // A hospital is colder and flatter than anything else.
  hospital: { fitting: 0xe2eef4, fog: 0x0c1014, background: 0x070a0d, view: 'garden' },
  // The lighthouse is the coldest and the loneliest of them all.
  asylum: { fitting: 0xa6bcd2, fog: 0x090d14, background: 0x05080d, view: 'sea' },
};

/**
 * The palette of a map, as tints.
 *
 * The colours are multiplied into the material of the surface they belong
 * to, so the plaster of a hospital is the plaster of a farmhouse with the
 * hospital's colour on it.
 */
interface PaletteTints {
  wall: THREE.Color;
  floor: THREE.Color;
  ceiling: THREE.Color;
  trim: THREE.Color;
}

/**
 * A palette colour as a tint: the brightest channel full, the rest in
 * proportion.
 *
 * The palette says how the place is coloured, not how bright it is, so the
 * colour is scaled rather than used as it stands.
 */
function paletteTint(value: string | number): THREE.Color {
  const color = new THREE.Color(typeof value === 'number' ? value : 0xffffff);
  const max = Math.max(color.r, color.g, color.b, 0.0001);
  return color.multiplyScalar(1 / max);
}

/** The palette of a map, ready to be multiplied into the surfaces. */
function paletteOf(spec: MapSpec): PaletteTints {
  return {
    wall: paletteTint(spec.palette.wall),
    floor: paletteTint(spec.palette.floor),
    ceiling: paletteTint(spec.palette.ceiling),
    trim: paletteTint(spec.palette.trim),
  };
}

/** Footstep surface for a furniture prop. */
function propSurface(kind: string): SurfaceKind {
  if (kind === 'rug') return 'carpet';
  if (
    kind === 'sink' ||
    kind === 'toilet' ||
    kind === 'bathtub' ||
    kind === 'shower' ||
    kind === 'sink_basin'
  ) {
    return 'tile';
  }
  if (
    kind === 'fridge' ||
    kind === 'stove' ||
    kind === 'washer' ||
    kind === 'locker' ||
    kind === 'shelf'
  ) {
    return 'metal';
  }
  return 'wood';
}

/* -------------------------------------------------------------- shell */

interface FloorPatch {
  rect: Rect;
  surface: SurfaceKind;
  roomIndex: number;
}

/** Merges a cell mask into as few rectangles as possible. */
function greedyRects(mask: Uint8Array, width: number, depth: number): Rect[] {
  const used = new Uint8Array(width * depth);
  const rects: Rect[] = [];
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (mask[i] === 0 || used[i] === 1) continue;
      let w = 0;
      while (
        x + w < width &&
        mask[z * width + x + w] === 1 &&
        used[z * width + x + w] === 0
      )
        w++;
      let h = 1;
      grow: while (z + h < depth) {
        for (let k = 0; k < w; k++) {
          const j = (z + h) * width + x + k;
          if (mask[j] === 0 || used[j] === 1) break grow;
        }
        h++;
      }
      for (let dz = 0; dz < h; dz++) {
        for (let dx = 0; dx < w; dx++) used[(z + dz) * width + x + dx] = 1;
      }
      rects.push({
        minX: x * CELL,
        maxX: (x + w) * CELL,
        minZ: z * CELL,
        maxZ: (z + h) * CELL,
      });
    }
  }
  return rects;
}

/** Room and corridor rectangles that make up the floor of one level. */
function floorPatches(floor: FloorPlan, corridorSurface: SurfaceKind): FloorPatch[] {
  const out: FloorPatch[] = [];
  for (let i = 0; i < floor.rooms.length; i++) {
    out.push({
      rect: floor.rooms[i].rect,
      surface: floor.rooms[i].surface,
      roomIndex: i,
    });
  }
  const mask = new Uint8Array(floor.width * floor.depth);
  for (let i = 0; i < mask.length; i++) mask[i] = floor.cells[i] === 2 ? 1 : 0;
  for (const rect of greedyRects(mask, floor.width, floor.depth)) {
    out.push({ rect, surface: corridorSurface, roomIndex: -1 });
  }
  return out;
}

function buildShell(
  plan: BuildingPlan,
  geo: GeoBuilder,
  corridorSurface: SurfaceKind,
  palette: PaletteTints,
  roomTintOf: (floor: number, roomIndex: number) => THREE.Color,
): void {
  const topFloor = plan.floors.length - 1;

  for (const floor of plan.floors) {
    for (const patch of floorPatches(floor, corridorSurface)) {
      const w = patch.rect.maxX - patch.rect.minX;
      const d = patch.rect.maxZ - patch.rect.minZ;
      const cx = (patch.rect.minX + patch.rect.maxX) / 2;
      const cz = (patch.rect.minZ + patch.rect.maxZ) / 2;

      // Floor slab.
      const slab = boxGeometry(w, FLOOR_THICKNESS, d);
      slab.translate(cx, floor.baseY - FLOOR_THICKNESS / 2, cz);
      geo.add(
        SURFACE_SLOT[patch.surface],
        slab,
        patch.roomIndex >= 0
          ? roomTintOf(floor.floor, patch.roomIndex).clone().multiply(palette.floor)
          : palette.floor.clone(),
      );
      geo.addCollider({
        pos: { x: cx, y: floor.baseY - FLOOR_THICKNESS / 2, z: cz },
        half: { x: w / 2, y: FLOOR_THICKNESS / 2, z: d / 2 },
        rotY: 0,
        surface: patch.surface,
      });

      // Ceiling slab.
      const ceil = boxGeometry(w, CEIL_THICKNESS, d);
      ceil.translate(cx, floor.baseY + WALL_HEIGHT + CEIL_THICKNESS / 2, cz);
      geo.add('ceiling', ceil, palette.ceiling.clone());
      geo.addCollider({
        pos: { x: cx, y: floor.baseY + WALL_HEIGHT + CEIL_THICKNESS / 2, z: cz },
        half: { x: w / 2, y: CEIL_THICKNESS / 2, z: d / 2 },
        rotY: 0,
        surface: 'concrete',
      });
    }

    // Roof over the stair shafts on the top floor so the building is closed.
    if (floor.floor === topFloor) {
      for (const stair of plan.stairs) {
        const x0 = stair.gx * CELL;
        const x1 = (stair.gx + stair.cellsX) * CELL;
        const z0 = stair.gz * CELL;
        const z1 = (stair.gz + stair.cellsZ) * CELL;
        const roof = boxGeometry(x1 - x0, CEIL_THICKNESS, z1 - z0);
        roof.translate(
          (x0 + x1) / 2,
          floor.baseY + WALL_HEIGHT + CEIL_THICKNESS / 2,
          (z0 + z1) / 2,
        );
        geo.add('ceiling', roof);
      }
    }
  }

  // Round-14 dressing: one accent wall per room — its longest owned run
  // (first wins ties). Every room owns ≥1 run on all probed seeds.
  const accentRuns = new Set<WallRun>();
  {
    const bestByRoom = new Map<string, { run: WallRun; len: number }>();
    for (const run of plan.walls) {
      if (run.roomIndex < 0) continue;
      const key = `${run.floor}:${run.roomIndex}`;
      const len = run.end - run.start;
      const cur = bestByRoom.get(key);
      if (!cur || len > cur.len) bestByRoom.set(key, { run, len });
    }
    for (const { run } of bestByRoom.values()) accentRuns.add(run);
  }

  for (const run of plan.walls) {
    const floor = plan.floors[run.floor];
    const room = run.roomIndex >= 0 ? floor?.rooms[run.roomIndex] : undefined;
    const wall =
      room && run.roomIndex >= 0
        ? roomTintOf(run.floor, run.roomIndex).clone().multiply(palette.wall)
        : palette.wall.clone();
    buildWallRun(geo, run, wall, palette.trim.clone(), room, accentRuns.has(run));
  }
}

/**
 * Builds one wall run, cutting the openings out of it.
 *
 * The wall takes the colour of the place and the skirting takes the colour
 * of its trim, because a skirting board is always a different wood from the
 * plaster it stands against.
 */
function buildWallRun(
  geo: GeoBuilder,
  run: WallRun,
  tint: THREE.Color,
  trimTint: THREE.Color,
  room?: PlacedRoom,
  isAccent = false,
): void {
  const sorted = [...run.openings].sort((a, b) => a.offset - b.offset);
  const spans: Array<[number, number]> = [];
  let cursor = run.start;
  for (const opening of sorted) {
    const min = run.start + opening.offset - opening.width / 2;
    const max = run.start + opening.offset + opening.width / 2;
    if (min > cursor + 1e-4) spans.push([cursor, min]);
    cursor = Math.max(cursor, max);
  }
  if (cursor < run.end - 1e-4) spans.push([cursor, run.end]);

  const place = (
    a: number,
    b: number,
    yBottom: number,
    height: number,
    thickness: number,
  ): { pos: Vec3; half: Vec3 } | null => {
    const len = b - a;
    if (len <= 1e-3 || height <= 1e-3) return null;
    const mid = (a + b) / 2;
    const x = run.axis === 'x' ? mid : run.fixed;
    const z = run.axis === 'x' ? run.fixed : mid;
    const sx = run.axis === 'x' ? len : thickness;
    const sz = run.axis === 'x' ? thickness : len;
    const piece = boxGeometry(sx, height, sz);
    piece.translate(x, yBottom + height / 2, z);
    geo.add('wall', piece, tint);
    geo.addCollider({
      pos: { x, y: yBottom + height / 2, z },
      half: { x: sx / 2, y: height / 2, z: sz / 2 },
      rotY: 0,
      surface: 'concrete',
      occludes: true,
    });
    return { pos: { x, y: yBottom, z }, half: { x: sx / 2, y: height / 2, z: sz / 2 } };
  };

  // Room-side dressing (round-14): a wainscot/dado band on every
  // room-owned run, plus a wallAccent skin above it on the room's
  // longest run. Both sit on the room face only; the structural wall
  // box and its collider are untouched underneath.
  const roomSide =
    room && run.roomIndex >= 0
      ? run.axis === 'x'
        ? Math.sign(room.pos.z - run.fixed) || 1
        : Math.sign(room.pos.x - run.fixed) || 1
      : 0;
  const DADO_TOP = 0.95;
  const skinBox = (
    slot: 'wallAccent' | 'trim',
    a: number,
    b: number,
    yBottom: number,
    height: number,
    thickness: number,
    color: THREE.Color,
  ): void => {
    const len = b - a;
    if (len <= 1e-3 || height <= 1e-3) return;
    const mid = (a + b) / 2;
    const off = roomSide * (run.thickness / 2 + thickness / 2);
    const x = run.axis === 'x' ? mid : run.fixed + off;
    const z = run.axis === 'x' ? run.fixed + off : mid;
    const piece = boxGeometry(
      run.axis === 'x' ? len : thickness,
      height,
      run.axis === 'x' ? thickness : len,
    );
    piece.translate(x, yBottom + height / 2, z);
    geo.add(slot, piece, color);
  };

  for (const [a, b] of spans) {
    place(a, b, run.baseY, run.height, run.thickness);
    // Skirting board on both faces.
    const len = b - a;
    const mid = (a + b) / 2;
    const sk = 0.13;
    const st = 0.028;
    for (const side of [-1, 1]) {
      const off = side * (run.thickness / 2 + st / 2);
      const x = run.axis === 'x' ? mid : run.fixed + off;
      const z = run.axis === 'x' ? run.fixed + off : mid;
      const piece = boxGeometry(
        run.axis === 'x' ? len : st,
        sk,
        run.axis === 'x' ? st : len,
      );
      piece.translate(x, run.baseY + sk / 2, z);
      geo.add('trim', piece, trimTint);
    }
    if (roomSide !== 0) {
      // Wainscot band: skirting top (0.13) to the dado line (0.95).
      skinBox('trim', a, b, run.baseY + sk, DADO_TOP - sk, 0.022, trimTint);
      if (isAccent) {
        skinBox(
          'wallAccent',
          a,
          b,
          run.baseY + DADO_TOP,
          Math.max(0, run.height - DADO_TOP),
          0.012,
          tint,
        );
      }
    }
  }

  for (const opening of sorted) {
    const min = run.start + opening.offset - opening.width / 2;
    const max = run.start + opening.offset + opening.width / 2;
    if (opening.sill > 0) place(min, max, run.baseY, opening.sill, run.thickness);
    const top = opening.sill + opening.height;
    if (top < run.height - 1e-3)
      place(min, max, run.baseY + top, run.height - top, run.thickness);
  }
}

/* -------------------------------------------------------------- props */

interface PlacedProp {
  instance: PropInstance;
  blocker: NavBlocker | null;
}

/**
 * Places the archetype's furniture, counting what it could not place.
 *
 * The counts go back with the props so that the building carries them (see
 * LevelData.propDrops) and are reported once, rather than a line per item.
 */
function buildProps(
  plan: BuildingPlan,
  geo: GeoBuilder,
  rng: Rng,
  spec: MapSpec,
  seed: number,
  doorways: Array<{ floor: number; roomIndex: number; pos: Vec3 }>,
): {
  props: PropInstance[];
  blockers: NavBlocker[];
  drops: Record<PropDropReason, number>;
} {
  const density = spec.propDensity;
  const props: PropInstance[] = [];
  const blockers: NavBlocker[] = [];
  const drops: Record<PropDropReason, number> = {
    'unknown-kind': 0,
    density: 0,
    oversized: 0,
    doorway: 0,
    overlap: 0,
  };

  for (const floor of plan.floors) {
    for (let r = 0; r < floor.rooms.length; r++) {
      const room = floor.rooms[r];
      const archetype = getArchetype(room.type, spec.buildingStyle);
      const roomDoors = doorways.filter(
        (d) => d.floor === floor.floor && d.roomIndex === r,
      );
      // Every room gets its own stream of randomness, seeded from the map,
      // the room and the night's seed. The same archetype in two places is
      // therefore laid out differently, the two classrooms of a school are not
      // the same room twice, the same map varies from seed to seed, and the
      // same seed still builds the same building.
      const roomRng = new Rng(
        hashSeed(`${spec.id}:${room.id}:${room.type}:${seed >>> 0}`),
      );
      const blueprints = archetype.layout({
        w: room.size.x,
        d: room.size.z,
        rng: roomRng,
        density,
        style: spec.buildingStyle,
        mapId: spec.id,
        doors: roomDoors.map((d) => ({
          x: d.pos.x - room.pos.x,
          z: d.pos.z - room.pos.z,
        })),
      });

      const taken: Array<{
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
        minY: number;
        maxY: number;
      }> = [];
      const key = `${floor.floor}:${r}`;

      for (const blueprint of blueprints) {
        const model = buildProp(blueprint.kind);
        if (!model) {
          drops['unknown-kind']++;
          continue;
        }
        // The furniture a room is for is always there: a kitchen keeps its
        // sink and its table whatever the map's density is, because a kitchen
        // without a sink is not a kitchen. Only the clutter around it is
        // thinned out — and never the things a ghost can pick up and throw,
        // or a room the Poltergeist hunts would hold nothing worth throwing.
        if (blueprint.clutter && !model.throwable && rng.next() > density) {
          drops.density++;
          continue;
        }

        const scale = blueprint.scale ?? 1;
        const localHalf = model.half;
        const cos = Math.abs(Math.cos(blueprint.rotY));
        const sin = Math.abs(Math.sin(blueprint.rotY));
        const hx = (cos * localHalf.x + sin * localHalf.z) * scale;
        const hz = (sin * localHalf.x + cos * localHalf.z) * scale;
        const hy = localHalf.y * scale;

        // Keep the prop inside the room.
        const margin = 0.12;
        const maxX = room.size.x / 2 - hx - margin;
        const maxZ = room.size.z / 2 - hz - margin;
        let ox = blueprint.x;
        let oz = blueprint.z;
        if (maxX < 0 || maxZ < 0) {
          drops.oversized++;
          continue;
        }
        ox = Math.max(-maxX, Math.min(maxX, ox));
        oz = Math.max(-maxZ, Math.min(maxZ, oz));

        const px = room.pos.x + ox;
        const pz = room.pos.z + oz;
        const py = room.baseY + (blueprint.y ?? 0);

        // Do not block a doorway.
        //
        // Only the furniture that stands in the way is kept out of the
        // opening: a shoe by the door is what a shoe by the door looks
        // like, and it neither collides nor blocks the way through.
        if (model.collide && !model.throwable) {
          let blocked = false;
          for (const door of roomDoors) {
            const dx = px - door.pos.x;
            const dz = pz - door.pos.z;
            // Keep the doorway approach clear so navigation can squeeze through.
            if (dx * dx + dz * dz < (hx + 0.85) * (hx + 0.85)) {
              blocked = true;
              break;
            }
          }
          if (blocked) {
            drops.doorway++;
            continue;
          }
        }

        // Do not overlap other furniture.
        //
        // The overlap is judged in three dimensions: a plate lying on a
        // table shares the table's patch of floor but not its space, and
        // only the floor of the two things is shared.
        const minX = px - hx;
        const maxXw = px + hx;
        const minZ = pz - hz;
        const maxZw = pz + hz;
        const minY = py;
        const maxY = py + hy * 2;
        // Floor coverings (rug/runner: collide=false, top at 0.04-0.08 m)
        // lie UNDER furniture, they do not claim its space: a coffee table
        // or armchair standing on a rug is the room working as designed.
        // Before this, the rug placed first claimed the centre and every
        // living room lost its coffee_table + armchair (dressing audit).
        const floorCovering = !model.collide && !model.throwable && maxY <= 0.09;
        let overlap = false;
        if (!floorCovering) {
          for (const other of taken) {
            if (
              minX >= other.maxX + 0.04 ||
              maxXw <= other.minX - 0.04 ||
              minZ >= other.maxZ + 0.04 ||
              maxZw <= other.minZ - 0.04
            )
              continue;
            if (minY >= other.maxY - 0.01 || maxY <= other.minY + 0.01) continue;
            overlap = true;
            break;
          }
        }
        if (overlap) {
          drops.overlap++;
          continue;
        }
        if (!floorCovering) {
          taken.push({ minX, maxX: maxXw, minZ, maxZ: maxZw, minY, maxY });
        }

        const id = `${key}-p${props.length}`;

        // Geometry.
        if (model.throwable) {
          // A throwable keeps its own object, so the ghost can pick it up and
          // throw it across the room. Merged into the furniture it would be
          // part of the room and could never move.
          geo.addLoose({
            name: 'prop:' + id,
            parts: model.parts.map((part) => ({
              slot: part.slot,
              geo: part.geo.clone(),
              color: part.color,
            })),
            position: new THREE.Vector3(px, py, pz),
            rotY: blueprint.rotY,
            scale,
          });
        } else {
          const matrix = new THREE.Matrix4().compose(
            new THREE.Vector3(px, py, pz),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, blueprint.rotY, 0)),
            new THREE.Vector3(scale, scale, scale),
          );
          for (const part of model.parts) {
            const clone = part.geo.clone();
            clone.applyMatrix4(matrix);
            geo.add(part.slot, clone, part.color);
          }
        }
        const instance: PropInstance = {
          id,
          kind: blueprint.kind,
          pos: { x: px, y: py, z: pz },
          rotY: blueprint.rotY,
          scale,
          throwable: model.throwable,
          movable: model.movable,
        };
        if (model.light) instance.light = { ...model.light };
        props.push(instance);

        // A throwable is small and it moves, so it neither collides nor
        // blocks: it would leave a collider standing where it used to be.
        if (model.collide && !model.throwable) {
          geo.addCollider({
            pos: { x: px, y: py + hy, z: pz },
            half: { x: hx, y: hy, z: hz },
            rotY: blueprint.rotY,
            surface: propSurface(blueprint.kind),
          });
          blockers.push({ minX, maxX: maxXw, minZ, maxZ: maxZw, floor: room.floor });
        }
      }
    }
  }

  // The ghost's ball.
  //
  // The ghost pushes a ball around the house and the orb follows it, and the
  // camera has to be able to photograph that orb: so every house has one ball
  // in it, whatever its rooms happen to be furnished with. Without it there
  // was nothing for the camera to find in most of the buildings.
  const ground = plan.floors[0];
  if (ground && ground.rooms.length > 0) {
    const ballModel = buildProp('ball');
    const room = ground.rooms[Math.floor(rng.next() * ground.rooms.length)];
    if (ballModel && room) {
      const half = ballModel.half;
      const ox = (rng.next() - 0.5) * Math.max(0.2, room.size.x - half.x * 2 - 0.6);
      const oz = (rng.next() - 0.5) * Math.max(0.2, room.size.z - half.z * 2 - 0.6);
      const px = room.pos.x + ox;
      const py = room.baseY;
      const pz = room.pos.z + oz;
      const rotY = rng.next() * Math.PI * 2;
      const id = `${spec.id}-ghost-ball`;
      // A throwable keeps its own object, so the ghost can pick it up and
      // throw it across the room.
      geo.addLoose({
        name: 'prop:' + id,
        parts: ballModel.parts.map((part) => ({
          slot: part.slot,
          geo: part.geo.clone(),
          color: part.color,
        })),
        position: new THREE.Vector3(px, py, pz),
        rotY,
        scale: 1,
      });
      props.push({
        id,
        kind: 'ball',
        pos: { x: px, y: py, z: pz },
        rotY,
        scale: 1,
        throwable: ballModel.throwable,
        movable: ballModel.movable,
      });
    }
  }

  const dropped =
    drops['unknown-kind'] +
    drops.density +
    drops.oversized +
    drops.doorway +
    drops.overlap;
  if (dropped > 0) {
    console.warn(
      `level "${spec.id}": ${dropped} furniture placement(s) dropped — ` +
        `unknown kind ${drops['unknown-kind']}, density ${drops.density}, ` +
        `oversized ${drops.oversized}, doorway ${drops.doorway}, overlap ${drops.overlap}`,
    );
  }

  return { props, blockers, drops };
}

/* ------------------------------------------------------------- lights */

/**
 * A practical fitting: the lamp a room has of its own.
 *
 * The house used to be lit by one budget of eight lamps shared by the whole
 * building, so the first rooms in the list were lit and every other room was
 * a black hole that only a torch could look into. Each room now carries a
 * fitting of its own, and the archetype decides what that fitting is.
 *
 * Every fitting is warm. The cold light in the house is the moon, and the
 * warmth of a lamp in the corner is what tells the player where the room is.
 */
interface Fitting {
  /** What the fitting is, for the log and the inspector. */
  kind: string;
  /** Colour of the light. */
  color: number;
  /** Candela, the way three.js wants a point light. */
  intensity: number;
  /** Metres the light reaches before it is cut off. */
  distance: number;
  /** Falloff exponent: 1.6 reaches across a room, 2 falls off like a real bulb. */
  decay: number;
  /** Height of the fitting above the room floor. */
  height: number;
}

/**
 * A warm pendant over the table: the fitting a house has in every main room.
 *
 * Seven and a half candela at a steeper decay puts a warm pool under
 * the lamp with dark falling off toward the corners, so the room reads
 * before the torch comes out but is never flat.
 */
const PENDANT: Fitting = {
  kind: 'pendant',
  color: 0xffd9a0,
  intensity: 7.5,
  distance: 9,
  decay: 1.6,
  height: 2.25,
};

/** A small wall light: a bathroom has no room for a pendant. */
const SCONCE: Fitting = {
  kind: 'sconce',
  color: 0xffc98a,
  intensity: 4.8,
  distance: 6,
  decay: 1.6,
  height: 1.95,
};

/** A bare bulb on a flex: a garage, a cellar, the working end of the house. */
const BULB: Fitting = {
  kind: 'bulb',
  color: 0xffc27a,
  intensity: 6.5,
  distance: 8.5,
  decay: 1.55,
  height: 2.3,
};

/** A hurricane lantern: the rooms that are really outdoors. */
const LANTERN: Fitting = {
  kind: 'lantern',
  color: 0xff9a4d,
  intensity: 4.4,
  distance: 7.5,
  decay: 1.65,
  height: 1.7,
};

/**
 * The fitting a room archetype carries when it has no lamp of its own.
 *
 * A room that already has a ceiling lamp prop is lit by that lamp, so this
 * table only decides the rooms the furniture did not furnish.
 */
const FITTINGS: Record<string, Fitting> = {
  // A pendant in the rooms a house lives in.
  foyer: PENDANT,
  hallway: PENDANT,
  stairwell: PENDANT,
  living_room: PENDANT,
  kitchen: PENDANT,
  dining_room: PENDANT,
  bedroom: PENDANT,
  master_bedroom: PENDANT,
  library: PENDANT,
  study: PENDANT,
  hobby_room: PENDANT,
  work_room: PENDANT,
  reception: PENDANT,
  dormitory: PENDANT,
  day_room: PENDANT,
  ward: PENDANT,
  cabin: PENDANT,
  nurse_station: PENDANT,
  principal_office: PENDANT,
  guard_office: PENDANT,
  warden_office: PENDANT,
  security_office: PENDANT,
  visitation_room: PENDANT,
  operating_room: PENDANT,
  morgue: PENDANT,
  classroom: PENDANT,
  science_lab: PENDANT,
  gym: PENDANT,
  cafeteria: PENDANT,
  locker_room: PENDANT,
  cell_block: PENDANT,
  infirmary: PENDANT,
  courtyard: PENDANT,
  // A wall light where a house keeps its light low.
  bathroom: SCONCE,
  pantry: SCONCE,
  utility_room: SCONCE,
  laundry_room: SCONCE,
  cell: SCONCE,
  // A bare bulb over the working rooms.
  garage: BULB,
  basement: BULB,
  attic: BULB,
  greenhouse: BULB,
  chicken_coop: BULB,
  hayloft: BULB,
  stable: BULB,
  // A lantern outdoors.
  yard: LANTERN,
  barn: LANTERN,
  campsite: LANTERN,
  campfire: LANTERN,
  tent: LANTERN,
  path: LANTERN,
};

/**
 * The ceiling lamp a room already has, if the generator kept one.
 *
 * Its position wins, so the pool of light sits under the fitting the player
 * can see instead of floating in the middle of the room.
 */
function ceilingLampIn(room: PlacedRoom, props: PropInstance[]): PropInstance | null {
  for (const prop of props) {
    if (prop.kind !== 'ceiling_lamp') continue;
    // The lamp has to belong to this storey: rooms on different floors share
    // the same footprint.
    if (prop.pos.y < room.baseY + 1.5 || prop.pos.y > room.baseY + 2.8) continue;
    if (prop.pos.x < room.rect.minX || prop.pos.x > room.rect.maxX) continue;
    if (prop.pos.z < room.rect.minZ || prop.pos.z > room.rect.maxZ) continue;
    return prop;
  }
  return null;
}

function buildLightRig(
  plan: BuildingPlan,
  group: THREE.Group,
  rng: Rng,
  spec: MapSpec,
  props: PropInstance[],
): { lights: LightInstance[]; practicals: LightInstance[] } {
  const lights: LightInstance[] = [];
  // The light of the place: every fitting in the building is the colour of
  // the building, so a hospital reads cold and a camp reads like a fire.
  const mood = MOODS[spec.buildingStyle];
  // The fitting in every room, kept apart from the rig the ghost's rules
  // read. See LevelData.practicals.
  const practicals: LightInstance[] = [];
  const centre = {
    x: (plan.bounds.min.x + plan.bounds.max.x) / 2,
    z: (plan.bounds.min.z + plan.bounds.max.z) / 2,
  };
  const span = Math.max(
    plan.bounds.max.x - plan.bounds.min.x,
    plan.bounds.max.z - plan.bounds.min.z,
  );

  // Ambient fill.
  const hemi = new THREE.HemisphereLight(
    spec.lighting.ambientColor,
    0x0a0c10,
    spec.lighting.ambientIntensity,
  );
  hemi.name = 'level:hemi';
  hemi.position.set(centre.x, 6, centre.z);
  group.add(hemi);

  // Moonlight.
  const moon = new THREE.DirectionalLight(0xa8c0e6, spec.lighting.moonIntensity);
  moon.name = 'level:moon';
  // Authored intensity remembered for RenderSystem.setTorchLit grading.
  moon.userData.authoredIntensity = spec.lighting.moonIntensity;
  moon.position.set(centre.x + span * 0.4, span * 1.1, centre.z - span * 0.9);
  moon.target.position.set(centre.x, 0, centre.z);
  // The moon casts a shadow map (CTO round: shadowless moonlight flooded
  // interiors — torch-off mean luma 30/255 vs the <=12 gate, CI
  // 51742211481). Level load keeps castShadow only on structure (walls,
  // ceilings, door leaves: level-build.ts), so the map contains the
  // building shell, not furniture or avatars. Soft radius + 0.32 shadow
  // intensity keep window bands moon-shaped, not blades (below).
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.left = -span * 0.8;
  moon.shadow.camera.right = span * 0.8;
  moon.shadow.camera.top = span * 0.8;
  moon.shadow.camera.bottom = -span * 0.8;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = span * 4;
  moon.shadow.bias = -0.0009;
  moon.shadow.normalBias = 0.06;
  // The moon's shadows are shapes, not cuts. At full strength every window
  // frame threw a hard black band across the room, which read as a fault in
  // the picture rather than as moonlight.
  moon.shadow.intensity = 0.32;
  // The moonlight through a window frame is a soft band, not a blade.
  moon.shadow.radius = 3;
  group.add(moon);
  group.add(moon.target);
  lights.push({
    pos: { x: centre.x, y: span, z: centre.z },
    color: 0xa8c0e6,
    intensity: spec.lighting.moonIntensity,
    distance: 0,
  });

  // Every room carries a fitting of its own: one point light per room, and
  // no room without one. The light count in the scene is therefore bounded by
  // the room count, and the renderer only ever shades the handful of them
  // nearest the camera (main.ts keeps that count constant).
  for (const floor of plan.floors) {
    for (const room of floor.rooms) {
      const lamp = ceilingLampIn(room, props);
      // A room that already has a ceiling lamp is lit by that lamp; the rest
      // get the fitting their archetype calls for.
      const fitting = lamp !== null ? PENDANT : (FITTINGS[room.type] ?? PENDANT);
      const light = new THREE.PointLight(
        mood.fitting,
        fitting.intensity,
        fitting.distance,
        fitting.decay,
      );
      light.name = `level:practical:${room.id}`;
      light.position.set(
        lamp !== null ? lamp.pos.x : room.pos.x,
        lamp !== null ? lamp.pos.y : room.baseY + fitting.height,
        lamp !== null ? lamp.pos.z : room.pos.z,
      );
      light.userData.baseIntensity = fitting.intensity;
      light.userData.fitting = fitting.kind;
      group.add(light);
      practicals.push({
        pos: { x: light.position.x, y: light.position.y, z: light.position.z },
        color: mood.fitting,
        intensity: fitting.intensity,
        distance: fitting.distance,
      });
    }
  }

  // The lights the ghost's rules know about: a flame burning in a room, the
  // television's glow, the shafts of moonlight through the windows.
  //
  // The room fittings are not in this list. A ghost that cannot move in the
  // light would never move if every room counted as lit, and the Onryo would
  // never hunt.
  for (const prop of props) {
    if (!prop.light) continue;
    if (prop.kind === 'ceiling_lamp') continue;
    lights.push({
      pos: { x: prop.pos.x, y: prop.pos.y, z: prop.pos.z },
      color: prop.light.color,
      intensity: prop.light.intensity,
      distance: prop.light.distance,
      flame: prop.kind === 'candle',
    });
  }

  // A flickering fluorescent in one room.
  const flickerRoom =
    plan.floors[0]?.rooms[Math.min(1, (plan.floors[0]?.rooms.length ?? 1) - 1)];
  if (flickerRoom) {
    const tube = new THREE.BoxGeometry(1.2, 0.06, 0.16);
    tube.translate(
      flickerRoom.pos.x,
      flickerRoom.baseY + WALL_HEIGHT - 0.12,
      flickerRoom.pos.z,
    );
    const tubeMesh = new THREE.Mesh(
      tube,
      new THREE.MeshBasicMaterial({ color: 0xdfe6ee }),
    );
    tubeMesh.name = 'level:fluorescent';
    group.add(tubeMesh);

    const flicker = new THREE.PointLight(0xd8e4f0, 2.2, 6.5, 1.6);
    flicker.name = 'level:flicker';
    flicker.userData.authoredIntensity = 2.2;
    flicker.position.set(
      flickerRoom.pos.x,
      flickerRoom.baseY + WALL_HEIGHT - 0.25,
      flickerRoom.pos.z,
    );
    flicker.userData.baseIntensity = 2.2;
    flicker.userData.flickerRate = spec.lighting.flickerRate || 6;
    group.add(flicker);
    lights.push({
      pos: {
        x: flickerRoom.pos.x,
        y: flickerRoom.baseY + WALL_HEIGHT - 0.25,
        z: flickerRoom.pos.z,
      },
      color: 0xd8e4f0,
      intensity: 2.2,
      distance: 6.5,
      flicker: true,
    });
  }

  // Emissive TV glow.
  const tv = props.find((p) => p.kind === 'television');
  if (tv) {
    const glow = new THREE.PointLight(0x7fb0e6, 1.6, 4.6, 2);
    glow.name = 'level:tv';
    glow.userData.authoredIntensity = 1.6;
    glow.position.set(tv.pos.x, tv.pos.y + 0.6, tv.pos.z);
    group.add(glow);
    lights.push({
      pos: { x: tv.pos.x, y: tv.pos.y + 0.6, z: tv.pos.z },
      color: 0x7fb0e6,
      intensity: 1.6,
      distance: 4.6,
    });
  }

  // Moon shafts through the windows.
  const windowRuns = plan.walls.filter((run) =>
    run.openings.some((o) => o.kind === 'window'),
  );
  const shafts = Math.min(3, windowRuns.length);
  for (let i = 0; i < shafts; i++) {
    const run = windowRuns[Math.floor((i / Math.max(1, shafts)) * windowRuns.length)];
    const opening = run.openings.find((o) => o.kind === 'window');
    if (!opening) continue;
    const along = run.start + opening.offset;
    const x = run.axis === 'x' ? along : run.fixed;
    const z = run.axis === 'x' ? run.fixed : along;
    const inward = run.axis === 'x' ? 0 : Math.sign(centre.x - x) || 1;
    const inwardZ = run.axis === 'x' ? Math.sign(centre.z - z) || 1 : 0;
    const beam = new THREE.SpotLight(0x9fb8e0, 1.6, 15, 0.7, 0.75, 1.2);
    beam.name = `level:moonbeam:${i}`;
    // Stamped so setTorchLit grading reaches it (unstamped lights are
    // skipped by the grader and stay at full strength torch-off).
    beam.userData.authoredIntensity = 1.6;
    beam.position.set(
      x + inward * 0.9,
      run.baseY + opening.sill + opening.height,
      z + inwardZ * 0.9,
    );
    beam.target.position.set(x + inward * 4, run.baseY - 1.5, z + inwardZ * 4);
    group.add(beam);
    group.add(beam.target);
    lights.push({
      pos: { x: beam.position.x, y: beam.position.y, z: beam.position.z },
      color: 0x9fb8e0,
      intensity: 1.6,
      distance: 15,
    });
  }

  void rng;
  return { lights, practicals };
}

/* ------------------------------------------------------------ generator */

/**
 * The seed the menu's building is built from.
 *
 * The menu shows a building as a preview of a place. It is not the night:
 * a contract is played in the building its own seed names.
 */
export const MENU_LEVEL_SEED = 20251214;

/** Builds a complete, playable level from a map spec and a seed. */
export function generateLevel(spec: MapSpec, seed: number): LevelData {
  const rng = new Rng((hashSeed(spec.id) ^ (seed >>> 0)) >>> 0);
  const lib = createMaterialLibrary();
  const group = new THREE.Group();
  group.name = 'level';
  const geo = new GeoBuilder();

  const plan = planBuilding(spec, rng);

  // Per-room colour variation keeps the interior from looking like one flat box.
  for (const floor of plan.floors) {
    for (const room of floor.rooms) {
      const warm = rng.float(-1, 1);
      const cool = rng.float(-1, 1);
      room.tint = new THREE.Color(
        1 + warm * 0.05 + cool * 0.02,
        1 + warm * 0.035,
        1 - warm * 0.03 + cool * 0.045,
      ).getHex();
    }
  }

  // The colour of the room itself, before the palette of the place is
  // multiplied into it.
  const roomTintOf = (floorIndex: number, roomIndex: number): THREE.Color => {
    const room = plan.floors[floorIndex]?.rooms[roomIndex];
    return new THREE.Color(room ? room.tint : 0xffffff);
  };

  const palette = paletteOf(spec);
  const mood = MOODS[spec.buildingStyle];
  const corridorSurface: SurfaceKind = CONCRETE_STYLES.has(spec.buildingStyle)
    ? 'concrete'
    : 'wood';
  buildShell(plan, geo, corridorSurface, palette, roomTintOf);

  // Staircases.
  const stairData: Array<{
    plan: BuildingPlan['stairs'][number];
    bottom: Vec3;
    top: Vec3;
    flight: Vec3[];
  }> = [];
  for (const stair of plan.stairs) {
    const built = buildStaircase(geo, stair, rng);
    stairData.push({
      plan: stair,
      bottom: built.bottom,
      top: built.top,
      flight: built.flight,
    });
  }

  // Doors and windows.
  const doors: DoorDef[] = [];
  // Every leaf of a size goes into one instanced mesh. A mesh per door put
  // bleasdale at 234 draw calls against a budget of 200: the walls do not
  // occlude, so 41 doors sat inside the camera's frustum at once. Instances
  // keep the building's doors at one draw call and still swing on their own.
  const doorLeaves = new Map<
    THREE.BufferGeometry,
    { doors: DoorDef[]; matrices: THREE.Matrix4[] }
  >();
  let doorIndex = 0;
  // Round-14 curtains: the finished curtain model (props.ts) hung on the
  // room side of eligible windows, one per room. Merged into the
  // existing fabric/metal buckets (+0 draw calls); uncapped placement
  // would blow the worst-map triangle budget on brownstone.
  const curtainModel = buildProp('curtain');
  const curtainedRooms = new Set<string>();
  for (const run of plan.walls) {
    for (const opening of run.openings) {
      const placement = toPlacement(
        run.axis,
        run.fixed,
        run.start,
        run.baseY,
        opening,
        `${spec.id}-door-${doorIndex}`,
      );
      if (opening.kind === 'window') {
        buildWindow(geo, placement, mood.view, opening.outward ?? { x: 0, z: 1 });
        if (curtainModel && run.roomIndex >= 0) {
          const roomKey = `${run.floor}:${run.roomIndex}`;
          const owner = plan.floors[run.floor]?.rooms[run.roomIndex];
          const along = run.start + opening.offset;
          const lo = run.axis === 'x' ? owner?.rect.minX : owner?.rect.minZ;
          const hi = run.axis === 'x' ? owner?.rect.maxX : owner?.rect.maxZ;
          const cornerClear =
            lo !== undefined && hi !== undefined
              ? Math.min(along - lo, hi - along) >= WALL_THICKNESS / 2 + 0.96
              : false;
          if (!curtainedRooms.has(roomKey) && cornerClear) {
            curtainedRooms.add(roomKey);
            const outward = opening.outward ?? { x: 0, z: 1 };
            const nx = Math.sin(placement.rotY);
            const nz = Math.cos(placement.rotY);
            const inside = outward.x * nx + outward.z * nz >= 0 ? -1 : 1;
            const off = inside * (WALL_THICKNESS / 2 + 0.06);
            const matrix = new THREE.Matrix4().compose(
              new THREE.Vector3(
                placement.centre.x + nx * off,
                run.baseY,
                placement.centre.z + nz * off,
              ),
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(0, placement.rotY, 0),
              ),
              new THREE.Vector3(1, 1, 1),
            );
            for (const part of curtainModel.parts) {
              const clone = part.geo.clone();
              clone.applyMatrix4(matrix);
              geo.add(part.slot, clone, part.color);
            }
          }
        }
        continue;
      }
      const built = buildDoor(geo, placement, rng);
      doors.push(built.door);
      let bucket = doorLeaves.get(built.leaf);
      if (!bucket) {
        bucket = { doors: [], matrices: [] };
        doorLeaves.set(built.leaf, bucket);
      }
      bucket.doors.push(built.door);
      bucket.matrices.push(built.leafMatrix);
      doorIndex++;
    }
  }

  // Every doorway is recorded against both spaces it separates so that the
  // furniture in the room keeps clear of the opening.
  const roomOfCell = new Map<string, number>();
  for (const floor of plan.floors) {
    for (let r = 0; r < floor.rooms.length; r++) {
      for (let i = 0; i < floor.cells.length; i++) {
        if (floor.cells[i] === 1 && floor.space[i] === floor.roomSpace[r]) {
          roomOfCell.set(`${floor.floor}:${i}`, r);
        }
      }
    }
  }
  const doorwayMarks: Array<{ floor: number; roomIndex: number; pos: Vec3 }> = [];
  for (const edge of plan.doorways) {
    const pos: Vec3 =
      edge.axis === 'x'
        ? { x: edge.along, y: 0, z: edge.fixed }
        : { x: edge.fixed, y: 0, z: edge.along };
    for (const cell of [edge.a, edge.b]) {
      if (cell < 0) continue;
      const roomIndex = roomOfCell.get(`${edge.floor}:${cell}`);
      if (roomIndex === undefined) continue;
      doorwayMarks.push({ floor: edge.floor, roomIndex, pos });
    }
  }

  // Furniture.
  const { props, blockers, drops } = buildProps(
    plan,
    geo,
    rng,
    spec,
    seed,
    doorwayMarks,
  );

  // The van sits outside the front door: the room whose wall reaches
  // furthest towards the -Z edge, and the door that is cut in that wall.
  const ground = plan.floors[0];
  let entrance: PlacedRoom | undefined = ground?.rooms[0];
  for (const room of ground?.rooms ?? []) {
    if (!entrance || room.rect.minZ < entrance.rect.minZ) entrance = room;
  }
  const vanSpawn: Vec3 = entrance
    ? { x: entrance.pos.x, y: 0, z: entrance.rect.minZ - 3.4 }
    : {
        x: (plan.bounds.min.x + plan.bounds.max.x) / 2,
        y: 0,
        z: plan.bounds.min.z - 4,
      };
  // The investigator's van parks where the crew spawns, nose pointed away
  // from the entrance room, grounded on the ground floor's exterior level.
  // Where a corridor wraps past the entrance, the first spot's footprint
  // lands on building space and the van mesh would clip the wall: step the
  // spawn itself outward (spawns and payout delivery all read vanSpawn, so
  // they move together) until the footprint is clear of the building.
  // Only if it still cannot clear does the van get a collider/nav blocker.
  const groundY = ground?.baseY ?? vanSpawn.y;
  const vanHalfX = VAN_SIZE.width / 2;
  const vanHalfZ = VAN_SIZE.length / 2;
  let vanYaw = entrance
    ? Math.atan2(-(vanSpawn.x - entrance.pos.x), -(vanSpawn.z - entrance.pos.z))
    : 0;
  if (ground !== undefined) {
    for (let step = 0; step < 12; step++) {
      if (
        !footprintHitsFloor(vanSpawn.x, vanSpawn.z, vanYaw, vanHalfX, vanHalfZ, ground)
      ) {
        break;
      }
      vanSpawn.z -= 0.5;
      vanYaw = entrance
        ? Math.atan2(-(vanSpawn.x - entrance.pos.x), -(vanSpawn.z - entrance.pos.z))
        : 0;
    }
  }
  const spawnPoints: Vec3[] = [
    { x: vanSpawn.x - 0.8, y: 0, z: vanSpawn.z },
    { x: vanSpawn.x + 0.8, y: 0, z: vanSpawn.z },
    { x: vanSpawn.x, y: 0, z: vanSpawn.z - 0.7 },
    { x: vanSpawn.x, y: 0, z: vanSpawn.z + 0.7 },
  ];
  const vanOnBuilding =
    ground !== undefined &&
    footprintHitsFloor(vanSpawn.x, vanSpawn.z, vanYaw, vanHalfX, vanHalfZ, ground);
  if (vanOnBuilding) {
    geo.addCollider({
      pos: { x: vanSpawn.x, y: groundY + VAN_SIZE.height / 2, z: vanSpawn.z },
      half: { x: vanHalfX, y: VAN_SIZE.height / 2, z: vanHalfZ },
      rotY: vanYaw,
      surface: 'metal',
    });
    const c = Math.abs(Math.cos(vanYaw));
    const s = Math.abs(Math.sin(vanYaw));
    const hx = c * vanHalfX + s * vanHalfZ;
    const hz = s * vanHalfX + c * vanHalfZ;
    blockers.push({
      minX: vanSpawn.x - hx,
      maxX: vanSpawn.x + hx,
      minZ: vanSpawn.z - hz,
      maxZ: vanSpawn.z + hz,
      floor: ground.floor,
    });
  }
  const van = createVanMesh(lib);
  van.position.set(vanSpawn.x, groundY, vanSpawn.z);
  van.rotation.y = vanYaw;
  group.add(van);

  // The grounds the van and the windows look out on: ground ring, path from
  // the van to the front door, fence, bare trees, bushes and a neighbour with
  // one lit window. Its own seeded RNG leaves the building layout untouched.
  // The front door is cut in the entrance room's -Z wall. Only a door on that
  // wall counts; the room's other doors are interior doorways to neighbours.
  let entranceDoor: DoorDef | undefined;
  if (entrance) {
    let bestDx = Infinity;
    for (const d of doors) {
      if (Math.abs(d.pos.y - entrance.baseY) > 0.5) continue;
      if (Math.abs(d.pos.z - entrance.rect.minZ) > 0.25) continue;
      if (d.pos.x < entrance.rect.minX || d.pos.x > entrance.rect.maxX) continue;
      const dx = Math.abs(d.pos.x - entrance.pos.x);
      if (dx >= bestDx) continue;
      bestDx = dx;
      entranceDoor = d;
    }
  }
  // The grounds follow the ground floor's footprint: upper rooms can overhang
  // or stop short, and the path, ring and fence belong to the ground floor.
  let groundBounds = {
    min: { x: plan.bounds.min.x, y: 0, z: plan.bounds.min.z },
    max: { x: plan.bounds.max.x, y: 0, z: plan.bounds.max.z },
  };
  if (ground && ground.rooms.length > 0) {
    let gMinX = Infinity;
    let gMinZ = Infinity;
    let gMaxX = -Infinity;
    let gMaxZ = -Infinity;
    for (const room of ground.rooms) {
      gMinX = Math.min(gMinX, room.rect.minX);
      gMinZ = Math.min(gMinZ, room.rect.minZ);
      gMaxX = Math.max(gMaxX, room.rect.maxX);
      gMaxZ = Math.max(gMaxZ, room.rect.maxZ);
    }
    groundBounds = {
      min: {
        x: gMinX - WALL_THICKNESS,
        y: 0,
        z: gMinZ - WALL_THICKNESS,
      },
      max: {
        x: gMaxX + WALL_THICKNESS,
        y: 0,
        z: gMaxZ + WALL_THICKNESS,
      },
    };
  }
  const exterior = createExterior({
    mapId: spec.id,
    seed,
    bounds: groundBounds,
    baseY: groundY,
    vanSpawn,
    entrance,
    door: entranceDoor?.pos,
    floor: ground,
    lib,
  });
  group.add(exterior.group);

  // Light rig.
  const { lights, practicals } = buildLightRig(plan, group, rng, spec, props);

  // Navigation grid. Furniture already keeps clear of every doorway through
  // buildProps, so a chest of drawers can never seal a room off.
  const nav = buildNavGrid({
    plan,
    blockers,
    stairs: stairData,
  });
  // The navigation grid of every floor, so the floor plan can draw the
  // corridors upstairs as well as down.
  const navFloors = plan.floors.map((_, f) => getFloorNavGrid(nav, f));

  // Merge geometry into one mesh per material slot.
  geo.build(lib, group);

  // Each leaf is an instance of its shape's mesh: the wall's doors are one
  // draw call, and swingDoor() moves only the instance of the door it is on.
  for (const [shape, bucket] of doorLeaves) {
    const mesh = new THREE.InstancedMesh(
      shape,
      lib.get('door'),
      bucket.matrices.length,
    );
    mesh.name = 'level:doorLeaves';
    for (let i = 0; i < bucket.matrices.length; i++) {
      mesh.setMatrixAt(i, bucket.matrices[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    bucket.doors.forEach((door, i) => attachDoorLeaf(door, mesh, i));
  }

  const atmosphere = {
    fogColor: mood.fog,
    fogDensity: 0.05,
    background: mood.background,
    ambientIntensity: spec.lighting.ambientIntensity,
    ambientColor: spec.lighting.ambientColor,
  };

  return {
    // The building says which night it is, and which map named it.
    seed,
    mapId: spec.id,
    group,
    // The group's meshes borrow these materials, so whoever tears the
    // building down has to dispose them as well as the group.
    materials: lib,
    colliders: geo.colliders,
    nav,
    navFloors,
    // The flights as built, for the floor plan: floors from the shaft
    // plan, landing centres projected to the floor plane.
    stairs: stairData.map((s) => ({
      fromFloor: s.plan.fromFloor,
      toFloor: s.plan.toFloor,
      bottom: { x: s.bottom.x, z: s.bottom.z },
      top: { x: s.top.x, z: s.top.z },
    })),
    spawnPoints,
    vanSpawn,
    props,
    // What the furnishing could not place, so a check can read it from the
    // building instead of from the warning the build printed.
    propDrops: drops,
    doors,
    lights,
    practicals,
    rooms: plan.floors.flatMap((f) => f.rooms),
    bounds: plan.bounds,
    atmosphere,
  };
}

/**
 * Applies the generated level's atmosphere to a scene: exponential fog, a dark
 * background and the ambient fill level. The render system owns the renderer;
 * this only sets the scene-level state the level implies.
 */
export function applyLevelAtmosphere(scene: THREE.Scene, level: LevelData): void {
  scene.fog = new THREE.FogExp2(level.atmosphere.fogColor, level.atmosphere.fogDensity);
  scene.background = new THREE.Color(level.atmosphere.background);
  const hemi = level.group.getObjectByName('level:hemi');
  if (hemi instanceof THREE.HemisphereLight) {
    hemi.intensity = level.atmosphere.ambientIntensity;
    hemi.color.setHex(level.atmosphere.ambientColor);
    // Remembered so RenderSystem.setTorchLit can grade this fill with the
    // torch state (torch off collapses it; see renderer.ts).
    hemi.userData.authoredIntensity = level.atmosphere.ambientIntensity;
  }
}
