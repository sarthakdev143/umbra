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

import * as THREE from 'three';
import { TOOL_DEFS } from '../src/game/data/equipment.js';
import {
  DECAL_KINDS,
  createEvidenceDecal,
  createToolMesh,
} from '../src/game/equipment/meshes.js';
import { clearHeldTool, syncHeldTool } from '../src/game/held-tool.js';
import {
  setUvDecalsLit,
  spawnEvidenceDecal,
  UV_DECAL_OFF_SCALE,
} from '../src/game/evidence-decals.js';
import { createEquipmentSystem } from '../src/game/equipment/index.js';
import type { EquipmentContext } from '../src/game/equipment/index.js';
import { repoPath } from './repo-root.js';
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

/* ---------------------------------------------------------- device meshes */

console.log('\nTHE DEVICE MESHES');
{
  interface GeometryStats {
    meshes: number;
    triangles: number;
    finite: boolean;
    minY: number;
    width: number;
    height: number;
    depth: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    standard: boolean;
    textured: boolean;
    shadows: boolean;
    lights: number;
    emissive: string[];
  }
  const measure = (root: THREE.Object3D): GeometryStats => {
    root.updateMatrixWorld(true);
    const result: GeometryStats = {
      meshes: 0,
      triangles: 0,
      finite: true,
      minY: Infinity,
      width: 0,
      height: 0,
      depth: 0,
      minX: Infinity,
      maxX: -Infinity,
      minZ: Infinity,
      maxZ: -Infinity,
      standard: true,
      textured: false,
      shadows: false,
      lights: 0,
      emissive: [],
    };
    let maxY = -Infinity;
    const v = new THREE.Vector3();
    root.traverse((obj) => {
      if ((obj as THREE.Light).isLight) result.lights++;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      result.meshes++;
      if (mesh.castShadow || mesh.receiveShadow) result.shadows = true;
      const position = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      result.triangles += Math.floor((index ? index.count : position.count) / 3);
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (!Number.isFinite(v.x + v.y + v.z)) result.finite = false;
        result.minX = Math.min(result.minX, v.x);
        result.maxX = Math.max(result.maxX, v.x);
        result.minY = Math.min(result.minY, v.y);
        maxY = Math.max(maxY, v.y);
        result.minZ = Math.min(result.minZ, v.z);
        result.maxZ = Math.max(result.maxZ, v.z);
      }
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of materials) {
        const material = m as THREE.MeshStandardMaterial;
        if (!(m instanceof THREE.MeshStandardMaterial)) {
          result.standard = false;
          continue;
        }
        if (material.map || material.normalMap || material.roughnessMap) {
          result.textured = true;
        }
        if (
          !Number.isFinite(
            material.emissiveIntensity + material.opacity + material.roughness,
          )
        ) {
          result.finite = false;
        }
        if (material.emissiveIntensity > 0.5) {
          result.emissive.push(
            material.name +
              ':' +
              material.emissive.getHexString() +
              ':' +
              material.color.getHexString(),
          );
        }
      }
    });
    result.width = result.maxX - result.minX;
    result.height = maxY - result.minY;
    result.depth = result.maxZ - result.minZ;
    return result;
  };

  const toolIds = TOOL_DEFS.map((t) => t.id);
  const signatures = new Map<string, string>();
  const visible = new Set<string>();
  for (const id of toolIds) {
    const mesh = createToolMesh(id);
    if (!mesh) {
      check(`tool mesh ${id}: built`, false);
      continue;
    }
    const s = measure(mesh);
    check(
      `tool mesh ${id}: named, finite, standard, untextured, shadow-free, light-free`,
      mesh.name === 'tool:' + id &&
        s.finite &&
        s.standard &&
        !s.textured &&
        !s.shadows &&
        s.lights === 0,
      mesh.name,
    );
    check(
      `tool mesh ${id}: within HD 4000 budget (<=800 tris, 1-3 meshes)`,
      s.triangles <= 800 && s.meshes >= 1 && s.meshes <= 3,
      `${s.triangles} tris, ${s.meshes} meshes`,
    );
    check(
      `tool mesh ${id}: grounded at y=0 with real volume`,
      Math.abs(s.minY) <= 0.002 && s.width > 0.03 && s.height > 0.03 && s.depth > 0.03,
      `minY ${s.minY.toFixed(3)}, ${s.width.toFixed(3)} x ${s.height.toFixed(3)} x ${s.depth.toFixed(3)} m`,
    );
    visible.add(id);
    signatures.set(id, [s.width, s.height, s.depth].map((n) => n.toFixed(2)).join('x'));
    console.log('  ' + id.padEnd(12) + signatures.get(id));
  }
  check(
    'tool meshes: every roster id builds a mesh',
    visible.size === toolIds.length && toolIds.length === 13,
    `${visible.size}/${toolIds.length}`,
  );
  const signatureList = [...signatures.entries()];
  let collisions = 0;
  for (let i = 0; i < signatureList.length; i++) {
    for (let j = i + 1; j < signatureList.length; j++) {
      const [idA, a] = signatureList[i];
      const [idB, b] = signatureList[j];
      const pa = a.split('x').map(Number);
      const pb = b.split('x').map(Number);
      const far = pa.some((n, k) => Math.abs(n - pb[k]) > 0.015);
      if (!far) {
        collisions++;
        console.log(`  collision: ${idA} and ${idB} share ${a}`);
      }
    }
  }
  check(
    'tool meshes: bbox shapes differ for every pair of tools',
    collisions === 0,
    `${collisions} collisions in ${(signatureList.length * (signatureList.length - 1)) / 2} pairs`,
  );

  // The devices that emit light must carry an emissive material for it.
  const accent: Record<string, string> = {
    flashlight: 'ffcf86',
    uv: '8a4dff',
    camera: 'ff2a1a',
    dots: '35ff6a',
    emf: 'ffb020',
    spiritbox: 'ff3d2a',
    candle: 'ffb04a',
    smudge: 'ff6a1a',
  };
  for (const [id, hex] of Object.entries(accent)) {
    const s = measure(createToolMesh(id)!);
    check(
      `tool mesh ${id}: emission reads ${hex}`,
      s.emissive.some((e) => e.includes(':' + hex + ':')),
      s.emissive.join(', ') || 'none',
    );
  }
  check('unknown tool id returns null', createToolMesh('not-a-tool') === null);
}

