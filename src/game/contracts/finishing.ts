/**
 * Can this contract be finished in this building?
 *
 * The question is asked of the real systems, not of a model of them: the
 * objective system places the item and says whether it can be picked up and
 * carried out, the navigation grid says whether a pair of legs can reach it,
 * the equipment system says whether the camera takes the photograph and
 * whether there is a smudge stick to burn, and the ghost's own rules say how
 * long the smoke holds it.
 *
 * Each kind of contract is finished in its own way, and the objective table
 * says which way that is:
 *
 *   delivery  an item is placed, found, picked up and carried to the truck
 *   board     the readings the team needs have to be gatherable here
 *   event     the camera takes the picture, the smudge burns
 *
 * A contract that cannot be finished is never returned by the generator: the
 * refusal carries the reason, in words a caller can show.
 */

import type { Difficulty, EvidenceId, PlayerState, Vec3 } from '../../core/types.js';
import { TOOL_DEFS } from '../data/equipment.js';
import type { GhostDef } from '../data/schema.js';
import { BASE_RANGE, createEquipmentSystem } from '../equipment/index.js';
import type { EquipmentContext } from '../equipment/index.js';
import { resolveVisibility } from '../ghosts/index.js';
import { ruleFor } from '../ghosts/rules.js';
import { cellToWorld, findPath, getFloorNavGrid, isWalkable } from '../level/index.js';
import type { LevelData, PlacedRoom } from '../level/types.js';
import { objectiveRule } from '../objectives/rules.js';
import type { ObjectiveKind } from '../objectives/rules.js';
import { createObjectiveSystem } from '../objectives/system.js';
import type { ObjectiveContext } from '../objectives/system.js';
import { getDifficultyProfile } from '../rules/difficulty.js';
import { readingObstacle, toolsForReadings } from './readings.js';
import type { ContractItem, RefusalCode } from './types.js';

/** What the finishing proof needs to know. */
export interface FinishInput {
  /** The kind of contract. */
  kind: ObjectiveKind;
  /** The tier the night is played on. */
  difficulty: Difficulty;
  /** The building the contract is played in. */
  level: LevelData;
  /** The seed the contract was built from. */
  seed: number;
  /** The ghost that is in the building. */
  ghost: GhostDef;
  /** The readings this contract needs the team to gather. */
  readings: EvidenceId[];
}

/** What the finishing proof found. */
export interface FinishResult {
  ok: boolean;
  /** The refusal code when the contract cannot be finished. */
  code: RefusalCode | null;
  /** One line saying what was checked. */
  detail: string;
  /** The object in the world, when the contract has one. */
  item: ContractItem | null;
}

/** The investigator the objective system carries the item for. */
const INVESTIGATOR = 'contract-investigator';

/**
 * Prove that the contract can be finished in this building.
 */
export function proveFinishable(input: FinishInput): FinishResult {
  const rule = objectiveRule(input.kind);
  if (rule.route === 'delivery') return proveDelivery(input);
  if (rule.route === 'board') return proveBoard(input);
  return proveEvent(input);
}

/* --------------------------------------------------------------- delivery */

/**
 * An item is placed in the building, an investigator walks to it, picks it
 * up and carries it out to the truck.
 */
