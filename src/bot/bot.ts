/**
 * AI investigators.
 *
 * A bot fills an empty slot so a group of one is still playable. The behaviour
 * itself lives in ./behaviour.ts; this file is the thin controller the game
 * talks to. It owns the published player state, so the host can tick bots
 * with the same call it uses for players and every client renders them with
 * the same avatar.
 */

import type { PlayerId, PlayerState, ToolId, Vec3 } from '../core/types';
import type { BotBehaviour, BotContext, BotMode } from './behaviour.js';
import { createBotBehaviour } from './behaviour.js';

export type { BotContext, BotMode } from './behaviour.js';

export interface BotController {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
  readonly state: PlayerState;
  /** The behaviour state the bot is in right now. */
  readonly mode: BotMode;
  update(dt: number, ctx: BotContext): void;
}

export interface BotOptions {
  id: PlayerId;
  name: string;
  color: number;
  spawn: Vec3;
  /** Optional: the tool the bot starts with. */
  tool?: ToolId;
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

  private readonly behaviour: BotBehaviour;

  constructor(opts: BotOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.color = opts.color;
    this.behaviour = createBotBehaviour(opts.spawn, opts.tool ?? null);
    this.state = {
      id: opts.id,
      // The behaviour owns this vector and writes into it, so publishing a
      // snapshot never allocates.
      pos: this.behaviour.pos,
      yaw: 0,
      pitch: 0,
      crouch: false,
      sprint: false,
      sanity: 100,
      stamina: 100,
      flashlightOn: true,
      dead: false,
      carrying: opts.tool ?? null,
    };
  }

  get mode(): BotMode {
    return this.behaviour.mode;
  }

  update(dt: number, ctx: BotContext): void {
    // The host kills a bot by writing to the published state.
    if (this.state.dead) this.behaviour.kill();
    this.behaviour.update(dt, ctx);
    this.state.yaw = this.behaviour.yaw;
    this.state.sprint = this.behaviour.sprint;
    this.state.sanity = this.behaviour.sanity;
    this.state.stamina = this.behaviour.stamina;
    this.state.carrying = this.behaviour.carrying;
  }
}
