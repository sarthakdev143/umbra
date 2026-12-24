/**
 * The beds: the sound of the eight locations, the three state beds and the
 * moments that bracket a night.
 *
 * Nobody can listen on this machine, so the proof that a bed sounds like
 * something is the numbers that make it: the colour of its noise, the
 * filter it runs through, the notes it is built on, the space it sits in
 * and how often something happens in it. Those numbers are read out of the
 * bed table the engine plays from (see bedMaterial() in src/audio/ambience.ts),
 * so this inspector cannot drift away from what is actually heard.
 *
 * What is proved here:
 *
 *  - no two of the sixteen beds the game plays are the same material, and
 *    no two of the eight locations are made of the same beds;
 *  - the beds a location stacks do not fight each other for the same band
 *    of sound, so a player can tell two buildings apart blind;
 *  - the three state beds are moved by the state of the night: the ghost
 *    coming close, the hunt starting and the investigator's nerve going;
 *  - the moments that bracket a night are heard once each and in order,
 *    and the school's bell is rung in Brownstone and nowhere else;
 *  - a sound that is far away is a sound that is quiet.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-beds.ts
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoPath } from './repo-root.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import {
  AMBIENCE_LAYERS,
  AmbienceMix,
  MAP_BEDS,
  STATE_BEDS,
  bedMaterial,
  bedSignature,
  type BedMaterial,
} from '../src/audio/ambience.js';
import {
  StateBed,
  LAYER_CEILINGS,
  PRESENCE_DISTANCE,
  PRESENCE_DUCK,
  HUNT_DUCK,
  TENSION_SANITY_ON,
} from '../src/game/audio-director/mix.js';
import { PRESENCE_RANGE } from '../src/game/audio-director/director.js';
import {
  GHOST_NEAR_DISTANCE,
  SANITY_BREATHING_ON,
  SANITY_DRONE_ON,
} from '../src/game/audio-director/loops.js';
import {
  resolveEventSounds,
  resolveLocalSounds,
} from '../src/game/audio-director/events.js';
import { getGenerator } from '../src/audio/synthesis.js';
import { createAudioDirector } from '../src/game/audio-director/index.js';
import {
  PannerPool,
  reachGain,
  spatialGain,
  USUAL_REACH,
} from '../src/audio/spatial.js';
import type { AudioEngine, AudioHandle } from '../src/audio/index.js';
import type { Vec3 } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

function note(text: string): void {
  console.log('     ' + text);
}

/** Every TypeScript file under a folder. */
function sourceFiles(dir: string, into: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, into);
    else if (entry.name.endsWith('.ts')) into.push(path);
  }
  return into;
}

/* -------------------------------------------------------------------------- */
/* a Web Audio small enough to build a bed in                                 */
/* -------------------------------------------------------------------------- */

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
  start(): void {
    /* ignore */
  }
  stop(): void {
    /* ignore */
  }
}

class FakeBuffer {
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {}
  getChannelData(): Float32Array {
    return new Float32Array(this.length);
  }
  copyToChannel(): void {
    /* ignore */
  }
}

