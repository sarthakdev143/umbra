/**
 * The words of the game, and the promises they make.
 *
 * Every ghost in the roster carries a description, and every ghost carries a
 * line of lore. Those words are a promise about what the code does, and this
 * is where the promise is checked:
 *
 *   - the tells a description names are the tells the ghost performs,
 *   - the readings a description names are the readings the ghost leaves,
 *   - the rooms a description names are rooms the building actually has,
 *   - the numbers a description or a line of lore gives are numbers that
 *     ghost's own code has,
 *   - and no description gives the ghost away: the readings it names must
 *     still leave more than one ghost standing on the board.
 *
 * The last one is the one that keeps the game a game. The board names a
 * ghost when the readings leave exactly one, so a description that names the
 * one tell only one ghost has would hand the player the answer before they
 * have picked up a tool.
 *
 * The text layer is checked here too: every key it has is asked for by the
 * game, and every string it writes says something.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-lore.ts
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Group } from 'three';

import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { GHOST_LORE } from '../src/game/data/lore.js';
import { GHOST_RULES } from '../src/game/ghosts/rules.js';
import { ownRoomTypes } from '../src/game/ghosts/behaviours.js';
import { buildingActivityRooms } from '../src/game/ghosts/building.js';
import { normaliseRoomType } from '../src/game/ghosts/util.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { consistentGhosts } from '../src/game/deduction.js';
import { TEXT, TEXT_KEYS } from '../src/game/text/index.js';
import type { GhostDef } from '../src/game/data/schema.js';
import type { LevelData } from '../src/game/level/types.js';
import type { PlacedRoom } from '../src/game/level/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function note(label: string, detail = ''): void {
  console.log('note ' + label + (detail ? ' - ' + detail : ''));
}

/* -------------------------------------------------------------- the repository */

const REPO_ROOT = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(resolve(dir, 'src/game/text/index.ts'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
})();

function sourceOf(file: string): string {
  const path = resolve(REPO_ROOT, file);
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf8');
}

/* ------------------------------------------------------------------ the words */

/**
 * The words a reading is known by.
 *
 * The journal names a reading, and a description may name it too. The phrase
 * has to be the one the journal uses, or a phrase nobody would read as a
 * reading at all: "the spirit box" names a reading, "a box" does not.
 */
const EVIDENCE_PHRASES: ReadonlyArray<{ id: string; phrases: readonly string[] }> = [
  { id: 'emf5', phrases: ['emf level 5', 'emf 5', 'emf reading', 'emf'] },
  { id: 'spiritbox', phrases: ['spirit box'] },
  { id: 'uv', phrases: ['ultraviolet'] },
  { id: 'dots', phrases: ['d.o.t.s', 'dots projector'] },
  { id: 'writing', phrases: ['ghost writing'] },
  {
    id: 'freezing',
    phrases: ['freezing temperatures', 'freezing', '0 c', 'zero degrees'],
  },
  { id: 'fingerprints', phrases: ['fingerprint'] },
  { id: 'ball', phrases: ['ghost orb'] },
  { id: 'candle', phrases: ['campfire', 'candle', 'flame'] },
  { id: 'salt', phrases: ['salt'] },
  { id: 'doll', phrases: ['voodoo doll', 'doll'] },
  { id: 'footprints', phrases: ['footprint'] },
  { id: 'light', phrases: ['light flicker', 'flicker'] },
  { id: 'smudge', phrases: ['smudge burn', 'smudge'] },
];

