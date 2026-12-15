/**
 * The rules the roster promises.
 *
 * The rule table is only worth having if the behaviour engine reads it, so
 * this checks both: the table itself, and what two ghosts actually do when
 * they are driven through the same situation.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-rules.ts
 */

import { findPath, generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { getGhost } from '../src/game/data/ghosts.js';
import { createGhostController } from '../src/game/ghosts/controller.js';
import { GHOST_RULES } from '../src/game/ghosts/rules.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import {
  identifyingEvidence,
  narrowGhosts,
  usefulEvidence,
} from '../src/game/deduction.js';
import type { GhostContext } from '../src/game/ghosts/types.js';
import type { PlayerState, WorldEvent } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/* ------------------------------------------------------------- the table */

const poltergeist = GHOST_RULES.poltergeist ?? {};
const twins = GHOST_RULES.the_twins ?? {};
const spirit = GHOST_RULES.spirit ?? {};
const wraith = GHOST_RULES.wraith ?? {};
const revenant = GHOST_RULES.revenant ?? {};
const deogen = GHOST_RULES.deogen ?? {};

check('the Poltergeist always throws', poltergeist.alwaysThrows === true);
check(
  'the Poltergeist throws several objects at once',
  (poltergeist.throwCount ?? 0) > 1,
  `${poltergeist.throwCount} at a time`,
);
check(
  'the Poltergeist drains sanity with every throw',
  poltergeist.throwDrainsSanity === true,
);
check('the Twins do not always throw', twins.alwaysThrows === undefined);
check(
  'the Twins alternate between a slow and a fast attack',
  twins.states !== undefined && twins.states.calm.speed < twins.states.aggressive.speed,
);
check(
  'the Spirit resists smudging',
  (spirit.smudgeResist ?? 0) > 1,
  `${spirit.smudgeResist}x`,
);
check('the Wraith walks over salt', wraith.saltImmune === true);
check(
  'the Revenant changes speed as it closes in',
  revenant.huntSpeed === 'split' && revenant.farSpeed === 1 && revenant.nearSpeed === 3,
);
check(
  'the Deogen slows right down on top of its victim',
  deogen.huntSpeed === 'split' && deogen.farSpeed === 3 && deogen.nearSpeed === 0.4,
);

/* ------------------------------------------------- the behaviour engine */

const level = generateLevel(MAP_SPECS[0], 20251214);

/** A throwable object the ghost can pick up. */
const THROWABLE = new Set([
  'ball',
  'bottle',
  'can',
  'plate',
  'book',
  'shoe',
  'cup',
  'pan',
]);
const prop = level.props.find((p) => THROWABLE.has(p.kind));

/** A player standing next to that object. */
function makePlayer(): PlayerState {
  const at = prop ? prop.pos : level.vanSpawn;
  return {
    id: 'p1' as PlayerState['id'],
    pos: { x: at.x, y: 0, z: at.z },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity: 100,
    stamina: 100,
    flashlightOn: true,
    dead: false,
    carrying: null,
  };
}

interface Drive {
  throws: number;
  props: string[];
  steps: number;
  frozenSeconds: number;
  sanity: number;
}

/** Drive one ghost through a hunt and watch what it does. */
function drive(ghostId: string, seconds: number): Drive {
  const def = getGhost(ghostId);
  if (!def) throw new Error('no such ghost: ' + ghostId);
  const events: WorldEvent[] = [];
  const player = makePlayer();
  const ctx: GhostContext = {
    players: [player],
    level,
    dt: 1 / 30,
    time: 0,
    findPath: (from, to) => findPath(level.nav, from, to),
    emit: (event) => {
      events.push(event);
    },
    random: () => 0.5,
  };
  const ghost = createGhostController(def, ctx);
  const dt = 1 / 30;
  ghost.forceHunt();
  for (let i = 0; i < seconds * 30; i++) {
    ctx.time += dt;
    ghost.update(dt, ctx);
    // The investigator keeps their nerve, so the hunt does not end early.
    player.sanity = 100;
    player.dead = false;
  }
  const thrown = events.filter((e) => e.kind === 'objectThrow');
  const steps = events.filter((e) => e.kind === 'footstep');
  return {
    throws: thrown.length,
    props: thrown.map((e) => String(e.id ?? '')),
    steps: steps.length,
    frozenSeconds: 0,
    sanity: player.sanity,
  };
}