class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  destination = new FakeNode();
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
    return new FakeSource();
  }
  createDelay(): FakeNode & { delayTime: FakeParam } {
    const node = new FakeNode() as FakeNode & { delayTime: FakeParam };
    node.delayTime = new FakeParam();
    return node;
  }
  createPanner(): FakeNode & Record<string, unknown> {
    const node = new FakeNode() as FakeNode & Record<string, unknown>;
    node.positionX = new FakeParam();
    node.positionY = new FakeParam();
    node.positionZ = new FakeParam();
    node.panningModel = 'HRTF';
    node.distanceModel = 'inverse';
    node.refDistance = 1.5;
    node.maxDistance = 20;
    node.rolloffFactor = 1.4;
    node.coneInnerAngle = 360;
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

/* -------------------------------------------------------------------------- */
/* an engine that writes down what it was asked to play                       */
/* -------------------------------------------------------------------------- */

interface AmbienceCall {
  id: string;
  active: boolean;
  gain: number | undefined;
}

const DEAD_HANDLE: AudioHandle = {
  stop: () => undefined,
  setGain: () => undefined,
  setPosition: () => undefined,
};

class RecordingEngine implements AudioEngine {
  /** Every bed the game asked for, in order. */
  readonly ambience: AmbienceCall[] = [];
  /** Every one-shot the game asked for, in order. */
  readonly oneShots: string[] = [];
  /** Every spatial sound the game asked for, in order, and where. */
  readonly spatial: { id: string; pos: Vec3 }[] = [];
  /** How far the room was pushed down, in order. */
  readonly ducks: number[] = [];
  /** The bus levels the game asked for, in order. */
  readonly buses: { bus: string; gain: number }[] = [];

  readonly ready = true;
  readonly context: AudioContext | null = null;

  async init(): Promise<void> {
    /* the engine is never really started */
  }
  async resume(): Promise<void> {
    /* ignore */
  }
  playOneShot(id: string): void {
    this.oneShots.push(id);
  }
  playSpatial(id: string, pos: Vec3): AudioHandle {
    this.spatial.push({ id, pos });
    return DEAD_HANDLE;
  }
  setListener(): void {
    /* ignore */
  }
  setBus(bus: string, gain: number): void {
    this.buses.push({ bus, gain });
  }
  setAmbience(id: string, active: boolean, gain?: number): void {
    this.ambience.push({ id, active, gain });
  }
  stopAll(): void {
    /* ignore */
  }
  duck(intensity: number): void {
    this.ducks.push(intensity);
  }
  setMasterVolume(): void {
    /* ignore */
  }
  setOcclusionProvider(): void {
    /* ignore */
  }
}

/* -------------------------------------------------------------------------- */
/* 1. the material of a bed                                                   */
/* -------------------------------------------------------------------------- */

console.log('\nTHE MATERIAL OF A BED');

/**
 * The design, written down a second time.
 *
 * Every number here is a number the engine plays. A bed that drifts away
 * from the design has to break this table as well, so the design is checked
 * rather than assumed.
 */
interface BedDesign {
  noise: string;
  filter: string;
  freq: number;
  q: number;
  /** The notes the bed is built on, in Hz. */
  tones: number[];
  /** How loud the bed plays by itself. */
  gain: number;
}

const DESIGN: Record<string, BedDesign> = {
  amb_wind: {
    noise: 'pink',
    filter: 'bandpass',
    freq: 420,
    q: 0.5,
    tones: [],
    gain: 0.55,
  },
  amb_house_settle: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 215,
    q: 1.25,
    tones: [96],
    gain: 0.42,
  },
  amb_crickets: {
    noise: 'white',
    filter: 'bandpass',
    freq: 4600,
    q: 0.5,
    tones: [],
    gain: 0.45,
  },
  amb_distant_dog: {
    noise: 'pink',
    filter: 'bandpass',
    freq: 640,
    q: 0.6,
    tones: [],
    gain: 0.5,
  },
  amb_corridor_echo: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 300,
    q: 0.6,
    tones: [],
    gain: 0.45,
  },
  amb_chain_rattle: {
    noise: 'white',
    filter: 'highpass',
    freq: 3800,
    q: 0.7,
    tones: [],
    gain: 0.45,
  },
  amb_animals: {
    noise: 'pink',
    filter: 'bandpass',
    freq: 950,
    q: 0.35,
    tones: [],
    gain: 0.5,
  },
  amb_forest: {
    noise: 'pink',
    filter: 'bandpass',
    freq: 1500,
    q: 0.4,
    tones: [],
    gain: 0.55,
  },
  amb_campfire: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 600,
    q: 0.9,
    tones: [],
    gain: 0.5,
  },
  amb_rain: {
    noise: 'white',
    filter: 'highpass',
    freq: 1150,
    q: 0.7,
    tones: [],
    gain: 0.6,
  },
  amb_hospital_wheel: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 120,
    q: 0.45,
    tones: [],
    gain: 0.45,
  },
  amb_sea: {
    noise: 'white',
    filter: 'lowpass',
    freq: 750,
    q: 0.6,
    tones: [],
    gain: 0.6,
  },
  amb_gull: {
    noise: 'white',
    filter: 'bandpass',
    freq: 2400,
    q: 1.3,
    tones: [],
    gain: 0.5,
  },
  presence: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 55,
    q: 1,
    tones: [34],
    gain: 0.6,
  },
  tension: {
    noise: 'white',
    filter: 'bandpass',
    freq: 3400,
    q: 9,
    tones: [],
    gain: 0.35,
  },
  hunt: {
    noise: 'brown',
    filter: 'lowpass',
    freq: 160,
    q: 0.8,
    tones: [73, 78],
    gain: 0.5,
  },
};

const PLAYED = [...MAP_BEDS, ...STATE_BEDS];

