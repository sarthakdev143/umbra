/**
 * Umbra — the world event to sound mapping.
 *
 * This module is pure data plus two resolvers: it never touches the audio
 * engine, so the mapping can be printed, reviewed and tested on its own.
 *
 * Two kinds of sound exist:
 *
 *  - `local`   — the player hears it in their own head (their footsteps,
 *                 their tools, their own doors).
 *  - `spatial` — the sound lives in the world and is positioned, so the
 *                 player can locate the ghost by ear.
 *
 * Every ghost sound is spatial and is placed on the event position, falling
 * back to the ghost's own position.
 *
 * Each id names a procedural generator built into the engine. A sound that
 * is only a recording is a sound nobody hears until the asset pipeline has
 * run, and the pipeline runs on the build server, so every sound in this
 * table is synthesised. The engine still prefers a recording when one is
 * published, so these are the floor and not the ceiling. A sound with a
 * recording behind it is marked 'recorded'; the engine tries the recording
 * and falls back to the synthesiser, so the table never names silence.
 *
 * The duration is how long the sound plays. The engine keeps a spatial
 * source alive until the caller stops it, so the director uses this to
 * release every spatial one-shot it plays.
 *
 * Depends only on src/audio/footsteps.ts, src/audio/ghost-voices.ts and the
 * shared Vec3 type.
 */

import { FOOTSTEP_SURFACES } from '../../audio/footsteps.js';
import { ghostVoiceParams } from '../../audio/ghost-voices.js';
import { getGenerator } from '../../audio/synthesis.js';
import type { AudioSubBus } from '../../audio/index.js';
import type { Vec3 } from '../../core/types.js';
import { momentForEvent, voiceFor } from './voices.js';

/** Where a sound is heard. */
export type SoundSpace = 'local' | 'spatial';

/** Where a sound comes from. */
export type SoundSource = 'procedural' | 'recorded';

export interface EventSound {
  /** Engine sound id (procedural generator name or recorded asset id). */
  readonly id: string;
  /** 'local' = in the player's head, 'spatial' = positioned in the world. */
  readonly space: SoundSpace;
  /** Linear gain. */
  readonly gain: number;
  /** Playback rate multiplier (1 = normal). */
  readonly rate: number;
  /** Procedural generator or recorded asset. */
  readonly source: SoundSource;
  /** How long the sound plays, in seconds. */
  readonly duration: number;
  /**
   * The bus the sound plays on.
   *
   * The mix says that the ghost's own voice is over everything else, and
   * that is a bus: the voice bus. Everything else is on the effects bus,
   * with the room and its beds on the ambience bus.
   */
  readonly bus: AudioSubBus;
}

interface SoundOptions {
  space?: SoundSpace;
  gain?: number;
  rate?: number;
  duration?: number;
  bus?: AudioSubBus;
}

/** A sound synthesised by the engine. */
function proc(id: string, opts: SoundOptions = {}): EventSound {
  // The registry is what the engine plays; a continuous generator has no
  // finite length, so the engine gives a one-shot CONTINUOUS_ONE_SHOT_MS.
  // opts.duration is ignored whenever a generator exists for the id.
  const generator = getGenerator(id);
  const duration = generator ? Math.min(generator.duration, 4) : (opts.duration ?? 1);
  return {
    id,
    space: opts.space ?? 'local',
    gain: opts.gain ?? 1,
    rate: opts.rate ?? 1,
    source: 'procedural',
    duration,
    bus: opts.bus ?? 'sfx',
  };
}

/** One world event and the sounds it makes. */
export interface EventRule {
  /** The sound the event makes by default. */
  readonly sounds: readonly EventSound[];
  /** Overrides keyed by the flavour of the event. */
  readonly variants?: Readonly<Record<string, readonly EventSound[]>>;
}

/**
 * The sound a ghost makes, by the event it makes it on.
 *
 * The ghost names the event it is performing — 'writing', 'scream',
 * 'teleport' — and the event table names the sounds. The two never met, so
 * every ghost noise came out as the spirit box's response.
 */
const GHOST_EVENT_SOUNDS: Readonly<Record<string, string>> = {
  writing: 'whisper',
  spiritbox: 'whisper',
  teleport: 'footsteps',
  objectMove: 'footsteps',
  huntStart: 'shout',
  scream: 'shout',
};

