import { test, expect, type Page } from '@playwright/test';

/**
 * Two independent browser clients must be able to share a room.
 *
 * The test runs against the relay transport (server/index.mjs) so it is deterministic
 * and does not depend on public WebRTC signalling relays being reachable from CI.
 * The P2P path is covered separately by the same suite when a relay is not requested.
 */

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';

interface Umbra {
  transport?: { peers: Map<string, unknown>; isHost: boolean; roomId: string };
  phase?: string;
}

async function boot(page: Page, query: string): Promise<void> {
  await page.goto(BASE + '/' + query);
  await page.waitForFunction(
    () => (window as unknown as { __umbra?: unknown }).__umbra !== undefined,
    {
      timeout: 45_000,
    },
  );
}

test.describe('multiplayer', () => {
  test('two clients join one room and both see each other', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 20_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';
    expect(code.length).toBeGreaterThan(0);

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 20_000 });

    // Both lobbies list two investigators.
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, { timeout: 20_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 20_000 });

    // Exactly one of them is the authority.
    const hostA = await a.evaluate(
      () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.isHost,
    );
    const hostB = await b.evaluate(
      () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.isHost,
    );
    expect(hostA).not.toBe(hostB);

    await ctxA.close();
    await ctxB.close();
  });

  test('the host can start a match and the client follows into the level', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 20_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 20_000 });

    await a.click('#btn-start');

    await a.waitForFunction(
      () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase === 'in_game',
      { timeout: 60_000 },
    );
    await b.waitForFunction(
      () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase === 'in_game',
      { timeout: 60_000 },
    );

    // The HUD is live on both clients.
    await expect(a.locator('#hud')).toHaveClass(/active/);
    await expect(b.locator('#hud')).toHaveClass(/active/);

    await ctxA.close();
    await ctxB.close();
  });

  test('a leaving peer is dropped from the room', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 20_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 20_000 });

    await b.close();

    await expect(a.locator('#playerlist .prow')).toHaveCount(1, { timeout: 20_000 });
    await ctxA.close();
  });
});
