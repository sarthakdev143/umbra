/**
 * Fallback transport: a plain WebSocket to the relay in server/index.mjs.
 *
 * The relay is a dumb pipe — it forwards envelopes between peers in a room and keeps
 * membership. It holds no game state and runs no simulation, so the host peer remains
 * the authority in this mode too (the first peer to join a room is the host).
 */

import type {
  NetMessage,
  PeerInfo,
  Transport,
  TransportEvent,
  TransportEventMap,
  VoiceSignal,
} from './protocol';

type RelayPayload =
  | { kind: 'msg'; msg: NetMessage }
  | { kind: 'auth'; key: string; value: unknown }
  | { kind: 'auth-req' }
  | { kind: 'user'; key: string; value: unknown }
  | { kind: 'voice'; signal: VoiceSignal };

export interface WsTransportOptions {
  url: string;
  room: string;
  name?: string;
  color?: string;
}

export class WsTransport implements Transport {
  readonly kind = 'relay' as const;
  selfId = '';
  isHost = false;
  roomId: string;
  readonly peers = new Map<string, PeerInfo>();
  /**
   * The room's peers in the order they joined, this machine included.
   *
   * The relay is the only thing that knows the order, and it tells every
   * machine: the joining machine gets the whole roster and the others are
   * told about one arrival or one departure at a time. The room's owner is
   * the first of the order, so every machine agrees on who owns it.
   */
  private roomOrder: string[] = [];

  private ws: WebSocket;
  private listeners = new Map<TransportEvent, Set<(p: unknown) => void>>();
  private authValues = new Map<string, unknown>();
  private userValues = new Map<string, Record<string, unknown>>();
  private userValueListeners = new Map<
    string,
    Set<(id: string, value: unknown) => void>
  >();
  private closed = false;
  /** Messages sent before the relay assigns our id are held here. */
  private pending: { target: string | 'all'; msg: NetMessage }[] = [];
  /** Voice signalling sent before the relay assigns our id is held here too. */
  private pendingVoice: { target: string | 'all'; signal: VoiceSignal }[] = [];

  constructor(opts: WsTransportOptions) {
    this.roomId = opts.room;
    this.ws = new WebSocket(opts.url);
    this.ws.addEventListener('open', () => {
      // Joining the room is not done until the relay replies with our id and the
      // room roster, so 'connected' is reported from the 'joined' handler instead.
      this.ws.send(
        JSON.stringify({
          t: 'join',
          room: opts.room,
          id: this.selfId || undefined,
          name: opts.name,
        }),
      );
    });
    this.ws.addEventListener('message', (ev) => this.onMessage(String(ev.data)));
    this.ws.addEventListener('close', () => {
      this.closed = true;
      this.emit('status', { state: 'closed' });
    });
    this.ws.addEventListener('error', () => {
      this.emit('status', { state: 'failed', detail: 'relay unreachable' });
    });
  }

  /** The relay assigns the id; the caller must await 'peer-join'-style readiness. */
  setSelf(id: string): void {
    this.selfId = id;
  }

