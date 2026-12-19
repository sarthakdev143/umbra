/**
 * Public surface of the ghost AI.
 *
 * The session creates one controller per ghost and drives it every frame:
 *
 *   const ghost = createGhostController(def, ctx);
 *   ghost.update(dt, ctx);
 *   const snapshot = ghost.state;
 */

export { createGhostController } from './controller.js';
export type { GhostController, GhostContext } from './types.js';

/**
 * The camera and the ghost.
 *
 * The equipment layer cannot see the ghost controller, so the host asks
 * `isVisibleToCamera(ghost)` and hands the equipment the answer as
 * `ghostVisibleToCamera` on the equipment context. A ghost that has
 * just been filmed is told about it with `ghost.noteFilmed()`.
 */
export { applySmudge, isVisibleToCamera } from './controller.js';
export {
  EVIDENCE_SIGNAL_IDS,
  IDENTIFYING_EVIDENCE_COUNT,
  identifyingEvidence,
} from './evidence.js';
export { dist2D, dist3D, hasLineOfSight, roomAt } from './util.js';

/**
 * Which building the ghost is in, and the rooms that building says its
 * ghost prefers.
 *
 * The level is built from a map, and the map's own table carries the rooms
 * the building's ghost prefers (MapSpec.activityRooms).
 */
export { buildingActivityRooms, mapForLevel, type BuildingRooms } from './building.js';

/**
 * The rooms a ghost prefers: the building's own rooms when the building
 * says so, and the ghost's own rooms when it does not. That rule lives in
 * one place, and this is where it is published from.
 */
export { isPreferredRoom, ownRoomTypes, preferredRoomTypes } from './behaviours.js';

/**
 * How the ghost is seen.
 *
 * The rules that decide whether the ghost is there at all: it is invisible
 * while it walks the building, it manifests when it hunts and when it
 * performs an event, and only the D.O.T.S. silhouette in the torch beam
 * finds it in between.
 */
export {
  NEAR_SIGHT,
  beamStrength,
  resolveVisibility,
  visibleFlag,
} from './presence.js';
