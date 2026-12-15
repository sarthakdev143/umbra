/**
 * The sanity balance, measured.
 *
 * The ghost starts a hunt when the average sanity of the living team falls
 * below its threshold, so these numbers decide whether the game has hunts at
 * all. They used not to: the bots recovered 1.1 points a second, faster than
 * anybody could lose any, so the team average never fell and the ghost spent
 * the whole contract patrolling an empty building.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-sanity.ts
 */

import { CONFIG } from '../src/core/config';
import { DIFFICULTY_PROFILES } from '../src/game/rules/difficulty.js';
import { lightLevelAt, sanityRatePerSecond } from '../src/game/sanity.js';

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(38, '.') + ' ' + value);
}

console.log('\nTHE RULE');
row('regenRate', CONFIG.sanity.regenRate.toFixed(2) + '/s');
row('decayInDark (the torch is off)', CONFIG.sanity.decayInDark.toFixed(2) + '/s');
row(
  'flashlightDrain (the torch is on)',
  CONFIG.sanity.flashlightDrain.toFixed(2) + '/s',
);
row('recoverNearLight', CONFIG.sanity.recoverNearLight.toFixed(2) + '/s');

console.log('\nTHE RATE, AND HOW LONG A FULL NERVE LASTS');
const places: [string, boolean, number][] = [
  ['dark, torch on', true, 0],
  ['dark, torch off', false, 0],
  ['far corner (light 0.10)', true, 0.1],
  ['across the room (light 0.31)', true, 0.31],
  ['under a lamp (light 0.65)', true, 0.65],
];
for (const [name, torch, light] of places) {
  const rate = sanityRatePerSecond({ lightLevel: light, torchOn: torch });
  const edge =
    rate < 0 ? (100 - CONFIG.sanity.hallucinationThreshold) / -rate : Infinity;
  row(
    name,
    rate.toFixed(2) +
      '/s   to the edge of hallucination: ' +
      (Number.isFinite(edge) ? edge.toFixed(0) + 's' : 'never'),
  );
}

console.log('\nTHE LIGHT IN A ROOM (a ceiling lamp: 2.6 cd, 7.5 m reach)');
const lamp = { pos: { x: 0, y: 2.25, z: 0 }, intensity: 2.6, distance: 7.5 };
for (const d of [0, 1, 2, 3, 5, 7]) {
  const level = lightLevelAt([lamp], { x: d, y: 0, z: 0 });
  const rate = sanityRatePerSecond({ lightLevel: level, torchOn: true });
  row(
    d + ' m from the lamp',
    'light ' + level.toFixed(2) + '   sanity ' + rate.toFixed(2) + '/s',
  );
}

console.log('\nA ROUND, SIMULATED');
const dt = 0.1;
let player = 100;
const bots = [100, 100, 100];
for (let t = 0; t < 900; t += dt) {
  const clamp = (v: number): number => Math.max(0, Math.min(100, v));
  player = clamp(player + sanityRatePerSecond({ lightLevel: 0, torchOn: true }) * dt);
  for (let b = 0; b < bots.length; b++) {
    const lit = (t / 60 + b * 0.34) % 3 < 1;
    bots[b] = clamp(
      bots[b] + sanityRatePerSecond({ lightLevel: lit ? 0.5 : 0, torchOn: true }) * dt,
    );
  }
  if (Math.abs(t % 180) < dt / 2) {
    const avg = (player + bots.reduce((a, b) => a + b, 0)) / 4;
    console.log(
      '  ' +
        (t / 60).toFixed(0).padStart(3, ' ') +
        ' min   player ' +
        player.toFixed(0).padStart(3, ' ') +
        '   bots ' +
        bots.map((b) => b.toFixed(0).padStart(3, ' ')).join(' ') +
        '   team average ' +
        avg.toFixed(0).padStart(3, ' '),
    );
  }
}

console.log('\nHOW LONG THE GHOST WAITS');
for (const key of Object.keys(
  DIFFICULTY_PROFILES,
) as (keyof typeof DIFFICULTY_PROFILES)[]) {
  const profile = DIFFICULTY_PROFILES[key];
  const base = 120 - profile.huntFrequency * 50;
  row(
    key + ' (frequency ' + profile.huntFrequency.toFixed(2) + ')',
    'every ' +
      base.toFixed(0) +
      's, and at worst every ' +
      Math.min(base * 0.6, 45).toFixed(0) +
      's once the team breaks',
  );
}
console.log('');

// The rule has to be a rule: the torch costs nerve, the dark costs more than
// a room with a lamp in it, and lamplight pays some of it back.
const dark = sanityRatePerSecond({ lightLevel: 0, torchOn: true });
const darkOff = sanityRatePerSecond({ lightLevel: 0, torchOn: false });
const underLamp = sanityRatePerSecond({ lightLevel: 0.65, torchOn: true });
const holds = dark < 0 && underLamp > 0 && underLamp > dark;
console.log('');
console.log(
  'CHECK: the torch costs nerve and the lamplight pays it back: ' +
    (holds ? 'yes' : 'NO'),
);
if (!holds) {
  console.error(
    'FAIL: the sanity rule does not hold (' +
      dark.toFixed(2) +
      ', ' +
      darkOff.toFixed(2) +
      ', ' +
      underLamp.toFixed(2) +
      ')',
  );
  process.exitCode = 1;
}
