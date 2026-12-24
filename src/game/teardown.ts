/**
 * Leaving the night's world: back to the truck with the room still open, or
 * out of the room entirely.
 *
 * The host hands in its state and the two host callbacks (the menu-scene
 * restore and the lobby redraw) by view on each call, so this module owns
 * the teardown order and the reset sequence both exits share and needs
 * nothing back from main.ts. The menu scene's own restore order stays behind
 * the restoreMenuScene callback the host supplies.
 */

import type * as THREE from 'three';
import type { Phase } from '../core/types';
import type { LivePropEntry } from './witness-props';

/** The local investigator controller's teardown surface. */
export interface TeardownPlayer {
  dispose(): void;
}

/** A remote investigator's avatar, removed from the scene before disposal. */
export interface TeardownAvatar {
  group: THREE.Object3D;
  dispose(): void;
}

/** The room session's teardown and lobby-phase publish. */
export interface TeardownSession {
  match: { phase: Phase };
  publishState(): void;
  dispose(): void;
}

/** The screens either exit puts away. */
export interface TeardownUi {
  showHud(on: boolean): void;
  hide(id: string): void;
  showMenu(): void;
}

/** The host state the teardown exits read and write (G satisfies this). */
export interface TeardownView {
  phase: Phase;
  render: { scene: THREE.Scene } | null;
  player: TeardownPlayer | null;
  ghost: unknown;
  objectives: unknown;
  session: TeardownSession | null;
  transport: { close(): void } | null;
  avatars: Map<string, TeardownAvatar>;
  voice: { dispose(): void } | null;
  director: { dispose(): void } | null;
  pendingEvents: unknown[];
  remoteSalt: unknown[];
  remoteCrucifix: unknown[];
  liveProps: LivePropEntry[];
  ui: TeardownUi | null;
}

/** The host callbacks the teardown exits invoke; supplied by main. */
export interface TeardownCallbacks {
  /** Put the menu's building and the menu's world back behind the menu. */
  restoreMenuScene(): void;
  /** Redraw the lobby the room stays in. */
  refreshLobby(): void;
}

/** The night's world goes and the menu comes back under the player. */
function resetNight(view: TeardownView, callbacks: TeardownCallbacks): void {
  view.objectives = null;
  view.pendingEvents.length = 0;
  view.remoteSalt.length = 0;
  view.remoteCrucifix.length = 0;
  for (const entry of view.liveProps) {
    view.render?.scene.remove(entry.prop.group);
    entry.prop.dispose();
  }
  view.liveProps.length = 0;
  callbacks.restoreMenuScene();
  view.phase = 'lobby';
  view.ui?.showHud(false);
}

/**
 * Back to the truck, with the room still open.
 *
 * The truck is where the shop is and where the next contract is set up, so
 * a team that has finished a night should not have to join the room again.
 * The contract's world goes; the room stays.
 */
export function returnToTruck(view: TeardownView, callbacks: TeardownCallbacks): void {
  if (view.phase !== 'post_game') return;
  // The contract's world goes away: the investigator, the ghost and the
  // objective it was carrying.
  view.player?.dispose();
  view.player = null;
  view.ghost = null;
  resetNight(view, callbacks);
  // The truck is the menu again.
  view.ui?.hide('results');
  // The room stays: the investigators are still in it and the shop is one
  // click away.
  if (view.session) {
    view.session.match.phase = 'lobby';
    view.session.publishState();
  }
  callbacks.refreshLobby();
}

/** Leave the room and put the menu back. */
export function leaveRoom(
  view: TeardownView,
  callbacks: TeardownCallbacks,
  opts?: { keepResults?: boolean },
): void {
  view.session?.dispose();
  view.transport?.close();
  view.session = null;
  view.transport = null;
  view.player?.dispose();
  view.player = null;
  for (const a of view.avatars.values()) {
    view.render?.scene.remove(a.group);
    a.dispose();
  }
  view.avatars.clear();
  view.voice?.dispose();
  view.voice = null;
  view.director?.dispose();
  view.director = null;
  resetNight(view, callbacks);
  // The menu is back, so the menu's building goes back with it.
  if (opts?.keepResults) {
    // Leaving a contract ends it and shows the result, not the main menu.
    view.ui?.hide('lobby');
    view.ui?.hide('pause');
  } else {
    view.ui?.showMenu();
  }
}
