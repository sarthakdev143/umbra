/**
 * The adaptive quality: the renderer follows the frame.
 *
 * The game used to step the renderer down when the frame was slow and never
 * bring it back, so a machine that had one bad minute played the rest of the
 * night at the picture it was given. The governor here does both: it gives
 * something up when the frame is over the budget and gives it back when the
 * frame is under it.
 *
 * The order of the ladder is the order of what is worth keeping. The
 * resolution goes first, because it is the cheapest thing to lose and the
 * one that costs the most to keep: the picture softens and the game still
 * plays. The quality level goes next, because it takes the post-processing
 * chain and the shadow map with it, and the picture changes more.
 *
 * The ladder has a dead band. A display that is running at the target rate
 * reports the refresh interval and not the work the frame did, so the
 * governor waits until the frame is clearly over the budget before it takes
 * anything away, and it only gives it back once the frame is clearly under.
 */

import type { QualityLevel } from '../../core/types';
import {
  FRAME_BUDGET,
  MIN_RENDER_SCALE,
  QUALITY_ORDER,
  RENDER_SCALE_STEP,
  type FrameBudget,
} from './budget';
import type { PerfReading } from './measure';

/** What the governor needs from the renderer. */
export interface QualityTarget {
  /** The quality the renderer is running at now. */
  getQuality(): QualityLevel;
  /** The highest quality the player asked for: the governor may not go past it. */
  getQualityCeiling(): QualityLevel;
  /** Set the quality the renderer runs at. */
  setEffectiveQuality(level: QualityLevel): void;
  /** The fraction of the canvas the scene is rendered at. */
  getRenderScale(): number;
  /** The largest fraction the current quality allows. */
  getMaxRenderScale(): number;
  /** Set the fraction of the canvas the scene is rendered at. */
  setRenderScale(scale: number): void;
}

/** What the governor wants the renderer to do. */
export type QualityAction =
  | { readonly kind: 'quality'; readonly level: QualityLevel }
  | { readonly kind: 'scale'; readonly value: number };

/** How long the renderer is left alone after a change, in milliseconds. */
export const ADAPT_COOLDOWN_MS = 1500;

/**
 * The governor.
 *
 * It is given the measurement and it says what should change, or nothing.
 * It does not touch the renderer itself: the caller does that, so the
 * governor can be driven in a test without a GPU.
 */
export class AdaptiveQuality {
  private readonly target: QualityTarget;
  private readonly budget: FrameBudget;
  private cooldownUntil = 0;

  /**
   * @param target the renderer the governor drives
   * @param budget the budget the frame is held to
   */
  constructor(target: QualityTarget, budget: FrameBudget = FRAME_BUDGET) {
    this.target = target;
    this.budget = budget;
  }

  /**
   * What the governor wants done about the frame.
   *
   * @param reading the measurement of the last frame
   * @returns the change to make, or null when nothing should change
   */
  update(reading: PerfReading | null): QualityAction | null {
    if (!reading) return null;
    if (reading.at < this.cooldownUntil) return null;
    const frameMs = reading.frameMs;
    if (!Number.isFinite(frameMs) || frameMs <= 0) return null;

    if (frameMs > this.budget.frameMs * this.budget.dropAt) {
      // The frame is too slow. The resolution goes first.
      const scale = this.target.getRenderScale();
      if (scale > MIN_RENDER_SCALE + 1e-6) {
        this.cooldownUntil = reading.at + ADAPT_COOLDOWN_MS;
        return {
          kind: 'scale',
          value: Math.max(MIN_RENDER_SCALE, scale - RENDER_SCALE_STEP),
        };
      }
      // The resolution is as low as it goes. The quality level goes next.
      const index = QUALITY_ORDER.indexOf(this.target.getQuality());
      if (index > 0) {
        this.cooldownUntil = reading.at + ADAPT_COOLDOWN_MS;
        return { kind: 'quality', level: QUALITY_ORDER[index - 1] };
      }
      return null;
    }

    if (frameMs <= this.budget.frameMs * this.budget.restoreAt) {
      // The frame is fast enough. The quality level comes back first.
      const index = QUALITY_ORDER.indexOf(this.target.getQuality());
      const ceiling = QUALITY_ORDER.indexOf(this.target.getQualityCeiling());
      if (index < ceiling) {
        this.cooldownUntil = reading.at + ADAPT_COOLDOWN_MS;
        return { kind: 'quality', level: QUALITY_ORDER[index + 1] };
      }
      // The quality is where the player asked for it. The resolution follows.
      const max = this.target.getMaxRenderScale();
      const scale = this.target.getRenderScale();
      if (scale < max - 1e-6) {
        this.cooldownUntil = reading.at + ADAPT_COOLDOWN_MS;
        return { kind: 'scale', value: Math.min(max, scale + RENDER_SCALE_STEP) };
      }
    }
    return null;
  }
}