/**
 * The mapping table.
 *
 * Read it as: "when the world says X, the player hears Y".
 *
 * Every kind the world can raise (see WorldEventKind) is here, and so are
 * the moments that bracket a contract: the van, the truck, the bell, and the
 * contract starting and ending.
 */
export const EVENT_TABLE: Record<string, EventRule> = {
  /* A footstep in the world — the ghost's, or another player's. */
  footstep: {
    sounds: [proc('footstep:wood', { space: 'spatial', gain: 0.5, duration: 1 })],
  },

  /* A door. The variant picks the flavour of the movement. */
  door: {
    sounds: [proc('doorCreak', { space: 'spatial', gain: 0.7, duration: 1.25 })],
    variants: {
      open: [
        proc('doorCreak', { space: 'spatial', gain: 0.7, rate: 1.05, duration: 1.25 }),
      ],
      close: [
        proc('doorCreak', { space: 'spatial', gain: 0.5, rate: 0.9, duration: 1.25 }),
      ],
      creak: [
        proc('doorCreak', { space: 'spatial', gain: 0.8, rate: 0.78, duration: 1.25 }),
      ],
      slam: [
        proc('doorSlam', { space: 'spatial', gain: 0.9, duration: 0.6 }),
        proc('doorCreak', { space: 'spatial', gain: 0.6, rate: 0.7, duration: 1.25 }),
      ],
    },
  },

  /* A thrown object — the whoosh of it going past, then the landing. */
  objectThrow: {
    sounds: [
      proc('throwWhoosh', { space: 'spatial', gain: 0.5, duration: 0.45 }),
      proc('toyDrop', { space: 'spatial', gain: 0.6, duration: 0.35 }),
    ],
  },

  /* A chair dragged across the floor — legs squealing on the boards. */
  chairScrape: {
    sounds: [proc('chairScrape', { space: 'spatial', gain: 0.55, duration: 0.75 })],
  },

  /* Something broken — the crack, then the pieces on the floor. */
  objectBreak: {
    sounds: [
      proc('glassBreak', { space: 'spatial', gain: 0.8, duration: 0.6 }),
      proc('debrisScatter', { space: 'spatial', gain: 0.45, duration: 0.7 }),
    ],
  },

  /* The lights stutter: a mains hum that keeps being interrupted. */
  lightFlicker: {
    sounds: [proc('flickerHum', { space: 'local', gain: 0.55, duration: 1 })],
  },

  /* The ghost's signature tells: the ball, the candle, the doll. */
  ghostBall: {
    sounds: [proc('ballRoll', { space: 'spatial', gain: 0.6, duration: 1.8 })],
  },
  ghostCandle: {
    sounds: [proc('candleOut', { space: 'spatial', gain: 0.6, duration: 0.7 })],
  },
  ghostDoll: {
    sounds: [proc('dollAppear', { space: 'spatial', gain: 0.7, duration: 1.1 })],
  },

  /* An investigator raised a crucifix. */
  crucifix: {
    sounds: [proc('crucifixBurn', { space: 'local', gain: 0.7, duration: 2 })],
  },

  /* The investigator is near the hidden objective. */
  objectiveHint: {
    sounds: [proc('heartbeat_single', { space: 'local', gain: 0.8, duration: 1.2 })],
  },

  /* A sealed relic refused the pickup: a dull mechanical click. */
  objectiveSealed: {
    sounds: [proc('switchClick', { space: 'local', gain: 0.6, duration: 0.12 })],
  },

  /* A carried urn rattles under sustained sprinting: stop before it breaks. */
  objectiveWarn: {
    sounds: [proc('switchClick', { space: 'local', gain: 0.8, duration: 0.12 })],
  },

  /* The investigator picked the objective up: handled, weighty, spatial. */
  objectivePickup: {
    sounds: [
      proc('switchClick', { space: 'spatial', gain: 0.55, duration: 0.25 }),
      proc('debrisScatter', { space: 'spatial', gain: 0.25, duration: 0.2 }),
    ],
    variants: {
      urn: [proc('glassBreak', { space: 'spatial', gain: 0.3, duration: 0.3 })],
      relic: [proc('switchClick', { space: 'spatial', gain: 0.5, duration: 0.15 })],
    },
  },

  /* The investigator put the objective down: a dull thud on the floor. */
  objectiveDrop: {
    sounds: [proc('toyDrop', { space: 'spatial', gain: 0.6, duration: 0.3 })],
    variants: {
      urn: [proc('debrisScatter', { space: 'spatial', gain: 0.65, duration: 0.35 })],
      relic: [proc('switchClick', { space: 'spatial', gain: 0.6, duration: 0.15 })],
    },
  },

  /* The ghost destroyed the objective being carried: the night is lost. */
  objectiveDestroyed: {
    sounds: [
      proc('glassBreak', { space: 'spatial', gain: 0.85, duration: 0.8 }),
      proc('staticBurst', { space: 'spatial', gain: 0.25, rate: 1.2, duration: 0.7 }),
    ],
    variants: {
      bone: [proc('frostCrack', { space: 'spatial', gain: 0.8, duration: 0.4 })],
      urn: [proc('glassBreak', { space: 'spatial', gain: 0.9, duration: 0.9 })],
      relic: [proc('switchClick', { space: 'spatial', gain: 0.7, duration: 0.2 })],
    },
  },

  /* The ghost makes a noise. Always spatial, always on the ghost. */
  ghostEvent: {
    sounds: [
      proc('spiritBoxResponse', { space: 'spatial', gain: 0.7, duration: 0.75 }),
    ],
    variants: {
      whisper: [
        proc('spiritBoxResponse', { space: 'spatial', gain: 0.7, duration: 0.75 }),
      ],
      footsteps: [
        proc('ghostFootstep', { space: 'spatial', gain: 0.8, duration: 0.45 }),
      ],
      shout: [proc('scream_monster', { space: 'spatial', gain: 0.8, duration: 2.4 })],
    },
  },

  /* A scare pulse. Round-12: the hunt's heartbeat events resolve to
   * silence on purpose — the continuous `heartbeat` loop (loops.ts)
   * owns the pulse with one modulated voice. The old table pointed at
   * the continuous generator, so every 0.45–1.25 s hunt pulse stacked
   * another 4 s blob over the loop (3–9 overlapping copies). The rule
   * stays so the kind still resolves (inspectors pin non-empty
   * resolution for known kinds); it just never spawns a voice. */
  heartBeat: {
    sounds: [],
  },

  /* The player died — a scream where they fell, and the body hitting the floor. */
  playerDeath: {
    sounds: [
      proc('scream', { space: 'spatial', gain: 0.9, duration: 1.5 }),
      proc('bodyFall', { space: 'spatial', gain: 0.7, duration: 0.5 }),
    ],
  },

  /* The ghost died — its death cry. */
  ghostDeath: {
    sounds: [proc('scream_monster', { space: 'spatial', gain: 0.9, duration: 2.4 })],
  },

  /* The cold seizes the player. */
  freeze: {
    sounds: [proc('frostCrack', { space: 'local', gain: 0.5, duration: 0.7 })],
  },

  /* A smudge stick is lit. */
  smudge: {
    sounds: [proc('smudgeStick', { space: 'local', gain: 0.65, duration: 2.1 })],
  },

  /* A salt pile is broken. */
  saltBreak: {
    sounds: [proc('saltShatter', { space: 'local', gain: 0.7, duration: 0.6 })],
  },

  /* The camera fires. */
  photograph: {
    sounds: [proc('cameraShutter', { space: 'local', gain: 0.8, duration: 0.3 })],
  },

  /* The thermometer reads. */
  temperature: {
    sounds: [proc('thermometerClick', { space: 'local', gain: 0.6, duration: 0.4 })],
  },

  /* The spirit box answers. Round-12: yes/no are different sounds —
   * a charged box whispers the answer, an uncharged tick is static.
   * variantOf keys off data.response (equipment system emits it on
   * both the periodic tick and the press reply). The ghostEvent
   * whisper path keeps its own spatial spiritBoxResponse below. */
  spiritBox: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.35, rate: 1.6, duration: 0.35 }),
    ],
    variants: {
      yes: [proc('spiritBoxResponse', { space: 'local', gain: 0.8, duration: 0.75 })],
      no: [
        proc('staticBurst', { space: 'local', gain: 0.35, rate: 1.6, duration: 0.35 }),
      ],
    },
  },

  /* The EMF needle ticks to a new level. */
  emfRead: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.16, rate: 2.2, duration: 0.35 }),
    ],
  },

  /* The player draws a breath. */
  breath: {
    sounds: [proc('breathing', { space: 'local', gain: 0.4, duration: 4 })],
  },

  /* Sanity is being drained out of the player. */
  sanityDrain: {
    sounds: [proc('sanityWhisper', { space: 'local', gain: 0.4, duration: 2.4 })],
  },

  /* Salt poured out on the floor. */
  saltScatter: {
    sounds: [proc('saltPour', { space: 'local', gain: 0.6, duration: 1 })],
  },

  /* The bell.
   *
   * The game rings it: the school is the only building with a bell, so the
   * night in Brownstone High School opens with one and no other night does.
   * It is the first thing that tells a player which building they are in.
   *
   * The host raises it, over the school, with a position, so it is heard
   * once and from the tower it was rung from. */
  bell: {
    sounds: [proc('bellStrike', { space: 'spatial', gain: 0.6, duration: 1.8 })],
  },

  /* The van the investigators arrive in. */
  van: {
    sounds: [proc('vanDoor', { space: 'spatial', gain: 0.8, duration: 2.6 })],
  },

  /* The truck, and the radio in it. */
  truck: {
    sounds: [proc('truckRadio', { space: 'spatial', gain: 0.6, duration: 1.4 })],
  },

  /* The contract beginning and ending. */
  contractStart: {
    sounds: [proc('contractStart', { space: 'local', gain: 0.9, duration: 2.8 })],
  },
  contractEnd: {
    sounds: [proc('contractEnd', { space: 'local', gain: 0.8, duration: 1.8 })],
  },
};

