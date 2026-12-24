/**
 * The frame tail: HUD, render, meter close, governor and input reset, moved out
 * of frame() as one ordered beat.
 *
 * The host hands in a view of the state each call touches (the in-game gate,
 * the HUD readout, the renderer, the frame meter, the governor beat and the
 * input manager). This module owns the order: the HUD is written before the
 * draw, the meter closes after the draw so it counts what was submitted, the
 * governor reads that same reading next, and the input edges clear last.
 *
 * The HUD is written while the game is paused too: the pause screen names the
 * belt from the same model, and a menu that opens before the first frame of
 * the contract had nothing on it until the player resumed.
 */

import { updateHud, type CrosshairView } from './crosshair';
import { governQuality, type GovernorBeatView } from './governor-beat';

/** The renderer slice the tail asks to draw one frame. */
export interface FrameTailRenderer {
  render(): void;
}

/** The host state and sinks the frame tail reads or calls. */
export interface FrameTailView {
  /** True while the match is on screen, paused or not. */
  inGame(): boolean;
  /** The HUD readout's live state. */
  hud(): CrosshairView;
  /** The renderer, when one is built. */
  render(): FrameTailRenderer | null | undefined;
  /** Close the frame meter once the renderer has counted the frame. */
  endFrame(): void;
  /** The governor beat's live state, read after the meter closes. */
  governor(): GovernorBeatView;
  /** Clear this frame's input edges. */
  endInput(): void;
}

/**
 * Runs the end of one frame in the order the game has always used.
 *
 * @param view the host state and sinks
 */
export function runFrameTail(view: FrameTailView): void {
  if (view.inGame()) updateHud(view.hud());
  view.render()?.render();
  // The frame is over: the meter reads the renderer, which has just counted
  // the calls and the triangles this frame submitted.
  view.endFrame();
  // The frame is measured, so the governor can look at the same reading the
  // overlay prints and decide what the next frame should cost.
  governQuality(view.governor());
  view.endInput();
}
