/**
 * The game session: owns the transport, the match state, and the host authority.
 *
 * Transport-agnostic by design. The host runs the ghost simulation and the world event
 * stream and publishes snapshots at 15 Hz; clients publish their input at 30 Hz and
 * render interpolated snapshots. Both the P2P and the relay transport behave identically
 * because the authority lives above the transport, not inside it.
 *
 * What the session guarantees
 * ---------------------------
 *  - One owner. The room's owner is worked out by the transport from the room's join
 *    order, and the session believes a published state only when it came from that
 *    owner. A peer that answers a peer's write cannot take the contract away.
 *  - A contract that carries on. When the owner leaves, the room's next peer owns it
 *    and the contract moves with it: the journal, the objective and the
 *    phase all stay, on the relay and in a peer-to-peer room alike.
 *  - A host secret. The ghost's identity is the host's alone until the night ends:
 *    it is published only in post_game, and is an explicit null before then.
 *  - A whole state. The contract travels as one value: the players, the journal, the
 *    objective, the phase and the payout. A machine that joins late is told
 *    what the room is instead of waiting for the room to change.
 *  - Once only. The same night is paid once, the same reading is recorded once and the
 *    same act is applied once, whatever order the messages arrive in.
 *  - A world that does not break. The frames are interpolated, and a ghost that has
 *    stopped being heard holds the last place it was seen rather than appearing in the
 *    middle of the floor.
 */

import type {
  Difficulty,
  EvidenceId,
  GhostSnapshot,
  JournalEntry,
  PlayerId,
  PlayerInfo,
  PlayerState,
  ToolId,
  WorldEvent,
} from '../core/types';
import { CONFIG } from '../core/config';
import { Rng } from '../core/rng';
import type { ActKind, NetMessage, Transport } from '../net/protocol';
import { Journal, emptyMatch, type MatchState, type Objective } from './match';
import { EVIDENCE_DEFS } from './data/evidence.js';
import { TOOL_DEFS } from './data/equipment.js';
import { GHOST_ROSTER } from './data/ghosts.js';
import type { FlightSnapshot, LandedTransform } from './props/thrown.js';
import { momentForEvent, voiceFor } from './audio-director/voices.js';
import { ruleFor } from './ghosts/rules.js';

/**
 * The contract's payout, as the host published it.
 *
 * The wallet is personal, so the host cannot credit everybody's balance out of its own
 * game. It publishes the whole award, the share each investigator takes, and the
 * breakdown that says where the money came from; every machine then takes the share that
 * belongs to it.
 */
export interface PayoutPayload {
  /** The whole award, before it was split. */
  total: number;
  /** Player id -> the dollars that player takes. */
  shares: Record<string, number>;
  /**
   * The contract the payout belongs to, so a payout left over from an earlier contract
   * is ignored instead of paid twice.
   */
  contractId: string;
  /** The host's breakdown, so every machine shows the same numbers. */
  breakdown?: {
    base: number;
    difficulty: number;
    objective: number;
    ghost: number;
    survival: number;
  };
}

/** What the network is doing, for the game to show the player. */
export interface NetStatus {
  /** True when the owner has stopped publishing the world. */
  stale: boolean;
  /** True when the pipe is backed up and the world stream is being dropped. */
  congested: boolean;
  /** The peer that owns the room. */
  ownerId: string | null;
}

/** A remote investigator's position, as last heard from the room. */
export interface RemotePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  sanity: number;
  stamina: number;
  dead: boolean;
  /** Whether their torch is on (wave 67), strict-true parse. */
  flashlightOn: boolean;
  /** Objective item kind this player claims to carry (wave 55), or null. */
  carryingItem?: string | null;
  /** Tool id this investigator holds (equipment), or null for bare hands. */
  carryingTool?: string | null;
  /** How long ago (in milliseconds) this position was heard. */
  age: number;
}

/** What the session needs to know about this machine to say hello again. */
export interface SessionIdentity {
  name?: string;
  color?: string;
  /**
   * The seed of the night, or absent for a fresh random one.
   *
   * The host's own random seed makes every contract a different building and
   * every CI run a different night (Date.now() at construction). A caller
   * that needs a fixed night for tests or capture passes the seed here; the
   * seed is then the same on every machine and the same every run.
   */
  seed?: number;
}

export interface SessionCallbacks {
  onState?: (state: MatchState) => void;
  onSnapshot?: (
    players: PlayerState[],
    ghost: GhostSnapshot | null,
    events: WorldEvent[],
  ) => void;
  onJournal?: (entries: JournalEntry[]) => void;
  /** The contract's payout, published by the host. */
  onPayout?: (payout: PayoutPayload) => void;
  onChat?: (id: PlayerId, text: string) => void;
  onEvidence?: (entry: JournalEntry) => void;
  /** An event raised on this machine, so the host hears its own world too. */
  onEvent?: (event: WorldEvent) => void;
  /**
   * A player action the host has to apply, e.g. a smudge that has to blind the
   * ghost. The ghost lives on the host, so the act has to travel there.
   */
  onAct?: (from: PlayerId, kind: string, payload: unknown) => void;
  onPlayersChanged?: (players: Record<string, PlayerInfo>) => void;
  /** The room changed hands. */
  onOwnerChange?: (ownerId: string | null) => void;
  /** The network's health changed. */
  onNet?: (status: NetStatus) => void;
}

const STATE_KEY = 'match';
/**
 * The match fields a published contract may overwrite locally. The journal is
 * rebuilt separately below, and the version (`seq`) is not match state.
 */
const STATE_FIELDS = [
  'phase',
  'seed',
  'mapId',
  'difficulty',
  'players',
  'objective',
  'ghostId',
  'contract',
  'money',
  'startedAt',
  'endedAt',
  'outcome',
  'resultReason',
  'ghostVotes',
  'payout',
  'props',
  'flights',
  'doors',
] as const satisfies readonly (keyof MatchState)[];
const SNAPSHOT_KEY = 'snapshot';
/** The key the game publishes each investigator's position under. */
const POSE_KEY = 'pose';

