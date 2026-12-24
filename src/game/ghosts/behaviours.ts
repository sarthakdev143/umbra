/**
 * Per-ability ghost behaviours.
 *
 * Everything that makes one ghost feel different from another lives here:
 * where it likes to hang out, what it does to the world, and how each of the
 * ability flags changes what the ghost is allowed to do.
 */

import { CONFIG } from '../../core/config';
import { clamp } from '../../core/math';
import type { PlayerId, PlayerState, Vec3 } from '../../core/types';
import type { GhostDef, LightInstance } from '../data/schema';
import type { GhostContext } from './types.js';
import type { EvidenceRuntime } from './evidence.js';
import { pulseEvidence } from './evidence.js';
import { hasEvidence } from './evidence.js';
import { GHOST_PROXIMITY_DRAIN_PER_SEC } from '../sanity.js';
import { ruleFor } from './rules.js';
import { DOOR_SLAM_SECONDS, swingDoor } from '../level/doors.js';
import {
  dist2D,
  dist3D,
  hasLineOfSight,
  nearestDoor,
  nearestLight,
  nearestProp,
  normaliseRoomType,
} from './util.js';

/** Beyond this distance nobody can see the ghost, so it stops caring. */
const LOS_RANGE = 26;

/** What the ghost can tell about the players and the lighting around it. */
export interface GhostEnvironment {
  /** A living player has line of sight to the ghost. */
  observed: boolean;
  /** A living player is looking straight at the ghost. */
  watched: boolean;
  /** A flashlight beam is pointed at the ghost. */
  litOn: boolean;
  /** The ghost stands inside the radius of a light source. */
  areaLit: boolean;
  /** The closest living player. */
  nearest: PlayerState | null;
  /** Distance to the closest living player. */
  nearestDist: number;
}

/** Why the ghost cannot move right now. */
export type FreezeReason = 'observed' | 'light' | null;

/** Cosine of a 60 degree half angle: the player's field of view. */
const VIEW_HALF_ANGLE_COS = 0.5;

/** Scratch point reused for the player's eye position. */
const SCRATCH_EYE: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Reads the world around the ghost: who can see it, whether a torch is on it
 * and whether it is standing in the light.
 */
export function evaluateEnvironment(
  ctx: GhostContext,
  pos: Vec3,
  out: GhostEnvironment,
): GhostEnvironment {
  out.observed = false;
  out.watched = false;
  out.litOn = false;
  out.areaLit = false;
  out.nearest = null;
  out.nearestDist = Infinity;

  const players = ctx.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.dead) continue;
    const d = dist3D(pos, p.pos);
    if (d < out.nearestDist) {
      out.nearestDist = d;
      out.nearest = p;
    }
    if (d > LOS_RANGE) continue;

    SCRATCH_EYE.x = p.pos.x;
    SCRATCH_EYE.y = p.pos.y + CONFIG.world.playerHeight * 0.9;
    SCRATCH_EYE.z = p.pos.z;
    if (!hasLineOfSight(ctx.level, SCRATCH_EYE, pos)) continue;

    out.observed = true;
    if (inViewCone(p, pos)) out.watched = true;
    if (p.flashlightOn && inFlashlightCone(p, pos)) out.litOn = true;
  }

  const lights = ctx.level.lights;
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    if (l.intensity <= 0.05) continue;
    if (dist3D(pos, l.pos) <= l.distance) {
      out.areaLit = true;
      break;
    }
  }

  return out;
}

/**
 * True when the ghost is inside the player's field of view.
 * A player standing with their back to the ghost is not "watching" it.
 */
export function inViewCone(player: PlayerState, pos: Vec3): boolean {
  const dx = pos.x - player.pos.x;
  const dz = pos.z - player.pos.z;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len < 2.5) return true;
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const cos = (fx * dx + fz * dz) / len;
  return cos >= VIEW_HALF_ANGLE_COS;
}

/** True when the player's torch beam covers the ghost. */
export function inFlashlightCone(player: PlayerState, pos: Vec3): boolean {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const dx = pos.x - player.pos.x;
  const dz = pos.z - player.pos.z;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len < 1e-4) return true;
  const cos = (fx * dx + fz * dz) / len;
  return cos >= Math.cos((CONFIG.flashlight.angleDeg * Math.PI) / 180);
}

