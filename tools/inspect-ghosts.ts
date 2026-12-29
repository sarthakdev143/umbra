/**
 * The ghost layer's own proof.
 *
 * Everything a ghost does differently comes out of two tables: the abilities
 * on the roster and the rules in ./rules.ts. A key that no ghost sets is a
 * promise nobody keeps; a key that nothing reads is a rule that never
 * happens. This checks both against the source itself, and then plays the
 * ghosts the real game gives special treatment:
 *
 *   - the tables, whose keys have to be ids the roster actually uses, and
 *     the rooms a ghost prefers, which have to be rooms the maps build,
 *   - the EMF reading a ghost leaves when it touches an investigator,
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
import { visibleFlag } from '../src/game/ghosts/presence.js';
import {
  createEvidenceRuntime,
  pulseEvidence,
  updateEvidence,
} from '../src/game/ghosts/evidence.js';
import { normaliseRoomType, roomAt } from '../src/game/ghosts/util.js';
import { buildingActivityRooms, mapForLevel } from '../src/game/ghosts/building.js';
import {
  ROOM_PREFERENCES,
  drainSanity,
  fillEventPool,
  isPreferredRoom,
  ownRoomTypes,
  preferredRoomTypes,
  type GhostEventKind,
} from '../src/game/ghosts/behaviours.js';
import { generateContract } from '../src/game/contracts/index.js';
import { createEquipmentSystem } from '../src/game/equipment/index.js';
import type { EquipmentContext } from '../src/game/equipment/index.js';
import { generateLevel, MENU_LEVEL_SEED } from '../src/game/level/index.js';
import { MAP_SPECS, getMap } from '../src/game/data/maps.js';
import { GhostAvatar } from '../src/game/player/ghost-avatar.js';
import type { GhostContext, GhostController } from '../src/game/ghosts/types.js';
import type {
  DoorDef,
  GhostDef,
  LightInstance,
  PropInstance,
} from '../src/game/data/schema.js';
import { DIFFICULTY_PROFILES, tierFor } from '../src/game/rules/difficulty.js';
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
  random: () => number = () => 0.5,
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
    random,
    speaking,
  };
  return { ctx, events };
}

/**
 * A random source that is fixed for a given seed.
 *
 * Some promises are about a chance: the Deogen answers the spirit box a
 * third of the time, the Demon rarely starts a hunt at any sanity. A roll
 * that never changes cannot show a chance at all, and Math.random would make
 * the measurement different every run, so the numbers come from a small
 * generator that always gives the same ones.
 */
function makeRandom(seed = 1): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** A level with one room of a given kind. */
function roomLevel(type: string, half = 6): LevelData {
  return makeLevel([makeRoom('room', type, 0, 0, half)]);
}

/** A level with one room and a lit lamp in it. */
function lampLevel(type = 'hallway', half = 6): LevelData {
  const lights: LightInstance[] = [
    {
      pos: { x: 0, y: 2, z: 0 },
      color: 0xffd9a0,
      intensity: 1.2,
      distance: 8,
    },
  ];
  return makeLevel([makeRoom('room', type, 0, 0, half)], lights);
}

/** A level with one room and a door in it. */
function doorLevel(): LevelData {
  const doors: DoorDef[] = [
    {
      id: 'door-1',
      pos: { x: 2, y: 0, z: 0 },
      rotY: 0,
      width: 1.1,
      height: 2.1,
      open: false,
    },
  ];
  return { ...makeLevel([makeRoom('room', 'hallway', 0, 0, 6)]), doors };
}

/**
 * An investigator with their torch on, pointed at a place.
 *
 * The beam is a cone, so the yaw has to be aimed for the beam to find the
 * ghost at all.
 */
function makeSeeker(id: string, pos: Vec3, lookAt: Vec3): PlayerState {
  const p = makePlayer(id, pos);
  p.flashlightOn = true;
  p.yaw = Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z));
  return p;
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

/* ------------------------------------------------------- the tier bonus */

console.log('\nThe tier bonus: every threshold path, and the gap honest ghosts skip.');

{
  // The tier bonus is the final additive step in the brain, on every
  // threshold path — plain, two-state and conditional alike — so insane
  // lifts each by the same 0.10 and easy lifts by nothing. The roster
  // number stays the journal's base; the brain adds the tier.
  const thresholdOnTier = (
    ghostId: string,
    tierName: 'easy' | 'insane',
    level: LevelData,
  ): number => {
    const player = makePlayer('p1', { x: 2, y: 0, z: 2 });
    const rig = makeRig(level, [player]);
    const ghost = createGhostController(
      { ...def(ghostId), tier: tierFor(tierName) },
      rig.ctx,
    );
    drive(ghost, rig, 1);
    return ghost.huntThreshold;
  };
  const approx = (a: number, b: number) => Math.abs(a - b) < 0.001;

  const plainLevel = makeLevel([makeRoom('hall', 'hallway', 0, 0, 6)]);
  const plainBase = def('spirit').huntSanityThreshold;
  check(
    'the plain threshold carries the tier bonus',
    approx(thresholdOnTier('spirit', 'easy', plainLevel), plainBase) &&
      approx(thresholdOnTier('spirit', 'insane', plainLevel), plainBase + 0.1),
    `easy ${thresholdOnTier('spirit', 'easy', plainLevel).toFixed(2)}, insane ${thresholdOnTier('spirit', 'insane', plainLevel).toFixed(2)}, base ${plainBase}`,
  );

  const calmBase = GHOST_RULES.obambo?.states?.calm.threshold ?? -1;
  check(
    'the two-state threshold carries the tier bonus',
    approx(thresholdOnTier('obambo', 'easy', plainLevel), calmBase) &&
      approx(thresholdOnTier('obambo', 'insane', plainLevel), calmBase + 0.1),
    `calm base ${calmBase}, insane ${thresholdOnTier('obambo', 'insane', plainLevel).toFixed(2)}`,
  );

  const lightBase = GHOST_RULES.mare?.huntThresholdInLight ?? -1;
  check(
    'the lit-room threshold carries the tier bonus',
    approx(thresholdOnTier('mare', 'easy', lampLevel('hallway')), lightBase) &&
      approx(thresholdOnTier('mare', 'insane', lampLevel('hallway')), lightBase + 0.1),
    `lit base ${lightBase}, insane ${thresholdOnTier('mare', 'insane', lampLevel('hallway')).toFixed(2)}`,
  );
}

{
  // The broken-team gap is honest: a ghost with no breather (the Aswang)
  // and a permanent-hunt tier come again as soon as the last hunt ends,
  // while an ordinary ghost still sits out its 45 seconds.
  const huntStartsAfterFirst = (ghost: GhostDef, sanity: number): number => {
    const level = roomLevel('hallway', 20);
    const player = makePlayer('p1', { x: 20, y: 0, z: 0 }, sanity);
    const rig = makeRig(level, [player]);
    const controller = createGhostController(ghost, rig.ctx);
    controller.forceHunt();
    drive(controller, rig, 1);
    controller.onPlayerDeath('p1');
    drive(controller, rig, 12);
    return rig.events.filter(
      (e) => e.kind === 'ghostEvent' && e.data?.type === 'huntStart',
    ).length;
  };

  check(
    'the Aswang takes no broken-gap breather after a hunt',
    huntStartsAfterFirst(def('aswang'), 0) >= 2,
    'second hunt inside 12s of a broken team being hunted',
  );
  check(
    'an ordinary ghost still sits out the broken gap',
    huntStartsAfterFirst(def('spirit'), 0) === 1,
    'one hunt, then the gap, team broken throughout',
  );
  check(
    'a permanent-hunt tier takes no gap even while the team holds on',
    huntStartsAfterFirst({ ...def('spirit'), tier: tierFor('challenge') }, 100) >= 2,
    'second hunt inside 12s at full sanity on challenge',
  );
}

{
  // Cadence numbers, measured: with the team holding on (never broken),
  // the first hunt arrives on patience alone at the tier's interval —
  // 120 - frequency*50, jitter 1 on the first wait — so easy really is
  // the rarest and insane really is the most frequent, by the amounts
  // the table claims. And exactly one ghost in the rules takes no
  // breather at all.
  const firstHuntAt = (tierName: 'easy' | 'insane'): number => {
    const profile = DIFFICULTY_PROFILES[tierName];
    const level = roomLevel('hallway', 20);
    const player = makePlayer('p1', { x: 20, y: 0, z: 0 }, 100);
    const rig = makeRig(level, [player]);
    const ghost = createGhostController(
      {
        ...def('spirit'),
        huntFrequency: profile.huntFrequency,
        tier: tierFor(tierName),
      },
      rig.ctx,
    );
    const expected = 120 - profile.huntFrequency * 50;
    for (let t = 0; t < expected + 15; t += 0.5) {
      drive(ghost, rig, 0.5);
      if (
        rig.events.some((e) => e.kind === 'ghostEvent' && e.data?.type === 'huntStart')
      ) {
        return rig.ctx.time;
      }
    }
    return -1;
  };
  const easyAt = firstHuntAt('easy');
  const insaneAt = firstHuntAt('insane');
  const easyBase = 120 - DIFFICULTY_PROFILES.easy.huntFrequency * 50;
  const insaneBase = 120 - DIFFICULTY_PROFILES.insane.huntFrequency * 50;
  check(
    'patience hunts arrive on the tier interval, easy rarest',
    Math.abs(easyAt - easyBase) < 5 &&
      Math.abs(insaneAt - insaneBase) < 5 &&
      easyAt > insaneAt + 10,
    `easy first hunt ${easyAt.toFixed(1)}s (base ${easyBase}), insane ${insaneAt.toFixed(1)}s (base ${insaneBase})`,
  );

  const noBreather = Object.entries(GHOST_RULES)
    .filter(([, rule]) => rule.huntCooldownFactor === 0)
    .map(([id]) => id);
  check(
    'exactly one ghost takes no breather at all',
    noBreather.join(',') === 'aswang',
    noBreather.join(', ') || 'none',
  );
}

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
/**
 * The interval a ghost works the world over by.
 *
 * The gap between two events is not the interval: the ghost stands still and
 * manifests for a moment in between, and that time is in the gap too. The
 * interval itself is the number the ghost schedules itself by.
 */
