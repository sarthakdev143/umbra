/**
 * Rendering pipeline.
 *
 * Realism choices: ACES filmic tone mapping, sRGB output, physically-based materials with
 * image-based lighting from a night HDRI (PMREM), soft shadow maps, SSAO for contact
 * shadows, a restrained bloom, and a final grade pass that reacts to the player's sanity.
 */

import * as THREE from 'three';
// The whole post-processing composer (base chain included) is imported
// lazily at the first match load, and SSAO/bloom/HDRI at first use: the
// menu renders direct and should not parse any of it. The type-only
// imports keep the field types below without the runtime cost.
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import type { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Pass } from 'three/addons/postprocessing/Pass.js';
import type { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

import type { PostFxParams, QualityLevel } from '../core/types';
import { CONFIG } from '../core/config';
import { applyPostFxParams, createGradePass, gradeForDread } from './postfx';
import { MIN_RENDER_SCALE } from './perf/budget';
import type { RenderReport } from './perf/measure';

export interface QualityProfile {
  pixelRatioCap: number;
  shadows: boolean;
  shadowMapSize: number;
  ssao: boolean;
  bloom: boolean;
  anisotropy: number;
  fog: boolean;
  /** Fraction of the canvas the scene is rendered at, then upscaled. */
  renderScale: number;
}

/** The post-processing passes a profile runs, in order. */
export type PassName = 'render' | 'ssao' | 'bloom' | 'grade' | 'output';

/**
 * The chain a profile runs.
 *
 * The chain is built from this list and from nothing else, so the list and
 * the chain that is built cannot disagree: the performance inspector checks
 * this list against the budget, and the renderer builds the chain from it.
 *
 * @param profile the quality profile
 * @returns the passes, in the order they run
 */
export function passesFor(profile: QualityProfile): PassName[] {
  const passes: PassName[] = ['render'];
  if (profile.ssao) passes.push('ssao');
  if (profile.bloom) passes.push('bloom');
  passes.push('grade', 'output');
  return passes;
}

/**
 * The size the renderer falls back to when there is no canvas to ask.
 *
 * The renderer is measured without a browser by the performance inspector,
 * and a window is not there either, so the canvas falls back to a plain
 * size rather than to nothing.
 */
const FALLBACK_SIZE: [number, number] = [1280, 720];

/**
 * How long a cached scene light count may stand before the walk is redone.
 * Backstop only: the signature in countLights catches structural change
 * immediately; this bounds what a signature cannot see.
 */
const LIGHT_COUNT_CACHE_MS = 1000;

/** Longest a level-load shader precompile may hold the loading screen. */
const PRELOAD_COMPILE_BUDGET_MS = 2000;

/**
 * Longest the composer chunk import may hold a match load. Same-origin
 * chunks land in milliseconds locally and on CI; 5s is generous for a slow
 * remote connection while still bounding a hung fetch well clear of the
 * loading screen becoming a hang.
 */
const COMPOSER_IMPORT_BUDGET_MS = 5000;

/** Rapid governor flips coalesce into one quality-change preload after this quiet gap. */
const QUALITY_PRELOAD_DEBOUNCE_MS = 150;

/* ------------------------------------------------------------------ the sky */

/** How far from the level centre the moon disc hangs, in metres. */
const SKY_MOON_DISTANCE = 180;

/** The radius of the moon disc: about 1.9 degrees at that distance. */
const SKY_MOON_RADIUS = 6;

/** The stars drawn on the night dome. */
const SKY_STAR_COUNT = 300;

/** The radius of the star dome around the level centre, in metres. */
const SKY_STAR_RADIUS = 190;

/**
 * The generator's moonlight direction before normalisation: its moon light
 * sits at centre + span * (0.4, 1.1, -0.9) aimed at the level centre.
 */
const SKY_MOON_DIRECTION = new THREE.Vector3(0.4, 1.1, -0.9).normalize();

/* ------------------------------------------------------------------ the beam */

/**
 * How far the visible cone of dust reaches, in metres.
 *
 * It is the reach of the torch itself, so the cone in the air and the light
 * on the wall are the same cone.
 */
export const BEAM_REACH = 7;

/**
 * How far in front of the lens the near end of the cone is, in metres.
 *
 * The cone used to start at the lens, which put the camera inside it: every
 * fragment of the frame was behind the cone's surface, so the whole picture
 * carried the beam's colour and the beam read as a veil over the game rather
 * than as a beam in front of the player. The near end is ahead of the lens
 * now, so the camera stands outside the cone and the cone is a thing in the
 * world that the player looks at.
 */
export const BEAM_NEAR = 0.6;

/**
 * How far from the lens the beam's alpha is fully up, in metres.
 *
 * The dust against the glass is not what a torch beam looks like, and a beam
 * that starts at the lens is a veil whatever the geometry says. The alpha
 * therefore rises from nothing at the lens, which is also what makes the
 * alpha at the camera zero whatever else changes.
 */
export const BEAM_NEAR_FADE = 1.2;

/** The beam's opacity where it is brightest. */
export const BEAM_OPACITY = 0.06;

/**
 * How much of the authored ambient fill survives with the torch off.
 *
 * 0.45 takes the renderer's 1.35 fill to ~0.61 and a level's 0.22 ambient
 * to ~0.10: moonlight through glass, enough for wall/floor silhouettes
 * but not a reading light (0.04 measured pitch black at mean 3.64, CI
 * 51771831352; 0.12 read near-black at 3.98, CI 51783453547; 0.2 at
 * 4.52, CI 51790689496 — shadows
 * need shapes. The torch beam
 * (16 candela spotlight, penumbra 0.9) then carries the room on its own,
 * with falloff instead of the old hard disc. Re-derive from the CI
 * dark-room capture (tools/capture-shots.mjs 14-dark-room, mean luma
 * <= 12/255 and <= 1/4 of torch-on) once it runs.
 */
export const TORCH_OFF_AMBIENT_SCALE = 0.45;

/**
 * Torch-off grades for the level's own lights (measured on CI capture
 * 51483017334: hemi-only grading left mean luma 32 vs 39 torch-on).
 * Moonlight through glass survives at 0.08 (re-derived CI 51747856732:
 * at the low profile shadows are off, so graded intensity is the only
 * occlusion the moon gets indoors; 0.25 left the torch-off room at
 * mean 28/255 vs the <=12 gate); room practicals and the flicker/TV
 * points drop to 0.05 — ember glow, never a reading light.
 */
export const TORCH_OFF_MOON_SCALE = 0.08;
// Round 8: 0.05 left every far room pitch black through a doorway at
// 18 m (shot 07, runs 51844812614-52025368407). 0.12 keeps a lit far
// room readable at distance; the 08/14 darkness gates (mean <= 12,
// >=4x darker than torch-on, darkDiag in the shots log) are the check —
// if they trip, this is the constant that moves back.
export const TORCH_OFF_PRACTICAL_SCALE = 0.12;

/**
 * The alpha the beam's shader computes, as the expression it computes it with.
 *
 * The shader is built from this string and beamAlpha computes the same
 * number from the same terms, so the two cannot drift apart.
 */
export const BEAM_ALPHA_GLSL = 'uOpacity * along * along * body * near';

/**
 * The alpha the beam's shader gives one fragment.
 *
 * This is the shader's own arithmetic written out in TypeScript, so that the
 * beam can be checked without a browser and without a picture: at the lens
 * the answer is zero, and it is zero for every term.
 *
 * @param along where the fragment is along the cone: 0 at the far end, 1 at the lens
 * @param facing how squarely the surface faces the camera: 0 edge on, 1 flat on
 * @param distance how far the fragment is from the lens, in metres
 * @returns the alpha, from 0 to BEAM_OPACITY
 */
export function beamAlpha(along: number, facing: number, distance: number): number {
  const a = Math.min(1, Math.max(0, along));
  const f = Math.min(1, Math.max(0, facing));
  // A cone of dust seen edge-on has more dust in front of the eye than a cone
  // seen face-on, so the beam is brightest along its silhouette.
  const depth = Math.pow(1 - f, 1.7);
  const body = 0.3 + 0.7 * depth;
  const t = Math.min(1, Math.max(0, distance / BEAM_NEAR_FADE));
  const near = t * t * (3 - 2 * t);
  return BEAM_OPACITY * a * a * body * near;
}

export const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    pixelRatioCap: 1,
    shadows: false,
    shadowMapSize: 512,
    ssao: false,
    bloom: false,
    anisotropy: 1,
    fog: true,
    renderScale: 0.6,
  },
  medium: {
    pixelRatioCap: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    ssao: false,
    bloom: true,
    anisotropy: 4,
    fog: true,
    renderScale: 0.8,
  },
  high: {
    pixelRatioCap: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    ssao: true,
    bloom: true,
    anisotropy: 8,
    fog: true,
    renderScale: 1,
  },
  ultra: {
    pixelRatioCap: 2,
    shadows: true,
    shadowMapSize: 4096,
    ssao: true,
    bloom: true,
    anisotropy: 16,
    fog: true,
    renderScale: 1,
  },
};