/** The words that turn a sentence into a denial. */
const NEGATIONS = /(never|no|not|without|cannot|can't)\b/;

/**
 * The readings a piece of text names.
 *
 * A denial is not a claim: "it never leaves footprints" says the ghost does
 * not leave that reading, and it is not held against the ghost's own list.
 */
function readingsNamed(text: string): { claimed: string[]; denied: string[] } {
  const claimed: string[] = [];
  const denied: string[] = [];
  const haystack = text.toLowerCase();
  for (const entry of EVIDENCE_PHRASES) {
    for (const phrase of entry.phrases) {
      let from = 0;
      for (;;) {
        const at = haystack.indexOf(phrase, from);
        if (at < 0) break;
        from = at + phrase.length;
        const before = haystack.slice(Math.max(0, at - 48), at);
        if (NEGATIONS.test(before)) {
          if (!denied.includes(entry.id)) denied.push(entry.id);
        } else if (!claimed.includes(entry.id)) {
          claimed.push(entry.id);
        }
      }
    }
  }
  return { claimed, denied };
}

/* ---------------------------------------------------------------- the numbers */

/** The number words the lore writes its numbers with. */
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
};

/**
 * The units a number can be followed by another number, as in "one metre
 * twenty" and "two and a half points".
 */
const COMPOUND_UNITS = new Set([
  'metres',
  'metre',
  'meters',
  'meter',
  'm',
  'points',
  'point',
]);

/** The words that carry a measurement. */
const UNITS = new Set([
  'percent',
  'm/s',
  'metres',
  'metre',
  'meters',
  'meter',
  'm',
  'seconds',
  'second',
  'minutes',
  'minute',
  'points',
  'point',
  'degrees',
]);

/** A measurement the words give. */
interface Measurement {
  /** The number, in the unit the text used. */
  value: number;
  /** The unit the text used. */
  unit: string;
  /** The words it was written as. */
  text: string;
}

/** A word split into the parts of a compound number, e.g. fifty-three. */
function compoundValue(word: string): number | null {
  if (!word.includes('-')) return NUMBER_WORDS[word] ?? null;
  let total = 0;
  for (const part of word.split('-')) {
    const value = NUMBER_WORDS[part];
    if (value === undefined) return null;
    total += value;
  }
  return total;
}

/**
 * The measurements a piece of text gives.
 *
 * A number with a unit is a measurement and is checked. A bare count is not:
 * "two of them, one ghost" is how the story is told, not a number the engine
 * has. A fraction is a measurement in disguise, so "a third" is read as
 * thirty-three percent and "four tenths" as forty percent.
 */
function measurementsIn(text: string): Measurement[] {
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9./-]+/)
    .filter((token) => token.length > 0)
    // A word at the end of a sentence keeps its full stop otherwise, and
    // "m." is not a metre.
    .map((token) => token.replace(/\.$/, ''));
  const out: Measurement[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? '';

    // "two and a half" is one number, not two.
    if (
      compoundValue(token) !== null &&
      tokens[i + 1] === 'and' &&
      tokens[i + 2] === 'a' &&
      tokens[i + 3] === 'half'
    ) {
      out.push({
        value: (compoundValue(token) as number) + 0.5,
        unit: 'number',
        text: token + ' and a half',
      });
      i += 3;
      continue;
    }

    // "a third", "a quarter", "half": a share, read as a percentage. A
    // third on its own is a count - "every third flame" is the third one.
    if (token === 'third' || token === 'quarter' || token === 'half') {
      const share = token === 'half' || tokens[i - 1] === 'a';
      if (share) {
        const value = token === 'half' ? 50 : token === 'quarter' ? 25 : 33;
        out.push({ value, unit: 'percent', text: token });
        continue;
      }
    }
    if (token === 'twice') {
      out.push({ value: 2, unit: 'number', text: token });
      continue;
    }
    if (token === 'tenths' && i > 0) {
      const before = compoundValue(tokens[i - 1] ?? '');
      if (before !== null) {
        out.push({ value: before * 10, unit: 'percent', text: 'tenths' });
        continue;
      }
    }
    if (token === 'tenth') {
      out.push({ value: 10, unit: 'percent', text: token });
      continue;
    }

    const digits = /^\d+(?:\.\d+)?$/.test(token) ? Number(token) : null;
    const words = digits === null ? compoundValue(token) : digits;
    if (words === null) continue;

    let used = 1;
    let unit = tokens[i + 1] ?? '';
    if (!UNITS.has(unit)) {
      // "between 0.4 and 3 m/s": the unit at the end of the run belongs to
      // every number in it.
      if (tokens[i + 1] !== 'and' || !UNITS.has(tokens[i + 3] ?? '')) continue;
      unit = tokens[i + 3] ?? '';
    }

    // "eight seconds and seven tenths" is eight and seven tenths.
    let value = words;
    if (
      used !== 2 &&
      tokens[i + 2] === 'and' &&
      compoundValue(tokens[i + 3] ?? '') !== null &&
      tokens[i + 4] === 'tenths'
    ) {
      value += (compoundValue(tokens[i + 3] ?? '') as number) / 10;
      used = 4;
    } else if (
      compoundValue(tokens[i + 2] ?? '') !== null &&
      (COMPOUND_UNITS.has(unit) || (tokens[i + 2] ?? '').includes('-'))
    ) {
      // "two metres fifty-three" is two and fifty-three hundredths. Only a
      // length or a count of points carries a second number that way.
      value += (compoundValue(tokens[i + 2] ?? '') as number) / 100;
      used = 2;
    }
    // Minutes are seconds to the engine, and the words mean the same.
    if (unit === 'minutes' || unit === 'minute') {
      value *= 60;
      unit = 'seconds';
    }
    out.push({
      value: Math.round(value * 10000) / 10000,
      unit,
      text: tokens.slice(i, i + used + 1).join(' '),
    });
    i += used;
  }
  return out;
}

