/**
 * Umbra — audio engine.
 *
 * Bus graph (everything is built lazily, once, and reused):
 *
 *   music   ─┐
 *   sfx     ─┤
 *   ambience─┼─> master ─> volume ─> compressor ─> destination
 *   voice   ─┘
 *
 * Spatial sources get a pooled chain:
 *
 *   source ─> input gain ─> lowpass (occlusion) ─> HRTF panner ─> sfx bus
 *
 * Sounds are resolved in two steps: a recorded file published in the
 * runtime asset manifest first (decoded with decodeAudioData), then the
 * procedural generators (the Phasmophobia-style voices synthesised in
 * synthesis.ts) as the fallback when the file is absent or fails. A missing
 * file is a silent no-op on the sample path — it never throws.
 *
 * Depends on nothing outside src/audio and the shared Vec3 type.
 */

import type { GhostAudioCue, Vec3 } from '../core/types';
import type { AudioBus, AudioEngine, AudioHandle, AudioSubBus } from './index';
import { AmbienceMix } from './ambience';
import { FootstepMachine, parseFootstepSurface } from './footsteps';
import { getGenerator, type ProceduralVoice } from './synthesis';
import {
  PannerPool,
  applyOcclusion,
  applyReachGain,
  emfLevelScale,
  setListenerPose,
  setPannerPosition,
  type OcclusionProvider,
  type SpatialChain,
} from './spatial';

/** Buses that exist below master. */
type SubBus = 'music' | 'sfx' | 'ambience' | 'voice';

const SUB_BUSES: readonly SubBus[] = ['music', 'sfx', 'ambience', 'voice'];

/** How long a continuous generator may live when triggered as a one-shot. */
const CONTINUOUS_ONE_SHOT_MS = 4000;

interface OneShotEntry {
  voice: ProceduralVoice;
  gain: GainNode;
}

interface SpatialEntry {
  chain: SpatialChain;
  gain: GainNode;
  /** Level envelope node between the base gain and the spatial chain. */
  levelGain: GainNode;
  pos: Vec3;
  voice: ProceduralVoice | null;
  source: AudioBufferSourceNode | null;
  /** Sound id the handle was opened for, or null for a ghost cue. */
  id: string | null;
  /** Rate asked for when the source was opened. */
  baseRate: number;
  /** Last continuous level value (setLevel), or null before one is set. */
  level: number | null;
  stopped: boolean;
}

