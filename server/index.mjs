/**
 * Ultra-light WebSocket relay for the fallback transport.
 *
 * It is deliberately NOT a game server: it only forwards JSON envelopes between peers in a
 * room and maintains room membership. All game authority (ghost AI, evidence, objectives) runs
 * on the host peer, so the relay has no game logic and no state to corrupt.
 *
 * Run:  node server/index.mjs            (defaults to port 8787)
 * Env:  PORT, WS_PATH
 *
 * The built-in WebSocket server here has no external dependencies: it implements RFC 6455
 * framing directly so the project installs with zero server-side npm packages.
 */

import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 8787);
const WS_PATH = process.env.WS_PATH ?? '/relay';
const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * How many rooms the relay holds at once, and how many machines may hold a
 * place in one.
 *
 * A room is forgotten when its last machine leaves, so these bound what one
 * relay can be made to keep and forward: 64 rooms of 16 is 1,024 places. The
 * game seats 4 investigators, but the relay is a generic pipe and a lobby may
 * keep a spare connection around, so a room takes four times the seats.
 */
const MAX_ROOMS = 64;
const MAX_PEERS_PER_ROOM = 16;

/**
 * How many bytes may sit in a socket's write queue before the machine behind it
 * counts as gone.
 *
 * The room's traffic is about 6 kB/s per peer, so a quarter of a megabyte is
 * roughly forty seconds of backlog. A machine that far behind is not in the
 * night any more: every frame in its queue is stale, and the queue only grows.
 */
const MAX_BACKLOG_BYTES = 256 * 1024;

/**
 * The relay's own secret, drawn fresh on every start.
 *
 * It signs the id a machine is given, so an id is the relay's word and not a
 * machine's claim: a stranger cannot take another investigator's place by
 * naming it, and only the machine that was here before can come back to it. A
 * restart forgets every signature, and every machine comes back under a new id -
 * which is the truth, because the relay that knew the old ones is gone.
 */
const SECRET = randomBytes(32);

/** The signature the relay gives a machine for one place in one room. */
function tokenFor(room, id) {
  return createHmac('sha256', SECRET)
    .update(room + '\u0000' + id)
    .digest('hex');
}

/** True when a machine presented the signature of the place it claims. */
function sameToken(given, expected) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A room: one place per id, in the order the ids joined. */
/** @type {Map<string, Map<string, Conn>>} */
const rooms = new Map();

/** Every open socket, joined or not, so a silent one is reaped either way. */
/** @type {Set<Conn>} */
const conns = new Set();

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** An empty pong: one constant frame, reused for every ping answered. */
const PONG_FRAME = Buffer.from([0x8a, 0x00]);

function acceptKey(key) {
  return createHash('sha1')
    .update(key + GUID)
    .digest('base64');
}

class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.roomId = null;
    this.id = null;
    /** The signature of this machine's place in its room. */
    this.token = null;
    this.alive = true;
    /** When the relay last heard from this machine. */
    this.lastSeen = Date.now();
    /** When the relay asked whether it is still there, or 0. */
    this.awaitingSince = 0;
    /** True once the machine has been dropped from the room. */
    this.left = false;
    /** Per-kind flood buckets for chat/evidence (wave 45). */
    this.chatBucket = { tokens: 4, at: Date.now() };
    this.evidenceBucket = { tokens: 8, at: Date.now() };
    this.actBucket = { tokens: 8, at: Date.now() };
    /** True while this connection's writes are held for one read batch. */
    this.corked = false;
  }

  /** Hold writes so a burst of pongs reaches the kernel in one writev. */
  corkWrites() {
    if (this.corked || this.socket.destroyed) return;
    try {
      this.socket.cork();
      this.corked = true;
    } catch {}
  }

  /** Flush the writes held by corkWrites(). */
  uncorkWrites() {
    if (!this.corked) return;
    this.corked = false;
    try {
      this.socket.uncork();
    } catch {}
  }

  /** True when this socket write queue is past the backlog bound. */
  backlogged() {
    return this.socket.writableLength > MAX_BACKLOG_BYTES;
  }

  send(str) {
    // A machine the room has dropped is not written to again.
    if (this.left) return;
    if (this.backlogged()) {
      // A machine this far behind is not in the night any more: every frame in
      // its queue is stale and the queue only grows. It goes, and the room is
      // told, so the contract does not wait on it.
      console.log(
        '[relay] dropping ' + String(this.id ?? 'a socket') + ': its backlog is full',
      );
      leave(this);
      this.close();
      return;
    }
    const payload = Buffer.from(str, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x81, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  close() {
    try {
      this.socket.write(Buffer.from([0x88, 0x00]));
    } catch {}
    this.uncorkWrites();
    try {
      this.socket.destroy();
    } catch {}
  }
}

function handleUpgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const head = Buffer.from(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' +
      acceptKey(key) +
      '\r\n\r\n',
  );
  socket.write(head);
  socket.setNoDelay(true);
  const conn = new Conn(socket);
  conns.add(conn);
  socket.on('data', (chunk) => onData(conn, chunk));
  socket.on('close', () => leave(conn));
  socket.on('error', () => leave(conn));
}

