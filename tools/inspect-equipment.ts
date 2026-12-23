/**
 * The tools, measured.
 *
 * A tool's own description is a promise: the crucifix burns down near a
 * ghost, the medicine puts the investigator's nerve back, the salt wears
 * down under the ghost's feet, and a harder tier burns through the gear
 * faster. This measures the promises a player can feel in ten seconds of a
 * contract.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-equipment.ts
 */

import { readFileSync } from 'node:fs';

import { createEquipmentSystem } from '../src/game/equipment/index.js';
import type { EquipmentContext } from '../src/game/equipment/index.js';
import {
  resolveEventSounds,
  resolveLocalSounds,
} from '../src/game/audio-director/events.js';
import { getDifficultyProfile } from '../src/game/rules/index.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures.push(label);
}

function row(label: string, value: string): void {
  console.log('  ' + label.padEnd(38, '.') + ' ' + value);
}

/** A context for a lone investigator standing still in an empty house. */
function makeContext(overrides: Partial<EquipmentContext> = {}): EquipmentContext {
  return {
    playerId: 'p1',
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: 1 },
    dt: 1 / 30,
    time: 0,
    ghostPos: null,
    ghostDistance: Infinity,
    ghostVisible: false,
    flashlightOn: true,
    signals: new Map(),
    sanity: 100,
    lineOfSight: () => true,
    distanceToProp: () => Infinity,
    nearestProp: () => null,
    random: () => 0.5,
    emit: () => undefined,
    deploySalt: () => true,
    burnSmudge: () => true,
    extinguishCandle: () => undefined,
    ...overrides,
  };
}

/** A kit with the tools this check needs. */
function kit(
  ...tools: EquipmentContext extends never ? never : string[]
): ReturnType<typeof createEquipmentSystem> {
  const eq = createEquipmentSystem();
  eq.setLoadout(tools as never);
  return eq;
}

/* ------------------------------------------------------------- the medicine */

console.log('\nTHE MEDICINE');
{
  const eq = kit('pills');
  let restored = 0;
  let spendsEnabled = 0;
  const reading = eq.use(
    'pills',
    makeContext({
      sanity: 40,
      // Mirrors main's human restore callback, where the wallet spend
      // lives: one spend per successful restore.
      restoreSanity: (amount: number) => {
        spendsEnabled++;
        restored = amount;
        return true;
      },
    }),
  );
  check(
    'the medicine puts the investigator nerve back',
    restored > 0 && spendsEnabled === 1,
    restored + ' points, spends ' + spendsEnabled,
  );
  check(
    'the medicine says what it did',
    /sanity/i.test(reading?.label ?? ''),
    reading?.label ?? 'nothing',
  );

  // The Challenge tier forbids medicine, and says so instead of doing
  // nothing quietly.
  const challenge = getDifficultyProfile('challenge');
  let restoredOnChallenge = 0;
  let spendsOnChallenge = 0;
  const challengeReading = eq.use(
    'pills',
    makeContext({
      sanity: 40,
      tier: challenge,
      restoreSanity: (amount: number) => {
        spendsOnChallenge++;
        restoredOnChallenge = amount;
        return true;
      },
    }),
  );
  check(
    'the medicine does nothing on the challenge tier',
    restoredOnChallenge === 0 && spendsOnChallenge === 0,
    restoredOnChallenge + ' points, spends ' + spendsOnChallenge,
  );
  check(
    'the medicine says why it did nothing',
    /does nothing/i.test(challengeReading?.label ?? ''),
    challengeReading?.label ?? 'nothing',
  );
}

/* -------------------------------------------------------------- the crucifix */

