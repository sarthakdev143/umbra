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

import { TEXT, TEXT_AREAS, TEXT_KEYS, t } from '../src/game/text/index.js';
import { GHOST_LORE } from '../src/game/data/lore.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { EVIDENCE_DEFS } from '../src/game/data/evidence.js';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import { GHOST_RULES } from '../src/game/ghosts/rules.js';
import { reliableEvidence } from '../src/game/deduction.js';
import {
  createCareer,
  careerHeadline,
  careerJournal,
} from '../src/game/economy/career.js';
import { contractOutcomeReward } from '../src/game/rules/reward.js';
import { DIFFICULTY_PROFILES } from '../src/game/rules/difficulty.js';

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

/**
 * A percent-sanity hunt claim must carry the patience clause.
 *
 * The ghost hunts when its patience runs out as well as when the team's
 * sanity breaks (controller wantsHunt: the timer alone opens the hunt), so
 * "hunts at N percent sanity" said plainly states a gate the code does not
 * have. The how-to and the pause screen already say so ("it has a patience
 * of its own"); a description quoting a percent threshold must say it too.
 * The claim shape is a percent tied to sanity/hunting within its sentence -
 * a percent about anything else (Deogen's spirit-box odds, Moroi's longer
 * incense blindness) is not a hunt claim and is not caught.
 */
console.log('\nTHE PATIENCE CLAUSE');
const HUNT_PERCENT_CLAIM =
  /(sanity|hunts at|comes at)[^.]{0,60}?\d+\s*percent|\d+\s*percent[^.]{0,40}?sanity/i;
const gateWithoutPatience = GHOST_ROSTER.filter(
  (ghost) =>
    HUNT_PERCENT_CLAIM.test(ghost.description) && !/patience/i.test(ghost.description),
).map((ghost) => ghost.id);
check(
  'no description states a percent-sanity hunt without the patience clause',
  gateWithoutPatience.length === 0,
  gateWithoutPatience.join(', '),
);

/**
 * Shop tool copy vs implemented thresholds (wave 73). The descriptions in
 * data/equipment.ts are what the shop rows print, so their numbers must
 * be the numbers the equipment actually uses:
 *  - thermometer: freezing evidence at temperature <= 8.5 (system.ts),
 *    not 0 C;
 *  - smudge: base burn 60 s scaled by consumableLifetime - 80 s on easy
 *    (decay 0.75), blindness clamp(burn/10) = 8 s there, not 60 s / 6 s;
 *  - spiritbox: no darkness gate exists in spiritBoxChance or the ghost's
 *    spiritboxActive - range and response chance only.
 */
console.log('\nTHE TOOL COPY');
{
  const toolDesc = (id: string): string =>
    TOOL_DEFS.find((tool) => tool.id === id)?.description ?? '';
  const smudgeBurnEasy = Math.round(60 / DIFFICULTY_PROFILES.easy.itemDecay);
  const smudgeBlindEasy = Math.min(12, Math.max(4, smudgeBurnEasy / 10));
  check(
    'the thermometer copy states the real freezing threshold',
    toolDesc('thermometer').includes('8.5 C') &&
      !toolDesc('thermometer').includes('0 C'),
    toolDesc('thermometer'),
  );
  check(
    'the smudge copy states the easy-tier burn and blindness',
    toolDesc('smudge').includes(smudgeBurnEasy + ' s') &&
      toolDesc('smudge').includes('for ' + smudgeBlindEasy + ' s'),
    toolDesc('smudge'),
  );
  check(
    'the spirit box copy claims no darkness gate',
    !/dark/.test(toolDesc('spiritbox')),
    toolDesc('spiritbox'),
  );
}

