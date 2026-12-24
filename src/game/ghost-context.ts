/**
 * Ghost context assembly: the per-call context the ghost controller reads in
 * update, built for the host's ghost and its takeover.
 *
 * The host hands in a view of the state each field reads (players, level,
 * equipment and bot kits, salt and crucifix lists, voice peers, the local
 * player, the torch/near-light probes and the salt-scatter action). This
 * module needs nothing back from main.ts.
 *
 * The context is a reused scratch object, filled in place per call. The
 * controller no longer retains the full context — update-flow helpers take it
 * as a parameter and only the getter fields (level, players, speaking,
 * carrying, roomTemperature) are kept between frames — so one object serves
 * every call with all fields overwritten in ghostContext below. The closures
 * inside read the live view and the current scratch fields at call time, so a
 * caller must not retain a returned context past its synchronous use.
 */

import type { PlayerState, Vec3, WorldEvent } from '../core/types';
import type { GhostContext } from './ghosts/types';
import type { LevelData } from './level/types';

/** The local player's equipment state the ghost context reads. */
export interface GhostEquipmentState {
  readonly smudgeStates?: readonly { pos: Vec3; radius: number; t: number }[];
  readonly saltPileStates?: readonly { pos: Vec3; radius: number; broken: boolean }[];
  readonly protectionRadius?: number;
  readonly holderPosition?: Vec3 | null;
  protectedAt?(pos: Vec3): boolean;
}

/** One bot's own equipment kit; every kit is present once spawned. */
export interface GhostBotEquipmentState {
  readonly smudgeStates: readonly { pos: Vec3; radius: number; t: number }[];
  readonly saltPileStates: readonly { pos: Vec3; radius: number; broken: boolean }[];
  readonly protectionRadius: number;
  readonly holderPosition: Vec3 | null;
  protectedAt(pos: Vec3): boolean;
}

/** The host state and actions the ghost context reads or calls. */
export interface GhostContextView {
  /** Everyone in the room as frames. */
  collectPlayers(): PlayerState[];
  /** The building the ghost walks in. */
  level(): LevelData;
  findPath(from: Vec3, to: Vec3): Vec3[] | null;
  emit(event: WorldEvent): void;
  random(): number;
  /** The local player's equipment, or null when no match is running. */
  equipment(): GhostEquipmentState | null | undefined;
  /** Every bot's equipment, keyed by bot id. */
  botEquipment(): ReadonlyMap<string, GhostBotEquipmentState>;
  /** Salt piles other investigators poured. */
  remoteSalt(): readonly { pos: Vec3; radius: number }[];
  /** Crucifixes other investigators raised, wherever they stand. */
  remoteCrucifix(): readonly { pos: Vec3; radius: number; by?: string }[];
  /** Who is talking right now. */
  voicePeers(): readonly { id: string; talking: boolean }[];
  /** The player the view follows. */
  player(): { position: Vec3; flashlightOn: boolean } | null | undefined;
  /** True when the player's torch is pointed at the ghost. */
  torchOnGhost(): boolean;
  /** True when a lit lamp or candle is close to the ghost. */
  nearLight(): boolean;
  /** The host scatters a salt pile and records the disturbed-salt reading. */
  scatterSalt(pos: Vec3): void;
}

let activeView!: GhostContextView;

/**
 * Reused ghost context (wave 74): the controller no longer retains the full
 * context — update-flow helpers take it as a parameter and only the getter
 * fields are kept between frames — so one object serves every call with all
 * fields overwritten in ghostContext below. The closures capture only the view
 * and live game state, never per-call values.
 */
