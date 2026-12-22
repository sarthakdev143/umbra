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
 * Each id names either a procedural generator built into the engine
 * ('emfBuzz', 'heartbeat', 'doorCreak', ...) or a recorded asset published by
 * the asset pipeline ('scream_human', 'ghost_footstep', ...). Procedural ids
 * always sound; recorded ids sound once the pipeline has published them.
 *
 * The duration is how long the sound plays. The engine keeps a spatial
 * source alive until the caller stops it, so the director uses this to
 * release every spatial one-shot it plays.
 *
 * Depends only on src/audio/index.ts and the shared Vec3 type.
 */

import { FOOTSTEP_SURFACES } from '../../audio/index.js';
import type { Vec3, WorldEventKind } from '../../core/types.js';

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
}

interface SoundOptions {
  space?: SoundSpace;
  gain?: number;
  rate?: number;
  duration?: number;
}

/** A sound synthesised by the engine. */
function proc(id: string, opts: SoundOptions = {}): EventSound {
  return {
    id,
    space: opts.space ?? 'local',
    gain: opts.gain ?? 1,
    rate: opts.rate ?? 1,
    source: 'procedural',
    duration: opts.duration ?? 1,
  };
}

/** A sound published by the recorded-asset pipeline. */
function rec(id: string, opts: SoundOptions = {}): EventSound {
  return {
    id,
    space: opts.space ?? 'local',
    gain: opts.gain ?? 1,
    rate: opts.rate ?? 1,
    source: 'recorded',
    duration: opts.duration ?? 1.5,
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
 */
export const EVENT_TABLE: Record<string, EventRule> = {
  /* A footstep in the world — the ghost's, or another player's. */
  footstep: {
    sounds: [proc('footstep:wood', { space: 'spatial', gain: 0.5, duration: 1 })],
  },

  /* A door. The variant picks the flavour of the movement. */
  door: {
    sounds: [proc('doorCreak', { space: 'spatial', gain: 0.7, duration: 1.4 })],
    variants: {
      open: [
        proc('doorCreak', { space: 'spatial', gain: 0.7, rate: 1.05, duration: 1.4 }),
      ],
      close: [
        proc('doorCreak', { space: 'spatial', gain: 0.5, rate: 0.9, duration: 1.4 }),
      ],
      creak: [
        proc('doorCreak', { space: 'spatial', gain: 0.8, rate: 0.78, duration: 1.4 }),
      ],
      slam: [
        rec('door_slam', { space: 'spatial', gain: 0.9, duration: 1.2 }),
        proc('doorCreak', { space: 'spatial', gain: 0.85, rate: 0.7, duration: 1.4 }),
      ],
    },
  },

  /* A thrown object — a whoosh and a landing thud. */
  objectThrow: {
    sounds: [
      rec('toy_drop', { space: 'spatial', gain: 0.6, duration: 1.2 }),
      proc('staticBurst', { space: 'spatial', gain: 0.15, rate: 1.5, duration: 0.6 }),
    ],
  },

  /* Something broken — glass and debris. */
  objectBreak: {
    sounds: [
      rec('glass_break', { space: 'spatial', gain: 0.8, duration: 1.5 }),
      proc('staticBurst', { space: 'spatial', gain: 0.22, rate: 1.3, duration: 0.6 }),
    ],
  },

  /* The lights stutter. */
  lightFlicker: {
    sounds: [
      rec('light_switch', { space: 'local', gain: 0.5, duration: 1 }),
      proc('staticBurst', { space: 'local', gain: 0.1, rate: 1.4, duration: 0.6 }),
    ],
  },

  /* The ghost's signature tells: the ball, the candle, the doll. */
  ghostBall: {
    sounds: [rec('toy_drop', { space: 'spatial', gain: 0.6, duration: 1.2 })],
  },
  ghostCandle: {
    sounds: [rec('switch_click', { space: 'spatial', gain: 0.5, duration: 0.8 })],
  },
  ghostDoll: {
    sounds: [
      proc('staticBurst', { space: 'spatial', gain: 0.35, rate: 0.8, duration: 0.9 }),
      rec('door_slam', { space: 'spatial', gain: 0.3, duration: 0.8 }),
    ],
  },

  /* The investigator picked the objective up, or put it down again.
     Both used to make no sound at all: the kinds were not in the world-event
     vocabulary, so they found no rule here and the item the contract was
     about moved without a word. The variant picks the sound by what it is —
     a bone, an urn or a relic. */
  objectivePickup: {
    sounds: [
      rec('click_classic', { space: 'spatial', gain: 0.55, duration: 0.9 }),
      rec('wood_hit', { space: 'spatial', gain: 0.25, duration: 0.7 }),
    ],
    variants: {
      urn: [
        rec('click_classic', { space: 'spatial', gain: 0.55, duration: 0.9 }),
        rec('fall_impact', { space: 'spatial', gain: 0.22, duration: 0.7 }),
      ],
      relic: [
        rec('click_classic', { space: 'spatial', gain: 0.55, duration: 0.9 }),
        rec('fall_impact', { space: 'spatial', gain: 0.22, duration: 0.7 }),
      ],
    },
  },
  objectiveDrop: {
    sounds: [
      rec('fall_impact', { space: 'spatial', gain: 0.6, duration: 1 }),
      proc('staticBurst', { space: 'spatial', gain: 0.12, rate: 1.6, duration: 0.5 }),
    ],
    variants: {
      bone: [rec('wood_hit', { space: 'spatial', gain: 0.65, duration: 0.9 })],
      urn: [rec('glass_hit_metal', { space: 'spatial', gain: 0.55, duration: 0.9 })],
      relic: [rec('fall_impact', { space: 'spatial', gain: 0.6, duration: 1 })],
    },
  },

  /* The ghost broke the objective the investigator was carrying.
     It used to make no sound at all: the event was raised with a kind that
     was not in the world-event vocabulary, so it found no rule here and the
     moment the contract was lost passed in silence. The variant picks the
     sound by what was broken — a bone snaps, an urn shatters, a relic tears. */
  objectiveDestroyed: {
    sounds: [
      rec('glass_break', { space: 'spatial', gain: 0.85, duration: 1.5 }),
      proc('staticBurst', { space: 'spatial', gain: 0.25, rate: 1.2, duration: 0.7 }),
    ],
    variants: {
      bone: [
        rec('wood_hit', { space: 'spatial', gain: 0.9, duration: 1 }),
        proc('staticBurst', { space: 'spatial', gain: 0.25, rate: 1.2, duration: 0.7 }),
      ],
      urn: [
        rec('glass_break', { space: 'spatial', gain: 0.9, duration: 1.5 }),
        rec('glass_debris', { space: 'spatial', gain: 0.5, duration: 1.2 }),
      ],
      relic: [
        rec('impact_horror', { space: 'spatial', gain: 0.85, duration: 1.4 }),
        proc('staticBurst', { space: 'spatial', gain: 0.3, rate: 0.9, duration: 0.9 }),
      ],
    },
  },

  /* An investigator raised a crucifix. */
  crucifix: {
    sounds: [proc('crucifixBurn', { space: 'local', gain: 0.7, duration: 2.2 })],
  },

  /* The investigator is near the hidden objective. */
  objectiveHint: {
    sounds: [
      rec('heartbeat_single', { space: 'local', gain: 0.9, duration: 1.2 }),
      proc('staticBurst', { space: 'local', gain: 0.2, rate: 1.4, duration: 0.6 }),
    ],
  },

  /* The ghost makes a noise. Always spatial, always on the ghost. */
  ghostEvent: {
    sounds: [proc('spiritBoxResponse', { space: 'spatial', gain: 0.7, duration: 0.9 })],
    variants: {
      whisper: [
        proc('spiritBoxResponse', { space: 'spatial', gain: 0.7, duration: 0.9 }),
      ],
      footsteps: [
        rec('ghost_footstep', { space: 'spatial', gain: 0.8, duration: 3.5 }),
      ],
      shout: [rec('scream_monster', { space: 'spatial', gain: 0.8, duration: 2.5 })],
    },
  },

  /* A scare pulse. */
  heartBeat: {
    sounds: [
      proc('heartbeat', { space: 'local', gain: 0.5, duration: 4.5 }),
      rec('heartbeat_single', { space: 'local', gain: 0.9, duration: 1.2 }),
    ],
  },

  /* The player died — a scream where they fell.
     The recorded scream is not published yet, and a missing file is a silent
     no-op, so the player died without a sound at all. The synthesised one
     carries it, and the recorded one will take over when it lands. */
  playerDeath: {
    sounds: [proc('scream', { space: 'spatial', gain: 0.9, duration: 1.5 })],
  },

  /* The ghost died — its death cry. */
  ghostDeath: {
    sounds: [rec('scream_monster', { space: 'spatial', gain: 0.9, duration: 2.5 })],
  },

  /* The cold seizes the player. */
  freeze: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.35, rate: 0.85, duration: 0.6 }),
      rec('static_noise', { space: 'local', gain: 0.45, duration: 1.2 }),
    ],
  },

  /* A smudge stick is lit. */
  smudge: {
    sounds: [proc('crucifixBurn', { space: 'local', gain: 0.6, duration: 2.2 })],
  },

  /* A salt pile is broken. */
  saltBreak: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.35, rate: 1.4, duration: 0.6 }),
      rec('static_noise', { space: 'local', gain: 0.5, duration: 1.2 }),
    ],
  },

  /* The camera fires. */
  photograph: {
    sounds: [proc('cameraShutter', { space: 'local', gain: 0.8, duration: 0.5 })],
  },

  /* The thermometer reads. */
  temperature: {
    sounds: [
      rec('click_classic', { space: 'local', gain: 0.5, duration: 1 }),
      proc('staticBurst', { space: 'local', gain: 0.12, rate: 1.8, duration: 0.6 }),
    ],
  },

  /* The spirit box answers. */
  spiritBox: {
    sounds: [proc('spiritBoxResponse', { space: 'local', gain: 0.8, duration: 0.9 })],
  },

  /* The EMF needle ticks to a new level. */
  emfRead: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.16, rate: 2.2, duration: 0.6 }),
    ],
  },

  /* The player draws a breath. */
  breath: {
    sounds: [proc('breathing', { space: 'local', gain: 0.35, duration: 4.5 })],
  },

  /* Sanity is being drained out of the player. */
  sanityDrain: {
    sounds: [
      proc('staticBurst', { space: 'local', gain: 0.18, rate: 0.8, duration: 0.6 }),
    ],
  },
};

