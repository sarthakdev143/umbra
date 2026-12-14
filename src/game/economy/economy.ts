/**
 * The between-contract economy: money, the truck shop and the per-tool upgrades.
 *
 * Pure logic only - no rendering, no networking, no audio. A shop menu drives it
 * with `buy` / `sell` / `upgrade`; the match layer drives it with `award`.
 *
 * Money is tracked per player: every investigator owns their own `Economy`, exactly
 * like the real game where each player has their own wallet and gets their own cut
 * of a contract.
 *
 * Prices are the real shop prices (TOOL_DEFS). Upgrade costs are derived from those
 * same prices, so a $65 D.O.T.S. projector is a bigger investment than a $15 candle.
 * The real game has no upgrade system and no selling, so the 50% refund and the
 * upgrade tracks are the clone's own rules (see docs/reference/mechanics.md).
 */

import { CONFIG } from '../../core/config.ts';
import type { Difficulty } from '../../core/types.ts';
import { TOOL_DEFS } from '../data/equipment.ts';
import {
  UPGRADE_CATALOGUE,
  effectValue,
  maxUpgradeLevel,
  nextUpgrade,
  upgradesFor,
} from './upgrades.ts';
import type { UpgradeDef, UpgradeEffectKind } from './upgrades.ts';

export type { UpgradeDef, UpgradeEffect, UpgradeEffectKind } from './upgrades.ts';

/** Fraction of the purchase price returned when an item is sold back. */
export const SELL_REFUND_RATE = 0.5;

/* --------------------------------------------------------------- shop items */

/**
 * One line in the truck shop.
 */
export interface ShopItem {
  /** Tool id, e.g. 'salt'. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Real shop price in dollars. */
  readonly price: number;
  /** How many of this item a player may hold. */
  readonly maxCarry: number;
  readonly glyph: string;
  /** Used up rather than carried away. */
  readonly consumable: boolean;
  /** Runs on a rechargeable battery. */
  readonly battery: boolean;
  /** Can be dropped in the world. */
  readonly droppable: boolean;
}

/**
 * Everything the shop sells: every tool in the roster, including the consumables the
 * real game sells (salt, smudge sticks, candles, sanity pills, crucifixes).
 * Prices and carry limits come straight from TOOL_DEFS.
 */
export const SHOP_CATALOGUE: readonly ShopItem[] = Object.freeze(
  TOOL_DEFS.map((tool) => ({
    id: tool.id,
    name: tool.name,
    description: tool.description,
    price: tool.price,
    maxCarry: tool.maxCarry,
    glyph: tool.glyph,
    consumable: tool.consumable === true,
    battery: tool.battery === true,
    droppable: tool.droppable === true,
  })),
);

/* ---------------------------------------------------------------- snapshots */

/**
 * The plain-JSON form of an economy. It is what gets synced over the network and
 * what gets written to localStorage between sessions.
 */
export interface EconomySnapshot {
  money: number;
  /** Tool id -> how many are owned. */
  owned: Record<string, number>;
  /** Tool id -> upgrade level. */
  upgrades: Record<string, number>;
}

/* ----------------------------------------------------------------- the API */

/**
 * A player's wallet, loadout and upgrade levels.
 */
export interface Economy {
  /** Dollars available. */
  readonly money: number;
  /** Tool id -> how many of that tool are owned. Do not mutate. */
  readonly owned: Record<string, number>;
  /** Tool id -> upgrade level (0 = not upgraded). Do not mutate. */
  readonly upgrades: Record<string, number>;
  /** Buy one more of a tool. False when unaffordable or the carry limit is reached. */
  buy(toolId: string): boolean;
  /** Sell one of a tool back. False when none is owned. */
  sell(toolId: string): boolean;
  /** Buy the next upgrade level of a tool. False when unaffordable or maxed. */
  upgrade(toolId: string): boolean;
  /** Current upgrade level of a tool, 0 when it has none. */
  levelOf(toolId: string): number;
  /** Purchase price of a tool, 0 when the shop does not sell it. */
  priceOf(toolId: string): number;
  /** Cost of the next upgrade level, 0 when there is no further level. */
  upgradeCost(toolId: string): number;
  /** True when the money covers the purchase price of a tool. */
  canAfford(toolId: string): boolean;
  /** Add (or, with a negative amount, take) money. The balance never goes below 0. */
  award(amount: number): void;
  /** A plain-JSON copy of the current state. */
  snapshot(): EconomySnapshot;
  /** Grant one item without paying for it. Host authoritative; still obeys maxCarry. */
  applyPurchase(toolId: string): boolean;
}