/**
 * The ability flags that stop the ghost dead.
 * Returns the reason, or null when the ghost may move.
 */
export function movementBlock(def: GhostDef, env: GhostEnvironment): FreezeReason {
  const a = def.abilities;
  if (a.cannotMoveInLight === true && env.litOn) return 'light';
  return null;
}

/**
 * Rooms a ghost prefers, keyed by the ghost's id.
 *
 * This is the ghost's own list: what the ghost is like, before any
 * building has a say. Every room named here is a room id the maps
 * actually build - the ids in MapSpec.rooms - and a ghost that prefers a
 * room no building has is a ghost with no preferred room at all, and it
 * roams where the roster says it haunts. The list is ordered, and the
 * ghost takes the first of them the building it is in actually has.
 *
 * The key is the ghost's id, written exactly as the roster writes it, and
 * the lookup is exact. A key that is not an id is a lookup that never
 * matches: the ghost falls through to the default rooms and haunts a
 * place it was never written for, and nothing says so. That is the kind
 * of bug that hides itself, so tools/inspect-ghosts.ts checks every key
 * against the roster and every room against the maps.
 *
 * A building that names its own rooms (MapSpec.activityRooms) says so for
 * every ghost in it, and the building's list is the one that is used. The
 * rule that decides between them is preferredRoomTypes below, so there is
 * only ever one of them.
 */
export const ROOM_PREFERENCES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['aswang', ['infirmary', 'attic', 'hallway']],
  ['banshee', ['hallway', 'attic', 'foyer']],
  ['dayan', ['kitchen', 'foyer', 'hallway']],
  ['deildegast', ['basement', 'utility_room', 'attic']],
  ['demon', ['kitchen', 'hallway', 'foyer']],
  ['deogen', ['hallway', 'attic', 'foyer']],
  ['gallu', ['living_room', 'bedroom', 'kitchen']],
  ['goryo', ['infirmary', 'bedroom', 'attic']],
  ['hantu', ['basement', 'utility_room', 'kitchen']],
  ['jinn', ['attic', 'utility_room', 'basement']],
  ['kormos', ['hallway', 'attic', 'basement']],
  ['mare', ['bedroom', 'day_room', 'hallway']],
  ['moroi', ['attic', 'infirmary', 'utility_room']],
  ['myling', ['hallway', 'attic', 'foyer']],
  ['obake', ['infirmary', 'foyer', 'bedroom']],
  ['obambo', ['living_room', 'bedroom', 'hallway']],
  ['oni', ['hallway', 'greenhouse', 'foyer']],
  ['onryo', ['bedroom', 'foyer', 'hallway']],
  ['phantom', ['hallway', 'study', 'foyer']],
  ['poltergeist', ['kitchen', 'living_room', 'bedroom']],
  ['raiju', ['study', 'living_room', 'hallway']],
  ['revenant', ['hallway', 'study', 'foyer']],
  ['shade', ['bedroom', 'day_room', 'living_room']],
  ['spirit', ['hallway', 'foyer', 'bedroom']],
  ['thaye', ['living_room', 'bedroom', 'hallway']],
  ['the_mimic', ['foyer', 'hallway', 'kitchen']],
  ['the_twins', ['bedroom', 'day_room', 'hallway']],
  ['wraith', ['hallway', 'attic', 'basement']],
  ['yokai', ['attic', 'utility_room', 'basement']],
  ['yurei', ['hallway', 'foyer', 'bedroom']],
];

const DEFAULT_ROOMS = ['hallway', 'foyer', 'bedroom'];

/**
 * The rooms the ghost's own roster says it prefers.
 *
 * This is a fact about the ghost, not a rule: it says what the ghost is
 * like, and it is the answer for a building that names no rooms of its
 * own. It does not decide anything - {@link preferredRoomTypes} does.
 *
 * The key is matched exactly, so a key can never match the wrong ghost
 * and a ghost whose key is wrong falls through to the default rooms
 * instead of the rooms written for it. The inspector checks every key
 * against the roster, so that fall-through cannot happen quietly.
 */
export function ownRoomTypes(def: GhostDef): readonly string[] {
  const id = def.id.toLowerCase();
  const name = def.name.toLowerCase().replace(/[\s_]+/g, '');
  for (const [key, rooms] of ROOM_PREFERENCES) {
    if (id === key) return rooms;
    if (name === key.replace(/[\s_]+/g, '')) return rooms;
  }
  return DEFAULT_ROOMS;
}

