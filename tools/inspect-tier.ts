/**
 * The tier, the gear that plays by it, and the wallet that pays for it.
 *
 * A difficulty is only worth having if the game reads it: a tier that
 * changes nothing but the label is a lie the lobby tells. This checks the
 * whole chain - the table, the audit, the wiring, the resolvers, the
 * equipment, the shop, the board and the wallet - and it is where the claims
 * are proved rather than asserted.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-tier.ts
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  applyUpgrades,
  catalogueMismatches,
  createEquipmentSystem,
  TOOL_STATS,
} from '../src/game/equipment/index.js';
import type { EquipmentContext, EquipmentSystem } from '../src/game/equipment/index.js';
import {
  CHALLENGE_CHANGES,
  CHALLENGE_RULES,
  DIFFICULTY_ORDER,
  DIFFICULTY_PROFILES,
  consumableLifetime,
  contractOutcomeReward,
  contractReward,
  ghostEventInterval,
  readingMisleads,
  sanityDrainRate,
  startLoadoutFor,
  tierAudit,
  tierFor,
  tierTools,
  TIER_WIRING,
} from '../src/game/rules/index.js';
import type { TierProfile } from '../src/game/rules/index.js';
import { BASE_REWARD } from '../src/game/rules/reward.js';
import {
  deductionProgress,
  identifyGhost,
  identifyingEvidence,
  narrowGhosts,
  usefulEvidence,
} from '../src/game/deduction.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { drainSanity } from '../src/game/ghosts/behaviours.js';
import type { GhostContext } from '../src/game/ghosts/types.js';
import type { GhostDef } from '../src/game/data/schema.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import {
  createEconomy,
  publishPayout,
  payoutShare,
  TRUCK_KIT,
  UPGRADE_CATALOGUE,
  USES_PER_CONTAINER,
} from '../src/game/economy/index.js';
import type { Economy, EconomySnapshot } from '../src/game/economy/index.js';
import type { Difficulty } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function note(label: string, detail = ''): void {
  console.log('note ' + label + (detail ? ' - ' + detail : ''));
}

/* ------------------------------------------------------------ the repository */

/**
 * The root of the repository.
 *
 * The inspector is bundled into .tmp-inspect before it runs, so the root is
 * found by walking up from this file until the sources are there. That keeps
 * the wiring checks honest wherever the inspector is run from.
 */
const REPO_ROOT = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(resolve(dir, 'src/game/rules/difficulty.ts'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
})();

