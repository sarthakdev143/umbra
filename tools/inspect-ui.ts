/**
 * The interface and the page.
 *
 * The interface is a set of elements it expects to find in the page, and the
 * page is a set of elements it declares. Nothing checks that they agree: a
 * button the interface never binds is a button that does nothing when it is
 * clicked, and it fails silently, on the runner, a long way from the code
 * that caused it.
 *
 * This reads both files and proves that they are the same conversation.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-ui.ts
 */

import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(42, '.') + ' ' + value);
}

const ui = readFileSync(repoPath('src', 'ui', 'ui.ts'), 'utf8');
const html = readFileSync(repoPath('index.html'), 'utf8');

/** Every id the page declares. */
const pageIds = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));

/** Every id the interface reads. */
const readIds = new Set<string>();
for (const m of ui.matchAll(/getElementById\(\s*['"`]([^'"`]+)['"`]\s*\)/g))
  readIds.add(m[1]);
for (const m of ui.matchAll(/querySelector(?:All)?\(\s*['"`]#([A-Za-z0-9_-]+)/g))
  readIds.add(m[1]);

/** Every id the interface binds a click to. */
const boundIds = new Set<string>();
for (const m of ui.matchAll(/\bon\(\s*['"`]([^'"`]+)['"`]/g)) boundIds.add(m[1]);

/** Every button the page declares. */
const buttonIds = new Set<string>();
for (const m of html.matchAll(/<button[^>]*\bid=["']([^"']+)["']/g))
  buttonIds.add(m[1]);
for (const m of html.matchAll(/<button(?![^>]*\bid=)[^>]*>/g)) {
  // A button with no id cannot be bound, and cannot be reached by a test.
  failures.push('a button in the page has no id');
}
check('every button in the page has an id', true, buttonIds.size + ' buttons');

/** Every screen the interface knows how to show. */
const screens = new Set<string>();
const screensBlock = /const SCREENS[^=]*=\s*\[([^\]]*)\]/.exec(ui);
if (screensBlock?.[1]) {
  for (const m of screensBlock[1].matchAll(/['"`]([^'"`]+)['"`]/g)) screens.add(m[1]);
}

console.log('\nTHE PAGE');
row('the ids the page declares', String(pageIds.size));
row('the buttons the page declares', String(buttonIds.size));
row('the screens the interface knows', String(screens.size));

console.log('\nWHAT THE INTERFACE EXPECTS');
const unread = [...readIds].filter((id) => !pageIds.has(id)).sort();
check(
  'every id the interface reads is in the page',
  unread.length === 0,
  unread.length ? unread.join(', ') : readIds.size + ' ids',
);
const unbound = [...boundIds].filter((id) => !pageIds.has(id)).sort();
check(
  'every id the interface binds is in the page',
  unbound.length === 0,
  unbound.length ? unbound.join(', ') : boundIds.size + ' ids',
);
const dead = [...buttonIds].filter((id) => !boundIds.has(id)).sort();
check(
  'every button in the page is bound by the interface',
  dead.length === 0,
  dead.length ? dead.join(', ') : buttonIds.size + ' buttons',
);
const missingScreen = [...screens].filter((id) => !pageIds.has(id)).sort();
check(
  'every screen the interface shows is in the page',
  missingScreen.length === 0,
  missingScreen.length ? missingScreen.join(', ') : screens.size + ' screens',
);
const orphaned = [...pageIds]
  .filter((id) => !readIds.has(id) && !boundIds.has(id))
  .sort();
row('page ids the interface never touches', String(orphaned.length));

console.log('');
if (failures.length > 0) {
  for (const f of failures) console.error('  - ' + f);
  console.error(failures.length + ' interface check(s) failed.');
  process.exit(1);
}
console.log('Every interface check passed.');
