/**
 * The rules layer: difficulty tiers, challenge mode and contract payouts.
 *
 * Everything in here is pure logic - a function of its inputs, no game state, no
 * DOM, no randomness - so the whole layer can be unit tested on its own. The
 * game loop consumes it; it never writes back.
 *
 * The three interfaces are declared in the module that owns them and are
 * re-exported here, so the barrel only ever adds names.
 *
 * The tier profile (./tier.ts) is the small contract the ghost layer and the
 * equipment layer share: tierFor() hands it out, and the four resolvers turn
 * a tier's multipliers into the numbers the game plays with.
 */

export {
  DIFFICULTY_PROFILES,
  consumableLifetime,
  getDifficultyProfile,
  ghostEventInterval,
  readingMisleads,
  sanityDrainRate,
  tierFor,
} from './difficulty.js';
export { CHALLENGE_RULES, isChallenge } from './challenge.js';
export { contractReward } from './reward.js';
export { tierProfileOf } from './tier.js';

export type { DifficultyProfile } from './difficulty.js';
export type { ChallengeRules } from './challenge.js';
export type { RewardBreakdown } from './reward.js';
export type { TierProfile, TierSource } from './tier.js';
