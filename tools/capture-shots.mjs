/**
 * Capture the game's screens on a hosted runner.
 *
 * The laptop this project is developed on has no GPU, so a browser here renders in
 * software at about one frame a second. Every visual check therefore happens on
 * GitHub Actions, where the shots are written to e2e-artifacts/shots and uploaded
 * as a build artifact.
 *
 * Usage: node tools/capture-shots.mjs [outDir]
 */

import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';
const OUT = process.argv[2] ?? join(process.cwd(), 'e2e-artifacts', 'shots');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * How much game time the ghost shot waits for the ghost to manifest.
 *
 * The runner renders in software, so the game's clock runs far behind the
 * wall clock: the frame loop clamps the step to 0.05 s, so a second of game
 * time is twenty frames, and twenty frames on a machine that draws one frame
 * a second is twenty seconds of waiting. A capture that waits in wall clock
 * is therefore waiting for a fraction of the night it thinks it is waiting
 * for, and the ghost's own patience - ninety seconds of game time - is never
 * going to arrive inside a thirty second window.
 *
 * The budget is in game seconds because that is the clock the ghost's own
 * patience runs on: a ghost that the beam is holding still is let go after a
 * moment of game time, and the capture has to outlast that moment.
 */
const GHOST_GAME_SECONDS = 20;

/**
 * The wall-clock backstop for that wait.
 *
 * Thirty frames a game second: the dt clamp (0.05 s) makes a game second
 * cost twenty frames, and the software renderer draws about one frame a
 * second, so a game second costs roughly twenty wall seconds — with
 * margin, because at 0.9 fps the old twenty-per-second factor gave the
 * 20 s budget only ~400 s against ~444 s needed (CI 51589377033). The
 * backstop is what stops a stalled renderer from waiting for ever, and
 * it is only ever reached when the ghost is never going to manifest.
 */
const GHOST_WALL_MS = GHOST_GAME_SECONDS * 30_000;

/**
 * How dark the torch-off room has to be, as mean 0..255 luma over the frame.
 *
 * Calibrated on CI 51497098596: with practicals+moon graded torch-off the
 * room measured 9.3 (torch-on 38.1, before grading 32.0). The bound stays
 * at 12: near-black with margin for lamp-heavy rooms, and the 4x-darker
 * ratio against torch-on does the real work.
 */
const DARK_ROOM_MAX_LUMA = 12;

/** The torch-off mean has to be at least this many times darker than torch-on. */
const DARK_ROOM_RATIO = 4;

const browser = await chromium.launch({
  // Two software contexts at ~1 fps can take minutes to come up; the
  // default 30 s launch timeout starved the coop guest boot (CI
  // 51696726391: waitForFunction 30000ms while host opened fine).
  timeout: 300_000,
  headless: true,
  args: [
    // Chromium ignores '--use-gl=swiftshader'; the software GL path is ANGLE
    // with the SwiftShader backend.
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    // A container's /dev/shm is small and a renderer that fills it crashes.
    '--disable-dev-shm-usage',
    '--no-sandbox',
    // Fake devices so the microphone path can be exercised headlessly.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
});

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const problems = [];
let closing = false;
// The problems are printed the moment they happen and are left where the
// page can be asked about them: a capture that dies on a timeout has to say
// what the page said before it died.
const note = (text) => {
  problems.push(text);
  console.log('PAGE PROBLEM: ' + text);
  // The page is asked for the problems when it is diagnosed, so the copy
  // that is asked for is the copy that is kept.
  page
    .evaluate((list) => {
      window.__problems = list;
    }, problems.slice())
    .catch(() => {
      /* the page may not be ready yet */
    });
};
page.on('pageerror', (e) => note('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') note('console: ' + m.text().slice(0, 300));
});
page.on('crash', () => note('page crashed'));
page.on('close', () => {
  if (!closing) note('page closed');
});
browser.on('disconnected', () => {
  if (!closing) note('browser disconnected');
});

// Backstop: the capture flow below is top-level awaited code, so a throw
// outside the guarded helpers (launch, navigation, mkdir) would otherwise
// crash with a bare stack and no name. Name it fatal and keep the nonzero
// exit Node would have produced anyway.
process.on('unhandledRejection', (err) => {
  console.error('fatal: unhandled rejection: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});

const ask = async (label, fn, arg) => {
  try {
    // Bounded: an evaluate against a busy renderer main thread has no
    // timeout of its own and would hang the whole capture — and every poll
    // built on ask — until the job cap kills it without naming the shot.
    // Racing it against the same 30 s bound as the other waits here keeps
    // that loud; the abandoned evaluate is ignored by the race.
    return await Promise.race([
      page.evaluate(fn, arg),
      wait(30_000).then(() => {
        throw new Error('timed out after 30000ms');
      }),
    ]);
  } catch (err) {
    note('could not ask the page for ' + label + ': ' + String(err).split('\n')[0]);
    return null;
  }
};

const press = async (key) => {
  try {
    await page.keyboard.press(key);
  } catch (err) {
    note('could not press ' + key + ': ' + String(err).split('\n')[0]);
  }
};

/**
 * What the page looks like right now: which screens are open, and which of
 * the game's systems are there at all.
 */
const diagnose = async (label) => {
  const state = await ask('diagnose ' + label, () => {
    const g = window.__umbra;
    const screens = [...document.querySelectorAll('.screen')].map(
      (el) => el.id + (el.classList.contains('active') ? '*' : ''),
    );
    return {
      screens,
      ui: !!g?.G?.ui,
      economy: !!g?.G?.economy,
      money: g?.G?.economy?.money ?? null,
      tools: g?.G?.toolCatalogue?.length ?? -1,
      phase: g?.G?.phase ?? null,
      // The in-game clock: the game's own seconds, not the wall clock. On the
      // runner the two are nothing alike, so a picture of the game without
      // this number on it cannot say what part of the night it is of.
      clock: g?.G?.contractElapsed ?? null,
      // The ghost, and what is holding it still if anything is.
      ghost: g?.G?.ghost
        ? {
            id: g.G.ghost.ghostId,
            mode: g.G.ghost.state?.mode ?? null,
            visible: g.G.ghost.state?.visible ?? null,
            frozenBy: g.G.ghost.frozenBy ?? null,
          }
        : null,
      problems: window.__problems ?? [],
    };
  });
  console.log('diagnose ' + label + ' ' + JSON.stringify(state));
  return state;
};

/**
 * What the page says about one of its screens.
 *
 * The boxes, the computed style of the panel, and what is under the pointer.
 * The runner's log is the only place any of this can be seen - the
 * development machine has no GPU and no browser may run there - so the
 * capture prints what the page reports and never a number it was not told.
 *
 * @param {string} label what the print is about
 * @param {string} screenId the screen to look at
 * @param {string} buttonId the button to point at
 * @returns {Promise<object>} what the page said
 */
const diagnoseScreen = async (label, screenId, buttonId) => {
  const state = await ask(
    'screen ' + label,
    ({ screenId, buttonId }) => {
      const screen = document.getElementById(screenId);
      const panel = screen?.querySelector('.panel') ?? null;
      const foot = panel?.querySelector('.panel-foot') ?? null;
      const button = document.getElementById(buttonId);
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          top: Math.round(r.top),
          left: Math.round(r.left),
          bottom: Math.round(r.bottom),
          right: Math.round(r.right),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      };
      // What is under the middle of an element, and whether it is the
      // element itself: a button with something painted over it is a button
      // the player cannot press.
      const under = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        if (!hit) return { found: false, id: '', cls: '', tag: '', inside: false };
        return {
          found: true,
          id: hit.id || '',
          cls: typeof hit.className === 'string' ? hit.className : '',
          tag: hit.tagName,
          inside: el.contains(hit),
        };
      };
      const style = panel ? window.getComputedStyle(panel) : null;
      const panelBox = box(panel);
      const insideViewportOf = (b) =>
        b !== null && b.top >= 0 && b.bottom <= window.innerHeight;
      const underButton = under(button);
      const underFoot = under(foot);
      const open = [...document.querySelectorAll('.screen')]
        .filter((el) => el.classList.contains('active'))
        .map((el) => el.id);

      // Why this screen is not painting anything. A black frame has to be
      // explainable from the log, and this is the explanation.
      const reasons = [];
      if (!screen) {
        reasons.push('there is no #' + screenId + ' in the page');
      } else if (!screen.classList.contains('active')) {
        reasons.push(
          '#' +
            screenId +
            ' is not the open screen (open: ' +
            (open.join(', ') || 'none') +
            ')',
        );
      }
      if (!panel) {
        reasons.push('there is no .panel in #' + screenId);
      } else {
        if (style?.display === 'none') reasons.push('the panel is display: none');
        if (style?.opacity === '0') reasons.push('the panel is fully transparent');
        if (style?.visibility === 'hidden') reasons.push('the panel is hidden');
        if (panelBox && (panelBox.width === 0 || panelBox.height === 0)) {
          reasons.push('the panel has no size');
        }
        if (panelBox && !insideViewportOf(panelBox)) {
          reasons.push('the panel is outside the viewport');
        }
      }
      if (button) {
        if (!underButton?.found) {
          reasons.push('nothing is at the centre of the button');
        } else if (!underButton.inside) {
          reasons.push(
            'something else is over the button (' +
              (underButton.id || underButton.cls || underButton.tag) +
              ')',
          );
        }
      } else {
        reasons.push('there is no #' + buttonId + ' in the page');
      }
      return {
        active: screen?.classList.contains('active') ?? false,
        // Every screen that is open: two panels on top of each other is a
        // panel nobody can read.
        open: [...document.querySelectorAll('.screen')]
          .filter((el) => el.classList.contains('active'))
          .map((el) => el.id),
        phase: window.__umbra?.G?.phase ?? null,
        heading:
          screen?.querySelector('h2')?.textContent?.trim() ??
          screen?.querySelector('.panel-head h2')?.textContent?.trim() ??
          '',
        buttonLabel: button?.textContent?.trim() ?? '',
        screenBox: box(screen),
        panelBox,
        footBox: box(foot),
        buttonBox: box(button),
        display: style?.display ?? '',
        opacity: style?.opacity ?? '',
        visibility: style?.visibility ?? '',
        transform: style?.transform ?? '',
        zIndex: style?.zIndex ?? '',
        insideViewport:
          panelBox !== null &&
          panelBox.top >= 0 &&
          panelBox.bottom <= window.innerHeight,
        underButton: underButton
          ? underButton.id || underButton.cls || underButton.tag
          : null,
        underFoot: underFoot ? underFoot.id || underFoot.cls || underFoot.tag : null,
        buttonIsUnderneath: underButton ? underButton.inside : null,
        reason:
          reasons.length > 0 ? reasons.join('; ') : 'the screen is open and painted',
      };
    },
    { screenId, buttonId },
  );
  console.log('screen ' + label + ' ' + JSON.stringify(state, null, 2));
  return state;
};

await mkdir(OUT, { recursive: true });

let n = 0;
let shots = 0;
/** The bytes of the last screenshot taken, for the frame itself to judge. */
let lastCapture = null;
/**
 * Take the shot.
 *
 * The number is the shot's place in the list and never moves: a shot whose
 * subject was not there is still taken, so the artifacts are the same
 * pictures whatever the game did, and the picture that shows nothing is the
 * evidence of it. A shot added after the original list passes its own number
 * so it can be photographed in-world without moving an existing picture.
 *
 * @param {string} name the name of the shot
 * @param {number} [number] explicit file number for an added shot
 * @param {import('@playwright/test').Page} [target] the page to photograph
 * @returns {Promise<string>} the file it was written to
 */
const shot = async (name, number = ++n, target = page) => {
  lastCapture = null;
  const file = join(OUT, String(number).padStart(2, '0') + '-' + name + '.png');
  try {
    lastCapture = await target.screenshot({ path: file });
    shots += 1;
    console.log('shot', file);
  } catch (err) {
    const reason = String(err).split('\n')[0];
    note('could not take ' + name + ': ' + reason);
    // A screenshot that could not be written is a missing shot, not a page
    // problem: route it through missingSubjects so the run still exits
    // nonzero naming it, instead of passing with a hole in the artifact set.
    missingSubjects.push(name + ': screenshot could not be taken (' + reason + ')');
  }
  return file;
};

/**
 * Click something, and say when it could not be clicked.
 *
 * A click that times out is a reason the shot after it will be empty, so it
 * is reported rather than thrown: the capture has to go on and photograph
 * what the game is showing.
 *
 * @param {string} selector what to click
 * @returns {Promise<boolean>} whether it was clicked
 */
const click = async (selector) => {
  try {
    await page.click(selector, { timeout: 30_000 });
    return true;
  } catch (err) {
    note('could not click ' + selector + ': ' + String(err).split('\n')[0]);
    return false;
  }
};

/**
 * The phase the game is in.
 *
 * @returns {Promise<string>} the phase, or 'unknown'
 */
const currentPhase = async () => {
  try {
    const phase = await page.evaluate(() => {
      const g = window.__umbra;
      return g?.G?.phase ?? g?.G?.session?.match?.phase ?? null;
    });
    return phase === null || phase === undefined ? 'unknown' : String(phase);
  } catch {
    return 'unknown';
  }
};

/** The shots whose subject was not there when the picture was taken. */
const missingSubjects = [];

/**
 * Wait for the thing a shot is photographing.
 *
 * The page function answers true when the thing is there, and a sentence
 * when it is not - the sentence is the reason the shot would be empty, and
 * it is what the log says. A capture that quietly photographs nothing is
 * worse than no capture, so a shot that could not get its subject is
 * reported with the phase the game was in and the reason it was not there.
 *
 * @param {string} label the number and the name of the shot
 * @param {string} what the thing being photographed, in words
 * @param {Function} fn the page function
 * @param {number} timeout how long to wait for it, in milliseconds
 * @returns {Promise<boolean>} whether it was there
 */
const subject = async (label, what, fn, timeout = 30_000) => {
  const started = Date.now();
  let reason = 'it never appeared';
  while (Date.now() - started < timeout) {
    let answer;
    try {
      answer = await page.evaluate(fn);
    } catch (err) {
      answer = 'the page could not be asked: ' + String(err).split('\n')[0];
    }
    if (answer === true) return true;
    if (typeof answer === 'string') reason = answer;
    await wait(250);
  }
  const phase = await currentPhase();
  const said =
    label +
    ': ' +
    what +
    ' was not there (' +
    reason +
    '); the game was in phase ' +
    phase;
  missingSubjects.push(said);
  note(said);
  return false;
};

/**
 * Is anything painted over the screen the capture is about to photograph?
 *
 * The studio's notes say a toast appears over the menu: it is the renderer's
 * own adaptive-resolution notice, and it belongs to the interface lane. The
 * capture cannot fix it, but it can say what it was and that it was there,
 * so the next runner proves it instead of passing a picture with a notice
 * nobody wrote down.
 *
 * @param {string} label the screen being photographed
 * @returns {Promise<object>} what was over it
 */
const overlayToast = async (label) => {
  const toast = await ask('the toast over ' + label, () => {
    const el = document.getElementById('toast');
    if (!el) return null;
    if (!el.classList.contains('show')) return { shown: false };
    return {
      shown: true,
      text: (el.textContent ?? '').trim().slice(0, 120),
      top: Math.round(el.getBoundingClientRect().top),
    };
  });
  if (toast?.shown) {
    note(
      label +
        ': a toast is painted over the screen — "' +
        toast.text +
        '", ' +
        toast.top +
        ' px from the top',
    );
  }
  return toast;
};

/**
 * The investigator's torch, set rather than toggled.
 *
 * The key press needs the pointer lock and the game to be listening, and a
 * capture that cannot be sure of the torch's state cannot photograph
 * anything that depends on it: the beam on the ghost is what holds a ghost
 * that cannot move in light, so the capture has to know which way it is
 * pointing. So the state is written and then read back.
 *
 * @param {boolean} on whether the torch is on
 * @returns {Promise<object>} what the page says the torch is doing
 */
const setTorch = async (on) => {
  const state = await ask(
    'the torch ' + (on ? 'on' : 'off'),
    (on) => {
      const player = window.__umbra?.player;
      if (!player) return null;
      player.flashlightOn = on;
      return {
        flashlightOn: player.flashlightOn === true,
        // The battery is reported with it: a torch that the game says is
        // empty is not the torch the picture shows.
        battery: Math.round(player.battery ?? -1),
      };
    },
    on,
  );
  console.log('torch ' + (on ? 'on' : 'off') + ' ' + JSON.stringify(state));
  return state;
};

/**
 * The mean luminance of a screenshot, 0..255, measured in the page.
 *
 * The browser's own image decoder turns the PNG bytes into pixels on a 2D
 * canvas, so the capture needs no PNG decoder of its own, and the number
 * judges the artifact a reader is shown, HUD and all. Rec. 709 luma is
 * averaged over every pixel of the frame.
 *
 * @param {string} label what the measurement is about
 * @param {*} png the screenshot bytes, or null
 * @returns {Promise<object|null>} mean/max/width/height, or null
 */
const frameLuma = async (label, png) => {
  if (!png) return null;
  const measured = await ask(
    'the luminance of ' + label,
    async (base64) => {
      const binary = window.atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const bitmap = await window.createImageBitmap(
        new Blob([bytes], { type: 'image/png' }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let sum = 0;
      let max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const luma = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        sum += luma;
        if (luma > max) max = luma;
      }
      const count = px.length / 4;
      return {
        width: bitmap.width,
        height: bitmap.height,
        mean: Math.round((sum / count) * 100) / 100,
        max: Math.round(max * 10) / 10,
      };
    },
    png.toString('base64'),
  );
  console.log('luma ' + label + ' ' + JSON.stringify(measured));
  return measured;
};

/**
 * Wait for the ghost to manifest, and say what was in the way if it does not.
 *
 * The wait is in the game's own seconds and not in the wall clock: the
 * runner renders in software, so the game clock runs far behind the wall
 * clock, and a wall-clock wait waits for a fraction of the night it thinks
 * it is waiting for. The wall clock is only the backstop that stops a
 * stalled renderer from waiting for ever.
 *
 * When the ghost does not manifest, the message says what mode it was in,
 * what was holding it still, and how much of the night was waited, so the
 * next run proves the answer instead of guessing at it.
 *
 * @param {string} label the number and the name of the shot
 * @param {number} gameBudget how much game time to wait for, in seconds
 * @param {number} wallCeiling the wall-clock backstop, in milliseconds
 * @returns {Promise<boolean>} whether the ghost manifested
 */
const waitForGhost = async (label, gameBudget, wallCeiling) => {
  const started = Date.now();
  const first = await ask('the ghost at the start of the wait', () => {
    const g = window.__umbra;
    return {
      clock: g?.G?.contractElapsed ?? null,
      mode: g?.G?.ghost?.state?.mode ?? null,
    };
  });
  const from = first?.clock ?? 0;
  let last = first;
  let reason = 'it never appeared';
  while (Date.now() - started < wallCeiling) {
    const now = await ask('the ghost', () => {
      const g = window.__umbra;
      const ghost = g?.G?.ghost;
      if (!ghost) return { why: 'there is no ghost' };
      if (window.__ghostSpotError) return { why: window.__ghostSpotError };
      const camera = g.G.render?.camera;
      const body = g.G.ghostAvatar?.group;
      if (!camera || !body) {
        return { why: 'the ghost has no body in front of the camera' };
      }
      if (!body.visible) return { why: 'the ghost body is not being drawn' };
      camera.updateMatrixWorld();
      body.updateMatrixWorld(true);
      let inFrame = false;
      // Project each mesh's geometry bounding-box centre, not its object
      // origin: every ghost mesh sits at the group origin (the feet) with
      // the silhouette baked into vertices, while the camera aims at the
      // floating body's centre ~0.93 m higher (see the staging below), so
      // the origins project below the gate at every radius and the wait
      // could never pass (CI 51589377033: feet NDC y -0.506 at r=2.6,
      // bbox centre +0.037).
      body.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        if (!bb) return;
        const c = bb.min
          .clone()
          .add(bb.max)
          .multiplyScalar(0.5)
          .applyMatrix4(o.matrixWorld);
        if (c.distanceTo(camera.position) > 4) return;
        const v = c.clone().project(camera);
        if (Math.abs(v.x) <= 0.35 && Math.abs(v.y) <= 0.35) inFrame = true;
      });
      return {
        clock: g.G.contractElapsed ?? null,
        mode: ghost.state?.mode ?? null,
        visible: ghost.state?.visible === true,
        frozenBy: ghost.frozenBy ?? null,
        inFrame,
        why: inFrame ? null : 'the ghost is not in the middle of the frame',
      };
    });
    last = now;
    if (now?.why) {
      reason = now.why;
    } else if (now?.visible && now?.inFrame) {
      return true;
    }
    const played = (now?.clock ?? 0) - from;
    if (played >= gameBudget) {
      reason =
        'the ghost was still ' +
        (now?.mode ?? 'unknown') +
        (now?.frozenBy ? ', held by the ' + now.frozenBy : '') +
        ', visible ' +
        (now?.visible === true) +
        ', inFrame ' +
        (now?.inFrame === true) +
        (now?.why ? ' (' + now.why + ')' : '') +
        ', after ' +
        played.toFixed(1) +
        ' s of game time';
      break;
    }
    await wait(250);
  }
  const phase = await currentPhase();
  const said =
    label +
    ': the ghost, manifested and in sight, was not there (' +
    reason +
    '); the game was in phase ' +
    phase +
    ', and the game clock stood at ' +
    (last?.clock ?? 'unknown') +
    ' s';
  missingSubjects.push(said);
  note(said);
  return false;
};

