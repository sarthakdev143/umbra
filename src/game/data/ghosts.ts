/**
 * Ghost roster.
 *
 * The roster follows the real in-game journal order (alphabetical) of the
 * current live game: 30 ghost types, Aswang through Yurei. The evidence sets,
 * strengths and weaknesses are taken verbatim from the Phasmophobia wiki pages
 * of each ghost (see docs/reference/mechanics.md for the source URLs).
 *
 * RULES the rest of the code base may rely on:
 *  1. The FIRST three entries of "evidence" are the canonical identifying set.
 *     As sets they are unique per ghost, exactly like the real game - but the
 *     board rules over the FULL list, not the three, and three ghosts are
 *     told apart from The Mimic only by their tell: the Mimic's fake orb
 *     makes its full list (freezing, spiritbox, uv, ball) a superset of
 *     Hantu's three and Onryo's three, and Kormos's three likewise.
 *  2. Any further entries are "tell" evidence that the real game documents
 *     for that ghost (fingerprints, footprints, flame, salt, doll, light
 *     flicker, smudge burn). A tell never identifies a ghost on its own, but
 *     for Hantu (salt), Onryo (candle) and Kormos (fingerprints) the tell is
 *     what separates them from the Mimic, so those three are named by
 *     three-plus-tell, not by three alone.
 *  3. "speed" is the ghost's roaming speed in m/s. The hunt speed is
 *     worked out by the engine: the shared base, scaled by the ghost's own
 *     aggression and difficulty, and then by the ghost's own rule if it has
 *     one.
 *  4. "huntSanityThreshold" is the average team sanity (0..1) at or below
 *     which the ghost may start a hunt. 0.5 is the real game's default.
 *  5. "sound" ids are opaque voice tokens, voice-<hash>-<idle|hunt|event>:
 *     the ghost's own voice id never names its roster id on the wire.
 */

import type { GhostDef } from './schema';
import type { EvidenceId } from './evidence';

