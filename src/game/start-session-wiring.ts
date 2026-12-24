/**
 * The session state-sync handler, moved out of main.ts.
 *
 * The host hands in its state and sinks by view on each call, so this module
 * owns the order a published room state is applied in and needs nothing back
 * from main.ts. Session construction, callback composition and presence stay
 * in main beside the orchestration.
 *
 * Order matters: the objective, the tier, the map and the journal are applied
 * before the lobby is refreshed, the night is entered on the first in_game
 * state, and the payout is stored before it is applied and before the
 * post_game finish runs.
 */

import type { JournalEntry, Phase } from '../core/types';
import {
  applySessionDifficulty,
  type DifficultyProfileView,
} from './difficulty-profile';
import type { PayoutPayload } from './match-end';
import type { MatchState, ObjectiveKind } from './match';
import { t } from './text';

/** The host state and sinks the state-sync handler reads or calls. */
export interface SessionStateView {
  /** Write the published objective label. */
  setObjective(label: string): void;
  /** Write the objective kind the host chose. */
  setObjectiveKind(kind: ObjectiveKind): void;
  /** The room transport, for the host/guest check. */
  transport(): { readonly isHost?: boolean } | null | undefined;
  /** The tier profile a client adopts the room's tier into. */
  difficultyProfile(): DifficultyProfileView;
  /** The authored map table, so only a known map is adopted. */
  maps(): readonly { readonly id: string }[];
  /** Write the map the room is playing in. */
  setMapId(id: string): void;
  /** Replace the journal with the room's journal. */
  setJournalEntries(entries: JournalEntry[]): void;
  /** Redraw the lobby after the state is applied. */
  refreshLobby(): void;
  /** The local phase, so a transition only runs once per edge. */
  phase(): Phase;
  /** Enter the night the room's state names. */
  enterMatch(mapId: string, seed: number): void;
  /** Remember the payout the room published. */
  setPayout(payout: PayoutPayload): void;
  /** Apply the payout through the once-only credit guard. */
  applyPayout(payout: PayoutPayload): void;
  /** End the contract with the outcome the room published. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
}

/**
 * Apply one published room state: the objective, tier, map and journal, then
 * the lobby refresh, the entry into the night and the contract's ending.
 */
export function applySessionState(view: SessionStateView, state: MatchState): void {
  view.setObjective(state.objective?.label ?? t('hud.objective.default'));
  // The host chose the objective, so every client must use the same one.
  if (state.objective?.kind) {
    view.setObjectiveKind(state.objective.kind as ObjectiveKind);
  }
  // The tier the room is playing by.
  //
  // The host chose it, so the host keeps it: its own state comes back to it,
  // and the tier in that state is the one it chose - but a state that named
  // another tier would be the room handing it one it never agreed to. A client
  // takes the tier the room is playing by, because the ghost runs on the
  // host's tier and a client on another tier would burn its consumables at a
  // different rate and read the rules by different numbers.
  applySessionDifficulty(
    view.difficultyProfile(),
    view.transport()?.isHost === true,
    state.difficulty,
  );
  // The building the night is played in, told by the same state that tells
  // the client the night has started: a client that kept its own choice
  // would rebuild a different building from the host's seed.
  if (
    !view.transport()?.isHost &&
    state.mapId &&
    view.maps().some((m) => m.id === state.mapId)
  ) {
    view.setMapId(state.mapId);
  }
  view.setJournalEntries(state.journal ?? []);
  view.refreshLobby();
  if (state.phase === 'in_game' && view.phase() !== 'in_game') {
    // A client rebuilds the host's level deterministically from the shared seed.
    view.enterMatch(state.mapId, state.seed);
  }
  // The host ends the contract and publishes the result, so every machine
  // reads the same outcome off the same state. The machine that asks for the
  // outcome does not get to decide it.
  if (state.phase === 'post_game' && view.phase() !== 'post_game') {
    // The payout travels with the state as well as in its own message, so a
    // machine that hears one and not the other is still paid once.
    if (state.payout) {
      view.setPayout(state.payout);
      view.applyPayout(state.payout);
    }
    void view.finishMatch(
      state.outcome ?? 'loss',
      state.resultReason ?? t('results.reason.over'),
    );
  }
}
