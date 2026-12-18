/**
 * Umbra — the voices of the ghosts.
 *
 * Thirty ghosts, ninety voices: every ghost has an idle voice (the sound it
 * makes when it is around), a hunt voice (the cry it comes with) and an event
 * voice (the thing it does in the world). The roster names them
 * ghost_<id>_idle|hunt|event and the engine has to answer with something
 * that belongs to that ghost and not to the other twenty-nine.
 *
 * Before this table every ghost voice was the same cry pitched a little
 * differently, so the thirty of them were one sound in thirty costumes.
 *
 * A voice is four numbers:
 *
 *   register — the pitch the voice sits at, in Hz
 *   noise    — the colour of the breath in it
 *   decay    — how long the voice rings, in seconds
 *   timbre   — the shape of it
 *
 * Those four are the ghost's identity, and the three moments are three
 * different shapes of the same identity: the idle voice is the ghost
 * breathing near you, the hunt voice is the same throat opened up, and the
 * event voice is the same throat doing one thing.
 *
 * This module is pure data. The synthesiser that turns a profile into sound
 * lives in synthesis.ts; keeping the profiles here means they can be read,
 * compared and checked without an AudioContext.
 *
 * Depends on nothing but the noise colour and the shared voice contract.
 */

import type {
  GhostAudioCue,
  GhostAudioView,
  GhostVoiceMoment,
  GhostVoiceTimbre,
} from '../core/types';
import { GHOST_NOISES, type NoiseKind } from './synthesis.js';

/** The three moments a ghost has a voice for. */
export const GHOST_MOMENTS: readonly GhostMoment[] = ['idle', 'hunt', 'event'];

/** One of the three moments. */
export type GhostMoment = GhostVoiceMoment;

/** The shapes a ghost's voice can take. */
export type GhostTimbre = GhostVoiceTimbre;

/** Every shape a voice can take, for reading one back off the wire. */
export const GHOST_TIMBRES: readonly GhostTimbre[] = [
  'growl',
  'wail',
  'clatter',
  'whisper',
  'scream',
  'gurgle',
  'hum',
];

/** The four numbers that make a ghost sound like itself. */
export interface GhostVoiceProfile {
  /** The register: the pitch the voice sits at, in Hz. */
  readonly register: number;
  /** The colour of the breath in the voice. */
  readonly noise: NoiseKind;
  /** How long the voice rings, in seconds. */
  readonly decay: number;
  /** The shape of the voice. */
  readonly timbre: GhostTimbre;
  /** What the voice is, in one line, for the reader. */
  readonly note: string;
}

/**
 * Every ghost's voice.
 *
 * The registers are spread across the range so that the ghosts separate by
 * ear as well as by name: the Deogen is an engine under the floor and the
 * Banshee is a woman keening at the top of her voice.
 */
