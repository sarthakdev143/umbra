/**
 * Per-ability ghost behaviours.
 *
 * Everything that makes one ghost feel different from another lives here:
 * where it likes to hang out, what it does to the world, and how each of the
 * twelve ability flags changes what the ghost is allowed to do.
 */

import { CONFIG } from '../../core/config';
import { clamp } from '../../core/math';
import type { PlayerId, PlayerState, Vec3 } from '../../core/types';
import type { GhostDef } from '../data/schema';
import type { GhostContext } from './types.js';
import type { EvidenceRuntime } from './evidence.js';
import { pulseEvidence } from './evidence.js';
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
export type FreezeReason = 'observed' | 'light' | 'dark' | null;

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
  if (a.onlyMovesWhenUnobserved === true && env.watched) return 'observed';
  if (a.cannotMoveInLight === true && env.litOn) return 'light';
  if (a.onlyMovesInDark === true && (env.litOn || env.areaLit)) return 'dark';
  return null;
}

/** Rooms a ghost prefers, keyed by a keyword of its id or name. */
const ROOM_PREFERENCES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['aswang', ['shrine', 'attic', 'hallway']],
  ['banshee', ['hallway', 'attic', 'foyer']],
  ['dayan', ['kitchen', 'foyer', 'hallway']],
  ['deildegast', ['basement', 'cellar', 'attic']],
  ['demon', ['kitchen', 'hallway', 'foyer']],
  ['deogen', ['hallway', 'attic', 'foyer']],
  ['gallu', ['livingroom', 'bedroom', 'kitchen']],
  ['goryo', ['shrine', 'bedroom', 'attic']],
  ['hantu', ['basement', 'cellar', 'kitchen']],
  ['jinn', ['attic', 'cellar', 'basement']],
  ['kormos', ['hallway', 'attic', 'basement']],
  ['mare', ['bedroom', 'nursery', 'hallway']],
  ['moroi', ['attic', 'shrine', 'cellar']],
  ['muling', ['hallway', 'attic', 'foyer']],
  ['obake', ['shrine', 'foyer', 'bedroom']],
  ['obambo', ['livingroom', 'bedroom', 'hallway']],
  ['oni', ['hallway', 'temple', 'foyer']],
  ['onryo', ['bedroom', 'foyer', 'hallway']],
  ['phantom', ['hallway', 'office', 'foyer']],
  ['poltergeist', ['kitchen', 'livingroom', 'bedroom']],
  ['raiju', ['office', 'livingroom', 'hallway']],
  ['revenant', ['hallway', 'office', 'foyer']],
  ['shade', ['bedroom', 'nursery', 'livingroom']],
  ['spirit', ['hallway', 'foyer', 'bedroom']],
  ['thaye', ['livingroom', 'bedroom', 'hallway']],
  ['mimic', ['foyer', 'hallway', 'kitchen']],
  ['twins', ['bedroom', 'nursery', 'hallway']],
  ['wraith', ['hallway', 'attic', 'basement']],
  ['yokai', ['attic', 'cellar', 'basement']],
  ['yurei', ['hallway', 'foyer', 'bedroom']],
];

const DEFAULT_ROOMS = ['hallway', 'foyer', 'bedroom'];

/** The room archetypes this ghost likes to hang out in. */
export function preferredRoomTypes(def: GhostDef): readonly string[] {
  const id = def.id.toLowerCase();
  const name = def.name.toLowerCase();
  for (const [key, rooms] of ROOM_PREFERENCES) {
    if (id.includes(key) || name.includes(key)) return rooms;
  }
  return DEFAULT_ROOMS;
}

/** True when the room's archetype is one the ghost prefers. */
export function isPreferredRoom(def: GhostDef, roomType: string): boolean {
  const wanted = preferredRoomTypes(def).map(normaliseRoomType);
  return wanted.includes(normaliseRoomType(roomType));
}

/* ------------------------------------------------------------------ events */

