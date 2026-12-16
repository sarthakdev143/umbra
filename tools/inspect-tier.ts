/**
 * The tier, the gear that plays by it, and the wallet that pays for it.
 *
 * A difficulty is only worth having if the game reads it: a tier that
 * changes nothing but the label is a lie the lobby tells. This checks the
 * whole chain - the table, the resolvers, the equipment, the board and the
 * wallet - and it is where the claims are proved rather than asserted.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-tier.ts
 */

import {
  applyUpgrades,
  catalogueMismatches,
  createEquipmentSystem,
  TOOL_STATS,
} from '../src/game/equipment/index.js';
import type { EquipmentContext, EquipmentSystem } from '../src/game/equipment/index.js';
import {
  DIFFICULTY_PROFILES,
  consumableLifetime,
  ghostEventInterval,
  readingMisleads,
  sanityDrainRate,
  tierFor,
} from '../src/game/rules/index.js';
import type { TierProfile } from '../src/game/rules/index.js';
import { identifyingEvidence, narrowGhosts } from '../src/game/deduction.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import {
  createEconomy,
  publishPayout,
  payoutShare,
} from '../src/game/economy/index.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

/* ----------------------------------------------------------- the context */

/** A context an investigator could be holding. */
function makeContext(overrides: Partial<EquipmentContext> = {}): EquipmentContext {
  return {
    playerId: 'p1',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    dt: 1 / 60,
    time: 0,
    ghostPos: null,
    ghostDistance: Infinity,
    ghostVisible: false,
    flashlightOn: false,
    signals: new Map<string, number>(),
    sanity: 100,
    lineOfSight: () => true,
    distanceToProp: () => Infinity,
    nearestProp: () => null,
    random: () => 0.5,
    emit: () => {},
    deploySalt: () => true,
    burnSmudge: () => true,
    extinguishCandle: () => {},
    ...overrides,
  };
}

/** The parts of the equipment this inspector has to look at. */
interface Observable extends EquipmentSystem {
  readonly candleStates: readonly { t: number }[];
  readonly smudgeStates: readonly { t: number }[];
  readonly saltPileStates: readonly { resistance: number }[];
}

/** A fresh equipment system. */
function gear(): Observable {
  return createEquipmentSystem() as Observable;
}

/** How long a candle burns on this tier. */
function candleBurn(tier?: TierProfile): number {
  const eq = gear();
  eq.use('candle', makeContext({ tier }));
  return eq.candleStates[0]?.t ?? 0;
}

/** How long a smudge burns on this tier. */
function smudgeBurn(tier?: TierProfile): number {
  const eq = gear();
  eq.use('smudge', makeContext({ tier }));
  return eq.smudgeStates[0]?.t ?? 0;
}

/** How many passes of the ghost a salt pile survives on this tier. */
function saltResistance(tier?: TierProfile, level = 0): number {
  const eq = gear();
  eq.setUpgrades({ salt: level });
  eq.use('salt', makeContext({ tier }));
  return eq.saltPileStates[0]?.resistance ?? 0;
}

/** What a pill does on this tier. */
function takePill(tier?: TierProfile): { restored: number; label: string } {
  let restored = 0;
  const eq = gear();
  const reading = eq.use(
    'pills',
    makeContext({
      tier,
      restoreSanity: (amount: number) => {
        restored += amount;
        return true;
      },
    }),
  );
  return { restored, label: reading?.label ?? '' };
}

/**
 * Whether the spirit box answers a ghost at this distance.
 *
 * The ghost publishes its field over its own range, as the ghost layer
 * does, and the box is asked often enough for the window to come round.
 */
function spiritBoxAnswers(
  levels: Record<string, number>,
  distance: number,
  ghostEvidence?: readonly string[],
): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  eq.equip('spiritbox');
  const signals = new Map<string, number>();
  const published = Math.max(0, 1 - distance / 6);
  if (published > 0) signals.set('spiritbox', published);
  let n = 0;
  const ctx = makeContext({
    ghostDistance: distance,
    ghostPos: { x: 0, y: 0, z: distance },
    signals,
    ghostEvidence,
    // The window is long and the draw is generous, so what is measured is
    // the chance of an answer and not the luck of the moment.
    random: () => (n++ % 2 === 0 ? 0.9 : 0.05),
  });
  for (let i = 0; i < 240; i++) eq.tick(1 / 60, ctx);
  const reading = eq.use('spiritbox', ctx);
  return Boolean(reading && !reading.negative);
}

