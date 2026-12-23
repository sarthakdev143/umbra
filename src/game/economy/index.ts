/**
 * Public economy API. This is the only entry point the rest of the game may import.
 */

export {
  createEconomy,
  publishPayout,
  payoutShare,
  sharePayout,
  TRUCK_KIT,
  USES_PER_CONTAINER,
  usesPerContainer,
} from './economy.js';
export { UPGRADE_CATALOGUE } from './upgrades.js';
export {
  STARTING_MONEY,
  WALLET_STORAGE_KEY,
  freshWalletSnapshot,
  readStoredWallet,
  walletRecordFrom,
  writeStoredWallet,
} from './wallet-storage.js';
export {
  CAREER_MAX_ENTRIES,
  CAREER_STORAGE_KEY,
  CAREER_VERSION,
  careerGhostsHtml,
  careerHeadline,
  careerJournal,
  careerJournalHtml,
  careerTotal,
  createCareer,
  loadCareer,
  saveCareer,
  trimCareerSnapshot,
} from './career.js';

export type {
  Career,
  CareerEntry,
  CareerOutcome,
  CareerSnapshot,
  CareerStorage,
  CareerSummary,
} from './career.js';
export type {
  Economy,
  EconomySnapshot,
  PublishedPayout,
  PayoutShare,
  ShopItem,
  UpgradeDef,
} from './economy.js';
export type { WalletRecord, WalletStorage } from './wallet-storage.js';
