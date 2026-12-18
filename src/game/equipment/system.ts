/**
 * The equipment system.
 *
 * Every tool behaves the way the real game does: the EMF reader climbs through five levels
 * and only level 5 is evidence, the thermometer drops as the ghost approaches, the spirit box
 * answers sometimes and not always, salt is a physical pile the ghost can scatter, and the
 * crucifix stops a kill inside its radius unless the ghost is immune to it.
 *
 * The upgrade tracks (src/game/economy/upgrades.ts) are resolved into real numbers by
 * ./upgrades.ts and applied here: a better EMF reader reaches level 5 from further away, a
 * better spirit box answers more often, salt piles are heavier, the smudge burns longer, the
 * crucifix covers more ground, the UV light and the projector reach further and the pills
 * restore more sanity. setUpgrades() takes the player's levels; the context may also carry
 * them, so a caller can hand them over per use.
 */

import type { EvidenceId, ToolId, Vec3 } from '../../core/types';
import type { EquipmentContext, EquipmentSystem, EvidenceReading } from './types';
import { TOOL_DEFS } from '../data/equipment.ts';
import { consumableLifetime, readingMisleads } from '../rules/difficulty.ts';
import { t } from '../text/index.js';
import {
  BASE_RANGE,
  PUBLISHED_RANGE,
  applyUpgrades,
  upgradeValues,
} from './upgrades.ts';
import type { ToolStatOf, ToolWithStats, UpgradeLevels } from './upgrades.ts';

type Signal = ReadonlyMap<string, number>;

export const DEFAULT_LOADOUT: ToolId[] = [
  'flashlight',
  'emf',
  'spiritbox',
  'thermometer',
  'salt',
  'uv',
  'camera',
  'dots',
  'book',
];

/** How strongly each tool reacts to the ghost's distance. */
function proximity(distance: number, scale: number): number {
  if (!isFinite(distance)) return 0;
  return Math.max(0, 1 - distance / scale);
}

/** Round to one decimal, for the read-outs. */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** The signal a reading needs before it counts as a result. */
const SIGNAL_THRESHOLD = 0.03;

/**
 * How long a raised crucifix lasts, in seconds.
 *
 * The crucifix is not a permanent shield. Its own description says it burns
 * down near a ghost, and without that one raised crucifix protected the
 * investigator for the whole contract.
 */
const CRUCIFIX_LIFE = 45;

/**
 * How fast the crucifix burns down while the ghost is inside its reach.
 *
 * The ghost is held off at the edge of the radius, so the crucifix burns for
 * as long as the investigator keeps it up.
 */
const CRUCIFIX_BURN_RATE = 3.5;

/** The evidence the ghost leaves on the floor for the investigators to find. */
type GhostTell = 'salt' | 'candle' | 'smudge';

/**
 * The evidence the ghost leaves behind, and the tool it is credited to.
 *
 * These are not read off an instrument: the investigators find them on the
 * floor after the ghost has done the thing, so the host turns the world's
 * event into a reading instead of a tool returning one.
 */
const GHOST_TELLS: Readonly<Record<GhostTell, { tool: ToolId; label: string }>> = {
  salt: { tool: 'salt', label: t('tools.salt.reading.disturbed') },
  candle: { tool: 'candle', label: t('tools.candle.reading.flameOut') },
  smudge: { tool: 'smudge', label: t('tools.smudge.reading.blinded') },
};

/**
 * The reading a tool gives when the tier makes it lie.
 *
 * A lie has to be a reading the tool could really give: the point of the
 * tier is to send the team after the wrong ghost, not to put a nonsense
 * line in the journal. Each one is the tool's own false positive.
 *
 * The board leaves an unreliable reading out of the ruling (see
 * src/game/deduction.ts), so a lie can never rule the ghost that is in the
 * building out of the contract - it only sends the team looking in the
 * wrong direction.
 */
const FALSE_POSITIVES: Readonly<Record<string, () => EvidenceReading>> = {
  emf: () => ({
    evidence: 'emf5',
    tool: 'emf',
    value: 5,
    label: t('tools.emf.reading.level5'),
  }),
  spiritbox: () => ({
    evidence: 'spiritbox',
    tool: 'spiritbox',
    value: 1,
    label: t('tools.spiritbox.reading.answered'),
  }),
  thermometer: () => ({
    evidence: 'freezing',
    tool: 'thermometer',
    value: -2,
    label: t('tools.thermometer.reading.freezing', { temp: -2 }),
  }),
  uv: () => ({
    evidence: 'fingerprints',
    tool: 'uv',
    value: 1,
    label: t('tools.uv.reading.fingerprints'),
  }),
  dots: () => ({
    evidence: 'dots',
    tool: 'dots',
    value: 1,
    label: t('tools.dots.reading.silhouette'),
  }),
  book: () => ({
    evidence: 'writing',
    tool: 'book',
    value: 1,
    label: t('tools.book.reading.wrote'),
  }),
  camera: () => ({
    evidence: 'ball',
    tool: 'camera',
    value: 1,
    label: t('tools.camera.reading.orb'),
  }),
};

/** How much of the distance the spirit box pays for a reply, at base range. */
const SPIRITBOX_DISTANCE_COST = 0.6;

