/**
 * The local player controller, measured headlessly.
 *
 * Rapier runs in node (the compat build is plain JS + WASM inlined), so the
 * real PlayerController can be driven against a real PhysicsWorld here: a
 * thin floor, a fall, a corpse, a crouch. The render system and input
 * manager are faked with the real THREE objects the controller touches —
 * the controller only sets camera position/rotation and light properties.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-player.ts
 */

import { readFileSync } from 'node:fs';

import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

import { CONFIG } from '../src/core/config.js';
import type { InputManager, InputState } from '../src/game/input.js';
import { PLAYER_FOOT_OFFSET, PlayerController } from '../src/game/player/controller.js';
import { RemoteAvatar } from '../src/game/player/avatar.js';
import { PhysicsWorld } from '../src/physics/world.js';
import type { RenderSystem } from '../src/render/renderer.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

const DT = 1 / 60;
const FLOOR_TOP = 0;
const FOOT_REST = FLOOR_TOP + PLAYER_FOOT_OFFSET;

/** The render surface the controller writes to, with real THREE objects. */
function fakeRender(): RenderSystem {
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 220);
  const flashlight = new THREE.SpotLight(0xffffff, 1, 10, 0.5, 0.5, 1);
  const torchSpill = new THREE.PointLight(0xffffff, 1, 5);
  const torchBeam = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial(),
  );
  camera.add(flashlight, torchSpill, torchBeam);
  return { camera, flashlight, torchSpill, torchBeam } as unknown as RenderSystem;
}

/** Mutable input state the rig drives directly. */
const inputState: InputState = {
  forward: 0,
  right: 0,
  sprint: false,
  crouch: false,
  jump: false,
  interact: false,
  yawDelta: 0,
  pitchDelta: 0,
};

function fakeInput(): InputManager {
  return {
    takeLook: () => ({ yaw: 0, pitch: 0 }),
    sample: () => ({ ...inputState }),
  } as unknown as InputManager;
}

interface Rig {
  physics: PhysicsWorld;
  player: PlayerController;
  camera: THREE.PerspectiveCamera;
  /** Runs the real loop order: controller move, then physics step. */
  drive(seconds: number, onFrame?: (player: PlayerController) => void): void;
}

/** A player above a thin floor slab whose top surface sits at y = 0. */
async function makeRig(centreY: number, ceilingBottom?: number): Promise<Rig> {
  const physics = await PhysicsWorld.create();
  // Thin floor: 10 cm slab, top at y = 0.
  physics.addStaticBox({ x: 0, y: -0.05, z: 0 }, { x: 10, y: 0.05, z: 10 });
  if (ceilingBottom !== undefined) {
    // A low obstruction slab over the spawn spot (10 cm thick), present
    // only in the headroom rig.
    physics.addStaticBox(
      { x: 0, y: ceilingBottom + 0.1, z: 0 },
      { x: 3, y: 0.1, z: 3 },
    );
  }
  const render = fakeRender();
  const player = new PlayerController(physics, render, fakeInput(), {
    x: 0,
    y: centreY,
    z: 0,
  });
  const drive = (seconds: number, onFrame?: (p: PlayerController) => void) => {
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i++) {
      player.update(DT);
      physics.stepWorld(DT);
      onFrame?.(player);
    }
  };
  return { physics, player, camera: render.camera, drive };
}

function capsuleHalfHeight(player: PlayerController): number {
  return player.collider.halfHeight();
}

/* ------------------------------------------------------------ the fall */

console.log('\nThe fall: vertical motion through the sweep.');

// Spawned 5 m above a 10 cm floor, the investigator must land on it and
// stay there: the fall goes through the same swept character-controller
// move as walking, so no frame of the fall puts the feet under the slab.
{
  const rig = await makeRig(FOOT_REST + 5);
  inputState.crouch = false;
  let minY = Infinity;
  rig.drive(4, (p) => {
    minY = Math.min(minY, p.position.y);
  });
  const restY = rig.player.position.y;
  check(
    'a falling investigator lands on a thin floor and rests there',
    Math.abs(restY - FOOT_REST) < 0.06 && minY >= FOOT_REST - 0.05,
    `rest centre y ${restY.toFixed(3)} (floor rest ${FOOT_REST.toFixed(2)}), lowest ${minY.toFixed(3)}`,
  );
}

