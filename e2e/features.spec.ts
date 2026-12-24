import { test, expect, type Page } from '@playwright/test';
import {
  HUD_TIMEOUT,
  LOBBY_TIMEOUT,
  QUICK_TIMEOUT,
  boot,
  readCarrying,
  relayQuery,
} from './helpers';

/**
 * Feature-level checks for the objective item and the voice channel.
 *
 * The objective item must appear in the world AND at the same place on every client,
 * because both sides rebuild the level from the shared seed.
 */

/**
 * What the game says the use key will do, in its own words.
 *
 * The prompt under the crosshair is the game's statement of what the key
 * does: "use the video camera" when a tool is in the hand, "open the door"
 * when a doorway is under the crosshair. A test that presses the key has to
 * read it first, because the key is contextual.
 */
const readPrompt = (page: Page): Promise<string> =>
  page.evaluate(() =>
    (document.getElementById('prompt')?.innerHTML ?? '').trim().toLowerCase(),
  );

interface ObjectiveProbe {
  id: string | null;
  kind: string | null;
  pos: { x: number; y: number; z: number } | null;
  destroyed: boolean;
}

const readObjective = (page: Page): Promise<ObjectiveProbe | null> =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: { G: { objectives?: unknown } } })
      .__umbra;
    const sys = g.G.objectives as
      | {
          item: {
            id: string;
            kind: string;
            pos: { x: number; y: number; z: number };
          } | null;
          destroyed(): boolean;
        }
      | undefined;
    if (!sys) return null;
    const item = sys.item;
    return {
      id: item?.id ?? null,
      kind: item?.kind ?? null,
      pos: item ? { x: item.pos.x, y: item.pos.y, z: item.pos.z } : null,
      destroyed: sys.destroyed(),
    };
  });

test.describe('objective item', () => {
  test.setTimeout(720_000);
  test('the item is placed in the world, and in the same place on every client', async ({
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
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, {
      timeout: LOBBY_TIMEOUT,
    });

    // Choose the bone contract before loading in.
    await a.selectOption('#lobby-objective', 'bone');
    await a.click('#btn-start');
    await expect(a.locator('#hud.active')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });
    await expect(b.locator('#hud.active')).toHaveClass(/active/, {
      timeout: HUD_TIMEOUT,
    });

    // Wait for the host's item to exist before taking its place: the value
    // is written on the page's own frame, and a test that reads it before
    // the frame has run reads no item at all.
    await expect
      .poll(async () => (await readObjective(a))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeTruthy();

    const itemA = await readObjective(a);
    expect(itemA, 'the host must publish an objective item').not.toBeNull();
    expect(
      itemA?.id,
      'the host item must have an id before its place is compared',
    ).toBeTruthy();
    expect(itemA?.kind, 'the host item must be the bone the room chose').toBe('bone');
    const posA = itemA?.pos;
    if (!posA) throw new Error('the host item must carry a place, not null');

    // The client is told where the item goes before the night starts, so
    // the item is waited for on the far side too: the value is written on
    // the page's own frame, and a test that reads it once reads a page
    // that has not caught up yet.
    await expect
      .poll(async () => (await readObjective(b))?.id ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toBeTruthy();

    // Determinism: both clients place the item in the same spot, at the
    // host's position. The client's id is there before its place is
    // compared, and an item that is not placed yet has no place at all.
    await expect
      .poll(async () => (await readObjective(b))?.pos ?? null, {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toEqual(posA);

    await ctxA.close();
    await ctxB.close();
  });
});

test.describe("the investigator's tools", () => {
  test.setTimeout(720_000);
  test('a tool in the hand makes a sound', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const relay = relayQuery();
    await boot(page, relay);
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: HUD_TIMEOUT });

    // The click that started the night resumes the audio engine, and a
    // resume is a promise: the context is still suspended a moment after
    // the click, so the state is waited for rather than read once.
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (
              window as unknown as {
                __umbra: { G: { audio: { context: { state: string } } | null } };
              }
            ).__umbra;
            return g.G.audio ? g.G.audio.context.state : null;
          }),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toBe('running');

    // Listen to what the audio engine is asked to play.
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: { audio: { playOneShot: (id: string, opts?: unknown) => void } };
          };
        }
      ).__umbra;
      const audio = g.G.audio;
      const played: string[] = [];
      (window as unknown as { __played?: string[] }).__played = played;
      const original = audio.playOneShot.bind(audio);
      audio.playOneShot = (id: string, opts?: unknown) => {
        played.push(id);
        original(id, opts);
      };
    });

    // The camera is the seventh slot of the loadout, and the shutter is a
    // sound of its own. A test that only asks whether a sound was made at
    // all would be happy with any noise the night makes, so the sound the
    // tool in the hand actually makes is the one that has to be heard.
    await page.keyboard.press('Digit7');
    await expect
      .poll(async () => readCarrying(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [250],
      })
      .toBe('camera');
    // The use key is contextual: a door under the crosshair takes the press
    // and the tool in the hand is not used at all. The investigator starts
    // the night in a doorway, so the camera has to be used from somewhere
    // the door is not. The spec turns the investigator the way a player
    // turns - with the mouse - and the game's own prompt says when the
    // camera is what the key does.
    for (let turn = 0; turn < 8; turn++) {
      if ((await readPrompt(page)).includes('camera')) break;
      await page.evaluate(() => {
        const g = (
          window as unknown as {
            __umbra: { player: { yaw: number } | null };
          }
        ).__umbra;
        if (g.player) g.player.yaw += Math.PI / 4;
      });
      // The prompt is written on the game's own frame, and the runner draws
      // at about a frame a second, so the turn is waited for rather than
      // assumed. A turn that finds no clear view is the loop's business.
      await page
        .waitForFunction(
          () =>
            !(document.getElementById('prompt')?.innerHTML ?? '')
              .toLowerCase()
              .includes('door'),
          undefined,
          { timeout: 5000 },
        )
        .catch(() => undefined);
    }
    // The camera has to be usable: a test that turned away and gave up
    // would prove nothing about the shutter.
    await expect
      .poll(async () => await readPrompt(page), {
        timeout: QUICK_TIMEOUT,
        intervals: [500],
      })
      .toContain('camera');

    await page.keyboard.press('KeyE');

    // The shutter is the sound of the camera in the investigator's own
    // hands: the camera clicks whether or not anything is on the feed, and
    // it clicks once.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as { __played?: string[] }).__played ?? [],
          ),
        { timeout: QUICK_TIMEOUT, intervals: [500] },
      )
      .toContain('cameraShutter');

    await ctx.close();
  });
});

