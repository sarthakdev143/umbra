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
import { authChannel, TrysteroTransport } from '../src/net/trystero-transport.js';
import type { TrysteroDeps } from '../src/net/trystero-transport.js';
import { GameSession } from '../src/game/session.js';
import type { NetMessage } from '../src/net/protocol.js';
import type { JournalEntry } from '../src/core/types.js';
import type { MessageAction, UserState } from 'trystero';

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
  joinHandlers = new Set<(ctx: { peerId: string; userId: string }) => void>();
  leaveHandlers = new Set<(ctx: { peerId: string; userId: string }) => void>();
  errorHandlers = new Set<(err: { code?: string; message?: string }) => void>();
  actionHandlers = new Map<
    string,
    Set<(data: unknown, ctx: { peerId: string; userId: string }) => void>
  >();
  userStateHandlers = new Map<
    string,
    Set<(value: unknown, ctx: { userId: string }) => void>
  >();

  constructor(
    readonly hub: FakeHub,
    /** The connection id: this machine's way into the room. */
    readonly peerId: string,
    /** The user id: this machine's name in the room, the same everywhere. */
    readonly userId: string,
    readonly roomId: string,
  ) {}

  async getSelf(): Promise<{ userId: string; roomId: string }> {
    return { userId: this.userId, roomId: this.roomId };
  }

  /** The peers in the room, keyed by their connection id. */
  getPeers(): Record<string, { userId?: string }> {
    const out: Record<string, { userId?: string }> = {};
    for (const [peerId, room] of this.hub.rooms) {
      if (peerId === this.peerId) continue;
      out[peerId] = { userId: room.userId };
    }
    return out;
  }

  onPeerJoin(cb: (ctx: { peerId: string; userId?: string }) => void): () => void {
    this.joinHandlers.add(cb);
    return () => this.joinHandlers.delete(cb);
  }

  onPeerLeave(cb: (ctx: { peerId: string; userId?: string }) => void): () => void {
    this.leaveHandlers.add(cb);
    return () => this.leaveHandlers.delete(cb);
  }

  onError(cb: (err: { code?: string; message?: string }) => void): () => void {
    this.errorHandlers.add(cb);
    return () => this.errorHandlers.delete(cb);
  }

  makeAction(key: string): MessageAction<unknown> {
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
    } as unknown as MessageAction<unknown>;
  }

  makeUserState(key: string, initial: unknown): UserState<unknown> {
    const hub = this.hub;
    return {
      get: () => hub.userStates.get(key)?.get(this.userId) ?? initial ?? null,
      getAll: () => {
        const out: Record<string, unknown> = {};
        for (const [id, values] of hub.userStates) {
          const value = values.get(this.userId);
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
        values.set(this.userId, value);
        for (const room of hub.rooms.values()) {
          for (const cb of room.userStateHandlers.get(key) ?? []) {
            cb(value, { userId: this.userId });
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
    } as unknown as UserState<unknown>;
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
  /** The machine that opened the room: the library's admin. */
  adminId = '';
  /** The peers in the room, keyed by their connection id. */
  readonly rooms = new Map<string, FakeRoom>();
  readonly userStates = new Map<string, Map<string, unknown>>();
  private counter = 0;

  /**
   * A machine joins the room.
   *
   * The machine that opens the room names it: the room's id carries that
   * machine's user id, the way the library's self-certifying room id does.
   * The user id belongs to the machine - the browser keeps it, so a machine
   * that comes back keeps the name it had.
   */
  join(roomId: string, userId: string): FakeRoom {
    this.counter += 1;
    const peerId = 'peer-' + this.counter;
    const first = !this.adminId;
    if (first) this.adminId = userId;
    const full = first ? roomId.split('~')[0] + '~' + userId : roomId;
    const room = new FakeRoom(this, peerId, userId, full);
    this.rooms.set(peerId, room);
    for (const [otherId, other] of this.rooms) {
      if (otherId === peerId) continue;
      for (const cb of other.joinHandlers) cb({ peerId, userId });
    }
    return room;
  }

  /** The room a machine is in, by the name that machine has. */
  byUser(userId: string): FakeRoom | undefined {
    for (const room of this.rooms.values()) {
      if (room.userId === userId) return room;
    }
    return undefined;
  }

  remove(room: FakeRoom): void {
    if (!this.rooms.has(room.peerId)) return;
    this.rooms.delete(room.peerId);
    for (const [otherId, other] of this.rooms) {
      if (otherId === room.peerId) continue;
      for (const cb of other.leaveHandlers) {
        cb({ peerId: room.peerId, userId: room.userId });
      }
    }
  }

  sendAction(from: FakeRoom, key: string, data: unknown, target?: string): void {
    for (const [peerId, room] of this.rooms) {
      if (peerId === from.peerId) continue;
      if (target && peerId !== target) continue;
      for (const cb of room.actionHandlers.get(key) ?? []) {
        cb(data, { peerId: from.peerId, userId: from.userId });
      }
    }
  }
}

/** The trystero transport, stood in for by the fake room. */
function fakeDeps(hub: FakeHub, userId: string): TrysteroDeps {
  return {
    joinRoom: (_config, roomId) => hub.join(roomId, userId),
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
const p2pFirst = await TrysteroTransport.create(
  { baseRoomId: 'room', host: true },
  fakeDeps(p2pHub, 'user-1'),
);
const p2pSecond = await TrysteroTransport.create(
  { baseRoomId: 'room', host: false, joinRoomId: p2pFirst.roomId },
  fakeDeps(p2pHub, 'user-2'),
);
const p2pThird = await TrysteroTransport.create(
  { baseRoomId: 'room', host: false, joinRoomId: p2pFirst.roomId },
  fakeDeps(p2pHub, 'user-3'),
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

// The same rule on the peer-to-peer transport: only the room's owner may
// write the contract, so a peer cannot take the contract away.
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

/* ------------------------------------------------------------------ the handover */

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
// The owner the room elected may write the contract. This is the handover
// the peer-to-peer room could not do: the machine that opened the room is
// the only one the library lets write, and it is gone.
p2pSecond.setAuthoritative('match', { phase: 'in_game', ghostId: 'poltergeist' });
await sleep(80);
check(
  'the owner the room elected may write the contract',
  (p2pState as { ghostId?: string } | null)?.ghostId === 'poltergeist',
  String((p2pState as { ghostId?: string } | null)?.ghostId),
);

console.log('\nTHE HANDOVER');

// A room of its own, with a contract in it, so the handover is measured on
// something worth handing over.
const handHub = new FakeHub();
const handOwner = await TrysteroTransport.create(
  { baseRoomId: 'handover', host: true },
  fakeDeps(handHub, 'hand-1'),
);
const handSecond = await TrysteroTransport.create(
  { baseRoomId: 'handover', host: false, joinRoomId: handOwner.roomId },
  fakeDeps(handHub, 'hand-2'),
);
const handThird = await TrysteroTransport.create(
  { baseRoomId: 'handover', host: false, joinRoomId: handOwner.roomId },
  fakeDeps(handHub, 'hand-3'),
);

const handOwnerSession = new GameSession(
  handOwner,
  {},
  { name: 'Owner', color: '#ffb454' },
);
const handSecondSession = new GameSession(
  handSecond,
  {},
  { name: 'Second', color: '#8fa3b8' },
);
const handThirdSession = new GameSession(
  handThird,
  {},
  { name: 'Third', color: '#6ea8fe' },
);

// The owner runs a contract.
handOwnerSession.match.phase = 'in_game';
handOwnerSession.match.mapId = 'mansion';
handOwnerSession.match.ghostId = 'revenant';
handOwnerSession.match.difficulty = 'medium';
handOwnerSession.match.players[handOwner.selfId] = {
  id: handOwner.selfId,
  name: 'Owner',
  color: '#ffb454',
  isHost: true,
  isBot: false,
  ready: true,
};
handOwnerSession.setObjective({
  id: 'bone',
  kind: 'bone',
  label: 'Bring the bone out of the building',
  state: 'active',
});
handOwnerSession.recordEvidence('emf5', 'emf', 5, handOwner.selfId);
handOwnerSession.publishState();

await waitFor(
  () =>
    handSecondSession.match.ghostId === 'revenant' &&
    handThirdSession.match.ghostId === 'revenant',
  'the peer room to be told the contract',
);

check(
  'a late joiner is told the whole contract in a peer room',
  handThirdSession.match.ghostId === 'revenant' &&
    handThirdSession.match.objective?.kind === 'bone' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'the ghost, the objective, ' +
    handThirdSession.match.journal.length +
    ' reading and the phase ' +
    handThirdSession.match.phase,
);

// The machine that owns the room walks away: its connection dies and the
// room does not hear about it, the way a laptop that sleeps looks.
const handOwnerId = handOwner.selfId;
const handOwnerRoom = handHub.byUser(handOwnerId);
if (handOwnerRoom) handHub.remove(handOwnerRoom);

await waitFor(() => handSecond.isHost, 'the peer room to change hands');

check(
  'the peer room has exactly one owner after the handover',
  [handSecond, handThird].filter((t) => t.isHost).length === 1 &&
    handSecond.ownerId === handSecond.selfId &&
    handThird.ownerId === handSecond.ownerId,
  'the owner is ' + String(handSecond.ownerId),
);
check(
  'the room does not consider the machine that left its owner',
  handSecond.ownerId !== handOwnerId && handThird.ownerId !== handOwnerId,
  'the room says ' + String(handSecond.ownerId),
);

await waitFor(
  () =>
    handSecondSession.match.ghostId === 'revenant' &&
    handThirdSession.match.ghostId === 'revenant',
  'the contract to carry on',
);

check(
  'the contract carries on with the new owner',
  handSecondSession.match.ghostId === 'revenant' &&
    handSecondSession.match.objective?.kind === 'bone' &&
    handSecondSession.match.journal.length === 1 &&
    handSecondSession.match.phase === 'in_game',
  'the ghost, the objective, ' +
    handSecondSession.match.journal.length +
    ' reading and the phase ' +
    handSecondSession.match.phase,
);
check(
  'the room keeps the contract after the handover',
  handThirdSession.match.ghostId === 'revenant' &&
    handThirdSession.match.objective?.kind === 'bone' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'the ghost, the objective, ' +
    handThirdSession.match.journal.length +
    ' reading and the phase ' +
    handThirdSession.match.phase,
);

// The new owner writes: the contract moves with the room.
handSecondSession.setObjective({
  id: 'urn',
  kind: 'urn',
  label: 'Take the urn out of the building',
  state: 'active',
});
await waitFor(
  () => handThirdSession.match.objective?.kind === 'urn',
  'the new owner to write the contract',
);
check(
  'the new owner can write the contract',
  handThirdSession.match.objective?.kind === 'urn',
  String(handThirdSession.match.objective?.kind),
);

// The machine that left cannot write the contract.
handOwner.setAuthoritative('match', {
  phase: 'in_game',
  ghostId: 'poltergeist',
});
await sleep(80);
check(
  'the machine that left cannot write the contract',
  handThirdSession.match.ghostId === 'revenant',
  'the contract still names ' + String(handThirdSession.match.ghostId),
);

// A peer that does not own the room cannot write it either.
handThird.setAuthoritative('match', {
  phase: 'in_game',
  ghostId: 'poltergeist',
});
await sleep(80);
check(
  'a peer that does not own the room cannot write the contract',
  handThirdSession.match.ghostId === 'revenant',
  'the contract still names ' + String(handThirdSession.match.ghostId),
);

// A write forged on the wire is refused: the writer is read off the
// connection the write arrived on, so a peer cannot claim to be the owner.
handHub
  .byUser(handThird.selfId)
  ?.makeAction(authChannel('match'))
  .send({
    kind: 'auth',
    key: 'match',
    value: { phase: 'in_game', ghostId: 'poltergeist' },
  });
await sleep(80);
check(
  'a write forged on the wire is refused',
  handThirdSession.match.ghostId === 'revenant',
  'the contract still names ' + String(handThirdSession.match.ghostId),
);

/* ------------------------------------------------------- the relay's handover */

console.log('\nTHE RELAY HANDOVER');

const handRelay = newRelay('handover-room');
const relayHandOwner = new WsTransport({
  url: handRelay.url,
  room: 'lobby',
  name: 'Owner',
});
await inRoom(relayHandOwner);
const relayHandSecond = new WsTransport({
  url: handRelay.url,
  room: 'lobby',
  name: 'Second',
});
await inRoom(relayHandSecond);
const relayHandThird = new WsTransport({
  url: handRelay.url,
  room: 'lobby',
  name: 'Third',
});
await inRoom(relayHandThird);

const relayHandOwnerSession = new GameSession(
  relayHandOwner,
  {},
  { name: 'Owner', color: '#ffb454' },
);
const relayHandSecondSession = new GameSession(
  relayHandSecond,
  {},
  { name: 'Second', color: '#8fa3b8' },
);
const relayHandThirdSession = new GameSession(
  relayHandThird,
  {},
  { name: 'Third', color: '#6ea8fe' },
);

relayHandOwnerSession.match.phase = 'in_game';
relayHandOwnerSession.match.mapId = 'mansion';
relayHandOwnerSession.match.ghostId = 'revenant';
relayHandOwnerSession.match.difficulty = 'medium';
relayHandOwnerSession.match.players[relayHandOwner.selfId] = {
  id: relayHandOwner.selfId,
  name: 'Owner',
  color: '#ffb454',
  isHost: true,
  isBot: false,
  ready: true,
};
relayHandOwnerSession.setObjective({
  id: 'bone',
  kind: 'bone',
  label: 'Bring the bone out of the building',
  state: 'active',
});
relayHandOwnerSession.recordEvidence('emf5', 'emf', 5, relayHandOwner.selfId);
relayHandOwnerSession.publishState();

await waitFor(
  () => relayHandThirdSession.match.ghostId === 'revenant',
  'the relay room to be told the contract',
);

relayHandOwner.close();
await waitFor(() => relayHandSecond.isHost, 'the relay room to change hands');
await waitFor(
  () =>
    relayHandSecondSession.match.ghostId === 'revenant' &&
    relayHandThirdSession.match.ghostId === 'revenant',
  'the relay contract to carry on',
);

check(
  'the relay room hands the contract to the next peer in the order',
  relayHandSecond.isHost &&
    !relayHandThird.isHost &&
    relayHandSecondSession.match.ghostId === 'revenant' &&
    relayHandSecondSession.match.objective?.kind === 'bone' &&
    relayHandSecondSession.match.journal.length === 1 &&
    relayHandSecondSession.match.phase === 'in_game',
  'the ghost, the objective, ' +
    relayHandSecondSession.match.journal.length +
    ' reading and the phase ' +
    relayHandSecondSession.match.phase,
);

// The new owner writes: the contract moves with the room.
relayHandSecondSession.setObjective({
  id: 'urn',
  kind: 'urn',
  label: 'Take the urn out of the building',
  state: 'active',
});
await waitFor(
  () => relayHandThirdSession.match.objective?.kind === 'urn',
  'the relay new owner to write the contract',
);
check(
  'the relay new owner can write the contract',
  relayHandThirdSession.match.objective?.kind === 'urn',
  String(relayHandThirdSession.match.objective?.kind),
);

/* ------------------------------------------------------ the rejoin in a peer room */

console.log('\nTHE PEER ROOM REJOIN');

// The machine that comes back has nothing of the contract: a machine that
// was asleep missed the night. The room has to tell it again.
handThirdSession.match.ghostId = '';
handThirdSession.match.objective = null;
handThirdSession.match.journal = [];
const handThirdId = handThird.selfId;
await handThirdSession.reconnect();
await waitFor(
  () => handThirdSession.match.ghostId === 'revenant',
  'the peer room to answer the rejoin',
);

check(
  'the machine that came back is the same player',
  handThird.selfId === handThirdId,
  handThird.selfId,
);
check(
  'the machine that came back is told the contract again',
  handThirdSession.match.ghostId === 'revenant' &&
    handThirdSession.match.objective?.kind === 'urn' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'the ghost, the objective, ' +
    handThirdSession.match.journal.length +
    ' reading and the phase ' +
    handThirdSession.match.phase,
);
check(
  'the room still has exactly one owner after the rejoin',
  handSecond.isHost &&
    !handThird.isHost &&
    handThird.ownerId === handSecond.ownerId &&
    handSecond.ownerId === handSecond.selfId,
  String(handThird.ownerId),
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
handOwnerSession.dispose();
handSecondSession.dispose();
handThirdSession.dispose();
relayHandOwnerSession.dispose();
relayHandSecondSession.dispose();
relayHandThirdSession.dispose();
handOwner.close();
handSecond.close();
handThird.close();
relayHandOwner.close();
relayHandSecond.close();
relayHandThird.close();

console.log('');
if (failures > 0) {
  console.error(failures + ' net check(s) failed.');
  process.exit(1);
}
console.log('Every net check passed.');
