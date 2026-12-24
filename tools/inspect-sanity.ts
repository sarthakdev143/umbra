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

import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import { CONFIG } from '../src/core/config';
import {
  GRADE_LEGIBILITY_FLOOR,
  GradeShader,
  dreadForSanity,
  gradeForDread,
} from '../src/render/postfx.js';
import { RenderSystem } from '../src/render/renderer.js';
import { DIFFICULTY_PROFILES, tierFor } from '../src/game/rules/difficulty.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';
import { drainSanity } from '../src/game/ghosts/behaviours.js';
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

/* ------------------------------------------- one drain, one constant --- */

// The trace (S13): persistent sanity has exactly one writer per
// investigator - the ambient light/torch rule for humans (each client for
// itself, published in the pose the host's ghost reads) and the bot's own
// tick for bots. The host ghost's drainSanity runs on per-tick copies
// (main collectPlayerStates) and persists nowhere; it exists for same-tick
// targeting pressure and its sanityDrain events. So there must be ONE
// proximity rate constant, sourced in sanity.ts and used by both the
// ghost-side drain and the bot tick, and no second writer hiding in the
// player controller (applyGhostPressure had zero callers).
console.log('\nONE DRAIN, ONE CONSTANT');
const spirit = GHOST_ROSTER.find((g) => g.id === 'spirit')!;
const victim = {
  id: 'victim' as never,
  pos: { x: 0, y: 0, z: 0 },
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
const insaneTier = tierFor('insane');
drainSanity(
  { ...spirit, tier: insaneTier },
  { players: [victim] } as never,
  1,
  { x: 0, y: 0, z: 0 },
  new Map(),
);
const drained = 100 - victim.sanity;
const expectedDrain = CONFIG.sanity.decayNearGhost * insaneTier.sanityDrain;
console.log(
  '  ghost-side drain at point blank, insane tier: ' +
    drained.toFixed(2) +
    '/s (one constant x tier ' +
    insaneTier.sanityDrain +
    ' = ' +
    expectedDrain.toFixed(2) +
    '/s expected)',
);
if (Math.abs(drained - expectedDrain) > 1e-9) {
  console.error(
    'FAIL: ghost-side drain is ' +
      drained.toFixed(2) +
      '/s, the single constant x tier says ' +
      expectedDrain.toFixed(2) +
      '/s',
  );
  process.exitCode = 1;
}

const sourceViolations: string[] = [];
const sourceHas = (file: string, needle: string): boolean =>
  readFileSync(file, 'utf8').includes(needle);
if (sourceHas('src/game/player/controller.ts', 'decayNearGhost')) {
  sourceViolations.push('player/controller.ts still writes decayNearGhost');
}
if (sourceHas('src/game/player/controller.ts', 'applyGhostPressure')) {
  sourceViolations.push('player/controller.ts still has applyGhostPressure');
}
if (!sourceHas('src/game/ghosts/behaviours.ts', 'GHOST_PROXIMITY_DRAIN_PER_SEC')) {
  sourceViolations.push('ghosts/behaviours.ts does not use the shared constant');
}
if (sourceHas('src/game/ghosts/behaviours.ts', 'sanityDrainPerSec')) {
  sourceViolations.push(
    'ghosts/behaviours.ts still reads CONFIG.ghost.sanityDrainPerSec',
  );
}
if (!sourceHas('src/bot/behaviour.ts', 'GHOST_PROXIMITY_DRAIN_PER_SEC')) {
  sourceViolations.push('bot/behaviour.ts does not use the shared constant');
}
if (sourceHas('src/bot/behaviour.ts', 'CONFIG.sanity.decayNearGhost')) {
  sourceViolations.push(
    'bot/behaviour.ts still reads CONFIG.sanity.decayNearGhost directly',
  );
}
console.log(
  '  single-writer source scan: ' +
    (sourceViolations.length ? sourceViolations.join('; ') : 'clean'),
);
if (sourceViolations.length > 0) {
  console.error(
    'FAIL: second sanity writer or second constant: ' + sourceViolations.join('; '),
  );
  process.exitCode = 1;
}

/* ------------------------------------------- the picture answers the nerve --- */

// Sanity is the clock; the grade is how the player feels it. The bridge is
// dread = 1 - sanity / 100 (main.ts calls render.setDread every frame). The
// checks below pin the curve in both directions: more dread never softens
// the grade, the floors keep the frame legible, and torch-off compounds the
// colour and corners without ever stacking exposure darkness.
console.log('\nTHE PICTURE ANSWERS THE NERVE');
let gradeFailures = 0;
const gradeCheck = (label: string, ok: boolean, detail: string): void => {
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + label + ' - ' + detail);
  if (!ok) {
    gradeFailures++;
    process.exitCode = 1;
  }
};

const sanitySteps = Array.from({ length: 21 }, (_, i) => 100 - i * 5);
const dreads = sanitySteps.map((s) => dreadForSanity(s));
const dreadRises = dreads.every((d, i) => i === 0 || d > dreads[i - 1]);
gradeCheck(
  'losing nerve raises dread monotonically (sanity down => dread up)',
  dreadRises &&
    dreadForSanity(CONFIG.sanity.max) === 0 &&
    dreadForSanity(0) === 1 &&
    Math.abs(dreadForSanity(50) - 0.5) < 1e-9 &&
    dreadForSanity(150) === 0 &&
    dreadForSanity(-20) === 1 &&
    dreadForSanity(Number.NaN) === 0,
  `100 -> ${dreadForSanity(100)}, 50 -> ${dreadForSanity(50)}, 0 -> ${dreadForSanity(0)}, out-of-range clamped`,
);

