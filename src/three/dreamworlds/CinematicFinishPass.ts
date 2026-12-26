import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Cinema Grading & Optical Lens Finish Post-Processing Pass:
 * Runs in HDR linear space directly after UnrealBloomPass and before ACES OutputPass.
 * - Ultra-fine organic 35mm film grain (eliminates sky banding completely!)
 * - Soft architectural cinema vignette framing the walnut credenza & spinning vinyl
 * - Subtle S-curve cinema contrast polish & gentle highlight shoulder roll-off
 * Smoothly blends via `uDreamFactor` (0 in cozy room, 1 in Spatial Atelier Dreamworld).
 */
export const CINEMATIC_FINISH_SHADER = {
  name: 'VinylFMCinematicFinishShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDreamFactor: { value: 0 },
    uVignetteStrength: { value: 0.34 },
    uGrainStrength: { value: 0.013 },
    uTintColor: { value: new THREE.Color('#ffffff') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDreamFactor;
    uniform float uVignetteStrength;
    uniform float uGrainStrength;
    uniform vec3  uTintColor;
    varying vec2  vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = max(base.rgb, vec3(0.0));

      float df = clamp(uDreamFactor, 0.0, 1.0);

      // 1. Subtle filmic contrast & highlight shoulder polish when immersed in Dreamworld
      if (df > 0.001) {
        // Gentle shadow depth lift + subtle highlight roll-off (protects album covers & white lyrics)
        vec3 graded = pow(col, vec3(1.0 + 0.055 * df));
        graded *= mix(vec3(1.0), uTintColor, 0.06 * df);
        col = mix(col, graded, df);

        // Soft cinema anamorphic lens vignette (keeps center stage luminous & intimate)
        vec2 centered = (vUv - 0.5) * vec2(1.18, 1.05);
        float vig = 1.0 - smoothstep(0.38, 1.15, length(centered)) * uVignetteStrength * df;
        col *= vig;
      }

      // 2. Ultra-fine 35mm organic film grain (kills 8-bit gradient banding in misty twilight skies!)
      float grain = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5) * uGrainStrength * (0.35 + 0.65 * df);
      col += vec3(grain);

      gl_FragColor = vec4(max(col, vec3(0.0)), base.a);
    }
  `,
};

export function createCinematicFinishPass(): ShaderPass {
  return new ShaderPass(CINEMATIC_FINISH_SHADER);
}

/**
 * Pre-Bloom HDR Firefly & NaN/Inf Sanitizer Pass:
 * Runs in HDR linear space immediately after RenderPass and BEFORE UnrealBloomPass.
 * Neutralizes any single-pixel NaN/Inf or extreme GGX specular firefly spike (> 2.6)
 * so UnrealBloomPass's 5-level blur pyramid can NEVER blow up a single pixel into
 * a giant glowing white square block on glossy covers, vinyl grooves, or tube glass!
 */
export const HDR_FIREFLY_CLAMP_SHADER = {
  name: 'VinylFMHdrFireflyClampShader',
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    varying vec2 vUv;

    float sanitize(float x) {
      return (x >= 0.0 && x < 10000.0) ? x : 0.0;
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = vec3(sanitize(base.r), sanitize(base.g), sanitize(base.b));
      float peak = max(c.r, max(c.g, c.b));
      if (peak > 2.6) {
        float compressed = 2.6 + (peak - 2.6) / (1.0 + (peak - 2.6) * 1.25);
        c *= min(compressed, 3.35) / peak;
      }
      gl_FragColor = vec4(c, base.a);
    }
  `,
};

export function createHdrFireflyClampPass(): ShaderPass {
  return new ShaderPass(HDR_FIREFLY_CLAMP_SHADER);
}
