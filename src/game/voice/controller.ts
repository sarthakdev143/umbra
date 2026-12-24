/**
 * Game-side voice chat: the controller that owns the voice channel for one
 * session.
 *
 * src/net/voice.ts owns the WebRTC half of voice (capture, signalling, peer
 * links, the local meter). This module owns everything the game actually
 * touches:
 *
 *   - the DOM half: one hidden <audio> element per remote peer, attached to
 *     the body and removed again on dispose(),
 *   - the autoplay rule: browsers refuse to start media before the first user
 *     gesture, so a refused play() is remembered and retried from the next
 *     gesture (retryPlayback()),
 *   - the HUD half: a peers list with a talking flag and a level per peer,
 *   - the lifecycle: push-to-talk is released when the window loses focus, so
 *     a stuck key can never leave the microphone live,
 *   - the degradation: a denied microphone reports 'denied' and the match
 *     simply continues without voice.
 *
 * Nothing here throws into the game loop. enable() never rejects: the outcome
 * arrives through onStatus ('live', 'denied' or 'failed').
 */

import { createVoiceChat, type VoiceChat } from '../../net/voice.js';
import type { Transport } from '../../net/protocol.js';

/** One remote participant in the voice channel. */
export interface VoicePeer {
  id: string;
  talking: boolean;
  level: number;
}

/** Lifecycle of the voice channel, as reported by onStatus. */
type VoiceStatus = 'idle' | 'requesting' | 'live' | 'denied' | 'failed';

