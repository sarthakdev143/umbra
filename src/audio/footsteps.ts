/**
 * Umbra — surface aware footsteps.
 *
 * A footstep is a short filtered-noise transient whose filter settings come
 * from the surface under the foot (wood, carpet, tile, concrete, gravel,
 * water, metal). Every step is randomised — pitch and gain drift by up to
 * +-12% and the noise starts at a random offset in the noise buffer — so a
 * walk cycle never reads as a loop. Alternating feet get a small, opposite
 * stereo offset so the walk has a sense of left/right weight.
 *
 * Depends only on src/audio/synthesis.ts.
 */

import { contextRandom } from './rng';
import {
  footstep,
  retargetVoice,
  type FootstepSurface,
  type ProceduralVoice,
} from './synthesis';

/** Every surface the footstep synthesiser understands. */
export const FOOTSTEP_SURFACES = [
  'wood',
  'carpet',
  'tile',
  'concrete',
  'gravel',
  'water',
  'metal',
] as const satisfies readonly FootstepSurface[];

/** Maximum random pitch/gain deviation applied to a single step. */
export const FOOTSTEP_VARIATION = 0.12;

export interface FootstepOptions {
  /** Extra speed multiplier on top of the randomised pitch. */
  rate?: number;
  /** Base gain for the step. */
  gain?: number;
  /** Playback intensity (running steps are louder). 0..1 is typical. */
  intensity?: number;
  /** Explicit stereo position; when omitted the machine alternates feet. */
  pan?: number;
}

/**
 * Plays randomised footsteps and alternates the stereo offset between feet.
 */
export class FootstepMachine {
  private foot = 0;

  /** Which foot plays next: 0 = left, 1 = right. */
  get nextFoot(): number {
    return this.foot;
  }

  /**
   * Build one randomised footstep voice. The caller connects
   * `voice.output` wherever the sound should go (usually a spatial chain).
   */
  create(
    ctx: AudioContext,
    surface: FootstepSurface,
    opts: FootstepOptions = {},
  ): ProceduralVoice {
    // The little variation of a step — its pitch, its weight — is drawn
    // from the seeded stream, so the same walk sounds the same twice.
    const rand = contextRandom(ctx);
    const vary = (amount: number): number => 1 + (rand() * 2 - 1) * amount;

    const rate = (opts.rate ?? 1) * vary(FOOTSTEP_VARIATION);
    const gain = (opts.gain ?? 1) * vary(FOOTSTEP_VARIATION);
    const intensity = opts.intensity ?? 0.7;

    const voice = footstep(ctx, surface, intensity, { rate, gain });

    // Alternate a subtle left/right offset between the two feet.
    const pan = opts.pan ?? (this.foot === 0 ? -0.14 : 0.14);
    this.foot = 1 - this.foot;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    voice.output.connect(panner);

    return retargetVoice(voice, panner);
  }
}

/**
 * Parse a footstep sound id into a surface.
 * Accepts "footstep", "footstep_wood", "footstep:wood", "steps.tile", ...
 */
export function parseFootstepSurface(
  id: string,
): { surface: FootstepSurface; explicit: boolean } | null {
  const match = /^(?:footstep|footsteps|step)[_:.-]?([a-z]*)$/i.exec(id.trim());
  if (!match) return null;
  const name = (match[1] ?? '').toLowerCase();
  if (!name) return { surface: 'wood', explicit: false };
  const known = FOOTSTEP_SURFACES.find((s) => s === name);
  return { surface: known ?? 'wood', explicit: known !== undefined };
}
