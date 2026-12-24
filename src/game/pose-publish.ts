/**
 * The pose publish and fall-rescue beat, moved out of frame().
 *
 * The host hands in a view of the state each read touches (the local
 * investigator, the transport host flag and pose sink, the equipment and
 * objective reads, the floor/spawn reads and the rescue sink), so this module
 * owns the publish cadence, the accumulated time and the fall-rescue decision
 * and needs nothing back from main.ts.
 *
 * The two calls stay separate in frame() because the frame runs other beats
 * between them: this machine publishes its pose before the host ghost beat,
 * while the rescue runs after the frame parts and before the bots.
 */

import { CONFIG } from '../core/config';
import type { Vec3 } from '../core/types';

/** The transport slot a peer's own pose is published under. */
export const POSE_KEY = 'pose';

/** The pose one investigator publishes for the others to render. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  dead: boolean;
  sanity: number;
  stamina: number;
  flashlightOn: boolean;
  carryingItem?: string | null;
  carryingTool?: string | null;
}

/** The local investigator slice the beat reads. */
export interface PosePlayer {
  frame(): {
    pos: Vec3;
    yaw: number;
    pitch: number;
    crouch: boolean;
    sprint: boolean;
    sanity: number;
    stamina: number;
    flashlightOn: boolean;
  };
  readonly dead: boolean;
  readonly position: Vec3;
}

/** The transport slice the pose publish beat writes through. */
export interface PoseTransport {
  readonly isHost: boolean;
  setUserValue(key: string, value: unknown): void;
}

/** The host state and sinks the pose publish and fall-rescue beat reads or calls. */
export interface PosePublishView {
  /** The local investigator, when one is built. */
  player(): PosePlayer | null | undefined;
  /** The room transport, when connected. */
  transport(): PoseTransport | null | undefined;
  /** Keep the host's match prop/flight/door truth current at pose cadence. */
  syncHostMatch(): void;
  /** The tool actually in this investigator's hand. */
  carryingTool(): string | null;
  /** This machine's own player id. */
  selfId(): string;
  /** The objective's carrier id, when an objective is live. */
  carrierId(): string | null;
  /** The objective item's kind, when the item is spawned. */
  itemKind(): string | null;
  /** The contract's objective kind. */
  objectiveKind(): string;
  /** The building floor's height, when known. */
  floorY(): number | null | undefined;
  /** Where this investigator respawns. */
  spawnPoint(): Vec3 | null | undefined;
  /** Put the investigator back at the spawn and count the rescue. */
  rescuePlayer(): void;
}

/** Frame time accumulated toward the next pose publish. */
let poseAccum = 0;

/**
 * Publish this machine's own pose at CONFIG.net.inputHz, with remainder carry.
 *
 * The accumulator keeps high-refresh clients from churning the relay several-fold
 * and carries the remainder so cadence holds at any frame rate. One publish per
 * frame maximum, so a stalled frame cannot burst.
 *
 * @param view the host state and sinks
 * @param dt frame time in seconds
 */
export function publishPose(view: PosePublishView, dt: number): void {
  poseAccum += dt;
  const poseStep = 1 / CONFIG.net.inputHz;
  const player = view.player();
  if (poseAccum >= poseStep && player) {
    poseAccum -= poseStep;
    // Late-join prop fidelity (wave 66): the host keeps the published
    // match prop/flight truth current at pose cadence, so the next
    // session state publish carries it to late joiners. A takeover
    // host runs this same block, so no special case is needed.
    if (view.transport()?.isHost) view.syncHostMatch();
    const f = player.frame();
    view.transport()?.setUserValue(POSE_KEY, {
      x: f.pos.x,
      y: f.pos.y,
      z: f.pos.z,
      yaw: f.yaw,
      pitch: f.pitch,
      crouch: f.crouch,
      sprint: f.sprint,
      dead: player.dead,
      sanity: f.sanity,
      stamina: f.stamina,
      flashlightOn: f.flashlightOn,
      // The device actually in this investigator's hand.
      carryingTool: view.carryingTool(),
      // Carrier claim (wave 55): publish the objective item kind only
      // while this machine's objectives system records us as carrier,
      // so a future host can adopt it after a takeover.
      carryingItem:
        view.carrierId() === view.selfId()
          ? (view.itemKind() ?? view.objectiveKind())
          : null,
    });
  }
}

/**
 * Safety net: a player who falls out of the world is put back on the floor.
 *
 * @param view the host state and rescue sink
 */
export function rescueFallenPlayer(view: PosePublishView): void {
  const player = view.player();
  const spawn = view.spawnPoint();
  if (!player || !spawn) return;
  const p = player.position;
  // Compare against the building floor, not the spawn, so a player who walks
  // out of the house is also rescued.
  const floor = view.floorY() ?? 0;
  if (p.y < floor - 1.2 || p.y < spawn.y - 3) view.rescuePlayer();
}