/**
 * Event kind aliases.
 *
 * The world spells some kinds differently from the design notes ('heartbeat'
 * vs 'heartBeat'), so both resolve to one rule.
 */
const EVENT_ALIASES: Record<string, string> = {
  heartbeat: 'heartBeat',
  sanitydrain: 'sanityDrain',
  saltbreak: 'saltBreak',
  saltscatter: 'saltScatter',
  contractstart: 'contractStart',
  contractend: 'contractEnd',
  ghostball: 'ghostBall',
  ghostcandle: 'ghostCandle',
  ghostdoll: 'ghostDoll',
  lightflicker: 'lightFlicker',
  playerdeath: 'playerDeath',
  ghostdeath: 'ghostDeath',
  objectthrow: 'objectThrow',
  chairscrape: 'chairScrape',
  objectbreak: 'objectBreak',
  ghostevent: 'ghostEvent',
  objectivehint: 'objectiveHint',
  objectivewarn: 'objectiveWarn',
  objectivesealed: 'objectiveSealed',
};

/** Sounds the player makes themselves, keyed by the local event kind. */
export const LOCAL_TABLE: Record<string, readonly EventSound[]> = {
  door: [proc('doorCreak', { space: 'local', gain: 0.6, duration: 1.25 })],
  pickup: [proc('switchClick', { space: 'local', gain: 0.45, duration: 0.12 })],
  drop: [proc('toyDrop', { space: 'local', gain: 0.5, duration: 0.35 })],
  throw: [proc('throwWhoosh', { space: 'local', gain: 0.5, duration: 0.45 })],
  scream: [proc('scream_human', { space: 'local', gain: 0.8, duration: 1.5 })],
  flashlight: [proc('switchClick', { space: 'local', gain: 0.5, duration: 0.12 })],
  /* The bell is not here. It is a sound in the world and not in the
     player's head: the host rings it over the school with a position, so it
     is heard once, and from the tower it was rung from. A local bell would
     be a second copy of the same ring. */
  van: [proc('vanDoor', { space: 'local', gain: 0.8, duration: 2.6 })],
  truck: [proc('truckRadio', { space: 'local', gain: 0.6, duration: 1.4 })],
  contractStart: [proc('contractStart', { space: 'local', gain: 0.9, duration: 2.8 })],
  contractEnd: [proc('contractEnd', { space: 'local', gain: 0.8, duration: 1.8 })],
  radio: [proc('radioStatic', { space: 'local', gain: 0.5, duration: 1.1 })],
};

