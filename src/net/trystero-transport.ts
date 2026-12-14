/**
 * Trystero (WebRTC over Nostr relays) transport. No game server required.
 *
 * The host creates the room with roles({selfAsAdmin:true}); Trystero then rewrites the
 * room id to 'base~<hostUserId>', which lets a guest verify from the room name alone
 * that the host is the admin. Shared state created in this room is fail-closed:
 * only the verified admin may write it.
 *
 * Two channels are used:
 *   - shared state  : authoritative, host-written, cryptographically signed.
 *   - user state    : one signed slot per peer, owner-written (each player's position).
 */

import { joinRoom, roles } from 'trystero';
import type { MessageAction, SharedState, UserState } from 'trystero';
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

type Room = ReturnType<typeof joinRoom>;
type PeerCtx = { peerId: string; userId?: string };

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
  isHost: boolean;
  roomId: string;
  readonly peers = new Map<string, PeerInfo>();

  private room: Room;
  private listeners = new Map<TransportEvent, Set<(p: unknown) => void>>();
  private authValues = new Map<string, unknown>();
  private actions = new Map<string, MessageAction<unknown>>();
  private voiceAction: MessageAction<VoiceSignal> | null = null;
  private states = new Map<string, SharedState<unknown>>();
  private userStates = new Map<string, UserState<unknown>>();
  private userValueListeners = new Map<
    string,
    Set<(id: string, value: unknown) => void>
  >();
  private closed = false;

  private constructor(room: Room, isHost: boolean) {
    this.room = room;
    this.isHost = isHost;
    this.roomId = '';
  }

  static async create(opts: TrysteroTransportOptions): Promise<TrysteroTransport> {
    const config = {
      appId: APP_ID,
      password: opts.password,
      maxUsers: opts.maxUsers ?? 4,
      use: [opts.host ? roles({ selfAsAdmin: true }) : roles()],
      identity: 'local' as const,
      ...(opts.turnConfig?.length ? { turnConfig: opts.turnConfig } : {}),
    };

    const room = joinRoom(
      config,
      opts.host ? opts.baseRoomId : (opts.joinRoomId ?? opts.baseRoomId),
    );
    const self = await room.getSelf();
    const t = new TrysteroTransport(room, opts.host);
    t.selfId = self.userId;
    t.roomId = self.roomId;

    const peers = room.getPeers() as Record<string, unknown>;
    for (const id of Object.keys(peers)) t.peers.set(id, { id });

    room.onPeerJoin((ctx: PeerCtx) => {
      t.peers.set(ctx.peerId, { id: ctx.peerId });
      t.emit('peer-join', { id: ctx.peerId });
    });
    room.onPeerLeave((ctx: PeerCtx) => {
      t.peers.delete(ctx.peerId);
      t.emit('peer-leave', { id: ctx.peerId });
    });
    room.onError((err: { code?: string; message?: string }) => {
      t.emit('status', {
        state: err.code === 'room-full' ? 'failed' : 'connecting',
        detail: err.message ?? err.code,
      });
    });

    return t;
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
    void this.state(key).set(value as never);
  }

  onAuthoritative(key: string, cb: (value: unknown) => void): () => void {
    const s = this.state(key);
    const off = s.onChange((value: unknown) => {
      this.authValues.set(key, value);
      cb(value);
    });
    const current = s.get();
    if (current !== null && current !== undefined) cb(current);
    return off;
  }

  requestAuthoritative(): void {
    if (this.isHost) {
      for (const [key, value] of this.authValues) {
        this.setAuthoritative(key, value);
      }
    }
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
