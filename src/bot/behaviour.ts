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
import type { GhostMode, ToolId, Vec3 } from '../core/types';
import { t } from '../game/text/index.js';
import type { TextKey, TextVars } from '../game/text/index.js';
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
 * What a tool use gave back.
 *
 * Older hosts answer only whether something was read (true/false). A host
 * that knows which reading was recorded can answer with this instead, so the
 * investigator names the evidence it actually found and does not re-announce
 * a reading the journal already holds.
 */
export interface BotToolResult {
  /** The evidence the tool read, e.g. emf5 or freezing. */
  evidence?: string;
  tool?: ToolId;
  value?: number | string;
  unreliable?: boolean;
  /** False when the host did not record the reading (duplicate or unknown). */
  recorded?: boolean;
}

/** The temperament that colours an investigator's lines. */
export type BotVoice = 'steady' | 'sharp' | 'nervy' | 'dry';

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
   * Optional: the ghost's mode right now. An absent mode is unknown, so the
   * bot does not claim a hunt it cannot confirm.
   */
  ghostMode?: GhostMode;
  /** Optional: the ghost is visible right now (a manifestation). */
  ghostVisible?: boolean;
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
  useTool?: (toolId: ToolId) => boolean | BotToolResult | void;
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

/** Distance (m) within which a held tool can pick up a reading. */
const TOOL_RANGE = 9;
/** Seconds between two tool uses. */
const TOOL_COOLDOWN = 1.2;
/** Seconds a ghost noise stays worth investigating. */
const EVENT_MEMORY = 30;
/** Distance (m) at which a destination counts as reached. */
const ARRIVE = 1.5;
/** Distance (m) within which a path waypoint counts as reached. */
const WAYPOINT = 0.35;
/** Seconds without progress before the bot assumes it is stuck. */
const STUCK_TIME = 3;
/** Metres of progress that count as "not stuck" over STUCK_TIME seconds. */
const STUCK_DISTANCE = 0.75;

/**
 * How one temperament handles the same house.
 *
 * Thresholds and room weights move with the voice, so the steady bot keeps
 * the old baseline and the others respond to the same ghost differently:
 * nervy backs off, smudges and pills sooner and stays closer to the team;
 * sharp works the ghost room harder; dry hangs back and roams further solo.
 */
interface VoiceProfile {
  /** Distance (m) at which the ghost becomes a threat and the bot runs. */
  fleeDistance: number;
  /** Distance (m) beyond which the ghost is no longer a threat. */
  safeDistance: number;
  /** Sanity at or below which the bot runs for its life. */
  panicSanity: number;
  /**
   * Distance (m) within which a ghost is close enough to be met with a
   * smudge. The team shares its supplies, so a teammate burning a stick
   * spends a stick; the stick buys the team a room the ghost is not in.
   */
  defendRange: number;
  /** Seconds between two defensive uses. */
  defenceCooldown: number;
  /**
   * Sanity at or below which the investigator takes a pill. An investigator
   * who is losing their mind cannot read a thermometer.
   */
  pillSanity: number;
  /**
   * Pills one investigator may draw from the shared team supplies in a
   * contract. The wallet holds 4 pills for the whole team, so a bot that
   * pills earlier (nervy) still stops before it drains the team's share.
   */
  pillBudget: number;
  /**
   * Smudge sticks one investigator may draw from the shared team supplies
   * in a contract. A wide defend range spends sticks sooner, so nervy gets
   * a tighter budget even though it still defends from further away.
   */
  smudgeBudget: number;
  /** Distance (m) within which the bot stops trying to rejoin the team. */
  groupRadius: number;
  /** Distance (m) beyond which the bot turns back to the team. */
  groupLeash: number;
  /** Room scoring weights for explore mode. */
  explore: {
    unvisited: number;
    visited: number;
    event: number;
    team: number;
    distance: number;
    leash: number;
  };
}

