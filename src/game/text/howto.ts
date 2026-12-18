/**
 * How to play.
 *
 * The panel a player reads before their first night. It is the longest
 * piece of writing in the game, so it is kept whole here: every sentence
 * the panel shows is a key, and the panel is drawn from those keys.
 *
 * The sentences are short on purpose. A new player has to learn four
 * things - what the torch is, what the board is, what the ghost wants and
 * what the job is - and a page of long sentences is a page nobody reads.
 */

export const HOWTO = {
  /** The small line above the heading. */
  'howto.eyebrow': 'How to play',
  /** The heading of the panel. */
  'howto.title': 'Thirty seconds, and you are in',
  /** The line under the heading. */
  'howto.lead':
    'You are paid to go into a house where something died and has not stopped walking.',

  /* ---------------------------------------------------------- the contract */
  /** The heading of the contract section. */
  'howto.contract.title': 'The contract',
  /** The contract section, first paragraph. */
  'howto.contract.p1':
    'A night is a contract, and it is paid. Every contract ends one of three ways.',
  /** The first way to end a night. */
  'howto.contract.bullet1.lead': 'Name it.',
  /** The first way to end a night, said out loud. */
  'howto.contract.bullet1.rest': 'Gather the evidence and name the ghost on the board.',
  /** The second way to end a night. */
  'howto.contract.bullet2.lead': 'Carry it out.',
  /** The second way to end a night, said out loud. */
  'howto.contract.bullet2.rest':
    'Some nights hide an object: the bone, the urn, the relic, the keys. Find it and get it to the van.',
  /** The contract section, second paragraph. */
  'howto.contract.p2':
    'Other nights end with the tools: a photograph of the ghost, or a smudge burned to drive it out of its room. The team that breaks is the team the ghost comes for.',

  /* -------------------------------------------------------------- the torch */
  /** The heading of the torch section. */
  'howto.torch.title': 'The torch',
  /** The torch section, first paragraph. */
  'howto.torch.p1': 'Your torch shows you the room. It runs down while you use it.',
  /** The torch section, second paragraph. */
  'howto.torch.p2':
    'Light is safe. Stand under a lamp and your nerve comes back. Your own torch costs more nerve than the dark does.',

  /* -------------------------------------------------------------- the ghost */
  /** The heading of the ghost section. */
  'howto.ghost.title': 'The ghost',
  /** The ghost section, the only paragraph. */
  'howto.ghost.p1':
    'It hunts when the team breaks, and it has a patience of its own, so it comes even when everyone is holding on.',

  /* -------------------------------------------------------------- the board */
  /** The heading of the board section. */
  'howto.board.title': 'The board',
  /** The board section, first paragraph. */
  'howto.board.p1':
    'Tab opens the board. Every kind of evidence is on it: the ones the team has are marked, the ones it has not are still out there.',
  /** The board section, second paragraph. */
  'howto.board.p2':
    'The board says which reading would rule out the most ghosts. When one ghost is left, name it.',

  /* --------------------------------------------------------------- the plan */
  /** The heading of the plan section. */
  'howto.plan.title': 'The plan',
  /** The plan section, the only paragraph. */
  'howto.plan.p1':
    'M opens the plan. It follows the floor you are on: the truck, the rooms, your team, and where the ghost was last seen.',

  /* --------------------------------------------------------------- the belt */
  /** The heading of the belt section. */
  'howto.belt.title': 'The belt',
  /** The belt section, the line under the tools. */
  'howto.belt.p1':
    'The shop also sells a candle, a crucifix, smudge sticks and sanity pills.',

  /* ---------------------------------------------------------------- the pay */
  /** The heading of the pay section. */
  'howto.pay.title': 'The pay',
  /** The pay section, the only paragraph. */
  'howto.pay.p1':
    'The night pays on the contract. The report after the night shows where every coin came from.',

  /* --------------------------------------------------------------- the keys */
  /** The heading of the keys section. */
  'howto.keys.title': 'The keys',

  /** The button that closes the panel. */
  'howto.action.close': 'Got it',
  /** The note beside the button, after the key that closes it. */
  'howto.footer.hint': 'closes this',

  /* --------------------------------------------------------------- the belt */
  'howto.belt.flashlight.glyph': 'FL',
  'howto.belt.flashlight.name': 'Flashlight',
  'howto.belt.flashlight.desc': 'shows you the room',
  'howto.belt.emf.glyph': 'EM',
  'howto.belt.emf.name': 'EMF Reader',
  'howto.belt.emf.desc': 'a level, and five is a reading',
  'howto.belt.spiritbox.glyph': 'SB',
  'howto.belt.spiritbox.name': 'Spirit Box',
  'howto.belt.spiritbox.desc': 'ask it a question',
  'howto.belt.thermometer.glyph': 'TC',
  'howto.belt.thermometer.name': 'Thermometer',
  'howto.belt.thermometer.desc': 'a reading below freezing',
  'howto.belt.salt.glyph': 'SA',
  'howto.belt.salt.name': 'Salt',
  'howto.belt.salt.desc': 'it piles up where it walks',
  'howto.belt.uv.glyph': 'UV',
  'howto.belt.uv.name': 'UV Light',
  'howto.belt.uv.desc': 'prints, handprints, footsteps',
  'howto.belt.camera.glyph': 'VC',
  'howto.belt.camera.name': 'Video Camera',
  'howto.belt.camera.desc': 'the ghost on the feed',
  'howto.belt.dots.glyph': 'DT',
  'howto.belt.dots.name': 'D.O.T.S.',
  'howto.belt.dots.desc': 'a silhouette, through the lens',
  'howto.belt.writing.glyph': 'GW',
  'howto.belt.writing.name': 'Ghost Writing',
  'howto.belt.writing.desc': 'the pages write on their own',

  /* ---------------------------------------------------------------- the keys */
  'howto.key.move.keys': 'W A S D',
  'howto.key.move.action': 'move',
  'howto.key.sprint.keys': 'Shift',
  'howto.key.sprint.action': 'sprint',
  'howto.key.crouch.keys': 'Ctrl',
  'howto.key.crouch.action': 'crouch',
  'howto.key.torch.keys': 'F',
  'howto.key.torch.action': 'torch',
  'howto.key.use.keys': 'E',
  'howto.key.use.action': 'use what is in hand',
  'howto.key.tool.keys': '1\u20130',
  'howto.key.tool.action': 'pick a tool',
  'howto.key.board.keys': 'Tab',
  'howto.key.board.action': 'the board',
  'howto.key.plan.keys': 'M',
  'howto.key.plan.action': 'the plan',
  'howto.key.talk.keys': 'T',
  'howto.key.talk.action': 'talk',
  'howto.key.pushToTalk.keys': 'V',
  'howto.key.pushToTalk.action': 'push to talk',
  'howto.key.pause.keys': 'Esc',
  'howto.key.pause.action': 'pause',
} as const;
