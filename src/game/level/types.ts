/**
 * Level generator types.
 *
 * LevelData is the public contract between the level generator and the rest of the
 * game (render, physics, net, audio, ui). Everything in here is structural data —
 * no behaviour, no three.js objects other than the level group itself.
 */

import type * as THREE from 'three';
import type { Vec3 } from '../../core/types';
import type { MaterialLibrary } from './materials';
import type {
  BoxCollider,
  DoorDef,
  LightInstance,
  NavGrid,
  PropInstance,
} from '../data/schema';

/** Footstep / physics surface tag. Mirrors BoxCollider['surface']. */
export type SurfaceKind =
  'wood' | 'carpet' | 'tile' | 'concrete' | 'gravel' | 'water' | 'metal';

/** Axis-aligned rectangle on the XZ plane, world space. */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A room instance that has been given a footprint and a floor. */
export interface PlacedRoom {
  id: string;
  /** Room archetype id, e.g. 'kitchen'. */
  type: string;
  /** Human readable label, e.g. 'Kitchen'. */
  name: string;
  /** Centre of the room at floor level. */
  pos: Vec3;
  /** Full extents [x, height, z] in metres. */
  size: Vec3;
  /** Zero based floor index. */
  floor: number;
  /** Dominant floor surface of this room. */
  surface: SurfaceKind;
  /** Interior footprint on the floor plane. */
  rect: Rect;
  /** Y of the finished floor surface. */
  baseY: number;
  /** Subtle per-room colour variation (multiplied into wall vertex colours). */
  tint: number;
  /**
   * What the room is for, in a sentence.
   *
   * The archetype says it, and it travels with the room so that the floor
   * plan and the journal can say why the room holds what it holds.
   */
  purpose?: string;
}

/** Atmosphere parameters produced by the generator and applied by the render system. */
export interface LevelAtmosphere {
  fogColor: number;
  fogDensity: number;
  background: number;
  ambientIntensity: number;
  ambientColor: number;
}

/**
 * Why a piece of furniture the archetype asked for is not in the room.
 *
 * A room can lose its defining furniture to any of these, and until the
 * counts were kept nothing said so: the building simply had one fewer table
 * than the room was laid out with.
 */
export type PropDropReason =
  'unknown-kind' | 'density' | 'oversized' | 'doorway' | 'overlap';

/** Everything the game needs to render, collide with and navigate a generated map. */
export interface LevelData {
  /**
   * The seed the night was built from.
   *
   * The building says which night it is, so a building that was built for
   * one seed cannot be passed off as the building of another. Left out by
   * a level that was not built from a seed - a test rig, a room with
   * nothing in it.
   */
  seed?: number;
  /**
   * The map the building was made from, when it was made from one.
   *
   * A level built from a map says so, so the ghost's building is worked
   * out from that rather than from the rooms it happens to share with the
   * other seven maps.
   */
  mapId?: string;
  /** All meshes and lights for the level. */
  group: THREE.Group;
  /**
   * The materials the group was built from.
   *
   * The group's meshes point at them, so removing the group from the scene
   * does not free them: a rebuild has to dispose this library too or the old
   * building's materials and textures stay on the GPU. Left out by a level
   * that was not built by the generator.
   */
  materials?: MaterialLibrary;
  /** Static colliders for the physics engine. */
  colliders: BoxCollider[];
  /** Walkable navigation grid (ground floor). */
  nav: NavGrid;
  /** The walkable navigation grid of every floor, ground floor first. */
  navFloors?: NavGrid[];
  /** Stair flights joining the floors, for the floor plan. */
  stairs?: PlanStair[];
  /** Where players spawn in the van. */
  spawnPoints: Vec3[];
  /** Van anchor position. */
  vanSpawn: Vec3;
  /** Furniture instances. */
  props: PropInstance[];
  /**
   * How many pieces of furniture were dropped while the building was
   * furnished, by reason.
   *
   * The count travels with the building so that a check can read what the
   * generator threw away without reading the log. Left out by a level that
   * was not built by the generator.
   */
  propDrops?: Readonly<Record<PropDropReason, number>>;
  /** Interactive doors. */
  doors: DoorDef[];
  /** Point / spot light rig: the lights the ghost's rules know about. */
  lights: LightInstance[];
  /**
   * The fitting in every room, which is the light the player sees.
   *
   * These are kept apart from the rig on purpose. The rules read a lit room
   * and a flame; the player reads a lamp to stand under. They were the same
   * list once and the rule of the nerve was hung on the old one, so a room
   * that looked lit gave no nerve back.
   */
  practicals: LightInstance[];
  /** Placed rooms. */
  rooms: PlacedRoom[];
  /** World bounds of the building. */
  bounds: { min: Vec3; max: Vec3 };
  /** Fog / ambient settings for applyLevelAtmosphere(). */
  atmosphere: LevelAtmosphere;
}

