/**
 * The end of the night: the award, the wallet, the career record and the
 * results the player reads.
 *
 * The host hands in its state and the two callbacks that persist the wallet
 * and the career record by view on each call, so this module owns the money
 * ordering and the report model assembly without reaching into main.ts.
 */

import type { Difficulty } from '../core/types';
import type { ReportModel } from '../ui/ui';
import { t } from './text';
import { OBJECTIVE_LABELS, type ObjectiveKind } from './match';

/** The payout the host publishes: the whole award, the split and its parts. */
export interface PayoutPayload {
  /** The whole award, before it was split. */
  total: number;
  /** Player id -> the dollars that player takes. */
  shares: Record<string, number>;
  /**
   * The contract the payout belongs to, so a payout left over from an
   * earlier contract is ignored instead of paid twice.
   */
  contractId: string;
  /** Where the award came from, so the results screen can show the parts. */
  breakdown?: {
    base: number;
    difficulty: number;
    objective: number;
    ghost: number;
    survival: number;
  };
}

/** The rules layer's verdict on what the night was worth. */
export interface OutcomeRewardLike {
  breakdown: {
    base: number;
    difficulty: number;
    objective: number;
    ghost: number;
    survival: number;
    total: number;
  };
}

/** The splitter the economy module exposes. */
export interface PayoutPublisher {
  publishPayout?: (
    total: number,
    players: { id: string; alive: boolean }[],
    contractId: string,
    survivalComponent?: number,
  ) => { total: number; shares: Record<string, number>; contractId: string };
}

/** One machine's wallet surface, as the payout apply reads it. */
export interface PayoutWallet {
  readonly money: number;
  applyPayout(payout: PayoutPayload, playerId: string): number;
}

/** The host state the payout apply reads and writes. */
export interface PayoutApplyView {
  economy: PayoutWallet | null | undefined;
  selfId: string;
  paidContractId: string | null;
  payout: PayoutPayload | null;
  walletBeforePayout: number | null;
  ui: { toast(text: string): void } | null | undefined;
}

/** The host callbacks the payout apply invokes. */
export interface PayoutCallbacks {
  saveWallet(): void;
}

/**
 * Turn the rules layer's reward into the split the host publishes.
 *
 * The rules layer owns the money and decides what the night was worth; this
 * only splits that award per investigator and packs the breakdown the report
 * reads. No award, no payout: a build missing the rules value or the economy
 * has no honest number to pay, and a made-up one is worse than none.
 */
export function buildPayoutFromReward(input: {
  reward: OutcomeRewardLike | null | undefined;
  players: { id: string; alive: boolean }[];
  contractId: string;
  economy: PayoutPublisher | null | undefined;
  outcome: 'win' | 'loss' | 'abort';
}): PayoutPayload | null {
  const { reward, players, contractId, economy, outcome } = input;
  if (!reward || !economy?.publishPayout) {
    console.error('[main] no payout: rules or economy unavailable', outcome);
    return null;
  }
  const breakdown = reward.breakdown;
  // Per investigator, not a pot: every living player takes the whole
  // breakdown; a dead player loses only the survival component.
  const split = economy.publishPayout(
    breakdown.total,
    players.map((p) => ({ id: p.id, alive: p.alive })),
    contractId,
    breakdown.survival,
  );
  return {
    total: split.total,
    shares: split.shares,
    contractId,
    breakdown: {
      base: breakdown.base,
      difficulty: breakdown.difficulty,
      objective: breakdown.objective,
      ghost: breakdown.ghost,
      survival: breakdown.survival,
    },
  };
}

/** The rules slice the payout build asks for the award. */
export interface PayoutBuildRules {
  contractOutcomeReward(
    outcome: 'win' | 'loss' | 'abort',
    difficulty: string,
    objective: string,
    ghostDifficulty: number,
    playersAlive: number,
  ): (OutcomeRewardLike & { readonly paid: boolean }) | null | undefined;
}

