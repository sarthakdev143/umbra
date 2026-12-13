/**
 * Barrel for the game data layer.
 *
 * Every other module imports the data tables from here:
 *   import { GHOST_ROSTER, getGhost } from '../game/data';
 *
 * The explicit ".ts" extensions let Node load this barrel directly with
 *   node --experimental-strip-types
 * (Node's type stripping requires fully specified relative specifiers).
 */

export * from './ghosts.ts';
export * from './equipment.ts';
export * from './evidence.ts';
export * from './maps.ts';
