/**
 * Public objectives API. This is the only entry point the rest of the game may
 * import.
 *
 * The objective system owns the physical half of a contract: the bone, the
 * urn, the relic and the keys that a player has to find, carry out of the
 * building and (for the bone and the urn) protect from the ghost.
 *
 * The rules table (./rules.ts) owns the other half: what each of the eight
 * kinds of contract is, what finishes it, and which tiers offer it.
 */

export { createObjectiveSystem, hintRange } from './system.js';
/**
 * The clearance between the model and the floor.
 *
 * The item lies on the floor, not in it: the model needs a little room so
 * it does not z-fight with the floorboards, and the objective system
 * settles it exactly this far above the floor. It is published here
 * because the contract has to say where the item actually lies, and the
 * place it lies is the floor plus this, not the floor.
 */
export { ITEM_FLOOR_CLEARANCE } from './item.js';
export {
  OBJECTIVE_KINDS,
  OBJECTIVE_RULES,
  PHYSICAL_OBJECTIVE_KINDS,
  isPhysicalObjective,
  objectiveIsOffered,
  objectiveRule,
  objectiveRulesAudit,
} from './rules.js';

export type { ObjectiveKind, ObjectiveRoute, ObjectiveRule } from './rules.js';
export type { ObjectiveSystem, ObjectiveItem, ObjectiveContext } from './system.js';
