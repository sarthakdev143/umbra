/**
 * How the ghost is seen.
 *
 * The real game does not draw the ghost all the time. It is invisible while
 * it walks the building, and it manifests - it becomes solid and present -
 * when it hunts and when it performs a ghost event. The one thing that can
 * find it while it walks is the D.O.T.S. projector, which shows its
 * silhouette in the beam, and the Goryo's silhouette is only ever found
 * through a Video Camera.
 *
 * Being held still does not un-manifest a ghost.
 *
 * The beam holds a ghost that cannot move in light and the smoke blinds
 * one, and while it is held the engine keeps it in the mode it was in: a
 * pinned hunter keeps hunting, it just cannot close the distance. The hold
 * is a change of speed and not a change of state, so the ghost under it has
 * the body it had. Without this a ghost with no D.O.T.S. silhouette - the
 * Onryo - went from a hunter on the screen to nothing at all the moment
 * the beam touched it, and a player could be killed by a ghost that was
 * not on the screen.
 *
 * This module is that rule, written once and used by the ghost controller and
 * by the inspector. It answers one question: how strongly is the ghost
 * resolved right now, on a scale from 0 (nothing there) to 1 (standing in
 * front of you in full)?
 *
 * Why a scale and not a flag
 * --------------------------
 * A flag makes the ghost pop. The torch beam has an edge, and a ghost on that
 * edge is half lit and half not, so a flag over it chatters: on, off, on, off,
 * several times a second, and the ghost strobes. A scale gives the picture
 * something to fade between, and the fade is continuous, so the ghost
 * resolves as the beam catches it and dissolves again when it leaves.
 *
 * The controller still publishes a flag, because that is what the snapshot
 * carries, and the flag is taken from the scale with a gap between the two
 * thresholds. That gap is the hysteresis: the ghost stays visible until it
 * is clearly gone, so a ghost standing on the rim of the beam does not
 * strobe.
 */

import { CONFIG } from '../../core/config';
import type { GhostMode, PlayerState, Vec3 } from '../../core/types';
import type { GhostRule } from './rules.js';

/** Close enough to spot the ghost out of the corner of your eye, in metres. */
export const NEAR_SIGHT = 4;

/**
 * The scale above which the ghost counts as seen, and the scale below which
 * it counts as gone.
 *
 * The two are not the same on purpose: the flag only falls when the ghost is
 * clearly not there, so a ghost on the rim of the beam does not strobe.
 */
export const VISIBLE_ON = 0.32;
export const VISIBLE_OFF = 0.18;

/** How strongly a ghost in a lamp's reach is resolved. */
const AREA_LIT = 0.45;

/** How strongly the camera alone resolves a ghost that has no silhouette. */
const CAMERA_ONLY = 1;

/** Smoothstep: a continuous 0..1 with no kink at either end. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * How well the investigator's torch is on the ghost, 0..1.
 *
 * The beam is a cone, so the ghost is not lit or unlit: it is more or less
 * lit, and the difference between the two is the whole of the fade. Dead
 * ahead the ghost is fully caught; on the rim of the beam it is barely
 * touched at all, and outside the rim the beam does not reach it.
 */
export function beamStrength(player: PlayerState, ghostPos: Vec3): number {
  const dx = ghostPos.x - player.pos.x;
  const dz = ghostPos.z - player.pos.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return 1;
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const cos = (fx * dx + fz * dz) / len;
  const edge = Math.cos((CONFIG.flashlight.angleDeg * Math.PI) / 180);
  if (cos <= edge) return 0;
  return smoothstep(0, 1, (cos - edge) / (1 - edge));
}

/** What the visibility rule needs to know about the world right now. */
export interface VisibilityInput {
  /** What the ghost is doing. */
  mode: GhostMode;
  /**
   * What the ghost was doing before it was held still, or null when it is
   * not held.
   *
   * A ghost that the beam holds is not a different ghost: it keeps the hunt
   * it was in, and the engine keeps ticking that hunt while the ghost is
   * pinned. The mode underneath the hold is therefore the one that says
   * whether the ghost has a body.
   */
  heldMode?: GhostMode | null;
  /** How well the torch is on the ghost, 0..1. */
  beam: number;
  /** How far the player the view follows is from the ghost. */
  distance: number;
  /** True when the ghost stands inside the reach of a light. */
  areaLit: boolean;
  /** True when a player holding a camera can see the ghost. */
  camera: boolean;
  /** True when the ghost has just been filmed and is gone. */
  vanished: boolean;
  /** True when this ghost has the D.O.T.S. evidence, so it has a silhouette. */
  hasSilhouette: boolean;
  /** The rules of this ghost. */
  rule: GhostRule;
}

/**
 * How strongly the ghost is resolved right now, 0..1.
 *
 * The order of the rules is the order the real game uses:
 *
 *  1. A ghost that has just been filmed is gone. There is nothing there.
 *  2. A hunting ghost and a ghost that is performing an event manifest.
 *     A ghost that is held still is the ghost it was, so a pinned hunter
 *     manifests too.
 *  3. A ghost that only ever has a silhouette is found by the camera, and by
 *     nothing else.
 *  4. A ghost that walks the building is invisible unless it has a
 *     silhouette and the beam finds it.
 */
export function resolveVisibility(input: VisibilityInput): number {
  const { rule } = input;
  if (input.vanished) return 0;

  // A ghost that is held still is still the ghost it was: the beam holds
  // it, it does not un-manifest it. The mode underneath the hold is the one
  // that says whether it has a body.
  const mode = input.heldMode ?? input.mode;

  const manifesting = mode === 'hunt' || mode === 'event';
  if (manifesting) {
    // A ghost that manifests is solid. The ones that are hard to see even
    // then scale it down: the Phantom stays a shape rather than a body.
    if (mode === 'hunt' && rule.visibleWhileHunting !== undefined) {
      return rule.visibleWhileHunting;
    }
    return 1;
  }

  if (rule.cameraOnly) {
    // The Goryo's silhouette is only ever found through a Video Camera.
    return input.camera ? CAMERA_ONLY : 0;
  }

  // A ghost that walks the building has no body. The beam finds it only if it
  // has the D.O.T.S. silhouette at all.
  if (!input.hasSilhouette) return 0;

  let resolved = input.beam;
  // Standing in a lamp's reach gives it away even without the beam.
  if (input.areaLit) resolved = Math.max(resolved, AREA_LIT);

  // Some ghosts can barely be seen at close range: the shape is there, but it
  // does not resolve until the beam has it at arm's length.
  const near = rule.visibleAtCloseRange;
  if (near !== undefined) {
    const closeness = smoothstep(0, NEAR_SIGHT, input.distance);
    resolved *= near + (1 - near) * closeness;
  }

  return Math.min(1, resolved);
}

/**
 * The flag the snapshot carries, taken from the scale with a gap between the
 * two thresholds.
 *
 * The argument is what the ghost was last frame. The ghost only falls out of
 * sight when it is clearly gone, so a ghost standing on the rim of the beam
 * does not strobe.
 */
export function visibleFlag(resolved: number, wasVisible: boolean): boolean {
  if (wasVisible) return resolved > VISIBLE_OFF;
  return resolved > VISIBLE_ON;
}
