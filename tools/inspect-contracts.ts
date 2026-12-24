/**
 * The contract generator: the promise a night makes, and the proof it holds.
 *
 * A contract says: this building, this ghost, this tier, this objective, this
 * money. The pieces used to be picked in different places with nothing
 * checking that the promise could be kept, so the contract generator now
 * builds the whole promise at once and refuses to hand over one it cannot
 * prove.
 *
 * This drives the generator over the whole space - every map, every tier,
 * every ghost, every kind of contract - and checks every contract it hands
 * back against the four proofs:
 *
 *   finishable  the objective can be completed in the building it was given
 *   solvable    the board names the ghost from the readings it leaves, and
 *               no other ghost fits those readings
 *   hauntable   the ghost has a room of its own there; a building with none
 *               of the ghost's rooms refuses the combination
 *   paid        the award is exactly what the rules pay for that night
 *
 * It also drives the generator into the combinations that cannot be made
 * honest, and checks that they are refused with a reason rather than
 * returned.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-contracts.ts
 */

import { readFileSync } from 'node:fs';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import {
  canWalkTo,
  clearOfProps,
  generateContract,
  reachFailure,
  readingObstacles,
  roomAtHeight,
} from '../src/game/contracts/index.js';
import type { Contract, ContractResult } from '../src/game/contracts/index.js';
import { createGhostController } from '../src/game/ghosts/index.js';
import {
  consistentGhosts,
  identifyGhost,
  identifyingEvidence,
} from '../src/game/deduction.js';
import { DIFFICULTY_ORDER } from '../src/game/rules/difficulty.js';
import { contractOutcomeReward, contractReward } from '../src/game/rules/reward.js';
import {
  createEconomy,
  payoutShare,
  publishPayout,
} from '../src/game/economy/index.js';
import { OBJECTIVE_KINDS, objectiveIsOffered } from '../src/game/objectives/rules.js';
import { objectivePool } from '../src/game/match.js';
import { generateLevel } from '../src/game/level/index.js';
import { createObjectiveSystem } from '../src/game/objectives/index.js';
import type { EvidenceId } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function note(label: string, detail = ''): void {
  console.log('note ' + label + (detail ? ' - ' + detail : ''));
}

/** A table of columns, padded so it can be read. */
function table(headers: string[], rows: string[][]): void {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? '').length)),
  );
  const line = (cells: string[]): string =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();
  console.log(line(headers));
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const row of rows) console.log(line(row));
}

/* ------------------------------------------------------------- the tables */

console.log('\nTHE TABLE');
check(
  'there are eight buildings to play in',
  MAP_SPECS.length === 8,
  MAP_SPECS.map((map) => map.id).join(', '),
);
check(
  'there are thirty ghosts to meet',
  GHOST_ROSTER.length === 30,
  GHOST_ROSTER.map((ghost) => ghost.id).join(', '),
);
check(
  'there are four tiers and seven kinds of contract',
  DIFFICULTY_ORDER.length === 4 && OBJECTIVE_KINDS.length === 7,
  DIFFICULTY_ORDER.join(', ') + ' / ' + OBJECTIVE_KINDS.join(', '),
);
for (const difficulty of DIFFICULTY_ORDER) {
  const pool = objectivePool(difficulty);
  const offered = OBJECTIVE_KINDS.filter((kind) =>
    objectiveIsOffered(kind, difficulty),
  );
  const same =
    pool.length === offered.length && pool.every((kind) => offered.includes(kind));
  check(
    'the ' + difficulty + ' pool and the objective table offer the same contracts',
    same,
    pool.join(', '),
  );
}

/* ------------------------------------------------------------ the buildings */

console.log('\nTHE BUILDINGS');

// The buildings are made once and kept, so the sweep does not build the same
// building over and over.
const LEVEL_SEED = 20251216;
const levels = new Map(
  MAP_SPECS.map((map) => [map.id, generateLevel(map, LEVEL_SEED)] as const),
);

// A ghost orb has to be pushed, and only a building that has a ball in it can
// push one. That is the one reading a building can or cannot produce.
const withOrb = MAP_SPECS.filter((map) =>
  levels.get(map.id)!.props.some((prop) => prop.kind === 'ball'),
);
console.log('');
table(
  ['building', 'ghost orb', 'rooms'],
  MAP_SPECS.map((map) => [
    map.id,
    withOrb.includes(map) ? 'yes' : 'no',
    String(levels.get(map.id)!.rooms.length),
  ]),
);
check(
  'every building has a ball in it, so every building can push a ghost orb',
  withOrb.length === MAP_SPECS.length,
  withOrb.length + ' of ' + MAP_SPECS.length + ' buildings',
);

// The ghosts whose name needs the ghost orb: only a building that can push
// one can name them, so an identify contract for them is only honest there.
const orbGhosts = GHOST_ROSTER.filter((ghost) =>
  identifyingEvidence(ghost).includes('ball'),
);
note(
  'the ghosts whose name needs the ghost orb',
  orbGhosts.length +
    ' of ' +
    GHOST_ROSTER.length +
    ': ' +
    orbGhosts.map((ghost) => ghost.id).join(', '),
);

// Every room of every building, and whether a pair of legs can reach it from
// the front door. A room nobody can walk to is a room an objective item can
// be placed in and never found, so this is measured rather than assumed.
console.log('\nTHE ROOMS');
const sealedRooms: string[] = [];
console.log('');
table(
  ['building', 'rooms', 'out of reach', 'which'],
  MAP_SPECS.map((map) => {
    const level = levels.get(map.id)!;
    const out: string[] = [];
    for (const room of level.rooms) {
      if (!canWalkTo(level, room, room.pos)) out.push(room.name);
    }
    if (out.length > 0) sealedRooms.push(map.id + ': ' + out.join(', '));
    return [map.id, String(level.rooms.length), String(out.length), out.join(', ')];
  }),
);
note(
  'the rooms an investigator cannot walk to from the front door',
  sealedRooms.length ? sealedRooms.join(' | ') : 'none',
);

