/**
 * The text layer: the one place the words of the game are written down.
 *
 * THE RULES
 *
 *  1. Every string a player reads comes from here. The UI asks for a key
 *     and gets a string back; it never writes a sentence of its own.
 *  2. A key is a path - `hud.meter.sanity.label` - and the key is a
 *     compile-time union, so a typo is an error rather than a blank.
 *  3. One module per area. A translator can take one file, one language at
 *     a time, and the file is a flat list of key and value.
 *  4. A sentence is written once, in the module that owns it. Nothing is
 *     glued together out of pieces of two different areas, because a
 *     language does not always put the words in the same order.
 *
 * The table is flat on purpose. A flat table is a translation file.
 */

import { COMMON } from './common.js';
import { BOT } from './bot.js';
import { LOADING } from './loading.js';
import { MENU } from './menu.js';
import { PAUSE } from './pause.js';
import { MAP } from './map.js';
import { HOWTO } from './howto.js';
import { LOBBY } from './lobby.js';
import { HUD } from './hud.js';
import { JOURNAL } from './journal.js';
import { SHOP } from './shop.js';
import { RESULTS } from './results.js';
import { EVIDENCE } from './evidence.js';
import { TOOLS } from './tools.js';
import { TOASTS } from './toasts.js';
import { CAREER } from './career.js';
import { REWARD } from './reward.js';
import { OBJECTIVES } from './objectives.js';

/**
 * Every word the game says, in one table.
 *
 * The keys are the paths, and the paths are the keys the UI asks for.
 */
export const TEXT = {
  ...COMMON,
  ...LOADING,
  ...MENU,
  ...PAUSE,
  ...MAP,
  ...HOWTO,
  ...LOBBY,
  ...HUD,
  ...JOURNAL,
  ...SHOP,
  ...RESULTS,
  ...EVIDENCE,
  ...TOOLS,
  ...TOASTS,
  ...CAREER,
  ...REWARD,
  ...OBJECTIVES,
  ...BOT,
} as const;

/** The key of a piece of text. A typo in one of these is a compile error. */
export type TextKey = keyof typeof TEXT;

/** The values that are put into a sentence. */
export type TextVars = Readonly<Record<string, string | number>>;

/** Every key in the table, in the order the table is written. */
export const TEXT_KEYS = Object.keys(TEXT) as readonly TextKey[];

/** The areas the keys are grouped by, in the order the table is written. */
export const TEXT_AREAS: readonly string[] = (() => {
  const seen: string[] = [];
  for (const key of TEXT_KEYS) {
    const area = key.split('.')[0] ?? '';
    if (!seen.includes(area)) seen.push(area);
  }
  return seen;
})();

/**
 * The words for a key, with the values put in.
 *
 * A key that is not in the table returns the key itself. It can never
 * return undefined, so a screen can never show the word "undefined".
 */
export function t(key: TextKey, vars?: TextVars): string {
  const raw = (TEXT as Record<string, string>)[key];
  if (typeof raw !== 'string') return key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Join names the way a sentence reads them: Ana, Bo and Cy.
 *
 * The commas and the "and" are words of their own, so they live in the
 * text layer and not in the screen that happens to be showing them.
 */
export function joinNames(names: readonly string[]): string {
  if (names.length < 2) return names.join('');
  const last = names[names.length - 1] ?? '';
  return names.slice(0, -1).join(t('common.list.comma')) + t('common.list.and') + last;
}
