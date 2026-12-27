/**
 * Umbra — the audio director's continuous layers.
 *
 * These are the sounds that last: the EMF needle that rises as the ghost
 * closes in, the spirit box carrier, the UV lamp's hum, the heartbeat that
 * quickens with fear, the breathing and the sanity drone.
 *
 * Rules this module obeys:
 *
 *  - A layer is a *persistent* source. It is created once when the situation
 *    calls for it and released the moment it stops being needed. Nothing here
 *    is created per frame.
 *  - The engine only hands out a long-lived handle through `playSpatial()`,
 *    so the player's own layers live on the player and follow them around.
 *    The engine's per-emitter distance model keeps them at unity gain.
 *  - Every layer plays on the bus its place in the mix says it does: the
 *    tools and the investigator's own body on the effects bus, the sanity
 *    drone on the ambience bus, where it is a bed under the room.
 *  - Every layer releases its handle in `dispose()`, so the engine's live
 *    source count returns to whatever it was before the director existed.
 *
 * Depends only on src/audio/index.ts, the shared Vec3 type, the mix table
 * and the director context type.
 */

import type { AudioEngine, AudioHandle, AudioSubBus } from '../../audio/index.js';
import type { Vec3 } from '../../core/types.js';
import { LAYER_CEILINGS, type MixLayerId } from './mix.js';
import type { DirectorContext } from './director.js';

/** The continuous layers the director owns. */
export type LoopId =
  'emf' | 'spiritbox' | 'uv' | 'dots' | 'heartbeat' | 'breathing' | 'drone';

/** Every loop id, in HUD order. */
export const LOOP_IDS: readonly LoopId[] = [
  'emf',
  'spiritbox',
  'uv',
  'dots',
  'heartbeat',
  'breathing',
  'drone',
];

/** Distance (m) at which the ghost counts as "near" — the heartbeat starts. */
export const GHOST_NEAR_DISTANCE = 12;

/** Distance (m) at or below which the EMF buzz reads level 5. */
const EMF_MAX_DISTANCE = 3;

/** Distance (m) at or beyond which the EMF buzz is silent (level 0). */
const EMF_FAR_DISTANCE = 18;

/** Sanity at which the heartbeat is at full urgency. */
export const SANITY_HEARTBEAT_URGENT = 40;

/** Sanity below which breathing becomes audible. */
export const SANITY_BREATHING_ON = 45;

/** Sanity below which the sanity drone fades in. */
export const SANITY_DRONE_ON = 30;

/** How far (m) the player may drift before a personal layer is re-placed. */
const FOLLOW_EPSILON = 0.08;

/** The engine sound id behind each loop. */
const LOOP_SOUND: Record<LoopId, string> = {
  emf: 'emfBuzz',
  spiritbox: 'spiritBox',
  uv: 'uvHum',
  dots: 'dotsProjector',
  heartbeat: 'heartbeat',
  breathing: 'breathing',
  drone: 'sanityDrone',
};

/**
 * The bus each loop plays on.
 *
 * The tools and the investigator's own body are the effects bus. The sanity
 * drone is on the ambience bus, because it is a bed: it is pushed down with
 * the room when the ghost starts hunting, and it sits low enough that the
 * investigator's own footstep is always heard over it.
 */
const LOOP_BUS: Record<LoopId, AudioSubBus> = {
  emf: 'sfx',
  spiritbox: 'sfx',
  uv: 'sfx',
  dots: 'sfx',
  heartbeat: 'sfx',
  breathing: 'sfx',
  drone: 'ambience',
};

