/**
 * Rendering pipeline.
 *
 * Realism choices: ACES filmic tone mapping, sRGB output, physically-based materials with
 * image-based lighting from a night HDRI (PMREM), soft shadow maps, SSAO for contact
 * shadows, a restrained bloom, and a final grade pass that reacts to the player's sanity.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

import type { PostFxParams, QualityLevel } from '../core/types';
import { CONFIG } from '../core/config';
import { applyPostFxParams, createGradePass } from './postfx';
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
    const software = /swiftshader|llvmpipe|software|microsoft basic/i.test(renderer);
    if (software) return 'low';
    const integrated = /intel|uhd|iris|apple m1|adreno|mali/i.test(renderer);
    // Very old integrated parts cannot carry the post-processing chain.
    if (/HD Graphics (\d{4})/i.test(renderer)) {
      const gen = Number(/HD Graphics (\d{4})/i.exec(renderer)?.[1] ?? 0);
      if (gen <= 5000) return 'low';
    }
    if (integrated) return cores >= 8 ? 'medium' : 'low';
    return cores >= 8 ? 'ultra' : 'high';
  } catch {
    return 'medium';
  }
}

/**
 * The render pass, with the scene's own cost counted.
 *
 * The post-processing chain draws the scene a second time for the ambient
 * occlusion and then draws its own full-screen quads, so the frame's total
 * is not the scene's cost. The budget is written against the scene, so the
 * count is taken where the scene is drawn and before anything else has been
 * submitted.
 */
