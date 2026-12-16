/**
 * The objectives: the kinds of contract there are, and the rules that say how
 * each one is finished.
 *
 * A contract the lobby offers has to be finishable, and it has to feel like
 * the thing it says it is. This checks the objective rules against the pool
 * the lobby offers, and it drives the objective system through the whole of a
 * contract: finding the item, carrying it out, and the ghost taking it away.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-objectives.ts
 */

import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import type { PlayerState, Vec3 } from '../src/core/types.js';
import {
  createObjectiveSystem,
  hintRange,
  isPhysicalObjective,
  OBJECTIVE_KINDS,
  OBJECTIVE_RULES,
  objectiveIsOffered,
  objectiveRule,
  objectiveRulesAudit,
  PHYSICAL_OBJECTIVE_KINDS,
} from '../src/game/objectives/index.js';
import type { ObjectiveContext } from '../src/game/objectives/index.js';
import { objectivePool } from '../src/game/match.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

/* ---------------------------------------------------------------- the rules */

console.log('\nTHE RULES');
const lies = objectiveRulesAudit();
check('the objective table cannot lie', lies.length === 0, lies.join('; '));
check(
  'every kind of contract has exactly one rule',
  OBJECTIVE_KINDS.length === OBJECTIVE_RULES.length && OBJECTIVE_KINDS.length > 0,
  OBJECTIVE_KINDS.join(', '),
);
check(
  'every kind has a rule',
  OBJECTIVE_KINDS.every((kind) => Boolean(objectiveRule(kind))),
);
const routes = new Set(
  OBJECTIVE_RULES.map((rule) => rule.route + ':' + (rule.completionEvent ?? rule.kind)),
);
check(
  'no two kinds are finished in the same way',
  routes.size === OBJECTIVE_RULES.length,
  [...routes].join(' | '),
);
check(
  'every kind is offered on at least one tier',
  OBJECTIVE_RULES.every((rule) => rule.tiers.length > 0),
);

console.log('\nTHE POOL');
for (const difficulty of ['easy', 'medium', 'insane', 'challenge'] as const) {
  const pool = [...objectivePool(difficulty)].sort();
  const offered = OBJECTIVE_KINDS.filter((kind) =>
    objectiveIsOffered(kind, difficulty),
  ).sort();
  const missing = pool.filter((kind) => !offered.includes(kind));
  const extra = offered.filter((kind) => !pool.includes(kind));
  check(
    'the ' + difficulty + ' pool and the rules offer the same contracts',
    missing.length === 0 && extra.length === 0,
    missing.length
      ? 'missing: ' + missing.join(', ')
      : extra.length
        ? 'extra: ' + extra.join(', ')
        : pool.join(', '),
  );
}

/* -------------------------------------------------------------- the level */

console.log('\nTHE CONTRACT');
const level = generateLevel(MAP_SPECS[0], 20251216);
const van: Vec3 = level.spawnPoints[0] ?? { x: 0, y: 1, z: 0 };

/** An investigator standing where the caller says. */
function playerAt(pos: Vec3): PlayerState {
  return {
    id: 'p1',
    pos: { x: pos.x, y: pos.y, z: pos.z },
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

/** The context the objective system is driven with. */
function makeContext(overrides: Partial<ObjectiveContext> = {}): ObjectiveContext {
  return {
    level,
    players: [playerAt(van)],
    dt: 1 / 60,
    time: 0,
    vanPos: van,
    ghostPos: null,
    ghostNear: () => false,
    random: () => 0.5,
    emit: () => {},
    ...overrides,
  };
}

for (const kind of PHYSICAL_OBJECTIVE_KINDS) {
  const objectives = createObjectiveSystem();
  const item = objectives.spawn(kind, level, 4242);
  const found = item !== null;
  check(
    'the ' + kind + ' is a thing in the world',
    found,
    found
      ? 'placed at ' + Math.round(item!.pos.x) + ', ' + Math.round(item!.pos.z)
      : 'nothing was placed',
  );
  if (!item) continue;

  const picked = objectives.tryPickup('p1', item.pos);
  // The carrier walks to the truck: the item rides with them.
  const ctx = makeContext({ players: [playerAt(van)] });
  objectives.update(1 / 60, ctx);
  const delivered = objectives.isDelivered(van);
  check(
    'the ' + kind + ' can be found, carried and brought out',
    picked && delivered,
    picked ? (delivered ? 'delivered' : 'not delivered') : 'could not be picked up',
  );
}

for (const kind of OBJECTIVE_KINDS) {
  if (isPhysicalObjective(kind)) continue;
  const objectives = createObjectiveSystem();
  const item = objectives.spawn(kind, level, 4242);
  check('the ' + kind + ' has no prop to find', item === null);
}

console.log('\nTHE GHOST HAS A FAIR CHANCE');
for (const kind of ['bone', 'urn'] as const) {
  const objectives = createObjectiveSystem();
  objectives.spawn(kind, level, 4242);
  objectives.update(1 / 60, makeContext({ ghostNear: () => true }));
  check('the ghost can take the ' + kind + ' away', objectives.destroyed());
}
for (const kind of ['relic', 'escape'] as const) {
  const objectives = createObjectiveSystem();
  objectives.spawn(kind, level, 4242);
  objectives.update(1 / 60, makeContext({ ghostNear: () => true }));
  check('the ghost cannot take the ' + kind + ' away', !objectives.destroyed());
}

console.log('\nTHE OBJECTIVE CALLS');
check(
  'the objective calls from close by at the start of the night',
  hintRange(0) === 5.5,
  hintRange(0) + ' m',
);
check(
  'the objective calls further as the night goes on',
  hintRange(600) > hintRange(0),
  hintRange(0) + ' m at the start against ' + hintRange(600) + ' m after ten minutes',
);
check(
  'the objective never calls further than the building is',
  hintRange(100000) <= 30,
  hintRange(100000) + ' m',
);

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' objective check(s) failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Every objective check passed.');
