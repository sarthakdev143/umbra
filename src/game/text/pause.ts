/**
 * The pause screen.
 *
 * It is the only screen the player sees in the middle of a night, so it
 * says two things and nothing else: the game is held, and the way out.
 */

export const PAUSE = {
  /** The small line above the heading. */
  'pause.eyebrow': 'Paused',
  /** The heading of the panel. */
  'pause.title': 'The house is holding its breath',
  /** The button that puts the night back. */
  'pause.action.resume': 'Resume',
  /** The button that opens the settings from here. */
  'pause.action.settings': 'Settings',
  /** The button that leaves the contract. */
  'pause.action.leave': 'Leave the contract',
  /** The small line above the list of tools. */
  'pause.belt.eyebrow': 'The belt',
  /** The heading of the rules on the pause screen. */
  'pause.rules.title': 'The nerve',
  /** The rules on the pause screen. */
  'pause.rules.body':
    'Light is safe. Stand under a lamp and your nerve comes back. Your own torch shows you the room, and the room takes something back \u2014 the dark takes more. The ghost hunts when the team breaks, and it has a patience of its own, so it comes even when everyone is holding on.',

  /** The mark between two keys on the pause screen. */
  'pause.hint.separator': ' \u00b7 ',
  /** The key that resumes the night, and what it does. */
  'pause.hint.esc.keys': 'Esc',
  'pause.hint.esc.action': 'resumes',
  /** The key that opens the plan, and what it does. */
  'pause.hint.m.keys': 'M',
  'pause.hint.m.action': 'plan',
  /** The key that opens the board, and what it does. */
  'pause.hint.tab.keys': 'Tab',
  'pause.hint.tab.action': 'board',
  /** The key that lights the torch, and what it does. */
  'pause.hint.f.keys': 'F',
  'pause.hint.f.action': 'torch',
  /** The keys that pick a tool, and what they do. */
  'pause.hint.tools.keys': '1\u20130',
  'pause.hint.tools.action': 'pick a tool',
} as const;
