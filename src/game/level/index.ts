/**
 * Public interface of the level generator.
 *
 * Only these exports may be imported by other modules.
 */

export type {
  LevelData,
  LevelAtmosphere,
  PlacedRoom,
  Rect,
  SurfaceKind,
} from './types';
export type { NavGrid } from '../data/schema';

export { generateLevel, applyLevelAtmosphere } from './generator';
export {
  buildNavGrid,
  findPath,
  getFloorNavGrid,
  cellToWorld,
  isWalkable,
  NAV_CELL,
} from './navgrid';
