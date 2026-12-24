/**
 * The evidence board.
 *
 * The board is the part of the game where the investigators argue with
 * each other, so the words on it have to be exact. A card that says
 * "unreliable" has to mean what the ruling means by it.
 */

export const JOURNAL = {
  /** The small line above the heading. */
  'journal.eyebrow': 'Evidence board',
  /** The heading of the panel. */
  'journal.title': 'What the team has found',
  /** The button that closes the board. */
  'journal.action.close': 'Close',

  /** The line under a card whose reading the board will count. */
  'journal.card.foundBy': 'found by {finders}',
  /** The line under a card whose reading the board will not count. */
  'journal.card.unreliableFoundBy': 'unreliable, found by {finders}',
  /** The line under a card nobody has written anything on. */
  'journal.card.notFound': 'not found',

  /** The submit button when the board has named a ghost. */
  'journal.identify.withName': 'Identify {name}',
  /** The submit button when the board has not named a ghost yet. */
  'journal.identify.submit': 'Submit the ghost',

  /** The heading above the list of ghosts still possible. */
  'journal.candidates.title': 'CANDIDATES \u2014 {count} of {total} REMAIN',

  /** The summary line, when the board holds one reading. */
  'journal.summary.one': 'One reading on the board. The roster narrows with every one.',
  /** The summary line, when the board holds more than one reading. */
  'journal.summary.many':
    '{count} readings on the board. The roster narrows with every one.',
  /** The summary line, when the board is empty. */
  'journal.summary.none': 'No evidence recorded yet. Every ghost is still possible.',

  /** The line that names the readings worth going after. */
  'journal.hints.title': 'Look for: {readings}',
  /** The mark between two readings on the hint line. */
  'journal.hints.separator': ' \u00b7 ',

  /** The line that says the candidate names can be clicked to vote. */
  'journal.vote.hint': 'Click a name to vote for the ghost.',
  /** The line that shows the vote this investigator has cast. */
  'journal.vote.yours': 'Your vote: {name}',
  /** The count added after a candidate's name, when it has votes. */
  'journal.vote.tally': ' \u00b7 {count}',
  /** The tooltip that lists who voted for a candidate. */
  'journal.vote.voters': 'Votes: {voters}',
} as const;
