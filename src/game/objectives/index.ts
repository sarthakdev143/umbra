/**
 * Public objectives API. This is the only entry point the rest of the game may
 * import.
 *
 * The objective system owns the physical half of a contract: the bone, the urn
 * and the relic that a player has to find, carry out of the building and (for
 * the bone and the urn) protect from the ghost.
 */

export { createObjectiveSystem } from './system.js';
export type { ObjectiveSystem, ObjectiveItem, ObjectiveContext } from './system.js';