/**
 * The rooms this ghost prefers.
 *
 * One rule, and only one: the building's own list wins when the building
 * has one, and the ghost's own list is the answer when the building does
 * not. There is no second rule that can disagree with this one, so the
 * ghost and the contract that promised it a room are always talking about
 * the same room.
 *
 * @param mapRooms the rooms the building says its ghost prefers, from the
 * map's own table. Left out, or empty, the ghost's own list is the answer.
 */
export function preferredRoomTypes(
  def: GhostDef,
  mapRooms?: readonly string[],
): readonly string[] {
  const fromMap = (mapRooms ?? []).filter((room) => room.trim() !== '');
  if (fromMap.length > 0) return fromMap;
  return ownRoomTypes(def);
}

/**
 * True when the room's archetype is one the ghost prefers.
 *
 * @param mapRooms the rooms the building says its ghost prefers. Left out,
 * the ghost's own list is the answer.
 */
export function isPreferredRoom(
  def: GhostDef,
  roomType: string,
  mapRooms?: readonly string[],
): boolean {
  const wanted = preferredRoomTypes(def, mapRooms).map(normaliseRoomType);
  return wanted.includes(normaliseRoomType(roomType));
}

/* ------------------------------------------------------------------ events */

/**
 * The things a ghost can do to the world.
 *
 * The names are the ones the descriptions use: the airball is the push of
 * air that moves something without touching it, the light off is a lamp the
 * ghost puts out, the door slam is a door it throws shut on an investigator,
 * and the sing is the Banshee's singing event.
 */
export type GhostEventKind =
  | 'objectThrow'
  | 'objectMove'
  | 'airball'
  | 'lightFlicker'
  | 'lightOff'
  | 'door'
  | 'doorSlam'
  | 'writing'
  | 'saltSteal'
  | 'spiritbox'
  | 'sing'
  | 'scream';

/** Pre-allocated pool so picking an event never allocates. */
export const GHOST_EVENT_POOL: GhostEventKind[] = [
  'objectThrow',
  'objectMove',
  'airball',
  'lightFlicker',
  'lightOff',
  'door',
  'doorSlam',
  'writing',
  'saltSteal',
  'spiritbox',
  'sing',
  'scream',
];

const THROWABLE_KINDS = [
  'ball',
  'bottle',
  'can',
  'plate',
  'book',
  'shoe',
  'cup',
  'pan',
];
const MOVABLE_KINDS = ['ball', 'shoe', 'book', 'plate', 'cup', 'can', 'bottle'];
const SALT_KINDS = ['salt', 'salt_pile', 'saltpile'];

/**
 * Fills `pool` with the events this ghost can actually perform from where it
 * is standing and returns how many entries are valid.
 */
export function fillEventPool(
  def: GhostDef,
  ctx: GhostContext,
  pos: Vec3,
  pool: GhostEventKind[],
): number {
  const level = ctx.level;
  let n = 0;
  const rule = ruleFor(def.id);
  const banned = rule.neverEvents ?? [];
  const has = (id: string): boolean => {
    for (const e of def.evidence) if (e === id) return true;
    return false;
  };
  const allowed = (kind: GhostEventKind): boolean => banned.indexOf(kind) < 0;

  if (nearestProp(level, THROWABLE_KINDS, pos, 12)) pool[n++] = 'objectThrow';
  if (nearestProp(level, MOVABLE_KINDS, pos, 12)) pool[n++] = 'objectMove';
  // The airball is a push of air: it moves something without touching it, so
  // it needs something movable near it and nothing else.
  if (nearestProp(level, MOVABLE_KINDS, pos, 12)) pool[n++] = 'airball';
  if (nearestLight(level, pos, 18)) pool[n++] = 'lightFlicker';
  // Some ghosts never put a light out. The Raiju can never turn the power
  // off, so it does not get the event at all.
  if (rule.neverTurnsLightsOff !== true && nearestLight(level, pos, 18)) {
    pool[n++] = 'lightOff';
  }
  if (nearestDoor(level, pos, 18)) pool[n++] = 'door';
  // The Yurei slams the doors on the investigators; the others only work
  // them.
  if (rule.slamsDoors === true && nearestDoor(level, pos, 18)) {
    pool[n++] = 'doorSlam';
  }
  if (has('writing')) pool[n++] = 'writing';
  // The salt a ghost steals is the salt the investigators poured out, so the
  // piles on the floor count and not only the ones that are props.
  const canSteal = def.abilities.stealsSalt === true;
  const saltNear =
    canSteal &&
    ((ctx.saltPiles?.length ?? 0) > 0 ||
      nearestProp(level, SALT_KINDS, pos, 10) !== null);
  if (saltNear) pool[n++] = 'saltSteal';
  if (def.abilities.hideFromSpiritBox !== true) pool[n++] = 'spiritbox';
  // The Banshee sings more often than the other ghosts. The singing is its
  // own event, so it can be told apart from the noise the others make.
  if (rule.singsOften === true) pool[n++] = 'sing';
  pool[n++] = 'scream';

  // The events this ghost never performs are struck out of the pool, so the
  // draw can never pick one.
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (!allowed(pool[i])) continue;
    pool[kept++] = pool[i];
  }
  return kept;
}

