/**
 * Contract payout.
 *
 * The breakdown is the same contract the match layer already pays out, split
 * into readable parts: the base is scaled by the difficulty, then by the
 * objective, then by the ghost's own difficulty rating.
 *
 * The difficulty multiplier is read from the tier profile (./difficulty.ts),
 * which is also what the lobby shows, so the two cannot drift apart.
 *
 * The parts are increments, not factors, so the total is always exactly the
 * sum of the breakdown:
 *
 *   total = base + difficulty + objective + ghost + survival
 *
 * The survival part is the bonus for finishing a contract with the team intact.
 * It scales with how many players are still standing, so a half-wiped team
 * earns a part of the bonus.
 *
 * Pure arithmetic: no state, no randomness, no side effects.
 */

import { CONFIG } from '../../core/config.js';
import type { Difficulty } from '../../core/types.js';
import { OBJECTIVE_RULES } from '../objectives/rules.js';
import type { ObjectiveKind } from '../match.js';
import { CHALLENGE_RULES } from './challenge.js';
import { getDifficultyProfile } from './difficulty.js';

/**
 * The objective kinds a contract can have.
 *
 * They are read from the objectives module rather than written out again
 * here: an objective the game does not know cannot be paid for either, and
 * the rules that finish it are the rules that price it.
 */
export type RewardObjective = ObjectiveKind;

export interface RewardBreakdown {
  /** The base award of the contract. */
  base: number;
  /** What the difficulty tier adds on top of the base. */
  difficulty: number;
  /** What the objective adds on top of the difficulty-scaled base. */
  objective: number;
  /** What the ghost's own difficulty adds on top of the objective. */
  ghost: number;
  /** The bonus for surviving with the team intact. */
  survival: number;
  /** The whole payout: base + difficulty + objective + ghost + survival. */
  total: number;
}

/**
 * The base award of a contract.
 *
 * Written down once, in the config, and read from there. The rules layer
 * used to keep a copy of the number of its own, and the two were kept in
 * step by hand; a hand is not a guarantee. Now there is one place the
 * number lives and every layer reads that place.
 */
export const BASE_REWARD = CONFIG.economy.baseReward;

/** How many players a full team has, used to scale the survival bonus. */
export const TEAM_SIZE = 4;

/**
 * The survival bonus per tier, as a fraction of the base award.
 * Challenge pays the most: permadeath contracts are worth finishing intact.
 */
const SURVIVAL_RATE: Record<Difficulty, number> = {
  easy: 0.1,
  medium: 0.15,
  insane: 0.25,
  challenge: CHALLENGE_RULES.survivalBonus,
};

/**
 * The objective multiplier.
 *
 * It follows the objective's rule, so every objective that is finished the
 * same way is paid the same. The relic used to pay less than the bone and the
 * urn while all three are the same contract with a different name: it is
 * carried out of the building, so it is paid like the ones that are.
 */
function objectiveMultiplier(objective: RewardObjective): number {
  switch (OBJECTIVE_RULES[objective]) {
    case 'board':
      return 1;
    case 'carry':
      return 1.45;
    default:
      return 1.2;
  }
}

/** The ghost term: the harder the ghost, the bigger the contract. */
function ghostTerm(ghostDifficulty: number): number {
  const rating = clamp(ghostDifficulty, 0, 5);
  return 0.8 + rating * 0.1;
}

/** How much of the survival bonus the standing team has earned. */
function aliveFraction(playersAlive: number): number {
  return clamp(playersAlive / TEAM_SIZE, 0, 1);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * The payout of one contract, split into its parts.
 *
 * @param difficulty      The tier the contract was played on.
 * @param objective       The objective that was completed.
 * @param ghostDifficulty The ghost's own difficulty rating (1..5).
 * @param survived        True when the contract was won. A contract that
 *                        was lost earns the base and nothing else.
 * @param playersAlive    How many players were still standing at the end.
 * @param base            The base award; defaults to BASE_REWARD.
 */
export function contractReward(
  difficulty: Difficulty,
  objective: RewardObjective,
  ghostDifficulty: number,
  survived: boolean,
  playersAlive: number,
  base: number = BASE_REWARD,
): RewardBreakdown {
  const baseAward = Math.max(0, Math.round(base));

  // A contract that was lost earns the base and nothing else: the tier,
  // the objective and the ghost are what a won contract is paid for, and
  // the survival bonus needs a team that came out of the building.
  if (!survived) {
    return {
      base: baseAward,
      difficulty: 0,
      objective: 0,
      ghost: 0,
      survival: 0,
      total: baseAward,
    };
  }

  const scaled = baseAward * getDifficultyProfile(difficulty).reward;
  const withObjective = scaled * objectiveMultiplier(objective);
  const withGhost = withObjective * ghostTerm(ghostDifficulty);

  // Each part is the increase the step adds, so the parts always sum back up.
  // The difficulty part is negative on Easy: that tier pays less than the base
  // award, and the breakdown says so instead of hiding it in the multiplier.
  const difficultyPart = Math.round(scaled) - baseAward;
  const objectivePart = Math.round(withObjective) - Math.round(scaled);
  const ghostPart = Math.round(withGhost) - Math.round(withObjective);

  const survivalPart = survived
    ? Math.round(baseAward * SURVIVAL_RATE[difficulty] * aliveFraction(playersAlive))
    : 0;

  return {
    base: baseAward,
    difficulty: difficultyPart,
    objective: objectivePart,
    ghost: ghostPart,
    survival: survivalPart,
    total: baseAward + difficultyPart + objectivePart + ghostPart + survivalPart,
  };
}