/**
 * Get the pointer locked again before an in-world shot.
 *
 * Shot 04 locks for free: Start is a real button click, and the game answers
 * it with requestLock (main.ts:2366-2367). After that the capture only ever
 * closes things from the keyboard — Escape resumes from pause, Tab closes the
 * board — and the game's one re-request from those paths is refused (Chrome
 * cools down pointer lock after an Esc exit), so #lockhint (index.html:2009)
 * stays up, blurring and darkening every later in-world frame. The overlay
 * also sits on top of the canvas with no click handler of its own, so a click
 * on #scene never lands: the trusted mouse click below only buys the transient
 * activation, and the lock is then requested on #scene directly.
 *
 * If the lock still will not engage (headless refusal), the hint is hidden so
 * the frame stays judgeable, and the refusal is said out loud in the problems
 * list rather than swallowed.
 */
let lockFallbackWarned = false;
const ensurePointerLock = async (label) => {
  const isLocked = async () =>
    (await ask('pointer lock ' + label, () => document.pointerLockElement !== null)) ===
    true;
  if (await isLocked()) return true;
  try {
    await page.mouse.click(640, 360);
  } catch (err) {
    note('could not click the world for ' + label + ': ' + String(err).split('\n')[0]);
  }
  await ask('request pointer lock ' + label, () => {
    const scene = document.getElementById('scene');
    if (!scene) return false;
    try {
      const requested = scene.requestPointerLock();
      if (requested && requested.catch) requested.catch(() => {});
    } catch {
      /* the poll below is the judge */
    }
    return true;
  });
  const started = Date.now();
  while (Date.now() - started < 10_000) {
    if (await isLocked()) return true;
    await wait(250);
  }
  if (!lockFallbackWarned) {
    lockFallbackWarned = true;
    note(
      label +
        ': pointer lock never engaged (headless refusal?); hiding #lockhint so the shot stays judgeable',
    );
  }
  await ask('hide the lock hint ' + label, () => {
    const hint = document.getElementById('lockhint');
    if (hint) {
      hint.classList.remove('active');
      hint.style.display = 'none';
    }
    return true;
  });
  return false;
};

const SEED = process.env.UMBRA_SEED ?? '20251214';

await page.goto(BASE + '/?relay=' + encodeURIComponent(RELAY) + '&seed=' + SEED, {
  waitUntil: 'domcontentloaded',
  timeout: 120_000,
});
await page.waitForFunction(() => window.__umbra !== undefined, { timeout: 120_000 });
await wait(4000);
await subject(
  '01-menu',
  'the main menu',
  () => {
    const menu = document.getElementById('menu');
    if (!menu) return 'the page has no #menu';
    if (!menu.classList.contains('active')) return 'the menu is not the open screen';
    const button = document.getElementById('btn-create');
    if (!button) return 'the menu has no #btn-create';
    if (!button.textContent || !button.textContent.trim()) {
      return 'the create button has no label yet';
    }
    return true;
  },
  30_000,
);
await overlayToast('01-menu');
await shot('menu');

/**
 * The menu as a store-page hero: the building, its grounds, the van parked
 * outside and the moon, all in one frame with the wordmark still readable.
 *
 * The menu camera is exposed on G.menuCam and the lobby loop drifts around
 * it every frame; the hero pose replaces it for this shot (explicit number
 * 18, so the auto-numbered shots and 14-17 keep their files) and is put back
 * right after so the lobby keeps its room framing. If menuCam is ever not
 * exposed the capture leaves the camera on its own drift frame instead of
 * teleporting. The picture is taken whatever the in-page checks say, and
 * every missed subject is a named missing subject.
 */
// Stand on the grounds SW of the van and look across it at the facade:
// the old pose (-16, 31.5deg up) framed mostly sky — van projected to a
// 119x47px sliver at the frame bottom (CI 51589377033/51713612980).
// Probed against the generated menu level: van x609..765 y481..537 at
// this pose (156px wide, below the tagline), facade filling the right.
// The lobby adds its 0.45 m drift to z (menuTime reset to 0 by the shot).
const MENU_HERO_POSE = {
  x: -3,
  y: 1.7,
  z: -5,
  // Yaw -108 (probe-verified): van centred x518..670 with the facade
  // behind it, instead of the van buried under the button row at -98.
  // Pitch 19 drops the van to y~520..580, clear below the hint line
  // (~500) instead of behind the second button row (CI 51825818620
  // shot 18 at pitch 11: van a sliver behind HOW TO PLAY).
  yaw: (-108 * Math.PI) / 180,
  pitch: (19 * Math.PI) / 180,
};
const menuHeroFail = (what, why) => {
  const said = '18-menu-hero: ' + what + (why ? ' (' + why + ')' : '');
  missingSubjects.push(said);
  note(said);
};
const menuHero = await ask(
  'the 18-menu-hero frame',
  async (pose) => {
    const G = window.__umbra?.G;
    const render = G?.render;
    const camera = render?.camera;
    const scene = render?.scene;
    const level = G?.menuLevel;
    const out = {
      placed: false,
      menuCam: !!(G?.menuCam && typeof G.menuCam === 'object'),
      building: { present: false, why: 'the menu building is not there' },
      van: { present: false, inFrame: false, why: 'the van is not there' },
      moon: { present: false, why: 'the moon is not there' },
      wordmark: { present: false, why: '', text: '', rect: null },
      toast: { present: false, shown: false, overlap: false, text: '', rect: null },
    };
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const box = (r) => ({
      left: Math.round(r.left),
      top: Math.round(r.top),
      right: Math.round(r.right),
      bottom: Math.round(r.bottom),
    });
    if (G && render && camera && scene) {
      if (G.menuCam && typeof G.menuCam === 'object') {
        window.__menuHeroPrev = { cam: { ...G.menuCam }, time: G.menuTime };
        Object.assign(G.menuCam, pose);
        G.menuTime = 0;
        out.placed = true;
        // One rendered frame so the lobby loop applies the pose before measuring.
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      }
      camera.updateMatrixWorld(true);
      const group = level?.group;
      const wall = group?.getObjectByName('level:wall');
      if (!level || !group) {
        out.building.why = 'there is no menu level';
      } else if (
        group.parent !== scene ||
        scene.getObjectByName('level:wall') !== wall
      ) {
        out.building.why = 'the menu level is not in the scene';
      } else if (!wall || !wall.isMesh) {
        out.building.why = 'the menu level has no level:wall mesh';
      } else {
        out.building.present = true;
      }
      const spawn = level?.vanSpawn;
      const van = group?.getObjectByName('level:van');
      if (!spawn || !van) {
        out.van.why = 'the menu level has no level:van or vanSpawn';
      } else if (!van.visible) {
        out.van.why = 'level:van is hidden';
      } else if (!van.getObjectByName('level:van:body')) {
        out.van.why = 'level:van has no body mesh';
      } else {
        out.van.present = true;
        van.updateMatrixWorld(true);
        const centre = camera.position
          .clone()
          .set(spawn.x, spawn.y + 1, spawn.z)
          .project(camera);
        out.van.ndc = [r3(centre.x), r3(centre.y), r3(centre.z)];
        out.van.inFrame =
          Math.abs(centre.x) <= 0.9 &&
          Math.abs(centre.y) <= 0.9 &&
          centre.z > -1 &&
          centre.z <= 1;
        if (!out.van.inFrame) {
          out.van.why = 'vanSpawn centre projects to NDC ' + out.van.ndc.join(', ');
        }
      }
      const moon = scene.getObjectByName('sky:moon');
      if (!moon) {
        out.moon.why = 'the scene graph has no sky:moon';
      } else if (moon.parent !== scene) {
        out.moon.why = 'sky:moon is not attached to the scene';
      } else {
        out.moon.present = true;
        const mp = moon.getWorldPosition(camera.position.clone()).project(camera);
        out.moon.ndc = [r3(mp.x), r3(mp.y), r3(mp.z)];
      }
    }
    const menu = document.getElementById('menu');
    const brand = document.querySelector('#menu .brand');
    let brandRect = null;
    if (!brand) {
      out.wordmark.why = 'the page has no #menu .brand';
    } else {
      const text = (brand.textContent ?? '').trim();
      const rect = brand.getBoundingClientRect();
      const style = window.getComputedStyle(brand);
      brandRect = rect;
      out.wordmark.text = text.slice(0, 40);
      out.wordmark.rect = box(rect);
      const shown =
        !!menu?.classList.contains('active') &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0;
      out.wordmark.present = text.length > 0 && shown;
      if (!text) out.wordmark.why = 'the wordmark is empty';
      else if (!shown) out.wordmark.why = 'the wordmark is not visible';
    }
    const toast = document.getElementById('toast');
    if (toast) {
      const tr = toast.getBoundingClientRect();
      out.toast.present = true;
      out.toast.text = (toast.textContent ?? '').trim().slice(0, 80);
      out.toast.shown = toast.classList.contains('show');
      out.toast.rect = box(tr);
      out.toast.overlap = !!(
        brandRect &&
        brandRect.width > 0 &&
        brandRect.height > 0 &&
        tr.width > 0 &&
        tr.height > 0 &&
        tr.left < brandRect.right &&
        tr.right > brandRect.left &&
        tr.top < brandRect.bottom &&
        tr.bottom > brandRect.top
      );
    }
    return out;
  },
  MENU_HERO_POSE,
);
console.log('menu hero ' + JSON.stringify(menuHero));

/**
 * The hero shot must not photograph a projection of nothing.
 *
 * The checks above prove the building, van and moon project inside the
 * frame; they cannot see that fog erased them (bottom luma 6/255 at
 * density 0.04, CI 51589377033). So the shot PNG bytes are measured:
 * mean must clear the fog floor and the brightest pixels (lit windows,
 * moonlit roof edge) must exist at all. Thresholds sit well under the
 * fixed picture and above the erased one (mean 6, max 44).
 */
const heroBytes = await page.screenshot();
/**
 * Region luminance over a PNG's lower-centre band (the van/building zone
 * of the hero frame): the full-frame mean is propped up by the bright
 * wordmark, so only a region measure can see a dark-but-projecting scene
 * (CI 51696726391: full mean 14.0 passes; scene-only mean 8.6 does not).
 */
