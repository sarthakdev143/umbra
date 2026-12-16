/**
 * The ghost layer's own proof.
 *
 * Everything a ghost does differently comes out of two tables: the abilities
 * on the roster and the rules in ./rules.ts. A key that no ghost sets is a
 * promise nobody keeps; a key that nothing reads is a rule that never
 * happens. This checks both against the source itself, and then plays the
 * ghosts the real game gives special treatment:
 *
 *   - the Onryo, which hunts at any sanity once it has put out its third
 *     flame,
 *   - the Yokai, which hunts at 80 percent while its room is being talked in,
 *   - the Thaye, which ages a step at a time,
 *   - the camera, which cannot see every ghost,
 *   - the tier, which changes how the ghost plays,
 *   - the flame, which holds the Onryo off.
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-ghosts.ts
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { Group } from 'three';

import { GHOST_ROSTER, getGhost } from '../src/game/data/ghosts.js';
import {
  GHOST_RULES,
  agedSpeed,
  agedThreshold,
  ageStepsToOldest,
} from '../src/game/ghosts/rules.js';
import {
  createGhostController,
  isVisibleToCamera,
} from '../src/game/ghosts/controller.js';
import { drainSanity } from '../src/game/ghosts/behaviours.js';
import type { GhostContext, GhostController } from '../src/game/ghosts/types.js';
import type { GhostDef, LightInstance, PropInstance } from '../src/game/data/schema.js';
import type { TierProfile } from '../src/game/rules/tier.js';
import type { LevelData, PlacedRoom } from '../src/game/level/types.js';
import type { PlayerId, PlayerState, Vec3, WorldEvent } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/* -------------------------------------------------------------- the sources */

/** Every TypeScript file under a folder, with its source. */
function sourceFiles(
  dir: string,
  into: Map<string, string> = new Map(),
): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, into);
    else if (entry.name.endsWith('.ts')) into.set(path, readFileSync(path, 'utf8'));
  }
  return into;
}

/**
 * The keys of an interface, read out of the source it is written in.
 *
 * The tables are the contract, so the contract is what is checked: the
 * inspector does not carry a list of its own that could drift away from the
 * code it is meant to police.
 */
function interfaceKeys(source: string, name: string): string[] {
  // A comment is blanked out rather than cut away: cutting it would pull
  // the code under it onto the line above, and the keys would go with it.
  const clean = source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(/\/\/.*$/gm, ' ');
  const marker = `interface ${name} {`;
  const start = clean.indexOf(marker);
  if (start < 0) throw new Error(`no interface ${name} in the source`);
  const body = clean.slice(start + marker.length);
  const keys: string[] = [];
  let depth = 1;
  for (const line of body.split('\n')) {
    if (depth === 1) {
      const match = /^([A-Za-z_$][\w$]*)\s*\??\s*:/.exec(line.trim());
      if (match) keys.push(match[1]);
    }
    for (const ch of line) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return keys;
      }
    }
  }
  return keys;
}

/** The ghost layer comes first in the search for a rule that is played. */
function ghostRank(path: string): number {
  return path.replace(/\\/g, '/').includes('/src/game/ghosts/') ? 0 : 1;
}

/**
 * The first place in the sources where a key is read as a property.
 *
 * A key that is only ever written down is a rule that never happens, so the
 * check is that the code reads it, and the output says where.
 */
function whereRead(key: string, files: Map<string, string>): string | null {
  const re = new RegExp(`\\.${key}\\b`);
  const paths = [...files.keys()].sort(
    (a, b) => ghostRank(a) - ghostRank(b) || a.localeCompare(b),
  );
  for (const path of paths) {
    const lines = files.get(path)?.split('\n') ?? [];
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) return `${path.replace(/\\/g, '/')}:${i + 1}`;
    }
  }
  return null;
}

const files = sourceFiles('src');
const schemaSource = files.get(join('src', 'game', 'data', 'schema.ts')) ?? '';
const rulesSource = files.get(join('src', 'game', 'ghosts', 'rules.ts')) ?? '';

/* ----------------------------------------------------------------- the rooms */

