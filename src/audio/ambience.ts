/**
 * Umbra — layered ambience.
 *
 * The bed is the room's own voice. It is made of layers, each of which can be
 * switched on, faded and mixed on its own:
 *
 *   the thirteen map beds — what each of the eight locations sounds like
 *   the eight recorded tracks — what the asset pipeline publishes
 *   the three state beds — what the investigator's own state does to it
 *
 * The map table names its beds ("amb_wind", "amb_crickets") and the asset
 * pipeline names its tracks ("wind_ambience", "horror_ambience"). Both are
 * accepted here, because the game asks for one and the pipeline delivers the
 * other, and a location whose bed is a single sound is a location with no
 * voice at all.
 *
 * Every bed is synthesised. The recorded tracks are published by the asset
 * pipeline on the build server and are not on the development machine, so a
 * bed that is only a recording is a bed nobody hears until CI has run.
 *
 * The state beds are the room reacting: 'presence' swells as the ghost comes
 * close, 'tension' tightens as the investigator's nerve goes, and 'hunt' is
 * the sound of the night going wrong. The director drives their gains.
 *
 * Depends only on src/audio/synthesis.ts.
 */

import { doorCreak, getNoiseBuffer, type NoiseKind } from './synthesis.js';
import { contextRandom } from './rng.js';

/**
 * Every bed the engine knows.
 *
 * The first five are the generic ones the engine has always had. The next
 * thirteen are the map beds, one per layer the eight locations name. The
 * eight after that are the recorded tracks. The last three are the state
 * beds the investigator's own state drives.
 */
export const AMBIENCE_LAYERS = [
  'roomTone',
  'wind',
  'rain',
  'creaks',
  'thunder',

  'amb_wind',
  'amb_house_settle',
  'amb_crickets',
  'amb_distant_dog',
  'amb_corridor_echo',
  'amb_chain_rattle',
  'amb_animals',
  'amb_forest',
  'amb_campfire',
  'amb_rain',
  'amb_hospital_wheel',
  'amb_sea',
  'amb_gull',

  'wind_ambience',
  'floorboard_creak_haunted',
  'horror_ambience',
  'terror_night',
  'scary_woods_night',
  'rain_ambience',
  'clock_tick',
  'rain_heavy',

  'presence',
  'tension',
  'hunt',
] as const;

/** One of the beds the engine knows. */
export type AmbienceLayerId = (typeof AMBIENCE_LAYERS)[number];

export interface AmbienceLayerState {
  id: AmbienceLayerId;
  active: boolean;
  gain: number;
}

/** The nodes of one bed. */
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

/* -------------------------------------------------------------------------- */
/* the beds                                                                    */
/* -------------------------------------------------------------------------- */

/** The continuous part of a bed: a bed of filtered noise. */
interface NoisePart {
  /** The colour of the noise. */
  readonly noise: NoiseKind;
  /** The filter it runs through. */
  readonly filter: BiquadFilterType;
  /** The filter's centre frequency, in Hz. */
  readonly freq: number;
  /** The filter's Q. */
  readonly q?: number;
  /** How loud the noise part is against the bed. */
  readonly gain?: number;
  /** A slow sweep of the filter frequency. */
  readonly sweep?: { rate: number; depth: number };
  /** A slow swell of the level. */
  readonly swell?: { rate: number; depth: number };
  /** A second, brighter noise on top of it. */
  readonly hiss?: {
    noise: NoiseKind;
    filter: BiquadFilterType;
    freq: number;
    gain: number;
  };
  /** A tone under the noise, for the beds that have one. */
  readonly tone?: { freq: number; gain: number; type?: OscillatorType };
}

/** The occasional part of a bed: a sound that happens now and then. */
interface EventPart {
  /** How long between one and the next, in seconds. */
  readonly interval: readonly [number, number];
  /** What the event sounds like. */
  readonly make: (
    ctx: AudioContext,
    out: AudioNode,
    at: number,
    rand: () => number,
  ) => void;
}

/** One bed: what it is made of and how loud it plays. */
interface BedSpec {
  /** The loudest the bed plays by itself. */
  readonly gain: number;
  /** The continuous part. */
  readonly noise?: NoisePart;
  /** The occasional part. */
  readonly events?: EventPart;
}

