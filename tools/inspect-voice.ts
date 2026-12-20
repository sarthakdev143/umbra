/**
 * Push-to-talk voice, driven without a browser.
 *
 * src/net/voice.ts is the microphone layer: it asks for the mic, publishes the
 * stream and owns the relay-path WebRTC mesh. None of that needs a DOM, only
 * the four globals it reaches for - navigator.mediaDevices.getUserMedia,
 * RTCPeerConnection, AudioContext and the timer/rAF pair - so this inspector
 * stubs those and drives the real module:
 *
 *   - the microphone request is a deferred this file resolves by hand, so the
 *     permission prompt can be held open while disable() runs;
 *   - RTCPeerConnection is a minimal stand-in that records what the mesh does
 *     to it (addTrack, createOffer, setLocalDescription, close);
 *   - setTimeout is a virtual clock, because the offer retry is a 4 s timer and
 *     ten of them are 40 s of wall time nobody wants to wait for;
 *   - AudioContext is deliberately absent: startMeter() returns early without
 *     one, which is the meter's own documented degradation and leaves the run
 *     free of intervals and animation frames.
 *
 * The controller that renders the DOM is out of scope; this is the voice layer
 * on its own.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-voice.ts
 */

import { createVoiceChat } from '../src/net/voice.js';
import type { Transport, VoiceSignal, VoiceStreamMeta } from '../src/net/protocol.js';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''));
  if (!ok) failures++;
}

/** Real timers, kept before the virtual clock replaces the globals. */
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => realSetTimeout(resolve, ms));
}

/* ------------------------------------------------------------- fake browser */

interface FakeTrack {
  kind: 'audio';
  label: string;
  enabled: boolean;
  readyState: 'live' | 'ended';
  stopCalls: number;
  stop(): void;
  addEventListener(): void;
}

interface FakeStream {
  id: string;
  getAudioTracks(): FakeTrack[];
  getTracks(): FakeTrack[];
}

/** A microphone stream: one audio track whose stop() is counted. */
function fakeStream(id: string): { stream: MediaStream; track: FakeTrack } {
  const track: FakeTrack = {
    kind: 'audio',
    label: id,
    // Live and unmuted, so "the track was never installed" is observable: the
    // real acquire() would have set enabled = false on it.
    enabled: true,
    readyState: 'live',
    stopCalls: 0,
    stop(): void {
      this.stopCalls++;
      this.readyState = 'ended';
    },
    addEventListener(): void {
      /* remote-track mute events are not part of this run */
    },
  };
  const stream: FakeStream = {
    id,
    getAudioTracks: () => [track],
    getTracks: () => [track],
  };
  return { stream: stream as unknown as MediaStream, track };
}

/** The permission prompt: one entry per getUserMedia call, resolved by hand. */
const mic = {
  calls: 0,
  pending: [] as Array<{
    resolve: (s: MediaStream) => void;
    reject: (e: unknown) => void;
  }>,
};

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: {
    mediaDevices: {
      getUserMedia: (): Promise<MediaStream> =>
        new Promise<MediaStream>((resolve, reject) => {
          mic.calls++;
          mic.pending.push({ resolve, reject });
        }),
    },
  },
});

/** The parts of RTCPeerConnection the relay mesh touches. */
class FakePeerConnection {
  static readonly all: FakePeerConnection[] = [];

