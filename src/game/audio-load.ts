/**
 * The boot-time audio engine load, moved out of main.ts.
 *
 * The engine asks the physics world what stands between the listener and
 * a sound, so a voice through a wall is muffled and one in the same room
 * is not: the host hands in that occlusion probe by view, and this module
 * owns the load, the init and the provider wiring. A failed load is
 * logged and boot carries on without sound, exactly as before.
 */

import type { AudioEngine, OcclusionProbe } from '../audio/index';

/** The host state and sinks the audio load reads or writes. */
export interface AudioLoadView {
  /** Store the created engine as the live audio. */
  setAudio(engine: AudioEngine): void;
  /** The probe that asks the physics world what muffles a sound. */
  occlusion(): OcclusionProbe;
}

/**
 * Load and initialise the audio engine, then wire its occlusion probe.
 *
 * @param view the host state and sinks the load touches
 */
export async function loadAudioEngine(view: AudioLoadView): Promise<void> {
  try {
    const audioMod = await import('../audio/index');
    const engine = audioMod.createAudioEngine();
    await engine.init();
    view.setAudio(engine);
    // The audio engine asks the physics world what stands between the listener
    // and a sound, so a voice through a wall is muffled and one in the same
    // room is not. Without this the directional audio has no walls in it.
    engine.setOcclusionProvider(view.occlusion());
  } catch (err) {
    console.warn('[main] audio unavailable', err);
  }
}
