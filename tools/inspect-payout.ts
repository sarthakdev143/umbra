/**
 * The contract's money, measured.
 *
 * The award was one number printed in one place: the results screen paid a
 * ghost rating of three and four survivors whatever happened, every machine
 * credited itself the whole award, and nothing said where the money came
 * from. This measures the split, the breakdown and the wallet.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-payout.ts
 */

import {
  WALLET_STORAGE_KEY,
  createEconomy,
  publishPayout,
  payoutShare,
  readStoredWallet,
  writeStoredWallet,
} from '../src/game/economy/index.js';
import { contractOutcomeReward, contractReward } from '../src/game/rules/index.js';
import { GHOST_ROSTER } from '../src/game/data/index.js';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(38, '.') + ' ' + value);
}

/**
 * A storage that keeps what it is given in memory.
 *
 * The wallet on disk is what the game reads at boot, so proving that a won
 * night is paid means proving it against a storage that holds a record -
 * or holds nothing at all.
 */
function memoryStorage(seed: Record<string, string> = {}): {
  data: Record<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const data: Record<string, string> = { ...seed };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

/* ---------------------------------------------------------------- the split */

console.log('\nTHE SPLIT');
const team = [
  { id: 'a', alive: true },
  { id: 'b', alive: true },
  { id: 'c', alive: true },
  { id: 'd', alive: false },
];
// 1000 is one living investigator's whole breakdown; 100 of it is the
// survival component a dead player does not take.
const split = publishPayout(1000, team, 'night-split', 100);
const summed = Object.values(split.shares).reduce((a, b) => a + b, 0);
check(
  'the published total is the sum of the shares',
  split.total === summed && summed === 3900,
  summed + ' paid out over the party',
);
check(
  'a living investigator takes the whole award, whatever the party',
  split.shares.a === 1000 && split.shares.b === 1000,
  split.shares.a + ' each',
);
check(
  'a dead investigator loses only the survival component',
  split.shares.d === split.shares.a - 100,
  split.shares.d + ' against ' + split.shares.a,
);
check(
  'an investigator outside the split is paid nothing',
  payoutShare(split, 'nobody') === 0,
);

const oneAlive = publishPayout(
  1000,
  [
    { id: 'a', alive: true },
    { id: 'b', alive: false },
    { id: 'c', alive: false },
    { id: 'd', alive: false },
  ],
  'night-one-alive',
  100,
);
const oneSummed = Object.values(oneAlive.shares).reduce((a, b) => a + b, 0);
check(
  'one living investigator still takes the whole award',
  oneAlive.shares.a === 1000 && oneSummed === 3700,
  oneSummed + ' paid out over the party',
);

// Party-size invariance, the pin of the per-player rule: the same fixed
// win pays a living player identically at 1p, 2p and 4p, and a dead
// player identically too (award minus survival, party size aside).
const partyShare = (size: number, alive: boolean): number => {
  const party = Array.from({ length: size }, (_, i) => ({
    id: 'p' + i,
    alive: i === 0 ? alive : true,
  }));
  return publishPayout(1000, party, 'night-party-' + size + '-' + alive, 100).shares.p0;
};
check(
  'a living player is paid the same at 1p, 2p and 4p',
  partyShare(1, true) === 1000 &&
    partyShare(2, true) === 1000 &&
    partyShare(4, true) === 1000,
  [1, 2, 4].map((n) => partyShare(n, true)).join(', '),
);
check(
  'a dead player is paid award-minus-survival at any party size',
  partyShare(1, false) === 900 &&
    partyShare(2, false) === 900 &&
    partyShare(4, false) === 900,
  [1, 2, 4].map((n) => partyShare(n, false)).join(', '),
);

/* -------------------------------------------------------------- the wallet */

console.log('\nTHE WALLET');
const wallet = createEconomy(0);
const mine = payoutShare(split, 'a');
const theirs = payoutShare(split, 'b');
wallet.applyPayout({ ...split, contractId: 'night-1' }, 'a');
check(
  'the wallet takes its own share',
  wallet.money === mine,
  wallet.money + ' against ' + mine,
);
wallet.applyPayout({ ...split, contractId: 'night-1' }, 'b');
check(
  "the wallet does not take somebody else's share",
  wallet.money === mine,
  wallet.money +
    ' against ' +
    mine +
    ', and the other investigator takes ' +
    theirs +
    ' of the same night',
);
const before = wallet.money;
wallet.applyPayout({ ...split, contractId: 'night-1' }, 'a');
check(
  'the same contract cannot be paid twice',
  wallet.money === before,
  wallet.money + ' after a second payout of the same night',
);
const secondNight = wallet.applyPayout(
  { total: split.total, shares: split.shares, contractId: 'night-2' },
  'a',
);
check(
  'the next night is paid',
  wallet.money === before + mine && secondNight === mine,
  wallet.money + ' after the second night',
);

// Across a reload (wave 62): the paid-contracts guard is persisted in the
// wallet snapshot, so a fresh economy object rebuilt from it - the page
// reloaded, the host payout replayed from room state on rejoin - still
// credits that night exactly once. The credit and its guard are written
// together by saveWallet, one synchronous localStorage write.
{
  const reloadedWallet = createEconomy(wallet.snapshot());
  const replayed = reloadedWallet.applyPayout({ ...split, contractId: 'night-1' }, 'a');
  check(
    'the same payout replayed after a reload is not credited twice',
    replayed === 0 && reloadedWallet.money === wallet.money,
    reloadedWallet.money + ' after the replay, against ' + wallet.money,
  );
  const nextAfterReload = reloadedWallet.applyPayout(
    { total: split.total, shares: split.shares, contractId: 'night-3' },
    'a',
  );
  check(
    'a new night still pays after the reload',
    nextAfterReload === mine && reloadedWallet.money === wallet.money + mine,
    reloadedWallet.money + ' after night-3',
  );
}

/* ------------------------------------------- id-less payouts pay nothing */

console.log('\nNO ID, NO MONEY');
const idless = { ...split, contractId: '' };
const idlessWallet = createEconomy(0);
const idlessFirst = idlessWallet.applyPayout(idless, 'a');
const idlessSecond = idlessWallet.applyPayout(idless, 'a');
check(
  'a payout with an empty contract id is refused, twice',
  idlessFirst === 0 && idlessSecond === 0 && idlessWallet.money === 0,
  idlessFirst + ' then ' + idlessSecond + ', wallet at ' + idlessWallet.money,
);
const idlessRestored = createEconomy(idlessWallet.snapshot());
const idlessAfterReload = idlessRestored.applyPayout(idless, 'a');
check(
  'an id-less payout is still refused after a snapshot/restore cycle',
  idlessAfterReload === 0 && idlessRestored.money === 0,
  idlessAfterReload + ' after the reload, wallet at ' + idlessRestored.money,
);

/* --------------------------- grant once, never refill, never resurrect ---- */

console.log('\nTHE KIT IS GRANTED ONCE');
const kitWallet = createEconomy(500);
kitWallet.grantKit(['crucifix', 'salt']);
check(
  'the first grant puts the kit in the wallet',
  (kitWallet.owned['crucifix'] ?? 0) === 1 && kitWallet.usesLeft('salt') === 2,
  kitWallet.usesLeft('salt') + ' uses of salt',
);
while (kitWallet.spend('salt')) {
  // throw every granted use away
}
const afterThrow = kitWallet.usesLeft('salt');
kitWallet.grantKit(['crucifix', 'salt']);
check(
  'a second grant does not refill thrown uses',
  kitWallet.usesLeft('salt') === afterThrow,
  kitWallet.usesLeft('salt') + ' uses after the second grant',
);
check(
  'a second grant does not add a second container',
  (kitWallet.owned['salt'] ?? 0) === 1 && (kitWallet.owned['crucifix'] ?? 0) === 1,
  'salt ' +
    (kitWallet.owned['salt'] ?? 0) +
    ', crucifix ' +
    (kitWallet.owned['crucifix'] ?? 0),
);
// Post-sale state reached by snapshot fixture (sell() deleted wave 71):
// granted still holds crucifix, owned no longer does, balance is the
// post-sale figure. The old "selling pays the refund" pin went with the
// operation it tested - director-flagged, see wave-71 report.
const cashAfterSell = kitWallet.money + 15;
const kitAfterSale = createEconomy({
  ...kitWallet.snapshot(),
  owned: { salt: 1 },
  money: cashAfterSell,
});
kitAfterSale.grantKit(['crucifix']);
check(
  'a granted item no longer owned is not re-granted',
  (kitAfterSale.owned['crucifix'] ?? 0) === 0 && kitAfterSale.money === cashAfterSell,
  'crucifix owned ' +
    (kitAfterSale.owned['crucifix'] ?? 0) +
    ', cash ' +
    kitAfterSale.money,
);
const kitRestored = createEconomy(kitAfterSale.snapshot());
kitRestored.grantKit(['crucifix']);
check(
  'the granted-set survives a snapshot/restore cycle',
  (kitRestored.owned['crucifix'] ?? 0) === 0 && kitRestored.money === cashAfterSell,
  'crucifix owned ' + (kitRestored.owned['crucifix'] ?? 0) + ' after the reload',
);
check(
  'buying back a granted item still works',
  kitRestored.buy('crucifix') === true && (kitRestored.owned['crucifix'] ?? 0) === 1,
  'crucifix owned ' + (kitRestored.owned['crucifix'] ?? 0) + ' after buying it back',
);

/* ------------------------------------------------------------ the breakdown */

console.log('\nTHE BREAKDOWN');
const tiers = ['easy', 'medium', 'insane', 'challenge'] as const;
let partsHold = true;
for (const tier of tiers) {
  for (const objective of ['identify', 'bone', 'urn', 'photo']) {
    const b = contractReward(tier, objective, 3, true, 4);
    const sum = b.base + b.difficulty + b.objective + b.ghost + b.survival;
    if (sum !== b.total) {
      partsHold = false;
      console.log(
        '   ' + tier + '/' + objective + ' parts sum to ' + sum + ', total ' + b.total,
      );
    }
  }
}
check('the parts of the award add up to the total', partsHold);

const byTier = tiers.map((t) => contractReward(t, 'identify', 3, true, 4).total);
check(
  'a harder tier pays more',
  byTier[0] < byTier[1] && byTier[1] < byTier[2] && byTier[2] < byTier[3],
  byTier.join(' < '),
);
const byGhost = [1, 2, 3, 4, 5].map(
  (r) => contractReward('medium', 'identify', r, true, 4).total,
);
check(
  'a harder ghost pays more',
  byGhost.every((v, i) => i === 0 || v > byGhost[i - 1]),
  byGhost.join(' < '),
);
const bySurvivors = [4, 3, 2, 1, 0].map(
  (n) => contractReward('medium', 'identify', 3, true, n).total,
);
check(
  'the per-investigator award does not scale with survivors standing',
  bySurvivors.every((v) => v === bySurvivors[0]),
  bySurvivors.join(' = '),
);
const lostReward = contractReward('medium', 'identify', 3, false, 0);
check(
  'a contract that was lost pays nothing',
  lostReward.total === 0,
  lostReward.total + ' was paid',
);
check(
  'a lost contract has no breakdown to show',
  lostReward.base === 0 &&
    lostReward.difficulty === 0 &&
    lostReward.objective === 0 &&
    lostReward.ghost === 0 &&
    lostReward.survival === 0,
);

// The host builds its payout from the outcome model, so the two have to
// agree about what a night was worth.
const lostOutcome = contractOutcomeReward('loss', 'medium', 'identify', 3, 0);
check(
  'the host and the rules agree that a lost contract pays nothing',
  lostOutcome.total === 0 && lostOutcome.paid === false,
  lostOutcome.statement,
);
const wonOutcome = contractOutcomeReward('win', 'medium', 'identify', 3, 4);
const wonBreakdown = contractReward('medium', 'identify', 3, true, 4);
check(
  'the host and the rules agree on what a won contract pays',
  wonOutcome.total === wonBreakdown.total && wonOutcome.paid === true,
  wonOutcome.total + ' against ' + wonBreakdown.total,
);
check(
  'the parts of the award add up to the total the host publishes',
  wonOutcome.breakdown.base +
    wonOutcome.breakdown.difficulty +
    wonOutcome.breakdown.objective +
    wonOutcome.breakdown.ghost +
    wonOutcome.breakdown.survival ===
    wonOutcome.total,
);

console.log('\nTHE AWARD, TIER BY TIER');
for (const tier of tiers) {
  const b = contractReward(tier, 'identify', 3, true, 4);
  row(
    tier,
    'base ' +
      b.base +
      '  tier ' +
      b.difficulty +
      '  objective ' +
      b.objective +
      '  ghost ' +
      b.ghost +
      '  survivors ' +
      b.survival +
      '  = ' +
      b.total,
  );
}

/* ------------------------------------------------------------- the roster */

console.log("\nTHE ROSTER'S OWN RATINGS");
const ratings = GHOST_ROSTER.map((g) => g.difficulty);
check(
  'every ghost carries a rating between one and five',
  ratings.every((r) => Number.isInteger(r) && r >= 1 && r <= 5),
);
const awards = GHOST_ROSTER.map(
  (g) => contractReward('medium', 'identify', g.difficulty, true, 4).total,
);
const cheapest = Math.min(...awards);
const dearest = Math.max(...awards);
check(
  'the roster pays differently from one ghost to the next',
  dearest > cheapest,
  cheapest + ' against ' + dearest,
);
const shy = GHOST_ROSTER.find((g) => g.difficulty === 1);
const nightmare = GHOST_ROSTER.find((g) => g.difficulty === 5);
row('the shyest ghost', (shy?.name ?? '?') + ' pays ' + cheapest);
row('the worst ghost', (nightmare?.name ?? '?') + ' pays ' + dearest);

/* ------------------------------------- a won night, paid, from disk --- */

console.log('\nTHE WALLET ON DISK');
const emptyStore = memoryStorage();
const fresh = readStoredWallet(emptyStore);
check(
  'a player with no saved wallet is a fresh wallet, not an unknown one',
  Array.isArray(fresh.paidContracts) && fresh.paidContracts.length === 0,
  'nights already paid: ' + JSON.stringify(fresh.paidContracts),
);
check(
  'a fresh wallet starts with the starting purse',
  fresh.money === 250,
  fresh.money + ' dollars',
);
const legacyStore = memoryStorage({
  [WALLET_STORAGE_KEY]: JSON.stringify({
    money: 300,
    owned: {},
    uses: {},
    upgrades: {},
  }),
});
const legacySnapshot = readStoredWallet(legacyStore);
check(
  'a wallet stored before the game kept the list of paid nights cannot prove what it was paid for',
  legacySnapshot.paidContracts === undefined,
  'nights already paid: ' + String(legacySnapshot.paidContracts),
);
const knownStore = memoryStorage({
  [WALLET_STORAGE_KEY]: JSON.stringify({
    money: 300,
    paidContracts: ['night-one'],
    granted: ['crucifix'],
  }),
});
const knownSnapshot = readStoredWallet(knownStore);
check(
  'a wallet that carries the list keeps the nights it was paid for',
  knownSnapshot.paidContracts?.length === 1 && knownSnapshot.granted?.length === 1,
  JSON.stringify(knownSnapshot.paidContracts) +
    ' and ' +
    JSON.stringify(knownSnapshot.granted),
);

/* ------------------------------------------------ the night that was won */

console.log('\nA WON NIGHT IS PAID');
// The host's own path, start to finish: the rules decide what the night was
// worth, the host publishes the split, and the wallet takes its own share of
// it. Every kind of contract goes the same way - the objective is a
// multiplier on the award, not a second place that works the money out.
const objectives = [
  'identify',
  'photo',
  'smudge',
  'bone',
  'urn',
  'relic',
  'escape',
] as const;
let everyKindPaid = true;
for (const objective of objectives) {
  const reward = contractOutcomeReward('win', 'medium', objective, 3, 4);
  const split = publishPayout(
    reward.total,
    [{ id: 'a', alive: true }],
    'night-' + objective,
    reward.breakdown.survival,
  );
  const wallet = createEconomy(readStoredWallet(memoryStorage()));
  const before = wallet.money;
  const took = wallet.applyPayout(split, 'a');
  if (took !== reward.total || wallet.money - before !== reward.total) {
    everyKindPaid = false;
    console.log(
      '   ' +
        objective +
        ': the rules say ' +
        reward.total +
        ', the wallet took ' +
        took +
        ' (the purse grew by ' +
        (wallet.money - before) +
        ')',
    );
  }
}
check(
  'a won night pays exactly what the rules model says, for every kind of contract',
  everyKindPaid,
);

// The numbers the report prints, so the report and the wallet can be read
// against the model. A night won on Medium with a photo to take against a
// three-rated ghost is the 353 the contract screen shows; the same night
// with the bone, against a four-rated ghost, is the 454.
console.log('\nTHE AWARD THE REPORT SHOWS');
for (const objective of objectives) {
  const row2 = contractOutcomeReward('win', 'medium', objective, 3, 1);
  const row4 = contractOutcomeReward('win', 'medium', objective, 4, 1);
  row(
    'medium ' + objective,
    '$' +
      row2.total +
      ' against a 3-rated ghost, $' +
      row4.total +
      ' against a 4-rated one',
  );
}
const oneNight = contractOutcomeReward('win', 'medium', 'photo', 3, 1);
const oneSplit = publishPayout(
  oneNight.total,
  [{ id: 'a', alive: true }],
  'night-photo',
  oneNight.breakdown.survival,
);
const freshWallet = createEconomy(readStoredWallet(memoryStorage()));
const freshBefore = freshWallet.money;
const freshTook = freshWallet.applyPayout(oneSplit, 'a');
check(
  'the first night a new player wins is paid',
  freshTook === oneNight.total && freshWallet.money - freshBefore === oneNight.total,
  'the purse grew by ' +
    (freshWallet.money - freshBefore) +
    ', the report says ' +
    oneNight.total,
);
check(
  'the share the report shows is the share the wallet takes',
  oneSplit.shares.a === oneNight.total && payoutShare(oneSplit, 'a') === oneNight.total,
  oneSplit.shares.a + ' on both sides',
);

// A night that was lost pays nothing: not to the wallet, and not in the
// report.
const lostNight = contractOutcomeReward('loss', 'medium', 'photo', 3, 1);
const lostSplit = publishPayout(
  lostNight.total,
  [{ id: 'a', alive: true }],
  'night-lost',
  lostNight.breakdown.survival,
);
const lostWallet = createEconomy(readStoredWallet(memoryStorage()));
const lostBefore = lostWallet.money;
const lostTook = lostWallet.applyPayout(lostSplit, 'a');
check(
  'a lost night pays nothing',
  lostNight.total === 0 &&
    lostNight.paid === false &&
    lostTook === 0 &&
    lostWallet.money === lostBefore,
  lostWallet.money + ' in the purse, the night was worth ' + lostNight.total,
);

/* ------------------------------------------------- the same night, twice */

console.log('\nTHE SAME NIGHT IS PAID ONCE');
const store = memoryStorage();
const firstWallet = createEconomy(readStoredWallet(store));
const firstTook = firstWallet.applyPayout(oneSplit, 'a');
const firstMoney = firstWallet.money;
check(
  'the night is paid once',
  firstTook === oneNight.total && firstMoney - 250 === oneNight.total,
  'the purse grew by ' + (firstMoney - 250) + ', the report says ' + oneNight.total,
);
const secondTook = firstWallet.applyPayout(oneSplit, 'a');
check(
  'the same night is not paid twice',
  secondTook === 0 && firstWallet.money === firstMoney,
  firstWallet.money + ' after the second payout of the same night',
);
// The page is reloaded: the wallet comes back from the storage, and the
// guard that stops the same night being paid twice comes back with it.
writeStoredWallet(store, firstWallet);
const reloadedWallet = createEconomy(readStoredWallet(store));
const replayed = reloadedWallet.applyPayout(oneSplit, 'a');
check(
  'the same night is not paid twice after a reload',
  replayed === 0 && reloadedWallet.money === firstMoney,
  reloadedWallet.money + ' after the reload, against ' + firstMoney,
);
const nextNight = reloadedWallet.applyPayout(
  publishPayout(
    oneNight.total,
    [{ id: 'a', alive: true }],
    'night-the-next-one',
    oneNight.breakdown.survival,
  ),
  'a',
);
check(
  'the next night is paid after the reload',
  nextNight === oneNight.total && reloadedWallet.money === firstMoney + oneNight.total,
  reloadedWallet.money + ' after the next night',
);

/* ------------------------------------- the wallet that cannot prove it --- */

console.log('\nTHE WALLET THAT CANNOT PROVE');
const unsure = createEconomy(readStoredWallet(legacyStore));
const unsureTook = unsure.applyPayout(oneSplit, 'a');
check(
  'a wallet that cannot prove what it was paid for is not paid for the same night again',
  unsureTook === 0 && unsure.money === 300,
  unsure.money + ' in the purse, the night was worth ' + oneNight.total,
);
// The refusal is written down, so paying starts from the next night even
// after the page comes back.
writeStoredWallet(legacyStore, unsure);
const unsureReloaded = createEconomy(readStoredWallet(legacyStore));
const unsureNext = unsureReloaded.applyPayout(
  publishPayout(
    oneNight.total,
    [{ id: 'a', alive: true }],
    'night-after-the-unsure-one',
    oneNight.breakdown.survival,
  ),
  'a',
);
check(
  'paying resumes from the next night, across a reload',
  unsureNext === oneNight.total,
  unsureReloaded.money + ' in the purse',
);
const unsureAgain = unsureReloaded.applyPayout(oneSplit, 'a');
check(
  'the refused night is not paid later either',
  unsureAgain === 0,
  unsureReloaded.money + ' after the refused night was offered again',
);

console.log('');
if (failures > 0) {
  console.error(failures + ' payout check(s) failed.');
  process.exit(1);
}
console.log('Every payout check passed.');
