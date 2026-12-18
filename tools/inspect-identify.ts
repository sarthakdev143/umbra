/**
 * Which ghosts the board cannot name.
 *
 * The board names a ghost when the readings leave exactly one candidate, so
 * a ghost whose evidence is shared with another one can never be identified
 * and its contract can never be won by identifying it.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-identify.ts
 */

import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { identifyGhost } from '../src/game/deduction.js';

console.log('\nTHE GHOSTES THAT CANNOT BE NAMED');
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
    ' ghosts cannot be named by the board.',
);
console.log(
  'CHECK: every ghost can be named by the board: ' + (broken === 0 ? 'yes' : 'NO'),
);
if (broken > 0) {
  console.error('FAIL: ' + broken + ' ghosts cannot be named');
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

/* ------------------------- diagnostic: named by its first three? (S5) --- */

// Not a gate - a census. identifyGhost rules over each ghost's FULL evidence
// list, so a ghost whose first three are a subset of another ghost's full
// list (The Mimic carries a fake orb on top of its three) cannot be named
// from its canonical three alone and needs its tell as well.
console.log('\nNAMED BY ITS FIRST THREE (diagnostic, not a gate)');
for (const ghost of GHOST_ROSTER) {
  const first3 = ghost.evidence.slice(0, 3);
  const named = identifyGhost(GHOST_ROSTER, first3);
  if (named && named.id === ghost.id) continue;
  console.log(
    '  ' +
      ghost.id +
      ' [' +
      first3.join(', ') +
      '] -> ' +
      (named ? named.id : 'null (ambiguous)') +
      ' (full list: ' +
      ghost.evidence.join(', ') +
      ')',
  );
}
console.log('');
