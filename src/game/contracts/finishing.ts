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
import { SHOP_CATALOGUE, TRUCK_KIT } from '../economy/economy.js';
import { BASE_RANGE, createEquipmentSystem } from '../equipment/index.js';
import type { EquipmentContext } from '../equipment/index.js';
import { createGhostController, isVisibleToCamera } from '../ghosts/index.js';
import { applySmudge, smudgeStunSeconds } from '../ghosts/controller.js';
import { ruleFor } from '../ghosts/rules.js';
import type { GhostRule } from '../ghosts/rules.js';
import { cellToWorld, findPath, getFloorNavGrid, isWalkable } from '../level/index.js';
import { buildProp } from '../level/props.js';
import type { LevelData, PlacedRoom } from '../level/types.js';
import { ITEM_FLOOR_CLEARANCE } from '../objectives/index.js';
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
  const van = level.vanSpawn;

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
  const objectives = createObjectiveSystem();
  for (const candidate of level.rooms) {
    if (candidate === truckRoom) continue;
    const spot = nearestWalkable(level, candidate.floor, candidate.pos, input.seed);
    if (!spot) continue;
    if (reachFailure(level, candidate, spot)) continue;

    const item = objectives.spawn(kind, level, input.seed, spot);
    if (!item) {
      return fail('item-not-placed', 'the ' + kind + ' was not placed in the building');
    }

    // The placement, taken while the item is still lying where it was put.
    //
    // The proof carries the item to the truck to show that it can be carried
    // out, and the item travels with the carrier: its own position ends up
    // at the van. The place the contract publishes is the place the item was
    // PUT, so the position is copied here, before the carry, and the carry
    // is never allowed to move it.
    //
    // The height is the height the item rests at and not the height of the
    // floor: the objective system settles the item a clearance above the
    // floor on its first frame, so publishing the floor would publish a
    // place the item is not in.
    const placement: Vec3 = {
      x: item.pos.x,
      y: item.pos.y + ITEM_FLOOR_CLEARANCE,
      z: item.pos.z,
    };

    const room = roomAtHeight(level, placement);
    if (!room) {
      return fail(
        'item-unreachable',
        'the ' + kind + ' was placed outside every room of the building',
      );
    }

    const problem = reachFailure(level, room, placement);
    if (problem) {
      return fail(
        'item-unreachable',
        'the ' + kind + ' was placed in the ' + room.name + ' and ' + problem,
      );
    }

    // A gated kind (the sealed relic) must refuse below its readings
    // threshold and open at it - both halves are the promise.
    const required = objectiveRule(kind).requiresReadings ?? 0;
    if (required > 0) {
      objectives.update(1 / 60, objectiveContext(level, van, 0));
      if (objectives.tryPickup(INVESTIGATOR, placement)) {
        return fail(
          'item-unreachable',
          'the ' + kind + ' was picked up below its seal threshold',
        );
      }
      objectives.update(1 / 60, objectiveContext(level, van, required));
    }

    if (!objectives.tryPickup(INVESTIGATOR, placement)) {
      return fail('item-unreachable', 'the ' + kind + ' could not be picked up');
    }

    // The item must not be lying where the truck can already reach it:
    // picked up there, the contract would be over before the investigators
    // had opened a door. The carrier is standing on the spot, and the
    // objective system owns the truck's reach, so it can answer that
    // itself. This has to be asked after the pickup: an item that is still
    // on the floor is never delivered, however close to the truck it lies.
    if (objectives.isDelivered(van)) {
      // Too close to the truck: the next room is tried instead.
      continue;
    }

    // The carrier walks to the truck: the item rides with them.
    objectives.update(1 / 60, objectiveContext(level, van));
    if (!objectives.isDelivered(van)) {
      return fail(
        'item-unreachable',
        'the ' + kind + ' could not be carried out to the truck',
      );
    }

    // The urn's own fragility: brief sprinting intact (and the timer
    // resets), sustained sprinting shatters it. Proven after delivery so
    // the placement above is unaffected - the copy was taken first.
    if (kind === 'urn') {
      objectives.update(0.5, objectiveContext(level, van, 0, true));
      objectives.update(1 / 60, objectiveContext(level, van));
      if (objectives.destroyed()) {
        return fail('item-unreachable', 'the urn shattered under a brief sprint');
      }
      for (let i = 0; i < 8 && !objectives.destroyed(); i++) {
        objectives.update(0.5, objectiveContext(level, van, 0, true));
      }
      if (!objectives.destroyed()) {
        return fail(
          'item-unreachable',
          'the urn did not shatter under sustained sprinting',
        );
      }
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
      item: { kind, room: room.name, pos: placement, reachable: true },
    };
  }

  return fail('item-unreachable', 'no room of this building could hold the ' + kind);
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
 *
 * Walkable does not mean clear: the navigation grid blocks furniture that
 * collides and stands still, but a loose crate is throwable, so it never
 * gets a nav blocker and its cells stay walkable - an item placed there
 * would sit inside the crate. So the ring search skips any cell inside a
 * prop footprint too. The loose prop meshes carry no collider and have no
 * footprint of their own to read, so their authored half extents are
 * rotated and scaled back into world space, the same way the generator
 * placed them.
 *
 * A seed rotates the order the ring's cells are tried, so two contracts
 * with different seeds do not always pick the first cell of the ring. The
 * rotation is a function of the seed alone, so host and late clients agree.
 */