/** How often the owner republishes the contract, in milliseconds. */
const STATE_PERIOD_MS = 500;

/** How long the world may be silent before it counts as stale, in milliseconds. */
const STALE_MS = 1500;

/** How many frames the interpolation keeps. */
const SNAP_BUFFER = 6;

/** World events whose sound is the ghost's own voice (mirrors the director). */
const GHOST_VOICE_EVENTS: ReadonlySet<string> = new Set([
  'ghostEvent',
  'footstep',
  'ghostDeath',
]);

/** The ghost's own reach from its rules, or undefined when it has none. */
function ghostVoiceRange(ghostId: string): number | undefined {
  const range = ruleFor(ghostId).voiceRange;
  return typeof range === 'number' && Number.isFinite(range) && range > 0
    ? range
    : undefined;
}

/**
 * The wire form of a world event: no roster id, and no Mimic target id.
 *
 * The host's own copy keeps `ghost` for the director. Clients are told what
 * the ghost sounds like and how far it carries instead of which ghost it is;
 * a non-ghost event passes through untouched.
 */
function wireEvent(event: WorldEvent): WorldEvent {
  const data = event.data;
  if (!data || (!('ghost' in data) && !('copies' in data))) return event;
  const { ghost, copies: _copies, ...rest } = data;
  const ghostId = typeof ghost === 'string' && ghost ? ghost : null;
  const voice =
    event.kind === 'ghostEvent' && ghostId
      ? voiceFor(
          ghostId,
          momentForEvent(typeof rest.type === 'string' ? rest.type : undefined),
        )
      : null;
  const range =
    ghostId && GHOST_VOICE_EVENTS.has(event.kind)
      ? ghostVoiceRange(ghostId)
      : undefined;
  return {
    ...event,
    data: {
      ...rest,
      ...(voice ? { voice } : {}),
      ...(range !== undefined ? { voiceRange: range } : {}),
    },
  };
}

/** How many act ids are remembered, so a repeated act is applied once. */
const ACT_MEMORY = 64;

/** The clock the session reads. */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** A finite number, or null when the value is not one. */
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A number between 0 and 1. */
function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** The colour an investigator is drawn in when the room did not say a usable one. */
const DEFAULT_PLAYER_COLOR = '#8fa3b8';

/** A CSS hex colour, the only shape a player's colour may take. */
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * A colour that came from another machine, made safe.
 *
 * The lobby prints this colour into the roster, so a peer could have said
 * anything at all. It is a hex colour or it is the default.
 */
function playerColor(value: unknown): string {
  return typeof value === 'string' && HEX_COLOR.test(value)
    ? value
    : DEFAULT_PLAYER_COLOR;
}

/**
 * The tool each evidence id is credited to, and the tools the registry
 * knows. Every honest producer pairs per EvidenceDef.tool (equipment
 * readings, ghost tells and witnessed tells alike), so the pair is the
 * registry check: a known id with the wrong tool is not a reading.
 */
const EVIDENCE_TOOL = new Map(EVIDENCE_DEFS.map((d) => [d.id, d.tool] as const));
const KNOWN_TOOLS = new Set(TOOL_DEFS.map((d) => d.id));

