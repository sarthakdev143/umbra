/**
 * The F3 overlay: the numbers, and what they were measured against.
 *
 * The studio asked the player for the real numbers on their own machine, so
 * this is the thing that has to be right on a real GPU: the frame time is
 * the time between the browser's own frames, the draw calls and the
 * triangles are the ones the renderer counted for the frame it drew last,
 * and every number is printed with its unit and the budget it was measured
 * against.
 *
 * A number that cannot be taken is written as missing. A zero would read as
 * a measurement and a stale number would read as a fresh one, and both would
 * be lies.
 */

import { FRAME_BUDGET, lightsAllowed, type FrameBudget } from './budget';
import type { PerfReading } from './measure';

/** What the overlay shows when a number is not there. */
const MISSING = 'not measured';

/**
 * A count in thousands, the way the renderer prints it.
 *
 * @param count the number of triangles
 * @returns the number with its unit
 */
function thousands(count: number): string {
  return `${(count / 1000).toFixed(1)}k`;
}

/**
 * The overlay's text.
 *
 * @param reading the measurement of the last frame, or null when there is none
 * @param budget the budget the numbers are measured against
 * @returns the text the overlay shows
 */
export function formatPerf(
  reading: PerfReading | null,
  budget: FrameBudget = FRAME_BUDGET,
): string {
  if (!reading) return 'measuring…';

  const render = reading.render;
  const allowed = lightsAllowed(reading.quality);
  const lines = [
    `${reading.fps.toFixed(0)} fps · ${reading.frameMs.toFixed(1)} ms/frame ` +
      `(target ${budget.frameMs.toFixed(1)} ms)`,
    `JS ${reading.jsMs.toFixed(1)} ms (budget ${budget.jsFrameMs} ms)`,
    render
      ? `scene ${render.drawCalls} calls · ${thousands(render.triangles)} tris ` +
        `(budget ${budget.drawCalls} · ${thousands(budget.triangles)})`
      : `scene: ${MISSING}`,
    render
      ? `frame ${render.frameCalls} calls · ${thousands(render.frameTriangles)} tris · ` +
        `${render.passes} passes`
      : `frame: ${MISSING}`,
    render
      ? `${render.lightsDrawn} lights · ${render.shadowCasters} shadow casters ` +
        `(budget ${allowed} · ${budget.shadowCasters})`
      : `lights: ${MISSING}`,
    `quality ${reading.quality} · scale ${reading.renderScale.toFixed(2)}`,
  ];
  return lines.join('\n');
}
