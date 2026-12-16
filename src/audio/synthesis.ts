/**
 * Umbra — procedural audio synthesis.
 *
 * Every signature Phasmophobia sound is generated from live Web Audio nodes
 * (oscillators, biquad filters, generated noise buffers, gain envelopes)
 * rather than a baked sample. That keeps the sounds parameterised: the EMF
 * buzz tracks the wand level, the heartbeat tracks intensity, the sanity
 * drone tracks insanity, all in real time and without looping artefacts.
 *
 * Node ownership: every generator builds its graph through a `VoiceBuilder`,
 * which records every node it creates so the voice can be stopped and fully
 * disconnected when it ends. Nothing leaks.
 *
 * This module depends on nothing but the DOM lib.
 */

/* -------------------------------------------------------------------------- */
/* types                                                                       */
/* -------------------------------------------------------------------------- */

export type NoiseKind = 'white' | 'pink' | 'brown';

/** A live procedural voice. `output` is the node the caller wires onwards. */
export interface ProceduralVoice {
  /** Final node of this voice — connect it to a bus or a spatial chain. */
  readonly output: AudioNode;
  /** Length in seconds. `Infinity` for voices that run until stopped. */
  readonly duration: number;
  /** Stop the voice (optionally at an absolute context time). */
  stop(when?: number): void;
  /** Stop and disconnect every node the voice owns. */
  dispose(): void;
  /**
   * Real-time modulation. The scale depends on the sound:
   * emfBuzz 0..5, heartbeat 0..1, breathing 0..1, sanityDrone 0..1,
   * spiritBox 0 (closed) .. 1 (open), uvHum 0..1, dotsProjector 0..1.
   */
  setLevel?(value: number): void;
}

/** Options shared by every generator. */
export interface SynthOptions {
  /** Speed multiplier — scales pitch and duration. 1 = normal. */
  rate?: number;
  /** Linear gain multiplier applied to the voice output. */
  gain?: number;
}

/** Surfaces the footstep generator understands. */
export type FootstepSurface =
  'wood' | 'carpet' | 'tile' | 'concrete' | 'gravel' | 'water' | 'metal';

/* -------------------------------------------------------------------------- */
/* small helpers                                                               */
/* -------------------------------------------------------------------------- */

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Schedule a percussive attack/decay envelope on an AudioParam. */
export function envelope(
  param: AudioParam,
  t: number,
  peak: number,
  attack: number,
  decay: number,
): void {
  const p = Math.max(0.0001, peak);
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(p, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/* -------------------------------------------------------------------------- */
/* noise buffers                                                               */
/* -------------------------------------------------------------------------- */

const noiseCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function fillNoise(out: Float32Array, kind: NoiseKind): void {
  if (kind === 'white') {
    for (let i = 0; i < out.length; i++) out[i] = Math.random() * 2 - 1;
    return;
  }
  if (kind === 'pink') {
    // Paul Kellet's economy pink-noise filter.
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < out.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return;
  }
  // brown: leaky integrator
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    out[i] = last * 3.5;
  }
}

/**
 * Build a noise buffer whose loop point is seamless.
 *
 * The raw noise is generated with `fade` extra samples; the head of the
 * buffer is cross-faded against that tail, so when the source loops the
 * wrap-around is continuous instead of clicking.
 */
function createSeamlessNoise(
  ctx: BaseAudioContext,
  kind: NoiseKind,
  seconds: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.max(1, Math.floor(seconds * sr));
  const fade = Math.max(1, Math.min(Math.floor(sr * 0.75), Math.floor(n / 4)));
  const raw = new Float32Array(n + fade);
  fillNoise(raw, kind);

  const out = new Float32Array(n);
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    out[i] = raw[i] * w + raw[n + i] * (1 - w);
  }
  out.set(raw.subarray(fade, n), fade);

  const buffer = ctx.createBuffer(1, n, sr);
  buffer.copyToChannel(out, 0);
  return buffer;
}

/** Cached, seamless noise buffer for a context / kind / length triple. */
export function getNoiseBuffer(
  ctx: BaseAudioContext,
  kind: NoiseKind,
  seconds: number,
): AudioBuffer {
  let map = noiseCache.get(ctx);
  if (!map) {
    map = new Map();
    noiseCache.set(ctx, map);
  }
  const key = kind + ':' + seconds.toFixed(2);
  const cached = map.get(key);
  if (cached) return cached;
  const buffer = createSeamlessNoise(ctx, kind, seconds);
  map.set(key, buffer);
  return buffer;
}

/* -------------------------------------------------------------------------- */
/* voice builder — owns every node so nothing leaks                            */
/* -------------------------------------------------------------------------- */

export class VoiceBuilder {
  readonly ctx: AudioContext;
  readonly output: GainNode;
  /** Length in seconds; 0 means "runs until stopped". */
  duration = 0;

  private readonly nodes = new Set<AudioNode>();
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly started = new Set<AudioScheduledSourceNode>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 1;
    this.nodes.add(this.output);
  }

  gain(value = 1): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    this.nodes.add(g);
    return g;
  }

  osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.nodes.add(o);
    this.sources.add(o);
    return o;
  }

  filter(type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.nodes.add(f);
    return f;
  }

  pan(value = 0): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = value;
    this.nodes.add(p);
    return p;
  }

  /** Looping noise source. */
  noise(kind: NoiseKind, seconds: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = getNoiseBuffer(this.ctx, kind, seconds);
    s.loop = true;
    this.nodes.add(s);
    this.sources.add(s);
    return s;
  }

  /** Soft-clip waveshaper — gives the EMF buzz its bite. */
  shaper(amount: number): WaveShaperNode {
    const ws = this.ctx.createWaveShaper();
    const n = 1024;
    const curve = new Float32Array(n);
    const k = Math.max(0.001, amount * 40);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    ws.curve = curve;
    ws.oversample = '4x';
    this.nodes.add(ws);
    return ws;
  }

  connect(a: AudioNode, b: AudioNode): void {
    a.connect(b);
  }

  /** Modulate an AudioParam (e.g. a filter frequency or a gain). */
  connectParam(a: AudioNode, p: AudioParam): void {
    a.connect(p);
  }

  start(node: AudioScheduledSourceNode, when = 0): void {
    node.start(when);
    this.started.add(node);
  }

  /** Start a buffer source at a random offset so repeats never phase-match. */
  startNoise(node: AudioBufferSourceNode, when = 0, offset = 0): void {
    node.start(when, offset);
    this.started.add(node);
  }

  setTimer(fn: () => void, ms: number): void {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  stopAll(when?: number): void {
    const t = when ?? this.ctx.currentTime;
    for (const s of this.sources) {
      if (!this.started.has(s)) continue;
      try {
        s.stop(t);
      } catch {
        /* already stopped — ignore */
      }
    }
  }

  dispose(): void {
    this.clearTimers();
    this.stopAll();
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.nodes.clear();
    this.sources.clear();
    this.started.clear();
  }
}