/** Metres of floor a salt pile covers per extra kilogram. */
const SALT_COVERAGE_PER_KG = 0.8;

/** Metres of floor a salt pile covers to begin with. */
const SALT_COVERAGE_BASE = 1.2;

/** Extra kilograms a pile needs before it survives another pass of the ghost. */
const SALT_RESISTANCE_STEP = 0.45;

/** One salt pile on the floor. */
interface SaltPile {
  pos: { x: number; y: number; z: number };
  /** Kilograms of salt in the pile. */
  amount: number;
  /** Metres of floor the pile covers. */
  radius: number;
  /** How many passes of the ghost the pile survives. */
  resistance: number;
  /** Passes of the ghost so far. */
  hits: number;
  broken: boolean;
}

/** One smudge stick burning on the floor. */
interface Smudge {
  pos: { x: number; y: number; z: number };
  /** Seconds left before it burns out. */
  t: number;
  /** Metres around the smudge the ghost is driven out of. */
  radius: number;
  /** Who lit it (EquipmentContext.playerId at light time); stamped on expiry. */
  by: string;
}

/** One candle burning on the floor. */
interface Candle {
  pos: { x: number; y: number; z: number };
  lit: boolean;
  /** Seconds left before it burns out. */
  t: number;
}

export function createEquipmentSystem(): EquipmentSystem {
  return new EquipmentSystemImpl();
}

class EquipmentSystemImpl implements EquipmentSystem {
  carrying: ToolId | null = null;
  readonly inventory: ToolId[] = [];

  private emfLevel = 0;
  private emfTarget = 0;
  private temperature = 18;
  private temperatureTarget = 18;
  private spiritTimer = 0;
  private spiritCharged = false;
  private saltPiles: SaltPile[] = [];
  private smudges: Smudge[] = [];
  private candles: Candle[] = [];
  private crucifix = false;
  /** How much of the raised crucifix is left, in seconds. */
  private crucifixLife = 0;
  private lastEmfSignal = 0;
  /** Readings the ghost itself produced, waiting to be put on the board. */
  private readonly pending: EvidenceReading[] = [];
  /** The tells of the ghost that have already been made. */
  private readonly told = new Set<GhostTell>();

  /** The player's upgrade levels, keyed by tool id. */
  private levels: UpgradeLevels = {};
  /** The resolved behaviour of every tool, keyed '<tool>.<stat>'. */
  private stats: Record<string, number> = {};
  /** What the upgrades are worth, keyed '<tool>.<kind>'. */
  private grants: Record<string, number> = {};
  /** The levels the stats were built from, so they are only rebuilt when they change. */
  private levelsSig = '';
  /** Where the player stood when the crucifix was raised. */
  private holderPos: { x: number; y: number; z: number } | null = null;
  /** The camera's battery, as a fraction of its capacity. */
  private cameraCharge = 1;

  constructor() {
    for (const id of DEFAULT_LOADOUT) {
      if (TOOL_DEFS.some((t) => t.id === id)) this.inventory.push(id);
    }
    this.carrying = 'flashlight';
    this.stats = applyUpgrades(this.levels);
    this.grants = upgradeValues(this.levels);
  }

  equip(id: ToolId): void {
    if (!this.inventory.includes(id)) return;
    this.carrying = id;
  }

  /**
   * Move the selection along the loadout, wrapping at the ends.
   *
   * The standard kit is nine tools and the shop adds more, so a handful of
   * number keys cannot reach everything the investigator is carrying.
   */
  cycleSelection(delta: number): void {
    const count = this.inventory.length;
    if (count === 0 || delta === 0) return;
    const step = delta > 0 ? 1 : -1;
    const index = this.carrying ? this.inventory.indexOf(this.carrying) : -1;
    const next = (((index < 0 ? 0 : index + step) % count) + count) % count;
    this.carrying = this.inventory[next];
  }

  /** Replace the loadout with what the player owns. */
  setLoadout(items: ToolId[]): void {
    this.inventory.length = 0;
    for (const id of items) {
      const def = TOOL_DEFS.find((t) => t.id === id);
      const limit = def?.maxCarry ?? 1;
      let owned = 0;
      for (const have of this.inventory) {
        if (have === id) owned++;
      }
      if (owned < limit) this.inventory.push(id);
    }
    if (!this.inventory.includes('flashlight')) this.inventory.unshift('flashlight');
    this.carrying = this.inventory[0] ?? null;
    // A camera taken out of the truck comes with a full battery.
    this.cameraCharge = 1;
  }

  /**
   * Apply the player's upgrade levels to the loadout.
   *
   * The levels are keyed by tool id; a tool the player does not own still
   * resolves, so buying a tool and upgrading it work in any order.
   */
  setUpgrades(levels: Record<string, number>): void {
    this.applyLevels(levels);
  }

  /** Put an item back (after being dropped). */
  pickup(id: ToolId): void {
    if (this.inventory.includes(id)) return;
    const def = TOOL_DEFS.find((t) => t.id === id);
    const limit = def?.maxCarry ?? 1;
    const owned = this.inventory.filter((i) => i === id).length;
    if (owned >= limit) return;
    this.inventory.push(id);
  }

