/**
 * The words of the game, and the lore behind the ghosts.
 *
 * A game that is going to be translated is a game whose words live in one
 * place. This checks that they do: that the roster and the lore agree,
 * that the lore does not claim a mechanic the code does not have, that no
 * English is left lying around in the interface, that the text layer has
 * no duplicate keys, and that every key the interface asks for is really
 * there. A missing key has to fail here, not show up on a screen as the
 * word "undefined".
 *
 * Run: node tools/run-inspect.mjs tools/inspect-text.ts
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEXT, TEXT_AREAS, TEXT_KEYS } from '../src/game/text/index.js';
import { GHOST_LORE } from '../src/game/data/lore.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { EVIDENCE_DEFS } from '../src/game/data/evidence.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import { GHOST_RULES } from '../src/game/ghosts/rules.js';
import { reliableEvidence } from '../src/game/deduction.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function note(label: string, detail = ''): void {
  console.log('note ' + label + (detail ? ' - ' + detail : ''));
}

/* ------------------------------------------------------------ the repository */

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

/* ------------------------------------------------------------------ the lore */

console.log('\nTHE LORE');
const loreIds = Object.keys(GHOST_LORE);
const rosterIds = GHOST_ROSTER.map((g) => g.id);

const missingLore = rosterIds.filter((id) => !(id in GHOST_LORE));
const extraLore = loreIds.filter((id) => !rosterIds.includes(id));
check(
  'every ghost in the roster has a line of lore',
  missingLore.length === 0,
  missingLore.join(', '),
);
check(
  'there is no lore for a ghost that is not in the roster',
  extraLore.length === 0,
  extraLore.join(', '),
);
check(
  'the lore and the roster are the same set of ghosts',
  loreIds.length === rosterIds.length &&
    [...loreIds].sort().join(',') === [...rosterIds].sort().join(','),
  loreIds.length + ' lines for ' + rosterIds.length + ' ghosts',
);

const emptyLore = rosterIds.filter((id) => (GHOST_LORE[id] ?? '').trim() === '');
check('no line of lore is empty', emptyLore.length === 0, emptyLore.join(', '));

const PLACEHOLDERS = ['TODO', 'TBD', '???', '...'];
const withPlaceholder = rosterIds.filter((id) => {
  const line = GHOST_LORE[id] ?? '';
  return PLACEHOLDERS.some((mark) => line.includes(mark));
});
check(
  'no line of lore is a placeholder',
  withPlaceholder.length === 0,
  withPlaceholder.join(', '),
);

/**
 * The mechanics the game does not have.
 *
 * These are the promises the roster's own descriptions make that the code
 * never keeps. A line of lore must not make one of them, because a
 * player who is told the ghost is safe in a hiding spot is told a lie.
 */
const UNSUPPORTED_CLAIMS = [
  'hiding spot',
  'hiding place',
  'disrupt',
  'freezing air',
  'traps it in its room',
];
const overclaimed = rosterIds.filter((id) => {
  const line = (GHOST_LORE[id] ?? '').toLowerCase();
  return UNSUPPORTED_CLAIMS.some((claim) => line.includes(claim));
});
check(
  'no line of lore claims a mechanic the code does not have',
  overclaimed.length === 0,
  overclaimed.join(', '),
);

const unruled = rosterIds.filter((id) => !(id in GHOST_RULES));
check(
  'every ghost the lore describes plays by a rule the engine knows',
  unruled.length === 0,
  unruled.join(', '),
);

/* ------------------------------------------------------------- the text layer */

console.log('\nTHE TEXT LAYER');
const keySet = new Set<string>(TEXT_KEYS);
check('the text layer has keys', TEXT_KEYS.length > 0, TEXT_KEYS.length + ' keys');
check(
  'every key reads as a path',
  TEXT_KEYS.every((key) => /^[a-z_]+\.[a-zA-Z0-9_.]+$/.test(key)),
  TEXT_KEYS.filter((key) => !/^[a-z_]+\.[a-zA-Z0-9_.]+$/.test(key)).join(', '),
);
check(
  'every key belongs to an area the table knows',
  TEXT_AREAS.length > 0 &&
    TEXT_KEYS.every(
      (key) =>
        key.startsWith(TEXT_AREAS[0] + '.') ||
        TEXT_AREAS.some((area) => key.startsWith(area + '.')),
    ),
  TEXT_AREAS.join(', '),
);

/**
 * The duplicate key check.
 *
 * Two modules that write the same key would silently overwrite each
 * other, so the keys are read out of the sources rather than out of the
 * table, where the loser is already gone.
 */
const textDir = resolve(REPO_ROOT, 'src/game/text');
const areaFiles = readdirSync(textDir)
  .filter((name) => name.endsWith('.ts') && name !== 'index.ts')
  .sort();
