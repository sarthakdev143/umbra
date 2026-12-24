/**
 * The quality governor beat and the room-light cull, moved out of frame().
 *
 * The host hands in a view of the state each read touches (the renderer, the
 * frame meter's latest reading, the building's lights, the camera position,
 * the toast sink and the governor the boot built against the renderer), so
 * this module owns the per-frame decision, the action applied to the
 * renderer, the lowered-quality toasts and the light cull, and needs nothing
 * back from main.ts.
 *
 * The governor itself is still built during boot in main.ts because it is
 * constructed against the renderer; the host exposes that instance through
 * the view getter, so this module reads the same one every frame.
 *
 * The two calls stay separate in frame() because the render runs between
 * them: the lights are culled before the renderer draws, and the governor
 * reads the reading the meter took after that render.
 */

import type { Vector3 } from 'three';
import {
  QUALITY_ORDER,
  applyAction,
  cullLevelLights,
  ruleFor,
} from '../render/perf/index';
import type {
  AdaptiveQuality,
  LevelLight,
  PerfReading,
  QualityAction,
  QualityTarget,
} from '../render/perf/index';
import { t } from './text';

/** The host state the governor beat reads or calls. */
export interface GovernorBeatView {
  /** The renderer, when one is built. */
  render(): QualityTarget | null | undefined;
  /** The latest averaged frame measurement, or null until there is one. */
  reading(): PerfReading | null;
  /** The building's lights. */
  levelLights(): readonly LevelLight[];
  /** The camera position the cull measures from, when there is one. */
  cameraPosition(): Vector3 | null | undefined;
  /** Tell the player why the picture changed. */
  toast(text: string): void;
  /**
   * True while a match is on screen; a lowered picture elsewhere is silent.
   * Left out, the toast is not gated.
   */
  inGame?(): boolean;
  /** The governor built against the renderer, when one is built. */
  governor(): AdaptiveQuality | null | undefined;
}

/**
 * Keep only the nearest room lights switched on.
 *
 * The count of visible lights is held constant so three.js never has to recompile
 * the shaders while the player walks around. Swapping which lights are visible is
 * safe: WebGLPrograms keys the program on the light counts, not on the lights.
 */
export function cullLights(view: GovernorBeatView): void {
  const lights = view.levelLights();
  if (!lights.length) return;
  const cam = view.cameraPosition();
  if (!cam) return;
  cullLevelLights(lights, cam, ruleFor(view.render()?.getQuality() ?? 'medium'));
}

/**
 * Applies what the governor asks for.
 *
 * @param view the host state and sinks
 * @param action what the governor wants changed
 */
function applyQualityAction(view: GovernorBeatView, action: QualityAction): void {
  const render = view.render();
  if (!render) return;
  const scaleBefore = render.getRenderScale();
  const qualityBefore = render.getQuality();
  applyAction(render, action);
  const scaleAfter = render.getRenderScale();
  const qualityAfter = render.getQuality();
  // The menu and results screens keep the protection but stay quiet; the
  // next change in a match still tells the player.
  if (view.inGame?.() === false) return;
  // Something was given up, so the player is told: the picture is softer now
  // and they should know why. Nothing is said when it is given back.
  if (scaleAfter < scaleBefore) {
    view.toast(t('toast.resolutionLowered'));
    return;
  }
  if (QUALITY_ORDER.indexOf(qualityAfter) < QUALITY_ORDER.indexOf(qualityBefore)) {
    view.toast(t('toast.graphicsLowered'));
  }
}

/**
 * Lets the governor look at the frame.
 *
 * @param view the host state and sinks
 * @returns what the governor wants changed, if anything
 */
export function governQuality(view: GovernorBeatView): QualityAction | null {
  const gov = view.governor();
  if (!gov) return null;
  /** The same reading the overlay prints: one measurement, not two. */
  const reading = view.reading();
  const action = gov.update(reading, reading?.jsMs);
  if (!action) return null;
  applyQualityAction(view, action);
  return action;
}
