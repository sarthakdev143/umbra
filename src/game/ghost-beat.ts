/**
 * The ghost host beat and the ghost's body, moved out of frame().
 *
 * The host hands in a view of the state each field reads or writes (the ghost
 * controller, the live ghost-context view, the player snapshot source, the
 * session publish sink, the last-heard position, the frozen frame and the
 * avatar holder), so this module owns the update, the publish snapshot and the
 * body rebuild and needs nothing back from main.ts.
 *
 * The two halves stay separate calls in main because the frame runs other
 * beats between them: the host simulation and snapshot publish happen before
 * the equipment tick and the bot frame, while the body follows after the
 * remote avatars have been updated.
 */

import type { Scene } from 'three';
import type { GhostSnapshot, PlayerState, Vec3 } from '../core/types';
import { ghostContext, type GhostContextView } from './ghost-context';
import { GhostAvatar } from './player/ghost-avatar';

/**
 * How far the ghost is heard, in metres.
 *
 * The bots do not track the ghost, they hear it, and its voice carries twelve
 * metres — the same range the presence mix and the rules table give it.
 */
const GHOST_EARSHOT = 12;

/** The host's ghost controller slice this beat drives. */
export interface GhostBeatController {
  update(dt: number, ctx: unknown): void;
  readonly state: GhostSnapshot;
}

/** The host state and actions the ghost beat reads or calls. */
export interface GhostBeatView {
  /** The host's ghost controller, when one is built. */
  ghost(): GhostBeatController | null | undefined;
  /** The live view the ghost context reads. */
  ghostView(): GhostContextView;
  /** One fresh investigator snapshot per call. */
  collectPlayers(): PlayerState[];
  /** The ghost snapshot as this machine knows it. */
  ghostState(): GhostSnapshot | null | undefined;
  setGhostState(state: GhostSnapshot): void;
  /** Remember where the bots last heard the ghost. */
  setLastGhostPos(pos: Vec3): void;
  /** The frozen frame a takeover could not rebuild, if any. */
  frozenGhostFrame(): GhostSnapshot | null | undefined;
  /** Whether a camera can see the ghost right now. */
  cameraVisible(): boolean;
  /** Publish the host snapshot to the room. */
  publishSnapshot(players: PlayerState[], ghost: GhostSnapshot | null): void;
  /** The ghost's body, when built. */
  ghostAvatar(): GhostAvatar | null | undefined;
  setGhostAvatar(avatar: GhostAvatar): void;
  /** The scene the body is added to. */
  scene(): Scene | null | undefined;
  /** The ghost id this contract runs, for a body rebuild. */
  wantedGhostId(): string | undefined;
  /** Where the local investigator stands, for the ghost to face. */
  playerPosition(): Vec3 | undefined;
}

/**
 * Host simulates the ghost and publishes the frame. A host without a ghost
 * still publishes, with no ghost in the frame, so the others keep receiving
 * the players and the events instead of freezing.
 */
export function updateHostGhost(view: GhostBeatView, dt: number): void {
  const players = view.collectPlayers();
  const active = view.ghost();
  if (active) {
    const ghostView = view.ghostView();
    const ctx = ghostContext(ghostView, players);
    ctx.dt = dt;
    ctx.players = players;
    active.update(dt, ctx);
    // The host never receives its own snapshot, so it must read the ghost's state
    // directly. Without this the host cannot see its own ghost, photograph it, or
    // play its sounds in the right place.
    view.setGhostState(active.state);
    // The bots hear the ghost rather than track it: its voice carries twelve
    // metres, so the team only learns where it was while somebody alive is
    // that close, and the last place they heard it is where they look.
    const ghostAt = active.state.pos;
    for (const state of ctx.players) {
      if (state.dead) continue;
      if (
        Math.hypot(state.pos.x - ghostAt.x, state.pos.z - ghostAt.z) <= GHOST_EARSHOT
      ) {
        view.setLastGhostPos({ x: ghostAt.x, y: ghostAt.y, z: ghostAt.z });
        break;
      }
    }
  }
  // The host is the only machine that knows whether a camera can see
  // the ghost, so the answer travels with the snapshot.
  const ghost = view.ghost();
  const frozen = view.frozenGhostFrame();
  view.publishSnapshot(
    players,
    ghost
      ? { ...ghost.state, cameraVisible: view.cameraVisible() }
      : frozen
        ? { ...frozen, cameraVisible: false }
        : null,
  );
}

/**
 * The ghost's body follows its simulation. The silhouette is baked at
 * construction, so when the match's ghost id differs from the body's — a later
 * contract, or the id arriving after the body was built — the old body is
 * disposed and rebuilt for the ghost that is actually here.
 */
export function updateGhostAvatar(view: GhostBeatView, dt: number): void {
  let avatar = view.ghostAvatar();
  const ghostState = view.ghostState();
  const scene = view.scene();
  if (avatar && ghostState && scene) {
    const wantedGhostId = view.wantedGhostId();
    if (wantedGhostId && avatar.ghostId !== wantedGhostId) {
      scene.remove(avatar.group);
      avatar.dispose();
      avatar = new GhostAvatar(wantedGhostId);
      view.setGhostAvatar(avatar);
      scene.add(avatar.group);
    }
  }
  if (avatar && ghostState) {
    avatar.update(
      ghostState.pos,
      ghostState.mode,
      ghostState.visible,
      dt,
      // The ghost turns to face whoever is looking at it.
      view.playerPosition(),
    );
  }
}
