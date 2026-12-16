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

export interface MatchState {
  phase: Phase;
  seed: number;
  mapId: string;
  difficulty: Difficulty;
  players: Record<string, PlayerInfo>;
  journal: JournalEntry[];
  objective: Objective | null;
  ghostId: GhostId | null;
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
