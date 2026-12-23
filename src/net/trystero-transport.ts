/**
 * Trystero (WebRTC over Nostr relays) transport. No game server required.
 *
 * Who owns the room
 * -----------------
 * The room's owner is the first peer of the room's join order, worked out the
 * same way on both transports (see RoomLedger). The library is not asked who
 * the admin is.
 *
 * The roles plugin binds the room's admin to the machine that opened the room,
 * and that binding never moves: the admin role is the room's root admin and
 * is never handed on. So a contract written into the library's shared state
 * belongs to the machine that opened the room for as long as the room lives,
 * and dies with it. The peer-to-peer room could not hand the contract over.
 *
 * So the contract does not live in the shared state. It travels on an action
 * channel of its own ('umbra:auth'), and the room's ledger decides who may
 * write it: the owner, and nobody else. Every machine hears the same writes
 * and refuses the ones that did not come from the owner it knows, so the room
 * has one writer at a time - and a new one as soon as the old one leaves. The
 * relay transport works the same way over its own envelopes, so the two
 * transports carry the contract the same way.
 *
 * The peers' names
 * ----------------
 * A peer is named by its user id and not by its connection id: the user id is
 * the same on every machine and the same after a reconnection, so the room's
 * order, the roster and the payout split mean the same thing everywhere. The
 * connection id is kept beside it, for the sends that name one peer.
 *
 * Three kinds of channel are used:
 *   - the contract's channels : one per authoritative value, written by the
 *                                owner (the whole match state, the world
 *                                frames). Each value has a channel of its own,
 *                                so the contract never waits behind the world.
 *   - the request channel     : "what is the room?", answered by the owner.
 *   - user state              : one signed slot per peer, owner-written (each
 *                                player's position).
 */

import { joinRoom as trysteroJoinRoom, roles as trysteroRoles } from 'trystero';
import type { MessageAction, UserState } from 'trystero';
import { t } from '../game/text/index.js';
import { baseRoomId, hostUserId, namesNoRoom, normaliseRoomId } from './protocol';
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
 * The channel a request for the contract travels on.
 *
 * The contract itself travels on a channel of its own for every value it
 * holds, so the contract never queues behind the world stream and the world
 * stream never queues behind the contract. A chat line is on a third channel
 * again.
 */
export const AUTH_ACTION = 'umbra:auth';

/** The channel one authoritative value travels on. */
export function authChannel(key: string): string {
  return AUTH_ACTION + ':' + key;
}

/**
 * What travels on the contract's channel.
 *
 * The same shapes the relay uses, so the two transports behave the same way:
 * the relay forwards these envelopes, this transport sends them on a channel.
 */
export type AuthPayload =
  { kind: 'auth'; key: string; value: unknown } | { kind: 'auth-req' };

/**
 * The part of a trystero room this transport uses.
 *
 * It is written down rather than inferred from trystero's own types so a room
 * can be stood in for: the proofs drive the transport with a room of their
 * own, because a real one needs a signalling network and a browser.
 */
