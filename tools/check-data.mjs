#!/usr/bin/env node
/**
 * Standalone data validator for the Umbra game data layer.
 *
 *   node tools/check-data.mjs
 *
 * No npm dependencies, no build step: it imports the TypeScript data tables
 * directly and prints a readable report. Exits with code 1 on any failure.
 *
 * On node 22 the type stripping has to be asked for
 * (node --experimental-strip-types tools/check-data.mjs); on node 24 and
 * later it is on by default.
 */

import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  GHOST_ROSTER,
  TOOL_DEFS,
  EVIDENCE_DEFS,
  MAP_SPECS,
  ROOM_TYPES,
  getMap,
} from '../src/game/data/index.ts';
import { CONFIG } from '../src/core/config.ts';

// The rules layer imports its siblings the way a compiled build would, with
// the '.js' extension, and node does not rewrite those to the '.ts' files
// that are really there. The resolver does what the bundler does, so the
// tier table is read from the same source the game reads it from.
register('./ts-import-hook.mjs', import.meta.url);

const { DIFFICULTY_ORDER, DIFFICULTY_PROFILES, tierAudit } =
  await import('../src/game/rules/difficulty.ts');

const HERE = dirname(fileURLToPath(import.meta.url));
const DOC_PATH = resolve(HERE, '../docs/reference/mechanics.md');

/**
 * Tools that produce no identifying evidence in the real game. The real
 * Phasmophobia has exactly seven identifying evidence types and neither the
 * Crucifix (defensive) nor the Sanity Medication (consumable sanity restore)
 * yields any of them, so the fixed EvidenceId vocabulary has no row for them.
 */
const NON_EVIDENCE_TOOLS = new Set(['crucifix', 'pills']);

/**
 * The sizes of the tables this round settled on.
 *
 * A table that loses a row has changed, and the change is either a mistake
 * or a decision nobody made. Either way the checker says so, instead of
 * reporting a smaller table as a pass.
 */
const EXPECTED = {
  ghosts: 30,
  evidence: 14,
  tools: 13,
  maps: 8,
  tiers: 4,
};

/** How many rows each of the tables has. */
const sizes = {
  ghosts: GHOST_ROSTER.length,
  evidence: EVIDENCE_DEFS.length,
  tools: TOOL_DEFS.length,
  maps: MAP_SPECS.length,
  tiers: DIFFICULTY_ORDER.length,
};

const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);

// S14: the base award lives only in BASE_REWARD (src/game/rules/reward.ts).
// A field here had no reader; this pin stops a second copy creeping back.
if ('baseReward' in CONFIG.economy) {
  fail(
    'CONFIG.economy.baseReward exists again: BASE_REWARD in src/game/rules/reward.ts is the sole source',
  );
}
// S13 redux: the ghost proximity drain rate lives only in
// GHOST_PROXIMITY_DRAIN_PER_SEC (src/game/sanity.ts), sourced from
// CONFIG.sanity.decayNearGhost. The old CONFIG.ghost.sanityDrainPerSec
// had no reader after the aliasing; this pin stops it creeping back.
if ('sanityDrainPerSec' in CONFIG.ghost) {
  fail(
    'CONFIG.ghost.sanityDrainPerSec exists again: GHOST_PROXIMITY_DRAIN_PER_SEC in src/game/sanity.ts is the sole source',
  );
}

// S13/S15: the ghost proximity drain is GHOST_PROXIMITY_DRAIN_PER_SEC in
// src/game/sanity.ts, sourced from CONFIG.sanity.decayNearGhost. The old
// second constant had no reader after the alias; pin its absence.
if ('sanityDrainPerSec' in CONFIG.ghost) {
  fail(
    'CONFIG.ghost.sanityDrainPerSec exists again: GHOST_PROXIMITY_DRAIN_PER_SEC in src/game/sanity.ts is the sole source',
  );
}

const pad = (s, n) => String(s).padEnd(n, ' ');
const line = (label, value) => `  ${pad(label, 34)}${value}`;

/* ------------------------------------------------------------------ ghosts */