class CountingRenderPass extends RenderPass {
  /** The draw calls the scene submitted, as the renderer counted them. */
  sceneCalls = 0;
  /** The triangles the scene submitted. */
  sceneTriangles = 0;

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    this.sceneCalls = renderer.info.render.calls;
    this.sceneTriangles = renderer.info.render.triangles;
  }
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

  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private gradePass: ReturnType<typeof createGradePass> | null = null;
  private ssaoPass: SSAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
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
  /** The render pass, which is where the scene's own cost is counted. */
  private scenePass: CountingRenderPass | null = null;
  /** Whether a frame has been drawn: the report is null until it has. */
  private hasRendered = false;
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
    // read as a torch in a dark building: one transparent draw, brightest at the
    // lens and gone by the end of its reach.
    const reach = 7;
    const beam = new THREE.ConeGeometry(
      Math.tan(THREE.MathUtils.degToRad(CONFIG.flashlight.angleDeg)) * reach,
      reach,
      20,
      1,
      true,
    );
    beam.translate(0, -reach / 2, 0);
    // The camera looks down -Z, so the cone has to point down -Z as well.
    // Turned the other way it sat behind the lens and was never seen.
    beam.rotateX(Math.PI / 2);
    this.torchBeam = new THREE.Mesh(
      beam,
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xffe6bc) },
          uOpacity: { value: 0.1 },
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
          '  gl_FragColor = vec4(uColor, uOpacity * along * along * body);',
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
    this.scene.add(hemi);
    this.scene.add(this.camera);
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

    this.buildComposer();
    this.resize();
  }

  private buildComposer(): void {
    this.composer?.dispose();
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(1);
    this.ssaoPass = null;
    this.bloomPass = null;
    this.builtChain = [];
    // The chain is built from the list, so what runs and what the list says
    // are the same thing.
    for (const pass of passesFor(this.profile)) {
      switch (pass) {
        case 'render': {
          const renderPass = new CountingRenderPass(this.scene, this.camera);
          this.scenePass = renderPass;
          this.composer.addPass(renderPass);
          break;
        }
        case 'ssao': {
          const ssao = new SSAOPass(this.scene, this.camera, this.width, this.height);
          ssao.kernelRadius = 0.45;
          ssao.minDistance = 0.002;
          ssao.maxDistance = 0.12;
          this.ssaoPass = ssao;
          this.composer.addPass(ssao);
          break;
        }
        case 'bloom': {
          const bloom = new UnrealBloomPass(
            new THREE.Vector2(this.width, this.height),
            0.42,
            0.72,
            0.86,
          );
          this.bloomPass = bloom;
          this.composer.addPass(bloom);
          break;
        }
        case 'grade': {
          const grade = createGradePass();
          grade.material.uniforms.uResolution.value = [this.width, this.height];
          this.gradePass = grade;
          this.composer.addPass(grade);
          break;
        }
        case 'output': {
          this.composer.addPass(new OutputPass());
          break;
        }
      }
      this.builtChain.push(pass);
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
      this.buildComposer();
      this.resize();
    }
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
      const loader = new HDRLoader();
      const tex = await loader.loadAsync(hdrUrl);
      this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader();
      const rt = this.pmrem.fromEquirectangular(tex);
      this.envTexture?.dispose();
      this.envTexture = rt.texture;
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = 0.28;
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
    const dread = this.dread;
    // The grain is finer when the frame is rendered below native and upscaled.
    // The sanity the game is written around: the picture starts to warp when
    // the investigator begins to hallucinate and closes in when they are about
    // to black out. The thresholds in the configuration are the ones the rest
    // of the game uses, so the picture and the rules agree.
    const sanity = 1 - dread;
    const warpAt = CONFIG.sanity.hallucinationThreshold / 100;
    const blackoutAt = CONFIG.sanity.blackoutThreshold / 100;
    // The warp used to run the other way: it was at its strongest when the
    // investigator was steady and at nothing when they were terrified, so
    // the picture was permanently out of its mind and the fear never showed
    // in it. The warp belongs to the low end of the sanity.
    const warp = Math.max(0, Math.min(1, (warpAt - sanity) / Math.max(0.01, warpAt)));
    const blackout = Math.max(
      0,
      Math.min(1, (blackoutAt - sanity) / Math.max(0.01, blackoutAt)),
    );
    const grain =
      (override ? override.grain : 0.016 + 0.045 * dread) *
      Math.max(0.45, this.renderScale);
    applyPostFxParams(pass, {
      sanity: override ? override.sanity : sanity,
      time: override ? override.time : performance.now() / 1000,
      vignette: override ? override.vignette : 0.86 + 0.5 * dread + blackout * 1.3,
      grain,
      aberration: override ? override.aberration : 0.18 + 0.9 * dread + warp * 0.8,
      hallucination: override ? override.hallucination : warp * 0.7,
      flash: this.flash,
    });
    // The night closes in colder as the investigator loses their nerve: the
    // shadows go further towards blue and the only warm thing left in the
    // frame is the torch in their hand.
    const u = pass.material.uniforms;
    if (u.uCold) u.uCold.value = 0.34 + 0.3 * dread + 0.2 * blackout;
    if (u.uWarm) u.uWarm.value = 0.42 + 0.18 * (1 - dread);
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
    this.updateGrade();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.hasRendered = true;
  }

  /**
   * What the last rendered frame cost, as the renderer counted it.
   *
   * The draw calls and the triangles are the ones the scene submitted. The
   * frame's own totals include the post-processing chain, which draws the
   * scene a second time for the ambient occlusion and then draws its own
   * full-screen quads, so the two are reported apart.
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
   * The count walks the scene, which is a few hundred objects: it is the
   * price of the overlay saying something true about the lights.
   *
   * @returns the lights that are lit and the ones that cast a shadow
   */
  private countLights(): { drawn: number; shadow: number } {
    let drawn = 0;
    let shadow = 0;
    // A light whose shadow map is switched off casts nothing, so it is not
    // counted as a shadow caster.
    const shadowsOn = this.renderer.shadowMap.enabled;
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
    this.composer?.dispose();
    this.pmrem?.dispose();
    this.envTexture?.dispose();
    this.renderer?.dispose();
  }
}
