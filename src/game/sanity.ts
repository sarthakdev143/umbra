/**
 * How sanity moves.
 *
 * One rule, shared by the player and the AI investigators, so the two can
 * never drift apart. That matters more than it looks: the ghost starts a hunt
 * when the AVERAGE sanity of the living team falls below its threshold, so a
 * bot that recovered faster than the player would hold the team average up
 * and the ghost would never hunt at all.
 *
 * The rule:
 *
 *   - You always get a little of your own nerve back (regenRate).
 *   - The dark takes the rest (decayInDark), and your own torch takes more
 *     (flashlightDrain): the torch shows you the room, and the room takes
 *     something back.
 *   - Light on the walls pays some of it back (recoverNearLight), so a lit
 *     room is somewhere you can breathe.
 *
 * In numbers, per second, with the light level as a 0..1 fraction of what
 * reaches the investigator:
 *
 *   dark, torch on     +0.40 -0.90            = -0.50
 *   dark, torch off    +0.40 -0.55            = -0.15
 *   under a lamp       +0.40 -0.90 +2.20*0.65 = +0.93
 *
 * So the torch is worth its price, the dark is worse, and a pool of lamplight
 * is the only place the night gives anything back.
 *
 * WHERE THE TIER FITS
 * This is the investigator's own rule, and it is the same on every tier: the
 * dark and the torch cost the same everywhere. The tier's drain rate belongs
 * to the ghost, and it is applied where the ghost bleeds the team
 * (src/game/ghosts/behaviours.ts). Keeping the two apart is what stops the
 * tier's number from being counted twice, which would make a harder night
 * twice as hard as it says it is.
 */

import { CONFIG } from '../core/config';

/** What the rule needs to know about one investigator. */
export interface SanityInputs {
  /** How much of the level's light reaches this investigator, 0..1. */
  lightLevel: number;
  /** Whether the investigator is holding a lit torch. */
  torchOn: boolean;
}

/** A light in the world that can reach a point. */
export interface LightSource {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly intensity: number;
  /**
   * The reach in metres. Zero means the light covers the whole building
   * (the moon), which is not a pool anyone can stand in, so it is ignored.
   */
  readonly distance: number;
}

/**
 * The intensity that counts as a full pool of light. The ceiling lamps are
 * 2.6, so standing under one is a little under two thirds of a full room.
 */
const LIGHT_REFERENCE = 3;

/** The rate sanity moves, in points per second. */
export function sanityRatePerSecond(inputs: SanityInputs): number {
  const lit = Math.max(0, Math.min(1, inputs.lightLevel));
  const drain = inputs.torchOn
    ? CONFIG.sanity.flashlightDrain
    : CONFIG.sanity.decayInDark;
  return CONFIG.sanity.regenRate - drain + CONFIG.sanity.recoverNearLight * lit;
}

/**
 * How much of the level's light reaches a point, as a 0..1 fraction.
 *
 * Each light falls off with the square of the distance inside its reach, so
 * a lamp is a pool you can stand in rather than a switch that lights a room.
 */
export function lightLevelAt(
  lights: readonly LightSource[],
  pos: { x: number; y: number; z: number },
): number {
  let level = 0;
  for (const light of lights) {
    if (light.intensity <= 0) continue;
    const reach = light.distance;
    // The moon and anything else that covers the whole building is not a
    // pool; it is the shape of the room, and it is in the render already.
    if (reach <= 0) continue;
    const dx = light.pos.x - pos.x;
    const dz = light.pos.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= reach) continue;
    const falloff = 1 - d / reach;
    level += (light.intensity / LIGHT_REFERENCE) * falloff * falloff;
  }
  return Math.max(0, Math.min(1, level));
}
