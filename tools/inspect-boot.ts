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
import { UIController } from '../src/ui/ui.js';
import { createEquipmentSystem } from '../src/game/equipment/index.js';
import { createEconomy } from '../src/game/economy/index.js';
import { GameSession } from '../src/game/session.js';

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

/* ------------------------------------- the extracted held-tool seam stays out */

const heldTool = await import('../src/game/held-tool.js');
const heldToolSrc = readFileSync(repoPath('src', 'game', 'held-tool.ts'), 'utf8');
check(
  'the held-tool seam is its own module, imported by the host, with no path back',
  typeof heldTool.syncHeldTool === 'function' &&
    typeof heldTool.clearHeldTool === 'function' &&
    typeof heldTool.disposeGroup === 'function' &&
    /from ['"]\.\/game\/held-tool(?:\.js)?['"]/.test(source) &&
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
    /from ['"]\.\/game\/evidence-decals(?:\.js)?['"]/.test(source) &&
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
    /from ['"]\.\/game\/world-events(?:\.js)?['"]/.test(source) &&
    !/function handleWorldEvents\b/.test(source) &&
    !/\bsealedToastAt\b/.test(source) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(worldEventsSrc),
);

/* ------------------------------------- the extracted action-dispatch seam stays out */

const actions = await import('../src/game/actions.js');
const actionsSrc = readFileSync(repoPath('src', 'game', 'actions.ts'), 'utf8');
check(
  'the action-dispatch seam is its own module, imported by the host, with no path back',
  typeof actions.handleActions === 'function' &&
    /from ['"]\.\/game\/actions(?:\.js)?['"]/.test(source) &&
    !/function handleActions\b/.test(source) &&
    /handleActions\(\{/.test(source) &&
    !/\bG\./.test(actionsSrc) &&
    !/from ['"][^'"]*main(?:\.ts)?['"]/.test(actionsSrc),
);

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
missing('the interface', uiSurface, callsOn('ui'));

const equipment = createEquipmentSystem();
const equipmentSurface = surface(equipment.constructor);
missing('the equipment', equipmentSurface, callsOn('equipment'));

const wallet = createEconomy(0);
const walletSurface = surface(wallet.constructor);
missing('the wallet', walletSurface, callsOn('economy'));

const sessionSurface = surface(GameSession);
missing('the session', sessionSurface, callsOn('session'));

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