export const GHOST_VOICE_PROFILES: Readonly<Record<string, GhostVoiceProfile>> = {
  // Aswang — a dog that hunts like a man: a high, eager whimper.
  aswang: {
    register: 320,
    noise: 'white',
    decay: 0.9,
    timbre: 'whisper',
    note: 'a dog-like whimper, high and eager',
  },
  // Banshee — the female only: a keen that climbs and breaks.
  banshee: {
    register: 520,
    noise: 'white',
    decay: 2.6,
    timbre: 'wail',
    note: 'a female keen that climbs and breaks',
  },
  // Dayan — the other female only: a keen, but a lower and slower one.
  dayan: {
    register: 430,
    noise: 'pink',
    decay: 1.4,
    timbre: 'wail',
    note: 'a female keening, lower and slower than the Banshee',
  },
  // Deildegast — it comes up through the floor: a grinding howl from below.
  deildegast: {
    register: 78,
    noise: 'brown',
    decay: 2.2,
    timbre: 'growl',
    note: 'a low grinding howl from under the floor',
  },
  // Demon — the most dangerous thing in the game: a heavy snarl.
  demon: {
    register: 118,
    noise: 'brown',
    decay: 2.4,
    timbre: 'growl',
    note: 'a heavy snarl with a growl under it',
  },
  // Deogen — a lorry that wears a man: an engine and heavy breathing.
  deogen: {
    register: 62,
    noise: 'brown',
    decay: 3.2,
    timbre: 'hum',
    note: 'a lorry engine rumble with heavy breathing on top',
  },
  // Gallu — it changes temper: an enraged bellow that turns hoarse.
  gallu: {
    register: 104,
    noise: 'pink',
    decay: 1.6,
    timbre: 'growl',
    note: 'an enraged bellow that turns hoarse',
  },
  // Goryo — it will not resolve: a thin drone at the edge of hearing.
  goryo: {
    register: 260,
    noise: 'pink',
    decay: 1.0,
    timbre: 'hum',
    note: 'a thin, distant drone that will not resolve',
  },
  // Hantu — it breathes freezing air: a wet, slow, cold breath.
  hantu: {
    register: 150,
    noise: 'white',
    decay: 1.7,
    timbre: 'gurgle',
    note: 'a breath of freezing air, wet and slow',
  },
  // Jinn — it comes out of the desert wind: a hot, breathy shout.
  jinn: {
    register: 380,
    noise: 'white',
    decay: 1.1,
    timbre: 'scream',
    note: 'a hot, breathy shout of desert wind',
  },
  // Kormos — it hunts by ear: a low, patient call.
  kormos: {
    register: 92,
    noise: 'brown',
    decay: 1.5,
    timbre: 'growl',
    note: "a blind hunter's low, patient call",
  },
  // Mare — it loves the dark: a soft, mocking breath.
  mare: {
    register: 210,
    noise: 'pink',
    decay: 1.3,
    timbre: 'whisper',
    note: 'a soft, mocking breath in the dark',
  },
  // Moroi — it curses the one who asks: a keen with a curse in it.
  moroi: {
    register: 300,
    noise: 'pink',
    decay: 1.8,
    timbre: 'wail',
    note: 'a silver-thread keen with a curse in it',
  },
  // Myling — it mimics people, and is quiet while it hunts: a small, close voice.
  myling: {
    register: 340,
    noise: 'white',
    decay: 1.0,
    timbre: 'whisper',
    note: "a child's mimicry, small and close",
  },
  // Obake — it shifts and clicks: a shape that will not hold still.
  obake: {
    register: 240,
    noise: 'pink',
    decay: 1.2,
    timbre: 'clatter',
    note: 'a shape that clicks and shifts',
  },
  // Obambo — it changes mood: a wooden flute-like call.
  obambo: {
    register: 168,
    noise: 'white',
    decay: 1.6,
    timbre: 'wail',
    note: 'a wooden flute-like call',
  },
  // Oni — an iron demon: a roar with a floor to it.
  oni: {
    register: 126,
    noise: 'brown',
    decay: 2.0,
    timbre: 'growl',
    note: "an iron demon's roar",
  },
  // Onryo — the wrathful spirit: a breath that fades away.
  onryo: {
    register: 188,
    noise: 'white',
    decay: 2.1,
    timbre: 'wail',
    note: 'a fading breath of a vengeful spirit',
  },
  // Phantom — it hovers and takes no breath: an airless tone.
  phantom: {
    register: 280,
    noise: 'pink',
    decay: 1.4,
    timbre: 'hum',
    note: 'an airless, hovering tone',
  },
  // Poltergeist — it throws everything: a fast rattle of thrown things.
  poltergeist: {
    register: 196,
    noise: 'white',
    decay: 1.2,
    timbre: 'clatter',
    note: 'a fast rattle of thrown things',
  },
  // Raiju — it lives in live electronics: a crack of static and a short yell.
  raiju: {
    register: 340,
    noise: 'white',
    decay: 0.8,
    timbre: 'scream',
    note: 'a crack of static and a short yell',
  },
  // Revenant — it accelerates once it has you: a breathless snarl.
  revenant: {
    register: 74,
    noise: 'brown',
    decay: 2.3,
    timbre: 'growl',
    note: 'a breathless, accelerating snarl',
  },
  // Shade — it is shy: a murmur that will not come closer.
  shade: {
    register: 158,
    noise: 'pink',
    decay: 1.1,
    timbre: 'whisper',
    note: 'a shy murmur that will not come closer',
  },
  // Spirit — the classic ghost: a plain, mournful keen.
  spirit: {
    register: 205,
    noise: 'pink',
    decay: 1.5,
    timbre: 'wail',
    note: 'the classic ghost: a plain, mournful keen',
  },
  // Thaye — it ages: an old man's growl that gets older.
  thaye: {
    register: 132,
    noise: 'brown',
    decay: 1.9,
    timbre: 'growl',
    note: "an old man's growl that ages",
  },
  // The Mimic — it borrows other ghosts: a voice that is not quite its own.
  the_mimic: {
    register: 226,
    noise: 'pink',
    decay: 1.3,
    timbre: 'clatter',
    note: "a voice that borrows another ghost's",
  },
  // The Twins — they answer each other: two voices a semitone apart.
  the_twins: {
    register: 244,
    noise: 'pink',
    decay: 1.5,
    timbre: 'wail',
    note: 'two voices a semitone apart, answering',
  },
  // Wraith — it leaves no footfall: a sound with nothing under it.
  wraith: {
    register: 110,
    noise: 'white',
    decay: 1.7,
    timbre: 'hum',
    note: 'a sound with no footfall under it',
  },
  // Yokai — it answers a voice: a sharp cry.
  yokai: {
    register: 372,
    noise: 'white',
    decay: 1.0,
    timbre: 'scream',
    note: 'a sharp cry that answers a voice',
  },
  // Yurei — it drains and it slams doors: a low keening with a bang in it.
  yurei: {
    register: 246,
    noise: 'white',
    decay: 2.0,
    timbre: 'wail',
    note: 'a low keening with a door slam in it',
  },
};

