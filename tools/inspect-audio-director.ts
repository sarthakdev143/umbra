/**
 * The audio director's own proof.
 *
 * Everything the night is made of, checked:
 *
 *  - every sound the game asks for exists;
 *  - every event the world can raise is heard;
 *  - the thirty ghosts have thirty different voices, and each ghost's three
 *    voices are three different moments;
 *  - the sound falls off over the reach it promises;
 *  - the layers mix in the order that was designed.
 *
 * The proof is the synthesis parameters, not the sound: nobody can listen to
 * a file on the build machine, so the numbers that make the sound are what
 * is checked.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-audio-director.ts
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import {
  EVENT_TABLE,
  LOCAL_TABLE,
  TOOL_TABLE,
  resolveEventSounds,
} from '../src/game/audio-director/events.js';
import {
  LAYER_CEILINGS,
  MIX_LAYERS,
  HUNT_DUCK,
  PRESENCE_DUCK,
} from '../src/game/audio-director/mix.js';
import { LOOP_IDS, normalizeToolId } from '../src/game/audio-director/loops.js';
import { AudioEngineImpl } from '../src/audio/engine.js';
import type { AudioEngine, AudioHandle } from '../src/audio/index.js';
import type { DirectorContext } from '../src/game/audio-director/index.js';
import { createAudioDirector } from '../src/game/audio-director/index.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import { getGenerator } from '../src/audio/synthesis.js';
import { FootstepMachine, parseFootstepSurface } from '../src/audio/footsteps.js';
import {
  GHOST_MOMENTS,
  GHOST_VOICE_PROFILES,
  GHOST_VOICE_TOKENS,
  encodeGhostVoiceCue,
  ghostVoiceParams,
  parseGhostVoiceId,
} from '../src/audio/ghost-voices.js';
import {
  EMF_FAR_DISTANCE,
  EMF_NEAR_DISTANCE,
  OCCLUSION_ATTENUATION_DB,
  OCCLUSION_CUTOFF_HZ,
  USUAL_REACH,
  emfLevelForDistance,
  emfLevelScale,
  reachGain,
  spatialGain,
} from '../src/audio/spatial.js';
import { AMBIENCE_LAYERS, AmbienceMix } from '../src/audio/ambience.js';
import { randomFor } from '../src/audio/rng.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { MAP_SPECS } from '../src/game/data/maps.js';

interface Manifest {
  audio?: { id: string; path?: string; file?: string }[];
  playback?: { recordedFilesPlayedByTheGame?: boolean };
}

const manifest = JSON.parse(
  readFileSync(repoPath('public', 'assets', 'manifest.json'), 'utf8'),
) as Manifest;
const recorded = new Set((manifest.audio ?? []).map((a) => a.id));

/**
 * The smallest Web Audio that the synthesis needs.
 *
 * Nobody can listen on the build machine, so the proof that a sound can be
 * made is that it can be *built*: every node the synthesiser asks for is
 * created, every parameter it writes is written, and nothing throws. This
 * stub is that Web Audio — the parts of it the synthesiser touches, and no
 * more.
 */
class FakeParam {
  value = 0;
  setValueAtTime(): this {
    return this;
  }
  exponentialRampToValueAtTime(): this {
    return this;
  }
  linearRampToValueAtTime(): this {
    return this;
  }
  cancelScheduledValues(): this {
    return this;
  }
  setTargetAtTime(): this {
    return this;
  }
}

class FakeNode {
  connect(target: unknown): unknown {
    return target;
  }
  disconnect(): void {
    /* ignore */
  }
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  playbackRate = new FakeParam();
  detune = new FakeParam();
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  start(_when?: number, _offset?: number): void {
    this.started = true;
  }
  stop(_when?: number): void {
    this.stopped = true;
  }
}

class FakeBuffer {
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {}
  getChannelData(_channel: number): Float32Array {
    return new Float32Array(this.length);
  }
  copyToChannel(_data: Float32Array, _channel: number): void {
    /* ignore */
  }
}

class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  currentTime = 0;
  sampleRate = 48000;
  destination = new FakeNode();
  readonly bufferSources: FakeSource[] = [];
  readonly oscillators: FakeSource[] = [];
  readonly panners: (FakeNode & Record<string, unknown>)[] = [];
  readonly decoded = new FakeBuffer(1, 4800, 48000);
  decodeCalls = 0;

  constructor() {
    FakeAudioContext.last = this;
  }

  listener = {
    positionX: new FakeParam(),
    positionY: new FakeParam(),
    positionZ: new FakeParam(),
    forwardX: new FakeParam(),
    forwardY: new FakeParam(),
    forwardZ: new FakeParam(),
    upX: new FakeParam(),
    upY: new FakeParam(),
    upZ: new FakeParam(),
  };

  createGain(): FakeNode & { gain: FakeParam } {
    const node = new FakeNode() as FakeNode & { gain: FakeParam };
    node.gain = new FakeParam();
    return node;
  }

  createOscillator(): FakeSource & { type: string; frequency: FakeParam } {
    const node = new FakeSource() as FakeSource & {
      type: string;
      frequency: FakeParam;
    };
    node.type = 'sine';
    node.frequency = new FakeParam();
    this.oscillators.push(node);
    return node;
  }

  createBiquadFilter(): FakeNode & {
    type: string;
    frequency: FakeParam;
    Q: FakeParam;
    gain: FakeParam;
  } {
    const node = new FakeNode() as FakeNode & {
      type: string;
      frequency: FakeParam;
      Q: FakeParam;
      gain: FakeParam;
    };
    node.type = 'lowpass';
    node.frequency = new FakeParam();
    node.Q = new FakeParam();
    node.gain = new FakeParam();
    return node;
  }

  createStereoPanner(): FakeNode & { pan: FakeParam } {
    const node = new FakeNode() as FakeNode & { pan: FakeParam };
    node.pan = new FakeParam();
    return node;
  }

  createBufferSource(): FakeSource {
    const node = new FakeSource();
    this.bufferSources.push(node);
    return node;
  }

  decodeAudioData(_bytes: ArrayBuffer): Promise<FakeBuffer> {
    this.decodeCalls++;
    return Promise.resolve(this.decoded);
  }

  resume(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  createWaveShaper(): FakeNode & { curve: unknown; oversample: string } {
    const node = new FakeNode() as FakeNode & { curve: unknown; oversample: string };
    node.curve = null;
    node.oversample = 'none';
    return node;
  }

  createPanner(): FakeNode & Record<string, unknown> {
    const node = new FakeNode() as FakeNode & Record<string, unknown>;
    node.context = this;
    node.positionX = new FakeParam();
    node.positionY = new FakeParam();
    node.positionZ = new FakeParam();
    node.forwardX = new FakeParam();
    node.forwardY = new FakeParam();
    node.forwardZ = new FakeParam();
    node.upX = new FakeParam();
    node.upY = new FakeParam();
    node.upZ = new FakeParam();
    node.panningModel = 'HRTF';
    node.distanceModel = 'inverse';
    node.refDistance = 1.5;
    node.maxDistance = 20;
    node.rolloffFactor = 1.4;
    node.coneInnerAngle = 360;
    this.panners.push(node);
    return node;
  }

  createDelay(): FakeNode & { delayTime: FakeParam } {
    const node = new FakeNode() as FakeNode & { delayTime: FakeParam };
    node.delayTime = new FakeParam();
    return node;
  }

  createDynamicsCompressor(): FakeNode & Record<string, FakeParam> {
    const node = new FakeNode() as FakeNode & Record<string, FakeParam>;
    node.threshold = new FakeParam();
    node.knee = new FakeParam();
    node.ratio = new FakeParam();
    node.attack = new FakeParam();
    node.release = new FakeParam();
    return node;
  }

  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): FakeBuffer {
    return new FakeBuffer(numberOfChannels, length, sampleRate);
  }
}

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