/** The thirteen beds the map table names, and the eight recorded tracks. */
const BEDS: Readonly<Record<string, BedSpec>> = {
  /* ------------------------------------------------------- generic beds */

  roomTone: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 180,
      q: 0.7,
      sweep: { rate: 0.04, depth: 60 },
    },
  },

  wind: {
    gain: 0.6,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 380,
      q: 0.55,
      sweep: { rate: 0.06, depth: 190 },
      swell: { rate: 0.11, depth: 0.32 },
    },
  },

  rain: {
    gain: 0.6,
    noise: {
      noise: 'white',
      filter: 'highpass',
      freq: 900,
      q: 0.6,
      hiss: { noise: 'white', filter: 'highpass', freq: 5000, gain: 0.22 },
      swell: { rate: 0.07, depth: 0.12 },
    },
  },

  creaks: {
    gain: 0.55,
    events: {
      interval: [7, 22],
      make: (ctx, out, at, rand) => {
        // A house settling: a distant creak, far off and low.
        const voice = doorCreak(ctx, { gain: 0.16, rate: 0.85 + rand() * 0.25 });
        const panner = ctx.createStereoPanner();
        panner.pan.value = rand() * 1.6 - 0.8;
        voice.output.connect(panner);
        panner.connect(out);
        setTimeout(() => {
          try {
            panner.disconnect();
          } catch {
            /* ignore */
          }
          voice.dispose();
        }, 2200);
      },
    },
  },

  thunder: {
    gain: 0.7,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 140,
      q: 0.6,
      gain: 0.12,
    },
    events: {
      interval: [45, 110],
      make: (ctx, out, at, rand) => {
        // Distant thunder: a long, very low rumble.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'brown', 8);
        src.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 110 + rand() * 60;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.45, at + 0.9);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 5.5);
        src.connect(lp);
        lp.connect(env);
        env.connect(out);
        src.start(at);
        src.stop(at + 6);
      },
    },
  },

  /* ---------------------------------------------------------- map beds */

  // The wind outside every building.
  amb_wind: {
    gain: 0.55,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 420,
      q: 0.5,
      sweep: { rate: 0.05, depth: 210 },
      swell: { rate: 0.09, depth: 0.28 },
    },
  },

  // A house that is old: floorboards and a door frame settling.
  amb_house_settle: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 150,
      q: 0.7,
    },
    events: {
      interval: [9, 26],
      make: (ctx, out, at, rand) => {
        const voice = doorCreak(ctx, { gain: 0.13, rate: 0.5 + rand() * 0.3 });
        const panner = ctx.createStereoPanner();
        panner.pan.value = rand() * 1.4 - 0.7;
        voice.output.connect(panner);
        panner.connect(out);
        setTimeout(() => {
          try {
            panner.disconnect();
          } catch {
            /* ignore */
          }
          voice.dispose();
        }, 2000);
      },
    },
  },

  // A summer night: crickets in the grass outside the window.
  amb_crickets: {
    gain: 0.45,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 130,
      q: 0.6,
    },
    events: {
      interval: [0.5, 2.2],
      make: (ctx, out, at, rand) => {
        // A cricket: three short trills, high and close.
        for (let i = 0; i < 3; i++) {
          const when = at + i * 0.055;
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.value = 4300 + rand() * 700;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, when);
          env.gain.exponentialRampToValueAtTime(0.05, when + 0.005);
          env.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
          osc.connect(env);
          env.connect(out);
          osc.start(when);
          osc.stop(when + 0.06);
        }
      },
    },
  },

  // A dog somewhere down the road, barking at nothing.
  amb_distant_dog: {
    gain: 0.5,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 340,
      q: 0.6,
      sweep: { rate: 0.05, depth: 140 },
      swell: { rate: 0.08, depth: 0.22 },
    },
    events: {
      interval: [16, 48],
      make: (ctx, out, at, rand) => {
        // A bark: two muffled bursts, far away.
        for (let i = 0; i < 2; i++) {
          const when = at + i * 0.22;
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(280 + rand() * 120, when);
          osc.frequency.exponentialRampToValueAtTime(180, when + 0.12);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 600 + rand() * 300;
          bp.Q.value = 2.5;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, when);
          env.gain.exponentialRampToValueAtTime(0.09, when + 0.02);
          env.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
          osc.connect(bp);
          bp.connect(env);
          env.connect(out);
          osc.start(when);
          osc.stop(when + 0.2);
        }
      },
    },
  },

  // A long corridor that answers you.
  amb_corridor_echo: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 320,
      q: 0.7,
    },
    events: {
      interval: [6, 15],
      make: (ctx, out, at) => {
        // The echo: a sound heard twice, the second time late and thin.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'brown', 4);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 480;
        const delay = ctx.createDelay(1);
        delay.delayTime.value = 0.24;
        const back = ctx.createGain();
        back.gain.value = 0.5;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.1, at + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
        src.connect(lp);
        lp.connect(env);
        env.connect(out);
        env.connect(delay);
        delay.connect(back);
        back.connect(delay);
        delay.connect(out);
        src.start(at);
        src.stop(at + 0.9);
      },
    },
  },

  // Chain on a gate, in a yard nobody goes to.
  amb_chain_rattle: {
    gain: 0.45,
    noise: {
      noise: 'white',
      filter: 'highpass',
      freq: 3000,
      q: 0.6,
      gain: 0.12,
    },
    events: {
      interval: [11, 34],
      make: (ctx, out, at, rand) => {
        // A chain: a run of bright metal clicks, slowing as it settles.
        const count = 5 + Math.floor(rand() * 5);
        for (let i = 0; i < count; i++) {
          const when = at + i * (0.05 + rand() * 0.04);
          const src = ctx.createBufferSource();
          src.buffer = getNoiseBuffer(ctx, 'white', 0.2);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 3200 + rand() * 2600;
          bp.Q.value = 9;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, when);
          env.gain.exponentialRampToValueAtTime(0.11, when + 0.002);
          env.gain.exponentialRampToValueAtTime(0.0001, when + 0.08);
          src.connect(bp);
          bp.connect(env);
          env.connect(out);
          src.start(when, rand() * 0.1);
          src.stop(when + 0.1);
        }
      },
    },
  },

  // Animals in the dark, moving through the yard.
  amb_animals: {
    gain: 0.5,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 480,
      q: 0.5,
      sweep: { rate: 0.07, depth: 260 },
      swell: { rate: 0.1, depth: 0.26 },
    },
    events: {
      interval: [7, 21],
      make: (ctx, out, at, rand) => {
        // Something moving through undergrowth.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'white', 1);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1800, at);
        bp.frequency.exponentialRampToValueAtTime(5200, at + 0.5);
        bp.Q.value = 1.4;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.06, at + 0.12);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
        src.connect(bp);
        bp.connect(env);
        env.connect(out);
        src.start(at, rand() * 0.5);
        src.stop(at + 0.8);
      },
    },
  },

  // The wood: wind in the branches and leaves that never stop moving.
  amb_forest: {
    gain: 0.55,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 700,
      q: 0.45,
      sweep: { rate: 0.045, depth: 320 },
      swell: { rate: 0.13, depth: 0.3 },
      hiss: { noise: 'white', filter: 'highpass', freq: 2600, gain: 0.08 },
    },
  },

  // A fire that somebody left burning.
  amb_campfire: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 900,
      q: 0.6,
      gain: 0.35,
    },
    events: {
      interval: [0.15, 0.9],
      make: (ctx, out, at, rand) => {
        // A crackle: a very short bright burst.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'white', 0.1);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1400 + rand() * 3200;
        bp.Q.value = 4;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.05 + rand() * 0.05, at + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
        src.connect(bp);
        bp.connect(env);
        env.connect(out);
        src.start(at, rand() * 0.05);
        src.stop(at + 0.07);
      },
    },
  },

  // Rain on the roof.
  amb_rain: {
    gain: 0.6,
    noise: {
      noise: 'white',
      filter: 'highpass',
      freq: 800,
      q: 0.6,
      hiss: { noise: 'white', filter: 'highpass', freq: 4200, gain: 0.3 },
      swell: { rate: 0.05, depth: 0.14 },
    },
  },

  // A hospital at night: a gurney wheel that nobody pushes.
  amb_hospital_wheel: {
    gain: 0.45,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 140,
      q: 0.6,
    },
    events: {
      interval: [13, 38],
      make: (ctx, out, at, rand) => {
        // A wheel: a long slow squeal that stops.
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(900 + rand() * 200, at);
        osc.frequency.exponentialRampToValueAtTime(1500, at + 0.9);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2200;
        bp.Q.value = 8;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.035, at + 0.25);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
        osc.connect(bp);
        bp.connect(env);
        env.connect(out);
        osc.start(at);
        osc.stop(at + 1.4);
      },
    },
  },

  // The sea under a lighthouse.
  amb_sea: {
    gain: 0.6,
    noise: {
      noise: 'white',
      filter: 'lowpass',
      freq: 1400,
      q: 0.5,
      gain: 0.5,
      swell: { rate: 0.08, depth: 0.4 },
      hiss: { noise: 'white', filter: 'highpass', freq: 3800, gain: 0.18 },
    },
    events: {
      interval: [4, 11],
      make: (ctx, out, at) => {
        // A wave: the swell breaking and pulling back.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'white', 3);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(600, at);
        bp.frequency.exponentialRampToValueAtTime(2400, at + 0.5);
        bp.frequency.exponentialRampToValueAtTime(400, at + 1.4);
        bp.Q.value = 0.8;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.12, at + 0.4);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
        src.connect(bp);
        bp.connect(env);
        env.connect(out);
        src.start(at);
        src.stop(at + 1.8);
      },
    },
  },

  // Gulls over the water.
  amb_gull: {
    gain: 0.5,
    noise: {
      noise: 'white',
      filter: 'lowpass',
      freq: 1200,
      q: 0.5,
      gain: 0.4,
      swell: { rate: 0.08, depth: 0.3 },
    },
    events: {
      interval: [12, 40],
      make: (ctx, out, at, rand) => {
        // A gull: a nasal cry that falls away.
        const count = 2 + Math.floor(rand() * 2);
        for (let i = 0; i < count; i++) {
          const when = at + i * 0.3;
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(1500 + rand() * 300, when);
          osc.frequency.exponentialRampToValueAtTime(900, when + 0.28);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1900;
          bp.Q.value = 6;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, when);
          env.gain.exponentialRampToValueAtTime(0.05, when + 0.03);
          env.gain.exponentialRampToValueAtTime(0.0001, when + 0.3);
          osc.connect(bp);
          bp.connect(env);
          env.connect(out);
          osc.start(when);
          osc.stop(when + 0.35);
        }
      },
    },
  },

  /* -------------------------------------------------- recorded tracks */

  wind_ambience: {
    gain: 0.55,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 520,
      q: 0.5,
      sweep: { rate: 0.06, depth: 260 },
      swell: { rate: 0.1, depth: 0.3 },
    },
  },

  floorboard_creak_haunted: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 170,
      q: 0.7,
    },
    events: {
      interval: [6, 18],
      make: (ctx, out, at, rand) => {
        const voice = doorCreak(ctx, { gain: 0.18, rate: 0.6 + rand() * 0.35 });
        voice.output.connect(out);
        setTimeout(() => {
          voice.dispose();
        }, 2200);
      },
    },
  },

  horror_ambience: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 220,
      q: 0.8,
      tone: { freq: 52, gain: 0.12, type: 'sine' },
      hiss: { noise: 'white', filter: 'highpass', freq: 4000, gain: 0.05 },
    },
  },

  terror_night: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 300,
      q: 0.7,
      swell: { rate: 0.06, depth: 0.2 },
    },
  },

  scary_woods_night: {
    gain: 0.55,
    noise: {
      noise: 'pink',
      filter: 'bandpass',
      freq: 620,
      q: 0.5,
      sweep: { rate: 0.05, depth: 280 },
      swell: { rate: 0.11, depth: 0.3 },
      hiss: { noise: 'white', filter: 'highpass', freq: 2400, gain: 0.07 },
    },
  },

  rain_ambience: {
    gain: 0.6,
    noise: {
      noise: 'white',
      filter: 'highpass',
      freq: 850,
      q: 0.6,
      hiss: { noise: 'white', filter: 'highpass', freq: 4400, gain: 0.28 },
      swell: { rate: 0.06, depth: 0.13 },
    },
  },

  clock_tick: {
    gain: 0.4,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 120,
      q: 0.6,
    },
    events: {
      interval: [1, 1],
      make: (ctx, out, at) => {
        // The clock in the corridor: one tick, once a second.
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx, 'white', 0.1);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2000;
        bp.Q.value = 7;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.05, at + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
        src.connect(bp);
        bp.connect(env);
        env.connect(out);
        src.start(at);
        src.stop(at + 0.08);
      },
    },
  },

  rain_heavy: {
    gain: 0.6,
    noise: {
      noise: 'white',
      filter: 'lowpass',
      freq: 1800,
      q: 0.5,
      gain: 0.6,
      swell: { rate: 0.09, depth: 0.38 },
      hiss: { noise: 'white', filter: 'highpass', freq: 3600, gain: 0.2 },
    },
  },

  /* ------------------------------------------------------- state beds */

  // The ghost is close: the room leans in.
  presence: {
    gain: 0.6,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 90,
      q: 0.9,
      tone: { freq: 42, gain: 0.18, type: 'sine' },
    },
  },

  // The nerve is going: something thin and high at the edge of hearing.
  tension: {
    gain: 0.35,
    noise: {
      noise: 'white',
      filter: 'bandpass',
      freq: 2600,
      q: 8,
      swell: { rate: 0.23, depth: 0.2 },
    },
  },

  // The hunt: two notes that do not agree, under everything.
  hunt: {
    gain: 0.5,
    noise: {
      noise: 'brown',
      filter: 'lowpass',
      freq: 400,
      q: 0.8,
      tone: { freq: 73, gain: 0.16, type: 'sawtooth' },
      swell: { rate: 0.17, depth: 0.26 },
    },
  },
};

