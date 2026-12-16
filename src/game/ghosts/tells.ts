/**
 * The witnessed tells.
 *
 * Three pieces of evidence in the live game are not read off an instrument:
 * the ghost orb that rolls across the floor, the candle that goes out on its
 * own, and the voodoo doll that appears in a room. The player has to SEE them
 * happen, so the ghost has to do the thing and announce it.
 *
 *   ball   - the ghost nudges a ball prop across the floor
 *   candle - the ghost puts a lit candle or a lamp out
 *   doll   - the ghost manifests the voodoo doll in the room it is standing in
 *
 * Each act changes the world (the prop moves, the flame dies, the doll
 * appears) and emits its own world event, so the player who witnesses it can
 * write it into the journal.
 *
 * Each tell has its own cooldown so it reads as an event and not a firehose,
 * and each one only fires for the ghosts whose evidence table lists it --
 * exactly like the live game, where only Onryo puts out candles and only the
 * Poltergeist drags the voodoo doll around.
 */

import type { Vec3 } from '../../core/types';
import type { GhostDef, LightInstance, PropInstance } from '../data/schema';
import type { LevelData } from '../level/types';
import { hasEvidence } from './evidence.js';
import type { GhostContext } from './types.js';
import { dist2DSq, nearestProp, roomAt } from './util.js';

/** Prop kinds that count as the ghost orb. */
const BALL_KINDS = ['ball', 'ghost_orb', 'orb'];
/** Prop kinds that count as a flame the ghost can put out. */
const CANDLE_KINDS = ['candle', 'candles', 'campfire', 'fire'];
/** Prop kinds that count as the voodoo doll. */
const DOLL_KINDS = ['doll', 'voodoo', 'voodoo_doll'];

/** How close the ghost has to be for its hand to reach the object, in metres. */
const BALL_REACH = 3.5;
const CANDLE_REACH = 4;

/** Base seconds between two tells of the same kind. */
const BALL_COOLDOWN = 16;
const CANDLE_COOLDOWN = 12;
const DOLL_COOLDOWN = 85;

/**
 * Seconds before a tell may fire for the first time. A tell that fires on the
 * very first frame is not an event, it is a state: the ghost has to have been
 * in the building for a while before it works the world over.
 */
const BALL_WARMUP = 9;
const CANDLE_WARMUP = 11;
const DOLL_WARMUP = 28;

/** A flame the ghost can put out: a candle prop or a lamp in the level. */
interface Flame {
  /** Stable id, used to remember that this flame is already out. */
  id: string;
  pos: Vec3;
  /** The candle prop, when the flame belongs to one. */
  prop: PropInstance | null;
  /** The level lamp, when the flame is a lamp rather than a prop. */
  light: LightInstance | null;
}

/** Live cooldown state for the three tells. */
export interface TellRuntime {
  /** Seconds left before the tell may fire again. */
  ball: number;
  candle: number;
  doll: number;
  /** Ids of the flames this ghost has already put out. */
  snuffed: Set<string>;
  /** Id of the voodoo doll this ghost carries, once it has made one. */
  dollId: string | null;
}

/** Creates the cooldown state for one ghost. */
export function createTellRuntime(): TellRuntime {
  return {
    ball: BALL_WARMUP,
    candle: CANDLE_WARMUP,
    doll: DOLL_WARMUP,
    snuffed: new Set<string>(),
    dollId: null,
  };
}

/**
 * Scales a cooldown with how restless the ghost is: an aggressive ghost works
 * the world over more often than a lazy one.
 */
function cooldown(base: number, def: GhostDef): number {
  return base * (1.35 - 0.7 * def.aggression) * (1.15 - 0.05 * def.difficulty);
}

/** Which tells fired on a frame. */
export interface TellOutcome {
  ball: boolean;
  candle: boolean;
  doll: boolean;
}

/**
 * Runs the three tells for one frame.
 *
 * `canPerform` is false while the ghost is hunting or pinned: it has better
 * things to do than push a ball around, and the cooldown keeps ticking so a
 * hunt cannot bank up five tells at once.
 */
export function tickTells(
  dt: number,
  ctx: GhostContext,
  def: GhostDef,
  pos: Vec3,
  rt: TellRuntime,
  canPerform: boolean,
): TellOutcome {
  rt.ball = Math.max(0, rt.ball - dt);
  rt.candle = Math.max(0, rt.candle - dt);
  rt.doll = Math.max(0, rt.doll - dt);
  const outcome: TellOutcome = { ball: false, candle: false, doll: false };
  if (!canPerform) return outcome;

  if (rt.ball <= 0 && hasEvidence(def, 'ball')) {
    const ball = nearestProp(ctx.level, BALL_KINDS, pos, BALL_REACH);
    if (ball !== null) {
      nudgeBall(ctx, def, ball);
      rt.ball = cooldown(BALL_COOLDOWN, def);
      outcome.ball = true;
    }
  }

  if (rt.candle <= 0 && hasEvidence(def, 'candle')) {
    const flame = findFlame(ctx.level, pos, rt);
    if (flame !== null) {
      putOutFlame(ctx, def, flame, rt);
      rt.candle = candleCooldown(def, ctx);
      outcome.candle = true;
    }
  }

  if (rt.doll <= 0 && hasEvidence(def, 'doll')) {
    if (manifestDoll(ctx, def, pos, rt)) {
      rt.doll = cooldown(DOLL_COOLDOWN, def);
      outcome.doll = true;
    }
  }

  return outcome;
}