function note(text: string): void {
  console.log('     ' + text);
}

/* ------------------------------------------------------------------ */
/* 0. the recorded catalogue is real and the manifest tells the truth   */
/* ------------------------------------------------------------------ */

console.log('\nTHE RECORDED CATALOGUE');

const audioEntries = manifest.audio ?? [];
const unresolvedFiles: string[] = [];
for (const entry of audioEntries) {
  const rel = entry.path ?? entry.file ?? '';
  if (!rel) {
    unresolvedFiles.push(entry.id + ' has no path');
    continue;
  }
  const clean = rel.replace(/^\.?\//, '').replace(/^assets\//, '');
  const full = repoPath('public', 'assets', clean);
  try {
    if (!existsSync(full) || statSync(full).size <= 0) {
      unresolvedFiles.push(entry.id + ' -> ' + rel);
    }
  } catch {
    unresolvedFiles.push(entry.id + ' -> ' + rel);
  }
}
check(
  'every recorded audio file the manifest publishes resolves to a non-empty file',
  audioEntries.length > 0 && unresolvedFiles.length === 0,
  audioEntries.length
    ? unresolvedFiles.length
      ? unresolvedFiles.join(', ')
      : audioEntries.length + ' recorded file(s)'
    : 'the manifest publishes no recorded audio',
);
const recordedFlag = manifest.playback?.recordedFilesPlayedByTheGame;
check(
  'the manifest playback flag is truthful',
  recordedFlag === (audioEntries.length > 0 && unresolvedFiles.length === 0),
  'recordedFilesPlayedByTheGame=' + String(recordedFlag),
);

/** True when the engine can make this sound. */
function soundExists(id: string): boolean {
  if (parseFootstepSurface(id)) return true;
  return !!getGenerator(id) || recorded.has(id);
}

/**
 * The world events the game can raise.
 *
 * The list is read out of the source of the type itself, so the check cannot
 * drift away from the union it is checking.
 */
function worldEventKinds(): string[] {
  const source = readFileSync(repoPath('src', 'core', 'types.ts'), 'utf8');
  // The vocabulary is the WORLD_EVENT_KINDS const array; the union type is
  // derived from it, so the array is the source to read for the kinds.
  const match = /export const WORLD_EVENT_KINDS\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(
    source,
  );
  if (!match) return [];
  // Strip comments first: an apostrophe in prose ("the relic's seal") would
  // otherwise pair with the next kind's quote and invent a bogus kind.
  const body = match[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const kinds: string[] = [];
  const re = /'([^']+)'/g;
  let found = re.exec(body);
  while (found) {
    kinds.push(found[1]);
    found = re.exec(body);
  }
  return kinds;
}

/* ------------------------------------------------------------------ */
/* 1. every sound the game asks for exists                             */
/* ------------------------------------------------------------------ */

console.log('\nTHE SOUNDS THE GAME ASKS FOR');

const asked = new Set<string>();
const missing: string[] = [];

function collect(
  table: Record<string, readonly { id: string }[]>,
  where: string,
): void {
  for (const [key, sounds] of Object.entries(table)) {
    for (const sound of sounds) {
      asked.add(sound.id);
      if (!soundExists(sound.id)) missing.push(where + '.' + key + ' -> ' + sound.id);
    }
  }
}

for (const [kind, rule] of Object.entries(EVENT_TABLE)) {
  const variants = [rule.sounds ?? [], ...Object.values(rule.variants ?? {})];
  for (const sounds of variants) {
    for (const sound of sounds) {
      asked.add(sound.id);
      if (!soundExists(sound.id)) missing.push(kind + ' -> ' + sound.id);
    }
  }
}
collect(LOCAL_TABLE as never, 'local');
collect(TOOL_TABLE as never, 'tool');

for (const id of LOOP_IDS) {
  asked.add(id);
  if (!soundExists(id)) missing.push('loop -> ' + id);
}

check(
  'every sound the event tables ask for exists',
  missing.length === 0,
  missing.length ? missing.join(', ') : asked.size + ' distinct ids',
);

/*
 * Every sound can be made.
 *
 * An id in a table is a promise. Building the sound is the proof: every
 * node the synthesiser asks for is created and nothing throws.
 */

