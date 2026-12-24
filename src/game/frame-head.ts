/**
 * The frame head: timing, the per-frame clock and world beats, the pause and
 * push-to-talk gates, the sanity light read, the player and physics step and
 * the action dispatch, moved out of frame() as one ordered beat.
 *
 * The host hands in a view of the state each read touches (the frame meter,
 * the frame clock, the HUD, the session, the picture, floor plan, thrown
 * props, doors, voice, interface, input, lights, witness props, menu camera,
 * player, level, physics, audio, contract clock and the carried-tool action
 * callbacks). This module owns the order and the dt clamp and returns the
 * clamped dt when the simulation gate was open, or null when the beat only
 * ran its always-on head.
 *
 * The head always runs, paused or not: the meter opens the frame, the menu
 * and PTT stay responsive, and Escape closes the journal before it pauses.
 * Only the in-game unpaused gate advances the contract clock, reads the
 * sanity light, steps the player and physics, runs audio and dispatches
 * actions. The rest of the in-game beats stay after it in frame().
 */

import type { Phase, Vec3 } from '../core/types';
import { handleActions } from './actions';
import { updateFloorPlan, type FloorPlanView } from './floor-plan-sync';
import { updateThePicture, type PictureView } from './picture';
import { updatePerfHud, type PerfHudView } from './perf-hud';
import { cullLights, type GovernorBeatView } from './governor-beat';
import { updateWitnessProps, type LivePropView } from './witness-props';
import { updateAudio, type FrameAudioView } from './frame-audio';
import { updateDoors } from './level/doors';
import { lightLevelAt, type LightSource } from './sanity';

/** The frame meter slice the head opens each frame with. */
export interface FrameHeadMeter {
  beginFrame(now: number): void;
}

/** The session slice the head advances on the game clock. */
export interface FrameHeadSession {
  advance(dt: number): void;
}

/** The thrown-prop slice the head advances on the game clock. */
export interface FrameHeadThrown {
  update(dt: number): void;
}

/** The voice slice the push-to-talk gate reads and toggles. */
export interface FrameHeadVoice {
  readonly talking: boolean;
  setPushToTalk(on: boolean): void;
}

/** The interface slice the pause gate, PTT indicator and menu read or drive. */
export interface FrameHeadUi {
  isVisible(id: string): boolean;
  hideJournal(): void;
  togglePause(): void;
  isPaused(): boolean;
  setVoice(talking: boolean): void;
}

/** The input slice the frame reads; the escape edge is cleared in place. */
export interface FrameHeadInput {
  escapePressed: boolean;
  isDown(code: string): boolean;
  releaseLock(): void;
  consumePress(code: string): boolean;
  takeWheel(): number;
}

/** The local investigator slice the sanity read, step and actions touch. */
export interface FrameHeadPlayer {
  readonly position: Vec3;
  lightLevel: number;
  update(dt: number): void;
  toggleFlashlight(): void;
}

/** The physics slice the head steps. */
export interface FrameHeadPhysics {
  stepWorld(dt: number): void;
}

/** The level light slice the sanity read merges into its scratch list. */
export interface FrameHeadLevel {
  readonly lights: readonly LightSource[];
  readonly practicals?: readonly LightSource[];
}

/** The camera slice the lobby menu drifts. */
export interface FrameHeadMenuCamera {
  readonly position: {
    set(x: number, y: number, z: number): void;
  };
  readonly rotation: {
    set(x: number, y: number, z: number): void;
  };
  rotateY(angle: number): void;
  rotateX(angle: number): void;
}

/** The renderer slice the menu camera reads. */
export interface FrameHeadRender {
  readonly camera: FrameHeadMenuCamera;
}

