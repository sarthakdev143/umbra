/**
 * Network protocol and transport abstraction.
 *
 * Two transports implement the same interface:
 *   - TrysteroTransport : direct WebRTC (Nostr signalling), zero servers.
 *   - WsTransport       : relay through server/index.mjs for restricted networks.
 *
 * Authority model: the OWNER peer owns the simulation. Both transports decide who owns
 * the room the same way - the first peer of the room's join order, worked out from the
 * same events on every machine (see RoomLedger) - and both refuse a write that did not
 * come from that owner. A late joiner can trust the room's owner even if it never met
 * it, and when the owner leaves the room's next peer takes the contract over with it.
 */

import type {
  Difficulty,
  EvidenceId,
  GhostSnapshot,
  JournalEntry,
  Phase,
  PlayerInfo,
  PlayerState,
  ToolId,
  WorldEvent,
  WorldEventKind,
} from '../core/types';

export type ActKind =
  | 'equip'
  | 'use'
  | 'drop'
  | 'pickup'
  | 'door'
  | 'throw'
  | 'interact'
  | 'ready'
  | 'start'
  | 'objective'
  /** The investigator was caught on a permadeath contract. */
  | 'permadeath'
  | 'sanityPill'
  | 'smudge'
  | 'salt'
  | 'saltScatter'
  | 'crucifix'
  /** The team submitted the ghost from the evidence board. */
  | 'identify'
  | 'light';

/**
 * What the wire carries, and what each thing costs.
 *
 * The pipe is shared: chat, voice signalling, evidence and the world all
 * travel down it. The traffic is therefore sorted by what a late or lost
 * message costs:
 *
 *   - The world state, at 15 Hz (CONFIG.net.snapshotHz). One snapshot carries
 *     every player, the ghost and the events of the frame: roughly 0.4 kB for
 *     four investigators, so about 6 kB/s per peer. It is the only traffic
 *     that may be dropped - the next frame says everything the last one said
 *     - so a backlogged pipe loses frames and keeps the rest.
 *   - The match state, when it changes and at least twice a second. It is the
 *     whole contract in one value: the players, the journal, the objective,
 *     the ghost, the phase and the payout, so a machine that joins late gets
 *     the room whole in a single message. Roughly 1 kB, twice a second.
 *   - A player's own position, at 30 Hz (CONFIG.net.inputHz), in the peer's
 *     own signed slot: about 90 bytes, so roughly 2.7 kB/s per peer. On the
 *     relay transport a position queued behind a backed-up pipe is dropped
 *     rather than delivered stale (see setUserValue in ws-transport.ts); the
 *     next one carries the truth. On the P2P transport it is never dropped
 *     (congested() always returns false there).
 *   - The acts, the evidence and the chat: small, rare and never dropped.
 *     An evidence reading that arrives twice is recorded once; a chat line
 *     that arrives late is still a chat line.
 *   - The heartbeat: nothing goes out on its own. The owner republishes the
 *     match state on a timer, and that publication is the heartbeat: it says
 *     the owner is alive and it carries the contract with it.
 */
