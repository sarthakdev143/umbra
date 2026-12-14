/**
 * Upgrade catalogue.
 *
 * Umbra's progression layer: every tool has an upgrade track of five levels. Each
 * level costs more than the last and grants a concrete effect that the rest of the
 * game can read as a number - the effects live in data, not in gameplay code, so the
 * equipment system, the ghost AI and the HUD can all ask "how much battery does this
 * flashlight have at level 3?" and get an answer.
 *
 * Cost model: the base cost of a track is derived from the tool's real shop price
 * (TOOL_DEFS), so a $65 D.O.T.S. projector is a bigger investment than a $15 candle.
 * The real game has no upgrade system; the tracks below are the clone's own.
 *
 * Effect semantics:
 *   - `effects` on an entry are the INCREMENTS granted by taking that level.
 *   - `totals` on an entry are the CUMULATIVE values at that level, per effect kind.
 *   - `effectValue(toolId, kind, level)` returns the cumulative value of one kind.
 */

import { TOOL_DEFS } from '../data/equipment.ts';

/* --------------------------------------------------------------- effect kinds */

/**
 * The kinds of stat an upgrade can move. Each kind has one meaning so the gameplay
 * code never has to guess what a delta is measured in.
 */
export type UpgradeEffectKind =
  /** Extra battery runtime, in seconds. */
  | 'batteryCapacity'
  /** Battery drain change, per second. Negative drains less. */
  | 'drainRate'
  /** Added to the raw signal before the read thresholds are applied (0..1). */
  | 'readSensitivity'
  /** Extra chance of a reply per response window (0..1). */
  | 'responseRate'
  /** Extra detection range, in metres. */
  | 'range'
  /** Finer reading granularity, in degrees Celsius. */
  | 'readPrecision'
  /** Salt laid down per pile, in kilograms. */
  | 'saltAmount'
  /** Burn time, in seconds. */
  | 'burnDuration'
  /** Burn radius, in metres. */
  | 'burnArea'
  /** Crucifix protection radius, in metres. */
  | 'protectionRadius'
  /** Extra sanity restored, in percentage points. */
  | 'sanityRestore'
  /** D.O.T.S. projection range, in metres. */
  | 'projectionRange'
  /** UV reveal radius, in metres. */
  | 'revealRadius'
  /** Photo resolution, in percent. */
  | 'photoQuality'
  /** Extra chance the ghost writes in the book per interaction (0..1). */
  | 'writeRate';

/** Every effect kind, in a stable order. Used to build the zeroed total maps. */
export const UPGRADE_EFFECT_KINDS: readonly UpgradeEffectKind[] = [
  'batteryCapacity',
  'drainRate',
  'readSensitivity',
  'responseRate',
  'range',
  'readPrecision',
  'saltAmount',
  'burnDuration',
  'burnArea',
  'protectionRadius',
  'sanityRestore',
  'projectionRange',
  'revealRadius',
  'photoQuality',
  'writeRate',
];

/**
 * One effect on one level.
 *
 * `delta` is the increment granted by the level this effect is attached to. The
 * unit is carried along so the shop UI can render "+25 s" without a lookup table.
 */
export interface UpgradeEffect {
  readonly kind: UpgradeEffectKind;
  readonly delta: number;
  readonly unit: string;
}

/**
 * One level of one tool's upgrade track.
 */
export interface UpgradeDef {
  /** Stable id, e.g. 'flashlight.lv3'. */
  readonly id: string;
  /** The tool this level belongs to. */
  readonly tool: string;
  /** 1-based level. */
  readonly level: number;
  /** Dollars to buy this level. */
  readonly cost: number;
  /** Increments granted by taking this level. */
  readonly effects: readonly UpgradeEffect[];
  /** Cumulative values at this level, per effect kind. */
  readonly totals: Readonly<Record<UpgradeEffectKind, number>>;
  /** Short label for the shop list, e.g. 'Flashlight upgrade 3'. */
  readonly label: string;
  /** One line describing what this level actually does. */
  readonly description: string;
}

/* -------------------------------------------------------------- the catalogue */

/** Levels per track. */
const TRACK_LENGTH = 5;

/** Cost multipliers applied to the track base cost, per level. */
const COST_MULTIPLIERS: readonly number[] = [1, 1.5, 2.1, 2.9, 3.9];

/** A track base costs this fraction of the tool's shop price. */
const BASE_COST_RATE = 0.45;

/** Per-level increments and the bonus granted by the final level. */
interface TrackSpec {
  readonly tool: string;
  readonly perLevel: readonly UpgradeEffect[];
  readonly finale: readonly UpgradeEffect[];
}

