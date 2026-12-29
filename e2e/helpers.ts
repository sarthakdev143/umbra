import { expect, type Page } from '@playwright/test';

/**
 * The helpers every spec in this suite needs.
 *
 * They live in one place because the suite was red four times in a row and
 * every cause was a copy of one of these that had drifted: a ghost that was
 * drawn at random, a state that was read before the game had written it, and
 * a timeout that did not match a machine that renders in software.
 *
 * Nothing here waits for a number of milliseconds. The runner draws at about
 * a frame a second, so a helper waits for the state the game publishes.
 */

/** The runner's environment, without pulling in the node type definitions. */
declare const process: { env: Record<string, string | undefined> };

export const BASE = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
export const RELAY = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:8787/relay';

/** The query that puts the game on the relay, so CI needs no public STUN. */
export const relayQuery = (): string => '?relay=' + encodeURIComponent(RELAY);

/**
 * The query that fixes the night, so every CI run plays the same building.
 *
 * The game seeds the contract from Date.now() unless a caller passes ?seed=N,
 * which made every test and capture a different night and every CI verdict a
 * coin landing. A fixed seed here makes red mean bug and green mean fixed.
 */
export const seedQuery = (): string =>
  '&seed=' + (process.env.UMBRA_SEED ?? '20251214');

/**
 * How long to wait for each kind of state.
 *
 * A state the game reaches within a second gets ninety seconds; a state that
 * takes minutes - a contract, a hunt - gets three hundred.
 *
 * The runner renders in software, so the game's own clock runs about twenty
 * times slower than the wall clock: the simulation clamps a frame to fifty
 * milliseconds, and a frame takes a second. A hunt that takes ten seconds of
 * game time therefore takes three minutes of real time.
 */
export const BOOT_TIMEOUT = 90_000;
export const LOBBY_TIMEOUT = 90_000;
export const HUD_TIMEOUT = 150_000;
export const QUICK_TIMEOUT = 90_000;
export const LONG_TIMEOUT = 300_000;

/** Open the game and wait for the debug handle to exist. */
export const boot = async (page: Page, query = ''): Promise<void> => {
  // Every CI run plays the same night: the seed is appended unless the
  // caller already set one, so the camera, the payout and the ghost tests are
  // reproducible instead of random.
  const hasSeed = query.includes('seed=');
  const hasQ = query.startsWith('?');
  const url = hasSeed ? query : hasQ ? query + seedQuery() : '?' + seedQuery().slice(1);
  await page.goto(BASE + '/' + url, {
    waitUntil: 'domcontentloaded',
    timeout: BOOT_TIMEOUT,
  });
  await page.waitForFunction(
    () => (window as unknown as { __umbra?: unknown }).__umbra !== undefined,
    { timeout: BOOT_TIMEOUT },
  );
};

/**
 * The room code the host's lobby published, waited for.
 *
 * The code is written when the room is registered, and the registration is a
 * relay round trip, so a single read can catch the element still empty.
 * (Lifted from multiplayer.spec.ts, where it was local to that file.)
 */
export const roomCode = async (page: Page): Promise<string> => {
  await expect
    .poll(async () => ((await page.textContent('#room-code')) ?? '').trim().length, {
      timeout: LOBBY_TIMEOUT,
      intervals: [250],
    })
    .toBeGreaterThan(0);
  return ((await page.textContent('#room-code')) ?? '').trim();
};

/**
 * Join a room the way a player does: menu, join panel, code, go.
 *
 * The code is filled exactly as given - the game trims it when the button
 * is pressed, so trimming here would hide that. Nothing here waits for the
 * lobby: the join is a relay round trip, and the caller waits for the
 * lobby state it expects.
 */
export const joinViaMenu = async (page: Page, code: string): Promise<void> => {
  await page.click('#btn-join');
  await expect(page.locator('#join-code')).toBeVisible({ timeout: QUICK_TIMEOUT });
  await page.fill('#join-code', code);
  await page.click('#btn-join-go');
};

/**
 * Draw a particular ghost.
 *
 * The contract picks its ghost at random and the ghosts differ: some cannot
 * hunt in a room, some are pinned while an investigator watches them, some
 * leave a tell and some cannot, some can be projected and some cannot, some
 * leave smudge evidence and some do not. A test that needs a ghost with a
 * property pins that ghost by its roster id, so it proves the property and
 * not the luck of the draw.
 *
 * The patch is undone by {@link restoreRandom}, which every spec that pins
 * calls when it is done - and which an afterEach hook calls as well, so a
 * test that fails half way through does not leave the game rolling its own
 * dice.
 */
