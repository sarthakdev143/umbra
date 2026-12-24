/**
 * The career record: what the player has done so far.
 *
 * The wallet says how much money there is. It does not say what the money was
 * for. A player who comes back tomorrow wants to know which ghosts they have
 * named, how many contracts they have survived and what the nights paid, so
 * this is the record of those nights.
 *
 * It is written down and read back, not tallied: the headline and the journal
 * are sentences in the game's own voice, because a table of numbers is a
 * spreadsheet and a record of nights is a journal. The sentences themselves
 * live in the text layer (src/game/text/career.ts), and the numbers are put
 * into them here, so the wording can be translated without the counting
 * being touched.
 *
 * PERSISTENCE
 * The record is plain JSON under CAREER_STORAGE_KEY, so it survives a reload
 * exactly like the wallet does. The storage is passed in as a small interface
 * rather than reached for globally, so the record can be written and read
 * back in a test without a browser.
 *
 * DETERMINISM
 * Nothing here reads a clock. The nights are ordered as they were recorded,
 * and the time each one took is a number the caller supplies.
 */

import type { Difficulty } from '../../core/types.js';
import { t } from '../text/index.js';

/** How a night ended. */
export type CareerOutcome = 'win' | 'loss' | 'abort';

/**
 * One contract in the record.
 */
export interface CareerEntry {
  /** The id of the contract: the same id the payout guard uses. */
  contractId: string;
  /** The ghost that was in the building. */
  ghostId: string;
  /** The ghost's name, as the player knows it. */
  ghostName: string;
  /** The tier the night was played on. */
  difficulty: Difficulty;
  /** The objective the lobby offered. */
  objective: string;
  /** How the night ended. */
  outcome: CareerOutcome;
  /** What the wallet took for the night. */
  paid: number;
  /** How long the night took, in seconds. */
  seconds: number;
  /** True when the team named the ghost before the night ended. */
  identified: boolean;
  /** How many investigators were in the building. */
  teamSize: number;
  /** How many of them walked back out. */
  survivors: number;
  /** Where the contract was taken, e.g. the map's name. */
  place?: string;
}

/**
 * What the record adds up to.
 */
export interface CareerSummary {
  /** How many contracts the player has taken. */
  contracts: number;
  /** How many ended with the team walking back out. */
  survived: number;
  /** How many ended with the team caught. */
  lost: number;
  /** How many were abandoned. */
  abandoned: number;
  /** How much money the nights have paid, in total. */
  earned: number;
  /** The ids of the ghosts the player has named. */
  identified: string[];
  /** How many different ghosts the player has met. */
  met: number;
  /** The longest night, in seconds. */
  longest: number;
  /** The shortest night, in seconds. */
  shortest: number;
}

/**
 * Lifetime totals, persisted beside the retained entries so summary()
 * stays true-total after the retention cap trims old nights (wave 74).
 * Absent in pre-counter snapshots: restore derives them from the full
 * deduped entry list before trimming, freezing the totals at migration.
 */
export interface CareerLifetime {
  contracts: number;
  survived: number;
  lost: number;
  abandoned: number;
  earned: number;
  identified: string[];
  metGhosts: string[];
  longest: number;
  shortest: number;
}

/**
 * The record as it is stored.
 */
export interface CareerSnapshot {
  /** The version of the stored shape, so a future change can be read. */
  version: number;
  /** The nights, oldest first. */
  entries: CareerEntry[];
  /** Lifetime totals; absent in pre-counter snapshots (see CareerLifetime). */
  lifetime?: CareerLifetime;
}

/**
 * The career record.
 */
export interface Career {
  /**
   * Add a night to the record.
   *
   * Returns false when the night is already on the record: a contract that is
   * played twice is one night, not two.
   */
  record(entry: CareerEntry): boolean;
  /** The nights, newest first. */
  entries(): readonly CareerEntry[];
  /** What the record adds up to. */
  summary(): CareerSummary;
  /** The ghosts the player has named, in the order they were named. */
  identified(): string[];
  /** The money the nights have paid, in total. */
  earned(): number;
  /** The record as it is stored. */
  snapshot(): CareerSnapshot;
  /** Read a stored record back in. */
  restore(snapshot: CareerSnapshot): void;
}