const buildCtx = new FakeAudioContext() as unknown as AudioContext;
const toBuild = new Set(asked);
for (const ghost of GHOST_ROSTER) {
  for (const moment of GHOST_MOMENTS) toBuild.add(ghost.sound[moment]);
}

const unbuildable: string[] = [];
let builtCount = 0;
for (const id of toBuild) {
  try {
    let voice: { output: unknown; dispose: () => void } | null = null;
    if (parseFootstepSurface(id)) {
      voice = new FootstepMachine().create(buildCtx, 'wood', {});
    } else {
      const generator = getGenerator(id);
      if (!generator) continue; // it is a recording, not something to build
      voice = generator.create(buildCtx, { rate: 1 });
    }
    if (!voice || !voice.output) {
      unbuildable.push(id + ' made nothing');
      continue;
    }
    voice.dispose();
    builtCount++;
  } catch (err) {
    unbuildable.push(id + ' threw ' + String(err));
  }
}
check(
  'every sound the game asks for can be made',
  unbuildable.length === 0,
  unbuildable.length
    ? unbuildable.slice(0, 4).join(', ')
    : builtCount + ' sounds built',
);

console.log("\nTHE WORLD'S EVENTS");

const kinds = worldEventKinds();
check('the world event kinds were found', kinds.length > 0, kinds.length + ' kinds');

// Round-12: `heartbeat` resolves empty on purpose — the director loop
// owns the pulse and the hunt no longer emits stacking event blobs.
const INTENTIONALLY_SILENT = new Set(['heartbeat']);
const silentEvents: string[] = [];
for (const kind of kinds) {
  const sounds = resolveEventSounds(kind);
  if (sounds.length === 0 && !INTENTIONALLY_SILENT.has(kind)) silentEvents.push(kind);
}
check(
  'every world event is heard',
  silentEvents.length === 0,
  silentEvents.length ? 'silent: ' + silentEvents.join(', ') : kinds.length + ' events',
);

const unresolvable: string[] = [];
for (const kind of kinds) {
  for (const sound of resolveEventSounds(kind)) {
    if (!soundExists(sound.id)) unresolvable.push(kind + ' -> ' + sound.id);
  }
}
check(
  "every world event's sound exists",
  unresolvable.length === 0,
  unresolvable.length ? unresolvable.join(', ') : 'all resolve',
);

/* ------------------------------------------------------------------ */
/* 2. one event, one sound                                              */
/* ------------------------------------------------------------------ */

const doubled: string[] = [];
for (const [kind, rule] of Object.entries(EVENT_TABLE)) {
  const groups = [rule.sounds ?? [], ...Object.values(rule.variants ?? {})];
  for (const sounds of groups) {
    const ids = sounds.map((s) => s.id);
    if (new Set(ids).size !== ids.length) doubled.push(kind);
  }
}
for (const [key, sounds] of Object.entries(LOCAL_TABLE)) {
  const ids = sounds.map((s) => s.id);
  if (new Set(ids).size !== ids.length) doubled.push('local.' + key);
}
for (const [key, sounds] of Object.entries(TOOL_TABLE)) {
  const ids = sounds.map((s) => s.id);
  if (new Set(ids).size !== ids.length) doubled.push('tool.' + key);
}
check(
  'no event plays the same sound twice',
  doubled.length === 0,
  doubled.length ? doubled.join(', ') : 'every event has one voice',
);

/* ------------------------------------------------------------------ */
/* 3. the thirty ghosts have thirty voices                              */
/* ------------------------------------------------------------------ */

console.log('\nTHE VOICES OF THE GHOSTS');

const roster = GHOST_ROSTER;
check(
  'the roster holds thirty ghosts',
  roster.length === 30,
  roster.length + ' ghosts',
);

const unresolvedVoices: string[] = [];
for (const ghost of roster) {
  for (const moment of GHOST_MOMENTS) {
    const id = ghost.sound[moment];
    if (!ghostVoiceParams(id)) unresolvedVoices.push(id);
    else if (!getGenerator(id)) unresolvedVoices.push(id);
  }
}
check(
  'every one of the ninety voices resolves',
  unresolvedVoices.length === 0,
  unresolvedVoices.length
    ? unresolvedVoices.slice(0, 5).join(', ')
    : roster.length * GHOST_MOMENTS.length + ' voices',
);

const withoutProfile = roster
  .filter((ghost) => !GHOST_VOICE_PROFILES[ghost.id])
  .map((ghost) => ghost.id);
check(
  'every ghost has a voice profile of its own',
  withoutProfile.length === 0,
  withoutProfile.length ? withoutProfile.join(', ') : 'no derived voices',
);

/**
 * The signature of a voice: the numbers that make the sound.
 *
 * Two ghosts with the same signature are the same sound with a different
 * name, which is the bug this check exists for.
 */
function signature(id: string): string {
  const p = ghostVoiceParams(id);
  if (!p) return '';
  return [
    p.moment,
    p.register.toFixed(3),
    p.noise,
    p.decay.toFixed(3),
    p.timbre,
    p.attack.toFixed(3),
    p.peak.toFixed(3),
    p.sweep.toFixed(3),
    p.f1.toFixed(2),
    p.f2.toFixed(2),
    p.growl.toFixed(3),
    p.hits,
    p.length.toFixed(3),
  ].join('|');
}

const idleSignatures = new Map<string, string>();
const collisions: string[] = [];
for (const ghost of roster) {
  const sig = signature(ghost.sound.idle);
  const other = idleSignatures.get(sig);
  if (other) collisions.push(ghost.id + ' sounds like ' + other);
  else idleSignatures.set(sig, ghost.id);
}
check(
  'the thirty ghosts are distinguishable by ear',
  collisions.length === 0,
  collisions.length
    ? collisions.join(', ')
    : idleSignatures.size + ' distinct idle voices',
);

