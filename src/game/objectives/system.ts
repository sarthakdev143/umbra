/**
 * The objective system: the loop that makes a bone, an urn or a relic a real
 * object in the world.
 *
 * CONTRACT
 *   spawn(kind, level, seed)   places the item for a contract. The placement is
 *                               derived only from the seed and the level, so the
 *                               host and every client put the item in the same
 *                               room at the same spot. Returns null when the
 *                               objective needs no physical item.
 *   update(dt, ctx)            drives the item: it follows the carrier, settles
 *                               after a drop, turns and bobs, and lets the ghost
 *                               break it.
 *   tryPickup(id, pos)         picks the item up when it is within reach.
 *   drop(id, pos)              puts the item back on the floor.
 *   isDelivered(pos, radius)   true when the carrier stands inside the van
 *                               radius. The caller decides what that means for
 *                               the contract.
 *   destroyed()                true when the ghost broke the item.
 *
 * THE MESH
 *   item.mesh is a THREE.Group built procedurally in ./meshes.ts. Add it to the
 *   scene with `level.group.add(item.mesh)`. The system writes the mesh's world
 *   position every frame, converting through the parent's world matrix, so the
 *   item stays in the right place whether the mesh is parented to the level
 *   group or to the carrier's avatar.
 *
 * THE SEED
 *   The module keeps its own seeded Rng, reseeded on every spawn, so the item
 *   placement and the drop jitter depend on nothing but the contract seed. No
 *   Math.random, no Date.now, anywhere.
 *
 * EVENTS
 *   The system emits these world events so the audio and UI layers can react:
 *     objectivePickup     data: { itemKind, playerId }
 *     objectiveDrop       data: { itemKind, playerId }
 *     objectiveDestroyed  data: { itemKind }
 */

import { Rng } from '../../core/rng';
import type { PlayerId, PlayerState, Vec3, WorldEventKind } from '../../core/types';
import type { LevelData } from '../level/types';
import {
  ITEM_FLOOR_CLEARANCE,
  animateObjectiveItem,
  createObjectiveItem,
  floorHeightAt,
  mixObjectiveSeed,
} from './item.js';
import type { ObjectiveItem } from './item.js';
import { isPhysicalObjective, objectiveRule } from './rules.js';
import type { ObjectiveKind } from './rules.js';

export type { ObjectiveItem };

/** Everything the system needs to know about the world around it. */
export interface ObjectiveContext {
  level: LevelData;
  players: PlayerState[];
  dt: number;
  time: number;
  /** The van / truck position: bring the item here to finish the contract. */
  vanPos: Vec3;
  /** Ghost position, or null. */
  ghostPos: Vec3 | null;
  /** True when the ghost is close enough to destroy the item. */
  ghostNear: (pos: Vec3) => boolean;
  /**
   * Reliable evidence readings the team currently holds. Absent means 0:
   * a gated item (the sealed relic) stays sealed until a host supplies a
   * count - the seal holds by default, never by accident of omission.
   */
  readingsCount?: number;
  random: () => number;
  /**
   * Emit a world event so clients can play the matching sound.
   *
   * The kind is a `WorldEventKind`, not a string: the objective system raises
   * `objectiveDestroyed`, and a kind that is not in the vocabulary does not
   * compile. That is what stopped the ghost breaking the objective in
   * silence.
   */
  emit: (event: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }) => void;
}

/** The public objective API. */
export interface ObjectiveSystem {
  /** Place the item for a contract. Returns null when the objective needs no item. */
  spawn(
    kind: ObjectiveKind,
    level: LevelData,
    seed: number,
    place?: Vec3,
  ): ObjectiveItem | null;
  update(dt: number, ctx: ObjectiveContext): void;
  /** Try to pick the item up. Returns true when it was picked up. */
  tryPickup(playerId: PlayerId, pos: Vec3): boolean;
  /** Drop the item where the player stands. */
  drop(playerId: PlayerId, pos: Vec3): boolean;
  /**
   * Adopt a carrier from the published contract after a host takeover:
   * the item was picked up on another machine, so this replica starts
   * carried by that player at that position. Refuses (false) when there
   * is no live item, it is already carried, or the kind does not match.
   */
  restoreCarrier(playerId: PlayerId, pos: Vec3, kind?: ObjectiveKind): boolean;
  /** True when the carried item is inside the van radius: the contract is complete. */
  isDelivered(pos: Vec3, radius?: number): boolean;
  /** The item destroyed by the ghost: the contract is lost. */
  destroyed(): boolean;
  readonly item: ObjectiveItem | null;
  /** Which player carries it, if any. */
  readonly carrierId: PlayerId | null;
}

