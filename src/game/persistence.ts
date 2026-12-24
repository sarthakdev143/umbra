/**
 * The wallet and career record persistence helpers, moved out of main.ts.
 *
 * The host hands in a view of the state each helper touches (the economy
 * module, the live wallet and career record, the storage they are kept in and
 * the career screen), so this module owns the load/save glue and the career
 * screen assembly and needs nothing back from main.ts.
 *
 * The storage is handed in by the host: this module never reaches for a
 * browser global. The wallet's stored form, including the difference between
 * a fresh wallet and a legacy one, stays in wallet-storage.ts; this only calls
 * it in the right order. The career record stays in career.ts, and a record
 * that cannot be written is still the one in memory.
 */

import type { CareerModel } from '../ui/ui';
import { t } from './text';

/** The storage the wallet and career record are kept in. */
export interface PersistenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The plain-JSON wallet, as loadWallet returns it. */
export interface PersistenceSnapshot {
  money: number;
  owned: Record<string, number>;
  uses?: Record<string, number>;
  upgrades: Record<string, number>;
  paidContracts?: string[];
  granted?: string[];
}

/** The economy module slice the persistence helpers call. */
export interface PersistenceEconomyModule {
  /** The wallet as it is read back from storage. */
  readStoredWallet?(
    storage: PersistenceStorage,
    startingMoney?: number,
  ): PersistenceSnapshot;
  /** Write the wallet down, with the nights it has been paid for. */
  writeStoredWallet?(storage: PersistenceStorage, economy: object): void;
  /** Write the career record down. */
  saveCareer?(career: object, storage: PersistenceStorage): void | boolean;
  /** The career record in the game's own voice. */
  careerHeadline(career: object): string;
  careerJournal(career: object): string[];
  careerGhostsHtml(career: object): string;
  careerTotal(career: object): number;
}

/** The host state and sinks the persistence helpers read or call. */
export interface PersistenceView {
  /** The storage the wallet and career record live in. */
  storage(): PersistenceStorage;
  /** The loaded economy module, when boot found it. */
  economyModule(): PersistenceEconomyModule | null | undefined;
  /** The live wallet, when one is loaded. */
  economy(): object | null | undefined;
  /** The career record, when one is loaded. */
  career(): object | null | undefined;
  /** The interface that draws the career screen. */
  ui(): { showCareer(model: CareerModel): void } | null | undefined;
}

/**
 * The wallet survives a reload, the way it does in the real game.
 *
 * Everything the shop sold is kept, not only the money: a tool that was bought
 * and an upgrade that was paid for are both part of the player's progress and
 * have to come back when the page is reloaded.
 */
export function loadWallet(view: PersistenceView): PersistenceSnapshot {
  const module = view.economyModule();
  // The economy layer owns the stored form of the wallet, and with it the
  // one rule this call used to get wrong: a player with NO saved wallet is
  // a new player and is paid from their first night, while a wallet that
  // was saved before the game kept a list of paid nights cannot prove what
  // it was paid for. The two used to be the same thing here, and the first
  // night every new player ever won paid nothing: the host awarded it, the
  // report showed it, and the wallet refused it as a replay.
  if (module?.readStoredWallet) return module.readStoredWallet(view.storage(), 250);
  // No economy module: the wallet cannot be restored, so it starts fresh.
  return {
    money: 250,
    owned: {},
    uses: {},
    upgrades: {},
    paidContracts: [],
    granted: [],
  };
}

export function saveWallet(view: PersistenceView): void {
  const module = view.economyModule();
  if (!module?.writeStoredWallet) return;
  const economy = view.economy();
  if (!economy) return;
  // The record carries the nights already paid for, so a reload in the
  // middle of a night cannot pay it twice, and the grant-once set, so a
  // reload cannot resurrect a granted tool that was sold. The economy layer
  // writes the record, so what is stored and what is read back cannot drift
  // apart.
  module.writeStoredWallet(view.storage(), economy);
}

/**
 * Write the career record down, the way the wallet is written.
 *
 * A record that cannot be written is still the one in memory: the player
 * keeps their night rather than losing it to a full or blocked store.
 */
export function saveCareerRecord(view: PersistenceView): void {
  const career = view.career();
  if (!career) return;
  const module = view.economyModule();
  if (!module?.saveCareer) return;
  try {
    module.saveCareer(career, view.storage());
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * The career record screen: every night on the record, as the economy
 * module's voice layer writes it.
 *
 * The record is the module's and the screen only lays it out, so main asks
 * the module for the sentences and hands the model over. Without a record
 * there is nothing to show, and the click is a no-op.
 */
export function openCareer(view: PersistenceView): void {
  const career = view.career();
  const mod = view.economyModule();
  if (!career || !mod) return;
  view.ui()?.showCareer({
    title: t('career.title'),
    eyebrow: t('career.eyebrow'),
    headline: mod.careerHeadline(career),
    journal: mod.careerJournal(career),
    ghostsHtml: mod.careerGhostsHtml(career),
    total: mod.careerTotal(career),
  });
}