// The objects the objective system places for a delivery contract. A
// contract is only finishable when the object can be walked to and picked up,
// so the placement is measured over a spread of seeds.
console.log('\nTHE OBJECTS');
const objectRows: string[][] = [];
let placed = 0;
let stranded = 0;
let insideProp = 0;
for (const map of MAP_SPECS) {
  const level = levels.get(map.id)!;
  for (const kind of ['bone', 'urn', 'relic', 'escape'] as const) {
    let bad = 0;
    let buried = 0;
    const reasons = new Map<string, number>();
    for (let n = 0; n < 12; n++) {
      const objectives = createObjectiveSystem();
      const item = objectives.spawn(kind, level, 5000 + n * 7919);
      if (!item) continue;
      placed++;
      const room = roomAtHeight(level, item.pos);
      const problem = room
        ? reachFailure(level, room, item.pos)
        : 'the object is not in a room';
      if (problem) {
        bad++;
        stranded++;
        reasons.set(problem, (reasons.get(problem) ?? 0) + 1);
      }
      if (room && !clearOfProps(level, room.floor, item.pos)) {
        buried++;
        insideProp++;
      }
    }
    objectRows.push([
      map.id,
      kind,
      '12',
      String(bad),
      [...reasons.keys()].join('; ') + (buried ? '; ' + buried + ' in a prop' : ''),
    ]);
  }
}
console.log('');
table(['building', 'object', 'placed', 'out of reach', 'why'], objectRows);
note(
  'the objective objects that were placed where nobody can reach them',
  stranded + ' of ' + placed + ' placements',
);
note(
  'the objective objects that were placed inside a prop footprint',
  insideProp + ' of ' + placed + ' placements',
);

/* ---------------------------------------------------------- the contracts */

console.log('\nTHE CONTRACTS');

const contracts: Contract[] = [];
const refusedReasons = new Map<string, number>();
let refusedTotal = 0;

/** Keep a contract and remember what the generator turned down on the way. */
function keep(result: ContractResult, what: string): boolean {
  for (const refusal of result.refused) {
    refusedTotal++;
    refusedReasons.set(refusal.reason, (refusedReasons.get(refusal.reason) ?? 0) + 1);
  }
  if (!result.ok) {
    refusedTotal++;
    refusedReasons.set(
      result.refusal.reason,
      (refusedReasons.get(result.refusal.reason) ?? 0) + 1,
    );
    note('refused ' + what, result.refusal.reason);
    return false;
  }
  contracts.push(result.contract);
  return true;
}

// The whole space: every building, every tier, every kind of contract that
// tier offers.
let sweep = 0;
for (const map of MAP_SPECS) {
  for (const difficulty of DIFFICULTY_ORDER) {
    for (const objective of objectivePool(difficulty)) {
      sweep++;
      const result = generateContract({
        seed: 20251216 + sweep * 37,
        levelSeed: LEVEL_SEED,
        difficulty,
        mapId: map.id,
        objective,
      });
      keep(result, map.id + ' / ' + difficulty + ' / ' + objective);
    }
  }
}

// Every ghost: pinned, with the building and the kind of contract left to
// the generator.
for (const ghost of GHOST_ROSTER) {
  sweep++;
  const result = generateContract({
    seed: 20251216 + sweep * 37,
    levelSeed: LEVEL_SEED,
    difficulty: 'medium',
    ghostId: ghost.id,
  });
  keep(result, ghost.id);
}

// A thicker sample: two more contracts per building and tier.
for (const map of MAP_SPECS) {
  for (const difficulty of DIFFICULTY_ORDER) {
    for (let n = 0; n < 2; n++) {
      sweep++;
      const result = generateContract({
        seed: 700000 + sweep * 13,
        levelSeed: LEVEL_SEED,
        difficulty,
        mapId: map.id,
      });
      keep(result, map.id + ' / ' + difficulty + ' / extra ' + n);
    }
  }
}

// The CI night: seed 20251214, tanglewood, medium, identify - the night the
// browser suite plays, and the one that regressed when a signature prop sat
// on the room centre the ball proof asked about. Every ghost is tried because
// the host draws its ghost at random; the ones whose name needs the ball are
// the ones that exercise the ball-reading proof.
const CI_SEED = 20251214;
const ciProblems: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const result = generateContract({
    seed: CI_SEED,
    difficulty: 'medium',
    mapId: 'tanglewood',
    ghostId: ghost.id,
    objective: 'identify',
    survivors: 4,
  });
  if (!result.ok) ciProblems.push(ghost.id + ': ' + result.refusal.reason);
}
check(
  'the CI night (tanglewood / medium / identify / seed 20251214) can be finished for every ghost',
  ciProblems.length === 0,
  ciProblems.length
    ? ciProblems.slice(0, 3).join(' | ')
    : GHOST_ROSTER.length + ' ghosts proved',
);