// There is no terminal velocity below the rescue rule: a fall from 30 m
// reaches ~24 m/s, ~0.4 m in one 1/60 s tick — four times the 10 cm slab.
// The vertical sweep must stop that fall on the slab, not step over it.
{
  const rig = await makeRig(FOOT_REST + 30);
  inputState.crouch = false;
  let minY = Infinity;
  let maxSpeed = 0;
  let prevY = rig.player.position.y;
  rig.drive(4, (p) => {
    minY = Math.min(minY, p.position.y);
    maxSpeed = Math.max(maxSpeed, Math.abs(p.position.y - prevY) / DT);
    prevY = p.position.y;
  });
  const restY = rig.player.position.y;
  check(
    'a terminal-speed fall is swept and stopped by a thin floor',
    maxSpeed > 20 && minY >= FOOT_REST - 0.05 && Math.abs(restY - FOOT_REST) < 0.06,
    `peak ${maxSpeed.toFixed(1)} m/s, lowest ${minY.toFixed(3)}, rest ${restY.toFixed(3)} (floor rest ${FOOT_REST.toFixed(2)})`,
  );
}

/* ------------------------------------------------------------ the corpse */

console.log('\nThe corpse: death stops the fall where it happens.');

// A player who dies mid-air stops there: no sinking through the floor and
// no fall-rescue teleport cycle repeating for the rest of the contract.
{
  const rig = await makeRig(FOOT_REST + 4);
  rig.player.dead = true;
  const startY = rig.player.position.y;
  let maxDrift = 0;
  rig.drive(5, (p) => {
    maxDrift = Math.max(maxDrift, Math.abs(p.position.y - startY));
  });
  check(
    'a dead investigator neither sinks nor teleports for five seconds',
    maxDrift < 0.02,
    `drifted ${maxDrift.toFixed(4)}m from the death position in 5s`,
  );
}

// Permadeath never respawns, so the corpse must also stay clear of the
// fall-rescue rule in pose-publish.ts (below floor - 1.2 or spawn - 3 triggers
// placeAt) for a full 8 s contract window. Runs the rescue rule here so a
// regression that lets the body sink fails as a rescue count, not silence.
{
  const rig = await makeRig(FOOT_REST);
  inputState.crouch = false;
  rig.drive(0.5);
  rig.player.dead = true;
  const startY = rig.player.position.y;
  const spawn = { x: 0, y: FOOT_REST, z: 0 };
  let rescues = 0;
  let maxDrift = 0;
  rig.drive(8, (p) => {
    if (p.position.y < FLOOR_TOP - 1.2 || p.position.y < spawn.y - 3) {
      rescues++;
      p.placeAt(spawn);
    }
    maxDrift = Math.max(maxDrift, Math.abs(p.position.y - startY));
  });
  check(
    'a corpse at rest survives 8 s of permadeath with no rescue loop',
    rescues === 0 && maxDrift < 0.002,
    `rescues ${rescues}, drift ${maxDrift.toFixed(4)}m from ${startY.toFixed(3)} in 8s`,
  );
}

// Even a corpse that has already fallen out of the world (killed below the
// rescue line) is rescued at most once, then rests at the spawn for the rest
// of the 8 s — never a one-rescue-per-frame loop.
{
  const rig = await makeRig(FOOT_REST);
  inputState.crouch = false;
  rig.drive(0.3);
  rig.player.dead = true;
  rig.player.placeAt({ x: 0, y: -5, z: 0 });
  const spawn = { x: 0, y: FOOT_REST, z: 0 };
  let rescues = 0;
  let settledY = NaN;
  let maxDriftAfter = 0;
  rig.drive(8, (p) => {
    if (p.position.y < FLOOR_TOP - 1.2 || p.position.y < spawn.y - 3) {
      rescues++;
      p.placeAt(spawn);
    }
    if (rescues > 0) {
      if (Number.isNaN(settledY)) settledY = p.position.y;
      maxDriftAfter = Math.max(maxDriftAfter, Math.abs(p.position.y - settledY));
    }
  });
  check(
    'a corpse rescued once from below the floor stays there without repeating',
    rescues === 1 &&
      maxDriftAfter < 0.002 &&
      Math.abs(rig.player.position.y - FOOT_REST) < 0.06,
    `rescues ${rescues} in 8s, drift after rescue ${maxDriftAfter.toFixed(4)}m, y ${rig.player.position.y.toFixed(3)}`,
  );
}

