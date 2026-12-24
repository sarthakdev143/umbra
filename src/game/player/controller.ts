/**
 * The local player: movement, camera, stamina, sanity, the torch, and interaction.
 *
 * Movement uses Rapier's kinematic character controller so the player walks over
 * stairs and rubble instead of clipping through them. The camera adds head bob,
 * breathing sway, and a subtle lean — the small details that sell first-person horror.
 */

import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

import type { InputManager } from '../input';
import type { PhysicsWorld } from '../../physics/world';
import type { RenderSystem } from '../../render/renderer';
import { CONFIG } from '../../core/config';
import { sanityRatePerSecond } from '../sanity';
import { clamp } from '../../core/math';

/**
 * How far the capsule's centre sits above the investigator's feet, in metres.
 *
 * The rigid body carries the centre of the capsule, so anything that places the
 * player has to add this to put their feet on the floor.
 */
export const PLAYER_FOOT_OFFSET =
  (CONFIG.world.playerHeight - CONFIG.world.playerRadius) * 0.5 +
  CONFIG.world.playerRadius;

const CAPSULE_HALF_HEIGHT =
  (CONFIG.world.playerHeight - CONFIG.world.playerRadius) * 0.5;

/** Capsule half-height while crouching, for the crouched body height. */
const CROUCH_HALF_HEIGHT =
  (CONFIG.world.playerCrouchHeight - CONFIG.world.playerRadius) * 0.5;

export interface PlayerFrame {
  pos: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  sanity: number;
  stamina: number;
  flashlightOn: boolean;
}

export class PlayerController {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;

  yaw = 0;
  pitch = 0;
  crouch = false;
  sprint = false;
  sanity: number = CONFIG.sanity.max;
  /**
   * How much of the level's light reaches the player, 0..1.
   *
   * The frame loop sets it every frame from the level's own lights, so the
   * sanity rule can tell a lamp-lit room from a dark corridor.
   */
  lightLevel = 0;
  stamina: number = CONFIG.stamina.max;
  flashlightOn = true;
  battery: number = CONFIG.flashlight.batteryMax;
  /** The torch's capacity in seconds, which the shop can raise. */
  batteryCapacity: number = CONFIG.flashlight.batteryMax;
  /** How fast the torch burns its battery, which the shop can lower. */
  batteryDrain: number = CONFIG.flashlight.drainPerSec;
  dead = false;
  carrying: string | null = null;

  private physics: PhysicsWorld;
  private render: RenderSystem;
  private input: InputManager;
  private bobPhase = 0;
  private bobAmount = 0;
  private swayTarget = new THREE.Vector2();
  private sway = new THREE.Vector2();
  private staminaDelay = 0;
  private lastPos = new THREE.Vector3();
  private speedValue = 0;
  private breathPhase = 0;
  /** Whether the last sweep ended on ground; the vertical velocity reads it. */
  private grounded = false;
  /**
   * Live capsule half-height, eased between crouch and standing. The eye
   * height is derived from it (one scalar), so the two cannot drift apart —
   * including while death holds the capsule frozen and crouch input is still
   * sampled.
   */
  private capsuleHalfHeight: number = CAPSULE_HALF_HEIGHT;
  /** True while a low obstruction is holding the stand-up down. */
  private headBlocked = false;
  /**
   * Vertical velocity, owned by the controller. Reading it back from the
   * kinematic body's linvel would feed last frame's movement (including
   * the crouch half-height delta riding in desired.y) back in as fresh
   * velocity — an upward stand-up would compound until launch.
   */
  private vy = 0;