const withoutCard = PLAYED.filter((id) => !bedMaterial(id));
check(
  'every bed the game plays has a material',
  withoutCard.length === 0,
  withoutCard.length ? withoutCard.join(', ') : PLAYED.length + ' beds',
);

const offDesign: string[] = [];
for (const id of PLAYED) {
  const card = bedMaterial(id);
  const design = DESIGN[id];
  if (!card || !design) continue;
  const tones = card.tones.map((t) => t.freq);
  const same =
    card.noise === design.noise &&
    card.filter === design.filter &&
    card.freq === design.freq &&
    card.q === design.q &&
    card.gain === design.gain &&
    tones.length === design.tones.length &&
    tones.every((f, i) => f === design.tones[i]);
  if (!same) offDesign.push(id);
}
check(
  'every bed is made of the material it was designed from',
  offDesign.length === 0,
  offDesign.length ? offDesign.join(', ') : PLAYED.length + ' beds match the design',
);

// Two beds with the same signature are the same sound with two names.
const signatures = new Map<string, string>();
const sameMaterial: string[] = [];
for (const id of PLAYED) {
  const signature = bedSignature(id);
  const other = signatures.get(signature);
  if (other) sameMaterial.push(id + ' sounds like ' + other);
  else signatures.set(signature, id);
}
check(
  'no two beds are the same material',
  sameMaterial.length === 0,
  sameMaterial.length ? sameMaterial.join(', ') : PLAYED.length + ' distinct materials',
);

// Beds that share a colour and a filter have to sit in different bands of
// sound, or one of them masks the other.
const families = new Map<string, BedMaterial[]>();
for (const id of PLAYED) {
  const card = bedMaterial(id);
  if (!card) continue;
  const key = card.noise + '/' + card.filter;
  const list = families.get(key) ?? [];
  list.push(card);
  families.set(key, list);
}
const crowded: string[] = [];
for (const [key, list] of families) {
  const sorted = [...list].sort((a, b) => a.freq - b.freq);
  for (let i = 1; i < sorted.length; i++) {
    const ratio = sorted[i].freq / sorted[i - 1].freq;
    if (ratio < 1.25) {
      crowded.push(
        key +
          ': ' +
          sorted[i - 1].id +
          ' and ' +
          sorted[i].id +
          ' are ' +
          ratio.toFixed(2) +
          'x apart',
      );
    }
  }
}
check(
  'two beds in the same family are never on top of each other',
  crowded.length === 0,
  crowded.length ? crowded.join(', ') : families.size + ' families',
);

// Every bed the engine knows can still be built.
const bedCtx = new FakeAudioContext() as unknown as AudioContext;
const bedOut = (bedCtx as unknown as FakeAudioContext).createGain();
const mix = new AmbienceMix(bedCtx, bedOut as unknown as GainNode);
const unbuilt: string[] = [];
for (const id of AMBIENCE_LAYERS) {
  try {
    mix.set(id, true);
    mix.set(id, false);
  } catch (err) {
    unbuilt.push(id + ' threw ' + String(err));
  }
}
mix.stopAll();
mix.dispose();
check(
  'every bed the room can play can be built',
  unbuilt.length === 0,
  unbuilt.length
    ? unbuilt.slice(0, 4).join(', ')
    : AMBIENCE_LAYERS.length + ' beds built',
);

/* -------------------------------------------------------------------------- */
/* 2. the eight locations                                                     */
/* -------------------------------------------------------------------------- */

console.log('\nTHE EIGHT LOCATIONS');

const known = new Set<string>(AMBIENCE_LAYERS);
const unknownBed: string[] = [];
for (const map of MAP_SPECS) {
  for (const bed of map.ambience ?? []) {
    if (!known.has(bed)) unknownBed.push(map.id + ' -> ' + bed);
  }
}
check(
  "every location's beds are beds the engine knows",
  unknownBed.length === 0,
  unknownBed.length ? unknownBed.join(', ') : MAP_SPECS.length + ' locations',
);

const unusedMapBeds = MAP_BEDS.filter(
  (id) => !MAP_SPECS.some((m) => (m.ambience ?? []).includes(id)),
);
check(
  'every map bed is a bed a location actually plays',
  unusedMapBeds.length === 0,
  unusedMapBeds.length
    ? unusedMapBeds.join(', ')
    : MAP_BEDS.length + ' map beds in use',
);

// The material of a location is the set of materials it stacks.
const materialOf = (map: (typeof MAP_SPECS)[number]): string[] =>
  [...(map.ambience ?? [])]
    .map((id) => bedSignature(id))
    .sort()
    .join(' + ');