/* ------------------------------------------------------------ the crouch */

console.log('\nThe crouch: collider and eye height together.');

// Crouching shrinks the capsule (doorways and low cover stop being lies)
// and the eye eases down to match instead of snapping in one frame. The
// feet stay planted on the floor through the whole motion. The eye height
// is one derived scalar from the eased capsule half-height, so the two
// move together in both directions and cannot drift apart.
{
  const rig = await makeRig(FOOT_REST);
  inputState.crouch = false;
  rig.drive(0.5);
  const standingHalf = capsuleHalfHeight(rig.player);
  const standingEye = rig.camera.position.y;

  let maxEyeSyncError = 0;
  let maxFeetError = 0;
  let prevY = rig.player.position.y;
  const sample = (): void => {
    const half = capsuleHalfHeight(rig.player);
    // updateCamera runs before the physics step and reads the previous
    // frame's centre: cam.y = prevCentre + eyeHeight + eyeOffset - foot.
    const expectedCamY = prevY + half + CONFIG.world.eyeOffset;
    maxEyeSyncError = Math.max(
      maxEyeSyncError,
      Math.abs(rig.camera.position.y - expectedCamY),
    );
    const restY = FLOOR_TOP + half + CONFIG.world.playerRadius;
    maxFeetError = Math.max(maxFeetError, Math.abs(rig.player.position.y - restY));
  };

  inputState.crouch = true;
  const eyePath: number[] = [rig.camera.position.y];
  const centrePath: number[] = [rig.player.position.y];
  rig.drive(1, (p) => {
    sample();
    prevY = p.position.y;
    eyePath.push(rig.camera.position.y);
    centrePath.push(p.position.y);
  });

  const crouchedHalf = capsuleHalfHeight(rig.player);
  let maxFrameJump = 0;
  let maxRise = 0;
  for (let i = 1; i < eyePath.length; i++) {
    maxFrameJump = Math.max(maxFrameJump, Math.abs(eyePath[i]! - eyePath[i - 1]!));
    maxRise = Math.max(maxRise, eyePath[i]! - eyePath[i - 1]!);
  }
  const crouchDrop = standingEye - (eyePath[eyePath.length - 1] ?? standingEye);
  const worstRiseFrame = eyePath.findIndex(
    (y, i) => i > 0 && y - eyePath[i - 1]! === maxRise,
  );
  const centreHead = centrePath
    .slice(Math.max(0, worstRiseFrame - 2), worstRiseFrame + 3)
    .map((y) => y.toFixed(3))
    .join(',');
  check(
    'crouching shrinks the collider half-height',
    crouchedHalf < standingHalf - 0.2,
    `half-height ${standingHalf.toFixed(2)} standing, ${crouchedHalf.toFixed(2)} crouched`,
  );
  check(
    'the eye eases down when crouching, with no snap frame',
    crouchDrop > 0.4 && maxFrameJump < 0.16 && maxRise < 0.01,
    `eye fell ${crouchDrop.toFixed(2)}m, largest frame ${maxFrameJump.toFixed(3)}m, largest rise ${maxRise.toFixed(3)}m at frame ${worstRiseFrame} (eye head ${eyePath
      .slice(0, 4)
      .map((y) => y.toFixed(3))
      .join(',')}; centre head ${centreHead})`,
  );

  // The feet stay on the floor through the resize: the body centre sits
  // exactly one crouched capsule-height above the slab, no hover, no sink.
  const crouchRest = FLOOR_TOP + crouchedHalf + CONFIG.world.playerRadius;
  check(
    'the feet stay planted through the crouch resize',
    Math.abs(rig.player.position.y - crouchRest) < 0.06 && maxFeetError < 0.02,
    `centre y ${rig.player.position.y.toFixed(3)} against crouched rest ${crouchRest.toFixed(2)}, worst frame error ${maxFeetError.toFixed(4)}m`,
  );
  check(
    'the eye height stays derived from the capsule height through crouch',
    maxEyeSyncError < 0.005,
    `worst eye-height derivation error ${maxEyeSyncError.toFixed(4)}m`,
  );

  // Stand back up: the same scalar eases both ways, the feet stay down and
  // the eye returns to standing without a step.
  inputState.crouch = false;
  let maxStandJump = 0;
  let maxStandDrop = 0;
  let prevEye = rig.camera.position.y;
  rig.drive(1, (p) => {
    sample();
    prevY = p.position.y;
    const d = rig.camera.position.y - prevEye;
    maxStandJump = Math.max(maxStandJump, Math.abs(d));
    maxStandDrop = Math.max(maxStandDrop, -d);
    prevEye = rig.camera.position.y;
  });
  const stoodHalf = capsuleHalfHeight(rig.player);
  check(
    'standing back up eases the eye and restores the capsule with no snap',
    Math.abs(stoodHalf - standingHalf) < 0.02 &&
      Math.abs(rig.camera.position.y - standingEye) < 0.03 &&
      maxStandJump < 0.16 &&
      maxStandDrop < 0.01 &&
      maxFeetError < 0.02 &&
      maxEyeSyncError < 0.005,
    `half-height ${stoodHalf.toFixed(3)}, eye ${rig.camera.position.y.toFixed(3)} (standing ${standingEye.toFixed(3)}), largest frame ${maxStandJump.toFixed(3)}m, largest drop ${maxStandDrop.toFixed(3)}m, worst feet ${maxFeetError.toFixed(4)}m, worst sync ${maxEyeSyncError.toFixed(4)}m`,
  );
}