/* --------------------------------------------------------------- builder types */

/** A gap cut into a wall run (doorway, window or arch). */
export interface OpeningSpec {
  /** Centre of the opening along the wall run, in metres from the run start. */
  offset: number;
  width: number;
  /** Height of the opening sill above the wall base. */
  sill: number;
  height: number;
  kind: 'door' | 'window' | 'arch';
  /**
   * Which way is out of the opening.
   *
   * The world beyond a window is placed on the far side of it, so the view
   * out of the window of a prison is a yard and the view out of the window
   * of a camp is a forest.
   */
  outward?: { x: number; z: number };
}

/**
 * A run of wall. Runs are collinear cell edges merged into a single box so the
 * building reads as continuous plaster rather than a stack of 2 m blocks.
 */
export interface WallRun {
  /** 'x' = the run extends along X, 'z' = the run extends along Z. */
  axis: 'x' | 'z';
  /** Fixed world coordinate of the run centre line (x for 'z' runs, z for 'x' runs). */
  fixed: number;
  /** World start coordinate along the run axis. */
  start: number;
  /** World end coordinate along the run axis. */
  end: number;
  baseY: number;
  height: number;
  thickness: number;
  /** True when the run faces the outside world (gets windows). */
  exterior: boolean;
  /** Space id on the far side, used to keep merges consistent. */
  farSpace: number;
  /** Index of the room that owns the run, -1 for corridors and shafts. */
  roomIndex: number;
  /** Zero based floor index the run belongs to. */
  floor: number;
  openings: OpeningSpec[];
}

/** What kind of thing occupies a cell of the layout grid. */
export const enum CellKind {
  Empty = 0,
  Room = 1,
  Corridor = 2,
  Stair = 3,
}

/** One floor of the building plan. */
export interface FloorPlan {
  /** Zero based floor index. */
  floor: number;
  baseY: number;
  /** Grid dimensions in layout cells. */
  width: number;
  depth: number;
  /** CellKind per cell, row major (z * width + x). */
  cells: Uint8Array;
  /** Space id per cell, -1 when the cell holds no space. */
  space: Int32Array;
  /** Rooms placed on this floor. */
  rooms: PlacedRoom[];
  /** Space id assigned to each room (parallel to `rooms`). */
  roomSpace: number[];
}

/**
 * A built stair flight as the floor plan needs it: the floors it joins
 * and the landing centres on each, projected to the floor plane. Mapped
 * honestly from StairPlan + StairGeometry at generation time.
 */
export interface PlanStair {
  /** Floor the flight starts on. */
  fromFloor: number;
  /** Floor the flight arrives on. */
  toFloor: number;
  /** Lower landing centre, projected to the floor plane. */
  bottom: { x: number; z: number };
  /** Upper landing centre, projected to the floor plane. */
  top: { x: number; z: number };
}

/** A reserved staircase shaft connecting two floors. */
export interface StairPlan {
  /** Layout cell origin. */
  gx: number;
  gz: number;
  /** Shaft size in layout cells. */
  cellsX: number;
  cellsZ: number;
  /** Floor the flight starts on. */
  fromFloor: number;
  /** Floor the flight arrives on. */
  toFloor: number;
}

/** The full building plan produced before any geometry is emitted. */
export interface BuildingPlan {
  floors: FloorPlan[];
  stairs: StairPlan[];
  /** Layout grid size (shared by every floor so shafts line up). */
  width: number;
  depth: number;
  /** Doorway edges: cell pairs that must be cut open. */
  doorways: DoorwayEdge[];
  /** Wall runs with their openings. */
  walls: WallRun[];
  /** World bounds of the building shell. */
  bounds: { min: Vec3; max: Vec3 };
}

/** A cell edge that has to become a doorway. */
export interface DoorwayEdge {
  /** The cell on the room side. */
  a: number;
  /** The cell on the corridor side. */
  b: number;
  /** Floor the doorway belongs to. */
  floor: number;
  /** 'x' = the edge is vertical (walls run along Z), 'z' = horizontal (walls run along X). */
  axis: 'x' | 'z';
  /** World coordinate of the edge. */
  fixed: number;
  /** World coordinate of the edge centre along the edge axis. */
  along: number;
}
