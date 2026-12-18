/**
 * Match state: the authoritative description of what is happening right now.
 *
 * The host owns an instance of this and mirrors it to peers through the transport's
 * authoritative-state channel, so a late joiner receives a verified copy.
 */

import type {
  Difficulty,
  EvidenceId,
  GhostId,
  JournalEntry,
  Phase,
  PlayerInfo,
  Vec3,
} from '../core/types';
import { objectiveIsOffered, objectiveRule } from './objectives/rules.js';
import type { ObjectiveKind } from './objectives/rules.js';

/**
 * The kinds of contract the lobby offers.
 *
 * The objective table (src/game/objectives/rules.ts) owns the list: it says
 * what each kind is and which tiers offer it. This module used to carry its
 * own copy of the list, its own copy of the pool and its own copy of the
 * labels, so the lobby and the table could say different things about the
 * same contract. Now they are read out of the one table.
 */
export type { ObjectiveKind };

export interface Objective {
  id: string;
  kind: ObjectiveKind;
  label: string;
  /** Item the player must carry out (bone, urn, relic). */
  itemId?: string;
  state: 'active' | 'done' | 'failed';
  /** Player currently carrying the objective item. */
  carrierId?: string;
}

/**
 * The contract of the night, as the host published it.
 *
 * The host proves the contract, and the contract says where the objective item
 * goes. Every machine has to stand the item in the same place, so the placement
 * travels with the night instead of being worked out again on each machine: a
 * client that works the night out for itself can only hope to agree with the
 * host, and a bone that is in two places is no bone at all.
 *
 * It travels inside the state rather than beside it, so a machine that joins
 * late is told the placement by the same publication that tells it the night.
 */
export interface PublishedContract {
  /** The seed the night was built from. */
  seed: number;
  /** The building the night is played in. */
  mapId: string;
  /** The kind of contract. */
  objective: ObjectiveKind;
  /** The object in the world, when the contract has one. */
  item: { kind: ObjectiveKind; pos: Vec3 } | null;
}

export interface MatchState {
  phase: Phase;
  seed: number;
  mapId: string;
  difficulty: Difficulty;
  players: Record<string, PlayerInfo>;
  journal: JournalEntry[];
  objective: Objective | null;
  ghostId: GhostId | null;
  /**
   * The night's placement, published by the host.
   *
   * Null until the host has proved a contract, and null when it proved none:
   * a machine with no placement places nothing rather than guessing a place.
   */
  contract?: PublishedContract | null;
  money: number;
  startedAt: number;
  endedAt: number;
  /**
   * How the contract ended, once it has ended.
   *
   * The host decides the outcome and publishes it, so every machine in the
   * room reads the same result off the same state.
   */
  outcome?: 'win' | 'loss' | 'abort';
  /** The line the results screen shows under the title. */
  resultReason?: string;
  /**
   * The contract's payout, published by the host.
   *
   * The state carries it as well as the payout message, so a machine that
   * hears one and not the other is still paid exactly once.
   */
  payout?: {
    total: number;
    shares: Record<string, number>;
    contractId: string;
    breakdown?: {
      base: number;
      difficulty: number;
      objective: number;
      ghost: number;
      survival: number;
    };
  };
}

export function emptyMatch(): MatchState {
  return {
    phase: 'lobby',
    seed: 0,
    mapId: '',
    difficulty: 'medium',
    players: {},
    journal: [],
    objective: null,
    ghostId: null,
    contract: null,
    money: 0,
    startedAt: 0,
    endedAt: 0,
    outcome: undefined,
    resultReason: undefined,
  };
}

export class Journal {
  private entries: JournalEntry[] = [];

  add(entry: JournalEntry): boolean {
    const dup = this.entries.some(
      (e) => e.evidence === entry.evidence && e.playerId === entry.playerId,
    );
    if (dup) return false;
    this.entries.push(entry);
    return true;
  }

  has(evidence: EvidenceId): boolean {
    return this.entries.some((e) => e.evidence === evidence);
  }

  list(): JournalEntry[] {
    return this.entries.slice();
  }

  clear(): void {
    this.entries.length = 0;
  }
}

/**
 * The order the lobby lists the contracts in.
 *
 * The table says which kinds a tier offers; this says how they are read
 * out. The relic is in every pool because the table offers it on every
 * tier: it used to be on offer at every tier while it was in no pool at
 * all, so it was on offer and legal nowhere.
 */
const OBJECTIVE_ORDER: readonly ObjectiveKind[] = [
  'identify',
  'bone',
  'urn',
  'relic',
  'photo',
  'smudge',
  'escape',
];

/**
 * Which objective kinds are legal for a given difficulty.
 *
 * The pool is read out of the objective table, so the lobby and the table
 * cannot drift apart: a kind the table takes off a tier is off that tier's
 * pool the same day.
 */
export function objectivePool(difficulty: Difficulty): ObjectiveKind[] {
  return OBJECTIVE_ORDER.filter((kind) => objectiveIsOffered(kind, difficulty));
}

/**
 * The label the lobby shows for each kind.
 *
 * The words come from the objective table, so the lobby cannot promise a
 * contract the table does not describe. The escape contract used to read
 * 'Escape the building' here and 'Find the keys and get out of the
 * building' in the table, and the lobby now says what the table says.
 */
export const OBJECTIVE_LABELS: Record<ObjectiveKind, string> = {
  identify: objectiveRule('identify').label,
  photo: objectiveRule('photo').label,
  smudge: objectiveRule('smudge').label,
  bone: objectiveRule('bone').label,
  urn: objectiveRule('urn').label,
  relic: objectiveRule('relic').label,
  escape: objectiveRule('escape').label,
};