const ghostCarryingScratch = new Map<string, string>();
const ghostSpeakingScratch = new Set<string>();
const ghostSaltScratch: { pos: Vec3; radius: number; remote?: boolean }[] = [];
const ghostProtectedScratch: { pos: Vec3; radius: number; by?: string }[] = [];
const ghostSmudgeScratch: { pos: Vec3; radius: number; secondsLeft: number }[] = [];
const ghostCtxScratch: GhostContext = {
  players: [],
  carrying: ghostCarryingScratch,
  level: null as unknown as LevelData,
  dt: 0,
  time: 0,
  findPath: (from: Vec3, to: Vec3) => activeView.findPath(from, to),
  emit: (e: WorldEvent) => activeView.emit(e),
  random: () => activeView.random(),
  protectedAt: (pos: Vec3) => activeView.equipment()?.protectedAt?.(pos) ?? false,
  protectedRadius: 0,
  protectedHolder: null,
  playerPos: undefined,
  playerFlashlightOn: false,
  torchOnGhost: false,
  nearLight: false,
  saltPiles: ghostSaltScratch,
  protectedSpots: ghostProtectedScratch,
  speaking: ghostSpeakingScratch,
  scatterSalt: (pos: Vec3) => activeView.scatterSalt(pos),
  smudgePiles: ghostSmudgeScratch,
};

export function ghostContext(
  view: GhostContextView,
  playersIn?: PlayerState[],
): GhostContext {
  activeView = view;
  const players = playersIn ?? view.collectPlayers();
  const equipment = view.equipment();
  ghostSmudgeScratch.length = 0;
  for (const s of equipment?.smudgeStates ?? []) {
    ghostSmudgeScratch.push({ pos: s.pos, radius: s.radius, secondsLeft: s.t });
  }
  // Bots burn on the host too: their smoke keeps driving the ghost
  // out long after the initial blindness, like the player's does.
  for (const eq of view.botEquipment().values()) {
    for (const s of eq.smudgeStates) {
      ghostSmudgeScratch.push({ pos: s.pos, radius: s.radius, secondsLeft: s.t });
    }
  }
  // What every investigator is holding, so a ghost can react to the tools in
  // their hands and not only to the one it can see.
  ghostCarryingScratch.clear();
  for (const p of players) {
    if (p.carrying) ghostCarryingScratch.set(p.id, p.carrying);
  }
  const player = view.player();
  ghostCtxScratch.players = players;
  ghostCtxScratch.level = view.level();
  ghostCtxScratch.dt = 0;
  ghostCtxScratch.time = performance.now() / 1000;
  ghostCtxScratch.protectedRadius = equipment?.protectionRadius ?? 0;
  ghostCtxScratch.protectedHolder = equipment?.holderPosition ?? null;
  ghostCtxScratch.playerPos = player?.position;
  ghostCtxScratch.playerFlashlightOn = player?.flashlightOn ?? false;
  ghostCtxScratch.torchOnGhost = view.torchOnGhost();
  ghostCtxScratch.nearLight = view.nearLight();
  ghostSaltScratch.length = 0;
  for (const pile of equipment?.saltPileStates ?? []) {
    if (!pile.broken) ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius });
  }
  // Bots pour on the host too: their piles slow and scatter under the
  // ghost exactly like the host player's do.
  for (const eq of view.botEquipment().values()) {
    for (const pile of eq.saltPileStates) {
      if (!pile.broken) ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius });
    }
  }
  for (const pile of view.remoteSalt()) {
    ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius, remote: true });
  }
  ghostProtectedScratch.length = 0;
  for (const spot of view.remoteCrucifix()) ghostProtectedScratch.push(spot);
  // A bot's raised crucifix holds the ghost off where the bot stands.
  for (const [id, eq] of view.botEquipment().entries()) {
    const holder = eq.holderPosition;
    if (holder && eq.protectedAt(holder)) {
      ghostProtectedScratch.push({ pos: holder, radius: eq.protectionRadius, by: id });
    }
  }
  // Who is talking right now. The ghost cannot hear who is speaking on its
  // own, and the Yokai comes for a room that is being talked in.
  ghostSpeakingScratch.clear();
  for (const peer of view.voicePeers()) {
    if (peer.talking) ghostSpeakingScratch.add(peer.id);
  }
  return ghostCtxScratch;
}