/** Distance between two points. */
function distanceBetween(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function clampGain(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return v < 0 ? 0 : v > 4 ? 4 : v;
}

/** Normalise an id into a lookup key: lower case, no extension, _ separated. */
function normalizeId(id: string): string {
  return id
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Engine cue id -> the manifest id of the recording cast for that cue.
 *
 * The manifest names files by asset (`door_open_creak`); the game asks by
 * cue (`doorCreak` -> `doorcreak`). Without this table the recorded-first
 * probe can never match a door, switch or break cue, so the synthesiser
 * always won and the fetched recordings shipped unheard. Each row is a
 * deliberate casting: the recording replaces the synth for that cue only,
 * and the synth remains the fallback when the file is absent.
 */
const RECORDED_ALIASES: Readonly<Record<string, string>> = {
  doorcreak: 'door_open_creak',
  doorslam: 'door_slam',
  glassbreak: 'glass_break',
  switchclick: 'switch_click',
  toydrop: 'toy_drop',
  bodyfall: 'body_fall_heavy',
  ghostfootstep: 'ghost_footstep',
  radiostatic: 'radio_static',
};

/** A manifest key's step aliases: footstep_gravel and footsteps_gravel are one sound. */
function sampleKeyVariants(key: string): string[] {
  const keys = [key];
  const alias = RECORDED_ALIASES[key];
  if (alias) keys.push(alias);
  if (key.startsWith('footsteps_')) {
    keys.push('footstep_' + key.slice('footsteps_'.length));
  } else if (key.startsWith('footstep_')) {
    keys.push('footsteps_' + key.slice('footstep_'.length));
  }
  return keys;
}

function isEmfId(id: string | null): boolean {
  if (!id) return false;
  const key = id.toLowerCase().replace(/[^a-z0-9]/g, '');
  return key === 'emf' || key === 'emfbuzz' || key === 'emfbeep';
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/** Turn a manifest path into a URL relative to the served base path. */
function toAssetUrl(path: string): string | null {
  const clean = path.trim().replace(/^\.?\//, '');
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('assets/')) return clean;
  if (clean.startsWith('audio/')) return 'assets/' + clean;
  return 'assets/audio/' + clean;
}

function pickString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
}

/** Playback rate including a detune in cents. */
function rateWithDetune(rate: number, detune: number): number {
  const r = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const d = Number.isFinite(detune) ? detune : 0;
  return r * Math.pow(2, d / 1200);
}

function getAudioContextConstructor():
  (new (options?: AudioContextOptions) => AudioContext) | null {
  const scope = globalThis as unknown as {
    AudioContext?: new (options?: AudioContextOptions) => AudioContext;
    webkitAudioContext?: new (options?: AudioContextOptions) => AudioContext;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

const DEAD_HANDLE: AudioHandle = {
  stop: () => undefined,
  setGain: () => undefined,
  setPosition: () => undefined,
};

export class AudioEngineImpl implements AudioEngine {
  private ctx: AudioContext | null = null;
  private initPromise: Promise<void> | null = null;

  private masterGain: GainNode | null = null;
  private volumeGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterBase = 1;

  private readonly busNodes = new Map<SubBus, GainNode>();
  private readonly busBase = new Map<SubBus, number>();

  private pool: PannerPool | null = null;
  private ambience: AmbienceMix | null = null;
  private readonly footsteps = new FootstepMachine();

  private listenerPos: Vec3 | null = null;
  private occlusionProvider: OcclusionProvider | null = null;
  private lastOcclusionAt = -1;

  private readonly oneShots = new Set<OneShotEntry>();
  private readonly spatial = new Set<SpatialEntry>();

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  private readonly manifest = new Map<string, string>();
  private readonly missing = new Set<string>();
  private manifestLoaded = false;

  private duckAmount = 0;
  private readyFlag = false;

  /* ------------------------------------------------------------- lifecycle */

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) {
      console.warn('[audio] Web Audio is unavailable in this environment.');
      return;
    }
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.buildBusGraph(ctx);
      this.pool = new PannerPool(ctx);
      const ambienceBus = this.busNodes.get('ambience');
      if (ambienceBus) this.ambience = new AmbienceMix(ctx, ambienceBus);
      await this.loadManifest();
      // ctx.resume() stays PENDING until the browser has a user gesture — it does not
      // reject, so awaiting it here would deadlock the boot sequence. Fire it and let
      // the game resume the context from its first click handler instead.
      void ctx.resume().catch(() => undefined);
      this.readyFlag = true;
    } catch (err) {
      console.warn('[audio] init failed:', err);
    }
  }

  async resume(): Promise<void> {
    if (!this.ctx) await this.init();
    const ctx = this.ctx;
    if (!ctx) return;
    // Called from a user gesture, so the promise should settle; the timeout is a
    // safety net so a browser that ignores the gesture cannot stall the caller.
    await Promise.race([
      ctx.resume().catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  }

  get ready(): boolean {
    return this.readyFlag;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Full teardown: stop everything, release the pool and close the context. */
  dispose(): void {
    this.stopAll();
    this.pool?.disposeAll();
    this.pool = null;
    this.ambience?.dispose();
    this.ambience = null;
    for (const node of this.busNodes.values()) {
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.busNodes.clear();
    try {
      this.masterGain?.disconnect();
      this.volumeGain?.disconnect();
      this.compressor?.disconnect();
    } catch {
      /* ignore */
    }
    this.masterGain = null;
    this.volumeGain = null;
    this.compressor = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.readyFlag = false;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }

  /* ------------------------------------------------------------ bus graph */

  private buildBusGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.masterBase;

    const volume = ctx.createGain();
    volume.gain.value = 1;

    const compressor = ctx.createDynamicsCompressor();
    // The compressor is the safety net at the end of the chain: it catches
    // what the layers stack up to and keeps the output inside the headroom.
    //
    // Its threshold has to sit above the level the room itself plays at, or
    // it stops being a safety net and becomes a second volume control on the
    // beds: the room would be squeezed all night, and the eight locations
    // would not keep the relative loudness their beds were written at. The
    // loudest room measured - the campsite, whose rain sits under four beds
    // - plays at -13 dBFS on its own, so the threshold is set at -6 dB: above
    // the room, and low enough to catch a hunt cry over the rain.
    compressor.threshold.value = -6;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;

    master.connect(volume);
    volume.connect(compressor);
    compressor.connect(ctx.destination);

    this.masterGain = master;
    this.volumeGain = volume;
    this.compressor = compressor;

    for (const name of SUB_BUSES) {
      const gain = ctx.createGain();
      // A bus level asked for before the graph existed is kept: the mix
      // sets the room's level when the director is made, and the director
      // can be made before the engine has been started.
      const base = this.busBase.get(name) ?? 1;
      gain.gain.value = base;
      gain.connect(master);
      this.busNodes.set(name, gain);
      this.busBase.set(name, base);
    }
  }

  setBus(bus: AudioBus, gain: number): void {
    const value = Math.max(0, Number.isFinite(gain) ? gain : 0);
    const t = this.ctx?.currentTime ?? 0;

    if (bus === 'master') {
      this.masterBase = value;
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(value, t, 0.03);
      return;
    }
    if (bus === 'sfx' || bus === 'music' || bus === 'ambience' || bus === 'voice') {
      this.busBase.set(bus, value);
      this.applyBusGains();
    }
  }

  /** Duck the music and ambience buses (sfx and voice are untouched). */
  duck(intensity: number): void {
    this.duckAmount = Math.max(
      0,
      Math.min(1, Number.isFinite(intensity) ? intensity : 0),
    );
    this.applyBusGains();
  }

  setMasterVolume(v: number): void {
    const value = Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 0));
    if (this.volumeGain) {
      this.volumeGain.gain.setTargetAtTime(value, this.ctx?.currentTime ?? 0, 0.02);
    }
  }

  private applyBusGains(): void {
    const t = this.ctx?.currentTime ?? 0;
    for (const [name, node] of this.busNodes) {
      const base = this.busBase.get(name) ?? 1;
      const duck =
        name === 'music' || name === 'ambience' ? 1 - 0.8 * this.duckAmount : 1;
      node.gain.setTargetAtTime(Math.max(0, base * duck), t, 0.06);
    }
  }

  /* -------------------------------------------------------------- listener */

  setListener(pos: Vec3, forward: Vec3, up: Vec3): void {
    this.listenerPos = { x: pos.x, y: pos.y, z: pos.z };
    const ctx = this.ctx;
    if (!ctx) return;
    setListenerPose(ctx, pos, forward, up);
    this.updateSpatialAll();
  }

  /** Install the game's occlusion raycast hook. */
  setOcclusionProvider(provider: OcclusionProvider | null): void {
    this.occlusionProvider = provider;
    if (provider) this.updateSpatialAll();
  }

  private updateSpatialAll(): void {
    const listener = this.listenerPos;
    if (!listener) return;
    const now = this.ctx?.currentTime ?? 0;
    // Occlusion changes slowly — 20 Hz is plenty and keeps the raycast cheap.
    if (now - this.lastOcclusionAt < 0.05) return;
    this.lastOcclusionAt = now;
    for (const entry of this.spatial) {
      this.updateSpatialFor(entry);
    }
  }

  /**
   * Bring one emitter up to date: how far it is, and how much of it gets
   * through the walls.
   *
   * The reach and the occlusion are both read here, so a sound that is
   * only heard close by is quieter inside its reach and never louder.
   */
  private updateSpatialFor(entry: SpatialEntry): void {
    const listener = this.listenerPos;
    if (!listener) return;
    const distance = distanceBetween(listener, entry.pos);
    applyReachGain(entry.chain, distance);
    // A recorded EMF layer follows the same level/distance curve as the
    // synthesised buzz; the procedural voice maps setLevel itself.
    if (entry.source && entry.level !== null && isEmfId(entry.id)) {
      this.applySpatialLevel(entry, distance);
    }
    const provider = this.occlusionProvider;
    if (!provider) return;
    applyOcclusion(entry.chain, provider(listener, entry.pos));
  }

  /**
   * Put the continuous level onto a recorded spatial source.
   *
   * EMF uses the spatial level/distance envelope; the other layers use the
   * plain 0..1 level their procedural generators expect from setLevel.
   * Procedural voices are left to their own setLevel.
   */
  private applySpatialLevel(entry: SpatialEntry, distance?: number): void {
    if (!entry.source || entry.level === null) return;
    const ctx = this.ctx;
    if (!ctx) return;
    const d =
      distance ?? (this.listenerPos ? distanceBetween(this.listenerPos, entry.pos) : 0);
    const t = ctx.currentTime;
    if (isEmfId(entry.id)) {
      const scale = emfLevelScale(entry.level, d, entry.chain.maxDistance);
      entry.levelGain.gain.setTargetAtTime(scale.gain, t, 0.05);
      try {
        entry.source.playbackRate.setTargetAtTime(
          rateWithDetune(entry.baseRate * scale.rate, 0),
          t,
          0.05,
        );
      } catch {
        /* ignore */
      }
      return;
    }
    const l = Number.isFinite(entry.level) ? Math.min(1, Math.max(0, entry.level)) : 0;
    entry.levelGain.gain.setTargetAtTime(l, t, 0.05);
  }

  /* ------------------------------------------------------------- playback */

  playOneShot(
    id: string | GhostAudioCue,
    opts: { gain?: number; rate?: number; detune?: number; bus?: AudioSubBus } = {},
  ): void {
    const ctx = this.ctx;
    const bus = this.busNodes.get(opts.bus ?? 'sfx');
    if (!ctx || !bus) return;

    // A cue is already the voice (it names no file); synthesise it directly.
    if (typeof id !== 'string') {
      this.playProceduralOneShot(id, opts, ctx, bus);
      return;
    }

    // Recorded file first; the synthesiser is only the fallback when the file
    // is absent or fails to fetch/decode. A generator-backed id that the
    // loaded manifest does not publish skips the probe so synthesis stays
    // immediate instead of waiting on 404s.
    const key = normalizeId(id);
    if (key && (this.missing.has(key) || this.synthesiseDirectly(id, key))) {
      this.playProceduralOneShot(id, opts, ctx, bus);
      return;
    }
    void this.loadSample(id).then((buffer) => {
      const live = this.ctx;
      const target = live ? this.busNodes.get(opts.bus ?? 'sfx') : null;
      if (!live || !target) return;
      if (buffer) {
        this.playRecordedOneShot(buffer, opts, live, target);
        return;
      }
      this.playProceduralOneShot(id, opts, live, target);
    });
  }

  private playRecordedOneShot(
    buffer: AudioBuffer,
    opts: { gain?: number; rate?: number; detune?: number },
    ctx: AudioContext,
    bus: AudioNode,
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rateWithDetune(opts.rate ?? 1, opts.detune ?? 0);
    const gain = ctx.createGain();
    gain.gain.value = clampGain(opts.gain ?? 1);
    source.connect(gain);
    gain.connect(bus);
    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    };
    source.start();
  }

  private playProceduralOneShot(
    id: string | GhostAudioCue,
    opts: { gain?: number; rate?: number; detune?: number },
    ctx: AudioContext,
    bus: AudioNode,
  ): void {
    const voice = this.buildProcedural(id, opts.rate ?? 1);
    if (!voice) return;
    const gain = ctx.createGain();
    gain.gain.value = clampGain(opts.gain ?? 1);
    voice.output.connect(gain);
    gain.connect(bus);

    const entry: OneShotEntry = { voice, gain };
    this.oneShots.add(entry);
    const life = Number.isFinite(voice.duration)
      ? voice.duration * 1000 + 150
      : CONTINUOUS_ONE_SHOT_MS;
    setTimeout(() => this.releaseOneShot(entry), life);
  }

  playSpatial(
    id: string | GhostAudioCue,
    pos: Vec3,
    opts: {
      gain?: number;
      rate?: number;
      loop?: boolean;
      maxDistance?: number;
      bus?: AudioSubBus;
    } = {},
  ): AudioHandle {
    const ctx = this.ctx;
    const bus = this.busNodes.get(opts.bus ?? 'sfx');
    if (!ctx || !bus || !this.pool) return DEAD_HANDLE;

    const reach = opts.maxDistance ?? 0;
    const chain = this.pool.acquire(
      bus,
      Number.isFinite(reach) && reach > 0 ? reach : 0,
    );
    const gain = ctx.createGain();
    gain.gain.value = clampGain(opts.gain ?? 1);
    const levelGain = ctx.createGain();
    levelGain.gain.value = 1;
    gain.connect(levelGain);
    levelGain.connect(chain.input);
    setPannerPosition(chain.panner, pos);

    const entry: SpatialEntry = {
      chain,
      gain,
      levelGain,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      voice: null,
      source: null,
      id: typeof id === 'string' ? id : null,
      baseRate: opts.rate ?? 1,
      level: null,
      stopped: false,
    };
    this.spatial.add(entry);

    const key = typeof id === 'string' ? normalizeId(id) : '';
    if (
      typeof id === 'string' &&
      key &&
      !this.missing.has(key) &&
      !this.synthesiseDirectly(id, key)
    ) {
      // Recorded file first, spatialised through the same chain; the
      // procedural voice is built only when the file is absent or fails.
      void this.loadSample(id).then((buffer) => {
        if (entry.stopped) return;
        const live = this.ctx;
        if (!live) return;
        if (buffer) {
          const source = live.createBufferSource();
          source.buffer = buffer;
          const generator = getGenerator(id);
          source.loop = opts.loop ?? generator?.kind === 'continuous';
          source.playbackRate.value = rateWithDetune(opts.rate ?? 1, 0);
          source.connect(gain);
          source.start();
          entry.source = source;
          this.applySpatialLevel(entry);
          return;
        }
        this.attachProceduralSpatial(entry, id, opts);
      });
    } else {
      this.attachProceduralSpatial(entry, id, opts);
    }

    this.updateSpatialFor(entry);

    return {
      stop: () => this.stopSpatial(entry),
      setGain: (g: number) => {
        gain.gain.setTargetAtTime(clampGain(g), ctx.currentTime, 0.02);
      },
      setPosition: (p: Vec3) => {
        entry.pos = { x: p.x, y: p.y, z: p.z };
        setPannerPosition(chain.panner, p);
        this.updateSpatialFor(entry);
      },
      setLevel: (value: number) => {
        entry.level = value;
        entry.voice?.setLevel?.(value);
        this.applySpatialLevel(entry);
      },
    };
  }

  /** Whether the loaded manifest explicitly publishes a recording for this key. */
  private hasManifestSample(key: string): boolean {
    return sampleKeyVariants(key).some((variant) => this.manifest.has(variant));
  }

  /** A sound the registry or footstep machine can synthesise without a file. */
  private synthesiseDirectly(id: string, key: string): boolean {
    if (!this.manifestLoaded || this.hasManifestSample(key)) return false;
    return getGenerator(id) !== null || parseFootstepSurface(id) !== null;
  }

  private attachProceduralSpatial(
    entry: SpatialEntry,
    id: string | GhostAudioCue,
    opts: { rate?: number },
  ): void {
    if (entry.stopped || entry.voice) return;
    const voice = this.buildProcedural(id, opts.rate ?? 1);
    if (!voice) return;
    voice.output.connect(entry.gain);
    entry.voice = voice;
    if (entry.level !== null) voice.setLevel?.(entry.level);
  }

  setAmbience(id: string, active: boolean, gain?: number): void {
    this.ambience?.set(id, active, gain);
  }

  stopAll(): void {
    for (const entry of [...this.oneShots]) this.releaseOneShot(entry);
    this.oneShots.clear();
    for (const entry of [...this.spatial]) this.stopSpatial(entry);
    this.spatial.clear();
    this.ambience?.stopAll();
  }

  private releaseOneShot(entry: OneShotEntry): void {
    if (!this.oneShots.has(entry)) return;
    this.oneShots.delete(entry);
    try {
      entry.voice.dispose();
    } catch {
      /* ignore */
    }
    try {
      entry.gain.disconnect();
    } catch {
      /* ignore */
    }
  }

  private stopSpatial(entry: SpatialEntry): void {
    if (entry.stopped) return;
    entry.stopped = true;
    this.spatial.delete(entry);

    const t = this.ctx?.currentTime ?? 0;
    try {
      entry.gain.gain.cancelScheduledValues(t);
      entry.gain.gain.setTargetAtTime(0, t, 0.02);
    } catch {
      /* ignore */
    }

    const stopAt = t + 0.08;
    try {
      entry.voice?.stop(stopAt);
    } catch {
      /* ignore */
    }
    try {
      entry.source?.stop();
    } catch {
      /* ignore */
    }

    setTimeout(() => {
      try {
        entry.voice?.dispose();
      } catch {
        /* ignore */
      }
      try {
        entry.source?.disconnect();
      } catch {
        /* ignore */
      }
      try {
        entry.gain.disconnect();
      } catch {
        /* ignore */
      }
      try {
        entry.levelGain.disconnect();
      } catch {
        /* ignore */
      }
      this.pool?.release(entry.chain);
    }, 130);
  }

  /** Build a procedural voice for an id or a cue, or null when nothing makes it. */
  private buildProcedural(
    id: string | GhostAudioCue,
    rate: number,
  ): ProceduralVoice | null {
    const ctx = this.ctx;
    if (!ctx) return null;

    const generator = getGenerator(id);
    if (generator) return generator.create(ctx, { rate });
    if (typeof id !== 'string') return null;

    const footstep = parseFootstepSurface(id);
    if (footstep) {
      return this.footsteps.create(ctx, footstep.surface, { rate, intensity: 0.8 });
    }
    return null;
  }

  /* --------------------------------------------------------------- samples */

  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch('assets/manifest.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const json: unknown = await res.json();
      this.ingestManifest(json);
      this.manifestLoaded = true;
    } catch {
      // No manifest yet — the conventional paths are tried instead.
    }
  }

  private ingestManifest(json: unknown): void {
    if (!json || typeof json !== 'object') return;
    const audio = (json as { audio?: unknown }).audio;
    if (!audio) return;

    if (Array.isArray(audio)) {
      for (const item of audio) {
        if (typeof item === 'string') {
          this.registerPath(item, item);
        } else if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          const path = pickString(record, [
            'path',
            'url',
            'file',
            'src',
            'location',
            'filename',
          ]);
          if (!path) continue;
          const id =
            pickString(record, ['id', 'name', 'key', 'sound', 'slug']) ??
            basename(path);
          this.registerPath(id, path);
        }
      }
      return;
    }

    if (typeof audio === 'object') {
      for (const [key, value] of Object.entries(audio as Record<string, unknown>)) {
        if (typeof value === 'string') {
          this.registerPath(key, value);
        } else if (value && typeof value === 'object') {
          const record = value as Record<string, unknown>;
          const path = pickString(record, [
            'path',
            'url',
            'file',
            'src',
            'location',
            'filename',
          ]);
          if (path) this.registerPath(key, path);
        }
      }
    }
  }

  private registerPath(id: string, path: string): void {
    const url = toAssetUrl(path);
    if (!url) return;
    const names = [normalizeId(id), normalizeId(basename(path))];
    for (const name of names) {
      if (!name) continue;
      for (const key of sampleKeyVariants(name)) {
        if (!this.manifest.has(key)) this.manifest.set(key, url);
      }
    }
  }

  /** Conventional locations probed when the manifest has no entry. */
  private sampleCandidates(key: string): string[] {
    const urls: string[] = [];
    const add = (url: string): void => {
      if (!urls.includes(url)) urls.push(url);
    };
    for (const variant of sampleKeyVariants(key)) {
      const parts = variant.split('_').filter(Boolean);
      const name = parts.length > 1 ? parts.slice(1).join('_') : variant;
      const categories: string[] = [];
      if (parts.length > 1) {
        categories.push(parts[0]);
        if (parts[0].endsWith('s')) categories.push(parts[0].slice(0, -1));
        else categories.push(parts[0] + 's');
      } else {
        categories.push('', 'ambience', 'sfx');
      }
      for (const category of categories) {
        for (const ext of ['.mp3', '.wav']) {
          if (category) {
            add(`assets/audio/${category}/${name}${ext}`);
            add(`assets/audio/${category}/${variant}${ext}`);
          } else {
            add(`assets/audio/${name}${ext}`);
            add(`assets/audio/${variant}${ext}`);
          }
        }
      }
    }
    return urls;
  }

  private loadSample(id: string): Promise<AudioBuffer | null> {
    const key = normalizeId(id);
    if (!key) return Promise.resolve(null);

    const cached = this.buffers.get(key);
    if (cached) return Promise.resolve(cached);
    if (this.missing.has(key)) return Promise.resolve(null);

    const inflight = this.pending.get(key);
    if (inflight) return inflight;

    const promise = this.fetchSample(key).then((buffer) => {
      this.pending.delete(key);
      if (buffer) this.buffers.set(key, buffer);
      else this.missing.add(key);
      return buffer;
    });
    this.pending.set(key, promise);
    return promise;
  }

  private async fetchSample(key: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return null;

    const urls: string[] = [];
    for (const variant of sampleKeyVariants(key)) {
      const fromManifest = this.manifest.get(variant);
      if (fromManifest && !urls.includes(fromManifest)) urls.push(fromManifest);
    }
    for (const url of this.sampleCandidates(key)) {
      if (!urls.includes(url)) urls.push(url);
    }

    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength === 0) continue;
        const buffer = await ctx.decodeAudioData(bytes);
        if (buffer) return buffer;
      } catch {
        // Missing file or decode failure — try the next candidate.
      }
    }
    return null;
  }
}