/** The key the record is stored under. */
export const CAREER_STORAGE_KEY = 'umbra.career';

/** The version of the stored shape. */
export const CAREER_VERSION = 1;

/**
 * How many nights the record keeps, newest first-class: older nights are
 * dropped oldest-first at record and at restore. Uncapped, entries grow
 * ~259 chars a night and would eventually fill the origin's localStorage
 * quota (~5 MiB shared with the wallet), where saveWallet's swallowed
 * setItem throws would silently stop ALL persistence - money, granted
 * set and the payout guard included. 1000 entries is ~3 years of nightly
 * play and ~10% of quota; nothing a player can perceive is lost.
 */
export const CAREER_MAX_ENTRIES = 1000;

/**
 * The storage the record is kept in.
 *
 * Deliberately small: localStorage has this shape, and so does the fake
 * storage the tests use.
 */
export interface CareerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function emptyLifetime(): CareerLifetime {
  return {
    contracts: 0,
    survived: 0,
    lost: 0,
    abandoned: 0,
    earned: 0,
    identified: [],
    metGhosts: [],
    longest: 0,
    shortest: 0,
  };
}

function accumulateLifetime(lifetime: CareerLifetime, entry: CareerEntry): void {
  lifetime.contracts += 1;
  if (entry.outcome === 'win') lifetime.survived += 1;
  else if (entry.outcome === 'loss') lifetime.lost += 1;
  else if (entry.outcome === 'abort') lifetime.abandoned += 1;
  lifetime.earned += entry.paid;
  if (entry.identified && !lifetime.identified.includes(entry.ghostId)) {
    lifetime.identified.push(entry.ghostId);
  }
  if (!lifetime.metGhosts.includes(entry.ghostId)) {
    lifetime.metGhosts.push(entry.ghostId);
  }
  lifetime.longest = Math.max(lifetime.longest, entry.seconds);
  lifetime.shortest =
    lifetime.contracts === 1
      ? entry.seconds
      : Math.min(lifetime.shortest, entry.seconds);
}

function sanitiseLifetime(raw: CareerLifetime | undefined): CareerLifetime {
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  const ids = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return {
    contracts: num(raw?.contracts),
    survived: num(raw?.survived),
    lost: num(raw?.lost),
    abandoned: num(raw?.abandoned),
    earned: num(raw?.earned),
    identified: ids(raw?.identified),
    metGhosts: ids(raw?.metGhosts),
    longest: num(raw?.longest),
    shortest: num(raw?.shortest),
  };
}

class CareerImpl implements Career {
  private readonly nights: CareerEntry[] = [];
  private lifetime: CareerLifetime = emptyLifetime();

  record(entry: CareerEntry): boolean {
    // The same night twice is one night. The payout guard uses the same id,
    // so the record and the wallet agree about what was paid for.
    if (this.nights.some((night) => night.contractId === entry.contractId)) {
      return false;
    }
    this.nights.push(entry);
    accumulateLifetime(this.lifetime, entry);
    if (this.nights.length > CAREER_MAX_ENTRIES) {
      this.nights.splice(0, this.nights.length - CAREER_MAX_ENTRIES);
    }
    return true;
  }

  entries(): readonly CareerEntry[] {
    return this.nights.slice().reverse();
  }

  summary(): CareerSummary {
    // Lifetime totals, not the retained window: the headline and the
    // ghosts line promise career totals ("in total"), and the counters
    // survive the entry trim that bounds storage.
    return {
      contracts: this.lifetime.contracts,
      survived: this.lifetime.survived,
      lost: this.lifetime.lost,
      abandoned: this.lifetime.abandoned,
      earned: this.lifetime.earned,
      identified: this.lifetime.identified.slice(),
      met: this.lifetime.metGhosts.length,
      longest: this.lifetime.longest,
      shortest: this.lifetime.shortest,
    };
  }

