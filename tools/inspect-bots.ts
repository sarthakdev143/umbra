/**
 * The investigators the game plays for you, and the medicine in their pocket.
 *
 * Two things were broken and neither of them showed on the screen.
 *
 * The sanity pills are sold in the truck shop, and the equipment asked the
 * context to put the investigator's nerve back - and the context had no way
 * to answer, so a pill did nothing at all.
 *
 * The investigators read with whatever the player happened to be holding. The
 * player is usually holding the torch, and a torch is no reading at all, so
 * the team that was supposed to be gathering evidence was standing around
 * with its lamps on.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-bots.ts
 */

import { readFileSync } from 'node:fs';

import { applyUpgrades, createEquipmentSystem } from '../src/game/equipment/index.ts';
import { createBotBehaviour } from '../src/bot/behaviour.ts';
import type { BotContext } from '../src/bot/behaviour.ts';
import { createBot } from '../src/bot/index.ts';
import { createEconomy } from '../src/game/economy/index.ts';
import type { EquipmentContext } from '../src/game/equipment/types.ts';
import { generateLevel } from '../src/game/level/index.ts';
import { MAP_SPECS } from '../src/game/data/maps.ts';
import { insideSpawn, type LevelBuildView } from '../src/game/level-build.ts';
import { spawnBots, type SpawnBotsView } from '../src/game/spawn-bots.ts';
import type { LevelData } from '../src/game/level/types.ts';
import type { ToolId } from '../src/core/types.ts';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

function section(title: string): void {
  console.log('\n' + title);
}

/** One room, one floor, and a grid the path finder never has to use. */
function makeLevel(): LevelData {
  const nav = {
    origin: { x: -8, y: 0, z: -8 },
    cell: 0.4,
    width: 40,
    depth: 40,
    walkable: new Uint8Array(40 * 40).fill(1),
  };
  return {
    rooms: [
      {
        id: 'hall',
        type: 'hallway',
        pos: { x: 0, y: 0, z: 0 },
        baseY: 0,
        size: { x: 8, z: 8 },
        doors: [],
      },
    ],
    props: [],
    doors: [],
    lights: [],
    practicals: [],
    nav,
    bounds: { min: { x: -8, y: 0, z: -8 }, max: { x: 8, y: 3, z: 8 } },
    spawnPoints: [{ x: 0, y: 0, z: 0 }],
    atmosphere: {},
  } as unknown as LevelData;
}

/** Several rooms on one floor, for route and grouping checks. */
function makeRoomsLevel(rooms: Array<{ id: string; x: number; z: number }>): LevelData {
  const nav = {
    origin: { x: -32, y: 0, z: -32 },
    cell: 0.4,
    width: 160,
    depth: 160,
    walkable: new Uint8Array(160 * 160).fill(1),
  };
  return {
    rooms: rooms.map((r) => ({
      id: r.id,
      type: 'room',
      name: r.id,
      pos: { x: r.x, y: 0, z: r.z },
      baseY: 0,
      size: { x: 2, y: 2.4, z: 2 },
      rect: { minX: r.x - 1, maxX: r.x + 1, minZ: r.z - 1, maxZ: r.z + 1 },
      doors: [],
    })),
    props: [],
    doors: [],
    lights: [],
    practicals: [],
    nav,
    bounds: { min: { x: -32, y: 0, z: -32 }, max: { x: 32, y: 3, z: 32 } },
    spawnPoints: [{ x: 0, y: 0, z: 0 }],
    atmosphere: {},
  } as unknown as LevelData;
}

/** The equipment's context, with a player whose nerve can be measured. */
function makeEquipmentContext(over: Partial<EquipmentContext> = {}): EquipmentContext {
  return {
    playerId: 'p1',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    dt: 1 / 30,
    time: 0,
    ghostPos: null,
    ghostDistance: Infinity,
    ghostVisible: false,
    flashlightOn: false,
    signals: new Map<string, number>(),
    sanity: 40,
    lineOfSight: () => true,
    distanceToProp: () => Infinity,
    nearestProp: () => null,
    random: () => 0.5,
    emit: () => {},
    deploySalt: () => true,
    burnSmudge: () => true,
    extinguishCandle: () => {},
    ...over,
  } as EquipmentContext;
}

/** The bot's world, with the tools it used recorded. */
interface Rig {
  ctx: BotContext;
  used: ToolId[];
  said: string[];
}

function makeRig(
  ghostPos: { x: number; y: number; z: number } | null,
  tools: ToolId[],
): Rig {
  const used: ToolId[] = [];
  const said: string[] = [];
  const ctx: BotContext = {
    level: makeLevel(),
    dt: 1 / 30,
    ghostPos,
    lastGhostPos: ghostPos,
    contractComplete: false,
    vanPos: { x: 0, y: 0, z: 0 },
    findPath: () => null,
    random: () => 0.5,
    carrying: null,
    tools,
    teammatePositions: [],
    useTool: (tool) => {
      used.push(tool);
      return true;
    },
    say: (text) => {
      said.push(text);
    },
  };
  return { ctx, used, said };
}

/* ------------------------------------------------------------------- the pills */

section('The medicine.');

{
  const equipment = createEquipmentSystem();
  let nerve = 40;
  const reading = equipment.use(
    'pills',
    makeEquipmentContext({
      restoreSanity: (amount) => {
        nerve = Math.min(100, nerve + amount);
        return true;
      },
    }),
  );
  check('a pill puts the nerve back', nerve > 40, nerve + ' after the pill');
  check(
    'the pill says what it did',
    !!reading && /stead|sanit|nerve/i.test(reading.label),
    reading?.label ?? 'no reading',
  );
}

{
  // A full investigator does not waste a pill.
  const equipment = createEquipmentSystem();
  let nerve = 100;
  const reading = equipment.use(
    'pills',
    makeEquipmentContext({
      restoreSanity: (amount) => {
        nerve = Math.min(100, nerve + amount);
        return true;
      },
    }),
  );
  check('a pill at full nerve does nothing', nerve === 100, nerve + ' nerve');
  check(
    'and it says so',
    !!reading && reading.negative === true,
    reading?.label ?? 'no reading',
  );
}

/* ------------------------------------------------------------ the investigators */

section('The investigators.');

