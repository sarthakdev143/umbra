/**
 * The words the AI investigators say.
 *
 * An investigator speaks in a voice of its own and names what it found and
 * where. The pools are kept here so a bot never hard-codes a sentence, and
 * each line is a complete sentence with its values put in by the caller.
 */

export const BOT = {
  /** The word used when a reading was taken outside a named room. */
  'bot.room.unknown': 'room',

  /* ------------------------------------------------------------ readings */

  /** EMF level five. */
  'bot.reading.emf5.steady': 'EMF five in the {room}. It peaked clean.',
  'bot.reading.emf5.sharp': 'EMF five \u2014 {room}, right now.',
  'bot.reading.emf5.nervy': 'Five bars in the {room}. It is right on top of us.',
  'bot.reading.emf5.dry': 'EMF five in the {room}. Surprise.',

  /** The spirit box answered. */
  'bot.reading.spiritbox.steady': 'Spirit box answered in the {room}. Clear voice.',
  'bot.reading.spiritbox.sharp': '{room} \u2014 the box answered.',
  'bot.reading.spiritbox.nervy':
    'It talked back in the {room}. The spirit box answered.',
  'bot.reading.spiritbox.dry': 'The spirit box said something in the {room}. Charming.',

  /** Freezing temperature. */
  'bot.reading.freezing.steady': 'Freezing in the {room}. Breath fogging.',
  'bot.reading.freezing.sharp': '{room}: freezing. Look at the breath.',
  'bot.reading.freezing.nervy': 'It is freezing in the {room}. I can see my breath.',
  'bot.reading.freezing.dry': 'Freezing in the {room}. Bring a coat.',

  /** Fingerprints under the ultraviolet light. */
  'bot.reading.fingerprints.steady': 'Prints under the UV in the {room}.',
  'bot.reading.fingerprints.sharp': 'UV shows prints in the {room}.',
  'bot.reading.fingerprints.nervy':
    'There are fingerprints in the {room}. Something touched the wall.',
  'bot.reading.fingerprints.dry':
    'Fingerprints in the {room}. Nobody home, apparently.',

  /** Footprints under the ultraviolet light. */
  'bot.reading.footprints.steady': 'Footprints in the {room}. Fresh tracks.',
  'bot.reading.footprints.sharp': '{room}: footprints under the UV.',
  'bot.reading.footprints.nervy': 'Something left footprints in the {room}.',
  'bot.reading.footprints.dry': 'Footprints in the {room}. It has been walking.',

  /** The ultraviolet light itself reacting. */
  'bot.reading.uv.steady': 'The UV is glowing in the {room}. It is reacting.',
  'bot.reading.uv.sharp': 'UV lit up in the {room}.',
  'bot.reading.uv.nervy': 'The UV light is glowing in the {room}. That is it reacting.',
  'bot.reading.uv.dry': 'UV glow in the {room}. It is showing off.',

  /** A Darpan Chhaya silhouette. */
  'bot.reading.dots.steady': 'Darpan Chhaya silhouette in the {room}.',
  'bot.reading.dots.sharp': '{room} \u2014 Darpan Chhaya caught a silhouette.',
  'bot.reading.dots.nervy': 'I saw a shape in the projector in the {room}.',
  'bot.reading.dots.dry':
    'Darpan Chhaya has a silhouette in the {room}. It is standing there.',

  /** A ghost orb on camera. */
  'bot.reading.ball.steady': 'Ghost orb in the {room}.',
  'bot.reading.ball.sharp': '{room}: orb on camera.',
  'bot.reading.ball.nervy': 'There is an orb in the {room}. I got it on camera.',
  'bot.reading.ball.dry': 'Ghost orb in the {room}. Thrilling.',

  /** Ghost writing in the book. */
  'bot.reading.writing.steady': 'The book filled in the {room}. Ghost writing.',
  'bot.reading.writing.sharp': '{room} \u2014 the book wrote back.',
  'bot.reading.writing.nervy': 'Writing in the book in the {room}. It wrote something.',
  'bot.reading.writing.dry':
    'Ghost writing in the {room}. The handwriting is terrible.',

  /* ------------------------------------------------------------ the room */

  /** The contract is won and the team is leaving. */
  'bot.say.complete.steady.1': 'Contract is done. Heading to the van.',
  'bot.say.complete.steady.2': 'That is the job finished. Back to the truck.',
  'bot.say.complete.sharp.1': 'We are done. Van, now.',
  'bot.say.complete.sharp.2': 'Contract closed \u2014 move to the van.',
  'bot.say.complete.nervy.1': 'It is over. Let us get out of here.',
  'bot.say.complete.nervy.2': 'We finished it. Back to the van, quick.',
  'bot.say.complete.dry.1': 'Done. I am calling the van.',
  'bot.say.complete.dry.2': 'That is our night. Out.',

  /** A hunt is on the bot. */
  'bot.say.hunt.steady.1': 'It is hunting in the {room}. Run!',
  'bot.say.hunt.steady.2': 'Hunt in the {room}! Everyone move!',
  'bot.say.hunt.sharp.1': 'Hunt in the {room} \u2014 go, go, go!',
  'bot.say.hunt.sharp.2': 'It is hunting in the {room}. Get out of the room!',
  'bot.say.hunt.nervy.1': 'It is coming through the {room}! Run!',
  'bot.say.hunt.nervy.2': 'It is hunting in the {room} \u2014 everybody run, now!',
  'bot.say.hunt.dry.1': 'Hunt in the {room}. I am gone.',
  'bot.say.hunt.dry.2': 'That is a hunt in the {room}. Leaving.',

  /** A manifestation is visible in the room. */
  'bot.say.manifest.steady.1': 'It is here in the {room}. Run!',
  'bot.say.manifest.steady.2': 'It is standing in the {room}. Move!',
  'bot.say.manifest.sharp.1': 'There it is in the {room}. Run!',
  'bot.say.manifest.sharp.2': 'It is here in the {room} \u2014 everyone back!',
  'bot.say.manifest.nervy.1': 'I can see it in the {room}! Run!',
  'bot.say.manifest.nervy.2': 'It is right here in the {room}! Get out!',
  'bot.say.manifest.dry.1': 'It is here in the {room}. I am leaving.',
  'bot.say.manifest.dry.2': 'There it is in the {room}. Time to go.',

  /** Something is close enough to back away from, not a confirmed hunt. */
  'bot.say.threat.steady.1': 'Something is close in the {room}. Backing off.',
  'bot.say.threat.steady.2': 'Right on top of me in the {room}. Falling back.',
  'bot.say.threat.sharp.1': 'Too close in the {room}. Moving back.',
  'bot.say.threat.sharp.2': 'Contact close in the {room} \u2014 clearing out.',
  'bot.say.threat.nervy.1':
    'Something is right beside me in the {room}. I am backing up.',
  'bot.say.threat.nervy.2': 'It is close in the {room}. I am getting out of here.',
  'bot.say.threat.dry.1': 'Something is close in the {room}. Not sticking around.',
  'bot.say.threat.dry.2': 'Right here in the {room}. Backing off.',

  /** The investigator's own nerve is running out. */
  'bot.say.sanity.steady.1': 'My nerve is going. I need a pill.',
  'bot.say.sanity.steady.2': 'Head is swimming \u2014 sanity is low.',
  'bot.say.sanity.sharp.1': 'Sanity is slipping. Somebody watch my back.',
  'bot.say.sanity.sharp.2': 'I am losing it \u2014 need a moment.',
  'bot.say.sanity.nervy.1': 'I cannot think straight. My nerve is gone.',
  'bot.say.sanity.nervy.2': 'Everything is too loud. I need a pill.',
  'bot.say.sanity.dry.1': 'Losing my mind, apparently. Lovely.',
  'bot.say.sanity.dry.2': 'Nerve is shot. Do not trust what I see.',

  /** The ghost is nearby but not close enough to run from yet. */
  'bot.say.near.steady.1': 'Something is near. Stay sharp.',
  'bot.say.near.steady.2': 'It is close. Keep your eyes up.',
  'bot.say.near.sharp.1': 'Ghost is close. Eyes up.',
  'bot.say.near.sharp.2': 'It is nearby \u2014 watch the corners.',
  'bot.say.near.nervy.1': 'I think it is near. Did you hear that?',
  'bot.say.near.nervy.2': 'It is close. I can feel it.',
  'bot.say.near.dry.1': 'It is nearby. Wonderful.',
  'bot.say.near.dry.2': 'Ghost is close. Keep moving.',

  /** The investigator lit the smudge. */
  'bot.say.smudge.steady.1': 'Smudge is burning in the {room}. Stay clear.',
  'bot.say.smudge.steady.2': 'Smoke is up in the {room} \u2014 it will back off.',
  'bot.say.smudge.sharp.1': 'Smoke down in the {room}. Move.',
  'bot.say.smudge.sharp.2': 'Burning the smudge in the {room} \u2014 keep clear.',
  'bot.say.smudge.nervy.1': 'Smoke in the {room}! Do not breathe it.',
  'bot.say.smudge.nervy.2': 'I lit the smudge in the {room}. Keep it away from us.',
  'bot.say.smudge.dry.1': 'Smoke in the {room}. Charming smell.',
  'bot.say.smudge.dry.2': 'Burning the stick in the {room}. Stay clear.',
} as const;