/** Whether the thermometer reads freezing with a ghost at this distance. */
function thermometerFreezes(levels: Record<string, number>, distance: number): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  eq.equip('thermometer');
  const signals = new Map<string, number>();
  const published = Math.max(0, 1 - distance / 9);
  if (published > 0) signals.set('freezing', published);
  const ctx = makeContext({
    ghostDistance: distance,
    ghostPos: { x: 0, y: 0, z: distance },
    signals,
  });
  for (let i = 0; i < 180; i++) eq.tick(1 / 60, ctx);
  const reading = eq.use('thermometer', ctx);
  return Boolean(reading && !reading.negative);
}

/* ------------------------------------------------------------ the table */

console.log('\nTHE TIER TABLE');
const easy = tierFor('easy');
const medium = tierFor('medium');
const insane = tierFor('insane');
const challenge = tierFor('challenge');

for (const difficulty of ['easy', 'medium', 'insane', 'challenge'] as const) {
  const profile = DIFFICULTY_PROFILES[difficulty];
  const tier = tierFor(difficulty);
  check(
    'the ' + difficulty + ' tier carries the numbers the table promises',
    tier.eventFrequency === profile.eventFrequency &&
      tier.sanityDrain === profile.sanityDrain &&
      tier.evidenceMislead === profile.evidenceMislead &&
      tier.itemDecay === profile.itemDecay &&
      tier.permanentHunt === profile.permanentHunt &&
      tier.noMedication === profile.noMedication,
    'events ' +
      tier.eventFrequency +
      ', drain ' +
      tier.sanityDrain +
      ', mislead ' +
      tier.evidenceMislead +
      ', decay ' +
      tier.itemDecay,
  );
}

check(
  'the easy tier is the forgiving one',
  easy.evidenceMislead === 0 && easy.noMedication === false && easy.itemDecay < 1,
  'decay ' + easy.itemDecay,
);
check(
  'the insane tier lies and burns the gear',
  insane.evidenceMislead > 0 && insane.itemDecay > 1,
  'mislead ' + insane.evidenceMislead + ', decay ' + insane.itemDecay,
);
check(
  'the challenge tier forbids the medicine and never stops hunting',
  challenge.noMedication === true && challenge.permanentHunt === true,
);
check(
  'the medium tier is the reference the others are measured against',
  medium.eventFrequency === 1 && medium.sanityDrain === 1 && medium.itemDecay === 1,
);

console.log('\nTHE RESOLVERS');
check(
  'the ghost works the world over faster on a harder tier',
  Math.abs(ghostEventInterval(challenge, 10) - 10 / 1.8) < 1e-9,
  ghostEventInterval(challenge, 10).toFixed(2) + ' s between events',
);
check(
  'the ghost bleeds nerve faster on a harder tier',
  Math.abs(sanityDrainRate(insane, 2) - 2.7) < 1e-9,
  sanityDrainRate(insane, 2).toFixed(2) + ' a second',
);
check(
  'a reading lies on the tiers that lie and on no other',
  readingMisleads(insane, 0.1) === true &&
    readingMisleads(insane, 0.3) === false &&
    readingMisleads(easy, 0.1) === false,
);
check(
  'a consumable lasts shorter on a harder tier',
  Math.abs(consumableLifetime(challenge, 180) - 100) < 1e-9,
  consumableLifetime(challenge, 180).toFixed(0) + ' s for a candle',
);

/* -------------------------------------------------------------- the gear */

console.log('\nTHE GEAR');
const candleBase = candleBurn();
const candleHard = candleBurn(challenge);
const smudgeBase = smudgeBurn();
const smudgeHard = smudgeBurn(challenge);
const saltBase = saltResistance(undefined, 5);
const saltHard = saltResistance(challenge, 5);
const pillBase = takePill();
const pillHard = takePill(insane);
const pillChallenge = takePill(challenge);

check(
  'a harder tier burns the candle down faster',
  candleHard < candleBase && Math.abs(candleHard - candleBase / 1.8) < 1e-6,
  candleBase + ' s against ' + candleHard.toFixed(0) + ' s',
);
check(
  'a harder tier burns the smudge down faster',
  smudgeHard < smudgeBase && Math.abs(smudgeHard - smudgeBase / 1.8) < 1e-6,
  smudgeBase + ' s against ' + smudgeHard.toFixed(0) + ' s',
);
check(
  'a harder tier wears the salt down faster',
  saltHard < saltBase,
  saltBase + ' passes of the ghost against ' + saltHard,
);
check(
  'the medicine does less on a harder tier',
  pillHard.restored < pillBase.restored && pillHard.restored > 0,
  pillBase.restored + ' against ' + pillHard.restored,
);
check(
  'a tier that forbids the medicine restores nothing and says so',
  pillChallenge.restored === 0 && pillChallenge.label.includes('nothing'),
  pillChallenge.label,
);
check(
  'without a tier the base game is unchanged',
  candleBase === 180 && smudgeBase === 60 && pillBase.restored === 30 && saltBase === 3,
  'candle ' + candleBase + ' s, smudge ' + smudgeBase + ' s, pill ' + pillBase.restored,
);

