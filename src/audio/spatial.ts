/**
 * Umbra — spatial audio.
 *
 * Every world emitter owns a small chain:
 *
 *     source -> input Gain -> lowpass (occlusion) -> Panner (HRTF) -> bus
 *
 * The chains are pooled: a released chain keeps its three nodes alive but is
 * disconnected from the bus, so a long session creates a bounded number of
 * audio nodes no matter how many emitters come and go.
 *
 * Occlusion is per-emitter because every chain owns its own biquad filter.
 * The game installs a provider (raycast listener -> emitter); 0 means clear
 * line of sight, 1 means fully blocked. Full block applies a 900 Hz low-pass
 * and -6 dB, which is what the filter's own gain parameter is for.
 *
 * Depends on nothing but the DOM lib and the shared Vec3 type.
 */

import type { Vec3 } from '../core/types';

/** Cut-off frequency applied to a fully occluded emitter. */
export const OCCLUSION_CUTOFF_HZ = 900;
/** Attenuation applied to a fully occluded emitter, in dB. */
export const OCCLUSION_ATTENUATION_DB = -6;
/** Frequency of a completely clear emitter (bypasses the filter). */
export const OCCLUSION_OPEN_HZ = 20000;

/** Game supplied raycast hook. Returns 0 (clear) .. 1 (fully blocked). */
export type OcclusionProvider = (from: Vec3, to: Vec3) => number;

/** One pooled spatial chain. */
export interface SpatialChain {
  /** Source gain — the engine connects the voice into this. */
  readonly input: GainNode;
  /** Low-pass used for occlusion (its `gain` param carries the -6 dB). */
  readonly filter: BiquadFilterNode;
  /** HRTF panner. */
  readonly panner: PannerNode;
  /** Bus the chain currently feeds, or null while pooled. */
  bus: AudioNode | null;
  /**
   * The distance past which this emitter falls silent, in metres.
   *
   * It is always a real distance: an emitter with no reach of its own falls
   * back to the pool's, so no sound is heard further than the roster says.
   */
  maxDistance: number;
}

/** Legacy-style listener/panner interface (pre AudioParam positions). */
interface LegacyPositionable {
  positionX?: AudioParam;
  positionY?: AudioParam;
  positionZ?: AudioParam;
  forwardX?: AudioParam;
  forwardY?: AudioParam;
  forwardZ?: AudioParam;
  upX?: AudioParam;
  upY?: AudioParam;
  upZ?: AudioParam;
  setPosition?: (x: number, y: number, z: number) => void;
  setOrientation?: (
    fx: number,
    fy: number,
    fz: number,
    ux: number,
    uy: number,
    uz: number,
  ) => void;
}

export interface SpatialOptions {
  /** Distance at which the emitter is at unity gain. */
  refDistance?: number;
  /** Beyond this distance the emitter is silent. */
  maxDistance?: number;
  /** How fast the sound falls off with distance. */
  rolloffFactor?: number;
  /** Upper bound on pooled chains (guards against runaway emitters). */
  maxChains?: number;
}

const DEFAULTS: Required<SpatialOptions> = {
  refDistance: 1.5,
  // The reach a sound carries when nothing says otherwise: the roster's
  // "the usual 20 m".
  maxDistance: 20,
  rolloffFactor: 1.4,
  maxChains: 48,
};

/** Update the listener pose, preferring AudioParams over the legacy API. */
export function setListenerPose(
  ctx: AudioContext,
  pos: Vec3,
  forward: Vec3,
  up: Vec3,
  smoothing = 0.02,
): void {
  const listener = ctx.listener as unknown as LegacyPositionable;
  const t = ctx.currentTime;

  if (listener.positionX && listener.positionY && listener.positionZ) {
    listener.positionX.setTargetAtTime(pos.x, t, smoothing);
    listener.positionY.setTargetAtTime(pos.y, t, smoothing);
    listener.positionZ.setTargetAtTime(pos.z, t, smoothing);
  } else if (listener.setPosition) {
    listener.setPosition(pos.x, pos.y, pos.z);
  }

  if (listener.forwardX && listener.forwardY && listener.forwardZ) {
    listener.forwardX.setTargetAtTime(forward.x, t, smoothing);
    listener.forwardY.setTargetAtTime(forward.y, t, smoothing);
    listener.forwardZ.setTargetAtTime(forward.z, t, smoothing);
  }

  if (listener.upX && listener.upY && listener.upZ) {
    listener.upX.setTargetAtTime(up.x, t, smoothing);
    listener.upY.setTargetAtTime(up.y, t, smoothing);
    listener.upZ.setTargetAtTime(up.z, t, smoothing);
  } else if (listener.setOrientation) {
    listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
  }
}

/** Move a panner, preferring AudioParams over the legacy API. */
export function setPannerPosition(
  panner: PannerNode,
  pos: Vec3,
  smoothing = 0.015,
): void {
  const p = panner as unknown as LegacyPositionable;
  const t = panner.context.currentTime;

  if (p.positionX && p.positionY && p.positionZ) {
    p.positionX.setTargetAtTime(pos.x, t, smoothing);
    p.positionY.setTargetAtTime(pos.y, t, smoothing);
    p.positionZ.setTargetAtTime(pos.z, t, smoothing);
  } else if (p.setPosition) {
    p.setPosition(pos.x, pos.y, pos.z);
  }
}

/**
 * Apply an occlusion amount (0 clear .. 1 blocked) to a chain.
 * Fully blocked = 900 Hz low-pass at -6 dB; clear = filter fully open.
 */