/** The source of a file in the repository. */
function sourceOf(file: string): string {
  const path = resolve(REPO_ROOT, file);
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf8');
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
  readonly smudgeStates: readonly { t: number; radius: number }[];
  readonly saltPileStates: readonly { resistance: number; radius: number }[];
  readonly protectionRadius: number;
  readonly appliedValues: Readonly<Record<string, number>>;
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

for (const difficulty of DIFFICULTY_ORDER) {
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
// S10: a tier whose hunt-threshold bonus is positive hunts sooner than the
// roster threshold - its lobby description must say so (easy's bonus is 0
// and needs no clause).
{
  const silent = DIFFICULTY_ORDER.filter(
    (d) =>
      DIFFICULTY_PROFILES[d].huntThresholdBonus > 0 &&
      !/sooner/.test(DIFFICULTY_PROFILES[d].description),
  );
  check(
    'every tier that hunts sooner says so in its description',
    silent.length === 0,
    silent.join(', '),
  );
}

// S32: every mechanical claim in the lobby descriptions, asserted against
// the profile fields the game actually reads (derived, not echoed):
//  - speed: ghostSpeed is the roaming multiplier main applies to the
//    ghost def (0.85 = 15% slower, 1.15 = 15% faster, 1.3 = 30% faster);
//  - gear: itemDecay scales consumable lifetimes via consumableLifetime
//    (0.75 = a third longer, 1.4 = 40% faster burn, 1.8 = almost twice);
//    the torch battery is NOT tier-decayed, so the claim must say
//    consumables, not gear;
//  - lies: evidenceMislead reads as one-in-N (5% = one in twenty, etc);
//  - challenge survival: paid per surviving investigator at full rate
//    (0.5 x base), not as a whole-team bonus.
{
  const claimLies: string[] = [];
  for (const d of DIFFICULTY_ORDER) {
    const p = DIFFICULTY_PROFILES[d];
    if (p.ghostSpeed < 1) {
      const pct = Math.round((1 - p.ghostSpeed) * 100);
      if (!p.description.includes(pct + '% slower')) {
        claimLies.push(d + ' speed claim: expected "' + pct + '% slower"');
      }
    } else if (p.ghostSpeed > 1) {
      const pct = Math.round((p.ghostSpeed - 1) * 100);
      if (!p.description.includes(pct + '% faster')) {
        claimLies.push(d + ' speed claim: expected "' + pct + '% faster"');
      }
    }
    if (p.itemDecay !== 1 && !p.description.includes('consumables')) {
      claimLies.push(
        d + ' gear claim must say consumables (battery is not tier-decayed)',
      );
    }
    if (d === 'easy' && p.evidenceMislead !== 0) claimLies.push('easy mislead not 0');
    if (
      d === 'medium' &&
      !(p.evidenceMislead === 0.05 && p.description.includes('one reading in twenty'))
    ) {
      claimLies.push('medium lie rate claim');
    }
    if (
      d === 'insane' &&
      !(p.evidenceMislead === 0.2 && p.description.includes('one reading in five'))
    ) {
      claimLies.push('insane lie rate claim');
    }
    if (
      d === 'challenge' &&
      !(p.evidenceMislead === 0.3 && p.description.includes('three readings in ten'))
    ) {
      claimLies.push('challenge lie rate claim');
    }
  }
  const challenge = DIFFICULTY_PROFILES.challenge;
  if (!/each survivor/.test(challenge.description)) {
    claimLies.push('challenge survival clause must be per-survivor');
  }
  if (!challenge.permadeath || !challenge.noMedication || !challenge.permanentHunt) {
    claimLies.push('challenge flags permadeath/noMedication/permanentHunt drifted');
  }
  check(
    'every mechanical claim in the tier descriptions matches the profile',
    claimLies.length === 0,
    claimLies.join('; '),
  );
}

console.log('\nTHE AUDIT');
for (const difficulty of DIFFICULTY_ORDER) {
  const lies = tierAudit(difficulty);
  check('the ' + difficulty + ' tier cannot lie', lies.length === 0, lies.join('; '));
}

/* ------------------------------------------------------------- the wiring */

console.log('\nTHE WIRING');
const missing: string[] = [];
for (const wiring of TIER_WIRING) {
  if (wiring.status === 'needs-parent') {
    note(
      'the ' + wiring.field + ' field is not read by the game yet',
      wiring.api ?? '',
    );
    continue;
  }
  for (const hop of wiring.hops) {
    const source = sourceOf(hop.file);
    if (!source) {
      missing.push(wiring.field + ': ' + hop.file + ' does not exist');
      continue;
    }
    if (!source.includes(hop.expression)) {
      missing.push(wiring.field + ': ' + hop.file + ' does not read it');
    }
  }
}
check(
  'every tier field is read by the layer that owns it',
  missing.length === 0,
  missing.join('; '),
);

const fieldsInTable = Object.keys(DIFFICULTY_PROFILES.easy).sort();
const fieldsWired = TIER_WIRING.map((wiring) => wiring.field).sort();
check(
  'the wiring table covers every field of the tier',
  fieldsInTable.join(',') === fieldsWired.join(','),
  fieldsInTable.filter((field) => !fieldsWired.includes(field)).join(', '),
);

/**
 * How much sanity a ghost takes off one investigator in a second.
 *
 * The ghost's own behaviour is driven, not a formula: the tier the contract
 * is played on is put on the ghost and the drain is measured.
 */
function ghostDrain(tier: TierProfile | undefined, distance: number): number {
  const player = {
    id: 'p1',
    pos: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity: 100,
    stamina: 100,
    flashlightOn: false,
    dead: false,
    carrying: null,
  };
  const ctx = {
    players: [player],
    emit: () => {},
  } as unknown as GhostContext;
  const def = {
    id: 'demon',
    name: 'Demon',
    evidence: [],
    speed: 1,
    aggression: 1,
    huntSanityThreshold: 0.5,
    difficulty: 3,
    abilities: {},
    sound: { idle: '', hunt: '', event: '' },
    tier,
  } as unknown as GhostDef;
  drainSanity(def, ctx, 1, { x: 0, y: 0, z: distance }, new Map());
  return 100 - player.sanity;
}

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
const drainMedium = ghostDrain(medium, 3);
const drainInsane = ghostDrain(insane, 3);
const drainChallenge = ghostDrain(challenge, 3);
check(
  'the ghost bleeds the team faster on a harder tier',
  drainMedium < drainInsane && drainInsane < drainChallenge,
  drainMedium.toFixed(2) +
    ' a second on medium, ' +
    drainInsane.toFixed(2) +
    ' on insane and ' +
    drainChallenge.toFixed(2) +
    ' on challenge',
);

/* ------------------------------------------------------------- challenge */

console.log('\nTHE SIX THINGS CHALLENGE CHANGES');
check(
  'challenge is written down as six changes',
  CHALLENGE_CHANGES.length === 6,
  CHALLENGE_CHANGES.map((change) => change.id).join(', '),
);

const challengeProfile = DIFFICULTY_PROFILES.challenge;
const mediumProfile = DIFFICULTY_PROFILES.medium;
for (const change of CHALLENGE_CHANGES) {
  const changed: string[] = [];
  const unknown: string[] = [];
  for (const field of change.fields) {
    const profileValue = (challengeProfile as unknown as Record<string, unknown>)[
      field
    ];
    const ruleValue = (CHALLENGE_RULES as unknown as Record<string, unknown>)[field];
    if (profileValue === undefined && ruleValue === undefined) {
      unknown.push(field);
      continue;
    }
    const mediumValue = (mediumProfile as unknown as Record<string, unknown>)[field];
    const different =
      mediumValue === undefined
        ? ruleValue !== undefined
        : profileValue !== mediumValue;
    if (different) changed.push(field);
  }
  check(
    'challenge changes ' + change.id,
    unknown.length === 0 && changed.length > 0,
    changed.length ? changed.join(', ') : 'nothing differs from the tier below',
  );
}

check(
  'the challenge kit is the whole roster minus the sanity pills',
  challengeProfile.startLoadout.length === TOOL_DEFS.length - 1 &&
    !challengeProfile.startLoadout.includes('pills') &&
    TOOL_DEFS.every(
      (tool) => tool.id === 'pills' || challengeProfile.startLoadout.includes(tool.id),
    ),
  challengeProfile.startLoadout.length + ' tools',
);
check(
  'the full loadout flag is computed from the kit that is handed out',
  challengeProfile.fullLoadout === true &&
    challengeProfile.startLoadout.length === TOOL_DEFS.length - 1,
);
check(
  'a tier that forbids the medicine does not hand out a pill',
  challengeProfile.noMedication === true &&
    !challengeProfile.startLoadout.includes('pills'),
);
check(
  'the challenge ghost never rests and comes as often as it can',
  challengeProfile.permanentHunt === true && challengeProfile.huntFrequency >= 1,
);
check(
  'challenge pays more than every other tier',
  contractReward('challenge', 'identify', 3, true, 4).total >
    contractReward('insane', 'identify', 3, true, 4).total &&
    contractReward('challenge', 'identify', 3, true, 4).survival >
      contractReward('insane', 'identify', 3, true, 4).survival,
  '$' +
    contractReward('challenge', 'identify', 3, true, 4).total +
    ' against $' +
    contractReward('insane', 'identify', 3, true, 4).total,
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

console.log('\nTHE BOARD AND THE LIE');
const progressWithoutLie = deductionProgress(roster, own);
const progressWithLie = deductionProgress(roster, [
  ...own.map((id) => ({ evidence: id })),
  { evidence: foreign ?? 'ball', unreliable: true },
]);
check(
  'a lie does not move the progress bar',
  progressWithoutLie === progressWithLie,
  progressWithoutLie.toFixed(3) + ' with and without the lie',
);
const hintsWithoutLie = usefulEvidence(roster, own);
const hintsWithLie = usefulEvidence(roster, [
  ...own.map((id) => ({ evidence: id })),
  { evidence: foreign ?? 'ball', unreliable: true },
]);
check(
  'a lie does not change the hints',
  hintsWithoutLie.join(',') === hintsWithLie.join(','),
  hintsWithoutLie.slice(0, 3).join(', '),
);
check(
  'a board with nothing but a lie is still empty of rulings',
  narrowGhosts(roster, [{ evidence: foreign ?? 'ball', unreliable: true }]).length ===
    roster.length &&
    deductionProgress(roster, [{ evidence: foreign ?? 'ball', unreliable: true }]) ===
      0,
);

console.log('\nTHE BOARD NEVER LIES');
let namedWrong = 0;
let contradictions = 0;
for (const g of roster) {
  const gOwn = identifyingEvidence(g);
  // Every reading the ghost does not have, on top of its own.
  for (const id of everyEvidence) {
    if (g.evidence.includes(id)) continue;
    const found = [...gOwn.map((e) => ({ evidence: e })), { evidence: id }];
    const named = identifyGhost(roster, found);
    contradictions++;
    // The board may name a different ghost here - one that fits every
    // reading - but it must never name one that contradicts a reading.
    if (!named) continue;
    const every = [...gOwn, id];
    if (!every.every((e) => named.evidence.includes(e))) namedWrong++;
  }
}
check(
  'the board never names a ghost the readings rule out',
  namedWrong === 0 && contradictions > 0,
  contradictions + ' contradictory boards checked, ' + namedWrong + ' named wrongly',
);

let namedEvery = 0;
for (const g of roster) {
  const named = identifyGhost(roster, identifyingEvidence(g));
  if (named && named.id === g.id) namedEvery++;
}
check(
  'the board names a ghost as soon as one is left',
  namedEvery >= roster.length - 4,
  namedEvery + ' of ' + roster.length + ' ghosts named by their own readings',
);

console.log('\nTHE BOARD ALWAYS POINTS FORWARD');
let stuck = 0;
let unhelpful = 0;
let ambiguous = 0;
for (const g of roster) {
  const gOwn = identifyingEvidence(g);
  // A board that has already named the ghost has nothing left to look for.
  if (identifyGhost(roster, gOwn)) continue;
  ambiguous++;
  const hints = usefulEvidence(roster, gOwn);
  if (hints.length === 0) stuck++;
  // The first hint must be a reading that rules at least one ghost out.
  const first = hints[0];
  if (first) {
    const survivors = narrowGhosts(roster, gOwn);
    const rules = survivors.filter((c) => !c.evidence.includes(first)).length;
    if (rules === 0) unhelpful++;
  }
}
check(
  'the board always has something to look for next',
  stuck === 0 && ambiguous > 0,
  ambiguous + ' boards still open, ' + stuck + ' of them with nothing to suggest',
);
check(
  'the first reading it suggests is one that narrows the field',
  unhelpful === 0,
  unhelpful + ' boards suggested a reading that rules nobody out',
);

console.log('\nTHE HINTS');
const twoReadings = ['uv', 'writing'];
const hinted = usefulEvidence(roster, twoReadings);
const survivors = narrowGhosts(roster, twoReadings);
const best = hinted[0];
const rulesOut = best ? survivors.filter((c) => !c.evidence.includes(best)).length : 0;
check(
  'the hint rules out the most ghosts of anything on offer',
  rulesOut > 0 &&
    hinted.every((id) => {
      const rules = survivors.filter((c) => !c.evidence.includes(id)).length;
      return rules <= rulesOut;
    }),
  (best ?? '?') + ' rules out ' + rulesOut + ' of ' + survivors.length,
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

/**
 * The wallet the game keeps between visits, the way the page keeps it:
 * the state is written down as JSON and read back into a fresh wallet.
 */
function saveAndRestore(economy: Economy): Economy {
  const stored = JSON.parse(JSON.stringify(economy.snapshot())) as EconomySnapshot;
  return createEconomy(stored);
}

const granted = wallet.grantKit(kit);
check('granting the kit refuses nothing', granted.length === 0, granted.join(', '));
check(
  'the wallet owns the whole roster minus the pills',
  toolIds.filter((id) => id !== 'pills').every((id) => (wallet.owned[id] ?? 0) > 0),
  toolIds.length - 1 + ' tools in the wallet',
);
check(
  'the wallet owns the kit and nothing else',
  (wallet.owned['pills'] ?? 0) === 0 &&
    Object.keys(wallet.owned).every((id) => kit.includes(id)),
  Object.keys(wallet.owned).length + ' tools in the wallet',
);

const reloaded = saveAndRestore(wallet);
check(
  'the kit survives a reload',
  kit.every((id) => reloaded.owned[id] === wallet.owned[id]),
  kit.length + ' tools come back with the counts they had',
);
check(
  'the wallet after a reload owns the roster minus the pills and nothing else',
  toolIds.filter((id) => id !== 'pills').every((id) => (reloaded.owned[id] ?? 0) > 0) &&
    (reloaded.owned['pills'] ?? 0) === 0,
  Object.keys(reloaded.owned).length + ' tools in the restored wallet',
);

const tierWallet = createEconomy(250);
tierWallet.grantKit(startLoadoutFor('challenge'));
check(
  'the wallet takes the kit from the tier table itself',
  kit.every((id) => (tierWallet.owned[id] ?? 0) > 0) &&
    (tierWallet.owned['pills'] ?? 0) === 0,
  startLoadoutFor('challenge').length + ' tools',
);
check(
  'the tier table and the wallet agree about the kit',
  startLoadoutFor('challenge').join(',') === kit.join(','),
);

const tierOwned = createEconomy(0);
tierOwned.grantKit(tierTools());
const tierReloaded = saveAndRestore(tierOwned);
check(
  'every tool a tier hands out survives a reload',
  tierTools().every((id) => (tierReloaded.owned[id] ?? 0) > 0),
  tierTools().length + ' tools',
);

const refused = createEconomy(0).grantKit(['not-a-tool']);
check(
  'a thing that is not a tool is refused, and the refusal is said out loud',
  refused.length === 1 && refused[0] === 'not-a-tool',
  refused.join(', '),
);

// Carry-limit truth: a wallet already at a tool's carry limit is not
// refused (the grant is recorded as fulfilled by ownership) and gains no
// stock - so the only refusals a kit grant can produce today are unknown
// ids. main surfaces whatever refusal list comes back, loudly.
{
  const full = createEconomy(1000);
  while (full.buy('salt')) {
    // fill to the carry limit
  }
  const atLimit = full.grantKit(['salt']);
  check(
    'granting a tool already at its carry limit refuses nothing and adds nothing',
    atLimit.length === 0 && full.owned['salt'] === 3,
    'salt owned ' + full.owned['salt'] + ', refused: ' + atLimit.join(', '),
  );
}

// Source proximity (the loadout module cannot be imported here): both
// enterMatch grant sites must capture the refused list and warn with the ids
// named, because the loadout is built from the kit lists whether the wallet
// granted them or not - silent refusal is inventory/wallet divergence.
{
  const loadoutSource = readFileSync('src/game/loadout.ts', 'utf8');
  const enterAt = loadoutSource.indexOf('const starterKit');
  const enterRegion = enterAt >= 0 ? loadoutSource.slice(enterAt, enterAt + 1800) : '';
  check(
    'enterMatch surfaces starter-kit refusals instead of discarding them',
    enterRegion.includes('grantKit(starterKit)') &&
      enterRegion.includes('console.warn') &&
      enterRegion.includes('refused'),
    'enterMatch grant sites in main.ts',
  );
  check(
    'enterMatch surfaces tier-kit refusals instead of discarding them',
    enterRegion.includes('grantKit(tierKit)') && enterRegion.includes('console.warn'),
    'enterMatch tier grant in main.ts',
  );
  check(
    'enterMatch toasts kit refusals where the player can see them',
    enterRegion.includes("t('toast.kitRefused'") &&
      enterRegion.includes('starterRefused.length > 0') &&
      enterRegion.includes('tierRefused.length > 0'),
    'toast.kitRefused at both grant sites in main.ts',
  );
}

// Single grant path (wave 34): grantTierKit used to swallow grantKit's
// refusal list inside the economy. It had no remaining callers (main
// grants through grantKit directly, surfaced above), so it is deleted -
// grantKit is the only way a kit enters a wallet, and its refusals are
// always returned to a caller who must look at them.
{
  const economySource = readFileSync('src/game/economy/economy.ts', 'utf8');
  const mainSource2 = readFileSync('src/main.ts', 'utf8');
  check(
    'grantTierKit is deleted: grantKit is the single grant path',
    !economySource.includes('grantTierKit') && !mainSource2.includes('grantTierKit'),
    'grantTierKit symbol in economy/main sources',
  );
  const tierRefused = createEconomy(0).grantKit([
    ...startLoadoutFor('challenge'),
    'not-a-tool',
  ]);
  check(
    'a refusal inside a tier kit propagates through the single path',
    tierRefused.length === 1 && tierRefused[0] === 'not-a-tool',
    tierRefused.join(', '),
  );
}

// Shop purchase refusals (wave 39): buy/upgrade return a bare boolean, so
// the refusal CLASS is derived at the main callback site from wallet
// state (maxed stock, insufficient cash, max rank) and toasted. The
// classes themselves, behaviourally, on a real wallet:
{
  const broke = createEconomy(0);
  const cashBefore = broke.money;
  const buyBroke = broke.buy('salt');
  const upBroke = broke.upgrade('salt');
  check(
    'buy and upgrade refuse on insufficient cash, wallet unchanged',
    buyBroke === false && upBroke === false && broke.money === cashBefore,
    'buy ' + buyBroke + ', upgrade ' + upBroke,
  );

  const maxed = createEconomy(1000);
  while (maxed.buy('salt')) {
    // fill to the carry limit
  }
  const buyMaxed = maxed.buy('salt');
  check(
    'buy refuses at the carry limit',
    buyMaxed === false && maxed.owned['salt'] === 3,
    'salt owned ' + maxed.owned['salt'],
  );

  const ranked = createEconomy(100000);
  while (ranked.upgrade('salt')) {
    // climb to max rank
  }
  check(
    'upgrade refuses at max rank',
    ranked.upgrade('salt') === false && ranked.upgradeCost('salt') === 0,
    'salt rank ' + ranked.levelOf('salt'),
  );

  // Source proximity: the shop callbacks in main must surface a refusal
  // with a shop.refused.* toast instead of the old silent else-missing.
  const mainSource3 = readFileSync('src/main.ts', 'utf8');
  const shopAt = mainSource3.indexOf('G.ui?.showShop(');
  const shopRegion = shopAt >= 0 ? mainSource3.slice(shopAt, shopAt + 1600) : '';
  check(
    'shop callbacks toast the refusal reason on a failed buy/upgrade',
    shopRegion.includes('shop.refused') && shopRegion.includes('toast('),
    'showShop callbacks in main.ts',
  );
}

/* -------------------------------------------------------------- the wallet */

console.log('\nTHE WALLET');
const team = [
  { id: 'a', alive: true },
  { id: 'b', alive: true },
  { id: 'c', alive: true },
  { id: 'd', alive: false },
];
// 1000 is one living investigator's whole award; 100 of it is the
// survival component a dead player does not take.
const split = publishPayout(1000, team, 'night-1', 100);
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

/* ------------------------------------------------------- the consumables */

console.log('\nTHE CONSUMABLES');
const shopper = createEconomy(250);
const saltBefore = shopper.usesLeft('salt');
const smudgeBefore = shopper.usesLeft('smudge');
check(
  'a wallet that has bought nothing has nothing to throw',
  saltBefore === 0 && smudgeBefore === 0,
  saltBefore + ' salt and ' + smudgeBefore + ' smudge',
);
const saltPrice = shopper.priceOf('salt');
const smudgePrice = shopper.priceOf('smudge');
shopper.buy('salt');
shopper.buy('smudge');
check(
  'buying salt raises the salt the player has',
  shopper.usesLeft('salt') === saltBefore + USES_PER_CONTAINER.salt,
  shopper.usesLeft('salt') + ' uses for $' + saltPrice,
);
check(
  'buying smudge raises the smudge the player has',
  shopper.usesLeft('smudge') === smudgeBefore + USES_PER_CONTAINER.smudge,
  shopper.usesLeft('smudge') + ' uses for $' + smudgePrice,
);
check(
  'the purchase costs the price on the shelf',
  shopper.money === 250 - saltPrice - smudgePrice,
  '$' + shopper.money + ' left',
);
const saltStock = shopper.usesLeft('salt');
let poured = 0;
while (shopper.spend('salt')) poured++;
check(
  'what the player has is what they can throw',
  poured === saltStock && shopper.usesLeft('salt') === 0,
  poured + ' pours out of ' + saltStock + ' uses',
);
check(
  'a throw the player has not paid for is refused',
  shopper.spend('salt') === false,
);
const shopReloaded = saveAndRestore(shopper);
check(
  'the uses come back with the wallet',
  shopReloaded.usesLeft('smudge') === shopper.usesLeft('smudge'),
  shopReloaded.usesLeft('smudge') + ' uses of smudge after the reload',
);

const truckWallet = createEconomy(0);
const refusedByTruck = truckWallet.grantKit(TRUCK_KIT);
check(
  'the truck hands the kit out and refuses nothing',
  refusedByTruck.length === 0,
  refusedByTruck.join(', '),
);
check(
  'the truck hands the kit to the wallet and not only to the hand',
  TRUCK_KIT.every((id) => (truckWallet.owned[id] ?? 0) > 0),
  TRUCK_KIT.length + ' tools in the wallet',
);
check(
  'the salt the truck hands out comes with the uses its container promises',
  truckWallet.usesLeft('salt') === USES_PER_CONTAINER.salt,
  truckWallet.usesLeft('salt') + ' uses of salt',
);
check(
  'salt the truck handed out can be thrown away',
  (truckWallet.spend('salt') === true &&
    truckWallet.spend('salt') === true &&
    truckWallet.spend('salt') === false) ||
    false,
  truckWallet.usesLeft('salt') + ' uses left',
);
truckWallet.grantKit(TRUCK_KIT);
check(
  'a second truck grant does not refill thrown salt',
  truckWallet.usesLeft('salt') === 0 &&
    (truckWallet.owned['salt'] ?? 0) === 1 &&
    (truckWallet.owned['crucifix'] ?? 0) === 1,
  truckWallet.usesLeft('salt') +
    ' uses, salt ' +
    (truckWallet.owned['salt'] ?? 0) +
    ', crucifix ' +
    (truckWallet.owned['crucifix'] ?? 0),
);
const truckReloaded = saveAndRestore(truckWallet);
check(
  'the uses the truck handed out survive a reload',
  truckReloaded.usesLeft('salt') === truckWallet.usesLeft('salt'),
  truckReloaded.usesLeft('salt') + ' uses of salt',
);
const tierTruck = createEconomy(0);
tierTruck.grantKit(startLoadoutFor('challenge'));
check(
  'the challenge kit hands the salt over with its uses as well',
  tierTruck.usesLeft('salt') === USES_PER_CONTAINER.salt &&
    tierTruck.usesLeft('smudge') === USES_PER_CONTAINER.smudge,
  tierTruck.usesLeft('salt') + ' salt and ' + tierTruck.usesLeft('smudge') + ' smudge',
);

/* ---------------------------------------------------------------- the curve */

console.log('\nTHE CURVE');
/**
 * The kinds of contract the lobby offers.
 *
 * The rules layer has seven kinds and three payout groups: identify pays the
 * base, the bone, the urn and the relic pay 1.45 of it (the relic since the
 * sealed-relic slice - evidence work plus the carry), and photo, smudge and
 * escape pay 1.2.
 */
const CONTRACT_KINDS = [
  'identify',
  'photo',
  'smudge',
  'bone',
  'urn',
  'relic',
  'escape',
] as const;
/** The ghost the curve is played with: the middle of the roster's ratings. */
const CURVE_GHOST = 3;
/** A full team, all of it standing. */
const FULL_TEAM = 4;

/**
 * What a night costs the investigator, at the prices the shop sells them.
 *
 * What an investigator buys for a night: a stick of incense to break a
 * hunt, a flame to hold the nerve, and a pill for a long run, at full
 * container prices. Kits are granted once ever and consumables deplete
 * until repurchased, so the curve below adjusts this to the standard-night
 * model (salt at half a container, pills at half on tiers that allow
 * them). The medicine does nothing on the tier that forbids it, so it is
 * not part of the night's cost there.
 */
function nightCost(difficulty: Difficulty): number {
  let total = 0;
  for (const id of ['smudge', 'candle', 'pills']) {
    if (id === 'pills' && difficulty === 'challenge') continue;
    const tool = TOOL_DEFS.find((entry) => entry.id === id);
    if (tool) total += tool.price;
  }
  return total;
}

/**
 * What the whole upgrade catalogue costs, at the prices the shop sells it.
 *
 * The tracks are the clone's own progression, so this is what the nights
 * have to pay for before the player has bought everything there is.
 */
const CATALOGUE_COST = UPGRADE_CATALOGUE.reduce((sum, level) => sum + level.cost, 0);

// The relic pays the bone/urn multiplier (1.45x), not the 1.2x group: same
// ghost and survivors, its award equals the bone's and beats the photo's.
{
  const relicTotal = contractReward(
    'medium',
    'relic',
    CURVE_GHOST,
    true,
    FULL_TEAM,
  ).total;
  const boneTotal = contractReward(
    'medium',
    'bone',
    CURVE_GHOST,
    true,
    FULL_TEAM,
  ).total;
  const photoTotal = contractReward(
    'medium',
    'photo',
    CURVE_GHOST,
    true,
    FULL_TEAM,
  ).total;
  check(
    'the relic pays the bone multiplier (1.45x), not the 1.2x group',
    relicTotal === boneTotal && relicTotal > photoTotal,
    'relic $' + relicTotal + ', bone $' + boneTotal + ', photo $' + photoTotal,
  );
}

for (const tier of DIFFICULTY_ORDER) {
  const cost = nightCost(tier);
  const parts = CONTRACT_KINDS.map((kind) => {
    const breakdown = contractReward(tier, kind, CURVE_GHOST, true, FULL_TEAM);
    return kind + ' $' + breakdown.total;
  });
  note(
    tier,
    parts.join(', ') +
      ' per living investigator - a standard night costs $' +
      (cost - (tier === 'challenge' ? 0 : 10) + 7.5),
  );
  // The floor, per-investigator truth (wave 14+27): contractReward's total
  // IS one living investigator's whole award - party size divides nothing.
  // Standard-night consumable model: smudge $15 + candle $15 + salt half a
  // container $7.50 (one pile a night, two uses a container) + pills half a
  // container $10 (challenge forbids pills, so $37.50 there). nightCost()
  // above prices smudge+candle+pills at full containers; adjust it to the
  // model: halves the pill, adds the salt. Nights to the whole catalogue
  // at each tier's identify net, computed from the real reward path:
  // easy 209-47.5 -> 31, medium 300-47.5 -> 20, insane 482-47.5 -> 12,
  // challenge 674-37.5 -> 8.
  const standardCost = cost - (tier === 'challenge' ? 0 : 10) + 7.5;
  const gross = contractReward(tier, 'identify', CURVE_GHOST, true, FULL_TEAM).total;
  const net = gross - standardCost;
  const catalogueNights = Math.ceil(CATALOGUE_COST / net);
  const expectedNights: Record<string, number> = {
    easy: 31,
    medium: 20,
    insane: 12,
    challenge: 8,
  };
  check(
    'the ' + tier + ' tier pays for the night it took, per investigator',
    net > 0 && catalogueNights === expectedNights[tier],
    '$' +
      gross +
      ' gross, $' +
      standardCost.toFixed(2) +
      ' consumables, net $' +
      net.toFixed(2) +
      ' - catalogue in ' +
      catalogueNights +
      ' such nights (expected ' +
      expectedNights[tier] +
      ')',
  );
}

/* ---------------------------------------------------------- the payout model */

console.log('\nTHE PAYOUT MODEL');
const wonNight = contractOutcomeReward('win', 'medium', 'identify', 3, 4);
const lostNight = contractOutcomeReward('loss', 'medium', 'identify', 3, 4);
const abandonedNight = contractOutcomeReward('abort', 'medium', 'identify', 3, 4);
check(
  'a night that was won pays what the model says',
  wonNight.paid &&
    wonNight.total === contractReward('medium', 'identify', 3, true, 4).total,
  '$' + wonNight.total,
);
check(
  'a night that was lost pays nothing at all',
  !lostNight.paid && lostNight.total === 0 && lostNight.breakdown.total === 0,
  lostNight.statement,
);
check(
  'a night that was abandoned pays nothing at all',
  !abandonedNight.paid &&
    abandonedNight.total === 0 &&
    abandonedNight.breakdown.total === 0,
  abandonedNight.statement,
);
check(
  'the breakdown of a night that paid nothing is all zeros',
  [lostNight.breakdown, abandonedNight.breakdown].every(
    (breakdown) =>
      breakdown.base === 0 &&
      breakdown.difficulty === 0 &&
      breakdown.objective === 0 &&
      breakdown.ghost === 0 &&
      breakdown.survival === 0,
  ),
);

// The challenge survival bonus: half the base award again, and it is paid
// by the same model as everything else.
const challengeWhole = contractReward('challenge', 'identify', 3, true, 4);
const challengeHalf = contractReward('challenge', 'identify', 3, true, 2);
check(
  'the challenge survival bonus is half the base award per investigator',
  challengeWhole.survival === Math.round(BASE_REWARD * CHALLENGE_RULES.survivalBonus),
  '$' + challengeWhole.survival + ' of a $' + BASE_REWARD + ' base award',
);
check(
  'the challenge survival bonus is paid by the same model as the rest',
  challengeWhole.total ===
    challengeWhole.base +
      challengeWhole.difficulty +
      challengeWhole.objective +
      challengeWhole.ghost +
      challengeWhole.survival,
  '$' + challengeWhole.total + ' in all',
);
check(
  'the breakdown survival component does not scale with survivors standing',
  challengeHalf.survival === challengeWhole.survival &&
    challengeHalf.total === challengeWhole.total,
  '$' +
    challengeWhole.survival +
    ' at 4 standing against $' +
    challengeHalf.survival +
    ' at 2',
);

// The host builds its payout from the outcome model, and it publishes
// nothing for a night that was not won. buildPayout moved with the
// payout-build seam into match-end.ts (finish-match consumes it).
const finishMatchSource = sourceOf('src/game/finish-match.ts');
const matchEndSource = sourceOf('src/game/match-end.ts');
const mainSource = sourceOf('src/main.ts');
const rewardSource = sourceOf('src/game/rules/reward.ts');
check(
  'the host builds its payout from the outcome model',
  matchEndSource.includes('contractOutcomeReward(') &&
    finishMatchSource.includes('buildPayout(view, callbacks, outcome, contractId)'),
);
check(
  'the host publishes nothing for a night that was not won',
  matchEndSource.includes('if (reward && !reward.paid) return null;'),
);
check(
  'the survival bonus is paid by the rules layer and nowhere else',
  rewardSource.includes('SURVIVAL_RATE[difficulty]') &&
    !finishMatchSource.includes('survivalBonus') &&
    !mainSource.includes('survivalBonus') &&
    !sourceOf('src/game/economy/economy.ts').includes('survivalBonus'),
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

/* --------------------------------------------------------------- the shop */

console.log('\nTHE SHOP IS HONEST');
/**
 * Every upgrade has to change what the tool DOES, not only what the sheet
 * says. Each of these drives the tool and measures the behaviour.
 */

/** The level the EMF needle settles on with a ghost at this distance. */
function emfLevel(levels: Record<string, number>, distance: number): number {
  const eq = gear();
  eq.setUpgrades(levels);
  eq.equip('emf');
  const ctx = makeContext({
    ghostDistance: distance,
    ghostPos: { x: 0, y: 0, z: distance },
  });
  for (let i = 0; i < 240; i++) eq.tick(1 / 60, ctx);
  const reading = eq.use('emf', ctx);
  return typeof reading?.value === 'number' ? reading.value : 0;
}

/** True when the UV light finds something at this distance. */
function uvFinds(levels: Record<string, number>, distance: number): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  const reading = eq.use(
    'uv',
    makeContext({
      ghostDistance: distance,
      ghostPos: { x: 0, y: 0, z: distance },
      signals: new Map([['uv', 1]]),
    }),
  );
  return Boolean(reading && !reading.negative);
}

/** True when the projector resolves a silhouette at this signal strength. */
function dotsResolve(levels: Record<string, number>, signal: number): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  const reading = eq.use('dots', makeContext({ signals: new Map([['dots', signal]]) }));
  return Boolean(reading && !reading.negative);
}

/** True when the camera frames the ghost at this distance. */
function cameraFrames(levels: Record<string, number>, distance: number): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  let photographed = false;
  const ctx = makeContext({
    ghostDistance: distance,
    ghostPos: { x: 0, y: 0, z: distance },
    ghostVisibleToCamera: true,
    signals: new Map([['ball', 1]]),
    emit: (event) => {
      if (event.kind === 'photograph') photographed = true;
    },
  });
  eq.use('camera', ctx);
  return photographed;
}

/** The metres of floor a salt pile covers. */
function saltRadius(level: number): number {
  const eq = gear();
  eq.setUpgrades({ salt: level });
  eq.use('salt', makeContext());
  return eq.saltPileStates[0]?.radius ?? 0;
}

/** The metres a crucifix protects. */
function crucifixRadius(level: number): number {
  const eq = gear();
  eq.setUpgrades({ crucifix: level });
  return eq.protectionRadius;
}

/** The sanity a pill restores. */
function pillRestore(level: number): number {
  let restored = 0;
  const eq = gear();
  eq.setUpgrades({ pills: level });
  eq.use(
    'pills',
    makeContext({ restoreSanity: (amount: number) => ((restored += amount), true) }),
  );
  return restored;
}

/** The chance the book picks the writing up at this signal strength. */
function bookPicksUp(levels: Record<string, number>, signal: number): boolean {
  const eq = gear();
  eq.setUpgrades(levels);
  const reading = eq.use(
    'book',
    makeContext({ signals: new Map([['writing', signal]]) }),
  );
  return Boolean(reading && !reading.negative);
}

/** The metres the smudge drives the ghost out of. */
function smudgeArea(level: number): number {
  const eq = gear();
  eq.setUpgrades({ smudge: level });
  eq.use('smudge', makeContext());
  return eq.smudgeStates[0]?.radius ?? 0;
}

/** The seconds a candle burns. */
function candleSeconds(level: number): number {
  const eq = gear();
  eq.setUpgrades({ candle: level });
  eq.use('candle', makeContext());
  return eq.candleStates[0]?.t ?? 0;
}

/** The seconds a smudge burns. */
function smudgeSeconds(level: number): number {
  const eq = gear();
  eq.setUpgrades({ smudge: level });
  eq.use('smudge', makeContext());
  return eq.smudgeStates[0]?.t ?? 0;
}

check(
  'a better EMF reader reaches level five from further away',
  emfLevel({}, 3) < 5 && emfLevel({ emf: 3 }, 3) === 5,
  'level ' + emfLevel({}, 3) + ' against level ' + emfLevel({ emf: 3 }, 3) + ' at 3 m',
);
check(
  'a better spirit box answers from further away',
  !spiritBoxAnswers({}, 5.5) && spiritBoxAnswers({ spiritbox: 3 }, 5.5),
  'at 5.5 m the level 0 box is silent and the level 3 box answers',
);
check(
  'a better thermometer freezes from further away',
  !thermometerFreezes({}, 4) && thermometerFreezes({ thermometer: 3 }, 4),
  'at 4 m the level 0 thermometer is warm and the level 3 one is not',
);
check(
  'a better UV light finds the ghost from further away',
  !uvFinds({}, 1.1) && uvFinds({ uv: 3 }, 1.1),
  'at 1.1 m the level 0 light finds nothing and the level 3 one does',
);
check(
  'a better projector resolves a weaker silhouette',
  !dotsResolve({}, 0.025) && dotsResolve({ dots: 3 }, 0.025),
  'the level 3 projector sees a silhouette the level 0 one misses',
);
check(
  'a better camera frames the ghost from further away',
  !cameraFrames({}, 12) && cameraFrames({ camera: 3 }, 12),
  'at 12 m the level 0 camera misses and the level 3 one does not',
);
check(
  'more salt covers more floor',
  saltRadius(3) > saltRadius(0),
  saltRadius(0).toFixed(2) + ' m against ' + saltRadius(3).toFixed(2) + ' m',
);
check(
  'a better crucifix protects further',
  crucifixRadius(3) > crucifixRadius(0),
  crucifixRadius(0).toFixed(1) + ' m against ' + crucifixRadius(3).toFixed(1) + ' m',
);
check(
  'more medicine restores more nerve',
  pillRestore(3) > pillRestore(0),
  pillRestore(0) + ' against ' + pillRestore(3),
);
check(
  'a better book picks the writing up more easily',
  !bookPicksUp({}, 0.028) && bookPicksUp({ book: 3 }, 0.028),
  'the level 3 book reads a faint scratch the level 0 one misses',
);
check(
  'a better smudge burns longer and drives the ghost further out',
  smudgeSeconds(3) > smudgeSeconds(0) && smudgeArea(3) > smudgeArea(0),
  smudgeSeconds(0) +
    ' s / ' +
    smudgeArea(0).toFixed(2) +
    ' m against ' +
    smudgeSeconds(3) +
    ' s / ' +
    smudgeArea(3).toFixed(2) +
    ' m',
);
check(
  'a better candle burns longer',
  candleSeconds(3) > candleSeconds(0),
  candleSeconds(0) + ' s against ' + candleSeconds(3) + ' s',
);

/* --------------------------------------------------------------- the camera */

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
