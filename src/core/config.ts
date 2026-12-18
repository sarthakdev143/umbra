/** Central tunables. Everything gameplay-facing that might need balancing lives here. */

export const CONFIG = {
  world: {
    gravity: -9.81,
    playerRadius: 0.32,
    playerHeight: 1.7,
    playerCrouchHeight: 1.05,
    /**
     * How far below the crown of the head the eye sits, in metres.
     *
     * The eye was level with the top of the head, which put the camera at
     * 1.86 m in a room with a 2.8 m ceiling: the ceiling filled the top of
     * the screen and the floor never appeared. Just under the crown puts it
     * at 1.66 m, where a person actually looks from.
     */
    eyeOffset: -0.04,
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
    intensity: 10,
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
     * Light falloff.
     *
     * A slow falloff lights the wall in front of the investigator almost as
     * brightly as the room, so the opening frame was a white plaster surface.
     * Between 1 and 2 the beam still reaches across a room but the near wall
     * keeps its texture, which is what makes the torch read as a torch.
     */
    decay: 1.5,
  },
  economy: {
    // Mirrored by BASE_REWARD in src/game/rules/reward.ts, which is the
    // source of truth: the rules layer does not import this file, so the two
    // have to be kept in step by hand.
    baseReward: 240,
    // The reward multipliers live in the tier table now
    // (src/game/rules/difficulty.ts). One table owns the tiers: a second copy
    // of the numbers is a second thing to forget to change.
    fullLoadoutCost: 350,
  },
} as const;

export type Config = typeof CONFIG;
