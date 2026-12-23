/**
 * The relay holds the room together.
 *
 * The relay is the fallback transport's whole world: it keeps the room
 * membership and forwards envelopes. It has no game logic, which is the
 * point, but it does have to be exactly right about who is in the room, who
 * left it and who is told what.
 *
 * It had a row of membership bugs, and every one of them was invisible from
 * the game: the relay told the room a peer had left twice, a peer that
 * joined a second room stayed in the first and kept receiving its
 * broadcasts, a peer that joined the same room twice was announced to the
 * room again, and a peer that was given a fresh identity by joining again
 * left the old identity on the room's roster for ever.
 *
 * It also had two holes a peer could walk through: the frame header carries
 * a length the peer chose, so without a cap the relay would sit there
 * buffering for ever, and a peer whose socket died without saying so stayed
 * in the room's roster as an investigator nobody could reach.
 *
 * The relay is plain node with no dependencies, so it can be measured here,
 * in node, in seconds — no browser and no runner.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-relay.ts
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * The relay under test.
 *
 * The inspector is written in tools/ and is bundled into .tmp-inspect/ before
 * it runs, so the relay is addressed from the repository root rather than
 * from wherever this file happens to be.
 */
const RELAY = fileURLToPath(
  new URL('server/index.mjs', new URL('../', import.meta.url)),
);

/* ------------------------------------------------------------- the harness */

interface RelayEvent {
  t: string;
  id?: string;
  peers?: string[];
  from?: string;
  payload?: { kind?: string; msg?: { text?: string } };
}

interface Client {
  name: string;
  /**
   * The connection, spoken by hand.
   *
   * The relay used to be measured with node's own WebSocket, which is a
   * global in node 22 and not in node 20, so the check only ran on the
   * machines that happened to have the newer one. The raw client below
   * speaks the protocol itself, so the relay is measured the same way
   * everywhere.
   */
  ws: RawClient;
  id: string;
  /** The peer list the relay sent when this client joined. */
  roster: string[];
  /** Peer ids this client was told had joined. */
  joins: string[];
  /** Peer ids this client was told had left. */
  leaves: string[];
  /** The envelopes this client received. */
  received: RelayEvent[];
}

const PORT = 8900 + (process.pid % 300);

/**
 * How often the relay pings its peers.
 *
 * It is short here so the heartbeat can be measured in a second instead of
 * in half a minute.
 */
const HEARTBEAT_MS = 400;

const server = spawn(process.execPath, [RELAY], {
  env: { ...process.env, PORT: String(PORT), HEARTBEAT_MS: String(HEARTBEAT_MS) },
  stdio: 'ignore',
});

/** Wait for the relay to answer its health check. */
async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  throw new Error('the relay did not come up');
}

/** Connect a client and join a room. */
async function join(name: string, room: string): Promise<Client> {
  const ws = await rawClient(PORT);
  const client: Client = {
    name,
    ws,
    id: '',
    roster: [],
    joins: [],
    leaves: [],
    received: [],
  };
  ws.onText((text) => {
    const msg = JSON.parse(text) as RelayEvent;
    if (msg.t === 'joined') {
      client.id = msg.id ?? '';
      client.roster = msg.peers ?? [];
    } else if (msg.t === 'peer-join') {
      client.joins.push(msg.id ?? '');
    } else if (msg.t === 'peer-leave') {
      client.leaves.push(msg.id ?? '');
    } else if (msg.t === 'relay') {
      client.received.push(msg);
    }
  });
  ws.sendText(JSON.stringify({ t: 'join', room }));
  await sleep(120);
  return client;
}

/** How many envelopes of a kind a client received. */
function count(client: Client, kind: string): number {
  return client.received.filter((m) => m.payload?.kind === kind).length;
}

/* -------------------------------------------------------- the raw client */

/**
 * A WebSocket client that speaks the wire itself.
 *
 * The frame size of a frame is the one thing a WebSocket library will not
 * let a test lie about: the library re-frames whatever it is handed, so it
 * cannot send a header that claims eight gigabytes. The relay's size limit
 * is a property of the framing, so it has to be tested against the framing,
 * and that means speaking the protocol by hand.
 */