// The same claim, spelled out: lore writes its numbers as words, so the
// digit regex above cannot see it. The number words are the ones the lore
// corpus actually uses for percents (seventy, sixty, forty, sixty-five,
// thirty-five, seventy-five, fifteen, eighty - plus the rest of the
// decades/half-decades a future line might quote). Sentence-bounded like
// the digit shape, so a non-hunt percent in the same line is exempt:
// the Demon's "fifty-five percent as long" is how long incense holds it,
// not a sanity threshold, and no sanity/hunting word shares its sentence.
const NUMBER_WORDS =
  '(?:ten|fifteen|twenty|twenty-five|thirty|thirty-five|forty|fifty|fifty-five|sixty|sixty-five|seventy|seventy-five|eighty|ninety)';
const LORE_HUNT_PERCENT_CLAIM = new RegExp(
  '(sanity|hunts at|comes at)[^.]{0,60}?' +
    NUMBER_WORDS +
    '\\s*percent|' +
    NUMBER_WORDS +
    '\\s*percent[^.]{0,40}?sanity',
  'i',
);
const loreGateWithoutPatience = Object.entries(GHOST_LORE)
  .filter(([, line]) => LORE_HUNT_PERCENT_CLAIM.test(line) && !/patience/i.test(line))
  .map(([id]) => id);
check(
  'no line of lore states a percent-sanity hunt without the patience clause',
  loreGateWithoutPatience.length === 0,
  loreGateWithoutPatience.join(', '),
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
 * one - and the map names its floors, and they are read out of the
 * sources the same way, so a key that is asked for in the game but is
 * not in the table is a failure here too.
 */
const gameSources = [
  'src/main.ts',
  'src/game/economy/career.ts',
  'src/game/rules/reward.ts',
  'src/game/match.ts',
  'src/ui/map.ts',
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

/* ------------------------------------------------------------ the page shell */

console.log('\nTHE PAGE SHELL');
const shellSource = htmlSource;
check('the page shell is there to be read', shellSource.length > 0);

/**
 * One element of the page shell.
 *
 * The shell is read, not guessed at: the markup is parsed into a tree, so
 * that every word in it can be looked at and every element the interface
 * writes to can be found in it.
 */
interface ShellElement {
  /** The tag name, in lower case. */
  tag: string;
  /** The id of the element, or an empty string. */
  id: string;
  /** The classes on the element. */
  classes: string[];
  /** Every attribute on the element. */
  attrs: Record<string, string>;
  /** The text inside the element, without the text of its children. */
  text: string;
  /** The element this one sits in. */
  parent: ShellElement | null;
  /** The elements inside this one. */
  children: ShellElement[];
}

/** The tags that never have anything inside them. */
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/** The attributes of one tag, read out of the markup. */
function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern =
    /([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const match of text.matchAll(pattern)) {
    attrs[match[1]!.toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

/**
 * The page shell, read into a tree of elements.
 *
 * The style and the script are skipped: they are not words a player reads.
 */
function parseShell(html: string): ShellElement[] {
  const root: ShellElement = {
    tag: '#root',
    id: '',
    classes: [],
    attrs: {},
    text: '',
    parent: null,
    children: [],
  };
  const stack: ShellElement[] = [root];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) stack[stack.length - 1]!.text += html.slice(i, lt);
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith('<!', lt)) {
      const end = html.indexOf('>', lt);
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    const gt = html.indexOf('>', lt);
    if (gt < 0) break;
    const inner = html.slice(lt + 1, gt);
    if (inner.startsWith('/')) {
      const tag = inner.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.tag === tag) {
          stack.length = k;
          break;
        }
      }
      i = gt + 1;
      continue;
    }
    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const nameMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(body);
    const tag = nameMatch ? nameMatch[1]!.toLowerCase() : 'div';
    const attrs = parseAttributes(body.slice(tag.length));
    const element: ShellElement = {
      tag,
      id: attrs['id'] ?? '',
      classes: (attrs['class'] ?? '').split(/\s+/).filter((name) => name.length > 0),
      attrs,
      text: '',
      parent: stack[stack.length - 1]!,
      children: [],
    };
    stack[stack.length - 1]!.children.push(element);
    if (!selfClosing && !VOID_TAGS.has(tag)) {
      if (tag === 'script' || tag === 'style') {
        const close = html.indexOf('</' + tag, gt);
        i = close < 0 ? html.length : close;
        continue;
      }
      stack.push(element);
    }
    i = gt + 1;
  }
  return root.children;
}

/** One part of a selector. */
interface Compound {
  tag: string;
  id: string;
  classes: string[];
  attr: { name: string; value: string } | null;
}

/** One part of a selector, read out of its text. */
function parseCompound(text: string): Compound {
  const compound: Compound = { tag: '', id: '', classes: [], attr: null };
  let rest = text;
  const attrMatch = /\[([A-Za-z-]+)\s*=\s*"?([^"\]]*)"?\]/.exec(rest);
  if (attrMatch) {
    compound.attr = { name: attrMatch[1]!.toLowerCase(), value: attrMatch[2] ?? '' };
    rest = rest.replace(attrMatch[0], '');
  }
  const tagMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(rest);
  if (tagMatch) {
    compound.tag = tagMatch[1]!.toLowerCase();
    rest = rest.slice(tagMatch[1]!.length);
  }
  const idMatch = /#([A-Za-z0-9_-]+)/.exec(rest);
  if (idMatch) compound.id = idMatch[1]!;
  for (const match of rest.matchAll(/\.([A-Za-z0-9_-]+)/g))
    compound.classes.push(match[1]!);
  return compound;
}