const regionLuma = async (label, png, box) => {
  if (!png) return null;
  const measured = await ask(
    'the region luminance of ' + label,
    async ({ base64, box }) => {
      const binary = window.atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const bitmap = await window.createImageBitmap(
        new Blob([bytes], { type: 'image/png' }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const x0 = Math.max(0, Math.floor(box.x0 * bitmap.width));
      const y0 = Math.max(0, Math.floor(box.y0 * bitmap.height));
      const x1 = Math.min(bitmap.width, Math.ceil(box.x1 * bitmap.width));
      const y1 = Math.min(bitmap.height, Math.ceil(box.y1 * bitmap.height));
      const px = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      let sum = 0;
      let max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const luma = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        sum += luma;
        if (luma > max) max = luma;
      }
      return {
        mean: Math.round((sum / (px.length / 4)) * 100) / 100,
        max: Math.round(max * 10) / 10,
      };
    },
    { base64: png.toString('base64'), box },
  );
  console.log('region luma ' + label + ' ' + JSON.stringify(measured));
  return measured;
};
const heroLuma = await frameLuma('18-menu-hero', heroBytes);
const heroRegion = await regionLuma('18-menu-hero scene band', heroBytes, {
  x0: 0.15,
  y0: 0.55,
  x1: 0.85,
  y1: 1.0,
});
await shot('menu-hero', 18);
if (
  (heroLuma && (heroLuma.mean < 10 || heroLuma.max < 70)) ||
  (heroRegion && (heroRegion.mean < 12 || heroRegion.max < 90))
) {
  const said =
    '18-menu-hero: the frame is erased (mean ' +
    (heroLuma?.mean ?? 'n/a') +
    ', max ' +
    (heroLuma?.max ?? 'n/a') +
    '; scene band mean ' +
    (heroRegion?.mean ?? 'n/a') +
    ', max ' +
    (heroRegion?.max ?? 'n/a') +
    '); subjects project but nothing is lit';
  missingSubjects.push(said);
  note(said);
}
await ask('restore the menu camera after 18-menu-hero', () => {
  const G = window.__umbra?.G;
  const prev = window.__menuHeroPrev;
  if (!G || !prev) return false;
  if (G.menuCam && typeof G.menuCam === 'object') {
    Object.assign(G.menuCam, prev.cam);
  } else {
    G.menuCam = prev.cam;
  }
  G.menuTime = prev.time;
  window.__menuHeroPrev = null;
  return true;
});
if (!menuHero) {
  menuHeroFail('the frame could not be checked', 'the page did not answer in 30 s');
} else {
  if (!menuHero.menuCam) {
    note(
      '18-menu-hero: G.menuCam is not exposed; photographed the existing menu drift frame instead of moving the camera',
    );
  }
  if (!menuHero.building.present) {
    menuHeroFail('the menu building is not in the scene', menuHero.building.why);
  }
  if (!menuHero.van.present) {
    menuHeroFail('the van is not in the scene', menuHero.van.why);
  } else if (!menuHero.van.inFrame) {
    menuHeroFail('the van is outside the frame', menuHero.van.why);
  }
  if (!menuHero.moon.present) {
    menuHeroFail('the moon is not in the scene graph', menuHero.moon.why);
  }
  if (!menuHero.wordmark.present) {
    menuHeroFail('the wordmark is not legible', menuHero.wordmark.why);
  }
  if (menuHero.toast.overlap) {
    menuHeroFail(
      'the toast overlaps the wordmark',
      'toast ' +
        JSON.stringify(menuHero.toast.rect) +
        ' "' +
        menuHero.toast.text +
        '" over wordmark ' +
        JSON.stringify(menuHero.wordmark.rect),
    );
  }
}

await click('#btn-create');
await subject(
  '02-lobby',
  'the lobby',
  () => {
    const lobby = document.getElementById('lobby');
    if (!lobby) return 'the page has no #lobby';
    if (!lobby.classList.contains('active')) return 'the lobby did not open';
    const start = document.getElementById('btn-start');
    if (!start) return 'the lobby has no #btn-start';
    if (!start.textContent || !start.textContent.trim()) {
      return 'the start button has no label yet';
    }
    return true;
  },
  30_000,
);
await wait(2500);
await diagnoseScreen('lobby', 'lobby', 'btn-start');
await overlayToast('02-lobby');

/**
 * The lobby's contract pickers.
 *
 * The location pills are an even two-column grid, and the objective pills
 * are the real control: the select behind them is a 1px value holder for
 * lobby-refresh and e2e selectOption, so measuring it says nothing. Measure
 * every objective pill's own box and require its label to fit
 * (scrollWidth <= clientWidth, scrollHeight <= clientHeight) inside the panel.
 */
const lobbyPicks = await ask('the lobby picker pills', () => {
  const pillBoxes = (id) => {
    const group = document.getElementById(id);
    if (!group) return null;
    const panel = group.closest('.panel');
    const pb = panel ? panel.getBoundingClientRect() : null;
    const scroller = group.closest('.panel-scroll');
    const sb = scroller ? scroller.getBoundingClientRect() : null;
    const pills = [...group.querySelectorAll('.pick')].map((pill) => {
      const r = pill.getBoundingClientRect();
      return {
        text: (pill.textContent ?? '').trim(),
        width: Math.round(r.width),
        scrollWidth: pill.scrollWidth,
        clientWidth: pill.clientWidth,
        scrollHeight: pill.scrollHeight,
        clientHeight: pill.clientHeight,
        inPanel: pb
          ? r.left >= pb.left - 1 &&
            r.right <= pb.right + 1 &&
            r.top >= pb.top - 1 &&
            r.bottom <= pb.bottom + 1
          : false,
        inScrollport: sb
          ? r.left >= sb.left - 1 &&
            r.right <= sb.right + 1 &&
            r.top >= sb.top - 1 &&
            r.bottom <= sb.bottom + 1
          : false,
      };
    });
    const style = window.getComputedStyle(group);
    return {
      display: style.display,
      columns:
        style.gridTemplateColumns === 'none'
          ? 0
          : style.gridTemplateColumns.split(/\s+/).filter(Boolean).length,
      pills,
    };
  };
  const objectiveSelect = document.getElementById('lobby-objective');
  const selectStyle = objectiveSelect ? window.getComputedStyle(objectiveSelect) : null;
  return {
    objective: pillBoxes('lobby-objective-picks'),
    map: pillBoxes('lobby-map-picks'),
    mapCount: document.getElementById('lobby-map')?.options.length ?? 0,
    selectActionable:
      !!selectStyle &&
      selectStyle.display !== 'none' &&
      selectStyle.visibility !== 'hidden',
  };
});
console.log('lobby picks', JSON.stringify(lobbyPicks));
const lobbyFail = (why) => {
  const said = '02-lobby: ' + why;
  missingSubjects.push(said);
  note(said);
};
if (!lobbyPicks) {
  lobbyFail('the lobby picker pills could not be measured');
} else {
  const { objective, map } = lobbyPicks;
  if (!objective || objective.pills.length === 0) {
    lobbyFail('there are no objective pills to measure');
  } else {
    // inPanel alone is blind: pills can sit inside the panel box yet be
    // clipped by the scrollport above the foot (CI 51725325056: pill 7
    // cut at the fold while inPanel read true). A pill counts as shown
    // only if it is geometrically inside the visible scroll region too.
    const clipped = objective.pills.filter(
      (p) =>
        !p.inPanel ||
        !p.inScrollport ||
        p.width <= 0 ||
        p.scrollWidth > p.clientWidth + 1 ||
        p.scrollHeight > p.clientHeight + 1,
    );
    if (clipped.length > 0) {
      lobbyFail(
        'the objective pill labels are clipped: ' +
          clipped
            .map(
              (p) =>
                '"' +
                p.text +
                '" ' +
                p.scrollWidth +
                'x' +
                p.scrollHeight +
                ' in ' +
                p.clientWidth +
                'x' +
                p.clientHeight +
                (p.inPanel ? '' : ' (outside the panel)'),
            )
            .join(', '),
      );
    }
  }
  if (!lobbyPicks.selectActionable) {
    lobbyFail('the hidden objective select is not actionable');
  }
  if (!map || map.pills.length === 0) {
    lobbyFail('there are no location pills');
  } else {
    const widths = map.pills.map((p) => p.width);
    const evenWidth = Math.max(...widths) - Math.min(...widths) <= 1;
    if (
      map.display !== 'grid' ||
      map.columns !== 2 ||
      map.pills.length !== lobbyPicks.mapCount ||
      !evenWidth
    ) {
      lobbyFail(
        'the location pills are not an even two-column grid: display ' +
          map.display +
          ', columns ' +
          map.columns +
          ', pills ' +
          map.pills.length +
          '/' +
          lobbyPicks.mapCount +
          ', widths ' +
          widths.join('+'),
      );
    }
  }
}
await shot('lobby');

await diagnose('before the shop');
await click('#btn-shop');
await wait(1500);
await diagnose('after the shop');
/**
 * The shop's whole catalogue is either inside the frame or reachable by a
 * scroll that says so. The 13 cards cannot all fit at 720p with their full
 * descriptions (five rows of ~181-228 px in a 418 px body), so the expected
 * second state is the cue: a sticky `::after` naming the scroll, and every
 * card able to be scrolled wholly into the body.
 */
await subject(
  '03-shop',
  'the truck shop',
  () => {
    const shop = document.getElementById('shop');
    if (!shop) return 'the page has no #shop';
    if (!shop.classList.contains('active')) return 'the shop did not open';
    const grid = document.getElementById('shop-grid');
    if (!grid) return 'the shop has no #shop-grid';
    const cards = [...grid.children];
    if (cards.length === 0) return 'the shop has nothing in it';
    const total = window.__umbra?.G?.toolCatalogue?.length ?? cards.length;
    if (cards.length !== total) {
      return 'the shop lists ' + cards.length + ' of ' + total + ' tools';
    }
    const scroller = grid.closest('.panel-scroll');
    if (!scroller) return 'the shop catalogue has no scroll body';
    const fits = scroller.scrollHeight <= scroller.clientHeight + 1;
    const sc = scroller.getBoundingClientRect();
    if (fits) {
      const clipped = cards.filter((card) => {
        const r = card.getBoundingClientRect();
        return (
          r.top < sc.top - 1 ||
          r.bottom > sc.bottom + 1 ||
          r.left < sc.left - 1 ||
          r.right > sc.right + 1
        );
      });
      if (clipped.length > 0) {
        return (
          'all ' + total + ' tools fit yet ' + clipped.length + ' card(s) are clipped'
        );
      }
      return true;
    }
    const cue = window.getComputedStyle(scroller, '::after');
    const cueText = (cue.content || '').replace(/^"|"$/g, '').trim();
    if (!cueText || cue.position !== 'sticky') {
      return 'the shop scrolls with no scroll cue';
    }
    if (Number(cue.opacity) < 0.5 || parseFloat(cue.height) <= 0) {
      return 'the shop scroll cue is not visible';
    }
    const wasTop = scroller.scrollTop;
    const maxTop = scroller.scrollHeight - scroller.clientHeight;
    const unreachable = [];
    for (const card of cards) {
      const top = card.getBoundingClientRect().top - sc.top + scroller.scrollTop;
      scroller.scrollTop = Math.max(0, Math.min(top, maxTop));
      const c = card.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      if (c.top < box.top - 1 || c.bottom > box.bottom + 1) {
        unreachable.push((card.querySelector('.nm')?.textContent ?? '').trim());
      }
    }
    scroller.scrollTop = wasTop;
    if (unreachable.length > 0) {
      return (
        'the shop scroll cannot show ' +
        unreachable.length +
        ' tool(s): ' +
        unreachable.join(', ')
      );
    }
    return true;
  },
  30_000,
);
await wait(1500);
await diagnoseScreen('shop', 'shop', 'btn-shop-close');
await shot('shop');
await click('#btn-shop-close');
await wait(600);

// A contract that has something to carry out of the building.
try {
  await page.selectOption('#lobby-objective', 'bone', { timeout: 30_000 });
} catch (err) {
  note('could not choose the bone objective: ' + String(err).split('\n')[0]);
}
await wait(500);

await click('#btn-start');
await subject(
  '04-hud',
  'the night in play',
  () => {
    const g = window.__umbra;
    if (!g) return 'the game is not there';
    const hud = document.getElementById('hud');
    if (!hud) return 'the page has no #hud';
    if (!hud.classList.contains('active')) return 'the hud is not up';
    if (!g.player) return 'there is no investigator';
    const stats = g.G?.render?.stats?.();
    if (!stats) return 'the renderer has no stats';
    if (!stats.calls) return 'nothing has been drawn yet';
    return true;
  },
  30_000,
);
await wait(7000);
await ensurePointerLock('04-hud');
await shot('hud');

/**
 * The pause menu.
 *
 * It is taken here, while the night is still being played: the menu only
 * opens during a contract, and a picture of a scene with no panel on it is
 * not a picture of the pause menu. The capture waits for the menu and says
 * so when it does not open, and the page is asked what it can see, so a
 * menu that paints nothing is described rather than guessed at.
 */
await press('Escape');
const paused = await subject(
  '05-pause',
  'the pause menu',
  () => {
    const pause = document.getElementById('pause');
    if (!pause) return 'the page has no #pause';
    if (!pause.classList.contains('active')) return 'the pause menu did not open';
    const button = document.getElementById('btn-leave-contract');
    if (!button) return 'the pause menu has no #btn-leave-contract';
    return true;
  },
  30_000,
);
await diagnoseScreen('pause', 'pause', 'btn-leave-contract');
await shot('pause');
// The menu is closed again, but only while it is open: an Escape with no
// menu on the screen closes the report instead, and the report is the
// next picture.
if (paused) {
  await press('Escape');
  await wait(1500);
}

/**
 * The objective: the thing the team has to carry out of the building.
 *
 * The investigator stands a couple of metres from it and looks at it, so the
 * photograph is of the object and not of the room it is in.
 */
// Poll for everything the placement below needs before asking once: the
// ask silently returns null when the item has not landed yet (the host
// publishes placement asynchronously), which used to leave the shot framed
// on wherever the investigator happened to stand while the existence poll
// after it still passed.
await subject(
  '06-objective-placement',
  'the objective placed in the world',
  () => {
    const g = window.__umbra;
    if (!g?.G?.objectives?.item?.pos) return 'there is no objective item yet';
    if (!g.player) return 'there is no investigator yet';
    if (!g.G.level) return 'there is no level yet';
    if (!g.G.render?.camera) return 'the renderer has no camera yet';
    return true;
  },
  30_000,
);
const objective = await ask('objective', () => {
  const g = window.__umbra;
  const item = g.G.objectives?.item;
  const player = g.player;
  const level = g.G.level;
  const camera = g.G.render?.camera;
  if (!item?.pos || !player || !level || !camera) return null;
  const ox = item.pos.x;
  const oy = item.pos.y;
  const oz = item.pos.z;
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  // Walk a step toward the objective, where the investigator can stand: the
  // objective is on the floor of a room, and half the time the middle of the
  // room is inside a wardrobe. 0.82 m (CTO round 2: the 1.05 m pose left
  // the bone a ~70 px token between the jars; closer makes it the subject
  // while the stand() eye height below keeps it clear of the toolbelt).
  let sx = ox - 0.82;
  let sz = oz;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = ox - Math.sin(a) * 0.82;
    const z = oz - Math.cos(a) * 0.82;
    if (!walkable(x, z)) continue;
    sx = x;
    sz = z;
    break;
  }
  // A crouched eye height, about 1.03 m above the floor: the body centre is
  // held 0.36 m above the objective's floor, and the standing eye offset is
  // 0.65 m (capsule half-height 0.69 + eyeOffset -0.04). Standing eye height
  // (1.66 m) needs pitch -0.8 to show a floor item at all, which turned the
  // photo into floorboards with a 70 px bone between the jars. From 1.03 m,
  // pitch -0.5 rad (-28.6 deg) puts the 44 cm bone around the lower middle
  // of the frame (~115 px tall along the view, wider across it), clear of
  // the toolbelt, with the room still visible above it.
  const stand = () => player.placeAt({ x: sx, y: oy + 0.36, z: sz });
  stand();
  // The hold is released before the investigator picks the objective up, or
  // it puts them back where they were.
  window.__objectiveHold = window.setInterval(stand, 16);
  // The same spot at standing height, restored when the hold is released so
  // the rest of the capture (pickup, opening view, shot 07) sees the pose it
  // saw before.
  window.__objectiveStand = { x: sx, y: oy + 1.01, z: sz };
  player.yaw = Math.atan2(-(ox - sx), -(oz - sz));
  // Looking down at the object: a positive pitch turns the camera up, so the
  // objective is below the investigator and the pitch is negative.
  player.pitch = -0.5;
  return { x: ox, y: oy, z: oz, sx, sz, pitch: -0.5, eyeAboveFloor: 1.03 };
});
console.log('objective pose', JSON.stringify(objective));
await ensurePointerLock('06-objective');
await subject(
  '06-objective',
  'the objective in the building',
  () => {
    const g = window.__umbra;
    if (!g?.G?.objectives?.item?.pos) return 'there is no objective in the world';
    return true;
  },
  30_000,
);
await wait(2500);
await shot('objective');
if (objective) {
  // Let the investigator go (standing on the floor again), then take the
  // objective.
  await ask('release the objective hold', () => {
    if (window.__objectiveHold) window.clearInterval(window.__objectiveHold);
    const stand = window.__objectiveStand;
    if (stand) window.__umbra?.player?.placeAt(stand);
  });
  await press('KeyE');
  await wait(2000);
}

/**
 * How much room the opening view has, in metres.
 *
 * The first frame decides what the player thinks of the game, so the capture
 * records how far the investigator can see before a wall stops them, and how
 * high the camera is standing.
 */
const opening = await ask('opening view', () => {
  const g = window.__umbra;
  const physics = g.G.physics;
  const camera = g.G.render?.camera;
  if (!physics || !camera) return null;
  const yaw = g.player?.yaw ?? 0;
  const eye = {
    x: camera.position.x,
    y: camera.position.y,
    z: camera.position.z,
  };
  // The camera looks down -Z, so forward = (-sin(yaw), 0, -cos(yaw)).
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const REACH = 14;
  const hit = physics.firstHitDistance(eye, {
    x: eye.x + fx * REACH,
    y: eye.y,
    z: eye.z + fz * REACH,
  });
  return {
    sight: Number.isFinite(hit) ? Math.round(hit * 10) / 10 : REACH,
    eyeY: Math.round(camera.position.y * 100) / 100,
  };
});
console.log('opening', JSON.stringify(opening));

/**
 * What a frame costs, and how long a frame really takes.
 *
 * The draw calls are the number that decides whether a browser can hold a frame
 * rate, and they do not depend on the machine. The frame time does, and the
 * runner renders in software, so it is only ever a lower bound.
 */