  identified(): string[] {
    return this.summary().identified;
  }

  earned(): number {
    return this.summary().earned;
  }

  snapshot(): CareerSnapshot {
    return {
      version: CAREER_VERSION,
      entries: this.nights.slice(),
      lifetime: {
        ...this.lifetime,
        identified: this.lifetime.identified.slice(),
        metGhosts: this.lifetime.metGhosts.slice(),
      },
    };
  }

  restore(snapshot: CareerSnapshot): void {
    this.nights.length = 0;
    const entries = Array.isArray(snapshot?.entries) ? snapshot.entries : [];
    for (const entry of entries) {
      if (!entry || typeof entry.contractId !== 'string') continue;
      if (this.nights.some((night) => night.contractId === entry.contractId)) {
        continue;
      }
      this.nights.push(entry);
    }
    // Lifetime counters: persisted totals if present, else derived from
    // the full deduped list BEFORE the trim below freezes them at
    // migration - a pre-counter save keeps true totals forever after.
    if (snapshot.lifetime) {
      this.lifetime = sanitiseLifetime(snapshot.lifetime);
    } else {
      this.lifetime = emptyLifetime();
      for (const entry of this.nights) accumulateLifetime(this.lifetime, entry);
    }
    // A legacy oversized snapshot trims on load, newest kept.
    if (this.nights.length > CAREER_MAX_ENTRIES) {
      this.nights.splice(0, this.nights.length - CAREER_MAX_ENTRIES);
    }
  }
}

/**
 * A player's career record.
 */
export function createCareer(): Career {
  return new CareerImpl();
}

/**
 * Read the record back from storage.
 *
 * A record that cannot be read is an empty record: the player gets a fresh
 * page rather than a broken one.
 */
export function loadCareer(storage: CareerStorage): Career {
  const career = createCareer();
  try {
    const raw = storage.getItem(CAREER_STORAGE_KEY);
    if (!raw) return career;
    const parsed = JSON.parse(raw) as Partial<CareerSnapshot>;
    if (!parsed || typeof parsed !== 'object') return career;
    career.restore({ version: CAREER_VERSION, entries: parsed.entries ?? [] });
  } catch {
    /* a record that cannot be read is a record that starts empty */
  }
  return career;
}

/**
 * Write the record to storage. Returns true on success, false when the
 * write failed for ANY reason - callers distinguish nothing, so a retry
 * with a trimmed payload (trimCareerSnapshot) is safe on transient
 * errors too. The failure is signalled, never swallowed silently: a
 * quota-full store that fails invisibly would stop persistence while
 * play continues in memory.
 */
export function saveCareer(career: Career, storage: CareerStorage): boolean {
  try {
    storage.setItem(CAREER_STORAGE_KEY, JSON.stringify(career.snapshot()));
    return true;
  } catch {
    return false;
  }
}

/**
 * A snapshot trimmed to its newest `keepNewest` entries, for retrying a
 * failed save with a smaller payload. Pure: mirrors restore()'s dedupe
 * (first occurrence of a contractId wins) and cap semantics, so a
 * trimmed-then-restored record equals the original trimmed the same way.
 */
export function trimCareerSnapshot(
  snapshot: CareerSnapshot,
  keepNewest: number,
): CareerSnapshot {
  const keep = Math.max(0, Math.floor(keepNewest));
  const seen = new Set<string>();
  const deduped: CareerEntry[] = [];
  for (const entry of snapshot.entries ?? []) {
    if (!entry || typeof entry.contractId !== 'string') continue;
    if (seen.has(entry.contractId)) continue;
    seen.add(entry.contractId);
    deduped.push(entry);
  }
  return {
    version: CAREER_VERSION,
    entries: keep === 0 ? [] : deduped.slice(-keep),
  };
}

/* --------------------------------------------------------------- the voice */

/**
 * "One contract" or "nine contracts".
 *
 * The words are the text layer's: the code only says which of the two it
 * wants, and the language says what a contract is called.
 */
