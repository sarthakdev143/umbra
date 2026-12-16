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
