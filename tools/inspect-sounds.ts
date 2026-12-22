/**
 * Every sound the game asks for exists.
 *
 * The engine resolves a sound id to a procedural generator first and to a
 * recorded file second, and a file that is not there is a silent no-op. So a
 * sound that is neither is a sound nobody hears, and the event table named
 * a dozen of them: the ghost announced its hunt in silence and the player
 * died in silence.
 *
 * The reference is the curated source list in tools/asset-manifest.json, which
 * is what the asset pipeline downloads and publishes. It used to read the
 * generated public/assets/manifest.json instead, and that file only exists
 * after the asset pull — a step that runs on a hosted runner, never on the
 * development machine. So the check could not be trusted where it was run
 * most often, and it reported every recorded sound as missing on a machine
 * that had never fetched the assets.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-sounds.ts
 */

import { existsSync, readFileSync } from 'node:fs';
import {
  EVENT_TABLE,
  LOCAL_TABLE,
  TOOL_TABLE,
} from '../src/game/audio-director/events.js';
import { LOOP_IDS } from '../src/game/audio-director/loops.js';
import { getGenerator } from '../src/audio/synthesis.js';
import { parseFootstepSurface } from '../src/audio/footsteps.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';

interface Manifest {
  audio?: { id: string }[];
  missing?: { id: string }[];
}

/**
 * The repository root.
 *
 * The inspector is written in tools/ and is bundled into .tmp-inspect/ before
 * it runs, and both are one level below the root, so the root is one level
 * up from wherever this file happens to be.
 */
const REPO_ROOT = new URL('../', import.meta.url);

const source = JSON.parse(
  readFileSync(new URL('tools/asset-manifest.json', REPO_ROOT), 'utf8'),
) as Manifest;

/**
 * The ids the pipeline publishes.
 *
 * The source list is the answer: the pipeline downloads every id in it and
 * writes the generated manifest from it. The generated manifest is folded in
 * as well when it is there, so an asset that has already been fetched is
 * counted even if it has left the source list.
 */
const recorded = new Set((source.audio ?? []).map((a) => a.id));
const generatedPath = new URL('public/assets/manifest.json', REPO_ROOT);
if (existsSync(generatedPath)) {
  try {
    const generated = JSON.parse(readFileSync(generatedPath, 'utf8')) as Manifest;
    for (const a of generated.audio ?? []) recorded.add(a.id);
  } catch {
    /* an unreadable generated manifest is not a defect in the game */
  }
}

/**
 * The ids that have no recording and say so.
 *
 * Each one is in the source list's `missing` section with the reason and the
 * procedural fallback that covers it, so a sound that names one of them is
 * covered by that fallback rather than missing.
 */
const withFallback = new Set((source.missing ?? []).map((m) => m.id));

const missing: string[] = [];
const asked = new Set<string>();

/** Ask whether one sound the game names exists. */
function ask(kind: string, sound: { id: string }): void {
  asked.add(sound.id);
  // A footstep is resolved by the footstep module, which knows the
  // surfaces, so it is not a question for the synthesis registry.
  if (parseFootstepSurface(sound.id)) return;
  if (getGenerator(sound.id)) return;
  if (recorded.has(sound.id)) return;
  if (withFallback.has(sound.id)) return;
  missing.push(kind + ' -> ' + sound.id);
}

for (const [kind, rule] of Object.entries(EVENT_TABLE)) {
  const variants = [rule.sounds ?? [], ...Object.values(rule.variants ?? {})];
  for (const sound of variants) {
    for (const s of sound) ask(kind, s);
  }
}
for (const [kind, sounds] of Object.entries(LOCAL_TABLE)) {
  for (const s of sounds) ask('local ' + kind, s);
}
for (const [kind, sounds] of Object.entries(TOOL_TABLE)) {
  for (const s of sounds) ask('tool ' + kind, s);
}
for (const id of LOOP_IDS) {
  asked.add(id);
  if (!getGenerator(id) && !recorded.has(id)) missing.push('loop -> ' + id);
}

console.log('\nTHE SOUNDS THE GAME ASKS FOR');
console.log('  distinct ids asked for: ' + asked.size);
// The count used to print NaN: the string was joined first and the number was
// subtracted from the result. The number is the evidence, so it has to be a
// number. The two counts below overlap on purpose — the engine plays the
// generator when there is one and the recording otherwise, and an id that is
// both is a sound that is heard twice over.
const askedIds = [...asked];
console.log(
  '  procedural generators:  ' + askedIds.filter((id) => !!getGenerator(id)).length,
);
console.log(
  '  recorded files:         ' + askedIds.filter((id) => recorded.has(id)).length,
);
console.log(
  '  documented fallbacks:   ' + askedIds.filter((id) => withFallback.has(id)).length,
);
console.log('  nothing plays them:    ' + missing.length);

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