function pluralWord(count: number, kind: 'contract' | 'night' | 'ghost'): string {
  if (kind === 'contract') {
    return count === 1
      ? t('career.count.contract.one')
      : t('career.count.contract.many');
  }
  if (kind === 'night') {
    return count === 1 ? t('career.count.night.one') : t('career.count.night.many');
  }
  return count === 1 ? t('career.count.ghost.one') : t('career.count.ghost.many');
}

/**
 * How long a night took, in the game's voice.
 *
 * The minutes and the seconds are numbers; the way they are written down
 * belongs to the text layer.
 */
function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  if (minutes <= 0) return t('career.duration.secondsOnly', { seconds: rest });
  return t('career.duration.minutesSeconds', { minutes, seconds: rest });
}

/**
 * The line the record opens with.
 *
 * This is the sentence the player reads first: it says how many nights there
 * have been, how many ended with everybody walking back, and how much they
 * are worth together.
 */
export function careerHeadline(career: Career): string {
  const summary = career.summary();
  if (summary.contracts === 0) {
    return t('career.headline.empty');
  }
  // The whole line is one sentence in the text layer: the code counts and
  // hands the numbers over, and the layer says it.
  return t('career.headline.nights', {
    contracts: summary.contracts,
    contractWord: pluralWord(summary.contracts, 'contract'),
    survived: summary.survived,
    nightWord: pluralWord(summary.survived, 'night'),
    named: summary.identified.length,
    ghostWord: pluralWord(summary.identified.length, 'ghost'),
  });
}

/**
 * One line per contract, newest first.
 *
 * A contract reads as a story rather than a row: what was in the building,
 * whether the team named it, and what the night paid.
 */
export function careerJournal(career: Career): string[] {
  return career.entries().map((night) => {
    const where = night.place ? t('career.journal.place', { place: night.place }) : '';
    const named = night.identified
      ? t('career.journal.named', { ghost: night.ghostName })
      : t('career.journal.neverNamed', { ghost: night.ghostName });
    const ending =
      night.outcome === 'win'
        ? night.survivors > 0 && night.survivors < night.teamSize
          ? t('career.journal.ending.someOut', {
              survivors: night.survivors,
              team: night.teamSize,
            })
          : t('career.journal.ending.allOut')
        : night.outcome === 'abort'
          ? t('career.journal.ending.abandoned')
          : t('career.journal.ending.lost');
    const money =
      night.paid > 0
        ? t('career.journal.money.paid', { amount: night.paid })
        : t('career.journal.money.nothing');
    return t('career.journal.line', {
      where,
      named,
      ending,
      money,
      duration: duration(night.seconds),
    });
  });
}

/**
 * The journal as HTML, one line per contract.
 *
 * The markup is deliberately plain: a list of sentences, not a table.
 */
export function careerJournalHtml(career: Career): string {
  const lines = careerJournal(career);
  if (lines.length === 0) return '<p>' + escapeHtml(t('career.html.empty')) + '</p>';
  return (
    '<ul>' + lines.map((line) => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>'
  );
}

/**
 * The ghosts the player has named, and the ones still getting past them.
 */
export function careerGhostsHtml(career: Career): string {
  const summary = career.summary();
  const named = career
    .entries()
    .filter((night) => night.identified)
    .map((night) => night.ghostName)
    .filter((name, index, all) => all.indexOf(name) === index);
  if (named.length === 0) {
    return '<p>' + escapeHtml(t('career.ghosts.empty')) + '</p>';
  }
  // The names go in as one list: they are the only thing in this line that
  // is not a word, so the sentence around them belongs to the layer.
  const names = '<b>' + escapeHtml(named.join(', ')) + '</b>';
  return (
    '<p>' +
    t('career.ghosts.line', {
      names,
      count: summary.met,
      ghostWord: pluralWord(summary.met, 'ghost'),
    }) +
    '</p>'
  );
}

/**
 * The money the nights have paid.
 */
export function careerTotal(career: Career): number {
  return career.earned();
}

/**
 * Escapes the few characters that would break the markup.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