function ef(kind: UpgradeEffectKind, delta: number, unit: string): UpgradeEffect {
  return { kind, delta, unit };
}

const TRACKS: readonly TrackSpec[] = [
  {
    tool: 'flashlight',
    perLevel: [ef('batteryCapacity', 25, 's')],
    finale: [ef('batteryCapacity', 25, 's'), ef('drainRate', -0.1, '/s')],
  },
  {
    tool: 'emf',
    perLevel: [ef('readSensitivity', 0.03, 'signal')],
    finale: [ef('readSensitivity', 0.05, 'signal')],
  },
  {
    tool: 'spiritbox',
    perLevel: [ef('responseRate', 0.04, 'chance'), ef('range', 0.35, 'm')],
    finale: [ef('responseRate', 0.05, 'chance'), ef('range', 0.35, 'm')],
  },
  {
    tool: 'thermometer',
    perLevel: [ef('readPrecision', 0.4, 'C'), ef('range', 0.3, 'm')],
    finale: [ef('readPrecision', 0.5, 'C'), ef('range', 0.3, 'm')],
  },
  {
    tool: 'salt',
    perLevel: [ef('saltAmount', 0.15, 'kg')],
    finale: [ef('saltAmount', 0.25, 'kg')],
  },
  {
    tool: 'uv',
    perLevel: [ef('revealRadius', 0.35, 'm')],
    finale: [ef('revealRadius', 0.35, 'm')],
  },
  {
    tool: 'camera',
    perLevel: [ef('batteryCapacity', 25, 's'), ef('photoQuality', 5, '%')],
    finale: [ef('batteryCapacity', 25, 's'), ef('photoQuality', 5, '%')],
  },
  {
    tool: 'dots',
    perLevel: [ef('projectionRange', 0.75, 'm')],
    finale: [ef('projectionRange', 0.75, 'm')],
  },
  {
    tool: 'candle',
    perLevel: [ef('burnDuration', 20, 's')],
    finale: [ef('burnDuration', 20, 's')],
  },
  {
    tool: 'crucifix',
    perLevel: [ef('protectionRadius', 0.5, 'm')],
    finale: [ef('protectionRadius', 0.5, 'm')],
  },
  {
    tool: 'smudge',
    perLevel: [ef('burnDuration', 12, 's'), ef('burnArea', 0.25, 'm')],
    finale: [ef('burnDuration', 12, 's'), ef('burnArea', 0.25, 'm')],
  },
  {
    tool: 'pills',
    perLevel: [ef('sanityRestore', 5, '%')],
    finale: [ef('sanityRestore', 5, '%')],
  },
  {
    tool: 'book',
    perLevel: [ef('writeRate', 0.04, 'chance')],
    finale: [ef('writeRate', 0.04, 'chance')],
  },
];

/* ------------------------------------------------------------------- helpers */

/** Round to 4 decimals so 0.03 sums do not drift into 0.15000000000000002. */
function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Round a dollar amount up to the next multiple of `step`. */
function ceilTo(value: number, step: number): number {
  return Math.ceil(value / step) * step;
}

/** Base cost of a track, derived from the tool's real shop price. */
function baseCostFor(price: number): number {
  return Math.max(5, ceilTo(price * BASE_COST_RATE, 5));
}

/** Cost of one level of a track. */
function levelCost(base: number, level: number): number {
  const multiplier =
    COST_MULTIPLIERS[level - 1] ?? COST_MULTIPLIERS[COST_MULTIPLIERS.length - 1];
  return ceilTo(base * multiplier, 5);
}

function zeroTotals(): Record<UpgradeEffectKind, number> {
  const totals = {} as Record<UpgradeEffectKind, number>;
  for (const kind of UPGRADE_EFFECT_KINDS) totals[kind] = 0;
  return totals;
}

/**
 * Combine the effects of one level into one entry per kind, so a consumer that sums
 * `delta` over `effects` sees each stat exactly once.
 */
function mergeEffects(effects: readonly UpgradeEffect[]): UpgradeEffect[] {
  const byKind = new Map<UpgradeEffectKind, UpgradeEffect>();
  for (const effect of effects) {
    const existing = byKind.get(effect.kind);
    if (existing) {
      byKind.set(effect.kind, {
        kind: effect.kind,
        delta: round4(existing.delta + effect.delta),
        unit: effect.unit,
      });
    } else {
      byKind.set(effect.kind, effect);
    }
  }
  return [...byKind.values()];
}

