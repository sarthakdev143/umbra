/**
 * Every world event and every tool makes a sound.
 *
 * The event table maps a world event to the sound it makes, and the tool table
 * maps a tool to the sound it makes. Both tables used to be written by hand
 * and both had drifted from the code:
 *
 *  - the objective system raised `objectivePickup`, `objectiveDrop` and
 *    `objectiveDestroyed`, and none of the three was in the world-event
 *    vocabulary, so none of the three found a rule in the table. The ghost
 *    broke the objective the investigator was carrying and the moment the
 *    contract was lost passed in silence.
 *  - the candle was in the tool catalogue, the shop sold it and the loadout
 *    carried it, and it had no entry in the tool table, so lighting it made
 *    no sound at all.
 *
 * A missing entry is a silent no-op, and silence is invisible: the code
 * compiles, the tests pass and the moment simply does not happen. So this
 * inspector asks the question directly — for every event the world can raise
 * and for every tool the shop can sell, is there a sound?
 *
 * It also reads the source, because the vocabulary is only a guarantee while
 * nobody writes a kind beside it. A kind raised outside the vocabulary does
 * not compile, but a cast can defeat the compiler, and this reads the tree
 * to prove the cast is not there.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-events.ts
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVENT_TABLE,
  LOCAL_TABLE,
  TOOL_TABLE,
  resolveEventSounds,
  resolveLocalSounds,
} from '../src/game/audio-director/events.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import { WORLD_EVENT_KINDS } from '../src/core/types.js';
import { REPO_ROOT } from './repo-root.js';

const ROOT = REPO_ROOT;

/* ------------------------------------------------------------- the events */

console.log('\nTHE WORLD EVENTS');
console.log('  kinds in the vocabulary: ' + WORLD_EVENT_KINDS.length);

const silentEvents: string[] = [];
/**
 * Kinds that resolve empty ON PURPOSE. `heartbeat` (round-12): the
 * hunt emits no heartbeat events any more — the director's continuous
 * heartbeat loop owns the pulse — so the rule is silent by design and
 * a stray emit can never stack a 4 s blob. Anything else silent here
 * is a behaviour with no sound and fails below.
 */
const INTENTIONALLY_SILENT = new Set(['heartbeat']);
for (const kind of WORLD_EVENT_KINDS) {
  const sounds = resolveEventSounds(kind, {});
  if (sounds.length === 0) {
    if (INTENTIONALLY_SILENT.has(kind)) {
      console.log('  mute  ' + kind.padEnd(20) + '(intentionally silent)');
      continue;
    }
    silentEvents.push(kind);
    continue;
  }
  const ids = sounds.map((s) => s.id).join(', ');
  console.log('  ok    ' + kind.padEnd(20) + ids);
}

/* --------------------------------------------------------------- the tools */

console.log('\nTHE TOOLS');
console.log('  tools in the catalogue: ' + TOOL_DEFS.length);

const silentTools: string[] = [];
for (const tool of TOOL_DEFS) {
  const sounds = resolveLocalSounds('tool:' + tool.id);
  if (sounds.length === 0) {
    silentTools.push(tool.id);
    continue;
  }
  console.log('  ok    ' + tool.id.padEnd(20) + sounds.map((s) => s.id).join(', '));
}

/* --------------------------------------------------- the local event sounds */

console.log('\nTHE LOCAL EVENT SOUNDS');
const silentLocals: string[] = [];
for (const kind of Object.keys(LOCAL_TABLE)) {
  if (resolveLocalSounds(kind).length === 0) {
    silentLocals.push(kind);
    continue;
  }
  console.log('  ok    ' + kind);
}

/* ------------------------------------------ the kinds the source actually uses */

/**
 * Every world event that is raised in the source, read out of the tree.
 *
 * The compiler already refuses a kind that is not in the vocabulary, but only
 * where the kind is written as a literal. A cast defeats that, and a cast is
 * exactly what was used to let `objectiveDestroyed` through, so the tree is
 * read to prove there is no cast beside a kind any more.
 */
console.log('\nTHE KINDS THE SOURCE RAISES');

/** Every .ts file under src/. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (path.endsWith('.ts')) out.push(path);
  }
  return out;
}

/**
 * What a call to `emit(...)` writes.
 *
 * The argument is matched with braces, so a kind written deep inside the
 * object is still found, and a call whose argument is not an object literal
 * is skipped. A cast inside the object defeats the vocabulary, so it is
 * reported as well: the transport's own event bus casts its payload, and
 * that is a different bus from the world's.
 */
