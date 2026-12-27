/**
 * The hunt, measured.
 *
 * The ghost starts a hunt when the team's average sanity falls below its
 * threshold, or when it has been patient long enough. It used to be the
 * first thing only, and the team's average never fell, because the bots
 * recovered 1.1 points a second: the ghost patrolled the building all night
 * and never once chased anybody.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-hunt.ts
 */

import { findPath, generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import { getGhost } from '../src/game/data/ghosts.js';
import { createGhostController } from '../src/game/ghosts/controller.js';
import type { GhostContext } from '../src/game/ghosts/types.js';
import type { PlayerState, WorldEvent } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok  ' : 'FAIL') + ' ' + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures.push(label);
}

const level = generateLevel(MAP_SPECS[0], 20251214);

/** A team big enough that the measurement is about the timer, not the body count. */
const TEAM = 8;

/**
 * Drive a ghost for a while and record when it came for somebody.
 *
 * The investigators hold the sanity they are given, so the only question is
 * when the ghost decides the night is worth chasing. They are allowed to
 * die: a hunt that ends in a kill is a hunt that ends, and the ghost has to
 * come back afterwards.
 */
function hunts(
  ghostId: string,
  teamSanity: number,
  huntFrequency: number,
  seconds: number,
): { starts: number[]; deaths: number; deathSound: unknown } {
  const base = getGhost(ghostId);
  if (!base) throw new Error('no such ghost: ' + ghostId);
  const def = { ...base, huntFrequency };
  const at = level.vanSpawn;
  const players: PlayerState[] = [];
  for (let i = 0; i < TEAM; i++) {
    players.push({
      id: ('p' + i) as PlayerState['id'],
      pos: { x: at.x, y: 0, z: at.z },
      yaw: 0,
      pitch: 0,
      crouch: false,
      sprint: false,
      sanity: teamSanity,
      stamina: 100,
      flashlightOn: true,
      dead: false,
      carrying: null,
    });
  }
  const events: WorldEvent[] = [];
  const ctx: GhostContext = {
    players,
    level,
    dt: 1 / 30,
    time: 0,
    findPath: (from, to) => findPath(level.nav, from, to),
    emit: (event) => {
      events.push(event);
      // The game marks the investigator dead when the ghost takes them, and
      // the ghost will not chase a body twice. Without this the ghost would
      // spend the whole night hunting the one it had already killed.
      if (event.kind === 'playerDeath' && typeof event.id === 'string') {
        const dead = players.find((p) => p.id === event.id);
        if (dead) dead.dead = true;
      }
    },
    // A fixed low roll: the patience path has to fire for every difficulty,
    // so the intervals can be compared.
    random: () => 0.2,
  };
  const ghost = createGhostController(def, ctx);
  const dt = 1 / 30;
  const starts: number[] = [];
  let wasHunting = false;
  let t = 0;
  for (let i = 0; i < seconds * 30; i++) {
    ctx.time += dt;
    t += dt;
    ghost.update(dt, ctx);
    const hunting = ghost.state.mode === 'hunt';
    if (hunting && !wasHunting) starts.push(t);
    wasHunting = hunting;
    for (const p of players) {
      if (!p.dead) p.sanity = teamSanity;
    }
    // The ghost stops at a body, so it moves on to somebody else.
  }
  const deaths = events.filter((e) => e.kind === 'playerDeath').length;
  const deathSound = events.find((e) => e.kind === 'playerDeath')?.data?.sound;
  return { starts, deaths, deathSound };
}

const gap = (list: number[]): number =>
  list.length > 1 ? Math.min(...list.slice(1).map((v, i) => v - list[i])) : Infinity;

console.log('\nWHEN THE GHOST COMES');
const calm = hunts('demon', 100, 0.6, 600);
const broken = hunts('demon', 10, 0.6, 600);
const easy = hunts('demon', 100, 0.35, 600);
const insane = hunts('demon', 100, 0.85, 600);

console.log(
  '  a steady team:  ' + calm.starts.map((v) => v.toFixed(0) + 's').join(', '),
);
console.log(
  '  a broken team:  ' + broken.starts.map((v) => v.toFixed(0) + 's').join(', '),
);
console.log(
  '  an easy contract: ' + easy.starts.map((v) => v.toFixed(0) + 's').join(', '),
);
console.log(
  '  an insane contract: ' + insane.starts.map((v) => v.toFixed(0) + 's').join(', '),
);
console.log('  the investigators killed: ' + calm.deaths);
check(
  'a death names no sound of its own, so the scream + body-fall table plays',
  calm.deaths > 0 && calm.deathSound === undefined,
  'data.sound=' + String(calm.deathSound),
);

check(
  'the ghost comes even when the team is holding on',
  calm.starts.length > 0,
  calm.starts.length + ' hunts in ten minutes',
);
check(
  'the ghost does not come in the first minute',
  calm.starts.length === 0 || calm.starts[0] > 60,
  calm.starts.length ? calm.starts[0].toFixed(0) + 's' : 'never',
);
check(
  'a broken team brings it sooner',
  broken.starts.length > 0 &&
    calm.starts.length > 0 &&
    broken.starts[0] < calm.starts[0],
  broken.starts.length && calm.starts.length
    ? broken.starts[0].toFixed(0) + 's against ' + calm.starts[0].toFixed(0) + 's'
    : 'no hunt',
);
check(
  'there is a breather between two hunts',
  gap(calm.starts) >= 30,
  'the shortest gap is ' +
    (Number.isFinite(gap(calm.starts)) ? gap(calm.starts).toFixed(0) + 's' : 'n/a'),
);
check(
  'an easy contract is more patient than an insane one',
  easy.starts.length > 0 &&
    insane.starts.length > 0 &&
    easy.starts[0] > insane.starts[0],
  easy.starts.length && insane.starts.length
    ? easy.starts[0].toFixed(0) + 's against ' + insane.starts[0].toFixed(0) + 's'
    : 'no hunt',
);
check(
  'the ghost is not in the building all night',
  calm.starts.length >= 3 && calm.starts.length <= 12,
  calm.starts.length + ' hunts in ten minutes',
);

console.log(
  failures.length === 0
    ? '\nEvery hunt check passed.\n'
    : '\n' + failures.length + ' hunt check(s) failed.\n',
);
if (failures.length > 0) process.exitCode = 1;