  drop(id: ToolId): void {
    const i = this.inventory.indexOf(id);
    if (i === -1) return;
    this.inventory.splice(i, 1);
    if (this.carrying === id) this.carrying = this.inventory[0] ?? null;
  }

  use(tool: ToolId, ctx: EquipmentContext): EvidenceReading | null {
    // A tool that is not in the bag cannot be used. The guard follows the
    // wallet: the caller that hands over a spend hook is the caller that owns
    // the loadout, while a caller without one hands the tool in directly and
    // has no wallet to check it against.
    if (ctx.spend && !this.inventory.includes(tool)) return null;
    // The context may carry the player's levels, so they are always in step.
    this.applyLevels(ctx.upgrades);
    return this.maybeMislead(tool, this.read(tool, ctx), ctx);
  }

  /**
   * What the tool really reads.
   */
  private read(tool: ToolId, ctx: EquipmentContext): EvidenceReading | null {
    switch (tool) {
      case 'emf':
        return this.useEmf(ctx);
      case 'spiritbox':
        return this.useSpiritBox(ctx);
      case 'thermometer':
        return this.useThermometer(ctx);
      case 'uv':
        return this.useUv(ctx);
      case 'dots':
        return this.useDots(ctx);
      case 'camera':
        return this.useCamera(ctx);
      case 'crucifix':
        return this.useCrucifix(ctx);
      case 'smudge':
        return this.useSmudge(ctx);
      case 'pills':
        return this.usePills(ctx);
      case 'salt':
        return this.useSalt(ctx);
      case 'candle':
        return this.useCandle(ctx);
      case 'book':
        return this.useBook(ctx);
      case 'flashlight':
        return null;
      default:
        return null;
    }
  }

  /**
   * The tier can make a reading lie.
   *
   * The roll comes from the context's own random source, so a match is
   * reproducible and the rules layer holds no randomness of its own.
   *
   * A lie is only worth telling when it would change what the board sees:
   * a lie that says the same thing as the true reading would only throw a
   * good reading away.
   *
   * The lie is marked unreliable, and the board leaves unreliable readings
   * out of the ruling (src/game/deduction.ts), so a lie can never rule the
   * ghost that is in the building out of the contract.
   */
  private maybeMislead(
    tool: ToolId,
    reading: EvidenceReading | null,
    ctx: EquipmentContext,
  ): EvidenceReading | null {
    const tier = ctx.tier;
    if (!tier || tier.evidenceMislead <= 0) return reading;
    if (!reading || reading.unreliable) return reading;
    if (!readingMisleads(tier, ctx.random())) return reading;
    const makeLie = FALSE_POSITIVES[tool];
    if (!makeLie) return reading;
    const lie = makeLie();
    // The board only sees the evidence and whether it was a result, so a
    // lie that changes neither tells the team nothing new.
    if (
      lie.evidence === reading.evidence &&
      Boolean(lie.negative) === Boolean(reading.negative)
    ) {
      return reading;
    }
    return { ...lie, unreliable: true };
  }