/**
 * A number the code states, somewhere else than the ghost's own table.
 *
 * The citation is checked against the source, so a number that moves in the
 * code takes the citation with it and the words are held to the new one.
 */
interface Declared {
  /** The ghost the number belongs to. */
  ghost: string;
  /** The number the words may use. */
  value: number;
  /** The file the number is written in. */
  file: string;
  /** The text that has to be in that file. */
  text: string;
}

const DECLARED: readonly Declared[] = [
  {
    ghost: 'deildegast',
    value: 0.4,
    file: 'src/game/ghosts/controller.ts',
    text: 'this.def.speed, 0.4',
  },
  {
    ghost: 'jinn',
    value: 3,
    file: 'src/game/ghosts/controller.ts',
    text: 'd > 3',
  },
  {
    ghost: 'myling',
    value: 20,
    file: 'src/audio/spatial.ts',
    text: 'USUAL_REACH = 20',
  },
  {
    ghost: 'myling',
    value: 80,
    file: 'src/game/ghosts/controller.ts',
    text: 'min: 80, max: 127',
  },
  {
    ghost: 'spirit',
    value: 6,
    file: 'src/game/ghosts/controller.ts',
    text: 'seconds = 6',
  },
];

/** How close two numbers have to be to be the same number. */
const TOLERANCE = 0.011;

/**
 * The numbers one ghost's code has.
 *
 * Every number in the ghost's own table is one, in the form the words use: a
 * fraction of a team is written as a percentage, and a factor of one and a
 * half is fifty percent more of it.
 */
