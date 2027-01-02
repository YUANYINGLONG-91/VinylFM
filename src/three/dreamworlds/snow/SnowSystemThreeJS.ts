/**
 * Procedural Frozen Lake & GPU-Instanced Snowfall Engine for VinylFM v8.1
 * Ported from `achrefelouafi/SnowSystemThreeJS` (https://github.com/achrefelouafi/SnowSystemThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted to TypeScript + Three.js 0.176.0 with direct 360° panorama sky Fresnel reflections,
 * parallax-layered trapped bubbles, shoreline frost rime around the minimalist plinth,
 * HDR-safe output clamping (<= 0.84), and near-camera snowflake fade.
 */
import * as THREE from 'three';

export const SNOW_NOISE_GLSL = /* glsl */ `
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

export const LAKE_FIELD_GLSL = /* glsl */ `
  uniform vec2  uLakeCenter;
  uniform float uLakeRadius;
  uniform float uLakeEdge;
  uniform float uLakeShapeAmp;
  uniform float uLakeShapeFreq;
  uniform float uLakeSeed;
  uniform float uLakeDepth;

  float lakeRadiusAt(float ang) {
    float w  = 1.00 * sin(ang * uLakeShapeFreq + uLakeSeed);
    w       += 0.50 * sin(ang * (uLakeShapeFreq * 2.0 + 1.0) - uLakeSeed * 1.3);
    w       += 0.25 * sin(ang * (uLakeShapeFreq * 3.0 + 2.0) + uLakeSeed * 2.1);
    w /= 1.75;
    return uLakeRadius * (1.0 + uLakeShapeAmp * w);
  }

  float lakeInsideAt(vec2 worldXZ) {
    vec2  d = worldXZ - uLakeCenter;
    float r = length(d);
    float R = lakeRadiusAt(atan(d.y, d.x));
    float edge = R * uLakeEdge + 0.001;
    return 1.0 - smoothstep(R - edge, R + edge, r);
  }

  float lakeDepth01(vec2 worldXZ) {
    return smoothstep(0.0, 0.82, lakeInsideAt(worldXZ));
  }
