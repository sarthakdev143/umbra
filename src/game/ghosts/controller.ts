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
  pulseEvidence,
  updateEvidence,
  type EvidenceRuntime,
} from './evidence.js';
import {
  drainSanity,
  evaluateEnvironment,
  fillEventPool,
  movementBlock,
  performEvent,
  preferredRoomTypes,
  teleport,
  type GhostEnvironment,
  type GhostEventKind,
} from './behaviours.js';
import {
  advancePath,
  dist3D,
  hasLineOfSight,
  nearestLight,
  normaliseRoomType,
  roomAt,
  roomCentre,
  steerTo,
} from './util.js';
import { createTellRuntime, tickTells, type TellRuntime } from './tells.js';
import {
  agedSpeed,
  agedThreshold,
  ageStepsToOldest,
  ruleFor,
  senseRangeFor,
  type GhostRule,
} from './rules.js';

/** How close a player has to be before the ghost starts stalking them. */
const STALK_RANGE = 12;
/** How far the ghost drifts before it gives up on a target. */
const STALK_LEAVE = 18;
/** How close the ghost comes while it waits for the team to break. */
const STALK_HOLD = 8;
/** The live game speeds a ghost up to 1.65x once it has line of sight. */
const LOS_SPEED_BOOST = 1.65;
/** The ghost keeps still for a moment after the torch moves off it. */
const FREEZE_HOLD = 0.4;
/** Close enough to spot the ghost out of the corner of your eye, in metres. */
const NEAR_SIGHT = 4;
/** Close enough to a lamp for the light to give the ghost away, in metres. */
const NEAR_LIGHT = 4;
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
  /** The rules that make this ghost behave unlike the others. */
  private readonly rule: GhostRule;

  private mode: GhostMode = 'roam';
  private resumeMode: GhostMode = 'roam';
  private readonly pos: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private targetId: PlayerId | null = null;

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
  /** Cooldown state for the three witnessed tells. */
  private readonly tells: TellRuntime = createTellRuntime();
  /** The context of the current frame; it carries what the player can see. */
  private ctx: GhostContext;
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

  /** Bookkeeping. */
  private forcedHunt = false;
  private readonly killed = new Set<PlayerId>();
  private readonly sanityEventTimers = new Map<PlayerId, number>();
  private readonly roomVisits = new Map<string, number>();
  private readonly playerRooms = new Map<PlayerId, string>();
  private readonly eventPool: GhostEventKind[] = [
    'objectThrow',
    'objectMove',
    'lightFlicker',
    'door',
    'writing',
    'saltSteal',
    'spiritbox',
    'scream',
  ];
  private time = 0;

  constructor(def: GhostDef, ctx: GhostContext) {
    this.def = def;
    this.ghostId = def.id;
    this.rule = ruleFor(def.id);
    this.snapshot.id = def.id;
    this.ctx = ctx;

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
  }

  /* ------------------------------------------------------------- public API */

  update(dt: number, ctx: GhostContext): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.time += dt;
    this.ctx = ctx;

    // The clock on the disappearance a ghost gets when it is filmed.
    if (this.vanishSecondsLeft > 0) this.vanishSecondsLeft -= dt;

    this.trackVisits(ctx);
    evaluateEnvironment(ctx, this.pos, this.env);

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
      if (this.mode !== 'frozen') {
        this.resumeMode = this.mode;
        this.mode = 'frozen';
      }
    } else if (block !== null) {
      if (this.mode !== 'frozen') {
        this.resumeMode = this.mode;
        this.mode = 'frozen';
      }
    } else if (this.mode === 'frozen' && this.freezeHold <= 0) {
      this.mode = this.resumeMode;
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
        } else if (this.huntsAtAnySanity()) {
          // The hunt the third flame paid for was stopped by a crucifix or by
          // a flame. The real game spends the count when the ghost tries, so
          // it has to put out three more flames before it comes again.
          this.flamesBlown = 0;
        }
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
    );

    this.snapshot.mode = this.mode;
    this.snapshot.pos.x = this.pos.x;
    this.snapshot.pos.y = this.pos.y;
    this.snapshot.pos.z = this.pos.z;
    this.snapshot.yaw = this.yaw;
    this.snapshot.visible = this.computeVisible();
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

  setTarget(id: PlayerId | null): void {
    this.targetId = id;
  }

  forceHunt(): void {
    this.forcedHunt = true;
  }

  onPlayerDeath(id: PlayerId): void {
    this.killed.add(id);
    if (this.targetId === id) this.targetId = null;
    if (this.mode === 'hunt') {
      this.mode = 'retreat';
      this.modeTimer = 4;
      this.huntCooldown = this.permanentHunt() ? 0 : 10;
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

  get huntThreshold(): number {
    return this.huntThresholdFor(this.ctx);
  }

  /** Incense blinds the ghost for a moment. */
  blind(pos: Vec3, seconds = 6): void {
    pulseEvidence(this.evidence, 'smudge', 4);
    this.stunTimer = seconds * (this.rule.smudgeResist ?? 1);
    this.mode = 'frozen';
    this.resumeMode = 'roam';
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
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

    if (!this.rule.saltImmune) {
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
      this.targetId = near.id;
      this.mode = 'stalk';
      return;
    }

    this.roamTimer -= dt;
    if (this.roamTimer <= 0 || this.pathExhausted) {
      this.chooseRoamDestination(ctx);
      this.roamTimer = 3 + ctx.random() * 4;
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
      this.moveAlongPath(dt, ctx, this.def.speed * 0.8 * this.slow);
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

    if (!held && d <= CONFIG.ghost.killRange) {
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
    drainSanity(def, ctx, dt, this.pos, this.sanityEventTimers);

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
    // Some ghosts pick one investigator and leave the rest of the team alone.
    if (this.rule.onlyTargetsOne && this.targetId !== null) {
      for (const p of ctx.players) {
        if (p.id === this.targetId && !p.dead) return this.targetId;
      }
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
    return best ? best.id : null;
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
    // A tier that says the ghost never stops hunting takes that floor even
    // when the team is holding on: it comes at the floor cadence whatever
    // the investigators' nerve is doing.
    const wait = this.huntsAtAnySanity()
      ? 0
      : broken || this.permanentHunt()
        ? Math.min(this.huntInterval(ctx), BROKEN_GAP)
        : this.huntInterval(ctx);
    if (this.huntTimer < wait) return false;
    // The dice used to be rolled every frame, so the ghost came within a
    // frame of its patience running out whatever the difficulty said. The
    // frequency is the cadence now: it sets how long the ghost waits, and a
    // team that has broken brings it sooner.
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
    if (this.huntsAtAnySanity()) this.flamesBlown = 0;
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
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    this.chooseRetreatDestination(ctx);
  }

  private beginRetreat(ctx: GhostContext): void {
    this.mode = 'retreat';
    this.modeTimer = 4 + this.def.aggression * 4;
    this.huntCooldown = this.breather(this.modeTimer + 6 + ctx.random() * 6);
    this.huntTime = 0;
    this.targetId = null;
    this.path = EMPTY_PATH;
    this.pathIndex = 0;
    this.chooseRetreatDestination(ctx);
  }

  /** Roaming speed: the ghost speeds up once it has line of sight. */
  private roamSpeed(): number {
    return this.def.speed * (this.env.observed ? LOS_SPEED_BOOST : 1);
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
    if (rule.huntSpeed === 'fixed') {
      // A ghost that keeps one pace slows down while its victim stands still.
      if (rule.nearSpeed !== undefined && target && !target.sprint && !target.crouch) {
        return rule.nearSpeed;
      }
      return rule.huntSpeedValue ?? general;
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

  /** How much faster the ghost hunts while an investigator can see it. */
  private seenBoost(): number {
    if (!this.rule.speedWithLineOfSight) return 1;
    return this.env.observed ? this.rule.speedWithLineOfSight : 1;
  }

  /**
   * The extra push the team's tools give some ghosts.
   *
   * A crucifix, incense or salt in the investigators' hands angers a few of
   * them, and they hunt sooner for it.
   */
  private toolEnrage(ctx: GhostContext): number {
    const push = this.rule.enragedByTools;
    if (!push) return 0;
    const carried = ctx.carrying ?? new Map<PlayerId, string>();
    for (const tool of carried.values()) {
      if (tool === 'crucifix' || tool === 'smudge' || tool === 'salt') return push;
    }
    return 0;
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
    // The ghosts that keep two states hunt at a different sanity in each.
    if (this.rule.states) {
      const base = this.calm
        ? this.rule.states.calm.threshold
        : this.rule.states.aggressive.threshold;
      return Math.max(0, base - this.toolEnrage(ctx));
    }
    // The ghosts that age hunt at a lower sanity as they age.
    if (this.rule.ageing) {
      return agedThreshold(this.rule, this.ageSteps);
    }
    // Some ghosts hunt harder in a lit room.
    if (this.rule.huntThresholdInLight !== undefined && this.env.areaLit) {
      return this.rule.huntThresholdInLight;
    }
    // The Yokai hears a room that is being talked in.
    if (
      this.rule.huntThresholdWhileTalking !== undefined &&
      this.someoneTalkingHere(ctx)
    ) {
      return this.rule.huntThresholdWhileTalking;
    }
    // The Onryo hunts at any sanity once it has put out its third flame. The
    // count is the flames the ghost itself blew out, not the deaths: the
    // deaths only make it blow the flames out more often.
    if (this.huntsAtAnySanity()) return 1;
    return Math.max(0, this.def.huntSanityThreshold - this.toolEnrage(ctx));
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
    const reach = this.rule.stalkRange ?? STALK_RANGE;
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
    const player = ctx.playerPos;
    const radius = ctx.protectedRadius;
    if (factor !== 1 && player && radius !== undefined && radius > 0) {
      const d = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
      return d <= radius * factor;
    }
    return ctx.protectedAt(this.pos);
  }

  private maxHuntTime(): number {
    return 22 + this.def.aggression * 10 + this.def.difficulty * 2;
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
    return base / Math.max(0.1, frequency);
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
    return this.permanentHunt() ? 0 : seconds;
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
    this.stepDistance += moved;
    if (this.stepDistance < 0.85) return;
    this.stepDistance = 0;
    const room = roomAt(ctx.level, this.pos);
    ctx.emit({
      kind: 'footstep',
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      data: { ghost: this.def.id, surface: room?.surface ?? 'wood' },
    });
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

    // Players pull the ghost towards the rooms they have just been in.
    if (ctx.random() < 0.55 && this.roomVisits.size > 0) {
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

    // Otherwise it hangs out in the kind of room it prefers.
    const wanted = preferredRoomTypes(this.def);
    const matches: string[] = [];
    for (const r of rooms) {
      const type = normaliseRoomType(r.type);
      for (const w of wanted) {
        if (type === normaliseRoomType(w)) {
          matches.push(r.id);
          break;
        }
      }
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

    const n = fillEventPool(this.def, ctx, this.pos, this.eventPool);
    if (n === 0) return;
    const kind = this.eventPool[Math.min(n - 1, Math.floor(ctx.random() * n))];
    const did = performEvent(
      kind,
      this.def,
      ctx,
      this.pos,
      this.evidence,
      this.env.nearest,
    );

    if (did && this.mode !== 'hunt') {
      this.resumeMode = this.mode;
      this.mode = 'event';
      this.modeTimer = 0.5;
    }
  }

  /* -------------------------------------------------------------- snapshot */

  /**
   * Can the player see the ghost?
   *
   * The rules that make a ghost frightening:
   *   - the torch beam catches it,
   *   - it is close enough to spot out of the corner of your eye,
   *   - it is hunting, so it is coming for you,
   *   - it is standing right next to a light.
   *
   * In the dark, at range, it simply is not there. The game supplies the
   * player's torch and the lights around the ghost; when it does not, the
   * ghost falls back on what it can work out about the world itself.
   */
  private computeVisible(): boolean {
    // A hunting ghost is never hidden.
    //
    // The Goryo is the case that proves the rule: its silhouette never shows
    // to the naked eye while it walks the house, but the real game says it
    // "will still manifest normally during ghost events and hunts", and a
    // ghost that kills you without ever being seen is not a ghost, it is a
    // bug.
    if (this.mode === 'hunt') return true;

    // Some ghosts can only be seen through a camera. The Goryo's silhouette
    // never appears to the naked eye while it walks the house: the camera is
    // the only pair of eyes that finds it.
    if (this.rule.cameraOnly) {
      const carried = this.ctx.carrying ?? new Map<PlayerId, string>();
      for (const tool of carried.values()) {
        if (tool === 'camera') return true;
      }
      return false;
    }

    // A ghost that has just been filmed has vanished: for a moment it is
    // not there at all.
    if (this.vanishSecondsLeft > 0) return false;

    const ctx = this.ctx;

    // The torch beam catches it. A torch that is switched off catches nothing.
    const torchLive = ctx.playerFlashlightOn !== false;
    const beam = ctx.torchOnGhost ?? this.env.litOn;
    if (torchLive && beam) return true;

    // Close enough to see out of the corner of your eye.
    if (this.distanceToPlayer() <= NEAR_SIGHT) return true;

    // Standing right next to a lamp or a candle.
    if (this.nearLight()) return true;

    return false;
  }

  /** Distance from the ghost to the player the view follows. */
  private distanceToPlayer(): number {
    const player = this.ctx.playerPos;
    if (player !== undefined) return dist3D(this.pos, player);
    return this.env.nearestDist;
  }

  /** True when a lit lamp or candle is within reach of the ghost. */
  private nearLight(): boolean {
    const flag = this.ctx.nearLight;
    if (flag !== undefined) return flag;
    return nearestLight(this.ctx.level, this.pos, NEAR_LIGHT) !== null;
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
export function applySmudge(controller: GhostController, pos: Vec3, seconds = 6): void {
  BRAINS.get(controller)?.blind(pos, seconds);
}