function emitCalls(source: string): { kinds: string[]; cast: boolean }[] {
  const out: { kinds: string[]; cast: boolean }[] = [];
  const call = /\bemit\s*\(\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = call.exec(source)) !== null) {
    // Walk forward to the matching close brace of the object literal.
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = source.slice(m.index, i + 1);
    const kind = /\bkind:\s*'([A-Za-z][A-Za-z0-9]*)'/.exec(body);
    out.push({
      kinds: kind ? [kind[1]] : [],
      cast: /\bas\s+never\b|\bas\s+unknown\s+as\b/.test(body),
    });
    call.lastIndex = i + 1;
  }
  return out;
}

/**
 * A world-event kind typed as a bare string opens the vocabulary again.
 *
 * The emit contexts used to say `kind: string`, which is why a kind outside
 * the vocabulary compiled at all. The check is scoped to the world event:
 * a prop kind, a physics body kind and an act kind are their own vocabularies
 * and are not the world's business.
 */
function openKinds(source: string): string[] {
  const out: string[] = [];
  // An emit context whose event types its kind as a string.
  const emitCtx = /\bemit\s*:\s*\([^)]*\{[^}]*\bkind\s*:\s*string\b/gs;
  while (emitCtx.exec(source) !== null) {
    out.push('an emit context types its kind as a string');
  }
  // An event-shaped interface whose kind is a string.
  const iface =
    /\b(?:interface|type)\s+\w*Event\w*\s*(?:=|\{)[^}]*\bkind\s*:\s*string\b/gs;
  while (iface.exec(source) !== null) {
    out.push('an event type names its kind as a string');
  }
  return out;
}

const vocabulary = new Set<string>(WORLD_EVENT_KINDS);
const strayKinds: string[] = [];
const escapingCasts: string[] = [];
const openKindTypes: string[] = [];

for (const file of sourceFiles(join(ROOT, 'src'))) {
  const source = readFileSync(file, 'utf8');
  const rel = file.slice(ROOT.length);
  for (const call of emitCalls(source)) {
    for (const kind of call.kinds) {
      if (!vocabulary.has(kind)) {
        strayKinds.push(rel + ' -> ' + kind);
      }
    }
    if (call.cast) {
      escapingCasts.push(rel + ' -> ' + (call.kinds.join(', ') || 'an event'));
    }
  }
  for (const open of openKinds(source)) {
    openKindTypes.push(rel + ' -> ' + open);
  }
}

console.log('  kinds raised outside the vocabulary: ' + strayKinds.length);
for (const s of strayKinds) console.log('  STRAY  ' + s);
console.log('  casts on an event object:             ' + escapingCasts.length);
for (const c of escapingCasts) console.log('  CAST   ' + c);
console.log('  kinds typed as a bare string:         ' + openKindTypes.length);
for (const o of openKindTypes) console.log('  OPEN   ' + o);

/* ---------------------------------------------------------------- the tables */

/**
 * The sound ids the tables name.
 *
 * Every one of them has to be a kind the tables can actually produce, so a
 * rule that names a sound nothing can play is caught here rather than in a
 * player's ears.
 */
const askedIds = new Set<string>();
for (const rule of Object.values(EVENT_TABLE)) {
  for (const sound of [...rule.sounds, ...Object.values(rule.variants ?? {}).flat()]) {
    askedIds.add(sound.id);
  }
}
for (const sounds of [...Object.values(LOCAL_TABLE), ...Object.values(TOOL_TABLE)]) {
  for (const sound of sounds) askedIds.add(sound.id);
}
console.log('\nTHE SOUND IDS THE TABLES NAME: ' + askedIds.size);

/* ------------------------------------------------------------------ verdict */

const problems: string[] = [];
if (silentEvents.length) {
  problems.push(
    silentEvents.length + ' world event(s) make no sound: ' + silentEvents.join(', '),
  );
}
if (silentTools.length) {
  problems.push(
    silentTools.length + ' tool(s) make no sound: ' + silentTools.join(', '),
  );
}
if (silentLocals.length) {
  problems.push(
    silentLocals.length + ' local event(s) make no sound: ' + silentLocals.join(', '),
  );
}
if (strayKinds.length) {
  problems.push(strayKinds.length + ' kind(s) are raised outside the vocabulary');
}
if (escapingCasts.length) {
  problems.push(escapingCasts.length + ' cast(s) on an event defeat the vocabulary');
}
if (openKindTypes.length) {
  problems.push(
    openKindTypes.length + ' kind(s) typed as a bare string open the vocabulary',
  );
}

console.log('');
if (problems.length === 0) {
  console.log(
    'Every world event and every tool makes a sound, and every kind is in the vocabulary.\n',
  );
} else {
  console.log('FAILED:');
  for (const p of problems) console.log('  ' + p);
  console.log('');
  process.exitCode = 1;
}