/** The parts of a selector, in the order they are written. */
function parseSelector(selector: string): Compound[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of selector) {
    if (ch === '[') depth++;
    else if (ch === ']') depth--;
    if (ch === ' ' && depth === 0) {
      if (current.length > 0) {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) parts.push(current);
  return parts.map(parseCompound);
}

/** True when an element is the thing one part of a selector asks for. */
function matchesCompound(element: ShellElement, compound: Compound): boolean {
  if (compound.tag.length > 0 && element.tag !== compound.tag) return false;
  if (compound.id.length > 0 && element.id !== compound.id) return false;
  for (const name of compound.classes) {
    if (!element.classes.includes(name)) return false;
  }
  if (compound.attr !== null) {
    if ((element.attrs[compound.attr.name] ?? '') !== compound.attr.value) return false;
  }
  return true;
}

/** True when an element is the thing a selector asks for. */
function matchesSelector(element: ShellElement, selector: string): boolean {
  const parts = parseSelector(selector);
  if (parts.length === 0) return false;
  if (!matchesCompound(element, parts[parts.length - 1]!)) return false;
  let index = parts.length - 2;
  let node = element.parent;
  while (index >= 0) {
    if (node === null) return false;
    if (matchesCompound(node, parts[index]!)) index--;
    node = node.parent;
  }
  return true;
}

/** Every element in the shell a selector asks for. */
function findAll(roots: ShellElement[], selector: string): ShellElement[] {
  const found: ShellElement[] = [];
  const walk = (element: ShellElement): void => {
    if (matchesSelector(element, selector)) found.push(element);
    for (const child of element.children) walk(child);
  };
  for (const root of roots) walk(root);
  return found;
}

/** The element with an id. */
function findById(roots: ShellElement[], id: string): ShellElement | null {
  for (const root of roots) {
    const found = findAll([root], '#' + id);
    if (found.length > 0) return found[0]!;
  }
  return null;
}

/** The words an element carries itself, without the words of its children. */
function ownWords(element: ShellElement): string {
  return element.text.replace(/\s+/g, ' ').trim();
}

/** Every word inside an element, children included. */
function allWords(element: ShellElement): string {
  let out = ownWords(element);
  for (const child of element.children) out += ' ' + allWords(child);
  return out.replace(/\s+/g, ' ').trim();
}

/** How a shell element is named in a report. */
function describe(element: ShellElement): string {
  if (element.id.length > 0) return '#' + element.id;
  if (element.classes.length > 0) return element.tag + '.' + element.classes[0];
  return element.tag;
}

const shellRoots = parseShell(shellSource);

/* ------------------------------------------- what the interface writes to */

/**
 * The elements the interface writes to, and the key each one takes.
 *
 * The selectors are read out of the interface's own source, so the list
 * cannot go stale: a word that moves to a new element moves with it.
 */
const staticWrites: { selector: string; key: string }[] = [];
for (const match of uiSource.matchAll(
  /(?:^|[^\w$.])(?:set|placeholder)\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g,
)) {
  staticWrites.push({ selector: match[1]!, key: match[2]! });
}
for (const match of uiSource.matchAll(/querySelectorAll\(\s*'([^']+)'\s*\)/g)) {
  staticWrites.push({ selector: match[1]!, key: '' });
}

/**
 * The ids the interface writes to at run time.
 *
 * A word that is written while the game runs is a word the interface
 * owns, so the shell must not say it either. The ids are read out of the
 * interface's own source: the ones it looks up, and the ones it binds a
 * name to and then writes through that name.
 */
const runtimeBindings = new Map<string, { id: string; selector: string }>();
for (const match of uiSource.matchAll(
  /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:document\.)?(?:getElementById|q)(?:<[^<>]*>)?\(\s*'([^']+)'\s*[,)]/g,
)) {
  runtimeBindings.set(match[1]!, { id: match[2]!, selector: '' });
}
for (const match of uiSource.matchAll(
  /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:document\.)?querySelector\(\s*'([^']+)'\s*\)/g,
)) {
  runtimeBindings.set(match[1]!, { id: '', selector: match[2]! });
}