/** A room with nothing in it. */
function makeRoom(
  id: string,
  type: string,
  cx: number,
  cz: number,
  half: number,
): PlacedRoom {
  return {
    id,
    type,
    name: type,
    pos: { x: cx, y: 0, z: cz },
    size: { x: half * 2, y: 3, z: half * 2 },
    floor: 0,
    surface: 'wood',
    rect: {
      minX: cx - half,
      maxX: cx + half,
      minZ: cz - half,
      maxZ: cz + half,
    },
    baseY: 0,
    tint: 0,
  };
}

/**
 * A level with one room in it and nothing else.
 *
 * The real maps are far too big to measure anything on: the ghost walks for a
 * minute before it finds anybody. One room keeps the measurement about the
 * rule and not about the floor plan.
 */
function makeLevel(
  rooms: PlacedRoom[],
  lights: LightInstance[] = [],
  props: PropInstance[] = [],
): LevelData {
  return {
    group: new Group(),
    colliders: [],
    nav: {
      cell: 1,
      origin: { x: 0, y: 0, z: 0 },
      width: 1,
      depth: 1,
      walkable: new Uint8Array([1]),
    },
    spawnPoints: [{ x: 0, y: 0, z: 0 }],
    vanSpawn: { x: 0, y: 0, z: 0 },
    props,
    doors: [],
    lights,
    practicals: [],
    rooms,
    bounds: { min: { x: -80, y: 0, z: -80 }, max: { x: 80, y: 3, z: 80 } },
    atmosphere: {
      fogColor: 0x000000,
      fogDensity: 0,
      background: 0x000000,
      ambientIntensity: 0,
      ambientColor: 0x000000,
    },
  };
}

/**
 * A room with a grid of candles in it.
 *
 * The level keeps no light of its own, so nothing here holds off a hunt: this
 * room is for counting the flames the ghost puts out.
 */
function candleRoom(): LevelData {
  const props: PropInstance[] = [];
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      props.push({
        id: `candle-${x}-${z}`,
        kind: 'candles',
        pos: { x: x * 2, y: 0.8, z: z * 2 },
        rotY: 0,
        scale: 1,
        throwable: false,
        movable: false,
        light: { color: 0xffb469, intensity: 0.7, distance: 3.2 },
      });
    }
  }
  return makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)], [], props);
}

/**
 * A room with a grid of lights in it.
 *
 * The same lights are either flames or plain lamp fittings, so the only
 * difference between the two runs is the flag that says which is which.
 * There are more of them than the ghost can blow out before it comes, or the
 * Onryo would clear the room and then hunt in it.
 */
function lampRoom(flame: boolean): LevelData {
  const lights: LightInstance[] = [];
  for (const x of [-3, -1, 1, 3]) {
    for (const z of [-3, -1, 1, 3]) {
      lights.push({
        pos: { x, y: 1.2, z },
        color: 0xffd9a0,
        intensity: 1.2,
        distance: 6,
        flame,
      });
    }
  }
  return makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)], lights);
}

/* ------------------------------------------------------------------- the rig */

function makePlayer(id: string, pos: Vec3, sanity = 100): PlayerState {
  return {
    id,
    pos: { ...pos },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity,
    stamina: 100,
    // The torch is off. A ghost that cannot move in the light would freeze
    // every time the beam caught it.
    flashlightOn: false,
    dead: false,
    carrying: null,
  };
}

interface Rig {
  ctx: GhostContext;
  events: WorldEvent[];
}

function makeRig(
  level: LevelData,
  players: PlayerState[],
  speaking?: ReadonlySet<PlayerId>,
): Rig {
  const events: WorldEvent[] = [];
  const ctx: GhostContext = {
    players,
    level,
    dt: 1 / 30,
    time: 0,
    // The test rooms have no walls to walk around, so the ghost steers
    // straight at whatever it is going after.
    findPath: () => null,
    emit: (event) => {
      events.push(event);
    },
    // A fixed roll, so every measurement comes out the same twice.
    random: () => 0.5,
    speaking,
  };
  return { ctx, events };
}

/** Runs the ghost for a number of seconds. */
function drive(
  ghost: GhostController,
  rig: Rig,
  seconds: number,
  onFrame?: () => void,
): void {
  const dt = rig.ctx.dt;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    rig.ctx.time += dt;
    ghost.update(dt, rig.ctx);
    if (onFrame) onFrame();
  }
}