/** How close a player has to be to pick the item up, in metres. */
const PICKUP_RANGE = 1.6;

/**
 * How close the investigator has to be to hear the objective, in metres.
 *
 * A contract where the bone cannot be found is a contract nobody finishes,
 * so the objective makes itself known when they are close.
 */
const HINT_RANGE = 5.5;

/**
 * How much further the objective calls as the night goes on, in metres a
 * minute.
 *
 * An objective nobody has found after ten minutes is an objective in a room
 * nobody has walked into. The night says so rather than leaving the contract
 * unwinnable.
 */
const HINT_GROWTH_PER_MINUTE = 2.5;

/** The furthest the objective ever calls, in metres. */
const HINT_RANGE_MAX = 30;

/**
 * The kinds of item the ghost can break while they lie on the floor.
 *
 * The bone and the urn can be taken away from the team. The relic and the
 * keys cannot: the relic is the hard objective and the keys are the way out,
 * and neither of them is lost to a ghost that happens to walk past.
 */
export const DESTROYABLE_KINDS: readonly ObjectiveKind[] = ['bone', 'urn'];

/**
 * Sustained carrier sprint that shatters the urn, in seconds - mirroring
 * the ghost-linger time in main's ghostNear pressure (1.5 s), so the two
 * fragilities read at the same tempo. A warning rattles at half of it.
 */
const URN_SPRINT_SHATTER_SECONDS = 1.5;
const URN_SPRINT_WARN_SECONDS = URN_SPRINT_SHATTER_SECONDS / 2;

/**
 * How far the objective calls for help on this night, in metres.
 *
 * Pure arithmetic on the match clock, so the host and every client agree.
 */
export function hintRange(time: number): number {
  const minutes = Math.max(0, time) / 60;
  return Math.min(HINT_RANGE_MAX, HINT_RANGE + minutes * HINT_GROWTH_PER_MINUTE);
}

/** How often the hint repeats, in seconds. */
const HINT_INTERVAL = 7;
/** How far from the van the carrier may stand and still count as delivered. */
const VAN_RADIUS = 2.5;
/** How high above the carrier's feet the item is held. */
const CARRY_HEIGHT = 1.05;
/** How far in front of the carrier the item is held. */
const CARRY_FORWARD = 0.35;
/**
 * How far the carried item sinks with a crouching carrier, beyond the
 * pose drop itself: mirrors the remote avatar's body sink (avatar.ts
 * crouchAmt term, 0.42 m) so the item stays in the carrier's hands
 * instead of floating at standing chest height. Duplicated literal by
 * necessity (objectives layering) — keep the two in step.
 */
const CARRY_CROUCH_SINK = 0.42;
/** How far a dropped item may land from the player's feet, in metres. */
const DROP_JITTER = 0.35;
/** How high a dropped item falls from before it settles on the floor. */
const DROP_FALL = 0.9;
const GRAVITY = -9.81;

/** An event raised outside a frame, flushed on the next update. */
interface PendingEvent {
  kind: WorldEventKind;
  pos: Vec3;
  id: string;
  data?: Record<string, unknown>;
}

function distance2D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Creates the objective system. */
export function createObjectiveSystem(): ObjectiveSystem {
  return new ObjectiveSystemImpl();
}

