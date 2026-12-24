/**
 * The host's start of night, moved out of main.ts after preparation.
 *
 * The host hands in its state and sinks by view on each call, so this module
 * owns the host guard, the seed, the session reset the contract is built on
 * and the prepare -> enter -> tail order, and needs nothing back from main.ts.
 * Preparation, entry and the tail stay in their own modules, reached through
 * the views main builds beside the orchestration.
 *
 * Order matters: the tier is written to the session before the contract is
 * asked for, a refused contract stops the night before entry, and the tail
 * runs only after the building is entered.
 */

import type { Difficulty } from '../core/types';
import { prepareStartMatch, type StartMatchView } from './start-match';
import { runStartMatchTail, type StartMatchTailView } from './start-match-tail';
import { t } from './text';

/** The room session the night's seed, map and tier are written through. */
export interface StartMatchRunSession {
  match: {
    seed: number;
    mapId: string;
    contract?: unknown;
  };
  setDifficulty(difficulty: Difficulty): void;
}

/** The host state and sinks starting the night reads or calls. */
export interface StartMatchRunView {
  /** Whether this machine hosts the room. */
  isHost(): boolean | undefined;
  /** The room session, when one exists. */
  session(): StartMatchRunSession | null | undefined;
  /** Toast a message where the player can see it. */
  toast(message: string): void;
  /** The building chosen for tonight. */
  mapId(): string;
  /** The tier the room plays by. */
  difficulty(): Difficulty;
  /** The host state and sinks preparing the ghost and contract. */
  prepareView(): StartMatchView;
  /** The host state and sinks the start-of-night tail reads or writes. */
  tailView(): StartMatchTailView;
  /** Enter the night's building; false stops the night. */
  enterMatch(mapId: string, seed: number): Promise<boolean>;
}

/**
 * Run the host's night from the host guard through preparation, entry and tail.
 *
 * The session's seed, map and tier are settled before preparation asks for the
 * contract; a refused contract stops the night before entry; the tail runs
 * only after the building is entered.
 *
 * @param view the host state and sinks
 */
export async function runStartMatch(view: StartMatchRunView): Promise<void> {
  const session = view.session();
  if (!view.isHost() || !session) return;
  view.toast(t('toast.preparingLocation'));

  const seed = session.match.seed || Date.now();
  session.match.mapId = view.mapId();
  // A new night is a new placement: the last one is not this night's, and the
  // contract is published again by preparation.
  session.match.contract = null;
  // The contract is built on the tier the room plays by, and the room is
  // told which tier that is before the night begins.
  session.setDifficulty(view.difficulty());

  const prepared = await prepareStartMatch(view.prepareView(), seed);
  if (prepared.refused) return;
  if (!(await view.enterMatch(view.mapId(), seed))) return;

  runStartMatchTail(view.tailView(), prepared.def);
}