`;

export interface NordicLakeSharedUniforms {
  uTime: THREE.IUniform<number>;
  uBlend: THREE.IUniform<number>;
  uAudioEnergy: THREE.IUniform<number>;
  uEnvMap: THREE.IUniform<THREE.Texture | null>;
  uHasEnvMap: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uLakeCenter: THREE.IUniform<THREE.Vector2>;
  uLakeRadius: THREE.IUniform<number>;
  uLakeEdge: THREE.IUniform<number>;
  uLakeShapeAmp: THREE.IUniform<number>;
  uLakeShapeFreq: THREE.IUniform<number>;
  uLakeSeed: THREE.IUniform<number>;
  uLakeDepth: THREE.IUniform<number>;
}

/**
 * Combines the carved snowbank terrain / lakebed and the translucent cracked frozen lake
 * ice sheet from `SnowSystemThreeJS`, aligned on the exact same harmonic lake field.
 */
export class NordicFrozenLakeSystem {
  public readonly group = new THREE.Group();
  public readonly bedMesh: THREE.Mesh;
  public readonly iceMesh: THREE.Mesh;
  private readonly shared: NordicLakeSharedUniforms;

  constructor() {
    this.group.name = 'nordic-frozen-lake-system';

    const sunDir = new THREE.Vector3(-0.18, 0.34, -0.92).normalize();
    this.shared = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uAudioEnergy: { value: 0 },
      uEnvMap: { value: null },
      uHasEnvMap: { value: 0 },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color('#74f4d2') },
      uFogColor: { value: new THREE.Color('#0a1c2e') },
      uLakeCenter: { value: new THREE.Vector2(0.0, -2.0) },
      uLakeRadius: { value: 28.0 },
      uLakeEdge: { value: 0.28 },
      uLakeShapeAmp: { value: 0.14 },
      uLakeShapeFreq: { value: 3.0 },
      uLakeSeed: { value: 0.85 },
      uLakeDepth: { value: 0.65 },
    };

    const bedUniforms = {
      ...this.shared,
      uSnowScale: { value: 0.08 },
      uSnowSeed: { value: new THREE.Vector2(8.3, 2.1) },
      uSnowDepth: { value: 1.05 },
      uSnowBumpScale: { value: 0.26 },
      uSnowBumpStrength: { value: 0.65 },
      uSnowColor: { value: new THREE.Color('#c6daee') },
      uLakeBedColor: { value: new THREE.Color('#061828') },
      uSparkle: { value: 0.28 },
      uSparkleScale: { value: 42.0 },
    };

    const bedMat = new THREE.ShaderMaterial({
      uniforms: bedUniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        precision highp float;
        ${SNOW_NOISE_GLSL}
        ${LAKE_FIELD_GLSL}

        uniform float uSnowScale;
        uniform vec2  uSnowSeed;
        uniform float uSnowDepth;
        uniform float uSnowBumpScale;
        uniform float uSnowBumpStrength;

        varying vec3 vWorldPos;

        float snowHeightAt(vec2 worldXZ) {
          vec2 p = worldXZ * uSnowScale + uSnowSeed;
          float n = fbm(p) * 0.5 + 0.5;
          float drift = fbm(worldXZ * uSnowBumpScale) * 0.5 + 0.5;
          float h = smoothstep(0.18, 0.85, n) * (1.0 - 0.4 * uSnowBumpStrength + 0.4 * uSnowBumpStrength * drift);
          float radial = length(worldXZ);
          float outerTaper = smoothstep(68.0, 44.0, radial);
          return uSnowDepth * h * outerTaper;
        }

        float groundHeightAt(vec2 worldXZ) {
          float inside = lakeInsideAt(worldXZ);
          float snow = snowHeightAt(worldXZ) * (1.0 - inside);
          float basin = uLakeDepth * lakeDepth01(worldXZ);
          float plinthDist = length(worldXZ - vec2(0.0, 0.05));
          float plinthClear = smoothstep(4.5, 6.2, plinthDist);
          float outerTaper = smoothstep(68.0, 46.0, length(worldXZ));
          float rawH = (snow - basin) * outerTaper;
          // Keep basin below plinth submerged so credenza plinth rests seamlessly in ice
          return mix(-0.34, rawH, plinthClear);
        }

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          wp.y = groundHeightAt(wp.xz) - 0.06;
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        ${SNOW_NOISE_GLSL}
        ${LAKE_FIELD_GLSL}

        uniform float uTime;
        uniform float uBlend;
        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uFogColor;
        uniform float uSnowScale;
        uniform vec2  uSnowSeed;
        uniform float uSnowDepth;
        uniform float uSnowBumpScale;
        uniform float uSnowBumpStrength;
        uniform vec3  uSnowColor;
        uniform vec3  uLakeBedColor;
        uniform float uSparkle;
        uniform float uSparkleScale;

        varying vec3 vWorldPos;

        float snowHeightAt(vec2 worldXZ) {
          vec2 p = worldXZ * uSnowScale + uSnowSeed;
          float n = fbm(p) * 0.5 + 0.5;
          float drift = fbm(worldXZ * uSnowBumpScale) * 0.5 + 0.5;
          float h = smoothstep(0.18, 0.85, n) * (1.0 - 0.4 * uSnowBumpStrength + 0.4 * uSnowBumpStrength * drift);
          float outerTaper = smoothstep(68.0, 44.0, length(worldXZ));
          return uSnowDepth * h * outerTaper;
        }

        float groundHeightAt(vec2 worldXZ) {
          float inside = lakeInsideAt(worldXZ);
          float snow = snowHeightAt(worldXZ) * (1.0 - inside);
          float basin = uLakeDepth * lakeDepth01(worldXZ);
          float outerTaper = smoothstep(68.0, 46.0, length(worldXZ));
          return (snow - basin) * outerTaper;
        }

        vec3 groundSurfaceNormal(vec2 worldXZ) {
          float e = 0.25;
          float h0 = groundHeightAt(worldXZ);
          float hx = groundHeightAt(worldXZ + vec2(e, 0.0));
          float hz = groundHeightAt(worldXZ + vec2(0.0, e));
          vec2 grad = vec2(hx - h0, hz - h0) / e;
          return normalize(vec3(-grad.x, 1.0, -grad.y));
        }

        vec3 sampleHorizonSky(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.008, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 4.5;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev + 0.025) / 1.55, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.90;
          }
          return uFogColor;
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          float lakeIn = lakeInsideAt(xz);
          float depth01 = lakeDepth01(xz);

          vec3 N = groundSurfaceNormal(xz);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Snow drift bank shading with moonlit aurora fill + ice-crystal twinkle
          float snowShade = 0.72 + 0.28 * (fbm(xz * uSnowBumpScale * 1.8) * 0.5 + 0.5);
          float ndl = max(dot(N, L), 0.0);
          float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 snowAlbedo = uSnowColor * snowShade;
          snowAlbedo *= (0.14 + 0.34 * ndl);
          snowAlbedo += uSunColor * (0.08 * ndl + 0.14 * rim);

          float sp = hash21(floor(xz * uSparkleScale));
          float twinkle = 0.45 + 0.55 * sin(uTime * 2.4 + sp * 34.0);
          float sparkle = step(0.986, sp) * twinkle * uSparkle * (1.0 - lakeIn) * smoothstep(38.0, 8.0, radialDist);
          snowAlbedo += vec3(0.75, 0.96, 1.0) * sparkle * 0.55;

          // Subtle submerged glacial bed texture visible beneath translucent shallow ice
          float bedTex = 0.78 + 0.22 * fbm(xz * 0.38 + 4.1);
          vec3 bedCol = uLakeBedColor * bedTex * (1.0 - 0.52 * depth01);
          bedCol += vec3(0.02, 0.12, 0.18) * (1.0 - depth01);

          vec3 col = mix(snowAlbedo, bedCol, lakeIn);

          // Seamless radial melt into aurora fjord horizon panorama
          float fogAmt = smoothstep(26.0, 62.0, radialDist);
          vec3 horizonSky = sampleHorizonSky(vec3(-V.x, 0.015, -V.z));
          col = mix(col, mix(uFogColor, horizonSky, 0.72), fogAmt * 0.96);

          float edgeAlpha = smoothstep(70.0, 50.0, radialDist) * uBlend;
          gl_FragColor = vec4(min(col, vec3(0.82)), edgeAlpha);
        }
      `,
    });

    const bedGeo = new THREE.PlaneGeometry(144, 144, 160, 160);
    bedGeo.rotateX(-Math.PI / 2);
    this.bedMesh = new THREE.Mesh(bedGeo, bedMat);
    this.bedMesh.renderOrder = -2;
    this.bedMesh.frustumCulled = false;
    this.group.add(this.bedMesh);

    const iceUniforms = {
      ...this.shared,
      uIceOpacity: { value: 0.92 },
      uShallowColor: { value: new THREE.Color('#38728a') },
      uDeepColor: { value: new THREE.Color('#071e30') },
      uReflectColor: { value: new THREE.Color('#5ec4ba') },
      uReflectStrength: { value: 0.86 },
      uFresnelPower: { value: 2.6 },
      uSurfaceRipple: { value: 0.13 },
      uRippleScale: { value: 0.48 },
      uCrackAmount: { value: 0.30 },
      uCrackScale: { value: 0.28 },
      uFrost: { value: 0.58 },
      uFrostWidth: { value: 0.62 },
      uBubbleAmount: { value: 0.34 },
      uBubbleScale: { value: 18.0 },
      uGlint: { value: 0.65 },
      uPlinthRadius: { value: 4.55 },
    };

    const iceMat = new THREE.ShaderMaterial({
      uniforms: iceUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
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
        ${SNOW_NOISE_GLSL}
        ${LAKE_FIELD_GLSL}

        uniform float uTime;
        uniform float uBlend;
        uniform float uAudioEnergy;
        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uFogColor;

        uniform float uIceOpacity;
        uniform vec3  uShallowColor;
        uniform vec3  uDeepColor;
        uniform vec3  uReflectColor;
        uniform float uReflectStrength;
        uniform float uFresnelPower;
        uniform float uSurfaceRipple;
        uniform float uRippleScale;
        uniform float uCrackAmount;
        uniform float uCrackScale;
        uniform float uFrost;
        uniform float uFrostWidth;
        uniform float uBubbleAmount;
        uniform float uBubbleScale;
        uniform float uGlint;
        uniform float uPlinthRadius;

        varying vec3 vWorldPos;

        vec3 sampleSkyReflection(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.01, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 4.5;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev + 0.025) / 1.55, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.94;
          }
          return mix(uFogColor, uReflectColor * 0.45, smoothstep(0.0, 0.55, d.y));
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          float inside = lakeInsideAt(xz);
          if (inside <= 0.002) discard;
          float depth01 = lakeDepth01(xz);

          // Ice surface normal: flat 'up' nudged by fine frozen fbm micro-unevenness
          float e = 0.14;
          float h0 = fbm(xz * uRippleScale);
          float hx = fbm(xz * uRippleScale + vec2(e, 0.0));
          float hz = fbm(xz * uRippleScale + vec2(0.0, e));
          vec2 g = vec2(hx - h0, hz - h0) / e;
          vec3 N = normalize(vec3(-g.x * uSurfaceRipple, 1.0, -g.y * uSurfaceRipple));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float viewFade = smoothstep(38.0, 7.0, radialDist);

          // 1. Depth-graded translucent ice body (icy glacial teal shallows -> deep midnight fjord)
          vec3 baseCol = mix(uShallowColor, uDeepColor, depth01) * 0.85;

          // 2. Branching air-filled pressure cracks (primary + finer secondary fissure network)
          float cr1 = abs(fbm(xz * uCrackScale + vec2(11.0, 3.7)));
          float cr2 = abs(fbm(xz * uCrackScale * 2.35 + vec2(-5.2, 17.4)));
          float cracks = (1.0 - smoothstep(0.0, 0.036, cr1)) * uCrackAmount;
          cracks += (1.0 - smoothstep(0.0, 0.024, cr2)) * uCrackAmount * 0.46;
          cracks *= viewFade;
          baseCol += vec3(0.56, 0.86, 0.96) * cracks * 0.62;

          // 3. Parallax-layered frozen air bubbles trapped beneath the surface!
          vec2 bCell1 = floor(xz * uBubbleScale);
          vec2 bLocal1 = fract(xz * uBubbleScale) - 0.5;
          float bh1 = hash21(bCell1);
          float bDot1 = smoothstep(0.28, 0.06, length(bLocal1));
          float bubbles1 = step(0.915, bh1) * bDot1;

          // Deeper layer shifts along -V.xz for genuine optical ice thickness parallax on orbit
          vec2 deepXz = xz - V.xz * 0.22;
          vec2 bCell2 = floor(deepXz * (uBubbleScale * 0.72) + 23.7);
          vec2 bLocal2 = fract(deepXz * (uBubbleScale * 0.72) + 23.7) - 0.5;
          float bh2 = hash21(bCell2);
          float bDot2 = smoothstep(0.32, 0.08, length(bLocal2));
          float bubbles2 = step(0.93, bh2) * bDot2 * 0.62;

          float bubbles = (bubbles1 + bubbles2) * uBubbleAmount * (0.35 + 0.65 * depth01) * smoothstep(24.0, 5.0, radialDist);
          baseCol += vec3(0.70, 0.90, 0.98) * bubbles * 0.68;

          // 4. Shoreline frost rime hugging outer lake bank AND circular sanctuary plinth shoreline
          float outerFrost = (1.0 - smoothstep(0.0, uFrostWidth, depth01)) * uFrost;
          float plinthDist = max(0.0, length(xz - vec2(0.0, 0.05)) - uPlinthRadius);
          float plinthRime = exp(-pow(plinthDist / 0.88, 2.0)) * (0.62 + 0.38 * (fbm(xz * 1.45) * 0.5 + 0.5));
          float frostNoise = 0.68 + 0.32 * fbm(xz * 1.2 + 5.1);
          float frost = clamp(max(outerFrost * frostNoise, plinthRime * 0.72), 0.0, 1.0);
          baseCol = mix(baseCol, vec3(0.46, 0.64, 0.76), frost * 0.76);

          // 5. Direct Schlick Fresnel reflection of the exact Aurora Borealis & snowy fjord panorama!
          float fres = pow(1.0 - max(dot(N, V), 0.0), uFresnelPower);
          vec3 refl = reflect(-V, N);
          vec3 skyRefl = sampleSkyReflection(refl) * (0.94 + uAudioEnergy * 0.08);
          vec3 col = mix(baseCol, skyRefl, clamp(fres * uReflectStrength + 0.14, 0.0, 0.90));

          // 6. Cool aurora-moonlight specular glint across frozen micro-ripples
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 120.0);
          col += uSunColor * spec * uGlint * 0.65;

          // Smooth melt into distant horizon fog so ice edge disappears seamlessly
          float horizonMelt = smoothstep(22.0, 38.0, radialDist);
          col = mix(col, mix(uFogColor, sampleSkyReflection(vec3(-V.x, 0.015, -V.z)), 0.7), horizonMelt * 0.85);

          float edgeFeather = smoothstep(0.0, 0.08, inside);
          float alpha = uIceOpacity * mix(0.48, 0.90, depth01);
          alpha = max(alpha, fres * uReflectStrength);
          alpha = clamp(alpha + frost * 0.42 + cracks * 0.38, 0.0, 0.96) * edgeFeather;
          alpha *= smoothstep(38.8, 30.0, radialDist) * uBlend;

          gl_FragColor = vec4(min(col, vec3(0.84)), alpha);
        }
      `,
    });

    const iceGeo = new THREE.CircleGeometry(39, 128);
    iceGeo.rotateX(-Math.PI / 2);
    this.iceMesh = new THREE.Mesh(iceGeo, iceMat);
    this.iceMesh.position.y = -0.05;
    this.iceMesh.renderOrder = -1;
    this.iceMesh.frustumCulled = false;
    this.group.add(this.iceMesh);
  }

  public setEnvironmentTexture(tex: THREE.Texture | null): void {
    this.shared.uEnvMap.value = tex;
    this.shared.uHasEnvMap.value = tex ? 1.0 : 0.0;
  }

  public update(elapsed: number, blend: number, audioEnergy: number): void {
    this.shared.uTime.value = elapsed;
    this.shared.uBlend.value = blend;
    this.shared.uAudioEnergy.value = audioEnergy;
  }
}

/**
 * Infinite camera-wrapped GPU-instanced snowfall with figure-8 flutter and
 * near-camera distance fade so snowflakes never streak across the lens.
 */
export class SnowSystemParticles {
  public readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly maxCount: number;

  constructor(maxCount = 4200) {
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

    // Deterministic seeded spawn points
    let seed = 7919;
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
    geometry.instanceCount = 3200;

    this.uniforms = {
      uTime: { value: 0 },
      uBlend: { value: 0 },
      uWind: { value: new THREE.Vector3(0.55, 0, 0.22) },
      uVolume: { value: new THREE.Vector3(44, 24, 44) },
      uSpeed: { value: 1.65 },
      uSize: { value: 0.068 },
      uSway: { value: 0.52 },
      uOpacity: { value: 0.78 },
      uColor: { value: new THREE.Color('#d8eeff') },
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
        uniform float uSize;
        uniform float uSway;

        attribute vec3  aSeed;
        attribute float aRand;

        varying vec2  vUv;
        varying float vRand;
        varying float vFade;

        void main() {
          vUv = uv;
          vRand = aRand;

          vec3 vol = uVolume;
          vec3 origin = cameraPosition - vec3(vol.x * 0.5, vol.y * 0.42, vol.z * 0.5);

          float speed = uSpeed * (0.6 + 0.7 * aRand);
          vec3 base = aSeed * vol;

          float phase = aRand * 6.2831853;
          float t = uTime;
          // Exact figure-8 flutter from SnowSystemThreeJS/src/snow.js
          vec3 sway = vec3(
            sin(t * 0.7 + phase) + 0.35 * sin(t * 1.6 + phase * 1.7),
            0.0,
            cos(t * 0.6 + phase) + 0.35 * cos(t * 1.3 + phase * 1.3)
          ) * uSway * (0.4 + 0.6 * aRand);

          vec3 disp = vec3(uWind.x, -speed, uWind.z) * t + sway;
          vec3 pos = mod(base + disp - origin, vol) + origin;

          float camDist = length(pos - cameraPosition);
          float nearFade = smoothstep(4.2, 9.5, camDist);
          float farFade = smoothstep(32.0, 16.0, camDist);
          float groundFade = smoothstep(0.02, 0.75, pos.y);
          vFade = nearFade * farFade * groundFade;

          float size = uSize * (0.5 + 1.0 * aRand);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 world = pos + right * (position.x * size) + up * (position.y * size);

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

          float d = length(vUv - 0.5) * 2.0;
          float disc = smoothstep(1.0, 0.12, d);
          float core = smoothstep(0.58, 0.0, d) * 0.42;
          float alpha = min((disc + core) * uOpacity * (0.55 + 0.45 * vRand) * vFade * uBlend, 0.88);
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(min(uColor, vec3(0.84)), alpha);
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
    geo.instanceCount = Math.min(
      this.maxCount,
      qualityScale > 0.7 ? 3200 : 1800
    );
  }
}
