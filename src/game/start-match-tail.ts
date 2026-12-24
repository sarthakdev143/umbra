/**
 * The host's start-of-night tail, moved out of main.ts.
 *
 * Once the building is entered, this module creates the night's ghost against
 * the live level context and resets the match for a fresh contract: the dead,
 * the payout, the outcome, the session objective and the shared state. The
 * host hands in its state and sinks by view on each call, so this module needs
 * nothing back from main.ts; entry itself stays in main beside the
 * orchestration.
 *
 * Order matters: the ghost is made before the night is reset and published,
 * and the published state is the last thing the night sees.
 */

import type { Phase } from '../core/types';
import { OBJECTIVE_LABELS, type Objective, type ObjectiveKind } from './match';
import type { StartMatchGhostDef } from './start-match';

/** The ghost factory slice tonight's ghost is created through. */
export interface StartMatchTailGhostFactory {
  createGhostController(def: StartMatchGhostDef, ctx: unknown): unknown;
}

/** The room session the night reset and publication write through. */
export interface StartMatchTailSession {
  match: {
    phase: Phase;
    startedAt: number;
    payout?: unknown;
    outcome?: 'win' | 'loss' | 'abort';
    resultReason?: string;
    ghostVotes?: Record<string, string>;
  };
  setObjective(objective: Objective | null): void;
  publishState(): void;
}

/** The host state and sinks the start-of-night tail reads or writes. */
export interface StartMatchTailView {
  /** The ghost factory loaded at boot, when it was found. */
  ghostFactory(): StartMatchTailGhostFactory | null | undefined;
  /** Build the ghost context against the entered level. */
  ghostContext(): unknown;
  /** Store the night's ghost, or leave it untouched. */
  setGhost(ghost: unknown): void;
  /** The room session the night runs in. */
  session(): StartMatchTailSession | null | undefined;
  /** The investigators the host has seen die this night. */
  deadPlayers(): Set<string>;
  /** Clear the payout the host published. */
  setPayout(payout: null): void;
  /** Clear the wallet reading before the payout was applied. */
  setWalletBeforePayout(value: null): void;
  /** Clear the contract this machine was already paid for. */
  setPaidContractId(id: null): void;
  /** Clear the objective this machine already reported. */
  setObjectiveReported(state: null): void;
  /** The kind of contract chosen for tonight. */
  objectiveKind(): ObjectiveKind;
  /** Show the objective label in the HUD state. */
  setObjective(label: string): void;
}

/**
 * Create the night's ghost and reset the match for the contract just entered.
 *
 * The ghost is made first because it needs the entered building to walk in; a
 * failure to build it is logged and leaves the night running without one. The
 * match then moves to `in_game`, the previous night's dead, payout, outcome and
 * report are cleared, the session objective is set and the state published.
 *
 * @param view the host state and sinks
 * @param def the ghost definition prepared before entry, or null
 */
export function runStartMatchTail(
  view: StartMatchTailView,
  def: StartMatchGhostDef | null,
): void {
  // The ghost is made once the building is there: it needs the level to
  // walk in.
  if (def) {
    const factory = view.ghostFactory();
    if (factory) {
      try {
        view.setGhost(factory.createGhostController(def, view.ghostContext()));
      } catch (err) {
        console.warn('[main] ghost unavailable', err);
      }
    }
  }

  const session = view.session();
  if (!session) return;
  session.match.phase = 'in_game';
  session.match.startedAt = Date.now();
  // A new contract is a new night: the money, the dead and the outcome of
  // the last one are gone.
  view.deadPlayers().clear();
  view.setPayout(null);
  view.setWalletBeforePayout(null);
  view.setPaidContractId(null);
  view.setObjectiveReported(null);
  session.match.payout = undefined;
  session.match.outcome = undefined;
  session.match.resultReason = undefined;
  session.match.ghostVotes = undefined;
  const kind = view.objectiveKind();
  const label = OBJECTIVE_LABELS[kind];
  session.setObjective({
    id: kind,
    kind,
    label,
    state: 'active',
  });
  view.setObjective(label);
  session.publishState();
}
