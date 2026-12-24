/**
 * Which building the ghost is in.
 *
 * A level is built from a map and says which map it was, so a building
 * that was built from one of the eight knows it. A level that does not say
 * - a test rig, a room with nothing in it - is worked out from the rooms
 * it has: the map whose rooms are all in this building, and the best of
 * them when there is more than one.
 *
 * A building that cannot be worked out is not a guess. The answer is null,
 * and the ghost's own list of rooms is used instead, so a level that is not
 * one of the eight buildings never sends the ghost after rooms it made up.
 *
 * This is the map's half of the room preference. The map table carries the
 * rooms a building's ghost prefers (MapSpec.activityRooms) and the ghost
 * roster carries the rooms a ghost prefers on its own; the rule that picks
 * between them lives in ./behaviours.ts, so there is only ever one of them.
 */

import { MAP_SPECS, getMap } from '../data/maps.js';
import type { MapSpec } from '../data/schema.js';
import type { LevelData } from '../level/types.js';
import { normaliseRoomType } from './util.js';

/**
 * How many of a map's rooms a building must share before the building is
 * said to be that map.
 *
 * Every one of the eight maps has a foyer and a hallway, so two rooms are
 * no evidence at all. Three is the least that can tell them apart.
 */
const MIN_SHARED_ROOMS = 3;

/** The rooms a building says its ghost prefers, and where they came from. */
export interface BuildingRooms {
  /** The map this building was built from, when it can be worked out. */
  mapId: string | null;
  /** The rooms the map names, and that this building has. */
  rooms: readonly string[];
  /** The rooms the map named that this building does not have. */
  missing: readonly string[];
}

/**
 * The map this building was built from, or null when it cannot be worked
 * out.
 *
 * A building built from a map says which map it was, and that is the
 * answer: the level was made from that table, so nothing has to be
 * guessed. A building that does not say - a test rig, a room with nothing
 * in it - is worked out from the rooms it has, and a building that could
 * be two of the eight is not a guess either.
 */
export function mapForLevel(level: LevelData): MapSpec | null {
  if (level.mapId !== undefined) {
    const named = getMap(level.mapId);
    if (named) return named;
  }
  const built = new Set<string>();
  for (const room of level.rooms) built.add(normaliseRoomType(room.type));

  let best: MapSpec | null = null;
  let bestScore = 0;
  let tied = false;
  for (const spec of MAP_SPECS) {
    const wanted = new Set<string>();
    for (const recipe of spec.rooms) wanted.add(normaliseRoomType(recipe.type));
    let score = 0;
    for (const type of wanted) if (built.has(type)) score += 1;
    if (score > bestScore) {
      best = spec;
      bestScore = score;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  // A building that could be two maps says nothing, and a building that
  // shares three rooms with every map is not one of the eight.
  if (best === null || bestScore < MIN_SHARED_ROOMS || tied) return null;
  return best;
}

/**
 * The rooms the building says its ghost prefers.
 *
 * The map's own table carries them (MapSpec.activityRooms). They are
 * filtered to the rooms this building actually has, because a preference
 * for a room the building does not have is a promise the building cannot
 * keep. The rooms that were dropped are reported, so a table that names a
 * room the building does not build can be put right.
 */
export function buildingActivityRooms(level: LevelData): BuildingRooms {
  const spec = mapForLevel(level);
  if (spec === null) return { mapId: null, rooms: [], missing: [] };
  const built = new Set<string>();
  for (const room of level.rooms) built.add(normaliseRoomType(room.type));
  const rooms: string[] = [];
  const missing: string[] = [];
  for (const room of spec.activityRooms) {
    if (built.has(normaliseRoomType(room))) rooms.push(room);
    else missing.push(room);
  }
  return { mapId: spec.id, rooms, missing };
}