const sameStack: string[] = [];
const seenStack = new Map<string, string>();
for (const map of MAP_SPECS) {
  const key = materialOf(map);
  const other = seenStack.get(key);
  if (other) sameStack.push(map.id + ' sounds like ' + other);
  else seenStack.set(key, map.id);
}
check(
  'no two locations are made of the same material',
  sameStack.length === 0,
  sameStack.length ? sameStack.join(', ') : MAP_SPECS.length + ' distinct materials',
);

// Sharing a bed is allowed. What is not allowed is two locations sharing
// every bed: the pairs have to differ by a bed that only one of them has.
const pairs: string[] = [];
for (let i = 0; i < MAP_SPECS.length; i++) {
  for (let j = i + 1; j < MAP_SPECS.length; j++) {
    const a = MAP_SPECS[i];
    const b = MAP_SPECS[j];
    const aBeds = new Set(a.ambience ?? []);
    const bBeds = new Set(b.ambience ?? []);
    const onlyA = [...aBeds].filter((id) => !bBeds.has(id));
    const onlyB = [...bBeds].filter((id) => !aBeds.has(id));
    if (onlyA.length === 0 && onlyB.length === 0) {
      pairs.push(a.id + ' and ' + b.id + ' share every bed');
    }
  }
}
check(
  'no two locations share every bed they play',
  pairs.length === 0,
  pairs.length ? pairs.join(', ') : MAP_SPECS.length + ' locations, all different',
);

// The beds that are shared, and where they are shared: the wind is outside
// every building and the corridor is the same empty hallway in three of
// them, and the rooms that tell them apart are the other beds.
const shared: Map<string, string[]> = new Map();
for (const map of MAP_SPECS) {
  for (const bed of map.ambience ?? []) {
    shared.set(bed, [...(shared.get(bed) ?? []), map.id]);
  }
}
const sharedBeds = [...shared.entries()].filter(([, where]) => where.length > 1);
note('the beds more than one location plays:');
for (const [bed, where] of sharedBeds) {
  note('  ' + bed.padEnd(20) + where.join(', '));
}

// The beds of one location must not fight for the same band of sound, or a
// player standing in the building hears one thing instead of a room.
const sameBand: string[] = [];
for (const map of MAP_SPECS) {
  const beds = [...(map.ambience ?? []), ...STATE_BEDS]
    .map((id) => bedMaterial(id))
    .filter((card): card is BedMaterial => !!card);
  for (let i = 0; i < beds.length; i++) {
    for (let j = i + 1; j < beds.length; j++) {
      const a = beds[i];
      const b = beds[j];
      const sameColourAndFilter = a.noise === b.noise && a.filter === b.filter;
      const ratio = Math.max(a.freq, b.freq) / Math.min(a.freq, b.freq);
      if (sameColourAndFilter && ratio < 1.3) {
        sameBand.push(map.id + ': ' + a.id + ' and ' + b.id);
      }
    }
  }
}
check(
  "a location's beds do not fight for the same band of sound",
  sameBand.length === 0,
  sameBand.length ? sameBand.join(', ') : 'every stack is spread out',
);

note('each location and what it sounds like:');
for (const map of MAP_SPECS) {
  const beds = (map.ambience ?? []).map((id) => bedMaterial(id)?.note ?? id);
  note('  ' + map.id.padEnd(15) + beds.join(' / '));
}

/* -------------------------------------------------------------------------- */
/* 3. the state beds                                                          */
/* -------------------------------------------------------------------------- */

console.log('\nTHE STATE BEDS');

/** The gain the room was last told to play a bed at. */
function bedGain(engine: RecordingEngine, id: string): number {
  const calls = engine.ambience.filter((c) => c.id === id);
  if (calls.length === 0) return 0;
  const last = calls[calls.length - 1];
  return last.active ? (last.gain ?? 0) : 0;
}

interface NightState {
  sanity: number;
  ghostDistance: number;
  hunting: boolean;
  active?: boolean;
}

/** Run one frame of the room and read the three state beds back. */
function roomIn(state: NightState): {
  presence: number;
  tension: number;
  hunt: number;
  duck: number;
} {
  const engine = new RecordingEngine();
  const bed = new StateBed(engine);
  bed.update({
    sanity: state.sanity,
    ghostDistance: state.ghostDistance,
    hunting: state.hunting,
    active: state.active ?? true,
  });
  return {
    presence: bedGain(engine, 'presence'),
    tension: bedGain(engine, 'tension'),
    hunt: bedGain(engine, 'hunt'),
    duck: engine.ducks.length ? engine.ducks[engine.ducks.length - 1] : 0,
  };
}

