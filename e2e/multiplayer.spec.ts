import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LONG_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  RELAY,
  boot,
  holdGhostAt,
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

/**
 * The room code the host's lobby published, waited for.
 *
 * The code is written when the room is registered, and the registration is a
 * relay round trip, so a single read can catch the element still empty.
 */
const roomCode = async (page: Page): Promise<string> => {
  await expect
    .poll(async () => ((await page.textContent('#room-code')) ?? '').trim().length, {
      timeout: LOBBY_TIMEOUT,
      intervals: [250],
    })
    .toBeGreaterThan(0);
  return ((await page.textContent('#room-code')) ?? '').trim();
};

/** Whether this machine is the room's authority. */
const hostFlag = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __umbra: Umbra }).__umbra.transport?.isHost,
  );

/**
 * The share the payout names for a machine.
 *
 * A key the payout left out is a broken split, not a zero: the failure names
 * the machine and the split, so the runner's log says what went wrong.
 */
const shareOf = (payout: { shares: Record<string, number> }, id: string): number => {
  if (!(id in payout.shares)) {
    throw new Error(
      `the payout names no share for ${id}; the split was ${JSON.stringify(
        payout.shares,
      )}`,
    );
  }
  return payout.shares[id] ?? 0;
};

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
    const code = await roomCode(a);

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

    // Exactly one of them is the authority. The role is settled on the host
    // and travels to the other machine over the relay, so it is waited for.
    await expect
      .poll(
        async () => {
          const [hostA, hostB] = [await hostFlag(a), await hostFlag(b)];
          return (
            typeof hostA === 'boolean' && typeof hostB === 'boolean' && hostA !== hostB
          );
        },
        { timeout: LOBBY_TIMEOUT, intervals: [250] },
      )
      .toBe(true);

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

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = await roomCode(a);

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
    await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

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
    const code = await roomCode(a);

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
    await ctxB.close();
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
    // Two clients, a whole night, and the payout's relay round trip on a runner
    // that draws in software: this is the longest test in the suite.
    test.setTimeout(1_800_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = relayQuery();

    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
    const code = await roomCode(a);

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
    // came out of the bag. The hold is an interval in the page, so it ends
    // with the page: both contexts are closed at the end of the test and by
    // the browser fixture if an assertion fails first.
    await holdGhostAt(a, 1.5);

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

    // The payout object can lag the results render on the same publish
    // path as the wallet credit, so poll for it instead of reading once.
    await expect
      .poll(async () => (await payoutOf(a)) !== null, {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe(true);
    const payout = await payoutOf(a);
    expect(payout!.total).toBeGreaterThan(0);

    const ids = await Promise.all([selfId(a), selfId(b)]);
    const shares = [shareOf(payout!, ids[0]), shareOf(payout!, ids[1])];

    // Each machine took exactly its own share, and nobody else's. The money
    // is waited for: the payout travels over the relay, so it lands on the
    // client a moment after the results screen comes up.
    await expect
      .poll(async () => (await wallet(a)) - before[0], {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(shares[0]);
    await expect
      .poll(async () => (await wallet(b)) - before[1], {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBe(shares[1]);
    const after = await Promise.all([wallet(a), wallet(b)]);

    // The split adds up to the whole award. The AI investigators are the
    // game's stand-ins: they count for the survival bonus, but there is no
    // wallet behind them, so their cut is not money that vanished.
    expect(after[0] - before[0] + (after[1] - before[1])).toBe(payout!.total);

    // The report says where the money came from. The panel sets its labels
    // in capitals, so the text is matched the way a player reads it.
    await expect
      .poll(async () => (await a.locator('#results').innerText()).toUpperCase(), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toContain('YOU WERE PAID');
    const text = await a.locator('#results').innerText();
    expect(text.toUpperCase()).toContain('YOU WERE PAID');
    expect(text.toUpperCase()).toContain('BASE AWARD');

    // The client reads the same report. It is handed the payout with the
    // match state, so its screen says what the contract paid and what it
    // took: it used to show the wallet total and nothing else, because it
    // had no payout of its own to show.
    const clientText = await b.locator('#results').innerText();
    expect(clientText.toUpperCase()).toContain('YOU WERE PAID');
    expect(clientText.toUpperCase()).toContain('BASE AWARD');
    // HANDOFF.md: the award is per investigator, not a pot split. The host's
    // payout.total is the sum across the party; each machine's report prints
    // the per-investigator breakdown and its own share, so the figure on the
    // client's screen is this machine's share, not that sum.
    expect(clientText).toContain('$' + shares[1]);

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
    const code = await roomCode(a);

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

    const readAfter = () =>
      b.evaluate(() => {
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
    // Roster, phase and host flag settle on the same publish cadence as
    // the journal/ghost polls above, so wait for the conjunction instead
    // of reading the settled state once.
    await expect
      .poll(
        async () => {
          const s = await readAfter();
          return (
            s.phase === 'in_game' &&
            s.host &&
            !s.players.includes(hostId) &&
            s.journal > 0
          );
        },
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe(true);
    const after = await readAfter();
    expect(after.phase).toBe('in_game');
    expect(after.host).toBe(true);
    // The investigator that left is gone from the roster...
    expect(after.players).not.toContain(hostId);
    // ...and the readings are still on the board.
    expect(after.journal).toBeGreaterThan(0);

    await ctxB.close();
  });
});
