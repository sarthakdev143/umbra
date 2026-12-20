/**
 * Bot behaviour: the state machine that drives an AI investigator.
 *
 * A bot only earns its slot if it does the three things that win a contract:
 * find where the ghost was, take a reading off it, and not die while doing it.
 * So the behaviour is a six state machine:
 *
 *   explore     wander between real rooms, preferring rooms the team has
 *               visited and rooms where the ghost was heard.
 *   investigate go to the last noise and take a reading when the ghost shows.
 *   flee        run for the far side of the building.
 *   regroup     walk back to the other investigators when nothing is scary.
 *   extract     the contract is won: walk to the van and stay there.
 *   dead        the host killed the bot; it stops moving.
 *
 * Every state owns a destination and a route to it. The route comes from the
 * host's path finder, so bots use doorways and stairs like players do. When no
 * route exists the bot steers straight at the destination instead of standing
 * still, and a watchdog unsticks it if it stops making progress for three
 * seconds.
 */

import { CONFIG } from '../core/config';
import type { ToolId, Vec3 } from '../core/types';
import {
  GHOST_PROXIMITY_DRAIN_PER_SEC,
  lightLevelAt,
  sanityRatePerSecond,
} from '../game/sanity';
import type { LevelData, PlacedRoom } from '../game/level/types';
import type { NavGrid } from '../game/data/schema';

/** The states an investigator bot can be in. */
export type BotMode =
  'explore' | 'investigate' | 'flee' | 'regroup' | 'extract' | 'dead';

/**
 * What the host tells a bot about the world.
 *
 * The first block is the contract the game already honours. The second block
 * is optional: the host may supply it and the bot uses it when it is there.
 */
export interface BotContext {
  level: LevelData;
  dt: number;
  /** The ghost's current position, or null. */
  ghostPos: Vec3 | null;
  /**
   * Optional: the ghost is blinded/frozen right now (host-derived from
   * the ghost snapshot mode). Absent means unknown: consumers fall back
   * to the stillness anchor heuristic instead of spending smudge.
   */
  ghostBlinded?: boolean;
  /**
   * Optional: the tier forbids medicine (challenge). A pill then does
   * literally nothing, so burning one only spends the investigator's
   * turns. Absent means unknown: the pill decision falls back to the
   * sanity threshold alone, as before.
   */
  noMedication?: boolean;
  /** Where the ghost was last heard. */
  lastGhostPos: Vec3 | null;
  /** Has the contract been won? */
  contractComplete: boolean;
  /** The van position. */
  vanPos: Vec3;
  /** A* path finder from the level module. */
  findPath: (nav: NavGrid, from: Vec3, to: Vec3) => Vec3[] | null;
  /** Deterministic random in [0,1). */
  random: () => number;

  /** Optional: use a tool. The host supplies this so bots gather evidence. */
  useTool?: (toolId: ToolId) => boolean | void;
  /** Optional: say something to the room. */
  say?: (text: string) => void;
  /** Optional: the tool the bot is holding. */
  carrying?: ToolId | null;
  /** Optional: the tools the bot can cycle through. */
  tools?: readonly ToolId[];
  /** Optional: where the other investigators are, so the bot can stay with them. */
  teammatePositions?: readonly Vec3[];
}

/** The behaviour engine that drives one investigator bot. */
export interface BotBehaviour {
  /** The state the bot is in right now. */
  readonly mode: BotMode;
  /** The bot's world position. Mutated in place, never reallocated. */
  readonly pos: Vec3;
  /** Facing in radians, 0 = -Z. */
  readonly yaw: number;
  /** 0..100. Written by the controller when a pill is taken. */
  sanity: number;
  /** 0..100. */
  readonly stamina: number;
  /** True while the bot is running. */
  readonly sprint: boolean;
  /** The tool the bot is holding, if any. */
  readonly carrying: ToolId | null;
  /** True once the bot has been killed. */
  readonly dead: boolean;
  /** Advance the behaviour by dt seconds. */
  update(dt: number, ctx: BotContext): void;
  /** Mark the bot as dead. */
  kill(): void;
}

