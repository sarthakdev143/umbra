import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LONG_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  boot,
  pinGhost,
  readCarrying,
  relayQuery,
} from './helpers';

/**
 * Two independent browser clients must be able to share a room.
 *
 * The test runs against the relay transport (server/index.mjs) so it is deterministic
 * and does not depend on public WebRTC signalling relays being reachable from CI.
 * The P2P path is covered separately by the same suite when a relay is not requested.
 */

interface Umbra {
  transport?: { peers: Map<string, unknown>; isHost: boolean; roomId: string };
  phase?: string;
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
  test.setTimeout(960_000);
  test('two clients join one room and both see each other', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';
    expect(code.length).toBeGreaterThan(0);

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    // The join is a relay round trip on a runner that draws in software, and
    // the page before it is still loading its level: twenty seconds was not
    // enough for the client's lobby to come up.
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });

    // Both lobbies list two investigators.
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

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

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    await a.click('#btn-start');

    await a.waitForFunction(
      () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase === 'in_game',
      { timeout: LONG_TIMEOUT },
    );
    await b.waitForFunction(
      () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase === 'in_game',
      { timeout: LONG_TIMEOUT },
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

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    await b.close();

    await expect(a.locator('#playerlist .prow')).toHaveCount(1, {
      timeout: LOBBY_TIMEOUT,
    });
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

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    // The money each machine had before the night.
    const before = await Promise.all([wallet(a), wallet(b)]);

    // A photo contract: the ghost is photographed and the night is won.
    await a.selectOption('#lobby-objective', 'photo');
    // The ghost is drawn at random on the host, and it is the host that runs
    // it, so the draw is pinned there.
    await pinGhost(a, 'dayan');
    await a.click('#btn-start');
    await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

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
    await expect
      .poll(async () => readCarrying(a), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('camera');
    await a.keyboard.press('KeyE');

    // The host's report appears...
    await expect(a.locator('#results')).toHaveClass(/active/, {
      timeout: LONG_TIMEOUT,
    });
    // ...and so does the client's: the host owns the outcome and publishes it.
    await expect(b.locator('#results')).toHaveClass(/active/, {
      timeout: LONG_TIMEOUT,
    });

    const payout = await payoutOf(a);
    expect(payout).not.toBeNull();
    expect(payout!.total).toBeGreaterThan(0);

    const ids = await Promise.all([selfId(a), selfId(b)]);

    // Each machine took exactly its own share, and nobody else's. The money
    // is waited for: the payout travels over the relay, so it lands on the
    // client a moment after the results screen comes up.
    await expect
      .poll(async () => (await wallet(a)) - before[0], {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(payout!.shares[ids[0]]);
    await expect
      .poll(async () => (await wallet(b)) - before[1], {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(payout!.shares[ids[1]]);
    const after = await Promise.all([wallet(a), wallet(b)]);

    // The split adds up to the whole award. The AI investigators are the
    // game's stand-ins: they count for the survival bonus, but there is no
    // wallet behind them, so their cut is not money that vanished.
    expect(after[0] - before[0] + (after[1] - before[1])).toBe(payout!.total);

    // The report says where the money came from. The panel sets its labels
    // in capitals, so the text is matched the way a player reads it.
    const text = await a.locator('#results').innerText();
    expect(text.toUpperCase()).toContain('YOUR SHARE');
    expect(text.toUpperCase()).toContain('BASE AWARD');

    await ctxA.close();
    await ctxB.close();
  });
  /**
   * The room changing hands.
   *
   * The host owns the simulation, so when it leaves, the next investigator in
   * the room takes it over and the contract carries on: the same ghost, the
   * same journal, the same objective. The contract used to end there, which
   * is a fine thing for a game and a poor thing for a night four people were
   * in the middle of.
   */
  test('the contract carries on when the host leaves it', async ({ browser }) => {
    test.setTimeout(960_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    await boot(a, relayQuery());
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';
    expect(code.length).toBeGreaterThan(0);

    await boot(b, relayQuery() + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    // The host starts the contract, with the ghost it draws pinned.
    await pinGhost(a, 'wraith');
    await a.click('#btn-start');
    await expect(a.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect(b.locator('#hud')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect
      .poll(
        async () =>
          a.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { G: { ghost: { ghostId: string } | null } };
                }
              ).__umbra.G.ghost?.ghostId ?? null,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe('wraith');

    // A reading on the board, so the journal can be seen to carry over.
    const hostId = await a.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              session: {
                recordEvidence: (
                  id: string,
                  tool: string,
                  value: number,
                  player: string,
                ) => void;
              } | null;
            };
            selfId: string;
          };
        }
      ).__umbra;
      g.G.session?.recordEvidence('emf5', 'emf', 5, g.selfId);
      return g.selfId;
    });
    await expect
      .poll(
        async () =>
          b.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: {
                    session: { journal: { list(): unknown[] } } | null;
                  };
                }
              ).__umbra.session?.journal.list().length ?? 0,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBeGreaterThan(0);

    // The host leaves the room.
    await ctxA.close();

    // The other investigator owns the room now.
    await expect
      .poll(
        async () =>
          b.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { transport: { isHost: boolean } | null };
                }
              ).__umbra.transport?.isHost ?? false,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);

    // And the contract carries on: the same ghost, in the new host's hands.
    await expect
      .poll(
        async () =>
          b.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { G: { ghost: { ghostId: string } | null } };
                }
              ).__umbra.G.ghost?.ghostId ?? null,
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe('wraith');

    const after = await b.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            phase: string;
            transport: { isHost: boolean } | null;
            session: {
              match: { players: Record<string, unknown> };
              journal: { list(): unknown[] };
            } | null;
          };
        }
      ).__umbra;
      return {
        phase: g.phase,
        host: g.transport?.isHost ?? false,
        players: Object.keys(g.session?.match.players ?? {}),
        journal: g.session?.journal.list().length ?? 0,
      };
    });
    expect(after.phase).toBe('in_game');
    expect(after.host).toBe(true);
    // The investigator that left is gone from the roster...
    expect(after.players).not.toContain(hostId);
    // ...and the readings are still on the board.
    expect(after.journal).toBeGreaterThan(0);

    await ctxB.close();
  });
});
