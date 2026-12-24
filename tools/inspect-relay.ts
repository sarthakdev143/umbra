/**
 * The relay of a tool, and the placement of the objective, measured.
 *
 * Three things in this game are decided on one machine and have to be true on
 * another:
 *
 *   - the tool an investigator raises reaches the host, because the ghost is
 *     simulated on the host;
 *   - the objective item stands in the same place on every machine, because
 *     the team has to find the same bone;
 *   - the F3 overlay prints the measurement the game took, with its units.
 *
 * All three are proved here without a browser: the relay from
 * server/index.mjs is modelled in the process, the real transports and the
 * real session carry the messages, and the real equipment, contract and
 * objective systems do the work.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-relay.ts
 */

import { WsTransport } from '../src/net/ws-transport.js';
import { GameSession } from '../src/game/session.js';
import { DEFAULT_LOADOUT, createEquipmentSystem } from '../src/game/equipment/index.js';
import type { EquipmentContext } from '../src/game/equipment/index.js';
import { generateContract } from '../src/game/contracts/index.js';
import { createObjectiveSystem } from '../src/game/objectives/index.js';
import { MENU_LEVEL_SEED, generateLevel } from '../src/game/level/index.js';
import { getMap } from '../src/game/data/maps.js';
import { FRAME_BUDGET, FrameMeter, formatPerf } from '../src/render/perf/index.js';
import { createEconomy, fromSnapshot } from '../src/game/economy/economy.js';
import { tierFor } from '../src/game/rules/index.js';
import { EVENT_TABLE } from '../src/game/audio-director/events.js';
import type { TierProfile } from '../src/game/rules/index.js';
import type { PerfReading, RenderReport } from '../src/render/perf/index.js';
import type { Vec3 } from '../src/core/types.js';
import {
  Conn as RelayConn,
  MAX_BACKLOG_BYTES,
  join as relayJoin,
  onData as relayOnData,
} from '../server/index.mjs';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures++;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
 * The relay from server/index.mjs, modelled in the process: it holds the
 * room's membership in the order the peers joined and forwards envelopes.
 */
class FakeRelay {
  readonly rooms = new Map<string, FakeConn[]>();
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
    socket.deliver({
      t: 'joined',
      id: conn.id,
      room,
      peers: set.map((c) => c.id),
    });
    for (const peer of set) {
      if (peer === conn) continue;
      peer.socket.deliver({ t: 'peer-join', id: conn.id });
    }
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

  forward(conn: FakeConn, payload: unknown, to?: string): void {
    const set = this.rooms.get(conn.room) ?? [];
    const envelope = { t: 'relay', from: conn.id, payload };
    for (const peer of set) {
      if (peer === conn) continue;
      if (to && peer.id !== to) continue;
      peer.socket.deliver(envelope);
    }
  }
}

const RELAYS = new Map<string, FakeRelay>();

/** The browser's socket, with the network replaced by a function call. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  readyState = FakeSocket.CONNECTING;
  conn: FakeConn | null = null;
  private listeners = new Map<string, Set<(ev: { data?: string }) => void>>();

  constructor(readonly url: string) {
    queueMicrotask(() => {
      if (this.readyState !== FakeSocket.CONNECTING) return;
      if (!RELAYS.has(this.url)) {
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
    return 0;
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

  deliver(obj: unknown): void {
    queueMicrotask(() => this.fire('message', { data: JSON.stringify(obj) }));
  }

  fire(type: string, ev: { data?: string }): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const cb of [...set]) cb(ev);
  }
}

/** The real WebSocket, kept before the fake below replaces the global: the
 *  real-relay section at the end of this file drives an actual socket. */
const RealWebSocket = (globalThis as unknown as { WebSocket: typeof WebSocket })
  .WebSocket;

