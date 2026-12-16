/**
 * The netcode, measured.
 *
 * Everything here is a rule about the wire, so it is proved against a wire.
 * The relay from server/index.mjs is modelled in the process (a dumb forwarder
 * that keeps the room's membership in the order the peers joined) and the
 * peer-to-peer room is modelled beside it (one admin, only the admin may
 * write the shared state, one signed slot per peer).
 *
 * The rules that are proved:
 *   - the room elects exactly one owner, and the election survives a departure;
 *   - a machine that loses the connection and comes back finds the contract;
 *   - a late joiner is told the whole room;
 *   - a write from anybody but the owner is refused;
 *   - a night is paid once, a reading is recorded once, an act is applied once;
 *   - the two transports agree about who owns the room;
 *   - a chat line is not stuck behind a backlog of world frames.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-net.ts
 */

import { WsTransport } from '../src/net/ws-transport.js';
import { TrysteroTransport } from '../src/net/trystero-transport.js';
import { GameSession } from '../src/game/session.js';
import type { NetMessage } from '../src/net/protocol.js';
import type { JournalEntry } from '../src/core/types.js';

/* -------------------------------------------------------------- the harness */

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wait until something is true, or give up and say so. */
async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 3000,
): Promise<boolean> {
  const started = Date.now();
  for (;;) {
    if (predicate()) return true;
    if (Date.now() - started > timeoutMs) {
      console.log('   (timed out waiting for ' + label + ')');
      return false;
    }
    await sleep(5);
  }
}

/* ----------------------------------------------------------- the fake relay */

/** One connection into the fake relay. */
interface FakeConn {
  id: string;
  room: string;
  socket: FakeSocket;
}

/**
 * The relay from server/index.mjs, modelled in the process.
 *
 * It is a dumb forwarder: it holds the room's membership in the order the
 * peers joined, it forwards envelopes, and it says nothing else.
 */
class FakeRelay {
  readonly rooms = new Map<string, FakeConn[]>();
  /** How late the relay answers a join. Zero answers at once. */
  delayMs = 0;
  private counter = 0;

  constructor(readonly url: string) {}

  join(socket: FakeSocket, room: string, id?: string): void {
    const conn: FakeConn = {
      id: id && id.length > 0 ? id : 'r' + ++this.counter,
      room,
      socket,
    };
    const set = this.rooms.get(room) ?? [];
    set.push(conn);
    this.rooms.set(room, set);
    socket.conn = conn;
    const answer = () => {
      socket.deliver({
        t: 'joined',
        id: conn.id,
        room,
        peers: set.map((c) => c.id),
      });
      for (const peer of set) {
        if (peer !== conn) peer.socket.deliver({ t: 'peer-join', id: conn.id });
      }
    };
    if (this.delayMs > 0) setTimeout(answer, this.delayMs);
    else answer();
  }

  leave(conn: FakeConn): void {
    const set = this.rooms.get(conn.room);
    if (!set) return;
    const at = set.indexOf(conn);
    if (at === -1) return;
    set.splice(at, 1);
    if (set.length === 0) this.rooms.delete(conn.room);
    for (const peer of set) peer.socket.deliver({ t: 'peer-leave', id: conn.id });
  }

  /** Forward an envelope, the way the relay does. */
  forward(conn: FakeConn, payload: unknown, to?: string): void {
    const set = this.rooms.get(conn.room) ?? [];
    const envelope = { t: 'relay', from: conn.id, payload };
    for (const peer of set) {
      if (peer === conn) continue;
      if (to && peer.id !== to) continue;
      peer.socket.deliver(envelope);
    }
  }

  /** The connection a peer is holding, so a test can break it. */
  connOf(room: string, id: string): FakeConn | null {
    const set = this.rooms.get(room) ?? [];
    return set.find((c) => c.id === id) ?? null;
  }
}

/** The relays the fake sockets connect to, by url. */
const RELAYS = new Map<string, FakeRelay>();

