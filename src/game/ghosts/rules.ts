/**
 * The rules that make each ghost play differently.
 *
 * The roster describes how every ghost behaves. These are the parts of that
 * description the behaviour engine can act on: how the ghost notices an
 * investigator, how fast it hunts, what the tools do to it, and what the
 * investigators get to see of it. A ghost with no entry plays by the general
 * rules: it sees, it hunts when the team breaks, and the tools work on it.
 *
 * Every number here comes from the ghost's own description in the roster, or
 * from the shared number its description points at.
 *
 * The rule table is the contract between the journal and the game. A promise
 * that is written in a description but has no key here is a promise nobody
 * keeps, so every key in this table is read by the engine and every key is
 * checked by tools/inspect-ghosts.ts.
 */

import type { GhostId, PlayerState } from '../../core/types';

/** How a ghost notices the investigators. */
export type Sense = 'sight' | 'sound' | 'always';

/**
 * How a ghost's hunt speed is worked out.
 *
 *  general - the shared hunt speed, scaled by the ghost's own numbers
 *  fixed   - one pace, unless the ghost's own rule says otherwise
 *  split   - two paces, swapped at a distance from the victim
 *  sanity  - faster the more broken the team is
 *  target  - two paces, swapped on whether the ghost has found somebody
 */
export type HuntSpeed = 'general' | 'fixed' | 'split' | 'sanity' | 'target';

export interface GhostRule {
  /** How the ghost notices the investigators. */
  sense?: Sense;
  /** The ranges it notices a player at, by how loudly the player moves. */
  senseRange?: { moving: number; walking: number; crouching: number };
  /** How far away it will start to follow an investigator. */
  stalkRange?: number;
  /** How the hunt speed is worked out. */
  huntSpeed?: HuntSpeed;
  /**
   * What has to be true for a fixed speed to apply.
   *
   *  always          - it keeps that speed, whatever the room looks like
   *  targetStill    - it drops to the near speed while its victim stands
   *                   still, and only while that victim is within closeRange
   *  seesFar        - it keeps that speed only while it can see somebody from
   *                   further than closeRange, and only while the power is on
   *  nearElectronics - it keeps that speed only while there is live equipment
   *                   within closeRange
   */
  fixedSpeedCondition?: 'always' | 'targetStill' | 'seesFar' | 'nearElectronics';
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
  /**
   * The sanity it hunts at while somebody is talking in its room.
   *
   * The Yokai hears a room that is being talked in and comes for it. The
   * number is the threshold it hunts at while the talking lasts; when the
   * room falls silent it goes back to the threshold on its card.
   */
  huntThresholdWhileTalking?: number;
  /**
   * It hunts at any sanity once it has put out this many flames.
   *
   * The Onryo keeps a count of the flames it has blown out, and every third
   * one lets it come for the team whatever their nerve is doing (S18). It is
   * the flames the ghost itself puts out that count, not the deaths: the
   * deaths only make it blow the flames out more often.
   */
  huntsAtAnySanityAfterFlames?: number;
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
   * The ghost ages over the contract: it is fast and loud at the start and
   * slow and quiet once it has aged.
   *
   * This is not the two-state swap the other ghosts use. The numbers fall a
   * step at a time, and the ghost keeps the speed and the threshold of its
   * age until the next step takes it further down.
   */
  ageing?: {
    /** The speed it keeps when the contract starts. */
    startSpeed: number;
    /** How much speed it loses per age step. */
    speedStep: number;
    /** The speed it settles at once it has aged as far as it can. */
    minSpeed: number;
    /** The sanity it hunts at when the contract starts. */
    startThreshold: number;
    /** How much of that sanity it loses per age step. */
    thresholdStep: number;
    /** The sanity it settles at once it has aged as far as it can. */
    minThreshold: number;
    /** How long one age step lasts, in seconds. */
    stepSeconds: number;
  };
  /**
   * How long the ghost stays invisible after it has been filmed, in seconds.
   *
   * The Phantom disappears when it is photographed or filmed, and the real
   * game gives that to no other ghost.
   */
  vanishesWhenFilmed?: number;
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
  /**
   * How much sanity it takes out of a player in one go, in points.
   *
   * The Jinn occasionally takes a quarter of a player's nerve in a single
   * touch rather than bleeding it away second by second.
   */
  drainsSanityHit?: number;
  /**
   * How much harder it drains a player it touches during a ghost event.
   *
   * The Oni drains double sanity when it touches a player during a ghost
   * event.
   */
  sightDrainFactor?: number;
  /** It teleports to a random investigator instead of to a random spot. */
  teleportsToPlayer?: boolean;

