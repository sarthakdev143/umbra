/**
 * Umbra — the audio director.
 *
 * The engine knows how to make a sound; the director decides which sound
 * happens and when. It owns five things:
 *
 *  - the continuous layers (EMF buzz, spirit box carrier, UV lamp, D.O.T.S.,
 *    heartbeat, breathing, sanity drone) — see loops.ts;
 *  - the world's reaction to the state of the night (the presence, the
 *    tension, the hunt) — see mix.ts;
 *  - the ghost's own voice. The roster gives every ghost three sounds and
 *    this is where they are heard: the breath when it is around, the cry
 *    when it comes, and the thing it does in the world;
 *  - the world event mapping — see events.ts;
 *  - the moments that bracket a contract: the van the investigators arrive
 *    in, the radio in the truck, the school's bell and the contract
 *    beginning. The game raises those and the director plays them.
 *
 * Everything is defensive. A missing or unready engine turns every call into
 * a no-op, and no source is ever created per frame: the layers are persistent
 * and are released the moment they stop being needed.
 *
 * The investigator's own footsteps are NOT played here. The game plays them
 * through the engine's footstep machine, and playing them again would make
 * every step of every walk heard twice.
 *
 * Depends only on src/audio/index.ts, the shared Vec3 type, the ghost rules
 * and the sibling modules.
 */

import type { AudioEngine, AudioHandle, AudioSubBus } from '../../audio/index.js';
import type {
  GhostAudioCue,
  GhostAudioView,
  Vec3,
  WorldEventKind,
} from '../../core/types.js';
import { ruleFor } from '../ghosts/rules.js';
import type { EventSound } from './events.js';
import { eventPosition, resolveEventSounds, resolveLocalSounds } from './events.js';
import { LoopManager } from './loops.js';
import { LAYER_CEILINGS, StateBed } from './mix.js';
import { voiceFor } from './voices.js';

/** The sound of nothing: the frame in which the investigator used no tool. */
const NO_LOCAL_SOUNDS: readonly EventSound[] = [];

/** World events raised this frame. */
export interface DirectorEvents {
  /**
   * World events raised this frame.
   *
   * The kind is a `WorldEventKind`, so the director is only ever handed an
   * event it can resolve to a sound. It used to say `string`, which is how an
   * event like `objectiveDestroyed` arrived here, found no rule and made no
   * sound at all.
   */
  events: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }[];
  /** A sound the player just triggered (tool use, door, pickup). */
  local?: { kind: string; pos?: Vec3 };
}

/** Everything the director needs to know about the world this frame. */
export interface DirectorContext {
  player: {
    pos: Vec3;
    /** The tool currently in hand, or null. */
    carrying: string | null;
    flashlightOn: boolean;
    /** 0..100 */
    sanity: number;
    moving: boolean;
    sprinting: boolean;
    /** The surface under the player. */
    surface: string;
  };
  /** The ghost, or null when it is not present. */
  ghost: {
    /**
     * The ghost's id, so its own sounds can be limited to its voice range
     * and its own voice can be played.
     *
     * It is optional because the caller may not know it; without it the
     * ghost's sounds carry as far as any other sound.
     */
    id?: string;
    /**
     * The ghost's three voices as numbers, with no roster id in them.
     *
     * When present the director plays these instead of looking the ghost
     * up by id: the cue is the sound.
     */
    audio?: GhostAudioView;
    pos: Vec3;
    mode: string;
    distance: number;
    visible: boolean;
  } | null;
  /** True while a match is running. */
  active: boolean;
  events: DirectorEvents;
  dt: number;
}

/** A sound the director can ask for: a roster id or a ghost voice as numbers. */
type SoundId = string | GhostAudioCue;

/** The director handed to the game. */
export interface AudioDirector {
  update(ctx: DirectorContext): void;
  /** Stop every loop and release the handles. */
  dispose(): void;
  /** True while any loop is running (for a HUD indicator). */
  readonly activeLoops: readonly string[];
}

/**
 * Distance (m) at which the ghost counts as "near" for its presence sound.
 *
 * It is the same twelve metres the heartbeat and the room's own presence
 * bed use, so the night answers the ghost at one distance and not two.
 */
export const PRESENCE_RANGE = 12;