const sampled = roster.map((ghost) => ({
  id: ghost.id,
  params: ghostVoiceParams(ghost.sound.idle),
}));
const registers = new Set(sampled.map((s) => s.params?.register.toFixed(2) ?? 'none'));
const formant1 = new Set(sampled.map((s) => s.params?.f1.toFixed(2) ?? 'none'));
const formant2 = new Set(sampled.map((s) => s.params?.f2.toFixed(2) ?? 'none'));
const noises = new Set(sampled.map((s) => s.params?.noise ?? 'none'));
const timbres = new Set(sampled.map((s) => s.params?.timbre ?? 'none'));
check(
  'every sampled ghost has its own pitch register and formants',
  registers.size === roster.length &&
    formant1.size === roster.length &&
    formant2.size === roster.length,
  `${registers.size} registers, ${formant1.size} f1, ${formant2.size} f2 for ${roster.length} ghosts`,
);
const momentCollisions: string[] = [];
for (const moment of GHOST_MOMENTS) {
  const p = roster.map((ghost) => ghostVoiceParams(ghost.sound[moment]));
  const unique = (pick: (v: NonNullable<(typeof p)[number]>) => string): number =>
    new Set(p.map((v) => (v ? pick(v) : 'none'))).size;
  if (
    unique((v) => v.register.toFixed(2)) !== roster.length ||
    unique((v) => v.f1.toFixed(2)) !== roster.length ||
    unique((v) => v.f2.toFixed(2)) !== roster.length
  ) {
    momentCollisions.push(moment);
  }
}
check(
  'the pitch and formants stay distinct for all three moments of every ghost',
  momentCollisions.length === 0,
  momentCollisions.length
    ? momentCollisions.join(', ')
    : `${roster.length} ghosts x ${GHOST_MOMENTS.length} moments`,
);
check(
  'the ghost voices draw on more than one noise colour and timbre',
  noises.size > 1 && timbres.size > 1,
  `${noises.size} noises, ${timbres.size} timbres`,
);

const sameMoment: string[] = [];
for (const ghost of roster) {
  const sigs = GHOST_MOMENTS.map((m) => signature(ghost.sound[m]));
  if (new Set(sigs).size !== sigs.length) sameMoment.push(ghost.id);
}
check(
  "each ghost's three moments are three different sounds",
  sameMoment.length === 0,
  sameMoment.length ? sameMoment.join(', ') : roster.length + ' ghosts',
);

const wrongShape = roster.filter((ghost) =>
  GHOST_MOMENTS.some((moment) => {
    const id = ghost.sound[moment];
    const parsed = parseGhostVoiceId(id);
    return (
      !parsed ||
      parsed.ghostId !== ghost.id ||
      parsed.moment !== moment ||
      id !== GHOST_VOICE_TOKENS[ghost.id] + '-' + moment
    );
  }),
);
check(
  'the voice ids are the ghost token and the moment',
  wrongShape.length === 0,
  wrongShape.length ? wrongShape.map((g) => g.id).join(', ') : 'voice-<hash>-<moment>',
);

const allTokens = roster.flatMap((ghost) =>
  GHOST_MOMENTS.map((moment) => ghost.sound[moment]),
);
const leakedTokens = allTokens.filter((id) =>
  roster.some((ghost) => id.includes(ghost.id)),
);
check(
  'no voice token contains any roster id',
  leakedTokens.length === 0,
  leakedTokens.length
    ? leakedTokens.slice(0, 5).join(', ')
    : allTokens.length + ' tokens',
);
check(
  'the ninety voice tokens are ninety distinct tokens',
  new Set(allTokens).size === allTokens.length,
  new Set(allTokens).size + ' distinct tokens',
);

const pickCue = (cue: ReturnType<typeof encodeGhostVoiceCue>) => ({
  moment: cue.moment,
  register: cue.register,
  noise: cue.noise,
  decay: cue.decay,
  timbre: cue.timbre,
  attack: cue.attack,
  peak: cue.peak,
  sweep: cue.sweep,
  f1: cue.f1,
  f2: cue.f2,
  growl: cue.growl,
  hits: cue.hits,
  length: cue.length,
});
const drift = roster.filter((ghost) => {
  const profile = GHOST_VOICE_PROFILES[ghost.id];
  if (!profile) return true;
  return GHOST_MOMENTS.some((moment) => {
    const params = ghostVoiceParams(ghost.sound[moment]);
    const direct = encodeGhostVoiceCue(moment, profile);
    return (
      !params ||
      params.ghostId !== ghost.id ||
      JSON.stringify(pickCue(params)) !== JSON.stringify(pickCue(direct))
    );
  });
});
check(
  'every voice token synthesises its roster profile unchanged',
  drift.length === 0,
  drift.length
    ? drift.map((g) => g.id).join(', ')
    : '90 tokens -> GHOST_VOICE_PROFILES by roster id',
);

/* ------------------------------------------------------------------ */
/* 4. the sound falls off over the reach it promises                    */
/* ------------------------------------------------------------------ */

console.log('\nTHE SPACE');

check('a sound is silent at its reach', reachGain(USUAL_REACH, USUAL_REACH) === 0);
check(
  'a sound is silent beyond its reach',
  reachGain(USUAL_REACH + 5, USUAL_REACH) === 0,
);
check('a sound is full strength at the listener', spatialGain(0, USUAL_REACH) === 1);

let falls = true;
let previous = spatialGain(0, USUAL_REACH);
for (let d = 0.5; d <= USUAL_REACH; d += 0.5) {
  const g = spatialGain(d, USUAL_REACH);
  if (g > previous + 1e-9) falls = false;
  previous = g;
}
check('the falloff never rises as the sound goes away', falls);
check(
  'a sound is silent at its reach in the whole model',
  spatialGain(USUAL_REACH, USUAL_REACH) === 0,
  spatialGain(USUAL_REACH, USUAL_REACH).toFixed(4),
);
check(
  'a sound is silent beyond its reach in the whole model',
  spatialGain(USUAL_REACH + 5, USUAL_REACH) === 0,
);

