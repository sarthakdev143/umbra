/**
 * Bot roster spawn, moved out of enterMatch().
 *
 * The host hands in a view of the state each field reads or writes (the bot
 * factory, the building, how many humans are already in the room, the wallet
 * upgrades and pill spend, the host kit, and the bot/equipment/roster sinks),
 * so this module owns the roster creation, per-bot jacket colours, equipment
 * instances, upgrade ranks and roster publish and needs nothing back from
 * main.ts.
 *
 * walkableSpots moved with spawnBots because no other caller uses it: the
 * spots only exist to seed the bot roster on walkable ground.
 */

import type { Vec3 } from '../core/types';
import { createEquipmentSystem } from './equipment/index.js';

/** The building slice the spawn reads for its walkable start spots. */
export interface SpawnBotsLevel {
  readonly nav?: {
    readonly cell: number;
    readonly origin: Vec3;
    readonly width: number;
    readonly depth: number;
    readonly walkable: Uint8Array;
  } | null;
  readonly spawnPoints?: readonly Vec3[];
}

/** One AI investigator the spawn asks the factory to build. */
export interface SpawnBotOptions {
  id: string;
  name: string;
  color: number;
  spawn: Vec3;
  spendPill: () => boolean;
}

/** One AI investigator as far as the spawn is concerned. */
export interface SpawnBotsBot {
  readonly id: string;
  readonly name: string;
}

/** The bot module's factory, as loaded at boot. */
export interface SpawnBotsFactory {
  createBot(options: SpawnBotOptions): SpawnBotsBot;
  botName(index: number): string;
}

/** One bot's own equipment kit, including the pile registry the ghost reads. */
export type SpawnBotsEquipment = ReturnType<typeof createEquipmentSystem> & {
  readonly saltPileStates: readonly {
    pos: Vec3;
    radius: number;
    broken: boolean;
  }[];
};

/** The host state and sinks the bot spawn reads or writes. */
export interface SpawnBotsView {
  /** The bot module's factory, when loaded. */
  botFactory(): SpawnBotsFactory | null | undefined;
  /** The building the bots start in, when built. */
  level(): SpawnBotsLevel | null | undefined;
  /** How many humans are already in the room. */
  humanCount(): number;
  /** The host player's upgrade ranks, applied to each bot kit. */
  upgrades(): Record<string, number>;
  /** The host player's tool kit, loaded into each bot kit. */
  inventory(): string[];
  /** Spend one pill from the shared wallet for a bot. */
  spendPill(): boolean;
  /** Replace the host's bot roster with an empty one and return it. */
  resetBots(): SpawnBotsBot[];
  /** Each bot's own equipment kit, keyed by bot id. */
  botEquipment(): Map<string, SpawnBotsEquipment>;
  /** Put the bot in the session roster and publish the room state. */
  publishBot(bot: { readonly id: string; readonly name: string }, color: string): void;
}

/** One jacket per investigator: bots used to all wear the same blue. */
const BOT_COLORS = ['#6ea8fe', '#e8836b', '#7fb069', '#c39bd3'];

/**
 * A handful of walkable spots inside the building, for the AI investigators to
 * start on.
 */
function walkableSpots(level: SpawnBotsLevel, count: number): Vec3[] {
  const nav = level.nav;
  if (!nav || !nav.walkable) {
    return (level.spawnPoints ?? []).slice(0, count);
  }
  const out: Vec3[] = [];
  const cell = nav.cell;
  const step = Math.max(
    1,
    Math.floor(Math.sqrt((nav.width * nav.depth) / (count * 8))),
  );
  for (let cz = 1; cz < nav.depth - 1 && out.length < count; cz += step) {
    for (let cx = 1; cx < nav.width - 1 && out.length < count; cx += step) {
      if (!nav.walkable[cz * nav.width + cx]) continue;
      out.push({
        x: nav.origin.x + (cx + 0.5) * cell,
        y: nav.origin.y,
        z: nav.origin.z + (cz + 0.5) * cell,
      });
    }
  }
  return out;
}

/**
 * Fill the empty slots with AI investigators and give each its own kit.
 *
 * @param view the host state and sinks
 */
export function spawnBots(view: SpawnBotsView): void {
  const bots = view.resetBots();
  view.botEquipment().clear();
  const factory = view.botFactory();
  const level = view.level();
  if (!factory || !level) return;
  const humans = view.humanCount();
  const wanted = Math.max(0, 3 - humans);
  // The bots must start on walkable ground inside the building, or they
  // cannot path anywhere and stand still for the whole contract.
  // The same upgrade ranks the host applies to its own kit at loadout:
  // purchases happen truck-side before the contract, so the ranks at
  // spawn are the ranks for the whole night.
  const botLevels = view.upgrades();
  const spots = walkableSpots(level, wanted + 1);
  for (let i = 0; i < wanted; i++) {
    const at = spots[i] ?? { x: 0, y: 1, z: 0 };
    const botColor = BOT_COLORS[i % BOT_COLORS.length];
    const bot = factory.createBot({
      id: 'bot-' + i,
      name: factory.botName(i),
      color: Number.parseInt(botColor.slice(1), 16),
      spawn: { x: at.x, y: at.y + 0.4, z: at.z },
      // Bot pills draw on the shared wallet like the human path's do.
      spendPill: () => view.spendPill(),
    });
    bots.push(bot);
    // The bot carries its own kit: same loadout as the host player, its
    // own instance, so its tools never rewrite the player's state.
    const botEquipment = createEquipmentSystem();
    botEquipment.setLoadout(view.inventory());
    if (Object.keys(botLevels).length) {
      botEquipment.setUpgrades(botLevels);
    }
    // The factory is typed by the narrow interface; the ghost context
    // also reads the pile registry off the same instance.
    view.botEquipment().set(bot.id, botEquipment as SpawnBotsEquipment);
    view.publishBot({ id: bot.id, name: bot.name }, botColor);
  }
}
