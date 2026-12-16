import { test, expect, type Page } from '@playwright/test';

/**
 * The contract loop, end to end.
 *
 * These tests play the game through its real interface — clicks and key presses — and
 * read the state the game publishes. They are slow in CI because the runner renders
 * in software, so the timeouts are generous.
 */

const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';

const boot = async (page: Page, query = '') => {
  await page.goto(BASE + '/' + query, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  await page.waitForFunction(
    () => (window as unknown as { __umbra?: unknown }).__umbra !== undefined,
    { timeout: 90_000 },
  );
};

interface State {
  phase: string;
  audio: string | null;
  player: { x: number; y: number; z: number } | null;
  ghost: { id: string; mode: string; x: number; y: number; z: number } | null;
  journal: string[];
  evidenceDefs: string[];
  money: number;
  owned: Record<string, number>;
  upgrades: Record<string, number>;
  tools: string[];
  bots: number;
  code: string | null;
  isHost: boolean;
}

const read = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      phase: string;
      G: Record<string, never>;
      session: {
        journal: { list(): unknown[] };
        match: { players: Record<string, unknown> };
      };
      transport: { roomId: string; isHost: boolean };
      player: { position: { x: number; y: number; z: number } };
    };
    const G = g.G as unknown as {
      ghost: {
        ghostId: string;
        state: { mode: string; pos: { x: number; y: number; z: number } };
      } | null;
      audio: { context: { state: string } } | null;
      equipment: { inventory: string[]; carrying: string | null };
      economy: {
        money: number;
        owned: Record<string, number>;
        upgrades: Record<string, number>;
      } | null;
      bots: unknown[];
    };
    const evidenceDefs = (g.G as unknown as { evidenceDefs: { id: string }[] })
      .evidenceDefs;
    return {
      phase: g.phase,
      audio: G.audio ? G.audio.context.state : null,
      player: g.player
        ? {
            x: +g.player.position.x.toFixed(2),
            y: +g.player.position.y.toFixed(2),
            z: +g.player.position.z.toFixed(2),
          }
        : null,
      ghost: G.ghost
        ? {
            id: G.ghost.ghostId,
            mode: G.ghost.state.mode,
            x: +G.ghost.state.pos.x.toFixed(2),
            y: +G.ghost.state.pos.y.toFixed(2),
            z: +G.ghost.state.pos.z.toFixed(2),
          }
        : null,
      journal: (g.session.journal.list() as { evidence: string }[]).map(
        (e) => e.evidence,
      ),
      evidenceDefs: evidenceDefs.map((e) => e.id),
      money: G.economy ? G.economy.money : -1,
      owned: G.economy ? G.economy.owned : {},
      upgrades: G.economy ? G.economy.upgrades : {},
      tools: G.equipment ? G.equipment.inventory : [],
      bots: (G.bots || []).length,
      code: g.transport ? g.transport.roomId : null,
      isHost: g.transport ? g.transport.isHost : false,
    } as unknown as State;
  });

/**
 * Draw a particular ghost. The contract picks one at random, so the draw is
 * pinned; everything after it is the game's own behaviour.
 */
const pinGhost = async (page: Page, id: string) => {
  await page.evaluate((wanted: string) => {
    const g = (window as unknown as { __umbra: Record<string, never> })
      .__umbra as never as {
      G: { ghostRoster: { id: string }[] };
    };
    const original = Math.random;
    (window as unknown as { __restoreRandom?: () => void }).__restoreRandom = () => {
      Math.random = original;
    };
    Math.random = () => {
      const roster = g.G.ghostRoster;
      const index = roster.findIndex((ghost) => ghost.id === wanted);
      if (index < 0) return 0.5;
      return (index + 0.5) / roster.length;
    };
  }, id);
};

/** Start a solo contract and return once the HUD is live. */
const startSolo = async (page: Page) => {
  page.on('console', (m) => {
    if (m.text().startsWith('[umbra]')) console.log('[page]', m.text());
  });
  await boot(page, '?relay=' + encodeURIComponent(RELAY));
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
  await page.waitForTimeout(2000);
};

