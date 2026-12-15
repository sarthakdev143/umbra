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
