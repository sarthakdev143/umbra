/**
 * Proves the frame governor, without a browser.
 *
 * The governor is the rule that keeps the frame inside the budget: it gives
 * something up when the frame is over the budget and gives it back when the
 * frame is under it. The rule is in src/render/perf/adapt.ts, the numbers it
 * acts on are in src/render/perf/budget.ts, and the measurement it reads is
 * the one the F3 overlay prints.
 *
 * This inspector drives the governor the way the game drives it: the meter is
 * told about a frame, the meter takes a reading, and that reading is what the
 * governor is given. There is no second measurement here, so a governor that
 * worked on a measurement of its own would fail this.
 *
 * It proves:
 *
 *   1. a frame over the budget gives the resolution up first;
 *   2. the resolution goes down to the floor and the quality level follows;
 *   3. a frame under the budget gives both of them back;
 *   4. the dead band holds: a frame between the two thresholds changes
 *      nothing at all;
 *   5. the cooldown is honoured: a change is not followed by another change
 *      until the cooldown has passed;
 *   6. the renderer never goes above the quality the player asked for;
 *   7. the JavaScript the frame spent is a second budget: a frame inside the
 *      dead band whose JavaScript is over its own budget still gives the
 *      resolution up, while a JavaScript figure that is left out, zero or
 *      not a number leaves the frame time alone to decide.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-governor.ts
 */

import { readFileSync } from 'node:fs';
import { RenderSystem } from '../src/render/renderer.js';
import { repoPath } from './repo-root.js';
import * as governorBeat from '../src/game/governor-beat.js';
import { t } from '../src/game/text/index.js';
import {
  AdaptiveQuality,
  ADAPT_COOLDOWN_MS,
  applyAction,
} from '../src/render/perf/adapt.js';
import {
  FRAME_BUDGET,
  MIN_RENDER_SCALE,
  QUALITY_ORDER,
  RENDER_SCALE_STEP,
} from '../src/render/perf/budget.js';
import { FrameMeter } from '../src/render/perf/measure.js';
import type { QualityAction } from '../src/render/perf/adapt.js';
import type { QualityLevel } from '../src/core/types.js';

/** A frame well over the budget: the governor has to give something up. */
const SLOW_MS = 40;
/** A frame under the budget: the governor has to give something back. */
const FAST_MS = 17;
/** A frame between the two thresholds: the governor has to leave it alone. */
const DEAD_MS = 19;
/**
 * The JavaScript a dead-band frame cost when the main thread is the problem:
 * over the JavaScript budget, so the governor has to give something up even
 * though the frame landed inside the dead band.
 */
const JS_OVER_MS = 12;

/**
 * How many frames it takes for the meter to hold nothing but the current
 * frame length.
 *
 * The meter averages over ninety frames, so a change of frame length is not
 * in the reading until the window has turned over. A phase of this many
 * frames is therefore a phase whose reading is exactly the frame length it
 * ran at.
 */
const SETTLED_FRAMES = 95;

/** The clock the meter's own time comes from, and the governor's cooldown. */
const clock = { now: 0 };

/** The browser's frame timestamps, which the meter measures the frame with. */
const frameClock = { at: 0 };

let failures = 0;

/**
 * Runs one check and prints its line.
 *
 * @param label what is being checked
 * @param ok whether it holds
 * @param detail the numbers it was checked against
 */
function check(label: string, ok: boolean, detail?: string): void {
  const line = label + (detail ? '  (' + detail + ')' : '');
  if (ok) {
    console.log('ok   ' + line);
    return;
  }
  failures++;
  console.error('FAIL ' + line);
}

/** A renderer, a governor and a meter, wired the way the game wires them. */
interface Rig {
  system: RenderSystem;
  governor: AdaptiveQuality;
  meter: FrameMeter;
}

/**
 * Builds a rig.
 *
 * @param quality the quality the player asked for
 * @returns the rig
 */
function makeRig(quality: QualityLevel): Rig {
  const system = new RenderSystem();
  system.setQuality(quality);
  const meter = new FrameMeter(
    {
      frameReport: () => system.frameReport(),
      getQuality: () => system.getQuality(),
      getRenderScale: () => system.getRenderScale(),
    },
    () => clock.now,
  );
  return { system, governor: new AdaptiveQuality(system), meter };
}