export interface TrysteroRoomLike {
  getSelf(): Promise<{ userId: string; roomId: string }>;
  /** The peers in the room, keyed by their connection id. */
  getPeers(): Record<string, { userId?: string }>;
  onPeerJoin(cb: (ctx: { peerId: string; userId?: string }) => void): void;
  onPeerLeave(cb: (ctx: { peerId: string; userId?: string }) => void): void;
  onError(cb: (err: { code?: string; message?: string }) => void): void;
  makeAction(key: string): MessageAction<unknown>;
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
  /** The channel a message to the room travels on. */
  private msgAction: MessageAction<NetMessage> | null = null;
  /** The channel each authoritative value travels on. */
  private valueActions = new Map<string, MessageAction<AuthPayload>>();
  /** The channel a request for the contract travels on. */
  private requestAction: MessageAction<AuthPayload> | null = null;
  private voiceAction: MessageAction<VoiceSignal> | null = null;
  /** Voice-signal subscribers; they survive a reconnect (see voiceWire). */
  private voiceSignalListeners = new Set<
    (peerId: string, signal: VoiceSignal) => void
  >();
  private userStates = new Map<string, UserState<unknown>>();
  /** The library's connection id for each peer, for a send that names one peer. */
  private peerIds = new Map<string, string>();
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
      // 'none', not 'local': a persisted local identity is shared by every
      // tab in this browser profile, so two tabs would collide as one peer.
      // 'none' is the library ephemeral per-instance identity (@trystero-p2p/core
      // identity resolution): each tab is its own peer. A reconnect therefore
      // re-registers under a fresh id, which self-change already announces.
      identity: 'none' as const,
      ...(opts.turnConfig?.length ? { turnConfig: opts.turnConfig } : {}),
    };

    // The room is named the way the room itself names it: one alphabet,
    // one case. A code the host published upper-case names the same room when
    // it is typed in lower-case, and a code that no host could have
    // published names no room at all - the join is refused before the room is
    // entered, and the player is told why.
    const base = normaliseRoomId(opts.baseRoomId);
    const join = normaliseRoomId(opts.joinRoomId ?? opts.baseRoomId);
    if (namesNoRoom(base)) {
      throw new Error(t('menu.join.error.unreachable'));
    }
    const room = deps.joinRoom(config, opts.host ? base : join);
    const self = await room.getSelf();
    const transport = new TrysteroTransport(room, opts.host, deps, config);
    transport.selfId = self.userId;
    transport.roomId = self.roomId;
    transport.ledger = new RoomLedger(transport.selfId);
    transport.readPeers(room);
    transport.ledger.reset(transport.roomOrder([...transport.peers.keys()]));

    transport.bindRoom(room);

    return transport;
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

  /**
   * The channel for non-authoritative traffic (inputs, chat, world events).
   *
   * A line that arrives is handed on with the writer named the same way every
   * other channel names it: by its user id, read off the connection.
   */
  private msgWire(): MessageAction<NetMessage> {
    let a = this.msgAction;
    if (!a) {
      a = this.room.makeAction('umbra:msg') as unknown as MessageAction<NetMessage>;
      this.msgAction = a;
      a.onMessage((data, ctx) => {
        this.emit('message', { from: this.idOf(ctx), msg: data });
      });
    }
    return a;
  }

  /**
   * The channel one authoritative value travels on.
   *
   * A channel of its own for every value, so the contract and the world
   * stream never wait for one another.
   */
  private valueWire(key: string): MessageAction<AuthPayload> {
    let a = this.valueActions.get(key);
    if (!a) {
      a = this.room.makeAction(
        authChannel(key),
      ) as unknown as MessageAction<AuthPayload>;
      this.valueActions.set(key, a);
      a.onMessage((data, ctx) => {
        this.onValueMessage(key, data, ctx);
      });
    }
    return a;
  }

  /** The channel a request for the contract travels on. */
  private requestWire(): MessageAction<AuthPayload> {
    let a = this.requestAction;
    if (!a) {
      a = this.room.makeAction(AUTH_ACTION) as unknown as MessageAction<AuthPayload>;
      this.requestAction = a;
      a.onMessage((data, ctx) => {
        this.onRequestMessage(data, ctx);
      });
    }
    return a;
  }

  /**
   * A peer is named by its user id.
   *
   * The user id is the same on every machine, so the room's order, the roster
   * and the payout split mean the same thing everywhere. The connection id is
   * only used to address a send.
   */
  private idOf(ctx: { peerId: string; userId?: string }): string {
    return ctx.userId ?? this.userIdOfPeer(ctx.peerId) ?? ctx.peerId;
  }

  /** The user id of the peer on that connection, when this machine knows it. */
  private userIdOfPeer(peerId: string): string | undefined {
    for (const [userId, id] of this.peerIds) {
      if (id === peerId) return userId;
    }
    return undefined;
  }

  /** The connection id of a peer, for a send that names one peer. */
  private peerIdOf(userId: string): string | undefined {
    return this.peerIds.get(userId);
  }

  /** The peers the room knows about, named by their user id. */
  private readPeers(room: TrysteroRoomLike): void {
    const peers = room.getPeers() as Record<string, { userId?: string }>;
    for (const [peerId, info] of Object.entries(peers)) {
      const id = info?.userId ?? peerId;
      this.peers.set(id, { id });
      this.peerIds.set(id, peerId);
    }
  }

  /**
   * The room's order, as every machine works it out.
   *
   * The badge in the room's name says which machine opened the room, and that
   * machine is first while it is still in the room. Every other peer id,
   * this machine included, is sorted by code unit - the same order on every
   * machine, whatever order the local peer list happened to arrive in.
   *
   * The badge is only used while the machine it names is still in the room. A
   * room whose owner has left must not go on electing it: the room would have
   * an owner that is not there, and nobody would be able to write the
   * contract.
   */
  private roomOrder(peerIds: readonly string[]): string[] {
    const badge = hostUserId(this.roomId);
    const ids = [...new Set([...peerIds, this.selfId])].filter(Boolean);
    ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (badge && ids.includes(badge)) {
      return [badge, ...ids.filter((id) => id !== badge)];
    }
    return ids;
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
    const wire = this.msgWire();
    if (target === 'all') {
      void wire.send(msg);
      return;
    }
    const peerId = this.peerIdOf(target);
    // A peer that is not in the room cannot be reached. The message goes
    // nowhere rather than to a stranger.
    if (!peerId) return;
    void wire.send(msg, { target: peerId });
  }

  /**
   * The owner publishes the contract.
   *
   * Only the owner may write it. The ledger decides who the owner is, so the
   * machine that opened the room and the machine that took the room over are
   * both able to write, and nobody else is.
   */
  setAuthoritative(key: string, value: unknown): void {
    if (this.closed) return;
    if (!this.isHost) return;
    this.authValues.set(key, value);
    this.authFrom.set(key, this.selfId);
    // The relay hands the host its own value back, because a dumb pipe never
    // echoes a broadcast. This transport does the same, so the two behave
    // identically.
    this.emit(
      '__auth__' as TransportEvent,
      {
        key,
        value,
        from: this.selfId,
      } as never,
    );
    void this.valueWire(key).send({ kind: 'auth', key, value });
  }

  onAuthoritative(
    key: string,
    cb: (value: unknown, from?: string) => void,
  ): () => void {
    this.valueWire(key);
    const off = this.on(
      '__auth__' as TransportEvent,
      ((p: unknown) => {
        const rec = p as { key: string; value: unknown; from?: string };
        if (rec.key !== key) return;
        cb(rec.value, rec.from);
      }) as (p: unknown) => void,
    );
    const current = this.authValues.get(key);
    if (current !== undefined) cb(current, this.authFrom.get(key));
    return off;
  }

  /**
   * Ask for the whole contract.
   *
   * The owner answers with what it wrote itself, so a machine that joins
   * late is told the room rather than waiting for the room to change.
   */
  requestAuthoritative(): void {
    if (this.closed) return;
    if (this.isHost) {
      for (const [key, value] of this.ownValues()) {
        this.setAuthoritative(key, value);
      }
      return;
    }
    void this.requestWire().send({ kind: 'auth-req' });
  }

  /** The values this machine wrote itself. */
  private ownValues(): [string, unknown][] {
    const out: [string, unknown][] = [];
    for (const [key, value] of this.authValues) {
      if (this.authFrom.get(key) !== this.selfId) continue;
      out.push([key, value]);
    }
    return out;
  }

  /**
   * Forget the whole contract.
   *
   * The cache is this machine's memory of what the room's owner said. A machine
   * that has left the room and joined again has heard nothing that is still the
   * room's truth: the values go, and the room answers the next request for
   * them. The game keeps its own state, so the night is not lost - only the
   * transport's copy of it.
   */
  private forgetAuth(): void {
    this.authValues.clear();
    this.authFrom.clear();
  }

  /**
   * Forget the values one peer wrote, and only those.
   *
   * The room changed hands: the values the old owner wrote are the last thing
   * the room heard from a peer that has left, so they are dropped rather than
   * handed to a machine that asks what the room is. What this machine wrote
   * itself stays, because the room's new owner is the one writing now.
   */
  private forgetAuthFrom(id: string): void {
    for (const [key, from] of this.authFrom) {
      if (from !== id) continue;
      this.authValues.delete(key);
      this.authFrom.delete(key);
    }
  }

  /**
   * A write arrived on a value's channel.
   *
   * Only the room's owner writes the contract.
   *
   * The writer is taken from the connection the write arrived on, not from
   * the write itself, so a peer cannot claim to be the owner. A peer that
   * answers a peer's write must not be able to take the contract away from
   * the owner, and the machine that used to own the room must not be able
   * to take it back.
   */
  private onValueMessage(
    key: string,
    data: unknown,
    ctx: { peerId: string; userId?: string },
  ): void {
    const payload = data as AuthPayload | undefined;
    if (!payload || typeof payload !== 'object') return;
    if (payload.kind !== 'auth') return;
    if (payload.key !== key) return;
    const writer = this.idOf(ctx);
    if (writer !== this.ownerId) return;
    this.authValues.set(payload.key, payload.value);
    this.authFrom.set(payload.key, writer);
    this.emit(
      '__auth__' as TransportEvent,
      {
        key: payload.key,
        value: payload.value,
        from: writer,
      } as never,
    );
  }

  /**
   * Somebody asked what the room is.
   *
   * The owner answers that one peer, with the values it wrote itself.
   */
  private onRequestMessage(
    data: unknown,
    ctx: { peerId: string; userId?: string },
  ): void {
    const payload = data as AuthPayload | undefined;
    if (!payload || typeof payload !== 'object') return;
    if (payload.kind !== 'auth-req') return;
    if (!this.isHost) return;
    for (const [key, value] of this.ownValues()) {
      void this.valueWire(key).send(
        { kind: 'auth', key, value },
        { target: ctx.peerId },
      );
    }
  }

  /**
   * Come back into the room after the connection dropped.
   *
   * A guest leaves the dead room and joins the same one again: the room's
   * owner does not change, and the room answers with the whole contract. The
   * host of a peer-to-peer room cannot come back to the same room, because
   * the room is named after the machine that opened it; it opens a new one
   * instead.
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
    this.roomId = self.roomId;
    this.ledger = new RoomLedger(this.selfId);
    this.peers.clear();
    this.peerIds.clear();
    // Remember which channels were open BEFORE clearing anything: these
    // lists are read from the maps the clears below empty.
    const valueKeys = [...this.valueActions.keys()];
    const userKeys = [...this.userStates.keys()];
    this.userStates.clear();
    // The room that was joined is not the room that was left: what the old
    // owner said there is not the truth about this one, so it is dropped and
    // the room is asked again.
    this.forgetAuth();
    // The room is a new room, so every channel has to be opened again: a
    // machine that is deaf in the room it just came back to hears nothing,
    // and is told nothing. The caches are dropped BEFORE the self-change
    // emit below: handlers answering it (hello, auth request) must wire
    // onto the new room, not send on the dead room's cached actions.
    this.msgAction = null;
    this.valueActions.clear();
    this.requestAction = null;
    this.voiceAction = null;
    if (previous && previous !== this.selfId) {
      // This machine is in the room under a new name. The game has to know:
      // the old id belongs to a connection that is gone.
      this.emit('self-change', { id: this.selfId });
    }
    // The room's order is worked out again from the room that was joined: the
    // badge names the machine that opened it and this machine is last,
    // because it just joined.
    this.readPeers(room);
    this.ledger.reset(this.roomOrder([...this.peers.keys()]));
    this.bindRoom(room);
    for (const key of valueKeys) this.valueWire(key);
    for (const key of userKeys) this.userState(key);
  }

  /** Wire the room's events to this transport. */
  private bindRoom(room: TrysteroRoomLike): void {
    // Every machine listens for a request for the contract, not only the ones
    // that ask for it: the owner is the one that has to answer. Every machine
    // listens for chat too, including the ones that never say a word.
    this.requestWire();
    this.msgWire();
    // Voice signalling is opened here too, so a reconnect re-subscribes
    // the surviving callbacks instead of going deaf.
    this.voiceWire();
    room.onPeerJoin((ctx: { peerId: string; userId?: string }) => {
      const id = this.idOf(ctx);
      this.peers.set(id, { id });
      this.peerIds.set(id, ctx.peerId);
      // The order is worked out again from the whole room, not appended in
      // the order this machine heard about the peers.
      this.ledger.reset(this.roomOrder([...this.peers.keys()]));
      this.emit('peer-join', { id });
    });
    room.onPeerLeave((ctx: { peerId: string; userId?: string }) => {
      const id = this.idOf(ctx);
      const wasOwner = this.ledger.owns(id);
      this.peers.delete(id);
      this.peerIds.delete(id);
      this.ledger.depart(id);
      if (wasOwner) {
        // The room changed hands. What the machine that left wrote goes with
        // it: it cannot write any more, so its values must not be served to a
        // machine that asks what the room is.
        this.forgetAuthFrom(id);
        this.emit('host-change', { id: this.ledger.owner ?? id });
      }
      this.emit('peer-leave', { id });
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
      cb(this.idOf(ctx), stream, meta);
    });
  }

  /**
   * Dedicated action channel for peer-to-peer voice signalling.
   *
   * One subscription per room instance dispatches to every registered
   * callback, so subscribers in voiceSignalListeners survive a reconnect:
   * reconnect nulls voiceAction and bindRoom re-opens the channel, and the
   * same callbacks hear again with no re-registration and no
   * double-subscribe, because the dispatch attaches once per action.
   */
  private voiceWire(): MessageAction<VoiceSignal> {
    let a = this.voiceAction;
    if (!a) {
      a = this.room.makeAction('umbra:voice') as unknown as MessageAction<VoiceSignal>;
      this.voiceAction = a;
      a.onMessage((data, ctx) => {
        const peerId = this.idOf(ctx);
        for (const cb of [...this.voiceSignalListeners]) {
          try {
            cb(peerId, data);
          } catch (err) {
            console.error('[transport] voice signal', err);
          }
        }
      });
    }
    return a;
  }

  sendVoiceSignal(target: string | 'all', signal: VoiceSignal): void {
    if (this.closed) return;
    if (target === 'all') {
      void this.voiceWire().send(signal, { target: null });
      return;
    }
    const peerId = this.peerIdOf(target);
    if (!peerId) return;
    void this.voiceWire().send(signal, { target: peerId });
  }

  onVoiceSignal(cb: (peerId: string, signal: VoiceSignal) => void): () => void {
    this.voiceSignalListeners.add(cb);
    this.voiceWire();
    return () => {
      this.voiceSignalListeners.delete(cb);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.room.leave();
    } catch {
      /* room may already be gone */
    }
    // The machine is out of the room, so it owns nothing: a closed
    // transport must not go on claiming the room.
    this.ledger.reset([]);
    this.emit('status', { state: 'closed' });
  }
}
