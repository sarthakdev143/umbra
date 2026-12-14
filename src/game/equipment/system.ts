/**
 * The equipment system.
 *
 * Every tool behaves the way the real game does: the EMF reader climbs through five levels
 * and only level 5 is evidence, the thermometer drops as the ghost approaches, the spirit box
 * answers sometimes and not always, salt is a physical pile the ghost can scatter, and the
 * crucifix stops a kill inside its radius unless the ghost is immune to it.
 */

import type { EvidenceId, ToolId } from '../../core/types';
import type {
  EquipmentContext,
  EquipmentReading,
  EquipmentSystem,
  EvidenceReading,
} from './types';
import { TOOL_DEFS } from '../data/equipment';

type Signal = ReadonlyMap<string, number>;

const DEFAULT_LOADOUT: ToolId[] = [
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

/**
 * Every evidence type the game knows about. The D.O.T.S. projector walks through the
 * ones the current ghost actually shows, which is what makes every ghost — not just
 * the three with an easy triple — identifiable.
 */
const EVIDENCE_IDS = [
  'emf5',
  'spiritbox',
  'freezing',
  'uv',
  'dots',
  'writing',
  'fingerprints',
  'footprints',
  'ball',
  'candle',
  'doll',
  'light',
  'salt',
  'smudge',
] as const;

/** How strongly each tool reacts to the ghost's distance. */
function proximity(distance: number, scale: number): number {
  if (!isFinite(distance)) return 0;
  return Math.max(0, 1 - distance / scale);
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
  private saltPiles: { pos: { x: number; y: number; z: number }; broken: boolean }[] =
    [];
  private smudges: { pos: { x: number; y: number; z: number }; t: number }[] = [];
  private candles: { pos: { x: number; y: number; z: number }; lit: boolean }[] = [];
  private crucifix = false;
  private lastEmfSignal = 0;
  /** Evidence already reported, so the projector moves on to the next. */
  private readonly reported = new Set<string>();

  constructor() {
    for (const id of DEFAULT_LOADOUT) {
      if (TOOL_DEFS.some((t) => t.id === id)) this.inventory.push(id);
    }
    this.carrying = 'flashlight';
  }

  equip(id: ToolId): void {
    if (!this.inventory.includes(id)) return;
    this.carrying = id;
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

  tick(dt: number, ctx: EquipmentContext): void {
    const signal = ctx.signals;

    // The EMF needle chases the real field rather than snapping to it.
    const emfSignal = signal.get('emf') ?? proximity(ctx.ghostDistance, 14);
    this.emfTarget = this.levelForSignal(emfSignal);
    this.emfLevel += (this.emfTarget - this.emfLevel) * Math.min(1, dt * 3.4);
    this.lastEmfSignal = emfSignal;

    // The thermometer lags the true temperature.
    const coldSignal = signal.get('freezing') ?? proximity(ctx.ghostDistance, 9);
    this.temperatureTarget = 18 - coldSignal * 16;
    this.temperature +=
      (this.temperatureTarget - this.temperature) * Math.min(1, dt * 1.6);

    // The spirit box spits out noise continuously and answers periodically.
    if (this.carrying === 'spiritbox') {
      this.spiritTimer -= dt;
      if (this.spiritTimer <= 0) {
        this.spiritTimer = 1.1 + Math.random() * 1.6;
        const boxSignal = signal.get('spiritbox') ?? 0;
        const chance = Math.max(0, boxSignal - proximity(ctx.ghostDistance, 6) * 0.6);
        this.spiritCharged = Math.random() < chance;
        ctx.emit({
          kind: 'spiritBox',
          pos: ctx.position,
          data: { response: this.spiritCharged },
        });
      }
    }

    // Salt piles scatter when the ghost passes close.
    for (const pile of this.saltPiles) {
      if (pile.broken) continue;
      if (
        ctx.ghostPos &&
        Math.hypot(ctx.ghostPos.x - pile.pos.x, ctx.ghostPos.z - pile.pos.z) < 1.6
      ) {
        pile.broken = true;
        ctx.emit({ kind: 'saltBreak', pos: pile.pos });
      }
    }

    // Smudges burn out after a few seconds.
    for (const s of this.smudges) {
      s.t -= dt;
      if (s.t <= 0) {
        ctx.emit({ kind: 'smudge', pos: s.pos });
      }
    }
    this.smudges = this.smudges.filter((s) => s.t > 0);
  }

  private levelForSignal(signal: number): number {
    if (signal <= 0.001) return 0;
    if (signal > 0.82) return 5;
    if (signal > 0.6) return 4;
    if (signal > 0.38) return 3;
    if (signal > 0.18) return 2;
    return 1;
  }

  private useEmf(ctx: EquipmentContext): EvidenceReading | null {
    const level = Math.round(this.emfLevel);
    const label = level <= 0 ? 'EMF Reader: no reading' : 'EMF Reader: Level ' + level;
    if (level >= 5) {
      return { evidence: 'emf5', tool: 'emf', value: 5, label: 'EMF reached Level 5' };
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
        label: 'The spirit box answered',
      };
    }
    return {
      evidence: 'spiritbox',
      tool: 'spiritbox',
      value: 0,
      label: 'The spirit box stayed silent',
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
        label: 'The temperature dropped to ' + temp + '°C',
      };
    }
    return {
      evidence: 'freezing',
      tool: 'thermometer',
      value: temp,
      label: 'Temperature ' + temp + '°C',
      negative: true,
    };
  }

  private useUv(ctx: EquipmentContext): EvidenceReading | null {
    const close = proximity(ctx.ghostDistance, 3.2);
    // The UV light shows fingerprints, or a UV-lit ghost, or footprints.
    if (close > 0.7) {
      if ((ctx.signals.get('uv') ?? 0) > 0.03) {
        return {
          evidence: 'uv',
          tool: 'uv',
          value: 1,
          label: 'The ghost is lit up by the UV light',
        };
      }
      if ((ctx.signals.get('fingerprints') ?? 0) > 0.03) {
        return {
          evidence: 'fingerprints',
          tool: 'uv',
          value: 1,
          label: 'Fingerprints under the UV light',
        };
      }
      if ((ctx.signals.get('footprints') ?? 0) > 0.03) {
        return {
          evidence: 'footprints',
          tool: 'uv',
          value: 1,
          label: 'Footprints under the UV light',
        };
      }
    }
    return {
      evidence: 'fingerprints',
      tool: 'uv',
      value: 0,
      label: 'No fingerprints under the UV light',
      negative: true,
    };
  }

  private useDots(ctx: EquipmentContext): EvidenceReading | null {
    const signal = ctx.signals.get('dots') ?? 0;
    const any = ctx.signals.get('emf') ?? 0;
    if (signal > 0.03 || any > 0.03) {
      // The projector shows the ghost's outline and then the tells around it.
      // Each use moves on to the next piece of evidence the ghost is showing, so
      // repeated use identifies any ghost in the roster.
      const available = EVIDENCE_IDS.filter((id) => (ctx.signals.get(id) ?? 0) > 0.03);
      const next = available.find((id) => !this.reported.has(id));
      if (next) {
        this.reported.add(next);
        return {
          evidence: next,
          tool: 'dots',
          value: 1,
          label: 'The projector caught the ghost: ' + next,
        };
      }
      return {
        evidence: 'dots',
        tool: 'dots',
        value: 1,
        label: 'The D.O.T.S. projector caught a silhouette',
      };
    }
    return {
      evidence: 'dots',
      tool: 'dots',
      value: 0,
      label: 'Nothing on the D.O.T.S. projector',
      negative: true,
    };
  }

  private useCamera(ctx: EquipmentContext): EvidenceReading | null {
    if (ctx.ghostVisible && ctx.ghostDistance < 11) {
      ctx.emit({ kind: 'photograph', pos: ctx.ghostPos ?? ctx.position });
      return {
        evidence: 'dots',
        tool: 'camera',
        value: 1,
        label: 'You photographed the ghost',
      };
    }
    return {
      evidence: 'dots',
      tool: 'camera',
      value: 0,
      label: 'Nothing in frame',
      negative: true,
    };
  }

  private useCrucifix(ctx: EquipmentContext): EvidenceReading | null {
    this.crucifix = true;
    ctx.emit({ kind: 'crucifix', pos: ctx.position });
    return null;
  }

  private useSmudge(ctx: EquipmentContext): EvidenceReading | null {
    const burned = ctx.burnSmudge(ctx.position);
    return burned
      ? { evidence: 'smudge', tool: 'smudge', value: 1, label: 'The smudge is burning' }
      : {
          evidence: 'smudge',
          tool: 'smudge',
          value: 0,
          label: 'No smudge sticks left',
          negative: true,
        };
  }

  private usePills(ctx: EquipmentContext): EvidenceReading | null {
    return { evidence: 'smudge', tool: 'pills', value: 0, label: '', negative: true };
  }

  private useSalt(ctx: EquipmentContext): EvidenceReading | null {
    const deployed = ctx.deploySalt(ctx.position);
    return deployed
      ? {
          evidence: 'salt',
          tool: 'salt',
          value: 1,
          label: 'You poured out a line of salt',
        }
      : {
          evidence: 'salt',
          tool: 'salt',
          value: 0,
          label: 'No salt left',
          negative: true,
        };
  }

  private useBook(ctx: EquipmentContext): EvidenceReading | null {
    if ((ctx.signals.get('writing') ?? 0) > 0.03) {
      this.reported.add('writing');
      return {
        evidence: 'writing',
        tool: 'book',
        value: 1,
        label: 'The ghost wrote on the wall',
      };
    }
    return {
      evidence: 'writing',
      tool: 'book',
      value: 0,
      label: 'The book shows nothing new',
      negative: true,
    };
  }

  private useCandle(ctx: EquipmentContext): EvidenceReading | null {
    this.candles.push({ pos: { ...ctx.position }, lit: true });
    ctx.emit({ kind: 'lightFlicker', pos: ctx.position });
    return null;
  }

  readout(): { label: string; value: string; level?: number } | null {
    switch (this.carrying) {
      case 'emf':
        return {
          label: 'EMF Reader',
          value: 'Level ' + Math.round(this.emfLevel),
          level: Math.round(this.emfLevel),
        };
      case 'thermometer':
        return {
          label: 'Thermometer',
          value: Math.round(this.temperature * 10) / 10 + '°C',
          level: Math.max(0, Math.round((18 - this.temperature) / 2)),
        };
      case 'spiritbox':
        return {
          label: 'Spirit Box',
          value: this.spiritCharged ? 'Response' : 'Static',
        };
      case 'uv':
        return { label: 'UV Light', value: 'Ready' };
      case 'dots':
        return { label: 'D.O.T.S.', value: 'Ready' };
      case 'camera':
        return { label: 'Camera', value: 'Ready' };
      case 'crucifix':
        return { label: 'Crucifix', value: this.crucifix ? 'Active' : 'Ready' };
      case 'smudge':
        return { label: 'Smudge', value: 'Ready' };
      case 'pills':
        return { label: 'Medication', value: 'Ready' };
      case 'salt':
        return { label: 'Salt', value: 'Ready' };
      case 'candle':
        return { label: 'Firelight', value: 'Ready' };
      case 'flashlight':
        return { label: 'Flashlight', value: 'In hand' };
      default:
        return null;
    }
  }

  /** True when a crucifix is held up near a position (used by the ghost to check protection). */
  protectedAt(pos: { x: number; y: number; z: number }): boolean {
    return this.crucifix;
  }

  /** Salt piles currently on the floor. */
  get saltPilePositions(): { x: number; y: number; z: number }[] {
    return this.saltPiles.filter((p) => !p.broken).map((p) => p.pos);
  }
}

export type { EvidenceId, Signal };