{
  // A ghost this close is met with the smoke.
  const rig = makeRig({ x: 2, y: 0, z: 0 }, ['emf', 'smudge', 'pills']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  for (let i = 0; i < 120; i++) bot.update(1 / 30, rig.ctx);
  check(
    'an investigator burns the smoke when the ghost is close',
    rig.used.includes('smudge'),
    rig.used.join(', ') || 'nothing used',
  );
  check(
    'and tells the team',
    rig.said.length > 0,
    rig.said.join(' | ') || 'nothing said',
  );
}

{
  // A ghost already smoked out is not smoked again. The rig holds the
  // bot at its spot (7 m from a stationary ghost: inside defend range,
  // outside flee range) for 30 s — past two defence cooldowns — and the
  // stick is spent once. Once the ghost has moved off that spot and
  // comes again, it is spent exactly once more.
  const rig = makeRig({ x: 7, y: 0, z: 0 }, ['emf', 'smudge', 'pills']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  const holdSpot = () => {
    bot.pos.x = 0;
    bot.pos.z = 0;
  };
  for (let i = 0; i < 30 * 30; i++) {
    holdSpot();
    bot.update(1 / 30, rig.ctx);
  }
  const whileFrozen = rig.used.filter((t) => t === 'smudge').length;
  rig.ctx.ghostPos = { x: -7, y: 0, z: 0 };
  for (let i = 0; i < 30; i++) {
    holdSpot();
    bot.update(1 / 30, rig.ctx);
  }
  const afterReturn = rig.used.filter((t) => t === 'smudge').length;
  check(
    'a bot does not re-burn smudge at an already-smoked-out ghost',
    whileFrozen === 1 && afterReturn === 2,
    `smudge burns ${whileFrozen} while frozen, ${afterReturn} after it moved and returned`,
  );
}

{
  // Precise blindness beats the stillness anchor: a blinded ghost that
  // has MOVED off the anchor spot still gets no second stick while the
  // host says it is blinded; a stationary ghost the host says is NOT
  // blinded gets smoked on cooldown, anchor or not.
  const rig = makeRig({ x: 3, y: 0, z: 0 }, ['emf', 'smudge', 'pills']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  const holdSpot = () => {
    bot.pos.x = 0;
    bot.pos.z = 0;
  };
  for (let i = 0; i < 30; i++) {
    holdSpot();
    bot.update(1 / 30, rig.ctx);
  }
  const burnsByGhostPos = () => rig.used.filter((t) => t === 'smudge').length;
  const firstBurn = burnsByGhostPos();

  rig.ctx.ghostBlinded = true;
  rig.ctx.ghostPos = { x: 7, y: 0, z: 0 };
  for (let i = 0; i < 30 * 13; i++) {
    holdSpot();
    bot.update(1 / 30, rig.ctx);
  }
  const whileBlindedMoving = burnsByGhostPos();

  rig.ctx.ghostBlinded = false;
  for (let i = 0; i < 30; i++) {
    holdSpot();
    bot.update(1 / 30, rig.ctx);
  }
  const afterUnblind = burnsByGhostPos();
  check(
    'a blinded ghost is not smoked again even after it moves',
    firstBurn === 1 && whileBlindedMoving === 1 && afterUnblind === 2,
    `burns ${firstBurn} initial, ${whileBlindedMoving} while blinded+moved, ${afterUnblind} once unblinded`,
  );
}

{
  // Stationary but NOT blinded: the precise field (false) overrides the
  // anchor heuristic — the smoke is spent on cooldown as before.
  const rig = makeRig({ x: 7, y: 0, z: 0 }, ['emf', 'smudge']);
  rig.ctx.ghostBlinded = false;
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  for (let i = 0; i < 30 * 15; i++) {
    bot.pos.x = 0;
    bot.pos.z = 0;
    bot.update(1 / 30, rig.ctx);
  }
  const burns = rig.used.filter((t) => t === 'smudge').length;
  const dbg = bot as unknown as {
    sanity: number;
    defenceTimer: number;
    toolTimer: number;
    mode: string;
  };
  check(
    'a stationary unblinded ghost is smoked on cooldown',
    burns >= 2,
    `${burns} burns in 15s at a stationary unblinded ghost (mode ${dbg.mode}, sanity ${dbg.sanity.toFixed(1)}, defenceTimer ${dbg.defenceTimer.toFixed(1)}, toolTimer ${dbg.toolTimer.toFixed(1)})`,
  );
}

{
  // Pill discipline. On a tier that forbids medicine a pill does nothing,
  // so a bot at low sanity must not loop on it (which would also starve
  // every reading tool below the pill branch). Off that tier the old
  // behaviour stands: cooldown-spaced pills at low sanity, none at all
  // at full sanity.
  const pillRun = (noMedication: boolean, sanity: number, seconds: number) => {
    const rig = makeRig({ x: 40, y: 0, z: 0 }, ['emf', 'pills']);
    rig.ctx.noMedication = noMedication;
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
    const writable = bot as unknown as { sanity: number };
    for (let i = 0; i < 30 * seconds; i++) {
      writable.sanity = sanity;
      bot.update(1 / 30, rig.ctx);
    }
    return {
      pills: rig.used.filter((t) => t === 'pills').length,
      readings: rig.used.filter((t) => t !== 'pills').length,
    };
  };

  const challenged = pillRun(true, 20, 10);
  check(
    'a bot on a no-medication tier never burns a pill',
    challenged.pills === 0 && challenged.readings > 0,
    `${challenged.pills} pills, ${challenged.readings} readings in 10s at sanity 20`,
  );

  const ordinary = pillRun(false, 20, 5);
  check(
    'off that tier, low sanity pills up to the per-contract budget then stops',
    ordinary.pills === 2 && ordinary.readings > 0,
    `${ordinary.pills} pills, ${ordinary.readings} readings in 5s at sanity 20`,
  );

  const fullNerve = pillRun(false, 100, 3);
  check(
    'a bot at full sanity never burns a pill',
    fullNerve.pills === 0,
    `${fullNerve.pills} pills in 3s at sanity 100`,
  );
}

{
  // A ghost far away is read, not smoked.
  const rig = makeRig({ x: 40, y: 0, z: 0 }, ['emf', 'smudge', 'pills']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  for (let i = 0; i < 120; i++) bot.update(1 / 30, rig.ctx);
  check(
    'an investigator does not waste the smoke on a ghost that is far away',
    !rig.used.includes('smudge'),
    rig.used.join(', ') || 'nothing used',
  );
}

{
  // The team reads with the tools that read, not with whatever is in hand.
  const rig = makeRig({ x: 40, y: 0, z: 0 }, ['flashlight', 'emf', 'spiritbox']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  for (let i = 0; i < 240; i++) bot.update(1 / 30, rig.ctx);
  check(
    'an investigator reads with a tool that reads',
    rig.used.length > 0 && rig.used.every((t) => t !== 'flashlight'),
    rig.used.join(', ') || 'nothing used',
  );
  check(
    'and cycles through the kit so the team gathers different evidence',
    new Set(rig.used).size > 1,
    [...new Set(rig.used)].join(', ') || 'nothing used',
  );
}

{
  // Nerve first: an investigator who is losing it takes a pill.
  const rig = makeRig({ x: 40, y: 0, z: 0 }, ['emf', 'pills']);
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  for (let i = 0; i < 600; i++) {
    // The investigator is losing their nerve in the dark.
    (bot as unknown as { sanity: number }).sanity = 20;
    bot.update(1 / 30, rig.ctx);
  }
  check(
    'an investigator with no nerve left takes a pill',
    rig.used.includes('pills'),
    rig.used.join(', ') || 'nothing used',
  );
}

{
  // A ghost noise heard in the room pulls the investigator to investigate it.
  const rig = makeRig(null, []);
  rig.ctx.lastGhostPos = { x: 2, y: 0, z: 0 };
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  bot.update(1 / 30, rig.ctx);
  check(
    'a ghost event sends the investigator to investigate',
    bot.mode === 'investigate',
    bot.mode,
  );
}

{
  // A teammate further than GROUP_RADIUS pulls the bot back to the team.
  const rig = makeRig(null, []);
  rig.ctx.teammatePositions = [{ x: 10, y: 0, z: 0 }];
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  bot.update(1 / 30, rig.ctx);
  check(
    'a teammate beyond the group radius makes the bot regroup',
    bot.mode === 'regroup',
    bot.mode,
  );
}

{
  // The host's list includes the bot itself, so its own position is the
  // nearest "teammate" and the distant teammate never triggers a regroup.
  const rig = makeRig(null, []);
  rig.ctx.teammatePositions = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 0, z: 0 },
  ];
  const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf');
  bot.update(1 / 30, rig.ctx);
  check(
    'a teammate list that includes the bot itself does not regroup',
    bot.mode !== 'regroup',
    bot.mode,
  );
}

{
  // A pill restores the behaviour's sanity and the next tick publishes it.
  const rig = makeRig(null, []);
  const bot = createBot({
    id: 'b1',
    name: 'Riley',
    color: 0xffffff,
    spawn: { x: 0, y: 0, z: 0 },
    tool: 'emf',
  });
  (bot as unknown as { behaviour: { sanity: number } }).behaviour.sanity = 20;
  const restored = bot.restoreSanity(30);
  bot.update(1 / 30, rig.ctx);
  check(
    'a pill restores the controller sanity on the next tick',
    restored && bot.state.sanity > 20,
    bot.state.sanity + ' after the pill',
  );
}

{
  // Wave 63 leak: a bot's pills restored sanity without spending from the
  // shared wallet. The human path spends in its restoreSanity callback
  // (main equipmentContext); the bot path must spend exactly once through
  // its spendPill hook, and a refused spend must not restore.
  let spends = 0;
  const bot = createBot({
    id: 'b2',
    name: 'Morgan',
    color: 0xffffff,
    spawn: { x: 0, y: 0, z: 0 },
    tool: 'emf',
    spendPill: () => {
      spends++;
      return true;
    },
  } as never);
  (bot as unknown as { behaviour: { sanity: number } }).behaviour.sanity = 20;
  const restored = bot.restoreSanity(30);
  check(
    'a bot pill spends exactly once from the shared wallet',
    restored === true &&
      spends === 1 &&
      (bot as unknown as { behaviour: { sanity: number } }).behaviour.sanity === 50,
    'spends ' + spends,
  );

  let refusedSpends = 0;
  const broke = createBot({
    id: 'b3',
    name: 'Casey',
    color: 0xffffff,
    spawn: { x: 0, y: 0, z: 0 },
    tool: 'emf',
    spendPill: () => {
      refusedSpends++;
      return false;
    },
  } as never);
  (broke as unknown as { behaviour: { sanity: number } }).behaviour.sanity = 20;
  const refusedRestore = broke.restoreSanity(30);
  check(
    'a refused bot pill spend restores nothing',
    refusedRestore === false &&
      refusedSpends === 1 &&
      (broke as unknown as { behaviour: { sanity: number } }).behaviour.sanity === 20,
    'spends ' + refusedSpends,
  );
}

section('The temperaments.');

const NAMED = ['Riley', 'Morgan', 'Casey', 'Rowan'];

{
  // Same room, same kit, same ghost: each temperament reaches for a
  // different reader first. Four voices, four first tools.
  const names = ['emf', 'spiritbox', 'thermometer', 'uv'] as const;
  const kit = [...names] as ToolId[];
  const firsts = NAMED.map((name) => {
    const rig = makeRig({ x: 2, y: 0, z: 0 }, kit);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    bot.update(1 / 30, rig.ctx);
    return rig.used[0] ?? 'none';
  });
  check(
    'each temperament reaches for a different first tool',
    new Set(firsts).size === NAMED.length &&
      firsts.every((t) => names.includes(t as (typeof names)[number])),
    NAMED.map((n, i) => `${n}=${firsts[i]}`).join(', '),
  );
}

{
  // Far from the ghost only room readers work, and every temperament
  // still cycles its own order rather than one shared script.
  const kit: ToolId[] = ['thermometer', 'uv', 'book'];
  const sequences = NAMED.map((name) => {
    const rig = makeRig({ x: 40, y: 0, z: 0 }, kit);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    for (let i = 0; i < 111; i++) bot.update(1 / 30, rig.ctx);
    return rig.used.join(',');
  });
  check(
    'each temperament cycles the shared room kit in its own order',
    new Set(sequences).size === NAMED.length && sequences.every((s) => s.length > 0),
    NAMED.map((n, i) => `${n}=${sequences[i]}`).join(' | '),
  );
}

{
  // Threat distance: the ghost at 6.5 m is already too close for nervy
  // and still outside the others' flee range.
  const ghostAt = (dist: number, name: string): string => {
    const rig = makeRig({ x: dist, y: 0, z: 0 }, []);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    bot.update(1 / 30, rig.ctx);
    return bot.mode;
  };
  const modes = NAMED.map((n) => ghostAt(6.5, n));
  check(
    'nervy flees a ghost at 6.5 m while steadier temperaments hold',
    modes[2] === 'flee' &&
      modes[0] !== 'flee' &&
      modes[1] !== 'flee' &&
      modes[3] !== 'flee',
    NAMED.map((n, i) => `${n}=${modes[i]}`).join(', '),
  );
}

{
  // Smudge reach: at 9 m only nervy's defensive range covers the ghost.
  const burned = NAMED.map((name) => {
    const rig = makeRig({ x: 9, y: 0, z: 0 }, ['emf', 'smudge']);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    bot.update(1 / 30, rig.ctx);
    return rig.used.includes('smudge');
  });
  check(
    'only nervy burns a smudge at 9 m',
    burned[2] === true &&
      burned[0] === false &&
      burned[1] === false &&
      burned[3] === false,
    NAMED.map((n, i) => `${n}=${burned[i] ? 'smudge' : 'hold'}`).join(', '),
  );
}

{
  // Pill threshold: at sanity 40 a pill is nervy's call alone.
  const pilled = NAMED.map((name) => {
    const rig = makeRig({ x: 40, y: 0, z: 0 }, ['emf', 'pills']);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    (bot as unknown as { sanity: number }).sanity = 40;
    bot.update(1 / 30, rig.ctx);
    return rig.used.includes('pills');
  });
  check(
    'at sanity 40 only nervy takes a pill',
    pilled[2] === true &&
      pilled[0] === false &&
      pilled[1] === false &&
      pilled[3] === false,
    NAMED.map((n, i) => `${n}=${pilled[i] ? 'pill' : 'read'}`).join(', '),
  );
}

{
  // Grouping: a teammate 8 m away pulls three back and leaves dry solo.
  const modes = NAMED.map((name) => {
    const rig = makeRig(null, []);
    rig.ctx.teammatePositions = [{ x: 8, y: 0, z: 0 }];
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    bot.update(1 / 30, rig.ctx);
    return bot.mode;
  });
  check(
    'a teammate at 8 m regroups three temperaments and lets dry explore',
    modes[0] === 'regroup' &&
      modes[1] === 'regroup' &&
      modes[2] === 'regroup' &&
      modes[3] === 'explore',
    NAMED.map((n, i) => `${n}=${modes[i]}`).join(', '),
  );
}

{
  // Room choice: with the team's room already visited and a fresh room
  // opposite, nervy goes back to the team while steady walks to the fresh room.
  const targetX = (name: string): number => {
    const rig = makeRig(null, []);
    rig.ctx.level = makeRoomsLevel([
      { id: 'den', x: 3, z: 0 },
      { id: 'study', x: -3, z: 0 },
    ]);
    rig.ctx.teammatePositions = [{ x: 3, y: 0, z: 0 }];
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    // The bot has already walked the den on an earlier sweep.
    (bot as unknown as { visited: Set<string> }).visited.add('den');
    bot.update(1 / 30, rig.ctx);
    return bot.pos.x;
  };
  const steadyX = targetX('Riley');
  const nervyX = targetX('Casey');
  check(
    'the same two rooms send steady to the fresh room and nervy back to the team',
    steadyX < 0 && nervyX > 0,
    `steady x ${steadyX.toFixed(3)}, nervy x ${nervyX.toFixed(3)}`,
  );
}

{
  // Every temperament still does the job: burns smoke and reads with a
  // reader when the ghost is in the room.
  const outcomes = NAMED.map((name) => {
    const rig = makeRig({ x: 1.5, y: 0, z: 0 }, ['emf', 'smudge', 'pills']);
    const bot = createBotBehaviour({ x: 0, y: 0, z: 0 }, 'emf', name);
    for (let i = 0; i < 60; i++) bot.update(1 / 30, rig.ctx);
    return {
      smudge: rig.used.includes('smudge'),
      read: rig.used.some((t) => t === 'emf'),
    };
  });
  check(
    'every temperament meets a close ghost with smoke and still reads',
    outcomes.every((o) => o.smudge && o.read),
    NAMED.map(
      (n, i) =>
        `${n}=${outcomes[i].smudge ? 'smoke' : '-'}/${outcomes[i].read ? 'read' : '-'}`,
    ).join(', '),
  );
}

section('The shared supply budget.');

{
  // A shared wallet holds at most 4 pills and 4 smudge sticks, one use per
  // container, for the whole team. This runs the real bot controller with
  // its own kit and a shared wallet through a small contract simulation,
  // mirroring main's host path: useTool returns false for a successful
  // smudge (null reading) or pill (negative reading), a smudge burns from
  // the wallet and freezes the ghost for its blind duration, and a pill
  // spends through the bot's spendPill hook before restoring sanity.
  const KIT: ToolId[] = [
    'flashlight',
    'emf',
    'spiritbox',
    'thermometer',
    'salt',
    'uv',
    'camera',
    'dots',
    'book',
    'smudge',
    'pills',
  ];
  type SupplyTool = 'pills' | 'smudge' | 'salt';
  interface SupplyRun {
    spends: Record<SupplyTool, number>;
    attempts: Record<SupplyTool, number>;
    reads: number;
    lateReads: number;
    walletLeft: Record<string, number>;
    sanity: number;
  }
  const runContract = (opts: {
    name: string;
    seconds: number;
    ghostAt: (t: number) => { x: number; y: number; z: number } | null;
    hold?: boolean;
    uses?: Record<SupplyTool, number>;
  }): SupplyRun => {
    const level = makeLevel();
    const eq = createEquipmentSystem();
    eq.setLoadout(KIT);
    const economy = createEconomy({
      money: 0,
      owned: { pills: 4, smudge: 4, salt: 3 },
      uses: opts.uses ?? { pills: 4, smudge: 4, salt: 6 },
      upgrades: {},
      paidContracts: [],
    });
    const bot = createBot({
      id: 'bot-0',
      name: opts.name,
      color: 0xffffff,
      spawn: { x: 0, y: 0, z: 0 },
      tool: 'emf',
      spendPill: () => economy.spend('pills'),
    });
    const spends: Record<SupplyTool, number> = { pills: 0, smudge: 0, salt: 0 };
    const attempts: Record<SupplyTool, number> = { pills: 0, smudge: 0, salt: 0 };
    const blame = (id: SupplyTool, ok: boolean): boolean => {
      attempts[id]++;
      if (ok) spends[id]++;
      return ok;
    };
    let clock = 0;
    let frozenUntil = -1;
    let reads = 0;
    let lateReads = 0;
    let seed = 12345;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const ctx: BotContext = {
      level,
      dt: 1 / 30,
      ghostPos: null,
      ghostBlinded: false,
      ghostMode: 'roam',
      ghostVisible: false,
      lastGhostPos: null,
      contractComplete: false,
      vanPos: { x: 0, y: 0, z: 0 },
      findPath: () => null,
      random,
      carrying: 'emf',
      tools: eq.inventory,
      teammatePositions: [],
      say: () => {},
      useTool: (tool) => {
        const reading = eq.use(tool, {
          playerId: 'bot-0',
          position: bot.state.pos,
          forward: { x: 0, y: 0, z: -1 },
          dt: 1 / 30,
          time: clock,
          ghostPos: ctx.ghostPos,
          ghostDistance: ctx.ghostPos
            ? Math.hypot(
                ctx.ghostPos.x - bot.state.pos.x,
                ctx.ghostPos.z - bot.state.pos.z,
              )
            : Infinity,
          ghostVisible: false,
          flashlightOn: true,
          signals: new Map<string, number>(),
          sanity: bot.state.sanity,
          lineOfSight: () => true,
          distanceToProp: () => Infinity,
          nearestProp: () => null,
          random,
          emit: () => {},
          spend: (id: string) => blame(id as SupplyTool, economy.spend(id)),
          deploySalt: () => blame('salt', economy.spend('salt')),
          burnSmudge: (_pos, seconds) => {
            const ok = blame('smudge', economy.spend('smudge'));
            if (ok) frozenUntil = clock + seconds;
            return ok;
          },
          restoreSanity: (amount: number) => {
            attempts.pills++;
            const before = economy.usesLeft('pills');
            const restored = bot.restoreSanity(amount);
            if (restored && economy.usesLeft('pills') === before - 1) spends.pills++;
            return restored;
          },
          extinguishCandle: () => {},
        } as EquipmentContext);
        if (tool !== 'pills' && tool !== 'smudge' && tool !== 'salt') {
          reads++;
          if (clock >= opts.seconds - 60) lateReads++;
        }
        if (!reading || reading.negative) return false;
        return {
          evidence: reading.evidence,
          tool: reading.tool,
          value: reading.value,
          recorded: true,
        };
      },
    };
    for (let i = 0; i < Math.round(opts.seconds * 30); i++) {
      clock = i / 30;
      if (opts.hold) {
        bot.state.pos.x = 0;
        bot.state.pos.y = 0;
        bot.state.pos.z = 0;
      }
      const ghost = opts.ghostAt(clock);
      ctx.ghostPos = ghost;
      ctx.ghostBlinded = ghost !== null && clock < frozenUntil;
      ctx.ghostMode = ctx.ghostBlinded ? 'frozen' : 'roam';
      eq.tick(1 / 30, {
        playerId: 'bot-0',
        position: bot.state.pos,
        forward: { x: 0, y: 0, z: -1 },
        dt: 1 / 30,
        time: clock,
        ghostPos: ghost,
        ghostDistance: ghost
          ? Math.hypot(ghost.x - bot.state.pos.x, ghost.z - bot.state.pos.z)
          : Infinity,
        ghostVisible: false,
        flashlightOn: true,
        signals: new Map<string, number>(),
        sanity: bot.state.sanity,
        lineOfSight: () => true,
        distanceToProp: () => Infinity,
        nearestProp: () => null,
        random,
        emit: () => {},
        deploySalt: () => true,
        burnSmudge: () => true,
        extinguishCandle: () => {},
      } as EquipmentContext);
      bot.update(1 / 30, ctx);
    }
    return {
      spends,
      attempts,
      reads,
      lateReads,
      walletLeft: { ...economy.uses },
      sanity: bot.state.sanity,
    };
  };

  const BUDGETS: Readonly<Record<string, { pills: number; smudge: number }>> = {
    Riley: { pills: 2, smudge: 2 },
    Morgan: { pills: 2, smudge: 2 },
    Casey: { pills: 2, smudge: 1 },
    Rowan: { pills: 1, smudge: 1 },
  };

  // Far ghost, 5 dark minutes: the old behaviour burned 3 pills for
  // steady/sharp/dry and 4 for nervy (the whole team wallet) in one night.
  const longNight = NAMED.map((name) => {
    const r = runContract({
      name,
      seconds: 300,
      ghostAt: () => ({ x: 40, y: 0, z: 0 }),
    });
    return { name, r };
  });
  check(
    'each temperament stops pilling at its budget instead of draining the wallet',
    longNight.every(
      ({ name, r }) =>
        r.spends.pills === BUDGETS[name]!.pills &&
        r.spends.smudge === 0 &&
        r.spends.salt === 0 &&
        r.reads > 200,
    ),
    longNight
      .map(
        ({ name, r }) =>
          `${name} pills ${r.spends.pills}/${BUDGETS[name]!.pills} smudge ${r.spends.smudge} salt ${r.spends.salt} reads ${r.reads} sanity ${r.sanity.toFixed(0)}`,
      )
      .join(' | '),
  );

  // Stationary ghost 7m away, held 60s: previously steady, sharp and nervy
  // each burned all 4 sticks from the shared wallet in under a minute.
  const closeGhost = NAMED.map((name) => {
    const r = runContract({
      name,
      seconds: 60,
      hold: true,
      ghostAt: () => ({ x: 7, y: 0, z: 0 }),
    });
    return { name, r };
  });
  check(
    'smudge stays within each temperament stick budget at 7m',
    closeGhost.every(
      ({ name, r }) =>
        r.spends.smudge <= BUDGETS[name]!.smudge &&
        r.spends.smudge === BUDGETS[name]!.smudge - (name === 'Rowan' ? 1 : 0) &&
        r.spends.salt === 0 &&
        r.reads > 20,
    ),
    closeGhost
      .map(
        ({ name, r }) =>
          `${name} smudge ${r.spends.smudge}/${BUDGETS[name]!.smudge} (tries ${r.attempts.smudge}) reads ${r.reads}`,
      )
      .join(' | '),
  );

  // 9m: only nervy reaches; it used to burn all 4 sticks there and now
  // spends its single budgeted stick and goes back to reading.
  const atNine = NAMED.map((name) => {
    const r = runContract({
      name,
      seconds: 60,
      hold: true,
      ghostAt: () => ({ x: 9, y: 0, z: 0 }),
    });
    return { name, r };
  });
  check(
    'nervy spends one stick at 9m and leaves the rest of the wallet',
    atNine[2]!.r.spends.smudge === 1 &&
      atNine[2]!.r.attempts.smudge === 1 &&
      atNine[0]!.r.spends.smudge === 0 &&
      atNine[1]!.r.spends.smudge === 0 &&
      atNine[3]!.r.spends.smudge === 0,
    atNine.map(({ name, r }) => `${name} smudge ${r.spends.smudge}`).join(', '),
  );

  // Empty wallet: previously a bot at low sanity retried a refused pill
  // every cooldown (130-170 tries in 5 min) and never read again. Now the
  // attempt budget bounds the retries and the late reads stay alive.
  const emptyPills = NAMED.map((name) => {
    const r = runContract({
      name,
      seconds: 300,
      ghostAt: () => ({ x: 40, y: 0, z: 0 }),
      uses: { pills: 0, smudge: 0, salt: 0 },
    });
    return { name, r };
  });
  check(
    'a refused pill stops at the budget and the bot keeps reading',
    emptyPills.every(
      ({ name, r }) =>
        r.attempts.pills === BUDGETS[name]!.pills &&
        r.spends.pills === 0 &&
        r.lateReads > 30,
    ),
    emptyPills
      .map(
        ({ name, r }) =>
          `${name} pill tries ${r.attempts.pills}/${BUDGETS[name]!.pills} late reads ${r.lateReads}`,
      )
      .join(' | '),
  );

  // Empty smudge wallet at 7m: the smudge retries are bounded too and the
  // bot keeps reading instead of stalling on smudge.
  const emptySmudge = NAMED.map((name) => {
    const r = runContract({
      name,
      seconds: 60,
      hold: true,
      ghostAt: () => ({ x: 7, y: 0, z: 0 }),
      uses: { pills: 4, smudge: 0, salt: 6 },
    });
    return { name, r };
  });
  check(
    'a refused smudge stops at the budget and the bot keeps reading',
    emptySmudge.every(
      ({ name, r }) =>
        r.attempts.smudge <= BUDGETS[name]!.smudge &&
        (name === 'Rowan'
          ? r.attempts.smudge === 0
          : r.attempts.smudge === BUDGETS[name]!.smudge) &&
        r.spends.smudge === 0 &&
        r.reads > 20,
    ),
    emptySmudge
      .map(
        ({ name, r }) =>
          `${name} smudge tries ${r.attempts.smudge}/${BUDGETS[name]!.smudge} reads ${r.reads}`,
      )
      .join(' | '),
  );
}

section("The bot kit, wired like a player's.");

{
  // A bot's poured salt lands in its own pile registry at the spot it
  // poured from — the callbacks the host bot context now wires through
  // (spend + session emit) returning true is what lets the pile exist.
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['salt']);
  const pouredAt: unknown[] = [];
  equipment.use(
    'salt',
    makeEquipmentContext({
      position: { x: 2, y: 0, z: 2 },
      deploySalt: (pos: unknown) => {
        pouredAt.push(pos);
        return true;
      },
    }),
  );
  check(
    'a bot salt pour creates a pile where the bot stands',
    equipment.saltPileStates.length === 1 &&
      equipment.saltPileStates[0]?.pos.x === 2 &&
      equipment.saltPileStates[0]?.pos.z === 2,
    `${equipment.saltPileStates.length} pile(s) after the pour`,
  );
}

{
  // A bot's smudge actually burns: the callback receives the position and
  // a blindness duration (the values the host passes to applySmudge), and
  // the burning stick is registered where the bot lit it.
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['smudge']);
  const burns: { pos: unknown; seconds: number }[] = [];
  equipment.use(
    'smudge',
    makeEquipmentContext({
      position: { x: 1, y: 0, z: 1 },
      burnSmudge: (pos: unknown, seconds: number) => {
        burns.push({ pos, seconds });
        return true;
      },
    }),
  );
  check(
    'a bot smudge burns and registers where the bot lit it',
    burns.length === 1 &&
      burns[0]?.seconds > 0 &&
      equipment.smudgeStates.length === 1 &&
      equipment.smudgeStates[0]?.pos.x === 1,
    `${burns.length} burn(s), ${equipment.smudgeStates.length} burning`,
  );
}

{
  // A pill restores exactly its amount, once: the published sanity jumps
  // by the restore amount immediately and the next tick does not clobber
  // it back down or add it again.
  const rig = makeRig(null, []);
  const bot = createBot({
    id: 'b2',
    name: 'Morgan',
    color: 0xffffff,
    spawn: { x: 0, y: 0, z: 0 },
    tool: 'emf',
  });
  (bot as unknown as { behaviour: { sanity: number } }).behaviour.sanity = 20;
  bot.restoreSanity(30);
  const afterPill = bot.state.sanity;
  bot.restoreSanity(30);
  const afterSecond = bot.state.sanity;
  bot.update(1 / 30, rig.ctx);
  check(
    'a pill restores exactly its amount, once per pill',
    afterPill === 50 && afterSecond === 80,
    `${afterPill} after one pill, ${afterSecond} after a second`,
  );
}

{
  // Upgrades reach a bot's kit exactly as they reach the host player's:
  // the same ranks through the same setUpgrades call move the same stat
  // by the same amount the upgrade table promises.
  const equipment = createEquipmentSystem();
  equipment.setLoadout(['crucifix']);
  const baseRadius = equipment.protectionRadius;
  const levels = { crucifix: 2 };
  equipment.setUpgrades(levels);
  const expected = applyUpgrades(levels)['crucifix.protectionRadius'];
  check(
    'upgrades reach a bot kit exactly as they reach the player kit',
    expected !== undefined &&
      expected > baseRadius &&
      equipment.protectionRadius === expected,
    `crucifix radius ${baseRadius} -> ${equipment.protectionRadius} at rank 2`,
  );
}

{
  // The host wiring itself: each bot ticks and uses tools through its own
  // equipment instance, and the bot context's callbacks reach the shared
  // host paths (wallet spend, session emit, ghost applySmudge) instead of
  // no-ops. main.ts is the app entry and cannot be imported here, so this
  // pins the wiring by source proximity, like inspect-equipment does.
  const mainSource = readFileSync('src/main.ts', 'utf8');
  const botFrameSource = readFileSync('src/game/bot-frame.ts', 'utf8');
  const loopAt = botFrameSource.indexOf('botEquipment().get(bot.id)');
  const loopRegion = loopAt >= 0 ? botFrameSource.slice(loopAt, loopAt + 2500) : '';
  const ctxSource = mainSource.includes('function equipmentContextAt(')
    ? mainSource
    : readFileSync('src/game/equipment-context.ts', 'utf8');
  const ctxAt = ctxSource.indexOf('function equipmentContextAt(');
  const ctxRegion = ctxAt >= 0 ? ctxSource.slice(ctxAt, ctxAt + 6500) : '';
  check(
    'bots tick and use tools through their own equipment instance',
    loopRegion.includes('botEquipment?.tick') &&
      loopRegion.includes('const eq = botEquipment'),
    'bot loop in bot-frame.ts',
  );
  check(
    'the bot equipment context reaches the wallet, the session and the ghost',
    ctxRegion.includes("spend('salt')") &&
      ctxRegion.includes("spend('smudge')") &&
      (ctxRegion.includes('applySmudge') || mainSource.includes('applySmudge')),
    'equipmentContextAt callbacks',
  );
  // spawnBots moved to src/game/spawn-bots.ts (seam extraction). Its source
  // pins read the module body plus the view wiring main.ts hands it, because
  // the wallet ranks, shared pill spend and roster sink stay host-side.
  const spawnModuleSource = readFileSync('src/game/spawn-bots.ts', 'utf8');
  const spawnAt = spawnModuleSource.indexOf('export function spawnBots(');
  const spawnModuleRegion =
    spawnAt >= 0 ? spawnModuleSource.slice(spawnAt, spawnAt + 2200) : '';
  const spawnViewAt = mainSource.indexOf('const spawnBotsView: SpawnBotsView = {');
  const spawnViewRegion =
    spawnViewAt >= 0 ? mainSource.slice(spawnViewAt, spawnViewAt + 1400) : '';
  const spawnRegion = spawnModuleRegion + '\n' + spawnViewRegion;
  check(
    'spawnBots applies the wallet upgrade ranks to each bot kit',
    spawnRegion.includes('G.economy?.upgrades') && spawnRegion.includes('setUpgrades'),
    'spawnBots in spawn-bots.ts + view in main.ts',
  );
  check(
    'the bot spawn reads the host spawn from the host view',
    spawnModuleRegion.includes('view.hostSpawn()') &&
      spawnViewRegion.includes('hostSpawn: () => G.spawnPoint'),
    'hostSpawn in spawnBotsView (main.ts) read by spawn-bots.ts',
  );
  const rosterAt = mainSource.indexOf('G.session.match.players[bot.id]');
  const rosterRegion = rosterAt >= 0 ? mainSource.slice(rosterAt, rosterAt + 400) : '';
  check(
    'each bot wears its own jacket colour from spawn wiring to the roster',
    spawnRegion.includes('BOT_COLORS') &&
      spawnRegion.includes('Number.parseInt(botColor') &&
      rosterRegion.includes('color: botColor'),
    'spawnBots in spawn-bots.ts + roster sink in main.ts',
  );
  // The bot pill spends from the shared wallet at spawn wiring: the
  // spendPill callback handed to createBot (spawnBots view in main.ts).
  // If this goes, bot pills restore sanity for free.
  check(
    'bots spend pills from the shared wallet at spawn wiring',
    spawnRegion.includes("spendPill: () => G.economy?.spend('pills')"),
    'createBot spendPill view in spawnBots, main.ts',
  );
  // The human pill spend ordering: economy.spend('pills') sits INSIDE
  // the restoreSanity callback the equipment context hands over, before
  // the sanity write — so a tier-refused pill (never reaching restore)
  // is never spent. Anchor on that callback's own region.
  const restoreAt = mainSource.indexOf('restoreSanity: (amount: number)');
  const restoreRegion =
    restoreAt >= 0 ? mainSource.slice(restoreAt, restoreAt + 600) : '';
  const spendAt = restoreRegion.indexOf("spend('pills')");
  const writeAt = restoreRegion.indexOf('G.player.sanity =');
  check(
    'the human pill spend sits inside restoreSanity, before the restore',
    spendAt >= 0 && writeAt > spendAt,
    'restoreSanity callback in main.ts equipmentContext',
  );
  // The precise bot ctx fields at the botCtx construction site.
  const botCtxAt = botFrameSource.indexOf('botCtxScratch.level = view.level()');
  const botCtxRegion =
    botCtxAt >= 0 ? botFrameSource.slice(botCtxAt, botCtxAt + 1200) : '';
  check(
    'the bot context carries ghostBlinded and noMedication from the host',
    botCtxRegion.includes("botCtxScratch.ghostBlinded = ghost?.mode === 'frozen'") &&
      botCtxRegion.includes('botCtxScratch.noMedication = view.noMedication()') &&
      mainSource.includes('ghostState: () => G.ghostState') &&
      mainSource.includes('noMedication: () => G.profile?.noMedication ?? false'),
    'botCtx fill in bot-frame.ts fed by main view',
  );
  // Voice link failures surface once per episode from the net layer;
  // the start-session-core seam's only job is naming the peer and the
  // plain-word reason, fed by main's playerName view.
  const voiceHostSource = readFileSync('src/game/start-session-core.ts', 'utf8');
  const voiceRoomSource = readFileSync('src/game/start-session-room.ts', 'utf8');
  const voiceAt = voiceHostSource.indexOf('voice.onStatus(');
  const voiceRegion =
    voiceAt >= 0 ? voiceHostSource.slice(voiceAt, voiceAt + 1500) : '';
  check(
    'a failed voice link toasts the peer name and plain reason',
    /from ['"]\.\/game\/start-session-room(?:\.js)?['"]/.test(mainSource) &&
      mainSource.includes('core: startSessionCoreView,') &&
      /from ['"]\.\/start-session-core(?:\.js)?['"]/.test(voiceRoomSource) &&
      voiceRoomSource.includes('startSessionCore(transport, view.core)') &&
      mainSource.includes(
        'playerName: (peerId) => G.session?.match.players[peerId]?.name',
      ) &&
      voiceRegion.includes('onPeerLinkFailed') &&
      voiceRegion.includes('toast.voiceLinkFailed') &&
      voiceRegion.includes('view.playerName(peerId)'),
    'voice subscription in src/game/start-session-core.ts fed by main.ts playerName view',
  );
  // Wallet load: an absent paidContracts stays undefined (the restore
  // then marks the first payout recorded-not-credited), never collapsed
  // to an empty guard a reload could replay.
  //
  // The rule moved with the wallet's stored form into
  // src/game/economy/wallet-storage.ts, so the check follows the rule
  // there. A check left behind in main.ts would watch a file that no
  // longer holds the thing it protects.
  const walletSource = readFileSync('src/game/economy/wallet-storage.ts', 'utf8');
  const paidAt = walletSource.indexOf('paidContracts: Array.isArray');
  const paidRegion = paidAt >= 0 ? walletSource.slice(paidAt, paidAt + 400) : '';
  check(
    'wallet load passes undefined for absent paidContracts',
    paidRegion.includes(': undefined'),
    'readStoredWallet in src/game/economy/wallet-storage.ts',
  );
  // The other half of the same rule: a wallet that was never stored at all
  // is not a wallet that cannot prove what it was paid for. It is a player
  // who has never been paid, and it is paid from the first night, so the
  // fresh wallet carries an empty list and not an absent one.
  const freshAt = walletSource.indexOf('export function freshWalletSnapshot');
  const freshRegion = freshAt >= 0 ? walletSource.slice(freshAt, freshAt + 700) : '';
  check(
    'a wallet that was never stored is a new wallet and is paid at once',
    freshRegion.includes('paidContracts: []'),
    'freshWalletSnapshot in src/game/economy/wallet-storage.ts',
  );
  // And the boot path still restores the wallet through that module: a
  // rule in a file nobody calls is a rule that does not run. loadWallet
  // moved with the persistence seam to src/game/persistence.ts.
  const persistenceSource = readFileSync('src/game/persistence.ts', 'utf8');
  const loadAt = persistenceSource.indexOf('function loadWallet(');
  const loadRegion = loadAt >= 0 ? persistenceSource.slice(loadAt, loadAt + 900) : '';
  check(
    'the boot path restores the wallet through the stored-form module',
    loadRegion.includes('readStoredWallet') &&
      mainSource.includes('loadWallet(persistenceView)'),
    'loadWallet in persistence.ts called from main.ts boot wiring',
  );
  // Shop tier pass + refusal derivation moved with the shop seam to
  // src/game/shop.ts: buy/upgrade receive the tier
  // profile, and the no-medication refusal is named before the generic.
  const shopSource = readFileSync('src/game/shop.ts', 'utf8');
  const shopAt = shopSource.indexOf('view.showShop(');
  const shopRegion = shopAt >= 0 ? shopSource.slice(shopAt, shopAt + 3000) : '';
  check(
    'shop callbacks pass the tier profile to buy and upgrade',
    shopRegion.includes('buy(id, view.profile() ?? undefined)') &&
      shopRegion.includes('upgrade(id, view.profile() ?? undefined)'),
    'openShop callbacks in shop.ts',
  );
  const noMedAt = shopRegion.indexOf('shop.refused.noMedication');
  const genericAt = shopRegion.indexOf('shop.refused.generic');
  check(
    'the no-medication refusal is named before the generic one',
    noMedAt >= 0 && genericAt > noMedAt,
    'openShop refusal derivation in shop.ts',
  );
  // Permadeath bot death: a bot has no sender path to the host, so the
  // host must end a Challenge night itself when its own ghost kills a bot -
  // gated on the permadeath tier, through the same finishMatch loss the
  // human permadeath act takes. Source-proximity pin. The branch moved
  // with the session-events seam; it now reads profile through the view.
  const sessionEventsSource = readFileSync('src/game/session-events.ts', 'utf8');
  const deathAt = sessionEventsSource.indexOf('bot.state.dead = true');
  const deathRegion =
    deathAt >= 0 ? sessionEventsSource.slice(deathAt, deathAt + 700) : '';
  check(
    'a bot death on a permadeath tier ends the contract through finishMatch',
    deathRegion.includes('bot.state.dead = true') &&
      deathRegion.includes('profile?.permadeath') &&
      deathRegion.includes("finishMatch('loss'") &&
      deathRegion.includes('caughtLast'),
    'playerDeath bot branch in session-events.ts',
  );
  // smudgePiles assembly moved with the ghost-context seam to
  // src/game/ghost-context.ts (bot kits arrive via the view's botEquipment()).
  const ghostCtxSource = readFileSync('src/game/ghost-context.ts', 'utf8');
  const smudgeAt = ghostCtxSource.indexOf('smudgePiles:');
  const smudgeRegion =
    smudgeAt >= 0 ? ghostCtxSource.slice(smudgeAt, smudgeAt + 1200) : '';
  check(
    'the ghost context smudge piles include every bot kit',
    smudgeRegion.includes('botEquipment().values()') &&
      smudgeRegion.includes('smudgeStates') &&
      mainSource.includes('botEquipment: () => G.botEquipment'),
    'ghostContext smudgePiles in ghost-context.ts fed by main view',
  );
  // The ghost avatar despawns on every exit from in_game: in
  // restoreMenuScene (return-to-truck and leave-room both funnel there)
  // and in finishMatch (results). Without it the body freezes at its
  // last resolved pose through the lobby/results screens.
  // restoreMenuScene moved to src/game/menu-scene.ts (seam extraction);
  // its despawn now arrives via the restore view's ghostAvatar callback.
  const menuSceneSource = readFileSync('src/game/menu-scene.ts', 'utf8');
  const restoreAt2 = menuSceneSource.indexOf('function restoreMenuScene(');
  const restoreRegion2 =
    restoreAt2 >= 0 ? menuSceneSource.slice(restoreAt2, restoreAt2 + 900) : '';
  const finishMatchSource = readFileSync('src/game/finish-match.ts', 'utf8');
  const finishAt = finishMatchSource.indexOf('async function finishMatch(');
  const finishRegion =
    finishAt >= 0 ? finishMatchSource.slice(finishAt, finishAt + 700) : '';
  check(
    'the ghost avatar despawns on every exit from in_game',
    restoreRegion2.includes('ghostAvatar?.despawn()') &&
      finishRegion.includes('ghostAvatar?.despawn()'),
    'restoreMenuScene in menu-scene.ts + finishMatch in finish-match.ts',
  );
  // The airball names its sound, so the audio director's named-sound
  // precedence (data.sound first) plays the whoosh instead of a voice.
  const behavioursSource = readFileSync('src/game/ghosts/behaviours.ts', 'utf8');
  const airballAt = behavioursSource.indexOf("case 'airball':");
  const airballRegion =
    airballAt >= 0 ? behavioursSource.slice(airballAt, airballAt + 700) : '';
  check(
    'the airball event names the throwWhoosh sound',
    airballRegion.includes("sound: 'throwWhoosh'"),
    'airball emit in behaviours.ts',
  );
}

{
  // The bot snapshot carries the bot's real sprint and held tool: the
  // ghost reads both (sprintNear speed, carrying reactions), so a
  // hardcoded false/null here would make every bot walk unarmed in the
  // snapshot while it sprints and works in the world.
  const playerStatesSrc = readFileSync('src/game/player-states.ts', 'utf8');
  const botAt = playerStatesSrc.indexOf('The AI investigators are part of the room');
  const botRegion = botAt >= 0 ? playerStatesSrc.slice(botAt, botAt + 700) : '';
  check(
    'the bot snapshot carries the bot sprint state',
    botRegion.includes('sprint: bot.state.sprint'),
    'collectPlayerStates bot block in player-states.ts',
  );
  check(
    'the bot snapshot carries the bot held tool',
    botRegion.includes('carrying: bot.state.carrying'),
    'collectPlayerStates bot block in player-states.ts',
  );
}

section('The spawn.');

{
  const runSpawnBots = (
    level: LevelData,
    host: { x: number; y: number; z: number },
  ) => {
    const spawned: { x: number; y: number; z: number }[] = [];
    const bots: { id: string; name: string }[] = [];
    const view = {
      botFactory: () => ({
        createBot: (options: {
          id: string;
          name: string;
          spawn: { x: number; y: number; z: number };
        }) => {
          spawned.push({ x: options.spawn.x, y: options.spawn.y, z: options.spawn.z });
          return { id: options.id, name: options.name };
        },
        botName: (index: number) => 'Bot' + index,
      }),
      level: () => level,
      hostSpawn: () => host,
      humanCount: () => 0,
      upgrades: () => ({}),
      inventory: () => [],
      spendPill: () => true,
      resetBots: () => {
        bots.length = 0;
        return bots;
      },
      botEquipment: () => new Map(),
      publishBot: () => {},
    } as unknown as SpawnBotsView;
    spawnBots(view);
    return spawned;
  };
  const HOST_CLEARANCE = 4;
  const BOT_SEPARATION = 1.5;
  const SEEDS = [20251214, 987654321, 424242];
  const bad: string[] = [];
  let minHost = Infinity;
  let minGap = Infinity;
  let combos = 0;
  for (const spec of MAP_SPECS) {
    for (const seed of SEEDS) {
      const level = generateLevel(spec, seed);
      const host = insideSpawn({ level: () => level } as unknown as LevelBuildView);
      const spawned = runSpawnBots(level, host);
      combos++;
      if (spawned.length !== 3) bad.push(`${spec.id}/${seed}: ${spawned.length} bots`);
      for (let i = 0; i < spawned.length; i++) {
        const at = spawned[i]!;
        const d = Math.hypot(at.x - host.x, at.z - host.z);
        minHost = Math.min(minHost, d);
        if (d < HOST_CLEARANCE) {
          bad.push(`${spec.id}/${seed} bot ${i} ${d.toFixed(2)} m from host`);
        }
        for (let j = i + 1; j < spawned.length; j++) {
          const other = spawned[j]!;
          const gap = Math.hypot(at.x - other.x, at.z - other.z);
          minGap = Math.min(minGap, gap);
          if (gap < BOT_SEPARATION) {
            bad.push(`${spec.id}/${seed} bots ${i}/${j} ${gap.toFixed(2)} m apart`);
          }
        }
      }
      const again = runSpawnBots(level, host);
      if (
        again.length !== spawned.length ||
        again.some((p, i) => p.x !== spawned[i]!.x || p.z !== spawned[i]!.z)
      ) {
        bad.push(`${spec.id}/${seed}: same seed moved the bots`);
      }
    }
  }
  check(
    'every map/seed keeps bots 4 m from the host, 1.5 m apart and 3 in number',
    bad.length === 0 && combos === MAP_SPECS.length * SEEDS.length,
    bad.length > 0
      ? bad.slice(0, 4).join(' | ')
      : `${combos} map/seeds, min host ${minHost.toFixed(2)} m, min gap ${minGap.toFixed(2)} m`,
  );

  // A cramped 3.2 m room cannot satisfy the clearance at all: the fallback
  // must still spawn every bot on the farthest free cells, never zero.
  const tiny = {
    nav: {
      origin: { x: 0, y: 0, z: 0 },
      cell: 0.4,
      width: 8,
      depth: 8,
      walkable: new Uint8Array(64).fill(1),
    },
    spawnPoints: [{ x: 0, y: 0, z: 0 }],
  } as unknown as LevelData;
  const host = { x: 1.6, y: 0, z: 1.6 };
  const spawned = runSpawnBots(tiny, host);
  const hostD = spawned.map((p) => Math.hypot(p.x - host.x, p.z - host.z));
  let tinyGap = Infinity;
  for (let i = 0; i < spawned.length; i++) {
    for (let j = i + 1; j < spawned.length; j++) {
      tinyGap = Math.min(
        tinyGap,
        Math.hypot(spawned[i]!.x - spawned[j]!.x, spawned[i]!.z - spawned[j]!.z),
      );
    }
  }
  // Interior strided cells are centred from 0.6 to 2.6, so the farthest
  // cell centre from the host at (1.6, 1.6) is a corner 1.41 m away.
  const corner = Math.hypot(2.6 - host.x, 2.6 - host.z);
  check(
    'a cramped room falls back to the farthest free cells and still spawns 3 bots',
    spawned.length === 3 &&
      hostD.every((d) => d >= corner - 0.02) &&
      tinyGap >= BOT_SEPARATION,
    `${spawned.length} bots at ${hostD.map((d) => d.toFixed(2)).join(', ')} m from host, min gap ${tinyGap.toFixed(2)} m`,
  );
}

console.log('');
if (failures > 0) {
  console.error(failures + ' bot check(s) failed.');
  process.exit(1);
}
console.log('Every bot check passed.');
