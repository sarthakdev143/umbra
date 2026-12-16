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
import { createHash } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8787);
const WS_PATH = process.env.WS_PATH ?? '/relay';

/** @type {Map<string, Set<Conn>>} */
const rooms = new Map();

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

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
    this.alive = true;
    /** When the relay last heard from this machine. */
    this.lastSeen = Date.now();
    /** When the relay asked whether it is still there, or 0. */
    this.awaitingSince = 0;
    /** True once the machine has been dropped from the room. */
    this.left = false;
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

  close() {
    try {
      this.socket.write(Buffer.from([0x88, 0x00]));
    } catch {}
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
  socket.on('data', (chunk) => onData(conn, chunk));
  socket.on('close', () => leave(conn));
  socket.on('error', () => leave(conn));
}

function onData(conn, chunk) {
  // Anything from this machine means it is still there.
  conn.lastSeen = Date.now();
  conn.awaitingSince = 0;
  conn.buffer = Buffer.concat([conn.buffer, chunk]);
  for (;;) {
    if (conn.buffer.length < 2) return;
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
      conn.socket.write(Buffer.from([0x8a, 0x00]));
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

function handle(conn, msg) {
  if (msg.t === 'join') {
    conn.roomId = String(msg.room ?? 'lobby');
    conn.id = String(msg.id ?? Math.random().toString(36).slice(2, 10));
    let set = rooms.get(conn.roomId);
    if (!set) {
      set = new Set();
      rooms.set(conn.roomId, set);
    }
    set.add(conn);
    conn.send(
      JSON.stringify({
        t: 'joined',
        id: conn.id,
        room: conn.roomId,
        peers: [...set].map((c) => c.id),
      }),
    );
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
  // A machine can leave twice: the socket closes and the sweep notices it
  // too. The room is told once.
  if (conn.left) return;
  conn.left = true;
  const set = rooms.get(conn.roomId);
  if (!set) return;
  set.delete(conn);
  for (const peer of set) peer.send(JSON.stringify({ t: 'peer-leave', id: conn.id }));
  if (set.size === 0) rooms.delete(conn.roomId);
}

/**
 * How often the relay asks the room whether it is still there.
 */
const PING_MS = 20000;

/**
 * How long a machine has to answer before the relay drops it.
 *
 * It is generous on purpose: a browser tab in the background has its timers
 * throttled, and a player who switches tabs must not be thrown out of a
 * contract they are part of.
 */
const PONG_TIMEOUT_MS = 90000;

/**
 * The keep-alive.
 *
 * A quiet socket is not an open one: a laptop that sleeps leaves one open
 * until the network says otherwise, and the room would keep counting a dead
 * machine as one of its investigators. The relay asks every so often, and a
 * machine that does not answer is dropped and the room is told, so the
 * contract changes hands instead of waiting for the network.
 */
setInterval(() => {
  const now = Date.now();
  for (const set of rooms.values()) {
    for (const conn of set) {
      if (conn.awaitingSince && now - conn.awaitingSince > PONG_TIMEOUT_MS) {
        console.log('[relay] dropping ' + conn.id + ': it went quiet');
        conn.close();
        leave(conn);
        continue;
      }
      if (!conn.awaitingSince && now - conn.lastSeen > PING_MS) {
        conn.awaitingSince = now;
        conn.send(JSON.stringify({ t: 'ping' }));
      }
    }
  }
}, PING_MS);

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

server.listen(PORT, () => {
  console.log('[relay] listening on :' + PORT + WS_PATH);
});

export { server };
