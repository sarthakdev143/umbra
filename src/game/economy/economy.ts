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
 * THE WALLET OWNS THE CONSUMABLES. A bag of salt, a stick of incense and a pill
 * are bought here and thrown in the building, so the count of what the
 * investigator has left is kept here as well: a purchase adds the uses of a
 * container and a throw takes one away. The counters used to be flat numbers
 * in the game loop, so a player paid for salt and threw the same three piles
 * every night no matter what they bought.
 *
 * Prices are the real shop prices (TOOL_DEFS). Upgrade costs are derived from those
 * same prices, so a $65 D.O.T.S. projector is a bigger investment than a $15 candle.
 * The real game has no upgrade system and no selling, so the 50% refund and the
 * upgrade tracks are the clone's own rules (see docs/reference/mechanics.md).
 */

import type { Difficulty } from '../../core/types.js';
import { TOOL_DEFS } from '../data/equipment.ts';
import { DEFAULT_LOADOUT } from '../equipment/system.js';
import { tierTools } from '../rules/difficulty.ts';
import { UPGRADE_CATALOGUE, maxUpgradeLevel, nextUpgrade } from './upgrades.ts';

export type { UpgradeDef, UpgradeEffect, UpgradeEffectKind } from './upgrades.ts';

/** Fraction of the purchase price returned when an item is sold back. */
export const SELL_REFUND_RATE = 0.5;

/**
 * How many uses one container of a consumable gives.
 *
 * The shop sells containers and the investigator throws uses, so the two have
 * to be told apart: the shop's own copy says a container of salt is two
 * uses, and a purchase has to add two uses and not one.
 *
 * The candle and the crucifix are here for the same reason - one flame is one
 * burn, one raise is one crucifix - and the equipment layer spends both
 * through the context's `spend` hook.
 */
export const USES_PER_CONTAINER: Readonly<Record<string, number>> = {
  salt: 2,
  smudge: 1,
  candle: 1,
  crucifix: 1,
  pills: 1,
};

/**
 * How many uses one container of the tool gives. Zero for a tool that is not
 * a consumable: a flashlight is not thrown, so it has no uses.
 */
export function usesPerContainer(toolId: string): number {
  return USES_PER_CONTAINER[toolId] ?? 0;
}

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

/**
 * The tools the wallet recognises: everything the shop sells, and everything
 * a tier hands out.
 *
 * The tier table is the source of truth for the kit, so a tool a tier gives
 * the team is a tool the wallet owns even when the shop does not stock it.
 * A wallet that knows only the shop's catalogue would quietly drop such a
 * tool, and the wallet and the tier would disagree about what the team has.
 */
const KNOWN_TOOLS: ReadonlySet<string> = new Set([
  ...SHOP_CATALOGUE.map((item) => item.id),
  ...tierTools(),
]);

/**
 * The kit the truck hands out at the start of a contract.
 *
 * The nine tools the investigator starts the night with, and the crucifix
 * that holds a hunting ghost off: the tool that holds a hunting ghost off
 * belongs to every investigator, because the ghost is simulated on the host
 * and an investigator who cannot raise one cannot help the team hold it off.
 *
 * The kit lives here, in the wallet's own module, because the wallet is what
 * owns it. The kit goes into the wallet as well as into the hand, so the
 * shop, the wallet and the loadout agree about what the player has - and
 * the salt in it comes with the uses its container promises, which is what
 * makes the counter the investigator throws from the wallet's counter.
 */
export const TRUCK_KIT: readonly string[] = [...DEFAULT_LOADOUT, 'crucifix'];

/* ---------------------------------------------------------------- snapshots */

/**
 * The plain-JSON form of an economy. It is what gets synced over the network and
 * what gets written to localStorage between sessions.
 */