const VOICE_PROFILE: Readonly<Record<BotVoice, VoiceProfile>> = {
  steady: {
    fleeDistance: 6,
    safeDistance: 14,
    panicSanity: 40,
    defendRange: 8,
    defenceCooldown: 12,
    pillSanity: 35,
    pillBudget: 2,
    smudgeBudget: 2,
    groupRadius: 6,
    groupLeash: 22,
    explore: {
      unvisited: 16,
      visited: -14,
      event: 70,
      team: 18,
      distance: 0.7,
      leash: 2.5,
    },
  },
  sharp: {
    fleeDistance: 5.5,
    safeDistance: 13,
    panicSanity: 38,
    defendRange: 7.5,
    defenceCooldown: 11,
    pillSanity: 38,
    pillBudget: 2,
    smudgeBudget: 2,
    groupRadius: 7,
    groupLeash: 24,
    explore: {
      unvisited: 18,
      visited: -12,
      event: 90,
      team: 12,
      distance: 0.5,
      leash: 2.0,
    },
  },
  nervy: {
    fleeDistance: 8,
    safeDistance: 16,
    panicSanity: 50,
    defendRange: 10,
    defenceCooldown: 10,
    pillSanity: 45,
    pillBudget: 2,
    smudgeBudget: 1,
    groupRadius: 4,
    groupLeash: 16,
    explore: {
      unvisited: 12,
      visited: -10,
      event: 55,
      team: 32,
      distance: 0.85,
      leash: 4.0,
    },
  },
  dry: {
    fleeDistance: 5,
    safeDistance: 12,
    panicSanity: 32,
    defendRange: 6.5,
    defenceCooldown: 14,
    pillSanity: 28,
    pillBudget: 1,
    smudgeBudget: 1,
    groupRadius: 9,
    groupLeash: 28,
    explore: {
      unvisited: 24,
      visited: -20,
      event: 45,
      team: 8,
      distance: 0.45,
      leash: 1.2,
    },
  },
};

/**
 * Each temperament's tool preference order.
 *
 * The kit is shared but the investigators reach for different readers first,
 * so two bots in the same room do not file the same reading in lockstep.
 */
const VOICE_TOOL_ORDER: Readonly<Record<BotVoice, readonly ToolId[]>> = {
  steady: ['emf', 'spiritbox', 'dots', 'camera', 'thermometer', 'uv', 'book'],
  sharp: ['spiritbox', 'emf', 'dots', 'camera', 'uv', 'thermometer', 'book'],
  nervy: ['thermometer', 'dots', 'camera', 'book', 'uv', 'emf', 'spiritbox'],
  dry: ['book', 'camera', 'dots', 'uv', 'thermometer', 'spiritbox', 'emf'],
};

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

/* ----------------------------------------------------------------- voice */

/** Seconds between ordinary lines from one investigator. */
const SAY_COOLDOWN = 6;
/** Shorter gap for a warning that must not be swallowed by chatter. */
const URGENT_COOLDOWN = 4;
/** How many recent lines one investigator avoids repeating. */
const RECENT_LINES = 6;

const VOICES: readonly BotVoice[] = ['steady', 'sharp', 'nervy', 'dry'];

/** Each named investigator keeps a temperament of their own. */
const VOICE_BY_NAME: Readonly<Record<string, BotVoice>> = {
  Riley: 'steady',
  Morgan: 'sharp',
  Casey: 'nervy',
  Rowan: 'dry',
};

function voiceFor(name?: string): BotVoice {
  if (!name) return 'steady';
  const fixed = VOICE_BY_NAME[name];
  if (fixed) return fixed;
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return VOICES[Math.abs(hash) % VOICES.length]!;
}

/** One line per voice for every evidence a bot can read with its own tool. */
const READING_LINES: Readonly<Record<string, Readonly<Record<BotVoice, TextKey>>>> = {
  emf5: {
    steady: 'bot.reading.emf5.steady',
    sharp: 'bot.reading.emf5.sharp',
    nervy: 'bot.reading.emf5.nervy',
    dry: 'bot.reading.emf5.dry',
  },
  spiritbox: {
    steady: 'bot.reading.spiritbox.steady',
    sharp: 'bot.reading.spiritbox.sharp',
    nervy: 'bot.reading.spiritbox.nervy',
    dry: 'bot.reading.spiritbox.dry',
  },
  freezing: {
    steady: 'bot.reading.freezing.steady',
    sharp: 'bot.reading.freezing.sharp',
    nervy: 'bot.reading.freezing.nervy',
    dry: 'bot.reading.freezing.dry',
  },
  fingerprints: {
    steady: 'bot.reading.fingerprints.steady',
    sharp: 'bot.reading.fingerprints.sharp',
    nervy: 'bot.reading.fingerprints.nervy',
    dry: 'bot.reading.fingerprints.dry',
  },
  footprints: {
    steady: 'bot.reading.footprints.steady',
    sharp: 'bot.reading.footprints.sharp',
    nervy: 'bot.reading.footprints.nervy',
    dry: 'bot.reading.footprints.dry',
  },
  uv: {
    steady: 'bot.reading.uv.steady',
    sharp: 'bot.reading.uv.sharp',
    nervy: 'bot.reading.uv.nervy',
    dry: 'bot.reading.uv.dry',
  },
  dots: {
    steady: 'bot.reading.dots.steady',
    sharp: 'bot.reading.dots.sharp',
    nervy: 'bot.reading.dots.nervy',
    dry: 'bot.reading.dots.dry',
  },
  ball: {
    steady: 'bot.reading.ball.steady',
    sharp: 'bot.reading.ball.sharp',
    nervy: 'bot.reading.ball.nervy',
    dry: 'bot.reading.ball.dry',
  },
  writing: {
    steady: 'bot.reading.writing.steady',
    sharp: 'bot.reading.writing.sharp',
    nervy: 'bot.reading.writing.nervy',
    dry: 'bot.reading.writing.dry',
  },
};

