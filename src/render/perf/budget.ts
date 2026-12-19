/**
 * The frame budget: what one frame of Umbra is allowed to cost.
 *
 * There is one budget in the repository and it lives here. The F3 overlay
 * prints it next to the measurement, the adaptive quality steps the renderer
 * down when the measurement is over the budget, and the performance inspector
 * checks every map against it. A second copy of these numbers anywhere else
 * would be a second truth, and a truth that disagrees with the first.
 *
 * The draw call and triangle counts bound the scene's own submissions. On
 * high and ultra the ambient occlusion pass draws the scene, and its shadow
 * maps, a second time, so the frame's totals are not bounded by those
 * numbers; the chain itself is bounded by the pass count below, not by the
 * frame's draw calls.
 */

import type { QualityLevel } from '../../core/types';

export interface FrameBudget {
  /** The frame rate the game aims for. */
  readonly targetFps: number;
  /** The milliseconds a frame may take at the target rate: 16.7 at 60 fps. */
  readonly frameMs: number;
  /**
   * The frame time at which the quality steps down, as a multiple of
   * `frameMs`. The margin is there because a display running at the target
   * rate reports the refresh interval, not the work the frame did.
   */
  readonly dropAt: number;
  /**
   * The frame time at which the quality is given back, as a multiple of
   * `frameMs`. It sits below `dropAt` so the quality cannot oscillate
   * between two levels on a machine that is sitting on the edge.
   */
  readonly restoreAt: number;
  /** The JavaScript the game's own frame work may cost, in milliseconds. */
  readonly jsFrameMs: number;
  /** The draw calls the scene may submit in one frame. */
  readonly drawCalls: number;
  /** The triangles the scene may submit in one frame. */
  readonly triangles: number;
  /** The lights that may cast a shadow in one frame. */
  readonly shadowCasters: number;
  /** The post-processing passes one frame may run. */
  readonly passes: number;
}

/**
 * How many lights a frame may submit to the shader, and where they come from.
 *
 * three.js puts every visible light into the fragment shader and evaluates
 * all of them for every pixel, so the light count is the cost of the light.
 * The building's lights are the ones the culling rule controls; the carried
 * ones are the torch, the torch's spill and the fill, which the renderer
 * always draws; the always ones are the moon and the fill of the place; and
 * CANDLE_POOL_POINTS reserves the candle pool's permanent point lights on
 * top of all of them (see below).
 */
export interface LightBudget {
  /** The point lights the building may keep lit. */
  readonly points: number;
  /** The spot lights the building may keep lit. */
  readonly spots: number;
  /** The lights the renderer always carries: the torch, its spill and the fill. */
  readonly carried: number;
  /** The lights the building always carries: the moon and the fill. */
  readonly always: number;
}

/**
 * The light budget at each quality level.
 *
 * The point light counts are the ones the game has always used. The spot
 * light counts are new: the shafts of moonlight through the windows used to
 * stay lit whatever the distance, so every building carried three spot
 * lights in its shader from the moment it loaded to the moment it was thrown
 * away.
 */
export const LIGHT_BUDGET: Record<QualityLevel, LightBudget> = {
  low: { points: 3, spots: 1, carried: 3, always: 2 },
  medium: { points: 6, spots: 1, carried: 3, always: 2 },
  high: { points: 10, spots: 2, carried: 3, always: 2 },
  ultra: { points: 16, spots: 3, carried: 3, always: 2 },
};

/**
 * Point lights the candle pool may add to the shader, at every quality.
 *
 * The candle prop (src/game/props/candle.ts) borrows its light from a
 * pool that, once a candle has spawned in a scene, sits in that scene
 * permanently — intensity 0 when unused, because the light count must
 * not move or every material recompiles. three.js evaluates every
 * visible light per fragment regardless of intensity, so the pool is a
 * real shader cost and the budget reserves for it explicitly:
 * lightsAllowed() includes these points at every preset.
 *
 * Low preset arithmetic: 3 culled points + 8 pool = 11 point lights in
 * the shader (17 lights total, carried and always included). That is
 * accepted, not hidden: the pool only enters a scene after the ghost's
 * candle tell, so most scenes never pay it, and the alternative —
 * reserving by cutting the cull — would leave low with no lit room
 * lights once a candle spawned (3 - 8 < 0). No GPU measurement backs
 * this number; the performance inspector bounds it by asserting drawn
 * stays inside the pool-aware allowance with a lit candle in the scene,
 * at every preset. This must equal CANDLE_POOL_SIZE in candle.ts.
 */
export const CANDLE_POOL_POINTS = 8;

/**
 * How many lights one frame may submit, at a quality level.
 *
 * @param quality the quality the renderer is running at
 * @returns the number of lights the shader may carry
 */
export function lightsAllowed(quality: QualityLevel): number {
  const light = LIGHT_BUDGET[quality];
  return light.points + light.spots + light.carried + light.always + CANDLE_POOL_POINTS;
}

/**
 * The budget the build is held to.
 *
 * Every number here was measured on the eight maps with the performance
 * inspector, and every number is checked by that inspector, so the budget
 * cannot drift away from the build without the inspector failing.
 */
export const FRAME_BUDGET: FrameBudget = {
  targetFps: 60,
  frameMs: 1000 / 60,
  dropAt: 1.25,
  restoreAt: 1.05,
  jsFrameMs: 8,
  drawCalls: 200,
  triangles: 300_000,
  shadowCasters: 2,
  passes: 5,
};

/**
 * The smallest fraction of the canvas the scene is rendered at.
 *
 * Below this the picture stops being a picture, so the adaptive quality
 * stops there rather than going on taking the resolution away.
 */
export const MIN_RENDER_SCALE = 0.4;

/** How much of the canvas is given up at a time. */
export const RENDER_SCALE_STEP = 0.15;

/**
 * The shortest interval between two governor-driven quality-level changes.
 *
 * A render-scale step is cheap (a resize), but a quality flip rebuilds the
 * composer and recompiles programs, so flips are rate-limited separately
 * from the governor's short all-change cooldown: 5 s is 300 frames at the
 * 60 fps target, several meter windows over which a borderline frame time
 * has to prove itself before the level moves again. A flip refused inside
 * the interval is dropped, not deferred — the next governor evaluation
 * re-decides from fresh readings. Manual quality choices are not gated.
 */
export const GOVERNOR_QUALITY_FLIP_INTERVAL_MS = 5000;

/** The quality levels, cheapest first. */
export const QUALITY_ORDER: readonly QualityLevel[] = [
  'low',
  'medium',
  'high',
  'ultra',
];

/**
 * The budget as one line, for the overlay and the inspector's tables.
 *
 * @param budget the budget to describe
 * @returns the line
 */
export function describeBudget(budget: FrameBudget = FRAME_BUDGET): string {
  return (
    `${budget.drawCalls} calls · ${Math.round(budget.triangles / 1000)}k tris · ` +
    `${budget.shadowCasters} shadow · ${budget.passes} passes · ` +
    `${budget.jsFrameMs} ms js`
  );
}
