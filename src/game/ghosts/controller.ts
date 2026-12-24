/**
 * The ghost brain: one finite state machine per ghost.
 *
 *      roam ──▶ stalk ──▶ hunt ──▶ retreat ──▶ roam
 *        │        │        │         │
 *        └──────▶ event ──┘         │
 *        └──────▶ frozen ◀──────────┘
 *
 * The machine itself is generic; every difference between the ghost types comes
 * out of its GhostDef — speed, aggression, the team sanity threshold and the
 * twelve ability flags. A ghost is a predator that roams the building, picks a
 * victim, stalks them out of sight, hunts them when the team is broken enough,
 * retreats, and works the world over in between.
 */

import { CONFIG } from '../../core/config';
import { clamp } from '../../core/math';
import type {
  GhostId,
  GhostMode,
  GhostSnapshot,
  PlayerId,
  PlayerState,
  Vec3,
} from '../../core/types';
import type { GhostDef } from '../data/schema';
import type { LevelData } from '../level/types';
import type { GhostContext, GhostController } from './types.js';
import {
  createEvidenceRuntime,
  eraseFingerprints,
  hasEvidence,
  pulseEvidence,
  updateEvidence,
  type EvidenceRuntime,
} from './evidence.js';
import { buildingActivityRooms, type BuildingRooms } from './building.js';
import {
  drainSanity,
  evaluateEnvironment,
  fillEventPool,
  hasSilhouette,
  inViewCone,
  isPreferredRoom,
  movementBlock,
  performEvent,
  teleport,
  type GhostEnvironment,
  type GhostEventKind,
} from './behaviours.js';
import {
  advancePath,
  dist3D,
  hasLineOfSight,
  roomAt,
  roomCentre,
  steerTo,
  temperatureAt,
} from './util.js';
import { createTellRuntime, tickTells, type TellRuntime } from './tells.js';
import {
  agedSpeed,
  agedThreshold,
  ageStepsToOldest,
  propPenaltySpeed,
  ruleFor,
  senseRangeFor,
  temperatureSpeed,
  type GhostRule,
} from './rules.js';
import { beamStrength, resolveVisibility, visibleFlag } from './presence.js';
import { GHOST_ROSTER } from '../data/ghosts.js';
import { ghostAudioView } from '../../audio/ghost-voices.js';

/** How close a player has to be before the ghost starts stalking them. */
const STALK_RANGE = 12;
/** How far the ghost drifts before it gives up on a target. */
const STALK_LEAVE = 18;
/** How close the ghost comes while it waits for the team to break. */
const STALK_HOLD = 8;
/** The live game speeds a ghost up to 1.65x once it has line of sight. */
const LOS_SPEED_BOOST = 1.65;
/**
 * How long the live game takes to get a ghost up to that speed.
 *
 * The speed climbs by 0.05 of the base every second of line of sight, so a
 * ghost that is 1.7 m/s reaches 2.8 m/s in thirteen seconds. The Aswang
 * climbs faster and tops out lower, and it has a ramp of its own.
 */
const LOS_SPEED_RAMP_SECONDS = 13;
/** The ghost keeps still for a moment after the torch moves off it. */
const FREEZE_HOLD = 0.4;
/**
 * The shortest gap between two hunts, in seconds, even when the team has
 * fallen apart.
 */
const BROKEN_GAP = 45;
/** Reusable empty path so clearing the path never allocates. */
const EMPTY_PATH: readonly Vec3[] = [];
/**
 * How much sanity a thrown object costs the investigator it hits.
 *
 * The roster promises that the Poltergeist's throws drain sanity but says
 * nothing about how much, so a modest cost is used.
 */
const THROW_SANITY_COST = 8;
/**
 * How long the EMF needle stays at 5 after a ghost touches an investigator.
 *
 * The reading is the tell of the touch: the needle jumps to 5, and the
 * field takes it back when the spike is over.
 */
const EMF_SPIKE_SECONDS = 2;
/**
 * How often a ghost makes a paranormal sound, in seconds.
 *
 * The Myling makes one more often than the rest: between 64 and 127 seconds,
 * where every other ghost waits between 80 and 127.
 */
const DEFAULT_PARANORMAL_INTERVAL = { min: 80, max: 127 };
/** Scratch positions used when the ghost looks for somewhere to hide. */
const HIDE_POINTS: Vec3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
];

/** Registry so the session can drive the controller's extra hooks. */
const BRAINS = new WeakMap<GhostController, GhostBrain>();

/** Creates the controller for one ghost. */
export function createGhostController(
  def: GhostDef,
  ctx: GhostContext,
): GhostController {
  const brain = new GhostBrain(def, ctx);
  BRAINS.set(brain, brain);
  return brain;
}

class GhostBrain implements GhostController {
  readonly def: GhostDef;
  readonly ghostId: GhostId;
  /** The rules this ghost was built with. */
  private readonly baseRule: GhostRule;
  /**
   * The rules it is playing by right now.
   *
   * Only the Mimic ever changes it: it copies another ghost's rules every
   * so often, and until the next copy it plays the ones it copied.
   */
  private rule: GhostRule;

  private mode: GhostMode = 'roam';
  private resumeMode: GhostMode = 'roam';
  private readonly pos: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private targetId: PlayerId | null = null;
  /**
   * The one investigator a one-target ghost is bound to, for the whole
   * contract. Set once, on first notice (or first hunt pick), and cleared
   * only when that investigator dies — hunt exits never clear it.
   */
  private bansheeTargetId: PlayerId | null = null;
  /** Who the ghost has actually detected this frame, as opposed to an assigned hunt target. */
  private detectedId: PlayerId | null = null;

  private readonly snapshot: GhostSnapshot = {
    id: '',
    mode: 'roam',
    pos: { x: 0, y: 0, z: 0 },
    yaw: 0,
    visible: false,
    activity: 0,
    targetId: null,
  };

  private readonly evidence: EvidenceRuntime = createEvidenceRuntime();
  /**
   * Per-player evidence runtimes for tool readings: each investigator's
   * signals are measured from their own position, not from whoever stands
   * nearest the ghost. The ghost's own runtime above stays as it was —
   * nearest-measured — for ghost-side behaviour and the published map.
   */
  private readonly playerEvidence = new Map<PlayerId, EvidenceRuntime>();
  /** Cooldown state for the three witnessed tells. */
  private readonly tells: TellRuntime = createTellRuntime();
  /**
   * The between-frame snapshot the public getters read: only the ctx
   * fields huntThreshold/huntSpeedNow transitively read outside update,
   * refreshed at construction and every update. The full context is
   * never retained — update-flow helpers take it as a parameter.
   */
  private framesLevel!: LevelData;
  private framesPlayers!: PlayerState[];
  private framesSpeaking: GhostContext['speaking'];
  private framesCarrying: GhostContext['carrying'];
  private framesRoomTemperature: GhostContext['roomTemperature'];
  private readonly env: GhostEnvironment = {
    observed: false,
    watched: false,
    litOn: false,
    areaLit: false,
    nearest: null,
    nearestDist: Infinity,
  };

  /** Navigation state. */
  private path: readonly Vec3[] = EMPTY_PATH;
  private pathIndex = 0;
  private pathExhausted = true;
  private readonly pathTarget: Vec3 = { x: 0, y: 0, z: 0 };
  private repathCountdown = 0;
  private readonly roamTarget: Vec3 = { x: 0, y: 0, z: 0 };
  private roamTimer = 0;
  /**
   * The rooms the building says its ghost prefers, worked out once.
   *
   * The building is only asked when the host has not already said.
   */
  private buildingRooms: BuildingRooms | null = null;

  /** Mode timers. */
  private modeTimer = 0;
  private huntTime = 0;
  private huntCooldown = 0;
  /** Seconds since the ghost last came for somebody. */
  private huntTimer = 0;
  /**
   * The jitter on the next hunt, so the ghost's patience is not a metronome.
   */
  private huntJitter = 1;
  private heartbeatTimer = 0;
  private screamTimer = 0;
  private huntThrowTimer = 0;
  /** How far the ghost has walked since its last footstep. */
  private stepDistance = 0;
  private eventTimer = 0;
  private teleportTimer = 0;
  private stunTimer = 0;
  private freezeHold = 0;
  /**
   * Why the ghost was held still, or null when it is free.
   *
   * The mode says that the ghost is standing still; this says what is
   * standing it still, which is the difference between a ghost waiting for
   * the beam to move and a ghost waiting for the smoke to clear.
   */
  private freezeReason: 'light' | 'smudge' | null = null;
  /** How much the salt on the floor is holding the ghost down, 1 is free. */
  private slow = 1;
  /** True while the ghost is in its calm state, for the ghosts that keep two. */
  private calm = true;
  /** How long it has been in this state, in seconds. */
  private stateTimer = 0;
  /** How many age steps the ghost has taken, for the ghosts that age. */
  private ageSteps = 0;
  /** How long it has been since the ghost last aged. */
  private ageTimer = 0;
  /** Seconds of post-filming invisibility left on the ghost. */
  private vanishSecondsLeft = 0;
  /**
   * How many flames this ghost has put out.
   *
   * The Onryo counts them: every third one lets it come for the team at any
   * sanity, whatever their nerve is doing.
   */
  flamesBlown = 0;
  /** How strongly the ghost is resolved right now, 0..1. */
  private visibilityValue = 0;
  /** True while the ghost is in its enraged state. */
  private enragedState = false;
  /** How many unique props the investigators have moved. */
  private propsMovedCount = 0;
  /** Where each movable prop was when the ghost first saw it. */
  private readonly propHome = new Map<string, { x: number; z: number }>();
  /** The props the investigators have shifted. */
  private readonly movedPropIds = new Set<string>();
  /** The props the ghost itself shifted, which do not count. */
  private readonly ghostMovedProps = new Set<string>();
  /** Who the ghost has cursed, and for how much longer. */
  private readonly curseTimers = new Map<PlayerId, number>();
  /** The same cursed investigators, as a set the drain can read. */
  private readonly cursedSet = new Set<PlayerId>();
  /** How long the ghost has been watched, for the ghosts that speed up. */
  private seenSeconds = 0;
  /** When the Mimic copies another ghost. */
  private mimicTimer = 0;
  /** The ghost the Mimic copied, and the rules it copied. */
  private copiedFrom = '';
  /** When the ghost makes its next paranormal sound. */
  private paranormalTimer = 0;
  /** When the ghost next answers the spirit box with heavy breathing. */
  private spiritQuestionTimer = 0;
  /** How long the ghost stays out of sight during a hunt. */
  private huntVanishLeft = 0;
  /** When it comes back. */
  private huntVanishTimer = 0;
  /** Where each investigator was last frame, so the ghost can tell a walk from a stand. */
  private readonly playerLastPos = new Map<PlayerId, { x: number; z: number }>();
  /** How fast each investigator is moving, in m/s. */
  private readonly playerSpeeds = new Map<PlayerId, number>();
  /** When the ghost next walks to a random investigator. */
  private walkTimer = 0;
  /** True while the ghost is on its way to a chosen investigator. */
  private walkingToPlayer = false;
  /**
   * True once the team has been seen with its tools away; the next draw
   * enrages the ghost. Starts false: a holster must be observed, not
   * assumed, so tools held since the start enrage nobody.
   */
  private toolsIdle = false;
  /** True when the ghost has rolled the dice and may hunt at any sanity. */
  private anySanityHunt = false;
  /** When the ghost next rolls those dice. */
  private anySanityTimer = 20;
  /** How long this hunt is allowed to last, as a fraction of the usual one. */
  private huntLength = 1;
  /** When the ghost next breathes on a hunt. */
  private breathTimer = 0;
  /** When the Jinn next takes a bite out of somebody's nerve. */
  private drainHitTimer = 0;
  /** How long the ghost stays quiet after being smoked out. */
  private quietUntil = 0;
  /** When the Yurei next throws a door. */
  private slamTimer = 0;