let shorterIsQuieter = true;
for (const d of [1, 3, 6, 9, 11]) {
  if (!(spatialGain(d, 12) < spatialGain(d, USUAL_REACH))) shorterIsQuieter = false;
}
check(
  'a shorter reach is quieter at every distance inside it',
  shorterIsQuieter,
  '12 m against ' + USUAL_REACH + ' m',
);
check(
  'the reach of twelve metres silences the sound at twelve',
  spatialGain(12, 12) === 0,
);

check(
  'a wall muffles and quietens',
  OCCLUSION_CUTOFF_HZ < 20000 && OCCLUSION_ATTENUATION_DB < 0,
  OCCLUSION_CUTOFF_HZ + ' Hz at ' + OCCLUSION_ATTENUATION_DB + ' dB',
);

// The EMF field: level raises the beep, distance inside the reach lowers it.
const emf0 = emfLevelScale(0, 2, USUAL_REACH);
const emf1 = emfLevelScale(1, 2, USUAL_REACH);
const emf5 = emfLevelScale(5, 2, USUAL_REACH);
check(
  'the EMF buzz is silent at level 0 and louder and higher at level 5',
  emf0.gain === 0 && emf5.gain > emf1.gain && emf1.gain > 0 && emf5.rate > emf1.rate,
  `g ${emf0.gain.toFixed(2)} -> ${emf1.gain.toFixed(2)} -> ${emf5.gain.toFixed(2)}, r ${emf1.rate.toFixed(2)} -> ${emf5.rate.toFixed(2)}`,
);
const emfClose = emfLevelScale(4, 2, USUAL_REACH);
const emfFar = emfLevelScale(4, 12, USUAL_REACH);
const emfPast = emfLevelScale(4, USUAL_REACH + 1, USUAL_REACH);
check(
  'the EMF buzz falls in gain and rate as the emitter moves away',
  emfClose.gain > emfFar.gain && emfFar.gain > 0 && emfClose.rate > emfFar.rate,
  `g ${emfClose.gain.toFixed(3)} -> ${emfFar.gain.toFixed(3)}, r ${emfClose.rate.toFixed(3)} -> ${emfFar.rate.toFixed(3)}`,
);
check(
  'the EMF buzz is silent past its reach',
  emfPast.gain === 0,
  emfPast.gain.toFixed(3),
);
let emfReadsFall = true;
let lastRead = emfLevelForDistance(EMF_NEAR_DISTANCE);
for (let d = EMF_NEAR_DISTANCE; d <= EMF_FAR_DISTANCE; d += 0.5) {
  const read = emfLevelForDistance(d);
  if (read > lastRead) emfReadsFall = false;
  lastRead = read;
}
check(
  'the EMF needle reads 5 at the ghost and 0 at its outer distance',
  emfLevelForDistance(EMF_NEAR_DISTANCE) === 5 &&
    emfLevelForDistance(EMF_FAR_DISTANCE) === 0 &&
    emfReadsFall,
  `${emfLevelForDistance(EMF_NEAR_DISTANCE)} -> ${emfLevelForDistance(EMF_FAR_DISTANCE)}`,
);

/* ------------------------------------------------------------------ */
/* 5. the mix                                                            */
/* ------------------------------------------------------------------ */

console.log('\nTHE MIX');

const order = MIX_LAYERS.map((l) => l.id);
const expectedOrder = ['ambience', 'drone', 'player', 'world', 'ghost'];
check(
  'the layers mix in the documented order',
  order.join(',') === expectedOrder.join(','),
  order.join(' < '),
);

let rising = true;
for (let i = 1; i < MIX_LAYERS.length; i++) {
  if (MIX_LAYERS[i].priority <= MIX_LAYERS[i - 1].priority) rising = false;
}
check('every layer is heard over the one below it', rising);

const ghostLayer = MIX_LAYERS.find((l) => l.id === 'ghost');
check(
  "the ghost's own voice is on the voice bus",
  !!ghostLayer && ghostLayer.bus === 'voice',
  ghostLayer?.bus,
);
const droneLayer = MIX_LAYERS.find((l) => l.id === 'drone');
check(
  'the sanity drone is a bed, on the ambience bus',
  !!droneLayer && droneLayer.bus === 'ambience',
  droneLayer?.bus,
);

const momentEvents: Array<[string, string]> = [
  ['scream', 'hunt'],
  ['writing', 'idle'],
  ['sing', 'event'],
];
const wrongBus: string[] = [];
const wrongVoice: string[] = [];
for (const ghost of roster) {
  for (const [type, moment] of momentEvents) {
    const sounds = resolveEventSounds('ghostEvent', { ghost: ghost.id, type });
    if (sounds.length !== 1) {
      wrongVoice.push(ghost.id + '/' + type + ' made ' + sounds.length + ' sounds');
      continue;
    }
    const sound = sounds[0];
    if (sound.bus !== 'voice') {
      wrongBus.push(ghost.id + '/' + type + ' on ' + sound.bus);
    }
    if (sound.id !== ghost.sound[moment]) {
      wrongVoice.push(ghost.id + '/' + type + ' -> ' + sound.id);
    }
  }
}
check(
  "a ghost event is heard in the ghost's own voice",
  wrongVoice.length === 0,
  wrongVoice.length
    ? wrongVoice.slice(0, 4).join(', ')
    : roster.length * momentEvents.length + ' events',
);
check(
  "the ghost's voices go on the voice bus",
  wrongBus.length === 0,
  wrongBus.length ? wrongBus.slice(0, 4).join(', ') : 'every voice on the voice bus',
);

check(
  "the drone sits under the investigator's own steps",
  LAYER_CEILINGS.drone < LAYER_CEILINGS.player,
  'drone ' + LAYER_CEILINGS.drone + ', player ' + LAYER_CEILINGS.player,
);
check(
  'a hunt pushes the room further down than a close ghost',
  HUNT_DUCK > PRESENCE_DUCK,
  HUNT_DUCK + ' against ' + PRESENCE_DUCK,
);

/* ------------------------------------------------------------------ */
/* 6. the room                                                           */
/* ------------------------------------------------------------------ */

console.log('\nTHE ROOM');