const writtenElements = new Set<ShellElement>();
const writtenSelectors: string[] = [];

for (const write of staticWrites) {
  writtenSelectors.push(write.selector);
  for (const element of findAll(shellRoots, write.selector))
    writtenElements.add(element);
}

for (const [name, target] of runtimeBindings) {
  const writes =
    new RegExp('\\b' + name + '\\.(?:textContent|innerHTML)\\s*=').test(uiSource) ||
    new RegExp('renderKeyHint\\(\\s*' + name + '\\b').test(uiSource) ||
    new RegExp('\\b' + name + '\\.(?:appendChild|replaceChildren)\\b').test(uiSource);
  if (!writes) continue;
  if (target.id.length > 0) {
    const element = findById(shellRoots, target.id);
    if (element) writtenElements.add(element);
    continue;
  }
  for (const element of findAll(shellRoots, target.selector))
    writtenElements.add(element);
}

// The pause screen names the belt above the legend, and it reaches the
// legend through the element in front of it.
const toolLegend = findById(shellRoots, 'tool-legend');
if (toolLegend && toolLegend.parent) {
  const siblings = toolLegend.parent.children;
  const index = siblings.indexOf(toolLegend);
  const belt = index > 0 ? siblings[index - 1]! : null;
  if (belt) writtenElements.add(belt);
}

/* ------------------------------------------------------- what the shell says */

/** Every piece of text in the shell, and the element it sits in. */
const shellText: { text: string; element: ShellElement; where: string }[] = [];
function collectShellText(
  element: ShellElement,
  where: string,
  out: { text: string; element: ShellElement; where: string }[],
): void {
  const own = ownWords(element);
  if (own.length > 0) {
    out.push({ text: own, element, where: where + ' ' + describe(element) });
  }
  for (const child of element.children) {
    collectShellText(child, where + ' ' + describe(element), out);
  }
}
for (const root of shellRoots) collectShellText(root, '', shellText);

/** How many words a piece of text has. */
function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
}

const layerValues = TEXT_KEYS.map((key) => String(TEXT[key]));
const layerSentences = layerValues.filter((value) => wordCount(value) >= 2);
const layerParagraphs = layerValues.filter((value) => wordCount(value) >= 4);

