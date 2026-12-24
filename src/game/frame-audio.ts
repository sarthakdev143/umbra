/**
 * Per-frame audio: the listener follows the camera, footsteps are triggered by
 * distance travelled (not by a timer) so they always match the movement, and
 * a dead investigator's respawn clock runs on the wall clock beside it.
 *
 * The host hands in a view of the state each field reads or calls (the audio
 * engine, the render camera, the local investigator, the physics surface
 * probe, the difficulty and the respawn action), so this module owns the
 * step and respawn accumulators and needs nothing back from main.ts.
 */

import type { Vec3 } from '../core/types';

/** The audio engine slice the frame drives. */
export interface FrameAudioEngine {
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void;
  playOneShot(id: string, opts?: { gain?: number; rate?: number }): void;
}

/** The camera pose the listener follows. */
export interface FrameAudioCamera {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly rotation: { readonly x: number; readonly y: number };
}

/** The local investigator fields the frame reads. */
export interface FrameAudioPlayer {
  readonly position: Vec3;
  readonly sprint: boolean;
  readonly dead: boolean;
}

/** The host state and actions the audio beat reads or calls. */
export interface FrameAudioView {
  /** The audio engine, when loaded. */
  audio(): FrameAudioEngine | null | undefined;
  /** The render camera the listener follows. */
  camera(): FrameAudioCamera | null | undefined;
  /** The local investigator, or null outside a match. */
  player(): FrameAudioPlayer | null | undefined;
  /** The physics floor surface under a position. */
  surfaceAt(pos: Vec3): string | undefined;
  /** The contract difficulty, for the respawn rule. */
  difficulty(): string;
  /** Put a dead investigator back on their feet. */
  respawnPlayer(): void;
}

/**
 * Map a level surface onto one of the audio engine's footstep surfaces.
 * Stone and dirt read as a dull scuff; grass has its own recorded loop.
 */
export function footstepSurface(surface: string | undefined): string {
  switch (surface) {
    case 'tile':
    case 'metal':
      return 'tile';
    case 'gravel':
      return 'gravel';
    case 'water':
      return 'water';
    case 'carpet':
      return 'carpet';
    case 'grass':
      // A recorded grass loop ships (footsteps_grass) and the engine plays
      // recorded files first, so outdoor steps sound like grass.
      return 'grass';
    case 'concrete':
    case 'stone':
    case 'dirt':
      return 'concrete';
    default:
      return 'wood';
  }
}

let stepAccum = 0;
let lastFoot = { x: 0, y: 0, z: 0 };
/** Wall-clock time at which a dead investigator returns, or 0 when they are up. */
let respawnAt = 0;
/** How long an investigator stays down before returning to the truck. */
export const RESPAWN_MS = 8000;

/** Arm the respawn timer for a dead investigator. */
export function startRespawn(delayMs: number): void {
  respawnAt = performance.now() + delayMs;
}

/** Clear the respawn timer (the investigator is up, or the night ends on death). */
export function clearRespawn(): void {
  respawnAt = 0;
}

/**
 * Per-frame audio: the listener follows the camera, footsteps are triggered by
 * distance travelled (not by a timer) so they always match the movement, and
 * the respawn timer runs beside it.
 */
export function updateAudio(view: FrameAudioView, _dt: number): void {
  const audio = view.audio();
  const cam = view.camera();
  if (!audio || !cam) return;

  const player = view.player();
  const p = player?.position;
  if (p) {
    const fwd = {
      x: -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x),
      y: -Math.sin(cam.rotation.x),
      z: -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x),
    };
    const up = { x: 0, y: 1, z: 0 };
    audio.setListener(
      { x: cam.position.x, y: cam.position.y, z: cam.position.z },
      fwd,
      up,
    );

    const travelled = Math.hypot(p.x - lastFoot.x, p.z - lastFoot.z);
    stepAccum += travelled;
    const stride = player.sprint ? 1.05 : 0.78;
    if (stepAccum >= stride) {
      stepAccum = 0;
      lastFoot = { x: p.x, y: p.y, z: p.z };
      const surface = footstepSurface(view.surfaceAt(p));
      audio.playOneShot('footstep:' + surface, {
        gain: 0.42 + Math.random() * 0.14,
        rate: 0.88 + Math.random() * 0.24,
      });
    }
  }

  // Respawn timer: dead players come back at the van unless this is challenge mode.
  // It runs on the wall clock: on a slow machine a frame-clamped timer would keep the
  // investigator dead for minutes.
  if (player?.dead && view.difficulty() !== 'challenge') {
    if (respawnAt === 0) respawnAt = performance.now() + RESPAWN_MS;
    if (performance.now() >= respawnAt) {
      respawnAt = 0;
      view.respawnPlayer();
    }
  } else {
    respawnAt = 0;
  }
}