/** The things a ghost can do to the world. */
export type GhostEventKind =
  | 'objectThrow'
  | 'objectMove'
  | 'lightFlicker'
  | 'door'
  | 'writing'
  | 'ball'
  | 'candle'
  | 'saltSteal'
  | 'doll'
  | 'spiritbox'
  | 'scream';

/** Pre-allocated pool so picking an event never allocates. */
export const GHOST_EVENT_POOL: GhostEventKind[] = [
  'objectThrow',
  'objectMove',
  'lightFlicker',
  'door',
  'writing',
  'ball',
  'candle',
  'saltSteal',
  'doll',
  'spiritbox',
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
const CANDLE_KINDS = ['candle', 'candles', 'campfire', 'fire'];
const SALT_KINDS = ['salt', 'salt_pile', 'saltpile'];
const DOLL_KINDS = ['doll', 'voodoo', 'voodoo_doll'];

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
  const has = (id: string): boolean => {
    for (const e of def.evidence) if (e === id) return true;
    return false;
  };

  if (nearestProp(level, THROWABLE_KINDS, pos, 12)) pool[n++] = 'objectThrow';
  if (nearestProp(level, MOVABLE_KINDS, pos, 12)) pool[n++] = 'objectMove';
  if (nearestLight(level, pos, 18)) pool[n++] = 'lightFlicker';
  if (nearestDoor(level, pos, 18)) pool[n++] = 'door';
  if (has('writing')) pool[n++] = 'writing';
  if (nearestProp(level, ['ball', 'ghost_orb', 'orb'], pos, 14)) pool[n++] = 'ball';
  if (nearestProp(level, CANDLE_KINDS, pos, 10)) pool[n++] = 'candle';
  if (def.abilities.stealsSalt === true && nearestProp(level, SALT_KINDS, pos, 10)) {
    pool[n++] = 'saltSteal';
  }
  if (has('doll') && nearestProp(level, DOLL_KINDS, pos, 12)) pool[n++] = 'doll';
  if (def.abilities.hideFromSpiritBox !== true) pool[n++] = 'spiritbox';
  pool[n++] = 'scream';

  return n;
}

/**
 * Performs one event and emits the world event the client plays the sound for.
 */