const duplicatedInShell = shellText.filter(
  (entry) =>
    layerSentences.some((value) => value === entry.text) ||
    layerParagraphs.some((value) => entry.text.includes(value)),
);
check(
  'the page shell spells out no sentence the text layer owns',
  duplicatedInShell.length === 0,
  duplicatedInShell
    .slice(0, 10)
    .map((entry) => entry.where.trim() + ': "' + entry.text + '"')
    .join('; '),
);

const shellWordsInWritten = shellText.filter((entry) =>
  writtenElements.has(entry.element),
);
check(
  'every word the page shell keeps is one the interface never writes',
  shellWordsInWritten.length === 0,
  shellWordsInWritten
    .slice(0, 10)
    .map((entry) => entry.where.trim() + ': "' + entry.text + '"')
    .join('; '),
);

const writtenWithWords: string[] = [];
for (const element of writtenElements) {
  const words = ownWords(element);
  if (words.length > 0) writtenWithWords.push(describe(element) + ': "' + words + '"');
}
check(
  'the interface overwrites every element it owns, and the shell is empty there',
  writtenWithWords.length === 0,
  writtenWithWords.slice(0, 10).join('; '),
);

const unwrittenKeys = staticWrites.filter(
  (write) => write.key.length > 0 && !keySet.has(write.key),
);
check(
  'every word the interface writes is in the text layer',
  unwrittenKeys.length === 0,
  unwrittenKeys.map((write) => write.key).join(', '),
);

const unresolved = staticWrites.filter(
  (write) => findAll(shellRoots, write.selector).length === 0,
);
check(
  'every element the interface writes to is in the page shell',
  unresolved.length === 0,
  unresolved.map((write) => write.selector).join(', '),
);

const howto = findById(shellRoots, 'howto');
check(
  'the how-to panel is drawn from the text layer, so the shell keeps no words in it',
  howto !== null && allWords(howto).length === 0,
  howto === null ? 'there is no how-to panel' : allWords(howto),
);

if (shellText.length > 0) {
  note(
    shellText.length + " strings are the shell's own",
    shellText.map((entry) => entry.where.trim() + ': "' + entry.text + '"').join(' | '),
  );
}

/* ------------------------------------------------- the career and the payout */

console.log('\nTHE CAREER AND THE PAYOUT');

const careerSource = sourceOf('src/game/economy/career.ts');
const rewardSource = sourceOf('src/game/rules/reward.ts');

/** The keys a file asks the text layer for. */
function keysAskedIn(source: string): string[] {
  const keys: string[] = [];
  for (const match of source.matchAll(/(?:^|[^\w$.])t\(\s*'([^']+)'/g)) {
    keys.push(match[1]!);
  }
  return keys;
}

const careerKeys = keysAskedIn(careerSource);
const rewardKeys = keysAskedIn(rewardSource);

check(
  'the career asks the text layer for its sentences',
  careerKeys.length > 0,
  careerKeys.length + ' keys',
);
check(
  'every key the career asks for is in the text layer',
  careerKeys.every((key) => keySet.has(key)),
  careerKeys.filter((key) => !keySet.has(key)).join(', '),
);
check(
  'the payout statement comes from the text layer',
  rewardKeys.includes('reward.statement.paid'),
  rewardKeys.join(', '),
);
check(
  'every key the payout asks for is in the text layer',
  rewardKeys.every((key) => keySet.has(key)),
  rewardKeys.filter((key) => !keySet.has(key)).join(', '),
);

/**
 * The text layer is a leaf.
 *
 * It imports nothing but its own modules, so the rules layer can read its
 * one sentence out of it without a circle: the rules layer depends on the
 * text layer, and the text layer depends on nothing.
 */
