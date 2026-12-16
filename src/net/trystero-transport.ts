/**
 * Trystero (WebRTC over Nostr relays) transport. No game server required.
 *
 * The host creates the room with roles({selfAsAdmin:true}); Trystero then rewrites the
 * room id to 'base~<hostUserId>', which lets a guest verify from the room name alone
 * that the host is the admin. Shared state created in this room is fail-closed: only
 * the verified admin may write it.
 *
 * Two channels are used:
 *   - shared state  : authoritative, host-written, cryptographically signed.
 *   - user state    : one signed slot per peer, owner-written (each player's position).
 *
 * The room's owner is worked out the same way as on the relay (RoomLedger): the
 * first peer of the room's join order. Both transports therefore agree on who
 * owns a room that saw the same arrivals and departures.
 */

import { joinRoom as trysteroJoinRoom, roles as trysteroRoles } from 'trystero';
import type { MessageAction, SharedState, UserState } from 'trystero';
import { baseRoomId, hostUserId } from './protocol';
import { RoomLedger } from './room';
import type {
  NetMessage,
  PeerInfo,
  Transport,
  TransportEvent,
  TransportEventMap,
  VoiceSignal,
  VoiceStreamMeta,
} from './protocol';

const APP_ID = 'umbra.sarthakdev143.game';

/**
 * The part of a trystero room this transport uses.
 *
 * It is written down rather than inferred from trystero's own types so a room
 * can be stood in for: the proofs drive the transport with a room of their
 * own, because a real one needs a signalling network and a browser.
 */
export interface TrysteroRoomLike {
  getSelf(): Promise<{ userId: string; roomId: string }>;
  getPeers(): Record<string, unknown>;
  onPeerJoin(cb: (ctx: { peerId: string; userId?: string }) => void): void;
  onPeerLeave(cb: (ctx: { peerId: string; userId?: string }) => void): void;
  onError(cb: (err: { code?: string; message?: string }) => void): void;
  makeAction(key: string): MessageAction<unknown>;
  makeState(key: string, initial: unknown): SharedState<unknown>;
  makeUserState(
    key: string,
    initial: unknown,
    options: { roles: string },
  ): UserState<unknown>;
  addStream(stream: MediaStream, metadata?: unknown): Promise<void>;
  removeStream(stream: MediaStream): void;
  onPeerStream(
    cb: (stream: MediaStream, ctx: { peerId: string; metadata?: unknown }) => void,
  ): () => void;
  leave(): void;
}

/** Stands in for trystero's joinRoom and its roles plugin. */
export interface TrysteroDeps {
  joinRoom: (config: Record<string, unknown>, roomId: string) => TrysteroRoomLike;
  roles: (options?: { selfAsAdmin?: boolean }) => unknown;
}

const DEFAULT_DEPS: TrysteroDeps = {
  joinRoom: trysteroJoinRoom as unknown as TrysteroDeps['joinRoom'],
  roles: trysteroRoles as unknown as TrysteroDeps['roles'],
};

export interface TrysteroTransportOptions {
  /** Base room name (the 6-char code). */
  baseRoomId: string;
  /** True to create the room as host. */
  host: boolean;
  /** Full room id (with the ~userId badge) when joining as a guest. */
  joinRoomId?: string;
  password?: string;
  maxUsers?: number;
  /** Extra TURN servers for restrictive NATs. */
  turnConfig?: RTCIceServer[];
}

export class TrysteroTransport implements Transport {
  readonly kind = 'p2p' as const;
  selfId = '';
  roomId: string;
  readonly peers = new Map<string, PeerInfo>();

  /** The room's order and its owner. The one place the answer comes from. */
  private ledger: RoomLedger;
  private room: TrysteroRoomLike;
  private readonly deps: TrysteroDeps;
  private readonly config: Record<string, unknown>;
  private readonly wasHost: boolean;
  private listeners = new Map<TransportEvent, Set<(p: unknown) => void>>();
  private authValues = new Map<string, unknown>();
  /** Who wrote each cached value, so a cached value is not credited to the wrong peer. */
  private authFrom = new Map<string, string>();
  private actions = new Map<string, MessageAction<unknown>>();
  private voiceAction: MessageAction<VoiceSignal> | null = null;
  private states = new Map<string, SharedState<unknown>>();
  private userStates = new Map<string, UserState<unknown>>();
  private userValueListeners = new Map<
    string,
    Set<(id: string, value: unknown) => void>
  >();
  private closed = false;

  private constructor(
    room: TrysteroRoomLike,
    isHost: boolean,
    deps: TrysteroDeps,
    config: Record<string, unknown>,
  ) {
    this.room = room;
    this.deps = deps;
    this.config = config;
    this.wasHost = isHost;
    this.ledger = new RoomLedger('');
    this.roomId = '';
  }