function proveDelivery(input: FinishInput): FinishResult {
  const kind = input.kind;
  const level = input.level;

  // The way out: the truck the investigators start from and finish at. A
  // building with no truck is a building nobody can leave.
  if (level.spawnPoints.length === 0) {
    return fail('item-unreachable', 'the building has no truck to leave by');
  }

  // Where the item goes.
  //
  // It goes in a room the investigators can walk to, and NOT in the room
  // the truck is parked in front of: an item picked up beside the truck ends
  // the contract on the spot, and a night that ends in two seconds is not a
  // night. The placement used to be the objective system's own random one,
  // which could put the bone in the investigators' laps.
  const truckRoom = entranceRoom(level);
  let chosen: { room: PlacedRoom; pos: Vec3 } | null = null;
  for (const candidate of level.rooms) {
    if (candidate === truckRoom) continue;
    const spot = nearestWalkable(level, candidate.floor, candidate.pos);
    if (!spot) continue;
    if (reachFailure(level, candidate, spot)) continue;
    chosen = { room: candidate, pos: spot };
    break;
  }
  if (!chosen) {
    return fail('item-unreachable', 'no room of this building could hold the ' + kind);
  }

  const objectives = createObjectiveSystem();
  const item = objectives.spawn(kind, level, input.seed, chosen.pos);
  if (!item) {
    return fail('item-not-placed', 'the ' + kind + ' was not placed in the building');
  }

  const room = roomAtHeight(level, item.pos);
  if (!room) {
    return fail(
      'item-unreachable',
      'the ' + kind + ' was placed outside every room of the building',
    );
  }

  // The last thing to check: the item must not be lying where the truck can
  // already see it. Picked up there, the contract would be over before the
  // investigators had opened a door.
  if (objectives.isDelivered(item.pos)) {
    return fail(
      'item-unreachable',
      'the ' + kind + ' is lying within reach of the truck',
    );
  }

  const problem = reachFailure(level, room, item.pos);
  if (problem) {
    return fail(
      'item-unreachable',
      'the ' + kind + ' was placed in the ' + room.name + ' and ' + problem,
    );
  }

  if (!objectives.tryPickup(INVESTIGATOR, item.pos)) {
    return fail('item-unreachable', 'the ' + kind + ' could not be picked up');
  }

  // The carrier walks to the truck: the item rides with them.
  const van = level.vanSpawn;
  objectives.update(1 / 60, objectiveContext(level, van));
  if (!objectives.isDelivered(van)) {
    return fail(
      'item-unreachable',
      'the ' + kind + ' could not be carried out to the truck',
    );
  }

  return {
    ok: true,
    code: null,
    detail:
      'the ' +
      kind +
      ' is in the ' +
      room.name +
      ', an investigator can walk there, pick it up and carry it to the truck',
    item: { kind, room: room.name, pos: { ...item.pos }, reachable: true },
  };
}

/**
 * The room a point is in, on the floor the point is on.
 *
 * The ghost layer has a room lookup too, but it matches on the floor plan
 * alone: in a building whose storeys sit on top of each other it hands back
 * the room that happens to be first in the list, whichever storey that is.
 * The objective item is placed on a known floor, so the proof needs the room
 * of that floor: the one whose floor surface is nearest the point's height.
 */
export function roomAtHeight(level: LevelData, pos: Vec3): PlacedRoom | null {
  let best: PlacedRoom | null = null;
  let bestDistance = Infinity;
  for (const room of level.rooms) {
    const rect = room.rect;
    if (pos.x < rect.minX || pos.x > rect.maxX) continue;
    if (pos.z < rect.minZ || pos.z > rect.maxZ) continue;
    const distance = Math.abs(room.baseY - pos.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = room;
    }
  }
  return best;
}

/**
 * The room the truck is parked in front of: the ground floor room whose wall
 * reaches furthest towards the front of the building. This is the rule the
 * level generator uses to put the van outside the front door.
 */
export function entranceRoom(level: LevelData): PlacedRoom | null {
  let best: PlacedRoom | null = null;
  for (const room of level.rooms) {
    if (room.floor !== 0) continue;
    if (!best || room.rect.minZ < best.rect.minZ) best = room;
  }
  return best;
}

/**
 * The nearest walkable cell to a point, on a floor.
 */
function nearestWalkable(level: LevelData, floor: number, pos: Vec3): Vec3 | null {
  const grid = getFloorNavGrid(level.nav, floor);
  const cx = Math.floor((pos.x - grid.origin.x) / grid.cell);
  const cz = Math.floor((pos.z - grid.origin.z) / grid.cell);
  for (let r = 0; r <= 8; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!isWalkable(grid, cx + dx, cz + dz)) continue;
        const point = cellToWorld(grid, cx + dx, cz + dz);
        return { x: point.x, y: pos.y, z: point.z };
      }
    }
  }
  return null;
}