/**
 * A WebSocket that talks to the fake relay.
 *
 * It is the browser's socket with the network replaced by a function call: the
 * same events, the same states, and a backlog that can be made full on
 * purpose.
 */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = FakeSocket.CONNECTING;
  /** Bytes waiting to go out. The tests make this large to fill the pipe. */
  backlog = 0;
  conn: FakeConn | null = null;
  private listeners = new Map<string, Set<(ev: { data?: string }) => void>>();

  constructor(readonly url: string) {
    queueMicrotask(() => {
      if (this.readyState !== FakeSocket.CONNECTING) return;
      if (!RELAYS.has(this.url)) {
        // There is no relay at this address: the socket fails.
        this.readyState = FakeSocket.CLOSED;
        this.fire('error', {});
        this.fire('close', {});
        return;
      }
      this.readyState = FakeSocket.OPEN;
      this.fire('open', {});
    });
  }

  get bufferedAmount(): number {
    return this.backlog;
  }

  addEventListener(type: string, cb: (ev: { data?: string }) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }

  removeEventListener(type: string, cb: (ev: { data?: string }) => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  send(data: string): void {
    const relay = RELAYS.get(this.url);
    if (!relay) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.t === 'join') {
      // The join is the first thing the socket says, so it arrives before the
      // relay has given this socket a place in the room.
      relay.join(
        this,
        String(msg.room ?? 'lobby'),
        typeof msg.id === 'string' ? msg.id : undefined,
      );
      return;
    }
    if (!this.conn) return;
    if (msg.t === 'to') {
      relay.forward(
        this.conn,
        msg.payload,
        typeof msg.to === 'string' ? msg.to : undefined,
      );
    }
  }

  close(): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    const relay = RELAYS.get(this.url);
    if (relay && this.conn) relay.leave(this.conn);
    this.fire('close', {});
  }

  /**
   * The network dies.
   *
   * The socket closes here and the relay is not told: the connection is half
   * open, which is what a machine that slept looks like to the relay.
   */
  kill(): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.fire('close', {});
  }

  deliver(obj: unknown): void {
    queueMicrotask(() => this.fire('message', { data: JSON.stringify(obj) }));
  }

  fire(type: string, ev: { data?: string }): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const cb of [...set]) cb(ev);
  }
}

/** Put the fake socket in place of the browser's. */
function installFakeWebSocket(): void {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
}

/* ------------------------------------------------------- the fake peer room */

/**
 * A peer-to-peer room, modelled in the process.
 *
 * It behaves like the real one in the two ways the netcode leans on: the room
 * has one admin - the machine that opened it - and only that admin may write
 * the shared state, and a peer's own slot may only be written by that peer.
 */
class FakeRoom {
  joinHandlers = new Set<(ctx: { peerId: string }) => void>();
  leaveHandlers = new Set<(ctx: { peerId: string }) => void>();
  errorHandlers = new Set<(err: { code?: string; message?: string }) => void>();
  actionHandlers = new Map<
    string,
    Set<(data: unknown, ctx: { peerId: string }) => void>
  >();
  stateHandlers = new Map<
    string,
    Set<(value: unknown, ctx: { peerId: string }) => void>
  >();
  userStateHandlers = new Map<
    string,
    Set<(value: unknown, ctx: { userId: string }) => void>
  >();

  constructor(
    readonly hub: FakeHub,
    readonly id: string,
    readonly roomId: string,
  ) {}

  async getSelf(): Promise<{ userId: string; roomId: string }> {
    return { userId: this.id, roomId: this.roomId };
  }

