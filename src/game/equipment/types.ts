/**
 * Equipment contract. Implemented by src/game/equipment/index.ts.
 */

import type { EvidenceId, PlayerId, ToolId, Vec3 } from '../../core/types';

export interface EvidenceReading {
  evidence: EvidenceId;
  tool: ToolId;
  value: number | string;
  /** Short line shown in the journal, e.g. "EMF reached Level 5". */
  label: string;
  /** True when the reading is a negative (no result). */
  negative?: boolean;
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
  /** Is there line of sight to a world point? */
  lineOfSight: (pos: Vec3) => boolean;
  /** Distance to the nearest interactive prop of a kind, or Infinity. */
  distanceToProp: (kind: string) => number;
  /** Nearest interactive prop of a kind. */
  nearestProp: (kind: string) => { id: string; pos: Vec3 } | null;
  /** Random helper, deterministic per match seed. */
  random: () => number;
  /** Emit a world event (footstep, click, static burst...). */
  emit: (event: { kind: string; pos?: Vec3; id?: string; data?: Record<string, unknown> }) => void;
}

export interface EquipmentSystem {
  /** Use the currently held tool. Returns the reading, if any. */
  use(tool: ToolId, ctx: EquipmentContext): EvidenceReading | null;
  /** Equip a tool from the inventory. */
  equip(id: ToolId): void;
  /** Continuous behaviour (EMF needle, spirit box noise, battery drain). */
  tick(dt: number, ctx: EquipmentContext): void;
  readonly carrying: ToolId | null;
  readonly inventory: ToolId[];
  /** Live read-out for the HUD, e.g. { label: 'EMF', value: '3' }. */
  readout(): { label: string; value: string; level?: number } | null;
}
