/**
 * Difficulty tiers.
 *
 * The four tiers are data plus one lookup. Every rule that reacts to the chosen
 * difficulty reads the profile, so the lobby dropdown, the ghost brain and the
 * economy all agree on what "Insane" means.
 *
 * The shape follows the real game:
 *  - Easy is forgiving: the ghost is timid, hunts rarely and evidence is honest.
 *  - Medium is the intended experience and is the reference for every constant.
 *  - Insane hunts constantly and quickly, evidence lies and gear breaks faster.
 *  - Challenge sits above Insane and adds permadeath (see ./challenge.ts).
 *
 * Pure data and one pure lookup: no state, no randomness, no side effects, so
 * the whole table can be asserted in a unit test.
 */

import type { Difficulty } from '../../core/types.js';

export interface DifficultyProfile {
  /** The tier this profile describes. */
  difficulty: Difficulty;
  /**
   * Multiplier applied to the ghost's own aggression (GhostDef.aggression).
   * The ghost brain should read `def.aggression * profile.aggression`.
   */
  aggression: number;
  /**
   * Multiplier applied to the ghost's roaming and hunt speed.
   * The brain should read `def.speed * profile.ghostSpeed` for roaming and
   * `CONFIG.ghost.huntSpeed * profile.ghostSpeed` for the hunt.
   */
  ghostSpeed: number;
  /** How often the ghost is allowed to start a hunt, 0..1. */
  huntFrequency: number;
  /**
   * How far above the ghost's own threshold a hunt may trigger, 0..1.
   * The effective threshold is `def.huntSanityThreshold + profile.huntThresholdBonus`,
   * so a bigger bonus lets the ghost hunt while the team is still sane.
   */
  huntThresholdBonus: number;
  /**
   * Multiplier on how often the ghost throws objects and flickers lights.
   * The brain should divide its event interval by this number.
   */
  eventFrequency: number;
  /** Multiplier on how quickly sanity drains near the ghost. */
  sanityDrain: number;
  /** Probability a reading misleads, 0..1 (the real game's harder tiers lie sometimes). */
  evidenceMislead: number;
  /** How quickly consumables are used up, 1 = normal. */
  itemDecay: number;
  /** Multiplier on the money earned. */
  reward: number;
  /** True when a dead player stays dead for the rest of the contract. */
  permadeath: boolean;
  /** True when the team starts with every tool unlocked. */
  fullLoadout: boolean;
  /** Label shown in the lobby. */
  label: string;
  description: string;
}

/**
 * The four tiers, ordered from gentlest to harshest.
 *
 * The reward multipliers match CONFIG.economy.difficultyMultiplier and the
 * multipliers used by payout() in src/game/match.ts, so the lobby, the payout
 * helper and this table never drift apart.
 */
export const DIFFICULTY_PROFILES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    difficulty: 'easy',
    aggression: 0.7,
    ghostSpeed: 0.85,
    huntFrequency: 0.35,
    huntThresholdBonus: 0,
    eventFrequency: 0.6,
    sanityDrain: 0.7,
    evidenceMislead: 0,
    itemDecay: 0.75,
    reward: 0.7,
    permadeath: false,
    fullLoadout: false,
    label: 'Easy',
    description:
      'A forgiving contract. The ghost is timid, hunts rarely, and the evidence always tells the truth.',
  },
  medium: {
    difficulty: 'medium',
    aggression: 1,
    ghostSpeed: 1,
    huntFrequency: 0.6,
    huntThresholdBonus: 0.05,
    eventFrequency: 1,
    sanityDrain: 1,
    evidenceMislead: 0.05,
    itemDecay: 1,
    reward: 1,
    permadeath: false,
    fullLoadout: false,
    label: 'Medium',
    description:
      'The intended experience. The ghost hunts once the team breaks, and the gear lasts about as long as it should.',
  },
  insane: {
    difficulty: 'insane',
    aggression: 1.35,
    ghostSpeed: 1.15,
    huntFrequency: 0.85,
    huntThresholdBonus: 0.1,
    eventFrequency: 1.4,
    sanityDrain: 1.35,
    evidenceMislead: 0.2,
    itemDecay: 1.4,
    reward: 1.6,
    permadeath: false,
    fullLoadout: false,
    label: 'Insane',
    description:
      'The ghost hunts constantly and quickly, the evidence lies, and equipment burns through fast.',
  },
  challenge: {
    difficulty: 'challenge',
    aggression: 1.7,
    ghostSpeed: 1.3,
    huntFrequency: 1,
    huntThresholdBonus: 0.15,
    eventFrequency: 1.8,
    sanityDrain: 1.7,
    evidenceMislead: 0.3,
    itemDecay: 1.8,
    reward: 2.1,
    permadeath: true,
    fullLoadout: true,
    label: 'Challenge',
    description:
      'Permadeath with no safety net. One death ends your contract, and the team starts with the full loadout.',
  },
};

/**
 * The profile of one tier. Always defined: every Difficulty has an entry.
 */
export function getDifficultyProfile(difficulty: Difficulty): DifficultyProfile {
  return DIFFICULTY_PROFILES[difficulty];
}