const evidenceIds = new Set(EVIDENCE_DEFS.map((e) => e.id));
const toolIds = new Set(TOOL_DEFS.map((t) => t.id));
const ghostIds = new Set();
const ghostNames = new Map();
const canonicalSets = new Map();
const producers = new Map(EVIDENCE_DEFS.map((e) => [e.id, []]));

for (const ghost of GHOST_ROSTER) {
  if (ghostIds.has(ghost.id)) fail(`duplicate ghost id "${ghost.id}"`);
  ghostIds.add(ghost.id);

  if (!/^[a-z0-9_]+$/.test(ghost.id)) {
    fail(`ghost id "${ghost.id}" is not lowercase snake_case`);
  }

  const nameKey = ghost.name.toLowerCase();
  if (ghostNames.has(nameKey)) {
    fail(`duplicate ghost name "${ghost.name}" (also "${ghostNames.get(nameKey)}")`);
  }
  ghostNames.set(nameKey, ghost.name);

  const ev = ghost.evidence ?? [];
  if (ev.length < 3 || ev.length > 5) {
    fail(`ghost "${ghost.id}" has ${ev.length} evidence ids (expected 3-5)`);
  }
  const seen = new Set();
  for (const id of ev) {
    if (!evidenceIds.has(id))
      fail(`ghost "${ghost.id}" references unknown evidence "${id}"`);
    if (seen.has(id)) fail(`ghost "${ghost.id}" lists evidence "${id}" twice`);
    seen.add(id);
    if (producers.has(id)) producers.get(id).push(ghost.id);
  }

  // The first three entries are the canonical identifying set and must be
  // unique across the roster, exactly like the real game.
  const canonical = ev.slice(0, 3).join('+');
  if (canonicalSets.has(canonical)) {
    fail(
      `ghosts "${ghostIds.has(canonicalSets.get(canonical)) ? ghostIds.get(canonical) : canonicalSets.get(canonical)}" and "${ghost.id}" share the canonical evidence set ${canonical}`,
    );
  }
  canonicalSets.set(canonical, ghost.id);

  if (!(ghost.speed > 0)) fail(`ghost "${ghost.id}" has a non-positive speed`);
  if (ghost.aggression < 0 || ghost.aggression > 1) {
    fail(`ghost "${ghost.id}" has aggression ${ghost.aggression} outside 0..1`);
  }
  if (ghost.huntSanityThreshold < 0 || ghost.huntSanityThreshold > 1) {
    fail(
      `ghost "${ghost.id}" has huntSanityThreshold ${ghost.huntSanityThreshold} outside 0..1`,
    );
  }
  if (
    !Number.isInteger(ghost.difficulty) ||
    ghost.difficulty < 1 ||
    ghost.difficulty > 5
  ) {
    fail(`ghost "${ghost.id}" has difficulty ${ghost.difficulty} (expected 1-5)`);
  }
  if (!ghost.sound || !ghost.sound.idle || !ghost.sound.hunt || !ghost.sound.event) {
    fail(`ghost "${ghost.id}" is missing a sound id`);
  }
}

/* --------------------------------------------------------------- evidence */

for (const [id, list] of producers) {
  if (list.length === 0) fail(`evidence "${id}" is not produced by any ghost`);
}

const evidenceToolUse = new Map();
for (const ev of EVIDENCE_DEFS) {
  if (!toolIds.has(ev.tool))
    fail(`evidence "${ev.id}" points at unknown tool "${ev.tool}"`);
  if (!evidenceToolUse.has(ev.tool)) evidenceToolUse.set(ev.tool, []);
  evidenceToolUse.get(ev.tool).push(ev.id);
}
for (const tool of TOOL_DEFS) {
  const produced = evidenceToolUse.get(tool.id) ?? [];
  if (produced.length === 0 && !NON_EVIDENCE_TOOLS.has(tool.id)) {
    fail(`tool "${tool.id}" maps to no evidence`);
  }
}

/* ------------------------------------------------------------------ tools */

const seenToolIds = new Set();
for (const tool of TOOL_DEFS) {
  if (seenToolIds.has(tool.id)) fail(`duplicate tool id "${tool.id}"`);
  seenToolIds.add(tool.id);
  if (tool.price < 0) fail(`tool "${tool.id}" has a negative price`);
  if (tool.maxCarry < 1) fail(`tool "${tool.id}" has a maxCarry below 1`);
}

