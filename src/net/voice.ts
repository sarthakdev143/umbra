/**
 * Push-to-talk voice chat between investigators.
 *
 * One module, two transports, no dependencies outside src/net:
 *
 *   - TrysteroTransport (p2p) publishes the microphone as a Trystero media
 *     stream. Trystero owns the WebRTC mesh, so we only hand it a MediaStream
 *     and receive remote ones. See Transport.addVoiceStream in protocol.ts.
 *   - WsTransport (relay) has no media channel - the relay is a dumb pipe -
 *     so this module builds its own RTCPeerConnection mesh and negotiates
 *     SDP/ICE over the relay's targeted messages ('{t:"to", to:<peer>}').
 *
 * The transport is picked by feature detection: a transport that can publish a
 * media stream gets the media path, a transport that can carry signalling gets
 * the relay path.
 *
 * Audio policy:
 *   - The microphone track is acquired once and afterwards only toggled with
 *     track.enabled. Push-to-talk therefore never re-negotiates, never drops
 *     latency and never clicks.
 *   - The track starts disabled: nothing leaves the machine until the player
 *     holds the talk key.
 *   - The master mute (setMuted) overrides push-to-talk.
 *
 * Playback is the caller's job. This module never touches the DOM: remote
 * streams arrive through onPeerStream and the caller owns the <audio> element.
 * Browsers block autoplay until the page has a user gesture, so create the
 * element with autoplay enabled and call play() from a click handler (the
 * lobby's "join" button is the natural place):
 *
 *     const audio = new Audio();
 *     audio.autoplay = true;
 *     audio.srcObject = stream;
 *     void audio.play().catch(() => undefined);
 *
 * Nothing here throws into the game loop: a denied or missing microphone
 * makes enable() reject with a readable Error and the match stays playable.
 */

import type { Transport, VoiceSignal, VoiceStreamMeta } from './protocol';

