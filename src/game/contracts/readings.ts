/**
 * The readings a ghost leaves, and whether this building can produce them.
 *
 * A ghost has two kinds of evidence. The first kind is read off an
 * instrument - EMF, the spirit box, the thermometer, the UV light, the
 * projector, the book, the camera - and every one of those is a tool in the
 * game. The second kind is a tell the investigators witness: the salt the
 * ghost walked over, the flame it put out, the smoke it blundered into, the
 * doll it dragged around, the light it flickered. The host turns a witnessed
 * tell into a journal entry and credits it to the tool that could have shown
 * it.
 *
 * One reading is not free: the ghost orb has to be pushed. The ghost nudges
 * a ball that is already lying in the building, and the camera only sees an
 * orb on the feed when the ghost is near one. So a building with no ball in
 * it cannot produce the ghost orb reading at all, and every ghost whose
 * signature includes the orb cannot be identified there. The contract
 * generator has to know that before it promises an identify contract.
 */

import type { EvidenceId, ToolId } from '../../core/types.js';
import { GHOST_ROSTER } from '../data/ghosts.js';
import { getEvidence } from '../data/evidence.js';
import { TOOL_DEFS } from '../data/equipment.js';
import type { GhostDef } from '../data/schema.js';
import { consistentGhosts, identifyingEvidence } from '../deduction.js';
import type { LevelData } from '../level/types.js';

/** The prop kinds a ghost orb can be. */
const ORB_KINDS = ['ball', 'ghost_orb', 'orb'];

/**
 * The readings that name a ghost on the board.
 *
 * The deduction layer owns that rule, so the contract reads it from there
 * rather than keeping a copy of it.
 *
 * The first three readings of a ghost name it - that is the rule - but for
 * two ghosts in the roster they are not enough on their own. The board keeps
 * every ghost that has all the readings, so a ghost whose own list also
 * carries the readings of another ghost stays in the running: the Hantu and
 * the Onryo are both named 'ball' plus two others, and The Mimic leaves all
 * three of those as well. Those two are only named once the reading that
 * tells them apart is in as well: the salt the Hantu disturbs, the flame the
 * Onryo puts out. So the contract carries the readings that really name its
 * ghost, and says so when that is more than three.
 */
export function identifyingReadings(def: GhostDef): EvidenceId[] {
  const base = identifyingEvidence(def);
  const others = (readings: EvidenceId[]): number =>
    consistentGhosts(GHOST_ROSTER, readings).filter(
      (candidate) => candidate.id !== def.id,
    ).length;

  if (others(base) === 0) return base;

  const readings = base.slice();
  for (const reading of def.evidence.slice(base.length)) {
    readings.push(reading);
    if (others(readings) === 0) return readings;
  }
  return readings;
}

/**
 * True when a ghost needs more than its first three readings to be named.
 */
export function needsExtraReading(def: GhostDef): boolean {
  return identifyingReadings(def).length > identifyingEvidence(def).length;
}

/**
 * The tool that reports a reading, or null when no tool in the game does.
 */
export function toolForReading(reading: EvidenceId): ToolId | null {
  const evidence = getEvidence(reading);
  if (!evidence) return null;
  const tool = TOOL_DEFS.find((entry) => entry.id === evidence.tool);
  return tool ? tool.id : null;
}

/**
 * The tools a set of readings needs, in the order they first appear.
 */
export function toolsForReadings(readings: readonly EvidenceId[]): ToolId[] {
  const out: ToolId[] = [];
  for (const reading of readings) {
    const tool = toolForReading(reading);
    if (tool && !out.includes(tool)) out.push(tool);
  }
  return out;
}

/**
 * Why this building cannot produce this reading, or null when it can.
 *
 * The only reading that depends on the building is the ghost orb: the ghost
 * pushes a ball that is already there, so a building with no ball in it can
 * never show an orb on the camera feed.
 */
export function readingObstacle(level: LevelData, reading: EvidenceId): string | null {
  const tool = toolForReading(reading);
  if (!tool) return 'no tool in the game reports ' + reading;
  if (reading === 'ball') {
    const orb = level.props.some((prop) => ORB_KINDS.includes(prop.kind));
    if (!orb) return 'the building has no ghost orb to push';
  }
  return null;
}

/**
 * The readings this building can actually produce for this ghost.
 */
export function obtainableReadings(
  level: LevelData,
  readings: readonly EvidenceId[],
): EvidenceId[] {
  return readings.filter((reading) => readingObstacle(level, reading) === null);
}

/**
 * The readings this building cannot produce, with the reason for each.
 */
export function readingObstacles(
  level: LevelData,
  readings: readonly EvidenceId[],
): { reading: EvidenceId; reason: string }[] {
  const out: { reading: EvidenceId; reason: string }[] = [];
  for (const reading of readings) {
    const reason = readingObstacle(level, reading);
    if (reason) out.push({ reading, reason });
  }
  return out;
}
