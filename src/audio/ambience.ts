/**
 * Umbra — layered ambience.
 *
 * Layers are independent, gain-controllable and switchable:
 *
 *   roomTone — low filtered brown noise, the "inside a building" bed
 *   wind     — pink noise through a slowly swept band-pass
 *   rain     — bright high-passed noise bed
 *   creaks   — occasional distant house creaks and settling sounds
 *   thunder  — rare, very distant low rumble
 *
 * Every noise bed runs off a seamless buffer (the head of the buffer is
 * cross-faded against its tail) so the loop point never clicks.
 *
 * Depends only on src/audio/synthesis.ts.
 */

import { doorCreak, getNoiseBuffer, type ProceduralVoice } from './synthesis';

/** Identifiers of the ambience layers the engine understands. */
export const AMBIENCE_LAYERS = [
  'roomTone',
  'wind',
  'rain',
  'creaks',
  'thunder',
] as const;

export type AmbienceLayerId = (typeof AMBIENCE_LAYERS)[number];

export interface AmbienceLayerState {
  id: AmbienceLayerId;
  active: boolean;
  gain: number;
}

interface LayerRuntime {
  /** Layer gain node (already connected to the mix output). */
  gain: GainNode;
  /** Tear down sources and nodes. */
  stop: () => void;
}

interface LayerRecord {
  id: AmbienceLayerId;
  baseGain: number;
  active: boolean;
  runtime: LayerRuntime | null;
  fadeTimer: ReturnType<typeof setTimeout> | null;
}

/** Build the nodes of one ambience layer. */
type LayerBuilder = (ctx: AudioContext, out: GainNode) => LayerRuntime;

export class AmbienceMix {
  private readonly ctx: AudioContext;
  private readonly out: GainNode;
  private readonly layers = new Map<AmbienceLayerId, LayerRecord>();
  private readonly builders = new Map<AmbienceLayerId, LayerBuilder>();

  constructor(ctx: AudioContext, out: GainNode) {
    this.ctx = ctx;
    this.out = out;

    for (const id of AMBIENCE_LAYERS) {
      this.layers.set(id, {
        id,
        baseGain: 1,
        active: false,
        runtime: null,
        fadeTimer: null,
      });
    }

    this.builders.set('roomTone', buildRoomTone);
    this.builders.set('wind', buildWind);
    this.builders.set('rain', buildRain);
    this.builders.set('creaks', buildCreaks);
    this.builders.set('thunder', buildThunder);
  }

  /** Switch a layer on/off and optionally set its gain. */
  set(id: string, active: boolean, gain?: number): void {
    const key = id as AmbienceLayerId;
    const layer = this.layers.get(key);
    if (!layer) return; // unknown layer -> ignore silently

    if (gain !== undefined && Number.isFinite(gain)) {
      layer.baseGain = Math.max(0, gain);
    }

    if (active === layer.active && layer.runtime !== null) {
      this.applyGain(layer);
      return;
    }

    layer.active = active;

    if (active) {
      if (layer.fadeTimer !== null) {
        clearTimeout(layer.fadeTimer);
        layer.fadeTimer = null;
      }
      if (!layer.runtime) {
        const builder = this.builders.get(key);
        if (builder) layer.runtime = builder(this.ctx, this.out);
      }
      this.applyGain(layer);
    } else {
      this.fadeOut(layer);
    }
  }

  /** Change a layer's gain without touching its on/off state. */
  setGain(id: string, gain: number): void {
    const layer = this.layers.get(id as AmbienceLayerId);
    if (!layer) return;
    layer.baseGain = Math.max(0, Number.isFinite(gain) ? gain : 0);
    this.applyGain(layer);
  }

  /** Current state of a layer. */
  state(id: string): AmbienceLayerState | undefined {
    const layer = this.layers.get(id as AmbienceLayerId);
    if (!layer) return undefined;
    return { id: layer.id, active: layer.active, gain: layer.baseGain };
  }

  /** All layer states. */
  states(): AmbienceLayerState[] {
    return [...this.layers.values()].map((l) => ({
      id: l.id,
      active: l.active,
      gain: l.baseGain,
    }));
  }

  /** Stop every layer and release its nodes. */
  stopAll(): void {
    for (const layer of this.layers.values()) {
      layer.active = false;
      if (layer.fadeTimer !== null) {
        clearTimeout(layer.fadeTimer);
        layer.fadeTimer = null;
      }
      if (layer.runtime) {
        layer.runtime.stop();
        layer.runtime = null;
      }
    }
  }

  /** Stop every layer and release the mix. */
  dispose(): void {
    this.stopAll();
    try {
      this.out.disconnect();
    } catch {
      /* ignore */
    }
  }

  private applyGain(layer: LayerRecord): void {
    if (!layer.runtime) return;
    const t = this.ctx.currentTime;
    layer.runtime.gain.gain.setTargetAtTime(layer.active ? layer.baseGain : 0, t, 0.25);
  }

  private fadeOut(layer: LayerRecord): void {
    if (!layer.runtime) return;
    const runtime = layer.runtime;
    const t = this.ctx.currentTime;
    runtime.gain.gain.cancelScheduledValues(t);
    runtime.gain.gain.setTargetAtTime(0, t, 0.12);
    if (layer.fadeTimer !== null) clearTimeout(layer.fadeTimer);
    layer.fadeTimer = setTimeout(() => {
      layer.fadeTimer = null;
      if (layer.active) return; // re-activated while fading
      runtime.stop();
      if (layer.runtime === runtime) layer.runtime = null;
    }, 800);
  }
}