/* ------------------------------------------------------------------ payouts */

/**
 * The objective kinds a contract can have. Mirrors ObjectiveKind in src/game/match.ts
 * so the two payout helpers agree; it is redeclared here because the economy may only
 * depend on src/core and src/game/data.
 */
export type EconomyObjective =
  'identify' | 'photo' | 'smudge' | 'hunt' | 'bone' | 'urn' | 'relic' | 'escape';

/**
 * Contract payout, in the same shape as payout() in src/game/match.ts.
 *
 * The base is multiplied by the difficulty, by the objective and by the ghost's own
 * difficulty rating (1-5). The default base is CONFIG.economy.baseReward.
 */
export function contractPayout(
  base: number = CONFIG.economy.baseReward,
  difficulty: Difficulty = 'medium',
  objective: EconomyObjective = 'identify',
  ghostDifficulty = 3,
): number {
  const mult = CONFIG.economy.difficultyMultiplier[difficulty];
  const objBonus =
    objective === 'identify'
      ? 1
      : objective === 'bone' || objective === 'urn'
        ? 1.45
        : 1.2;
  return Math.round(base * mult * objBonus * (0.8 + ghostDifficulty * 0.1));
}

/** One player's share of a contract payout. */
export interface PayoutShare {
  readonly id: string;
  /** Alive players take the full payout, dead players take half. */
  readonly alive: boolean;
}

/**
 * Split a contract payout between the investigators. In the real game a dead player
 * gets half the money of a living one.
 */
export function sharePayout(
  total: number,
  players: readonly PayoutShare[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const player of players) {
    out[player.id] = Math.round(total * (player.alive ? 1 : 0.5));
  }
  return out;
}

/* -------------------------------------------------------------- the economy */

class EconomyImpl implements Economy {
  private cash = 0;
  private readonly stock: Record<string, number> = {};
  private readonly ranks: Record<string, number> = {};

  get money(): number {
    return this.cash;
  }

  get owned(): Record<string, number> {
    return this.stock;
  }

  get upgrades(): Record<string, number> {
    return this.ranks;
  }

  buy(toolId: string): boolean {
    const item = this.itemFor(toolId);
    if (!item) return false;
    if (this.countOf(toolId) >= item.maxCarry) return false;
    if (this.cash < item.price) return false;
    this.cash -= item.price;
    this.stock[toolId] = this.countOf(toolId) + 1;
    return true;
  }

  sell(toolId: string): boolean {
    const item = this.itemFor(toolId);
    if (!item) return false;
    const owned = this.countOf(toolId);
    if (owned <= 0) return false;
    const refund = Math.floor(item.price * SELL_REFUND_RATE);
    if (owned === 1) delete this.stock[toolId];
    else this.stock[toolId] = owned - 1;
    this.cash += refund;
    return true;
  }

  upgrade(toolId: string): boolean {
    const next = nextUpgrade(toolId, this.levelOf(toolId));
    if (!next) return false;
    if (this.cash < next.cost) return false;
    this.cash -= next.cost;
    this.ranks[toolId] = next.level;
    return true;
  }

  levelOf(toolId: string): number {
    return this.ranks[toolId] ?? 0;
  }

  priceOf(toolId: string): number {
    const item = this.itemFor(toolId);
    return item ? item.price : 0;
  }

  upgradeCost(toolId: string): number {
    const next = nextUpgrade(toolId, this.levelOf(toolId));
    return next ? next.cost : 0;
  }