const cost = await ask('render cost', async () => {
  const g = window.__umbra;
  const stats = g.G.render?.stats?.() ?? null;
  const frames = [];
  await new Promise((resolve) => {
    let last = performance.now();
    let count = 0;
    const tick = () => {
      const now = performance.now();
      frames.push(now - last);
      last = now;
      count += 1;
      if (count >= 90) resolve(undefined);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  frames.sort((a, b) => a - b);
  const median = frames[Math.floor(frames.length / 2)] ?? 0;
  return { stats, medianFrameMs: Math.round(median * 10) / 10 };
});
console.log('render cost', JSON.stringify(cost));

/**
 * The camera looks down -Z, so facing a target is atan2(-dx, -dz).
 *
 * The pitch is levelled as well: the shot before this one looked at the
 * objective on the floor and left the camera pointing at the floorboards, so
 * the picture of the building was of the boards.
 */
const face = async (tx, tz, pitch = 0) => {
  await ask(
    'face the view',
    ([x, z, tilt]) => {
      const g = window.__umbra;
      const p = g.player;
      if (!p) return;
      p.yaw = Math.atan2(-(x - p.position.x), -(z - p.position.z));
      p.pitch = tilt;
    },
    [tx, tz, pitch],
  );
};

/**
 * Stand in one room and look INTO another: a same-storey room-entry
 * vista (round-16 contract, replacing the far-centre aim).
 *
 * Round 16 (07 bar-decision lane, measured): aiming at the far room's
 * CENTRE has no valid frame on the capture seed — 0 of 1473 candidates
 * both pass physics and clear the mesh bar, and all 11 old-contract
 * mesh clears end on exterior walls. The old verification also never
 * ran: it looked for a `.raycaster` on the camera/scene children,
 * which Three does not provide, so the subject proof silently skipped
 * its mesh check for rounds. The honest contract is room ENTRY: the
 * centre ray must reach INTO the far room's volume (hit point inside
 * its rect, on its storey) after travelling most of the gap.
 */
const viewSearch = await ask('view across the building', () => {
  window.__viewSpot = null;
  const g = window.__umbra;
  const level = g.G.level;
  const player = g.player;
  const physics = g.G.physics;
  const camera = g.G.render?.camera;
  const Raycaster = g.Raycaster;
  if (!level || !player || !physics || !camera || !Raycaster) return null;
  const rooms = level.rooms ?? [];
  if (rooms.length < 2) return null;
  const pool = rooms;
  // Walkability per storey: level.nav is the ground-floor grid; upper
  // floors live in navFloors. Fall back to nav when absent.
  const grids = level.navFloors ?? [level.nav];
  const walkableOn = (floor, x, z) => {
    const navF = grids[Math.min(floor, grids.length - 1)] ?? level.nav;
    if (!navF) return false;
    const cx = Math.floor((x - navF.origin.x) / navF.cell);
    const cz = Math.floor((z - navF.origin.z) / navF.cell);
    if (cx < 0 || cz < 0 || cx >= navF.width || cz >= navF.depth) return false;
    return !!navF.walkable[cz * navF.width + cx];
  };
  const props = level.props ?? [];
  const lamps = level.practicals ?? [];
  const scene = g.G.render?.scene;
  const V3 = camera.position.constructor;
  // Eye height above a floor once staged there: placeAt takes the
  // capsule-centre Y (floor + 1.01) and the camera sits at +0.65 over
  // it, i.e. floor + ~1.66. Verification uses the SAME pose staging
  // will use, so the proof and the picture can never disagree.
  const eyeAboveFloor = 1.66;
  const TARGET_FRACS = [0.18, 0.5, 0.82];
  const sameStorey = (a, b) => Math.abs(a.baseY - b.baseY) <= 0.8;
  const pairs = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = 0; j < pool.length; j++) {
      if (i === j) continue;
      const here = pool[i];
      const far = pool[j];
      if (!sameStorey(here, far)) continue;
      const d = Math.hypot(far.pos.x - here.pos.x, far.pos.z - here.pos.z);
      if (d < 6) continue;
      pairs.push({ here, far, d });
    }
  }
  pairs.sort((a, b) => b.d - a.d);
  let tested = 0;
  const topCands = [];
  // Deterministic collection: every same-storey pair (longest first),
  // 24 ring bearings in the near room, and a 3x3 target grid inside the
  // far room. NO physics reject gates collection (round-16 lesson: the
  // old reach>=gap-0.4 prefilter starved the search to tested=2, and
  // topCands only ever saw its survivors). Physics stays advisory via
  // the score's door terms; the mesh ray below is the gate.
  for (const pair of pairs) {
    const eyeYHere = pair.here.baseY + eyeAboveFloor;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = pair.here.pos.x + Math.sin(a) * 1.6;
      const z = pair.here.pos.z + Math.cos(a) * 1.6;
      if (!walkableOn(pair.here.floor, x, z)) continue;
      const far = pair.far;
      const targetY = far.baseY + 0.6;
      for (const tfx of TARGET_FRACS) {
        for (const tfz of TARGET_FRACS) {
          const tx = far.rect.minX + (far.rect.maxX - far.rect.minX) * tfx;
          const tz = far.rect.minZ + (far.rect.maxZ - far.rect.minZ) * tfz;
          const dx = tx - x;
          const dz = tz - z;
          const len = Math.hypot(dx, dz) || 1;
          const gap3 = Math.hypot(dx, targetY - eyeYHere, dz);
          if (len < 6 || gap3 < 6) continue;
          const fx = dx / len;
          const fz = dz / len;
          // Doorway preference (not a gate): a door the line passes near
          // scores; the toggle loop below opens it for the winner.
          const throughDoorWide = (level.doors ?? []).some((d) => {
            if (d.open === undefined) return false;
            if (Math.abs(d.pos.y - pair.here.baseY) > 0.8) return false;
            const px3 = d.pos.x - x;
            const pz3 = d.pos.z - z;
            const along3 = (px3 * dx + pz3 * dz) / len;
            if (along3 < 0.5 || along3 > len * 0.95) return false;
            const side3 = Math.abs(px3 * dz - pz3 * dx) / len;
            return side3 <= 0.5;
          });
          const candPitch = Math.atan2(targetY - eyeYHere, len);
          if (candPitch < -0.35 || candPitch > 0.25) continue;
          // Props on this storey inside the horizontal cone and within 14 m.
          let inView = 0;
          for (const prop of props) {
            if (Math.abs(prop.pos.y - pair.here.baseY) > 1.2) continue;
            const px = prop.pos.x - x;
            const pz = prop.pos.z - z;
            const pd = Math.hypot(px, pz);
            if (pd < 0.5 || pd > 14) continue;
            if ((px * fx + pz * fz) / pd < 0.86) continue;
            inView += 1;
          }
          // Depth: rooms the sight line passes through (same-storey only).
          const seen = new Set();
          for (let s = 0.5; s <= len; s += 1.2) {
            const qx = x + fx * s;
            const qz = z + fz * s;
            for (const r of pool) {
              if (Math.abs(r.baseY - pair.here.baseY) > 0.8) continue;
              if (
                qx >= r.rect.minX &&
                qx <= r.rect.maxX &&
                qz >= r.rect.minZ &&
                qz <= r.rect.maxZ
              ) {
                seen.add(r.id);
                break;
              }
            }
          }
          if (seen.size < 2) continue;
          // A ceiling lamp on the view axis blooms over the objective line.
          let lampOnAxis = 0;
          for (const lamp of lamps) {
            if (
              lamp.pos.y < pair.here.baseY + 1.5 ||
              lamp.pos.y > pair.here.baseY + 3.2
            )
              continue;
            const lx = lamp.pos.x - x;
            const lz = lamp.pos.z - z;
            const ld = Math.hypot(lx, lz);
            if (ld < 0.5 || ld > 16 || ld > len + 2) continue;
            const along = lx * fx + lz * fz;
            if (along <= 0) continue;
            const side = Math.abs(lx * fz - lz * fx);
            if (side / ld < 0.42 && Math.atan2(lamp.pos.y - eyeYHere, ld) < 0.62) {
              lampOnAxis += 1;
            }
          }
          const farLit = lamps.some(
            (l) =>
              l.pos.x >= far.rect.minX &&
              l.pos.x <= far.rect.maxX &&
              l.pos.z >= far.rect.minZ &&
              l.pos.z <= far.rect.maxZ &&
              l.pos.y > far.baseY &&
              l.pos.y < far.baseY + 4,
          );
          const score =
            inView * 1.0 +
            seen.size * 10.0 +
            Math.min(15, pair.d * 0.5) -
            lampOnAxis * 8.0 +
            (throughDoorWide ? 12 : 0) +
            (farLit ? 16 : 0) -
            Math.max(0, candPitch) * 18;
          topCands.push({
            score,
            x,
            z,
            pair,
            inView,
            farLit,
            throughDoorWide,
            roomsOnLine: seen.size,
            lampOnAxis,
            gap: len,
            gap3,
            eyeY: eyeYHere,
            target: { x: tx, y: targetY, z: tz },
            pitch: candPitch,
          });
        }
      }
    }
  }
  topCands.sort((a, b) => b.score - a.score);
  let best = topCands[0] ?? null;
  if (!best || !scene) return null;
  // Mesh verification (round 16): cast the real centre ray for
  // candidates in verification order (door-line first, see below),
  // from the exact pose staging will use
  // (eyeY = here floor + 1.66, yaw/pitch toward the grid target). A
  // candidate passes only when the first non-door-leaf hit lands
  // INSIDE the far room's volume after travelling at least 60% of the
  // 3D gap. The first pass wins; ties were pre-broken by score sort.
  // A missing Raycaster is fatal here (return null), never a silent
  // pass — that silent skip is what let wall frames through for rounds.
  const roomAtPoint = (p) =>
    pool.find(
      (r) =>
        p.x >= r.rect.minX &&
        p.x <= r.rect.maxX &&
        p.z >= r.rect.minZ &&
        p.z <= r.rect.maxZ &&
        p.y >= r.baseY &&
        p.y <= r.baseY + 2.8,
    ) ?? null;
  // Building-only cast list (run 52260437214 diagnosis): casting the
  // whole live scene put an unnamed 'Mesh' 0.6 m in front of every
  // candidate (bestRatio 0.16 over 3000 casts) — the local
  // investigator's own head/hands/torch sit at the eye and were
  // raycast hits. Probe6 cast level.group + exterior ground only,
  // which is the building the vista contract is about. Meshes only
  // (Sprites dereference raycaster.camera), rc.camera set regardless.
  // The exterior ground is a scene child named level:exterior:ground;
  // keep it out is wrong too (downward aims need a floor hit to fail
  // honestly), so include it by name.
  const vistaMeshes = [];
  const collectBuilding = (obj) => {
    obj.traverse((o) => {
      if (o.isMesh && o.visible !== false) vistaMeshes.push(o);
    });
  };
  if (level.group) collectBuilding(level.group);
  const exteriorGround = scene.getObjectByName('level:exterior:ground');
  if (exteriorGround?.isMesh) vistaMeshes.push(exteriorGround);
  const castAt = (cand) => {
    const savedPos = camera.position.clone();
    const savedQuat = camera.quaternion.clone();
    try {
      camera.position.set(cand.x, cand.eyeY, cand.z);
      const yaw = Math.atan2(-(cand.target.x - cand.x), -(cand.target.z - cand.z));
      camera.rotation.set(cand.pitch, yaw, 0, 'YXZ');
      camera.updateMatrixWorld(true);
      const rc = new Raycaster();
      rc.set(camera.position, camera.getWorldDirection(new V3()));
      rc.camera = camera;
      rc.far = 40;
      const hits = rc.intersectObjects(vistaMeshes, false);
      const first = hits.find(
        (h) =>
          h.object?.isMesh &&
          h.object?.visible !== false &&
          h.object?.name !== 'level:doorLeaves',
      );
      if (!first) return { reach: 40, hitRoom: null, hitName: 'none' };
      return {
        reach: first.distance,
        hitRoom: roomAtPoint(first.point),
        hitName: first.object?.name || first.object?.type || 'mesh',
      };
    } finally {
      camera.position.copy(savedPos);
      camera.quaternion.copy(savedQuat);
      camera.updateMatrixWorld(true);
    }
  };
  // Swung-leaf rejection (round 133): a leaf opened to theta still
  // crosses centre rays that pass near its hinge (run 52431318330:
  // 8/8 staged attempts stopped on level:doorLeaves at the doorway,
  // 1.9-4.8 m). Leaf geometry is analytic from doors.ts
  // leafMatrixAt: hinge at pos + (-width/2+JAMB) rotated by rotY,
  // leaf extends local +X by width-2*JAMB-0.01, up by
  // height-JAMB-0.02, rotated to rotY+theta when open. Test the
  // candidate ray against that quad (7 cm margin along the leaf);
  // a hit rejects the candidate before node staging ever tries it.
  const swungLeafBlocks = (cand, ids) => {
    const px0 = cand.x;
    const py0 = cand.eyeY;
    const pz0 = cand.z;
    const dx = cand.target.x - px0;
    const dy = cand.target.y - py0;
    const dz = cand.target.z - pz0;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const Dx = dx / dl;
    const Dy = dy / dl;
    const Dz = dz / dl;
    const JAMB = 0.085;
    const M = 0.07;
    for (const d of level.doors ?? []) {
      if (!ids.includes(d.id)) continue;
      const hingeOff = -d.width / 2 + JAMB;
      const cr = Math.cos(d.rotY);
      const sr = Math.sin(d.rotY);
      const hx = d.pos.x + hingeOff * cr;
      const hy = d.pos.y + 0.014;
      const hz = d.pos.z - hingeOff * sr;
      const a = d.rotY + (d.theta ?? 0);
      const ux = Math.cos(a);
      const uz = -Math.sin(a);
      const nx = -uz;
      const nz = ux;
      const denom = Dx * nx + Dz * nz;
      if (Math.abs(denom) < 1e-9) continue;
      const t = ((hx - px0) * nx + (hz - pz0) * nz) / denom;
      if (t <= 0) continue;
      const qx = px0 + Dx * t;
      const qy = py0 + Dy * t;
      const qz = pz0 + Dz * t;
      const along = (qx - hx) * ux + (qz - hz) * uz;
      const up = qy - hy;
      const leafL = d.width - 2 * JAMB - 0.01;
      const leafH = d.height - JAMB - 0.02;
      if (along >= -M && along <= leafL + M && up >= -0.02 && up <= leafH + 0.02) {
        return d.id;
      }
    }
    return null;
  };
  const leafSamples = [];
  let leafRejected = 0;
  let verified = null;
  let meshReach = null;
  let meshHit = null;
  let meshHitRoom = null;
  // Verify door-line candidates first, score order within each group,
  // and do not stop at an arbitrary count. Measured (probe6, capture
  // seed): 6945 rays, only 31 room-entry clears, and under the
  // seen-weighted score the clears rank past 400 — the first run's
  // topCands[0..399] were long multi-room lines whose rays die on
  // intermediate walls, so verification exhausted its cap before
  // reaching a valid foyer<->kitchen line. A clear ray must pass a
  // doorway at every wall, so throughDoorWide candidates go first;
  // the mesh cast stays the only gate. 3000 is a time bound, not a
  // quality bar: 400 casts took ~3 s in CI, and every door-line
  // candidate sits far inside the first 3000 of this order.
  const verifyOrder = [...topCands].sort(
    (a, b) =>
      Number(b.throughDoorWide === true) - Number(a.throughDoorWide === true) ||
      b.score - a.score,
  );
  const failSamples = [];
  let bestRatio = 0;
  // Collect up to 16 non-leaf passes (round 132): verification
  // excludes door leaves, but a leaf swung open to theta (0.22-1.15
  // rad by door) can still cross the centre ray near its hinge —
  // run 52422558484's png showed the ajar leaf centred in frame
  // while this cast passed at 12.4 m. Node side stages each pass,
  // swings its line doors, and re-proves WITH leaves; first pass
  // that clears its own swung leaves wins the shot.
  const passes = [];
  for (const cand of verifyOrder) {
    tested += 1;
    const { reach, hitRoom, hitName } = castAt(cand);
    const bar = Math.min(cand.gap3 * 0.6, cand.gap3 - 1);
    bestRatio = Math.max(bestRatio, reach / bar);
    if (reach >= bar && hitRoom?.id === cand.pair.far.id) {
      verified = cand;
      meshReach = Math.round(reach * 10) / 10;
      meshHit = hitName;
      meshHitRoom = hitRoom.id;
      const lineDoorIds = [];
      try {
        const bx = cand.target.x - cand.x;
        const bz = cand.target.z - cand.z;
        const bl = Math.hypot(bx, bz) || 1;
        for (const d of level.doors ?? []) {
          if (Math.abs(d.pos.y - cand.pair.here.baseY) > 0.8) continue;
          const px4 = d.pos.x - cand.x;
          const pz4 = d.pos.z - cand.z;
          const along4 = (px4 * bx + pz4 * bz) / bl;
          if (along4 < 0.5 || along4 > bl) continue;
          if (Math.abs(px4 * bz - pz4 * bx) / bl > 1.0) continue;
          lineDoorIds.push(d.id);
        }
      } catch {
        /* node-side staging judges the swung leaves honestly */
      }
      const blockedBy = swungLeafBlocks(cand, lineDoorIds);
      if (blockedBy) {
        leafRejected += 1;
        if (leafSamples.length < 4) {
          leafSamples.push({
            pair: cand.pair.here.type + '->' + cand.pair.far.type,
            by: blockedBy,
          });
        }
        continue;
      }
      passes.push({
        x: cand.x,
        z: cand.z,
        hereBaseY: cand.pair.here.baseY,
        eyeY: cand.eyeY,
        target: cand.target,
        pitch: cand.pitch,
        gap: cand.gap,
        gap3: cand.gap3,
        bar,
        distance: cand.pair.d,
        roomsOnLine: cand.roomsOnLine,
        inView: cand.inView,
        farLit: cand.farLit === true,
        lampOnAxis: cand.lampOnAxis,
        score: cand.score,
        from: cand.pair.here.type,
        to: cand.pair.far.type,
        farId: cand.pair.far.id,
        farType: cand.pair.far.type,
        meshReach,
        meshHit,
        meshHitRoom,
        lineDoorIds,
        spot: {
          x: cand.x,
          z: cand.z,
          distance: cand.pair.d,
          gap: cand.gap,
          roomsOnLine: cand.roomsOnLine,
          eyeY: cand.eyeY,
          target: cand.target,
          pitch: cand.pitch,
          gap3: cand.gap3,
          bar,
          farId: cand.pair.far.id,
          farType: cand.pair.far.type,
          lineDoorIds,
          verified: true,
          meshReach,
          meshHit,
          meshHitRoom,
          raycasterOk: true,
          tested,
        },
      });
      if (passes.length >= 16) break;
      continue;
    }
    if (failSamples.length < 3) {
      failSamples.push({
        pair: cand.pair.here.type + '->' + cand.pair.far.type,
        reach: Math.round(reach * 10) / 10,
        bar: Math.round(bar * 10) / 10,
        hit: hitName,
        hitRoom: hitRoom?.id ?? null,
        door: cand.throughDoorWide === true,
      });
    }
    if (tested >= 3000) break;
  }
  if (passes.length) {
    return { candidates: passes, tested, totalCandidates: topCands.length };
  }
  if (!verified) {
    // Diagnostics, not a bare null: the node-side `view` log is the
    // only evidence this search leaves behind, and `view null` cost
    // a full CI cycle to say nothing.
    return {
      verified: false,
      candidates: topCands.length,
      doorCandidates: verifyOrder.filter((c) => c.throughDoorWide === true).length,
      tested,
      bestRatio: Math.round(bestRatio * 100) / 100,
      leafRejected,
      leafSamples,
      samples: failSamples,
    };
  }
  return { candidates: passes, tested, totalCandidates: topCands.length };
});
// Stage-and-swing loop (round 132): the search above proves
// candidates with a leaf-excluding cast, but a leaf swung to theta
// can still cross the centre ray near its hinge (run 52422558484's
// png: ajar leaf centred in frame). So node side stages each pass
// in order — teleport, face the target, swing its line doors via
// their open setters — then polls a leaf-INCLUSIVE centre-ray
// proof until the swing settles (12 s wall per candidate; the
// 0.75 s game-time swing takes a few seconds under software
// rendering) or the attempt fails on its own swung leaf. First
// pass wins; its __viewSpot is what the final subject() proof
// below re-judges at the photographed pose.
let view = null;
if (viewSearch && viewSearch.verified === false) {
  view = viewSearch;
} else if (Array.isArray(viewSearch?.candidates)) {
  // Attempt order (round 134): lit far rooms first, then shorter
  // gaps — run 52439888834's winner was an 18 m upstairs line whose
  // far room rendered near-black through the doorway (distant
  // practicals cull out), honest but a poor vista picture. Stable
  // sort keeps verification order within equal keys.
  const attempts = [...viewSearch.candidates]
    .sort(
      (a, b) =>
        Number(b.farLit === true) - Number(a.farLit === true) || a.gap3 - b.gap3,
    )
    .slice(0, 8);
  console.log(
    'vista passes ' +
      viewSearch.candidates.length +
      ': ' +
      attempts
        .map(
          (c) =>
            c.from +
            '->' +
            c.to +
            ' gap' +
            Math.round(c.gap3) +
            (c.farLit ? ' lit' : ''),
        )
        .join(', '),
  );
  for (let attempt = 0; attempt < attempts.length && !view; attempt += 1) {
    const cand = attempts[attempt];
    const staged = await ask(
      'stage vista candidate',
      (c) => {
        const g = window.__umbra;
        const level = g?.G?.level;
        const player = g?.player;
        if (!level || !player) return null;
        const ids = new Set(c.lineDoorIds ?? []);
        for (const d of level.doors ?? []) {
          if (!ids.has(d.id)) continue;
          d.open = false;
          d.open = true;
        }
        window.__viewSpot = c.spot;
        player.placeAt({ x: c.x, y: c.hereBaseY + 1.01, z: c.z });
        player.yaw = Math.atan2(-(c.target.x - c.x), -(c.target.z - c.z));
        player.pitch = c.pitch;
        return true;
      },
      cand,
    );
    if (!staged) {
      console.log('vista attempt ' + attempt + ' could not stage');
      continue;
    }
    const deadline = Date.now() + 12000;
    let ok = false;
    let reason = 'never proved';
    while (Date.now() < deadline) {
      const r = await ask('vista leaf proof', () => {
        const g = window.__umbra;
        const vs = window.__viewSpot;
        if (!vs) return 'no view spot staged';
        const Raycaster = g?.Raycaster;
        const cam = g?.G?.render?.camera;
        const scene = g?.G?.render?.scene;
        if (typeof Raycaster !== 'function' || !cam || !scene) {
          return 'no raycaster/camera for the leaf proof';
        }
        cam.updateMatrixWorld(true);
        const rc = new Raycaster();
        rc.set(cam.position, cam.getWorldDirection(new cam.position.constructor()));
        rc.camera = cam;
        rc.far = 40;
        const meshes = [];
        const grp = g?.G?.level?.group;
        if (grp) {
          grp.traverse((o) => {
            if (o.isMesh && o.visible !== false) meshes.push(o);
          });
        }
        const ground = scene.getObjectByName('level:exterior:ground');
        if (ground?.isMesh) meshes.push(ground);
        const hits = rc.intersectObjects(meshes, false);
        const first = hits.find((h) => h.object?.isMesh && h.object?.visible !== false);
        const reach = first ? first.distance : 40;
        const bar = Math.min(vs.gap3 * 0.6, vs.gap3 - 1);
        if (reach < bar) {
          return (
            'ray stops at ' +
            Math.round(reach * 10) / 10 +
            ' m (' +
            (first?.object?.name || 'none') +
            ') bar ' +
            Math.round(bar * 10) / 10
          );
        }
        const p = first?.point;
        const rooms = g?.G?.level?.rooms ?? [];
        const hitRoom = p
          ? rooms.find(
              (r) =>
                p.x >= r.rect.minX &&
                p.x <= r.rect.maxX &&
                p.z >= r.rect.minZ &&
                p.z <= r.rect.maxZ &&
                p.y >= r.baseY &&
                p.y <= r.baseY + 2.8,
            )
          : null;
        if (!hitRoom || hitRoom.id !== vs.farId) {
          return 'ray lands in ' + (hitRoom?.id ?? 'no room') + ', not ' + vs.farId;
        }
        return true;
      });
      if (r === true) {
        ok = true;
        break;
      }
      if (typeof r === 'string') reason = r;
      await wait(300);
    }
    console.log(
      'vista attempt ' +
        attempt +
        ' ' +
        cand.from +
        '->' +
        cand.to +
        ' stage(' +
        Math.round(cand.x * 10) / 10 +
        ',' +
        Math.round(cand.z * 10) / 10 +
        ') ' +
        (ok ? 'pass' : 'fail: ' + reason),
    );
    if (ok) {
      view = {
        from: cand.from,
        to: cand.to,
        distance: Math.round(cand.distance),
        propsInView: cand.inView,
        roomsOnLine: cand.roomsOnLine,
        lampOnAxis: cand.lampOnAxis,
        score: Math.round(cand.score * 10) / 10,
        tested: viewSearch.tested,
        attempt,
        stageX: Math.round(cand.x * 10) / 10,
        stageZ: Math.round(cand.z * 10) / 10,
        eyeY: Math.round(cand.eyeY * 100) / 100,
        target: {
          x: Math.round(cand.target.x * 10) / 10,
          y: Math.round(cand.target.y * 10) / 10,
          z: Math.round(cand.target.z * 10) / 10,
        },
        gap: Math.round(cand.gap * 10) / 10,
        gap3: Math.round(cand.gap3 * 10) / 10,
        meshReach: cand.meshReach,
        meshHit: cand.meshHit,
        meshHitRoom: cand.meshHitRoom,
        bar: Math.round(cand.bar * 10) / 10,
        verified: true,
        raycasterOk: true,
        swungCleared: true,
        farLit: cand.farLit === true,
        lineDoors: cand.lineDoorIds,
        x: cand.target.x,
        z: cand.target.z,
        pitch: Math.round(cand.pitch * 1000) / 1000,
      };
    }
  }
  if (!view) {
    view = {
      verified: false,
      reason: 'no candidate cleared its own swung leaves',
      tried: attempts.length,
      tested: viewSearch.tested,
    };
  }
}
console.log('view', JSON.stringify(view));
// No separate angle-wait: the old one was an ask() (a single
// race-bounded evaluate, not a poll — it returned false once and
// the result was ignored) reading doorAngle through the same
// nonexistent G.world, falling back to the destination flag it
// claimed not to trust. The swing wait is the per-candidate poll
// in the loop above; subject()'s poll of the final proof below
// re-judges the same leaf-inclusive cast at the photographed pose.
await ensurePointerLock('07-across-the-building');
if (view?.verified) {
  await face(view.x, view.z, view.pitch ?? 0);
  await wait(4000);
}
// Final-pose proof (round 16): judged AFTER face()+wait at the camera
// the shot will actually use, doors included. The centre ray must
// travel most of the 3D gap AND land inside the far room's volume.
// A missing Raycaster fails the shot — silent skips are what let
// wall frames pass for rounds.
await subject(
  '07-across-the-building',
  'a view across the building',
  () => {
    const g = window.__umbra;
    const rooms = g?.G?.level?.rooms ?? [];
    if (rooms.length < 2) return 'the level has fewer than two rooms';
    const vs = window.__viewSpot;
    if (!vs) return 'no walkable spot with a clear line across the building';
    const Raycaster = g?.Raycaster;
    if (typeof Raycaster !== 'function') return 'no Raycaster on the debug handle';
    const cam = g?.G?.render?.camera;
    const scene = g?.G?.render?.scene;
    if (!cam || !scene) return 'no camera or scene to prove the view with';
    cam.updateMatrixWorld(true);
    const rc = new Raycaster();
    rc.set(cam.position, cam.getWorldDirection(new cam.position.constructor()));
    rc.camera = cam;
    rc.far = 40;
    // Building meshes only (run 52260437214): the whole-scene cast
    // hit the local investigator's own head/torch at 0.6 m. Same
    // list as verification: level.group + exterior ground.
    const proofMeshes = [];
    const lvlGroup = g?.G?.level?.group;
    if (lvlGroup) {
      lvlGroup.traverse((o) => {
        if (o.isMesh && o.visible !== false) proofMeshes.push(o);
      });
    }
    const ground = scene.getObjectByName('level:exterior:ground');
    if (ground?.isMesh) proofMeshes.push(ground);
    const hits = rc.intersectObjects(proofMeshes, false);
    // The proof ray includes door leaves (run 52360549331's png had
    // a closed leaf centred in frame while numeric proofs passed):
    // raycast reads the swung instance matrices updateDoors writes,
    // so an opened leaf is out of the doorway and the ray passes;
    // a shut leaf blocks at ~2.4 m and fails honestly. subject()
    // polls this for 30 s, which is also the swing wait.
    const first = hits.find((h) => h.object?.isMesh && h.object?.visible !== false);
    const reach = first ? first.distance : 40;
    const hitName = first ? first.object?.name || first.object?.type || 'mesh' : 'none';
    const bar = Math.min(vs.gap3 * 0.6, vs.gap3 - 1);
    if (reach < bar) {
      return (
        'the centre ray stops at ' +
        Math.round(reach * 10) / 10 +
        ' m (' +
        hitName +
        ') of a ' +
        Math.round(vs.gap3 * 10) / 10 +
        ' m view (bar ' +
        Math.round(bar * 10) / 10 +
        ' m) — that wall is the picture, not the building'
      );
    }
    const p = first?.point;
    const hitRoom = p
      ? rooms.find(
          (r) =>
            p.x >= r.rect.minX &&
            p.x <= r.rect.maxX &&
            p.z >= r.rect.minZ &&
            p.z <= r.rect.maxZ &&
            p.y >= r.baseY &&
            p.y <= r.baseY + 2.8,
        )
      : null;
    if (!hitRoom || hitRoom.id !== vs.farId) {
      return (
        'the centre ray lands at ' +
        (p
          ? `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) in ${hitRoom?.id ?? 'no room'}`
          : 'nowhere') +
        ', not inside the far room (' +
        vs.farId +
        ')'
      );
    }
    if (!(vs.distance >= 6 && vs.roomsOnLine >= 2)) {
      return (
        'the spot is not a view across the building (distance ' +
        vs.distance +
        ' m, gap ' +
        Math.round(vs.gap * 10) / 10 +
        ' m, rooms on line ' +
        vs.roomsOnLine +
        ')'
      );
    }
    return true;
  },
  30_000,
);
await shot('across-the-building');