/** True when the ghost came for somebody. */
function hunted(rig: Rig): boolean {
  return rig.events.some(
    (e) => e.kind === 'ghostEvent' && e.data?.type === 'huntStart',
  );
}

function def(id: string): GhostDef {
  const found = getGhost(id);
  if (!found) throw new Error('no such ghost: ' + id);
  return found;
}

/* --------------------------------------------------------------- the abilities */

console.log("\nThe ghost layer's own proof.");

const abilityKeys = interfaceKeys(schemaSource, 'GhostAbilities');
console.log(`\nability keys checked: ${abilityKeys.join(', ')}`);

for (const key of abilityKeys) {
  const owners = GHOST_ROSTER.filter(
    (ghost) => (ghost.abilities as unknown as Record<string, unknown>)[key] === true,
  );
  check(
    `the ${key} ability belongs to a ghost`,
    owners.length > 0,
    owners.map((ghost) => ghost.id).join(', '),
  );
  const read = whereRead(key, files);
  check(
    `the ${key} ability is read by the code that plays it`,
    read !== null,
    read ?? 'never read',
  );
}

const rosterAbilityKeys = new Set<string>();
for (const ghost of GHOST_ROSTER) {
  for (const key of Object.keys(ghost.abilities)) rosterAbilityKeys.add(key);
}
const unknownAbilities = [...rosterAbilityKeys].filter(
  (key) => !abilityKeys.includes(key),
);
check(
  'the roster sets no ability the schema does not have',
  unknownAbilities.length === 0,
  unknownAbilities.join(', '),
);

/* ------------------------------------------------------------------ the rules */

const ruleKeys = interfaceKeys(rulesSource, 'GhostRule');
console.log(`\nrule keys checked: ${ruleKeys.join(', ')}`);

for (const key of ruleKeys) {
  const read = whereRead(key, files);
  check(`the rule ${key} is read`, read !== null, read ?? 'never read');
}

/* ------------------------------------------------------------------ the Onryo */

console.log('\nThe Onryo: the third flame it puts out.');

const onryoRule = GHOST_RULES.onryo ?? {};
const yokaiRule = GHOST_RULES.yokai ?? {};

check(
  'the Onryo owns the hunt-at-any-sanity rule',
  onryoRule.huntsAtAnySanityAfterFlames === 3,
  `after ${onryoRule.huntsAtAnySanityAfterFlames} flames`,
);
check(
  'the Yokai does not own the hunt-at-any-sanity rule',
  yokaiRule.huntsAtAnySanityAfterFlames === undefined,
);

/** The Onryo, driven until it has put out its third flame. */
function onryoAfterThreeFlames(): {
  count: number;
  threshold: number;
  hunted: boolean;
  spent: number;
} {
  const level = candleRoom();
  const player = makePlayer('p1', { x: 3, y: 0, z: 3 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('onryo'), rig.ctx);
  let blown = 0;
  let count = 0;
  let threshold = -1;
  drive(ghost, rig, 120, () => {
    const now = rig.events.filter((e) => e.kind === 'ghostCandle').length;
    if (now <= blown) return;
    blown = now;
    // The count is read in the frame the flame goes out, before the hunt the
    // count buys has had a chance to start.
    count = ghost.flamesBlown;
    threshold = ghost.huntThreshold;
  });
  return { count, threshold, hunted: hunted(rig), spent: ghost.flamesBlown };
}

const onryo = onryoAfterThreeFlames();
check(
  'the Onryo counts the flames it puts out',
  onryo.count === 3,
  `${onryo.count} flames`,
);
check(
  'the Onryo hunts at any sanity after its third flame',
  onryo.threshold === 1,
  `threshold ${onryo.threshold.toFixed(2)}`,
);
check('the Onryo comes for a team that still has its nerve', onryo.hunted);
check(
  'the count is spent by the hunt it paid for',
  onryo.spent === 0,
  `${onryo.spent} left`,
);

/** The threshold of a ghost whose team has all died. */
function thresholdWithDeadTeam(id: string): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const players = [
    makePlayer('p1', { x: 2, y: 0, z: 2 }),
    makePlayer('p2', { x: -2, y: 0, z: 2 }),
    makePlayer('p3', { x: 0, y: 0, z: -2 }),
  ];
  for (const player of players) player.dead = true;
  const rig = makeRig(level, players);
  const ghost = createGhostController(def(id), rig.ctx);
  drive(ghost, rig, 2);
  return ghost.huntThreshold;
}