export interface VoiceController {
  /** True when the browser supports a microphone. */
  readonly supported: boolean;
  /** True while the local player is transmitting. */
  readonly talking: boolean;
  /** True once the microphone is live. */
  readonly enabled: boolean;
  /** Ask for the microphone. Safe to call more than once. */
  enable(): Promise<void>;
  /** Release the microphone and every remote stream. */
  disable(): void;
  /** Push-to-talk. While true the local track is transmitted. */
  setPushToTalk(on: boolean): void;
  /** Retry the remote streams the browser refused to start playing. */
  retryPlayback(): void;
  /** The peers currently in the voice channel, with their speaking state. */
  readonly peers: readonly VoicePeer[];
  /** Fires when a peer starts or stops talking. */
  onSpeakingChange(cb: (peerId: string, talking: boolean) => void): () => void;
  /**
   * Fires once when a peer voice link dies terminally (connection failed,
   * or every offer unanswered). A leave/rejoin starts a new episode.
   */
  onPeerLinkFailed(
    cb: (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void,
  ): () => void;
  /** Fires when the local input level changes (for a speaking indicator). */
  onLevel(cb: (level: number) => void): () => void;
  /** Fires when the voice channel becomes ready or fails. */
  onStatus(
    cb: (
      state: 'idle' | 'requesting' | 'live' | 'denied' | 'failed',
      detail?: string,
    ) => void,
  ): () => void;
  dispose(): void;
}

/** Analyser window for the per-peer meters. */
const METER_FFT = 256;
/** RMS -> 0..1 gain. Speech sits well below full scale. */
const LEVEL_GAIN = 3.2;
/** Level change that is worth telling the HUD about. */
const LEVEL_EPSILON = 0.01;

/** Byte buffer the analyser fills. Derived from the DOM lib so it stays valid across TypeScript versions. */
type MeterBuffer = Parameters<AnalyserNode['getByteTimeDomainData']>[0];

/** The meter chain of one remote peer. */
interface PeerMeter {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buf: MeterBuffer;
  level: number;
}

/** Speaking state of one remote peer. */
interface PeerState {
  talking: boolean;
  level: number;
}

function describeError(err: unknown): string {
  if (err instanceof DOMException) return `${err.name}: ${err.message}`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/**
 * True when the browser refused the microphone because the user said no.
 * The voice module wraps the original DOMException into a plain Error, so the
 * only evidence left is the name inside the message.
 */
function looksDenied(detail: string): boolean {
  const text = detail.toLowerCase();
  return text.includes('notallowederror') || text.includes('permission denied');
}

class VoiceControllerImpl implements VoiceController {
  private readonly transport: Transport;
  private readonly voice: VoiceChat;

  private readonly unsubs: Array<() => void> = [];
  private readonly speakingCbs = new Set<(peerId: string, talking: boolean) => void>();
  private readonly linkFailedCbs = new Set<
    (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void
  >();
  private readonly levelCbs = new Set<(level: number) => void>();
  private readonly statusCbs = new Set<(state: VoiceStatus, detail?: string) => void>();

  private status: VoiceStatus = 'idle';
  private statusDetail: string | undefined;
  private enabling: Promise<void> | null = null;
  /** Bumped by enable()/disable()/dispose(); a stale enable() must not report 'live'. */
  private enableGen = 0;

  private readonly peerStates = new Map<string, PeerState>();
  private peersView: readonly VoicePeer[] = [];

  private readonly audioEls = new Map<string, HTMLAudioElement>();
  private readonly pendingPlayback = new Set<HTMLAudioElement>();

  private remoteCtx: AudioContext | null = null;
  private readonly peerMeters = new Map<string, PeerMeter>();
  private meterRaf = 0;
  private meterTimer: ReturnType<typeof setInterval> | null = null;

  private disposed = false;

  constructor(transport: Transport) {
    this.transport = transport;
    this.voice = createVoiceChat(transport);

    this.unsubs.push(
      this.voice.onPeerTalking((id, talking) => this.handlePeerTalking(id, talking)),
      this.voice.onPeerStream((id, stream) => this.handlePeerStream(id, stream)),
      this.voice.onPeerLeave((id) => this.handlePeerLeave(id)),
      this.voice.onLevel((level) => this.emitLevel(level)),
      this.voice.onPeerLinkFailed((id, reason) => this.emitLinkFailed(id, reason)),
    );

    // A stuck key must never leave the microphone live.
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    // Browsers block autoplay until the page has a user gesture.
    window.addEventListener('pointerdown', this.onUserGesture);
    window.addEventListener('keydown', this.onUserGesture);
  }

  /* --- public surface ------------------------------------------------------ */

  get supported(): boolean {
    return this.voice.supported;
  }

  get talking(): boolean {
    return this.voice.isTalking;
  }

  get enabled(): boolean {
    return this.voice.enabled;
  }

  get peers(): readonly VoicePeer[] {
    return this.peersView;
  }

  enable(): Promise<void> {
    if (this.disposed) {
      this.setStatus('failed', 'The voice controller has been disposed');
      return Promise.resolve();
    }
    if (this.voice.enabled) {
      this.setStatus('live');
      return Promise.resolve();
    }
    if (!this.enabling) {
      const gen = ++this.enableGen;
      const run = this.runEnable(gen);
      this.enabling = run;
      // Identity-checked, so a stale run cannot clear a newer one.
      const clear = (): void => {
        if (this.enabling === run) this.enabling = null;
      };
      void run.then(clear, clear);
    }
    return this.enabling;
  }

  disable(): void {
    if (this.disposed) return;
    // Cancels an enable() whose microphone request is still in flight, and
    // releases the shared promise so the next enable() actually starts again.
    this.enableGen++;
    this.enabling = null;
    this.voice.disable();
    this.releaseRemoteAudio();
    this.clearPeers();
    this.setStatus('idle');
  }

  setPushToTalk(on: boolean): void {
    if (this.disposed) return;
    this.voice.setPushToTalk(on);
  }

  retryPlayback(): void {
    if (this.disposed || this.pendingPlayback.size === 0) return;
    for (const el of [...this.pendingPlayback]) {
      this.tryPlay(el);
    }
  }

  onSpeakingChange(cb: (peerId: string, talking: boolean) => void): () => void {
    this.speakingCbs.add(cb);
    return () => {
      this.speakingCbs.delete(cb);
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

  onStatus(cb: (state: VoiceStatus, detail?: string) => void): () => void {
    this.statusCbs.add(cb);
    // A late subscriber still learns where the channel stands.
    try {
      cb(this.status, this.statusDetail);
    } catch (err) {
      console.error('[voice] onStatus:', err);
    }
    return () => {
      this.statusCbs.delete(cb);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enableGen++;
    this.setStatus('idle');
    this.voice.dispose();
    this.releaseRemoteAudio();
    this.clearPeers();
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointerdown', this.onUserGesture);
    window.removeEventListener('keydown', this.onUserGesture);
    this.speakingCbs.clear();
    this.linkFailedCbs.clear();
    this.levelCbs.clear();
    this.statusCbs.clear();
  }

  /* --- lifecycle ----------------------------------------------------------- */

  private async runEnable(gen: number): Promise<void> {
    this.setStatus('requesting');
    try {
      await this.voice.enable();
    } catch (err) {
      // A disable()/dispose() overtook this request; its outcome is moot.
      if (this.disposed || gen !== this.enableGen) return;
      // The match stays playable: voice is simply off.
      const detail = describeError(err);
      this.setStatus(looksDenied(detail) ? 'denied' : 'failed', detail);
      return;
    }
    if (this.disposed || gen !== this.enableGen) return;
    this.setStatus('live');
  }

  private readonly onBlur = (): void => {
    this.setPushToTalk(false);
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.setPushToTalk(false);
  };

  private readonly onUserGesture = (): void => {
    this.retryPlayback();
  };

  /* --- remote peers -------------------------------------------------------- */

  private handlePeerTalking(peerId: string, talking: boolean): void {
    // A signal that arrives after disable() is about a channel we left.
    if (this.disposed || !this.voice.enabled) return;
    if (peerId === this.transport.selfId) return;
    const known = this.peerStates.has(peerId);
    const state = this.peerState(peerId);
    const changed = state.talking !== talking;
    state.talking = talking;
    if (changed || !known) this.rebuildPeers();
    if (changed) this.emitSpeaking(peerId, talking);
  }

  private handlePeerStream(peerId: string, stream: MediaStream): void {
    if (this.disposed || !this.voice.enabled) return;
    if (peerId === this.transport.selfId) return;
    this.peerState(peerId);
    this.attachAudio(peerId, stream);
    this.startPeerMeter(peerId, stream);
    this.rebuildPeers();
  }

  /** The peer left: its element, meter and state go with it. */
  private handlePeerLeave(peerId: string): void {
    if (this.disposed) return;
    this.stopPeerMeter(peerId);
    const el = this.audioEls.get(peerId);
    if (el) {
      this.audioEls.delete(peerId);
      this.pendingPlayback.delete(el);
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch (err) {
        console.warn('[voice] could not release an audio element:', err);
      }
    }
    if (this.peerStates.delete(peerId)) this.rebuildPeers();
  }

  private peerState(peerId: string): PeerState {
    let state = this.peerStates.get(peerId);
    if (!state) {
      state = { talking: false, level: 0 };
      this.peerStates.set(peerId, state);
    }
    return state;
  }

  private rebuildPeers(): void {
    const list: VoicePeer[] = [];
    for (const [id, state] of this.peerStates) {
      list.push({ id, talking: state.talking, level: state.level });
    }
    this.peersView = list;
  }

  private clearPeers(): void {
    this.peerStates.clear();
    this.rebuildPeers();
  }

  /* --- remote audio -------------------------------------------------------- */

  private attachAudio(peerId: string, stream: MediaStream): void {
    let el = this.audioEls.get(peerId);
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.dataset.umbraVoicePeer = peerId;
      el.setAttribute('aria-hidden', 'true');
      // Kept in the layout flow but invisible, so the browser keeps playing it.
      el.style.position = 'absolute';
      el.style.width = '0';
      el.style.height = '0';
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      document.body.appendChild(el);
      this.audioEls.set(peerId, el);
    }
    if (el.srcObject !== stream) el.srcObject = stream;
    this.tryPlay(el);
  }

  /** Start playback; a refusal is remembered until the next user gesture. */
  private tryPlay(el: HTMLAudioElement): void {
    // A peer that left while play() was still settling took its element with
    // it: re-adding that detached element would keep it alive for ever.
    const refused = (): void => {
      if (!this.disposed && el.isConnected) this.pendingPlayback.add(el);
    };
    try {
      void el.play().then(() => {
        if (!this.disposed) this.pendingPlayback.delete(el);
      }, refused);
    } catch (err) {
      refused();
      console.warn('[voice] playback refused:', err);
    }
  }

  private releaseRemoteAudio(): void {
    for (const el of this.audioEls.values()) {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch (err) {
        console.warn('[voice] could not release an audio element:', err);
      }
    }
    this.audioEls.clear();
    this.pendingPlayback.clear();
    this.stopPeerMeters();
  }

  /* --- peer level meters --------------------------------------------------- */

  private ensureRemoteContext(): AudioContext | null {
    if (this.remoteCtx) return this.remoteCtx;
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.remoteCtx = ctx;
      void ctx.resume().catch(() => undefined);
      return ctx;
    } catch (err) {
      console.warn('[voice] no audio context for the peer meters:', err);
      return null;
    }
  }

  private startPeerMeter(peerId: string, stream: MediaStream): void {
    const ctx = this.ensureRemoteContext();
    if (!ctx) return;
    const previous = this.peerMeters.get(peerId);
    if (previous) {
      previous.source.disconnect();
      previous.analyser.disconnect();
      this.peerMeters.delete(peerId);
    }
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = METER_FFT;
      analyser.smoothingTimeConstant = 0.7;
      // Deliberately not connected to the destination: the meter must not echo.
      source.connect(analyser);
      const buf: MeterBuffer = new Uint8Array(analyser.fftSize);
      this.peerMeters.set(peerId, { source, analyser, buf, level: 0 });
    } catch (err) {
      console.warn('[voice] peer meter unavailable:', err);
      return;
    }
    this.startMeterLoop();
  }

  private stopPeerMeter(peerId: string): void {
    const meter = this.peerMeters.get(peerId);
    if (!meter) return;
    this.peerMeters.delete(peerId);
    try {
      meter.source.disconnect();
      meter.analyser.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this.peerMeters.size === 0) this.stopMeterLoop();
  }

  private stopPeerMeters(): void {
    for (const meter of this.peerMeters.values()) {
      try {
        meter.source.disconnect();
        meter.analyser.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.peerMeters.clear();
    this.stopMeterLoop();
    const ctx = this.remoteCtx;
    this.remoteCtx = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  private startMeterLoop(): void {
    if (this.disposed || this.meterRaf || this.meterTimer !== null) return;
    const g = globalThis as unknown as {
      requestAnimationFrame?: (cb: () => void) => number;
    };
    if (typeof g.requestAnimationFrame === 'function') {
      const raf = g.requestAnimationFrame;
      this.meterRaf = raf.call(globalThis, () => this.meterTick());
    } else {
      this.meterTimer = setInterval(() => this.meterTick(), 50);
    }
  }

  private stopMeterLoop(): void {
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
  }

  private meterTick(): void {
    this.meterRaf = 0;
    let changed = false;
    for (const [peerId, meter] of this.peerMeters) {
      meter.analyser.getByteTimeDomainData(meter.buf);
      let sum = 0;
      for (let i = 0; i < meter.buf.length; i++) {
        const v = (meter.buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / meter.buf.length);
      const raw = Math.min(1, rms * LEVEL_GAIN);
      const level = meter.level * 0.5 + raw * 0.5;
      if (Math.abs(level - meter.level) > LEVEL_EPSILON) {
        meter.level = level;
        const state = this.peerStates.get(peerId);
        if (state) {
          state.level = level;
          changed = true;
        }
      }
    }
    if (changed) this.rebuildPeers();
    if (!this.disposed && this.peerMeters.size > 0) this.startMeterLoop();
  }

  /* --- events -------------------------------------------------------------- */

  private emitSpeaking(peerId: string, talking: boolean): void {
    for (const cb of [...this.speakingCbs]) {
      try {
        cb(peerId, talking);
      } catch (err) {
        console.error('[voice] onSpeakingChange:', err);
      }
    }
  }

  private emitLinkFailed(
    peerId: string,
    reason: 'connection-failed' | 'offer-unanswered',
  ): void {
    for (const cb of [...this.linkFailedCbs]) {
      try {
        cb(peerId, reason);
      } catch (err) {
        console.error('[voice] onPeerLinkFailed:', err);
      }
    }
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

  private setStatus(state: VoiceStatus, detail?: string): void {
    if (state === this.status && detail === this.statusDetail) return;
    this.status = state;
    this.statusDetail = detail;
    for (const cb of [...this.statusCbs]) {
      try {
        cb(state, detail);
      } catch (err) {
        console.error('[voice] onStatus:', err);
      }
    }
  }
}

/**
 * Create the voice controller for one session.
 *
 * The controller owns the microphone, the remote audio elements and the
 * speaking state for as long as it lives; dispose() gives all of it back.
 */
export function createVoiceController(transport: Transport): VoiceController {
  return new VoiceControllerImpl(transport);
}