  tick(dt: number, ctx: EquipmentContext): void {
    this.applyLevels(ctx.upgrades);
    const signal = ctx.signals;

    // The EMF needle chases the real field rather than snapping to it.
    const emfSignal = signal.get('emf') ?? proximity(ctx.ghostDistance, BASE_RANGE.emf);
    this.emfTarget = this.levelForSignal(emfSignal);
    this.emfLevel += (this.emfTarget - this.emfLevel) * Math.min(1, dt * 3.4);
    this.lastEmfSignal = emfSignal;

    // The thermometer lags the true temperature. A better thermometer reads a
    // wider span, so it falls past the freezing point from further away.
    const coldSignal = this.fieldAt(
      ctx,
      this.stat('thermometer', 'range'),
      signal.get('freezing') ?? 0,
      'freezing',
    );
    this.temperatureTarget =
      18 - coldSignal * (16 + this.stat('thermometer', 'readPrecision'));
    this.temperature +=
      (this.temperatureTarget - this.temperature) * Math.min(1, dt * 1.6);

    // The spirit box spits out noise continuously and answers periodically.
    if (this.carrying === 'spiritbox') {
      this.spiritTimer -= dt;
      if (this.spiritTimer <= 0) {
        this.spiritTimer = 1.1 + ctx.random() * 1.6;
        const boxSignal = signal.get('spiritbox') ?? 0;
        this.spiritCharged = ctx.random() < this.spiritBoxChance(ctx, boxSignal);
        ctx.emit({
          kind: 'spiritBox',
          pos: ctx.position,
          data: { response: this.spiritCharged },
        });
      }
    }

    // The camera runs off its own battery while it is held and recording.
    if (this.carrying === 'camera') {
      const capacity = this.stat('camera', 'batteryCapacity');
      const drain = this.stat('camera', 'drainRate');
      if (capacity > 0 && drain > 0) {
        this.cameraCharge = Math.max(0, this.cameraCharge - (drain * dt) / capacity);
      }
    }

    // Salt piles scatter when the ghost passes close — but only a ghost
    // that disturbs salt scatters them. A zero salt signal (salt-immune
    // ghosts, an enraged Gallu) walks over the pile without touching it:
    // no hits, no break, no reading.
    for (const pile of this.saltPiles) {
      if (pile.broken) continue;
      if ((ctx.signals.get('salt') ?? 0) <= SIGNAL_THRESHOLD) continue;
      if (
        ctx.ghostPos &&
        Math.hypot(ctx.ghostPos.x - pile.pos.x, ctx.ghostPos.z - pile.pos.z) <
          pile.radius
      ) {
        pile.hits++;
        if (pile.hits >= pile.resistance) {
          pile.broken = true;
          ctx.emit({ kind: 'saltBreak', pos: pile.pos });
          // The pile is scattered, so the investigators find the disturbed salt.
          this.noteSaltDisturbed(ctx);
        }
      }
    }

    // The crucifix burns down near the ghost. Its own description says so, and
    // without this one raised crucifix protected the investigator for the
    // whole contract: the ghost could never come, so the tool never had to
    // be raised a second time.
    if (this.crucifix && this.holderPos && ctx.ghostPos) {
      const radius = this.stat('crucifix', 'protectionRadius');
      const d = Math.hypot(
        ctx.ghostPos.x - this.holderPos.x,
        ctx.ghostPos.z - this.holderPos.z,
      );
      // The ghost is held off at the edge of the radius, so it burns down
      // for as long as the investigator keeps it up.
      if (d <= radius * 1.25) {
        this.crucifixLife -= dt * CRUCIFIX_BURN_RATE;
        if (this.crucifixLife <= 0) {
          this.crucifix = false;
          this.crucifixLife = 0;
          this.holderPos = null;
        }
      }
    }

    // Smudges burn out after a few seconds.
    for (const s of this.smudges) {
      s.t -= dt;
      if (s.t <= 0) {
        ctx.emit({ kind: 'smudge', pos: s.pos, id: s.by });
      }
    }
    this.smudges = this.smudges.filter((s) => s.t > 0);

    // Candles burn out as well. A candle going out is the investigator's own
    // light and not the ghost's tell, so it says nothing: announced as a
    // flicker it put "Light Flicker" on the board for every ghost in the house.
    for (const c of this.candles) {
      if (!c.lit) continue;
      c.t -= dt;
      if (c.t <= 0) c.lit = false;
    }

    // The ghost's tells are found on the floor rather than read off an
    // instrument: it puts a flame out and it walks into a burning smudge. The
    // signal for each of them rises while it happens, so the edge of the
    // signal is the moment the evidence is made.
    this.watchTell(ctx, 'candle');
    this.watchTell(ctx, 'smudge');

    // The crucifix is held by the player, so its protection follows them.
    if (this.crucifix) {
      if (this.holderPos) {
        this.holderPos.x = ctx.position.x;
        this.holderPos.y = ctx.position.y;
        this.holderPos.z = ctx.position.z;
      } else {
        this.holderPos = { ...ctx.position };
      }
    }
  }

  /**
   * The chance the spirit box answers in one window.
   *
   * The ghost decides whether the box can hear it at all (its signal is zero
   * for a ghost that hides from it); the distance is what the player pays for
   * it, and a box that hears further pays less.
   */
  private spiritBoxChance(ctx: EquipmentContext, boxSignal: number): number {
    const reach = this.stat('spiritbox', 'range');
    // The box hears the ghost over its own reach, so a better box hears it
    // from further away.
    const field = this.fieldAt(ctx, reach, boxSignal, 'spiritbox');
    if (field <= 0) return 0;
    // The distance is what the answer costs: asking from further away is
    // less likely to be answered.
    const cost = SPIRITBOX_DISTANCE_COST * proximity(ctx.ghostDistance, reach);
    return Math.max(0, field - cost + this.stat('spiritbox', 'responseRate'));
  }

  /**
   * The field a range-based tool sees, over the tool's own reach.
   *
   * The ghost publishes every field over a fixed range, so a tool that
   * reaches further would hear nothing past it: the upgrade would change a
   * number and nothing else. The tool therefore measures the field over its
   * own reach.
   *
   * The distance is not the only thing the published field says. A zero
   * field means either that the ghost is too far or that this ghost leaves
   * no such evidence at all, and only the second one must never turn into a
   * reading: a ghost that leaves no freezing evidence may not show a
   * freezing thermometer. The caller settles it by naming the ghost's
   * evidence (EquipmentContext.ghostEvidence); without that answer the
   * published field decides, exactly as it did before.
   */
  private fieldAt(
    ctx: EquipmentContext,
    reach: number,
    published: number,
    evidence: EvidenceId,
  ): number {
    const canLeave = ctx.ghostEvidence
      ? ctx.ghostEvidence.includes(evidence)
      : undefined;
    if (canLeave === false) return 0;
    if (published > 0) return proximity(ctx.ghostDistance, reach);
    // The ghost published nothing at all: it is either out of the published
    // range or unable to leave this evidence.
    const publishedRange = PUBLISHED_RANGE[evidence] ?? 0;
    if (ctx.ghostDistance < publishedRange) return 0;
    if (canLeave === true) return proximity(ctx.ghostDistance, reach);
    return 0;
  }

