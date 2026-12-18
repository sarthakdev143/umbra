/**
 * Equipment roster.
 *
 * Prices, carry limits and behaviour notes are taken from the real Phasmophobia
 * shop (see docs/reference/mechanics.md for the exact source URLs):
 *   - D.O.T.S. Projector $65 / 2, EMF Reader $45 / 2, Flashlight $30 / 4,
 *     Ghost Writing Book $40 / 2, Spirit Box $50 / 2, Thermometer $30 / 2,
 *     UV Light $35 / 2, Video Camera $50 / 4  (starter equipment)
 *   - Crucifix $30 / 2, Firelight $15 / 4, Incense $15 / 4, Salt $15 / 3,
 *     Sanity Medication $20 / 4
 *
 * "candle" is the real game's Firelight (tier I is literally a candle),
 * "camera" covers the Video Camera (and the Photo Camera used on the Voodoo
 * Doll), "smudge" is the real game's Incense, "pills" is Sanity Medication.
 */

import type { ToolDef } from './schema';

const TOOL_LIST = [
  {
    id: 'flashlight',
    name: 'Flashlight',
    description:
      'Basic light source. The cone dims as the battery drains and it can be dropped to leave a light source behind.',
    price: 30,
    maxCarry: 4,
    glyph: 'FL',
    battery: true,
    droppable: true,
  },
  {
    id: 'emf',
    name: 'EMF Reader',
    description:
      'Reads EMF levels 1-5 in the current room. A level 5 reading is identifying evidence.',
    price: 45,
    maxCarry: 2,
    glyph: 'EM',
    battery: true,
    droppable: true,
  },
  {
    id: 'spiritbox',
    name: 'Spirit Box',
    description:
      'Ask yes/no questions of the ghost. A spoken reply is identifying evidence; the ghost only answers if the room is dark.',
    price: 50,
    maxCarry: 2,
    glyph: 'SB',
    battery: true,
    droppable: true,
  },
  {
    id: 'thermometer',
    name: 'Thermometer',
    description:
      'Reads the ambient room temperature. A reading of 0 C / 32 F or lower is Freezing Temperatures evidence.',
    price: 30,
    maxCarry: 2,
    glyph: 'TC',
    droppable: true,
  },
  {
    id: 'salt',
    name: 'Salt',
    description:
      'Two uses per container. Salt piles reveal footprints under UV light and slow any ghost that crosses them.',
    price: 15,
    maxCarry: 3,
    glyph: 'SA',
    consumable: true,
    droppable: true,
  },
  {
    id: 'uv',
    name: 'UV Light',
    description: 'Reveals fingerprints, handprints and footprints left by the ghost.',
    price: 35,
    maxCarry: 2,
    glyph: 'UV',
    battery: true,
    droppable: true,
  },
  {
    id: 'camera',
    name: 'Video Camera',
    description:
      'Live feed to the truck computer. Shows the Ghost Orb on the feed and photographs of the Voodoo Doll pay out. A ghost that cannot be filmed is not on the feed.',
    price: 50,
    maxCarry: 4,
    glyph: 'VC',
    battery: true,
    droppable: true,
  },
  {
    id: 'dots',
    name: 'D.O.T.S. Projector',
    description:
      'A field of green laser lights. A ghost crossing the beams leaves a visible silhouette. It is the only tool that puts a silhouette on the board.',
    price: 65,
    maxCarry: 2,
    glyph: 'DT',
    battery: true,
    droppable: true,
  },
  {
    id: 'candle',
    name: 'Candle',
    description:
      'The real game Firelight: a placeable flame that also slows sanity drain. Flames block the Onryo from hunting, and a harder tier burns them out sooner.',
    price: 15,
    maxCarry: 4,
    glyph: 'CA',
    consumable: true,
    droppable: true,
  },
  {
    id: 'crucifix',
    name: 'Crucifix',
    description:
      'Holds a hunting ghost off while it is inside the crucifix radius, whether the hunt has begun or not. Burns down near a ghost. The truck hands out one of these: the shop sells a spare.',
    price: 30,
    maxCarry: 2,
    glyph: 'CR',
    droppable: true,
  },
  {
    id: 'smudge',
    name: 'Smudge Sticks',
    description:
      'The real game Incense. One stick, one burn: it burns for 60 s on an easy contract and less on a harder tier, blinds a hunting ghost for 6 s and stops the ghost hunting for the burn duration.',
    price: 15,
    maxCarry: 4,
    glyph: 'SM',
    consumable: true,
    droppable: true,
  },
  {
    id: 'pills',
    name: 'Sanity Pills',
    description:
      'Restores a little of the nerve: forty points on an easy contract, thirty on a medium one and less on a harder tier. Challenge forbids it outright.',
    price: 20,
    maxCarry: 4,
    glyph: 'SP',
    consumable: true,
  },
  {
    id: 'book',
    name: 'Ghost Writing Book',
    description:
      'Place it on the floor and the ghost may write in it. Writing is identifying evidence.',
    price: 40,
    maxCarry: 2,
    glyph: 'GB',
    droppable: true,
  },
] as const satisfies readonly ToolDef[];

/** Mutable roster consumed by the shop and the equipment system. */
export const TOOL_DEFS: ToolDef[] = [...TOOL_LIST];

/** Stable literal union of tool ids. */
export type ToolId = (typeof TOOL_LIST)[number]['id'];

/** Look a tool up by id. Returns undefined for unknown ids. */
export function getTool(id: string): ToolDef | undefined {
  return TOOL_DEFS.find((t) => t.id === id);
}