/**
 * Performs one event and emits the world event the client plays the sound for.
 *
 * `thrown` collects the props that have already been thrown in this burst,
 * so a ghost that throws several objects at once picks a different one
 * each time.
 *
 * It answers with the id of what it acted on, or null when it could not do
 * the thing at all. The id matters: the Deildegast counts the props the
 * investigators moved, and a prop the ghost shifted itself is not one of
 * theirs.
 */
export function performEvent(
  kind: GhostEventKind,
  def: GhostDef,
  ctx: GhostContext,
  pos: Vec3,
  rt: EvidenceRuntime,
  target: PlayerState | null,
  thrown?: Set<string>,
): string | null {
  const level = ctx.level;
  const rule = ruleFor(def.id);
  switch (kind) {
    case 'objectThrow': {
      // The ghost throws at its victim, so the object is the one near the
      // victim. A ghost that hunts from the far side of the building still
      // throws something at the person it is chasing, instead of finding
      // nothing near itself and silently throwing nothing at all.
      const prop =
        (target ? nearestProp(level, THROWABLE_KINDS, target.pos, 12, thrown) : null) ??
        nearestProp(level, THROWABLE_KINDS, pos, 12, thrown);
      if (!prop) return null;
      thrown?.add(prop.id);
      ctx.emit({
        kind: 'objectThrow',
        pos: prop.pos,
        id: prop.id,
        data: { propId: prop.id, targetId: target?.id ?? null, ghost: def.id },
      });
      return prop.id;
    }
    case 'objectMove': {
      const prop = nearestProp(level, MOVABLE_KINDS, pos, 12);
      if (!prop) return null;
      prop.pos.x += (ctx.random() - 0.5) * 0.6;
      prop.pos.z += (ctx.random() - 0.5) * 0.6;
      // A chair dragged across the floor names its own sound, ahead of the
      // voice resolution (the same precedence a named footstep surface gets).
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop.pos,
        id: prop.id,
        data:
          prop.kind === 'chair'
            ? {
                type: 'objectMove',
                propId: prop.id,
                ghost: def.id,
                sound: 'chairScrape',
              }
            : { type: 'objectMove', propId: prop.id, ghost: def.id },
      });
      return prop.id;
    }
    case 'airball': {
      // A push of air: the prop slides, and nothing is holding it.
      const prop = nearestProp(level, MOVABLE_KINDS, pos, 12);
      if (!prop) return null;
      const angle = ctx.random() * Math.PI * 2;
      const push = 1.2 + ctx.random() * 1.4;
      prop.pos.x += Math.cos(angle) * push;
      prop.pos.z += Math.sin(angle) * push;
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop.pos,
        id: prop.id,
        data: { type: 'airball', propId: prop.id, ghost: def.id, sound: 'throwWhoosh' },
      });
      return prop.id;
    }
    case 'lightFlicker': {
      const light = nearestLight(level, pos, 18);
      if (!light) return null;
      ctx.emit({
        kind: 'lightFlicker',
        pos: light.pos,
        data: { ghost: def.id, intensity: light.intensity },
      });
      pulseEvidence(rt, 'light', 2);
      return 'light';
    }
    case 'lightOff': {
      // The light really goes out. A ghost that never turns a light off (the
      // Raiju) does not get this event at all.
      if (rule.neverTurnsLightsOff === true) return null;
      const light = nearestLight(level, pos, 18);
      if (!light) return null;
      if (!setLightBrightness(def, light, 0)) return null;
      ctx.emit({
        kind: 'lightFlicker',
        pos: light.pos,
        data: { ghost: def.id, intensity: 0, off: true },
      });
      pulseEvidence(rt, 'light', 3);
      return 'light';
    }
    case 'door': {
      const door = nearestDoor(level, pos, 18);
      if (!door) return null;
      swingDoor(door, !door.open);
      ctx.emit({
        kind: 'door',
        pos: door.pos,
        id: door.id,
        data: { ghost: def.id, open: door.open },
      });
      return door.id;
    }
    case 'doorSlam': {
      // The door is thrown shut on the investigator it can reach.
      const door = nearestDoor(level, pos, 18);
      if (!door) return null;
      swingDoor(door, false, DOOR_SLAM_SECONDS);
      ctx.emit({
        kind: 'door',
        pos: door.pos,
        id: door.id,
        data: { ghost: def.id, open: false, slam: true, state: 'slam' },
      });
      return door.id;
    }
    case 'writing': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: { type: 'writing', ghost: def.id },
      });
      return 'event';
    }
    case 'saltSteal': {
      // The pile the investigators poured out is picked up and put down
      // somewhere else. The host is told to take it off the floor.
      const pile = nearestSaltPile(ctx, pos);
      if (!pile) return null;
      const taken = {
        x: pile.pos.x + (ctx.random() - 0.5) * 4,
        z: pile.pos.z + (ctx.random() - 0.5) * 4,
      };
      ctx.scatterSalt?.(pile.pos);
      ctx.emit({
        kind: 'saltBreak',
        pos: { x: taken.x, y: pile.pos.y, z: taken.z },
        data: { ghost: def.id, stolen: true, from: pile.pos },
      });
      return 'event';
    }
    case 'spiritbox': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: {
          type: 'spiritbox',
          ghost: def.id,
          mimic: def.abilities.mimicsVoice === true,
        },
      });
      return 'event';
    }
    case 'sing': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: { type: 'sing', ghost: def.id, sound: def.sound.event },
      });
      return 'event';
    }
    case 'scream': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: { type: 'scream', ghost: def.id, sound: def.sound.event },
      });
      return 'event';
    }
  }
}

