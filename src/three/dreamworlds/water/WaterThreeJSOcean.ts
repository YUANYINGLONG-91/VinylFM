/**
 * Procedural Spectral Gerstner Ocean & Analytic Sunset Atmosphere
 * Adapted from `achrefelouafi/WaterThreeJS` (https://github.com/achrefelouafi/WaterThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted for VinylFM's ACES Filmic + HDR Selective Bloom pipeline & intimate coastal scale.
 */
import * as THREE from 'three';

export const WATER_NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p){
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Analytic derivative value noise (Inigo Quilez / WaterThreeJS)
  vec3 noised(vec2 x){
    vec2 p = floor(x);
    vec2 f = fract(x);
    vec2 u  = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    float a = hash21(p + vec2(0.0, 0.0));
    float b = hash21(p + vec2(1.0, 0.0));
    float c = hash21(p + vec2(0.0, 1.0));
    float d = hash21(p + vec2(1.0, 1.0));
    float k1 = b - a;
    float k2 = c - a;
    float k3 = a - b - c + d;
    float n  = a + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
    vec2  g  = du * vec2(k1 + k3 * u.y, k2 + k3 * u.x);
    return vec3(n, g);
  }

  const mat2 FBM_M = mat2(1.6, 1.2, -1.2, 1.6);

  float fbm(vec2 p, int oct){
    float amp = 0.5, sum = 0.0;
    for (int i = 0; i < 6; i++){
      if (i >= oct) break;
      sum += amp * noised(p).x;
      p = FBM_M * p;
      amp *= 0.5;
    }
    return sum;
  }
`;

/**
 * Shared Malibu Golden-Hour Analytic Atmosphere (from WaterThreeJS `ATMOSPHERE`),
 * tuned to dreamy Pacific sunset rose-amber-violet + golden-rimmed cumulus clouds + wispy cirrus.
 * Used identically by both the Sky Dome and Ocean Reflections so sky & sea match seamlessly!
 */
export const WATER_ATMOSPHERE_GLSL = /* glsl */ `
  vec3 waterAtmosphere(vec3 dir, vec3 sunDir, float time, float audioEnergy, bool includeSunDisk){
    dir = normalize(dir);
    float up      = clamp(dir.y, -1.0, 1.0);
    float sunAmt  = max(dot(dir, sunDir), 0.0);
    float sunElev = clamp(sunDir.y, 0.0, 1.0);

    // Rich coastal twilight Rayleigh gradient: deep velvet indigo zenith -> dramatic rose-amber sunset horizon
    vec3 zenith  = vec3(0.036, 0.052, 0.140);
    vec3 midSky  = vec3(0.185, 0.115, 0.235);
    vec3 horizon = vec3(0.56, 0.285, 0.265);
    float h = pow(clamp(1.0 - max(up, 0.0), 0.0, 1.0), 2.45);
    vec3 col = mix(zenith, midSky, smoothstep(0.75, 0.14, up));
    col = mix(col, horizon, h * 0.86);

    // Molten golden-peach atmospheric band concentrated low along the sunset horizon
    vec3 warm = vec3(0.95, 0.50, 0.25);
    col = mix(col, warm, h * pow(sunAmt, 2.4) * (0.68 - 0.35 * sunElev));

    // Soft ocean-indigo bounce below horizon for downward reflection rays
    col = mix(col, vec3(0.04, 0.07, 0.12), smoothstep(0.0, -0.22, up));

    // 1. High wispy sunset cirrus filaments (WaterThreeJS combed anisotropic fbm)
    if (up > 0.015){
      float tc = 2200.0 / max(up, 0.03);
      vec2 cp2 = dir.xz * tc * 0.00034 + time * vec2(0.0032, 0.0012);
      float ci = fbm(vec2(cp2.x * 0.55, cp2.y * 3.1), 4);
      float cir = smoothstep(0.50, 0.82, ci) * smoothstep(0.015, 0.16, up);
      vec3 cirCol = mix(vec3(0.95, 0.72, 0.66), vec3(1.12, 0.76, 0.46), pow(sunAmt, 1.8));
      col = mix(col, cirCol, cir * 0.32);
    }

    // 2. Self-shadowed drifting sunset cumulus clouds with backlit golden silver linings
    if (up > 0.035){
      float t = 780.0 / max(up, 0.045);
      vec2 cp = dir.xz * t * 0.00115 + time * vec2(0.0055, 0.0035);
      float base = fbm(cp, 4);
      float det  = fbm(cp * 2.8 + 4.0, 3);
      float density = base * 0.68 + det * 0.32;
      float cov = smoothstep(0.47, 0.68, density) * 0.82;
      cov *= smoothstep(0.035, 0.22, up) * smoothstep(0.92, 0.28, up);
      float shade = smoothstep(0.45, 0.80, density);
      vec3 cloudDark = vec3(0.22, 0.14, 0.24);
      vec3 cloudLit  = vec3(0.96, 0.64, 0.46);
      vec3 cloudCol  = mix(cloudDark, cloudLit, shade);
      cloudCol += vec3(1.0, 0.78, 0.44) * pow(sunAmt, 4.0) * 0.65;
      col = mix(col, cloudCol, cov);
    }

    // 3. Soft hazy coastal mist veil smoothing the distant horizon line
    float mistBand = exp(-pow((up - 0.025) / 0.14, 2.0));
    col = mix(col, vec3(0.46, 0.24, 0.27), mistBand * 0.28);

    // 4. Mie forward-scattering sunset aura
    vec3 sunTint = vec3(1.0, 0.58, 0.28);
    float glow = pow(sunAmt, 7.0) * 0.28 + pow(sunAmt, 48.0) * 0.44;
    col += sunTint * glow * (0.72 + 0.28 * h) * (0.94 + audioEnergy * 0.12);

    // 5. Crisp warm sunset disk (calibrated for VinylFM UnrealBloom threshold 1.16!)
    if (includeSunDisk) {
      float disk = smoothstep(0.9990, 0.99955, sunAmt);
      col += vec3(1.0, 0.78, 0.48) * disk * 2.05;
    }

    return max(col, vec3(0.0));
  }
`;

export const WATER_GERSTNER_GLSL = /* glsl */ `
  #define MAX_WAVES 24

  uniform float uTime;
  uniform vec2  uWindDir;
  uniform float uWaveCount;
  uniform float uBaseFreq;
  uniform float uAmplitude;
  uniform float uChoppy;
  uniform float uDirSpread;
  uniform float uFreqMul;
  uniform float uAmpMul;
  uniform float uSpeed;
  uniform float uDockRadius;

  struct WaveSample {
    vec3  displacement;
    vec3  normal;
    float fold;
    float height;
  };

  WaveSample sampleOcean(vec2 pos){
    vec3  disp = vec3(0.0);
    vec3  nrm  = vec3(0.0, 1.0, 0.0);
    float jxx = 1.0, jzz = 1.0, jxz = 0.0;

    // Smoothly calm vertex amplitude over the floating listening sanctuary dock so waves
    // lap naturally against the deck edge without ever clipping through the walnut credenza!
    float rDock = length(pos - vec2(0.0, 0.05));
    float dockDamp = smoothstep(uDockRadius * 0.85, uDockRadius + 3.2, rDock);

    float baseAngle = atan(uWindDir.y, uWindDir.x);
    float freq  = uBaseFreq;
    float amp   = uAmplitude * mix(0.04, 1.0, dockDamp);
    int   count = int(uWaveCount);

    for (int i = 0; i < MAX_WAVES; i++){
      if (i >= count) break;
      float fi = float(i);
      float r0 = hash21(vec2(fi, 1.7));
      float r1 = hash21(vec2(fi, 9.1));

      float angle = baseAngle + (r0 * 2.0 - 1.0) * uDirSpread;
      vec2  d = vec2(cos(angle), sin(angle));

      float w = freq;
      float A = amp;
      float phase = sqrt(9.81 * w) * uSpeed;
      float Q = uChoppy / max(w * A * uWaveCount, 1e-3);

      float arg = w * dot(d, pos) + uTime * phase + r1 * 6.2831853;
      float s = sin(arg);
      float c = cos(arg);
      float WA = w * A;

      disp.x += Q * A * d.x * c;
      disp.z += Q * A * d.y * c;
      disp.y += A * s;

      nrm.x -= d.x * WA * c;
      nrm.z -= d.y * WA * c;
      nrm.y -= Q * WA * s;

      jxx -= Q * d.x * d.x * WA * s;
      jzz -= Q * d.y * d.y * WA * s;
      jxz -= Q * d.x * d.y * WA * s;

      freq *= uFreqMul;
      amp  *= uAmpMul;
    }

    WaveSample o;
    o.displacement = disp;
    o.normal = normalize(nrm);
    o.height = disp.y;
    o.fold = jxx * jzz - jxz * jxz;
    return o;
  }
`;

export const WATER_DETAIL_NORMAL_GLSL = /* glsl */ `
  vec3 detailNormal(vec2 p, float t, float strength){
    vec2 g = vec2(0.0);
    float amp = 1.0;
    mat2 m = mat2(1.7, 1.1, -1.1, 1.7);
    vec2 flow = uWindDir * t * 0.55;
    for (int i = 0; i < 4; i++){
      vec3 n = noised(p + flow);
      g += amp * n.yz;
      p = m * p;
      flow = -flow * 0.85;
      amp *= 0.55;
    }
    return normalize(vec3(-g.x, 1.0 / max(strength, 1e-3), -g.y));
  }
`;

export interface ContactFoamBody {
  x: number;
  z: number;
  radius: number;
  strength: number;
}

const MAX_CONTACT_BODIES = 8;

/**
 * WaterThreeJS-powered 3D Ocean + Matching Analytic Sunset Sky Dome for VinylFM.
 */
export class WaterThreeJSOcean {
  public readonly skyMesh: THREE.Mesh;
  public readonly oceanMesh: THREE.Mesh;
  public readonly skyUniforms: Record<string, THREE.IUniform>;
  public readonly oceanUniforms: Record<string, THREE.IUniform>;

  private readonly sunDir: THREE.Vector3;

  constructor(sunDir = new THREE.Vector3(0.24, 0.115, -0.964).normalize()) {
    this.sunDir = sunDir.clone().normalize();

    // 1. Matching WaterThreeJS Analytic Sunset Sky Dome (clouds + cirrus + Mie sun glow)
    this.skyUniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uAudioEnergy: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform float uBlend;
        uniform float uAudioEnergy;
        uniform vec3  uSunDir;
        varying vec3 vWorldDir;
        ${WATER_NOISE_GLSL}
        ${WATER_ATMOSPHERE_GLSL}
        void main() {
          if (uBlend <= 0.002) discard;
          vec3 col = waterAtmosphere(normalize(vWorldDir), normalize(uSunDir), uTime, uAudioEnergy, true);
          gl_FragColor = vec4(col, uBlend);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(76, 48, 32), skyMat);
    this.skyMesh.renderOrder = -12;

    // 2. WaterThreeJS Spectral Gerstner 3D Ocean Surface
    const baseWavelength = 22.0;
    const contactBodies = Array.from({ length: MAX_CONTACT_BODIES }, () => new THREE.Vector4());

    this.oceanUniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uAudioEnergy: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
      uWindDir: { value: new THREE.Vector2(0.86, 0.51).normalize() },
      uWaveCount: { value: 18 },
      uBaseFreq: { value: (2.0 * Math.PI) / baseWavelength },
      uAmplitude: { value: 0.22 },
      uChoppy: { value: 0.56 },
      uDirSpread: { value: 0.92 },
      uFreqMul: { value: 1.18 },
      uAmpMul: { value: 0.81 },
      uSpeed: { value: 0.72 },
      uSurfaceY: { value: -0.09 },
      uDockRadius: { value: 4.55 },

      // PBR WaterThreeJS Optical Parameters (Sunset Pacific Coastal)
      uDetailScale: { value: 0.55 },
      uDetailStrength: { value: 0.16 },
      uSSSStrength: { value: 0.62 },
      uRoughness: { value: 0.075 },
      uFoamThreshold: { value: 0.34 },
      uFoamSoftness: { value: 0.42 },
      uCrestFoamStart: { value: 0.24 },
      uFoamCoverage: { value: 1.05 },
      uFoamEdge: { value: 0.24 },
      uFoamOpacity: { value: 0.86 },

      uDeepColor: { value: new THREE.Color(0.015, 0.055, 0.115) },
      uShallowColor: { value: new THREE.Color(0.075, 0.34, 0.38) },
      uSSSColor: { value: new THREE.Color(0.24, 0.64, 0.52) },
      uFoamColor: { value: new THREE.Color(1.0, 0.91, 0.84) },

      uBodyCount: { value: 0 },
      uBodies: { value: contactBodies },
    };

    const oceanMat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        precision highp float;
        ${WATER_NOISE_GLSL}
        ${WATER_GERSTNER_GLSL}
        uniform float uSurfaceY;

        varying vec3  vWorldPos;
        varying vec3  vNormal;
        varying float vFold;
        varying float vHeight;

        void main() {
          vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          worldPos.y = uSurfaceY;

          WaveSample w = sampleOcean(worldPos.xz);
          vec3 displaced = worldPos + w.displacement;

          vWorldPos = displaced;
          vNormal   = w.normal;
          vFold     = w.fold;
          vHeight   = w.height;

          gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform float uBlend;
        uniform float uAudioEnergy;
        uniform vec3  uSunDir;
        uniform vec2  uWindDir;
        uniform float uDockRadius;

        uniform float uDetailScale;
        uniform float uDetailStrength;
        uniform float uSSSStrength;
        uniform float uRoughness;
        uniform float uFoamThreshold;
        uniform float uFoamSoftness;
        uniform float uCrestFoamStart;
        uniform float uFoamCoverage;
        uniform float uFoamEdge;
        uniform float uFoamOpacity;

        uniform vec3  uDeepColor;
        uniform vec3  uShallowColor;
        uniform vec3  uSSSColor;
        uniform vec3  uFoamColor;

        uniform int   uBodyCount;
        uniform vec4  uBodies[${MAX_CONTACT_BODIES}];

        ${WATER_NOISE_GLSL}
        ${WATER_ATMOSPHERE_GLSL}
        ${WATER_DETAIL_NORMAL_GLSL}

        varying vec3  vWorldPos;
        varying vec3  vNormal;
        varying float vFold;
        varying float vHeight;

        float fresnelF(float c, float f0){
          return f0 + (1.0 - f0) * pow(clamp(1.0 - c, 0.0, 1.0), 5.0);
        }

        // Physical Trowbridge-Reitz GGX sun glint distribution (WaterThreeJS)
        float dggx(float NoH, float a){
          float a2 = a * a;
          float d = (NoH * a2 - NoH) * NoH + 1.0;
          return a2 / (3.14159265 * d * d);
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec3 sunDir = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float camDist = length(cameraPosition - vWorldPos);
          float radialDist = length(vWorldPos.xz);

          // 1. Gerstner wave normal + 3 scrolling detail ripple cascades (WaterThreeJS anti-shimmer fade)
          vec3 N = normalize(vNormal);
          float detFade = exp(-camDist * 0.022);
          vec3 dN1 = detailNormal(vWorldPos.xz * uDetailScale, uTime, 1.0);
          vec3 dN2 = detailNormal(vWorldPos.xz * uDetailScale * 3.4 + 11.0, uTime * 1.35, 1.0);
          vec3 dN3 = detailNormal(vWorldPos.xz * uDetailScale * 9.5 + 31.0, uTime * 1.85, 1.0);
          vec2 dsum = dN1.xz * uDetailStrength
                    + dN2.xz * uDetailStrength * 0.52 * mix(0.35, 1.0, detFade)
                    + dN3.xz * uDetailStrength * 0.28 * detFade;
          N = normalize(vec3(N.x + dsum.x, max(0.35, N.y), N.z + dsum.y));
          vec3 Ns = N;

          // 2. Schlick Fresnel reflection of the exact matching sunset atmosphere & golden clouds
          vec3 R = reflect(-V, N);
          vec3 Rsky = R;
          Rsky.y = abs(Rsky.y) + 0.01;
          vec3 reflection = waterAtmosphere(Rsky, sunDir, uTime, uAudioEnergy, false);

          float fres = fresnelF(max(dot(N, V), 0.0), 0.025);

          // 3. Beer-Lambert coastal depth gradient: translucent turquoise shallows around dock & reefs -> deep ocean
          float dockDist = max(0.0, length(vWorldPos.xz - vec2(0.0, 0.05)) - uDockRadius);
          float reefDist = length(vWorldPos.xz - vec2(15.5, -19.0));
          float shallowMask = exp(-dockDist * 0.28) * 0.85 + exp(-reefDist * 0.14) * 0.55;
          vec3 waterBody = mix(uDeepColor, uShallowColor, clamp(shallowMask, 0.0, 1.0));
          // Gentle sunset sky ambient bounce into water body
          waterBody += vec3(0.06, 0.035, 0.045) * (0.5 + 0.5 * N.y);

          vec3 color = mix(waterBody, reflection, clamp(fres * 0.94, 0.0, 0.94));

          // 4. Wave-crest Subsurface Scattering (sunlight glowing translucent emerald-gold through thin crests!)
          float back  = pow(max(dot(V, -sunDir), 0.0), 3.0);
          float crest = smoothstep(0.04, 0.34, vHeight) * max(N.y, 0.0);
          vec3 sssTint = mix(uSSSColor, vec3(0.92, 0.58, 0.30), back * 0.55);
          color += sssTint * (0.28 + back * 0.85) * crest * uSSSStrength;

          // 5. Physical GGX molten sunset glitter column dancing across rolling 3D wave facets
          vec3 H = normalize(V + sunDir);
          float rough = clamp(uRoughness + (1.0 - detFade) * 0.09, 0.03, 0.45);
          float D = dggx(max(dot(N, H), 0.0), rough * rough);
          float fh = fresnelF(max(dot(H, V), 0.0), 0.02);
          float sunNoL = max(dot(Ns, sunDir), 0.0);
          vec3 sunGlint = vec3(1.0, 0.78, 0.48) * D * fh * sunNoL * 0.85;
          color += min(sunGlint, vec3(1.45));

          // 6. Layered Wind-Streaked Organic Foam (breaking folds + wave crests + dock shoreline + pier pilings)
          float breakE = smoothstep(uFoamThreshold, uFoamThreshold - uFoamSoftness, vFold);
          float crestE = smoothstep(uCrestFoamStart, uCrestFoamStart + 0.32, vHeight);

          // Animated lapping tidal shoreline foam ring kissing our floating listening sanctuary dock!
          float tidePulse = sin(uTime * 1.45 - dockDist * 2.8) * 0.5 + 0.5;
          float shoreWave = exp(-pow(dockDist / 1.15, 2.0)) * (0.62 + 0.38 * tidePulse);

          float contact = 0.0;
          for (int i = 0; i < ${MAX_CONTACT_BODIES}; i++){
            if (i >= uBodyCount) break;
            vec4 B = uBodies[i];
            if (B.w < 0.01) continue;
            float q = length(vWorldPos.xz - B.xy) / max(B.z, 0.15);
            contact += smoothstep(2.4, 0.75, q) * B.w;
          }

          float energy = clamp((breakE * 0.65 + crestE * 0.55 + shoreWave * 0.95 + contact) * uFoamCoverage, 0.0, 1.25);

          vec2 fp = vWorldPos.xz;
          vec2 flow = uWindDir * uTime * 0.45;
          vec2 wperp = vec2(-uWindDir.y, uWindDir.x);
          vec2 sp = vec2(dot(fp, uWindDir), dot(fp, wperp) * 2.6);
          float tCoarse = fbm(sp * 0.28 + flow, 4);
          float tMid    = fbm(fp * 1.35 - flow * 1.2, 3);
          float tFine   = fbm(fp * 3.8 + flow * 0.7, 3);
          float foamTex = tCoarse * 0.54 + tMid * 0.32 + tFine * 0.14;

          float thr  = 1.0 - clamp(energy, 0.0, 1.0);
          float foam = smoothstep(thr - uFoamEdge, thr + uFoamEdge, foamTex);
          foam *= smoothstep(0.0, 0.14, energy);

          float fresh = smoothstep(0.58, 0.92, tMid) * smoothstep(0.45, 0.95, shoreWave + contact + breakE * 0.5);
          foam = max(foam, fresh);

          float foamLight = 0.60 + 0.45 * max(dot(Ns, sunDir), 0.0);
          vec3 foamCol = uFoamColor * (0.76 + 0.28 * tFine) * foamLight;
          color = mix(color, foamCol, clamp(foam, 0.0, 1.0) * uFoamOpacity);

          // 7. Seamless hazy sunset aerial perspective melting distant waves into the misty horizon!
          vec3 horizonDir = normalize(vec3(-V.x, 0.02, -V.z));
          vec3 fogCol = min(waterAtmosphere(horizonDir, sunDir, uTime, uAudioEnergy, false), vec3(0.95));
          float fogAmt = 1.0 - exp(-pow(max(0.0, radialDist - 12.0) * 0.026, 1.25));
          color = mix(color, fogCol, clamp(fogAmt, 0.0, 0.96));

          float edgeAlpha = smoothstep(70.0, 52.0, radialDist) * uBlend;
          gl_FragColor = vec4(color, edgeAlpha);
        }
      `,
    });

    // High-density ocean surface mesh so 3D Gerstner wave crests sculpt smoothly across the entire horizon
    const geo = new THREE.PlaneGeometry(144, 144, 180, 180);
    geo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(geo, oceanMat);
    this.oceanMesh.frustumCulled = false;
  }

  public setContactBodies(bodies: ContactFoamBody[]): void {
    const arr = this.oceanUniforms.uBodies.value as THREE.Vector4[];
    const count = Math.min(bodies.length, MAX_CONTACT_BODIES);
    this.oceanUniforms.uBodyCount.value = count;
    for (let i = 0; i < count; i++) {
      const b = bodies[i];
      arr[i].set(b.x, b.z, b.radius, b.strength);
    }
  }

  public update(elapsed: number, blend: number, audioEnergy: number, qualityScale: number): void {
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uBlend.value = blend;
    this.skyUniforms.uAudioEnergy.value = audioEnergy;

    this.oceanUniforms.uTime.value = elapsed;
    this.oceanUniforms.uBlend.value = blend;
    this.oceanUniforms.uAudioEnergy.value = audioEnergy;
    // Scale active wave harmonics slightly on balanced mode for guaranteed 60 FPS
    this.oceanUniforms.uWaveCount.value = qualityScale > 0.7 ? 18 : 12;
  }

  /**
   * CPU mirror of WaterThreeJS's vertical Gerstner displacement so wooden pier lanterns / buoys
   * gently sway in sync with the live ocean waves!
   */
  public sampleWaveHeight(x: number, z: number, time: number): number {
    const wind = this.oceanUniforms.uWindDir.value as THREE.Vector2;
    const baseAngle = Math.atan2(wind.y, wind.x);
    let freq = this.oceanUniforms.uBaseFreq.value as number;
    let amp = this.oceanUniforms.uAmplitude.value as number;
    const speed = this.oceanUniforms.uSpeed.value as number;
    const spread = this.oceanUniforms.uDirSpread.value as number;
    const freqMul = this.oceanUniforms.uFreqMul.value as number;
    const ampMul = this.oceanUniforms.uAmpMul.value as number;

    let h = 0;
    for (let i = 0; i < 6; i++) {
      const r0 = this.hash21(i, 1.7);
      const r1 = this.hash21(i, 9.1);
      const angle = baseAngle + (r0 * 2 - 1) * spread;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const phase = Math.sqrt(9.81 * freq) * speed;
      h += amp * Math.sin(freq * (dx * x + dz * z) + time * phase + r1 * 6.2831853);
      freq *= freqMul;
      amp *= ampMul;
    }
    return (this.oceanUniforms.uSurfaceY.value as number) + h;
  }

  private hash21(a: number, b: number): number {
    const fract = (v: number) => v - Math.floor(v);
    let px = fract(a * 123.34);
    let py = fract(b * 456.21);
    const d = px * (px + 45.32) + py * (py + 45.32);
    px += d;
    py += d;
    return fract(px * py);
  }
}