  /** Bookkeeping. */
  private forcedHunt = false;
  private readonly killed = new Set<PlayerId>();
  private readonly sanityEventTimers = new Map<PlayerId, number>();
  private readonly roomVisits = new Map<string, number>();
  private readonly playerRooms = new Map<PlayerId, string>();
  private readonly eventPool: GhostEventKind[] = [
    'objectThrow',
    'objectMove',
    'airball',
    'lightFlicker',
    'lightOff',
    'door',
    'doorSlam',
    'writing',
    'saltSteal',
    'spiritbox',
    'sing',
    'scream',
  ];
  private time = 0;

  constructor(def: GhostDef, ctx: GhostContext) {
    this.def = def;
    this.ghostId = def.id;
    this.baseRule = ruleFor(def.id);
    this.rule = this.baseRule;
    this.snapshot.id = def.id;
    this.snapshot.evidence = [...def.evidence];
    // What the ghost can do and what it sounds like, published with the
    // snapshot so a client is told the answers rather than the roster id.
    const audio = ghostAudioView(def.sound);
    if (audio) this.snapshot.audio = audio;
    this.retainFrames(ctx);

    // The ghost materialises in a room of the building.
    const rooms = ctx.level.rooms;
    if (rooms.length > 0) {
      const room =
        rooms[Math.min(rooms.length - 1, Math.floor(ctx.random() * rooms.length))];
      roomCentre(room, this.pos);
    } else {
      this.pos.x = ctx.level.vanSpawn.x;
      this.pos.y = ctx.level.vanSpawn.y;
      this.pos.z = ctx.level.vanSpawn.z;
    }
    this.snapshot.pos.x = this.pos.x;
    this.snapshot.pos.y = this.pos.y;
    this.snapshot.pos.z = this.pos.z;

    this.stateTimer = this.rule.stateSeconds ?? 25;
    this.ageTimer = this.rule.ageing?.stepSeconds ?? 0;
    this.eventTimer = 2 + ctx.random() * 3;
    this.teleportTimer = 3 + ctx.random() * 4;
    this.roamTimer = 0;
    // The Mimic copies another ghost from the start of the contract.
    this.mimicTimer = this.baseRule.copiesGhosts?.minSeconds ?? 0;
    // The Phantom does not walk to somebody the moment it arrives.
    this.walkTimer = 20 + ctx.random() * 20;
    // The first paranormal sound comes a good while into the night: a ghost
    // that makes a noise the moment it arrives is a ghost that never stops.
    this.paranormalTimer = 60 + ctx.random() * 40;
  }

  /* ------------------------------------------------------------- public API */

  update(dt: number, ctx: GhostContext): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.time += dt;
    this.retainFrames(ctx);

    // The clock on the disappearance a ghost gets when it is filmed.
    if (this.vanishSecondsLeft > 0) this.vanishSecondsLeft -= dt;

    // The promises that are not about moving and not about hunting: how long
    // it has been watched, when it copies another ghost, when it makes a
    // noise of its own, who it has cursed, and how much of the building the
    // investigators have shifted.
    this.tickPresence(dt, ctx);

    this.trackVisits(ctx);
    evaluateEnvironment(ctx, this.pos, this.env);
    // Detection is recomputed from sense range every frame: a hunt target
    // assigned when the hunt starts is not the same as having detected somebody.
    this.detectedId = this.noticedPlayer(ctx)?.id ?? null;

