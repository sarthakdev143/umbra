/**
 * Applying the player's graphics and audio settings, moved out of main.ts.
 *
 * The host hands in a view of the state and sinks the settings panel's
 * callback drives (the renderer and the audio engine, when boot built them),
 * so this module owns the application order and missing-sink guards and needs
 * nothing back from main.ts.
 *
 * Order matters: quality first, then the camera field of view and its
 * projection, then the master volume. A missing renderer still lets the
 * volume through, and a missing audio engine still lets the picture change.
 */

import type { Settings } from '../ui/ui';

/** The renderer slice settings application drives. */
export interface SettingsRenderLike {
  setQuality(quality: Settings['quality']): void;
  camera: {
    fov: number;
    updateProjectionMatrix(): void;
  };
}

/** The audio slice settings application drives. */
export interface SettingsAudioLike {
  setMasterVolume?(volume: number): void;
}

/** The host state and sinks applying the player's settings reads or calls. */
export interface SettingsApplyView {
  /** The renderer, when boot has built one. */
  render(): SettingsRenderLike | null | undefined;
  /** The audio engine, when boot has loaded one. */
  audio(): SettingsAudioLike | null | undefined;
}

/**
 * Apply the player's quality, field of view and master volume.
 *
 * @param view the host state and sinks
 * @param s the settings the panel pushed
 */
export function applySettings(view: SettingsApplyView, s: Settings): void {
  const r = view.render();
  r?.setQuality(s.quality);
  if (r) {
    r.camera.fov = s.fov;
    r.camera.updateProjectionMatrix();
  }
  view.audio()?.setMasterVolume?.(s.volume);
}
