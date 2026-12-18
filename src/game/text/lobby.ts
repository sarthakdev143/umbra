/**
 * The lobby.
 *
 * The room before the night: who is in it, what the host has chosen, and
 * the two buttons that start or leave it.
 */

export const LOBBY = {
  /** The heading when this player is the host. */
  'lobby.title.host': 'Waiting for investigators',
  /** The heading when this player has joined somebody else. */
  'lobby.title.guest': 'Connected \u2014 waiting for the host',
  /** The line under the heading, when the host has not written one. */
  'lobby.lead.host': 'Give the code to the others. The host sets the night.',
  /** The line under the heading, for everybody but the host. */
  'lobby.lead.guest': 'You are in the room. The host sets the night.',

  /** The tag on the host\u2019s row. */
  'lobby.tag.host': 'HOST',
  /** The tag on a row the game plays by itself. */
  'lobby.tag.ai': 'AI',
  /** The tag on a row of a real person. */
  'lobby.tag.player': 'PLAYER',
  /** The mark on a row whose player is talking. */
  'lobby.tag.speaking': 'SPEAKING',

  /** The button that copies the invite code. */
  'lobby.action.copyCode': 'Copy code',
  /** The button that copies the invite link. */
  'lobby.action.copyLink': 'Copy link',
  /** The button that opens the equipment shop. */
  'lobby.action.shop': 'Equipment shop',
  /** The button that starts the night. */
  'lobby.action.start': 'Begin the investigation',
  /** The button that leaves the room. */
  'lobby.action.leave': 'Leave room',

  /** The label over the picker of the location. */
  'lobby.field.location': 'Location',
  /** The label over the picker of the difficulty. */
  'lobby.field.difficulty': 'Difficulty',
  /** The label over the picker of the objective. */
  'lobby.field.objective': 'Objective',

  /** The line the lobby shows when the room is lost. */
  'lobby.error.connectionLost': 'The connection to the room was lost.',
  /** The line the lobby shows when the contract it was offered cannot be played. */
  'lobby.error.contractRefused': 'This contract cannot be played.',
  /** The small line above the heading of the lobby. */
  'lobby.eyebrow': 'Contract room',
  /** The small line above the invite code. */
  'lobby.eyebrow.invite': 'Invite code',
  /** The small line above the list of investigators. */
  'lobby.eyebrow.investigators': 'Investigators',
  /** The small line above the contract settings. */
  'lobby.eyebrow.contract': 'The contract',

  /** The line under the contract settings. */
  'lobby.hint':
    'The shop is open until the night starts. Everything bought there is yours for the contract.',
  /** The note beside the buttons of the lobby. */
  'lobby.hint.keys': 'Tab opens the board \u00b7 M opens the plan',
} as const;