/* ------------------------------------------------------ the dead crouch */

console.log('\nThe dead crouch: input while dead cannot drift the eye.');

// Crouch input is still sampled while dead (the capsule is frozen). The eye
// must not ease to the crouched height on its own: otherwise respawning
// standing snaps the eye to the crouched height and pops back up.
{
  const rig = await makeRig(FOOT_REST);
  inputState.crouch = false;
  rig.drive(0.5);
  rig.player.dead = true;
  inputState.crouch = true;
  rig.drive(1);
  inputState.crouch = false;
  rig.player.dead = false;
  rig.player.placeAt({ x: 0, y: FOOT_REST, z: 0 });
  const expectedEye =
    FOOT_REST + CONFIG.world.playerHeight + CONFIG.world.eyeOffset - PLAYER_FOOT_OFFSET;
  const snapEye = rig.camera.position.y;
  rig.drive(0.25);
  const laterEye = rig.camera.position.y;
  check(
    'crouch input while dead cannot drift the eye from the capsule',
    Math.abs(snapEye - expectedEye) < 0.02 && Math.abs(laterEye - expectedEye) < 0.02,
    `eye after respawn ${snapEye.toFixed(3)}, after 0.25s ${laterEye.toFixed(3)} (standing ${expectedEye.toFixed(3)})`,
  );
}

/* ------------------------------------------------------- the low ceiling */

console.log('\nThe low ceiling: standing up waits for headroom.');

