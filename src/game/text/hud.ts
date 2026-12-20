/**
 * The heads-up display.
 *
 * The three meters, the line that says what is about to go wrong, the
 * evidence panel and the belt. Every word here is read in the dark, in a
 * hurry, so it is short.
 */

export const HUD = {
  /* ------------------------------------------------------------- the meters */
  /** The name of the nerve meter. */
  'hud.meter.sanity.label': 'Sanity',
  /** The nerve meter, when it is where it should be. */
  'hud.meter.sanity.state.steady': 'Steady',
  /** The nerve meter, when the hands are not quite steady. */
  'hud.meter.sanity.state.shaking': 'Shaking',
  /** The nerve meter, when the room has started to move. */
  'hud.meter.sanity.state.dizzy': 'Dizzy',
  /** The nerve meter, when the investigator is seeing things. */
  'hud.meter.sanity.state.hallucinating': 'Hallucinating',
  /** The nerve meter, when the investigator is about to go under. */
  'hud.meter.sanity.state.blackingOut': 'Blacking out',

  /** The name of the wind meter. */
  'hud.meter.stamina.label': 'Stamina',
  /** The wind meter, when the investigator has their breath. */
  'hud.meter.stamina.state.fresh': 'Fresh',
  /** The wind meter, when the investigator is tiring. */
  'hud.meter.stamina.state.tired': 'Tired',
  /** The wind meter, when the investigator has no breath left. */
  'hud.meter.stamina.state.winded': 'Winded',

  /** The name of the torch meter. */
  'hud.meter.torch.label': 'Torch',
  /** The torch meter, when the battery is good. */
  'hud.meter.torch.state.charged': 'Charged',
  /** The torch meter, when the battery is running down. */
  'hud.meter.torch.state.low': 'Low',
  /** The torch meter, when the battery is nearly dead. */
  'hud.meter.torch.state.critical': 'Critical',

  /* ---------------------------------------------------------- the one alert */
  /** The alert shown when the nerve is about to go. */
  'hud.alert.blackout': 'You are about to black out',
  /** The alert shown when the torch is nearly dead. */
  'hud.alert.torchDead': 'The torch is nearly dead',
  /** The alert shown when the investigator has run out of breath. */
  'hud.alert.winded': 'You are winded',

  /* ----------------------------------------------------------- the readout */
  /** The label over the readout when nothing is in hand. */
  'hud.readout.inHand': 'In hand',
  /** The line under the readout when the torch is running down. */
  'hud.readout.torchSeconds': 'Torch \u2014 {seconds} s left',

  /* ----------------------------------------------------------- the objective */
  /** The line under the objective while an investigator carries it. */
  'hud.objective.carrying': 'Carrying the objective \u2014 get it to the van',
  /** The line under the objective while the thing to find is still hidden. */
  'hud.objective.hidden': 'Something is hidden in this building',
  /** The line under the objective when the team has to name the ghost. */
  'hud.objective.identify': 'Gather evidence to identify the ghost',
  /** The objective, before the room has named the one it is playing. */
  'hud.objective.default': 'Investigate the building',

  /* ------------------------------------------------------------- the voice */
  /** The voice chip while this player is transmitting. */
  'hud.voice.transmitting': 'TRANSMITTING',
  /** The voice chip while this player is not. */
  'hud.voice.off': 'MIC OFF',
  /** The placeholder on the chat line. */
  'hud.chat.placeholder': 'Press T to say something',

  /* ------------------------------------------------------------- the prompt */
  /** The prompt under the crosshair while the torch is lit. */
  'hud.prompt.torchAway': 'put the torch away',
  /** The prompt under the crosshair while the torch is dark. */
  'hud.prompt.torchOn': 'turn on the torch',
  /** The prompt under the crosshair while a tool is in hand. */
  'hud.prompt.use': 'use {name}',
  /** The prompt under the crosshair facing a door that is heading shut. */
  'hud.prompt.doorOpen': 'open the door',
  /** The prompt under the crosshair facing a door that is heading open. */
  'hud.prompt.doorClose': 'close the door',

  /* ------------------------------------------------------------ the reading */
  /** The title of the evidence panel. */
  'hud.evidence.title': 'Evidence',
  /** The note on a piece of evidence the team has. */
  'hud.evidence.found': ' \u2014 found',
  /** The note on a piece of evidence the team has not. */
  'hud.evidence.notFound': ' \u2014 not found',
  /** The line that names the readings worth going after. */
  'hud.evidence.next': 'Next \u2014 {readings}',
  /** The mark between two readings on the next-reading line. */
  'hud.evidence.separator': ' \u00b7 ',
  /** The line when there is nothing left to go after. */
  'hud.evidence.allIn': 'Every reading is in',
  /** The line when the team has written nothing down. */
  'hud.evidence.none': 'Nothing recorded yet',

  /* ------------------------------------------------------------- the belt */
  /** The note on a belt slot, naming the key that picks it. */
  'hud.belt.key': ' \u2014 key {key}',
  /** The mark between two keys on the lock hint. */
  'hud.chat.hint.separator': ' \u00b7 ',
  /** The dash between a key and what it does. */
  'hud.chat.hint.dash': ' \u2014 ',
  /** Moving, and the keys. */
  'hud.chat.hint.move.keys': 'WASD',
  'hud.chat.hint.move.action': 'Move',
  /** Sprinting, and the keys. */
  'hud.chat.hint.sprint.keys': 'Shift',
  'hud.chat.hint.sprint.action': 'Sprint',
  /** Crouching, and the keys. */
  'hud.chat.hint.crouch.keys': 'Ctrl',
  'hud.chat.hint.crouch.action': 'Crouch',
  /** The torch, and the key. */
  'hud.chat.hint.torch.keys': 'F',
  'hud.chat.hint.torch.action': 'Torch',
  /** The board, and the key. */
  'hud.chat.hint.journal.keys': 'Tab',
  'hud.chat.hint.journal.action': 'Journal',
  /** Talking, and the key. */
  'hud.chat.hint.talk.keys': 'T',
  'hud.chat.hint.talk.action': 'Talk',
  /** Push to talk, and the key. */
  'hud.chat.hint.pushToTalk.keys': 'V',
  'hud.chat.hint.pushToTalk.action': 'Push to talk',
} as const;
