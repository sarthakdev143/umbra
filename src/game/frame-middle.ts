/**
 * The frame middle: the in-game unpaused beats between the head and the tail,
 * moved out of frame() as one ordered beat.
 *
 * The host hands in a view of the state each call touches (the host gate, the
 * player snapshot collector and the live views of the pose-publish, ghost,
 * equipment, frame-parts, bot-frame and remote-avatar beats). This module owns
 * the order: pose publish, host ghost, equipment, frame parts, fall rescue,
 * bots, remote avatars and the ghost body, each with the same dt the head
 * returned. The safety net runs after the frame parts and before the bots, so
 * a rescued investigator is seen at the spawn by both.
 */

import type { PlayerState } from '../core/types';
import { updateBotFrame, type BotFrameView } from './bot-frame';
import { updateEquipmentBeat, type EquipmentBeatView } from './equipment-beat';
import { updateFrameParts, type FramePartsView } from './frame-parts';
import { updateGhostAvatar, updateHostGhost, type GhostBeatView } from './ghost-beat';
import { publishPose, rescueFallenPlayer, type PosePublishView } from './pose-publish';
import { updateRemoteAvatars, type RemoteAvatarsView } from './remote-avatars';

/** The host state and beat views the frame middle reads or calls. */
export interface FrameMiddleView {
  /** True when this machine is the room host. */
  isHost(): boolean | null | undefined;
  /** One player snapshot for the bots' teammate lists. */
  collectPlayers(): PlayerState[];
  /** The pose-publish and fall-rescue beat's live view. */
  posePublish(): PosePublishView;
  /** The ghost beat's live view. */
  ghostBeat(): GhostBeatView;
  /** The equipment beat's live view. */
  equipmentBeat(): EquipmentBeatView;
  /** The frame-parts beat's live view. */
  frameParts(): FramePartsView;
  /** The bot-frame beat's live view. */
  botFrame(): BotFrameView;
  /** The remote-avatars beat's live view. */
  remoteAvatars(): RemoteAvatarsView;
}

/**
 * Run the in-game unpaused middle beats in order, with the frame's dt.
 *
 * @param view the host state and beat views
 * @param dt the clamped frame time the head returned
 */
export function runFrameMiddle(view: FrameMiddleView, dt: number): void {
  // Publish our own pose so other peers can render this avatar; the
  // pose-publish seam owns the accumulator (poseAccum -= poseStep with
  // poseStep = 1 / CONFIG.net.inputHz) and carries the remainder.
  publishPose(view.posePublish(), dt);

  // Host simulates the ghost and publishes the frame. A host without a
  // ghost still publishes, with no ghost in the frame, so the others keep
  // receiving the players and the events instead of freezing.
  if (view.isHost()) updateHostGhost(view.ghostBeat(), dt);

  updateEquipmentBeat(view.equipmentBeat(), dt);

  updateFrameParts(view.frameParts(), dt);

  // Safety net: a player who falls out of the world is put back on the floor.
  rescueFallenPlayer(view.posePublish());

  // AI investigators.
  if (view.isHost()) {
    // One snapshot serves every bot's teammate list: positions are the
    // bots' live state vectors, so a bot updated earlier in this loop
    // is seen at its new place through the same references.
    const botFrameStates = view.collectPlayers();
    updateBotFrame(view.botFrame(), botFrameStates, dt);
  }

  updateRemoteAvatars(view.remoteAvatars(), dt);

  // The ghost's body follows its simulation.
  updateGhostAvatar(view.ghostBeat(), dt);
}
