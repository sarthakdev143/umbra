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
  createEconomy,
  publishPayout,
  payoutShare,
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

/* ---------------------------------------------------------------- the split */

console.log('\nTHE SPLIT');
const team = [
  { id: 'a', alive: true },
  { id: 'b', alive: true },
  { id: 'c', alive: true },
  { id: 'd', alive: false },
];
const split = publishPayout(1000, team);
const summed = Object.values(split.shares).reduce((a, b) => a + b, 0);
check('the split adds up to the whole award', summed === 1000, summed + ' of 1000');
check(
  'a living investigator takes the full share',
  split.shares.a === split.shares.b && split.shares.b > split.shares.d,
  split.shares.a + ' against ' + split.shares.d + ' for the one who died',
);
check(
  'a dead investigator takes half of a living one',
  split.shares.d * 2 === split.shares.a,
  split.shares.d + ' against ' + split.shares.a,
);
check(
  'an investigator outside the split is paid nothing',
  payoutShare(split, 'nobody') === 0,
);

const oneAlive = publishPayout(1000, [
  { id: 'a', alive: true },
  { id: 'b', alive: false },
  { id: 'c', alive: false },
  { id: 'd', alive: false },
]);
const oneSummed = Object.values(oneAlive.shares).reduce((a, b) => a + b, 0);
check('a team of one still adds up', oneSummed === 1000, oneSummed + ' of 1000');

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
  { total: 1000, shares: split.shares, contractId: 'night-2' },
  'a',
);
check(
  'the next night is paid',
  wallet.money === before + mine && secondNight === mine,
  wallet.money + ' after the second night',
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
  'a team that came out whole is paid more',
  bySurvivors.every((v, i) => i === 0 || v < bySurvivors[i - 1]),
  bySurvivors.join(' > '),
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

console.log('');
if (failures > 0) {
  console.error(failures + ' payout check(s) failed.');
  process.exit(1);
}
console.log('Every payout check passed.');