/** The torch off, so the difference the beam makes is visible. */
await ensurePointerLock('08-torch-off');
await press('KeyF');
await subject(
  '08-torch-off',
  'the torch switched off',
  () => {
    const player = window.__umbra?.player;
    if (!player) return 'there is no investigator';
    if (player.flashlightOn !== false) return 'the torch is still on';
    return true;
  },
  30_000,
);
await wait(4000);
await shot('torch-off');
// The torch is set rather than toggled: the ghost shot depends on which way
// the beam is pointing, and a key press that the game never saw would leave
// the capture guessing.
await setTorch(true);
await wait(2000);

/**
 * Stand where the ghost can be seen, and look straight at it.
 *
 * The spot matters: standing a fixed two metres back from a ghost that is
 * against a wall puts the investigator inside the wall, and the picture is
 * of plaster. So the spot has solid floor under it and a clear line to the
 * ghost, and the ghost is held where it is, because it roams fast enough to
 * walk out of frame while the picture is taken.
 */
const ghost = await ask('ghost placement', () => {
  window.__ghostSpotError = null;
  const g = window.__umbra;
  const ghost = g.G.ghost;
  const player = g.player;
  const level = g.G.level;
  const physics = g.G.physics;
  const camera = g.G.render?.camera;
  // The height of the investigator's eye, so the ghost can be held on the
  // floor they are standing on.
  const eyeY = camera ? camera.position.y : 1.6;
  if (!ghost || !player || !level) return null;
  if (!physics) {
    window.__ghostSpotError = 'no walkable spot with a clear line to the ghost';
    return null;
  }
  const px = player.position.x;
  const py = player.position.y;
  const pz = player.position.z;

  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };

  // The ghost is put in front of the investigator, on the investigator's own
  // floor.
  //
  // It used to be photographed where it was roaming, and it roams: on a
  // building with three floors it was often a storey above, so the camera
  // aimed up at the ceiling and the picture was of a lamp. The ghost is
  // held instead, and it is held where the investigator can see it.
  const floorY = eyeY - 1.62;
  // hold() copies the player's body-centre height, so the ghost floats ~1 m
  // above the floor. Aim at that floating body and step back, so the tallest
  // roster silhouette clears the objective above and the toolbelt below.
  const aimY = floorY + 1.9;
  // Ceiling-lamp shades hang at about the held ghost's crown height, so a
  // hold spot on top of a fixture puts the lamp on the ghost's head. Keep the
  // whole search clear of every ceiling lamp in the building, in XZ.
  const LAMP_CLEARANCE = 1.5;
  const lamps = (level.props ?? []).filter((p) => p.kind === 'ceiling_lamp');
  const clearOfLamps = (x, z) =>
    lamps.every((l) => Math.hypot(l.pos.x - x, l.pos.z - z) >= LAMP_CLEARANCE);
  let spot = null;
  for (const r of [2.6, 3.0, 3.4, 2.2, 1.8]) {
    for (let i = 0; i < 24 && !spot; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = px - Math.sin(a) * r;
      const z = pz - Math.cos(a) * r;
      if (!walkable(x, z)) continue;
      // The shade must never intersect the ghost: reject a spot under a lamp.
      if (!clearOfLamps(x, z)) continue;
      // The ghost has to be in sight from the investigator, or the picture is
      // of a wall.
      const reach = physics.firstHitDistance(
        { x: px, y: eyeY, z: pz },
        { x, y: aimY, z },
      );
      if (reach < r - 0.3) continue;
      spot = { x, z, r };
    }
    if (spot) break;
  }
  if (!spot) {
    window.__ghostSpotError = 'no walkable spot with a clear line to the ghost';
    return null;
  }
  const gx = spot.x;
  const gz = spot.z;

  player.placeAt({ x: px, y: py, z: pz });
  // The investigator's nerve is put back before the picture.
  //
  // With the ghost this close the nerve drains and the sanity effect takes
  // the whole frame: the photograph was of the effect and not of the ghost.
  player.sanity = 100;
  player.yaw = Math.atan2(-(gx - px), -(gz - pz));
  // Aim at the ghost's chest, not at the floor it stands on.
  //
  // The ghost's origin is its feet, so aiming at its position points the
  // camera at the floorboards and the picture is of a wall.
  player.pitch = Math.atan2(aimY - eyeY, spot.r);

  // The ghost is held where it is, so it cannot wander out of the picture, and
  // on the floor the investigator is standing on, so the picture is of a ghost
  // and not of a ceiling.
  //
  // It is held relative to the investigator and not to a spot on the floor:
  // the ghost stays the same distance in front of them wherever they go, so
  // it cannot walk out of the picture and it cannot reach them either.
  const hold = () => {
    const live = window.__umbra;
    const gh = live.G.ghost;
    const pl = live.player;
    if (!gh || !pl) return;
    // The camera looks down -Z, so forward = (-sin(yaw), 0, -cos(yaw)).
    const fx = -Math.sin(pl.yaw);
    const fz = -Math.cos(pl.yaw);
    // Behind the investigator once it has been photographed: it is out of the
    // picture and out of reach, and the rest of the night is played by an
    // investigator who is still standing.
    const sign = window.__ghostBehind ? -1 : 1;
    gh.position.x = pl.position.x + fx * spot.r * sign;
    gh.position.z = pl.position.z + fz * spot.r * sign;
    gh.position.y = pl.position.y;
  };
  hold();
  window.__ghostHold = window.setInterval(hold, 16);

  return {
    id: ghost.ghostId,
    mode: ghost.state.mode,
    visible: ghost.state.visible,
    // Does the beam hold this ghost still? The ghost's own card says so, so
    // the capture asks the card and does not guess at the mode.
    heldInLight: ghost.def?.abilities?.cannotMoveInLight === true,
    // How far the ghost was held in front of the investigator.
    distance: Math.round(spot.r * 10) / 10,
    eyeY,
  };
});
console.log('ghost', JSON.stringify(ghost));

// The beam comes off the ghost when the beam is what is holding it.
//
// A ghost that cannot move in light is held by the beam, and a held ghost is
// not a hunting ghost: it does not manifest, so the picture is of an empty
// room and the log would blame the ghost for a thing the capture did. So the
// capture asks the ghost's own card, and takes the torch off when the answer
// is yes.
if (ghost?.heldInLight) {
  await setTorch(false);
}

// The ghost is made to hunt.
//
// A ghost that walks the building has no body: it is only a silhouette the
// beam can find, so a photograph of one is a photograph of nothing. A
// hunting ghost manifests, and that is the thing the player is meant to see.
//
// The hunt is forced after the torch is settled, because a forced hunt is
// not taken while the ghost is held: the ghost stands still first and hunts
// when it is let go.
await ask('force the hunt', () => {
  const gh = window.__umbra?.G?.ghost;
  gh?.forceHunt?.();
  return true;
});

await ensurePointerLock('09-ghost');
// The beam must be off for the forced hunt to manifest: while the beam
// holds the ghost it sits frozen (resumeMode hunt, resolveVisibility 1
// only once released into hunt). Torch state was only ever dropped for
// cannotMoveInLight ghosts; other ghosts pinned in the beam froze the
// same way and timed out at 12s (CI 51585874377). The picture is lit by
// the room either way once the ghost manifests.
await setTorch(false);
// The wait is in the game's own seconds, and the log says what the ghost was
// doing while it was waited for.
await waitForGhost('09-ghost', GHOST_GAME_SECONDS, GHOST_WALL_MS);
await setTorch(true);
await wait(4000);
await diagnose('at the ghost');
await shot('ghost');
if (ghost) {
  // The ghost goes behind the investigator and stays there.
  //
  // It was hunting, and a hunting ghost runs at three metres a second and
  // kills at a metre and a bit: a capture that let its own ghost reach its
  // own investigator would have a dead player for the rest of the night, and
  // the board, the plan and the room would all be pictures of a corpse.
  await ask('the ghost behind the investigator', () => {
    window.__ghostBehind = true;
    return true;
  });
}