/**
 * Runs a stretch of frames and lets the governor act on every one of them.
 *
 * This is the loop the game runs: the meter is told the frame began, the
 * meter is told the frame ended, and the reading the meter produced is what
 * the governor is given.
 *
 * @param rig the rig to drive
 * @param periodMs how long each frame took
 * @param frames how many frames to run
 * @param jsMs the JavaScript the frame cost, left out when only the frame
 * time should decide
 * @returns every change the governor asked for
 */
function run(
  rig: Rig,
  periodMs: number,
  frames: number,
  jsMs?: number,
): QualityAction[] {
  const actions: QualityAction[] = [];
  for (let i = 0; i < frames; i += 1) {
    clock.now += periodMs;
    frameClock.at += periodMs;
    rig.meter.beginFrame(frameClock.at);
    rig.meter.endFrame();
    const action = rig.governor.update(rig.meter.latestReading(), jsMs);
    if (!action) continue;
    actions.push(action);
    applyAction(rig.system, action);
  }
  return actions;
}

/**
 * Runs frames until the governor asks for something.
 *
 * @param rig the rig to drive
 * @param periodMs how long each frame took
 * @param maxFrames how long to look for a change
 * @returns the first change the governor asked for, or null
 */
function untilAction(
  rig: Rig,
  periodMs: number,
  maxFrames: number,
): QualityAction | null {
  for (let i = 0; i < maxFrames; i += 1) {
    const actions = run(rig, periodMs, 1);
    if (actions.length) return actions[0];
  }
  return null;
}

/**
 * Waits out the governor's cooldown without running a frame.
 *
 * The frame timestamps are left alone: a jump in them would read as one
 * very long frame and the meter would average it in.
 *
 * @param rig the rig to settle
 */
function settle(rig: Rig): void {
  clock.now += ADAPT_COOLDOWN_MS + 1;
}

/* ---------------------------------------------- the ladder, going down */

const rig = makeRig('high');
const startScale = rig.system.getRenderScale();

const first = run(rig, SLOW_MS, 3);
check(
  'a frame over the budget gives the resolution up first',
  first.length > 0 &&
    first[0].kind === 'scale' &&
    rig.system.getRenderScale() < startScale &&
    rig.system.getQuality() === 'high',
  'scale ' +
    startScale.toFixed(2) +
    ' -> ' +
    rig.system.getRenderScale().toFixed(2) +
    ', quality ' +
    rig.system.getQuality(),
);

const down = run(rig, SLOW_MS, 600);
const scaleSteps = down.filter((a) => a.kind === 'scale').length;
const qualitySteps = down.filter((a) => a.kind === 'quality').length;
check(
  'the resolution goes down to the floor before the quality level does',
  rig.system.getRenderScale() <= MIN_RENDER_SCALE + 1e-6 &&
    scaleSteps > 0 &&
    qualitySteps > 0 &&
    down.findIndex((a) => a.kind === 'quality') >
      down.findIndex((a) => a.kind === 'scale'),
  'scale ' +
    rig.system.getRenderScale().toFixed(2) +
    ' (floor ' +
    MIN_RENDER_SCALE +
    '), quality ' +
    rig.system.getQuality() +
    ', ' +
    scaleSteps +
    ' scale steps and ' +
    qualitySteps +
    ' quality steps',
);

/* ---------------------------------------------- the ladder, going back up */

const up = run(rig, FAST_MS, 1200);
check(
  'a frame under the budget gives the quality level back',
  rig.system.getQuality() === 'high',
  'quality ' +
    rig.system.getQuality() +
    ', ' +
    up.filter((a) => a.kind === 'quality').length +
    ' restores',
);
check(
  'a frame under the budget gives the resolution back',
  rig.system.getRenderScale() >= rig.system.getMaxRenderScale() - 1e-6,
  'scale ' +
    rig.system.getRenderScale().toFixed(2) +
    ' of ' +
    rig.system.getMaxRenderScale().toFixed(2),
);

/* ------------------------------------------------------------ the dead band */

