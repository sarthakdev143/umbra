/**
 * Player snapshot assembly: every investigator in the room as the host publishes
 * them, in the order local player, AI investigators, then remote poses.
 *
 * The host hands in a view of the state each read touches (the local player,
 * the bots, the remote poses and this machine's own id). This module needs
 * nothing back from main.ts.
 *
 * There is no scratch caching: every call returns a fresh array with one fresh
 * PlayerState per investigator, reusing the local/bot position vectors and
 * copying each remote pose position, exactly as the host assembled it before.
 * The host calls it per frame (snapshot publish, ghost context, objectives and
 * bot loop), and callers keep the array within the frame.
 */

import type { PlayerState, ToolId, Vec3 } from '../core/types';
import type { RemotePose } from './session';

/** The slice of the local player the snapshot reads. */
export interface PlayerStatesLocal {
  frame():
    | {
        pos: Vec3;
        yaw: number;
        pitch: number;
        crouch: boolean;
        sprint: boolean;
        sanity: number;
        stamina: number;
        flashlightOn: boolean;
      }
    | null
    | undefined;
  dead: boolean;
  carrying: ToolId | null;
}

/** One AI investigator's published state. */
export interface PlayerStatesBot {
  readonly id: string;
  readonly state: {
    readonly pos: Vec3;
    readonly yaw: number;
    readonly sprint: boolean;
    readonly sanity: number;
    readonly stamina: number;
    readonly flashlightOn: boolean;
    readonly dead: boolean;
    readonly carrying: ToolId | null;
  };
}

/** The host state the player snapshot reads. */
export interface PlayerStatesView {
  /** The local player, or null outside a match. */
  player(): PlayerStatesLocal | null | undefined;
  /** The AI investigators in the room. */
  bots(): readonly PlayerStatesBot[];
  /** Other machines' last-heard poses, keyed by player id. */
  remotePoses(): Readonly<Record<string, RemotePose>>;
  /** This machine's own player id. */
  selfId(): string;
}

export function collectPlayerStates(view: PlayerStatesView): PlayerState[] {
  const states: PlayerState[] = [];
  const player = view.player();
  const local = player?.frame();
  if (player && local) {
    states.push({
      id: view.selfId(),
      pos: local.pos,
      yaw: local.yaw,
      pitch: local.pitch,
      crouch: local.crouch,
      sprint: local.sprint,
      sanity: local.sanity,
      stamina: local.stamina,
      flashlightOn: local.flashlightOn,
      dead: player.dead,
      carrying: player.carrying,
    });
  }

  // The AI investigators are part of the room, so they appear in the snapshot
  // and every client renders them.
  for (const bot of view.bots()) {
    states.push({
      id: bot.id,
      pos: bot.state.pos,
      yaw: bot.state.yaw,
      pitch: 0,
      crouch: false,
      sprint: bot.state.sprint,
      sanity: bot.state.sanity,
      stamina: bot.state.stamina,
      // The bot's own torch, as the host set it. It used to be a constant
      // true here, which put a permanent beam in the room and held any
      // ghost that cannot move in light wherever the bot was looking.
      flashlightOn: bot.state.flashlightOn,
      dead: bot.state.dead,
      carrying: bot.state.carrying,
    });
  }

  const poses = view.remotePoses();
  for (const id in poses) {
    if (id === view.selfId()) continue;
    const p = poses[id];
    states.push({
      id,
      pos: { x: p.x, y: p.y, z: p.z },
      yaw: p.yaw,
      pitch: p.pitch,
      crouch: p.crouch,
      sprint: p.sprint,
      sanity: p.sanity,
      stamina: p.stamina,
      // Their own torch, as their pose says it is: a remote investigator
      // with the torch off is not lighting the room.
      flashlightOn: p.flashlightOn,
      dead: p.dead,
      carrying: p.carryingTool ?? null,
    });
  }
  return states;
}
