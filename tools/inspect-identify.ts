/**
 * Which ghosts the board can name, and by which question.
 *
 * Two questions, kept apart because they have different answers. (1) Full
 * list: whose whole evidence fits inside another ghost's whole list? The
 * board rules over full lists, so this is the naming question that matters
 * in play - every ghost is named by its full list. (2) First three alone:
 * which ghosts are not named by their canonical three? Exactly Hantu,
 * Onryo and Kormos, whose three the Mimic's fake-orb full list also
 * contains; each needs its tell (salt / candle / fingerprints). Both
 * answers are pinned below, so the roster cannot drift from either.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-identify.ts
 */

import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import {
  consistentGhosts,
  identifyGhost,
  narrowGhosts,
} from '../src/game/deduction.js';

console.log('\nFULL LIST FITS ANOTHER FULL LIST (the board question)');
let broken = 0;
for (const ghost of GHOST_ROSTER) {
  const shares = GHOST_ROSTER.filter(
    (other) =>
      other.id !== ghost.id && ghost.evidence.every((e) => other.evidence.includes(e)),
  );
  if (shares.length === 0) continue;
  broken++;
  console.log(
    '\n  ' +
      ghost.name +
      ' (' +
      ghost.id +
      ') — ' +
      ghost.evidence.length +
      ' readings',
  );
  console.log('    evidence: ' + ghost.evidence.join(', '));
  for (const other of shares) {
    console.log(
      '    also fits: ' +
        other.name +
        ' (' +
        other.id +
        ') — ' +
        other.evidence.join(', '),
    );
  }
}
console.log(
  '\n  ' +
    broken +
    ' of ' +
    GHOST_ROSTER.length +
    " ghosts have a full list that also fits another ghost's full list.",
);
console.log(
  'CHECK: every ghost is named by its full list: ' + (broken === 0 ? 'yes' : 'NO'),
);
if (broken > 0) {
  console.error('FAIL: ' + broken + ' ghosts are not named even by their full list');
  process.exitCode = 1;
}
console.log('');

/* ------------------------------------------- the canonical seven (S6) --- */

// The seven identifying evidence kinds named in src/game/data/evidence.ts
// (EMF5, Spirit Box, Ultraviolet, D.O.T.S., Ghost Writing, Freezing, Ghost
// Orb). The first three entries of every ghost's evidence are its canonical
// identifying set (src/game/data/ghosts.ts header rule 1); anything beyond
// them is a tell. A tell sitting in the first three breaks the taxonomy the
// journal promises - that was Kormos, whose third entry was fingerprints.
console.log('\nTHE CANONICAL SEVEN');
const CANONICAL = new Set([
  'emf5',
  'spiritbox',
  'uv',
  'dots',
  'writing',
  'freezing',
  'ball',
]);
const offTaxonomy: string[] = [];
const seenSets = new Map<string, string>();
const duplicateSets: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const first3 = ghost.evidence.slice(0, 3);
  const intruders = first3.filter((e) => !CANONICAL.has(e));
  if (intruders.length > 0) {
    offTaxonomy.push(
      ghost.id + ': ' + intruders.join(', ') + ' in [' + first3.join(', ') + ']',
    );
  }
  const key = [...first3].sort().join(',');
  const prior = seenSets.get(key);
  if (prior) duplicateSets.push(ghost.id + ' duplicates ' + prior + ' [' + key + ']');
  else seenSets.set(key, ghost.id);
}
console.log(
  '  ghosts with a non-canonical id in their first three: ' +
    (offTaxonomy.length ? offTaxonomy.join(' | ') : 'none'),
);
console.log(
  '  duplicate first-three sets: ' +
    (duplicateSets.length ? duplicateSets.join(' | ') : 'none'),
);
if (offTaxonomy.length > 0) {
  console.error('FAIL: off-taxonomy first-three evidence: ' + offTaxonomy.join('; '));
  process.exitCode = 1;
}
if (duplicateSets.length > 0) {
  console.error('FAIL: duplicate identifying sets: ' + duplicateSets.join('; '));
  process.exitCode = 1;
}
console.log('');