// Under a slab whose underside (1.5 m) clears the crouched capsule
// (1.37 m) but not the standing one (2.02 m), releasing crouch must hold
// the crouched height — and the eye — until the way up is clear. Moving
// out from under the slab lets the stand-up complete with no input change.
{
  const CEILING = 1.5;
  const rig = await makeRig(FOOT_REST, CEILING);
  inputState.crouch = true;
  rig.drive(1);
  const crouchedHalf = capsuleHalfHeight(rig.player);

  inputState.crouch = false;
  rig.drive(1.5);
  const heldHalf = capsuleHalfHeight(rig.player);
  check(
    'standing up under a low ceiling holds the crouched height',
    Math.abs(crouchedHalf - 0.365) < 0.02 && Math.abs(heldHalf - crouchedHalf) < 0.02,
    `half-height ${crouchedHalf.toFixed(3)} crouched, ${heldHalf.toFixed(3)} after release under the slab`,
  );
  check(
    'the eye stays below the obstruction while held',
    rig.camera.position.y < CEILING,
    `eye y ${rig.camera.position.y.toFixed(3)} against slab underside ${CEILING}`,
  );

  rig.player.placeAt({ x: 8, y: rig.player.position.y, z: 0 });
  rig.drive(1.5);
  const stoodHalf = capsuleHalfHeight(rig.player);
  check(
    'clear of the obstruction the stand-up completes on its own',
    Math.abs(stoodHalf - 0.69) < 0.02 &&
      Math.abs(rig.player.position.y - FOOT_REST) < 0.06,
    `half-height ${stoodHalf.toFixed(3)} back at standing, centre y ${rig.player.position.y.toFixed(3)}`,
  );
}

/* ------------------------------------------------------------ the teleport */

console.log('\nThe teleport: placeAt must not carry velocity with it.');

// A jump in flight carries upward velocity; placeAt to a ground spot
// must drop it, or the sweep replays that velocity as a launch from the
// destination. The same in reverse for a fall: no sink-through after.
{
  const rig = await makeRig(FOOT_REST);
  inputState.crouch = false;
  inputState.jump = false;
  rig.drive(0.5);
  inputState.jump = true;
  rig.drive(DT);
  inputState.jump = false;
  rig.drive(0.15);
  rig.player.placeAt({ x: 5, y: FOOT_REST, z: 0 });
  let maxY = -Infinity;
  rig.drive(1.5, (p) => {
    maxY = Math.max(maxY, p.position.y);
  });
  check(
    'placeAt mid-jump does not launch from the destination',
    maxY <= FOOT_REST + 0.05 && Math.abs(rig.player.position.y - FOOT_REST) < 0.06,
    `rose to ${maxY.toFixed(3)} after teleport (rest ${FOOT_REST.toFixed(2)}), settled ${rig.player.position.y.toFixed(3)}`,
  );

  // Mid-fall, teleported to a spot 2 m ABOVE the floor — not onto it,
  // where the sweep's floor stop would absorb any carried velocity and
  // hide a missing reset. With velocity zeroed, the first 0.1 s of fall
  // is gravity only: sum(g*dt*k*dt for k=1..6) ≈ 0.057 m. Carried fall
  // velocity (~-6.9 m/s after 0.7 s) would drop over 0.11 m in the very
  // first frame alone, so the early drop discriminates the mechanism.
  const fallRig = await makeRig(FOOT_REST + 6);
  inputState.jump = false;
  fallRig.drive(0.7);
  const dropStartY = FOOT_REST + 2;
  fallRig.player.placeAt({ x: 5, y: dropStartY, z: 0 });
  let minY = Infinity;
  let dropFrames = 0;
  let dropBy01 = 0;
  fallRig.drive(1.5, (p) => {
    dropFrames++;
    minY = Math.min(minY, p.position.y);
    if (dropFrames === 6) dropBy01 = dropStartY - p.position.y;
  });
  const gravityOnlyDrop = -CONFIG.world.gravity * DT * DT * (1 + 2 + 3 + 4 + 5 + 6);
  check(
    'placeAt mid-fall restarts the fall from zero velocity',
    dropBy01 <= gravityOnlyDrop + 0.03 &&
      minY >= FOOT_REST - 0.06 &&
      Math.abs(fallRig.player.position.y - FOOT_REST) < 0.06,
    `dropped ${dropBy01.toFixed(3)}m in first 0.1s (gravity-only ${gravityOnlyDrop.toFixed(3)}), lowest ${minY.toFixed(3)}, settled ${fallRig.player.position.y.toFixed(3)} (rest ${FOOT_REST.toFixed(2)})`,
  );
}