export const pinGhost = async (page: Page, id: string): Promise<void> => {
  await page.evaluate((wanted: string) => {
    const w = window as unknown as {
      __restoreRandom?: () => void;
      __umbra: { G: { ghostRoster?: { id: string }[] } };
    };
    const roster = w.__umbra.G.ghostRoster ?? [];
    if (roster.length === 0) {
      throw new Error('pinGhost: the ghost roster is empty, so no ghost can be pinned');
    }
    const index = roster.findIndex((ghost) => ghost.id === wanted);
    if (index < 0) {
      throw new Error(
        'pinGhost: the roster has no ghost "' +
          wanted +
          '": ' +
          roster.map((g) => g.id).join(', '),
      );
    }
    // Only the first pin keeps the game's own dice. A second pin would
    // otherwise capture the first pin's function and "restore" it for good.
    if (!w.__restoreRandom) {
      const original = Math.random;
      w.__restoreRandom = () => {
        Math.random = original;
      };
    }
    // Inside the bucket the draw walks a golden-ratio sequence instead of
    // sitting on one value, so a caller that draws twice - a ghost pick, then
    // a coin - still gets a spread of numbers and every one of them picks the
    // pinned ghost.
    let draws = 0;
    Math.random = () => {
      const live = w.__umbra.G.ghostRoster ?? [];
      const span = live.length;
      if (span === 0) return 0.5;
      const at = live.findIndex((ghost) => ghost.id === wanted);
      const bucket = at < 0 ? Math.min(index, span - 1) : at;
      const offset = (draws++ * 0.6180339887498949) % 1;
      return (bucket + offset) / span;
    };
  }, id);
};

/** Put the game's own dice back. */
export const restoreRandom = async (page: Page): Promise<void> => {
  try {
    await page.evaluate(() => {
      const w = window as unknown as { __restoreRandom?: () => void };
      w.__restoreRandom?.();
      delete w.__restoreRandom;
    });
  } catch {
    /* the page is gone, and the patch dies with it */
  }
};

/**
 * Pin how likely the tier is to make a reading lie.
 *
 * The tier's lie is a roll: the rules layer reads a number and compares it
 * with the tier's probability, so on Insane a reading lies one time in five.
 * A test that needs the lie needs it to be certain, and a test that needs a
 * reading to be honest needs that to be certain too.
 *
 * Only the probability is changed. Every other number the tier carries - how
 * often the ghost works the world over, how fast it bleeds the nerve, whether
 * the medicine works - is still the tier's own.
 */
export const pinTierMislead = async (
  page: Page,
  probability: number,
): Promise<void> => {
  await page.evaluate((p: number) => {
    const g = (window as unknown as { __umbra: { G: { rulesModule: unknown } } })
      .__umbra;
    const rules = g.G.rulesModule as
      { tierFor?: (d: string) => Record<string, unknown> } | null | undefined;
    if (!rules || typeof rules.tierFor !== 'function') {
      throw new Error(
        'pinTierMislead: the debug handle exposes no rulesModule.tierFor, so the lie cannot be pinned',
      );
    }
    const tierFor = rules.tierFor;
    g.G.rulesModule = {
      ...rules,
      tierFor: (d: string) => ({ ...tierFor(d), evidenceMislead: p }),
    };
  }, probability);
};

/**
 * Hold the ghost a fixed distance from the investigator.
 *
 * The ghost roams, and a runner that draws at about a frame a second would
 * let it walk out of reach before the tool came out of the bag. The ghost is
 * held where it is put, and everything after that is the game's own
 * behaviour.
 */
export const holdGhostAt = async (page: Page, distance: number): Promise<void> => {
  await page.evaluate((gap: number) => {
    const g = (
      window as unknown as {
        __umbra: {
          G: {
            ghost: {
              position: { x: number; y: number; z: number };
            } | null;
          };
          player: {
            position: { x: number; y: number; z: number };
          } | null;
        };
      }
    ).__umbra;
    const ghost = g.G.ghost;
    const player = g.player;
    if (!ghost || !player) return;
    const x = player.position.x + gap;
    const y = player.position.y;
    const z = player.position.z;
    const hold = (): void => {
      const live = (
        window as unknown as {
          __umbra: {
            G: {
              ghost: {
                position: { x: number; y: number; z: number };
              } | null;
            };
          };
        }
      ).__umbra;
      const gh = live.G.ghost;
      if (!gh) return;
      gh.position.x = x;
      gh.position.y = y;
      gh.position.z = z;
    };
    hold();
    window.setInterval(hold, 16);
  }, distance);
};

/** The contract the team takes. */
export interface SoloOptions {
  /** The tier the contract is played on. */
  difficulty?: 'easy' | 'medium' | 'insane' | 'challenge';
  /** The objective the contract is won by. */
  objective?: string;
}