/* ------------------------------------------------------- the held tool */

console.log('\nTHE HELD TOOL');
{
  const player = {
    yaw: 0,
    pitch: 0,
    crouch: false,
    speed: 0,
    dead: false,
    flashlightOn: false,
  };
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 220);
  camera.updateMatrixWorld(true);
  clearHeldTool(camera);
  syncHeldTool({ camera, phase: 'in_game', carrying: 'flashlight', player }, 0);
  const group = camera.getObjectByName('tool:flashlight') as THREE.Group;
  const lens = (group.getObjectByName('tool:flashlight:lens') as THREE.Mesh)
    .material as THREE.MeshStandardMaterial;
  const darkLens = lens.emissiveIntensity;
  player.flashlightOn = true;
  syncHeldTool({ camera, phase: 'in_game', carrying: 'flashlight', player }, 0);
  const litLens = lens.emissiveIntensity;
  player.flashlightOn = false;
  syncHeldTool({ camera, phase: 'in_game', carrying: 'flashlight', player }, 0);
  const offAgain = lens.emissiveIntensity;
  check(
    'held flashlight lens follows flashlightOn (dark with the torch off)',
    darkLens === 0 && litLens === 2.4 && offAgain === 0,
    `off=${darkLens}, on=${litLens}, off=${offAgain}`,
  );

  // At 1280x720 the belt has 10 slots 97.28px wide with a 5px gap, bottom
  // 18px: the 6-slot top row spans x 335.66..944.34 and starts at y 618.
  const hotbar = { x0: 335.66, x1: 944.34, y0: 618, y1: 701 };
  const overlaps: string[] = [];
  for (const id of ['flashlight', 'uv', 'thermometer', 'smudge']) {
    syncHeldTool({ camera, phase: 'in_game', carrying: id, player }, 0);
    const tool = camera.getObjectByName('tool:' + id) as THREE.Group;
    tool.updateMatrixWorld(true);
    // Per-vertex, not bounding-box: the tool group as a whole spans
    // x897..1137/y392..583 at rest, so its box always overlaps the
    // hotbar's x-range — what must stay clear is any VERTEX inside the
    // box. (This pin measured local-space bounds until round 6 and
    // passed vacuously; it now measures world projections, skipping
    // anything behind the near plane.)
    const v = new THREE.Vector3();
    let worstY = -Infinity;
    tool.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (v.z > -0.05) continue;
        v.project(camera);
        const x = ((v.x + 1) / 2) * 1280;
        const y = ((1 - v.y) / 2) * 720;
        if (x > hotbar.x0 && x < hotbar.x1 && y > hotbar.y0 && y < hotbar.y1) {
          worstY = Math.max(worstY, y);
        }
      }
    });
    if (worstY > -Infinity) overlaps.push(`${id} vertex y=${worstY.toFixed(1)}`);
  }
  check(
    'long held tools sit clear of the hotbar top row at rest',
    overlaps.length === 0,
    overlaps.join(', ') || 'all clear',
  );

  // Grip contact: the round-6 hand passed the hotbar pin while floating
  // ~13 cm off the barrel (shots 04/12). The nearest grip vertex must
  // actually touch the flashlight body.
  {
    syncHeldTool({ camera, phase: 'in_game', carrying: 'flashlight', player }, 0);
    const tool = camera.getObjectByName('tool:flashlight') as THREE.Group;
    const gripGroup = tool.getObjectByName('held:grip') as THREE.Group;
    const bodyMesh = tool.getObjectByName('tool:flashlight:body') as THREE.Mesh;
    tool.updateMatrixWorld(true);
    const pts = (root: THREE.Object3D): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      const p = new THREE.Vector3();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          out.push(
            p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone(),
          );
        }
      });
      return out;
    };
    const gripPts = pts(gripGroup);
    const bodyPos = bodyMesh.geometry.getAttribute('position');
    const bodyPts: THREE.Vector3[] = [];
    const bp = new THREE.Vector3();
    for (let i = 0; i < bodyPos.count; i++) {
      bodyPts.push(
        bp.fromBufferAttribute(bodyPos, i).applyMatrix4(bodyMesh.matrixWorld).clone(),
      );
    }
    let minD = Infinity;
    for (const g of gripPts) {
      for (const b of bodyPts) {
        const d = g.distanceTo(b);
        if (d < minD) minD = d;
      }
    }
    check(
      'held grip touches the flashlight barrel',
      minD < 0.015,
      `nearest grip-to-barrel vertex ${minD.toFixed(4)} m`,
    );
  }
  clearHeldTool(camera);

  const heldSrc = readFileSync(repoPath('src', 'game', 'held-tool.ts'), 'utf8');
  const heldCode = heldSrc.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  check(
    'held tool pins the lifted pose and lens keying in source',
    /heldPose\.baseX\s*=\s*lifted\s*\?\s*0\.32\s*:\s*0\.26\s*;/.test(heldCode) &&
      /heldPose\.baseY\s*=\s*lifted\s*\?\s*-0\.13\s*:\s*-0\.3\s*;/.test(heldCode) &&
      heldCode.includes("'held:grip'") &&
      /heldPose\.baseZ\s*=\s*lifted\s*\?\s*-0\.45\s*:\s*-0\.55\s*;/.test(heldCode) &&
      /tool\.lens\.emissiveIntensity\s*=\s*p\?\.flashlightOn\s*\?\s*2\.4\s*:\s*0\s*;/.test(
        heldCode,
      ) &&
      !/group\.position\.set\([^)]*-0\.55/.test(heldCode),
    'pose 0.32/-0.13/-0.45 lifted with grip, lens 2.4 on / 0 off',
  );
}

