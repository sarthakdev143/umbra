#!/usr/bin/env node
/**
 * Standalone data validator for the Umbra game data layer.
 *
 *   node --experimental-strip-types tools/check-data.mjs
 *
 * No npm dependencies, no build step: it imports the TypeScript data tables
 * directly and prints a readable report. Exits with code 1 on any failure.
 */

import { readFile } from 'node:fs/promises';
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

const HERE = dirname(fileURLToPath(import.meta.url));
const DOC_PATH = resolve(HERE, '../docs/reference/mechanics.md');

/**
 * Tools that produce no identifying evidence in the real game. The real
 * Phasmophobia has exactly seven identifying evidence types and neither the
 * Crucifix (defensive) nor the Sanity Medication (consumable sanity restore)
 * yields any of them, so the fixed EvidenceId vocabulary has no row for them.
 */
const NON_EVIDENCE_TOOLS = new Set(['crucifix', 'pills']);

const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);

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