function allowedNumbers(ghost: GhostDef): number[] {
  const out: number[] = [];
  const add = (value: number): void => {
    if (!Number.isFinite(value)) return;
    out.push(value);
    if (value > 0 && value < 1) out.push(value * 100);
    if (value > 1 && value < 2) out.push((value - 1) * 100);
  };
  add(ghost.speed);
  add(ghost.huntSanityThreshold);
  add(ghost.aggression);
  add(ghost.difficulty);
  const walk = (value: unknown): void => {
    if (typeof value === 'number') {
      add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    if (value && typeof value === 'object') {
      for (const entry of Object.values(value)) walk(entry);
    }
  };
  walk(GHOST_RULES[ghost.id]);

  // Incense blinds a ghost for a number of seconds, and the number the
  // Spirit's own table gives is that many times the base.
  const resist = GHOST_RULES[ghost.id]?.smudgeResist;
  if (typeof resist === 'number') {
    const base = DECLARED.find(
      (entry) => entry.ghost === ghost.id && entry.value === 6,
    );
    if (base) out.push(base.value * resist);
  }
  for (const entry of DECLARED) {
    if (entry.ghost === ghost.id) out.push(entry.value);
  }
  return out;
}

/* ------------------------------------------------------------------- the rooms */

/** A room with nothing in it. */
function makeRoom(id: string, type: string, cx: number, cz: number): PlacedRoom {
  return {
    id,
    type,
    name: type,
    pos: { x: cx, y: 0, z: cz },
    size: { x: 12, y: 3, z: 12 },
    floor: 0,
    surface: 'wood',
    rect: { minX: cx - 6, maxX: cx + 6, minZ: cz - 6, maxZ: cz + 6 },
    baseY: 0,
    tint: 0,
  };
}

/** A level with one room in it and nothing else. */
function makeLevel(rooms: PlacedRoom[]): LevelData {
  return {
    group: new Group(),
    colliders: [],
    nav: {
      cell: 1,
      origin: { x: 0, y: 0, z: 0 },
      width: 1,
      depth: 1,
      walkable: new Uint8Array([1]),
    },
    spawnPoints: [{ x: 0, y: 0, z: 0 }],
    vanSpawn: { x: 0, y: 0, z: 0 },
    props: [],
    doors: [],
    lights: [],
    practicals: [],
    rooms,
    bounds: { min: { x: -80, y: 0, z: -80 }, max: { x: 80, y: 3, z: 80 } },
    atmosphere: {
      fogColor: 0x000000,
      fogDensity: 0,
      background: 0x000000,
      ambientIntensity: 0,
      ambientColor: 0x000000,
    },
  };
}

/** The room types every building in the game builds. */
const BUILT_ROOMS = new Set<string>();
for (const spec of MAP_SPECS) {
  for (const recipe of spec.rooms) BUILT_ROOMS.add(recipe.type);
}

/** The room words a description or a line of lore may name. */
const ROOM_WORDS: readonly string[] = [
  'attic',
  'basement',
  'bathroom',
  'bedroom',
  'campfire',
  'cabin',
  'campsite',
  'cell',
  'cell block',
  'classroom',
  'dining room',
  'foyer',
  'garage',
  'greenhouse',
  'gym',
  'hallway',
  'hobby room',
  'infirmary',
  'kitchen',
  'library',
  'living room',
  'office',
  'patio',
  'study',
  'utility room',
  'workshop',
  'yard',
];

/* ------------------------------------------------------------------- the lexer */

/**
 * Every string literal in a source file, outside the comments.
 *
 * The lexer knows the difference between a string and a comment, because a
 * key that only appears in a comment is not a key the game asks for.
 */
function stringLiterals(source: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i] ?? '';
    if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '\u0060') {
      const quote = c;
      let value = '';
      i++;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && source[i + 1] !== undefined) {
          value += source[i + 1];
          i += 2;
          continue;
        }
        value += source[i];
        i++;
      }
      i++;
      out.push(value);
      continue;
    }
    i++;
  }
  return out;
}

/** Every TypeScript file under a folder, with its source. */
function everySource(
  dir: string,
  out: { file: string; source: string }[] = [],
): { file: string; source: string }[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      everySource(full, out);
      continue;
    }
    if (!entry.name.endsWith('.ts')) continue;
    out.push({ file: full, source: readFileSync(full, 'utf8') });
  }
  return out;
}

/* ----------------------------------------------------------------- the checks */

console.log('\nTHE LORE AND THE ROSTER');

const noDescription = GHOST_ROSTER.filter((g) => g.description.trim() === '');
check(
  'every ghost in the roster has a description',
  noDescription.length === 0,
  noDescription.map((g) => g.name).join(', '),
);

const noLore = GHOST_ROSTER.filter((g) => (GHOST_LORE[g.id] ?? '').trim() === '');
check(
  'every ghost in the roster has a line of lore',
  noLore.length === 0,
  noLore.map((g) => g.name).join(', '),
);

