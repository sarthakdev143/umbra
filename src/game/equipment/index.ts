/**
 * Public equipment API. This is the only entry point the rest of the game may import.
 */

export { createEquipmentSystem, DEFAULT_LOADOUT } from './system.js';
export type { EquipmentContext, EquipmentReading, EquipmentSystem } from './types.js';
export {
  applyUpgrades,
  catalogueMismatches,
  upgradeValues,
  BASE_RANGE,
  PUBLISHED_RANGE,
  TOOL_STATS,
} from './upgrades.js';
export type {
  CatalogueMismatch,
  ToolStatName,
  ToolStatOf,
  ToolWithStats,
  UpgradeLevels,
} from './upgrades.js';