// The wide sweep: the ball-reading proof must never refuse a building it can
// actually be played in. One orb ghost pins the identify contract onto the
// ball path, and the sweep is run twice: many contract seeds against the
// shared building, then many distinct building layouts per map.
const SWEEP_SEEDS = 200;
const sweepReasons = new Map<string, number>();
let sweepOk = 0;
let sweepRefused = 0;
const ballGhost = GHOST_ROSTER.find((ghost) =>
  identifyingEvidence(ghost).includes('ball'),
)!;
for (const map of MAP_SPECS) {
  for (let n = 0; n < SWEEP_SEEDS; n++) {
    const seed = 20250000 + n * 7919;
    const result = generateContract({
      seed,
      levelSeed: LEVEL_SEED,
      difficulty: 'medium',
      mapId: map.id,
      ghostId: ballGhost.id,
      objective: 'identify',
      survivors: 4,
    });
    if (result.ok) sweepOk++;
    else {
      sweepRefused++;
      const key = map.id + ': ' + result.refusal.reason;
      sweepReasons.set(key, (sweepReasons.get(key) ?? 0) + 1);
    }
  }
}
check(
  'no placement-reachability refusal across a wide contract seed sweep',
  sweepRefused === 0,
  sweepRefused === 0
    ? sweepOk +
        ' contracts across ' +
        MAP_SPECS.length +
        ' buildings x ' +
        SWEEP_SEEDS +
        ' contract seeds'
    : [...sweepReasons.entries()]
        .slice(0, 3)
        .map(([reason, count]) => count + ' x ' + reason)
        .join(' | '),
);

const LAYOUT_SEEDS = 12;
const layoutReasons = new Map<string, number>();
let layoutOk = 0;
let layoutRefused = 0;
const perMapLayout: string[] = [];
for (const map of MAP_SPECS) {
  let mapRefused = 0;
  for (let n = 0; n < LAYOUT_SEEDS; n++) {
    const seed = 31000000 + n * 104729;
    const result = generateContract({
      seed,
      difficulty: 'medium',
      mapId: map.id,
      ghostId: ballGhost.id,
      objective: 'identify',
      survivors: 4,
    });
    if (result.ok) layoutOk++;
    else {
      layoutRefused++;
      mapRefused++;
      const key = map.id + ': ' + result.refusal.reason;
      layoutReasons.set(key, (layoutReasons.get(key) ?? 0) + 1);
    }
  }
  perMapLayout.push(map.id + ': ' + mapRefused + ' refused');
}
check(
  'no placement-reachability refusal across a wide building layout sweep',
  layoutRefused === 0,
  layoutRefused === 0
    ? layoutOk +
        ' contracts across ' +
        MAP_SPECS.length +
        ' buildings x ' +
        LAYOUT_SEEDS +
        ' layouts (' +
        perMapLayout.join(', ') +
        ')'
    : [...layoutReasons.entries()]
        .slice(0, 3)
        .map(([reason, count]) => count + ' x ' + reason)
        .join(' | '),
);

// The default way in: the contract seed builds the building too.
const defaultSeed = generateContract({ seed: 991, difficulty: 'medium' });
keep(defaultSeed, 'the default seed path');

check(
  'the generator produced at least two hundred contracts',
  contracts.length >= 200,
  contracts.length + ' contracts from ' + sweep + ' requests',
);

/* ------------------------------------------------------------- the proofs */

console.log('\nTHE PROOFS');

const notFinishable: string[] = [];
const notSolvable: string[] = [];
const notHonestAboutHaunting: string[] = [];
const notPaid: string[] = [];
const offPool: string[] = [];
const noItem: string[] = [];
const badTools: string[] = [];

for (const contract of contracts) {
  const label =
    contract.mapId +
    ' / ' +
    contract.difficulty +
    ' / ' +
    contract.objective +
    ' / ' +
    contract.ghostId;

  const finishable = contract.proofs.find((proof) => proof.id === 'finishable');
  if (!finishable || !finishable.ok) {
    notFinishable.push(label + ': ' + (finishable?.detail ?? 'no proof'));
  }

  const solvable = contract.proofs.find((proof) => proof.id === 'solvable');
  if (!solvable || !solvable.ok) {
    notSolvable.push(label + ': ' + (solvable?.detail ?? 'no proof'));
  }

  const hauntable = contract.proofs.find((proof) => proof.id === 'hauntable');
  if (!hauntable || !hauntable.ok) {
    notHonestAboutHaunting.push(label + ': ' + (hauntable?.detail ?? 'no proof'));
  }

  const paid = contract.proofs.find((proof) => proof.id === 'paid');
  if (!paid || !paid.ok) notPaid.push(label + ': ' + (paid?.detail ?? 'no proof'));

  if (!objectivePool(contract.difficulty).includes(contract.objective)) {
    offPool.push(label);
  }

  // A delivery contract has an object in the world, and it is in a room an
  // investigator can walk to.
  if (
    contract.objective === 'bone' ||
    contract.objective === 'urn' ||
    contract.objective === 'relic' ||
    contract.objective === 'escape'
  ) {
    if (!contract.item || !contract.item.reachable) noItem.push(label);
  }

  // Every tool the contract needs is a tool the game has.
  for (const tool of contract.requiredTools) {
    if (!TOOL_DEFS.some((entry) => entry.id === tool))
      badTools.push(label + ': ' + tool);
  }
}

check(
  'every contract can be finished in the building it was given',
  notFinishable.length === 0,
  notFinishable.length
    ? notFinishable.slice(0, 3).join(' | ')
    : contracts.length + ' contracts',
);
check(
  'every contract is solvable from its own readings',
  notSolvable.length === 0,
  notSolvable.length
    ? notSolvable.slice(0, 3).join(' | ')
    : contracts.length + ' contracts',
);
check(
  'every contract is honest about the ghost haunting the building',
  notHonestAboutHaunting.length === 0,
  notHonestAboutHaunting.length
    ? notHonestAboutHaunting.slice(0, 3).join(' | ')
    : contracts.length + ' contracts',
);
check(
  "every contract is paid the rules' money",
  notPaid.length === 0,
  notPaid.length ? notPaid.slice(0, 3).join(' | ') : contracts.length + ' contracts',
);
check(
  'no contract offers a kind of contract its tier does not',
  offPool.length === 0,
  offPool.length
    ? offPool.slice(0, 3).join(' | ')
    : "every objective is in its tier's pool",
);
check(
  'every delivery contract puts its object somewhere an investigator can reach',
  noItem.length === 0,
  noItem.length
    ? noItem.slice(0, 3).join(' | ')
    : 'every item is in a room and in reach',
);
check(
  'every tool a contract needs is a tool the game has',
  badTools.length === 0,
  badTools.length ? badTools.slice(0, 3).join(' | ') : 'every tool is in the catalogue',
);

