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
 * spreadsheet and a record of nights is a journal.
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
 * The record as it is stored.
 */
export interface CareerSnapshot {
  /** The version of the stored shape, so a future change can be read. */
  version: number;
  /** The nights, oldest first. */
  entries: CareerEntry[];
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
 * The storage the record is kept in.
 *
 * Deliberately small: localStorage has this shape, and so does the fake
 * storage the tests use.
 */
export interface CareerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

class CareerImpl implements Career {
  private readonly nights: CareerEntry[] = [];

  record(entry: CareerEntry): boolean {
    // The same night twice is one night. The payout guard uses the same id,
    // so the record and the wallet agree about what was paid for.
    if (this.nights.some((night) => night.contractId === entry.contractId)) {
      return false;
    }
    this.nights.push(entry);
    return true;
  }

  entries(): readonly CareerEntry[] {
    return this.nights.slice().reverse();
  }

  summary(): CareerSummary {
    const earned = this.nights.reduce((sum, night) => sum + night.paid, 0);
    const identified: string[] = [];
    for (const night of this.nights) {
      if (!night.identified) continue;
      if (identified.includes(night.ghostId)) continue;
      identified.push(night.ghostId);
    }
    const met = new Set(this.nights.map((night) => night.ghostId)).size;
    const lengths = this.nights.map((night) => night.seconds);
    return {
      contracts: this.nights.length,
      survived: this.nights.filter((night) => night.outcome === 'win').length,
      lost: this.nights.filter((night) => night.outcome === 'loss').length,
      abandoned: this.nights.filter((night) => night.outcome === 'abort').length,
      earned,
      identified,
      met,
      longest: lengths.length ? Math.max(...lengths) : 0,
      shortest: lengths.length ? Math.min(...lengths) : 0,
    };
  }

  identified(): string[] {
    return this.summary().identified;
  }

  earned(): number {
    return this.summary().earned;
  }

  snapshot(): CareerSnapshot {
    return { version: CAREER_VERSION, entries: this.nights.slice() };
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
 * Write the record to storage.
 */
export function saveCareer(career: Career, storage: CareerStorage): void {
  try {
    storage.setItem(CAREER_STORAGE_KEY, JSON.stringify(career.snapshot()));
  } catch {
    /* storage may be unavailable */
  }
}

/* --------------------------------------------------------------- the voice */

/**
 * "One contract" or "nine contracts".
 */
function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/**
 * How long a night took, in the game's voice.
 */
function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  if (minutes <= 0) return rest + 's';
  return minutes + 'm ' + rest + 's';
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
    return 'Nothing on the record yet. The first night is the one that sets the tone.';
  }
  const nights =
    summary.contracts + ' ' + plural(summary.contracts, 'contract', 'contracts');
  const survived =
    summary.survived +
    ' ' +
    plural(summary.survived, 'night', 'nights') +
    ' ended with the team walking back to the truck';
  const named =
    summary.identified.length +
    ' ' +
    plural(summary.identified.length, 'ghost', 'ghosts') +
    ' named';
  return (
    nights +
    '. ' +
    survived.charAt(0).toUpperCase() +
    survived.slice(1) +
    ', and you have ' +
    named +
    '.'
  );
}

/**
 * One line per contract, newest first.
 *
 * A contract reads as a story rather than a row: what was in the building,
 * whether the team named it, and what the night paid.
 */
export function careerJournal(career: Career): string[] {
  return career.entries().map((night) => {
    const where = night.place ? 'At ' + night.place + ', ' : '';
    const named = night.identified
      ? 'You named the ' + night.ghostName
      : 'The ' + night.ghostName + ' was never named';
    const ending =
      night.outcome === 'win'
        ? night.survivors > 0 && night.survivors < night.teamSize
          ? 'You got out with ' + night.survivors + ' of ' + night.teamSize + '.'
          : 'Everyone got out.'
        : night.outcome === 'abort'
          ? 'You walked out and left it there.'
          : 'The team did not make it out.';
    const money = night.paid > 0 ? '$' + night.paid + '.' : 'It paid nothing.';
    return (
      where +
      named +
      '. ' +
      ending +
      ' ' +
      money +
      ' It took ' +
      duration(night.seconds) +
      '.'
    );
  });
}

/**
 * The journal as HTML, one line per contract.
 *
 * The markup is deliberately plain: a list of sentences, not a table.
 */
export function careerJournalHtml(career: Career): string {
  const lines = careerJournal(career);
  if (lines.length === 0) return '<p>No contracts yet.</p>';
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
    return '<p>You have not named a single ghost yet.</p>';
  }
  return (
    '<p>Named: <b>' +
    escapeHtml(named.join(', ')) +
    '</b>. You have met ' +
    summary.met +
    ' ' +
    plural(summary.met, 'ghost', 'ghosts') +
    ' in total.</p>'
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