const GHOST_LIST = [
  {
    id: 'aswang',
    name: 'Aswang',
    evidence: ['dots', 'freezing', 'writing'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.75,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'It speeds up faster than any other ghost while you are looking at it, topping out at 2.53 m/s after 8.7 seconds, and it hunts with no grace period at all.',
    sound: {
      idle: 'voice-uajia2-idle',
      hunt: 'voice-uajia2-hunt',
      event: 'voice-uajia2-event',
    },
  },
  {
    id: 'banshee',
    name: 'Nishi',
    evidence: ['dots', 'ball', 'uv'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.65,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'It picks one investigator and leaves the rest of the team alone while that one is alive. It sings more often than the other ghosts do, and it is female only.',
    voice: 'female',
    sound: {
      idle: 'voice-1h5t0tb-idle',
      hunt: 'voice-1h5t0tb-hunt',
      event: 'voice-1h5t0tb-event',
    },
  },
  {
    id: 'dayan',
    name: 'Dayan',
    evidence: ['emf5', 'ball', 'spiritbox'] as EvidenceId[],
    speed: 2.25,
    aggression: 0.65,
    huntSanityThreshold: 0.65,
    difficulty: 3,
    abilities: {},
    description:
      'Moves at a fixed 2.25 m/s while a player is moving within 10 metres and 1.2 m/s while that player stands still. It is female only.',
    voice: 'female',
    sound: {
      idle: 'voice-c4g87i-idle',
      hunt: 'voice-c4g87i-hunt',
      event: 'voice-c4g87i-event',
    },
  },
  {
    id: 'deildegast',
    name: 'Deildegast',
    evidence: ['dots', 'writing', 'emf5'] as EvidenceId[],
    speed: 3,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'Hunts at a fixed speed between 0.4 and 3 m/s. It starts very fast and slows by 0.1 m/s for every unique prop the players move.',
    sound: {
      idle: 'voice-llk7mn-idle',
      hunt: 'voice-llk7mn-hunt',
      event: 'voice-llk7mn-event',
    },
  },
  {
    id: 'demon',
    name: 'Demon',
    evidence: ['writing', 'uv', 'freezing', 'smudge'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.95,
    huntSanityThreshold: 0.7,
    difficulty: 5,
    abilities: {
      hideFromSpiritBox: true,
    },
    description:
      'It hunts at 70 percent sanity, or sooner when its patience runs out; it barely waits between hunts, and it can rarely start a hunt at any sanity at all. Incense holds it off for a shorter time than it holds off the others, and its crucifix reaches half again as far as the placement indicator says.',
    sound: {
      idle: 'voice-1lvp8co-idle',
      hunt: 'voice-1lvp8co-hunt',
      event: 'voice-1lvp8co-event',
    },
  },
  {
    id: 'deogen',
    name: 'Deogen',
    evidence: ['dots', 'writing', 'spiritbox'] as EvidenceId[],
    speed: 3,
    aggression: 0.85,
    huntSanityThreshold: 0.4,
    difficulty: 5,
    abilities: {},
    description:
      'Always knows where the player is during a hunt, no matter what is in the way, and crosses the building at 3 m/s until it is within 2.42 m of its victim, where it drops to 0.4 m/s. It answers the Akashvani with heavy breathing 33 percent of the time when asked from within one metre. It can barely be seen at close range: the shape is there, but it does not resolve until the torch finds it.',
    sound: {
      idle: 'voice-1iap037-idle',
      hunt: 'voice-1iap037-hunt',
      event: 'voice-1iap037-event',
    },
  },
  {
    id: 'gallu',
    name: 'Gallu',
    evidence: ['emf5', 'uv', 'spiritbox', 'salt'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.7,
    huntSanityThreshold: 0.6,
    difficulty: 3,
    abilities: {},
    description:
      'Switches between an enraged and a weakened state: it becomes more aggressive when the investigators use a crucifix, incense or salt, and calms down again after a hunt. An enraged Gallu walks over salt piles without disturbing them.',
    sound: {
      idle: 'voice-ejs53k-idle',
      hunt: 'voice-ejs53k-hunt',
      event: 'voice-ejs53k-event',
    },
  },
  {
    id: 'goryo',
    name: 'Goryo',
    evidence: ['dots', 'emf5', 'uv'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.5,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: {
      hideFromSpiritBox: true,
    },
    description:
      'Only shows itself in a Darpan Chhaya state when no player is in the room, and its silhouette can only be seen through a Video Camera. It stays near its favourite room and rarely roams.',
    sound: {
      idle: 'voice-1bhkqaz-idle',
      hunt: 'voice-1bhkqaz-hunt',
      event: 'voice-1bhkqaz-event',
    },
  },
  {
    id: 'hantu',
    name: 'Hantu',
    evidence: ['ball', 'uv', 'freezing', 'salt'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {
      hideFromSpiritBox: true,
      stealsSalt: true,
    },
    description:
      'It is slow in a warm room and quick in a cold one, and it reads the temperature of the room it is standing in. On a hunt with the power off you can hear it breathing. It takes the salt the investigators pour out and puts it down somewhere else, and it never lights a lamp. Disturbed salt is also its tell against the Mimic, whose fake orb otherwise leaves the same three readings.',
    sound: {
      idle: 'voice-1qeuyn-idle',
      hunt: 'voice-1qeuyn-hunt',
      event: 'voice-1qeuyn-event',
    },
  },
  {
    id: 'jinn',
    name: 'Jinn',
    evidence: ['emf5', 'uv', 'freezing', 'light'] as EvidenceId[],
    speed: 2.5,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {
      hideFromSpiritBox: true,
      drainsSanity: true,
    },
    description:
      'Travels at a fixed 2.5 m/s whenever it can see a player more than 3 metres away and the power is on. It bleeds the nerve off everybody near it, and every so often it takes a quarter of it in one go from somebody in the same room or within 3 metres.',
    sound: {
      idle: 'voice-1hb5zc8-idle',
      hunt: 'voice-1hb5zc8-hunt',
      event: 'voice-1hb5zc8-event',
    },
  },
  {
    id: 'kormos',
    name: 'Kormos',
    evidence: ['ball', 'spiritbox', 'uv', 'fingerprints'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {},
    description:
      'Hunts by sound rather than sight: it detects sprinting players from 30 m, walking from 15 m and crouching from 10 m, and it comes at 70 percent sanity while somebody nearby is running - or sooner, when its patience runs out. It finds you by ear and not by eye. Fingerprints are also its tell against the Mimic, whose fake orb otherwise leaves the same three readings.',
    sound: {
      idle: 'voice-2n7i0w-idle',
      hunt: 'voice-2n7i0w-hunt',
      event: 'voice-2n7i0w-event',
    },
  },
  {
    id: 'mare',
    name: 'Mare',
    evidence: ['writing', 'ball', 'spiritbox', 'light', 'footprints'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.6,
    huntSanityThreshold: 0.6,
    difficulty: 4,
    abilities: {},
    description:
      'Loves the dark: it hunts at 60 percent sanity in an unlit room and 40 percent in a lit one - or sooner, when its patience runs out. It puts the lights out more often than the other ghosts do, and it never puts one back on.',
    sound: {
      idle: 'voice-1n8e9be-idle',
      hunt: 'voice-1n8e9be-hunt',
      event: 'voice-1n8e9be-event',
    },
  },
  {
    id: 'moroi',
    name: 'Moroi',
    evidence: ['writing', 'freezing', 'spiritbox', 'smudge'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { drainsSanity: true },
    description:
      'Hunts faster the lower the average team sanity is and can curse the player who asked it a question, making them lose sanity far quicker. Incense blinds it for 50 percent longer than other ghosts.',
    sound: {
      idle: 'voice-vztpzp-idle',
      hunt: 'voice-vztpzp-hunt',
      event: 'voice-vztpzp-event',
    },
  },
  {
    id: 'myling',
    name: 'Myling',
    evidence: ['writing', 'emf5', 'uv'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.45,
    huntSanityThreshold: 0.5,
    difficulty: 2,
    abilities: { hideFromSpiritBox: true, mimicsVoice: true },
    description:
      'It is vocal, but you will not hear it from far off: its footsteps and its voice carry 12 m and no further, where the other ghosts carry 20 m. It makes a paranormal noise between 64 and 127 seconds, where the rest of the building waits between 80 and 127 seconds.',
    sound: {
      idle: 'voice-f5goc3-idle',
      hunt: 'voice-f5goc3-hunt',
      event: 'voice-f5goc3-event',
    },
  },
  {
    id: 'obake',
    name: 'Obake',
    evidence: ['emf5', 'ball', 'uv', 'fingerprints', 'footprints'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.45,
    huntSanityThreshold: 0.5,
    difficulty: 2,
    abilities: { hideFromSpiritBox: true },
    description:
      'Interacts with objects in a way that makes fingerprints disappear faster, sometimes leaves no fingerprints at all and sometimes leaves a unique fingerprint pattern. It can briefly blink out of sight while hunting: for a moment the shape you were following is not there.',
    sound: {
      idle: 'voice-1rjce3v-idle',
      hunt: 'voice-1rjce3v-hunt',
      event: 'voice-1rjce3v-event',
    },
  },
  {
    id: 'obambo',
    name: 'Obambo',
    evidence: ['writing', 'uv', 'dots'] as EvidenceId[],
    speed: 1.445,
    aggression: 0.65,
    huntSanityThreshold: 0.65,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'Alternates between a calm state (1.445 m/s, hunts at 10 percent sanity) and an aggressive state (1.955 m/s, hunts at 65 percent sanity), or sooner in either state when its patience runs out. Hunts started while aggressive are shorter.',
    sound: {
      idle: 'voice-1aaxjqx-idle',
      hunt: 'voice-1aaxjqx-hunt',
      event: 'voice-1aaxjqx-event',
    },
  },
  {
    id: 'oni',
    name: 'Oni',
    evidence: ['dots', 'emf5', 'freezing'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.7,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'More active the closer players are and more visible while hunting, and it drains double sanity when it touches a player during a ghost event. It never performs the airball ghost event.',
    sound: {
      idle: 'voice-1grdt8b-idle',
      hunt: 'voice-1grdt8b-hunt',
      event: 'voice-1grdt8b-event',
    },
  },
  {
    id: 'onryo',
    name: 'Onryo',
    evidence: ['ball', 'freezing', 'spiritbox', 'candle'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.7,
    huntSanityThreshold: 0.6,
    difficulty: 4,
    abilities: { cannotMoveInLight: true },
    description:
      'It cannot move while your torch is on it: the beam holds it still. It has no Darpan Chhaya silhouette, so while it walks the building there is nothing to see. It is seen when it hunts, and the beam that holds it does not hide it. It answers the Akashvani when you ask it a question. It hunts at 60 percent sanity until it has done enough, or sooner when its patience runs out, and then it comes at any sanity at all. What it does to fire is also its tell against the Chhalava, whose fake orb otherwise leaves the same three readings.',
    sound: {
      idle: 'voice-12nj4py-idle',
      hunt: 'voice-12nj4py-hunt',
      event: 'voice-12nj4py-event',
    },
  },
  {
    id: 'phantom',
    name: 'Phantom',
    evidence: ['dots', 'uv', 'spiritbox'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.5,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: {},
    description:
      'Looking at it while it is manifesting drains sanity, it walks to a random player every now and then, and it stays invisible for longer periods during a hunt. Photographing or filming it makes it temporarily invisible.',
    sound: {
      idle: 'voice-18qvj1e-idle',
      hunt: 'voice-18qvj1e-hunt',
      event: 'voice-18qvj1e-event',
    },
  },
  {
    id: 'poltergeist',
    name: 'Poltergeist',
    evidence: ['writing', 'uv', 'spiritbox', 'fingerprints', 'doll'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.7,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: {},
    description:
      'Throws several objects at once and with great force, and each throw drains sanity. It is the only ghost that always throws during a hunt, and it is powerless in rooms with nothing to throw.',
    sound: {
      idle: 'voice-1vfaumt-idle',
      hunt: 'voice-1vfaumt-hunt',
      event: 'voice-1vfaumt-event',
    },
  },
  {
    id: 'raiju',
    name: 'Raiju',
    evidence: ['dots', 'emf5', 'ball', 'light'] as EvidenceId[],
    speed: 2.5,
    aggression: 0.65,
    // The real game hunts it at 65 percent while there is live equipment
    // about and at the usual 50 percent otherwise.
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'Moves at a fixed 2.5 m/s while the investigators have their kit out within 10 metres of it, and hunts at 65 percent sanity while the equipment is near - or sooner, when its patience runs out. It never puts the power off.',
    sound: {
      idle: 'voice-reg5pa-idle',
      hunt: 'voice-reg5pa-hunt',
      event: 'voice-reg5pa-event',
    },
  },
  {
    id: 'revenant',
    name: 'Revenant',
    evidence: ['ball', 'freezing', 'writing'] as EvidenceId[],
    speed: 3,
    aggression: 0.8,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'Moves at 1 m/s while it has not detected a player and at 3 m/s the moment it does, then decelerates back down.',
    sound: {
      idle: 'voice-1o2z9ru-idle',
      hunt: 'voice-1o2z9ru-hunt',
      event: 'voice-1o2z9ru-event',
    },
  },
  {
    id: 'shade',
    name: 'Shade',
    evidence: ['emf5', 'freezing', 'writing'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.35,
    huntSanityThreshold: 0.35,
    difficulty: 1,
    abilities: { hideFromSpiritBox: true },
    description:
      'A very shy ghost: while any player shares its room it will not hunt and it will not work the world over, and it would rather the room were empty. It hunts at 35 percent sanity, the lowest in the building - or sooner, when its patience runs out.',
    sound: {
      idle: 'voice-1c5rb0q-idle',
      hunt: 'voice-1c5rb0q-hunt',
      event: 'voice-1c5rb0q-event',
    },
  },
  {
    id: 'spirit',
    name: 'Spirit',
    evidence: ['emf5', 'writing', 'spiritbox', 'smudge'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.35,
    huntSanityThreshold: 0.5,
    difficulty: 1,
    abilities: {},
    description:
      'The classic ghost, with no special strengths. Incense stops it hunting for 180 seconds, longer than for any other ghost.',
    sound: {
      idle: 'voice-1izmrxk-idle',
      hunt: 'voice-1izmrxk-hunt',
      event: 'voice-1izmrxk-event',
    },
  },
  {
    id: 'thaye',
    name: 'Thaye',
    evidence: ['dots', 'writing', 'ball'] as EvidenceId[],
    speed: 2.75,
    aggression: 0.75,
    huntSanityThreshold: 0.75,
    difficulty: 4,
    abilities: { hideFromSpiritBox: true },
    description:
      'Very active at the start of a contract and slow and quiet once it has aged. Its hunt speed starts at 2.75 m/s and drops by 0.175 m/s per age step to 1 m/s, and its sanity threshold starts at 75 percent and drops to 15 percent as it ages - or it comes sooner, when its patience runs out.',
    sound: {
      idle: 'voice-15f4mi-idle',
      hunt: 'voice-15f4mi-hunt',
      event: 'voice-15f4mi-event',
    },
  },
  {
    id: 'the_mimic',
    name: 'Chhalava',
    evidence: ['freezing', 'spiritbox', 'uv', 'ball'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.5,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {},
    description:
      'Copies the abilities and traits of other ghost types one after another, changing behaviour every 30 seconds to two minutes. It always shows fake Ghost Orbs on top of its three real evidence types.',
    sound: {
      idle: 'voice-1u4e6ka-idle',
      hunt: 'voice-1u4e6ka-hunt',
      event: 'voice-1u4e6ka-event',
    },
  },
  {
    id: 'the_twins',
    name: 'The Twins',
    evidence: ['emf5', 'spiritbox', 'freezing'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.6,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: {},
    description:
      'Two spirits that mimic each other and alternate their attacks to confuse their prey, one slow and one fast. They are one ghost in the building, so they never work two rooms at once and only one of them hunts at a time.',
    sound: {
      idle: 'voice-15stin8-idle',
      hunt: 'voice-15stin8-hunt',
      event: 'voice-15stin8-event',
    },
  },
  {
    id: 'wraith',
    name: 'Wraith',
    evidence: ['dots', 'emf5', 'spiritbox'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.5,
    huntSanityThreshold: 0.5,
    difficulty: 2,
    abilities: { teleports: true },
    description:
      'You cannot hear where it is: it makes no footsteps at all. It teleports to a random investigator and becomes active near them. It never disturbs the salt you pour out, and no salt ever slows it down.',
    sound: {
      idle: 'voice-r0tndy-idle',
      hunt: 'voice-r0tndy-hunt',
      event: 'voice-r0tndy-event',
    },
  },
  {
    id: 'yokai',
    name: 'Yokai',
    evidence: ['dots', 'ball', 'spiritbox'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.7,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {},
    description:
      'Talking in the same room temporarily raises its hunt sanity threshold to 80 percent - or it comes sooner, when its patience runs out. During a hunt it can only pick you up within 8 metres.',
    sound: {
      idle: 'voice-199cc-idle',
      hunt: 'voice-199cc-hunt',
      event: 'voice-199cc-event',
    },
  },
  {
    id: 'yurei',
    name: 'Churel',
    evidence: ['dots', 'ball', 'freezing', 'smudge'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.55,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: { drainsSanity: true },
    description:
      'Drains the sanity of nearby players and slams doors on them. Smudging it puts it down for a while.',
    sound: {
      idle: 'voice-165nidt-idle',
      hunt: 'voice-165nidt-hunt',
      event: 'voice-165nidt-event',
    },
  },
] as const satisfies readonly GhostDef[];

/** Mutable roster consumed by the match system and the journal. */
export const GHOST_ROSTER: GhostDef[] = [...GHOST_LIST];

/** Stable literal union of ghost ids. */
export type GhostId = (typeof GHOST_LIST)[number]['id'];

/** Look a ghost up by id. Returns undefined for unknown ids. */
export function getGhost(id: string): GhostDef | undefined {
  return GHOST_ROSTER.find((g) => g.id === id);
}

/** Look a ghost up by its display name, case-insensitively. */
export function getGhostByName(name: string): GhostDef | undefined {
  const needle = name.trim().toLowerCase();
  return GHOST_ROSTER.find((g) => g.name.toLowerCase() === needle);
}
