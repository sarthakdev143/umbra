/**
 * The end of a contract: from the first phase guard to the results screen.
 *
 * The host hands in a view of the state the finish touches (the phase, ghost
 * avatar, HUD and input, the room state and payout, the roster/journal/maps
 * the report reads) and the host callbacks it invokes, so this module owns
 * the finish order and the payout shell and needs nothing back from main.ts.
 * The money split, payout apply, career record and report model stay in
 * match-end.ts.
 */

import type { Difficulty, JournalEntry, Phase } from '../core/types';
import type { ReportModel } from '../ui/ui';
import { loreFor } from './data/lore';
import type { ObjectiveKind } from './match';
import {
  applyPayout,
  buildPayoutFromReward,
  buildResultsReport,
  recordContractNight,
  type CareerCallbacks,
  type CareerRecordView,
  type OutcomeRewardLike,
  type PayoutApplyView,
  type PayoutCallbacks,
  type PayoutPayload,
  type PayoutPublisher,
  type PayoutWallet,
} from './match-end';
import { t } from './text';

/** The ghost avatar the end of the night takes off the field. */
export interface FinishMatchGhostAvatar {
  despawn(): void;
}

/** The interface sinks the results screen uses at the end of the night. */
export interface FinishMatchUi {
  toast(text: string): void;
  showHud(on: boolean): void;
  setLockHint(on: boolean): void;
  showReport(model: ReportModel): void;
}

/** The room transport slice the host payout publish reads. */
export interface FinishMatchTransport {
  readonly isHost?: boolean;
}

/** The room session the host publishes the ending through. */
export interface FinishMatchSession {
  match: {
    ghostId?: string | null;
    phase: Phase;
    payout?: PayoutPayload | null;
    outcome?: 'win' | 'loss' | 'abort';
    resultReason?: string;
    endedAt?: number;
    contract?: unknown | null;
    players: Record<string, { name: string }>;
  };
  publishState(): void;
}

/** The rules layer's verdict on what the night was worth. */
export interface FinishMatchReward extends OutcomeRewardLike {
  readonly paid: boolean;
}

/** The rules slice the payout shell asks for the award. */
export interface FinishMatchRules {
  contractOutcomeReward(
    outcome: 'win' | 'loss' | 'abort',
    difficulty: string,
    objective: string,
    ghostDifficulty: number,
    playersAlive: number,
  ): FinishMatchReward | null | undefined;
}

/** One ghost in the roster the payout and results read. */
export interface FinishMatchGhost {
  readonly id: string;
  readonly name: string;
  readonly difficulty: number;
}

/** The host state the end of the contract reads and writes (G satisfies this). */
export interface FinishMatchView extends PayoutApplyView, CareerRecordView {
  phase: Phase;
  ghostAvatar: FinishMatchGhostAvatar | null | undefined;
  contractComplete: boolean;
  input: { releaseLock(): void };
  transport: FinishMatchTransport | null | undefined;
  session: FinishMatchSession | null | undefined;
  ui: FinishMatchUi | null | undefined;
  economy: PayoutWallet | null | undefined;
  economyModule: PayoutPublisher | null | undefined;
  rulesModule: FinishMatchRules | null | undefined;
  ghostRoster: readonly FinishMatchGhost[];
  difficulty: Difficulty;
  objectiveKind: ObjectiveKind;
  objective: string;
  deadPlayers: ReadonlySet<string>;
  player: { readonly dead?: boolean } | null | undefined;
  journalEntries: readonly JournalEntry[];
  evidenceDefs: readonly { readonly id: string; readonly name: string }[];
  contractElapsed: number;
  maps: readonly { readonly id: string; readonly name: string }[];
  mapId: string;
}

/** The host callbacks the end of the contract invokes; supplied by main. */
export interface FinishMatchCallbacks extends PayoutCallbacks, CareerCallbacks {
  /** The id of the contract being played. */
  contractIdOf(): string;
  /** Cue the sound that marks the night's end. */
  cueSound(kind: string): void;
  /** The people in the room and whether they were still standing. */
  investigators(): { id: string; alive: boolean }[];
  /** How many investigators were still standing, the AI ones included. */
  survivors(): number;
}

/**
 * The award for a contract that was won, paid per investigator: every
 * living player receives the whole breakdown, and a dead player receives
 * it without the survival component. Party size changes neither amount.
 *
 * The numbers are real: the ghost's own difficulty rating. The results
 * screen used to pay a rating of three whatever happened, so a hard ghost
 * paid the same as a shy one.
 */
function buildPayout(
  view: FinishMatchView,
  callbacks: FinishMatchCallbacks,
  outcome: 'win' | 'loss' | 'abort',
  contractId: string,
): PayoutPayload | null {
  const ghostDef = view.ghostRoster.find(
    (g) => g.id === view.session?.match.ghostId,
  );
  const players = callbacks.investigators();
  const playersAlive = callbacks.survivors();
  // The rules layer owns the money. It decides what the night was worth from
  // the way the night ended, so the host, the report and the wallet all read
  // one model and cannot disagree about it. A night that was not won is paid
  // nothing at all.
  const reward = view.rulesModule?.contractOutcomeReward(
    outcome,
    view.difficulty,
    view.objectiveKind,
    ghostDef?.difficulty ?? 2,
    playersAlive,
  );
  if (reward && !reward.paid) return null;
  // The split and the breakdown are assembled by the match-end seam.
  return buildPayoutFromReward({
    reward,
    players,
    contractId,
    economy: view.economyModule,
    outcome,
  });
}