export interface EconomySnapshot {
  money: number;
  /** Tool id -> how many are owned. */
  owned: Record<string, number>;
  /**
   * Tool id -> how many uses of that consumable are left.
   *
   * The wallet owns the consumables: what the player has is what they can
   * throw. A purchase adds the uses of one container and a throw takes one
   * away, so the counter and the purchase cannot disagree.
   */
  uses?: Record<string, number>;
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
  /**
   * True when this snapshot cannot prove which nights it already paid
   * for (written before paidContracts existed). Absent paidContracts is
   * UNKNOWN, not empty: the first payout presented after such a restore
   * is recorded and refused (it may be the replay of a night credited
   * before the field existed), and paying resumes from the next night.
   * Present-but-empty is a fresh wallet and pays at once.
   */
  paidUnknown?: boolean;
  /**
   * The tool ids a kit grant has already handed this wallet, ever.
   *
   * A grant happens once per id: selling a granted item does not make the
   * next grant hand it back, and thrown consumable uses are never refilled
   * by a grant. Absent in snapshots written before the grant-once rule;
   * `restore` then treats everything the wallet owned at that point as
   * already granted, so an old wallet cannot re-enter the free loop.
   */
  granted?: string[];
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
  /** Tool id -> how many uses of that consumable are left. Do not mutate. */
  readonly uses: Record<string, number>;
  /** Tool id -> upgrade level (0 = not upgraded). Do not mutate. */
  readonly upgrades: Record<string, number>;
  /**
   * How many uses of a consumable the player has left.
   *
   * This is the counter the investigator throws from: what the wallet has is
   * what the investigator can throw, so a purchase has to raise it and a
   * throw has to take from it.
   */
  usesLeft(toolId: string): number;
  /**
   * Spend one use of a consumable.
   *
   * False when there is none left, so the caller refuses the throw instead
   * of throwing something the player never paid for.
   */
  spend(toolId: string): boolean;
  /**
   * Buy one more of a tool. False when unaffordable, at the carry limit,
   * or when the tool's effect is disabled on the selected tier (pills on
   * a no-medication tier - the only item effect a tier disables).
   */
  buy(toolId: string, tier?: { readonly noMedication?: boolean }): boolean;
  /** Sell one of a tool back. False when none is owned. */
  sell(toolId: string): boolean;
  /**
   * Buy the next upgrade level of a tool. False when unaffordable, maxed,
   * or when the tool's effect is disabled on the selected tier (pills on
   * a no-medication tier, as buy).
   */
  upgrade(toolId: string, tier?: { readonly noMedication?: boolean }): boolean;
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
   * The grant is free, it never breaks the carry limit, and it happens
   * once per tool id, ever: a tool the player already owns is recorded as
   * granted without adding stock or uses, thrown consumable uses are not
   * refilled, and a granted item that was sold must be bought back.
   *
   * Returns the ids the grant could not take. A tool is refused only when it
   * is not a tool at all, or when the shop's carry limit for it is already
   * full, and a refusal is reported rather than swallowed: a kit that is
   * quietly missing from the wallet is a kit the shop and the loadout
   * disagree about.
   */
  grantKit(ids: readonly string[]): readonly string[];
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
  /** The whole night's payout: the sum of every player's share. */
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
  readonly contractId: string;
  /** How the award was made up, when the host published one. */
  readonly breakdown?: Readonly<Record<string, number>>;
}

/**
 * Every investigator's amount from one contract payout.
 *
 * The award is PER PLAYER, not a pot to split: `total` is one living
 * investigator's whole breakdown, and every living player receives that
 * identical amount whatever the party size. A dead player receives the
 * same breakdown WITHOUT the survival component (`total -
 * survivalComponent`) - being caught loses the survival bonus, not the
 * night's earnings. Bots are ordinary entries in `players` and take
 * their own shares exactly like anyone else.
 */
export function sharePayout(
  total: number,
  players: readonly PayoutShare[],
  survivalComponent = 0,
): Record<string, number> {
  const living = Math.max(0, Math.round(total));
  const dead = Math.max(0, living - Math.max(0, Math.round(survivalComponent)));
  const out: Record<string, number> = {};
  for (const player of players) {
    out[player.id] = player.alive ? living : dead;
  }
  return out;
}

/**
 * Build the payout the host publishes.
 *
 * `total` is one living investigator's breakdown; `shares[id]` is that
 * player's own amount (dead players lose only the survival component),
 * and the published `total` is the sum of the shares - the whole night's
 * payout across the party. Every machine applies its own share to its
 * own wallet.
 */
