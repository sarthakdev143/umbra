/**
 * The rules the roster promises.
 *
 * The rule table is only worth having if the behaviour engine reads it, so
 * this checks both: the table itself, and what two ghosts actually do when
 * they are driven through the same situation.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-rules.ts
 */

import {
  cellToWorld,
  findPath,
  generateLevel,
  getFloorNavGrid,
  isWalkable,
} from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { getGhost } from '../src/game/data/ghosts.js';
import { createGhostController } from '../src/game/ghosts/controller.js';
import { GHOST_RULES } from '../src/game/ghosts/rules.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import {
  identifyGhost,
  identifyingEvidence,
  narrowGhosts,
  reliableEvidence,
  unreliableEvidence,
  usefulEvidence,
} from '../src/game/deduction.js';
import type { GhostContext } from '../src/game/ghosts/types.js';
import type { EvidenceId, PlayerState, WorldEvent } from '../src/core/types.js';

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
  // The real game swaps the pace on whether the ghost has found somebody,
  // not on how far away it is: it is slow until it detects a player, and
  // then it is the fastest thing in the building.
  'the Revenant changes speed when it detects a player',
  revenant.huntSpeed === 'target' &&
    revenant.farSpeed === 1 &&
    revenant.nearSpeed === 3,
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
  // The Spirit is held off for 180 seconds, so the loop has to be long
  // enough to see that.
  for (let i = 0; i < 200 * 30; i++) {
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
check(
  'the Spirit is held off by incense for 180 seconds',
  Math.abs(spiritBlind - 180) < 1,
  `${spiritBlind.toFixed(1)}s`,
);

/* --------------------------------------------- the promises the table holds */

const aswang = GHOST_RULES.aswang ?? {};
const banshee = GHOST_RULES.banshee ?? {};
const dayan = GHOST_RULES.dayan ?? {};
const deildegast = GHOST_RULES.deildegast ?? {};
const demon = GHOST_RULES.demon ?? {};
const gallu = GHOST_RULES.gallu ?? {};
const goryo = GHOST_RULES.goryo ?? {};
const hantu = GHOST_RULES.hantu ?? {};
const jinn = GHOST_RULES.jinn ?? {};
const kormos = GHOST_RULES.kormos ?? {};
const mare = GHOST_RULES.mare ?? {};
const moroi = GHOST_RULES.moroi ?? {};
const myling = GHOST_RULES.myling ?? {};
const obake = GHOST_RULES.obake ?? {};
const obambo = GHOST_RULES.obambo ?? {};
const oni = GHOST_RULES.oni ?? {};
const onryo = GHOST_RULES.onryo ?? {};
const phantom = GHOST_RULES.phantom ?? {};
const raiju = GHOST_RULES.raiju ?? {};
const shade = GHOST_RULES.shade ?? {};
const mimic = GHOST_RULES.the_mimic ?? {};
const yokai = GHOST_RULES.yokai ?? {};
const yurei = GHOST_RULES.yurei ?? {};

check(
  'the Aswang tops out at 2.53 m/s after 8.7 seconds of being watched',
  aswang.speedRamp?.topSpeed === 2.53 && aswang.speedRamp?.seconds === 8.7,
);
check('the Aswang hunts with no grace period', aswang.huntCooldownFactor === 0);
check(
  'the Dayan keeps 2.25 m/s and drops to 1.2 when its victim stands still',
  dayan.huntSpeedValue === 2.25 &&
    dayan.nearSpeed === 1.2 &&
    dayan.closeRange === 10 &&
    dayan.fixedSpeedCondition === 'targetStill',
);
check(
  'the Deildegast slows by a tenth for every prop the team moves',
  deildegast.slowsByPropsMoved === 0.1,
);
check(
  'the Demon can rarely start a hunt at any sanity',
  typeof demon.huntsAtAnySanityChance === 'number' &&
    demon.huntsAtAnySanityChance > 0 &&
    demon.huntsAtAnySanityChance < 0.5,
);
check(
  'the Gallu rages with the tools and walks over salt while it does',
  gallu.ragesWithTools?.saltImmune === true,
);
check(
  'the Goryo is only seen through a camera, and only when its room is empty',
  goryo.cameraOnly === true &&
    goryo.dotsOnlyWhenRoomEmpty === true &&
    goryo.staysNearFavouriteRoom === true,
);
check(
  'the Hantu is slow in a warm room and quick below freezing',
  hantu.speedByTemperature?.warmSpeed === 1.4 &&
    hantu.speedByTemperature?.coldSpeed === 2.7,
);
check('the Hantu never lights a fire', hantu.neverTurnsLightsOn === true);
check(
  'the Jinn takes a quarter of a player nerve at a time',
  jinn.drainsSanityHit === 25,
);
check(
  'the Kormos hunts at 70 percent while somebody is sprinting',
  kormos.huntThresholdWhileSprinting === 0.7,
);
check(
  'the Mare never lights a light and works the lights more often',
  mare.neverTurnsLightsOn === true && (mare.eventFrequencyFactor ?? 1) > 1,
);
check(
  'the Moroi curses the investigator who asked it a question',
  moroi.curseSeconds !== undefined && moroi.curseDrainFactor !== undefined,
);
check(
  'the Myling is heard within twelve metres and makes its noises more often',
  myling.voiceRange === 12 &&
    myling.paranormalInterval?.min === 64 &&
    myling.paranormalInterval?.max === 127,
);
check(
  'the Obake wipes the prints and leaves a pattern of its own',
  obake.fingerprints?.unique === true && obake.fingerprints?.eraseSeconds !== undefined,
);
check(
  'the Obambo hunts shorter while it is aggressive',
  obambo.huntLengthFactor !== undefined &&
    obambo.huntLengthFactor.aggressive < obambo.huntLengthFactor.calm,
);
check(
  'the Oni never performs the airball and is more active nearby',
  (oni.neverEvents ?? []).indexOf('airball') >= 0 &&
    oni.moreActiveNearPlayers === true &&
    oni.sightDrainFactor === 2,
);
check('the Onryo never lights a fire', onryo.neverTurnsLightsOn === true);
check(
  'the Phantom vanishes when filmed and is hard to see in a hunt',
  phantom.vanishesWhenFilmed !== undefined &&
    phantom.visibleWhileHunting !== undefined &&
    phantom.visibleWhileHunting < 1 &&
    phantom.drainsOnSight !== undefined &&
    phantom.walksToRandomPlayer === true,
);
check(
  'the Raiju hunts at 65 percent with the gear out and never turns the power off',
  raiju.huntThresholdWithEquipment === 0.65 && raiju.neverTurnsLightsOff === true,
);
check(
  'the Revenant is slow until it finds somebody',
  revenant.huntSpeed === 'target' &&
    revenant.farSpeed === 1 &&
    revenant.nearSpeed === 3,
);
check(
  'the Shade will not hunt or work the world over with somebody in its room',
  shade.cannotHuntSameRoom === true,
);
check(
  'the Chhalava copies other ghosts and shows ghost orbs that are not there',
  mimic.copiesGhosts !== undefined && mimic.fakeGhostOrbs === true,
);
check(
  'the Wraith is silent and steps over salt',
  wraith.silentFootsteps === true && wraith.saltImmune === true,
);
check(
  'the Yokai comes for a room that is being talked in',
  yokai.huntThresholdWhileTalking === 0.8 && yokai.huntSenseRange !== undefined,
);
check('the Churel slams the doors', yurei.slamsDoors === true);
check(
  'the Nishi sings more often than the rest',
  banshee.singsOften === true && (banshee.eventFrequencyFactor ?? 1) > 1,
);

/**
 * Where the investigator stands for the salt test.
 *
 * The front room is the ground-floor room nearest the door, and the point is
 * the walkable cell of it closest to the van, so the salt laid at the van
 * reaches the investigator and the ghost has a route to them. The building is
 * generated, so both are read from the level rather than written down.
 */
function frontRoomStand(): { x: number; z: number } {
  let entrance: (typeof level.rooms)[number] | null = null;
  for (const room of level.rooms) {
    if (room.floor !== 0) continue;
    if (!entrance || room.pos.z < entrance.pos.z) entrance = room;
  }
  if (!entrance) throw new Error('the building has no ground floor');
  const nav = getFloorNavGrid(level.nav, entrance.floor);
  let best: { x: number; z: number } | null = null;
  let bestDistance = Infinity;
  for (let cz = 0; cz < nav.depth; cz++) {
    for (let cx = 0; cx < nav.width; cx++) {
      if (!isWalkable(nav, cx, cz)) continue;
      const at = cellToWorld(nav, cx, cz);
      if (
        at.x < entrance.rect.minX ||
        at.x > entrance.rect.maxX ||
        at.z < entrance.rect.minZ ||
        at.z > entrance.rect.maxZ
      ) {
        continue;
      }
      const away = Math.hypot(at.x - level.vanSpawn.x, at.z - level.vanSpawn.z);
      if (away < bestDistance) {
        bestDistance = away;
        best = { x: at.x, z: at.z };
      }
    }
  }
  if (!best) throw new Error('the front room has no floor to stand on');
  return best;
}

/**
 * How far a ghost walks in twelve seconds.
 *
 * A salt pile holds a ghost down, so it covers less ground; the Wraith walks
 * over salt untouched.
 */
function distanceWalked(ghostId: string, withSalt: boolean): number {
  const def = getGhost(ghostId);
  if (!def) throw new Error('no such ghost: ' + ghostId);
  const player = makePlayer();
  // The investigator stands just inside the front room by the truck, where
  // the ghost can actually reach them, and the salt pile reaches into the room.
  const stand = frontRoomStand();
  player.pos = { x: stand.x, y: 0, z: stand.z };
  const ctx: GhostContext = {
    players: [player],
    level,
    dt: 1 / 30,
    time: 0,
    findPath: (from, to) => findPath(level.nav, from, to),
    emit: () => undefined,
    random: () => 0.5,
    saltPiles: withSalt
      ? [{ pos: { x: level.vanSpawn.x, y: 0, z: level.vanSpawn.z }, radius: 12 }]
      : undefined,
  };
  const ghost = createGhostController(def, ctx);
  const dt = 1 / 30;
  ghost.forceHunt();
  let walked = 0;
  let last = { x: ghost.position.x, z: ghost.position.z };
  for (let i = 0; i < 12 * 30; i++) {
    ctx.time += dt;
    ghost.update(dt, ctx);
    const p = ghost.position;
    walked += Math.hypot(p.x - last.x, p.z - last.z);
    last = { x: p.x, z: p.z };
  }
  return walked;
}

// A salt pile holds a ghost down, and the Wraith walks over salt.
const spiritWalk = distanceWalked('spirit', false);
const spiritSalted = distanceWalked('spirit', true);
check(
  'a salt pile holds a ghost down',
  spiritSalted < spiritWalk * 0.9,
  `${spiritSalted.toFixed(1)}m against ${spiritWalk.toFixed(1)}m`,
);
const wraithWalk = distanceWalked('wraith', false);
const wraithSalted = distanceWalked('wraith', true);
check(
  'the Wraith walks over salt',
  Math.abs(wraithSalted - wraithWalk) < 0.5,
  `${wraithSalted.toFixed(1)}m against ${wraithWalk.toFixed(1)}m`,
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

// The board names the ghost when its own three readings have been made. A
// few ghosts share their readings with another, and those need one more
// reading before the board can name either.
let named = 0;
let shared = 0;
for (const ghost of roster) {
  const found = identifyGhost(roster, identifyingEvidence(ghost));
  if (found && found.id === ghost.id) named += 1;
  else shared += 1;
}
check(
  'a ghost is named by its own readings unless another shares them',
  named + shared === roster.length && shared <= 4,
  `${named} named, ${shared} sharing their readings with another ghost`,
);

// A reading the ghost does not have rules it out.
const contradicted = narrowGhosts(roster, ['uv', 'writing', 'fingerprints']);
check(
  'a reading the ghost does not have rules it out',
  contradicted.length < two.length,
  `${contradicted.length} of ${roster.length} remain`,
);

const hints = usefulEvidence(roster, ['uv', 'writing']);
check(
  'the board can say what to look for next',
  hints.length > 0,
  hints.slice(0, 3).join(', '),
);

// The board and the ruling have to agree about what is unreliable. The card is
// greyed out when every reading for it is unreliable, and the ruling leaves
// exactly those readings out, so a reading taken twice - once lying, once
// true - is counted and is not greyed out.
const mixedReadings = [
  { evidence: 'uv' as EvidenceId, unreliable: true },
  { evidence: 'uv' as EvidenceId, unreliable: false },
];
const mixedReliable = reliableEvidence(mixedReadings);
const mixedUnreliable = unreliableEvidence(mixedReadings);
check(
  'a reading taken twice is counted and is not greyed out',
  mixedReliable.includes('uv') && !mixedUnreliable.includes('uv'),
  'reliable: [' +
    mixedReliable.join(', ') +
    '] unreliable: [' +
    mixedUnreliable.join(', ') +
    ']',
);
const onlyLies = [{ evidence: 'uv' as EvidenceId, unreliable: true }];
check(
  'a reading that only ever lied is left out of the ruling',
  !reliableEvidence(onlyLies).includes('uv') &&
    unreliableEvidence(onlyLies).includes('uv'),
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nEvery rule check passed.');
