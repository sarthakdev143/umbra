/**
 * The measurement: what one frame of Umbra actually cost.
 *
 * The frame rate this repository has measured came from software rendering on
 * a hosted runner, which is not the game. The numbers that matter are the
 * ones the player's own machine produces, and this module is where they are
 * taken: the frame time between the frames the browser gave us, the
 * JavaScript the game's own work cost, and what the renderer counted for the
 * frame it drew last.
 *
 * A reading that cannot be taken is reported as missing. A zero would look
 * like a measurement, and a stale number would look like a fresh one, and
 * both would be lies.
 */

import type { QualityLevel } from '../../core/types';

/** What the renderer counted for the last frame it drew. */
export interface RenderReport {
  /** The draw calls the scene submitted in the last rendered frame. */
  readonly drawCalls: number;
  /** The triangles the scene submitted in the last rendered frame. */
  readonly triangles: number;
  /** Every draw call the last frame submitted, the post chain included. */
  readonly frameCalls: number;
  /** Every triangle the last frame submitted, the post chain included. */
  readonly frameTriangles: number;
  /** The lights the last frame submitted to the shader. */
  readonly lightsDrawn: number;
  /** The lights that cast a shadow in the last frame. */
  readonly shadowCasters: number;
  /** The post-processing passes the last frame ran. */
  readonly passes: number;
}

/** What the meter needs from the renderer. */
export interface RenderProbe {
  /** What the last rendered frame cost, or null when nothing has been drawn. */
  frameReport(): RenderReport | null;
  /** The quality the renderer is running at. */
  getQuality(): QualityLevel;
  /** The fraction of the canvas the scene is rendered at. */
  getRenderScale(): number;
}

/** One measurement of the frame. */
export interface PerfReading {
  /** The measured frame rate. */
  readonly fps: number;
  /** The measured frame time, in milliseconds. */
  readonly frameMs: number;
  /** The JavaScript the game's own frame work cost, in milliseconds. */
  readonly jsMs: number;
  /** What the renderer counted, or null when there is no measurement. */
  readonly render: RenderReport | null;
  /** The quality the renderer is running at. */
  readonly quality: QualityLevel;
  /** The fraction of the canvas the scene is rendered at. */
  readonly renderScale: number;
  /** When the reading was taken, in milliseconds. */
  readonly at: number;
}

/** How many frames the measurement averages over. */
const WINDOW = 90;

/**
 * The meter: it watches the frames and says what they cost.
 *
 * The meter is told when a frame begins and when it ends. The frame time
 * comes from the browser's own frame timestamps, and the JavaScript time
 * from the clock around the frame's work.
 */
export class FrameMeter {
  private readonly probe: RenderProbe | null;
  private readonly clock: () => number;
  private readonly frameTimes: number[] = [];
  private readonly jsTimes: number[] = [];
  private previousFrameAt: number | null = null;
  private workStartedAt = 0;
  private latest: PerfReading | null = null;

  /**
   * @param probe where the renderer numbers come from
   * @param clock the clock the JavaScript time is measured with
   */
  constructor(
    probe: RenderProbe | null = null,
    clock: () => number = () => performance.now(),
  ) {
    this.probe = probe;
    this.clock = clock;
  }

  /**
   * Called at the top of the frame.
   *
   * @param frameAt the browser's timestamp for this frame
   */
  beginFrame(frameAt: number): void {
    this.workStartedAt = this.clock();
    const previous = this.previousFrameAt;
    if (previous !== null) {
      const period = frameAt - previous;
      if (period > 0 && Number.isFinite(period)) {
        this.frameTimes.push(period);
        if (this.frameTimes.length > WINDOW) this.frameTimes.shift();
      }
    }
    this.previousFrameAt = frameAt;
  }

  /**
   * Called at the bottom of the frame, after the scene has been drawn.
   *
   * @returns the reading for this frame, or null when there is not one yet
   */
  endFrame(): PerfReading | null {
    const js = this.clock() - this.workStartedAt;
    if (js >= 0 && Number.isFinite(js)) {
      this.jsTimes.push(js);
      if (this.jsTimes.length > WINDOW) this.jsTimes.shift();
    }
    this.latest = this.read();
    return this.latest;
  }

  /**
   * The measurement as it stands.
   *
   * @returns the reading, or null when there are not enough frames for one
   */
  read(): PerfReading | null {
    // One period is not a frame rate: a reading needs two of them, or the
    // number it reports is a single sample wearing the name of a rate.
    if (this.frameTimes.length < 2) return null;
    let total = 0;
    for (const time of this.frameTimes) total += time;
    const frameMs = total / this.frameTimes.length;
    let jsTotal = 0;
    for (const time of this.jsTimes) jsTotal += time;
    const jsMs = this.jsTimes.length ? jsTotal / this.jsTimes.length : 0;
    return {
      fps: frameMs > 0 ? 1000 / frameMs : 0,
      frameMs,
      jsMs,
      render: this.probe ? this.probe.frameReport() : null,
      quality: this.probe ? this.probe.getQuality() : 'medium',
      renderScale: this.probe ? this.probe.getRenderScale() : 1,
      at: this.clock(),
    };
  }

  /**
   * The last reading the meter took.
   *
   * @returns the reading, or null when there is not one yet
   */
  latestReading(): PerfReading | null {
    return this.latest;
  }
}