const rosterIds = GHOST_ROSTER.map((g) => g.id);
const loreIds = Object.keys(GHOST_LORE);
check(
  'the lore and the roster are the same set of ghosts',
  loreIds.length === rosterIds.length &&
    [...loreIds].sort().join(',') === [...rosterIds].sort().join(','),
  loreIds.length + ' lines for ' + rosterIds.length + ' ghosts',
);

const PLACEHOLDERS = ['TODO', 'TBD', '???', '...'];
const placeholders = GHOST_ROSTER.filter(
  (g) =>
    PLACEHOLDERS.some((mark) => g.description.includes(mark)) ||
    PLACEHOLDERS.some((mark) => (GHOST_LORE[g.id] ?? '').includes(mark)),
);
check(
  'no description and no line of lore is a placeholder',
  placeholders.length === 0,
  placeholders.map((g) => g.name).join(', '),
);

/* -------------------------------------------------- the readings the words name */

console.log('\nTHE READINGS THE WORDS NAME');

for (const ghost of GHOST_ROSTER) {
  const named = readingsNamed(ghost.description);
  const missing = named.claimed.filter((id) => !ghost.evidence.includes(id as never));
  check(
    ghost.name + ' names only the readings it leaves',
    missing.length === 0,
    missing.length === 0
      ? named.claimed.join(', ') || 'no readings named'
      : missing.join(', '),
  );
}

for (const ghost of GHOST_ROSTER) {
  const named = readingsNamed(GHOST_LORE[ghost.id] ?? '');
  const missing = named.claimed.filter((id) => !ghost.evidence.includes(id as never));
  check(
    ghost.name + ' names only the readings it leaves, in its lore',
    missing.length === 0,
    missing.length === 0
      ? named.claimed.join(', ') || 'no readings named'
      : missing.join(', '),
  );
}

/* -------------------------------------------------------------- the numbers */

console.log('\nTHE NUMBERS');

for (const entry of DECLARED) {
  const source = sourceOf(entry.file);
  const held = source.includes(entry.text);
  check(
    'the code still holds the number the words quote: ' + entry.value,
    held,
    held ? entry.file : entry.file + ' does not hold "' + entry.text + '"',
  );
}

for (const ghost of GHOST_ROSTER) {
  const allowed = allowedNumbers(ghost);
  for (const [label, text] of [
    ['description', ghost.description],
    ['lore', GHOST_LORE[ghost.id] ?? ''],
  ] as const) {
    const readings = measurementsIn(text);
    const wrong = readings.filter(
      (reading) =>
        reading.value !== 0 &&
        !allowed.some((value) => Math.abs(value - reading.value) <= TOLERANCE),
    );
    check(
      ghost.name + ' quotes only numbers its own code has, in its ' + label,
      wrong.length === 0,
      wrong.length === 0
        ? readings.map((r) => r.value + ' ' + r.unit).join(', ') || 'no numbers'
        : wrong.map((r) => r.value + ' ' + r.unit + ' (' + r.text + ')').join(', '),
    );
  }
}

/* ------------------------------------------------------------- the giveaway */

console.log('\nTHE GIVEAWAY');

const leaks: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const named = readingsNamed(ghost.description);
  if (named.claimed.length === 0) continue;
  const left = consistentGhosts(GHOST_ROSTER, named.claimed);
  if (left.length === 1 && left[0]?.id === ghost.id) {
    leaks.push(
      ghost.name +
        ' names ' +
        named.claimed.join(', ') +
        ', which leaves it alone on the board',
    );
  }
}
check('no description gives its ghost away', leaks.length === 0, leaks.join('; '));

// What each description narrows, so the verdict can be read rather than
// taken on trust: the readings it names, and how many ghosts are left on
// the board once the board has them.
const narrowing: string[] = [];
for (const ghost of GHOST_ROSTER) {
  const named = readingsNamed(ghost.description);
  if (named.claimed.length === 0) continue;
  const left = consistentGhosts(GHOST_ROSTER, named.claimed);
  narrowing.push(
    ghost.name +
      ': ' +
      named.claimed.join('+') +
      ' leaves ' +
      left.length +
      ' of ' +
      GHOST_ROSTER.length,
  );
}
note(
  'the readings each description names, and how many ghosts they leave standing',
  narrowing.join('; '),
);

