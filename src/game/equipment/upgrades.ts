/**
 * Upgrade effects, resolved into the numbers the equipment system plays with.
 *
 * The economy module owns the catalogue (src/game/economy/upgrades.ts): every
 * tool has a five level track, and every level grants increments of the effect
 * kinds listed there - a battery capacity in seconds, a drain rate per second,
 * a signal bonus, a radius in metres. This module turns those increments into
 * the concrete numbers the equipment system actually uses, and publishes them
 * so the HUD and the shop can show what a tool is worth.
 *
 * Two shapes come out of here:
 *   - upgradeValues(levels) - what the player's upgrades are worth, per tool
 *     and effect kind: { 'flashlight.batteryCapacity': 150 }.
 *   - applyUpgrades(levels) - the resolved behaviour of every tool, base value
 *     plus upgrades: { 'flashlight.batteryCapacity': 250 }.
 *
 * Nothing here is random and nothing here mutates game state: the catalogue is
 * data, this file is the bridge from data to numbers.
 */

import { CONFIG } from '../../core/config.ts';
import {
  UPGRADE_CATALOGUE,
  effectTotals,
  maxUpgradeLevel,
} from '../economy/upgrades.ts';
import type { UpgradeEffectKind } from '../economy/upgrades.ts';

/** The player's upgrade levels, keyed by tool id. */
export type UpgradeLevels = Record<string, number>;

/**
 * Every stat an upgrade can move. The names are the catalogue's effect kinds,
 * so a granted value and a resolved value can be compared directly.
 */
export interface ToolStats extends Record<UpgradeEffectKind, number> {
  /** Seconds of runtime on a full battery. */
  batteryCapacity: number;
  /** Battery drain, per second. */
  drainRate: number;
  /** Added to the raw signal before the read thresholds are applied (0..1). */
  readSensitivity: number;
  /** Extra chance of a reply per response window (0..1). */
  responseRate: number;
  /** Detection range, in metres. */
  range: number;
  /** Extra temperature span, in degrees Celsius. */
  readPrecision: number;
  /** Salt laid down per pile, in kilograms. */
  saltAmount: number;
  /** Burn time, in seconds. */
  burnDuration: number;
  /** Burn radius, in metres. */
  burnArea: number;
  /** Crucifix protection radius, in metres. */
  protectionRadius: number;
  /** Sanity restored, in percentage points. */
  sanityRestore: number;
  /** D.O.T.S. projection range, in metres. */
  projectionRange: number;
  /** UV reveal radius, in metres. */
  revealRadius: number;
  /** Photo resolution, in percent. */
  photoQuality: number;
  /** Extra chance the ghost writes in the book per interaction (0..1). */
  writeRate: number;
}

/** The name of one resolved stat. */
export type ToolStatName = UpgradeEffectKind;

/**
 * The stats every tool measures.
 *
 * The shop may only sell an upgrade that moves one of these: a number the
 * tool never reads is a number the player paid for and did not get. This
 * table is the one answer to what a tool measures, so the shop's catalogue
 * and the equipment cannot drift apart - catalogueMismatches() below is the
 * check that they have not.
 */
export const TOOL_STATS = {
  flashlight: ['batteryCapacity', 'drainRate'],
  emf: ['readSensitivity'],
  spiritbox: ['responseRate', 'range'],
  thermometer: ['readPrecision', 'range'],
  salt: ['saltAmount'],
  uv: ['revealRadius'],
  camera: ['batteryCapacity', 'drainRate', 'photoQuality'],
  dots: ['projectionRange'],
  candle: ['burnDuration'],
  crucifix: ['protectionRadius'],
  smudge: ['burnDuration', 'burnArea'],
  pills: ['sanityRestore'],
  book: ['writeRate'],
} as const satisfies Record<string, readonly ToolStatName[]>;

/** A tool that measures stats. */
export type ToolWithStats = keyof typeof TOOL_STATS;

/** The stats one tool measures. */
export type ToolStatOf<T extends ToolWithStats> = (typeof TOOL_STATS)[T][number];

/* ------------------------------------------------------------ what is where */

/**
 * A few of the catalogue's effects reach into modules this one does not own.
 * They are listed here so the numbers are not mistaken for dead data:
 *
 *   - batteryCapacity / drainRate (flashlight): the torch's live battery and
 *     the light dimming live in src/game/player/controller.ts. This module
 *     publishes the resolved capacity and drain rate so that layer can use
 *     them; the camera battery is owned by the equipment system itself.
 *   - range (spirit box, thermometer) and projectionRange (D.O.T.S.): the
 *     ghost evidence layer (src/game/ghosts/evidence.ts) publishes the
 *     ghost's field over a fixed range, and it also decides whether a ghost
 *     that hides from the spirit box can be heard at all. The tool measures
 *     the field over its own reach, so the upgrade widens what the tool can
 *     hear; whether the ghost leaves that evidence at all is answered by
 *     the caller (EquipmentContext.ghostEvidence).
 *   - writeRate (book): the catalogue describes the extra chance the *ghost*
 *     writes in the book. The ghost owns that chance, so this module applies
 *     the player side of it: the book picks the writing up more easily.
 *   - burnArea (smudge): the radius a burning smudge drives the ghost out of
 *     is applied by the ghost layer. The equipment layer owns the burn
 *     duration and publishes the upgraded radius for that layer.
 *   - readPrecision (thermometer): the catalogue calls this finer reading
 *     granularity. It is applied as extra degrees of drop at full proximity,
 *     which is what makes the thermometer react from further away.
 */

