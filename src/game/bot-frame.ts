/**
 * Per-frame bot loop: the host ticks each AI investigator's equipment, handles
 * its tool use and updates its behaviour against one reused scratch context.
 *
 * The host hands in a view of the state each field reads (players, equipment
 * kit, ghost state, last-heard ghost position, contract flag, van and the
 * session sinks) plus the player snapshot already assembled for this frame.
 * This module imports equipmentContextAt itself and needs nothing back from
 * main.ts.
 *
 * Scratch reuse: both the context and the teammate list are filled and
 * consumed synchronously inside updateBotFrame: the bot behaviour copies what
 * it keeps (level, carrying, the smudge anchor) and reads the rest only during
 * its update. So one context object serves every bot every frame instead of a
 * fresh literal, four closures, and a fresh teammate snapshot per bot. The
 * loop sets currentBot before each bot's tick/update and clears it after
 * (behaviour calls the delegating closures only inside that update); useTool
 * alone is rebuilt per bot because it captures that bot's own kit.
 */

import type { BotContext, BotToolResult } from '../bot/index.js';
import type {
  EvidenceId,
  GhostSnapshot,
  PlayerState,
  ToolId,
  Vec3,
} from '../core/types';
import { equipmentContextAt, type EquipmentContextView } from './equipment-context';
import type { EquipmentContext } from './equipment/types';
import type { LevelData } from './level/types';

/** One AI investigator's published state the loop reads. */
export interface BotFrameBot {
  readonly id: string;
  readonly state: {
    readonly pos: Vec3;
    flashlightOn: boolean;
  };
  update(dt: number, ctx: BotContext): void;
  restoreSanity(amount: number): boolean;
}

/** A tool reading as much as the bot loop needs to report it. */
export interface BotFrameReading {
  evidence: EvidenceId;
  tool: ToolId;
  value: number | string;
  negative?: boolean;
  unreliable?: boolean;
}

/** One bot's equipment kit: the slice the loop ticks and uses. */
export interface BotFrameEquipment {
  readonly carrying: ToolId | null;
  readonly inventory: readonly ToolId[];
  tick(dt: number, ctx: EquipmentContext): void;
  use(tool: ToolId, ctx: EquipmentContext): BotFrameReading | null;
}

/** The host state and actions the bot loop reads or calls. */
export interface BotFrameView {
  /** The AI investigators in the room. */
  bots(): readonly BotFrameBot[];
  /** Each bot's own equipment kit, keyed by bot id. */
  botEquipment(): ReadonlyMap<string, BotFrameEquipment>;
  /** The host player's equipment, the fallback kit when a bot has none. */
  equipment(): BotFrameEquipment | null | undefined;
  /** The equipment context view shared with the local player's tools. */
  equipmentView(): EquipmentContextView;
  /** The building the bots walk in. */
  level(): LevelData;
  /** The host's A* path finder. */
  findPath(nav: unknown, from: Vec3, to: Vec3): Vec3[] | null;
  /** Seeded random for the bot behaviour. */
  random(): number;
  /** The ghost snapshot as the host knows it. */
  ghostState(): GhostSnapshot | null | undefined;
  /** True when the tier forbids medicine. */
  noMedication(): boolean;
  /** Where the ghost was last heard. */
  lastGhostPos(): Vec3 | null;
  /** True once the contract has been won. */
  contractComplete(): boolean;
  /** The van position, when the level has one. */
  vanPos(): Vec3 | null | undefined;
  /** Whether the local player's torch is lit. */
  playerFlashlightOn(): boolean;
  /** True when the journal knows this evidence id. */
  evidenceKnown(evidence: EvidenceId): boolean;
  /** Record a reading the bot took. */
  recordEvidence(
    evidence: EvidenceId,
    tool: ToolId,
    value: number | string,
    playerId: string,
    unreliable?: boolean,
  ): void;
  /** Say something to the room as a bot. */
  chat(text: string, playerId: string): void;
}

const FALLBACK_VAN_POS: Vec3 = { x: 0, y: 1, z: 0 };
const EMPTY_TOOLS: readonly ToolId[] = [];
let activeView!: BotFrameView;
let currentBot: BotFrameBot | null = null;
const botRestoreSanity = (amount: number): boolean =>
  currentBot !== null && currentBot.restoreSanity(amount);