/** The menu framing the lobby drift orbits. */
export interface FrameHeadMenuCam {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

/** The host state and sinks the frame head reads or calls. */
export interface FrameHeadView {
  /** The frame meter told when the frame begins. */
  meter(): FrameHeadMeter;
  /** The previous frame's timestamp, in milliseconds. */
  last(): number;
  /** Record this frame's timestamp. */
  setLast(now: number): void;
  /** The lobby drift clock, in seconds. */
  menuTime(): number;
  addMenuTime(dt: number): void;
  /** The performance HUD beat's live view. */
  perfHud(): PerfHudView;
  /** The session, when connected. */
  session(): FrameHeadSession | null | undefined;
  /** The picture beat's live view. */
  picture(): PictureView;
  /** The floor plan beat's live view. */
  floorPlan(): FloorPlanView;
  /** The thrown props, when built. */
  thrown(): FrameHeadThrown | null | undefined;
  /** The local investigator position for the door proximity pass. */
  playerPosition(): Vec3 | undefined;
  /** The voice channel, when connected. */
  voice(): FrameHeadVoice | null | undefined;
  /** The input manager. */
  input(): FrameHeadInput;
  /** The interface, when built. */
  ui(): FrameHeadUi | null | undefined;
  /** The current game phase. */
  phase(): Phase;
  /** The governor beat's live view for the light cull. */
  governor(): GovernorBeatView;
  /** The witness-prop fade view. */
  witness(): LivePropView;
  /** The framed menu level, when built. */
  menuLevel(): unknown;
  /** The renderer, when built. */
  render(): FrameHeadRender | null | undefined;
  /** The menu camera framing. */
  menuCam(): FrameHeadMenuCam;
  /** The local investigator, or null outside a match. */
  player(): FrameHeadPlayer | null | undefined;
  /** The level whose lights reach the investigator. */
  level(): FrameHeadLevel | null | undefined;
  /** The physics world, when built. */
  physics(): FrameHeadPhysics | null | undefined;
  /** The frame audio beat's live view. */
  audio(): FrameAudioView;
  /** Advance the contract's elapsed clock by the clamped dt. */
  addContractElapsed(dt: number): void;
  /** Equip the tool in loadout slot `index`. */
  selectSlot(index: number): void;
  /** Walk the loadout wheel by `steps`. */
  cycleTool(steps: number): void;
  /** Try to take the objective item. */
  pickupObjective(): boolean;
  /** Toggle the door under the crosshair. */
  toggleDoor(): boolean;
  /** Use the carried tool. */
  useTool(): void;
}

/** Reused merged light list for the sanity read; the reader keeps no reference. */
const lightScratch: LightSource[] = [];

/**
 * Run the head and, when the simulation gate is open, the simulation core.
 *
 * @param view the host state and sinks
 * @param now the browser frame timestamp, in milliseconds
 * @returns the clamped dt when the in-game unpaused gate ran, else null
 */
export function runFrameHead(view: FrameHeadView, now: number): number | null {
  // The meter is told when the frame begins: the frame time is the time
  // between the browser's own frames, not the game's clamped clock.
  view.meter().beginFrame(now);
  // The raw frame time, before it is clamped for the simulation, is what the
  // overlay reports.
  const raw = (now - view.last()) / 1000;
  const dt = Math.min(0.05, raw);
  view.setLast(now);
  view.addMenuTime(dt);

  // F3 shows what a frame actually costs on this machine.
  updatePerfHud(view.perfHud(), now);
  // The session keeps the room's clock: it republishes the contract on a
  // timer and interpolates the investigators between the frames the wire
  // delivers, so the ghost moves smoothly instead of jumping.
  view.session()?.advance(dt);
  updateThePicture(view.picture());
  updateFloorPlan(view.floorPlan());
  view.thrown()?.update(dt);
  updateDoors(dt, view.playerPosition());

  // Push to talk works anywhere: hold V.
  const voice = view.voice();
  if (voice) {
    const talking = view.input().isDown('KeyV');
    if (talking !== voice.talking) voice.setPushToTalk(talking);
    // The indicator follows the talk state, in the lobby and in a contract alike.
    view.ui()?.setVoice(voice.talking);
  }

  // Escape opens the pause menu, and the game only advances when it is closed.
  const input = view.input();
  if (input.escapePressed) {
    input.escapePressed = false;
    if (view.phase() === 'in_game') {
      // Escape closes the evidence board first; only then does it pause.
      const ui = view.ui();
      if (ui?.isVisible('journal')) {
        ui.hideJournal();
      } else {
        ui?.togglePause();
        if (ui?.isPaused()) input.releaseLock();
      }
    }
  }

  // Only the nearest room lights are lit. Every extra light costs a shading
  // pass per pixel, and a building has a lot of them.
  cullLights(view.governor());
  updateWitnessProps(view.witness(), dt);

  // The menu shows the building itself: the framed room, drifting a
  // little around the corner it was framed from.
  if (view.phase() === 'lobby' && view.menuLevel()) {
    const render = view.render();
    if (render) {
      const cam = render.camera;
      const menuCam = view.menuCam();
      const menuTime = view.menuTime();
      cam.position.set(
        menuCam.x + Math.sin(menuTime * 0.12) * 0.45,
        menuCam.y,
        menuCam.z + Math.cos(menuTime * 0.09) * 0.45,
      );
      cam.rotation.set(0, 0, 0);
      cam.rotateY(menuCam.yaw + Math.sin(menuTime * 0.07) * 0.16);
      cam.rotateX(menuCam.pitch + Math.sin(menuTime * 0.05) * 0.02);
    }
  }

  if (view.phase() !== 'in_game' || view.ui()?.isPaused()) return null;

  view.addContractElapsed(dt);
  const player = view.player();
  const at = player?.position;
  if (player && at) {
    // Every light that reaches the investigator: the fitting in the room
    // and the flames and the moonlight. The rules read a shorter list on
    // purpose, so the nerve has to read both.
    lightScratch.length = 0;
    const level = view.level();
    if (level) {
      for (const practical of level.practicals ?? []) lightScratch.push(practical);
      for (const light of level.lights) lightScratch.push(light);
    }
    player.lightLevel = lightLevelAt(lightScratch, at);
  }
  player?.update(dt);
  view.physics()?.stepWorld(dt);
  updateAudio(view.audio(), dt);
  handleActions({
    input: view.input(),
    player: view.player() ?? null,
    selectSlot: (index) => view.selectSlot(index),
    cycleTool: (steps) => view.cycleTool(steps),
    pickupObjective: () => view.pickupObjective(),
    toggleDoor: () => view.toggleDoor(),
    useTool: () => view.useTool(),
  });
  return dt;
}