/**
 * Make a room and start a contract in it, and wait for the HUD.
 *
 * The tier is chosen before the objective, because the tier decides which
 * contracts are on offer: a challenge contract has no photo contract in it.
 */
export const startSolo = async (page: Page, opts: SoloOptions = {}): Promise<void> => {
  await boot(page, relayQuery());
  await page.click('#btn-create');
  await expect(page.locator('#lobby')).toHaveClass(/active/, {
    timeout: LOBBY_TIMEOUT,
  });
  if (opts.difficulty) {
    await page.selectOption('#lobby-diff', opts.difficulty);
  }
  if (opts.objective) {
    await page.selectOption('#lobby-objective', opts.objective);
  }
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/active/, {
    timeout: HUD_TIMEOUT,
  });
};

/**
 * The journal, as the board and the game hold it.
 *
 * Every reading says which tool took it, and a reading the tier made lie
 * says so as well: the board shows it, and the board leaves it out of the
 * ruling.
 */
export interface JournalEntry {
  evidence: string;
  tool: string;
  unreliable?: boolean;
}

/** The shared journal of the contract. */
export const readJournal = (page: Page): Promise<JournalEntry[]> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: { session: { journal: { list(): unknown[] } } | null };
      }
    ).__umbra;
    if (!g.session) return [];
    return g.session.journal.list() as JournalEntry[];
  });

/** The evidence the board shows, and which of them are marked unreliable. */
export interface BoardState {
  /** How many ghosts the board still allows. */
  candidates: number;
  /** How many ghosts the roster holds. */
  total: number;
  /** The names of the ghosts the board still allows. */
  names: string[];
  /** The evidence ids the board shows as found, and whether they are marked. */
  cards: { evidence: string; unreliable: boolean; found: boolean }[];
  /** The ghost the board names, if it names one. */
  named: string | null;
}

/**
 * Read the evidence board.
 *
 * The board is what the investigators read, so the board is what a test
 * reads: the readings it marks unreliable, the ghosts it still allows, and
 * the ghost it names.
 */
export const readBoard = (page: Page): Promise<BoardState> =>
  page.evaluate(() => {
    const title =
      document.querySelector('#journal-candidates .title')?.textContent?.trim() ?? '';
    const counts = title.match(/(\d+)\s+of\s+(\d+)/);
    const chips = Array.from(document.querySelectorAll('#journal-chips .chip')).map(
      (chip) => (chip.textContent ?? '').trim(),
    );
    const cards = Array.from(document.querySelectorAll('#journal-grid .ecard')).map(
      (card) => {
        const element = card as HTMLElement;
        const text = element.textContent ?? '';
        const name = (element.firstElementChild?.textContent ?? '').trim();
        return {
          evidence: name,
          unreliable: element.classList.contains('unreliable'),
          found: element.classList.contains('found'),
          text,
        };
      },
    );
    const identify = document.getElementById(
      'btn-identify',
    ) as HTMLButtonElement | null;
    return {
      candidates: counts ? Number(counts[1]) : -1,
      total: counts ? Number(counts[2]) : -1,
      names: chips,
      cards,
      named:
        identify && identify.style.display !== 'none'
          ? (identify.textContent ?? '').replace(/^Identify\s+/i, '').trim()
          : null,
    };
  });

/** Open the evidence board and wait for it to be on screen. */
export const openBoard = async (page: Page): Promise<void> => {
  await page.keyboard.press('Tab');
  await expect(page.locator('#journal')).toHaveClass(/active/, {
    timeout: QUICK_TIMEOUT,
  });
};

/** Close the evidence board. */
export const closeBoard = async (page: Page): Promise<void> => {
  await page.keyboard.press('Tab');
  await expect(page.locator('#journal')).not.toHaveClass(/active/, {
    timeout: QUICK_TIMEOUT,
  });
};

/** The money in this machine's wallet. */
export const readWallet = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: { G: { economy: { money: number } | null } };
      }
    ).__umbra;
    return g.G.economy ? g.G.economy.money : -1;
  });

/** The tool in the investigator's hand. */
export const readCarrying = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: { G: { equipment: { carrying: string | null } | null } };
      }
    ).__umbra;
    return g.G.equipment ? g.G.equipment.carrying : null;
  });

/** Whether the investigator is down. */
export const readDead = (page: Page): Promise<boolean | null> =>
  page.evaluate(() => {
    const g = (window as unknown as { __umbra: { player: { dead: boolean } | null } })
      .__umbra;
    return g.player ? g.player.dead : null;
  });

