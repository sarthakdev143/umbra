/**
 * Map roster.
 *
 * Every map is one of the eight real Phasmophobia locations named in the
 * design spec, with the real map size, floor count and room inventory taken
 * from the wiki (see docs/reference/mechanics.md for the source URLs):
 *
 *   id              real map                        real size     floors
 *   tanglewood      6 Tanglewood Drive (Bramblewood) small         2 (1F + basement)
 *   grafton         Grafton Farmhouse               small         3
 *   brownstone      Brownstone High School          large         2
 *   prison          Prison                          medium        2
 *   bleasdale       Bleasdale Farmhouse             medium        3
 *   maple_lodge     Maple Lodge Campsite            medium        3
 *   sunny_meadows   Sunny Meadows Mental Institution large        2 (+ basement)
 *   point_hope      Point Hope                      medium       10
 *
 * ROOM TYPES is the controlled vocabulary of room archetypes. The level
 * generator must implement exactly these ids; every archetype used by a map
 * is listed here and every archetype here is used by at least one map.
 *
 * RoomRecipe.connects lists archetype ids a room should adjoin. The
 * generator must still guarantee a single connected graph in which every
 * room is reachable from the foyer.
 */

import type { MapSpec } from './schema';

/** Controlled vocabulary of room archetype ids. */
export const ROOM_TYPES = [
  'foyer',
  'hallway',
  'stairwell',
  'living_room',
  'kitchen',
  'dining_room',
  'bedroom',
  'master_bedroom',
  'bathroom',
  'study',
  'library',
  'hobby_room',
  'work_room',
  'attic',
  'basement',
  'garage',
  'utility_room',
  'laundry_room',
  'pantry',
  'classroom',
  'science_lab',
  'gym',
  'principal_office',
  'cafeteria',
  'locker_room',
  'cell_block',
  'cell',
  'guard_office',
  'warden_office',
  'visitation_room',
  'infirmary',
  'security_office',
  'yard',
  'barn',
  'stable',
  'greenhouse',
  'chicken_coop',
  'hayloft',
  'campsite',
  'campfire',
  'cabin',
  'tent',
  'reception',
  'path',
  'ward',
  'dormitory',
  'day_room',
  'operating_room',
  'morgue',
  'courtyard',
  'nurse_station',
] as const;

/** Stable literal union of room archetype ids. */
export type RoomType = (typeof ROOM_TYPES)[number];