export function applyOcclusion(
  chain: SpatialChain,
  amount: number,
  smoothing = 0.04,
): void {
  const a = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  const t = chain.panner.context.currentTime;
  const freq = OCCLUSION_OPEN_HZ * Math.pow(OCCLUSION_CUTOFF_HZ / OCCLUSION_OPEN_HZ, a);
  const gainDb = OCCLUSION_ATTENUATION_DB * a;
  chain.filter.frequency.setTargetAtTime(freq, t, smoothing);
  chain.filter.gain.setTargetAtTime(gainDb, t, smoothing);
}

/**
 * The gain an emitter carries at a distance.
 *
 * A sound is heard as far as its reach says and is silent past it, so the
 * gain falls to zero over the reach. This is an envelope on top of the
 * panner's own distance model: the model shapes the sound on the way and
 * this decides where it stops.
 *
 * A shorter reach is quieter at every distance inside it, never louder.
 */
export function reachGain(distance: number, reach: number): number {
  if (!Number.isFinite(reach) || reach <= 0) return 1;
  const d = Number.isFinite(distance) && distance > 0 ? distance : 0;
  if (d >= reach) return 0;
  return 1 - d / reach;
}

/**
 * Apply an emitter's reach to its chain.
 *
 * The chain's input gain carries the envelope, so the sound keeps the
 * panner's own falloff and simply stops at the reach.
 */
export function applyReachGain(
  chain: SpatialChain,
  distance: number,
  smoothing = 0.04,
): void {
  const t = chain.panner.context.currentTime;
  chain.input.gain.setTargetAtTime(
    reachGain(distance, chain.maxDistance),
    t,
    smoothing,
  );
}

/** Creates and recycles spatial chains. */
export class PannerPool {
  private readonly ctx: AudioContext;
  private readonly options: Required<SpatialOptions>;
  private readonly free: SpatialChain[] = [];
  private activeCount = 0;
  private disposed = false;

  constructor(ctx: AudioContext, options: SpatialOptions = {}) {
    this.ctx = ctx;
    this.options = { ...DEFAULTS, ...options };
  }

  /** Chains currently parked in the pool (reusable). */
  get pooled(): number {
    return this.free.length;
  }

  /** Chains ever created. */
  get created(): number {
    return this.free.length + this.activeCount;
  }

  private build(): SpatialChain {
    const input = this.ctx.createGain();
    input.gain.value = 1;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = OCCLUSION_OPEN_HZ;
    filter.Q.value = 0.7;
    filter.gain.value = 0;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = this.options.refDistance;
    panner.maxDistance = this.options.maxDistance;
    panner.rolloffFactor = this.options.rolloffFactor;
    panner.coneInnerAngle = 360;

    input.connect(filter);
    filter.connect(panner);

    return { input, filter, panner, bus: null, maxDistance: 0 };
  }

  /**
   * Take a chain and connect it to a bus.
   *
   * `maxDistance` is how far this emitter carries, in metres. Zero keeps the
   * pool's own reach.
   */
  acquire(bus: AudioNode, maxDistance = 0): SpatialChain {
    const chain = this.free.pop() ?? this.build();
    if (!chain.bus) {
      chain.panner.connect(bus);
      chain.bus = bus;
      this.activeCount++;
    }
    chain.input.gain.value = 1;
    chain.filter.frequency.value = OCCLUSION_OPEN_HZ;
    chain.filter.gain.value = 0;
    // A reused chain keeps the last emitter's reach, so it is set every time.
    // An emitter with no reach of its own falls back to the pool's, so no
    // sound is ever heard further than the roster says it can be.
    chain.maxDistance =
      Number.isFinite(maxDistance) && maxDistance > 0
        ? maxDistance
        : this.options.maxDistance;
    this.applyReach(chain);
    return chain;
  }

  /** Return a chain to the pool: disconnect it from its bus but keep the nodes. */
  release(chain: SpatialChain): void {
    if (!chain.bus) return;
    try {
      chain.panner.disconnect();
    } catch {
      /* ignore */
    }
    chain.bus = null;
    this.activeCount = Math.max(0, this.activeCount - 1);
    if (this.disposed) {
      // The pool was torn down while this chain was still live — drop it.
      this.destroy(chain);
      return;
    }
    if (this.free.length < this.options.maxChains) {
      this.free.push(chain);
    } else {
      // Pool is full — drop the chain entirely instead of growing forever.
      this.destroy(chain);
    }
  }

  /**
   * Point a chain's panner at its reach.
   *
   * Every chain uses the same inverse distance model, so a sound that
   * carries less far is quieter rather than louder: the reach is an
   * envelope on the chain's input gain, not a different curve.
   *
   * The old version put a ranged emitter on the linear model, which is
   * louder than the inverse model everywhere inside the reach. A ghost that
   * is only heard close by came out louder than every other ghost.
   */
  private applyReach(chain: SpatialChain): void {
    const panner = chain.panner;
    panner.distanceModel = 'inverse';
    panner.rolloffFactor = this.options.rolloffFactor;
    panner.refDistance = this.options.refDistance;
    panner.maxDistance = this.options.maxDistance;
  }

  /** Disconnect and forget every chain (full teardown). */
  disposeAll(): void {
    this.disposed = true;
    const all = [...this.free];
    this.free.length = 0;
    for (const chain of all) this.destroy(chain);
    this.activeCount = 0;
  }

  /** Fully disconnect one chain's nodes. */
  private destroy(chain: SpatialChain): void {
    try {
      chain.input.disconnect();
      chain.filter.disconnect();
      chain.panner.disconnect();
    } catch {
      /* ignore */
    }
  }
}