/* ------------------------------------------------------------------ tiers */

/*
 * The tier table is the other table the round settled on, and it is read
 * from the source the game reads it from: the table is imported, not copied.
 */

for (const difficulty of DIFFICULTY_ORDER) {
  if (!DIFFICULTY_PROFILES[difficulty]) {
    fail('the tier "' + difficulty + '" is ordered but has no profile');
  }
}

const unknownTiers = Object.keys(DIFFICULTY_PROFILES).filter(
  (tier) => !DIFFICULTY_ORDER.includes(tier),
);
if (unknownTiers.length > 0) {
  fail('tiers that no order names: ' + unknownTiers.join(', '));
}

// The audit is the table's own conscience: it lists every way a tier can
// lie. A tier that fails it is a tier the lobby cannot promise.
for (const difficulty of DIFFICULTY_ORDER) {
  const lies = tierAudit(difficulty);
  if (lies.length > 0) {
    for (const lie of lies) fail('the "' + difficulty + '" tier lies: ' + lie);
  }
}

if (DIFFICULTY_ORDER.length !== EXPECTED.tiers) {
  fail(
    'the tier table has ' +
      DIFFICULTY_ORDER.length +
      ' tiers (expected ' +
      EXPECTED.tiers +
      ')',
  );
}

/* ------------------------------------------------------------ table sizes */

for (const [name, expected] of Object.entries(EXPECTED)) {
  if (sizes[name] !== expected) {
    fail(
      'the ' + name + ' table has ' + sizes[name] + ' rows (expected ' + expected + ')',
    );
  }
}

/* ------------------------------------------------------------------ maps */

const roomTypeSet = new Set(ROOM_TYPES);
const usedRoomTypes = new Set();
const seenMapIds = new Set();

for (const map of MAP_SPECS) {
  if (seenMapIds.has(map.id)) fail(`duplicate map id "${map.id}"`);
  seenMapIds.add(map.id);

  const rooms = map.rooms ?? [];
  const total = rooms.reduce((n, r) => n + (r.count ?? 1), 0);
  if (total < 6) fail(`map "${map.id}" has only ${total} rooms (expected at least 6)`);

  for (const room of rooms) {
    if (!roomTypeSet.has(room.type)) {
      fail(`map "${map.id}" uses unknown room type "${room.type}"`);
    }
    usedRoomTypes.add(room.type);
    if (!Array.isArray(room.size) || room.size.length !== 2) {
      fail(`map "${map.id}" room "${room.type}" has a malformed size`);
    }
    for (const target of room.connects ?? []) {
      if (!roomTypeSet.has(target)) {
        fail(
          `map "${map.id}" room "${room.type}" connects to unknown room type "${target}"`,
        );
      }
    }
  }
  if (map.floors < 1) fail(`map "${map.id}" has fewer than one floor`);
  if (map.propDensity < 0 || map.propDensity > 1) {
    fail(`map "${map.id}" has propDensity ${map.propDensity} outside 0..1`);
  }
}

for (const type of ROOM_TYPES) {
  if (!usedRoomTypes.has(type))
    notes.push(`room type "${type}" is never used by a map`);
}

// Every building style must resolve through getMap(), and each style must be
// unique so the style aliases in maps.ts are unambiguous.
const styleSeen = new Map();
for (const map of MAP_SPECS) {
  const resolved = getMap(map.buildingStyle);
  if (!resolved) {
    fail(
      `building style "${map.buildingStyle}" of map "${map.id}" does not resolve through getMap()`,
    );
  } else if (resolved.id !== map.id) {
    fail(
      `building style "${map.buildingStyle}" resolves to map "${resolved.id}", not "${map.id}"`,
    );
  }
  if (styleSeen.has(map.buildingStyle)) {
    fail(
      `building style "${map.buildingStyle}" is used by both "${styleSeen.get(map.buildingStyle)}" and "${map.id}"`,
    );
  }
  styleSeen.set(map.buildingStyle, map.id);
}

/* -------------------------------------------------------------- doc sync */

