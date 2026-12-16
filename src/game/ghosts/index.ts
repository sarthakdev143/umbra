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
