/**
 * Procedural Spectral Gerstner Ocean Engine for VinylFM v7.0 Spatial Atelier
 * Adapted from `achrefelouafi/WaterThreeJS` (https://github.com/achrefelouafi/WaterThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Enhanced with direct 360° cinema twilight panorama reflection sampling so the rolling 3D
 * Gerstner waves reflect the EXACT Hasselblad sunset clouds & molten horizon seamlessly!
 */
import * as THREE from 'three';

export const WATER_NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p){
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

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
    for (int i = 0; i < 5; i++){
      if (i >= oct) break;
      sum += amp * noised(p).x;
      p = FBM_M * p;
      amp *= 0.5;
    }
    return sum;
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

    // Smoothly calm swells around the minimalist floating dark-basalt listening plinth
    float rDock = length(pos - vec2(0.0, 0.05));
    float dockDamp = smoothstep(uDockRadius * 0.85, uDockRadius + 3.4, rDock);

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
    vec2 flow = uWindDir * t * 0.48;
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

const MAX_CONTACT_BODIES = 6;

/**
 * WaterThreeJS-powered Dark Luxury Twilight 3D Ocean:
 * Combines real Spectral Gerstner vertex waves + 3 scrolling ripple cascades + backlit SSS
 * + physical GGX golden sunset glints + direct reflection sampling of our bespoke cinema sunset panorama!
 */
export class WaterThreeJSOcean {
  public readonly oceanMesh: THREE.Mesh;
  public readonly oceanUniforms: Record<string, THREE.IUniform>;

  constructor(sunDir = new THREE.Vector3(0.28, 0.085, -0.956).normalize()) {
    const baseWavelength = 20.0;
    const contactBodies = Array.from({ length: MAX_CONTACT_BODIES }, () => new THREE.Vector4());

    this.oceanUniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uAudioEnergy: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
      uWaveCount: { value: 18 },
      uBaseFreq: { value: (2.0 * Math.PI) / baseWavelength },
      uAmplitude: { value: 0.21 },
      uChoppy: { value: 0.56 },
      uDirSpread: { value: 0.90 },
      uFreqMul: { value: 1.18 },
      uAmpMul: { value: 0.80 },
      uSpeed: { value: 0.66 },
      uSurfaceY: { value: -0.09 },
      uDockRadius: { value: 4.55 },

      // Panorama sky reflection texture (matches CinematicBokehDome projection!)
      uEnvMap: { value: null },
      uHasEnvMap: { value: 0 },
      uHorizonColor: { value: new THREE.Color('#422936') },

      // Luxury deep twilight ocean optics (deep obsidian-indigo sea + warm amber-gold glints + subtle silk foam)
      uDetailScale: { value: 0.60 },
      uDetailStrength: { value: 0.14 },
      uSSSStrength: { value: 0.44 },
      uRoughness: { value: 0.072 },
      uFoamThreshold: { value: 0.30 },
      uFoamSoftness: { value: 0.44 },
      uCrestFoamStart: { value: 0.26 },
      uFoamCoverage: { value: 0.78 },
      uFoamEdge: { value: 0.28 },
      uFoamOpacity: { value: 0.64 },

      uDeepColor: { value: new THREE.Color(0.008, 0.020, 0.044) },
      uShallowColor: { value: new THREE.Color(0.032, 0.115, 0.145) },
      uSSSColor: { value: new THREE.Color(0.18, 0.42, 0.36) },
      uFoamColor: { value: new THREE.Color(0.95, 0.80, 0.72) },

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

        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;
        uniform vec3  uHorizonColor;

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
        ${WATER_DETAIL_NORMAL_GLSL}

        varying vec3  vWorldPos;
        varying vec3  vNormal;
        varying float vFold;
        varying float vHeight;

        float fresnelF(float c, float f0){
          return f0 + (1.0 - f0) * pow(clamp(1.0 - c, 0.0, 1.0), 4.5);
        }

        float dggx(float NoH, float a){
          float a2 = a * a;
          float d = (NoH * a2 - NoH) * NoH + 1.0;
          return a2 / (3.14159265 * d * d);
        }

        vec3 sampleSkyReflection(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.008, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 2.85;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev + 0.02) / 1.55, 0.02, 0.98);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.01, 0.99), v)).rgb * 0.95;
          }
          return mix(uHorizonColor, vec3(0.05, 0.06, 0.14), smoothstep(0.0, 0.55, d.y));
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec3 sunDir = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float camDist = length(cameraPosition - vWorldPos);
          float radialDist = length(vWorldPos.xz);

          // 1. Gerstner wave normal + 3 scrolling detail ripple cascades (WaterThreeJS anti-shimmer fade)
          vec3 N = normalize(vNormal);
          float detFade = exp(-camDist * 0.024);
          vec3 dN1 = detailNormal(vWorldPos.xz * uDetailScale, uTime, 1.0);
          vec3 dN2 = detailNormal(vWorldPos.xz * uDetailScale * 3.4 + 11.0, uTime * 1.32, 1.0);
          vec3 dN3 = detailNormal(vWorldPos.xz * uDetailScale * 9.5 + 31.0, uTime * 1.82, 1.0);
          vec2 dsum = dN1.xz * uDetailStrength
                    + dN2.xz * uDetailStrength * 0.50 * mix(0.35, 1.0, detFade)
                    + dN3.xz * uDetailStrength * 0.25 * detFade;
          N = normalize(vec3(N.x + dsum.x, max(0.38, N.y), N.z + dsum.y));
          vec3 Ns = N;

          // 2. Schlick Fresnel reflection sampling the exact fine-art Malibu twilight sky panorama!
          vec3 R = reflect(-V, N);
          vec3 reflection = sampleSkyReflection(R);
          float fres = fresnelF(max(dot(N, V), 0.0), 0.035);

          // 3. Deep obsidian-twilight coastal water body with subtle shallows near the floating basalt plinth
          float dockDist = max(0.0, length(vWorldPos.xz - vec2(0.0, 0.05)) - uDockRadius);
          float shallowMask = exp(-dockDist * 0.34) * 0.72;
          vec3 waterBody = mix(uDeepColor, uShallowColor, clamp(shallowMask, 0.0, 1.0));

          vec3 color = mix(waterBody, reflection, clamp(fres * 0.92, 0.0, 0.92));

          // 4. Translucent backlit emerald-amber wave-crest Subsurface Scattering (SSS)
          float back  = pow(max(dot(V, -sunDir), 0.0), 3.0);
          float crest = smoothstep(0.05, 0.32, vHeight) * max(N.y, 0.0);
          vec3 sssTint = mix(uSSSColor, vec3(0.95, 0.56, 0.28), back * 0.62);
          color += sssTint * (0.24 + back * 0.85) * crest * uSSSStrength;

          // 5. Shimmering molten golden GGX Pacific sunset glitter column across 3D wave facets
          vec3 H = normalize(V + sunDir);
          float rough = clamp(uRoughness + (1.0 - detFade) * 0.09, 0.03, 0.45);
          float D = dggx(max(dot(N, H), 0.0), rough * rough);
          float fh = fresnelF(max(dot(H, V), 0.0), 0.02);
          float sunNoL = max(dot(Ns, sunDir), 0.0);
          vec3 sunGlint = vec3(1.0, 0.72, 0.42) * D * fh * sunNoL * (0.72 + uAudioEnergy * 0.14);
          color += min(sunGlint, vec3(1.25));

          // 6. Refined layered wind-streaked foam & gentle tidal shoreline lapping around the basalt plinth
          float breakE = smoothstep(uFoamThreshold, uFoamThreshold - uFoamSoftness, vFold);
          float crestE = smoothstep(uCrestFoamStart, uCrestFoamStart + 0.30, vHeight);

          float tidePulse = sin(uTime * 1.35 - dockDist * 2.6) * 0.5 + 0.5;
          float shoreWave = exp(-pow(dockDist / 0.95, 2.0)) * (0.58 + 0.42 * tidePulse);

          float contact = 0.0;
          for (int i = 0; i < ${MAX_CONTACT_BODIES}; i++){
            if (i >= uBodyCount) break;
            vec4 B = uBodies[i];
            if (B.w < 0.01) continue;
            float q = length(vWorldPos.xz - B.xy) / max(B.z, 0.15);
            contact += smoothstep(2.2, 0.75, q) * B.w;
          }

          float energy = clamp((breakE * 0.52 + crestE * 0.42 + shoreWave * 0.90 + contact) * uFoamCoverage, 0.0, 1.15);

          vec2 fp = vWorldPos.xz;
          vec2 flow = uWindDir * uTime * 0.40;
          vec2 wperp = vec2(-uWindDir.y, uWindDir.x);
          vec2 sp = vec2(dot(fp, uWindDir), dot(fp, wperp) * 2.6);
          float tCoarse = fbm(sp * 0.30 + flow, 4);
          float tMid    = fbm(fp * 1.45 - flow * 1.1, 3);
          float tFine   = fbm(fp * 4.0 + flow * 0.6, 3);
          float foamTex = tCoarse * 0.54 + tMid * 0.32 + tFine * 0.14;

          float thr  = 1.0 - clamp(energy, 0.0, 1.0);
          float foam = smoothstep(thr - uFoamEdge, thr + uFoamEdge, foamTex);
          foam *= smoothstep(0.0, 0.16, energy);

          float fresh = smoothstep(0.60, 0.92, tMid) * smoothstep(0.45, 0.95, shoreWave + contact);
          foam = max(foam, fresh);

          float foamLight = 0.56 + 0.44 * max(dot(Ns, sunDir), 0.0);
          vec3 foamCol = uFoamColor * (0.76 + 0.26 * tFine) * foamLight;
          color = mix(color, foamCol, clamp(foam, 0.0, 1.0) * uFoamOpacity);

          // 7. Seamless melt into the cinema panorama horizon so 3D waves & twilight sky unite invisibly!
          float horizonMelt = smoothstep(24.0, 62.0, radialDist);
          vec3 horizonSky = sampleSkyReflection(vec3(-V.x, 0.018, -V.z));
          color = mix(color, horizonSky, horizonMelt * 0.94);

          float edgeAlpha = smoothstep(70.0, 48.0, radialDist) * uBlend;
          gl_FragColor = vec4(color, edgeAlpha);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(144, 144, 180, 180);
    geo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(geo, oceanMat);
    this.oceanMesh.frustumCulled = false;
  }

  public setEnvironmentTexture(tex: THREE.Texture | null): void {
    this.oceanUniforms.uEnvMap.value = tex;
    this.oceanUniforms.uHasEnvMap.value = tex ? 1.0 : 0.0;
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
    this.oceanUniforms.uTime.value = elapsed;
    this.oceanUniforms.uBlend.value = blend;
    this.oceanUniforms.uAudioEnergy.value = audioEnergy;
    this.oceanUniforms.uWaveCount.value = qualityScale > 0.7 ? 18 : 12;
  }
}