class ObjectiveSystemImpl implements ObjectiveSystem {
  private current: ObjectiveItem | null = null;
  private level: LevelData | null = null;
  /** Separate stream for the drop jitter, so a placement never shifts it. */
  private jitterRng = new Rng(1);
  private vanPos: Vec3 | null = null;
  private carrierPos: Vec3 | null = null;
  private pending: PendingEvent[] = [];
  /** How long until the objective speaks again. */
  private hintTimer = 0;
  /** Which objective this contract hides. */
  private kind: ObjectiveKind = 'bone';
  /** Height of the item above the floor while it falls after a drop. */
  private fallHeight = 0;
  private fallVelocity = 0;
  private falling = false;
  /** Latest readings count from the host context; absent stays 0 (sealed). */
  private readings = 0;
  /** Eased crouch amount for the carried item's ride height. */
  private carryCrouchAmt = 0;
  /** Consecutive seconds the urn's carrier has been sprinting. */
  private sprintTimer = 0;
  /** Whether the urn has already rattled its warning this sprint run. */
  private sprintWarned = false;

  spawn(
    kind: ObjectiveKind,
    level: LevelData,
    seed: number,
    place?: Vec3,
  ): ObjectiveItem | null {
    // Only the objectives with an object in the world have anything to
    // spawn: the board, the camera, the smoke and the capture are finished
    // by the team, not by a prop on the floor.
    if (!isPhysicalObjective(kind)) return null;
    const mixed = mixObjectiveSeed(seed, kind);
    const item = createObjectiveItem(kind, level, mixed, place);
    if (!item) return null;

    this.current = item;
    this.kind = kind;
    this.level = level;
    this.vanPos = null;
    this.carrierPos = null;
    this.readings = 0;
    this.hintTimer = 0;
    this.pending.length = 0;
    this.falling = false;
    this.fallHeight = 0;
    this.fallVelocity = 0;
    this.sprintTimer = 0;
    this.sprintWarned = false;
    this.jitterRng = new Rng((mixed ^ 0x9e3779b9) >>> 0);
    return item;
  }

