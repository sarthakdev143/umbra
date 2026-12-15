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

export type ObjectiveKind =
  'identify' | 'photo' | 'smudge' | 'hunt' | 'bone' | 'urn' | 'relic' | 'escape';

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
  if (difficulty === 'challenge') return ['identify', 'bone', 'urn', 'relic'];
  if (difficulty === 'insane')
    return ['identify', 'bone', 'urn', 'relic', 'photo', 'smudge'];
  return ['identify', 'bone', 'urn', 'relic', 'photo', 'smudge', 'hunt', 'escape'];
}

export const OBJECTIVE_LABELS: Record<ObjectiveKind, string> = {
  identify: 'Identify the ghost using the evidence board',
  photo: 'Take a photo of the ghost',
  smudge: 'Burn a smudge to force the ghost out',
  hunt: 'Hunt the ghost and bring its spirit to the van',
  bone: 'Find the bone and bring it to the van',
  urn: 'Find the urn and bring it to the van',
  relic: 'Find the relic and bring it to the van',
  escape: 'Escape the building',
};

/** Contract payout. */
export function payout(
  base: number,
  difficulty: Difficulty,
  objective: ObjectiveKind,
  ghostDifficulty: number,
): number {
  const mult =
    difficulty === 'easy'
      ? 0.7
      : difficulty === 'medium'
        ? 1
        : difficulty === 'insane'
          ? 1.6
          : 2.1;
  const objBonus =
    objective === 'identify'
      ? 1
      : objective === 'bone' || objective === 'urn'
        ? 1.45
        : 1.2;
  return Math.round(base * mult * objBonus * (0.8 + ghostDifficulty * 0.1));
}