/* --------------------------------------------------------------- tuning */

/** Distance (m) at which the ghost becomes a threat and the bot runs. */
const FLEE_DISTANCE = 6;
/** Distance (m) beyond which the ghost is no longer a threat. */
const SAFE_DISTANCE = 14;
/** Sanity at or below which the bot runs for its life. */
const PANIC_SANITY = 40;
/** Distance (m) within which a held tool can pick up a reading. */
const TOOL_RANGE = 9;
/** Seconds between two tool uses. */
const TOOL_COOLDOWN = 1.2;
/**
 * Distance (m) within which a ghost is close enough to be met with a smudge.
 *
 * The team shares its supplies, so a teammate burning a stick spends a stick.
 * That is the right trade: the stick buys the team a room the ghost is not in.
 */
const DEFEND_RANGE = 8;
/** Seconds between two defensive uses. */
const DEFENCE_COOLDOWN = 12;
/**
 * Sanity at or below which the investigator takes a pill.
 *
 * An investigator who is losing their mind cannot read a thermometer, and a
 * teammate that never looks after itself is not a teammate.
 */
const PILL_SANITY = 35;
/** Seconds a ghost noise stays worth investigating. */
const EVENT_MEMORY = 30;
/** Distance (m) at which a destination counts as reached. */
const ARRIVE = 1.5;
/** Distance (m) within which a path waypoint counts as reached. */
const WAYPOINT = 0.35;
/** Distance (m) within which the bot stops trying to rejoin the team. */
const GROUP_RADIUS = 6;
/** Distance (m) beyond which the bot turns back to the team. */
const GROUP_LEASH = 22;
/** Seconds without progress before the bot assumes it is stuck. */
const STUCK_TIME = 3;
/** Metres of progress that count as "not stuck" over STUCK_TIME seconds. */
const STUCK_DISTANCE = 0.75;

/** Walk speeds in m/s. */
const SPEED_EXPLORE = 1.8;
const SPEED_INVESTIGATE = 2.4;
const SPEED_REGROUP = 2.2;
const SPEED_FLEE = 3.8;
const SPEED_EXTRACT = 3.6;
const SPEED_WALK = 2.3;
/** Stamina below which the bot gives up sprinting. */
const STAMINA_LOW = 10;
/** Stamina above which the bot starts sprinting again. */
const STAMINA_HIGH = 35;

/** Seconds between two decisions. */
const THINK_MIN = 0.5;
const THINK_MAX = 1;

/** Tools a bot falls back on when the host does not say what it carries. */
const DEFAULT_TOOLS: readonly ToolId[] = ['emf', 'spiritbox', 'thermometer'];

/**
 * The tools that read something.
 *
 * The team shares the truck's kit, so the investigators reach for the tools
 * that give a reading rather than for whatever happens to be in hand: a
 * flashlight in your hand is no reading at all.
 */
const READING_TOOLS: readonly ToolId[] = [
  'emf',
  'spiritbox',
  'thermometer',
  'uv',
  'dots',
  'camera',
  'book',
];

/**
 * The tools that need the ghost itself.
 *
 * The EMF, the spirit box, the projector and the camera say nothing until the
 * ghost is close, so they are only worth reaching for near it.
 */
const GHOST_TOOLS: readonly ToolId[] = ['emf', 'spiritbox', 'dots', 'camera'];

/**
 * The tools that read the room, wherever the investigator is standing.
 *
 * A thermometer and an ultraviolet light say something about the room they
 * are in, so they are worth carrying the length of the house.
 */
const ROOM_TOOLS: readonly ToolId[] = ['thermometer', 'uv', 'book'];

/** Shared empty room list, so the hot path never allocates. */
const NO_ROOMS: PlacedRoom[] = [];

/* -------------------------------------------------------------- helpers */

