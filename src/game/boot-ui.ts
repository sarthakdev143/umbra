/**
 * The boot-time interface callbacks, moved out of main.ts.
 *
 * The host hands in a view of the state each callback reads (the phase, the
 * interface, the input manager, the room session and transport, the audio and
 * voice engines, the deduction roster and journal) and its sinks (creating and
 * joining rooms, career, shop, settings, leaving and ending the contract), so
 * this module owns the UIController handler map and needs nothing back from
 * main.ts.
 *
 * Order matters: opening the board hands the mouse back before the board is
 * drawn, closing a screen returns the mouse only during a contract, leaving a
 * contract keeps its results before the match is ended, and a copied link
 * carries every query parameter the page was opened with.
 */

import type { EvidenceId, JournalEntry, Phase } from '../core/types';
import type { Settings, UiHandlers } from '../ui/ui';
import {
  deductionProgress,
  identifyGhost,
  narrowGhosts,
  usefulEvidence,
  type DeducibleGhost,
} from './deduction';
import { t } from './text';

/** The input slice the interface callbacks lock and release the mouse on. */
export interface BootUiInput {
  requestLock(): void;
  releaseLock(): void;
}

/** The ui slice the callbacks toast through and draw the board and plan on. */
export interface BootUiUi {
  toast(text: string): void;
  setMapOpen(open: boolean): void;
  showJournal(
    entries: JournalEntry[],
    evidence: { id: EvidenceId; name: string }[],
    candidates: { id: string; name: string }[],
    solvedId?: string | null,
    totalGhosts?: number,
    hints?: string[],
    progress?: number,
    votes?: Record<string, string>,
    selfId?: string,
  ): void;
}

/** The session slice the chat, identify and vote callbacks send through. */
export interface BootUiSession {
  chat(text: string, localId: string): void;
  act(kind: 'identify' | 'ghostVote', payload: { ghostId: string }): void;
}

/** The audio slice the first click on the world resumes. */
export interface BootUiAudio {
  resume(): Promise<void>;
}

/** The voice slice the first click on the world retries playback on. */
export interface BootUiVoice {
  retryPlayback?(): void;
}

/** The transport slice the invite copy reads the room id from. */
export interface BootUiTransport {
  readonly roomId: string;
}

/** The host state and sinks the boot interface callbacks read or call. */
export interface BootUiView {
  /** The current phase: the mouse is only asked back during a contract. */
  phase(): Phase;
  /** The interface, when boot has built it. */
  ui(): BootUiUi | null | undefined;
  /** The input manager the board and pause callbacks lock and release. */
  input(): BootUiInput;
  /** The room session, when one is open. */
  session(): BootUiSession | null | undefined;
  /** The audio engine, when boot has loaded it. */
  audio(): BootUiAudio | null | undefined;
  /** The voice controller, when boot has built it. */
  voice(): BootUiVoice | null | undefined;
  /** The room transport, when one is open. */
  transport(): BootUiTransport | null | undefined;
  /** This machine's own player id. */
  selfId(): string;
  /** The night's ghost roster, as the deduction board reads it. */
  ghostRoster(): readonly DeducibleGhost[];
  /** The team's votes so far, keyed by player id. */
  ghostVotes(): Record<string, string>;
  /** The journal readings the board is given. */
  journalEntries(): JournalEntry[];
  /** The evidence definitions that name a reading. */
  evidenceDefs(): { id: string; name: string }[];
  /** Open a room as host or solo. */
  createRoom(solo: boolean): void;
  /** Show the career record. */
  openCareer(): void;
  /** Join an existing room. */
  joinRoom(code: string): void;
  /** Start the night as host. */
  startMatch(): void;
  /** Leave the room, keeping the results when asked. */
  leaveRoom(opts?: { keepResults?: boolean }): void;
  /** Return to the truck for the next contract. */
  returnToTruck(): void;
  /** Open the truck shop. */
  openShop(): void;
  /** End the contract with the outcome and reason. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
  /** Apply the settings panel's values. */
  applySettings(settings: Settings): void;
}

/**
 * Build the UIController callbacks for the boot.
 *
 * @param view the host state and sinks the callbacks read or call
 */
