/**
 * How far a sound carries.
 *
 * Every sound is shaped by the same distance model, and a sound that is
 * meant to carry a shorter way has to be quieter inside its reach, not
 * louder. This checks the envelope that does it and the reach the roster
 * promises.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-audio.ts
 */

import { reachGain } from '../src/audio/spatial';
import { MAP_BEDS, bedMaterial } from '../src/audio/ambience';
import { MAP_SPECS } from '../src/game/data/maps';
import { getGenerator } from '../src/audio/synthesis';
import {
  EVENT_TABLE,
  resolveEventSounds,
  resolveLocalSounds,
} from '../src/game/audio-director/events';
import { GHOST_RULES } from '../src/game/ghosts/rules';
import { readFileSync } from 'node:fs';

/** The reach a sound carries when nothing says otherwise: "the usual 20 m". */
const USUAL_REACH = 20;

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

// A sound stops at its reach.
check('a sound is silent at its reach', reachGain(USUAL_REACH, USUAL_REACH) === 0);
check(
  'a sound is silent beyond its reach',
  reachGain(USUAL_REACH + 5, USUAL_REACH) === 0,
);
check('a sound is full strength at the listener', reachGain(0, USUAL_REACH) === 1);

// A shorter reach is quieter at every distance inside it.
for (const d of [1, 3, 6, 9, 11]) {
  const shorter = reachGain(d, 12);
  const usual = reachGain(d, USUAL_REACH);
  check(
    `a shorter reach is quieter at ${d} m`,
    shorter < usual,
    `${shorter.toFixed(3)} against ${usual.toFixed(3)}`,
  );
}

// The Myling's rule says twelve metres.
const myling = GHOST_RULES.myling?.voiceRange;
check('the Myling carries twelve metres', myling === 12, `${myling} m`);
check('the Myling is silent at twelve metres', reachGain(12, myling ?? 0) === 0);
check(
  'the Myling is quieter than an ordinary sound inside its reach',
  reachGain(3, myling ?? 0) < reachGain(3, USUAL_REACH),
  `${reachGain(3, myling ?? 0).toFixed(3)} against ${reachGain(3, USUAL_REACH).toFixed(3)}`,
);

// The chair scrape and the body fall are synthesized and wired: a dragged
// chair names its own sound through the ghostEvent precedence path, and a
// death carries the thud under the scream.
const scrape = getGenerator('chairScrape');
check(
  'the chair scrape is synthesized',
  !!scrape && scrape.kind === 'oneshot' && scrape.duration === 0.75,
  scrape ? `${scrape.kind} ${scrape.duration}s` : 'no generator',
);
const bodyFall = getGenerator('bodyFall');
check(
  'the body fall is synthesized',
  !!bodyFall && bodyFall.kind === 'oneshot' && bodyFall.duration === 0.5,
  bodyFall ? `${bodyFall.kind} ${bodyFall.duration}s` : 'no generator',
);
const scrapeRule = EVENT_TABLE.chairScrape;
check(
  'a dragged chair is spatial in the table',
  !!scrapeRule &&
    scrapeRule.sounds[0]?.id === 'chairScrape' &&
    scrapeRule.sounds[0]?.space === 'spatial',
);
check(
  'a dragged chair resolves through the ghostEvent sound path',
  resolveEventSounds('ghostEvent', {
    type: 'objectMove',
    ghost: 'myling',
    sound: 'chairScrape',
  }).some((s) => s.id === 'chairScrape' && s.space === 'spatial'),
);
check(
  'a death carries the body fall',
  (EVENT_TABLE.playerDeath?.sounds ?? []).some((s) => s.id === 'bodyFall'),
);
check(
  'a death as the killer emits it resolves to scream + body fall',
  resolveEventSounds('playerDeath', { ghost: 'demon', cause: 'hunt' })
    .map((s) => s.id)
    .join(',') === 'scream,bodyFall',
  resolveEventSounds('playerDeath', { ghost: 'demon', cause: 'hunt' })
    .map((s) => s.id)
    .join(','),
);

