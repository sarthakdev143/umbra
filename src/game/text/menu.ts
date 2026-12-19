/**
 * The menu, the join panel, the settings and the credits.
 *
 * These four screens sit in front of the game, and every button on them is
 * a word the player reads before they have seen a building.
 */

export const MENU = {
  /** The name of the game, on the loading screen and the menu. */
  'menu.brand': 'UMBRA',
  /**
   * The title of the browser tab.
   *
   * The tab is the first thing a player sees and the last thing they
   * look at, so it is a word like any other and it lives here.
   */
  'menu.documentTitle': 'UMBRA \u2014 a paranormal investigation',

  /** The button that opens a room for other people. */
  'menu.action.createRoom': 'Create room',
  /** The button that opens the join panel. */
  'menu.action.joinRoom': 'Join room',
  /** The button that starts a night on its own. */
  'menu.action.solo': 'Play alone',
  /** The button that opens the how-to-play panel. */
  'menu.action.howTo': 'How to play',
  /** The button that opens the career record. */
  'menu.action.career': 'Career record',
  /** The button that opens the settings panel. */
  'menu.action.settings': 'Settings',
  /** The button that opens the credits panel. */
  'menu.action.credits': 'Credits',

  /** The heading of the join panel. */
  'menu.join.title': 'Enter the code',
  /** The label over the invite-code box. */
  'menu.join.label': 'Invite code',
  /** The example invite code shown in the empty box. */
  'menu.join.placeholder': 'e.g. K7QX4M~aBcDeFgHiJkLmNoPqRsTuV',
  /** The button that joins the room. */
  'menu.join.action': 'Connect',
  /** The button that goes back to the menu. */
  'menu.join.back': 'Back',
  /** The line the join panel shows when the box is empty. */
  'menu.join.error.empty': 'Enter an invite code.',
  /** The line the join panel shows when the room cannot be reached. */
  'menu.join.error.unreachable': 'Could not reach that room. Check the code.',
  /** The reason a join gives when the relay cannot be reached at all. */
  'menu.join.error.relayUnreachable': 'the relay is unreachable',
  /** The reason a join gives when the relay never answers. */
  'menu.join.error.relayTimeout': 'the relay did not answer in time',
  /** The reason a join gives when the room already holds its full party. */
  'menu.join.error.roomFull': 'the room is full ({count} investigators)',
  /** The reason a join gives when the relay refuses the join without saying why. */
  'menu.join.error.relayRefused': 'the relay refused the join',

  /** The small line above the heading of the settings panel. */
  'menu.settings.eyebrow': 'Settings',

  /** The heading of the settings panel. */
  'menu.settings.title': 'How it looks and sounds',
  /** The label over the quality picker. */
  'menu.settings.quality': 'Graphics quality',
  /** The quality the game starts on, when the machine is weak. */
  'menu.settings.quality.low': 'Low',
  /** The middle quality: the one most machines can hold. */
  'menu.settings.quality.medium': 'Medium',
  /** The quality for a machine with a graphics card to spare. */
  'menu.settings.quality.high': 'High',
  /** The highest quality, for the machine that can draw all of it. */
  'menu.settings.quality.ultra': 'Ultra',
  /** The label over the volume slider. */
  'menu.settings.volume': 'Master volume',
  /** The label over the sensitivity slider. */
  'menu.settings.sensitivity': 'Look sensitivity',
  /** The label over the field-of-view slider. */
  'menu.settings.fov': 'Field of view',
  /** The button that closes the settings panel. */
  'menu.settings.done': 'Done',

  /** The small line above the heading of the credits panel. */
  'menu.credits.eyebrow': 'Credits',

  /** The body of the credits panel. */
  'menu.credits.body':
    'Every asset used in this build is open-licensed or procedurally generated. Sources are listed in public/assets/CREDITS.md.',

  /** The heading of the credits panel. */
  'menu.credits.title': 'Credits & licences',
  /** The button that closes the credits panel. */
  'menu.credits.back': 'Back',
  /** The line under the name of the game. */
  'menu.tagline': 'A paranormal investigation',
  /** The line under the buttons on the menu. */
  'menu.hint':
    'Up to four investigators \u00b7 host-authoritative netcode \u00b7 no server required',

  /** The small line above the heading of the join panel. */
  'menu.join.eyebrow': 'Join a room',
  /** The note beside the connect button. */
  'menu.join.hint': 'Enter connects',
  /** The line under the heading of the join panel. */
  'menu.join.hint.body':
    'Paste the full invite code from your host, or open their invite link.',
} as const;
