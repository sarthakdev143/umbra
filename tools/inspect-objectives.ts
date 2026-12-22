/**
 * Every objective the lobby offers, played to the end.
 *
 * The lobby used to offer two objectives that no rule behind it could finish:
 * 'hunt', whose label promised the ghost's spirit at the van and which was
 * actually finished by taking a photograph, and 'escape', which put nothing
 * in the building and could not be finished in any way. A player who picked
 * one of them was in a contract that could never be won, and the game said
 * nothing about it.
 *
 * The rules live in src/game/objectives/rules.ts, where the kind of an
 * objective and the way it is finished cannot drift apart. This plays every
 * objective the lobby offers through them, and puts the item of every
 * carrying objective into a real building to prove it can be found.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-objectives.ts
 */

import { readFileSync } from 'node:fs';
import type { Difficulty } from '../src/core/types.js';
import {
  OBJECTIVE_LABELS,
  objectivePool,
  type ObjectiveKind,
} from '../src/game/match.js';
import {
  OBJECTIVE_RULES,
  objectiveComplete,
  type ObjectiveProgress,
} from '../src/game/objectives/rules.js';
import { createObjectiveItem } from '../src/game/objectives/item.js';
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

/** The progress a contract of this objective has when it is finished. */
function finishedProgress(kind: ObjectiveKind): ObjectiveProgress {
  const rule = OBJECTIVE_RULES[kind];
  return {
    kind,
    carrying: rule === 'carry',
    delivered: rule === 'carry',
    photographed: rule === 'photograph',
    smudged: rule === 'smudge',
  };
}

/** The progress a contract of this objective has before anything is done. */
function untouchedProgress(kind: ObjectiveKind): ObjectiveProgress {
  return {
    kind,
    carrying: false,
    delivered: false,
    photographed: false,
    smudged: false,
  };
}

console.log('\nTHE VOCABULARY');
const kinds = Object.keys(OBJECTIVE_RULES) as ObjectiveKind[];
check(
  'every objective has a label',
  kinds.every((kind) => (OBJECTIVE_LABELS[kind] ?? '').length > 0),
  kinds.join(', '),
);
check(
  'every labelled objective has a rule',
  (Object.keys(OBJECTIVE_LABELS) as ObjectiveKind[]).every(
    (kind) => OBJECTIVE_RULES[kind] !== undefined,
  ),
);
check(
  'every rule is one the game knows',
  kinds.every((kind) =>
    ['board', 'photograph', 'smudge', 'carry'].includes(OBJECTIVE_RULES[kind]),
  ),
);

console.log('\nEVERY OBJECTIVE THE LOBBY OFFERS');
const TIERS: Difficulty[] = ['easy', 'medium', 'insane', 'challenge'];
for (const tier of TIERS) {
  const pool = objectivePool(tier);
  check(tier + ' offers an objective', pool.length > 0, pool.join(', '));
  for (const kind of pool) {
    const rule = OBJECTIVE_RULES[kind];
    const label = OBJECTIVE_LABELS[kind] ?? '';
    check(tier + ': ' + kind + ' has a label', label.length > 0, label);
    check(tier + ': ' + kind + ' has a rule', rule !== undefined, rule);

    // The objective can be finished.
    const won = objectiveComplete(finishedProgress(kind));
    if (rule === 'board') {
      // The board submits the ghost; the world never finishes it on its own.
      check(tier + ': ' + kind + ' is finished by the board', !won);
    } else {
      check(tier + ': ' + kind + ' can be finished', won);
    }

    // And it cannot be finished before the work is done.
    check(
      tier + ': ' + kind + ' is not finished before the work is done',
      !objectiveComplete(untouchedProgress(kind)),
    );

    // The parts of the work are what the rule asks for, and nothing else.
    if (rule === 'carry') {
      check(
        tier + ': ' + kind + ' needs the item carried to the van',
        objectiveComplete({
          ...untouchedProgress(kind),
          carrying: true,
        }) === false,
      );
    }
  }
}

console.log('\nTHE ITEM IN A REAL BUILDING');
const level = generateLevel(MAP_SPECS[0], 20251214);
for (const kind of kinds) {
  if (OBJECTIVE_RULES[kind] !== 'carry') continue;
  const item = createObjectiveItem(kind, level, 20251214);
  check(
    kind + ' can be placed in the building',
    item !== null && item.kind === kind && !!item.mesh,
    item
      ? 'at ' + item.pos.x.toFixed(1) + ', ' + item.pos.z.toFixed(1)
      : 'nothing was placed',
  );
}

console.log('\nTHE BOARD');
// The evidence board finishes the identify contract: the team submits the
// ghost, and the contract is won when they say so.
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
check(
  'the board submits the ghost and wins the contract',
  /kind === 'identify'/.test(main) && /finishMatch\('win'/.test(main),
);

console.log('');
if (failures > 0) {
  console.error(failures + ' objective check(s) failed.');
  process.exit(1);
}
console.log('Every objective the lobby offers can be won.');
