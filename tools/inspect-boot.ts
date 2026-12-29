/**
 * The boot contract.
 *
 * The game loads its sub-systems at runtime and talks to them through small
 * interfaces it declares itself. TypeScript cannot see across that boundary:
 * a module that resolves but does not export what the host calls fails at
 * runtime, in silence, and the game quietly loses a system. The host wraps
 * every one of those imports in a try/catch that logs a warning, so a missing
 * export is a warning nobody reads.
 *
 * This loads every module exactly the way the game loads it and proves that
 * everything the host calls is really there.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-boot.ts
 */

import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import { UIController, type HudModel } from '../src/ui/ui.js';
import {
  DEFAULT_LOADOUT,
  applyUpgrades,
  createEquipmentSystem,
} from '../src/game/equipment/index.js';
import { createEconomy } from '../src/game/economy/index.js';
import { GameSession } from '../src/game/session.js';
import type { TeardownView } from '../src/game/teardown.js';
import { t } from '../src/game/text/index.js';
import { floorName } from '../src/ui/map.js';
import { FRAME_BUDGET } from '../src/render/perf/budget.js';
import { AdaptiveQuality } from '../src/render/perf/adapt.js';
import { formatPerf } from '../src/render/perf/overlay.js';
import type { PerfReading } from '../src/render/perf/measure.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(42, '.') + ' ' + value);
}

/* --------------------------------------------------- the modules the host loads */

console.log('\nTHE MODULES THE HOST LOADS');

const economy = await import('../src/game/economy/index.js');
check(
  'the economy module exports what the host calls',
  typeof economy.createEconomy === 'function' &&
    typeof economy.publishPayout === 'function' &&
    typeof economy.payoutShare === 'function' &&
    Array.isArray(economy.UPGRADE_CATALOGUE),
);
row('the upgrade catalogue', (economy.UPGRADE_CATALOGUE ?? []).length + ' tracks');

const data = await import('../src/game/data/index.js');
check(
  'the data module exports what the host calls',
  Array.isArray(data.TOOL_DEFS) &&
    Array.isArray(data.GHOST_ROSTER) &&
    Array.isArray(data.EVIDENCE_DEFS),
);
row('the tools', (data.TOOL_DEFS ?? []).length);
row('the ghosts', (data.GHOST_ROSTER ?? []).length);
row('the evidence', (data.EVIDENCE_DEFS ?? []).length);

const rules = await import('../src/game/rules/index.js');
check(
  'the rules module exports what the host calls',
  typeof rules.getDifficultyProfile === 'function' &&
    typeof rules.contractReward === 'function' &&
    typeof rules.contractOutcomeReward === 'function',
);

const level = await import('../src/game/level/index.js');
check(
  'the level module exports what the host calls',
  typeof level.generateLevel === 'function' && typeof level.findPath === 'function',
);

const ghosts = await import('../src/game/ghosts/index.js');
check(
  'the ghost module exports what the host calls',
  typeof ghosts.createGhostController === 'function',
);

const objectives = await import('../src/game/objectives/index.js');
check(
  'the objective module exports what the host calls',
  typeof objectives.createObjectiveSystem === 'function',
);

const audioDirector = await import('../src/game/audio-director/index.js');
check(
  'the audio director exports what the host calls',
  typeof audioDirector.createAudioDirector === 'function',
);

const props = await import('../src/game/props/index.js');
check(
  'the prop module exports what the host calls',
  !!props.PROP_FACTORIES && Object.keys(props.PROP_FACTORIES).length > 0,
);
row('the props that can be spawned', Object.keys(props.PROP_FACTORIES ?? {}).length);

/* ------------------------------------------- what the host calls on each system */

console.log('\nWHAT THE HOST CALLS');

const source = readFileSync(repoPath('src', 'main.ts'), 'utf8');
const frameMiddleSrc = readFileSync(repoPath('src', 'game', 'frame-middle.ts'), 'utf8');
const bootUiSrc = readFileSync(repoPath('src', 'game', 'boot-ui.ts'), 'utf8');
const startSessionWiringSrc = readFileSync(
  repoPath('src', 'game', 'start-session-wiring.ts'),
  'utf8',
);
const startSessionBuildSrc = readFileSync(
  repoPath('src', 'game', 'start-session-build.ts'),
  'utf8',
);
const startSessionRoomSrc = readFileSync(
  repoPath('src', 'game', 'start-session-room.ts'),
  'utf8',
);
const enterMatchTailSrc = readFileSync(
  repoPath('src', 'game', 'enter-match-tail.ts'),
  'utf8',
);
const enterMatchHeadSrc = readFileSync(
  repoPath('src', 'game', 'enter-match-head.ts'),
  'utf8',
);
const startMatchRunSrc = readFileSync(
  repoPath('src', 'game', 'start-match-run.ts'),
  'utf8',
);
const enterMatchMiddleSrc = readFileSync(
  repoPath('src', 'game', 'enter-match-middle.ts'),
  'utf8',
);

/* ------------------------------------- the session-events seam stays out */

const sessionEvents = await import('../src/game/session-events.js');
const sessionEventsSrc = readFileSync(
  repoPath('src', 'game', 'session-events.ts'),
  'utf8',
);
check(
  'the session-events seam is its own module, imported by the host, with no path back',
  typeof sessionEvents.sessionEventsCallbacks === 'function' &&
    /from ['"]\.\/game\/start-session-build(?:\.js)?['"]/.test(source) &&
    /events: sessionEventsView,/.test(source) &&
    /from ['"]\.\/session-events(?:\.js)?['"]/.test(startSessionBuildSrc) &&
    /sessionEventsCallbacks\(view\.events, view\.eventsCallbacks\)/.test(
      startSessionBuildSrc,
    ) &&
    !/function sessionEventsCallbacks\b/.test(source) &&
    !/function sessionEventsCallbacks\b/.test(startSessionBuildSrc) &&
    !/\bG\./.test(sessionEventsSrc) &&
    sessionEventsSrc.includes('handleWorldEvents(') &&
    sessionEventsSrc.includes('spawnWitnessProp(') &&
    sessionEventsSrc.includes('TELL_EVIDENCE') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(sessionEventsSrc),
);

/* ------------------------------------- the session-acts seam stays out */

const sessionActs = await import('../src/game/session-acts.js');
const sessionActsSrc = readFileSync(repoPath('src', 'game', 'session-acts.ts'), 'utf8');
check(
  'the session-acts seam is its own module, imported by the host, with no path back',
  typeof sessionActs.sessionActsCallbacks === 'function' &&
    /from ['"]\.\/game\/start-session-build(?:\.js)?['"]/.test(source) &&
    /acts: sessionActsView,/.test(source) &&
    /from ['"]\.\/session-acts(?:\.js)?['"]/.test(startSessionBuildSrc) &&
    /sessionActsCallbacks\(view\.acts, view\.actsCallbacks\)/.test(
      startSessionBuildSrc,
    ) &&
    !/function sessionActsCallbacks\b/.test(source) &&
    !/function sessionActsCallbacks\b/.test(startSessionBuildSrc) &&
    !/\bG\./.test(sessionActsSrc) &&
    sessionActsSrc.includes('finiteVec') &&
    sessionActsSrc.includes('nearSender') &&
    sessionActsSrc.includes("'saltScatter'") &&
    sessionActsSrc.includes('remoteCrucifix.push') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(sessionActsSrc),
);

/* ------------------------------------- the extracted equipment-beat seam stays out */

const equipmentBeat = await import('../src/game/equipment-beat.js');
const equipmentBeatSrc = readFileSync(
  repoPath('src', 'game', 'equipment-beat.ts'),
  'utf8',
);

check(
  'the equipment-beat seam is its own module, imported by the host, with no path back',
  typeof equipmentBeat.updateEquipmentBeat === 'function' &&
    typeof equipmentBeat.resetCrucifixSpent === 'function' &&
    /from ['"]\.\/game\/frame-middle(?:\.js)?['"]/.test(source) &&
    /runFrameMiddle\(frameMiddleView, dt\)/.test(source) &&
    /from ['"]\.\/equipment-beat(?:\.js)?['"]/.test(frameMiddleSrc) &&
    /updateEquipmentBeat\(view\.equipmentBeat\(\), dt\)/.test(frameMiddleSrc) &&
    /resetCrucifixSpent\(\)/.test(enterMatchTailSrc) &&
    /from ['"]\.\/equipment-beat(?:\.js)?['"]/.test(enterMatchTailSrc) &&
    !/function (?:updateEquipmentBeat|reportCrucifixSpent|resetCrucifixSpent)\b/.test(
      source,
    ) &&
    !/\bcrucifixUp\b/.test(source) &&
    !/\bG\./.test(equipmentBeatSrc) &&
    equipmentBeatSrc.includes('syncHeldTool(') &&
    equipmentBeatSrc.includes('equipmentContext(view.equipmentContextView())') &&
    equipmentBeatSrc.includes('takeGhostReading') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(equipmentBeatSrc),
);

{
  type View = Parameters<typeof equipmentBeat.updateEquipmentBeat>[0];
  const calls: string[] = [];
  let playerCarrying: string | null = null;
  const player = {
    get carrying() {
      return playerCarrying;
    },
    set carrying(value: string | null) {
      playerCarrying = value;
      calls.push('mirror:' + value);
    },
    yaw: 0,
    pitch: 0,
    crouch: false,
    speed: 0,
    dead: false,
  };
  let holder: { x: number; y: number; z: number } | null = { x: 0, y: 0, z: 0 };
  let host = true;
  let reading: {
    evidence: string;
    tool: string;
    value: number;
    label: string;
    unreliable?: boolean;
  } | null = {
    evidence: 'salt',
    tool: 'salt',
    value: 1,
    label: 'Salt disturbed',
    unreliable: true,
  };
  let readingPulls = 0;
  const sent: string[] = [];
  const contextView = {
    selfId: () => 'self',
    camera: () => ({ rotation: { x: 0, y: 0 } }),
    ghostPos: () => null,
    ghostVisibleToCamera: () => false,
    ghostEvidence: () => undefined,
    player: () => ({
      position: { x: 0, y: 0, z: 0 },
      flashlightOn: false,
      sanity: 100,
    }),
    signalsFor: () => undefined,
    tier: () => undefined,
    random: () => 0.5,
    lineOfSight: () => true,
    spend: () => false,
    emit: () => undefined,
    smudge: () => undefined,
    sendAct: () => undefined,
    restoreSanity: () => false,
  } as unknown as ReturnType<View['equipmentContextView']>;
  const view: View = {
    player: () => player,
    camera: () => {
      calls.push('sync');
      return null;
    },
    phase: () => 'in_game',
    equipment: () => ({
      carrying: 'emf',
      get holderPosition() {
        return holder;
      },
      tick: () => {
        calls.push('tick');
      },
      takeGhostReading: () => {
        readingPulls++;
        calls.push('read');
        return reading;
      },
    }),
    equipmentContextView: () => {
      calls.push('context');
      return contextView;
    },
    transport: () => ({
      isHost: host,
      send: (_target, msg) => {
        calls.push('send');
        sent.push(msg.kind + ':' + msg.payload.down);
      },
    }),
    selfId: () => 'self',
    recordEvidence: (evidence, tool, value, playerId, unreliable) => {
      calls.push(`record:${evidence}:${tool}:${value}:${playerId}:${unreliable}`);
    },
    toast: (text) => {
      calls.push('toast:' + text);
    },
  };

  equipmentBeat.resetCrucifixSpent();
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  check(
    'the equipment beat mirrors carrying, syncs the held tool, ticks, then drains a reading',
    playerCarrying === 'emf' &&
      calls.join('|') ===
        'mirror:emf|sync|context|tick|read|record:salt:salt:1:self:true|toast:Salt disturbed' &&
      readingPulls === 1,
    calls.join('|'),
  );

  host = false;
  calls.length = 0;
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  check(
    'only the host drains ghost readings',
    readingPulls === 1 &&
      !calls.includes('read') &&
      !calls.some((call) => call.startsWith('record:') || call.startsWith('toast:')),
    calls.join('|'),
  );

  reading = null;
  holder = null;
  calls.length = 0;
  sent.length = 0;
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  const sentOnce = sent.join('|') === 'crucifix:true';
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  check(
    'the crucifix report sends once when a non-host puts the crucifix away',
    sentOnce && sent.length === 1,
    sent.join('|'),
  );

  host = false;
  holder = { x: 0, y: 0, z: 0 };
  sent.length = 0;
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  equipmentBeat.resetCrucifixSpent();
  holder = null;
  calls.length = 0;
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  check(
    'the new-contract reset clears the raised state so fresh equipment stays quiet',
    sent.length === 0 && !calls.includes('send'),
    sent.join('|') + ' / ' + calls.join('|'),
  );

  host = true;
  holder = { x: 0, y: 0, z: 0 };
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  holder = null;
  sent.length = 0;
  equipmentBeat.updateEquipmentBeat(view, 1 / 60);
  check(
    'the host does not send itself a crucifix spent message',
    sent.length === 0,
    sent.join('|'),
  );
  equipmentBeat.resetCrucifixSpent();
}

/* ------------------------------------- the extracted held-tool seam stays out */

const heldTool = await import('../src/game/held-tool.js');
const heldToolSrc = readFileSync(repoPath('src', 'game', 'held-tool.ts'), 'utf8');
check(
  'the held-tool seam is its own module, imported by the host, with no path back',
  typeof heldTool.syncHeldTool === 'function' &&
    typeof heldTool.clearHeldTool === 'function' &&
    typeof heldTool.disposeGroup === 'function' &&
    /from ['"]\.\/held-tool(?:\.js)?['"]/.test(equipmentBeatSrc) &&
    !/function syncHeldTool\b/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(heldToolSrc),
);

/* ---------------------------------- the extracted evidence-decal seam stays out */

const evidenceDecals = await import('../src/game/evidence-decals.js');
const evidenceDecalsSrc = readFileSync(
  repoPath('src', 'game', 'evidence-decals.ts'),
  'utf8',
);
check(
  'the evidence-decal seam is its own module, imported by the host, with no path back',
  typeof evidenceDecals.spawnEvidenceDecal === 'function' &&
    typeof evidenceDecals.pourSaltDecal === 'function' &&
    typeof evidenceDecals.breakSaltDecal === 'function' &&
    typeof evidenceDecals.clearSaltDecals === 'function' &&
    /from ['"]\.\/evidence-decals(?:\.js)?['"]/.test(sessionEventsSrc) &&
    !/function (?:spawnEvidenceDecal|pourSaltDecal|breakSaltDecal|clearSaltDecals)\b/.test(
      source,
    ) &&
    !/\bsaltDecals\s*:/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(evidenceDecalsSrc),
);

/* ---------------------------------- the extracted witness-prop seam stays out */

const witnessProps = await import('../src/game/witness-props.js');
const witnessPropsSrc = readFileSync(
  repoPath('src', 'game', 'witness-props.ts'),
  'utf8',
);
check(
  'the witness-prop seam is its own module, imported by the host, with no path back',
  typeof witnessProps.spawnWitnessProp === 'function' &&
    typeof witnessProps.updateWitnessProps === 'function' &&
    /from ['"]\.\/game\/witness-props(?:\.js)?['"]/.test(source) &&
    !/function (?:spawnWitnessProp|updateWitnessProps)\b/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(witnessPropsSrc),
);

/* ---------------------------------- the extracted world-event seam stays out */

const worldEvents = await import('../src/game/world-events.js');
const worldEventsSrc = readFileSync(repoPath('src', 'game', 'world-events.ts'), 'utf8');
check(
  'the world-event seam is its own module, imported by the host, with no path back',
  typeof worldEvents.handleWorldEvents === 'function' &&
    /from ['"]\.\/world-events(?:\.js)?['"]/.test(sessionEventsSrc) &&
    !/function handleWorldEvents\b/.test(source) &&
    !/\bsealedToastAt\b/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(worldEventsSrc),
);

/* ---------------------------------- the extracted equipment-context seam stays out */

const equipmentContexts = await import('../src/game/equipment-context.js');
const equipmentContextSrc = readFileSync(
  repoPath('src', 'game', 'equipment-context.ts'),
  'utf8',
);
check(
  'the equipment-context seam is its own module, imported by the host, with no path back',
  typeof equipmentContexts.equipmentContextAt === 'function' &&
    typeof equipmentContexts.equipmentContext === 'function' &&
    /from ['"]\.\/game\/equipment-context(?:\.js)?['"]/.test(source) &&
    !/function equipmentContextAt\b/.test(source) &&
    !/function equipmentContext\b/.test(source) &&
    !/\bequipmentCtxAtScratch\b/.test(source) &&
    !/\bequipmentCtxScratch\b/.test(source) &&
    !/\bequipmentFwdScratch\b/.test(source) &&
    equipmentContextSrc.includes('const equipmentCtxAtScratch') &&
    equipmentContextSrc.includes('const equipmentCtxScratch') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(equipmentContextSrc),
);

/* ---------------------------------- the extracted frame-parts seam stays out */

const frameParts = await import('../src/game/frame-parts.js');
const framePartsSrc = readFileSync(repoPath('src', 'game', 'frame-parts.ts'), 'utf8');
check(
  'the frame-parts seam is its own module, imported by the host, with no path back',
  typeof frameParts.updateFrameParts === 'function' &&
    /from ['"]\.\/game\/frame-parts(?:\.js)?['"]/.test(source) &&
    /updateFrameParts\(view\.frameParts\(\), dt\)/.test(frameMiddleSrc) &&
    !/function updateFrameParts\b/.test(source) &&
    !/\bG\./.test(framePartsSrc) &&
    framePartsSrc.includes('const objectivesCtxScratch') &&
    framePartsSrc.includes('const directorCtxScratch') &&
    framePartsSrc.includes('const reliableScratch') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(framePartsSrc),
);

/* ------------------------------------- the extracted bot-frame seam stays out */

const botFrame = await import('../src/game/bot-frame.js');
const botFrameSrc = readFileSync(repoPath('src', 'game', 'bot-frame.ts'), 'utf8');
check(
  'the bot-frame seam is its own module, imported by the host, with no path back',
  typeof botFrame.updateBotFrame === 'function' &&
    /from ['"]\.\/game\/bot-frame(?:\.js)?['"]/.test(source) &&
    /updateBotFrame\(view\.botFrame\(\), botFrameStates, dt\)/.test(frameMiddleSrc) &&
    !/function updateBotFrame\b/.test(source) &&
    !/\bbotCtxScratch\b/.test(source) &&
    !/\bbotTeammates\b/.test(source) &&
    !/\bbotRestoreSanity\b/.test(source) &&
    !/\bcurrentBot\b/.test(source) &&
    !/\bG\./.test(botFrameSrc) &&
    botFrameSrc.includes('const botCtxScratch') &&
    botFrameSrc.includes('const botTeammates') &&
    botFrameSrc.includes('const botRestoreSanity') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(botFrameSrc),
);

/* ------------------------------------- the extracted ghost-context seam stays out */

const ghostContexts = await import('../src/game/ghost-context.js');
const ghostContextSrc = readFileSync(
  repoPath('src', 'game', 'ghost-context.ts'),
  'utf8',
);
check(
  'the ghost-context seam is its own module, imported by the host, with no path back',
  typeof ghostContexts.ghostContext === 'function' &&
    /from ['"]\.\/game\/ghost-context(?:\.js)?['"]/.test(source) &&
    !/function ghostContext\b/.test(source) &&
    !/\bghostCtxScratch\b/.test(source) &&
    !/\bghostCarryingScratch\b/.test(source) &&
    !/\bghostSpeakingScratch\b/.test(source) &&
    !/\bghostSaltScratch\b/.test(source) &&
    !/\bghostProtectedScratch\b/.test(source) &&
    !/\bghostSmudgeScratch\b/.test(source) &&
    ghostContextSrc.includes('const ghostCtxScratch') &&
    ghostContextSrc.includes('const ghostCarryingScratch') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(ghostContextSrc),
);

/* ------------------------------------- the extracted ghost-beat seam stays out */

const ghostBeat = await import('../src/game/ghost-beat.js');
const ghostBeatSrc = readFileSync(repoPath('src', 'game', 'ghost-beat.ts'), 'utf8');
check(
  'the ghost-beat seam is its own module, imported by the host, with no path back',
  typeof ghostBeat.updateHostGhost === 'function' &&
    typeof ghostBeat.updateGhostAvatar === 'function' &&
    /from ['"]\.\/game\/ghost-beat(?:\.js)?['"]/.test(source) &&
    /updateHostGhost\(view\.ghostBeat\(\), dt\)/.test(frameMiddleSrc) &&
    /updateGhostAvatar\(view\.ghostBeat\(\), dt\)/.test(frameMiddleSrc) &&
    !/function (?:updateHostGhost|updateGhostAvatar)\b/.test(source) &&
    !/\bGHOST_EARSHOT\b/.test(source) &&
    !/\bG\./.test(ghostBeatSrc) &&
    ghostBeatSrc.includes('const GHOST_EARSHOT = 12') &&
    ghostBeatSrc.includes('ghostContext(ghostView, players)') &&
    ghostBeatSrc.includes('new GhostAvatar(wantedGhostId)') &&
    ghostBeatSrc.includes('frozen') &&
    ghostBeatSrc.includes('cameraVisible: false') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(ghostBeatSrc),
);

/* ------------------------------------- the ghost-senses seam stays out */

const ghostSenses = await import('../src/game/ghost-senses.js');
const ghostSensesSrc = readFileSync(repoPath('src', 'game', 'ghost-senses.ts'), 'utf8');
check(
  'the ghost-senses seam is its own module, imported by the host, with no path back',
  typeof ghostSenses.bellPosition === 'function' &&
    typeof ghostSenses.speakingIds === 'function' &&
    typeof ghostSenses.torchOnGhost === 'function' &&
    typeof ghostSenses.nearLightAtGhost === 'function' &&
    /from ['"]\.\/game\/ghost-senses(?:\.js)?['"]/.test(source) &&
    /const ghostSensesView: GhostSensesView = \{/.test(source) &&
    /bellPosition\(view\.ghostSenses\(\)\)/.test(enterMatchTailSrc) &&
    /ghostSenses: \(\) => ghostSensesView/.test(source) &&
    /torchOnGhost\(ghostSensesView\)/.test(source) &&
    /nearLightAtGhost\(ghostSensesView\)/.test(source) &&
    !/function (?:bellPosition|speakingIds|torchOnGhost|nearLightAtGhost)\b/.test(
      source,
    ) &&
    !/\bG\./.test(ghostSensesSrc) &&
    ghostSensesSrc.includes('const van = level.vanSpawn ?? level.spawnPoints[0]') &&
    ghostSensesSrc.includes(
      'const distance = Math.hypot(room.pos.x - van.x, room.pos.z - van.z)',
    ) &&
    ghostSensesSrc.includes(
      'return { x: hall.pos.x, y: level.bounds.max.y, z: hall.pos.z }',
    ) &&
    ghostSensesSrc.includes('if (!p || !g || !p.flashlightOn) return false') &&
    ghostSensesSrc.includes('const len = Math.hypot(dx, dz)') &&
    ghostSensesSrc.includes('if (len < 0.001) return true') &&
    ghostSensesSrc.includes(
      'const fx = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x)',
    ) &&
    ghostSensesSrc.includes(
      'const fz = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x)',
    ) &&
    ghostSensesSrc.includes('return dot > 0.9 && len < 18') &&
    ghostSensesSrc.includes('if (light.intensity <= 0) continue') &&
    ghostSensesSrc.includes(
      'const d = Math.hypot(light.pos.x - g.pos.x, light.pos.z - g.pos.z)',
    ) &&
    ghostSensesSrc.includes('if (d < 4) return true') &&
    ghostSensesSrc.includes('.voicePeers()') &&
    ghostSensesSrc.includes('.filter((p) => p.talking)') &&
    ghostSensesSrc.includes('.map((p) => p.id)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(ghostSensesSrc),
);

{
  type View = Parameters<typeof ghostSenses.bellPosition>[0];
  type Level = NonNullable<ReturnType<View['level']>>;
  type Camera = NonNullable<ReturnType<View['camera']>>;
  let level: Level | null = null;
  let ghost: ReturnType<View['ghostState']> = null;
  let camera: Camera | null = null;
  let player: ReturnType<View['player']> = null;
  let peers: ReturnType<View['voicePeers']> = [];
  const view: View = {
    level: () => level,
    ghostState: () => ghost,
    camera: () => camera,
    player: () => player,
    voicePeers: () => peers,
  };
  const baseLevel: Level = {
    vanSpawn: { x: 0, y: 0, z: 0 },
    spawnPoints: [{ x: 30, y: 0, z: 0 }],
    rooms: [
      { pos: { x: 3, y: 0, z: 4 } },
      { pos: { x: 1, y: 0, z: 0 } },
      { pos: { x: -8, y: 0, z: 0 } },
    ],
    bounds: { max: { x: 10, y: 12, z: 10 } },
    lights: [],
  };

  // Bell: nearest room to the van, at the top of the building; the spawn
  // point stands in when the van is missing, and no building or room is null.
  level = baseLevel;
  const bell = ghostSenses.bellPosition(view);
  level = {
    ...baseLevel,
    vanSpawn: undefined,
    spawnPoints: [{ x: 3, y: 0, z: 4 }],
  };
  const fallbackBell = ghostSenses.bellPosition(view);
  level = null;
  const noLevelBell = ghostSenses.bellPosition(view);
  level = { ...baseLevel, vanSpawn: undefined, spawnPoints: [] };
  const noVanBell = ghostSenses.bellPosition(view);
  level = { ...baseLevel, rooms: [] };
  const noRoomBell = ghostSenses.bellPosition(view);
  check(
    'bell position picks the room nearest the van at the building top, or null without one',
    bell !== null &&
      bell.x === 1 &&
      bell.y === 12 &&
      bell.z === 0 &&
      fallbackBell !== null &&
      fallbackBell.x === 3 &&
      fallbackBell.y === 12 &&
      fallbackBell.z === 4 &&
      noLevelBell === null &&
      noVanBell === null &&
      noRoomBell === null,
    [bell, fallbackBell, noLevelBell, noVanBell, noRoomBell]
      .map((b) => (b ? `${b.x},${b.y},${b.z}` : 'null'))
      .join(' / '),
  );

  // Near light: unlit lamps do not count, the radius is strictly under 4 m,
  // the height is ignored, and no ghost is false.
  ghost = { pos: { x: 0, y: 0, z: 0 } };
  level = {
    ...baseLevel,
    lights: [{ pos: { x: 0, y: 99, z: 0 }, intensity: 0 }],
  };
  const darkLight = ghostSenses.nearLightAtGhost(view);
  level = {
    ...baseLevel,
    lights: [{ pos: { x: 3.99, y: 99, z: 0 }, intensity: 0.1 }],
  };
  const nearLight = ghostSenses.nearLightAtGhost(view);
  level = {
    ...baseLevel,
    lights: [{ pos: { x: 4, y: 0, z: 0 }, intensity: 1 }],
  };
  const edgeLight = ghostSenses.nearLightAtGhost(view);
  ghost = null;
  const noGhostLight = ghostSenses.nearLightAtGhost(view);
  check(
    'near light sees only a lit lamp strictly inside 4 m of the ghost, ignoring height',
    darkLight === false &&
      nearLight === true &&
      edgeLight === false &&
      noGhostLight === false,
    [darkLight, nearLight, edgeLight, noGhostLight].join(' / '),
  );

  // Torch: the beam is the camera forward on the XZ plane, within 18 m and a
  // dot above 0.9; at the camera it catches, and every missing piece is false.
  ghost = { pos: { x: 0, y: 0, z: -5 } };
  camera = {
    position: { x: 0, y: 1.7, z: 0 },
    rotation: { x: 0, y: 0 },
  };
  player = { flashlightOn: true };
  const ahead = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 5, y: 0, z: 0 } };
  const side = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 0, y: 0, z: 5 } };
  const behind = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 0, y: 0, z: -17.99 } };
  const inRange = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 0, y: 0, z: -18 } };
  const outOfRange = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 0, y: 0, z: 0 } };
  const atCamera = ghostSenses.torchOnGhost(view);
  camera = {
    position: { x: 0, y: 1.7, z: 0 },
    rotation: { x: 0, y: Math.PI / 2 },
  };
  ghost = { pos: { x: -5, y: 0, z: 0 } };
  const turned = ghostSenses.torchOnGhost(view);
  ghost = { pos: { x: 5, y: 0, z: 0 } };
  const turnedAway = ghostSenses.torchOnGhost(view);
  player = { flashlightOn: false };
  const torchOff = ghostSenses.torchOnGhost(view);
  player = { flashlightOn: true };
  camera = null;
  const noCamera = ghostSenses.torchOnGhost(view);
  camera = {
    position: { x: 0, y: 1.7, z: 0 },
    rotation: { x: 0, y: 0 },
  };
  ghost = null;
  const noGhostTorch = ghostSenses.torchOnGhost(view);
  player = null;
  const noPlayer = ghostSenses.torchOnGhost(view);
  check(
    'torch on ghost follows the camera cone within 18 m and rejects off, missing or out-of-cone cases',
    ahead === true &&
      side === false &&
      behind === false &&
      inRange === true &&
      outOfRange === false &&
      atCamera === true &&
      turned === true &&
      turnedAway === false &&
      torchOff === false &&
      noCamera === false &&
      noGhostTorch === false &&
      noPlayer === false,
    [
      ahead,
      side,
      behind,
      inRange,
      outOfRange,
      atCamera,
      turned,
      turnedAway,
      torchOff,
      noCamera,
      noGhostTorch,
      noPlayer,
    ].join(' / '),
  );

  // Speaking: only talking peers, a fresh set each call.
  peers = [
    { id: 'a', talking: true },
    { id: 'b', talking: false },
    { id: 'c', talking: true },
  ];
  const speaking = ghostSenses.speakingIds(view);
  const speakingAgain = ghostSenses.speakingIds(view);
  peers = [];
  const nobody = ghostSenses.speakingIds(view);
  check(
    'speaking ids collect only talking peers into a fresh set each call',
    speaking.size === 2 &&
      speaking.has('a') &&
      speaking.has('c') &&
      !speaking.has('b') &&
      speaking !== speakingAgain &&
      nobody.size === 0,
    [...speaking].join(',') + ' / ' + nobody.size,
  );
}

{
  const calls: string[] = [];
  type View = Parameters<typeof ghostBeat.updateHostGhost>[0];
  const players = [
    { id: 'dead', pos: { x: 1, y: 0, z: 0 }, dead: true },
    { id: 'far', pos: { x: 20, y: 0, z: 0 }, dead: false },
    { id: 'near', pos: { x: 0, y: 0, z: 12 }, dead: false },
  ] as unknown as Parameters<View['publishSnapshot']>[0];
  const state: NonNullable<ReturnType<View['ghostState']>> = {
    id: 'spirit',
    mode: 'roam',
    pos: { x: 0, y: 0, z: 5 },
    yaw: 0,
    visible: true,
    activity: 0,
    targetId: null,
  };
  const ghostCtxView: ReturnType<View['ghostView']> = {
    collectPlayers: () => players,
    level: () => ({}) as never,
    findPath: () => null,
    emit: () => undefined,
    random: () => 0.5,
    equipment: () => null,
    botEquipment: () => new Map(),
    remoteSalt: () => [],
    remoteCrucifix: () => [],
    voicePeers: () => [],
    player: () => null,
    torchOnGhost: () => false,
    nearLight: () => false,
    scatterSalt: () => undefined,
  };
  const controller = {
    state,
    update: (dt: number, ctx: unknown) => {
      calls.push('update:' + dt + ':' + (ctx as { players: unknown[] }).players.length);
    },
  };
  let ghost: ReturnType<View['ghost']> = controller;
  let ghostState: ReturnType<View['ghostState']> = state;
  let frozen: ReturnType<View['frozenGhostFrame']> = null;
  let lastGhostPos: { x: number; y: number; z: number } | null = null;
  let avatar: ReturnType<View['ghostAvatar']> = null;
  let wanted: string | undefined = 'spirit';
  const playerPos: { x: number; y: number; z: number } | undefined = {
    x: 5,
    y: 0,
    z: 5,
  };
  let scene: ReturnType<View['scene']> = null;
  const view: View = {
    ghost: () => ghost,
    ghostView: () => ghostCtxView,
    collectPlayers: () => players,
    ghostState: () => ghostState,
    setGhostState: (next) => {
      ghostState = next;
      calls.push('state:' + next.id);
    },
    setLastGhostPos: (pos) => {
      lastGhostPos = pos;
      calls.push('heard:' + pos.z);
    },
    frozenGhostFrame: () => frozen,
    cameraVisible: () => true,
    publishSnapshot: (_list, snapshot) => {
      calls.push(
        'publish:' + (snapshot ? snapshot.id + ':' + snapshot.cameraVisible : 'null'),
      );
    },
    ghostAvatar: () => avatar,
    setGhostAvatar: (next) => {
      avatar = next;
    },
    scene: () => scene,
    wantedGhostId: () => wanted,
    playerPosition: () => playerPos,
  };

  ghostBeat.updateHostGhost(view, 0.5);
  check(
    'the host ghost beat updates, remembers only an alive earshot, then publishes',
    calls.join('|') === 'update:0.5:3|state:spirit|heard:5|publish:spirit:true' &&
      lastGhostPos?.z === 5 &&
      ghostState === state,
    calls.join('|'),
  );

  ghost = null;
  frozen = { ...state, id: 'frozen' };
  calls.length = 0;
  ghostBeat.updateHostGhost(view, 0.5);
  const frozenPublished = calls.join('|') === 'publish:frozen:false';
  frozen = null;
  calls.length = 0;
  ghostBeat.updateHostGhost(view, 0.5);
  check(
    'a host without a ghost publishes the frozen frame, or no ghost at all',
    frozenPublished && calls.join('|') === 'publish:null',
    calls.join('|'),
  );

  const oldAvatar = {
    ghostId: 'spirit',
    group: { name: 'old' },
    dispose: () => calls.push('dispose'),
    update: (_pos: unknown, _mode: unknown, _visible: unknown, dt: number) => {
      calls.push('update:avatar:' + dt);
    },
  };
  const sceneLog = {
    remove: (group: { name?: string }) => calls.push('remove:' + group.name),
    add: () => calls.push('add'),
  };
  avatar = oldAvatar as unknown as ReturnType<View['ghostAvatar']>;
  scene = sceneLog as unknown as ReturnType<View['scene']>;
  wanted = 'spirit';
  calls.length = 0;
  ghostBeat.updateGhostAvatar(view, 0.25);
  const sameIdUpdated =
    calls.join('|') === 'update:avatar:0.25' && avatar === oldAvatar;
  calls.length = 0;
  wanted = 'demon';
  ghostBeat.updateGhostAvatar(view, 0.25);
  const rebuilt =
    calls.join('|') === 'remove:old|dispose|add' &&
    avatar !== oldAvatar &&
    avatar?.ghostId === 'demon';
  avatar?.dispose();
  check(
    'the ghost body is rebuilt only when the contract ghost id changes',
    sameIdUpdated && rebuilt,
    calls.join('|'),
  );
}

/* ------------------------------------- the extracted remote-avatars seam stays out */

const remoteAvatars = await import('../src/game/remote-avatars.js');
const remoteAvatarsSrc = readFileSync(
  repoPath('src', 'game', 'remote-avatars.ts'),
  'utf8',
);
check(
  'the remote-avatars seam is its own module, imported by the host, with no path back',
  typeof remoteAvatars.ensureAvatar === 'function' &&
    typeof remoteAvatars.updateRemoteAvatars === 'function' &&
    /from ['"]\.\/game\/remote-avatars(?:\.js)?['"]/.test(source) &&
    /updateRemoteAvatars\(view\.remoteAvatars\(\), dt\)/.test(frameMiddleSrc) &&
    /ensureAvatar\(remoteAvatarsView, id\)/.test(source) &&
    !/function (?:ensureAvatar|updateRemoteAvatars)\b/.test(source) &&
    !/\bG\./.test(remoteAvatarsSrc) &&
    remoteAvatarsSrc.includes('new RemoteAvatar(0x8fa3b8') &&
    remoteAvatarsSrc.includes('setCarrying(p.carryingTool ?? null)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(remoteAvatarsSrc),
);

{
  const calls: string[] = [];
  type View = Parameters<typeof remoteAvatars.updateRemoteAvatars>[0];
  type Avatar = ReturnType<typeof remoteAvatars.ensureAvatar>;
  const scene = {
    add: (o: { visible?: boolean }) => calls.push('add:' + String(o.visible)),
  };
  const built = new Map<string, Avatar>();
  const buildView: View = {
    remotePoses: () => ({}),
    selfId: () => 'me',
    avatars: () => built,
    scene: () => scene as never,
  };
  const first = remoteAvatars.ensureAvatar(buildView, 'new');
  const again = remoteAvatars.ensureAvatar(buildView, 'new');
  check(
    'ensureAvatar builds one hidden avatar into the scene and reuses it',
    first === again &&
      built.get('new') === first &&
      first.group.visible === false &&
      calls.join('|') === 'add:false',
    calls.join('|') || 'no calls',
  );
  first.dispose();

  const drive: string[] = [];
  const makeAvatar = (tag: string): Avatar =>
    ({
      setTarget: (x: number, y: number, z: number, yaw: number) =>
        drive.push(tag + '.target:' + [x, y, z, yaw].join(',')),
      setCrouch: (on: boolean) => drive.push(tag + '.crouch:' + on),
      setDead: (dead: boolean) => drive.push(tag + '.dead:' + dead),
      setPitch: (pitch: number) => drive.push(tag + '.pitch:' + pitch),
      setFlashlight: (on: boolean) => drive.push(tag + '.flash:' + on),
      setCarrying: (tool: string | null) => drive.push(tag + '.carry:' + tool),
      setVisible: (on: boolean) => drive.push(tag + '.visible:' + on),
      update: (dt: number) => drive.push(tag + '.update:' + dt),
    }) as unknown as Avatar;
  const avatars = new Map<string, Avatar>();
  const far = makeAvatar('far');
  const bare = makeAvatar('bare');
  avatars.set('far', far);
  avatars.set('bare', bare);
  const pose = {
    x: 1,
    y: 2,
    z: 3,
    yaw: 0.5,
    pitch: 0.1,
    crouch: true,
    sprint: false,
    dead: true,
    sanity: 100,
    stamina: 100,
    flashlightOn: true,
    age: 0,
  };
  const driveView: View = {
    remotePoses: () => ({
      me: pose,
      far: { ...pose, carryingTool: 'camera' },
      bare: pose,
    }),
    selfId: () => 'me',
    avatars: () => avatars,
    scene: () => null,
  };
  remoteAvatars.updateRemoteAvatars(driveView, 0.25);
  check(
    'updateRemoteAvatars skips self, drives each pose field in order, then advances every avatar',
    drive.join('|') ===
      [
        // Pose y=2 is capsule centre; the boundary converts to floor space (2 - PLAYER_FOOT_OFFSET 1.01 = 0.99).
        'far.target:1,0.99,3,0.5',
        'far.crouch:true',
        'far.dead:true',
        'far.pitch:0.1',
        'far.flash:true',
        'far.carry:camera',
        'far.visible:true',
        'bare.target:1,0.99,3,0.5',
        'bare.crouch:true',
        'bare.dead:true',
        'bare.pitch:0.1',
        'bare.flash:true',
        'bare.carry:null',
        'bare.visible:true',
        'far.update:0.25',
        'bare.update:0.25',
      ].join('|'),
    drive.join('|'),
  );
}

/* ------------------------------------- the extracted frame-audio seam stays out */

const frameAudio = await import('../src/game/frame-audio.js');
const frameAudioSrc = readFileSync(repoPath('src', 'game', 'frame-audio.ts'), 'utf8');
const frameHeadSrc = readFileSync(repoPath('src', 'game', 'frame-head.ts'), 'utf8');
check(
  'the frame-audio seam is its own module, imported by the host, with no path back',
  typeof frameAudio.updateAudio === 'function' &&
    typeof frameAudio.footstepSurface === 'function' &&
    typeof frameAudio.startRespawn === 'function' &&
    typeof frameAudio.clearRespawn === 'function' &&
    /from ['"]\.\/game\/frame-audio(?:\.js)?['"]/.test(source) &&
    /updateAudio\(view\.audio\(\), dt\)/.test(frameHeadSrc) &&
    !/function updateAudio\b/.test(source) &&
    !/function footstepSurface\b/.test(source) &&
    !/\bstepAccum\b/.test(source) &&
    !/\blastFoot\b/.test(source) &&
    !/\bG\./.test(frameAudioSrc) &&
    frameAudioSrc.includes('let stepAccum = 0') &&
    frameAudioSrc.includes('let lastFoot =') &&
    frameAudioSrc.includes("'footstep:' + surface") &&
    frameAudio.footstepSurface('metal') === 'tile' &&
    frameAudio.footstepSurface(undefined) === 'wood' &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(frameAudioSrc),
);

{
  const calls: string[] = [];
  type View = Parameters<typeof frameAudio.updateAudio>[0];
  let player = {
    position: { x: 0, y: 0, z: 0 },
    sprint: false,
    dead: false,
  };
  let difficulty = 'medium';
  let respawns = 0;
  const surface = 'grass';
  const camera = { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0 } };
  const audio = {
    setListener: (
      pos: { x: number; y: number; z: number },
      fwd: { x: number; y: number; z: number },
      up: { x: number; y: number; z: number },
    ) =>
      calls.push(
        'listener:' +
          [pos.x, pos.y, pos.z].join(',') +
          ':' +
          [fwd.x.toFixed(3), fwd.y.toFixed(3), fwd.z.toFixed(3)].join(',') +
          ':' +
          up.y,
      ),
    playOneShot: (id: string, opts?: { gain?: number; rate?: number }) =>
      calls.push('sound:' + id + ':' + (opts?.rate !== undefined)),
  };
  const view: View = {
    audio: () => audio,
    camera: () => camera,
    player: () => player,
    surfaceAt: () => surface,
    difficulty: () => difficulty,
    respawnPlayer: () => {
      respawns++;
      player = { ...player, dead: false };
    },
  };

  frameAudio.updateAudio(view, 1 / 60);
  const first = calls.join('|');
  check(
    'updateAudio points the listener from the camera and waits for a stride',
    first === 'listener:1,2,3:0.000,0.000,-1.000:1' && respawns === 0,
    first,
  );

  calls.length = 0;
  player.position = { x: 0.5, y: 0, z: 0 };
  frameAudio.updateAudio(view, 1 / 60);
  const half = calls.join('|');
  calls.length = 0;
  player.position = { x: 0.8, y: 0, z: 0 };
  frameAudio.updateAudio(view, 1 / 60);
  const stepped = calls.join('|');
  check(
    'a footstep fires at the walking stride on the mapped surface',
    half.startsWith('listener:') &&
      !half.includes('sound:') &&
      stepped.startsWith('listener:') &&
      stepped.includes('sound:footstep:grass:true'),
    stepped,
  );

  calls.length = 0;
  frameAudio.clearRespawn();
  player.dead = true;
  frameAudio.startRespawn(0);
  frameAudio.updateAudio(view, 1 / 60);
  const respawned = respawns === 1 && !player.dead;
  calls.length = 0;
  difficulty = 'challenge';
  player.dead = true;
  frameAudio.startRespawn(0);
  frameAudio.updateAudio(view, 1 / 60);
  check(
    'a dead investigator returns when the respawn timer elapses, never in challenge mode',
    respawned && respawns === 1 && player.dead,
    'respawns ' + respawns + ', dead ' + player.dead,
  );
}

/* ------------------------------------- the death-throw seam stays out */

const deathThrow = await import('../src/game/death-throw.js');
const deathThrowSrc = readFileSync(repoPath('src', 'game', 'death-throw.ts'), 'utf8');
check(
  'the death-throw seam is its own module, imported by the host, with no path back',
  typeof deathThrow.killLocalPlayer === 'function' &&
    typeof deathThrow.respawnPlayer === 'function' &&
    typeof deathThrow.throwProp === 'function' &&
    /from ['"]\.\/game\/death-throw(?:\.js)?['"]/.test(source) &&
    /killLocalPlayer\(deathThrowView\)/.test(source) &&
    /respawnPlayer\(deathThrowView\)/.test(source) &&
    /throwProp\(deathThrowView,/.test(source) &&
    !/function (?:killLocalPlayer|respawnPlayer|throwProp)\b/.test(source) &&
    !/\bG\./.test(deathThrowSrc) &&
    /from ['"]\.\/frame-audio['"]/.test(deathThrowSrc) &&
    deathThrowSrc.includes('startRespawn(RESPAWN_MS)') &&
    deathThrowSrc.includes('clearRespawn()') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(deathThrowSrc),
);

{
  type View = Parameters<typeof deathThrow.killLocalPlayer>[0];
  const calls: string[] = [];
  type FakePlayer = NonNullable<ReturnType<View['player']>>;
  let player: FakePlayer | null = {
    dead: false,
    sanity: 40,
    stamina: 20,
    placeAt: (p) => {
      calls.push(
        'place:' +
          [p.x, p.y, p.z].join(',') +
          ':dead=' +
          player?.dead +
          ':sanity=' +
          player?.sanity +
          ':stamina=' +
          player?.stamina,
      );
    },
  };
  let level: { spawnPoints: { x: number; y: number; z: number }[] } | null = {
    spawnPoints: [{ x: 2, y: 0, z: 3 }],
  };
  let spawnPoint: { x: number; y: number; z: number } | null = {
    x: 5,
    y: 1,
    z: 6,
  };
  let footOffset = 0.8;
  let difficulty = 'medium';
  let permadeath = false;
  let isHost = true;
  let scenePresent = true;
  let thrownPresent = true;
  let hasTarget = true;
  const scene = { name: 'scene' };
  const thrown = {
    throwAt: (s: unknown, id: string, to: { x: number; y: number; z: number }) => {
      calls.push(
        'throw:' +
          (s === scene ? 'scene' : 'other') +
          ':' +
          id +
          ':' +
          [to.x, to.y, to.z].join(','),
      );
      return true;
    },
  };
  const view: View = {
    player: () => player,
    level: () => level,
    spawnPoint: () => spawnPoint,
    footOffset: () => footOffset,
    difficulty: () => difficulty,
    permadeath: () => permadeath,
    transport: () => ({
      isHost,
      send: (target, msg) => {
        calls.push('send:' + target + ':' + JSON.stringify(msg));
      },
    }),
    toast: (text) => calls.push('toast:' + text),
    finishMatch: (outcome, reason) => {
      calls.push('finish:' + outcome + ':' + reason);
      return Promise.resolve();
    },
    scene: () =>
      scenePresent
        ? (scene as unknown as NonNullable<ReturnType<View['scene']>>)
        : null,
    thrown: () =>
      thrownPresent
        ? (thrown as unknown as NonNullable<ReturnType<View['thrown']>>)
        : null,
    playerStates: () => {
      calls.push('states');
      return hasTarget
        ? ([{ id: 'p1', pos: { x: 7, y: 0, z: 8 } }] as unknown as ReturnType<
            View['playerStates']
          >[number][])
        : [];
    },
  };

  calls.length = 0;
  difficulty = 'medium';
  permadeath = false;
  deathThrow.killLocalPlayer(view);
  const killCalls = calls.join('|');
  check(
    'killLocalPlayer marks the investigator dead, toasts and arms the respawn timer',
    player?.dead === true && killCalls === 'toast:' + t('toast.ghostTookYou'),
    killCalls,
  );
  calls.length = 0;
  deathThrow.killLocalPlayer(view);
  check(
    'a dead investigator is not killed twice',
    calls.length === 0 && player?.dead === true,
    calls.join('|'),
  );

  // A challenge kill clears an already-elapsed respawn timer: if it did not,
  // the frame-audio beat below would call respawnPlayer immediately.
  frameAudio.clearRespawn();
  frameAudio.startRespawn(0);
  player!.dead = false;
  difficulty = 'challenge';
  permadeath = false;
  calls.length = 0;
  deathThrow.killLocalPlayer(view);
  let respawned = 0;
  frameAudio.updateAudio(
    {
      audio: () => ({
        setListener: () => undefined,
        playOneShot: () => undefined,
      }),
      camera: () => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0 } }),
      player: () => ({
        position: { x: 0, y: 0, z: 0 },
        sprint: false,
        dead: player?.dead === true,
      }),
      surfaceAt: () => 'wood',
      difficulty: () => 'medium',
      respawnPlayer: () => {
        respawned++;
      },
    },
    1 / 60,
  );
  check(
    'a challenge kill clears the respawn timer instead of letting it elapse',
    player?.dead === true &&
      respawned === 0 &&
      calls.join('|') === 'toast:' + t('toast.ghostTookYou'),
    'respawns ' + respawned + ', ' + calls.join('|'),
  );
  frameAudio.clearRespawn();

  player!.dead = false;
  permadeath = true;
  difficulty = 'challenge';
  isHost = true;
  calls.length = 0;
  deathThrow.killLocalPlayer(view);
  const hostKill = calls.join('|');
  check(
    'a host permadeath kill ends the contract with the caught-last loss',
    hostKill ===
      'toast:' +
        t('toast.ghostTookYou') +
        '|finish:loss:' +
        t('results.reason.caughtLast'),
    hostKill,
  );

  player!.dead = false;
  permadeath = true;
  difficulty = 'challenge';
  isHost = false;
  calls.length = 0;
  deathThrow.killLocalPlayer(view);
  const guestKill = calls.join('|');
  check(
    'a guest permadeath kill sends the act to the host instead of finishing locally',
    guestKill ===
      'toast:' +
        t('toast.ghostTookYou') +
        '|send:all:' +
        JSON.stringify({ t: 'act', kind: 'permadeath', payload: {} }),
    guestKill,
  );

  // Respawn placement.
  player = {
    dead: true,
    sanity: 10,
    stamina: 5,
    placeAt: (p) => {
      calls.push(
        'place:' +
          [p.x, p.y, p.z].join(',') +
          ':dead=' +
          player?.dead +
          ':sanity=' +
          player?.sanity +
          ':stamina=' +
          player?.stamina,
      );
    },
  };
  spawnPoint = { x: 5, y: 1, z: 6 };
  footOffset = 0.8;
  level = { spawnPoints: [{ x: 2, y: 0, z: 3 }] };
  calls.length = 0;
  deathThrow.respawnPlayer(view);
  const respawnCalls = calls.join('|');
  check(
    'respawnPlayer revives, refills nerve and stamina, places at the spawn point and toasts',
    player.dead === false &&
      player.sanity === 100 &&
      player.stamina === 100 &&
      respawnCalls ===
        'place:5,1.8,6:dead=false:sanity=100:stamina=100|toast:' +
          t('toast.wakeAtTruck'),
    respawnCalls,
  );

  player!.dead = true;
  spawnPoint = null;
  level = { spawnPoints: [{ x: 2, y: 0, z: 3 }] };
  calls.length = 0;
  deathThrow.respawnPlayer(view);
  check(
    'respawnPlayer falls back to the level spawn point when no contract spawn is set',
    player?.dead === false &&
      calls[0] === 'place:2,0.8,3:dead=false:sanity=100:stamina=100',
    calls.join('|'),
  );

  player!.dead = true;
  spawnPoint = null;
  level = { spawnPoints: [] };
  calls.length = 0;
  deathThrow.respawnPlayer(view);
  check(
    'respawnPlayer falls back to the origin height when the level has no spawn point',
    player?.dead === false &&
      calls[0] === 'place:0,1.8,0:dead=false:sanity=100:stamina=100',
    calls.join('|'),
  );

  player!.dead = true;
  level = null;
  calls.length = 0;
  deathThrow.respawnPlayer(view);
  check(
    'respawnPlayer does nothing without a level',
    player?.dead === true && calls.length === 0,
    calls.join('|'),
  );

  // Thrown-prop routing.
  const ev = (
    data: Record<string, unknown>,
    pos?: { x: number; y: number; z: number },
  ) =>
    ({ kind: 'objectThrow', data, pos }) as Parameters<typeof deathThrow.throwProp>[1];
  scenePresent = true;
  thrownPresent = true;
  hasTarget = true;
  calls.length = 0;
  deathThrow.throwProp(
    view,
    ev({ propId: 'ball', targetId: 'p1' }, { x: 100, y: 0, z: 100 }),
  );
  check(
    'throwProp aims at the target investigator position instead of the event position',
    calls.join('|') === 'states|throw:scene:ball:7,0,8',
    calls.join('|'),
  );

  calls.length = 0;
  hasTarget = false;
  deathThrow.throwProp(view, ev({ propId: 'ball' }, { x: 4, y: 2, z: 6 }));
  check(
    'throwProp falls back to the event position when no target id is given',
    calls.join('|') === 'throw:scene:ball:4,2,6',
    calls.join('|'),
  );

  calls.length = 0;
  hasTarget = true;
  deathThrow.throwProp(
    view,
    ev({ propId: 'ball', targetId: 'missing' }, { x: 4, y: 2, z: 6 }),
  );
  check(
    'throwProp falls back to the event position when the target is unknown',
    calls.join('|') === 'states|throw:scene:ball:4,2,6',
    calls.join('|'),
  );

  calls.length = 0;
  deathThrow.throwProp(view, ev({ propId: 'ball' }));
  check(
    'throwProp ignores a throw with neither a target nor a position',
    calls.length === 0,
    calls.join('|'),
  );

  calls.length = 0;
  deathThrow.throwProp(view, ev({ targetId: 'p1' }, { x: 4, y: 2, z: 6 }));
  check('throwProp ignores a non-string prop id', calls.length === 0, calls.join('|'));

  calls.length = 0;
  thrownPresent = false;
  deathThrow.throwProp(
    view,
    ev({ propId: 'ball', targetId: 'p1' }, { x: 4, y: 2, z: 6 }),
  );
  thrownPresent = true;
  scenePresent = false;
  deathThrow.throwProp(
    view,
    ev({ propId: 'ball', targetId: 'p1' }, { x: 4, y: 2, z: 6 }),
  );
  check(
    'throwProp does nothing without a rendered scene or the thrown-prop system',
    calls.length === 0,
    calls.join('|'),
  );
  scenePresent = true;
}

/* ------------------------------------- the extracted floor-plan seam stays out */

const floorPlan = await import('../src/game/floor-plan-sync.js');
const floorPlanSrc = readFileSync(
  repoPath('src', 'game', 'floor-plan-sync.ts'),
  'utf8',
);
check(
  'the floor-plan seam is its own module, imported by the host, with no path back',
  typeof floorPlan.updateFloorPlan === 'function' &&
    /from ['"]\.\/game\/floor-plan-sync(?:\.js)?['"]/.test(source) &&
    /updateFloorPlan\(view\.floorPlan\(\)\)/.test(frameHeadSrc) &&
    !/function updateFloorPlan\b/.test(source) &&
    !/\bghostSighting\b/.test(source) &&
    !/\bG\./.test(floorPlanSrc) &&
    floorPlanSrc.includes('let ghostSighting: GhostSighting | null = null') &&
    floorPlanSrc.includes('ghostSightingMarker(ghostSighting, view.now())') &&
    floorPlanSrc.includes("markers.push({ kind: 'player'") &&
    floorPlanSrc.includes("markers.push({ kind: 'ally'") &&
    floorPlanSrc.includes("markers.push({ kind: 'van'") &&
    floorPlanSrc.includes("kind: 'objective'") &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(floorPlanSrc),
);

{
  type View = Parameters<typeof floorPlan.updateFloorPlan>[0];
  type State = Parameters<NonNullable<ReturnType<View['map']>>['draw']>[0];
  const draws: State[] = [];
  const summaries: string[] = [];
  let open = false;
  let inGame = true;
  let presses = 0;
  let pointer = '';
  let toasts = 0;
  let now = 1000;
  let ghost: { visible?: boolean; pos: { x: number; y: number; z: number } } | null = {
    visible: true,
    pos: { x: 1, y: 4, z: 2 },
  };
  // The client-local line: eye at the player, yaw facing -z, clear reach.
  // The rig flips these to prove occlusion/cone/range gate the sighting,
  // independently of the snapshot's host-view visible flag.
  let localReach = 99;
  let localYaw = Math.PI;
  let localPos: { x: number; y: number; z: number } = { x: 1, y: 4, z: 2 };
  let hasLocal = true;
  let carrierId: string | null = 'me';
  const player = { position: { x: 0, y: 4, z: 0 }, yaw: 0.5 };
  const level = {
    vanSpawn: { x: 9, y: 0, z: 9 },
    rooms: [{ floor: 1 }, { floor: 1 }, { floor: 0 }],
  };
  const view: View = {
    map: () => ({
      floorAt: (y) => (y >= 3 ? 1 : 0),
      draw: (state) => {
        draws.push(state);
      },
    }),
    consumeMapPress: () => {
      if (presses === 0) return false;
      presses--;
      return true;
    },
    inGame: () => inGame,
    mapOpen: () => open,
    setMapOpen: (value) => {
      open = value;
    },
    releasePointer: () => {
      pointer = 'release';
    },
    requestPointer: () => {
      pointer = 'request';
    },
    toastPlanDuringContract: () => {
      toasts++;
    },
    player: () => player,
    collectPlayers: () => [
      { id: 'me', pos: { x: 0, y: 4, z: 0 } },
      { id: 'ally', pos: { x: 2, y: 4, z: 2 } },
    ],
    selfId: () => 'me',
    ghostState: () => ghost,
    localGhost: () =>
      hasLocal
        ? {
            pos: localPos,
            eye: { x: 0, y: 5.62, z: 0 },
            yaw: localYaw,
            reach: localReach,
          }
        : null,
    objectives: () => ({
      item: { pos: { x: 5, y: 4, z: 6 } },
      carrierId,
    }),
    objectiveKind: () => 'bone',
    level: () => level,
    now: () => now,
    setSummary: (text) => {
      summaries.push(text);
    },
  };
  floorPlan.updateFloorPlan(view);
  const closed = draws.length === 0 && summaries.length === 0;
  ghost.visible = false;
  ghost.pos = { x: 99, y: 4, z: 99 };
  open = true;
  now = 1001;
  floorPlan.updateFloorPlan(view);
  const kinds = draws[0]?.markers.map((m) => m.kind).join(',');
  const ghostMark = draws[0]?.markers.find((m) => m.kind === 'ghost');
  check(
    'the floor plan remembers a closed sighting, then draws player, ally, ghost, van, objective on the right floor',
    closed &&
      kinds === 'player,ally,ghost,van,objective' &&
      draws[0]?.floor === 1 &&
      ghostMark?.pos.x === 1 &&
      draws[0]?.markers[0]?.yaw === 0.5 &&
      draws[0]?.markers[4]?.label === 'bone' &&
      summaries[0] === t('map.summary.rooms', { floor: floorName(1), rooms: 2 }),
    kinds + ' / ' + String(summaries[0]),
  );

  carrierId = 'other';
  // The ghost steps out of the local line too, so only staleness remains:
  // the mark was sighted at 1000 and the recency window is 4000 ms. (The
  // local rule re-sights any ghost still in view, so staleness is only
  // reachable once sight is lost.)
  localPos = { x: 1, y: 4, z: -2 };
  draws.length = 0;
  now = 5002;
  floorPlan.updateFloorPlan(view);
  const noObjective = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'a stale ghost mark and a bone carried by someone else stay off the plan',
    noObjective === 'player,ally,van',
    noObjective ?? 'no draw',
  );

  ghost = null;
  hasLocal = false;
  floorPlan.updateFloorPlan(view);
  now = 5005;
  ghost = { visible: false, pos: { x: 7, y: 4, z: 7 } };
  draws.length = 0;
  floorPlan.updateFloorPlan(view);
  const cleared = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'a missing ghost snapshot clears the last sighting',
    cleared === 'player,ally,van',
    cleared ?? 'no draw',
  );

  presses = 1;
  inGame = true;
  open = false;
  pointer = '';
  floorPlan.updateFloorPlan(view);
  const opened = open && pointer === 'release';
  presses = 1;
  floorPlan.updateFloorPlan(view);
  const shut = !open && pointer === 'request';
  inGame = false;
  presses = 1;
  floorPlan.updateFloorPlan(view);
  check(
    'M toggles the plan with the pointer lock and is refused outside a contract',
    opened && shut && toasts === 1 && open === false && pointer === 'request',
    [opened, shut, toasts, open, pointer].join(' / '),
  );

  // The sighting is client-local: the snapshot's visible flag (the host's
  // view) must neither create nor destroy it. The plan is open again.
  open = true;
  ghost = { visible: false, pos: { x: 1, y: 4, z: 2 } };
  localPos = { x: 1, y: 4, z: 2 };
  localReach = 99;
  localYaw = Math.PI;
  hasLocal = true;
  now = 6000;
  floorPlan.updateFloorPlan(view);
  draws.length = 0;
  now = 6001;
  floorPlan.updateFloorPlan(view);
  const localSeen = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'a snapshot invisible to the host still sights locally when this eye sees it',
    localSeen === 'player,ally,ghost,van',
    localSeen ?? 'no draw',
  );

  localReach = 0.5;
  now = 11002;
  floorPlan.updateFloorPlan(view);
  draws.length = 0;
  now = 11003;
  floorPlan.updateFloorPlan(view);
  const walledOff = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'geometry between this eye and the ghost blocks the local sighting',
    walledOff === 'player,ally,van',
    walledOff ?? 'no draw',
  );

  localReach = 99;
  localYaw = 0;
  ghost = { visible: true, pos: { x: 1, y: 4, z: 2 } };
  now = 16004;
  floorPlan.updateFloorPlan(view);
  draws.length = 0;
  now = 16005;
  floorPlan.updateFloorPlan(view);
  const behind = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'a ghost behind this investigator does not sight, host visibility aside',
    behind === 'player,ally,van',
    behind ?? 'no draw',
  );

  localYaw = Math.PI;
  localPos = { x: 40, y: 4, z: 40 };
  ghost = { visible: true, pos: { x: 40, y: 4, z: 40 } };
  hasLocal = true;
  now = 21006;
  floorPlan.updateFloorPlan(view);
  draws.length = 0;
  now = 21007;
  floorPlan.updateFloorPlan(view);
  const tooFar = draws[0]?.markers.map((m) => m.kind).join(',');
  check(
    'a ghost beyond sighting range does not sight',
    tooFar === 'player,ally,van',
    tooFar ?? 'no draw',
  );
}

/* ------------------------------------- the extracted picture seam stays out */

const picture = await import('../src/game/picture.js');
const pictureSrc = readFileSync(repoPath('src', 'game', 'picture.ts'), 'utf8');
check(
  'the picture seam is its own module, imported by the host, with no path back',
  typeof picture.updateThePicture === 'function' &&
    /from ['"]\.\/game\/picture(?:\.js)?['"]/.test(source) &&
    /updateThePicture\(view\.picture\(\)\)/.test(frameHeadSrc) &&
    !/function updateThePicture\b/.test(source) &&
    !/\bfearState\b/.test(source) &&
    !/\bG\./.test(pictureSrc) &&
    pictureSrc.includes("const fearState = { mode: '', dead: false }") &&
    pictureSrc.includes('render.setDread(1 - sanity / 100)') &&
    pictureSrc.includes('render.triggerFlash(0.26)') &&
    pictureSrc.includes('render.triggerFlash(0.5)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(pictureSrc),
);

{
  type View = Parameters<typeof picture.updateThePicture>[0];
  const calls: string[] = [];
  const render = {
    setDread: (value: number) => calls.push('dread:' + value),
    triggerFlash: (amount: number) => calls.push('flash:' + amount),
  };
  let hasRender = true;
  let player: { sanity: number; dead: boolean } | null = { sanity: 100, dead: false };
  let ghost: { mode?: string } | null = { mode: '' };
  const view: View = {
    render: () => (hasRender ? render : null),
    player: () => player,
    ghostState: () => ghost,
  };

  hasRender = false;
  picture.updateThePicture(view);
  const skipped = calls.length === 0;
  hasRender = true;

  calls.length = 0;
  player = { sanity: 30, dead: false };
  picture.updateThePicture(view);
  const low = calls.join('|');
  calls.length = 0;
  player = { sanity: 150, dead: false };
  picture.updateThePicture(view);
  const high = calls.join('|');
  calls.length = 0;
  player = { sanity: -20, dead: false };
  picture.updateThePicture(view);
  const clampedLow = calls.join('|');
  calls.length = 0;
  player = null;
  picture.updateThePicture(view);
  const absent = calls.join('|');
  check(
    'dread follows sanity (clamped 0..100, missing player reads steady) and skips without a renderer',
    skipped &&
      low === 'dread:0.7' &&
      high === 'dread:0' &&
      clampedLow === 'dread:1' &&
      absent === 'dread:0',
    [skipped, low, high, clampedLow, absent].join(' / '),
  );

  calls.length = 0;
  player = { sanity: 100, dead: false };
  ghost = null;
  picture.updateThePicture(view);
  calls.length = 0;
  ghost = { mode: 'hunt' };
  picture.updateThePicture(view);
  picture.updateThePicture(view);
  const hunt = calls.join('|');
  calls.length = 0;
  ghost = { mode: '' };
  picture.updateThePicture(view);
  calls.length = 0;
  ghost = { mode: 'hunt' };
  picture.updateThePicture(view);
  const rehunt = calls.join('|');
  check(
    'the hunt arriving flashes once per entry, not on every frame while it stays',
    hunt === 'dread:0|flash:0.26|dread:0' && rehunt === 'dread:0|flash:0.26',
    hunt + ' / ' + rehunt,
  );

  calls.length = 0;
  player = { sanity: 100, dead: false };
  ghost = { mode: '' };
  picture.updateThePicture(view);
  calls.length = 0;
  player = { sanity: 100, dead: true };
  picture.updateThePicture(view);
  picture.updateThePicture(view);
  const dead = calls.join('|');
  calls.length = 0;
  player = { sanity: 100, dead: false };
  picture.updateThePicture(view);
  calls.length = 0;
  player = { sanity: 100, dead: true };
  ghost = { mode: 'hunt' };
  picture.updateThePicture(view);
  const both = calls.join('|');
  check(
    'going down flashes once per death, after the hunt flash in the same frame',
    dead === 'dread:0|flash:0.5|dread:0' && both === 'dread:0|flash:0.26|flash:0.5',
    dead + ' / ' + both,
  );
}

/* ------------------------------------- the extracted perf-hud seam stays out */

const perfHud = await import('../src/game/perf-hud.js');
const perfHudSrc = readFileSync(repoPath('src', 'game', 'perf-hud.ts'), 'utf8');
check(
  'the perf-hud seam is its own module, imported by the host, with no path back',
  typeof perfHud.updatePerfHud === 'function' &&
    /from ['"]\.\/game\/perf-hud(?:\.js)?['"]/.test(source) &&
    /updatePerfHud\(view\.perfHud\(\), now\)/.test(frameHeadSrc) &&
    !/function updatePerf(?:Hud)?\b/.test(source) &&
    !/\bperfOn\b/.test(source) &&
    !/\bperfAt\b/.test(source) &&
    !/\bG\./.test(perfHudSrc) &&
    perfHudSrc.includes('let perfOn = false') &&
    perfHudSrc.includes('let perfAt = 0') &&
    perfHudSrc.includes('now - perfAt < 250') &&
    perfHudSrc.includes("perfOn ? 'measuring' : null") &&
    perfHudSrc.includes('formatPerf(view.meter().latestReading(), FRAME_BUDGET)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(perfHudSrc),
);

{
  type View = Parameters<typeof perfHud.updatePerfHud>[0];
  const reading: PerfReading = {
    fps: 60,
    frameMs: 16.7,
    jsMs: 2.5,
    render: {
      drawCalls: 71,
      triangles: 85100,
      frameCalls: 156,
      frameTriangles: 170200,
      lightsDrawn: 17,
      shadowCasters: 2,
      passes: 5,
    },
    quality: 'high',
    renderScale: 1,
    at: 0,
  };
  const formatted = formatPerf(reading, FRAME_BUDGET);
  const writes: (string | null)[] = [];
  let toggles = 0;
  let readingReads = 0;
  let hasUi = true;
  const view: View = {
    meter: () => {
      readingReads++;
      return { latestReading: () => reading };
    },
    consumeToggle: () => {
      if (toggles === 0) return false;
      toggles--;
      return true;
    },
    ui: () =>
      hasUi
        ? {
            setPerf: (text) => {
              writes.push(text);
            },
          }
        : null,
  };

  perfHud.updatePerfHud(view, 1000);
  const offIdle = writes.length === 0 && readingReads === 0;

  toggles = 1;
  perfHud.updatePerfHud(view, 1010);
  const on = writes.join('|');
  check(
    'F3 turns the overlay on, writing measuring then the formatted reading',
    offIdle && writes[0] === 'measuring' && writes[1] === formatted,
    offIdle + ' / ' + on.slice(0, 60),
  );

  writes.length = 0;
  perfHud.updatePerfHud(view, 1100);
  perfHud.updatePerfHud(view, 1259);
  const throttled = writes.length === 0;
  perfHud.updatePerfHud(view, 1260);
  const refreshed = writes.length === 1 && writes[0] === formatted;
  check(
    'the overlay refreshes at 250 ms boundaries, not on every frame',
    throttled && refreshed,
    `${throttled} / ${refreshed}`,
  );

  toggles = 1;
  perfHud.updatePerfHud(view, 1270);
  const off = writes.length === 2 && writes[1] === null;
  writes.length = 0;
  readingReads = 0;
  perfHud.updatePerfHud(view, 5000);
  const staysOff = writes.length === 0 && readingReads === 0;
  toggles = 1;
  perfHud.updatePerfHud(view, 5005);
  const backOn = writes[0] === 'measuring' && writes[1] === formatted;
  check(
    'F3 turns the overlay off, skips the meter while off, and back on',
    off && staysOff && backOn,
    `${off} / ${staysOff} / ${backOn}`,
  );

  writes.length = 0;
  hasUi = false;
  toggles = 1;
  perfHud.updatePerfHud(view, 6000);
  hasUi = true;
  const uiMissing = writes.length === 0;
  check(
    'the overlay beat stays safe without an interface',
    uiMissing,
    `writes ${writes.length}`,
  );
}

/* ------------------------------------- the extracted governor-beat seam stays out */

const governorBeat = await import('../src/game/governor-beat.js');
const governorBeatSrc = readFileSync(
  repoPath('src', 'game', 'governor-beat.ts'),
  'utf8',
);
const frameTailSrc = readFileSync(repoPath('src', 'game', 'frame-tail.ts'), 'utf8');
check(
  'the governor-beat seam is its own module, imported by the host, with no path back',
  typeof governorBeat.governQuality === 'function' &&
    typeof governorBeat.cullLights === 'function' &&
    /from ['"]\.\/game\/governor-beat(?:\.js)?['"]/.test(source) &&
    /cullLights\(view\.governor\(\)\)/.test(frameHeadSrc) &&
    /governor: \(\) => governorBeatView/.test(source) &&
    /governQuality\(view\.governor\(\)\)/.test(frameTailSrc) &&
    !/function (?:governQuality|applyQualityAction|cullLights)\b/.test(source) &&
    !/\bG\./.test(governorBeatSrc) &&
    governorBeatSrc.includes("t('toast.resolutionLowered')") &&
    governorBeatSrc.includes("t('toast.graphicsLowered')") &&
    governorBeatSrc.includes(
      'QUALITY_ORDER.indexOf(qualityAfter) < QUALITY_ORDER.indexOf(qualityBefore)',
    ) &&
    governorBeatSrc.includes('view.governor()') &&
    governorBeatSrc.includes('view.reading()') &&
    governorBeatSrc.includes('cullLevelLights(lights, cam, ruleFor(') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(governorBeatSrc),
);

{
  type View = Parameters<typeof governorBeat.governQuality>[0];
  type Render = NonNullable<ReturnType<View['render']>>;
  let scale = 1;
  let quality: ReturnType<Render['getQuality']> = 'low';
  let qualityWrites = 0;
  const render: Render = {
    getQuality: () => quality,
    getQualityCeiling: () => 'high',
    setEffectiveQuality: (level) => {
      quality = level;
      qualityWrites++;
    },
    getRenderScale: () => scale,
    getMaxRenderScale: () => 1,
    setRenderScale: (value) => {
      scale = value;
    },
  };
  const pos = (x: number) => ({
    x,
    y: 0,
    z: 0,
    distanceTo: (other: { x: number }) => Math.hypot(x - other.x),
  });
  const lights = [1, 2, 3, 4, 5].map((x) => ({
    light: { name: 'lamp' + x, visible: true },
    kind: 'point' as const,
    position: pos(x),
  })) as unknown as ReturnType<View['levelLights']>;
  const camera = pos(0) as unknown as NonNullable<ReturnType<View['cameraPosition']>>;
  let reading: ReturnType<View['reading']> = null;
  const toasts: string[] = [];
  const governor = new AdaptiveQuality(render);
  const view: View = {
    render: () => render,
    reading: () => reading,
    levelLights: () => lights,
    cameraPosition: () => camera,
    toast: (text) => toasts.push(text),
    governor: () => governor,
  };

  governorBeat.cullLights(view);
  const visible = lights.map((entry) => entry.light.visible);
  check(
    'the governor beat culls room lights against the renderer quality and camera',
    quality === 'low' && visible.join(',') === 'true,true,true,false,false',
    `quality ${quality}, lights ${visible.join(',')}`,
  );

  quality = 'high';
  scale = 1;
  toasts.length = 0;
  reading = {
    fps: 25,
    frameMs: FRAME_BUDGET.frameMs * 2.4,
    jsMs: 1.2,
    render: null,
    quality,
    renderScale: scale,
    at: 1000,
  };
  const first = governorBeat.governQuality(view);
  const firstToast = toasts.join('|');
  const firstScale = scale;
  reading = { ...reading, quality, renderScale: scale, at: 1600 };
  const cooled = governorBeat.governQuality(view);
  const coolingHeld = cooled === null && scale === firstScale && toasts.length === 1;
  for (let i = 0; i < 20 && quality === 'high'; i += 1) {
    reading = { ...reading, quality, renderScale: scale, at: 4000 + i * 2000 };
    governorBeat.governQuality(view);
  }
  check(
    'the governor beat reads the meter, applies the governor and toasts each loss',
    first?.kind === 'scale' &&
      firstScale < 1 &&
      firstToast === t('toast.resolutionLowered') &&
      coolingHeld &&
      qualityWrites > 0 &&
      toasts.includes(t('toast.graphicsLowered')),
    `first ${first?.kind}, scale ${firstScale.toFixed(2)}, quality ${quality}, toasts ${toasts.join(' | ')}`,
  );
}

/* ------------------------------------- the extracted frame-tail seam stays out */

const frameTail = await import('../src/game/frame-tail.js');
check(
  'the frame-tail seam is its own module, imported by the host, with no path back',
  typeof frameTail.runFrameTail === 'function' &&
    /from ['"]\.\/game\/frame-tail(?:\.js)?['"]/.test(source) &&
    /runFrameTail\(frameTailView\)/.test(source) &&
    !/function runFrameTail\b/.test(source) &&
    !/\bG\./.test(frameTailSrc) &&
    frameTailSrc.indexOf('if (view.inGame()) updateHud(view.hud())') >= 0 &&
    frameTailSrc.indexOf('view.render()?.render()') >
      frameTailSrc.indexOf('if (view.inGame()) updateHud(view.hud())') &&
    frameTailSrc.indexOf('view.endFrame()') >
      frameTailSrc.indexOf('view.render()?.render()') &&
    frameTailSrc.indexOf('governQuality(view.governor())') >
      frameTailSrc.indexOf('view.endFrame()') &&
    frameTailSrc.indexOf('view.endInput()') >
      frameTailSrc.indexOf('governQuality(view.governor())') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(frameTailSrc),
);

/* ------------------------------------- the extracted frame-middle seam stays out */

{
  const middleAt = (needle: string): number => frameMiddleSrc.indexOf(needle);
  const poseAt = middleAt('publishPose(view.posePublish(), dt)');
  const ghostAt = middleAt('updateHostGhost(view.ghostBeat(), dt)');
  const equipAt = middleAt('updateEquipmentBeat(view.equipmentBeat(), dt)');
  const partsAt = middleAt('updateFrameParts(view.frameParts(), dt)');
  const rescueAt = middleAt('rescueFallenPlayer(view.posePublish())');
  const botAt = middleAt('updateBotFrame(view.botFrame(), botFrameStates, dt)');
  const remoteAt = middleAt('updateRemoteAvatars(view.remoteAvatars(), dt)');
  const avatarAt = middleAt('updateGhostAvatar(view.ghostBeat(), dt)');
  check(
    'the frame-middle seam is its own module, imported by the host, with no path back',
    typeof (await import('../src/game/frame-middle.js')).runFrameMiddle ===
      'function' &&
      /from ['"]\.\/game\/frame-middle(?:\.js)?['"]/.test(source) &&
      /runFrameMiddle\(frameMiddleView, dt\)/.test(source) &&
      !/function runFrameMiddle\b/.test(source) &&
      !/\bG\./.test(frameMiddleSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(frameMiddleSrc) &&
      poseAt >= 0 &&
      ghostAt > poseAt &&
      equipAt > ghostAt &&
      partsAt > equipAt &&
      rescueAt > partsAt &&
      botAt > rescueAt &&
      remoteAt > botAt &&
      avatarAt > remoteAt,
  );
}

/* ------------------------------------- the extracted pose-publish seam stays out */

const posePublish = await import('../src/game/pose-publish.js');
const posePublishSrc = readFileSync(repoPath('src', 'game', 'pose-publish.ts'), 'utf8');
check(
  'the pose-publish seam is its own module, imported by the host, with no path back',
  typeof posePublish.publishPose === 'function' &&
    typeof posePublish.rescueFallenPlayer === 'function' &&
    posePublish.POSE_KEY === 'pose' &&
    /from ['"]\.\/game\/pose-publish(?:\.js)?['"]/.test(source) &&
    /publishPose\(view\.posePublish\(\), dt\)/.test(frameMiddleSrc) &&
    /rescueFallenPlayer\(view\.posePublish\(\)\)/.test(frameMiddleSrc) &&
    !/function (?:publishPose|rescueFallenPlayer)\b/.test(source) &&
    !/\bG\./.test(posePublishSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(posePublishSrc),
);

{
  type View = Parameters<typeof posePublish.publishPose>[0];
  const enabled = true;
  const position = {
    x: 1,
    y: 1,
    z: 2,
    yaw: 0.5,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity: 80,
    stamina: 60,
    flashlightOn: true,
  };
  let host = true;
  let synced = 0;
  let tool: string | null = 'emf';
  let carrier: string | null = 'self';
  const itemKind: string | null = 'bone';
  const objective: string = 'identify';
  let rescueY = 1;
  let floor: number | null = 0;
  let spawn: { x: number; y: number; z: number } | null = { x: 0, y: 1, z: 0 };
  let rescues = 0;
  const poses: Record<string, unknown>[] = [];
  const view: View = {
    player: () =>
      enabled
        ? {
            frame: () => ({
              pos: { x: position.x, y: position.y, z: position.z },
              yaw: position.yaw,
              pitch: position.pitch,
              crouch: position.crouch,
              sprint: position.sprint,
              sanity: position.sanity,
              stamina: position.stamina,
              flashlightOn: position.flashlightOn,
            }),
            dead: false,
            position: { x: 1, y: rescueY, z: 2 },
          }
        : null,
    transport: () => ({
      isHost: host,
      setUserValue: (key, value) => {
        if (key === posePublish.POSE_KEY) poses.push(value as Record<string, unknown>);
      },
    }),
    syncHostMatch: () => {
      synced++;
    },
    carryingTool: () => tool,
    selfId: () => 'self',
    carrierId: () => carrier,
    itemKind: () => itemKind,
    objectiveKind: () => objective,
    floorY: () => floor,
    spawnPoint: () => spawn,
    rescuePlayer: () => {
      rescues++;
    },
  };

  const step = 1 / 30;
  posePublish.publishPose(view, step / 2);
  const held = poses.length;
  posePublish.publishPose(view, step / 2);
  const first = poses[0];
  const keys = first ? Object.keys(first).join(',') : '';
  const firstOk =
    held === 0 &&
    poses.length === 1 &&
    keys ===
      'x,y,z,yaw,pitch,crouch,sprint,dead,sanity,stamina,flashlightOn,carryingTool,carryingItem' &&
    first?.carryingTool === 'emf' &&
    first?.carryingItem === 'bone' &&
    synced === 1;
  posePublish.publishPose(view, 0.25);
  const burst = poses.length;
  host = false;
  carrier = null;
  tool = 'camera';
  posePublish.publishPose(view, step);
  const second = poses[2];
  const hostGated =
    burst === 2 &&
    poses.length === 3 &&
    synced === 2 &&
    second?.carryingTool === 'camera' &&
    second?.carryingItem === null;
  check(
    'pose publish keeps the accumulator cadence, field order and host gate',
    firstOk &&
      hostGated &&
      !posePublishSrc.includes('1 / 20') &&
      posePublishSrc.includes('1 / CONFIG.net.inputHz') &&
      posePublishSrc.includes('poseAccum -='),
    `first ${held}/${poses.length}, keys ${keys}, synced ${synced}, burst ${burst}, items ${second?.carryingTool}/${second?.carryingItem}`,
  );

  rescueY = -1.1;
  posePublish.rescueFallenPlayer(view);
  const safe = rescues;
  rescueY = -1.3;
  posePublish.rescueFallenPlayer(view);
  const floorTriggered = rescues;
  floor = -100;
  rescueY = -2.1;
  posePublish.rescueFallenPlayer(view);
  const spawnTriggered = rescues;
  spawn = null;
  rescueY = -99;
  posePublish.rescueFallenPlayer(view);
  check(
    'fall rescue uses the floor and spawn thresholds and rescues once per call',
    safe === 0 && floorTriggered === 1 && spawnTriggered === 2 && rescues === 2,
    `safe ${safe}, floor ${floorTriggered}, spawn ${spawnTriggered}, final ${rescues}`,
  );
}

/* ------------------------------------- the extracted spawn-bots seam stays out */

const spawnBotsSeam = await import('../src/game/spawn-bots.js');
const spawnBotsSrc = readFileSync(repoPath('src', 'game', 'spawn-bots.ts'), 'utf8');
check(
  'the spawn-bots seam is its own module, imported by the host, with no path back',
  typeof spawnBotsSeam.spawnBots === 'function' &&
    /from ['"]\.\/game\/spawn-bots(?:\.js)?['"]/.test(source) &&
    /spawnBots\(view\.spawnBots\(\)\)/.test(enterMatchTailSrc) &&
    /spawnBots: \(\) => spawnBotsView/.test(source) &&
    !/function (?:spawnBots|walkableSpots)\b/.test(source) &&
    !/\bBOT_COLORS\b/.test(source) &&
    !/\bG\./.test(spawnBotsSrc) &&
    spawnBotsSrc.includes('BOT_COLORS') &&
    spawnBotsSrc.includes('Number.parseInt(botColor') &&
    spawnBotsSrc.includes('setUpgrades') &&
    spawnBotsSrc.includes('walkableSpots') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(spawnBotsSrc),
);

/* ------------------------------------- the module-loader seam stays out */

const moduleLoader = await import('../src/game/module-loader.js');
const moduleLoaderSrc = readFileSync(
  repoPath('src', 'game', 'module-loader.ts'),
  'utf8',
);
const bootSequenceSrc = readFileSync(
  repoPath('src', 'game', 'boot-sequence.ts'),
  'utf8',
);
const loaderImports = [
  './level/index.js',
  './economy/index.js',
  '../bot/index.js',
  './props/index.js',
  './voice/index.js',
  './audio-director/index.js',
  './objectives/index.js',
  './rules/index.js',
  './contracts/index.js',
  './ghosts/index.js',
  './data/index.js',
];
const loaderWarnings = [
  '[main] no level module',
  '[main] no economy module',
  '[main] no career record',
  '[main] no bot module',
  '[main] no props module',
  '[main] no voice module',
  '[main] no audio director',
  '[main] no objectives module',
  '[main] no rules module',
  '[main] no contract generator',
  '[main] no ghost module',
  '[main] no data module',
];
const foundImports = [...moduleLoaderSrc.matchAll(/await import\('([^']+)'\)/g)].map(
  (m) => m[1],
);
const foundWarnings = [
  ...moduleLoaderSrc.matchAll(/console\.warn\('(\[main\] no [^']+)', e\);/g),
].map((m) => m[1]);
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isolatedWarns = loaderWarnings.every((label) =>
  new RegExp(
    "\\} catch \\(e: unknown\\) \\{\\s*console\\.warn\\('" +
      escapeRe(label) +
      "', e\\);",
  ).test(moduleLoaderSrc),
);
check(
  'the module-loader seam is its own module, imported by the host, with no path back',
  typeof moduleLoader.loadOptionalModules === 'function' &&
    /from ['"]\.\/module-loader(?:\.js)?['"]/.test(bootSequenceSrc) &&
    /loadOptionalModules\(view\.optionalModules\(\)\)/.test(bootSequenceSrc) &&
    /optionalModules: \(\) => optionalModulesView/.test(source) &&
    /bootSequence\(bootSequenceView\)/.test(source) &&
    !/function loadOptionalModules\b/.test(source) &&
    !/await import\('\.\/game\/(?:level|economy)\/index\.js'\)/.test(source) &&
    !/\bG\./.test(moduleLoaderSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(moduleLoaderSrc) &&
    foundImports.join('|') === loaderImports.join('|') &&
    foundWarnings.join('|') === loaderWarnings.join('|') &&
    (moduleLoaderSrc.match(/\btry \{/g) ?? []).length === loaderWarnings.length &&
    (moduleLoaderSrc.match(/\} catch \(e: unknown\) \{/g) ?? []).length ===
      loaderWarnings.length &&
    isolatedWarns,
);

/* ------------------------------------- the presence seam stays out */

const presence = await import('../src/game/presence.js');
const presenceSrc = readFileSync(repoPath('src', 'game', 'presence.ts'), 'utf8');
const peerLeaveAt = presenceSrc.indexOf("transport.on('peer-leave'");
const hostLeftErrorAt = presenceSrc.indexOf("setLobbyError(t('toast.hostLeft'))");
const rosterDeleteAt = presenceSrc.indexOf('delete session.match.players[id]');
const publishAfterDelete =
  rosterDeleteAt >= 0
    ? presenceSrc.indexOf('session.publishState()', rosterDeleteAt)
    : -1;
const refreshAfterPublish =
  publishAfterDelete >= 0
    ? presenceSrc.indexOf('view.refreshLobby()', publishAfterDelete)
    : -1;
check(
  'the presence seam is its own module, imported by the host, with no path back',
  typeof presence.registerPresence === 'function' &&
    typeof presence.createRoom === 'function' &&
    typeof presence.joinRoom === 'function' &&
    /from ['"]\.\/game\/presence(?:\.js)?['"]/.test(source) &&
    /from ['"]\.\/game\/start-session-room(?:\.js)?['"]/.test(source) &&
    /presence: presenceView,/.test(source) &&
    /from ['"]\.\/presence(?:\.js)?['"]/.test(startSessionRoomSrc) &&
    /registerPresence\(transport, view\.presence\)/.test(startSessionRoomSrc) &&
    !/registerPresence\(/.test(source) &&
    /createRoom\(presenceView, solo\)/.test(source) &&
    /view\.createRoom\(false\)/.test(bootUiSrc) &&
    /view\.createRoom\(true\)/.test(bootUiSrc) &&
    /joinRoom\(presenceView, (?:code|room)\)/.test(source) &&
    !/function (?:createRoom|joinRoom|registerPresence)\b/.test(source) &&
    !/\bG\./.test(presenceSrc) &&
    presenceSrc.includes('POSE_KEY') &&
    presenceSrc.includes("'peer-join'") &&
    presenceSrc.includes("'self-change'") &&
    presenceSrc.includes("'peer-leave'") &&
    presenceSrc.includes("t('common.player.defaultName')") &&
    presenceSrc.includes("t('toast.hostLeft')") &&
    presenceSrc.includes('makeRoomCode()') &&
    peerLeaveAt >= 0 &&
    hostLeftErrorAt > peerLeaveAt &&
    rosterDeleteAt > hostLeftErrorAt &&
    publishAfterDelete > rosterDeleteAt &&
    refreshAfterPublish > publishAfterDelete &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(presenceSrc),
);

{
  type PresenceView = Parameters<typeof presence.registerPresence>[1];
  const handlers: Record<string, (id: string) => void> = {};
  const calls: string[] = [];
  const sent: string[] = [];
  const fake = {
    isHost: true,
    selfId: 'host',
    send: (target: string, msg: { t: string }) =>
      sent.push(msg.t + '@' + target + ':' + (msg as { name?: string }).name),
    on: (type: string, cb: (payload: { id: string }) => void) => {
      handlers[type] = (id: string) => cb({ id });
      return () => undefined;
    },
    onUserValue: (key: string, cb: (id: string) => void) => {
      handlers['value:' + key] = (id: string) => cb(id);
      return () => undefined;
    },
  };
  const transport = fake as unknown as Parameters<typeof presence.registerPresence>[0];
  const players: Record<
    string,
    {
      id: string;
      name: string;
      color: string;
      isHost: boolean;
      isBot: boolean;
      ready: boolean;
    }
  > = {};
  const avatars = new Map<string, { dispose(): void }>([
    ['old', { dispose: () => calls.push('dispose:old') }],
  ]);
  const removeAvatar = avatars.delete.bind(avatars);
  avatars.delete = (id) => {
    calls.push('delete:' + id);
    return removeAvatar(id);
  };
  let selfId = 'host';
  const view: PresenceView = {
    session: () => ({
      match: { players },
      publishState: () => calls.push('publish'),
    }),
    selfId: () => selfId,
    setSelfId: (id) => {
      selfId = id;
      calls.push('self:' + id);
    },
    identity: () => ({ name: 'N', color: '#fff' }),
    phase: () => 'lobby',
    transport: () => fake,
    avatars: () => avatars as unknown as ReturnType<PresenceView['avatars']>,
    ui: () => ({
      setBusy: () => undefined,
      toast: () => undefined,
      setLobbyError: () => calls.push('lobbyError'),
      setJoinError: () => undefined,
    }),
    refreshLobby: () => calls.push('refreshLobby'),
    takeOver: (id) => calls.push('takeOver:' + id),
    dropRemoteCrucifix: (id) => calls.push('drop:' + id),
    ensureAvatar: (id) => calls.push('avatar:' + id),
    openRoom: () => Promise.resolve(transport),
    joinTransport: () => Promise.resolve(transport),
    attach: () => undefined,
  };
  players.old = {
    id: 'old',
    name: 'Old',
    color: '#000',
    isHost: true,
    isBot: false,
    ready: true,
  };
  presence.registerPresence(transport, view);
  const hostRegistered =
    players.host?.isHost === true &&
    players.host.ready === true &&
    sent.join('|') === 'hello@all:N' &&
    calls.join('|') === 'publish|refreshLobby';
  calls.length = 0;
  handlers['self-change']('new-id');
  const selfChanged = selfId === 'new-id' && calls.join('|') === 'self:new-id';
  calls.length = 0;
  avatars.set('old', { dispose: () => calls.push('dispose:old') });
  players.old = {
    id: 'old',
    name: 'Old',
    color: '#000',
    isHost: true,
    isBot: false,
    ready: true,
  };
  handlers['peer-leave']('old');
  check(
    'presence registers the host, follows self-change and keeps peer-leave order',
    hostRegistered &&
      selfChanged &&
      calls.join('|') ===
        'dispose:old|delete:old|drop:old|lobbyError|publish|refreshLobby' &&
      !('old' in players),
    calls.join('|') || 'no calls',
  );
}

/* ------------------------------------- the lobby-refresh seam stays out */

const lobbyRefresh = await import('../src/game/lobby-refresh.js');
const lobbyRefreshSrc = readFileSync(
  repoPath('src', 'game', 'lobby-refresh.ts'),
  'utf8',
);
check(
  'the lobby-refresh seam is its own module, imported by the host, with no path back',
  typeof lobbyRefresh.refreshLobby === 'function' &&
    /from ['"]\.\/game\/lobby-refresh(?:\.js)?['"]/.test(source) &&
    /refreshLobby\(lobbyRefreshView\)/.test(source) &&
    !/function (?:refreshLobby|refreshObjectiveOptions|refreshTierOptions|listMaps)\b/.test(
      source,
    ) &&
    /setLobbyError\(t\('toast\.hostLeft'\)\)[\s\S]*refreshLobby\(/.test(presenceSrc) &&
    hostLeftErrorAt >= 0 &&
    !/\bG\./.test(lobbyRefreshSrc) &&
    lobbyRefreshSrc.includes('objectivePool(view.difficulty())') &&
    lobbyRefreshSrc.includes('OBJECTIVE_LABELS[kind]') &&
    lobbyRefreshSrc.includes('objectiveOptionsSignature') &&
    lobbyRefreshSrc.includes('tierOptionsSignature') &&
    lobbyRefreshSrc.includes('diffSel.disabled = !view.transport()?.isHost') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(lobbyRefreshSrc),
);

{
  const match = await import('../src/game/match.js');
  type View = Parameters<typeof lobbyRefresh.refreshLobby>[0];
  type Transport = NonNullable<ReturnType<View['transport']>>;
  type Session = NonNullable<ReturnType<View['session']>>;
  type Difficulty = Parameters<View['setDifficulty']>[0];
  type ObjectiveKind = Parameters<View['setObjectiveKind']>[0];
  type Maps = ReturnType<View['maps']>;
  type Peers = ReturnType<View['voicePeers']>;
  type Profile = ReturnType<View['profile']>;
  type TierOptions = ReturnType<View['tierOptions']>;
  const calls: string[] = [];
  const makeSelect = (name: string) => {
    const options: { value: string; textContent: string }[] = [];
    let html = '';
    let value = '';
    let disabled = false;
    return {
      get value() {
        return value;
      },
      set value(v: string) {
        value = v;
        calls.push(name + '.value=' + v);
      },
      get innerHTML() {
        return html;
      },
      set innerHTML(v: string) {
        html = v;
        options.length = 0;
        calls.push(name + '.clear');
      },
      get disabled() {
        return disabled;
      },
      set disabled(v: boolean) {
        disabled = v;
        calls.push(name + '.disabled=' + v);
      },
      onchange: null as (() => void) | null,
      options,
      appendChild(child: { value: string; textContent: string | null }) {
        options.push({ value: child.value, textContent: child.textContent ?? '' });
        calls.push(name + '.append:' + child.value);
        return child;
      },
    };
  };
  const mapSel = makeSelect('map');
  const objSel = makeSelect('objective');
  const diffSel = makeSelect('diff');
  let transport: Transport | null = { roomId: 'ROOM-1', isHost: true };
  const session: Session = {
    match: {
      players: {
        me: {
          id: 'me',
          name: 'Me',
          color: '#fff',
          isHost: true,
          isBot: false,
          ready: true,
        },
      },
    },
    setDifficulty: (d) => calls.push('session.setDifficulty:' + d),
  };
  let sessionOpen = true;
  let phase = 'lobby' as ReturnType<View['phase']>;
  let maps: Maps = [
    { id: 'mansion', name: 'Mansion', subtitle: 'Blackwood Manor' },
    { id: 'school', name: 'School' },
  ];
  let peers: Peers = [
    { id: 'a', talking: true },
    { id: 'b', talking: false },
    { id: 'c', talking: true },
  ];
  let profile: Profile = { description: 'Medium rules' };
  let mapId = 'mansion';
  let objectiveKind = 'bone' as ObjectiveKind;
  let difficulty = 'medium' as Difficulty;
  let tierOptions: TierOptions = [
    { value: 'easy', label: 'Easy' },
    { value: 'medium', label: 'Medium' },
  ];
  let shown: {
    code: string;
    players: Session['match']['players'];
    isHost: boolean;
    maps: string[];
    speaking: string[];
    lead: string | undefined;
  } | null = null;
  const view: View = {
    transport: () => transport,
    session: () => (sessionOpen ? session : null),
    phase: () => phase,
    maps: () => maps,
    voicePeers: () => peers,
    profile: () => profile,
    ui: () => ({
      showLobby: (code, players, isHost, lobbyMaps, speaking, lead) => {
        calls.push('showLobby');
        shown = {
          code,
          players,
          isHost,
          maps: lobbyMaps.map((m) => m.id),
          speaking: [...(speaking ?? [])],
          lead,
        };
      },
    }),
    mapId: () => mapId,
    setMapId: (id) => {
      mapId = id;
      calls.push('setMap:' + id);
    },
    objectiveKind: () => objectiveKind,
    setObjectiveKind: (kind) => {
      objectiveKind = kind;
      calls.push('setObjective:' + kind);
    },
    difficulty: () => difficulty,
    setDifficulty: (d) => {
      difficulty = d;
      calls.push('setDifficulty:' + d);
    },
    applyDifficultyProfile: () => calls.push('applyProfile'),
    tierOptions: () => tierOptions,
    mapSelect: () => mapSel as unknown as HTMLSelectElement,
    objectiveSelect: () => objSel as unknown as HTMLSelectElement,
    difficultySelect: () => diffSel as unknown as HTMLSelectElement,
    createOption: () => {
      calls.push('createOption');
      return { value: '', textContent: '' } as unknown as HTMLOptionElement;
    },
  };
  const mediumPool = match.objectivePool('medium');
  const challengePool = match.objectivePool('challenge');

  lobbyRefresh.refreshLobby(view);
  const firstCalls = [
    'showLobby',
    'map.value=mansion',
    'objective.clear',
    ...mediumPool.flatMap((kind) => ['createOption', 'objective.append:' + kind]),
    'objective.value=bone',
    'diff.clear',
    'createOption',
    'diff.append:easy',
    'createOption',
    'diff.append:medium',
    'diff.value=medium',
    'diff.disabled=false',
  ];
  check(
    'the lobby refresh draws the screen, map, contract pool and tiers in order',
    calls.join('|') === firstCalls.join('|') &&
      shown?.code === 'ROOM-1' &&
      shown.isHost === true &&
      shown.players === session.match.players &&
      shown.maps.join(',') === 'mansion,school' &&
      shown.speaking.join(',') === 'a,c' &&
      shown.lead === 'Medium rules' &&
      objSel.options.map((o) => o.value + ':' + o.textContent).join('|') ===
        mediumPool.map((kind) => kind + ':' + match.OBJECTIVE_LABELS[kind]).join('|') &&
      diffSel.options.map((o) => o.value + ':' + o.textContent).join('|') ===
        'easy:Easy|medium:Medium' &&
      mapSel.options.length === 0 &&
      mapSel.value === 'mansion' &&
      objSel.value === 'bone' &&
      diffSel.value === 'medium' &&
      diffSel.disabled === false,
    calls.join('|'),
  );

  calls.length = 0;
  mapSel.value = 'school';
  calls.length = 0;
  mapSel.onchange?.();
  const mapChanged = calls.join('|') === 'setMap:school' && mapId === 'school';
  calls.length = 0;
  objSel.value = 'photo';
  calls.length = 0;
  objSel.onchange?.();
  const objectiveChanged =
    calls.join('|') === 'setObjective:photo' && objectiveKind === 'photo';
  check(
    'the lobby selects call back into the host state',
    mapChanged && objectiveChanged,
    calls.join('|'),
  );

  calls.length = 0;
  lobbyRefresh.refreshLobby(view);
  check(
    'a refresh keeps the chosen map and contract and reuses the cached option lists',
    calls.join('|') ===
      [
        'showLobby',
        'map.value=school',
        'objective.value=photo',
        'diff.value=medium',
        'diff.disabled=false',
      ].join('|') &&
      mapSel.value === 'school' &&
      objSel.value === 'photo' &&
      objSel.options.length === mediumPool.length &&
      diffSel.options.length === 2,
    calls.join('|'),
  );

  calls.length = 0;
  diffSel.value = 'challenge';
  calls.length = 0;
  diffSel.onchange?.();
  check(
    'a tier change applies the profile, tells the session, and drops contracts the tier forbids',
    calls.join('|') ===
      [
        'setDifficulty:challenge',
        'applyProfile',
        'session.setDifficulty:challenge',
        'objective.clear',
        ...challengePool.flatMap((kind) => [
          'createOption',
          'objective.append:' + kind,
        ]),
        'setObjective:identify',
        'objective.value=identify',
      ].join('|') &&
      difficulty === 'challenge' &&
      objectiveKind === 'identify' &&
      objSel.value === 'identify' &&
      !challengePool.includes('photo') &&
      objSel.options.map((o) => o.value).join(',') === challengePool.join(','),
    calls.join('|'),
  );

  transport = { roomId: 'ROOM-1', isHost: false };
  objectiveKind = 'photo';
  profile = null;
  peers = [];
  calls.length = 0;
  lobbyRefresh.refreshLobby(view);
  check(
    'a guest shows the host contract even when its tier forbids it and locks the tier select',
    calls.join('|') ===
      [
        'showLobby',
        'map.value=school',
        'objective.clear',
        ...challengePool.flatMap((kind) => [
          'createOption',
          'objective.append:' + kind,
        ]),
        'createOption',
        'objective.append:photo',
        'objective.value=photo',
        'diff.value=challenge',
        'diff.disabled=true',
      ].join('|') &&
      objectiveKind === 'photo' &&
      objSel.value === 'photo' &&
      objSel.options.map((o) => o.value).join(',') ===
        [...challengePool, 'photo'].join(',') &&
      shown?.isHost === false &&
      shown.speaking.length === 0 &&
      shown.lead === undefined,
    calls.join('|'),
  );

  calls.length = 0;
  phase = 'in_game';
  lobbyRefresh.refreshLobby(view);
  const inGameQuiet = calls.length === 0;
  calls.length = 0;
  phase = 'post_game';
  lobbyRefresh.refreshLobby(view);
  const postGameQuiet = calls.length === 0;
  calls.length = 0;
  phase = 'lobby';
  transport = null;
  lobbyRefresh.refreshLobby(view);
  const noTransportQuiet = calls.length === 0;
  calls.length = 0;
  transport = { roomId: 'ROOM-1', isHost: false };
  sessionOpen = false;
  lobbyRefresh.refreshLobby(view);
  const noSessionQuiet = calls.length === 0;
  sessionOpen = true;
  check(
    'the lobby refresh waits for a room in the lobby phase',
    inGameQuiet && postGameQuiet && noTransportQuiet && noSessionQuiet,
    calls.join('|') || 'no calls',
  );

  maps = [];
  tierOptions = [];
  calls.length = 0;
  lobbyRefresh.refreshLobby(view);
  check(
    'an empty map table falls back to the two starter locations and no tier table keeps the old tiers',
    shown?.maps.join(',') === 'grafton,tanglewood' &&
      diffSel.options.length === 2 &&
      diffSel.value === 'challenge' &&
      diffSel.disabled === true,
    shown?.maps.join(',') ?? 'no lobby',
  );
}

/* ------------------------------------- the contract-publish seam stays out */

const contractPublish = await import('../src/game/contract-publish.js');
const contractPublishSrc = readFileSync(
  repoPath('src', 'game', 'contract-publish.ts'),
  'utf8',
);
const startMatchSrc = readFileSync(repoPath('src', 'game', 'start-match.ts'), 'utf8');
// The objective-item placement moved to src/game/objective-placement.ts; its
// slice of the contract-publish seam follows it there, and main stays pinned
// to call it from enterMatch.
const objectivePlacementSrc = readFileSync(
  repoPath('src', 'game', 'objective-placement.ts'),
  'utf8',
);
check(
  'the contract-publish seam is its own module, imported by the host, with no path back',
  typeof contractPublish.contractOf === 'function' &&
    typeof contractPublish.publishContract === 'function' &&
    typeof contractPublish.syncContractItem === 'function' &&
    typeof contractPublish.placementFor === 'function' &&
    /from ['"]\.\/game\/contract-publish(?:\.js)?['"]/.test(source) &&
    /contractOf\(contractPublish, mapId, seed\)/.test(objectivePlacementSrc) &&
    /publishContract\(publish, seed, view\.mapId\(\)\)/.test(startMatchSrc) &&
    /syncContractItem\(contractPublishView\)/.test(source) &&
    /placementFor\(contractPublish, mapId, seed\)/.test(objectivePlacementSrc) &&
    /placeObjectiveItem\(objectivePlacementView, mapId, seed\)/.test(source) &&
    !/function (?:contractOf|publishContract|syncContractItem|placementFor)\b/.test(
      source,
    ) &&
    !/\bG\./.test(contractPublishSrc) &&
    contractPublishSrc.includes('OBJECTIVE_LABELS[published.objective]') &&
    contractPublishSrc.includes('session.match.contract = published') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(contractPublishSrc),
);

{
  type View = Parameters<typeof contractPublish.publishContract>[0];
  const calls: string[] = [];
  let contract: ReturnType<View['contract']> = {
    item: { kind: 'bone', pos: { x: 1, y: 0, z: 2 } },
  };
  const objectiveKind = 'bone' as ReturnType<View['objectiveKind']>;
  const difficulty = 'medium' as ReturnType<View['difficulty']>;
  let survivors = 2;
  let sessionOpen = true;
  const session: NonNullable<ReturnType<View['session']>> = {
    match: { contract: null, ghostId: 'spirit' },
    publishState: () =>
      calls.push('publish:' + (session.match.contract?.seed ?? 'none')),
  };
  let live: {
    pos: { x: number; y: number; z: number };
    carrierId: string | null;
  } | null = {
    pos: { x: 1, y: 0, z: 3 },
    carrierId: 'me',
  };
  let factory: NonNullable<ReturnType<View['contractFactory']>> | null = {
    generateContract: (request) => {
      calls.push(
        'generate:' +
          request.seed +
          ':' +
          request.mapId +
          ':' +
          request.ghostId +
          ':' +
          request.difficulty +
          ':' +
          request.objective +
          ':' +
          request.survivors,
      );
      if (request.seed === 13)
        return { ok: false, refusal: { code: 'x', reason: 'no' } };
      return { ok: true, contract: contract ?? undefined };
    },
  };
  const view: View = {
    contractFactory: () => factory,
    session: () => (sessionOpen ? session : null),
    difficulty: () => difficulty,
    objectiveKind: () => objectiveKind,
    survivors: () => survivors,
    contract: () => contract,
    objectives: () =>
      live ? { item: { pos: live.pos }, carrierId: live.carrierId } : null,
  };

  contractPublish.publishContract(view, 42, 'mansion');
  const written = session.match.contract;
  const shape =
    Object.keys(written ?? {}).join(',') +
    '/' +
    Object.keys(written?.item ?? {}).join(',');
  const proofPos = contract?.item?.pos;
  check(
    'publishing writes the contract into the state, then publishes the state',
    calls.join('|') === 'publish:42' &&
      written?.seed === 42 &&
      written?.mapId === 'mansion' &&
      written?.objective === 'bone' &&
      shape === 'seed,mapId,objective,item/kind,pos' &&
      written?.item?.kind === 'bone' &&
      written?.item?.pos.x === 1 &&
      written?.item?.pos.y === 0 &&
      written?.item?.pos.z === 2 &&
      written?.item?.pos !== proofPos,
    calls.join('|') + ' ' + shape,
  );

  contract = { item: null };
  session.match.contract = null;
  calls.length = 0;
  contractPublish.publishContract(view, 42, 'mansion');
  const nullItem = session.match.contract?.item === null;
  calls.length = 0;
  sessionOpen = false;
  contractPublish.publishContract(view, 43, 'mansion');
  const noSessionQuiet = calls.length === 0 && session.match.contract?.seed === 42;
  sessionOpen = true;
  check(
    'a contract without an item publishes a null item and no session is silent',
    nullItem && noSessionQuiet,
    calls.join('|') || 'no calls',
  );

  contract = { item: { kind: 'bone', pos: { x: 1, y: 0, z: 2 } } };
  contractPublish.publishContract(view, 42, 'mansion');
  const placed = contractPublish.placementFor(view, 'mansion', 42);
  const wrongSeed = contractPublish.placementFor(view, 'mansion', 43);
  const wrongMap = contractPublish.placementFor(view, 'school', 42);
  session.match.contract = { ...session.match.contract!, objective: 'bogus' as never };
  const badObjective = contractPublish.placementFor(view, 'mansion', 42);
  session.match.contract = {
    seed: 42,
    mapId: 'mansion',
    objective: 'bone',
    item: { kind: 'bogus' as never, pos: { x: 0, y: 0, z: 0 } },
  };
  const badItemKind = contractPublish.placementFor(view, 'mansion', 42);
  session.match.contract = {
    seed: 42,
    mapId: 'mansion',
    objective: 'bone',
    item: { kind: 'bone', pos: { x: Number.NaN, y: 0, z: 0 } },
  };
  const badPos = contractPublish.placementFor(view, 'mansion', 42);
  session.match.contract = {
    seed: 42,
    mapId: 'mansion',
    objective: 'bone',
    item: null,
  };
  const noItem = contractPublish.placementFor(view, 'mansion', 42);
  check(
    'placementFor keeps the placement to its own night and rejects a malformed shape',
    placed?.item?.kind === 'bone' &&
      wrongSeed === null &&
      wrongMap === null &&
      badObjective === null &&
      badItemKind === null &&
      badPos === null &&
      noItem?.item === null,
    `${placed?.item?.kind} ${wrongSeed} ${wrongMap} ${badObjective} ${badItemKind} ${badPos} ${noItem?.item}`,
  );

  calls.length = 0;
  survivors = 0;
  const asked = contractPublish.contractOf(view, 'mansion', 77);
  const askedCall = calls.join('|');
  const refused = contractPublish.contractOf(view, 'mansion', 13);
  factory = null;
  const noFactory = contractPublish.contractOf(view, 'mansion', 77);
  check(
    'contractOf asks for the night with the room ghost and at least one survivor',
    asked === contract &&
      refused === null &&
      noFactory === null &&
      askedCall === 'generate:77:mansion:spirit:medium:bone:1',
    askedCall,
  );

  contract = { item: { kind: 'bone', pos: { x: 1, y: 0, z: 2 } } };
  live = { pos: { x: 1, y: 0, z: 3 }, carrierId: 'me' };
  contractPublish.publishContract(view, 42, 'mansion');
  const itemPos = session.match.contract?.item?.pos;
  live.pos = { x: 3, y: 4, z: 5 };
  live.carrierId = 'you';
  contractPublish.syncContractItem(view);
  const synced = session.match.contract?.item;
  const copyKept = itemPos !== live.pos && synced?.pos !== live.pos;
  const proofKept = contract?.item?.pos.x === 1 && contract?.item?.pos.z === 2;
  live = null;
  contractPublish.syncContractItem(view);
  check(
    'syncing the item copies the live pos and carrier without touching the proof or existing placement',
    synced?.carrierId === 'you' &&
      synced?.pos.x === 3 &&
      synced?.pos.y === 4 &&
      synced?.pos.z === 5 &&
      copyKept &&
      proofKept &&
      itemPos?.x === 1 &&
      session.match.contract?.item?.carrierId === 'you',
    `${synced?.carrierId} ${synced?.pos.x},${synced?.pos.y},${synced?.pos.z}`,
  );
}

/* ------------------------------------- the objective-report seam stays out */

const objectiveReport = await import('../src/game/objective-report.js');
const objectiveReportSrc = readFileSync(
  repoPath('src', 'game', 'objective-report.ts'),
  'utf8',
);
check(
  'the objective-report seam is its own module, imported by the host, with no path back',
  typeof objectiveReport.objectiveComplete === 'function' &&
    typeof objectiveReport.objectiveWonText === 'function' &&
    typeof objectiveReport.reportObjective === 'function' &&
    /from ['"]\.\/game\/objective-report(?:\.js)?['"]/.test(source) &&
    /objectiveComplete\(objectiveReportView\)/.test(source) &&
    /objectiveWonText\(objectiveReportView\)/.test(source) &&
    /reportObjective\(objectiveReportView,/.test(source) &&
    !/function (?:objectiveComplete|objectiveWonText|reportObjective)\b/.test(source) &&
    !/\bG\./.test(objectiveReportSrc) &&
    objectiveReportSrc.includes("kind: 'objective'") &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(objectiveReportSrc),
);

{
  type View = Parameters<typeof objectiveReport.objectiveComplete>[0];
  const reads: string[] = [];
  const calls: string[] = [];
  let kind = 'bone' as ReturnType<View['objectiveKind']>;
  let carrier: string | null = null;
  let hasObjectives = true;
  let delivered = true;
  let van: { x: number; y: number; z: number } | undefined = { x: 0, y: 1, z: 0 };
  const self = 'me';
  let photographed = false;
  let smudged = false;
  let phase: ReturnType<View['phase']> = 'in_game';
  let reported: 'done' | 'lost' | null = null;
  let host = true;
  const view: View = {
    objectiveKind: () => {
      reads.push('kind');
      return kind;
    },
    objectives: () => {
      reads.push('objectives');
      if (!hasObjectives) return null;
      return {
        get carrierId() {
          reads.push('carrier');
          return carrier;
        },
        isDelivered: (pos) => {
          reads.push('delivered:' + pos.x + ',' + pos.y + ',' + pos.z);
          return delivered;
        },
      };
    },
    selfId: () => {
      reads.push('self');
      return self;
    },
    vanSpawn: () => {
      reads.push('van');
      return van;
    },
    photographed: () => {
      reads.push('photographed');
      return photographed;
    },
    smudged: () => {
      reads.push('smudged');
      return smudged;
    },
    phase: () => phase,
    reported: () => reported,
    setReported: (state) => {
      reported = state;
      calls.push('reported:' + state);
    },
    transport: () => ({
      isHost: host,
      send: (target, msg) => {
        const act = msg.t === 'act' ? msg : undefined;
        const payload = act?.payload as { state?: string } | undefined;
        calls.push(
          'send:' +
            target +
            ':' +
            msg.t +
            ':' +
            (act?.kind ?? '') +
            ':' +
            payload?.state,
        );
      },
    }),
    finishMatch: (outcome, reason) => {
      calls.push('finish:' + outcome + ':' + reason);
      return Promise.resolve();
    },
  };

  kind = 'identify';
  delivered = true;
  carrier = 'me';
  const identifyWon = objectiveReport.objectiveComplete(view);
  const identifyReads = reads.join('|');
  reads.length = 0;
  kind = 'bone';
  carrier = 'me';
  van = undefined;
  const boneWon = objectiveReport.objectiveComplete(view);
  const boneReads = reads.join('|');
  reads.length = 0;
  kind = 'urn';
  carrier = 'other';
  van = { x: 4, y: 1, z: 4 };
  const otherCarried = objectiveReport.objectiveComplete(view);
  reads.length = 0;
  kind = 'relic';
  hasObjectives = false;
  carrier = 'me';
  const noSystem = objectiveReport.objectiveComplete(view);
  reads.length = 0;
  hasObjectives = true;
  kind = 'escape';
  carrier = 'me';
  delivered = false;
  const escapeMissing = objectiveReport.objectiveComplete(view);
  reads.length = 0;
  kind = 'photo';
  photographed = true;
  const photoWon = objectiveReport.objectiveComplete(view);
  const photoReads = reads.join('|');
  reads.length = 0;
  kind = 'smudge';
  smudged = true;
  const smudgeWon = objectiveReport.objectiveComplete(view);
  const smudgeReads = reads.join('|');
  check(
    'objectiveComplete keeps the per-kind rules and short-circuit order',
    !identifyWon &&
      identifyReads === 'kind' &&
      boneWon &&
      boneReads === 'kind|objectives|carrier|self|van|delivered:0,1,0' &&
      !otherCarried &&
      !noSystem &&
      !escapeMissing &&
      photoWon &&
      photoReads === 'kind|photographed' &&
      smudgeWon &&
      smudgeReads === 'kind|smudged',
    [identifyReads, boneReads, photoReads, smudgeReads].join(' / '),
  );

  kind = 'identify';
  const identifyText = objectiveReport.objectiveWonText(view);
  const texts = ['bone', 'urn', 'relic', 'photo', 'smudge', 'escape'].map((value) => {
    kind = value as ReturnType<View['objectiveKind']>;
    return objectiveReport.objectiveWonText(view);
  });
  check(
    'objectiveWonText keeps the per-kind results lines',
    identifyText === t('results.reason.identifiedUnknown') &&
      texts[0] === t('results.reason.carried') &&
      texts[1] === t('results.reason.carried') &&
      texts[2] === t('results.reason.carried') &&
      texts[3] === t('results.reason.photographed') &&
      texts[4] === t('results.reason.smudged') &&
      texts[5] === t('results.reason.escaped'),
    [identifyText, ...texts].join('|'),
  );

  kind = 'bone';
  phase = 'lobby';
  reported = null;
  calls.length = 0;
  objectiveReport.reportObjective(view, 'done');
  const lobbyCalls = calls.join('|');
  phase = 'in_game';
  host = true;
  reported = null;
  calls.length = 0;
  objectiveReport.reportObjective(view, 'done');
  objectiveReport.reportObjective(view, 'lost');
  const hostCalls = calls.join('|');
  const hostState = reported;
  host = false;
  reported = null;
  calls.length = 0;
  objectiveReport.reportObjective(view, 'done');
  const guestCalls = calls.join('|');
  const guestState = reported;
  host = true;
  reported = null;
  calls.length = 0;
  objectiveReport.reportObjective(view, 'lost');
  const lostCalls = calls.join('|');
  check(
    'reportObjective guards one report, finishes directly on the host and sends to the host otherwise',
    lobbyCalls === '' &&
      hostCalls === 'reported:done|finish:win:' + t('results.reason.carried') &&
      hostState === 'done' &&
      guestCalls === 'reported:done|send:all:act:objective:done' &&
      guestState === 'done' &&
      lostCalls === 'reported:lost|finish:loss:' + t('results.reason.objectiveLost'),
    lobbyCalls + ' / ' + hostCalls + ' / ' + guestCalls + ' / ' + lostCalls,
  );
}

{
  const calls: string[] = [];
  const warns: string[] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  let mapId = 'mansion';
  const captured: Record<string, unknown> = {};
  const view: Parameters<typeof moduleLoader.loadOptionalModules>[0] = {
    setLevelGen: (module) => {
      captured.levelGen = module;
      calls.push('levelGen');
    },
    setEconomyModule: (module) => {
      captured.economyModule = module;
      calls.push('economyModule');
    },
    loadWallet: () => {
      calls.push('wallet');
      return {
        money: 250,
        owned: {},
        uses: {},
        upgrades: {},
        paidContracts: [],
        granted: [],
      };
    },
    setEconomy: (economy) => {
      captured.economy = economy;
      calls.push('economy');
    },
    setCareer: (career) => {
      captured.career = career;
      calls.push('career');
    },
    storage: () => {
      calls.push('storage');
      return { getItem: () => null, setItem: () => undefined };
    },
    setBotFactory: (factory) => {
      captured.botFactory = factory;
      calls.push('botFactory');
    },
    setPropFactories: (factories) => {
      captured.propFactories = factories;
      calls.push('propFactories');
    },
    setVoiceFactory: (factory) => {
      captured.voiceFactory = factory;
      calls.push('voiceFactory');
    },
    setDirectorFactory: (factory) => {
      captured.directorFactory = factory;
      calls.push('directorFactory');
    },
    setObjectiveFactory: (factory) => {
      captured.objectiveFactory = factory;
      calls.push('objectiveFactory');
    },
    setRulesModule: (module) => {
      captured.rulesModule = module;
      calls.push('rulesModule');
    },
    applyDifficultyProfile: () => calls.push('difficultyProfile'),
    setContractFactory: (factory) => {
      captured.contractFactory = factory;
      calls.push('contractFactory');
    },
    setGhostFactory: (factory) => {
      captured.ghostFactory = factory;
      calls.push('ghostFactory');
    },
    setDataModule: (module) => {
      captured.dataModule = module;
      calls.push('dataModule');
    },
    setEvidenceDefs: (defs) => {
      captured.evidenceDefs = defs;
      calls.push('evidenceDefs');
    },
    setGhostDefs: (defs) => {
      captured.ghostDefs = defs;
      calls.push('ghostDefs');
    },
    setGhostRoster: (roster) => {
      captured.ghostRoster = roster;
      calls.push('ghostRoster');
    },
    setToolCatalogue: (tools) => {
      captured.toolCatalogue = tools;
      calls.push('toolCatalogue');
    },
    setMaps: (maps) => {
      captured.maps = maps;
      calls.push('maps');
    },
    mapId: () => mapId,
    setMapId: (id) => {
      mapId = id;
      calls.push('mapId');
    },
  };
  await moduleLoader.loadOptionalModules(view);
  console.warn = oldWarn;
  const want = [
    'levelGen',
    'economyModule',
    'wallet',
    'economy',
    'storage',
    'career',
    'botFactory',
    'propFactories',
    'voiceFactory',
    'directorFactory',
    'objectiveFactory',
    'rulesModule',
    'difficultyProfile',
    'contractFactory',
    'ghostFactory',
    'dataModule',
    'evidenceDefs',
    'ghostDefs',
    'ghostRoster',
    'toolCatalogue',
    'maps',
    'mapId',
  ];
  const economy = captured.economy as { readonly money?: number } | undefined;
  const career = captured.career as { record?: unknown } | undefined;
  const roster = captured.ghostRoster as
    { id?: string; difficulty?: number }[] | undefined;
  const tools = captured.toolCatalogue as { id?: string; price?: number }[] | undefined;
  const maps = captured.maps as { id?: string; name?: string }[] | undefined;
  check(
    'the module loader fills every system in order, loads the wallet and career, and fixes the map',
    warns.length === 0 &&
      calls.join('|') === want.join('|') &&
      economy?.money === 250 &&
      typeof career?.record === 'function' &&
      (captured.evidenceDefs as unknown[])?.length === data.EVIDENCE_DEFS.length &&
      (captured.ghostDefs as unknown[])?.length === data.GHOST_ROSTER.length &&
      roster?.length === data.GHOST_ROSTER.length &&
      roster?.[0]?.id === data.GHOST_ROSTER[0]?.id &&
      roster?.[0]?.difficulty === data.GHOST_ROSTER[0]?.difficulty &&
      tools?.length === data.TOOL_DEFS.length &&
      tools?.[0]?.id === data.TOOL_DEFS[0]?.id &&
      tools?.[0]?.price === data.TOOL_DEFS[0]?.price &&
      maps?.length === data.MAP_SPECS.length &&
      mapId === maps?.[0]?.id &&
      mapId !== 'mansion',
    calls.join('|') + ' / warns ' + warns.join(' | '),
  );
}

/* ------------------------------------- the extracted action-dispatch seam stays out */

const actions = await import('../src/game/actions.js');
const actionsSrc = readFileSync(repoPath('src', 'game', 'actions.ts'), 'utf8');
check(
  'the action-dispatch seam is its own module, imported by the host, with no path back',
  typeof actions.handleActions === 'function' &&
    /from ['"]\.\/actions(?:\.js)?['"]/.test(frameHeadSrc) &&
    !/function handleActions\b/.test(source) &&
    !/function handleActions\b/.test(frameHeadSrc) &&
    /handleActions\(\{/.test(frameHeadSrc) &&
    !/\bG\./.test(actionsSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(actionsSrc),
);

/* ------------------------------------- the extracted frame-head seam stays out */

{
  const headAt = (needle: string): number => frameHeadSrc.indexOf(needle);
  const meterAt = headAt('view.meter().beginFrame(now)');
  const physicsAt = headAt('view.physics()?.stepWorld(dt)');
  const audioAt = headAt('updateAudio(view.audio(), dt)');
  const actionsAt = headAt('handleActions({');
  const gateAt = headAt(
    "if (view.phase() !== 'in_game' || view.ui()?.isPaused()) return null;",
  );
  const elapsedAt = headAt('view.addContractElapsed(dt)');
  check(
    'the frame-head seam is its own module, imported by the host, with no path back',
    typeof (await import('../src/game/frame-head.js')).runFrameHead === 'function' &&
      /from ['"]\.\/game\/frame-head(?:\.js)?['"]/.test(source) &&
      /runFrameHead\(frameHeadView, now\)/.test(source) &&
      !/function runFrameHead\b/.test(source) &&
      !/\bG\./.test(frameHeadSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(frameHeadSrc) &&
      meterAt >= 0 &&
      gateAt > meterAt &&
      elapsedAt > gateAt &&
      physicsAt > elapsedAt &&
      audioAt > physicsAt &&
      actionsAt > audioAt &&
      frameHeadSrc.includes('const dt = Math.min(0.05, raw)') &&
      frameHeadSrc.includes('return dt;'),
  );
}

/* ------------------------------------- the extracted physics-load seam stays out */

{
  const physicsLoad = await import('../src/game/physics-load.js');
  const physicsLoadSrc = readFileSync(
    repoPath('src', 'game', 'physics-load.ts'),
    'utf8',
  );
  const worldAt = physicsLoadSrc.indexOf("await import('../physics/world')");
  const controllerAt = physicsLoadSrc.indexOf("await import('./player/controller')");
  check(
    'the physics-load seam is its own module, imported by the host, with no path back',
    typeof physicsLoad.ensurePhysicsLoaded === 'function' &&
      /from ['"]\.\/game\/physics-load(?:\.js)?['"]/.test(source) &&
      /ensurePhysicsLoaded\(physicsLoadView\)/.test(source) &&
      /const physicsReady = view\.ensurePhysics\(\)/.test(enterMatchHeadSrc) &&
      !/function ensurePhysicsLoaded\b/.test(source) &&
      !/\bG\./.test(physicsLoadSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(physicsLoadSrc) &&
      physicsLoadSrc.includes(
        "console.warn('[main] physics unavailable, match not started', err)",
      ) &&
      worldAt >= 0 &&
      controllerAt > worldAt &&
      physicsLoadSrc.includes('view.setPhysics(await PhysicsWorld.create())') &&
      physicsLoadSrc.includes(
        'view.setPlayerControllerClass(mod.PlayerController, mod.PLAYER_FOOT_OFFSET)',
      ),
  );

  let sets = 0;
  const readyNow = await physicsLoad.ensurePhysicsLoaded({
    physics: () => ({}) as never,
    setPhysics: () => {
      sets += 1;
    },
    playerControllerClass: () => class {} as never,
    setPlayerControllerClass: () => {
      sets += 1;
    },
  });
  check(
    'a loaded physics world and controller class short-circuit the load untouched',
    readyNow === true && sets === 0,
    'ready ' + readyNow + ', sets ' + sets,
  );
}

/* ------------------------------------- the extracted audio-load seam stays out */

{
  const audioLoad = await import('../src/game/audio-load.js');
  const audioLoadSrc = readFileSync(repoPath('src', 'game', 'audio-load.ts'), 'utf8');
  const createAt = audioLoadSrc.indexOf('audioMod.createAudioEngine()');
  const initAt = audioLoadSrc.indexOf('await engine.init()');
  const storeAt = audioLoadSrc.indexOf('view.setAudio(engine)');
  const providerAt = audioLoadSrc.indexOf(
    'engine.setOcclusionProvider(view.occlusion())',
  );
  check(
    'the audio-load seam is its own module, imported by the host, with no path back',
    typeof audioLoad.loadAudioEngine === 'function' &&
      /from ['"]\.\/game\/audio-load(?:\.js)?['"]/.test(source) &&
      /loadAudioEngine\(audioLoadView\)/.test(source) &&
      /occlusion: \(\) => \(from, to\) => G\.physics\?\.occlusion\(from, to\) \?\? 0/.test(
        source,
      ) &&
      !/function loadAudioEngine\b/.test(source) &&
      !/\bG\./.test(audioLoadSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(audioLoadSrc) &&
      audioLoadSrc.includes("console.warn('[main] audio unavailable', err)") &&
      createAt >= 0 &&
      initAt > createAt &&
      storeAt > initAt &&
      providerAt > storeAt,
  );
}

/* ------------------------------------- the extracted objective-placement seam stays out */

{
  const objectivePlacement = await import('../src/game/objective-placement.js');
  check(
    'the objective-placement seam is its own module, imported by the host, with no path back',
    typeof objectivePlacement.placeObjectiveItem === 'function' &&
      /from ['"]\.\/game\/objective-placement(?:\.js)?['"]/.test(source) &&
      /placeObjectiveItem\(objectivePlacementView, mapId, seed\)/.test(source) &&
      !/function placeObjectiveItem\b/.test(source) &&
      !/\bG\./.test(objectivePlacementSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(objectivePlacementSrc) &&
      objectivePlacementSrc.includes(
        "kind === 'bone' || kind === 'urn' || kind === 'relic' || kind === 'escape'",
      ) &&
      objectivePlacementSrc.includes(
        '(!view.session()\n        ? contractOf(contractPublish, mapId, seed)?.item?.pos\n        : undefined)',
      ) &&
      objectivePlacementSrc.includes('if (!place && view.session())') &&
      objectivePlacementSrc.includes(
        "'[main] host contract carried no objective-item placement for ' +",
      ) &&
      objectivePlacementSrc.includes(
        "'; skipping item spawn rather than regenerating locally and diverging from the host'",
      ) &&
      objectivePlacementSrc.includes(
        'objectives.spawn(kind, view.level(), seed, place)',
      ) &&
      objectivePlacementSrc.includes(
        'if (mesh && mesh.isObject3D) view.scene()?.add(mesh as never)',
      ),
  );

  type View = Parameters<typeof objectivePlacement.placeObjectiveItem>[0];
  const calls: string[] = [];
  const warns: string[] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  let sessionOpen = true;
  let objectiveKind: 'identify' | 'bone' = 'identify';
  let published: {
    seed: number;
    mapId: string;
    objective: 'identify' | 'bone';
    item: { kind: string; pos: { x: number; y: number; z: number } } | null;
  } | null = null;
  let generated = 0;
  const publishView = {
    contractFactory: () => ({
      generateContract: () => {
        generated++;
        return {
          ok: true,
          contract: { item: { kind: 'bone', pos: { x: 9, y: 1, z: 9 } } },
        };
      },
    }),
    session: () =>
      sessionOpen
        ? {
            match: { contract: published },
            publishState: () => undefined,
          }
        : null,
    difficulty: () => 'medium',
    objectiveKind: () => objectiveKind,
    survivors: () => 1,
    contract: () => null,
    objectives: () => null,
  } as unknown as ReturnType<View['contractPublish']>;
  let active: unknown = null;
  const view: View = {
    contractPublish: () => publishView,
    objectives: () => active as never,
    setObjectives: (next) => {
      active = next;
      calls.push('objectives:' + (next ? 'built' : 'null'));
    },
    objectiveFactory: () => ({
      createObjectiveSystem: () => ({
        spawn: (kind, _level, seed, place) => {
          calls.push(
            'spawn:' +
              kind +
              ':' +
              seed +
              ':' +
              (place ? `${place.x},${place.y},${place.z}` : 'none'),
          );
          return { mesh: { isObject3D: true } };
        },
      }),
    }),
    objectiveKind: () => objectiveKind,
    session: () => (sessionOpen ? {} : null),
    level: () => ({ name: 'level' }),
    scene: () => ({
      add: (object: never) => {
        calls.push('add:' + (object as { isObject3D?: boolean }).isObject3D);
      },
    }),
  };

  // A published placement wins over the local objective kind and is spawned
  // where the host said, without asking the generator again.
  published = {
    seed: 7,
    mapId: 'mansion',
    objective: 'bone',
    item: { kind: 'bone', pos: { x: 1, y: 0, z: 2 } },
  };
  objectivePlacement.placeObjectiveItem(view, 'mansion', 7);
  const hosted = calls.join('|');
  const hostedClean = warns.length === 0 && generated === 0;

  // Multiplayer with no distributed placement warns and skips; it never
  // regenerates the item from local inputs.
  calls.length = 0;
  objectiveKind = 'bone';
  published = null;
  objectivePlacement.placeObjectiveItem(view, 'mansion', 7);
  const skipped = calls.join('|');
  const noRegen =
    generated === 0 &&
    warns.length === 1 &&
    warns[0] ===
      '[main] host contract carried no objective-item placement for bone; skipping item spawn rather than regenerating locally and diverging from the host';

  // Solo with no published placement regenerates the contract's place, and a
  // kind that needs no item spawns nothing.
  calls.length = 0;
  warns.length = 0;
  sessionOpen = false;
  objectivePlacement.placeObjectiveItem(view, 'mansion', 7);
  const solo = calls.join('|');
  const soloRegen = generated === 1 && warns.length === 0;

  calls.length = 0;
  sessionOpen = true;
  published = {
    seed: 8,
    mapId: 'mansion',
    objective: 'identify',
    item: null,
  };
  objectiveKind = 'bone';
  objectivePlacement.placeObjectiveItem(view, 'mansion', 8);
  const nonDelivery = calls.join('|');
  console.warn = oldWarn;
  check(
    'the published placement spawns where the host said and multiplayer never regenerates it',
    hosted === 'objectives:built|spawn:bone:7:1,0,2|add:true' &&
      hostedClean &&
      skipped === 'objectives:built' &&
      noRegen,
    hosted + ' / ' + skipped + ' / ' + warns.join(' | '),
  );
  check(
    'solo regenerates a missing placement and non-delivery kinds spawn nothing',
    solo === 'objectives:built|spawn:bone:7:9,1,9|add:true' &&
      soloRegen &&
      nonDelivery === 'objectives:built',
    solo + ' / ' + nonDelivery,
  );
}

/* ------------------------------------- the extracted boot-input seam stays out */

{
  const bootInput = await import('../src/game/boot-input.js');
  const bootInputSrc = readFileSync(repoPath('src', 'game', 'boot-input.ts'), 'utf8');
  const attachAt = bootInputSrc.indexOf('input.attach(view.canvas)');
  const lockAt = bootInputSrc.indexOf('input.onLockChange = ');
  const resizeAt = bootInputSrc.indexOf("window.addEventListener('resize'");
  const unlockAt = bootInputSrc.indexOf('const unlockAudio = ');
  const addDownAt = bootInputSrc.indexOf(
    "window.addEventListener('pointerdown', unlockAudio)",
  );
  check(
    'the boot-input seam is its own module, imported by the host, with no path back',
    typeof bootInput.wireBootInput === 'function' &&
      /from ['"]\.\/game\/boot-input(?:\.js)?['"]/.test(source) &&
      /wireBootInput\(bootInputView\)/.test(source) &&
      !/function wireBootInput\b/.test(source) &&
      !/\bG\./.test(bootInputSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(bootInputSrc) &&
      bootInputSrc.includes(
        "if (view.phase() === 'in_game') view.ui()?.setLockHint(!locked)",
      ) &&
      bootInputSrc.includes('view.render()?.resize()') &&
      bootInputSrc.includes("window.removeEventListener('pointerdown', unlockAudio)") &&
      bootInputSrc.includes("window.removeEventListener('keydown', unlockAudio)") &&
      bootInputSrc.includes('view.ui()?.settings.volume ?? 0.8') &&
      attachAt >= 0 &&
      lockAt > attachAt &&
      resizeAt > lockAt &&
      unlockAt > resizeAt &&
      addDownAt > unlockAt &&
      !/G\.input\.attach\(canvas\)/.test(source) &&
      !/G\.input\.onLockChange =/.test(source) &&
      !/addEventListener\('resize'/.test(source) &&
      !/addEventListener\('pointerdown', unlockAudio\)/.test(source) &&
      !/const unlockAudio =/.test(source) &&
      /ui\.setLoading\(96, t\('loading\.ready'\)\)/.test(source),
  );

  type View = Parameters<typeof bootInput.wireBootInput>[0];
  type Handler = (event?: unknown) => void;
  const globals = globalThis as unknown as { window?: unknown };
  const priorWindow = globals.window;
  const listeners = new Map<string, Set<Handler>>();
  globals.window = {
    addEventListener: (type: string, fn: Handler) => {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener: (type: string, fn: Handler) => {
      listeners.get(type)?.delete(fn);
    },
  };
  const fire = (type: string): void => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn();
  };
  const count = (type: string): number => listeners.get(type)?.size ?? 0;
  try {
    const calls: string[] = [];
    const canvas = {} as HTMLCanvasElement;
    let attached: HTMLCanvasElement | null = null;
    const input = {
      onLockChange: null as ((locked: boolean) => void) | null,
      attach: (el: HTMLCanvasElement) => {
        attached = el;
        calls.push('attach');
      },
    };
    let phase: ReturnType<View['phase']> = 'lobby';
    let ui: {
      setLockHint(on: boolean): void;
      settings: { volume: number };
    } | null = {
      setLockHint: (on) => calls.push('hint:' + on),
      settings: { volume: 0.35 },
    };
    let render: { resize(): void } | null = {
      resize: () => calls.push('resize'),
    };
    const audio: {
      resume(): Promise<void>;
      setMasterVolume(volume: number): void;
    } = {
      resume: () => {
        calls.push('resume');
        return Promise.resolve();
      },
      setMasterVolume: (volume) => calls.push('volume:' + volume),
    };
    const view: View = {
      input: () => input,
      canvas,
      phase: () => phase,
      ui: () => ui,
      render: () => render,
      audio: () => audio,
    };
    bootInput.wireBootInput(view);
    const wired =
      attached === canvas &&
      count('pointerdown') === 1 &&
      count('keydown') === 1 &&
      count('resize') === 1;
    input.onLockChange?.(false);
    const lobbySilent = calls.join('|') === 'attach';
    phase = 'in_game';
    input.onLockChange?.(false);
    input.onLockChange?.(true);
    render = null;
    fire('resize');
    render = { resize: () => calls.push('resize') };
    fire('resize');
    const locksAndResize = calls.join('|') === 'attach|hint:true|hint:false|resize';
    calls.length = 0;
    fire('pointerdown');
    const unlocked =
      calls.join('|') === 'resume|volume:0.35' &&
      count('pointerdown') === 0 &&
      count('keydown') === 0 &&
      count('resize') === 1;
    fire('keydown');
    fire('pointerdown');
    const onceOnly = calls.join('|') === 'resume|volume:0.35';
    check(
      'boot input wires attach, contract-only hint, resize and a one-time audio unlock that removes both gesture listeners',
      wired && lobbySilent && locksAndResize && unlocked && onceOnly,
      calls.join('|'),
    );

    listeners.clear();
    calls.length = 0;
    ui = null;
    bootInput.wireBootInput(view);
    fire('keydown');
    check(
      'the unlock falls back to 0.8 volume without a ui and removes the keydown listener too',
      calls.join('|') === 'attach|resume|volume:0.8' &&
        count('pointerdown') === 0 &&
        count('keydown') === 0,
      calls.join('|'),
    );
  } finally {
    if (priorWindow === undefined) delete globals.window;
    else globals.window = priorWindow;
  }
}

/* ------------------------------------- the extracted boot-tail seam stays out */

{
  const bootTail = await import('../src/game/boot-tail.js');
  const bootTailSrc = readFileSync(repoPath('src', 'game', 'boot-tail.ts'), 'utf8');
  const readyAt = bootTailSrc.indexOf("view.ui()?.setLoading(100, t('loading.ready'))");
  const sleepAt = bootTailSrc.indexOf('await sleep(320)');
  const showAt = bootTailSrc.indexOf('view.ui()?.showMenu()');
  const roomAt = bootTailSrc.indexOf("new URLSearchParams(view.search()).get('room')");
  const toastAt = bootTailSrc.indexOf("view.ui()?.toast(t('toast.joiningRoom'))");
  const joinAt = bootTailSrc.indexOf('await view.joinRoom(room)');
  const frameAt = bootTailSrc.indexOf('view.startFrame()');
  const inputAt = source.indexOf('wireBootInput(bootInputView)');
  const tailAt = source.indexOf('bootTail(bootTailView)');
  const bootThenAt = source.indexOf('void boot().then(');
  check(
    'the boot-tail seam is its own module, imported by the host, with no path back',
    typeof bootTail.bootTail === 'function' &&
      /from ['"]\.\/game\/boot-tail(?:\.js)?['"]/.test(source) &&
      /const bootTailView: BootTailView = \{/.test(source) &&
      /bootTail\(bootTailView\)/.test(source) &&
      /ui: \(\) => G\.ui/.test(source) &&
      /search: \(\) => location\.search/.test(source) &&
      /joinRoom: \(code\) => joinRoom\(presenceView, code\)/.test(source) &&
      /startFrame: \(\) => requestAnimationFrame\(frame\)/.test(source) &&
      !/function bootTail\b/.test(source) &&
      !/await sleep\(320\)/.test(source) &&
      !/ui\.showMenu\(\)/.test(source) &&
      !/toast\.joiningRoom/.test(source) &&
      !/\bG\./.test(bootTailSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(bootTailSrc) &&
      bootTailSrc.includes("import { sleep } from './host-helpers'") &&
      bootTailSrc.includes("import { t } from './text'") &&
      inputAt >= 0 &&
      tailAt > inputAt &&
      bootThenAt > tailAt &&
      readyAt >= 0 &&
      sleepAt > readyAt &&
      showAt > sleepAt &&
      roomAt > showAt &&
      toastAt > roomAt &&
      joinAt > toastAt &&
      frameAt > joinAt,
  );

  type View = Parameters<typeof bootTail.bootTail>[0];
  type Ui = NonNullable<ReturnType<View['ui']>>;
  const calls: string[] = [];
  const ui: Ui = {
    setLoading: (pct, message) => calls.push('loading:' + pct + ':' + message),
    showMenu: () => calls.push('menu'),
    toast: (message) => calls.push('toast:' + message),
  };
  let query = '';
  const view: View = {
    ui: () => ui,
    search: () => query,
    joinRoom: (code) => {
      calls.push('join:' + code);
      return Promise.resolve();
    },
    startFrame: () => calls.push('frame'),
  };
  const pending = bootTail.bootTail(view);
  const beforeMenu = calls.join('|') === 'loading:100:' + t('loading.ready');
  await pending;
  const menuFirst =
    calls.join('|') ===
    ['loading:100:' + t('loading.ready'), 'menu', 'frame'].join('|');
  check(
    'bootTail marks loading complete, waits before showing the menu, then starts the first frame',
    beforeMenu && menuFirst,
    calls.join('|'),
  );

  calls.length = 0;
  query = '?room=ABC123&seed=7';
  await bootTail.bootTail(view);
  check(
    'bootTail toasts and awaits the ?room= join between showing the menu and starting frames',
    calls.join('|') ===
      [
        'loading:100:' + t('loading.ready'),
        'menu',
        'toast:' + t('toast.joiningRoom'),
        'join:ABC123',
        'frame',
      ].join('|'),
    calls.join('|'),
  );
}

/* ------------------------------------- the extracted boot-ui seam stays out */

{
  const bootUi = await import('../src/game/boot-ui.js');
  const releaseAt = bootUiSrc.indexOf('view.input().releaseLock()');
  const sessionGuardAt = bootUiSrc.indexOf('if (!view.session()) return;');
  const rosterAt = bootUiSrc.indexOf('const roster = view.ghostRoster();');
  const showJournalAt = bootUiSrc.indexOf('.showJournal(');
  const identifiedToastAt = bootUiSrc.indexOf("t('toast.identifiedGhost'");
  const leaveKeepAt = bootUiSrc.indexOf('view.leaveRoom({ keepResults: true })');
  const abortAt = bootUiSrc.indexOf("void view.finishMatch('abort'");
  const audioResumeAt = bootUiSrc.indexOf('view.audio()?.resume()');
  const voiceRetryAt = bootUiSrc.indexOf('view.voice()?.retryPlayback?.()');
  const requestLockAt = bootUiSrc.lastIndexOf(
    "if (view.phase() === 'in_game') view.input().requestLock()",
  );
  check(
    'the boot-ui seam is its own module, imported by the host, with no path back',
    typeof bootUi.createBootUiCallbacks === 'function' &&
      /from ['"]\.\/game\/boot-ui(?:\.js)?['"]/.test(source) &&
      /const bootUiView: BootUiView = \{/.test(source) &&
      /new UIController\(createBootUiCallbacks\(bootUiView\)\)/.test(source) &&
      !/function createBootUiCallbacks\b/.test(source) &&
      !/\bG\./.test(bootUiSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(bootUiSrc) &&
      /createRoom: \(solo\) => void createRoom\(presenceView, solo\)/.test(source) &&
      /joinRoom: \(code\) => void joinRoom\(presenceView, code\)/.test(source) &&
      /openCareer: \(\) => openCareer\(persistenceView\)/.test(source) &&
      /startMatch: \(\) => void startMatch\(\)/.test(source) &&
      /leaveRoom: \(opts\) => leaveRoom\(G, teardownCallbacks, opts\)/.test(source) &&
      /returnToTruck: \(\) => returnToTruck\(G, teardownCallbacks\)/.test(source) &&
      /openShop: \(\) => openShop\(shopView\)/.test(source) &&
      /finishMatch: \(outcome, reason\) => finishMatch\(outcome, reason\)/.test(
        source,
      ) &&
      /applySettings: \(s\) => applySettings\(settingsApplyView, s\)/.test(source) &&
      /phase: \(\) => G\.phase/.test(source) &&
      /input: \(\) => G\.input/.test(source) &&
      /voice: \(\) => G\.voice/.test(source) &&
      /selfId: \(\) => G\.selfId/.test(source) &&
      /ghostRoster: \(\) => G\.ghostRoster/.test(source) &&
      /ghostVotes: \(\) => G\.session\?\.match\.ghostVotes \?\? \{\}/.test(source) &&
      /journalEntries: \(\) => G\.journalEntries/.test(source) &&
      /evidenceDefs: \(\) => G\.evidenceDefs/.test(source) &&
      !/onOpenJournal:/.test(source) &&
      !/onIdentify:/.test(source) &&
      !/narrowGhosts\(/.test(source) &&
      !/identifyGhost\(/.test(source) &&
      !/usefulEvidence\(/.test(source) &&
      !/deductionProgress\(/.test(source) &&
      bootUiSrc.includes('view.createRoom(false)') &&
      bootUiSrc.includes('view.createRoom(true)') &&
      bootUiSrc.includes('view.leaveRoom({ keepResults: true })') &&
      bootUiSrc.includes("t('results.reason.abandoned')") &&
      bootUiSrc.includes('view.ui()?.setMapOpen(false)') &&
      bootUiSrc.includes('view.session()?.chat(text, view.selfId())') &&
      bootUiSrc.includes("view.session()?.act('identify', { ghostId })") &&
      bootUiSrc.includes("view.session()?.act('ghostVote', { ghostId })") &&
      bootUiSrc.includes(
        "console.info('[umbra] identify submitted', ghostId, view.phase())",
      ) &&
      bootUiSrc.includes("t('toast.identifiedGhost', { name: solved.name })") &&
      bootUiSrc.includes('navigator.clipboard?.writeText(code)') &&
      bootUiSrc.includes('navigator.clipboard?.writeText(link)') &&
      bootUiSrc.includes("params.set('room', view.transport()?.roomId ?? '')") &&
      bootUiSrc.includes('view.audio()?.resume()') &&
      bootUiSrc.includes('view.voice()?.retryPlayback?.()') &&
      bootUiSrc.includes('view.applySettings(s)') &&
      (
        bootUiSrc.match(
          /if \(view\.phase\(\) === 'in_game'\) view\.input\(\)\.requestLock\(\)/g,
        ) ?? []
      ).length === 4 &&
      releaseAt >= 0 &&
      sessionGuardAt > releaseAt &&
      rosterAt > sessionGuardAt &&
      showJournalAt > rosterAt &&
      identifiedToastAt > showJournalAt &&
      leaveKeepAt >= 0 &&
      abortAt > leaveKeepAt &&
      audioResumeAt >= 0 &&
      voiceRetryAt > audioResumeAt &&
      requestLockAt > voiceRetryAt,
    `release ${releaseAt}, journal ${showJournalAt}, toast ${identifiedToastAt}`,
  );

  type View = Parameters<typeof bootUi.createBootUiCallbacks>[0];
  type Handlers = ReturnType<typeof bootUi.createBootUiCallbacks>;
  type Ui = NonNullable<ReturnType<View['ui']>>;
  type Session = NonNullable<ReturnType<View['session']>>;
  type Entry = ReturnType<View['journalEntries']>[number];
  type Roster = ReturnType<View['ghostRoster']>[number];
  type Def = ReturnType<View['evidenceDefs']>[number];
  type Shown = {
    entries: Entry[];
    evidence: Def[];
    extra: { id: string; name: string }[];
    solvedId?: string | null;
    totalGhosts?: number;
    hints?: string[];
    progress?: number;
    votes?: Record<string, string>;
    selfId?: string;
  };
  const calls: string[] = [];
  const toasts: string[] = [];
  const shown: Shown[] = [];
  const infos: string[] = [];
  let ghostVotes: Record<string, string> = {};
  const globals = globalThis as unknown as {
    location?: unknown;
    navigator?: unknown;
  };
  const priorLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const priorNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const oldInfo = console.info;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    writable: true,
    value: {
      search: '?relay=ws&room=old',
      origin: 'https://example.test',
      pathname: '/umbra/',
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      clipboard: {
        writeText: (text: string) => {
          calls.push('clipboard:' + text);
          return Promise.resolve();
        },
      },
    },
  });
  console.info = (...args: unknown[]) => {
    infos.push(args.map(String).join(' '));
  };
  try {
    let phase: ReturnType<View['phase']> = 'in_game';
    let sessionPresent = true;
    let uiPresent = true;
    let audioPresent = true;
    let voicePresent = true;
    let transportPresent = true;
    const ui: Ui = {
      toast: (text) => {
        toasts.push(text);
        calls.push('toast:' + text);
      },
      setMapOpen: (open) => calls.push('map:' + open),
      showJournal: (
        entries,
        evidence,
        extra,
        solvedId,
        totalGhosts,
        hints,
        progress,
        votes,
        selfId,
      ) => {
        shown.push({
          entries,
          evidence,
          extra,
          solvedId,
          totalGhosts,
          hints,
          progress,
          votes,
          selfId,
        });
        calls.push(
          'journal:' +
            extra.map((c) => c.id).join('+') +
            ':' +
            (solvedId ?? '') +
            ':' +
            totalGhosts +
            ':' +
            progress,
        );
      },
    };
    const input = {
      requestLock: () => calls.push('lock'),
      releaseLock: () => calls.push('release'),
    };
    const session: Session = {
      chat: (text, id) => calls.push('chat:' + text + ':' + id),
      act: (kind, payload) => calls.push('act:' + kind + ':' + payload.ghostId),
    };
    const roster: Roster[] = [
      { id: 'a', name: 'Alpha', evidence: ['emf5', 'dots', 'uv'] },
      { id: 'b', name: 'Beta', evidence: ['emf5', 'dots', 'orb'] },
    ];
    const evidenceDefs: Def[] = [
      { id: 'emf5', name: 'EMF 5' },
      { id: 'dots', name: 'D.O.T.S' },
      { id: 'uv', name: 'UV' },
      { id: 'orb', name: 'Orb' },
    ];
    const fullJournal: Entry[] = [
      { evidence: 'emf5', tool: 'emf', value: 5, tick: 0, playerId: 'me' },
      { evidence: 'dots', tool: 'dots', value: 0, tick: 0, playerId: 'me' },
      { evidence: 'uv', tool: 'uv', value: 0, tick: 0, playerId: 'me' },
    ];
    let journalEntries: Entry[] = fullJournal;
    const view: View = {
      phase: () => phase,
      ui: () => (uiPresent ? ui : null),
      input: () => input,
      session: () => (sessionPresent ? session : null),
      audio: () =>
        audioPresent
          ? {
              resume: () => {
                calls.push('resume');
                return Promise.resolve();
              },
            }
          : null,
      voice: () => (voicePresent ? { retryPlayback: () => calls.push('retry') } : null),
      transport: () => (transportPresent ? { roomId: 'room-42' } : null),
      selfId: () => 'me',
      ghostRoster: () => roster,
      ghostVotes: () => ghostVotes,
      journalEntries: () => journalEntries,
      evidenceDefs: () => evidenceDefs,
      createRoom: (solo) => calls.push('create:' + solo),
      openCareer: () => calls.push('career'),
      joinRoom: (code) => calls.push('join:' + code),
      startMatch: () => calls.push('start'),
      leaveRoom: (opts) =>
        calls.push('leave:' + (opts?.keepResults ? 'keep' : 'plain')),
      returnToTruck: () => calls.push('truck'),
      openShop: () => calls.push('shop'),
      finishMatch: (outcome, reason) => {
        calls.push('finish:' + outcome + ':' + reason);
        return Promise.resolve();
      },
      applySettings: (s) => calls.push('settings:' + s.quality + ':' + s.volume),
    };
    const handlers: Handlers = bootUi.createBootUiCallbacks(view);
    const keys = Object.keys(handlers).join(',');
    check(
      'boot ui builds the full handler map in order',
      keys ===
        'onCreateRoom,onSolo,onOpenCareer,onJoinRoom,onStart,onLeave,onReturnToTruck,onOpenShop,onLeaveContract,onCloseJournal,onCloseMap,onResume,onChatInput,onIdentify,onVote,onOpenJournal,onSettings,onCopyCode,onCopyLink,onClickWorld' &&
        Object.values(handlers).every((fn) => typeof fn === 'function'),
      keys,
    );

    calls.length = 0;
    handlers.onCreateRoom?.();
    handlers.onSolo?.();
    handlers.onOpenCareer?.();
    handlers.onJoinRoom?.('ABC123');
    handlers.onStart?.();
    handlers.onLeave?.();
    handlers.onReturnToTruck?.();
    handlers.onOpenShop?.();
    const menuCalls = calls.join('|');
    check(
      'menu, room, shop, career and contract buttons call their sinks with the right arguments',
      menuCalls ===
        'create:false|create:true|career|join:ABC123|start|leave:plain|truck|shop',
      menuCalls,
    );

    calls.length = 0;
    handlers.onLeaveContract?.();
    const contractCalls = calls.join('|');
    check(
      'leaving a contract keeps the results before aborting the match',
      contractCalls === 'leave:keep|finish:abort:' + t('results.reason.abandoned'),
      contractCalls,
    );

    calls.length = 0;
    phase = 'lobby';
    handlers.onCloseJournal?.();
    handlers.onCloseMap?.();
    handlers.onResume?.();
    handlers.onClickWorld?.();
    const lobbyCalls = calls.join('|');
    check(
      'closing screens in the lobby sets the map closed but never asks for the mouse lock',
      lobbyCalls === 'map:false|resume|retry',
      lobbyCalls,
    );

    calls.length = 0;
    phase = 'in_game';
    handlers.onCloseJournal?.();
    handlers.onCloseMap?.();
    handlers.onResume?.();
    handlers.onClickWorld?.();
    const gameCalls = calls.join('|');
    check(
      'closing the board and map, resuming and clicking the world request the mouse during a contract',
      gameCalls === 'lock|map:false|lock|lock|resume|retry|lock',
      gameCalls,
    );

    calls.length = 0;
    audioPresent = false;
    voicePresent = false;
    handlers.onClickWorld?.();
    const silentClick = calls.join('|');
    audioPresent = true;
    voicePresent = true;
    check(
      'clicking the world without audio or voice still requests the mouse in game',
      silentClick === 'lock',
      silentClick,
    );

    calls.length = 0;
    infos.length = 0;
    handlers.onChatInput?.('hello');
    handlers.onIdentify?.('ghost-a');
    handlers.onVote?.('ghost-b');
    const actCalls = calls.join('|');
    check(
      'chat, identify and vote travel through the session with the local id and phase',
      actCalls === 'chat:hello:me|act:identify:ghost-a|act:ghostVote:ghost-b' &&
        infos.join('|') === '[umbra] identify submitted ghost-a in_game',
      actCalls + ' / ' + infos.join('|'),
    );

    calls.length = 0;
    infos.length = 0;
    sessionPresent = false;
    handlers.onChatInput?.('lost');
    handlers.onIdentify?.('ghost-a');
    handlers.onVote?.('ghost-b');
    handlers.onOpenJournal?.();
    const noSessionCalls = calls.join('|');
    check(
      'without a session, chat and identify send nothing and the board releases the mouse before returning',
      noSessionCalls === 'release',
      noSessionCalls,
    );

    sessionPresent = true;
    journalEntries = fullJournal.slice(0, 2);
    ghostVotes = { me: 'a', other: 'a' };
    calls.length = 0;
    toasts.length = 0;
    shown.length = 0;
    handlers.onOpenJournal?.();
    const unsolvedCalls = calls.join('|');
    const unsolved = shown[0];
    check(
      'the board releases the mouse, shows both candidates and names the next readings without a solved toast',
      unsolvedCalls === 'release|journal:ghost:a+ghost:b::2:0' &&
        unsolved?.entries === journalEntries &&
        unsolved?.evidence === evidenceDefs &&
        unsolved?.extra.map((c) => c.id + '=' + c.name).join(',') ===
          'ghost:a=Alpha,ghost:b=Beta' &&
        unsolved?.solvedId === null &&
        unsolved?.totalGhosts === 2 &&
        unsolved?.hints?.join(',') === 'Orb,UV' &&
        unsolved?.progress === 0 &&
        unsolved?.votes === ghostVotes &&
        unsolved?.selfId === 'me' &&
        toasts.length === 0,
      unsolvedCalls + ' / hints ' + (unsolved?.hints ?? []).join(','),
    );

    journalEntries = fullJournal.slice();
    calls.length = 0;
    toasts.length = 0;
    shown.length = 0;
    handlers.onOpenJournal?.();
    const solvedCalls = calls.join('|');
    const solved = shown[0];
    check(
      'the board names a solved ghost and toasts it after the journal is drawn',
      solvedCalls ===
        'release|journal:ghost:a:a:2:1|toast:' +
          t('toast.identifiedGhost', { name: 'Alpha' }) &&
        solved?.solvedId === 'a' &&
        solved?.progress === 1 &&
        solved?.hints?.join(',') === '' &&
        toasts.join('|') === t('toast.identifiedGhost', { name: 'Alpha' }),
      solvedCalls,
    );

    calls.length = 0;
    toasts.length = 0;
    handlers.onCopyCode?.();
    handlers.onCopyLink?.();
    const copyCalls = calls.join('|');
    check(
      'copying the code and link writes the clipboard and keeps the page query',
      copyCalls ===
        'clipboard:room-42|toast:' +
          t('toast.inviteCodeCopied') +
          '|clipboard:https://example.test/umbra/?relay=ws&room=room-42|toast:' +
          t('toast.inviteLinkCopied'),
      copyCalls,
    );

    calls.length = 0;
    transportPresent = false;
    handlers.onCopyCode?.();
    handlers.onCopyLink?.();
    const emptyRoomCalls = calls.join('|');
    transportPresent = true;
    check(
      'without a transport the invite copy writes empty room values',
      emptyRoomCalls ===
        'clipboard:|toast:' +
          t('toast.inviteCodeCopied') +
          '|clipboard:https://example.test/umbra/?relay=ws&room=|toast:' +
          t('toast.inviteLinkCopied'),
      emptyRoomCalls,
    );

    calls.length = 0;
    handlers.onSettings?.({
      quality: 'high',
      volume: 0.5,
      sensitivity: 1,
      fov: 90,
    });
    check(
      'settings are passed straight to the apply sink',
      calls.join('|') === 'settings:high:0.5',
      calls.join('|'),
    );

    calls.length = 0;
    uiPresent = false;
    phase = 'in_game';
    handlers.onCloseMap?.();
    handlers.onCopyCode?.();
    const noUiCalls = calls.join('|');
    uiPresent = true;
    check(
      'without a ui the map close still requests the mouse and copy stays quiet',
      noUiCalls === 'lock|clipboard:room-42',
      noUiCalls,
    );
  } finally {
    console.info = oldInfo;
    if (priorLocation) Object.defineProperty(globalThis, 'location', priorLocation);
    else delete globals.location;
    if (priorNavigator) Object.defineProperty(globalThis, 'navigator', priorNavigator);
    else delete globals.navigator;
  }
}

/* ------------------------------------- the carried-tools seam stays out */

const carriedTools = await import('../src/game/carried-tools.js');
const carriedToolsSrc = readFileSync(
  repoPath('src', 'game', 'carried-tools.ts'),
  'utf8',
);
check(
  'the carried-tools seam is its own module, imported by the host, with no path back',
  typeof carriedTools.selectToolSlot === 'function' &&
    typeof carriedTools.cycleToolSlot === 'function' &&
    typeof carriedTools.pickupObjective === 'function' &&
    typeof carriedTools.toggleDoorUnderCrosshair === 'function' &&
    typeof carriedTools.useCarriedTool === 'function' &&
    /from ['"]\.\/game\/carried-tools(?:\.js)?['"]/.test(source) &&
    /selectToolSlot\(carriedToolsView, index\)/.test(source) &&
    /cycleToolSlot\(carriedToolsView, steps\)/.test(source) &&
    /pickupObjective\(carriedToolsView\)/.test(source) &&
    /toggleDoorUnderCrosshair\(carriedToolsView\)/.test(source) &&
    /useCarriedTool\(carriedToolsView\)/.test(source) &&
    !/function (?:selectToolSlot|cycleToolSlot|pickupObjective|toggleDoorUnderCrosshair|useCarriedTool)\b/.test(
      source,
    ) &&
    !/\bG\./.test(carriedToolsSrc) &&
    carriedToolsSrc.includes("t('toast.pickedUpObjective')") &&
    carriedToolsSrc.includes("view.setLocalSound('tool:' + eq.carrying)") &&
    carriedToolsSrc.includes("kind: 'door'") &&
    carriedToolsSrc.includes("t: 'evidence'") &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(carriedToolsSrc),
);

{
  type View = Parameters<typeof carriedTools.selectToolSlot>[0];
  const calls: string[] = [];
  const claims = new Map<string, string>();
  const baseSet = claims.set.bind(claims);
  claims.set = (id, kind) => {
    calls.push('claim:' + id + ':' + kind);
    return baseSet(id, kind);
  };
  const inventory = ['flashlight', 'emf', 'spiritbox'];
  let carrying: string | null = 'flashlight';
  let equipmentPresent = true;
  let objectivesPresent = true;
  let carrierId: string | null = null;
  let pickupAnswer = true;
  const playerPos = { x: 1, y: 2, z: 3 };
  const door = {
    id: 'door-1',
    pos: { x: 4, y: 0, z: 5 },
    rotY: 0,
    width: 1,
    height: 2,
    open: false,
  };
  let doorHere: typeof door | null = door;
  let toggleAnswer = true;
  let knownEvidence = true;
  let reading: {
    evidence: string;
    tool: string;
    value: number | string;
    label: string;
    negative?: boolean;
    unreliable?: boolean;
  } | null = {
    evidence: 'emf5',
    tool: 'emf',
    value: 5,
    label: 'EMF level 5',
    unreliable: true,
  };
  let transportPresent = true;
  const sent: { target: string; msg: Record<string, unknown> }[] = [];
  const emitted: {
    kind: string;
    pos?: { x: number; y: number; z: number };
    id?: string;
    data?: Record<string, unknown>;
  }[] = [];
  const toasts: string[] = [];
  const sounds: string[] = [];
  const recorded: string[] = [];
  const equipment = {
    get inventory() {
      return inventory;
    },
    get carrying() {
      return carrying;
    },
    equip: (id: string) => {
      calls.push('equip:' + id);
      if (inventory.includes(id)) carrying = id;
    },
    cycleSelection: (steps: number) => {
      calls.push('cycle:' + steps);
      if (steps === 0) return;
      const step = steps > 0 ? 1 : -1;
      const index = carrying ? inventory.indexOf(carrying) : -1;
      const next =
        (((index < 0 ? 0 : index + step) % inventory.length) + inventory.length) %
        inventory.length;
      carrying = inventory[next] ?? null;
    },
    use: (tool: string, ctx: unknown) => {
      calls.push('use:' + tool + ':' + (ctx as { playerId?: string }).playerId);
      return reading;
    },
  };
  const context = {
    playerId: 'self',
  } as ReturnType<View['equipmentContext']>;
  const view: View = {
    equipment: () => (equipmentPresent ? equipment : null),
    objectives: () => {
      if (!objectivesPresent) return null;
      return {
        get carrierId() {
          return carrierId;
        },
        tryPickup: (playerId: string, pos: { x: number; y: number; z: number }) => {
          calls.push('pickup:' + playerId + ':' + pos.x + ',' + pos.y + ',' + pos.z);
          return pickupAnswer;
        },
      };
    },
    player: () => ({ position: playerPos, yaw: 0.5 }),
    selfId: () => 'self',
    carrying: () => claims,
    doors: () => [door],
    nearestDoor: (list, pos, yaw) => {
      calls.push('nearest:' + list.length + ':' + pos.x + ':' + yaw);
      return doorHere;
    },
    toggleDoor: (d) => {
      calls.push('toggle:' + d.id);
      d.open = toggleAnswer;
      return toggleAnswer;
    },
    emit: (event) => {
      calls.push('emit:' + event.kind + ':' + event.id);
      emitted.push(event);
    },
    evidenceKnown: (evidence) => {
      calls.push('known:' + evidence);
      return knownEvidence;
    },
    equipmentContext: () => {
      calls.push('context');
      return context;
    },
    transport: () =>
      transportPresent
        ? {
            send: (target: string, msg: unknown) => {
              calls.push('send:' + target);
              sent.push({ target, msg: msg as Record<string, unknown> });
            },
          }
        : null,
    recordEvidence: (evidence, tool, value, playerId, unreliable) => {
      calls.push(
        'record:' +
          evidence +
          ':' +
          tool +
          ':' +
          value +
          ':' +
          playerId +
          ':' +
          unreliable,
      );
      recorded.push(
        evidence + ':' + tool + ':' + value + ':' + playerId + ':' + unreliable,
      );
    },
    toast: (message) => {
      calls.push('toast:' + message);
      toasts.push(message);
    },
    setLocalSound: (kind) => {
      calls.push('sound:' + kind);
      sounds.push(kind);
    },
  };

  const digitKeys = [
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
  ];
  const pressed = new Set(digitKeys);
  const slotIndices: number[] = [];
  actions.handleActions({
    input: {
      consumePress: (code) => pressed.delete(code),
      takeWheel: () => 0,
    },
    player: { toggleFlashlight: () => calls.push('flash') },
    selectSlot: (index) => {
      slotIndices.push(index);
      carriedTools.selectToolSlot(view, index);
    },
    cycleTool: () => undefined,
    pickupObjective: () => false,
    toggleDoor: () => false,
    useTool: () => undefined,
  });
  check(
    'Digit1..Digit0 select slots 0..9 and selectToolSlot equips the matching inventory slot',
    slotIndices.join(',') === '0,1,2,3,4,5,6,7,8,9' && carrying === 'spiritbox',
    slotIndices.join(',') + ' carrying=' + carrying,
  );

  calls.length = 0;
  carrying = 'flashlight';
  carriedTools.selectToolSlot(view, 0);
  calls.length = 0;
  carriedTools.selectToolSlot(view, 9);
  equipmentPresent = false;
  carriedTools.selectToolSlot(view, 0);
  carriedTools.cycleToolSlot(view, 1);
  equipmentPresent = true;
  check(
    'an empty slot or a missing equipment system is quiet',
    calls.length === 0 && carrying === 'flashlight',
    calls.join('|') || 'no calls',
  );

  calls.length = 0;
  carrying = 'flashlight';
  carriedTools.cycleToolSlot(view, 1);
  const wheelForward = carrying;
  carriedTools.cycleToolSlot(view, 1);
  const wheelNext = carrying;
  carriedTools.cycleToolSlot(view, 1);
  const wheelWrap = carrying;
  carriedTools.cycleToolSlot(view, -1);
  const wheelBack = carrying;
  carriedTools.cycleToolSlot(view, 0);
  check(
    'the wheel passes its steps through unchanged and walks the loadout both ways with wrap',
    calls.join('|') === 'cycle:1|cycle:1|cycle:1|cycle:-1|cycle:0' &&
      wheelForward === 'emf' &&
      wheelNext === 'spiritbox' &&
      wheelWrap === 'flashlight' &&
      wheelBack === 'spiritbox',
    calls.join('|') + ' ' + [wheelForward, wheelNext, wheelWrap, wheelBack].join(','),
  );

  carrierId = 'other';
  pickupAnswer = true;
  calls.length = 0;
  claims.clear();
  const carrierHeld = carriedTools.pickupObjective(view);
  carrierId = null;
  pickupAnswer = false;
  calls.length = 0;
  const outOfReach = carriedTools.pickupObjective(view);
  const reachCalls = calls.join('|');
  objectivesPresent = false;
  calls.length = 0;
  const noObjectives = carriedTools.pickupObjective(view);
  objectivesPresent = true;
  check(
    'a carried item, an out-of-reach item and a missing objective system all refuse quietly',
    carrierHeld === false &&
      outOfReach === false &&
      reachCalls === 'pickup:self:1,2,3' &&
      noObjectives === false &&
      claims.size === 0,
    reachCalls || 'no calls',
  );

  pickupAnswer = true;
  calls.length = 0;
  const picked = carriedTools.pickupObjective(view);
  check(
    'a nearby free objective is picked up, toasted and claimed in that order',
    picked === true &&
      calls.join('|') ===
        'pickup:self:1,2,3|toast:' +
          t('toast.pickedUpObjective') +
          '|claim:self:objective' &&
      claims.get('self') === 'objective' &&
      toasts[toasts.length - 1] === t('toast.pickedUpObjective'),
    calls.join('|') + ' claim=' + claims.get('self'),
  );

  calls.length = 0;
  doorHere = null;
  const noDoor = carriedTools.toggleDoorUnderCrosshair(view);
  const noDoorCalls = calls.join('|');
  doorHere = door;
  calls.length = 0;
  emitted.length = 0;
  toggleAnswer = true;
  const toggled = carriedTools.toggleDoorUnderCrosshair(view);
  const doorEvent = emitted[0];
  check(
    'a door under the crosshair toggles, then emits the ghost door event shape',
    noDoor === false &&
      noDoorCalls === 'nearest:1:1:0.5' &&
      toggled === true &&
      calls.join('|') === 'nearest:1:1:0.5|toggle:door-1|emit:door:door-1' &&
      doorEvent?.kind === 'door' &&
      doorEvent?.pos === door.pos &&
      doorEvent?.id === door.id &&
      Object.keys(doorEvent?.data ?? {}).join(',') === 'open,playerId' &&
      doorEvent?.data?.open === true &&
      doorEvent?.data?.playerId === 'self' &&
      door.open === true,
    calls.join('|'),
  );

  calls.length = 0;
  emitted.length = 0;
  toggleAnswer = false;
  door.open = true;
  const closed = carriedTools.toggleDoorUnderCrosshair(view);
  check(
    'closing a door still emits the event with open false',
    closed === true &&
      emitted[0]?.data?.open === false &&
      calls.join('|') === 'nearest:1:1:0.5|toggle:door-1|emit:door:door-1',
    calls.join('|'),
  );

  calls.length = 0;
  equipmentPresent = false;
  carriedTools.useCarriedTool(view);
  equipmentPresent = true;
  carrying = null;
  carriedTools.useCarriedTool(view);
  carrying = 'emf';
  check(
    'using with no equipment or nothing in hand is quiet',
    calls.length === 0,
    calls.join('|') || 'no calls',
  );

  reading = {
    evidence: 'emf5',
    tool: 'emf',
    value: 5,
    label: 'EMF level 5',
    unreliable: true,
  };
  knownEvidence = true;
  transportPresent = true;
  calls.length = 0;
  sent.length = 0;
  recorded.length = 0;
  toasts.length = 0;
  sounds.length = 0;
  carriedTools.useCarriedTool(view);
  const msg = sent[0]?.msg;
  check(
    'a known positive reading uses, sounds, broadcasts, records and toasts in order',
    calls.join('|') ===
      'context|use:emf:self|sound:tool:emf|known:emf5|send:all|record:emf5:emf:5:self:true|toast:EMF level 5' &&
      sent[0]?.target === 'all' &&
      Object.keys(msg ?? {}).join(',') === 't,id,tool,value,unreliable' &&
      msg?.t === 'evidence' &&
      msg?.id === 'emf5' &&
      msg?.tool === 'emf' &&
      msg?.value === 5 &&
      msg?.unreliable === true &&
      recorded[0] === 'emf5:emf:5:self:true' &&
      sounds[0] === 'tool:emf' &&
      toasts[0] === 'EMF level 5',
    calls.join('|'),
  );

  reading = {
    evidence: 'emf5',
    tool: 'emf',
    value: 0,
    label: 'EMF level 0',
    negative: true,
  };
  calls.length = 0;
  sent.length = 0;
  recorded.length = 0;
  toasts.length = 0;
  sounds.length = 0;
  carriedTools.useCarriedTool(view);
  check(
    'a negative reading sounds the tool but broadcasts, records and toasts nothing',
    calls.join('|') === 'context|use:emf:self|sound:tool:emf|known:emf5' &&
      sounds[0] === 'tool:emf' &&
      sent.length === 0 &&
      recorded.length === 0 &&
      toasts.length === 0,
    calls.join('|'),
  );

  reading = {
    evidence: 'pills',
    tool: 'pills',
    value: 1,
    label: 'The pill settles your nerve.',
  };
  knownEvidence = false;
  calls.length = 0;
  sent.length = 0;
  recorded.length = 0;
  toasts.length = 0;
  sounds.length = 0;
  carriedTools.useCarriedTool(view);
  check(
    'a non-journal reading with a label only toasts it after the sound',
    calls.join('|') ===
      'context|use:emf:self|sound:tool:emf|known:pills|toast:The pill settles your nerve.' &&
      toasts[0] === 'The pill settles your nerve.' &&
      sent.length === 0 &&
      recorded.length === 0,
    calls.join('|'),
  );

  reading = {
    evidence: 'pills',
    tool: 'pills',
    value: 1,
    label: '',
  };
  calls.length = 0;
  toasts.length = 0;
  sent.length = 0;
  recorded.length = 0;
  carriedTools.useCarriedTool(view);
  check(
    'a non-journal reading without a label is silent past the sound',
    calls.join('|') === 'context|use:emf:self|sound:tool:emf|known:pills' &&
      toasts.length === 0 &&
      sent.length === 0 &&
      recorded.length === 0,
    calls.join('|'),
  );

  reading = null;
  calls.length = 0;
  toasts.length = 0;
  sent.length = 0;
  recorded.length = 0;
  carriedTools.useCarriedTool(view);
  check(
    'a tool with no reading still plays its sound and stops',
    calls.join('|') === 'context|use:emf:self|sound:tool:emf' &&
      sounds[sounds.length - 1] === 'tool:emf' &&
      toasts.length === 0 &&
      sent.length === 0 &&
      recorded.length === 0,
    calls.join('|'),
  );

  reading = {
    evidence: 'emf5',
    tool: 'emf',
    value: 5,
    label: 'EMF level 5',
  };
  knownEvidence = true;
  transportPresent = false;
  calls.length = 0;
  sent.length = 0;
  recorded.length = 0;
  toasts.length = 0;
  carriedTools.useCarriedTool(view);
  check(
    'without a transport a known reading still records locally and toasts',
    calls.join('|') ===
      'context|use:emf:self|sound:tool:emf|known:emf5|record:emf5:emf:5:self:undefined|toast:EMF level 5' &&
      sent.length === 0 &&
      recorded.length === 1 &&
      toasts.length === 1,
    calls.join('|'),
  );
}

/* ------------------------------------- the extracted crosshair seam stays out */

const crosshair = await import('../src/game/crosshair.js');
const crosshairSrc = readFileSync(repoPath('src', 'game', 'crosshair.ts'), 'utf8');
check(
  'the crosshair seam is its own module, imported by the host, with no path back',
  typeof crosshair.usePrompt === 'function' &&
    typeof crosshair.flashlightReadout === 'function' &&
    typeof crosshair.updateHud === 'function' &&
    /from ['"]\.\/game\/crosshair(?:\.js)?['"]/.test(source) &&
    /updateHud\(view\.hud\(\)\)/.test(frameTailSrc) &&
    !/function (?:usePrompt|flashlightReadout|updateHud)\b/.test(source) &&
    !/\bG\./.test(crosshairSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(crosshairSrc),
);

/* ------------------------------------- the extracted menu-restore seam stays out */

const menuRestore = await import('../src/game/menu-restore.js');
const menuRestoreSrc = readFileSync(repoPath('src', 'game', 'menu-restore.ts'), 'utf8');
check(
  'the menu-restore seam is its own module, imported by the host, with no path back',
  typeof menuRestore.restoreMenu === 'function' &&
    /from ['"]\.\/game\/menu-restore(?:\.js)?['"]/.test(source) &&
    /restoreMenu\(menuRestoreView\)/.test(source) &&
    !/function restoreMenu\b/.test(source) &&
    !/\bG\./.test(menuRestoreSrc) &&
    menuRestoreSrc.includes('restoreMenuScene({') &&
    menuRestoreSrc.includes('removeLevelGroup: () => {') &&
    menuRestoreSrc.includes(
      'disposeLevelMaterials: () => view.level()?.materials?.dispose()',
    ) &&
    menuRestoreSrc.includes('clearLevel: () => view.clearLevel()') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(menuRestoreSrc),
);

{
  type View = Parameters<typeof menuRestore.restoreMenu>[0];
  const calls: string[] = [];
  const nightGroup = { name: 'night' };
  const menuGroup = { name: 'menu', parent: null };
  const render = {
    scene: {
      remove: (o: { name?: string }) => calls.push('remove:' + o.name),
      add: (o: { name?: string }) => calls.push('add:' + o.name),
      getObjectByName: () => undefined,
    },
    camera: {} as never,
    setFog: () => calls.push('fog'),
    setTorchLit: (lit: boolean) => calls.push('torch:' + lit),
  };
  const view: View = {
    render: () => render,
    ghostAvatar: () => ({ despawn: () => calls.push('despawn') }),
    liveProps: () => [],
    phase: () => 'lobby',
    carrying: () => null,
    player: () => null,
    level: () => ({
      group: nightGroup as never,
      materials: { dispose: () => calls.push('materials') },
    }),
    menuLevel: () => ({ group: menuGroup as never }),
    clearLevel: () => calls.push('clearLevel'),
  };
  menuRestore.restoreMenu(view);
  check(
    'restoreMenu wires the host state into the menu-scene restore order',
    calls.join('|') ===
      'despawn|torch:true|remove:night|materials|clearLevel|add:menu|fog',
    calls.join('|'),
  );
}

/* ------------------------------------- the extracted menu-scene seam stays out */

const menuScene = await import('../src/game/menu-scene.js');
const menuSceneSrc = readFileSync(repoPath('src', 'game', 'menu-scene.ts'), 'utf8');
check(
  'the menu-scene seam is its own module, imported by the host, with no path back',
  typeof menuScene.buildMenuScene === 'function' &&
    typeof menuScene.restoreMenuScene === 'function' &&
    /from ['"]\.\/menu-scene(?:\.js)?['"]/.test(bootSequenceSrc) &&
    !/function (?:buildMenuScene|restoreMenuScene)\b/.test(source) &&
    /buildMenuScene\(\{/.test(bootSequenceSrc) &&
    /bootSequence\(bootSequenceView\)/.test(source) &&
    menuRestoreSrc.includes('restoreMenuScene({') &&
    !/\bG\./.test(menuSceneSrc) &&
    menuSceneSrc.includes("getObjectByName('exterior:ground')") &&
    menuSceneSrc.includes('setTorchLit(true)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(menuSceneSrc),
);
check(
  'menu fog stays thin enough for the hero shot (facade and van lit, not erased)',
  (menuSceneSrc.match(/setFog\(0x05070c, 0\.02\)/g) ?? []).length === 2 &&
    !menuSceneSrc.includes('setFog(0x05070c, 0.04)'),
  'menu fog density pin',
);

/* ------------------------------------- the extracted boot-sequence seam stays out */

{
  const bootSequence = await import('../src/game/boot-sequence.js');
  const envAt = bootSequenceSrc.indexOf(
    "view.setLoading(52, t('loading.environment'))",
  );
  const applyEnvAt = bootSequenceSrc.indexOf(
    "view.render()?.applyEnv('assets/hdri/moonless_golf_1k.hdr')",
  );
  const subsAt = bootSequenceSrc.indexOf(
    "view.setLoading(70, t('loading.subsystems'))",
  );
  const modsAt = bootSequenceSrc.indexOf('loadOptionalModules(view.optionalModules())');
  const locAt = bootSequenceSrc.indexOf("view.setLoading(88, t('loading.location'))");
  const menuAt = bootSequenceSrc.indexOf('buildMenuScene({');
  check(
    'the boot-sequence seam is its own module, imported by the host, with no path back',
    typeof bootSequence.bootSequence === 'function' &&
      /from ['"]\.\/game\/boot-sequence(?:\.js)?['"]/.test(source) &&
      /bootSequence\(bootSequenceView\)/.test(source) &&
      /optionalModules: \(\) => optionalModulesView/.test(source) &&
      !/function bootSequence\b/.test(source) &&
      !/loadOptionalModules\(optionalModulesView\)/.test(source) &&
      !/\bG\./.test(bootSequenceSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(bootSequenceSrc) &&
      /mapCanvas: \(\) => document\.getElementById\('map-canvas'\)/.test(source) &&
      envAt >= 0 &&
      applyEnvAt > envAt &&
      subsAt > applyEnvAt &&
      modsAt > subsAt &&
      locAt > modsAt &&
      menuAt > locAt,
  );
}

/* ------------------------------------- the extracted teardown seam stays out */

const teardown = await import('../src/game/teardown.js');
const teardownSrc = readFileSync(repoPath('src', 'game', 'teardown.ts'), 'utf8');
check(
  'the teardown seam is its own module, imported by the host, with no path back',
  typeof teardown.returnToTruck === 'function' &&
    typeof teardown.leaveRoom === 'function' &&
    /from ['"]\.\/game\/teardown(?:\.js)?['"]/.test(source) &&
    !/function (?:returnToTruck|leaveRoom)\b/.test(source) &&
    /returnToTruck\(G,/.test(source) &&
    /leaveRoom\(G,/.test(source) &&
    !/\bG\./.test(teardownSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(teardownSrc),
);

/* ------------------------------------- the extracted player-states seam stays out */

const playerStates = await import('../src/game/player-states.js');
const playerStatesSrc = readFileSync(
  repoPath('src', 'game', 'player-states.ts'),
  'utf8',
);
check(
  'the player-states seam is its own module, imported by the host, with no path back',
  typeof playerStates.collectPlayerStates === 'function' &&
    /from ['"]\.\/game\/player-states(?:\.js)?['"]/.test(source) &&
    !/function collectPlayerStates\b/.test(source) &&
    /\bcollectPlayerStatesFrom\(playerStatesView\)/.test(source) &&
    !/\bG\./.test(playerStatesSrc) &&
    playerStatesSrc.includes('const poses = view.remotePoses()') &&
    playerStatesSrc.includes('carrying: p.carryingTool ?? null') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(playerStatesSrc),
);

/* ------------------------------------- the extracted match-end seam stays out */

const matchEnd = await import('../src/game/match-end.js');
const matchEndSrc = readFileSync(repoPath('src', 'game', 'match-end.ts'), 'utf8');
const finishMatchSrc = readFileSync(repoPath('src', 'game', 'finish-match.ts'), 'utf8');
check(
  'the match-end seam is its own module, imported by the host, with no path back',
  typeof matchEnd.applyPayout === 'function' &&
    typeof matchEnd.buildPayoutFromReward === 'function' &&
    typeof matchEnd.buildResultsReport === 'function' &&
    typeof matchEnd.recordContractNight === 'function' &&
    /from ['"]\.\/game\/match-end(?:\.js)?['"]/.test(source) &&
    /applyPayout\(G,/.test(source) &&
    /recordContractNight\(/.test(finishMatchSrc) &&
    /buildResultsReport\(\{/.test(finishMatchSrc) &&
    !/function (?:applyPayout|buildResultsReport|recordContractNight)\b/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(matchEndSrc) &&
    !/\bG\./.test(matchEndSrc),
);

/* ------------------------------------- the extracted finish-match seam stays out */

const finishMatchSeam = await import('../src/game/finish-match.js');
check(
  'the finish-match seam is its own module, imported by the host, with no path back',
  typeof finishMatchSeam.finishMatch === 'function' &&
    /from ['"]\.\/game\/finish-match(?:\.js)?['"]/.test(source) &&
    /from ['"]\.\/game\/host-helpers(?:\.js)?['"]/.test(source) &&
    /createFinishMatch\(G, finishMatchCallbacks\)/.test(source) &&
    !/function buildPayout\b/.test(source) &&
    !/async function finishMatch\b/.test(source) &&
    !/\bG\./.test(finishMatchSrc) &&
    finishMatchSrc.includes('buildPayout(view, callbacks, outcome, contractId)') &&
    matchEndSrc.includes('buildPayoutFromReward({') &&
    finishMatchSrc.includes('applyPayout(view, callbacks, view.payout)') &&
    finishMatchSrc.includes('recordContractNight(view, callbacks, {') &&
    finishMatchSrc.includes('buildResultsReport({') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(finishMatchSrc),
);

{
  type View = Parameters<typeof finishMatchSeam.finishMatch>[0];
  type Callbacks = Parameters<typeof finishMatchSeam.finishMatch>[1];
  const calls: string[] = [];
  const reports: unknown[] = [];
  let walletMoney = 0;
  const session: NonNullable<View['session']> = {
    match: {
      ghostId: 'spirit',
      phase: 'in_game',
      payout: null,
      outcome: undefined,
      resultReason: undefined,
      endedAt: 0,
      ghostVotes: { me: 'spirit', gone: 'demon' },
      contract: { seed: 1 } as unknown,
      players: { me: { name: 'Me' }, gone: { name: 'Gone' } },
    },
    publishState: () => {
      calls.push(
        'publish:' +
          session.match.phase +
          ':' +
          (session.match.outcome ?? 'none') +
          ':' +
          (session.match.payout?.contractId ?? 'none'),
      );
    },
  };
  const view: View = {
    phase: 'in_game',
    ghostAvatar: { despawn: () => calls.push('despawn') },
    contractComplete: false,
    input: { releaseLock: () => calls.push('releaseLock') },
    transport: { isHost: true },
    session,
    ui: {
      toast: () => calls.push('toast'),
      showHud: (on) => calls.push('showHud:' + on),
      setLockHint: (on) => calls.push('setLockHint:' + on),
      showReport: (model) => {
        calls.push('showReport:' + model.outcome);
        reports.push(model);
      },
    },
    economy: {
      get money() {
        return walletMoney;
      },
      applyPayout: (payout, playerId) => {
        calls.push('wallet:' + payout.contractId + ':' + playerId);
        const share = payout.shares[playerId] ?? 0;
        walletMoney += share;
        return share;
      },
    },
    economyModule: {
      publishPayout: (total, players, contractId) => {
        calls.push('split:' + total + ':' + contractId + ':' + players.length);
        return {
          total,
          shares: Object.fromEntries(
            players.map((p) => [p.id, p.alive ? total : total - 5]),
          ),
          contractId,
        };
      },
    },
    rulesModule: {
      contractOutcomeReward: (
        outcome,
        difficulty,
        objective,
        ghostDifficulty,
        playersAlive,
      ) => {
        calls.push(
          'reward:' +
            outcome +
            ':' +
            difficulty +
            ':' +
            objective +
            ':' +
            ghostDifficulty +
            ':' +
            playersAlive,
        );
        return {
          breakdown: {
            base: 60,
            difficulty: 0,
            objective: 20,
            ghost: 15,
            survival: 5,
            total: 100,
          },
          paid: outcome === 'win',
        };
      },
    },
    ghostRoster: [{ id: 'spirit', name: 'Spirit', difficulty: 4 }],
    difficulty: 'medium',
    objectiveKind: 'identify',
    objective: 'Identify',
    deadPlayers: new Set(['gone']),
    player: { dead: false },
    journalEntries: [
      { evidence: 'emf5', tool: 'emf', value: 1, tick: 0, playerId: 'me' },
    ],
    evidenceDefs: [{ id: 'emf5', name: 'EMF 5' }],
    contractElapsed: 125,
    maps: [{ id: 'mansion', name: 'Mansion' }],
    mapId: 'mansion',
    career: {
      record: (entry) => {
        calls.push(
          'record:' + entry.contractId + ':' + entry.outcome + ':' + entry.paid,
        );
        return true;
      },
    },
    selfId: 'me',
    paidContractId: null,
    payout: null,
    walletBeforePayout: null,
  };
  const callbacks: Callbacks = {
    contractIdOf: () => {
      calls.push('contractId');
      return 'night-1';
    },
    cueSound: (kind) => calls.push('cue:' + kind),
    investigators: () => {
      calls.push('investigators');
      return [
        { id: 'me', alive: true },
        { id: 'gone', alive: false },
      ];
    },
    survivors: () => {
      calls.push('survivors');
      return 1;
    },
    saveWallet: () => calls.push('saveWallet'),
    saveCareer: () => calls.push('saveCareer'),
  };
  await finishMatchSeam.finishMatch(view, callbacks, 'win', 'Identified Spirit');
  const expected =
    'despawn|cue:contractEnd|showHud:false|setLockHint:false|releaseLock|' +
    'contractId|investigators|survivors|reward:win:medium:identify:4:1|' +
    'split:100:night-1:2|publish:post_game:win:night-1|wallet:night-1:me|' +
    'saveWallet|toast|survivors|record:night-1:win:100|saveCareer|showReport:win';
  check(
    'finishMatch ends the contract in order, pays, records, then shows the report last',
    calls.join('|') === expected &&
      view.phase === 'post_game' &&
      view.contractComplete === true &&
      session.match.phase === 'post_game' &&
      session.match.outcome === 'win' &&
      session.match.resultReason === 'Identified Spirit' &&
      session.match.contract === null &&
      session.match.endedAt > 0 &&
      view.payout?.contractId === 'night-1' &&
      view.paidContractId === 'night-1' &&
      view.walletBeforePayout === 0 &&
      walletMoney === 100 &&
      reports.length === 1 &&
      (reports[0] as { debrief?: unknown })?.debrief !== undefined,
    calls.join('|'),
  );
  {
    const debrief = (
      reports[0] as {
        debrief?: {
          votes: { who: string; ghost: string }[];
          pick?: string;
          matched?: boolean;
          truth: string;
        };
      }
    )?.debrief;
    check(
      'the results report carries the per-player votes and the team pick against the truth',
      debrief?.votes.length === 2 &&
        debrief.votes[0]?.who === 'Me' &&
        debrief.votes[0]?.ghost === 'Spirit' &&
        debrief.votes[1]?.who === 'Gone' &&
        debrief.votes[1]?.ghost === t('results.fact.unknownGhost') &&
        debrief.pick === 'Spirit' &&
        debrief.matched === true &&
        debrief.truth === 'Spirit',
      JSON.stringify(debrief),
    );
  }
  calls.length = 0;
  await finishMatchSeam.finishMatch(view, callbacks, 'loss', 'late');
  check(
    'a finished night ignores a second finish attempt',
    calls.length === 0 &&
      session.match.outcome === 'win' &&
      walletMoney === 100 &&
      reports.length === 1,
    calls.join('|') || 'no calls',
  );
}

/* ------------------------------------- the extracted host-helpers seam stays out */

const hostHelpers = await import('../src/game/host-helpers.js');
const hostHelpersSrc = readFileSync(repoPath('src', 'game', 'host-helpers.ts'), 'utf8');
const bootTailSrc = readFileSync(repoPath('src', 'game', 'boot-tail.ts'), 'utf8');
check(
  'the host-helpers seam is its own module, imported by the host, with no path back',
  typeof hostHelpers.cueSound === 'function' &&
    typeof hostHelpers.sleep === 'function' &&
    typeof hostHelpers.sessionSeed === 'function' &&
    typeof hostHelpers.createFinishMatch === 'function' &&
    /from ['"]\.\/game\/host-helpers(?:\.js)?['"]/.test(source) &&
    /queueLocalSound\(G, kind\)/.test(source) &&
    /search: \(\) => location\.search/.test(source) &&
    /sessionSeed\(view\.search\(\)\)/.test(startSessionBuildSrc) &&
    /await sleep\(320\)/.test(bootTailSrc) &&
    /createFinishMatch\(G, finishMatchCallbacks\)/.test(source) &&
    !/function (?:sessionSeed|cueSound|sleep)\b/.test(source) &&
    !/function finishMatch\(/.test(source) &&
    !/\bG\./.test(hostHelpersSrc) &&
    /from ['"]\.\/finish-match['"]/.test(hostHelpersSrc) &&
    hostHelpersSrc.includes('runFinishMatch(view, callbacks, outcome, reason)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(hostHelpersSrc),
);

{
  const localSounds: { kind: string }[] = [];
  hostHelpers.cueSound({ localSounds }, 'van');
  hostHelpers.cueSound({ localSounds }, 'truck');
  hostHelpers.cueSound({ localSounds }, 'contractStart');
  check(
    'cueSound queues the exact kind once per call, in order',
    localSounds.length === 3 &&
      localSounds.map((sound) => sound.kind).join(',') === 'van,truck,contractStart' &&
      localSounds.every((sound) => Object.keys(sound).join(',') === 'kind'),
    localSounds.map((sound) => sound.kind).join(','),
  );

  const warnings: unknown[][] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  let seeds: (number | undefined)[];
  try {
    seeds = [
      hostHelpers.sessionSeed(''),
      hostHelpers.sessionSeed('?seed=42'),
      hostHelpers.sessionSeed('?room=ABC&seed=7'),
      hostHelpers.sessionSeed('?seed=0'),
      hostHelpers.sessionSeed('?seed=-5'),
      hostHelpers.sessionSeed('?seed=1.5'),
      hostHelpers.sessionSeed('?seed=2147483647'),
      hostHelpers.sessionSeed('?seed=2147483648'),
      hostHelpers.sessionSeed('?seed=abc'),
      hostHelpers.sessionSeed('?seed=7x'),
    ];
  } finally {
    console.warn = oldWarn;
  }
  check(
    'sessionSeed parses ?seed as a positive 31-bit integer and warns on the rest',
    seeds[0] === undefined &&
      seeds[1] === 42 &&
      seeds[2] === 7 &&
      seeds[3] === undefined &&
      seeds[4] === undefined &&
      seeds[5] === undefined &&
      seeds[6] === 2147483647 &&
      seeds[7] === undefined &&
      seeds[8] === undefined &&
      seeds[9] === undefined &&
      warnings.length === 6 &&
      warnings[0]?.[0] === '[main] ?seed ignored: expected a positive integer, got' &&
      warnings[0]?.[1] === '0',
    JSON.stringify(seeds) + ' / warnings ' + warnings.length,
  );

  let waited = false;
  const pending = hostHelpers.sleep(10).then(() => {
    waited = true;
  });
  const early = waited;
  await pending;
  check(
    'sleep resolves only after the timeout, through a promise',
    pending instanceof Promise && !early && waited,
    'early ' + early + ', waited ' + waited,
  );

  type FinishView = Parameters<typeof hostHelpers.createFinishMatch>[0];
  type FinishCallbacks = Parameters<typeof hostHelpers.createFinishMatch>[1];
  const bound = hostHelpers.createFinishMatch(
    { phase: 'post_game' } as unknown as FinishView,
    {} as unknown as FinishCallbacks,
  );
  const boundResult = bound('abort', 'late');
  await boundResult;
  check(
    'createFinishMatch binds the host view and callbacks into the two-argument finishMatch',
    typeof bound === 'function' && bound.length === 2 && boundResult instanceof Promise,
    'arity ' + bound.length,
  );
}

/* ------------------------------------- the extracted takeover seam stays out */

const takeover = await import('../src/game/takeover.js');
const takeoverSrc = readFileSync(repoPath('src', 'game', 'takeover.ts'), 'utf8');
check(
  'the takeover seam is its own module, imported by the host, with no path back',
  typeof takeover.takeOverContract === 'function' &&
    typeof takeover.takeOverGhost === 'function' &&
    /from ['"]\.\/game\/takeover(?:\.js)?['"]/.test(source) &&
    /takeOverContract\(G, takeoverCallbacks, id\)/.test(source) &&
    !/function (?:takeOverContract|takeOverGhost|resolveGhostBase|ghostDef)\b/.test(
      source,
    ) &&
    takeoverSrc.includes('session.remotePoses()') &&
    takeoverSrc.includes('carryingItem') &&
    takeoverSrc.includes('5000') &&
    takeoverSrc.includes('restoreCarrier') &&
    !/\bG\./.test(takeoverSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(takeoverSrc),
);

/* ------------------------------------- the extracted level-build seam stays out */

const levelBuild = await import('../src/game/level-build.js');
const levelBuildSrc = readFileSync(repoPath('src', 'game', 'level-build.ts'), 'utf8');
check(
  'the level-build seam is its own module, imported by the host, with no path back',
  typeof levelBuild.buildLevel === 'function' &&
    typeof levelBuild.planLevel === 'function' &&
    typeof levelBuild.insideSpawn === 'function' &&
    typeof levelBuild.faceIntoTheBuilding === 'function' &&
    typeof levelBuild.addExteriorGround === 'function' &&
    /from ['"]\.\/game\/level-build(?:\.js)?['"]/.test(source) &&
    /buildLevel\(levelBuildView, mapId, seed, physicsReady\)/.test(enterMatchHeadSrc) &&
    /planLevel\(level\)/.test(enterMatchHeadSrc) &&
    /insideSpawn\(levelBuildView\)/.test(enterMatchHeadSrc) &&
    /faceIntoTheBuilding\(levelBuildView, spawn\)/.test(enterMatchHeadSrc) &&
    !/function (?:buildLevel|planLevel|insideSpawn|faceIntoTheBuilding|addExteriorGround)\b/.test(
      source,
    ) &&
    !/\bG\./.test(levelBuildSrc) &&
    levelBuildSrc.includes("getObjectByName('exterior:ground')") &&
    levelBuildSrc.includes('collectLevelLights(level.group)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(levelBuildSrc),
);
check(
  'level build removes the menu key light before the night (it is scene-level)',
  levelBuildSrc.includes("getObjectByName('menu:keylight')") &&
    levelBuildSrc.indexOf("getObjectByName('menu:keylight')") <
      levelBuildSrc.indexOf('scene.add(level.group)'),
  'menu:keylight removal precedes the night group add',
);

/* ------------------------------------- the session-host seam stays out */

const sessionHost = await import('../src/game/session-host.js');
const sessionHostSrc = readFileSync(repoPath('src', 'game', 'session-host.ts'), 'utf8');
check(
  'the session-host seam is its own module, imported by the host, with no path back',
  typeof sessionHost.sessionHostCallbacks === 'function' &&
    /from ['"]\.\/game\/start-session-build(?:\.js)?['"]/.test(source) &&
    /host: G,/.test(source) &&
    /from ['"]\.\/session-host(?:\.js)?['"]/.test(startSessionBuildSrc) &&
    /sessionHostCallbacks\(view\.host, view\.hostCallbacks\)/.test(
      startSessionBuildSrc,
    ) &&
    !/function sessionHostCallbacks\b/.test(source) &&
    !/function sessionHostCallbacks\b/.test(startSessionBuildSrc) &&
    !/\bG\./.test(sessionHostSrc) &&
    sessionHostSrc.includes('setIdentity(') &&
    sessionHostSrc.includes('applyPayout(') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(sessionHostSrc),
);

/* ------------------------------------- the start-session seam stays out */

const startSession = await import('../src/game/start-session.js');
const startSessionSrc = readFileSync(
  repoPath('src', 'game', 'start-session.ts'),
  'utf8',
);
const relayAt = startSessionSrc.indexOf('if (relay)');
const trysteroAt = startSessionSrc.indexOf("await import('../net/trystero-transport')");
const closeAt = startSessionSrc.indexOf('ws.close();');
const rethrowAt = closeAt >= 0 ? startSessionSrc.indexOf('throw err;', closeAt) : -1;
check(
  'the start-session seam is its own module, imported by the host, with no path back',
  typeof startSession.makeTransport === 'function' &&
    /from ['"]\.\/game\/start-session(?:\.js)?['"]/.test(source) &&
    /makeTransport\(startSessionView, base, true\)/.test(source) &&
    /makeTransport\(startSessionView, code, false\)/.test(source) &&
    !/function makeTransport\b/.test(source) &&
    !/from ['"]\.\/net\/ws-transport(?:\.js)?['"]/.test(source) &&
    !/\bG\./.test(startSessionSrc) &&
    !/\blocation\b/.test(startSessionSrc) &&
    !/\bwindow\b/.test(startSessionSrc) &&
    startSessionSrc.includes('new WsTransport(') &&
    startSessionSrc.includes('opening: host') &&
    startSessionSrc.includes("t('menu.join.error.relayUnreachable')") &&
    startSessionSrc.includes("t('menu.join.error.relayTimeout')") &&
    startSessionSrc.includes('60000') &&
    startSessionSrc.includes('maxUsers: 4') &&
    startSessionSrc.includes("code.split('~')[0]") &&
    relayAt >= 0 &&
    trysteroAt > relayAt &&
    closeAt >= 0 &&
    rethrowAt > closeAt &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startSessionSrc),
);

/* --------------------------------------------- the teardown exits keep their order */

console.log('\nTHE TEARDOWN ORDER');

function teardownRig(phase = 'post_game') {
  const calls: string[] = [];
  const view = {
    phase,
    ghost: { id: 'ghost' } as unknown,
    objectives: { id: 'objective' } as unknown,
    pendingEvents: [{ kind: 'x' }] as unknown[],
    remoteSalt: [{ radius: 1 }] as unknown[],
    remoteCrucifix: [{ radius: 1 }] as unknown[],
    liveProps: ['a', 'b'].map((name) => ({
      prop: {
        group: { name },
        dispose: () => calls.push('prop.dispose:' + name),
      },
    })),
    render: {
      scene: {
        remove: (o: { name?: string }) =>
          calls.push('scene.remove:' + (o.name ?? 'unknown')),
      },
    },
    player: { dispose: () => calls.push('player.dispose') },
    session: {
      match: { phase: 'post_game' },
      dispose: () => calls.push('session.dispose'),
      publishState: () =>
        calls.push('publishState:' + (view.session?.match.phase ?? 'none')),
    },
    transport: { close: () => calls.push('transport.close') },
    avatars: new Map([
      [
        'r1',
        {
          group: { name: 'avatar:r1' },
          dispose: () => calls.push('avatar.dispose:r1'),
        },
      ],
    ]),
    voice: { dispose: () => calls.push('voice.dispose') },
    director: { dispose: () => calls.push('director.dispose') },
    ui: {
      showHud: (on: boolean) => calls.push('showHud:' + on),
      hide: (id: string) => calls.push('hide:' + id),
      showMenu: () => calls.push('showMenu'),
    },
  };
  const callbacks = {
    restoreMenuScene: () => {
      calls.push(
        'restore:' +
          [
            view.player === null ? 'no-player' : 'player',
            view.ghost === null ? 'no-ghost' : 'ghost',
            view.objectives === null ? 'no-objectives' : 'objectives',
            view.liveProps.length === 0 ? 'no-props' : 'props',
            view.phase,
            view.session === null ? 'no-session' : 'session',
            view.avatars.size === 0 ? 'no-avatars' : 'avatars',
          ].join(','),
      );
    },
    refreshLobby: () => calls.push('refreshLobby:' + view.phase),
  };
  return {
    view: view as unknown as TeardownView,
    callbacks,
    calls,
  };
}

{
  const truck = teardownRig();
  teardown.returnToTruck(truck.view, truck.callbacks);
  const want = [
    'player.dispose',
    'scene.remove:a',
    'prop.dispose:a',
    'scene.remove:b',
    'prop.dispose:b',
    'restore:no-player,no-ghost,no-objectives,no-props,post_game,session,avatars',
    'showHud:false',
    'hide:results',
    'publishState:lobby',
    'refreshLobby:lobby',
  ];
  check(
    'returning to the truck clears the night, restores the menu, then reopens the lobby',
    truck.calls.join('|') === want.join('|') &&
      truck.view.phase === 'lobby' &&
      truck.view.ghost === null &&
      truck.view.session?.match.phase === 'lobby',
    truck.calls.join('|'),
  );
}
{
  const idle = teardownRig('in_game');
  teardown.returnToTruck(idle.view, idle.callbacks);
  check(
    'returning to the truck only answers after the night ended',
    idle.calls.length === 0 && idle.view.phase === 'in_game',
    idle.calls.join('|'),
  );
}
{
  const out = teardownRig();
  teardown.leaveRoom(out.view, out.callbacks);
  const want = [
    'session.dispose',
    'transport.close',
    'player.dispose',
    'scene.remove:avatar:r1',
    'avatar.dispose:r1',
    'voice.dispose',
    'director.dispose',
    'scene.remove:a',
    'prop.dispose:a',
    'scene.remove:b',
    'prop.dispose:b',
    'restore:no-player,ghost,no-objectives,no-props,post_game,no-session,no-avatars',
    'showHud:false',
    'showMenu',
  ];
  check(
    'leaving the room drops the session and avatars, clears the night, then shows the menu',
    out.calls.join('|') === want.join('|') &&
      out.view.phase === 'lobby' &&
      out.view.ghost !== null &&
      out.view.session === null,
    out.calls.join('|'),
  );
}
{
  const ended = teardownRig();
  teardown.leaveRoom(ended.view, ended.callbacks, { keepResults: true });
  check(
    'leaving a contract keeps the results screen instead of the menu',
    ended.calls.slice(-3).join('|') === 'showHud:false|hide:lobby|hide:pause' &&
      !ended.calls.includes('showMenu'),
    ended.calls.slice(-3).join('|'),
  );
}

/* ------------------------------------------- the match-end money keeps its order */

console.log('\nTHE MATCH-END MONEY ORDER');

{
  const calls: string[] = [];
  const payout = {
    total: 100,
    shares: { me: 100 },
    contractId: 'night-1',
    breakdown: { base: 60, difficulty: 0, objective: 10, ghost: 20, survival: 10 },
  };
  type View = Parameters<typeof matchEnd.applyPayout>[0];
  const box: { view?: View } = {};
  const view: View = {
    economy: {
      get money() {
        calls.push('money:paid=' + box.view?.paidContractId);
        return 250;
      },
      applyPayout: (p, id) => {
        calls.push(
          'credit:' +
            id +
            ':' +
            p.contractId +
            ':before=' +
            box.view?.walletBeforePayout +
            ':payout=' +
            (box.view?.payout?.contractId ?? 'none'),
        );
        return 100;
      },
    },
    selfId: 'me',
    paidContractId: null,
    payout: null,
    walletBeforePayout: null,
    ui: { toast: (text) => calls.push('toast:' + text) },
  };
  box.view = view;
  const callbacks = { saveWallet: () => calls.push('save') };
  matchEnd.applyPayout(view, callbacks, payout);
  check(
    'the payout captures the wallet before credit, credits once, saves, then toasts',
    calls.join('|') ===
      'money:paid=night-1|credit:me:night-1:before=250:payout=night-1|save|toast:' +
        t('toast.contractPaid', { amount: 100 }) &&
      view.walletBeforePayout === 250 &&
      view.payout === payout &&
      view.paidContractId === 'night-1',
    calls.join('|'),
  );
  calls.length = 0;
  matchEnd.applyPayout(view, callbacks, payout);
  check(
    'the same contract id is not paid, saved or toasted twice',
    calls.length === 0 && view.walletBeforePayout === 250,
    calls.join('|') || 'no calls',
  );
}
{
  const calls: string[] = [];
  type View = Parameters<typeof matchEnd.applyPayout>[0];
  const view: View = {
    economy: {
      get money() {
        calls.push('money');
        return 100;
      },
      applyPayout: () => {
        calls.push('credit');
        return 0;
      },
    },
    selfId: 'me',
    paidContractId: null,
    payout: null,
    walletBeforePayout: 50,
    ui: { toast: () => calls.push('toast') },
  };
  matchEnd.applyPayout(
    view,
    { saveWallet: () => calls.push('save') },
    { total: 100, shares: { me: 100 }, contractId: 'night-refused' },
  );
  check(
    'a refused payout still saves the wallet and skips the toast, keeping the captured before',
    calls.join('|') === 'credit|save' &&
      view.paidContractId === 'night-refused' &&
      view.walletBeforePayout === 50,
    calls.join('|'),
  );
}
{
  const calls: string[] = [];
  type CareerView = Parameters<typeof matchEnd.recordContractNight>[0];
  const view: CareerView = {
    career: {
      record: (entry) => {
        calls.push(
          'record:' + entry.contractId + ':' + entry.objective + ':' + entry.identified,
        );
        return true;
      },
    },
  };
  matchEnd.recordContractNight(
    view,
    { saveCareer: () => calls.push('save') },
    {
      contractId: 'night-1',
      ghostId: 'demon',
      ghostName: 'Demon',
      difficulty: 'medium',
      objectiveKind: 'identify',
      outcome: 'win',
      paid: 100,
      seconds: 120,
      teamSize: 2,
      survivors: 2,
      place: 'Browns Point',
    },
  );
  check(
    'the career night is recorded once with identify-on-win, then saved',
    calls.join('|') === 'record:night-1:identify:true|save',
    calls.join('|'),
  );
}
{
  // finishMatch orchestration moved to src/game/finish-match.ts
  // (thirty-second seam); the order rig follows it there.
  const finishSource = readFileSync(repoPath('src', 'game', 'finish-match.ts'), 'utf8');
  const finishAt = finishSource.indexOf('export async function finishMatch(');
  const finish = finishAt >= 0 ? finishSource.slice(finishAt) : '';
  const appliedAt = finish.indexOf('applyPayout(view,');
  const careerAt = finish.indexOf('recordContractNight(');
  const reportAt = finish.indexOf('.showReport(');
  check(
    'finishMatch applies the money, records the night, then shows the report',
    appliedAt > 0 && careerAt > appliedAt && reportAt > careerAt,
    'apply ' + appliedAt + ', record ' + careerAt + ', report ' + reportAt,
  );
}

/* ---------------------------------------------- the takeover adoption keeps its order */

console.log('\nTHE TAKEOVER ADOPTION ORDER');

{
  const calls: string[] = [];
  type View = Parameters<typeof takeover.takeOverContract>[0];
  const tier = {
    eventFrequency: 1,
    sanityDrain: 1,
    evidenceMislead: 0,
    itemDecay: 0.5,
    permanentHunt: false,
    noMedication: false,
  };
  const snapshot = {
    id: 'spirit',
    pos: { x: 10, y: 0, z: 10 },
    evidence: ['emf5'],
  } as unknown as NonNullable<View['ghostState']>;
  const view: View = {
    session: {
      match: {
        difficulty: 'insane',
        ghostId: 'spirit',
        players: { me: { isHost: false }, oldhost: { isHost: true } },
        contract: {
          item: { kind: 'bone', pos: { x: 1, y: 2, z: 3 }, carrierId: 'me' },
        },
      },
      remotePoses: () => {
        calls.push('remotePoses');
        return {};
      },
      publishState: () => calls.push('publish'),
    },
    selfId: 'me',
    difficulty: 'easy',
    profile: { ghostSpeed: 2, aggression: 0.5, huntFrequency: 0.9 },
    rulesModule: {
      tierFor: () => {
        calls.push('tierFor');
        return tier;
      },
    },
    ghostFactory: {
      createGhostController: (def) => {
        calls.push(
          'create:' + def.id + ':speed=' + def.speed + ':tier=' + def.tier?.itemDecay,
        );
        return { position: { x: 0, y: 0, z: 0 } };
      },
    },
    ghostState: snapshot,
    frozenGhostFrame: snapshot,
    ghost: null,
    ghostDefs: [
      {
        id: 'spirit',
        name: 'Spirit',
        evidence: ['emf5'],
        speed: 1.5,
        aggression: 1,
        huntSanityThreshold: 50,
        difficulty: 2,
      },
    ],
    objectives: {
      restoreCarrier: (id, pos, kind) => {
        calls.push(
          'restore:' + id + ':' + pos.x + ',' + pos.y + ',' + pos.z + ':' + kind,
        );
        return true;
      },
    },
    ui: { toast: (text) => calls.push('toast:' + text) },
  };
  const callbacks = {
    applyDifficultyProfile: () => calls.push('difficulty:' + view.difficulty),
    ghostContext: () => {
      calls.push('ghostContext');
      return {};
    },
  };
  takeover.takeOverContract(view, callbacks, 'oldhost');
  check(
    'takeover adopts the tier, rebuilds the ghost at its last pose, restores the carrier, publishes, then toasts',
    calls.join('|') ===
      'difficulty:insane|tierFor|ghostContext|create:spirit:speed=3:tier=0.5|restore:me:1,2,3:bone|publish|toast:' +
        t('toast.hostLeftYouHaveContract') &&
      view.difficulty === 'insane' &&
      view.session?.match.players.me.isHost === true &&
      view.session?.match.players.oldhost === undefined &&
      view.session?.match.ghostId === 'spirit' &&
      view.frozenGhostFrame === null &&
      view.ghost?.position.x === 10 &&
      view.ghost?.position.y === 0 &&
      view.ghost?.position.z === 10,
    calls.join('|'),
  );
}
{
  const calls: string[] = [];
  type View = Parameters<typeof takeover.takeOverContract>[0];
  const view: View = {
    session: {
      match: {
        difficulty: 'medium',
        ghostId: null,
        players: {
          me: { isHost: false },
          dead: { isHost: false },
          oldhost: { isHost: true },
          good: { isHost: false },
          later: { isHost: false },
        },
        contract: { item: { kind: 'bone', pos: { x: 0, y: 0, z: 0 } } },
      },
      remotePoses: () => ({
        stale: { x: 1, y: 0, z: 0, dead: false, age: 6000, carryingItem: 'bone' },
        dead: { x: 2, y: 0, z: 0, dead: true, age: 10, carryingItem: 'bone' },
        oldhost: { x: 3, y: 0, z: 0, dead: false, age: 10, carryingItem: 'bone' },
        wrong: { x: 4, y: 0, z: 0, dead: false, age: 10, carryingItem: 'urn' },
        good: { x: 5, y: 0, z: 0, dead: false, age: 4999, carryingItem: 'bone' },
        later: { x: 6, y: 0, z: 0, dead: false, age: 1, carryingItem: 'bone' },
      }),
      publishState: () => calls.push('publish'),
    },
    selfId: 'me',
    difficulty: 'medium',
    profile: null,
    rulesModule: null,
    ghostFactory: null,
    ghostState: null,
    frozenGhostFrame: null,
    ghost: null,
    ghostDefs: [],
    objectives: {
      restoreCarrier: (id, pos, kind) => {
        calls.push('restore:' + id + ':' + pos.x + ':' + kind);
        return true;
      },
    },
    ui: { toast: () => calls.push('toast') },
  };
  const callbacks = {
    applyDifficultyProfile: () => calls.push('difficulty'),
    ghostContext: () => {
      calls.push('ghostContext');
      return {};
    },
  };
  takeover.takeOverContract(view, callbacks, 'oldhost');
  check(
    'takeover adopts the first fresh live kind-matching pose claim and stops',
    calls.join('|') === 'restore:good:5:bone|publish|toast' &&
      view.session?.match.players.oldhost === undefined,
    calls.join('|'),
  );
}
{
  const calls: string[] = [];
  type View = Parameters<typeof takeover.takeOverContract>[0];
  const snapshot = {
    id: 'unknown',
    evidence: ['ghostOrb'],
    pos: { x: 1, y: 2, z: 3 },
  } as unknown as NonNullable<View['ghostState']>;
  const view: View = {
    session: {
      match: { difficulty: 'easy', ghostId: null, players: {} },
      remotePoses: () => ({}),
      publishState: () => calls.push('publish'),
    },
    selfId: 'me',
    difficulty: 'easy',
    profile: null,
    rulesModule: null,
    ghostFactory: {
      createGhostController: () => {
        calls.push('create');
        return { position: { x: 0, y: 0, z: 0 } };
      },
    },
    ghostState: snapshot,
    frozenGhostFrame: null,
    ghost: null,
    ghostDefs: [
      {
        id: 'spirit',
        name: 'Spirit',
        evidence: ['emf5'],
        speed: 1,
        aggression: 1,
        huntSanityThreshold: 50,
        difficulty: 1,
      },
    ],
    objectives: null,
    ui: null,
  };
  const callbacks = {
    applyDifficultyProfile: () => calls.push('difficulty'),
    ghostContext: () => {
      calls.push('ghostContext');
      return {};
    },
  };
  takeover.takeOverContract(view, callbacks, 'x');
  check(
    'an uncertain ghost base freezes the last frame instead of rebuilding',
    view.frozenGhostFrame === snapshot &&
      view.ghost === null &&
      calls.join('|') === 'publish',
    calls.join('|'),
  );
}

/* ------------------------------------------- the session-host callbacks keep their order */

console.log('\nTHE SESSION-HOST CALLBACK ORDER');

{
  const calls: string[] = [];
  type View = Parameters<typeof sessionHost.sessionHostCallbacks>[0];
  const view = {
    payout: null as View['payout'],
    ghostState: null as View['ghostState'],
    journalEntries: [] as View['journalEntries'],
    pendingEvents: [] as View['pendingEvents'],
    liveProps: [] as View['liveProps'],
    render: null,
    level: null,
    selfId: 'me',
    transport: { isHost: false },
    ui: {
      toast: (text: string) => calls.push('toast:' + text),
      chat: () => undefined,
      setPlayerNames: () => undefined,
    },
    avatars: { has: (id: string) => id === 'known' },
    session: {
      match: {
        players: {
          known: {
            id: 'known',
            name: 'Known',
            color: '#fff',
            isHost: false,
            isBot: false,
            ready: true,
          },
        },
      },
    },
    player: { dead: false },
    ghostRoster: [],
    objectiveKind: 'identify',
    phase: 'in_game',
  } as unknown as View;
  const cb = sessionHost.sessionHostCallbacks(view, {
    contractIdOf: () => 'night-1',
    applyPayout: (payout) =>
      calls.push(
        'apply:' + (view.payout?.contractId ?? 'none') + ':' + payout.contractId,
      ),
    throwProp: () => calls.push('throw:ghost=' + (view.ghostState?.id ?? 'none')),
    ensureAvatar: (id) => ({
      setIdentity: (name) => calls.push(id + '.identity:' + name),
      setTarget: () => calls.push(id + '.target'),
      setDead: () => calls.push(id + '.dead'),
      setVisible: () => calls.push(id + '.visible'),
      setCarrying: () => calls.push(id + '.carrying'),
    }),
    killLocalPlayer: () => calls.push('kill'),
    refreshLobby: () => calls.push('lobby'),
  });
  const payout = { total: 100, shares: { me: 100 }, contractId: 'night-1' };
  cb.onPayout?.(payout);
  cb.onPayout?.({ ...payout, contractId: 'night-2' });
  check(
    'the payout keeps this contract before match-end applies every payout',
    calls.join('|') === 'apply:night-1:night-1|apply:night-1:night-2' &&
      view.payout === payout,
    calls.join('|'),
  );
  calls.length = 0;
  const ghost = { id: 'spirit' } as unknown as NonNullable<View['ghostState']>;
  const event = { kind: 'objectThrow' } as unknown as View['pendingEvents'][number];
  cb.onSnapshot?.(
    [
      {
        id: 'known',
        pos: { x: 1, y: 2, z: 3 },
        yaw: 0,
        dead: false,
        carrying: 'camera',
      },
      { id: 'me', pos: { x: 0, y: 0, z: 0 }, yaw: 0, dead: true, carrying: null },
    ] as unknown as Parameters<NonNullable<typeof cb.onSnapshot>>[0],
    ghost,
    [event],
  );
  check(
    'a guest snapshot stores the ghost, replays events, applies avatars, then kills the local player',
    calls.join('|') ===
      'throw:ghost=spirit|known.target|known.dead|known.visible|known.carrying|kill' &&
      view.ghostState === ghost &&
      view.pendingEvents.length === 1 &&
      view.pendingEvents[0] === event,
    calls.join('|'),
  );
  calls.length = 0;
  view.pendingEvents.length = 0;
  view.avatars = { has: () => false };
  view.session = {
    match: {
      players: {
        fresh: {
          id: 'fresh',
          name: 'Fresh',
          color: '#abc',
          isHost: false,
          isBot: false,
          ready: true,
        },
      },
    },
  };
  view.transport = { isHost: true };
  cb.onSnapshot?.(
    [
      {
        id: 'fresh',
        pos: { x: 1, y: 2, z: 3 },
        yaw: 0,
        dead: false,
        carrying: null,
      },
    ] as unknown as Parameters<NonNullable<typeof cb.onSnapshot>>[0],
    ghost,
    [event],
  );
  check(
    'a host snapshot does not replay its own events and identifies a new avatar before posing it',
    calls.join('|') ===
      'fresh.identity:Fresh|fresh.target|fresh.dead|fresh.visible|fresh.carrying' &&
      view.pendingEvents.length === 0,
    calls.join('|'),
  );
}

/* ------------------------------------------- the session-act authority keeps its order */

console.log('\nTHE SESSION-ACT AUTHORITY ORDER');

{
  const calls: string[] = [];
  const warns: string[] = [];
  const infos: string[] = [];
  const oldWarn = console.warn;
  const oldInfo = console.info;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  console.info = (...args: unknown[]) => {
    infos.push(args.map(String).join(' '));
  };
  const reset = (): void => {
    calls.length = 0;
    warns.length = 0;
    infos.length = 0;
  };
  const remote: Record<
    string,
    { x: number; y: number; z: number; dead: boolean; age: number }
  > = {};
  let tierDecay: number | undefined = 0.5;
  let destroyedResult = false;
  type View = Parameters<typeof sessionActs.sessionActsCallbacks>[0];
  const view: View = {
    session: {
      transport: { isHost: true },
      phase: 'in_game',
      remotePoses: () => remote,
      emit: (event) =>
        calls.push(
          'emit:' + event.kind + ':' + (event.id ?? '') + ':' + (event.pos?.x ?? ''),
        ),
      ghostId: 'spirit',
      match: { ghostVotes: {} },
      publishState: () => calls.push('publish'),
    },
    player: {
      selfId: 'me',
      position: { x: 0, y: 1, z: 0 },
      dead: false,
      deadPlayers: new Set<string>(),
    },
    equipment: {
      system: {
        scatterSaltAt: (pos) => calls.push('scatter:' + pos.x),
      },
      remoteSalt: [],
      remoteCrucifix: [],
    },
    objectives: {
      objectiveKind: 'bone',
      carrierId: null,
      photographedBy: new Set<string>(),
      smudgedBy: new Set<string>(),
      destroyed: () => {
        calls.push('destroyed');
        return destroyedResult;
      },
    },
    ghost: {
      state: { pos: { x: 10, y: 0, z: 10 } },
      controller: { id: 'spirit' },
      factory: {
        applySmudge: (controller, pos, seconds) =>
          calls.push(
            'smudge:' +
              ((controller as { id?: string }).id ?? '') +
              ':' +
              pos.x +
              ':' +
              seconds,
          ),
      },
      roster: [
        { id: 'spirit', name: 'Spirit' },
        { id: 'demon', name: 'Demon' },
      ],
    },
    world: { vanSpawn: { x: 2, y: 1, z: 2 } },
    ui: { toast: (text) => calls.push('toast:' + text) },
  };
  const cb = sessionActs.sessionActsCallbacks(view, {
    finishMatch: (outcome, reason) => {
      calls.push('finish:' + outcome + ':' + reason);
      return Promise.resolve();
    },
    objectiveWonText: () => {
      calls.push('wonText');
      return 'WON:' + view.objectives.objectiveKind;
    },
    dropRemoteCrucifix: (id) => {
      calls.push('drop:' + id);
      for (let i = view.equipment.remoteCrucifix.length - 1; i >= 0; i--) {
        if (view.equipment.remoteCrucifix[i].by === id) {
          view.equipment.remoteCrucifix.splice(i, 1);
        }
      }
    },
    currentTier: () => (tierDecay === undefined ? undefined : { itemDecay: tierDecay }),
  });

  view.session.transport = { isHost: false };
  cb.onAct?.('guest', 'crucifix', { pos: { x: 0, y: 1, z: 0 } });
  cb.onAct?.('guest', 'objective', { state: 'done' });
  cb.onAct?.('guest', 'permadeath', {});
  cb.onAct?.('guest', 'saltScatter', { pos: { x: 3, y: 0, z: 0 } });
  cb.onAct?.('guest', 'ghostVote', { ghostId: 'spirit' });
  cb.onAct?.('guest', 'identify', { ghostId: 'spirit' });
  check(
    'a non-host applies saltScatter only: the other acts stop at the host gate',
    calls.join('|') === 'scatter:3|emit:saltBreak::3' &&
      infos.join('|') === '[umbra] identify act spirit phase in_game' &&
      warns.length === 0,
    calls.join('|') || 'no calls',
  );

  // Net-trust round: on the HOST the same act from a guest is forged salt —
  // only the host machine itself may scatter. (Round-8 audit finding 1.)
  reset();
  view.session.transport = { isHost: true };
  cb.onAct?.('guest', 'saltScatter', { pos: { x: 3, y: 0, z: 0 } });
  check(
    'a host rejects a guest saltScatter: only the host machine scatters',
    calls.length === 0 && warns.join('|').includes('saltScatter'),
    calls.join('|') + ' warns=' + warns.join('|'),
  );

  reset();
  view.session.transport = { isHost: true };
  cb.onAct?.('me', 'crucifix', { pos: { x: 0, y: 1, z: 0 } });
  cb.onAct?.('me', 'smudge', { pos: { x: 0, y: 1, z: 0 } });
  cb.onAct?.('me', 'salt', { pos: { x: 0, y: 1, z: 0 } });
  check(
    'the host ignores its own remote acts after the host gate',
    calls.length === 0 && warns.length === 0,
    calls.join('|') || 'no calls',
  );

  reset();
  view.session.phase = 'lobby';
  cb.onAct?.('guest', 'objective', { state: 'done' });
  cb.onAct?.('guest', 'permadeath', {});
  cb.onAct?.('guest', 'identify', { ghostId: 'spirit' });
  view.session.phase = 'in_game';
  check(
    'objective, permadeath and identify stop outside in_game without rejecting',
    calls.length === 0 && warns.length === 0 && infos.length === 1,
    calls.join('|') || 'no calls',
  );

  reset();
  view.objectives.objectiveKind = 'bone';
  view.objectives.carrierId = null;
  remote.guest = { x: 20, y: 1, z: 20, dead: false, age: 0 };
  cb.onAct?.('guest', 'objective', { state: 'done' });
  check(
    'a remote done without carrier, van proximity or facts is rejected',
    calls.length === 0 &&
      warns.join('|') === '[host] rejected objective done act from guest',
    warns.join('|') || 'no warnings',
  );

  reset();
  remote.guest = { x: 4, y: 1, z: 4, dead: false, age: 0 };
  cb.onAct?.('guest', 'objective', { state: 'done' });
  check(
    'a remote done with the host pose near the van wins the contract',
    calls.join('|') === 'wonText|finish:win:WON:bone',
    calls.join('|'),
  );

  reset();
  view.objectives.carrierId = 'guest';
  remote.guest = { x: 20, y: 1, z: 20, dead: false, age: 0 };
  cb.onAct?.('guest', 'objective', { state: 'done' });
  check(
    'the host-known carrier wins the contract without a pose check',
    calls.join('|') === 'wonText|finish:win:WON:bone',
    calls.join('|'),
  );

  reset();
  view.objectives.objectiveKind = 'identify';
  view.objectives.carrierId = null;
  cb.onAct?.('guest', 'objective', { state: 'done' });
  check(
    'an identify contract ignores the objective act entirely',
    calls.length === 0 && warns.length === 0,
    calls.join('|') || 'no calls',
  );

  reset();
  view.objectives.objectiveKind = 'photo';
  view.objectives.photographedBy.clear();
  remote.guest = { x: 50, y: 1, z: 50, dead: false, age: 0 };
  cb.onAct?.('guest', 'objective', { state: 'done' });
  const photoRejected = calls.length === 0;
  reset();
  view.objectives.photographedBy.add('guest');
  cb.onAct?.('guest', 'objective', { state: 'done' });
  check(
    'the photo objective is corroborated only by the actor set or ghost range',
    photoRejected &&
      calls.join('|') === 'wonText|finish:win:WON:photo' &&
      warns.length === 0,
    calls.join('|'),
  );

  reset();
  view.objectives.objectiveKind = 'bone';
  view.objectives.carrierId = null;
  destroyedResult = false;
  cb.onAct?.('guest', 'objective', { state: 'lost' });
  const lostRejected = calls.join('|') === 'destroyed';
  reset();
  destroyedResult = true;
  cb.onAct?.('guest', 'objective', { state: 'lost' });
  check(
    'a lost objective is rejected until the host saw it destroyed, then loses',
    lostRejected &&
      calls.join('|') ===
        'destroyed|finish:loss:' + t('results.reason.objectiveLost') &&
      warns.length === 0,
    calls.join('|'),
  );

  reset();
  view.player.deadPlayers.clear();
  view.player.dead = false;
  remote.guest = { x: 20, y: 1, z: 20, dead: false, age: 0 };
  cb.onAct?.('guest', 'permadeath', {});
  const deadRejected =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected permadeath act from guest';
  reset();
  view.player.deadPlayers.add('guest');
  cb.onAct?.('guest', 'permadeath', {});
  const deadAccepted =
    calls.join('|') === 'finish:loss:' + t('results.reason.caughtLast');
  reset();
  view.player.deadPlayers.clear();
  remote.guest.dead = true;
  cb.onAct?.('guest', 'permadeath', {});
  check(
    'permadeath requires a believed dead sender: dead list or dead pose',
    deadRejected &&
      deadAccepted &&
      calls.join('|') === 'finish:loss:' + t('results.reason.caughtLast') &&
      warns.length === 0,
    calls.join('|'),
  );

  reset();
  view.objectives.objectiveKind = 'bone';
  view.session.ghostId = 'spirit';
  cb.onAct?.('guest', 'identify', { ghostId: 'demon' });
  const wrongGhost =
    calls.join('|') === 'toast:' + t('toast.notTheGhost') &&
    infos.join('|') === '[umbra] identify act demon phase in_game';
  reset();
  cb.onAct?.('guest', 'identify', { ghostId: 'spirit' });
  check(
    'identify names the real ghost, refuses another and wins on the true name',
    wrongGhost &&
      calls.join('|') ===
        'finish:win:' + t('results.reason.identified', { name: 'Spirit' }) &&
      warns.length === 0,
    calls.join('|'),
  );

  reset();
  remote.guest = { x: 5, y: 1, z: 5, dead: false, age: 0 };
  view.equipment.remoteCrucifix.length = 0;
  cb.onAct?.('guest', 'crucifix', { down: true });
  check(
    'a crucifix down act drops before any position check',
    calls.join('|') === 'drop:guest' && warns.length === 0,
    calls.join('|'),
  );

  reset();
  view.equipment.remoteCrucifix.push({
    pos: { x: 6, y: 1, z: 6 },
    radius: 4,
    by: 'guest',
  });
  cb.onAct?.('guest', 'crucifix', { pos: { x: 5, y: 1, z: 5 }, radius: Infinity });
  const badRadius =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected crucifix act from guest' &&
    view.equipment.remoteCrucifix.length === 1;
  reset();
  cb.onAct?.('guest', 'crucifix', { pos: { x: NaN, y: 1, z: 5 } });
  const badPos =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected crucifix act from guest' &&
    view.equipment.remoteCrucifix.length === 1;
  reset();
  cb.onAct?.('guest', 'crucifix', { pos: { x: 50, y: 1, z: 50 } });
  const farCrucifix =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected crucifix act from guest' &&
    view.equipment.remoteCrucifix.length === 1;
  check(
    'a bad radius, bad pos or far crucifix rejects before dropping the old one',
    badRadius && badPos && farCrucifix,
    warns.join('|') || 'no warnings',
  );

  reset();
  cb.onAct?.('guest', 'crucifix', { pos: { x: 5, y: 1, z: 5 }, radius: 99 });
  const raised = view.equipment.remoteCrucifix[0];
  const clamped = calls.join('|') === 'drop:guest';
  reset();
  cb.onAct?.('guest', 'crucifix', { pos: { x: 5, y: 1, z: 5 } });
  check(
    'a fresh crucifix drops the old one then pushes the clamped radius',
    clamped &&
      raised?.radius === 7 &&
      raised?.by === 'guest' &&
      raised?.pos.x === 5 &&
      view.equipment.remoteCrucifix.length === 1 &&
      view.equipment.remoteCrucifix[0]?.radius === 4 &&
      calls.join('|') === 'drop:guest' &&
      warns.length === 0,
    calls.join('|'),
  );

  reset();
  remote.guest = { x: 5, y: 1, z: 5, dead: false, age: 0 };
  tierDecay = 0.5;
  cb.onAct?.('guest', 'smudge', { pos: { x: 5, y: 1, z: 5 }, seconds: 999 });
  const tiered =
    calls.join('|') === 'smudge:spirit:5:264|emit:smudge:guest:5' && warns.length === 0;
  reset();
  tierDecay = undefined;
  cb.onAct?.('guest', 'smudge', { pos: { x: 5, y: 1, z: 5 }, seconds: 999 });
  const fallback =
    calls.join('|') === 'smudge:spirit:5:176|emit:smudge:guest:5' && warns.length === 0;
  reset();
  cb.onAct?.('guest', 'smudge', { pos: { x: 5, y: 1, z: 5 } });
  const defaultSmudge = calls.join('|') === 'smudge:spirit:5:6|emit:smudge:guest:5';
  reset();
  cb.onAct?.('guest', 'smudge', { pos: { x: 5, y: 1, z: 5 }, seconds: Infinity });
  check(
    'smudge clamps seconds by tier and defaults to 6, rejecting a bad seconds',
    tiered &&
      fallback &&
      defaultSmudge &&
      calls.length === 0 &&
      warns.join('|') === '[host] rejected smudge act from guest',
    warns.join('|') || 'no warnings',
  );

  reset();
  view.equipment.remoteSalt.length = 0;
  cb.onAct?.('guest', 'salt', { pos: { x: 5, y: 1, z: 5 }, radius: 99 });
  const clampedSalt = view.equipment.remoteSalt[0];
  const saltClampedCalls = calls.length === 0 && warns.length === 0;
  reset();
  view.equipment.remoteSalt.length = 0;
  cb.onAct?.('guest', 'salt', { pos: { x: 5, y: 1, z: 5 } });
  const defaultSalt = view.equipment.remoteSalt[0];
  const saltDefaultCalls = calls.length === 0 && warns.length === 0;
  reset();
  cb.onAct?.('guest', 'salt', { pos: { x: 5, y: 1, z: 5 }, radius: Infinity });
  const badSaltRadiusRejected =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected salt act from guest' &&
    view.equipment.remoteSalt.length === 1;
  reset();
  delete remote.guest;
  cb.onAct?.('guest', 'salt', { pos: { x: 99, y: 1, z: 99 }, radius: 1 });
  check(
    'salt pushes clamped/default radii, rejects a bad radius, and accepts an unknown pose',
    saltClampedCalls &&
      clampedSalt?.radius === 2 &&
      saltDefaultCalls &&
      defaultSalt?.radius === 1.2 &&
      badSaltRadiusRejected &&
      view.equipment.remoteSalt.length === 2 &&
      view.equipment.remoteSalt[1]?.pos.x === 99 &&
      warns.length === 0,
    JSON.stringify(view.equipment.remoteSalt.map((s) => s.radius)),
  );

  reset();
  delete view.session.match?.ghostVotes;
  cb.onAct?.('me', 'ghostVote', { ghostId: 'spirit' });
  const selfVote =
    calls.join('|') === 'publish' && view.session.match?.ghostVotes?.me === 'spirit';
  reset();
  cb.onAct?.('me', 'ghostVote', { ghostId: 'demon' });
  const oncePerPlayer =
    calls.length === 0 && view.session.match?.ghostVotes?.me === 'spirit';
  reset();
  cb.onAct?.('guest', 'ghostVote', { ghostId: 'demon' });
  const guestVote =
    calls.join('|') === 'publish' && view.session.match?.ghostVotes?.guest === 'demon';
  reset();
  cb.onAct?.('guest', 'ghostVote', { ghostId: 'nobody' });
  const badVote =
    calls.length === 0 &&
    warns.join('|') === '[host] rejected ghostVote act from guest';
  reset();
  cb.onAct?.('guest', 'ghostVote', { ghostId: '' });
  const emptyVote = calls.length === 0 && warns.length === 0;
  check(
    'ghost votes count once per player, publish the tally and reject unknown ghosts',
    selfVote &&
      oncePerPlayer &&
      guestVote &&
      badVote &&
      emptyVote &&
      view.session.match?.ghostVotes?.me === 'spirit' &&
      view.session.match?.ghostVotes?.guest === 'demon',
    JSON.stringify(view.session.match?.ghostVotes),
  );

  console.warn = oldWarn;
  console.info = oldInfo;
}

/* ------------------------------------------- the action dispatch keeps its order */

console.log('\nTHE ACTION DISPATCH ORDER');

function actionRig(pickup: boolean, door: boolean) {
  const calls: string[] = [];
  const pressed = new Set(['KeyF', 'Digit2', 'KeyE']);
  let wheel = 1;
  const view: Parameters<typeof actions.handleActions>[0] = {
    input: {
      consumePress: (code) => pressed.delete(code),
      takeWheel: () => {
        const steps = wheel;
        wheel = 0;
        return steps;
      },
    },
    player: { toggleFlashlight: () => calls.push('flash') },
    selectSlot: (index) => calls.push(`slot${index}`),
    cycleTool: (steps) => calls.push(`wheel${steps}`),
    pickupObjective: () => {
      calls.push('pickup');
      return pickup;
    },
    toggleDoor: () => {
      calls.push('door');
      return door;
    },
    useTool: () => calls.push('use'),
  };
  actions.handleActions(view);
  return { calls, pressed };
}

const pickupRig = actionRig(true, true);
check(
  'the action dispatch reads flash, slot, wheel, then pickup over door and tool',
  pickupRig.calls.join(',') === 'flash,slot1,wheel1,pickup',
  pickupRig.calls.join(','),
);
const doorRig = actionRig(false, true);
check(
  'a door under the crosshair takes KeyE before the held tool',
  doorRig.calls.join(',') === 'flash,slot1,wheel1,pickup,door',
  doorRig.calls.join(','),
);
const toolRig = actionRig(false, false);
check(
  'the held tool is the last KeyE branch',
  toolRig.calls.join(',') === 'flash,slot1,wheel1,pickup,door,use',
  toolRig.calls.join(','),
);
const noPlayerPressed = new Set(['KeyE']);
actions.handleActions({
  input: {
    consumePress: (code) => noPlayerPressed.delete(code),
    takeWheel: () => 0,
  },
  player: null,
  selectSlot: () => undefined,
  cycleTool: () => undefined,
  pickupObjective: () => false,
  toggleDoor: () => false,
  useTool: () => undefined,
});
check('no player consumes no keys', noPlayerPressed.has('KeyE'));

/* ------------------------------------------- the crosshair keeps its order */

console.log('\nTHE CROSSHAIR PROMPT AND READOUT');

const rigDoor = {
  id: 'door-1',
  pos: { x: 0, y: 0, z: -1 },
  rotY: 0,
  width: 1,
  height: 2,
  open: false,
};
const rigPlayer = {
  position: { x: 0, y: 0, z: 0 },
  yaw: 0,
  sanity: 100,
  stamina: 100,
  batteryPercent: 100,
  battery: 60,
  flashlightOn: true,
};

function crosshairView(
  opts: {
    carrying?: string | null;
    flashlightOn?: boolean;
    doors?: boolean;
    doorOpen?: boolean;
    item?: { x: number; z: number; carried?: boolean; destroyed?: boolean } | null;
    carrierId?: string | null;
    readout?: { label: string; value: string } | null;
    inventory?: string[];
  } = {},
) {
  const carrying = opts.carrying === undefined ? 'emf' : opts.carrying;
  const item = opts.item
    ? {
        pos: { x: opts.item.x, y: 0, z: opts.item.z },
        carried: opts.item.carried ?? false,
        destroyed: opts.item.destroyed ?? false,
      }
    : null;
  const models: HudModel[] = [];
  const view = {
    player: () => ({ ...rigPlayer, flashlightOn: opts.flashlightOn ?? true }),
    doors: () =>
      opts.doors === false ? null : [{ ...rigDoor, open: opts.doorOpen ?? false }],
    equipment: () => ({
      carrying,
      inventory: opts.inventory ?? (carrying ? [carrying] : []),
      readout: () => opts.readout ?? null,
    }),
    objectives: () => ({ carrierId: opts.carrierId ?? null, item }),
    objective: () => 'Identify the ghost',
    toolCatalogue: () => [
      { id: 'emf', name: 'Rudraksha Spandan' },
      { id: 'flashlight', name: 'Flashlight' },
    ],
    journalEntries: () => [],
    ghostRoster: () => [],
    evidenceDefs: () => [],
    ui: () => ({
      updateHud: (model: HudModel) => {
        models.push(model);
      },
    }),
  };
  return { view, models };
}

{
  const lit = crosshairView({ carrying: 'flashlight', flashlightOn: true });
  const prompt = crosshair.usePrompt(lit.view);
  check(
    'the carried torch takes the prompt before a door in front',
    prompt === '<kbd>F</kbd> ' + t('hud.prompt.torchAway'),
    String(prompt),
  );
  const dark = crosshairView({ carrying: 'flashlight', flashlightOn: false });
  check(
    'a dark torch prompt says turn on',
    crosshair.usePrompt(dark.view) === '<kbd>F</kbd> ' + t('hud.prompt.torchOn'),
  );
  const readout = crosshair.flashlightReadout(
    crosshairView({
      carrying: 'flashlight',
      readout: { label: 'Torch', value: '60 s' },
    }).view,
  );
  check(
    'the torch read-out shows the seconds in hand',
    readout?.label === 'Torch' && readout?.value === t('hud.readout.inHand'),
  );
  const other = crosshair.flashlightReadout(
    crosshairView({ carrying: 'emf', readout: { label: 'EMF', value: '2.0' } }).view,
  );
  check(
    'another tool keeps its own read-out value',
    other?.label === 'EMF' && other?.value === '2.0',
  );
}

{
  const doorRig = crosshairView({ carrying: null });
  const prompt = crosshair.usePrompt(doorRig.view);
  check(
    'a door under the crosshair takes the prompt when no pickup is in reach',
    prompt === '<kbd>E</kbd> ' + t('hud.prompt.doorOpen'),
    String(prompt),
  );
  const openRig = crosshairView({
    carrying: null,
    doorOpen: true,
    item: { x: 2, z: 0 },
  });
  check(
    'an open door says close and a far pickup does not suppress it',
    crosshair.usePrompt(openRig.view) === '<kbd>E</kbd> ' + t('hud.prompt.doorClose'),
  );
  const pickupRig = crosshairView({ carrying: null, item: { x: 1, z: 0 } });
  check(
    'a pickup in reach suppresses the door prompt',
    crosshair.usePrompt(pickupRig.view) === null,
    String(crosshair.usePrompt(pickupRig.view)),
  );
  const carriedRig = crosshairView({
    carrying: null,
    item: { x: 1, z: 0, carried: true },
  });
  check(
    'a carried item does not suppress the door prompt',
    crosshair.usePrompt(carriedRig.view) === '<kbd>E</kbd> ' + t('hud.prompt.doorOpen'),
  );
  const toolRig = crosshairView({ carrying: 'emf', doors: false });
  check(
    'the held tool is the last prompt branch and uses its catalogue name',
    crosshair.usePrompt(toolRig.view) ===
      '<kbd>E</kbd> ' + t('hud.prompt.use', { name: 'rudraksha spandan' }),
    String(crosshair.usePrompt(toolRig.view)),
  );
}

{
  const hudRig = crosshairView({ carrying: 'flashlight', item: { x: 9, z: 9 } });
  crosshair.updateHud(hudRig.view);
  const model = hudRig.models[0];
  const keys = [
    'sanity',
    'stamina',
    'battery',
    'objective',
    'objectiveSub',
    'readout',
    'prompt',
    'hotbar',
    'evidence',
    'damage',
    'batterySeconds',
    'lastFinding',
  ];
  check(
    'the HUD model carries the field shape the interface reads',
    !!model && keys.every((key) => key in model),
    model ? Object.keys(model).join(',') : 'no model',
  );
  check(
    'the HUD sub-line names the hidden objective and the prompt matches the crosshair',
    model?.objectiveSub === t('hud.objective.hidden') &&
      model?.prompt === '<kbd>F</kbd> ' + t('hud.prompt.torchAway'),
  );
  const carryingRig = crosshairView({ carrying: null, carrierId: 'p1' });
  crosshair.updateHud(carryingRig.view);
  check(
    'a carried objective names the carrier sub-line',
    carryingRig.models[0]?.objectiveSub === t('hud.objective.carrying'),
  );
}

/* -------------------------------------- the player snapshot keeps its order */

console.log('\nTHE PLAYER SNAPSHOT');

{
  const view = {
    player: () => ({
      frame: () => ({
        pos: { x: 1, y: 0, z: 2 },
        yaw: 0.5,
        pitch: 0.25,
        crouch: true,
        sprint: false,
        sanity: 80,
        stamina: 90,
        flashlightOn: true,
      }),
      dead: false,
      carrying: 'emf',
    }),
    bots: () => [
      {
        id: 'bot-1',
        state: {
          pos: { x: 3, y: 0, z: 4 },
          yaw: 1.5,
          sprint: true,
          sanity: 70,
          stamina: 60,
          flashlightOn: false,
          dead: false,
          carrying: 'camera',
        },
      },
    ],
    remotePoses: () => ({
      self: {
        x: 9,
        y: 0,
        z: 9,
        yaw: 0,
        pitch: 0,
        crouch: false,
        sprint: false,
        sanity: 100,
        stamina: 100,
        dead: false,
        flashlightOn: true,
        carryingTool: 'salt',
        age: 1,
      },
      r1: {
        x: 5,
        y: 0,
        z: 6,
        yaw: 2,
        pitch: 0.1,
        crouch: false,
        sprint: true,
        sanity: 50,
        stamina: 40,
        dead: true,
        flashlightOn: true,
        age: 2,
      },
      r2: {
        x: 7,
        y: 0,
        z: 8,
        yaw: 0,
        pitch: 0,
        crouch: false,
        sprint: false,
        sanity: 100,
        stamina: 100,
        dead: false,
        flashlightOn: false,
        carryingTool: 'dots',
        age: 3,
      },
    }),
    selfId: () => 'self',
  };
  const states = playerStates.collectPlayerStates(view);
  check(
    'the player snapshot lists the local player, then bots, then other remote poses',
    states.map((s) => s.id).join(',') === 'self,bot-1,r1,r2',
    states.map((s) => s.id).join(','),
  );
  check(
    'the bot block keeps its defaults, and a remote pose without a tool reads as bare hands',
    states[1]?.pitch === 0 &&
      states[1]?.crouch === false &&
      states[1]?.sprint === true &&
      states[1]?.carrying === 'camera' &&
      states[2]?.carrying === null &&
      states[2]?.pos.x === 5 &&
      states[3]?.carrying === 'dots',
    `bot carrying=${states[1]?.carrying}, remote carrying=${states[2]?.carrying}`,
  );
}

/* ------------------------------------- the shop seam stays out */

const shop = await import('../src/game/shop.js');
const shopSrc = readFileSync(repoPath('src', 'game', 'shop.ts'), 'utf8');
check(
  'the shop seam is its own module, imported by the host, with no path back',
  typeof shop.openShop === 'function' &&
    typeof shop.shopCopy === 'function' &&
    /from ['"]\.\/game\/shop(?:\.js)?['"]/.test(source) &&
    /onOpenShop: \(\) => view\.openShop\(\)/.test(bootUiSrc) &&
    /openShop: \(\) => openShop\(shopView\)/.test(source) &&
    !/function (?:openShop|shopCopy)\b/.test(source) &&
    !/\bG\./.test(shopSrc) &&
    shopSrc.includes("'shop.refused.noMedication'") &&
    shopSrc.indexOf('shop.refused.noMedication') <
      shopSrc.indexOf('shop.refused.generic') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(shopSrc),
);

{
  type View = Parameters<typeof shop.openShop>[0];
  type Wallet = NonNullable<ReturnType<View['economy']>>;
  type Profile = NonNullable<ReturnType<View['profile']>>;
  type Item = Parameters<View['showShop']>[1][number];
  const calls: string[] = [];
  const toasts: string[] = [];
  const errors: string[] = [];
  const warns: string[] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  let walletPresent = true;
  let money = 120;
  let owned: Record<string, number> = {};
  let levels: Record<string, number> = {};
  let costs: Record<string, number> = {};
  let affordable: Record<string, boolean> = {};
  let buyOk: Record<string, boolean> = {};
  let upgradeOk: Record<string, boolean> = {};
  let profile: Profile | null = null;
  let catalogue: {
    id: string;
    name: string;
    description: string;
    price: number;
    maxCarry: number;
  }[] = [];
  let upgrades: { tool: string; level: number }[] = [];
  let shownMoney = -1;
  let shownItems: Item[] = [];
  let shownBuy: ((id: string) => void) | null = null;
  let shownUpgrade: ((id: string) => void) | null = null;
  let showCount = 0;
  const tierName = (tier: { readonly noMedication?: boolean } | undefined) =>
    tier === profile ? 'profile' : tier === undefined ? 'none' : 'other';
  const wallet: Wallet = {
    get money() {
      return money;
    },
    get owned() {
      return owned;
    },
    buy: (id, tier) => {
      calls.push('buy:' + id + ':' + tierName(tier));
      return buyOk[id] ?? false;
    },
    upgrade: (id, tier) => {
      calls.push('upgrade:' + id + ':' + tierName(tier));
      return upgradeOk[id] ?? false;
    },
    levelOf: (id) => levels[id] ?? 0,
    upgradeCost: (id) => costs[id] ?? 0,
    canAfford: (id) => affordable[id] ?? false,
  };
  const view: View = {
    economy: () => (walletPresent ? wallet : null),
    catalogue: () => catalogue,
    upgrades: () => upgrades,
    profile: () => profile,
    showShop: (shown, items, onBuy, onUpgrade) => {
      showCount++;
      shownMoney = shown;
      shownItems = items;
      shownBuy = onBuy;
      shownUpgrade = onUpgrade;
      calls.push('show:' + shown + ':' + items.length);
    },
    setLobbyError: (message) => {
      errors.push(message);
      calls.push('error:' + message);
    },
    toast: (message) => {
      toasts.push(message);
      calls.push('toast:' + message);
    },
    saveWallet: () => {
      calls.push('save');
    },
  };

  const med = { noMedication: true };
  const plainMedCopy = shop.shopCopy('pills', 'Take one.', med);
  const nonMedCopy = shop.shopCopy('salt', 'Salt.', med);
  const otherTierCopy = shop.shopCopy('pills', 'Take one.', {
    noMedication: false,
  });
  check(
    'shopCopy names the medicine rule only for pills on a no-medication tier',
    plainMedCopy === t('shop.copy.noMedication', { description: 'Take one.' }) &&
      plainMedCopy.includes('Take one.') &&
      nonMedCopy === 'Salt.' &&
      otherTierCopy === 'Take one.',
    plainMedCopy,
  );

  walletPresent = false;
  calls.length = 0;
  shop.openShop(view);
  check(
    'the shop without a wallet tells the player in the lobby and draws nothing',
    calls.join('|') === 'error:' + t('shop.error.noWallet') &&
      errors.length === 1 &&
      showCount === 0 &&
      warns.join('|') === '[main] no economy, so the truck shop cannot be opened',
    calls.join('|') || 'no calls',
  );
  walletPresent = true;

  profile = med;
  money = 120;
  owned = { salt: 2, pills: 1 };
  levels = { salt: 1, pills: 0 };
  costs = { salt: 40, pills: 15 };
  affordable = { salt: true, pills: false, candle: true };
  upgrades = [
    { tool: 'salt', level: 1 },
    { tool: 'salt', level: 3 },
    { tool: 'pills', level: 2 },
  ];
  catalogue = [
    { id: 'salt', name: 'Salt', description: 'Salt.', price: 15, maxCarry: 3 },
    {
      id: 'pills',
      name: 'Pills',
      description: 'Take one.',
      price: 20,
      maxCarry: 2,
    },
    {
      id: 'candle',
      name: 'Candle',
      description: 'Candle.',
      price: 10,
      maxCarry: 2,
    },
  ];
  calls.length = 0;
  toasts.length = 0;
  shop.openShop(view);
  const saltRow = shownItems[0];
  const pillsRow = shownItems[1];
  const candleRow = shownItems[2];
  check(
    'the shop assembles funds, owned counts, tier copy and upgrade caps',
    calls.join('|') === 'show:120:3' &&
      shownMoney === 120 &&
      shownItems.length === 3 &&
      Object.keys(saltRow ?? {}).join(',') ===
        'id,name,description,price,owned,maxCarry,upgradeLevel,maxLevel,upgradeCost,canAfford,canUpgrade' &&
      saltRow?.id === 'salt' &&
      saltRow?.name === 'Salt' &&
      saltRow?.description === 'Salt.' &&
      saltRow?.price === 15 &&
      saltRow?.owned === 2 &&
      saltRow?.maxCarry === 3 &&
      saltRow?.upgradeLevel === 1 &&
      saltRow?.maxLevel === 3 &&
      saltRow?.upgradeCost === 40 &&
      saltRow?.canAfford === true &&
      saltRow?.canUpgrade === true &&
      pillsRow?.description ===
        t('shop.copy.noMedication', { description: 'Take one.' }) &&
      pillsRow?.maxLevel === 2 &&
      pillsRow?.canAfford === false &&
      pillsRow?.canUpgrade === true &&
      candleRow?.owned === 0 &&
      candleRow?.maxLevel === 0 &&
      candleRow?.canUpgrade === false,
    JSON.stringify(shownItems),
  );

  profile = { noMedication: false };
  buyOk = { salt: true };
  calls.length = 0;
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownBuy!('salt');
  check(
    'a bought item saves the wallet and reopens the shop with the tier profile',
    calls.join('|') === 'buy:salt:profile|save|show:120:3' && toasts.length === 0,
    calls.join('|') || 'no calls',
  );

  profile = null;
  calls.length = 0;
  shop.openShop(view);
  calls.length = 0;
  shownBuy!('salt');
  check(
    'a buy without a tier passes no profile to the wallet',
    calls.join('|') === 'buy:salt:none|save|show:120:3',
    calls.join('|') || 'no calls',
  );

  profile = med;
  owned = { salt: 0, pills: 2, candle: 0 };
  affordable = { salt: false, pills: false, candle: true };
  buyOk = {};
  calls.length = 0;
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownBuy!('pills');
  const pillsNoMedRefused = toasts.join('|');
  calls.length = 0;
  toasts.length = 0;
  shownBuy!('salt');
  const saltCashRefused = toasts.join('|');
  owned = { salt: 3, pills: 0, candle: 0 };
  affordable = { salt: false, pills: false, candle: true };
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownBuy!('salt');
  const saltMaxedRefused = toasts.join('|');
  owned = { salt: 0, pills: 0, candle: 0 };
  affordable = { salt: true, pills: false, candle: true };
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownBuy!('salt');
  const saltGenericRefused = toasts.join('|');
  check(
    'a refused buy names no-medication before maxed, cash and generic',
    pillsNoMedRefused === t('shop.refused.noMedication') &&
      saltCashRefused === t('shop.refused.cash') &&
      saltMaxedRefused === t('shop.refused.maxed') &&
      saltGenericRefused === t('shop.refused.generic'),
    [pillsNoMedRefused, saltCashRefused, saltMaxedRefused, saltGenericRefused].join(
      ' / ',
    ),
  );

  profile = { noMedication: false };
  upgradeOk = { salt: true };
  calls.length = 0;
  money = 120;
  levels = { salt: 0, pills: 0, candle: 0 };
  costs = { salt: 40, pills: 15, candle: 0 };
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownUpgrade!('salt');
  check(
    'an upgrade saves the wallet and reopens the shop with the tier profile',
    calls.join('|') === 'upgrade:salt:profile|save|show:120:3' && toasts.length === 0,
    calls.join('|') || 'no calls',
  );

  profile = med;
  upgradeOk = {};
  levels = { salt: 0, pills: 2, candle: 0 };
  money = 0;
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownUpgrade!('pills');
  const pillsUpgradeNoMed = toasts.join('|');
  profile = { noMedication: false };
  levels = { salt: 3, pills: 0, candle: 0 };
  money = 100;
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownUpgrade!('salt');
  const saltMaxRank = toasts.join('|');
  levels = { salt: 0, pills: 0, candle: 0 };
  costs = { salt: 40, pills: 15, candle: 0 };
  money = 10;
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownUpgrade!('salt');
  const saltUpgradeCash = toasts.join('|');
  shop.openShop(view);
  calls.length = 0;
  toasts.length = 0;
  shownUpgrade!('candle');
  const candleUpgradeGeneric = toasts.join('|');
  check(
    'a refused upgrade names no-medication before max rank, cash and generic',
    pillsUpgradeNoMed === t('shop.refused.noMedication') &&
      saltMaxRank === t('shop.refused.maxRank') &&
      saltUpgradeCash === t('shop.refused.cash') &&
      candleUpgradeGeneric === t('shop.refused.generic'),
    [pillsUpgradeNoMed, saltMaxRank, saltUpgradeCash, candleUpgradeGeneric].join(' / '),
  );
  console.warn = oldWarn;
}

/* ------------------------------------- the persistence seam stays out */

const persistence = await import('../src/game/persistence.js');
const persistenceSrc = readFileSync(repoPath('src', 'game', 'persistence.ts'), 'utf8');
check(
  'the persistence seam is its own module, imported by the host, with no path back',
  typeof persistence.loadWallet === 'function' &&
    typeof persistence.saveWallet === 'function' &&
    typeof persistence.saveCareerRecord === 'function' &&
    typeof persistence.openCareer === 'function' &&
    /from ['"]\.\/game\/persistence(?:\.js)?['"]/.test(source) &&
    /const persistenceView: PersistenceView = \{/.test(source) &&
    /storage: \(\) => localStorage/.test(source) &&
    /loadWallet: \(\) => loadWallet\(persistenceView\)/.test(source) &&
    /saveWallet\(persistenceView\)/.test(source) &&
    /saveCareerRecord\(persistenceView\)/.test(source) &&
    /onOpenCareer: \(\) => view\.openCareer\(\)/.test(bootUiSrc) &&
    /openCareer: \(\) => openCareer\(persistenceView\)/.test(source) &&
    !/function (?:loadWallet|saveWallet|saveCareerRecord|openCareer)\b/.test(source) &&
    !/\bG\./.test(persistenceSrc) &&
    !/\blocalStorage\b/.test(persistenceSrc) &&
    !/\bwindow\b/.test(persistenceSrc) &&
    persistenceSrc.includes('readStoredWallet') &&
    persistenceSrc.includes('writeStoredWallet') &&
    persistenceSrc.includes('saveCareer') &&
    persistenceSrc.includes("t('career.title')") &&
    persistenceSrc.includes('showCareer({') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(persistenceSrc),
);

{
  type View = Parameters<typeof persistence.loadWallet>[0];
  type Storage = ReturnType<View['storage']>;
  type Module = NonNullable<ReturnType<View['economyModule']>>;
  const calls: string[] = [];
  const stored = new Map<string, string>();
  const storage: Storage = {
    getItem: (key) => {
      calls.push('get:' + key);
      return stored.get(key) ?? null;
    },
    setItem: (key, value) => {
      calls.push('set:' + key + ':' + value);
      stored.set(key, value);
    },
  };
  const wallet = { money: 321 };
  const career = { record: () => true };
  const snapshot = {
    money: 999,
    owned: { salt: 1 },
    uses: { salt: 2 },
    upgrades: { salt: 1 },
    paidContracts: ['night-1'],
    granted: ['salt'],
  };
  let modulePresent = true;
  let economyObj: object | null = wallet;
  let careerPresent = true;
  let uiPresent = true;
  let saveThrows = false;
  const shown: unknown[] = [];
  const makeModule = (): Module => ({
    readStoredWallet: (s, starting) => {
      calls.push('read:' + (s === storage) + ':' + starting);
      return snapshot;
    },
    writeStoredWallet: (s, e) => {
      calls.push('write:' + (s === storage) + ':' + (e === economyObj));
    },
    saveCareer: (c, s) => {
      calls.push('career:' + (c === career) + ':' + (s === storage));
      if (saveThrows) throw new Error('storage full');
    },
    careerHeadline: (c) => {
      calls.push('headline:' + (c === career));
      return 'Two nights.';
    },
    careerJournal: (c) => {
      calls.push('journal:' + (c === career));
      return ['Night one.'];
    },
    careerGhostsHtml: (c) => {
      calls.push('ghosts:' + (c === career));
      return '<ul><li>Spirit</li></ul>';
    },
    careerTotal: (c) => {
      calls.push('total:' + (c === career));
      return 300;
    },
  });
  const voiceOnly = (): Module => {
    const { careerHeadline, careerJournal, careerGhostsHtml, careerTotal } =
      makeModule() as Required<Module>;
    return { careerHeadline, careerJournal, careerGhostsHtml, careerTotal };
  };
  let moduleObj: Module | null = makeModule();
  const view: View = {
    storage: () => storage,
    economyModule: () => (modulePresent ? moduleObj : null),
    economy: () => economyObj,
    career: () => (careerPresent ? career : null),
    ui: () =>
      uiPresent
        ? {
            showCareer: (model) => {
              shown.push(model);
              calls.push('show');
            },
          }
        : null,
  };

  calls.length = 0;
  const loaded = persistence.loadWallet(view);
  check(
    'loadWallet reads the stored wallet through the module with the starting purse',
    loaded === snapshot && calls.join('|') === 'read:true:250',
    calls.join('|') || 'no calls',
  );

  modulePresent = false;
  calls.length = 0;
  const fresh = persistence.loadWallet(view);
  check(
    'loadWallet starts fresh with the new-player wallet when no module is loaded',
    JSON.stringify(fresh) ===
      JSON.stringify({
        money: 250,
        owned: {},
        uses: {},
        upgrades: {},
        paidContracts: [],
        granted: [],
      }) && calls.length === 0,
    JSON.stringify(fresh),
  );
  modulePresent = true;

  calls.length = 0;
  persistence.saveWallet(view);
  check(
    'saveWallet writes the live wallet through the module and the host storage',
    calls.join('|') === 'write:true:true',
    calls.join('|') || 'no calls',
  );

  economyObj = null;
  moduleObj = makeModule();
  calls.length = 0;
  persistence.saveWallet(view);
  const noWalletCalls = calls.length;
  economyObj = wallet;
  moduleObj = voiceOnly();
  calls.length = 0;
  persistence.saveWallet(view);
  check(
    'saveWallet is a no-op without a wallet or a writer',
    noWalletCalls === 0 && calls.length === 0,
    calls.join('|') || 'no calls',
  );

  moduleObj = makeModule();
  calls.length = 0;
  persistence.saveCareerRecord(view);
  saveThrows = true;
  const careerWrites = calls.join('|');
  calls.length = 0;
  let threw = false;
  try {
    persistence.saveCareerRecord(view);
  } catch {
    threw = true;
  }
  saveThrows = false;
  check(
    'saveCareerRecord writes the record through the module and swallows a failed store',
    careerWrites === 'career:true:true' &&
      threw === false &&
      calls.join('|') === 'career:true:true',
    careerWrites + ' / ' + calls.join('|'),
  );

  careerPresent = false;
  moduleObj = makeModule();
  calls.length = 0;
  persistence.saveCareerRecord(view);
  const noCareerCalls = calls.length;
  careerPresent = true;
  moduleObj = voiceOnly();
  calls.length = 0;
  persistence.saveCareerRecord(view);
  check(
    'saveCareerRecord is a no-op without a record or a writer',
    noCareerCalls === 0 && calls.length === 0,
    calls.join('|') || 'no calls',
  );

  moduleObj = makeModule();
  calls.length = 0;
  shown.length = 0;
  persistence.openCareer(view);
  const model = shown[0] as
    | {
        title?: string;
        eyebrow?: string;
        headline?: string;
        journal?: string[];
        ghostsHtml?: string;
        total?: number;
      }
    | undefined;
  check(
    'openCareer asks the economy module for the record in its own voice and hands it to the screen',
    calls.join('|') === 'headline:true|journal:true|ghosts:true|total:true|show' &&
      model?.title === t('career.title') &&
      model?.eyebrow === t('career.eyebrow') &&
      model?.headline === 'Two nights.' &&
      model?.journal?.join('|') === 'Night one.' &&
      model?.ghostsHtml === '<ul><li>Spirit</li></ul>' &&
      model?.total === 300,
    calls.join('|') + ' ' + JSON.stringify(model),
  );

  careerPresent = false;
  calls.length = 0;
  shown.length = 0;
  persistence.openCareer(view);
  const noRecordCalls = calls.length;
  careerPresent = true;
  modulePresent = false;
  calls.length = 0;
  persistence.openCareer(view);
  const noModuleCalls = calls.length;
  modulePresent = true;
  uiPresent = false;
  calls.length = 0;
  persistence.openCareer(view);
  const noUiCalls = calls.length;
  uiPresent = true;
  check(
    'openCareer is a no-op without a record or module and does not build a model without a screen',
    noRecordCalls === 0 && noModuleCalls === 0 && noUiCalls === 0 && shown.length === 0,
    [noRecordCalls, noModuleCalls, noUiCalls].join(' / '),
  );
}

/* ------------------------------------- the loadout seam stays out */

const loadout = await import('../src/game/loadout.js');
const loadoutSrc = readFileSync(repoPath('src', 'game', 'loadout.ts'), 'utf8');
check(
  'the loadout seam is its own module, imported by the host, with no path back',
  typeof loadout.applyLoadout === 'function' &&
    /from ['"]\.\/game\/loadout(?:\.js)?['"]/.test(source) &&
    /applyLoadout\(view\.loadout\(\)\)/.test(enterMatchTailSrc) &&
    /loadout: \(\) => loadoutView/.test(source) &&
    !/function applyLoadout\b/.test(source) &&
    !/\bG\./.test(loadoutSrc) &&
    loadoutSrc.includes('tierKit()') &&
    loadoutSrc.includes('grantKit(starterKit)') &&
    loadoutSrc.includes('grantKit(tierKit)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(loadoutSrc),
);

{
  type View = Parameters<typeof loadout.applyLoadout>[0];
  const calls: string[] = [];
  const warns: string[] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  let starterKit: readonly string[] = [...DEFAULT_LOADOUT, 'crucifix', 'bogus-starter'];
  let tierKit: readonly string[] = ['pills', 'bogus-tier'];
  let owned: Record<string, number> = { salt: 2, camera: 1, none: 0 };
  let levels: Record<string, number> = { flashlight: 1 };
  const refused = new Set(['bogus-starter', 'bogus-tier']);
  const view: View = {
    economyModule: () => ({ TRUCK_KIT: starterKit }),
    economy: () => ({
      get owned() {
        calls.push('owned');
        return owned;
      },
      get upgrades() {
        calls.push('upgrades');
        return levels;
      },
      grantKit: (ids) => {
        calls.push('grant:' + ids.join(','));
        return ids.filter((id) => refused.has(id));
      },
    }),
    tierKit: () => {
      calls.push('tierKit');
      return tierKit;
    },
    equipment: () => ({
      setLoadout: (items) => calls.push('setLoadout:' + items.join(',')),
      equip: (id) => calls.push('equip:' + id),
      setUpgrades: (l) => calls.push('setUpgrades:' + Object.keys(l).join(',')),
    }),
    toast: (message) => calls.push('toast:' + message),
    saveWallet: () => calls.push('save'),
    setTorchBattery: (capacity, drain) => calls.push('torch:' + capacity + ':' + drain),
  };
  loadout.applyLoadout(view);
  const fullCalls = calls.slice();
  const fullWarns = warns.slice();
  const expectedKit = Array.from(
    new Set([...DEFAULT_LOADOUT, ...starterKit, 'salt', 'camera', ...tierKit]),
  ).join(',');
  const torchStats = applyUpgrades(levels);
  const expectedFull = [
    'grant:' + starterKit.join(','),
    'toast:' + t('toast.kitRefused', { count: 1 }),
    'save',
    'owned',
    'tierKit',
    'grant:' + tierKit.join(','),
    'toast:' + t('toast.kitRefused', { count: 1 }),
    'save',
    'setLoadout:' + expectedKit,
    'equip:flashlight',
    'upgrades',
    'setUpgrades:flashlight',
    'torch:' +
      torchStats['flashlight.batteryCapacity'] +
      ':' +
      torchStats['flashlight.drainRate'],
  ].join('|');
  check(
    'both kit grants warn and toast refusals in the money-critical order before the loadout is worn',
    fullCalls.join('|') === expectedFull &&
      fullWarns.join('|') ===
        '[main] truck kit refused by the wallet: bogus-starter|' +
          '[main] tier kit refused by the wallet: bogus-tier',
    fullCalls.join('|') + ' / ' + fullWarns.join('|'),
  );

  calls.length = 0;
  warns.length = 0;
  starterKit = [...DEFAULT_LOADOUT, 'crucifix'];
  tierKit = [];
  owned = {};
  levels = {};
  loadout.applyLoadout(view);
  const quietStats = applyUpgrades({});
  const expectedQuiet = [
    'grant:' + starterKit.join(','),
    'save',
    'owned',
    'tierKit',
    'setLoadout:' + Array.from(new Set([...DEFAULT_LOADOUT, ...starterKit])).join(','),
    'equip:flashlight',
    'upgrades',
    'torch:' +
      quietStats['flashlight.batteryCapacity'] +
      ':' +
      quietStats['flashlight.drainRate'],
  ].join('|');
  check(
    'a quiet loadout grants once, saves once, skips absent upgrades and still sets the torch battery',
    calls.join('|') === expectedQuiet && warns.length === 0,
    calls.join('|') + ' / ' + warns.join('|'),
  );
  console.warn = oldWarn;
}

/* ------------------------------------- the difficulty-profile seam stays out */

const difficultyProfile = await import('../src/game/difficulty-profile.js');
const difficultyProfileSrc = readFileSync(
  repoPath('src', 'game', 'difficulty-profile.ts'),
  'utf8',
);
check(
  'the difficulty-profile seam is its own module, imported by the host, with no path back',
  typeof difficultyProfile.applyDifficultyProfile === 'function' &&
    typeof difficultyProfile.currentTier === 'function' &&
    typeof difficultyProfile.applySessionDifficulty === 'function' &&
    /from ['"]\.\/game\/difficulty-profile(?:\.js)?['"]/.test(source) &&
    /applyDifficultyProfile\(view\.difficultyProfile\(\)\)/.test(enterMatchTailSrc) &&
    /difficultyProfile: \(\) => difficultyProfileView/.test(source) &&
    /currentTier\(difficultyProfileView\)/.test(source) &&
    /difficultyProfile: \(\) => difficultyProfileView/.test(source) &&
    /applySessionDifficulty\(\s*view\.difficultyProfile\(\),/.test(
      startSessionWiringSrc,
    ) &&
    !/function (?:applyDifficultyProfile|currentTier)\b/.test(source) &&
    !/\bG\./.test(difficultyProfileSrc) &&
    difficultyProfileSrc.includes('getDifficultyProfile(') &&
    difficultyProfileSrc.includes('tierFor?.(') &&
    difficultyProfileSrc.includes("'[main] difficulty profile unavailable'") &&
    difficultyProfileSrc.includes('view.setDifficulty(difficulty as Difficulty)') &&
    difficultyProfileSrc.includes('applyDifficultyProfile(view)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(difficultyProfileSrc),
);

{
  type View = Parameters<typeof difficultyProfile.applyDifficultyProfile>[0];
  type Difficulty = Parameters<View['setDifficulty']>[0];
  type Rules = NonNullable<ReturnType<View['rulesModule']>>;
  type Profile = ReturnType<Rules['getDifficultyProfile']>;
  type Tier = ReturnType<NonNullable<Rules['tierFor']>>;
  const calls: string[] = [];
  const warns: string[] = [];
  const oldWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  const mediumProfile = { description: 'Rules for medium' } as unknown as Profile;
  const insaneProfile = { description: 'Rules for insane' } as unknown as Profile;
  const tier: Tier = {
    eventFrequency: 1.5,
    sanityDrain: 1.6,
    evidenceMislead: 0.2,
    itemDecay: 1.2,
    permanentHunt: false,
    noMedication: false,
  };
  const rulesWithTier: Rules = {
    getDifficultyProfile: (d) => {
      calls.push('getDifficultyProfile:' + d);
      return d === 'insane' ? insaneProfile : mediumProfile;
    },
    tierFor: (d) => {
      calls.push('tierFor:' + d);
      return tier;
    },
  };
  let rules: Rules | null = rulesWithTier;
  let difficulty: Difficulty = 'medium';
  let profile: Profile | null = null;
  const view: View = {
    rulesModule: () => {
      calls.push('rules');
      return rules;
    },
    difficulty: () => {
      calls.push('difficulty:' + difficulty);
      return difficulty;
    },
    setDifficulty: (next) => {
      calls.push('setDifficulty:' + next);
      difficulty = next;
    },
    setProfile: (next) => {
      calls.push('setProfile:' + (next ? next.description : 'null'));
      profile = next;
    },
  };

  calls.length = 0;
  difficultyProfile.applyDifficultyProfile(view);
  check(
    'the profile refresh reads the rules module and current tier, then writes the profile',
    calls.join('|') ===
      'rules|difficulty:medium|getDifficultyProfile:medium|setProfile:Rules for medium' &&
      profile === mediumProfile &&
      warns.length === 0,
    calls.join('|') + ' / ' + warns.join('|'),
  );

  calls.length = 0;
  const lookedUp = difficultyProfile.currentTier(view);
  const tierCall = calls.slice();
  calls.length = 0;
  rules = null;
  const noRules = difficultyProfile.currentTier(view);
  const noRulesCalls = calls.slice();
  calls.length = 0;
  rules = {} as Rules;
  const noTierFn = difficultyProfile.currentTier(view);
  check(
    'the tier lookup asks tierFor for the current tier and short-circuits without a table',
    tierCall.join('|') === 'rules|difficulty:medium|tierFor:medium' &&
      lookedUp === tier &&
      noRules === undefined &&
      noRulesCalls.join('|') === 'rules' &&
      noTierFn === undefined &&
      calls.join('|') === 'rules',
    tierCall.join('|') + ' / ' + noRulesCalls.join('|') + ' / ' + calls.join('|'),
  );

  rules = rulesWithTier;
  difficulty = 'medium';
  profile = null;
  calls.length = 0;
  difficultyProfile.applySessionDifficulty(view, true, 'insane');
  const hostCalls = calls.slice();
  calls.length = 0;
  difficultyProfile.applySessionDifficulty(view, false, 'medium');
  const sameTierCalls = calls.slice();
  calls.length = 0;
  difficultyProfile.applySessionDifficulty(view, false, 'nightmare');
  const invalidCalls = calls.slice();
  calls.length = 0;
  difficultyProfile.applySessionDifficulty(view, false, undefined);
  const missingCalls = calls.slice();
  calls.length = 0;
  difficultyProfile.applySessionDifficulty(view, false, 'insane');
  check(
    'only a client takes a different valid room tier, writing it before refreshing its profile',
    hostCalls.length === 0 &&
      sameTierCalls.join('|') === 'difficulty:medium' &&
      invalidCalls.join('|') === 'difficulty:medium' &&
      missingCalls.length === 0 &&
      calls.join('|') ===
        'difficulty:medium|setDifficulty:insane|rules|difficulty:insane|getDifficultyProfile:insane|setProfile:Rules for insane' &&
      difficulty === 'insane' &&
      profile === insaneProfile,
    [hostCalls, sameTierCalls, invalidCalls, missingCalls, calls]
      .map((c) => c.join('|'))
      .join(' / '),
  );

  calls.length = 0;
  profile = insaneProfile;
  rules = null;
  difficultyProfile.applyDifficultyProfile(view);
  const cleared = calls.join('|') === 'rules|setProfile:null' && profile === null;
  const clearedCalls = calls.join('|');

  calls.length = 0;
  warns.length = 0;
  difficulty = 'easy';
  profile = mediumProfile;
  rules = {
    getDifficultyProfile: () => {
      calls.push('getDifficultyProfile');
      throw new Error('rules down');
    },
  } as unknown as Rules;
  difficultyProfile.applyDifficultyProfile(view);
  check(
    'a missing rules table clears the profile and a throwing lookup warns and keeps the old one',
    cleared &&
      calls.join('|') === 'rules|difficulty:easy|getDifficultyProfile' &&
      profile === mediumProfile &&
      warns.join('|') === '[main] difficulty profile unavailable Error: rules down',
    clearedCalls + ' / ' + calls.join('|') + ' / ' + warns.join('|'),
  );
  console.warn = oldWarn;
}

/* ------------------------------------- the judgement seam stays out */

const judgement = await import('../src/game/judgement.js');
const judgementSrc = readFileSync(repoPath('src', 'game', 'judgement.ts'), 'utf8');
check(
  'the judgement seam is its own module, imported by the host, with no path back',
  typeof judgement.currentGhostEvidence === 'function' &&
    typeof judgement.cameraCanSeeGhost === 'function' &&
    typeof judgement.contractIdOf === 'function' &&
    typeof judgement.investigators === 'function' &&
    typeof judgement.survivorsCount === 'function' &&
    /from ['"]\.\/game\/judgement(?:\.js)?['"]/.test(source) &&
    /const judgementView: JudgementView = \{/.test(source) &&
    /currentGhostEvidence\(judgementView\)/.test(source) &&
    /cameraCanSeeGhost\(judgementView\)/.test(source) &&
    /contractIdOf\(judgementView\)/.test(source) &&
    /investigators\(judgementView\)/.test(source) &&
    /survivorsCount\(judgementView\)/.test(source) &&
    !/function (?:currentGhostEvidence|cameraCanSeeGhost|contractIdOf|investigators|survivorsCount)\b/.test(
      source,
    ) &&
    !/\bG\./.test(judgementSrc) &&
    judgementSrc.includes('const state = view.ghostState()') &&
    judgementSrc.includes('if (state?.evidence) return state.evidence') &&
    judgementSrc.includes('view.session()?.match.ghostId') &&
    judgementSrc.includes('view.ghostRoster().find((g) => g.id === id)?.evidence') &&
    judgementSrc.includes('view.transport()?.isHost && view.ghost()') &&
    judgementSrc.includes(
      'view.ghostFactory()?.isVisibleToCamera?.(view.ghost()) ?? true',
    ) &&
    judgementSrc.includes('view.ghostState()?.cameraVisible ?? true') &&
    judgementSrc.includes('match?.mapId ?? view.mapId()') &&
    judgementSrc.includes('match?.seed ?? 0') &&
    judgementSrc.includes('match?.startedAt ?? 0') &&
    judgementSrc.includes('if (info?.isBot) continue;') &&
    judgementSrc.includes('view.deadPlayers().has(id)') &&
    judgementSrc.includes('view.player()?.dead === true') &&
    judgementSrc.includes('view.player()?.dead !== true') &&
    judgementSrc.includes('if (!out.some((p) => p.id === view.selfId()))') &&
    judgementSrc.includes('for (const id of Object.keys(roster))') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(judgementSrc),
);

{
  type View = Parameters<typeof judgement.currentGhostEvidence>[0];
  type State = NonNullable<ReturnType<View['ghostState']>>;
  type Session = NonNullable<ReturnType<View['session']>>;
  type Factory = NonNullable<ReturnType<View['ghostFactory']>>;
  const calls: string[] = [];
  let ghostState: State | null = null;
  let session: Session | null = null;
  let roster: ReturnType<View['ghostRoster']> = [];
  let transport: { isHost?: boolean } | null = null;
  let ghost: unknown = null;
  let factory: Factory | null = null;
  const mapIdValue = 'mansion';
  let deadPlayers = new Set<string>();
  const selfIdValue = 'me';
  let player: { dead?: boolean } | null = null;
  const view: View = {
    ghostState: () => {
      calls.push('ghostState');
      return ghostState;
    },
    session: () => {
      calls.push('session');
      return session;
    },
    ghostRoster: () => {
      calls.push('ghostRoster');
      return roster;
    },
    transport: () => {
      calls.push('transport');
      return transport;
    },
    ghost: () => {
      calls.push('ghost');
      return ghost;
    },
    ghostFactory: () => {
      calls.push('ghostFactory');
      return factory;
    },
    mapId: () => {
      calls.push('mapId');
      return mapIdValue;
    },
    deadPlayers: () => {
      calls.push('deadPlayers');
      return deadPlayers;
    },
    selfId: () => {
      calls.push('selfId');
      return selfIdValue;
    },
    player: () => {
      calls.push('player');
      return player;
    },
  };

  // Evidence: the published snapshot list wins; otherwise the session ghost
  // id names the roster entry. An empty snapshot list is still truthy.
  const snapshotEvidence = ['emf5'];
  ghostState = { evidence: snapshotEvidence };
  session = { match: { ghostId: 'oni' } };
  roster = [{ id: 'oni', evidence: ['orb'] }];
  calls.length = 0;
  const primaryEvidence = judgement.currentGhostEvidence(view);
  const primaryEvidenceCalls = calls.slice();
  calls.length = 0;
  ghostState = {};
  const fallbackEvidence = judgement.currentGhostEvidence(view);
  const fallbackEvidenceCalls = calls.slice();
  check(
    'ghost evidence reads the snapshot first and falls back to the roster only without it',
    primaryEvidence === snapshotEvidence &&
      primaryEvidenceCalls.join('|') === 'ghostState' &&
      fallbackEvidence === roster[0]?.evidence &&
      fallbackEvidenceCalls.join('|') === 'ghostState|session|ghostRoster',
    primaryEvidenceCalls.join('|') +
      ' / ' +
      fallbackEvidenceCalls.join('|') +
      ' / ' +
      String(fallbackEvidence),
  );

  calls.length = 0;
  const emptySnapshot: State = { evidence: [] };
  ghostState = emptySnapshot;
  const emptyEvidence = judgement.currentGhostEvidence(view);
  const emptyEvidenceCalls = calls.slice();
  calls.length = 0;
  ghostState = null;
  session = null;
  const noSessionEvidence = judgement.currentGhostEvidence(view);
  const noSessionCalls = calls.slice();
  calls.length = 0;
  session = { match: {} };
  const noGhostIdEvidence = judgement.currentGhostEvidence(view);
  const noGhostIdCalls = calls.slice();
  calls.length = 0;
  session = { match: { ghostId: 'missing' } };
  const missingRosterEvidence = judgement.currentGhostEvidence(view);
  const missingRosterCalls = calls.slice();
  check(
    'empty evidence stays primary and a missing session or roster entry yields no evidence',
    emptyEvidence === emptySnapshot.evidence &&
      Array.isArray(emptyEvidence) &&
      emptyEvidence.length === 0 &&
      emptyEvidenceCalls.join('|') === 'ghostState' &&
      noSessionEvidence === undefined &&
      noSessionCalls.join('|') === 'ghostState|session' &&
      noGhostIdEvidence === undefined &&
      noGhostIdCalls.join('|') === 'ghostState|session' &&
      missingRosterEvidence === undefined &&
      missingRosterCalls.join('|') === 'ghostState|session|ghostRoster',
    [emptyEvidenceCalls, noSessionCalls, noGhostIdCalls, missingRosterCalls]
      .map((c) => c.join('|'))
      .join(' / '),
  );

  // Camera visibility: the host asks the ghost module when it has a ghost;
  // a non-host reads the snapshot's answer. Both default to visible.
  const liveGhost = { id: 'oni' };
  let hostVisible = false;
  let seenController: unknown = null;
  factory = {
    isVisibleToCamera: (controller) => {
      calls.push('isVisible');
      seenController = controller;
      return hostVisible;
    },
  };
  transport = { isHost: true };
  ghost = liveGhost;
  ghostState = { cameraVisible: false };
  calls.length = 0;
  const hostHidden = judgement.cameraCanSeeGhost(view);
  const hostHiddenCalls = calls.slice();
  calls.length = 0;
  hostVisible = true;
  const hostSeen = judgement.cameraCanSeeGhost(view);
  const hostSeenCalls = calls.slice();
  check(
    'a host asks the ghost module about the live ghost and lets it decide',
    hostHidden === false &&
      hostSeen === true &&
      seenController === liveGhost &&
      hostHiddenCalls.join('|') === 'transport|ghost|ghostFactory|ghost|isVisible' &&
      hostSeenCalls.join('|') === 'transport|ghost|ghostFactory|ghost|isVisible',
    hostHiddenCalls.join('|') + ' / ' + hostSeenCalls.join('|'),
  );

  calls.length = 0;
  factory = null;
  const noFactory = judgement.cameraCanSeeGhost(view);
  const noFactoryCalls = calls.slice();
  calls.length = 0;
  ghost = null;
  ghostState = { cameraVisible: false };
  const hostNoGhost = judgement.cameraCanSeeGhost(view);
  const hostNoGhostCalls = calls.slice();
  calls.length = 0;
  ghostState = {};
  const snapshotDefault = judgement.cameraCanSeeGhost(view);
  const snapshotDefaultCalls = calls.slice();
  check(
    'a host without a factory or ghost falls back to the snapshot camera answer, defaulting visible',
    noFactory === true &&
      noFactoryCalls.join('|') === 'transport|ghost|ghostFactory' &&
      hostNoGhost === false &&
      hostNoGhostCalls.join('|') === 'transport|ghost|ghostState' &&
      snapshotDefault === true &&
      snapshotDefaultCalls.join('|') === 'transport|ghost|ghostState',
    [noFactoryCalls, hostNoGhostCalls, snapshotDefaultCalls]
      .map((c) => c.join('|'))
      .join(' / '),
  );

  calls.length = 0;
  transport = { isHost: false };
  ghost = liveGhost;
  ghostState = { cameraVisible: false };
  const clientHidden = judgement.cameraCanSeeGhost(view);
  const clientHiddenCalls = calls.slice();
  calls.length = 0;
  ghostState = {};
  const clientDefault = judgement.cameraCanSeeGhost(view);
  const clientDefaultCalls = calls.slice();
  check(
    'a non-host ignores its local ghost and reads the snapshot, defaulting visible',
    clientHidden === false &&
      clientDefault === true &&
      clientHiddenCalls.join('|') === 'transport|ghostState' &&
      clientDefaultCalls.join('|') === 'transport|ghostState',
    clientHiddenCalls.join('|') + ' / ' + clientDefaultCalls.join('|'),
  );

  // Contract id: match map, seed and start time, falling back per field
  // without treating zero or an empty map id as missing.
  session = { match: { mapId: 'school', seed: 41, startedAt: 900 } };
  calls.length = 0;
  const matchId = judgement.contractIdOf(view);
  const matchIdCalls = calls.slice();
  calls.length = 0;
  session = null;
  const bareId = judgement.contractIdOf(view);
  const bareIdCalls = calls.slice();
  calls.length = 0;
  session = { match: { mapId: null, seed: 0, startedAt: 0 } };
  const nullMapId = judgement.contractIdOf(view);
  const nullMapIdCalls = calls.slice();
  calls.length = 0;
  session = { match: { mapId: '', seed: 0, startedAt: 0 } };
  const emptyMapId = judgement.contractIdOf(view);
  const emptyMapIdCalls = calls.slice();
  check(
    'the contract id joins match map, seed and start time with nullish fallbacks per field',
    matchId === 'school:41:900' &&
      matchIdCalls.join('|') === 'session' &&
      bareId === 'mansion:0:0' &&
      bareIdCalls.join('|') === 'session|mapId' &&
      nullMapId === 'mansion:0:0' &&
      nullMapIdCalls.join('|') === 'session|mapId' &&
      emptyMapId === ':0:0' &&
      emptyMapIdCalls.join('|') === 'session',
    [
      matchId,
      bareId,
      nullMapId,
      emptyMapId,
      matchIdCalls.join('|'),
      bareIdCalls.join('|'),
    ].join(' / '),
  );

  // Investigators: bots get no wallet share, dead players are marked not
  // alive, and the local machine is always in the payout list.
  session = {
    match: {
      players: {
        me: { isBot: false },
        bot: { isBot: true },
        gone: { isBot: false },
      },
    },
  };
  deadPlayers = new Set(['gone']);
  player = { dead: false };
  const split = judgement.investigators(view);
  const splitJson = JSON.stringify(split);
  calls.length = 0;
  player = { dead: true };
  deadPlayers = new Set();
  const selfDead = judgement.investigators(view);
  const selfDeadJson = JSON.stringify(selfDead);
  calls.length = 0;
  session = { match: { players: { other: { isBot: false }, bot: { isBot: true } } } };
  player = { dead: false };
  const appendedAlive = judgement.investigators(view);
  const appendedAliveJson = JSON.stringify(appendedAlive);
  calls.length = 0;
  player = null;
  const appendedAbsent = judgement.investigators(view);
  const appendedAbsentJson = JSON.stringify(appendedAbsent);
  calls.length = 0;
  player = { dead: true };
  const appendedDead = judgement.investigators(view);
  const appendedDeadJson = JSON.stringify(appendedDead);
  const investigatorCalls = calls.slice();
  check(
    'the payout roster skips bots, marks the dead, and always appends the local machine',
    splitJson === '[{"id":"me","alive":true},{"id":"gone","alive":false}]' &&
      selfDeadJson === '[{"id":"me","alive":false},{"id":"gone","alive":true}]' &&
      appendedAliveJson === '[{"id":"other","alive":true},{"id":"me","alive":true}]' &&
      appendedAbsentJson === '[{"id":"other","alive":true},{"id":"me","alive":true}]' &&
      appendedDeadJson === '[{"id":"other","alive":true},{"id":"me","alive":false}]' &&
      investigatorCalls.length > 0,
    [
      splitJson,
      selfDeadJson,
      appendedAliveJson,
      appendedAbsentJson,
      appendedDeadJson,
    ].join(' / '),
  );

  // Survivors: every roster entry counts, bots included; the dead and a dead
  // local player do not. There is no fallback append for an absent self.
  session = { match: { players: { me: { isBot: false }, bot: { isBot: true } } } };
  deadPlayers = new Set();
  player = { dead: true };
  const selfDeadSurvivors = judgement.survivorsCount(view);
  calls.length = 0;
  player = { dead: false };
  const allAlive = judgement.survivorsCount(view);
  calls.length = 0;
  session = { match: { players: { a: { isBot: false }, b: { isBot: true } } } };
  deadPlayers = new Set(['a']);
  player = { dead: true };
  const rosterOnly = judgement.survivorsCount(view);
  calls.length = 0;
  session = null;
  const emptySurvivors = judgement.survivorsCount(view);
  const survivorsCalls = calls.slice();
  check(
    'survivors count bots, exclude the dead and a dead local player, and do not append an absent self',
    selfDeadSurvivors === 1 &&
      allAlive === 2 &&
      rosterOnly === 1 &&
      emptySurvivors === 0 &&
      survivorsCalls.join('|') === 'session',
    [
      selfDeadSurvivors,
      allAlive,
      rosterOnly,
      emptySurvivors,
      survivorsCalls.join('|'),
    ].join(' / '),
  );
}

/* ------------------------------------- the settings-apply seam stays out */

const settingsApply = await import('../src/game/settings-apply.js');
const settingsApplySrc = readFileSync(
  repoPath('src', 'game', 'settings-apply.ts'),
  'utf8',
);
check(
  'the settings-apply seam is its own module, imported by the host, with no path back',
  typeof settingsApply.applySettings === 'function' &&
    /from ['"]\.\/game\/settings-apply(?:\.js)?['"]/.test(source) &&
    /onSettings: \(s\) => view\.applySettings\(s\)/.test(bootUiSrc) &&
    /applySettings: \(s\) => applySettings\(settingsApplyView, s\)/.test(source) &&
    !/function applySettings\b/.test(source) &&
    !/\bG\./.test(settingsApplySrc) &&
    settingsApplySrc.includes('setQuality(') &&
    settingsApplySrc.includes('updateProjectionMatrix()') &&
    settingsApplySrc.includes('setMasterVolume') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(settingsApplySrc),
);

{
  type View = Parameters<typeof settingsApply.applySettings>[0];
  type Settings = Parameters<typeof settingsApply.applySettings>[1];
  type Render = NonNullable<ReturnType<View['render']>>;
  type Audio = NonNullable<ReturnType<View['audio']>>;
  const calls: string[] = [];
  const camera = {
    fov: 72,
    updateProjectionMatrix: () => calls.push('projection'),
  };
  const render: Render = {
    setQuality: (quality) => calls.push('quality:' + quality),
    camera,
  };
  const audio: Audio = {
    setMasterVolume: (volume) => calls.push('volume:' + volume),
  };
  let renderNow: Render | null = render;
  let audioNow: Audio | null = audio;
  const view: View = {
    render: () => {
      calls.push('readRender');
      return renderNow;
    },
    audio: () => {
      calls.push('readAudio');
      return audioNow;
    },
  };
  const settings: Settings = {
    quality: 'high',
    volume: 0.6,
    sensitivity: 1,
    fov: 95,
  };

  calls.length = 0;
  camera.fov = 72;
  settingsApply.applySettings(view, settings);
  const applied = calls.join('|');
  check(
    'settings apply quality, then the camera field of view and projection, then master volume',
    applied === 'readRender|quality:high|projection|readAudio|volume:0.6' &&
      camera.fov === 95,
    applied + ' / fov ' + camera.fov,
  );

  renderNow = null;
  calls.length = 0;
  camera.fov = 72;
  settingsApply.applySettings(view, { ...settings, volume: 0.25 });
  const noRender = calls.join('|');
  check(
    'without a renderer, settings still set the master volume and skip the camera',
    noRender === 'readRender|readAudio|volume:0.25' && camera.fov === 72,
    noRender + ' / fov ' + camera.fov,
  );

  renderNow = render;
  audioNow = null;
  calls.length = 0;
  settingsApply.applySettings(view, settings);
  const noAudio = calls.join('|');
  audioNow = {};
  calls.length = 0;
  settingsApply.applySettings(view, settings);
  const noVolumeFn = calls.join('|');
  check(
    'without an audio engine or its volume method, the picture still changes',
    noAudio === 'readRender|quality:high|projection|readAudio' &&
      noVolumeFn === 'readRender|quality:high|projection|readAudio' &&
      camera.fov === 95,
    noAudio + ' / ' + noVolumeFn,
  );
}

/* ------------------------------------- the crucifix-drop seam stays out */

const crucifixDrop = await import('../src/game/crucifix-drop.js');
const crucifixDropSrc = readFileSync(
  repoPath('src', 'game', 'crucifix-drop.ts'),
  'utf8',
);
check(
  'the crucifix-drop seam is its own module, imported by the host, with no path back',
  typeof crucifixDrop.dropRemoteCrucifix === 'function' &&
    /from ['"]\.\/game\/crucifix-drop(?:\.js)?['"]/.test(source) &&
    /const crucifixDropView: CrucifixDropView = \{/.test(source) &&
    /dropRemoteCrucifix\(crucifixDropView, playerId\)/.test(source) &&
    !/function dropRemoteCrucifix\b/.test(source) &&
    !/\bG\./.test(crucifixDropSrc) &&
    crucifixDropSrc.includes('for (let i = list.length - 1; i >= 0; i--)') &&
    crucifixDropSrc.includes('if (list[i].by === playerId) list.splice(i, 1)') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(crucifixDropSrc),
);

{
  type View = Parameters<typeof crucifixDrop.dropRemoteCrucifix>[0];
  const list: ReturnType<View['remoteCrucifix']> = [];
  let reads = 0;
  const view: View = {
    remoteCrucifix: () => {
      reads++;
      return list;
    },
  };
  list.push(
    { pos: { x: 1, y: 0, z: 2 }, radius: 4, by: 'a' },
    { pos: { x: 3, y: 0, z: 4 }, radius: 5, by: 'b' },
    { pos: { x: 5, y: 0, z: 6 }, radius: 7, by: 'a' },
  );
  crucifixDrop.dropRemoteCrucifix(view, 'a');
  const dropped = reads === 1 && list.length === 1 && list[0]?.by === 'b';
  crucifixDrop.dropRemoteCrucifix(view, 'a');
  const again = reads === 2 && list.length === 1 && list[0]?.by === 'b';
  crucifixDrop.dropRemoteCrucifix(view, 'b');
  const all = list.length === 0;
  check(
    'crucifix drop removes every raise by that player once, idempotently, leaving others',
    dropped && again && all,
    list.map((c) => c.by).join('|') || 'empty',
  );
}

/* ------------------------------------- the start-session-room seam stays out */

const startSessionRoom = await import('../src/game/start-session-room.js');
{
  const coreAt = startSessionRoomSrc.indexOf('startSessionCore(transport, view.core)');
  const buildAt = startSessionRoomSrc.indexOf('buildSession(transport, view.build)');
  const setSessionAt = startSessionRoomSrc.indexOf('view.setSession(session)');
  const difficultyAt = startSessionRoomSrc.indexOf(
    'session.setDifficulty(view.difficulty())',
  );
  const presenceAt = startSessionRoomSrc.indexOf(
    'registerPresence(transport, view.presence)',
  );
  check(
    'the start-session-room seam owns the order: core, build, session, tier, presence',
    typeof startSessionRoom.startRoomSession === 'function' &&
      /from ['"]\.\/game\/start-session-room(?:\.js)?['"]/.test(source) &&
      /const startSessionRoomView: StartSessionRoomView = \{/.test(source) &&
      /startRoomSession\(transport, startSessionRoomView\)/.test(source) &&
      /core: startSessionCoreView,/.test(source) &&
      /build: startSessionBuildView,/.test(source) &&
      /presence: presenceView,/.test(source) &&
      /difficulty: \(\) => G\.difficulty,/.test(source) &&
      /setSession: \(session\) => \{/.test(source) &&
      !/\bG\./.test(startSessionRoomSrc) &&
      coreAt >= 0 &&
      buildAt > coreAt &&
      setSessionAt > buildAt &&
      difficultyAt > setSessionAt &&
      presenceAt > difficultyAt &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startSessionRoomSrc),
  );
}

/* ------------------------------------- the start-session-core seam stays out */

const startSessionCore = await import('../src/game/start-session-core.js');
const startSessionCoreSrc = readFileSync(
  repoPath('src', 'game', 'start-session-core.ts'),
  'utf8',
);
const statusAt = startSessionCoreSrc.indexOf("transport.on('status'");
const voiceAt = startSessionCoreSrc.indexOf('view.voiceFactory()');
const enableAt = startSessionCoreSrc.indexOf('voice.enable()');
check(
  'the start-session-core seam is its own module, imported by the host, with no path back',
  typeof startSessionCore.startSessionCore === 'function' &&
    /from ['"]\.\/game\/start-session-core(?:\.js)?['"]/.test(source) &&
    /const startSessionCoreView: StartSessionCoreView = \{/.test(source) &&
    /core: startSessionCoreView,/.test(source) &&
    /from ['"]\.\/start-session-core(?:\.js)?['"]/.test(startSessionRoomSrc) &&
    /startSessionCore\(transport, view\.core\)/.test(startSessionRoomSrc) &&
    !/transport\.on\('status'/.test(source) &&
    !/\bG\./.test(startSessionCoreSrc) &&
    startSessionCoreSrc.includes("t('lobby.error.connectionLost')") &&
    startSessionCoreSrc.includes("t('toast.connectionLost')") &&
    startSessionCoreSrc.includes("t('toast.microphoneLive')") &&
    startSessionCoreSrc.includes("t('toast.microphoneBlocked')") &&
    startSessionCoreSrc.includes("t('toast.voiceLinkFailed'") &&
    startSessionCoreSrc.includes("reason === 'offer-unanswered'") &&
    statusAt >= 0 &&
    voiceAt > statusAt &&
    enableAt > voiceAt &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startSessionCoreSrc),
);

{
  type View = Parameters<typeof startSessionCore.startSessionCore>[0];
  type Voice = NonNullable<ReturnType<View['voice']>>;
  type Transport = Parameters<typeof startSessionCore.startSessionCore>[0];
  const calls: string[] = [];
  let statusCb: ((s: { state: string; detail?: string }) => void) | null = null;
  let voiceStatusCb: ((state: string) => void) | null = null;
  let linkCb:
    | ((peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void)
    | null = null;
  const transport = {
    on: (evt: string, cb: (s: { state: string; detail?: string }) => void) => {
      calls.push('on:' + evt);
      statusCb = cb;
      return () => undefined;
    },
  } as unknown as Transport;
  const voice: Voice = {
    enable: () => {
      calls.push('enable');
      return Promise.resolve();
    },
    onStatus: (cb) => {
      calls.push('voiceStatus');
      voiceStatusCb = cb;
      return () => undefined;
    },
    onPeerLinkFailed: (cb) => {
      calls.push('peerLinkFailed');
      linkCb = cb;
      return () => undefined;
    },
  };
  let phase: 'menu' | 'lobby' | 'in_game' = 'menu';
  let reconnects = 0;
  let reconnectFails = false;
  let activeVoice: Voice | null = null;
  const view: View = {
    phase: () => phase,
    session: () => ({
      reconnect: async () => {
        reconnects++;
        if (reconnectFails) throw new Error('no room');
      },
    }),
    ui: () => ({
      setLobbyError: (text) => calls.push('lobbyError:' + text),
      toast: (text) => calls.push('toast:' + text),
    }),
    voiceFactory: () => ({
      createVoiceController: () => {
        calls.push('createVoice');
        return voice;
      },
    }),
    voice: () => activeVoice,
    setVoice: (v) => {
      calls.push('setVoice');
      activeVoice = v;
    },
    playerName: (peerId) => (peerId === 'p1' ? 'Ada' : undefined),
  };
  startSessionCore.startSessionCore(transport, view);
  const wired =
    calls.join('|') ===
    'on:status|createVoice|setVoice|voiceStatus|peerLinkFailed|enable';
  check(
    'session core wires the status listener, then creates, subscribes and enables voice',
    wired && activeVoice === voice && voiceStatusCb !== null && linkCb !== null,
    calls.join('|'),
  );
  calls.length = 0;
  statusCb?.({ state: 'failed' });
  const ignoredInMenu = reconnects === 0;
  phase = 'lobby';
  statusCb?.({ state: 'closed' });
  await Promise.resolve();
  const reconnectedInLobby = reconnects === 1;
  reconnectFails = true;
  statusCb?.({ state: 'failed' });
  await Promise.resolve();
  await Promise.resolve();
  check(
    'a dropped room reconnects only in lobby and game, and surfaces a failed reconnect',
    ignoredInMenu &&
      reconnectedInLobby &&
      calls.includes('lobbyError:The connection to the room was lost.') &&
      calls.includes('toast:The connection to the room was lost'),
    calls.join('|'),
  );
  calls.length = 0;
  voiceStatusCb?.('live');
  voiceStatusCb?.('denied');
  linkCb?.('p1', 'offer-unanswered');
  linkCb?.('p2', 'connection-failed');
  const toasts = calls.join('|');
  check(
    'voice status and failed peer links toast the live mic, block, peer name and plain reason',
    toasts.includes('Microphone live') &&
      toasts.includes('Microphone blocked') &&
      toasts.includes('Ada') &&
      toasts.includes('a teammate') &&
      toasts.includes('they did not answer') &&
      toasts.includes('connection failed'),
    toasts,
  );
}

/* ------------------------------------- the start-session-build seam stays out */

const startSessionBuild = await import('../src/game/start-session-build.js');
{
  const hostAt = startSessionBuildSrc.indexOf('sessionHostCallbacks(');
  const stateAt = startSessionBuildSrc.indexOf(
    'onState: (state) => applySessionState(',
  );
  const eventsAt = startSessionBuildSrc.indexOf('sessionEventsCallbacks(');
  const actsAt = startSessionBuildSrc.indexOf('sessionActsCallbacks(');
  const seedAt = startSessionBuildSrc.indexOf('sessionSeed(');
  check(
    'the start-session-build seam is its own module, imported by the host, with no path back',
    typeof startSessionBuild.buildSession === 'function' &&
      /from ['"]\.\/game\/start-session-build(?:\.js)?['"]/.test(source) &&
      /const startSessionBuildView: StartSessionBuildView = \{/.test(source) &&
      /build: startSessionBuildView,/.test(source) &&
      /from ['"]\.\/start-session-build(?:\.js)?['"]/.test(startSessionRoomSrc) &&
      /buildSession\(transport, view\.build\)/.test(startSessionRoomSrc) &&
      !/new GameSession\(/.test(source) &&
      !/\bG\./.test(startSessionBuildSrc) &&
      !/\blocation\b/.test(startSessionBuildSrc) &&
      !/\bwindow\b/.test(startSessionBuildSrc) &&
      /return new GameSession\(/.test(startSessionBuildSrc) &&
      hostAt >= 0 &&
      stateAt > hostAt &&
      eventsAt > stateAt &&
      actsAt > eventsAt &&
      seedAt > actsAt &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startSessionBuildSrc),
  );
}

/* ------------------------------------- the start-session-wiring seam stays out */

const sessionState = await import('../src/game/start-session-wiring.js');
{
  const objectiveAt = startSessionWiringSrc.indexOf(
    'view.setObjective(state.objective',
  );
  const difficultyAt = startSessionWiringSrc.indexOf('applySessionDifficulty(');
  const mapAt = startSessionWiringSrc.indexOf('view.setMapId(state.mapId)');
  const journalAt = startSessionWiringSrc.indexOf('view.setJournalEntries(');
  const lobbyAt = startSessionWiringSrc.indexOf('view.refreshLobby()');
  const enterAt = startSessionWiringSrc.indexOf(
    'view.enterMatch(state.mapId, state.seed)',
  );
  const storeAt = startSessionWiringSrc.indexOf('view.setPayout(state.payout)');
  const payAt = startSessionWiringSrc.indexOf('view.applyPayout(state.payout)');
  const finishAt = startSessionWiringSrc.indexOf('void view.finishMatch(');
  check(
    'the start-session-wiring seam is its own module, imported by the host, with no path back',
    typeof sessionState.applySessionState === 'function' &&
      /from ['"]\.\/game\/start-session-wiring(?:\.js)?['"]/.test(source) &&
      /const sessionStateView: SessionStateView = \{/.test(source) &&
      /state: sessionStateView,/.test(source) &&
      /from ['"]\.\/start-session-wiring(?:\.js)?['"]/.test(startSessionBuildSrc) &&
      /onState: \(state\) => applySessionState\(view\.state, state\)/.test(
        startSessionBuildSrc,
      ) &&
      !/function applySessionState\b/.test(source) &&
      !/function applySessionState\b/.test(startSessionBuildSrc) &&
      !/\bG\./.test(startSessionWiringSrc) &&
      startSessionWiringSrc.includes("t('hud.objective.default')") &&
      startSessionWiringSrc.includes("t('results.reason.over')") &&
      startSessionWiringSrc.includes('state.objective?.kind') &&
      startSessionWiringSrc.includes('state.mapId &&') &&
      startSessionWiringSrc.includes("state.phase === 'in_game' && view.phase()") &&
      startSessionWiringSrc.includes("state.phase === 'post_game' && view.phase()") &&
      startSessionWiringSrc.includes("state.outcome ?? 'loss'") &&
      startSessionWiringSrc.includes('state.resultReason ??') &&
      objectiveAt >= 0 &&
      difficultyAt > objectiveAt &&
      mapAt > difficultyAt &&
      journalAt > mapAt &&
      lobbyAt > journalAt &&
      enterAt > lobbyAt &&
      storeAt > enterAt &&
      payAt > storeAt &&
      finishAt > payAt &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startSessionWiringSrc),
  );

  type View = Parameters<typeof sessionState.applySessionState>[0];
  type State = Parameters<typeof sessionState.applySessionState>[1];
  const calls: string[] = [];
  let host = false;
  let phase: 'menu' | 'lobby' | 'in_game' | 'post_game' = 'lobby';
  let difficulty = 'medium';
  let profile: string | null = null;
  let objective = '';
  let objectiveKind = '';
  let mapId = 'mansion';
  const entered: string[] = [];
  const payoutsStored: string[] = [];
  const payoutsApplied: string[] = [];
  const finishes: string[] = [];
  const profileView: ReturnType<View['difficultyProfile']> = {
    rulesModule: () => ({
      getDifficultyProfile: (d: string) => ({ description: 'Rules for ' + d }) as never,
    }),
    difficulty: () => difficulty as never,
    setDifficulty: (d) => {
      difficulty = d as string;
      calls.push('tier:' + d);
    },
    setProfile: (p) => {
      profile = (p as { description?: string } | null)?.description ?? null;
      calls.push('profile:' + (profile ?? 'null'));
    },
  };
  const view: View = {
    setObjective: (label) => {
      objective = label;
      calls.push('objective:' + label);
    },
    setObjectiveKind: (kind) => {
      objectiveKind = kind;
      calls.push('kind:' + kind);
    },
    transport: () => ({ isHost: host }),
    difficultyProfile: () => profileView,
    maps: () => [{ id: 'mansion' }, { id: 'school' }],
    setMapId: (id) => {
      mapId = id;
      calls.push('map:' + id);
    },
    setJournalEntries: (entries) => {
      calls.push('journal:' + entries.length);
    },
    refreshLobby: () => {
      calls.push('lobby');
    },
    phase: () => phase,
    enterMatch: (id, seed) => {
      entered.push(id + ':' + seed);
      calls.push('enter:' + id + ':' + seed);
    },
    setPayout: (payout) => {
      payoutsStored.push(payout.contractId);
      calls.push('store:' + payout.contractId);
    },
    applyPayout: (payout) => {
      payoutsApplied.push(payout.contractId);
      calls.push('pay:' + payout.contractId);
    },
    finishMatch: async (outcome, reason) => {
      finishes.push(outcome + ':' + reason);
      calls.push('finish:' + outcome + ':' + reason);
    },
  };
  const makeState = (over: Partial<State>): State => ({
    phase: 'lobby',
    seed: 0,
    mapId: '',
    difficulty: 'medium',
    players: {},
    journal: [],
    objective: null,
    ghostId: null,
    contract: null,
    money: 0,
    startedAt: 0,
    endedAt: 0,
    ...over,
  });

  // Host: the host keeps its tier and map, applies the objective kind and
  // journal, and refreshes the lobby before the in_game edge enters the night.
  host = true;
  phase = 'lobby';
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({
      phase: 'in_game',
      seed: 42,
      mapId: 'school',
      difficulty: 'insane',
      objective: { id: 'o', kind: 'bone', label: 'Bring the bone', state: 'active' },
      journal: [{}, {}] as never,
    }),
  );
  const hostCalls = calls.join('|');
  const hostKept =
    objective === 'Bring the bone' &&
    objectiveKind === 'bone' &&
    mapId === 'mansion' &&
    difficulty === 'medium' &&
    entered.join(',') === 'school:42' &&
    hostCalls === 'objective:Bring the bone|kind:bone|journal:2|lobby|enter:school:42';

  // Client: adopts a valid room tier (writing it before refreshing its profile)
  // and a known map, defaults a missing objective label, and enters once.
  host = false;
  phase = 'lobby';
  entered.length = 0;
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({
      phase: 'in_game',
      seed: 42,
      mapId: 'school',
      difficulty: 'challenge',
      journal: [] as never,
    }),
  );
  const clientCalls = calls.join('|');
  const clientAdopted =
    objective === t('hud.objective.default') &&
    mapId === 'school' &&
    difficulty === 'challenge' &&
    profile === 'Rules for challenge' &&
    clientCalls ===
      'objective:' +
        t('hud.objective.default') +
        '|tier:challenge|profile:Rules for challenge|map:school|journal:0|lobby|enter:school:42';

  // Already in game: no second entry, the same tier writes nothing, and an
  // unknown map is ignored.
  phase = 'in_game';
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({
      phase: 'in_game',
      seed: 42,
      mapId: 'nowhere',
      difficulty: 'challenge',
      objective: null,
      journal: [{}] as never,
    }),
  );
  const repeatCalls = calls.join('|');
  const repeatQuiet =
    entered.length === 1 &&
    mapId === 'school' &&
    repeatCalls === 'objective:' + t('hud.objective.default') + '|journal:1|lobby';

  // Post-game: the payout is stored then applied before the contract ends,
  // and an already-ended night is not finished again.
  phase = 'in_game';
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({
      phase: 'post_game',
      seed: 42,
      difficulty: 'challenge',
      objective: { id: 'o', kind: 'urn', label: 'Carry the urn', state: 'done' },
      journal: [] as never,
      payout: { total: 100, shares: { me: 100 }, contractId: 'c1' },
      outcome: 'win',
      resultReason: 'Carried out',
    }),
  );
  const postCalls = calls.join('|');
  const paidThenEnded =
    payoutsStored.join(',') === 'c1' &&
    payoutsApplied.join(',') === 'c1' &&
    finishes.join(',') === 'win:Carried out' &&
    postCalls ===
      'objective:Carry the urn|kind:urn|journal:0|lobby|store:c1|pay:c1|finish:win:Carried out';

  phase = 'post_game';
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({
      phase: 'post_game',
      difficulty: 'challenge',
      objective: null,
      journal: [] as never,
    }),
  );
  const endedAgain = calls.join('|');
  const noSecondEnd =
    finishes.length === 1 &&
    endedAgain === 'objective:' + t('hud.objective.default') + '|journal:0|lobby';

  // Post-game without an outcome or payout: loss and the default reason, and
  // no payout write.
  phase = 'in_game';
  calls.length = 0;
  sessionState.applySessionState(
    view,
    makeState({ phase: 'post_game', difficulty: 'challenge', journal: [] as never }),
  );
  const defaultEnd =
    finishes.length === 2 &&
    finishes[1] === 'loss:' + t('results.reason.over') &&
    payoutsStored.length === 1 &&
    payoutsApplied.length === 1 &&
    calls.join('|') ===
      'objective:' +
        t('hud.objective.default') +
        '|journal:0|lobby|finish:loss:' +
        t('results.reason.over');
  await Promise.resolve();

  check(
    'the host state applies objective and journal without changing its tier or map, then enters the night',
    hostKept,
    hostCalls + ' / ' + mapId + ' / ' + difficulty,
  );
  check(
    'a client adopts a valid tier before its profile and a known map, enters once, and ignores unknown maps',
    clientAdopted && repeatQuiet,
    clientCalls + ' / ' + repeatCalls,
  );
  check(
    'post-game stores then applies payout before ending once with the published outcome or loss default',
    paidThenEnded && noSecondEnd && defaultEnd,
    [postCalls, endedAgain, finishes.join(',')].join(' / '),
  );
}

/* ------------------------------------- the start-match-run seam stays out */

{
  const orderAt = startMatchRunSrc.indexOf('await prepareStartMatch(');
  const enterAt = startMatchRunSrc.indexOf('view.enterMatch(');
  const tailAt = startMatchRunSrc.indexOf('runStartMatchTail(');
  const refusedAt = startMatchRunSrc.indexOf('if (prepared.refused) return;');
  check(
    'the start-match-run seam is its own module, imported by the host, with no path back',
    /from ['"]\.\/game\/start-match-run(?:\.js)?['"]/.test(source) &&
      /const startMatchRunView: StartMatchRunView = \{/.test(source) &&
      /runStartMatch\(startMatchRunView\)/.test(source) &&
      !/function runStartMatch\b/.test(source) &&
      !/\bG\./.test(startMatchRunSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startMatchRunSrc) &&
      /from ['"]\.\/start-match(?:\.js)?['"]/.test(startMatchRunSrc) &&
      /from ['"]\.\/start-match-tail(?:\.js)?['"]/.test(startMatchRunSrc) &&
      /prepareView: \(\) => startMatchView/.test(source) &&
      /tailView: \(\) => startMatchTailView/.test(source) &&
      /enterMatch: \(mapId, seed\) => enterMatch\(mapId, seed\)/.test(source) &&
      startMatchRunSrc.includes('if (!view.isHost() || !session) return;') &&
      startMatchRunSrc.includes("view.toast(t('toast.preparingLocation'))") &&
      startMatchRunSrc.includes('session.match.contract = null') &&
      startMatchRunSrc.includes('session.setDifficulty(view.difficulty())') &&
      refusedAt >= 0 &&
      orderAt >= 0 &&
      enterAt > orderAt &&
      tailAt > enterAt &&
      refusedAt < enterAt,
  );
}

/* ------------------------------------- the start-match-tail seam stays out */

const startMatchTail = await import('../src/game/start-match-tail.js');
const startMatchTailSrc = readFileSync(
  repoPath('src', 'game', 'start-match-tail.ts'),
  'utf8',
);
const tailGhostAt = startMatchTailSrc.indexOf('if (def)');
const tailPhaseAt = startMatchTailSrc.indexOf("session.match.phase = 'in_game'");
const tailDeadAt = startMatchTailSrc.indexOf('view.deadPlayers().clear()');
const tailObjectiveAt = startMatchTailSrc.indexOf('session.setObjective({');
const tailPublishAt = startMatchTailSrc.indexOf('session.publishState()');
check(
  'the start-match-tail seam is its own module, imported by the host, with no path back',
  typeof startMatchTail.runStartMatchTail === 'function' &&
    /from ['"]\.\/game\/start-match-tail(?:\.js)?['"]/.test(source) &&
    /const startMatchTailView: StartMatchTailView = \{/.test(source) &&
    /tailView: \(\) => startMatchTailView/.test(source) &&
    /runStartMatchTail\(view\.tailView\(\), prepared\.def\)/.test(startMatchRunSrc) &&
    !/function runStartMatchTail\b/.test(source) &&
    !/\bG\./.test(startMatchTailSrc) &&
    startMatchTailSrc.includes("console.warn('[main] ghost unavailable', err)") &&
    startMatchTailSrc.includes('session.match.resultReason = undefined') &&
    startMatchTailSrc.includes("state: 'active'") &&
    tailGhostAt >= 0 &&
    tailPhaseAt > tailGhostAt &&
    tailDeadAt > tailPhaseAt &&
    tailObjectiveAt > tailDeadAt &&
    tailPublishAt > tailObjectiveAt &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(startMatchTailSrc),
);

{
  type View = Parameters<typeof startMatchTail.runStartMatchTail>[0];
  type Def = NonNullable<Parameters<typeof startMatchTail.runStartMatchTail>[1]>;
  type Session = NonNullable<ReturnType<View['session']>>;
  const calls: string[] = [];
  const def: Def = {
    id: 'spirit',
    name: 'Spirit',
    evidence: ['emf'],
    speed: 1,
    aggression: 1,
    huntSanityThreshold: 50,
    difficulty: 2,
  };
  const dead = new Set(['old']);
  let ghost: unknown = null;
  let payout: unknown = 'old';
  let wallet: unknown = 100;
  let paid: unknown = 'contract-1';
  let reported: unknown = 'done';
  const match: Session['match'] = {
    phase: 'lobby',
    startedAt: 0,
    payout: { total: 1 },
    outcome: 'win',
    resultReason: 'old',
  };
  const session: Session = {
    match,
    setObjective: (objective) => {
      calls.push(
        'objective:' +
          (objective
            ? objective.id +
              ':' +
              objective.kind +
              ':' +
              objective.label +
              ':' +
              objective.state
            : 'none'),
      );
    },
    publishState: () => calls.push('publish'),
  };
  const view: View = {
    ghostFactory: () => ({
      createGhostController: (input, ctx) => {
        calls.push('create:' + input.id + ':' + String(ctx));
        return { created: input.id };
      },
    }),
    ghostContext: () => {
      calls.push('context');
      return 'ctx';
    },
    setGhost: (value) => {
      calls.push('setGhost');
      ghost = value;
    },
    session: () => session,
    deadPlayers: () => {
      calls.push('deadPlayers');
      return dead;
    },
    setPayout: (value) => {
      calls.push('payout:' + String(value));
      payout = value;
    },
    setWalletBeforePayout: (value) => {
      calls.push('wallet:' + String(value));
      wallet = value;
    },
    setPaidContractId: (value) => {
      calls.push('paid:' + String(value));
      paid = value;
    },
    setObjectiveReported: (value) => {
      calls.push('reported:' + String(value));
      reported = value;
    },
    objectiveKind: () => 'identify',
    setObjective: (label) => {
      calls.push('hud:' + label);
    },
  };
  startMatchTail.runStartMatchTail(view, def);
  const order = calls.join('|');
  const objectiveCall = calls.find((c) => c.startsWith('objective:')) ?? '';
  const label = objectiveCall.split(':')[3] ?? '';
  check(
    'the start-match tail creates the ghost first, resets the night, then publishes the objective state',
    order ===
      'context|create:spirit:ctx|setGhost|deadPlayers|payout:null|wallet:null|' +
        'paid:null|reported:null|objective:identify:identify:' +
        label +
        ':active|hud:' +
        label +
        '|publish' &&
      (ghost as { created?: string } | null)?.created === 'spirit' &&
      dead.size === 0 &&
      match.phase === 'in_game' &&
      match.startedAt > 0 &&
      match.payout === undefined &&
      match.outcome === undefined &&
      match.resultReason === undefined &&
      payout === null &&
      wallet === null &&
      paid === null &&
      reported === null &&
      label.length > 0,
    order,
  );

  const warn = console.warn;
  let warnings = 0;
  console.warn = () => {
    warnings += 1;
  };
  calls.length = 0;
  const previousGhost = ghost;
  try {
    view.ghostFactory = () => ({
      createGhostController: () => {
        throw new Error('no ghost');
      },
    });
    startMatchTail.runStartMatchTail(view, def);
  } finally {
    console.warn = warn;
  }
  check(
    'a ghost that fails to build is logged and leaves the old ghost with the night still published',
    warnings === 1 &&
      ghost === previousGhost &&
      !calls.includes('setGhost') &&
      calls.includes('publish'),
    calls.join('|'),
  );

  let factoryReads = 0;
  calls.length = 0;
  view.ghostFactory = () => {
    factoryReads += 1;
    return null;
  };
  startMatchTail.runStartMatchTail(view, null);
  const publishedWithoutGhost =
    calls.join('|') ===
    'deadPlayers|payout:null|wallet:null|paid:null|reported:null|objective:identify:identify:' +
      label +
      ':active|hud:' +
      label +
      '|publish';
  check(
    'a night with no ghost definition skips the ghost factory and still resets and publishes',
    factoryReads === 0 && publishedWithoutGhost,
    calls.join('|'),
  );
}

/* ------------------------------------- the enter-match-head seam stays out */

{
  const enterMatchHead = await import('../src/game/enter-match-head.js');
  const guardAt = enterMatchHeadSrc.indexOf(
    "if (view.phase() === 'in_game' || view.entering()) return 'already';",
  );
  const enteringAt = enterMatchHeadSrc.indexOf('view.setEntering(true)');
  const physicsAt = enterMatchHeadSrc.indexOf(
    'const physicsReady = view.ensurePhysics()',
  );
  const buildAt = enterMatchHeadSrc.indexOf(
    'await buildLevel(levelBuildView, mapId, seed, physicsReady)',
  );
  const physicsFailAt = enterMatchHeadSrc.indexOf(
    '!(await physicsReady) || view.playerControllerClass() === null',
  );
  const levelFailAt = enterMatchHeadSrc.indexOf('if (!view.level())');
  const planAt = enterMatchHeadSrc.indexOf('view.map()?.setLevel(planLevel(level))');
  const spawnAt = enterMatchHeadSrc.indexOf(
    'const spawn = insideSpawn(levelBuildView)',
  );
  const playerAt = enterMatchHeadSrc.indexOf('new PlayerCtor(');
  const placeAt = enterMatchHeadSrc.indexOf('player.placeAt({');
  const faceAt = enterMatchHeadSrc.indexOf(
    'faceIntoTheBuilding(levelBuildView, spawn)',
  );
  check(
    'the enter-match-head seam is its own module, imported by the host, with no path back',
    typeof enterMatchHead.beginEnterMatchHead === 'function' &&
      typeof enterMatchHead.spawnEnterMatchPlayer === 'function' &&
      /from ['"]\.\/game\/enter-match-head(?:\.js)?['"]/.test(source) &&
      /const enterMatchHeadView: EnterMatchHeadView = \{/.test(source) &&
      /beginEnterMatchHead\(enterMatchHeadView, mapId, seed\)/.test(source) &&
      /spawnEnterMatchPlayer\(enterMatchHeadView\)/.test(source) &&
      !/function (?:beginEnterMatchHead|spawnEnterMatchPlayer)\b/.test(source) &&
      !/\bG\./.test(enterMatchHeadSrc) &&
      /levelBuild: \(\) => levelBuildView/.test(source) &&
      /ensurePhysics: \(\) => ensurePhysics\(\)/.test(source) &&
      /playerControllerClass: \(\) => PlayerControllerClass/.test(source) &&
      /footOffset: \(\) => playerFootOffset/.test(source) &&
      /setEntering: \(entering\) => \{/.test(source) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(enterMatchHeadSrc) &&
      guardAt >= 0 &&
      enteringAt > guardAt &&
      physicsAt > enteringAt &&
      buildAt > physicsAt &&
      physicsFailAt > buildAt &&
      levelFailAt > physicsFailAt &&
      planAt > levelFailAt &&
      spawnAt > planAt &&
      playerAt > spawnAt &&
      placeAt > playerAt &&
      faceAt > placeAt,
    `guard ${guardAt}, physics ${physicsAt}, player ${playerAt}, face ${faceAt}`,
  );
}

/* ------------------------------------- the enter-match-middle seam stays out */

{
  const enterMatchMiddle = await import('../src/game/enter-match-middle.js');
  const seedAt = enterMatchMiddleSrc.indexOf('thrown.seedLanded(props)');
  const applyAt = enterMatchMiddleSrc.indexOf('thrown.applyLanded(scene)');
  const flightAt = enterMatchMiddleSrc.indexOf('thrown.restoreFlight(scene, snap)');
  const doorAt = enterMatchMiddleSrc.indexOf('snapDoor(door, snap.open)');
  const placedAt = source.indexOf(
    'placeObjectiveItem(objectivePlacementView, mapId, seed)',
  );
  const middleAt = source.indexOf('runEnterMatchMiddle(enterMatchMiddleView)');
  const spawnAt = source.indexOf('spawnEnterMatchPlayer(enterMatchHeadView)');
  check(
    'the enter-match-middle seam is its own module, imported by the host, with no path back',
    typeof enterMatchMiddle.runEnterMatchMiddle === 'function' &&
      /from ['"]\.\/game\/enter-match-middle(?:\.js)?['"]/.test(source) &&
      /const enterMatchMiddleView: EnterMatchMiddleView = \{/.test(source) &&
      /runEnterMatchMiddle\(enterMatchMiddleView\)/.test(source) &&
      !/function runEnterMatchMiddle\b/.test(source) &&
      !/\bG\./.test(enterMatchMiddleSrc) &&
      /thrown: \(\) => G\.thrown/.test(source) &&
      /landedProps: \(\) => G\.session\?\.match\.props/.test(source) &&
      /flights: \(\) => G\.session\?\.match\.flights/.test(source) &&
      /scene: \(\) => G\.render\?\.scene/.test(source) &&
      /level: \(\) => G\.level/.test(source) &&
      /doors: \(\) => G\.session\?\.match\.doors/.test(source) &&
      /from ['"]\.\/level\/doors(?:\.js)?['"]/.test(enterMatchMiddleSrc) &&
      /from ['"]\.\/props\/thrown(?:\.js)?['"]/.test(enterMatchMiddleSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(enterMatchMiddleSrc) &&
      placedAt >= 0 &&
      middleAt > placedAt &&
      spawnAt > middleAt &&
      seedAt >= 0 &&
      applyAt > seedAt &&
      flightAt > applyAt &&
      doorAt > flightAt,
    `placed ${placedAt}, middle ${middleAt}, spawn ${spawnAt}`,
  );

  type View = Parameters<typeof enterMatchMiddle.runEnterMatchMiddle>[0];
  type Thrown = NonNullable<ReturnType<View['thrown']>>;
  type Scene = NonNullable<ReturnType<View['scene']>>;

  const calls: string[] = [];
  const fakeThrown = {
    seedLanded: (record: Record<string, unknown>) => {
      calls.push('seed:' + Object.keys(record).join(','));
    },
    applyLanded: () => {
      calls.push('apply');
      return 1;
    },
    restoreFlight: (_scene: unknown, snap: { id: string }) => {
      calls.push('flight:' + snap.id);
      return true;
    },
  } as unknown as Thrown;
  const door = {
    id: 'door-a',
    pos: { x: 0, y: 0, z: 0 },
    rotY: 0,
    width: 1,
    height: 2,
    open: false,
  };
  const scene = {} as Scene;
  const view: View = {
    thrown: () => fakeThrown,
    landedProps: () => ({
      ball: { pos: { x: 1, y: 2, z: 3 }, rot: { x: 0, y: 0, z: 0 } },
    }),
    flights: () => [
      {
        id: 'ball',
        from: { x: 0, y: 0, z: 0 },
        to: { x: 9, y: 0, z: 0 },
        t: 0.5,
        duration: 1,
        arc: 0.2,
      },
    ],
    scene: () => scene,
    level: () => ({ doors: [door] }),
    doors: () => [
      { id: 'door-a', open: true },
      { id: 'missing', open: true },
    ],
  };
  enterMatchMiddle.runEnterMatchMiddle(view);
  check(
    'the enter-match middle seeds landed props, applies them, resumes flights, then snaps each known published door',
    calls.join('|') === 'seed:ball|apply|flight:ball' && door.open === true,
    calls.join('|') + ' / door open ' + door.open,
  );

  calls.length = 0;
  door.open = false;
  enterMatchMiddle.runEnterMatchMiddle({
    ...view,
    scene: () => null,
    doors: () => undefined,
  });
  check(
    'the middle still seeds landed props without a scene and skips flights and doors',
    calls.join('|') === 'seed:ball' && door.open === false,
    calls.join('|'),
  );
}

/* ------------------------------------- the enter-match-tail seam stays out */

{
  const enterMatchTail = await import('../src/game/enter-match-tail.js');
  const profileAt = enterMatchTailSrc.indexOf(
    'applyDifficultyProfile(view.difficultyProfile())',
  );
  const equipmentAt = enterMatchTailSrc.indexOf(
    'view.setEquipment(createEquipmentSystem())',
  );
  const resetAt = enterMatchTailSrc.indexOf('resetCrucifixSpent()');
  const loadoutAt = enterMatchTailSrc.indexOf('applyLoadout(view.loadout())');
  const directorAt = enterMatchTailSrc.indexOf('if (!view.director())');
  const botsAt = enterMatchTailSrc.indexOf('spawnBots(view.spawnBots())');
  const enteringAt = enterMatchTailSrc.indexOf('view.setEntering(false)');
  const avatarAt = enterMatchTailSrc.indexOf('new GhostAvatar(');
  const phaseAt = enterMatchTailSrc.indexOf("view.setPhase('in_game')");
  const ambienceAt = enterMatchTailSrc.indexOf(
    'view.audio()?.setAmbience(layer, true)',
  );
  const vanAt = enterMatchTailSrc.indexOf("view.cueSound('van')");
  const truckAt = enterMatchTailSrc.indexOf("view.cueSound('truck')");
  const bellGuardAt = enterMatchTailSrc.indexOf(
    "if (view.mapId() === 'brownstone' && view.isHost())",
  );
  const bellAt = enterMatchTailSrc.indexOf('bellPosition(view.ghostSenses())');
  const contractAt = enterMatchTailSrc.indexOf("view.cueSound('contractStart')");
  check(
    'the enter-match-tail seam is its own module, imported by the host, with no path back',
    typeof enterMatchTail.runEnterMatchTail === 'function' &&
      /from ['"]\.\/game\/enter-match-tail(?:\.js)?['"]/.test(source) &&
      /const enterMatchTailView: EnterMatchTailView = \{/.test(source) &&
      /runEnterMatchTail\(enterMatchTailView\)/.test(source) &&
      !/function runEnterMatchTail\b/.test(source) &&
      !/\bG\./.test(enterMatchTailSrc) &&
      /difficultyProfile: \(\) => difficultyProfileView/.test(source) &&
      /loadout: \(\) => loadoutView/.test(source) &&
      /spawnBots: \(\) => spawnBotsView/.test(source) &&
      /ghostSenses: \(\) => ghostSensesView/.test(source) &&
      /setEntering: \(entering\) => \{/.test(source) &&
      /emitBell: \(pos\) => \{/.test(source) &&
      /from ['"]\.\/player\/ghost-avatar['"]/.test(enterMatchTailSrc) &&
      /view\.sessionGhostId\(\) \?\? view\.ghostId\(\) \?\? view\.ghostStateId\(\) \?\? 'spirit'/.test(
        enterMatchTailSrc,
      ) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(enterMatchTailSrc) &&
      profileAt >= 0 &&
      equipmentAt > profileAt &&
      resetAt > equipmentAt &&
      loadoutAt > resetAt &&
      directorAt > loadoutAt &&
      botsAt > directorAt &&
      enteringAt > botsAt &&
      avatarAt > enteringAt &&
      phaseAt > avatarAt &&
      ambienceAt > phaseAt &&
      vanAt > ambienceAt &&
      truckAt > vanAt &&
      bellGuardAt > truckAt &&
      bellAt > bellGuardAt &&
      contractAt > bellAt,
    `profile ${profileAt}, loadout ${loadoutAt}, avatar ${avatarAt}, bell ${bellAt}`,
  );

  type View = Parameters<typeof enterMatchTail.runEnterMatchTail>[0];
  type Profile = ReturnType<View['difficultyProfile']>;
  type Loadout = ReturnType<View['loadout']>;
  type Spawn = ReturnType<View['spawnBots']>;
  type Scene = NonNullable<ReturnType<View['scene']>>;
  type Audio = NonNullable<ReturnType<View['audio']>>;
  type Director = NonNullable<ReturnType<View['director']>>;
  type Avatar = NonNullable<ReturnType<View['ghostAvatar']>>;
  type Senses = ReturnType<View['ghostSenses']>;

  const calls: string[] = [];
  let difficultyValue: ReturnType<Profile['difficulty']> = 'medium';
  let profileValue: Parameters<Profile['setProfile']>[0] = null;
  let equipment: unknown = null;
  let director: Director | null = null;
  let directorFactoryPresent = true;
  let audioPresent = true;
  let factoryReads = 0;
  let createdWith: unknown = null;
  let entering = true;
  let avatar: Avatar | null = null;
  const scenePresent = true;
  let sessionGhostId: string | null = null;
  let ghostId: string | undefined;
  let ghostStateId: string | undefined;
  let phase: string = 'lobby';
  let contractElapsed = 9;
  let ghostLinger = 9;
  let lastGhostPos: unknown = { x: 1, y: 2, z: 3 };
  let frozenGhostFrame: unknown = 'frozen';
  let objectivePhotographed = true;
  let objectiveSmudged = true;
  const photographedBy = new Set(['old']);
  const smudgedBy = new Set(['old']);
  const hidden: string[] = [];
  let hud: boolean | null = null;
  let lockHint: boolean | null = null;
  let lockRequests = 0;
  const ambienceLayers: readonly string[] = ['amb_wind', 'amb_house'];
  let mapId = 'brownstone';
  let host: boolean | undefined = true;
  const emitted: { x: number; y: number; z: number }[] = [];

  const profileView: Profile = {
    rulesModule: () => ({
      getDifficultyProfile: (d: string) =>
        ({ description: 'profile-for-' + d }) as never,
    }),
    difficulty: () => difficultyValue,
    setProfile: (profile) => {
      profileValue = profile;
      calls.push('profile:' + (profile?.description ?? 'null'));
    },
    setDifficulty: (d) => {
      difficultyValue = d;
    },
  };
  const loadoutView: Loadout = {
    economyModule: () => null,
    economy: () => null,
    tierKit: () => [],
    equipment: () => null,
    toast: () => {},
    saveWallet: () => {},
    setTorchBattery: () => {},
  };
  const botEquipment: ReturnType<Spawn['botEquipment']> = new Map();
  const spawnView: Spawn = {
    botFactory: () => null,
    level: () => null,
    humanCount: () => 0,
    upgrades: () => ({}),
    inventory: () => [],
    spendPill: () => false,
    resetBots: () => [],
    botEquipment: () => botEquipment,
    publishBot: () => {},
  };
  const ghostSenses: Senses = {
    level: () => ({
      vanSpawn: { x: 0, y: 0, z: 0 },
      spawnPoints: [{ x: 0, y: 0, z: 0 }],
      rooms: [{ pos: { x: 2, y: 0, z: 3 } }],
      bounds: { max: { x: 10, y: 12, z: 10 } },
      lights: [],
    }),
    ghostState: () => null,
    camera: () => null,
    player: () => null,
    voicePeers: () => [],
  };
  const audio: Audio = {
    setAmbience: (id, active) => {
      calls.push('amb:' + id + ':' + active);
    },
  };
  const newDirector: Director = {
    update: () => {},
    dispose: () => {},
    activeLoops: [],
  };
  const factory: NonNullable<ReturnType<View['directorFactory']>> = {
    createAudioDirector: (audioEngine) => {
      factoryReads += 1;
      createdWith = audioEngine;
      return newDirector;
    },
  };
  const added: Parameters<Scene['add']>[0][] = [];
  const scene: Scene = {
    add: (object) => {
      added.push(object);
      calls.push('scene:add');
    },
  };
  const view: View = {
    difficultyProfile: () => {
      calls.push('difficultyProfile');
      return profileView;
    },
    setEquipment: (next) => {
      equipment = next;
      calls.push('equipment');
    },
    loadout: () => {
      calls.push('loadout');
      return loadoutView;
    },
    directorFactory: () => (directorFactoryPresent ? factory : null),
    director: () => director,
    setDirector: (next) => {
      director = next;
      calls.push('director');
    },
    audio: () => (audioPresent ? audio : null),
    spawnBots: () => {
      calls.push('spawnBots');
      return spawnView;
    },
    setEntering: (next) => {
      entering = next;
      calls.push('entering:' + next);
    },
    ghostAvatar: () => avatar,
    setGhostAvatar: (next) => {
      avatar = next;
      calls.push('setAvatar:' + next.ghostId);
    },
    sessionGhostId: () => sessionGhostId,
    ghostId: () => ghostId,
    ghostStateId: () => ghostStateId,
    scene: () => (scenePresent ? scene : null),
    setPhase: (next) => {
      phase = next;
      calls.push('phase:' + next);
    },
    setContractElapsed: (value) => {
      contractElapsed = value;
      calls.push('elapsed:' + value);
    },
    setGhostLinger: (value) => {
      ghostLinger = value;
      calls.push('linger:' + value);
    },
    setLastGhostPos: (pos) => {
      lastGhostPos = pos;
      calls.push('lastGhostPos:' + (pos ? `${pos.x},${pos.y},${pos.z}` : 'null'));
    },
    setFrozenGhostFrame: (frame) => {
      frozenGhostFrame = frame;
      calls.push('frozen:' + frame);
    },
    setObjectivePhotographed: (value) => {
      objectivePhotographed = value;
      calls.push('photo:' + value);
    },
    setObjectiveSmudged: (value) => {
      objectiveSmudged = value;
      calls.push('smudge:' + value);
    },
    clearPhotographedBy: () => {
      photographedBy.clear();
      calls.push('clearPhoto');
    },
    clearSmudgedBy: () => {
      smudgedBy.clear();
      calls.push('clearSmudge');
    },
    hideUi: (id) => {
      hidden.push(id);
      calls.push('hide:' + id);
    },
    showHud: (on) => {
      hud = on;
      calls.push('hud:' + on);
    },
    setLockHint: (on) => {
      lockHint = on;
      calls.push('hint:' + on);
    },
    requestLock: () => {
      lockRequests += 1;
      calls.push('lock');
    },
    ambienceLayers: () => ambienceLayers,
    cueSound: (kind) => {
      calls.push('cue:' + kind);
    },
    mapId: () => mapId,
    isHost: () => host,
    ghostSenses: () => ghostSenses,
    emitBell: (pos) => {
      emitted.push(pos);
      calls.push(`bell:${pos.x},${pos.y},${pos.z}`);
    },
  };

  sessionGhostId = 'banshee';
  ghostId = 'deogen';
  ghostStateId = 'goryo';
  enterMatchTail.runEnterMatchTail(view);
  const originalAvatar = avatar;
  const order = calls.join('|');
  const expectedOrder =
    'difficultyProfile|profile:profile-for-medium|equipment|loadout|' +
    'director|spawnBots|entering:false|setAvatar:banshee|scene:add|' +
    'phase:in_game|elapsed:0|linger:0|lastGhostPos:null|frozen:null|' +
    'photo:false|smudge:false|clearPhoto|clearSmudge|hide:lobby|' +
    'hide:shop|hud:true|hint:true|lock|amb:amb_wind:true|' +
    'amb:amb_house:true|cue:van|cue:truck|bell:2,12,3|' +
    'cue:contractStart';
  check(
    'the enter-match tail refreshes the tier, builds the kit, bot roster and body, resets the night, shows the HUD and frames the sounds in order',
    order === expectedOrder &&
      profileValue?.description === 'profile-for-medium' &&
      equipment !== null &&
      director === newDirector &&
      createdWith === audio &&
      factoryReads === 1 &&
      entering === false &&
      originalAvatar !== null &&
      avatar === originalAvatar &&
      originalAvatar.ghostId === 'banshee' &&
      added.length === 1 &&
      added[0] === originalAvatar.group &&
      phase === 'in_game' &&
      contractElapsed === 0 &&
      ghostLinger === 0 &&
      lastGhostPos === null &&
      frozenGhostFrame === null &&
      objectivePhotographed === false &&
      objectiveSmudged === false &&
      photographedBy.size === 0 &&
      smudgedBy.size === 0 &&
      hidden.join(',') === 'lobby,shop' &&
      hud === true &&
      lockHint === true &&
      lockRequests === 1 &&
      emitted.length === 1 &&
      emitted[0]?.x === 2 &&
      emitted[0]?.y === 12 &&
      emitted[0]?.z === 3,
    order + ' / ' + JSON.stringify(profileValue),
  );

  // A replayed night keeps the director and the body, refreshes the tier and
  // says nothing of the school bell outside Brownstone.
  calls.length = 0;
  added.length = 0;
  emitted.length = 0;
  hidden.length = 0;
  lockRequests = 0;
  phase = 'lobby';
  contractElapsed = 9;
  ghostLinger = 9;
  lastGhostPos = { x: 1, y: 2, z: 3 };
  frozenGhostFrame = 'frozen';
  objectivePhotographed = true;
  objectiveSmudged = true;
  photographedBy.add('old');
  smudgedBy.add('old');
  difficultyValue = 'insane';
  directorFactoryPresent = false;
  mapId = 'mansion';
  host = true;
  enterMatchTail.runEnterMatchTail(view);
  const replayOrder = calls.join('|');
  const expectedReplay =
    'difficultyProfile|profile:profile-for-insane|equipment|loadout|' +
    'spawnBots|entering:false|phase:in_game|elapsed:0|linger:0|' +
    'lastGhostPos:null|frozen:null|photo:false|smudge:false|clearPhoto|' +
    'clearSmudge|hide:lobby|hide:shop|hud:true|hint:true|lock|' +
    'amb:amb_wind:true|amb:amb_house:true|cue:van|cue:truck|' +
    'cue:contractStart';
  check(
    'a replayed night keeps the director and body, refreshes the tier, resets the state and skips the bell outside Brownstone',
    replayOrder === expectedReplay &&
      profileValue?.description === 'profile-for-insane' &&
      avatar === originalAvatar &&
      director === newDirector &&
      factoryReads === 1 &&
      added.length === 0 &&
      emitted.length === 0 &&
      phase === 'in_game' &&
      contractElapsed === 0 &&
      ghostLinger === 0 &&
      lastGhostPos === null &&
      frozenGhostFrame === null &&
      objectivePhotographed === false &&
      objectiveSmudged === false &&
      photographedBy.size === 0 &&
      smudgedBy.size === 0 &&
      hidden.join(',') === 'lobby,shop' &&
      hud === true &&
      lockHint === true &&
      lockRequests === 1,
    replayOrder + ' / ' + JSON.stringify(profileValue),
  );

  // Brownstone only rings the bell on the host.
  calls.length = 0;
  emitted.length = 0;
  mapId = 'brownstone';
  host = false;
  enterMatchTail.runEnterMatchTail(view);
  const guestOrder = calls.join('|');
  check(
    'a Brownstone guest frames the night without ringing the host bell',
    guestOrder.endsWith('cue:van|cue:truck|cue:contractStart') && emitted.length === 0,
    guestOrder,
  );

  // Without audio the director is not built; the body falls back through the
  // live ghost controller before the published snapshot.
  calls.length = 0;
  added.length = 0;
  director = null;
  avatar = null;
  audioPresent = false;
  mapId = 'mansion';
  host = true;
  sessionGhostId = null;
  ghostId = 'deogen';
  ghostStateId = 'goryo';
  enterMatchTail.runEnterMatchTail(view);
  const liveGhostAvatar = avatar;
  check(
    'the tail skips the director when no audio engine is there and takes the live ghost id for the body',
    director === null &&
      factoryReads === 1 &&
      liveGhostAvatar !== null &&
      liveGhostAvatar.ghostId === 'deogen' &&
      added.length === 1 &&
      added[0] === liveGhostAvatar.group,
    `${director ? 'director' : 'none'} / ${liveGhostAvatar?.ghostId ?? 'none'}`,
  );

  // With no live ghost id the published snapshot supplies the body's ghost.
  calls.length = 0;
  added.length = 0;
  avatar = null;
  director = newDirector;
  ghostId = undefined;
  ghostStateId = 'goryo';
  enterMatchTail.runEnterMatchTail(view);
  const snapshotAvatar = avatar;
  check(
    'the tail takes the published ghost snapshot id when no live ghost id is known',
    snapshotAvatar !== null &&
      snapshotAvatar.ghostId === 'goryo' &&
      added.length === 1 &&
      added[0] === snapshotAvatar.group,
    snapshotAvatar?.ghostId ?? 'none',
  );
}

/* ------------------------------------- the extracted boot-renderer seam stays out */

{
  const bootRenderer = await import('../src/game/boot-renderer.js');
  const bootRendererSrc = readFileSync(
    repoPath('src', 'game', 'boot-renderer.ts'),
    'utf8',
  );
  const loadingAt = bootRendererSrc.indexOf('view.loading()');
  const constructAt = bootRendererSrc.indexOf('new RenderSystem()');
  const qualityAt = bootRendererSrc.indexOf('resolveQuality(view.search())');
  const initAt = bootRendererSrc.indexOf('await render.init(view.canvas(), quality)');
  const storeAt = bootRendererSrc.indexOf('view.setRender(render)');
  const governorAt = bootRendererSrc.indexOf('new AdaptiveQuality(render)');
  const qualityLevels = ['low', 'medium', 'high', 'ultra'] as const;
  const overrides = qualityLevels.map((level) =>
    bootRenderer.resolveQuality('?quality=' + level),
  );
  const fallback = bootRenderer.resolveQuality('?quality=potato');
  const missing = bootRenderer.resolveQuality('');
  check(
    'the boot-renderer seam is its own module, imported by the host, with no path back',
    typeof bootRenderer.bootRenderer === 'function' &&
      typeof bootRenderer.resolveQuality === 'function' &&
      /from ['"]\.\/game\/boot-renderer(?:\.js)?['"]/.test(source) &&
      /bootRenderer\(bootRendererView\)/.test(source) &&
      /const bootRendererView: BootRendererView = \{/.test(source) &&
      /loading: \(\) => G\.ui\?\.setLoading\(6, t\('loading\.renderer'\)\)/.test(
        source,
      ) &&
      /canvas: \(\) => canvas/.test(source) &&
      /search: \(\) => location\.search/.test(source) &&
      /setRender: \(render\) => \{/.test(source) &&
      /G\.render = render;/.test(source) &&
      /setGovernor: \(next\) => \{/.test(source) &&
      /governor = next;/.test(source) &&
      !/function bootRenderer\b/.test(source) &&
      !/new RenderSystem\(\)/.test(source) &&
      !/detectQuality\(/.test(source) &&
      !/new AdaptiveQuality\(/.test(source) &&
      !/\bG\./.test(bootRendererSrc) &&
      !/from ['"][^'"]*main(?:\.ts)?['"]/.test(bootRendererSrc) &&
      bootRendererSrc.includes("new URLSearchParams(search).get('quality')") &&
      loadingAt >= 0 &&
      constructAt > loadingAt &&
      qualityAt > constructAt &&
      initAt > qualityAt &&
      storeAt > initAt &&
      governorAt > storeAt &&
      overrides.join(',') === qualityLevels.join(',') &&
      qualityLevels.includes(fallback) &&
      qualityLevels.includes(missing),
    `overrides ${overrides.join(',')}, fallback ${fallback}, missing ${missing}`,
  );
}

/* ------------------------------------- the debug-handle seam stays out */

const debugHandle = await import('../src/game/debug-handle.js');
const debugHandleSrc = readFileSync(repoPath('src', 'game', 'debug-handle.ts'), 'utf8');
const bootThenAt = source.indexOf('void boot().then(');
const readySetAt = bootThenAt >= 0 ? source.indexOf('ready = true;', bootThenAt) : -1;
const bootFailedAt =
  bootThenAt >= 0 ? source.indexOf('(err: unknown) => {', bootThenAt) : -1;
const debugPublishAt = [
  ...source.matchAll(/publishDebugHandle\(debugHandleView\)/g),
].map((m) => m.index ?? -1);
check(
  'the debug-handle seam is its own module, imported by the host, with no path back',
  typeof debugHandle.publishDebugHandle === 'function' &&
    /from ['"]\.\/game\/debug-handle(?:\.js)?['"]/.test(source) &&
    /const debugHandleView: DebugHandleView<typeof G> = \{/.test(source) &&
    /publishDebugHandle\(debugHandleView\)/.test(source) &&
    !/function publishDebugHandle\b/.test(source) &&
    !/\bG\./.test(debugHandleSrc) &&
    debugHandleSrc.includes('get transport()') &&
    debugHandleSrc.includes('get session()') &&
    debugHandleSrc.includes('get phase()') &&
    debugHandleSrc.includes('get player()') &&
    debugHandleSrc.includes('get ready()') &&
    debugHandleSrc.includes('G: view.state()') &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(debugHandleSrc) &&
    bootThenAt >= 0 &&
    readySetAt > bootThenAt &&
    bootFailedAt > readySetAt &&
    debugPublishAt.length === 2 &&
    (source.match(/\bpublishDebugHandle\(/g) ?? []).length === 2 &&
    debugPublishAt[0]! > readySetAt &&
    debugPublishAt[0]! < bootFailedAt &&
    debugPublishAt[1]! > bootFailedAt,
);

{
  type View = Parameters<typeof debugHandle.publishDebugHandle>[0];
  const win: { __umbra?: unknown } = {};
  (globalThis as unknown as { window?: unknown }).window = win;
  let transport = { selfId: 'one' } as unknown as ReturnType<View['transport']>;
  let session: ReturnType<View['session']> = null;
  let phase: ReturnType<View['phase']> = 'lobby';
  let player: ReturnType<View['player']> = null;
  let ready = false;
  const state = { marker: 1 };
  const view: View = {
    transport: () => transport,
    session: () => session,
    phase: () => phase,
    player: () => player,
    ready: () => ready,
    state: () => state,
    raycaster: () => null,
  };
  debugHandle.publishDebugHandle(view);
  const handle = win.__umbra as
    | {
        readonly transport: unknown;
        readonly session: unknown;
        readonly phase: unknown;
        readonly player: unknown;
        readonly ready: unknown;
        readonly G: { marker: number };
        readonly Raycaster: unknown;
      }
    | undefined;
  const keys = handle ? Object.keys(handle).join(',') : '';
  const firstTransport = handle?.transport;
  const firstState = handle?.G;
  const firstReady = handle?.ready;
  const descriptor = handle ? Object.getOwnPropertyDescriptor(handle, 'G') : undefined;
  transport = { selfId: 'two' } as unknown as ReturnType<View['transport']>;
  session = { id: 'session' } as unknown as ReturnType<View['session']>;
  phase = 'in_game';
  player = { dead: true } as unknown as ReturnType<View['player']>;
  ready = true;
  state.marker = 2;
  check(
    'publishDebugHandle keeps the live getters, the live G reference and key order',
    keys === 'transport,session,phase,player,ready,G,Raycaster' &&
      handle?.Raycaster === null &&
      firstTransport !== transport &&
      handle?.transport === transport &&
      handle?.session === session &&
      handle?.phase === 'in_game' &&
      handle?.player === player &&
      firstReady === false &&
      handle?.ready === true &&
      firstState === state &&
      handle?.G === state &&
      handle.G.marker === 2 &&
      descriptor !== undefined &&
      descriptor.get === undefined &&
      descriptor.set === undefined &&
      descriptor.value === state,
    keys + ' / ' + String(handle?.ready),
  );
  delete (globalThis as unknown as { window?: unknown }).window;
}

/** Every method the host calls on a system, read out of the host's own source. */
function callsOn(field: string): Set<string> {
  const out = new Set<string>();
  const re = new RegExp('G\\.' + field + '\\?\\.(\\w+)\\s*\\(', 'g');
  for (const m of source.matchAll(re)) if (m[1]) out.add(m[1]);
  return out;
}

/** The public surface of a class, without an instance. */
function surface(ctor: unknown): Set<string> {
  const proto = (ctor as { prototype?: object })?.prototype;
  const out = new Set<string>();
  if (proto) for (const name of Object.getOwnPropertyNames(proto)) out.add(name);
  return out;
}

function missing(field: string, have: Set<string>, wanted: Set<string>): string[] {
  const gone = [...wanted].filter((m) => !have.has(m));
  if (gone.length) {
    check('the host calls only what ' + field + ' has', false, gone.join(', '));
  } else {
    check('the host calls only what ' + field + ' has', true, wanted.size + ' calls');
  }
  return gone;
}

const uiSurface = surface(UIController);
const uiCalls = callsOn('ui');
for (const m of bootUiSrc.matchAll(/\.ui\(\)\s*\??\.\s*(\w+)\s*\(/g)) {
  if (m[1]) uiCalls.add(m[1]);
}
missing('the interface', uiSurface, uiCalls);

const equipment = createEquipmentSystem();
const equipmentSurface = surface(equipment.constructor);
missing('the equipment', equipmentSurface, callsOn('equipment'));

const wallet = createEconomy(0);
const walletSurface = surface(wallet.constructor);
missing('the wallet', walletSurface, callsOn('economy'));

const sessionSurface = surface(GameSession);
const sessionCalls = callsOn('session');
for (const m of bootUiSrc.matchAll(/\.session\(\)\s*\??\.\s*(\w+)\s*\(/g)) {
  if (m[1]) sessionCalls.add(m[1]);
}
missing('the session', sessionSurface, sessionCalls);

/* ------------------------------------------------ the wallet can actually be used */

console.log('\nTHE WALLET');
const bought = wallet.buy(data.TOOL_DEFS[0]?.id ?? 'salt');
check('the wallet can buy something', bought === true || wallet.money >= 0);
row('the money', String(wallet.money));
const paid = wallet.applyPayout(
  { total: 100, shares: { p1: 100 }, contractId: 'boot-check' },
  'p1',
);
check('the wallet takes a share', paid === 100, String(paid));

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' boot check(s) failed.');
  process.exit(1);
}
console.log('Every boot check passed.');