/** The evidence board, with something on it. */
await ask('record evidence', () => {
  const g = window.__umbra;
  const session = g.G.session;
  if (!session) return;
  // Two readings that a good many ghosts share, so the board has something to
  // say without giving the ghost away.
  session.recordEvidence('uv', 'uv', 1, g.G.selfId);
  session.recordEvidence('writing', 'book', 1, g.G.selfId);
});
await wait(1500);
await press('Tab');
await subject(
  '10-journal',
  'the evidence board',
  () => {
    const journal = document.getElementById('journal');
    if (!journal) return 'the page has no #journal';
    if (!journal.classList.contains('active')) return 'the board did not open';
    const grid = document.getElementById('journal-grid');
    if (!grid) return 'the board has no #journal-grid';
    if (grid.children.length === 0) return 'the board has no cards on it';
    return true;
  },
  30_000,
);
await wait(2000);
await diagnoseScreen('journal', 'journal', 'btn-journal-close');
await shot('journal');
await press('Tab');
await wait(1500);

/** The floor plan. */
await press('KeyM');
await subject(
  '11-floor-plan',
  'the floor plan, drawn',
  () => {
    const map = document.getElementById('map');
    if (!map) return 'the page has no #map';
    if (!map.classList.contains('active')) return 'the plan did not open';
    const canvas = document.getElementById('map-canvas');
    if (!canvas) return 'the plan has no canvas';
    if (!canvas.width || !canvas.height) return 'the canvas has no size';
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'the canvas is not a 2d canvas';
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let drawn = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) drawn += 1;
    if (drawn === 0) return 'the canvas has nothing drawn on it';
    return true;
  },
  30_000,
);
await wait(1500);
await diagnoseScreen('floor-plan', 'map', 'btn-map-close');
await shot('floor-plan');
await press('KeyM');
await wait(600);

/**
 * A room a player would recognise.
 *
 * The studio's notes say the in-world shot reads flat - bare beige rooms, a
 * single plant prop, a muddy ceiling - and the rooms are the thing the
 * atmosphere is judged on. So the capture goes into a room and photographs
 * it from the inside: the floor, the far wall, the furniture and the light
 * the room has of its own, with the investigator's torch on it, the way a
 * player sees the room they are standing in.
 *
 * The room with the most furniture in it is the one worth looking at, and
 * the investigator stands on their own floor, so the picture is of a room
 * and not of a ceiling.
 */
await setTorch(true);
const room = await ask('the room', () => {
  const g = window.__umbra;
  const level = g?.G?.level;
  const player = g?.player;
  const physics = g?.G?.physics;
  const camera = g?.G?.render?.camera;
  if (!level || !player || !physics || !camera) return null;
  const rooms = level.rooms ?? [];
  if (rooms.length === 0) return null;
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  // The investigator's own floor: a room on another storey would put the
  // picture of a ceiling. The body sits a capsule foot offset (1.01 m) above
  // the finished floor the room names.
  // Round-134 cascade guard: shot 07 may now stage upstairs (run
  // 52439888834 verified hobby_room->bedroom on floor 1), and this
  // room search assumes the ground floor (level.nav is the ground
  // grid; bodyY below). Reset to a van spawn on the ground floor
  // first when the investigator is off it, so the furnished-room
  // pick and the 14-dark roomSpot both stay on the ground floor as
  // every prior green run staged them.
  const firstSpawn = level.spawnPoints?.[0];
  if (firstSpawn && Math.abs(player.position.y - 1.01) > 0.8) {
    player.placeAt({ x: firstSpawn.x, y: firstSpawn.y + 1.01, z: firstSpawn.z });
  }
  const bodyY = player.position.y;
  const floorY = bodyY - 1.01;
  // Round-15 (12-room framing diagnosis): count only same-storey SEATING
  // furniture. Round 8 counted every prop in the XZ rect across all
  // storeys, so the kitchen (rect overlapped by the upstairs bedroom)
  // won on 15 invisible props and the camera framed its wall run with
  // the table under the lens. On-storey seating count picks the living
  // room (coffee_table + armchair + sofa) on the capture seed.
  const SEATING = new Set([
    'sofa',
    'armchair',
    'coffee_table',
    'dining_table',
    'chair',
  ]);
  const storeyOf = (y) => Math.round((y - 1.0) / 3.0);
  const seatingIn = (r) =>
    (level.props ?? []).filter(
      (p) =>
        SEATING.has(p.kind) &&
        storeyOf(p.pos.y) === r.floor &&
        p.pos.x >= r.rect.minX &&
        p.pos.x <= r.rect.maxX &&
        p.pos.z >= r.rect.minZ &&
        p.pos.z <= r.rect.maxZ,
    );
  let best = null;
  for (const r of rooms) {
    if (Math.abs(r.baseY - floorY) > 0.8) continue;
    const count = seatingIn(r).length;
    if (!best || count > best.count) best = { room: r, count };
  }
  if (!best || best.count === 0) return null;
  const r = best.room;
  const cx = (r.rect.minX + r.rect.maxX) * 0.5;
  const cz = (r.rect.minZ + r.rect.maxZ) * 0.5;
  const halfX = (r.rect.maxX - r.rect.minX) * 0.5;
  const halfZ = (r.rect.maxZ - r.rect.minZ) * 0.5;
  const eyeY = camera.position.y;
  // Aim at the seating centroid when the room has one, so the furniture
  // is centred instead of under the lens or below the frame.
  const seats = seatingIn(r);
  const fx = seats.length ? seats.reduce((s, p) => s + p.pos.x, 0) / seats.length : cx;
  const fz = seats.length ? seats.reduce((s, p) => s + p.pos.z, 0) / seats.length : cz;
  // Stand off from the focus at ring radii, inside the rect (with a
  // small margin), with a clear physics ray to the focus.
  // Runs 52260437214/52293010737/52302562696 dark-room misses
  // (3.70/3.88/3.89 vs the 3.49 ceiling): the torch-off frame was
  // lit by a full-intensity practical in a NEIGHBOURING room
  // (dark diag: level:practical:tanglewood-f0-r0 at i=0.9,
  // 2.5-2.6 m from the camera). Torch-off grading only reaches
  // lights in the player's own room, so a camera hard against a
  // wall shared with a lit neighbour inherits its spill — a real
  // wall cannot block a point light in this renderer. The room's
  // own practicals grade with the torch and stay untouched.
  // A tie-break was tried (run 52302562696) and did not move the
  // spot: at ring radius 2.5 every bearing is ~2.5 m from that
  // practical, so this is now a hard minimum: a ring spot needs
  // >= 4 m from every foreign practical. Radii widen if needed;
  // the last resort is any spot in the room meeting the minimum.
  const foreignPracticals = (level.practicals ?? []).filter(
    (p) =>
      !(
        p.pos.x >= r.rect.minX &&
        p.pos.x <= r.rect.maxX &&
        p.pos.z >= r.rect.minZ &&
        p.pos.z <= r.rect.maxZ
      ),
  );
  const FOREIGN_MIN = 4.0;
  const clearanceAt = (x, z) => {
    let c = Infinity;
    for (const p of foreignPracticals) {
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d < c) c = d;
    }
    return c;
  };
  let spot = null;
  for (const rad of [2.5, 2.2, 2.8, 1.8, 3.2, 1.4]) {
    for (let i = 0; i < 16 && !spot; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = fx + Math.sin(a) * rad;
      const z = fz + Math.cos(a) * rad;
      if (
        x < r.rect.minX + 0.45 ||
        x > r.rect.maxX - 0.45 ||
        z < r.rect.minZ + 0.45 ||
        z > r.rect.maxZ - 0.45
      )
        continue;
      if (!walkable(x, z)) continue;
      const gap = Math.hypot(fx - x, fz - z);
      const reach = physics.firstHitDistance(
        { x, y: eyeY, z },
        { x: fx, y: eyeY, z: fz },
      );
      if (reach < gap - 0.4) continue;
      if (clearanceAt(x, z) < FOREIGN_MIN) continue;
      spot = { x, z, gap };
    }
    if (spot) break;
  }
  if (!spot) {
    // Last resort: any walkable in-rect spot with a clear ray to the
    // focus and the minimum foreign clearance, on a coarse grid.
    outer: for (let gx = r.rect.minX + 0.45; gx <= r.rect.maxX - 0.45; gx += 0.8) {
      for (let gz = r.rect.minZ + 0.45; gz <= r.rect.maxZ - 0.45; gz += 0.8) {
        if (!walkable(gx, gz)) continue;
        if (clearanceAt(gx, gz) < FOREIGN_MIN) continue;
        const gap = Math.hypot(fx - gx, fz - gz);
        if (gap < 1.2) continue;
        const reach = physics.firstHitDistance(
          { x: gx, y: eyeY, z: gz },
          { x: fx, y: eyeY, z: fz },
        );
        if (reach < gap - 0.4) continue;
        spot = { x: gx, z: gz, gap };
        break outer;
      }
    }
  }
  if (!spot) return null;
  player.placeAt({ x: spot.x, y: bodyY, z: spot.z });
  // The nerve is put back, so the picture is of the room and not of the
  // sanity effect.
  player.sanity = 100;
  player.yaw = Math.atan2(-(fx - spot.x), -(fz - spot.z));
  // Down enough for the floor and furniture, clamped so a short gap
  // cannot pitch into the boards.
  player.pitch = Math.max(
    -0.55,
    Math.min(-0.08, Math.atan2(r.baseY + 0.7 - eyeY, spot.gap)),
  );
  // Remembered so the room can be returned to after the exterior shots.
  window.__roomSpot = {
    x: spot.x,
    y: bodyY,
    z: spot.z,
    baseY: r.baseY,
    yaw: player.yaw,
    pitch: player.pitch,
  };
  const lights = (level.lights ?? []).filter(
    (l) =>
      l.pos.x >= r.rect.minX &&
      l.pos.x <= r.rect.maxX &&
      l.pos.z >= r.rect.minZ &&
      l.pos.z <= r.rect.maxZ,
  );
  return {
    type: r.type,
    props: best.count,
    lights: lights.length,
    size: [Math.round(halfX * 2), Math.round(halfZ * 2)],
    across: Math.round(spot.gap * 10) / 10,
  };
});
console.log('room', JSON.stringify(room));
await ensurePointerLock('12-room');
await subject(
  '12-room',
  'a room of the building',
  () => {
    const g = window.__umbra;
    const level = g?.G?.level;
    const player = g?.player;
    const camera = g?.G?.render?.camera;
    if (!level || !player || !camera) return 'there is no building to look at';
    const x = player.position.x;
    const z = player.position.z;
    const room = (level.rooms ?? []).find(
      (r) =>
        x >= r.rect.minX && x <= r.rect.maxX && z >= r.rect.minZ && z <= r.rect.maxZ,
    );
    if (!room) return 'the investigator is not in a room';
    // Round-15: the frame must contain actual seating furniture, not a
    // wall run. Project this room's same-storey seating kinds and
    // require at least two distinct kinds inside the frame.
    const SEATING = new Set([
      'sofa',
      'armchair',
      'coffee_table',
      'dining_table',
      'chair',
    ]);
    const storeyOf = (y) => Math.round((y - 1.0) / 3.0);
    camera.updateMatrixWorld(true);
    const V3 = camera.position.constructor;
    const fwd = camera.getWorldDirection(new V3());
    const seenKinds = new Set();
    for (const p of level.props ?? []) {
      if (!SEATING.has(p.kind)) continue;
      if (storeyOf(p.pos.y) !== room.floor) continue;
      if (
        p.pos.x < room.rect.minX ||
        p.pos.x > room.rect.maxX ||
        p.pos.z < room.rect.minZ ||
        p.pos.z > room.rect.maxZ
      )
        continue;
      const v = new V3(p.pos.x, room.baseY + 0.4, p.pos.z);
      const to = v.clone().sub(camera.position);
      if (to.dot(fwd) <= 0) continue;
      if (to.length() > 7) continue;
      const ndc = v.project(camera);
      if (Math.abs(ndc.x) <= 0.95 && Math.abs(ndc.y) <= 0.95) seenKinds.add(p.kind);
    }
    if (seenKinds.size < 2) {
      return (
        'no furnished seating in frame (saw: ' +
        ([...seenKinds].join(', ') || 'none') +
        ')'
      );
    }
    return true;
  },
  30_000,
);
await wait(4000);
await diagnose('in the room');
await shot('room');

/**
 * The dark room: the same room and pose, with the torch off.
 *
 * A horror game whose torch-off frame can still be read has no darkness on
 * screen, so the subject judges the screenshots themselves: the torch-off
 * mean luma must be at or below DARK_ROOM_MAX_LUMA and at least
 * DARK_ROOM_RATIO times below the torch-on frame from the same pose. A lit
 * room fails here by name.
 */
await ensurePointerLock('14-dark-room');
// Stage the bots out of the room for the dark pair: the torch-off mean
// must measure the room's darkness, not teammates wandering through the
// frame (CI 51713612980 measured 14.5 with a bot torch cone on the left
// edge). One teleport is not enough — behaviour.update rewrites pos from
// its wander target every tick, so the hold repeats like the ghost hold
// (16 ms interval) for the length of the pair and is cleared after.
await ask('stage bots out for the dark pair', () => {
  const g = window.__umbra;
  const bots = g?.G?.bots ?? [];
  const van = g?.G?.level?.vanSpawn;
  if (!van || bots.length === 0) return { moved: 0 };
  window.__darkPairBotHome = bots.map((b) => ({
    x: b.state.pos.x,
    y: b.state.pos.y,
    z: b.state.pos.z,
  }));
  const hold = () => {
    const live = window.__umbra?.G?.bots ?? [];
    live.forEach((b, i) => {
      b.state.pos.x = van.x + (i - 1) * 1.2;
      b.state.pos.y = van.y;
      b.state.pos.z = van.z + 2;
    });
  };
  hold();
  window.__darkPairBotHold = window.setInterval(hold, 16);
  return { moved: bots.length };
});
const litLuma = await frameLuma('12-room torch-on', lastCapture);
await setTorch(false);
await wait(4000);
// Darkness diagnostics: the torch-off mean has moved 9.52 -> 24.04 across
// rounds with the same seed while the grade code is untouched, so measure
// what is actually lighting the frame before changing any calibration.
const darkDiag = await ask('darkness diagnostics', () => {
  const g = window.__umbra;
  const scene = g?.G?.render?.scene;
  const cam = g?.G?.render?.camera;
  if (!scene || !cam) return null;
  let hemi = null;
  let practicalsLit = 0;
  let practicalsTotal = 0;
  let moon = null;
  scene.traverse((o) => {
    if (o.name === 'level:hemi') hemi = o.intensity;
    if (o.name === 'level:moon') moon = o.intensity;
    if (o.name.startsWith('level:practical:')) {
      practicalsTotal += 1;
      if (o.visible && o.intensity > 0.01) practicalsLit += 1;
    }
  });
  const bots = (g?.G?.bots ?? []).map((b) => ({
    d:
      Math.round(
        Math.hypot(b.state.pos.x - cam.position.x, b.state.pos.z - cam.position.z) * 10,
      ) / 10,
    on: b.state.flashlightOn === true,
  }));
  // Every visible light, so the residue can be named rather than guessed
  // (round-9: moon/hemi/practicals all graded, frame still at 28).
  const allLights = [];
  scene.traverse((o) => {
    if (!o.isLight || !o.visible || !(o.intensity > 0.001)) return;
    const p = o.getWorldPosition(new o.position.constructor());
    allLights.push({
      name: o.name || o.type,
      i: Math.round(o.intensity * 1000) / 1000,
      d: Math.round(Math.hypot(p.x - cam.position.x, p.z - cam.position.z) * 10) / 10,
    });
  });
  allLights.sort((a, b) => b.i - a.i);
  return {
    hemi,
    moon,
    practicalsLit,
    practicalsTotal,
    playerTorch: g?.player?.flashlightOn === true,
    env: scene.environmentIntensity ?? null,
    bots,
    lights: allLights.slice(0, 12),
  };
});
console.log('dark diag', JSON.stringify(darkDiag));
await shot('dark-room', 14);
const darkLuma = await frameLuma('14-dark-room torch-off', lastCapture);
if (!litLuma || !darkLuma || !(litLuma.mean > 0)) {
  const said =
    '14-dark-room: could not measure the room frame against the torch-on one (' +
    JSON.stringify({ lit: litLuma, dark: darkLuma }) +
    ')';
  missingSubjects.push(said);
  note(said);
} else if (
  darkLuma.mean > DARK_ROOM_MAX_LUMA ||
  darkLuma.mean * DARK_ROOM_RATIO > litLuma.mean
) {
  // The ratio bound is checked on the measured values; the printed ceiling
  // rounds the ratio bound up to the measured precision so the message
  // cannot demand <= 9.43 of a frame that measured 9.44 against a 37.71
  // torch-on (a 3.995x ratio failing on rounding, CI 51574649399).
  const ceiling = Math.min(
    DARK_ROOM_MAX_LUMA,
    Math.ceil((litLuma.mean / DARK_ROOM_RATIO) * 100) / 100,
  );
  const said =
    '14-dark-room: the torch-off room is not dark (mean luma ' +
    darkLuma.mean +
    '/255 with the torch off, ' +
    litLuma.mean +
    '/255 with it on; needs <= ' +
    ceiling +
    ' and ' +
    DARK_ROOM_RATIO +
    'x darker than torch-on)';
  missingSubjects.push(said);
  note(said);
}
await ask('restore bots after the dark pair', () => {
  if (window.__darkPairBotHold) window.clearInterval(window.__darkPairBotHold);
  window.__darkPairBotHold = null;
  const g = window.__umbra;
  const bots = g?.G?.bots ?? [];
  const home = window.__darkPairBotHome ?? [];
  bots.forEach((b, i) => {
    const h = home[i];
    if (!h) return;
    b.state.pos.x = h.x;
    b.state.pos.y = h.y;
    b.state.pos.z = h.z;
  });
  window.__darkPairBotHome = null;
  return true;
});
await setTorch(true);

/**
 * The van parked outside the front door.
 *
 * The investigator stands outside in front of the van and looks back at it,
 * held in place because the exterior has no walkable floor under the body.
 * The in-page scene query proves the van object is there and in frame; the
 * picture is taken either way, and an absent van is a named missing subject.
 */