try {
  const doc = await readFile(DOC_PATH, 'utf8');
  const missing = ROOM_TYPES.filter((t) => !doc.includes(`\`${t}\``));
  if (missing.length > 0) {
    failures.push(
      `docs/reference/mechanics.md does not document room types: ${missing.join(', ')}`,
    );
  }
} catch {
  notes.push(
    'docs/reference/mechanics.md not found - room type vocabulary not cross-checked',
  );
}

/* ---------------------------------------------------------------- report */

const out = [];
out.push('');
out.push('Umbra game data validation');
out.push('==========================');
out.push('');
out.push('Counts');
out.push('------');
out.push(line('ghosts', GHOST_ROSTER.length));
out.push(line('evidence types', EVIDENCE_DEFS.length));
out.push(line('tools', TOOL_DEFS.length));
out.push(line('maps', MAP_SPECS.length));
out.push(line('room type vocabulary', ROOM_TYPES.length));
out.push(line('difficulty tiers', DIFFICULTY_ORDER.length));
out.push('');
out.push('Table sizes');
out.push('------------');
for (const [name, expected] of Object.entries(EXPECTED)) {
  const actual = sizes[name];
  out.push(
    line(
      name,
      actual === expected
        ? actual + ' (as expected)'
        : actual + ' (expected ' + expected + ')',
    ),
  );
}
out.push('');
out.push('Ghost roster');
out.push('------------');
for (const ghost of GHOST_ROSTER) {
  out.push(
    line(
      `${ghost.id}`,
      `${pad(ghost.name, 14)} ${pad('ev:' + ghost.evidence.join(','), 42)} thr=${ghost.huntSanityThreshold} spd=${ghost.speed} diff=${ghost.difficulty}`,
    ),
  );
}
out.push('');
out.push('Evidence producers');
out.push('-------------------');
for (const ev of EVIDENCE_DEFS) {
  out.push(
    line(
      ev.id,
      `${pad(ev.name, 22)} tool=${pad(ev.tool, 12)} ghosts=${producers.get(ev.id).join(', ')}`,
    ),
  );
}
out.push('');
out.push('Tool coverage');
out.push('-------------');
for (const tool of TOOL_DEFS) {
  const produced = evidenceToolUse.get(tool.id) ?? [];
  const tag =
    produced.length === 0
      ? 'no identifying evidence (real game accurate)'
      : produced.join(', ');
  out.push(line(`${tool.id} $${tool.price}`, `max=${tool.maxCarry} ${pad(tag, 60)}`));
}
out.push('');
out.push('Difficulty tiers');
out.push('----------------');
for (const difficulty of DIFFICULTY_ORDER) {
  const profile = DIFFICULTY_PROFILES[difficulty];
  out.push(
    line(
      difficulty,
      pad(profile.label, 12) +
        'reward=' +
        profile.reward +
        ' hunt=' +
        profile.huntFrequency +
        ' mislead=' +
        profile.evidenceMislead +
        ' audit=' +
        (tierAudit(difficulty).length === 0 ? 'honest' : 'lying'),
    ),
  );
}
out.push('');
out.push('Map rooms');
out.push('---------');
for (const map of MAP_SPECS) {
  const total = map.rooms.reduce((n, r) => n + (r.count ?? 1), 0);
  const kinds = map.rooms
    .map((r) => `${r.type}${(r.count ?? 1) > 1 ? ' x' + r.count : ''}`)
    .join(', ');
  out.push(line(map.id, `${pad(map.name, 26)} floors=${map.floors} rooms=${total}`));
  out.push(`      ${kinds}`);
}
out.push('');

if (notes.length > 0) {
  out.push('Notes');
  out.push('-----');
  for (const n of notes) out.push(`  - ${n}`);
  out.push('');
}

if (failures.length > 0) {
  out.push(`FAILED (${failures.length} problem(s))`);
  out.push('--------------------');
  for (const f of failures) out.push(`  x ${f}`);
  out.push('');
  console.log(out.join('\n'));
  process.exitCode = 1;
} else {
  out.push('PASSED');
  out.push('------');
  out.push('  All checks passed.');
  out.push('');
  console.log(out.join('\n'));
}