/**
 * A profile for a ghost that is not in the table.
 *
 * The table covers every ghost in the roster, but a ghost added later must
 * still have a voice rather than silence, so one is derived from the name.
 * The derivation is a hash, so it is the same voice every time.
 */
export function profileFor(ghostId: string): GhostVoiceProfile {
  const key = (ghostId ?? '').trim().toLowerCase();
  const known = GHOST_VOICE_PROFILES[key];
  if (known) return known;

  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return {
    register: 70 + (h % 300),
    noise: GHOST_NOISES[(h >>> 8) % GHOST_NOISES.length],
    decay: 0.8 + ((h >>> 16) % 24) / 10,
    timbre: GHOST_TIMBRES[(h >>> 4) % GHOST_TIMBRES.length],
    note: 'a derived voice for a ghost with no profile of its own',
  };
}

/**
 * The full set of numbers a ghost voice is synthesised from.
 *
 * These are the parameters, not a description of them: the synthesiser reads
 * every one of them, so comparing two of these compares the two sounds. The
 * sound itself is the cue; the id and the note are the ghost it belongs to.
 */
export interface GhostVoiceParams extends GhostAudioCue {
  /** The ghost the voice belongs to. */
  readonly ghostId: string;
  /** What the voice is, in one line. */
  readonly note: string;
}

/** The shape of each of the three moments. */
interface MomentRecipe {
  /** The multiplier on the ghost's register. */
  readonly register: number;
  /** The attack, in seconds. */
  readonly attack: number;
  /** The peak gain. */
  readonly peak: number;
  /** The sweep as a fraction of the register. */
  readonly sweep: number;
  /** The growl rate, in Hz. */
  readonly growl: number;
  /** The length as a fraction of the decay. */
  readonly length: number;
}

/**
 * The three moments.
 *
 * They are the same throat in three states, and they must never be the same
 * sound: the idle voice is the ghost breathing near you, the hunt voice is
 * that throat opened all the way, and the event voice is that throat busy
 * with one thing.
 */
const MOMENT_RECIPE: Readonly<Record<GhostMoment, MomentRecipe>> = {
  // Around: quiet, slow, close. You hear it before you see it.
  idle: {
    register: 0.78,
    attack: 0.08,
    peak: 0.22,
    sweep: -0.18,
    growl: 4.5,
    length: 0.5,
  },
  // The hunt: loud, fast, and it climbs before it falls away.
  hunt: {
    register: 1.4,
    attack: 0.012,
    peak: 0.9,
    sweep: 0.55,
    growl: 8,
    length: 1.15,
  },
  // The event: short, low and busy — the thing it did in the world.
  event: {
    register: 0.55,
    attack: 0.02,
    peak: 0.6,
    sweep: -0.35,
    growl: 6,
    length: 0.8,
  },
};