/** How long a ghost stays blinded by the same smudge. */
function blindedFor(ghostId: string): number {
  const def = getGhost(ghostId);
  if (!def) throw new Error('no such ghost: ' + ghostId);
  const player = makePlayer();
  const ctx: GhostContext = {
    players: [player],
    level,
    dt: 1 / 30,
    time: 0,
    findPath: (from, to) => findPath(level.nav, from, to),
    emit: () => undefined,
    random: () => 0.5,
  };
  const ghost = createGhostController(def, ctx);
  const dt = 1 / 30;
  ghost.blind(player.pos, 6);
  let frozen = 0;
  for (let i = 0; i < 60 * 30; i++) {
    ctx.time += dt;
    ghost.update(dt, ctx);
    if (ghost.state.mode !== 'frozen') break;
    frozen += dt;
  }
  return frozen;
}

/* -------------------------------------------------------------- the proof */

const poltergeistRun = drive('poltergeist', 70);
const spiritRun = drive('spirit', 70);

console.log(
  `\npoltergeist: ${poltergeistRun.throws} throws, ${poltergeistRun.props.length} objects`,
);
console.log(`spirit: ${spiritRun.throws} throws`);

check(
  'the Poltergeist throws through the hunt',
  poltergeistRun.throws > 0,
  `${poltergeistRun.throws} throws`,
);
check(
  'the Poltergeist throws several objects at once',
  new Set(poltergeistRun.props).size > 1,
  `${new Set(poltergeistRun.props).size} different objects`,
);
check(
  'the Poltergeist throws more often than the others',
  poltergeistRun.throws > spiritRun.throws,
  `${poltergeistRun.throws} against ${spiritRun.throws}`,
);

// A ghost that hunts silently gives the player nothing to hear.
check(
  'the ghost makes footsteps',
  poltergeistRun.steps > 0,
  `${poltergeistRun.steps} steps`,
);

const spiritBlind = blindedFor('spirit');
const demonBlind = blindedFor('demon');
console.log(
  `\nblinded: spirit ${spiritBlind.toFixed(1)}s, demon ${demonBlind.toFixed(1)}s`,
);
check(
  'the Spirit resists smudging longer than the others',
  spiritBlind > demonBlind * 2,
  `${spiritBlind.toFixed(1)}s against ${demonBlind.toFixed(1)}s`,
);

/* ------------------------------------------------------------- deduction */

// The evidence board narrows with every reading, and it never rules out every
// ghost: a partial set of readings has to leave some of them possible.
const roster = GHOST_ROSTER;
const all = narrowGhosts(roster, []);
check(
  'every ghost is possible before a reading',
  all.length === roster.length,
  `${all.length} of ${roster.length}`,
);

const one = narrowGhosts(roster, ['writing']);
check(
  'one reading narrows the field',
  one.length > 0 && one.length < roster.length,
  `${one.length} of ${roster.length} remain`,
);

const two = narrowGhosts(roster, ['uv', 'writing']);
check(
  'two readings leave some ghosts possible',
  two.length > 0,
  `${two.length} of ${roster.length} remain`,
);

let stillPossible = 0;
for (const ghost of roster) {
  const candidates = narrowGhosts(roster, identifyingEvidence(ghost));
  if (candidates.some((c) => c.id === ghost.id)) stillPossible += 1;
}
check(
  'every ghost is still possible with its own readings',
  stillPossible === roster.length,
  `${stillPossible} of ${roster.length}`,
);

const hints = usefulEvidence(roster, ['uv', 'writing']);
check(
  'the board can say what to look for next',
  hints.length > 0,
  hints.slice(0, 3).join(', '),
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nEvery rule check passed.');