// A contract that names a reading the building cannot produce says so, in
// plain words, rather than leaving the team to find out.
const unspoken: string[] = [];
let noted = 0;
for (const contract of contracts) {
  if (contract.levelSeed !== LEVEL_SEED) continue;
  const level = levels.get(contract.mapId);
  if (!level) continue;
  const obstacles = readingObstacles(level, contract.evidence);
  if (obstacles.length === 0) {
    if (contract.readingNote) unspoken.push(contract.mapId + ': a note about nothing');
    continue;
  }
  noted++;
  if (!contract.readingNote) {
    unspoken.push(contract.mapId + ' / ' + contract.ghostId + ': nothing said');
    continue;
  }
  for (const obstacle of obstacles) {
    if (!contract.readingNote.includes(obstacle.reading)) {
      unspoken.push(
        contract.mapId + ' / ' + contract.ghostId + ': ' + obstacle.reading,
      );
    }
  }
}
check(
  'a contract that cannot produce a reading says so plainly',
  unspoken.length === 0,
  unspoken.length
    ? unspoken.slice(0, 3).join(' | ')
    : noted + ' contracts carry the note',
);

/* ---------------------------------------------------------------- the board */

console.log('\nTHE BOARD');

const misnamed: string[] = [];
const others: string[] = [];
for (const contract of contracts) {
  const named = identifyGhost(GHOST_ROSTER, contract.identifying);
  if (!named || named.id !== contract.ghostId) {
    misnamed.push(
      contract.mapId +
        ' / ' +
        contract.objective +
        ' / ' +
        contract.ghostId +
        ' -> ' +
        (named ? named.id : 'nobody'),
    );
  }
  const fitting = consistentGhosts(GHOST_ROSTER, contract.identifying);
  if (fitting.length !== 1) {
    others.push(contract.ghostId + ' fits ' + fitting.length + ' ghosts');
  }
}
check(
  "the board names the ghost from the contract's own readings",
  misnamed.length === 0,
  misnamed.length
    ? misnamed.slice(0, 3).join(' | ')
    : contracts.length + ' contracts named',
);
check(
  'no other ghost fits the readings the contract leaves behind',
  others.length === 0,
  others.length ? others.slice(0, 3).join(' | ') : 'one ghost fits every contract',
);

// The readings a contract promises are the ones the board rules with.
const promised = contracts.every((contract) =>
  contract.identifying.every((reading: EvidenceId) =>
    contract.evidence.includes(reading),
  ),
);
check(
  'every contract promises the readings its board rules with',
  promised,
  "the identifying readings come from the ghost's own roster entry",
);

// Every ghost in the roster can be named, if the team gathers the readings
// its contract names.
const unnamed: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const named = identifyGhost(GHOST_ROSTER, identifyingEvidence(ghost));
  if (named && named.id === ghost.id) continue;
  const withTells = consistentGhosts(GHOST_ROSTER, ghost.evidence);
  if (withTells.length === 1) continue;
  unnamed.push(ghost.id);
}
check(
  'every ghost in the roster can be named on the board',
  unnamed.length === 0,
  unnamed.length ? unnamed.join(', ') : 'all thirty can be named',
);

/* -------------------------------------------------------------- the payout */

console.log('\nTHE PAYOUT');

const wrongMoney: string[] = [];
for (const contract of contracts) {
  const expected = contractReward(
    contract.difficulty,
    contract.objective,
    contract.ghostDifficulty,
    true,
    contract.survivors,
  );
  const same =
    expected.total === contract.award.total &&
    expected.base === contract.award.base &&
    expected.difficulty === contract.award.difficulty &&
    expected.objective === contract.award.objective &&
    expected.ghost === contract.award.ghost &&
    expected.survival === contract.award.survival;
  if (!same) {
    wrongMoney.push(
      contract.mapId +
        ' / ' +
        contract.difficulty +
        ' / ' +
        contract.objective +
        ' / ' +
        contract.ghostId +
        ': ' +
        contract.award.total +
        ' against ' +
        expected.total,
    );
  }
}
check(
  'every award is exactly what contractReward pays',
  wrongMoney.length === 0,
  wrongMoney.length
    ? wrongMoney.slice(0, 3).join(' | ')
    : contracts.length + ' contracts paid',
);

/*
 * The same money, worked out by hand from reward.ts read as a spec - not by
 * calling it. Base 240; tier multipliers easy 0.7 / medium 1 / insane 1.6 /
 * challenge 2.1; objective multipliers identify 1 / photo 1.2; a ghost
 * rating of 3 contributes x1.1 (0.8 + 3*0.1); survival is 240 x the tier
 * rate (0.10 / 0.15 / 0.25 / 0.50) at the FULL rate regardless of how many
 * players are standing - the award is per investigator, so survivors=1
 * pays exactly what survivors=4 pays. Each step rounds as the rules round
 * their increments, so a total is round(240*tier*obj*1.1) +
 * round(240*rate). If these literals and the rules ever part
 * company, this table - not the rules - is the witness that says so.
 */