function clampRange(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * The numbers of one voice, from the profile and the moment.
 *
 * This is the encode half of the wire form: what comes out is the sound, with
 * nothing in it that names the ghost that makes it. The profile is the
 * ghost's identity and the moment is the state that throat is in, so the
 * three voices of one ghost are three cues off one profile.
 */
export function encodeGhostVoiceCue(
  moment: GhostMoment,
  profile: GhostVoiceProfile,
): GhostAudioCue {
  const recipe = MOMENT_RECIPE[moment];
  return {
    moment,
    register: profile.register * recipe.register,
    noise: profile.noise,
    decay: profile.decay,
    timbre: profile.timbre,
    attack: recipe.attack,
    peak: recipe.peak,
    sweep: profile.register * recipe.sweep,
    f1: clampRange(profile.register * 2.4, 160, 1400),
    f2: clampRange(profile.register * 6.2, 520, 4200),
    growl: recipe.growl,
    hits: moment === 'event' && profile.timbre === 'clatter' ? 5 : 0,
    length: profile.decay * recipe.length,
  };
}

/**
 * The parameters of one ghost voice.
 *
 * Returns null when the id is not a ghost voice at all.
 */
export function ghostVoiceParams(voiceId: string): GhostVoiceParams | null {
  const parsed = parseGhostVoiceId(voiceId);
  if (!parsed) return null;
  const profile = profileFor(parsed.ghostId);
  return {
    ghostId: parsed.ghostId,
    ...encodeGhostVoiceCue(parsed.moment, profile),
    note: profile.note,
  };
}

/** The numbers a cue is made of, so a cue off the wire is checked whole. */
const CUE_NUMBERS = [
  'register',
  'decay',
  'attack',
  'peak',
  'sweep',
  'f1',
  'f2',
  'growl',
  'hits',
  'length',
] as const;

/**
 * Read a cue back off the wire.
 *
 * A cue arrives as JSON from another machine, so it is checked before it is
 * used: a moment that is not a moment, a colour that is not a colour or a
 * number that is not a finite number is no cue at all, and the caller keeps
 * the sound it already had. No roster id is read here, because a cue has none
 * and the machine that plays it is not told which ghost it belongs to.
 */
export function decodeGhostAudioCue(value: unknown): GhostAudioCue | null {
  if (typeof value !== 'object' || value === null) return null;
  const cue = value as Record<string, unknown>;
  const { moment, noise, timbre } = cue;
  if (typeof moment !== 'string' || !GHOST_MOMENTS.includes(moment as GhostMoment)) {
    return null;
  }
  if (typeof noise !== 'string' || !GHOST_NOISES.includes(noise as NoiseKind)) {
    return null;
  }
  if (typeof timbre !== 'string' || !GHOST_TIMBRES.includes(timbre as GhostTimbre)) {
    return null;
  }
  const numbers = {} as Record<(typeof CUE_NUMBERS)[number], number>;
  for (const key of CUE_NUMBERS) {
    const n = cue[key];
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    numbers[key] = n;
  }
  // Written back in the order a cue is encoded in, so the same voice is the
  // same JSON whoever wrote it.
  return {
    moment: moment as GhostMoment,
    register: numbers.register,
    noise: noise as NoiseKind,
    decay: numbers.decay,
    timbre: timbre as GhostTimbre,
    attack: numbers.attack,
    peak: numbers.peak,
    sweep: numbers.sweep,
    f1: numbers.f1,
    f2: numbers.f2,
    growl: numbers.growl,
    hits: numbers.hits,
    length: numbers.length,
  };
}

/**
 * The three voices of a ghost, read off its roster entry.
 *
 * The roster names a ghost's voices ghost_<id>_<moment>, and the moment in
 * the name is the last word in it: the name is read once, here on the host,
 * and what comes out is the numbers. Nothing downstream is told which ghost
 * it is. Returns null when the sound ids are not the three ghost voices of
 * one ghost, so the caller keeps the id it already had.
 */
export function ghostAudioView(sound: {
  idle: string;
  hunt: string;
  event: string;
}): GhostAudioView | null {
  const idle = cueOfMoment(sound.idle, 'idle');
  const hunt = cueOfMoment(sound.hunt, 'hunt');
  const event = cueOfMoment(sound.event, 'event');
  if (!idle || !hunt || !event) return null;
  return { idle, hunt, event };
}

/** The cue of one voice id, when the id is that moment of a ghost voice. */
function cueOfMoment(voiceId: string, moment: GhostMoment): GhostAudioCue | null {
  const parsed = parseGhostVoiceId(voiceId);
  if (!parsed || parsed.moment !== moment) return null;
  return encodeGhostVoiceCue(moment, profileFor(parsed.ghostId));
}

/**
 * Split a ghost voice id into the ghost and the moment.
 *
 * The ghost's own id may contain underscores ("the_twins"), so the moment is
 * taken from the end rather than the middle.
 */
export function parseGhostVoiceId(
  voiceId: string,
): { ghostId: string; moment: GhostMoment } | null {
  const m = /^ghost_(.+)_([a-z]+)$/i.exec((voiceId ?? '').trim());
  if (!m) return null;
  const moment = m[2].toLowerCase();
  if (!GHOST_MOMENTS.includes(moment as GhostMoment)) return null;
  return { ghostId: m[1].toLowerCase(), moment: moment as GhostMoment };
}
