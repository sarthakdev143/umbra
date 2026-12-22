/**
 * Ultra-light WebSocket relay for the fallback transport.
 *
 * It is deliberately NOT a game server: it only forwards JSON envelopes between peers in a
 * room and maintains room membership. All game authority (ghost AI, evidence, objectives) runs
 * on the host peer, so the relay has no game logic and no state to corrupt.
 *
 * Run:  node server/index.mjs            (defaults to port 8787)
 * Env:  PORT, WS_PATH, HEARTBEAT_MS
 *
 * The built-in WebSocket server here has no external dependencies: it implements RFC 6455
 * framing directly so the project installs with zero server-side npm packages.
 */

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8787);
const WS_PATH = process.env.WS_PATH ?? '/relay';

/**
 * How often the relay asks a peer whether it is still there.
 *
 * A peer whose socket dies without saying so — a sleeping laptop, a cut
 * network, a closed browser tab that never got a FIN — stays in the room's
 * roster for ever: the lobby shows an investigator nobody can reach and
 * every message addressed to them is thrown away. The relay pings each
 * peer and drops the ones that do not answer, so a room only ever holds
 * peers that are actually there.
 *
 * A peer has to miss two pings in a row before it is dropped. One is not
 * enough: a machine that is busy — a runner drawing the whole game in
 * software — can be a long way from answering, and a peer that is only
 * slow is still there.
 */
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS ?? 15000);

/** How many pings a peer may answer late before it is dropped. */
const HEARTBEAT_MISSES = 2;

/** @type {Map<string, Set<Conn>>} */
const rooms = new Map();

/** Every connection the relay is holding, joined or not. */
const conns = new Set();

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key) {
  return createHash('sha1')
    .update(key + GUID)
    .digest('base64');
}

/**
 * An identity nobody in the room is using.
 *
 * Ids are what the room knows a peer by, so two peers with the same id
 * would be one peer as far as the game is concerned: a message addressed to
 * one of them would be delivered to both, and the roster would show the
 * same investigator twice.
 */