/** Seconds before the first presence sound after the ghost comes close. */
const PRESENCE_FIRST_DELAY = 4;

/** Range the presence sound is spaced over, in seconds. */
const PRESENCE_MIN = 9;
const PRESENCE_MAX = 15;

/**
 * The world events whose sound is the ghost's own: the noises the ghost
 * makes itself, not the sounds of the world it acts on. A door it opens and
 * a prop it throws are the world's sounds, and a player's death cry is the
 * player's — only the ghost's own noises answer to its voice range.
 */
const GHOST_VOICE_EVENTS = new Set(['ghostEvent', 'footstep', 'ghostDeath']);

/**
 * The world events in which the ghost's own *voice* has been heard.
 *
 * When one of these has just been played, the presence and the hunt must
 * not add a voice of their own in the same moment: one event, one voice.
 */
const GHOST_SPOKE_EVENTS = new Set(['ghostEvent', 'ghostDeath']);

/**
 * How far a ghost's own sounds carry, in metres.
 *
 * A ghost whose description promises a shorter reach carries its own sounds
 * no further than that. A ghost with no rule of its own carries as far as it
 * always did.
 */
function voiceRangeOf(ghost: string | undefined): number | undefined {
  if (!ghost) return undefined;
  const range = ruleFor(ghost).voiceRange;
  if (typeof range !== 'number' || !Number.isFinite(range) || range <= 0) {
    return undefined;
  }
  return range;
}

/**
 * How far the ghost that made a sound can be heard, in metres.
 *
 * Only the ghost's own sounds answer to its voice range: the noises it makes
 * itself. Any other sound carries as far as it always did.
 */
function voiceRangeFor(ev: {
  kind: WorldEventKind;
  data?: Record<string, unknown>;
}): number | undefined {
  if (!GHOST_VOICE_EVENTS.has(ev.kind)) return undefined;
  // A wire event carries the resolved reach because the ghost id is
  // stripped; a host event still names its ghost and resolves it here.
  const wireRange = ev.data?.voiceRange;
  if (typeof wireRange === 'number' && Number.isFinite(wireRange) && wireRange > 0) {
    return wireRange;
  }
  const ghost = ev.data?.ghost;
  return typeof ghost === 'string' ? voiceRangeOf(ghost) : undefined;
}

/** Seconds before the first hunt sound. */
const HUNT_FIRST_DELAY = 0.5;

/** Seconds between hunt sounds. */
const HUNT_COOLDOWN = 4.5;

/**
 * Counter-based jitter. The director never calls Math.random — everything it
 * randomises comes from here, so a session is reproducible and the code stays
 * testable.
 */
class Jitter {
  private state: number;

  constructor(seed = 0x9e3779b9) {
    this.state = seed >>> 0 || 1;
  }

  /** Next value in 0..1. */
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.state = x;
    return x / 4294967296;
  }

  /** Next value in lo..hi. */
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
}

class AudioDirectorImpl implements AudioDirector {
  private readonly audio: AudioEngine | null;
  private readonly loops: LoopManager;
  private readonly bed: StateBed;
  private readonly jitter = new Jitter();

  private disposed = false;

  /** True when the ghost's own voice has been heard this frame. */
  private ghostSpoke = false;

  /** Seconds until the next idle presence sound. */
  private presenceTimer = PRESENCE_FIRST_DELAY;

  /** Seconds until the next hunt sound. */
  private huntTimer = HUNT_FIRST_DELAY;

  /** Spatial one-shots that are still playing. */
  private readonly pendingSpatial = new Set<AudioHandle>();

  /** Timers that release those one-shots when they finish. */
  private readonly spatialTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(audio: AudioEngine | null) {
    this.audio = audio;
    this.loops = new LoopManager(audio);
    this.bed = new StateBed(audio);
    // The room plays at the mix's ceiling for the room. The ambience layer
    // is the one layer that is a bus of its own, so this is where its
    // ceiling is applied: the beds of the building sit under the ghost's
    // voice and under the investigator's own hands, as the mix says.
    try {
      audio?.setBus('ambience', LAYER_CEILINGS.ambience);
    } catch {
      /* an engine that is not ready yet keeps its own level */
    }
  }

  get activeLoops(): readonly string[] {
    return this.loops.activeLoops;
  }

