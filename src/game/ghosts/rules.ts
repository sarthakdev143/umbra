/**
 * The rules that make each ghost play differently.
 *
 * The roster describes how every ghost behaves. These are the parts of that
 * description the behaviour engine can act on: how the ghost notices an
 * investigator, how fast it hunts, and what the tools do to it. A ghost with
 * no entry plays by the general rules: it sees, it hunts when the team breaks,
 * and the tools work on it.
 *
 * Every number here comes from the ghost's own description in the roster, or
 * from the shared number its description points at.
 */

import type { GhostId, PlayerState } from '../../core/types';

/** How a ghost notices the investigators. */
export type Sense = 'sight' | 'sound' | 'always';

/** How a ghost's hunt speed is worked out. */
export type HuntSpeed = 'general' | 'fixed' | 'split' | 'sanity';

export interface GhostRule {
  /** How the ghost notices an investigator. */
  sense?: Sense;
  /** The ranges it notices a player at, by how loudly the player moves. */
  senseRange?: { moving: number; walking: number; crouching: number };
  /** How far away it will start to follow an investigator. */
  stalkRange?: number;
  /** How the hunt speed is worked out. */
  huntSpeed?: HuntSpeed;
  /** The speed it keeps, for a ghost that always hunts at the same pace. */
  huntSpeedValue?: number;
  /** The speed it keeps while it is far from its victim. */
  farSpeed?: number;
  /** The speed it keeps while it is close to its victim. */
  nearSpeed?: number;
  /** The distance at which the far and near speeds swap over. */
  closeRange?: number;
  /** A lit flame within this many metres stops it from hunting. */
  blockedByFlame?: number;
  /** It will not hunt while an investigator shares its room. */
  cannotHuntSameRoom?: boolean;
  /** How long a smudge holds it, relative to the other ghosts. */
  smudgeResist?: number;
  /**
   * The reach of a crucifix against it, relative to the placement indicator.
   * The Demon is described as having a crucifix range 50 percent larger.
   */
  crucifixRadiusFactor?: number;
  /** It walks over salt without disturbing it. */
  saltImmune?: boolean;
  /** The sanity it hunts at when the room is lit. */
  huntThresholdInLight?: number;
  /** It hunts at any sanity once this many investigators have died. */
  huntsAtAnySanityAfterDeaths?: number;
  /** It only ever kills the investigator it has chosen. */
  onlyTargetsOne?: boolean;
  /**
   * The two paces the ghost keeps, and how it swaps between them.
   *
   * Some ghosts alternate between a calm state and an aggressive one: a
   * different speed, and a different sanity at which they hunt.
   */
  states?: {
    calm: { speed: number; threshold: number };
    aggressive: { speed: number; threshold: number };
  };
  /** How long it stays in one state, in seconds. */
  stateSeconds?: number;
  /**
   * The hunt threshold drops by this much while the team is using its tools.
   *
   * Some ghosts are angered by a crucifix, incense or salt.
   */
  enragedByTools?: number;
  /** It can only be seen through a camera. */
  cameraOnly?: boolean;
  /** Its hunt speed is multiplied while an investigator can see it. */
  speedWithLineOfSight?: number;
  /**
   * It throws objects through every hunt instead of now and then.
   *
   * Only the Poltergeist is described as always throwing.
   */
  alwaysThrows?: boolean;
  /** How many objects it throws at once. */
  throwCount?: number;
  /** Every throw it makes drains the sanity of its victim. */
  throwDrainsSanity?: boolean;
  /** How far away the ghost can be heard, in metres. */
  voiceRange?: number;
}

/**
 * The rules, keyed by ghost id. A ghost that is not listed plays by the
 * general rules.
 */
