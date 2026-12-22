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

/** The money in a machine's wallet. */
const wallet = (page: Page) =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: { G: { economy: { money: number } | null } };
      }
    ).__umbra;
    return g.G.economy ? g.G.economy.money : -1;
  });

/** The id this machine plays under. */
const selfId = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: { G: { selfId: string } } }).__umbra;
    return g.G.selfId;
  });

/** The payout the host published, if there is one. */
const payoutOf = (page: Page) =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: {
          G: { payout: { total: number; shares: Record<string, number> } | null };
        };
      }
    ).__umbra;
    const p = g.G.payout;
    return p ? { total: p.total, shares: p.shares } : null;
  });

test.describe('multiplayer', () => {
  test('two clients join one room and both see each other', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';
    expect(code.length).toBeGreaterThan(0);

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    // The join is a relay round trip on a runner that draws in software, and
    // the page before it is still loading its level: twenty seconds was not
    // enough for the client's lobby to come up.
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });

    // Both lobbies list two investigators.
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });

    // Exactly one of them is the authority.
    const hostA = await a.evaluate(
      () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.isHost,
    );
    const hostB = await b.evaluate(
      () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.isHost,
    );
    expect(hostA).not.toBe(hostB);

    // The invite link carries the way the host is connected as well as the
    // room. It used to carry only the room, so a friend who opened the link
    // went looking for the room on the other transport, where the host is
    // not, and the two of them never met.
    await a.evaluate(() => {
      const w = window as unknown as { __copied?: string };
      w.__copied = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            w.__copied = text;
          },
        },
      });
    });
    await a.click('#btn-copy-link');
    const link = await a.evaluate(
      () => (window as unknown as { __copied?: string }).__copied ?? '',
    );
    expect(link).toContain('relay=');
    expect(link).toContain('room=' + encodeURIComponent(code));

    await ctxA.close();
    await ctxB.close();
  });

  test('the room says so when the host leaves before the night', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });

    // The host walks out. Nobody is left who can begin the contract, and the
    // player has to be told: the room used to sit there with no way to start
    // and no reason why.
    await a.close();

    await expect(b.locator('#lobby-err')).toContainText(/host left/i, {
      timeout: 60_000,
    });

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
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });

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
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });

    await b.close();

    await expect(a.locator('#playerlist .prow')).toHaveCount(1, { timeout: 90_000 });
    await ctxA.close();
  });

  /**
   * The money.
   *
   * The wallet is personal: every machine keeps its own, so the host
   * publishes the split and each machine takes the share that belongs to it.
   * This plays a contract to its end with two investigators in the room and
   * checks that the money lands once, on the right machine, and adds up.
   */
  test('the contract pays out once, and each machine takes only its own share', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 90_000 });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 90_000 });

    // The money each machine had before the night.
    const before = await Promise.all([wallet(a), wallet(b)]);

    // A photo contract: the ghost is photographed and the night is won.
    await a.selectOption('#lobby-objective', 'photo');
    await a.click('#btn-start');
    await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: 120_000 });
    await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: 120_000 });

    // Put the ghost in front of the investigator on the host, which is the
    // machine that runs the ghost.
    //
    // The ghost is held there: it roams, and a runner that draws at about a
    // frame a second would let it walk out of the picture before the camera
    // came out of the bag.
    await a.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: { ghost: { position: { x: number; y: number; z: number } } };
            player: { position: { x: number; y: number; z: number } };
          };
        }
      ).__umbra;
      const ghost = g.G.ghost.position;
      const player = g.player.position;
      const x = player.x + 1.5;
      const y = player.y;
      const z = player.z;
      ghost.x = x;
      ghost.y = y;
      ghost.z = z;
      window.setInterval(() => {
        const live = (
          window as unknown as {
            __umbra: {
              G: { ghost: { position: { x: number; y: number; z: number } } };
            };
          }
        ).__umbra;
        live.G.ghost.position.x = x;
        live.G.ghost.position.y = y;
        live.G.ghost.position.z = z;
      }, 16);
    });

    // The camera is the seventh slot of the loadout.
    await a.keyboard.press('Digit7');
    await a.waitForTimeout(800);
    await a.keyboard.press('KeyE');

    // The host's report appears...
    await expect(a.locator('#results')).toHaveClass(/active/, { timeout: 120_000 });
    // ...and so does the client's: the host owns the outcome and publishes it.
    await expect(b.locator('#results')).toHaveClass(/active/, { timeout: 120_000 });

    const payout = await payoutOf(a);
    expect(payout).not.toBeNull();
    expect(payout!.total).toBeGreaterThan(0);

    const ids = await Promise.all([selfId(a), selfId(b)]);
    const after = await Promise.all([wallet(a), wallet(b)]);

    // Each machine took exactly its own share, and nobody else's.
    expect(after[0] - before[0]).toBe(payout!.shares[ids[0]]);
    expect(after[1] - before[1]).toBe(payout!.shares[ids[1]]);

    // The split adds up to the whole award. The AI investigators are the
    // game's stand-ins: they count for the survival bonus, but there is no
    // wallet behind them, so their cut is not money that vanished.
    expect(after[0] - before[0] + (after[1] - before[1])).toBe(payout!.total);

    // The report says where the money came from. The panel sets its labels
    // in capitals, so the text is matched the way a player reads it.
    const text = await a.locator('#results').innerText();
    expect(text.toUpperCase()).toContain('YOUR SHARE');
    expect(text.toUpperCase()).toContain('BASE AWARD');

    // The client reads the same report. It is handed the payout with the
    // match state, so its screen says what the contract paid and what it
    // took: it used to show the wallet total and nothing else, because it
    // had no payout of its own to show.
    const clientText = await b.locator('#results').innerText();
    expect(clientText.toUpperCase()).toContain('YOUR SHARE');
    expect(clientText.toUpperCase()).toContain('BASE AWARD');
    // Both machines were paid the same award, so both reports carry it.
    expect(clientText).toContain('$' + payout!.total);

    await ctxA.close();
    await ctxB.close();
  });
});