console.log('\nTHE CRUCIFIX');
{
  const eq = kit('crucifix');
  const raised = { x: 10, y: 0, z: 10 };
  eq.use('crucifix', makeContext({ position: raised }));
  const radius = eq.protectionRadius;
  row('the reach of a raised crucifix', radius.toFixed(1) + ' m');
  check(
    'the crucifix protects the place it was raised',
    eq.protectedAt(raised) === true,
  );
  check(
    'the crucifix does not protect the whole building',
    eq.protectedAt({ x: raised.x + radius * 3, y: 0, z: raised.z }) === false,
  );
  check(
    'the crucifix says where it was raised',
    eq.holderPosition !== null && Math.abs(eq.holderPosition.x - raised.x) < 0.001,
  );

  // The tool's own description says it burns down near a ghost. Without
  // that, one raised crucifix protected the investigator for the whole
  // contract: the ghost could never come, so it never had to be raised
  // again.
  const near = {
    x: raised.x + radius * 1.1,
    y: 0,
    z: raised.z,
  };
  const nearCtx = makeContext({
    position: raised,
    ghostPos: near,
    ghostDistance: radius * 1.1,
  });
  let seconds = 0;
  while (eq.protectedAt(raised) && seconds < 60) {
    eq.tick(1 / 30, nearCtx);
    seconds += 1 / 30;
  }
  check(
    'the crucifix burns down near the ghost',
    eq.protectedAt(raised) === false,
    seconds.toFixed(1) + ' s of burning',
  );

  // Far away from the ghost it is still standing.
  const eq2 = kit('crucifix');
  eq2.use('crucifix', makeContext({ position: raised }));
  const farCtx = makeContext({
    position: raised,
    ghostPos: { x: raised.x + 60, y: 0, z: raised.z + 60 },
    ghostDistance: 85,
  });
  for (let i = 0; i < 30 * 60; i++) eq2.tick(1 / 30, farCtx);
  check(
    'the crucifix holds while the ghost is far away',
    eq2.protectedAt(raised) === true,
  );
}

/* ------------------------------------------------------------------ the salt */

console.log('\nTHE SALT');
{
  const eq = kit('salt');
  let deployed = 0;
  eq.use(
    'salt',
    makeContext({
      deploySalt: (_pos: unknown, radius: number) => {
        deployed++;
        row('the floor a pile covers', radius.toFixed(2) + ' m');
        return true;
      },
    }),
  );
  check('the salt is poured on the floor', deployed === 1);
  const piles = eq.saltPilePositions ?? [];
  check('the pile is there afterwards', piles.length === 1);

  // The ghost walks over the pile and the salt is gone: the pile is a thing
  // in the world, not a number in the equipment.
  eq.scatterSaltAt(piles[0] ?? { x: 0, y: 0, z: 0 });
  check(
    'the ghost scatters the pile it walks over',
    (eq.saltPilePositions ?? []).length === 0,
  );

  // The break loop asks the salt signal first. A ghost that never disturbs
  // salt (a zero signal: the Wraith, an enraged Gallu) stands in the pile
  // for five seconds and leaves it whole, reading and all. A ghost that
  // does disturb it breaks the pile and the salt reading goes pending.
  const poured = () => {
    const fresh = kit('salt');
    fresh.use('salt', makeContext({ deploySalt: () => true }));
    return fresh;
  };
  const standingInPile = (saltSignalValue: number) =>
    makeContext({
      ghostPos: { x: 0, y: 0, z: 0 },
      signals: new Map([['salt', saltSignalValue]]),
    });
  const driveOverPile = (
    fresh: ReturnType<typeof createEquipmentSystem>,
    ctx: EquipmentContext,
  ) => {
    for (let i = 0; i < 30 * 5; i++) fresh.tick(1 / 30, ctx);
  };

  const immune = poured();
  driveOverPile(immune, standingInPile(0));
  check(
    'a ghost that does not disturb salt leaves the pile whole',
    immune.saltPileStates[0]?.broken === false && immune.takeGhostReading() === null,
    'five seconds standing in the pile, signal zero',
  );

  const calmed = poured();
  driveOverPile(calmed, standingInPile(1));
  const calmedReading = calmed.takeGhostReading();
  check(
    'a ghost that disturbs salt breaks the pile and leaves the reading',
    calmed.saltPileStates[0]?.broken === true && calmedReading?.evidence === 'salt',
    `broken ${calmed.saltPileStates[0]?.broken}, reading ${calmedReading?.evidence ?? 'none'}`,
  );

  // The remote-pile path: the host scatters another investigator's pile
  // from the ghost's say-so, so the host records the reading itself. The
  // wrapper in main.ts is the app entry and cannot be imported here, so
  // this pins its two halves: the recording call exists in the wrapper,
  // and recording with a live salt signal puts the reading pending.
  const remote = poured();
  remote.noteSaltDisturbed(standingInPile(1));
  check(
    'recording a scattered remote pile puts the salt reading pending',
    remote.takeGhostReading()?.evidence === 'salt',
    'noteSaltDisturbed with the signal live',
  );

  // The upgrade widens the pile: more salt covers more floor.
  const pouredRadius = (levels: Record<string, number>): number => {
    const fresh = kit('salt');
    fresh.setUpgrades(levels);
    let radius = 0;
    fresh.use(
      'salt',
      makeContext({
        deploySalt: (_pos: unknown, r: number) => {
          radius = r;
          return true;
        },
      }),
    );
    return radius;
  };
  const plainRadius = pouredRadius({ salt: 0 });
  const betterRadius = pouredRadius({ salt: 1 });
  row('the floor a plain pile covers', plainRadius.toFixed(2) + ' m');
  row('the floor an upgraded pile covers', betterRadius.toFixed(2) + ' m');
  check(
    'the upgrade widens the salt pile',
    betterRadius > plainRadius,
    plainRadius.toFixed(2) + ' m against ' + betterRadius.toFixed(2) + ' m',
  );

  // A heavier pile wears down more slowly: it survives more passes of the
  // ghost before it is scattered.
  const light = poured();
  const heavy = kit('salt');
  heavy.setUpgrades({ salt: 5 });
  heavy.use('salt', makeContext({ deploySalt: () => true }));
  const lightResistance = light.saltPileStates[0]?.resistance ?? 0;
  const heavyResistance = heavy.saltPileStates[0]?.resistance ?? 0;
  check(
    'a heavier pile survives more passes of the ghost',
    heavyResistance > lightResistance,
    lightResistance + ' passes against ' + heavyResistance,
  );
  const over = makeContext({
    ghostPos: { x: 0, y: 0, z: 0 },
    signals: new Map([['salt', 1]]),
  });
  for (let i = 0; i < heavyResistance - 1; i++) heavy.tick(1 / 30, over);
  check(
    'and it is still whole before the last pass',
    heavy.saltPileStates[0]?.broken === false,
    heavyResistance + ' passes to scatter it',
  );
  heavy.tick(1 / 30, over);
  check(
    'and it is scattered on the last one',
    heavy.saltPileStates[0]?.broken === true,
  );

  // Cwd-relative, like inspect-ghosts' sourceFiles('src'): the inspector
  // runner bundles this file into a temp dir, so import.meta.url lies.
  const mainSource = readFileSync('src/main.ts', 'utf8');
  const wrapperAt = mainSource.indexOf('scatterSalt:');
  const wrapperRegion =
    wrapperAt >= 0 ? mainSource.slice(wrapperAt, wrapperAt + 900) : '';
  check(
    'the host records the salt reading when it scatters a remote pile',
    wrapperRegion.includes('noteSaltDisturbed'),
    'main.ts scatterSalt wrapper',
  );
}

