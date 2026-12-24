/**
 * Per-frame world systems: the audio director's context fill and the objective
 * system's update, moved out of frame() as one ordered beat.
 *
 * The host hands in a view of the state each field reads (player, equipment,
 * ghost, level, journal, events, local sound and the main-owned outcomes). This
 * module owns the scratch contexts, how they are refilled in place and the
 * order they run in: the audio director hears the frame before the objective
 * advances, and both stay inside the caller's unpaused in-game gate. It needs
 * nothing back from main.ts.
 *
 * Wave-73 scratch contexts, each proven transient by retention audit:
 * the objectives system copies readingsCount/vanPos and calls
 * emit/ghostNear inline; the audio director iterates events and reads
 * player/ghost fields during update; equipment reads its context
 * during tick/use, and its emit path reenters only event handling
 * (throwProp/swingDoor/toast), never equipment. The ghost controller
 * is the exception — it retains its context in this.ctx — so
 * ghostContext is deliberately not scratched.
 */

import type {
  GhostSnapshot,
  JournalEntry,
  PlayerState,
  Vec3,
  WorldEvent,
  WorldEventKind,
} from '../core/types';
import type { DirectorContext } from './audio-director/index';
import type { LevelData } from './level/types';
import type { ObjectiveContext } from './objectives/index';

/** The local investigator fields the director reads for this frame. */
export interface FramePlayer {
  readonly position: Vec3;
  readonly flashlightOn: boolean;
  readonly sanity: number;
  readonly speed: number;
  readonly sprint: boolean;
}

/** The objective system's slice this beat drives. */
export interface FrameObjectives {
  update(dt: number, ctx: ObjectiveContext): void;
  destroyed(): boolean;
}

/** The host state and actions the frame systems read or call. */
export interface FramePartsView {
  /** The local investigator, or null outside a match. */
  player(): FramePlayer | null | undefined;
  /** The tool currently in hand. */
  carrying(): string | null;
  /** The footstep surface under a position. */
  surface(pos: Vec3): string;
  /** The ghost snapshot as this machine knows it. */
  ghostState(): GhostSnapshot | null | undefined;
  /** The controller's own id, when the host has one. */
  ghostId(): string | undefined;
  /** The building the contract plays in. */
  level(): LevelData | null;
  /** The journal's entries, for the reliable-reading count. */
  journalEntries(): readonly JournalEntry[];
  /** One fresh investigator snapshot per call. */
  collectPlayers(): PlayerState[];
  /** The events waiting to be heard; drained in place. */
  pendingEvents(): WorldEvent[];
  /** The sound this frame triggers, if any. */
  takeLocalSound(): { kind: string } | undefined;
  /** Consume that sound once. */
  clearLocalSound(): void;
  /** The audio director, when loaded. */
  director(): { update(ctx: DirectorContext): void } | null | undefined;
  /** The objective system, when loaded. */
  objectives(): FrameObjectives | null | undefined;
  /** Seconds the contract has been running. */
  contractElapsed(): number;
  /** How long the ghost has lingered on the item. */
  ghostLinger(): number;
  setGhostLinger(value: number): void;
  /** Seeded random for the objective system. */
  random(): number;
  /** Emit a world event to the session. */
  emit(event: WorldEvent): void;
  /** Republish the item's placement after it changed hands. */
  syncContractItem(): void;
  /** Publish the room state after a placement change. */
  publishState(): void;
  /** True while the match is being played. */
  inGame(): boolean;
  /** Whether this machine's objective rule is satisfied. */
  objectiveComplete(): boolean;
  /** Report the objective outcome to the host. */
  reportObjective(state: 'done' | 'lost'): void;
}

/** The ghost cannot destroy the objective in the opening moments of a contract. */
const OBJECTIVE_GRACE_SECONDS = 25;
const FALLBACK_POS: Vec3 = { x: 0, y: 0, z: 0 };
const FALLBACK_VAN_POS: Vec3 = { x: 0, y: 1, z: 0 };
let activeView!: FramePartsView;
let objectivesDt = 0;