  /* ---------------------------------------------------------------------
   * The promises the roster made that had nowhere to live until now.
   * ------------------------------------------------------------------ */

  /**
   * Its line-of-sight speed ramps up to this many m/s over this many seconds.
   *
   * The Aswang accelerates faster with line of sight than any other ghost:
   * it takes it 8.7 seconds of being watched to reach its top speed, where
   * the general ghost is at its top the moment it is seen. The ramp replaces
   * the general instant boost for the ghost that has one.
   */
  speedRamp?: { topSpeed: number; seconds: number };
  /**
   * It may start a hunt at any sanity, this rarely.
   *
   * The Demon is described as being able to "rarely start a hunt at any
   * sanity at all". The chance is rolled once the ghost's patience has run
   * out, never every frame: a ghost that rolled the dice sixty times a
   * second would hunt at any sanity all the time.
   */
  huntsAtAnySanityChance?: number;
  /** The sanity it hunts at while an investigator is sprinting near it. */
  huntThresholdWhileSprinting?: number;
  /** The sanity it hunts at while the team has its equipment out. */
  huntThresholdWithEquipment?: number;
  /**
   * The breather it takes between two hunts, as a fraction of the usual one.
   * Zero means no grace period at all: the Aswang comes again the moment it
   * is done.
   */
  huntCooldownFactor?: number;
  /**
   * How long its hunts last, as a fraction of the usual one, per state.
   *
   * The Obambo's hunts started while it is aggressive are short ones.
   */
  huntLengthFactor?: { calm: number; aggressive: number };
  /**
   * Its speed by the temperature of the room it is standing in.
   *
   * The Hantu moves faster the colder the room is, from a warm room's crawl
   * to a sprint below freezing. The temperature is the room's own; the
   * ghost layer reads it from the room archetype or from the host.
   */
  speedByTemperature?: {
    /** The temperature of a warm room, in degrees Celsius. */
    warmC: number;
    /** The speed it keeps in a warm room, in m/s. */
    warmSpeed: number;
    /** The temperature below which it is at its fastest, in degrees Celsius. */
    coldC: number;
    /** The speed it keeps at or below that temperature, in m/s. */
    coldSpeed: number;
  };
  /**
   * It slows by this much for every unique prop the investigators have moved.
   *
   * The Deildegast starts very fast and loses a tenth of a metre a second
   * for every piece of the building the team has shifted.
   */
  slowsByPropsMoved?: number;
  /**
   * It works the world over this many times more often than the base game.
   *
   * The Banshee sings more often than the other ghosts; the Mare breaks the
   * bulbs more often than the other ghosts.
   */
  eventFrequencyFactor?: number;
  /**
   * It sings, and it sings more often than the other ghosts.
   *
   * The singing is an event of its own, so the investigators can tell which
   * ghost is in the building by the sound of it.
   */
  singsOften?: boolean;
  /** The events it never performs, by name. */
  neverEvents?: readonly string[];
  /** It never lights a fire or a lamp. */
  neverTurnsLightsOn?: boolean;
  /** It never puts a light out. */
  neverTurnsLightsOff?: boolean;
  /** It makes no footsteps at all: it cannot be tracked by ear. */
  silentFootsteps?: boolean;
  /**
   * How strongly it can be seen at close range, 0..1.
   *
   * The Deogen can barely be seen up close: the shape is there, but it does
   * not resolve until the torch finds it.
   */
  visibleAtCloseRange?: number;
  /** How strongly it can be seen while it hunts, 0..1. */
  visibleWhileHunting?: number;
  /**
   * It stays gone for this many seconds at a time while it hunts, and comes
   * back after this many seconds of being gone.
   *
   * The Phantom is invisible for long stretches even in a hunt.
   */
  huntVanishSeconds?: number;
  huntVanishPeriod?: number;
  /**
   * Looking at it while it manifests bleeds this much sanity a second.
   *
   * The Phantom punishes anybody who looks at it while it is manifesting.
   */
  drainsOnSight?: number;
  /** It walks to a random investigator every now and then. */
  walksToRandomPlayer?: boolean;
  /** It slams doors on the investigators. */
  slamsDoors?: boolean;
  /** The investigator who asks it a question is cursed for this long. */
  curseSeconds?: number;
  /** How much faster a cursed investigator loses their nerve. */
  curseDrainFactor?: number;
  /** It blinks into another shape for this long while it hunts. */
  modelBlinkSeconds?: number;
  /** It shows ghost orbs that are not really there. */
  fakeGhostOrbs?: boolean;
  /** It copies another ghost's rules, changing every so often. */
  copiesGhosts?: { minSeconds: number; maxSeconds: number };
  /** It keeps to the room it likes and rarely roams. */
  staysNearFavouriteRoom?: boolean;
  /**
   * How often it makes a paranormal sound, in seconds.
   *
   * The Myling makes one between 64 and 127 seconds, where the other ghosts
   * wait between 80 and 127.
   */
  paranormalInterval?: { min: number; max: number };
  /**
   * It answers the spirit box with heavy breathing, this often, this close.
   *
   * The Deogen only answers from within a metre, and then only a third of
   * the time.
   */
  spiritBreath?: { chance: number; range: number };
  /**
   * How its fingerprints behave.
   *
   * The Obake wipes the prints that are already there, sometimes leaves none
   * at all, and sometimes leaves a pattern of its own.
   */
  fingerprints?: { range: number; eraseSeconds: number; unique: boolean };
  /** It is more active the closer the investigators are. */
  moreActiveNearPlayers?: boolean;
  /**
   * It rages while the team uses its tools and calms down after a hunt.
   *
   * While it is raged the Gallu walks over salt without disturbing it.
   */
  ragesWithTools?: { saltImmune: boolean };
  /** It only shows its silhouette when nobody is in its room. */
  dotsOnlyWhenRoomEmpty?: boolean;
  /**
   * How far it can notice anybody while it is hunting, in metres.
   *
   * The Yokai can only hear voices and electronics within a short radius
   * once the hunt has started.
   */
  huntSenseRange?: number;
}

