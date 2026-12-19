/**
 * The words more than one screen needs.
 *
 * The text layer is one module per area. This is the area with no screen of
 * its own: the handful of words the lobby, the board and the report all
 * reach for.
 *
 * Every key reads as a path - `common.player.defaultName` - so a translator
 * can find it without reading the code, and so a typo is a compile error
 * rather than a blank on the screen.
 */

export const COMMON = {
  /** The name a player is given when the room has not given them one. */
  'common.player.defaultName': 'Investigator',
  /** The comma between two names in a list. */
  'common.list.comma': ', ',
  /** The word between the last two names in a list. */
  'common.list.and': ' and ',
  /** The mark that stands in for a value that is not there. */
  'common.dash': '\u2014',
  /** The label on a button that is waiting for something to happen. */
  'common.busy.connecting': 'Connecting\u2026',
} as const;
