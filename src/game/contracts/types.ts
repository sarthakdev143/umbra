/**
 * The contract: one night, promised in full.
 *
 * A contract is a promise - this building, this ghost, this tier, this
 * objective, this money - and the pieces of it used to be picked in different
 * places with nothing checking that the promise could be kept. A contract
 * object is that promise in one piece: what the night is, what it is about,
 * what it leaves behind, what it pays, and the four proofs that say it can
 * actually be done.
 *
 * The four proofs are the contract's conscience:
 *
 *   finishable  the objective can be completed in this building
 *   solvable    the evidence names this ghost and no other one
 *   hauntable   the ghost has a room of its own here, or the contract says so
 *   paid        the award is exactly what the rules pay for this night
 *
 * A contract that cannot be shown to be finishable and solvable is not
 * returned by the generator at all: the refusal carries the reason, so the
 * caller can pick another combination or say out loud that there is none.
 */

import type { Difficulty, EvidenceId, ToolId, Vec3 } from '../../core/types.js';
import type { ObjectiveKind } from '../objectives/rules.js';
import type { RewardBreakdown } from '../rules/reward.js';
import type { TierProfile } from '../rules/tier.js';

/** The four things a contract has to be. */
export type ProofId = 'finishable' | 'solvable' | 'hauntable' | 'paid';

/** One proof and what it found. */
export interface ContractProof {
  id: ProofId;
  ok: boolean;
  /** One line saying what was checked and what was found. */
  detail: string;
}

/** The object in the world a delivery contract is about. */
export interface ContractItem {
  kind: ObjectiveKind;
  /** The room the item was placed in. */
  room: string;
  /** Where it was placed. */
  pos: Vec3;
  /** True when an investigator can walk from the door to the item. */
  reachable: boolean;
}

/** A whole contract: one night, promised in full. */
export interface Contract {
  /** A stable name for the night, used by the payout. */
  id: string;
  /** The seed the contract was built from. */
  seed: number;
  /** The seed the building was built from. */
  levelSeed: number;
  /** The map id, e.g. 'tanglewood'. */
  mapId: string;
  /** The map's name, e.g. '6 Tanglewood Drive'. */
  mapName: string;
  /** The tier the night is played on. */
  difficulty: Difficulty;
  /** The tier profile the rules read. */
  tier: TierProfile;
  /** The kind of contract, e.g. 'bone'. */
  objective: ObjectiveKind;
  /** What the lobby calls it. */
  objectiveLabel: string;
  /** The ghost that is in the building. */
  ghostId: string;
  /** The ghost's name. */
  ghostName: string;
  /** The ghost's own difficulty, 1..5. */
  ghostDifficulty: number;
  /** Every reading the ghost leaves, from its roster entry. */
  evidence: EvidenceId[];
  /** The readings that name it on the board. */
  identifying: EvidenceId[];
  /** The readings this building can actually produce for this ghost. */
  obtainable: EvidenceId[];
  /** The tools the team needs to gather the readings this contract needs. */
  requiredTools: ToolId[];
  /** The room the ghost haunts, when the building has one of its rooms. */
  hauntRoom: string | null;
  /** Plain words when the building has none of the ghost's own rooms. */
  hauntNote: string | null;
  /** What the night pays when it is finished. */
  award: RewardBreakdown;
  /** How many investigators are standing at the end of the night. */
  survivors: number;
  /** The object in the world, when the contract has one. */
  item: ContractItem | null;
  /** Plain words about the readings this building cannot produce. */
  readingNote?: string;
  /** The four proofs, in the order they are checked. */
  proofs: ContractProof[];
}

/** Why a contract could not be made. */
export type RefusalCode =
  | 'unknown-map'
  | 'unknown-ghost'
  | 'objective-not-offered'
  | 'no-level'
  | 'item-not-placed'
  | 'item-unreachable'
  | 'reading-not-obtainable'
  | 'board-cannot-name'
  | 'another-ghost-fits'
  | 'award-mismatch'
  | 'no-honest-combination';

/** A refused contract, with the reason in plain words. */
export interface ContractRefusal {
  code: RefusalCode;
  /** The sentence a caller can show. */
  reason: string;
  mapId: string | null;
  difficulty: Difficulty;
  ghostId: string | null;
  objective: ObjectiveKind | null;
}

/**
 * The answer to "give me a contract".
 *
 * Either a contract with its four proofs attached, or a refusal with the
 * reason in plain words. Both carry the combinations that were tried and
 * refused on the way, so a caller can say what the generator turned down.
 */
export type ContractResult =
  | { ok: true; contract: Contract; refused: ContractRefusal[] }
  | { ok: false; refusal: ContractRefusal; refused: ContractRefusal[] };
