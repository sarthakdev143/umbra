import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LONG_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  boot,
  joinViaMenu,
  relayQuery,
  roomCode,
} from './helpers';

/**
 * Two clients, one room, joined the way a player joins: create from the
 * menu, read the code, open the join panel, type the code.
 *
 * Every other two-client spec puts the room in the address
 * (`?room=...`), so the menu path itself - the panel, the code field, the
 * guest who must not be able to start the night - was never exercised.
 * No ghost is pinned here, so there is no Math.random patch to restore;
 * the contexts are closed in finally, as in contract.spec.ts.
 */

interface Umbra {
  phase?: string;
  transport?: { isHost: boolean };
}

const phaseOf = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase ?? null,
  );

const hostFlag = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __umbra?: Umbra }).__umbra?.transport?.isHost ?? null,
  );

/** A host page with a live lobby; returns the room code it published. */
const hostLobby = async (page: Page): Promise<string> => {
  await boot(page, relayQuery());
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, {
    timeout: LOBBY_TIMEOUT,
  });
  return roomCode(page);
};

/** Both lobbies up, both rosters showing two investigators. */
const expectBothInLobby = async (a: Page, b: Page): Promise<void> => {
  await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
  await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: LOBBY_TIMEOUT });
  await expect(a.locator('#playerlist .prow')).toHaveCount(2, {
    timeout: LOBBY_TIMEOUT,
  });
  await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
    timeout: LOBBY_TIMEOUT,
  });
};

test.describe('joining through the menu', () => {
  test.setTimeout(960_000);

  test('create, join by code, guest cannot start, host starts for both', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();

      const code = await hostLobby(a);

      // B arrives with no room in its address: the menu is the only way in.
      await boot(b, relayQuery());
      await joinViaMenu(b, code);
      await expectBothInLobby(a, b);

      // Exactly one authority before anybody starts anything.
      await expect
        .poll(
          async () => {
            const [hostA, hostB] = await Promise.all([hostFlag(a), hostFlag(b)]);
            return (
              typeof hostA === 'boolean' &&
              typeof hostB === 'boolean' &&
              hostA !== hostB
            );
          },
          { timeout: LOBBY_TIMEOUT, intervals: [250] },
        )
        .toBe(true);

      // The guest tries to start the night. The lobby hides Start from
      // non-hosts (ui.ts sets display:none), so a real click can never land;
      // dispatch the click directly to prove the host guard in startMatch
      // itself refuses, not just the hidden button. Twenty samples of both
      // phases, taken over the wait, and not one of them in_game. (A single
      // read would pass instantly and prove nothing.)
      await expect(b.locator('#btn-start')).toBeHidden({ timeout: QUICK_TIMEOUT });
      await b.evaluate(() => {
        document.getElementById('btn-start')?.click();
      });
      let samples = 0;
      let started = 0;
      await expect
        .poll(
          async () => {
            const [phaseA, phaseB] = await Promise.all([phaseOf(a), phaseOf(b)]);
            samples += 1;
            if (phaseA === 'in_game' || phaseB === 'in_game') started += 1;
            return samples >= 20 ? started : -1;
          },
          { timeout: QUICK_TIMEOUT, intervals: [500] },
        )
        .toBe(0);

      // The host picks a tier that is not the default and a contract that
      // tier offers, then starts; both machines follow into the level.
      await a.selectOption('#lobby-diff', 'insane');
      await a.selectOption('#lobby-objective', 'photo');
      await a.click('#btn-start');
      // Wave-19 diagnostic: sample phase plus the lobby error line and the
      // toast on every poll, so a refused or never-started night prints
      // why here instead of a bare timeout. #lobby-err persists
      // (setLobbyError, ui.ts:1383); #toast fades after 2.4 s (ui.ts:2009),
      // so it has to be sampled continuously. No contract pending/refusal
      // field is exposed on the debug handle (startMatch keeps the refusal
      // local and surfaces it only via setLobbyError/toast), so these two
      // DOM lines are the whole observable surface.
      let startDiag = { phase: null as string | null, lobbyErr: '', toast: '' };
      const readStartDiag = async () => {
        startDiag = await a.evaluate(() => ({
          phase: (window as unknown as { __umbra?: Umbra }).__umbra?.phase ?? null,
          lobbyErr: document.getElementById('lobby-err')?.textContent ?? '',
          toast: document.getElementById('toast')?.textContent ?? '',
        }));
        return startDiag.phase;
      };
      try {
        await expect
          .poll(readStartDiag, { timeout: LONG_TIMEOUT, intervals: [500] })
          .toBe('in_game');
      } catch (err) {
        throw new Error(
          `host start timed out; diagnostics: ${JSON.stringify(startDiag)}`,
          { cause: err },
        );
      }
      await b.waitForFunction(
        () => (window as unknown as { __umbra?: Umbra }).__umbra?.phase === 'in_game',
        { timeout: LONG_TIMEOUT },
      );
      await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
      await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('a code padded with whitespace still joins', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();

      const code = await hostLobby(a);
      await boot(b, relayQuery());
      // The game trims the field when the button is pressed; the helper
      // must not trim for it, or this proves nothing.
      await joinViaMenu(b, '  ' + code + '  ');
      await expectBothInLobby(a, b);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('a lowercase code joins the same room', async ({ browser }) => {
    // Expected to fail today: nothing upper-cases the typed code (ui.ts
    // trims only), and the relay treats room ids as case-sensitive, so a
    // lowercase code opens a different, empty room. Remove test.fail()
    // when the join normalises case.
    test.fail();
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();

      const code = await hostLobby(a);
      await boot(b, relayQuery());
      await joinViaMenu(b, code.toLowerCase());
      await expectBothInLobby(a, b);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('a wrong code is refused with a join error, still on the menu', async ({
    browser,
  }) => {
    // Expected to fail today: the relay creates any room it is asked for,
    // so a wrong code is not an error - the guest lands alone in a fresh
    // lobby. Remove test.fail() when a nonexistent room is refused.
    test.fail();
    const ctx = await browser.newContext();
    try {
      const page = await ctx.newPage();
      await boot(page, relayQuery());
      // 'O' and '9' are outside the code alphabet, so no host can have
      // published this code.
      await joinViaMenu(page, 'OOOO99');
      await expect
        .poll(async () => ((await page.textContent('#join-err')) ?? '').trim().length, {
          timeout: QUICK_TIMEOUT,
          intervals: [500],
        })
        .toBeGreaterThan(0);
      await expect(page.locator('#lobby')).not.toHaveClass(/active/);
    } finally {
      await ctx.close();
    }
  });
});
