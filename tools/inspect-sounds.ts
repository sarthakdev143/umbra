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
import { repoPath } from './repo-root.js';
import { EVENT_TABLE } from '../src/game/audio-director/events.js';
import { LOOP_IDS } from '../src/game/audio-director/loops.js';
import { getGenerator } from '../src/audio/synthesis.js';
import { parseFootstepSurface } from '../src/audio/footsteps.js';
import { parseGhostVoiceId } from '../src/audio/ghost-voices.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';

interface Manifest {
  audio?: { id: string }[];
}

const manifest = JSON.parse(
  readFileSync(repoPath('public', 'assets', 'manifest.json'), 'utf8'),
) as Manifest;
const recorded = new Set((manifest.audio ?? []).map((a) => a.id));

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
console.log('  procedural generators:  ' + (asked.size - missing.length));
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

const rosterIds = GHOST_ROSTER.map((ghost) => ghost.id);
const badTokens: string[] = [];
const leakedIds: string[] = [];
const wrongGhost: string[] = [];
for (const ghost of GHOST_ROSTER) {
  for (const moment of ['idle', 'hunt', 'event'] as const) {
    const id = ghost.sound[moment];
    if (!/^voice-[0-9a-z]+-(idle|hunt|event)$/.test(id)) badTokens.push(id);
    if (rosterIds.some((g) => id.includes(g))) leakedIds.push(id);
    const parsed = parseGhostVoiceId(id);
    if (!parsed || parsed.ghostId !== ghost.id || parsed.moment !== moment) {
      wrongGhost.push(ghost.id + ' ' + moment + ' -> ' + id);
    }
  }
}
const uniqueVoices = new Set(ghostVoices).size === ghostVoices.size;
console.log('\nTHE VOICE TOKENS');
console.log('  opaque tokens:          ' + ghostVoices.size);
console.log('  unique across roster:   ' + (uniqueVoices ? 'yes' : 'NO'));
console.log('  roster ids in a token:  ' + leakedIds.length);
if (badTokens.length) console.log('BAD TOKENS: ' + badTokens.join(', '));
if (leakedIds.length) console.log('LEAKED ROSTER IDS: ' + leakedIds.join(', '));
if (wrongGhost.length)
  console.log('UNRESOLVED TOKENS: ' + wrongGhost.slice(0, 5).join(', '));
const tokenProblems =
  badTokens.length + leakedIds.length + wrongGhost.length + (uniqueVoices ? 0 : 1);

console.log('');
if (missing.length === 0 && silentVoices === 0 && tokenProblems === 0) {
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
  if (tokenProblems) {
    console.log('MISSING: the ghost voice tokens are not opaque and stable.');
  }
  console.log('');
  process.exitCode = 1;
}
