/**
 * The debug handle, moved out of main.ts.
 *
 * The host hands in its live state by view, so the published handle exposes
 * the current transport, session, phase, player and ready flag and the live
 * game state object (G) and needs nothing back from main.ts.
 *
 * The handle is exposed so the automated multiplayer test (and a curious
 * player with a console open) can inspect the live session. It is published
 * by the host when the game is up, not when the module loads. The sub-systems
 * are loaded at runtime, so a handle that appeared early would let a tool (or
 * a test) drive a game whose wallet, tier table and level generator have not
 * arrived yet: the shop would open onto nothing, the challenge kit would never
 * be handed out and the tier the contract is played on would be the default
 * one.
 */

import type { Phase } from '../core/types';
import type { Transport } from '../net/protocol';
import type { GameSession } from './session';
import type { PlayerController } from './player/controller';

/** A constructible Three.js raycaster, published for capture tooling. */
export type DebugRaycasterFactory = new () => {
  set(origin: unknown, direction: unknown): void;
  far: number;
  intersectObjects(
    objects: readonly unknown[],
    recursive: boolean,
  ): Array<{
    distance: number;
    point: { x: number; y: number; z: number };
    object: { name?: string; isMesh?: boolean; visible?: boolean };
  }>;
};

/** The host state the debug handle reads. */
export interface DebugHandleView<State = unknown> {
  transport(): Transport | null;
  session(): GameSession | null;
  phase(): Phase;
  player(): PlayerController | null;
  ready(): boolean;
  /** The live game state, exposed as the G property. */
  state(): State;
  /** Three's Raycaster constructor, for in-page capture proofs. */
  raycaster(): DebugRaycasterFactory | null;
}

/** The debug handle published on window.__umbra. */
export interface DebugHandle<State = unknown> {
  readonly transport: Transport | null;
  readonly session: GameSession | null;
  readonly phase: Phase;
  readonly player: PlayerController | null;
  readonly ready: boolean;
  readonly G: State;
  readonly Raycaster: DebugRaycasterFactory | null;
}

/** Publish the debug handle on window.__umbra. */
export function publishDebugHandle<State>(view: DebugHandleView<State>): void {
  (window as unknown as { __umbra: DebugHandle<State> }).__umbra = {
    get transport() {
      return view.transport();
    },
    get session() {
      return view.session();
    },
    get phase() {
      return view.phase();
    },
    get player() {
      return view.player();
    },
    get ready() {
      return view.ready();
    },
    G: view.state(),
    get Raycaster() {
      return view.raycaster();
    },
  };
}
