/**
 * Public economy API. This is the only entry point the rest of the game may import.
 */

export { createEconomy } from './economy.js';
export { UPGRADE_CATALOGUE } from './upgrades.js';
export type { Economy, ShopItem, UpgradeDef, EconomySnapshot } from './economy.js';