const EXPECTED_PAYOUTS: readonly {
  tier: (typeof DIFFICULTY_ORDER)[number];
  objective: 'identify' | 'photo';
  survivors: number;
  expected: number;
}[] = [
  // easy/identify/4: round(240*.7*1*1.1)=185, + round(240*.10)=24 -> 209
  { tier: 'easy', objective: 'identify', survivors: 4, expected: 209 },
  // easy/identify/1: 185 + 24 (survival at full rate, survivors aside) -> 209
  { tier: 'easy', objective: 'identify', survivors: 1, expected: 209 },
  // easy/photo/4: round(240*.7*1.2*1.1)=222, + 24 -> 246
  { tier: 'easy', objective: 'photo', survivors: 4, expected: 246 },
  // easy/photo/1: 222 + 24 -> 246
  { tier: 'easy', objective: 'photo', survivors: 1, expected: 246 },
  // medium/identify/4: round(240*1*1*1.1)=264, + round(240*.15)=36 -> 300
  { tier: 'medium', objective: 'identify', survivors: 4, expected: 300 },
  // medium/identify/1: 264 + 36 -> 300
  { tier: 'medium', objective: 'identify', survivors: 1, expected: 300 },
  // medium/photo/4: round(240*1*1.2*1.1)=317, + 36 -> 353
  { tier: 'medium', objective: 'photo', survivors: 4, expected: 353 },
  // medium/photo/1: 317 + 36 -> 353
  { tier: 'medium', objective: 'photo', survivors: 1, expected: 353 },
  // insane/identify/4: round(240*1.6*1*1.1)=422, + round(240*.25)=60 -> 482
  { tier: 'insane', objective: 'identify', survivors: 4, expected: 482 },
  // insane/identify/1: 422 + 60 -> 482
  { tier: 'insane', objective: 'identify', survivors: 1, expected: 482 },
  // insane/photo/4: round(240*1.6*1.2*1.1)=507, + 60 -> 567
  { tier: 'insane', objective: 'photo', survivors: 4, expected: 567 },
  // insane/photo/1: 507 + 60 -> 567
  { tier: 'insane', objective: 'photo', survivors: 1, expected: 567 },
  // challenge/identify/4: round(240*2.1*1*1.1)=554, + round(240*.50)=120 -> 674
  { tier: 'challenge', objective: 'identify', survivors: 4, expected: 674 },
  // challenge/identify/1: 554 + 120 -> 674
  { tier: 'challenge', objective: 'identify', survivors: 1, expected: 674 },
  // challenge/photo/4: round(240*2.1*1.2*1.1)=665, + 120 -> 785
  { tier: 'challenge', objective: 'photo', survivors: 4, expected: 785 },
  // challenge/photo/1: 665 + 120 -> 785
  { tier: 'challenge', objective: 'photo', survivors: 1, expected: 785 },
];
const payoutMismatches: string[] = [];
for (const row of EXPECTED_PAYOUTS) {
  const actual = contractOutcomeReward(
    'win',
    row.tier,
    row.objective,
    3,
    row.survivors,
  ).total;
  if (actual !== row.expected) {
    payoutMismatches.push(
      row.tier +
        '/' +
        row.objective +
        '/' +
        row.survivors +
        ': rules pay ' +
        actual +
        ', hand-worked table says ' +
        row.expected,
    );
  }
}
check(
  'the rules pay the hand-worked table, tier by tier, kind by kind',
  payoutMismatches.length === 0,
  payoutMismatches.length
    ? payoutMismatches.slice(0, 3).join(' | ')
    : EXPECTED_PAYOUTS.length + ' hand-worked entries agree',
);

// The published split is what a wallet credits: one generated contract's id
// travels onto the payout, and a fresh wallet's delta is exactly the share.
const roundTripContract = contracts[0];
const published = publishPayout(
  roundTripContract.award.total,
  [
    { id: 'a', alive: true },
    { id: 'b', alive: true },
  ],
  roundTripContract.id,
);
const roundTripWallet = createEconomy(0);
const roundTripShare = payoutShare(published, 'a');
const roundTripPaid = roundTripWallet.applyPayout(published, 'a');
const roundTripAgain = roundTripWallet.applyPayout(published, 'a');
check(
  'a published payout credits a fresh wallet by exactly its share, once',
  roundTripPaid === roundTripShare &&
    roundTripWallet.money === roundTripShare &&
    roundTripAgain === 0,
  roundTripWallet.money + ' credited of ' + roundTripShare + ' promised',
);

/* ------------------------------------------------------------- the coverage */

console.log('\nTHE COVERAGE');

const perMapTier = new Map<string, number>();
const perMap = new Map<string, number>();
const perTier = new Map<string, number>();
const perGhost = new Map<string, number>();
const perObjective = new Map<string, number>();
let haunting = 0;
let plain = 0;

for (const contract of contracts) {
  const mapTier = contract.mapId + ' / ' + contract.difficulty;
  perMapTier.set(mapTier, (perMapTier.get(mapTier) ?? 0) + 1);
  perMap.set(contract.mapId, (perMap.get(contract.mapId) ?? 0) + 1);
  perTier.set(contract.difficulty, (perTier.get(contract.difficulty) ?? 0) + 1);
  perGhost.set(contract.ghostId, (perGhost.get(contract.ghostId) ?? 0) + 1);
  perObjective.set(contract.objective, (perObjective.get(contract.objective) ?? 0) + 1);
  if (contract.hauntRoom) haunting++;
  else plain++;
}

console.log('');
table(
  ['building', ...DIFFICULTY_ORDER, 'total'],
  MAP_SPECS.map((map) => [
    map.id,
    ...DIFFICULTY_ORDER.map((tier) =>
      String(perMapTier.get(map.id + ' / ' + tier) ?? 0),
    ),
    String(perMap.get(map.id) ?? 0),
  ]),
);