  static async create(
    opts: TrysteroTransportOptions,
    deps: TrysteroDeps = DEFAULT_DEPS,
  ): Promise<TrysteroTransport> {
    const config = {
      appId: APP_ID,
      password: opts.password,
      maxUsers: opts.maxUsers ?? 4,
      use: [deps.roles({ selfAsAdmin: opts.host })],
      identity: 'local' as const,
      ...(opts.turnConfig?.length ? { turnConfig: opts.turnConfig } : {}),
    };

    const room = deps.joinRoom(
      config,
      opts.host ? opts.baseRoomId : (opts.joinRoomId ?? opts.baseRoomId),
    );
    const self = await room.getSelf();
    const t = new TrysteroTransport(room, opts.host, deps, config);
    t.selfId = self.userId;
    t.roomId = self.roomId;
    t.ledger = new RoomLedger(t.selfId);

    const peers = room.getPeers() as Record<string, unknown>;
    for (const id of Object.keys(peers)) t.peers.set(id, { id });

    // The room's order. The badge names the machine that opened the room, so
    // it is first; the peers that were already there follow in the order they
    // joined, and this machine is last because it just joined.
    const badge = hostUserId(self.roomId);
    const peerIds = Object.keys(peers);
    const ordered = badge ? [badge, ...peerIds.filter((id) => id !== badge)] : peerIds;
    t.ledger.reset([...ordered, t.selfId]);

    t.bindRoom(room);

    return t;
  }

  /** True when this machine owns the room. */
  get isHost(): boolean {
    return this.ledger.isOwner;
  }

  /** The peer that owns the room, as every machine works it out. */
  get ownerId(): string | null {
    return this.ledger.owner;
  }

