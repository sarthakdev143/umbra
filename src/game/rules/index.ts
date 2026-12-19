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
 * The tier profile (./tier.ts) is the small contract that the ghost layer and
 * the equipment layer share: tierFor() hands it out, and the four resolvers turn
 * a tier's multipliers into the numbers the game plays with.
 */

export {
  CHALLENGE_KIT,
  DIFFICULTY_ORDER,
  DIFFICULTY_PROFILES,
  consumableLifetime,
  coversRoster,
  getDifficultyProfile,
  ghostEventInterval,
  readingMisleads,
  sanityDrainRate,
  startLoadoutFor,
  tierAudit,
  tierFor,
  tierLobbyText,
  tierOptions,
  tierTools,
} from './difficulty.js';
export {
  CHALLENGE_CHANGES,
  CHALLENGE_FORBIDDEN_TOOLS,
  CHALLENGE_RULES,
  isChallenge,
} from './challenge.js';
export { contractOutcomeReward, contractReward } from './reward.js';
export { tierProfileOf } from './tier.js';
export { TIER_WIRING, wiringOf } from './wiring.js';

export type { DifficultyProfile } from './difficulty.js';
export type { ChallengeChange, ChallengeRules } from './challenge.js';
export type { ContractOutcome, OutcomeReward, RewardBreakdown } from './reward.js';
export type { TierProfile, TierSource } from './tier.js';
export type { TierWiring, WiringHop, WiringStatus } from './wiring.js';