export const MAP_SPECS: MapSpec[] = [
  {
    id: 'tanglewood',
    name: '6 Tanglewood Drive',
    subtitle: 'Suburban house in Bramblewood. Two bedrooms, a garage and a basement.',
    buildingStyle: 'house',
    floors: 2,
    lighting: {
      ambientIntensity: 0.15,
      ambientColor: 0x8899bb,
      moonIntensity: 0.46,
      flickerRate: 0.08,
    },
    propDensity: 0.62,
    ambience: ['amb_wind', 'amb_house_settle', 'amb_crickets'],
    palette: { wall: 0xb9b2a4, floor: 0x8a6f52, ceiling: 0xd8d4cc, trim: 0x6f6a60 },
    activityRooms: ['bedroom', 'hobby_room', 'foyer'],
    rooms: [
      {
        type: 'foyer',
        size: [6, 5],
        count: 1,
        connects: ['hallway', 'living_room', 'dining_room'],
      },
      {
        type: 'hallway',
        size: [10, 3],
        count: 1,
        connects: ['foyer', 'hobby_room', 'bathroom', 'bedroom'],
      },
      { type: 'living_room', size: [8, 7], count: 1, connects: ['foyer', 'kitchen'] },
      {
        type: 'kitchen',
        size: [7, 6],
        count: 1,
        connects: ['living_room', 'dining_room', 'basement'],
      },
      {
        type: 'dining_room',
        size: [7, 6],
        count: 1,
        connects: ['kitchen', 'basement', 'utility_room'],
      },
      {
        type: 'utility_room',
        size: [5, 4],
        count: 1,
        connects: ['dining_room', 'garage'],
      },
      { type: 'hobby_room', size: [5, 5], count: 1, connects: ['hallway', 'bedroom'] },
      {
        type: 'bathroom',
        size: [4, 3],
        count: 3,
        connects: ['hallway', 'bedroom', 'master_bedroom'],
      },
      {
        type: 'bedroom',
        size: [6, 5],
        count: 1,
        connects: ['hallway', 'hobby_room', 'bathroom'],
      },
      {
        type: 'master_bedroom',
        size: [7, 6],
        count: 1,
        connects: ['hallway', 'bathroom', 'bathroom'],
      },
      { type: 'garage', size: [7, 6], count: 1, connects: ['utility_room'] },
      {
        type: 'basement',
        size: [8, 7],
        count: 1,
        connects: ['dining_room', 'utility_room'],
      },
    ],
  },
  {
    id: 'grafton',
    name: 'Grafton Farmhouse',
    subtitle:
      'Three storey farmhouse with an attic, a workshop and pullstring dolls in the child bedroom.',
    buildingStyle: 'mansion',
    floors: 3,
    lighting: {
      ambientIntensity: 0.12,
      ambientColor: 0x7a86a8,
      moonIntensity: 0.38,
      flickerRate: 0.1,
    },
    propDensity: 0.72,
    ambience: ['amb_wind', 'amb_house_settle', 'amb_distant_dog'],
    palette: { wall: 0x9c8f78, floor: 0x7a5c3e, ceiling: 0xcfc6b4, trim: 0x5d5344 },
    activityRooms: ['work_room', 'library', 'attic'],
    rooms: [
      {
        type: 'foyer',
        size: [6, 6],
        count: 1,
        connects: ['hallway', 'living_room', 'stairwell'],
      },
      {
        type: 'hallway',
        size: [12, 3],
        count: 1,
        connects: ['foyer', 'bathroom', 'bedroom', 'master_bedroom'],
      },
      {
        type: 'stairwell',
        size: [5, 5],
        count: 1,
        connects: ['foyer', 'attic', 'hallway'],
      },
      { type: 'living_room', size: [8, 7], count: 1, connects: ['foyer', 'kitchen'] },
      {
        type: 'kitchen',
        size: [7, 6],
        count: 1,
        connects: ['living_room', 'dining_room', 'utility_room'],
      },
      { type: 'dining_room', size: [7, 6], count: 1, connects: ['kitchen', 'library'] },
      { type: 'library', size: [7, 6], count: 1, connects: ['dining_room', 'hallway'] },
      {
        type: 'work_room',
        size: [8, 7],
        count: 1,
        connects: ['utility_room', 'attic'],
      },
      {
        type: 'utility_room',
        size: [5, 4],
        count: 1,
        connects: ['kitchen', 'work_room'],
      },
      {
        type: 'bathroom',
        size: [4, 3],
        count: 1,
        connects: ['hallway', 'master_bedroom'],
      },
      {
        type: 'master_bedroom',
        size: [7, 6],
        count: 1,
        connects: ['hallway', 'bathroom'],
      },
      { type: 'bedroom', size: [6, 5], count: 2, connects: ['hallway', 'bathroom'] },
      { type: 'attic', size: [8, 6], count: 1, connects: ['stairwell', 'work_room'] },
    ],
  },
  {
    id: 'brownstone',
    name: 'Brownstone High School',
    subtitle:
      'Shut down due to unnatural deaths, this isolated school has been abandoned for decades.',
    buildingStyle: 'school',
    floors: 2,
    lighting: {
      ambientIntensity: 0.14,
      ambientColor: 0x8b93a6,
      moonIntensity: 0.52,
      flickerRate: 0.12,
    },
    propDensity: 0.68,
    ambience: ['amb_wind', 'amb_corridor_echo', 'amb_house_settle'],
    palette: { wall: 0x8f8b7d, floor: 0x6d6553, ceiling: 0xded9cd, trim: 0x4f5f63 },
    activityRooms: ['classroom', 'gym', 'principal_office'],
    rooms: [
      {
        type: 'foyer',
        size: [8, 7],
        count: 1,
        connects: ['hallway', 'principal_office', 'stairwell'],
      },
      {
        type: 'hallway',
        size: [16, 3],
        count: 3,
        connects: ['foyer', 'classroom', 'cafeteria', 'bathroom'],
      },
      {
        type: 'classroom',
        size: [9, 7],
        count: 8,
        connects: ['hallway', 'locker_room', 'bathroom'],
      },
      {
        type: 'science_lab',
        size: [10, 8],
        count: 1,
        connects: ['hallway', 'classroom'],
      },
      { type: 'gym', size: [14, 11], count: 1, connects: ['hallway', 'locker_room'] },
      {
        type: 'principal_office',
        size: [7, 6],
        count: 1,
        connects: ['foyer', 'study'],
      },
      { type: 'cafeteria', size: [14, 11], count: 1, connects: ['hallway', 'kitchen'] },
      {
        type: 'locker_room',
        size: [8, 6],
        count: 1,
        connects: ['classroom', 'gym', 'bathroom'],
      },
      { type: 'bathroom', size: [5, 4], count: 2, connects: ['hallway', 'classroom'] },
      { type: 'library', size: [10, 8], count: 1, connects: ['hallway', 'study'] },
      {
        type: 'study',
        size: [7, 6],
        count: 1,
        connects: ['library', 'principal_office'],
      },
      { type: 'stairwell', size: [5, 5], count: 1, connects: ['foyer', 'hallway'] },
      { type: 'kitchen', size: [7, 6], count: 1, connects: ['cafeteria'] },
    ],
  },
  {
    id: 'prison',
    name: 'Prison',
    subtitle:
      'Recently closed due to some unexplainable deaths, this facility now imprisons the paranormal.',
    buildingStyle: 'prison',
    floors: 2,
    lighting: {
      ambientIntensity: 0.1,
      ambientColor: 0x6e7a86,
      moonIntensity: 0.38,
      flickerRate: 0.16,
    },
    propDensity: 0.55,
    ambience: ['amb_wind', 'amb_corridor_echo', 'amb_chain_rattle'],
    palette: { wall: 0x767b7c, floor: 0x54585a, ceiling: 0x9ea3a3, trim: 0x3c4245 },
    activityRooms: ['cell_block', 'cell', 'yard'],
    rooms: [
      {
        type: 'foyer',
        size: [8, 6],
        count: 1,
        connects: ['hallway', 'guard_office', 'stairwell'],
      },
      {
        type: 'hallway',
        size: [14, 3],
        count: 2,
        connects: ['foyer', 'cell_block', 'cafeteria', 'bathroom'],
      },
      { type: 'cell_block', size: [16, 10], count: 2, connects: ['cell', 'hallway'] },
      { type: 'cell', size: [3, 4], count: 8, connects: ['cell_block'] },
      {
        type: 'guard_office',
        size: [6, 5],
        count: 1,
        connects: ['foyer', 'security_office'],
      },
      {
        type: 'warden_office',
        size: [7, 6],
        count: 1,
        connects: ['security_office', 'visitation_room'],
      },
      {
        type: 'visitation_room',
        size: [8, 7],
        count: 1,
        connects: ['warden_office', 'hallway'],
      },
      {
        type: 'infirmary',
        size: [8, 6],
        count: 1,
        connects: ['hallway', 'warden_office'],
      },
      {
        type: 'security_office',
        size: [6, 5],
        count: 1,
        connects: ['guard_office', 'warden_office'],
      },
      { type: 'bathroom', size: [4, 3], count: 2, connects: ['hallway', 'cell_block'] },
      { type: 'cafeteria', size: [12, 9], count: 1, connects: ['hallway', 'yard'] },
      { type: 'yard', size: [18, 16], count: 1, connects: ['cafeteria', 'foyer'] },
      { type: 'stairwell', size: [5, 5], count: 1, connects: ['foyer', 'hallway'] },
    ],
  },
  {
    id: 'bleasdale',
    name: 'Bleasdale Farmhouse',
    subtitle:
      'Three floors including an attic, with a barn, stables and an outdoor garden.',
    buildingStyle: 'farm',
    floors: 3,
    lighting: {
      ambientIntensity: 0.13,
      ambientColor: 0x8496a8,
      moonIntensity: 0.46,
      flickerRate: 0.09,
    },
    propDensity: 0.66,
    ambience: ['amb_wind', 'amb_animals', 'amb_house_settle'],
    palette: { wall: 0xa89b86, floor: 0x6f5a41, ceiling: 0xd4cec0, trim: 0x584d3d },
    activityRooms: ['barn', 'attic', 'bedroom'],
    rooms: [
      {
        type: 'foyer',
        size: [7, 6],
        count: 1,
        connects: ['hallway', 'living_room', 'kitchen'],
      },
      {
        type: 'hallway',
        size: [12, 3],
        count: 2,
        connects: ['foyer', 'bathroom', 'bedroom', 'master_bedroom'],
      },
      {
        type: 'living_room',
        size: [8, 7],
        count: 1,
        connects: ['foyer', 'dining_room'],
      },
      {
        type: 'kitchen',
        size: [7, 6],
        count: 1,
        connects: ['foyer', 'dining_room', 'pantry'],
      },
      {
        type: 'dining_room',
        size: [7, 6],
        count: 1,
        connects: ['kitchen', 'living_room'],
      },
      {
        type: 'utility_room',
        size: [6, 5],
        count: 1,
        connects: ['laundry_room', 'barn'],
      },
      {
        type: 'laundry_room',
        size: [5, 4],
        count: 1,
        connects: ['utility_room', 'bathroom'],
      },
      { type: 'pantry', size: [4, 3], count: 1, connects: ['kitchen'] },
      {
        type: 'bathroom',
        size: [4, 3],
        count: 3,
        connects: ['hallway', 'bedroom', 'laundry_room'],
      },
      { type: 'bedroom', size: [6, 5], count: 2, connects: ['hallway', 'bathroom'] },
      {
        type: 'master_bedroom',
        size: [7, 6],
        count: 1,
        connects: ['hallway', 'bathroom'],
      },
      { type: 'study', size: [6, 5], count: 1, connects: ['hallway', 'library'] },
      { type: 'library', size: [7, 6], count: 1, connects: ['study'] },
      { type: 'attic', size: [9, 7], count: 1, connects: ['hallway', 'hayloft'] },
      {
        type: 'basement',
        size: [9, 7],
        count: 1,
        connects: ['utility_room', 'stable'],
      },
      {
        type: 'barn',
        size: [14, 12],
        count: 1,
        connects: ['stable', 'hayloft', 'utility_room'],
      },
      { type: 'stable', size: [12, 9], count: 1, connects: ['barn', 'basement'] },
      {
        type: 'greenhouse',
        size: [10, 8],
        count: 1,
        connects: ['chicken_coop', 'utility_room'],
      },
      {
        type: 'chicken_coop',
        size: [6, 5],
        count: 1,
        connects: ['greenhouse', 'barn'],
      },
      { type: 'hayloft', size: [10, 7], count: 1, connects: ['barn', 'attic'] },
    ],
  },
  {
    id: 'maple_lodge',
    name: 'Maple Lodge Campsite',
    subtitle: 'A campsite with two campfires, a cabin and a reception building.',
    buildingStyle: 'camp',
    floors: 3,
    lighting: {
      ambientIntensity: 0.11,
      ambientColor: 0x6f86a8,
      moonIntensity: 0.62,
      flickerRate: 0.07,
    },
    propDensity: 0.5,
    ambience: ['amb_wind', 'amb_forest', 'amb_campfire', 'amb_rain'],
    palette: { wall: 0x8f7a5e, floor: 0x6b5b45, ceiling: 0xc4b79f, trim: 0x4c4234 },
    activityRooms: ['campsite', 'campfire', 'cabin'],
    rooms: [
      {
        type: 'foyer',
        size: [7, 6],
        count: 1,
        connects: ['path', 'reception', 'campsite'],
      },
      {
        type: 'hallway',
        size: [10, 3],
        count: 1,
        connects: ['reception', 'cabin', 'bathroom'],
      },
      {
        type: 'campsite',
        size: [14, 12],
        count: 2,
        connects: ['campfire', 'path', 'foyer'],
      },
      { type: 'campfire', size: [6, 6], count: 2, connects: ['campsite', 'tent'] },
      { type: 'cabin', size: [9, 7], count: 1, connects: ['hallway', 'bedroom'] },
      { type: 'bedroom', size: [6, 5], count: 1, connects: ['cabin'] },
      { type: 'tent', size: [4, 4], count: 2, connects: ['campfire'] },
      {
        type: 'reception',
        size: [8, 7],
        count: 1,
        connects: ['foyer', 'hallway', 'study'],
      },
      { type: 'utility_room', size: [5, 4], count: 1, connects: ['reception'] },
      { type: 'bathroom', size: [4, 3], count: 1, connects: ['hallway'] },
      { type: 'study', size: [6, 5], count: 1, connects: ['reception', 'path'] },
      {
        type: 'path',
        size: [12, 4],
        count: 3,
        connects: ['foyer', 'campsite', 'study'],
      },
    ],
  },
  {
    id: 'sunny_meadows',
    name: 'Sunny Meadows Mental Institution',
    subtitle:
      'Five wings of wards, cells and an operating theatre, plus an outdoor courtyard.',
    buildingStyle: 'hospital',
    floors: 2,
    lighting: {
      ambientIntensity: 0.11,
      ambientColor: 0x76828f,
      moonIntensity: 0.42,
      flickerRate: 0.14,
    },
    propDensity: 0.7,
    ambience: ['amb_wind', 'amb_corridor_echo', 'amb_hospital_wheel'],
    palette: { wall: 0xc3c8c2, floor: 0x8e948c, ceiling: 0xe2e6e1, trim: 0x6f7a72 },
    activityRooms: ['ward', 'cell_block', 'courtyard'],
    rooms: [
      {
        type: 'foyer',
        size: [10, 8],
        count: 1,
        connects: ['hallway', 'nurse_station', 'stairwell'],
      },
      {
        type: 'hallway',
        size: [16, 3],
        count: 5,
        connects: ['foyer', 'ward', 'dormitory', 'day_room'],
      },
      { type: 'ward', size: [9, 7], count: 6, connects: ['hallway', 'bathroom'] },
      { type: 'dormitory', size: [12, 9], count: 2, connects: ['hallway', 'day_room'] },
      {
        type: 'day_room',
        size: [12, 10],
        count: 2,
        connects: ['hallway', 'dormitory', 'courtyard'],
      },
      { type: 'bathroom', size: [5, 4], count: 3, connects: ['ward', 'hallway'] },
      {
        type: 'operating_room',
        size: [12, 10],
        count: 1,
        connects: ['nurse_station', 'morgue'],
      },
      {
        type: 'morgue',
        size: [8, 7],
        count: 1,
        connects: ['operating_room', 'basement'],
      },
      { type: 'courtyard', size: [16, 16], count: 1, connects: ['day_room', 'foyer'] },
      {
        type: 'nurse_station',
        size: [7, 6],
        count: 1,
        connects: ['foyer', 'operating_room', 'ward'],
      },
      { type: 'cell_block', size: [14, 9], count: 1, connects: ['cell', 'basement'] },
      { type: 'cell', size: [3, 4], count: 3, connects: ['cell_block'] },
      { type: 'basement', size: [14, 3], count: 1, connects: ['cell_block', 'morgue'] },
      { type: 'stairwell', size: [5, 5], count: 2, connects: ['foyer', 'hallway'] },
    ],
  },
  {
    id: 'point_hope',
    name: 'Point Hope',
    subtitle: 'A lonely lighthouse keep with one route between every room.',
    buildingStyle: 'asylum',
    floors: 10,
    lighting: {
      ambientIntensity: 0.09,
      ambientColor: 0x5f7392,
      moonIntensity: 0.68,
      flickerRate: 0.11,
    },
    propDensity: 0.45,
    ambience: ['amb_wind', 'amb_sea', 'amb_gull', 'amb_house_settle'],
    palette: { wall: 0x9aa3ac, floor: 0x5b6068, ceiling: 0xc9cfd4, trim: 0x434a52 },
    activityRooms: ['attic', 'bedroom', 'library'],
    rooms: [
      {
        type: 'foyer',
        size: [8, 6],
        count: 1,
        connects: ['hallway', 'stairwell', 'living_room'],
      },
      {
        type: 'hallway',
        size: [10, 3],
        count: 1,
        connects: ['foyer', 'living_room', 'bathroom', 'bedroom'],
      },
      {
        type: 'stairwell',
        size: [5, 5],
        count: 1,
        connects: ['foyer', 'attic', 'basement'],
      },
      { type: 'living_room', size: [8, 7], count: 1, connects: ['foyer', 'kitchen'] },
      {
        type: 'kitchen',
        size: [6, 5],
        count: 1,
        connects: ['living_room', 'dining_room'],
      },
      { type: 'dining_room', size: [6, 5], count: 1, connects: ['kitchen', 'study'] },
      {
        type: 'bathroom',
        size: [5, 4],
        count: 2,
        connects: ['hallway', 'master_bedroom'],
      },
      {
        type: 'master_bedroom',
        size: [7, 6],
        count: 1,
        connects: ['hallway', 'bathroom'],
      },
      { type: 'bedroom', size: [6, 5], count: 1, connects: ['hallway', 'bathroom'] },
      { type: 'library', size: [7, 6], count: 1, connects: ['study', 'attic'] },
      { type: 'study', size: [6, 5], count: 1, connects: ['dining_room', 'library'] },
      { type: 'attic', size: [8, 7], count: 1, connects: ['stairwell', 'library'] },
      {
        type: 'basement',
        size: [10, 8],
        count: 1,
        connects: ['stairwell', 'utility_room'],
      },
      { type: 'utility_room', size: [5, 4], count: 1, connects: ['basement'] },
    ],
  },
];

/**
 * Building style aliases. The UI and lobby code refer to maps by their
 * building style ("mansion", "house", ...), so those ids resolve to the one
 * map that carries that style.
 */
const STYLE_ALIASES: Record<string, string> = {
  mansion: 'grafton',
  house: 'tanglewood',
  school: 'brownstone',
  prison: 'prison',
  farm: 'bleasdale',
  camp: 'maple_lodge',
  hospital: 'sunny_meadows',
  asylum: 'point_hope',
};

/**
 * Look a map up by id. Accepts the map id ("grafton") or the building style
 * alias ("mansion"). Returns undefined for unknown ids.
 */
export function getMap(id: string): MapSpec | undefined {
  const direct = MAP_SPECS.find((m) => m.id === id);
  if (direct) return direct;
  const alias = STYLE_ALIASES[id];
  return alias ? MAP_SPECS.find((m) => m.id === alias) : undefined;
}