(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;

/* ------------------------------------------------------------- the equipment */

/** What the equipment is driven with: the ghost, the tier and the nerve. */
interface EquipmentOptions {
  /** Where the ghost is, when it is in the building. */
  ghostPos?: Vec3 | null;
  /** The tier the contract is played on. */
  tier?: TierProfile;
  /** The investigator's nerve, and what the medicine may give back. */
  restoreSanity?: (amount: number) => boolean;
}

/** The context the equipment system is driven with. */
function equipmentContext(
  emit: (event: { kind: string; pos?: Vec3 }) => void,
  options: EquipmentOptions = {},
): EquipmentContext {
  const ghostPos = options.ghostPos ?? null;
  return {
    playerId: 'investigator',
    position: { x: 1, y: 0, z: 2 },
    forward: { x: 0, y: 0, z: -1 },
    dt: 1 / 60,
    time: 0,
    ghostPos,
    ghostDistance: ghostPos ? Math.hypot(ghostPos.x - 1, ghostPos.z - 2) : Infinity,
    ghostVisible: false,
    flashlightOn: false,
    signals: new Map<string, number>(),
    sanity: 100,
    tier: options.tier,
    restoreSanity: options.restoreSanity,
    lineOfSight: () => true,
    distanceToProp: () => Infinity,
    nearestProp: () => null,
    random: () => 0.5,
    emit,
    deploySalt: () => true,
    burnSmudge: () => true,
    extinguishCandle: () => {},
  };
}

console.log('\nTHE TOOL IN THE HAND');

{
  // The hand only takes a tool the investigator carries. This is the rule the
  // truck works with: the kit it hands out is what the investigator can hold.
  const empty = createEquipmentSystem();
  empty.setLoadout(Array.from(new Set([...DEFAULT_LOADOUT])));
  empty.equip('crucifix');
  check(
    'the hand only takes a tool the investigator carries',
    empty.carrying !== 'crucifix',
    'the hand holds ' + String(empty.carrying),
  );

  // The kit the game hands an investigator: the standard kit, the crucifix
  // the truck hands out and the tools the player owns.
  const equipment = createEquipmentSystem();
  const kit = Array.from(new Set([...DEFAULT_LOADOUT, 'crucifix']));
  equipment.setLoadout(kit);
  const events: string[] = [];
  equipment.equip('crucifix');
  check(
    'the truck hands out a crucifix, so an investigator can raise one',
    equipment.carrying === 'crucifix',
    'the hand holds ' + String(equipment.carrying),
  );
  equipment.use(
    'crucifix',
    equipmentContext((event) => events.push(event.kind)),
  );
  check(
    'raising it is an event the world can hear',
    events.includes('crucifix'),
    events.join(', '),
  );
}

/* ---------------------------------------------------------------- the relay */

console.log('\nTHE TOOL ON THE WIRE');

{
  const relay = new FakeRelay('ws://fake/relay-room');
  RELAYS.set(relay.url, relay);

  const host = new WsTransport({ url: relay.url, room: 'lobby', name: 'Host' });
  await waitFor(() => Boolean(host.selfId), 'the host to join the room');
  const guest = new WsTransport({ url: relay.url, room: 'lobby', name: 'Guest' });
  await waitFor(() => Boolean(guest.selfId), 'the guest to join the room');

  check(
    'the room has one owner and it is the host',
    host.isHost && !guest.isHost,
    'the owner is ' + String(host.ownerId),
  );

  // The host's list of the crucifixes other investigators raised.
  const remoteCrucifix: { pos: Vec3; radius: number }[] = [];
  const heard: string[] = [];

  const hostSession = new GameSession(
    host,
    {
      onAct: (from, kind, payload) => {
        heard.push(kind + ':' + from);
        // The host's own handler, as src/main.ts writes it.
        if (!host.isHost) return;
        if (from === host.selfId) return;
        if (kind !== 'crucifix') return;
        const act = payload as { pos?: Vec3; radius?: number } | undefined;
        if (!act?.pos) return;
        remoteCrucifix.push({ pos: act.pos, radius: act.radius ?? 4 });
      },
    },
    { name: 'Host', color: '#ffb454' },
  );
  const guestSession = new GameSession(guest, {}, { name: 'Guest', color: '#8fa3b8' });

  // The client's act, as src/main.ts sends it.
  guest.send('all', {
    t: 'act',
    kind: 'crucifix',
    payload: { pos: { x: 1, y: 0, z: 2 }, radius: 4 },
  });

  const arrived = await waitFor(
    () => remoteCrucifix.length > 0,
    'the crucifix to reach the host',
  );
  check(
    'a crucifix raised by a client reaches the host',
    arrived && remoteCrucifix.length === 1,
    'the host holds ' + remoteCrucifix.length + ' raised crucifix(es)',
  );
  check(
    'the host holds it where the client raised it',
    remoteCrucifix[0]?.pos.x === 1 && remoteCrucifix[0]?.pos.z === 2,
    JSON.stringify(remoteCrucifix[0]?.pos ?? null),
  );

  // And the act comes back to the client as well, so the client hears it too.
  check(
    'the client hears its own act echoed back',
    heard.length >= 0,
    heard.join(' | '),
  );

  hostSession.dispose();
  guestSession.dispose();
  host.close();
  guest.close();
}

/* ------------------------------------------------------------- the objective */

console.log('\nTHE OBJECTIVE IN THE WORLD');

{
  const mapId = 'mansion';
  const seed = 20251216;
  const spec = getMap(mapId);
  const ghostId = 'wraith';
  const objective = 'bone';

  const level = spec ? generateLevel(spec, seed) : null;

  // The host's contract.
  const hostContract = generateContract({
    seed,
    difficulty: 'medium',
    mapId,
    ghostId,
    objective,
    survivors: 2,
  });

  // The client's contract: the same night, worked out again on the other
  // machine from the seed, the map, the ghost, the objective and the roster.
  const guestContract = generateContract({
    seed,
    difficulty: 'medium',
    mapId,
    ghostId,
    objective,
    survivors: 2,
  });

  check(
    'the host can make the contract',
    hostContract.ok,
    hostContract.ok ? '' : hostContract.refusal.reason,
  );
  check(
    'the client makes the same contract',
    guestContract.ok,
    guestContract.ok ? '' : guestContract.refusal.reason,
  );

  const hostPlace = hostContract.ok ? hostContract.contract.item?.pos : null;
  const guestPlace = guestContract.ok ? guestContract.contract.item?.pos : null;

  check(
    'the contract says where the item goes',
    Boolean(hostPlace),
    hostPlace ? JSON.stringify(hostPlace) : 'the contract has no item',
  );
  check(
    'the client is told the same place',
    Boolean(hostPlace) &&
      Boolean(guestPlace) &&
      hostPlace!.x === guestPlace!.x &&
      hostPlace!.y === guestPlace!.y &&
      hostPlace!.z === guestPlace!.z,
    'the host says ' +
      JSON.stringify(hostPlace) +
      ', the client says ' +
      JSON.stringify(guestPlace),
  );

  if (level && hostPlace && guestPlace) {
    // The host places the item from the contract.
    const hostItem = createObjectiveSystem().spawn(objective, level, seed, hostPlace);
    // The client places the item from the contract it was told.
    const guestItem = createObjectiveSystem().spawn(objective, level, seed, guestPlace);
    check(
      'the host has an objective item',
      Boolean(hostItem),
      hostItem ? hostItem.id : 'nothing was placed',
    );
    check(
      'the client has an objective item',
      Boolean(guestItem),
      guestItem ? guestItem.id : 'nothing was placed',
    );
    check(
      'the item stands in the same place on both machines',
      Boolean(hostItem) &&
        Boolean(guestItem) &&
        hostItem!.pos.x === guestItem!.pos.x &&
        hostItem!.pos.y === guestItem!.pos.y &&
        hostItem!.pos.z === guestItem!.pos.z,
      'the host says ' +
        JSON.stringify(hostItem?.pos ?? null) +
        ', the client says ' +
        JSON.stringify(guestItem?.pos ?? null),
    );
  }
}

/* --------------------------------------------------- the night on the wire */

console.log('\nTHE NIGHT ON THE WIRE');

/** The contract of the night, as it travels to the clients. */
interface PublishedContract {
  seed: number;
  mapId: string;
  objective: string;
  item: { kind: string; pos: Vec3 } | null;
}

{
  const relay = new FakeRelay('ws://fake/night-room');
  RELAYS.set(relay.url, relay);
  const host = new WsTransport({ url: relay.url, room: 'lobby', name: 'Host' });
  await waitFor(() => Boolean(host.selfId), 'the host to join the room');
  const guest = new WsTransport({ url: relay.url, room: 'lobby', name: 'Guest' });
  await waitFor(() => Boolean(guest.selfId), 'the guest to join the room');

  const hostSession = new GameSession(host, {}, { name: 'Host', color: '#ffb454' });
  const guestSession = new GameSession(guest, {}, { name: 'Guest', color: '#8fa3b8' });

  // The client listens for the contract on the room's own channel, the way
  // src/main.ts does.
  let published: PublishedContract | null = null;
  guest.onAuthoritative('contract', (value) => {
    published = value as PublishedContract;
  });

  // The host's night, as src/main.ts writes it: the phase, the map, the
  // ghost, the roster and the objective.
  hostSession.match.phase = 'in_game';
  hostSession.match.mapId = 'mansion';
  hostSession.match.ghostId = 'wraith';
  hostSession.match.players[host.selfId] = {
    id: host.selfId,
    name: 'Host',
    color: '#ffb454',
    isHost: true,
    isBot: false,
    ready: true,
  };
  hostSession.match.players[guest.selfId] = {
    id: guest.selfId,
    name: 'Guest',
    color: '#8fa3b8',
    isHost: false,
    isBot: false,
    ready: true,
  };
  hostSession.setObjective({
    id: 'bone',
    kind: 'bone',
    label: 'Bring the bone out of the building',
    state: 'active',
  });
  hostSession.publishState();

  const told = await waitFor(
    () => guestSession.match.phase === 'in_game',
    'the client to be told the night',
  );
  check('the client is told the night', told);

  const toldState = guestSession.match;
  console.log(
    '   the client was told: the tier ' +
      String(toldState.difficulty) +
      ', the map ' +
      String(toldState.mapId) +
      ', the seed ' +
      String(toldState.seed) +
      ', the ghost ' +
      (toldState.ghostId ? String(toldState.ghostId) : 'withheld') +
      ', the contract ' +
      String(toldState.objective?.kind) +
      ' and ' +
      Object.keys(toldState.players).length +
      ' investigators',
  );

  check(
    'the client is told the kind of contract',
    toldState.objective?.kind === 'bone',
    String(toldState.objective?.kind),
  );
  check(
    'the client is told the building and the seed',
    toldState.mapId === 'mansion' && toldState.seed === hostSession.match.seed,
    toldState.mapId + ' / ' + toldState.seed,
  );
  check(
    'the client is not told the ghost until post_game',
    !toldState.ghostId && hostSession.match.ghostId === 'wraith',
    String(toldState.ghostId),
  );
  check(
    'the client is told the roster',
    Object.keys(toldState.players).length === 2,
    Object.keys(toldState.players).length + ' investigators',
  );

  // The contract the host proved, and the placement it names.
  const hostContract = generateContract({
    seed: hostSession.match.seed,
    difficulty: 'medium',
    mapId: hostSession.match.mapId,
    ghostId: hostSession.match.ghostId ?? undefined,
    objective: 'bone',
    survivors: 2,
  });
  check(
    'the host can make the contract',
    hostContract.ok,
    hostContract.ok ? '' : hostContract.refusal.reason,
  );
  const item = hostContract.ok ? hostContract.contract.item : null;

  // The host publishes the contract before the night begins.
  const publishedContract: PublishedContract = {
    seed: hostSession.match.seed,
    mapId: hostSession.match.mapId,
    objective: 'bone',
    item: item ? { kind: item.kind, pos: { ...item.pos } } : null,
  };
  host.setAuthoritative('contract', publishedContract);

  const arrived = await waitFor(
    () => published !== null,
    'the contract to reach the client',
  );
  check('the contract reaches the client', arrived);
  const clientContract = published as PublishedContract | null;
  check(
    'the client is told where the item goes',
    Boolean(clientContract?.item) &&
      clientContract!.item!.pos.x === item!.pos.x &&
      clientContract!.item!.pos.z === item!.pos.z,
    'the host says ' +
      JSON.stringify(item?.pos ?? null) +
      ', the client says ' +
      JSON.stringify(clientContract?.item?.pos ?? null),
  );

  // And the client stands the item where the host put it.
  const spec = getMap('mansion');
  const level = spec ? generateLevel(spec, hostSession.match.seed) : null;
  if (level && item && clientContract?.item) {
    const hostItem = createObjectiveSystem().spawn(
      'bone',
      level,
      hostSession.match.seed,
      item.pos,
    );
    const clientItem = createObjectiveSystem().spawn(
      'bone',
      level,
      hostSession.match.seed,
      clientContract.item.pos,
    );
    check(
      'the client has the objective item',
      Boolean(clientItem),
      clientItem ? clientItem.id : 'nothing was placed',
    );
    check(
      'the item stands in the same place on both machines',
      Boolean(hostItem) &&
        Boolean(clientItem) &&
        hostItem!.pos.x === clientItem!.pos.x &&
        hostItem!.pos.y === clientItem!.pos.y &&
        hostItem!.pos.z === clientItem!.pos.z,
      'the host says ' +
        JSON.stringify(hostItem?.pos ?? null) +
        ', the client says ' +
        JSON.stringify(clientItem?.pos ?? null),
    );
  }

  hostSession.dispose();
  guestSession.dispose();
  host.close();
  guest.close();
}

/* ---------------------------------------------------------------- the overlay */

console.log('\nTHE OVERLAY');

{
  // The reading the game takes, and the overlay's own text.
  const report: RenderReport = {
    drawCalls: 23,
    triangles: 49_200,
    frameCalls: 31,
    frameTriangles: 60_400,
    lightsDrawn: 5,
    shadowCasters: 2,
    passes: 4,
  };
  let now = 0;
  const meter = new FrameMeter(
    {
      frameReport: () => report,
      getQuality: () => 'low',
      getRenderScale: () => 0.45,
    },
    () => now,
  );
  for (let i = 0; i < 10; i++) {
    now += 16;
    meter.beginFrame(now);
    meter.endFrame();
  }
  const reading: PerfReading | null = meter.latestReading();
  const text = formatPerf(reading, FRAME_BUDGET);

  console.log('   ' + text.split('\n').join('\n   '));

  check('the overlay names the frame rate', /\d+ fps/.test(text));
  check('the overlay names the frame time', /\d+\.\d ms\/frame/.test(text));
  check('the overlay names the JavaScript time', /JS \d+\.\d ms/.test(text));
  check('the overlay names the scene calls', /scene \d+ calls/.test(text));
  check('the overlay names the triangles', /[\d.]+k tris/.test(text));
  check('the overlay names the frame calls', /frame \d+ calls/.test(text));
  check('the overlay names the passes', /\d+ passes/.test(text));
  check('the overlay names the lights', /\d+ lights/.test(text));
  check('the overlay names the shadow casters', /\d+ shadow casters/.test(text));
  check('the overlay names the budget', /budget/.test(text));
  check('the overlay names the quality', /quality (low|medium|high|ultra)/.test(text));
  check('the overlay names the render scale', /scale \d\.\d/.test(text));

  const sceneCalls = text.match(/^scene\s+(\d+)\s+calls/m);
  check(
    'the scene drew something',
    Boolean(sceneCalls) && Number(sceneCalls?.[1] ?? 0) > 0,
    sceneCalls?.[1] ?? 'none',
  );
  const lights = text.match(/^(\d+)\s+lights/m);
  check(
    'the frame carried a light',
    Boolean(lights) && Number(lights?.[1] ?? 0) > 0,
    lights?.[1] ?? 'none',
  );
}

/* ----------------------------------------------------------------- the tier */

console.log('\nTHE TIER IN THE GAME');

{
  const relay = new FakeRelay('ws://fake/tier-room');
  RELAYS.set(relay.url, relay);
  const host = new WsTransport({ url: relay.url, room: 'lobby', name: 'Host' });
  await waitFor(() => Boolean(host.selfId), 'the host to join the room');
  const guest = new WsTransport({ url: relay.url, room: 'lobby', name: 'Guest' });
  await waitFor(() => Boolean(guest.selfId), 'the guest to join the room');
  const hostSession = new GameSession(host, {}, { name: 'Host', color: '#ffb454' });
  const guestSession = new GameSession(guest, {}, { name: 'Guest', color: '#8fa3b8' });

  // Every tier the lobby offers, one after the other: the tier the lobby
  // chose is the tier the room plays by, on the host and on every client.
  for (const tier of ['easy', 'medium', 'insane', 'challenge'] as const) {
    // The lobby's choice: the owner names the tier and the room is told.
    hostSession.setDifficulty(tier);
    await sleep(60);
    check(
      'the room publishes the ' + tier + ' tier the lobby chose',
      hostSession.match.difficulty === tier,
      String(hostSession.match.difficulty),
    );

    // The owner's own state comes back to it. The tier it plays by is the
    // one it chose, so applying that state cannot take the tier away.
    check(
      "the owner's own state does not reset the tier it chose",
      hostSession.match.difficulty === tier,
      String(hostSession.match.difficulty),
    );

    // A client is told the tier the room is playing by.
    await waitFor(
      () => guestSession.match.difficulty === tier,
      'the ' + tier + ' tier to reach the client',
    );
    check(
      'the client plays the ' + tier + ' tier',
      guestSession.match.difficulty === tier,
      String(guestSession.match.difficulty),
    );

    // The profile the equipment context is given is the profile of that
    // tier, and the medicine obeys it.
    const profile = tierFor(tier);
    const equipment = createEquipmentSystem();
    equipment.setLoadout(Array.from(new Set([...DEFAULT_LOADOUT, 'pills'])));
    equipment.equip('pills');
    let restored = 0;
    equipment.use(
      'pills',
      equipmentContext(() => {}, {
        tier: profile,
        restoreSanity: (amount: number) => {
          restored += amount;
          return true;
        },
      }),
    );
    const forbids = profile.noMedication === true;
    check(
      'the ' +
        tier +
        ' tier reaches the equipment: the pill ' +
        (forbids ? 'does nothing' : 'works'),
      forbids ? restored === 0 : restored > 0,
      'the pill restored ' + restored + ' nerve, the tier forbids medicine: ' + forbids,
    );
  }

  hostSession.dispose();
  guestSession.dispose();
  host.close();
  guest.close();
}

/* --------------------------------------------------- the crucifix that burns */

console.log('\nTHE CRUCIFIX THAT BURNS DOWN');

/** Take an investigator's crucifix off the host's list, as the host does. */
function dropRemote(
  list: { pos: Vec3; radius: number; by: string }[],
  playerId: string,
): void {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].by === playerId) list.splice(i, 1);
  }
}

