/**
 * Public equipment API. This is the only entry point the rest of the game may import.
 */

export { createEquipmentSystem, DEFAULT_LOADOUT } from './system.js';
export type { EquipmentContext, EquipmentReading, EquipmentSystem } from './types.js';
export { applyUpgrades, upgradeValues } from './upgrades.js';
export type { UpgradeLevels } from './upgrades.js';
