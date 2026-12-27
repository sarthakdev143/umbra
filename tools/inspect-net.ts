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
import type { NetMessage, Transport } from '../src/net/protocol.js';
import type { GhostSnapshot, JournalEntry, WorldEvent } from '../src/core/types.js';
import type { MessageAction, UserState } from 'trystero';
import { createEquipmentSystem } from '../src/game/equipment/index.js';
import { readFileSync } from 'node:fs';
import { repoPath } from './repo-root.js';
import type { EquipmentContext } from '../src/game/equipment/index.js';
import { createEconomy, TRUCK_KIT } from '../src/game/economy/index.js';
import { GHOST_ROSTER } from '../src/game/data/ghosts.js';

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
  /**
   * The most places a room holds. Zero holds no limit.
   *
   * The relay in server/index.mjs caps a room, and a machine that asks for a
   * place in a room that is full is told why and cut off. This is that cap.
   */
  maxPeers = 0;
  private counter = 0;

  constructor(readonly url: string) {}

  join(socket: FakeSocket, room: string, id?: string): void {
    const set = this.rooms.get(room) ?? [];
    if (this.maxPeers > 0 && set.length >= this.maxPeers) {
      this.refuse(socket, 'the room is full');
      return;
    }
    const conn: FakeConn = {
      id: id && id.length > 0 ? id : 'r' + ++this.counter,
      room,
      socket,
    };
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

  /**
   * Refuse a place, the way server/index.mjs does.
   *
   * The relay's own words are the last frame written, and the socket ends
   * behind them. A refusal is not a dropped connection: the machine that was
   * turned away never takes a place in the room.
   */
  refuse(socket: FakeSocket, message: string): void {
    socket.deliver({ t: 'error', message });
    socket.end();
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
  /** Every socket the process opened, so a proof can see a retry that never came. */
  static readonly opened: string[] = [];
  /** Bytes waiting to go out. The tests make this large to fill the pipe. */
  backlog = 0;
  conn: FakeConn | null = null;
  private listeners = new Map<string, Set<(ev: { data?: string }) => void>>();

  constructor(readonly url: string) {
    FakeSocket.opened.push(url);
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
   * The relay ends the socket after its last frame.
   *
   * The frame is delivered first and the close follows it, the way a socket
   * that is ended rather than destroyed behaves.
   */
  end(): void {
    queueMicrotask(() => this.close());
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
  /** Every action a peer put on the wire, so a proof can see who sent what. */
  readonly sent: { from: string; key: string; target?: string }[] = [];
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
    // Bare room names become self-certifying on every join (real lib
    // effectiveRoomId): a reconnecting host re-passes the base name.
    const full = roomId.includes('~') ? roomId : roomId + '~' + userId;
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
    this.sent.push({ from: from.userId, key, target });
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
  const first = new WsTransport({ url: relay.url, room: 'LOBBY', name: 'First' });
  await inRoom(first);
  const second = new WsTransport({ url: relay.url, room: 'LOBBY', name: 'Second' });
  await inRoom(second);
  const third = new WsTransport({ url: relay.url, room: 'LOBBY', name: 'Third' });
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
const owner = new WsTransport({ url: relay.url, room: 'LOBBY', name: 'Owner' });
await inRoom(owner);
const guest = new WsTransport({ url: relay.url, room: 'LOBBY', name: 'Guest' });
await inRoom(guest);

const payouts: unknown[] = [];
const ownerPayouts: unknown[] = [];
const evidence: JournalEntry[] = [];
const ownerChats: string[] = [];
const acts: string[] = [];
const guestActs: string[] = [];
const chatsFrom: { id: string; text: string }[] = [];
let states = 0;

const ownerSession = new GameSession(
  owner,
  {
    onAct: (_from, kind) => acts.push(kind),
    onEvidence: (entry) => evidence.push(entry),
    onChat: (_id, text) => ownerChats.push(text),
    onPayout: (payout) => ownerPayouts.push(payout),
  },
  { name: 'Owner', color: '#ffb454' },
);
const guestSession = new GameSession(
  guest,
  {
    onPayout: (payout) => payouts.push(payout),
    onChat: (id, text) => chatsFrom.push({ id, text }),
    onAct: (_from, kind) => guestActs.push(kind),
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
  () =>
    guestSession.match.phase === 'in_game' &&
    guestSession.match.objective?.kind === 'bone',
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
  'a late joiner is not told the ghost until post_game',
  !guestSession.match.ghostId && guestSession.match.phase === 'in_game',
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

/* -------------------------------------------------------------- the ghost votes */

console.log('\nTHE GHOST VOTES');

{
  const actsBeforeVote = acts.length;
  const guestActsBeforeVote = guestActs.length;
  guestSession.act('ghostVote', { ghostId: 'revenant' });
  await waitFor(() => acts.length > actsBeforeVote, 'the vote act to reach the host');
  check(
    'a ghost vote travels from the guest to the host and echoes once locally',
    acts[acts.length - 1] === 'ghostVote' &&
      guestActs.length === guestActsBeforeVote + 1 &&
      guestActs[guestActs.length - 1] === 'ghostVote',
    acts.slice(actsBeforeVote).join(',') +
      ' / ' +
      guestActs.slice(guestActsBeforeVote).join(','),
  );
  ownerSession.match.ghostVotes = { [guest.selfId]: 'revenant' };
  ownerSession.publishState();
  await waitFor(
    () => guestSession.match.ghostVotes?.[guest.selfId] === 'revenant',
    'the vote tally to publish',
  );
  check(
    'the host publishes the vote tally in the state',
    guestSession.match.ghostVotes?.[guest.selfId] === 'revenant',
    JSON.stringify(guestSession.match.ghostVotes),
  );
  guestSession.match.ghostVotes![guest.selfId] = 'spirit';
  check(
    'the published tally is copied at the boundary',
    ownerSession.match.ghostVotes?.[guest.selfId] === 'revenant',
    JSON.stringify(ownerSession.match.ghostVotes),
  );
}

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

/* ---------------------------------------------------------- the forged readings */

console.log('\nTHE FORGED READINGS');

// session.ts recordEvidence validates against the evidence/tool registries
// and the value shape before anything reaches the journal.
const journalBefore = evidence.length;
guest.send('all', { t: 'evidence', id: 'bogus', tool: 'emf', value: 5 });
guest.send('all', { t: 'evidence', id: 'spiritbox', tool: 'laser', value: 1 });
guest.send('all', {
  t: 'evidence',
  id: 'uv',
  tool: 'uv',
  value: Number.POSITIVE_INFINITY,
});
guest.send('all', { t: 'evidence', id: 'dots', tool: 'dots', value: 'x'.repeat(65) });
await sleep(150);
check(
  'a reading with an unknown evidence id is dropped',
  evidence.length === journalBefore && !evidence.some((e) => e.evidence === 'bogus'),
  evidence.length + ' readings at the owner',
);
check(
  'a reading with an unknown tool, a non-finite value or an overlong value is dropped',
  !evidence.some(
    (e) => e.evidence === 'spiritbox' || e.evidence === 'uv' || e.evidence === 'dots',
  ),
  evidence.length + ' readings at the owner',
);
guest.send('all', { t: 'evidence', id: 'writing', tool: 'book', value: 1 });
await waitFor(
  () => evidence.some((e) => e.evidence === 'writing'),
  'the honest reading to arrive',
);
check(
  'an honest reading still reaches the journal past the gate',
  evidence.filter((e) => e.evidence === 'writing').length === 1,
  evidence.filter((e) => e.evidence === 'writing').length + ' writing readings',
);

// Pairing (wave 20): a known evidence id with the wrong tool is still forged.
const journalBeforePair = evidence.length;
guest.send('all', { t: 'evidence', id: 'freezing', tool: 'book', value: 1 });
await sleep(150);
check(
  'a reading whose tool does not match its evidence is dropped',
  evidence.length === journalBeforePair &&
    !evidence.some((e) => e.evidence === 'freezing'),
  evidence.length + ' readings at the owner',
);
// Every honest pair class still records: an equipment pair (dots), a
// witnessed-tell pair (ball via camera, TELL_TOOL in session-events.ts) and a
// uv-family pair (fingerprints via uv, def tool differs from evidence id).
guest.send('all', { t: 'evidence', id: 'dots', tool: 'dots', value: 1 });
guest.send('all', { t: 'evidence', id: 'ball', tool: 'camera', value: 1 });
guest.send('all', { t: 'evidence', id: 'fingerprints', tool: 'uv', value: 1 });
await waitFor(
  () =>
    evidence.some((e) => e.evidence === 'dots') &&
    evidence.some((e) => e.evidence === 'ball') &&
    evidence.some((e) => e.evidence === 'fingerprints'),
  'the honest pairs to arrive',
);
check(
  'honest equipment, tell and uv-family pairs still reach the journal',
  evidence.filter((e) => e.evidence === 'dots').length === 1 &&
    evidence.filter((e) => e.evidence === 'ball').length === 1 &&
    evidence.filter((e) => e.evidence === 'fingerprints').length === 1,
  evidence.map((e) => e.evidence).join(','),
);
/* ------------------------------------------------------ evidence provenance */

// Round-9 evidence-semantics audit: the host marks remote readings it
// cannot reconcile with the real ghost's evidence list. The contract
// ghost here is the revenant (evidence set by the roster lookup below);
// an honest guest reading in that set stays reliable, a forged
// off-list reading is forced unreliable even with the flag cleared.
console.log('\nTHE EVIDENCE PROVENANCE');

{
  // Pair ids the guest has NOT recorded yet in this room (journal dedupe
  // is per evidence+player, so re-sending an old pair silently drops):
  // freezing/thermometer is in the revenant's list but was only ever
  // sent here with the wrong tool (dropped); spiritbox/spiritbox was
  // only sent with tool 'laser' (dropped).
  const honestBefore = evidence.length;
  guest.send('all', {
    t: 'evidence',
    id: 'freezing',
    tool: 'thermometer',
    value: 1,
    unreliable: false,
  });
  await waitFor(
    () => evidence.length > honestBefore,
    'the honest in-list reading to arrive',
  );
  const honest = evidence.find((e) => e.evidence === 'freezing');
  check(
    'an honest in-list guest reading stays reliable',
    honest !== undefined && honest.unreliable !== true,
    `entry unreliable=${String(honest?.unreliable)}`,
  );

  const forgedBefore = evidence.length;
  guest.send('all', {
    t: 'evidence',
    id: 'spiritbox',
    tool: 'spiritbox',
    value: 5,
    unreliable: false,
  });
  await waitFor(
    () => evidence.length > forgedBefore,
    'the forged off-list reading to be recorded',
  );
  const forged = evidence.find((e) => e.evidence === 'spiritbox');
  check(
    'a forged off-list reading with a cleared flag is forced unreliable',
    forged?.unreliable === true,
    `entry unreliable=${String(forged?.unreliable)}`,
  );
}

/* ------------------------------------------------------------ the hellos */

console.log('\nTHE HELLOS');

// Boundary (round-8 net-trust audit): the wire name is untyped and
// unbounded; the lobby prints it. A forged hello must not store a
// non-string or an overlong name, and a repeated identical hello must
// not republish the whole contract state.
{
  const beforeName = ownerSession.match.players[guest.selfId]?.name;
  guest.send('all', {
    t: 'hello',
    name: 42,
    color: '#8fa3b8',
  } as unknown as NetMessage);
  await sleep(150);
  const afterForged = ownerSession.match.players[guest.selfId]?.name;
  check(
    'a hello with a non-string name keeps the known name',
    typeof afterForged === 'string' &&
      (afterForged === beforeName || afterForged === undefined),
    'before=' + String(beforeName) + ' after=' + String(afterForged),
  );
  guest.send('all', {
    t: 'hello',
    name: 'N'.repeat(80),
    color: '#8fa3b8',
  } as unknown as NetMessage);
  await sleep(150);
  const longName = ownerSession.match.players[guest.selfId]?.name;
  check(
    'a hello name is clamped to 32 characters at the boundary',
    typeof longName !== 'string' || longName.length <= 32,
    'len=' + (typeof longName === 'string' ? longName.length : -1),
  );
  const statesBeforeHellos = states;
  for (let i = 0; i < 6; i++) {
    guest.send('all', {
      t: 'hello',
      name: longName,
      color: '#8fa3b8',
    } as unknown as NetMessage);
  }
  await sleep(200);
  check(
    'identical hellos do not republish the whole contract state',
    states - statesBeforeHellos === 0,
    states - statesBeforeHellos + ' republishes for 6 identical hellos',
  );
}

/* --------------------------------------------------------- malformed chat */

{
  const chatsBefore = ownerChats.length;
  guest.send('all', { t: 'chat', id: guest.selfId, text: 42 } as unknown as NetMessage);
  guest.send('all', { t: 'chat', id: guest.selfId, text: '' });
  guest.send('all', {
    t: 'chat',
    id: guest.selfId,
    text: 'x'.repeat(300),
  });
  await sleep(200);
  const gained = ownerChats.slice(chatsBefore);
  check(
    'a non-string or empty chat line never reaches the UI callback',
    gained.every((t) => typeof t === 'string' && t.length > 0),
    gained.length + ' chats accepted, lens ' + gained.map((t) => t.length).join(','),
  );
  check(
    'an overlong chat line is clamped to a chat line',
    gained.every((t) => t.length <= 200),
    gained.map((t) => t.length).join(',') || 'none accepted',
  );
  // The malformed block spent one honest token (the 300-char line). Let
  // the bucket refill before the flood counts below, or the exact-count
  // check measures the refill instead of the bound.
  await sleep(1100);
}

/* ---------------------------------------------------------------- the floods */

console.log('\nTHE FLOODS');

// Rate bounds (wave 45): bursts beyond the bucket drop at the receiving
// session. Chat flood from the guest: bucket 4 burst / 1 per s.
const chatsBeforeFlood = ownerChats.length;
for (let i = 0; i < 10; i++) {
  guest.send('all', { t: 'chat', id: guest.selfId, text: 'flood ' + i });
}
await sleep(150);
check(
  'a chat flood is rate-limited at the session bound (4 of 10 accepted)',
  ownerChats.length - chatsBeforeFlood === 4,
  ownerChats.length - chatsBeforeFlood + ' of 10 chats accepted',
);

// Evidence flood: 12 distinct valid pairs from the owner in one burst; the
// guest session bucket (8 burst / 2 per s, fresh for the owner sender)
// admits 8 and drops the rest. Distinct pairs so journal dedupe cannot
// mask the rate bound.
const floodPairs: Array<[string, string]> = [
  ['spiritbox', 'spiritbox'],
  ['uv', 'uv'],
  ['freezing', 'thermometer'],
  ['candle', 'candle'],
  ['salt', 'salt'],
  ['doll', 'camera'],
  ['light', 'flashlight'],
  ['smudge', 'smudge'],
  ['dots', 'dots'],
  ['ball', 'camera'],
  ['fingerprints', 'uv'],
  ['writing', 'book'],
];
const journalBeforeFlood = guestSession.journal.list().length;
for (const [id, tool] of floodPairs) {
  owner.send('all', { t: 'evidence', id, tool, value: 1 });
}
await sleep(200);
const floodGained = guestSession.journal.list().length - journalBeforeFlood;
check(
  'an evidence flood is rate-limited at the session bound (8 of 12 recorded)',
  floodGained === 8,
  floodGained + ' of ' + floodPairs.length + ' flooded readings recorded',
);
// Act flood (wave 46): fresh-id acts beyond the bucket (8 burst / 2 per s)
// drop at dispatch; duplicates dropped by dedupe never spend tokens.
// The bucket refills to full first so the counts below are exact.
await sleep(1100);
const actsBeforeFlood = acts.length;
const sendCrucifixAct = (id: string) =>
  guest.send('all', {
    t: 'act',
    kind: 'crucifix',
    payload: { pos: { x: 5, y: 1, z: 5 }, radius: 4 },
    id,
  });
sendCrucifixAct('flood-a1');
for (let i = 0; i < 5; i++) sendCrucifixAct('flood-a1');
for (let i = 2; i <= 6; i++) sendCrucifixAct('flood-a' + i);
await sleep(150);
check(
  'duplicate acts do not spend burst tokens (dedupe first)',
  acts.length - actsBeforeFlood === 6,
  acts.length - actsBeforeFlood + ' of 6 fresh acts accepted after 5 dupes',
);
for (let i = 7; i <= 16; i++) sendCrucifixAct('flood-a' + i);
await sleep(150);
check(
  'an act flood is rate-limited at dispatch (8 of 16 fresh accepted)',
  acts.length - actsBeforeFlood === 8,
  acts.length - actsBeforeFlood + ' of 16 fresh acts accepted',
);
await sleep(600);
sendCrucifixAct('flood-a17');
await sleep(150);
check(
  'a paced act after refill is accepted again',
  acts.length - actsBeforeFlood === 9,
  acts.length - actsBeforeFlood + ' acts accepted in total',
);
// Burned-id regression (wave 48): an act dropped by the bucket must not
// have its id remembered, or a same-id retry after refill would dedupe
// forever. Drain the bucket with fresh acts until one drops: that act
// is the probe, and its id must survive a retry after refill.
let probeId = '';
let probeDrained = 0;
for (let i = 0; i < 4 && !probeId; i++) {
  const id = 'flood-retry-probe-' + i;
  const before = acts.length;
  sendCrucifixAct(id);
  await sleep(120);
  if (acts.length === before) probeId = id;
  else probeDrained++;
}
check(
  'a rate-dropped act is found by draining the bucket (probe act dropped)',
  probeId !== '',
  probeDrained + ' drained accepts before the drop',
);
const actsBeforeProbeRetry = acts.length;
await sleep(600);
sendCrucifixAct(probeId);
await sleep(150);
check(
  'the same act id retried after refill is applied exactly once',
  acts.length === actsBeforeProbeRetry + 1,
  acts.length - actsBeforeProbeRetry + ' applied after retry',
);
sendCrucifixAct(probeId);
await sleep(150);
check(
  'the retried act then dedupes normally',
  acts.length === actsBeforeProbeRetry + 1,
  acts.length - actsBeforeProbeRetry + ' applied after duplicate',
);
/* ------------------------------------------------------------------ the poses */

console.log('\nTHE POSES');

// session.ts clamps sanity/stamina to their real maxima and only believes
// a dead claim from a sender who has stopped moving (500 ms within 0.75 m).
const poseOf = () => ownerSession.remotePoses()[guest.selfId];
const sendPose = (pose: Record<string, unknown>) => guest.setUserValue('pose', pose);
sendPose({
  x: 1,
  y: 1,
  z: 1,
  yaw: 0,
  pitch: 0,
  sanity: 9999,
  stamina: -50,
  dead: false,
});
await waitFor(() => poseOf() !== undefined, 'the guest pose to arrive');
check(
  'a claimed sanity of 9999 is clamped to the real maximum',
  poseOf()?.sanity === 100,
  String(poseOf()?.sanity),
);
check(
  'a claimed stamina of -50 is clamped to zero',
  poseOf()?.stamina === 0,
  String(poseOf()?.stamina),
);

// World bounds: a pose far outside the building is dropped whole (last
// good pose kept); in-bounds and at-bound poses record normally.
sendPose({
  x: 10000,
  y: 1,
  z: 1,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
sendPose({
  x: 1,
  y: 1,
  z: -10000,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await sleep(150);
check(
  'a pose far outside the building is dropped (last good kept)',
  poseOf()?.x === 1 && poseOf()?.z === 1,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 40,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.x === 40, 'the in-bounds pose to arrive');
check(
  'an in-bounds pose is recorded',
  poseOf()?.x === 40 && poseOf()?.z === 40,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 88,
  y: 32,
  z: 72,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.x === 88, 'the at-bound pose to arrive');
check(
  'a pose exactly at the bound is recorded',
  poseOf()?.x === 88 && poseOf()?.y === 32 && poseOf()?.z === 72,
  JSON.stringify(poseOf()),
);
// Boundary pins (wave 44): the van zone and the floor/min edges a future
// literal tweak could eat. Van spawn sits 4 m beyond bounds.min.z, so a
// truck-area pose at z=-6 is honest and must record.
sendPose({
  x: 40,
  y: 1,
  z: -6,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.z === -6, 'the van-zone pose to arrive');
check(
  'a van-zone pose (z=-6, truck area) is recorded',
  poseOf()?.x === 40 && poseOf()?.z === -6,
  JSON.stringify(poseOf()),
);
// The y floor bound is the fall-rescue dip allowance: exactly -3 records,
// anything below drops whole with the last good pose kept.
sendPose({
  x: 40,
  y: -3,
  z: -6,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.y === -3, 'the at-floor pose to arrive');
check(
  'a pose exactly at the y floor bound (-3) is recorded',
  poseOf()?.y === -3 && poseOf()?.x === 40,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 41,
  y: -3.1,
  z: -6,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await sleep(150);
check(
  'a pose below the y floor bound (-3.1) is dropped (last good kept)',
  poseOf()?.x === 40 && poseOf()?.y === -3,
  JSON.stringify(poseOf()),
);
// Min-side exact bounds record, like the max side pinned above.
sendPose({
  x: -8,
  y: 1,
  z: -8,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.x === -8, 'the min-bound pose to arrive');
check(
  'a pose exactly at the min bounds (-8,-8) is recorded',
  poseOf()?.x === -8 && poseOf()?.z === -8,
  JSON.stringify(poseOf()),
);
// Carrier claim (wave 55): a pose carrying an item kind stores the claim
// per player on the receiving session; oversized claims store null.
sendPose({
  x: 40,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
  carryingItem: 'bone',
});
await waitFor(() => poseOf()?.carryingItem === 'bone', 'the carrier claim to arrive');
check(
  'a pose carrier claim is stored per player',
  poseOf()?.carryingItem === 'bone',
  JSON.stringify(poseOf()),
);
sendPose({
  x: 40,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
  carryingItem: 'x'.repeat(20),
});
await sleep(150);
check(
  'an oversized carrier claim is stored as null',
  poseOf()?.carryingItem === null,
  JSON.stringify(poseOf()),
);
// Takeover adoption is main-side and not node-driveable from here, so it
// is source-pinned like the cadence gate: the fallback block must read
// pose claims and restore the carrier from a fresh, kind-matching one.
const takeoverSrc = readFileSync(repoPath('src', 'game', 'takeover.ts'), 'utf8');
const takeoverStart = takeoverSrc.indexOf('function takeOverContract');
const takeoverBlock = takeoverSrc.slice(
  takeoverStart,
  takeoverSrc.indexOf('session.publishState();', takeoverStart),
);
check(
  'takeover adoption falls back to fresh pose carrier claims (source pin)',
  takeoverBlock.includes('remotePoses()') &&
    takeoverBlock.includes('carryingItem') &&
    takeoverBlock.includes('5000') &&
    takeoverBlock.includes('restoreCarrier'),
  takeoverBlock.split('\n').slice(0, 10).join(' | '),
);
// Torch + pitch (wave 67): strict-true flashlight parse and the receive
// pitch clamp to the controller clamp (+-1.45).
sendPose({
  x: 41,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 99,
  sanity: 50,
  stamina: 50,
  dead: false,
  flashlightOn: true,
});
await waitFor(
  () => poseOf()?.x === 41 && poseOf()?.pitch === 1.45,
  'the torch pose to arrive',
);
check(
  'flashlightOn:true stores true and pitch 99 clamps to 1.45',
  poseOf()?.flashlightOn === true && poseOf()?.pitch === 1.45,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 42,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: -99,
  sanity: 50,
  stamina: 50,
  dead: false,
  flashlightOn: 'true',
});
await waitFor(() => poseOf()?.pitch === -1.45, 'the clamped pitch to arrive');
check('pitch -99 clamps to -1.45', poseOf()?.pitch === -1.45, JSON.stringify(poseOf()));
check(
  'a string flashlightOn claim stores false (strict-true only)',
  poseOf()?.flashlightOn === false,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 43,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
  flashlightOn: 1,
});
await waitFor(() => poseOf()?.x === 43, 'the numeric claim pose to arrive');
check(
  'a numeric flashlightOn claim stores false',
  poseOf()?.flashlightOn === false,
  JSON.stringify(poseOf()),
);
sendPose({
  x: 44,
  y: 1,
  z: 40,
  yaw: 0,
  pitch: 0,
  sanity: 50,
  stamina: 50,
  dead: false,
});
await waitFor(() => poseOf()?.x === 44, 'the torchless pose to arrive');
check(
  'an absent flashlightOn claim stores false',
  poseOf()?.flashlightOn === false,
  JSON.stringify(poseOf()),
);
// Drift guard (wave 43): session.ts duplicates the pose bounds as literals
// sourced from the level planner. Recompute them from the sources and
// assert the literals still match, so a clamp change upstream fails here
// instead of silently loosening or tightening the bound. Source-parsed
// (the established inspector pattern) rather than importing rooms.ts,
// whose planner+props chain is not needed for four scalar constants.
const driftNum = (src: string, re: RegExp, label: string): number => {
  const m = src.match(re);
  if (!m) throw new Error('drift guard: source pattern not found: ' + label);
  return Number(m[1]);
};
const driftRooms = readFileSync(repoPath('src', 'game', 'level', 'rooms.ts'), 'utf8');
const driftMaps = readFileSync(repoPath('src', 'game', 'data', 'maps.ts'), 'utf8');
const driftConfig = readFileSync(repoPath('src', 'core', 'config.ts'), 'utf8');
const driftSession = readFileSync(repoPath('src', 'game', 'session.ts'), 'utf8');
const driftCell = driftNum(driftRooms, /export const CELL = ([\d.]+);/, 'CELL');
const driftGridW = driftNum(
  driftRooms,
  /gridW = clamp\([^,]+, \d+, (\d+)\)/,
  'gridW max',
);
const driftGridD = driftNum(
  driftRooms,
  /gridD = clamp\([^,]+, \d+, (\d+)\)/,
  'gridD max',
);
const driftFloorH = driftNum(
  driftRooms,
  /export const FLOOR_HEIGHT = ([\d.]+);/,
  'FLOOR_HEIGHT',
);
const driftMaxFloors = Math.max(
  ...[...driftMaps.matchAll(/floors: (\d+),/g)].map((m) => Number(m[1])),
);
const driftJump = driftNum(driftConfig, /jumpSpeed: ([\d.]+),/, 'jumpSpeed');
// 8 m exterior margin and -3/+2 y headroom as documented in session.ts.
const driftBounds = driftSession.match(
  /if \(x < (-?\d+) \|\| x > (-?\d+) \|\| z < (-?\d+) \|\| z > (-?\d+) \|\| y < (-?\d+) \|\| y > (-?\d+)\)/,
);
check(
  'pose bound literals match the level planner sources (drift guard)',
  driftBounds !== null &&
    Number(driftBounds[1]) === -8 &&
    Number(driftBounds[2]) === driftGridW * driftCell + 8 &&
    Number(driftBounds[3]) === -8 &&
    Number(driftBounds[4]) === driftGridD * driftCell + 8 &&
    Number(driftBounds[5]) === -3 &&
    Number(driftBounds[6]) === driftMaxFloors * driftFloorH + 2,
  (driftBounds ? driftBounds[0] : 'bounds line not found') +
    ' vs derived x[-8,' +
    (driftGridW * driftCell + 8) +
    '] z[-8,' +
    (driftGridD * driftCell + 8) +
    '] y[-3,' +
    (driftMaxFloors * driftFloorH + 2) +
    '] (cell ' +
    driftCell +
    ', grid ' +
    driftGridW +
    'x' +
    driftGridD +
    ', floors ' +
    driftMaxFloors +
    ' x ' +
    driftFloorH +
    'm)',
);
// The +2 m y headroom must cover the jump apex (jumpSpeed^2 / 2g, g=9.81
// per objectives/system.ts GRAVITY).
check(
  'the y headroom covers the jump apex',
  (driftJump * driftJump) / (2 * 9.81) <= 2,
  'apex ' +
    ((driftJump * driftJump) / (2 * 9.81)).toFixed(2) +
    ' m at jumpSpeed ' +
    driftJump,
);
// Pose cadence (wave 52): the publish gate is accumulator-based
// on CONFIG.net.inputHz with remainder carry, not per-frame and not a
// hardcoded divisor. publishPose owns the accumulator in pose-publish.ts;
// frame-middle owns only the call order. Source-proximity only: main frame
// loop is not node-driveable from this harness, so cadence itself is not
// exercised. Comments are stripped so only real code satisfies the pin.
const cadenceSrc = readFileSync(repoPath('src', 'game', 'pose-publish.ts'), 'utf8');
const cadenceStart = cadenceSrc.indexOf('export function publishPose');
const cadenceEnd = cadenceSrc.indexOf(
  'export function rescueFallenPlayer',
  cadenceStart,
);
const cadenceBlock = cadenceSrc.slice(cadenceStart, cadenceEnd);
const cadenceCode = cadenceBlock.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
check(
  'pose publish is gated by CONFIG.net.inputHz with remainder carry',
  cadenceStart >= 0 &&
    cadenceEnd > cadenceStart &&
    cadenceCode.includes('poseAccum += dt;') &&
    cadenceCode.includes('const poseStep = 1 / CONFIG.net.inputHz;') &&
    cadenceCode.includes('poseAccum >= poseStep') &&
    cadenceCode.includes('poseAccum -= poseStep;') &&
    !/poseStep\s*=\s*1\s*\/\s*\d/.test(cadenceCode),
  cadenceCode.split('\n').slice(0, 8).join(' | '),
);

// Moving dead claims never confirm: each step re-anchors the claim.
for (let i = 0; i < 10; i++) {
  sendPose({
    x: 10 + i * 2,
    y: 1,
    z: 10,
    yaw: 0,
    pitch: 0,
    sanity: 50,
    stamina: 50,
    dead: true,
  });
  await sleep(70);
}
check(
  'a dead claim from a sender still moving is not believed',
  poseOf()?.dead === false,
  String(poseOf()?.dead),
);

// A stationary dead claim confirms once it has been held for 500 ms.
sendPose({ x: 30, y: 1, z: 10, yaw: 0, pitch: 0, sanity: 0, stamina: 0, dead: true });
await sleep(150);
sendPose({ x: 30, y: 1, z: 10, yaw: 0, pitch: 0, sanity: 0, stamina: 0, dead: true });
await sleep(600);
sendPose({ x: 30, y: 1, z: 10, yaw: 0, pitch: 0, sanity: 0, stamina: 0, dead: true });
await sleep(120);
check(
  'a stationary dead claim is believed after 500 ms',
  poseOf()?.dead === true,
  String(poseOf()?.dead),
);

// Moving again revokes the confirmed claim.
sendPose({ x: 40, y: 1, z: 10, yaw: 0, pitch: 0, sanity: 0, stamina: 0, dead: true });
await sleep(150);
check(
  'a confirmed dead claim is revoked when the sender moves again',
  poseOf()?.dead === false,
  String(poseOf()?.dead),
);

// The input channel is deleted (wave 40): nothing sends it and nothing
// read remoteInputs, so a stray input message is ignored wholesale:
// no storage exists to poison, finite or not.
guest.send('all', {
  t: 'input',
  seq: 1,
  mx: 1,
  mz: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  crouch: false,
} as never);
guest.send('all', {
  t: 'input',
  seq: 2,
  mx: Number.NaN,
  mz: 0,
  yaw: 0,
  pitch: 0,
} as never);
await sleep(150);
check(
  'input messages are ignored (dead channel deleted, no storage)',
  !('remoteInputs' in ownerSession),
  'remoteInputs in ownerSession: ' + ('remoteInputs' in ownerSession),
);
// An act the investigator sent, twice.
const act: NetMessage = {
  t: 'act',
  kind: 'identify',
  payload: { ghostId: 'revenant' },
  id: 'act-1',
};
const actsBeforeDup = acts.length;
guest.send('all', act);
guest.send('all', act);
await waitFor(() => acts.length > actsBeforeDup, 'the act to arrive');
await sleep(80);
check(
  'the same act is applied once',
  acts.length - actsBeforeDup === 1,
  acts.length - actsBeforeDup + ' acts applied',
);

// An act the guest applied locally, echoed back to it by the room: the same
// act id is the same act, so it is not applied a second time.
const guestSend = guest.send.bind(guest);
let lastAct: NetMessage | null = null;
guest.send = (target, msg) => {
  if (msg.t === 'act') lastAct = msg;
  guestSend(target, msg);
};
const actsBeforeEcho = guestActs.length;
guestSession.act('identify', { ghostId: 'revenant' });
const actEchoFrom = relay.connOf('LOBBY', owner.selfId);
if (actEchoFrom && lastAct) {
  relay.forward(actEchoFrom, { kind: 'msg', msg: lastAct });
}
await sleep(80);
check(
  'an act echoed back to its sender is applied once',
  lastAct !== null && guestActs.length === actsBeforeEcho + 1,
  guestActs.length + ' acts applied',
);

/* -------------------------------------------------------------- the crucifix act */

console.log('\nTHE CRUCIFIX ACT');

// The sender half, with the real equipment and wallet: a guest whose kit
// was granted at enterMatch can raise the crucifix (spend succeeds, the
// event carries the raiser), and a second raise with no uses left cannot.
const guestEconomy = createEconomy(250);
guestEconomy.grantKit(TRUCK_KIT);
const guestKit = createEquipmentSystem();
guestKit.setLoadout([...TRUCK_KIT]);
guestKit.equip('crucifix');
const raisedEvents: {
  kind: string;
  pos?: { x: number; y: number; z: number };
  id?: string;
}[] = [];
const guestCtx: EquipmentContext = {
  playerId: guest.selfId,
  position: { x: 5, y: 1, z: 5 },
  forward: { x: 0, y: 0, z: -1 },
  dt: 1 / 30,
  time: 0,
  ghostPos: null,
  ghostDistance: Infinity,
  ghostVisible: false,
  flashlightOn: true,
  signals: new Map(),
  sanity: 100,
  lineOfSight: () => true,
  distanceToProp: () => Infinity,
  nearestProp: () => null,
  random: () => 0.5,
  emit: (event) => {
    raisedEvents.push(event);
  },
  spend: (id) => guestEconomy.spend(id),
  deploySalt: () => true,
  burnSmudge: () => true,
  extinguishCandle: () => undefined,
};
const raiseReading = guestKit.use('crucifix', guestCtx);
check(
  'a guest with the granted truck kit raises the crucifix',
  raiseReading === null &&
    raisedEvents.some((e) => e.kind === 'crucifix') &&
    guestEconomy.usesLeft('crucifix') === 0,
  guestEconomy.usesLeft('crucifix') + ' crucifix uses left',
);
// The crucifix emit itself is unstamped by design (pos only,
// equipment/system.ts useCrucifix): the guest send branch needs the pos,
// and the actor identity is stamped by the transport on delivery.
check(
  'the raised crucifix event carries the raise position',
  raisedEvents.find((e) => e.kind === 'crucifix')?.pos?.x === 5,
  JSON.stringify(raisedEvents.find((e) => e.kind === 'crucifix')?.pos),
);
const refusedReading = guestKit.use('crucifix', guestCtx);
check(
  'a second raise with no uses left is refused without a new event',
  refusedReading?.negative === true &&
    raisedEvents.filter((e) => e.kind === 'crucifix').length === 1,
  String(refusedReading?.negative),
);

// The wire half: the act the guest machine sends on that event reaches the
// host session, from the same id the host knows the guest pose by.
const crucifixActs: { from: string; radius?: number }[] = [];
owner.on('message', ({ from, msg }) => {
  if (msg.t === 'act' && msg.kind === 'crucifix') {
    crucifixActs.push({ from, radius: (msg.payload as { radius?: number })?.radius });
  }
});
guest.send('all', {
  t: 'act',
  kind: 'crucifix',
  payload: { pos: { x: 5, y: 1, z: 5 }, radius: guestKit.protectionRadius },
});
await waitFor(() => crucifixActs.length > 0, 'the crucifix act to reach the host');
check(
  'the crucifix act reaches the host session from the guest',
  crucifixActs.length === 1 && crucifixActs[0].from === guest.selfId,
  crucifixActs.map((a) => a.from).join(','),
);
check(
  'the act sender id is the id the host knows the guest pose by',
  ownerSession.remotePoses()[crucifixActs[0]?.from ?? ''] !== undefined,
  Object.keys(ownerSession.remotePoses()).join(','),
);
check(
  'the host session dispatches the crucifix act to its handler seam',
  acts.includes('crucifix'),
  acts.join(','),
);
/* ---------------------------------------------------------- the trystero rewire */

console.log('\nTHE TRYSTERO REWIRE');

// (a) The room config the transport hands the library: identity must be
// 'none' (ephemeral per-tab), never the persisted 'local' two tabs share.
const cfgHub = new FakeHub();
let capturedConfig: Record<string, unknown> | null = null;
const cfgTransport = await TrysteroTransport.create(
  { baseRoomId: 'cfg-room', host: true },
  {
    joinRoom: (config, roomId) => {
      capturedConfig = config;
      return cfgHub.join(roomId, 'cfg-user');
    },
    roles: () => ({}),
  },
);
check(
  'the trystero room config uses ephemeral per-tab identity (none)',
  capturedConfig?.identity === 'none',
  'identity: ' + String(capturedConfig?.identity),
);
cfgTransport.close();

// (b)+(c) Voice-signal callbacks survive a reconnect exactly once, and
// unsubscribe stops them. The fake hub routes only to live rooms, so a
// stale dispatch on the dead room cannot double-fire by construction.
const voiceHub = new FakeHub();
const voiceHost = await TrysteroTransport.create(
  { baseRoomId: 'voice-room', host: true },
  fakeDeps(voiceHub, 'voice-host'),
);
const voiceGuest = await TrysteroTransport.create(
  { baseRoomId: 'voice-room', host: false, joinRoomId: voiceHost.roomId },
  fakeDeps(voiceHub, 'voice-guest'),
);
const voiceHeard: string[] = [];
const offVoice = voiceHost.onVoiceSignal((peerId, signal) => {
  voiceHeard.push(peerId + ':' + signal.kind);
});
const sendVoice = () =>
  voiceGuest.sendVoiceSignal('all', {
    kind: 'state',
    talking: true,
    muted: false,
  } as never);
sendVoice();
await sleep(100);
check(
  'a voice signal reaches the registered callback',
  voiceHeard.length === 1 && voiceHeard[0] === 'voice-guest:state',
  voiceHeard.join(','),
);
await voiceHost.reconnect();
sendVoice();
await sleep(150);
check(
  'after reconnect the same callback fires exactly once more (no double-subscribe)',
  voiceHeard.length === 2 && voiceHeard[1] === 'voice-guest:state',
  voiceHeard.join(','),
);
offVoice();
sendVoice();
await sleep(150);
check(
  'after unsubscribe a voice signal does not fire',
  voiceHeard.length === 2,
  voiceHeard.join(','),
);

// (d) Reconnect re-opens the value and user-state channels that were open
// before: a pose value from the guest and an authoritative write from the
// reconnected host both flow again without re-registering anything.
const poseHeard: unknown[] = [];
voiceHost.onUserValue('pose', (_id, value) => poseHeard.push(value));
const authHeard: unknown[] = [];
voiceGuest.onAuthoritative('match', (value) => authHeard.push(value));
await voiceHost.reconnect();
voiceGuest.setUserValue('pose', { x: 7, y: 1, z: 7 });
await sleep(150);
check(
  'reconnect restores the user-state subscription (pose flows again)',
  poseHeard.length === 1 && (poseHeard[0] as { x?: number } | undefined)?.x === 7,
  JSON.stringify(poseHeard),
);
voiceHost.setAuthoritative('match', { phase: 'lobby', marker: 'after-reconnect' });

await sleep(150);
check(
  'reconnect restores the value channel (authoritative write flows again)',
  authHeard.some(
    (v) => (v as { marker?: string } | undefined)?.marker === 'after-reconnect',
  ),
  JSON.stringify(authHeard),
);
voiceHost.close();
voiceGuest.close();
/* ---------------------------------------------------------------- the churn */

console.log('\nTHE CHURN');

// Per-peer bookkeeping lifecycle (wave 51): leave deletes the peerIds /
// peers entries, so a targeted send to a departed userId goes nowhere
// (and never to a later joiner); reconnect cycles rebuild the maps to
// the same size and targeted routing keeps working.
const churnHub = new FakeHub();
const churnHost = await TrysteroTransport.create(
  { baseRoomId: 'churn-room', host: true },
  fakeDeps(churnHub, 'churn-host'),
);
const churnGuest = await TrysteroTransport.create(
  { baseRoomId: 'churn-room', host: false, joinRoomId: churnHost.roomId },
  fakeDeps(churnHub, 'churn-guest'),
);
const churnThird = await TrysteroTransport.create(
  { baseRoomId: 'churn-room', host: false, joinRoomId: churnHost.roomId },
  fakeDeps(churnHub, 'churn-third'),
);
const thirdHeard: string[] = [];
churnThird.on('message', ({ msg }) => {
  if (msg.t === 'chat') thirdHeard.push(msg.text);
});
churnGuest.send(churnThird.selfId, {
  t: 'chat',
  id: churnGuest.selfId,
  text: 'before-leave',
});
await sleep(150);
check(
  'a targeted send reaches the named peer before it leaves',
  thirdHeard.length === 1,
  thirdHeard.join(','),
);
const thirdId = churnThird.selfId;
churnThird.close();
await sleep(150);
check(
  'after leave the departed peer is gone from the public peers maps',
  !churnHost.peers.has(thirdId) &&
    !churnGuest.peers.has(thirdId) &&
    churnHost.peers.size === 1 &&
    churnGuest.peers.size === 1,
  'host peers ' +
    [...churnHost.peers.keys()].join(',') +
    ' / guest peers ' +
    [...churnGuest.peers.keys()].join(','),
);
const churnNew = await TrysteroTransport.create(
  { baseRoomId: 'churn-room', host: false, joinRoomId: churnHost.roomId },
  fakeDeps(churnHub, 'churn-new'),
);
const newHeard: string[] = [];
churnNew.on('message', ({ msg }) => {
  if (msg.t === 'chat') newHeard.push(msg.text);
});
await sleep(100);
churnGuest.send(thirdId, { t: 'chat', id: churnGuest.selfId, text: 'after-leave' });
await sleep(150);
check(
  'a targeted send to a departed peer reaches nobody (no stale route)',
  newHeard.length === 0 && churnHost.peers.has(churnNew.selfId),
  newHeard.join(',') +
    ' heard by the new peer; host peers ' +
    [...churnHost.peers.keys()].join(','),
);
const guestHeard: string[] = [];
churnGuest.on('message', ({ msg }) => {
  if (msg.t === 'chat') guestHeard.push(msg.text);
});
for (let i = 0; i < 3; i++) await churnHost.reconnect();
await sleep(150);
check(
  'reconnect cycles keep peer map sizes stable',
  churnHost.peers.size === 2 && churnGuest.peers.size === 2,
  'host ' + churnHost.peers.size + ' / guest ' + churnGuest.peers.size,
);
churnHost.send(churnGuest.selfId, {
  t: 'chat',
  id: churnHost.selfId,
  text: 'after-cycles',
});
await sleep(150);
check(
  'targeted routing still reaches the guest after reconnect cycles',
  guestHeard.includes('after-cycles'),
  guestHeard.join(','),
);
churnHost.close();
churnGuest.close();
churnNew.close();
/* ------------------------------------------------------------ the self-change */

console.log('\nTHE SELF-CHANGE');

// Ephemeral identity re-mint on reconnect (wave 56): the fake deps hand
// out a second user id for the rejoin, so the transport emits
// self-change mid-session. The host side simulates main's peer-leave
// roster cleanup (the raw GameSession alone never deletes roster rows).
const scHub = new FakeHub();
let scUser = 'self-a';
const scDeps: TrysteroDeps = {
  joinRoom: (config, roomId) => scHub.join(roomId, scUser),
  roles: () => ({}),
};
const scHostT = await TrysteroTransport.create(
  { baseRoomId: 'self-room', host: true },
  fakeDeps(scHub, 'self-host'),
);
const scPaid: Array<Record<string, number>> = [];
const scHost = new GameSession(scHostT, {}, { name: 'Host', color: '#ffb454' });
scHostT.on('peer-leave', ({ id }) => {
  delete scHost.match.players[id];
});
const scGuestT = await TrysteroTransport.create(
  { baseRoomId: 'self-room', host: false, joinRoomId: scHostT.roomId },
  scDeps,
);
const scGuest = new GameSession(
  scGuestT,
  { onPayout: (payout) => scPaid.push(payout.shares) },
  { name: 'Guest', color: '#8fa3b8' },
);
await sleep(150);
scGuest.recordEvidence('emf5', 'emf', 5, scGuestT.selfId);
// Broadcast-first (wave 59): the real guest flow sends the reading on the
// wire (main KeyE handler) so the host journal holds it; a purely local
// record is legitimately wiped by the next host state sync.
scGuestT.send('all', { t: 'evidence', id: 'emf5', tool: 'emf', value: 5 });
await sleep(150);
scHost.match.payout = {
  total: 1000,
  shares: { 'self-a': 500 },
  contractId: 'self-contract-1',
};
scHost.publishState();
await waitFor(
  () => scGuest.match.payout?.shares?.['self-a'] === 500,
  'the payout to sync',
);
scUser = 'self-b';
await scGuestT.reconnect();
check(
  'transport self id updated on reconnect',
  scGuestT.selfId === 'self-b',
  scGuestT.selfId,
);
check(
  'own past journal readings are rekeyed to the new id',
  scGuest.journal
    .list()
    .some((e) => e.evidence === 'emf5' && e.playerId === 'self-b') &&
    !scGuest.journal.list().some((e) => e.playerId === 'self-a'),
  scGuest.journal
    .list()
    .map((e) => e.evidence + ':' + e.playerId)
    .join(','),
);
check(
  'an already-synced payout share is rekeyed to the new id',
  scGuest.match.payout?.shares['self-b'] === 500,
  JSON.stringify(scGuest.match.payout?.shares),
);
await sleep(150);
check(
  'roster has exactly one self entry, under the new id',
  scGuest.match.players['self-b'] !== undefined &&
    scGuest.match.players['self-a'] === undefined,
  Object.keys(scGuest.match.players).join(','),
);
scHost.match.payout = {
  total: 700,
  shares: { 'self-a': 777 },
  contractId: 'self-contract-2',
};
scHost.publishState();
await waitFor(
  () => scPaid.some((s) => s['self-b'] === 777),
  'the late payout to reach the guest',
);
check(
  'a late payout keyed by the old id credits the new id',
  scPaid.some((s) => s['self-b'] === 777),
  JSON.stringify(scPaid),
);
scGuest.dispose();
scHost.dispose();
scGuestT.close();
scHostT.close();
/* --------------------------------------------------- the relay self-change */

console.log('\nTHE RELAY SELF-CHANGE');

// Wave 70 parity: the relay transport must announce a re-minted id the way
// Trystero does, or the session migration (wave 56) never runs on relay
// rooms. Driven through the dropped-incarnation path: the relay tells this
// machine its own old place is gone (peer-leave for self), the transport
// rejoins presenting no id, and the relay names it afresh.
const wsScRelay = newRelay('selfchange-room');
const wsScT = new WsTransport({
  url: wsScRelay.url,
  room: 'LOBBY',
  name: 'RelayGuest',
});
const wsScEvents: string[] = [];
wsScT.on('self-change', ({ id }) => wsScEvents.push(id));
const wsSc = new GameSession(wsScT, {}, { name: 'RelayGuest', color: '#8fa3b8' });
await inRoom(wsScT);
const wsScOldId = wsScT.selfId;
wsSc.recordEvidence('emf5', 'emf', 5, wsScOldId);
wsSc.match.payout = {
  total: 900,
  shares: { [wsScOldId]: 400 },
  contractId: 'ws-self-1',
};
const wsScConn = wsScRelay.connOf('LOBBY', wsScOldId);
check(
  'wire: relay holds the guest connection to drop',
  wsScConn !== null,
  String(wsScConn?.id),
);
wsScConn?.socket.deliver({ t: 'peer-leave', id: wsScOldId });
await waitFor(
  () => wsScT.selfId !== wsScOldId && wsScT.selfId !== '',
  'the relay to re-mint the id',
);
await sleep(150);
check(
  'relay re-mint emits self-change exactly once with the new id',
  wsScEvents.length === 1 && wsScEvents[0] === wsScT.selfId,
  wsScEvents.join(',') + ' self=' + wsScT.selfId,
);
check(
  'session migrates journal and payout share on relay self-change',
  wsSc.journal.list().some((e) => e.playerId === wsScT.selfId) &&
    !wsSc.journal.list().some((e) => e.playerId === wsScOldId) &&
    wsSc.match.payout?.shares[wsScT.selfId] === 400 &&
    wsSc.match.payout?.shares[wsScOldId] === undefined,
  wsSc.journal
    .list()
    .map((e) => e.playerId)
    .join(',') +
    ' ' +
    JSON.stringify(wsSc.match.payout?.shares),
);
wsSc.dispose();
wsScT.close();
/* --------------------------------------------------------- the voice queue */

console.log('\nTHE VOICE QUEUE');

// Wave 73: pre-join voice signalling sheds ICE candidates first, never
// offers/answers/state, up to a hard ceiling. A queues 40 signals
// before its joined lands; B records what the flush delivers.
const vqRelay = newRelay('voicequeue-room');
const vqB = new WsTransport({ url: vqRelay.url, room: 'LOBBY', name: 'VQ-B' });
const vqGot: Array<{ from: string; label: string }> = [];
vqB.onVoiceSignal((peerId, signal) => {
  const label =
    signal.kind === 'offer'
      ? 'offer:' + signal.sdp.sdp
      : signal.kind === 'ice'
        ? 'ice:' + String(signal.candidate.candidate)
        : signal.kind;
  vqGot.push({ from: peerId, label });
});
await inRoom(vqB);
const vqA = new WsTransport({ url: vqRelay.url, room: 'LOBBY', name: 'VQ-A' });
// Synchronous pushes land before A's socket opens, so all 40 queue.
const vqPushed: string[] = [];
for (let i = 0; i < 40; i++) {
  if (i % 4 === 0) {
    vqA.sendVoiceSignal('all', {
      kind: 'offer',
      sdp: { type: 'offer', sdp: 'offer-' + i / 4 },
    });
    vqPushed.push('offer:offer-' + i / 4);
  } else {
    vqA.sendVoiceSignal('all', {
      kind: 'ice',
      candidate: { candidate: 'ice-' + i },
    });
    vqPushed.push('ice:ice-' + i);
  }
}
await inRoom(vqA);
await sleep(200);
const vqFromA = vqGot.filter((g) => g.from === vqA.selfId).map((g) => g.label);
const vqOffers = vqFromA.filter((l) => l.startsWith('offer:'));
const vqIce = vqFromA.filter((l) => l.startsWith('ice:'));
check(
  'pre-join flush keeps every offer (ICE shed first)',
  vqOffers.length === 10 && vqIce.length === 22 && vqFromA.length === 32,
  'offers=' + vqOffers.length + ' ice=' + vqIce.length + ' total=' + vqFromA.length,
);
let vqShed = 8;
const vqExpected = vqPushed.filter((l) => {
  if (l.startsWith('ice:') && vqShed > 0) {
    vqShed--;
    return false;
  }
  return true;
});
check(
  'survivors flush in original order minus the shed ICE',
  JSON.stringify(vqFromA) === JSON.stringify(vqExpected),
  vqFromA.join(' ') + ' ||| ' + vqExpected.join(' '),
);
// All-non-ICE overflow grows to the hard ceiling, then sheds oldest.
const vqC = new WsTransport({ url: vqRelay.url, room: 'LOBBY', name: 'VQ-C' });
for (let i = 0; i < 300; i++) {
  vqC.sendVoiceSignal('all', {
    kind: 'offer',
    sdp: { type: 'offer', sdp: 'big-' + i },
  });
}
await inRoom(vqC);
await sleep(300);
const vqFromC = vqGot.filter((g) => g.from === vqC.selfId).map((g) => g.label);
check(
  'an all-non-ICE queue grows to the 256 hard ceiling, oldest shed',
  vqFromC.length === 256 && vqFromC[0] === 'offer:big-44',
  'count=' + vqFromC.length + ' first=' + vqFromC[0],
);
vqC.close();
vqA.close();
vqB.close();
/* -------------------------------------------------------------- the prop sync */

console.log('\nTHE PROP SYNC');

// Late-join prop fidelity (wave 66): props/flights ride the published
// state deep-copied, capped at the session bound.
const psHub = new FakeHub();
const psHostT = await TrysteroTransport.create(
  { baseRoomId: 'prop-room', host: true },
  fakeDeps(psHub, 'prop-host'),
);
const psGuestT = await TrysteroTransport.create(
  { baseRoomId: 'prop-room', host: false, joinRoomId: psHostT.roomId },
  fakeDeps(psHub, 'prop-guest'),
);
const psHost = new GameSession(psHostT, {}, { name: 'Host', color: '#ffb454' });
const psGuest = new GameSession(psGuestT, {}, { name: 'Guest', color: '#8fa3b8' });
await sleep(150);
psHost.match.props = { ball: { pos: { x: 1, y: 2, z: 3 }, rot: { x: 0, y: 0, z: 0 } } };
psHost.match.flights = [
  {
    id: 'ball',
    from: { x: 0, y: 0, z: 0 },
    to: { x: 9, y: 0, z: 0 },
    t: 0.5,
    duration: 1,
    arc: 1,
  },
];
psHost.publishState();
await waitFor(() => psGuest.match.props?.['ball']?.pos.x === 1, 'the props to sync');
check(
  'props and flights land on the guest session from published state',
  psGuest.match.props?.['ball']?.pos.y === 2 &&
    psGuest.match.flights?.[0]?.id === 'ball' &&
    psGuest.match.flights?.[0]?.to.x === 9,
  JSON.stringify(psGuest.match.props) + ' ' + JSON.stringify(psGuest.match.flights),
);
if (psGuest.match.props?.['ball']) psGuest.match.props['ball'].pos.x = 999;
if (psGuest.match.flights?.[0]) psGuest.match.flights[0].to.x = 999;
check(
  'guest prop/flight copies are deep (host objects unaffected)',
  psHost.match.props['ball']?.pos.x === 1 && psHost.match.flights?.[0]?.to.x === 9,
  JSON.stringify(psHost.match.props) + ' ' + JSON.stringify(psHost.match.flights),
);
psHost.match.flights = Array.from({ length: 100 }, (_, i) => ({
  id: 'f' + i,
  from: { x: 0, y: 0, z: 0 },
  to: { x: 1, y: 0, z: 0 },
  t: 0,
  duration: 1,
  arc: 0,
}));
psHost.match.props = Object.fromEntries(
  Array.from({ length: 300 }, (_, i) => [
    'p' + i,
    { pos: { x: i, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } },
  ]),
);
psHost.publishState();
await sleep(200);
check(
  'oversized flights/props lists are capped at the session bound',
  (psGuest.match.flights?.length ?? 999) <= 64 &&
    Object.keys(psGuest.match.props ?? {}).length <= 256,
  'flights ' +
    psGuest.match.flights?.length +
    ' props ' +
    Object.keys(psGuest.match.props ?? {}).length,
);
// Doors (wave 69): published door states land deep-copied on the guest;
// an oversized list caps at the session bound.
psHost.match.doors = [
  { id: 'door-a', open: true },
  { id: 'door-b', open: false },
];
psHost.publishState();
await waitFor(() => psGuest.match.doors?.length === 2, 'the door states to sync');
check(
  'door states land on the guest session from published state',
  psGuest.match.doors?.[0]?.id === 'door-a' &&
    psGuest.match.doors?.[0]?.open === true &&
    psGuest.match.doors?.[1]?.open === false,
  JSON.stringify(psGuest.match.doors),
);
if (psGuest.match.doors?.[0]) psGuest.match.doors[0].open = false;
check(
  'guest door copies are deep (host objects unaffected)',
  psHost.match.doors[0]?.open === true,
  JSON.stringify(psHost.match.doors),
);
psHost.match.doors = Array.from({ length: 300 }, (_, i) => ({
  id: 'd' + i,
  open: true,
}));
psHost.publishState();
await sleep(200);
check(
  'an oversized door list is capped at the session bound (<=256)',
  (psGuest.match.doors?.length ?? 999) <= 256,
  'doors ' + psGuest.match.doors?.length,
);
psGuest.dispose();
psHost.dispose();
psGuestT.close();
psHostT.close();
/* ---------------------------------------------------------- the avatar wiring */

console.log('\\nTHE AVATAR WIRING');

// Source pin (wave 68): pose/snapshot application sits in the extracted
// seams and is not node-driveable from here, so assert the wiring sites
// textually: the snapshot handler applies identity + dead, and the per-frame
// pose loop applies crouch/dead/pitch/flashlight.
const avatarSrc = readFileSync(repoPath('src', 'game', 'remote-avatars.ts'), 'utf8');
const avatarSnapSrc = readFileSync(repoPath('src', 'game', 'session-host.ts'), 'utf8');
const avatarSnapAt = avatarSnapSrc.indexOf('onSnapshot:');
const avatarSnapBlock =
  avatarSnapAt >= 0 ? avatarSnapSrc.slice(avatarSnapAt, avatarSnapAt + 2200) : '';
check(
  'snapshot handler applies avatar identity and dead state (source pin)',
  avatarSnapBlock.includes('setIdentity(') && avatarSnapBlock.includes('setDead('),
  avatarSnapBlock.split('\\n').slice(0, 24).join(' | '),
);
const avatarPoseBlock = avatarSrc.slice(
  avatarSrc.indexOf('function updateRemoteAvatars'),
);
check(
  'updateRemoteAvatars applies crouch/dead/pitch/flashlight (source pin)',
  avatarPoseBlock.includes('setCrouch(') &&
    avatarPoseBlock.includes('setDead(') &&
    avatarPoseBlock.includes('setPitch(') &&
    avatarPoseBlock.includes('setFlashlight('),
  avatarPoseBlock.split('\\n').slice(0, 14).join(' | '),
);

/* ----------------------------------------------------------- the stolen contract */

console.log('\nTHE STOLEN CONTRACT');

check(
  'the owner owns the room',
  owner.isHost && owner.ownerId === owner.selfId,
  String(owner.ownerId),
);

// A peer that answers a peer's write must not be able to take the contract
// away from the owner. The forged envelope is put on the wire by hand.
const guestConn = relay.connOf('LOBBY', guest.selfId);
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

// A payout is the owner's word: a peer that forges one is not paid.
const ownerPayoutsBefore = ownerPayouts.length;
guest.send(owner.selfId, {
  t: 'payout',
  payout: {
    total: 1000,
    shares: { [owner.selfId]: 1000 },
    contractId: 'mansion:forged:1',
  },
});
await sleep(80);
check(
  'a payout forged by a peer is refused',
  ownerPayouts.length === ownerPayoutsBefore,
  ownerPayouts.length - ownerPayoutsBefore + ' forged payouts paid',
);

// A chat line is attributed to the machine that sent it, not to the id the
// message claims: the owner cannot speak as the guest.
owner.send('all', { t: 'chat', id: guest.selfId, text: 'borrowed name' });
await waitFor(
  () => chatsFrom.some((c) => c.text === 'borrowed name'),
  'the chat line with a claimed id to arrive',
);
const spoofedChat = chatsFrom.find((c) => c.text === 'borrowed name');
check(
  'a chat line is attributed to the machine that sent it',
  spoofedChat?.id === owner.selfId,
  'the receiver says ' + String(spoofedChat?.id),
);

/* ------------------------------------------------------------------- the rejoin */

console.log('\nTHE REJOIN');

const guestId = guest.selfId;
const guestConnForBreak = relay.connOf('LOBBY', guestId);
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
  !guestSession.match.ghostId &&
    guestSession.match.phase === 'in_game' &&
    guestSession.match.objective?.kind === 'bone' &&
    guestSession.match.journal.length >= 1,
  'no ghost id, the objective and ' + guestSession.match.journal.length + ' readings',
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
const ownerConn = relay.connOf('LOBBY', owner.selfId);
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
let handThirdFrames = 0;
const handThirdSession = new GameSession(
  handThird,
  {
    onSnapshot: () => {
      handThirdFrames += 1;
    },
  },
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
    handSecondSession.match.phase === 'in_game' &&
    handThirdSession.match.phase === 'in_game' &&
    handThirdSession.match.objective?.kind === 'bone',
  'the peer room to be told the contract',
);

check(
  'a late joiner is told the whole contract in a peer room',
  !handThirdSession.match.ghostId &&
    handThirdSession.match.objective?.kind === 'bone' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'no ghost id, the objective, ' +
    handThirdSession.match.journal.length +
    ' reading and the phase ' +
    handThirdSession.match.phase,
);

// The third peer hears the owner's world while the owner is still here, so
// the handover is measured on a stream that was moving before it.
for (let i = 0; i < 3; i++) handOwnerSession.publishSnapshot([], null);
await waitFor(
  () => handThirdFrames >= 3,
  'the third peer to receive the frames before the handover',
);
const framesBeforeHandover = handThirdFrames;

// The machine that owns the room walks away: its connection dies and the
// room does not hear about it, the way a laptop that sleeps looks.
const handOwnerId = handOwner.selfId;
const handOwnerRoom = handHub.byUser(handOwnerId);
if (handOwnerRoom) handHub.remove(handOwnerRoom);

await waitFor(() => handSecond.isHost, 'the peer room to change hands');
handSecondSession.publishSnapshot([], null);
await waitFor(
  () => handThirdFrames > framesBeforeHandover,
  'the new owner frame to reach the room after the handover',
);
check(
  'the world frames carry on after the handover',
  handThirdFrames > framesBeforeHandover,
  framesBeforeHandover + ' before, ' + handThirdFrames + ' after',
);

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
    handSecondSession.match.phase === 'in_game' &&
    handThirdSession.match.phase === 'in_game' &&
    handThirdSession.match.objective?.kind === 'bone',
  'the contract to carry on',
);

check(
  'the contract carries on with the new owner',
  !handSecondSession.match.ghostId &&
    handSecondSession.match.objective?.kind === 'bone' &&
    handSecondSession.match.journal.length === 1 &&
    handSecondSession.match.phase === 'in_game',
  'no ghost id, the objective, ' +
    handSecondSession.match.journal.length +
    ' reading and the phase ' +
    handSecondSession.match.phase,
);
check(
  'the room keeps the contract after the handover',
  !handThirdSession.match.ghostId &&
    handThirdSession.match.objective?.kind === 'bone' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'no ghost id, the objective, ' +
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
  handThirdSession.match.objective?.kind === 'urn' &&
    !handThirdSession.match.ghostId &&
    handOwnerSession.match.ghostId === 'revenant',
  'the contract still holds the urn and names no ghost to the room',
);

// A peer that does not own the room cannot write it either.
handThird.setAuthoritative('match', {
  phase: 'in_game',
  ghostId: 'poltergeist',
});
await sleep(80);
check(
  'a peer that does not own the room cannot write the contract',
  handThirdSession.match.objective?.kind === 'urn' &&
    !handThirdSession.match.ghostId &&
    handOwnerSession.match.ghostId === 'revenant',
  'the contract still holds the urn and names no ghost to the room',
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
  handThirdSession.match.objective?.kind === 'urn' &&
    !handThirdSession.match.ghostId &&
    handOwnerSession.match.ghostId === 'revenant',
  'the contract still holds the urn and names no ghost to the room',
);

/* ------------------------------------------------------- the relay's handover */

console.log('\nTHE RELAY HANDOVER');

const handRelay = newRelay('handover-room');
const relayHandOwner = new WsTransport({
  url: handRelay.url,
  room: 'LOBBY',
  name: 'Owner',
});
await inRoom(relayHandOwner);
const relayHandSecond = new WsTransport({
  url: handRelay.url,
  room: 'LOBBY',
  name: 'Second',
});
await inRoom(relayHandSecond);
const relayHandThird = new WsTransport({
  url: handRelay.url,
  room: 'LOBBY',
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
  () => relayHandThirdSession.match.phase === 'in_game',
  'the relay room to be told the contract',
);

relayHandOwner.close();
await waitFor(() => relayHandSecond.isHost, 'the relay room to change hands');
await waitFor(
  () =>
    relayHandSecondSession.match.phase === 'in_game' &&
    relayHandThirdSession.match.phase === 'in_game' &&
    relayHandThirdSession.match.objective?.kind === 'bone',
  'the relay contract to carry on',
);

check(
  'the relay room hands the contract to the next peer in the order',
  relayHandSecond.isHost &&
    !relayHandThird.isHost &&
    !relayHandSecondSession.match.ghostId &&
    relayHandSecondSession.match.objective?.kind === 'bone' &&
    relayHandSecondSession.match.journal.length === 1 &&
    relayHandSecondSession.match.phase === 'in_game',
  'no ghost id, the objective, ' +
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
  () => handThirdSession.match.objective?.kind === 'urn',
  'the peer room to answer the rejoin',
);

check(
  'the machine that came back is the same player',
  handThird.selfId === handThirdId,
  handThird.selfId,
);
check(
  'the machine that came back is told the contract again',
  !handThirdSession.match.ghostId &&
    handThirdSession.match.objective?.kind === 'urn' &&
    handThirdSession.match.journal.length === 1 &&
    handThirdSession.match.phase === 'in_game',
  'no ghost id, the objective, ' +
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
  const staleConn = staleRelay.connOf('LOBBY', wandererId);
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
    room: 'LOBBY',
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
    room: 'LOBBY',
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

  // A place the relay itself refuses: the room is full, and the relay says so
  // in its own words before it ends the socket. The machine is not retried.
  const refuseRelay = newRelay('refuse-room');
  refuseRelay.maxPeers = 1;
  const seatHeld = new WsTransport({ url: refuseRelay.url, room: 'lobby' });
  await inRoom(seatHeld);
  const refusal: { state: string; detail?: string }[] = [];
  const turnedAway = new WsTransport({ url: refuseRelay.url, room: 'lobby' });
  turnedAway.on('status', (s) => refusal.push(s));
  await waitFor(() => refusal.length > 0, 'the relay to refuse the place');
  await sleep(80);
  check(
    'a relay that refuses the place says why, in its own words',
    refusal.length === 1 &&
      refusal[0]?.state === 'failed' &&
      refusal[0]?.detail === 'the room is full',
    refusal.map((s) => s.state + ': ' + (s.detail ?? '')).join(' | ') || 'nothing',
  );
  check(
    'a refusal is not also reported as a dropped connection',
    !refusal.some((s) => s.state === 'closed'),
    refusal.map((s) => s.state).join(', ') || 'nothing',
  );
  check(
    'the machine that was refused never took a place in the room',
    (refuseRelay.rooms.get('LOBBY') ?? []).length === 1 && seatHeld.peers.size === 0,
    (refuseRelay.rooms.get('LOBBY') ?? []).length + ' places held',
  );
  const socketsBefore = FakeSocket.opened.filter((u) => u === refuseRelay.url).length;
  let refusedReconnect = '';
  try {
    await turnedAway.reconnect();
  } catch (err) {
    refusedReconnect = (err as Error).message;
  }
  await sleep(80);
  check(
    'a machine that was refused is not put back on the wire',
    refusedReconnect.length > 0 &&
      FakeSocket.opened.filter((u) => u === refuseRelay.url).length === socketsBefore,
    refusedReconnect +
      ', ' +
      FakeSocket.opened.filter((u) => u === refuseRelay.url).length +
      ' sockets opened',
  );
  seatHeld.close();
  turnedAway.close();
}

/* ------------------------------------------------------ the chat in a peer room */

console.log('\nTHE CHAT IN A PEER ROOM');

{
  const chatHub = new FakeHub();
  const chatOwner = await TrysteroTransport.create(
    { baseRoomId: 'chat', host: true },
    fakeDeps(chatHub, 'chat-1'),
  );
  const chatMiddle = await TrysteroTransport.create(
    { baseRoomId: 'chat', host: false, joinRoomId: chatOwner.roomId },
    fakeDeps(chatHub, 'chat-2'),
  );
  const chatLast = await TrysteroTransport.create(
    { baseRoomId: 'chat', host: false, joinRoomId: chatOwner.roomId },
    fakeDeps(chatHub, 'chat-3'),
  );

  interface Heard {
    from: string;
    text: string;
  }
  const heard = new Map<string, Heard[]>([
    ['chat-1', []],
    ['chat-2', []],
    ['chat-3', []],
  ]);
  const listen = (userId: string, t: TrysteroTransport): void => {
    t.on('message', ({ from, msg }) => {
      if (msg.t === 'chat') heard.get(userId)?.push({ from, text: msg.text });
    });
  };
  listen('chat-1', chatOwner);
  listen('chat-2', chatMiddle);
  listen('chat-3', chatLast);

  const at = (userId: string): Heard[] => heard.get(userId) ?? [];

  chatMiddle.send('all', {
    t: 'chat',
    id: chatMiddle.selfId,
    text: 'is anybody there',
  });
  await waitFor(
    () => at('chat-1').length > 0 && at('chat-3').length > 0,
    'the chat line to arrive',
  );
  check(
    'a chat line reaches every other peer in a peer room',
    at('chat-1').length === 1 && at('chat-3').length === 1,
    at('chat-1').length + ' and ' + at('chat-3').length + ' lines',
  );
  check(
    'the sender of a chat line is named by its user id',
    at('chat-1')[0]?.from === 'chat-2' && at('chat-3')[0]?.from === 'chat-2',
    String(at('chat-1')[0]?.from),
  );
  check(
    'a chat line is not handed back to the machine that sent it',
    at('chat-2').length === 0,
    at('chat-2').length + ' lines came back',
  );

  chatLast.send('chat-2', { t: 'chat', id: chatLast.selfId, text: 'a word for you' });
  await sleep(80);
  check(
    'a chat line that names one peer reaches only that peer',
    at('chat-2').length === 1 &&
      at('chat-2')[0]?.text === 'a word for you' &&
      at('chat-1').every((h) => h.text !== 'a word for you'),
    at('chat-2').length + ' lines reached the peer it named',
  );
  check(
    'the sender of a chat line that names one peer is named by its user id',
    at('chat-2')[0]?.from === 'chat-3',
    String(at('chat-2')[0]?.from),
  );

  // A machine that only listened never answered: hearing a chat line must not
  // put anything on the wire.
  const fromTheListener = chatHub.sent.filter((s) => s.from === 'chat-1');
  check(
    'a peer that only listened sent nothing',
    fromTheListener.length === 0,
    fromTheListener.map((s) => s.key).join(', ') || 'nothing',
  );

  chatOwner.close();
  chatMiddle.close();
  chatLast.close();
}

/* ------------------------------------------------ the order after the badge */

console.log('\nTHE CONSENSUS ORDER');

{
  // The same room seen by machines whose local peer lists hold the guests in
  // opposite orders. When the badge machine leaves, every machine must name
  // the same next owner: the first remaining peer id in sorted order.
  const build = async (firstGuest: string, secondGuest: string) => {
    const hub = new FakeHub();
    const host = await TrysteroTransport.create(
      { baseRoomId: 'order', host: true },
      fakeDeps(hub, 'm-host'),
    );
    const first = await TrysteroTransport.create(
      { baseRoomId: 'order', host: false, joinRoomId: host.roomId },
      fakeDeps(hub, firstGuest),
    );
    const second = await TrysteroTransport.create(
      { baseRoomId: 'order', host: false, joinRoomId: host.roomId },
      fakeDeps(hub, secondGuest),
    );
    return { host, first, second };
  };

  const one = await build('z-guest', 'a-guest');
  const two = await build('a-guest', 'z-guest');

  check(
    'the badge machine owns the room while it is present',
    [one.host, one.first, one.second, two.host, two.first, two.second].every(
      (t) => t.ownerId === 'm-host' && t.isHost === (t === one.host || t === two.host),
    ),
    [one.first.ownerId, two.first.ownerId].map(String).join(', '),
  );

  one.host.close();
  two.host.close();
  await waitFor(
    () =>
      [one.first, one.second, two.first, two.second].every(
        (t) => t.ownerId !== 'm-host',
      ),
    'the rooms to change hands after the badge left',
  );

  const survivors = [one.first, one.second, two.first, two.second];
  check(
    'the guests converge on the same owner after the badge leaves',
    survivors.every((t) => t.ownerId === 'a-guest') &&
      survivors.filter((t) => t.isHost).length === 2,
    survivors.map((t) => String(t.ownerId)).join(', '),
  );

  for (const t of survivors) t.close();
}

/* --------------------------------------------------------------- the despawn */

console.log('\nTHE DESPAWN');

{
  // The owner sees the ghost leave and says so on the next frame. The guest
  // must stop drawing it then and keep it gone: a ghost left on the screen
  // after the owner despawned it is a ghost the guest cannot smudge.
  const despawnHub = new FakeHub();
  const despawnOwner = await TrysteroTransport.create(
    { baseRoomId: 'despawn', host: true },
    fakeDeps(despawnHub, 'despawn-1'),
  );
  const despawnGuest = await TrysteroTransport.create(
    { baseRoomId: 'despawn', host: false, joinRoomId: despawnOwner.roomId },
    fakeDeps(despawnHub, 'despawn-2'),
  );
  const despawnOwnerSession = new GameSession(
    despawnOwner,
    {},
    { name: 'Owner', color: '#ffb454' },
  );
  const drawn: (GhostSnapshot | null)[] = [];
  const despawnGuestSession = new GameSession(
    despawnGuest,
    {
      onSnapshot: (_players, ghost) => {
        drawn.push(ghost);
      },
    },
    { name: 'Guest', color: '#8fa3b8' },
  );

  const revenant: GhostSnapshot = {
    id: 'revenant',
    mode: 'roam',
    pos: { x: 1, y: 0, z: 2 },
    yaw: 0,
    visible: true,
    activity: 0.5,
    targetId: null,
  };

  despawnOwnerSession.publishSnapshot([], revenant);
  const firstSighting = await waitFor(
    () => drawn.some((g) => g?.visible === true),
    'the ghost to be drawn on the guest',
  );
  check(
    'a ghost the owner publishes is drawn on the guest',
    firstSighting,
    drawn.length + ' frames drawn',
  );

  // The ghost is despawned: the owner publishes the frame without it.
  despawnOwnerSession.publishSnapshot([], null);
  const sawNull = await waitFor(
    () => drawn.some((g) => g === null),
    'the guest to stop drawing the ghost',
  );
  const firstNull = drawn.indexOf(null);
  check(
    'a despawned ghost is not drawn on the guest',
    sawNull && firstNull !== -1,
    drawn.length + ' frames drawn',
  );

  // And it stays gone: the interpolator holds the last place a ghost was seen
  // while the frames it is drawing run behind the owner, so the despawn must
  // not be undone by that hold on a later frame.
  const nullAt = firstNull;
  await sleep(300);
  const afterNull = nullAt >= 0 ? drawn.slice(nullAt) : [];
  check(
    'a despawned ghost stays gone',
    afterNull.length > 1 && afterNull.every((g) => g === null),
    afterNull.length +
      ' frames after the despawn, ' +
      afterNull.filter((g) => g !== null).length +
      ' with a ghost',
  );

  // The ghost comes back: the owner's next frame with a ghost is drawn again.
  despawnOwnerSession.publishSnapshot([], revenant);
  const drawnAgain = await waitFor(
    () => drawn[drawn.length - 1]?.visible === true,
    'the ghost to be drawn again',
  );
  check(
    'a ghost that comes back is drawn again',
    drawnAgain,
    String(drawn[drawn.length - 1]?.visible),
  );

  despawnGuestSession.dispose();
  despawnOwnerSession.dispose();
  despawnGuest.close();
  despawnOwner.close();
}

/* ------------------------------------------------------- the ghost on the wire */

console.log('\nTHE GHOST ON THE WIRE');

{
  const ghostHub = new FakeHub();
  const ghostHost = await TrysteroTransport.create(
    { baseRoomId: 'ghost-wire', host: true },
    fakeDeps(ghostHub, 'ghost-host'),
  );
  const published: unknown[] = [];
  const sendAuthoritative = ghostHost.setAuthoritative.bind(ghostHost);
  ghostHost.setAuthoritative = (key, value) => {
    if (key === 'snapshot') published.push(value);
    sendAuthoritative(key, value);
  };
  const hostLocal: WorldEvent[] = [];
  const ghostSession = new GameSession(
    ghostHost,
    { onEvent: (event) => hostLocal.push(event) },
    { name: 'Host', color: '#ffb454' },
  );

  const plainEvent: WorldEvent = {
    kind: 'door',
    pos: { x: 0, y: 0, z: 0 },
    data: { open: true },
  };
  const writingEvent: WorldEvent = {
    kind: 'ghostEvent',
    pos: { x: 1, y: 0, z: 2 },
    data: { type: 'writing', ghost: 'myling' },
  };
  const mimicEvent: WorldEvent = {
    kind: 'ghostEvent',
    pos: { x: 1, y: 0, z: 2 },
    data: { type: 'mimic', ghost: 'the_mimic', copies: 'yokai' },
  };
  const stepEvent: WorldEvent = {
    kind: 'footstep',
    pos: { x: 1, y: 0, z: 2 },
    data: { ghost: 'myling', surface: 'wood', sound: 'ghost_footstep' },
  };
  ghostSession.emit(plainEvent);
  ghostSession.emit(writingEvent);
  ghostSession.emit(mimicEvent);
  ghostSession.emit(stepEvent);
  ghostSession.publishSnapshot([], null);

  const snapshot = published[0] as { events?: WorldEvent[] } | undefined;
  const wireEvents = snapshot?.events ?? [];
  const wireText = JSON.stringify(wireEvents);
  const hasValue = (value: unknown, needle: string): boolean => {
    if (typeof value === 'string') return value === needle;
    if (Array.isArray(value)) return value.some((v) => hasValue(v, needle));
    if (value && typeof value === 'object') {
      return Object.values(value).some((v) => hasValue(v, needle));
    }
    return false;
  };

  check(
    'the host still receives its own ghost event with the ghost id',
    hostLocal[1]?.data?.ghost === 'myling' &&
      hostLocal[2]?.data?.copies === 'yokai' &&
      writingEvent.data?.ghost === 'myling',
    wireText,
  );
  check(
    'the published world events name neither the ghost nor the copied ghost',
    published.length === 1 &&
      !wireText.includes('"ghost":') &&
      !wireText.includes('"copies":') &&
      !hasValue(wireEvents, 'myling') &&
      !hasValue(wireEvents, 'yokai'),
    wireText,
  );
  check(
    'a published ghost event carries the resolved voice and range, not the id',
    wireEvents[1]?.data?.voice === 'voice-f5goc3-idle' &&
      wireEvents[1]?.data?.voiceRange === 12 &&
      wireEvents[1]?.data?.ghost === undefined,
    JSON.stringify(wireEvents[1]),
  );
  check(
    'a published mimic event drops copies and names its own voice',
    wireEvents[2]?.data?.copies === undefined &&
      wireEvents[2]?.data?.ghost === undefined &&
      wireEvents[2]?.data?.voice === 'voice-1u4e6ka-event',
    JSON.stringify(wireEvents[2]),
  );
  check(
    'a published footstep keeps its sound and carries the ghost range',
    wireEvents[3]?.data?.sound === 'ghost_footstep' &&
      wireEvents[3]?.data?.voiceRange === 12 &&
      wireEvents[3]?.data?.ghost === undefined,
    JSON.stringify(wireEvents[3]),
  );
  check(
    'a non-ghost event passes through the publish boundary untouched',
    wireEvents[0] === plainEvent,
    JSON.stringify(wireEvents[0]),
  );
  const snapshotText = JSON.stringify(published[0]);
  const leakedRosterIds = GHOST_ROSTER.map((ghost) => ghost.id).filter((id) =>
    snapshotText.includes(id),
  );
  check(
    'the serialized snapshot and events contain no roster id substring',
    published.length === 1 && leakedRosterIds.length === 0,
    leakedRosterIds.length
      ? leakedRosterIds.join(', ')
      : 'none of the ' + GHOST_ROSTER.length + ' ids appear',
  );

  ghostSession.dispose();
  ghostHost.close();
}

/* ----------------------------------------------------------------- the lobby */

console.log('\nTHE LOBBY');

/**
 * A machine in a room, the way the game puts it together.
 *
 * The transport, the session, and the roster the owner keeps: this is the
 * wiring main.ts does, and the lobby is drawn from the roster, so a room
 * that cannot see its own investigators is a room whose lobby stays empty.
 */
async function openLobby(
  transport: Transport,
  name: string,
  color: string,
): Promise<{ session: GameSession; roster: () => string[] }> {
  const session = new GameSession(transport, {}, { name, color });
  // main.ts: the machine that owns the room is an investigator too, and it
  // registers itself in the room straight away.
  if (transport.isHost) {
    session.match.players[transport.selfId] = {
      id: transport.selfId,
      name,
      color,
      isHost: true,
      isBot: false,
      ready: true,
    };
    session.publishState();
  }
  // main.ts: a peer that joins the room is put in the roster, and the room
  // is told who it is.
  transport.on('peer-join', ({ id }) => {
    transport.send(id, { t: 'hello', name, color });
    if (!transport.isHost) return;
    session.match.players[id] = {
      id,
      name: 'Investigator',
      color: '#8fa3b8',
      isHost: false,
      isBot: false,
      ready: false,
    };
    session.publishState();
  });
  return { session, roster: () => Object.keys(session.match.players) };
}

{
  const relay = newRelay('lobby-room');
  const host = new WsTransport({ url: relay.url, room: 'K7QX4M', name: 'Host' });
  await inRoom(host);
  const hostLobby = await openLobby(host, 'Host', '#ffb454');

  const guest = new WsTransport({ url: relay.url, room: 'K7QX4M', name: 'Guest' });
  await inRoom(guest);
  const guestLobby = await openLobby(guest, 'Guest', '#8fa3b8');

  const hostSees = await waitFor(
    () => hostLobby.roster().length === 2,
    'the host to see the guest',
  );
  const guestSees = await waitFor(
    () => guestLobby.roster().length === 2,
    'the guest to see the host',
  );
  check(
    'a peer that joins appears in the room roster',
    hostSees,
    hostLobby.roster().join(','),
  );
  check(
    'the guest sees the host in the room roster',
    guestSees,
    guestLobby.roster().join(','),
  );
  check(
    'the room has one owner and one guest',
    host.isHost && !guest.isHost && host.ownerId === guest.ownerId,
    String(host.ownerId),
  );
  hostLobby.session.dispose();
  guestLobby.session.dispose();
  host.close();
  guest.close();
}

{
  // The same room over the peer-to-peer transport: a player on that path
  // must not be left out of the lobby the relay path fills.
  const hub = new FakeHub();
  const host = await TrysteroTransport.create(
    { baseRoomId: 'K7QX4M', host: true },
    fakeDeps(hub, 'lobby-host'),
  );
  const hostLobby = await openLobby(host, 'Host', '#ffb454');
  const guest = await TrysteroTransport.create(
    { baseRoomId: 'K7QX4M', host: false, joinRoomId: host.roomId },
    fakeDeps(hub, 'lobby-guest'),
  );
  const guestLobby = await openLobby(guest, 'Guest', '#8fa3b8');

  const hostSees = await waitFor(
    () => hostLobby.roster().length === 2,
    'the peer-to-peer host to see the guest',
  );
  const guestSees = await waitFor(
    () => guestLobby.roster().length === 2,
    'the peer-to-peer guest to see the host',
  );
  check(
    'a peer that joins appears in the peer-to-peer roster',
    hostSees,
    hostLobby.roster().join(','),
  );
  check(
    'the peer-to-peer guest sees the host in the roster',
    guestSees,
    guestLobby.roster().join(','),
  );
  hostLobby.session.dispose();
  guestLobby.session.dispose();
  host.close();
  guest.close();
}

/* -------------------------------------------------------------- the room code */

console.log('\nTHE ROOM CODE');

{
  // A player who types the code in lower case is naming the same room: the
  // relay treats room ids as they are written, so the code is made to read
  // the way the room itself names it.
  const relay = newRelay('case-room');
  const host = new WsTransport({ url: relay.url, room: 'K7QX4M', name: 'Host' });
  await inRoom(host);
  const hostLobby = await openLobby(host, 'Host', '#ffb454');

  const guest = new WsTransport({ url: relay.url, room: 'k7qx4m', name: 'Guest' });
  await inRoom(guest);
  const guestLobby = await openLobby(guest, 'Guest', '#8fa3b8');

  const sameRoom = await waitFor(
    () => hostLobby.roster().length === 2 && guestLobby.roster().length === 2,
    'the lower-case code to name the same room',
  );
  check(
    'a code in lower case names the same room',
    sameRoom,
    hostLobby.roster().join(','),
  );
  check(
    'the room is named in one case',
    guest.roomId === 'K7QX4M' && host.roomId === 'K7QX4M',
    guest.roomId + ' and ' + host.roomId,
  );
  hostLobby.session.dispose();
  guestLobby.session.dispose();
  host.close();
  guest.close();
}

{
  // A code that names no room is refused, and the refusal says why. The
  // player is told the code is wrong instead of being put in an empty room
  // of their own and left waiting there.
  const relay = newRelay('refuse-room');
  const socketsBefore = FakeSocket.opened.length;
  const seen: { state: string; detail?: string }[] = [];
  const wrong = new WsTransport({ url: relay.url, room: 'OOOO99', name: 'Wrong' });
  wrong.on('status', (s) => seen.push(s));
  await sleep(80);
  const status = seen[seen.length - 1];
  check(
    'a code that names no room is refused',
    status?.state === 'failed',
    status?.state ?? 'nothing was said',
  );
  check(
    'the refusal says why',
    typeof status?.detail === 'string' && status.detail.trim().length > 0,
    status?.detail ?? '',
  );
  check(
    'a refused join opens no socket',
    FakeSocket.opened.length === socketsBefore,
    FakeSocket.opened.length - socketsBefore + ' sockets opened',
  );
  check('a refused join names no room', wrong.selfId === '', wrong.selfId);
  wrong.close();
}

{
  // The peer-to-peer path refuses the same code, with the same reason.
  let reason = '';
  try {
    await TrysteroTransport.create(
      { baseRoomId: 'OOOO99', host: false, joinRoomId: 'OOOO99' },
      fakeDeps(new FakeHub(), 'wrong'),
    );
  } catch (err) {
    reason = err instanceof Error ? err.message : String(err);
  }
  check('the peer-to-peer path refuses it too', reason.trim().length > 0, reason);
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