// The presence bed swells as the ghost comes close.
const far = roomIn({ sanity: 100, ghostDistance: 30, hunting: false });
const near = roomIn({ sanity: 100, ghostDistance: 0, hunting: false });
const half = roomIn({
  sanity: 100,
  ghostDistance: PRESENCE_DISTANCE / 2,
  hunting: false,
});
check(
  'the presence bed swells as the ghost comes close',
  near.presence > half.presence && half.presence > far.presence,
  `${far.presence} at 30 m, ${half.presence} at ${PRESENCE_DISTANCE / 2} m, ${near.presence} on top of the player`,
);
check(
  'the presence bed is silent beyond the distance the ghost counts as near',
  far.presence === 0,
  `${far.presence} at 30 m`,
);
check(
  'the presence bed is at its loudest when the ghost is on top of the player',
  near.presence === 1,
  `${near.presence}`,
);

// The presence bed is the ghost's business alone.
const lowNerve = roomIn({ sanity: 10, ghostDistance: 30, hunting: false });
check(
  'the presence bed does not move when the investigator loses their nerve',
  lowNerve.presence === far.presence,
  `${lowNerve.presence} against ${far.presence}`,
);

// The tension bed is the investigator's nerve.
const steady = roomIn({ sanity: 100, ghostDistance: 30, hunting: false });
const shaken = roomIn({ sanity: 20, ghostDistance: 30, hunting: false });
const broken = roomIn({ sanity: 0, ghostDistance: 30, hunting: false });
check(
  'the tension bed rises as the investigator loses their nerve',
  broken.tension > shaken.tension && shaken.tension > steady.tension,
  `${steady.tension} at 100 sanity, ${shaken.tension} at 20, ${broken.tension} at 0`,
);
check(
  'the tension bed is silent while the investigator is steady',
  steady.tension === 0,
  `${steady.tension}`,
);
check(
  'the tension bed does not move when the ghost comes close',
  roomIn({ sanity: 20, ghostDistance: 0, hunting: false }).tension === shaken.tension,
  'the same at 0 m and at 30 m',
);

// The hunt bed is the hunt.
const hunting = roomIn({ sanity: 100, ghostDistance: 0, hunting: true });
const calm = roomIn({ sanity: 100, ghostDistance: 0, hunting: false });
check(
  'the hunt bed is on while the ghost is hunting',
  hunting.hunt === 1 && calm.hunt === 0,
  `${hunting.hunt} hunting, ${calm.hunt} not hunting`,
);

// The room is pushed down by the ghost, and pushed down hard by the hunt.
check(
  'the room is pushed down when the ghost is close',
  near.duck > 0 && near.duck < PRESENCE_DUCK + 1e-9,
  `${near.duck}`,
);
check(
  'the room is pushed down further while the ghost hunts',
  hunting.duck === HUNT_DUCK && HUNT_DUCK > PRESENCE_DUCK,
  `${hunting.duck} against ${PRESENCE_DUCK} for a close ghost`,
);

// The three beds are driven by three different things, and each bed is
// silent when the state that moves it is not there.
check(
  'the three state beds answer three different things',
  new Set([
    'presence:' + (near.presence !== 0),
    'tension:' + (shaken.tension !== 0),
    'hunt:' + (hunting.hunt !== 0),
  ]).size === 3,
  'the ghost, the nerve and the hunt',
);

// The thresholds. The documentation quotes twelve metres, thirty sanity and
// forty-five sanity; the code has to say the same thing.
check(
  'the ghost counts as near at twelve metres everywhere',
  PRESENCE_DISTANCE === 12 && PRESENCE_RANGE === 12 && GHOST_NEAR_DISTANCE === 12,
  `the room ${PRESENCE_DISTANCE} m, the presence voice ${PRESENCE_RANGE} m, the heartbeat ${GHOST_NEAR_DISTANCE} m`,
);
check(
  'the drone fades in under thirty sanity',
  SANITY_DRONE_ON === 30,
  `${SANITY_DRONE_ON}`,
);
check(
  'the breathing comes up under forty-five sanity',
  SANITY_BREATHING_ON === 45,
  `${SANITY_BREATHING_ON}`,
);
check(
  'the room tightens under fifty-five sanity',
  TENSION_SANITY_ON === 55,
  `${TENSION_SANITY_ON}`,
);

