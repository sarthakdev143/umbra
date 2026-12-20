/**
 * The career record, and the money that goes with it.
 *
 * The wallet says how much money there is. It does not say what the money was
 * for, and it does not remember the nights. This measures the record the
 * player reads instead: the contracts they have played, the ghosts they have
 * named, and the payout of every kind of night - including the nights that
 * paid nothing.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-career.ts
 */

import {
  CAREER_MAX_ENTRIES,
  CAREER_STORAGE_KEY,
  trimCareerSnapshot,
  careerGhostsHtml,
  careerHeadline,
  careerJournal,
  careerJournalHtml,
  careerTotal,
  createCareer,
  loadCareer,
  saveCareer,
} from '../src/game/economy/index.js';
import type { CareerEntry, CareerStorage } from '../src/game/economy/index.js';
import { contractOutcomeReward, contractReward } from '../src/game/rules/index.js';
import { createEconomy, publishPayout } from '../src/game/economy/economy.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

/* -------------------------------------------------------------- the storage */

/**
 * A storage that keeps what it is given.
 *
 * localStorage has this shape, and so does this: the record is written and
 * read back without a browser.
 */
class MemoryStorage implements CareerStorage {
  private readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/* ----------------------------------------------------------------- a night */

/** A night that went well. */
function goodNight(overrides: Partial<CareerEntry> = {}): CareerEntry {
  return {
    contractId: 'night-1',
    ghostId: 'demon',
    ghostName: 'Demon',
    difficulty: 'medium',
    objective: 'identify',
    outcome: 'win',
    paid: 150,
    seconds: 420,
    identified: true,
    teamSize: 4,
    survivors: 4,
    place: 'Browns Point',
    ...overrides,
  };
}

/* --------------------------------------------------------------- the record */

console.log('\nTHE RECORD');
const career = createCareer();
check('a new record is empty', career.entries().length === 0 && career.earned() === 0);
check(
  'a night is written down',
  career.record(goodNight()) === true && career.entries().length === 1,
);
check(
  'the same night twice is one night',
  career.record(goodNight()) === false && career.entries().length === 1,
  career.entries().length + ' nights on the record',
);
check(
  'the money the nights have paid is on the record',
  career.earned() === 150,
  '$' + career.earned(),
);
check(
  'the ghost the team named is on the record',
  career.identified().length === 1 && career.identified()[0] === 'demon',
  career.identified().join(', '),
);
career.record(
  goodNight({
    contractId: 'night-2',
    ghostId: 'jinn',
    ghostName: 'Jinn',
    outcome: 'loss',
    paid: 0,
    identified: false,
    survivors: 0,
    seconds: 180,
  }),
);
const summary = career.summary();
check(
  'the record counts the nights, the survivors and the money',
  summary.contracts === 2 &&
    summary.survived === 1 &&
    summary.lost === 1 &&
    summary.earned === 150 &&
    summary.met === 2,
  summary.contracts + ' nights, ' + summary.survived + ' survived, $' + summary.earned,
);
check(
  'a night the team did not name does not count as a ghost named',
  summary.identified.length === 1,
  summary.identified.join(', '),
);

console.log('\nTHE RELOAD');
const storage = new MemoryStorage();
saveCareer(career, storage);
check(
  'the record is written under its own key',
  storage.getItem(CAREER_STORAGE_KEY) !== null,
  CAREER_STORAGE_KEY,
);
const reloaded = loadCareer(storage);
check(
  'the record survives a reload',
  reloaded.entries().length === 2 &&
    reloaded.earned() === 150 &&
    reloaded.identified().length === 1,
  reloaded.entries().length + ' nights after the reload',
);
check(
  'the nights come back in the order they were played',
  reloaded.entries()[0].contractId === 'night-2',
  reloaded.entries()[0].contractId + ' is the newest',
);
const broken = new MemoryStorage();
broken.setItem(CAREER_STORAGE_KEY, '{not json at all');
const recovered = loadCareer(broken);
check(
  'a record that cannot be read is an empty record, not a broken one',
  recovered.entries().length === 0,
);

console.log('\nTHE VOICE');
const headline = careerHeadline(career);
check(
  'the record opens with a sentence',
  headline.length > 20 && headline.endsWith('.'),
  headline,
);
check('the record is not a table', !headline.includes('|') && !headline.includes('\t'));
const journal = careerJournal(career);
check(
  'every night reads as a sentence',
  journal.length === 2 &&
    journal.every(
      (line) => line.length > 20 && line.endsWith('.') && line.includes(' '),
    ),
  journal[0],
);
check(
  'a night that paid nothing says so',
  journal.some((line) => line.includes('paid nothing')),
  journal[1],
);
check(
  'a night the team lost says so',
  journal.some((line) => line.includes('did not make it out')),
);
const html = careerJournalHtml(career);
check(
  'the journal is a list of sentences in the markup',
  html.startsWith('<ul>') && html.endsWith('</ul>') && html.includes('<li>'),
);
check(
  'the ghosts the player has named are listed in their own words',
  careerGhostsHtml(career).includes('Demon') &&
    careerGhostsHtml(career).includes('Jinn') === false,
  careerGhostsHtml(career).replace(/<[^>]+>/g, ''),
);
check(
  'the record says what the nights are worth',
  careerTotal(career) === 150,
  '$' + careerTotal(career),
);

/* --------------------------------------------------------------- the payout */

console.log('\nTHE PAYOUT');
const abandoned = contractOutcomeReward('abort', 'medium', 'identify', 3, 0);
const lost = contractOutcomeReward('loss', 'medium', 'identify', 3, 0);
const won = contractOutcomeReward('win', 'medium', 'identify', 3, 4);
check(
  'a contract that was abandoned pays nothing',
  abandoned.total === 0 && abandoned.paid === false,
  abandoned.statement,
);
check(
  'a contract that was lost pays nothing',
  lost.total === 0 && lost.paid === false,
  lost.statement,
);
check(
  'a contract that was won is paid in full',
  won.paid === true &&
    won.total === contractReward('medium', 'identify', 3, true, 4).total,
  '$' + won.total,
);
const parts =
  won.breakdown.base +
  won.breakdown.difficulty +
  won.breakdown.objective +
  won.breakdown.ghost +
  won.breakdown.survival;
check(
  'the parts of the award add up to the total',
  parts === won.total,
  parts + ' against ' + won.total,
);
const deadTeam = contractOutcomeReward('win', 'medium', 'identify', 3, 0);
check(
  'the breakdown is per investigator: survivor count does not scale it',
  deadTeam.breakdown.survival === won.breakdown.survival &&
    deadTeam.total === won.total,
  'survival $' + deadTeam.breakdown.survival + ' at 0 survivors standing, as at ' + 4,
);
const shy = contractOutcomeReward('win', 'medium', 'identify', 1, 4);
const nightmare = contractOutcomeReward('win', 'medium', 'identify', 5, 4);
check(
  'a harder ghost is paid more',
  nightmare.total > shy.total,
  '$' + shy.total + ' against $' + nightmare.total,
);
const easyNight = contractOutcomeReward('win', 'easy', 'identify', 3, 4);
const challengeNight = contractOutcomeReward('win', 'challenge', 'identify', 3, 4);
check(
  'a harder tier is paid more',
  challengeNight.total > easyNight.total,
  '$' + easyNight.total + ' against $' + challengeNight.total,
);

console.log('\nTHE REPORT AND THE WALLET');
const team = [
  { id: 'a', alive: true },
  { id: 'b', alive: true },
  { id: 'c', alive: false },
  { id: 'd', alive: false },
];
const reward = contractOutcomeReward('win', 'medium', 'identify', 4, 4);
const payout = publishPayout(reward.total, [{ id: 'a', alive: true }], 'night-report');
const wallet = createEconomy(0);
const took = wallet.applyPayout(payout, 'a');
const statement = reward.statement;
check(
  'the report says the number the wallet took',
  statement.includes('$' + took),
  statement,
);
const nothing = contractOutcomeReward('loss', 'medium', 'identify', 3, 0);
check(
  'the report says nothing was paid when nothing was paid',
  nothing.total === 0 &&
    nothing.paid === false &&
    nothing.statement.includes('paid nothing'),
  nothing.statement,
);
const again = wallet.applyPayout(payout, 'a');
check(
  'the same night cannot be paid twice',
  again === 0 && wallet.money === took,
  wallet.money + ' after a second payout of the same night',
);

console.log('\nTHE NIGHT SURVIVES A RELOAD');
const saved = wallet.snapshot();
const restored = createEconomy(saved);
const afterReload = restored.applyPayout(payout, 'a');
check(
  'a night that was paid for cannot be paid for again after a reload',
  afterReload === 0 && restored.money === took,
  restored.money + ' after the reload',
);
const noId = { ...publishPayout(600, team, 'night-guarded'), contractId: '' };
const guardless = createEconomy(0);
const guardlessFirst = guardless.applyPayout(noId, 'a');
const guardlessAgain = guardless.applyPayout(noId, 'a');
check(
  'a payout with no contract id is refused, both times',
  guardlessFirst === 0 && guardlessAgain === 0 && guardless.money === 0,
  guardless.money + ' after two id-less payments',
);

/* ------------------------------------------- grant-once survives reload --- */

// The granted set keys on tool ids in the one persistent wallet snapshot
// (localStorage 'umbra.wallet', loaded once at boot) - never on the
// ephemeral session self id, which re-mints on reconnect. So neither a
// reload nor a fresh session object over the same snapshot can re-grant
// a sold kit item for free.
{
  const before = createEconomy(500);
  before.grantKit(['crucifix']);
  const snapshot = before.snapshot();
  check(
    'the snapshot carries the granted set',
    (snapshot.granted ?? []).includes('crucifix'),
    (snapshot.granted ?? []).join(', '),
  );

  // Simulate reload: a brand-new economy object from the same snapshot,
  // in the post-sale state (granted present, item no longer owned).
  const reloaded = createEconomy({
    ...snapshot,
    owned: {},
    money: snapshot.money + 15,
  });
  const cashAfterSell = reloaded.money;
  reloaded.grantKit(['crucifix']);
  check(
    'a sold granted crucifix is not re-granted after a reload',
    (reloaded.owned['crucifix'] ?? 0) === 0 && reloaded.money === cashAfterSell,
    'owned ' + (reloaded.owned['crucifix'] ?? 0) + ', cash ' + reloaded.money,
  );

  // Simulate a second session object over the same persistent snapshot
  // (the reconnect-with-new-self-id shape): same wallet, same answer.
  const secondSession = createEconomy({ ...snapshot, owned: {} });
  secondSession.grantKit(['crucifix']);
  check(
    'a fresh economy over the same snapshot also cannot re-grant',
    (secondSession.owned['crucifix'] ?? 0) === 0,
    'owned ' + (secondSession.owned['crucifix'] ?? 0),
  );

  // Pre-grant-once snapshots (no granted field): owned counts as granted.
  // Restore seeds the set from owned; the no-longer-owned state is then
  // reached by snapshot round-trip with owned stripped (sell() is gone).
  const legacySeed = createEconomy({
    money: 100,
    owned: { crucifix: 1 },
    upgrades: {},
  });
  const legacy = createEconomy({ ...legacySeed.snapshot(), owned: {} });
  legacy.grantKit(['crucifix']);
  check(
    'a legacy snapshot without granted still cannot re-grant owned kit',
    (legacy.owned['crucifix'] ?? 0) === 0,
    'owned ' + (legacy.owned['crucifix'] ?? 0),
  );
}

/* ------------------------------------------- snapshot growth (wave 64) --- */

// 2,000 synthetic contracts through the public APIs: one payout credited
// and one career entry recorded per night, ids in the generator's real
// shape (map:difficulty:objective:ghost:seed). Measures both persisted
// documents against the ~5 MiB per-origin localStorage budget (counted
// in UTF-16 code units, so bytes ~= 2 x chars). paidContracts is the
// wallet's only unbounded field (money/owned/uses/granted are all
// bounded by the catalogue); career entries are the other unbounded one.
{
  const NIGHTS = 2000;
  const growthWallet = createEconomy(250);
  const growthCareer = createCareer();
  const contractIdOf = (i: number): string =>
    'tanglewood:medium:identify:spirit:' + (1000000 + i);
  for (let i = 0; i < NIGHTS; i++) {
    const id = contractIdOf(i);
    growthWallet.applyPayout({ total: 300, shares: { a: 300 }, contractId: id }, 'a');
    growthCareer.record({
      contractId: id,
      ghostId: 'spirit',
      ghostName: 'Spirit',
      difficulty: 'medium',
      objective: 'identify',
      outcome: 'win',
      paid: 300,
      seconds: 600,
      identified: true,
      teamSize: 4,
      survivors: 4,
      place: '6 Tanglewood Drive',
    });
  }
  const walletJson = JSON.stringify(growthWallet.snapshot());
  const careerJson = JSON.stringify(growthCareer.snapshot());
  const walletChars = walletJson.length;
  const careerChars = careerJson.length;
  console.log(
    '  after ' +
      NIGHTS +
      ' nights: wallet ' +
      walletChars +
      ' chars (' +
      Math.round((walletChars / NIGHTS) * 10) / 10 +
      '/night), career ' +
      careerChars +
      ' chars (' +
      Math.round((careerChars / NIGHTS) * 10) / 10 +
      '/night)',
  );
  check(
    'wallet snapshot stays a tripwire-small fraction of quota at 2000 nights',
    walletChars < 120000,
    walletChars + ' chars',
  );
  check(
    'career snapshot stays a tripwire-small fraction of quota at 2000 nights',
    careerChars < 700000,
    careerChars + ' chars',
  );
  // The replay guard is intact at depth: the penultimate contracted id is
  // still refused after a snapshot/restore cycle.
  const growthReloaded = createEconomy(growthWallet.snapshot());
  const replayN1 = growthReloaded.applyPayout(
    { total: 300, shares: { a: 300 }, contractId: contractIdOf(NIGHTS - 2) },
    'a',
  );
  check(
    'a payout from two nights ago is still refused after restore',
    replayN1 === 0,
    'replayed N-1 credited ' + replayN1,
  );

  // Retention cap (wave 65): the career above recorded 2000 nights but
  // keeps only the newest CAREER_MAX_ENTRIES - the tripwire bound now
  // holds structurally, not by measurement luck.
  const retained = growthCareer.entries();
  check(
    'career retention is capped at CAREER_MAX_ENTRIES, newest kept',
    retained.length === CAREER_MAX_ENTRIES &&
      retained[0]?.contractId === contractIdOf(NIGHTS - 1) &&
      retained[retained.length - 1]?.contractId ===
        contractIdOf(NIGHTS - CAREER_MAX_ENTRIES),
    'retained ' +
      retained.length +
      ', oldest ' +
      retained[retained.length - 1]?.contractId,
  );

  // A legacy oversized snapshot trims on load, newest kept.
  const legacyCareer = createCareer();
  legacyCareer.restore({
    version: 1,
    entries: Array.from({ length: 1500 }, (_, i) => ({
      contractId: 'legacy-' + i,
      ghostId: 'spirit',
      ghostName: 'Spirit',
      difficulty: 'medium',
      objective: 'identify',
      outcome: 'win',
      paid: 300,
      seconds: 600,
      identified: true,
      teamSize: 4,
      survivors: 4,
      place: '6 Tanglewood Drive',
    })),
  } as never);
  const legacyEntries = legacyCareer.entries();
  check(
    'an oversized legacy career snapshot trims to the cap on load',
    legacyEntries.length === CAREER_MAX_ENTRIES &&
      legacyEntries[0]?.contractId === 'legacy-1499' &&
      legacyEntries[legacyEntries.length - 1]?.contractId === 'legacy-500',
    'retained ' + legacyEntries.length,
  );

  // The trim touches career entries only: wallet guard fields survive.
  const guarded = createEconomy(0);
  guarded.grantKit(['crucifix']);
  guarded.applyPayout({ total: 300, shares: { a: 300 }, contractId: 'keep-me' }, 'a');
  const guardedSnapshot = guarded.snapshot();
  check(
    'career trimming leaves wallet granted/paidContracts untouched',
    (guardedSnapshot.granted ?? []).includes('crucifix') &&
      (guardedSnapshot.paidContracts ?? []).includes('keep-me'),
    'granted ' + (guardedSnapshot.granted ?? []).join(', '),
  );
}

/* ------------------------------------- legacy snapshot defaults (wave 66) --- */

// A snapshot written before paidContracts existed cannot prove which
// nights it already credited. Absent (unknown) is not empty (none):
// unknown refuses the FIRST payout presented after restore - recording
// its id, crediting nothing - then pays normally from the next night.
// Present-but-empty is a fresh wallet and pays at once.
{
  const legacyWallet = createEconomy({
    money: 100,
    owned: { crucifix: 1 },
    upgrades: {},
  } as never);
  const first = legacyWallet.applyPayout(
    { total: 300, shares: { a: 300 }, contractId: 'legacy-night' },
    'a',
  );
  const second = legacyWallet.applyPayout(
    { total: 300, shares: { a: 300 }, contractId: 'fresh-night' },
    'a',
  );
  check(
    'a pre-paidContracts save refuses its first payout, then pays normally',
    first === 0 && second === 300 && legacyWallet.money === 400,
    'first ' + first + ', second ' + second + ', money ' + legacyWallet.money,
  );

  const freshWallet = createEconomy({
    money: 0,
    owned: {},
    upgrades: {},
    paidContracts: [],
  });
  const freshFirst = freshWallet.applyPayout(
    { total: 300, shares: { a: 300 }, contractId: 'first-night' },
    'a',
  );
  check(
    'a present-but-empty paidContracts pays at once',
    freshFirst === 300,
    'credited ' + freshFirst,
  );

  // The unknown state itself persists until spent: a snapshot taken
  // before any payout keeps the refusal for the next load.
  const unknownWallet = createEconomy({
    money: 10,
    owned: {},
    upgrades: {},
  } as never);
  const unknownReloaded = createEconomy(unknownWallet.snapshot());
  const unknownFirst = unknownReloaded.applyPayout(
    { total: 300, shares: { a: 300 }, contractId: 'some-night' },
    'a',
  );
  check(
    'the unknown-paid state survives a snapshot round-trip',
    unknownFirst === 0 && unknownReloaded.money === 10,
    'credited ' + unknownFirst,
  );
}

/* ------------------------------------- double-record across reload (67) --- */

// The same night presented again after a reload (payout replay, results
// re-entry, host-state re-adoption) must stay one night: record() dedupes
// on contractId, and the restored record carries that id forward.
{
  const night = {
    contractId: 'reload-night',
    ghostId: 'spirit',
    ghostName: 'Spirit',
    difficulty: 'medium',
    objective: 'identify',
    outcome: 'win',
    paid: 300,
    seconds: 600,
    identified: true,
    teamSize: 4,
    survivors: 4,
    place: '6 Tanglewood Drive',
  } as const;
  const first = createCareer();
  first.record({ ...night });
  const reloadedCareer = createCareer();
  reloadedCareer.restore(first.snapshot());
  const replayed = reloadedCareer.record({ ...night });
  check(
    'the same night recorded again after a reload is still one night',
    replayed === false &&
      reloadedCareer.entries().length === 1 &&
      reloadedCareer.summary().contracts === 1,
    'entries ' + reloadedCareer.entries().length,
  );
  const distinct = reloadedCareer.record({
    ...night,
    contractId: 'reload-night-2',
  });
  check(
    'a distinct night after the reload still records',
    distinct === true && reloadedCareer.entries().length === 2,
    'entries ' + reloadedCareer.entries().length,
  );
}

/* ------------------------------------- tier-disabled buys (wave 68) --- */

// The only item effect a tier disables is medicine on Challenge
// (noMedication). Buying pills while that tier is selected must refuse:
// cash and uses both unchanged. On a tier that allows medicine the same
// buy pays and grants its use, as before.
{
  const shopper = createEconomy(200);
  const refusedBuy = (
    shopper as unknown as {
      buy: (id: string, tier?: { noMedication?: boolean }) => boolean;
    }
  ).buy('pills', { noMedication: true });
  check(
    'buying pills on a no-medication tier is refused, wallet unchanged',
    refusedBuy === false &&
      shopper.money === 200 &&
      shopper.usesLeft('pills') === 0 &&
      (shopper.owned['pills'] ?? 0) === 0,
    'money ' + shopper.money + ', pills owned ' + (shopper.owned['pills'] ?? 0),
  );
  const allowedBuy = (
    shopper as unknown as {
      buy: (id: string, tier?: { noMedication?: boolean }) => boolean;
    }
  ).buy('pills', { noMedication: false });
  check(
    'buying pills on a medication tier pays and grants the use',
    allowedBuy === true &&
      shopper.money === 200 - shopper.priceOf('pills') &&
      shopper.usesLeft('pills') === 1,
    'money ' + shopper.money + ', uses ' + shopper.usesLeft('pills'),
  );
  const untieredBuy = shopper.buy('salt');
  check(
    'a buy with no tier supplied behaves as before',
    untieredBuy === true && shopper.usesLeft('salt') === 2,
    'salt uses ' + shopper.usesLeft('salt'),
  );
}

/* ------------------------------------- upgrade refusals (wave 69) --- */

// Max rank and insufficient funds refuse unpaid; a valid upgrade charges
// exactly once. Pills upgrades on a no-medication tier refuse like the
// buy does (wave 68): the rank would persist, but a purchase made for
// tonight cannot take effect tonight.
{
  const upgrader = (
    money: number,
  ): {
    upgrade: (id: string, tier?: { noMedication?: boolean }) => boolean;
    money: number;
    levelOf: (id: string) => number;
    upgradeCost: (id: string) => number;
  } => createEconomy(money) as never;

  const rich = upgrader(100000);
  const firstCost = rich.upgradeCost('pills');
  const bought = rich.upgrade('pills', { noMedication: false });
  check(
    'a valid upgrade charges once and raises the rank',
    bought === true && rich.levelOf('pills') === 1 && rich.money === 100000 - firstCost,
    'rank ' + rich.levelOf('pills') + ', money ' + rich.money,
  );

  const refusedTier = upgrader(100000);
  const tierBuy = refusedTier.upgrade('pills', { noMedication: true });
  check(
    'a pills upgrade on a no-medication tier is refused, wallet unchanged',
    tierBuy === false &&
      refusedTier.money === 100000 &&
      refusedTier.levelOf('pills') === 0,
    'money ' + refusedTier.money + ', rank ' + refusedTier.levelOf('pills'),
  );

  const brokeUp = upgrader(0);
  const brokeBuy = brokeUp.upgrade('salt');
  check(
    'an upgrade with insufficient funds is refused unpaid',
    brokeBuy === false && brokeUp.money === 0 && brokeUp.levelOf('salt') === 0,
    'money ' + brokeUp.money,
  );

  const maxedUp = upgrader(1000000);
  while (maxedUp.upgrade('salt')) {
    // climb to max rank
  }
  const moneyAtMax = maxedUp.money;
  const overMax = maxedUp.upgrade('salt');
  check(
    'an upgrade past max rank is refused unpaid',
    overMax === false &&
      maxedUp.money === moneyAtMax &&
      maxedUp.upgradeCost('salt') === 0,
    'rank ' + maxedUp.levelOf('salt') + ', money ' + maxedUp.money,
  );
}

/* ------------------------------------- quota signal + trim (wave 72) --- */

// saveCareer reports storage failure instead of swallowing it, so the
// caller (main) can retry with a trimmed payload. trimCareerSnapshot is
// the pure trim Gameplay's retry uses: newest kept, restore semantics.
{
  const quotaError = (): Error => {
    const err = new Error('QuotaExceededError');
    err.name = 'QuotaExceededError';
    return err;
  };
  let failNext = true;
  const flaky = new MemoryStorage();
  const realSet = flaky.setItem.bind(flaky);
  flaky.setItem = (key: string, value: string): void => {
    if (failNext) {
      failNext = false;
      throw quotaError();
    }
    realSet(key, value);
  };
  const quotaCareer = createCareer();
  quotaCareer.record({
    contractId: 'quota-night',
    ghostId: 'spirit',
    ghostName: 'Spirit',
    difficulty: 'medium',
    objective: 'identify',
    outcome: 'win',
    paid: 300,
    seconds: 600,
    identified: true,
    teamSize: 4,
    survivors: 4,
    place: '6 Tanglewood Drive',
  });
  const quotaSave = saveCareer(quotaCareer, flaky);
  check(
    'a quota failure on saveCareer is signalled, not swallowed',
    quotaSave === false,
    'saveCareer returned ' + String(quotaSave),
  );
  const recoveredSave = saveCareer(quotaCareer, flaky);
  const recoveredLoad = loadCareer(flaky);
  check(
    'saveCareer succeeds once storage recovers and the record loads back',
    recoveredSave === true && recoveredLoad.entries().length === 1,
    'entries ' + recoveredLoad.entries().length,
  );

  const bigSnapshot = {
    version: 1,
    entries: Array.from({ length: 1500 }, (_, i) => ({
      contractId: 'trim-' + i,
      ghostId: 'spirit',
      ghostName: 'Spirit',
      difficulty: 'medium',
      objective: 'identify',
      outcome: 'win',
      paid: 300,
      seconds: 600,
      identified: true,
      teamSize: 4,
      survivors: 4,
      place: '6 Tanglewood Drive',
    })),
  };
  const trimmed = trimCareerSnapshot(bigSnapshot, 100);
  check(
    'trimCareerSnapshot keeps exactly the newest entries',
    trimmed.entries.length === 100 &&
      trimmed.entries[0]?.contractId === 'trim-1400' &&
      trimmed.entries[99]?.contractId === 'trim-1499',
    'kept ' + trimmed.entries.length + ', first ' + trimmed.entries[0]?.contractId,
  );
  const trimmedZero = trimCareerSnapshot(bigSnapshot, 0);
  check(
    'trimCareerSnapshot to zero keeps nothing',
    trimmedZero.entries.length === 0,
    'kept ' + trimmedZero.entries.length,
  );
}

/* ------------------------------------- lifetime totals (wave 74) --- */

// The headline and ghosts line promise career totals ("in total"), so
// summary() counts must survive the 1000-entry retention trim: lifetime
// counters persisted alongside entries, derived from the full entry list
// at migration for pre-counter saves.
{
  const lifetimeCareer = createCareer();
  for (let i = 0; i < 1200; i++) {
    lifetimeCareer.record({
      contractId: 'life-' + i,
      ghostId: i < 200 ? 'spirit' : 'mare',
      ghostName: i < 200 ? 'Spirit' : 'Mare',
      difficulty: 'medium',
      objective: 'identify',
      outcome: i < 600 ? 'win' : 'loss',
      paid: 10,
      seconds: 600,
      identified: i < 200,
      teamSize: 4,
      survivors: 4,
      place: '6 Tanglewood Drive',
    });
  }
  const lifetimeSummary = lifetimeCareer.summary();
  check(
    'summary totals stay lifetime-true past the retention cap',
    lifetimeCareer.entries().length === 1000 &&
      lifetimeSummary.contracts === 1200 &&
      lifetimeSummary.survived === 600 &&
      lifetimeSummary.lost === 600 &&
      lifetimeSummary.earned === 12000 &&
      lifetimeSummary.identified.includes('spirit') &&
      lifetimeSummary.met === 2,
    'contracts ' +
      lifetimeSummary.contracts +
      ', earned ' +
      lifetimeSummary.earned +
      ', identified ' +
      lifetimeSummary.identified.join(','),
  );

  const legacyLifetime = createCareer();
  legacyLifetime.restore({
    version: 1,
    entries: Array.from({ length: 1500 }, (_, i) => ({
      contractId: 'mig-' + i,
      ghostId: 'spirit',
      ghostName: 'Spirit',
      difficulty: 'medium',
      objective: 'identify',
      outcome: 'win',
      paid: 10,
      seconds: 600,
      identified: true,
      teamSize: 4,
      survivors: 4,
      place: '6 Tanglewood Drive',
    })),
  } as never);
  const migSummary = legacyLifetime.summary();
  check(
    'a pre-counter legacy snapshot derives lifetime totals from its entries',
    legacyLifetime.entries().length === 1000 &&
      migSummary.contracts === 1500 &&
      migSummary.earned === 15000 &&
      migSummary.identified.includes('spirit'),
    'contracts ' + migSummary.contracts + ', earned ' + migSummary.earned,
  );
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' career check(s) failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Every career check passed.');
