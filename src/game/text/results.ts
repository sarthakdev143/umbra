/**
 * The night report.
 *
 * The report is the last thing anybody reads, and it is read by people who
 * want to know what they are owed. Every label on it is here.
 */

export const RESULTS = {
  /** The heading of the report, before the game has named it. */
  'results.title.default': 'Investigation ended',
  /** The small line above the heading. */
  'results.eyebrow.default': 'Night report',
  /**
   * The word in a report title that means the contract was paid.
   *
   * The game hands the report over as a title and a body, and the
   * title is the only thing that says whether it was paid.
   */
  'results.eyebrow.paidWhen': 'complete',
  /** The small line above the heading, when the contract was paid. */
  'results.eyebrow.paid': 'Night report \u2014 the contract was paid',

  /** The heading above the list of what the contract paid. */
  'results.payout.title': 'What the contract paid',
  /** The heading above the list of what the team found. */
  'results.evidence.title': 'Evidence',
  /** The label above the line about the ghost of the night. */
  'results.note.label': 'What it was',
  /** The name of whoever wrote a reading down. */
  'results.evidence.finder': ' \u2014 {who}',
  /** The line under an empty list of readings. */
  'results.evidence.empty': 'Nothing was recorded.',

  /** The button that goes back to the truck. */
  'results.action.backToTruck': 'Return to the truck',
  /** The button that leaves the room for good. */
  'results.action.leave': 'Leave',

  /** The heading of a night whose contract was paid. */
  'results.title.win': 'Contract complete',
  /** The heading of a night the team walked out of. */
  'results.title.abort': 'Contract abandoned',
  /** The heading of a night the team did not survive. */
  'results.title.loss': 'Contract failed',
  /** The small line above the heading of a night that was won. */
  'results.eyebrow.win': 'The night is over',
  /** The small line above the heading of a night that was lost or abandoned. */
  'results.eyebrow.loss': 'The night ended',

  /** The verdict of a night that was won. */
  'results.verdict.win': 'You got out alive.',
  /** The verdict of a night the team walked out of. */
  'results.verdict.abort': 'You left the building.',
  /** The verdict of a night the team did not survive. */
  'results.verdict.loss': 'The team did not make it out.',

  /** Why the night ended, when the team walked out on the contract. */
  'results.reason.abandoned': 'You left the contract',
  /** Why the night ended, when the outcome did not carry a reason. */
  'results.reason.over': 'The contract is over',
  /** Why the night ended, when the ghost destroyed the objective. */
  'results.reason.objectiveLost': 'The ghost destroyed the objective',
  /** Why the night ended, when permadeath caught the last investigator. */
  'results.reason.caughtLast': 'The ghost caught the last investigator',
  /** Why the night ended, when the team carried the objective out to the van. */
  'results.reason.carried': 'You got the objective out of the building',
  /** Why the night ended, when the team photographed the ghost. */
  'results.reason.photographed': 'You photographed the ghost',
  /** Why the night ended, when the team drove the ghost out with a smudge. */
  'results.reason.smudged': 'You drove the ghost out with a smudge',
  /** Why the night ended, when the team got out of the building. */
  'results.reason.escaped': 'You got out of the building',
  /** Why the night ended, when the team named the ghost on the board. */
  'results.reason.identified': 'You identified {name}',
  /** Why the night ended, when the ghost that was named has no known name. */
  'results.reason.identifiedUnknown': 'You identified the ghost',

  /** The label over the ghost of the night on the report. */
  'results.fact.ghost': 'Ghost',
  /** The label over the objective of the night on the report. */
  'results.fact.objective': 'Objective',
  /** The label over the difficulty of the night on the report. */
  'results.fact.difficulty': 'Difficulty',
  /** The label over how long the night took on the report. */
  'results.fact.time': 'Time',
  /** How long the night took, in the fact grid of the report. */
  'results.fact.timeValue': '{minutes}m {seconds}s',
  /** The label over how many investigators were left on the report. */
  'results.fact.survivors': 'Survivors',
  /** How many of the team were left, in the fact grid of the report. */
  'results.fact.survivorsValue': '{survivors} of {team}',
  /** The label over what the investigator's wallet holds on the report. */
  'results.fact.wallet': 'Wallet',
  /** A sum of money, in the fact grid of the report. */
  'results.fact.moneyValue': '${amount}',
  /** A sum of money the night took away, written as a deduction. */
  'results.fact.moneyNegative': '-${amount}',
  /** The label over what the contract paid, when it paid nothing. */
  'results.fact.payout': 'Payout',
  /** The ghost of the night, when the report does not know its name. */
  'results.fact.unknownGhost': 'Unknown',
  /** The name of a reading's finder, when the report does not know it. */
  'results.fact.team': 'the team',

  /** The label over the part of the payout every contract starts with. */
  'results.payout.baseAward': 'Base award',
  /** The label over the part of the payout the night's difficulty sets. */
  'results.payout.difficultyAward': 'Difficulty award',
  /** The label over the part of the payout the contract's objectives set. */
  'results.payout.objectiveAward': 'Objective award',
  /** The label over the part of the payout for coming back alive. */
  'results.payout.survivorAward': 'Survival bonus',
  /** The label over the part of the payout the ghost's rating sets. */
  'results.payout.ghostRating': 'Ghost rating',
  /** The label over a surviving investigator's whole award (the breakdown sum). */
  'results.payout.total': 'A survivor’s total',
  /** The label over what this investigator was actually paid. */
  'results.payout.yourShare': 'You were paid',
  /** What a night that paid nothing says it paid. */
  'results.payout.nothing': 'Nothing',
} as const;