  constructor(
    physics: PhysicsWorld,
    render: RenderSystem,
    input: InputManager,
    start: { x: number; y: number; z: number },
  ) {
    this.physics = physics;
    this.render = render;
    this.input = input;

    const halfHeight = (CONFIG.world.playerHeight - CONFIG.world.playerRadius) * 0.5;
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        start.x,
        start.y,
        start.z,
      ),
    );
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, CONFIG.world.playerRadius),
      this.body,
    );
    this.lastPos.set(start.x, start.y, start.z);
  }

  /**
   * Give the torch the capacity and the drain rate the player's upgrades
   * bought.
   *
   * The shop sells a better battery and the number on the HUD changed when
   * it did, but the torch in the player's hand kept the battery it came
   * with: the upgrade was a number on a card and nothing else.
   */
  setTorchBattery(capacity?: number, drainPerSec?: number): void {
    if (capacity !== undefined && capacity > 0) this.batteryCapacity = capacity;
    if (drainPerSec !== undefined && drainPerSec > 0) this.batteryDrain = drainPerSec;
    this.battery = this.batteryCapacity;
  }

  /** The battery as a percentage of what it holds, 0..100. */
  get batteryPercent(): number {
    return Math.max(0, Math.min(100, (this.battery / this.batteryCapacity) * 100));
  }

  /** Teleport (used on respawn and on map load). */
  placeAt(p: { x: number; y: number; z: number }): void {
    this.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    // A teleport must not carry velocity with it. Vertical velocity is
    // owned state (gravity accumulates it, a jump assigns it, grounded
    // resets it), so the destination starts from zero — a jump in flight
    // or a fall cannot relaunch or sink the investigator from here.
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
    this.vy = 0;
    this.lastPos.set(p.x, p.y, p.z);
    // The camera follows the teleport in the same call: it is only
    // written by updateCamera, so without this the frame after a rescue
    // still renders (and reads) from the pre-teleport fall.
    this.snapCamera(p);
  }

  /** Put the camera where updateCamera would put it for this body position. */
  private snapCamera(pos: { x: number; y: number; z: number }): void {
    const cam = this.render.camera;
    // Eye height is derived from the eased capsule half-height, so the eye
    // and the collider always move together.
    const height = this.capsuleHalfHeight + CONFIG.world.eyeOffset;
    cam.position.set(pos.x, pos.y + height, pos.z);
    cam.rotation.set(0, 0, 0);
    cam.rotateY(this.yaw + this.sway.x);
    cam.rotateX(this.pitch + this.sway.y);
    if (this.dead) {
      cam.position.y =
        pos.y - this.capsuleHalfHeight - CONFIG.world.playerRadius + 0.25;
    }
  }

  update(dt: number): void {
    const look = this.input.takeLook();
    this.yaw += look.yaw;
    this.pitch = clamp(this.pitch + look.pitch, -1.45, 1.45);

    const s = this.input.sample();
    this.crouch = s.crouch;
    this.sprint = s.sprint && !this.crouch && this.stamina > 1;

    // The capsule follows the crouch: its half-height eases toward the
    // crouched or standing value, and the same delta rides along in the
    // sweep's desired movement below, so the feet stay planted instead
    // of the collider hovering above the floor (or the camera dropping
    // twice, once for each). Teleporting the body by the delta instead
    // would fight the sweep's depenetration frame after frame.
    let halfDelta = 0;
    if (!this.dead) {
      const halfTarget = this.crouch ? CROUCH_HALF_HEIGHT : CAPSULE_HALF_HEIGHT;
      const prevHalf = this.capsuleHalfHeight;
      // Standing up under a low obstruction must not grow the capsule
      // through it: probe the full stand-up movement with the same sweep
      // the walk uses, and hold the crouched height while it is blocked.
      // Shrinking never needs the probe — there is always room smaller.
      let blocked = false;
      if (halfTarget > prevHalf) {
        const probe = this.physics.getController();
        const needed = halfTarget - prevHalf;
        probe.computeColliderMovement(this.collider, { x: 0, y: needed, z: 0 });
        blocked = probe.computedMovement().y < needed - 0.011;
      }
      this.headBlocked = blocked;
      if (!blocked) {
        this.capsuleHalfHeight += (halfTarget - prevHalf) * Math.min(1, dt * 10);
        halfDelta = this.capsuleHalfHeight - prevHalf;
        if (Math.abs(halfDelta) > 1e-5) {
          this.collider.setHalfHeight(this.capsuleHalfHeight);
        }
      }
    }

    const controller = this.physics.getController();
    const cur = this.body.translation();

    // Wish direction in world space from yaw + local input.
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let dx = s.right * cos - s.forward * sin;
    let dz = -s.right * sin - s.forward * cos;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      dx /= len;
      dz /= len;
    }

    let target: number = CONFIG.world.walkSpeed;
    if (this.crouch) target = CONFIG.world.crouchSpeed;
    else if (this.sprint) target = CONFIG.world.sprintSpeed;
    if (this.dead) target = 0;

    // Vertical velocity is our own, and it goes through the same sweep as the
    // walk: a jump that is added to the position afterwards passes through
    // ceilings, and a fall added afterwards passes through floors.
    this.vy += CONFIG.world.gravity * dt;
    if (this.dead) {
      this.vy = 0;
    } else if (s.jump && this.grounded && this.stamina > 8) {
      this.vy = CONFIG.world.jumpSpeed;
      this.stamina -= 8;
    }
    // While standing on ground gravity must not build up, or the first frame
    // after a step down would already be a fall.
    if (this.grounded && this.vy < 0) this.vy = 0;

    const desired = {
      x: dx * target * dt,
      y: this.vy * dt + halfDelta,
      z: dz * target * dt,
    };

    controller.computeColliderMovement(this.collider, desired);
    const corrected = controller.computedMovement();
    this.grounded = controller.computedGrounded();

    const next = {
      x: cur.x + corrected.x,
      y: cur.y + corrected.y,
      z: cur.z + corrected.z,
    };

    if (this.dead) {
      // The slump is the camera's, not the body's: a corpse that sinks through
      // the floor leaves the level looking broken.
      this.body.setNextKinematicTranslation({ x: cur.x, y: cur.y, z: cur.z });
    } else {
      this.body.setNextKinematicTranslation(next);
    }

    const applied = this.body.translation();
    this.speedValue =
      Math.hypot(applied.x - this.lastPos.x, applied.z - this.lastPos.z) /
      Math.max(dt, 1e-4);
    this.lastPos.set(applied.x, applied.y, applied.z);

    this.updateStamina(dt, s.sprint);
    this.updateSanity(dt);
    this.updateCamera(dt, s);
    this.updateTorch(dt);
  }

  private updateStamina(dt: number, sprinting: boolean): void {
    if (sprinting && this.speedValue > 0.6) {
      this.stamina -= CONFIG.stamina.sprintDrain * dt;
      this.staminaDelay = CONFIG.stamina.regenDelay;
    } else {
      this.staminaDelay -= dt;
      if (this.staminaDelay <= 0) {
        this.stamina = Math.min(
          CONFIG.stamina.max,
          this.stamina + CONFIG.stamina.regen * dt,
        );
      }
    }
    this.stamina = clamp(this.stamina, 0, CONFIG.stamina.max);
  }

  private updateSanity(dt: number): void {
    if (this.dead) return;
    // The rule lives in one place, so the investigators on the team cannot
    // drift apart: the ghost reads the team's average sanity, and a teammate
    // who recovered faster would hold that average up and keep the ghost
    // asleep all night.
    const rate = sanityRatePerSecond({
      lightLevel: this.lightLevel,
      torchOn: this.flashlightOn,
    });
    this.sanity = clamp(this.sanity + rate * dt, 0, CONFIG.sanity.max);
  }

  private updateCamera(dt: number, _s: ReturnType<InputManager['sample']>): void {
    const cam = this.render.camera;

    // Head bob scales with actual speed.
    const moving = this.speedValue > 0.4 && !this.dead;
    const bobTarget = moving
      ? Math.min(1, this.speedValue / CONFIG.world.sprintSpeed)
      : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 8);
    this.bobPhase += dt * (moving ? 7.5 + this.speedValue * 1.6 : 1.2);

    const bobY = Math.sin(this.bobPhase * 2) * 0.032 * this.bobAmount;
    const bobX = Math.sin(this.bobPhase) * 0.022 * this.bobAmount;

    // Idle breathing sway — subtle, but it makes the camera feel alive.
    this.breathPhase += dt * 1.15;
    const breathe = this.dead ? 0 : Math.sin(this.breathPhase) * 0.0035;

    // Look sway lags the mouse slightly.
    this.swayTarget.set(-lookSwayOf(this.yaw), breathe);
    this.sway.lerp(this.swayTarget, Math.min(1, dt * 6));

    const pos = this.body.translation();
    // The eye follows the held capsule, not just the crouch input: while
    // a low ceiling holds the stand-up down, the capsule half-height stays
    // crouched and the eye stays down with it instead of rising into the
    // obstruction the body cannot enter. The rigid body's origin is the
    // CENTRE of the capsule, so the feet sit a capsule-height below it and
    // the camera is measured from the feet.
    const height = this.capsuleHalfHeight + CONFIG.world.eyeOffset;

    cam.position.set(pos.x + bobX, pos.y + height + bobY, pos.z);
    cam.rotation.set(0, 0, 0);
    cam.rotateY(this.yaw + this.sway.x);
    cam.rotateX(this.pitch + this.sway.y);
    cam.rotateZ(Math.sin(this.bobPhase) * 0.006 * this.bobAmount);

    // Dead players slump to the floor.
    if (this.dead)
      cam.position.y =
        pos.y - this.capsuleHalfHeight - CONFIG.world.playerRadius + 0.25;
  }

  private updateTorch(dt: number): void {
    if (this.flashlightOn) {
      this.battery = Math.max(0, this.battery - this.batteryDrain * dt);
      if (this.battery <= 0) this.flashlightOn = false;
    }
    // The room grades with the torch: off collapses the ambient fill so
    // darkness is actually dark (renderer.setTorchLit is idempotent, so
    // calling it per frame costs one comparison). Guarded because the
    // inspector's render fake predates the method; production always has it.
    if (typeof this.render.setTorchLit === 'function') {
      this.render.setTorchLit(this.flashlightOn && !this.dead);
    }
    const light = this.render.flashlight;
    light.visible = this.flashlightOn && !this.dead;
    // The beam dims and narrows as the battery drains.
    const t = this.battery / this.batteryCapacity;
    light.intensity = CONFIG.flashlight.intensity * (0.35 + 0.65 * t);
    const spill = this.render.torchSpill;
    spill.visible = light.visible;
    spill.intensity = CONFIG.flashlight.spillIntensity * (0.35 + 0.65 * t);
    this.render.torchBeam.visible = light.visible;
    light.angle = THREE.MathUtils.degToRad(
      CONFIG.flashlight.angleDeg * (0.72 + 0.28 * t),
    );
  }

  toggleFlashlight(): void {
    if (this.battery > 0) this.flashlightOn = !this.flashlightOn;
  }

  takeSanityPill(): boolean {
    if (this.sanity > CONFIG.sanity.max - 20) return false;
    this.sanity = Math.min(CONFIG.sanity.max, this.sanity + 35);
    return true;
  }

  frame(): PlayerFrame {
    const pos = this.body.translation();
    return {
      pos: { x: pos.x, y: pos.y, z: pos.z },
      yaw: this.yaw,
      pitch: this.pitch,
      crouch: this.crouch,
      sprint: this.sprint,
      sanity: this.sanity,
      stamina: this.stamina,
      flashlightOn: this.flashlightOn,
    };
  }

  /** Current ground speed in m/s. */
  get speed(): number {
    return this.speedValue;
  }

  get position(): { x: number; y: number; z: number } {
    const t = this.body.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  dispose(): void {
    this.physics.world.removeRigidBody(this.body);
  }
}

/** Tiny helper so sway has something to chase. */
function lookSwayOf(yaw: number): number {
  return Math.sin(yaw * 0.5) * 0.0018;
}
