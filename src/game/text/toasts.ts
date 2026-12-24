/**
 * The toasts.
 *
 * A toast is a sentence that appears in the corner of the screen and goes
 * away again. They are written here because they are read, and because
 * the files that raise them are not the ones that should own the wording.
 */

export const TOASTS = {
  /** The ghost has been named. */
  'toast.identifiedGhost': 'You have identified the ghost: {name}',
  /** The invite code is on the clipboard. */
  'toast.inviteCodeCopied': 'Invite code copied',
  /** The invite link is on the clipboard. */
  'toast.inviteLinkCopied': 'Invite link copied',
  /** The client is joining a room. */
  'toast.joiningRoom': 'Joining room\u2026',
  /** The night has started on its own. */
  'toast.soloStarted': 'Solo session started',
  /** The room has been opened. */
  'toast.roomCreated': 'Room created \u2014 share the invite code',
  /** The room could not be opened. */
  'toast.couldNotCreateRoom': 'Could not create the room',
  /** The room could not be joined. */
  'toast.couldNotJoinRoom': 'Could not join that room',
  /** The room was lost. */
  'toast.connectionLost': 'The connection to the room was lost',
  /** The microphone is open. */
  'toast.microphoneLive': 'Microphone live \u2014 hold V to talk',
  /** The microphone was refused. */
  'toast.microphoneBlocked': 'Microphone blocked',
  /** Something was close by. */
  'toast.somethingClose': 'Something is close',
  /** The investigator saw something happen. */
  'toast.sawIt': 'You saw it: {what}',
  /** The board has narrowed the ghost down to one. */
  'toast.boardNames': 'The board names {name}. Open it to submit.',
  /** The ghost that was named is not the one in the building. */
  'toast.notTheGhost': 'That is not the ghost in this building.',
  /** The host has gone and the room is being handed over. */
  'toast.hostLeft': 'The host left \u2014 the room is being handed over',
  /** The building is being made. */
  'toast.preparingLocation': 'Preparing the location\u2026',
  /** The building could not be made. */
  'toast.levelGeneratorUnavailable': 'Level generator unavailable',
  /** The graphics were lowered to keep the game smooth. */
  'toast.graphicsLowered': 'Graphics lowered to keep the game smooth',
  /** The resolution was lowered to keep the game smooth. */
  'toast.resolutionLowered': 'Resolution lowered to keep the game smooth',
  /** The plan was asked for outside a contract. */
  'toast.planDuringContract': 'The plan opens during a contract',
  /** The contract has been paid. */
  'toast.contractPaid': 'The contract paid ${amount}',
  /** The investigator was caught. */
  'toast.ghostTookYou': 'The ghost took you',
  /** The investigator came back. */
  'toast.wakeAtTruck': 'You wake up at the truck',
  /** The objective was picked up. */
  'toast.pickedUpObjective': 'Picked up the objective',
  /** The host has gone and this player has the contract. */
  'toast.hostLeftYouHaveContract': 'The host left \u2014 you have the contract now',
  /** The room is struggling and the night is going on anyway. */
  'toast.connectionStruggling': 'The connection is struggling',
  /** The pipe is full and the world frames are being dropped. */
  'toast.connectionBackedUp': 'The connection is backed up',
  /** Some kit items could not be added to the wallet at contract start. */
  'toast.kitRefused': '{count} kit items could not be added to your wallet',
  /** A peer's voice link failed. */
  'toast.voiceLinkFailed': 'Voice link failed with {name}: {reason}',
  /** Why a voice link failed: the connection itself died. */
  'toast.voiceReason.connectionFailed': 'connection failed',
  /** Why a voice link failed: the peer never answered. */
  'toast.voiceReason.offerUnanswered': 'they did not answer',
  /** Fallback peer name in the voice-link toast. */
  'toast.voiceReason.teammate': 'a teammate',
} as const;
