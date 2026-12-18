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
import { identifyGhost } from '../src/game/deduction.js';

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
