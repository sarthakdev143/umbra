/**
 * Umbra — public audio API.
 *
 * This is the only entry point the rest of the game may import. It exposes
 * the bus graph, one-shot and spatial playback, the listener/occlusion hooks
 * and the ambience mixer. Nothing here depends on the renderer or the physics
 * module.
 *
 * Bus graph:
 *
 *   music   ─┐
 *   sfx     ─┤
 *   ambience─┼─> master ─> volume ─> compressor ─> destination
 *   voice   ─┘
 *
 * The buses are the mix, lowest first: the room and its beds on ambience,
 * the investigator's own body and the world on sfx, and the ghost's own
 * voice on voice, which is heard over everything else.
 */

import type { GhostAudioCue, Vec3 } from '../core/types';
import { AudioEngineImpl } from './engine';
import { FOOTSTEP_SURFACES } from './footsteps';

export { FOOTSTEP_SURFACES };

/** Every bus that can be mixed independently. */
export type AudioBus = 'master' | 'music' | 'sfx' | 'ambience' | 'voice';

/**
 * The buses a sound can be played on.
 *
 * The master bus is the sum of them, so nothing is played on it directly.
 */
export type AudioSubBus = Exclude<AudioBus, 'master'>;

/**
 * Installed by the game: raycast from the listener to an emitter.
 * Returns 0 (clear line of sight) .. 1 (fully blocked).
 */
export type OcclusionProbe = (from: Vec3, to: Vec3) => number;

export interface AudioEngine {
  /** Create the AudioContext, build the bus graph and load the asset manifest. */
  init(): Promise<void>;
  /** Resume the context — call this from a user gesture handler. */
  resume(): Promise<void>;

  /**
   * Fire a sound on the sfx bus. Missing assets are a silent no-op.
   *
   * `bus` says where it goes: the ghost's own voice goes on the voice bus,
   * which sits above the effects, so that a hunt cry is never buried under
   * the room.
   */
  playOneShot(
    id: string | GhostAudioCue,
    opts?: { gain?: number; rate?: number; detune?: number; bus?: AudioSubBus },
  ): void;
  /**
   * Fire a sound at a world position (HRTF panner + occlusion filter).
   *
   * `maxDistance` is how far the sound carries, in metres: past it the sound
   * is silent. Without it the sound carries as far as the engine's own reach.
   */
  playSpatial(
    id: string | GhostAudioCue,
    pos: Vec3,
    opts?: {
      gain?: number;
      rate?: number;
      loop?: boolean;
      maxDistance?: number;
      /** The bus the sound plays on. Defaults to sfx. */
      bus?: AudioSubBus;
    },
  ): AudioHandle;

  /** Move the listener; call once per frame. */
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void;
  /** Set the gain of one bus. */
  setBus(bus: AudioBus, gain: number): void;
  /**
   * Switch an ambience layer on/off and optionally set how much of the
   * bed's own loudness is used: 0 is silent, 1 is the level the bed was
   * designed at.
   */
  setAmbience(id: string, active: boolean, gain?: number): void;

  /** Stop every playing sound. */
  stopAll(): void;
  /** Duck the music and ambience buses (0 = none, 1 = full). */
  duck(intensity: number): void;
  /** Overall output volume. */
  setMasterVolume(v: number): void;

  /** True once init() has completed. */
  readonly ready: boolean;
  /** The live AudioContext (null before init). */
  readonly context: AudioContext | null;

  /**
   * Install the occlusion raycast hook. Blocked emitters get a 900 Hz
   * low-pass and -6 dB applied per emitter.
   */
  setOcclusionProvider(provider: OcclusionProbe | null): void;

  /** Full teardown — releases the panner pool and closes the context. */
  dispose?(): void;
}

/** A live spatial source. */
export interface AudioHandle {
  /** Stop and release the source. */
  stop(): void;
  /** Set the source gain. */
  setGain(g: number): void;
  /** Move the source in world space. */
  setPosition(p: Vec3): void;
  /**
   * Modulate a continuous sound in real time. The scale depends on the id:
   * emfBuzz 0..5, heartbeat/breathing/sanityDrone/uvHum/dotsProjector 0..1,
   * spiritBox 0 (closed) .. 1 (open).
   */
  setLevel?(value: number): void;
}

/** Create the audio engine. Nothing is allocated until init() is called. */
export function createAudioEngine(): AudioEngine {
  return new AudioEngineImpl();
}
