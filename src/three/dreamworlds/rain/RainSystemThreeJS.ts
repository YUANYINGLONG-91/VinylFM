/**
 * Wet Asphalt Puddle Ripples & GPU-Instanced Rain Engine for VinylFM v8.1
 * Ported from `achrefelouafi/RainSystemThreeJS` (https://github.com/achrefelouafi/RainSystemThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted to TypeScript + Three.js 0.176.0 with MIT 1K Asphalt025C PBR maps,
 * direct 360° Tokyo skyline panorama Fresnel puddle reflections, concentric multi-cycle
 * raindrop ripples, HDR-safe output clamp (<= 0.84), and near-camera streak fade.
 */
import * as THREE from 'three';
import { resolveDreamworldAssetUrl } from '../CinematicBokehDome';

const RAIN_NOISE_GLSL = /* glsl */ `
  vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                       -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x  = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      value += amp * snoise(p);
      p *= 2.0;
      amp *= 0.5;
    }
    return value;
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 345.45));
    p += dot(p, p + 34.345);
    return fract(p.x * p.y);
  }
`;

function loadAsphaltMap(
  loader: THREE.TextureLoader,
  fileName: string,
  onDone: () => void,
  onErr: () => void
): THREE.Texture {
  const url = resolveDreamworldAssetUrl(`pbr/${fileName}`);
  const tex = loader.load(url, onDone, undefined, onErr);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Rain-slicked 1K PBR Asphalt Ground with FBM Puddles, Multi-Cycle Concentric Ripples,
 * and direct Schlick Fresnel reflections of the Tokyo Tower rain panorama.
 */
export class TokyoWetAsphaltGround {
  public readonly mesh: THREE.Mesh;
  public isLoaded = false;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private pendingTextures = 3;
  private disposed = false;

  constructor() {
    const loader = new THREE.TextureLoader();
    const markLoaded = () => {
      if (this.disposed) return;
      this.pendingTextures -= 1;
      if (this.pendingTextures <= 0) {
        this.isLoaded = true;
      }
    };

    const colorMap = loadAsphaltMap(loader, 'Asphalt025C_1K-JPG_Color.jpg', markLoaded, markLoaded);
    const normalMap = loadAsphaltMap(loader, 'Asphalt025C_1K-JPG_NormalGL.jpg', markLoaded, markLoaded);
    const roughMap = loadAsphaltMap(loader, 'Asphalt025C_1K-JPG_Roughness.jpg', markLoaded, markLoaded);

    this.uniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uAudioEnergy: { value: 0 },
      uWind: { value: new THREE.Vector3(2.2, 0, 0.7) },
      uEnvMap: { value: null },
      uHasEnvMap: { value: 0 },
      uColorMap: { value: colorMap },
      uNormalMap: { value: normalMap },
      uRoughMap: { value: roughMap },
      uTexScale: { value: 0.22 },
      // Puddle & ripple parameters from RainSystemThreeJS/src/main.js
      uPuddleScale: { value: 0.14 },
      uPuddleSeed: { value: new THREE.Vector2(13.7, 4.2) },
      uPuddleCoverage: { value: 0.56 },
      uPuddleEdge: { value: 0.14 },
      uPuddleRoughness: { value: 0.04 },
      uWaterDarkness: { value: 0.56 },
      uRainRipple: { value: 0.022 },
      uRippleScale: { value: 1.55 },
      uRippleSpeed: { value: 1.15 },
      uRippleDensity: { value: 0.18 },
      uRippleFalloff: { value: 0.38 },
      uFogColor: { value: new THREE.Color('#0c172a') },
      uKeyDir: { value: new THREE.Vector3(0.32, 0.36, -0.88).normalize() },
      uAccentDir: { value: new THREE.Vector3(0.18, 0.12, -0.97).normalize() },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        precision highp float;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        ${RAIN_NOISE_GLSL}

        uniform float uTime;
        uniform float uBlend;
        uniform float uAudioEnergy;
        uniform vec3  uWind;
        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;
        uniform sampler2D uColorMap;
        uniform sampler2D uNormalMap;
        uniform sampler2D uRoughMap;
        uniform float uTexScale;
        uniform float uPuddleScale;
        uniform vec2  uPuddleSeed;
        uniform float uPuddleCoverage;
        uniform float uPuddleEdge;
        uniform float uPuddleRoughness;
        uniform float uWaterDarkness;
        uniform float uRainRipple;
        uniform float uRippleScale;
        uniform float uRippleSpeed;
        uniform float uRippleDensity;
        uniform float uRippleFalloff;
        uniform vec3  uFogColor;
        uniform vec3  uKeyDir;
        uniform vec3  uAccentDir;

        varying vec3 vWorldPos;

        float puddleMaskAt(vec2 worldXZ) {
          vec2 p = worldXZ * uPuddleScale + uPuddleSeed;
          float n = fbm(p) * 0.5 + 0.5;
          float threshold = 1.0 - uPuddleCoverage;
          return smoothstep(threshold - uPuddleEdge, threshold + uPuddleEdge, n);
        }

        // Exact concentric multi-cycle rippleField from RainSystemThreeJS/src/main.js
        float rippleField(vec2 uv) {
          vec2 g = floor(uv);
          vec2 f = fract(uv);
          float h = 0.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 o = vec2(float(x), float(y));
              vec2 id = g + o;
              float r = hash21(id);
              float life = uTime * uRippleSpeed + r;
              float cycle = floor(life);
              float t = fract(life);
              float roll = hash21(id + cycle * 1.7 + 0.31);
              float spawn = step(1.0 - uRippleDensity, roll);
              vec2 c = o + vec2(
                hash21(id + cycle * 2.3 + 0.11),
                hash21(id + cycle * 3.7 + 0.83)
              );
              float d = length(f - c);
              float radius = t * 0.65;
              float band = exp(-pow((d - radius) * 6.5, 2.0));
              float env = sin(t * 3.14159);
              h += sin((d - radius) * 32.0) * band * env * spawn;
            }
          }
          return h;
        }

        vec3 puddleRippleNormal(vec2 worldXZ) {
          vec2 drift = uWind.xz * uTime * 0.04;
          vec2 uv = worldXZ * uRippleScale + drift;
          float e = 0.05;
          float h0 = rippleField(uv);
          float hx = rippleField(uv + vec2(e, 0.0));
          float hz = rippleField(uv + vec2(0.0, e));
          vec2 grad = vec2(hx - h0, hz - h0) / e;
          return normalize(vec3(-grad.x * uRainRipple, 1.0, -grad.y * uRainRipple));
        }

        vec3 sampleSkyReflection(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.01, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 4.5;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev - 0.085) / 1.55, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.94;
          }
          return mix(uFogColor, vec3(0.09, 0.14, 0.25), smoothstep(0.0, 0.55, d.y));
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          float camDist = length(cameraPosition - vWorldPos);
          vec3 V = normalize(cameraPosition - vWorldPos);

          vec2 uv = xz * uTexScale;
          vec3 baseAlb = pow(texture2D(uColorMap, uv).rgb, vec3(2.2));
          vec3 aspN = texture2D(uNormalMap, uv).xyz * 2.0 - 1.0;
          float aspRough = texture2D(uRoughMap, uv).g;

          // Keep a clean wet mirror zone sweeping visually near the circular plinth too
          float plinthRing = exp(-pow((length(xz - vec2(0.0, 0.05)) - 5.4) / 1.9, 2.0)) * 0.35;
          float puddleMask = clamp(max(puddleMaskAt(xz), plinthRing), 0.0, 1.0);

          // Darken wet asphalt albedo inside puddles
          vec3 albedo = mix(baseAlb * 0.62, baseAlb * 0.62 * (1.0 - uWaterDarkness), puddleMask);

          // Damped ripples near shallow shoreline, full concentric rings in deeper puddles
          float rippleFade = clamp(uPuddleEdge * 3.0, 0.02, 0.8);
          float deepWater = smoothstep(uRippleFalloff, min(uRippleFalloff + rippleFade, 1.0), puddleMask);
          float distFade = smoothstep(32.0, 8.0, camDist);
          vec3 rippleN = mix(vec3(0.0, 1.0, 0.0), puddleRippleNormal(xz), deepWater * distFade);
          vec3 dryN = normalize(vec3(aspN.x * 0.42, 1.0, aspN.y * 0.42));
          vec3 N = normalize(mix(dryN, rippleN, puddleMask));

          float rough = mix(clamp(aspRough * 0.72, 0.25, 0.92), uPuddleRoughness, puddleMask);

          // Ambient + cool midnight key + warm Tokyo Tower rim sheen on damp aggregate
          float ndlCool = max(dot(N, uKeyDir), 0.0);
          float ndlWarm = max(dot(N, uAccentDir), 0.0);
          vec3 lit = albedo * (vec3(0.16, 0.22, 0.34) + vec3(0.32, 0.46, 0.72) * ndlCool + vec3(0.46, 0.24, 0.14) * ndlWarm);

          // Specular highlights across damp asphalt grain
          vec3 Hk = normalize(uKeyDir + V);
          vec3 Ha = normalize(uAccentDir + V);
          float shininess = mix(110.0, 12.0, rough);
          float specK = pow(max(dot(N, Hk), 0.0), shininess) * (1.0 - rough * 0.72) * 0.36;
          float specA = pow(max(dot(N, Ha), 0.0), shininess * 0.8) * (1.0 - rough * 0.68) * (0.48 + uAudioEnergy * 0.12);
          lit += vec3(0.55, 0.74, 1.0) * specK + vec3(1.0, 0.54, 0.26) * specA;

          // Schlick Fresnel reflection of the exact Tokyo Tower rainy night skyline panorama!
          float ndv = max(dot(N, V), 0.0);
          float f0 = mix(0.05, 0.22, puddleMask);
          float fres = f0 + (1.0 - f0) * pow(1.0 - ndv, 3.2);
          vec3 R = reflect(-V, N);
          vec3 skyRefl = sampleSkyReflection(R) * (0.94 + uAudioEnergy * 0.06);
          float reflWeight = clamp(fres * mix(0.52, 1.0, puddleMask) + puddleMask * 0.16, 0.0, 0.92);
          vec3 col = mix(lit, skyRefl, reflWeight);

          // Delicate physical water-ring highlight (primary read comes from distorting the skyline reflection!)
          float rippleSlope = length(N.xz) * deepWater * distFade;
          col += vec3(0.68, 0.78, 0.94) * rippleSlope * 0.10;

          // Grounding AO hugging the circular sanctuary plinth base
          float plinthAo = smoothstep(4.2, 6.2, length(xz - vec2(0.0, 0.05)));
          col *= mix(0.45, 1.0, plinthAo);

          // Seamless horizon melt into rainy Tokyo mist skyline
          float horizonMelt = smoothstep(22.0, 56.0, radialDist);
          vec3 horizonSky = sampleSkyReflection(vec3(-V.x, 0.014, -V.z));
          col = mix(col, mix(uFogColor, horizonSky, 0.78), horizonMelt * 0.96);

          float edgeAlpha = smoothstep(70.0, 48.0, radialDist) * uBlend;
          gl_FragColor = vec4(min(col, vec3(0.84)), edgeAlpha);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(144, 144, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.position.y = -0.04;
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }

  public setEnvironmentTexture(tex: THREE.Texture | null): void {
    this.uniforms.uEnvMap.value = tex;
    this.uniforms.uHasEnvMap.value = tex ? 1.0 : 0.0;
  }

  public update(elapsed: number, blend: number, audioEnergy: number): void {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uBlend.value = blend;
    this.uniforms.uAudioEnergy.value = audioEnergy;
  }

  public dispose(): void {
    this.disposed = true;
  }
}