function nearestWalkable(
  level: LevelData,
  floor: number,
  pos: Vec3,
  seed?: number,
): Vec3 | null {
  const grid = getFloorNavGrid(level.nav, floor);
  const cx = Math.floor((pos.x - grid.origin.x) / grid.cell);
  const cz = Math.floor((pos.z - grid.origin.z) / grid.cell);
  for (let r = 0; r <= 8; r++) {
    const ring: Array<[number, number]> = [];
    if (r === 0) ring.push([0, 0]);
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        ring.push([dx, dz]);
      }
    }
    const start = seed === undefined ? 0 : (seed >>> 0) % ring.length;
    for (let i = 0; i < ring.length; i++) {
      const [dx, dz] = ring[(start + i) % ring.length];
      if (!isWalkable(grid, cx + dx, cz + dz)) continue;
      const point = cellToWorld(grid, cx + dx, cz + dz);
      if (canStandAt(level, floor, point)) {
        return { x: point.x, y: pos.y, z: point.z };
      }
    }
  }
  return null;
}

/**
 * True when a point on a floor is clear of every prop footprint.
 *
 * The navigation grid already keeps cells out of furniture that collides
 * and stands still, but a throwable prop is loose - it keeps its own mesh
 * and no collider - so the grid cannot say where it stands. A crate can
 * swallow an item that lands on the same cell. The prop's own authored
 * half extents (the half extents the generator itself measures with) are
 * rotated by its yaw and scaled by its scale, and the point is inside
 * when it falls within them. Decor that cannot hold anything - a rug, a
 * picture, a hanging lamp - has no collider and is skipped. The storey
 * test is the room the prop stands in, so a prop of one floor never
 * shields a placement on the floor above.
 */
export function clearOfProps(level: LevelData, floor: number, point: Vec3): boolean {
  for (const prop of level.props) {
    const propRoom = roomAtHeight(level, prop.pos);
    if (!propRoom || propRoom.floor !== floor) continue;
    const model = buildProp(prop.kind);
    if (!model || !model.collide) continue;
    const cos = Math.abs(Math.cos(prop.rotY));
    const sin = Math.abs(Math.sin(prop.rotY));
    const hx = (cos * model.half.x + sin * model.half.z) * prop.scale;
    const hz = (sin * model.half.x + cos * model.half.z) * prop.scale;
    const nearX = Math.abs(point.x - prop.pos.x) < hx + PROP_FOOTPRINT_MARGIN;
    const nearZ = Math.abs(point.z - prop.pos.z) < hz + PROP_FOOTPRINT_MARGIN;
    if (nearX && nearZ) return false;
  }
  return true;
}

/**
 * How far a prop footprint must clear a placement cell, in metres.
 *
 * The walkable grid already keeps cells out of standing furniture with a
 * 0.12 m clearance; the loose-props check here applies the same margin so
 * an item never lies flush against a crate's wall either.
 */
const PROP_FOOTPRINT_MARGIN = 0.12;

/** True when an investigator can stand at a point on a floor. */
function canStandAt(level: LevelData, floor: number, pos: Vec3): boolean {
  return standsOnFloor(level, floor, pos) && clearOfProps(level, floor, pos);
}