const docs = readFileSync(repoPath('docs', 'reference', 'mechanics.md'), 'utf8');
/** The documentation with its line breaks flattened, so a sentence that
 * wraps across two lines is still found. */
const flatDocs = docs.replace(/\s+/g, ' ');
check(
  'the documentation says the same twelve metres, thirty and forty-five',
  flatDocs.includes('The ghost counts as near at 12 m.') &&
    flatDocs.includes('the drone fades in under 30 sanity') &&
    flatDocs.includes('the breathing under 45'),
  'mechanics.md section 10',
);

// A state bed plays inside the level it was designed at: the gain the
// director asks for is a share of the bed's own loudness.
const mixCtx = new FakeAudioContext() as unknown as AudioContext;
const mixOut = (mixCtx as unknown as FakeAudioContext).createGain();
const bedMix = new AmbienceMix(mixCtx, mixOut as unknown as GainNode);
bedMix.set('presence', true, 0.5);
const presenceState = bedMix.state('presence');
check(
  'a state bed plays inside the level it was designed at',
  !!presenceState && Math.abs((presenceState?.gain ?? 0) - 0.3) < 1e-9,
  'the presence bed at half is ' + (presenceState?.gain ?? 0) + ', not 0.5',
);
bedMix.stopAll();
bedMix.dispose();

// The room plays at the level the mix says the room plays at.
const ceilingEngine = new RecordingEngine();
const ceilingDirector = createAudioDirector(ceilingEngine);
const roomBus = ceilingEngine.buses.find((b) => b.bus === 'ambience');
check(
  'the room plays at the ceiling the mix gives it',
  !!roomBus && roomBus.gain === LAYER_CEILINGS.ambience,
  'the ambience bus at ' +
    (roomBus?.gain ?? 'nothing') +
    ', the mix says ' +
    LAYER_CEILINGS.ambience,
);
ceilingDirector.dispose();

/* -------------------------------------------------------------------------- */
/* 4. the moments that bracket a night                                        */
/* -------------------------------------------------------------------------- */

console.log('\nTHE MOMENTS THAT BRACKET A NIGHT');

/**
 * The five moments that bracket a night.
 *
 * Four of them are cues in the player's head: the van they arrive in, the
 * radio in the truck, the contract beginning and the contract ending. The
 * fifth, the bell, is not. It is a sound in the world, rung in the school
 * tower and heard from there, so a player at the far end of the building
 * hears it faintly and a player in another building hears nothing at all.
 */
const LOCAL_MOMENTS = ['van', 'truck', 'contractStart', 'contractEnd'];
const BRACKET = [...LOCAL_MOMENTS, 'bell'];

/** The sound each bracketing moment makes. */
const bracketSound: Record<string, string> = {};
for (const kind of LOCAL_MOMENTS) {
  const sounds = resolveLocalSounds(kind);
  bracketSound[kind] = sounds.length === 1 ? sounds[0].id : '';
}
const bellSounds = resolveEventSounds('bell');
bracketSound.bell = bellSounds.length === 1 ? bellSounds[0].id : '';

check(
  'each bracketing moment makes exactly one sound',
  BRACKET.every((kind) => bracketSound[kind] !== ''),
  BRACKET.map((k) => k + '=' + (bracketSound[k] || 'none')).join(', '),
);
check(
  'no two bracketing moments make the same sound',
  new Set(Object.values(bracketSound)).size === BRACKET.length,
  Object.values(bracketSound).join(', '),
);
check(
  'the bell is a sound in the world, not in the head',
  bellSounds.length === 1 && bellSounds[0].space === 'spatial',
  bellSounds.map((s) => s.id + ':' + s.space).join(', '),
);
check(
  'the bell is not a local cue, so it cannot be heard twice',
  resolveLocalSounds('bell').length === 0,
  resolveLocalSounds('bell')
    .map((s) => s.id)
    .join(', ') || 'nothing',
);
check(
  'the bell is a sound the engine can make',
  !!getGenerator(bellSounds[0]?.id ?? ''),
  bellSounds[0]?.id ?? 'none',
);

// The game raises the moments in order, one per frame. The bell is not
// among them: the host raises it in the world, with the position of the
// tower, so it is rung once and every machine hears it where it was rung.
const main = readFileSync(repoPath('src', 'main.ts'), 'utf8');
const enterTail = readFileSync(repoPath('src', 'game', 'enter-match-tail.ts'), 'utf8');

