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

export interface QualityProfile {
  pixelRatioCap: number;
  shadows: boolean;
  shadowMapSize: number;
  ssao: boolean;
  bloom: boolean;
  anisotropy: number;
  fog: boolean;
}

const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    pixelRatioCap: 1,
    shadows: false,
    shadowMapSize: 512,
    ssao: false,
    bloom: false,
    anisotropy: 1,
    fog: true,
  },
  medium: {
    pixelRatioCap: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    ssao: false,
    bloom: true,
    anisotropy: 4,
    fog: true,
  },
  high: {
    pixelRatioCap: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    ssao: true,
    bloom: true,
    anisotropy: 8,
    fog: true,
  },
  ultra: {
    pixelRatioCap: 2,
    shadows: true,
    shadowMapSize: 4096,
    ssao: true,
    bloom: true,
    anisotropy: 16,
    fog: true,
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
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : '';
    const cores = navigator.hardwareConcurrency ?? 4;
    const software = /swiftshader|llvmpipe|software|microsoft basic/i.test(renderer);
    if (software) return 'low';
    const integrated = /intel|uhd|iris|apple m1|adreno|mali/i.test(renderer);
    if (integrated) return cores >= 8 ? 'high' : 'medium';
    return cores >= 8 ? 'ultra' : 'high';
  } catch {
    return 'medium';
  }
}

export class RenderSystem {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The player's torch, parented to the camera. */
  readonly flashlight: THREE.SpotLight;

  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private gradePass: ReturnType<typeof createGradePass> | null = null;
  private ssaoPass: SSAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTexture: THREE.Texture | null = null;
  private quality: QualityLevel = 'medium';
  private profile: QualityProfile = PROFILES.medium;
  private canvas!: HTMLCanvasElement;
  private width = 1;
  private height = 1;
  private flash = 0;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(
      72,
      1,
      0.05,
      220,
    );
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
    this.flashlight.shadow.camera.near = 0.15;
    this.flashlight.shadow.camera.far = CONFIG.flashlight.distance;
    this.flashlight.shadow.bias = -0.0012;
    this.flashlight.shadow.normalBias = 0.035;
    this.camera.add(this.flashlight);
    this.flashlight.position.set(0.12, -0.1, 0.05);
    this.flashlight.target.position.set(0, 0, -1);
    this.camera.add(this.flashlight.target);

    // Soft moon fill so interiors stay readable without flattening the darkness.
    // A dim moonlit fill so the interior is readable without flattening the darkness.
    const hemi = new THREE.HemisphereLight(0x5f7fb5, 0x14100b, 0.85);
    this.scene.add(hemi);
    this.scene.add(this.camera);
  }

  async init(canvas: HTMLCanvasElement, quality: QualityLevel = detectQuality()): Promise<void> {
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
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = this.profile.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;

    this.buildComposer();
    this.resize();
  }

  private buildComposer(): void {
    this.composer?.dispose();
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    if (this.profile.ssao) {
      this.ssaoPass = new SSAOPass(this.scene, this.camera, this.width, this.height);
      this.ssaoPass.kernelRadius = 0.45;
      this.ssaoPass.minDistance = 0.002;
      this.ssaoPass.maxDistance = 0.12;
      this.composer.addPass(this.ssaoPass);
    } else {
      this.ssaoPass = null;
    }

    if (this.profile.bloom) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        0.42,
        0.72,
        0.86,
      );
      this.composer.addPass(this.bloomPass);
    } else {
      this.bloomPass = null;
    }

    this.gradePass = createGradePass();
    this.gradePass.material.uniforms.uResolution.value = [this.width, this.height];
    this.composer.addPass(this.gradePass);

    this.composer.addPass(new OutputPass());
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    this.profile = PROFILES[q];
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
        (this.flashlight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map =
          null;
      }
      this.buildComposer();
      this.resize();
    }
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

  setPostFx(p: PostFxParams): void {
    if (!this.gradePass) return;
    this.flash = Math.max(0, p.flash - 0.02);
    applyPostFxParams(this.gradePass, { ...p, flash: this.flash });
  }

  resize(): void {
    const w = this.canvas?.clientWidth || window.innerWidth;
    const h = this.canvas?.clientHeight || window.innerHeight;
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer?.setSize(this.width, this.height, false);
    this.composer?.setSize(this.width, this.height);
    const gp = this.gradePass;
    if (gp) gp.material.uniforms.uResolution.value = [this.width, this.height];
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.composer?.dispose();
    this.pmrem?.dispose();
    this.envTexture?.dispose();
    this.renderer?.dispose();
  }
}