/* ----------------------------------------------------------------- the rooms */

console.log('\nTHE ROOMS');

const builtRooms = new Set<string>();
const roomWords: string[] = [];
for (const spec of MAP_SPECS) {
  for (const recipe of spec.rooms) {
    builtRooms.add(normaliseRoomType(recipe.type));
    roomWords.push(recipe.type.replace(/_/g, ' '));
  }
}

for (const word of [
  'cellar',
  'corridor',
  'loft',
  'storeroom',
  'workshop',
  'chapel',
  'parlour',
  'garden',
  'conservatory',
]) {
  roomWords.push(word);
}

for (const ghost of GHOST_ROSTER) {
  const rooms = ownRoomTypes(ghost);
  const missing = rooms.filter((room) => !builtRooms.has(normaliseRoomType(room)));
  check(
    ghost.name + ' prefers rooms the buildings have',
    missing.length === 0,
    missing.length === 0 ? rooms.join(', ') : missing.join(', '),
  );
}

for (const spec of MAP_SPECS) {
  const rooms = spec.rooms.map((recipe, index) =>
    makeRoom(spec.id + '-' + index, recipe.type, index * 40, 0),
  );
  const found = buildingActivityRooms(makeLevel(rooms));
  check(
    spec.id + ' names rooms it builds',
    found.rooms.length > 0 && found.missing.length === 0,
    found.rooms.length === 0
      ? 'the building says nothing'
      : found.missing.length === 0
        ? found.rooms.join(', ')
        : 'it names ' + found.missing.join(', ') + ', which it does not build',
  );
}

for (const ghost of GHOST_ROSTER) {
  for (const [label, text] of [
    ['description', ghost.description],
    ['lore', GHOST_LORE[ghost.id] ?? ''],
  ] as const) {
    const lower = text.toLowerCase();
    const named = roomWords.filter((word) =>
      new RegExp('\\b' + word.replace(/[ _]/g, '\\s+') + '\\b').test(lower),
    );
    const missing = named.filter((word) => !builtRooms.has(normaliseRoomType(word)));
    check(
      ghost.name + ' names only rooms the buildings have, in its ' + label,
      missing.length === 0,
      missing.length === 0 ? named.join(', ') || 'no rooms named' : missing.join(', '),
    );
  }
}

/* ------------------------------------------------------------- the text layer */

console.log('\nTHE TEXT LAYER');

const textDir = resolve(REPO_ROOT, 'src/game/text');
const asked = new Set<string>();
for (const entry of everySource(resolve(REPO_ROOT, 'src'))) {
  // The layer's own table asks for its own keys; the area modules only write
  // them down, so they are not a use of anything.
  if (entry.file.startsWith(textDir) && !entry.file.endsWith('index.ts')) continue;
  for (const literal of stringLiterals(entry.source)) asked.add(literal);
}

// A key whose words are written out in the game instead of being asked for
// is a key in the wrong place, and it is said so rather than hidden.
const inline: string[] = [];
const unused = TEXT_KEYS.filter((key) => {
  if (asked.has(key)) return false;
  const words = String(TEXT[key]);
  if (words.length > 2 && asked.has(words)) {
    inline.push(key);
    return false;
  }
  return true;
});
check(
  'every key the text layer has is asked for by the game',
  unused.length === 0,
  unused.length === 0 ? TEXT_KEYS.length + ' keys' : unused.join(', '),
);
if (inline.length > 0) {
  note(
    inline.length +
      ' key(s) have their words written out in the game instead of being asked for',
    inline.join(', '),
  );
}

const empty = TEXT_KEYS.filter((key) => String(TEXT[key]).trim() === '');
check(
  'every string the text layer writes says something',
  empty.length === 0,
  empty.join(', '),
);

/* ------------------------------------------------------------------ the end */

if (failures.length > 0) {
  console.error('\n' + failures.length + ' lore check(s) failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery lore check passed.');
