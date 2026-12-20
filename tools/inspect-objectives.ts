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
  ITEM_FLOOR_CLEARANCE,
  isPhysicalObjective,
  OBJECTIVE_KINDS,
  OBJECTIVE_RULES,
  objectiveIsOffered,
  objectiveRule,
  objectiveRulesAudit,
  PHYSICAL_OBJECTIVE_KINDS,
} from '../src/game/objectives/index.js';
import type { ObjectiveContext } from '../src/game/objectives/index.js';
import { DESTROYABLE_KINDS } from '../src/game/objectives/system.js';
import {
  animateObjectiveItem,
  type ObjectiveItem,
} from '../src/game/objectives/item.js';
import { createObjectiveMesh } from '../src/game/objectives/meshes.js';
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
  // Order too, not just membership: the pool is the lobby list and the
  // generator's pick order, read straight out of OBJECTIVE_KINDS. A
  // second ordered list drifting from the first would pass the sorted
  // check above and still change both.
  const orderedPool = objectivePool(difficulty);
  const orderedOffered = OBJECTIVE_KINDS.filter((kind) =>
    objectiveIsOffered(kind, difficulty),
  );
  check(
    'the ' + difficulty + ' pool reads out in OBJECTIVE_KINDS order',
    orderedPool.join('|') === orderedOffered.join('|'),
    orderedPool.join(', '),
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

  // A gated kind (the sealed relic) is driven with its threshold witnessed,
  // as a team that has done the evidence work would arrive at it.
  objectives.update(
    1 / 60,
    makeContext({
      readingsCount: objectiveRule(kind).requiresReadings ?? 0,
    }),
  );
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

/* ------------------------------------------------- distinct predicates */

console.log('\nDISTINCT PREDICATES');
// A kind's completion predicate: route + completion event + destroyable-by
// + readings required + tiers. Every pair must differ. (Destroyable-by
// mirrors system.ts: bone and urn by the ghost's linger; the urn also by
// the carrier's sustained sprint.)
const predicateOf = (kind: (typeof OBJECTIVE_KINDS)[number]): string => {
  const rule = objectiveRule(kind);
  const destroyableBy = !DESTROYABLE_KINDS.includes(kind)
    ? 'indestructible'
    : kind === 'urn'
      ? 'ghost-linger+sprint'
      : 'ghost-linger';
  return [
    rule.route,
    rule.completionEvent ?? '-',
    destroyableBy,
    String(rule.requiresReadings ?? 0),
    rule.tiers.join(','),
  ].join('|');
};
const collisions: string[] = [];
for (let i = 0; i < OBJECTIVE_KINDS.length; i++) {
  for (let j = i + 1; j < OBJECTIVE_KINDS.length; j++) {
    const a = OBJECTIVE_KINDS[i]!;
    const b = OBJECTIVE_KINDS[j]!;
    if (predicateOf(a) === predicateOf(b)) collisions.push(a + '=' + b);
  }
}
check(
  'every kind has a distinct completion predicate',
  collisions.length === 0,
  collisions.join(', ') || 'none',
);
check(
  'the relic is the gated kind: two readings break its seal',
  objectiveRule('relic').requiresReadings === 2 &&
    OBJECTIVE_KINDS.every(
      (kind) => kind === 'relic' || !objectiveRule(kind).requiresReadings,
    ),
  'relic requires ' + String(objectiveRule('relic').requiresReadings),
);

console.log('\nTHE SEALED RELIC');
{
  const sealed = createObjectiveSystem();
  const sealedItem = sealed.spawn('relic', level, 4242);
  check('the relic is placed', sealedItem !== null);
  if (sealedItem) {
    sealed.update(1 / 60, makeContext({ readingsCount: 1 }));
    check(
      'the relic refuses a pickup at one reading',
      !sealed.tryPickup('p1', sealed.item!.pos),
    );
    const sealedEyes = sealedItem.mesh.getObjectByName('objective:relic:eyes') as
      { material: { emissiveIntensity: number } } | undefined;
    check(
      'a sealed relic has dim eyes in the world',
      sealedEyes !== undefined &&
        Math.abs(sealedEyes.material.emissiveIntensity - 0.15) < 0.001,
      `emissiveIntensity=${sealedEyes?.material.emissiveIntensity}`,
    );
    sealed.update(1 / 60, makeContext({ readingsCount: 2 }));
    check('the relic opens at two readings', sealed.tryPickup('p1', sealed.item!.pos));
    check(
      'an unsealed relic has bright eyes in the world',
      sealedEyes !== undefined &&
        Math.abs(sealedEyes.material.emissiveIntensity - 0.9) < 0.001,
      `emissiveIntensity=${sealedEyes?.material.emissiveIntensity}`,
    );
  }
}

console.log('\nTHE FRAGILE URN');
{
  // Warning event capture: the rattle must fire before the shatter.
  const warnings: string[] = [];
  const sprintCtx = (sprint: boolean): ObjectiveContext =>
    makeContext({
      players: [{ ...playerAt(van), sprint }],
      emit: (event) => {
        if (event.kind === 'objectiveWarn') warnings.push(event.kind);
      },
    });
  const urn = createObjectiveSystem();
  const urnItem = urn.spawn('urn', level, 4242);
  check('the urn is placed', urnItem !== null);
  if (urnItem) {
    urn.tryPickup('p1', urnItem.pos);
    // Brief sprint burst (1.0 s total across short bursts with a stop
    // between) does not shatter: the consecutive timer resets.
    for (let i = 0; i < 5; i++) urn.update(0.2, sprintCtx(true));
    urn.update(1 / 60, sprintCtx(false));
    for (let i = 0; i < 5; i++) urn.update(0.2, sprintCtx(true));
    check(
      'brief sprint bursts do not shatter the urn (timer resets)',
      !urn.destroyed(),
      'destroyed after bursts: ' + urn.destroyed(),
    );
    check(
      'the urn rattles a warning before it can shatter',
      warnings.length >= 1,
      warnings.length + ' objectiveWarn event(s)',
    );
    // Sustained sprint past the threshold shatters it.
    for (let i = 0; i < 20 && !urn.destroyed(); i++) urn.update(0.2, sprintCtx(true));
    check('sustained sprint shatters the urn', urn.destroyed());
    const urnBody = urnItem.mesh.getObjectByName('objective:urn:body');
    const urnShards = urnItem.mesh.getObjectByName('objective:urn:shards');
    check(
      'a shattered urn hides its body and leaves its shards',
      urnBody?.visible === false && urnShards?.visible === true,
      `body=${urnBody?.visible} shards=${urnShards?.visible}`,
    );
    urn.update(0.2, sprintCtx(false));
    check(
      'the shards stay shattered on later ticks',
      urnBody?.visible === false && urnShards?.visible === true,
    );
  }

  // The bone is untouched by sprinting: only the ghost's linger breaks it.
  const bone = createObjectiveSystem();
  const boneItem = bone.spawn('bone', level, 4242);
  if (boneItem) {
    bone.tryPickup('p1', boneItem.pos);
    for (let i = 0; i < 20; i++) bone.update(0.2, sprintCtx(true));
    check('sustained sprint does not shatter the bone', !bone.destroyed());
  }
}

{
  // The carrier dies: the item drops where they fell instead of riding
  // the corpse — carrierId clears, the drop is announced, and another
  // investigator can pick it up again from the spot.
  const objectives = createObjectiveSystem();
  const item = objectives.spawn('bone', level, 4242)!;
  const dropEvents: string[] = [];
  const ctxWith = (players: PlayerState[]) =>
    makeContext({
      players,
      emit: (e) => {
        dropEvents.push(e.kind);
      },
    });
  objectives.tryPickup('p1', item.pos);
  objectives.update(1 / 60, ctxWith([playerAt(van)]));
  objectives.update(1 / 60, ctxWith([{ ...playerAt(van), dead: true }]));
  const droppedAtDeath = objectives.carrierId === null && !item.carried;
  const rescuer = { ...playerAt(item.pos), id: 'p2' };
  const repicked = objectives.tryPickup('p2', rescuer.pos);
  check(
    'a dead carrier drops the item for the next investigator',
    droppedAtDeath && dropEvents.includes('objectiveDrop') && repicked,
    `carrierId ${objectives.carrierId}, events ${dropEvents.join(',')}, repicked ${repicked}`,
  );
}

{
  // A dropped item rests on the ground where it fell — including
  // dropped outside every room (the van), where it settles to the
  // exterior ground instead of hovering at chest height.
  const objectives = createObjectiveSystem();
  const item = objectives.spawn('bone', level, 4242)!;
  objectives.tryPickup('p1', item.pos);
  objectives.update(1 / 60, makeContext({ players: [playerAt(van)] }));
  const dropped = objectives.drop('p1', van);
  for (let i = 0; i < 3; i++) objectives.update(1 / 60, makeContext());
  const restY = level.bounds.min.y + ITEM_FLOOR_CLEARANCE;
  check(
    'a dropped item rests on the ground where it was dropped',
    dropped && objectives.carrierId === null && Math.abs(item.pos.y - restY) < 0.05,
    `y=${item.pos.y.toFixed(3)} against exterior rest ${restY.toFixed(3)}`,
  );
}

{
  // Host takeover: a fresh replica (the new host's system, item still at
  // its spawn point) adopts the carrier recorded in the published
  // contract. The kind must match — a mismatched adoption is refused —
  // and once adopted there is no second pickup: the item is carried
  // here exactly as it is on the carrier's own machine, delivery and all.
  const original = createObjectiveSystem();
  const carriedItem = original.spawn('bone', level, 4242)!;
  original.tryPickup('p1', carriedItem.pos);
  original.update(1 / 60, makeContext({ players: [playerAt(van)] }));
  const adoptedPos = { ...carriedItem.pos };

  const replica = createObjectiveSystem();
  replica.spawn('bone', level, 4242);
  const wrongKind = replica.restoreCarrier('p1', adoptedPos, 'urn');
  const adopted = replica.restoreCarrier('p1', adoptedPos, 'bone');
  const doublePickup = replica.tryPickup('p2', adoptedPos);
  replica.update(1 / 60, makeContext({ players: [playerAt(van)] }));
  const delivered = replica.isDelivered(van);
  check(
    'a takeover replica adopts the carrier and cannot double-pickup',
    adopted && !wrongKind && !doublePickup && replica.carrierId === 'p1' && delivered,
    `adopted ${adopted}, wrong-kind ${wrongKind}, double pickup ${doublePickup}, delivered ${delivered}`,
  );
}

console.log('\nTHE GHOST HAS A FAIR CHANCE');
for (const kind of ['bone', 'urn'] as const) {
  const objectives = createObjectiveSystem();
  const spawned = objectives.spawn(kind, level, 4242);
  objectives.update(1 / 60, makeContext({ ghostNear: () => true }));
  check('the ghost can take the ' + kind + ' away', objectives.destroyed());
  if (kind === 'bone') {
    check(
      'a ghost-broken bone is hidden whole, with no shard state',
      spawned !== null &&
        spawned.mesh.visible === false &&
        spawned.mesh.getObjectByName('objective:urn:shards') === undefined,
    );
  } else {
    check(
      'a ghost-broken urn leaves its shards like a sprint-shattered one',
      spawned !== null &&
        spawned.mesh.getObjectByName('objective:urn:body')?.visible === false &&
        spawned.mesh.getObjectByName('objective:urn:shards')?.visible === true,
    );
  }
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

/* ------------------------------------------------------------ item visuals */

console.log('\nTHE ITEMS');
{
  // The relic's eyes are the seal made visible: dim while the readings
  // gate holds, bright when it lifts. The drive lives in
  // animateObjectiveItem's optional sealed argument.
  const mesh = createObjectiveMesh('relic');
  const item = {
    id: 'test-relic',
    kind: 'relic',
    pos: { x: 0, y: 0, z: 0 },
    mesh,
    carried: false,
    carrierId: null,
    destroyed: false,
  } as ObjectiveItem;
  const eyes = mesh.getObjectByName('objective:relic:eyes') as
    { material: { emissiveIntensity: number } } | undefined;
  animateObjectiveItem(item, 0, false, 0, true);
  check(
    'a sealed relic has dim eyes',
    eyes !== undefined && Math.abs(eyes.material.emissiveIntensity - 0.15) < 0.001,
    `emissiveIntensity=${eyes?.material.emissiveIntensity}`,
  );
  animateObjectiveItem(item, 0, false, 0, false);
  check(
    'an unsealed relic has bright eyes',
    eyes !== undefined && Math.abs(eyes.material.emissiveIntensity - 0.9) < 0.001,
    `emissiveIntensity=${eyes?.material.emissiveIntensity}`,
  );
}

/* ------------------------------------------------------------ the carry ride */

console.log('\nTHE CARRY RIDE');
{
  // A crouching carrier's pose already drops by the capsule delta; the
  // ride sinks a further avatar-mirrored 0.42 m so the item stays in
  // their hands instead of floating at standing chest height.
  const objectives = createObjectiveSystem();
  const item = objectives.spawn('bone', level, 4242)!;
  const carrierAt = (crouch: boolean) =>
    makeContext({ players: [{ ...playerAt(van), crouch }] });
  objectives.tryPickup('p1', item.pos);
  for (let i = 0; i < 30; i++) objectives.update(1 / 60, carrierAt(false));
  const standingY = item.pos.y;
  for (let i = 0; i < 60; i++) objectives.update(1 / 60, carrierAt(true));
  const crouchedY = item.pos.y;
  check(
    'a crouched carrier lowers the carried item by the avatar sink',
    standingY - crouchedY > 0.35 && standingY - crouchedY < 0.49,
    `${standingY.toFixed(2)} -> ${crouchedY.toFixed(2)}`,
  );
  for (let i = 0; i < 60; i++) objectives.update(1 / 60, carrierAt(false));
  check(
    'standing back up restores the carried height',
    Math.abs(item.pos.y - standingY) < 0.05,
    `${standingY.toFixed(2)} -> ${item.pos.y.toFixed(2)}`,
  );
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' objective check(s) failed:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('Every objective check passed.');
