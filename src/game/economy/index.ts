/**
 * Public economy API. This is the only entry point the rest of the game may import.
 */

export { createEconomy, publishPayout, payoutShare, sharePayout } from './economy.js';
export { UPGRADE_CATALOGUE } from './upgrades.js';
export type {
  Economy,
  EconomySnapshot,
  PublishedPayout,
  PayoutShare,
  ShopItem,
  UpgradeDef,
} from './economy.js';
