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

import { createEquipmentSystem } from '../src/game/equipment/index.ts';
import { createBotBehaviour } from '../src/bot/behaviour.ts';
import type { BotContext } from '../src/bot/behaviour.ts';
import { createBot } from '../src/bot/index.ts';
import type { EquipmentContext } from '../src/game/equipment/types.ts';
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

console.log('');
if (failures > 0) {
  console.error(failures + ' bot check(s) failed.');
  process.exit(1);
}
console.log('Every bot check passed.');