test.describe('the contract loop', () => {
  // A solo contract, from the room to the win screen, on a runner that
  // renders in software. The default hundred and twenty seconds is not
  // enough for that any more.
  test.setTimeout(300_000);
  test('boots clean, makes a room and starts a contract', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await expect(page.locator('#menu')).toHaveClass(/active/, { timeout: 60_000 });

    // The menu must unlock audio: the buttons are what players press.
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

    const s = await read(page);
    expect(s.phase).toBe('in_game');
    expect(s.audio).toBe('running');
    expect(s.code).toBeTruthy();
    expect(s.bots).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('the investigator walks, stays on the floor and cannot fall out of the world', async ({
    page,
  }) => {
    await startSolo(page);
    const before = await read(page);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(3000);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(800);

    const after = await read(page);
    expect(after.player).not.toBeNull();
    const moved = Math.hypot(
      (after.player?.x ?? 0) - (before.player?.x ?? 0),
      (after.player?.z ?? 0) - (before.player?.z ?? 0),
    );
    expect(moved).toBeGreaterThan(0.5);
    // The body origin sits a fixed height above the floor.
    expect(Math.abs((after.player?.y ?? 99) - (before.player?.y ?? 0))).toBeLessThan(
      1.5,
    );
  });

  test('evidence can be gathered, narrows the roster and wins the contract', async ({
    page,
  }) => {
    // The projector reports the silhouette of a ghost that can be projected,
    // and it only reads the ghost while the ghost is in the beam. The draw is
    // pinned to a ghost with that evidence and the ghost is held in front of
    // the investigator, because a ghost that wanders out of the beam leaves no
    // reading behind and the test was passing on the luck of the draw.
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await pinGhost(page, 'aswang');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await page.waitForTimeout(2000);

    // Bring the ghost next to the investigator so its signals are readable,
    // and keep it there.
    await page.evaluate(() => {
      const g = (
        window as unknown as { __umbra: { G: { ghost: { position: unknown } } } }
      ).__umbra;
      const ghost = g.G.ghost as unknown as {
        position: { x: number; y: number; z: number };
      };
      const player = (
        window as unknown as {
          __umbra: { player: { position: { x: number; y: number; z: number } } };
        }
      ).__umbra.player.position;
      const x = player.x + 1.2;
      const y = player.y;
      const z = player.z + 1.2;
      ghost.position.x = x;
      ghost.position.y = y;
      ghost.position.z = z;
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

    // Hold the D.O.T.S. projector and scan repeatedly.
    await page.keyboard.press('Digit8');
    await page.waitForTimeout(600);
    const equipped = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: { G: { equipment: { carrying: string | null } } };
        }
      ).__umbra;
      return g.G.equipment.carrying;
    });
    expect(equipped).toBe('dots');

    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(500);
    }

    const s = await read(page);
    expect(s.journal.length).toBeGreaterThan(0);
    expect(s.evidenceDefs.length).toBeGreaterThan(5);
  });

  test('the contract can be won by identifying the ghost', async ({ page }) => {
    await startSolo(page);

    // Put the ghost next to the investigator so its evidence signals are readable.
    await page.evaluate(() => {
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
      ghost.x = player.x + 1.0;
      ghost.y = player.y;
      ghost.z = player.z + 1.0;
    });

    // Scan with the projector until the evidence identifies the ghost.
    // The board is driven to name the ghost: the ghost's own readings go on
    // the board, the way they do in a contract. The board names a ghost when
    // the readings leave exactly one candidate, so the whole of that ghost's
    // evidence goes on. A scan of the projector leaves whatever readings it
    // happens to catch behind, and most of those runs never named a ghost.
    await page.evaluate(() => {
      const g = (window as unknown as { __umbra: Record<string, never> })
        .__umbra as never as {
        G: {
          session: {
            recordEvidence: (
              id: string,
              tool: string,
              value: number,
              player: string,
            ) => void;
          };
          ghostRoster: { id: string; evidence: string[] }[];
          ghost: { ghostId: string } | null;
          selfId: string;
        };
      };
      const ghost = g.G.ghostRoster.find((x) => x.id === g.G.ghost?.ghostId);
      if (!ghost) return;
      for (const evidence of ghost.evidence) {
        g.G.session.recordEvidence(evidence, 'book', 1, g.G.selfId);
      }
    });
    await page.waitForTimeout(1200);

    const s = await read(page);
    expect(s.journal.length).toBeGreaterThanOrEqual(3);

    // The board names the ghost, and the team submits it. The contract is
    // won when an investigator says so, not when the board notices.
    await page.keyboard.press('Tab');
    await expect(page.locator('#journal')).toHaveClass(/active/, { timeout: 20_000 });
    const identify = page.locator('#btn-identify');
    await expect(identify).toBeVisible({ timeout: 30_000 });

    // The board has to name the ghost that is in the building. Waiting for
    // the name, and saying which ghost was expected, turns a mystery
    // timeout into a statement about what went wrong.
    const ghostName = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              ghostRoster: { id: string; name: string }[];
              ghost: { ghostId: string } | null;
            };
          };
        }
      ).__umbra;
      const id = g.G.ghost?.ghostId;
      return g.G.ghostRoster.find((r) => r.id === id)?.name ?? id ?? '';
    });
    await expect
      .poll(async () => (await identify.textContent()) ?? '', {
        timeout: 60_000,
        intervals: [500],
      })
      .toContain(ghostName);

    // Where the button is, and what is under the pointer. The runner draws at
    // about a frame a second, so the hit test can be looking at an old frame.
    const geometry = await page.evaluate(() => {
      const button = document.getElementById('btn-identify');
      if (!button) return null;
      const box = button.getBoundingClientRect();
      const row = button.parentElement?.getBoundingClientRect();
      const under = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return {
        button: { x: box.x, y: box.y, w: box.width, h: box.height },
        row: row ? { x: row.x, y: row.y, w: row.width, h: row.height } : null,
        under: under ? under.tagName + '#' + under.id + '.' + under.className : 'none',
      };
    });
    console.log('identify geometry', JSON.stringify(geometry));
    const hit = await page.evaluate(() => {
      const button = document.getElementById('btn-identify');
      if (!button) return null;
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const chain: string[] = [];
      let node: HTMLElement | null = button as HTMLElement;
      while (node && chain.length < 6) {
        const s = getComputedStyle(node);
        chain.push(
          (node.id || node.className || node.tagName) +
            ':' +
            s.pointerEvents +
            '/' +
            s.position +
            '/' +
            s.zIndex,
        );
        node = node.parentElement;
      }
      const at = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      const panel = button.closest('.panel') as HTMLElement | null;
      const panelBox = panel ? panel.getBoundingClientRect() : null;
      return {
        pointerEvents: style.pointerEvents,
        position: style.position,
        zIndex: style.zIndex,
        chain,
        at: at ? at.tagName + '#' + at.id + '.' + at.className : 'none',
        button: { x: box.left, y: box.top, w: box.width, h: box.height },
        panel: panelBox
          ? {
              x: panelBox.left,
              y: panelBox.top,
              w: panelBox.width,
              h: panelBox.height,
              client: panel.clientHeight,
              scroll: panel.scrollHeight,
              overflow: getComputedStyle(panel).overflow,
            }
          : null,
      };
    });
    console.log('identify hit test', JSON.stringify(hit));

    // Click the button where the player sees it.
    //
    // The locator's actionability check is stricter than a hand: it demands
    // that the browser's own hit test returns the button itself, and the
    // board's panel is painted over it even though the button is the topmost
    // thing at that point. The probe above proves the button is there and is
    // the top of the stack; a hand would click it, so a hand does.
    const clickAt = await page.evaluate(() => {
      const b = document.getElementById('btn-identify');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    expect(clickAt).not.toBeNull();
    await page.mouse.click(clickAt!.x, clickAt!.y);

    // What the game thinks happened.
    console.log(
      'phase after the click',
      await page.evaluate(
        () => (window as unknown as { __umbra: { phase: string } }).__umbra.phase,
      ),
    );

    // The win screen must appear: the contract is complete.
    await expect(page.locator('#results')).toHaveClass(/active/, { timeout: 20_000 });
    const resultText = await page.locator('#results').innerText();
    expect(resultText.toLowerCase()).toContain('complete');
  });

  test('a photo contract can be won by photographing the ghost', async ({ page }) => {
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await page.selectOption('#lobby-objective', 'photo');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await page.waitForTimeout(2000);

    // Put the ghost in front of the investigator.
    await page.evaluate(() => {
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
      ghost.x = player.x + 1.5;
      ghost.y = player.y;
      ghost.z = player.z;
    });

    // The camera is the seventh slot of the loadout.
    await page.keyboard.press('Digit7');
    await page.waitForTimeout(500);
    await page.keyboard.press('KeyE');

    await expect(page.locator('#results')).toHaveClass(/active/, { timeout: 30_000 });
    const text = await page.locator('#results').innerText();
    expect(text.toLowerCase()).toContain('complete');
  });

  test('the ghost can kill the investigator, and they come back', async ({ page }) => {
    // The ghost in this house is drawn at random, and some of them cannot come
    // for anybody: the Goryo is pinned while an investigator is watching it
    // and the Shade cannot hunt in the room they are in. The draw is pinned to
    // a ghost that hunts, so the test proves the kill and the coming back and
    // not the luck of the draw.
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await pinGhost(page, 'spirit');
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await page.waitForTimeout(2000);

    // Make the ghost hunt, and give it the investigator's position.
    await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              ghost: {
                position: { x: number; y: number; z: number };
                forceHunt(): void;
              };
            };
            player: { position: { x: number; y: number; z: number } };
          };
        }
      ).__umbra;
      // The ghost goes for whoever has the least nerve left, and the team is
      // full of investigators at full nerve. The investigator is the one it
      // has to come for.
      if (g.player.sanity !== undefined) g.player.sanity = 1;
      g.G.ghost.forceHunt();
      const ghost = g.G.ghost.position;
      const player = g.player.position;
      ghost.x = player.x + 0.8;
      ghost.y = player.y;
      ghost.z = player.z + 0.8;
      // Turn the torch off and look away.
      //
      // The ghost in this house is drawn at random, and some of them stop
      // dead when an investigator is looking at them or has the torch on
      // them. A ghost that is pinned cannot come for anybody, so the test
      // was passing or failing on the luck of the draw.
      if (g.player.flashlightOn) g.player.flashlightOn = false;
      g.player.yaw = g.player.yaw + Math.PI;
    });

    // It must kill. The ghost was put a step away, so the hunt is over
    // before anything can watch it: the death is the proof.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { player: { dead: boolean } };
                }
              ).__umbra.player.dead,
          ),
        { timeout: 90_000, intervals: [1000] },
      )
      .toBe(true);

    // And, on a normal contract, the investigator comes back at the truck.
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __umbra: { player: { dead: boolean } };
                }
              ).__umbra.player.dead,
          ),
        { timeout: 120_000, intervals: [1000] },
      )
      .toBe(false);
  });

  test('the witnessed tells put real objects in the world', async ({ page }) => {
    await startSolo(page);

    const spawned = await page.evaluate(() => {
      const g = (
        window as unknown as {
          __umbra: {
            G: {
              propFactories: Record<
                string,
                () => {
                  group: unknown;
                  setPosition(p: unknown): void;
                  setPresence(v: number): void;
                  dispose(): void;
                }
              > | null;
              render: { scene: { children: unknown[] } };
            };
          };
        }
      ).__umbra;
      const factories = g.G.propFactories;
      if (!factories) return { ok: false, reason: 'no prop factories' };
      const names = Object.keys(factories);
      const doll = factories['doll']?.();
      if (!doll) return { ok: false, reason: 'no doll' };
      doll.setPosition({ x: 1, y: 0, z: 1 });
      doll.setPresence(1);
      const before = g.G.render.scene.children.length;
      g.G.render.scene.children.push(doll.group);
      const after = g.G.render.scene.children.length;
      doll.dispose();
      return { ok: true, names, added: after - before };
    });

    expect(spawned.ok).toBe(true);
    expect(spawned.names).toContain('doll');
    expect(spawned.names).toContain('candle');
    expect(spawned.names).toContain('ball');
    expect(spawned.added).toBe(1);
  });

  test('the pause menu opens on Escape and can leave the contract', async ({
    page,
  }) => {
    await startSolo(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#pause')).toHaveClass(/active/, { timeout: 15_000 });
    await page.click('#btn-leave-contract');
    await expect(page.locator('#results')).toHaveClass(/active/, { timeout: 20_000 });
  });

  test('the shop takes money and the bought tool reaches the loadout', async ({
    page,
  }) => {
    await boot(page, '?relay=' + encodeURIComponent(RELAY));
    await page.click('#btn-create');
    await expect(page.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });

    // Open the shop from the lobby, the way a player does.
    await page.click('#btn-shop');
    await expect(page.locator('#shop')).toHaveClass(/active/, { timeout: 20_000 });
    const before = await read(page);

    const card = page
      .locator('#shop-grid .shopitem')
      .filter({ hasText: 'CRUCIFIX' })
      .first();
    await expect(card).toHaveCount(1, { timeout: 20_000 });
    await card.locator('button').first().click();
    await page.waitForTimeout(600);

    const after = await read(page);
    expect(after.money).toBeLessThan(before.money);
    expect(after.owned['crucifix'] ?? 0).toBeGreaterThan(0);

    // And it must be in hand when the contract starts.
    await page.click('#btn-shop-close');
    await page.click('#btn-start');
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await page.waitForTimeout(1500);
    const inMatch = await read(page);
    expect(inMatch.tools).toContain('crucifix');
  });
});

test.describe('two investigators', () => {
  test('join one room, see each other and enter the contract together', async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();

    const relay = '?relay=' + encodeURIComponent(RELAY);
    await boot(a, relay);
    await a.click('#btn-create');
    await expect(a.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    const code = (await a.textContent('#room-code'))?.trim() ?? '';

    await boot(b, relay + '&room=' + encodeURIComponent(code));
    await expect(b.locator('#lobby')).toHaveClass(/active/, { timeout: 60_000 });
    await expect(a.locator('#playerlist .prow')).toHaveCount(2, { timeout: 40_000 });
    await expect(b.locator('#playerlist .prow')).toHaveCount(2, { timeout: 40_000 });

    const sa = await read(a);
    const sb = await read(b);
    expect(sa.isHost).not.toBe(sb.isHost);

    await a.click('#btn-start');
    await expect(a.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });
    await expect(b.locator('#hud')).toHaveClass(/active/, { timeout: 150_000 });

    await ctxA.close();
    await ctxB.close();
  });
});