/**
 * Velocity-stretched infinite camera-wrapped GPU rain streaks ported from
 * `RainSystemThreeJS/src/rain.js` with near-camera distance fade.
 */
export class RainSystemStreaks {
  public readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly maxCount: number;

  constructor(maxCount = 5200) {
    this.maxCount = maxCount;
    const geometry = new THREE.InstancedBufferGeometry();

    const positions = new Float32Array([
      -0.5, -0.5, 0,
      0.5, -0.5, 0,
      0.5, 0.5, 0,
      -0.5, 0.5, 0,
    ]);
    const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);

    let seed = 20273;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const aSeed = new Float32Array(maxCount * 3);
    const aRand = new Float32Array(maxCount);
    for (let i = 0; i < maxCount; i++) {
      aSeed[i * 3 + 0] = rnd();
      aSeed[i * 3 + 1] = rnd();
      aSeed[i * 3 + 2] = rnd();
      aRand[i] = rnd();
    }
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 3));
    geometry.setAttribute('aRand', new THREE.InstancedBufferAttribute(aRand, 1));
    geometry.instanceCount = 4200;

    this.uniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uWind: { value: new THREE.Vector3(2.2, 0, 0.7) },
      uVolume: { value: new THREE.Vector3(44, 30, 44) },
      uSpeed: { value: 19.0 },
      uLength: { value: 1.05 },
      uWidth: { value: 0.011 },
      uOpacity: { value: 0.36 },
      uColor: { value: new THREE.Color('#a8c0dc') },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3  uWind;
        uniform vec3  uVolume;
        uniform float uSpeed;
        uniform float uLength;
        uniform float uWidth;

        attribute vec3  aSeed;
        attribute float aRand;

        varying vec2  vUv;
        varying float vRand;
        varying float vFade;

        void main() {
          vUv = uv;
          vRand = aRand;

          vec3 vol = uVolume;
          vec3 origin = cameraPosition - vec3(vol.x * 0.5, vol.y * 0.80, vol.z * 0.5);

          float speed = uSpeed * (0.75 + 0.5 * aRand);
          vec3 base = aSeed * vol;
          vec3 disp = vec3(uWind.x, -speed, uWind.z) * uTime;

          vec3 pos = mod(base + disp - origin, vol) + origin;

          // Mandatory near-camera fade prevents giant white streaks across the lens
          float camDist = length(pos - cameraPosition);
          float nearFade = smoothstep(4.2, 9.5, camDist);
          float farFade = smoothstep(32.0, 16.0, camDist);
          float groundFade = smoothstep(0.02, 0.65, pos.y);
          vFade = nearFade * farFade * groundFade;

          vec3 vel = normalize(vec3(uWind.x, -speed, uWind.z));
          vec3 toCam = normalize(cameraPosition - pos);
          vec3 side = normalize(cross(vel, toCam));

          float len = uLength * (0.7 + 0.6 * aRand);
          vec3 world = pos + side * (position.x * uWidth) + vel * (position.y * len);

          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uOpacity;
        uniform float uBlend;
        uniform vec3  uColor;

        varying vec2  vUv;
        varying float vRand;
        varying float vFade;

        void main() {
          if (uBlend <= 0.002 || vFade <= 0.002) discard;

          float across = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
          float along  = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          float alpha = across * along * uOpacity * (0.6 + 0.4 * vRand) * vFade * uBlend;
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(min(uColor, vec3(0.82)), alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  public update(elapsed: number, blend: number, qualityScale: number): void {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uBlend.value = blend;
    const geo = this.mesh.geometry as THREE.InstancedBufferGeometry;
    geo.instanceCount = Math.min(this.maxCount, qualityScale > 0.7 ? 4200 : 2400);
  }
}