/* -------------------------------------------------------------------------- */
/* the mixer                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Holds the beds and mixes them.
 *
 * A bed is built the first time it is asked for and kept until the mix is
 * torn down, so a bed that is switched on and off does not rebuild itself
 * every time.
 */
export class AmbienceMix {
  private readonly ctx: AudioContext;
  private readonly out: GainNode;
  private readonly layers = new Map<AmbienceLayerId, LayerRecord>();
  private readonly specs = new Map<AmbienceLayerId, BedSpec>();

  constructor(ctx: AudioContext, out: GainNode) {
    this.ctx = ctx;
    this.out = out;

    for (const id of AMBIENCE_LAYERS) {
      this.layers.set(id, {
        id,
        baseGain: BEDS[id]?.gain ?? 1,
        active: false,
        runtime: null,
        fadeTimer: null,
      });
      const spec = BEDS[id];
      if (spec) this.specs.set(id, spec);
    }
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
        const spec = this.specs.get(key);
        if (spec) layer.runtime = buildBed(this.ctx, this.out, spec);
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
/* building a bed                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Build one bed.
 *
 * A bed is a bed of filtered noise with something happening in it now and
 * then. Both halves are optional; the state beds are noise only, because
 * their gain is what the director moves.
 */
function buildBed(ctx: AudioContext, out: GainNode, spec: BedSpec): LayerRuntime {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);

  const nodes: AudioNode[] = [gain];
  const sources: AudioScheduledSourceNode[] = [];
  const timers: Array<ReturnType<typeof setTimeout>> = [];

  const noise = spec.noise;
  if (noise) {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx, noise.noise, 12);
    src.loop = true;
    sources.push(src);

    const filter = ctx.createBiquadFilter();
    filter.type = noise.filter;
    filter.frequency.value = noise.freq;
    filter.Q.value = noise.q ?? 0.7;
    nodes.push(filter);

    const body = ctx.createGain();
    body.gain.value = noise.gain ?? 1;
    nodes.push(body);

    src.connect(filter);
    filter.connect(body);
    body.connect(gain);

    if (noise.sweep) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = noise.sweep.rate;
      const depth = ctx.createGain();
      depth.gain.value = noise.sweep.depth;
      lfo.connect(depth);
      depth.connect(filter.frequency);
      nodes.push(lfo, depth);
      sources.push(lfo);
    }