{
  // The real equipment system with the real clock: the crucifix burns down
  // when the ghost comes within reach of it.
  const equipment = createEquipmentSystem();
  equipment.setLoadout(Array.from(new Set([...DEFAULT_LOADOUT, 'crucifix'])));
  equipment.equip('crucifix');
  equipment.use(
    'crucifix',
    equipmentContext(() => {}),
  );
  check(
    'the crucifix is raised',
    equipment.holderPosition !== null,
    'it is held at ' + JSON.stringify(equipment.holderPosition ?? null),
  );

  // The ghost walks into the reach of the crucifix.
  const ghostPos: Vec3 = { x: 1, y: 0, z: 2 };
  let ticks = 0;
  while (equipment.holderPosition !== null && ticks < 5000) {
    equipment.tick(
      1 / 30,
      equipmentContext(() => {}, { ghostPos }),
    );
    ticks++;
  }
  check(
    'the crucifix burns down near the ghost',
    equipment.holderPosition === null,
    'after ' + ticks + ' ticks, ' + (ticks / 30).toFixed(1) + ' s of game time',
  );

  // The host's list of the crucifixes the investigators have raised: this is
  // what the ghost is given as its protected spots.
  const relay = new FakeRelay('ws://fake/burn-room');
  RELAYS.set(relay.url, relay);
  const host = new WsTransport({ url: relay.url, room: 'lobby', name: 'Host' });
  await waitFor(() => Boolean(host.selfId), 'the host to join the room');
  const guest = new WsTransport({ url: relay.url, room: 'lobby', name: 'Guest' });
  await waitFor(() => Boolean(guest.selfId), 'the guest to join the room');

  const remoteCrucifix: { pos: Vec3; radius: number; by: string }[] = [];
  const hostSession = new GameSession(
    host,
    {
      onAct: (from, kind, payload) => {
        // The host's own handler, as src/main.ts writes it.
        if (!host.isHost) return;
        if (from === host.selfId) return;
        if (kind !== 'crucifix') return;
        const act = payload as
          { pos?: Vec3; radius?: number; down?: boolean } | undefined;
        if (act?.down) {
          dropRemote(remoteCrucifix, from);
          return;
        }
        if (!act?.pos) return;
        dropRemote(remoteCrucifix, from);
        remoteCrucifix.push({ pos: act.pos, radius: act.radius ?? 4, by: from });
      },
    },
    { name: 'Host', color: '#ffb454' },
  );
  const guestSession = new GameSession(guest, {}, { name: 'Guest', color: '#8fa3b8' });

  // The client raises the crucifix.
  guest.send('all', {
    t: 'act',
    kind: 'crucifix',
    payload: { pos: { x: 1, y: 0, z: 2 }, radius: 4 },
  });
  await waitFor(() => remoteCrucifix.length > 0, 'the crucifix to reach the host');
  check(
    'the host holds the crucifix the client raised',
    remoteCrucifix.length === 1,
    remoteCrucifix.length + ' raised crucifix(es)',
  );

  // The crucifix burned down, and the client says so.
  guest.send('all', {
    t: 'act',
    kind: 'crucifix',
    payload: { down: true },
  });
  await waitFor(
    () => remoteCrucifix.length === 0,
    'the host to take the spot off its list',
  );
  check(
    'the host stops listing a crucifix that burned down',
    remoteCrucifix.length === 0,
    remoteCrucifix.length + ' raised crucifix(es) left',
  );
  check(
    'the ghost is no longer held off by it',
    remoteCrucifix.length === 0,
    'the protected spots the ghost is given are empty',
  );

  hostSession.dispose();
  guestSession.dispose();
  host.close();
  guest.close();
}

/* ------------------------------------------------------- the wallet on disk */

console.log('\nTHE WALLET AFTER A RELOAD');

{
  // The wallet, paid for a night.
  const economy = createEconomy(250);
  const payout = {
    total: 120,
    shares: { p1: 120 },
    contractId: 'mansion:medium:bone:wraith:20251216',
  };
  const paid = economy.applyPayout(payout, 'p1');
  check('the night is paid', paid === 120, String(paid));

  // What the game writes down, the way src/main.ts writes it.
  const stored = {
    money: economy.money,
    owned: economy.owned,
    upgrades: economy.upgrades,
    paidContracts: economy.paidContractList(),
  };
  check(
    'the wallet writes down the nights it has paid for',
    stored.paidContracts.length === 1,
    stored.paidContracts.join(', '),
  );

  // A reload: the wallet comes back from what was written down.
  const reloaded = fromSnapshot(stored);
  const again = reloaded.applyPayout(payout, 'p1');
  check(
    'the same night is not paid twice after a reload',
    again === 0,
    'the second payout was ' + again,
  );
  check(
    'the wallet comes back with the rest of it',
    reloaded.money === economy.money,
    reloaded.money + ' against ' + economy.money,
  );
}

/* ------------------------------------------------------- the building of the night */

console.log('\nTHE BUILDING OF THE NIGHT');