{
  // A stand-up held by a low ceiling before the teleport must not stay
  // held after it: headBlocked is recomputed from the probe every frame,
  // so a clear destination stands up on its own.
  const rig = await makeRig(FOOT_REST, 1.5);
  inputState.crouch = true;
  rig.drive(1);
  inputState.crouch = false;
  rig.drive(0.5);
  const heldHalf = capsuleHalfHeight(rig.player);
  rig.player.placeAt({ x: 8, y: rig.player.position.y, z: 0 });
  rig.drive(1.5);
  check(
    'placeAt clear of the obstruction releases a held stand-up',
    Math.abs(heldHalf - 0.365) < 0.02 &&
      Math.abs(capsuleHalfHeight(rig.player) - 0.69) < 0.02,
    `held ${heldHalf.toFixed(3)} under the slab, ${capsuleHalfHeight(rig.player).toFixed(3)} after teleport`,
  );
  inputState.crouch = false;
}

/* ------------------------------------------------------- the sloped ceiling */

console.log('\nThe sloped ceiling: stand-up waits where the slope is low.');

// A pitched slab (rotated about Z, underside rising with +x): at the
// spawn spot its underside is ~1.6 m — above the crouched capsule
// (1.37 m) but below the standing one (2.02 m). Releasing crouch there
// must hold; walking up-slope to where the underside clears 2.02 m must
// let the stand-up complete, with the eye never crossing the slope.
{
  const rig = await makeRig(FOOT_REST);
  const slopeCentreY = 1.71;
  const theta = (20 * Math.PI) / 180;
  const quat = {
    x: 0,
    y: 0,
    z: Math.sin(theta / 2),
    w: Math.cos(theta / 2),
  };
  const slabBody = rig.physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, slopeCentreY, 0).setRotation(quat),
  );
  rig.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(4, 0.1, 3), slabBody);
  const undersideAt = (x: number) =>
    slopeCentreY - 0.1 / Math.cos(theta) + Math.tan(theta) * x;

  inputState.crouch = true;
  inputState.forward = 0;
  rig.drive(1);
  const crouchedHalf = capsuleHalfHeight(rig.player);

  inputState.crouch = false;
  rig.drive(1);
  const heldHalf = capsuleHalfHeight(rig.player);
  check(
    'stand-up holds where the slope is low',
    Math.abs(crouchedHalf - 0.365) < 0.02 && Math.abs(heldHalf - crouchedHalf) < 0.02,
    `half-height ${heldHalf.toFixed(3)} held under slope underside ${undersideAt(0).toFixed(2)}m`,
  );

  rig.player.yaw = -Math.PI / 2;
  inputState.forward = 1;
  let worstEyeClearance = -Infinity;
  let stoodAtX: number | null = null;
  rig.drive(3, (p) => {
    worstEyeClearance = Math.max(
      worstEyeClearance,
      rig.camera.position.y - undersideAt(p.position.x),
    );
    if (stoodAtX === null && capsuleHalfHeight(p) > 0.6) stoodAtX = p.position.x;
  });
  inputState.forward = 0;
  check(
    'walking up-slope lets the stand-up complete under the eye line',
    Math.abs(capsuleHalfHeight(rig.player) - 0.69) < 0.02 &&
      worstEyeClearance < 0.02 &&
      stoodAtX !== null &&
      stoodAtX < 3.8,
    `half-height ${capsuleHalfHeight(rig.player).toFixed(3)}, stood at x=${stoodAtX?.toFixed(1) ?? 'never'} (slab edge 4.0), worst eye-minus-slope ${worstEyeClearance.toFixed(3)}m`,
  );
}

/* ------------------------------------------------- the teleport camera snap */

console.log('\nThe teleport camera: placeAt moves the eye with the body.');