  getPeers(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [id] of this.hub.rooms) {
      if (id !== this.id) out[id] = { id };
    }
    return out;
  }

  onPeerJoin(cb: (ctx: { peerId: string }) => void): () => void {
    this.joinHandlers.add(cb);
    return () => this.joinHandlers.delete(cb);
  }

  onPeerLeave(cb: (ctx: { peerId: string }) => void): () => void {
    this.leaveHandlers.add(cb);
    return () => this.leaveHandlers.delete(cb);
  }

  onError(cb: (err: { code?: string; message?: string }) => void): () => void {
    this.errorHandlers.add(cb);
    return () => this.errorHandlers.delete(cb);
  }

  makeAction(key: string): {
    send: (data: unknown, meta?: { target?: string }) => void;
    onMessage: (cb: (data: unknown, ctx: { peerId: string }) => void) => () => void;
  } {
    return {
      send: (data: unknown, meta?: { target?: string }) => {
        this.hub.sendAction(this, key, data, meta?.target);
      },
      onMessage: (cb) => {
        let set = this.actionHandlers.get(key);
        if (!set) {
          set = new Set();
          this.actionHandlers.set(key, set);
        }
        set.add(cb);
        return () => set!.delete(cb);
      },
    };
  }

  makeState(
    key: string,
    initial: unknown,
  ): {
    get: () => unknown;
    set: (value: unknown) => void;
    onChange: (cb: (value: unknown, ctx: { peerId: string }) => void) => () => void;
  } {
    const hub = this.hub;
    return {
      get: () => hub.states.get(key) ?? initial ?? null,
      set: (value: unknown) => {
        // The roles plugin is fail-closed: only the room's admin may write the
        // shared state, and the write is refused for everybody else.
        if (this.id !== hub.adminId) return;
        hub.states.set(key, value);
        for (const room of hub.rooms.values()) {
          for (const cb of room.stateHandlers.get(key) ?? []) {
            cb(value, { peerId: this.id });
          }
        }
      },
      onChange: (cb) => {
        let set = this.stateHandlers.get(key);
        if (!set) {
          set = new Set();
          this.stateHandlers.set(key, set);
        }
        set.add(cb);
        return () => set!.delete(cb);
      },
    };
  }

  makeUserState(
    key: string,
    initial: unknown,
  ): {
    get: () => unknown;
    getAll: () => Record<string, unknown>;
    set: (value: unknown) => void;
    onChange: (cb: (value: unknown, ctx: { userId: string }) => void) => () => void;
  } {
    const hub = this.hub;
    return {
      get: () => hub.userStates.get(key)?.get(this.id) ?? initial ?? null,
      getAll: () => {
        const out: Record<string, unknown> = {};
        for (const [id, values] of hub.userStates) {
          const value = values.get(this.id);
          if (value !== undefined) out[id] = value;
        }
        return out;
      },
      set: (value: unknown) => {
        // A peer's own slot is its own: nobody else may write it.
        let values = hub.userStates.get(key);
        if (!values) {
          values = new Map();
          hub.userStates.set(key, values);
        }
        values.set(this.id, value);
        for (const room of hub.rooms.values()) {
          for (const cb of room.userStateHandlers.get(key) ?? []) {
            cb(value, { userId: this.id });
          }
        }
      },
      onChange: (cb) => {
        let set = this.userStateHandlers.get(key);
        if (!set) {
          set = new Set();
          this.userStateHandlers.set(key, set);
        }
        set.add(cb);
        return () => set!.delete(cb);
      },
    };
  }

  async addStream(): Promise<void> {
    /* no media in the proofs */
  }

  removeStream(): void {
    /* no media in the proofs */
  }

  onPeerStream(): () => void {
    return () => undefined;
  }

  leave(): void {
    this.hub.remove(this);
  }
}

/** The room the fake peers share. */
class FakeHub {
  adminId = '';
  readonly rooms = new Map<string, FakeRoom>();
  readonly states = new Map<string, unknown>();
  readonly userStates = new Map<string, Map<string, unknown>>();
  private counter = 0;

  join(roomId: string): FakeRoom {
    this.counter += 1;
    const id = 'p' + this.counter;
    const first = !this.adminId;
    if (first) this.adminId = id;
    const full = first ? roomId.split('~')[0] + '~' + id : roomId;
    const room = new FakeRoom(this, id, full);
    this.rooms.set(id, room);
    for (const [otherId, other] of this.rooms) {
      if (otherId === id) continue;
      for (const cb of other.joinHandlers) cb({ peerId: id });
    }
    return room;
  }

  remove(room: FakeRoom): void {
    if (!this.rooms.has(room.id)) return;
    this.rooms.delete(room.id);
    for (const [otherId, other] of this.rooms) {
      if (otherId === room.id) continue;
      for (const cb of other.leaveHandlers) cb({ peerId: room.id });
    }
  }

  sendAction(from: FakeRoom, key: string, data: unknown, target?: string): void {
    for (const [id, room] of this.rooms) {
      if (id === from.id) continue;
      if (target && id !== target) continue;
      for (const cb of room.actionHandlers.get(key) ?? []) {
        cb(data, { peerId: from.id });
      }
    }
  }
}

/** The trystero transport, stood in for by the fake room. */
function fakeDeps(hub: FakeHub): {
  joinRoom: (config: Record<string, unknown>, roomId: string) => FakeRoom;
  roles: (options?: { selfAsAdmin?: boolean }) => unknown;
} {
  return {
    joinRoom: (_config, roomId) => hub.join(roomId),
    roles: () => ({}),
  };
}