  /**
   * How long a consumable lasts on this tier.
   *
   * A harder tier burns through the gear faster: the candle and the smudge
   * go out sooner, the salt wears down faster and the medicine does less.
   * Without a tier the base game stands and nothing decays.
   */
  private consumableLife(ctx: EquipmentContext, amount: number): number {
    return ctx.tier ? consumableLifetime(ctx.tier, amount) : amount;
  }

  private levelForSignal(signal: number): number {
    // A better reader picks the field up more strongly, so level 5 comes at a
    // greater distance.
    const s = Math.max(0, Math.min(1, signal + this.stat('emf', 'readSensitivity')));
    if (s <= 0.001) return 0;
    if (s > 0.82) return 5;
    if (s > 0.6) return 4;
    if (s > 0.38) return 3;
    if (s > 0.18) return 2;
    return 1;
  }

  private useEmf(ctx: EquipmentContext): EvidenceReading | null {
    const level = Math.round(this.emfLevel);
    const label =
      level <= 0
        ? t('tools.emf.reading.none')
        : t('tools.emf.reading.level', { level });
    if (level >= 5) {
      return {
        evidence: 'emf5',
        tool: 'emf',
        value: 5,
        label: t('tools.emf.reading.level5'),
      };
    }
    ctx.emit({ kind: 'emfRead', pos: ctx.position, data: { level } });
    return { evidence: 'emf5', tool: 'emf', value: level, label, negative: true };
  }

  private useSpiritBox(ctx: EquipmentContext): EvidenceReading | null {
    ctx.emit({
      kind: 'spiritBox',
      pos: ctx.position,
      data: { response: this.spiritCharged },
    });
    if (this.spiritCharged) {
      return {
        evidence: 'spiritbox',
        tool: 'spiritbox',
        value: 1,
        label: t('tools.spiritbox.reading.answered'),
      };
    }
    return {
      evidence: 'spiritbox',
      tool: 'spiritbox',
      value: 0,
      label: t('tools.spiritbox.reading.silent'),
      negative: true,
    };
  }

  private useThermometer(ctx: EquipmentContext): EvidenceReading | null {
    const temp = Math.round(this.temperature * 10) / 10;
    const freezing = this.temperature <= 8.5;
    ctx.emit({ kind: 'temperature', pos: ctx.position, data: { temp } });
    if (freezing) {
      return {
        evidence: 'freezing',
        tool: 'thermometer',
        value: temp,
        label: t('tools.thermometer.reading.freezing', { temp }),
      };
    }
    return {
      evidence: 'freezing',
      tool: 'thermometer',
      value: temp,
      label: t('tools.thermometer.reading.temperature', { temp }),
      negative: true,
    };
  }

  private useUv(ctx: EquipmentContext): EvidenceReading | null {
    // A better UV light reaches further, so the reveal happens from further away.
    const close = proximity(ctx.ghostDistance, this.stat('uv', 'revealRadius'));
    // The UV light shows fingerprints, or a UV-lit ghost, or footprints.
    if (close > 0.7) {
      if ((ctx.signals.get('uv') ?? 0) > SIGNAL_THRESHOLD) {
        return {
          evidence: 'uv',
          tool: 'uv',
          value: 1,
          label: t('tools.uv.reading.lit'),
        };
      }
      if ((ctx.signals.get('fingerprints') ?? 0) > SIGNAL_THRESHOLD) {
        return {
          evidence: 'fingerprints',
          tool: 'uv',
          value: 1,
          label: t('tools.uv.reading.fingerprints'),
        };
      }
      if ((ctx.signals.get('footprints') ?? 0) > SIGNAL_THRESHOLD) {
        return {
          evidence: 'footprints',
          tool: 'uv',
          value: 1,
          label: t('tools.uv.reading.footprints'),
        };
      }
    }
    return {
      evidence: 'fingerprints',
      tool: 'uv',
      value: 0,
      label: t('tools.uv.reading.none'),
      negative: true,
    };
  }

  private useDots(ctx: EquipmentContext): EvidenceReading | null {
    // The projector shows the ghost's silhouette, and the silhouette is the
    // evidence: "D.O.T.S. Projector".
    //
    // It used to read the ghost's EMF field instead and then reported
    // whichever evidence the ghost happened to be showing, so it put "EMF
    // Level 5" on the board for every ghost in the house — including the
    // seventeen that cannot leave EMF evidence at all. The board read that
    // reading as a contradiction and ruled the ghost out over a reading the
    // projector had made up.
    const signal = ctx.signals.get('dots') ?? 0;
    // A better projector covers more ground, so the silhouette only has to be
    // that much stronger before the projector picks it up.
    const reach = this.stat('dots', 'projectionRange');
    const threshold = SIGNAL_THRESHOLD * (BASE_RANGE.dots / reach);
    if (signal > threshold) {
      return {
        evidence: 'dots',
        tool: 'dots',
        value: 1,
        label: t('tools.dots.reading.silhouette'),
      };
    }
    return {
      evidence: 'dots',
      tool: 'dots',
      value: 0,
      label: t('tools.dots.reading.nothing'),
      negative: true,
    };
  }

