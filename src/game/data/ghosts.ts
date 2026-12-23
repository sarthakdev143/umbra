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
 *  5. "sound" ids follow the pattern ghost_<id>_<idle|hunt|event>.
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
      idle: 'ghost_aswang_idle',
      hunt: 'ghost_aswang_hunt',
      event: 'ghost_aswang_event',
    },
  },
  {
    id: 'banshee',
    name: 'Banshee',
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
      idle: 'ghost_banshee_idle',
      hunt: 'ghost_banshee_hunt',
      event: 'ghost_banshee_event',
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
      idle: 'ghost_dayan_idle',
      hunt: 'ghost_dayan_hunt',
      event: 'ghost_dayan_event',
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
      idle: 'ghost_deildegast_idle',
      hunt: 'ghost_deildegast_hunt',
      event: 'ghost_deildegast_event',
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
      idle: 'ghost_demon_idle',
      hunt: 'ghost_demon_hunt',
      event: 'ghost_demon_event',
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
      'Always knows where the player is during a hunt, no matter what is in the way, and crosses the building at 3 m/s until it is within 2.42 m of its victim, where it drops to 0.4 m/s. It answers the Spirit Box with heavy breathing 33 percent of the time when asked from within one metre. It can barely be seen at close range: the shape is there, but it does not resolve until the torch finds it.',
    sound: {
      idle: 'ghost_deogen_idle',
      hunt: 'ghost_deogen_hunt',
      event: 'ghost_deogen_event',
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
      idle: 'ghost_gallu_idle',
      hunt: 'ghost_gallu_hunt',
      event: 'ghost_gallu_event',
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
      'Only shows itself in a D.O.T.S. state when no player is in the room, and its silhouette can only be seen through a Video Camera. It stays near its favourite room and rarely roams.',
    sound: {
      idle: 'ghost_goryo_idle',
      hunt: 'ghost_goryo_hunt',
      event: 'ghost_goryo_event',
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
      idle: 'ghost_hantu_idle',
      hunt: 'ghost_hantu_hunt',
      event: 'ghost_hantu_event',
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
      idle: 'ghost_jinn_idle',
      hunt: 'ghost_jinn_hunt',
      event: 'ghost_jinn_event',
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
      idle: 'ghost_kormos_idle',
      hunt: 'ghost_kormos_hunt',
      event: 'ghost_kormos_event',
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
      idle: 'ghost_mare_idle',
      hunt: 'ghost_mare_hunt',
      event: 'ghost_mare_event',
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
      idle: 'ghost_moroi_idle',
      hunt: 'ghost_moroi_hunt',
      event: 'ghost_moroi_event',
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
      idle: 'ghost_myling_idle',
      hunt: 'ghost_myling_hunt',
      event: 'ghost_myling_event',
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
      idle: 'ghost_obake_idle',
      hunt: 'ghost_obake_hunt',
      event: 'ghost_obake_event',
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
      idle: 'ghost_obambo_idle',
      hunt: 'ghost_obambo_hunt',
      event: 'ghost_obambo_event',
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
    sound: { idle: 'ghost_oni_idle', hunt: 'ghost_oni_hunt', event: 'ghost_oni_event' },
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
      'It cannot move while your torch is on it: the beam holds it still. It has no D.O.T.S. silhouette, so while it walks the building there is nothing to see. It is seen when it hunts, and the beam that holds it does not hide it. It answers the spirit box when you ask it a question. It hunts at 60 percent sanity until it has done enough, or sooner when its patience runs out, and then it comes at any sanity at all. What it does to fire is also its tell against the Mimic, whose fake orb otherwise leaves the same three readings.',
    sound: {
      idle: 'ghost_onryo_idle',
      hunt: 'ghost_onryo_hunt',
      event: 'ghost_onryo_event',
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
      idle: 'ghost_phantom_idle',
      hunt: 'ghost_phantom_hunt',
      event: 'ghost_phantom_event',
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
      idle: 'ghost_poltergeist_idle',
      hunt: 'ghost_poltergeist_hunt',
      event: 'ghost_poltergeist_event',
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
      idle: 'ghost_raiju_idle',
      hunt: 'ghost_raiju_hunt',
      event: 'ghost_raiju_event',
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
      idle: 'ghost_revenant_idle',
      hunt: 'ghost_revenant_hunt',
      event: 'ghost_revenant_event',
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
      idle: 'ghost_shade_idle',
      hunt: 'ghost_shade_hunt',
      event: 'ghost_shade_event',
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
      idle: 'ghost_spirit_idle',
      hunt: 'ghost_spirit_hunt',
      event: 'ghost_spirit_event',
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
      idle: 'ghost_thaye_idle',
      hunt: 'ghost_thaye_hunt',
      event: 'ghost_thaye_event',
    },
  },
  {
    id: 'the_mimic',
    name: 'The Mimic',
    evidence: ['freezing', 'spiritbox', 'uv', 'ball'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.5,
    huntSanityThreshold: 0.5,
    difficulty: 4,
    abilities: {},
    description:
      'Copies the abilities and traits of other ghost types one after another, changing behaviour every 30 seconds to two minutes. It always shows fake Ghost Orbs on top of its three real evidence types.',
    sound: {
      idle: 'ghost_the_mimic_idle',
      hunt: 'ghost_the_mimic_hunt',
      event: 'ghost_the_mimic_event',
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
      idle: 'ghost_the_twins_idle',
      hunt: 'ghost_the_twins_hunt',
      event: 'ghost_the_twins_event',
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
      idle: 'ghost_wraith_idle',
      hunt: 'ghost_wraith_hunt',
      event: 'ghost_wraith_event',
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
      idle: 'ghost_yokai_idle',
      hunt: 'ghost_yokai_hunt',
      event: 'ghost_yokai_event',
    },
  },
  {
    id: 'yurei',
    name: 'Yurei',
    evidence: ['dots', 'ball', 'freezing', 'smudge'] as EvidenceId[],
    speed: 1.7,
    aggression: 0.55,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: { drainsSanity: true },
    description:
      'Drains the sanity of nearby players and slams doors on them. Smudging it puts it down for a while.',
    sound: {
      idle: 'ghost_yurei_idle',
      hunt: 'ghost_yurei_hunt',
      event: 'ghost_yurei_event',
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
