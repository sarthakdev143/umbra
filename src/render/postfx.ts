/**
 * Final colour-grade pass: film grain, vignette, chromatic aberration that scales with
 * insanity, lens distortion, a desaturating hallucination warp, and a full-screen flash
 * used for jumpscares and lightning.
 *
 * Runs AFTER bloom and BEFORE OutputPass, so it operates on linear HDR values.
 */

import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { PostFxParams } from '../core/types';
import { CONFIG } from '../core/config';

/**
 * The darkest the grade may ever make a pixel, as a fraction of its colour.
 *
 * The grade closes the corners in but never writes exposure: torch-off
 * darkness belongs to the lighting rig, which collapses the ambient fill on
 * its own. Keeping the grade above this floor stops the two darkenings from
 * multiplying into a frame with nothing legible left in it.
 */
export const GRADE_LEGIBILITY_FLOOR = 0.12;

export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as unknown },
    uTime: { value: 0 },
    uVignette: { value: 1.0 },
    uGrain: { value: 0.026 },
    uAberration: { value: 0.0 },
    uHallucination: { value: 0.0 },
    uFlash: { value: 0.0 },
    uSaturation: { value: 1.0 },
    /** How cold the shadows are. The night is blue; the torch is not. */
    uCold: { value: 0.35 },
    /** How much heat the light the investigator carries keeps. */
    uWarm: { value: 0.45 },
    uResolution: { value: [1, 1] as [number, number] },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform float uHallucination;
    uniform float uFlash;
    uniform float uSaturation;
    uniform float uCold;
    uniform float uWarm;
    uniform vec2 uResolution;
    varying vec2 vUv;
    const float VIGNETTE_FLOOR = ${GRADE_LEGIBILITY_FLOOR.toFixed(2)};

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    void main() {
      vec2 uv = vUv;
      vec2 centred = uv - 0.5;
      float r2 = dot(centred, centred);

      // Lens distortion: barely there normally, obvious while hallucinating.
      float distort = 0.06 * uHallucination;
      uv = 0.5 + centred * (1.0 + distort * r2);

      // Chromatic aberration grows towards the edges and with insanity.
      float ab = uAberration * (0.0015 + 0.010 * uHallucination);
      vec2 dir = normalize(centred + 1e-6);
      float amount = ab * (0.35 + r2 * 2.2);
      vec3 colour;
      colour.r = texture2D(tDiffuse, uv - dir * amount).r;
      colour.g = texture2D(tDiffuse, uv).g;
      colour.b = texture2D(tDiffuse, uv + dir * amount).b;

      // Hallucination: desaturate, swirl the image, and push a sickly green cast.
      if (uHallucination > 0.001) {
        float swirl = sin(r2 * 42.0 - uTime * 2.4) * 0.004 * uHallucination;
        vec2 suv = uv + vec2(swirl, -swirl);
        vec3 warped = texture2D(tDiffuse, suv).rgb;
        colour = mix(colour, warped, uHallucination * 0.75);
        float lum = dot(colour, vec3(0.2126, 0.7152, 0.0722));
        colour = mix(colour, vec3(lum) * vec3(0.86, 1.0, 0.88), uHallucination * 0.55);
      }

      // Saturation control.
      float lum = dot(colour, vec3(0.2126, 0.7152, 0.0722));
      colour = mix(vec3(lum), colour, uSaturation);

      // Vignette. The corners may close in, but never below the legibility
      // floor; exposure itself is never written by the grade.
      float vig = smoothstep(0.92, 0.18, r2 * (1.6 + 0.9 * uHallucination));
      float shade = 1.0 - uVignette * (1.0 - vig);
      colour *= max(VIGNETTE_FLOOR, shade);

      // The split tone.
      //
      // The night is cold and the torch is warm, so the shadows go blue and
      // the light the investigator is carrying keeps its heat. Amber is the
      // only warm colour in the game, and this is where that promise is
      // kept: the whole frame is blue except for what the player holds.
      float tone = dot(colour, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.0, 0.45, tone);
      colour = mix(colour, colour * vec3(0.80, 0.93, 1.24), shadowMask * uCold);
      float highMask = smoothstep(0.45, 1.30, tone);
      colour = mix(colour, colour * vec3(1.09, 1.0, 0.86), highMask * uWarm);

      // The night is not a void. A little of the sky is left in the black,
      // so the dark reads as a place rather than as a missing picture.
      colour += vec3(0.0016, 0.0022, 0.0042) * (1.0 - shadowMask * 0.35);

      // Animated film grain, heavier in shadow.
      float n = hash(uv * uResolution + fract(uTime) * 137.0);
      float shadowWeight = 1.0 - smoothstep(0.0, 0.6, lum);
      colour += (n - 0.5) * uGrain * (0.55 + 0.85 * shadowWeight);

      // Flash (lightning / jumpscare).
      colour += uFlash;

      gl_FragColor = vec4(colour, 1.0);
    }
  `,
};

/** Everything the fear grade sets for one frame. */
export interface DreadGrade {
  vignette: number;
  grain: number;
  aberration: number;
  hallucination: number;
  saturation: number;
  cold: number;
  warm: number;
}

/**
 * The fear a nerve reading is worth: 100 nerve is 0, 0 nerve is 1.
 *
 * @param sanity the investigator's nerve, 0 .. 100
 * @returns dread clamped to 0 .. 1
 */
export function dreadForSanity(sanity: number): number {
  if (!Number.isFinite(sanity)) return 0;
  return Math.min(1, Math.max(0, 1 - sanity / CONFIG.sanity.max));
}

/**
 * The grade for a fear level, 0 (steady) .. 1 (terrified).
 *
 * Corners, grain, colour bleed, warp and desaturation all deepen with dread.
 * A dark torch compounds the closing in because the room is already dark,
 * but only in colour and corners — never exposure, and the shader clamps the
 * vignette at GRADE_LEGIBILITY_FLOOR — so darkness and fear cannot multiply
 * into an unreadable frame.
 *
 * @param dread how frightened the investigator is, 0 .. 1
 * @param renderScale the resolution the scene is rendered at
 * @param torchLit whether the torch is lighting the room
 * @returns the grade parameters for the pass
 */
export function gradeForDread(
  dread: number,
  renderScale = 1,
  torchLit = true,
): DreadGrade {
  const d = Number.isFinite(dread) ? Math.min(1, Math.max(0, dread)) : 0;
  const sanity = 1 - d;
  const warpAt = CONFIG.sanity.hallucinationThreshold / 100;
  const blackoutAt = CONFIG.sanity.blackoutThreshold / 100;
  const warp = Math.max(0, Math.min(1, (warpAt - sanity) / Math.max(0.01, warpAt)));
  const blackout = Math.max(
    0,
    Math.min(1, (blackoutAt - sanity) / Math.max(0.01, blackoutAt)),
  );
  // Darkness compounds the fear's colour and corners, never its exposure.
  const dark = torchLit ? 0 : d;
  return {
    vignette: 0.86 + 0.5 * d + blackout * 1.3 + 0.12 * dark,
    grain: (0.016 + 0.045 * d) * Math.max(0.45, renderScale),
    aberration: 0.18 + 0.9 * d + warp * 0.8 + 0.12 * dark,
    hallucination: warp * 0.7,
    saturation: 1 - 0.32 * d - 0.08 * dark,
    cold: 0.34 + 0.3 * d + blackout * 0.2 + 0.1 * dark,
    warm: 0.42 + 0.18 * (1 - d) - 0.1 * dark,
  };
}

export function createGradePass(): ShaderPass {
  const pass = new ShaderPass(GradeShader);
  pass.material.name = 'GradePass';
  return pass;
}

export function applyPostFxParams(pass: ShaderPass, p: PostFxParams): void {
  const u = pass.material.uniforms;
  u.uTime.value = p.time;
  u.uVignette.value = p.vignette;
  u.uGrain.value = p.grain;
  u.uAberration.value = p.aberration;
  u.uHallucination.value = p.hallucination;
  u.uFlash.value = p.flash;
}