const objectivesGhostNear = (pos: Vec3): boolean => {
  // The ghost must linger on the item before it breaks it, and never in
  // the opening moments of a contract.
  if (activeView.contractElapsed() < OBJECTIVE_GRACE_SECONDS) return false;
  const ghost = activeView.ghostState();
  if (!ghost || Math.hypot(ghost.pos.x - pos.x, ghost.pos.z - pos.z) > 1.6) {
    activeView.setGhostLinger(0);
    return false;
  }
  activeView.setGhostLinger(activeView.ghostLinger() + objectivesDt);
  return activeView.ghostLinger() > 1.5;
};
const objectivesEmit = (event: {
  kind: WorldEventKind;
  pos?: Vec3;
  id?: string;
  data?: Record<string, unknown>;
}): void => {
  activeView.emit({
    kind: event.kind,
    pos: event.pos,
    id: event.id,
    data: event.data,
  });
  // The item changed hands (or was lost): refresh the published
  // placement and republish, so a host takeover adopts the carrier
  // instead of stranding the item at its spawn point.
  if (
    event.kind === 'objectivePickup' ||
    event.kind === 'objectiveDrop' ||
    event.kind === 'objectiveDestroyed'
  ) {
    activeView.syncContractItem();
    activeView.publishState();
  }
};
const objectivesCtxScratch: ObjectiveContext = {
  level: null as unknown as LevelData,
  players: [] as PlayerState[],
  dt: 0,
  time: 0,
  vanPos: FALLBACK_VAN_POS,
  ghostPos: null as Vec3 | null,
  ghostNear: objectivesGhostNear,
  readingsCount: 0,
  random: () => activeView.random(),
  emit: objectivesEmit,
};
/** Distinct reliable evidence ids this frame; dedupe scratch for the count below. */
const reliableScratch: string[] = [];
const directorPlayerScratch = {
  pos: FALLBACK_POS,
  carrying: null as string | null,
  flashlightOn: false,
  sanity: 100,
  moving: false,
  sprinting: false,
  surface: 'wood',
};
const directorGhostScratch: {
  id: string;
  audio: GhostSnapshot['audio'];
  pos: Vec3;
  mode: string;
  distance: number;
  visible: boolean;
} = {
  id: '',
  audio: undefined,
  pos: FALLBACK_POS,
  mode: '',
  distance: Infinity,
  visible: false,
};
const directorEventsList: WorldEvent[] = [];
const directorEventsScratch: DirectorContext['events'] = {
  events: directorEventsList,
  local: undefined as { kind: string; pos?: Vec3 } | undefined,
};
const directorCtxScratch: DirectorContext = {
  player: directorPlayerScratch,
  ghost: null as typeof directorGhostScratch | null,
  active: true,
  events: directorEventsScratch,
  dt: 0,
};

/**
 * Run the audio director's frame and the objective system's update in order,
 * refilling the reused scratch contexts in place.
 */
export function updateFrameParts(view: FramePartsView, dt: number): void {
  activeView = view;

  // The audio director decides what the player hears.
  const p = view.player();
  directorPlayerScratch.pos = p?.position ?? FALLBACK_POS;
  directorPlayerScratch.carrying = view.carrying();
  directorPlayerScratch.flashlightOn = p?.flashlightOn ?? false;
  directorPlayerScratch.sanity = p?.sanity ?? 100;
  directorPlayerScratch.moving = (p?.speed ?? 0) > 0.4;
  directorPlayerScratch.sprinting = p?.sprint ?? false;
  directorPlayerScratch.surface = p ? view.surface(p.position) : 'wood';
  const ghostState = view.ghostState();
  if (ghostState) {
    // The id lets the director ask the rules table how far this
    // ghost's own voice carries. On the host this reads the
    // controller's own state by certainty (wave 58): the snapshot echo
    // in the ghost state is wire-shaped with the id stripped for secrecy.
    directorGhostScratch.id = view.ghostId() ?? ghostState.id;
    directorGhostScratch.audio = ghostState.audio;
    directorGhostScratch.pos = ghostState.pos;
    directorGhostScratch.mode = ghostState.mode;
    directorGhostScratch.distance = p
      ? Math.hypot(ghostState.pos.x - p.position.x, ghostState.pos.z - p.position.z)
      : Infinity;
    directorGhostScratch.visible = ghostState.visible;
  }
  directorCtxScratch.ghost = ghostState ? directorGhostScratch : null;
  directorEventsList.length = 0;
  const pending = view.pendingEvents();
  for (const ev of pending) directorEventsList.push(ev);
  pending.length = 0;
  // One moment at a time: the tool in the hand first, then the moments
  // that bracket the contract, one per frame.
  directorEventsScratch.local = view.takeLocalSound();
  directorCtxScratch.dt = dt;
  const director = view.director();
  director?.update(directorCtxScratch);
  // The sound of a tool is heard once, on the frame it was used.
  view.clearLocalSound();

  // The objective item: carried out of the building, or lost to the ghost.
  const objectives = view.objectives();
  if (objectives && p) {
    objectivesDt = dt;
    // Sealed-relic gate supply: distinct reliable readings on the
    // board, counted in place (the dedupe reliableEvidence does,
    // without its result array).
    reliableScratch.length = 0;
    for (const item of view.journalEntries()) {
      const evidenceId =
        typeof item === 'string'
          ? item
          : item && typeof item.evidence === 'string' && !item.unreliable
            ? item.evidence
            : null;
      if (evidenceId !== null && !reliableScratch.includes(evidenceId)) {
        reliableScratch.push(evidenceId);
      }
    }
    objectivesCtxScratch.readingsCount = reliableScratch.length;
    const level = view.level();
    objectivesCtxScratch.level = level as LevelData;
    objectivesCtxScratch.players = view.collectPlayers();
    objectivesCtxScratch.dt = dt;
    objectivesCtxScratch.time = performance.now() / 1000;
    objectivesCtxScratch.vanPos = level?.spawnPoints[0] ?? FALLBACK_VAN_POS;
    objectivesCtxScratch.ghostPos = view.ghostState()?.pos ?? null;
    objectives.update(dt, objectivesCtxScratch);

    // The host ends the contract and pays for it. The machine that
    // finished the objective tells the host, and the host decides.
    if (view.inGame()) {
      if (objectives.destroyed()) {
        view.reportObjective('lost');
      } else if (view.objectiveComplete()) {
        view.reportObjective('done');
      }
    }
  }
}
