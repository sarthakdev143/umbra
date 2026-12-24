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
  PlayerId,
  PlayerInfo,
  Vec3,
} from '../core/types';
import type { FlightSnapshot, LandedTransform } from './props/thrown.js';
import {
  OBJECTIVE_KINDS,
  objectiveIsOffered,
  objectiveRule,
} from './objectives/rules.js';
import type { ObjectiveKind } from './objectives/rules.js';

/**
 * The kinds of contract the lobby offers.
 *
 * The objective table (src/game/objectives/rules.ts) owns the list: it says
 * what each kind is and which tiers offer it. This module used to carry its
 * own copy of the list, its own copy of the pool and its own copy of the
 * labels, so the lobby and the table could say different things about the
 * same contract. Now they are read out of the one table.
 *
 * Two kinds used to live here with no rule at all — 'hunt', whose label
 * promised the ghost's spirit at the van and which was actually finished by
 * taking a photograph, and 'escape', which put nothing in the building and
 * could not be finished in any way. Both are gone from the public type: an
 * objective with no rule is a contract nobody can finish.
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
  /**
   * The object in the world, when the contract has one. `pos` starts as
   * the spawn placement every machine stands the item in; the host then
   * keeps it (and `carrierId`) current as the item is carried, so a host
   * takeover can adopt the carrier instead of stranding the item at its
   * spawn point while another machine still carries it.
   */
  item: { kind: ObjectiveKind; pos: Vec3; carrierId?: PlayerId | null } | null;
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
   * Player id -> the ghost id that player voted for, one vote per player.
   *
   * The host tallies the votes and publishes them with the state, so the
   * debrief shows the team's pick against the ghost that was really there.
   */
  ghostVotes?: Record<string, string>;
  /** Landed thrown-prop transforms by prop id (late-join fidelity). */
  props?: Record<string, LandedTransform>;
  /** Flights in the air at publish time, for a late joiner to resume. */
  flights?: FlightSnapshot[];
  /** Door open states by door id (late-join fidelity, wave 69). */
  doors?: Array<{ id: string; open: boolean }>;
  /**
   * The contract's payout, published by the host.
   *
   * It travels with the state and nowhere else, so a machine is handed the
   * money once: the state is the channel every other part of the match
   * travels on, and a late joiner reads the payout off it like everything
   * else.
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
 * Which objective kinds are legal for a given difficulty.
 *
 * The pool is read out of the objective table, in the table's own order
 * (OBJECTIVE_KINDS in rules.ts — the single ordered list), so the lobby,
 * the generator and the table cannot drift apart: a kind the table takes
 * off a tier is off that tier's pool the same day, and the reading order
 * is the same everywhere it is read.
 */
export function objectivePool(difficulty: Difficulty): ObjectiveKind[] {
  return OBJECTIVE_KINDS.filter((kind) => objectiveIsOffered(kind, difficulty));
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
