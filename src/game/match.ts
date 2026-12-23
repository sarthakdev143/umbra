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

/**
 * The objectives a contract can have.
 *
 * Every kind here has a rule behind it in src/game/objectives/rules.ts, and
 * that is what makes the list safe: an objective with no rule is a contract
 * nobody can finish. Two kinds used to live here with no rule at all —
 * 'hunt', whose label promised the ghost's spirit at the van and which was
 * actually finished by taking a photograph, and 'escape', which put nothing
 * in the building and could not be finished in any way.
 */
export type ObjectiveKind = 'identify' | 'photo' | 'smudge' | 'bone' | 'urn' | 'relic';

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

/** Which objective kinds are legal for a given difficulty. */
export function objectivePool(difficulty: Difficulty): ObjectiveKind[] {
  // The relic is in every pool: the lobby was offering it at every tier
  // while it was in no pool at all, so it was on offer and legal nowhere.
  //
  // Every kind in a pool has to be one the game can finish, and the two
  // that used to be here are gone: 'hunt' and 'escape' had no rule behind
  // them, so a player who picked one was in a contract that could never be
  // won and nothing said so. The tiers are otherwise as they were.
  if (difficulty === 'challenge') return ['identify', 'bone', 'urn', 'relic'];
  if (difficulty === 'insane')
    return ['identify', 'bone', 'urn', 'relic', 'photo', 'smudge'];
  return ['identify', 'bone', 'urn', 'relic', 'photo', 'smudge'];
}

export const OBJECTIVE_LABELS: Record<ObjectiveKind, string> = {
  identify: 'Identify the ghost using the evidence board',
  photo: 'Take a photo of the ghost',
  smudge: 'Burn a smudge to force the ghost out',
  bone: 'Find the bone and bring it to the van',
  urn: 'Find the urn and bring it to the van',
  relic: 'Find the relic and bring it to the van',
};