/**
 * The quality tier for a renderer string and a core count (pure, so the
 * perf inspector can pin the mapping without a DOM).
 *
 * Round-9 perf audit: the old fall-through sent every UNKNOWN string —
 * AMD/Radeon integrated parts, and the empty string when
 * WEBGL_debug_renderer_info is unavailable — to high/ultra. An HD4000
 * i7 without debug info got ultra (4096² shadow maps + SSAO). Unknown
 * strings are now medium at worst; ultra is reachable only through the
 * ?quality= override (boot-renderer.ts).
 */
export function qualityForRenderer(renderer: string, cores: number): QualityLevel {
  if (/swiftshader|llvmpipe|software|microsoft basic/i.test(renderer)) return 'low';
  if (renderer.trim() === '') return 'medium';
  // Very old integrated parts cannot carry the post-processing chain.
  const oldIntel = /HD Graphics P?(\d{4})/i.exec(renderer);
  if (oldIntel && Number(oldIntel[1]) <= 5000) return 'low';
  const integrated =
    /intel|uhd|iris|apple m\d|apple gpu|adreno|mali|amd|radeon|advanced micro devices/i.test(
      renderer,
    );
  if (integrated) return cores >= 8 ? 'medium' : 'low';
  return 'medium';
}

/** Best-effort GPU tier detection so the game looks right on first load. */
export function detectQuality(): QualityLevel {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ??
      canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'low';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const cores = navigator.hardwareConcurrency ?? 4;
    return qualityForRenderer(renderer, cores);
  } catch {
    return 'medium';
  }
}

/** What the shadow maps took out of the renderer's counters. */
interface ShadowDraws {
  calls: number;
  triangles: number;
}

