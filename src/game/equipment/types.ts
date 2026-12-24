/**
 * Equipment contract. Implemented by src/game/equipment/index.ts.
 */

import type {
  EvidenceId,
  PlayerId,
  ToolId,
  Vec3,
  WorldEventKind,
} from '../../core/types';
import type { TierProfile } from '../rules/tier.js';

/**
 * The reading produced by a tool. Two names are kept in use:
 * `EvidenceReading` is the domain term, `EquipmentReading` the equipment-facing one.
 */
export type EquipmentReading = EvidenceReading;

export interface EvidenceReading {
  evidence: EvidenceId;
  tool: ToolId;
  value: number | string;
  /** Short line shown in the journal, e.g. "EMF reached Level 5". */
  label: string;
  /** True when the reading is a negative (no result). */
  negative?: boolean;
  /**
   * True when the tier made this reading lie.
   *
   * A misleading reading is still shown and still recorded, but the board
   * does not count it: the deduction leaves unreliable readings out, so a
   * reading that lies can never rule the ghost that is in the building out
   * of the contract.
   */
  unreliable?: boolean;
}

export interface EquipmentContext {
  playerId: PlayerId;
  position: Vec3;
  /** Normalised forward vector of the camera. */
  forward: Vec3;
  dt: number;
  time: number;
  /** The ghost's current position, or null when it is not present. */
  ghostPos: Vec3 | null;
  /** Distance from the player to the ghost, or Infinity. */
  ghostDistance: number;
  /** True when the player can see the ghost. */
  ghostVisible: boolean;
  /** True when the player's torch is on. */
  flashlightOn: boolean;
  /**
   * Live evidence signals from the ghost, keyed by evidence id, each in 0..1.
   * e.g. { emf5: 0.8, spiritbox: 0.4 }. A signal of 0 means no reading is possible.
   */
  signals: ReadonlyMap<string, number>;
  /** The player's current sanity, 0..100. */
  sanity: number;
  /**
   * The tier the contract is played on.
   *
   * The tier is the small contract the rules layer shares with the ghost and
   * the equipment, so the equipment does not have to know about the lobby.
   * Absent means the base game: nothing decays, medicine works and every
   * reading tells the truth.
   */
  tier?: TierProfile;
  /**
   * The evidence the ghost in the building leaves behind, when the caller
   * knows it.
   *
   * The ghost publishes every field over a fixed range, so a zero field
   * means either that the ghost is too far or that this ghost leaves no
   * such evidence at all. Only the evidence list tells the two apart, and
   * a tool that reaches past the published range needs it: a ghost that
   * leaves no freezing evidence may not show a freezing thermometer.
   *
   * Absent keeps the published field as the only answer, which is what the
   * game did before.
   */
  ghostEvidence?: readonly EvidenceId[];
  /**
   * True when the camera can actually see the ghost right now.
   *
   * A ghost that cannot be filmed (the Phantom) is not on the camera feed,
   * so the camera has nothing to report. Absent keeps the camera's own
   * distance check, which is what it did before this field existed.
   */
  ghostVisibleToCamera?: boolean;
  /** The player's upgrade levels, keyed by tool id. */
  upgrades?: Record<string, number>;
  /** Restore sanity, e.g. when the player takes a sanity pill. */
  restoreSanity?: (amount: number) => boolean;
  /**
   * Spend one use of a consumable. False when the wallet has none left.
   *
   * The wallet owns the consumables, so a tool that is thrown or raised has to
   * ask before it goes: the equipment refuses the use when the answer is false
   * instead of using something the player never paid for.
   */
  spend?: (tool: ToolId) => boolean;
  /** Is there line of sight to a world point? */
  lineOfSight: (pos: Vec3) => boolean;
  /** Distance to the nearest interactive prop of a kind, or Infinity. */
  distanceToProp: (kind: string) => number;
  /** Nearest interactive prop of a kind. */
  nearestProp: (kind: string) => { id: string; pos: Vec3 } | null;
  /** Random helper, deterministic per match seed. */
  random: () => number;
  /**
   * Emit a world event (footstep, click, static burst...).
   *
   * The kind is a `WorldEventKind`, not a string: a kind that is not in the
   * vocabulary does not compile, so an event can never reach the audio
   * director without a name the director can resolve.
   */
  emit: (event: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }) => void;
  /**
   * Deploy a salt pile at a position. The ghost may find and scatter it.
   * Returns false when there is no salt left. The radius is the floor the pile
   * covers, so the ghost slows over a wider stretch with a better pile.
   */
  deploySalt: (pos: Vec3, radius: number) => boolean;
  /**
   * Burn a smudge at a position, forcing the ghost out. The seconds are how long
   * the stick burns, which is how long the ghost stays blind.
   */
  burnSmudge: (pos: Vec3, seconds: number) => boolean;
  /** Scatter the candle flame (the ghost can extinguish it). */
  extinguishCandle: (pos: Vec3) => void;
}

export interface EquipmentSystem {
  /** Use the currently held tool. Returns the reading, if any. */
  use(tool: ToolId, ctx: EquipmentContext): EvidenceReading | null;
  /** Equip a tool from the inventory. */
  equip(id: ToolId): void;
  /** Move the selection along the loadout, wrapping at the ends. */
  cycleSelection(delta: number): void;
  /** The reach of the raised crucifix, in metres. */
  readonly protectionRadius: number;
  /** True when a raised crucifix protects this position. */
  protectedAt(pos: Vec3): boolean;
  /** Where the crucifix was raised, or null when none is raised. */
  readonly holderPosition: Vec3 | null;
  /** The ghost walked over a pile: the salt is gone. */
  scatterSaltAt(pos: Vec3): void;
  /** The salt piles on the floor, broken ones included until swept. */
  readonly saltPileStates: readonly { pos: Vec3; radius: number; broken: boolean }[];
  /** The smudges burning on the floor, and how long each has left. */
  readonly smudgeStates: readonly { pos: Vec3; radius: number; t: number }[];
  /** Replace the carried loadout, e.g. from what the player bought. */
  setLoadout(items: ToolId[]): void;
  /** Apply the player's upgrade levels to the loadout. */
  setUpgrades(levels: Record<string, number>): void;
  /** Continuous behaviour (EMF needle, spirit box noise, battery drain). */
  tick(dt: number, ctx: EquipmentContext): void;
  readonly carrying: ToolId | null;
  readonly inventory: ToolId[];
  /** Live read-out for the HUD, e.g. { label: 'EMF', value: '3' }. */
  readout(): { label: string; value: string; level?: number } | null;
}
