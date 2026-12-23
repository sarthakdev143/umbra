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

export type { BotContext, BotMode, BotToolResult, BotVoice } from './behaviour.js';

export interface BotController {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
  readonly state: PlayerState;
  /** The behaviour state the bot is in right now. */
  readonly mode: BotMode;
  update(dt: number, ctx: BotContext): void;
  /**
   * Give the investigator back some nerve, as a pill does.
   *
   * It writes the behaviour's own sanity, which is the value `update` copies
   * into the published state: writing the published state instead would be
   * undone on the next tick. Returns false when there was nothing to restore.
   */
  restoreSanity(amount: number): boolean;
}

export interface BotOptions {
  id: PlayerId;
  name: string;
  color: number;
  spawn: Vec3;
  /** Optional: the tool the bot starts with. */
  tool?: ToolId;
  /**
   * Spend one pill from the shared wallet. When supplied, a pill restores
   * only if this pays - the same rule the human path enforces in its
   * restoreSanity callback. Absent (older hosts/rigs), restore is free.
   */
  spendPill?: () => boolean;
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
  private readonly spendPill?: () => boolean;

  constructor(opts: BotOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.color = opts.color;
    this.spendPill = opts.spendPill;
    this.behaviour = createBotBehaviour(opts.spawn, opts.tool ?? null, opts.name);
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
      // The bot's torch is the player's business. The host sets it to the
      // state the player's own torch is in every tick, so the bots carry a
      // torch the way the player does - lit when the player is lighting
      // theirs, dark when the player is not - and not a beam that is always
      // on, which held any ghost that cannot move in light wherever the
      // bot happened to be looking.
      flashlightOn: false,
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

  restoreSanity(amount: number): boolean {
    if (!(amount > 0) || this.behaviour.sanity >= 100) return false;
    // A pill the shared wallet cannot pay for restores nothing - the same
    // gate the human restoreSanity callback enforces in main.
    if (this.spendPill && !this.spendPill()) return false;
    this.behaviour.sanity = Math.min(100, this.behaviour.sanity + amount);
    // Publish at once, so the pill reads on the meter before the next tick.
    this.state.sanity = this.behaviour.sanity;
    return true;
  }
}