/** Where a tool's reading lands when the host answers only true or false. */
const TOOL_EVIDENCE: Readonly<Record<string, string>> = {
  emf: 'emf5',
  spiritbox: 'spiritbox',
  thermometer: 'freezing',
  // With a boolean host result the UV reading could be uv, fingerprints or
  // footprints; the UV line stays true for all three. A host that returns
  // BotToolResult names the exact evidence instead.
  // shortcut: boolean host cannot tell the three UV evidence types apart, upgrade when main.useTool returns BotToolResult.
  uv: 'uv',
  dots: 'dots',
  camera: 'ball',
  book: 'writing',
};

type Situation =
  'complete' | 'hunt' | 'manifest' | 'threat' | 'sanity' | 'near' | 'smudge';

/** Two lines per situation per voice, so no two voices share a sentence. */
const LINES: Readonly<
  Record<Situation, Readonly<Record<BotVoice, readonly TextKey[]>>>
> = {
  complete: {
    steady: ['bot.say.complete.steady.1', 'bot.say.complete.steady.2'],
    sharp: ['bot.say.complete.sharp.1', 'bot.say.complete.sharp.2'],
    nervy: ['bot.say.complete.nervy.1', 'bot.say.complete.nervy.2'],
    dry: ['bot.say.complete.dry.1', 'bot.say.complete.dry.2'],
  },
  hunt: {
    steady: ['bot.say.hunt.steady.1', 'bot.say.hunt.steady.2'],
    sharp: ['bot.say.hunt.sharp.1', 'bot.say.hunt.sharp.2'],
    nervy: ['bot.say.hunt.nervy.1', 'bot.say.hunt.nervy.2'],
    dry: ['bot.say.hunt.dry.1', 'bot.say.hunt.dry.2'],
  },
  manifest: {
    steady: ['bot.say.manifest.steady.1', 'bot.say.manifest.steady.2'],
    sharp: ['bot.say.manifest.sharp.1', 'bot.say.manifest.sharp.2'],
    nervy: ['bot.say.manifest.nervy.1', 'bot.say.manifest.nervy.2'],
    dry: ['bot.say.manifest.dry.1', 'bot.say.manifest.dry.2'],
  },
  threat: {
    steady: ['bot.say.threat.steady.1', 'bot.say.threat.steady.2'],
    sharp: ['bot.say.threat.sharp.1', 'bot.say.threat.sharp.2'],
    nervy: ['bot.say.threat.nervy.1', 'bot.say.threat.nervy.2'],
    dry: ['bot.say.threat.dry.1', 'bot.say.threat.dry.2'],
  },
  sanity: {
    steady: ['bot.say.sanity.steady.1', 'bot.say.sanity.steady.2'],
    sharp: ['bot.say.sanity.sharp.1', 'bot.say.sanity.sharp.2'],
    nervy: ['bot.say.sanity.nervy.1', 'bot.say.sanity.nervy.2'],
    dry: ['bot.say.sanity.dry.1', 'bot.say.sanity.dry.2'],
  },
  near: {
    steady: ['bot.say.near.steady.1', 'bot.say.near.steady.2'],
    sharp: ['bot.say.near.sharp.1', 'bot.say.near.sharp.2'],
    nervy: ['bot.say.near.nervy.1', 'bot.say.near.nervy.2'],
    dry: ['bot.say.near.dry.1', 'bot.say.near.dry.2'],
  },
  smudge: {
    steady: ['bot.say.smudge.steady.1', 'bot.say.smudge.steady.2'],
    sharp: ['bot.say.smudge.sharp.1', 'bot.say.smudge.sharp.2'],
    nervy: ['bot.say.smudge.nervy.1', 'bot.say.smudge.nervy.2'],
    dry: ['bot.say.smudge.dry.1', 'bot.say.smudge.dry.2'],
  },
};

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
  /** Pills this investigator may still draw from the shared supplies. */
  private pillsLeft: number;
  /** Smudge sticks this investigator may still draw from the shared supplies. */
  private smudgesLeft: number;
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
  /** Temperament this investigator speaks with. */
  private readonly voice: BotVoice;
  /** The thresholds and room weights that temperament uses. */
  private readonly profile: VoiceProfile;
  /** Evidence types this investigator has already reported. */
  private readonly reported = new Set<string>();
  /** Recent lines, so this investigator does not repeat itself. */
  private readonly recentLines: TextKey[] = [];
  /** Whether the current low-sanity spell has been warned about. */
  private lowSanityWarned = false;
  /** Whether the ghost has already been called near in this approach. */
  private nearWarned = false;
  /** Position of the last room check, so the lookup is not every frame. */
  private readonly lastVisit: Vec3 = { x: 0, y: 0, z: 0 };
  /** Watchdog: seconds and metres travelled since the last check. */
  private stuckClock = 0;
  private stuckDistance = 0;

  constructor(spawn: Vec3, tool?: ToolId | null, name?: string) {
    this.pos = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.carrying = tool ?? null;
    this.voice = voiceFor(name);
    this.profile = VOICE_PROFILE[this.voice];
    this.pillsLeft = this.profile.pillBudget;
    this.smudgesLeft = this.profile.smudgeBudget;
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
        this.say(ctx, 'complete', true);
      }
    } else if (this.threatened(ghostDist)) {
      if (this.mode !== 'flee') {
        this.mode = 'flee';
        this.targetRoomId = null;
        this.setTarget(this.fleeTarget(ctx), ctx);
        this.nearWarned = false;
        const situation: Situation =
          ctx.ghostMode === 'hunt'
            ? 'hunt'
            : ctx.ghostVisible === true
              ? 'manifest'
              : 'threat';
        this.say(ctx, situation, true);
      }
    }
    this.warn(ctx, ghostDist);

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
    if (mate && dist2(this.pos, mate) > this.profile.groupRadius) {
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

  /** How good a room is as a next destination, weighed by temperament. */
  private scoreRoom(room: PlacedRoom, mate: Vec3 | null): number {
    const weights = this.profile.explore;
    let score = 0;
    if (this.visited.has(room.id)) score += weights.visited;
    else score += weights.unvisited;
    // The room the ghost was heard in is the interesting one.
    if (this.eventRoomId === room.id) score += weights.event;
    // Rooms the team has been in are safer to walk through.
    for (let i = 0; i < this.teamRooms.length; i++) {
      if (this.teamRooms[i] === room.id) {
        score += weights.team;
        break;
      }
    }
    score -= dist2(this.pos, room.pos) * weights.distance;
    if (mate) {
      const leash = dist2(mate, room.pos) - this.profile.groupLeash;
      if (leash > 0) score -= leash * weights.leash;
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
    if (ghostDist < this.profile.fleeDistance) return true;
    // Low sanity only matters while the ghost is still around.
    if (
      this.sanity <= this.profile.panicSanity &&
      ghostDist < this.profile.safeDistance
    ) {
      return true;
    }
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
    // room. The team shares its supplies, so the stick is the team's: each
    // investigator spends at most its temperament budget and leaves the
    // rest for the team (a refused spend also uses the attempt, so an empty
    // wallet cannot loop the bot on smudge).
    if (
      ghostDist <= this.profile.defendRange &&
      this.defenceTimer <= 0 &&
      this.smudgesLeft > 0
    ) {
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
          this.smudgesLeft--;
          use('smudge');
          this.smudgeAnchor = ctx.ghostPos ? { ...ctx.ghostPos } : null;
          this.defenceTimer = this.profile.defenceCooldown;
          this.toolTimer = TOOL_COOLDOWN;
          this.say(ctx, 'smudge', true);
          return;
        }
      }
    }

    // Nerve first: an investigator who cannot hold their nerve cannot read
    // a thermometer. On a tier that forbids medicine a pill does nothing
    // at all, so burning one would loop forever at low sanity and never
    // reach the reading tools below — skip it and read instead. The team
    // shares 4 pills, so each temperament has a per-contract attempt
    // budget: once spent (or refused by an empty wallet) the bot stops
    // trying and goes back to reading instead of looping on a dead pill.
    if (
      this.sanity <= this.profile.pillSanity &&
      this.pillsLeft > 0 &&
      ctx.noMedication !== true &&
      ctx.tools?.includes('pills')
    ) {
      this.pillsLeft--;
      use('pills');
      this.toolTimer = TOOL_COOLDOWN;
      return;
    }

    const tool = this.pickTool(ctx, ghostDist);
    if (!tool) return;
    const took = use(tool);
    this.toolTimer = TOOL_COOLDOWN;
    if (!took) return;
    const outcome: BotToolResult | null =
      typeof took === 'object' && took !== null ? took : null;
    if (outcome?.recorded === false) return;
    const sourceTool = outcome?.tool ?? tool;
    const evidence = outcome?.evidence ?? TOOL_EVIDENCE[sourceTool];
    if (!evidence || this.reported.has(evidence)) return;
    const table = READING_LINES[evidence];
    if (!table) return;
    // Findings are callouts: announce at once, in the room the tool was used.
    const said = this.speakPool(
      ctx,
      [table[this.voice]],
      { room: this.roomName() },
      true,
    );
    if (said) this.reported.add(evidence);
  }

  /**
   * Say a line from a situation pool.
   *
   * Returns false while the speech cooldown is still running, so a finding
   * that was not said yet can try again instead of being marked heard.
   */
  private say(ctx: BotContext, situation: Situation, urgent = false): boolean {
    return this.speakPool(
      ctx,
      LINES[situation][this.voice],
      { room: this.roomName() },
      urgent,
    );
  }

  /** Pick a line outside the recent no-repeat window and say it. */
  private speakPool(
    ctx: BotContext,
    pool: readonly TextKey[],
    vars?: TextVars,
    urgent = false,
  ): boolean {
    if (!urgent && this.sayCooldown > 0) return false;
    const key = this.pickLine(pool, ctx);
    this.sayCooldown = urgent ? URGENT_COOLDOWN : SAY_COOLDOWN;
    ctx.say?.(t(key, vars));
    return true;
  }

  /** A key from the pool the bot has not just used. */
  private pickLine(pool: readonly TextKey[], ctx: BotContext): TextKey {
    const fresh = pool.filter((key) => !this.recentLines.includes(key));
    const choices = fresh.length > 0 ? fresh : pool;
    const index = Math.min(
      choices.length - 1,
      Math.floor(ctx.random() * choices.length),
    );
    const key = choices[Math.max(0, index)]!;
    this.recentLines.push(key);
    if (this.recentLines.length > RECENT_LINES) this.recentLines.shift();
    return key;
  }

  /** Warn the team once per episode about nerve and a nearby ghost. */
  private warn(ctx: BotContext, ghostDist: number): void {
    if (this.mode === 'dead' || this.mode === 'extract') return;
    const panic = this.profile.panicSanity;
    const safe = this.profile.safeDistance;
    if (this.sanity <= panic) {
      if (!this.lowSanityWarned && this.say(ctx, 'sanity')) {
        this.lowSanityWarned = true;
      }
    } else if (this.sanity > panic + 5) {
      this.lowSanityWarned = false;
    }
    if (
      ghostDist < safe &&
      ghostDist >= this.profile.fleeDistance &&
      this.sanity > panic &&
      this.mode !== 'flee'
    ) {
      if (!this.nearWarned && this.say(ctx, 'near')) this.nearWarned = true;
    } else if (ghostDist > safe + 2) {
      this.nearWarned = false;
    }
  }

  /** The name of the room the bot is standing in. */
  private roomName(): string {
    const room = this.roomAt(this.pos);
    return room?.name || t('bot.room.unknown');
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
    const base = pool.length > 0 ? pool : DEFAULT_TOOLS;
    // Each temperament cycles its own order through the available readers.
    const tools = VOICE_TOOL_ORDER[this.voice].filter((t) => base.includes(t));
    const ordered = tools.length > 0 ? tools : DEFAULT_TOOLS;
    const tool = ordered[this.toolIndex % ordered.length]!;
    this.toolIndex = (this.toolIndex + 1) % ordered.length;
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
export function createBotBehaviour(
  spawn: Vec3,
  tool?: ToolId | null,
  name?: string,
): BotBehaviour {
  return new BotBehaviourEngine(spawn, tool, name);
}