export const GHOST_RULES: Readonly<Record<string, GhostRule>> = {
  // Accelerates faster with line of sight than any other ghost.
  aswang: { speedWithLineOfSight: 1.55 },
  // Focuses on one chosen player and will not kill anyone else.
  banshee: { onlyTargetsOne: true },
  // A fixed 2.25 m/s while a player is moving, 1.2 m/s while they stand still.
  dayan: { huntSpeed: 'fixed', huntSpeedValue: 2.25, nearSpeed: 1.2 },
  // Incense holds it off for a shorter time, and a crucifix covers more.
  demon: { smudgeResist: 0.55, crucifixRadiusFactor: 1.5 },
  // Always knows where the player is, and crosses the map at 3 m/s until it is
  // right on top of its victim.
  deogen: {
    sense: 'always',
    stalkRange: 40,
    huntSpeed: 'split',
    farSpeed: 3,
    nearSpeed: 0.4,
    closeRange: 2.42,
  },
  // Walks over salt without disturbing it, and is angered by the team's tools.
  gallu: { saltImmune: true, enragedByTools: 0.15 },
  // Its silhouette can only be seen through a Video Camera.
  goryo: { cameraOnly: true },
  // Moves faster the colder the room is.
  hantu: { huntSpeed: 'fixed', huntSpeedValue: 2.7 },
  // A fixed 2.5 m/s whenever it can see a player.
  jinn: { huntSpeed: 'fixed', huntSpeedValue: 2.5 },
  // Hunts by sound: it hears a sprinting player from 30 m and a crouching one
  // from 10 m.
  kormos: {
    sense: 'sound',
    senseRange: { moving: 30, walking: 15, crouching: 10 },
    stalkRange: 30,
  },
  // Hunts at 60 percent sanity in the dark and 40 percent in the light.
  mare: { huntThresholdInLight: 0.4 },
  // Hunts faster the lower the team's sanity is, and incense blinds it for
  // half as long again.
  moroi: { huntSpeed: 'sanity', smudgeResist: 1.5 },
  // Its footsteps and vocalisations are only audible within 12 m instead of
  // the usual 20 m.
  myling: { voiceRange: 12 },
  // Alternates between a calm state (1.445 m/s, hunts at 10 percent sanity) and
  // an aggressive one (1.955 m/s, hunts at 65 percent sanity).
  obambo: {
    states: {
      calm: { speed: 1.445, threshold: 0.1 },
      aggressive: { speed: 1.955, threshold: 0.65 },
    },
    stateSeconds: 25,
  },
  // A lit flame within 4 m blocks its hunt like a crucifix.
  onryo: { blockedByFlame: 4 },
  // Throws several objects at once, and every throw drains sanity. It is
  // the only ghost that always throws during a hunt.
  poltergeist: { alwaysThrows: true, throwCount: 3, throwDrainsSanity: true },
  // Moves at 1 m/s until it notices a player, then at 2.5.
  raiju: { huntSpeed: 'split', farSpeed: 1, nearSpeed: 2.5, closeRange: 8 },
  // Moves at 1 m/s while it has not detected a player and at 3 m/s the moment
  // it does, then decelerates back down.
  revenant: { huntSpeed: 'split', farSpeed: 1, nearSpeed: 3, closeRange: 3 },
  // Cannot hunt while an investigator is in the same room.
  shade: { cannotHuntSameRoom: true },
  // Incense stops it hunting for longer than for any other ghost.
  spirit: { smudgeResist: 3 },
  // Alternates between a calm and an aggressive state.
  thaye: {
    states: {
      calm: { speed: 1.445, threshold: 0.1 },
      aggressive: { speed: 1.955, threshold: 0.65 },
    },
    stateSeconds: 25,
  },
  // Two spirits that alternate their attacks: the slow one keeps the
  // ghost's own 1.7 m/s and the fast one keeps the shared 3.15 m/s hunt
  // speed.
  the_twins: {
    states: {
      calm: { speed: 1.7, threshold: 0.5 },
      aggressive: { speed: 3.15, threshold: 0.5 },
    },
    stateSeconds: 25,
  },
  // It never steps in salt.
  wraith: { saltImmune: true },
  // A lit flame within 4 m blocks its hunt, and it hunts at any sanity after
  // the third flame.
  yokai: { blockedByFlame: 4, huntsAtAnySanityAfterDeaths: 3 },
};

/** The rules for one ghost, or an empty set when it plays by the general rules. */
export function ruleFor(id: GhostId | string): GhostRule {
  return GHOST_RULES[id] ?? {};
}

/**
 * The distance at which a ghost notices a player.
 *
 * A ghost that hunts by sound hears a sprinting player much further away than
 * a crouching one; one that always knows where the player is notices them at
 * any distance.
 */
export function senseRangeFor(rule: GhostRule, player: PlayerState): number {
  if (rule.sense === 'always') return Infinity;
  if (!rule.senseRange) return Infinity;
  if (player.sprint) return rule.senseRange.moving;
  if (player.crouch) return rule.senseRange.crouching;
  return rule.senseRange.walking;
}
