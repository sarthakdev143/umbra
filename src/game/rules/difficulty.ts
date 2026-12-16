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
 * A multiplier is only worth having when the layer that owns the behaviour
 * reads it, so the resolvers at the bottom of this file are the one place each
 * multiplier turns into a number: the ghost brain, the evidence and the
 * equipment all go through them instead of re-deriving the formula.
 *
 * Pure data and one pure lookup: no state, no randomness, no side effects, so
 * the whole table can be asserted in a unit test.
 */

import type { Difficulty } from '../../core/types.js';
import { CHALLENGE_RULES } from './challenge.js';
import { tierProfileOf } from './tier.js';
import type { TierProfile } from './tier.js';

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
  /**
   * Multiplier on the money earned. The payout helper reads this field, so the
   * tier the lobby shows and the tier the contract pays for are the same one.
   */
  reward: number;
  /** True when a dead player stays dead for the rest of the contract. */
  permadeath: boolean;
  /** True when the team starts with every tool unlocked. */
  fullLoadout: boolean;
  /**
   * The tools the team starts the contract with. Empty means "the kit the team
   * already owns": only a tier that hands out the whole roster fills this.
   */
  startLoadout: readonly string[];
  /** True when the ghost never stops hunting. */
  permanentHunt: boolean;
  /** True when sanity cannot be restored by medication. */
  noMedication: boolean;
  /** Label shown in the lobby. */
  label: string;
  description: string;
}

/**
 * The four tiers, ordered from gentlest to harshest.
 *
 * The reward multipliers match CONFIG.economy.difficultyMultiplier and the
 * multipliers used by payout() in src/game/match.ts, and the payout helper
 * reads them from here, so the lobby, the payout and this table cannot drift
 * apart.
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
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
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
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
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
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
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
    // The challenge rules are the source for these: the tier table and
    // ./challenge.ts must not be able to disagree about Challenge.
    permadeath: CHALLENGE_RULES.permadeath,
    fullLoadout: CHALLENGE_RULES.fullLoadout,
    startLoadout: challengeKit(),
    permanentHunt: CHALLENGE_RULES.permanentHunt,
    noMedication: CHALLENGE_RULES.noMedication,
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

/**
 * The tier numbers of a difficulty.
 *
 * This is the small contract the ghost layer and the equipment layer share:
 * neither of them has to know about the lobby or about the whole profile,
 * only about the handful of numbers a tier changes. The numbers come from
 * the table above, so the tier the lobby shows and the tier the game plays
 * by cannot drift apart.
 */
export function tierFor(difficulty: Difficulty): TierProfile {
  return tierProfileOf(getDifficultyProfile(difficulty));
}

/**
 * The kit Challenge hands out: the whole roster, minus the sanity pills.
 *
 * Challenge forbids medication, so the team starts with every tool it needs
 * and no way to undo a bad sanity run.
 */
function challengeKit(): readonly string[] {
  return CHALLENGE_RULES.loadout.filter((id) => id !== 'pills');
}

/**
 * The seconds between two ambient ghost events - a thrown object, a flickering
 * light - on this tier. The tier's event rate shortens the interval, so 1.8
 * means the ghost works the world over 1.8 times as often.
 */
export function ghostEventInterval(tier: TierProfile, baseSeconds: number): number {
  return baseSeconds / Math.max(0.05, tier.eventFrequency);
}

/**
 * The points per second the ghost bleeds the investigators' nerve on this
 * tier. The tier's drain rate scales the ghost's own rate.
 */
export function sanityDrainRate(tier: TierProfile, baseRate: number): number {
  return baseRate * tier.sanityDrain;
}

/**
 * True when a reading lies on this tier.
 *
 * The roll comes from the caller's own random source: the rules layer holds no
 * randomness, so a tier can be asserted in a unit test.
 */
export function readingMisleads(tier: TierProfile, roll: number): boolean {
  return roll < tier.evidenceMislead;
}

/**
 * How long a consumable lasts on this tier, in seconds. The tier's decay rate
 * shortens the burn, so 1.8 means a candle burns 1/1.8 as long.
 */
export function consumableLifetime(tier: TierProfile, seconds: number): number {
  return seconds / Math.max(0.05, tier.itemDecay);
}