const known = new Set<string>(AMBIENCE_LAYERS);
const unknownBeds: string[] = [];
const mapBeds = new Map<string, string[]>();
for (const map of MAP_SPECS) {
  const layers = map.ambience ?? [];
  mapBeds.set(map.id, [...layers]);
  for (const layer of layers) {
    if (!known.has(layer)) unknownBeds.add(map.id + ' -> ' + layer);
  }
}
check(
  "every map's bed is one the engine knows",
  unknownBeds.length === 0,
  unknownBeds.length ? unknownBeds.join(', ') : MAP_SPECS.length + ' maps',
);

let sameBed = '';
const seen = new Map<string, string>();
for (const [map, layers] of mapBeds) {
  const key = [...layers].sort().join(',');
  const other = seen.get(key);
  if (other) sameBed = map + ' sounds like ' + other;
  else seen.set(key, map);
}
check(
  'the eight maps do not name the same bed',
  sameBed === '',
  sameBed || '8 distinct beds',
);

// A bed nothing asks for is a bed nobody hears: every bed the engine knows is
// either named by a location or driven by the director.
const STATE_NAMES = ['presence', 'tension', 'hunt'];
const unasked = AMBIENCE_LAYERS.filter(
  (id) =>
    !STATE_NAMES.includes(id) &&
    ![...mapBeds.values()].some((beds) => beds.includes(id)),
);
check(
  'every bed the engine knows is a bed something plays',
  unasked.length === 0,
  unasked.length ? unasked.join(', ') : AMBIENCE_LAYERS.length + ' beds in use',
);

const stateBeds = STATE_NAMES.filter((b) => !known.has(b));
check(
  'the room can react to the state of the night',
  stateBeds.length === 0,
  stateBeds.length ? stateBeds.join(', ') : 'presence, tension, hunt',
);

note('each location and the bed it names:');
for (const [map, layers] of mapBeds) {
  note('  ' + map.padEnd(16) + layers.join(', '));
}

/* Every bed the room can play can be built. */
const bedCtx = new FakeAudioContext();
const bedOut = bedCtx.createGain();
const mix = new AmbienceMix(
  bedCtx as unknown as AudioContext,
  bedOut as unknown as GainNode,
);
const unbuiltBeds: string[] = [];
for (const id of AMBIENCE_LAYERS) {
  try {
    mix.set(id, true);
    mix.set(id, false);
  } catch (err) {
    unbuiltBeds.push(id + ' threw ' + String(err));
  }
}
mix.stopAll();
mix.dispose();
check(
  'every bed the room can play can be built',
  unbuiltBeds.length === 0,
  unbuiltBeds.length
    ? unbuiltBeds.slice(0, 4).join(', ')
    : AMBIENCE_LAYERS.length + ' beds built',
);

/* ------------------------------------------------------------------ */
/* 7. the same sound twice is the same sound                            */
/* ------------------------------------------------------------------ */

console.log('\nTHE DETERMINISM');

const twice = roster.every((ghost) => {
  const a = JSON.stringify(ghostVoiceParams(ghost.sound.hunt));
  const b = JSON.stringify(ghostVoiceParams(ghost.sound.hunt));
  return a === b && a !== 'null';
});
check('a voice is the same voice every time it is asked for', twice);

const seeded = randomFor('white:4.00');
const seededAgain = randomFor('white:4.00');
const other = randomFor('pink:4.00');
check(
  'the noise is seeded by what it is',
  seeded() === seededAgain() && seeded() !== other(),
);

/* ------------------------------------------------------------------ */
/* 8. the tool in hand is heard                                         */
/* ------------------------------------------------------------------ */

console.log('\nTHE TOOLS IN HAND');

/*
 * A tool in hand has a continuous voice: the EMF buzz, the spirit box's
 * carrier, the UV lamp's hum and the D.O.T.S. projector.
 *
 * Two bugs lived in that path and neither one made a sound. The director
 * normalises the id it is handed before it looks the tool up, and the
 * normaliser stripped the letter s along with the separators, so
 * 'spiritbox' arrived as 'piritbox' and 'dots' as 'dot'. The tool was in
 * hand and its loop never started: silent, and invisible on any screen.
 *
 * The checks below fail on either half of that — an id that does not
 * survive normalisation, and a loop that never reaches the engine — and
 * on the loop not being released when the tool is put away.
 */

/** The loop each tool drives, and the engine sound behind it. */
const TOOL_LOOP: Record<string, { loop: string; sound: string }> = {
  emf: { loop: 'emf', sound: 'emfBuzz' },
  spiritbox: { loop: 'spiritbox', sound: 'spiritBox' },
  uv: { loop: 'uv', sound: 'uvHum' },
  dots: { loop: 'dots', sound: 'dotsProjector' },
};

const unnormalised = TOOL_DEFS.filter(
  (tool) => normalizeToolId(tool.id) !== tool.id,
).map((tool) => tool.id);
check(
  "every tool id survives the director's normalisation unchanged",
  unnormalised.length === 0,
  unnormalised.length
    ? unnormalised.join(', ') + ' (the id is not the id the director looks up)'
    : TOOL_DEFS.length + ' ids',
);

/** An engine that writes down the layers it was asked for, and their release. */
class LoopEngine implements AudioEngine {
  /** Every spatial source the director started, in order. */
  readonly started: string[] = [];
  /** Every source it released, in order. */
  readonly stopped: string[] = [];

  readonly ready = true;
  readonly context: AudioContext | null = null;

  async init(): Promise<void> {
    /* the engine is never really started */
  }
  async resume(): Promise<void> {
    /* ignore */
  }
  playOneShot(): void {
    /* ignore */
  }
  playSpatial(id: string): AudioHandle {
    this.started.push(id);
    return {
      stop: () => this.stopped.push(id),
      setGain: () => undefined,
      setPosition: () => undefined,
      setLevel: () => undefined,
    };
  }
  setListener(): void {
    /* ignore */
  }
  setBus(): void {
    /* ignore */
  }
  setAmbience(): void {
    /* ignore */
  }
  stopAll(): void {
    /* ignore */
  }
  duck(): void {
    /* ignore */
  }
  setMasterVolume(): void {
    /* ignore */
  }
  setOcclusionProvider(): void {
    /* ignore */
  }
}