function mintId(set) {
  for (let attempt = 0; attempt < 32; attempt++) {
    const id = Math.random().toString(36).slice(2, 10);
    let taken = false;
    for (const peer of set) {
      if (peer.id === id) {
        taken = true;
        break;
      }
    }
    if (!taken) return id;
  }
  // Unreachable in practice; a longer id that cannot collide is the
  // backstop.
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** True when another peer in the room is already using this id. */
function idTaken(set, conn, id) {
  for (const peer of set) {
    if (peer !== conn && peer.id === id) return true;
  }
  return false;
}

class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.roomId = null;
    this.id = null;
    /** True while the relay is waiting for the answer to its last ping. */
    this.awaitingPong = false;
    /** How many pings in a row the peer has not answered. */
    this.missedPings = 0;
  }

  send(str) {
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

  /**
   * Ask the peer whether it is still there.
   *
   * The payload is a fixed word; the answer only has to arrive, not carry
   * anything.
   */
  ping() {
    const payload = Buffer.from('umbra');
    try {
      this.socket.write(Buffer.concat([Buffer.from([0x89, payload.length]), payload]));
    } catch {
      return;
    }
    this.awaitingPong = true;
  }

  /**
   * The peer answered, or said something at all: either way it is there.
   */
  heardFromPeer() {
    this.awaitingPong = false;
    this.missedPings = 0;
  }

  close() {
    // The close frame is written and the socket is given a moment to flush
    // it before it is torn down. It used to be destroyed straight away, so
    // the queued frame was never sent and the peer found an aborted socket
    // seconds later instead of being told the connection had ended.
    try {
      this.socket.write(Buffer.from([0x88, 0x00]));
      this.socket.end();
    } catch {}
    const socket = this.socket;
    setTimeout(() => {
      try {
        socket.destroy();
      } catch {}
    }, 50).unref?.();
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
  socket.on('close', () => {
    conns.delete(conn);
    leave(conn);
  });
  socket.on('error', () => leave(conn));
}

/**
 * The largest frame the relay will accept, in bytes.
 *
 * The biggest thing a peer sends is a snapshot frame with the players, the
 * ghost and the world's events, and that is a few tens of kilobytes. A
 * megabyte is generous. The limit is here because the frame header carries a
 * length the peer chose: without a cap a peer could announce a frame of a
 * gigabyte and the relay would sit there buffering for ever.
 */
const MAX_FRAME_BYTES = 1024 * 1024;

/**
 * The largest a frame's header can be: two bytes of frame header, eight
 * bytes of length and four bytes of mask.
 */
const MAX_HEADER_BYTES = 14;

function onData(conn, chunk) {
  // Anything the peer sends is proof of life, so a peer that talks is never
  // dropped by the heartbeat no matter how quiet it was before.
  conn.heardFromPeer();
  // The buffer is copied rather than aliased: a view onto the socket's own
  // read buffer would be a view onto memory the socket may reuse.
  conn.buffer = Buffer.concat([conn.buffer, chunk]);
  for (;;) {
    if (conn.buffer.length < 2) break;
    const opcode = conn.buffer[0] & 0x0f;
    const masked = (conn.buffer[1] & 0x80) !== 0;
    let len = conn.buffer[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (conn.buffer.length < 4) break;
      len = conn.buffer.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (conn.buffer.length < 10) break;
      len = Number(conn.buffer.readBigUInt64BE(2));
      offset = 10;
    }
    // A frame that claims to be bigger than the limit is refused before
    // any of it is buffered.
    if (len > MAX_FRAME_BYTES) {
      conn.close();
      leave(conn);
      return;
    }
    const maskLen = masked ? 4 : 0;
    if (conn.buffer.length < offset + maskLen + len) break;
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
      // A ping is answered with a pong carrying the same bytes, so the peer
      // can match the answer to the question.
      const pong = Buffer.concat([Buffer.from([0x8a, data.length]), data]);
      try {
        conn.socket.write(pong);
      } catch {}
      continue;
    }
    if (opcode === 0xa) {
      // A pong: the peer is alive.
      conn.heardFromPeer();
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
  // What is left over is the start of the next frame. It cannot be bigger
  // than one frame's worth of bytes, because a frame that claims to be
  // bigger was refused above, so a peer cannot make the relay hold on to
  // memory by sending bytes that never form a frame.
  if (conn.buffer.length > MAX_FRAME_BYTES + MAX_HEADER_BYTES) {
    conn.close();
    leave(conn);
  }
}

function handle(conn, msg) {
  if (msg.t === 'join') {
    const roomId = String(msg.room ?? 'lobby');
    // A connection belongs to one room. A peer that joins another one leaves
    // the first: it used to stay in the old room's set, so it kept receiving
    // that room's broadcasts, the old room was never told it had gone, and
    // the room was never cleaned up.
    if (conn.roomId && conn.roomId !== roomId) leave(conn);
    conn.roomId = roomId;
    let set = rooms.get(conn.roomId);
    if (!set) {
      set = new Set();
      rooms.set(conn.roomId, set);
    }
    // The identity of a peer is fixed for as long as its connection lives.
    // It used to be minted again on every join, so a peer that joined the
    // same room twice was known by one id to itself and by another id to
    // the room: the room kept the old id on its roster for ever, and a
    // message addressed to the old id never arrived.
    //
    // The first join takes the identity the peer asked for, as long as
    // nobody in the room is already using it, and a fresh one otherwise.
    // A peer that asks for an identity that is taken is refused and keeps
    // the one it has: two peers with the same identity would be one peer as
    // far as the room is concerned, and a message addressed to that identity
    // would arrive twice.
    const requested = msg.id == null ? '' : String(msg.id);
    if (!conn.id) {
      conn.id = requested && !idTaken(set, conn, requested) ? requested : mintId(set);
    }
    // A peer that joins the same room twice is announced once. It used to be
    // announced again, and the room told a peer had joined that had been
    // there all along.
    const alreadyHere = set.has(conn);
    set.add(conn);
    conn.send(
      JSON.stringify({
        t: 'joined',
        id: conn.id,
        room: conn.roomId,
        peers: [...set].map((c) => c.id),
      }),
    );
    if (alreadyHere) return;
    for (const peer of set) {
      if (peer !== conn) peer.send(JSON.stringify({ t: 'peer-join', id: conn.id }));
    }
    return;
  }
  if (msg.t === 'to') {
    const set = rooms.get(conn.roomId);
    if (!set) return;
    const data = JSON.stringify({ t: 'relay', from: conn.id, payload: msg.payload });
    if (msg.to) {
      // Targeted delivery (voice negotiation, direct requests).
      for (const peer of set) {
        if (peer.id === msg.to) peer.send(data);
      }
      return;
    }
    for (const peer of set) {
      if (peer !== conn) peer.send(data);
    }
    return;
  }
  if (msg.t === 'ping') conn.send(JSON.stringify({ t: 'pong' }));
}

function leave(conn) {
  const set = rooms.get(conn.roomId);
  if (!set) return;
  // Leaving is announced once. A socket that closes sends a close frame and
  // then fires its own close event, so this used to run twice and the room
  // was told a peer had gone, twice.
  if (!set.delete(conn)) return;
  for (const peer of set) peer.send(JSON.stringify({ t: 'peer-leave', id: conn.id }));
  if (set.size === 0) rooms.delete(conn.roomId);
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

// The heartbeat: ask every peer whether it is still there, and drop the ones
// that do not answer.
const heartbeat = setInterval(() => {
  for (const conn of [...conns]) {
    if (conn.awaitingPong) {
      conn.missedPings++;
      if (conn.missedPings >= HEARTBEAT_MISSES) {
        // The peer has not answered for two pings in a row. Its socket is
        // dead even though nothing said so, so the room is keeping an
        // investigator who can never be reached.
        conn.close();
        leave(conn);
        conns.delete(conn);
        continue;
      }
    }
    conn.ping();
  }
}, HEARTBEAT_MS);
heartbeat.unref?.();

server.listen(PORT, () => {
  console.log('[relay] listening on :' + PORT + WS_PATH);
});

export { server };