  update(dt: number, ctx: ObjectiveContext): void {
    if (ctx.readingsCount !== undefined) this.readings = ctx.readingsCount;
    const item = this.current;
    if (!item) return;

    // Events raised outside a frame (pickup, drop) go out on the next update.
    if (this.pending.length > 0) {
      for (const event of this.pending) ctx.emit(event);
      this.pending.length = 0;
    }

    // The objective makes itself known when the investigator is close, and
    // it calls a little further as the night goes on.
    if (!item.carried && !item.destroyed) {
      const range = hintRange(ctx.time);
      let close = false;
      for (const player of ctx.players) {
        if (player.dead) continue;
        if (distance2D(item.pos, player.pos) <= range) {
          close = true;
          break;
        }
      }
      if (close) {
        this.hintTimer -= dt;
        if (this.hintTimer <= 0) {
          this.hintTimer = HINT_INTERVAL;
          ctx.emit({
            kind: 'objectiveHint',
            pos: item.pos,
            id: item.id,
            data: { kind: this.kind },
          });
        }
      } else {
        this.hintTimer = 0;
      }
    }

    if (ctx.vanPos) {
      this.vanPos = { x: ctx.vanPos.x, y: ctx.vanPos.y, z: ctx.vanPos.z };
    }

    if (item.destroyed) {
      // A shattered urn's shards stay visible; other kinds simply vanish.
      if (item.kind !== 'urn') item.mesh.visible = false;
      return;
    }

    const carrier = item.carrierId
      ? ctx.players.find((player) => player.id === item.carrierId)
      : undefined;

    if (item.carried && (!carrier || carrier.dead)) {
      // The carrier is dead or gone: the item drops where they fell
      // instead of riding the corpse forever (which also locked it
      // against pickup). Same transition as an explicit drop, then the
      // floor settle below takes it from there.
      const goneId = item.carrierId;
      item.carried = false;
      item.carrierId = null;
      this.sprintTimer = 0;
      this.sprintWarned = false;
      this.falling = true;
      this.fallHeight = DROP_FALL;
      this.fallVelocity = 0;
      ctx.emit({
        kind: 'objectiveDrop',
        pos: { ...item.pos },
        id: item.id,
        data: { itemKind: item.kind, playerId: goneId },
      });
    } else if (item.carried) {
      // The urn is fragile in the carrier's hands: sustained sprinting
      // rattles it (warning at half the limit), then shatters it. The
      // timer is consecutive - any non-sprint frame resets it, so brief
      // bursts are safe. The bone has no such pressure.
      if (item.kind === 'urn' && carrier?.sprint) {
        this.sprintTimer += dt;
        if (this.sprintTimer >= URN_SPRINT_WARN_SECONDS && !this.sprintWarned) {
          this.sprintWarned = true;
          ctx.emit({
            kind: 'objectiveWarn',
            pos: { ...item.pos },
            id: item.id,
            data: { kind: 'urn', sprintFor: this.sprintTimer },
          });
        }
        if (this.sprintTimer > URN_SPRINT_SHATTER_SECONDS) {
          this.sprintTimer = 0;
          this.sprintWarned = false;
          this.destroyItem(item, ctx);
          return;
        }
      } else {
        this.sprintTimer = 0;
        this.sprintWarned = false;
      }
      if (carrier) {
        // The item rides in front of the carrier, at chest height. A
        // crouching carrier's pose already drops by the capsule delta;
        // the avatar sinks further still, and the item follows it down
        // by the same sink so it stays in their hands, eased like the
        // avatar's own crouch blend.
        const forwardX = -Math.sin(carrier.yaw);
        const forwardZ = -Math.cos(carrier.yaw);
        const crouchTarget = carrier.crouch ? 1 : 0;
        this.carryCrouchAmt +=
          (crouchTarget - this.carryCrouchAmt) * Math.min(1, dt * 10);
        item.pos.x = carrier.pos.x + forwardX * CARRY_FORWARD;
        item.pos.y =
          carrier.pos.y + CARRY_HEIGHT - CARRY_CROUCH_SINK * this.carryCrouchAmt;
        item.pos.z = carrier.pos.z + forwardZ * CARRY_FORWARD;
      }
      this.carrierPos = { x: item.pos.x, y: item.pos.y, z: item.pos.z };
      this.falling = false;
      this.fallHeight = 0;
      animateObjectiveItem(item, ctx.time, true, 0, this.sealed(item));
      return;
    }

    this.carrierPos = null;
    this.carryCrouchAmt = 0;

    // The ghost breaks the bone and the urn while they lie on the floor.
    if (DESTROYABLE_KINDS.includes(item.kind) && ctx.ghostNear(item.pos)) {
      this.destroyItem(item, ctx);
      return;
    }

    // Settle onto the floor after a drop. The reference is the surface the
    // item already rests on, not its own lifted height: feeding pos.y back
    // lifts it by the clearance every frame when no room contains the point.
    const floorY = this.floorFor(
      item.pos.x,
      item.pos.z,
      item.pos.y - ITEM_FLOOR_CLEARANCE,
    );
    if (this.falling) {
      this.fallVelocity += GRAVITY * dt;
      this.fallHeight += this.fallVelocity * dt;
      if (this.fallHeight <= 0) {
        this.fallHeight = 0;
        this.fallVelocity = 0;
        this.falling = false;
      }
    }
    item.pos.y = floorY + ITEM_FLOOR_CLEARANCE;

    animateObjectiveItem(item, ctx.time, false, this.fallHeight, this.sealed(item));
  }

  tryPickup(playerId: PlayerId, pos: Vec3): boolean {
    const item = this.current;
    if (!item || item.destroyed || item.carried) return false;
    if (distance2D(item.pos, pos) > PICKUP_RANGE) return false;
    // The sealed relic: below the readings threshold the seal holds -
    // refused, with an objectiveSealed event so the refusal is visible.
    const required = objectiveRule(item.kind).requiresReadings ?? 0;
    if (required > 0 && this.readings < required) {
      this.pending.push({
        kind: 'objectiveSealed',
        pos: { ...item.pos },
        id: item.id,
        data: {
          itemKind: item.kind,
          playerId,
          readings: this.readings,
          required,
        },
      });
      return false;
    }

    item.carried = true;
    item.carrierId = playerId;
    this.carrierPos = { x: item.pos.x, y: item.pos.y, z: item.pos.z };
    this.falling = false;
    this.fallHeight = 0;
    this.fallVelocity = 0;
    this.pending.push({
      kind: 'objectivePickup',
      pos: { ...item.pos },
      id: item.id,
      data: { itemKind: item.kind, playerId },
    });
    return true;
  }