/* --------------------------------------------------------------- the loadout */

console.log('\nTHE LOADOUT');
{
  // The number keys reach ten slots and the loadout holds more than ten
  // tools, so the wheel is the only way to reach the eleventh. The wheel
  // walks the loadout along and wraps at the ends.
  const eq = kit('flashlight', 'emf', 'spiritbox');
  eq.equip('flashlight');
  eq.cycleSelection(1);
  check(
    'the wheel walks to the next tool',
    eq.carrying === 'emf',
    eq.carrying ?? 'nothing in hand',
  );
  eq.cycleSelection(1);
  check(
    'the wheel keeps walking',
    eq.carrying === 'spiritbox',
    eq.carrying ?? 'nothing in hand',
  );
  eq.cycleSelection(1);
  check(
    'the wheel wraps at the end of the loadout',
    eq.carrying === 'flashlight',
    eq.carrying ?? 'nothing in hand',
  );
  eq.cycleSelection(-1);
  check(
    'the wheel walks back the other way',
    eq.carrying === 'spiritbox',
    eq.carrying ?? 'nothing in hand',
  );
  eq.cycleSelection(0);
  check(
    'a wheel that does not turn changes nothing',
    eq.carrying === 'spiritbox',
    eq.carrying ?? 'nothing in hand',
  );
}

/* ---------------------------------------------------------------- the camera */

