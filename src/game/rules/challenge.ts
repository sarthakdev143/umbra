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

/** The rules of Challenge mode. */
export const CHALLENGE_RULES: ChallengeRules = {
  permadeath: true,
  fullLoadout: true,
  loadout: TOOL_DEFS.map((tool) => tool.id),
  permanentHunt: true,
  noMedication: true,
  survivalBonus: 0.5,
};

/** True when the given tier is Challenge. */
export function isChallenge(difficulty: Difficulty): boolean {
  return difficulty === 'challenge';
}