check(
  'three deaths do not make the Onryo hunt at any sanity',
  thresholdWithDeadTeam('onryo') === def('onryo').huntSanityThreshold,
  `threshold ${thresholdWithDeadTeam('onryo').toFixed(2)}`,
);
check(
  'three deaths do not make the Yokai hunt at any sanity',
  thresholdWithDeadTeam('yokai') === def('yokai').huntSanityThreshold,
  `threshold ${thresholdWithDeadTeam('yokai').toFixed(2)}`,
);

/** When the Onryo put out its second flame, with so many investigators dead. */
function secondFlameAt(dead: number): number {
  const level = candleRoom();
  const players = [makePlayer('p1', { x: 3, y: 0, z: 3 })];
  for (let i = 1; i < dead; i++) {
    players.push(makePlayer('p' + i, { x: -3, y: 0, z: 3 }));
  }
  for (const player of players.slice(0, dead)) player.dead = true;
  const rig = makeRig(level, players);
  const ghost = createGhostController(def('onryo'), rig.ctx);
  let blown = 0;
  let at = NaN;
  drive(ghost, rig, 60, () => {
    const now = rig.events.filter((e) => e.kind === 'ghostCandle').length;
    if (now <= blown) return;
    blown = now;
    if (now === 2) at = rig.ctx.time;
  });
  return at;
}

const secondFlame = secondFlameAt(0);
const secondFlameAfterDeaths = secondFlameAt(3);
check(
  'the Onryo puts out flames more often once investigators have died',
  secondFlameAfterDeaths < secondFlame - 2,
  `${secondFlameAfterDeaths.toFixed(1)}s against ${secondFlame.toFixed(1)}s`,
);

/* ------------------------------------------------------------------- the Yokai */

console.log('\nThe Yokai: a room that is being talked in.');

/** The Yokai's threshold, with the team talking or silent. */
function yokaiThreshold(talking: boolean, inside: boolean): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer(
    'p1',
    inside ? { x: 2, y: 0, z: 2 } : { x: 30, y: 0, z: 30 },
  );
  const speaking = new Set<PlayerId>();
  if (talking) speaking.add(player.id);
  const rig = makeRig(level, [player], speaking);
  const ghost = createGhostController(def('yokai'), rig.ctx);
  drive(ghost, rig, 1);
  return ghost.huntThreshold;
}

check(
  'the Yokai hunts at 80 percent while its room is being talked in',
  yokaiThreshold(true, true) === 0.8,
  `threshold ${yokaiThreshold(true, true).toFixed(2)}`,
);
check(
  'the Yokai goes back to its own number when the room falls silent',
  yokaiThreshold(false, true) === def('yokai').huntSanityThreshold,
  `threshold ${yokaiThreshold(false, true).toFixed(2)}`,
);
check(
  'the Yokai does not hear a team talking in another room',
  yokaiThreshold(true, false) === def('yokai').huntSanityThreshold,
  `threshold ${yokaiThreshold(true, false).toFixed(2)}`,
);

/* ------------------------------------------------------------------- the Thaye */

console.log('\nThe Thaye: a ghost that ages a step at a time.');

const thayeRule = GHOST_RULES.thaye ?? {};
const oldest = ageStepsToOldest(thayeRule);

check(
  'the Thaye starts at 2.75 m/s',
  agedSpeed(thayeRule, 0) === 2.75,
  `${agedSpeed(thayeRule, 0)} m/s`,
);
check(
  'the Thaye starts hunting at 75 percent sanity',
  agedThreshold(thayeRule, 0) === 0.75,
  `${agedThreshold(thayeRule, 0)}`,
);
check('the Thaye ages ten times', oldest === 10, `${oldest} age steps`);
check(
  'the Thaye ends at 1 m/s',
  agedSpeed(thayeRule, oldest) === 1,
  `${agedSpeed(thayeRule, oldest)} m/s`,
);
check(
  'the Thaye ends at 15 percent sanity',
  agedThreshold(thayeRule, oldest) === 0.15,
  `${agedThreshold(thayeRule, oldest)}`,
);
check(
  'the Thaye does not use the Obambo two-state rule',
  thayeRule.states === undefined && GHOST_RULES.obambo?.states !== undefined,
);

