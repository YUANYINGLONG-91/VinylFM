/**
 * Procedural Frozen Lake & GPU-Instanced Snowfall Engine for VinylFM v8.1.1
 * Ported from `achrefelouafi/SnowSystemThreeJS` (https://github.com/achrefelouafi/SnowSystemThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted to TypeScript + Three.js 0.176.0 with Lake Baikal black-mirror glacial ice optics:
 * - Open fjord horizon (`uLakeRadius = 58`) so mirror ice runs cleanly into snowy mountain peaks
 * - Crystal-clear Fresnel reflection synced to `env-nordic-bokeh.jpg` (`hemiSpan 2.25, vertSpan 1.08, horizonShift -0.04`)
 * - 2-layer parallax glacial stress cracks (crisp surface hairline + deep cyan subsurface fracture wall)
 * - 3-layer organic stacked frozen methane bubble columns
 * - Wind-swept powdery frost/snow patches + warm amber plinth rim halo
 * - HDR-safe output clamping (<= 0.84) & near-camera snowflake fade.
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
 * Lake Baikal-grade carved snowbank basin + glassy black-sapphire frozen lake ice sheet
 * with 2-layer parallax cracks, 3-layer stacked methane bubble columns & crisp aurora reflections.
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
      uFogColor: { value: new THREE.Color('#071626') },
      // Wide open fjord lake reaching cleanly into the distant snowy mountains
      uLakeCenter: { value: new THREE.Vector2(0.0, -4.0) },
      uLakeRadius: { value: 58.0 },
      uLakeEdge: { value: 0.22 },
      uLakeShapeAmp: { value: 0.12 },
      uLakeShapeFreq: { value: 3.0 },
      uLakeSeed: { value: 0.85 },
      uLakeDepth: { value: 0.72 },
    };

    const bedUniforms = {
      ...this.shared,
      uSnowScale: { value: 0.08 },
      uSnowSeed: { value: new THREE.Vector2(8.3, 2.1) },
      uSnowDepth: { value: 0.90 },
      uSnowBumpScale: { value: 0.24 },
      uSnowBumpStrength: { value: 0.62 },
      uSnowColor: { value: new THREE.Color('#bfd6ec') },
      uLakeBedColor: { value: new THREE.Color('#030f1c') },
      uSparkle: { value: 0.26 },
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
          float outerTaper = smoothstep(70.0, 54.0, length(worldXZ));
          return uSnowDepth * h * outerTaper;
        }

        float groundHeightAt(vec2 worldXZ) {
          float inside = lakeInsideAt(worldXZ);
          float snow = snowHeightAt(worldXZ) * (1.0 - inside);
          float basin = uLakeDepth * lakeDepth01(worldXZ);
          float plinthDist = length(worldXZ - vec2(0.0, 0.05));
          float plinthClear = smoothstep(4.5, 6.2, plinthDist);
          float outerTaper = smoothstep(70.0, 54.0, length(worldXZ));
          float rawH = (snow - basin) * outerTaper;
          return mix(-0.38, rawH, plinthClear);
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
          float outerTaper = smoothstep(70.0, 54.0, length(worldXZ));
          return uSnowDepth * h * outerTaper;
        }

        float groundHeightAt(vec2 worldXZ) {
          float inside = lakeInsideAt(worldXZ);
          float snow = snowHeightAt(worldXZ) * (1.0 - inside);
          float basin = uLakeDepth * lakeDepth01(worldXZ);
          float outerTaper = smoothstep(70.0, 54.0, length(worldXZ));
          return (snow - basin) * outerTaper;
        }

        vec3 groundSurfaceNormal(vec2 worldXZ) {
          float e = 0.28;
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
            float u = 0.5 + az / 2.25;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev + 0.04) / 1.08, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.98;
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

          float snowShade = 0.70 + 0.30 * (fbm(xz * uSnowBumpScale * 1.8) * 0.5 + 0.5);
          float ndl = max(dot(N, L), 0.0);
          float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 snowAlbedo = uSnowColor * snowShade * (0.12 + 0.30 * ndl);
          snowAlbedo += uSunColor * (0.07 * ndl + 0.14 * rim);

          float sp = hash21(floor(xz * uSparkleScale));
          float twinkle = 0.45 + 0.55 * sin(uTime * 2.4 + sp * 34.0);
          float sparkle = step(0.986, sp) * twinkle * uSparkle * (1.0 - lakeIn) * smoothstep(42.0, 10.0, radialDist);
          snowAlbedo += vec3(0.75, 0.96, 1.0) * sparkle * 0.45;

          float bedTex = 0.78 + 0.22 * fbm(xz * 0.34 + 4.1);
          vec3 bedCol = uLakeBedColor * bedTex * (1.0 - 0.55 * depth01);
          bedCol += vec3(0.015, 0.075, 0.12) * (1.0 - depth01);

          vec3 col = mix(snowAlbedo, bedCol, lakeIn);

          float fogAmt = smoothstep(30.0, 64.0, radialDist);
          vec3 horizonSky = sampleHorizonSky(vec3(-V.x, 0.012, -V.z));
          col = mix(col, mix(uFogColor, horizonSky, 0.85), fogAmt * 0.96);

          float edgeAlpha = smoothstep(70.0, 52.0, radialDist) * uBlend;
          gl_FragColor = vec4(min(col, vec3(0.82)), edgeAlpha);
        }
      `,
    });

    const bedGeo = new THREE.PlaneGeometry(144, 144, 144, 144);
    bedGeo.rotateX(-Math.PI / 2);
    this.bedMesh = new THREE.Mesh(bedGeo, bedMat);
    this.bedMesh.renderOrder = -2;
    this.bedMesh.frustumCulled = false;
    this.group.add(this.bedMesh);

    const iceUniforms = {
      ...this.shared,
      uIceOpacity: { value: 0.94 },
      uShallowColor: { value: new THREE.Color('#1e4e68') },
      uDeepColor: { value: new THREE.Color('#041220') },
      uReflectColor: { value: new THREE.Color('#5ee8ca') },
      uReflectStrength: { value: 0.94 },
      uFresnelPower: { value: 2.2 },
      uSurfaceRipple: { value: 0.022 },
      uRippleScale: { value: 0.14 },
      uFrost: { value: 0.62 },
      uGlint: { value: 0.55 },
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
        uniform float uFrost;
        uniform float uGlint;
        uniform float uPlinthRadius;

        varying vec3 vWorldPos;

        vec3 sampleSkyReflection(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.008, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 2.25;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev + 0.04) / 1.08, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 1.02;
          }
          return mix(uFogColor, uReflectColor * 0.40, smoothstep(0.0, 0.55, d.y));
        }

        float bubbleLayer(vec2 p, float scale, float seedOff, float threshold) {
          vec2 cell = floor(p * scale + seedOff);
          vec2 local = fract(p * scale + seedOff) - 0.5;
          float h = hash21(cell);
          vec2 jitter = (vec2(hash21(cell + 13.7), hash21(cell + 29.3)) - 0.5) * 0.42;
          float r = 0.14 + 0.14 * hash21(cell + 5.9);
          float disc = smoothstep(r, r * 0.35, length(local - jitter));
          return step(threshold, h) * disc;
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          float inside = lakeInsideAt(xz);
          if (inside <= 0.002) discard;
          float depth01 = lakeDepth01(xz);

          // Ultra-silky glassy ice normal (minimal distortion preserves razor-clean aurora reflections!)
          float e = 0.22;
          float h0 = fbm(xz * uRippleScale);
          float hx = fbm(xz * uRippleScale + vec2(e, 0.0));
          float hz = fbm(xz * uRippleScale + vec2(0.0, e));
          vec2 g = vec2(hx - h0, hz - h0) / e;
          vec3 N = normalize(vec3(-g.x * uSurfaceRipple, 1.0, -g.y * uSurfaceRipple));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float nearFade = smoothstep(42.0, 6.0, radialDist);

          // 1. Deep Lake Baikal black-sapphire glacial ice body
          vec3 baseCol = mix(uShallowColor, uDeepColor, depth01) * 0.85;

          // 2. Sparse dramatic 2-layer parallax glacial stress cracks
          vec2 warp = vec2(fbm(xz * 0.08 + 2.3), fbm(xz * 0.08 + 9.7)) * 1.6;
          float f1 = fbm(xz * 0.11 + warp);
          float f2 = fbm(xz * 0.23 - warp * 0.7 + vec2(11.4, -5.2));
          float surfaceCrack = pow(1.0 - smoothstep(0.0, 0.018, abs(f1)), 1.6) * 0.90;
          surfaceCrack += pow(1.0 - smoothstep(0.0, 0.012, abs(f2)), 1.8) * 0.35;

          // Deep subsurface refracted crack wall shifted along -V.xz for genuine 3D thick-ice parallax
          vec2 deepCrackXZ = xz - V.xz * 0.24;
          vec2 deepWarp = vec2(fbm(deepCrackXZ * 0.08 + 2.3), fbm(deepCrackXZ * 0.08 + 9.7)) * 1.6;
          float df1 = fbm(deepCrackXZ * 0.11 + deepWarp);
          float subCrack = pow(1.0 - smoothstep(0.0, 0.036, abs(df1)), 1.4) * 0.55;

          baseCol += vec3(0.24, 0.77, 0.88) * subCrack * nearFade * 0.58;
          baseCol += vec3(0.76, 0.92, 0.98) * surfaceCrack * nearFade * 0.72;

          // 3. Organic 3-layer stacked frozen methane bubble columns inside clear pockets
          float pocketMask = smoothstep(0.52, 0.78, fbm(xz * 0.35 + 7.2) * 0.5 + 0.5);
          float b1 = bubbleLayer(xz, 4.8, 0.0, 0.62);
          float b2 = bubbleLayer(xz - V.xz * 0.09, 5.4, 17.3, 0.64) * 0.78;
          float b3 = bubbleLayer(xz - V.xz * 0.19, 6.2, 41.9, 0.68) * 0.56;
          float bubbles = (b1 + b2 + b3) * pocketMask * smoothstep(26.0, 5.0, radialDist);
          baseCol += vec3(0.74, 0.90, 0.98) * bubbles * 0.52;

          // 4. Organic wind-swept powdery frost/snow patches + delicate plinth shoreline rime
          float windSnow = smoothstep(0.58, 0.84, fbm(vec2(xz.x * 0.14, xz.y * 0.26) + 3.1) * 0.5 + 0.5);
          float plinthDist = max(0.0, length(xz - vec2(0.0, 0.05)) - uPlinthRadius);
          float plinthRime = exp(-pow(plinthDist / 1.18, 2.0)) * (0.58 + 0.42 * (fbm(xz * 1.45) * 0.5 + 0.5));
          float frost = clamp(max(windSnow * 0.50, plinthRime * 0.74) * uFrost, 0.0, 1.0);
          baseCol = mix(baseCol, vec3(0.56, 0.72, 0.84), frost * 0.68);

          // 5. Crystal-clear Schlick Fresnel reflection of twin aurora arches & snowy fjord peaks!
          float fres = pow(1.0 - max(dot(N, V), 0.0), uFresnelPower);
          vec3 refl = reflect(-V, N);
          float breath = 0.94 + 0.06 * sin(uTime * 0.55 + xz.x * 0.09) + uAudioEnergy * 0.08;
          vec3 skyRefl = sampleSkyReflection(refl) * breath;
          float reflMix = clamp(fres * uReflectStrength + 0.24, 0.0, 0.94) * (1.0 - frost * 0.58);
          vec3 col = mix(baseCol, skyRefl, reflMix);

          // Subtle animated emerald aurora ribbon sheen breathing inside the black mirror ice
          float ribbonWave = 0.5 + 0.5 * sin(xz.x * 0.12 - uTime * 0.26 + fbm(xz * 0.06) * 2.4);
          col += vec3(0.06, 0.58, 0.46) * ribbonWave * smoothstep(38.0, 8.0, radialDist) * (1.0 - frost * 0.6) * 0.09;

          // Subtle warm amber Scandinavian reflection kiss right around the plinth under-rim
          col += vec3(1.0, 0.56, 0.24) * exp(-pow(plinthDist / 1.35, 2.0)) * 0.24;

          // Cool aurora-moonlight micro-glint
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 140.0);
          col += uSunColor * spec * uGlint * 0.45;

          // Seamless melt into distant horizon panorama (zero edge wall!)
          float horizonMelt = smoothstep(30.0, 62.0, radialDist);
          col = mix(col, mix(uFogColor, sampleSkyReflection(vec3(-V.x, 0.012, -V.z)), 0.85), horizonMelt * 0.92);

          float edgeFeather = smoothstep(0.0, 0.06, inside);
          float alpha = uIceOpacity * mix(0.60, 0.94, depth01);
          alpha = max(alpha, fres * uReflectStrength);
          alpha = clamp(alpha + frost * 0.35 + surfaceCrack * 0.38, 0.0, 0.97) * edgeFeather;
          alpha *= smoothstep(66.0, 50.0, radialDist) * uBlend;

          gl_FragColor = vec4(min(col, vec3(0.84)), alpha);
        }
      `,
    });

    const iceGeo = new THREE.CircleGeometry(66, 128);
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
      uWind: { value: new THREE.Vector3(0.45, 0, 0.18) },
      uVolume: { value: new THREE.Vector3(44, 24, 44) },
      uSpeed: { value: 1.45 },
      uSize: { value: 0.056 },
      uSway: { value: 0.52 },
      uOpacity: { value: 0.72 },
      uColor: { value: new THREE.Color('#dceeff') },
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