/** The layer of the mix each loop belongs to. */
const LOOP_LAYER: Record<LoopId, MixLayerId> = {
  emf: 'player',
  spiritbox: 'player',
  uv: 'player',
  dots: 'player',
  heartbeat: 'player',
  breathing: 'player',
  drone: 'drone',
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Normalise a tool id so 'spirit box', 'spirit_box' and 'spiritBox' all
 * resolve to the same tool.
 */
export function normalizeToolId(id: string | null | undefined): string {
  return (id ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/**
 * The EMF level (0..5) for a ghost at the given distance. The needle is
 * silent far away and saturates when the ghost is right on top of you.
 */
export function emfLevelFor(distance: number | null | undefined): number {
  if (distance === null || distance === undefined || !Number.isFinite(distance)) {
    return 0;
  }
  const d = Math.max(0, distance);
  if (d >= EMF_FAR_DISTANCE) return 0;
  const t = clamp01((EMF_FAR_DISTANCE - d) / (EMF_FAR_DISTANCE - EMF_MAX_DISTANCE));
  return Math.round(t * 5);
}

/**
 * Owns every continuous layer. One instance per director.
 *
 * The manager is deliberately dumb about *when* a layer should run — that
 * decision lives in `update()`, which is driven by the director context.
 */
export class LoopManager {
  private readonly audio: AudioEngine | null;
  private readonly handles = new Map<LoopId, AudioHandle>();
  private readonly anchors = new Map<LoopId, Vec3>();

  constructor(audio: AudioEngine | null) {
    this.audio = audio;
  }

  /** Ids of the layers that are currently running. */
  get activeLoops(): readonly string[] {
    return [...this.handles.keys()];
  }

  /**
   * Bring every layer in line with the current situation: start what is
   * needed, stop what is not, and keep the running ones modulated.
   */
  update(ctx: DirectorContext): void {
    const player = ctx.player;
    const carrying = normalizeToolId(player.carrying);

    /* ------------------------------------------------------- EMF buzz */
    if (ctx.active && carrying === 'emf') {
      const level = emfLevelFor(ctx.ghost ? ctx.ghost.distance : null);
      const handle = this.ensure('emf', player.pos, 0.2);
      // Level 5 must read as clearly different from level 1: the generator
      // raises pitch, tremolo rate and brightness, this adds the weight.
      handle?.setLevel?.(level);
      handle?.setGain(
        Math.min(LAYER_CEILINGS[LOOP_LAYER.emf], 0.2 + 0.8 * (level / 5)),
      );
      this.follow('emf', player.pos);
    } else {
      this.release('emf');
    }

    /* ------------------------------------------------------ spirit box */
    if (ctx.active && carrying === 'spiritbox') {
      const handle = this.ensure('spiritbox', player.pos, 0.6);
      // The generator treats any level above 0 as "the box is open", which is
      // what lifts the white-noise carrier out of silence.
      handle?.setLevel?.(1);
      this.follow('spiritbox', player.pos);
    } else {
      this.release('spiritbox');
    }

    /* ---------------------------------------------------------- UV lamp */
    // The lamp hums whenever it is on, and it is the one instrument that
    // tells you the ghost was here a moment ago.
    if (ctx.active && carrying === 'uv') {
      const handle = this.ensure('uv', player.pos, 0.35);
      handle?.setLevel?.(1);
      this.follow('uv', player.pos);
    } else {
      this.release('uv');
    }

    /* ----------------------------------------------------- D.O.T.S. */
    if (ctx.active && carrying === 'dots') {
      const handle = this.ensure('dots', player.pos, 0.35);
      handle?.setLevel?.(1);
      this.follow('dots', player.pos);
    } else {
      this.release('dots');
    }

    /* ------------------------------------------------------- heartbeat */
    // Round-12: this loop is the ONLY heartbeat. The hunt controller's
    // per-pulse events are gone (they stacked 4 s blobs). The loop runs
    // near the ghost OR during a hunt at any distance (review finding:
    // hunts are sanity-triggered, not proximity-triggered, so a distant
    // hunt was silent); distance folds into urgency so the cadence
    // quickens as the ghost closes, on top of the sanity curve.
    const hunting = ctx.ghost?.mode === 'hunt';
    const ghostNear =
      ctx.active &&
      ctx.ghost !== null &&
      (hunting || ctx.ghost.distance <= GHOST_NEAR_DISTANCE);
    if (ghostNear && ctx.ghost) {
      const bySanity = clamp01((100 - player.sanity) / (100 - SANITY_HEARTBEAT_URGENT));
      const byDistance = hunting
        ? clamp01(1 - ctx.ghost.distance / (GHOST_NEAR_DISTANCE * 2))
        : clamp01(1 - ctx.ghost.distance / GHOST_NEAR_DISTANCE);
      const urgency = clamp01(Math.max(bySanity, byDistance * 0.85));
      const gain = Math.min(
        LAYER_CEILINGS[LOOP_LAYER.heartbeat],
        0.02 + 0.98 * Math.pow(urgency, 1.6),
      );
      const handle = this.ensure('heartbeat', player.pos, gain);
      // setLevel drives both the tempo (52 -> 128 bpm) and the weight of the
      // thump; the handle gain keeps it inaudible at full sanity.
      handle?.setLevel?.(urgency);
      handle?.setGain(gain);
      this.follow('heartbeat', player.pos);
    } else {
      this.release('heartbeat');
    }

    /* ------------------------------------------------------- breathing */
    // The investigator's own breath: it comes up as their nerve goes, and
    // it catches when the ghost is close. It is never in the world — it is
    // in their head.
    const breath = clamp01((SANITY_BREATHING_ON - player.sanity) / SANITY_BREATHING_ON);
    const near =
      ctx.active && ctx.ghost !== null
        ? clamp01(1 - ctx.ghost.distance / GHOST_NEAR_DISTANCE)
        : 0;
    const breathGain = Math.min(
      LAYER_CEILINGS[LOOP_LAYER.breathing],
      0.6 * Math.max(breath, near * 0.7),
    );
    if (ctx.active && breathGain > 0.01) {
      const handle = this.ensure('breathing', player.pos, breathGain);
      // Level drives the depth of the inhale and how fast the cycle runs.
      handle?.setLevel?.(Math.max(breath, near * 0.7));
      handle?.setGain(breathGain);
      this.follow('breathing', player.pos);
    } else {
      this.release('breathing');
    }

    /* ----------------------------------------------------- sanity drone */
    const drone = clamp01((SANITY_DRONE_ON - player.sanity) / SANITY_DRONE_ON);
    if (ctx.active && drone > 0) {
      // The drone is a bed, so it plays on the ambience bus and it plays
      // low: the investigator's own footstep has to be heard over it.
      const handle = this.ensure('drone', player.pos, LAYER_CEILINGS[LOOP_LAYER.drone]);
      // The generator fades itself in with the level; the handle gain stays
      // constant so the fade is smooth.
      handle?.setLevel?.(drone);
      handle?.setGain(LAYER_CEILINGS[LOOP_LAYER.drone]);
      this.follow('drone', player.pos);
    } else {
      this.release('drone');
    }
  }

  /** Stop every layer and release the handles. */
  dispose(): void {
    for (const id of [...this.handles.keys()]) this.release(id);
    this.anchors.clear();
  }

  /**
   * Get (or create) the handle for a layer. Returns null when the engine is
   * missing or not ready — the layer is then simply not running.
   */
  private ensure(id: LoopId, pos: Vec3, gain: number): AudioHandle | null {
    const existing = this.handles.get(id);
    if (existing) return existing;

    const audio = this.audio;
    if (!audio || !audio.ready) return null;
    if (typeof audio.playSpatial !== 'function') return null;

    let handle: AudioHandle;
    try {
      handle = audio.playSpatial(LOOP_SOUND[id], pos, {
        gain,
        bus: LOOP_BUS[id],
      });
    } catch {
      return null;
    }
    this.handles.set(id, handle);
    this.anchors.set(id, { x: pos.x, y: pos.y, z: pos.z });
    return handle;
  }

  /** Stop a layer and let the engine recycle its chain. */
  private release(id: LoopId): void {
    const handle = this.handles.get(id);
    if (!handle) return;
    this.handles.delete(id);
    this.anchors.delete(id);
    try {
      handle.stop();
    } catch {
      /* ignore — the engine may already be gone */
    }
  }

  /**
   * Keep a personal layer attached to the player. The position is only
   * refreshed once the player has actually moved, so the engine's occlusion
   * raycast is not run every frame.
   */
  private follow(id: LoopId, pos: Vec3): void {
    const anchor = this.anchors.get(id);
    if (!anchor) return;
    const moved = Math.hypot(pos.x - anchor.x, pos.y - anchor.y, pos.z - anchor.z);
    if (moved < FOLLOW_EPSILON) return;
    this.anchors.set(id, { x: pos.x, y: pos.y, z: pos.z });
    try {
      this.handles.get(id)?.setPosition(pos);
    } catch {
      /* ignore */
    }
  }
}