/* ------------------------------------------------------- evidence decals */

console.log('\nTHE EVIDENCE DECALS');
{
  const seen = new Map<string, string>();
  for (const kind of DECAL_KINDS) {
    const decal = createEvidenceDecal(kind);
    if (!decal) {
      check(`decal ${kind}: built`, false);
      continue;
    }
    decal.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(decal);
    let finite = true;
    let standard = true;
    let textured = false;
    let triangles = 0;
    decal.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        if (!Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))) {
          finite = false;
        }
      }
      const index = mesh.geometry.index;
      triangles += Math.floor((index ? index.count : position.count) / 3);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of materials) {
        if (!(m instanceof THREE.MeshStandardMaterial)) {
          standard = false;
          continue;
        }
        if (m.map || m.normalMap) textured = true;
      }
    });
    const width = box.max.x - box.min.x;
    const height = box.max.y - box.min.y;
    const depth = box.max.z - box.min.z;
    check(
      `decal ${kind}: named, finite, standard, untextured, on the surface`,
      decal.name === 'decal:' + kind &&
        finite &&
        standard &&
        !textured &&
        Math.abs(box.min.y) <= 0.002,
      `${decal.name}, y ${box.min.y.toFixed(3)}..${box.max.y.toFixed(3)}`,
    );
    check(
      `decal ${kind}: lies flat on its surface with real footprint`,
      width > 0.1 && depth > 0.1 && height <= 0.12 && triangles >= 24,
      `${width.toFixed(2)} x ${height.toFixed(3)} x ${depth.toFixed(2)} m, ${triangles} tris`,
    );
    seen.set(kind, [width, height, depth].map((n) => n.toFixed(2)).join('x'));
    console.log('  ' + kind.padEnd(12) + seen.get(kind));
  }
  check(
    'decals: every kind builds',
    seen.size === DECAL_KINDS.length && DECAL_KINDS.length === 5,
    `${seen.size}/${DECAL_KINDS.length}`,
  );
  const signatures = [...seen.values()];
  check(
    'decals: every kind has a distinct footprint and height',
    new Set(signatures).size === signatures.length,
    signatures.join(' | '),
  );
  let writingTubes = 0;
  const writing = createEvidenceDecal('writing');
  writing?.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) writingTubes += mesh.geometry.getAttribute('position').count;
  });
  check(
    'writing decal: scribble is real tube geometry, not a canvas or a flat quad',
    writingTubes > 200,
    `${writingTubes} stroke vertices`,
  );
  let freezingTranslucent = false;
  const freezing = createEvidenceDecal('freezing');
  freezing?.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (m.transparent && m.opacity < 0.6 && m.depthWrite === false) {
      freezingTranslucent = true;
    }
  });
  check(
    'freezing decal: breath is translucent and writes no depth',
    freezingTranslucent,
  );
  check('unknown decal kind returns null', createEvidenceDecal('not-a-decal') === null);
  {
    // UV prints: authored emissive is the UV-lit look; without the UV
    // tool in hand a spawned print stays a faint trace, and toggling
    // the state re-grades live decals (judge round 3, shot 16).
    const scene = new THREE.Scene();
    const liveProps: never[] = [];
    setUvDecalsLit(scene, false);
    spawnEvidenceDecal({ scene, liveProps }, 'handprint', { x: 0, y: 0, z: 0 });
    spawnEvidenceDecal({ scene, liveProps }, 'footprints', { x: 1, y: 0, z: 0 });
    const uvMats: THREE.MeshStandardMaterial[] = [];
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) uvMats.push(mesh.material as THREE.MeshStandardMaterial);
    });
    const authored = uvMats.map((m) => m.userData.authoredEmissiveIntensity as number);
    const offOk = uvMats.every(
      (m, i) => Math.abs(m.emissiveIntensity - authored[i] * UV_DECAL_OFF_SCALE) < 1e-9,
    );
    // Diffuse too: the authored violet base colour alone reads neon in
    // torchlight; the off state must darken it well below authored.
    const offRed = (uvMats[0].color.getHex() >> 16) & 255;
    const authoredRed = ((uvMats[0].userData.authoredColorHex as number) >> 16) & 255;
    const colourDimmed = offRed < authoredRed * 0.5;
    setUvDecalsLit(scene, true);
    const onOk = uvMats.every(
      (m, i) => Math.abs(m.emissiveIntensity - authored[i]) < 1e-9,
    );
    setUvDecalsLit(scene, false);
    const offAgain = uvMats.every(
      (m, i) => Math.abs(m.emissiveIntensity - authored[i] * UV_DECAL_OFF_SCALE) < 1e-9,
    );
    check(
      'uv decals: faint traces without the UV light, full glow with it, both ways',
      uvMats.length === 2 && offOk && onOk && offAgain && colourDimmed,
      `meshes=${uvMats.length} off=${offOk} on=${onOk} offAgain=${offAgain} colourDimmed=${colourDimmed}`,
    );
  }
}

console.log('');
if (failures.length > 0) {
  console.error(failures.length + ' equipment check(s) failed.');
  process.exit(1);
}
console.log('Every equipment check passed.');