/* --------------------- pin: named by its first three alone? (S5b) ------- */

// identifyGhost rules over each ghost's FULL evidence list, so a ghost
// whose first three are a subset of another ghost's full list (The Mimic
// carries a fake orb on top of its three) is not named by its canonical
// three alone and needs its tell as well. The board's own rule is the
// full list, and under it every ghost IS named (asserted in the census
// above and again here, directly). The first-three exceptions are exactly
// {hantu, onryo, kormos} - pinned, so a roster change that adds or removes
// a look-alike fails here instead of silently changing what the journal
// promises.
console.log('\nNAMED BY ITS FIRST THREE ALONE (pinned)');
const EXPECTED_UNNAMED_BY_THREE = ['hantu', 'kormos', 'onryo'];
const unnamedByThree: string[] = [];
const unnamedByFull: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const first3 = ghost.evidence.slice(0, 3);
  const namedByThree = identifyGhost(GHOST_ROSTER, first3);
  if (!namedByThree || namedByThree.id !== ghost.id) {
    unnamedByThree.push(ghost.id);
    console.log(
      '  ' +
        ghost.id +
        ' [' +
        first3.join(', ') +
        '] -> ' +
        (namedByThree ? namedByThree.id : 'null (ambiguous with the_mimic)') +
        ' (full list: ' +
        ghost.evidence.join(', ') +
        ')',
    );
  }
  const namedByFull = identifyGhost(GHOST_ROSTER, ghost.evidence);
  if (!namedByFull || namedByFull.id !== ghost.id) {
    unnamedByFull.push(ghost.id);
  }
}
const unnamedMatches =
  JSON.stringify([...unnamedByThree].sort()) ===
  JSON.stringify(EXPECTED_UNNAMED_BY_THREE);
console.log(
  '  not named by first three alone: ' +
    (unnamedByThree.length ? unnamedByThree.join(', ') : 'none') +
    ' (expected exactly: ' +
    EXPECTED_UNNAMED_BY_THREE.join(', ') +
    ')',
);
console.log(
  '  not named by full list: ' +
    (unnamedByFull.length ? unnamedByFull.join(', ') : 'none'),
);
if (!unnamedMatches) {
  console.error(
    'FAIL: first-three exceptions are [' +
      unnamedByThree.join(', ') +
      '], expected exactly [' +
      EXPECTED_UNNAMED_BY_THREE.join(', ') +
      ']',
  );
  process.exitCode = 1;
}
if (unnamedByFull.length > 0) {
  console.error('FAIL: not named even by full list: ' + unnamedByFull.join(', '));
  process.exitCode = 1;
}
console.log('');

/* ------------------------- the deduction invariants (pinned) ------------ */

/** Logs one pinned invariant the way the census above reports. */
function invariant(label: string, ok: boolean, detail = ''): void {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) {
    console.error('FAIL: ' + label + (detail ? ' — ' + detail : ''));
    process.exitCode = 1;
  }
}

console.log('\nTHE DEDUCTION INVARIANTS (pinned)');
const ALL_EVIDENCE = [...new Set(GHOST_ROSTER.flatMap((ghost) => ghost.evidence))];

// (1) A lie on the board never rules out the ghost that is really there: every
// foreign reading is marked unreliable, and the true ghost still survives both
// the displayed candidates and the strict consistency list.
const lieProblems: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const board = [
    ...ghost.evidence.map((evidence) => ({ evidence })),
    ...ALL_EVIDENCE.filter((e) => !ghost.evidence.includes(e)).map((evidence) => ({
      evidence,
      unreliable: true,
    })),
  ];
  if (!narrowGhosts(GHOST_ROSTER, board).some((g) => g.id === ghost.id)) {
    lieProblems.push(ghost.id + ' ruled out of narrowGhosts');
  }
  if (!consistentGhosts(GHOST_ROSTER, board).some((g) => g.id === ghost.id)) {
    lieProblems.push(ghost.id + ' ruled out of consistentGhosts');
  }
}
invariant(
  'an unreliable reading never rules the true ghost out of the candidates',
  lieProblems.length === 0,
  lieProblems.join('; ') ||
    'all ' +
      GHOST_ROSTER.length +
      ' ghosts survive every foreign reading marked unreliable',
);