  drop(playerId: PlayerId, pos: Vec3): boolean {
    const item = this.current;
    if (!item || item.destroyed || !item.carried || item.carrierId !== playerId) {
      return false;
    }

    const x = pos.x + this.jitterRng.float(-DROP_JITTER, DROP_JITTER);
    const z = pos.z + this.jitterRng.float(-DROP_JITTER, DROP_JITTER);
    const floorY = this.floorFor(x, z, pos.y);

    item.carried = false;
    item.carrierId = null;
    this.sprintTimer = 0;
    this.sprintWarned = false;
    item.pos.x = x;
    item.pos.z = z;
    item.pos.y = floorY + ITEM_FLOOR_CLEARANCE;
    this.carrierPos = null;
    this.falling = true;
    this.fallHeight = DROP_FALL;
    this.fallVelocity = 0;
    this.pending.push({
      kind: 'objectiveDrop',
      pos: { ...item.pos },
      id: item.id,
      data: { itemKind: item.kind, playerId },
    });
    return true;
  }

  restoreCarrier(playerId: PlayerId, pos: Vec3, kind?: ObjectiveKind): boolean {
    const item = this.current;
    if (!item || item.destroyed || item.carried) return false;
    if (kind !== undefined && kind !== item.kind) return false;
    item.carried = true;
    item.carrierId = playerId;
    item.pos.x = pos.x;
    item.pos.y = pos.y;
    item.pos.z = pos.z;
    this.carrierPos = { x: pos.x, y: pos.y, z: pos.z };
    this.falling = false;
    this.fallHeight = 0;
    this.fallVelocity = 0;
    this.sprintTimer = 0;
    this.sprintWarned = false;
    return true;
  }

  /**
   * True when the carrier stands within the radius of the reference point.
   *
   * `pos` is the reference the carrier is measured against: normally the van
   * position from the context. The carrier must be inside that radius, and when
   * the system has seen the van (through update) the carrier must be inside the
   * van's radius too, so handing in the carrier's own position cannot fake a
   * delivery.
   */
  isDelivered(pos: Vec3, radius = VAN_RADIUS): boolean {
    const item = this.current;
    if (!item || item.destroyed || !item.carried) return false;

    const carrier = this.carrierPos ?? item.pos;
    if (distance2D(carrier, pos) > radius) return false;
    if (this.vanPos && distance2D(carrier, this.vanPos) > radius) return false;
    return true;
  }

  destroyed(): boolean {
    return this.current?.destroyed === true;
  }

  get item(): ObjectiveItem | null {
    return this.current;
  }

  get carrierId(): PlayerId | null {
    return this.current?.carrierId ?? null;
  }

  /* ------------------------------------------------------------- internals */

  /** Whether the relic's seal currently holds, for its eye glow. */
  private sealed(item: ObjectiveItem): boolean | undefined {
    if (item.kind !== 'relic') return undefined;
    return this.readings < (objectiveRule(item.kind).requiresReadings ?? 0);
  }

  private destroyItem(item: ObjectiveItem, ctx: ObjectiveContext): void {
    item.destroyed = true;
    item.carried = false;
    item.carrierId = null;
    if (item.kind === 'urn') {
      // A shattered urn stays shattered in the world: the body is hidden
      // and the terracotta shards at its foot are left where it fell.
      const body = item.mesh.getObjectByName('objective:urn:body');
      const shards = item.mesh.getObjectByName('objective:urn:shards');
      if (body) body.visible = false;
      if (shards) shards.visible = true;
      else item.mesh.visible = false;
    } else {
      item.mesh.visible = false;
    }
    this.carrierPos = null;
    this.falling = false;
    this.fallHeight = 0;
    ctx.emit({
      kind: 'objectiveDestroyed',
      pos: { x: item.pos.x, y: item.pos.y, z: item.pos.z },
      id: item.id,
      data: { itemKind: item.kind },
    });
  }

  private floorFor(x: number, z: number, fallback: number): number {
    if (!this.level) return fallback;
    // NaN sentinel: floorHeightAt returns the fallback untouched when no
    // room contains the point, which would leave an item dropped outside
    // every room (porch, yard) hovering at chest height forever. Outside
    // is the exterior ground: the level bounds' floor.
    const found = floorHeightAt(this.level, x, z, Number.NaN);
    return Number.isNaN(found) ? this.level.bounds.min.y : found;
  }
}