function onData(conn, chunk) {
  // Anything from this machine means it is still there.
  conn.lastSeen = Date.now();
  conn.awaitingSince = 0;
  conn.buffer = Buffer.concat([conn.buffer, chunk]);
  // A burst of pings in one chunk is answered with one writev, not one
  // syscall per pong.
  conn.corkWrites();
  try {
    drainFrames(conn);
  } finally {
    conn.uncorkWrites();
  }
}

function drainFrames(conn) {
  for (;;) {
    if (conn.buffer.length < 2) return;
    const fin = (conn.buffer[0] & 0x80) !== 0;
    const opcode = conn.buffer[0] & 0x0f;
    const masked = (conn.buffer[1] & 0x80) !== 0;
    let len = conn.buffer[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (conn.buffer.length < 4) return;
      len = conn.buffer.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (conn.buffer.length < 10) return;
      len = Number(conn.buffer.readBigUInt64BE(2));
      offset = 10;
    }
    if (len > MAX_MESSAGE_BYTES) {
      conn.close();
      leave(conn);
      return;
    }
    if (!masked) {
      conn.close();
      leave(conn);
      return;
    }
    if (opcode === 0x0) {
      conn.close();
      leave(conn);
      return;
    }
    if ((opcode === 0x1 || opcode === 0x2) && !fin) {
      conn.close();
      leave(conn);
      return;
    }
    if (opcode >= 0x8 && (!fin || len > 125)) {
      conn.close();
      leave(conn);
      return;
    }
    const maskLen = masked ? 4 : 0;
    if (conn.buffer.length < offset + maskLen + len) return;
    const mask = masked ? conn.buffer.subarray(offset, offset + 4) : null;
    const data = Buffer.from(
      conn.buffer.subarray(offset + maskLen, offset + maskLen + len),
    );
    if (mask) {
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    }
    conn.buffer = conn.buffer.subarray(offset + maskLen + len);
    if (opcode === 0x8) {
      conn.close();
      leave(conn);
      return;
    }
    if (opcode === 0x9) {
      // The pong is a frame like any other: it takes the same backlog
      // bound (wave 74). A peer flooding pings while never reading
      // must not grow this queue past the bound unchecked.
      if (conn.backlogged()) {
        console.log(
          '[relay] dropping ' + String(conn.id ?? 'a socket') + ': its backlog is full',
        );
        leave(conn);
        conn.close();
        return;
      }
      conn.socket.write(PONG_FRAME);
      continue;
    }
    if (opcode === 0x1 || opcode === 0x2) {
      let msg;
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        continue;
      }
      handle(conn, msg);
    }
  }
}