/**
 * The only way the ghost layer writes a light's brightness.
 *
 * A ghost that never turns a light on is refused: the Mare and the Onryo
 * work the darkness, and the lamps they find are left as they found them.
 * The ghost layer never raises a lamp today, and this is where that stays
 * true.
 */
export function setLightBrightness(
  def: GhostDef,
  light: LightInstance,
  intensity: number,
): boolean {
  if (ruleFor(def.id).neverTurnsLightsOn === true && intensity > light.intensity) {
    return false;
  }
  light.intensity = intensity;
  return true;
}

/** The nearest salt pile on the floor, from the ones the investigators poured. */
function nearestSaltPile(
  ctx: GhostContext,
  pos: Vec3,
): { pos: Vec3; radius: number } | null {
  let best: { pos: Vec3; radius: number } | null = null;
  let bestDist = 10 * 10;
  for (const pile of ctx.saltPiles ?? []) {
    const d = dist2D(pos.x, pos.z, pile.pos.x, pile.pos.z);
    if (d > bestDist) continue;
    bestDist = d;
    best = pile;
  }
  return best;
}

/* ---------------------------------------------------------------- abilities */

/**
 * Drains sanity from the players.
 *
 * Every ghost bleeds a little sanity when it is close; ghosts with the
 * `drainsSanity` flag keep bleeding from a distance as well.
 *
 * Three ghosts do something different here:
 *
 *  - the Jinn takes a quarter of a player's nerve in one go rather than
 *    bleeding it away second by second,
 *  - the Moroi curses the investigator who asked it a question, and a cursed
 *    investigator loses their nerve faster,
 *  - the Oni drains double sanity when it touches a player during a ghost
 *    event.
 */
