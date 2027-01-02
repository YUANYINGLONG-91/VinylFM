/**
 * Wet Asphalt Puddle Ripples & GPU-Instanced Rain Engine for VinylFM v8.1.1
 * Ported from `achrefelouafi/RainSystemThreeJS` (https://github.com/achrefelouafi/RainSystemThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted to TypeScript + Three.js 0.176.0 with cinema night-rain optics:
 * - Deep rain-slicked obsidian-charcoal 1K PBR Asphalt025C aggregate
 * - Exact Tokyo skyline reflection sync (`hemiSpan 2.35, vertSpan 1.05, horizonShift 0.145`)
 * - 5-tap vertical anisotropic wet-asphalt reflection streaking city lights downward
 * - Multi-scale organic FBM puddles with pure optical raindrop refraction ripples (zero chalky rings)
 * - Azimuth-tinted city-lit velocity-stretched GPU rain streaks with near-camera fade & HDR clamp (<= 0.84).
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
 * Rain-slicked obsidian-charcoal 1K PBR Asphalt with 5-tap vertical anisotropic city reflections,
 * organic multi-scale puddles, and pure optical raindrop refraction ripples.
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
      uTexScale: { value: 0.28 },
      uPuddleScale: { value: 0.13 },
      uPuddleSeed: { value: new THREE.Vector2(13.7, 4.2) },
      uPuddleCoverage: { value: 0.54 },
      uPuddleEdge: { value: 0.15 },
      uPuddleRoughness: { value: 0.032 },
      uWaterDarkness: { value: 0.62 },
      uRainRipple: { value: 0.026 },
      uRippleScale: { value: 1.60 },
      uRippleSpeed: { value: 1.18 },
      uRippleDensity: { value: 0.22 },
      uRippleFalloff: { value: 0.36 },
      uFogColor: { value: new THREE.Color('#0b1424') },
      uKeyDir: { value: new THREE.Vector3(-0.36, 0.36, -0.86).normalize() },
      uAccentDir: { value: new THREE.Vector3(0.28, 0.14, -0.95).normalize() },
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
          float broad = fbm(p) * 0.5 + 0.5;
          float fine  = fbm(worldXZ * 0.34 - uPuddleSeed * 0.7) * 0.5 + 0.5;
          float n = broad * 0.72 + fine * 0.28;
          float threshold = 1.0 - uPuddleCoverage;
          return smoothstep(threshold - uPuddleEdge, threshold + uPuddleEdge, n);
        }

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
              float band = exp(-pow((d - radius) * 6.8, 2.0));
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
          d.y = max(0.008, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 2.35;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev - 0.145) / 1.05, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 1.04;
          }
          return mix(uFogColor, vec3(0.08, 0.12, 0.22), smoothstep(0.0, 0.55, d.y));
        }

        // 5-tap vertical anisotropic wet-asphalt reflection streaks city neon downward
        vec3 sampleWetCityReflection(vec3 R, float puddleMask) {
          float spread = mix(0.18, 0.015, puddleMask);
          vec3 sum = vec3(0.0);
          float wSum = 0.0;
          for (int i = -2; i <= 2; i++) {
            float off = float(i) * 0.5;
            vec3 s = sampleSkyReflection(R + vec3(0.0, off * spread, 0.0));
            float lum = dot(s, vec3(0.299, 0.587, 0.114));
            float w = 1.0 + smoothstep(0.35, 0.85, lum) * 1.4;
            sum += s * w;
            wSum += w;
          }
          return sum / max(wSum, 0.001);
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

          float plinthDist = max(0.0, length(xz - vec2(0.0, 0.05)) - 4.55);
          float plinthRing = exp(-pow((plinthDist - 0.85) / 1.9, 2.0)) * 0.38;
          float puddleMask = clamp(max(puddleMaskAt(xz), plinthRing), 0.0, 1.0);

          // Rich dark obsidian-charcoal wet asphalt base for high-contrast Leica night reflections
          vec3 albedo = mix(baseAlb * 0.34, baseAlb * 0.34 * (1.0 - uWaterDarkness), puddleMask);

          // Pure optical raindrop ripples distorting the glowing skyline mirror
          float rippleFade = clamp(uPuddleEdge * 2.8, 0.02, 0.8);
          float deepWater = smoothstep(uRippleFalloff, min(uRippleFalloff + rippleFade, 1.0), puddleMask);
          float distFade = smoothstep(32.0, 7.0, camDist);
          vec3 rippleN = mix(vec3(0.0, 1.0, 0.0), puddleRippleNormal(xz), deepWater * distFade);
          vec3 dryN = normalize(vec3(aspN.x * 0.48, 1.0, aspN.y * 0.48));
          vec3 N = normalize(mix(dryN, rippleN, puddleMask));

          float rough = mix(clamp(aspRough * 0.68, 0.22, 0.88), uPuddleRoughness, puddleMask);

          // Subtle ambient + cool sapphire sky + warm Tokyo Tower grazing sheen on wet aggregate
          float ndlCool = max(dot(N, uKeyDir), 0.0);
          float ndlWarm = max(dot(N, uAccentDir), 0.0);
          vec3 lit = albedo * (vec3(0.14, 0.20, 0.32) + vec3(0.28, 0.42, 0.68) * ndlCool + vec3(0.46, 0.24, 0.14) * ndlWarm);

          vec3 Hk = normalize(uKeyDir + V);
          vec3 Ha = normalize(uAccentDir + V);
          float shininess = mix(120.0, 14.0, rough);
          float specK = pow(max(dot(N, Hk), 0.0), shininess) * (1.0 - rough * 0.72) * 0.38;
          float specA = pow(max(dot(N, Ha), 0.0), shininess * 0.75) * (1.0 - rough * 0.64) * (0.58 + uAudioEnergy * 0.14);
          lit += vec3(0.55, 0.74, 1.0) * specK + vec3(1.0, 0.56, 0.26) * specA;

          // Schlick Fresnel reflection with 5-tap vertical anisotropic neon streaking on damp asphalt
          float ndv = max(dot(N, V), 0.0);
          float f0 = mix(0.06, 0.28, puddleMask);
          float fres = f0 + (1.0 - f0) * pow(1.0 - ndv, 2.8);
          vec3 R = reflect(-V, N);
          vec3 skyRefl = sampleWetCityReflection(R, puddleMask) * (0.98 + uAudioEnergy * 0.08);
          float reflWeight = clamp(fres * mix(0.68, 1.0, puddleMask) + puddleMask * 0.22, 0.0, 0.94);
          vec3 col = mix(lit, skyRefl, reflWeight);

          // Tiny specular glint only at steep ripple crests (ZERO chalky white ring lines!)
          float rippleSlope = length(N.xz) * deepWater * distFade;
          col += vec3(0.86, 0.90, 1.0) * rippleSlope * 0.03;

          // Warm amber recessed under-rim glow kissing the wet basalt plinth shoreline
          col += vec3(1.0, 0.50, 0.20) * exp(-pow(plinthDist / 1.45, 2.0)) * 0.28;

          // Grounding AO right under the circular sanctuary plinth base
          float plinthAo = smoothstep(4.1, 5.6, length(xz - vec2(0.0, 0.05)));
          col *= mix(0.45, 1.0, plinthAo);

          // Seamless horizon melt into the crisp Tokyo Tower night skyline
          float horizonMelt = smoothstep(24.0, 58.0, radialDist);
          vec3 horizonSky = sampleSkyReflection(vec3(-V.x, 0.01, -V.z));
          col = mix(col, mix(uFogColor, horizonSky, 0.85), horizonMelt * 0.96);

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
 * `RainSystemThreeJS/src/rain.js` with near-camera fade and warm/cool city-light tinting.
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
      uLength: { value: 1.12 },
      uWidth: { value: 0.011 },
      uOpacity: { value: 0.38 },
      uCoolColor: { value: new THREE.Color('#9ec4eb') },
      uWarmColor: { value: new THREE.Color('#ffd2a4') },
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
        varying float vWarmMix;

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

          // Subtle city-lit azimuth tinting: Tokyo Tower amber on right, sapphire skyline on left
          vWarmMix = smoothstep(-2.0, 10.0, pos.x) * 0.68;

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
        uniform vec3  uCoolColor;
        uniform vec3  uWarmColor;

        varying vec2  vUv;
        varying float vRand;
        varying float vFade;
        varying float vWarmMix;

        void main() {
          if (uBlend <= 0.002 || vFade <= 0.002) discard;

          float across = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
          float along  = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          float alpha = across * along * uOpacity * (0.6 + 0.4 * vRand) * vFade * uBlend;
          if (alpha < 0.004) discard;

          vec3 col = mix(uCoolColor, uWarmColor, vWarmMix);
          gl_FragColor = vec4(min(col, vec3(0.84)), alpha);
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