const curveDreads = [0, 0.25, 0.5, 0.75, 1];
const curve = curveDreads.map((d) => gradeForDread(d, 1, true));
const nondecreasing = (key: keyof (typeof curve)[number]): boolean =>
  curve.every((g, i) => i === 0 || g[key] >= curve[i - 1][key]);
const nonincreasing = (key: keyof (typeof curve)[number]): boolean =>
  curve.every((g, i) => i === 0 || g[key] <= curve[i - 1][key]);
const first = curve[0];
const last = curve[curve.length - 1];
gradeCheck(
  'the grade deepens as dread rises (corners, grain, bleed, warp, desaturation, cold)',
  nondecreasing('vignette') &&
    nondecreasing('grain') &&
    nondecreasing('aberration') &&
    nondecreasing('hallucination') &&
    nondecreasing('cold') &&
    nonincreasing('saturation') &&
    nonincreasing('warm') &&
    first.vignette < last.vignette &&
    first.aberration < last.aberration &&
    first.hallucination < last.hallucination &&
    first.saturation > last.saturation &&
    first.cold < last.cold &&
    first.warm > last.warm,
  `vignette ${first.vignette.toFixed(2)} -> ${last.vignette.toFixed(2)}, saturation ${first.saturation.toFixed(2)} -> ${last.saturation.toFixed(2)}, aberration ${first.aberration.toFixed(2)} -> ${last.aberration.toFixed(2)}, hallucination ${first.hallucination.toFixed(2)} -> ${last.hallucination.toFixed(2)}`,
);

const worst = gradeForDread(1, 1, false);
const allFinite = [
  ...curve.flatMap((g) => Object.values(g)),
  ...Object.values(worst),
].every((v) => Number.isFinite(v));
gradeCheck(
  'the grade stays inside its caps and above the legibility floor',
  allFinite &&
    GRADE_LEGIBILITY_FLOOR > 0 &&
    GRADE_LEGIBILITY_FLOOR <= 0.25 &&
    worst.vignette <= 3 &&
    worst.aberration <= 2.2 &&
    worst.hallucination <= 0.7 &&
    worst.saturation >= 0.5 &&
    worst.saturation <= 1 &&
    worst.cold <= 1 &&
    worst.warm >= 0.25 &&
    GradeShader.fragmentShader.includes(
      'VIGNETTE_FLOOR = ' + GRADE_LEGIBILITY_FLOOR.toFixed(2),
    ) &&
    GradeShader.fragmentShader.includes('max(VIGNETTE_FLOOR'),
  `floor ${GRADE_LEGIBILITY_FLOOR}, max vignette ${worst.vignette.toFixed(2)}, min saturation ${worst.saturation.toFixed(2)}, shader clamps vignette`,
);

// Torch off and low nerve compound in the grade; at a steady nerve the torch
// state leaves the grade alone.
const calmOn = gradeForDread(0, 1, true);
const calmOff = gradeForDread(0, 1, false);
const afraidOn = gradeForDread(1, 1, true);
const afraidOff = gradeForDread(1, 1, false);
gradeCheck(
  'torch-off and low nerve compound in colour and corners only, never exposure',
  (Object.keys(calmOn) as (keyof typeof calmOn)[]).every(
    (k) => calmOn[k] === calmOff[k],
  ) &&
    afraidOff.vignette > afraidOn.vignette &&
    afraidOff.saturation < afraidOn.saturation &&
    afraidOff.cold > afraidOn.cold &&
    afraidOff.warm < afraidOn.warm &&
    afraidOff.aberration > afraidOn.aberration &&
    afraidOff.hallucination === afraidOn.hallucination,
  `torch-off at full dread: vignette +${(afraidOff.vignette - afraidOn.vignette).toFixed(2)}, saturation -${(afraidOn.saturation - afraidOff.saturation).toFixed(2)}, cold +${(afraidOff.cold - afraidOn.cold).toFixed(2)}`,
);

// The renderer obeys the dread it is given, clamps it, and the game actually
// feeds it from sanity; the grade writes saturation, never exposure.
const render = new RenderSystem();
render.setDread(2);
const high = render.getDread();
render.setDread(-1);
const low = render.getDread();
render.setDread(Number.NaN);
const nan = render.getDread();
render.setDread(0.4);
const mid = render.getDread();
const rendererSource = readFileSync(repoPath('src', 'render', 'renderer.ts'), 'utf8');
const pictureSource = readFileSync(repoPath('src', 'game', 'picture.ts'), 'utf8');
const gradeStart = rendererSource.indexOf('private updateGrade');
const gradeBlock = rendererSource.slice(
  gradeStart,
  rendererSource.indexOf('resize(): void', gradeStart),
);
gradeCheck(
  'setDread clamps to 0..1 and the renderer drives saturation from it',
  high === 1 &&
    low === 0 &&
    nan === 0 &&
    Math.abs(mid - 0.4) < 1e-9 &&
    GradeShader.uniforms.uSaturation !== undefined &&
    gradeBlock.includes('uSaturation') &&
    gradeBlock.includes('gradeForDread') &&
    !gradeBlock.includes('toneMappingExposure'),
  `setDread(2)->${high}, (-1)->${low}, (NaN)->${nan}, (0.4)->${mid}; updateGrade sets uSaturation, touches no exposure`,
);
gradeCheck(
  'the game wires sanity into the grade every frame',
  pictureSource.includes('render.setDread(1 - sanity / 100)'),
  'picture.ts updateThePicture calls render.setDread(1 - sanity / 100)',
);
if (gradeFailures > 0) {
  console.error('FAIL: ' + gradeFailures + ' grade mapping check(s) failed.');
}
console.log('');