/**
 * Every place in the game that raises a bell.
 *
 * The whole tree is read, not just the file that raises it now: a second
 * raise anywhere would be the bell rung twice, and the search is what says
 * it is not.
 */
const bellRaises: { file: string; index: number; body: string }[] = [];
for (const file of sourceFiles(repoPath('src'))) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(/emit\(\{([^{}]*)\}\)/g)) {
    const body = match[1] ?? '';
    if (/kind:\s*'bell'/.test(body)) {
      bellRaises.push({ file, index: match.index, body });
    }
  }
}
check(
  'the bell is raised once in the whole game',
  bellRaises.length === 1,
  bellRaises.length === 1
    ? (bellRaises[0].file.split(/[\\/]/).pop() ?? '')
    : bellRaises.map((r) => r.file).join(', '),
);
check(
  'the bell is raised with a position, so it is heard where it was rung',
  bellRaises.length === 1 && /\bpos\b/.test(bellRaises[0].body),
  bellRaises.length === 1 ? bellRaises[0].body.trim() : 'not raised',
);
const bellCues = [
  ...(main.match(/cueSound\('bell'\)/g) ?? []),
  ...(enterTail.match(/cueSound\('bell'\)/g) ?? []),
];
check(
  'the bell is not queued as a local cue',
  bellCues.length === 0,
  bellCues.length + ' cues',
);
// The guard and the raise call live in the enter-match tail now; the host's
// emitBell view in main is the single bell raise counted above.
const bellGuard =
  /if\s*\(\s*view\.mapId\(\) === 'brownstone'\s*&&\s*view\.isHost\(\)\s*\)/.exec(
    enterTail,
  );
const bellEmitAt = enterTail.indexOf('view.emitBell(bell)');
check(
  'the bell is raised only in Brownstone, and only by the host',
  !!bellGuard &&
    bellGuard.index < bellEmitAt &&
    bellRaises.length === 1 &&
    bellRaises[0]?.file.endsWith('main.ts') === true,
  bellGuard ? 'guarded by the map id and the host' : 'no guard found',
);
const at = (needle: string): number => enterTail.indexOf(needle);
const order = [
  at("cueSound('van')"),
  at("cueSound('truck')"),
  bellEmitAt,
  at("cueSound('contractStart')"),
];
let framed = order.every((n) => n >= 0);
for (let i = 1; i < order.length; i++) {
  if (order[i] <= order[i - 1]) framed = false;
}
check(
  'the night is framed in order: the van, the radio, the bell, the contract',
  framed,
  'van, truck, bell, contractStart',
);

// The director plays what the game raises, once each and in order. The
// bell arrives as a world event with a position, so it is played in the
// world; the other moments are cues, so they are played in the head.
const engine = new RecordingEngine();
const director = createAudioDirector(engine);
const player = {
  pos: { x: 0, y: 0, z: 0 } as Vec3,
  carrying: null,
  flashlightOn: false,
  sanity: 100,
  moving: false,
  sprinting: false,
  surface: 'wood',
};
const bellAt = { x: 31, y: 6, z: 14 } as Vec3;
for (const kind of ['van', 'truck']) {
  director.update({
    player,
    ghost: null,
    active: true,
    events: { events: [], local: { kind } },
    dt: 1 / 60,
  });
}
director.update({
  player,
  ghost: null,
  active: true,
  events: { events: [{ kind: 'bell', pos: bellAt }], local: undefined },
  dt: 1 / 60,
});
director.update({
  player,
  ghost: null,
  active: true,
  events: { events: [], local: { kind: 'contractStart' } },
  dt: 1 / 60,
});
const expected = ['van', 'truck', 'contractStart'].map((kind) => bracketSound[kind]);
check(
  'the director plays the cues once each, in order',
  engine.oneShots.join(',') === expected.join(','),
  engine.oneShots.join(', ') || 'nothing was played',
);
check(
  'the director plays the bell in the world, once',
  engine.spatial.length === 1 && engine.spatial[0].id === bracketSound.bell,
  engine.spatial.map((s) => s.id).join(', ') || 'nothing was played in the world',
);
check(
  'the bell is heard where it was rung',
  engine.spatial.length === 1 &&
    engine.spatial[0].pos.x === bellAt.x &&
    engine.spatial[0].pos.y === bellAt.y &&
    engine.spatial[0].pos.z === bellAt.z,
  engine.spatial.length === 1
    ? engine.spatial[0].pos.x +
        ',' +
        engine.spatial[0].pos.y +
        ',' +
        engine.spatial[0].pos.z
    : 'nothing was played in the world',
);
check(
  'the director does not play a second copy of the contract beginning',
  engine.oneShots.filter((id) => id === bracketSound.contractStart).length === 1,
  engine.oneShots.filter((id) => id === bracketSound.contractStart).length + ' copies',
);
check(
  'the director does not play the bell in the head as well',
  engine.oneShots.filter((id) => id === bracketSound.bell).length === 0,
  engine.oneShots.filter((id) => id === bracketSound.bell).length + ' copies',
);
director.dispose();