/* --------------------------------------------------------------- the checks */

/** Wait until a transport is in the room. */
async function inRoom(t: { selfId: string }): Promise<boolean> {
  return waitFor(() => Boolean(t.selfId), 'the peer to join the room');
}

/** A relay of its own, so every group of checks has a room of its own. */
function newRelay(name: string): FakeRelay {
  const relay = new FakeRelay('ws://fake/' + name);
  RELAYS.set(relay.url, relay);
  return relay;
}

// The browser's socket is replaced by the fake one before any transport is
// built, so every room in these proofs is a room in this process.
installFakeWebSocket();

/* ---------------------------------------------------------------- the owner */

console.log('\nTHE OWNER');

{
  const relay = newRelay('owner-room');
  const first = new WsTransport({ url: relay.url, room: 'lobby', name: 'First' });
  await inRoom(first);
  const second = new WsTransport({ url: relay.url, room: 'lobby', name: 'Second' });
  await inRoom(second);
  const third = new WsTransport({ url: relay.url, room: 'lobby', name: 'Third' });
  await inRoom(third);

  const owners = [first, second, third].filter((t) => t.isHost);
  check(
    'the room has exactly one owner',
    owners.length === 1,
    owners.length + ' owners',
  );
  check(
    'every machine names the same owner',
    first.ownerId === second.ownerId && second.ownerId === third.ownerId,
    String(first.ownerId),
  );
  check(
    'the owner is the peer that opened the room',
    first.ownerId === first.selfId,
    'the owner is ' + String(first.ownerId),
  );

  const ownerId = first.selfId;
  first.close();
  await waitFor(() => second.ownerId !== ownerId, 'the room to change hands');
  check(
    'the election survives a departure',
    second.isHost && !third.isHost && second.ownerId === third.ownerId,
    'the new owner is ' + String(second.ownerId),
  );
  check(
    'the peer that left does not own the room any more',
    first.ownerId !== ownerId,
    String(first.ownerId),
  );

  first.close();
  second.close();
  third.close();
}

/* -------------------------------------------------------------- the contract */

console.log('\nTHE CONTRACT');

const relay = newRelay('contract-room');
const owner = new WsTransport({ url: relay.url, room: 'lobby', name: 'Owner' });
await inRoom(owner);
const guest = new WsTransport({ url: relay.url, room: 'lobby', name: 'Guest' });
await inRoom(guest);

const payouts: unknown[] = [];
const evidence: JournalEntry[] = [];
const acts: string[] = [];
let states = 0;

const ownerSession = new GameSession(
  owner,
  {
    onAct: (_from, kind) => acts.push(kind),
    onEvidence: (entry) => evidence.push(entry),
  },
  { name: 'Owner', color: '#ffb454' },
);
const guestSession = new GameSession(
  guest,
  {
    onPayout: (payout) => payouts.push(payout),
    onState: () => {
      states += 1;
    },
  },
  { name: 'Guest', color: '#8fa3b8' },
);

// The owner runs a contract: a ghost, an objective, a reading and a player.
ownerSession.match.phase = 'in_game';
ownerSession.match.mapId = 'mansion';
ownerSession.match.ghostId = 'revenant';
ownerSession.match.difficulty = 'medium';
ownerSession.match.players[owner.selfId] = {
  id: owner.selfId,
  name: 'Owner',
  color: '#ffb454',
  isHost: true,
  isBot: false,
  ready: true,
};
ownerSession.setObjective({
  id: 'bone',
  kind: 'bone',
  label: 'Bring the bone out of the building',
  state: 'active',
});
ownerSession.recordEvidence('emf5', 'emf', 5, owner.selfId);
ownerSession.publishState();

await waitFor(
  () => guestSession.match.ghostId === 'revenant',
  'the guest to be told the contract',
);