/**
 * The sound a tool makes when the player uses it, keyed by tool id.
 *
 * These are the investigator's own hands: the click of the torch, the
 * shutter of the camera, the rattle of the pills. The tools the roster
 * carries are all here — including the candle, which used to be used in
 * silence, and the radio.
 */
export const TOOL_TABLE: Record<string, readonly EventSound[]> = {
  emf: [proc('staticBurst', { space: 'local', gain: 0.16, rate: 2, duration: 0.35 })],
  // Round-12: the press plays a squelch, never the answer itself — the
  // raised spiritBox event carries the yes/no sound. (The director's
  // madeInHand dedupe already prevented a literal double whisper; this
  // keeps the press texture distinct from the answer regardless.)
  spiritbox: [
    proc('staticBurst', { space: 'local', gain: 0.3, rate: 1.8, duration: 0.3 }),
  ],
  camera: [proc('cameraShutter', { space: 'local', gain: 0.8, duration: 0.3 })],
  thermometer: [proc('thermometerClick', { space: 'local', gain: 0.6, duration: 0.4 })],
  crucifix: [proc('crucifixBurn', { space: 'local', gain: 0.7, duration: 2 })],
  smudge: [proc('smudgeStick', { space: 'local', gain: 0.65, duration: 2.1 })],
  salt: [proc('saltShatter', { space: 'local', gain: 0.65, duration: 0.6 })],
  uv: [proc('switchClick', { space: 'local', gain: 0.4, duration: 0.12 })],
  dots: [proc('switchClick', { space: 'local', gain: 0.4, duration: 0.12 })],
  flashlight: [proc('switchClick', { space: 'local', gain: 0.5, duration: 0.12 })],
  pills: [proc('pillBottle', { space: 'local', gain: 0.5, duration: 0.7 })],
  book: [proc('switchClick', { space: 'local', gain: 0.45, duration: 0.12 })],
  candle: [proc('lighterClick', { space: 'local', gain: 0.6, duration: 0.7 })],
  radio: [proc('radioStatic', { space: 'local', gain: 0.5, duration: 1.1 })],
};

