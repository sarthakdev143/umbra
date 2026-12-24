/**
 * The crosshair cluster: the key prompt under the crosshair, the tool read-out
 * beside it, and the HUD model the frame publishes each tick.
 *
 * The host hands in a view: live reads of the player, level doors, equipment
 * and objectives, the journal and evidence tables, and the HUD sink. This
 * module owns only the prompt precedence, the read-out wording and the model
 * shape, and needs nothing back from main.ts. The HUD prompt mirrors the
 * action dispatch's pickup > door > tool order, except the torch, which is
 * switched with F and therefore named first.
 */

import type { JournalEntry, Vec3 } from '../core/types';
import type { HudModel } from '../ui/ui';
import type { DoorDef } from './data/schema';
import { getTool } from './data/equipment';
import { usefulEvidence, type DeducibleGhost } from './deduction';
import { doorTargetOpen, nearestDoorAt } from './level/doors';
import { t } from './text';

/** The local player fields the HUD model and prompt read. */
export interface CrosshairPlayer {
  position: Vec3;
  yaw: number;
  sanity: number;
  stamina: number;
  batteryPercent: number;
  battery: number;
  flashlightOn: boolean;
}

/** The slice of the equipment system the crosshair reads. */
export interface CrosshairEquipment {
  readonly carrying: string | null;
  readonly inventory: readonly string[];
  readout(): { label: string; value: string } | null;
}

/** The slice of the objective system the prompt and HUD sub-line read. */
export interface CrosshairObjectives {
  readonly carrierId: string | null;
  readonly item: {
    pos: Vec3;
    carried: boolean;
    destroyed: boolean;
  } | null;
}

/** The HUD sink the model is handed to. */
export interface CrosshairUi {
  updateHud(model: HudModel): void;
}

/** The host state the crosshair cluster reads, by live callback. */
export interface CrosshairView {
  player(): CrosshairPlayer | null | undefined;
  /** The doors of the level in play, or null when no level is loaded. */
  doors(): readonly DoorDef[] | null | undefined;
  equipment(): CrosshairEquipment | null | undefined;
  objectives(): CrosshairObjectives | null | undefined;
  objective(): string;
  toolCatalogue(): readonly { id: string; name: string }[];
  journalEntries(): readonly JournalEntry[];
  ghostRoster(): readonly DeducibleGhost[];
  evidenceDefs(): readonly { id: string; name: string }[];
  ui(): CrosshairUi | null | undefined;
}

/**
 * The line under the crosshair that says what a key does.
 *
 * The torch is not used with the use key — it is switched with F — so the
 * prompt says what the key actually does, and it names the tool the way the
 * shop does rather than by its id.
 */
export function usePrompt(view: CrosshairView): string | null {
  const carrying = view.equipment()?.carrying;
  if (carrying === 'flashlight') {
    const on = view.player()?.flashlightOn ?? false;
    return '<kbd>F</kbd> ' + t(on ? 'hud.prompt.torchAway' : 'hud.prompt.torchOn');
  }
  // A door under the crosshair is the E press (when no pickup is in
  // reach — pickup range is 1.6 m, the objective system's own).
  const player = view.player();
  const doors = view.doors();
  if (player && doors) {
    const objectives = view.objectives();
    const item = objectives?.item;
    const pickupInReach =
      item &&
      !item.carried &&
      !item.destroyed &&
      objectives?.carrierId === null &&
      Math.hypot(item.pos.x - player.position.x, item.pos.z - player.position.z) <= 1.6;
    if (!pickupInReach) {
      const door = nearestDoorAt(doors, player.position, player.yaw);
      if (door) {
        return (
          '<kbd>E</kbd> ' +
          t(doorTargetOpen(door) ? 'hud.prompt.doorClose' : 'hud.prompt.doorOpen')
        );
      }
    }
  }
  if (!carrying) return null;
  const tool = view.toolCatalogue().find((entry) => entry.id === carrying);
  const name = tool?.name ?? carrying;
  return '<kbd>E</kbd> ' + t('hud.prompt.use', { name: name.toLowerCase() });
}

/**
 * The read-out under the crosshair.
 *
 * The flashlight's said how much the battery held, which is not how much was
 * left in it, and the meter beside it is a percentage of a number the player
 * never sees. It says the seconds that are actually left.
 */
export function flashlightReadout(
  view: CrosshairView,
): { label: string; value: string } | null {
  const equipment = view.equipment();
  const readout = equipment?.readout() ?? null;
  if (!readout || equipment?.carrying !== 'flashlight') return readout;
  // The seconds the torch has left are the read-out's own sub line: the HUD
  // counts them down from batterySeconds, so the value says what is in hand.
  return { label: readout.label, value: t('hud.readout.inHand') };
}

export function updateHud(view: CrosshairView): void {
  const p = view.player();
  if (!p) return;
  const readout = flashlightReadout(view);
  const journal = view.journalEntries();
  const evidenceDefs = view.evidenceDefs();
  const found = new Set(journal.map((e) => e.evidence));
  // What to look for next: the readings that would rule the most ghosts out.
  // The board works it out, and the panel in the corner says the same thing.
  const next = usefulEvidence(view.ghostRoster(), journal)
    .slice(0, 3)
    .map((id) => evidenceDefs.find((e) => e.id === id)?.name ?? id);
  const objectives = view.objectives();
  const equipment = view.equipment();
  view.ui()?.updateHud({
    sanity: p.sanity,
    stamina: p.stamina,
    battery: p.batteryPercent,
    objective: view.objective(),
    objectiveSub: objectives?.carrierId
      ? t('hud.objective.carrying')
      : objectives?.item
        ? t('hud.objective.hidden')
        : t('hud.objective.identify'),
    readout: readout ? { label: readout.label, value: readout.value } : null,
    prompt: usePrompt(view),
    hotbar: (equipment?.inventory ?? []).map((id) => {
      // The glyph used to be the first two letters of the tool id, which put
      // "CA" on the belt for both the video camera and the candle and told
      // a new player nothing. The catalogue knows the real glyph and the
      // real name.
      const tool = getTool(id);
      return {
        glyph: tool?.glyph ?? id.slice(0, 2).toUpperCase(),
        active: id === equipment?.carrying,
        title: tool?.name ?? id,
      };
    }),
    evidence: evidenceDefs.map((e) => ({
      id: e.id,
      name: e.name,
      found: found.has(e.id),
    })),
    damage: p.sanity < 25 ? (25 - p.sanity) / 25 : 0,
    // How long the torch has left, and what to go looking for.
    batterySeconds: p.battery ?? 0,
    evidenceNext: next,
    // The newest team finding, so the corner panel can name it instead of
    // showing the whole checklist (the Tab board keeps the full list).
    lastFinding: (() => {
      const last = journal[journal.length - 1];
      if (!last) return null;
      return {
        id: last.evidence,
        name: evidenceDefs.find((e) => e.id === last.evidence)?.name ?? last.evidence,
      };
    })(),
  });
}