    // The ghosts that keep two states swap between them.
    if (this.rule.states) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.stateTimer = this.rule.stateSeconds ?? 25;
        this.calm = !this.calm;
      }
    }

    // The ghosts that age fall a step at a time as the night goes on.
    if (this.rule.ageing) {
      this.ageTimer -= dt;
      if (this.ageTimer <= 0) {
        this.ageTimer = this.rule.ageing.stepSeconds;
        const oldest = ageStepsToOldest(this.rule);
        if (this.ageSteps < oldest) this.ageSteps += 1;
      }
    }

    // Ability flags can pin the ghost to the spot.
    const block = movementBlock(this.def, this.env);
    if (block !== null) this.freezeHold = FREEZE_HOLD;
    else this.freezeHold -= dt;
    if (this.stunTimer > 0) {
      this.stunTimer -= dt;
      this.freezeReason = 'smudge';
      if (this.mode !== 'frozen') {
        this.resumeMode = this.mode;
        this.mode = 'frozen';
      }
    } else if (block !== null) {
      this.freezeReason = 'light';
      if (this.mode !== 'frozen') {
        this.resumeMode = this.mode;
        this.mode = 'frozen';
      }
    } else if (this.mode === 'frozen' && this.freezeHold <= 0) {
      this.mode = this.resumeMode;
      this.freezeReason = null;
    }

    // The hunt trigger: the team's average sanity drops below the ghost's
    // threshold, or the ghost has been patient long enough.
    //
    // The sanity path on its own was not enough. The investigators on the
    // team hold the average up, so in practice the ghost patrolled the
    // building all night and never once chased anybody. A ghost that waits
    // and then comes is the shape of the thing: the timer is the floor, the
    // team's nerve is the accelerator.
    this.huntTimer += dt;
    // The breather between two hunts counts down here.
    //
    // It was set in four places and read in one, but nothing ever counted it
    // down, so the moment the ghost finished its first hunt the rest of the
    // contract was over for it: the cooldown stayed above zero for ever and
    // it could never come again. This is why the ghost patrolled the
    // building all night and never once chased anybody, whatever the team's
    // sanity did.
    if (this.huntCooldown > 0) this.huntCooldown -= dt;

    // The Demon can rarely start a hunt at any sanity at all. The dice are
    // rolled on the ghost's own cadence, never every frame: a ghost that
    // rolled them sixty times a second would hunt all the time.
    const chance = this.rule.huntsAtAnySanityChance;
    if (chance !== undefined && !this.huntsAtAnySanity()) {
      this.anySanityTimer -= dt;
      if (this.anySanityTimer <= 0) {
        this.anySanityTimer = this.huntInterval(ctx) / 3;
        if (ctx.random() < chance) this.anySanityHunt = true;
      }
    }
    if (this.mode !== 'frozen' && this.mode !== 'hunt') {
      if (this.forcedHunt) {
        this.forcedHunt = false;
        this.beginHunt(ctx, this.targetId);
      } else if (
        this.mode !== 'retreat' &&
        this.huntCooldown <= 0 &&
        this.wantsHunt(ctx)
      ) {
        if (this.canStartHunt(ctx)) {
          this.beginHunt(ctx, null);
        } else if (this.huntsAtAnySanityAfterFlames()) {
          // The hunt the third flame paid for was stopped by a crucifix or by
          // a flame. The real game spends the count when the ghost tries, so
          // it has to put out three more flames before it comes again.
          this.flamesBlown = 0;
        }
        // The dice are spent either way: the ghost has had its chance.
        this.anySanityHunt = false;
      }
    }

    switch (this.mode) {
      case 'roam':
        this.tickRoam(dt, ctx);
        break;
      case 'stalk':
        this.tickStalk(dt, ctx);
        break;
      case 'hunt':
        this.tickHunt(dt, ctx, true);
        break;
      case 'retreat':
        this.tickRetreat(dt, ctx);
        break;
      case 'event':
        this.tickEvent(dt, ctx);
        break;
      case 'frozen':
        this.tickFrozen(dt, ctx);
        break;
    }

    this.tickAbilities(dt, ctx);

    // The floor fights back: smoke drives the ghost out, salt slows it down.
    this.applyFloorEffects(ctx);

    // The witnessed tells: the ghost works the world over when it is not busy.
    const told = tickTells(
      dt,
      ctx,
      this.def,
      this.pos,
      this.tells,
      this.mode !== 'hunt' && this.mode !== 'frozen',
    );
    // The act itself is the evidence: the signal spikes for a moment so the
    // tool that reads it has something to report.
    if (told.ball) pulseEvidence(this.evidence, 'ball', 2);
    if (told.candle) pulseEvidence(this.evidence, 'candle', 2);
    if (told.doll) pulseEvidence(this.evidence, 'doll', 3);
    // The Onryo counts the flames it puts out: every third one lets it come
    // for the team at any sanity.
    if (told.candle) this.flamesBlown += 1;

    const nearest = this.env.nearest;
    updateEvidence(
      this.evidence,
      this.def,
      this.pos,
      nearest ? nearest.pos : null,
      ctx.level,
      dt,
      ctx.players,
      ctx.saltPiles ?? [],
    );
    // Per-player maps for tool readings: every living investigator's
    // signals measured from their own position. Pulse boosts are ghost
    // events and stay shared (decayed once, in the ghost runtime above);
    // salt is pile-relative, so it comes out identical in every map.
    const present = new Set<PlayerId>();
    for (const p of ctx.players) {
      present.add(p.id);
      if (p.dead) continue;
      updateEvidence(
        this.playerRuntime(p.id),
        this.def,
        this.pos,
        p.pos,
        ctx.level,
        dt,
        ctx.players,
        ctx.saltPiles ?? [],
      );
    }
    for (const id of [...this.playerEvidence.keys()]) {
      if (!present.has(id)) this.playerEvidence.delete(id);
    }

    // The Gallu only walks over salt without disturbing it while it is
    // raged. Calmed down, it leaves the salt evidence behind.
    if (
      this.rule.ragesWithTools?.saltImmune === true &&
      this.enragedState &&
      this.rule.saltImmune !== true
    ) {
      this.evidence.signals.set('salt', 0);
      for (const rt of this.playerEvidence.values()) rt.signals.set('salt', 0);
    }

    this.snapshot.mode = this.mode;
    this.snapshot.pos.x = this.pos.x;
    this.snapshot.pos.y = this.pos.y;
    this.snapshot.pos.z = this.pos.z;
    this.snapshot.yaw = this.yaw;
    this.visibilityValue = this.computeResolution(ctx);
    // The flag is taken from the scale with a gap between the two
    // thresholds, so a ghost on the rim of the beam does not strobe.
    this.snapshot.visible = visibleFlag(this.visibilityValue, this.snapshot.visible);
    this.snapshot.activity = this.computeActivity();
    this.snapshot.targetId = this.targetId;
  }

  get state(): GhostSnapshot {
    return this.snapshot;
  }

  get position(): Vec3 {
    return this.pos;
  }

  get evidenceSignals(): ReadonlyMap<string, number> {
    return this.evidence.signals;
  }

  /**
   * The evidence map measured from one investigator: what their tools read.
   * Falls back to the ghost's own map for anyone with no runtime yet.
   */
  evidenceSignalsFor(playerId: PlayerId): ReadonlyMap<string, number> {
    return this.playerEvidence.get(playerId)?.signals ?? this.evidence.signals;
  }

  /** The evidence runtime for one investigator, created on first sight. */
  private playerRuntime(id: PlayerId): EvidenceRuntime {
    let rt = this.playerEvidence.get(id);
    if (!rt) {
      rt = createEvidenceRuntime();
      // Pulses are ghost events (a tell fires, a touch spikes the EMF):
      // shared with the ghost runtime and decayed once, there.
      rt.pulses = this.evidence.pulses;
      rt.sharedPulses = true;
      this.playerEvidence.set(id, rt);
    }
    return rt;
  }

  setTarget(id: PlayerId | null): void {
    this.targetId = id;
  }

  forceHunt(): void {
    this.forcedHunt = true;
  }

  onPlayerDeath(id: PlayerId): void {
    this.killed.add(id);
    // The Gallu calms down again after a hunt.
    this.enragedState = false;
    if (this.targetId === id) this.targetId = null;
    if (this.bansheeTargetId === id) this.bansheeTargetId = null;
    if (this.mode === 'hunt') {
      this.mode = 'retreat';
      this.modeTimer = 4;
      this.huntCooldown = this.breather(10);
      this.huntTime = 0;
    }
  }

  get vanishSeconds(): number {
    return Math.max(0, this.vanishSecondsLeft);
  }

  /**
   * Notes that the ghost was photographed or filmed.
   *
   * The ghost's own rule decides how long it stays gone: the Phantom
   * disappears when it is filmed, and a ghost that does not vanish when
   * filmed ignores the call. That keeps the host free to make the call for
   * whatever ghost was in front of the camera.
   */
  noteFilmed(seconds?: number): void {
    const duration = seconds ?? this.rule.vanishesWhenFilmed ?? 0;
    if (duration <= 0) return;
    this.vanishSecondsLeft = Math.max(this.vanishSecondsLeft, duration);
  }

  /** Refresh the between-frame snapshot from the current context. */
  private retainFrames(ctx: GhostContext): void {
    this.framesLevel = ctx.level;
    this.framesPlayers = ctx.players;
    this.framesSpeaking = ctx.speaking;
    this.framesCarrying = ctx.carrying;
    this.framesRoomTemperature = ctx.roomTemperature;
  }

  /** A ctx-shaped view of the retained fields, for the public getters. */
  private betweenFramesCtx(): GhostContext {
    return {
      level: this.framesLevel,
      players: this.framesPlayers,
      speaking: this.framesSpeaking,
      carrying: this.framesCarrying,
      roomTemperature: this.framesRoomTemperature,
    } as GhostContext;
  }

  get huntThreshold(): number {
    return this.huntThresholdFor(this.betweenFramesCtx());
  }

  /**
   * Why the ghost is held still right now, or null when it is free.
   *
   * The smoke wins over the beam: a ghost in the smoke is blind first and
   * held second, and the smoke is the reason it cannot see.
   */
  get frozenBy(): 'light' | 'smudge' | null {
    if (this.mode !== 'frozen') return null;
    if (this.stunTimer > 0) return 'smudge';
    return this.freezeReason;
  }

  get visibility(): number {
    return this.visibilityValue;
  }

  /**
   * How long it waits before it works the world over again, in seconds.
   *
   * The Oni works the world over more often when the investigators are near
   * it, the Banshee sings more often than the rest, and the Thaye works it
   * over less and less as it ages. This is the number the ghost schedules
   * itself by.
   */
  get eventIntervalSeconds(): number {
    return this.eventInterval();
  }

  /** The pace it would hunt at right now, in m/s. */
  get huntSpeedNow(): number {
    const ctx = this.betweenFramesCtx();
    return this.huntSpeed(ctx, this.targetPlayer(ctx));
  }

  /** The pace it walks at right now, in m/s. */
  get roamSpeedNow(): number {
    return this.roamSpeed() * this.slow;
  }

  /** How long it has to wait before it may hunt again, in seconds. */
  get huntCooldownSeconds(): number {
    return this.huntCooldown;
  }

  get enraged(): boolean {
    return this.enragedState;
  }

  get propsMoved(): number {
    return this.propsMovedCount;
  }

  get cursed(): ReadonlySet<PlayerId> {
    return this.cursedSet;
  }

  /** Incense blinds the ghost for a moment. */
  blind(pos: Vec3, seconds = 6): void {
    pulseEvidence(this.evidence, 'smudge', 4);
    this.stunTimer = smudgeStunSeconds(seconds, this.rule);
    this.mode = 'frozen';
    this.freezeReason = 'smudge';
    this.resumeMode = 'roam';
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    // The Yurei is left in the room it was smoked out of, and it wanders
    // less for a while afterwards.
    this.quietUntil = this.time + 30;
    void pos;
  }

  /**
   * The floor fights back.
   *
   * A burning smudge blinds the ghost and pushes it out of the smoke for as
   * long as the smudge keeps burning, so a better smudge protects more floor
   * for longer. A salt pile holds the ghost down while it walks over it, so a
   * bigger pile slows it over a wider stretch of ground.
   */
  private applyFloorEffects(ctx: GhostContext): void {
    this.slow = 1;

    for (const s of ctx.smudgePiles ?? []) {
      const dx = this.pos.x - s.pos.x;
      const dz = this.pos.z - s.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > s.radius) continue;
      // Inside the smoke the ghost cannot see, and it cannot stay there. The
      // blindness is refreshed while it is in the smoke rather than lasting for
      // the whole burn, so the smoke on the floor keeps it out without freezing
      // the ghost for a minute after it has left.
      this.blind(s.pos, 1.5);
      const push = s.radius - d + 0.25;
      if (d > 0.001) {
        this.pos.x += (dx / d) * push;
        this.pos.z += (dz / d) * push;
      } else {
        this.pos.x += s.radius + 0.25;
      }
      break;
    }

    // The Gallu walks over salt without disturbing it only while it is
    // raged. Calmed down, it scatters the salt like any other ghost.
    const saltImmune =
      this.rule.saltImmune === true ||
      (this.rule.ragesWithTools?.saltImmune === true && this.enragedState);
    if (!saltImmune) {
      for (const pile of ctx.saltPiles ?? []) {
        const d = Math.hypot(this.pos.x - pile.pos.x, this.pos.z - pile.pos.z);
        if (d > pile.radius) continue;
        this.slow = 0.45;
        // A pile another investigator poured out is scattered by the host, so
        // that everyone sees the salt go and the pile is gone for good.
        if (pile.remote) ctx.scatterSalt?.(pile.pos);
        break;
      }
    }
  }

  /* --------------------------------------------------------------- the modes */

  private tickRoam(dt: number, ctx: GhostContext): void {
    // A player within reach becomes the ghost's target.
    const near = this.noticedPlayer(ctx);
    if (near && !this.killed.has(near.id)) {
      // A one-target ghost binds to the first investigator it notices and
      // keeps that one, whoever else wanders close afterwards.
      if (this.rule.onlyTargetsOne && this.bansheeTargetId === null) {
        this.bansheeTargetId = near.id;
      }
      this.targetId =
        this.rule.onlyTargetsOne && this.bansheeTargetId !== null
          ? this.bansheeTargetId
          : near.id;
      this.mode = 'stalk';
      return;
    }

    this.roamTimer -= dt;
    if (this.roamTimer <= 0 || (this.pathExhausted && !this.walkingToPlayer)) {
      this.walkingToPlayer = false;
      this.chooseRoamDestination(ctx);
      // The Goryo stays where it likes: it takes a good while before it
      // moves on, and it rarely roams.
      this.roamTimer =
        this.rule.staysNearFavouriteRoom === true
          ? 10 + ctx.random() * 10
          : this.time < this.quietUntil
            ? 8 + ctx.random() * 6
            : 3 + ctx.random() * 4;
      this.repath(ctx, this.roamTarget);
    }

    this.moveAlongPath(dt, ctx, this.roamSpeed() * this.slow);
    this.tickAmbientEvent(dt, ctx);
  }

  private tickStalk(dt: number, ctx: GhostContext): void {
    const target = this.targetPlayer(ctx);
    if (!target) {
      this.loseTarget(ctx);
      return;
    }
    const d = dist3D(this.pos, target.pos);
    if (d > STALK_LEAVE) {
      this.targetId = null;
      this.mode = 'roam';
      this.roamTimer = 0;
      return;
    }

    if (this.env.observed) {
      // Stay out of sight while it waits for the team to break.
      this.moveToHidePoint(dt, ctx, target);
    } else if (d > STALK_HOLD) {
      this.repathIfNeeded(dt, ctx, target.pos, 0.7);
      const pace =
        this.rule.huntSpeed === 'target' && this.detectedId === null
          ? (this.rule.farSpeed ?? this.def.speed)
          : this.def.speed * 0.8;
      this.moveAlongPath(dt, ctx, pace * this.slow);
    }
    this.tickAmbientEvent(dt, ctx);
  }

  private tickHunt(dt: number, ctx: GhostContext, canMove: boolean): void {
    this.huntTime += dt;
    const target = this.targetPlayer(ctx);
    if (!target) {
      this.loseTarget(ctx);
      return;
    }

    const d = dist3D(this.pos, target.pos);
    // A raised crucifix holds the ghost off: it cannot close the distance and
    // it cannot kill.
    const held = this.heldByCrucifix(ctx);
    if (canMove && !held) {
      this.repathIfNeeded(dt, ctx, target.pos, 0.3);
      this.moveAlongPath(dt, ctx, this.huntSpeed(ctx, target) * this.slow);
    }

    // The hunt has to be heard: heartbeats that speed up with the distance.
    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer <= 0) {
      ctx.emit({
        kind: 'heartbeat',
        pos: this.pos,
        data: { intensity: clamp(1 - d / 8, 0.15, 1), ghost: this.def.id },
      });
      this.heartbeatTimer = 0.45 + 0.8 * clamp(d / 10, 0, 1);
    }

    this.screamTimer -= dt;
    if (this.screamTimer <= 0) {
      ctx.emit({
        kind: 'ghostEvent',
        pos: this.pos,
        data: { type: 'scream', ghost: this.def.id, sound: this.def.sound.hunt },
      });
      this.screamTimer = 6 + ctx.random() * 7;
    }

    // The Phantom is out of sight for long stretches even in a hunt, and the
    // Obake blinks out of sight for a moment at a time.
    const vanish = this.rule.huntVanishSeconds ?? this.rule.modelBlinkSeconds;
    if (vanish !== undefined) {
      this.huntVanishTimer -= dt;
      if (this.huntVanishTimer <= 0) {
        this.huntVanishTimer = this.rule.huntVanishPeriod ?? 8;
        this.huntVanishLeft = vanish;
      }
      if (this.huntVanishLeft > 0) this.huntVanishLeft -= dt;
    }

    // The Yurei throws the doors on the investigators.
    if (this.rule.slamsDoors === true) {
      this.slamTimer -= dt;
      if (this.slamTimer <= 0) {
        this.slamTimer = 3;
        performEvent('doorSlam', this.def, ctx, this.pos, this.evidence, target);
      }
    }

    // The Hantu breathes freezing air on a hunt while the power is off.
    if (this.rule.speedByTemperature !== undefined && !this.powerOn(ctx)) {
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) {
        this.breathTimer = 4;
        ctx.emit({
          kind: 'breath',
          pos: this.pos,
          data: { ghost: this.def.id, freezing: true },
        });
      }
    }

    // Objects go flying at the victim.
    this.huntThrowTimer -= dt;
    if (this.huntThrowTimer <= 0) {
      // Most ghosts throw now and then. The Poltergeist throws through
      // every hunt, and it throws several objects at once.
      const throwCooldown =
        (this.rule.alwaysThrows
          ? CONFIG.ghost.throwCooldownSec * 0.5
          : CONFIG.ghost.throwCooldownSec * 2) /
        Math.max(0.1, this.def.tier?.eventFrequency ?? 1);
      this.huntThrowTimer = throwCooldown;
      const thrown = new Set<string>();
      const count = this.rule.alwaysThrows ? (this.rule.throwCount ?? 1) : 1;
      for (let i = 0; i < count; i++) {
        const didThrow = performEvent(
          'objectThrow',
          this.def,
          ctx,
          this.pos,
          this.evidence,
          target,
          thrown,
        );
        if (!didThrow) break;
        // Every throw the Poltergeist makes costs its victim their nerve.
        if (this.rule.throwDrainsSanity && target && !target.dead) {
          target.sanity = Math.max(0, target.sanity - THROW_SANITY_COST);
          ctx.emit({
            kind: 'sanityDrain',
            pos: target.pos,
            id: target.id,
            data: {
              amount: THROW_SANITY_COST,
              ghost: this.def.id,
              applied: true,
            },
          });
        }
      }
    }

    // A ghost with a hunt sense range can only pick up its victim inside
    // that radius, however close the kill range would let it strike.
    const sense = this.rule.huntSenseRange;
    if (!held && d <= CONFIG.ghost.killRange && (sense === undefined || d <= sense)) {
      this.kill(ctx, target);
      return;
    }
    if (this.huntTime > this.maxHuntTime()) {
      this.beginRetreat(ctx);
    }
  }

  private tickRetreat(dt: number, ctx: GhostContext): void {
    this.modeTimer -= dt;
    if (this.modeTimer <= 0) {
      this.mode = 'roam';
      this.roamTimer = 0;
      this.pathExhausted = true;
      return;
    }

    this.repathIfNeeded(dt, ctx, this.roamTarget, 1.2);
    this.moveAlongPath(dt, ctx, this.def.speed * 1.1 * this.slow);
  }

  private tickEvent(dt: number, _ctx: GhostContext): void {
    this.modeTimer -= dt;
    if (this.modeTimer <= 0) {
      this.mode = this.resumeMode === 'hunt' ? 'hunt' : 'roam';
      this.pathExhausted = true;
    }
  }

  private tickFrozen(dt: number, ctx: GhostContext): void {
    if (this.mode === 'frozen' && this.stunTimer <= 0) {
      const block = movementBlock(this.def, this.env);
      if (block === null && this.freezeHold <= 0) {
        this.mode = this.resumeMode;
        this.freezeReason = null;
        return;
      }
    }
    if (this.resumeMode === 'hunt' && this.mode === 'frozen') {
      // A pinned ghost keeps the hunt alive, it just cannot close the distance.
      this.tickHunt(dt, ctx, false);
    }
  }

  /* ------------------------------------------------------------- abilities */

  private tickAbilities(dt: number, ctx: GhostContext): void {
    const def = this.def;
    drainSanity(
      def,
      ctx,
      dt,
      this.pos,
      this.sanityEventTimers,
      this.cursedSet,
      this.mode === 'event',
    );

    if (
      def.abilities.teleports === true &&
      (this.mode === 'roam' || this.mode === 'stalk')
    ) {
      this.teleportTimer -= dt;
      if (this.teleportTimer <= 0) {
        this.teleportTimer = 4 + ctx.random() * 5;
        if (teleport(def, ctx, this.pos, this.env.observed)) {
          this.path = EMPTY_PATH;
          this.pathIndex = 0;
          this.pathExhausted = true;
        }
      }
    }
  }

  /* ------------------------------------------------------------- presence */

  /**
   * The promises that are not about moving and not about hunting.
   *
   * These run whatever the ghost is doing: how long it has been watched,
   * when it copies another ghost, when it makes a noise of its own, who it
   * has cursed, and how much of the building the investigators have shifted.
   */
  private tickPresence(dt: number, ctx: GhostContext): void {
    // The Aswang's ramp counts the seconds it has been watched, and it
    // forgets them the moment the sight is lost.
    if (this.env.observed) this.seenSeconds += dt;
    else this.seenSeconds = 0;

    // How fast every investigator is moving. The player state has a sprint
    // flag and a crouch flag but no speed, so it is worked out from where
    // they were last frame: the Dayan needs to know a walk from a stand.
    for (const p of ctx.players) {
      if (p.dead) continue;
      this.playerSpeeds.set(p.id, this.playerSpeed(p, dt));
    }

    // The Mimic copies another ghost every so often.
    if (this.baseRule.copiesGhosts !== undefined) {
      this.mimicTimer -= dt;
      if (this.mimicTimer <= 0) {
        const span = this.baseRule.copiesGhosts;
        this.mimicTimer =
          span.minSeconds + ctx.random() * (span.maxSeconds - span.minSeconds);
        this.copyAnotherGhost(ctx);
      }
    }

    // The paranormal sound. Every ghost makes one now and then, and the
    // Myling makes it more often than the rest.
    this.paranormalTimer -= dt;
    if (this.paranormalTimer <= 0) {
      const span = this.rule.paranormalInterval ?? DEFAULT_PARANORMAL_INTERVAL;
      this.paranormalTimer = span.min + ctx.random() * (span.max - span.min);
      ctx.emit({
        kind: 'ghostEvent',
        pos: this.pos,
        data: { type: 'spiritbox', ghost: this.def.id, paranormal: true },
      });
    }

    // The curse the Moroi lays on whoever asked it a question.
    for (const [id, left] of this.curseTimers) {
      const next = left - dt;
      if (next <= 0) {
        this.curseTimers.delete(id);
        this.cursedSet.delete(id);
      } else {
        this.curseTimers.set(id, next);
      }
    }
    if (this.rule.curseSeconds !== undefined) this.curseSpeakers(ctx);

    // The Gallu rages while the team uses its tools, and calms down again
    // after a hunt.
    if (this.baseRule.ragesWithTools !== undefined) {
      const carried = ctx.carrying;
      let using = false;
      for (const p of ctx.players) {
        if (p.dead) continue;
        const tool = carried?.get(p.id) ?? p.carrying;
        if (tool !== 'crucifix' && tool !== 'smudge' && tool !== 'salt') continue;
        using = true;
        break;
      }
      // The rage is spent by a hunt. It comes back when the team puts its
      // tools away and brings them out again, not while they stand there
      // with the same crucifix in their hands.
      if (!using) {
        this.toolsIdle = true;
      } else if (this.toolsIdle && !this.enragedState) {
        this.enragedState = true;
        this.toolsIdle = false;
      }
    }

    // Looking at a ghost while it manifests costs the one who looks. The
    // Phantom punishes anybody who looks at it.
    const sight = this.rule.drainsOnSight;
    if (sight !== undefined && (this.mode === 'hunt' || this.mode === 'event')) {
      for (const p of ctx.players) {
        if (p.dead) continue;
        if (!this.watchedBy(ctx, p)) continue;
        p.sanity = clamp(p.sanity - sight * dt, 0, CONFIG.sanity.max);
      }
    }

    // The props the investigators have moved.
    if (this.baseRule.slowsByPropsMoved !== undefined) this.countMovedProps(ctx);

    // The Phantom walks to a random investigator every now and then.
    if (this.baseRule.walksToRandomPlayer === true) {
      this.walkTimer -= dt;
      if (this.walkTimer <= 0) {
        this.walkTimer = 20 + ctx.random() * 20;
        this.walkToRandomPlayer(ctx);
      }
    }

    // The Jinn takes a quarter of a player's nerve in one go.
    const hit = this.rule.drainsSanityHit;
    if (hit !== undefined) {
      this.drainHitTimer -= dt;
      if (this.drainHitTimer <= 0) {
        this.drainHitTimer = 20;
        this.takeSanityHit(ctx, hit);
      }
    }

    // The Deogen answers the spirit box with heavy breathing now and then,
    // but only when it is asked from within a metre.
    const breath = this.rule.spiritBreath;
    if (breath !== undefined) {
      this.spiritQuestionTimer -= dt;
      if (this.spiritQuestionTimer <= 0) {
        this.spiritQuestionTimer = 1;
        this.answerSpiritBox(ctx, breath.chance, breath.range);
      }
    }
  }

  /**
   * How fast an investigator is moving, in m/s.
   *
   * The state carries no speed of its own, so it is worked out from where
   * they were last frame.
   */
  private playerSpeed(p: PlayerState, dt: number): number {
    const last = this.playerLastPos.get(p.id);
    this.playerLastPos.set(p.id, { x: p.pos.x, z: p.pos.z });
    if (last === undefined || dt <= 0) return 0;
    return Math.hypot(p.pos.x - last.x, p.pos.z - last.z) / dt;
  }

  /**
   * The curse the Moroi lays on the investigator who asked it a question.
   *
   * A cursed investigator loses their nerve faster than anybody else.
   */
  private curseSpeakers(ctx: GhostContext): void {
    const speaking = ctx.speaking;
    if (speaking === undefined || speaking.size === 0) return;
    const room = roomAt(ctx.level, this.pos);
    if (room === null) return;
    for (const p of ctx.players) {
      if (p.dead) continue;
      if (!speaking.has(p.id)) continue;
      const other = roomAt(ctx.level, p.pos);
      if (other === null || other.id !== room.id) continue;
      // The curse is not refreshed every frame by the same question.
      if ((this.curseTimers.get(p.id) ?? 0) > 0) continue;
      this.curseTimers.set(p.id, this.rule.curseSeconds ?? 0);
      this.cursedSet.add(p.id);
      ctx.emit({
        kind: 'sanityDrain',
        pos: p.pos,
        id: p.id,
        data: { ghost: this.def.id, cursed: true, applied: true },
      });
    }
  }

  /**
   * Counts the unique props the investigators have moved.
   *
   * The ghost watches the building: a prop that is not where it was the
   * first time the ghost saw it has been shifted by a hand. The props the
   * ghost itself shifts do not count: they are not the investigators' doing.
   */
  private countMovedProps(ctx: GhostContext): void {
    const props = ctx.level.props;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.movable !== true) continue;
      if (this.movedPropIds.has(p.id) || this.ghostMovedProps.has(p.id)) continue;
      const home = this.propHome.get(p.id);
      if (home === undefined) {
        this.propHome.set(p.id, { x: p.pos.x, z: p.pos.z });
        continue;
      }
      // A hand's width of movement is a prop that was shifted, not one that
      // was nudged.
      if (Math.hypot(p.pos.x - home.x, p.pos.z - home.z) < 0.25) continue;
      this.movedPropIds.add(p.id);
      this.propsMovedCount += 1;
    }
  }

  /**
   * The Mimic takes on another ghost's rules.
   *
   * It copies the traits, not the evidence: it still leaves the same
   * readings behind, but it hunts, moves and shows itself like whoever it
   * is copying.
   */
  private copyAnotherGhost(ctx: GhostContext): void {
    const others = GHOST_ROSTER.filter((g) => g.id !== this.def.id);
    if (others.length === 0) return;
    const pick =
      others[Math.min(others.length - 1, Math.floor(ctx.random() * others.length))];
    const copied = ruleFor(pick.id);
    // A ghost with no rules of its own gives the Mimic nothing to copy.
    if (Object.keys(copied).length === 0) return;
    this.copiedFrom = pick.id;
    this.rule = { ...this.baseRule, ...copied };
    // Copy-carried state belongs to the identity being left, not the one
    // copied: a target binding, curse, age or flame count earned under
    // the old rules must not leak into the new ones. The hunt in flight,
    // if any, keeps its target; everything else starts fresh, exactly as
    // the copied ghost would at the moment it was copied.
    this.bansheeTargetId = null;
    if (this.mode !== 'hunt') this.targetId = null;
    this.enragedState = false;
    this.ageSteps = 0;
    this.ageTimer = 0;
    this.calm = true;
    this.stateTimer = this.rule.stateSeconds ?? 25;
    this.flamesBlown = 0;
    this.curseTimers.clear();
    this.cursedSet.clear();
    this.propsMovedCount = 0;
    this.propHome.clear();
    this.movedPropIds.clear();
    this.ghostMovedProps.clear();
    this.seenSeconds = 0;
    ctx.emit({
      kind: 'ghostEvent',
      pos: this.pos,
      data: { type: 'mimic', ghost: this.def.id, copies: pick.id },
    });
  }

  /**
   * The Phantom walks to a random investigator.
   */
  private walkToRandomPlayer(ctx: GhostContext): void {
    const living = ctx.players.filter((p) => !p.dead);
    if (living.length === 0) return;
    const pick =
      living[Math.min(living.length - 1, Math.floor(ctx.random() * living.length))];
    this.roamTarget.x = pick.pos.x;
    this.roamTarget.y = pick.pos.y;
    this.roamTarget.z = pick.pos.z;
    this.roamTimer = 6;
    // The walk is not undone by the next choice of a room: the ghost is on
    // its way to somebody, and it stays on its way.
    this.walkingToPlayer = true;
    this.repath(ctx, this.roamTarget);
  }

  /**
   * The Jinn takes a quarter of a player's nerve in one go.
   *
   * It takes it from somebody in its room or within three metres of it, and
   * the touch leaves a reading: the EMF needle jumps to 5 for a moment,
   * which is the tell of a ghost that has EMF 5 in its evidence.
   */
  private takeSanityHit(ctx: GhostContext, amount: number): void {
    let victim: PlayerState | null = null;
    let best = Infinity;
    for (const p of ctx.players) {
      if (p.dead) continue;
      const d = dist3D(this.pos, p.pos);
      if (!this.sharesRoom(ctx, p) && d > 3) continue;
      if (d < best) {
        best = d;
        victim = p;
      }
    }
    if (victim === null) return;
    victim.sanity = clamp(victim.sanity - amount, 0, CONFIG.sanity.max);
    // The touch leaves the reading the event announces. Only a ghost whose
    // own evidence includes EMF 5 can leave one, or the board would rule
    // out the ghost that is really in the building.
    const spiked = hasEvidence(this.def, 'emf5');
    if (spiked) pulseEvidence(this.evidence, 'emf', EMF_SPIKE_SECONDS);
    ctx.emit({
      kind: 'sanityDrain',
      pos: victim.pos,
      id: victim.id,
      data: { amount, ghost: this.def.id, applied: true, emf: spiked ? 5 : 0 },
    });
  }

  /** True when the investigator shares the ghost's room. */
  private sharesRoom(ctx: GhostContext, p: PlayerState): boolean {
    const room = roomAt(ctx.level, this.pos);
    if (room === null) return false;
    const other = roomAt(ctx.level, p.pos);
    return other !== null && other.id === room.id;
  }

  /**
   * The Deogen answers the spirit box with heavy breathing.
   *
   * It only answers when it is asked from within a metre, and then only a
   * third of the time: the roll is made once a second, so it is a question
   * asked every second rather than a coin tossed every frame.
   */
  private answerSpiritBox(ctx: GhostContext, chance: number, range: number): void {
    const near = this.env.nearest;
    if (near === null) return;
    if (dist3D(this.pos, near.pos) > range) return;
    if (ctx.random() >= chance) return;
    ctx.emit({
      kind: 'ghostEvent',
      pos: this.pos,
      data: { type: 'spiritbox', ghost: this.def.id, breath: true },
    });
  }

  /* --------------------------------------------------------------- helpers */

  /** The average sanity of the living team, as a 0..1 fraction. */
  private teamSanity01(ctx: GhostContext): number {
    let sum = 0;
    let count = 0;
    for (const p of ctx.players) {
      if (p.dead) continue;
      sum += p.sanity;
      count++;
    }
    if (count === 0) return 1;
    return sum / count / CONFIG.sanity.max;
  }

  /** The living player the ghost is after. */
  private targetPlayer(ctx: GhostContext): PlayerState | null {
    if (this.targetId !== null) {
      for (const p of ctx.players) {
        if (p.id === this.targetId && !p.dead) return p;
      }
    }
    return this.noticedPlayer(ctx);
  }

  /** The player the hunt chases: the lowest sanity first, then the closest. */
  private pickHuntTarget(ctx: GhostContext): PlayerId | null {
    // huntSenseRange does not filter this pick: a hunt begun with everybody
    // beyond it still runs and chases its target. The range gates acquiring
    // a new target mid-hunt (noticedPlayer) and the kill itself.
    // Some ghosts pick one investigator and leave the rest of the team
    // alone — for the whole contract, not just while a target is assigned.
    if (this.rule.onlyTargetsOne && this.bansheeTargetId !== null) {
      for (const p of ctx.players) {
        if (p.id === this.bansheeTargetId && !p.dead) return this.bansheeTargetId;
      }
      // The chosen one is gone without a death path clearing the binding:
      // it lapses, and the pick below binds afresh.
      this.bansheeTargetId = null;
    }
    let best: PlayerState | null = null;
    for (const p of ctx.players) {
      if (p.dead) continue;
      if (!best) {
        best = p;
        continue;
      }
      if (p.sanity < best.sanity) best = p;
      else if (p.sanity === best.sanity) {
        if (dist3D(this.pos, p.pos) < dist3D(this.pos, best.pos)) best = p;
      }
    }
    const picked = best ? best.id : null;
    // A one-target ghost's first hunt pick is the binding, if noticing
    // never got there first.
    if (picked !== null && this.rule.onlyTargetsOne) this.bansheeTargetId = picked;
    return picked;
  }

  /**
   * Whether the ghost wants to hunt right now.
   *
   * Two ways to say yes. The team's average sanity has fallen below the
   * ghost's threshold, or the ghost has been patient long enough and the
   * dice say so.
   */
  private wantsHunt(ctx: GhostContext): boolean {
    const broken = this.teamSanity01(ctx) <= this.huntThresholdFor(ctx);
    // Even a team that has fallen apart gets a breather between hunts. A
    // ghost that came every twenty seconds would be a nuisance rather than
    // a threat, and the night would be one long chase.
    //
    // Two kinds of ghost take no such floor, because their own words say
    // so: one whose breather factor is zero ("hunts with no grace period")
    // and one on a permanent-hunt tier ("never stops hunting"). For them
    // the broken-gap floor does not exist; the patience interval still
    // applies while the team is holding on and they are not permanent.
    const gapFree = this.rule.huntCooldownFactor === 0 || this.permanentHunt();
    const wait =
      this.huntsAtAnySanity() || (gapFree && (broken || this.permanentHunt()))
        ? 0
        : broken || this.permanentHunt()
          ? Math.min(this.huntInterval(ctx), BROKEN_GAP)
          : this.huntInterval(ctx);
    if (this.huntTimer < wait) return false;
    // The Demon can rarely start a hunt at any sanity at all. The dice are
    // rolled once the ghost's patience has run out, never every frame: a
    // ghost that rolled them sixty times a second would hunt all the time.
    // The frequency is the cadence now: it sets how long the ghost waits, and
    // a team that has broken brings it sooner.
    return true;
  }

  /**
   * How long the ghost waits before it comes, in seconds.
   *
   * A patient ghost on an easy contract waits nearly two minutes; a furious
   * one on a hard contract comes inside a minute. A team that is falling
   * apart brings it sooner.
   */
  private huntInterval(ctx: GhostContext): number {
    const frequency = this.def.huntFrequency ?? 0.6;
    const base = 120 - frequency * 50;
    const rattled = 1 - this.teamSanity01(ctx);
    return base * (1 - 0.4 * rattled) * this.huntJitter;
  }

  private beginHunt(ctx: GhostContext, targetId: PlayerId | null): void {
    this.mode = 'hunt';
    // The count of blown-out flames is spent: the hunt it paid for happened.
    // A hunt that the patience alone brought does not spend it.
    if (this.huntsAtAnySanityAfterFlames()) this.flamesBlown = 0;
    this.anySanityHunt = false;
    // The Obambo's hunts started while it is aggressive are short ones, so
    // the length is fixed when the hunt starts and not when it ends.
    const factor = this.rule.huntLengthFactor;
    this.huntLength =
      factor === undefined ? 1 : this.calm ? factor.calm : factor.aggressive;
    this.huntTime = 0;
    this.huntCooldown = 0;
    this.huntTimer = 0;
    // The next wait is a little different every time.
    this.huntJitter = 0.85 + ctx.random() * 0.3;
    this.targetId = targetId ?? this.pickHuntTarget(ctx);
    this.repathCountdown = 0;
    this.heartbeatTimer = 0.4;
    this.screamTimer = 0.8 + ctx.random() * 1.5;
    this.huntThrowTimer = 1.2;
    ctx.emit({
      kind: 'ghostEvent',
      pos: this.pos,
      data: { type: 'huntStart', ghost: this.def.id, sound: this.def.sound.hunt },
    });
  }

  private loseTarget(ctx: GhostContext): void {
    // The Gallu calms down again after a hunt.
    this.enragedState = false;
    this.targetId = null;
    this.mode = 'retreat';
    this.modeTimer = 3 + this.def.aggression * 3;
    this.huntCooldown = this.breather(this.modeTimer + 4);
    this.huntTime = 0;
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    this.chooseRetreatDestination(ctx);
  }

  private kill(ctx: GhostContext, target: PlayerState): void {
    if (this.killed.has(target.id)) return;
    this.killed.add(target.id);
    ctx.emit({
      kind: 'playerDeath',
      pos: target.pos,
      id: target.id,
      data: { ghost: this.def.id, cause: 'hunt', sound: this.def.sound.hunt },
    });
    this.mode = 'retreat';
    this.modeTimer = 4 + this.def.aggression * 4;
    this.huntCooldown = this.breather(this.modeTimer + 6 + ctx.random() * 6);
    this.huntTime = 0;
    this.targetId = null;
    // The bound investigator is dead: the one-target binding ends here.
    if (this.bansheeTargetId === target.id) this.bansheeTargetId = null;
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    this.chooseRetreatDestination(ctx);
  }

  private beginRetreat(ctx: GhostContext): void {
    // The Gallu calms down again after a hunt.
    this.enragedState = false;
    this.mode = 'retreat';
    this.modeTimer = 4 + this.def.aggression * 4;
    this.huntCooldown = this.breather(this.modeTimer + 6 + ctx.random() * 6);
    this.huntTime = 0;
    this.targetId = null;
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    this.chooseRetreatDestination(ctx);
  }

  /**
   * Roaming speed.
   *
   * The ghost speeds up once it has line of sight, and it takes its time
   * about it: the speed climbs over thirteen seconds of being watched. The
   * Aswang climbs faster and tops out lower - 2.53 m/s after 8.7 seconds -
   * and it has a ramp of its own.
   */
  private roamSpeed(): number {
    const ramp = this.rule.speedRamp ?? {
      topSpeed: this.def.speed * LOS_SPEED_BOOST,
      seconds: LOS_SPEED_RAMP_SECONDS,
    };
    // Undetected, a 'target' ghost keeps its far pace whatever the ramp says.
    if (this.rule.huntSpeed === 'target' && this.detectedId === null) {
      return this.rule.farSpeed ?? this.def.speed;
    }
    if (!this.env.observed) return this.def.speed;
    const share = Math.min(1, this.seenSeconds / ramp.seconds);
    return this.def.speed + (ramp.topSpeed - this.def.speed) * share;
  }

  /**
   * Hunt speed.
   *
   * The base is the shared hunt speed; aggression and difficulty push it past
   * what a sprinting player can do. Some ghosts keep their own pace instead,
   * and each of those numbers comes from its own description.
   */
  private huntSpeed(ctx: GhostContext, target: PlayerState | null): number {
    const rule = this.rule;
    const general = this.generalHuntSpeed();

    // The Hantu reads the temperature of the room it is standing in: it is
    // slow in a warm room and quick below freezing.
    if (rule.speedByTemperature !== undefined) {
      const temperature = ctx.roomTemperature
        ? ctx.roomTemperature(this.pos)
        : temperatureAt(ctx.level, this.pos);
      const speed = temperatureSpeed(rule, temperature);
      if (speed !== null) return speed;
    }

    // The Deildegast starts at its top speed and loses a tenth of a metre a
    // second for every prop the investigators have moved.
    if (rule.slowsByPropsMoved !== undefined) {
      return propPenaltySpeed(rule, this.propsMovedCount, this.def.speed, 0.4);
    }

    if (rule.ageing) {
      // The ghosts that age are not the ghosts that keep two paces: they
      // get slower a step at a time as the contract goes on.
      return agedSpeed(rule, this.ageSteps);
    }
    if (rule.states) {
      // The ghost keeps one of two paces, and swaps between them.
      const speed = this.calm ? rule.states.calm.speed : rule.states.aggressive.speed;
      return speed * this.seenBoost();
    }
    if (rule.speedWithLineOfSight) {
      return general * this.seenBoost();
    }
    if (rule.huntSpeed === 'target') {
      // It is slow until it has found somebody, and then it is the fastest
      // thing in the building.
      return this.detectedId !== null
        ? (rule.nearSpeed ?? general)
        : (rule.farSpeed ?? general);
    }
    if (rule.huntSpeed === 'fixed') {
      return this.fixedHuntSpeed(rule, ctx, target, general);
    }
    if (rule.huntSpeed === 'split') {
      const d = target ? dist3D(this.pos, target.pos) : Infinity;
      const near = d <= (rule.closeRange ?? 3);
      return near ? (rule.nearSpeed ?? general) : (rule.farSpeed ?? general);
    }
    if (rule.huntSpeed === 'sanity') {
      // It hunts faster the lower the team's sanity is.
      const s = this.teamSanity01(ctx);
      return general * (0.6 + 0.8 * (1 - s));
    }
    return general;
  }

  /**
   * The speed of a ghost that keeps one pace.
   *
   * Three ghosts keep one pace and each of them keeps it only under its own
   * condition:
   *
   *  - the Dayan keeps 2.25 m/s while the investigator it is chasing is
   *    moving and drops to 1.2 while they stand still,
   *  - the Jinn keeps 2.5 m/s only while it can see somebody from further
   *    than three metres and the power is on,
   *  - the Raiju keeps 2.5 m/s only while there is live equipment near it.
   */
  private fixedHuntSpeed(
    rule: GhostRule,
    ctx: GhostContext,
    target: PlayerState | null,
    general: number,
  ): number {
    const pace = rule.huntSpeedValue ?? general;
    switch (rule.fixedSpeedCondition) {
      case 'targetStill': {
        const victim = target ?? this.env.nearest;
        if (victim === null) return pace;
        if (dist3D(this.pos, victim.pos) > (rule.closeRange ?? 10)) return pace;
        // Standing still is a speed of its own: the player state carries no
        // velocity, so the ghost works it out from frame to frame.
        const speed = this.playerSpeeds.get(victim.id) ?? 0;
        return speed <= 0.2 ? (rule.nearSpeed ?? pace) : pace;
      }
      case 'seesFar': {
        if (!this.powerOn(ctx)) return general;
        const seen = ctx.players.some(
          (p) =>
            !p.dead &&
            dist3D(this.pos, p.pos) > (rule.closeRange ?? 3) &&
            this.canSee(ctx.level, p),
        );
        return seen ? pace : general;
      }
      case 'nearElectronics': {
        const live = ctx.players.some(
          (p) =>
            !p.dead &&
            p.carrying !== null &&
            dist3D(this.pos, p.pos) <= (rule.closeRange ?? 10),
        );
        return live ? pace : general;
      }
      default:
        return pace;
    }
  }

  /**
   * True when the investigator is looking straight at the ghost.
   *
   * The Phantom bleeds the sanity of anybody who looks at it while it is
   * manifesting, so the ghost has to know who is looking.
   */
  private watchedBy(ctx: GhostContext, p: PlayerState): boolean {
    if (!hasLineOfSight(ctx.level, p.pos, this.pos)) return false;
    return inViewCone(p, this.pos);
  }

  /** True when the investigator can see the ghost. */
  private canSee(level: LevelData, p: PlayerState): boolean {
    const eye: Vec3 = {
      x: p.pos.x,
      y: p.pos.y + CONFIG.world.playerHeight * 0.9,
      z: p.pos.z,
    };
    return hasLineOfSight(level, eye, this.pos);
  }

  /**
   * True when the building has its power on.
   *
   * The real game has a fuse box in the utility room; this one has the lights
   * it feeds. A building with no light burning has no power, and the Hantu's
   * freezing breath and the Jinn's speed both depend on it.
   */
  private powerOn(ctx: GhostContext): boolean {
    for (const light of ctx.level.lights) {
      if (light.intensity > 0.05) return true;
    }
    return false;
  }

  /** How much faster the ghost hunts while an investigator can see it. */
  private seenBoost(): number {
    if (!this.rule.speedWithLineOfSight) return 1;
    return this.env.observed ? this.rule.speedWithLineOfSight : 1;
  }

  /**
   * The hunt-threshold push while this ghost is enraged.
   *
   * One state machine: the same enraged state that lets it walk over salt
   * without disturbing it also brings the hunt sooner. No push while calm,
   * whatever the team is carrying.
   */
  private ragePush(): number {
    if (!this.enragedState) return 0;
    return this.rule.ragesWithTools?.thresholdPush ?? 0;
  }

  /** The hunt speed every ghost shares, before its own rules change it. */
  private generalHuntSpeed(): number {
    const base = CONFIG.ghost.huntSpeed;
    const scale = 1 + 0.55 * this.def.aggression;
    const tier = 0.95 + 0.05 * this.def.difficulty;
    return base * scale * tier;
  }

  /** The sanity at which this ghost starts hunting. */
  private huntThresholdFor(ctx: GhostContext): number {
    let raw: number;
    // The ghosts that keep two states hunt at a different sanity in each.
    if (this.rule.states) {
      const base = this.calm
        ? this.rule.states.calm.threshold
        : this.rule.states.aggressive.threshold;
      raw = Math.max(0, base - this.ragePush());
    } else if (this.rule.ageing) {
      // The ghosts that age hunt at a lower sanity as they age.
      raw = agedThreshold(this.rule, this.ageSteps);
    } else if (this.rule.huntThresholdInLight !== undefined && this.env.areaLit) {
      // Some ghosts hunt harder in a lit room.
      raw = this.rule.huntThresholdInLight;
    } else if (
      this.rule.huntThresholdWhileTalking !== undefined &&
      this.someoneTalkingHere(ctx)
    ) {
      // The Yokai hears a room that is being talked in.
      raw = this.rule.huntThresholdWhileTalking;
    } else if (
      this.rule.huntThresholdWhileSprinting !== undefined &&
      this.someoneSprintingNear(ctx)
    ) {
      // The Kormos hunts at 70 percent while somebody is sprinting near it: it
      // hears the sprinting long before it sees anybody.
      raw = this.rule.huntThresholdWhileSprinting;
    } else if (
      this.rule.huntThresholdWithEquipment !== undefined &&
      this.equipmentNearby(ctx)
    ) {
      // The Raiju hunts at 65 percent while the team has its equipment out.
      raw = this.rule.huntThresholdWithEquipment;
    } else if (this.huntsAtAnySanity()) {
      // The Onryo hunts at any sanity once it has put out its third flame. The
      // count is the flames the ghost itself blew out, not the deaths: the
      // deaths only make it blow the flames out more often.
      raw = 1;
    } else {
      raw = Math.max(0, this.def.huntSanityThreshold - this.ragePush());
    }
    // The tier bonus is the final additive step on every path above, so a
    // conditional ghost feels the tier exactly like a plain one instead
    // of silently ignoring it. The roster threshold stays the journal's
    // base number; this is where the tier lifts it.
    const bonus = this.def.tier?.huntThresholdBonus ?? 0;
    return Math.min(1, Math.max(0, raw + bonus));
  }

  /** What holds this ghost back from starting a hunt. */
  private canStartHunt(ctx: GhostContext): boolean {
    // A lit flame close by holds some ghosts off.
    const flame = this.rule.blockedByFlame;
    if (flame !== undefined) {
      for (const light of ctx.level.lights) {
        if (light.intensity <= 0.05) continue;
        // Only a flame holds the ghost off. A lamp fitting is not a flame,
        // and the Onryo is not afraid of an ordinary light.
        if (light.flame !== true) continue;
        const d = Math.hypot(light.pos.x - this.pos.x, light.pos.z - this.pos.z);
        if (d <= flame) return false;
      }
    }
    // Some ghosts will not hunt a room that has somebody in it.
    if (this.rule.cannotHuntSameRoom && this.playerInSameRoom(ctx)) return false;
    return true;
  }

  /**
   * True when somebody is talking in the room the ghost is standing in.
   *
   * The ghost cannot hear who is speaking on its own, so the voice state
   * comes in on the context and the room decides whether it counts.
   */
  private someoneTalkingHere(ctx: GhostContext): boolean {
    const speaking = ctx.speaking;
    if (!speaking || speaking.size === 0) return false;
    const room = roomAt(ctx.level, this.pos);
    if (!room) return false;
    for (const p of ctx.players) {
      if (p.dead) continue;
      if (!speaking.has(p.id)) continue;
      const other = roomAt(ctx.level, p.pos);
      if (other && other.id === room.id) return true;
    }
    return false;
  }

  /**
   * True when somebody is sprinting near the ghost.
   *
   * The Kormos hears a sprinting investigator a long way off, and it comes
   * for them at a lower nerve than usual.
   */
  private someoneSprintingNear(ctx: GhostContext): boolean {
    for (const p of ctx.players) {
      if (p.dead || !p.sprint) continue;
      if (dist3D(this.pos, p.pos) <= 20) return true;
    }
    return false;
  }

  /**
   * True when the team has its equipment out near the ghost.
   *
   * The Raiju hunts at 65 percent while the investigators are working, and
   * it moves at 2.5 m/s while there is live equipment near it.
   */
  private equipmentNearby(ctx: GhostContext): boolean {
    const carrying = ctx.carrying;
    for (const p of ctx.players) {
      if (p.dead) continue;
      const tool = carrying?.get(p.id) ?? p.carrying;
      if (tool === null || tool === undefined) continue;
      if (dist3D(this.pos, p.pos) <= 10) return true;
    }
    return false;
  }

  /** True when an investigator shares the ghost's room. */
  private playerInSameRoom(ctx: GhostContext): boolean {
    const room = roomAt(ctx.level, this.pos);
    if (!room) return false;
    for (const p of ctx.players) {
      if (p.dead) continue;
      const other = roomAt(ctx.level, p.pos);
      if (other && other.id === room.id) return true;
    }
    return false;
  }

  /**
   * The investigator the ghost has noticed.
   *
   * A ghost that hunts by sound hears a sprinting player much further away than
   * a crouching one, so the closest investigator is not always the one it goes
   * for.
   */
  private noticedPlayer(ctx: GhostContext): PlayerState | null {
    let reach = this.rule.stalkRange ?? STALK_RANGE;
    // The Yokai can only hear voices and electronics within a short radius
    // once the hunt has started.
    if (this.mode === 'hunt' && this.rule.huntSenseRange !== undefined) {
      reach = Math.min(reach, this.rule.huntSenseRange);
    }
    if (!this.rule.sense || this.rule.sense === 'sight') {
      const near = this.env.nearest;
      if (!near) return null;
      return dist3D(this.pos, near.pos) <= reach ? near : null;
    }
    let best: PlayerState | null = null;
    let bestDist = Infinity;
    for (const p of ctx.players) {
      if (p.dead) continue;
      const d = dist3D(this.pos, p.pos);
      if (d > reach) continue;
      if (d > senseRangeFor(this.rule, p)) continue;
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  /**
   * True when the ghost has put out enough flames to hunt at any sanity.
   *
   * The Onryo counts the flames it blows out, and every third one lets it
   * come for the team whatever their nerve is doing.
   */
  private huntsAtAnySanity(): boolean {
    if (this.anySanityHunt) return true;
    return this.huntsAtAnySanityAfterFlames();
  }

  /**
   * True when the ghost has put out enough flames to buy a hunt at any
   * sanity. The count is the flames the ghost itself blew out.
   */
  private huntsAtAnySanityAfterFlames(): boolean {
    const after = this.rule.huntsAtAnySanityAfterFlames;
    return after !== undefined && this.flamesBlown >= after;
  }

  /**
   * True when a raised crucifix covers the ghost.
   *
   * The crucifix is the one tool that stops a ghost outright: it cannot come
   * any closer, and it cannot kill.
   */
  private heldByCrucifix(ctx: GhostContext): boolean {
    // A crucifix raised by anybody holds the ghost off, not only the one the
    // ghost happens to be standing next to.
    for (const spot of ctx.protectedSpots ?? []) {
      const d = Math.hypot(spot.pos.x - this.pos.x, spot.pos.z - this.pos.z);
      if (d <= spot.radius * (this.rule.crucifixRadiusFactor ?? 1)) return true;
    }
    if (!ctx.protectedAt) return false;
    const factor = this.rule.crucifixRadiusFactor ?? 1;
    // The local investigator's own crucifix is measured from where it was
    // raised, exactly like every other ghost measures it. The investigator
    // standing somewhere else now does not move the protection: the Demon's
    // longer reach used to be measured from the player's current position,
    // so walking away kept the Demon's protection and lost everyone else's.
    const holder = ctx.protectedHolder;
    const radius = ctx.protectedRadius;
    if (factor !== 1 && holder && radius !== undefined && radius > 0) {
      const d = Math.hypot(holder.x - this.pos.x, holder.z - this.pos.z);
      return d <= radius * factor;
    }
    return ctx.protectedAt(this.pos);
  }

  private maxHuntTime(): number {
    const base = 22 + this.def.aggression * 10 + this.def.difficulty * 2;
    return base * this.huntLength;
  }

  /** How often the ghost works the world over. */
  private eventInterval(): number {
    const base =
      CONFIG.ghost.throwCooldownSec *
      (1.35 - 0.7 * this.def.aggression) *
      (1.15 - 0.05 * this.def.difficulty);
    // The tier divides the interval: a harder contract has the ghost
    // throwing and flickering the lights more often.
    const frequency = this.def.tier?.eventFrequency ?? 1;
    let interval = base / Math.max(0.1, frequency);
    // The Banshee sings more often than the other ghosts, and the Mare
    // breaks the bulbs more often than the other ghosts.
    const own = this.rule.eventFrequencyFactor ?? 1;
    if (own !== 1) interval /= own;
    // The Oni is more active the closer the investigators are.
    if (this.rule.moreActiveNearPlayers === true) {
      const near = this.env.nearestDist;
      if (near <= 12) interval *= 0.5;
      else if (near <= 20) interval *= 0.75;
    }
    // The Thaye works the world over less and less as it ages: it is slow
    // and quiet once it has aged.
    if (this.rule.ageing !== undefined) interval *= 1 + this.ageSteps * 0.15;
    // A ghost that has just been smoked out stays where it is for a while.
    if (this.time < this.quietUntil) interval *= 2;
    return interval;
  }

  /**
   * True when the tier says the ghost never stops hunting.
   */
  private permanentHunt(): boolean {
    return this.def.tier?.permanentHunt === true;
  }

  /**
   * The breather the ghost takes after a hunt.
   *
   * A tier that says the ghost never stops hunting takes none at all: the
   * next hunt may start as soon as the patience floor allows it.
   */
  private breather(seconds: number): number {
    if (this.permanentHunt()) return 0;
    // The Aswang hunts with no grace period at all, and the Demon takes a
    // short one.
    const factor = this.rule.huntCooldownFactor;
    return factor === undefined ? seconds : seconds * factor;
  }

  /* ----------------------------------------------------------- navigation */

  private repath(ctx: GhostContext, target: Vec3): void {
    this.pathTarget.x = target.x;
    this.pathTarget.y = target.y;
    this.pathTarget.z = target.z;
    const found = ctx.findPath(this.pos, this.pathTarget);
    this.path = found && found.length > 0 ? found : EMPTY_PATH;
    this.pathIndex = 0;
    this.pathExhausted = this.path.length === 0;
    this.repathCountdown = 0;
  }

  private repathIfNeeded(
    dt: number,
    ctx: GhostContext,
    target: Vec3,
    interval: number,
  ): void {
    this.repathCountdown -= dt;
    if (this.repathCountdown <= 0 || this.pathExhausted) {
      this.repath(ctx, target);
      this.repathCountdown = interval;
    }
  }

  private moveAlongPath(dt: number, ctx: GhostContext, speed: number): void {
    if (speed <= 0) return;
    const beforeX = this.pos.x;
    const beforeZ = this.pos.z;
    if (this.path.length === 0) {
      steerTo(this.pos, this.pathTarget, speed, dt);
    } else {
      this.pathIndex = advancePath(this.path, this.pathIndex, this.pos, speed, dt);
      if (this.pathIndex >= this.path.length) {
        this.path = EMPTY_PATH;
        this.pathIndex = 0;
        this.pathExhausted = true;
      }
    }
    const dx = this.pos.x - beforeX;
    const dz = this.pos.z - beforeZ;
    const moved = Math.hypot(dx, dz);
    if (moved > 1e-4) {
      this.yaw = Math.atan2(-dx, -dz);
      this.footstep(ctx, moved);
    }
    void ctx;
  }

  /**
   * The ghost's footsteps.
   *
   * A ghost that hunts silently gives the player nothing to hear and nothing
   * to be afraid of. The steps are counted by the distance walked, so they
   * land with the movement and slow down when the ghost does.
   */
  private footstep(ctx: GhostContext, moved: number): void {
    // The Wraith cannot be tracked by its footsteps: it makes none at all.
    if (this.rule.silentFootsteps === true) return;
    this.stepDistance += moved;
    if (this.stepDistance < 0.85) return;
    this.stepDistance = 0;
    const room = roomAt(ctx.level, this.pos);
    ctx.emit({
      kind: 'footstep',
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      // The ghost's own step, not the investigator's: the engine has a
      // heavier sound for it, and the player is meant to tell them apart.
      data: {
        ghost: this.def.id,
        surface: room?.surface ?? 'wood',
        sound: 'ghost_footstep',
      },
    });
  }

  /**
   * The rooms the building says its ghost prefers.
   *
   * A host that knows which building it is hands its own list over on the
   * context, and that list is the answer. Otherwise the building is asked
   * what it is: the level carries the rooms it was built from, and the map
   * whose rooms they are says which rooms the ghost prefers there. A
   * building that cannot be worked out has nothing to say, and the ghost's
   * own rooms are the answer.
   */
  private roomsItPrefers(ctx: GhostContext): readonly string[] {
    const given = ctx.activityRooms;
    if (given !== undefined && given.length > 0) return given;
    if (this.buildingRooms === null) {
      this.buildingRooms = buildingActivityRooms(ctx.level);
    }
    return this.buildingRooms.rooms;
  }

  /** Drifts to a room the players recently visited, or a room it likes. */
  private chooseRoamDestination(ctx: GhostContext): void {
    const level: LevelData = ctx.level;
    const rooms = level.rooms;
    if (rooms.length === 0) {
      this.roamTarget.x = level.vanSpawn.x;
      this.roamTarget.y = level.vanSpawn.y;
      this.roamTarget.z = level.vanSpawn.z;
      return;
    }

    // Players pull the ghost towards the rooms they have just been in,
    // unless it is the ghost that keeps to the room it likes.
    const followsPlayers = this.rule.staysNearFavouriteRoom !== true;
    if (followsPlayers && ctx.random() < 0.55 && this.roomVisits.size > 0) {
      let bestId = '';
      let bestTime = -Infinity;
      for (const [id, t] of this.roomVisits) {
        if (t >= bestTime) {
          bestTime = t;
          bestId = id;
        }
      }
      for (const r of rooms) {
        if (r.id === bestId) {
          roomCentre(r, this.roamTarget);
          return;
        }
      }
    }

    // Otherwise it hangs out in the kind of room it prefers: the building's
    // own rooms when the building says so, and the ghost's own rooms when
    // it does not. One rule, so the ghost and the contract that promised it
    // a room are talking about the same room.
    const preferred = this.roomsItPrefers(ctx);
    const matches: string[] = [];
    for (const r of rooms) {
      if (isPreferredRoom(this.def, r.type, preferred)) matches.push(r.id);
    }
    if (matches.length > 0) {
      const pick =
        matches[
          Math.min(matches.length - 1, Math.floor(ctx.random() * matches.length))
        ];
      for (const r of rooms) {
        if (r.id === pick) {
          roomCentre(r, this.roamTarget);
          return;
        }
      }
    }

    const any =
      rooms[Math.min(rooms.length - 1, Math.floor(ctx.random() * rooms.length))];
    roomCentre(any, this.roamTarget);
  }

  /** Picks the room that is furthest away so the ghost can run from the players. */
  private chooseRetreatDestination(ctx: GhostContext): void {
    const rooms = ctx.level.rooms;
    if (rooms.length === 0) {
      this.roamTarget.x = ctx.level.vanSpawn.x;
      this.roamTarget.y = ctx.level.vanSpawn.y;
      this.roamTarget.z = ctx.level.vanSpawn.z;
      return;
    }
    const anchor = this.env.nearest;
    let bestId = '';
    let bestScore = -Infinity;
    for (const r of rooms) {
      const cx = (r.rect.minX + r.rect.maxX) * 0.5;
      const cz = (r.rect.minZ + r.rect.maxZ) * 0.5;
      const d = anchor ? Math.hypot(cx - anchor.pos.x, cz - anchor.pos.z) : 0;
      const score = d + ctx.random() * 3;
      if (score > bestScore) {
        bestScore = score;
        bestId = r.id;
      }
    }
    for (const r of rooms) {
      if (r.id === bestId) {
        roomCentre(r, this.roamTarget);
        return;
      }
    }
  }

  /** Remembers which room every player was last seen in. */
  private trackVisits(ctx: GhostContext): void {
    for (const p of ctx.players) {
      if (p.dead) continue;
      const room = roomAt(ctx.level, p.pos);
      const id = room ? room.id : '';
      const prev = this.playerRooms.get(p.id);
      if (prev !== id) {
        this.playerRooms.set(p.id, id);
        if (id !== '') this.roomVisits.set(id, this.time);
      }
    }
  }

  /** Looks for a spot the target cannot see. */
  private moveToHidePoint(dt: number, ctx: GhostContext, target: PlayerState): void {
    const eye: Vec3 = {
      x: target.pos.x,
      y: target.pos.y + CONFIG.world.playerHeight * 0.9,
      z: target.pos.z,
    };
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < HIDE_POINTS.length; i++) {
      const angle = (i / HIDE_POINTS.length) * Math.PI * 2 + ctx.random() * 0.6;
      const radius = 3 + ctx.random() * 5;
      const p = HIDE_POINTS[i];
      p.x = this.pos.x + Math.cos(angle) * radius;
      p.y = this.pos.y;
      p.z = this.pos.z + Math.sin(angle) * radius;
      if (hasLineOfSight(ctx.level, eye, p)) continue;
      const d =
        (p.x - this.pos.x) * (p.x - this.pos.x) +
        (p.z - this.pos.z) * (p.z - this.pos.z);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return;
    const hide = HIDE_POINTS[bestIdx];
    const beforeX = this.pos.x;
    const beforeZ = this.pos.z;
    steerTo(this.pos, hide, this.def.speed * 0.6 * this.slow, dt);
    const dx = this.pos.x - beforeX;
    const dz = this.pos.z - beforeZ;
    if (dx * dx + dz * dz > 1e-9) this.yaw = Math.atan2(-dx, -dz);
  }

  /* ------------------------------------------------------------- ambience */

  private tickAmbientEvent(dt: number, ctx: GhostContext): void {
    this.eventTimer -= dt;
    if (this.eventTimer > 0) return;
    this.eventTimer = this.eventInterval();

    // The Shade will not work the world over, and will not touch the fuse
    // box, while an investigator is in its room.
    if (this.rule.cannotHuntSameRoom === true && this.playerInSameRoom(ctx)) {
      return;
    }

    const n = fillEventPool(this.def, ctx, this.pos, this.eventPool);
    if (n === 0) return;
    const kind = this.eventPool[Math.min(n - 1, Math.floor(ctx.random() * n))];
    const acted = performEvent(
      kind,
      this.def,
      ctx,
      this.pos,
      this.evidence,
      this.env.nearest,
    );

    // The props the ghost itself shifts are not the investigators' doing, so
    // they do not count against the Deildegast.
    if (acted !== null && (kind === 'objectMove' || kind === 'airball')) {
      this.ghostMovedProps.add(acted);
    }

    // The Obake wipes the prints that are already on the doors whenever it
    // touches something, and for a while after it there are none at all.
    const prints = this.rule.fingerprints;
    if (acted !== null && prints !== undefined) {
      eraseFingerprints(this.evidence, prints.eraseSeconds);
      for (const rt of this.playerEvidence.values()) {
        eraseFingerprints(rt, prints.eraseSeconds);
      }
    }

    if (acted !== null && this.mode !== 'hunt') {
      this.resumeMode = this.mode;
      this.mode = 'event';
      // It stays out for a moment so the investigators can see it manifest:
      // the ghost event is one of the two times it has a body.
      this.modeTimer = 1.5;
    }
  }

  /* -------------------------------------------------------------- snapshot */

  /**
   * How strongly the ghost is resolved right now, 0..1.
   *
   * The rules live in ./presence.ts, because the same rule decides what the
   * player sees and what the inspector checks:
   *
   *   - a ghost that has just been filmed is gone,
   *   - a hunting ghost and a ghost performing an event manifest,
   *   - a ghost that is held still keeps the mode it was held in, so a
   *     pinned hunter still has a body,
   *   - the Goryo is found by a camera and by nothing else,
   *   - a ghost that walks the building has no body: only the D.O.T.S.
   *     silhouette in the torch beam finds it.
   */
  private computeResolution(ctx: GhostContext): number {
    return resolveVisibility({
      mode: this.mode,
      // The mode underneath the hold. A ghost pinned by the beam keeps the
      // hunt it was in, and the hunt is what says whether it has a body:
      // without this the Onryo went from a hunter on the screen to nothing
      // the moment the beam touched it.
      heldMode: this.mode === 'frozen' ? this.resumeMode : null,
      beam: this.beamOnGhost(ctx),
      distance: this.distanceToPlayer(ctx),
      areaLit: this.env.areaLit,
      camera: this.cameraOnGhost(ctx),
      vanished: this.vanishSecondsLeft > 0 || this.huntVanishLeft > 0,
      hasSilhouette: hasSilhouette(this.def),
      rule: this.rule,
    });
  }

  /**
   * How well the torch is on the ghost, 0..1.
   *
   * The beam is a cone, so the ghost is more or less lit rather than lit or
   * unlit. That difference is the fade, and it is what stops the ghost
   * strobing on the rim of the beam.
   */
  private beamOnGhost(ctx: GhostContext): number {
    let best = 0;
    for (const p of ctx.players) {
      if (p.dead || !p.flashlightOn) continue;
      const strength = beamStrength(p, this.pos);
      if (strength > best) best = strength;
    }
    // The host knows whether the torch in the player's hand is on the ghost.
    // It answers yes or no, so it is only used when the investigators cannot
    // say for themselves.
    if (best === 0 && ctx.torchOnGhost === true) best = 0.75;
    return best;
  }

  /**
   * True when an investigator holding a camera can see the ghost.
   *
   * The camera is a pair of eyes of its own, so it needs no torch and nobody
   * standing next to it - but it does need to be able to see the ghost.
   */
  private cameraOnGhost(ctx: GhostContext): boolean {
    const carrying = ctx.carrying;
    for (const p of ctx.players) {
      if (p.dead) continue;
      const tool = carrying?.get(p.id) ?? p.carrying;
      if (tool !== 'camera') continue;
      const eye: Vec3 = {
        x: p.pos.x,
        y: p.pos.y + CONFIG.world.playerHeight * 0.9,
        z: p.pos.z,
      };
      if (hasLineOfSight(ctx.level, eye, this.pos)) return true;
    }
    return false;
  }

  /** Distance from the ghost to the player the view follows. */
  private distanceToPlayer(ctx: GhostContext): number {
    const player = ctx.playerPos;
    if (player !== undefined) return dist3D(this.pos, player);
    return this.env.nearestDist;
  }

  private computeActivity(): number {
    switch (this.mode) {
      case 'hunt':
        return 1;
      case 'stalk':
        return 0.45;
      case 'event':
        return 0.65;
      case 'retreat':
        return 0.3;
      case 'frozen':
        return 0.05;
      case 'roam':
      default:
        return 0.15;
    }
  }
}

/**
 * Whether a video camera can see the ghost right now.
 *
 * A camera is a pair of eyes of its own: it needs no torch and nobody
 * standing next to it. What stops it is the ghost. A ghost that has just been
 * photographed or filmed drops out of the picture until it comes back, and
 * that is the Phantom's tell: the real game photographs it, and photographing
 * it is what makes it vanish.
 *
 * The equipment layer cannot see the ghost controller, so the host works the
 * answer out here and hands the equipment a plain boolean:
 * `ghostVisibleToCamera` on the equipment context.
 */
export function isVisibleToCamera(controller: GhostController): boolean {
  return controller.vanishSeconds <= 0;
}

/**
 * Tells the ghost it was blinded by incense at a position.
 * Used by the smudge tool; the ghost sulks for a moment and stops hunting.
 */
/**
 * How long a smudge holds the ghost still, in seconds: the burn's own
 * blindness scaled by the ghost rule's resistance. The ONE fold, shared
 * by `blind` above and by the contract generator's smudge proof, so a
 * proof can never promise a hold the game does not give.
 */
export function smudgeStunSeconds(seconds: number, rule: GhostRule): number {
  return seconds * (rule.smudgeResist ?? 1);
}

export function applySmudge(controller: GhostController, pos: Vec3, seconds = 6): void {
  BRAINS.get(controller)?.blind(pos, seconds);
}
