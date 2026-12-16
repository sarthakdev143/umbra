/**
 * Every sound the game asks for exists.
 *
 * The engine resolves a sound id to a procedural generator first and to a
 * recorded file second, and a file that is not there is a silent no-op. So a
 * sound that is neither is a sound nobody hears, and the event table named
 * a dozen of them: the ghost announced its hunt in silence and the player
 * died in silence.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-sounds.ts
 */

import { readFileSync } from 'node:fs';
import { EVENT_TABLE, resolveEventSounds } from '../src/game/audio-director/events.js';
import { LOOP_IDS } from '../src/game/audio-director/loops.js';
import { getGenerator } from '../src/audio/synthesis.js';
import { parseFootstepSurface } from '../src/audio/footsteps.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';

interface Manifest {
  audio?: { id: string }[];
}

const manifest = JSON.parse(
  readFileSync(new URL('../public/assets/manifest.json', import.meta.url), 'utf8'),
) as Manifest;
const recorded = new Set((manifest.audio ?? []).map((a) => a.id));

/** The key the engine looks a sound up under. */
function key(id: string): string {
  return id.toLowerCase().replace(/[\s_-]/g, '');
}

const missing: string[] = [];
const asked = new Set<string>();

/** Every sound id the event table can name. */
for (const [kind, rule] of Object.entries(EVENT_TABLE)) {
  const variants = [rule.sounds ?? [], ...Object.values(rule.variants ?? {})];
  for (const sound of variants) {
    for (const s of sound) {
      asked.add(s.id);
      // A footstep is resolved by the footstep module, which knows the
      // surfaces, so it is not a question for the synthesis registry.
      if (parseFootstepSurface(s.id)) continue;
      if (!getGenerator(s.id) && !recorded.has(s.id))
        missing.push(kind + ' -> ' + s.id);
    }
  }
}
for (const id of LOOP_IDS) {
  asked.add(id);
  if (!getGenerator(id) && !recorded.has(id)) missing.push('loop -> ' + id);
}

console.log('\nTHE SOUNDS THE GAME ASKS FOR');
console.log('  distinct ids asked for: ' + asked.size);
console.log('  procedural generators:  ' + asked.size - missing.length);
console.log(
  '  recorded files:         ' + [...asked].filter((id) => recorded.has(id)).length,
);

console.log('\nTHE VOICES OF THE GHOSTS THEMSELVES');
const ghostVoices = new Set<string>();
for (const ghost of GHOST_ROSTER) {
  ghostVoices.add(ghost.sound.idle);
  ghostVoices.add(ghost.sound.hunt);
  ghostVoices.add(ghost.sound.event);
}
let silentVoices = 0;
for (const id of [...ghostVoices].sort()) {
  const has = !!getGenerator(id) || recorded.has(id);
  if (!has) silentVoices++;
  console.log('  ' + (has ? 'ok   ' : 'SILENT') + '  ' + id);
}

console.log('');
if (missing.length === 0 && silentVoices === 0) {
  console.log('Every sound the game asks for exists.\n');
} else {
  if (missing.length) {
    console.log('MISSING: the event table asks for sounds that do not exist:');
    for (const m of missing) console.log('  ' + m);
  }
  if (silentVoices) {
    console.log(
      'MISSING: ' + silentVoices + " of the ghosts' own voices resolve to nothing.",
    );
  }
  console.log('');
  process.exitCode = 1;
}
