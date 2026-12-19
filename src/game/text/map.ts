/**
 * The floor plan.
 *
 * The plan is a drawing of the building, so it has almost no words on it.
 * What it has, it has here.
 */

export const MAP = {
  /** The heading of the panel. */
  'map.title': 'Where you are',
  /** The line under the heading, when the plan has nothing else to say. */
  'map.summary': 'The building as it stands.',
  /** The line under the heading: the floor the player is on and how many rooms it has. */
  'map.summary.rooms': '{floor} \u2014 {rooms} rooms',
  /** The line under the heading, for a floor that holds a single room. */
  'map.summary.rooms.one': '{floor} \u2014 one room',
  /** The button that closes the plan. */
  'map.action.close': 'Close',
  /** The name of the ground floor. */
  'map.floor.ground': 'Ground floor',
  /** The name of the floor above the ground floor. */
  'map.floor.upstairs': 'Upstairs',
  /** The name of any other floor, with its number. */
  'map.floor.number': 'Floor {floor}',
} as const;