check(
  'a late joiner is told the players',
  Object.keys(guestSession.match.players).length >= 1,
  Object.keys(guestSession.match.players).length + ' in the room',
);
check(
  'a late joiner is told the objective',
  guestSession.match.objective?.kind === 'bone',
  String(guestSession.match.objective?.label),
);
check(
  'a late joiner is told the ghost',
  guestSession.match.ghostId === 'revenant',
  String(guestSession.match.ghostId),
);
check(
  'a late joiner is told the journal',
  guestSession.match.journal.length === 1,
  guestSession.match.journal.length + ' readings',
);
check(
  'a late joiner is told the phase of the night',
  guestSession.match.phase === 'in_game',
  guestSession.match.phase,
);
check(
  'a late joiner is told the seed and the map',
  guestSession.match.seed === ownerSession.match.seed &&
    guestSession.match.mapId === 'mansion',
  'the same contract',
);

/* -------------------------------------------------------------- the duplicates */

console.log('\nTHE DUPLICATES');

const payout = {
  total: 1000,
  shares: { [guest.selfId]: 500 },
  contractId: 'mansion:1234:1700000000',
};
owner.send('all', { t: 'payout', payout });
owner.send('all', { t: 'payout', payout });
await waitFor(() => payouts.length > 0, 'the payout to arrive');
await sleep(80);
check('the same night is paid once', payouts.length === 1, payouts.length + ' payouts');

// The state carries the same payout, so a machine that heard the message and
// not the state (or the other way round) is still paid exactly once.
ownerSession.match.payout = payout;
ownerSession.publishState();
await sleep(80);
check(
  'the contract and the message do not pay the night twice',
  payouts.length === 1,
  payouts.length + ' payouts',
);

// A reading the investigator broadcast, twice.
const reading = { t: 'evidence', id: 'emf5', tool: 'emf', value: 5 } as const;
guest.send('all', reading);
guest.send('all', reading);
await waitFor(() => evidence.length > 0, 'the reading to arrive');
await sleep(80);
check(
  'a reading that arrives twice is recorded once',
  evidence.filter((e) => e.playerId === guest.selfId).length === 1,
  evidence.filter((e) => e.playerId === guest.selfId).length +
    ' readings from the guest',
);

// An act the investigator sent, twice.
const act: NetMessage = {
  t: 'act',
  kind: 'identify',
  payload: { ghostId: 'revenant' },
  id: 'act-1',
};
guest.send('all', act);
guest.send('all', act);
await waitFor(() => acts.length > 0, 'the act to arrive');
await sleep(80);
check('the same act is applied once', acts.length === 1, acts.length + ' acts');

/* ----------------------------------------------------------- the stolen contract */

console.log('\nTHE STOLEN CONTRACT');

check(
  'the owner owns the room',
  owner.isHost && owner.ownerId === owner.selfId,
  String(owner.ownerId),
);

// A peer that answers a peer's write must not be able to take the contract
// away from the owner. The forged envelope is put on the wire by hand.
const guestConn = relay.connOf('lobby', guest.selfId);
if (guestConn) {
  relay.forward(guestConn, {
    kind: 'auth',
    key: 'match',
    value: { phase: 'in_game', ghostId: 'poltergeist', players: {} },
  });
}
await sleep(80);
check(
  'a write from anybody but the owner is refused',
  ownerSession.match.ghostId === 'revenant',
  'the contract still names ' + String(ownerSession.match.ghostId),
);
check(
  'the owner still owns the room after the forged write',
  owner.isHost && owner.ownerId === owner.selfId,
  String(owner.ownerId),
);

// The peer itself cannot write the contract either.
guest.setAuthoritative('match', { phase: 'in_game', ghostId: 'poltergeist' });
await sleep(80);
check(
  'a peer cannot write the contract at all',
  ownerSession.match.ghostId === 'revenant',
  'the contract still names ' + String(ownerSession.match.ghostId),
);

/* ------------------------------------------------------------------- the rejoin */

console.log('\nTHE REJOIN');

const guestId = guest.selfId;
const guestConnForBreak = relay.connOf('lobby', guestId);
check('the guest is in the room before it drops', guestConnForBreak !== null, guestId);
guestConnForBreak?.socket.close();
await waitFor(() => guest.ownerId !== guestId, 'the guest to notice the drop');
check(
  'a machine that lost the connection does not own the room',
  guest.ownerId !== guestId,
  String(guest.ownerId),
);

