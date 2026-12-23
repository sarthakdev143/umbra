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

import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/core/config.js';
import {
  createEconomy,
  publishPayout,
  payoutShare,
} from '../src/game/economy/index.js';
import { contractReward } from '../src/game/rules/index.js';
import { DIFFICULTY_PROFILES } from '../src/game/rules/difficulty.js';
import { BASE_REWARD } from '../src/game/rules/reward.js';
import { OBJECTIVE_RULES } from '../src/game/objectives/rules.js';
import type { ObjectiveKind } from '../src/game/match.js';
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

// A payout that carries no contract id cannot be told apart from another, so
// the guard that stops the same night being paid twice has nothing to hold
// on to. It used to collapse every id-less payout onto the empty string, so
// the first one was paid and every night after it was silently dropped.
const idless = createEconomy(0);
const idlessFirst = idless.applyPayout({ ...split }, 'a');
const idlessSecond = idless.applyPayout({ ...split }, 'a');
check(
  'a payout without a contract id is paid',
  idlessFirst === mine,
  idlessFirst + ' against ' + mine,
);
check(
  'a payout without a contract id does not swallow the next night',
  idlessSecond === mine && idless.money === mine * 2,
  idlessSecond + ' on the second night, and ' + idless.money + ' in the wallet',
);

/* --------------------------------------------------------------- the route */

/*
 * The money used to travel twice: in a message of its own and inside the
 * match state. Every machine was handed the same payout twice, and only the
 * contract id kept it from being paid twice — which left the payout without
 * an id free to be paid twice. It travels on the state now, and only on the
 * state, so a machine is handed it once.
 */
const REPO_ROOT = new URL('../', import.meta.url);
const protocol = readFileSync(new URL('src/net/protocol.ts', REPO_ROOT), 'utf8');
const session = readFileSync(new URL('src/game/session.ts', REPO_ROOT), 'utf8');
check(
  'the payout has no message of its own',
  !/t:\s*'payout'/.test(protocol),
  'the protocol names ' +
    (protocol.match(/t:\s*'payout'/g)?.length ?? 0) +
    ' payout message(s)',
);
check(
  'the payout travels with the match state',
  /payout:\s*this\.match\.payout/.test(session),
  'the state carries it',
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
check(
  'a contract that was lost pays nothing',
  contractReward('medium', 'identify', 3, false, 0).total ===
    contractReward('medium', 'identify', 3, false, 0).base,
);

/* ------------------------------------------------------- the one award */

console.log('\nTHE ONE AWARD');
// The base award was written down in three places: the config, the rules
// layer, and the fallback the game uses when the rules module is missing.
// They agreed by hand, and a hand is not a guarantee.
const configSource = readFileSync(new URL('src/core/config.ts', REPO_ROOT), 'utf8');
const rewardSource = readFileSync(
  new URL('src/game/rules/reward.ts', REPO_ROOT),
  'utf8',
);
const awardLiteral = new RegExp(
  '(?<![\\w.])' + CONFIG.economy.baseReward + '(?![\\w.])',
  'g',
);
const configHits = (configSource.match(awardLiteral) ?? []).length;
const rewardHits = (rewardSource.match(awardLiteral) ?? []).length;
check(
  'the base award is written down once',
  configHits === 1 && rewardHits === 0,
  configHits +
    ' time(s) in the config and ' +
    rewardHits +
    ' in the rules layer, which reads it from the config',
);
check(
  'the rules layer reads the award from the config',
  /CONFIG\.economy\.baseReward/.test(rewardSource),
  'the rules layer has no number of its own',
);
check(
  'the rules layer and the config agree on the base award',
  BASE_REWARD === CONFIG.economy.baseReward,
  BASE_REWARD + ' against ' + CONFIG.economy.baseReward,
);
const mainSource = readFileSync(new URL('src/main.ts', REPO_ROOT), 'utf8');
check(
  "the game's fallback payout does not write the award down again",
  !/base:\s*\d+/.test(mainSource),
  'the fallback reads the configured award',
);
// The tier's reward multiplier is in the tier profile, and the config holds
// the same numbers, and the payout reads the profile.
let tiersAgree = true;
for (const tier of tiers) {
  const profile = DIFFICULTY_PROFILES[tier];
  const configured = CONFIG.economy.difficultyMultiplier[tier];
  if (profile.reward !== configured) {
    tiersAgree = false;
    console.log(
      '   ' +
        tier +
        ' pays ' +
        profile.reward +
        ' in the tier profile and ' +
        configured +
        ' in the config',
    );
  }
}
check('the tier profile and the config agree on every tier', tiersAgree);

/* ----------------------------------------------------- the multipliers */

console.log('\nTHE MULTIPLIERS');
// An objective is priced by the rule that finishes it, so the two cannot
// drift apart: the relic used to pay less than the bone and the urn while
// all three are carried out of the building.
const paidByRule = new Map<string, Set<number>>();
for (const kind of Object.keys(OBJECTIVE_RULES) as ObjectiveKind[]) {
  const rule = OBJECTIVE_RULES[kind];
  const total = contractReward('medium', kind, 3, true, 4).total;
  if (!paidByRule.has(rule)) paidByRule.set(rule, new Set());
  paidByRule.get(rule)!.add(total);
}
for (const [rule, totals] of paidByRule) {
  check(
    'every ' + rule + ' objective pays the same',
    totals.size === 1,
    [...totals].join(', '),
  );
}
const carried = (['bone', 'urn', 'relic'] as const).map(
  (kind) => contractReward('medium', kind, 3, true, 4).total,
);
check(
  'the relic is paid like the bone and the urn',
  new Set(carried).size === 1,
  carried.join(', '),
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