export function createBootUiCallbacks(view: BootUiView): UiHandlers {
  return {
    onCreateRoom: () => view.createRoom(false),
    onSolo: () => view.createRoom(true),
    onOpenCareer: () => view.openCareer(),
    onJoinRoom: (code) => view.joinRoom(code),
    onStart: () => view.startMatch(),
    onLeave: () => view.leaveRoom(),
    onReturnToTruck: () => view.returnToTruck(),
    onOpenShop: () => view.openShop(),
    onLeaveContract: () => {
      view.leaveRoom({ keepResults: true });
      void view.finishMatch('abort', t('results.reason.abandoned'));
    },
    onCloseJournal: () => {
      if (view.phase() === 'in_game') view.input().requestLock();
    },
    onCloseMap: () => {
      view.ui()?.setMapOpen(false);
      if (view.phase() === 'in_game') view.input().requestLock();
    },
    onResume: () => {
      // The pause screen took the mouse, so the game asks for it back. The
      // look and the loadout wheel follow the game's intent and not the
      // browser's permission, so they must not stay dead until the player
      // clicks the world.
      if (view.phase() === 'in_game') view.input().requestLock();
    },
    onChatInput: (text) => {
      // The line goes to the room.
      view.session()?.chat(text, view.selfId());
    },
    onIdentify: (ghostId) => {
      // The team says which ghost it is. The ghost lives on the host, so the
      // act travels there; the session echoes it here, so the investigator
      // who submitted it sees the contract they won.
      console.info('[umbra] identify submitted', ghostId, view.phase());
      view.session()?.act('identify', { ghostId });
    },
    onVote: (ghostId) => {
      // A ballot on the ghost: it travels to the host, which keeps one vote
      // per investigator and publishes the tally for the debrief.
      view.session()?.act('ghostVote', { ghostId });
    },
    onOpenJournal: () => {
      // The board has buttons on it, and a locked pointer cannot press
      // them: the click goes to the canvas the lock is on. The mouse is
      // handed back for as long as the board is open.
      view.input().releaseLock();
      if (!view.session()) return;
      const roster = view.ghostRoster();
      // The board is given the readings themselves, not just their names:
      // a reading the tier made lie is shown on the board but does not
      // narrow it, so it can never rule the ghost that is in the building
      // out of the contract.
      const found = view.journalEntries();
      const candidates = narrowGhosts(roster, found);
      const solved = identifyGhost(roster, found);
      const extra: { id: string; name: string }[] = candidates.map((g) => ({
        id: 'ghost:' + g.id,
        name: g.name,
      }));
      // What to look for next: the readings that would rule the most ghosts out.
      const hints = usefulEvidence(roster, found)
        .slice(0, 3)
        .map((id) => view.evidenceDefs().find((e) => e.id === id)?.name ?? id);
      view
        .ui()
        ?.showJournal(
          view.journalEntries(),
          view.evidenceDefs(),
          extra,
          solved?.id ?? null,
          roster.length,
          hints,
          deductionProgress(roster, found),
          view.ghostVotes(),
          view.selfId(),
        );
      if (solved) {
        view.ui()?.toast(t('toast.identifiedGhost', { name: solved.name }));
      }
    },
    onSettings: (s) => view.applySettings(s),
    onCopyCode: () => {
      const code = view.transport()?.roomId ?? '';
      void navigator.clipboard?.writeText(code);
      view.ui()?.toast(t('toast.inviteCodeCopied'));
    },
    onCopyLink: () => {
      // The link carries the way the host is connected as well as the room.
      // It used to carry only the room, so a friend who opened it looked
      // for the room on the other transport, where the host is not, and the
      // two of them never met.
      const params = new URLSearchParams(location.search);
      params.set('room', view.transport()?.roomId ?? '');
      const link = location.origin + location.pathname + '?' + params.toString();
      void navigator.clipboard?.writeText(link);
      view.ui()?.toast(t('toast.inviteLinkCopied'));
    },
    onClickWorld: () => {
      // Browsers only allow audio to start from a user gesture.
      void view.audio()?.resume();
      // Remote voice streams may have been refused autoplay; retry them now.
      view.voice()?.retryPlayback?.();
      if (view.phase() === 'in_game') view.input().requestLock();
    },
  };
}
