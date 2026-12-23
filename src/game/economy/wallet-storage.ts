/**
 * The wallet's stored form.
 *
 * The wallet is kept between visits, so what is written down and what is
 * read back have to agree about what they mean. This module is that
 * agreement: it reads the stored record into a snapshot the wallet can be
 * restored from, and it writes a wallet down again.
 *
 * A FRESH WALLET IS NOT A LEGACY WALLET.
 * A wallet stored before the game kept a list of the nights it had been paid
 * for cannot prove which nights those were, so the wallet treats it as
 * UNKNOWN: the first night it is shown is recorded and not paid, and paying
 * starts from the next night. A wallet that was never stored at all is not
 * that. It is a player who has never been paid for anything, and it is paid
 * at once.
 *
 * The two used to be the same thing. A player with no saved wallet came back
 * as a legacy wallet, so the first night every new player ever won paid
 * nothing while the report said the night had been paid: the money was
 * awarded by the host, the report showed it, and the wallet refused it. The
 * difference is kept here, in one place, so it cannot come back.
 *
 * Pure: no state, no randomness, no side effects. The storage is handed in,
 * the way the career record takes its storage, so this module never reaches
 * for a browser global by itself.
 */

import type { Economy, EconomySnapshot } from './economy.js';

/**
 * Where the wallet is kept between visits.
 *
 * The one place that knows it, so the key cannot be written down twice
 * under two names.
 */
export const WALLET_STORAGE_KEY = 'umbra.wallet';

/**
 * What a player starts with when the game has never paid them anything.
 *
 * The starting purse of a new investigator.
 */
export const STARTING_MONEY = 250;

/**
 * The storage the wallet is kept in.
 *
 * The shape of localStorage, and nothing more: the wallet does not care
 * where the record lives, only that it can be read and written.
 */
export interface WalletStorage {
  /** The record kept under the wallet's key, or null when there is none. */
  getItem(key: string): string | null;
  /** Write the record down. */
  setItem(key: string, value: string): void;
}

/**
 * The plain form of a wallet, as it is written down.
 *
 * The same fields the wallet keeps, in a shape that survives JSON.
 */
export interface WalletRecord {
  /** The dollars in the purse. */
  money: number;
  /** Tool id -> how many are owned. */
  owned: Record<string, number>;
  /** Tool id -> how many uses of that consumable are left. */
  uses: Record<string, number>;
  /** Tool id -> upgrade level. */
  upgrades: Record<string, number>;
  /** The nights this wallet has been paid for. */
  paidContracts: string[];
  /** The tool ids a kit grant has already handed out. */
  granted: string[];
}

/**
 * A wallet that has never been paid for anything.
 *
 * It carries an empty list of paid nights, which is not the same as no list
 * at all: an empty list proves the wallet has paid for nothing, and a
 * missing list proves nothing at all.
 */
export function freshWalletSnapshot(
  startingMoney: number = STARTING_MONEY,
): EconomySnapshot {
  return {
    money: startingMoney,
    owned: {},
    uses: {},
    upgrades: {},
    paidContracts: [],
    granted: [],
  };
}

/**
 * Read a count map out of a stored record.
 *
 * Anything that is not a number is dropped: a record written by hand, or by
 * an older build, must not put rubbish in the wallet.
 */
function countsFrom(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
    if (typeof count === 'number' && Number.isFinite(count)) out[key] = count;
  }
  return out;
}

/**
 * The wallet as it is read back from storage.
 *
 * A record that cannot be read at all is a wallet that was never written:
 * the player starts fresh and is paid at once. A record that WAS written and
 * carries no list of paid nights is a wallet from before the game kept that
 * list, and the wallet has to treat the first night it is shown as a night
 * it may already have been paid for.
 */
export function readStoredWallet(
  storage: WalletStorage,
  startingMoney: number = STARTING_MONEY,
): EconomySnapshot {
  let raw: string | null = null;
  try {
    raw = storage.getItem(WALLET_STORAGE_KEY);
  } catch {
    // Storage that cannot be read is storage that was never written.
    return freshWalletSnapshot(startingMoney);
  }
  if (raw === null || raw === undefined) {
    // Never stored: a new player, paid from their first night.
    return freshWalletSnapshot(startingMoney);
  }
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return freshWalletSnapshot(startingMoney);
  }
  if (!parsed || typeof parsed !== 'object') return freshWalletSnapshot(startingMoney);
  return {
    money:
      typeof parsed.money === 'number' && Number.isFinite(parsed.money)
        ? parsed.money
        : startingMoney,
    owned: countsFrom(parsed.owned),
    uses: countsFrom(parsed.uses),
    upgrades: countsFrom(parsed.upgrades),
    // Absent in wallets stored before the game kept a list of the nights it
    // had been paid for. Left absent on purpose: the wallet reads the
    // absence as "cannot prove", records the first night it is shown and
    // starts paying from the next one. A list that IS there is an ordinary
    // wallet, and a list that is there and empty is a fresh one.
    paidContracts: Array.isArray(parsed.paidContracts)
      ? parsed.paidContracts.filter((id): id is string => typeof id === 'string')
      : undefined,
    // The same for the grant-once set: absent means the wallet cannot prove
    // what it was given, and the wallet treats everything it owned as
    // already granted.
    granted: Array.isArray(parsed.granted)
      ? parsed.granted.filter((id): id is string => typeof id === 'string')
      : undefined,
  };
}

/**
 * The record to write down for a wallet.
 *
 * The wallet's own state, in the shape that is stored. The list of paid
 * nights goes down with it, so a reload cannot pay the same night twice.
 */
export function walletRecordFrom(economy: Economy): WalletRecord {
  const snapshot = economy.snapshot();
  return {
    money: economy.money,
    owned: { ...snapshot.owned },
    uses: { ...snapshot.uses },
    upgrades: { ...snapshot.upgrades },
    paidContracts: [...economy.paidContractList()],
    granted: [...(snapshot.granted ?? [])],
  };
}

/**
 * Write a wallet down.
 *
 * The record carries the nights already paid for, so a reload in the middle
 * of a night cannot pay it again, and the grant-once set, so a reload cannot
 * hand out a free kit twice. Storage that refuses the write is not an error
 * the player can do anything about: the night is still paid in memory.
 */
export function writeStoredWallet(storage: WalletStorage, economy: Economy): void {
  try {
    storage.setItem(WALLET_STORAGE_KEY, JSON.stringify(walletRecordFrom(economy)));
  } catch {
    /* storage may be unavailable */
  }
}