/** Wrap a voice so its output is routed through an extra node (e.g. a panner). */
export function retargetVoice(
  voice: ProceduralVoice,
  output: AudioNode,
): ProceduralVoice {
  return {
    output,
    duration: voice.duration,
    stop: (when?: number) => voice.stop(when),
    dispose: () => {
      voice.dispose();
      try {
        output.disconnect();
      } catch {
        /* ignore */
      }
    },
    setLevel: voice.setLevel ? (v: number) => voice.setLevel?.(v) : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/* 1. EMF buzz — rising harmonic buzz that tracks EMF level 0..5               */
/* -------------------------------------------------------------------------- */

export function emfBuzz(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const rate = opts.rate ?? 1;
  const b = new VoiceBuilder(ctx);

  const mix = b.gain(0);
  const drive = b.shaper(0.35);
  const lp = b.filter('lowpass', 320, 1.1);

  const oscA = b.osc('sawtooth', 44 * rate);
  const gA = b.gain(0.55);
  const oscB = b.osc('square', 88 * rate);
  const gB = b.gain(0.22);
  const oscC = b.osc('sine', 132 * rate);
  const gC = b.gain(0.3);

  b.connect(oscA, gA);
  b.connect(gA, mix);
  b.connect(oscB, gB);
  b.connect(gB, mix);
  b.connect(oscC, gC);
  b.connect(gC, mix);
  b.connect(mix, drive);
  b.connect(drive, lp);

  // amplitude tremolo — the rapid pulsing that reads as "EMF"
  const trem = b.gain(0.62);
  const lfo = b.osc('sine', 12);
  const lfoDepth = b.gain(0.34);
  b.connect(lfo, lfoDepth);
  b.connectParam(lfoDepth, trem.gain);
  b.connect(lp, trem);
  b.connect(trem, b.output);

  b.start(oscA);
  b.start(oscB);
  b.start(oscC);
  b.start(lfo);

  let level = -1;
  const apply = (lvl: number): void => {
    const next = clamp(lvl, 0, 5);
    if (next === level) return;
    level = next;
    const t = ctx.currentTime;
    const f0 = (44 + level * 26) * rate;
    oscA.frequency.setTargetAtTime(f0, t, 0.05);
    oscB.frequency.setTargetAtTime(f0 * 2, t, 0.05);
    oscC.frequency.setTargetAtTime(f0 * 3, t, 0.05);
    lfo.frequency.setTargetAtTime(7 + level * 9, t, 0.05);
    lp.frequency.setTargetAtTime(300 + level * 1250, t, 0.05);
    const amp = level <= 0 ? 0 : (0.035 + level * 0.07) * (opts.gain ?? 1);
    mix.gain.setTargetAtTime(amp, t, 0.05);
  };
  apply(0);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => apply(v),
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Spirit box — noise carrier + band-passed whisper fragments               */
/* -------------------------------------------------------------------------- */

/** A single whispered syllable: filtered noise burst with a soft envelope. */
function whisperBurst(b: VoiceBuilder, at: number, peak: number, freq: number): void {
  const src = b.noise('white', 1.5);
  const bp = b.filter('bandpass', freq, 3.2);
  const hp = b.filter('highpass', 420, 0.7);
  const env = b.gain(0.0001);
  b.connect(src, bp);
  b.connect(bp, hp);
  b.connect(hp, env);
  b.connect(env, b.output);
  envelope(env.gain, at, peak, 0.05, 0.3);
  b.startNoise(src, at, Math.random() * 1.2);
  b.setTimer(
    () => {
      try {
        src.stop();
      } catch {
        /* ignore */
      }
    },
    Math.max(0, (at + 0.45 - b.ctx.currentTime) * 1000),
  );
}

export function spiritBox(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const rate = opts.rate ?? 1;
  const b = new VoiceBuilder(ctx);

  const carrier = b.gain(0);
  const bp = b.filter('bandpass', 1200, 0.9);
  const src = b.noise('white', 4);
  b.connect(src, bp);
  b.connect(bp, carrier);
  b.connect(carrier, b.output);

  // slow sweep of the carrier band
  const lfo = b.osc('sine', 0.55 * rate);
  const lfoDepth = b.gain(500);
  b.connect(lfo, lfoDepth);
  b.connectParam(lfoDepth, bp.frequency);

  // slow swell of the carrier level
  const lfo2 = b.osc('sine', 0.13);
  const lfo2Depth = b.gain(0.03);
  b.connect(lfo2, lfo2Depth);
  b.connectParam(lfo2Depth, carrier.gain);

  b.start(src);
  b.start(lfo);
  b.start(lfo2);

  let open = false;
  const setOpen = (value: boolean): void => {
    open = value;
    const t = ctx.currentTime;
    carrier.gain.setTargetAtTime(open ? 0.09 * (opts.gain ?? 1) : 0, t, 0.08);
  };

  // whisper scheduler — answers on an irregular rhythm
  const tick = (): void => {
    if (open) {
      const at = ctx.currentTime + 0.05;
      const syllables = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < syllables; i++) {
        const t = at + i * (0.11 + Math.random() * 0.12);
        whisperBurst(b, t, 0.16 + Math.random() * 0.1, 700 + Math.random() * 1500);
      }
    }
    b.setTimer(tick, 1100 + Math.random() * 1500);
  };
  b.setTimer(tick, 900);

  setOpen(false);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => setOpen(v > 0.01),
  };
}

/** One discrete "yes" whisper burst. */
export function spiritBoxResponse(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const gain = b.gain(opts.gain ?? 1);
  b.connect(gain, b.output);

  const at = ctx.currentTime + 0.01;
  whisperBurst(b, at, 0.22, 900);
  whisperBurst(b, at + 0.13, 0.2, 1500);
  whisperBurst(b, at + 0.26, 0.16, 1150);

  b.duration = 0.75;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Heartbeat — two thumps, low sine with a fast pitch drop                  */
/* -------------------------------------------------------------------------- */

export function heartbeat(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const bus = b.gain(1);
  b.connect(bus, b.output);

  let intensity = 0;
  let bpm = 52;
  let nextBeat = ctx.currentTime + 0.2;

  const thump = (at: number, amp: number): void => {
    const osc = b.osc('sine', 92);
    const env = b.gain(0.0001);
    const lp = b.filter('lowpass', 170, 0.8);
    b.connect(osc, env);
    b.connect(env, lp);
    b.connect(lp, bus);
    osc.frequency.setValueAtTime(96, at);
    osc.frequency.exponentialRampToValueAtTime(38 - intensity * 8, at + 0.11);
    // Intensity drives both the weight and the urgency of the thump.
    envelope(
      env.gain,
      at,
      amp * (0.45 + 0.55 * intensity),
      0.008,
      0.2 - intensity * 0.05,
    );
    b.start(osc, at);
    b.setTimer(
      () => {
        try {
          osc.stop();
        } catch {
          /* ignore */
        }
      },
      Math.max(0, (at + 0.3 - ctx.currentTime) * 1000),
    );
  };

  const schedule = (): void => {
    const look = ctx.currentTime + 0.35;
    while (nextBeat < look) {
      const period = 60 / bpm;
      thump(nextBeat, 0.9 * (opts.gain ?? 1));
      thump(nextBeat + period * 0.33, 0.55 * (opts.gain ?? 1));
      nextBeat += period;
    }
  };

  const pump = (): void => {
    schedule();
    b.setTimer(pump, 120);
  };
  b.setTimer(pump, 60);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => {
      intensity = clamp(v, 0, 1);
      bpm = 52 + intensity * 76;
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Breathing — filtered noise with an in/out envelope                        */
/* -------------------------------------------------------------------------- */

export function breathing(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const rate = opts.rate ?? 1;

  const src = b.noise('white', 6);
  const bp = b.filter('bandpass', 480, 0.7);
  const lp = b.filter('lowpass', 2400, 0.6);
  const breath = b.gain(0.0001);
  b.connect(src, bp);
  b.connect(bp, lp);
  b.connect(lp, breath);
  b.connect(breath, b.output);
  b.start(src);

  let intensity = 0;
  let depth = 0.6;
  let nextCycle = ctx.currentTime + 0.1;

  const scheduleCycle = (at: number): void => {
    const inhale = (1.5 - 0.4 * intensity) / rate;
    const exhale = (2.0 - 0.7 * intensity) / rate;
    const pause = (0.4 - 0.2 * intensity) / rate;
    const g = breath.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(0.02, at);
    g.linearRampToValueAtTime(depth, at + inhale);
    g.linearRampToValueAtTime(depth * 0.75, at + inhale + 0.12);
    g.linearRampToValueAtTime(0.02, at + inhale + 0.12 + exhale);
    nextCycle = at + inhale + 0.12 + exhale + pause;
  };

  const pump = (): void => {
    const look = ctx.currentTime + 1.5;
    if (nextCycle < ctx.currentTime) nextCycle = ctx.currentTime + 0.05;
    while (nextCycle < look) scheduleCycle(nextCycle);
    b.setTimer(pump, 250);
  };
  b.setTimer(pump, 120);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => {
      intensity = clamp(v, 0, 1);
      depth = 0.25 + intensity * 0.75;
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Sanity drone — two detuned saws through a lowpass                        */
/* -------------------------------------------------------------------------- */

export function sanityDrone(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const rate = opts.rate ?? 1;
  const b = new VoiceBuilder(ctx);

  const mix = b.gain(1);
  const lp = b.filter('lowpass', 220, 3);

  const oscA = b.osc('sawtooth', 48 * rate);
  const oscB = b.osc('sawtooth', 48.3 * rate);
  const sub = b.osc('sine', 24 * rate);
  const subGain = b.gain(0.5);
  const mixGain = b.gain(0.5);

  b.connect(oscA, mixGain);
  b.connect(oscB, mixGain);
  b.connect(mixGain, mix);
  b.connect(sub, subGain);
  b.connect(subGain, mix);
  b.connect(mix, lp);

  const out = b.gain(0);
  b.connect(lp, out);
  b.connect(out, b.output);

  const lfo = b.osc('sine', 0.08);
  const lfoDepth = b.gain(120);
  b.connect(lfo, lfoDepth);
  b.connectParam(lfoDepth, lp.frequency);

  b.start(oscA);
  b.start(oscB);
  b.start(sub);
  b.start(lfo);

  let level = -1;
  const apply = (v: number): void => {
    const next = clamp(v, 0, 1);
    if (next === level) return;
    level = next;
    const t = ctx.currentTime;
    const f = (46 + level * 16) * rate;
    oscA.frequency.setTargetAtTime(f, t, 0.12);
    oscB.frequency.setTargetAtTime(f * 1.006, t, 0.12);
    sub.frequency.setTargetAtTime(f * 0.5, t, 0.12);
    lp.frequency.setTargetAtTime(220 + level * 900, t, 0.12);
    out.gain.setTargetAtTime(level * 0.35 * (opts.gain ?? 1), t, 0.12);
  };
  apply(0);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => apply(v),
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Static burst — short broadband noise                                     */
/* -------------------------------------------------------------------------- */

export function staticBurst(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const src = b.noise('white', 1.2);
  const hp = b.filter('highpass', 1500, 0.7);
  const env = b.gain(0.0001);
  const body = b.gain(0.0001);
  const lp = b.filter('lowpass', 900, 0.7);
  const bodySrc = b.noise('white', 1.2);

  b.connect(src, hp);
  b.connect(hp, env);
  b.connect(env, b.output);
  b.connect(bodySrc, lp);
  b.connect(lp, body);
  b.connect(body, b.output);

  const at = ctx.currentTime + 0.005;
  envelope(env.gain, at, 0.7 * (opts.gain ?? 1), 0.004, 0.2);
  envelope(body.gain, at, 0.15 * (opts.gain ?? 1), 0.004, 0.12);

  b.startNoise(src, at, Math.random());
  b.startNoise(bodySrc, at, Math.random());
  b.duration = 0.35;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 7. Camera shutter — two clicks + a tiny noise transient                      */
/* -------------------------------------------------------------------------- */

export function cameraShutter(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const click = (
    at: number,
    freq: number,
    q: number,
    peak: number,
    len: number,
  ): void => {
    const src = b.noise('white', 0.6);
    const bp = b.filter('bandpass', freq, q);
    const env = b.gain(0.0001);
    b.connect(src, bp);
    b.connect(bp, env);
    b.connect(env, b.output);
    envelope(env.gain, at, peak * g, 0.002, len);
    b.startNoise(src, at, Math.random() * 0.4);
  };

  const at = ctx.currentTime + 0.005;
  click(at, 3000, 5, 0.6, 0.03);
  click(at + 0.075, 3800, 6, 0.5, 0.035);

  // mirror body thunk
  const osc = b.osc('sine', 260);
  const env = b.gain(0.0001);
  b.connect(osc, env);
  b.connect(env, b.output);
  osc.frequency.setValueAtTime(260, at);
  osc.frequency.exponentialRampToValueAtTime(140, at + 0.06);
  envelope(env.gain, at, 0.2 * g, 0.002, 0.06);
  b.start(osc, at);

  b.duration = 0.3;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 8. UV hum — faint 120 Hz + harmonic hum                                      */
/* -------------------------------------------------------------------------- */

export function uvHum(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const rate = opts.rate ?? 1;

  const hum = b.gain(0);
  const lp = b.filter('lowpass', 900, 0.8);

  const h1 = b.osc('sine', 120 * rate);
  const h2 = b.osc('sine', 240 * rate);
  const h3 = b.osc('sine', 360 * rate);
  const g2 = b.gain(0.4);
  const g3 = b.gain(0.15);

  b.connect(h1, hum);
  b.connect(h2, g2);
  b.connect(g2, hum);
  b.connect(h3, g3);
  b.connect(g3, hum);
  b.connect(hum, lp);
  b.connect(lp, b.output);

  const lfo = b.osc('sine', 0.6);
  const lfoDepth = b.gain(0.012);
  b.connect(lfo, lfoDepth);
  b.connectParam(lfoDepth, hum.gain);

  b.start(h1);
  b.start(h2);
  b.start(h3);
  b.start(lfo);

  let level = -1;
  const apply = (v: number): void => {
    const next = clamp(v, 0, 1);
    if (next === level) return;
    level = next;
    hum.gain.setTargetAtTime(level * 0.12 * (opts.gain ?? 1), ctx.currentTime, 0.08);
  };
  apply(0);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => apply(v),
  };
}

/* -------------------------------------------------------------------------- */
/* 9. DOTS projector — filtered noise shimmer with a slow tremolo               */
/* -------------------------------------------------------------------------- */

export function dotsProjector(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const rate = opts.rate ?? 1;

  const src = b.noise('white', 6);
  const bp = b.filter('bandpass', 3000, 6);
  const shimmer = b.gain(0.3);
  const out = b.gain(0);

  b.connect(src, bp);
  b.connect(bp, shimmer);
  b.connect(shimmer, out);
  b.connect(out, b.output);

  const lfo = b.osc('sine', 0.7 * rate);
  const lfoDepth = b.gain(0.22);
  b.connect(lfo, lfoDepth);
  b.connectParam(lfoDepth, shimmer.gain);

  const ping = b.osc('sine', 3300 * rate);
  const pingGain = b.gain(0.02);
  const pingLfo = b.osc('sine', 0.23);
  const pingDepth = b.gain(0.018);
  b.connect(ping, pingGain);
  b.connect(pingGain, out);
  b.connect(pingLfo, pingDepth);
  b.connectParam(pingDepth, pingGain.gain);

  b.start(src);
  b.start(lfo);
  b.start(ping);
  b.start(pingLfo);

  let level = -1;
  const apply = (v: number): void => {
    const next = clamp(v, 0, 1);
    if (next === level) return;
    level = next;
    out.gain.setTargetAtTime(next * (opts.gain ?? 1), ctx.currentTime, 0.1);
  };
  apply(0);

  return {
    output: b.output,
    duration: Infinity,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
    setLevel: (v: number) => apply(v),
  };
}

/* -------------------------------------------------------------------------- */
/* 10. Crucifix burn — filtered noise hiss with a downward sweep                */
/* -------------------------------------------------------------------------- */

export function crucifixBurn(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const src = b.noise('white', 3);
  const bp = b.filter('bandpass', 4200, 1.2);
  const env = b.gain(0.0001);

  b.connect(src, bp);
  b.connect(bp, env);
  b.connect(env, b.output);

  const sizzle = b.noise('white', 3);
  const hp = b.filter('highpass', 5000, 0.7);
  const sizzleGain = b.gain(0.12 * g);
  b.connect(sizzle, hp);
  b.connect(hp, sizzleGain);
  b.connect(sizzleGain, b.output);

  const rumble = b.noise('brown', 3);
  const lp = b.filter('lowpass', 200, 0.7);
  const rumbleGain = b.gain(0.1 * g);
  b.connect(rumble, lp);
  b.connect(lp, rumbleGain);
  b.connect(rumbleGain, b.output);

  const at = ctx.currentTime + 0.01;
  bp.frequency.setValueAtTime(4200, at);
  bp.frequency.exponentialRampToValueAtTime(600, at + 1.5);

  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.5 * g, at + 0.35);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);

  b.startNoise(src, at, Math.random());
  b.startNoise(sizzle, at, Math.random());
  b.startNoise(rumble, at, Math.random());

  b.duration = 2.0;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 11. Door creak — resonant filtered saw with a pitch glide                     */
/* -------------------------------------------------------------------------- */

export function doorCreak(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const rate = opts.rate ?? 1;
  const g = opts.gain ?? 1;

  const saw = b.osc('sawtooth', 280 * rate);
  const saw2 = b.osc('sawtooth', 289 * rate);
  const mix = b.gain(0.5);
  const bp = b.filter('bandpass', 1100, 14);
  const env = b.gain(0.0001);

  b.connect(saw, mix);
  b.connect(saw2, mix);
  b.connect(mix, bp);
  b.connect(bp, env);
  b.connect(env, b.output);

  // stick-slip grit
  const grit = b.noise('white', 1.5);
  const gritBp = b.filter('bandpass', 1900, 9);
  const gritGain = b.gain(0.05 * g);
  b.connect(grit, gritBp);
  b.connect(gritBp, gritGain);
  b.connect(gritGain, b.output);

  const at = ctx.currentTime + 0.01;
  saw.frequency.setValueAtTime(280 * rate, at);
  saw.frequency.exponentialRampToValueAtTime(130 * rate, at + 1.0);
  saw2.frequency.setValueAtTime(289 * rate, at);
  saw2.frequency.exponentialRampToValueAtTime(137 * rate, at + 1.0);

  // wobble gives the creak its organic pitch movement
  const wobble = b.osc('sine', 6);
  const wobbleDepth = b.gain(10);
  b.connect(wobble, wobbleDepth);
  b.connectParam(wobbleDepth, saw.frequency);

  bp.frequency.setValueAtTime(1100, at);
  bp.frequency.exponentialRampToValueAtTime(500, at + 1.0);

  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.55 * g, at + 0.2);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 1.15);

  b.start(saw, at);
  b.start(saw2, at);
  b.start(wobble, at);
  b.startNoise(grit, at, Math.random());

  b.duration = 1.25;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 12. A human cry — two formants, a breaking pitch and the breath in it      */
/* -------------------------------------------------------------------------- */

export function humanScream(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  // The voice: two saws a little apart, so it beats the way a voice does.
  const voice = b.osc('sawtooth', 300);
  const voice2 = b.osc('sawtooth', 308);
  const mix = b.gain(0.5);
  // The mouth: two formants, so it reads as a throat and not as a synth.
  const f1 = b.filter('bandpass', 700, 6);
  const f2 = b.filter('bandpass', 1900, 8);
  const env = b.gain(0.0001);

  b.connect(voice, mix);
  b.connect(voice2, mix);
  b.connect(mix, f1);
  b.connect(mix, f2);
  b.connect(f1, env);
  b.connect(f2, env);
  b.connect(env, b.output);

  // The breath in it.
  const breath = b.noise('white', 1.5);
  const breathBp = b.filter('bandpass', 2400, 1.2);
  const breathGain = b.gain(0.1 * g);
  b.connect(breath, breathBp);
  b.connect(breathBp, breathGain);
  b.connect(breathGain, b.output);

  const at = ctx.currentTime + 0.01;
  // The cry climbs, breaks, and falls away.
  voice.frequency.setValueAtTime(300, at);
  voice.frequency.exponentialRampToValueAtTime(520, at + 0.22);
  voice.frequency.exponentialRampToValueAtTime(430, at + 0.55);
  voice.frequency.exponentialRampToValueAtTime(180, at + 1.2);
  voice2.frequency.setValueAtTime(308, at);
  voice2.frequency.exponentialRampToValueAtTime(528, at + 0.22);
  voice2.frequency.exponentialRampToValueAtTime(438, at + 0.55);
  voice2.frequency.exponentialRampToValueAtTime(188, at + 1.2);

  // The tremor of a voice under strain.
  const tremor = b.osc('sine', 6.5);
  const tremorDepth = b.gain(22);
  b.connect(tremor, tremorDepth);
  b.connectParam(tremorDepth, voice.frequency);

  f1.frequency.setValueAtTime(700, at);
  f1.frequency.linearRampToValueAtTime(980, at + 0.3);
  f2.frequency.setValueAtTime(1900, at);
  f2.frequency.linearRampToValueAtTime(2400, at + 0.3);

  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.5 * g, at + 0.06);
  env.gain.exponentialRampToValueAtTime(0.22 * g, at + 0.5);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 1.35);

  b.start(voice, at);
  b.start(voice2, at);
  b.start(tremor, at);
  b.startNoise(breath, at, Math.random());

  b.duration = 1.5;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 13. The noises the recorded assets never arrived with                        */
/* -------------------------------------------------------------------------- */

/**
 * Glass: a bright crack and the pieces on the floor.
 *
 * The recorded break was never published, so the glass the ghost threw
 * shattered in silence.
 */
export function glassBreak(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const crack = b.noise('white', 0.5);
  const crackBp = b.filter('bandpass', 4200, 1.2);
  const crackGain = b.gain(0.0001);
  b.connect(crack, crackBp);
  b.connect(crackBp, crackGain);
  b.connect(crackGain, b.output);

  // The pieces settling on the floor.
  const tinkle = b.osc('triangle', 3200);
  const tinkleEnv = b.gain(0.0001);
  b.connect(tinkle, tinkleEnv);
  b.connect(tinkleEnv, b.output);

  const at = ctx.currentTime + 0.01;
  crackGain.gain.setValueAtTime(0.55 * g, at);
  crackGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
  tinkle.frequency.setValueAtTime(3200, at);
  tinkleEnv.gain.setValueAtTime(0.0001, at);
  tinkleEnv.gain.exponentialRampToValueAtTime(0.15 * g, at + 0.04);
  tinkleEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);

  b.startNoise(crack, at, Math.random());
  b.start(tinkle, at);

  b.duration = 0.6;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/**
 * A ghost's cry.
 *
 * The human cry dragged down and detuned, with more breath in it. The game
 * asked for a recorded monster scream that the asset pipeline never
 * published, so the loudest thing in the night — the ghost announcing that it
 * has come for somebody — was silent. This carries it.
 */
export function ghostCry(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const voice = b.osc('sawtooth', 165);
  const voice2 = b.osc('sawtooth', 171);
  const mix = b.gain(0.5);
  // Lower and wider than a human throat: a formant that is not a throat.
  const f1 = b.filter('bandpass', 430, 5);
  const f2 = b.filter('bandpass', 1180, 7);
  const env = b.gain(0.0001);

  b.connect(voice, mix);
  b.connect(voice2, mix);
  b.connect(mix, f1);
  b.connect(mix, f2);
  b.connect(f1, env);
  b.connect(f2, env);
  b.connect(env, b.output);

  // The breath is most of it.
  const breath = b.noise('white', 2);
  const breathBp = b.filter('bandpass', 1500, 1.1);
  const breathGain = b.gain(0.2 * g);
  b.connect(breath, breathBp);
  b.connect(breathBp, breathGain);
  b.connect(breathGain, b.output);

  const at = ctx.currentTime + 0.01;
  voice.frequency.setValueAtTime(165, at);
  voice.frequency.exponentialRampToValueAtTime(230, at + 0.18);
  voice.frequency.exponentialRampToValueAtTime(140, at + 0.7);
  voice.frequency.exponentialRampToValueAtTime(62, at + 1.8);
  voice2.frequency.setValueAtTime(171, at);
  voice2.frequency.exponentialRampToValueAtTime(236, at + 0.18);
  voice2.frequency.exponentialRampToValueAtTime(146, at + 0.7);
  voice2.frequency.exponentialRampToValueAtTime(68, at + 1.8);

  // The growl under it.
  const growl = b.osc('sine', 5);
  const growlDepth = b.gain(26);
  b.connect(growl, growlDepth);
  b.connectParam(growlDepth, voice.frequency);

  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.45 * g, at + 0.05);
  env.gain.exponentialRampToValueAtTime(0.3 * g, at + 0.6);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 2.1);

  b.start(voice, at);
  b.start(voice2, at);
  b.start(growl, at);
  b.startNoise(breath, at, Math.random());

  b.duration = 2.4;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/**
 * A heavy step on boards.
 *
 * The ghost's footfall is the warning the player gets before it is seen, so
 * it is a thump with a scuff in it rather than a tap.
 */
export function ghostStep(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;
  const rate = opts.rate ?? 1;

  const thump = b.osc('sine', 78 * rate);
  const env = b.gain(0.0001);
  b.connect(thump, env);
  b.connect(env, b.output);

  const scuff = b.noise('white', 0.4);
  const scuffLp = b.filter('lowpass', 900, 0.9);
  const scuffGain = b.gain(0.22 * g);
  b.connect(scuff, scuffLp);
  b.connect(scuffLp, scuffGain);
  b.connect(scuffGain, b.output);

  const at = ctx.currentTime + 0.005;
  thump.frequency.setValueAtTime(96 * rate, at);
  thump.frequency.exponentialRampToValueAtTime(52 * rate, at + 0.16);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.5 * g, at + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);

  b.start(thump, at);
  b.startNoise(scuff, at, Math.random());
  b.duration = 0.45;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/** A hollow knock: a toy dropped on the floor. */
export function toyDrop(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const knock = b.osc('triangle', 240);
  const env = b.gain(0.0001);
  b.connect(knock, env);
  b.connect(env, b.output);

  const click = b.noise('white', 0.12);
  const clickBp = b.filter('bandpass', 1400, 3);
  const clickGain = b.gain(0.25 * g);
  b.connect(click, clickBp);
  b.connect(clickBp, clickGain);
  b.connect(clickGain, b.output);

  const at = ctx.currentTime + 0.005;
  knock.frequency.setValueAtTime(240, at);
  knock.frequency.exponentialRampToValueAtTime(150, at + 0.1);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.45 * g, at + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 0.26);

  b.start(knock, at);
  b.startNoise(click, at, Math.random());
  b.duration = 0.35;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/** A switch: a click and a ping. */
export function switchClick(
  ctx: AudioContext,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const tick = b.noise('white', 0.05);
  const tickHp = b.filter('highpass', 2200, 0.8);
  const tickGain = b.gain(0.5 * g);
  b.connect(tick, tickHp);
  b.connect(tickHp, tickGain);
  b.connect(tickGain, b.output);

  const ping = b.osc('square', 1700);
  const pingEnv = b.gain(0.0001);
  b.connect(ping, pingEnv);
  b.connect(pingEnv, b.output);

  const at = ctx.currentTime + 0.003;
  pingEnv.gain.setValueAtTime(0.0001, at);
  pingEnv.gain.exponentialRampToValueAtTime(0.12 * g, at + 0.004);
  pingEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);

  b.start(ping, at);
  b.startNoise(tick, at, Math.random());
  b.duration = 0.12;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/** A door pushed shut: the low boom and the wood of it. */
export function doorSlam(ctx: AudioContext, opts: SynthOptions = {}): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const g = opts.gain ?? 1;

  const boom = b.osc('sine', 92);
  const boomEnv = b.gain(0.0001);
  b.connect(boom, boomEnv);
  b.connect(boomEnv, b.output);

  const wood = b.noise('white', 0.3);
  const woodBp = b.filter('bandpass', 430, 2.2);
  const woodGain = b.gain(0.35 * g);
  b.connect(wood, woodBp);
  b.connect(woodBp, woodGain);
  b.connect(woodGain, b.output);

  const at = ctx.currentTime + 0.005;
  boom.frequency.setValueAtTime(110, at);
  boom.frequency.exponentialRampToValueAtTime(48, at + 0.2);
  boomEnv.gain.setValueAtTime(0.0001, at);
  boomEnv.gain.exponentialRampToValueAtTime(0.5 * g, at + 0.01);
  boomEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);

  b.start(boom, at);
  b.startNoise(wood, at, Math.random());
  b.duration = 0.6;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* 13. Footsteps — surface aware filtered noise transients                      */
/* -------------------------------------------------------------------------- */

interface SurfaceSpec {
  /** Band-pass centre for the noise body. */
  band: number;
  /** Band-pass Q. */
  q: number;
  /** Envelope length in seconds. */
  dur: number;
  /** Body oscillator pitch (0 = no body thump). */
  thump: number;
  /** Body oscillator gain. */
  thumpGain: number;
  /** Noise gain. */
  noiseGain: number;
  /** Optional high-pass before the band-pass. */
  hp?: number;
  /** Optional low-pass after the band-pass. */
  lp?: number;
  /** Fast frequency jitter gives gravel/water their crunch. */
  jitter?: number;
  /** Rising band-pass sweep (water splash). */
  sweep?: number;
  /** Ringing partials (metal). */
  ring?: number[];
}

export const FOOTSTEP_SURFACE_SPEC: Record<FootstepSurface, SurfaceSpec> = {
  wood: {
    band: 320,
    q: 3,
    dur: 0.16,
    thump: 92,
    thumpGain: 0.55,
    noiseGain: 0.5,
    lp: 2600,
  },
  carpet: {
    band: 240,
    q: 0.9,
    dur: 0.13,
    thump: 70,
    thumpGain: 0.28,
    noiseGain: 0.35,
    lp: 900,
  },
  tile: {
    band: 4200,
    q: 6,
    dur: 0.08,
    thump: 0,
    thumpGain: 0,
    noiseGain: 0.7,
    hp: 1800,
    lp: 9000,
  },
  concrete: {
    band: 1100,
    q: 1.4,
    dur: 0.12,
    thump: 84,
    thumpGain: 0.4,
    noiseGain: 0.55,
    lp: 5200,
  },
  gravel: {
    band: 3200,
    q: 0.8,
    dur: 0.22,
    thump: 0,
    thumpGain: 0,
    noiseGain: 0.85,
    hp: 1400,
    lp: 11000,
    jitter: 900,
  },
  water: {
    band: 1200,
    q: 0.7,
    dur: 0.3,
    thump: 60,
    thumpGain: 0.3,
    noiseGain: 0.7,
    lp: 6000,
    sweep: 900,
  },
  metal: {
    band: 2600,
    q: 5,
    dur: 0.12,
    thump: 0,
    thumpGain: 0,
    noiseGain: 0.5,
    hp: 900,
    lp: 12000,
    ring: [620, 930, 1450],
  },
};

export function footstep(
  ctx: AudioContext,
  surface: FootstepSurface,
  intensity = 1,
  opts: SynthOptions = {},
): ProceduralVoice {
  const b = new VoiceBuilder(ctx);
  const spec = FOOTSTEP_SURFACE_SPEC[surface] ?? FOOTSTEP_SURFACE_SPEC.wood;
  const rate = opts.rate ?? 1;
  const g = (opts.gain ?? 1) * clamp(intensity, 0.1, 2);

  const src = b.noise('white', 1.5);
  const hp = b.filter('highpass', spec.hp ?? 40, 0.7);
  const bp = b.filter('bandpass', spec.band * rate, spec.q);
  const lp = b.filter('lowpass', spec.lp ?? 20000, 0.7);
  const env = b.gain(0.0001);

  b.connect(src, hp);
  b.connect(hp, bp);
  b.connect(bp, lp);
  b.connect(lp, env);
  b.connect(env, b.output);

  if (spec.jitter) {
    const jit = b.osc('sine', 25);
    const jitDepth = b.gain(spec.jitter);
    b.connect(jit, jitDepth);
    b.connectParam(jitDepth, bp.frequency);
    b.start(jit);
  }

  const at = ctx.currentTime + 0.005;
  if (spec.sweep) {
    bp.frequency.setValueAtTime(spec.band * rate, at);
    bp.frequency.exponentialRampToValueAtTime(
      (spec.band + spec.sweep) * rate,
      at + spec.dur * 0.35,
    );
    bp.frequency.exponentialRampToValueAtTime(spec.band * rate, at + spec.dur);
  }
  envelope(env.gain, at, spec.noiseGain * g, 0.003, spec.dur);
  b.startNoise(src, at, Math.random() * 1.2);

  if (spec.thump > 0) {
    const osc = b.osc('sine', spec.thump * rate);
    const tEnv = b.gain(0.0001);
    b.connect(osc, tEnv);
    b.connect(tEnv, b.output);
    osc.frequency.setValueAtTime(spec.thump * rate, at);
    osc.frequency.exponentialRampToValueAtTime(spec.thump * 0.55 * rate, at + 0.07);
    envelope(tEnv.gain, at, spec.thumpGain * g, 0.004, 0.11);
    b.start(osc, at);
  }

  if (spec.ring) {
    for (const f of spec.ring) {
      const osc = b.osc('sine', f * rate);
      const rEnv = b.gain(0.0001);
      b.connect(osc, rEnv);
      b.connect(rEnv, b.output);
      envelope(rEnv.gain, at, 0.06 * g, 0.002, 0.55);
      b.start(osc, at);
    }
  }

  b.duration = spec.dur + 0.6;
  return {
    output: b.output,
    duration: b.duration,
    stop: (when?: number) => b.stopAll(when),
    dispose: () => b.dispose(),
  };
}

/* -------------------------------------------------------------------------- */
/* registry                                                                    */
/* -------------------------------------------------------------------------- */

export type VoiceKind = 'oneshot' | 'continuous';

export interface GeneratorEntry {
  kind: VoiceKind;
  /** Default length used when the voice is triggered as a plain one-shot. */
  duration: number;
  create(ctx: AudioContext, opts: SynthOptions): ProceduralVoice;
}

const registry: Record<string, GeneratorEntry> = {
  emfbuzz: { kind: 'continuous', duration: 4, create: (c, o) => emfBuzz(c, o) },
  emf: { kind: 'continuous', duration: 4, create: (c, o) => emfBuzz(c, o) },
  spiritbox: { kind: 'continuous', duration: 4, create: (c, o) => spiritBox(c, o) },
  spiritboxresponse: {
    kind: 'oneshot',
    duration: 0.75,
    create: (c, o) => spiritBoxResponse(c, o),
  },
  response: {
    kind: 'oneshot',
    duration: 0.75,
    create: (c, o) => spiritBoxResponse(c, o),
  },
  heartbeat: { kind: 'continuous', duration: 4, create: (c, o) => heartbeat(c, o) },
  heart: { kind: 'continuous', duration: 4, create: (c, o) => heartbeat(c, o) },
  breathing: { kind: 'continuous', duration: 4, create: (c, o) => breathing(c, o) },
  breath: { kind: 'continuous', duration: 4, create: (c, o) => breathing(c, o) },
  sanitydrone: { kind: 'continuous', duration: 4, create: (c, o) => sanityDrone(c, o) },
  drone: { kind: 'continuous', duration: 4, create: (c, o) => sanityDrone(c, o) },
  staticburst: { kind: 'oneshot', duration: 0.35, create: (c, o) => staticBurst(c, o) },
  staticnoise: { kind: 'oneshot', duration: 0.35, create: (c, o) => staticBurst(c, o) },
  clickclassic: {
    kind: 'oneshot',
    duration: 0.12,
    create: (c, o) => switchClick(c, o),
  },
  glassbreak: { kind: 'oneshot', duration: 0.6, create: (c, o) => glassBreak(c, o) },
  static: { kind: 'oneshot', duration: 0.35, create: (c, o) => staticBurst(c, o) },
  camerashutter: {
    kind: 'oneshot',
    duration: 0.3,
    create: (c, o) => cameraShutter(c, o),
  },
  camera: { kind: 'oneshot', duration: 0.3, create: (c, o) => cameraShutter(c, o) },
  shutter: { kind: 'oneshot', duration: 0.3, create: (c, o) => cameraShutter(c, o) },
  uvhum: { kind: 'continuous', duration: 4, create: (c, o) => uvHum(c, o) },
  uv: { kind: 'continuous', duration: 4, create: (c, o) => uvHum(c, o) },
  dotsprojector: {
    kind: 'continuous',
    duration: 4,
    create: (c, o) => dotsProjector(c, o),
  },
  dots: { kind: 'continuous', duration: 4, create: (c, o) => dotsProjector(c, o) },
  crucifixburn: { kind: 'oneshot', duration: 2, create: (c, o) => crucifixBurn(c, o) },
  crucifix: { kind: 'oneshot', duration: 2, create: (c, o) => crucifixBurn(c, o) },
  cross: { kind: 'oneshot', duration: 2, create: (c, o) => crucifixBurn(c, o) },
  doorcreak: { kind: 'oneshot', duration: 1.25, create: (c, o) => doorCreak(c, o) },
  door: { kind: 'oneshot', duration: 1.25, create: (c, o) => doorCreak(c, o) },
  scream: { kind: 'oneshot', duration: 1.5, create: (c, o) => humanScream(c, o) },
  screammonster: { kind: 'oneshot', duration: 2.4, create: (c, o) => ghostCry(c, o) },
  ghostcry: { kind: 'oneshot', duration: 2.4, create: (c, o) => ghostCry(c, o) },
  ghostfootstep: { kind: 'oneshot', duration: 0.45, create: (c, o) => ghostStep(c, o) },
  heavystep: { kind: 'oneshot', duration: 0.45, create: (c, o) => ghostStep(c, o) },
  toydrop: { kind: 'oneshot', duration: 0.35, create: (c, o) => toyDrop(c, o) },
  switchclick: { kind: 'oneshot', duration: 0.12, create: (c, o) => switchClick(c, o) },
  lightswitch: { kind: 'oneshot', duration: 0.12, create: (c, o) => switchClick(c, o) },
  doorslam: { kind: 'oneshot', duration: 0.6, create: (c, o) => doorSlam(c, o) },
  heartbeatsingle: {
    kind: 'oneshot',
    duration: 1.2,
    create: (c, o) => heartbeat(c, o),
  },
  humanscream: { kind: 'oneshot', duration: 1.5, create: (c, o) => humanScream(c, o) },
  screamhuman: { kind: 'oneshot', duration: 1.5, create: (c, o) => humanScream(c, o) },
};

/** Look up a procedural generator by sound id (case/spacing insensitive). */
export function getGenerator(id: string): GeneratorEntry | undefined {
  const key = id.toLowerCase().replace(/[\s_-]/g, '');
  const found = registry[key];
  if (found) return found;
  // Every ghost has a voice of its own in the roster and none of them was ever
  // published as a recording, so all ninety of them were silence. They are the
  // same cry with a different voice, which is what the roster asked for
  // anyway: each ghost sounds like itself.
  if (key.startsWith('ghost')) {
    const pitch = 0.78 + (voiceHash(key) % 41) / 100;
    return {
      kind: 'oneshot',
      duration: 1.6,
      create: (c, o) => ghostCry(c, { ...o, rate: (o.rate ?? 1) * pitch }),
    };
  }
  return undefined;
}

/** A stable number for a name, so a voice always sounds the same. */
function voiceHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