export type NetMessage =
  | { t: 'hello'; name: string; color: string }
  | {
      t: 'state';
      phase: Phase;
      seed: number;
      mapId: string;
      difficulty: Difficulty;
      players: PlayerInfo[];
    }
  | {
      t: 'snap';
      tick: number;
      players: PlayerState[];
      ghost: GhostSnapshot | null;
      events: WorldEvent[];
    }
  /**
   * A player action.
   *
   * The id is the guard against a message that arrives twice: the same act
   * sent again - a retransmission, a relay that repeated it - is the same act
   * and must not be applied a second time. An act without an id cannot be
   * guarded and is applied every time it arrives.
   */
  | { t: 'act'; kind: ActKind; payload?: unknown; id?: string }
  | {
      t: 'evidence';
      id: EvidenceId;
      tool: ToolId;
      value: number | string;
      /** True when the tier made the reading lie. */
      unreliable?: boolean;
    }
  | { t: 'journal'; entries: JournalEntry[] }
  | { t: 'chat'; id: string; text: string }
  /**
   * The contract's payout.
   *
   * The wallet is personal, so the host cannot credit everybody's balance out
   * of its own game. It publishes the whole award, the share each
   * investigator takes, and the breakdown that says where the money came
   * from; every machine then takes the share that belongs to it.
   */
  | {
      t: 'payout';
      payout: {
        /** The whole award, before it was split. */
        total: number;
        /** Player id -> the dollars that player takes. */
        shares: Record<string, number>;
        /**
         * The contract the payout belongs to, so a payout left over from an
         * earlier contract is ignored instead of paid twice.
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
      };
    }
  | { t: 'event'; kind: WorldEventKind; data?: unknown }
  | { t: 'ping'; ts: number }
  | { t: 'pong'; ts: number };

export interface PeerInfo {
  id: string;
  name?: string;
  color?: string;
}

/**
 * Metadata published next to a voice stream.
 *
 * It is a snapshot taken when the stream is published, so live push-to-talk
 * state travels over the signalling channel instead (VoiceSignal 'state').
 */
export type VoiceStreamMeta = {
  /** Tags the stream with its owning app so peers can ignore foreign streams. */
  appId: string;
  /** True when the publisher was transmitting at publish time. */
  talking: boolean;
  /** True when the publisher had muted themselves at publish time. */
  muted: boolean;
};

/**
 * Peer-to-peer signalling payload for voice.
 *
 * 'offer' / 'answer' / 'ice' negotiate a WebRTC connection on transports that
 * have no media channel of their own (the relay). 'state' carries the live
 * push-to-talk state and works on every transport.
 */
export type VoiceSignal =
  | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit }
  | { kind: 'state'; talking: boolean; muted: boolean };

export interface TransportEventMap {
  'peer-join': { id: string };
  'peer-leave': { id: string };
  message: { from: string; msg: NetMessage };
  'host-change': { id: string };
  /**
   * This machine's own identity in the room changed.
   *
   * A machine that comes back may find that the room has already counted it
   * as gone - the relay dropped a stale connection with the same id - and has
   * to take a new one. The game has to hear about it: the old id is no longer
   * this machine's.
   */
  'self-change': { id: string };
  voice: { id: string; stream: MediaStream };
  'voice-signal': { id: string; signal: VoiceSignal };
  status: { state: 'connecting' | 'connected' | 'failed' | 'closed'; detail?: string };
}

export type TransportEvent = keyof TransportEventMap;

export interface Transport {
  readonly kind: 'p2p' | 'relay';
  readonly selfId: string;
  readonly isHost: boolean;
  /**
   * The peer that owns the room.
   *
   * The owner is the first peer of the room's join order, which every machine
   * works out the same way (see RoomLedger). It is null when the room is
   * empty, and it is the one thing a machine may not decide for itself.
   */
  readonly ownerId: string | null;
  /** Full room identifier. For Trystero this is 'base~hostUserId'. */
  readonly roomId: string;
  readonly peers: ReadonlyMap<string, PeerInfo>;
  /** Broadcast a message, or target a single peer. */
  send(target: string | 'all', msg: NetMessage): void;
  /** Host-only: publish authoritative state. Non-host calls are ignored. */
  setAuthoritative(key: string, value: unknown): void;
  /**
   * Subscribe to an authoritative state key.
   *
   * The second argument is the peer that wrote the value, when the transport
   * knows it. The session refuses a value that did not come from the room's
   * owner, so a peer that answers a peer's write cannot take the contract
   * away from the host.
   */
  onAuthoritative(key: string, cb: (value: unknown, from?: string) => void): () => void;
  /** Write to this peer's own signed slot (e.g. its own position). */
  setUserValue(key: string, value: unknown): void;
  /** Subscribe to every peer's value for a user key. */
  onUserValue(key: string, cb: (id: string, value: unknown) => void): () => void;
  /** Current values for a user key, keyed by peer id. */
  getUserValues(key: string): Record<string, unknown>;
  on<K extends TransportEvent>(
    type: K,
    cb: (payload: TransportEventMap[K]) => void,
  ): () => void;
  /** Ask the host to re-send all authoritative state (used after a late join). */
  requestAuthoritative(): void;
  /**
   * Come back into the room after the connection dropped.
   *
   * The player keeps their identity: the room's order, the roster and the
   * payout split are all keyed by the peer's id, so a machine that lost the
   * connection and comes back is the same investigator it was. The room
   * answers the rejoin with the whole contract, so the player sees where the
   * night is rather than an empty lobby.
   */
  reconnect(): Promise<void>;
  /**
   * True when the pipe is backed up.
   *
   * The snapshot stream is the only traffic that may be dropped - the next
   * frame carries everything the last one did - so a backlogged pipe loses
   * frames rather than chat, evidence or voice.
   */
  congested?(): boolean;
  close(): void;

  /* --- Voice (all optional: a transport without them simply cannot carry voice) --- */

  /**
   * Publish a local media stream to the room. Implemented by transports with a
   * native media channel (Trystero). The stream is negotiated by the
   * transport; the caller only hands over a MediaStream.
   */
  addVoiceStream?(stream: MediaStream, metadata?: VoiceStreamMeta): void;
  /** Withdraw a stream published with addVoiceStream. */
  removeVoiceStream?(stream: MediaStream): void;
  /** Subscribe to media streams published by peers. */
  onVoiceStream?(
    cb: (peerId: string, stream: MediaStream, metadata?: VoiceStreamMeta) => void,
  ): () => void;
  /** Send a signalling payload to one peer, or to every peer with 'all'. */
  sendVoiceSignal?(target: string | 'all', signal: VoiceSignal): void;
  /** Subscribe to signalling payloads sent by peers. */
  onVoiceSignal?(cb: (peerId: string, signal: VoiceSignal) => void): () => void;
}

/**
 * The alphabet a room code is written in.
 *
 * The letters I and O and the digits 0 and 1 are left out: those are the
 * ones a player misreads on a screen, and a code that cannot be misread is a
 * code that can be read out loud. Every code the game publishes is written
 * in this alphabet, which is what makes a code that names no room tellable
 * from one that does.
 */
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** How long a room code is. */
const ROOM_CODE_LENGTH = 6;

/** 6-character human-friendly room code, e.g. 'K7QX4M'. */
export function makeRoomCode(seed = Math.floor(Math.random() * 0xffffffff)): string {
  let n = seed >>> 0;
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_ALPHABET[n % ROOM_ALPHABET.length];
    n = Math.floor(n / ROOM_ALPHABET.length) + (n % 7) * 1013904223;
    n >>>= 0;
  }
  return out;
}