const NO_SOUNDS: readonly EventSound[] = [];

/**
 * Map a level surface onto one of the engine's footstep surfaces.
 *
 * Stone and dirt read as a dull scuff rather than a distinct footstep;
 * grass has its own recorded loop. The same mapping the game uses for its
 * own steps.
 */
export function normalizeSurface(surface: string | undefined): string {
  switch ((surface ?? '').trim().toLowerCase()) {
    case 'tile':
    case 'metal':
      return 'tile';
    case 'gravel':
      return 'gravel';
    case 'water':
      return 'water';
    case 'carpet':
      return 'carpet';
    case 'grass':
      // Recorded grass loop ships; the engine resolves recordings first.
      return 'grass';
    case 'concrete':
    case 'stone':
    case 'dirt':
      return 'concrete';
    default:
      return FOOTSTEP_SURFACES[0];
  }
}

/**
 * Resolve a world event into the sounds it makes.
 *
 * `data.sound` names the sound outright and wins over everything else.
 * `data.variant` selects a variant for ghost events, `data.state` for
 * doors. A footstep that names no sound builds its id from `data.surface`.
 */
export function resolveEventSounds(
  kind: string,
  data?: Record<string, unknown>,
): readonly EventSound[] {
  // An event that names its own sound makes that sound: the ghost carries the
  // voice the roster gives it, and it travels in the event. The table is the
  // fallback for the events that do not name one. This is read before the
  // footstep surface below, or the ghost's own step would never be heard: it
  // names `ghost_footstep` and a surface, and the surface won.
  const own = typeof data?.sound === 'string' ? data.sound : null;
  if (own) return [namedSound(own)];

  // A footstep with no sound of its own is the surface's step.
  if (kind === 'footstep') {
    const surface = normalizeSurface(
      typeof data?.surface === 'string' ? data.surface : undefined,
    );
    return [proc(`footstep:${surface}`, { space: 'spatial', gain: 0.5, duration: 1 })];
  }

  const canonical = EVENT_ALIASES[(kind ?? '').toLowerCase()] ?? kind;
  const rule = EVENT_TABLE[canonical];
  if (!rule) return NO_SOUNDS;

  // The event names the ghost but not the sound - the ghost writing on the
  // wall, the ghost teleporting. A host event names the ghost and resolves
  // its voice via voiceFor; a wire event carries the resolved sound id in
  // `voice` because the ghost id is stripped before it leaves the host.
  // Which of the three voices it is comes from the kind of the event.
  if (canonical === 'ghostEvent') {
    if (typeof data?.voice === 'string' && data.voice) {
      return [namedSound(data.voice)];
    }
    const ghost = typeof data?.ghost === 'string' ? data.ghost : null;
    if (ghost) {
      const voice = voiceFor(ghost, momentForEvent(String(data?.type ?? '')));
      if (voice) return [namedSound(voice)];
    }
  }

  return rule.variants?.[variantOf(canonical, data)] ?? rule.sounds;
}