/** The Thaye, driven until it has aged as far as it can. */
function thayeAged(): { threshold: number; speed: number } {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 20)]);
  const player = makePlayer('p1', { x: 25, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('thaye'), rig.ctx);
  // Ten age steps of a minute each.
  drive(ghost, rig, 610);
  const threshold = ghost.huntThreshold;
  // The hunt is measured with the investigator out of reach, so the ghost is
  // still walking when the second is over.
  player.pos = { x: ghost.position.x + 20, y: 0, z: ghost.position.z };
  ghost.setTarget(player.id);
  ghost.forceHunt();
  const from = { x: ghost.position.x, z: ghost.position.z };
  drive(ghost, rig, 1);
  const speed = Math.hypot(ghost.position.x - from.x, ghost.position.z - from.z);
  return { threshold, speed };
}

/** The Thaye's hunt speed before it has aged. */
function thayeYoungSpeed(): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 20)]);
  const player = makePlayer('p1', { x: 25, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('thaye'), rig.ctx);
  ghost.setTarget(player.id);
  ghost.forceHunt();
  const from = { x: ghost.position.x, z: ghost.position.z };
  drive(ghost, rig, 1);
  return Math.hypot(ghost.position.x - from.x, ghost.position.z - from.z);
}

const aged = thayeAged();
check(
  'the Thaye hunts at 15 percent sanity once it has aged out',
  aged.threshold === 0.15,
  `threshold ${aged.threshold.toFixed(2)}`,
);
check(
  'the Thaye hunts at 2.75 m/s while it is young',
  Math.abs(thayeYoungSpeed() - 2.75) < 0.15,
  `${thayeYoungSpeed().toFixed(2)} m/s`,
);
check(
  'the Thaye hunts at 1 m/s once it has aged out',
  Math.abs(aged.speed - 1) < 0.15,
  `${aged.speed.toFixed(2)} m/s`,
);

/* ----------------------------------------------------------------- the camera */

console.log('\nThe camera.');

{
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 2, y: 0, z: 2 });
  const rig = makeRig(level, [player]);
  const phantom = createGhostController(def('phantom'), rig.ctx);
  check(
    'the Phantom can be filmed',
    isVisibleToCamera(phantom) === true,
    'the real game photographs it, and that is its tell',
  );
  phantom.noteFilmed();
  check(
    'the Phantom vanishes when it is filmed',
    phantom.vanishSeconds > 0,
    `${phantom.vanishSeconds.toFixed(1)}s`,
  );
  check(
    'the Phantom stays off the camera while it is gone',
    isVisibleToCamera(phantom) === false,
  );
}

{
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 2, y: 0, z: 2 });
  const rig = makeRig(level, [player]);
  const spirit = createGhostController(def('spirit'), rig.ctx);
  check('an ordinary ghost can be filmed', isVisibleToCamera(spirit) === true);
  spirit.noteFilmed(3);
  check(
    'a ghost that has been filmed drops out of the picture',
    isVisibleToCamera(spirit) === false,
  );
  drive(spirit, rig, 3.2);
  check('a ghost that has been filmed comes back', isVisibleToCamera(spirit) === true);
}

{
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 2, y: 0, z: 2 });
  // The investigator stands with their back to the ghost. The Goryo only
  // moves when nobody is watching it, and a ghost pinned in place cannot
  // come for anybody.
  player.yaw = Math.PI;
  const rig = makeRig(level, [player]);
  const goryo = createGhostController(def('goryo'), rig.ctx);
  drive(goryo, rig, 1);
  check(
    'the Goryo is invisible to the naked eye while it walks',
    goryo.state.visible === false,
    'the camera is the only pair of eyes that finds it',
  );

  // With the camera in hand it resolves: that is the only way to see it.
  rig.ctx.carrying = new Map<PlayerId, string>([['p1', 'camera']]);
  drive(goryo, rig, 0.2);
  check('the Goryo is seen through a camera', goryo.state.visible === true);
  check('the Goryo is seen through a camera', isVisibleToCamera(goryo) === true);

  // And it manifests when it hunts: the real game says so ("it will still
  // manifest normally during ghost events and hunts"), and a ghost that
  // kills you without ever being seen is a bug, not a ghost.
  rig.ctx.carrying = new Map<PlayerId, string>();
  goryo.forceHunt();
  // One frame: the ghost comes for somebody, and the picture is taken while
  // it is coming.
  drive(goryo, rig, 0.05);
  check(
    'the Goryo manifests when it hunts',
    goryo.state.visible === true,
    'mode ' + goryo.state.mode,
  );
}