const vanView = await ask('the van outside the front door', () => {
  const g = window.__umbra;
  const G = g?.G;
  const level = G?.level;
  const player = g?.player;
  const physics = G?.physics;
  const camera = G?.render?.camera;
  const spawn = level?.vanSpawn;
  if (!level || !player || !physics || !camera || !spawn) {
    return { why: 'the level has no van spawn or investigator' };
  }
  window.__vanHold = null;
  const van = level.group?.getObjectByName('level:van') ?? null;
  const target = { x: spawn.x, y: spawn.y, z: spawn.z };
  let baseY = spawn.y;
  let yaw = 0;
  if (van) {
    const world = van.getWorldPosition(van.position.clone());
    target.x = world.x;
    target.y = world.y;
    target.z = world.z;
    baseY = world.y;
    yaw = van.rotation.y;
  }
  // Body centre above the floor the investigator already stands on. Every
  // floor shares a footprint, so the room is the one whose base is nearest
  // the body's height, not the first rectangle that contains it.
  let room = null;
  for (const r of level.rooms ?? []) {
    if (
      player.position.x < r.rect.minX ||
      player.position.x > r.rect.maxX ||
      player.position.z < r.rect.minZ ||
      player.position.z > r.rect.maxZ
    ) {
      continue;
    }
    if (
      !room ||
      Math.abs(r.baseY - player.position.y) < Math.abs(room.baseY - player.position.y)
    ) {
      room = r;
    }
  }
  const footOffset = room ? player.position.y - room.baseY : 1.01;
  const bodyY = baseY + footOffset;
  const eyeOffset = camera.position.y - player.position.y;
  const eyeY = bodyY + eyeOffset;
  // In front of the van's nose, where it faces away from the house.
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  // Three-quarter view off the nose, aimed low enough to keep the wheels and
  // the gravel pad in frame: head-on at 6 m flattened the van into a slab and
  // hid its wheels behind the bumper. Positive offsets stand on the sliding-door
  // side (+X in van local space).
  const aimY = baseY + 0.95;
  let spot = null;
  const offsets = [0.62, -0.62, 0.72, -0.72, 0.52, -0.52, 0.42, -0.42];
  const radii = [7.2, 6.6, 7.8, 8.4, 6.0];
  for (const radius of radii) {
    if (spot) break;
    for (const off of offsets) {
      const c = Math.cos(off);
      const s = Math.sin(off);
      const dx = fx * c - fz * s;
      const dz = fx * s + fz * c;
      const x = target.x + dx * radius;
      const z = target.z + dz * radius;
      // The camera must stand OUTSIDE the building: a spot inside a room
      // rect photographs a wall from inside the house (CI 51790689496:
      // van log said distance 7.2, frame was interior wall + door).
      const insideRoom = (level.rooms ?? []).some(
        (r) =>
          x >= r.rect.minX - 0.3 &&
          x <= r.rect.maxX + 0.3 &&
          z >= r.rect.minZ - 0.3 &&
          z <= r.rect.maxZ + 0.3 &&
          Math.abs((r.baseY ?? 0) - baseY) < 1.5,
      );
      if (insideRoom) continue;
      const gap = Math.hypot(target.x - x, target.z - z);
      const reach = physics.firstHitDistance(
        { x, y: eyeY, z },
        { x: target.x, y: aimY, z: target.z },
      );
      if (reach < gap - 3.0) continue;
      // No tree trunk crossing the van: reject spots whose sightline
      // passes within 1.2 m of a trunk (judge round 2: trunk parked on
      // the van's nose in shot 15). Trunks are the tall thin wood parts;
      // approximated by checking level.props for tree kinds near the line.
      const nearTree = (level.props ?? []).some((p) => {
        if (!/tree|trunk/i.test(p.kind ?? p.name ?? '')) return false;
        const px3 = p.pos.x - x;
        const pz3 = p.pos.z - z;
        const along3 = (px3 * (target.x - x) + pz3 * (target.z - z)) / (gap || 1);
        if (along3 < 0.5 || along3 > gap - 0.5) return false;
        const side3 =
          Math.abs(px3 * (target.z - z) - pz3 * (target.x - x)) / (gap || 1);
        return side3 < 1.2;
      });
      if (nearTree) continue;
      spot = { x, z, gap };
    }
  }
  if (!spot) return { why: 'no spot outside with a clear view of the van' };
  const place = () => player.placeAt({ x: spot.x, y: bodyY, z: spot.z });
  place();
  window.__vanHold = window.setInterval(place, 16);
  player.yaw = Math.atan2(-(target.x - spot.x), -(target.z - spot.z));
  player.pitch = Math.atan2(aimY - eyeY, spot.gap);
  player.sanity = 100;
  return {
    x: Math.round(spot.x * 10) / 10,
    z: Math.round(spot.z * 10) / 10,
    distance: Math.round(spot.gap * 10) / 10,
    aimY: Math.round(aimY * 10) / 10,
    van: !!van,
  };
});
console.log('van', JSON.stringify(vanView));
await ensurePointerLock('15-van');
await wait(2500);
await subject(
  '15-van',
  'the van parked outside',
  () => {
    const g = window.__umbra;
    const level = g?.G?.level;
    const camera = g?.G?.render?.camera;
    const van = level?.group?.getObjectByName('level:van');
    if (!van) return 'the scene has no level:van object';
    if (!van.visible) return 'the van is not visible';
    if (!van.getObjectByName('level:van:body')) {
      return 'the van has no body mesh';
    }
    if (!camera) return 'there is no camera';
    camera.updateMatrixWorld();
    van.updateMatrixWorld(true);
    const centre = van.getWorldPosition(van.position.clone());
    const v = centre.clone().project(camera);
    if (Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9 || v.z > 1) {
      return 'the van is outside the frame';
    }
    return true;
  },
  30_000,
);
await shot('van', 15);
await ask('release the van hold', () => {
  if (window.__vanHold) window.clearInterval(window.__vanHold);
  window.__vanHold = null;
  return true;
});

/**
 * A world evidence object: the witness candle the ghost leaves when it puts a
 * light out. The prop is the game's own candle from its registered prop
 * factories, staged on the floor in front of the investigator in the room,
 * and ticked by the game's live-prop updater. The ghost-tell event path is
 * roster-gated, so it cannot be relied on for this seeded capture.
 */
const evidenceSpot = await ask('stage the witness candle', () => {
  const g = window.__umbra;
  const G = g?.G;
  const scene = G?.render?.scene;
  const camera = G?.render?.camera;
  const player = g?.player;
  const level = G?.level;
  const physics = G?.physics;
  const make = G?.propFactories?.candle;
  const spot = window.__roomSpot;
  if (!scene || !camera || !player || !level || !physics || !make || !spot) {
    return { why: 'the room spot or the candle factory is not there' };
  }
  player.placeAt({ x: spot.x, y: spot.y, z: spot.z });
  player.yaw = spot.yaw;
  player.pitch = spot.pitch;
  player.sanity = 100;
  const floorY = Number.isFinite(spot.baseY) ? spot.baseY : spot.y - 1.01;
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  const fx = -Math.sin(spot.yaw);
  const fz = -Math.cos(spot.yaw);
  const eye = camera.position;
  // A 20 cm candle caps near 32 px for a standing eye; at this range a
  // crouched eye (shot below) frames it roughly 55 px tall in the centre.
  const offsets = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1];
  const radii = [0.9, 1.1, 1.3, 1.6];
  let at = null;
  for (const r of radii) {
    if (at) break;
    for (const off of offsets) {
      const c = Math.cos(off);
      const s = Math.sin(off);
      const dx = fx * c - fz * s;
      const dz = fx * s + fz * c;
      const x = spot.x + dx * r;
      const z = spot.z + dz * r;
      if (!walkable(x, z)) continue;
      const target = { x, y: floorY + 0.16, z };
      const gap = Math.hypot(x - eye.x, target.y - eye.y, z - eye.z);
      const reach = physics.firstHitDistance({ x: eye.x, y: eye.y, z: eye.z }, target);
      if (reach < gap - 0.15) continue;
      at = { x, z, r };
      break;
    }
  }
  if (!at) {
    return { why: 'no walkable spot with a clear line in front of the room' };
  }
  const prop = make();
  prop.setPosition({ x: at.x, y: floorY, z: at.z });
  const candle = prop;
  if (typeof candle.setLit === 'function') candle.setLit(1);
  else prop.setPresence(1);
  scene.add(prop.group);
  G.liveProps.push({ prop, life: 1, hold: 120, fadeIn: 0.8, target: 1 });
  // A UV handprint decal beside the candle, through the same spawn path
  // the ghost's witnessed tells use: the shot must prove world evidence,
  // not just a lone candle (judge round 2: HUD claimed fingerprints,
  // frame showed none).
  if (typeof G.spawnEvidenceDecal === 'function') {
    G.spawnEvidenceDecal({ scene, liveProps: G.liveProps }, 'handprint', {
      x: at.x + 0.35,
      y: floorY + 0.02,
      z: at.z + 0.15,
    });
  }
  const flameY = floorY + 0.17;
  player.yaw = Math.atan2(-(at.x - spot.x), -(at.z - spot.z));
  player.pitch = Math.atan2(flameY - eye.y, at.r);
  return {
    id: prop.id,
    x: Math.round(at.x * 100) / 100,
    y: Math.round(floorY * 100) / 100,
    z: Math.round(at.z * 100) / 100,
    distance: Math.round(at.r * 10) / 10,
  };
});
console.log('evidence', JSON.stringify(evidenceSpot));
await ensurePointerLock('16-evidence-world');
// Crouch lowers the eye from 1.66 m to 1.01 m so the floor candle reads.
// The key is held through the game's own key set (the same state a real
// KeyC hold produces, reached without depending on Playwright holding a
// key across a 1fps renderer for two minutes — CI 51733339571 timed out
// at 120s with the keyboard hold in place).
const crouched = await ask('hold crouch for 16-evidence-world', () => {
  const ctrl = window.__umbra?.player;
  const input = ctrl?.input;
  if (!ctrl || !input?.keys) return false;
  input.keys.add('KeyC');
  ctrl.crouch = true;
  return input.keys.has('KeyC');
});
if (crouched) {
  try {
    await page.waitForFunction(
      () => {
        const g = window.__umbra;
        const cam = g?.G?.render?.camera;
        const baseY = window.__roomSpot?.baseY;
        // Settled = crouch held and the capsule at crouched height. The
        // eye oscillates with breath/bob around the settle point, so a
        // camera-Y band can miss forever at 1fps sampling (CI
        // 51790689496 timed out at the band). The capsule half-height is
        // the state that actually settles: crouch target 0.365
        // ((1.05-0.32)/2), standing 0.69.
        const half = g?.player?.capsuleHalfHeight;
        return (
          g?.player?.crouch === true &&
          !!cam &&
          Number.isFinite(baseY) &&
          Number.isFinite(half) &&
          half <= 0.42
        );
      },
      // The crouch eases over game frames on a ~1fps software renderer, so
      // the settle outlives Playwright's 30 s default (CI 51574649399).
      // Options are the THIRD argument: as the second they became the
      // page-function arg and the timeout silently stayed 30 s (CI
      // 51725325056: "Timeout 30000ms" with this line in place).
      undefined,
      { timeout: 120_000 },
    );
  } catch (err) {
    note('16-evidence-world: crouch did not settle: ' + String(err).split('\n')[0]);
  }
}
// Re-aim from the settled eye so the flame sits at the centre of the frame.
await ask('aim 16-evidence-world at the candle', () => {
  const g = window.__umbra;
  const player = g?.player;
  const camera = g?.G?.render?.camera;
  const entry = (g?.G?.liveProps ?? []).find((e) => e.prop?.id === 'candle');
  const group = entry?.prop?.group;
  if (!player || !camera || !group) return false;
  const x = group.position.x;
  const z = group.position.z;
  player.yaw = Math.atan2(-(x - player.position.x), -(z - player.position.z));
  const range = Math.hypot(x - camera.position.x, z - camera.position.z);
  player.pitch = Math.atan2(group.position.y + 0.17 - camera.position.y, range);
  return true;
});
await subject(
  '16-evidence-world',
  'a burning witness candle in the frame',
  () => {
    const g = window.__umbra;
    const camera = g?.G?.render?.camera;
    const entry = (g?.G?.liveProps ?? []).find((e) => e.prop?.id === 'candle');
    if (!entry) return 'there is no witness candle in the world';
    const group = entry.prop.group;
    if (!group || !group.visible) return 'the witness candle is hidden';
    if (!camera) return 'there is no camera';
    const flame = group.getObjectByName('candle:flameBody');
    if (!flame) return 'the candle has no flame mesh';
    if (!flame.visible) return 'the candle flame is not visible';
    camera.updateMatrixWorld();
    group.updateMatrixWorld(true);
    const p = flame.getWorldPosition(flame.position.clone());
    const v = p.clone().project(camera);
    if (Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9 || v.z > 1) {
      return 'the candle flame is outside the frame';
    }
    return true;
  },
  30_000,
);
await wait(2000);
await shot('evidence-world', 16);
if (crouched) {
  await ask('release crouch after 16-evidence-world', () => {
    const ctrl = window.__umbra?.player;
    ctrl?.input?.keys?.delete('KeyC');
    if (ctrl) ctrl.crouch = false;
    return true;
  });
  try {
    await page.waitForFunction(
      () => {
        const g = window.__umbra;
        const cam = g?.G?.render?.camera;
        const baseY = window.__roomSpot?.baseY;
        return (
          g?.player?.crouch === false &&
          !!cam &&
          Number.isFinite(baseY) &&
          (g?.player?.capsuleHalfHeight ?? 0) >= 0.62
        );
      },
      undefined,
      { timeout: 120_000 },
    );
  } catch (err) {
    note('16-evidence-world: stand-up did not settle: ' + String(err).split('\n')[0]);
  }
}

/**
 * The end of the contract.
 *
 * The objective is picked up and carried out to the truck, which is how a
 * contract is won, so the photograph is of a won contract and not of an
 * abandoned one.
 */
await ask('stand on the objective', () => {
  const g = window.__umbra;
  const item = g.G.objectives?.item;
  const player = g.player;
  if (!item?.pos || !player) return;
  // Stand on the item, so it is picked up.
  player.placeAt({ x: item.pos.x, y: player.position.y, z: item.pos.z });
});
await wait(2500);
await ask('carry it to the truck', () => {
  const g = window.__umbra;
  const player = g.player;
  const van = g.G.level?.vanSpawn;
  if (!player || !van) return;
  // And carry it out to the truck.
  player.placeAt({ x: van.x, y: player.position.y, z: van.z });
});
// The contract ends when the objective reaches the truck.
await subject(
  '13-results',
  'the report on the screen',
  () => {
    const results = document.getElementById('results');
    if (!results) return 'the page has no #results';
    if (!results.classList.contains('active')) {
      return 'the night ended without the report on the screen';
    }
    const body = document.getElementById('results-body');
    if (!body) return 'the report has no body';
    if (!body.textContent || !body.textContent.trim()) {
      return 'the report has no text in it';
    }
    return true;
  },
  30_000,
);
await wait(1500);
await diagnoseScreen('results', 'results', 'btn-results-close');
await shot('results');

/**
 * Two investigators in one room, through the real player path.
 *
 * The earlier shots are all single-page: a host alone in a seeded contract,
 * with only bots beside them. This one boots a second real browser context,
 * forms a room with the create button, joins it through the join panel and
 * invite code, starts the contract from the host's lobby, and selects the
 * guest's tool with a real hotbar key. Only then is the guest positioned in
 * front of the host camera, so the picture proves that the remote avatar, its
 * nameplate and the tool it carries all reach the host's scene graph.
 */
const COOP_BOOT_MS = 120_000;
const COOP_LOBBY_MS = 120_000;
const COOP_GAME_MS = 240_000;
const COOP_POSE_MS = 120_000;
/**
 * Click budget for the coop pages. Two software-rendered contexts at ~1 fps
 * starve Playwright's 30 s actionability wait (CI 51497098596: guest
 * #btn-join click timed out at 30 s while every poll-based wait around it
 * was fine). Coop clicks get the lobby-scale budget; the click itself is
 * still a real Playwright click when the element is actionable.
 */
const COOP_CLICK_MS = 240_000;

let hostCtx = null;
let guestCtx = null;
let hostPage = null;
let guestPage = null;
let coopShotTaken = false;

const coopFail = (what, why) => {
  const prefix = '17-two-investigators: ' + what + ' (';
  if (missingSubjects.some((m) => m.startsWith(prefix))) return;
  const said = prefix + why + ')';
  missingSubjects.push(said);
  note(said);
};