/**
 * A sound the world named for itself.
 *
 * A ghost voice is placed and gained from its own parameters: the idle
 * voice is quiet and close, the hunt cry is loud and carries, and the event
 * voice is the thing it did in the world. The voice bus is where it goes,
 * so that the ghost is heard over the room.
 *
 * A sound that is not a ghost voice — the ghost's footfall, say — takes its
 * length from the generator that will make it, so the table and the engine
 * cannot disagree about how long a sound is.
 */
function namedSound(id: string): EventSound {
  const params = ghostVoiceParams(id);
  if (params) {
    const gain = params.moment === 'hunt' ? 0.9 : params.moment === 'idle' ? 0.4 : 0.6;
    return {
      id,
      space: 'spatial',
      gain,
      rate: 1,
      source: 'procedural',
      duration: params.length + 0.4,
      bus: 'voice',
    };
  }
  const generator = getGenerator(id);
  const duration = generator ? Math.min(generator.duration, 4) : 1.2;
  return {
    id,
    space: 'spatial',
    gain: 0.7,
    rate: 1,
    source: 'procedural',
    duration,
    bus: 'sfx',
  };
}

/**
 * The flavour of a sound, from the event that raised it.
 *
 * A ghost names the event it is performing and a door names the state it was
 * left in; both are turned into the flavour of the sound the table holds.
 */
function variantOf(kind: string, data?: Record<string, unknown>): string {
  if (typeof data?.variant === 'string') return data.variant;
  if (typeof data?.state === 'string') return data.state;
  // The spirit box names its answer structurally: charged or not.
  if (kind === 'spiritBox' && typeof data?.response === 'boolean') {
    return data.response ? 'yes' : 'no';
  }
  if (kind === 'door' && typeof data?.open === 'boolean') {
    return data.open ? 'open' : 'close';
  }
  if (typeof data?.type === 'string') {
    return GHOST_EVENT_SOUNDS[data.type] ?? '';
  }
  return '';
}

/**
 * Resolve a local (player triggered) event into the sounds it makes.
 *
 * A tool event carries the tool in its kind: 'tool:emf', 'tool:spiritbox'.
 */
export function resolveLocalSounds(kind: string): readonly EventSound[] {
  const key = (kind ?? '').trim().toLowerCase();
  if (key.startsWith('tool:')) {
    const tool = key.slice(5).replace(/[\s_-]+/g, '');
    return TOOL_TABLE[tool] ?? NO_SOUNDS;
  }
  // The lookup is case-insensitive, so the table's camel-case keys are
  // reached through the same aliases the world events use. Without this the
  // contract beginning and the contract ending were named in the table and
  // never heard: the night had no sound for the moment it started.
  const canonical = EVENT_ALIASES[key] ?? key;
  return LOCAL_TABLE[canonical] ?? LOCAL_TABLE[key] ?? NO_SOUNDS;
}

/** Position used for a spatial sound when the event carries none. */
export function eventPosition(
  pos: Vec3 | undefined,
  ghostPos: Vec3 | undefined,
  fallback: Vec3,
): Vec3 {
  return pos ?? ghostPos ?? fallback;
}