export function performEvent(
  kind: GhostEventKind,
  def: GhostDef,
  ctx: GhostContext,
  pos: Vec3,
  rt: EvidenceRuntime,
  target: PlayerState | null,
): boolean {
  const level = ctx.level;
  switch (kind) {
    case 'objectThrow': {
      const prop = nearestProp(level, THROWABLE_KINDS, pos, 12);
      if (!prop) return false;
      ctx.emit({
        kind: 'objectThrow',
        pos: prop.pos,
        id: prop.id,
        data: { propId: prop.id, targetId: target?.id ?? null, ghost: def.id },
      });
      return true;
    }
    case 'objectMove': {
      const prop = nearestProp(level, MOVABLE_KINDS, pos, 12);
      if (!prop) return false;
      prop.pos.x += (ctx.random() - 0.5) * 0.6;
      prop.pos.z += (ctx.random() - 0.5) * 0.6;
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop.pos,
        id: prop.id,
        data: { type: 'objectMove', propId: prop.id, ghost: def.id },
      });
      return true;
    }
    case 'lightFlicker': {
      const light = nearestLight(level, pos, 18);
      if (!light) return false;
      ctx.emit({
        kind: 'lightFlicker',
        pos: light.pos,
        data: { ghost: def.id, intensity: light.intensity },
      });
      pulseEvidence(rt, 'light', 2);
      return true;
    }
    case 'door': {
      const door = nearestDoor(level, pos, 18);
      if (!door) return false;
      door.open = !door.open;
      ctx.emit({
        kind: 'door',
        pos: door.pos,
        id: door.id,
        data: { ghost: def.id, open: door.open },
      });
      return true;
    }
    case 'writing': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: { type: 'writing', ghost: def.id },
      });
      return true;
    }
    case 'ball': {
      const prop = nearestProp(level, ['ball', 'ghost_orb', 'orb'], pos, 14);
      if (!prop) return false;
      prop.pos.x += (ctx.random() - 0.5) * 1.2;
      prop.pos.z += (ctx.random() - 0.5) * 1.2;
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop.pos,
        id: prop.id,
        data: { type: 'ball', propId: prop.id, ghost: def.id },
      });
      return true;
    }
    case 'candle': {
      const prop = nearestProp(level, CANDLE_KINDS, pos, 10);
      if (!prop) return false;
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop.pos,
        id: prop.id,
        data: { type: 'candle', propId: prop.id, ghost: def.id },
      });
      pulseEvidence(rt, 'candle', 2);
      return true;
    }
    case 'saltSteal': {
      const prop = nearestProp(level, SALT_KINDS, pos, 10);
      if (!prop) return false;
      // The pile is picked up and dropped somewhere else in the room.
      prop.pos.x += (ctx.random() - 0.5) * 5;
      prop.pos.z += (ctx.random() - 0.5) * 5;
      ctx.emit({
        kind: 'saltBreak',
        pos: prop.pos,
        id: prop.id,
        data: { propId: prop.id, ghost: def.id, stolen: true },
      });
      return true;
    }
    case 'doll': {
      const prop = nearestProp(level, DOLL_KINDS, pos, 12);
      ctx.emit({
        kind: 'ghostEvent',
        pos: prop ? prop.pos : pos,
        id: prop?.id,
        data: { type: 'doll', propId: prop?.id ?? null, ghost: def.id },
      });
      pulseEvidence(rt, 'doll', 3);
      return true;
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
      return true;
    }
    case 'scream': {
      ctx.emit({
        kind: 'ghostEvent',
        pos,
        data: { type: 'scream', ghost: def.id, sound: def.sound.event },
      });
      return true;
    }
  }
}

/* ---------------------------------------------------------------- abilities */

/**
 * Drains sanity from the players.
 *
 * Every ghost bleeds a little sanity when it is close; ghosts with the
 * `drainsSanity` flag keep bleeding from a distance as well.
 */
export function drainSanity(
  def: GhostDef,
  ctx: GhostContext,
  dt: number,
  pos: Vec3,
  eventTimers: Map<PlayerId, number>,
): void {
  const drains = def.abilities.drainsSanity === true;
  const rate = CONFIG.ghost.sanityDrainPerSec * (drains ? 2.4 : 1);
  for (const p of ctx.players) {
    if (p.dead) continue;
    const d = dist3D(pos, p.pos);
    // Draining ghosts keep working from far away, ordinary ones only up close.
    const reach = drains ? 14 : 7;
    const prox = clamp(1 - d / reach, 0, 1);
    if (prox <= 0) continue;
    const amount = rate * (drains ? 0.35 + 0.65 * prox : prox) * dt;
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
 * Freezes a player in place for a few seconds.
 * Returns the id of the frozen player, or null.
 */
export function freezePlayer(
  def: GhostDef,
  ctx: GhostContext,
  pos: Vec3,
  frozenUntil: Map<PlayerId, number>,
  now: number,
): PlayerId | null {
  if (def.abilities.freezesPlayer !== true) return null;
  let best: PlayerState | null = null;
  let bestDist = 5;
  for (const p of ctx.players) {
    if (p.dead) continue;
    const d = dist3D(pos, p.pos);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  if (!best) return null;
  const until = frozenUntil.get(best.id);
  if (until !== undefined && until > now) return null;
  frozenUntil.set(best.id, now + 3);
  ctx.emit({
    kind: 'freeze',
    pos: best.pos,
    id: best.id,
    data: { duration: 3, ghost: def.id },
  });
  return best.id;
}

/**
 * Teleports the ghost a short distance when nobody is watching it.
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
  const angle = ctx.random() * Math.PI * 2;
  const jump = 3 + ctx.random() * 6;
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
