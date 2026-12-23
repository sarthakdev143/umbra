/**
 * Fallback transport: a plain WebSocket to the relay in server/index.mjs.
 *
 * The relay is a dumb pipe - it forwards envelopes between peers in a room and keeps
 * membership. It holds no game state and runs no simulation, so the host peer remains
 * the authority in this mode too (the first peer to join a room is the host).
 *
 * What this transport owns
 * ------------------------
 *  - The room's order (RoomLedger). The relay is the only machine that knows the
 *    order the peers joined in, and it hands it out: the whole roster when a peer
 *    joins, one arrival or one departure at a time after that. The owner is the
 *    first peer of that order, so every machine agrees on who owns the room and
 *    the room never has two owners.
 *  - The rejoin. A machine that lost its connection comes back into the same room
 *    under the same id - the id is the player's identity, so the roster, the order
 *    and the payout split still mean the same thing - and the room tells it where
 *    the contract is.
 *  - The failure modes. An unreachable relay, a relay that answers too late and a
 *    full room all say so in words a player can read, never in silence.
 */

import { t } from '../game/text/index.js';
import { RoomLedger } from './room';
import { namesNoRoom, normaliseRoomId } from './protocol';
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
  /**
   * The most investigators the room may hold.
   *
   * The relay itself has no limit, so the limit is checked here: a player who
   * cannot get a place in the room is told so rather than joining a room that
   * will never start.
   */
  maxPeers?: number;
  /** How long the relay may take to answer a join before it is called a failure. */
  joinTimeoutMs?: number;
  /**
   * True when this machine is opening the room rather than joining one that
   * is already there.
   *
   * The machine that opens a room is alone in it for a moment, and that is
   * right. A machine that joins a room that is already there must find
   * somebody in it: a code that names a room nobody is in names no room, and
   * the player is told so instead of being put in an empty room of their own
   * and left waiting there.
   *
   * It is true unless the caller says otherwise, because a machine that
   * opens a room is the one that named it.
   */
  opening?: boolean;
}

/**
 * How many bytes may sit in the socket's send queue before the pipe counts as
 * backed up.
 *
 * The world stream is about 6 kB/s per peer, so a quarter of a megabyte is
 * roughly forty seconds of backlog on a link that has stopped moving. At that
 * point the stream is dropped rather than queued: a queued frame is a frame
 * that arrives too late to be true.
 */
const CONGESTION_BYTES = 256 * 1024;

/**
 * How many messages may wait for the relay to name this machine.
 *
 * The queue is capped so a relay that never answers cannot grow it without end.
 * The oldest go first: a chat line is newer than the snapshot burst behind it,
 * and a chat line that arrives late is still worth reading.
 */
const MAX_PENDING = 32;

/**
 * Hard ceiling for the pre-join VOICE queue (wave 73): when every queued
 * entry is non-ICE, the queue may grow past MAX_PENDING to this bound
 * rather than shed an offer/answer/state. 8x the soft cap: honest
 * pre-join signalling is O(peers) offers/answers plus state flips
 * inside the 15 s join window, so this is unreachable honestly; past
 * it the oldest entry goes, so a relay that never answers cannot
 * grow the queue without end. Entries are small JSON, so even the
 * pathological bound is a trivial transient allocation.
 */
const MAX_PENDING_VOICE_HARD = 256;

/** How long a join may take before the relay is called unreachable. */
const DEFAULT_JOIN_TIMEOUT_MS = 15000;

export class WsTransport implements Transport {
  readonly kind = 'relay' as const;
  selfId = '';
  roomId: string;
  readonly peers = new Map<string, PeerInfo>();
  /**
   * The relay's signature over this machine's place in the room.
   *
   * The id is the player's identity, and the relay only hands an id back to the
   * machine it gave it to. The signature is therefore what makes a rejoin a
   * rejoin instead of a claim on somebody else's place, and it travels with the
   * id: it is kept while the socket is down so the machine comes back as itself,
   * and it goes when the machine takes a new id or a new room, because a
   * signature belongs to one place in one room.
   */
  relayToken = '';
  /**
   * The id of an incarnation deliberately dropped by
   * comeBackUnderNewId() (wave 70): that path clears selfId before
   * rejoining with no id, so without this the fresh id the relay mints
   * would never announce itself as a self-change and the session
   * identity migration would never run on relay rooms.
   */
  private droppedSelfId = '';