/* --------------------------------------------------------- the reading */

console.log('\nTHE READING THAT LIES');

/** The evidence each tool can really report. */
const TOOL_EVIDENCE: Record<string, string[]> = {
  emf: ['emf5'],
  spiritbox: ['spiritbox'],
  thermometer: ['freezing'],
  uv: ['uv', 'fingerprints', 'footprints'],
  dots: ['dots'],
  book: ['writing'],
  camera: ['ball'],
};

const liar = gear();
const lie = liar.use('thermometer', makeContext({ tier: insane, random: () => 0 }));
check(
  'a tier that lies produces an unreliable reading',
  lie !== null && lie.unreliable === true,
  lie ? lie.label : 'nothing at all',
);

const honest = gear();
const trueReading = honest.use(
  'thermometer',
  makeContext({ tier: insane, random: () => 0.9 }),
);
check(
  'the roll comes from the context, not from chance',
  trueReading !== null && trueReading.unreliable !== true,
  trueReading ? trueReading.label : 'nothing at all',
);

const noTier = gear();
const plainReading = noTier.use('thermometer', makeContext({ random: () => 0 }));
check(
  'without a tier no reading lies',
  plainReading !== null && plainReading.unreliable !== true,
);

const impossible: string[] = [];
for (const tool of Object.keys(TOOL_EVIDENCE)) {
  const eq = gear();
  const reading = eq.use(tool, makeContext({ tier: insane, random: () => 0 }));
  if (!reading) continue;
  if (!TOOL_EVIDENCE[tool].includes(reading.evidence))
    impossible.push(tool + ' reported ' + reading.evidence);
}
check(
  'every lie is a reading the same tool could really give',
  impossible.length === 0,
  impossible.join(', '),
);

/* ------------------------------------------------------------- the board */

console.log('\nTHE BOARD');
const roster = GHOST_ROSTER;
const ghost = roster.find((g) => g.id === 'demon') ?? roster[0];
const own = identifyingEvidence(ghost);
const everyEvidence = [
  'emf5',
  'spiritbox',
  'uv',
  'dots',
  'writing',
  'freezing',
  'ball',
  'fingerprints',
  'footprints',
];
const foreign = everyEvidence.find((id) => !ghost.evidence.includes(id));

const board = [
  ...own.map((id) => ({ evidence: id })),
  ...(foreign ? [{ evidence: foreign, unreliable: true }] : []),
];
const candidates = narrowGhosts(roster, board);
check(
  'an unreliable reading never rules the true ghost out',
  candidates.some((c) => c.id === ghost.id),
  ghost.name + ' is still one of ' + candidates.length + ' candidates',
);

const reliableOnly = narrowGhosts(roster, own);
check(
  'the reliable readings still narrow the field',
  reliableOnly.length < roster.length && reliableOnly.some((c) => c.id === ghost.id),
  reliableOnly.length + ' of ' + roster.length + ' remain',
);

if (foreign) {
  const oneReading = narrowGhosts(roster, [own[0]]);
  const withTheLie = narrowGhosts(roster, [
    { evidence: own[0] },
    { evidence: foreign, unreliable: true },
  ]);
  const ifItWereReliable = narrowGhosts(roster, [own[0], foreign]);
  check(
    'an unreliable reading does not narrow the field at all',
    withTheLie.length === oneReading.length &&
      withTheLie.some((c) => c.id === ghost.id),
    oneReading.length + ' candidates before and after the lie',
  );
  check(
    'the same reading would have ruled the ghost out if it were reliable',
    !ifItWereReliable.some((c) => c.id === ghost.id),
    'the lie points at ' + foreign,
  );
}

let ruledOut = 0;
let swept = 0;
for (const g of roster) {
  const gOwn = identifyingEvidence(g);
  for (const id of everyEvidence) {
    if (g.evidence.includes(id)) continue;
    swept++;
    const board2 = [
      ...gOwn.map((e) => ({ evidence: e })),
      { evidence: id, unreliable: true },
    ];
    if (!narrowGhosts(roster, board2).some((c) => c.id === g.id)) ruledOut++;
  }
}
check(
  'no unreliable reading rules any ghost out of the roster',
  ruledOut === 0 && swept > 0,
  swept + ' ghost and reading pairs checked, ' + ruledOut + ' ruled out',
);

/* ---------------------------------------------------------------- the kit */