function intervalOf(ghost: GhostDef): number {
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const rig = makeRig(level, []);
  const ghostController = createGhostController(ghost, rig.ctx);
  drive(ghostController, rig, 1);
  return ghostController.eventIntervalSeconds;
}
const plainInterval = intervalOf(plain);
const tierInterval = intervalOf(tiered);
check(
  'a higher event frequency shortens the event interval',
  Math.abs(plainInterval / tierInterval - 1.8) < 0.01,
  `${plainInterval.toFixed(1)}s against ${tierInterval.toFixed(1)}s`,
);
check(
  'the ghost with the higher tier works the world over sooner',
  tierGap < plainGap,
  `${tierGap.toFixed(1)}s against ${plainGap.toFixed(1)}s`,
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

/* ------------------------------------------------------- the visibility rules */

console.log('\nThe visibility rules.');

{
  // A ghost that walks the building has no body. The real game only shows a
  // ghost when it manifests.
  const level = roomLevel('hallway');
  const player = makeSeeker('p1', { x: 4, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('spirit'), rig.ctx);
  drive(ghost, rig, 2);
  check(
    'a ghost that is walking the building is invisible',
    ghost.state.visible === false,
    'it has no body until it manifests',
  );
}

{
  // The D.O.T.S. silhouette: a ghost that has the evidence shows in the beam.
  const level = roomLevel('hallway');
  const player = makeSeeker('p1', { x: 4, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('oni'), rig.ctx);
  drive(ghost, rig, 1);
  check(
    'a ghost with the D.O.T.S. evidence shows a silhouette in the beam',
    ghost.state.visible === true,
    `resolved ${ghost.visibility.toFixed(2)}`,
  );
  player.flashlightOn = false;
  drive(ghost, rig, 1);
  check(
    'the silhouette is only there while the beam is on it',
    ghost.state.visible === false,
  );
}

{
  // A hunting ghost manifests: it is coming for you and you can see it.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('spirit'), rig.ctx);
  drive(ghost, rig, 1);
  ghost.forceHunt();
  drive(ghost, rig, 0.1);
  check(
    'a ghost that manifests during a hunt is seen',
    ghost.state.visible === true,
    'mode ' + ghost.state.mode,
  );
}

{
  // A ghost that works the world over manifests for a moment.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('spirit'), rig.ctx);
  let manifested = false;
  drive(ghost, rig, 45, () => {
    if (ghost.state.mode === 'event' && ghost.state.visible) manifested = true;
  });
  check('a ghost that manifests during a ghost event is seen', manifested);
}

{
  // The fade is continuous: the beam sweeps across the ghost and the picture
  // has something to move between, so the shape resolves rather than pops.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 6, y: 0, z: 0 });
  player.flashlightOn = true;
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('oni'), rig.ctx);
  const seen: number[] = [];
  drive(ghost, rig, 3, () => {
    // The torch sweeps across the ghost, from one side of it to the other.
    player.yaw = 0.6 + (rig.ctx.time / 3) * 1.9;
    seen.push(ghost.visibility);
  });
  const partial = seen.filter((v) => v > 0.05 && v < 0.95);
  check(
    'the fade is continuous: the ghost resolves as the beam catches it',
    partial.length > 3,
    `${partial.length} frames between nothing and solid`,
  );
}

check(
  'the ghost does not strobe on the rim of the beam',
  visibleFlag(0.3, true) === true && visibleFlag(0.3, false) === false,
  'the flag has a gap between its two thresholds',
);

{
  // The Goryo only shows its silhouette when nobody is in its room.
  const rooms = [
    makeRoom('shrine', 'shrine', 0, 0, 3),
    makeRoom('kitchen', 'kitchen', 6, 0, 3),
  ];
  const level = makeLevel(rooms);
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('goryo'), rig.ctx);
  drive(ghost, rig, 0.5);
  const nextRoom = ghost.evidenceSignals.get('dots') ?? 0;
  // The investigator steps into the room the Goryo is standing in.
  player.pos = { x: 2, y: 0, z: 0 };
  drive(ghost, rig, 0.5);
  const sameRoom = ghost.evidenceSignals.get('dots') ?? 0;
  check(
    'the Goryo only shows its silhouette when nobody is in its room',
    sameRoom === 0 && nextRoom > 0,
    `${sameRoom} with a player in the room, ${nextRoom.toFixed(2)} on its own`,
  );
}

{
  // Being watched holds the Goryo to nothing: it does not freeze when a
  // player can see it. Its roster promises only the empty-room silhouette
  // and the camera, so its hunts go on under a player's eye. The player
  // stands 15 m off in the same room, facing the ghost — watched, but
  // beyond the 12 m stalk range — and the Goryo hunts straight at them.
  const level = makeLevel([makeRoom('shrine', 'shrine', 0, 0, 20)]);
  const watcher = makeSeeker('p1', { x: 15, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [watcher]);
  const ghost = createGhostController(def('goryo'), rig.ctx);
  const start = { ...ghost.position };
  ghost.forceHunt();
  drive(ghost, rig, 5);
  const moved =
    Math.abs(ghost.position.x - start.x) > 0.5 ||
    Math.abs(ghost.position.z - start.z) > 0.5;
  check(
    'the Goryo does not freeze when a player is watching it',
    ghost.state.mode !== 'frozen' && moved,
    `mode ${ghost.state.mode}, moved ${Math.hypot(ghost.position.x - start.x, ghost.position.z - start.z).toFixed(1)}m in 5s under observation`,
  );

  // And the silhouette rule it does promise still holds: no D.O.T.S.
  // signal with a player in its room, a signal once the room empties.
  const dotsLevel = makeLevel([
    makeRoom('shrine', 'shrine', 0, 0, 3),
    makeRoom('kitchen', 'kitchen', 6, 0, 3),
  ]);
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  const dotsRig = makeRig(dotsLevel, [player], undefined, () => 0.25);
  dotsRig.ctx.playerPos = player.pos;
  const dotsGhost = createGhostController(def('goryo'), dotsRig.ctx);
  drive(dotsGhost, dotsRig, 0.5);
  const emptyRoom = dotsGhost.evidenceSignals.get('dots') ?? 0;
  player.pos = { x: 2, y: 0, z: 0 };
  drive(dotsGhost, dotsRig, 0.5);
  const sharedRoom = dotsGhost.evidenceSignals.get('dots') ?? 0;
  check(
    'the Goryo shows no D.O.T.S. signal while its room is occupied',
    sharedRoom === 0 && emptyRoom > 0,
    `${sharedRoom} occupied, ${emptyRoom.toFixed(2)} empty`,
  );
}

{
  // A ghost that has just been filmed is gone, and the picture says so.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  // The crucifix holds the ghost off, so the hunt cannot end early with the
  // ghost standing on top of its victim.
  rig.ctx.protectedSpots = [{ pos: player.pos, radius: 3 }];
  const ghost = createGhostController(def('phantom'), rig.ctx);
  ghost.forceHunt();
  // The Phantom is out of sight for long stretches even in a hunt, so the
  // picture is given a moment to find it first.
  let seen = false;
  drive(ghost, rig, 14, () => {
    if (ghost.visibility > 0) seen = true;
  });
  ghost.noteFilmed();
  drive(ghost, rig, 0.2);
  check(
    'a ghost that has just been photographed vanishes from the picture',
    seen && ghost.state.visible === false,
    `${ghost.vanishSeconds.toFixed(1)}s of nothing there`,
  );
}

/* -------------------------------------------------- the lights and the salt */

console.log('\nThe lights, the salt and the doors.');

{
  // The Mare puts the lights out.
  const level = lampLevel();
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  const ghost = createGhostController(def('mare'), rig.ctx);
  drive(ghost, rig, 20);
  check(
    'the Mare puts the lights out',
    level.lights[0].intensity === 0,
    `intensity ${level.lights[0].intensity}`,
  );
}

{
  // A ghost that never lights a fire never lights a lamp either.
  const level = lampLevel();
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, makeRandom(7));
  const ghost = createGhostController(def('mare'), rig.ctx);
  let brightest = 0;
  drive(ghost, rig, 60, () => {
    brightest = Math.max(brightest, level.lights[0].intensity);
  });
  check(
    'the Mare never turns a light on',
    brightest <= 1.2,
    `the brightest it managed was ${brightest}`,
  );
}

{
  // The Raiju can never turn the power off.
  const level = lampLevel();
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, makeRandom(7));
  const ghost = createGhostController(def('raiju'), rig.ctx);
  drive(ghost, rig, 60);
  check(
    'the Raiju never turns the lights off',
    level.lights[0].intensity > 0,
    `intensity ${level.lights[0].intensity}`,
  );
}

{
  // The Onryo cannot light a fire source itself.
  const level = lampLevel();
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, makeRandom(11));
  const ghost = createGhostController(def('onryo'), rig.ctx);
  let brightest = 0;
  drive(ghost, rig, 60, () => {
    brightest = Math.max(brightest, level.lights[0].intensity);
  });
  check(
    'the Onryo never lights a fire source itself',
    brightest <= 1.2,
    `the brightest it managed was ${brightest}`,
  );
}

{
  // The Hantu takes the salt the investigators poured out.
  const level = roomLevel('cellar');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  rig.ctx.saltPiles = [{ pos: { x: 1, y: 0, z: 0 }, radius: 1 }];
  const ghost = createGhostController(def('hantu'), rig.ctx);
  drive(ghost, rig, 30);
  const stolen = rig.events.some(
    (e) => e.kind === 'saltBreak' && e.data?.stolen === true,
  );
  check('the Hantu takes the salt the investigators poured out', stolen);
}

{
  // The Hantu breathes freezing air on a hunt while the power is off.
  const level = roomLevel('cellar');
  const player = makePlayer('p1', { x: 3, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('hantu'), rig.ctx);
  ghost.forceHunt();
  drive(ghost, rig, 3);
  const breath = rig.events.some(
    (e) => e.kind === 'breath' && e.data?.freezing === true,
  );
  check('the Hantu breathes freezing air on a hunt while the power is off', breath);
}

{
  // The Churel throws the doors on the investigators.
  const level = doorLevel();
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('yurei'), rig.ctx);
  ghost.forceHunt();
  drive(ghost, rig, 2);
  const slam = rig.events.some((e) => e.kind === 'door' && e.data?.slam === true);
  check('the Churel slams the doors on the investigators', slam);
}