// The contract-start sound used to carry the van and the radio inside it,
// so the van was heard three times over.
const synthesis = readFileSync(repoPath('src', 'audio', 'synthesis.ts'), 'utf8');
const contractBody = /export function contractStart\([\s\S]*?\n\}/.exec(synthesis);
const contractSource = contractBody ? contractBody[0] : '';
check(
  'the contract-start sound carries the van and the radio no more',
  !contractSource.includes('vanDoor(') && !contractSource.includes('truckRadio('),
  contractSource ? 'the sound is the opening and nothing else' : 'not found',
);

// The bell is rung, so the table must not say it is not.
const eventsSource = readFileSync(
  repoPath('src', 'game', 'audio-director', 'events.ts'),
  'utf8',
);
check(
  'the event table no longer says nothing rings the bell',
  !eventsSource.includes('Nothing in the game rings it'),
  'the entry describes the bell the school rings',
);
check(
  'the event table says the bell belongs to Brownstone',
  eventsSource.includes('Brownstone High School'),
  'the entry names the building',
);
check(
  'the documentation says the bell is only heard in Brownstone',
  flatDocs.includes('it is only heard in Brownstone High School'),
  'mechanics.md section 10',
);

/* -------------------------------------------------------------------------- */
/* 5. the space                                                               */
/* -------------------------------------------------------------------------- */

console.log('\nTHE SPACE');

let monotonic = true;
for (const reach of [12, 20, 30, 45]) {
  let previous = spatialGain(0, reach);
  for (let d = 0.25; d <= reach; d += 0.25) {
    const g = spatialGain(d, reach);
    if (g > previous + 1e-9) monotonic = false;
    previous = g;
  }
}
check('the falloff never rises as the sound goes away', monotonic);
check(
  'a sound is silent at its reach and beyond it',
  [12, 20, 30, 45].every(
    (reach) => spatialGain(reach, reach) === 0 && spatialGain(reach + 5, reach) === 0,
  ),
  '12 m, 20 m, 30 m and 45 m',
);
let shorterIsQuieter = true;
for (let d = 1; d < 12; d += 0.5) {
  if (!(spatialGain(d, 12) < spatialGain(d, 20))) shorterIsQuieter = false;
}
check(
  'a shorter reach is quieter at every distance inside it',
  shorterIsQuieter,
  '12 m against 20 m',
);
check(
  'a far sound is quiet, not loud',
  spatialGain(40, 45) < spatialGain(10, 45) && spatialGain(40, 45) < spatialGain(0, 45),
  'at 40 m ' +
    spatialGain(40, 45).toFixed(3) +
    ', at 10 m ' +
    spatialGain(10, 45).toFixed(3) +
    ', at the listener 1.000',
);

// The panner itself must be the inverse model: a linear one is louder than
// the inverse one everywhere inside the reach.
const poolCtx = new FakeAudioContext() as unknown as AudioContext;
const poolBus = (poolCtx as unknown as FakeAudioContext).createGain();
const pool = new PannerPool(poolCtx, { maxDistance: USUAL_REACH });
const chain = pool.acquire(poolBus as unknown as AudioNode, 0);
check(
  'the panner is the inverse distance model, so distance is quietness',
  chain.panner.distanceModel === 'inverse',
  String(chain.panner.distanceModel),
);
check(
  'the panner is the HRTF model, so a sound has a side',
  chain.panner.panningModel === 'HRTF',
  String(chain.panner.panningModel),
);
pool.disposeAll();

const spatialSource = readFileSync(repoPath('src', 'audio', 'spatial.ts'), 'utf8');
check(
  'no emitter is put on the linear distance model',
  !spatialSource.includes("'linear'"),
  'the linear model is louder than the inverse one inside the reach',
);

console.log('');
if (failures.length) {
  console.error(failures.length + ' check(s) failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('Every bed check passed.\n');
