/**
 * The session callbacks the host wires into GameSession: the state the room
 * publishes is applied, the payout guard runs in order, and the snapshot's
 * events and avatars are applied here.
 *
 * The host hands in its state and the callbacks it owns by view on each call,
 * so this module owns the apply order and needs nothing back from main.ts. The
 * full session callback set would need a view of more than 25 fields; the
 * event and act authority handlers stay in main beside the orchestration.
 */

import type * as THREE from 'three';
import type {
  GhostSnapshot,
  JournalEntry,
  Phase,
  PlayerInfo,
  PlayerState,
  WorldEvent,
} from '../core/types';
import { identifyGhost, type DeducibleGhost } from './deduction';
import type { PayoutPayload } from './match-end';
import type { ObjectiveKind } from './match';
import type { SessionCallbacks } from './session';
import { t } from './text';
import { handleWorldEvents, type WorldEventView } from './world-events';

/** A remote investigator's avatar, as the snapshot applies it. */
export interface SessionHostAvatar {
  setIdentity(name: string, color: string | number): void;
  setTarget(x: number, y: number, z: number, yaw: number): void;
  setDead(dead: boolean): void;
  setVisible(visible: boolean): void;
  setCarrying(toolId: string | null): void;
}

/** The host state the session callbacks read and write (G satisfies this). */
export interface SessionHostView {
  payout: PayoutPayload | null;
  ghostState: GhostSnapshot | null;
  journalEntries: JournalEntry[];
  pendingEvents: WorldEvent[];
  liveProps: WorldEventView['liveProps'];
  render: { readonly scene: THREE.Scene } | null | undefined;
  level: { readonly doors?: WorldEventView['doors'] } | null | undefined;
  selfId: string;
  transport: { readonly isHost?: boolean } | null | undefined;
  ui:
    | {
        toast(text: string): void;
        chat(id: string, text: string): void;
        setPlayerNames(players: Record<string, { name?: string }>): void;
      }
    | null
    | undefined;
  avatars: { has(id: string): boolean };
  session: {
    readonly match: { readonly players: Record<string, PlayerInfo | undefined> };
  } | null;
  player: { readonly dead?: boolean } | null | undefined;
  ghostRoster: readonly DeducibleGhost[];
  objectiveKind: ObjectiveKind;
  phase: Phase;
}

/** The host callbacks the session callbacks invoke; supplied by main. */
export interface SessionHostCallbacks {
  /** The id of the contract being played, so an old payout is not kept. */
  contractIdOf(): string;
  /** Delegate the payout to the match-end seam in its own call order. */
  applyPayout(payout: PayoutPayload): void;
  /** Route an objectThrow snapshot event to the thrown-prop system. */
  throwProp(event: WorldEvent): void;
  /** Create or fetch the avatar for a remote investigator. */
  ensureAvatar(id: string): SessionHostAvatar;
  /** The local investigator was caught. */
  killLocalPlayer(): void;
  /** Redraw the lobby after the roster changes. */
  refreshLobby(): void;
}

/** The slice of the session callbacks this seam owns. */
export type SessionHostCallbackSet = Pick<
  SessionCallbacks,
  | 'onNet'
  | 'onJournal'
  | 'onPayout'
  | 'onEvidence'
  | 'onChat'
  | 'onPlayersChanged'
  | 'onSnapshot'
>;

/**
 * Wire the room's published state, payout, evidence, chat and snapshot into
 * this machine.
 *
 * Snapshot order stays: the ghost frame is stored, a non-host replays and
 * handles the snapshot's events, then each player's avatar is updated and a
 * dead local player is killed. A payout is kept for this contract before the
 * match-end apply runs, which owns the once-only credit and wallet save.
 */
export function sessionHostCallbacks(
  view: SessionHostView,
  callbacks: SessionHostCallbacks,
): SessionHostCallbackSet {
  return {
    onNet: (status) => {
      if (status.stale) view.ui?.toast(t('toast.connectionStruggling'));
      else if (status.congested) view.ui?.toast(t('toast.connectionBackedUp'));
    },
    onJournal: (entries) => {
      view.journalEntries = entries;
    },
    onPayout: (payout) => {
      // The host published the split; this machine takes the share that
      // belongs to it and nobody else's. A payout left over from an earlier
      // contract is not this night's, so it is not kept as this night's.
      if (payout.contractId === callbacks.contractIdOf()) view.payout = payout;
      callbacks.applyPayout(payout);
    },
    onEvidence: () => {
      // The reading is on the board. When the readings leave one ghost, the
      // board offers to submit it, and the contract is won when an
      // investigator says so rather than when the board notices.
      if (!view.transport?.isHost) return;
      if (view.phase !== 'in_game') return;
      if (view.objectiveKind !== 'identify') return;
      const solved = identifyGhost(view.ghostRoster, view.journalEntries);
      if (solved) {
        view.ui?.toast(t('toast.boardNames', { name: solved.name }));
      }
    },
    onChat: (id, text) => view.ui?.chat(id, text),
    onPlayersChanged: (players) => {
      // The board and the chat say who spoke, and the lobby is closed during a
      // contract, so the names have to come from here.
      view.ui?.setPlayerNames(players);
      callbacks.refreshLobby();
    },
    onSnapshot: (
      players: PlayerState[],
      ghost: GhostSnapshot | null,
      events: WorldEvent[],
    ) => {
      // The frame the host publishes with no ghost in it still clears the one
      // a client was drawing, so the next beat does not leave it standing.
      view.ghostState = ghost;
      // The host raised these events itself and has already handled them through
      // onEvent, so replaying them here would play every sound twice.
      if (events && !view.transport?.isHost) {
        for (const ev of events) {
          if (view.pendingEvents.length < 64) view.pendingEvents.push(ev);
        }
        handleWorldEvents(
          {
            scene: view.render?.scene,
            liveProps: view.liveProps,
            doors: view.level?.doors,
            selfId: view.selfId,
            throwProp: callbacks.throwProp,
            toast: (text) => view.ui?.toast(text),
          },
          events,
        );
      }
      for (const p of players) {
        // Bots arrive through the snapshot rather than through peer state.
        if (p.id !== view.selfId) {
          const existed = view.avatars.has(p.id);
          const a = callbacks.ensureAvatar(p.id);
          if (!existed) {
            const info = view.session?.match.players[p.id];
            if (info) a.setIdentity(info.name, info.color);
          }
          a.setTarget(p.pos.x, p.pos.y, p.pos.z, p.yaw);
          a.setDead(p.dead);
          a.setVisible(true);
          a.setCarrying(p.carrying ?? null);
        }
        if (p.dead && view.player && p.id === view.selfId && !view.player.dead) {
          callbacks.killLocalPlayer();
        }
      }
    },
  };
}
