/**
 * The equipment beat, moved out of frame().
 *
 * The host hands in a view of the state each read touches (the local
 * investigator and carrying mirror, the camera and phase, the equipment
 * system with its context view, the transport host gate and sink, and the
 * board and toast sinks), so this module owns the per-frame ordering, the
 * held-tool sync trigger, the crucifix spent report and the host ghost
 * reading drain, and needs nothing back from main.ts.
 *
 * The ordering inside the beat is part of the contract:
 * - the player's carrying mirror is written before the held-tool sync and the
 *   equipment tick, so the mounted tool and the published frame agree;
 * - the held tool follows the carried tool and the phase each frame;
 * - the equipment tick runs before the crucifix report and the ghost reading
 *   drain, so a crucifix that burned down or a tell the ghost left in this
 *   tick is reported in the same beat;
 * - only the host drains ghost readings, because only the host simulates the
 *   ghost.
 */

import type { Camera, Scene } from 'three';
import type { Phase } from '../core/types';
import { equipmentContext, type EquipmentContextView } from './equipment-context';
import { setUvDecalsLit } from './evidence-decals';
import { syncHeldTool } from './held-tool';

/** The local investigator slice the equipment beat reads and mirrors into. */
export interface EquipmentBeatPlayer {
  carrying: string | null;
  yaw: number;
  pitch: number;
  crouch: boolean;
  speed: number;
  dead: boolean;
  flashlightOn?: boolean;
}

/** A reading the ghost itself left, waiting to be put on the board. */
export interface EquipmentGhostReading {
  evidence: string;
  tool: string;
  value: number;
  label: string;
  /** True when the tier made the reading lie. */
  unreliable?: boolean;
}

/** The equipment slice the beat ticks, reports the crucifix from and drains. */
export interface EquipmentBeatSystem {
  readonly carrying: string | null;
  readonly holderPosition?: { x: number; y: number; z: number } | null;
  tick(dt: number, ctx: unknown): void;
  takeGhostReading?: () => EquipmentGhostReading | null;
}

/** The transport slice the crucifix report writes through and the host gate reads. */
export interface EquipmentBeatTransport {
  readonly isHost: boolean;
  send(
    target: 'all',
    msg: { t: 'act'; kind: 'crucifix'; payload: { down: true } },
  ): void;
}

/** The host state the equipment beat reads or calls. */
export interface EquipmentBeatView {
  /** The local investigator, when one is built. */
  player(): EquipmentBeatPlayer | null | undefined;
  /** The render camera the held tool mounts to. */
  camera(): Camera | null | undefined;
  /** The scene UV-print decals grade against (optional: fakes omit it). */
  scene?(): Scene | null | undefined;
  /** The current game phase. */
  phase(): Phase;
  /** The local equipment system, when one is built. */
  equipment(): EquipmentBeatSystem | null | undefined;
  /** The host state the equipment context reads. */
  equipmentContextView(): EquipmentContextView;
  /** The room transport, when connected. */
  transport(): EquipmentBeatTransport | null | undefined;
  /** This machine's own player id. */
  selfId(): string;
  /** Put a ghost reading on the shared board. */
  recordEvidence(
    evidence: string,
    tool: string,
    value: number,
    playerId: string,
    unreliable?: boolean,
  ): void;
  /** Tell the player what the ghost left behind. */
  toast(text: string): void;
}

/** Whether this machine's raised crucifix was up at the last report. */
let crucifixUp = false;

/**
 * A new contract is a new investigator: no crucifix is raised yet.
 *
 * The spent report remembers the previous edge, so it has to be cleared when
 * enterMatch builds fresh equipment, or the first frame of the new contract
 * would look like a crucifix that was just put away.
 */
export function resetCrucifixSpent(): void {
  crucifixUp = false;
}

/**
 * Tell the host when this machine's crucifix is spent.
 *
 * The local crucifix burns down when the ghost comes within reach of it, and
 * the holder is left with nothing. The host holds the raised crucifixes of
 * the whole team, so the host has to hear about it: otherwise it goes on
 * protecting a spot nobody is holding, and the ghost is held off by a tool
 * that was put away minutes ago.
 */
function reportCrucifixSpent(view: EquipmentBeatView): void {
  const up = view.equipment()?.holderPosition != null;
  if (up === crucifixUp) return;
  crucifixUp = up;
  if (up) return;
  if (view.transport()?.isHost) return;
  view.transport()?.send('all', {
    t: 'act',
    kind: 'crucifix',
    payload: { down: true },
  });
}

/**
 * Run the equipment beat for one frame.
 *
 * Equipment keeps running so the EMF needle and the thermometer stay live.
 * The frame other players receive says what this one is holding, so a ghost
 * can react to the tools in their hands.
 *
 * @param view the host state and sinks
 * @param dt frame time in seconds
 */
export function updateEquipmentBeat(view: EquipmentBeatView, dt: number): void {
  const player = view.player();
  const equipment = view.equipment();
  if (player && equipment) player.carrying = equipment.carrying;

  syncHeldTool(
    {
      camera: view.camera(),
      phase: view.phase(),
      carrying: equipment?.carrying ?? null,
      player: player ?? null,
    },
    dt,
  );

  // UV prints glow only while the UV light is in hand; the decal module
  // remembers the state so prints spawned later grade at spawn too.
  setUvDecalsLit(view.scene?.(), equipment?.carrying === 'uv');

  equipment?.tick(dt, equipmentContext(view.equipmentContextView()));

  // The crucifix burns down near the ghost, and the host holds the raised
  // crucifixes of the whole team: the host has to be told when this one is
  // spent.
  reportCrucifixSpent(view);

  // A tell the ghost left itself: the salt it scattered, the flame it put
  // out. The host is the only machine that simulates the ghost, so it is
  // the only one that can see them happen.
  if (view.transport()?.isHost) {
    const reading = equipment?.takeGhostReading?.();
    if (reading) {
      view.recordEvidence(
        reading.evidence,
        reading.tool,
        reading.value,
        view.selfId(),
        reading.unreliable,
      );
      view.toast(reading.label);
    }
  }
}
