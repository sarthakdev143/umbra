/**
 * Network protocol and transport abstraction.
 *
 * Two transports implement the same interface:
 *   - TrysteroTransport : direct WebRTC (Nostr signalling), zero servers.
 *   - WsTransport       : relay through server/index.mjs for restricted networks.
 *
 * Authority model: the HOST peer owns the simulation. In a Trystero room the host's
 * writes are signed by the 'roles' plugin (fail-closed: only verified admins may write
 * shared state), so a late joiner can trust the host even if it never met it.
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
  | {
      t: 'input';
      seq: number;
      mx: number;
      mz: number;
      yaw: number;
      pitch: number;
      sprint: boolean;
      crouch: boolean;
    }
  | { t: 'act'; kind: ActKind; payload?: unknown }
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
  voice: { id: string; stream: MediaStream };
  'voice-signal': { id: string; signal: VoiceSignal };
  status: { state: 'connecting' | 'connected' | 'failed' | 'closed'; detail?: string };
}

export type TransportEvent = keyof TransportEventMap;

export interface Transport {
  readonly kind: 'p2p' | 'relay';
  readonly selfId: string;
  readonly isHost: boolean;
  /** Full room identifier. For Trystero this is 'base~hostUserId'. */
  readonly roomId: string;
  readonly peers: ReadonlyMap<string, PeerInfo>;
  /** Broadcast a message, or target a single peer. */
  send(target: string | 'all', msg: NetMessage): void;
  /** Host-only: publish authoritative state. Non-host calls are ignored. */
  setAuthoritative(key: string, value: unknown): void;
  /** Subscribe to an authoritative state key. */
  onAuthoritative(key: string, cb: (value: unknown) => void): () => void;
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

/** 6-character human-friendly room code, e.g. 'K7QX4M'. */
export function makeRoomCode(seed = Math.floor(Math.random() * 0xffffffff)): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = seed >>> 0;
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[n % alphabet.length];
    n = Math.floor(n / alphabet.length) + (n % 7) * 1013904223;
    n >>>= 0;
  }
  return out;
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