const statesBefore = states;
await guestSession.reconnect();
await waitFor(
  () => states > statesBefore && guest.selfId === guestId,
  'the room to answer the rejoin',
);
check(
  'the machine that came back is the same player',
  guest.selfId === guestId,
  guest.selfId,
);
check(
  'the machine that came back is told the contract again',
  guestSession.match.ghostId === 'revenant' &&
    guestSession.match.objective?.kind === 'bone' &&
    guestSession.match.journal.length >= 1,
  'the ghost, the objective and ' + guestSession.match.journal.length + ' readings',
);
check(
  'the room still has one owner after the rejoin',
  owner.isHost && guest.ownerId === owner.selfId,
  String(guest.ownerId),
);
check(
  'the owner still holds the contract after the rejoin',
  ownerSession.match.ghostId === 'revenant',
  String(ownerSession.match.ghostId),
);

/* ------------------------------------------------------------------ the full pipe */

console.log('\nTHE FULL PIPE');

const chats: string[] = [];
let frames = 0;
const unwatch = guest.onAuthoritative('snapshot', () => {
  frames += 1;
});
guest.on('message', ({ msg }) => {
  if (msg.t === 'chat') chats.push(msg.text);
});
const ownerConn = relay.connOf('lobby', owner.selfId);
if (ownerConn) ownerConn.socket.backlog = 512 * 1024;
check(
  'the pipe counts as backed up',
  owner.congested(),
  String(ownerConn?.socket.bufferedAmount) + ' bytes waiting',
);
owner.setAuthoritative('snapshot', { tick: 1, players: [], ghost: null });
owner.send('all', { t: 'chat', id: owner.selfId, text: 'is anybody there' });
await sleep(120);
check(
  'a chat line is not stuck behind the backlog',
  chats.length === 1,
  chats.join(''),
);
check(
  'the world frame is dropped instead of queued',
  frames === 0,
  frames + ' frames reached the room',
);
unwatch();
if (ownerConn) ownerConn.socket.backlog = 0;

/* --------------------------------------------------------- the two transports agree */

console.log('\nTHE TWO TRANSPORTS');

const relayRoom = newRelay('compare-room');
const relayFirst = new WsTransport({ url: relayRoom.url, room: 'lobby' });
await inRoom(relayFirst);
const relaySecond = new WsTransport({ url: relayRoom.url, room: 'lobby' });
await inRoom(relaySecond);
const relayThird = new WsTransport({ url: relayRoom.url, room: 'lobby' });
await inRoom(relayThird);

const p2pHub = new FakeHub();
const deps = fakeDeps(p2pHub);
const p2pFirst = await TrysteroTransport.create(
  { baseRoomId: 'room', host: true },
  deps as never,
);
const p2pSecond = await TrysteroTransport.create(
  { baseRoomId: 'room', host: false, joinRoomId: p2pFirst.roomId },
  deps as never,
);
const p2pThird = await TrysteroTransport.create(
  { baseRoomId: 'room', host: false, joinRoomId: p2pFirst.roomId },
  deps as never,
);

check(
  'both rooms open with one owner',
  relayFirst.isHost &&
    p2pFirst.isHost &&
    !relaySecond.isHost &&
    !p2pSecond.isHost &&
    !relayThird.isHost &&
    !p2pThird.isHost,
  'the relay says ' +
    String(relayFirst.ownerId) +
    ', the peer room says ' +
    String(p2pFirst.ownerId),
);

relayFirst.close();
p2pFirst.close();
await waitFor(
  () => relaySecond.isHost && p2pSecond.isHost,
  'both rooms to change hands',
);
check(
  'both rooms hand the contract to the next peer in the order',
  relaySecond.ownerId === relaySecond.selfId && p2pSecond.ownerId === p2pSecond.selfId,
  'the relay says ' +
    String(relaySecond.ownerId) +
    ', the peer room says ' +
    String(p2pSecond.ownerId),
);
check(
  'the two transports agree about who owns the room',
  relaySecond.isHost === p2pSecond.isHost &&
    relayThird.ownerId === relaySecond.ownerId &&
    p2pThird.ownerId === p2pSecond.ownerId,
  'the relay says ' +
    String(relaySecond.ownerId) +
    ', the peer room says ' +
    String(p2pSecond.ownerId),
);