const seenKeys = new Map<string, string>();
const duplicates: string[] = [];
for (const name of areaFiles) {
  const source = readFileSync(resolve(textDir, name), 'utf8');
  for (const match of source.matchAll(/'([a-z_]+\.[a-zA-Z0-9_.]+)'\s*:/g)) {
    const key = match[1];
    const before = seenKeys.get(key);
    if (before !== undefined) {
      duplicates.push(key + ' in ' + before + ' and ' + name);
      continue;
    }
    seenKeys.set(key, name);
  }
}
check(
  'the text layer has no duplicate keys',
  duplicates.length === 0,
  duplicates.join('; '),
);
check(
  'every key in the table was read out of a source file',
  seenKeys.size === TEXT_KEYS.length,
  seenKeys.size + ' keys in the sources, ' + TEXT_KEYS.length + ' in the table',
);

/* -------------------------------------------------------------- the interface */

console.log('\nTHE INTERFACE');
const uiSource = sourceOf('src/ui/ui.ts');
check('the interface source is there to be read', uiSource.length > 0);

/** One string literal found in the source. */
interface Literal {
  /** The text of the literal, with the escapes worked out. */
  value: string;
  /** The line it is on. */
  line: number;
  /** The source just before it. */
  before: string;
  /** Where it is in the source. */
  index: number;
}

const REGEX_STARTERS = '(,=:[!&|?{};';
const REGEX_WORDS = [
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'new',
  'do',
  'else',
  'yield',
  'await',
  'void',
  'delete',
];

/** The character a string escape stands for. */
function unescapeChar(ch: string): string {
  if (ch === 'n') return '\n';
  if (ch === 't') return '\t';
  if (ch === 'r') return '\r';
  return ch;
}

/** True when a slash at this point starts a regular expression. */
function startsRegex(lastChar: string, lastWord: string): boolean {
  if (lastChar === '') return true;
  if (REGEX_STARTERS.indexOf(lastChar) >= 0) return true;
  return REGEX_WORDS.indexOf(lastWord) >= 0;
}

/**
 * Read every string literal out of a source file.
 *
 * This is a small lexer, not a regular expression: it has to know the
 * difference between a string and a regular expression, and it has to
 * leave the comments out.
 */
function findLiterals(src: string): Literal[] {
  const out: Literal[] = [];
  let i = 0;
  let line = 1;
  let lastChar = '';
  let lastWord = '';
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '/' && startsRegex(lastChar, lastWord)) {
      i++;
      let inClass = false;
      while (i < src.length) {
        const d = src[i];
        if (d === '\\') {
          i += 2;
          continue;
        }
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) break;
        else if (d === '\n') line++;
        i++;
      }
      i++;
      while (i < src.length && /[a-z]/.test(src[i])) i++;
      lastChar = '/';
      lastWord = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      const startLine = line;
      let j = i + 1;
      let value = '';
      while (j < src.length) {
        const d = src[j];
        if (d === '\\') {
          const esc = src[j + 1] ?? '';
          if (esc === 'u') {
            value += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16) || 0);
            j += 6;
            continue;
          }
          value += unescapeChar(esc);
          j += 2;
          continue;
        }
        if (d === quote) break;
        if (d === '\n') line++;
        value += d;
        j++;
      }
      out.push({
        value,
        line: startLine,
        before: src.slice(Math.max(0, i - 160), i),
        index: i,
      });
      i = j + 1;
      lastChar = quote;
      lastWord = '';
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      lastWord = src.slice(i, j);
      lastChar = src[j - 1];
      i = j;
      continue;
    }
    lastChar = c;
    lastWord = '';
    i++;
  }
  return out;
}