/* ------------------------------------------------------------------- bases */

/**
 * How far each tool reaches, before any upgrade is bought.
 *
 * The spirit box answers within five metres of the box (S12 in
 * docs/reference/mechanics.md), so five metres is the reach it starts from.
 * The ghost's own voice carries a little further than that, which
 * PUBLISHED_RANGE below records; the upgrade track widens the box's reach
 * past it.
 */
export const BASE_RANGE = {
  /** The EMF field falls off over this distance, in metres. */
  emf: 14,
  /** How far the spirit box hears the ghost, in metres. */
  spiritbox: 5,
  /** How far the ghost's cold reaches, in metres. */
  thermometer: 9,
  /** How far the UV light reaches, in metres. */
  uv: 3.2,
  /** How far the projector resolves the ghost, in metres. */
  dots: 5,
  /** How far the camera can frame the ghost, in metres. */
  camera: 11,
} as const;

/**
 * The ranges the ghost publishes its fields over.
 *
 * Mirrors src/game/ghosts/evidence.ts. A published field is zero both when
 * the ghost is too far and when the ghost leaves no such evidence at all,
 * and only the distance tells the two apart. A tool that reaches past the
 * published range needs that distance to tell a far ghost from a ghost that
 * leaves no such evidence.
 */
export const PUBLISHED_RANGE: Readonly<Record<string, number>> = {
  /** The spirit box's field, in metres. */
  spiritbox: 6,
  /** The freezing field, in metres. */
  freezing: 9,
};

/** Kilograms of salt in one pile before any upgrade. */
export const SALT_BASE_AMOUNT = 0.5;
/** Seconds of runtime in a camera battery before any upgrade. */
export const CAMERA_BASE_CAPACITY = 300;
/** Seconds a candle burns before any upgrade. */
export const CANDLE_BASE_BURN = 180;
/** Metres a crucifix protects before any upgrade (the real game: about 4 m). */
export const CRUCIFIX_BASE_RADIUS = 4;
/** Seconds a smudge burns before any upgrade (the tool description says 60 s). */
export const SMUDGE_BASE_BURN = 60;
/** Metres a burning smudge drives the ghost out of before any upgrade. */
export const SMUDGE_BASE_AREA = 3;
/** Sanity points a pill restores before any upgrade (30-40 % in the real game). */
export const PILLS_BASE_RESTORE = 30;

/**
 * The behaviour of every tool before any upgrade is bought. Only the stats a
 * tool actually uses are listed; the rest stay at zero.
 */
const BASE: Readonly<Record<string, Readonly<Partial<ToolStats>>>> = {
  flashlight: {
    batteryCapacity: CONFIG.flashlight.batteryMax,
    drainRate: CONFIG.flashlight.drainPerSec,
  },
  emf: { readSensitivity: 0 },
  spiritbox: { responseRate: 0, range: BASE_RANGE.spiritbox },
  thermometer: { readPrecision: 0, range: BASE_RANGE.thermometer },
  salt: { saltAmount: SALT_BASE_AMOUNT },
  uv: { revealRadius: BASE_RANGE.uv },
  camera: {
    batteryCapacity: CAMERA_BASE_CAPACITY,
    drainRate: 1,
    photoQuality: 0,
  },
  dots: { projectionRange: BASE_RANGE.dots },
  candle: { burnDuration: CANDLE_BASE_BURN },
  crucifix: { protectionRadius: CRUCIFIX_BASE_RADIUS },
  smudge: { burnDuration: SMUDGE_BASE_BURN, burnArea: SMUDGE_BASE_AREA },
  pills: { sanityRestore: PILLS_BASE_RESTORE },
  book: { writeRate: 0 },
};

/** The effect kinds each tool's track can grant, taken from the catalogue. */
const TRACK_KINDS: ReadonlyMap<string, readonly UpgradeEffectKind[]> = (() => {
  const map = new Map<string, UpgradeEffectKind[]>();
  for (const def of UPGRADE_CATALOGUE) {
    const list = map.get(def.tool) ?? [];
    for (const effect of def.effects) {
      if (!list.includes(effect.kind)) list.push(effect.kind);
    }
    map.set(def.tool, list);
  }
  return map;
})();