/**
 * True when an investigator can walk from the front door to a point in a room.
 *
 * The navigation grid says so, on the floors it was built for: the route has
 * to exist, over the stairs when the room is on another floor.
 */
export function canWalkTo(level: LevelData, room: PlacedRoom, target: Vec3): boolean {
  return reachFailure(level, room, target) === null;
}

/**
 * Why a point in a room cannot be walked to, or null when it can.
 *
 * The two reasons are different problems. A point with no walkable cell near
 * it is a spot inside a piece of furniture, and the object was placed there.
 * A point that can be stood on but cannot be reached is a room that is cut
 * off from the building.
 */
export function reachFailure(
  level: LevelData,
  room: PlacedRoom,
  target: Vec3,
): string | null {
  const entrance = entranceRoom(level);
  if (!entrance) return 'the building has no rooms';
  const start = nearestWalkable(level, entrance.floor, entrance.pos);
  if (!start) return 'the front door is walled in';
  const end = nearestWalkable(level, room.floor, target);
  if (!end) return 'nobody can stand where it was put';
  if (findPath(level.nav, start, end) === null) {
    return 'there is no way from the front door to it';
  }
  return null;
}

/**
 * The context the objective system is driven with: one investigator standing
 * by the truck, no ghost, no events.
 */
function objectiveContext(level: LevelData, van: Vec3): ObjectiveContext {
  return {
    level,
    players: [playerAt(van)],
    dt: 1 / 60,
    time: 0,
    vanPos: van,
    ghostPos: null,
    ghostNear: () => false,
    random: () => 0.5,
    emit: () => {},
  };
}

/** An investigator standing where the caller says. */
function playerAt(pos: Vec3): PlayerState {
  return {
    id: INVESTIGATOR,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity: 100,
    stamina: 100,
    flashlightOn: true,
    dead: false,
    carrying: null,
  };
}

/* ------------------------------------------------------------------ board */

/**
 * The board route: the readings the team needs have to be gatherable in this
 * building, with tools the game actually has.
 */
function proveBoard(input: FinishInput): FinishResult {
  for (const reading of input.readings) {
    const obstacle = readingObstacle(input.level, reading);
    if (obstacle) {
      return fail(
        'reading-not-obtainable',
        'the ' + reading + ' reading cannot be produced here: ' + obstacle,
      );
    }
  }
  const tools = toolsForReadings(input.readings);
  for (const tool of tools) {
    if (!TOOL_DEFS.some((entry) => entry.id === tool)) {
      return fail('reading-not-obtainable', 'the game has no tool called ' + tool);
    }
  }

  // A tier that hands the team a kit has to hand it the kit the contract
  // needs. The tiers that leave the team with the gear it already owns say
  // nothing about what it owns, so nothing is claimed about them.
  const kit = getDifficultyProfile(input.difficulty).startLoadout;
  if (kit.length > 0) {
    for (const tool of tools) {
      if (!kit.includes(tool)) {
        return fail(
          'reading-not-obtainable',
          'the ' + input.difficulty + ' tier hands out a kit without the ' + tool,
        );
      }
    }
  }

  return {
    ok: true,
    code: null,
    detail:
      'the team can gather ' +
      input.readings.join(', ') +
      ' with ' +
      (tools.length ? tools.join(', ') : 'their own eyes'),
    item: null,
  };
}

/* ------------------------------------------------------------------ event */

/**
 * The event route: the camera takes the picture, or the smudge burns.
 */
function proveEvent(input: FinishInput): FinishResult {
  if (input.kind === 'photo') return provePhoto(input);
  return proveSmudge(input);
}