/** The name of the call a literal is the argument of. */
function callName(before: string): string {
  const match = /(?:^|[^\w$])([A-Za-z0-9_$]*)\s*(?:<[^<>]*>)?\s*\($/.exec(before);
  return match ? match[1] : '';
}

/**
 * The words a markup literal carries between its tags.
 *
 * The pattern is built rather than written out, because a regular
 * expression that ends in a closing tag is hard to read and harder
 * still to parse.
 */
const MARKUP_TEXT = new RegExp('>([^<]*)<', 'g');

/** The words a markup literal carries between its tags. */
function markupText(value: string): string[] {
  const out: string[] = [];
  for (const match of value.matchAll(MARKUP_TEXT)) out.push(match[1]);
  return out;
}

const literals = findLiterals(uiSource);

// The screen ids the interface knows about, read out of its own table.
const screenIds = new Set<string>();
const screensMatch = /const SCREENS = \[([\s\S]*?)\];/.exec(uiSource);
if (screensMatch) {
  for (const match of screensMatch[1].matchAll(/'([^']*)'/g)) screenIds.add(match[1]);
}

// The class names the stylesheet knows about.
const htmlSource = sourceOf('index.html');
const classNames = new Set<string>();
for (const match of htmlSource.matchAll(/class="([^"]*)"/g)) {
  for (const name of match[1].split(/\s+/)) if (name) classNames.add(name);
}
const styleSource = [...htmlSource.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
  .map((match) => match[1])
  .join('\n');
for (const match of styleSource.matchAll(/\.(-?[A-Za-z_][A-Za-z0-9_-]*)/g)) {
  classNames.add(match[1]);
}

// The element ids the markup gives the screens.
const htmlIds = new Set<string>();
for (const match of htmlSource.matchAll(/id="([^"]*)"/g)) htmlIds.add(match[1]);

// The element ids the interface uses. A name the code uses to find a
// thing is not a word the player reads, wherever it happens to be.
const elementIds = new Set<string>();
for (const lit of literals) {
  const call = callName(lit.before);
  if (call === 'getElementById' || call === 'q') elementIds.add(lit.value);
}
/**
 * True when the literal is a key of the keyboard.
 *
 * The names of the keys are the names the browser gives them, and
 * they are not words the player reads.
 */
function isKeyName(before: string): boolean {
  return /\.(code|key)\s*[!=]==?\s*$/.test(before);
}

/**
 * True when the literal is a value of the stylesheet.
 *
 * A style is a number of pixels and a word like 'none', and neither
 * of them is something the player reads.
 */
function isStyleValue(before: string): boolean {
  return /style\.[A-Za-z]+\s*=[^;]*$/.test(before);
}

/**
 * True when the literal names a module or a property.
 *
 * The path of a module and the name of a property are names, and not
 * words the player reads.
 */
function isName(before: string): boolean {
  if (/\bfrom\s*$/.test(before)) return true;
  if (/\w\[[A-Za-z0-9_$.]*$/.test(before)) return true;
  return false;
}

/**
 * True when the literal is a selector.
 *
 * A selector says where a thing is on the screen, not what it says.
 */
function isSelector(value: string): boolean {
  return value.startsWith('#') || value.includes('[');
}

// The ids the game keeps in its data.
const dataIds = new Set<string>();
for (const e of EVIDENCE_DEFS) dataIds.add(e.id);
for (const g of GHOST_ROSTER) dataIds.add(g.id);
for (const tool of TOOL_DEFS) dataIds.add(tool.id);

// The block where the interface names its own internal vocabulary.
const tokenStart = uiSource.indexOf('internal-tokens:start');
const tokenEnd = uiSource.indexOf('internal-tokens:end');

/** The calls whose arguments are the names of things, not words. */
const STRUCTURAL_CALLS = new Set([
  'getElementById',
  'q',
  'querySelector',
  'querySelectorAll',
  'closest',
  'addEventListener',
  'getItem',
  'setItem',
  'setAttribute',
  'createElement',
  'getAttribute',
  'Error',
]);

/** The keys the interface asks for, and the literals it should not have. */
const askedKeys: string[] = [];
const missingKeys: string[] = [];
const inlineWords: string[] = [];

for (const lit of literals) {
  const inTokens =
    tokenStart >= 0 &&
    tokenEnd > tokenStart &&
    lit.index >= tokenStart &&
    lit.index <= tokenEnd;
  if (inTokens) {
    // A key named in the vocabulary block is a key the interface uses.
    if (keySet.has(lit.value)) askedKeys.push(lit.value);
    continue;
  }

  const call = callName(lit.before);
  if (call === 't') {
    askedKeys.push(lit.value);
    if (!keySet.has(lit.value)) missingKeys.push(lit.value);
    continue;
  }
  if (keySet.has(lit.value)) {
    askedKeys.push(lit.value);
    continue;
  }
  if (lit.value.includes('<') || lit.value.includes('>')) {
    for (const word of markupText(lit.value)) {
      if (/[A-Za-z]/.test(word)) {
        inlineWords.push('line ' + lit.line + ': markup carries "' + word + '"');
      }
    }
    continue;
  }
  if (STRUCTURAL_CALLS.has(call)) continue;
  if (screenIds.has(lit.value)) continue;
  if (classNames.has(lit.value.trim())) continue;
  if (dataIds.has(lit.value)) continue;
  if (elementIds.has(lit.value)) continue;
  if (htmlIds.has(lit.value)) continue;
  if (isKeyName(lit.before)) continue;
  if (isStyleValue(lit.before)) continue;
  if (isName(lit.before)) continue;
  if (isSelector(lit.value)) continue;
  if (/^&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);$/.test(lit.value)) continue;
  if (!/[A-Za-z]/.test(lit.value)) continue;
  inlineWords.push('line ' + lit.line + ': "' + lit.value + '"');
}

check(
  'every key the interface asks for is in the text layer',
  missingKeys.length === 0,
  missingKeys.join(', '),
);
check(
  'no English is left lying around in the interface',
  inlineWords.length === 0,
  inlineWords.slice(0, 40).join('; '),
);

/**
 * The keys the whole game asks for.
 *
 * The files outside the interface raise their own words - the toasts, for
 * one - and they are read out of the sources the same way, so a key that
 * is asked for in the game but is not in the table is a failure here too.
 */
const gameSources = [
  'src/main.ts',
  'src/game/economy/career.ts',
  'src/game/rules/reward.ts',
  'src/game/match.ts',
];
const askedEverywhere = new Set<string>(askedKeys);
for (const file of gameSources) {
  for (const lit of findLiterals(sourceOf(file))) {
    if (callName(lit.before) === 't') askedEverywhere.add(lit.value);
  }
}
const missingEverywhere = [...askedEverywhere].filter((key) => !keySet.has(key));
check(
  'every key the game asks for is in the text layer',
  missingEverywhere.length === 0,
  missingEverywhere.join(', '),
);

const unused = TEXT_KEYS.filter((key) => !askedEverywhere.has(key));
if (unused.length > 0) {
  note(
    unused.length + ' keys are not asked for yet',
    'they are for the files outside the interface: ' + unused.join(', '),
  );
}

/* --------------------------------------------------- the board and the ruling */

console.log('\nTHE BOARD AND THE RULING');
/**
 * The rule the board draws a card by.
 *
 * A card is unreliable when every entry for that evidence is unreliable.
 * The ruling in src/game/deduction.ts keeps an evidence when at least one
 * of its entries is reliable. The two have to agree, or the board greys
 * out a reading the ruling counts.
 */
function boardCounts(entries: { evidence: string; unreliable?: boolean }[]): {
  unreliable: string[];
  counted: string[];
} {
  const unreliable: string[] = [];
  const counted: string[] = [];
  const ids = [...new Set(entries.map((entry) => entry.evidence))];
  for (const id of ids) {
    const forId = entries.filter((entry) => entry.evidence === id);
    if (forId.every((entry) => entry.unreliable === true)) unreliable.push(id);
    if (forId.some((entry) => entry.unreliable !== true)) counted.push(id);
  }
  return { unreliable, counted };
}

const readings = ['emf5', 'spiritbox', 'uv', 'dots', 'writing', 'freezing'];
let disagreements = 0;
let combinations = 0;
for (const id of readings) {
  for (const flags of [0, 1, 2, 3]) {
    const entries = [
      { evidence: id, unreliable: (flags & 1) === 1 },
      { evidence: id, unreliable: (flags & 2) === 2 },
    ];
    const board = boardCounts(entries);
    const ruling = reliableEvidence(entries);
    combinations++;
    const boardSaysUnreliable = board.unreliable.includes(id);
    const rulingCounts = ruling.includes(id);
    if (boardSaysUnreliable === rulingCounts) disagreements++;
  }
}
check(
  'a card is greyed out exactly when the ruling will not count it',
  disagreements === 0,
  combinations + ' combinations checked, ' + disagreements + ' disagreements',
);

const mixed = [
  { evidence: 'emf5', unreliable: true },
  { evidence: 'emf5', unreliable: false },
];
const mixedBoard = boardCounts(mixed);
check(
  'a reading that one investigator got and another did not is still a reading',
  !mixedBoard.unreliable.includes('emf5') && reliableEvidence(mixed).includes('emf5'),
  'the board counts it and the ruling counts it',
);

const allLies = [
  { evidence: 'emf5', unreliable: true },
  { evidence: 'emf5', unreliable: true },
];
check(
  'a reading every investigator got wrong is not a reading',
  boardCounts(allLies).unreliable.includes('emf5') &&
    !reliableEvidence(allLies).includes('emf5'),
  'the board greys it out and the ruling leaves it out',
);

/* ---------------------------------------------------------------- the tables */

console.log('\nTHE TEXT KEYS');
for (const area of TEXT_AREAS) {
  const keys = TEXT_KEYS.filter((key) => key.startsWith(area + '.'));
  console.log('');
  console.log('  ' + area + ' (' + keys.length + ')');
  for (const key of keys) {
    const value = String(TEXT[key]).replace(/\n/g, ' ');
    const shown = value.length > 58 ? value.slice(0, 57) + '\u2026' : value;
    console.log('    ' + key.padEnd(46) + ' ' + shown);
  }
}

console.log('\nTHE LORE');
for (const ghost of GHOST_ROSTER) {
  console.log('');
  console.log('  ' + ghost.name);
  console.log('    ' + (GHOST_LORE[ghost.id] ?? '(no lore)'));
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' text check(s) failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Every text check passed.');