/* ------------------------------------------------------------------ levels */

/**
 * The upgrade level of one tool, clamped to its track: a level above the track
 * is the last level, a level below zero is none.
 */
export function levelOf(levels: UpgradeLevels, toolId: string): number {
  const max = maxUpgradeLevel(toolId);
  if (max <= 0) return 0;
  const raw = levels[toolId];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(max, Math.floor(raw)));
}

/* -------------------------------------------------------------- the values */

/**
 * What the player's upgrades are worth, per tool and effect kind.
 *
 * Keyed '<toolId>.<effectKind>', e.g. 'flashlight.batteryCapacity' -> 150.
 * A tool that has not been upgraded is worth 0 for every kind it can upgrade.
 */
export function upgradeValues(levels: UpgradeLevels): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [toolId, kinds] of TRACK_KINDS) {
    const totals = effectTotals(toolId, levelOf(levels, toolId));
    for (const kind of kinds) out[toolId + '.' + kind] = totals[kind];
  }
  return out;
}

/**
 * The resolved behaviour of every tool: the base value plus the upgrades.
 *
 * Keyed '<toolId>.<stat>', e.g. 'flashlight.batteryCapacity' -> 250. Battery
 * tools also get '<toolId>.runtime': the seconds the tool lasts on a full
 * charge, which is capacity divided by drain rate.
 */
export function applyUpgrades(levels: UpgradeLevels): Record<string, number> {
  const out: Record<string, number> = {};
  // The stats come from TOOL_STATS, not from the base table: a stat the tool
  // measures is resolved even when the base table has no value for it, and
  // the check below says so if that ever happens.
  for (const toolId of Object.keys(TOOL_STATS) as ToolWithStats[]) {
    const base = BASE[toolId];
    const totals = effectTotals(toolId, levelOf(levels, toolId));
    for (const name of TOOL_STATS[toolId]) {
      out[toolId + '.' + name] = (base[name] ?? 0) + totals[name];
    }
    const capacity = out[toolId + '.batteryCapacity'];
    const drain = out[toolId + '.drainRate'] ?? 0;
    if (capacity !== undefined && drain > 0)
      out[toolId + '.runtime'] = capacity / drain;
  }
  return out;
}

/* ------------------------------------------------------- the two catalogues */

/**
 * A stat the shop sells that the equipment does not measure, or a stat the
 * equipment measures that the shop never sells.
 */
export interface CatalogueMismatch {
  /** The tool the disagreement is about. */
  readonly tool: string;
  /** The stat the two disagree about. */
  readonly stat: string;
  /** What the disagreement is. */
  readonly problem: string;
}

/**
 * The stats a tool measures that the shop does not sell.
 *
 * They are the tool's own: the camera's battery drain is the camera's own
 * business, and the torch's battery lives in the player controller. Every
 * other stat a tool measures has a track behind it.
 */
const BASE_ONLY_STATS: Readonly<Record<string, readonly ToolStatName[]>> = {
  camera: ['drainRate'],
};

/**
 * Where the shop's catalogue and the equipment's stats disagree.
 *
 * The shop's catalogue (src/game/economy/upgrades.ts) sells the levels and
 * what each level grants; this module owns what the tools measure. A tool
 * whose upgrade is in one and not the other sells the player a number that
 * changes nothing, so the two are compared here and the result is asserted
 * by tools/inspect-tier.ts.
 *
 * Empty when they agree.
 */
export function catalogueMismatches(): readonly CatalogueMismatch[] {
  const problems: CatalogueMismatch[] = [];

  // Everything the shop sells has to be something the tool reads.
  for (const [tool, kinds] of TRACK_KINDS) {
    const measured: readonly ToolStatName[] = TOOL_STATS[tool as ToolWithStats] ?? [];
    for (const kind of kinds) {
      if (measured.includes(kind)) continue;
      problems.push({
        tool,
        stat: kind,
        problem: 'the shop sells it, but the tool never reads it',
      });
    }
  }

  // And everything the tool reads has to be something the shop sells, or a
  // stat of the tool's own with a named owner.
  for (const tool of Object.keys(TOOL_STATS) as ToolWithStats[]) {
    const kinds = TRACK_KINDS.get(tool) ?? [];
    const baseOnly = BASE_ONLY_STATS[tool] ?? [];
    const base = BASE[tool] ?? {};
    for (const stat of TOOL_STATS[tool]) {
      if (!kinds.includes(stat) && !baseOnly.includes(stat)) {
        problems.push({
          tool,
          stat,
          problem: 'the tool measures it, but the shop never sells it',
        });
      }
      if (base[stat] === undefined) {
        problems.push({
          tool,
          stat,
          problem: 'the tool measures it, but it has no base value',
        });
      }
    }
  }

  return problems;
}
