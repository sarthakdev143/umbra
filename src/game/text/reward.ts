/**
 * The payout.
 *
 * The rules layer works the money out and the report says what it was.
 * The sentence that says it lives here, so the two cannot drift apart and
 * so the statement can be translated like every other word the player
 * reads.
 */

export const REWARD = {
  /** The statement of a night that was paid. */
  'reward.statement.paid': 'Each survivor was paid ${amount}.',
  /** The statement of a night that was abandoned. */
  'reward.statement.abandoned': 'The contract was abandoned. It paid nothing.',
  /** The statement of a night that was lost. */
  'reward.statement.lost': 'The contract was lost. It paid nothing.',
} as const;