test.describe('the text chat', () => {
  test.setTimeout(720_000);
  test('a line can be typed and sent to the room', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const relay = relayQuery();
    await boot(page, relay);
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    // T opens the line to talk on.
    await page.keyboard.press('KeyT');
    await expect(page.locator('#chat-input')).toBeVisible({ timeout: QUICK_TIMEOUT });

    // The line is typed and sent.
    await page.locator('#chat-input').fill('anyone there');
    await page.locator('#chat-input').press('Enter');
    await expect(page.locator('#chat-input')).toHaveValue('', {
      timeout: QUICK_TIMEOUT,
    });

    // And the room has it.
    await expect(page.locator('#chat')).toContainText('anyone there', {
      timeout: QUICK_TIMEOUT,
    });

    await ctx.close();
  });
});

test.describe('voice chat', () => {
  test.setTimeout(720_000);
  test('the microphone is acquired and push-to-talk engages', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const relay = relayQuery();
    await boot(page, relay);
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, {
      timeout: LOBBY_TIMEOUT,
    });

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const g = (
              window as unknown as {
                __umbra: { G: { voice?: { enabled?: boolean; supported?: boolean } } };
              }
            ).__umbra;
            const v = g.G.voice;
            return v ? { supported: v.supported, enabled: v.enabled } : null;
          }),
        { timeout: QUICK_TIMEOUT },
      )
      .toMatchObject({ supported: true, enabled: true });

    // Hold V and confirm the transmitting indicator appears.
    await page.keyboard.down('KeyV');
    await expect(page.locator('#voice')).toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });
    await page.keyboard.up('KeyV');

    // And the indicator goes away again when the key is released, so it
    // says the investigator is transmitting and not that they were.
    await expect(page.locator('#voice')).not.toHaveClass(/active/, {
      timeout: QUICK_TIMEOUT,
    });

    await ctx.close();
  });
});