  private readonly opts: WsTransportOptions;
  /** True when this machine is opening the room rather than joining one. */
  private readonly opening: boolean;
  /** The room's order and its owner. The one place the answer comes from. */
  private ledger: RoomLedger;
  /** The socket in use. A socket that was replaced is ignored from then on. */
  private current: WebSocket | null = null;
  private listeners = new Map<TransportEvent, Set<(p: unknown) => void>>();
  private authValues = new Map<string, unknown>();
  /** Who wrote each cached value, so a cached value is not credited to the wrong peer. */
  private authFrom = new Map<string, string>();
  private userValues = new Map<string, Record<string, unknown>>();
  private userValueListeners = new Map<
    string,
    Set<(id: string, value: unknown) => void>
  >();
  /** True once the caller has closed this transport for good. */
  private disposed = false;
  /** True while this machine is in the room. */
  private connected = false;
  /** Messages sent before the relay assigns our id are held here. */
  private pending: { target: string | 'all'; msg: NetMessage }[] = [];
  /** Voice signalling sent before the relay assigns our id is held here too. */
  private pendingVoice: { target: string | 'all'; signal: VoiceSignal }[] = [];
  /** Settles when the relay has named this machine and given it the roster. */
  private joining: { resolve: () => void; reject: (err: Error) => void } | null = null;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: WsTransportOptions) {
    this.opts = opts;
    // The room is named the way the room itself names it: one alphabet, one
    // case. A code the host published upper-case names the same room when it
    // is typed in lower-case.
    this.roomId = normaliseRoomId(opts.room);
    this.ledger = new RoomLedger('');
    this.opening = opts.opening ?? true;
    if (namesNoRoom(this.roomId)) {
      // A code that no host could have published names no room. The join is
      // refused before a socket is opened, and the refusal is said out loud:
      // the player is told the code is wrong instead of being put in an
      // empty room of their own and left waiting there.
      this.disposed = true;
      queueMicrotask(() => {
        const detail = t('menu.join.error.unreachable');
        this.emit('status', { state: 'failed', detail });
        this.failJoin(new Error(detail));
      });
      return;
    }
    // The join is on a clock from the start: a relay that never answers is
    // said out loud rather than waited on for ever.
    this.startJoinTimer();
    this.openSocket();
  }

  /** True when this machine owns the room. */
  get isHost(): boolean {
    return this.ledger.isOwner;
  }

  /** The peer that owns the room, as every machine works it out. */
  get ownerId(): string | null {
    return this.ledger.owner;
  }

  /* ------------------------------------------------------------- the socket */

  /**
   * Open a socket to the relay and ask to join the room.
   *
   * A socket that has been replaced is ignored from then on: its close and
   * error events belong to a connection the room has already forgotten.
   */
  private openSocket(): WebSocket {
    const ws = new WebSocket(this.opts.url);
    this.current = ws;
    ws.addEventListener('open', () => {
      if (ws !== this.current) return;
      // Joining the room is not done until the relay replies with our id and the
      // room roster, so 'connected' is reported from the 'joined' handler instead.
      ws.send(
        JSON.stringify({
          t: 'join',
          room: this.roomId,
          // The id is the player's identity. A machine that comes back keeps
          // it, so the room's order, the roster and the payout split still mean
          // the same thing. The relay only names a machine that has no id.
          id: this.selfId || undefined,
          // The relay's signature over that id: without it the id is only a
          // claim, and the relay names this machine something of its own.
          token: this.relayToken || undefined,
          name: this.opts.name,
        }),
      );
    });
    ws.addEventListener('message', (ev) => {
      if (ws !== this.current) return;
      this.onMessage(String(ev.data));
    });
    ws.addEventListener('close', () => {
      if (ws !== this.current) return;
      this.onClose();
    });
    ws.addEventListener('error', () => {
      if (ws !== this.current) return;
      this.emit('status', {
        state: 'failed',
        detail: t('menu.join.error.relayUnreachable'),
      });
    });
    return ws;
  }

  private onClose(): void {
    this.connected = false;
    this.peers.clear();
    // The room is gone as far as this machine knows: nobody is in it until a
    // rejoin says otherwise, and a machine that is not in the room does not
    // own it.
    this.ledger.reset([]);
    // Nor does it remember what the room's owner said: a value cached from a
    // connection that has died is a value served to the game as the room's
    // truth, when the room has said nothing since.
    this.forgetAuth();
    // The id and its signature stay: the player is the same player, and the
    // rejoin is the machine asking for its own place back.
    this.failJoin(new Error('the relay closed the connection'));
    this.emit('status', { state: 'closed' });
  }

  private startJoinTimer(): void {
    if (this.joinTimer) clearTimeout(this.joinTimer);
    const limit = this.opts.joinTimeoutMs ?? DEFAULT_JOIN_TIMEOUT_MS;
    this.joinTimer = setTimeout(() => {
      this.joinTimer = null;
      // A relay that answers too late is a relay the player has to hear about.
      this.failJoin(new Error('the relay did not answer in time'));
      this.emit('status', {
        state: 'failed',
        detail: t('menu.join.error.relayTimeout'),
      });
      // The socket is of no use now: the room never answered.
      this.closeSocket();
    }, limit);
  }

  private failJoin(err: Error): void {
    if (this.joinTimer) {
      clearTimeout(this.joinTimer);
      this.joinTimer = null;
    }
    const joining = this.joining;
    this.joining = null;
    joining?.reject(err);
  }

  /* ------------------------------------------------------------ the messages */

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
        const previous = this.selfId || this.droppedSelfId;
        this.droppedSelfId = '';
        this.selfId = String(msg.id);
        // The signature that goes with the place the relay gave us. It is what
        // this machine presents when it comes back, so a rejoin is the same
        // player rather than a claim on that player's place.
        this.relayToken = typeof msg.token === 'string' ? msg.token : '';
        if (previous && previous !== this.selfId) {
          // This machine is in the room under a new name. The game has to know:
          // the old id belongs to a connection the relay has dropped.
          this.emit('self-change', { id: this.selfId });
        }
        this.ledger = new RoomLedger(this.selfId);
        // The relay's roster is the truth about the room: it says who is in it
        // and in which order, and the order says who owns it.
        this.ledger.reset(peers);
        this.peers.clear();
        for (const p of this.ledger.roster) {
          if (p !== this.selfId) this.peers.set(p, { id: p });
        }
        // A machine that is joining a room that is already there, and that
        // finds nobody in it, has a code that names no room. The join is
        // refused and the player is told why, rather than the machine
        // sitting in an empty room of its own for ever.
        if (!this.opening && !previous && this.ledger.roster.length <= 1) {
          const detail = t('menu.join.error.unreachable');
          this.emit('status', { state: 'failed', detail });
          this.disposed = true;
          this.closeSocket();
          this.failJoin(new Error(detail));
          return;
        }
        const limit = this.opts.maxPeers ?? 0;
        if (limit > 0 && this.ledger.roster.length > limit) {
          this.emit('status', {
            state: 'failed',
            detail: t('menu.join.error.roomFull', {
              count: this.ledger.roster.length,
            }),
          });
          this.disposed = true;
          this.closeSocket();
          this.failJoin(new Error('the room is full'));
          return;
        }
        this.connected = true;
        if (this.joinTimer) {
          clearTimeout(this.joinTimer);
          this.joinTimer = null;
        }
        this.emit('status', { state: 'connected' });
        this.flushPending();
        const joining = this.joining;
        this.joining = null;
        joining?.resolve();
        break;
      }
      case 'error': {
        // The relay refused the place - the room is full, or the relay is -
        // and ends the socket behind the frame. A refusal is not a dropped
        // connection: the next attempt is told the same thing, so this machine
        // is taken out of the room for good instead of being retried, and the
        // relay's own words go to the player rather than a guess of ours.
        const detail =
          typeof msg.message === 'string'
            ? msg.message
            : t('menu.join.error.relayRefused');
        this.disposed = true;
        this.closeSocket();
        this.emit('status', { state: 'failed', detail });
        this.failJoin(new Error(detail));
        break;
      }
      case 'peer-join': {
        const id = String(msg.id);
        this.peers.set(id, { id });
        this.ledger.admit(id);
        this.emit('peer-join', { id });
        break;
      }
      case 'peer-leave': {
        const id = String(msg.id);
        const wasOwner = this.ledger.owns(id);
        this.peers.delete(id);
        this.ledger.depart(id);
        if (wasOwner) {
          // The room changed hands. Whoever holds it now is the peer that has
          // been in the room longest, and every machine works that out the same
          // way.
          //
          // What the machine that left wrote goes with it: it cannot write any
          // more, so its values are the last thing the room heard from a peer
          // that is no longer in it, and a late joiner must not be told them.
          this.forgetAuthFrom(id);
          this.emit('host-change', { id: this.ledger.owner ?? id });
        }
        if (id === this.selfId && this.connected) {
          // The relay says this machine has left the room while its own socket
          // is still open. That is what happens when a machine comes back
          // before the relay noticed the old connection dying: the relay drops
          // the stale one and takes the live one with it. The machine is still
          // here, so it comes back under a fresh id and takes its place in the
          // room again.
          this.comeBackUnderNewId();
        }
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
          // Only the owner writes the authoritative state.
          //
          // The relay carries whatever anybody sends it, so without this check
          // any peer in the room could take the contract away from the owner
          // and hand the team a building of their own. The room belongs to the
          // peer that opened it, and only that peer writes the state everyone
          // else reads.
          if (from !== this.ownerId) break;
          this.authValues.set(payload.key, payload.value);
          this.authFrom.set(payload.key, from);
          this.emit(
            '__auth__' as TransportEvent,
            {
              key: payload.key,
              value: payload.value,
              from,
            } as never,
          );
        } else if (payload.kind === 'user') {
          this.setUserValueLocal(payload.key, from, payload.value);
        } else if (payload.kind === 'auth-req') {
          // Somebody joined and asked what the room is. The owner answers that
          // one peer, and the relay delivers it to that peer alone.
          //
          // The owner answers with what it wrote itself. A value it was told
          // by the owner before it may be older than what the room has since
          // heard, and the room is better served by the truth than by the
          // last thing this machine happened to be sent.
          if (!this.isHost) break;
          for (const [key, value] of this.ownValues()) {
            this.rawSend({
              t: 'to',
              payload: { kind: 'auth', key, value },
              to: from,
            });
          }
        } else if (payload.kind === 'voice') {
          this.emit('voice-signal', { id: from, signal: payload.signal });
        }
        break;
      }
      case 'pong':
        break;
      case 'ping':
        // The relay asks whether this machine is still there. The answer is
        // what keeps the room honest: a laptop that sleeps leaves a socket
        // that looks open, and the relay has to be able to drop it so the
        // contract changes hands instead of waiting for the network.
        this.rawSend({ t: 'pong' });
        break;
    }
  }

  /**
   * Come back into the room under a fresh id.
   *
   * The id belonged to the connection the relay just dropped. A new
   * incarnation needs a new id, or the room would keep counting the dead one
   * as a second player.
   */
  private comeBackUnderNewId(): void {
    // Remember the dropped id: the rejoin presents no id, so the relay
    // mints a fresh one, and the joined handler needs this to announce
    // the change (wave 70).
    this.droppedSelfId = this.selfId;
    this.selfId = '';
    // The signature was for the id the relay has counted as gone, and a
    // signature belongs to one place in one room: the new incarnation is given
    // a new one.
    this.relayToken = '';
    this.ledger = new RoomLedger('');
    this.ledger.reset([]);
    this.peers.clear();
    // A new incarnation is a new investigator in the room: the values the old
    // one was told were addressed to a connection the relay has dropped, and
    // the room answers the new one itself.
    this.forgetAuth();
    const old = this.current;
    this.current = null;
    if (old) {
      try {
        old.close();
      } catch {
        /* already closed */
      }
    }
    this.startJoinTimer();
    this.openSocket();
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

  /* --------------------------------------------------------------- the values */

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
    if (this.disposed) return;
    const ws = this.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.congested()) {
      // A position that has been queued behind a backlog is a position that
      // arrives too late to be true. The next one carries the truth, so this
      // one goes and the room keeps the last place it knew about.
      return;
    }
    ws.send(JSON.stringify({ t: 'to', payload: { kind: 'user', key, value } }));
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

  /* ------------------------------------------------------------- the traffic */

  /**
   * Send one envelope to the relay.
   *
   * The relay's own form: a message with no peer is a broadcast to the room,
   * a message with one is delivered to that peer alone.
   */
  private rawSend(envelope: Record<string, unknown>): void {
    const ws = this.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(envelope));
  }

  /** True when the pipe has a backlog of unsent bytes. */
  congested(): boolean {
    const ws = this.current;
    if (!ws) return false;
    return ws.bufferedAmount > CONGESTION_BYTES;
  }

  /* --- Voice ---------------------------------------------------------------- */

  /**
   * The relay is a dumb pipe with no media channel, so voice here is plain
   * signalling: the peer that owns the WebRTC connection (the voice module)
   * exchanges SDP/ICE through these targeted relay messages. The relay's
   * '{t:"to", to:<peer>}' envelope delivers them to exactly one peer.
   */
  sendVoiceSignal(target: string | 'all', signal: VoiceSignal): void {
    if (this.disposed) return;
    const ws = this.current;
    if (!this.selfId || !ws || ws.readyState !== WebSocket.OPEN) {
      this.pendingVoice.push({ target, signal });
      // Shed by priority (wave 73): ICE candidates are expendable - many
      // are gathered per link and losing some rarely strands it, while a
      // shed offer stalls negotiation until the 4 s retry and a shed
      // answer likewise. Overflow drops the oldest ICE first (possibly
      // the entry just pushed); only when no ICE is queued may the
      // queue grow to the hard ceiling, past which the oldest overall
      // goes. Flush order of survivors is unchanged. No ICE restart
      // exists in voice.ts, so this ordering is the whole protection.
      if (this.pendingVoice.length > MAX_PENDING) {
        const iceAt = this.pendingVoice.findIndex((q) => q.signal.kind === 'ice');
        if (iceAt >= 0) this.pendingVoice.splice(iceAt, 1);
        else if (this.pendingVoice.length > MAX_PENDING_VOICE_HARD)
          this.pendingVoice.shift();
      }
      return;
    }
    const payload = { kind: 'voice' as const, signal };
    if (target === 'all') {
      ws.send(JSON.stringify({ t: 'to', payload }));
    } else {
      ws.send(JSON.stringify({ t: 'to', payload, to: target }));
    }
  }

  onVoiceSignal(cb: (peerId: string, signal: VoiceSignal) => void): () => void {
    return this.on('voice-signal', (p) => cb(p.id, p.signal));
  }

  send(target: string | 'all', msg: NetMessage): void {
    if (this.disposed) return;
    const ws = this.current;
    if (!this.selfId || !ws || ws.readyState !== WebSocket.OPEN) {
      // The relay has not named this machine yet, or the socket is down. The
      // message waits; the queue is capped so it cannot grow without end.
      this.pending.push({ target, msg });
      while (this.pending.length > MAX_PENDING) this.pending.shift();
      return;
    }
    if (target === 'all') {
      ws.send(JSON.stringify({ t: 'to', payload: { kind: 'msg', msg } }));
    } else {
      ws.send(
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
    this.authFrom.set(key, this.selfId);
    // The relay is a dumb pipe: it forwards a broadcast to the other peers in the
    // room, but never back to the sender. The host would therefore never see its
    // own authoritative values, which means no bots, no world events and no lobby
    // roster on the host. Trystero's state delivers them locally, so this
    // transport does the same and the two behave identically.
    this.emit('__auth__' as TransportEvent, { key, value, from: this.selfId } as never);
    // 'snapshot' is the world-frame key (SNAPSHOT_KEY in src/game/session.ts;
    // the literal is duplicated here as this transport imports no such
    // constant). Only that traffic may be dropped under congestion: the next
    // frame carries everything this one did. Every other key (match state,
    // payout, ...) still goes out behind the backlog.
    if (key === 'snapshot' && this.congested()) {
      return;
    }
    this.rawSend({ t: 'to', payload: { kind: 'auth', key, value } });
  }

  onAuthoritative(
    key: string,
    cb: (value: unknown, from?: string) => void,
  ): () => void {
    const off = this.on(
      '__auth__' as TransportEvent,
      ((p: unknown) => {
        const rec = p as { key: string; value: unknown; from?: string };
        if (rec.key === key) cb(rec.value, rec.from);
      }) as (p: unknown) => void,
    );
    const current = this.authValues.get(key);
    if (current !== undefined) cb(current, this.authFrom.get(key));
    return off;
  }

  requestAuthoritative(): void {
    const ws = this.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.isHost) {
      for (const [key, value] of this.ownValues()) {
        this.rawSend({ t: 'to', payload: { kind: 'auth', key, value } });
      }
    } else {
      this.rawSend({ t: 'to', payload: { kind: 'auth-req' } });
    }
  }

  /**
   * The values this machine wrote itself.
   *
   * The room's owner answers a request for the contract with these, so the
   * contract a machine is told is the one the owner is holding.
   */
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
   * that is out of the room, or back in it under a new id, has heard nothing
   * that is still the room's truth: the values go, and the room answers the
   * next request for them. The game keeps its own state, so the night is not
   * lost - only the transport's copy of it.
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

  /* --------------------------------------------------------------- the rejoin */

  /**
   * Come back into the room after the connection dropped.
   *
   * The player keeps their id, so the room's order, the roster and the payout
   * split still mean the same thing. The room answers with the whole
   * contract, so the player sees where the night is rather than an empty
   * lobby.
   */
  async reconnect(): Promise<void> {
    if (this.disposed) throw new Error('this transport has been closed');
    if (this.connected) return;
    const wait = new Promise<void>((resolve, reject) => {
      this.joining = { resolve, reject };
    });
    this.startJoinTimer();
    this.openSocket();
    await wait;
  }

  private closeSocket(): void {
    const ws = this.current;
    this.current = null;
    if (!ws) return;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }

  close(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closeSocket();
    // The socket is gone and the close event it would have raised is ignored
    // (the socket has been replaced by nothing), so the machine is put out of
    // the room here: it owns nothing, and the room is not waiting for it.
    this.onClose();
  }
}