  canAfford(toolId: string): boolean {
    const item = this.itemFor(toolId);
    if (!item) return false;
    return this.cash >= item.price;
  }

  award(amount: number): void {
    if (!Number.isFinite(amount)) return;
    this.cash = Math.max(0, this.cash + Math.round(amount));
  }

  snapshot(): EconomySnapshot {
    return {
      money: this.cash,
      owned: copyCounts(this.stock),
      upgrades: copyCounts(this.ranks),
    };
  }

  applyPurchase(toolId: string): boolean {
    const item = this.itemFor(toolId);
    if (!item) return false;
    if (this.countOf(toolId) >= item.maxCarry) return false;
    this.stock[toolId] = this.countOf(toolId) + 1;
    return true;
  }

  /* ------------------------------------------------- internals (not in the API) */

  /** Load a saved state. Values outside the legal range are clamped. */
  restore(snapshot: EconomySnapshot): void {
    this.cash = Math.max(
      0,
      Math.round(Number.isFinite(snapshot.money) ? snapshot.money : 0),
    );
    for (const key of Object.keys(this.stock)) delete this.stock[key];
    for (const key of Object.keys(this.ranks)) delete this.ranks[key];
    for (const [id, count] of Object.entries(snapshot.owned ?? {})) {
      const item = this.itemFor(id);
      if (!item) continue;
      const legal = Math.max(0, Math.min(item.maxCarry, Math.floor(count)));
      if (legal > 0) this.stock[id] = legal;
    }
    for (const [id, level] of Object.entries(snapshot.upgrades ?? {})) {
      const max = maxUpgradeLevel(id);
      if (max <= 0) continue;
      const legal = Math.max(0, Math.min(max, Math.floor(level)));
      if (legal > 0) this.ranks[id] = legal;
    }
  }

  private itemFor(toolId: string): ShopItem | undefined {
    return SHOP_CATALOGUE.find((item) => item.id === toolId);
  }

  private countOf(toolId: string): number {
    return this.stock[toolId] ?? 0;
  }
}

/**
 * Create a player's economy.
 *
 * `initial` is either the starting amount of money or a saved snapshot to restore
 * (which is how a wallet survives a reload).
 */
export function createEconomy(initial?: number | EconomySnapshot): Economy {
  const economy = new EconomyImpl();
  if (typeof initial === 'number') {
    economy.restore({ money: initial, owned: {}, upgrades: {} });
  } else if (initial) {
    economy.restore(initial);
  }
  return economy;
}

/**
 * The plain-JSON state of an economy: safe to send over the network or to store.
 */
export function toSnapshot(economy: Economy): EconomySnapshot {
  return {
    money: economy.money,
    owned: copyCounts(economy.owned),
    upgrades: copyCounts(economy.upgrades),
  };
}

/**
 * Rebuild an economy from a saved state. Values outside the legal range are clamped:
 * more items than the carry limit, more upgrade levels than the track has, or a
 * negative balance are all corrected.
 */
export function fromSnapshot(snapshot: EconomySnapshot): Economy {
  return createEconomy(snapshot);
}

/** Copy a count map, dropping the entries that are zero. */
function copyCounts(source: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, count] of Object.entries(source)) {
    if (count > 0) out[id] = count;
  }
  return out;
}

/* ------------------------------------------------------ convenience queries */

/**
 * The upgrade levels of one tool, for a shop menu. Same data as UPGRADE_CATALOGUE.
 */
export function upgradeTrack(toolId: string): readonly UpgradeDef[] {
  return upgradesFor(toolId);
}

/**
 * The cumulative effect value of one kind for one tool at one level. Thin wrapper
 * over the catalogue so the economy module is the only import a caller needs.
 */
export function upgradeEffectValue(
  toolId: string,
  kind: UpgradeEffectKind,
  level: number,
): number {
  return effectValue(toolId, kind, level);
}

export { UPGRADE_CATALOGUE };