/**
 * End the contract. The host decides the outcome and tells everyone; the
 * results screen then returns the group to the truck for the next contract.
 */
export async function finishMatch(
  view: FinishMatchView,
  callbacks: FinishMatchCallbacks,
  outcome: 'win' | 'loss' | 'abort',
  reason: string,
): Promise<void> {
  if (view.phase === 'post_game') return;
  view.phase = 'post_game';
  // The ghost leaves with the contract: frozen behind the results
  // screen it would hang mid-room for the whole debrief.
  view.ghostAvatar?.despawn();
  // The night is over, and it says so.
  callbacks.cueSound('contractEnd');
  view.contractComplete = outcome === 'win';
  view.ui?.showHud(false);
  view.ui?.setLockHint(false);
  view.input.releaseLock();

  // The host owns the outcome and the money.
  //
  // It works the award out from the ghost's own rating and from how many
  // investigators were still standing, splits it between them and publishes
  // the split. Every machine then takes the share that belongs to it, so the
  // wallet stays personal and every screen shows the same numbers.
  const contractId = callbacks.contractIdOf();
  if (view.transport?.isHost && view.session) {
    const payout = buildPayout(view, callbacks, outcome, contractId);
    if (payout) {
      view.payout = payout;
      // The payout travels with the state and nowhere else. It used to go
      // out in a message of its own as well, so every machine was handed
      // the same money twice and only the contract id kept it from being
      // paid twice.
      view.session.match.payout = payout;
    }
    view.session.match.phase = 'post_game';
    view.session.match.outcome = outcome;
    view.session.match.resultReason = reason;
    view.session.match.endedAt = Date.now();
    view.session.publishState();
  }
  // The night is over, so its placement is over with it: the next contract
  // publishes its own, and nothing stands an item where the last one stood.
  if (view.session) view.session.match.contract = null;
  if (view.payout) applyPayout(view, callbacks, view.payout);
  const money = view.economy?.money ?? 0;
  const ghostName =
    view.ghostRoster.find((g) => g.id === view.session?.match.ghostId)?.name ??
    t('results.fact.unknownGhost');
  // The lore behind the ghost of this night, if the roster has one.
  const ghostLore = loreFor(view.session?.match.ghostId ?? '');
  const readings = view.journalEntries.map((entry) => {
    const name =
      view.evidenceDefs.find((e) => e.id === entry.evidence)?.name ?? entry.evidence;
    const who =
      view.session?.match.players[entry.playerId]?.name ?? t('results.fact.team');
    return { name, who, unreliable: entry.unreliable === true };
  });
  // The host knows who survived; a machine that only sees the room around
  // it counts what it can see. The count is the whole team, the AI
  // investigators included: they were in the building.
  const survivors = callbacks.survivors();
  // Survivor/dead NAMES for the night summary (the roster is who was in the
  // building; bots included, exactly like the count).
  const rosterEntries = Object.entries(view.session?.match.players ?? {});
  const survivorNames = rosterEntries
    .filter(
      ([id]) => !view.deadPlayers.has(id) && !(id === view.selfId && view.player?.dead === true),
    )
    .map(([, info]) => info.name);
  const deadNames = rosterEntries
    .filter(
      ([id]) => view.deadPlayers.has(id) || (id === view.selfId && view.player?.dead === true),
    )
    .map(([, info]) => info.name);
  const teamSize = Object.keys(view.session?.match.players ?? {}).length;
  const minutes = Math.floor(view.contractElapsed / 60);
  const seconds = Math.floor(view.contractElapsed % 60);
  const ghostRating = view.ghostRoster.find(
    (g) => g.id === view.session?.match.ghostId,
  )?.difficulty;

  recordContractNight(view, callbacks, {
    contractId,
    ghostId: view.session?.match.ghostId ?? '',
    ghostName,
    difficulty: view.difficulty,
    objectiveKind: view.objectiveKind,
    outcome,
    paid: view.payout?.shares[view.selfId] ?? 0,
    seconds: view.contractElapsed,
    teamSize,
    survivors,
    place: view.maps.find((m) => m.id === view.mapId)?.name ?? view.mapId,
  });

  // Where the money came from. The report used to show a wallet total and
  // nothing else, so the player had no idea what the night was worth or
  // which part of it they earned.
  view.ui?.showReport(
    buildResultsReport({
      outcome,
      reason,
      money,
      ghostId: view.session?.match.ghostId ?? undefined,
      walletBefore: view.walletBeforePayout,
      ghostName,
      ghostLore,
      ghostRating,
      objectiveKind: view.objectiveKind,
      objective: view.objective,
      difficulty: view.difficulty,
      minutes,
      seconds,
      survivors,
      teamSize,
      survivorNames,
      deadNames,
      readings,
      payout: view.payout,
      selfId: view.selfId,
    }),
  );
}