/** The host state the payout build reads. G satisfies this. */
export interface PayoutBuildView {
  /** The room roster and the ghost the night is about. */
  session:
    | {
        match: {
          players: Record<string, { readonly id?: string; readonly isBot?: boolean }>;
          ghostId?: string | null;
        };
      }
    | null
    | undefined;
  /** The investigators the host has seen die this night. */
  deadPlayers: ReadonlySet<string>;
  /** This machine's id. */
  selfId: string;
  /** The local player body, when there is one. */
  player: { readonly dead?: boolean } | null | undefined;
  /** The whole roster, for the ghost's own rating. */
  ghostRoster: readonly { readonly id: string; readonly difficulty: number }[];
  /** The tier rules module. */
  rulesModule: PayoutBuildRules | null | undefined;
  /** The difficulty the night is played on. */
  difficulty: Difficulty;
  /** The objective the night was about. */
  objectiveKind: ObjectiveKind;
  /** The economy module that splits the award. */
  economyModule: PayoutPublisher | null | undefined;
}

/** The investigators and the survival count the payout build asks for. */
export interface PayoutBuildCallbacks {
  /** The people in the room and whether they were still standing. */
  investigators(): { id: string; alive: boolean }[];
  /** How many investigators were still standing, the AI ones included. */
  survivors(): number;
}

/**
 * The people in the room, and whether they were still standing.
 *
 * The AI investigators are the game's stand-ins, not people: they count for
 * the survival bonus, but they take no share of the money, because there is
 * no wallet behind them and their cut would simply vanish.
 *
 * The host is the only machine that hears every death, so it is the only one
 * that can say who survived, and the award is split by that.
 */
export function investigators(view: PayoutBuildView): { id: string; alive: boolean }[] {
  const roster = view.session?.match.players ?? {};
  const out: { id: string; alive: boolean }[] = [];
  for (const [id, info] of Object.entries(roster)) {
    if (info?.isBot) continue;
    const dead =
      view.deadPlayers.has(id) || (id === view.selfId && view.player?.dead === true);
    out.push({ id, alive: !dead });
  }
  // The machine playing is always part of the team, even before the lobby
  // has said so.
  if (!out.some((p) => p.id === view.selfId)) {
    out.push({ id: view.selfId, alive: view.player?.dead !== true });
  }
  return out;
}

/**
 * How many investigators were still standing, the AI ones included.
 *
 * The survival bonus is about the team that came out of the building, so the
 * AI investigators count towards it even though they take no money.
 */