/** Everything the game has told the investigator, in one line. */
export const readToast = (page: Page): Promise<string> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('#toast'))
      .map((el) => (el.textContent ?? '').trim())
      .join(' | '),
  );

/**
 * The report the investigator reads after the night.
 *
 * The report says where the money came from: the parts, the total and the
 * share this investigator takes. A test that says the contract paid "the
 * sum the report shows" has to read the report, not the payout the game
 * happens to be holding.
 */
export interface Report {
  /** Every line of the breakdown, as the report lists them. */
  items: { label: string; amount: number }[];
  /** The total the report shows. */
  total: number;
  /** The share the report says this investigator takes. */
  share: number;
  /** The wallet the report shows. */
  wallet: number;
}

/** Read the report off the results screen. */
export const readReport = (page: Page): Promise<Report> =>
  page.evaluate(() => {
    const body = document.getElementById('results-body')?.innerHTML ?? '';
    const money = (html: string | undefined): number => {
      const raw = html?.match(/[₹$]([\d,]+)/)?.[1] ?? '';
      return Number(raw.replace(/,/g, '')) || 0;
    };
    const items: { label: string; amount: number }[] = [];
    for (const match of body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
      const inner = match[1];
      const label = inner
        .replace(/<[^>]*>/g, ' ')
        .replace(/[₹$][\d,]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      items.push({ label, amount: money(inner) });
    }
    const total = items.find((item) => /\btotal\s*$/i.test(item.label))?.amount ?? 0;
    // The share is a label and a value: the label is a span and the value
    // is the first bold thing after it. The window is bounded so the match
    // cannot run past the share and pick up something else.
    const share = money(
      body.match(/class="share"[\s\S]{0,80}?<b>([\s\S]*?)<\/b>/)?.[1],
    );
    const wallet = money(body.match(/<span>Wallet<\/span><b>([\s\S]*?)<\/b>/)?.[1]);
    return { items, total, share, wallet };
  });

/**
 * A reading the equipment system made.
 *
 * The reading is what the tool said: the evidence it names, whether it was a
 * negative, and whether the tier made it lie.
 */
export interface Reading {
  tool: string;
  /** The investigator who used the tool, or null when the context did not say. */
  playerId: string | null;
  /** The investigator's nerve before the tool was used. */
  before: number;
  /** The investigator's nerve after the tool was used. */
  after: number;
  /** The evidence the reading names. */
  evidence: string | null;
  /** True when the reading says "nothing found". */
  negative: boolean;
  /** True when the tier made the reading lie. */
  unreliable: boolean;
  /** The line the investigator was shown. */
  label: string;
}

/**
 * Watch every reading the equipment system makes.
 *
 * The reading is what the tool said. Wrapping the system's own call is how a
 * test can see a reading that never reaches the board - a negative one, or
 * one the tier made lie - and see exactly when it happened, without waiting
 * for the board to catch up.
 *
 * The reading carries the investigator who took it, so a test reads its own
 * readings and not another investigator's.
 */
export const watchReadings = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __umbra: {
          G: {
            equipment: {
              use: (
                tool: string,
                ctx: unknown,
              ) => {
                evidence: string;
                tool: string;
                negative?: boolean;
                unreliable?: boolean;
                label: string;
              } | null;
            } | null;
          };
          player: { sanity: number } | null;
        };
      }
    ).__umbra;
    const equipment = g.G.equipment;
    if (!equipment) return;
    const original = equipment.use.bind(equipment);
    const log: Reading[] = [];
    (window as unknown as { __umbraReadings?: Reading[] }).__umbraReadings = log;
    equipment.use = (tool: string, ctx: unknown) => {
      const before = g.player ? g.player.sanity : -1;
      const reading = original(tool, ctx);
      const after = g.player ? g.player.sanity : -1;
      const who = ctx as { playerId?: unknown } | null;
      log.push({
        tool,
        playerId: who && typeof who.playerId === 'string' ? who.playerId : null,
        before,
        after,
        evidence: reading ? reading.evidence : null,
        negative: Boolean(reading?.negative),
        unreliable: Boolean(reading?.unreliable),
        label: reading ? reading.label : '',
      });
      return reading;
    };
  });

/**
 * The readings the equipment system has made so far.
 *
 * Pass a player id to read only the readings that investigator took: the
 * equipment is shared, and two investigators using a tool at once would
 * otherwise answer for each other.
 */
export const readReadings = (page: Page, playerId?: string): Promise<Reading[]> =>
  page.evaluate((who: string | null) => {
    const log = (window as unknown as { __umbraReadings?: Reading[] }).__umbraReadings;
    if (!log) return [];
    return who === null ? log : log.filter((reading) => reading.playerId === who);
  }, playerId ?? null);