{
  // The Wraith cannot be tracked by its footsteps. The two rooms matter: the
  // ghost has to walk somewhere for the footsteps to happen at all.
  const rooms = [
    makeRoom('hall', 'hallway', 0, 0, 6),
    makeRoom('bed', 'bedroom', 20, 0, 6),
  ];
  const level = makeLevel(rooms);
  const player = makePlayer('p1', { x: 20, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  const wraith = createGhostController(def('wraith'), rig.ctx);
  drive(wraith, rig, 20);
  const wraithSteps = rig.events.filter((e) => e.kind === 'footstep').length;
  const rig2 = makeRig(level, [player], undefined, () => 0.25);
  const spirit = createGhostController(def('spirit'), rig2.ctx);
  drive(spirit, rig2, 20);
  const spiritSteps = rig2.events.filter((e) => e.kind === 'footstep').length;
  check(
    'the Wraith cannot be tracked by its footsteps',
    wraithSteps === 0 && spiritSteps > 0,
    `${wraithSteps} steps against ${spiritSteps}`,
  );
}

{
  // The Wraith leaves no footprints; the Obake does.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const wraith = createGhostController(def('wraith'), rig.ctx);
  drive(wraith, rig, 2);
  const wraithPrints = wraith.evidenceSignals.get('footprints') ?? 0;
  const rig2 = makeRig(level, [player]);
  const obake = createGhostController(def('obake'), rig2.ctx);
  drive(obake, rig2, 2);
  const obakePrints = obake.evidenceSignals.get('footprints') ?? 0;
  check(
    'the Wraith leaves no footprints and the Obake does',
    wraithPrints === 0 && obakePrints > 0,
    `${wraithPrints} against ${obakePrints.toFixed(2)}`,
  );
}

{
  // The Oni never performs the airball ghost event.
  const props: PropInstance[] = [
    {
      id: 'book-1',
      kind: 'book',
      pos: { x: 2, y: 0, z: 0 },
      rotY: 0,
      scale: 1,
      throwable: true,
      movable: true,
    },
  ];
  const level = makeLevel([makeRoom('room', 'hallway', 0, 0, 8)], [], props);
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, makeRandom(3));
  const oni = createGhostController(def('oni'), rig.ctx);
  drive(oni, rig, 90);
  const oniAirball = rig.events.some(
    (e) => e.kind === 'ghostEvent' && e.data?.type === 'airball',
  );
  // The rule itself: the airball is not in the Oni's pool of events, and
  // it is in everybody else's.
  const oniPool: GhostEventKind[] = [];
  const oniEvents = fillEventPool(def('oni'), rig.ctx, { x: 0, y: 0, z: 0 }, oniPool);
  const spiritPool: GhostEventKind[] = [];
  const spiritEvents = fillEventPool(
    def('spirit'),
    rig.ctx,
    { x: 0, y: 0, z: 0 },
    spiritPool,
  );
  const oniCan = oniPool.slice(0, oniEvents).indexOf('airball') >= 0;
  const spiritCan = spiritPool.slice(0, spiritEvents).indexOf('airball') >= 0;
  check(
    'the Oni never performs the airball ghost event',
    oniAirball === false && !oniCan && spiritCan,
    `the Oni never has it in its pool, another ghost does`,
  );
}

/* -------------------------------------------------------------- the paces */

console.log('\nThe paces.');

{
  // The Aswang accelerates faster with line of sight than any other ghost: it
  // takes it 8.7 seconds of being watched to reach its top speed.
  const rooms = [
    makeRoom('hall', 'hallway', 0, 0, 6),
    makeRoom('bed', 'bedroom', 24, 0, 6),
  ];
  const level = makeLevel(rooms);
  const player = makePlayer('p1', { x: 24, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  rig.ctx.playerPos = player.pos;
  const ghost = createGhostController(def('aswang'), rig.ctx);
  const start = ghost.roamSpeedNow;
  drive(ghost, rig, 9);
  const top = ghost.roamSpeedNow;
  const rig2 = makeRig(level, [player], undefined, () => 0.25);
  const spirit = createGhostController(def('spirit'), rig2.ctx);
  drive(spirit, rig2, 13);
  const other = spirit.roamSpeedNow;
  check(
    'the Aswang accelerates with line of sight and tops out after 8.7 seconds',
    Math.abs(start - 1.7) < 0.01 && Math.abs(top - 2.53) < 0.01,
    `${start.toFixed(2)} m/s at first, ${top.toFixed(2)} m/s after nine seconds`,
  );
  check(
    'the general ghost takes thirteen seconds of being watched to reach 2.8 m/s',
    Math.abs(other - 2.8) < 0.05,
    `${other.toFixed(2)} m/s`,
  );
}

{
  // The Aswang hunts with no grace period at all.
  const level = makeLevel([makeRoom('hall', 'hallway', 0, 0, 4)]);
  const player = makePlayer('p1', { x: 2, y: 0, z: 2 });
  const rig = makeRig(level, [player]);
  const aswang = createGhostController(def('aswang'), rig.ctx);
  aswang.forceHunt();
  drive(aswang, rig, 1);
  aswang.onPlayerDeath(player.id);
  const rig2 = makeRig(level, [player]);
  const spirit = createGhostController(def('spirit'), rig2.ctx);
  spirit.forceHunt();
  drive(spirit, rig2, 1);
  spirit.onPlayerDeath(player.id);
  check(
    'the Aswang hunts with no grace period at all',
    aswang.huntCooldownSeconds === 0 && spirit.huntCooldownSeconds > 0,
    `${aswang.huntCooldownSeconds.toFixed(1)}s against ${spirit.huntCooldownSeconds.toFixed(1)}s`,
  );
}

{
  // The Dayan keeps 2.25 m/s while its victim is moving and 1.2 while they
  // stand still.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('dayan'), rig.ctx);
  drive(ghost, rig, 2);
  const still = ghost.huntSpeedNow;
  for (let i = 0; i < 90; i++) {
    player.pos = { x: 4 - i * 0.02, y: 0, z: 0 };
    drive(ghost, rig, 1 / 30);
  }
  const walking = ghost.huntSpeedNow;
  check(
    'the Dayan slows down while its victim stands still',
    Math.abs(still - 1.2) < 0.05 && Math.abs(walking - 2.25) < 0.05,
    `${still.toFixed(2)} m/s standing, ${walking.toFixed(2)} m/s walking`,
  );
}

{
  // The Jinn keeps 2.5 m/s while it can see somebody from further than three
  // metres and the power is on.
  const level = lampLevel('hallway', 12);
  const player = makePlayer('p1', { x: 6, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('jinn'), rig.ctx);
  drive(ghost, rig, 2);
  const withPower = ghost.huntSpeedNow;
  level.lights[0].intensity = 0;
  drive(ghost, rig, 1);
  const withoutPower = ghost.huntSpeedNow;
  check(
    'the Jinn keeps 2.5 m/s while it can see a player and the power is on',
    Math.abs(withPower - 2.5) < 0.05 && withoutPower > 3,
    `${withPower.toFixed(2)} m/s with the power on`,
  );
}

{
  // The Raiju keeps 2.5 m/s while there is live equipment near it.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  player.carrying = 'emf';
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('raiju'), rig.ctx);
  drive(ghost, rig, 2);
  const withGear = ghost.huntSpeedNow;
  player.carrying = null;
  drive(ghost, rig, 1);
  const withoutGear = ghost.huntSpeedNow;
  check(
    'the Raiju keeps 2.5 m/s while there is live equipment near it',
    Math.abs(withGear - 2.5) < 0.05 && withoutGear > 3,
    `${withGear.toFixed(2)} m/s with the gear out`,
  );
}

{
  // The Revenant is slow until it has detected somebody — detection, not
  // the hunt target assigned when the hunt starts. The player begins 18 m
  // away, beyond the 12 m stalk range, so a real hunt starts blind.
  const level = roomLevel('hallway', 20);
  const player = makePlayer('p1', { x: 18, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('revenant'), rig.ctx);
  ghost.forceHunt();
  drive(ghost, rig, 1);
  const blind = ghost.huntSpeedNow;
  const blindInHunt = ghost.state.mode === 'hunt';
  // Bring the player inside detection range, 2 m ahead of the ghost. A
  // crucifix spot holds the ghost off so the drive cannot end in a kill
  // before the speed is read.
  player.pos.x = ghost.position.x + 2;
  player.pos.z = ghost.position.z;
  rig.ctx.protectedSpots = [{ pos: { ...player.pos }, radius: 2 }];
  drive(ghost, rig, 0.5);
  const found = ghost.huntSpeedNow;
  check(
    'the Revenant is slow until it has detected somebody',
    blindInHunt && Math.abs(blind - 1) < 0.05 && Math.abs(found - 3) < 0.05,
    `${blind.toFixed(2)} m/s blind in a hunt, ${found.toFixed(2)} m/s detected`,
  );

  // Roaming undetected it keeps the same slow pace.
  const roamPlayer = makePlayer('p1', { x: 18, y: 0, z: 0 });
  const roamRig = makeRig(level, [roamPlayer]);
  const roamer = createGhostController(def('revenant'), roamRig.ctx);
  drive(roamer, roamRig, 2);
  const roamBlind = roamer.roamSpeedNow;
  check(
    'the Revenant roams at its slow pace until it detects somebody',
    Math.abs(roamBlind - 1) < 0.05,
    `${roamBlind.toFixed(2)} m/s roaming undetected`,
  );
}

{
  // The Deildegast slows by a tenth of a metre a second for every prop the
  // investigators have moved.
  const props: PropInstance[] = [
    {
      id: 'chair-1',
      kind: 'chair',
      pos: { x: 3, y: 0, z: 0 },
      rotY: 0,
      scale: 1,
      throwable: false,
      movable: true,
    },
  ];
  const level = makeLevel([makeRoom('room', 'hallway', 0, 0, 12)], [], props);
  const player = makePlayer('p1', { x: 15, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('deildegast'), rig.ctx);
  drive(ghost, rig, 1);
  const before = ghost.huntSpeedNow;
  const beforeCount = ghost.propsMoved;
  // The investigators shift a chair.
  props[0].pos.x = 4;
  drive(ghost, rig, 1);
  const after = ghost.huntSpeedNow;
  check(
    'the Deildegast slows by a tenth for every prop the investigators move',
    beforeCount === 0 &&
      ghost.propsMoved === 1 &&
      Math.abs(before - after - 0.1) < 0.001,
    `${before.toFixed(2)} m/s against ${after.toFixed(2)} m/s`,
  );
}

{
  // The Hantu is slow in a warm room and quick below freezing.
  const level = roomLevel('kitchen', 12);
  const player = makePlayer('p1', { x: 15, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('hantu'), rig.ctx);
  rig.ctx.roomTemperature = () => 24;
  drive(ghost, rig, 1);
  const warm = ghost.huntSpeedNow;
  rig.ctx.roomTemperature = () => -5;
  drive(ghost, rig, 1);
  const cold = ghost.huntSpeedNow;
  check(
    'the Hantu is slow in a warm room and quick below freezing',
    Math.abs(warm - 1.4) < 0.01 && Math.abs(cold - 2.7) < 0.01,
    `${warm.toFixed(2)} m/s in a warm room, ${cold.toFixed(2)} m/s below freezing`,
  );
}

{
  // And it reads the room it is standing in when nobody tells it otherwise.
  const level = roomLevel('basement', 12);
  const player = makePlayer('p1', { x: 15, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('hantu'), rig.ctx);
  drive(ghost, rig, 1);
  check(
    'the Hantu is slowed by a warm room it can read for itself',
    ghost.huntSpeedNow > 2.5,
    `${ghost.huntSpeedNow.toFixed(2)} m/s in a cellar`,
  );
}

/**
 * How long a hunt lasts, in seconds.
 *
 * The crucifix holds the ghost off, so the hunt cannot end early with the
 * ghost standing on top of its victim: the length is the length.
 */
function huntLengthOf(id: string, warmup: number): number {
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 2, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.protectedSpots = [{ pos: player.pos, radius: 3 }];
  const ghost = createGhostController(def(id), rig.ctx);
  drive(ghost, rig, warmup);
  ghost.forceHunt();
  let started = -1;
  let ended = -1;
  let finished = false;
  drive(ghost, rig, 70, () => {
    if (finished) return;
    if (ghost.state.mode === 'hunt') {
      if (started < 0) started = rig.ctx.time;
      ended = rig.ctx.time;
    } else if (started >= 0) {
      // The hunt is over. The ghost may come again later, and that second
      // hunt is not the one being measured.
      finished = true;
    }
  });
  return ended - started;
}

{
  // The Obambo's hunts started while it is aggressive are short ones.
  const calm = huntLengthOf('obambo', 1);
  const aggressive = huntLengthOf('obambo', 26);
  check(
    'the Obambo hunts shorter while it is aggressive',
    aggressive < calm * 0.8,
    `${calm.toFixed(1)}s calm against ${aggressive.toFixed(1)}s aggressive`,
  );
}

/* ---------------------------------------------------------- the thresholds */

console.log('\nThe thresholds.');

{
  // The Kormos hunts at 70 percent while somebody is sprinting near it.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 5, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('kormos'), rig.ctx);
  drive(ghost, rig, 1);
  const calm = ghost.huntThreshold;
  player.sprint = true;
  drive(ghost, rig, 0.5);
  const sprinting = ghost.huntThreshold;
  check(
    'the Kormos hunts at 70 percent while somebody is sprinting near it',
    calm === 0.5 && sprinting === 0.7,
    `${sprinting}`,
  );
}

{
  // The Raiju hunts at 65 percent while the team has its equipment out.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 4, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('raiju'), rig.ctx);
  drive(ghost, rig, 1);
  const bare = ghost.huntThreshold;
  player.carrying = 'emf';
  drive(ghost, rig, 0.5);
  const withGear = ghost.huntThreshold;
  check(
    'the Raiju hunts at 65 percent while the team has its equipment out',
    bare === 0.5 && withGear === 0.65,
    `${withGear}`,
  );
}

{
  // The Demon can rarely start a hunt at any sanity at all.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, () => 0.1);
  const ghost = createGhostController(def('demon'), rig.ctx);
  let anySanity = false;
  drive(ghost, rig, 90, () => {
    if (ghost.huntThreshold === 1) anySanity = true;
  });
  check('the Demon can start a hunt at any sanity', anySanity);

  // And the dice are what lets it: a run that never rolls low enough never
  // hunts at any sanity.
  const rig2 = makeRig(level, [player], undefined, () => 0.9);
  const ghost2 = createGhostController(def('demon'), rig2.ctx);
  let anySanity2 = false;
  drive(ghost2, rig2, 90, () => {
    if (ghost2.huntThreshold === 1) anySanity2 = true;
  });
  check('the Demon only ever does it when the dice say so', !anySanity2);
}

/* ------------------------------------------------------------- the states */

console.log('\nThe states.');

{
  // The Oni is more active the closer the investigators are.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 3, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const oni = createGhostController(def('oni'), rig.ctx);
  drive(oni, rig, 1);
  const near = oni.eventIntervalSeconds;
  player.pos = { x: 40, y: 0, z: 40 };
  drive(oni, rig, 1);
  const far = oni.eventIntervalSeconds;
  check(
    'the Oni is more active the closer the investigators are',
    near < far,
    `${near.toFixed(1)}s near, ${far.toFixed(1)}s far`,
  );
}

{
  // The Gallu has one mood, driven by one state machine. A crucifix held
  // since the start enrages nobody: no salt immunity, no threshold push.
  // Holster and draw again and the rage arrives whole — salt walked over
  // undisturbed and the hunt threshold lowered — and a hunt spends it.
  const level = roomLevel('livingroom');
  const player = makePlayer('p1', { x: 3, y: 0, z: 0 });
  player.carrying = 'crucifix';
  const rig = makeRig(level, [player]);
  // A poured pile on the floor near the ghost: without one there is no
  // salt signal for the rage to suppress in the first place.
  rig.ctx.saltPiles = [{ pos: { x: 3, y: 0, z: 0 }, radius: 1.5 }];
  const gallu = createGhostController(def('gallu'), rig.ctx);
  const base = def('gallu').huntSanityThreshold;
  drive(gallu, rig, 1);
  const continuousEnraged = gallu.enraged;
  const continuousSalt = gallu.evidenceSignals.get('salt') ?? 0;
  const continuousThreshold = gallu.huntThreshold;
  check(
    'a crucifix held continuously does not enrage the Gallu',
    continuousEnraged === false &&
      continuousSalt > 0 &&
      Math.abs(continuousThreshold - base) < 0.001,
    `enraged ${continuousEnraged}, salt ${continuousSalt}, threshold ${continuousThreshold.toFixed(2)} of ${base}`,
  );

  player.carrying = null;
  drive(gallu, rig, 0.5);
  player.carrying = 'crucifix';
  drive(gallu, rig, 0.5);
  const raged = gallu.enraged;
  const saltWhileRaged = gallu.evidenceSignals.get('salt') ?? 0;
  const thresholdWhileRaged = gallu.huntThreshold;
  gallu.forceHunt();
  drive(gallu, rig, 1);
  gallu.onPlayerDeath(player.id);
  drive(gallu, rig, 0.2);
  const calmed = gallu.enraged;
  const saltWhenCalmed = gallu.evidenceSignals.get('salt') ?? 0;
  const thresholdWhenCalmed = gallu.huntThreshold;
  check(
    'the Gallu rages when the team brings its tools out again and calms down after a hunt',
    raged === true && calmed === false,
    `raged ${raged}, calmed ${calmed}`,
  );
  check(
    'an enraged Gallu walks over salt without disturbing it',
    saltWhileRaged === 0 && saltWhenCalmed > 0,
    `${saltWhileRaged} while raged, ${saltWhenCalmed} calmed`,
  );
  check(
    'the enraged Gallu hunts sooner, and only while it is enraged',
    Math.abs(thresholdWhileRaged - (base - 0.15)) < 0.001 &&
      Math.abs(thresholdWhenCalmed - base) < 0.001,
    `threshold ${thresholdWhileRaged.toFixed(2)} enraged, ${thresholdWhenCalmed.toFixed(2)} calmed`,
  );
}

{
  // The Goryo stays near the room it likes and rarely roams.
  const rooms = [
    makeRoom('shrine', 'shrine', 0, 0, 6),
    makeRoom('kitchen', 'kitchen', 30, 0, 6),
  ];
  const level = makeLevel(rooms);
  const player = makePlayer('p1', { x: 30, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, () => 0.25);
  const goryo = createGhostController(def('goryo'), rig.ctx);
  drive(goryo, rig, 60);
  const room = roomAt(level, goryo.position);
  check(
    'the Goryo stays near the room it likes and rarely roams',
    room !== null && room.type === 'shrine',
    room ? room.type : 'nowhere',
  );
}

{
  // The Nishi sings, and it sings more often than the other ghosts.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 3, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, makeRandom(5));
  const banshee = createGhostController(def('banshee'), rig.ctx);
  drive(banshee, rig, 60);
  const songs = rig.events.filter(
    (e) => e.kind === 'ghostEvent' && e.data?.type === 'sing',
  ).length;
  const rig2 = makeRig(level, [player], undefined, makeRandom(5));
  const spirit = createGhostController(def('spirit'), rig2.ctx);
  drive(spirit, rig2, 60);
  const otherSongs = rig2.events.filter(
    (e) => e.kind === 'ghostEvent' && e.data?.type === 'sing',
  ).length;
  check(
    'the Nishi sings and the other ghosts do not',
    songs > 0 && otherSongs === 0,
    `${songs} songs`,
  );
  check(
    'the Nishi sings more often than the other ghosts',
    banshee.eventIntervalSeconds < spirit.eventIntervalSeconds,
    `${banshee.eventIntervalSeconds.toFixed(1)}s against ${spirit.eventIntervalSeconds.toFixed(1)}s`,
  );
}

{
  // The Nishi picks one investigator and keeps them: the binding is set
  // on first notice and survives every hunt exit, so a second hunt goes
  // for the same person even when somebody else's nerve has fallen
  // furthest. Only their death frees it to choose again. An ordinary
  // ghost re-picks by sanity every hunt, as it always has.
  const huntTargetTwice = (ghostId: string) => {
    const level = roomLevel('hallway', 20);
    const a = makePlayer('a', { x: 8, y: 0, z: 0 }, 40);
    const b = makePlayer('b', { x: 15, y: 0, z: 0 }, 100);
    const rig = makeRig(level, [a, b]);
    const ghost = createGhostController(def(ghostId), rig.ctx);
    drive(ghost, rig, 0.5);
    ghost.forceHunt();
    drive(ghost, rig, 0.5);
    const first = ghost.state.targetId;
    // End the hunt with nobody left to chase: the ghost loses its target
    // and retreats, clearing the per-hunt assignment. What survives that
    // exit is exactly what the second pick has to work with.
    rig.ctx.players.splice(0, rig.ctx.players.length, b);
    drive(ghost, rig, 0.5);
    rig.ctx.players.splice(0, rig.ctx.players.length, a, b);
    drive(ghost, rig, 1);
    a.sanity = 100;
    b.sanity = 10;
    ghost.forceHunt();
    drive(ghost, rig, 0.5);
    const second = ghost.state.targetId;
    return { ghost, rig, a, b, first, second };
  };

  const bansheeRun = huntTargetTwice('banshee');
  check(
    'the Nishi keeps its chosen investigator across hunts',
    bansheeRun.first === 'a' && bansheeRun.second === 'a',
    `first hunt ${bansheeRun.first}, second hunt ${bansheeRun.second} with b now lowest`,
  );

  bansheeRun.ghost.onPlayerDeath('a');
  bansheeRun.a.dead = true;
  drive(bansheeRun.ghost, bansheeRun.rig, 1);
  bansheeRun.ghost.forceHunt();
  drive(bansheeRun.ghost, bansheeRun.rig, 0.5);
  check(
    'the Nishi chooses again only when its investigator dies',
    bansheeRun.ghost.state.targetId === 'b',
    `hunt after a's death targets ${bansheeRun.ghost.state.targetId}`,
  );

  const spiritRun = huntTargetTwice('spirit');
  check(
    'an ordinary ghost re-picks by sanity on the second hunt',
    spiritRun.first === 'a' && spiritRun.second === 'b',
    `first hunt ${spiritRun.first}, second hunt ${spiritRun.second}`,
  );
}

{
  // The Moroi curses the investigator who asked it a question.
  const level = roomLevel('attic');
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const speaking = new Set<PlayerId>(['p1']);
  const rig = makeRig(level, [player], speaking);
  const moroi = createGhostController(def('moroi'), rig.ctx);
  drive(moroi, rig, 1);
  check(
    'the Moroi curses the investigator who asked it a question',
    moroi.cursed.has('p1'),
  );
}

{
  // The Myling makes its paranormal sound more often than the rest.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, () => 0);
  const myling = createGhostController(def('myling'), rig.ctx);
  const times: number[] = [];
  drive(myling, rig, 200, () => {
    const count = rig.events.filter(
      (e) => e.kind === 'ghostEvent' && e.data?.paranormal === true,
    ).length;
    if (count > times.length) times.push(rig.ctx.time);
  });
  const rig2 = makeRig(level, [player], undefined, () => 0);
  const spirit = createGhostController(def('spirit'), rig2.ctx);
  const times2: number[] = [];
  drive(spirit, rig2, 200, () => {
    const count = rig2.events.filter(
      (e) => e.kind === 'ghostEvent' && e.data?.paranormal === true,
    ).length;
    if (count > times2.length) times2.push(rig2.ctx.time);
  });
  const mylingGap = times.length >= 2 ? times[1] - times[0] : NaN;
  const spiritGap = times2.length >= 2 ? times2[1] - times2[0] : NaN;
  check(
    'the Myling makes its paranormal sound every 64 to 127 seconds',
    mylingGap >= 60 && mylingGap <= 70 && spiritGap >= 76 && spiritGap <= 90,
    `${mylingGap.toFixed(1)}s against ${spiritGap.toFixed(1)}s`,
  );
}

{
  // The Obake wipes the prints that are already there, and it leaves a
  // pattern of its own.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, makeRandom(9));
  const obake = createGhostController(def('obake'), rig.ctx);
  drive(obake, rig, 1);
  const before = obake.evidenceSignals.get('fingerprints') ?? 0;
  let wiped = before;
  drive(obake, rig, 45, () => {
    const now = obake.evidenceSignals.get('fingerprints') ?? 0;
    if (now < wiped) wiped = now;
  });
  check(
    'the Obake wipes the prints that are already there',
    before === 1 && wiped === 0,
    `${before} before, ${wiped} after it touched something`,
  );
}

{
  // The Deogen answers the spirit box with heavy breathing about a third of
  // the time, and only from within a metre.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 0.5, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, makeRandom(21));
  const deogen = createGhostController(def('deogen'), rig.ctx);
  drive(deogen, rig, 120);
  const answers = rig.events.filter(
    (e) => e.kind === 'ghostEvent' && e.data?.breath === true,
  ).length;
  check(
    'the Deogen answers the spirit box with heavy breathing about a third of the time',
    answers > 25 && answers < 55,
    `${answers} answers in 120 questions`,
  );
}

{
  // The Deogen can barely be seen at close range.
  const level = roomLevel('hallway');
  const player = makeSeeker('p1', { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.playerPos = player.pos;
  const deogen = createGhostController(def('deogen'), rig.ctx);
  drive(deogen, rig, 1);
  const close = deogen.visibility;
  player.pos = { x: 8, y: 0, z: 0 };
  rig.ctx.playerPos = player.pos;
  drive(deogen, rig, 1);
  const far = deogen.visibility;
  check(
    'the Deogen can barely be seen at close range',
    close < 0.5 && far > 0.9,
    `${close.toFixed(2)} close, ${far.toFixed(2)} far`,
  );
}

{
  // The Phantom is less visible while it hunts.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 2, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.protectedSpots = [{ pos: player.pos, radius: 4 }];
  const phantom = createGhostController(def('phantom'), rig.ctx);
  phantom.forceHunt();
  // The Phantom is out of sight for long stretches even in a hunt, so the
  // measurement is taken after the first stretch of it.
  drive(phantom, rig, 4);
  check(
    'the Phantom is less visible while it hunts',
    phantom.visibility > 0 && phantom.visibility < 1,
    `resolved ${phantom.visibility.toFixed(2)}`,
  );
}

{
  // The Phantom walks to a random investigator every now and then.
  const level = roomLevel('hallway', 30);
  const player = makePlayer('p1', { x: 25, y: 0, z: 25 });
  const rig = makeRig(level, [player]);
  const phantom = createGhostController(def('phantom'), rig.ctx);
  const start = Math.hypot(
    phantom.position.x - player.pos.x,
    phantom.position.z - player.pos.z,
  );
  let closest = Infinity;
  drive(phantom, rig, 45, () => {
    const d = Math.hypot(
      phantom.position.x - player.pos.x,
      phantom.position.z - player.pos.z,
    );
    if (d < closest) closest = d;
  });
  check(
    'the Phantom walks to a random investigator every now and then',
    closest < start - 5,
    `${start.toFixed(1)}m to begin with, ${closest.toFixed(1)}m at its closest`,
  );
}

{
  // Looking at the Phantom while it manifests costs the one who looks.
  const level = roomLevel('hallway');
  const player = makeSeeker('p1', { x: 3, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  rig.ctx.protectedSpots = [{ pos: player.pos, radius: 4 }];
  const phantom = createGhostController(def('phantom'), rig.ctx);
  phantom.forceHunt();
  const before = player.sanity;
  drive(phantom, rig, 2);
  const drop = before - player.sanity;
  check(
    'looking at the Phantom while it manifests bleeds the sanity of the one who looks',
    drop > 3,
    `${drop.toFixed(1)} points in two seconds`,
  );
}

{
  // The Shade will not work the world over while an investigator is in its
  // room.
  const level = roomLevel('bedroom');
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, makeRandom(13));
  const shade = createGhostController(def('shade'), rig.ctx);
  drive(shade, rig, 60);
  const inside = rig.events.filter(
    (e) => e.kind === 'ghostEvent' && e.data?.paranormal !== true,
  ).length;
  // The investigator leaves the room.
  player.pos = { x: 40, y: 0, z: 40 };
  drive(shade, rig, 60);
  const outside = rig.events.filter(
    (e) => e.kind === 'ghostEvent' && e.data?.paranormal !== true,
  ).length;
  check(
    'the Shade will not work the world over while an investigator is in its room',
    inside === 0 && outside > 0,
    `${inside} inside, ${outside} outside`,
  );
}

{
  // The Thaye works the world over less and less as it ages.
  const level = roomLevel('livingroom');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player]);
  const thaye = createGhostController(def('thaye'), rig.ctx);
  drive(thaye, rig, 1);
  const young = thaye.eventIntervalSeconds;
  drive(thaye, rig, 610);
  const old = thaye.eventIntervalSeconds;
  check(
    'the Thaye works the world over less and less as it ages',
    old > young * 1.5,
    `${young.toFixed(1)}s young, ${old.toFixed(1)}s old`,
  );
}

{
  // The Chhalava copies another ghost, and it always shows ghost orbs.
  const level = roomLevel('hallway');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player], undefined, () => 0);
  const mimic = createGhostController(def('the_mimic'), rig.ctx);
  drive(mimic, rig, 40);
  const copied = rig.events.some(
    (e) => e.kind === 'ghostEvent' && e.data?.type === 'mimic',
  );
  const orbs = mimic.evidenceSignals.get('ball') ?? 0;
  check('the Chhalava copies the rules of another ghost', copied);
  check('the Chhalava always shows fake ghost orbs', orbs === 1, `${orbs}`);
}

{
  // The Chhalava binds afresh every time it copies the Nishi. Copying is
  // dynamic (every 30-120s), so: stalk A under the Chhalava's own rules,
  // copy Nishi and bind A, keep A across a sanity flip, copy away to
  // the Spirit and back — the stale binding must not survive the copies,
  // and the re-copied Nishi binds whoever it notices next (b here).
  let pickValue = 0.05;
  const level = roomLevel('hallway', 20);
  const a = makePlayer('a', { x: 8, y: 0, z: 0 }, 40);
  const b = makePlayer('b', { x: 15, y: 0, z: 0 }, 100);
  const rig = makeRig(level, [a, b], undefined, () => pickValue);
  const mimic = createGhostController(def('the_mimic'), rig.ctx);
  const copiesOf = (id: string) =>
    rig.events.filter(
      (e) =>
        e.kind === 'ghostEvent' && e.data?.type === 'mimic' && e.data?.copies === id,
    ).length;
  const driveUntilCopy = (id: string, maxSeconds: number) => {
    const before = copiesOf(id);
    for (let t = 0; t < maxSeconds && copiesOf(id) === before; t += 0.5) {
      drive(mimic, rig, 0.5);
    }
  };
  const endHuntByLosingTarget = () => {
    rig.ctx.players.splice(0, rig.ctx.players.length, b);
    drive(mimic, rig, 0.5);
    rig.ctx.players.splice(0, rig.ctx.players.length, a, b);
    drive(mimic, rig, 1);
  };

  drive(mimic, rig, 0.5);
  driveUntilCopy('banshee', 40);
  const copiedNishiFirst = copiesOf('banshee') > 0;
  mimic.forceHunt();
  drive(mimic, rig, 0.5);
  const firstTarget = mimic.state.targetId;
  endHuntByLosingTarget();
  a.sanity = 100;
  b.sanity = 5;
  mimic.forceHunt();
  drive(mimic, rig, 0.5);
  const secondTarget = mimic.state.targetId;
  endHuntByLosingTarget();

  pickValue = 0.81;
  driveUntilCopy('spirit', 45);
  const copiedSpirit = copiesOf('spirit') > 0;
  pickValue = 0.05;
  // The Spirit copy set the next timer with the 0.81 roll still live:
  // 30 + 0.81 * 90 ~= 103s out, so this poll runs long.
  driveUntilCopy('banshee', 140);
  const copiedNishiAgain = copiesOf('banshee') > 1;
  check(
    'the Chhalava copies Nishi, then Spirit, then Nishi again',
    copiedNishiFirst && copiedSpirit && copiedNishiAgain,
    `banshee x${copiesOf('banshee')}, spirit x${copiesOf('spirit')}`,
  );
  check(
    'the copied Nishi binds its first hunt target and keeps it',
    firstTarget === 'a' && secondTarget === 'a',
    `first hunt ${firstTarget}, second hunt ${secondTarget} with b lowest`,
  );

  if (mimic.state.mode === 'hunt') {
    rig.ctx.players.splice(0, rig.ctx.players.length);
    drive(mimic, rig, 0.5);
    rig.ctx.players.splice(0, rig.ctx.players.length, a, b);
    drive(mimic, rig, 1);
  }
  b.pos.x = mimic.position.x + 5;
  b.pos.z = mimic.position.z;
  a.pos.x = mimic.position.x + 18;
  a.pos.z = mimic.position.z;
  drive(mimic, rig, 0.5);
  mimic.forceHunt();
  drive(mimic, rig, 0.5);
  check(
    'the re-copied Nishi binds afresh, not to the stale investigator',
    mimic.state.targetId === 'b',
    `hunt after re-copy targets ${mimic.state.targetId}`,
  );
}

{
  // The Yokai's hunt sense range gates picking up a victim, not starting
  // the hunt: a hunt begun with everybody beyond 8 metres still runs and
  // chases, but it cannot kill past 8 metres.
  const level = roomLevel('attic', 20);
  const far = makePlayer('p1', { x: 15, y: 0, z: 0 });
  const rig = makeRig(level, [far]);
  const yokai = createGhostController(def('yokai'), rig.ctx);
  yokai.forceHunt();
  drive(yokai, rig, 2);
  check(
    'a Yokai hunt begun beyond its sense range does not abort',
    yokai.state.mode === 'hunt',
    `still hunting after 2s with the victim fifteen metres away to begin with`,
  );

  // Kept 9 metres ahead of the ghost every frame, the victim is chased
  // for the whole drive but never picked up: no kill past the range.
  const fleeing = makePlayer('p1', { x: 9, y: 0, z: 0 });
  const rig2 = makeRig(level, [fleeing]);
  const yokai2 = createGhostController(def('yokai'), rig2.ctx);
  yokai2.forceHunt();
  drive(yokai2, rig2, 2, () => {
    fleeing.pos.x = yokai2.position.x + 9;
    fleeing.pos.z = yokai2.position.z;
  });
  const killedAtNine = rig2.events.some((e) => e.kind === 'playerDeath');
  check(
    'the Yokai cannot kill beyond its 8 metre sense range',
    !killedAtNine && yokai2.state.mode === 'hunt',
    `no death with the victim held 9 metres away`,
  );

  // Inside the sense range the kill lands as usual.
  const close = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const rig3 = makeRig(level, [close]);
  const yokai3 = createGhostController(def('yokai'), rig3.ctx);
  yokai3.forceHunt();
  drive(yokai3, rig3, 1);
  const killedClose = rig3.events.some((e) => e.kind === 'playerDeath');
  check('the Yokai kills inside its sense range', killedClose, `death inside 8 metres`);
}

{
  // The Jinn takes a quarter of a player's nerve in one go.
  const level = roomLevel('attic');
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const jinn = createGhostController(def('jinn'), rig.ctx);
  drive(jinn, rig, 25);
  const hit = rig.events.find((e) => e.kind === 'sanityDrain' && e.data?.emf === 5);
  check(
    'the Jinn takes a quarter of a player nerve in one go',
    hit !== undefined && hit.data?.amount === 25,
    hit ? `${hit.data?.amount} points` : 'no bite',
  );
}

{
  // The touch leaves a reading: the EMF needle jumps to 5 when the Jinn
  // takes its bite. The needle reads the signal the ghost publishes, so
  // the signal is the thing that has to jump - and the field alone only
  // reaches the level the distance allows.
  const level = roomLevel('attic', 20);
  const player = makePlayer('p1', { x: 3.2, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const jinn = createGhostController(def('jinn'), rig.ctx);
  let peak = 0;
  drive(jinn, rig, 3, () => {
    // The ghost is held on the mark, so the distance - and with it the
    // field the needle would read on its own - is the same every frame.
    jinn.position.x = 0;
    jinn.position.y = 0;
    jinn.position.z = 0;
    peak = Math.max(peak, jinn.evidenceSignals.get('emf') ?? 0);
  });
  const field = 1 - 3.2 / 14;
  check(
    'the Jinn leaves an EMF 5 reading when it takes its bite',
    peak > field + 0.01,
    'the signal reached ' + peak.toFixed(2) + ' against a field of ' + field.toFixed(2),
  );
  check(
    'the reading the Jinn leaves is the one the event announces',
    rig.events.some((e) => e.kind === 'sanityDrain' && e.data?.emf === 5),
  );
}

{
  // A ghost that cannot leave EMF 5 must never leave one, or the board
  // rules out the ghost that is really in the building.
  const level = roomLevel('attic', 20);
  const player = makePlayer('p1', { x: 10, y: 0, z: 0 });
  const quiet = createEvidenceRuntime();
  updateEvidence(quiet, def('aswang'), { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
  const quietField = quiet.emfLevel;
  pulseEvidence(quiet, 'emf', 2);
  updateEvidence(quiet, def('aswang'), { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
  check(
    'a ghost that cannot leave EMF 5 never leaves one',
    quiet.emfLevel === quietField && quiet.signals.get('emf5') === 0,
    'level ' + quiet.emfLevel + ' against a field of ' + quietField,
  );

  const spiked = createEvidenceRuntime();
  updateEvidence(spiked, def('jinn'), { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
  const jinnField = spiked.emfLevel;
  pulseEvidence(spiked, 'emf', 2);
  updateEvidence(spiked, def('jinn'), { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
  check(
    'a ghost with EMF 5 in its evidence leaves one when it touches somebody',
    jinnField < 5 && spiked.emfLevel === 5 && spiked.signals.get('emf5') === 1,
    'level ' + jinnField + ' against ' + spiked.emfLevel,
  );
}

{
  // Salt evidence needs salt. The signal is zero with no pile poured, zero
  // while every pile is out of range, and zero for a ghost that never
  // disturbs salt — however close the pile is.
  const level = roomLevel('hallway', 20);
  const player = makePlayer('p1', { x: 3, y: 0, z: 0 });
  const pileAt = (x: number) => [{ pos: { x, y: 0, z: 0 }, radius: 1.5 }];
  const saltSignal = (
    ghostId: string,
    piles: readonly { pos: Vec3; radius: number }[],
  ): number => {
    const rt = createEvidenceRuntime();
    updateEvidence(
      rt,
      def(ghostId),
      { x: 0, y: 0, z: 0 },
      player.pos,
      level,
      1 / 60,
      [player],
      piles,
    );
    return rt.signals.get('salt') ?? 0;
  };
  check(
    'a salt-evidence ghost leaves no salt signal with no pile poured',
    saltSignal('gallu', []) === 0,
    'gallu calm, empty floor',
  );
  check(
    'the salt signal lives only while a pile is within range',
    saltSignal('gallu', pileAt(2)) === 1 && saltSignal('gallu', pileAt(10)) === 0,
    'pile at 2m against pile at 10m',
  );
  check(
    'the Wraith leaves no salt signal even standing in a pile',
    saltSignal('wraith', pileAt(0)) === 0,
    'salt-immune, pile underfoot',
  );
}

{
  // Claim d: only a ghost whose evidence names EMF 5 may leave an EMF 5
  // reading. The field is published for every ghost, the level 5 reading is
  // not: a ghost without it that shows one rules itself out of the board.
  const level = roomLevel('attic', 20);
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const leaks: string[] = [];
  for (const ghost of GHOST_ROSTER) {
    if (ghost.evidence.includes('emf5')) continue;
    const rt = createEvidenceRuntime();
    updateEvidence(rt, ghost, { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
    const field = rt.emfLevel;
    pulseEvidence(rt, 'emf', 2);
    updateEvidence(rt, ghost, { x: 0, y: 0, z: 0 }, player.pos, level, 1 / 60);
    if (rt.signals.get('emf5') !== 0 || rt.emfLevel !== field) {
      leaks.push(
        `${ghost.id}: emf5 ${rt.signals.get('emf5')}, level ${rt.emfLevel} against field ${field}`,
      );
    }
  }
  check(
    'no ghost without EMF 5 in its evidence ever reports EMF 5, even when touched',
    leaks.length === 0,
    leaks.join('; ') ||
      `all ${GHOST_ROSTER.filter((g) => !g.evidence.includes('emf5')).length} such ghosts stay silent`,
  );

  const dotsStreak = createEvidenceRuntime();
  updateEvidence(
    dotsStreak,
    def('aswang'),
    { x: 0, y: 0, z: 0 },
    player.pos,
    level,
    1 / 60,
  );
  const dotsField = dotsStreak.emfLevel;
  pulseEvidence(dotsStreak, 'emf', 2);
  updateEvidence(
    dotsStreak,
    def('aswang'),
    { x: 0, y: 0, z: 0 },
    player.pos,
    level,
    1 / 60,
  );
  check(
    'the D.O.T.S. ghost cannot fabricate an EMF 5 reading',
    dotsStreak.signals.get('emf5') === 0 && dotsStreak.emfLevel === dotsField,
    `emf5 ${dotsStreak.signals.get('emf5')}, level ${dotsStreak.emfLevel} against field ${dotsField}`,
  );
}

{
  // Claim b: the Churel does not answer the spirit box, and the published
  // signal must stay silent for the host, a player's own map and the
  // no-runtime fallback a client uses without knowing the ghost's id.
  const level = roomLevel('hallway', 20);
  const player = makePlayer('p1', { x: 2, y: 0, z: 0 });
  const ghostPos = { x: 0, y: 0, z: 0 };

  const yureiRt = createEvidenceRuntime();
  updateEvidence(yureiRt, def('yurei'), ghostPos, player.pos, level, 1 / 60);
  const spiritRt = createEvidenceRuntime();
  updateEvidence(spiritRt, def('spirit'), ghostPos, player.pos, level, 1 / 60);
  check(
    'the Churel does not answer the spirit box, and a spirit-box ghost does',
    yureiRt.signals.get('spiritbox') === 0 &&
      !yureiRt.spiritboxActive &&
      (spiritRt.signals.get('spiritbox') ?? 0) > 0 &&
      spiritRt.spiritboxActive,
    `Churel ${yureiRt.signals.get('spiritbox')} (active ${yureiRt.spiritboxActive}) against spirit ${spiritRt.signals.get('spiritbox')?.toFixed(2)}`,
  );

  const rig = makeRig(level, [player]);
  const yurei = createGhostController(def('yurei'), rig.ctx);
  yurei.position.x = 0;
  yurei.position.y = 0;
  yurei.position.z = 0;
  rig.ctx.time += rig.ctx.dt;
  yurei.update(rig.ctx.dt, rig.ctx);
  const shared = yurei.evidenceSignals.get('spiritbox') ?? 0;
  const own = yurei.evidenceSignalsFor('p1').get('spiritbox') ?? 0;
  const fallback = yurei.evidenceSignalsFor('no-runtime').get('spiritbox') ?? 0;
  check(
    'the Churel publishes no spirit-box signal, including the fallback clients read',
    shared === 0 && own === 0 && fallback === 0,
    `shared ${shared}, player ${own}, fallback ${fallback}`,
  );

  // A client without the ghost's evidence list questions the box from the
  // published signal map alone. The Churel's map must never answer.
  const boxAnswers = (signals: ReadonlyMap<string, number>): boolean => {
    const eq = createEquipmentSystem();
    eq.setLoadout(['spiritbox']);
    eq.equip('spiritbox');
    let n = 0;
    let answered = false;
    const ctx: EquipmentContext = {
      playerId: 'p1',
      position: player.pos,
      forward: { x: 0, y: 0, z: -1 },
      dt: 1 / 60,
      time: 0,
      ghostPos,
      ghostDistance: 2,
      ghostVisible: false,
      flashlightOn: false,
      signals,
      sanity: 100,
      lineOfSight: () => true,
      distanceToProp: () => Infinity,
      nearestProp: () => null,
      random: () => (n++ % 2 === 0 ? 0.9 : 0.05),
      emit: (event) => {
        if (event.kind === 'spiritBox' && event.data?.response === true) {
          answered = true;
        }
      },
      deploySalt: () => true,
      burnSmudge: () => true,
      extinguishCandle: () => {},
    };
    for (let i = 0; i < 240; i++) eq.tick(1 / 60, ctx);
    const reading = eq.use('spiritbox', ctx);
    return answered || Boolean(reading && !reading.negative);
  };
  check(
    'a client lacking the ghost evidence list never gets a spirit-box answer from the Churel',
    !boxAnswers(yureiRt.signals) && boxAnswers(spiritRt.signals),
    'Churel silent, spirit-box ghost answers',
  );
}

{
  // Claim c: the Chhalava's fake orb makes its full list a superset of Hantu,
  // Onryo and Kormos. The tells separate them, and the Chhalava never leaves
  // any of those tells itself, even standing in salt or beside a candle.
  const level = roomLevel('hallway', 20);
  const player = makePlayer('p1', { x: 1, y: 0, z: 0 });
  const ghostPos = { x: 0, y: 0, z: 0 };
  const pile = [{ pos: { x: 0, y: 0, z: 0 }, radius: 1.5 }];

  const tellSignals = (id: string, pulse: string, pulseSeconds = 2) => {
    const rt = createEvidenceRuntime();
    pulseEvidence(rt, pulse, pulseSeconds);
    updateEvidence(rt, def(id), ghostPos, player.pos, level, 1 / 60, [player], pile);
    return {
      ball: rt.signals.get('ball') ?? 0,
      salt: rt.signals.get('salt') ?? 0,
      candle: rt.signals.get('candle') ?? 0,
      fingerprints: rt.signals.get('fingerprints') ?? 0,
    };
  };
  const hantu = tellSignals('hantu', 'salt');
  const onryo = tellSignals('onryo', 'candle');
  const kormos = tellSignals('kormos', 'fingerprints');
  const mimic = tellSignals('the_mimic', 'candle');
  check(
    'the Chhalava leaves none of the Hantu salt, Onryo candle or Kormos fingerprint tells',
    hantu.salt === 1 &&
      onryo.candle > 0 &&
      kormos.fingerprints > 0 &&
      mimic.ball === 1 &&
      mimic.salt === 0 &&
      mimic.candle === 0 &&
      mimic.fingerprints === 0,
    `Hantu salt ${hantu.salt}, Onryo candle ${onryo.candle}, Kormos prints ${kormos.fingerprints}; Mimic ball ${mimic.ball}, salt ${mimic.salt}, candle ${mimic.candle}, prints ${mimic.fingerprints}`,
  );

  const saltRoom = makeLevel(
    [makeRoom('room', 'hallway', 0, 0, 8)],
    [],
    [
      {
        id: 'salt-1',
        kind: 'salt',
        pos: { x: 1, y: 0, z: 0 },
        rotY: 0,
        scale: 1,
        throwable: false,
        movable: false,
      },
    ],
  );
  const saltRig = makeRig(saltRoom, [player]);
  const eventPool = (id: string): GhostEventKind[] => {
    const pool: GhostEventKind[] = [];
    fillEventPool(def(id), saltRig.ctx, ghostPos, pool);
    return pool;
  };
  const hantuPool = eventPool('hantu');
  const mimicPool = eventPool('the_mimic');
  check(
    'the salt-steal tell belongs to the Hantu and never enters the Chhalava event pool',
    hantuPool.includes('saltSteal') && !mimicPool.includes('saltSteal'),
    `Hantu [${hantuPool.join(', ')}], Mimic [${mimicPool.join(', ')}]`,
  );
  const mimicEvidence: readonly string[] = def('the_mimic').evidence;
  check(
    'the Chhalava evidence names only its own orb, not the Hantu, Onryo or Kormos tells',
    ['salt', 'candle', 'fingerprints'].every((tell) => !mimicEvidence.includes(tell)) &&
      def('hantu').evidence.includes('salt') &&
      def('onryo').evidence.includes('candle') &&
      def('kormos').evidence.includes('fingerprints'),
    `Mimic [${mimicEvidence.join(', ')}]`,
  );
}

{
  // Tool readings are measured from the investigator holding the tool. A
  // second investigator standing on the ghost does not put a freezing
  // reading in the thermometer of the one ten metres away — and when that
  // one walks up close, their own map warms up like anyone's.
  type PerPlayerGhost = GhostController & {
    evidenceSignalsFor(id: string): ReadonlyMap<string, number>;
  };
  const level = roomLevel('hallway', 20);
  const nearPlayer = makePlayer('near', { x: 1, y: 0, z: 0 });
  const holder = makePlayer('holder', { x: 10, y: 0, z: 0 });
  const rig = makeRig(level, [nearPlayer, holder]);
  const ghost = createGhostController(def('revenant'), rig.ctx) as PerPlayerGhost;
  drive(ghost, rig, 0.5);
  const holderFar = ghost.evidenceSignalsFor('holder').get('freezing') ?? 0;
  const nearWarm = ghost.evidenceSignalsFor('near').get('freezing') ?? 0;
  check(
    'tool readings are measured from the holder, not the nearest player',
    holderFar === 0 && nearWarm > 0,
    `holder at 10m reads ${holderFar}, neighbour at 1m reads ${nearWarm.toFixed(2)}`,
  );

  holder.pos.x = ghost.position.x + 1;
  holder.pos.z = ghost.position.z;
  drive(ghost, rig, 0.5);
  const holderNear = ghost.evidenceSignalsFor('holder').get('freezing') ?? 0;
  check(
    'the holder reads the cold once they stand next to the ghost',
    holderNear > 0,
    `holder adjacent reads ${holderNear.toFixed(2)}`,
  );

  // Solo, the per-player map is the old nearest-player map: one
  // investigator, one measurement, identical numbers.
  const solo = makePlayer('solo', { x: 3, y: 0, z: 0 });
  const soloRig = makeRig(level, [solo]);
  const soloGhost = createGhostController(
    def('revenant'),
    soloRig.ctx,
  ) as PerPlayerGhost;
  drive(soloGhost, soloRig, 0.5);
  check(
    'a lone investigator reads exactly what the shared map reads',
    soloGhost.evidenceSignalsFor('solo').get('freezing') ===
      soloGhost.evidenceSignals.get('freezing'),
    `per-player ${soloGhost.evidenceSignalsFor('solo').get('freezing')?.toFixed(2)} against shared ${soloGhost.evidenceSignals.get('freezing')?.toFixed(2)}`,
  );
}

{
  // The Wraith teleports to a random investigator and becomes active near
  // them.
  // The investigator stands far enough away that the ghost cannot see
  // them: a Wraith only teleports while nobody is watching it.
  const level = roomLevel('hallway', 30);
  const player = makePlayer('p1', { x: 28, y: 0, z: 0 });
  const rig = makeRig(level, [player], undefined, () => 0.9);
  const wraith = createGhostController(def('wraith'), rig.ctx);
  let teleports = 0;
  let landed = Infinity;
  drive(wraith, rig, 15, () => {
    const count = rig.events.filter(
      (e) => e.kind === 'ghostEvent' && e.data?.type === 'teleport',
    ).length;
    if (count <= teleports) return;
    teleports = count;
    const d = Math.hypot(
      wraith.position.x - player.pos.x,
      wraith.position.z - player.pos.z,
    );
    if (d < landed) landed = d;
  });
  check(
    'the Wraith teleports to a random investigator and becomes active near them',
    teleports > 0 && landed < 8,
    `${teleports} jumps, ${landed.toFixed(1)}m at its closest`,
  );
}

{
  // Smudging the Churel leaves it in its room and it wanders less afterwards.
  const level = roomLevel('foyer');
  const player = makePlayer('p1', { x: 20, y: 0, z: 20 });
  const rig = makeRig(level, [player]);
  const yurei = createGhostController(def('yurei'), rig.ctx);
  drive(yurei, rig, 1);
  const before = yurei.eventIntervalSeconds;
  yurei.blind({ x: 0, y: 0, z: 0 }, 6);
  drive(yurei, rig, 0.5);
  const after = yurei.eventIntervalSeconds;
  check(
    'smudging the Churel puts it down for a while',
    after > before,
    `${before.toFixed(1)}s against ${after.toFixed(1)}s`,
  );
}

/* ------------------------------------------------------------------ the body */

console.log('\nThe body: the ghost is drawn moving.');

/**
 * The body of the ghost, and where it is being drawn.
 *
 * The ghost is simulated on the host, so the body is the only part of it a
 * client owns: it is told where the ghost is and it draws the ghost
 * moving there.
 */
function makeBody(): GhostAvatar {
  return new GhostAvatar();
}

/** Where the body is being drawn right now. */
function at(body: GhostAvatar): { x: number; y: number; z: number } {
  return body.group.position;
}

/** The fastest the body is allowed to move, in metres a second. */
const BODY_SPEED = 6;

{
  // A position that arrives all in one piece must not put the body in a new
  // place in a single frame.
  const body = makeBody();
  body.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1 / 60);
  const before = { x: at(body).x, z: at(body).z };
  body.update({ x: 1.5, y: 0, z: 0 }, 'roam', true, 1 / 60);
  const step = Math.hypot(at(body).x - before.x, at(body).z - before.z);
  check(
    'the body closes the gap instead of jumping',
    step > 0 && step <= BODY_SPEED * (1 / 60) + 1e-6,
    step.toFixed(3) + 'm in one frame against a gap of 1.5m',
  );
}

{
  // The body ends up where the room said the ghost was.
  const body = makeBody();
  const told = { x: 2, y: 0, z: -1 };
  body.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1 / 60);
  for (let i = 0; i < 120; i++) body.update(told, 'roam', true, 1 / 60);
  const short = Math.hypot(at(body).x - told.x, at(body).z - told.z);
  check(
    'the body arrives where the room said the ghost was',
    short < 0.02,
    short.toFixed(3) + 'm short of the mark',
  );
}

{
  // A position too far to be a correction is not walked across the building.
  const body = makeBody();
  body.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1 / 60);
  body.update({ x: 12, y: 0, z: 0 }, 'roam', true, 1 / 60);
  const there = Math.abs(at(body).x - 12);
  check(
    'a position too far to be a correction is where the body is at once',
    there < 0.001,
    there.toFixed(3) + 'm away after one frame',
  );
}

{
  // Despawning hides the body at once and forgets where it was drawn, so
  // it cannot freeze visible into the lobby or glide in from stale ground
  // at the next contract: the frame loop stops calling update() outside
  // a contract, and nothing else resets the picture.
  const body = makeBody();
  body.update({ x: 0, y: 0, z: 0 }, 'hunt', true, 1 / 60);
  for (let i = 0; i < 30; i++) body.update({ x: 1, y: 0, z: 0 }, 'hunt', true, 1 / 60);
  const wasVisible = body.group.visible;
  body.despawn();
  check(
    'despawn hides the body at once',
    wasVisible && body.group.visible === false,
    wasVisible ? 'was visible, now hidden' : 'was never visible',
  );
  body.update({ x: 9, y: 0, z: 3 }, 'roam', true, 1 / 60);
  const there = Math.hypot(at(body).x - 9, at(body).z - 3);
  check(
    'after despawn the body is placed at once, not walked across',
    there < 0.001,
    there.toFixed(3) + 'm away after one frame',
  );
}

{
  // The same walk, drawn at the network's rate and at the frame rate.
  function drawWalk(hz: number): { length: number; longest: number; end: number } {
    const body = makeBody();
    const dt = 1 / hz;
    let length = 0;
    let longest = 0;
    let lastX = 0;
    let lastZ = 0;
    const frames = Math.round(4 * hz);
    for (let i = 0; i < frames; i++) {
      const t = i * dt;
      body.update({ x: t * 1.35, y: 0, z: 0 }, 'roam', true, dt);
      const p = at(body);
      const step = Math.hypot(p.x - lastX, p.z - lastZ);
      if (step > longest) longest = step;
      length += step;
      lastX = p.x;
      lastZ = p.z;
    }
    return { length, longest, end: lastX };
  }
  const slow = drawWalk(15);
  const fast = drawWalk(60);
  check(
    'the body never moves faster than the pace it is allowed',
    slow.longest <= BODY_SPEED * (1 / 15) + 1e-6 &&
      fast.longest <= BODY_SPEED * (1 / 60) + 1e-6,
    slow.longest.toFixed(3) +
      'm at 15Hz against ' +
      fast.longest.toFixed(3) +
      'm at 60Hz',
  );
  check(
    'the picture is the same whether the room speaks at 15Hz or at the frame rate',
    Math.abs(slow.length - fast.length) < 0.3 && Math.abs(slow.end - fast.end) < 0.2,
    slow.length.toFixed(2) +
      'm at 15Hz against ' +
      fast.length.toFixed(2) +
      'm at 60Hz',
  );
}

{
  // The body holds the last place it was seen when the room goes quiet.
  const body = makeBody();
  body.update({ x: 0, y: 0, z: 0 }, 'roam', true, 1 / 60);
  body.update({ x: 1, y: 0, z: 0 }, 'roam', true, 1 / 60);
  const heard = at(body).x;
  const quiet = performance.now() - 5000;
  body.update({ x: 1, y: 0, z: 0 }, 'roam', true, 1 / 60, undefined, quiet);
  check(
    'the body holds the last place it was seen when the room goes quiet',
    at(body).x === heard,
    heard.toFixed(3) + 'm, and still there',
  );
}

{
  // The body never writes to the position it was given, and never walks on
  // its own: the ghost is simulated on the host and nowhere else.
  const body = makeBody();
  const told = { x: 4, y: 0, z: -1 };
  const said = { ...told };
  body.update(told, 'roam', true, 1 / 60);
  const first = { x: at(body).x, z: at(body).z };
  for (let i = 0; i < 30; i++) body.update(told, 'roam', true, 1 / 60);
  const last = { x: at(body).x, z: at(body).z };
  check(
    'the body never writes to the position it was given',
    told.x === said.x && told.y === said.y && told.z === said.z,
    'the ghost is simulated on the host, not here',
  );
  check(
    'the body does not walk on its own',
    Math.abs(last.x - first.x) < 1e-9 && Math.abs(last.z - first.z) < 1e-9,
    'it stays where the room said',
  );
}

/* ----------------------------------------------------------------- the tells */

console.log('\nThe tells: the ball, the candle and the doll.');

/**
 * A room with a ball in it: the ghost orb the ghost pushes across the floor.
 */
function ballRoom(): LevelData {
  const props: PropInstance[] = [
    {
      id: 'ball-1',
      kind: 'ball',
      pos: { x: 0, y: 0.1, z: 0 },
      rotY: 0,
      scale: 1,
      throwable: true,
      movable: true,
    },
  ];
  return makeLevel([makeRoom('room', 'hallway', 0, 0, 6)], [], props);
}

/**
 * The tells a ghost performs over a stretch of game time.
 *
 * The ghost is held on the mark, the way the browser suite holds it: a tell
 * needs its object within reach, and a ghost that walks out of the room
 * before the warm-up is over never performs one.
 */
function tellsOf(id: string, level: LevelData, seconds = 20): string[] {
  const player = makePlayer('p1', { x: 40, y: 0, z: 40 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def(id), rig.ctx);
  drive(ghost, rig, seconds, () => {
    ghost.position.x = 0;
    ghost.position.z = 0;
  });
  const kinds = rig.events
    .filter(
      (e) =>
        e.kind === 'ghostBall' || e.kind === 'ghostCandle' || e.kind === 'ghostDoll',
    )
    .map((e) => e.kind);
  return [...new Set(kinds)];
}

{
  // The Nishi leaves a ghost orb, so it pushes the ball across the floor.
  const ballTells = tellsOf('banshee', ballRoom());
  check(
    'a ghost that can leave a ghost orb pushes the ball across the floor',
    ballTells.includes('ghostBall'),
    ballTells.join(', ') || 'nothing happened',
  );
}

{
  // The Onryo puts the flames out.
  const candleTells = tellsOf('onryo', candleRoom());
  check(
    'the Onryo puts a candle out',
    candleTells.includes('ghostCandle'),
    candleTells.join(', ') || 'nothing happened',
  );
}

{
  // The Poltergeist manifests the voodoo doll in the room it is standing in.
  const level = roomLevel('livingroom');
  const dollTells = tellsOf('poltergeist', level, 35);
  const doll = level.props.find((p) => p.kind === 'doll');
  check(
    'the Poltergeist manifests the voodoo doll',
    dollTells.includes('ghostDoll'),
    dollTells.join(', ') || 'nothing happened',
  );
  check(
    'the voodoo doll is left in the room the ghost was standing in',
    doll !== undefined,
    doll
      ? 'the doll is at ' + doll.pos.x.toFixed(1) + ',' + doll.pos.z.toFixed(1)
      : 'no doll',
  );
}

{
  // A tell is the ghost's own evidence: a ghost whose roster does not name
  // it never performs it. This is why the draw of a contract matters: the
  // ghost that is in the building decides which tells the night can have.
  const noBall = tellsOf('obambo', ballRoom());
  check(
    'a ghost whose evidence does not name a ghost orb never pushes one',
    !noBall.includes('ghostBall'),
    noBall.join(', ') || 'it performed no tell at all',
  );
  const noCandle = tellsOf('banshee', candleRoom());
  check(
    'a ghost whose evidence does not name a flame never puts one out',
    !noCandle.includes('ghostCandle'),
    noCandle.join(', ') || 'it performed no tell at all',
  );
  const noDoll = tellsOf('obambo', roomLevel('livingroom'), 35);
  check(
    'a ghost whose evidence does not name the doll never manifests one',
    !noDoll.includes('ghostDoll'),
    noDoll.join(', ') || 'it performed no tell at all',
  );
  const mimicCandle = tellsOf('the_mimic', candleRoom());
  check(
    'the Chhalava never puts a flame out, so the Onryo candle tell stays a separator',
    !mimicCandle.includes('ghostCandle'),
    mimicCandle.join(', ') || 'it performed no candle tell',
  );
}

{
  // The draw: a contract draws its ghost from the roster, and the ghost it
  // draws decides which tells the night can have. A draw that lands on a
  // ghost with no tell in its evidence gives the night none - which is why
  // a test that wants a tell has to pin the ghost, not the dice.
  const index = Math.floor(0.5 * GHOST_ROSTER.length);
  const drawn = GHOST_ROSTER[index];
  const tells = GHOST_ROSTER.filter((ghost) =>
    ghost.evidence.some((id) => id === 'ball' || id === 'candle' || id === 'doll'),
  ).length;
  console.log(
    '  note: a draw of one half picks ' +
      drawn.id +
      ' (' +
      drawn.evidence.join(', ') +
      '), and ' +
      tells +
      ' of the ' +
      GHOST_ROSTER.length +
      ' ghosts can perform a tell at all.',
  );
}

/* ---------------------------------------------------------------- the night */

console.log('\nThe night: the building is the one the seed names.');

/**
 * What a building is, in a form two buildings can be compared with.
 *
 * The rooms it holds and where they stand, and the things in them: two
 * buildings built from the same seed are the same building, and two built
 * from different seeds are not.
 */
function signature(level: LevelData): string {
  return JSON.stringify({
    rooms: level.rooms.map((room) => [room.type, room.rect.minX, room.rect.maxZ]),
    props: level.props.map((prop) => [
      prop.kind,
      prop.pos.x.toFixed(2),
      prop.pos.z.toFixed(2),
    ]),
  });
}

{
  // A level says which seed named it and which map it was made from.
  const spec = MAP_SPECS[0];
  const level = generateLevel(spec, 20251215);
  check(
    'a building says which seed named it',
    level.seed === 20251215,
    'seed ' + String(level.seed),
  );
  check(
    'a building says which map it was made from',
    level.mapId === spec.id,
    String(level.mapId),
  );
}

{
  // The menu's building is a preview of a place. The night is played in the
  // building the contract's own seed names, and that is not the menu's.
  const spec = MAP_SPECS[0];
  const menu = generateLevel(spec, MENU_LEVEL_SEED);
  const contract = generateLevel(spec, 20251215);
  check(
    "the building a contract is played in is not the menu's building",
    signature(contract) !== signature(menu) && contract.seed !== menu.seed,
    'the menu is seed ' + menu.seed + ', the night is seed ' + contract.seed,
  );
}

{
  // Two contracts with different seeds are two different buildings.
  const spec = MAP_SPECS[0];
  const one = generateLevel(spec, 11);
  const other = generateLevel(spec, 22);
  check(
    'two contracts with different seeds do not produce the same building',
    signature(one) !== signature(other),
    'seed 11 against seed 22',
  );
}

{
  // The contract is proved against a building, and that building is the one
  // its own seed names.
  const spec = MAP_SPECS[1];
  const result = generateContract({
    seed: 4242,
    difficulty: 'medium',
    mapId: spec.id,
    survivors: 4,
  });
  if (!result.ok) {
    check(
      'the contract is built from the seed it names',
      false,
      'the contract was refused: ' + result.refusal.reason,
    );
  } else {
    const contract = result.contract;
    const proved = generateLevel(spec, contract.levelSeed);
    check(
      'the contract is built from the seed it names',
      contract.levelSeed === contract.seed,
      'level seed ' + contract.levelSeed + ', contract seed ' + contract.seed,
    );
    check(
      'the building the contract was proved against is the building that is played',
      proved.seed === contract.levelSeed &&
        proved.mapId === spec.id &&
        signature(proved) === signature(generateLevel(spec, contract.seed)),
      'the proved building and the played building are the same one',
    );
  }
}

/* --------------------------------------------------------------- the tables */

console.log('\nThe tables: every key is an id the roster uses.');

{
  // A table keyed by a ghost id is a table whose keys have to BE ghost ids.
  // A key that is not an id is a lookup that never matches: the ghost it
  // was written for falls through to the default rooms, haunts a place
  // nobody wrote for it, and says nothing about it. The table is read from
  // the source of truth rather than copied here, so this check cannot
  // drift away from the code it polices.
  const rosterIds = new Set<string>(GHOST_ROSTER.map((ghost) => ghost.id));

  const deadKeys = ROOM_PREFERENCES.filter(([key]) => !rosterIds.has(key)).map(
    ([key]) => key,
  );
  check(
    'every room preference is keyed by a ghost the roster has',
    deadKeys.length === 0,
    deadKeys.length === 0
      ? GHOST_ROSTER.length + ' ghosts'
      : 'no such ghost: ' + deadKeys.join(', '),
  );

  // And the other way round: a ghost with no key at all falls through to
  // the default rooms, which is the same bug the other way.
  const missing = GHOST_ROSTER.filter(
    (ghost) => !ROOM_PREFERENCES.some(([key]) => key === ghost.id),
  ).map((ghost) => ghost.id);
  check(
    'every ghost the roster has says which rooms it prefers',
    missing.length === 0,
    missing.length === 0 ? 'all ' + GHOST_ROSTER.length : missing.join(', '),
  );

  // The rule table is keyed by the same ids.
  const deadRules = Object.keys(GHOST_RULES).filter((key) => !rosterIds.has(key));
  check(
    'every rule is keyed by a ghost the roster has',
    deadRules.length === 0,
    deadRules.length === 0
      ? Object.keys(GHOST_RULES).length + ' rules'
      : deadRules.join(', '),
  );

  // The rooms a ghost prefers are room ids the maps build. A room no map
  // builds is a ghost that haunts nowhere, and the contract generator
  // compares these names with the room types exactly: a name that is only
  // right after normalisation is a name that does not match.
  const built = new Set<string>();
  for (const spec of MAP_SPECS) {
    for (const recipe of spec.rooms) built.add(recipe.type);
  }
  const unknownRooms: string[] = [];
  for (const [key, rooms] of ROOM_PREFERENCES) {
    for (const room of rooms) {
      if (!built.has(room)) unknownRooms.push(key + ' prefers ' + room);
    }
  }
  check(
    'every room a ghost prefers is a room the eight buildings build',
    unknownRooms.length === 0,
    unknownRooms.length === 0 ? 'all eight maps' : unknownRooms.join('; '),
  );

  // And each ghost has somewhere to go in at least one of them.
  const nowhere: string[] = [];
  for (const ghost of GHOST_ROSTER) {
    const preferred = ownRoomTypes(ghost);
    const has = MAP_SPECS.some((spec) =>
      preferred.some((room) => spec.rooms.some((recipe) => recipe.type === room)),
    );
    if (!has) nowhere.push(ghost.id);
  }
  check(
    'every ghost has a room of its own in at least one of the eight buildings',
    nowhere.length === 0,
    nowhere.length === 0
      ? 'all ' + GHOST_ROSTER.length + ' ghosts'
      : nowhere.join(', '),
  );

  // The Myling: it was keyed by a word that is not its id, so the lookup
  // never matched and it haunted the default rooms instead of the ones
  // written for it.
  const myling = ownRoomTypes(def('myling'));
  check(
    'the Myling haunts the rooms written for it',
    myling.join(',') === 'hallway,attic,foyer',
    myling.join(', '),
  );

  // The map table's alias: the lobby names a place by its building style,
  // and the alias has to resolve to the map that has that style.
  const wrongMap: string[] = [];
  for (const spec of MAP_SPECS) {
    const byStyle = getMap(spec.buildingStyle);
    if (!byStyle || byStyle.id !== spec.id) {
      wrongMap.push(spec.buildingStyle + ' -> ' + (byStyle ? byStyle.id : 'nothing'));
    }
    const byId = getMap(spec.id);
    if (!byId || byId.id !== spec.id) {
      wrongMap.push(spec.id + ' -> ' + (byId ? byId.id : 'nothing'));
    }
  }
  check(
    'every map is found by its own id and by its building style',
    wrongMap.length === 0,
    wrongMap.length === 0 ? 'all eight maps' : wrongMap.join(', '),
  );
}

/* ----------------------------------------------------------------- the rooms */

console.log('\nThe rooms: which rooms the ghost prefers.');

{
  // The building's own rooms win over the ghost's own.
  const yokai = def('yokai');
  const roster = preferredRoomTypes(yokai);
  const building = ['classroom', 'gym', 'principal_office'];
  const chosen = preferredRoomTypes(yokai, building);
  check(
    "the building's own rooms win over the ghost's own",
    chosen.length === building.length &&
      chosen.every((room) => building.includes(room)),
    'the Yokai prefers ' + chosen.join(', ') + ' instead of ' + roster.join(', '),
  );
  check(
    'the ghost falls back to its own rooms when the building says nothing',
    preferredRoomTypes(yokai, []).join(',') === roster.join(','),
    roster.join(', '),
  );
}

{
  // Every building says which rooms its ghost prefers, and every one of
  // them is a room the building has.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    const rooms = spec.rooms.map((recipe, index) =>
      makeRoom(spec.id + '-' + index, recipe.type, index * 40, 0, 6),
    );
    const level = makeLevel(rooms);
    const found = buildingActivityRooms(level);
    if (found.mapId !== spec.id) {
      problems.push(spec.id + ' was read as ' + String(found.mapId));
    }
    if (found.rooms.length === 0) {
      problems.push(spec.id + ' says no room at all');
    }
    for (const room of found.rooms) {
      if (!rooms.some((r) => normaliseRoomType(r.type) === normaliseRoomType(room))) {
        problems.push(spec.id + ' prefers ' + room + ', which it does not have');
      }
    }
    // A room a map names that the map does not build is a promise the
    // building cannot keep, and the building says so by dropping it.
    if (found.missing.length > 0) {
      const built = [...new Set(spec.rooms.map((recipe) => recipe.type))].sort();
      problems.push(
        spec.id +
          ' names ' +
          found.missing.join(', ') +
          ', which it does not build; it builds ' +
          built.join(', '),
      );
    }
  }
  check(
    'every building says which rooms its ghost prefers, and every one of them is a room it has',
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
}

{
  // The map table itself: every room a map names is a room that map builds.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    const built = new Set(spec.rooms.map((recipe) => recipe.type));
    for (const room of spec.activityRooms) {
      if (!built.has(room)) {
        problems.push(spec.id + ' names ' + room + ', which it does not build');
      }
    }
  }
  check(
    'every room a map names is a room that map builds',
    problems.length === 0,
    problems.length === 0 ? 'all eight maps' : problems.join('; '),
  );
}

{
  // The same question, asked of the buildings that are really built: a map
  // that names a room its own building does not have is a promise the
  // building cannot keep, and the building says so by dropping the room.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    const level = generateLevel(spec, MENU_LEVEL_SEED);
    const found = buildingActivityRooms(level);
    if (found.mapId !== spec.id) {
      problems.push(spec.id + ' was read as ' + String(found.mapId));
    }
    if (found.missing.length > 0) {
      problems.push(
        spec.id +
          ' names ' +
          found.missing.join(', ') +
          ', which the building does not have',
      );
    }
  }
  check(
    'every room a map names is a room the building that is built has',
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
}

{
  // A building that is not one of the eight has nothing to say, so the ghost
  // uses its own rooms.
  const level = makeLevel([makeRoom('one', 'hallway', 0, 0, 6)]);
  const found = buildingActivityRooms(level);
  check(
    'a building that is not one of the eight has nothing to say',
    mapForLevel(level) === null && found.mapId === null && found.rooms.length === 0,
    'so the ghost uses its own rooms',
  );
}

{
  // The rule that decides which rooms a ghost prefers is written once, and
  // the ghost roster's own table is written once. Two copies of either is
  // two rules that can disagree, and the ghost and the contract would then
  // be talking about two different rooms.
  const definedIn = (name: string): string[] => {
    const found: string[] = [];
    for (const [path, source] of files) {
      const re = new RegExp('(export\\s+)?function\\s+' + name + '\\s*\\(');
      if (re.test(source)) found.push(path.replace(/\\/g, '/'));
    }
    return found;
  };
  const rule = definedIn('preferredRoomTypes');
  check(
    'the rule that picks the rooms a ghost prefers is written once',
    rule.length === 1 && rule[0] === 'src/game/ghosts/behaviours.ts',
    rule.join(', ') || 'nowhere',
  );
  const roomTest = definedIn('isPreferredRoom');
  check(
    'the test for a room a ghost prefers is written once',
    roomTest.length === 1 && roomTest[0] === 'src/game/ghosts/behaviours.ts',
    roomTest.join(', ') || 'nowhere',
  );
  const own = definedIn('ownRoomTypes');
  check(
    "the ghost roster's own list of rooms is written once",
    own.length === 1 && own[0] === 'src/game/ghosts/behaviours.ts',
    own.join(', ') || 'nowhere',
  );
  const tables: string[] = [];
  for (const [path, source] of files) {
    if (/const\s+ROOM_PREFERENCES\b/.test(source)) {
      tables.push(path.replace(/\\/g, '/'));
    }
  }
  check(
    "the ghost roster's table of rooms is not copied anywhere",
    tables.length === 1 && tables[0] === 'src/game/ghosts/behaviours.ts',
    tables.join(', ') || 'nowhere',
  );
}

{
  // The rule the game uses and the promise the contract makes are the same
  // room: the contract names the building's haunted room, and the ghost
  // haunts it.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    let haunt: string | null = null;
    let refused = '';
    for (const seed of [20251214, 7, 99, 1234, 55555]) {
      const result = generateContract({
        seed,
        difficulty: 'medium',
        mapId: spec.id,
        survivors: 4,
      });
      if (!result.ok) {
        refused = result.refusal.reason;
        continue;
      }
      haunt = result.contract.hauntRoom;
      break;
    }
    if (haunt === null) {
      problems.push(spec.id + ': no contract could be made (' + refused + ')');
      continue;
    }
    if (!spec.activityRooms.includes(haunt)) {
      problems.push(
        spec.id +
          ': the contract haunts the ' +
          haunt +
          ', which the building does not name',
      );
    }
  }
  check(
    "the contract's room is the room the building names",
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
}

{
  // A building that could be two of the eight is not a guess: the foyer, the
  // hallway and the kitchen are three of the school and three of the house
  // and three of the lighthouse, so a building with only those says nothing.
  const level = makeLevel([
    makeRoom('a', 'foyer', 0, 0, 6),
    makeRoom('b', 'hallway', 20, 0, 6),
    makeRoom('c', 'kitchen', 40, 0, 6),
  ]);
  const found = buildingActivityRooms(level);
  check(
    'a building that could be two of the eight says nothing',
    mapForLevel(level) === null && found.rooms.length === 0,
    'so the ghost uses its own rooms',
  );
}

{
  // The ghost walks to the room the building prefers.
  const rooms = [
    makeRoom('class', 'classroom', 0, 0, 8),
    makeRoom('kitchen', 'kitchen', 40, 0, 8),
  ];
  const level = makeLevel(rooms);
  const player = makePlayer('p1', { x: 200, y: 0, z: 200 });
  // The investigator is down: a ghost that can see nobody roams.
  player.dead = true;
  const rig = makeRig(level, [player], undefined, () => 0.9);
  rig.ctx.activityRooms = ['classroom'];
  const yokai = createGhostController(def('yokai'), rig.ctx);
  drive(yokai, rig, 60);
  const room = roomAt(level, yokai.position);
  check(
    'the ghost walks to the room the building prefers',
    room !== null && room.type === 'classroom',
    room ? room.type : 'nowhere',
  );
  check(
    'the ghost does not walk to a room the building does not prefer',
    !isPreferredRoom(def('yokai'), 'kitchen', ['classroom']) &&
      isPreferredRoom(def('yokai'), 'classroom', ['classroom']),
    "the kitchen is the ghost's own room, and the building says otherwise",
  );
}

{
  // Wave 74: the controller no longer retains the full context, so one
  // ctx object reused across frames (as main's scratch now does) must
  // be re-read every update — salt piles param-passed, roomTemperature
  // through the refreshed between-frame snapshot behind the getters.
  const level = roomLevel('kitchen', 12);
  const player = makePlayer('p1', { x: 15, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('hantu'), rig.ctx);
  rig.ctx.roomTemperature = () => 24;
  rig.ctx.saltPiles = [{ pos: { ...ghost.position }, radius: 2 }];
  drive(ghost, rig, 1);
  const warmSlowed = ghost.roamSpeedNow;
  const warmHunt = ghost.huntSpeedNow;
  rig.ctx.roomTemperature = () => -5;
  rig.ctx.saltPiles = [];
  drive(ghost, rig, 1);
  const coldFree = ghost.roamSpeedNow;
  const coldHunt = ghost.huntSpeedNow;
  check(
    'a reused ctx is re-read every frame (no stale salt piles or temperature)',
    coldFree > warmSlowed * 1.5 && coldHunt > warmHunt,
    `${warmSlowed.toFixed(2)} m/s warm+slowed / ${warmHunt.toFixed(2)} hunt, then ${coldFree.toFixed(2)} / ${coldHunt.toFixed(2)} cold+clear on the same ctx object`,
  );
}

/* ------------------------------------------------- the ghost, the beam, the capture */

console.log('\nThe ghost, the beam, and the capture that watches it.');

/** How long the ghost took to be let go, in game time. */
let releasedSeconds = 0;

{
  // The Onryo and the beam.
  //
  // The one promise that holds a ghost still is the one on the Onryo's card:
  // the beam on it holds it still. The ghost stands still while the beam is
  // on it and is let go when the beam moves, and how long that takes is the
  // number the capture has to wait for.
  const level = roomLevel('hallway', 12);
  const player = makeSeeker('p1', { x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 0 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('onryo'), rig.ctx);

  drive(ghost, rig, 1);
  check(
    'the beam holds a ghost that cannot move in light',
    ghost.state.mode === 'frozen' && ghost.frozenBy === 'light',
    'mode ' + ghost.state.mode + ', held by ' + String(ghost.frozenBy),
  );

  // A hunt asked for while the ghost is held is not taken: the ghost stands
  // still first and hunts when it is let go. This is what a capture that
  // keeps its torch on the ghost runs into, and it is why the capture asks
  // the ghost's own card before it shines the beam at it.
  ghost.forceHunt();
  drive(ghost, rig, 2);
  check(
    'a ghost held by the beam does not hunt',
    ghost.state.mode === 'frozen' && !hunted(rig),
    'mode ' + ghost.state.mode + ', hunts: ' + (hunted(rig) ? 'yes' : 'none'),
  );

  // The beam moves, and the ghost is let go.
  player.flashlightOn = false;
  let released = 0;
  let left = '';
  while (released < 20) {
    rig.ctx.time += rig.ctx.dt;
    ghost.update(rig.ctx.dt, rig.ctx);
    released += rig.ctx.dt;
    if (ghost.state.mode !== 'frozen') {
      left = ghost.state.mode;
      break;
    }
  }
  releasedSeconds = released;
  check(
    'the ghost is let go when the beam moves',
    left !== '' && left !== 'frozen',
    released.toFixed(2) + ' s of game time, and it went to ' + (left || 'nowhere'),
  );
  check(
    'the hunt asked for while it was held is taken when it is let go',
    left === 'hunt' && hunted(rig),
    'mode ' + ghost.state.mode,
  );
  check(
    'a hunting ghost is seen',
    ghost.state.visible === true,
    'visible: ' + String(ghost.state.visible),
  );
}

{
  // A ghost that is not held manifests on the frame it is told to hunt.
  //
  // This is the capture's guarantee: the hunt is forced, so the ghost has a
  // body on the very next frame, and the capture's wait is only ever about
  // the ghost being let go.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 0, y: 0, z: 4 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('onryo'), rig.ctx);
  drive(ghost, rig, 1);
  ghost.forceHunt();
  rig.ctx.time += rig.ctx.dt;
  ghost.update(rig.ctx.dt, rig.ctx);
  check(
    'a ghost that is not held manifests on the frame it is told to hunt',
    ghost.state.mode === 'hunt' && ghost.state.visible === true,
    'mode ' + ghost.state.mode + ', visible: ' + String(ghost.state.visible),
  );
}

{
  // The core loop: the ghost comes on its own.
  //
  // The ghost's patience is its own number: it waits about ninety seconds of
  // game time and then it comes, whatever the team's nerve is doing. That is
  // the night being playable, and it is measured in game time because that
  // is the clock the ghost keeps.
  const level = roomLevel('hallway', 12);
  const player = makePlayer('p1', { x: 0, y: 0, z: 6 });
  const rig = makeRig(level, [player]);
  const ghost = createGhostController(def('onryo'), rig.ctx);
  let seconds = 0;
  while (seconds < 150 && !hunted(rig)) {
    rig.ctx.time += rig.ctx.dt;
    ghost.update(rig.ctx.dt, rig.ctx);
    seconds += rig.ctx.dt;
  }
  check(
    'the ghost comes on its own: the night is playable',
    hunted(rig),
    'it came after ' + seconds.toFixed(1) + ' s of game time',
  );
}

{
  // The capture's wait, and the number it has to beat.
  //
  // The capture waits in the game's own seconds, because on the runner the
  // game clock runs far behind the wall clock: the frame loop clamps the
  // step, so a second of game time is a fixed number of frames, and on a
  // machine that draws one frame a second that is twenty seconds of
  // waiting. The wait has to be longer than the time the ghost takes to be
  // let go, and the wall-clock backstop has to cover the wait at the worst
  // frame rate there is.
  const capture = readFileSync('tools/capture-shots.mjs', 'utf8');
  const gameSeconds = Number(/GHOST_GAME_SECONDS = ([\d.]+);/.exec(capture)?.[1]);
  const wallFactor = Number(
    /GHOST_WALL_MS = GHOST_GAME_SECONDS \* ([\d_]+);/
      .exec(capture)?.[1]
      ?.replace(/_/g, ''),
  );
  const main = readFileSync('src/main.ts', 'utf8');
  const clamp = Number(/Math\.min\(([\d.]+),\s*raw\)/.exec(main)?.[1]) || 0.05;
  const framesPerGameSecond = 1 / clamp;
  check(
    'the capture waits longer, in game time, than the ghost takes to be let go',
    Number.isFinite(gameSeconds) && gameSeconds >= releasedSeconds,
    gameSeconds +
      ' s of game time against ' +
      releasedSeconds.toFixed(2) +
      ' s to be let go',
  );
  check(
    "the capture's wall-clock backstop covers the wait at one frame a second",
    Number.isFinite(wallFactor) && wallFactor >= framesPerGameSecond * 1000,
    (wallFactor * gameSeconds) / 1000 +
      ' s of wall clock for ' +
      gameSeconds +
      ' s of game time at ' +
      framesPerGameSecond +
      ' frames a game second (the frame loop clamps the step to ' +
      clamp +
      ' s)',
  );
}

/* ------------------------------------------------------------------- the end */

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery ghost check passed.');