// Recorded casting: the engine's recorded-first probe matches manifest ids
// by direct key or RECORDED_ALIASES, so a cue is heard recorded only when
// its alias target exists in the manifest AND is marked played. Pin every
// alias row so the casting cannot silently rot back to all-synthesis.
{
  const engineSrc = readFileSync('src/audio/engine.ts', 'utf8');
  const manifest = JSON.parse(readFileSync('tools/asset-manifest.json', 'utf8')) as {
    audio: { id: string; played?: boolean }[];
  };
  const byId = new Map(manifest.audio.map((a) => [a.id, a]));
  const aliasBlock =
    engineSrc.match(/RECORDED_ALIASES[^=]*=\s*\{([\s\S]*?)\};/)?.[1] ?? '';
  const aliases = [...aliasBlock.matchAll(/(\w+):\s*'([\w_]+)'/g)].map((m) => ({
    cue: m[1] ?? '',
    target: m[2] ?? '',
  }));
  check(
    'recorded aliases cast at least the door/switch/break cues',
    aliases.length >= 8 &&
      aliases.some((a) => a.cue === 'doorcreak' && a.target === 'door_open_creak') &&
      aliases.some((a) => a.cue === 'switchclick' && a.target === 'switch_click'),
    aliases.map((a) => a.cue + '->' + a.target).join(', '),
  );
  for (const { cue, target } of aliases) {
    check(
      `alias ${cue} casts played recording ${target}`,
      byId.get(target)?.played === true,
      target,
    );
  }
  check(
    'unplayed manifest recordings stay honestly unplayed',
    manifest.audio.filter((a) => a.played === true).length === aliases.length + 2,
    'played entries cover aliases plus the two footstep surfaces',
  );
}

// Reverse coverage: every world-event kind the ghost behaviours, tells and
// controller actually emit resolves to a non-empty sound list, so no
// behaviour is silent. ghostEvent is included bare (table default) and
// with the airball/mimic types that have no cue-name mapping (voice path).
// 'heartbeat' is deliberately absent (round-12): the hunt no longer
// emits it — the director loop owns the pulse — and its table rule
// resolves empty on purpose so a stray emit can never stack a blob.
for (const kind of [
  'footstep',
  'door',
  'objectThrow',
  'lightFlicker',
  'ghostBall',
  'ghostCandle',
  'ghostDoll',
  'breath',
  'playerDeath',
  'saltBreak',
  'sanityDrain',
  'ghostEvent',
]) {
  check(
    `emitted event ${kind} resolves to a sound`,
    resolveEventSounds(kind, {}).length > 0,
    kind,
  );
}
for (const type of ['airball', 'mimic']) {
  check(
    `ghostEvent type ${type} resolves to a sound`,
    resolveEventSounds('ghostEvent', { type, ghost: 'myling' }).length > 0,
    type,
  );
}

// Round-12 audio fixes: the heartbeat loop owns the pulse (the event
// resolves empty), and the spirit box's yes/no are different sounds
// with a press squelch that is not the answer whisper.
{
  const hb = resolveEventSounds('heartbeat', { intensity: 1 });
  check(
    'heartbeat events resolve to silence (the loop owns the pulse)',
    hb.length === 0,
    `${hb.length} sounds`,
  );
  const yes = resolveEventSounds('spiritBox', { response: true })[0];
  const no = resolveEventSounds('spiritBox', { response: false })[0];
  check(
    'spiritbox yes and no are different sounds',
    !!yes && !!no && yes.id !== no.id,
    `yes=${yes?.id} no=${no?.id}`,
  );
  const press = resolveLocalSounds('tool:spiritbox')[0];
  check(
    'the spiritbox press squelch is not the answer whisper',
    !!press && press.id !== 'spiritBoxResponse',
    `press=${press?.id}`,
  );
}

// Map ambience beds resolve: the mixer ignores unknown layer ids
// silently, so a dangling map id would be a silent bed, not an error.
// Every id every map names must have a registered bed, and every
// registered map bed must be named by at least one map.
{
  const used = new Set<string>();
  for (const spec of MAP_SPECS) {
    for (const id of spec.ambience) {
      used.add(id);
      check(`map ${spec.id} bed ${id} resolves`, bedMaterial(id) !== null, id);
    }
  }
  check(
    'every registered map bed is used by at least one map',
    MAP_BEDS.every((id) => used.has(id)),
    MAP_BEDS.filter((id) => !used.has(id)).join(', ') || 'all used',
  );
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nEvery reach check passed.');