console.log('\nTHE KIT');
const kit = DIFFICULTY_PROFILES.challenge.startLoadout;
const toolIds = TOOL_DEFS.map((t) => t.id);
check(
  'the challenge kit is the whole roster minus the sanity pills',
  kit.length === toolIds.length - 1 &&
    !kit.includes('pills') &&
    toolIds.every((id) => id === 'pills' || kit.includes(id)),
  kit.length + ' tools',
);
const wallet = createEconomy(250);
wallet.grantKit(kit);
check(
  'granting the kit puts the tools in the wallet',
  kit.every((id) => (wallet.owned[id] ?? 0) > 0),
);
check(
  'granting the kit costs nothing',
  wallet.money === 250,
  wallet.money + ' dollars left',
);

/* -------------------------------------------------------------- the wallet */

console.log('\nTHE WALLET');
const team = [
  { id: 'a', alive: true },
  { id: 'b', alive: true },
  { id: 'c', alive: true },
  { id: 'd', alive: false },
];
const split = publishPayout(1000, team, 'night-1');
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
const mine = createEconomy(0);
const paid = mine.applyPayout(split, 'a');
check(
  'the wallet takes its own share and nobody else is',
  paid === split.shares.a && mine.money === split.shares.a,
  mine.money + ' dollars',
);
const before = mine.money;
const again = mine.applyPayout(split, 'a');
check(
  'the same contract cannot be paid twice',
  mine.money === before && again === 0,
  mine.money + ' after a second payout of the same night',
);
const nextNight = mine.applyPayout(publishPayout(1000, team, 'night-2'), 'a');
check(
  'the next contract is paid',
  mine.money === before + split.shares.a && nextNight === split.shares.a,
  mine.money + ' after the second night',
);

/* -------------------------------------------------------- the catalogues */

console.log('\nTHE TWO CATALOGUES');
const mismatches = catalogueMismatches();
check(
  'the shop and the equipment agree about the upgrades',
  mismatches.length === 0,
  mismatches.map((m) => m.tool + '.' + m.stat + ' (' + m.problem + ')').join('; '),
);
const unchanged: string[] = [];
for (const tool of Object.keys(TOOL_STATS)) {
  const base = applyUpgrades({});
  const bought = applyUpgrades({ [tool]: 3 });
  const keys = Object.keys(base).filter((k) => k.startsWith(tool + '.'));
  if (!keys.some((k) => bought[k] !== base[k])) unchanged.push(tool);
}
check(
  'buying a level changes a number the tool reads',
  unchanged.length === 0,
  unchanged.join(', '),
);

/* ------------------------------------------------------------- the camera */

console.log('\nTHE CAMERA');
const blind = gear().use(
  'camera',
  makeContext({
    ghostVisibleToCamera: false,
    ghostDistance: 1,
    ghostPos: { x: 0, y: 0, z: 1 },
  }),
);
check(
  'a camera that cannot film reports nothing',
  blind !== null && blind.negative === true,
  blind ? blind.label : 'nothing at all',
);
const filming = gear().use(
  'camera',
  makeContext({
    ghostVisibleToCamera: true,
    ghostDistance: 1,
    ghostPos: { x: 0, y: 0, z: 1 },
  }),
);
check(
  'the camera never puts the projector evidence on the board',
  (blind?.evidence ?? '') !== 'dots' && (filming?.evidence ?? '') !== 'dots',
);
const orb = gear().use(
  'camera',
  makeContext({
    ghostVisibleToCamera: true,
    ghostDistance: 1,
    ghostPos: { x: 0, y: 0, z: 1 },
    signals: new Map([['ball', 1]]),
  }),
);
check(
  'the camera reports the ghost orb when the orb is on the feed',
  orb !== null && orb.evidence === 'ball' && !orb.negative,
  orb ? orb.label : 'nothing at all',
);

/* --------------------------------------------------------------- the reach */

console.log('\nTHE REACH');
const boxLevel0 = spiritBoxAnswers({}, 5.5);
const boxLevel3 = spiritBoxAnswers({ spiritbox: 3 }, 5.5);
check(
  'a level 3 spirit box answers from further away than a level 0 one',
  !boxLevel0 && boxLevel3,
  'at 5.5 m the level 0 box is silent and the level 3 box answers',
);
const coldLevel0 = thermometerFreezes({}, 4);
const coldLevel3 = thermometerFreezes({ thermometer: 3 }, 4);
check(
  'a level 3 thermometer freezes from further away than a level 0 one',
  !coldLevel0 && coldLevel3,
  'at 4 m the level 0 thermometer is warm and the level 3 one is not',
);

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' tier check(s) failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Every tier check passed.');
