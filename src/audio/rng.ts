/**
 * Umbra — deterministic randomness for the synthesis.
 *
 * Every sound is built out of noise, and noise drawn from Math.random() is
 * different every time the same sound is played. That is wrong twice over:
 * the same door creak would never sound like itself, and two investigators on
 * the same contract would be standing in two different rooms.
 *
 * So the synthesis draws from a seeded stream instead. The seed is fixed, so
 * a given sound id always produces the same noise, and the same code path
 * always produces the same sound.
 *
 * Depends on nothing.
 */

/** The seed every synthesised noise stream starts from. */
export const SYNTH_SEED = 0x5eed1a9;

/**
 * A stable seed for a name.
 *
 * The same string always gives the same seed, on every machine and in every
 * session, so a sound built from a name is built the same way twice.
 */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A small, fast, seeded generator (mulberry32). Returns values in 0..1. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded stream for a name. */
export function randomFor(text: string): () => number {
  return mulberry32(hashSeed(text));
}

const contextStreams = new WeakMap<BaseAudioContext, () => number>();

/**
 * The random stream of an audio context.
 *
 * Every sound that needs a little unpredictability — where a footstep lands
 * in its noise buffer, how far a creak is panned — draws from here, so the
 * sequence of sounds a client hears is reproducible.
 */
export function contextRandom(ctx: BaseAudioContext): () => number {
  let stream = contextStreams.get(ctx);
  if (!stream) {
    stream = mulberry32(SYNTH_SEED);
    contextStreams.set(ctx, stream);
  }
  return stream;
}
