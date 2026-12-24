/**
 * The boot-time input, resize and first-gesture audio unlock, moved out of main.ts.
 *
 * The host hands in a view of the input manager, renderer, ui, audio engine
 * and current phase, so this module owns the attach, the lock-hint wiring,
 * the resize listener and the one-time unlock that removes both gesture
 * listeners, and needs nothing back from main.ts.
 */

import type { Phase } from '../core/types';

/** The input surface the boot wiring attaches to the canvas. */
export interface BootInputTarget {
  attach(canvas: HTMLCanvasElement): void;
  onLockChange: ((locked: boolean) => void) | null;
}

/** The ui slice the lock hint and unlock volume are read from. */
export interface BootInputUi {
  setLockHint(on: boolean): void;
  readonly settings: { readonly volume: number };
}

/** The renderer slice the resize listener drives. */
export interface BootInputRender {
  resize(): void;
}

/** The audio slice the first gesture unlocks. */
export interface BootInputAudio {
  resume(): Promise<void>;
  setMasterVolume(volume: number): void;
}

/** The host state and sinks the boot input wiring reads or calls. */
export interface BootInputView {
  /** The input manager to attach and to wire the lock hint on. */
  input(): BootInputTarget;
  /** The canvas the pointer lock is attached to. */
  canvas: HTMLCanvasElement;
  /** The current phase: the lock hint only shows during a contract. */
  phase(): Phase;
  /** The interface, when boot has built it. */
  ui(): BootInputUi | null | undefined;
  /** The renderer, when boot has built it. */
  render(): BootInputRender | null | undefined;
  /** The audio engine, when boot has loaded it. */
  audio(): BootInputAudio | null | undefined;
}

/**
 * Wire the canvas input, resize and one-time audio unlock for the boot.
 *
 * @param view the host state and sinks the wiring reads or calls
 */
export function wireBootInput(view: BootInputView): void {
  const input = view.input();
  input.attach(view.canvas);
  input.onLockChange = (locked) => {
    if (view.phase() === 'in_game') view.ui()?.setLockHint(!locked);
  };
  window.addEventListener('resize', () => view.render()?.resize());

  // Browsers only allow audio after a user gesture, and the first thing a player
  // touches is a menu button, not the canvas behind it.
  const unlockAudio = () => {
    const audio = view.audio();
    void audio?.resume();
    audio?.setMasterVolume(view.ui()?.settings.volume ?? 0.8);
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);
}