export class RenderSystem {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The player's torch, parented to the camera. */
  readonly flashlight: THREE.SpotLight;
  /** The spill of the torch around the investigator, parented to the camera. */
  readonly torchSpill: THREE.PointLight;
  /** The visible cone of the torch, parented to the camera. */
  readonly torchBeam: THREE.Mesh;
  /**
   * The renderer's own moon fill. Its authored intensity is remembered so
   * setTorchLit can grade it: torch on keeps the fill, torch off collapses
   * it to a moon-through-glass level (see TORCH_OFF_AMBIENT_SCALE).
   */
  private ambientFill: THREE.HemisphereLight;
  private ambientFillAuthored = 1.35;
  private torchLit = true;
  /** HDRI image-based-lighting intensity as authored in applyEnv. */
  private envIntensityAuthored = 0.28;
  /** The visible moon: a pale disc on the generator's moonlight ray. */
  private readonly skyMoon: THREE.Mesh;
  /** The stars on the night dome around the level centre. */
  private readonly skyStars: THREE.Points;

  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private gradePass: ReturnType<typeof createGradePass> | null = null;
  private ssaoPass: SSAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  /** SSAO/Bloom constructors once their chunks have loaded; see buildComposer. */
  private ssaoModule: typeof SSAOPass | null = null;
  private bloomModule: typeof UnrealBloomPass | null = null;
  private optionalPassesPromise: Promise<void> | null = null;
  private optionalPassesFailed = false;
  /** Bumped by every buildComposer so a late chunk load rebuilds only the current chain. */
  private composerEpoch = 0;
  /** Composer constructors once their chunk has loaded; see loadComposerModules. */
  private composerModules: {
    EffectComposer: typeof EffectComposer;
    OutputPass: typeof OutputPass;
    createCountingRenderPass: (
      scene: THREE.Scene,
      camera: THREE.Camera,
      shadows: ShadowDraws,
    ) => Pass & { sceneCalls: number; sceneTriangles: number };
  } | null = null;
  private composerPromise: Promise<boolean> | null = null;
  private composerLoadFailed = false;
  /** Whether a precompile timeout or failure has already warned (it warns once). */
  private preloadWarned = false;
  /** Whether a composer import timeout has already warned (it warns once). */
  private composerImportWarned = false;
  /** Set by dispose(): a late quality-change preload must not act afterwards. */
  private disposed = false;
  /** Bumped per quality-change preload (and on dispose) to coalesce rapid flips. */
  private qualityPreloadEpoch = 0;
  private qualityPreloadTimer: ReturnType<typeof setTimeout> | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTexture: THREE.Texture | null = null;
  private quality: QualityLevel = 'medium';
  /**
   * The highest quality the player asked for.
   *
   * The adaptive quality may step the renderer down when the frame is slow,
   * but it may never step it past what the player chose, so the choice is
   * kept here and the quality that is running is kept there.
   */
  private qualityCeiling: QualityLevel = 'medium';
  private profile: QualityProfile = PROFILES.medium;
  /** The chain that was built, so the overlay can report what actually ran. */
  private builtChain: PassName[] = [];
  /**
   * Where the scene's own cost is counted: the counting render pass once the
   * composer exists, a plain counter filled by render() while it does not.
   */
  private scenePass: { sceneCalls: number; sceneTriangles: number } | null = null;
  /**
   * What the shadow maps took, in the renderer's own counters.
   *
   * It is emptied at the top of every frame, so the render pass reads its own
   * frame's shadow cost and nothing else.
   */
  private readonly shadowDraws: ShadowDraws = { calls: 0, triangles: 0 };
  /** Whether a frame has been drawn: the report is null until it has. */
  private hasRendered = false;
  /**
   * The last counted scene lights and the signature they were counted
   * against, so frameReport() does not walk the scene on every call.
   */
  private lightCountCache: {
    drawn: number;
    shadow: number;
    children: number;
    shadowsOn: boolean;
    at: number;
  } | null = null;
  private canvas!: HTMLCanvasElement;
  private width = 1;
  private height = 1;
  private flash = 0;
  /** How frightened the investigator is, 0 .. 1. */
  private dread = 0;
  /** Internal render scale: the scene is rendered smaller and upscaled. */
  private renderScale = 1;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 220);
    this.flashlight = new THREE.SpotLight(
      0xfff0d8,
      CONFIG.flashlight.intensity,
      CONFIG.flashlight.distance,
      THREE.MathUtils.degToRad(CONFIG.flashlight.angleDeg),
      CONFIG.flashlight.penumbra,
      CONFIG.flashlight.decay,
    );
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(1024, 1024);
    // A torch does not throw a cut edge: the shadow is blurred over a few
    // texels, so a door frame casts a soft band and not a black blade.
    this.flashlight.shadow.radius = 10;
    this.flashlight.shadow.autoUpdate = true;
    this.flashlight.shadow.camera.near = 0.15;
    this.flashlight.shadow.camera.far = CONFIG.flashlight.distance;
    this.flashlight.shadow.bias = -0.0012;
    this.flashlight.shadow.normalBias = 0.035;
    this.camera.add(this.flashlight);
    this.flashlight.position.set(0.12, -0.1, 0.05);
    this.flashlight.target.position.set(0, 0, -1);
    this.camera.add(this.flashlight.target);

    // The light the torch throws back onto the investigator's own surroundings.
    // Short range and a quick falloff, so it reads as the torch in their hand
    // rather than as a second torch lighting the room.
    this.torchSpill = new THREE.PointLight(
      0xffe3b8,
      CONFIG.flashlight.spillIntensity,
      CONFIG.flashlight.spillDistance,
      2,
    );
    this.torchSpill.position.set(0.14, -0.08, 0.1);
    this.camera.add(this.torchSpill);

    // The beam itself. A cone of dust hanging in the air is what makes a torch
    // read as a torch in a dark building: one transparent draw, brightest near
    // the lens and gone by the end of its reach.
    //
    // The cone starts BEAM_NEAR in front of the lens and not at it. It used to
    // start at the lens, which put the camera inside the cone: every fragment
    // of the frame was behind the cone's surface, so the whole picture carried
    // the beam's colour and the beam read as a veil over the game instead of a
    // beam in front of the player.
    const beam = new THREE.ConeGeometry(
      // The angle is the width of the torch, so the half of it is the cone's
      // own half angle: the dust in the air is the same cone as the light on
      // the wall.
      Math.tan(THREE.MathUtils.degToRad(CONFIG.flashlight.angleDeg / 2)) * BEAM_REACH,
      BEAM_REACH,
      20,
      1,
      true,
    );
    beam.translate(0, -BEAM_REACH / 2, 0);
    // The camera looks down -Z, so the cone has to point down -Z as well.
    // Turned the other way it sat behind the lens and was never seen.
    beam.rotateX(Math.PI / 2);
    // The near end of the cone is ahead of the lens. The camera is outside it,
    // so no fragment of the frame is ever behind the beam.
    beam.translate(0, 0, -BEAM_NEAR);
    this.torchBeam = new THREE.Mesh(
      beam,
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xffe6bc) },
          uOpacity: { value: BEAM_OPACITY },
          uNearFade: { value: BEAM_NEAR_FADE },
        },
        vertexShader: [
          'varying vec2 vUv;',
          'varying vec3 vNormal;',
          'varying vec3 vView;',
          'void main() {',
          '  vUv = uv;',
          '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vView = -mv.xyz;',
          '  gl_Position = projectionMatrix * mv;',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform float uOpacity;',
          'uniform float uNearFade;',
          'varying vec2 vUv;',
          'varying vec3 vNormal;',
          'varying vec3 vView;',
          'void main() {',
          // The cone is brightest at the lens and gone by the end of its reach.
          '  float along = clamp(vUv.y, 0.0, 1.0);',
          // A cone of dust seen edge-on has more dust in front of the eye
          // than a cone seen face-on, so the beam is brightest along its
          // silhouette and has no hard edge to give the shape away.
          '  float facing = abs(dot(normalize(vNormal), normalize(vView)));',
          '  float depth = pow(1.0 - facing, 1.7);',
          '  float body = 0.30 + 0.70 * depth;',
          // Nothing of the beam is drawn at the lens: the dust against the
          // glass is not what a torch beam looks like, and the frame must
          // never carry the beam colour over the whole picture.
          '  float near = smoothstep(0.0, uNearFade, length(vView));',
          `  gl_FragColor = vec4(uColor, ${BEAM_ALPHA_GLSL});`,
          '}',
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.torchBeam.frustumCulled = false;
    this.torchBeam.renderOrder = 3;
    this.camera.add(this.torchBeam);

    // Soft moon fill so interiors stay readable without flattening the darkness.
    // A dim moonlit fill so the interior is readable without flattening the darkness.
    const hemi = new THREE.HemisphereLight(0x5f7fb5, 0x14100b, 1.35);
    this.ambientFill = hemi;
    this.scene.add(hemi);

    // The sky the windows and the garden look onto: a moon disc and a star
    // dome on the scene itself (not in the level group), so a level swap
    // removes neither. Both are fog-free (fog density would erase anything
    // at that range) and write no depth, so buildings still occlude them.
    this.skyMoon = new THREE.Mesh(
      new THREE.CircleGeometry(SKY_MOON_RADIUS, 32),
      new THREE.MeshBasicMaterial({
        color: 0xe8eeff,
        fog: false,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      }),
    );
    this.skyMoon.name = 'sky:moon';
    this.skyMoon.frustumCulled = false;
    this.scene.add(this.skyMoon);

    // Fixed LCG, not Math.random: every load and every level draws the same
    // sky so captures and measurements cannot vary run to run.
    let starSeed = 0x9e3779b9;
    const starRandom = (): number => {
      starSeed = (Math.imul(starSeed, 1664525) + 1013904223) >>> 0;
      return starSeed / 0x100000000;
    };
    const starPositions = new Float32Array(SKY_STAR_COUNT * 3);
    for (let i = 0; i < SKY_STAR_COUNT; i++) {
      // Uniform over the upper hemisphere: y uniform, then the ring radius.
      const y = 0.03 + 0.97 * starRandom();
      const phi = starRandom() * Math.PI * 2;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      starPositions[i * 3] = Math.cos(phi) * ring * SKY_STAR_RADIUS;
      starPositions[i * 3 + 1] = y * SKY_STAR_RADIUS;
      starPositions[i * 3 + 2] = Math.sin(phi) * ring * SKY_STAR_RADIUS;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.skyStars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: 0xbccbea,
        size: 2,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.55,
        fog: false,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      }),
    );
    this.skyStars.name = 'sky:stars';
    this.skyStars.frustumCulled = false;
    this.scene.add(this.skyStars);
    this.syncSky();

    this.scene.add(this.camera);
  }

  /**
   * Grade the ambient fill for the torch state.
   *
   * The sanity design presumes darkness is dangerous and visible — but the
   * old rig left hemisphere 1.35 and the level ambient burning with the
   * torch off, so shot 08 (torch off) was a readable room and the horror
   * lighting never actually turned off (CRITIQUE ship-blocker 2). Torch on:
   * authored fill, the room reads. Torch off: fill collapses to
   * TORCH_OFF_AMBIENT_SCALE — moon spill through glass only — and the level
   * hemisphere (by its `level:hemi` name) follows the same scale, so an
   * unlit interior is near-black and the beam is the player's light again.
   * Exposure never compensates: it stays where the quality profile put it.
   *
   * Idempotent and allocation-free per call; the controller calls it only
   * when the torch state actually changes.
   */
  setTorchLit(lit: boolean): void {
    if (this.torchLit === lit) return;
    this.torchLit = lit;
    this.ambientFill.intensity =
      this.ambientFillAuthored * (lit ? 1 : TORCH_OFF_AMBIENT_SCALE);
    // Image-based lighting is ambient fill by another name: ungraded it
    // held the torch-off room at mean 28/255 while every named light was
    // collapsed (CI 51758287367 diag). Grade it with the same scale.
    if (this.scene.environment) {
      this.scene.environmentIntensity =
        this.envIntensityAuthored * (lit ? 1 : TORCH_OFF_AMBIENT_SCALE);
    }
    // CI capture 51483017334 measured the truth: with hemi collapsed the
    // torch-off room still averaged luma 32/255 vs 39 torch-on, because the
    // room's practicals + moon carried it. Grade them too (authored stamps
    // in generator.ts; nothing rewrites these intensities per frame, and
    // the light cull only toggles `visible`, so restore is exact):
    // moon keeps a quarter (light through glass), practicals/flicker/TV
    // drop to an eighth-ish ember level — lamps read as dim hall glow,
    // not a reading light, and the beam becomes the player's light again.
    const grade = (obj: THREE.Object3D): void => {
      if (!obj || !(obj instanceof THREE.Light)) return;
      const name = obj.name;
      let scale = 1;
      if (name === 'level:hemi') {
        scale = lit ? 1 : TORCH_OFF_AMBIENT_SCALE;
      } else if (name === 'level:moon') {
        scale = lit ? 1 : TORCH_OFF_MOON_SCALE;
      } else if (
        name.startsWith('level:practical:') ||
        name === 'level:flicker' ||
        name === 'level:tv'
      ) {
        scale = lit ? 1 : TORCH_OFF_PRACTICAL_SCALE;
      } else if (name.startsWith('level:moonbeam:')) {
        // Window shafts are moonlight by another name: same grade as the
        // moon itself, or they light the room at full strength with the
        // torch off (CI 51747856732 diag: ungraded 1.6 spots).
        scale = lit ? 1 : TORCH_OFF_MOON_SCALE;
      } else {
        return;
      }
      const authored =
        (obj.userData.authoredIntensity as number | undefined) ??
        (obj.userData.baseIntensity as number | undefined);
      if (authored !== undefined) obj.intensity = authored * scale;
    };
    grade(this.scene.getObjectByName('level:hemi') as THREE.Object3D);
    grade(this.scene.getObjectByName('level:moon') as THREE.Object3D);
    grade(this.scene.getObjectByName('level:flicker') as THREE.Object3D);
    grade(this.scene.getObjectByName('level:tv') as THREE.Object3D);
    this.scene.traverse((obj) => {
      if (
        obj.name.startsWith('level:practical:') ||
        obj.name.startsWith('level:moonbeam:')
      )
        grade(obj);
    });
    // Moon shadow strength follows the torch state: soft shapes (0.32)
    // with the torch on, full occlusion with it off — otherwise the
    // shadowed interior still receives ~68% of the graded moon and the
    // torch-off room never goes dark (CI 51747856732).
    const moonLight = this.scene.getObjectByName('level:moon') as {
      shadow?: {
        intensity: number;
        userData?: Record<string, unknown>;
      };
    } | null;
    if (moonLight?.shadow) {
      if (moonLight.shadow.userData?.authoredShadowIntensity === undefined) {
        moonLight.shadow.userData = {
          ...(moonLight.shadow.userData ?? {}),
          authoredShadowIntensity: moonLight.shadow.intensity,
        };
      }
      moonLight.shadow.intensity = lit
        ? (moonLight.shadow.userData.authoredShadowIntensity as number)
        : 1;
    }
    // The ceiling lamp bulb is an emissive material, not a Light, so grading
    // the practicals alone leaves it a pure-white orb in a torch-off room.
    // Dim the shared warm emissive (bulbs and candle flames) with them.
    const warmMesh = this.scene.getObjectByName('level:emissiveWarm') as
      THREE.Mesh | undefined;
    const warm = warmMesh?.material as THREE.MeshStandardMaterial | undefined;
    if (warm) {
      const authored =
        (warm.userData.authoredEmissiveIntensity as number | undefined) ??
        warm.emissiveIntensity;
      warm.userData.authoredEmissiveIntensity = authored;
      warm.emissiveIntensity = authored * (lit ? 1 : TORCH_OFF_PRACTICAL_SCALE);
    }
  }

  /** Whether the torch is currently grading the ambient fill. */
  get torchIsLit(): boolean {
    return this.torchLit;
  }

  async init(
    canvas: HTMLCanvasElement,
    quality: QualityLevel = detectQuality(),
  ): Promise<void> {
    this.canvas = canvas;
    this.setQuality(quality);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality === 'ultra',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.profile.pixelRatioCap),
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.gradePass = null;
    this.renderer.shadowMap.enabled = this.profile.shadows;
    // Percentage-closer soft shadows cost seventeen samples a fragment, and
    // variance shadow maps bleed into wide dark wedges, so the shadows are
    // filtered the cheap way and spread over a few texels.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;

    // The renderer counts the shadow maps' submissions in the same counter as
    // the scene's own draws, so the shadow pass is counted apart as it runs:
    // the budget was measured against the scene alone, and a number that
    // carried the shadows would be measured against the wrong budget.
    const shadowMap = this.renderer.shadowMap;
    const drawShadows = shadowMap.render.bind(shadowMap);
    shadowMap.render = (lights, scene, camera) => {
      const calls = this.renderer.info.render.calls;
      const triangles = this.renderer.info.render.triangles;
      drawShadows(lights, scene, camera);
      this.shadowDraws.calls += this.renderer.info.render.calls - calls;
      this.shadowDraws.triangles += this.renderer.info.render.triangles - triangles;
    };

    // Kick the composer chunk loading now, behind the menu: the menu
    // renders direct until it lands, then upgrades to the graded chain
    // on its own. Without the kick the menu stayed ungraded (no grade
    // pass) until the first match preload.
    this.buildComposer(true);
    this.resize();
  }

  private buildComposer(kickLoad = false): void {
    const epoch = ++this.composerEpoch;
    this.composer?.dispose();
    this.composer = null;
    this.gradePass = null;
    this.ssaoPass = null;
    this.bloomPass = null;
    this.builtChain = [];
    // Until the composer chunk lands, render() draws direct and scenePass
    // is a plain counter it fills itself; builtChain stays truthfully empty.
    this.scenePass = { sceneCalls: 0, sceneTriangles: 0 };
    const modules = this.composerModules;
    if (modules === null) {
      if (kickLoad) void this.loadComposerModules(epoch);
      this.resize();
      return;
    }
    const composer = new modules.EffectComposer(this.renderer);
    this.composer = composer;
    composer.setPixelRatio(1);
    const chain = passesFor(this.profile);
    const wantsSsao = chain.includes('ssao') && this.ssaoModule === null;
    const wantsBloom = chain.includes('bloom') && this.bloomModule === null;
    // The chain is built from the list, so what runs and what the list says
    // are the same thing — except a pass whose chunk has not loaded yet:
    // it is skipped (and absent from builtChain) until the load lands and
    // the chain is rebuilt once, below. passNames() still reports the
    // intended list throughout.
    for (const pass of chain) {
      switch (pass) {
        case 'render': {
          const renderPass = modules.createCountingRenderPass(
            this.scene,
            this.camera,
            this.shadowDraws,
          );
          this.scenePass = renderPass;
          composer.addPass(renderPass);
          this.builtChain.push(pass);
          break;
        }
        case 'ssao': {
          if (this.ssaoModule !== null) {
            const ssao = new this.ssaoModule(
              this.scene,
              this.camera,
              this.width,
              this.height,
            );
            ssao.kernelRadius = 0.45;
            ssao.minDistance = 0.002;
            ssao.maxDistance = 0.12;
            this.ssaoPass = ssao;
            composer.addPass(ssao);
            this.builtChain.push(pass);
          }
          break;
        }
        case 'bloom': {
          if (this.bloomModule !== null) {
            const bloom = new this.bloomModule(
              new THREE.Vector2(this.width, this.height),
              0.42,
              0.72,
              0.86,
            );
            this.bloomPass = bloom;
            composer.addPass(bloom);
            this.builtChain.push(pass);
          }
          break;
        }
        case 'grade': {
          const grade = createGradePass();
          grade.material.uniforms.uResolution.value = [this.width, this.height];
          this.gradePass = grade;
          composer.addPass(grade);
          this.builtChain.push(pass);
          break;
        }
        case 'output': {
          composer.addPass(new modules.OutputPass());
          this.builtChain.push(pass);
          break;
        }
      }
    }
    if ((wantsSsao || wantsBloom) && !this.optionalPassesFailed) {
      this.loadOptionalPasses(epoch, wantsSsao, wantsBloom);
    }
    // Size what was just built now: the late-adoption call sites reach
    // here with no paired resize(), and the composer constructor sized
    // its targets from the direct-mode pixel ratio. resize() is
    // idempotent, so call sites that do pair one simply repeat it.
    this.resize();
  }

  /**
   * Loads the base composer chunk (EffectComposer/RenderPass/OutputPass),
   * then rebuilds the chain once it lands — unless a newer buildComposer
   * superseded the caller (epoch check), in which case that build owns the
   * rebuild. Until it lands the renderer draws direct, with no grade pass.
   * A failed load latches (like the optional passes): direct rendering
   * stays in place and the game remains playable without post-processing.
   *
   * @param epoch the buildComposer/preload epoch that asked for the load
   * @returns true when the composer modules are ready to build with
   */
  private loadComposerModules(epoch: number): Promise<boolean> {
    if (this.composerModules !== null) {
      // Already loaded (e.g. the chunk landed after a preload timeout
      // discarded its rebuild): adopt it if this caller is still the
      // current one and no chain has been built from it yet.
      if (!this.disposed && epoch === this.composerEpoch && this.composer === null) {
        this.buildComposer();
      }
      return Promise.resolve(true);
    }
    if (this.composerLoadFailed) return Promise.resolve(false);
    if (this.composerPromise === null) {
      this.composerPromise = (async (): Promise<boolean> => {
        try {
          const [effectComposer, renderPass, outputPass] = await Promise.all([
            import('three/addons/postprocessing/EffectComposer.js'),
            import('three/addons/postprocessing/RenderPass.js'),
            import('three/addons/postprocessing/OutputPass.js'),
          ]);
          // The render pass with the scene's own cost counted: the chain
          // draws the scene again for occlusion plus full-screen quads, so
          // the frame total is not the scene cost the budget is written
          // against; shadow-map submissions inside the pass are taken back
          // out because the budget was measured against the scene alone.
          class CountingRenderPass extends renderPass.RenderPass {
            sceneCalls = 0;
            sceneTriangles = 0;
            private readonly shadows: ShadowDraws;

            constructor(
              scene: THREE.Scene,
              camera: THREE.Camera,
              shadows: ShadowDraws,
            ) {
              super(scene, camera);
              this.shadows = shadows;
            }

            override render(
              renderer: THREE.WebGLRenderer,
              writeBuffer: THREE.WebGLRenderTarget,
              readBuffer: THREE.WebGLRenderTarget,
              deltaTime: number,
              maskActive: boolean,
            ): void {
              super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
              this.sceneCalls = renderer.info.render.calls - this.shadows.calls;
              this.sceneTriangles =
                renderer.info.render.triangles - this.shadows.triangles;
            }
          }
          this.composerModules = {
            EffectComposer: effectComposer.EffectComposer,
            OutputPass: outputPass.OutputPass,
            createCountingRenderPass: (scene, camera, shadows) =>
              new CountingRenderPass(scene, camera, shadows),
          };
          return true;
        } catch (err) {
          this.composerLoadFailed = true;
          console.warn('[render] composer unavailable, rendering direct', err);
          return false;
        } finally {
          this.composerPromise = null;
        }
      })();
    }
    void this.composerPromise.then(() => {
      if (
        !this.disposed &&
        this.composerModules !== null &&
        epoch === this.composerEpoch
      ) {
        this.buildComposer();
      }
    });
    return this.composerPromise;
  }

  /**
   * Loads the SSAO/Bloom chunks the current chain is missing, then rebuilds
   * the composer once they land — unless a newer buildComposer superseded
   * this one (epoch check), in which case that build owns the rebuild. A
   * failed load leaves the base chain rendering without the optional
   * passes and is never retried: a chunk that fails once will fail again,
   * and the governor must not re-ask on every quality change.
   *
   * @param epoch the buildComposer epoch that asked for the load
   * @param wantsSsao whether the chain being built needs SSAO
   * @param wantsBloom whether the chain being built needs bloom
   */
  private loadOptionalPasses(
    epoch: number,
    wantsSsao: boolean,
    wantsBloom: boolean,
  ): void {
    if (this.optionalPassesPromise === null) {
      this.optionalPassesPromise = (async () => {
        try {
          const jobs: Promise<unknown>[] = [];
          if (wantsSsao) {
            jobs.push(
              import('three/addons/postprocessing/SSAOPass.js').then((m) => {
                this.ssaoModule = m.SSAOPass;
              }),
            );
          }
          if (wantsBloom) {
            jobs.push(
              import('three/addons/postprocessing/UnrealBloomPass.js').then((m) => {
                this.bloomModule = m.UnrealBloomPass;
              }),
            );
          }
          await Promise.all(jobs);
        } catch (err) {
          this.optionalPassesFailed = true;
          console.warn('[render] SSAO/Bloom unavailable, rendering without them', err);
        } finally {
          this.optionalPassesPromise = null;
        }
      })();
    }
    void this.optionalPassesPromise.then(() => {
      if (!this.disposed && epoch === this.composerEpoch) this.buildComposer();
    });
  }

  /**
   * Pre-compiles the scene's shader programs during level load, behind the
   * loading screen, so the first revealed frames do not hitch on them.
   *
   * Bounded: if the compile outlasts PRELOAD_COMPILE_BUDGET_MS the load
   * proceeds anyway — three keeps compiling in the background — and warns
   * once. A compile that throws warns once and never breaks the load:
   * gameplay outranks hitch avoidance.
   *
   * What this does not cover, honestly: post-processing passes compile on
   * their first rendered frame (this walks the scene, not the composer);
   * materials spawned after the preload (player, ghost, props) compile at
   * first draw; program variants keyed on a light count that changes
   * later (the candle pool attaching) compile once, then; shadow depth
   * programs compile with the shadow map at first use.
   *
   * @param scene the scene to precompile (default: this renderer's scene)
   * @param camera the camera to compile for (default: this renderer's camera)
   */
  async preloadScene(
    scene: THREE.Object3D = this.scene,
    camera: THREE.Camera = this.camera,
  ): Promise<void> {
    if (!this.renderer || this.disposed) return;
    // First match load: pull the composer chunk in now, behind the loading
    // screen that awaits this preload, so the menu-to-match reveal does not
    // pop from direct rendering to graded. A failed chunk resolves false
    // inside loadComposerModules and direct rendering simply stays. The
    // import is raced against its own budget: a hung fetch must not hold
    // the loading screen (and therefore the match) hostage.
    let importTimer: ReturnType<typeof setTimeout> | undefined;
    const importOutcomePromise = Promise.race([
      this.loadComposerModules(this.composerEpoch).then(() => 'loaded' as const),
      new Promise<'timeout'>((resolve) => {
        importTimer = setTimeout(() => resolve('timeout'), COMPOSER_IMPORT_BUDGET_MS);
      }),
    ]);
    // The precompile needs only the renderer and the scene the caller has
    // already built — not the composer chunk — so it runs concurrently
    // with the import race instead of after it: the two budgets overlap
    // (worst case the import's 5s) rather than adding to ~7s. A dispose
    // landing mid-preload is still bounded by both races and suppressed
    // by the same disposed checks in each front.
    const compiledPromise = this.compileSceneWithBudget(scene, camera);
    const importOutcome = await importOutcomePromise;
    if (importTimer !== undefined) clearTimeout(importTimer);
    if (importOutcome === 'timeout') {
      // Discard the late completion: bumping the epoch voids the pending
      // rebuild attached in loadComposerModules, so direct rendering
      // persists until a legitimate rebuild (next quality change or match
      // load) adopts the chunk if it ever arrives. Not latched as failed —
      // a timeout is transient, unlike a rejected chunk — and attempts
      // only ever happen at those legitimate moments, never in a storm.
      this.composerEpoch += 1;
      if (!this.disposed && !this.composerImportWarned) {
        this.composerImportWarned = true;
        console.warn(
          '[render] composer import exceeded its budget; rendering direct until the next quality change or match load',
        );
      }
    }
    await compiledPromise;
  }

  /**
   * The shader precompile half of preloadScene, under its own budget:
   * the compile races PRELOAD_COMPILE_BUDGET_MS, warns once on timeout
   * or failure, and never rejects into the load.
   *
   * @param scene the scene to precompile
   * @param camera the camera to compile for
   */
  private async compileSceneWithBudget(
    scene: THREE.Object3D,
    camera: THREE.Camera,
  ): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), PRELOAD_COMPILE_BUDGET_MS);
      });
      const compiled = this.renderer
        .compileAsync(scene, camera)
        .then(() => 'done' as const);
      // If the timeout wins, a later compile rejection must not float.
      compiled.catch(() => undefined);
      const outcome = await Promise.race([compiled, timedOut]);
      if (outcome === 'timeout' && !this.disposed && !this.preloadWarned) {
        this.preloadWarned = true;
        console.warn(
          '[render] scene precompile exceeded its budget; remaining programs finish in the background',
        );
      }
    } catch (err) {
      if (!this.disposed && !this.preloadWarned) {
        this.preloadWarned = true;
        console.warn('[render] scene precompile failed; continuing load', err);
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * Render the scene at a fraction of the canvas size and let the browser upscale it.
   * A scale of 0.7 quarters the fragment work, which is the difference between a
   * slideshow and a playable frame rate on a weak GPU.
   */
  setRenderScale(scale: number): void {
    // The quality profile says how large the render scale is allowed to be:
    // the low preset does not render at full resolution whatever the
    // adaptive quality asks for.
    const next = Math.max(MIN_RENDER_SCALE, Math.min(this.profile.renderScale, scale));
    if (Math.abs(next - this.renderScale) < 0.01) return;
    this.renderScale = next;
    this.resize();
  }

  getRenderScale(): number {
    return this.renderScale;
  }

  /**
   * The largest render scale the current quality allows.
   *
   * @returns the ceiling
   */
  getMaxRenderScale(): number {
    return this.profile.renderScale;
  }

  setQuality(q: QualityLevel): void {
    // The player's choice: it is also the ceiling the adaptive quality may
    // restore to.
    this.qualityCeiling = q;
    this.applyQuality(q, true);
  }

  /**
   * The quality the adaptive quality wants.
   *
   * The render scale belongs to the adaptive quality, so the scale is only
   * clamped here and never raised: the governor owns it.
   *
   * @param q the quality to run at
   */
  setEffectiveQuality(q: QualityLevel): void {
    this.applyQuality(q, false);
  }

  /**
   * The highest quality the player asked for.
   *
   * @returns the ceiling
   */
  getQualityCeiling(): QualityLevel {
    return this.qualityCeiling;
  }

  private applyQuality(q: QualityLevel, adoptScale: boolean): void {
    const prevProfile = this.profile;
    this.quality = q;
    this.profile = PROFILES[q];
    if (adoptScale) {
      // The player chose this quality, so the picture goes with it.
      this.renderScale = this.profile.renderScale;
    } else {
      // The adaptive quality chose it: the render scale belongs to the
      // governor and the profile only says how large it may be.
      this.renderScale = Math.min(this.renderScale, this.profile.renderScale);
    }
    if (this.renderer) {
      this.renderer.setPixelRatio(
        Math.min(window.devicePixelRatio, this.profile.pixelRatioCap),
      );
      this.renderer.shadowMap.enabled = this.profile.shadows;
      this.flashlight.shadow.mapSize.set(
        this.profile.shadowMapSize,
        this.profile.shadowMapSize,
      );
      if (this.flashlight.shadow.map) {
        this.flashlight.shadow.map.dispose();
        (
          this.flashlight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }
        ).map = null;
      }
      // The moon gets the same sizing as the torch: its shadow map was
      // fixed at 2048² at every quality while the torch followed the
      // profile. The moon DOES cast the building shell since 6d427f8
      // (level-build.ts sets structure casters), and its map is frozen
      // (autoUpdate=false, invalidated on level load, door swings and
      // here on resize) — so a resize must also flag needsUpdate or the
      // disposed map stays blank until the next door moves. Found by
      // name because the level — and its moon — is added to the scene
      // from outside the renderer. (Round-9 perf audit: the old "moon
      // casts nothing" claim here was stale and hid the per-frame
      // 2048² re-render.)
      const moon = this.scene.getObjectByName('level:moon') as
        THREE.DirectionalLight | undefined;
      if (moon) {
        moon.shadow.mapSize.set(this.profile.shadowMapSize, this.profile.shadowMapSize);
        if (moon.shadow.map) {
          moon.shadow.map.dispose();
          (moon.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map =
            null;
        }
        moon.shadow.needsUpdate = true;
      }
      this.buildComposer(true);
      this.resize();
      // A pass-chain or shadow change recompiles programs on the next frame;
      // warm them off the frame loop. Same-profile calls schedule nothing.
      if (
        prevProfile.ssao !== this.profile.ssao ||
        prevProfile.bloom !== this.profile.bloom ||
        prevProfile.shadows !== this.profile.shadows ||
        prevProfile.shadowMapSize !== this.profile.shadowMapSize
      ) {
        this.scheduleQualityPreload();
      }
    }
  }

  /**
   * Fire-and-forget scene precompile after a quality change, debounced so
   * rapid governor flips coalesce into one run. Never awaited by the quality
   * path; failures keep preloadScene's own warn-once semantics.
   */
  private scheduleQualityPreload(): void {
    if (this.disposed) return;
    const epoch = ++this.qualityPreloadEpoch;
    if (this.qualityPreloadTimer !== null) clearTimeout(this.qualityPreloadTimer);
    this.qualityPreloadTimer = setTimeout(() => {
      this.qualityPreloadTimer = null;
      if (this.disposed || epoch !== this.qualityPreloadEpoch) return;
      void this.preloadScene();
    }, QUALITY_PRELOAD_DEBOUNCE_MS);
  }

  /**
   * What the last frame cost.
   *
   * The draw calls are the number that decides whether a browser can hold a
   * frame rate, and they are the same on every machine, so they are worth
   * measuring even where the renderer is in software.
   */
  stats(): { calls: number; triangles: number; points: number; textures: number } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      textures: info.memory.textures,
    };
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  /** Load a night HDRI and use it for image-based lighting. */
  async applyEnv(hdrUrl: string): Promise<void> {
    try {
      // Loaded on first use only: a path that never applies an HDRI
      // should not parse the loader either. A failed chunk lands in the
      // same fallback below as a failed HDRI fetch.
      const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js');
      const loader = new HDRLoader();
      const tex = await loader.loadAsync(hdrUrl);
      this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader();
      const rt = this.pmrem.fromEquirectangular(tex);
      this.envTexture?.dispose();
      this.envTexture = rt.texture;
      this.scene.environment = rt.texture;
      this.envIntensityAuthored = 0.28;
      this.scene.environmentIntensity =
        0.28 * (this.torchLit ? 1 : TORCH_OFF_AMBIENT_SCALE);
      // The sky is visible through the windows and around the house, kept dim so the
      // building still reads as the brightest thing in frame.
      this.scene.background = rt.texture;
      this.scene.backgroundIntensity = 0.38;
      this.scene.backgroundBlurriness = 0.35;
      tex.dispose();
    } catch (err) {
      console.warn('[render] HDRI unavailable, falling back to flat ambient', err);
      this.scene.environmentIntensity = 0;
      // Without an HDRI the sky is a flat night gradient rather than pure black.
      this.scene.background = new THREE.Color(0x070a12);
      this.scene.backgroundIntensity = 1;
    }
  }

  setFog(color: number, density: number): void {
    this.scene.fog = new THREE.FogExp2(color, density);
    // Level loads call setFog right after adding the new group, so the sky
    // re-centres on that building's moon here.
    this.syncSky();
  }

  /**
   * Puts the moon disc and star dome on the generator's moonlight ray.
   *
   * The generator's moon is a directional light at
   * centre + span * (0.4, 1.1, -0.9) aimed at (centre.x, 0, centre.z). The
   * disc hangs SKY_MOON_DISTANCE along that ray from the target and faces
   * back down it; the star dome is centred on the target. With no moon in
   * the scene yet (before the first level) the generator's direction from
   * the origin is used.
   */
  private syncSky(): void {
    const moon = this.scene.getObjectByName('level:moon') as
      THREE.DirectionalLight | undefined;
    const direction = new THREE.Vector3().copy(SKY_MOON_DIRECTION);
    const centre = new THREE.Vector3();
    if (moon) {
      moon.getWorldPosition(direction);
      moon.target.getWorldPosition(centre);
      direction.sub(centre);
      if (direction.lengthSq() > 1e-8) direction.normalize();
      else direction.copy(SKY_MOON_DIRECTION);
    }
    this.skyMoon.position.copy(centre).addScaledVector(direction, SKY_MOON_DISTANCE);
    this.skyMoon.lookAt(centre);
    this.skyStars.position.copy(centre);
  }

  /**
   * The grade the game asked for, or null when the grade follows the fear.
   */
  private gradeOverride: PostFxParams | null = null;

  setPostFx(p: PostFxParams): void {
    this.gradeOverride = p;
  }

  /**
   * How frightened the investigator is, 0 (steady) .. 1 (terrified).
   *
   * The whole colour grade follows it: the corners close in, the colours
   * bleed apart and the picture warps as the sanity goes.
   */
  setDread(value: number): void {
    const v = Number.isFinite(value) ? value : 0;
    this.dread = v < 0 ? 0 : v > 1 ? 1 : v;
  }

  /** How frightened the investigator currently is, 0 .. 1. */
  getDread(): number {
    return this.dread;
  }

  /** A flash of light: a jumpscare, or lightning. */
  triggerFlash(amount = 0.4): void {
    this.flash = Math.min(1, this.flash + Math.max(0, amount));
  }

  /**
   * Bring the colour grade up to date.
   *
   * The pass used to sit at its defaults for the whole session: the grain
   * was frozen and the sanity never reached it, so the screen looked like it
   * had dirt on the lens and the investigator's fear never showed.
   */
  private updateGrade(): void {
    const pass = this.gradePass;
    if (!pass) return;
    this.flash = Math.max(0, this.flash - 0.02);
    const override = this.gradeOverride;
    const grade = gradeForDread(this.dread, this.renderScale, this.torchLit);
    applyPostFxParams(pass, {
      sanity: override ? override.sanity : 1 - this.dread,
      time: override ? override.time : performance.now() / 1000,
      vignette: override ? override.vignette : grade.vignette,
      grain: override ? override.grain * Math.max(0.45, this.renderScale) : grade.grain,
      aberration: override ? override.aberration : grade.aberration,
      hallucination: override ? override.hallucination : grade.hallucination,
      flash: this.flash,
    });
    // Saturation and the split tone follow the fear and the torch directly:
    // the night desaturates and goes colder as the nerve goes, and the
    // torch-off state compounds that in colour only, never exposure.
    const u = pass.material.uniforms;
    if (u.uSaturation) u.uSaturation.value = grade.saturation;
    if (u.uCold) u.uCold.value = grade.cold;
    if (u.uWarm) u.uWarm.value = grade.warm;
  }

  resize(): void {
    // The canvas is not there when the renderer is measured without a
    // browser, so the size falls back to a plain one rather than to a window
    // that is not there either.
    const w =
      this.canvas?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : FALLBACK_SIZE[0]);
    const h =
      this.canvas?.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : FALLBACK_SIZE[1]);
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (this.renderer) {
      // Direct mode has no composer to scale its render targets, so the
      // render scale rides on the renderer's pixel ratio instead; with a
      // composer the ratio stays at the profile cap and the composer owns
      // the scaled targets below. setSize keeps updateStyle=false either
      // way, so only the backing store ever changes, never the CSS size:
      // the canvas style is the stylesheet's, at every scale.
      const base = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        this.profile.pixelRatioCap,
      );
      this.renderer.setPixelRatio(this.composer ? base : base * this.renderScale);
    }
    this.renderer?.setSize(this.width, this.height, false);
    this.composer?.setSize(
      Math.max(1, Math.round(this.width * this.renderScale)),
      Math.max(1, Math.round(this.height * this.renderScale)),
    );
    const gp = this.gradePass;
    if (gp) gp.material.uniforms.uResolution.value = [this.width, this.height];
  }

  render(): void {
    // The composer renders several passes, and the counters reset themselves
    // after each one, so they are turned off and the frame is counted whole.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    // The shadow maps are counted from zero every frame, so the render pass
    // takes its own frame's shadow cost back out of the scene's count.
    this.shadowDraws.calls = 0;
    this.shadowDraws.triangles = 0;
    this.updateGrade();
    if (this.composer) this.composer.render();
    else {
      this.renderer.render(this.scene, this.camera);
      // Direct mode counts the scene the same way the counting pass does,
      // so frameReport() stays truthful before the composer chunk lands.
      if (this.scenePass) {
        this.scenePass.sceneCalls =
          this.renderer.info.render.calls - this.shadowDraws.calls;
        this.scenePass.sceneTriangles =
          this.renderer.info.render.triangles - this.shadowDraws.triangles;
      }
    }
    this.hasRendered = true;
  }

  /**
   * What the last rendered frame cost, as the renderer counted it.
   *
   * The draw calls and the triangles are the ones the scene submitted, the
   * shadow maps excluded: the budget was measured against the scene alone,
   * and the shadow maps are drawn as part of the pass. The frame's own
   * totals include the post-processing chain, which draws the scene a second
   * time for the ambient occlusion and then draws its own full-screen quads,
   * so the two are reported apart. On high and ultra the ambient occlusion
   * pass draws the scene and its shadow maps a second time, so the frame
   * total carries that duplicate; the scene line excludes shadows because
   * the budget was measured against the scene alone.
   *
   * @returns the report, or null when no frame has been drawn yet
   */
  frameReport(): RenderReport | null {
    if (!this.hasRendered) return null;
    const info = this.renderer.info;
    const lights = this.countLights();
    return {
      drawCalls: this.scenePass?.sceneCalls ?? 0,
      triangles: this.scenePass?.sceneTriangles ?? 0,
      frameCalls: info.render.calls,
      frameTriangles: info.render.triangles,
      lightsDrawn: lights.drawn,
      shadowCasters: lights.shadow,
      passes: this.builtChain.length,
    };
  }

  /**
   * The lights the frame submitted to the shader.
   *
   * Counting walks the whole scene, so the count is cached and the walk
   * redone only when its signature changes: the number of scene-root
   * children (level loads, menu swaps and scene-root prop lights all add
   * or remove root children — and the renderer never swaps its own scene,
   * which is created once) and whether shadow maps are on (flipped only
   * by applyQuality, at init and on a quality change). A one-second bound
   * covers what a signature cannot see — a root swap that nets to the
   * same child count between reports, a light added below the root, a
   * visibility toggle — which is acceptable for a meter reading. During a
   * level the drawn count barely moves anyway: the cull holds the
   * per-kind visible count at its quota.
   *
   * @returns the lights that are lit and the ones that cast a shadow
   */
  private countLights(): { drawn: number; shadow: number } {
    // A light whose shadow map is switched off casts nothing, so it is not
    // counted as a shadow caster.
    const shadowsOn = this.renderer.shadowMap.enabled;
    const children = this.scene.children.length;
    const now = performance.now();
    const cache = this.lightCountCache;
    if (
      cache !== null &&
      cache.children === children &&
      cache.shadowsOn === shadowsOn &&
      now - cache.at < LIGHT_COUNT_CACHE_MS
    ) {
      return cache;
    }
    let drawn = 0;
    let shadow = 0;
    const walk = (object: THREE.Object3D, parentVisible: boolean): void => {
      const visible = parentVisible && object.visible;
      if (visible) {
        const light = object as THREE.Light & { isLight?: boolean };
        if (light.isLight) {
          drawn++;
          if (light.castShadow && shadowsOn) shadow++;
        }
      }
      for (const child of object.children) walk(child, visible);
    };
    walk(this.scene, true);
    this.lightCountCache = { drawn, shadow, children, shadowsOn, at: now };
    return { drawn, shadow };
  }

  /**
   * The post-processing chain this quality runs.
   *
   * @returns the passes, in the order they run
   */
  passNames(): PassName[] {
    return passesFor(this.profile);
  }

  /**
   * The chain that was actually built.
   *
   * @returns the passes, in the order they run
   */
  builtPassNames(): PassName[] {
    return [...this.builtChain];
  }

  dispose(): void {
    this.disposed = true;
    this.qualityPreloadEpoch += 1;
    if (this.qualityPreloadTimer !== null) {
      clearTimeout(this.qualityPreloadTimer);
      this.qualityPreloadTimer = null;
    }
    this.composer?.dispose();
    this.pmrem?.dispose();
    this.envTexture?.dispose();
    this.skyMoon.geometry.dispose();
    (this.skyMoon.material as THREE.Material).dispose();
    this.skyStars.geometry.dispose();
    (this.skyStars.material as THREE.Material).dispose();
    this.renderer?.dispose();
  }
}