interface RawClient {
  socket: Socket;
  /** True once the relay has closed the connection. */
  closed: boolean;
  /** Every frame the relay sent. */
  frames: { opcode: number; payload: Buffer }[];
  /** Write bytes straight onto the wire. */
  send(bytes: Buffer): void;
  /** Write a proper client frame: masked, as the protocol requires. */
  sendFrame(opcode: number, payload: Buffer): void;
  /** Write a text frame, the way a client says something. */
  sendText(text: string): void;
  /** Close the connection. */
  close(): void;
  /** Listen for the text the relay sent. */
  onText(cb: (text: string) => void): void;
}

/** Open a raw WebSocket connection to the relay. */
function rawClient(
  port: number,
  opts: { answerPings?: boolean } = {},
): Promise<RawClient> {
  const answerPings = opts.answerPings !== false;
  const socket = connect({ host: '127.0.0.1', port });
  /** The text the relay sent, for whoever is listening. */
  const textListeners: ((text: string) => void)[] = [];
  const client: RawClient = {
    socket,
    closed: false,
    frames: [],
    send: (bytes) => socket.write(bytes),
    sendFrame: (opcode, payload) => {
      const len = payload.length;
      let header: Buffer;
      if (len < 126) {
        header = Buffer.from([0x80 | opcode, 0x80 | len]);
      } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(len, 2);
      } else {
        header = Buffer.alloc(10);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 127;
        header.writeBigUInt64BE(BigInt(len), 2);
      }
      const mask = randomBytes(4);
      const masked = Buffer.from(payload);
      for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
      socket.write(Buffer.concat([header, mask, masked]));
    },
    sendText: (text) => client.sendFrame(0x1, Buffer.from(text, 'utf8')),
    close: () => {
      // A client says goodbye with a close frame, and the relay announces
      // the departure when it reads one. A socket that is simply torn down
      // is noticed much later, when the heartbeat gives up on it.
      client.sendFrame(0x8, Buffer.alloc(0));
      client.closed = true;
      socket.end();
      // The frame is given a moment to reach the relay; then the socket goes.
      const timer = setTimeout(() => socket.destroy(), 250);
      timer.unref?.();
    },
    onText: (cb) => textListeners.push(cb),
  };

  let buffer = Buffer.alloc(0);
  let upgraded = false;
  let resolveHandshake: ((head: string) => void) | null = null;
  let rejectHandshake: ((err: Error) => void) | null = null;

  const handshake = new Promise<string>((resolve, reject) => {
    resolveHandshake = resolve;
    rejectHandshake = reject;
  });
  handshake.catch(() => {
    /* the caller awaits it */
  });

  const parse = () => {
    for (;;) {
      if (buffer.length < 2) return;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      const payload = Buffer.from(
        buffer.subarray(offset + maskLen, offset + maskLen + len),
      );
      buffer = buffer.subarray(offset + maskLen + len);
      client.frames.push({ opcode, payload });
      // A client has to answer a ping with a pong.
      if (opcode === 0x9 && answerPings) client.sendFrame(0xa, payload);
      // The text the relay said, for whoever is listening.
      if (opcode === 0x1) {
        const text = payload.toString('utf8');
        for (const cb of [...textListeners]) {
          try {
            cb(text);
          } catch (err) {
            console.error('relay inspector: a message listener threw', err);
          }
        }
      }
    }
  };

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (!upgraded) {
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) return;
      const head = buffer.subarray(0, end).toString();
      buffer = buffer.subarray(end + 4);
      upgraded = true;
      if (!head.startsWith('HTTP/1.1 101')) {
        rejectHandshake?.(new Error('the relay refused the upgrade'));
        return;
      }
      resolveHandshake?.(head);
    }
    parse();
  });
  socket.on('close', () => {
    client.closed = true;
  });
  socket.on('end', () => {
    client.closed = true;
  });
  socket.on('error', () => {
    client.closed = true;
  });

  socket.on('connect', () => {
    socket.write(
      'GET /relay HTTP/1.1\r\n' +
        `Host: 127.0.0.1:${port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n` +
        'Sec-WebSocket-Version: 13\r\n\r\n',
    );
  });

  return handshake.then(() => client);
}

/* ----------------------------------------------------------------- the run */

let failures = 0;
function check(what: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log('  ok    ' + what + (detail ? ' — ' + detail : ''));
  } else {
    failures++;
    console.log('  FAIL  ' + what + (detail ? ' — ' + detail : ''));
  }
}

