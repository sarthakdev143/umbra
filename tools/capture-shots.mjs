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

const browser = await chromium.launch({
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
/**
 * Take the shot.
 *
 * The number is the shot's place in the list and never moves: a shot whose
 * subject was not there is still taken, so the artifacts are the same
 * twelve pictures whatever the game did, and the picture that shows nothing
 * is the evidence of it.
 *
 * @param {string} name the name of the shot
 * @returns {Promise<string>} the file it was written to
 */
const shot = async (name) => {
  const file = join(OUT, String(++n).padStart(2, '0') + '-' + name + '.png');
  try {
    await page.screenshot({ path: file });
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

await page.goto(BASE + '/?relay=' + encodeURIComponent(RELAY), {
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
await shot('menu');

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
await shot('lobby');

await diagnose('before the shop');
await click('#btn-shop');
await wait(1500);
await diagnose('after the shop');
await subject(
  '03-shop',
  'the truck shop',
  () => {
    const shop = document.getElementById('shop');
    if (!shop) return 'the page has no #shop';
    if (!shop.classList.contains('active')) return 'the shop did not open';
    const grid = document.getElementById('shop-grid');
    if (!grid) return 'the shop has no #shop-grid';
    if (grid.children.length === 0) return 'the shop has nothing in it';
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
  // A step back, where the investigator can stand: the objective is on the
  // floor of a room, and half the time the middle of the room is inside a
  // wardrobe.
  let sx = ox - 1.1;
  let sz = oz;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = ox - Math.sin(a) * 1.1;
    const z = oz - Math.cos(a) * 1.1;
    if (!walkable(x, z)) continue;
    sx = x;
    sz = z;
    break;
  }
  // The investigator is held on the floor the objective is on, upstairs or
  // not, so the picture is of the object and not of a ceiling.
  const stand = () => player.placeAt({ x: sx, y: oy + 1.01, z: sz });
  stand();
  // The hold is released before the investigator picks the objective up, or
  // it puts them back where they were.
  window.__objectiveHold = window.setInterval(stand, 16);
  player.yaw = Math.atan2(-(ox - sx), -(oz - sz));
  // Looking down at the object: a positive pitch turns the camera up, so the
  // objective is below the investigator and the pitch is negative.
  player.pitch = -0.8;
  return { x: ox, y: oy, z: oz };
});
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
  // Let the investigator go, then take the objective.
  await ask('release the objective hold', () => {
    if (window.__objectiveHold) window.clearInterval(window.__objectiveHold);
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
const face = async (tx, tz) => {
  await ask(
    'face the view',
    ([x, z]) => {
      const g = window.__umbra;
      const p = g.player;
      if (!p) return;
      p.yaw = Math.atan2(-(x - p.position.x), -(z - p.position.z));
      p.pitch = 0;
    },
    [tx, tz],
  );
};

/** Stand in the middle of the building and look across it. */
const view = await ask('view across the building', () => {
  window.__viewSpot = null;
  const g = window.__umbra;
  const level = g.G.level;
  const player = g.player;
  const physics = g.G.physics;
  if (!level || !player || !physics) return null;
  const rooms = level.rooms ?? [];
  if (rooms.length < 2) return null;
  const nav = level.nav;
  const walkable = (x, z) => {
    const cx = Math.floor((x - nav.origin.x) / nav.cell);
    const cz = Math.floor((z - nav.origin.z) / nav.cell);
    if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) return false;
    return !!nav.walkable[cz * nav.width + cx];
  };
  // Stand where the investigator can stand and where the far room is in
  // sight: a photograph of a wall is not a photograph of the building. Every
  // ordered room pair is tried, longest first — searching only from rooms[0]
  // missed buildings where no spot in that room can see across, and failed
  // the shot for a reason that was the search, not the building.
  const pairs = [];
  for (let i = 0; i < rooms.length; i++) {
    for (let j = 0; j < rooms.length; j++) {
      if (i === j) continue;
      pairs.push({
        here: rooms[i],
        far: rooms[j],
        d: Math.hypot(rooms[j].pos.x - rooms[i].pos.x, rooms[j].pos.z - rooms[i].pos.z),
      });
    }
  }
  pairs.sort((a, b) => b.d - a.d);
  let spot = null;
  let chosen = null;
  for (const pair of pairs) {
    if (spot) break;
    for (let i = 0; i < 24 && !spot; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = pair.here.pos.x + Math.sin(a) * 1.6;
      const z = pair.here.pos.z + Math.cos(a) * 1.6;
      if (!walkable(x, z)) continue;
      const gap = Math.hypot(pair.far.pos.x - x, pair.far.pos.z - z);
      const reach = physics.firstHitDistance(
        { x, y: 1.6, z },
        { x: pair.far.pos.x, y: 1.6, z: pair.far.pos.z },
      );
      if (reach < gap - 0.4) continue;
      spot = { x, z };
      chosen = pair;
    }
  }
  if (!spot) return null;
  window.__viewSpot = { x: spot.x, z: spot.z };
  player.placeAt({ x: spot.x, y: player.position.y, z: spot.z });
  return {
    from: chosen.here.type,
    to: chosen.far.type,
    distance: Math.round(chosen.d),
    x: chosen.far.pos.x,
    z: chosen.far.pos.z,
  };
});
console.log('view', JSON.stringify(view));
await ensurePointerLock('07-across-the-building');
await subject(
  '07-across-the-building',
  'a view across the building',
  () => {
    const rooms = window.__umbra?.G?.level?.rooms ?? [];
    if (rooms.length < 2) return 'the level has fewer than two rooms';
    if (!window.__viewSpot) {
      return 'no walkable spot with a clear line across the building';
    }
    return true;
  },
  30_000,
);
if (view) {
  await face(view.x, view.z);
  await wait(4000);
}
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
await press('KeyF');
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
  let spot = null;
  for (const r of [2.2, 2.6, 1.8, 3.0, 3.4]) {
    for (let i = 0; i < 24 && !spot; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = px - Math.sin(a) * r;
      const z = pz - Math.cos(a) * r;
      if (!walkable(x, z)) continue;
      // The ghost has to be in sight from the investigator, or the picture is
      // of a wall.
      const reach = physics.firstHitDistance(
        { x: px, y: eyeY, z: pz },
        { x, y: floorY + 1.15, z },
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
  const gy = floorY;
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
  player.pitch = Math.atan2(gy + 1.15 - eyeY, spot.r);

  // The ghost is held where it is, so it cannot wander out of the picture, and
  // on the floor the investigator is standing on, so the picture is of a ghost
  // and not of a ceiling.
  const hold = () => {
    const live = window.__umbra;
    const gh = live.G.ghost;
    if (!gh) return;
    gh.position.x = gx;
    gh.position.z = gz;
    gh.position.y = gy;
  };
  hold();
  window.__ghostHold = window.setInterval(hold, 16);

  // The ghost is made to hunt.
  //
  // A ghost that walks the building has no body: it is only a silhouette
  // the beam can find, so a photograph of one is a photograph of nothing.
  // A hunting ghost manifests, and that is the thing the player is meant to
  // see.
  ghost.forceHunt?.();

  return {
    id: ghost.ghostId,
    mode: ghost.state.mode,
    visible: ghost.state.visible,
    // How far the ghost was held in front of the investigator.
    distance: Math.round(spot.r * 10) / 10,
    eyeY,
  };
});
console.log('ghost', JSON.stringify(ghost));
await ensurePointerLock('09-ghost');
await subject(
  '09-ghost',
  'the ghost, manifested and in sight',
  () => {
    const g = window.__umbra;
    const ghost = g?.G?.ghost;
    if (!ghost) return 'there is no ghost';
    if (window.__ghostSpotError) return window.__ghostSpotError;
    if (!ghost.state?.visible) {
      return (
        'the ghost has not manifested (mode ' + (ghost.state?.mode ?? 'unknown') + ')'
      );
    }
    const camera = g.G.render?.camera;
    const body = g.G.ghostAvatar?.group;
    if (!camera || !body) return 'the ghost has no body in front of the camera';
    if (!body.visible) return 'the ghost body is not being drawn';
    camera.updateMatrixWorld();
    let inFrame = false;
    body.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.getWorldPosition(o.position.clone());
      if (p.distanceTo(camera.position) > 4) return;
      const v = p.clone().project(camera);
      if (Math.abs(v.x) <= 0.35 && Math.abs(v.y) <= 0.35) inFrame = true;
    });
    if (!inFrame) return 'the ghost is not in the middle of the frame';
    return true;
  },
  30_000,
);
await wait(4000);
await diagnose('at the ghost');
await shot('ghost');
if (ghost) {
  // Let the ghost roam again, the way the objective hold is released.
  await ask('release the ghost hold', () => {
    if (window.__ghostHold) window.clearInterval(window.__ghostHold);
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
  '12-results',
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
