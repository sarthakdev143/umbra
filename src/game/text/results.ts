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
} as const;
