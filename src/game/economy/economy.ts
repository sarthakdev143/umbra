/**
 * The between-contract economy: money, the truck shop and the per-tool upgrades.
 *
 * Pure logic only - no rendering, no networking, no audio. A shop menu drives it
 * with `buy` / `sell` / `upgrade`; the match layer drives it with `award` and
 * `applyPayout`.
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

import { TOOL_DEFS } from '../data/equipment.ts';
import { UPGRADE_CATALOGUE, maxUpgradeLevel, nextUpgrade } from './upgrades.ts';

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
  /**
   * The contracts this wallet has already been paid for.
   *
   * The guard that stops a machine paying the same night twice has to
   * survive a reload as well, or a player who refreshes the page could be
   * paid for a night they have already been paid for.
   */
  paidContracts?: string[];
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
  /**
   * Take this machine's share of a contract payout the host published.
   *
   * Returns the amount credited, 0 when this machine is not in the split.
   * The contract id in the payout is the guard: the same night is never
   * paid twice.
   */
  applyPayout(payout: PublishedPayout, playerId: string): number;
  /**
   * Grant a set of tools without payment.
   *
   * The challenge tier hands the team the whole kit at the start of the
   * contract, so the tools have to be in the wallet as well as in the hand.
   * The grant is free, it never breaks the carry limit, and it only fills a
   * gap: a tool the player already owns is left as it is, so granting the
   * kit again does not pile the stock up.
   */
  grantKit(ids: readonly string[]): void;
  /** A plain-JSON copy of the current state. */
  snapshot(): EconomySnapshot;
  /** The contracts this wallet has already been paid for. */
  paidContractList(): readonly string[];
  /** Grant one item without paying for it. Host authoritative; still obeys maxCarry. */
  applyPurchase(toolId: string): boolean;
}

/* ------------------------------------------------------------------ payouts */

/** One player's share of a contract payout. */
export interface PayoutShare {
  readonly id: string;
  /** Alive players take the full payout, dead players take half. */
  readonly alive: boolean;
}

/**
 * A contract payout the host published to the room.
 *
 * The wallet is personal - every machine keeps its own - so the host cannot
 * credit everybody's balance out of its own game. It publishes the split, and
 * every machine takes the share that belongs to it.
 */
export interface PublishedPayout {
  /** The whole payout, before it was split. */
  readonly total: number;
  /** Player id -> the dollars that player takes. */
  readonly shares: Readonly<Record<string, number>>;
  /**
   * The contract this payout belongs to.
   *
   * The id is the guard that stops a machine paying the same night twice: a
   * payout that arrives twice, or one left over from an earlier contract,
   * must not pay again.
   */
  readonly contractId?: string;
  /** How the award was made up, when the host published one. */
  readonly breakdown?: Readonly<Record<string, number>>;
}

/**
 * Split a contract payout between the investigators.
 *
 * In the real game a dead player gets half the money of a living one. The
 * split has to add up to the whole award: a living investigator takes a
 * full share and a dead one half of it, so one share is worth
 * total / (2 * living + dead) half-dollars.
 *
 * The shares are whole dollars, so the split is made in half-shares - two
 * for a living investigator, one for a dead one - and the rounding is left
 * on the last living investigator's share. That is the one share that can
 * differ from the others by a dollar or two; every other share is exactly
 * the same, and the shares add up to the whole award.
 */
export function sharePayout(
  total: number,
  players: readonly PayoutShare[],
): Record<string, number> {
  const amount = Math.max(0, Math.round(total));
  const out: Record<string, number> = {};
  if (players.length === 0) return out;
  const alive = players.filter((player) => player.alive);
  const dead = players.filter((player) => !player.alive);
  if (alive.length === 0) {
    // Nobody is standing: the award is split between the dead.
    const each = Math.floor(amount / dead.length);
    let rest = amount - each * dead.length;
    for (const player of dead) {
      out[player.id] = each + (rest > 0 ? 1 : 0);
      if (rest > 0) rest--;
    }
    return out;
  }
  const half = Math.round(amount / (alive.length * 2 + dead.length));
  const living = half * 2;
  for (const player of alive) out[player.id] = living;
  for (const player of dead) out[player.id] = half;
  // The rounding rests on the last living investigator's share, so the
  // split adds up to the whole award.
  const last = alive[alive.length - 1];
  const sum = alive.length * living + dead.length * half;
  out[last.id] = Math.max(0, living + (amount - sum));
  return out;
}