/* -------------------------------------------------------------------------- */
/* layer builders                                                              */
/* -------------------------------------------------------------------------- */

function buildRoomTone(ctx: AudioContext, out: GainNode): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx, 'brown', 12);
  src.loop = true;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 180;
  lp.Q.value = 0.7;

  src.connect(lp);
  lp.connect(gain);
  src.start();

  // very slow breathing of the room tone
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.04;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 60;
  lfo.connect(lfoDepth);
  lfoDepth.connect(lp.frequency);
  lfo.start();

  return {
    gain,
    stop: () => {
      try {
        src.stop();
        lfo.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
        lp.disconnect();
        lfo.disconnect();
        lfoDepth.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

function buildWind(ctx: AudioContext, out: GainNode): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx, 'pink', 12);
  src.loop = true;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 380;
  bp.Q.value = 0.55;

  const swell = ctx.createGain();
  swell.gain.value = 0.7;

  src.connect(bp);
  bp.connect(swell);
  swell.connect(gain);
  src.start();

  const sweep = ctx.createOscillator();
  sweep.frequency.value = 0.06;
  const sweepDepth = ctx.createGain();
  sweepDepth.gain.value = 190;
  sweep.connect(sweepDepth);
  sweepDepth.connect(bp.frequency);

  const gust = ctx.createOscillator();
  gust.frequency.value = 0.11;
  const gustDepth = ctx.createGain();
  gustDepth.gain.value = 0.32;
  gust.connect(gustDepth);
  gustDepth.connect(swell.gain);

  sweep.start();
  gust.start();

  return {
    gain,
    stop: () => {
      try {
        src.stop();
        sweep.stop();
        gust.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
        bp.disconnect();
        swell.disconnect();
        sweep.disconnect();
        sweepDepth.disconnect();
        gust.disconnect();
        gustDepth.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

function buildRain(ctx: AudioContext, out: GainNode): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx, 'white', 8);
  src.loop = true;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 900;
  hp.Q.value = 0.6;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 4200;
  bp.Q.value = 0.5;

  const body = ctx.createGain();
  body.gain.value = 0.8;

  src.connect(hp);
  hp.connect(bp);
  bp.connect(body);
  body.connect(gain);
  src.start();

  // fine hiss on top
  const hiss = ctx.createBufferSource();
  hiss.buffer = getNoiseBuffer(ctx, 'white', 8);
  hiss.loop = true;
  const hissHp = ctx.createBiquadFilter();
  hissHp.type = 'highpass';
  hissHp.frequency.value = 5000;
  const hissGain = ctx.createGain();
  hissGain.gain.value = 0.22;
  hiss.connect(hissHp);
  hissHp.connect(hissGain);
  hissGain.connect(gain);
  hiss.start();

  return {
    gain,
    stop: () => {
      try {
        src.stop();
        hiss.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
        hp.disconnect();
        bp.disconnect();
        body.disconnect();
        hiss.disconnect();
        hissHp.disconnect();
        hissGain.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

function buildCreaks(ctx: AudioContext, out: GainNode): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const live: ProceduralVoice[] = [];

  const schedule = (): void => {
    const delay = 7000 + Math.random() * 15000;
    const id = setTimeout(() => {
      timers.splice(timers.indexOf(id), 1);
      if (live.length === 0) {
        // distant house creak
        const voice = doorCreak(ctx, { gain: 0.16, rate: 0.85 + Math.random() * 0.25 });
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.random() * 1.6 - 0.8;
        voice.output.connect(panner);
        panner.connect(gain);
        live.push(voice);
        setTimeout(() => {
          const idx = live.indexOf(voice);
          if (idx >= 0) live.splice(idx, 1);
          try {
            panner.disconnect();
          } catch {
            /* ignore */
          }
          voice.dispose();
        }, 2200);
      } else {
        // settling thud
        const voice = doorCreak(ctx, { gain: 0.08, rate: 0.55 });
        voice.output.connect(gain);
        live.push(voice);
        setTimeout(() => {
          const idx = live.indexOf(voice);
          if (idx >= 0) live.splice(idx, 1);
          voice.dispose();
        }, 1800);
      }
      schedule();
    }, delay);
    timers.push(id);
  };
  schedule();

  return {
    gain,
    stop: () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      for (const v of live) v.dispose();
      live.length = 0;
      try {
        gain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

function buildThunder(ctx: AudioContext, out: GainNode): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx, 'brown', 10);
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 140;
  lp.Q.value = 0.6;
  const rumble = ctx.createGain();
  rumble.gain.value = 0;
  src.connect(lp);
  lp.connect(rumble);
  rumble.connect(gain);
  src.start();

  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const schedule = (): void => {
    const id = setTimeout(
      () => {
        timers.splice(timers.indexOf(id), 1);
        const at = ctx.currentTime;
        rumble.gain.cancelScheduledValues(at);
        rumble.gain.setValueAtTime(0.0001, at);
        rumble.gain.exponentialRampToValueAtTime(0.5, at + 0.8);
        rumble.gain.exponentialRampToValueAtTime(0.0001, at + 5.5);
        schedule();
      },
      45000 + Math.random() * 65000,
    );
    timers.push(id);
  };
  schedule();

  return {
    gain,
    stop: () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
        lp.disconnect();
        rumble.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}