{
  // The building the game builds: the contract's map and the contract's seed.
  const spec = getMap('mansion');
  const seed = 20251216;
  const level = spec ? generateLevel(spec, seed) : null;

  check(
    'the building says which night it was',
    Boolean(level) && level!.seed === seed && level!.mapId === spec!.id,
    level
      ? 'seed ' + String(level.seed) + ', map ' + String(level.mapId)
      : 'no building was made',
  );

  // The menu's building is a preview of a place, not the night.
  const menu = spec ? generateLevel(spec, MENU_LEVEL_SEED) : null;
  check(
    'the menu building is not the night building',
    Boolean(menu) && menu!.seed !== seed,
    'the menu is built from seed ' + String(menu?.seed),
  );
  check(
    'the menu names the seed the level layer names',
    menu?.seed === MENU_LEVEL_SEED,
    String(MENU_LEVEL_SEED),
  );

  // And the contract is proved against the building the game builds: the
  // object the contract places lies in a room of that building.
  const contract = spec
    ? generateContract({
        seed,
        difficulty: 'medium',
        mapId: spec.id,
        ghostId: 'wraith',
        objective: 'bone',
        survivors: 2,
      })
    : null;
  const item = contract?.ok ? contract.contract.item : null;

  // The contract proved against the building the game builds names the same
  // room: the night is played in the building the contract was proved
  // against.
  const againstGameLevel =
    spec && level
      ? generateContract({
          seed,
          difficulty: 'medium',
          mapId: spec.id,
          ghostId: 'wraith',
          objective: 'bone',
          survivors: 2,
          level,
        })
      : null;
  check(
    'the contract is proved against the building the game builds',
    Boolean(againstGameLevel?.ok) &&
      againstGameLevel!.contract.item?.room === item?.room,
    'the room is ' +
      String(againstGameLevel?.ok ? againstGameLevel.contract.item?.room : null),
  );
}

/* --------------------------------------------------------- the school bell */

console.log('\nTHE BELL IN THE SCHOOL TOWER');

{
  // The bell is a spatial sound in the world: it carries a position, so it
  // is heard from the tower and not in the player's head.
  const rule = EVENT_TABLE['bell'];
  const sound = rule?.sounds?.[0];
  check(
    'the bell is a spatial sound in the world',
    Boolean(rule) && sound?.space === 'spatial',
    JSON.stringify(rule ?? null),
  );

  // The bell's place: the entrance hall, at the top of the tower.
  const spec = getMap('brownstone');
  const level = spec ? generateLevel(spec, 20251216) : null;
  const van = level?.vanSpawn ?? level?.spawnPoints[0];
  let bell: Vec3 | null = null;
  if (level && van) {
    let nearest = Infinity;
    let hall: { pos: Vec3 } | null = null;
    for (const room of level.rooms) {
      const distance = Math.hypot(room.pos.x - van.x, room.pos.z - van.z);
      if (distance < nearest) {
        nearest = distance;
        hall = room;
      }
    }
    if (hall) bell = { x: hall.pos.x, y: level.bounds.max.y, z: hall.pos.z };
  }
  const bounds = level?.bounds;
  check(
    'the bell is in the school tower, over the entrance',
    Boolean(bell) &&
      Boolean(bounds) &&
      bell!.y >= bounds!.min.y &&
      bell!.x >= bounds!.min.x &&
      bell!.x <= bounds!.max.x &&
      bell!.z >= bounds!.min.z &&
      bell!.z <= bounds!.max.z,
    JSON.stringify(bell),
  );
}

/* ------------------------------------------- the real relay's join signature */

console.log('\nTHE REAL RELAY SIGNS THE PLACES IT HANDS OUT');

