/**
 * The performance HUD beat, moved out of frame().
 *
 * The host hands in a view of the state each read touches (the frame meter,
 * the F3 press and the overlay sink), so this module owns the on/off toggle
 * and the throttle clock and needs nothing back from main.ts.
 *
 * F3 turns the overlay on; while it is on the reading refreshes at most four
 * times a second and prints the same budgeted numbers the governor reads.
 */

import { FRAME_BUDGET, formatPerf, type PerfReading } from '../render/perf/index';

/** The meter slice the overlay reads. */
export interface PerfHudMeter {
  /** The latest averaged reading, or null until the meter has one. */
  latestReading(): PerfReading | null;
}

/** The overlay sink the HUD writes to. */
export interface PerfHudUi {
  setPerf(text: string | null): void;
}

/** The host state the perf HUD beat reads or calls. */
export interface PerfHudView {
  /** The frame meter taking this frame's measurement. */
  meter(): PerfHudMeter;
  /** True on the frame F3 is pressed. */
  consumeToggle(): boolean;
  /** The overlay, when the interface is built. */
  ui(): PerfHudUi | null | undefined;
}

/** Whether the overlay is on. */
let perfOn = false;
/** Wall-clock time the overlay last refreshed, in milliseconds. */
let perfAt = 0;

/**
 * Toggle the overlay on F3 and refresh its text at most every 250 ms.
 *
 * @param view the host state the beat reads
 * @param now the frame timestamp, in milliseconds
 */
export function updatePerfHud(view: PerfHudView, now: number): void {
  if (view.consumeToggle()) {
    perfOn = !perfOn;
    view.ui()?.setPerf(perfOn ? 'measuring' : null);
  }
  if (!perfOn) return;
  if (now - perfAt < 250) return;
  perfAt = now;
  // The overlay prints the measurement the game took, with its units and the
  // budget every number was measured against.
  view.ui()?.setPerf(formatPerf(view.meter().latestReading(), FRAME_BUDGET));
}