function dist2(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

function dist3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/* ----------------------------------------------------------- the engine */

/**
 * The state machine. One instance per bot.
 *
 * Nothing in the per frame path allocates: the position, the destination and
 * the scratch vectors are long lived objects that get written into.
 */
export class BotBehaviourEngine implements BotBehaviour {
  readonly pos: Vec3;

  mode: BotMode = 'explore';
  yaw = 0;
  sanity = 100;
  stamina = 100;
  sprint = false;
  carrying: ToolId | null = null;
  dead = false;

  /** The level of the current contract. */
  private level: LevelData | null = null;
  /** The current destination. Reused, never reallocated. */
  private readonly target: Vec3 = { x: 0, y: 0, z: 0 };
  private hasTarget = false;
  /** The room the bot is currently walking towards, so it does not dither. */
  private targetRoomId: string | null = null;
  /** Waypoints of the current route. */
  private path: Vec3[] = [];
  private pathIndex = 0;
  /** Set while the bot stands still on purpose (the van). */
  private holding = false;
  /** Seconds until the next decision. */
  private thinkTimer = 0;
  /** Seconds until the tool may be used again. */
  private toolTimer = 0;
  /** Seconds until this investigator may use the smoke again. */
  private defenceTimer = 0;
  /**
   * Where the ghost stood when the last stick was burned. While it has
   * not moved off that spot it is already smoked out (blinded ghosts
   * stand still, some for minutes), so another stick would only spend
   * the team's supplies.
   */
  private smudgeAnchor: Vec3 | null = null;
  /** Seconds since the contract started. */
  private clock = 0;
  /** Rooms this bot has walked through. */
  private readonly visited = new Set<string>();
  /** Where the ghost was last heard. */
  private readonly eventPos: Vec3 = { x: 0, y: 0, z: 0 };
  private hasEvent = false;
  /** When the ghost was last heard. */
  private eventClock = -1e9;
  /** The room the ghost was last heard in. */
  private eventRoomId: string | null = null;
  /** Index of the tool the bot reaches for next. */
  private toolIndex = 0;
  /** Rooms the team is standing in right now. */
  private readonly teamRooms: string[] = [];
  /** Seconds before this investigator says anything else. */
  private sayCooldown = 0;
  /** Position of the last room check, so the lookup is not every frame. */
  private readonly lastVisit: Vec3 = { x: 0, y: 0, z: 0 };
  /** Watchdog: seconds and metres travelled since the last check. */
  private stuckClock = 0;
  private stuckDistance = 0;

  constructor(spawn: Vec3, tool?: ToolId | null) {
    this.pos = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.carrying = tool ?? null;
    this.lastVisit.x = spawn.x;
    this.lastVisit.z = spawn.z;
  }

  update(dt: number, ctx: BotContext): void {
    if (this.dead) {
      this.mode = 'dead';
      return;
    }
    if (!(dt > 0)) return;

    this.clock += dt;
    this.level = ctx.level;
    this.sayCooldown -= dt;
    if (!this.carrying) this.carrying = ctx.carrying ?? DEFAULT_TOOLS[0];

    const ghostDist = this.ghostDistance(ctx);
    this.updateSanity(dt, ghostDist);
    this.noteEvent(ctx);
    this.markVisited();

    // Hard transitions. These are checked every frame so the bot reacts the
    // moment the ghost shows up or the contract is won.
    if (ctx.contractComplete) {
      if (this.mode !== 'extract') {
        this.mode = 'extract';
        this.targetRoomId = null;
        this.setTarget(ctx.vanPos, ctx);
        this.speak(ctx, 'It is done. Getting out.');
      }
    } else if (this.threatened(ghostDist)) {
      if (this.mode !== 'flee') {
        this.mode = 'flee';
        this.targetRoomId = null;
        this.setTarget(this.fleeTarget(ctx), ctx);
        this.speak(ctx, 'It is here. Run!');
      }
    }

    // Soft decisions: what to do while nothing is chasing the bot.
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = THINK_MIN + ctx.random() * (THINK_MAX - THINK_MIN);
      this.decide(ctx, ghostDist);
    }

    this.toolTimer -= dt;
    this.defenceTimer -= dt;
    this.maybeUseTool(ctx, ghostDist);

    this.move(dt, ctx);
    this.updateStamina(dt);
  }

  kill(): void {
    this.dead = true;
    this.mode = 'dead';
    this.hasTarget = false;
    this.targetRoomId = null;
    this.path.length = 0;
    this.pathIndex = 0;
  }

  /* ---------------------------------------------------------- decisions */

  /** What the bot wants to do now that it is calm enough to think. */
  private decide(ctx: BotContext, ghostDist: number): void {
    if (ctx.contractComplete) {
      this.mode = 'extract';
      this.targetRoomId = null;
      this.setTarget(ctx.vanPos, ctx);
      return;
    }
    if (this.threatened(ghostDist)) {
      this.mode = 'flee';
      this.targetRoomId = null;
      this.setTarget(this.fleeTarget(ctx), ctx);
      return;
    }
    // A fresh noise always wins: evidence is what finishes a contract.
    if (this.hasEvent && this.clock - this.eventClock < EVENT_MEMORY) {
      this.mode = 'investigate';
      this.targetRoomId = null;
      this.setTarget(this.eventPos, ctx);
      return;
    }
    // Nothing scary: stay with the team rather than wandering off alone.
    const mate = this.nearestTeammate(ctx);
    if (mate && dist2(this.pos, mate) > GROUP_RADIUS) {
      this.mode = 'regroup';
      this.targetRoomId = null;
      this.setTarget(mate, ctx);
      return;
    }
    this.mode = 'explore';
    this.setTarget(this.exploreTarget(ctx, mate), ctx);
  }

  /**
   * The room to walk to while exploring.
   *
   * Rooms the bot has never seen, rooms the team is standing in and the room
   * the ghost was heard in all score well; distance and the team leash pull
   * the score down. The bot keeps the room it is already heading for so it
   * does not dither between two equally good rooms.
   */
  private exploreTarget(ctx: BotContext, mate: Vec3 | null): Vec3 {
    const rooms = this.rooms();
    if (rooms.length === 0) {
      // No room data: drift around so the bot still moves.
      const a = ctx.random() * Math.PI * 2;
      const r = 4 + ctx.random() * 6;
      return {
        x: this.pos.x + Math.cos(a) * r,
        y: this.pos.y,
        z: this.pos.z + Math.sin(a) * r,
      };
    }
    // Stay with the room the bot already committed to, so it walks there
    // instead of dithering between two equally good rooms.
    if (this.targetRoomId) {
      for (let i = 0; i < rooms.length; i++) {
        if (rooms[i].id === this.targetRoomId) return rooms[i].pos;
      }
    }
    this.refreshTeamRooms(ctx);
    let best = -Infinity;
    for (let i = 0; i < rooms.length; i++) {
      const score = this.scoreRoom(rooms[i], mate);
      if (score > best) best = score;
    }
    // Pick at random among the near best rooms so two bots do not twin.
    let count = 0;
    for (let i = 0; i < rooms.length; i++) {
      if (this.scoreRoom(rooms[i], mate) >= best - 6) count++;
    }
    if (count === 0) {
      this.targetRoomId = rooms[0].id;
      return rooms[0].pos;
    }
    const pick = Math.min(count - 1, Math.floor(ctx.random() * count));
    let seen = 0;
    for (let i = 0; i < rooms.length; i++) {
      if (this.scoreRoom(rooms[i], mate) >= best - 6) {
        if (seen === pick) {
          this.targetRoomId = rooms[i].id;
          return rooms[i].pos;
        }
        seen++;
      }
    }
    this.targetRoomId = rooms[0].id;
    return rooms[0].pos;
  }

  /** How good a room is as a next destination. */
  private scoreRoom(room: PlacedRoom, mate: Vec3 | null): number {
    let score = 0;
    if (this.visited.has(room.id)) score -= 14;
    else score += 16;
    // The room the ghost was heard in is the interesting one.
    if (this.eventRoomId === room.id) score += 70;
    // Rooms the team has been in are safer to walk through.
    for (let i = 0; i < this.teamRooms.length; i++) {
      if (this.teamRooms[i] === room.id) {
        score += 18;
        break;
      }
    }
    score -= dist2(this.pos, room.pos) * 0.7;
    if (mate) {
      const leash = dist2(mate, room.pos) - GROUP_LEASH;
      if (leash > 0) score -= leash * 2.5;
    }
    return score;
  }

  /** The room furthest from the ghost, so the bot runs away from it. */
  private fleeTarget(ctx: BotContext): Vec3 {
    const ghost = ctx.ghostPos;
    const rooms = this.rooms();
    if (ghost && rooms.length > 0) {
      const here = this.roomAt(this.pos);
      let best: PlacedRoom | null = null;
      let bestDist = -Infinity;
      for (let i = 0; i < rooms.length; i++) {
        const room = rooms[i];
        // Do not run to the room the bot is standing in.
        if (rooms.length > 1 && here && room.id === here.id) continue;
        const d = dist3(ghost, room.pos);
        if (d > bestDist) {
          bestDist = d;
          best = room;
        }
      }
      if (best) {
        this.targetRoomId = best.id;
        return best.pos;
      }
    }
    return this.awayPoint(ctx);
  }

  /** A point straight away from the ghost, used when there is no room data. */
  private awayPoint(ctx: BotContext): Vec3 {
    const ghost = ctx.ghostPos;
    if (!ghost) {
      return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    }
    const dx = this.pos.x - ghost.x;
    const dz = this.pos.z - ghost.z;
    const d = Math.hypot(dx, dz) || 1;
    return {
      x: this.pos.x + (dx / d) * 12,
      y: this.pos.y,
      z: this.pos.z + (dz / d) * 12,
    };
  }

  /* ---------------------------------------------------------- the world */

  private rooms(): PlacedRoom[] {
    const level = this.level;
    if (!level || !level.rooms) return NO_ROOMS;
    return level.rooms;
  }

  /** The room a world position sits in, or null. */
  private roomAt(p: Vec3): PlacedRoom | null {
    const rooms = this.rooms();
    let best: PlacedRoom | null = null;
    let bestDy = Infinity;
    for (let i = 0; i < rooms.length; i++) {
      const room = rooms[i];
      const rect = room.rect;
      if (!rect) continue;
      if (p.x < rect.minX || p.x > rect.maxX) continue;
      if (p.z < rect.minZ || p.z > rect.maxZ) continue;
      const dy = Math.abs(room.baseY - p.y);
      if (dy < bestDy) {
        bestDy = dy;
        best = room;
      }
    }
    // Between floors there is no room.
    if (best && bestDy > 3.5) return null;
    return best;
  }

  /** The nearest other investigator, if the host told us where they are. */
  private nearestTeammate(ctx: BotContext): Vec3 | null {
    const mates = ctx.teammatePositions;
    if (!mates || mates.length === 0) return null;
    let best: Vec3 | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < mates.length; i++) {
      const d = dist2(this.pos, mates[i]);
      if (d < bestDist) {
        bestDist = d;
        best = mates[i];
      }
    }
    return best;
  }

  /** Which rooms the team is standing in right now. */
  private refreshTeamRooms(ctx: BotContext): void {
    this.teamRooms.length = 0;
    const mates = ctx.teammatePositions;
    if (!mates) return;
    for (let i = 0; i < mates.length; i++) {
      const room = this.roomAt(mates[i]);
      if (room) this.teamRooms.push(room.id);
    }
  }

  /* --------------------------------------------------------- the senses */

  private ghostDistance(ctx: BotContext): number {
    const ghost = ctx.ghostPos;
    if (!ghost) return Infinity;
    return dist3(this.pos, ghost);
  }

  private threatened(ghostDist: number): boolean {
    // Close enough to run.
    if (ghostDist < FLEE_DISTANCE) return true;
    // Low sanity only matters while the ghost is still around.
    if (this.sanity <= PANIC_SANITY && ghostDist < SAFE_DISTANCE) return true;
    return false;
  }

  /**
   * Sanity follows the same rule as the player's.
   *
   * It used to recover 1.1 points a second on its own, so the bots sat at a
   * hundred all night and the team's average never fell — and the ghost only
   * hunts when the team's average sanity falls. The bots were holding the
   * hunt off. Now they burn nerve in the dark like anyone else, and the
   * ghost's own presence presses on them as well.
   */
  private updateSanity(dt: number, ghostDist: number): void {
    const near = Number.isFinite(ghostDist) ? Math.max(0, 1 - ghostDist / 12) : 0;
    // The same light the investigator stands under: the fitting in the room
    // and the flames and the moonlight.
    const lightLevel = lightLevelAt(
      [...(this.level?.practicals ?? []), ...(this.level?.lights ?? [])],
      this.pos,
    );
    // The one shared proximity constant (sanity.ts), untiered here as
    // before: BotContext carries no tier, and bot behaviour is unchanged.
    const rate =
      sanityRatePerSecond({ lightLevel, torchOn: true }) -
      GHOST_PROXIMITY_DRAIN_PER_SEC * near;
    let sanity = this.sanity + rate * dt;
    if (sanity < 0) sanity = 0;
    else if (sanity > 100) sanity = 100;
    this.sanity = sanity;
  }

  /** Remember where the ghost was heard, and in which room. */
  private noteEvent(ctx: BotContext): void {
    const heard = ctx.lastGhostPos;
    if (!heard) return;
    if (this.hasEvent && dist2(this.eventPos, heard) < 0.75) return;
    this.eventPos.x = heard.x;
    this.eventPos.y = heard.y;
    this.eventPos.z = heard.z;
    this.hasEvent = true;
    this.eventClock = this.clock;
    const room = this.roomAt(heard);
    this.eventRoomId = room ? room.id : null;
  }

  /** Remember the rooms the bot has walked through. */
  private markVisited(): void {
    const dx = this.pos.x - this.lastVisit.x;
    const dz = this.pos.z - this.lastVisit.z;
    if (dx * dx + dz * dz < 0.64) return;
    this.lastVisit.x = this.pos.x;
    this.lastVisit.z = this.pos.z;
    const room = this.roomAt(this.pos);
    if (room) this.visited.add(room.id);
  }

  /**
   * Use a tool: to defend, to look after the investigator, or to read.
   *
   * A teammate that only reads while the ghost is eating the team is
   * furniture. The order matters: a ghost that is coming for this
   * investigator is met with the smoke, and an investigator who is losing
   * their mind takes a pill before they read anything.
   */
  private maybeUseTool(ctx: BotContext, ghostDist: number): void {
    if (this.mode === 'dead' || this.mode === 'extract') return;
    const use = ctx.useTool;
    if (!use) return;
    if (this.toolTimer > 0) return;

    // A ghost this close is met with the smoke, which drives it out of the
    // room. The team shares its supplies, so the stick is the team's.
    if (ghostDist <= DEFEND_RANGE && this.defenceTimer <= 0) {
      if (ctx.tools?.includes('smudge')) {
        const anchor = this.smudgeAnchor;
        // Precise when the host says: a blinded ghost needs no second
        // stick whatever it does. The stillness anchor is only the
        // fallback for contexts that cannot say (undefined field).
        const stillSmokedOut =
          ctx.ghostBlinded === true ||
          (ctx.ghostBlinded === undefined &&
            anchor !== null &&
            ctx.ghostPos !== null &&
            dist2(ctx.ghostPos, anchor) < 1);
        if (!stillSmokedOut) {
          use('smudge');
          this.smudgeAnchor = ctx.ghostPos ? { ...ctx.ghostPos } : null;
          this.defenceTimer = DEFENCE_COOLDOWN;
          this.toolTimer = TOOL_COOLDOWN;
          this.speak(ctx, 'Smoke. Keep it out of this room.');
          return;
        }
      }
    }

    // Nerve first: an investigator who cannot hold their nerve cannot read
    // a thermometer. On a tier that forbids medicine a pill does nothing
    // at all, so burning one would loop forever at low sanity and never
    // reach the reading tools below — skip it and read instead.
    if (
      this.sanity <= PILL_SANITY &&
      ctx.noMedication !== true &&
      ctx.tools?.includes('pills')
    ) {
      use('pills');
      this.toolTimer = TOOL_COOLDOWN;
      return;
    }

    const tool = this.pickTool(ctx, ghostDist);
    if (!tool) return;
    const took = use(tool);
    this.toolTimer = TOOL_COOLDOWN;
    // A reading that came back positive is worth telling the team about.
    if (took === true) this.speak(ctx, 'I have a reading on it.');
  }

  /**
   * Say something to the room.
   *
   * An investigator who never speaks is furniture. The team hears what the
   * investigators found and where the ghost was, which is the difference
   * between four people in a building and three statues.
   */
  private speak(ctx: BotContext, text: string): void {
    if (this.sayCooldown > 0) return;
    this.sayCooldown = 12;
    ctx.say?.(text);
  }

  /**
   * The tool the investigator reaches for.
   *
   * It cycles through the tools that read something, so the team gathers
   * different evidence instead of the same reading six times. The tool in the
   * player's hand is the player's: an investigator reads with their own.
   */
  private pickTool(ctx: BotContext, ghostDist: number): ToolId | null {
    const kit = ctx.tools && ctx.tools.length > 0 ? ctx.tools : DEFAULT_TOOLS;
    const readers = kit.filter((t) => READING_TOOLS.includes(t));
    const near = readers.filter((t) => GHOST_TOOLS.includes(t));
    const far = readers.filter((t) => ROOM_TOOLS.includes(t));
    // Near the ghost, the tools that read the ghost are worth reaching for.
    // Away from it, only the tools that read the room say anything at all.
    const pool = ghostDist <= TOOL_RANGE ? [...near, ...far] : far;
    const tools = pool.length > 0 ? pool : DEFAULT_TOOLS;
    const tool = tools[this.toolIndex % tools.length];
    this.toolIndex = (this.toolIndex + 1) % tools.length;
    this.carrying = tool;
    return tool;
  }

  /* ---------------------------------------------------------- movement */

  /** Point the bot at a destination and work out how to get there. */
  private setTarget(destination: Vec3 | null, ctx: BotContext): void {
    if (!destination) {
      this.hasTarget = false;
      this.path.length = 0;
      this.pathIndex = 0;
      return;
    }
    const same = this.hasTarget && dist3(this.target, destination) < 0.4;
    this.target.x = destination.x;
    this.target.y = destination.y;
    this.target.z = destination.z;
    this.hasTarget = true;
    // Keep the route while it is still good.
    if (
      same &&
      (this.pathIndex < this.path.length || dist3(this.pos, this.target) < ARRIVE)
    ) {
      return;
    }
    this.path.length = 0;
    this.pathIndex = 0;
    const route = ctx.findPath(ctx.level.nav, this.pos, this.target);
    if (route && route.length > 0) {
      this.path = route;
      this.pathIndex = 0;
    }
    // No route: the bot steers straight at the destination instead.
  }

  /** Walk the route, and fall back to steering when there is none. */
  private move(dt: number, ctx: BotContext): void {
    this.holding = false;
    if (this.hasTarget && dist3(this.pos, this.target) < ARRIVE) {
      if (this.mode === 'extract') {
        // The contract is won: hold station at the van.
        this.holding = true;
      } else {
        this.onArrive(ctx);
      }
    }

    let travelled = 0;
    const speed = this.speedFor();
    if (this.holding) {
      // Standing at the van: no sprint, and the stamina comes back.
      this.sprint = false;
    } else if (this.pathIndex < this.path.length) {
      const waypoint = this.path[this.pathIndex];
      const dx = waypoint.x - this.pos.x;
      const dy = waypoint.y - this.pos.y;
      const dz = waypoint.z - this.pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < WAYPOINT) {
        this.pathIndex++;
      } else {
        travelled = this.step(dx, dy, dz, d, speed, dt);
      }
    } else if (this.hasTarget) {
      // No usable route: walk straight at the destination so the bot never
      // freezes in place.
      const dx = this.target.x - this.pos.x;
      const dy = this.target.y - this.pos.y;
      const dz = this.target.z - this.pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1e-4) travelled = this.step(dx, dy, dz, d, speed, dt);
    }

    // Watchdog: a bot that has not moved for three seconds is a bug.
    this.stuckClock += dt;
    this.stuckDistance += travelled;
    if (this.stuckClock >= STUCK_TIME) {
      const idle =
        this.stuckDistance < STUCK_DISTANCE &&
        this.mode !== 'extract' &&
        this.mode !== 'dead';
      if (idle) this.unstick(ctx);
      this.stuckClock = 0;
      this.stuckDistance = 0;
    }
  }

  /** Take one step towards a point. Returns the distance covered. */
  private step(
    dx: number,
    dy: number,
    dz: number,
    d: number,
    speed: number,
    dt: number,
  ): number {
    const travel = Math.min(d, speed * dt);
    const scale = travel / d;
    this.pos.x += dx * scale;
    this.pos.y += dy * scale;
    this.pos.z += dz * scale;
    this.yaw = Math.atan2(-dx, -dz);
    return travel;
  }

  /** The bot reached its destination. Pick the next thing to do. */
  private onArrive(ctx: BotContext): void {
    this.hasTarget = false;
    this.path.length = 0;
    this.pathIndex = 0;
    this.targetRoomId = null;
    if (this.mode === 'investigate' && this.hasEvent) {
      // Sweep around the noise instead of standing on it.
      this.setTarget(this.sweepPoint(ctx), ctx);
    }
  }

  /** A point close to the noise, so the bot keeps looking around it. */
  private sweepPoint(ctx: BotContext): Vec3 {
    const angle = ctx.random() * Math.PI * 2;
    const r = 2 + ctx.random() * 3;
    return {
      x: this.eventPos.x + Math.cos(angle) * r,
      y: this.eventPos.y,
      z: this.eventPos.z + Math.sin(angle) * r,
    };
  }

  /** Throw the route away and head somewhere else. */
  private unstick(ctx: BotContext): void {
    this.path.length = 0;
    this.pathIndex = 0;
    if (this.mode === 'flee') {
      this.setTarget(this.awayPoint(ctx), ctx);
      return;
    }
    const rooms = this.rooms();
    const here = this.roomAt(this.pos);
    for (let i = 0; i < rooms.length; i++) {
      if (!here || rooms[i].id !== here.id) {
        this.targetRoomId = rooms[i].id;
        this.setTarget(rooms[i].pos, ctx);
        return;
      }
    }
    // Nowhere else to go: shuffle sideways.
    const angle = ctx.random() * Math.PI * 2;
    this.setTarget(
      {
        x: this.pos.x + Math.cos(angle) * 4,
        y: this.pos.y,
        z: this.pos.z + Math.sin(angle) * 4,
      },
      ctx,
    );
  }

  /* ------------------------------------------------------------ stamina */

  /** Walking speed for the current state. */
  private speedFor(): number {
    let speed: number;
    switch (this.mode) {
      case 'flee':
        speed = SPEED_FLEE;
        break;
      case 'extract':
        speed = SPEED_EXTRACT;
        break;
      case 'investigate':
        speed = SPEED_INVESTIGATE;
        break;
      case 'regroup':
        speed = SPEED_REGROUP;
        break;
      default:
        speed = SPEED_EXPLORE;
        break;
    }
    const wants = this.mode === 'flee' || this.mode === 'extract';
    if (wants) {
      if (this.sprint && this.stamina <= STAMINA_LOW) this.sprint = false;
      else if (!this.sprint && this.stamina >= STAMINA_HIGH) this.sprint = true;
    } else {
      this.sprint = false;
    }
    if (wants && !this.sprint) speed = Math.min(speed, SPEED_WALK);
    return speed;
  }

  private updateStamina(dt: number): void {
    let stamina = this.stamina + (this.sprint ? -9 : 6) * dt;
    if (stamina < 0) stamina = 0;
    else if (stamina > 100) stamina = 100;
    this.stamina = stamina;
  }
}

/** Creates the behaviour engine for one bot. */
export function createBotBehaviour(spawn: Vec3, tool?: ToolId | null): BotBehaviour {
  return new BotBehaviourEngine(spawn, tool);
}