const unstarted: string[] = [];
const extraLoops: string[] = [];
const repeated: string[] = [];
const heldOn: string[] = [];

for (const [tool, map] of Object.entries(TOOL_LOOP)) {
  const engine = new LoopEngine();
  const director = createAudioDirector(engine as unknown as AudioEngine);
  const player: DirectorContext['player'] = {
    pos: { x: 0, y: 0, z: 0 },
    carrying: tool,
    flashlightOn: false,
    sanity: 100,
    moving: false,
    sprinting: false,
    surface: 'wood',
  };
  const frame = (): void => {
    director.update({
      player,
      ghost: null,
      active: true,
      events: { events: [] },
      dt: 1 / 60,
    });
  };

  // Two frames: a layer is persistent, so the second must not make a second one.
  frame();
  frame();
  if (!director.activeLoops.includes(map.loop)) unstarted.push(tool);
  if (!engine.started.includes(map.sound)) {
    unstarted.push(tool + ' asked for ' + (engine.started.join(',') || 'nothing'));
  }
  if (director.activeLoops.length !== 1) {
    extraLoops.push(tool + ' runs ' + (director.activeLoops.join('+') || 'nothing'));
  }
  if (engine.started.filter((id) => id === map.sound).length !== 1) {
    repeated.push(
      tool + ' started ' + engine.started.filter((id) => id === map.sound).length,
    );
  }

  // The tool is put away: the layer must go with it.
  player.carrying = null;
  frame();
  if (director.activeLoops.length !== 0) {
    extraLoops.push(
      tool + ' left ' + (director.activeLoops.join('+') || 'nothing') + ' running',
    );
  }
  if (!engine.stopped.includes(map.sound)) heldOn.push(tool);
  director.dispose();
}

check(
  'every tool in hand is heard: the EMF, the spirit box, the UV lamp, the D.O.T.S.',
  unstarted.length === 0,
  unstarted.length ? unstarted.join(', ') : Object.keys(TOOL_LOOP).length + ' tools',
);
check(
  'the tool in hand is the only layer the player runs',
  extraLoops.length === 0,
  extraLoops.length ? extraLoops.join(', ') : 'one loop at a time',
);
check(
  'a layer is started once and then modulated, not started again every frame',
  repeated.length === 0,
  repeated.length ? repeated.join(', ') : 'one source per layer',
);
check(
  'putting the tool away releases its layer',
  heldOn.length === 0,
  heldOn.length ? heldOn.join(', ') + ' still running' : 'every handle stopped',
);

/* ------------------------------------------------------------ the voice range */

console.log('\nTHE VOICE RANGE');

// An engine that records the spatial plays with their options, so the
// range a voice was limited to is observable (loop engine above ignores
// opts). Wave 58: the Myling's 12 m rule range reaches playSpatial when
// the ctx carries the ghost id, and is undefined without one (client
// secrecy by design: the snapshot id never travels, and the range must
// not reveal which ghost it is).
class RangeEngine implements AudioEngine {
  readonly spatial: { id: unknown; maxDistance?: number }[] = [];
  readonly ready = true;
  readonly context: AudioContext | null = null;
  async init(): Promise<void> {}
  async resume(): Promise<void> {}
  playOneShot(): void {}
  playSpatial(id: string, _pos: unknown, opts?: { maxDistance?: number }): AudioHandle {
    this.spatial.push({ id, maxDistance: opts?.maxDistance });
    return {
      stop: () => undefined,
      setGain: () => undefined,
      setPosition: () => undefined,
      setLevel: () => undefined,
    };
  }
  setListener(): void {}
  setBus(): void {}
  setAmbience(): void {}
  stopAll(): void {}
  duck(): void {}
  setMasterVolume(): void {}
  setOcclusionProvider(): void {}
}

const rangeCtx = (ghostId: string | undefined) => ({
  player: {
    pos: { x: 0, y: 0, z: 0 },
    carrying: null,
    flashlightOn: false,
    sanity: 100,
    moving: false,
    sprinting: false,
    surface: 'wood',
  },
  ghost: {
    id: ghostId,
    pos: { x: 5, y: 0, z: 0 },
    mode: 'hunt',
    distance: 5,
    visible: true,
  },
  active: true,
  events: { events: [] },
  dt: 1 / 60,
});

const mylingEngine = new RangeEngine();
const mylingDirector = createAudioDirector(mylingEngine as unknown as AudioEngine);
for (let i = 0; i < 90; i++) {
  mylingDirector.update(rangeCtx('myling') as never);
}
check(
  'the Myling hunt voice is limited to its 12 m rule range',
  mylingEngine.spatial.some((s) => s.maxDistance === 12),
  JSON.stringify(mylingEngine.spatial),
);
mylingDirector.dispose();

const noIdEngine = new RangeEngine();
const noIdDirector = createAudioDirector(noIdEngine as unknown as AudioEngine);
for (let i = 0; i < 90; i++) {
  noIdDirector.update(rangeCtx(undefined) as never);
}
check(
  'without a ghost id the range is undefined (client secrecy by design)',
  noIdEngine.spatial.length > 0 &&
    noIdEngine.spatial.every((s) => s.maxDistance === undefined),
  JSON.stringify(noIdEngine.spatial),
);
noIdDirector.dispose();

const mylingHunt = GHOST_VOICE_TOKENS.myling + '-hunt';
const eventEngine = new RangeEngine();
const eventDirector = createAudioDirector(eventEngine as unknown as AudioEngine);
eventDirector.update({
  ...rangeCtx(undefined),
  events: {
    events: [{ kind: 'ghostEvent', data: { ghost: 'myling', type: 'scream' } }],
  },
} as never);
const hostMyling = eventEngine.spatial.find(
  (s) => s.id === mylingHunt && s.maxDistance === 12,
);
check(
  'a ghost voice event carries its rule range from the event ghost',
  hostMyling !== undefined,
  JSON.stringify(eventEngine.spatial),
);
eventDirector.dispose();