  private emit<K extends TransportEvent>(type: K, payload: TransportEventMap[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        (fn as (p: TransportEventMap[K]) => void)(payload);
      } catch (err) {
        console.error('[transport]', type, err);
      }
    }
  }

  on<K extends TransportEvent>(
    type: K,
    cb: (payload: TransportEventMap[K]) => void,
  ): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb as (p: unknown) => void);
    return () => {
      set!.delete(cb as (p: unknown) => void);
    };
  }

  /** Broadcast channel for non-authoritative traffic (inputs, chat, world events). */
  private action(key: string): MessageAction<unknown> {
    let a = this.actions.get(key);
    if (!a) {
      a = this.room.makeAction(key) as unknown as MessageAction<unknown>;
      this.actions.set(key, a);
    }
    return a;
  }

  private state(key: string): SharedState<unknown> {
    let s = this.states.get(key);
    if (!s) {
      s = this.room.makeState(
        key,
        null as unknown as null,
      ) as unknown as SharedState<unknown>;
      this.states.set(key, s);
    }
    return s;
  }

  /**
   * Each peer owns one signed slot per key. These slots are open to their owner only
   * ('roles: *' means "the owner may write"), which is exactly the shape of a player
   * publishing its own position.
   */
  private userState(key: string): UserState<unknown> {
    let s = this.userStates.get(key);
    if (!s) {
      s = this.room.makeUserState(key, null as unknown as null, {
        roles: '*',
      }) as unknown as UserState<unknown>;
      this.userStates.set(key, s);
      const created = s;
      created.onChange((value: unknown, ctx: { userId: string }) => {
        const set = this.userValueListeners.get(key);
        if (!set) return;
        for (const fn of [...set]) {
          try {
            fn(ctx.userId, value);
          } catch (err) {
            console.error('[transport] user value', key, err);
          }
        }
      });
    }
    return s;
  }

  setUserValue(key: string, value: unknown): void {
    void this.userState(key).set(value as never);
  }

  onUserValue(key: string, cb: (id: string, value: unknown) => void): () => void {
    this.userState(key);
    let set = this.userValueListeners.get(key);
    if (!set) {
      set = new Set();
      this.userValueListeners.set(key, set);
    }
    set.add(cb);
    return () => {
      set!.delete(cb);
    };
  }

  getUserValues(key: string): Record<string, unknown> {
    return this.userState(key).getAll() as Record<string, unknown>;
  }

  send(target: string | 'all', msg: NetMessage): void {
    if (this.closed) return;
    const wire = this.action('umbra:msg');
    if (target === 'all') {
      void wire.send(msg);
    } else {
      void wire.send(msg, { target });
    }
  }

  setAuthoritative(key: string, value: unknown): void {
    if (!this.isHost) return;
    this.authValues.set(key, value);
    this.authFrom.set(key, this.selfId);
    // The relay transport hands the host its own value back, because a dumb
    // pipe never echoes a broadcast. Trystero's shared state does echo it, but
    // the echo is not guaranteed to arrive in the same tick, so the value is
    // handed over here as well and the session's version check throws the
    // second copy away.
    this.emit('__auth__' as TransportEvent, { key, value, from: this.selfId } as never);
    void this.state(key).set(value as never);
  }

  onAuthoritative(
    key: string,
    cb: (value: unknown, from?: string) => void,
  ): () => void {
    const s = this.state(key);
    const off = s.onChange((value: unknown, ctx: { peerId?: string }) => {
      this.authValues.set(key, value);
      if (ctx?.peerId) this.authFrom.set(key, ctx.peerId);
      cb(value, ctx?.peerId);
    });
    const current = s.get();
    if (current !== null && current !== undefined) {
      cb(current, this.authFrom.get(key));
    }
    return off;
  }

  requestAuthoritative(): void {
    if (this.isHost) {
      for (const [key, value] of this.authValues) {
        this.setAuthoritative(key, value);
      }
    }
  }

  /**
   * Come back into the room after the connection dropped.
   *
   * A guest leaves the dead room and joins the same one again: the room's
   * owner does not change, and the room answers with the whole contract. The
   * host of a peer-to-peer room cannot come back to the same room, because
   * the room dies with the machine that opened it; it opens a new one instead.
   */
  async reconnect(): Promise<void> {
    if (this.closed) throw new Error('this transport has been closed');
    const roomId = this.roomId;
    const base = baseRoomId(roomId);
    const wasHost = this.wasHost;
    try {
      this.room.leave();
    } catch {
      /* the room may already be gone */
    }
    const room = this.deps.joinRoom(this.config, wasHost ? base : roomId);
    this.room = room;
    const self = await room.getSelf();
    const previous = this.selfId;
    this.selfId = self.userId;
    if (previous && previous !== this.selfId) {
      // This machine is in the room under a new name. The game has to know:
      // the old id belongs to a connection that is gone.
      this.emit('self-change', { id: this.selfId });
    }
    this.roomId = self.roomId;
    this.ledger = new RoomLedger(this.selfId);
    this.peers.clear();
    this.states.clear();
    this.userStates.clear();
    this.actions.clear();
    this.voiceAction = null;
    // The room's order is worked out again from the room that was joined: the
    // badge names the machine that opened it and this machine is last,
    // because it just joined.
    const peers = room.getPeers() as Record<string, unknown>;
    for (const id of Object.keys(peers)) this.peers.set(id, { id });
    const badge = hostUserId(self.roomId);
    const peerIds = Object.keys(peers);
    const ordered = badge ? [badge, ...peerIds.filter((id) => id !== badge)] : peerIds;
    this.ledger.reset([...ordered, this.selfId]);
    this.bindRoom(room);
  }

  /** Wire the room's events to this transport. */
  private bindRoom(room: TrysteroRoomLike): void {
    room.onPeerJoin((ctx: { peerId: string }) => {
      this.peers.set(ctx.peerId, { id: ctx.peerId });
      this.ledger.admit(ctx.peerId);
      this.emit('peer-join', { id: ctx.peerId });
    });
    room.onPeerLeave((ctx: { peerId: string }) => {
      const wasOwner = this.ledger.owns(ctx.peerId);
      this.peers.delete(ctx.peerId);
      this.ledger.depart(ctx.peerId);
      if (wasOwner) this.emit('host-change', { id: this.ledger.owner ?? ctx.peerId });
      this.emit('peer-leave', { id: ctx.peerId });
    });
    room.onError((err: { code?: string; message?: string }) => {
      this.emit('status', {
        state: err.code === 'room-full' ? 'failed' : 'connecting',
        detail: err.message ?? err.code,
      });
    });
  }

  /**
   * True when the pipe is backed up.
   *
   * Never, on this transport: every action and every shared state is its own
   * channel, so a chat line does not queue behind a snapshot.
   */
  congested(): boolean {
    return false;
  }

  /* --- Voice ---------------------------------------------------------------- */

  /**
   * Trystero owns the WebRTC mesh, so voice is just a published media stream.
   * The microphone track is toggled with track.enabled (push-to-talk) and
   * never re-added, so no renegotiation is needed per push.
   */
  addVoiceStream(stream: MediaStream, metadata?: VoiceStreamMeta): void {
    void this.room
      .addStream(stream, metadata ? { metadata: { ...metadata } } : undefined)
      .catch((err: unknown) => {
        console.warn('[trystero] addStream failed:', err);
      });
  }

  removeVoiceStream(stream: MediaStream): void {
    this.room.removeStream(stream);
  }

  onVoiceStream(
    cb: (peerId: string, stream: MediaStream, metadata?: VoiceStreamMeta) => void,
  ): () => void {
    return this.room.onPeerStream((stream, ctx) => {
      const meta = ctx.metadata as VoiceStreamMeta | undefined;
      cb(ctx.peerId, stream, meta);
    });
  }

  /** Dedicated action channel for peer-to-peer voice signalling. */
  private voiceWire(): MessageAction<VoiceSignal> {
    let a = this.voiceAction;
    if (!a) {
      a = this.room.makeAction('umbra:voice') as unknown as MessageAction<VoiceSignal>;
      this.voiceAction = a;
    }
    return a;
  }

  sendVoiceSignal(target: string | 'all', signal: VoiceSignal): void {
    if (this.closed) return;
    void this.voiceWire().send(
      signal,
      target === 'all' ? { target: null } : { target },
    );
  }

  onVoiceSignal(cb: (peerId: string, signal: VoiceSignal) => void): () => void {
    return this.voiceWire().onMessage((data, ctx) => cb(ctx.peerId, data));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.room.leave();
    } catch {
      /* room may already be gone */
    }
    this.emit('status', { state: 'closed' });
  }
}
