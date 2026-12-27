/**
 * The carried-tool interactions, moved out of main.ts.
 *
 * The host hands in a view of the state each action touches (the equipment
 * system, the objective pickup, the doors and their interaction, the session
 * and transport sinks, the interface toast and the local sound slot) so this
 * module owns the slot selection, the wheel delegation, the pickup guard, the
 * door toggle broadcast and the tool-use reading flow, and needs nothing back
 * from main.ts.
 */

import type { Vec3, WorldEvent } from '../core/types';
import type { DoorDef } from './data/schema';
import type { EquipmentContext } from './equipment/types';
import type { NetMessage } from '../net/protocol';
import { t } from './text';

/** The reading a tool can produce, as the carried-tool flow consumes it. */
export interface CarriedToolReading {
  evidence: string;
  tool: string;
  value: number | string;
  label: string;
  negative?: boolean;
  unreliable?: boolean;
}

/** The equipment slice the carried actions read and drive. */
export interface CarriedToolsEquipment {
  readonly inventory: readonly string[];
  readonly carrying: string | null;
  equip(id: string): void;
  cycleSelection(steps: number): void;
  use(tool: string, ctx: EquipmentContext): CarriedToolReading | null;
}

/** The objective slice the pickup action reads. */
export interface CarriedToolsObjectives {
  readonly carrierId: string | null;
  tryPickup(playerId: string, pos: Vec3): boolean;
}

/** The local player fields the pickup and door actions read. */
export interface CarriedToolsPlayer {
  readonly position: Vec3;
  readonly yaw: number;
}

/** The transport slice the evidence broadcast uses. */
export interface CarriedToolsTransport {
  send(target: string, msg: NetMessage): void;
}

/** The host state and sinks the carried-tool actions read or write. */
export interface CarriedToolsView {
  /** The local equipment system, when the contract is running. */
  equipment(): CarriedToolsEquipment | null | undefined;
  /** The objective system carrying the item, when there is one. */
  objectives(): CarriedToolsObjectives | null | undefined;
  /** The local player, when the night is running. */
  player(): CarriedToolsPlayer | null | undefined;
  /** The local investigator's id. */
  selfId(): string;
  /** The carry claims, keyed by player id. */
  carrying(): Map<string, string>;
  /** The doors in the building. */
  doors(): readonly DoorDef[];
  /** The door the player is looking at, or null. */
  nearestDoor(doors: readonly DoorDef[], pos: Vec3, yaw: number): DoorDef | null;
  /** Flip the door's destination; returns its new open state. */
  toggleDoor(door: DoorDef): boolean;
  /** Publish a world event to the room. */
  emit(event: WorldEvent): void;
  /** True when the journal knows this evidence id. */
  evidenceKnown(evidence: string): boolean;
  /** The equipment context for the tool use. */
  equipmentContext(): EquipmentContext;
  /** The room transport, when connected. */
  transport(): CarriedToolsTransport | null | undefined;
  /** Record a reading in the local journal. */
  recordEvidence(
    evidence: string,
    tool: string,
    value: number | string,
    playerId: string,
    unreliable?: boolean,
  ): void;
  /** Show a short line to the player. */
  toast(message: string): void;
  /** The local sound the investigator made for themselves. */
  setLocalSound(kind: string): void;
}

/** Equip the tool in loadout slot `index` (Digit1..Digit0). */
export function selectToolSlot(view: CarriedToolsView, index: number): void {
  const equipment = view.equipment();
  const tool = equipment?.inventory[index];
  if (tool) equipment?.equip(tool);
}

/** Walk the loadout wheel by `steps` (−1 up, 1 down), wrapping at the ends. */
export function cycleToolSlot(view: CarriedToolsView, steps: number): void {
  view.equipment()?.cycleSelection(steps);
}

/** Try to take the objective item; true when it was picked up. */
export function pickupObjective(view: CarriedToolsView): boolean {
  const objectives = view.objectives();
  if (!objectives || objectives.carrierId !== null) return false;
  if (!objectives.tryPickup(view.selfId(), view.player()!.position)) return false;
  view.toast(t('toast.pickedUpObjective'));
  view.carrying().set(view.selfId(), 'objective');
  return true;
}

/** Toggle the door under the crosshair; true when one was toggled. */
export function toggleDoorUnderCrosshair(view: CarriedToolsView): boolean {
  const player = view.player()!;
  const door = view.nearestDoor(view.doors(), player.position, player.yaw);
  if (!door) return false;
  // Doors are cosmetic (no colliders, no gameplay state rides them), so the
  // toggle needs no host validation: it swings locally through swingDoor's
  // claim and plays the ghost door event shape on THIS machine only — a
  // client emit never reaches the wire (session.emit is host-published),
  // so other machines see this door only through the host's door state.
  const open = view.toggleDoor(door);
  view.emit({
    kind: 'door',
    pos: door.pos,
    id: door.id,
    data: { open, playerId: view.selfId() },
  });
  return true;
}

/** Use the carried tool, play its local sound, and broadcast/record a reading. */
export function useCarriedTool(view: CarriedToolsView): void {
  const eq = view.equipment();
  if (!eq || !eq.carrying) return;
  const reading = eq.use(eq.carrying, view.equipmentContext());
  // The sound of the tool in the investigator's own hands. The director
  // plays it: nothing else ever told the audio that a tool was used.
  view.setLocalSound('tool:' + eq.carrying);
  if (reading) {
    // Only a reading the journal knows about is evidence. The medication
    // says what it did and the camera says what it saw, but neither is a
    // reading on the board: a reading the board does not know would rule
    // every ghost in the roster out.
    const known = view.evidenceKnown(reading.evidence);
    if (known && !reading.negative) {
      // The broadcast reaches every other player; the finder records it
      // locally because a broadcast never echoes back to its sender.
      view.transport()?.send('all', {
        t: 'evidence',
        id: reading.evidence,
        tool: reading.tool,
        value: reading.value,
        unreliable: reading.unreliable,
      });
      view.recordEvidence(
        reading.evidence,
        reading.tool,
        reading.value,
        view.selfId(),
        reading.unreliable,
      );
      view.toast(reading.label);
    } else if (!known && reading.label) {
      // Something the tool said that is not a reading. The investigator
      // still hears it: a pill that does nothing has to say so.
      view.toast(reading.label);
    }
  }
}
