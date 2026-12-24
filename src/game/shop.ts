/**
 * The truck shop, moved out of main.ts.
 *
 * The host hands in a view of the state and sinks the shop touches (the live
 * wallet, the authored tool shelf and upgrade tracks, the selected tier's
 * profile, the shop screen and error/toast sinks, and the wallet save hook),
 * so this module owns the catalogue assembly, the buy/upgrade callbacks and
 * their refusal derivation, and needs nothing back from main.ts.
 */

import { t } from './text';

/** The tier slice the shop reads: a no-medication tier forbids the medicine. */
export interface ShopProfile {
  readonly noMedication?: boolean;
}

/** The wallet slice the shop reads and calls. */
export interface ShopEconomy {
  readonly money: number;
  readonly owned: Record<string, number>;
  buy(toolId: string, tier?: { readonly noMedication?: boolean }): boolean;
  upgrade(toolId: string, tier?: { readonly noMedication?: boolean }): boolean;
  levelOf(toolId: string): number;
  upgradeCost(toolId: string): number;
  canAfford(toolId: string): boolean;
}

/** One tool on the shop shelf, as authored in the data table. */
export interface ShopTool {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly price: number;
  readonly maxCarry: number;
}

/** One rung of an upgrade track, as the economy module names it. */
export interface ShopUpgrade {
  readonly tool: string;
  readonly level: number;
}

/** One row the shop screen draws. */
export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
  owned: number;
  maxCarry: number;
  upgradeLevel: number;
  maxLevel: number;
  upgradeCost: number;
  canAfford: boolean;
  canUpgrade: boolean;
}

/** The host state and sinks the truck shop reads or calls. */
export interface ShopView {
  /** The live wallet, when one is loaded. */
  economy(): ShopEconomy | null | undefined;
  /** The authored tool shelf. */
  catalogue(): readonly ShopTool[];
  /** The upgrade tracks the per-tool level caps come from. */
  upgrades(): readonly ShopUpgrade[];
  /** The selected tier's profile, when there is one. */
  profile(): ShopProfile | null | undefined;
  /** Draw the shop for the player, with the buy and upgrade callbacks. */
  showShop(
    money: number,
    items: ShopItem[],
    onBuy: (id: string) => void,
    onUpgrade: (id: string) => void,
  ): void;
  /** Show a failure in the lobby, where the player can see it. */
  setLobbyError(message: string): void;
  /** Show a short line to the player. */
  toast(message: string): void;
  /** Persist the wallet after a purchase changed it. */
  saveWallet(): void;
}

/**
 * What the shop says about a tool on the tier the player is on.
 *
 * The copy has to be true for the tier in front of the player: the medicine
 * does nothing on the tier that forbids it, and a row that sells a pill
 * without saying so is the shop lying to the player. The pill still costs
 * what it costs - the wallet is the player's, and the medicine is worth
 * something on any other tier - but the row says what it does tonight.
 */
export function shopCopy(
  toolId: string,
  description: string,
  profile: ShopProfile | null | undefined,
): string {
  if (toolId === 'pills' && profile?.noMedication) {
    return t('shop.copy.noMedication', { description });
  }
  return description;
}

/**
 * The truck shop. Prices and carry limits come from the authored equipment table and
 * the upgrade tracks from the economy module.
 */
export function openShop(view: ShopView): void {
  const eco = view.economy();
  if (!eco) {
    // The shop without a wallet. The player is told, instead of clicking a
    // button that does nothing at all.
    console.warn('[main] no economy, so the truck shop cannot be opened');
    view.setLobbyError(t('shop.error.noWallet'));
    return;
  }
  const catalogue = view.catalogue();
  const maxLevels = new Map<string, number>();
  for (const u of view.upgrades()) {
    maxLevels.set(u.tool, Math.max(maxLevels.get(u.tool) ?? 0, u.level));
  }
  const items = catalogue.map((tool) => {
    const level = eco.levelOf(tool.id);
    const maxLevel = maxLevels.get(tool.id) ?? 0;
    const cost = eco.upgradeCost(tool.id);
    return {
      id: tool.id,
      name: tool.name,
      description: shopCopy(tool.id, tool.description, view.profile()),
      price: tool.price,
      owned: eco.owned[tool.id] ?? 0,
      maxCarry: tool.maxCarry,
      upgradeLevel: level,
      maxLevel,
      upgradeCost: cost,
      canAfford: eco.canAfford(tool.id),
      canUpgrade: maxLevel > 0 && level < maxLevel && eco.money >= cost,
    };
  });
  view.showShop(
    eco.money,
    items,
    (id) => {
      if (view.economy()?.buy(id, view.profile() ?? undefined)) {
        view.saveWallet();
        openShop(view);
        return;
      }
      // A refused buy is named, not swallowed: the buttons are normally
      // disabled into these states, so a refusal reaching here is a state
      // that moved under the click - say which wall it hit.
      const eco = view.economy();
      const tool = catalogue.find((entry) => entry.id === id);
      if (id === 'pills' && view.profile()?.noMedication) {
        view.toast(t('shop.refused.noMedication'));
      } else if (tool && (eco?.owned[id] ?? 0) >= tool.maxCarry) {
        view.toast(t('shop.refused.maxed'));
      } else if (eco && !eco.canAfford(id)) {
        view.toast(t('shop.refused.cash'));
      } else {
        view.toast(t('shop.refused.generic'));
      }
    },
    (id) => {
      if (view.economy()?.upgrade(id, view.profile() ?? undefined)) {
        view.saveWallet();
        openShop(view);
        return;
      }
      const eco = view.economy();
      const maxLevel = maxLevels.get(id) ?? 0;
      if (id === 'pills' && view.profile()?.noMedication) {
        view.toast(t('shop.refused.noMedication'));
      } else if (maxLevel > 0 && eco && eco.levelOf(id) >= maxLevel) {
        view.toast(t('shop.refused.maxRank'));
      } else if (eco && eco.money < eco.upgradeCost(id)) {
        view.toast(t('shop.refused.cash'));
      } else {
        view.toast(t('shop.refused.generic'));
      }
    },
  );
}