console.log('');
table(
  ['kind of contract', 'contracts'],
  OBJECTIVE_KINDS.map((kind) => [kind, String(perObjective.get(kind) ?? 0)]),
);

console.log('');
table(
  ['ghost', 'contracts', 'the readings that name it'],
  GHOST_ROSTER.map((ghost) => {
    const contract = contracts.find((entry) => entry.ghostId === ghost.id);
    return [
      ghost.id,
      String(perGhost.get(ghost.id) ?? 0),
      contract ? contract.identifying.join(', ') : '-',
    ];
  }),
);

check(
  'every building produced contracts',
  MAP_SPECS.every((map) => (perMap.get(map.id) ?? 0) > 0),
  MAP_SPECS.map((map) => map.id + ': ' + (perMap.get(map.id) ?? 0)).join(', '),
);
check(
  'every tier produced contracts',
  DIFFICULTY_ORDER.every((tier) => (perTier.get(tier) ?? 0) > 0),
  DIFFICULTY_ORDER.map((tier) => tier + ': ' + (perTier.get(tier) ?? 0)).join(', '),
);
check(
  'every ghost played a part in a contract',
  GHOST_ROSTER.every((ghost) => (perGhost.get(ghost.id) ?? 0) > 0),
  GHOST_ROSTER.filter((ghost) => (perGhost.get(ghost.id) ?? 0) === 0)
    .map((ghost) => ghost.id)
    .join(', ') || 'all thirty',
);
check(
  'every kind of contract was on offer at least once',
  OBJECTIVE_KINDS.every((kind) => (perObjective.get(kind) ?? 0) > 0),
  OBJECTIVE_KINDS.map((kind) => kind + ': ' + (perObjective.get(kind) ?? 0)).join(', '),
);
check(
  'most contracts put the ghost in a room of its own',
  haunting > contracts.length / 2,
  haunting + ' haunt a room of their own, ' + plain + ' were issued without one',
);

/* ------------------------------------------------------------- the refusals */

console.log('\nTHE REFUSALS');

const orbGhost = GHOST_ROSTER.find((ghost) =>
  identifyingEvidence(ghost).includes('ball'),
);
const orbMap = MAP_SPECS.find((map) => !withOrb.includes(map));
if (orbGhost && orbMap) {
  const impossible = generateContract({
    seed: 4242,
    levelSeed: LEVEL_SEED,
    difficulty: 'medium',
    mapId: orbMap.id,
    ghostId: orbGhost.id,
    objective: 'identify',
  });
  check(
    'a contract whose reading the building cannot produce is refused',
    !impossible.ok,
    impossible.ok
      ? 'the ' +
          orbMap.id +
          ' was promised an identify contract for the ' +
          orbGhost.name
      : impossible.refusal.reason,
  );
}

const offTier = generateContract({
  seed: 4242,
  levelSeed: LEVEL_SEED,
  difficulty: 'challenge',
  objective: 'escape',
});
check(
  'a contract the tier does not offer is refused',
  !offTier.ok,
  offTier.ok ? 'challenge was offered an escape contract' : offTier.refusal.reason,
);

const noMap = generateContract({
  seed: 4242,
  levelSeed: LEVEL_SEED,
  difficulty: 'medium',
  mapId: 'atlantis',
});
check(
  'a contract in a building that does not exist is refused',
  !noMap.ok,
  noMap.ok ? 'a building called atlantis was handed over' : noMap.refusal.reason,
);

const noGhost = generateContract({
  seed: 4242,
  levelSeed: LEVEL_SEED,
  difficulty: 'medium',
  ghostId: 'gengar',
});
check(
  'a contract with a ghost that does not exist is refused',
  !noGhost.ok,
  noGhost.ok ? 'a ghost called gengar was handed over' : noGhost.refusal.reason,
);

// The hauntable proof, pinned: a building handed to the generator with none
// of the ghost's preferred rooms left in it must refuse, however honest the
// other proofs are. Every shipped map generates its activity rooms, so the
// roomless building is built by taking those rooms out of a real level.
const homelessMap = MAP_SPECS[0];
const homelessGhost = GHOST_ROSTER.find((ghost) => ghost.id === 'demon')!;
const homelessLevel = levels.get(homelessMap.id)!;
const homeless = generateContract({
  seed: 4242,
  difficulty: 'medium',
  mapId: homelessMap.id,
  ghostId: homelessGhost.id,
  objective: 'identify',
  level: {
    ...homelessLevel,
    rooms: homelessLevel.rooms.filter(
      (room) => !homelessMap.activityRooms.includes(room.type),
    ),
  },
});
check(
  'a ghost with no room of its own in the building is refused',
  !homeless.ok &&
    homeless.refusal.code === 'no-honest-combination' &&
    homeless.refusal.reason.includes('has no room of its own'),
  homeless.ok ? 'the roomless building was handed over' : homeless.refusal.reason,
);

// The photo proof, driven by the real ghost controller: the Phantom can be
// photographed - its vanish clock starts only once it is filmed, which is
// the tell, not a bar to the first picture.
const phantomPhoto = generateContract({
  seed: 777,
  levelSeed: LEVEL_SEED,
  difficulty: 'medium',
  mapId: MAP_SPECS[0].id,
  ghostId: 'phantom',
  objective: 'photo',
});
check(
  'a photo contract for the Phantom proves',
  phantomPhoto.ok &&
    phantomPhoto.contract.proofs.find((proof) => proof.id === 'finishable')?.ok ===
      true,
  phantomPhoto.ok
    ? phantomPhoto.contract.proofs.find((proof) => proof.id === 'finishable')?.detail
    : phantomPhoto.refusal.reason,
);

