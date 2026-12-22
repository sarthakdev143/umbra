/**
 * Umbra — the audio director.
 *
 * The engine knows how to make a sound; the director decides which sound
 * happens and when. It owns three things:
 *
 *  - the continuous layers (EMF buzz, spirit box carrier, heartbeat,
 *    breathing, sanity drone) — see loops.ts;
 *  - the world event mapping — see events.ts;
 *  - the player's own footsteps, which follow the distance walked rather than
 *    a timer, so they always land with the movement.
 *
 * Everything is defensive. A missing or unready engine turns every call into
 * a no-op, and no source is ever created per frame: the layers are persistent
 * and are released the moment they stop being needed.
 *
 * Depends only on src/audio/index.ts, the shared Vec3 type, the ghost rules
 * and the two sibling modules.
 */

import type { AudioEngine, AudioHandle } from '../../audio/index.js';
import type { Vec3, WorldEventKind } from '../../core/types.js';
import { ruleFor } from '../ghosts/rules.js';
import {
  eventPosition,
  normalizeSurface,
  resolveEventSounds,
  resolveLocalSounds,
} from './events.js';
import { LoopManager } from './loops.js';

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
     * The ghost's id, so its own sounds can be limited to its voice range.
     *
     * It is optional because the caller may not know it; without it the
     * ghost's sounds carry as far as any other sound.
     */
    id?: string;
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

/** The director handed to the game. */
export interface AudioDirector {
  update(ctx: DirectorContext): void;
  /** Stop every loop and release the handles. */
  dispose(): void;
  /** True while any loop is running (for a HUD indicator). */
  readonly activeLoops: readonly string[];
}

/** Distance walked per footstep while walking. */
const STRIDE_WALK = 0.78;

/** Distance walked per footstep while sprinting. */
const STRIDE_SPRINT = 1.05;

/** A jump bigger than this is a teleport, not a walk. */
const MAX_STEP_DISTANCE = 4;

/** Distance (m) at which the ghost counts as "near" for its presence sound. */
const PRESENCE_RANGE = 12;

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
  private readonly jitter = new Jitter();

  private disposed = false;

  /** Distance walked since the last footstep. */
  private stepAccum = 0;

  /** The player's position on the previous frame. */
  private lastPos: Vec3 | null = null;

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
  }

  get activeLoops(): readonly string[] {
    return this.loops.activeLoops;
  }

  update(ctx: DirectorContext): void {
    if (this.disposed) return;
    if (!ctx) return;

    const dt = Number.isFinite(ctx.dt) ? Math.max(0, Math.min(0.5, ctx.dt)) : 0;

    this.loops.update(ctx);
    this.updateFootsteps(ctx);
    this.updatePresence(ctx, dt);
    this.playEvents(ctx);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loops.dispose();
    for (const timer of this.spatialTimers) clearTimeout(timer);
    this.spatialTimers.clear();
    for (const handle of this.pendingSpatial) this.stopHandle(handle);
    this.pendingSpatial.clear();
    this.stepAccum = 0;
    this.lastPos = null;
  }

  /* ---------------------------------------------------------- footsteps */

  /**
   * The player's own steps. They are driven by the distance walked, so they
   * always land with the movement, and randomised in pitch and gain so a walk
   * never sounds looped.
   */
  private updateFootsteps(ctx: DirectorContext): void {
    const player = ctx.player;
    const pos = player.pos;
    const last = this.lastPos;
    this.lastPos = { x: pos.x, y: pos.y, z: pos.z };

    if (!ctx.active || !player.moving || !last) return;

    const travelled = Math.hypot(pos.x - last.x, pos.z - last.z);
    if (travelled <= 0) return;
    if (travelled > MAX_STEP_DISTANCE) {
      this.stepAccum = 0;
      return;
    }

    this.stepAccum += travelled;
    const stride = player.sprinting ? STRIDE_SPRINT : STRIDE_WALK;
    if (this.stepAccum < stride) return;
    this.stepAccum -= stride;

    const surface = normalizeSurface(player.surface);
    const rate = 0.9 + this.jitter.next() * 0.2;
    const base = player.sprinting ? 0.55 : 0.42;
    const gain = base * (0.85 + this.jitter.next() * 0.3);
    this.playOneShot(`footstep:${surface}`, { gain, rate });
  }

  /* ---------------------------------------------------- ghost presence */

  /**
   * The ghost's presence. Its idle sound is spaced out so it never becomes
   * wallpaper, and its hunt cry is on its own, tighter cooldown.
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
        this.presenceTimer = this.jitter.range(PRESENCE_MIN, PRESENCE_MAX);
        // The ghost's own noises are limited to the range its rule gives.
        const range = voiceRangeOf(ghost.id);
        this.playSpatial(
          'breathing_creature',
          ghost.pos,
          { gain: 0.45, maxDistance: range },
          3.5,
        );
        this.playOneShot('breathing', { gain: 0.2 });
      }
    } else {
      this.presenceTimer = Math.min(this.presenceTimer, PRESENCE_FIRST_DELAY);
    }

    if (ghost.mode === 'hunt') {
      this.huntTimer -= dt;
      if (this.huntTimer <= 0) {
        this.huntTimer = HUNT_COOLDOWN;
        const range = voiceRangeOf(ghost.id);
        this.playSpatial(
          'scream_monster',
          ghost.pos,
          { gain: 0.7, maxDistance: range },
          2.5,
        );
        this.playSpatial(
          'staticBurst',
          ghost.pos,
          { gain: 0.2, rate: 1.2, maxDistance: range },
          0.6,
        );
      }
    } else {
      this.huntTimer = HUNT_FIRST_DELAY;
    }
  }

  /* -------------------------------------------------------------- events */

  /** Turn this frame's world events and local actions into sound. */
  private playEvents(ctx: DirectorContext): void {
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
          if (sound.space === 'spatial') {
            this.playSpatial(
              sound.id,
              pos,
              { gain: sound.gain, rate: sound.rate, maxDistance },
              sound.duration,
            );
          } else {
            this.playOneShot(sound.id, { gain: sound.gain, rate: sound.rate });
          }
        }
      }
    }

    const local = ctx.events?.local;
    if (local) {
      for (const sound of resolveLocalSounds(local.kind)) {
        this.playOneShot(sound.id, { gain: sound.gain, rate: sound.rate });
      }
    }
  }

  /* ------------------------------------------------------------ playback */

  /** Play a sound in the player's head. Never throws. */
  private playOneShot(id: string, opts?: { gain?: number; rate?: number }): void {
    const audio = this.audio;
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
    id: string,
    pos: Vec3,
    opts?: { gain?: number; rate?: number; maxDistance?: number },
    duration = 2,
  ): void {
    const audio = this.audio;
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