/** Token bucket: refill continuously, spend one per accepted message. */
function rateOk(bucket, cap, refillPerSec) {
  const nowMs = Date.now();
  const elapsed = Math.max(0, (nowMs - bucket.at) / 1000);
  bucket.tokens = Math.min(cap, bucket.tokens + elapsed * refillPerSec);
  bucket.at = nowMs;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

function handle(conn, msg) {
  if (msg.t === 'join') {
    join(conn, msg);
    return;
  }
  // A socket the room has dropped has no say in it any more.
  if (conn.left) return;
  if (msg.t === 'to') {
    const room = rooms.get(conn.roomId);
    if (!room) return;
    // Flood bound at the relay choke point (wave 45): chat and evidence
    // are the only kinds with no downstream dedupe/backpressure and a
    // human/tool-paced honest rate, so buckets mirroring the session
    // bounds (chat 4 burst / 1 per s, evidence 8 / 2 per s) drop floods
    // here before they consume room egress. Poses/snapshots are never
    // bucketed: their honest rates are the stream itself. Acts joined
    // in wave 54 with their own bucket below.
    const inner =
      msg.payload && typeof msg.payload === 'object' ? msg.payload.msg : null;
    if (inner && inner.t === 'chat' && !rateOk(conn.chatBucket, 4, 1)) {
      console.log('[relay] dropping flooded chat from ' + String(conn.id));
      return;
    }
    if (inner && inner.t === 'evidence' && !rateOk(conn.evidenceBucket, 8, 2)) {
      console.log('[relay] dropping flooded evidence from ' + String(conn.id));
      return;
    }
    // Act flood bound (wave 54), mirroring the session dispatch bucket
    // (8 burst / 2 per s, session.ts act case): every honest act producer
    // is human/tool-paced or one-shot (tool uses seconds apart;
    // objective/identify/permadeath single-shot; host saltScatter acts
    // are ghost-event-paced), so no kind is exempt. Silent drop: the
    // wire protocol has no notice shape for this, and receivers drop
    // over-budget acts again at their own sessions regardless.
    if (inner && inner.t === 'act' && !rateOk(conn.actBucket, 8, 2)) {
      console.log('[relay] dropping flooded act from ' + String(conn.id));
      return;
    }
    const data = JSON.stringify({ t: 'relay', from: conn.id, payload: msg.payload });
    if (msg.to) {
      // Targeted delivery (voice negotiation, direct requests).
      const peer = room.get(String(msg.to));
      if (peer) peer.send(data);
      return;
    }
    for (const peer of room.values()) {
      if (peer !== conn) peer.send(data);
    }
    return;
  }
  if (msg.t === 'ping') conn.send(JSON.stringify({ t: 'pong' }));
}

/**
 * A machine asks for a place in a room.
 *
 * The id is the player's identity - the roster, the room's order and the payout
 * split are all keyed by it - so the relay only lets a machine keep one when it
 * presents the signature the relay gave out with it. Anything else is a new
 * machine: it is given an id of the relay's own making, and a signature to come
 * back with.
 */
function join(conn, msg) {
  const roomId = String(msg.room ?? 'lobby');
  const wanted = typeof msg.id === 'string' ? msg.id : '';
  const proven = wanted.length > 0 && sameToken(msg.token, tokenFor(roomId, wanted));
  let room = rooms.get(roomId);
  let id = proven ? wanted : '';
  if (!id) {
    do id = randomBytes(6).toString('hex');
    while (room?.has(id));
  }
  // A socket holds one place: a second join moves it, and the room it was in is
  // told it left.
  if (conn.roomId && (conn.roomId !== roomId || conn.id !== id)) detach(conn, true);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      refuse(conn, 'the relay is full');
      return;
    }
    room = new Map();
    rooms.set(roomId, room);
  }
  // A machine that comes back before the relay noticed its old socket dying
  // takes its own place back: the old connection goes, and the room is not told
  // anything, because the player never left it and the order is unchanged.
  const previous = room.get(id);
  if (!previous && room.size >= MAX_PEERS_PER_ROOM) {
    refuse(conn, 'the room is full');
    return;
  }
  // Same socket re-joining its own place, or a new socket taking a place
  // back: either way the room is not told (it never saw the player leave
  // and the order is unchanged). Only the ghost-kick differs.
  const alreadyThere = Boolean(previous);
  if (previous && previous !== conn) {
    previous.left = true;
    conns.delete(previous);
    previous.close();
  }
  conn.roomId = roomId;
  conn.id = id;
  conn.token = tokenFor(roomId, id);
  conn.left = false;
  room.set(id, conn);
  conn.send(
    JSON.stringify({
      t: 'joined',
      id: conn.id,
      token: conn.token,
      room: conn.roomId,
      peers: [...room.keys()],
    }),
  );
  // The room hears about a machine it has not met. A machine that came back to
  // its own place is one it never saw leave.
  if (alreadyThere) return;
  for (const peer of room.values()) {
    if (peer !== conn) peer.send(JSON.stringify({ t: 'peer-join', id: conn.id }));
  }
}