export function publishPayout(
  total: number,
  players: readonly PayoutShare[],
  contractId: string,
  survivalComponent = 0,
): PublishedPayout {
  const shares = sharePayout(total, players, survivalComponent);
  return {
    total: Object.values(shares).reduce((sum, share) => sum + share, 0),
    shares,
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

/* -------------------------------------------------------------- the economy */

class EconomyImpl implements Economy {
  private cash = 0;
  private readonly stock: Record<string, number> = {};
  /**
   * The uses of each consumable the player has left.
   *
   * The wallet owns the consumables, so the counter the investigator throws
   * from lives here: a purchase adds the uses of a container and a throw
   * takes one away.
   */
  private readonly left: Record<string, number> = {};
  private readonly ranks: Record<string, number> = {};
  /**
   * The contracts this wallet has already been paid for.
   *
   * The payout travels with the id of the night it belongs to, and the
   * wallet refuses an id it has paid before: the same contract is never
   * paid twice, however many times the message arrives.
   */
  private readonly paidContracts = new Set<string>();
  /** Snapshot predates paidContracts: first payout is recorded, not credited. */
  private paidUnknown = false;
  /**
   * The tool ids a kit grant has already handed this wallet, ever.
   *
   * Grant-once-ever: a grant adds an id here on success and never grants
   * it again, so selling a granted item requires repurchase and thrown
   * consumable uses stay thrown until the player buys more.
   */
  private readonly granted = new Set<string>();

  get money(): number {
    return this.cash;
  }

  get owned(): Record<string, number> {
    return this.stock;
  }

  get uses(): Record<string, number> {
    return this.left;
  }

  /**
   * How many uses of a consumable the player has left.
   */
  usesLeft(toolId: string): number {
    return this.left[toolId] ?? 0;
  }

  /**
   * Spend one use of a consumable.
   *
   * False when there is none left: the throw is refused rather than allowed
   * on something the player never paid for.
   */
  spend(toolId: string): boolean {
    const left = this.usesLeft(toolId);
    if (left <= 0) return false;
    this.left[toolId] = left - 1;
    return true;
  }

  /**
   * Add (or, with a negative amount, take) uses of a consumable.
   */
  private addUses(toolId: string, amount: number): void {
    if (!amount) return;
    const next = this.usesLeft(toolId) + amount;
    if (next <= 0) delete this.left[toolId];
    else this.left[toolId] = next;
  }

  get upgrades(): Record<string, number> {
    return this.ranks;
  }

  buy(toolId: string, tier?: { readonly noMedication?: boolean }): boolean {
    const item = this.itemFor(toolId);
    if (!item) return false;
    // Pills on a no-medication tier can never take effect that night:
    // refuse before any money moves. (Uses would persist to a later
    // tier, but a purchase made for tonight must not silently defer.)
    if (toolId === 'pills' && tier?.noMedication === true) return false;
    if (this.countOf(toolId) >= item.maxCarry) return false;
    if (this.cash < item.price) return false;
    this.cash -= item.price;
    this.stock[toolId] = this.countOf(toolId) + 1;
    // A consumable is bought as a container and thrown as a use, so the
    // purchase has to bring the uses with it: the player paid for them.
    this.addUses(toolId, usesPerContainer(toolId));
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
    // A container that goes back to the shop takes its uses with it.
    this.addUses(toolId, -usesPerContainer(toolId));
    this.cash += refund;
    return true;
  }

  upgrade(toolId: string, tier?: { readonly noMedication?: boolean }): boolean {
    // Pills here would only ever take effect on a later night; refuse
    // before money moves, as buy does.
    if (toolId === 'pills' && tier?.noMedication === true) return false;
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
    // The contract id is required: a payout without one cannot be guarded
    // against paying the same night twice, so it is refused outright.
    const contractId = typeof payout.contractId === 'string' ? payout.contractId : '';
    if (!contractId) return 0;
    if (this.paidContracts.has(contractId)) return 0;
    const share = payoutShare(payout, playerId);
    if (share <= 0) return 0;
    if (this.paidUnknown) {
      // Legacy save with no paidContracts record: this presentation may
      // be a replay of a night credited before the field existed (the
      // host only ever presents the current contract, so a first credit
      // here could still be that night again). Record it, credit
      // nothing, and pay normally from the next night on.
      this.paidUnknown = false;
      this.paidContracts.add(contractId);
      return 0;
    }
    this.paidContracts.add(contractId);
    this.award(share);
    return share;
  }

  grantKit(ids: readonly string[]): readonly string[] {
    const refused: string[] = [];
    for (const id of ids) {
      // A thing that is not a tool is refused, and the refusal is reported:
      // the wallet does not pretend to own something that is not there.
      if (!KNOWN_TOOLS.has(id)) {
        refused.push(id);
        continue;
      }
      // Grant-once-ever: an id a grant has already handed out is never
      // granted again. Selling a granted item therefore requires
      // repurchase at shop price, and a sold item cannot be farmed by
      // selling it back every contract. Bought items are unaffected:
      // `buy` does not touch this set.
      if (this.granted.has(id)) continue;
      // A tool the player already owns (bought, or otherwise held) has
      // its kit promise fulfilled without adding stock or uses: the
      // grant is recorded so it cannot add a free container later, and
      // thrown consumable uses are NOT refilled — consumables are
      // containers the player buys, uses deplete until repurchase.
      if (this.countOf(id) > 0) {
        this.granted.add(id);
        continue;
      }
      const item = this.itemFor(id);
      // A tool the shop sells is taken the way every other tool is: free,
      // the uses its container promises included, and never past the
      // carry limit.
      if (item) {
        if (!this.applyPurchase(id)) {
          refused.push(id);
          continue;
        }
        this.granted.add(id);
        continue;
      }
      // A tool a tier hands out but the shop does not sell is still granted:
      // the tier table decides what the team has.
      this.stock[id] = this.countOf(id) + 1;
      this.granted.add(id);
    }
    return refused;
  }

  snapshot(): EconomySnapshot {
    return {
      money: this.cash,
      owned: copyCounts(this.stock),
      uses: copyUses(this.left),
      upgrades: copyCounts(this.ranks),
      paidContracts: [...this.paidContracts],
      paidUnknown: this.paidUnknown,
      granted: [...this.granted],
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
    this.addUses(toolId, usesPerContainer(toolId));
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
      // A tool a tier hands out is kept even when the shop does not sell
      // it: the kit the team was given has to survive the reload.
      if (!item && !KNOWN_TOOLS.has(id)) continue;
      const limit = item ? item.maxCarry : Number.POSITIVE_INFINITY;
      const legal = Math.max(0, Math.min(limit, Math.floor(count)));
      if (legal > 0) this.stock[id] = legal;
    }
    // The uses of the consumables come back with the rest of the wallet, so
    // a reload cannot take the salt away from an investigator who has paid
    // for it. A wallet written down before the uses were kept is given a
    // full set of the containers it owns, so a returning player is not left
    // holding a bag of salt they cannot throw.
    for (const id of Object.keys(this.stock)) {
      const per = usesPerContainer(id);
      if (per <= 0) continue;
      const saved = (snapshot.uses ?? {})[id];
      const uses =
        typeof saved === 'number' && Number.isFinite(saved)
          ? Math.max(0, Math.floor(saved))
          : this.countOf(id) * per;
      const legal = Math.max(0, Math.min(uses, this.countOf(id) * per));
      // The zero is kept on purpose: a container that has been thrown is not
      // the same as a container the wallet has never heard of, and the
      // difference is what tells a full set of uses from an empty one.
      this.left[id] = legal;
    }
    for (const [id, level] of Object.entries(snapshot.upgrades ?? {})) {
      const max = maxUpgradeLevel(id);
      if (max <= 0) continue;
      const legal = Math.max(0, Math.min(max, Math.floor(level)));
      if (legal > 0) this.ranks[id] = legal;
    }
    // The contracts already paid for come back with the rest of the
    // wallet, so a reload cannot pay the same night a second time. A
    // snapshot with NO paidContracts field at all is not an empty guard:
    // it predates the field, so nothing in it proves any night unpaid -
    // mark unknown and let applyPayout spend that doubt on the first
    // presentation. Present-but-empty is a fresh wallet, pays at once.
    this.paidUnknown = snapshot.paidUnknown ?? snapshot.paidContracts === undefined;
    for (const id of snapshot.paidContracts ?? []) {
      if (typeof id !== 'string' || !id) continue;
      this.paidContracts.add(id);
    }
    // The grant-once set comes back too, so a reload cannot resurrect a
    // sold starter item. A snapshot written before the set existed has
    // no `granted`: everything the wallet owned when it was written
    // counts as already granted (backward-compatible default), so an
    // upgraded wallet cannot re-enter the sell-and-regrant loop.
    this.granted.clear();
    if (Array.isArray(snapshot.granted)) {
      for (const id of snapshot.granted) {
        if (typeof id !== 'string' || !id || !KNOWN_TOOLS.has(id)) continue;
        this.granted.add(id);
      }
    } else {
      for (const id of Object.keys(this.stock)) this.granted.add(id);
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
    // A fresh wallet: paidContracts present-but-empty, never unknown.
    economy.restore({ money: initial, owned: {}, upgrades: {}, paidContracts: [] });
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
    uses: copyUses(economy.uses),
    upgrades: copyCounts(economy.upgrades),
    paidContracts: [...economy.paidContractList()],
    granted: [...(economy.snapshot().granted ?? [])],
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

/**
 * Copy a count map, keeping the entries that are zero.
 *
 * The uses of a consumable are the exception: a container that has been
 * thrown is written down as zero, because a zero says "the player has the
 * container and has used it" and a missing entry says "the wallet has never
 * heard of it". The two are different nights for the same player.
 */
function copyUses(source: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, count] of Object.entries(source)) {
    out[id] = count;
  }
  return out;
}

export { UPGRADE_CATALOGUE };
