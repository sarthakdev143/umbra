/** Central tunables. Everything gameplay-facing that might need balancing lives here. */

export const CONFIG = {
  world: {
    gravity: -9.81,
    playerRadius: 0.32,
    playerHeight: 1.7,
    playerCrouchHeight: 1.05,
    eyeOffset: 0.16,
    walkSpeed: 2.6,
    sprintSpeed: 4.6,
    crouchSpeed: 1.35,
    accel: 28,
    airAccel: 4,
    jumpSpeed: 4.2,
    maxStepHeight: 0.42,
    maxSlopeDeg: 52,
    interactionRange: 2.4,
  },
  sanity: {
    max: 100,
    decayInDark: 0.55,
    decayNearGhost: 1.4,
    recoverNearLight: 2.2,
    flashlightDrain: 0.9,
    blindnessThreshold: 30,
    hallucinationThreshold: 20,
    blackoutThreshold: 12,
    regenRate: 0.4,
  },
  stamina: {
    max: 100,
    sprintDrain: 14,
    regen: 9,
    regenDelay: 1.1,
  },
  net: {
    snapshotHz: 15,
    inputHz: 30,
    interpDelayMs: 100,
    heartbeatMs: 1000,
    peerTimeoutMs: 8000,
    p2pFallbackAfterMs: 8000,
  },
  ghost: {
    baseSpeed: 1.35,
    huntSpeed: 3.15,
    baseAggression: 0.45,
    sanityDrainPerSec: 0.8,
    killRange: 1.15,
    throwCooldownSec: 22,
    flickerCooldownSec: 30,
  },
  flashlight: {
    batteryMax: 100,
    drainPerSec: 1.0,
    /**
     * Candela. three.js uses physical light units, so this reads much dimmer than
     * the number would suggest. It has to be bright enough to read a room several
     * metres away without turning a wall at arm's length into a white disc.
     */
    intensity: 8,
    /**
     * The spill around the investigator, so the near field is never pitch black.
     * Short range and quick falloff: it reads as the torch in their hand.
     */
    spillIntensity: 1.1,
    spillDistance: 5,
    distance: 28,
    /**
     * The width of the beam. A narrow cone shows less of the room and is
     * harder to read, so it is wide enough to light a doorway and the wall
     * around it.
     */
    angleDeg: 44,
    penumbra: 0.55,
    /**
     * Light falloff. A physically exact decay of 2 turns the near field into a flat
     * white disc; games use a gentler falloff so the beam reads as a beam.
     */
    decay: 0.7,
  },
  economy: {
    baseReward: 120,
    difficultyMultiplier: { easy: 0.7, medium: 1, insane: 1.6, challenge: 2.1 },
    fullLoadoutCost: 350,
  },
} as const;

export type Config = typeof CONFIG;