  update(ctx: DirectorContext): void {
    if (this.disposed) return;
    if (!ctx) return;

    const dt = Number.isFinite(ctx.dt) ? Math.max(0, Math.min(0.5, ctx.dt)) : 0;

    this.loops.update(ctx);

    // The room reacts to the state of the night: the presence swells as the
    // ghost comes close, the tension tightens as the nerve goes, and the
    // hunt pushes the room down so the cry is the loudest thing in it.
    this.bed.update({
      sanity: ctx.player.sanity,
      ghostDistance: ctx.ghost ? ctx.ghost.distance : Infinity,
      hunting: ctx.ghost?.mode === 'hunt',
      active: ctx.active,
    });

    // The moments that bracket the night — the van the investigators arrive
    // in, the radio in the truck, the school's bell and the contract
    // beginning — are raised by the game and played here, one per frame,
    // so they arrive in order and each is heard once.
    //
    // The director does not play them itself. A second copy of the
    // contract-start sound on top of the first is a sound that belongs to
    // nothing, and the contract-start sound used to carry the van and the
    // radio inside it, so the van was heard three times over.

    // The world's events come first, so that the ghost's own voice has been
    // heard before the presence timer decides whether to add one of its own.
    this.ghostSpoke = false;
    this.playEvents(ctx);
    this.updatePresence(ctx, dt);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loops.dispose();
    this.bed.dispose();
    for (const timer of this.spatialTimers) clearTimeout(timer);
    this.spatialTimers.clear();
    for (const handle of this.pendingSpatial) this.stopHandle(handle);
    this.pendingSpatial.clear();
  }

  /* ---------------------------------------------------- ghost presence */

  /**
   * The ghost's presence. Its idle voice is spaced out so it never becomes
   * wallpaper, and its hunt cry is on its own, tighter cooldown.
   *
   * The voice is the ghost's own — the roster's `ghost_<id>_idle` and
   * `ghost_<id>_hunt` — so that the thing hunting the investigator is the
   * thing they heard wandering the house a minute ago.
   */
  private updatePresence(ctx: DirectorContext, dt: number): void {
    const ghost = ctx.ghost;
    if (!ctx.active || !ghost) {
      this.presenceTimer = PRESENCE_FIRST_DELAY;
      this.huntTimer = HUNT_FIRST_DELAY;
      return;
    }

    if (ghost.distance <= PRESENCE_RANGE) {
      this.presenceTimer -= dt;
      if (this.presenceTimer <= 0) {
        if (this.ghostSpoke) {
          // The ghost has just been heard. One event, one voice.
          this.presenceTimer = 1.5;
        } else {
          this.presenceTimer = this.jitter.range(PRESENCE_MIN, PRESENCE_MAX);
          // The ghost's own sounds are limited to the range its rule gives.
          const range = voiceRangeOf(ghost.id);
          const voice = ghost.audio?.idle ?? voiceFor(ghost.id, 'idle');
          if (voice) {
            this.playSpatial(
              voice,
              ghost.pos,
              { gain: 0.45, maxDistance: range, bus: 'voice' },
              2,
            );
          }
          // And the footfall, which is the warning the player gets before
          // the ghost is seen.
          this.playSpatial(
            'ghostFootstep',
            ghost.pos,
            { gain: 0.55, maxDistance: range },
            0.8,
          );
        }
      }
    } else {
      this.presenceTimer = Math.min(this.presenceTimer, PRESENCE_FIRST_DELAY);
    }

    if (ghost.mode === 'hunt') {
      this.huntTimer -= dt;
      if (this.huntTimer <= 0) {
        if (this.ghostSpoke) {
          this.huntTimer = 1;
        } else {
          this.huntTimer = HUNT_COOLDOWN;
          const range = voiceRangeOf(ghost.id);
          const voice = ghost.audio?.hunt ?? voiceFor(ghost.id, 'hunt');
          if (voice) {
            // The cry it comes with, on the voice bus: over the room, over
            // everything.
            this.playSpatial(
              voice,
              ghost.pos,
              { gain: 0.9, maxDistance: range, bus: 'voice' },
              3,
            );
          }
          this.playSpatial(
            'staticBurst',
            ghost.pos,
            { gain: 0.2, rate: 1.2, maxDistance: range },
            0.6,
          );
        }
      }
    } else {
      this.huntTimer = HUNT_FIRST_DELAY;
    }
  }