console.log('\nTHE CAMERA');
{
  // The camera photographs the ghost, and the shutter is the sound of the
  // camera in the investigator's own hands: it clicks whether or not
  // anything is on the feed. A ghost that cannot be filmed is not on the
  // feed - the feed is empty, the shutter still clicks.
  const inHand = resolveLocalSounds('tool:camera').map((sound) => sound.id);
  check(
    'the camera in the hand is heard',
    inHand.includes('cameraShutter'),
    inHand.join(', ') || 'nothing',
  );
  const photographed = resolveEventSounds('photograph').map((sound) => sound.id);
  check(
    'the picture names the same shutter',
    photographed.every((id) => inHand.includes(id)),
    photographed.join(', ') || 'nothing',
  );

  // An empty room: the feed is empty, so there is no picture.
  const eq = kit('camera');
  const raised: string[] = [];
  const reading = eq.use(
    'camera',
    makeContext({
      emit: (event: { kind: string }) => {
        raised.push(event.kind);
      },
    }),
  );
  check(
    'photographing an empty room takes no picture',
    !raised.includes('photograph'),
    raised.join(', ') || 'nothing',
  );
  check(
    'an empty room reads as nothing in frame',
    reading?.negative === true && reading?.evidence === 'ball',
    reading?.label ?? 'nothing',
  );
}

/* ---------------------------------------------------------------- the tier */

console.log('\nTHE TIER');
{
  const base = kit('smudge');
  let burned = 0;
  base.use(
    'smudge',
    makeContext({
      burnSmudge: (_pos: unknown, seconds: number) => {
        burned = seconds;
        return true;
      },
    }),
  );
  const challenge = kit('smudge');
  let burnedOnChallenge = 0;
  challenge.use(
    'smudge',
    makeContext({
      tier: getDifficultyProfile('challenge'),
      burnSmudge: (_pos: unknown, seconds: number) => {
        burnedOnChallenge = seconds;
        return true;
      },
    }),
  );
  row('the smudge on easy', burned.toFixed(1) + ' s');
  row('the smudge on challenge', burnedOnChallenge.toFixed(1) + ' s');
  check(
    'a harder tier burns through the gear faster',
    burnedOnChallenge < burned,
    burned.toFixed(1) + ' s against ' + burnedOnChallenge.toFixed(1) + ' s',
  );
}

/* ------------------------------------------------------------------- emf */

console.log('\nTHE EMF READER');
{
  // The needle chases the field through its five stages; the readout the
  // HUD shows is the rounded chase value, and only sub-5 readings emit
  // the emfRead beep event (level 5 returns the positive evidence instead).
  const eq = kit('emf');
  let emits = 0;
  const ctxFor = (signalValue: number) =>
    makeContext({
      signals: new Map([['emf', signalValue]]),
      emit: (ev: { kind: string }) => {
        if (ev.kind === 'emfRead') emits++;
      },
    });
  const settle = (signalValue: number) => {
    const ctx = ctxFor(signalValue);
    for (let i = 0; i < 120; i++) eq.tick(1 / 30, ctx);
    return eq.use('emf', ctx);
  };

  const quiet = settle(0);
  check(
    'a quiet field reads level 0',
    quiet?.value === 0 && quiet?.negative === true,
    `value=${quiet?.value}`,
  );
  const emitsAtQuiet = emits;
  const mid = settle(0.25);
  check(
    'a middling field reads level 2 after the needle settles',
    mid?.value === 2,
    `value=${mid?.value}`,
  );
  check(
    'sub-5 readings emit the emfRead beep event',
    emits > emitsAtQuiet,
    `${emits} emfRead emits`,
  );
  const strong = settle(1);
  check(
    'a full field reads level 5 as positive evidence',
    strong?.value === 5 && strong?.negative !== true && strong?.evidence === 'emf5',
    `value=${strong?.value}`,
  );
}

/* ------------------------------------------------------------ ghost writing */

console.log('\nTHE WRITING BOOK');
{
  // The writing signal is proximity-built by the ghost's evidence runtime
  // (evidence.ts: ghost with the writing trait, near the book); the book
  // reads it back as positive evidence. There is no scribble visual on
  // the prop itself — the readout below is the player-facing chain.
  const eq = kit('book');
  const withWriting = (v: number) =>
    makeContext({ signals: new Map([['writing', v]]) });
  const wrote = eq.use('book', withWriting(1));
  check(
    'a full writing signal reads as writing',
    wrote?.value === 1 && wrote?.evidence === 'writing' && wrote?.negative !== true,
    `value=${wrote?.value} evidence=${wrote?.evidence}`,
  );
  const blank = eq.use('book', withWriting(0));
  check(
    'no writing signal reads as nothing',
    blank?.value === 0 && blank?.negative === true,
    `value=${blank?.value}`,
  );
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' equipment check(s) failed.');
  process.exit(1);
}
console.log('Every equipment check passed.');