  private useCamera(ctx: EquipmentContext): EvidenceReading | null {
    // A camera cannot film what cannot be filmed. The Phantom is never on
    // the feed, and a ghost that has just been photographed is not on it
    // either, so the camera has nothing to report.
    if (ctx.ghostVisibleToCamera === false) {
      return {
        evidence: 'ball',
        tool: 'camera',
        value: 0,
        label: t('tools.camera.reading.nothingInFrame'),
        negative: true,
      };
    }
    // A flat battery and a better lens both widen what the camera can frame.
    const range =
      BASE_RANGE.camera *
      (0.35 + 0.65 * this.cameraCharge) *
      (1 + this.stat('camera', 'photoQuality') / 100);
    // Every caller reads 'visible' as a distance check, and the camera's own
    // range is the tighter of the two, so the range decides.
    if (ctx.ghostDistance < range) {
      ctx.emit({
        kind: 'photograph',
        pos: ctx.ghostPos ?? ctx.position,
        id: ctx.playerId,
      });
      // The D.O.T.S. projector is the tool that puts a silhouette on the
      // board: a photograph is not board evidence, it is the photo
      // objective, and it travels as the photograph event. The one thing
      // the camera really does see is the ghost orb.
      if ((ctx.signals.get('ball') ?? 0) > SIGNAL_THRESHOLD) {
        return {
          evidence: 'ball',
          tool: 'camera',
          value: 1,
          label: t('tools.camera.reading.orb'),
        };
      }
      return null;
    }
    return {
      evidence: 'ball',
      tool: 'camera',
      value: 0,
      label: t('tools.camera.reading.nothingInFrame'),
      negative: true,
    };
  }

  private useCrucifix(ctx: EquipmentContext): EvidenceReading | null {
    // One raise is one crucifix, and the wallet owns the crucifix: a raise
    // with none left is refused instead of shielding for free.
    if (ctx.spend?.('crucifix') === false) {
      return {
        evidence: 'crucifix',
        tool: 'crucifix',
        value: 0,
        label: t('tools.crucifix.reading.none'),
        negative: true,
      };
    }
    this.crucifix = true;
    // A fresh raise is a fresh crucifix: it has its full life again.
    this.crucifixLife = this.consumableLife(ctx, CRUCIFIX_LIFE);
    this.holderPos = { ...ctx.position };
    ctx.emit({ kind: 'crucifix', pos: ctx.position });
    return null;
  }

  private useSmudge(ctx: EquipmentContext): EvidenceReading | null {
    // The stick burns for a long time, but the blindness it causes is short: it
    // is the smoke left on the floor that keeps the ghost out of the room.
    // A harder tier burns the stick away faster, and the smoke with it.
    const burn = this.consumableLife(ctx, this.stat('smudge', 'burnDuration'));
    const blind = Math.min(12, Math.max(4, burn / 10));
    const burned = ctx.burnSmudge(ctx.position, blind);
    if (burned) {
      // The stick burns for its own duration and drives the ghost out of its
      // own radius.
      this.smudges.push({
        pos: { ...ctx.position },
        t: burn,
        radius: this.stat('smudge', 'burnArea'),
        by: ctx.playerId,
      });
      // Lighting the stick is not evidence. The reading belongs to the ghost
      // that the smoke actually blinded, and it is made when the ghost runs
      // into the smoke.
      return null;
    }
    return {
      evidence: 'smudge',
      tool: 'smudge',
      value: 0,
      label: t('tools.smudge.reading.none'),
      negative: true,
    };
  }

  private usePills(ctx: EquipmentContext): EvidenceReading | null {
    // A tier that forbids medicine says so instead of quietly doing nothing:
    // the investigator has to know why the pill did not help.
    if (ctx.tier?.noMedication) {
      return {
        evidence: 'pills',
        tool: 'pills',
        value: 0,
        label: t('tools.pills.reading.noMedication'),
        negative: true,
      };
    }
    // The medicine wears off with the gear: a harder tier restores less.
    const amount = Math.round(
      this.consumableLife(ctx, this.stat('pills', 'sanityRestore')),
    );
    const restored = ctx.restoreSanity?.(amount) ?? false;
    return {
      evidence: 'pills',
      tool: 'pills',
      value: amount,
      label: restored
        ? t('tools.pills.reading.steadier', { amount })
        : t('tools.pills.reading.restores', { amount }),
      negative: true,
    };
  }

  private useSalt(ctx: EquipmentContext): EvidenceReading | null {
    // More salt per pile means more floor covered and more passes of the
    // ghost before the pile is scattered.
    const amount = this.stat('salt', 'saltAmount');
    const extra = amount - 0.5;
    const radius = SALT_COVERAGE_BASE + extra * SALT_COVERAGE_PER_KG;
    const deployed = ctx.deploySalt(ctx.position, radius);
    if (deployed) {
      // The salt wears down faster on a harder tier: the pile survives
      // fewer passes of the ghost.
      const resistance = 1 + Math.floor(extra / SALT_RESISTANCE_STEP + 1e-9);
      this.saltPiles.push({
        pos: { ...ctx.position },
        amount,
        radius,
        resistance: Math.max(1, Math.round(this.consumableLife(ctx, resistance))),
        hits: 0,
        broken: false,
      });
      // Pouring the salt is not evidence either: the pile is disturbed by
      // the ghost, and that is what the investigators find on the floor.
      return null;
    }
    return {
      evidence: 'salt',
      tool: 'salt',
      value: 0,
      label: t('tools.salt.reading.none'),
      negative: true,
    };
  }