export interface VoiceChat {
  /** True when this browser can capture a microphone and negotiate WebRTC. */
  readonly supported: boolean;
  /** True while the local microphone is actually producing audio. */
  readonly isTalking: boolean;
  /** True between a successful enable() and disable()/dispose(). */
  readonly enabled: boolean;
  /** Ask for the microphone and join the voice channel. */
  enable(): Promise<void>;
  /** Leave the voice channel and release the microphone. */
  disable(): void;
  /** Push-to-talk. While true, the local stream is transmitted. */
  setPushToTalk(on: boolean): void;
  /** Master mute. While muted nothing is transmitted, whatever push-to-talk says. */
  setMuted(muted: boolean): void;
  /** A peer started or stopped transmitting. */
  onPeerTalking(cb: (peerId: string, talking: boolean) => void): () => void;
  /** A remote audio stream arrived. The caller attaches it to an <audio> element. */
  onPeerStream(cb: (peerId: string, stream: MediaStream) => void): () => void;
  /** A peer left the voice channel; its stream and state are gone. */
  onPeerLeave(cb: (peerId: string) => void): () => void;
  /**
   * A peer voice link died terminally - the connection failed, or every
   * offer went unanswered - fired exactly once per link episode. A peer
   * that leaves and rejoins starts a new episode and may fire again.
   */
  onPeerLinkFailed(
    cb: (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void,
  ): () => void;
  /** Local input level in 0..1, for the speaking indicator. */
  onLevel(cb: (level: number) => void): () => void;
  dispose(): void;
}

/** Room tag written into the stream metadata, so foreign streams are ignored. */
const DEFAULT_APP_ID = 'umbra.sarthakdev143.game';

/** Analyser window. Small is enough for a speaking indicator. */
const METER_FFT = 256;
/** RMS -> 0..1 gain. Speech sits well below full scale. */
const LEVEL_GAIN = 3.2;
/** Level change that is worth telling the HUD about. */
const LEVEL_EPSILON = 0.01;
/** How often a pending offer is repeated until the peer answers. */
const OFFER_RETRY_MS = 4000;
/** Re-offers after which the peer is left alone; its link stays open for a late answer. */
const MAX_OFFER_RETRIES = 10;

/** STUN for the relay path; host candidates still work on a LAN. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

type VoiceMode = 'media' | 'relay' | 'none';

/** What we know about one remote peer. */
interface PeerState {
  talking: boolean;
  /** True once the peer sent an explicit state signal; that signal wins. */
  stateKnown: boolean;
  stream: MediaStream | null;
}

/** Byte buffer the analyser fills. Derived from the DOM lib so it stays valid across TypeScript versions. */
type MeterBuffer = Parameters<AnalyserNode['getByteTimeDomainData']>[0];

/** One WebRTC connection of the relay-path mesh. */
interface PeerLink {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
  remoteSet: boolean;
  answered: boolean;
  offerSdp: string;
  retry: ReturnType<typeof setTimeout> | null;
  /** Offers re-sent so far, capped by MAX_OFFER_RETRIES. */
  retries: number;
  /** Terminal failure already surfaced for this link episode (wave 72). */
  failedNotified: boolean;
}

function describeError(err: unknown): string {
  if (err instanceof DOMException) return `${err.name}: ${err.message}`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

class VoiceChatImpl implements VoiceChat {
  private readonly transport: Transport;
  private readonly appId: string;
  private readonly mode: VoiceMode;

  private localStream: MediaStream | null = null;
  private localTrack: MediaStreamTrack | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private meterSource: MediaStreamAudioSourceNode | null = null;
  private meterBuf: MeterBuffer | null = null;
  private meterRaf = 0;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private level = 0;
  private lastLevel = -1;

  private pushToTalk = false;
  private masterMuted = false;
  private active = false;
  private disposed = false;
  /** Bumped by enable(), disable() and dispose(); a stale enable() aborts. */
  private generation = 0;
  private pendingEnable: Promise<void> | null = null;

  private readonly peers = new Map<string, PeerState>();
  private readonly links = new Map<string, PeerLink>();
  /** Peers that left the room; late signals from them must not revive state. */
  private readonly departed = new Set<string>();

  private readonly talkingCbs = new Set<(peerId: string, talking: boolean) => void>();
  private readonly streamCbs = new Set<(peerId: string, stream: MediaStream) => void>();
  private readonly leaveCbs = new Set<(peerId: string) => void>();
  private readonly linkFailedCbs = new Set<
    (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void
  >();
  private readonly levelCbs = new Set<(level: number) => void>();
  private readonly unsubs: Array<() => void> = [];

  constructor(transport: Transport, appId: string) {
    this.transport = transport;
    this.appId = appId;
    this.mode = transport.addVoiceStream
      ? 'media'
      : transport.sendVoiceSignal
        ? 'relay'
        : 'none';
    this.wire();
  }

  /* --- public surface ------------------------------------------------------ */

  get supported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof RTCPeerConnection === 'function'
    );
  }

  get enabled(): boolean {
    return this.active;
  }

  get isTalking(): boolean {
    const track = this.localTrack;
    return (
      this.active &&
      this.pushToTalk &&
      !this.masterMuted &&
      track !== null &&
      track.readyState === 'live' &&
      track.enabled
    );
  }

  async enable(): Promise<void> {
    if (this.disposed) throw new Error('Voice chat has been disposed');
    if (this.active) return;
    if (this.mode === 'none') {
      throw new Error(
        'Voice chat is unavailable: this transport carries no media or signalling channel',
      );
    }
    if (!this.supported) {
      throw new Error(
        'Voice chat is unavailable: this browser has no microphone or WebRTC API',
      );
    }

    // Concurrent callers share one microphone request.
    if (this.pendingEnable) return this.pendingEnable;
    const gen = ++this.generation;
    const run = this.acquire(gen);
    this.pendingEnable = run;
    try {
      await run;
    } finally {
      if (this.pendingEnable === run) this.pendingEnable = null;
    }
  }

  private async acquire(gen: number): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      throw new Error(`Microphone unavailable: ${describeError(err)}`);
    }

    const track = stream.getAudioTracks()[0] ?? null;
    if (!track) {
      for (const t of stream.getTracks()) t.stop();
      throw new Error('Microphone unavailable: the browser returned no audio track');
    }

    // disable() or dispose() ran while the permission prompt was open: the
    // microphone is not wanted any more, so hand it straight back.
    if (gen !== this.generation || this.disposed) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    this.localStream = stream;
    this.localTrack = track;
    // Muted until the player pushes to talk.
    track.enabled = false;
    this.active = true;

    try {
      this.startMeter(stream);
    } catch (err) {
      // The meter is a nicety; voice must work without it.
      console.warn('[voice] level meter unavailable:', err);
    }