// Negative control for the same proof: a building with no rooms gives the
// controller nowhere to materialise, so no framing exists and the contract
// must refuse rather than promise a picture from nowhere.
const shapelessLevel = levels.get(MAP_SPECS[0].id)!;
const unphotographable = generateContract({
  seed: 777,
  difficulty: 'medium',
  mapId: MAP_SPECS[0].id,
  ghostId: 'phantom',
  objective: 'photo',
  level: { ...shapelessLevel, rooms: [] },
});
check(
  'a photo contract in a building with no rooms is refused',
  !unphotographable.ok &&
    unphotographable.refusal.reason.includes('no room in this building'),
  unphotographable.ok
    ? 'a picture was promised from a building with no rooms'
    : unphotographable.refusal.reason,
);

// S9b: a smudge contract proves through the real controller's blind path -
// the equipment burn is wired to the controller's own applySmudge, and the
// ghost is held frozen for the shared stun duration.
const smudgeContract = generateContract({
  seed: 779,
  levelSeed: LEVEL_SEED,
  difficulty: 'medium',
  mapId: MAP_SPECS[0].id,
  ghostId: 'spirit',
  objective: 'smudge',
});
check(
  'a smudge contract proves through the real controller blind',
  smudgeContract.ok &&
    (
      smudgeContract.contract.proofs.find((proof) => proof.id === 'finishable')
        ?.detail ?? ''
    ).startsWith('a smudge stick burns'),
  smudgeContract.ok
    ? (smudgeContract.contract.proofs.find((proof) => proof.id === 'finishable')
        ?.detail ?? '')
    : smudgeContract.refusal.reason,
);

// S9b negative control: smoke at insufficient range does not blind. The
// floor-smoke path (controller applyFloorEffects) is range-gated by the
// pile radius, driven here on a real controller in a real level.
{
  const ghostDef = GHOST_ROSTER.find((g) => g.id === 'spirit')!;
  const level = levels.get(MAP_SPECS[0].id)!;
  const far = createGhostController(ghostDef, {
    players: [],
    level,
    dt: 1 / 60,
    time: 0,
    findPath: () => null,
    emit: () => {},
    random: () => 0.5,
  } as never);
  const farPos = { ...far.position };
  far.update(1 / 60, {
    players: [],
    level,
    dt: 1 / 60,
    time: 0,
    findPath: () => null,
    emit: () => {},
    random: () => 0.5,
    smudgePiles: [
      {
        pos: { x: farPos.x + 50, y: farPos.y, z: farPos.z + 50 },
        radius: 3,
        secondsLeft: 10,
      },
    ],
  } as never);
  check(
    'smoke beyond its radius does not blind the ghost',
    far.state.mode !== 'frozen',
    'mode after far smoke: ' + far.state.mode,
  );
}

// S9c: the Goryo's D.O.T.S. is camera-only and unobserved-only - procedural
// conditions a team can always satisfy, so its identify contract proves.
const goryoIdentify = generateContract({
  seed: 780,
  levelSeed: LEVEL_SEED,
  difficulty: 'medium',
  mapId: MAP_SPECS[0].id,
  ghostId: 'goryo',
  objective: 'identify',
});
check(
  'a Goryo identify contract proves under its real constraints',
  goryoIdentify.ok,
  goryoIdentify.ok ? goryoIdentify.contract.ghostId : goryoIdentify.refusal.reason,
);

// S9c synthetic violations: readings the ghost's own code can never
// publish are obstacles, named plainly.
{
  const shade = GHOST_ROSTER.find((g) => g.id === 'shade')!;
  const level = levels.get(MAP_SPECS[0].id)!;
  const boxObstacles = readingObstacles(level, ['spiritbox'], shade);
  check(
    'a spirit-box reading for a ghost that hides from the box is an obstacle',
    boxObstacles.length === 1 && /spirit/i.test(boxObstacles[0]!.reason),
    boxObstacles.map((o) => o.reason).join('; ') || 'no obstacle reported',
  );
  const saltObstacles = readingObstacles(level, ['salt'], shade);
  check(
    'a salt reading for a ghost with no salt evidence is an obstacle',
    saltObstacles.length === 1,
    saltObstacles.map((o) => o.reason).join('; ') || 'no obstacle reported',
  );
}

check(
  'every refusal says why in plain words',
  [...refusedReasons.keys()].every((reason) => reason.trim().length > 0),
  refusedTotal + ' combinations refused, ' + refusedReasons.size + ' different reasons',
);
console.log('');
table(
  ['reason a combination was refused', 'times'],
  [...refusedReasons.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => [reason, String(count)]),
);

/* ---------------------------------------------------------------- the host */

console.log('\nTHE HOST');

/**
 * The body of one function in a source file, braces matched.
 *
 * The generator is proved above: it hands over a contract or it refuses one
 * with a reason. The host is the other half of the claim - the machine that
 * asks for the contract before the night starts and the machine that does
 * not play a night it cannot prove - and that path is proved by reading it.
 *
 * @param source the source of the file
 * @param name the name of the function
 * @returns the body of the function, or an empty string when it is not there
 */
function functionBody(source: string, name: string): string {
  const start = source.indexOf('function ' + name);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  return '';
}

