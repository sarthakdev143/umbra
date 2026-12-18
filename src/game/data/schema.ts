/**
 * Canonical schema for all game data and generated level structures.
 * Data modules (ghosts/equipment/evidence/maps) populate these types.
 * The level generator produces LevelData (src/game/level/types.ts) which
 * reuses the structural types declared here.
 */

import type { Vec3, EvidenceId, GhostId, ToolId } from '../../core/types';
import type { TierProfile } from '../rules/tier.js';

/* ------------------------------------------------------------------ evidence */

export interface EvidenceDef {
  id: EvidenceId;
  name: string;
  /** Human-readable hint shown in the journal, e.g. "EMF reached level 5". */
  hint: string;
  /** Primary tool that reveals it. */
  tool: ToolId;
  /** Icon glyph for the HUD/journal. */
  glyph: string;
}

/* -------------------------------------------------------------------- tools */

export interface ToolDef {
  id: ToolId;
  name: string;
  description: string;
  /** Shop price in dollars. 0 means always owned. */
  price: number;
  /** How many of this item a player can carry. */
  maxCarry: number;
  glyph: string;
  /** Uses a rechargeable battery. */
  battery?: boolean;
  /** Consumed when used. */
  consumable?: boolean;
  /** Can be dropped and picked back up in the world. */
  droppable?: boolean;
}

/* ------------------------------------------------------------------- ghosts */

export interface GhostAbilities {
  /** Spirit box never responds. */
  hideFromSpiritBox?: boolean;
  /** Only moves while nobody is looking at it. */
  onlyMovesWhenUnobserved?: boolean;
  /** Can pick up and relocate salt piles. */
  stealsSalt?: boolean;
  /** Mimics player voices through the spirit box. */
  mimicsVoice?: boolean;
  /** Actively drains sanity at range. */
  drainsSanity?: boolean;
  /** Cannot move while the flashlight is on it. */
  cannotMoveInLight?: boolean;
  /** Can teleport short distances when unseen. */
  teleports?: boolean;
}

export interface GhostDef {
  id: GhostId;
  name: string;
  /** The 3-5 evidence types that uniquely identify this ghost. */
  evidence: EvidenceId[];
  /** Roaming speed in m/s. */
  speed: number;
  /** 0..1 tendency to hunt. */
  aggression: number;
  /** Hunts when a target's sanity is at or below this value. */
  huntSanityThreshold: number;
  /**
   * How often the ghost is allowed to come for somebody, 0..1.
   *
   * It comes when the team breaks, and it comes on its own when it has been
   * patient long enough; this is how often it is allowed to do the latter.
   */
  huntFrequency?: number;
  /** 1..5, drives contract payout and bot caution. */
  difficulty: number;
  abilities: GhostAbilities;
  description: string;
  /** Sound ids the audio engine should play for this ghost. */
  sound: { idle: string; hunt: string; event: string };
  /**
   * The voice of this ghost, when the real game gives it one.
   *
   * The Banshee and the Dayan are female only. Every other ghost has both a
   * male and a female version, so they carry no voice of their own here.
   */
  voice?: 'male' | 'female';
  /**
   * The difficulty tier this ghost is hunting under.
   *
   * The tier is stamped onto the def when the contract starts, so a ghost
   * that was built without one (a bare def in a test, a roster entry that
   * was never stamped) plays by the base rules: nothing here has a default
   * other than "the tier does not change this".
   */
  tier?: TierProfile;
}

/* --------------------------------------------------------------------- maps */

export interface RoomRecipe {
  /** Room archetype id, e.g. 'bedroom', 'hallway', 'kitchen', 'foyer'. */
  type: string;
  /** Footprint in metres [x, z]. */
  size: [number, number];
  /** How many of this room to place. */
  count?: number;
  /** Archetype ids this room must connect to. */
  connects?: string[];
}

export interface MapPalette {
  /** Material key (e.g. 'plaster') or a hex colour. */
  wall: string | number;
  floor: string | number;
  ceiling: string | number;
  trim: string | number;
}

export interface MapSpec {
  id: string;
  name: string;
  subtitle: string;
  buildingStyle:
    'mansion' | 'house' | 'school' | 'prison' | 'farm' | 'camp' | 'hospital' | 'asylum';
  rooms: RoomRecipe[];
  floors: number;
  lighting: {
    ambientIntensity: number;
    ambientColor: number;
    moonIntensity: number;
    flickerRate: number;
  };
  /** 0..1 prop density multiplier. */
  propDensity: number;
  /** Ambience track ids the audio engine should use. */
  ambience: string[];
  palette: MapPalette;
  /** Slightly different room ids for the ghost to prefer. */
  activityRooms: string[];
}

/* ----------------------------------------------------------- level structures */

export interface BoxCollider {
  /** Centre position in world space. */
  pos: Vec3;
  /** Half extents in metres. */
  half: Vec3;
  /** Y rotation in radians. */
  rotY: number;
  /** Surface type, drives footstep audio. */
  surface?: 'wood' | 'carpet' | 'tile' | 'concrete' | 'gravel' | 'water' | 'metal';
  /** True when this collider participates in raycasts against the ghost. */
  occludes?: boolean;
}

export interface NavGrid {
  /** Cell size in metres. */
  cell: number;
  /** World position of cell (0,0). */
  origin: Vec3;
  /** Grid dimensions in cells. */
  width: number;
  depth: number;
  /** 1 = walkable, 0 = blocked. Row-major, index = z * width + x. */
  walkable: Uint8Array;
}

export interface PropInstance {
  id: string;
  /** Prop archetype id, e.g. 'sofa', 'table', 'chair', 'bed'. */
  kind: string;
  pos: Vec3;
  rotY: number;
  scale: number;
  /** Physically simulated and can be picked up / thrown. */
  throwable: boolean;
  /** Emits light. */
  light?: { color: number; intensity: number; distance: number; flicker?: boolean };
  /** Ghost can relocate this prop. */
  movable?: boolean;
}

export interface DoorDef {
  id: string;
  pos: Vec3;
  rotY: number;
  width: number;
  height: number;
  open: boolean;
  /**
   * How far the leaf swings when the door is opened, in radians.
   *
   * The leaf is built on a hinge at the door's edge and turned by this angle,
   * so a door the ghost opens has a swing of its own. It is the angle the door
   * is open by when `open` is true, and the angle it opens to when it is not.
   * Left out by a door that was not built by the generator.
   */
  theta?: number;
}

export interface LightInstance {
  pos: Vec3;
  color: number;
  intensity: number;
  distance: number;
  flicker?: boolean;
  /**
   * True for a flame: a candle burning in a room.
   *
   * The ghost's rules know the difference between a flame and a lamp. A ghost
   * that cannot move in the light would never move if every room counted as
   * lit, and a ghost that is held off by fire must be held off by fire and
   * not by a light fitting.
   */
  flame?: boolean;
}