/**
 * How long the ghost waits before it puts out the next flame.
 *
 * The Onryo blows out fires more often the more investigators have died, so
 * the count of the dead shortens the wait. The flames it puts out are what
 * buys its hunt, so a team that keeps dying feeds it.
 */
function candleCooldown(def: GhostDef, ctx: GhostContext): number {
  let dead = 0;
  for (const p of ctx.players) if (p.dead) dead += 1;
  const base = cooldown(CANDLE_COOLDOWN, def);
  // Each death takes a third off the wait, down to a fifth of it: a busy
  // ghost, not a frantic one.
  return Math.max(base / 5, base / (1 + dead * 0.5));
}

/**
 * Pushes the ball a short way across the floor and announces it.
 */
function nudgeBall(ctx: GhostContext, def: GhostDef, ball: PropInstance): void {
  const angle = ctx.random() * Math.PI * 2;
  const push = 0.8 + ctx.random() * 1.2;
  ball.pos.x += Math.cos(angle) * push;
  ball.pos.z += Math.sin(angle) * push;
  ctx.emit({
    kind: 'ghostBall',
    pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    id: ball.id,
    data: { propId: ball.id, ghost: def.id, push },
  });
}

/**
 * Finds the nearest flame the ghost can put out: a candle prop first, then a
 * lamp in the level. Flames that are already out do not count.
 */
function findFlame(level: LevelData, pos: Vec3, rt: TellRuntime): Flame | null {
  let best: Flame | null = null;
  let bestDist = CANDLE_REACH * CANDLE_REACH;

  for (const p of level.props) {
    if (!CANDLE_KINDS.includes(p.kind)) continue;
    if (rt.snuffed.has(p.id)) continue;
    const glow = p.light;
    // A candle with a light that is already dark is out; one without a light
    // at all is a burning candle the ghost can still snuff.
    if (glow !== undefined && glow.intensity <= 0.05) continue;
    const d = dist2DSq(pos.x, pos.z, p.pos.x, p.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = { id: p.id, pos: p.pos, prop: p, light: null };
    }
  }
  if (best !== null) return best;

  bestDist = CANDLE_REACH * CANDLE_REACH;
  for (let i = 0; i < level.lights.length; i++) {
    const l = level.lights[i];
    if (l.intensity <= 0.05) continue;
    // Only a flame can be put out. The moonlight and the glow of a television
    // are not fires, and a ghost that snuffs them has not blown out a flame.
    if (l.flame !== true) continue;
    const d = dist2DSq(pos.x, pos.z, l.pos.x, l.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = { id: `lamp${i}`, pos: l.pos, prop: null, light: l };
    }
  }
  return best;
}

/**
 * Kills the flame and announces it. The light really goes out: the candle
 * prop's own light and the level lamp both go dark.
 */
function putOutFlame(
  ctx: GhostContext,
  def: GhostDef,
  flame: Flame,
  rt: TellRuntime,
): void {
  const prop = flame.prop;
  if (prop !== null && prop.light !== undefined) {
    prop.light.intensity = 0;
    // The level keeps its own copy of the flame's light, and the ghost's rules
    // read that copy: a candle that is out has to stop holding off the hunt
    // it was holding off.
    for (const light of ctx.level.lights) {
      if (light.intensity <= 0.05) continue;
      if (Math.hypot(light.pos.x - prop.pos.x, light.pos.z - prop.pos.z) > 0.75) {
        continue;
      }
      light.intensity = 0;
    }
  }
  const lamp = flame.light;
  if (lamp !== null) {
    lamp.intensity = 0;
  }
  rt.snuffed.add(flame.id);

  ctx.emit({
    kind: 'ghostCandle',
    pos: { x: flame.pos.x, y: flame.pos.y, z: flame.pos.z },
    id: flame.id,
    data: {
      propId: prop !== null ? prop.id : null,
      lamp: lamp !== null,
      ghost: def.id,
    },
  });
}

/**
 * Puts the voodoo doll down in the room the ghost is standing in.
 *
 * The first time it fires the ghost takes over the doll the level has, or
 * makes one; after that it carries that same doll from room to room and drops
 * it again.
 */
function manifestDoll(
  ctx: GhostContext,
  def: GhostDef,
  pos: Vec3,
  rt: TellRuntime,
): boolean {
  const room = roomAt(ctx.level, pos);
  if (room === null) return false;

  let doll: PropInstance | null = null;
  if (rt.dollId !== null) {
    for (const p of ctx.level.props) {
      if (p.id === rt.dollId) {
        doll = p;
        break;
      }
    }
  }

  if (doll === null) {
    // Take over the doll the level already has, or make one.
    doll = nearestProp(ctx.level, DOLL_KINDS, pos, 40);
    if (doll === null) {
      doll = {
        id: `doll-${def.id}`,
        kind: 'doll',
        pos: { x: pos.x, y: pos.y, z: pos.z },
        rotY: ctx.random() * Math.PI * 2,
        scale: 1,
        throwable: true,
        movable: true,
      };
      ctx.level.props.push(doll);
    }
    rt.dollId = doll.id;
  }

  // The doll is put down just next to the ghost.
  doll.pos.x = pos.x + (ctx.random() - 0.5) * 0.6;
  doll.pos.y = pos.y;
  doll.pos.z = pos.z + (ctx.random() - 0.5) * 0.6;

  ctx.emit({
    kind: 'ghostDoll',
    pos: { x: doll.pos.x, y: doll.pos.y, z: doll.pos.z },
    id: doll.id,
    data: { propId: doll.id, ghost: def.id, room: room.id },
  });
  return true;
}