/**
 * Event kind aliases. The world spells some kinds differently from the
 * design notes ('heartbeat' vs 'heartBeat'), so both resolve to one rule.
 */
const EVENT_ALIASES: Record<string, string> = {
  heartbeat: 'heartBeat',
  sanitydrain: 'sanityDrain',
};

/** Sounds the player makes themselves, keyed by the local event kind. */
export const LOCAL_TABLE: Record<string, readonly EventSound[]> = {
  door: [proc('doorCreak', { space: 'local', gain: 0.6, duration: 1.4 })],
  pickup: [rec('click_classic', { space: 'local', gain: 0.45, duration: 1 })],
  drop: [rec('toy_drop', { space: 'local', gain: 0.5, duration: 1.2 })],
  throw: [rec('toy_drop', { space: 'local', gain: 0.55, duration: 1.2 })],
  scream: [rec('scream_human', { space: 'local', gain: 0.8, duration: 1.5 })],
  flashlight: [rec('switch_click', { space: 'local', gain: 0.45, duration: 1 })],
};

/** The sound a tool makes when the player uses it, keyed by tool id. */
export const TOOL_TABLE: Record<string, readonly EventSound[]> = {
  emf: [proc('staticBurst', { space: 'local', gain: 0.16, rate: 2, duration: 0.6 })],
  spiritbox: [proc('spiritBoxResponse', { space: 'local', gain: 0.7, duration: 0.9 })],
  camera: [proc('cameraShutter', { space: 'local', gain: 0.8, duration: 0.5 })],
  thermometer: [
    rec('click_classic', { space: 'local', gain: 0.5, duration: 1 }),
    proc('staticBurst', { space: 'local', gain: 0.12, rate: 1.8, duration: 0.6 }),
  ],
  crucifix: [proc('crucifixBurn', { space: 'local', gain: 0.7, duration: 2.2 })],
  smudge: [proc('crucifixBurn', { space: 'local', gain: 0.6, duration: 2.2 })],
  salt: [proc('staticBurst', { space: 'local', gain: 0.35, rate: 1.4, duration: 0.6 })],
  uv: [rec('switch_click', { space: 'local', gain: 0.4, duration: 1 })],
  dots: [rec('switch_click', { space: 'local', gain: 0.4, duration: 1 })],
  /* The candle is lit with a lighter and then burns. It was the one tool in
     the catalogue with no sound at all: the shop sold it, the loadout carried
     it, the investigator could light it, and nothing came out. */
  candle: [
    rec('switch_click', { space: 'local', gain: 0.4, duration: 0.8 }),
    proc('crucifixBurn', { space: 'local', gain: 0.18, rate: 1.4, duration: 1.6 }),
  ],
  flashlight: [rec('switch_click', { space: 'local', gain: 0.45, duration: 1 })],
  pills: [rec('click_classic', { space: 'local', gain: 0.4, duration: 1 })],
  book: [rec('switch_click', { space: 'local', gain: 0.4, duration: 1 })],
};