// The wire shape of the same event: the publish boundary strips the ghost
// id and carries the resolved sound id and rule range instead.
const wireVoiceSounds = resolveEventSounds('ghostEvent', {
  type: 'scream',
  voice: mylingHunt,
});
check(
  'a wire ghost event resolves its named voice without a ghost id',
  wireVoiceSounds.length === 1 &&
    wireVoiceSounds[0]?.id === mylingHunt &&
    wireVoiceSounds[0]?.bus === 'voice',
  JSON.stringify(wireVoiceSounds),
);

const wireEngine = new RangeEngine();
const wireDirector = createAudioDirector(wireEngine as unknown as AudioEngine);
wireDirector.update({
  ...rangeCtx(undefined),
  events: {
    events: [
      {
        kind: 'ghostEvent',
        data: { type: 'scream', voice: mylingHunt, voiceRange: 12 },
      },
    ],
  },
} as never);
const wireMyling = wireEngine.spatial.find(
  (s) => s.id === mylingHunt && s.maxDistance === 12,
);
check(
  'a wire ghost voice event carries its numeric range with no ghost id',
  wireMyling !== undefined,
  JSON.stringify(wireEngine.spatial),
);
check(
  'the host ghost path and wire voice path resolve the same Myling voice at 12 m',
  hostMyling?.id === wireMyling?.id &&
    hostMyling?.maxDistance === wireMyling?.maxDistance,
  JSON.stringify({ host: hostMyling, wire: wireMyling }),
);
wireDirector.dispose();

/* ------------------------------------------------------------------ */
/* 9. the engine plays the recorded file first, synthesis as fallback   */
/* ------------------------------------------------------------------ */

console.log('\nTHE RECORDED PLAYBACK');

const settle = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function fakeResponse(body: {
  json?: unknown;
  bytes?: number;
  ok?: boolean;
}): Response {
  return {
    ok: body.ok ?? true,
    status: body.ok === false ? 404 : 200,
    json: async () => body.json,
    arrayBuffer: async () => new ArrayBuffer(body.bytes ?? 0),
  } as unknown as Response;
}

const realFetch = globalThis.fetch;
const realAudio = (globalThis as unknown as { AudioContext?: unknown }).AudioContext;
const manifestText = readFileSync(
  repoPath('public', 'assets', 'manifest.json'),
  'utf8',
);

try {
  let audioPresent = true;
  const fetchedUrls: string[] = [];
  const fakeFetch = async (input: unknown): Promise<Response> => {
    const url = typeof input === 'string' ? input : String(input);
    fetchedUrls.push(url);
    if (url.endsWith('assets/manifest.json')) {
      return fakeResponse({ json: JSON.parse(manifestText), ok: true });
    }
    if (audioPresent && /\.(mp3|wav)$/i.test(url)) {
      return fakeResponse({ bytes: 32 });
    }
    return fakeResponse({ ok: false });
  };
  (globalThis as unknown as { fetch: typeof fetch }).fetch =
    fakeFetch as unknown as typeof fetch;
  (globalThis as unknown as { AudioContext: unknown }).AudioContext =
    FakeAudioContext as unknown as typeof AudioContext;

  // A file in the shipped manifest: decoded and played, one-shot and spatial.
  audioPresent = true;
  FakeAudioContext.last = null;
  const engine = new AudioEngineImpl();
  await engine.init();
  const recCtx = FakeAudioContext.last;
  if (!recCtx) throw new Error('the engine created no AudioContext');
  engine.setListener({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
  engine.playOneShot('footstep:gravel', { gain: 0.6 });
  const spatialHandle = engine.playSpatial(
    'footstep:gravel',
    { x: 4, y: 0, z: 0 },
    { gain: 0.8, maxDistance: USUAL_REACH },
  );
  await settle(40);
  const decodedSources = recCtx.bufferSources.filter(
    (s) => s.buffer === recCtx.decoded,
  );
  check(
    'the engine resolves a manifest recording to its published file URL',
    fetchedUrls.some((u) => u.endsWith('assets/audio/footsteps/footsteps_gravel.mp3')),
    fetchedUrls.filter((u) => /\.(mp3|wav)$/i.test(u)).join(', ') ||
      'no audio URL fetched',
  );
  check(
    'the engine decodes recorded audio with decodeAudioData and plays the buffer',
    recCtx.decodeCalls > 0 &&
      decodedSources.length >= 2 &&
      decodedSources.every((s) => s.started),
    `${recCtx.decodeCalls} decode(s), ${decodedSources.length} buffer source(s)`,
  );
  check(
    'recorded spatial playback goes through the HRTF panner chain',
    recCtx.panners.length > 0,
    recCtx.panners.length + ' panner(s)',
  );
  spatialHandle.stop();
  engine.dispose();
  await settle(200);

  // No file: the synthesiser is the fallback and still makes the sound.
  audioPresent = false;
  FakeAudioContext.last = null;
  const fallbackEngine = new AudioEngineImpl();
  await fallbackEngine.init();
  const fallbackCtx = FakeAudioContext.last;
  if (!fallbackCtx) throw new Error('the fallback engine created no AudioContext');
  fallbackEngine.playOneShot('switchClick', { gain: 0.5 });
  await settle(80);
  check(
    'when a recording is absent or fails, the synthesiser is the fallback',
    fallbackCtx.decodeCalls === 0 &&
      fallbackCtx.bufferSources.length > 0 &&
      fallbackCtx.oscillators.length > 0,
    `${fallbackCtx.decodeCalls} decode(s), ${fallbackCtx.oscillators.length} oscillator(s)`,
  );
  fallbackEngine.dispose();
  await settle(20);
} finally {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = realFetch;
  if (realAudio === undefined) {
    delete (globalThis as unknown as { AudioContext?: unknown }).AudioContext;
  } else {
    (globalThis as unknown as { AudioContext: unknown }).AudioContext = realAudio;
  }
}

console.log('');
if (failures.length) {
  console.error(failures.length + ' check(s) failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('Every audio check passed.\n');