/** The shortest way round from one angle to another, in radians. */
function shortestAngle(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/** One frame of the world, with the time it arrived. */
interface WorldFrame {
  at: number;
  players: PlayerState[];
  ghost: GhostSnapshot | null;
}

/**
 * The ghost between two frames.
 *
 * The older frame decides what the ghost is (its mode, whether it can be seen); the
 * position is worked out between the two. A newer frame without a ghost holds the ghost
 * where it was for as long as the interpolation runs behind the owner: a ghost that has
 * gone quiet is not a ghost that has moved to the middle of the floor. A despawn is not
 * that case - it reaches the drawn moment when the frame carrying it does, and the ghost
 * is cleared then.
 */
function blendGhost(
  older: GhostSnapshot | null,
  newer: GhostSnapshot | null,
  t: number,
): GhostSnapshot | null {
  if (!older) return newer;
  if (!newer) return older;
  return {
    ...older,
    pos: {
      x: older.pos.x + (newer.pos.x - older.pos.x) * t,
      y: older.pos.y + (newer.pos.y - older.pos.y) * t,
      z: older.pos.z + (newer.pos.z - older.pos.z) * t,
    },
    yaw: older.yaw + shortestAngle(older.yaw, newer.yaw) * t,
  };
}

export class GameSession {
  readonly transport: Transport;
  readonly match: MatchState = emptyMatch();
  readonly journal = new Journal();
  readonly rng: Rng;

  private cb: SessionCallbacks;
  private identity: SessionIdentity;
  private tick = 0;
  /** The version of the published state. */
  private stateSeq = 0;
  /** The version of the published world frame. */
  private snapSeq = 0;
  /** The newest state version this machine has applied. */
  private appliedState = -1;
  /**
   * The machine that wrote the contract this machine last applied.
   *
   * A version number only means something inside one owner's term: when the
   * room changes hands the new owner continues the contract, and its first
   * publication is the truth whatever version it carries.
   */
  private appliedOwner: string | null = null;
  /** The newest frame version this machine has applied. */
  private appliedSnapshot = -1;
  /** The machine that wrote the frame this machine last applied. */
  private appliedSnapOwner: string | null = null;
  /** The contracts this machine has already been paid for. */
  private paidContracts = new Set<string>();
  /** The act ids that have been applied, so a repeated act is applied once. */
  private seenActs: string[] = [];
  private seenActIds = new Set<string>();
  private actCounter = 0;
  private pendingEvents: WorldEvent[] = [];
  private unsubs: Array<() => void> = [];
  /** The world frames that have arrived, with the time they arrived. */
  private frames: WorldFrame[] = [];
  /** The events waiting to go out with the next frame. */
  private outEvents: WorldEvent[] = [];
  /** The ghost as the owner last published it. Never a made-up place. */
  private lastGhost: GhostSnapshot | null = null;
  /** When the last frame arrived. */
  private lastFrameAt = 0;
  /** The remote investigators' positions, as last heard. */
  private poses = new Map<string, { pose: RemotePose; at: number }>();
  /** First sighting of each sender claimed-dead pose, for onPose plausibility. */
  private deadClaims = new Map<string, { x: number; z: number; at: number }>();
  /** Per-peer receive rate buckets for chat/evidence floods (wave 45). */
  private rateBuckets = new Map<string, { tokens: number; at: number }>();
  /** The id this machine was last known under (self-change migration). */
  private lastSelfId = '';
  /** The id before that, kept so a payout keyed by it still credits us. */
  private prevSelfId = '';
  /** When the contract was last published. */
  private lastStateAt = 0;
  /** The heartbeat: the owner republishes the contract, the world is interpolated. */
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastStatus = '';

  constructor(
    transport: Transport,
    cb: SessionCallbacks = {},
    identity: SessionIdentity = {},
  ) {
    this.transport = transport;
    this.cb = cb;
    this.identity = identity;
    // The host names the night: a seed the caller supplied (a fixed test or
    // capture night) or a fresh one from the clock. Publishing the seed in
    // the state is what makes the building deterministic — the generator
    // reads it and every client sees it.
    this.rng = new Rng(identity.seed ?? Date.now() & 0xffffffff);
    this.match.seed = identity.seed ?? this.rng.int(1, 0x7fffffff);
    this.wire();
    // The machine says who it is. The owner puts it in the roster on that
    // word, so the room knows who is in it - and knows it again after a
    // rejoin, when the machine says it a second time.
    this.sayHello();
    // The contract is republished on a timer and the world is interpolated
    // between the frames that arrive. The game loop may also call advance(); both
    // drive the same clock, and the work is done by the time that has passed
    // rather than by the number of calls, so calling both is harmless.
    const period = Math.max(16, Math.round(1000 / CONFIG.net.snapshotHz));
    this.timer = setInterval(() => this.pulse(now()), period);
  }

  /* ------------------------------------------------------------- the room */

  /** The peer that owns the room, as every machine works it out. */
  get ownerId(): string | null {
    return this.transport.ownerId ?? null;
  }

  /** True when this machine owns the room. */
  get isOwner(): boolean {
    return this.transport.isHost;
  }

  /** The ghost as the owner last published it. */
  get ghost(): GhostSnapshot | null {
    return this.lastGhost;
  }

  private wire(): void {
    this.lastSelfId = this.transport.selfId;
    // A machine that has just joined asks the room what it is. Nothing ever
    // asked, so a client only learned the room by waiting for the host to
    // publish something, and the lobby stayed empty until it did.
    this.transport.requestAuthoritative();
    this.unsubs.push(
      this.transport.on('message', ({ from, msg }) => {
        void this.onMessage(from, msg);
      }),
    );
    this.unsubs.push(
      this.transport.onAuthoritative(STATE_KEY, (value, from) => {
        this.onPublishedState(value, from);
      }),
    );
    this.unsubs.push(
      this.transport.onAuthoritative(SNAPSHOT_KEY, (value, from) => {
        this.onPublishedFrame(value, from);
      }),
    );
    this.unsubs.push(
      this.transport.on('peer-join', () => {
        if (this.transport.isHost) this.publishState();
      }),
    );
    this.unsubs.push(
      this.transport.on('peer-leave', ({ id }) => {
        // The investigator is gone: their position is gone with them.
        this.poses.delete(id);
        this.deadClaims.delete(id);
        this.rateBuckets.delete(id + ':chat');
        this.rateBuckets.delete(id + ':evidence');
        this.rateBuckets.delete(id + ':act');
        this.rateBuckets.delete(id + ':hello');
      }),
    );
    this.unsubs.push(
      this.transport.on('host-change', ({ id }) => {
        // The room changed hands. The roster has to say who owns it now, or
        // every machine still shows the old host as the one in charge. The
        // player that just left keeps its badge until the game drops it from
        // the roster, because the game reads that badge to know whether the
        // contract has to be taken over.
        for (const player of Object.values(this.match.players)) {
          if (player.id === id) {
            player.isHost = true;
            continue;
          }
          if (!this.transport.peers.has(player.id)) continue;
          player.isHost = false;
        }
        this.cb.onOwnerChange?.(id);
        // The new owner publishes the contract straight away: the night
        // carries on without waiting for the next heartbeat.
        if (this.transport.isHost) this.publishState();
      }),
    );
    this.unsubs.push(
      this.transport.on('status', (s) => {
        if (s.state === 'connected') {
          // The machine is back in the room. Say who it is again, so the owner
          // puts it back in the roster, and ask the room what it is.
          this.lastSelfId = this.transport.selfId;
          this.sayHello();
          this.transport.requestAuthoritative();
        }
      }),
    );
    this.unsubs.push(
      this.transport.on('self-change', ({ id }) => {
        // The machine is in the room under a new id (ephemeral identity
        // re-minted on reconnect). Migrate our own footprint first: the
        // roster entry, our past journal readings and an already-synced
        // payout shares are all keyed by the old id, and nothing else
        // rekeys them locally - if this machine takes over as host in
        // the window before the next published state, its own published
        // roster would carry a ghost-self and no self.
        const prev = this.lastSelfId;
        this.prevSelfId = prev;
        this.lastSelfId = id;
        if (prev && prev !== id) {
          const mine = this.match.players[prev];
          if (mine) {
            delete this.match.players[prev];
            this.match.players[id] = { ...mine, id };
          }
          for (const entry of this.journal.list()) {
            if (entry.playerId === prev) entry.playerId = id;
          }
          this.match.journal = this.journal.list();
          if (this.match.payout) this.rekeyShare(this.match.payout, prev, id);
          if (this.match.ghostVotes?.[prev] !== undefined) {
            const votes = { ...this.match.ghostVotes };
            votes[id] = votes[prev];
            delete votes[prev];
            this.match.ghostVotes = votes;
          }
        }
        // Say who it is again, under the new name, and be told what the room is.
        this.sayHello();
        this.transport.requestAuthoritative();
      }),
    );
    this.unsubs.push(
      this.transport.onUserValue(POSE_KEY, (id, value) => {
        this.onPose(id, value);
      }),
    );
  }

  /**
   * The owner published the contract.
   *
   * A value that did not come from the room's owner is refused. The relay
   * carries whatever anybody sends it, and a peer that answers a peer's write
   * must not be able to take the contract away from the host.
   */
  private onPublishedState(value: unknown, from?: string): void {
    if (!this.fromOwner(from)) return;
    if (!value || typeof value !== 'object') return;
    const published = value as MatchState & { seq?: number };
    // The machine that wrote this contract.
    //
    // An older contract is an older contract: the owner republishes while a
    // machine is asking for the room, and the newer one is the truth. But a
    // version number only means something inside one owner's term. When the
    // room changes hands the new owner continues the contract, and its first
    // publication is the truth whatever version it carries - otherwise the
    // contract would be frozen at the version the old owner reached.
    const writer = from ?? this.transport.ownerId ?? this.transport.selfId;
    if (typeof published.seq === 'number') {
      if (writer === this.appliedOwner && published.seq <= this.appliedState) {
        return;
      }
      this.appliedState = published.seq;
    }
    this.appliedOwner = writer;
    // The host hears its own publication back; its local match is already the
    // truth, so only the journal rebuild and callbacks below apply.
    const hostEcho = writer === this.transport.selfId && this.transport.isHost;
    if (!hostEcho) {
      for (const field of STATE_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(published, field)) {
          (this.match as unknown as Record<string, unknown>)[field] = published[field];
        }
      }
    }
    // Props/flights deep-copied (wave 66): the field copy above shares
    // references on in-process transports, so a joiner mutating its copy
    // must not corrupt the published object. Caps bound a hostile or
    // corrupt host state for the joiner (flights 64 / props 256: generous
    // ceilings over planner maxima, one flight per throwable by the
    // re-throw rule in thrown.ts).
    if (published.props && typeof published.props === 'object') {
      const propsCopy: Record<string, LandedTransform> = {};
      let kept = 0;
      for (const [id, tr] of Object.entries(published.props)) {
        if (kept >= 256) break;
        if (!tr?.pos || !tr?.rot) continue;
        propsCopy[id] = { pos: { ...tr.pos }, rot: { ...tr.rot } };
        kept++;
      }
      this.match.props = propsCopy;
    }
    if (Array.isArray(published.flights)) {
      this.match.flights = published.flights
        .slice(0, 64)
        .map((f) => ({ ...f, from: { ...f.from }, to: { ...f.to } }));
    }
    // Doors ride the same copy+cap treatment (wave 69): deep-copied so a
    // joiner mutating its copy cannot corrupt the published object,
    // capped at 256 (generous ceiling over any planner door count).
    if (Array.isArray(published.doors)) {
      this.match.doors = published.doors
        .slice(0, 256)
        .filter((d) => !!d && typeof d.id === 'string' && typeof d.open === 'boolean')
        .map((d) => ({ id: d.id, open: d.open }));
    }
    // Votes are copied at the boundary (wave 76): a joiner mutating its copy
    // cannot corrupt the published object, and a hostile state is bounded to
    // one short ghost id per player.
    if (published.ghostVotes && typeof published.ghostVotes === 'object') {
      const votesCopy: Record<string, string> = {};
      let kept = 0;
      for (const [id, ghostId] of Object.entries(published.ghostVotes)) {
        if (kept >= 64) break;
        if (
          typeof ghostId !== 'string' ||
          ghostId.length === 0 ||
          ghostId.length > 64
        ) {
          continue;
        }
        votesCopy[id] = ghostId;
        kept++;
      }
      this.match.ghostVotes = votesCopy;
    }
    // The journal arrives whole with the contract. The local record is rebuilt
    // from it, so the next reading does not wipe the night's evidence.
    const entries = Array.isArray(published.journal) ? published.journal : [];
    this.journal.clear();
    for (const entry of entries) this.journal.add(entry);
    this.match.journal = this.journal.list();
    // Own past readings stay keyed by our previous id in the host
    // journal; rekey them on every rebuild so board attribution by
    // player id keeps resolving after an identity re-mint (wave 56/59).
    if (this.prevSelfId && this.prevSelfId !== this.transport.selfId) {
      for (const entry of this.journal.list()) {
        if (entry.playerId === this.prevSelfId) entry.playerId = this.transport.selfId;
      }
      this.match.journal = this.journal.list();
    }
    this.cb.onState?.(this.match);
    this.cb.onPlayersChanged?.(this.match.players);
    // The contract carries the payout as well as the message does, so a machine
    // that heard one and not the other is still paid exactly once.
    if (this.match.payout) this.applyPayout(this.match.payout);
  }

  /**
   * The owner published a frame of the world.
   */
  private onPublishedFrame(value: unknown, from?: string): void {
    if (!this.fromOwner(from)) return;
    if (!value || typeof value !== 'object') return;
    const published = value as {
      seq?: number;
      tick?: number;
      players?: PlayerState[];
      ghost?: GhostSnapshot | null;
      events?: WorldEvent[];
    };
    // A frame version only means something inside one owner's term: when the
    // room changes hands the new owner's frames are newer than anything the
    // old owner sent, whatever seq they carry. The old frames are dropped so
    // the handover does not blend two owners' worlds.
    const writer = from ?? this.transport.ownerId ?? this.transport.selfId;
    if (writer !== this.appliedSnapOwner) {
      this.appliedSnapshot = -1;
      this.appliedSnapOwner = writer;
      this.frames.length = 0;
    }
    if (typeof published.seq === 'number') {
      if (published.seq <= this.appliedSnapshot) return;
      this.appliedSnapshot = published.seq;
    }
    const at = now();
    const players = Array.isArray(published.players) ? published.players : [];
    const ghost = published.ghost ?? null;
    this.frames.push({ at, players, ghost });
    while (this.frames.length > SNAP_BUFFER) this.frames.shift();
    // A frame without a ghost is the owner saying the ghost is gone, so the last
    // sighting goes with it: a despawned ghost must stop being drawn, and the
    // fallback in interpolate() reads this value.
    this.lastGhost = ghost;
    for (const ev of published.events ?? []) this.outEvents.push(ev);
    this.lastFrameAt = at;
    if (this.transport.isHost) {
      // The owner has the truth in front of it; there is nothing to smooth.
      this.cb.onSnapshot?.(players, ghost, this.outEvents.splice(0));
      return;
    }
    this.interpolate(at);
  }

  /**
   * True when the value came from the room's owner.
   *
   * A transport that does not say who wrote a value is taken at its word. Both
   * transports do say: the relay carries the writer with the envelope, and
   * the peer-to-peer transport reads the writer off the connection the write
   * arrived on, so neither can be written by a stranger.
   */
  private fromOwner(from?: string): boolean {
    if (!from) return true;
    const owner = this.transport.ownerId ?? this.transport.selfId;
    return from === owner || from === this.transport.selfId;
  }

  /**
   * The world between two frames.
   *
   * The owner publishes the world at 15 Hz. On a good connection that is
   * smooth enough; on a bad one the frames arrive late and unevenly, and a
   * ghost that jumps from wall to wall is not a ghost. The two frames around
   * the moment being drawn are read and the place between them is worked out,
   * so the ghost moves at the speed it moves.
   *
   * When the frames stop arriving the ghost holds the last place it was seen:
   * a ghost that has stopped is wrong, but a ghost that appears in the middle
   * of the floor is worse.
   */
  private interpolate(at: number): void {
    if (this.frames.length === 0) return;
    const renderAt = at - CONFIG.net.interpDelayMs;
    let older: WorldFrame | null = null;
    let newer: WorldFrame | null = null;
    for (const frame of this.frames) {
      if (frame.at <= renderAt) older = frame;
      else if (!newer) newer = frame;
    }
    let players: PlayerState[] = [];
    let ghost: GhostSnapshot | null = null;
    if (older && newer) {
      const span = newer.at - older.at;
      const t = span > 0 ? clamp01((renderAt - older.at) / span) : 0;
      players = older.players;
      ghost = blendGhost(older.ghost, newer.ghost, t);
    } else if (older) {
      players = older.players;
      ghost = older.ghost;
    } else if (newer) {
      // The moment being drawn is before the first frame that arrived: show
      // the first thing that is known rather than nothing.
      players = newer.players;
      ghost = newer.ghost;
    }
    if (!ghost) ghost = this.lastGhost;
    this.cb.onSnapshot?.(players, ghost, this.outEvents.splice(0));
  }

  /* ------------------------------------------------------------ the world */

  /**
   * Host: push the authoritative match state to everyone.
   *
   * The payout travels with the state and nowhere else. It used to travel
   * twice — in a message of its own and inside the state — so every machine
   * was handed the same money twice and only the contract id kept it from
   * being paid twice. One channel, one payout, and the contract id is what
   * stops a night being paid again.
   */
  publishState(): void {
    if (!this.transport.isHost) return;
    // The contract's version keeps going up across a handover: the new owner
    // continues the contract rather than starting a new one, so a machine
    // that has seen a newer contract is never talked into an older one.
    this.stateSeq = Math.max(this.stateSeq, this.appliedState) + 1;
    this.lastStateAt = now();
    this.transport.setAuthoritative(STATE_KEY, {
      // The version. A machine that hears two states keeps the newer one, so
      // the contract cannot go backwards.
      seq: this.stateSeq,
      phase: this.match.phase,
      seed: this.match.seed,
      mapId: this.match.mapId,
      difficulty: this.match.difficulty,
      players: this.match.players,
      objective: this.match.objective,
      journal: this.journal.list(),
      // Host secret until the night ends: the identity is revealed only in
      // post_game, and is an explicit null before then.
      ghostId: this.match.phase === 'post_game' ? this.match.ghostId : null,
      // The placement travels with the night, so a machine that joins late is
      // told where the objective item stands by the same publication that
      // tells it what the night is.
      contract: this.match.contract ?? null,
      money: this.match.money,
      startedAt: this.match.startedAt,
      endedAt: this.match.endedAt,
      outcome: this.match.outcome,
      resultReason: this.match.resultReason,
      ghostVotes: this.match.ghostVotes ?? {},
      payout: this.match.payout,
      // Late-join prop fidelity (wave 66): carried only when present, so
      // lobby states stay byte-identical to before.
      ...(this.match.props ? { props: this.match.props } : {}),
      ...(this.match.flights ? { flights: this.match.flights } : {}),
      ...(this.match.doors ? { doors: this.match.doors } : {}),
    });
  }

  /** Host: publish one snapshot frame. */
  publishSnapshot(players: PlayerState[], ghost: GhostSnapshot | null): void {
    if (!this.transport.isHost) return;
    if (this.transport.congested?.()) {
      // The pipe is backed up. The world is the only traffic that may be
      // dropped - the next frame carries everything this one did - so this
      // frame goes and the chat, the evidence and the voice do not.
      return;
    }
    this.snapSeq = Math.max(this.snapSeq, this.appliedSnapshot) + 1;
    // The roster id never travels: clients get the evidence and audio
    // capability, never which ghost it is. The host's own copy is untouched.
    const { id: _hostOnlyId, ...wireGhost } = ghost ?? {};
    this.transport.setAuthoritative(SNAPSHOT_KEY, {
      seq: this.snapSeq,
      tick: this.tick,
      players,
      ghost: ghost ? wireGhost : null,
      events: this.pendingEvents.map(wireEvent),
    });
    this.pendingEvents.length = 0;
  }

  /** Queue a world event for the next snapshot (host only). */
  emit(event: WorldEvent): void {
    if (this.pendingEvents.length < 64) this.pendingEvents.push(event);
    this.cb.onEvent?.(event);
  }

  /** Broadcast a chat line. */
  chat(text: string, localId: PlayerId): void {
    this.transport.send('all', { t: 'chat', id: localId, text });
    this.cb.onChat?.(localId, text);
  }

  /**
   * Send a player action.
   *
   * The act travels to the host, which owns the ghost. The sender hears it
   * here as well, because the relay does not send a message back to the
   * machine that sent it: without this echo the investigator who submitted
   * the ghost waited for a contract that had already been won on the other
   * machine, and in a game of one the act went nowhere at all.
   *
   * The act carries an id, so an act that arrives twice is applied once.
   */
  act(kind: ActKind, payload: unknown): void {
    this.actCounter += 1;
    const id =
      this.transport.selfId +
      ':' +
      this.actCounter +
      ':' +
      Math.floor(now()).toString(36);
    this.rememberAct(id);
    this.transport.send('all', { t: 'act', kind, payload, id });
    this.cb.onAct?.(this.transport.selfId, kind, payload);
  }

  /**
   * Host: record evidence in the shared journal.
   *
   * A reading the tier made unreliable is marked as it is recorded, so the
   * board shows it and the deduction leaves it out: a reading that lies can
   * never rule the ghost that is in the building out of the contract.
   *
   * The journal keeps one reading per investigator per kind of evidence, so a
   * broadcast that arrives twice is recorded once.
   */
  recordEvidence(
    id: EvidenceId,
    tool: ToolId,
    value: number | string,
    playerId: PlayerId,
    unreliable?: boolean,
  ): void {
    // Boundary check, the one choke point for local and wire readings
    // alike: the (evidence, tool) pair must be the registered pairing
    // and the tool must be known, or it is not a reading.
    // Values are levels, temperatures, flags or short labels, so finite /
    // length checks are the whole sane range available - EvidenceDef
    // carries no per-evidence range to clamp to.
    // Provenance (round-9 evidence-semantics audit): for a REMOTE sender
    // the host is authoritative. The tier lie is rolled sender-side, so
    // the host cannot re-derive that roll — but it CAN check the reading
    // against the real ghost's evidence list, which it owns. An
    // off-list remote reading is forced unreliable even when the sender
    // cleared the flag, so a forged false positive can never narrow the
    // board away from the ghost in the building. Host-local producers
    // (host human, bots, ghost tells) keep the sender flag as-is: the
    // host ran them. An in-list forgery can still accelerate the correct
    // deduction — no wire proof can stop that short of host tool
    // simulation — but it can never name a wrong ghost.
    const remote = playerId !== this.transport.selfId;
    let markedUnreliable = unreliable === true;
    if (remote) {
      const ghostId = this.match.ghostId ?? this.lastGhost?.id ?? null;
      const possible = ghostId
        ? (GHOST_ROSTER.find((g) => g.id === ghostId)?.evidence.includes(id) ?? false)
        : (this.lastGhost?.evidence?.includes(id) ?? false);
      if (!possible) markedUnreliable = true;
    }
    const valueOk =
      typeof value === 'number'
        ? Number.isFinite(value)
        : typeof value === 'string' && value.length > 0 && value.length <= 64;
    const pairOk = EVIDENCE_TOOL.get(id) === tool;
    if (!pairOk || !KNOWN_TOOLS.has(tool) || !valueOk) {
      console.warn(
        '[session] rejected evidence ' +
          String(id) +
          ' via ' +
          String(tool) +
          ' from ' +
          playerId,
      );
      return;
    }
    // Rate bound (wave 45): readings are tool-paced, seconds apart, and
    // the bucket is checked only after validation so forged junk does
    // not spend honest tokens. 8 burst / 2 per s cannot touch honest
    // play; a flood of distinct valid pairs (which dedupe cannot
    // help) is dropped here instead of churning publishState.
    if (!this.rateOk(playerId + ':evidence', 8, 2)) {
      console.warn('[session] rate-limited evidence from ' + playerId);
      return;
    }
    const entry: JournalEntry = {
      evidence: id,
      tool,
      value,
      tick: this.tick,
      playerId,
      unreliable: markedUnreliable ? true : undefined,
    };
    if (!this.journal.add(entry)) return;
    this.match.journal = this.journal.list();
    // The journal is published before the evidence callback, so a win check
    // triggered by this reading sees the evidence that caused it.
    this.cb.onJournal?.(this.match.journal);
    this.cb.onEvidence?.(entry);
    this.publishState();
  }

  /**
   * Token bucket for inbound chat/evidence (wave 45). Refills
   * continuously; one token per accepted message.
   */
  private rateOk(key: string, cap: number, refillPerSec: number): boolean {
    const atMs = now();
    let bucket = this.rateBuckets.get(key);
    if (!bucket) {
      bucket = { tokens: cap, at: atMs };
      this.rateBuckets.set(key, bucket);
    }
    const elapsed = Math.max(0, (atMs - bucket.at) / 1000);
    bucket.tokens = Math.min(cap, bucket.tokens + elapsed * refillPerSec);
    bucket.at = atMs;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  }

  /**
   * The tier the night is played on.
   *
   * The tier is the room's, not this machine's: the owner picks it in the
   * lobby and every machine plays by it, so the state the room publishes has
   * to name it. A client that read the state before the owner named the tier
   * would play the wrong rules - no permadeath on a contract that has it, no
   * permanent hunt, no ban on the medicine.
   *
   * @param difficulty the tier the owner chose
   */
  setDifficulty(difficulty: Difficulty): void {
    if (!this.transport.isHost) return;
    if (this.match.difficulty === difficulty) return;
    this.match.difficulty = difficulty;
    this.publishState();
  }

  setObjective(objective: Objective | null): void {
    this.match.objective = objective;
    this.publishState();
  }

  /* ------------------------------------------------------------- the payouts */

  /**
   * The contract paid.
   *
   * The same night is paid once, whatever order the messages arrive in. The
   * contract id is the guard; the state carries the same payout as the
   * message, so a machine that hears one and not the other is still paid
   * exactly once.
   */
  /** Move a payout share from a previous self id to the current one. */
  private rekeyShare(payout: PayoutPayload, from: string, to: string): void {
    const shares = payout.shares;
    if (!shares || shares[to] !== undefined || shares[from] === undefined) return;
    shares[to] = shares[from];
    delete shares[from];
  }

  private applyPayout(payout: PayoutPayload | undefined): void {
    if (!payout) return;
    // A payout computed under our previous id (host finished while we
    // were mid-reconnect) still credits us under the new one.
    if (this.prevSelfId) {
      this.rekeyShare(payout, this.prevSelfId, this.transport.selfId);
    }
    const contractId = typeof payout.contractId === 'string' ? payout.contractId : '';
    // A payout without a contract id cannot be told from another one by its
    // id, so it is told by its shape: the same award with the same split is
    // the same award.
    const key = contractId
      ? contractId
      : 'unlabelled:' + payout.total + ':' + JSON.stringify(payout.shares ?? {});
    if (this.paidContracts.has(key)) return;
    this.paidContracts.add(key);
    this.cb.onPayout?.(payout);
  }

  /* ------------------------------------------------------------- the messages */

  private async onMessage(from: string, msg: NetMessage): Promise<void> {
    switch (msg.t) {
      case 'hello': {
        if (this.transport.isHost) {
          // Boundary check, like the colour: the wire name is untyped and
          // unbounded, and the lobby prints it as HTML. A non-string or
          // overlong name never reaches the roster; the sender keeps the
          // id-only fallback the OUTSIDE_ROOM path already uses.
          const rawName: unknown = msg.name;
          const knownName = this.match.players[from]?.name;
          const name =
            typeof rawName === 'string' && rawName.trim().length > 0
              ? rawName.trim().slice(0, 32)
              : typeof knownName === 'string' && knownName.length > 0
                ? knownName
                : 'Investigator';
          // Hello is a join/rejoin handshake, not a heartbeat: a generous
          // bucket (4 burst, 0.5/s) still covers reconnect storms, and
          // every accepted hello republishes the whole contract state.
          if (!this.rateOk(from + ':hello', 4, 0.5)) {
            console.warn('[session] rate-limited hello from ' + from);
            break;
          }
          const prev = this.match.players[from];
          const next = {
            id: from,
            name,
            // The colour is checked here, at the boundary: the lobby prints it.
            color: playerColor(msg.color),
            // The machine that owns the room is the host, whoever says hello:
            // a machine that took the contract over says hello too.
            isHost: from === this.transport.ownerId,
            isBot: false,
            ready: false,
          };
          // Unchanged roster entry: the publish below would bulldoze every
          // peer with the full state for nothing (hello floods).
          if (
            prev &&
            prev.name === next.name &&
            prev.color === next.color &&
            prev.isHost === next.isHost
          ) {
            break;
          }
          this.match.players[from] = next;
          this.cb.onPlayersChanged?.(this.match.players);
          this.publishState();
        }
        break;
      }
      case 'payout': {
        if (!this.fromOwner(from)) break;
        this.applyPayout(msg.payout);
        break;
      }
      case 'chat': {
        // Chat has no dedupe backstop: a generous bucket (4 burst, 1/s
        // refill, human-paced chat never reaches it) drops floods here.
        // The text is untyped on the wire: a non-string throws in the UI
        // escaper, and an unbounded string is clamped to a chat line.
        // Checked before the bucket so malformed spam cannot spend the
        // honest sender's own tokens... they are keyed by sender either
        // way, so shape first keeps the warning honest.
        const text: unknown = msg.text;
        if (typeof text !== 'string' || text.length === 0) break;
        if (!this.rateOk(from + ':chat', 4, 1)) {
          console.warn('[session] rate-limited chat from ' + from);
          break;
        }
        this.cb.onChat?.(from, text.slice(0, 200));
        break;
      }
      case 'evidence': {
        // Everyone records it: the sender records its own reading, and every peer
        // that receives the broadcast records it too.
        this.recordEvidence(msg.id, msg.tool, msg.value, from, msg.unreliable);
        break;
      }
      case 'act': {
        // The same act twice is the same act once. Dedupe is checked
        // WITHOUT remembering first (wave 48): an act dropped by the
        // flood bound must not burn its id, or a same-id retry after
        // refill would dedupe forever and sender/host diverge with no
        // recovery. The id is remembered only on accept; id-less acts
        // skip both, as before.
        if (msg.id && this.seenActIds.has(msg.id)) break;
        // Flood bound (wave 46), AFTER the dedupe check so retransmits
        // never spend tokens: honest acts are human/tool-paced (tool
        // uses seconds apart; objective/identify/permadeath one-shot),
        // so 8 burst / 2 per s has wide headroom and never touches them.
        if (!this.rateOk(from + ':act', 8, 2)) {
          console.warn('[session] rate-limited act from ' + from);
          break;
        }
        if (msg.id) this.rememberAct(msg.id);
        this.onAct(from, msg.kind, msg.payload);
        break;
      }
      default:
        break;
    }
  }

  /** Remember an act id, and forget the oldest ones. */
  private rememberAct(id: string): void {
    this.seenActIds.add(id);
    this.seenActs.push(id);
    while (this.seenActs.length > ACT_MEMORY) {
      const old = this.seenActs.shift();
      if (old !== undefined) this.seenActIds.delete(old);
    }
  }

  /** Host: dispatch a player action. */
  private onAct(from: string, kind: string, payload: unknown): void {
    this.cb.onAct?.(from, kind, payload);
  }

  /* ------------------------------------------------------------ the positions */

  /**
   * A remote investigator's position.
   *
   * The value is kept as it was heard. A position that is not a position - a
   * broken number, a hole in the message - is thrown away rather than put
   * into the world, because a ghost that chases a hole in the message runs
   * after nothing at all.
   */
  private onPose(id: string, value: unknown): void {
    if (id === this.transport.selfId) return;
    if (!value || typeof value !== 'object') return;
    const raw = value as Partial<RemotePose>;
    const x = num(raw.x);
    const y = num(raw.y);
    const z = num(raw.z);
    if (x === null || y === null || z === null) return;
    // World bounds, drop-don't-clamp: a clamped teleport still lies about
    // where the sender stands and the ghost targets from poses; dropping
    // keeps the last honest pose, which staleness handling covers.
    // Extents sourced from the level planner, duplicated here rather than
    // importing it into the session layer: CELL=2m and gridW<=40 /
    // gridD<=32 cells (level/rooms.ts:28,380-381) give an 80x64m building;
    // the van spawn sits 4m beyond bounds.min.z (level/generator.ts:1234),
    // so an 8m exterior margin (van offset + 2 cells) covers honest truck
    // poses. Y: 10 floors max (data/maps.ts:16) x 3m (rooms.ts:29) = 30m,
    // +2m jump apex/headroom (jumpSpeed 4.2, core/config.ts:23); below
    // ground the fall-rescue threshold (main.ts:4147, floor-1.2/spawn-3)
    // bounds how far a falling pose can dip before rescue.
    if (x < -8 || x > 88 || z < -8 || z > 72 || y < -3 || y > 32) {
      console.warn('[session] rejected out-of-bounds pose from ' + id);
      return;
    }
    // Sanity/stamina are clamped to their real maxima (CONFIG.sanity.max
    // and CONFIG.stamina.max, src/core/config.ts:29,40): a claimed 9999
    // sanity must not make the sender unhuntable to the ghost.
    const clampMax = (v: number, max: number): number => Math.min(Math.max(v, 0), max);
    // A dead claim is believed only once the sender has stayed put: it
    // anchors at first claim, confirms after 500 ms within 0.75 m, and is
    // revoked if a confirmed-dead pose starts moving again. A dead
    // player controller applies no movement input, so an honest corpse
    // stream is stationary; claiming dead while wandering never confirms.
    // (Host-corroborated death is main-side state and remains the stronger
    // source; this is the session-side plausibility bound.)
    let dead = raw.dead === true;
    const atMs = now();
    if (dead) {
      const claim = this.deadClaims.get(id);
      const confirmed = this.poses.get(id)?.pose.dead === true;
      if (!claim || Math.hypot(x - claim.x, z - claim.z) > 0.75) {
        this.deadClaims.set(id, { x, z, at: atMs });
        dead = false;
      } else if (!confirmed && atMs - claim.at < 500) {
        dead = false;
      }
    } else {
      this.deadClaims.delete(id);
    }
    this.poses.set(id, {
      at: atMs,
      pose: {
        x,
        y,
        z,
        yaw: num(raw.yaw) ?? 0,
        // Pitch clamped to the controller clamp +-1.45
        // (player/controller.ts:178): pitch is non-periodic, unlike yaw,
        // so an unbounded claim would fold the avatar; the avatar setter
        // clamps again at +-pi/2 (player/avatar.ts:272). Defence in depth.
        pitch: Math.max(-1.45, Math.min(1.45, num(raw.pitch) ?? 0)),
        crouch: raw.crouch === true,
        sprint: raw.sprint === true,
        flashlightOn: raw.flashlightOn === true,
        sanity: clampMax(num(raw.sanity) ?? CONFIG.sanity.max, CONFIG.sanity.max),
        stamina: clampMax(num(raw.stamina) ?? CONFIG.stamina.max, CONFIG.stamina.max),
        dead,
        // Carrier claim (wave 55): sender-asserted item kind, shape-bounded
        // only; takeover adoption cross-checks kind/freshness/aliveness.
        carryingItem:
          typeof raw.carryingItem === 'string' &&
          raw.carryingItem.length > 0 &&
          raw.carryingItem.length <= 16
            ? raw.carryingItem
            : null,
        // Held tool: sender-asserted id, shape-bounded only; the avatar
        // treats unknown ids as bare hands, so nothing trusts this value.
        carryingTool:
          typeof raw.carryingTool === 'string' &&
          raw.carryingTool.length > 0 &&
          raw.carryingTool.length <= 24
            ? raw.carryingTool
            : null,
        age: 0,
      },
    });
  }

  /**
   * The remote investigators' positions, as last heard.
   *
   * The game should read the room through this and not through the
   * transport's own values: a position that was never heard is not there,
   * and one that is stale says how stale it is.
   */
  remotePoses(): Record<string, RemotePose> {
    const at = now();
    const out: Record<string, RemotePose> = {};
    for (const [id, rec] of this.poses) {
      out[id] = { ...rec.pose, age: at - rec.at };
    }
    return out;
  }

  /* --------------------------------------------------------------- the rejoin */

  /**
   * Come back into the room after the connection dropped.
   *
   * The transport rejoins under the same id, so the player is the same
   * investigator: the room's order, the roster and the payout split still
   * mean the same thing. The room answers with the whole contract, and this
   * machine says who it is again so that the owner puts it back in the roster.
   */
  async reconnect(): Promise<void> {
    await this.transport.reconnect();
    this.sayHello();
    this.transport.requestAuthoritative();
  }

  /** Say who this machine is, so the owner can put it in the roster. */
  private sayHello(): void {
    const me = this.match.players[this.transport.selfId];
    const name = this.identity.name ?? me?.name ?? 'Investigator';
    const color = this.identity.color ?? me?.color ?? '#8fa3b8';
    this.transport.send('all', { t: 'hello', name, color });
  }

  /* ---------------------------------------------------------------- the clock */

  /** Host tick bookkeeping. */
  advance(dt: number): void {
    void dt;
    this.tick += 1;
    this.pulse(now());
  }

  /** The work that is done by the clock rather than by the number of calls. */
  private pulse(at: number): void {
    // The owner republishes the contract on a timer, so a machine that joins
    // late is told what the room is without having to ask for it twice.
    if (this.transport.isHost && at - this.lastStateAt >= STATE_PERIOD_MS) {
      this.publishState();
    }
    if (!this.transport.isHost) this.interpolate(at);
    this.reportStatus(at);
  }

  /** True when the owner has stopped publishing the world. */
  private ghostStale(at: number): boolean {
    if (this.transport.isHost) return false;
    if (this.lastFrameAt === 0) return false;
    return at - this.lastFrameAt > STALE_MS;
  }

  /** Tell the game what the network is doing, when it changes. */
  private reportStatus(at: number): void {
    const stale = this.ghostStale(at);
    const congested = this.transport.congested?.() ?? false;
    const ownerId = this.transport.ownerId ?? null;
    const signature = stale + '|' + congested + '|' + (ownerId ?? '');
    if (signature === this.lastStatus) return;
    this.lastStatus = signature;
    this.cb.onNet?.({ stale, congested, ownerId });
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