const NO_SOUNDS: readonly EventSound[] = [];

/**
 * Map a level surface onto one of the engine's footstep surfaces.
 * Stone, dirt and grass all read as a dull scuff rather than a distinct
 * footstep — the same mapping the game uses for its own steps.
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
    case 'concrete':
    case 'stone':
    case 'dirt':
    case 'grass':
      return 'concrete';
    default:
      return FOOTSTEP_SURFACES[0];
  }
}

/**
 * Resolve a world event into the sounds it makes.
 *
 * `data.variant` selects a variant for ghost events, `data.state` for
 * doors. Footsteps build their id from `data.surface`.
 */
export function resolveEventSounds(
  kind: WorldEventKind,
  data?: Record<string, unknown>,
): readonly EventSound[] {
  if (kind === 'footstep') {
    const surface = normalizeSurface(
      typeof data?.surface === 'string' ? data.surface : undefined,
    );
    return [proc(`footstep:${surface}`, { space: 'spatial', gain: 0.5, duration: 1 })];
  }

  // An event that names its own sound makes that sound: the ghost carries the
  // voice the roster gives it, and it travels in the event. The table is the
  // fallback for the events that do not name one.
  const own = typeof data?.sound === 'string' ? data.sound : null;
  if (own) {
    return [
      {
        id: own,
        space: 'spatial',
        gain: 0.9,
        rate: 1,
        source: 'procedural',
        duration: 1.6,
      },
    ];
  }

  const canonical = EVENT_ALIASES[(kind ?? '').toLowerCase()] ?? kind;
  const rule = EVENT_TABLE[canonical];
  if (!rule) return NO_SOUNDS;

  return rule.variants?.[variantOf(canonical, data)] ?? rule.sounds;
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
  // What was broken: a bone, an urn and a relic do not sound alike, and the
  // objective event carries the kind of the item in `itemKind`.
  if (typeof data?.itemKind === 'string') return data.itemKind;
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
  return LOCAL_TABLE[key] ?? NO_SOUNDS;
}

/** Position used for a spatial sound when the event carries none. */
export function eventPosition(
  pos: Vec3 | undefined,
  ghostPos: Vec3 | undefined,
  fallback: Vec3,
): Vec3 {
  return pos ?? ghostPos ?? fallback;
}