  private onMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (msg.t) {
      case 'joined': {
        const peers = (msg.peers as string[]) ?? [];
        this.selfId = String(msg.id);
        this.roomOrder = peers.slice();
        // The first peer to join a room owns authority for it.
        this.isHost = peers.length === 0 || peers[0] === this.selfId;
        for (const p of peers) if (p !== this.selfId) this.peers.set(p, { id: p });
        this.emit('status', { state: 'connected' });
        this.flushPending();
        break;
      }
      case 'peer-join': {
        const id = String(msg.id);
        this.peers.set(id, { id });
        if (!this.roomOrder.includes(id)) this.roomOrder.push(id);
        this.electHost();
        this.emit('peer-join', { id });
        break;
      }
      case 'peer-leave': {
        const id = String(msg.id);
        this.peers.delete(id);
        this.roomOrder = this.roomOrder.filter((p) => p !== id);
        // The room belongs to the peer that opened it. When that peer leaves,
        // the next one in the room's order takes the room over, so a contract
        // carries on with a new host instead of ending with the old one.
        this.electHost();
        this.emit('peer-leave', { id });
        break;
      }
      case 'relay': {
        const from = String(msg.from);
        const payload = msg.payload as RelayPayload | undefined;
        if (!payload) return;
        if (payload.kind === 'msg') {
          this.emit('message', { from, msg: payload.msg });
        } else if (payload.kind === 'auth') {
          // Only the host writes the authoritative state.
          //
          // The relay carries whatever anybody sends it, so without this check
          // any peer in the room could take the contract away from the host
          // and hand the team a building of their own.
          // The room belongs to the peer that opened it, and only that
          // peer writes the state everyone else reads. The guard used to
          // skip the check on the host itself, which meant any peer could
          // replace the contract the host was running.
          const owner = this.hostPeerId();
          if (from !== owner) break;
          this.authValues.set(payload.key, payload.value);
          this.emit(
            '__auth__' as TransportEvent,
            {
              key: payload.key,
              value: payload.value,
            } as never,
          );
        } else if (payload.kind === 'user') {
          this.setUserValueLocal(payload.key, from, payload.value);
        } else if (payload.kind === 'auth-req') {
          // Somebody joined and asked what the room is. The host answers that
          // one peer, and the relay delivers it to that peer alone.
          if (!this.isHost) break;
          for (const [key, value] of this.authValues) {
            this.ws.send(
              JSON.stringify({
                t: 'to',
                payload: { kind: 'auth', key, value },
                to: from,
              }),
            );
          }
        } else if (payload.kind === 'voice') {
          this.emit('voice-signal', { id: from, signal: payload.signal });
        }
        break;
      }
      case 'pong':
        break;
    }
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
    return () => set!.delete(cb as (p: unknown) => void);
  }

  /**
   * The peer that owns the room: the first one to join it.
   *
   * The relay does not say who the host is, but the room is filled in the
   * order people joined it and the first one owns it.
   */
  private hostPeerId(): string | null {
    // The room's owner is the first of the room's order, and the order
    // includes this machine.
    return this.roomOrder[0] ?? this.selfId;
  }

  /**
   * The room's owner is the peer that opened it.
   *
   * When that peer leaves, the next one in the room's order takes the room
   * over: every machine works it out the same way, so the room has one owner
   * at a time.
   */
  private electHost(): void {
    this.isHost = this.roomOrder.length === 0 || this.roomOrder[0] === this.selfId;
  }

  private setUserValueLocal(key: string, id: string, value: unknown): void {
    let rec = this.userValues.get(key);
    if (!rec) {
      rec = {};
      this.userValues.set(key, rec);
    }
    rec[id] = value;
    const set = this.userValueListeners.get(key);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(id, value);
      } catch (err) {
        console.error('[transport] user value', key, err);
      }
    }
  }

  setUserValue(key: string, value: unknown): void {
    this.setUserValueLocal(key, this.selfId, value);
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ t: 'to', payload: { kind: 'user', key, value } }));
  }

  onUserValue(key: string, cb: (id: string, value: unknown) => void): () => void {
    let set = this.userValueListeners.get(key);
    if (!set) {
      set = new Set();
      this.userValueListeners.set(key, set);
    }
    set.add(cb);
    return () => set!.delete(cb);
  }

  getUserValues(key: string): Record<string, unknown> {
    return { ...(this.userValues.get(key) ?? {}) };
  }

  private flushPending(): void {
    const queued = this.pending;
    this.pending = [];
    for (const q of queued) this.send(q.target, q.msg);
    const voice = this.pendingVoice;
    this.pendingVoice = [];
    for (const q of voice) this.sendVoiceSignal(q.target, q.signal);
  }

  /* --- Voice ---------------------------------------------------------------- */

  /**
   * The relay is a dumb pipe with no media channel, so voice here is plain
   * signalling: the peer that owns the WebRTC connection (the voice module)
   * exchanges SDP/ICE through these targeted relay messages. The relay's
   * '{t:"to", to:<peer>}' envelope delivers them to exactly one peer.
   */
  sendVoiceSignal(target: string | 'all', signal: VoiceSignal): void {
    if (this.closed) return;
    if (!this.selfId || this.ws.readyState !== WebSocket.OPEN) {
      this.pendingVoice.push({ target, signal });
      return;
    }
    const payload = { kind: 'voice' as const, signal };
    if (target === 'all') {
      this.ws.send(JSON.stringify({ t: 'to', payload }));
    } else {
      this.ws.send(JSON.stringify({ t: 'to', payload, to: target }));
    }
  }

  onVoiceSignal(cb: (peerId: string, signal: VoiceSignal) => void): () => void {
    return this.on('voice-signal', (p) => cb(p.id, p.signal));
  }

  send(target: string | 'all', msg: NetMessage): void {
    if (this.closed) return;
    if (!this.selfId) {
      this.pending.push({ target, msg });
      return;
    }
    if (this.ws.readyState !== WebSocket.OPEN) {
      this.pending.push({ target, msg });
      return;
    }
    if (target === 'all') {
      this.ws.send(JSON.stringify({ t: 'to', payload: { kind: 'msg', msg } }));
    } else {
      this.ws.send(
        JSON.stringify({
          t: 'to',
          payload: { kind: 'msg', msg },
          to: target,
        }),
      );
    }
  }

  setAuthoritative(key: string, value: unknown): void {
    if (!this.isHost) return;
    this.authValues.set(key, value);
    // The relay is a dumb pipe: it forwards a broadcast to the other peers in the
    // room, but never back to the sender. The host would therefore never see its
    // own authoritative values, which means no bots, no world events and no lobby
    // roster on the host. Trystero's state delivers them locally, so this
    // transport does the same and the two behave identically.
    this.emit('__auth__' as TransportEvent, { key, value } as never);
    this.ws.send(JSON.stringify({ t: 'to', payload: { kind: 'auth', key, value } }));
  }

  onAuthoritative(key: string, cb: (value: unknown) => void): () => void {
    const off = this.on(
      '__auth__' as TransportEvent,
      ((p: unknown) => {
        const rec = p as { key: string; value: unknown };
        if (rec.key === key) cb(rec.value);
      }) as (p: unknown) => void,
    );
    const current = this.authValues.get(key);
    if (current !== undefined) cb(current);
    return off;
  }

  requestAuthoritative(): void {
    if (this.isHost) {
      for (const [key, value] of this.authValues) {
        this.ws.send(
          JSON.stringify({ t: 'to', payload: { kind: 'auth', key, value } }),
        );
      }
    } else {
      this.ws.send(JSON.stringify({ t: 'to', payload: { kind: 'auth-req' } }));
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}