const foreignImports: string[] = [];
for (const name of readdirSync(textDir).filter((file) => file.endsWith('.ts'))) {
  const source = readFileSync(resolve(textDir, name), 'utf8');
  for (const match of source.matchAll(/from\s+'([^']+)'/g)) {
    const specifier = match[1]!;
    if (specifier.startsWith('.')) continue;
    foreignImports.push(name + ' imports ' + specifier);
  }
}
check(
  'the text layer is a leaf: it imports nothing from the game',
  foreignImports.length === 0,
  foreignImports.join('; '),
);

/* The sentences, with the numbers in them. */
const record = createCareer();
record.record({
  contractId: 'contract-1',
  ghostId: 'aswang',
  ghostName: 'Aswang',
  difficulty: 'medium',
  objective: 'identify',
  outcome: 'win',
  paid: 312,
  seconds: 252,
  identified: true,
  teamSize: 3,
  survivors: 2,
  place: 'Brownstone High School',
});

const headline = careerHeadline(record);
const headlineExpected = t('career.headline.nights', {
  contracts: 1,
  contractWord: t('career.count.contract.one'),
  survived: 1,
  nightWord: t('career.count.night.one'),
  named: 1,
  ghostWord: t('career.count.ghost.one'),
});
check(
  "the career headline is the text layer's sentence",
  headline === headlineExpected,
  headline,
);
check(
  'the career headline carries the numbers of the record',
  headline.includes('1'),
  headline,
);

const journal = careerJournal(record);
const journalLine = journal[0] ?? '';
const endingExpected = t('career.journal.ending.someOut', { survivors: 2, team: 3 });
const durationExpected = t('career.duration.minutesSeconds', {
  minutes: 4,
  seconds: 12,
});
check(
  'the career journal is one line per contract',
  journal.length === 1,
  journal.length + ' lines',
);
check(
  'the career journal carries the numbers of the night',
  journalLine.includes('Brownstone High School') &&
    journalLine.includes('Aswang') &&
    journalLine.includes(endingExpected) &&
    journalLine.includes(t('career.journal.money.paid', { amount: 312 })) &&
    journalLine.includes(durationExpected),
  journalLine,
);

const won = contractOutcomeReward('win', 'medium', 'identify', 3, 3);
check(
  "the payout statement is the text layer's sentence and the total",
  won.statement === t('reward.statement.paid', { amount: won.total }) &&
    won.statement.includes(String(won.total)),
  won.statement,
);
const lost = contractOutcomeReward('loss', 'medium', 'identify', 3, 0);
check(
  'a night that was lost says so in the text layer',
  lost.statement === t('reward.statement.lost') && lost.paid === false,
  lost.statement,
);
const abandoned = contractOutcomeReward('abort', 'medium', 'identify', 3, 0);
check(
  'a night that was abandoned says so in the text layer',
  abandoned.statement === t('reward.statement.abandoned') && abandoned.paid === false,
  abandoned.statement,
);

// Per-investigator payout wording (wave 24): the award stopped being a
// pot split between the team in wave 14 - every living investigator
// receives the whole breakdown, a dead one the same without the survival
// component. The results Total row sums the (survivor's) breakdown and
// the own-amount row is what this player actually took, so no
// results/reward string may speak pot-split ("share", "split between",
// "the rest went to…"), the total label must name whose total it is, and
// the paid statement must say the amount belongs to a survivor - a dead
// reader's own amount is on their row, not in the statement.
{
  const payoutKeys = TEXT_KEYS.filter(
    (key) => key.startsWith('results.payout.') || key === 'reward.statement.paid',
  );
  const stale = payoutKeys.filter((key) =>
    /split|share|rest went/i.test(String(TEXT[key])),
  );
  check(
    'no results/reward string speaks pot-split',
    stale.length === 0,
    stale.map((key) => key + ': ' + String(TEXT[key])).join('; '),
  );
  check(
    'the total label says whose total it is',
    /survivor/i.test(String(TEXT['results.payout.total'])),
    String(TEXT['results.payout.total']),
  );
  check(
    'the paid statement says the amount belongs to a survivor',
    /survivor/i.test(String(TEXT['reward.statement.paid'])),
    String(TEXT['reward.statement.paid']),
  );
}