/**
 * A machine is not given a place: it is told why, and the socket is closed.
 *
 * The error frame is the last thing written, so the socket ends rather than
 * being destroyed - destroy() would drop a frame still in the write queue.
 */
function refuse(conn, message) {
  // A socket moved out of another room is already detached and `left`; the
  // refusal is still owed to it, so write as one that is still here.
  const left = conn.left;
  conn.left = false;
  conn.send(JSON.stringify({ t: 'error', message }));
  conn.left = left;
  try {
    conn.socket.end(Buffer.from([0x88, 0x00]));
  } catch {}
  leave(conn);
}

/**
 * Take a machine out of its room.
 *
 * `announce` is whether the room is told. A machine that leaves is; a machine
 * whose connection was replaced or evicted is not, because as far as the room is
 * concerned the player never left the place it holds.
 */
function detach(conn, announce) {
  // A machine can be detached twice: the socket closes and the sweep notices it
  // too. The room is told once.
  if (conn.left) return;
  conn.left = true;
  const room = rooms.get(conn.roomId);
  if (!room) return;
  if (room.get(conn.id) === conn) room.delete(conn.id);
  if (room.size === 0) rooms.delete(conn.roomId);
  if (!announce) return;
  for (const peer of room.values()) {
    peer.send(JSON.stringify({ t: 'peer-leave', id: conn.id }));
  }
}

/** The socket is gone, whether it had joined a room or not. */
function leave(conn) {
  conns.delete(conn);
  detach(conn, true);
}

/**
 * How often the relay asks the room whether it is still there.
 */
function envMs(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const PING_MS = envMs('RELAY_PING_MS', 20000);

/**
 * How long a machine has to answer before the relay drops it.
 *
 * It is generous on purpose: a browser tab in the background has its timers
 * throttled, and a player who switches tabs must not be thrown out of a
 * contract they are part of.
 */
const PONG_TIMEOUT_MS = envMs('RELAY_PONG_TIMEOUT_MS', 90000);

/** True only when this file is the process entry (not when imported by a test). */
function isEntryPoint() {
  try {
    const self = realpathSync(fileURLToPath(import.meta.url));
    const entry = realpathSync(resolve(process.argv[1] ?? ''));
    return self === entry && /[\\/]server[\\/]index\.mjs$/.test(self);
  } catch {
    return false;
  }
}

const ENTRY = isEntryPoint();

/**
 * The keep-alive.
 *
 * A quiet socket is not an open one: a laptop that sleeps leaves one open
 * until the network says otherwise, and the room would keep counting a dead
 * machine as one of its investigators. The relay asks every so often, and a
 * machine that does not answer is dropped and the room is told, so the
 * contract changes hands instead of waiting for the network.
 */
if (ENTRY) {
  setInterval(() => {
    const now = Date.now();
    // Every socket is swept, not just the ones in a room: a connection that never
    // joined is a socket the relay is paying for, and a machine that opens one and
    // says nothing must not be able to sit there for ever.
    for (const conn of conns) {
      if (conn.awaitingSince && now - conn.awaitingSince > PONG_TIMEOUT_MS) {
        console.log(
          '[relay] dropping ' +
            String(conn.id ?? 'a socket that never joined') +
            ': it went quiet',
        );
        conn.close();
        leave(conn);
        continue;
      }
      if (!conn.awaitingSince && now - conn.lastSeen > PING_MS) {
        conn.awaitingSince = now;
        conn.send(JSON.stringify({ t: 'ping' }));
      }
    }
  }, PING_MS);
}

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, path: WS_PATH }));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.on('upgrade', (req, socket) => {
  if (!req.url?.startsWith(WS_PATH)) {
    socket.destroy();
    return;
  }
  handleUpgrade(req, socket);
});

if (ENTRY) {
  server.listen(PORT, () => {
    console.log('[relay] listening on :' + PORT + WS_PATH);
  });
}

export { Conn, MAX_BACKLOG_BYTES, join, onData, server };