const mainSource = readFileSync('src/main.ts', 'utf8');
const contractPublishSource = readFileSync('src/game/contract-publish.ts', 'utf8');
const startMatchSource = readFileSync('src/game/start-match.ts', 'utf8');
const startMatchTailSource = readFileSync('src/game/start-match-tail.ts', 'utf8');
const startMatchRunSource = readFileSync('src/game/start-match-run.ts', 'utf8');
const objectivePlacementSource = readFileSync(
  'src/game/objective-placement.ts',
  'utf8',
);
const startMatch = functionBody(startMatchRunSource, 'runStartMatch');
const mainStartMatch = functionBody(mainSource, 'startMatch');
const prepareMatch = functionBody(startMatchSource, 'prepareStartMatch');
const enterMatch = functionBody(mainSource, 'enterMatch');
const placeObjectiveItem = functionBody(objectivePlacementSource, 'placeObjectiveItem');
const publishContract = functionBody(contractPublishSource, 'publishContract');
const placementFor = functionBody(contractPublishSource, 'placementFor');

const askedAt = prepareMatch.indexOf('generateContract(');
const preparedAt = startMatch.indexOf('prepareStartMatch(');
const enteredAt = startMatch.indexOf('enterMatch(');
const tailAt = startMatch.indexOf('runStartMatchTail(');
const delegatedAt = mainStartMatch.indexOf('runStartMatch(startMatchRunView)');
check(
  'the host asks for a contract before the night starts',
  askedAt >= 0 &&
    preparedAt >= 0 &&
    enteredAt > 0 &&
    preparedAt < enteredAt &&
    tailAt > enteredAt &&
    delegatedAt >= 0,
  askedAt >= 0 &&
    preparedAt >= 0 &&
    preparedAt < enteredAt &&
    tailAt > enteredAt &&
    delegatedAt >= 0
    ? 'the contract is asked for first and the match is entered after it'
    : 'the host asks for no contract, or enters the match without one',
);

// The tail after entry creates the ghost, resets the night and publishes it.
const tailGhostAt = startMatchTailSource.indexOf('if (def)');
const tailPhaseAt = startMatchTailSource.indexOf("session.match.phase = 'in_game'");
const tailPublishAt = startMatchTailSource.indexOf('session.publishState()');
check(
  'the host creates the ghost and resets the night only after the building is entered',
  tailGhostAt >= 0 && tailPhaseAt > tailGhostAt && tailPublishAt > tailPhaseAt,
  'the tail runs ghost creation, the night reset and publication in order',
);

// A refused contract has to stop the night: the lobby says why, the funnel
// returns before publishing, and the host never enters the match.
const refusedAt = prepareMatch.search(/!\s*contract[^\n]*\.ok/);
const errorAt = prepareMatch.indexOf('setLobbyError(');
const stoppedAt = prepareMatch.indexOf(
  'return { def, refused: true };',
  Math.max(refusedAt, 0),
);
const publishedAt = prepareMatch.indexOf('publishContract(');
const refusedGuardAt = startMatch.indexOf('if (prepared.refused) return;');
const refusedReturnAt = startMatch.indexOf('return;', Math.max(refusedGuardAt, 0));
check(
  'a refused contract stops the night before it starts',
  refusedAt >= 0 &&
    errorAt > refusedAt &&
    stoppedAt > errorAt &&
    stoppedAt < publishedAt &&
    refusedGuardAt > preparedAt &&
    refusedReturnAt > refusedGuardAt &&
    refusedReturnAt < enteredAt,
  refusedGuardAt >= 0 && stoppedAt > errorAt && refusedReturnAt < enteredAt
    ? 'the lobby is told why, and the match is not entered'
    : 'a refused contract does not stop the night',
);

// The host is the machine that proved the contract, so it is the machine
// that says where the objective item goes - and it says so before the
// night begins, so the item is in the same place on every machine. The
// placement travels inside the published state, not on a channel of its
// own: the write lands in the match state and the state is published.
const contractWrittenAt = publishContract.search(
  /session\.match\.contract\s*=\s*published/,
);
const statePublishedAt = publishContract.indexOf('publishState()');
check(
  'the host tells the room where the item goes before the night starts',
  publishedAt >= 0 &&
    preparedAt >= 0 &&
    preparedAt < enteredAt &&
    contractWrittenAt >= 0 &&
    statePublishedAt > contractWrittenAt &&
    !mainSource.includes('CONTRACT_KEY') &&
    !startMatchSource.includes('CONTRACT_KEY'),
  publishedAt >= 0 && preparedAt >= 0 && preparedAt < enteredAt
    ? 'the placement is written into the shared state, then the state is published'
    : 'the room is told nothing, or too late',
);

check(
  'the clients place the item where the host published it',
  !mainSource.includes('onAuthoritative(CONTRACT_KEY') &&
    /session\??\.match\.contract/.test(placementFor) &&
    /published\.seed\s*!==\s*seed/.test(placementFor) &&
    /published\.mapId\s*!==\s*mapId/.test(placementFor) &&
    /OBJECTIVE_LABELS\[published\.objective\]/.test(placementFor) &&
    /OBJECTIVE_LABELS\[item\.kind\]/.test(placementFor) &&
    /Number\.isFinite\(p\.[xyz]\)/.test(placementFor) &&
    /placeObjectiveItem\(objectivePlacementView, mapId, seed\)/.test(enterMatch) &&
    /item\?\.pos/.test(placeObjectiveItem) &&
    /published/.test(placeObjectiveItem),
  'the client reads the placement from the state, keeps it to its own night, checks its shape, and puts the item there',
);

/* ---------------------------------------------------------------- the sample */

console.log('\nTHE SAMPLE');
console.log('');
const step = Math.max(1, Math.floor(contracts.length / 14));
table(
  ['building', 'ghost', 'tier', 'contract', 'award', 'room'],
  contracts
    .filter((_contract, index) => index % step === 0)
    .slice(0, 14)
    .map((contract) => [
      contract.mapId,
      contract.ghostName,
      contract.difficulty,
      contract.objective,
      '$' + contract.award.total,
      contract.hauntRoom ?? '-',
    ]),
);

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' contract check(s) failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('Every contract check passed.');