/**
 * The ghost can be held still long enough to be photographed.
 *
 * The camera takes the picture when the ghost is on the feed and inside its
 * range, and the ghost is on the feed while it hunts: a hunting ghost
 * manifests. The one ghost that hides itself from the eye - the Phantom -
 * still comes out to hunt, and the photograph is what makes it vanish.
 */
function provePhoto(input: FinishInput): FinishResult {
  const rule = ruleFor(input.ghost.id);
  const distance = Math.max(1, Math.min(3, BASE_RANGE.camera / 2));
  let photographed = false;
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['camera']);
  equipment.equip('camera');
  equipment.use(
    'camera',
    equipmentContext({
      ghostDistance: distance,
      ghostPos: { x: 0, y: 1, z: distance },
      ghostVisible: true,
      ghostVisibleToCamera: true,
      emit: (event) => {
        if (event.kind === 'photograph') photographed = true;
      },
    }),
  );
  if (!photographed) {
    return fail('item-unreachable', 'the camera could not take the photograph');
  }

  const resolved = resolveVisibility({
    mode: 'hunt',
    beam: 1,
    distance,
    areaLit: false,
    camera: true,
    vanished: false,
    hasSilhouette: input.ghost.evidence.includes('dots'),
    rule,
  });
  if (resolved <= 0) {
    return fail(
      'item-unreachable',
      'the ' + input.ghost.name + ' never shows itself to a camera',
    );
  }

  const vanish = rule.vanishesWhenFilmed
    ? ' and vanishes for ' + rule.vanishesWhenFilmed + ' s once it is filmed'
    : '';
  return {
    ok: true,
    code: null,
    detail:
      'the camera frames the ' +
      input.ghost.name +
      ' at ' +
      distance.toFixed(1) +
      ' m and takes the picture' +
      vanish,
    item: null,
  };
}

/**
 * There is something to burn, and the smoke holds the ghost long enough to
 * drive it out of its room.
 */
function proveSmudge(input: FinishInput): FinishResult {
  let blindSeconds = 0;
  let burned = false;
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['smudge']);
  equipment.equip('smudge');
  equipment.use(
    'smudge',
    equipmentContext({
      burnSmudge: (_pos, seconds) => {
        burned = true;
        blindSeconds = seconds;
        return true;
      },
    }),
  );
  if (!burned) {
    return fail('item-unreachable', 'there was no smudge stick to burn');
  }

  // The ghost's own rule says how long the smoke holds it. A resist of one
  // is the ordinary ghost; the numbers around it only make the smoke hold
  // longer or shorter, never not at all.
  const resist = ruleFor(input.ghost.id).smudgeResist ?? 1;
  const stunned = blindSeconds * resist;
  if (!(stunned > 0)) {
    return fail(
      'item-unreachable',
      'the smoke does not hold the ' + input.ghost.name + ' at all',
    );
  }
  return {
    ok: true,
    code: null,
    detail:
      'a smudge stick burns and holds the ' +
      input.ghost.name +
      ' out of its room for ' +
      stunned.toFixed(1) +
      ' s',
    item: null,
  };
}

/**
 * The context the equipment system is driven with: one investigator in the
 * dark with the tool in their hand.
 */
function equipmentContext(overrides: Partial<EquipmentContext> = {}): EquipmentContext {
  return {
    playerId: INVESTIGATOR,
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    dt: 1 / 60,
    time: 0,
    ghostPos: null,
    ghostDistance: Infinity,
    ghostVisible: false,
    flashlightOn: false,
    signals: new Map<string, number>(),
    sanity: 100,
    lineOfSight: () => true,
    distanceToProp: () => Infinity,
    nearestProp: () => null,
    random: () => 0.5,
    emit: () => {},
    deploySalt: () => true,
    burnSmudge: () => true,
    extinguishCandle: () => {},
    ...overrides,
  };
}

/** A refusal, with the reason in one line. */
function fail(code: RefusalCode, detail: string): FinishResult {
  return { ok: false, code, detail, item: null };
}