  private useBook(ctx: EquipmentContext): EvidenceReading | null {
    // A better book picks the writing up more easily.
    const threshold = SIGNAL_THRESHOLD * (1 - this.stat('book', 'writeRate'));
    if ((ctx.signals.get('writing') ?? 0) > threshold) {
      return {
        evidence: 'writing',
        tool: 'book',
        value: 1,
        label: t('tools.book.reading.wrote'),
      };
    }
    return {
      evidence: 'writing',
      tool: 'book',
      value: 0,
      label: t('tools.book.reading.nothing'),
      negative: true,
    };
  }

  private useCandle(ctx: EquipmentContext): EvidenceReading | null {
    // One flame is one candle, and the wallet owns the candle: lighting a
    // candle the investigator does not have is refused.
    if (ctx.spend?.('candle') === false) {
      return {
        evidence: 'candle',
        tool: 'candle',
        value: 0,
        label: t('tools.candle.reading.none'),
        negative: true,
      };
    }
    this.candles.push({
      pos: { ...ctx.position },
      lit: true,
      // A harder tier burns the candle away faster.
      t: this.consumableLife(ctx, this.stat('candle', 'burnDuration')),
    });
    // The candle is the investigator's own light. It used to announce itself
    // with a light flicker, and that flicker is the ghost's tell, so every
    // candle the team lit put "Light Flicker" on the shared journal.
    return null;
  }

  /**
   * A reading the ghost itself produced, if it has just produced one.
   *
   * The salt it walked over, the flame it put out and the smoke it blundered
   * into are things the investigators find on the floor afterwards; no
   * instrument reads them off, so no tool returns them. The ghost publishes a
   * signal while it does the thing, and the equipment system turns that
   * signal into a reading here.
   *
   * The host is the only machine that runs the ghost, so the host is the one
   * that asks for these readings and puts them on the board.
   */
  takeGhostReading(): EvidenceReading | null {
    return this.pending.shift() ?? null;
  }

  /**
   * The ghost walked over a salt pile: the investigators find the salt disturbed.
   *
   * The salt piles belong to the investigators, so the equipment system is the
   * one that sees them broken. The reading is only made for a ghost that
   * leaves salt behind, so a ghost that walks over salt without disturbing it
   * never puts "Salt Disturbed" on the board.
   */
  noteSaltDisturbed(ctx: EquipmentContext): void {
    if ((ctx.signals.get('salt') ?? 0) <= SIGNAL_THRESHOLD) return;
    this.pending.push(this.tellReading('salt'));
  }

  readout(): { label: string; value: string; level?: number } | null {
    switch (this.carrying) {
      case 'emf':
        return {
          label: t('tools.emf.readout.label'),
          value: t('tools.emf.readout.value', { level: Math.round(this.emfLevel) }),
          level: Math.round(this.emfLevel),
        };
      case 'thermometer':
        return {
          label: t('tools.thermometer.readout.label'),
          value: t('tools.thermometer.readout.value', {
            temp: Math.round(this.temperature * 10) / 10,
          }),
          level: Math.max(0, Math.round((18 - this.temperature) / 2)),
        };
      case 'spiritbox':
        return {
          label: t('tools.spiritbox.readout.label'),
          value: this.spiritCharged
            ? t('tools.spiritbox.readout.response')
            : t('tools.spiritbox.readout.static'),
        };
      case 'uv':
        return {
          label: t('tools.uv.readout.label'),
          value: t('tools.uv.readout.value', {
            range: round1(this.stat('uv', 'revealRadius')),
          }),
        };
      case 'dots':
        return {
          label: t('tools.dots.readout.label'),
          value: t('tools.dots.readout.value', {
            range: round1(this.stat('dots', 'projectionRange')),
          }),
        };
      case 'camera':
        return {
          label: t('tools.camera.readout.label'),
          value: t('tools.camera.readout.value', {
            charge: Math.round(this.cameraCharge * 100),
          }),
        };
      case 'crucifix':
        return {
          label: t('tools.crucifix.readout.label'),
          value: this.crucifix
            ? t('tools.crucifix.readout.active', {
                range: round1(this.stat('crucifix', 'protectionRadius')),
              })
            : t('tools.crucifix.readout.ready'),
        };
      case 'smudge':
        return {
          label: t('tools.smudge.readout.label'),
          value: t('tools.smudge.readout.value', {
            seconds: Math.round(this.stat('smudge', 'burnDuration')),
          }),
        };
      case 'pills':
        return {
          label: t('tools.pills.readout.label'),
          value: t('tools.pills.readout.value', {
            restore: Math.round(this.stat('pills', 'sanityRestore')),
          }),
        };
      case 'salt':
        return {
          label: t('tools.salt.readout.label'),
          value: t('tools.salt.readout.value', {
            amount: round1(this.stat('salt', 'saltAmount')),
          }),
        };
      case 'candle':
        return {
          label: t('tools.candle.readout.label'),
          value: t('tools.candle.readout.value', {
            seconds: Math.round(this.stat('candle', 'burnDuration')),
          }),
        };
      case 'book':
        return {
          label: t('tools.book.readout.label'),
          value: t('tools.book.readout.value', {
            rate: Math.round(this.stat('book', 'writeRate') * 100),
          }),
        };
      case 'flashlight':
        return {
          label: t('tools.flashlight.readout.label'),
          value: t('tools.flashlight.readout.value', {
            seconds: Math.round(this.stat('flashlight', 'batteryCapacity')),
          }),
        };
      default:
        return null;
    }
  }