/** True when a point falls on a walkable cell of its floor's grid. */
function standsOnFloor(level: LevelData, floor: number, pos: Vec3): boolean {
  const grid = getFloorNavGrid(level.nav, floor);
  const cx = Math.floor((pos.x - grid.origin.x) / grid.cell);
  const cz = Math.floor((pos.z - grid.origin.z) / grid.cell);
  return isWalkable(grid, cx, cz);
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
 * The two reasons are different problems. A point that is not on a walkable
 * cell of its floor is a spot inside a wall or a piece of furniture, and the
 * object was placed there. A point that can be stood on but cannot be reached
 * is a room that is cut off from the building.
 */
export function reachFailure(
  level: LevelData,
  room: PlacedRoom,
  target: Vec3,
): string | null {
  const entrance = entranceRoom(level);
  if (!entrance) return 'the building has no rooms';
  // findPath() snaps its endpoints to nearby walkable cells, so a goal that is
  // not itself on a cell a body can stand on must not borrow a neighbour.
  if (!canStandAt(level, room.floor, target)) {
    return 'nobody can stand where it was put';
  }
  const start = nearestWalkable(level, entrance.floor, entrance.pos);
  if (!start || !canStandAt(level, entrance.floor, start)) {
    return 'the front door is walled in';
  }
  const end = nearestWalkable(level, room.floor, target);
  if (!end || !canStandAt(level, room.floor, end)) {
    return 'nobody can stand where it was put';
  }
  // The endpoints were checked on these floors' grids, so route on those same
  // floors rather than whichever floor their Y happens to round to.
  if (
    findPath(level.nav, { ...start, y: entrance.baseY }, { ...end, y: room.baseY }) ===
    null
  ) {
    return 'there is no way from the front door to it';
  }
  return null;
}

/**
 * Why a room cannot be entered from the front door, or null when a pair of
 * legs can stand somewhere in it and walk there.
 *
 * The room centre is a geometric point, not a place a body can stand: a
 * signature prop or a run of furniture can sit on it. So the question is asked
 * of every standable cell in the room instead of of the centre alone.
 */
function roomReachFailure(level: LevelData, room: PlacedRoom): string | null {
  const grid = getFloorNavGrid(level.nav, room.floor);
  const spots: Vec3[] = [];
  for (let cz = 0; cz < grid.depth; cz++) {
    for (let cx = 0; cx < grid.width; cx++) {
      if (!isWalkable(grid, cx, cz)) continue;
      const point = cellToWorld(grid, cx, cz);
      if (
        point.x < room.rect.minX ||
        point.x > room.rect.maxX ||
        point.z < room.rect.minZ ||
        point.z > room.rect.maxZ
      ) {
        continue;
      }
      if (canStandAt(level, room.floor, point)) spots.push(point);
    }
  }
  if (spots.length === 0) return 'nobody can stand where it was put';
  spots.sort((a, b) => {
    const da = (a.x - room.pos.x) ** 2 + (a.z - room.pos.z) ** 2;
    const db = (b.x - room.pos.x) ** 2 + (b.z - room.pos.z) ** 2;
    return da - db;
  });
  let why = 'nobody can stand where it was put';
  for (const spot of spots) {
    const problem = reachFailure(level, room, spot);
    if (!problem) return null;
    why = problem;
  }
  return why;
}

/**
 * The context the objective system is driven with: one investigator standing
 * by the truck, no ghost, no events.
 */
function objectiveContext(
  level: LevelData,
  van: Vec3,
  readingsCount = 0,
  sprint = false,
): ObjectiveContext {
  return {
    level,
    players: [playerAt(van, sprint)],
    dt: 1 / 60,
    time: 0,
    vanPos: van,
    ghostPos: null,
    ghostNear: () => false,
    readingsCount,
    random: () => 0.5,
    emit: () => {},
  };
}

/** An investigator standing where the caller says. */
function playerAt(pos: Vec3, sprint = false): PlayerState {
  return {
    id: INVESTIGATOR,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint,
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
    const obstacle = readingObstacle(input.level, reading, input.ghost);
    if (obstacle) {
      return fail(
        'reading-not-obtainable',
        'the ' + reading + ' reading cannot be produced here: ' + obstacle,
      );
    }
    const unreachable = readingReachFailure(input.level, reading);
    if (unreachable) {
      return fail(
        'reading-not-obtainable',
        'the ' + reading + ' reading cannot be gathered here: ' + unreachable,
      );
    }
  }
  const tools = toolsForReadings(input.readings);
  for (const tool of tools) {
    if (!TOOL_DEFS.some((entry) => entry.id === tool)) {
      return fail('reading-not-obtainable', 'the game has no tool called ' + tool);
    }
  }

  for (const tool of tools) {
    const refusal = toolRefusal(input.difficulty, tool);
    if (refusal) return fail('reading-not-obtainable', refusal);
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

/**
 * Why the team cannot hold a tool on this tier, or null when it can.
 *
 * A tier that hands the team a kit has to hand it the kit the contract needs.
 * The tiers that leave the team with the gear it already owns say nothing
 * about what it owns, so the check there is the other half: the tool has to
 * be one the team can hold at all - in the kit the truck hands out, or on
 * sale in the truck shop. Whether the player can afford it is the wallet's
 * business and not something the contract can see, so it is not claimed here.
 */
function toolRefusal(difficulty: Difficulty, tool: string): string | null {
  const kit = getDifficultyProfile(difficulty).startLoadout;
  if (kit.length > 0) {
    if (!kit.includes(tool)) {
      return 'the ' + difficulty + ' tier hands out a kit without the ' + tool;
    }
    return null;
  }
  if (!TRUCK_KIT.includes(tool) && !SHOP_CATALOGUE.some((entry) => entry.id === tool)) {
    return 'the team does not own the ' + tool + ' and the shop does not sell one';
  }
  return null;
}

/**
 * The prop kinds a ghost orb can be, as the readings module has them.
 *
 * The orb is the one reading that lives somewhere in the building: the ghost
 * pushes a ball that is already lying there, and the camera finds the orb on
 * the ball. Every other reading is the ghost's own, and the ghost walks the
 * whole building.
 */
const ORB_KINDS = ['ball', 'ghost_orb', 'orb'];

/**
 * Why a reading cannot be gathered where it is, or null when it can.
 *
 * The orb needs a ball, and the ball sits in a room: the ghost pushes it and
 * the camera films it where it lies, so the room is what has to be reachable
 * from the front door. Which metre of the room's floor the ball rolled onto
 * is not the question - the team films it from anywhere in the room - and
 * asking it of the spot would refuse a contract the game plays, because
 * nearestWalkable can leave the room around a piece of furniture.
 */
function readingReachFailure(level: LevelData, reading: EvidenceId): string | null {
  if (reading !== 'ball') return null;
  let problem = 'the building has no ball in it';
  for (const prop of level.props) {
    if (!ORB_KINDS.includes(prop.kind)) continue;
    const room = roomAtHeight(level, prop.pos);
    if (!room) {
      problem = 'the ball is outside every room of the building';
      continue;
    }
    // The same question the room table asks of every room of every building:
    // can a pair of legs get from the front door into this room at all?
    const why = roomReachFailure(level, room);
    if (!why) return null;
    problem = 'the ball is in the ' + room.name + ' and ' + why;
  }
  return problem;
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
 * The camera takes the picture.
 *
 * The proof drives the real systems rather than models of them: a real
 * ghost controller is built for this ghost in this building (it
 * materialises in one of the building's rooms, as it does on the night),
 * a room an investigator can walk to is found for the framing above, and
 * the controller's own exported `isVisibleToCamera` - the same function
 * the host hands the equipment layer - decides whether the ghost is on
 * the feed. That answer is the ghost's real vanish clock: zero at birth
 * for every ghost, started only by being filmed, for the seconds the
 * rule's own `vanishesWhenFilmed` names (the Phantom's tell). The
 * photograph event itself is then produced by the equipment layer's own
 * `useCamera`, with the ghost at the controller's real position and the
 * camera a camera-range away from it.
 *
 * A camera is a pair of eyes of its own: it needs no torch, no silhouette and
 * no manifest (presence.ts, the `cameraOnly` rule). Whether the ghost would
 * resolve to a player's eye while it roams is not the question the camera
 * asks, and asking it refused nights the game plays.
 *
 * What can stop the photograph is the tool: a camera is not free, so the team
 * has to be able to hold one on this tier. What can also stop it is the
 * building: a ghost materialising only in rooms nobody can walk to cannot
 * be framed at all.
 */
function provePhoto(input: FinishInput): FinishResult {
  const refusal = toolRefusal(input.difficulty, 'camera');
  if (refusal) return fail('item-unreachable', refusal);

  const rule = ruleFor(input.ghost.id);
  const distance = Math.max(1, Math.min(3, BASE_RANGE.camera / 2));
  const level = input.level;

  // The real controller, materialised as the host materialises it: its
  // constructor picks a room of this building from the context's random
  // source, so walking the fraction across the rooms walks the ghost
  // through every room it could start the night in. The first placement
  // an investigator can actually reach (the delivery proof's standard)
  // is the one the photograph is taken from; if none is reachable, the
  // contract cannot honestly promise a picture.
  let framedRoom: PlacedRoom | null = null;
  let ghostPos: Vec3 | null = null;
  let onFeed = false;
  const roomCount = Math.max(1, level.rooms.length);
  for (let i = 0; i < roomCount; i++) {
    const controller = createGhostController(input.ghost, {
      players: [playerAt(level.vanSpawn)],
      level,
      dt: 1 / 60,
      time: 0,
      findPath: () => null,
      emit: () => {},
      random: () => (i + 0.5) / roomCount,
    });
    const pos = controller.position;
    const room = roomAtHeight(level, pos);
    if (!room) continue;
    if (roomReachFailure(level, room)) continue;
    framedRoom = room;
    ghostPos = { x: pos.x, y: pos.y, z: pos.z };
    onFeed = isVisibleToCamera(controller);
    break;
  }
  if (!framedRoom || !ghostPos) {
    return fail(
      'item-unreachable',
      'the ' +
        input.ghost.name +
        ' has no room in this building that an investigator can walk to and frame',
    );
  }

  let photographed = false;
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['camera']);
  equipment.equip('camera');
  equipment.use(
    'camera',
    equipmentContext({
      position: { x: ghostPos.x, y: ghostPos.y, z: ghostPos.z - distance },
      forward: { x: 0, y: 0, z: 1 },
      ghostDistance: distance,
      ghostPos,
      ghostVisibleToCamera: onFeed,
      emit: (event) => {
        if (event.kind === 'photograph') photographed = true;
      },
    }),
  );
  if (!photographed) {
    return fail('item-unreachable', 'the camera could not take the photograph');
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
      ' in the ' +
      framedRoom.name +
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
 *
 * Driven through the real systems, as the photo proof is: a real ghost
 * controller materialised in this building, the equipment layer's own
 * `useSmudge` burn wired to the controller's own `applySmudge` (the same
 * call the host makes, main.ts burnSmudge), and the hold measured by
 * ticking that controller until it comes unstuck. The expected hold is
 * the controller's shared `smudgeStunSeconds` fold - the same function
 * `blind` itself uses - so the proof cannot promise a hold, or a
 * resistance, the game does not have.
 */
function proveSmudge(input: FinishInput): FinishResult {
  const level = input.level;
  const rule = ruleFor(input.ghost.id);

  // The ghost, materialised as the host materialises it, in the first
  // room an investigator can walk to (the delivery proof's standard).
  let controller: ReturnType<typeof createGhostController> | null = null;
  const roomCount = Math.max(1, level.rooms.length);
  for (let i = 0; i < roomCount && !controller; i++) {
    const candidate = createGhostController(input.ghost, {
      players: [playerAt(level.vanSpawn)],
      level,
      dt: 1 / 60,
      time: 0,
      findPath: () => null,
      emit: () => {},
      random: () => (i + 0.5) / roomCount,
    });
    const room = roomAtHeight(level, candidate.position);
    if (room && !roomReachFailure(level, room)) controller = candidate;
  }
  if (!controller) {
    return fail(
      'item-unreachable',
      'the ' +
        input.ghost.name +
        ' has no room in this building that an investigator can walk to',
    );
  }

  let blindSeconds = 0;
  let burned = false;
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['smudge']);
  equipment.equip('smudge');
  equipment.use(
    'smudge',
    equipmentContext({
      position: { ...controller.position },
      burnSmudge: (pos, seconds) => {
        applySmudge(controller, pos, seconds);
        burned = true;
        blindSeconds = seconds;
        return true;
      },
    }),
  );
  if (!burned) {
    return fail('item-unreachable', 'there was no smudge stick to burn');
  }

  const expected = smudgeStunSeconds(blindSeconds, rule);
  if (!(expected > 0)) {
    return fail(
      'item-unreachable',
      'the smoke does not hold the ' + input.ghost.name + ' at all',
    );
  }
  // Measure the hold on the real controller: tick at half-second steps
  // until it comes unstuck. Coarse steps keep even the Spirit's long hold
  // (blind x30) to a few hundred ticks. The snapshot's mode is refreshed
  // inside update(), so the frozen check rides on the ticks themselves:
  // a blind that never took shows held == one step against an expected
  // hold of seconds, and fails the comparison below.
  const step = 0.5;
  let held = 0;
  const tickCtx = {
    players: [playerAt(controller.position)],
    level,
    time: 0,
    findPath: () => null,
    emit: () => {},
    random: () => 0.5,
  };
  do {
    controller.update(step, { ...tickCtx, dt: step, time: held });
    held += step;
  } while (controller.state.mode === 'frozen' && held <= expected + step * 4);
  if (Math.abs(held - expected) > step * 2 + 0.1) {
    return fail(
      'item-unreachable',
      'the smoke held the ' +
        input.ghost.name +
        ' for ' +
        held.toFixed(1) +
        ' s, not the ' +
        expected.toFixed(1) +
        ' s its own rule promises',
    );
  }
  return {
    ok: true,
    code: null,
    detail:
      'a smudge stick burns and holds the ' +
      input.ghost.name +
      ' out of its room for ' +
      expected.toFixed(1) +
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