/**
 * The rules, keyed by ghost id. A ghost that is not listed plays by the
 * general rules.
 */
export const GHOST_RULES: Readonly<Record<string, GhostRule>> = {
  // Accelerates faster with line of sight than any other ghost: 8.7 seconds
  // of being watched to reach its top speed. It hunts with no grace period.
  aswang: {
    speedRamp: { topSpeed: 2.53, seconds: 8.7 },
    huntCooldownFactor: 0,
  },
  // Focuses on one chosen player and will not kill anyone else. It sings
  // more often than the other ghosts.
  banshee: { onlyTargetsOne: true, eventFrequencyFactor: 2, singsOften: true },
  // A fixed 2.25 m/s while a player is moving, 1.2 m/s while they stand
  // still - and only while that player is within ten metres.
  dayan: {
    huntSpeed: 'fixed',
    huntSpeedValue: 2.25,
    nearSpeed: 1.2,
    closeRange: 10,
    fixedSpeedCondition: 'targetStill',
  },
  // It starts very fast and slows by a tenth for every prop the team moves.
  deildegast: {
    slowsByPropsMoved: 0.1,
  },
  // Incense holds it off for a shorter time, and a crucifix covers more. It
  // rarely starts a hunt at any sanity at all, and it takes a short breather.
  demon: {
    smudgeResist: 0.55,
    crucifixRadiusFactor: 1.5,
    huntsAtAnySanityChance: 0.15,
    huntCooldownFactor: 0.4,
  },
  // Always knows where the player is, and crosses the map at 3 m/s until it is
  // right on top of its victim. It can barely be seen at close range.
  deogen: {
    sense: 'always',
    stalkRange: 40,
    huntSpeed: 'split',
    farSpeed: 3,
    nearSpeed: 0.4,
    closeRange: 2.42,
    visibleAtCloseRange: 0.18,
    spiritBreath: { chance: 0.33, range: 1 },
  },
  // Rages when the team uses its tools and calms down after a hunt. While it
  // is raged it walks over salt without disturbing it.
  gallu: {
    enragedByTools: 0.15,
    ragesWithTools: { saltImmune: true },
  },
  // Its silhouette can only be seen through a Video Camera, and it only shows
  // itself when nobody is in its room. It stays near the room it likes.
  goryo: {
    cameraOnly: true,
    dotsOnlyWhenRoomEmpty: true,
    staysNearFavouriteRoom: true,
  },
  // Moves faster the colder the room is, and never lights a fire.
  hantu: {
    huntSpeed: 'fixed',
    huntSpeedValue: 2.7,
    speedByTemperature: { warmC: 24, warmSpeed: 1.4, coldC: 0, coldSpeed: 2.7 },
    neverTurnsLightsOn: true,
  },
  // A fixed 2.5 m/s whenever it can see a player from further than three
  // metres, and it takes a quarter of a player's nerve in one go.
  jinn: {
    huntSpeed: 'fixed',
    huntSpeedValue: 2.5,
    closeRange: 3,
    fixedSpeedCondition: 'seesFar',
    drainsSanityHit: 25,
  },
  // Hunts by sound: it hears a sprinting player from 30 m and a crouching one
  // from 10 m, and it hunts at 70 percent while somebody is sprinting near.
  kormos: {
    sense: 'sound',
    senseRange: { moving: 30, walking: 15, crouching: 10 },
    stalkRange: 30,
    huntThresholdWhileSprinting: 0.7,
  },
  // Hunts at 60 percent sanity in the dark and 40 percent in the light. It
  // puts the lights out more often than the other ghosts and never lights
  // one.
  mare: {
    huntThresholdInLight: 0.4,
    eventFrequencyFactor: 1.8,
    neverTurnsLightsOn: true,
  },
  // Hunts faster the lower the team's sanity is, curses the investigator who
  // asks it a question, and incense blinds it for half as long again.
  moroi: {
    huntSpeed: 'sanity',
    smudgeResist: 1.5,
    curseSeconds: 20,
    curseDrainFactor: 2,
  },
  // Its footsteps and vocalisations are only audible within 12 m instead of
  // the usual 20 m, and it makes a paranormal sound more often than the rest.
  myling: { voiceRange: 12, paranormalInterval: { min: 64, max: 127 } },
  // Wipes the prints that are already there, sometimes leaves none at all,
  // and sometimes leaves a pattern of its own.
  obake: {
    fingerprints: { range: 1.6, eraseSeconds: 6, unique: true },
    modelBlinkSeconds: 0.6,
    huntVanishPeriod: 8,
  },
  // Alternates between a calm state (1.445 m/s, hunts at 10 percent sanity)
  // and an aggressive one (1.955 m/s, hunts at 65 percent sanity). A hunt
  // started while it is aggressive is a short one.
  obambo: {
    states: {
      calm: { speed: 1.445, threshold: 0.1 },
      aggressive: { speed: 1.955, threshold: 0.65 },
    },
    stateSeconds: 25,
    huntLengthFactor: { calm: 1, aggressive: 0.6 },
  },
  // More active the closer the investigators are, more visible while it
  // hunts, and it never performs the airball ghost event.
  oni: {
    moreActiveNearPlayers: true,
    visibleWhileHunting: 1,
    neverEvents: ['airball'],
    sightDrainFactor: 2,
  },
  // A lit flame within 4 m blocks its hunt like a crucifix, every third
  // flame it puts out lets it hunt at any sanity, and it never lights a fire
  // itself.
  onryo: {
    blockedByFlame: 4,
    huntsAtAnySanityAfterFlames: 3,
    neverTurnsLightsOn: true,
  },
  // Looking at it while it manifests bleeds the sanity of whoever looks, it
  // walks to a random investigator every now and then, and it stays invisible
  // for long stretches even while it hunts.
  phantom: {
    vanishesWhenFilmed: 5,
    drainsOnSight: 2.5,
    walksToRandomPlayer: true,
    visibleWhileHunting: 0.55,
    huntVanishSeconds: 3,
    huntVanishPeriod: 9,
  },
  // Throws several objects at once, and every throw drains sanity. It is
  // the only ghost that always throws during a hunt.
  poltergeist: { alwaysThrows: true, throwCount: 3, throwDrainsSanity: true },
  // A fixed 2.5 m/s near active electronics, a hunt at 65 percent while the
  // team has its equipment out, and it never puts the power off.
  raiju: {
    huntSpeed: 'fixed',
    huntSpeedValue: 2.5,
    closeRange: 10,
    fixedSpeedCondition: 'nearElectronics',
    huntThresholdWithEquipment: 0.65,
    neverTurnsLightsOff: true,
  },
  // Moves at 1 m/s while it has not detected a player and at 3 m/s the moment
  // it does, then decelerates back down.
  revenant: {
    huntSpeed: 'target',
    farSpeed: 1,
    nearSpeed: 3,
  },
  // Cannot hunt, work the world over or use the fuse box while an
  // investigator shares its room.
  shade: { cannotHuntSameRoom: true },
  // Incense stops it hunting for longer than for any other ghost: 180
  // seconds against a six second base.
  spirit: { smudgeResist: 30 },
  // Very active at the start of the contract and slow and quiet once it has
  // aged: 2.75 m/s falling to 1 m/s, and a hunt threshold that falls from
  // 75 percent to 15 percent.
  thaye: {
    ageing: {
      startSpeed: 2.75,
      speedStep: 0.175,
      minSpeed: 1,
      startThreshold: 0.75,
      thresholdStep: 0.06,
      minThreshold: 0.15,
      stepSeconds: 60,
    },
  },
  // Copies the abilities and traits of other ghosts, changing every 30
  // seconds to two minutes, and it always shows ghost orbs that are not
  // really there.
  the_mimic: {
    copiesGhosts: { minSeconds: 30, maxSeconds: 120 },
    fakeGhostOrbs: true,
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
  // It cannot be tracked by its footsteps, it teleports to a random
  // investigator, and it never steps in salt.
  wraith: {
    saltImmune: true,
    silentFootsteps: true,
    teleportsToPlayer: true,
  },
  // It comes for a team that talks in its room: the talking raises the
  // sanity it hunts at to 80 percent, and during a hunt it can only hear
  // voices and electronics within a short radius.
  yokai: {
    huntThresholdWhileTalking: 0.8,
    huntSenseRange: 8,
  },
  // It bleeds the sanity of the investigators nearby and it slams the doors
  // on them.
  yurei: { slamsDoors: true },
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

/**
 * The numbers are worked out to six places.
 *
 * 0.75 - 0.6 lands on 0.15000000000000002 in floating point, and the Thaye
 * would then hunt at a threshold that nobody ever wrote down.
 */
function rounded(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * The speed a ghost that ages keeps at its current age.
 *
 * The Thaye is not one of the ghosts that flips between two paces: it gets
 * slower a step at a time, and this is the arithmetic of that.
 */
export function agedSpeed(rule: GhostRule, ageSteps: number): number {
  const ageing = rule.ageing;
  if (!ageing) return 0;
  return Math.max(
    ageing.minSpeed,
    rounded(ageing.startSpeed - ageing.speedStep * ageSteps),
  );
}

/**
 * The sanity a ghost that ages hunts at at its current age.
 *
 * It falls with the speed: the Thaye starts at 75 percent and is down to 15
 * percent by the time it has aged all the way out.
 */
export function agedThreshold(rule: GhostRule, ageSteps: number): number {
  const ageing = rule.ageing;
  if (!ageing) return 0;
  return Math.max(
    ageing.minThreshold,
    rounded(ageing.startThreshold - ageing.thresholdStep * ageSteps),
  );
}

/**
 * How many age steps it takes a ghost that ages to age all the way out.
 */
export function ageStepsToOldest(rule: GhostRule): number {
  const ageing = rule.ageing;
  if (!ageing) return 0;
  // The division is done in floating point, and 1.75 / 0.175 lands a hair
  // above 10, which would make the ghost age eleven times instead of the ten
  // the real game gives it. The epsilon takes that hair off.
  const bySpeed = Math.ceil(
    (ageing.startSpeed - ageing.minSpeed) / ageing.speedStep - 1e-9,
  );
  const byThreshold = Math.ceil(
    (ageing.startThreshold - ageing.minThreshold) / ageing.thresholdStep - 1e-9,
  );
  return Math.max(0, Math.min(bySpeed, byThreshold));
}

/**
 * The speed a ghost keeps in a room at a given temperature.
 *
 * The Hantu is the only ghost that reads the room temperature: it is slow in
 * a warm room and quick below freezing, and the two ends of the scale are the
 * two numbers its own description gives. Between them the speed falls
 * linearly, so a cellar is faster than a hallway and a kitchen is slower
 * than both.
 */
export function temperatureSpeed(rule: GhostRule, temperatureC: number): number | null {
  const curve = rule.speedByTemperature;
  if (!curve) return null;
  if (temperatureC <= curve.coldC) return curve.coldSpeed;
  if (temperatureC >= curve.warmC) return curve.warmSpeed;
  const span = curve.warmC - curve.coldC;
  const share = (temperatureC - curve.coldC) / span;
  return rounded(curve.coldSpeed + (curve.warmSpeed - curve.coldSpeed) * share);
}

/**
 * The speed a ghost that slows for the props the team moved keeps.
 *
 * The Deildegast starts at its top speed and loses a tenth of a metre a
 * second for every unique prop the investigators have shifted, down to the
 * floor its description gives.
 */
export function propPenaltySpeed(
  rule: GhostRule,
  propsMoved: number,
  top: number,
  floor: number,
): number {
  const step = rule.slowsByPropsMoved;
  if (step === undefined) return top;
  return Math.max(floor, rounded(top - step * propsMoved));
}
