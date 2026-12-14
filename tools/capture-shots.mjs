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
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--no-sandbox',
  ],
});

const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 300));
});

await mkdir(OUT, { recursive: true });

let n = 0;
const shot = async (name) => {
  const file = join(OUT, String(++n).padStart(2, '0') + '-' + name + '.png');
  await page.screenshot({ path: file });
  console.log('shot', file);
};

const active = (sel) =>
  page.waitForFunction(
    (s) => document.querySelector(s)?.classList.contains('active'),
    sel,
    { timeout: 120_000 },
  );

await page.goto(BASE + '/?relay=' + encodeURIComponent(RELAY), {
  waitUntil: 'domcontentloaded',
  timeout: 120_000,
});
await page.waitForFunction(() => window.__umbra !== undefined, { timeout: 120_000 });
await wait(4000);
await shot('menu');

await page.click('#btn-create');
await active('#lobby');
await wait(2500);
await shot('lobby');

await page.click('#btn-shop');
await active('#shop');
await wait(1500);
await shot('shop');
await page.click('#btn-shop-close');
await wait(600);

await page.click('#btn-start');
await active('#hud');
await wait(6000);
await shot('hud');

// The torch on, looking down a corridor.
await page.keyboard.press('KeyF');
await wait(4000);
await shot('torch');

// Walk the investigator to the ghost and look straight at it.
const ghostSeen = await page.evaluate(() => {
  const g = window.__umbra;
  const ghost = g.G.ghost;
  const player = g.player;
  if (!ghost || !player) return null;
  const gx = ghost.state.pos.x;
  const gz = ghost.state.pos.z;
  const px = player.position.x;
  const pz = player.position.z;
  const d = Math.hypot(gx - px, gz - pz);
  if (d > 2.2) {
    player.placeAt({
      x: gx - Math.cos(Math.atan2(gx - px, gz - pz)) * 2,
      y: player.position.y,
      z: gz - Math.sin(Math.atan2(gx - px, gz - pz)) * 2,
    });
  }
  player.yaw = Math.atan2(gx - player.position.x, gz - player.position.z);
  return { mode: ghost.state.mode, visible: ghost.state.visible, distance: d };
});
console.log('ghost state', JSON.stringify(ghostSeen));
await wait(4000);
await shot('ghost');

// The evidence board.
await page.keyboard.press('Tab');
await wait(1500);
await shot('journal');
await page.keyboard.press('Tab');
await wait(800);

// The pause menu.
await page.keyboard.press('Escape');
await wait(1500);
await shot('pause');

if (problems.length) {
  console.log('--- PAGE PROBLEMS ---');
  for (const p of problems.slice(0, 30)) console.log(p);
} else {
  console.log('no page errors');
}

await browser.close();
console.log('done');