  /* -------------------------------------------------------------- events */

  /** Turn this frame's world events and local actions into sound. */
  private playEvents(ctx: DirectorContext): void {
    // The tool in the investigator's own hands makes a sound, and the world
    // event it raised names the same sound: the thermometer clicks and raises
    // a temperature event, the camera shutters and raises a photograph, the
    // crucifix burns and raises a crucifix event. Playing both made every
    // tool click twice, so the sound the tool in the hand makes is resolved
    // first and the world event that repeats it is left out.
    //
    // The world event still speaks for the team: a teammate's camera is
    // heard by everyone else, because nobody else has a local sound for it.
    const local = ctx.events?.local;
    const localSounds = local ? resolveLocalSounds(local.kind) : NO_LOCAL_SOUNDS;
    const madeInHand = new Set(localSounds.map((sound) => sound.id));

    const events = ctx.events?.events;
    if (events && events.length > 0) {
      for (const ev of events) {
        const sounds = resolveEventSounds(ev.kind, ev.data);
        if (sounds.length === 0) continue;
        const pos = eventPosition(ev.pos, ctx.ghost?.pos, ctx.player.pos);
        // A ghost that is only heard close by carries its own sounds no
        // further than that.
        const maxDistance = voiceRangeFor(ev);
        for (const sound of sounds) {
          const soundId = sound.id;
          // The tool in the hand already made this sound this frame.
          if (madeInHand.has(soundId)) continue;
          if (sound.space === 'spatial') {
            this.playSpatial(
              soundId,
              pos,
              {
                gain: sound.gain,
                rate: sound.rate,
                maxDistance,
                bus: sound.bus,
              },
              sound.duration,
            );
          } else {
            this.playOneShot(soundId, {
              gain: sound.gain,
              rate: sound.rate,
              bus: sound.bus,
            });
          }
        }
        if (GHOST_SPOKE_EVENTS.has(ev.kind)) this.ghostSpoke = true;
      }
    }

    for (const sound of localSounds) {
      this.playOneShot(sound.id, {
        gain: sound.gain,
        rate: sound.rate,
        bus: sound.bus,
      });
    }
  }

  /* ------------------------------------------------------------ playback */

  /** Play a sound in the player's head. Never throws. */
  private playOneShot(
    id: SoundId,
    opts?: { gain?: number; rate?: number; bus?: AudioSubBus },
  ): void {
    const audio: AudioEngine | null = this.audio;
    if (!audio) return;
    if (typeof audio.playOneShot !== 'function') return;
    try {
      audio.playOneShot(id, opts);
    } catch {
      /* the engine must never take the game down */
    }
  }

  /**
   * Play a sound at a world position. Never throws.
   *
   * The engine keeps a spatial source alive until the caller stops it, so
   * every spatial one-shot is released once it has had time to finish.
   */
  private playSpatial(
    id: SoundId,
    pos: Vec3,
    opts?: { gain?: number; rate?: number; maxDistance?: number; bus?: AudioSubBus },
    duration = 2,
  ): void {
    const audio: AudioEngine | null = this.audio;
    if (!audio) return;
    if (typeof audio.playSpatial !== 'function') return;

    let handle: AudioHandle;
    try {
      handle = audio.playSpatial(id, pos, opts);
    } catch {
      return;
    }
    if (!handle || typeof handle.stop !== 'function') return;

    this.pendingSpatial.add(handle);
    const timer = setTimeout(
      () => {
        this.spatialTimers.delete(timer);
        this.pendingSpatial.delete(handle);
        this.stopHandle(handle);
      },
      Math.max(200, duration * 1000 + 150),
    );
    this.spatialTimers.add(timer);
  }

  /** Stop one spatial source and let the engine recycle its chain. */
  private stopHandle(handle: AudioHandle): void {
    try {
      handle.stop();
    } catch {
      /* the engine may already be gone */
    }
  }
}

/**
 * Create the audio director.
 *
 * The engine may be missing or not ready — every call then becomes a no-op
 * and the game keeps running.
 */
export function createAudioDirector(audio: AudioEngine): AudioDirector {
  return new AudioDirectorImpl(audio ?? null);
}
