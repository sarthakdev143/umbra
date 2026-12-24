/**
 * The difficulty profile refresh, moved out of main.ts.
 *
 * The host hands in a view of the state the refresh reads and writes (the
 * loaded rules module, the chosen tier with its setter, and the profile sink),
 * so this module owns the profile assignment, the tier lookup and the tier
 * adoption from a published room state, and needs nothing back from main.ts.
 *
 * Order matters: adopting a tier from the room writes the tier before the
 * profile is read, and the profile is written before the equipment and the
 * ghost are built. Reordering those leaves a night playing by another tier's
 * numbers.
 */

import type { Difficulty } from '../core/types';

/** The difficulty profile the rules module returns for one tier. */
export interface DifficultyProfileLike {
  aggression: number;
  ghostSpeed: number;
  huntFrequency: number;
  huntThresholdBonus: number;
  eventFrequency: number;
  sanityDrain: number;
  evidenceMislead: number;
  itemDecay: number;
  reward: number;
  permadeath: boolean;
  fullLoadout: boolean;
  /** True when the medicine restores nothing on this tier. */
  noMedication: boolean;
  /** The kit a challenge contract hands out. */
  startLoadout?: string[];
  /** What this tier changes, in the lobby's own words. */
  description?: string;
}

/**
 * The tier numbers the ghost and the equipment share.
 *
 * The rules module owns the table; this is the small contract that reaches
 * the two systems that play by it.
 */
export interface TierProfileLike {
  /** How often the ghost works the world over. */
  eventFrequency: number;
  /** How fast the ghost bleeds the investigators' nerve. */
  sanityDrain: number;
  /** How likely a reading is to mislead the team. */
  evidenceMislead: number;
  /** How quickly consumables are used up. */
  itemDecay: number;
  /** True when the ghost never stops hunting. */
  permanentHunt: boolean;
  /** True when medicine cannot restore the nerve. */
  noMedication: boolean;
}

/** The rules module slice the profile refresh and tier lookup read. */
export interface DifficultyProfileRules {
  getDifficultyProfile(d: string): DifficultyProfileLike;
  /**
   * The tier numbers for a difficulty.
   *
   * Optional because the rules module is loaded at runtime: a build without
   * it plays by the base rules rather than crashing.
   */
  tierFor?(d: string): TierProfileLike;
}

/** The host state and sinks the profile refresh reads or writes. */
export interface DifficultyProfileView {
  /** The loaded rules module, when boot found it. */
  rulesModule(): DifficultyProfileRules | null | undefined;
  /** The tier the room is playing by. */
  difficulty(): Difficulty;
  /** Write the adopted tier before its profile is read. */
  setDifficulty(difficulty: Difficulty): void;
  /** Replace the active profile, or clear it when the rules module is absent. */
  setProfile(profile: DifficultyProfileLike | null): void;
}

/**
 * Re-read the difficulty profile. The rules module is loaded asynchronously, so the
 * profile is refreshed whenever the difficulty changes rather than captured once.
 */
export function applyDifficultyProfile(view: DifficultyProfileView): void {
  try {
    view.setProfile(
      view.rulesModule()?.getDifficultyProfile(view.difficulty()) ?? null,
    );
  } catch (e: unknown) {
    console.warn('[main] difficulty profile unavailable', e);
  }
}

/**
 * The tier the contract is being played on.
 *
 * The rules module owns the table; this is the one place the rest of the
 * game asks for it, so the ghost and the equipment cannot end up on
 * different tiers.
 */
export function currentTier(view: DifficultyProfileView): TierProfileLike | undefined {
  return view.rulesModule()?.tierFor?.(view.difficulty());
}

/**
 * Take the tier the room is playing by from the published state.
 *
 * The host chose it, so the host keeps it: its own state comes back to it,
 * and the tier in that state is the one it chose - but a state that named
 * another tier would be the room handing it one it never agreed to. A client
 * takes the tier the room is playing by, because the ghost runs on the host's
 * tier and a client on another tier would burn its consumables at a different
 * rate and read the rules by different numbers.
 */
export function applySessionDifficulty(
  view: DifficultyProfileView,
  isHost: boolean,
  difficulty: string | undefined,
): void {
  if (
    isHost ||
    !difficulty ||
    difficulty === view.difficulty() ||
    (difficulty !== 'easy' &&
      difficulty !== 'medium' &&
      difficulty !== 'insane' &&
      difficulty !== 'challenge')
  ) {
    return;
  }
  view.setDifficulty(difficulty as Difficulty);
  applyDifficultyProfile(view);
}
