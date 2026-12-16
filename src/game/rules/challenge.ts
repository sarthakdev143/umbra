/**
 * Challenge mode: the hardest tier and the only one without a safety net.
 *
 * The real game's Challenge mode is a contract where nobody comes back: a dead
 * player stays dead until the contract ends, the team starts with every tool
 * instead of picking a loadout, and there is no medication to undo a bad
 * sanity run.
 *
 * The loadout is derived from the equipment roster (src/game/data/equipment.ts)
 * so it can never drift away from the shop: every tool id the shop sells is in
 * the challenge kit.
 *
 * THE SIX THINGS CHALLENGE CHANGES
 * Challenge is the tier a player is proud of reaching, so it has to be a
 * different night rather than a different name. CHALLENGE_CHANGES below is
 * that list, written down: six things, each with the tier field that carries
 * it and the place in the game that reads it. The inspector checks every one
 * of them against the tier table, so the list cannot rot into a claim.
 */

import type { Difficulty } from '../../core/types.js';
import { TOOL_DEFS } from '../data/equipment.js';

export interface ChallengeRules {
  /** A dead player stays dead for the rest of the contract. */
  permadeath: boolean;
  /** The team starts with every tool unlocked. */
  fullLoadout: boolean;
  /** Tools the team starts with. */
  loadout: string[];
  /** The ghost is permanently enraged. */
  permanentHunt: boolean;
  /** Sanity cannot be restored by medication. */
  noMedication: boolean;
  /** Extra money for surviving, as a fraction of the base reward. */
  survivalBonus: number;
}

/**
 * The tools the Challenge rules take away.
 *
 * The medicine is the one tool the kit leaves out, because a tier that
 * forbids the medicine must not hand the team a pill as well.
 */
export const CHALLENGE_FORBIDDEN_TOOLS: readonly string[] = ['pills'];

/** The rules of Challenge mode. */
export const CHALLENGE_RULES: ChallengeRules = {
  permadeath: true,
  fullLoadout: true,
  loadout: TOOL_DEFS.map((tool) => tool.id),
  permanentHunt: true,
  noMedication: true,
  survivalBonus: 0.5,
};

/**
 * One thing Challenge changes.
 */
export interface ChallengeChange {
  /** Stable id, e.g. 'no-medicine'. */
  readonly id: string;
  /** What changes, in the words the player reads. */
  readonly change: string;
  /** The tier fields that carry the change. */
  readonly fields: readonly string[];
  /** The expression in the game that reads it. */
  readonly readBy: string;
}

/**
 * The six things Challenge changes.
 *
 * This is the list the lobby description is built from and the list the
 * inspector checks: every entry names the tier field that carries it, and the
 * expression in the game that reads that field. A change that is not on this
 * list does not happen.
 */
export const CHALLENGE_CHANGES: readonly ChallengeChange[] = [
  {
    id: 'full-kit',
    change:
      'The team starts with the whole kit - every tool in the shop except the sanity pills.',
    fields: ['startLoadout', 'fullLoadout'],
    readBy: 'G.profile?.startLoadout',
  },
  {
    id: 'no-medicine',
    change: 'The medicine does nothing: a pill restores no sanity at all.',
    fields: ['noMedication'],
    readBy: 'ctx.tier?.noMedication',
  },
  {
    id: 'permadeath',
    change: 'One death ends the investigator for the rest of the contract.',
    fields: ['permadeath'],
    readBy: 'G.profile?.permadeath',
  },
  {
    id: 'permanent-hunt',
    change:
      'The ghost never rests: it can start another hunt as soon as the last one ends.',
    fields: ['permanentHunt', 'huntFrequency'],
    readBy: 'this.def.tier?.permanentHunt',
  },
  {
    id: 'harsher-night',
    change:
      'The ghost is faster and angrier, it hunts sooner, it bleeds the nerve faster, the readings lie three times in ten and the gear burns through almost twice as fast.',
    fields: [
      'aggression',
      'ghostSpeed',
      'huntFrequency',
      'huntThresholdBonus',
      'sanityDrain',
      'eventFrequency',
      'evidenceMislead',
      'itemDecay',
    ],
    readBy: 'profile?.aggression',
  },
  {
    id: 'the-payout',
    change:
      'The night pays more than any other: 2.1x the base award, and half the base award again for a team that comes out whole.',
    fields: ['reward', 'survivalBonus'],
    readBy: 'getDifficultyProfile(difficulty).reward',
  },
];

/** True when the given tier is Challenge. */
export function isChallenge(difficulty: Difficulty): boolean {
  return difficulty === 'challenge';
}
