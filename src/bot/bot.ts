/**
 * AI investigators.
 *
 * A bot fills an empty slot so a group of one is still playable. It behaves like a
 * cautious human: it explores, investigates the last place the ghost was heard, retreats
 * when its sanity drops, and runs for the truck when the contract is won.
 *
 * Bots are simulated on the host and published in the snapshot exactly like human
 * players, so clients render them with the same avatar.
 */

import type { PlayerId, PlayerState, Vec3 } from '../core/types';
import type { LevelData } from '../game/level/types';
import type { NavGrid } from '../game/data/schema';

export type BotMode = 'explore' | 'investigate' | 'flee' | 'toVan' | 'dead';

export interface BotContext {
  level: LevelData;
  dt: number;
  /** The ghost's current position, or null. */
  ghostPos: Vec3 | null;
  /** Where the ghost was last heard. */
  lastGhostPos: Vec3 | null;
  /** Has the contract been won? */
  contractComplete: boolean;
  /** The van position. */
  vanPos: Vec3;
  /** A* path finder from the level module. */
  findPath: (nav: NavGrid, from: Vec3, to: Vec3) => Vec3[] | null;
  /** Deterministic random in [0,1). */
  random: () => number;
}

export interface BotController {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
  readonly state: PlayerState;
  update(dt: number, ctx: BotContext): void;
}

export interface BotOptions {
  id: PlayerId;
  name: string;
  color: number;
  spawn: Vec3;
}

const BOT_NAMES = ['Riley', 'Morgan', 'Casey', 'Rowan'];

export function createBot(opts: BotOptions): BotController {
  return new BotControllerImpl(opts);
}

/** Pick a name that is not already taken. */
export function botName(index: number): string {
  return BOT_NAMES[index % BOT_NAMES.length];
}

class BotControllerImpl implements BotController {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
  readonly state: PlayerState;

  private pos: Vec3;
  private path: Vec3[] = [];
  private pathIndex = 0;
  private mode: BotMode = 'explore';
  private target: Vec3 | null = null;
  private thinkTimer = 0;
  private yaw = 0;
  private speed = 0;

  constructor(opts: BotOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.color = opts.color;
    this.pos = { ...opts.spawn };
    this.state = {
      id: opts.id,
      pos: { ...opts.spawn },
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

  update(dt: number, ctx: BotContext): void {
    if (this.state.dead) {
      this.mode = 'dead';
      return;
    }

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 1.2 + ctx.random() * 1.8;
      this.decide(ctx);
    }

    this.followPath(dt, ctx);

    // Sanity falls near the ghost and recovers in the light.
    const near =
      ctx.ghostPos !== null
        ? Math.max(
            0,
            1 -
              Math.hypot(
                ctx.ghostPos.x - this.pos.x,
                ctx.ghostPos.z - this.pos.z,
              ) /
                11,
          )
        : 0;
    this.state.sanity = Math.max(
      0,
      Math.min(100, this.state.sanity - near * 7 * dt + 1.1 * dt),
    );

    this.state.pos = { ...this.pos };
    this.state.yaw = this.yaw;
    this.state.sprint = this.speed > 2.9;
    this.state.stamina = Math.max(
      0,
      Math.min(100, this.state.stamina + (this.state.sprint ? -9 : 6) * dt),
    );
  }

  private decide(ctx: BotContext): void {
    const ghostDist = ctx.ghostPos
      ? Math.hypot(ctx.ghostPos.x - this.pos.x, ctx.ghostPos.z - this.pos.z)
      : Infinity;

    if (ctx.contractComplete) {
      this.mode = 'toVan';
      this.target = ctx.vanPos;
    } else if (this.state.sanity < 35 || ghostDist < 6) {
      this.mode = 'flee';
      this.target = this.farthestPoint(ctx);
    } else if (ctx.lastGhostPos && ctx.random() < 0.6) {
      this.mode = 'investigate';
      this.target = ctx.lastGhostPos;
    } else {
      this.mode = 'explore';
      this.target = this.randomRoom(ctx);
    }

    if (this.target) {
      const path = ctx.findPath(ctx.level.nav, this.pos, this.target);
      if (path && path.length) {
        this.path = path;
        this.pathIndex = 0;
      }
    }
  }

  private randomRoom(ctx: BotContext): Vec3 | null {
    const rooms = ctx.level.rooms ?? [];
    if (!rooms.length) return null;
    const room = rooms[Math.floor(ctx.random() * rooms.length)];
    return { x: room.pos.x, y: room.pos.y, z: room.pos.z };
  }

  private farthestPoint(ctx: BotContext): Vec3 | null {
    const rooms = ctx.level.rooms ?? [];
    if (!rooms.length || !ctx.ghostPos) return null;
    let best: Vec3 | null = null;
    let bestD = -1;
    for (const room of rooms) {
      const d = Math.hypot(
        room.pos.x - ctx.ghostPos.x,
        room.pos.z - ctx.ghostPos.z,
      );
      if (d > bestD) {
        bestD = d;
        best = { x: room.pos.x, y: room.pos.y, z: room.pos.z };
      }
    }
    return best;
  }

  private followPath(dt: number, ctx: BotContext): void {
    if (this.pathIndex >= this.path.length) {
      this.speed = 0;
      return;
    }
    const wp = this.path[this.pathIndex];
    const dx = wp.x - this.pos.x;
    const dz = wp.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) {
      this.pathIndex++;
      return;
    }
    const running = this.mode === 'flee' || this.mode === 'toVan';
    const targetSpeed = running ? 3.9 : 1.85;
    this.speed = targetSpeed;
    const step = Math.min(d, targetSpeed * dt);
    this.pos.x += (dx / d) * step;
    this.pos.z += (dz / d) * step;
    this.yaw = Math.atan2(-dx, -dz);
    void ctx;
  }
}