// (3) Every ghost is still a candidate on its true evidence trio and each
// further true reading only narrows the field: no ghost is ever added back.
const monotoneProblems: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const trio = ghost.evidence.slice(0, 3);
  const trioIds = new Set(consistentGhosts(GHOST_ROSTER, trio).map((g) => g.id));
  if (!trioIds.has(ghost.id)) {
    monotoneProblems.push(ghost.id + ' missing from its own trio');
  }
  let previous = new Set(GHOST_ROSTER.map((g) => g.id));
  for (let i = 0; i < ghost.evidence.length; i++) {
    const step = ghost.evidence.slice(0, i + 1);
    const now = new Set(narrowGhosts(GHOST_ROSTER, step).map((g) => g.id));
    if (!now.has(ghost.id)) {
      monotoneProblems.push(ghost.id + ' missing after ' + ghost.evidence[i]);
    }
    for (const id of now) {
      if (!previous.has(id)) {
        monotoneProblems.push(id + ' added back by ' + ghost.evidence[i]);
      }
    }
    previous = now;
  }
}
invariant(
  'the true evidence trio keeps the true ghost and adding a true reading never adds candidates',
  monotoneProblems.length === 0,
  monotoneProblems.join('; ') ||
    'all ' + GHOST_ROSTER.length + ' ghosts narrow monotonically along their full list',
);

// (4) Mimic vs Hantu/Onryo/Kormos: the shared canonical trio alone leaves both
// the true ghost and the Mimic as candidates. The documented tell (salt /
// candle / fingerprints) separates them, and the Mimic carries none of them.
const SEPARATORS: ReadonlyArray<readonly [string, string]> = [
  ['hantu', 'salt'],
  ['onryo', 'candle'],
  ['kormos', 'fingerprints'],
];
const separatorProblems: string[] = [];
const mimic = GHOST_ROSTER.find((ghost) => ghost.id === 'the_mimic');
if (!mimic) separatorProblems.push('the_mimic missing from roster');
for (const [id, tell] of SEPARATORS) {
  const ghost = GHOST_ROSTER.find((g) => g.id === id);
  if (!ghost) {
    separatorProblems.push(id + ' missing from roster');
    continue;
  }
  const trio = ghost.evidence.slice(0, 3);
  const trioIds = consistentGhosts(GHOST_ROSTER, trio)
    .map((g) => g.id)
    .sort();
  const expected = ['the_mimic', id].sort();
  if (trioIds.join(',') !== expected.join(',')) {
    separatorProblems.push(
      id +
        ' trio fits [' +
        trioIds.join(', ') +
        '], expected [' +
        expected.join(', ') +
        ']',
    );
  }
  if (!ghost.evidence.includes(tell) || trio.includes(tell)) {
    separatorProblems.push(
      id + ' does not list ' + tell + ' as a tell beyond the trio',
    );
  }
  const separated = consistentGhosts(GHOST_ROSTER, [...trio, tell]).map((g) => g.id);
  if (separated.join(',') !== id) {
    separatorProblems.push(
      id + ' + ' + tell + ' leaves [' + separated.join(', ') + '], expected only ' + id,
    );
  }
  if (mimic) {
    if (mimic.evidence.includes(tell)) {
      separatorProblems.push('the Mimic carries the ' + tell + ' tell itself');
    }
    if (!trio.every((e) => mimic.evidence.includes(e))) {
      separatorProblems.push('the Mimic is not a superset of ' + id + "'s trio");
    }
  }
}
invariant(
  'the Mimic is separated from Hantu, Onryo and Kormos only by their salt, candle and fingerprints tells',
  separatorProblems.length === 0,
  separatorProblems.join('; ') ||
    'each trio fits exactly {ghost, the_mimic} and its tell names only the ghost',
);
console.log('');
