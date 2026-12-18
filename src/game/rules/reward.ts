/**
 * Contract payout.
 *
 * The breakdown is the award of one night, split into readable parts. The
 * difficulty multiplier is read from the tier profile (./difficulty.ts),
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
 * ONE MODEL, THREE READERS. The host builds its payout from this file, the
 * results screen shows this file's breakdown, and the wallet is credited from
 * the split of this file's total. There is no second place that works the
 * money out, so the three of them cannot disagree about what a night was
 * worth.
 *
 * A night that was not won is paid NOTHING. Not the base, not a reduced
 * share: nothing. The contract is paid for finishing it, and the breakdown
 * of a night that paid nothing is all zeros, so the report can say so and
 * mean it.
 *
 * Pure arithmetic: no state, no randomness, no side effects. The one
 * sentence it returns is read out of the text layer, which is a leaf of pure
 * data and imports nothing from the game, so the rules layer still depends
 * on nothing that depends on it.
 */

import type { Difficulty } from '../../core/types.js';
import { t } from '../text/index.js';
import { CHALLENGE_RULES } from './challenge.js';
import { getDifficultyProfile } from './difficulty.js';

/**
 * The objective kinds a contract can have. Mirrors ObjectiveKind in
 * src/game/match.ts; it is redeclared here because the rules layer does not
 * depend on the game loop.
 */
export type RewardObjective =
  'identify' | 'photo' | 'smudge' | 'bone' | 'urn' | 'relic' | 'escape';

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
 * Mirrors CONFIG.economy.baseReward. The rules layer deliberately does not
 * import src/core/config.ts, so the two must be kept in step.
 *
 * WHY 240. The award has to pay for the night that earned it: the
 * consumables a night needs cost $50 at the shop's prices (a stick of
 * incense, a flame and a pill; the salt comes with the truck's kit), and the
 * award is split between the investigators, so the price of a night is the
 * price of a night for every one of them.
 *
 * The base award is the only lever that can lift that floor. The tier's own
 * multiplier and the survival bonus are both fractions of the base, so at a
 * base of $120 no Easy multiplier reaches a $50 night without paying more
 * than Insane does - the floor is arithmetic, not taste. At $240 the
 * cheapest tier pays $52.25 an investigator for the commonest kind of
 * contract, and every tier pays for every kind.
 *
 * The upgrade tracks are scaled with it (the track base cost rate in
 * src/game/economy/upgrades.ts), so the number of nights the progression
 * takes is the same as it was before.
 */
export const BASE_REWARD = 240;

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

/** The objective multiplier: a physical objective pays more than a name. */
function objectiveMultiplier(objective: RewardObjective): number {
  if (objective === 'identify') return 1;
  if (objective === 'bone' || objective === 'urn') return 1.45;
  return 1.2;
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
 * @param survived        True when the contract was won. A contract that was
 *                        not won is paid NOTHING, so every part of its
 *                        breakdown is zero.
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

  // A night that was not won is paid nothing at all. The tier, the objective
  // and the ghost are what a won night is paid for, and the survival bonus
  // needs a team that came out of the building. There is no partial award
  // and no consolation prize: the breakdown is all zeros, so the report says
  // "nothing" and the wallet is credited "nothing".
  if (!survived) {
    return {
      base: 0,
      difficulty: 0,
      objective: 0,
      ghost: 0,
      survival: 0,
      total: 0,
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
  const survivalPart = Math.round(
    baseAward * SURVIVAL_RATE[difficulty] * aliveFraction(playersAlive),
  );

  return {
    base: baseAward,
    difficulty: difficultyPart,
    objective: objectivePart,
    ghost: ghostPart,
    survival: survivalPart,
    total: baseAward + difficultyPart + objectivePart + ghostPart + survivalPart,
  };
}

/**
 * How a contract ended.
 */
export type ContractOutcome = 'win' | 'loss' | 'abort';

/**
 * The award of a contract, decided by how the night ended.
 */
export interface OutcomeReward {
  /** How the night ended. */
  outcome: ContractOutcome;
  /** The breakdown of the award. Everything is zero for a night that paid nothing. */
  breakdown: RewardBreakdown;
  /** What the wallet takes. */
  total: number;
  /** True when the night paid anything at all. */
  paid: boolean;
  /**
   * One line, in the game's voice, for the results screen.
   *
   * The screen and the wallet have to say the same thing, so the screen says
   * it from here rather than working it out a second time.
   */
  statement: string;
}

/**
 * The award of a contract, decided by how the night ended.
 *
 * This is the model the host uses: the host builds its payout from here, so
 * the report and the wallet cannot disagree about what the night was worth.
 * A night that was won pays exactly what contractReward() pays for a won
 * night, so the two cannot drift apart either.
 */
export function contractOutcomeReward(
  outcome: ContractOutcome,
  difficulty: Difficulty,
  objective: RewardObjective,
  ghostDifficulty: number,
  playersAlive: number,
  base: number = BASE_REWARD,
): OutcomeReward {
  if (outcome !== 'win') {
    return {
      outcome,
      breakdown: {
        base: 0,
        difficulty: 0,
        objective: 0,
        ghost: 0,
        survival: 0,
        total: 0,
      },
      total: 0,
      paid: false,
      // The sentence is the text layer's: the numbers are this file's, the
      // words are src/game/text/reward.ts, and the layer is a leaf of pure
      // data, so this is not a circle.
      statement:
        outcome === 'abort'
          ? t('reward.statement.abandoned')
          : t('reward.statement.lost'),
    };
  }

  const breakdown = contractReward(
    difficulty,
    objective,
    ghostDifficulty,
    true,
    playersAlive,
    base,
  );
  return {
    outcome,
    breakdown,
    total: breakdown.total,
    paid: true,
    statement: t('reward.statement.paid', { amount: breakdown.total }),
  };
}