    this.publish();
    this.announceState('all');
  }

  disable(): void {
    // Cancels an enable() that is still waiting for the microphone.
    this.generation++;
    this.pendingEnable = null;
    const wasActive = this.active;
    this.active = false;
    this.pushToTalk = false;

    const track = this.localTrack;
    this.localTrack = null;
    if (track) track.enabled = false;

    const stream = this.localStream;
    this.localStream = null;
    if (stream) {
      this.transport.removeVoiceStream?.(stream);
      for (const t of stream.getTracks()) t.stop();
    }

    this.stopMeter();

    for (const link of this.links.values()) this.closeLink(link);
    this.links.clear();

    for (const [peerId, peer] of this.peers) {
      if (peer.talking) {
        peer.talking = false;
        this.emitTalking(peerId, false);
      }
      peer.stateKnown = false;
    }

    if (wasActive) this.announceState('all');
  }

  setPushToTalk(on: boolean): void {
    if (this.pushToTalk === on) return;
    this.pushToTalk = on;
    this.applyTrackState();
    this.announceState('all');
  }

  setMuted(muted: boolean): void {
    if (this.masterMuted === muted) return;
    this.masterMuted = muted;
    this.applyTrackState();
    this.announceState('all');
  }

  onPeerTalking(cb: (peerId: string, talking: boolean) => void): () => void {
    this.talkingCbs.add(cb);
    return () => {
      this.talkingCbs.delete(cb);
    };
  }

  onPeerStream(cb: (peerId: string, stream: MediaStream) => void): () => void {
    this.streamCbs.add(cb);
    return () => {
      this.streamCbs.delete(cb);
    };
  }

  onPeerLeave(cb: (peerId: string) => void): () => void {
    this.leaveCbs.add(cb);
    return () => {
      this.leaveCbs.delete(cb);
    };
  }

  onPeerLinkFailed(
    cb: (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void,
  ): () => void {
    this.linkFailedCbs.add(cb);
    return () => {
      this.linkFailedCbs.delete(cb);
    };
  }

  onLevel(cb: (level: number) => void): () => void {
    this.levelCbs.add(cb);
    return () => {
      this.levelCbs.delete(cb);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disable();
    this.disposed = true;
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    this.talkingCbs.clear();
    this.streamCbs.clear();
    this.leaveCbs.clear();
    this.linkFailedCbs.clear();
    this.levelCbs.clear();
    this.peers.clear();
    this.departed.clear();
  }

  /* --- transport wiring ---------------------------------------------------- */

  private wire(): void {
    const t = this.transport;
    if (this.mode === 'media' && t.onVoiceStream) {
      this.unsubs.push(
        t.onVoiceStream((peerId, stream, meta) =>
          this.handleRemoteStream(peerId, stream, meta),
        ),
      );
    }
    if (t.onVoiceSignal) {
      this.unsubs.push(
        t.onVoiceSignal((peerId, signal) => this.handleSignal(peerId, signal)),
      );
    }
    this.unsubs.push(t.on('peer-join', ({ id }) => this.onPeerJoin(id)));
    this.unsubs.push(t.on('peer-leave', ({ id }) => this.dropPeer(id)));
  }

  private onPeerJoin(peerId: string): void {
    if (this.disposed || peerId === this.transport.selfId) return;
    this.departed.delete(peerId);
    if (this.mode === 'relay') {
      if (this.localStream) this.ensureLink(peerId);
    } else if (this.mode === 'media' && this.localStream) {
      // Trystero does not replay an already published stream to a late joiner,
      // so publish it again. The transport de-duplicates the track.
      this.transport.addVoiceStream?.(this.localStream, this.meta());
    }
    this.announceState(peerId);
  }

  private dropPeer(peerId: string): void {
    this.departed.add(peerId);
    const peer = this.peers.get(peerId);
    if (peer?.talking) {
      peer.talking = false;
      this.emitTalking(peerId, false);
    }
    // Told before the state goes, so the listener can still see the entry.
    this.emitLeave(peerId);
    this.peers.delete(peerId);
    const link = this.links.get(peerId);
    if (link) {
      this.closeLink(link);
      this.links.delete(peerId);
    }
  }

  /* --- local audio --------------------------------------------------------- */

  private applyTrackState(): void {
    const track = this.localTrack;
    if (!track) return;
    const want = this.active && this.pushToTalk && !this.masterMuted;
    if (track.enabled !== want) track.enabled = want;
  }

  private meta(): VoiceStreamMeta {
    return { appId: this.appId, talking: this.isTalking, muted: this.masterMuted };
  }

  private publish(): void {
    if (this.mode === 'media') {
      this.transport.addVoiceStream?.(this.localStream as MediaStream, this.meta());
      return;
    }
    for (const peerId of this.transport.peers.keys()) {
      if (peerId !== this.transport.selfId) this.ensureLink(peerId);
    }
  }

  private announceState(target: string | 'all'): void {
    this.transport.sendVoiceSignal?.(target, {
      kind: 'state',
      talking: this.isTalking,
      muted: this.masterMuted,
    });
  }

  /* --- level meter --------------------------------------------------------- */

  private startMeter(stream: MediaStream): void {
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
      requestAnimationFrame?: (cb: () => void) => number;
      cancelAnimationFrame?: (handle: number) => void;
    };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    this.audioCtx = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = METER_FFT;
    analyser.smoothingTimeConstant = 0.7;
    // Deliberately not connected to the destination: the meter must not echo
    // the microphone to the speakers.
    source.connect(analyser);
    this.meterSource = source;
    this.analyser = analyser;
    this.meterBuf = new Uint8Array(analyser.fftSize);
    void ctx.resume().catch(() => undefined);

    if (typeof g.requestAnimationFrame === 'function') {
      const raf = g.requestAnimationFrame;
      this.meterRaf = raf.call(globalThis, () => this.meterTick());
    } else {
      this.meterTimer = setInterval(() => this.meterTick(), 50);
    }
    this.lastLevel = -1;
    this.emitLevel(0);
  }

  private meterTick(): void {
    const analyser = this.analyser;
    const buf = this.meterBuf;
    if (!analyser || !buf) return;
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    const raw = Math.min(1, rms * LEVEL_GAIN);
    this.level = this.level * 0.5 + raw * 0.5;
    if (Math.abs(this.level - this.lastLevel) > LEVEL_EPSILON) {
      this.lastLevel = this.level;
      this.emitLevel(this.level);
    }
    const g = globalThis as unknown as {
      requestAnimationFrame?: (cb: () => void) => number;
    };
    if (typeof g.requestAnimationFrame === 'function') {
      this.meterRaf = g.requestAnimationFrame(() => this.meterTick());
    }
  }

  private stopMeter(): void {
    if (this.meterRaf) {
      const g = globalThis as unknown as {
        cancelAnimationFrame?: (handle: number) => void;
      };
      g.cancelAnimationFrame?.(this.meterRaf);
      this.meterRaf = 0;
    }
    if (this.meterTimer !== null) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.analyser = null;
    this.meterBuf = null;
    this.meterSource?.disconnect();
    this.meterSource = null;
    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx) void ctx.close().catch(() => undefined);
    this.level = 0;
    this.lastLevel = -1;
    this.emitLevel(0);
  }

  private emitLevel(level: number): void {
    for (const cb of [...this.levelCbs]) {
      try {
        cb(level);
      } catch (err) {
        console.error('[voice] onLevel:', err);
      }
    }
  }

  /* --- remote peers -------------------------------------------------------- */

  private peerState(peerId: string): PeerState {
    let peer = this.peers.get(peerId);
    if (!peer) {
      peer = { talking: false, stateKnown: false, stream: null };
      this.peers.set(peerId, peer);
    }
    return peer;
  }

  private setTalking(peerId: string, talking: boolean): void {
    const peer = this.peerState(peerId);
    if (peer.talking === talking) return;
    peer.talking = talking;
    this.emitTalking(peerId, talking);
  }

  private emitTalking(peerId: string, talking: boolean): void {
    for (const cb of [...this.talkingCbs]) {
      try {
        cb(peerId, talking);
      } catch (err) {
        console.error('[voice] onPeerTalking:', err);
      }
    }
  }

  private emitLeave(peerId: string): void {
    for (const cb of [...this.leaveCbs]) {
      try {
        cb(peerId);
      } catch (err) {
        console.error('[voice] onPeerLeave:', err);
      }
    }
  }

  /** Surface a terminal link failure once per episode (wave 72). */
  private notifyLinkFailed(
    peerId: string,
    link: PeerLink,
    reason: 'connection-failed' | 'offer-unanswered',
  ): void {
    if (link.failedNotified || this.disposed) return;
    link.failedNotified = true;
    for (const cb of [...this.linkFailedCbs]) {
      try {
        cb(peerId, reason);
      } catch (err) {
        console.error('[voice] onPeerLinkFailed:', err);
      }
    }
  }

  private handleRemoteStream(
    peerId: string,
    stream: MediaStream,
    metadata?: VoiceStreamMeta,
  ): void {
    // A stream that lands after disable() belongs to nobody: drop it.
    if (!this.active) return;
    if (this.departed.has(peerId)) return;
    const peer = this.peerState(peerId);
    peer.stream = stream;
    const track = stream.getAudioTracks()[0];
    if (track) this.bindTrack(peerId, track);
    if (metadata && !peer.stateKnown) {
      this.setTalking(peerId, metadata.talking && !metadata.muted);
    }
    for (const cb of [...this.streamCbs]) {
      try {
        cb(peerId, stream);
      } catch (err) {
        console.error('[voice] onPeerStream:', err);
      }
    }
  }

  /**
   * Fallback talking detector: some engines do not tell the far side that a
   * track was muted, so we watch the remote track's mute events. Once the peer
   * sends an explicit state signal that signal is authoritative.
   */
  private bindTrack(peerId: string, track: MediaStreamTrack): void {
    track.addEventListener('unmute', () => {
      const peer = this.peers.get(peerId);
      if (peer && !peer.stateKnown) this.setTalking(peerId, true);
    });
    track.addEventListener('mute', () => {
      const peer = this.peers.get(peerId);
      if (peer && !peer.stateKnown) this.setTalking(peerId, false);
    });
  }

  /* --- signalling ---------------------------------------------------------- */

  private handleSignal(peerId: string, signal: VoiceSignal): void {
    // Signalling travels through the relay and can outrun the leave notice.
    if (this.departed.has(peerId)) return;
    switch (signal.kind) {
      case 'state': {
        const peer = this.peerState(peerId);
        peer.stateKnown = true;
        this.setTalking(peerId, signal.talking && !signal.muted);
        break;
      }
      case 'offer':
        void this.handleOffer(peerId, signal.sdp);
        break;
      case 'answer':
        void this.handleAnswer(peerId, signal.sdp);
        break;
      case 'ice':
        void this.handleIce(peerId, signal.candidate);
        break;
    }
  }

  private signal(peerId: string, signal: VoiceSignal): void {
    this.transport.sendVoiceSignal?.(peerId, signal);
  }

  /* --- relay-path WebRTC mesh --------------------------------------------- */

  private ensureLink(peerId: string): PeerLink | null {
    if (this.mode !== 'relay' || this.disposed) return null;
    if (this.departed.has(peerId) || !this.transport.peers.has(peerId)) return null;
    const existing = this.links.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const link: PeerLink = {
      pc,
      pendingIce: [],
      remoteSet: false,
      answered: false,
      offerSdp: '',
      retry: null,
      retries: 0,
      failedNotified: false,
    };
    this.links.set(peerId, link);

    const track = this.localTrack;
    const stream = this.localStream;
    if (track && stream) pc.addTrack(track, stream);
    else pc.addTransceiver('audio', { direction: 'recvonly' });

    pc.onicecandidate = (ev) => {
      if (ev.candidate)
        this.signal(peerId, { kind: 'ice', candidate: ev.candidate.toJSON() });
    };
    pc.ontrack = (ev) => {
      const remote = ev.streams[0] ?? new MediaStream([ev.track]);
      this.handleRemoteStream(peerId, remote);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        console.warn('[voice] peer connection failed:', peerId);
        this.notifyLinkFailed(peerId, link, 'connection-failed');
      }
    };

    void this.maybeOffer(peerId, link);
    return link;
  }

  /** Exactly one side offers: the lower peer id does. */
  private async maybeOffer(peerId: string, link: PeerLink): Promise<void> {
    if (this.transport.selfId >= peerId) return;
    try {
      const offer = await link.pc.createOffer();
      await link.pc.setLocalDescription(offer);
      link.offerSdp = offer.sdp ?? '';
      this.signal(peerId, { kind: 'offer', sdp: { type: offer.type, sdp: offer.sdp } });
      this.scheduleOfferRetry(peerId, link);
    } catch (err) {
      console.warn('[voice] offer failed:', err);
    }
  }

  private scheduleOfferRetry(peerId: string, link: PeerLink): void {
    if (link.retry) clearTimeout(link.retry);
    if (link.retries >= MAX_OFFER_RETRIES) {
      link.retry = null;
      // Terminal: every offer went unanswered. Surface it once (wave 72);
      // the link object (and this flag) dies with the peer in dropPeer().
      if (!link.answered) this.notifyLinkFailed(peerId, link, 'offer-unanswered');
      return;
    }
    link.retry = setTimeout(() => {
      link.retry = null;
      if (this.disposed || link.answered || !this.links.has(peerId)) return;
      if (!link.offerSdp) return;
      // A peer that already failed will not answer a tenth offer either. The
      // connection stays open so a late answer still lands.
      if (link.pc.connectionState === 'failed') return;
      if (link.retries >= MAX_OFFER_RETRIES) return;
      link.retries++;
      this.signal(peerId, {
        kind: 'offer',
        sdp: { type: 'offer', sdp: link.offerSdp },
      });
      this.scheduleOfferRetry(peerId, link);
    }, OFFER_RETRY_MS);
  }

  private async handleOffer(
    peerId: string,
    sdp: RTCSessionDescriptionInit,
  ): Promise<void> {
    // Without a microphone we cannot answer; the peer keeps retrying.
    if (!this.localStream) return;
    const link = this.ensureLink(peerId);
    if (!link) return;
    const pc = link.pc;
    try {
      if (pc.currentRemoteDescription?.sdp === sdp.sdp) {
        // Repeated offer: re-send the answer we already made.
        const local = pc.localDescription;
        if (local) {
          this.signal(peerId, {
            kind: 'answer',
            sdp: { type: local.type, sdp: local.sdp ?? '' },
          });
        }
        return;
      }
      await pc.setRemoteDescription(sdp);
      link.remoteSet = true;
      await this.flushIce(link);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.signal(peerId, {
        kind: 'answer',
        sdp: { type: answer.type, sdp: answer.sdp },
      });
    } catch (err) {
      console.warn('[voice] answer failed:', err);
    }
  }

  private async handleAnswer(
    peerId: string,
    sdp: RTCSessionDescriptionInit,
  ): Promise<void> {
    const link = this.links.get(peerId);
    if (!link) return;
    const pc = link.pc;
    try {
      await pc.setRemoteDescription(sdp);
      link.remoteSet = true;
      link.answered = true;
      if (link.retry) {
        clearTimeout(link.retry);
        link.retry = null;
      }
      await this.flushIce(link);
    } catch (err) {
      console.warn('[voice] answer handling failed:', err);
    }
  }

  private async handleIce(
    peerId: string,
    candidate: RTCIceCandidateInit,
  ): Promise<void> {
    const link = this.links.get(peerId);
    if (!link) return;
    if (!link.remoteSet) {
      link.pendingIce.push(candidate);
      return;
    }
    try {
      await link.pc.addIceCandidate(candidate);
    } catch (err) {
      console.warn('[voice] ice candidate rejected:', err);
    }
  }

  private async flushIce(link: PeerLink): Promise<void> {
    const queued = link.pendingIce;
    link.pendingIce = [];
    for (const candidate of queued) {
      try {
        await link.pc.addIceCandidate(candidate);
      } catch (err) {
        console.warn('[voice] ice candidate rejected:', err);
      }
    }
  }

  private closeLink(link: PeerLink): void {
    if (link.retry) {
      clearTimeout(link.retry);
      link.retry = null;
    }
    link.pc.onicecandidate = null;
    link.pc.ontrack = null;
    link.pc.onconnectionstatechange = null;
    try {
      link.pc.close();
    } catch {
      /* already closed */
    }
  }
}

/**
 * Create a push-to-talk voice channel on top of a transport.
 *
 * The caller owns playback: attach the streams from onPeerStream to an
 * <audio> element and call play() inside a user gesture.
 */
export function createVoiceChat(
  transport: Transport,
  opts?: { appId?: string },
): VoiceChat {
  return new VoiceChatImpl(transport, opts?.appId ?? DEFAULT_APP_ID);
}