const coopEval = async (target, fn, arg) => {
  let timer = null;
  try {
    return await Promise.race([
      target.evaluate(fn, arg),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out after 30000ms')), 30_000);
      }),
    ]);
  } catch (err) {
    return 'the page could not be asked: ' + String(err).split('\n')[0];
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const coopAsk = async (target, label, fn, arg) => {
  const answer = await coopEval(target, fn, arg);
  console.log('coop ' + label + ' ' + JSON.stringify(answer));
  return answer;
};

const coopWait = async (target, label, what, fn, timeout, arg) => {
  const started = Date.now();
  let reason = 'it never appeared';
  while (Date.now() - started < timeout) {
    const answer = await coopEval(target, fn, arg);
    if (answer === true) return true;
    if (typeof answer === 'string') reason = answer;
    await wait(500);
  }
  coopFail(what, reason + ' within ' + Math.round(timeout / 1000) + 's');
  return false;
};

const watchCoopPage = (target, label) => {
  target.on('pageerror', (e) =>
    note('17 ' + label + ' pageerror: ' + String(e).slice(0, 300)),
  );
  target.on('console', (m) => {
    if (m.type() === 'error') {
      note('17 ' + label + ' console: ' + m.text().slice(0, 300));
    }
  });
  target.on('crash', () => note('17 ' + label + ' page crashed'));
};

try {
  const coopUrl = BASE + '/?relay=' + encodeURIComponent(RELAY) + '&seed=' + SEED;
  const openPage = async (target, label) => {
    try {
      await target.goto(coopUrl, {
        waitUntil: 'domcontentloaded',
        timeout: COOP_BOOT_MS,
      });
      await target.waitForFunction(() => window.__umbra !== undefined, undefined, {
        timeout: COOP_BOOT_MS,
      });
      return true;
    } catch (err) {
      coopFail(label + ' opened the game', String(err).split('\n')[0]);
      return false;
    }
  };
  const clickOn = async (target, selector, label) => {
    try {
      await target.click(selector, { timeout: COOP_CLICK_MS });
      return true;
    } catch (err) {
      // Software rendering can keep an element "unstable" forever at ~1 fps
      // (it repaints every frame). If the element exists, is visible and is
      // enabled, a DOM click is the same real button activation the player
      // path uses — the join/start flow that follows is still asserted
      // end-to-end, so this cannot fake a pass.
      const actionable = await coopEval(
        target,
        (sel) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          const box = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return (
            box.width > 0 &&
            box.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            !el.disabled
          );
        },
        selector,
      );
      if (actionable === true) {
        await target.evaluate((sel) => document.querySelector(sel)?.click(), selector);
        return true;
      }
      coopFail(label + ' clicked ' + selector, String(err).split('\n')[0]);
      return false;
    }
  };

  hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  guestCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  hostPage = await hostCtx.newPage();
  guestPage = await guestCtx.newPage();
  watchCoopPage(hostPage, 'host');
  watchCoopPage(guestPage, 'guest');

  // Host creates the room from the menu button and waits for the room code.
  const hostUp = await openPage(hostPage, 'host');
  if (hostUp) await clickOn(hostPage, '#btn-create', 'host');
  const hostLobbyUp =
    hostUp &&
    (await coopWait(
      hostPage,
      'host lobby',
      'guest joined room roster',
      () => {
        const lobby = document.getElementById('lobby');
        if (!lobby?.classList.contains('active')) return 'the host lobby did not open';
        const code = (document.getElementById('room-code')?.textContent ?? '').trim();
        if (!code) return 'the host lobby has no room code yet';
        return true;
      },
      COOP_LOBBY_MS,
    ));
  const inviteCode = hostLobbyUp
    ? await coopAsk(hostPage, 'room code', () =>
        (document.getElementById('room-code')?.textContent ?? '').trim(),
      )
    : null;

  // Guest opens the join panel, types the invite code and presses go.
  let guestUp = false;
  if (hostLobbyUp && typeof inviteCode === 'string' && inviteCode.length > 0) {
    guestUp = await openPage(guestPage, 'guest');
    if (guestUp) await clickOn(guestPage, '#btn-join', 'guest');
    if (guestUp) {
      const joinPanelUp = await coopWait(
        guestPage,
        'join panel',
        'guest joined room roster',
        () => {
          const input = document.getElementById('join-code');
          if (!input) return 'the join panel has no #join-code';
          const box = input.getBoundingClientRect();
          if (box.width === 0 || box.height === 0)
            return 'the join code input is hidden';
          return true;
        },
        COOP_LOBBY_MS,
      );
      if (joinPanelUp) {
        try {
          await guestPage.fill('#join-code', inviteCode, { timeout: COOP_CLICK_MS });
        } catch (err) {
          coopFail('guest typed the invite code', String(err).split('\n')[0]);
        }
        await clickOn(guestPage, '#btn-join-go', 'guest');
      }
    }
  }

  let joined = false;
  let guestId = null;
  if (guestUp) {
    const guestConnected = await coopWait(
      guestPage,
      'guest id',
      'guest joined room roster',
      () => {
        const id = window.__umbra?.G?.selfId ?? '';
        return id ? true : 'the guest has no player id yet';
      },
      COOP_LOBBY_MS,
    );
    if (guestConnected) {
      guestId = await coopAsk(
        guestPage,
        'guest id',
        () => window.__umbra?.G?.selfId ?? '',
      );
    }
    if (typeof guestId === 'string' && guestId.length > 0) {
      joined = await coopWait(
        hostPage,
        'host roster',
        'guest joined room roster',
        (id) => {
          const g = window.__umbra;
          const players = g?.G?.session?.match?.players ?? {};
          if (!players[id]) return 'the host roster does not list guest ' + id;
          if (Object.keys(players).length < 2) {
            return 'the host roster has fewer than two investigators';
          }
          const lobby = document.getElementById('lobby');
          if (!lobby?.classList.contains('active'))
            return 'the host lobby closed early';
          return true;
        },
        COOP_LOBBY_MS,
        guestId,
      );
      if (joined) {
        const guestLobby = await coopWait(
          guestPage,
          'guest lobby',
          'guest joined room roster',
          () => {
            const lobby = document.getElementById('lobby');
            if (!lobby?.classList.contains('active'))
              return 'the guest lobby did not open';
            const rows = document.querySelectorAll('#playerlist .prow').length;
            if (rows < 2) return 'the guest lobby lists ' + rows + ' investigators';
            return true;
          },
          COOP_LOBBY_MS,
        );
        joined = joined && guestLobby;
      }
    }
  }
  if (!joined) {
    coopFail('guest joined room roster', 'the guest never reached the host lobby');
  }

  // The host starts the contract from the lobby button; both clients enter it.
  let inGame = false;
  if (joined) {
    await clickOn(hostPage, '#btn-start', 'host');
    const started = Date.now();
    let reason = 'it never appeared';
    while (Date.now() - started < COOP_GAME_MS) {
      const [hostState, guestState] = await Promise.all([
        coopEval(hostPage, () => {
          const g = window.__umbra;
          if (!g) return 'the host game is not there';
          if (!g.transport?.isHost) return 'the host is not the room authority';
          if (g.phase !== 'in_game') return 'host phase is ' + String(g.phase);
          const hud = document.getElementById('hud');
          if (!hud?.classList.contains('active')) return 'the host HUD is not up';
          if (!g.player) return 'the host has no investigator';
          return true;
        }),
        coopEval(guestPage, () => {
          const g = window.__umbra;
          if (!g) return 'the guest game is not there';
          if (g.phase !== 'in_game') return 'guest phase is ' + String(g.phase);
          const hud = document.getElementById('hud');
          if (!hud?.classList.contains('active')) return 'the guest HUD is not up';
          if (!g.player) return 'the guest has no investigator';
          return true;
        }),
      ]);
      if (hostState === true && guestState === true) {
        inGame = true;
        break;
      }
      reason = [hostState, guestState]
        .filter((answer) => answer !== true)
        .map((answer) => (typeof answer === 'string' ? answer : 'no answer'))
        .join('; ');
      await wait(500);
    }
    if (!inGame) {
      coopFail(
        'both in_game phase',
        reason + ' within ' + Math.round(COOP_GAME_MS / 1000) + 's',
      );
    }
  } else {
    coopFail(
      'both in_game phase',
      'the guest never joined, so no contract could start',
    );
  }

  // The guest picks a non-torch tool from its real loadout with a hotbar key.
  let toolId = null;
  let toolKeyPressed = false;
  let carryingOk = false;
  if (inGame) {
    // Poll, do not ask once: coopEval races a 30 s timeout, and under two
    // software-rendered contexts the guest main thread can starve past it
    // while its loadout lands (CI 51566285418: the inventory ask timed out,
    // no tool was ever selected, and the shot failed its subject check even
    // though the guest avatar stood in frame). The poll ends only at a real
    // non-empty loadout or the pose budget; the tool assertions below are
    // unchanged.
    let slots = [];
    const inventoryDeadline = Date.now() + COOP_POSE_MS;
    while (Date.now() < inventoryDeadline) {
      const inventory = await coopAsk(guestPage, 'guest inventory', () =>
        (window.__umbra?.G?.equipment?.inventory ?? []).slice(),
      );
      if (Array.isArray(inventory) && inventory.length > 0) {
        slots = inventory;
        break;
      }
      await wait(2000);
    }
    const preferred = ['emf', 'camera', 'spiritbox', 'thermometer'];
    toolId =
      preferred.find((id) => slots.includes(id)) ??
      slots.find((id) => id !== 'flashlight' && id !== 'uv') ??
      null;
    if (toolId) {
      const index = slots.indexOf(toolId);
      const key = index < 9 ? 'Digit' + (index + 1) : 'Digit0';
      try {
        await guestPage.keyboard.press(key);
        toolKeyPressed = true;
      } catch (err) {
        note(
          '17 could not press ' + key + ' on the guest: ' + String(err).split('\n')[0],
        );
      }
      if (toolKeyPressed) {
        carryingOk = await coopWait(
          guestPage,
          'guest carrying',
          'carried tool group present on guest avatar',
          (tool) => {
            const carrying = window.__umbra?.G?.equipment?.carrying ?? null;
            return carrying === tool
              ? true
              : 'the guest is holding ' + String(carrying) + ', not ' + tool;
          },
          COOP_POSE_MS,
          toolId,
        );
      }
    }
  }

  // Position the guest in front of the host camera and turn the host toward it.
  let placed = false;
  if (inGame && hostPage && guestPage) {
    const spot = await coopAsk(hostPage, 'coop spot', () => {
      const g = window.__umbra;
      const level = g?.G?.level;
      const player = g?.player;
      const physics = g?.G?.physics;
      const camera = g?.G?.render?.camera;
      if (!level || !player || !physics || !camera) {
        return { why: 'the host has no level, player, physics or camera' };
      }
      const nav = level.nav;
      const walkable = (x, z) => {
        const cx = Math.floor((x - nav.origin.x) / nav.cell);
        const cz = Math.floor((z - nav.origin.z) / nav.cell);
        if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
        return !!nav.walkable[cz * nav.width + cx];
      };
      const px = player.position.x;
      const py = player.position.y;
      const pz = player.position.z;
      const eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      const radii = [2.8, 3.2, 2.4, 3.6];
      const offsets = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1];
      let at = null;
      for (const r of radii) {
        if (at) break;
        for (const off of offsets) {
          const a = player.yaw + off;
          const x = px - Math.sin(a) * r;
          const z = pz - Math.cos(a) * r;
          if (!walkable(x, z)) continue;
          // Aim at the guest's chest from the host's eye: py is the body
          // centre (floor+1.01), so chest is py+0.45. The old py+1.1
          // aimed ABOVE the guest's eye line and pitched the host camera
          // up into a worm's-eye torso shot (judge round 2, shot 17).
          const aimY = py + 0.45;
          const gap = Math.hypot(x - eye.x, aimY - eye.y, z - eye.z);
          const reach = physics.firstHitDistance(eye, { x, y: aimY, z });
          if (reach < gap - 0.3) continue;
          // The guest stands on HIS floor: host py is the host's capsule
          // centre; a nav cell on furniture height floating the guest a
          // metre up read as standing on the furniture (CI 51790689496).
          const roomAt = (level.rooms ?? []).find(
            (rr) =>
              x >= rr.rect.minX &&
              x <= rr.rect.maxX &&
              z >= rr.rect.minZ &&
              z <= rr.rect.maxZ,
          );
          // Capsule-centre Y (floor + PLAYER_FOOT_OFFSET 1.01): placeAt
          // takes centre Y, and the remote boundary subtracts the offset
          // again — passing floor Y here buried the guest avatar 1 m
          // under the boards (caught in review of debbbd9).
          const guestY = roomAt ? (roomAt.baseY ?? 0) + 1.01 : py;
          at = { x, z, r, y: guestY };
          break;
        }
      }
      if (!at) return { why: 'no walkable spot in front of the host camera' };
      return {
        x: at.x,
        y: at.y,
        z: at.z,
        hostX: px,
        hostY: py,
        hostZ: pz,
        hostEyeY: eye.y,
        // Chest height of the GROUNDED guest: capsule centre (at.y) +
        // 0.34 = floor + 1.35. (at.y is centre Y, see guestY above.)
        aimY: at.y + 0.34,
        guestYaw: Math.atan2(-(px - at.x), -(pz - at.z)),
      };
    });
    if (spot && !spot.why) {
      const moved = await coopEval(
        guestPage,
        (s) => {
          const g = window.__umbra;
          const player = g?.player;
          if (!player) return 'the guest has no investigator';
          player.placeAt({ x: s.x, y: s.y, z: s.z });
          player.yaw = s.guestYaw;
          player.pitch = 0;
          player.sanity = 100;
          return true;
        },
        spot,
      );
      if (moved !== true) {
        coopFail('guest positioned in front of host', String(moved));
      } else {
        const aimed = await coopEval(
          hostPage,
          (s) => {
            const g = window.__umbra;
            const player = g?.player;
            if (!player) return 'the host has no investigator';
            player.yaw = Math.atan2(-(s.x - s.hostX), -(s.z - s.hostZ));
            const gap = Math.hypot(s.x - s.hostX, s.z - s.hostZ);
            player.pitch = Math.atan2(s.aimY - s.hostEyeY, gap);
            player.sanity = 100;
            return true;
          },
          spot,
        );
        if (aimed !== true) coopFail('host faced the guest', String(aimed));
        else placed = true;
      }
    } else if (spot?.why) {
      coopFail('guest positioned in front of host', spot.why);
    } else {
      coopFail('guest positioned in front of host', 'the host could not answer');
    }
  }

  // The guest avatar, its nameplate and its carried tool in the host's scene.
  let avatarSeen = false;
  if (inGame && placed) {
    avatarSeen = await coopWait(
      hostPage,
      'guest avatar',
      'guest avatar visible in host scene graph',
      (id) => {
        const g = window.__umbra;
        const scene = g?.G?.render?.scene;
        const camera = g?.G?.render?.camera;
        if (!scene || !camera) return 'the host has no scene or camera';
        const avatar = g?.G?.avatars?.get(id);
        if (!avatar) return 'the host scene graph has no avatar for guest ' + id;
        if (avatar.group.parent !== scene) {
          return 'the guest avatar is not attached to the host scene';
        }
        if (!avatar.group.visible) return 'the guest avatar is hidden';
        const plate = avatar.group.children.find((child) => child.isSprite);
        if (!plate || !plate.visible)
          return 'the guest avatar has no visible nameplate';
        avatar.group.updateMatrixWorld(true);
        camera.updateMatrixWorld();
        const point = avatar.group.getWorldPosition(avatar.group.position.clone());
        point.y += 1.1;
        const view = point.project(camera);
        if (view.z > 1 || Math.abs(view.x) > 0.8 || Math.abs(view.y) > 0.85) {
          return (
            'the guest avatar is outside the frame (' +
            Math.round(view.x * 100) / 100 +
            ', ' +
            Math.round(view.y * 100) / 100 +
            ')'
          );
        }
        return true;
      },
      COOP_POSE_MS,
      guestId,
    );
  } else {
    coopFail(
      'guest avatar visible in host scene graph',
      'the contract or the placement never came up',
    );
  }

  let toolSeen = false;
  if (inGame && placed && toolId && carryingOk) {
    toolSeen = await coopWait(
      hostPage,
      'guest tool',
      'carried tool group present on guest avatar',
      ({ id, tool }) => {
        const g = window.__umbra;
        const camera = g?.G?.render?.camera;
        const avatar = g?.G?.avatars?.get(id);
        if (!avatar) return 'the host scene graph has no avatar for guest ' + id;
        if (!camera) return 'the host has no camera';
        const group = avatar.group.getObjectByName('tool:' + tool);
        if (!group) return 'the guest avatar has no tool:' + tool + ' group';
        for (let node = group; node; node = node.parent) {
          if (!node.visible) return 'the carried tool group is not visible';
        }
        avatar.group.updateMatrixWorld(true);
        camera.updateMatrixWorld();
        const point = group.getWorldPosition(group.position.clone());
        const view = point.project(camera);
        if (view.z > 1 || Math.abs(view.x) > 0.95 || Math.abs(view.y) > 0.95) {
          return 'the carried tool is outside the frame';
        }
        return true;
      },
      COOP_POSE_MS,
      { id: guestId, tool: toolId },
    );
  } else if (inGame && placed) {
    coopFail(
      'carried tool group present on guest avatar',
      !toolId
        ? 'no non-torch tool was found in the guest loadout'
        : !toolKeyPressed
          ? 'the guest never selected a tool with a hotbar key'
          : 'the guest never reported holding ' + toolId,
    );
  } else if (inGame) {
    coopFail(
      'carried tool group present on guest avatar',
      'the guest was never placed in front of the host camera',
    );
  } else {
    coopFail(
      'carried tool group present on guest avatar',
      'the contract never started',
    );
  }

  console.log(
    'coop result ' +
      JSON.stringify({
        joined,
        inGame,
        guestId,
        toolId,
        toolKeyPressed,
        placed,
        avatarSeen,
        toolSeen,
      }),
  );
  if (placed) await wait(1500);
} catch (err) {
  coopFail('the two-investigator capture', String(err).split('\n')[0]);
} finally {
  if (hostPage && !coopShotTaken) {
    coopShotTaken = true;
    await shot('two-investigators', 17, hostPage);
  } else if (!hostPage) {
    coopFail('screenshot saved', 'the host page never opened');
  }
  if (hostCtx) await hostCtx.close().catch(() => {});
  if (guestCtx) await guestCtx.close().catch(() => {});
}

if (problems.length) {
  console.log('--- PAGE PROBLEMS ---');
  for (const p of problems.slice(0, 30)) console.log(p);
} else {
  console.log('no page errors');
}

console.log('');
console.log('--- THE SHOTS ---');
console.log('  taken: ' + shots);
if (missingSubjects.length > 0) {
  console.log('  without their subject: ' + missingSubjects.length);
  for (const m of missingSubjects) console.log('    x ' + m);
  console.log('');
  console.log(
    missingSubjects.length +
      ' of the shots photographed nothing: the pictures above are the evidence.',
  );
  closing = true;
  await browser.close();
  process.exit(1);
}
console.log('  every shot photographed what it was waiting for');

closing = true;
await browser.close();
console.log('done');