// The same rule on the peer-to-peer transport: only the room's admin may
// write the shared state, so a peer cannot take the contract away.
let p2pState: unknown = null;
p2pSecond.onAuthoritative('match', (value) => {
  p2pState = value;
});
p2pSecond.setAuthoritative('match', { phase: 'in_game', ghostId: 'poltergeist' });
await sleep(80);
check(
  'a peer-to-peer peer cannot write the contract',
  p2pState === null,
  String(p2pState),
);

/* ----------------------------------------------------------- the stale connection */

console.log('\nTHE STALE CONNECTION');

{
  const staleRelay = newRelay('stale-room');
  const hostOfRoom = new WsTransport({ url: staleRelay.url, room: 'lobby' });
  await inRoom(hostOfRoom);
  const wanderer = new WsTransport({ url: staleRelay.url, room: 'lobby' });
  await inRoom(wanderer);
  const wandererId = wanderer.selfId;

  // The machine sleeps: the socket dies and the relay does not notice.
  const staleConn = staleRelay.connOf('lobby', wandererId);
  staleConn?.socket.kill();
  await waitFor(() => wanderer.ownerId !== wandererId, 'the machine to notice');

  // It comes back under the same id, so it is the same investigator.
  await wanderer.reconnect();
  await waitFor(() => wanderer.selfId === wandererId, 'the machine to come back');
  check(
    'a machine that comes back keeps its id',
    wanderer.selfId === wandererId,
    wanderer.selfId,
  );
  check(
    'the room still has one owner while it is away',
    hostOfRoom.isHost && !wanderer.isHost,
    String(wanderer.ownerId),
  );

  // Now the relay notices the old connection and counts the machine as gone.
  if (staleConn) staleRelay.leave(staleConn);
  await waitFor(() => wanderer.selfId !== wandererId, 'the machine to take a new id');
  check(
    'a machine the room has counted as gone takes a new id',
    wanderer.selfId !== wandererId,
    wanderer.selfId,
  );
  check(
    'the room still has one owner after the machine comes back',
    hostOfRoom.isHost && !wanderer.isHost && wanderer.ownerId === hostOfRoom.selfId,
    String(wanderer.ownerId),
  );
  check(
    'the machine that came back is in the room again',
    hostOfRoom.peers.has(wanderer.selfId),
    String([...hostOfRoom.peers.keys()].join(',')),
  );

  hostOfRoom.close();
  wanderer.close();
}

/* ----------------------------------------------------------- the failure modes */

console.log('\nTHE FAILURE MODES');

{
  // A relay that is not there.
  const unreachable: string[] = [];
  const gone = new WsTransport({ url: 'ws://fake/nowhere', room: 'lobby' });
  gone.on('status', (s) => unreachable.push(s.state + ': ' + (s.detail ?? '')));
  await sleep(80);
  check(
    'a relay that is unreachable says so',
    unreachable.some((s) => s.includes('unreachable')),
    unreachable.join(' | '),
  );
  gone.close();

  // A relay that answers too late.
  const slowRelay = newRelay('slow-room');
  slowRelay.delayMs = 600;
  const slow: string[] = [];
  const late = new WsTransport({
    url: slowRelay.url,
    room: 'lobby',
    joinTimeoutMs: 120,
  });
  late.on('status', (s) => slow.push(s.state + ': ' + (s.detail ?? '')));
  await sleep(300);
  check(
    'a relay that answers too late says so',
    slow.some((s) => s.includes('did not answer')),
    slow.join(' | '),
  );
  late.close();

  // A room that is full.
  const fullRelay = newRelay('full-room');
  const seated = new WsTransport({ url: fullRelay.url, room: 'lobby' });
  await inRoom(seated);
  const full: string[] = [];
  const latecomer = new WsTransport({
    url: fullRelay.url,
    room: 'lobby',
    maxPeers: 1,
  });
  latecomer.on('status', (s) => full.push(s.state + ': ' + (s.detail ?? '')));
  await sleep(120);
  check(
    'a room that is full says so',
    full.some((s) => s.includes('full')),
    full.join(' | '),
  );
  seated.close();
  latecomer.close();
}

/* ---------------------------------------------------------------------- the end */

ownerSession.dispose();
guestSession.dispose();
owner.close();
guest.close();
relayFirst.close();
relaySecond.close();
relayThird.close();
p2pSecond.close();
p2pThird.close();

console.log('');
if (failures > 0) {
  console.error(failures + ' net check(s) failed.');
  process.exit(1);
}
console.log('Every net check passed.');
