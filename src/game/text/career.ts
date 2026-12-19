/**
 * The career record.
 *
 * The record is a journal and not a table of numbers: a player who comes
 * back tomorrow wants to read the nights, not count them. The sentences
 * live here and the code puts the numbers into them, so the wording can be
 * translated without the counting being touched.
 *
 * The numbers stay in the code. A line with a {count} in it is a template,
 * not a sentence, and a template belongs to the language.
 */

export const CAREER = {
  /** The small line above the heading of the record. */
  'career.eyebrow': 'Night by night',
  /** The heading of the career record screen. */
  'career.title': 'Career record',

  /** The line the record opens with, when there is nothing on it yet. */
  'career.headline.empty':
    'Nothing on the record yet. The first night is the one that sets the tone.',
  /**
   * The line the record opens with, once there are nights on it.
   *
   * The whole sentence is one template: the words are in the order this
   * language wants them, not in the order the code counts them.
   */
  'career.headline.nights':
    '{contracts} {contractWord}. {survived} {nightWord} ended with the team walking back to the truck, and you have {named} {ghostWord} named.',

  /** The word for one contract on the record. */
  'career.count.contract.one': 'contract',
  /** The word for more than one contract on the record. */
  'career.count.contract.many': 'contracts',
  /** The word for one night that ended with the team walking back. */
  'career.count.night.one': 'night',
  /** The word for more than one night that ended with the team walking back. */
  'career.count.night.many': 'nights',
  /** The word for one ghost the player has named. */
  'career.count.ghost.one': 'ghost',
  /** The word for more than one ghost the player has named. */
  'career.count.ghost.many': 'ghosts',

  /** The line for one contract in the journal. */
  'career.journal.line': '{where}{named}. {ending} {money} It took {duration}.',
  /** The place the contract was taken, at the head of the line. */
  'career.journal.place': 'At {place}, ',
  /** The line for a night the team named the ghost in. */
  'career.journal.named': 'You named the {ghost}',
  /** The line for a night the team never named the ghost in. */
  'career.journal.neverNamed': 'The {ghost} was never named',
  /** The ending of a night the team walked out of, with some of them left behind. */
  'career.journal.ending.someOut': 'You got out with {survivors} of {team}.',
  /** The ending of a night the whole team walked out of. */
  'career.journal.ending.allOut': 'Everyone got out.',
  /** The ending of a night that was abandoned. */
  'career.journal.ending.abandoned': 'You walked out and left it there.',
  /** The ending of a night the team did not walk out of. */
  'career.journal.ending.lost': 'The team did not make it out.',
  /** What the night paid. */
  'career.journal.money.paid': '${amount}.',
  /** What a night that paid nothing paid. */
  'career.journal.money.nothing': 'It paid nothing.',

  /** How long a night took, in minutes and seconds. */
  'career.duration.minutesSeconds': '{minutes}m {seconds}s',
  /** How long a night took, when it took less than a minute. */
  'career.duration.secondsOnly': '{seconds}s',

  /** The line under a record with no contracts on it. */
  'career.html.empty': 'No contracts yet.',
  /** The line under a record with no ghosts named on it. */
  'career.ghosts.empty': 'You have not named a single ghost yet.',
  /**
   * The line that names the ghosts the player has named.
   *
   * The names themselves are put in by the code, so the list is the one
   * thing in this line that is not a word.
   */
  'career.ghosts.line': 'Named: {names}. You have met {count} {ghostWord} in total.',
} as const;