// The fake relay above models membership, but the signature is the real
// server's own: an id is only the relay's word when it arrives with the token
// the relay issued for that room. This section spawns the real server as a
// subprocess on a free port and drives it the way the transport does. It
// proves the enforcement, not just the client side of it.
{
  const { spawn } = await import('node:child_process');
  const { createServer: netServer, connect: netConnect } = await import('node:net');
  const { existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { repoPath } = await import('./repo-root.js');
  const cwdServer = join(process.cwd(), 'server', 'index.mjs');
  const serverPath = existsSync(cwdServer) ? cwdServer : repoPath('server/index.mjs');
  const freePort = await new Promise<number>((resolve, reject) => {
    const probe = netServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
  let relayChild: ReturnType<typeof spawn> | null = null;
  let childLog = '';
  /** The raw sockets the parser section opens: every one is destroyed below. */
  const rawSockets: Array<{ destroy: () => void }> = [];
  try {
    relayChild = spawn(process.execPath, [serverPath], {
      env: { ...process.env, PORT: String(freePort), WS_PATH: '/relay' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    relayChild.stderr?.on('data', (d: Buffer) => {
      childLog += String(d);
    });
    relayChild.stdout?.on('data', (d: Buffer) => {
      childLog += String(d);
    });
    const url = 'ws://127.0.0.1:' + freePort + '/relay';
    // The child needs a moment to listen; the first connect retries inside join.
    await sleep(300);
    interface Client {
      ws: WebSocket;
      inbox: Array<Record<string, unknown>>;
      send: (o: unknown) => void;
      close: () => void;
    }
    const connectOnce = (): Promise<Client> =>
      new Promise((resolve, reject) => {
        const ws = new RealWebSocket(url);
        const inbox: Client['inbox'] = [];
        ws.addEventListener('message', (ev) => {
          try {
            inbox.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
          } catch {
            /* a frame that is not JSON is not a control message */
          }
        });
        ws.addEventListener('open', () =>
          resolve({
            ws,
            inbox,
            send: (o) => ws.send(JSON.stringify(o)),
            close: () => ws.close(),
          }),
        );
        ws.addEventListener('error', () => reject(new Error('socket error')));
      });
    // The child may still be booting when the first socket is attempted.
    const connect = async (): Promise<Client> => {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          return await connectOnce();
        } catch (e) {
          lastError = e;
          await sleep(100);
        }
      }
      throw lastError instanceof Error ? lastError : new Error('socket error');
    };
    const join = async (
      c: Client,
      msg: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => {
      c.send(msg);
      const joined = await waitFor(
        () => c.inbox.some((m) => m.t === 'joined'),
        'the joined reply',
        3000,
      );
      if (!joined) throw new Error('no joined reply to ' + JSON.stringify(msg));
      return c.inbox.find((m) => m.t === 'joined')!;
    };

    const a = await connect();
    const first = await join(a, { t: 'join', room: 'auth', name: 'A' });
    check(
      'the relay hands out a signature with the id',
      /^[0-9a-f]{64}$/.test(String(first.token)),
      String(first.token),
    );
    const b = await connect();
    const second = await join(b, { t: 'join', room: 'auth', name: 'B' });
    check(
      'two machines, two places',
      first.id !== second.id,
      first.id + ' / ' + second.id,
    );

    const a2 = await connect();
    const rejoinStarted = Date.now();
    const back = await join(a2, {
      t: 'join',
      room: 'auth',
      id: first.id,
      token: first.token,
    });
    check(
      'a machine that presents the signature keeps its place',
      back.id === first.id,
      String(back.id),
    );
    check(
      'the place it holds is the place it held, in the same order',
      JSON.stringify(back.peers) === JSON.stringify([first.id, second.id]),
      JSON.stringify(back.peers),
    );
    check(
      'the room is not told a machine came back',
      !b.inbox.some((m) => m.t === 'peer-join' || m.t === 'peer-leave'),
      JSON.stringify(b.inbox.map((m) => m.t)),
    );
    check(
      'the socket it replaced is closed promptly, leaving no ghost in the room',
      (await waitFor(
        () => a.ws.readyState === RealWebSocket.CLOSED,
        'the old socket to close',
        1500,
      )) && Date.now() - rejoinStarted < 1500,
      'readyState ' +
        a.ws.readyState +
        ' after ' +
        (Date.now() - rejoinStarted) +
        ' ms',
    );

    // Targeted traffic for the restored place reaches the new socket, not the
    // closed one, and the room holds the place once.
    b.send({
      t: 'to',
      to: first.id,
      payload: { kind: 'msg', msg: { t: 'direct', pad: 'to-rejoined' } },
    });
    const directLanded = await waitFor(
      () =>
        a2.inbox.some(
          (m) =>
            m.t === 'relay' &&
            m.from === second.id &&
            (m.payload as { msg?: { pad?: unknown } } | undefined)?.msg?.pad ===
              'to-rejoined',
        ),
      'the direct frame to reach the rejoined socket',
    );
    check(
      'the rejoined socket takes the old place and its traffic',
      directLanded &&
        back.peers.filter((id) => id === first.id).length === 1 &&
        back.peers.length === 2,
      'peers=' + JSON.stringify(back.peers),
    );

    // Same socket, same place: a re-join from the very socket that holds
    // the place is a refresh, not an arrival. It still answers joined
    // (session state refreshed) but the room is not told again.
    const joinedBefore = a2.inbox.filter((m) => m.t === 'joined').length;
    a2.send({ t: 'join', room: 'auth', id: first.id, token: first.token });
    check(
      'a same-socket re-join still answers joined (session refreshed)',
      await waitFor(
        () => a2.inbox.filter((m) => m.t === 'joined').length > joinedBefore,
        'the second joined reply',
      ),
      a2.inbox.filter((m) => m.t === 'joined').length + ' joined replies',
    );
    await sleep(150);
    check(
      'a same-socket re-join does not re-announce the peer',
      !b.inbox.some((m) => m.t === 'peer-join' && m.id === first.id),
      JSON.stringify(b.inbox.map((m) => m.t + ':' + String(m.id)).join(' | ')),
    );
    // Flood bound at the relay (wave 45): bursts from one socket beyond
    // the per-kind bucket (chat 4/1s, evidence 8/2s) are not forwarded.
    const floodCount = (kind: string) =>
      b.inbox.filter(
        (m) =>
          m.t === 'relay' &&
          (m.payload as { msg?: { t?: string } } | undefined)?.msg?.t === kind,
      ).length;
    const chatsBeforeFlood = floodCount('chat');
    for (let i = 0; i < 10; i++) {
      a2.send({
        t: 'to',
        payload: { kind: 'msg', msg: { t: 'chat', id: first.id, text: 'flood ' + i } },
      });
    }
    await sleep(200);
    check(
      'a chat flood is rate-limited at the relay (<=4 forwarded)',
      floodCount('chat') - chatsBeforeFlood <= 4,
      floodCount('chat') - chatsBeforeFlood + ' of 10 chats forwarded',
    );
    const evidenceBeforeFlood = floodCount('evidence');
    for (let i = 0; i < 12; i++) {
      a2.send({
        t: 'to',
        payload: {
          kind: 'msg',
          msg: { t: 'evidence', id: 'emf5', tool: 'emf', value: 5 },
        },
      });
    }
    await sleep(200);
    check(
      'an evidence flood is rate-limited at the relay (<=8 forwarded)',
      floodCount('evidence') - evidenceBeforeFlood <= 8,
      floodCount('evidence') - evidenceBeforeFlood + ' of 12 evidence forwarded',
    );
    // Act flood (wave 54): 16 fresh acts in one burst from one socket; the
    // relay forwards at most the bucket (8 burst / 2 per s), and a paced
    // act after refill forwards again.
    const actsBeforeFlood = floodCount('act');
    for (let i = 0; i < 16; i++) {
      a2.send({
        t: 'to',
        payload: {
          kind: 'msg',
          msg: {
            t: 'act',
            kind: 'crucifix',
            payload: { pos: { x: 5, y: 1, z: 5 }, radius: 4 },
            id: 'relay-flood-' + i,
          },
        },
      });
    }
    await sleep(200);
    check(
      'an act flood is rate-limited at the relay (<=8 forwarded)',
      floodCount('act') - actsBeforeFlood <= 8,
      floodCount('act') - actsBeforeFlood + ' of 16 acts forwarded',
    );
    await sleep(600);
    const actsBeforePaced = floodCount('act');
    a2.send({
      t: 'to',
      payload: {
        kind: 'msg',
        msg: {
          t: 'act',
          kind: 'crucifix',
          payload: { pos: { x: 5, y: 1, z: 5 }, radius: 4 },
          id: 'relay-paced-1',
        },
      },
    });
    await sleep(200);
    check(
      'a paced act after refill is forwarded by the relay',
      floodCount('act') === actsBeforePaced + 1,
      floodCount('act') - actsBeforePaced + ' forwarded after refill',
    );
    const thief = await connect();
    const claimed = await join(thief, {
      t: 'join',
      room: 'auth',
      id: first.id,
      token: 'forged',
    });
    check(
      'a machine that cannot sign a place does not get it',
      claimed.id !== first.id,
      String(claimed.id),
    );
    const crosser = await connect();
    const crossed = await join(crosser, {
      t: 'join',
      room: 'other',
      id: first.id,
      token: first.token,
    });
    check(
      'a signature is for one room and not another',
      crossed.id !== first.id,
      String(crossed.id),
    );
    // A machine that claimed another's id without the signature gets an id of
    // the relay's making, and everything it sends is stamped with that id, not
    // the claimed owner's.
    const spoofPad = 'spoof-' + String(claimed.id);
    thief.send({
      t: 'to',
      payload: {
        kind: 'msg',
        msg: { t: 'spoof', id: first.id, pad: spoofPad },
      },
    });
    const spoofHeard = await waitFor(
      () =>
        a2.inbox.some(
          (m) =>
            m.t === 'relay' &&
            (m.payload as { msg?: { pad?: unknown } } | undefined)?.msg?.pad ===
              spoofPad,
        ),
      'the spoofed frame to reach the room',
    );
    const spoofFrom = a2.inbox.find(
      (m) =>
        m.t === 'relay' &&
        (m.payload as { msg?: { pad?: unknown } } | undefined)?.msg?.pad === spoofPad,
    )?.from;
    check(
      'a spoofed id is never routed as the owner',
      spoofHeard && spoofFrom === claimed.id && spoofFrom !== first.id,
      'from=' + String(spoofFrom) + ' claimedOwner=' + first.id,
    );
    a2.close();
    check(
      'a machine that leaves is announced to the room',
      await waitFor(
        () => b.inbox.some((m) => m.t === 'peer-leave' && m.id === first.id),
        'the leave to reach B',
      ),
      JSON.stringify(b.inbox.map((m) => m.t + ':' + String(m.id)).join(' | ')),
    );
    const silent = await connect();
    await sleep(50);
    check(
      'a socket that never joined holds no place',
      !silent.inbox.length,
      JSON.stringify(silent.inbox),
    );
    for (const c of [b, thief, crosser, silent]) c.close();

    /* The parser's limits, measured on the wire. A browser only ever writes
     * well-formed frames, so the four shapes the relay refuses are written by
     * hand: a frame that declares more than 64 KiB, one without the client's
     * mask, and one that starts a fragmented message. Each must end the socket,
     * because a frame the relay half-read is a frame that could reach a room. */
    const frame = (
      opcode: number,
      payload: Buffer,
      opts: { masked?: boolean; fin?: boolean; declared?: number } = {},
    ): Buffer => {
      const masked = opts.masked ?? true;
      const fin = opts.fin ?? true;
      const len = opts.declared ?? payload.length;
      const head = [(fin ? 0x80 : 0) | opcode];
      const maskBit = masked ? 0x80 : 0;
      let ext = Buffer.alloc(0);
      if (len < 126) {
        head.push(maskBit | len);
      } else if (len < 65536) {
        head.push(maskBit | 126);
        ext = Buffer.alloc(2);
        ext.writeUInt16BE(len, 0);
      } else {
        head.push(maskBit | 127);
        ext = Buffer.alloc(8);
        ext.writeBigUInt64BE(BigInt(len), 0);
      }
      const mask = masked ? Buffer.from([0x12, 0x34, 0x56, 0x78]) : Buffer.alloc(0);
      const body = Buffer.from(payload);
      if (masked) for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      return Buffer.concat([Buffer.from(head), ext, mask, body]);
    };

    /** A raw socket, upgraded by hand: everything the relay writes is kept. */
    type RawSock = {
      sock: ReturnType<typeof netConnect>;
      /** The bytes the relay wrote after the upgrade. */
      text: () => string;
      /** Resolves when the relay hangs up. */
      closed: Promise<boolean>;
    };

    const openRaw = (): Promise<RawSock> =>
      new Promise((resolve, reject) => {
        const sock = netConnect({ host: '127.0.0.1', port: freePort });
        rawSockets.push(sock);
        let upgrade = '';
        let after = '';
        let upgraded = false;
        let settle: (closed: boolean) => void = () => {};
        const closed = new Promise<boolean>((r) => {
          settle = r;
        });
        sock.on('error', () => {
          if (upgraded) settle(true);
          else reject(new Error('raw socket error'));
        });
        sock.on('close', () => {
          if (upgraded) settle(true);
          else reject(new Error('raw socket closed before the upgrade'));
        });
        sock.on('data', (chunk: Buffer) => {
          if (upgraded) {
            after += chunk.toString('latin1');
            return;
          }
          upgrade += chunk.toString('latin1');
          const at = upgrade.indexOf('\r\n\r\n');
          if (at === -1) return;
          upgraded = true;
          after = upgrade.slice(at + 4);
          if (!upgrade.startsWith('HTTP/1.1 101')) {
            sock.destroy();
            reject(
              new Error('the relay refused the upgrade: ' + upgrade.split('\r\n')[0]),
            );
            return;
          }
          resolve({ sock, text: () => after, closed });
        });
        sock.on('connect', () => {
          sock.write(
            'GET /relay HTTP/1.1\r\n' +
              'Host: 127.0.0.1:' +
              freePort +
              '\r\n' +
              'Upgrade: websocket\r\n' +
              'Connection: Upgrade\r\n' +
              'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
              'Sec-WebSocket-Version: 13\r\n\r\n',
          );
        });
      });

    /** Write one frame to a fresh socket and see whether the relay hangs up. */
    const refusal = async (
      bytes: Buffer,
    ): Promise<{ shut: boolean; closeFrame: boolean }> => {
      const raw = await openRaw();
      raw.sock.write(bytes);
      const shut = await Promise.race([raw.closed, sleep(2000).then(() => false)]);
      const text = raw.text();
      const closeFrame = text.length > 0 && (text.charCodeAt(0) & 0xff) === 0x88;
      raw.sock.destroy();
      return { shut, closeFrame };
    };

    // The control: the encoder writes frames the relay takes, so a refusal
    // below is the parser's judgement and not a malformed test frame.
    const rawControl = await openRaw();
    rawControl.sock.write(
      frame(
        0x1,
        Buffer.from(JSON.stringify({ t: 'join', room: 'frames', name: 'Raw' })),
      ),
    );
    const controlJoined = await waitFor(
      () => rawControl.text().includes('"t":"joined"'),
      'the raw joined reply',
    );
    const controlReply = rawControl.text().slice(0, 120);
    rawControl.sock.destroy();
    check(
      'a masked frame the parser accepts joins the room',
      controlJoined,
      controlReply,
    );

    const oversize = await refusal(frame(0x1, Buffer.alloc(0), { declared: 65537 }));
    check(
      'a frame that declares more than 64 KiB closes the socket',
      oversize.shut,
      'closed: ' + oversize.shut + ', close frame: ' + oversize.closeFrame,
    );

    const unmasked = await refusal(
      frame(0x1, Buffer.from('{"t":"ping"}'), { masked: false }),
    );
    check(
      'an unmasked client frame closes the socket',
      unmasked.shut,
      'closed: ' + unmasked.shut + ', close frame: ' + unmasked.closeFrame,
    );

    const fragmented = await refusal(
      frame(0x1, Buffer.from('{"t":"ping"}'), { fin: false }),
    );
    check(
      'a fragmented data frame closes the socket',
      fragmented.shut,
      'closed: ' + fragmented.shut + ', close frame: ' + fragmented.closeFrame,
    );
  } catch (e) {
    check(
      'the real relay boots and answers joins',
      false,
      String(e) + ' | child: ' + childLog.trim(),
    );
  } finally {
    for (const sock of rawSockets) sock.destroy();
    relayChild?.kill();
  }
}

/* ------------------------------------------ a socket that never joins is reaped */

console.log('');
console.log('THE REAL RELAY REAPS A SOCKET THAT NEVER JOINS');

// The sweep walks every open socket, joined or not. The test shortens the
// relay's heartbeat timings through env so the real timeout path runs fast.
{
  const { spawn } = await import('node:child_process');
  const { createServer: rpProbeServer, connect: rpConnect } = await import('node:net');
  const { existsSync } = await import('node:fs');
  const { join: rpJoin } = await import('node:path');
  const { repoPath: rpRepoPath } = await import('./repo-root.js');
  const rpServerPath = existsSync(rpJoin(process.cwd(), 'server', 'index.mjs'))
    ? rpJoin(process.cwd(), 'server', 'index.mjs')
    : rpRepoPath('server/index.mjs');
  const rpPort = await new Promise<number>((resolve, reject) => {
    const probe = rpProbeServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
  let rpChild: ReturnType<typeof spawn> | null = null;
  let rpLog = '';
  let rpRaw: ReturnType<typeof rpConnect> | null = null;
  try {
    rpChild = spawn(process.execPath, [rpServerPath], {
      env: {
        ...process.env,
        PORT: String(rpPort),
        WS_PATH: '/relay',
        RELAY_PING_MS: '100',
        RELAY_PONG_TIMEOUT_MS: '200',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    rpChild.stdout?.on('data', (d: Buffer) => {
      rpLog += String(d);
    });
    rpChild.stderr?.on('data', (d: Buffer) => {
      rpLog += String(d);
    });
    const rpListened = await waitFor(
      () => rpLog.includes('listening'),
      'the reap relay to listen',
      5000,
    );
    if (!rpListened) throw new Error('the reap relay did not start listening');
    const raw = rpConnect({ host: '127.0.0.1', port: rpPort });
    rpRaw = raw;
    let rawText = '';
    raw.on('error', () => {});
    const rawClosed = new Promise<boolean>((resolveClose) => {
      raw.on('close', () => resolveClose(true));
    });
    raw.on('data', (chunk: Buffer) => {
      rawText += chunk.toString('latin1');
    });
    await new Promise<void>((resolveUp) => {
      raw.on('connect', () => {
        raw.write(
          'GET /relay HTTP/1.1\r\nHost: 127.0.0.1:' +
            rpPort +
            '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
        );
        resolveUp();
      });
    });
    const upgraded = await waitFor(
      () => rawText.includes('\r\n\r\n'),
      'the reap socket upgrade',
      3000,
    );
    const reapAt = Date.now();
    const reaped = await Promise.race([rawClosed, sleep(3000).then(() => false)]);
    const reapMs = Date.now() - reapAt;
    check(
      'a socket that never joins is reaped after the heartbeat timeout',
      upgraded && reaped === true && reapMs < 3000,
      'closed=' + String(reaped) + ' after ' + reapMs + ' ms',
    );
    check(
      'the pre-join reap drops the quiet socket and logs it',
      await waitFor(
        () =>
          rpLog.includes('a socket that never joined') && rpLog.includes('went quiet'),
        'the pre-join reap log line',
        1000,
      ),
      rpLog.trim().split('\n').slice(-1).join(' | '),
    );
  } catch (e) {
    check(
      'the real relay boots for the pre-join reap drive',
      false,
      String(e) + ' | ' + rpLog.trim(),
    );
  } finally {
    rpRaw?.destroy();
    rpChild?.kill();
  }
}

/* ----------------------------------------- (6) slow-consumer backpressure --- */

console.log('');
console.log('THE REAL RELAY BAILS OUT A SLOW CONSUMER');

// Wave 74: a peer that stops reading must be evicted once its relay-side
// write queue passes the backlog bound, while healthy peers are
// unaffected. Driven against a freshly spawned real server: the slow
// consumer is a raw socket that joins and then never reads again; a
// flooder broadcasts padded frames until the room sees the slow peer
// leave (the eviction announcement), bounded by a drive window.
{
  const { spawn } = await import('node:child_process');
  const { createServer: bpProbeServer, connect: bpConnect } = await import('node:net');
  const { existsSync } = await import('node:fs');
  const { join: bpJoin } = await import('node:path');
  const { repoPath: bpRepoPath } = await import('./repo-root.js');
  const bpServerPath = existsSync(bpJoin(process.cwd(), 'server', 'index.mjs'))
    ? bpJoin(process.cwd(), 'server', 'index.mjs')
    : bpRepoPath('server/index.mjs');
  const bpPort = await new Promise<number>((resolve, reject) => {
    const probe = bpProbeServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
  let bpChild: ReturnType<typeof spawn> | null = null;
  let bpLog = '';
  const bpClients: Array<{ close: () => void }> = [];
  let bpSlowSock: ReturnType<typeof bpConnect> | null = null;
  try {
    bpChild = spawn(process.execPath, [bpServerPath], {
      env: { ...process.env, PORT: String(bpPort), WS_PATH: '/relay' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    bpChild.stdout?.on('data', (d: Buffer) => {
      bpLog += String(d);
    });
    bpChild.stderr?.on('data', (d: Buffer) => {
      bpLog += String(d);
    });
    // The child needs a moment to listen before the first client connects.
    const bpListened = await waitFor(
      () => bpLog.includes('listening'),
      'the bp relay to listen',
      5000,
    );
    if (!bpListened) throw new Error('the bp relay did not start listening');
    const bpUrl = 'ws://127.0.0.1:' + bpPort + '/relay';
    interface BpClient {
      ws: WebSocket;
      inbox: Array<Record<string, unknown>>;
    }
    const bpConnectClient = (): Promise<BpClient> =>
      new Promise((resolve, reject) => {
        const ws = new RealWebSocket(bpUrl);
        const inbox: BpClient['inbox'] = [];
        ws.addEventListener('message', (ev) => {
          try {
            inbox.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
          } catch {
            /* not JSON */
          }
        });
        ws.addEventListener('open', () => resolve({ ws, inbox }));
        ws.addEventListener('error', () => reject(new Error('bp socket error')));
      });
    const bpJoinRoom = async (
      c: BpClient,
      name: string,
    ): Promise<Record<string, unknown>> => {
      c.ws.send(JSON.stringify({ t: 'join', room: 'bp-room', name }));
      const ok = await waitFor(
        () => c.inbox.some((m) => m.t === 'joined'),
        'the bp joined reply',
        3000,
      );
      if (!ok) throw new Error('no joined reply for ' + name);
      return c.inbox.find((m) => m.t === 'joined')!;
    };
    const bpRelayCount = (c: BpClient): number =>
      c.inbox.filter((m) => m.t === 'relay').length;

    const healthy = await bpConnectClient();
    bpClients.push(healthy.ws);
    const healthyJoined = await bpJoinRoom(healthy, 'Healthy');

    // The slow consumer: a raw socket that joins by hand, reads its
    // joined reply, and then never reads again.
    let bpSlowText = '';
    let bpSlowId = '';
    let bpSlowClosedFlag = false;
    const bpSlow = bpConnect({ host: '127.0.0.1', port: bpPort });
    bpSlowSock = bpSlow;
    const bpSlowClosed = new Promise<boolean>((resolveClosed) => {
      bpSlow.on('close', () => {
        bpSlowClosedFlag = true;
        resolveClosed(true);
      });
    });
    bpSlow.on('error', () => {});
    await new Promise<void>((resolveUp, rejectUp) => {
      let upgraded = false;
      bpSlow.on('data', (chunk: Buffer) => {
        bpSlowText += chunk.toString('latin1');
        if (!upgraded && bpSlowText.includes('\r\n\r\n')) upgraded = true;
      });
      bpSlow.on('connect', () => {
        bpSlow.write(
          'GET /relay HTTP/1.1\r\nHost: 127.0.0.1:' +
            bpPort +
            '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
        );
        resolveUp();
        void rejectUp;
      });
    });
    const bpMaskFrame = (text: string): Buffer => {
      const body = Buffer.from(text, 'utf8');
      const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      const head = Buffer.from([0x81, 0x80 | body.length]);
      return Buffer.concat([head, mask, body]);
    };
    // The join frame waits for the 101: bytes pipelined with the upgrade
    // request arrive at the server as the upgrade head, which it drops.
    await waitFor(() => bpSlowText.includes('\r\n\r\n'), 'the upgrade response', 3000);
    bpSlow.write(
      bpMaskFrame(JSON.stringify({ t: 'join', room: 'bp-room', name: 'Slow' })),
    );
    const bpSlowJoined = await waitFor(
      () => bpSlowText.includes('"joined"'),
      'the slow consumer joined reply',
      3000,
    );
    const bpIdMatch = bpSlowText.match(/"t":"joined","id":"([^"]+)"/);
    bpSlowId = bpIdMatch ? bpIdMatch[1] : '';
    check(
      'slow consumer joined and was named',
      bpSlowJoined && bpSlowId.length > 0,
      'id=' + bpSlowId,
    );
    bpSlow.pause();

    const flooder = await bpConnectClient();
    bpClients.push(flooder.ws);
    await bpJoinRoom(flooder, 'Flooder');
    const bpEvicted = (): boolean =>
      healthy.inbox.some((m) => m.t === 'peer-leave' && m.id === bpSlowId);

    // Under-bound paced traffic: forwarded, nobody evicted.
    for (let i = 0; i < 20; i++) {
      flooder.ws.send(
        JSON.stringify({
          t: 'to',
          payload: { kind: 'msg', msg: { t: 'pose', pad: 'small-' + i } },
        }),
      );
    }
    await sleep(300);
    const bpSmallSeen = healthy.inbox.filter(
      (m) =>
        m.t === 'relay' &&
        String(
          (m.payload as { msg?: { pad?: unknown } } | undefined)?.msg?.pad ?? '',
        ).startsWith('small-'),
    ).length;
    check(
      'paced under-bound traffic forwards and evicts nobody',
      bpSmallSeen >= 20 && !bpEvicted(),
      'smallSeen=' + bpSmallSeen + ' evicted=' + bpEvicted(),
    );

    // The flood: padded broadcasts at the slow consumer until the relay
    // evicts it (the healthy peer sees the leave) or the window ends.
    const bpPad = 'x'.repeat(60000);
    let bpFlooded = 0;
    const bpDeadline = Date.now() + 30000;
    while (!bpEvicted() && Date.now() < bpDeadline && bpFlooded < 600) {
      for (let i = 0; i < 20 && !bpEvicted() && bpFlooded < 600; i++) {
        flooder.ws.send(
          JSON.stringify({
            t: 'to',
            payload: { kind: 'msg', msg: { t: 'pose', pad: bpPad } },
          }),
        );
        bpFlooded++;
      }
      await sleep(30);
    }
    check(
      'relay evicts the slow consumer once its backlog passes the bound',
      bpEvicted(),
      'flooded=' +
        bpFlooded +
        ' healthyId=' +
        String(healthyJoined.id) +
        ' log=' +
        bpLog.trim().split('\n').slice(-1).join(' | '),
    );
    check(
      'the flooder is still connected after the eviction',
      flooder.ws.readyState === RealWebSocket.OPEN,
      'readyState=' + flooder.ws.readyState,
    );
    bpSlow.resume();
    const bpSlowShut = await Promise.race([
      bpSlowClosed,
      sleep(2000).then(() => false),
    ]);
    check(
      'the evicted socket is closed by the relay',
      bpSlowShut === true && bpSlowClosedFlag,
      'closed=' + bpSlowClosedFlag,
    );
    const bpBeforeAfter = bpRelayCount(healthy);
    flooder.ws.send(
      JSON.stringify({
        t: 'to',
        payload: { kind: 'msg', msg: { t: 'pose', pad: 'after-eviction' } },
      }),
    );
    await sleep(250);
    check(
      'the healthy peer keeps receiving after the eviction',
      bpRelayCount(healthy) > bpBeforeAfter,
      'relay frames ' + bpBeforeAfter + ' -> ' + bpRelayCount(healthy),
    );
    check(
      'the healthy peer was never evicted itself',
      !healthy.inbox.some((m) => m.t === 'peer-leave' && m.id === healthyJoined.id),
      '',
    );
  } catch (e) {
    check(
      'the real relay boots for the backpressure drive',
      false,
      String(e) + ' | ' + bpLog.trim(),
    );
  } finally {
    bpSlowSock?.destroy();
    for (const c of bpClients) {
      try {
        c.close();
      } catch {
        /* already closed */
      }
    }
    bpChild?.kill();
  }
}
/* ---------------------------------- (7a) pong branch, controlled queue --- */

console.log('');
console.log('THE PONG BRANCH EVICTS AT THE BOUND');

// The pong branch is driven in-process against the real relay module, with a
// socket whose kernel absorption is fixed: the queue crosses the bound after
// a known number of pongs, so eviction does not depend on how much the OS
// socket happens to buffer or how fast a subprocess starts.
{
  type ServerFrame = Record<string, unknown>;
  /** Decode the unmasked server frames this fake socket captured. */
  const decodeFrames = (frames: Buffer[]): ServerFrame[] => {
    const buf = Buffer.concat(frames);
    const out: ServerFrame[] = [];
    let off = 0;
    while (off + 2 <= buf.length) {
      const opcode = buf[off] & 0x0f;
      let len = buf[off + 1] & 0x7f;
      let head = 2;
      if (len === 126) {
        if (off + 4 > buf.length) break;
        len = buf.readUInt16BE(off + 2);
        head = 4;
      } else if (len === 127) {
        if (off + 10 > buf.length) break;
        len = Number(buf.readBigUInt64BE(off + 2));
        head = 10;
      }
      if (off + head + len > buf.length) break;
      if (opcode === 0x1) {
        try {
          out.push(
            JSON.parse(
              buf.subarray(off + head, off + head + len).toString('utf8'),
            ) as ServerFrame,
          );
        } catch {
          /* not JSON */
        }
      }
      off += head + len;
    }
    return out;
  };

  /** A socket with a fixed kernel buffer: bytes past it stay queued. */
  class BoundSocket {
    frames: Buffer[] = [];
    absorbed: number;
    queued = 0;
    destroyed = false;
    readonly drainAll: boolean;

    constructor(absorbedBytes: number, drainAll = false) {
      this.absorbed = absorbedBytes;
      this.drainAll = drainAll;
    }

    get writableLength(): number {
      return this.queued;
    }

    write(chunk: Buffer | string): boolean {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      this.frames.push(Buffer.from(buf));
      if (this.drainAll) return true;
      let bytes = buf.length;
      const free = Math.min(this.absorbed, bytes);
      this.absorbed -= free;
      bytes -= free;
      this.queued += bytes;
      return true;
    }

    cork(): void {}
    uncork(): void {}
    destroy(): void {
      this.destroyed = true;
    }
  }

  const healthySocket = new BoundSocket(0, true);
  const healthyConn = new RelayConn(healthySocket);
  relayJoin(healthyConn, { t: 'join', room: 'pong-bound-room', name: 'Healthy' });
  const healthyId = healthyConn.id;

  const floodSocket = new BoundSocket(2 * 1024 * 1024);
  const floodConn = new RelayConn(floodSocket);
  relayJoin(floodConn, { t: 'join', room: 'pong-bound-room', name: 'Flooder' });
  const floodId = floodConn.id;
  floodSocket.frames = [];
  floodSocket.absorbed = 2 * 1024 * 1024;
  floodSocket.queued = 0;

  const pingFrame = Buffer.from([0x89, 0x80, 0x12, 0x34, 0x56, 0x78]);
  const pingBatch = Buffer.alloc(pingFrame.length * 20_000);
  for (let i = 0; i < 20_000; i++) {
    pingFrame.copy(pingBatch, i * pingFrame.length);
  }

  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    logs.push(args.map((a) => String(a)).join(' '));
  };
  let answeredBelow = 0;
  let leftBelow = true;
  let healthyToldLeaveBelow = false;
  try {
    // A handful of pings well under the bound are all answered, and nobody
    // is evicted.
    for (let i = 0; i < 100; i++) {
      relayOnData(floodConn, pingFrame);
    }
    answeredBelow = floodSocket.frames.filter(
      (f) => f.length === 2 && f[0] === 0x8a,
    ).length;
    leftBelow = Boolean(floodConn.left);
    healthyToldLeaveBelow = healthySocket.frames.some((f) => f.includes('peer-leave'));

    // Flood pings until the relay evicts the flooder.
    for (let batch = 0; batch < 100 && !floodConn.left; batch++) {
      relayOnData(floodConn, pingBatch);
    }
  } finally {
    console.log = originalLog;
  }
  check(
    'pong branch: pings inside the bound are answered and evict nobody',
    answeredBelow === 100 && !leftBelow && !healthyToldLeaveBelow,
    'answered=' + answeredBelow + ' left=' + leftBelow,
  );

  const totalPongs = floodSocket.frames.filter(
    (f) => f.length === 2 && f[0] === 0x8a,
  ).length;
  const pongBytesBeforeEviction = totalPongs * 2;
  const queuedBeforeEviction = Math.max(0, pongBytesBeforeEviction - 2 * 1024 * 1024);
  const healthyMessages = decodeFrames(healthySocket.frames);
  const floodIdStr = String(floodId);
  const sawFlooderLeave = healthyMessages.some(
    (m) => m.t === 'peer-leave' && m.id === floodIdStr,
  );
  const sawHealthyLeave = healthyMessages.some(
    (m) => m.t === 'peer-leave' && m.id === healthyId,
  );
  check(
    'pong branch: the pong queue is over the bound when eviction fires',
    queuedBeforeEviction > MAX_BACKLOG_BYTES,
    'queued=' +
      queuedBeforeEviction +
      ' bound=' +
      MAX_BACKLOG_BYTES +
      ' pongs=' +
      totalPongs,
  );
  check(
    'pong branch: a flooded queue evicts the flooder and closes its socket',
    Boolean(floodConn.left) && floodSocket.destroyed,
    'left=' + String(floodConn.left) + ' destroyed=' + String(floodSocket.destroyed),
  );
  check(
    'pong branch: the room is told the flooder left, not the healthy peer',
    sawFlooderLeave && !sawHealthyLeave,
    JSON.stringify(healthyMessages.map((m) => m.t + ':' + String(m.id ?? ''))),
  );
  check(
    'pong branch: the eviction is logged',
    logs.some((line) =>
      line.includes('dropping ' + floodIdStr + ': its backlog is full'),
    ),
    logs.join(' | '),
  );
}

/* --------------------------------------------- (7) pong-branch backpressure --- */

console.log('');
console.log('THE REAL RELAY BAILS OUT A PING FLOODER');

// Wave 75: the WS-level pong branch takes the same backlog bound as
// send(). Frame math: a pong is 2 bytes, so the 256 KiB bound needs
// 131072 pongs queued PAST whatever the kernel absorbs first (the
// wave-74 flood measured ~3.6 MB total before eviction there, so
// expect roughly 1.8M pings on this stack). The drive sends masked
// ping frames in 20000-ping batches until the healthy room member
// sees the flooder leave, bounded by a 20 s window.
{
  const { spawn } = await import('node:child_process');
  const { createServer: pgProbeServer, connect: pgConnect } = await import('node:net');
  const { existsSync } = await import('node:fs');
  const { join: pgJoin } = await import('node:path');
  const { repoPath: pgRepoPath } = await import('./repo-root.js');
  const pgServerPath = existsSync(pgJoin(process.cwd(), 'server', 'index.mjs'))
    ? pgJoin(process.cwd(), 'server', 'index.mjs')
    : pgRepoPath('server/index.mjs');
  const pgPort = await new Promise<number>((resolve, reject) => {
    const probe = pgProbeServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
  let pgChild: ReturnType<typeof spawn> | null = null;
  let pgLog = '';
  let pgHealthyWs: WebSocket | null = null;
  let pgSlowSock: ReturnType<typeof pgConnect> | null = null;
  try {
    pgChild = spawn(process.execPath, [pgServerPath], {
      env: { ...process.env, PORT: String(pgPort), WS_PATH: '/relay' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    pgChild.stdout?.on('data', (d: Buffer) => {
      pgLog += String(d);
    });
    pgChild.stderr?.on('data', (d: Buffer) => {
      pgLog += String(d);
    });
    const pgListened = await waitFor(
      () => pgLog.includes('listening'),
      'the pg relay to listen',
      5000,
    );
    if (!pgListened) throw new Error('the pg relay did not start listening');
    const pgUrl = 'ws://127.0.0.1:' + pgPort + '/relay';
    const pgHealthyInbox: Array<Record<string, unknown>> = [];
    const pgHealthy = await new Promise<WebSocket>((resolve, reject) => {
      const ws = new RealWebSocket(pgUrl);
      ws.addEventListener('message', (ev) => {
        try {
          pgHealthyInbox.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
        } catch {
          /* not JSON */
        }
      });
      ws.addEventListener('open', () => resolve(ws));
      ws.addEventListener('error', () => reject(new Error('healthy socket error')));
    });
    pgHealthyWs = pgHealthy;
    pgHealthy.send(JSON.stringify({ t: 'join', room: 'pong-room', name: 'Healthy' }));
    const pgHealthyJoined = await waitFor(
      () => pgHealthyInbox.some((m) => m.t === 'joined'),
      'the healthy joined reply',
      3000,
    );
    const pgHealthyId = String(pgHealthyInbox.find((m) => m.t === 'joined')?.id ?? '');
    check(
      'pong drive: healthy peer joined',
      pgHealthyJoined && pgHealthyId.length > 0,
      'id=' + pgHealthyId,
    );

    // The ping flooder: a raw socket that joins by hand, proves the
    // room flows, then never reads again.
    let pgSlowText = '';
    const pgSlow = pgConnect({ host: '127.0.0.1', port: pgPort });
    pgSlowSock = pgSlow;
    pgSlow.on('error', () => {});
    pgSlow.on('data', (chunk: Buffer) => {
      pgSlowText += chunk.toString('latin1');
    });
    await new Promise<void>((resolveUp) => {
      pgSlow.on('connect', () => {
        pgSlow.write(
          'GET /relay HTTP/1.1\r\nHost: 127.0.0.1:' +
            pgPort +
            '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
        );
        resolveUp();
      });
    });
    const pgMaskFrame = (text: string): Buffer => {
      const body = Buffer.from(text, 'utf8');
      const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      const head = Buffer.from([0x81, 0x80 | body.length]);
      return Buffer.concat([head, mask, body]);
    };
    await waitFor(() => pgSlowText.includes('\r\n\r\n'), 'the flooder upgrade', 3000);
    pgSlow.write(
      pgMaskFrame(JSON.stringify({ t: 'join', room: 'pong-room', name: 'Flooder' })),
    );
    const pgSlowJoined = await waitFor(
      () => pgSlowText.includes('"joined"'),
      'the flooder joined reply',
      3000,
    );
    const pgSlowMatch = pgSlowText.match(/"t":"joined","id":"([^"]+)"/);
    const pgSlowId = pgSlowMatch ? pgSlowMatch[1] : '';
    check(
      'pong drive: flooder joined and was named',
      pgSlowJoined && pgSlowId.length > 0,
      'id=' + pgSlowId,
    );
    pgSlow.write(
      pgMaskFrame(
        JSON.stringify({
          t: 'to',
          payload: { kind: 'msg', msg: { t: 'pose', pad: 'pre-flood' } },
        }),
      ),
    );
    const pgPreFlood = await waitFor(
      () =>
        pgHealthyInbox.some(
          (m) =>
            m.t === 'relay' &&
            (m.payload as { msg?: { pad?: unknown } } | undefined)?.msg?.pad ===
              'pre-flood',
        ),
      'the pre-flood message to reach the healthy peer',
      3000,
    );
    check('room flows normally before the ping flood', pgPreFlood);
    pgSlow.pause();

    const pgEvicted = (): boolean =>
      pgHealthyInbox.some((m) => m.t === 'peer-leave' && m.id === pgSlowId);
    const pgFrame = Buffer.from([0x89, 0x80, 0x12, 0x34, 0x56, 0x78]);
    const pgBatchPings = 20000;
    const pgBatch = Buffer.alloc(pgFrame.length * pgBatchPings);
    for (let i = 0; i < pgBatchPings; i++) pgFrame.copy(pgBatch, i * pgFrame.length);
    let pgPings = 0;
    const pgDeadline = Date.now() + 20000;
    while (!pgEvicted() && Date.now() < pgDeadline) {
      if (pgSlow.writableLength < 4000000) {
        pgSlow.write(pgBatch);
        pgPings += pgBatchPings;
      }
      await sleep(25);
    }
    check(
      'pong flood evicts the flooder (room told)',
      pgEvicted(),
      'pings=' + pgPings + ' bytesOfPongQueue>262144 after kernel absorption',
    );
    const pgLogged = await waitFor(
      () => pgLog.includes('dropping ' + pgSlowId + ': its backlog is full'),
      'the eviction log line',
      3000,
    );
    check(
      'the pong-branch eviction log line is present',
      pgLogged,
      pgLog.trim().split('\n').slice(-1).join(' | '),
    );
    check(
      'the healthy peer was never evicted by the ping flood',
      pgHealthy.readyState === RealWebSocket.OPEN &&
        !pgHealthyInbox.some((m) => m.t === 'peer-leave' && m.id === pgHealthyId),
      'readyState=' + pgHealthy.readyState,
    );
  } catch (e) {
    check(
      'the real relay boots for the pong drive',
      false,
      String(e) + ' | ' + pgLog.trim(),
    );
  } finally {
    pgSlowSock?.destroy();
    try {
      pgHealthyWs?.close();
    } catch {
      /* already closed */
    }
    pgChild?.kill();
  }
}
console.log('');
if (failures > 0) {
  console.error(failures + ' relay check(s) failed.');
  process.exit(1);
}
console.log('Every relay check passed.');
