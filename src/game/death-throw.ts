/**
 * Death, respawn and thrown-prop handling, moved out of main.ts.
 *
 * The host hands in a view of the state each action reads or calls (the local
 * investigator and spawn point, the contract tier and permadeath profile, the
 * room transport and finish callback, the toast sink, and the scene, thrown
 * props and player snapshots for the ghost's throw), so this module owns the
 * death transitions, the respawn placement and the throw target lookup, and
 * needs nothing back from main.ts. The respawn clock itself lives in
 * frame-audio.ts; this module only arms and clears it.
 */

import type * as THREE from 'three';
import type { PlayerState, Vec3, WorldEvent } from '../core/types';
import type { NetMessage } from '../net/protocol';
import { clearRespawn, RESPAWN_MS, startRespawn } from './frame-audio';
import { t } from './text';

/** The local investigator slice the death and respawn actions read or move. */
export interface DeathThrowPlayer {
  dead: boolean;
  sanity: number;
  stamina: number;
  placeAt(p: { x: number; y: number; z: number }): void;
}

/** The level slice the respawn fallback reads. */
export interface DeathThrowLevel {
  readonly spawnPoints: readonly Vec3[];
}

/** The thrown-prop system the ghost's throw is routed to. */
export interface DeathThrowThrown {
  throwAt(scene: THREE.Object3D, id: string, to: Vec3): boolean;
}

/** The transport slice the permadeath act sends through. */
export interface DeathThrowTransport {
  readonly isHost?: boolean;
  send(target: string | 'all', msg: NetMessage): void;
}

/** The host state and sinks the death, respawn and thrown-prop actions read or call. */
export interface DeathThrowView {
  /** The local investigator, or null outside a match. */
  player(): DeathThrowPlayer | null | undefined;
  /** The building the night is played in, when built. */
  level(): DeathThrowLevel | null | undefined;
  /** The contract's chosen spawn point, when one was placed. */
  spawnPoint(): Vec3 | null | undefined;
  /** The capsule foot offset above a spawn point. */
  footOffset(): number;
  /** The contract difficulty, for the respawn rule. */
  difficulty(): string;
  /** Whether the tier ends the contract on one death. */
  permadeath(): boolean;
  /** The room transport, when connected. */
  transport(): DeathThrowTransport | null | undefined;
  /** Show a short line to the player. */
  toast(text: string): void;
  /** End the contract with the host-owned outcome. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
  /** The render scene holding the throwable props, when rendered. */
  scene(): THREE.Object3D | null | undefined;
  /** The objects the ghost throws, when the match built them. */
  thrown(): DeathThrowThrown | null | undefined;
  /** Every investigator's published state, for the throw target lookup. */
  playerStates(): readonly PlayerState[];
}

/** The local player was caught by the ghost. */
export function killLocalPlayer(view: DeathThrowView): void {
  const player = view.player();
  if (!player || player.dead) return;
  player.dead = true;
  if (view.difficulty() === 'challenge' || view.permadeath()) clearRespawn();
  else startRespawn(RESPAWN_MS);
  view.toast(t('toast.ghostTookYou'));
  if (view.permadeath()) {
    // Permadeath: one death ends the contract. The host owns the outcome,
    // so a machine that was caught tells the host and waits for the result.
    if (view.transport()?.isHost) {
      void view.finishMatch('loss', t('results.reason.caughtLast'));
    } else {
      view.transport()?.send('all', { t: 'act', kind: 'permadeath', payload: {} });
    }
  }
}

/** Put a dead investigator back on their feet at the spawn point. */
export function respawnPlayer(view: DeathThrowView): void {
  const player = view.player();
  if (!player || !view.level()) return;
  const spawn = view.spawnPoint() ??
    view.level()?.spawnPoints[0] ?? { x: 0, y: 1, z: 0 };
  player.dead = false;
  player.sanity = 100;
  player.stamina = 100;
  player.placeAt({
    x: spawn.x,
    y: spawn.y + view.footOffset(),
    z: spawn.z,
  });
  view.toast(t('toast.wakeAtTruck'));
}

/**
 * The ghost throws an object at an investigator.
 *
 * The object is one the level keeps out of the merged furniture, so it can be
 * moved: it arcs across the room and stays where it lands.
 */
export function throwProp(view: DeathThrowView, ev: WorldEvent): void {
  const scene = view.scene();
  const thrown = view.thrown();
  if (!scene || !thrown) return;
  const propId = ev.data?.propId;
  if (typeof propId !== 'string') return;
  // Where it was aimed: the investigator it was thrown at.
  const targetId = ev.data?.targetId;
  const target =
    typeof targetId === 'string'
      ? view.playerStates().find((p) => p.id === targetId)
      : undefined;
  const to = target?.pos ?? ev.pos;
  if (!to) return;
  thrown.throwAt(scene, propId, to);
}