/* -------------------------------------------------------------------- the tier */

console.log('\nThe tier.');

/** A tier profile with the numbers the checks care about. */
function tierWith(
  eventFrequency: number,
  sanityDrain: number,
  permanentHunt: boolean,
): TierProfile {
  return {
    eventFrequency,
    sanityDrain,
    evidenceMislead: 0,
    itemDecay: 1,
    permanentHunt,
    noMedication: false,
  };
}

/** How long the ghost waits between two ambient events. */
function eventGap(ghost: GhostDef): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const rig = makeRig(level, []);
  const ghostController = createGhostController(ghost, rig.ctx);
  const times: number[] = [];
  drive(ghostController, rig, 60, () => {
    const count = rig.events.filter((e) => e.kind === 'ghostEvent').length;
    if (count > times.length) times.push(rig.ctx.time);
  });
  return times.length >= 2 ? times[1] - times[0] : NaN;
}

/** How much nerve one second of the ghost's company takes. */
function drained(ghost: GhostDef): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 0, y: 0, z: 1 });
  const rig = makeRig(level, [player]);
  drainSanity(ghost, rig.ctx, 1, { x: 0, y: 0, z: 0 }, new Map());
  return 100 - player.sanity;
}

/** Whether the ghost comes for a team that is still comfortable. */
function huntsWhileSane(ghost: GhostDef): boolean {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 25, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghostController = createGhostController(ghost, rig.ctx);
  drive(ghostController, rig, 55);
  return hunted(rig);
}

const plain = def('spirit');
const tiered: GhostDef = {
  ...plain,
  tier: tierWith(1.8, 1.7, false),
};

const plainGap = eventGap(plain);
const tierGap = eventGap(tiered);
check(
  'a higher event frequency shortens the event interval',
  Math.abs(plainGap / tierGap - 1.8) < 0.05,
  `${plainGap.toFixed(1)}s against ${tierGap.toFixed(1)}s`,
);

const plainDrain = drained(plain);
const tierDrain = drained({ ...plain, tier: tierWith(1, 1.7, false) });
check(
  'a higher sanity drain scales the nerve drain',
  Math.abs(tierDrain / plainDrain - 1.7) < 0.05,
  `${plainDrain.toFixed(3)} against ${tierDrain.toFixed(3)} a second`,
);

check(
  'a tier that never stops hunting comes for a sane team',
  huntsWhileSane({ ...plain, tier: tierWith(1, 1, true) }),
);
check('a ghost with no tier waits for its patience', !huntsWhileSane(plain));

check(
  'a ghost with no tier works the world over as often as the base game',
  Math.abs(eventGap(plain) - eventGap({ ...plain, tier: tierWith(1, 1, false) })) <
    0.01,
);
check(
  'a ghost with no tier bleeds the nerve as fast as the base game',
  Math.abs(drained(plain) - drained({ ...plain, tier: tierWith(1, 1, false) })) < 0.001,
);

/* ------------------------------------------------------------------ the flame */

console.log('\nThe flame that holds the Onryo off.');

/** Whether the Onryo comes for a team that has lost its nerve. */
function onryoHunts(flame: boolean): boolean {
  const level = lampRoom(flame);
  const player = makePlayer('p1', { x: 2, y: 0, z: 2 }, 0);
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('onryo'), rig.ctx);
  drive(ghost, rig, 52);
  return hunted(rig);
}

check('a lit flame within 4 m holds the Onryo off', onryoHunts(true) === false);
check(
  'an ordinary lamp fitting does not hold the Onryo off',
  onryoHunts(false) === true,
);

/* ------------------------------------------------------------------- the end */

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery ghost check passed.');