export function survivorsCount(view: PayoutBuildView): number {
  const roster = view.session?.match.players ?? {};
  let alive = 0;
  for (const id of Object.keys(roster)) {
    const dead =
      view.deadPlayers.has(id) || (id === view.selfId && view.player?.dead === true);
    if (!dead) alive++;
  }
  return alive;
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
export function buildPayout(
  view: PayoutBuildView,
  callbacks: PayoutBuildCallbacks,
  outcome: 'win' | 'loss' | 'abort',
  contractId: string,
): PayoutPayload | null {
  const ghostDef = view.ghostRoster.find((g) => g.id === view.session?.match.ghostId);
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
  // The split and the breakdown are assembled here.
  return buildPayoutFromReward({
    reward,
    players,
    contractId,
    economy: view.economyModule,
    outcome,
  });
}

/**
 * Take this machine's share of the contract's money.
 *
 * The wallet is personal, so every machine credits itself and nobody else.
 * The wallet is also the only authority on whether a night has been paid: it
 * remembers the contracts it has paid, so a payout that arrives again — the
 * state is published again and again — is paid once.
 *
 * The application used to keep its own list of paid contracts on top of the
 * wallet's. That was two authorities and one of them wrong: it compared the
 * contract ids as they came, so every payout that carried no id collapsed
 * onto the empty string and every night after the first was dropped here,
 * before the wallet ever saw it.
 *
 * Order matters: the contract-id guard, the wallet-before capture before the
 * credit, the credit, the wallet write even on refusal, then the toast.
 */
export function applyPayout(
  view: PayoutApplyView,
  callbacks: PayoutCallbacks,
  payout: PayoutPayload,
): void {
  if (!view.economy) return;
  if (view.paidContractId === payout.contractId) return;
  view.paidContractId = payout.contractId;
  // Every machine keeps the payout it was handed, so every results screen
  // shows the same award and the same share. The client used to show
  // neither: it had no payout of its own, so its report said how much was
  // in the wallet and nothing about what the contract paid.
  view.payout = payout;
  // The wallet before this night's money lands, for the report's
  // before→after line. Captured once, before applyPayout credits it.
  view.walletBeforePayout ??= view.economy.money;
  const share = view.economy.applyPayout(payout, view.selfId);
  // The wallet is written down whether the night was paid or refused. A
  // refusal is still a night the wallet has been shown, and the guard that
  // stops the same night being paid a second time has to survive a reload:
  // a wallet that recorded the night and did not persist it would pay it
  // again after the page came back.
  callbacks.saveWallet();
  if (share <= 0) return;
  view.ui?.toast(t('toast.contractPaid', { amount: share }));
}

/** One night, as it goes on the career record. */
export interface CareerNight {
  contractId: string;
  ghostId: string;
  ghostName: string;
  difficulty: Difficulty;
  objectiveKind: string;
  outcome: 'win' | 'loss' | 'abort';
  paid: number;
  seconds: number;
  teamSize: number;
  survivors: number;
  place: string;
}

/** The host state the career record reads. */
export interface CareerRecordView {
  career: {
    record(entry: {
      contractId: string;
      ghostId: string;
      ghostName: string;
      difficulty: Difficulty;
      objective: string;
      outcome: 'win' | 'loss' | 'abort';
      paid: number;
      seconds: number;
      identified: boolean;
      teamSize: number;
      survivors: number;
      place?: string;
    }): boolean;
  } | null;
}

/** The host callback that writes the career record down. */
export interface CareerCallbacks {
  saveCareer(): void;
}

/**
 * The night goes on the career record, whatever its ending: a lost night is
 * still a night played, and the record dedupes on the contract id, so a
 * finishMatch that runs twice (or a payout that arrives twice) cannot write
 * the same night twice. The record is written down after the night is put
 * on it, even when the record already had that night.
 */
export function recordContractNight(
  view: CareerRecordView,
  callbacks: CareerCallbacks,
  night: CareerNight,
): void {
  if (!view.career) return;
  view.career.record({
    contractId: night.contractId,
    ghostId: night.ghostId,
    ghostName: night.ghostName,
    difficulty: night.difficulty,
    objective: night.objectiveKind,
    outcome: night.outcome,
    paid: night.paid,
    seconds: night.seconds,
    // An identify contract is won only by naming the ghost, so the night a
    // machine was in says whether it was named without reading the sentence
    // the report happens to lead with.
    identified: night.outcome === 'win' && night.objectiveKind === 'identify',
    teamSize: night.teamSize,
    survivors: night.survivors,
    place: night.place,
  });
  callbacks.saveCareer();
}

/** Everything the results screen reads, gathered by the host. */
export interface ResultsReportInput {
  outcome: 'win' | 'loss' | 'abort';
  reason: string;
  money: number;
  ghostId: string | undefined;
  walletBefore: number | null;
  ghostName: string;
  ghostLore: string;
  ghostRating: number | undefined;
  objectiveKind: ObjectiveKind;
  objective: string;
  difficulty: Difficulty;
  minutes: number;
  seconds: number;
  survivors: number;
  teamSize: number;
  survivorNames: string[];
  deadNames: string[];
  readings: { name: string; who: string; unreliable: boolean }[];
  payout: PayoutPayload | null;
  selfId: string;
}

/**
 * The report the player reads after the night: what the ghost was, what the
 * team found, what it cost, and how long it took. It used to print the
 * ghost's id in lower case and nothing else.
 */
export function buildResultsReport(input: ResultsReportInput): ReportModel {
  const {
    outcome,
    reason,
    money,
    ghostId,
    walletBefore,
    ghostName,
    ghostLore,
    ghostRating,
    objectiveKind,
    objective,
    difficulty,
    minutes,
    seconds,
    survivors,
    teamSize,
    survivorNames,
    deadNames,
    readings,
    payout,
    selfId,
  } = input;
  const title =
    outcome === 'win'
      ? t('results.title.win')
      : outcome === 'abort'
        ? t('results.title.abort')
        : t('results.title.loss');
  const tier = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
  const parts = payout?.breakdown;
  return {
    title,
    eyebrow: outcome === 'win' ? t('results.eyebrow.win') : t('results.eyebrow.loss'),
    lead: reason,
    outcome,
    verdict:
      outcome === 'win'
        ? t('results.verdict.win')
        : outcome === 'abort'
          ? t('results.verdict.abort')
          : t('results.verdict.loss'),
    ghostId,
    walletBefore: walletBefore ?? undefined,
    survivors: survivorNames,
    dead: deadNames,
    facts: [
      { label: t('results.fact.ghost'), value: ghostName },
      {
        label: t('results.fact.objective'),
        value: OBJECTIVE_LABELS[objectiveKind] ?? objective,
      },
      { label: t('results.fact.difficulty'), value: tier },
      {
        label: t('results.fact.time'),
        value: t('results.fact.timeValue', { minutes, seconds }),
      },
      {
        label: t('results.fact.survivors'),
        value: t('results.fact.survivorsValue', { survivors, team: teamSize }),
      },
      {
        label: t('results.fact.wallet'),
        value: t('results.fact.moneyValue', { amount: money }),
      },
      // A night that paid nothing says so, rather than leaving the player to
      // wonder whether the contract was worth anything.
      ...(payout
        ? []
        : [{ label: t('results.fact.payout'), value: t('results.payout.nothing') }]),
    ],
    payout: parts
      ? [
          {
            label: t('results.payout.baseAward'),
            value: t('results.fact.moneyValue', { amount: parts.base }),
          },
          {
            label: t('results.payout.difficultyAward'),
            // A difficulty the night makes harder can owe money back.
            value:
              parts.difficulty < 0
                ? t('results.fact.moneyNegative', { amount: -parts.difficulty })
                : t('results.fact.moneyValue', { amount: parts.difficulty }),
          },
          {
            label: t('results.payout.objectiveAward'),
            value: t('results.fact.moneyValue', { amount: parts.objective }),
          },
          {
            label:
              t('results.payout.ghostRating') +
              (ghostRating ? ' (' + ghostRating + '/5)' : ''),
            value: t('results.fact.moneyValue', { amount: parts.ghost }),
          },
          {
            label: t('results.payout.survivorAward'),
            value: t('results.fact.moneyValue', { amount: parts.survival }),
          },
        ]
      : undefined,
    // What the ghost was, in a line the player reads at the end of the
    // night. The lore is shown only now: before the contract is over it
    // would tell the team which ghost is in the building.
    note: ghostLore || undefined,
    // The breakdown rows above are one living investigator's award, so
    // Total is their sum; Your share below is what this player actually
    // took (a dead player took it without the survival component).
    total: payout
      ? {
          label: t('results.payout.total'),
          value: t('results.fact.moneyValue', {
            amount: parts
              ? parts.base +
                parts.difficulty +
                parts.objective +
                parts.ghost +
                parts.survival
              : payout.total,
          }),
        }
      : undefined,
    share: payout
      ? {
          label: t('results.payout.yourShare'),
          value: t('results.fact.moneyValue', {
            amount: payout.shares[selfId] ?? 0,
          }),
        }
      : null,
    evidence: readings,
    evidenceEmpty: t('results.evidence.empty'),
  };
}
