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

export { applySmudge, isVisibleToCamera } from './controller.js';
export {
  EVIDENCE_SIGNAL_IDS,
  IDENTIFYING_EVIDENCE_COUNT,
  identifyingEvidence,
} from './evidence.js';
export { dist2D, dist3D, hasLineOfSight, roomAt } from './util.js';