export function drainSanity(
  def: GhostDef,
  ctx: GhostContext,
  dt: number,
  pos: Vec3,
  eventTimers: Map<PlayerId, number>,
  cursed?: ReadonlySet<PlayerId>,
  duringEvent = false,
): void {
  const drains = def.abilities.drainsSanity === true;
  const rule = ruleFor(def.id);
  // The tier decides how fast the ghost bleeds the investigators' nerve.
  // One shared proximity constant (sanity.ts), tier-scaled here; the bot
  // tick uses the same constant untiered. Note this writes the host's
  // per-tick player copies (main collectPlayerStates rebuilds them every
  // frame from each investigator's own sanity source), so the drain shows
  // in this tick's targeting reads and sanityDrain events, not in any
  // player's persistent sanity - humans decay ambiently on their own
  // clients, bots in their own tick.
  const tier = def.tier?.sanityDrain ?? 1;
  const rate = GHOST_PROXIMITY_DRAIN_PER_SEC * (drains ? 2.4 : 1) * tier;
  for (const p of ctx.players) {
    if (p.dead) continue;
    const d = dist3D(pos, p.pos);
    // Draining ghosts keep working from far away, ordinary ones only up close.
    const reach = drains ? 14 : 7;
    const prox = clamp(1 - d / reach, 0, 1);
    if (prox <= 0) continue;
    let amount = rate * (drains ? 0.35 + 0.65 * prox : prox) * dt;
    // The Oni takes twice as much when it touches a player during one of its
    // own ghost events.
    if (
      duringEvent &&
      rule.sightDrainFactor !== undefined &&
      rule.sightDrainFactor !== 1
    ) {
      const touching = d <= CONFIG.ghost.killRange * 1.6;
      if (touching) amount *= rule.sightDrainFactor;
    }
    // The Moroi's curse makes the investigator who asked it a question lose
    // their nerve faster than anybody else.
    if (cursed?.has(p.id) === true) {
      amount *= rule.curseDrainFactor ?? 1;
    }
    p.sanity = clamp(p.sanity - amount, 0, CONFIG.sanity.max);

    // The event is throttled: one every half second, not one per frame.
    if (drains) {
      const timer = (eventTimers.get(p.id) ?? 0) - dt;
      if (timer <= 0) {
        eventTimers.set(p.id, 0.5);
        ctx.emit({
          kind: 'sanityDrain',
          pos: p.pos,
          id: p.id,
          data: { amount, ghost: def.id, applied: true },
        });
      } else {
        eventTimers.set(p.id, timer);
      }
    }
  }
}

/**
 * Teleports the ghost a short distance when nobody is watching it.
 *
 * The Wraith teleports to a random investigator and becomes active around
 * them; every other ghost that teleports lands somewhere near where it was.
 *
 * Returns true when the ghost actually moved.
 */
export function teleport(
  def: GhostDef,
  ctx: GhostContext,
  pos: Vec3,
  observed: boolean,
): boolean {
  if (def.abilities.teleports !== true) return false;
  if (observed) return false;
  const rule = ruleFor(def.id);
  let jump = 3 + ctx.random() * 6;
  let angle = ctx.random() * Math.PI * 2;
  if (rule.teleportsToPlayer === true) {
    // It goes to an investigator, not to a patch of floor.
    const living = ctx.players.filter((p) => !p.dead);
    if (living.length === 0) return false;
    const pick =
      living[Math.min(living.length - 1, Math.floor(ctx.random() * living.length))];
    const dx = pick.pos.x - pos.x;
    const dz = pick.pos.z - pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) return false;
    angle = Math.atan2(dz, dx);
    // It lands beside them, not on top of them: a ghost that appears inside
    // the investigator is a bug, not a jump.
    jump = Math.max(2, len - 3);
  }
  pos.x += Math.cos(angle) * jump;
  pos.z += Math.sin(angle) * jump;
  ctx.emit({
    kind: 'ghostEvent',
    pos,
    data: { type: 'teleport', ghost: def.id, distance: jump },
  });
  return true;
}

/** Distance between two world points on the floor plane. */
export function floorDistance(a: Vec3, b: Vec3): number {
  return dist2D(a.x, a.z, b.x, b.z);
}

/**
 * True when the ghost has the D.O.T.S. evidence, so it has a silhouette that
 * the projector can find.
 */
export function hasSilhouette(def: GhostDef): boolean {
  return hasEvidence(def, 'dots');
}