// Falling below the floor (the fall-rescue situation), the camera rides
// the fall down. placeAt must snap it to the destination eye height in
// the same call — before any update tick — or the next rendered frame
// (and any reader of the camera) still sees the fall.
{
  const rig = await makeRig(-20);
  inputState.crouch = false;
  inputState.jump = false;
  rig.drive(0.3);
  const fallenEyeY = rig.camera.position.y;
  rig.player.placeAt({ x: 5, y: FOOT_REST, z: 0 });
  const expectedEyeY =
    FOOT_REST +
    CONFIG.world.playerHeight +
    CONFIG.world.eyeOffset -
    (0.69 + CONFIG.world.playerRadius);
  check(
    'placeAt snaps the camera to the destination eye height immediately',
    fallenEyeY < -15 && Math.abs(rig.camera.position.y - expectedEyeY) < 0.03,
    `eye ${fallenEyeY.toFixed(2)} falling, ${rig.camera.position.y.toFixed(3)} right after placeAt (expected ${expectedEyeY.toFixed(2)})`,
  );
}

/* ------------------------------------------- the permadeath kill setup */

// The challenge permadeath e2e clears the ghost's smudge stun in its
// kill-step setup: bots legitimately smoke the ghost out (a blinded
// ghost is frozen with its hunt cancelled, so forceHunt never
// processes), and without the clear the step measures bot defence
// instead of the permadeath rule. Pin the setup line so a future edit
// that drops it fails here first, loudly, instead of as a 300 s timeout.
{
  const spec = readFileSync('e2e/contract.spec.ts', 'utf8');
  const sectionAt = spec.lastIndexOf('and the dead stay dead');
  const section = sectionAt >= 0 ? spec.slice(sectionAt, sectionAt + 3000) : '';
  const stunAt = section.indexOf('stunTimer = 0');
  const forceAt = section.indexOf('g.G.ghost.forceHunt()');
  check(
    'the permadeath kill setup clears ghost stun before forcing the hunt',
    stunAt >= 0 && forceAt > stunAt && section.includes('stunTimer: number'),
    'e2e/contract.spec.ts challenge kill step',
  );
}