/** Human wording for one effect, used in the shop list. */
function describeEffect(effect: UpgradeEffect): string {
  switch (effect.kind) {
    case 'batteryCapacity':
      return 'Battery capacity +' + effect.delta + ' s';
    case 'drainRate':
      return 'Battery drain ' + effect.delta + ' /s';
    case 'readSensitivity':
      return 'Read sensitivity +' + Math.round(effect.delta * 100) + '% signal';
    case 'responseRate':
      return 'Response rate +' + Math.round(effect.delta * 100) + '%';
    case 'range':
      return 'Detection range +' + effect.delta + ' m';
    case 'readPrecision':
      return 'Reading precision +' + effect.delta + ' C';
    case 'saltAmount':
      return 'Salt per pile +' + effect.delta + ' kg';
    case 'burnDuration':
      return 'Burn duration +' + effect.delta + ' s';
    case 'burnArea':
      return 'Burn area +' + effect.delta + ' m';
    case 'protectionRadius':
      return 'Protection radius +' + effect.delta + ' m';
    case 'sanityRestore':
      return 'Sanity restored +' + effect.delta + '%';
    case 'projectionRange':
      return 'Projection range +' + effect.delta + ' m';
    case 'revealRadius':
      return 'Reveal radius +' + effect.delta + ' m';
    case 'photoQuality':
      return 'Photo quality +' + effect.delta + '%';
    case 'writeRate':
      return 'Write chance +' + Math.round(effect.delta * 100) + '%';
  }
}

function buildCatalogue(): UpgradeDef[] {
  const out: UpgradeDef[] = [];
  for (const track of TRACKS) {
    const def = TOOL_DEFS.find((t) => t.id === track.tool);
    if (!def) continue;
    const base = baseCostFor(def.price);
    const totals = zeroTotals();
    for (let level = 1; level <= TRACK_LENGTH; level++) {
      const raw =
        level === TRACK_LENGTH
          ? [...track.perLevel, ...track.finale]
          : [...track.perLevel];
      const effects = mergeEffects(raw);
      for (const effect of effects) {
        totals[effect.kind] = round4(totals[effect.kind] + effect.delta);
      }
      out.push({
        id: track.tool + '.lv' + level,
        tool: track.tool,
        level,
        cost: levelCost(base, level),
        effects,
        totals: { ...totals },
        label: def.name + ' upgrade ' + level,
        description: effects.map(describeEffect).join(' - '),
      });
    }
  }
  return out;
}

/**
 * Every upgrade level of every tool, ordered by tool then level.
 */
export const UPGRADE_CATALOGUE: readonly UpgradeDef[] = Object.freeze(buildCatalogue());

const BY_TOOL: ReadonlyMap<string, readonly UpgradeDef[]> = (() => {
  const map = new Map<string, UpgradeDef[]>();
  for (const def of UPGRADE_CATALOGUE) {
    const list = map.get(def.tool);
    if (list) list.push(def);
    else map.set(def.tool, [def]);
  }
  return map;
})();

/** The upgrade track of one tool, ordered by level. Empty for unknown tools. */
export function upgradesFor(toolId: string): readonly UpgradeDef[] {
  return BY_TOOL.get(toolId) ?? [];
}

/** One level of one tool's track. */
export function upgradeAt(toolId: string, level: number): UpgradeDef | undefined {
  return upgradesFor(toolId).find((d) => d.level === level);
}

/** The highest level of a tool's track. 0 when the tool has no track. */
export function maxUpgradeLevel(toolId: string): number {
  const track = upgradesFor(toolId);
  return track.length === 0 ? 0 : track[track.length - 1].level;
}

/** The level after `level`, or undefined when the track is finished. */
export function nextUpgrade(toolId: string, level: number): UpgradeDef | undefined {
  return upgradesFor(toolId).find((d) => d.level === level + 1);
}

/**
 * The cumulative value of one effect kind for a tool at a given upgrade level.
 *
 * This is the number gameplay code should use: the battery time of a level 3
 * flashlight is the base capacity plus `effectValue('flashlight', 'batteryCapacity', 3)`.
 */
export function effectValue(
  toolId: string,
  kind: UpgradeEffectKind,
  level: number,
): number {
  if (level <= 0) return 0;
  const track = upgradesFor(toolId);
  let best: UpgradeDef | undefined;
  for (const def of track) {
    if (def.level <= level && (!best || def.level > best.level)) best = def;
  }
  return best ? best.totals[kind] : 0;
}

/**
 * Every effect total for a tool at a given upgrade level. Missing kinds are 0.
 */
export function effectTotals(
  toolId: string,
  level: number,
): Readonly<Record<UpgradeEffectKind, number>> {
  const track = upgradesFor(toolId);
  let best: UpgradeDef | undefined;
  for (const def of track) {
    if (def.level <= level && (!best || def.level > best.level)) best = def;
  }
  return best ? best.totals : zeroTotals();
}