/**
 * The room id as the room itself names it.
 *
 * A code is written in one alphabet and one case: the host publishes it
 * upper-case, and a player who types it in lower-case is naming the same
 * room. The room id of a peer-to-peer room carries the host's own badge
 * after a '~', and that part is left exactly as it is - it is the host's
 * name, not the room's.
 */
export function normaliseRoomId(roomId: string): string {
  const trimmed = roomId.trim();
  const at = trimmed.indexOf('~');
  if (at === -1) return trimmed.toUpperCase();
  return trimmed.slice(0, at).toUpperCase() + trimmed.slice(at);
}

/**
 * True when the string is a room code this game could have published.
 *
 * A room code is six characters from the game's alphabet, so a code that is
 * not written that way names no room the game has ever opened.
 */
export function isRoomCode(roomId: string): boolean {
  const code = normaliseRoomId(baseRoomId(roomId));
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!ROOM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/**
 * True when the room id was written like a room code but cannot be one.
 *
 * A code of the game's own length that carries a character the game's
 * alphabet does not have is not a code this game could ever have published:
 * no host has published one and no host will. It names no room, so the join
 * is refused before a socket is opened and the player is told the code is
 * wrong instead of being put in an empty room of their own.
 *
 * A room id of another length is not a code at all - it is a name - and is
 * left to the room itself to refuse.
 */
export function namesNoRoom(roomId: string): boolean {
  const code = normaliseRoomId(baseRoomId(roomId));
  if (code.length !== ROOM_CODE_LENGTH) return false;
  return !isRoomCode(code);
}

/** True when the identifier carries the Trystero host badge ('base~userId'). */
export function isHostRoomId(roomId: string): boolean {
  return roomId.includes('~');
}

export function baseRoomId(roomId: string): string {
  const i = roomId.indexOf('~');
  return i === -1 ? roomId : roomId.slice(0, i);
}

export function hostUserId(roomId: string): string | null {
  const i = roomId.indexOf('~');
  return i === -1 ? null : roomId.slice(i + 1);
}