  onicecandidate: ((ev: { candidate: unknown }) => void) | null = null;
  ontrack: ((ev: { streams: MediaStream[]; track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;

  connectionState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  currentRemoteDescription: RTCSessionDescriptionInit | null = null;
  readonly tracks: unknown[] = [];
  readonly transceivers: string[] = [];
  offers = 0;
  closed = false;

  constructor(readonly config: unknown) {
    FakePeerConnection.all.push(this);
  }

  addTrack(track: unknown): void {
    this.tracks.push(track);
  }

  addTransceiver(kind: string): void {
    this.transceivers.push(kind);
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.offers++;
    return { type: 'offer', sdp: 'v=0 fake-offer' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'v=0 fake-answer' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.currentRemoteDescription = desc;
  }

  async addIceCandidate(): Promise<void> {}

  close(): void {
    this.closed = true;
  }
}

(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection =
  FakePeerConnection;

/* ------------------------------------------------------------ fake transport */

interface TransportRecord {
  published: MediaStream[];
  removed: MediaStream[];
  signals: Array<{ target: string | 'all'; signal: VoiceSignal }>;
  offers: number;
}

interface FakeTransport {
  transport: Transport;
  record: TransportRecord;
  emit(type: string, payload: unknown): void;
  signal(peerId: string, signal: VoiceSignal): void;
}

/**
 * A transport carrying only what voice.ts asks for.
 *
 * The voice mode is chosen by feature detection, so the media path is a
 * transport with addVoiceStream and the relay path is one with
 * sendVoiceSignal; the fake carries exactly one of the two.
 */
function makeTransport(mode: 'media' | 'relay', selfId = 'aaa'): FakeTransport {
  const events = new Map<string, Array<(payload: never) => void>>();
  const signalCbs = new Set<(peerId: string, signal: VoiceSignal) => void>();
  const streamCbs = new Set<
    (peerId: string, stream: MediaStream, meta?: VoiceStreamMeta) => void
  >();

  const record: TransportRecord = {
    published: [],
    removed: [],
    signals: [],
    offers: 0,
  };

  const base = {
    kind: mode === 'media' ? ('p2p' as const) : ('relay' as const),
    selfId,
    isHost: true,
    ownerId: selfId,
    roomId: 'inspect-voice',
    peers: new Map<string, { id: string }>(),
    send(): void {},
    setAuthoritative(): void {},
    onAuthoritative(): () => void {
      return () => {};
    },
    setUserValue(): void {},
    onUserValue(): () => void {
      return () => {};
    },
    getUserValues(): Record<string, unknown> {
      return {};
    },
    on(type: string, cb: (payload: never) => void): () => void {
      const list = events.get(type) ?? [];
      list.push(cb);
      events.set(type, list);
      return () => {
        const at = list.indexOf(cb);
        if (at >= 0) list.splice(at, 1);
      };
    },
    requestAuthoritative(): void {},
    reconnect: async (): Promise<void> => {},
    close(): void {},
  };

  const voice =
    mode === 'media'
      ? {
          addVoiceStream(stream: MediaStream): void {
            record.published.push(stream);
          },
          removeVoiceStream(stream: MediaStream): void {
            record.removed.push(stream);
          },
          onVoiceStream(
            cb: (peerId: string, stream: MediaStream, meta?: VoiceStreamMeta) => void,
          ): () => void {
            streamCbs.add(cb);
            return () => {
              streamCbs.delete(cb);
            };
          },
        }
      : {
          sendVoiceSignal(target: string | 'all', signal: VoiceSignal): void {
            record.signals.push({ target, signal });
            if (signal.kind === 'offer') record.offers++;
          },
          onVoiceSignal(cb: (peerId: string, signal: VoiceSignal) => void): () => void {
            signalCbs.add(cb);
            return () => {
              signalCbs.delete(cb);
            };
          },
        };

  return {
    transport: Object.assign(base, voice) as unknown as Transport,
    record,
    emit(type: string, payload: unknown): void {
      for (const cb of [...(events.get(type) ?? [])]) cb(payload as never);
    },
    signal(peerId: string, signal: VoiceSignal): void {
      for (const cb of [...signalCbs]) cb(peerId, signal);
    },
  };
}

/* --------------------------------------------------------------- fake clock */

/** setTimeout, driven by hand: the offer retry is 4 s, and there are ten. */
class FakeClock {
  private readonly timers = new Map<number, { at: number; cb: () => void }>();
  private seq = 0;
  now = 0;

  install(): void {
    const g = globalThis as unknown as { setTimeout: unknown; clearTimeout: unknown };
    g.setTimeout = (cb: () => void, ms = 0): number => this.add(cb, ms);
    g.clearTimeout = (id: number): void => {
      this.timers.delete(id);
    };
  }

  restore(): void {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }

  private add(cb: () => void, ms: number): number {
    const id = ++this.seq;
    this.timers.set(id, { at: this.now + ms, cb });
    return id;
  }

  /** Timers still armed. */
  pending(): number {
    return this.timers.size;
  }

  /** Advance virtual time, firing everything that comes due, in order. */
  advance(ms: number): number {
    const target = this.now + ms;
    let fired = 0;
    for (;;) {
      let nextId = 0;
      let next: { at: number; cb: () => void } | null = null;
      for (const [id, timer] of this.timers) {
        if (timer.at > target) continue;
        if (!next || timer.at < next.at) {
          nextId = id;
          next = timer;
        }
      }
      if (!next) break;
      this.timers.delete(nextId);
      this.now = next.at;
      next.cb();
      if (++fired > 1000) throw new Error('the retry chain never stopped');
    }
    this.now = target;
    return fired;
  }
}

/* ------------------------------------------------- (1) disable mid-prompt --- */

console.log('disable() while the microphone prompt is open');

{
  const t = makeTransport('media');
  const voice = createVoiceChat(t.transport);
  const { stream, track } = fakeStream('mic-held');
  const before = mic.calls;

  check('voice chat reports itself supported', voice.supported === true);

  const enabling = voice.enable();
  check('enable() asks for the microphone', mic.calls - before === 1);
  check('enable() is still waiting on the prompt', mic.pending.length === 1);

  // The player backs out while the browser is still asking.
  voice.disable();
  check('disable() leaves voice disabled', voice.enabled === false);

  mic.pending.shift()?.resolve(stream);
  await enabling;

  check(
    'the microphone is handed straight back',
    track.stopCalls === 1,
    `stop() x${track.stopCalls}`,
  );
  check(
    'the late track is never installed',
    voice.enabled === false && !voice.isTalking,
  );
  check('the late track is left as the browser gave it', track.enabled === true);
  check('nothing was published', t.record.published.length === 0);

  voice.dispose();
}

/* --------------------------------------------------------- (2) coalescing -- */

console.log('');
console.log('two enable() calls share one microphone request');

{
  const t = makeTransport('media');
  const voice = createVoiceChat(t.transport);
  const { stream } = fakeStream('mic-shared');
  const before = mic.calls;

  const first = voice.enable();
  const second = voice.enable();
  check(
    'a second enable() while the first is pending asks for no second microphone',
    mic.calls - before === 1,
    `getUserMedia x${mic.calls - before}`,
  );

  mic.pending.shift()?.resolve(stream);
  await Promise.all([first, second]);

  check('both callers resolve', voice.enabled === true);
  check('the microphone is published once', t.record.published.length === 1);

  const settled = mic.calls;
  await voice.enable();
  check('enable() on an active channel asks for nothing', mic.calls === settled);

  voice.disable();
  check('disable() withdraws the published stream', t.record.removed.length === 1);
  voice.dispose();
}

/* ------------------------------------------------------ (3) offer retry cap -- */

console.log('');
console.log('the relay mesh stops re-offering');

const MAX_OFFER_RETRIES = 10;

{
  const clock = new FakeClock();
  clock.install();
  try {
    const t = makeTransport('relay', 'aaa');
    // The lower peer id offers, so this side is the offerer and 'bbb' is not.
    t.transport.peers.set('bbb', { id: 'bbb' });
    const voice = createVoiceChat(t.transport);
    const { stream, track } = fakeStream('mic-mesh');

    const enabling = voice.enable();
    mic.pending.shift()?.resolve(stream);
    await enabling;
    // Let maybeOffer()'s awaits settle; the mesh does not await it.
    await wait(20);

    const pc = FakePeerConnection.all[FakePeerConnection.all.length - 1];
    check('the mesh opened one peer connection', FakePeerConnection.all.length === 1);
    check(
      'the local track was added to it',
      pc.tracks.length === 1 && pc.tracks[0] === track,
    );
    check(
      'the first offer went out',
      t.record.offers === 1,
      `offers=${t.record.offers}`,
    );
    check('a retry is armed', clock.pending() === 1);

    // Forty retry intervals: four times the budget, so a chain that never
    // stops would show up here.
    let fired = 0;
    for (let i = 0; i < 40; i++) fired += clock.advance(4000);

    check(
      're-offers stop at MAX_OFFER_RETRIES',
      t.record.offers === MAX_OFFER_RETRIES + 1,
      `offers=${t.record.offers} (1 offer + ${MAX_OFFER_RETRIES} retries)`,
    );
    check(
      'the retry chain did not run away',
      fired === MAX_OFFER_RETRIES,
      `fired=${fired}`,
    );
    check('no retry timer is left armed', clock.pending() === 0);
    check('the offer was built once and re-sent', pc.offers === 1);
    check(
      'every offer went to the peer',
      t.record.signals
        .filter((s) => s.signal.kind === 'offer')
        .every((s) => s.target === 'bbb'),
    );

    voice.dispose();
    check('dispose() closes the peer connection', pc.closed === true);
  } finally {
    clock.restore();
  }
}

/* ------------------------------------------------------- (4) peer leaving --- */

console.log('');
console.log('a peer that leaves is announced before its state goes');

{
  const t = makeTransport('relay', 'aaa');
  const voice = createVoiceChat(t.transport);
  const order: string[] = [];
  const peers = (voice as unknown as { peers: Map<string, unknown> }).peers;
  let entryStillThere: boolean | null = null;

  voice.onPeerTalking((id, talking) => order.push(`talking:${id}:${talking}`));
  voice.onPeerLeave((id) => {
    order.push(`leave:${id}`);
    entryStillThere = peers.has(id);
  });

  // The peer tells the room it is transmitting.
  t.signal('peer-x', { kind: 'state', talking: true, muted: false });
  check(
    'a peer that signals it is talking is reported talking',
    order.includes('talking:peer-x:true'),
  );
  check('the peer is on the roster', peers.has('peer-x'));

  t.emit('peer-leave', { id: 'peer-x' });

  check(
    'onPeerLeave fires with the peer id',
    order.includes('leave:peer-x'),
    order.join(' '),
  );
  check('the entry is still readable inside onPeerLeave', entryStillThere === true);
  check(
    'the talking state is cleared before the leave',
    order.indexOf('talking:peer-x:false') >= 0 &&
      order.indexOf('talking:peer-x:false') < order.indexOf('leave:peer-x'),
    order.join(' '),
  );
  check('the peer is gone afterwards', peers.has('peer-x') === false);

  voice.dispose();
}

/* ------------------------------------------------- (5) link failure surface --- */

console.log('');
console.log('a dead peer link is surfaced exactly once per episode');

{
  const clock = new FakeClock();
  clock.install();
  try {
    const t = makeTransport('relay', 'aaa');
    t.transport.peers.set('bbb', { id: 'bbb' });
    const voice = createVoiceChat(t.transport);
    const failed: string[] = [];
    voice.onPeerLinkFailed((peerId, reason) => failed.push(peerId + ':' + reason));
    const { stream } = fakeStream('mic-linkfail');
    const pcBase = FakePeerConnection.all.length;

    const enabling = voice.enable();
    mic.pending.shift()?.resolve(stream);
    await enabling;
    await wait(20);

    const pc = FakePeerConnection.all[pcBase];
    check(
      'link-fail: one peer connection was opened',
      FakePeerConnection.all.length === pcBase + 1,
      `pcs=${FakePeerConnection.all.length - pcBase}`,
    );

    pc.connectionState = 'connected';
    pc.onconnectionstatechange?.();
    check('a connected link surfaces nothing', failed.length === 0);

    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.();
    pc.onconnectionstatechange?.();
    check(
      'connectionstate failed surfaces once with the peer id',
      failed.length === 1 && failed[0] === 'bbb:connection-failed',
      failed.join(' '),
    );

    // Episode reset: leaving drops the link, rejoining builds a fresh one.
    t.emit('peer-leave', { id: 'bbb' });
    check('the failed link is closed on leave', pc.closed === true);
    t.emit('peer-join', { id: 'bbb' });
    await wait(20);
    const pc2 = FakePeerConnection.all[pcBase + 1];
    pc2.connectionState = 'failed';
    pc2.onconnectionstatechange?.();
    check(
      'a re-joined peer that fails again surfaces again',
      failed.length === 2 && failed[1] === 'bbb:connection-failed',
      failed.join(' '),
    );

    // Offer exhaustion on a fresh peer surfaces as offer-unanswered, once.
    t.transport.peers.set('ccc', { id: 'ccc' });
    t.emit('peer-join', { id: 'ccc' });
    await wait(20);
    for (let i = 0; i < 40; i++) clock.advance(4000);
    check(
      'exhausted offers surface once as offer-unanswered',
      failed.filter((f) => f === 'ccc:offer-unanswered').length === 1 &&
        failed.length === 3,
      failed.join(' '),
    );

    voice.dispose();
  } finally {
    clock.restore();
  }
}
console.log('');
if (failures > 0) {
  console.error(failures + ' voice check(s) failed.');
  process.exit(1);
}
console.log('Every voice check passed.');