  /**
   * Where the crucifix was raised.
   *
   * The protection is measured from here and not from where the investigator
   * stands now: walking away from a raised crucifix leaves it behind, so
   * every ghost has to measure its reach from the same place.
   */
  get holderPosition(): { x: number; y: number; z: number } | null {
    return this.holderPos ? { ...this.holderPos } : null;
  }

  /** True when a crucifix is held up near a position (used by the ghost to check protection). */
  protectedAt(pos: { x: number; y: number; z: number }): boolean {
    if (!this.crucifix || !this.holderPos) return false;
    const radius = this.stat('crucifix', 'protectionRadius');
    const d = Math.hypot(pos.x - this.holderPos.x, pos.z - this.holderPos.z);
    return d <= radius;
  }

  /** The reach of the raised crucifix, in metres. */
  get protectionRadius(): number {
    return this.stat('crucifix', 'protectionRadius');
  }

  /** Salt piles currently on the floor. */
  get saltPilePositions(): { x: number; y: number; z: number }[] {
    return this.saltPiles.filter((p) => !p.broken).map((p) => p.pos);
  }

  /**
   * The ghost walked over this pile, so the salt is gone.
   *
   * The ghost lives on the host, so the host is the one that says so.
   */
  scatterSaltAt(pos: Vec3): void {
    for (const pile of this.saltPiles) {
      if (pile.broken) continue;
      if (Math.hypot(pile.pos.x - pos.x, pile.pos.z - pos.z) > 0.25) continue;
      pile.broken = true;
      return;
    }
  }

  /** The salt piles on the floor, with the mass of each one. */
  get saltPileStates(): readonly SaltPile[] {
    return this.saltPiles;
  }

  /** The smudges burning on the floor, with the radius each one covers. */
  get smudgeStates(): readonly Smudge[] {
    return this.smudges;
  }

  /** The candles burning on the floor. */
  get candleStates(): readonly Candle[] {
    return this.candles;
  }

  /** The upgrade levels currently applied. */
  get upgradeLevels(): Readonly<Record<string, number>> {
    return this.levels;
  }

  /** The resolved behaviour of every tool, keyed '<tool>.<stat>'. */
  get appliedValues(): Readonly<Record<string, number>> {
    return this.stats;
  }

  /** What the upgrades are worth, keyed '<tool>.<kind>'. */
  get appliedUpgrades(): Readonly<Record<string, number>> {
    return this.grants;
  }

  /** The camera's battery, as a fraction of its capacity. */
  get cameraBattery(): number {
    return this.cameraCharge;
  }

  /* ------------------------------------------------- internals (not in the API) */

  /**
   * The resolved value of one stat of one tool.
   *
   * The stat names are tied to the tool on purpose: a tool can only read
   * the stats it declares in TOOL_STATS, so the shop cannot sell an
   * upgrade the tool never looks at.
   */
  private stat<T extends ToolWithStats>(tool: T, name: ToolStatOf<T>): number {
    return this.stats[tool + '.' + name] ?? 0;
  }

  /**
   * Notices a tell the ghost has just performed.
   *
   * The ghost raises the signal for a moment while it does the thing - it
   * puts a flame out, it walks into a burning smudge - and the signal stays at
   * zero for a ghost that never leaves that evidence behind. The edge of the
   * signal is the moment it happened, and that is when the reading is made.
   */
  private watchTell(ctx: EquipmentContext, tell: GhostTell): void {
    const signal = ctx.signals.get(tell) ?? 0;
    const now = signal > SIGNAL_THRESHOLD;
    const was = this.told.has(tell);
    if (now === was) return;
    if (now) {
      this.told.add(tell);
      this.pending.push(this.tellReading(tell));
    } else {
      this.told.delete(tell);
    }
  }

  /** Builds the reading for one of the ghost's tells. */
  private tellReading(tell: GhostTell): EvidenceReading {
    const def = GHOST_TELLS[tell];
    return { evidence: tell, tool: def.tool, value: 1, label: def.label };
  }

  /**
   * Take new upgrade levels and rebuild the resolved stats.
   *
   * The stats are only rebuilt when the levels actually changed, so the
   * equipment system can be ticked every frame.
   */
  private applyLevels(levels: UpgradeLevels | undefined): void {
    if (!levels) return;
    const sig = levelsSignature(levels);
    if (sig === this.levelsSig) return;
    this.levelsSig = sig;
    this.levels = { ...levels };
    this.stats = applyUpgrades(this.levels);
    this.grants = upgradeValues(this.levels);
  }
}

/** A stable signature of a set of upgrade levels, for change detection. */
function levelsSignature(levels: UpgradeLevels): string {
  return Object.keys(levels)
    .sort()
    .map((toolId) => toolId + ':' + levels[toolId])
    .join('|');
}

export type { EvidenceId, Signal };