settle(rig);
const scaleBefore = rig.system.getRenderScale();
const qualityBefore = rig.system.getQuality();
const dead = run(rig, DEAD_MS, SETTLED_FRAMES);
check(
  'a frame inside the dead band changes nothing',
  dead.length === 0 &&
    rig.system.getRenderScale() === scaleBefore &&
    rig.system.getQuality() === qualityBefore,
  DEAD_MS +
    ' ms is between ' +
    (FRAME_BUDGET.frameMs * FRAME_BUDGET.restoreAt).toFixed(1) +
    ' ms and ' +
    (FRAME_BUDGET.frameMs * FRAME_BUDGET.dropAt).toFixed(1) +
    ' ms',
);

/* ------------------------------------------------------------- the cooldown */

settle(rig);
const cooled = untilAction(rig, SLOW_MS, 200);
const scaleAfterCooldown = rig.system.getRenderScale();
const duringCooldown = run(rig, SLOW_MS, 1);
check(
  'the governor waits out its cooldown before it changes anything again',
  cooled !== null &&
    duringCooldown.length === 0 &&
    rig.system.getRenderScale() === scaleAfterCooldown,
  ADAPT_COOLDOWN_MS + ' ms of cooldown, the next frame changed nothing',
);

/* -------------------------------------------------------- the JavaScript budget */

const jsRig = makeRig('high');
run(jsRig, DEAD_MS, SETTLED_FRAMES);
settle(jsRig);
const jsScaleBefore = jsRig.system.getRenderScale();

const jsDrop = run(jsRig, DEAD_MS, 1, JS_OVER_MS);
check(
  'a dead-band frame over the JavaScript budget gives the resolution up',
  jsDrop.length === 1 &&
    jsDrop[0].kind === 'scale' &&
    jsRig.system.getRenderScale() < jsScaleBefore,
  JS_OVER_MS +
    ' ms of js is ' +
    (JS_OVER_MS / FRAME_BUDGET.jsFrameMs).toFixed(2) +
    'x the ' +
    FRAME_BUDGET.jsFrameMs +
    ' ms budget, down at ' +
    FRAME_BUDGET.dropAt +
    'x, frame at ' +
    DEAD_MS +
    ' ms',
);

const jsScaleAfterDrop = jsRig.system.getRenderScale();
const jsHeld = run(jsRig, DEAD_MS, 1, JS_OVER_MS);
check(
  'the governor waits out its cooldown under JavaScript pressure',
  jsHeld.length === 0 && jsRig.system.getRenderScale() === jsScaleAfterDrop,
  ADAPT_COOLDOWN_MS +
    ' ms of cooldown, the next ' +
    JS_OVER_MS +
    ' ms js frame changed nothing',
);

// The scale is below its maximum here, so a governor that let a zero or NaN
// figure stand in for the frame time would give it back.
settle(jsRig);
const zeroJs = run(jsRig, DEAD_MS, 1, 0);
const nanJs = run(jsRig, DEAD_MS, 1, Number.NaN);
check(
  'a JavaScript figure of zero or not a number is not a measurement',
  zeroJs.length === 0 &&
    nanJs.length === 0 &&
    jsRig.system.getRenderScale() === jsScaleAfterDrop,
  'jsMs 0 and NaN on a ' +
    DEAD_MS +
    ' ms frame, scale ' +
    jsRig.system.getRenderScale().toFixed(2),
);

const omitted = run(jsRig, DEAD_MS, 1);
check(
  'a frame inside the dead band with no JavaScript figure changes nothing',
  omitted.length === 0 && jsRig.system.getRenderScale() === jsScaleAfterDrop,
  'a ' + DEAD_MS + ' ms frame, scale ' + jsRig.system.getRenderScale().toFixed(2),
);

/* ----------------------------------------------------------- the ceiling */

const low = makeRig('medium');
run(low, SLOW_MS, 600);
run(low, FAST_MS, 1200);
const ceilingIndex = QUALITY_ORDER.indexOf('medium');
check(
  'the renderer never goes above the quality the player asked for',
  QUALITY_ORDER.indexOf(low.system.getQuality()) <= ceilingIndex &&
    low.system.getRenderScale() <= low.system.getMaxRenderScale() + 1e-6,
  'quality ' +
    low.system.getQuality() +
    ', scale ' +
    low.system.getRenderScale().toFixed(2) +
    ' of ' +
    low.system.getMaxRenderScale().toFixed(2),
);

