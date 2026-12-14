/**
 * The browser-suite validator.
 *
 * Starts the relay and the preview server, runs the Playwright suite against
 * them, and shuts both down again. The suite renders in software, so it only
 * runs on a hosted runner -- never on the development laptop.
 *
 * Usage: node tools/gravitas-e2e.mjs [playwright args...]
 */

import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const PREVIEW = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY_PORT = process.env.UMBRA_RELAY_PORT ?? '8787';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll until the URL answers, or give up. */
const waitFor = async (url, attempts = 60) => {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return true;
    } catch {
      /* not up yet */
    }
    await wait(1000);
  }
  return false;
};

const children = [];
const start = (name, command, commandArgs, env) => {
  const child = spawn(command, commandArgs, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: false,
  });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) console.log('[' + name + '] exited ' + code);
  });
  children.push(child);
  return child;
};

const stopAll = () => {
  for (const child of children) {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
  }
};

process.on('exit', stopAll);
process.on('SIGINT', () => {
  stopAll();
  process.exit(130);
});

start('relay', 'node', ['server/index.mjs'], { PORT: RELAY_PORT });
start('preview', 'node', [
  'node_modules/vite/bin/vite.js',
  'preview',
  '--port',
  '4173',
  '--host',
  '127.0.0.1',
]);

if (!(await waitFor(PREVIEW))) {
  console.error('the preview server never came up');
  stopAll();
  process.exit(1);
}
await wait(2000);

const playwright = spawn(
  'node',
  ['node_modules/@playwright/test/cli.js', 'test', ...args],
  { stdio: 'inherit', shell: false },
);
playwright.on('exit', (code) => {
  stopAll();
  process.exit(code ?? 1);
});
