/**
 * The objective outcome helpers, moved out of main.ts.
 *
 * The host hands in a view of the state each read touches (the chosen
 * objective, the live objective system, the local carrier and van, the
 * completion facts, the room transport and the results callback), so this
 * module owns the completion rules, the won-text table and the one-report
 * guard, and needs nothing back from main.ts.
 */

import type { Phase, Vec3 } from '../core/types';
import type { NetMessage } from '../net/protocol';
import type { ObjectiveKind } from './match';
import { t } from './text';

/** The live objective system slice the completion rules read. */
export interface ObjectiveReportObjectives {
  readonly carrierId: string | null;
  isDelivered(pos: Vec3, radius?: number): boolean;
}

/** The transport slice the report sends through. */
export interface ObjectiveReportTransport {
  readonly isHost?: boolean;
  send(target: string | 'all', msg: NetMessage): void;
}

/** The host state and callbacks the objective outcome helpers read or call. */
export interface ObjectiveReportView {
  /** The chosen objective kind. */
  objectiveKind(): ObjectiveKind;
  /** The live objective system, when it is built. */
  objectives(): ObjectiveReportObjectives | null | undefined;
  /** The local investigator's id. */
  selfId(): string;
  /** Where the van is parked, for delivery. */
  vanSpawn(): Vec3 | undefined;
  /** Whether the photo objective was taken. */
  photographed(): boolean;
  /** Whether the smudge objective was smudged. */
  smudged(): boolean;
  /** The current game phase. */
  phase(): Phase;
  /** The outcome this machine has already reported, if any. */
  reported(): 'done' | 'lost' | null;
  /** Record the outcome this machine reported. */
  setReported(state: 'done' | 'lost'): void;
  /** The room transport, when connected. */
  transport(): ObjectiveReportTransport | null | undefined;
  /** End the contract with the host-owned outcome. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
}

/** The van fallback when the level has not published a spawn point. */
const FALLBACK_VAN_POS: Vec3 = { x: 0, y: 1, z: 0 };

/**
 * Whether the contract's objective has been met.
 *
 * The rules live in src/game/objectives/rules.ts, where every objective the
 * lobby offers has one, and where they can be measured. Every objective the
 * lobby offers must be winnable, otherwise a player can pick one and be
 * unable to finish it.
 */
export function objectiveComplete(view: ObjectiveReportView): boolean {
  const kind = view.objectiveKind();
  if (kind === 'identify') {
    // The contract is won when the team submits the ghost from the board, not
    // the moment the board notices: the reading that names it is the last
    // thing the investigator does, not the last thing the game does.
    return false;
  }
  if (kind === 'bone' || kind === 'urn' || kind === 'relic') {
    const objectives = view.objectives();
    return (
      !!objectives &&
      objectives.carrierId === view.selfId() &&
      objectives.isDelivered(view.vanSpawn() ?? FALLBACK_VAN_POS)
    );
  }
  if (kind === 'photo') {
    return view.photographed();
  }
  if (kind === 'smudge') {
    return view.smudged();
  }
  if (kind === 'escape') {
    // Getting out of the building with the objective done.
    const objectives = view.objectives();
    return (
      !!objectives &&
      objectives.carrierId === view.selfId() &&
      objectives.isDelivered(view.vanSpawn() ?? FALLBACK_VAN_POS)
    );
  }
  return false;
}

/** The line on the results screen for the objective that was completed. */
export function objectiveWonText(view: ObjectiveReportView): string {
  switch (view.objectiveKind()) {
    case 'bone':
    case 'urn':
    case 'relic':
      return t('results.reason.carried');
    case 'photo':
      return t('results.reason.photographed');
    case 'smudge':
      return t('results.reason.smudged');
    case 'escape':
      return t('results.reason.escaped');
    default:
      return t('results.reason.identifiedUnknown');
  }
}

/**
 * Tell the host that this machine finished the objective.
 *
 * The host owns the outcome and the money: the investigator who carried the
 * bone out of the building knows the objective is done, but the contract is
 * ended and paid by the host, so the news travels there.
 */
export function reportObjective(
  view: ObjectiveReportView,
  state: 'done' | 'lost',
): void {
  if (view.phase() !== 'in_game') return;
  // One report a contract: the host ends the contract, so a second one
  // would only be noise.
  if (view.reported() !== null) return;
  view.setReported(state);
  if (view.transport()?.isHost) {
    void view.finishMatch(
      state === 'done' ? 'win' : 'loss',
      state === 'done' ? objectiveWonText(view) : t('results.reason.objectiveLost'),
    );
    return;
  }
  view.transport()?.send('all', { t: 'act', kind: 'objective', payload: { state } });
}