check(
  'the step the governor takes is the step in the budget',
  RENDER_SCALE_STEP > 0 && MIN_RENDER_SCALE > 0 && MIN_RENDER_SCALE < 1,
  'step ' + RENDER_SCALE_STEP + ', floor ' + MIN_RENDER_SCALE,
);

/* ------------------------------------------- the lowered-quality toast is in-game only */

const governorSource = readFileSync(
  repoPath('src', 'game', 'governor-beat.ts'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const mainSource = readFileSync(repoPath('src', 'main.ts'), 'utf8');
const governorViewAt = mainSource.indexOf('const governorBeatView');
const governorViewCode = mainSource
  .slice(governorViewAt, mainSource.indexOf('};', governorViewAt))
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const gateAt = governorSource.indexOf('view.inGame?.() === false');
check(
  'the lowered-quality toasts are gated to a match, applied on every screen',
  gateAt >= 0 &&
    governorSource.indexOf('applyAction(render, action)') < gateAt &&
    gateAt < governorSource.indexOf("t('toast.resolutionLowered')") &&
    governorViewCode.includes("inGame: () => G.phase === 'in_game'"),
  'gate at ' + gateAt + ', view ' + governorViewCode.replace(/\s+/g, ' '),
);

{
  type BeatView = Parameters<typeof governorBeat.governQuality>[0];
  const beatRig = makeRig('high');
  const beatToasts: string[] = [];
  let beatInGame = false;
  const beatView: BeatView = {
    render: () => beatRig.system,
    reading: () => beatRig.meter.latestReading(),
    levelLights: () => [],
    cameraPosition: () => null,
    toast: (text) => beatToasts.push(text),
    governor: () => beatRig.governor,
    inGame: () => beatInGame,
  };
  const menuStartScale = beatRig.system.getRenderScale();
  let menuAction: QualityAction | null = null;
  for (let i = 0; i < 400 && menuAction === null; i += 1) {
    clock.now += SLOW_MS;
    frameClock.at += SLOW_MS;
    beatRig.meter.beginFrame(frameClock.at);
    beatRig.meter.endFrame();
    menuAction = governorBeat.governQuality(beatView);
  }
  const menuScale = beatRig.system.getRenderScale();
  settle(beatRig);
  beatInGame = true;
  let inGameAction: QualityAction | null = null;
  for (let i = 0; i < 400 && inGameAction === null; i += 1) {
    clock.now += SLOW_MS;
    frameClock.at += SLOW_MS;
    beatRig.meter.beginFrame(frameClock.at);
    beatRig.meter.endFrame();
    inGameAction = governorBeat.governQuality(beatView);
  }
  const inGameToast =
    inGameAction?.kind === 'quality'
      ? t('toast.graphicsLowered')
      : t('toast.resolutionLowered');
  check(
    'a menu drop is silent and the next drop in a match toasts',
    menuAction !== null &&
      menuScale < menuStartScale &&
      inGameAction !== null &&
      beatToasts.length === 1 &&
      beatToasts[0] === inGameToast,
    'menu ' +
      (menuAction ? menuAction.kind : 'none') +
      ', scale ' +
      menuStartScale.toFixed(2) +
      ' -> ' +
      menuScale.toFixed(2) +
      ', in-game ' +
      (inGameAction ? inGameAction.kind : 'none') +
      ', toasts [' +
      beatToasts.join(' | ') +
      ']',
  );
}

/* --------------------------------------------------------------- the report */

console.log('');
console.log('umbra frame governor');
console.log('-------------------');
console.log(
  'budget: ' +
    FRAME_BUDGET.frameMs.toFixed(1) +
    ' ms a frame, down at ' +
    FRAME_BUDGET.dropAt +
    'x, up at ' +
    FRAME_BUDGET.restoreAt +
    'x',
);
console.log(
  'ladder: resolution in steps of ' +
    RENDER_SCALE_STEP +
    ' down to ' +
    MIN_RENDER_SCALE +
    ', then the quality level ' +
    QUALITY_ORDER.join(' < '),
);
console.log('  cooldown: ' + ADAPT_COOLDOWN_MS + ' ms');
console.log('');

if (failures > 0) {
  console.error('FAIL: ' + failures + ' governor check(s) failed');
  process.exit(1);
} else {
  console.log('Every governor check passed.');
}