    if (noise.swell) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = noise.swell.rate;
      const depth = ctx.createGain();
      depth.gain.value = noise.swell.depth;
      lfo.connect(depth);
      depth.connect(body.gain);
      nodes.push(lfo, depth);
      sources.push(lfo);
    }

    if (noise.hiss) {
      const hiss = ctx.createBufferSource();
      hiss.buffer = getNoiseBuffer(ctx, noise.hiss.noise, 8);
      hiss.loop = true;
      sources.push(hiss);
      const hf = ctx.createBiquadFilter();
      hf.type = noise.hiss.filter;
      hf.frequency.value = noise.hiss.freq;
      hf.Q.value = 0.6;
      const hg = ctx.createGain();
      hg.gain.value = noise.hiss.gain;
      hiss.connect(hf);
      hf.connect(hg);
      hg.connect(gain);
      nodes.push(hf, hg);
    }

    if (noise.tone) {
      const tone = ctx.createOscillator();
      tone.type = noise.tone.type ?? 'sine';
      tone.frequency.value = noise.tone.freq;
      const tg = ctx.createGain();
      tg.gain.value = noise.tone.gain;
      tone.connect(tg);
      tg.connect(gain);
      nodes.push(tg);
      sources.push(tone);
    }
  }

  for (const src of sources) {
    try {
      src.start();
    } catch {
      /* ignore */
    }
  }

  // The occasional part of the bed.
  if (spec.events) {
    const rand = contextRandom(ctx);
    const schedule = (): void => {
      const [lo, hi] = spec.events!.interval;
      const delay = (lo + rand() * (hi - lo)) * 1000;
      const timer = setTimeout(() => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
        try {
          // The event goes into the bed's own gain, so turning the bed down
          // turns its events down with it.
          spec.events!.make(ctx, gain, ctx.currentTime + 0.02, rand);
        } catch {
          /* an event that cannot be made must not take the bed down */
        }
        schedule();
      }, delay);
      timers.push(timer);
    };
    schedule();
  }

  return {
    gain,
    stop: () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          /* ignore */
        }
      }
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          /* ignore */
        }
      }
    },
  };
}