{
  // The remote avatar derives its pose from the replicated frame: torch
  // lens follows flashlightOn, the body sinks when crouched and stands
  // back up when the flag clears, and a dead investigator is not left
  // standing in the room.
  const avatar = new RemoteAvatar(0x8fa3b8, 'Tester');
  const lens = (avatar as unknown as { torchLens: THREE.MeshStandardMaterial })
    .torchLens;
  const bodyOf = avatar as unknown as { body: THREE.Group };
  avatar.setTarget(0, 0, 0, 0);
  avatar.setVisible(true);
  avatar.update(DT);
  check('the remote torch lens is lit by default', lens.emissiveIntensity === 2.4);
  avatar.setFlashlight(false);
  avatar.update(DT);
  check(
    'the remote torch lens goes dark when their torch is off',
    lens.emissiveIntensity === 0.05,
  );
  avatar.setFlashlight(true);
  avatar.setCrouch(true);
  for (let i = 0; i < 60; i++) avatar.update(DT);
  check(
    'a crouching remote investigator sinks and compresses',
    bodyOf.body.position.y < -0.3 && bodyOf.body.scale.y < 0.8,
    `y=${bodyOf.body.position.y.toFixed(2)} scaleY=${bodyOf.body.scale.y.toFixed(2)}`,
  );
  avatar.setCrouch(false);
  for (let i = 0; i < 60; i++) avatar.update(DT);
  check(
    'standing back up restores the remote investigator',
    bodyOf.body.scale.y > 0.95 && bodyOf.body.position.y > -0.1,
    `y=${bodyOf.body.position.y.toFixed(2)} scaleY=${bodyOf.body.scale.y.toFixed(2)}`,
  );
  avatar.setDead(true);
  avatar.setVisible(true);
  avatar.update(DT);
  check(
    'a dead remote investigator is not left standing in the room',
    avatar.group.visible === false,
  );
  avatar.setDead(false);
  avatar.update(DT);
  check(
    'a revived remote investigator is visible again',
    avatar.group.visible === true,
  );

  // Aim pitch: positive aims up (the controller's convention), smoothed
  // like crouch, clamped at the setter, composed with crouch.
  const parts = avatar as unknown as {
    headMesh: THREE.Mesh;
    torchGroup: THREE.Group;
  };
  avatar.setPitch(0.6);
  for (let i = 0; i < 120; i++) avatar.update(DT);
  check(
    'a remote investigator aiming up pitches head and torch up',
    Math.abs(parts.headMesh.rotation.x - 0.6) < 0.02 &&
      Math.abs(parts.torchGroup.rotation.x - 0.48) < 0.02,
    `head=${parts.headMesh.rotation.x.toFixed(2)} torch=${parts.torchGroup.rotation.x.toFixed(2)}`,
  );
  avatar.setPitch(-0.6);
  for (let i = 0; i < 120; i++) avatar.update(DT);
  check(
    'aiming down pitches the other way',
    Math.abs(parts.headMesh.rotation.x + 0.6) < 0.02 &&
      Math.abs(parts.torchGroup.rotation.x + 0.72) < 0.02,
    `head=${parts.headMesh.rotation.x.toFixed(2)} torch=${parts.torchGroup.rotation.x.toFixed(2)}`,
  );
  avatar.setPitch(99);
  for (let i = 0; i < 120; i++) avatar.update(DT);
  check(
    'an out-of-range pitch claim is clamped at the setter',
    parts.headMesh.rotation.x <= Math.PI / 2 + 0.001 &&
      parts.torchGroup.rotation.x <= -0.12 + Math.PI / 2 + 0.001,
    `head=${parts.headMesh.rotation.x.toFixed(2)}`,
  );
  avatar.setPitch(0.4);
  avatar.setCrouch(true);
  for (let i = 0; i < 60; i++) avatar.update(DT);
  check(
    'crouch and pitch compose',
    bodyOf.body.scale.y < 0.8 && Math.abs(parts.headMesh.rotation.x - 0.4) < 0.02,
    `scaleY=${bodyOf.body.scale.y.toFixed(2)} head=${parts.headMesh.rotation.x.toFixed(2)}`,
  );

  // Identity arrives after construction (snapshot roster entry): the
  // nameplate and jacket colour follow it instead of staying defaults.
  const bodyMat = (avatar as unknown as { bodyMat: THREE.MeshStandardMaterial })
    .bodyMat;
  const limbs = avatar as unknown as {
    armL: THREE.Mesh;
    armR: THREE.Mesh;
    legL: THREE.Mesh;
    legR: THREE.Mesh;
    headMesh: THREE.Mesh;
  };
  check(
    'the constructor colour is the default before identity arrives',
    bodyMat.color.getHexString() === '8fa3b8',
    `color=${bodyMat.color.getHexString()}`,
  );
  check(
    'limbs and hips share the one body material with the torso',
    limbs.armL.material === bodyMat &&
      limbs.armR.material === bodyMat &&
      limbs.legL.material === bodyMat &&
      limbs.legR.material === bodyMat,
  );
  avatar.setIdentity('Riley', 0x6ea8fe);
  const expected = new THREE.Color(0x6ea8fe);
  check(
    'identity applies the roster colour to the jacket',
    bodyMat.color.equals(expected),
    `color=${bodyMat.color.getHexString()}`,
  );
  check(
    'identity recolours the limbs with the torso (one suit, not a grey mismatch)',
    limbs.armL.material === bodyMat &&
      limbs.armR.material === bodyMat &&
      limbs.legL.material === bodyMat &&
      limbs.legR.material === bodyMat &&
      (limbs.armL.material as THREE.MeshStandardMaterial).color.equals(expected),
  );
  check(
    'identity leaves the head skin at its fixed colour',
    (limbs.headMesh.material as THREE.MeshStandardMaterial).color.getHexString() ===
      'b9a48c',
    `skin=${(limbs.headMesh.material as THREE.MeshStandardMaterial).color.getHexString()}`,
  );
}

console.log('');
if (failures.length) {
  console.error(`${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('Every player check passed.');