/**
 * Build the payout the host publishes: the whole contract reward and the
 * split every machine applies to its own wallet.
 */
export function publishPayout(
  total: number,
  players: readonly PayoutShare[],
  contractId?: string,
): PublishedPayout {
  return {
    total: Math.round(total),
    shares: sharePayout(total, players),
    contractId,
  };
}

/**
 * The share one player takes of a published payout. Zero when the player is
 * not part of the split.
 */
export function payoutShare(payout: PublishedPayout, playerId: string): number {
  const share = payout.shares[playerId];
  if (typeof share !== 'number' || !Number.isFinite(share)) return 0;
  return Math.round(share);
}
/**
 * The line the results screen shows about a contract's money.
 *
 * The screen and the wallet have to say the same thing, so the screen takes
 * the number from the payout the wallet was credited from rather than
 * working it out a second time.
 */
export function payoutStatement(
  payout: PublishedPayout | null,
  playerId: string,
): string {
  if (!payout || payout.total <= 0) return 'The contract paid nothing.';
  const share = payoutShare(payout, playerId);
  if (share <= 0) return 'The contract paid $' + payout.total + '.';
  if (share === payout.total) {
    return 'The contract paid $' + payout.total + '.';
  }
  return (
    'The contract paid $' +
    payout.total +
    '. Your share was $' +
    share +
    ', and the rest went to the team.'
  );
}

/* -------------------------------------------------------------- the economy */

class EconomyImpl implements Economy {
  private cash = 0;
  private readonly stock: Record<string, number> = {};
  private readonly ranks: Record<string, number> = {};
  /**
   * The contracts this wallet has already been paid for.
   *
   * The payout travels with the id of the night it belongs to, and the
   * wallet refuses an id it has paid before: the same contract is never
   * paid twice, however many times the message arrives.
   */
  private readonly paidContracts = new Set<string>();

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

  applyPayout(payout: PublishedPayout, playerId: string): number {
    // A payout without a contract id cannot be guarded, so it is not
    // guarded: the empty string is not a contract, and treating it as one
    // stopped every later payment dead.
    const contractId = typeof payout.contractId === 'string' ? payout.contractId : '';
    if (contractId && this.paidContracts.has(contractId)) return 0;
    const share = payoutShare(payout, playerId);
    if (share <= 0) return 0;
    if (contractId) this.paidContracts.add(contractId);
    this.award(share);
    return share;
  }

  grantKit(ids: readonly string[]): void {
    for (const id of ids) {
      // The kit is the roster, so a tool the player already owns is left
      // as it is; the grant fills the gaps and never breaks the carry
      // limit.
      if (this.countOf(id) > 0) continue;
      this.applyPurchase(id);
    }
  }

  snapshot(): EconomySnapshot {
    return {
      money: this.cash,
      owned: copyCounts(this.stock),
      upgrades: copyCounts(this.ranks),
      paidContracts: [...this.paidContracts],
    };
  }

  /**
   * The contracts this wallet has already been paid for.
   */
  paidContractList(): readonly string[] {
    return [...this.paidContracts];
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
    // The contracts already paid for come back with the rest of the
    // wallet, so a reload cannot pay the same night a second time.
    for (const id of snapshot.paidContracts ?? []) {
      if (typeof id !== 'string' || !id) continue;
      this.paidContracts.add(id);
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
    paidContracts: [...economy.paidContractList()],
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

export { UPGRADE_CATALOGUE };