// Shop/lobby/menu economy wording (wave 26 audit): kits are granted once
// ever and consumables deplete until repurchased (544dcc0), and the award
// is per investigator, never a pot split (73db507). No string in these
// modules may promise a refill/restock or speak of shares/splits/cuts.
// Scoped to shop.*/lobby.*/menu.* values only - the audit found no stale
// string in this corpus; this pin guards reintroduction.
{
  const scopedKeys = TEXT_KEYS.filter(
    (key) =>
      key.startsWith('shop.') || key.startsWith('lobby.') || key.startsWith('menu.'),
  );
  const staleEconomy = scopedKeys.filter((key) =>
    /refill|restock|split|your cut|\bshare\b/i.test(String(TEXT[key])),
  );
  check(
    'no shop/lobby/menu string promises refill or a split payout',
    staleEconomy.length === 0,
    staleEconomy.map((key) => key + ': ' + String(TEXT[key])).join('; '),
  );
}

/* ------------------------------------------------------ the lore and the night */

console.log('\nTHE LORE AND THE NIGHT');

const finishMatchSource = sourceOf('src/game/finish-match.ts');
const sessionSource = sourceOf('src/game/session.ts');

/** Every source file in the game, so the lore can be traced. */
function everySource(
  dir: string,
  out: { file: string; source: string }[] = [],
): {
  file: string;
  source: string;
}[] {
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

const loreReaders = everySource(resolve(REPO_ROOT, 'src')).filter((entry) =>
  /from\s+'[^']*lore(\.js)?'/.test(entry.source),
);
check(
  'only the host reads the lore',
  loreReaders.length === 1 && loreReaders[0]!.file.endsWith('finish-match.ts'),
  loreReaders.map((entry) => entry.file).join(', '),
);

const loreCall = finishMatchSource.indexOf('loreFor(');
check('the host reads the lore', loreCall > 0, 'at character ' + loreCall);

const functionsBefore = [
  ...finishMatchSource
    .slice(0, loreCall)
    .matchAll(/(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/g),
];
const enclosing =
  functionsBefore.length > 0 ? functionsBefore[functionsBefore.length - 1]![1]! : '';
check(
  'the lore is read only in the function that ends the contract',
  enclosing === 'finishMatch',
  enclosing,
);

const phaseLine = finishMatchSource.indexOf("view.phase = 'post_game'");
check(
  'the contract is over before the lore is read',
  phaseLine > 0 && phaseLine < loreCall,
  'the phase changes at ' + phaseLine + ', the lore is read at ' + loreCall,
);

// Call sites only: the FinishMatchUi interface declares showReport(model)
// (no call), the end-of-contract body calls it once via the view.
const reportCalls = [...finishMatchSource.matchAll(/\.showReport\(/g)];
check(
  'the report is shown once, at the end of the contract',
  reportCalls.length === 1,
  reportCalls.length + ' calls',
);

check(
  'the board and the journal never read the lore',
  !uiSource.includes('loreFor') && !uiSource.includes('GHOST_LORE'),
);
check(
  'the room never publishes the lore',
  !sessionSource.includes('loreFor') && !sessionSource.includes('GHOST_LORE'),
);

const ghostIdGated = sessionSource.includes(
  "this.match.phase === 'post_game' ? this.match.ghostId : null",
);
const ghostIdUngated = /ghostId:\s*this\.match\.ghostId,/.test(sessionSource);
check(
  'the ghost id is published only in post_game',
  ghostIdGated && !ghostIdUngated,
  ghostIdGated ? 'gated on post_game' : 'no post_game gate found',
);
check(
  'snapshot frames never carry the roster id',
  /id:\s*_hostOnlyId/.test(sessionSource),
  'the id is stripped at the wire boundary',
);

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