const botTeammates: Vec3[] = [];
const botCtxScratch: BotContext = {
  level: null as unknown as LevelData,
  dt: 0,
  ghostPos: null,
  ghostBlinded: false,
  ghostMode: undefined,
  ghostVisible: false,
  noMedication: false,
  lastGhostPos: null,
  contractComplete: false,
  vanPos: FALLBACK_VAN_POS,
  findPath: (nav, from, to) => activeView.findPath(nav, from, to) ?? null,
  random: () => activeView.random(),
  useTool: (_toolId: ToolId): boolean | BotToolResult => false,
  say: (text: string): void => {
    if (currentBot) activeView.chat(text, currentBot.id);
  },
  carrying: null,
  tools: EMPTY_TOOLS,
  teammatePositions: botTeammates,
};

/**
 * Tick every bot's equipment and update its behaviour for this frame, reusing
 * the scratch context and teammate list in place.
 */
export function updateBotFrame(
  view: BotFrameView,
  states: readonly PlayerState[],
  dt: number,
): void {
  activeView = view;
  const equipmentView = view.equipmentView();
  for (const bot of view.bots()) {
    const botEquipment = view.botEquipment().get(bot.id) ?? view.equipment();
    currentBot = bot;
    // The bots carry the torch the way the player does: whether it is
    // lit is the player's business, so the beam that can hold a ghost
    // is the player's beam and not a beam the team cannot switch off.
    // A player who turns their torch off (F) releases every ghost the
    // bots were holding, which is also what the capture script does
    // when it needs the ghost to come.
    bot.state.flashlightOn = view.playerFlashlightOn();
    botEquipment?.tick(
      dt,
      equipmentContextAt(equipmentView, bot.state.pos, botRestoreSanity, bot.id),
    );
    // A bot uses a tool where it stands and records what it learns.
    // This closure is rebuilt per bot because it captures that bot's
    // own kit; everything else on the context is the shared scratch.
    botCtxScratch.useTool = (toolId) => {
      const eq = botEquipment;
      if (!eq) return false;
      // A pill puts the investigator who took it back on their feet.
      // The team shares its kit, but not its nerves.
      const reading = eq.use(
        toolId,
        equipmentContextAt(equipmentView, bot.state.pos, botRestoreSanity, bot.id),
      );
      if (!reading || reading.negative) return false;
      // Only a reading the journal knows about is evidence. The bot is
      // told WHICH reading was recorded (BotToolResult) so it can name
      // the evidence and the room instead of filing a generic line.
      if (!view.evidenceKnown(reading.evidence)) {
        return {
          evidence: reading.evidence,
          tool: reading.tool,
          value: reading.value,
          unreliable: reading.unreliable,
          recorded: false,
        };
      }
      view.recordEvidence(
        reading.evidence,
        reading.tool,
        reading.value,
        bot.id,
        reading.unreliable,
      );
      return {
        evidence: reading.evidence,
        tool: reading.tool,
        value: reading.value,
        unreliable: reading.unreliable,
        recorded: true,
      };
    };
    // Every field is overwritten before the update reads it; see the
    // scratch declaration above for why reuse is sound.
    botCtxScratch.level = view.level();
    botCtxScratch.dt = dt;
    const ghost = view.ghostState();
    botCtxScratch.ghostPos = ghost?.pos ?? null;
    botCtxScratch.ghostBlinded = ghost?.mode === 'frozen';
    // Confirmed hunt/manifestation only: without these the bots cannot
    // tell "it is hunting" from "something is close" and cry wolf.
    botCtxScratch.ghostMode = ghost?.mode;
    botCtxScratch.ghostVisible = ghost?.visible === true;
    botCtxScratch.noMedication = view.noMedication();
    botCtxScratch.lastGhostPos = view.lastGhostPos();
    botCtxScratch.contractComplete = view.contractComplete();
    botCtxScratch.vanPos = view.vanPos() ?? FALLBACK_VAN_POS;
    // What the bot is holding, and what it has to hand - from its
    // own kit, not the host player's.
    botCtxScratch.carrying = botEquipment?.carrying ?? 'flashlight';
    botCtxScratch.tools = botEquipment?.inventory ?? EMPTY_TOOLS;
    // Where the rest of the team is, so the bots can group up. The
    // list comes from every investigator in the room, this bot
    // included, so it is filtered: a bot that finds itself as its
    // nearest teammate never regroups and pulls the whole team to
    // its own room.
    botTeammates.length = 0;
    for (const state of states) {
      if (!state.dead && state.id !== bot.id) botTeammates.push(state.pos);
    }
    bot.update(dt, botCtxScratch);
  }
  currentBot = null;
}