try {
  await waitForServer();

  console.log('\nTHE RELAY');
  console.log('  port ' + PORT);

  /* --- the room --- */
  const a = await join('a', 'room-one');
  const b = await join('b', 'room-one');
  const c = await join('c', 'room-one');

  check(
    'the first peer to join is the host',
    a.roster.length === 1 && a.roster[0] === a.id,
    a.roster.join(', '),
  );
  check(
    'the peers already in the room are told the room grew',
    b.joins.length === 1 && b.joins[0] === c.id && c.joins.length === 0,
    'b heard ' + b.joins.length + ', c heard ' + c.joins.length,
  );
  check(
    'the roster is the room in the order it was filled',
    c.roster[0] === a.id && c.roster[1] === b.id && c.roster[2] === c.id,
    c.roster.join(', '),
  );

  /* --- the traffic --- */
  a.ws.sendText(
    JSON.stringify({
      t: 'to',
      payload: { kind: 'msg', msg: { t: 'chat', id: 'a', text: 'hello' } },
    }),
  );
  await sleep(150);
  check(
    'a broadcast reaches the room',
    count(b, 'msg') === 1 && count(c, 'msg') === 1,
    'b heard ' + count(b, 'msg') + ', c heard ' + count(c, 'msg'),
  );
  check(
    'a broadcast does not go back to the sender',
    count(a, 'msg') === 0,
    'a heard ' + count(a, 'msg'),
  );

  a.ws.sendText(
    JSON.stringify({
      t: 'to',
      to: b.id,
      payload: { kind: 'voice', signal: { sdp: 'x' } },
    }),
  );
  await sleep(150);
  check(
    'a targeted message reaches only its target',
    count(b, 'voice') === 1 && count(c, 'voice') === 0 && count(a, 'voice') === 0,
    'b heard ' + count(b, 'voice') + ', c heard ' + count(c, 'voice'),
  );

  /* --- another room --- */
  const other = await join('other', 'room-two');
  a.ws.sendText(
    JSON.stringify({
      t: 'to',
      payload: { kind: 'msg', msg: { t: 'chat', id: 'a', text: 'other room' } },
    }),
  );
  await sleep(150);
  check(
    'a room does not hear another room',
    count(other, 'msg') === 0,
    'the other room heard ' + count(other, 'msg'),
  );

  /* --- a peer that leaves --- */
  c.ws.close();
  await sleep(300);
  check(
    'a peer that leaves is announced once',
    a.leaves.filter((id) => id === c.id).length === 1,
    a.leaves.filter((id) => id === c.id).length + ' times',
  );
  // A peer that joined after c left must not be shown a room that still has
  // c in it: the roster is what the game reads to know who is in the room.
  const afterLeave = await join('after', 'room-one');
  check(
    'a peer that left is not on the roster of the room it left',
    !afterLeave.roster.includes(c.id),
    afterLeave.roster.join(', '),
  );

  /* --- a peer that joins another room --- */
  const beforeLeave = a.leaves.length;
  const beforeBroadcasts = count(a, 'msg');
  // The id the room knows this peer by. The relay announces the departure
  // under the id the room was given, not under any id the peer takes later.
  const bKnownAs = b.id;
  b.ws.sendText(JSON.stringify({ t: 'join', room: 'room-two' }));
  await sleep(250);
  check(
    'a peer that joins another room leaves the first',
    a.leaves.length === beforeLeave + 1 && a.leaves[a.leaves.length - 1] === bKnownAs,
    'the first room heard ' + (a.leaves.length - beforeLeave) + ' departure(s)',
  );
  a.ws.sendText(
    JSON.stringify({
      t: 'to',
      payload: { kind: 'msg', msg: { t: 'chat', id: 'a', text: 'still here' } },
    }),
  );
  await sleep(200);
  check(
    'a peer that left does not still hear the room it left',
    count(a, 'msg') === beforeBroadcasts,
    count(a, 'msg') - beforeBroadcasts + ' extra broadcast(s)',
  );
  const afterMove = await join('after-move', 'room-one');
  check(
    'a peer that left is not on the roster of the room it left',
    !afterMove.roster.includes(bKnownAs),
    afterMove.roster.join(', '),
  );

  /* --- a peer that joins the same room twice --- */
  const d = await join('d', 'room-three');
  const e = await join('e', 'room-three');
  const joinsBefore = e.joins.length;
  const dIdBefore = d.id;
  d.ws.sendText(JSON.stringify({ t: 'join', room: 'room-three' }));
  await sleep(200);
  check(
    'a peer that joins the same room twice is announced once',
    e.joins.length === joinsBefore,
    'the room heard ' + (e.joins.length - joinsBefore) + ' extra arrival(s)',
  );
  check(
    'a peer that joins the same room again keeps its identity',
    d.id === dIdBefore,
    dIdBefore + ' then ' + d.id,
  );
  const afterRejoin = await join('after-rejoin', 'room-three');
  check(
    'the room still lists that peer once',
    afterRejoin.roster.filter((id) => id === dIdBefore).length === 1,
    afterRejoin.roster.join(', '),
  );

  /* --- an identity that is already taken --- */
  const f = await join('f', 'room-four');
  const g = await join('g', 'room-four');
  const gId = g.id;
  const fIdBefore = f.id;
  f.ws.sendText(JSON.stringify({ t: 'join', room: 'room-four', id: gId }));
  await sleep(200);
  check(
    'a peer cannot take the identity of another peer',
    f.id !== gId && g.id === gId,
    'f asked for ' + gId + ' and is ' + f.id,
  );
  check(
    'a peer that is refused another identity keeps its own',
    f.id === fIdBefore,
    fIdBefore + ' then ' + f.id,
  );
  const afterSteal = await join('after-steal', 'room-four');
  check(
    'the room still lists both peers',
    afterSteal.roster.includes(gId) && afterSteal.roster.includes(fIdBefore),
    afterSteal.roster.join(', '),
  );

  /* --- a frame that lies about its size --- */
  const liar = await rawClient(PORT);
  // A header that claims eight gigabytes, and no body to match it.
  // Without a cap the relay would sit there buffering for ever.
  liar.send(Buffer.from([0x81, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00]));
  await sleep(600);
  check(
    'a frame that lies about its size is refused',
    liar.closed,
    liar.closed ? 'the relay closed the connection' : 'the connection is still open',
  );
  liar.socket.destroy();

  /* --- a frame of the largest size the relay accepts --- */
  const big = await rawClient(PORT);
  big.sendFrame(0x1, Buffer.alloc(1024 * 1024, 0x41));
  await sleep(400);
  check(
    'a frame of the largest size the relay accepts is not refused',
    !big.closed,
    big.closed ? 'the relay closed the connection' : 'the connection is still open',
  );
  big.sendFrame(0x1, Buffer.from(JSON.stringify({ t: 'ping' })));
  await sleep(400);
  check(
    'the relay still answers after a frame of the largest size',
    big.frames.some(
      (f2) => f2.opcode === 0x1 && f2.payload.toString('utf8').includes('pong'),
    ),
    big.frames.length + ' frame(s) back',
  );
  big.socket.destroy();

  /* --- a peer that has stopped answering --- */
  const mute = await rawClient(PORT, { answerPings: false });
  await sleep(HEARTBEAT_MS * 4);
  check(
    'a peer that stops answering is dropped',
    mute.closed,
    mute.closed ? 'the relay closed the connection' : 'the connection is still open',
  );
  mute.socket.destroy();

  /* --- a peer that keeps answering --- */
  const alive = await rawClient(PORT);
  await sleep(HEARTBEAT_MS * 4);
  check(
    'a peer that keeps answering is kept',
    !alive.closed,
    alive.closed ? 'the relay closed the connection' : 'the connection is still open',
  );
  alive.socket.destroy();

  for (const client of [a, b, c, other, d, e, f, g, afterLeave, afterMove]) {
    try {
      client.ws.close();
    } catch {
      /* already gone */
    }
  }
  await sleep(150);
} catch (err) {
  failures++;
  console.log(
    '  FAIL  the relay did not behave: ' +
      (err instanceof Error ? err.message : String(err)),
  );
} finally {
  server.kill();
}

console.log('');
if (failures === 0) {
  console.log('The relay keeps the room, and says the right things about it.\n');
} else {
  console.log(failures + ' check(s) failed.\n');
  process.exitCode = 1;
}
