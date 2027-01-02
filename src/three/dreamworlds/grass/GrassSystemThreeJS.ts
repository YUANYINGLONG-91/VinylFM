/**
 * GPU-Instanced Grass Field, Moss Terrain & Volumetric Dawn Clouds for VinylFM v8.1
 * Ported from `achrefelouafi/GrassSystemThreeJS` (https://github.com/achrefelouafi/GrassSystemThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Adapted to TypeScript + Three.js 0.176.0:
 * - Single-draw-call InstancedBufferGeometry circular-arc wind-swept grass with backlit translucency
 * - Shared height-field moss + soil terrain sampling MIT 1K Ground103 & Moss002 PBR maps
 * - Scene-space volumetric raymarched dawn mist & clouds (Henyey-Greenstein scattering + self-shadowing)
 *   compatible with VinylFM's EffectComposer pipeline and strict HDR clamp (<= 0.84).
 */
import * as THREE from 'three';
import { resolveDreamworldAssetUrl } from '../CinematicBokehDome';

export const GRASS_NOISE_GLSL = /* glsl */ `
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
`;

export const GRASS_HEIGHT_GLSL = /* glsl */ `
  uniform float uMoundScale;
  uniform vec2  uSeed;
  uniform float uMoundDepth;
  uniform float uBumpScale;
  uniform float uBumpStrength;
  uniform float uMossScale;
  uniform vec2  uMossSeed;
  uniform float uMossCoverage;
  uniform float uMossEdge;
  uniform float uMossDepth;

  float mossMaskAt(vec2 worldXZ) {
    vec2 p = worldXZ * uMossScale + uMossSeed;
    float n = fbm(p) * 0.5 + 0.5;
    float threshold = mix(1.0 + uMossEdge, -uMossEdge, uMossCoverage);
    return smoothstep(threshold - uMossEdge, threshold + uMossEdge, n);
  }

  float mossHeightAt(vec2 worldXZ) {
    float mask = mossMaskAt(worldXZ);
    float drift = fbm(worldXZ * 0.45 + 31.7) * 0.5 + 0.5;
    return uMossDepth * mask * (0.65 + 0.35 * drift);
  }

  float groundHeightAt(vec2 worldXZ) {
    vec2 p = worldXZ * uMoundScale + uSeed;
    float base  = fbm(p) * 0.5 + 0.5;
    float drift = fbm(worldXZ * uBumpScale + uSeed * 0.5) * 0.5 + 0.5;
    float h = base * (1.0 - 0.38 * uBumpStrength + 0.38 * uBumpStrength * drift);
    float plinthDist = length(worldXZ - vec2(0.0, 0.05));
    float plinthClear = smoothstep(4.65, 7.6, plinthDist);
    float outerTaper = smoothstep(62.0, 40.0, length(worldXZ));
    return (uMoundDepth * h + mossHeightAt(worldXZ)) * plinthClear * outerTaper;
  }
`;

interface SharedTerrainUniforms {
  uTime: THREE.IUniform<number>;
  uBlend: THREE.IUniform<number>;
  uAudioEnergy: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uEnvMap: THREE.IUniform<THREE.Texture | null>;
  uHasEnvMap: THREE.IUniform<number>;
  uMoundScale: THREE.IUniform<number>;
  uSeed: THREE.IUniform<THREE.Vector2>;
  uMoundDepth: THREE.IUniform<number>;
  uBumpScale: THREE.IUniform<number>;
  uBumpStrength: THREE.IUniform<number>;
  uMossScale: THREE.IUniform<number>;
  uMossSeed: THREE.IUniform<THREE.Vector2>;
  uMossCoverage: THREE.IUniform<number>;
  uMossEdge: THREE.IUniform<number>;
  uMossDepth: THREE.IUniform<number>;
  uMistColor: THREE.IUniform<THREE.Color>;
  uSunColor: THREE.IUniform<THREE.Color>;
}

function createTerrainSharedUniforms(sunDir: THREE.Vector3): SharedTerrainUniforms {
  return {
    uTime: { value: 0 },
    uBlend: { value: 0 },
    uAudioEnergy: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uEnvMap: { value: null },
    uHasEnvMap: { value: 0 },
    uMoundScale: { value: 0.065 },
    uSeed: { value: new THREE.Vector2(8.3, 2.1) },
    uMoundDepth: { value: 0.72 },
    uBumpScale: { value: 0.28 },
    uBumpStrength: { value: 0.52 },
    uMossScale: { value: 0.12 },
    uMossSeed: { value: new THREE.Vector2(4.2, 6.6) },
    uMossCoverage: { value: 0.78 },
    uMossEdge: { value: 0.18 },
    uMossDepth: { value: 0.14 },
    uMistColor: { value: new THREE.Color('#3b5a4d') },
    uSunColor: { value: new THREE.Color('#ffe2a8') },
  };
}

/**
 * Shared loader helper for the MIT 1K Ground103 & Moss002 PBR maps.
 */
function loadPbrMap(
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
 * Combined Kyoto Moss & Soil Terrain + Single-Draw-Call Instanced Wind-Swept Grass Field.
 */
export class KyotoGrassMeadowSystem {
  public readonly group = new THREE.Group();
  public readonly terrainMesh: THREE.Mesh;
  public readonly grassMesh: THREE.Mesh;
  public isLoaded = false;

  private readonly shared: SharedTerrainUniforms;
  private readonly windUniforms: Record<string, THREE.IUniform>;
  private readonly maxBlades: number;
  private pendingTextures = 6;
  private disposed = false;

  constructor(sunDir: THREE.Vector3, maxBlades = 48000) {
    this.group.name = 'kyoto-grass-meadow-system';
    this.maxBlades = maxBlades;
    this.shared = createTerrainSharedUniforms(sunDir);

    const loader = new THREE.TextureLoader();
    const markLoaded = () => {
      if (this.disposed) return;
      this.pendingTextures -= 1;
      if (this.pendingTextures <= 0) {
        this.isLoaded = true;
      }
    };

    const soilColorMap = loadPbrMap(loader, 'Ground103_1K-JPG_Color.jpg', markLoaded, markLoaded);
    const soilNormalMap = loadPbrMap(loader, 'Ground103_1K-JPG_NormalGL.jpg', markLoaded, markLoaded);
    const soilRoughMap = loadPbrMap(loader, 'Ground103_1K-JPG_Roughness.jpg', markLoaded, markLoaded);
    const mossColorMap = loadPbrMap(loader, 'Moss002_1K-JPG_Color.jpg', markLoaded, markLoaded);
    const mossNormalMap = loadPbrMap(loader, 'Moss002_1K-JPG_NormalGL.jpg', markLoaded, markLoaded);
    const mossRoughMap = loadPbrMap(loader, 'Moss002_1K-JPG_Roughness.jpg', markLoaded, markLoaded);

    // 1. Displaced Moss & Soil Terrain Mesh
    const terrainMat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uSoilMap: { value: soilColorMap },
        uSoilNormalMap: { value: soilNormalMap },
        uSoilRoughMap: { value: soilRoughMap },
        uMossMap: { value: mossColorMap },
        uMossNormalMap: { value: mossNormalMap },
        uMossRoughMap: { value: mossRoughMap },
        uSoilTexScale: { value: 0.24 },
        uMossTexScale: { value: 0.30 },
      },
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        precision highp float;
        ${GRASS_NOISE_GLSL}
        ${GRASS_HEIGHT_GLSL}

        varying vec3 vWorldPos;

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          wp.y = groundHeightAt(wp.xz) - 0.14;
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        ${GRASS_NOISE_GLSL}
        ${GRASS_HEIGHT_GLSL}

        uniform float uBlend;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uMistColor;
        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;
        uniform sampler2D uSoilMap;
        uniform sampler2D uSoilNormalMap;
        uniform sampler2D uSoilRoughMap;
        uniform sampler2D uMossMap;
        uniform sampler2D uMossNormalMap;
        uniform sampler2D uMossRoughMap;
        uniform float uSoilTexScale;
        uniform float uMossTexScale;

        varying vec3 vWorldPos;

        vec3 groundSurfaceNormal(vec2 worldXZ) {
          float e = 0.22;
          float h0 = groundHeightAt(worldXZ);
          float hx = groundHeightAt(worldXZ + vec2(e, 0.0));
          float hz = groundHeightAt(worldXZ + vec2(0.0, e));
          vec2 grad = vec2(hx - h0, hz - h0) / e;
          return normalize(vec3(-grad.x, 1.0, -grad.y));
        }

        vec3 sampleHorizonSky(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.012, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 4.5;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev - 0.02) / 1.55, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.90;
          }
          return uMistColor;
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          float mossMask = mossMaskAt(xz);
          vec2 sUv = xz * uSoilTexScale;
          vec2 mUv = xz * uMossTexScale;

          vec3 soilAlb = pow(texture2D(uSoilMap, sUv).rgb, vec3(2.2)) * vec3(0.55, 0.58, 0.44);
          vec3 mossAlb = pow(texture2D(uMossMap, mUv).rgb, vec3(2.2)) * vec3(0.52, 0.72, 0.44);
          vec3 albedo = mix(soilAlb, mossAlb, mossMask);

          // Combine macro terrain slope with PBR tangent detail normals
          vec3 gN = groundSurfaceNormal(xz);
          vec3 sn = texture2D(uSoilNormalMap, sUv).xyz * 2.0 - 1.0;
          vec3 mn = texture2D(uMossNormalMap, mUv).xyz * 2.0 - 1.0;
          vec3 detN = mix(sn, mn, mossMask);
          vec3 N = normalize(gN + vec3(detN.x, 0.0, detN.y) * 0.24);

          float rough = mix(
            texture2D(uSoilRoughMap, sUv).g,
            texture2D(uMossRoughMap, mUv).g,
            mossMask
          );

          // Natural Kyoto misty dawn lighting (wrap diffuse + soft sky bounce + subtle dew spec)
          float ndl = max(dot(N, L), 0.0);
          float wrap = max((dot(N, L) + 0.35) / 1.35, 0.0);
          vec3 col = albedo * (0.28 + 0.72 * wrap) * mix(vec3(0.76, 0.92, 0.80), uSunColor, 0.42);
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), mix(42.0, 10.0, rough)) * (1.0 - rough) * 0.14;
          col += uSunColor * spec * ndl;

          // Lush moss shoreline darkening right beneath the circular stone plinth
          float plinthAo = smoothstep(4.2, 6.4, length(xz - vec2(0.0, 0.05)));
          col *= mix(0.52, 1.0, plinthAo);

          // Seamless misty horizon melt into Arashiyama bamboo lake panorama
          float horizonMelt = smoothstep(18.0, 44.0, radialDist);
          vec3 horizonSky = sampleHorizonSky(vec3(-V.x, 0.03, -V.z));
          col = mix(col, horizonSky, horizonMelt * 0.98);

          float edgeAlpha = smoothstep(64.0, 42.0, radialDist) * uBlend;
          gl_FragColor = vec4(min(col, vec3(0.84)), edgeAlpha);
        }
      `,
    });

    const terrainGeo = new THREE.PlaneGeometry(132, 132, 144, 144);
    terrainGeo.rotateX(-Math.PI / 2);
    this.terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    this.terrainMesh.renderOrder = -2;
    this.terrainMesh.frustumCulled = false;
    this.group.add(this.terrainMesh);

    // 2. Single-Draw-Call GPU Instanced Wind-Swept Grass Field (GrassSystemThreeJS/src/grass.js)
    const segments = 4;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= segments; j++) {
      const t = j / segments;
      positions.push(-0.5, t, 0, 0.5, t, 0);
      normals.push(0, 0, 1, 0, 0, 1);
      if (j < segments) {
        const a = j * 2;
        indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }

    const grassGeo = new THREE.InstancedBufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    grassGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    grassGeo.setIndex(indices);

    let seed = 42197;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const iPos = new Float32Array(maxBlades * 2);
    const iYaw = new Float32Array(maxBlades);
    const iHeight = new Float32Array(maxBlades);
    const iWidth = new Float32Array(maxBlades);
    const iPhase = new Float32Array(maxBlades);
    const iCurlVar = new Float32Array(maxBlades);
    const iColorVar = new Float32Array(maxBlades);

    // Importance-sampled annulus around the circular plinth (r in [4.68, 35.0])
    for (let i = 0; i < maxBlades; i++) {
      const ang = rnd() * Math.PI * 2;
      const distFrac = Math.pow(rnd(), 1.38);
      const r = 4.68 + distFrac * 30.32;
      iPos[i * 2 + 0] = Math.cos(ang) * r;
      iPos[i * 2 + 1] = Math.sin(ang) * r + 0.05;
      iYaw[i] = rnd() * Math.PI * 2;
      iHeight[i] = (0.72 + rnd() * 0.62) * (1.0 + distFrac * 0.28);
      // Slightly wider blades in far ring keep the wind-swept meadow plush out to the mist
      iWidth[i] = (0.82 + rnd() * 0.48) * (1.0 + distFrac * 1.15);
      iPhase[i] = rnd() * Math.PI * 2;
      iCurlVar[i] = 0.65 + rnd() * 0.72;
      iColorVar[i] = rnd();
    }

    grassGeo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 2));
    grassGeo.setAttribute('iYaw', new THREE.InstancedBufferAttribute(iYaw, 1));
    grassGeo.setAttribute('iHeight', new THREE.InstancedBufferAttribute(iHeight, 1));
    grassGeo.setAttribute('iWidth', new THREE.InstancedBufferAttribute(iWidth, 1));
    grassGeo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(iPhase, 1));
    grassGeo.setAttribute('iCurlVar', new THREE.InstancedBufferAttribute(iCurlVar, 1));
    grassGeo.setAttribute('iColorVar', new THREE.InstancedBufferAttribute(iColorVar, 1));
    grassGeo.instanceCount = 42000;
    grassGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

    this.windUniforms = {
      uWindDir: { value: new THREE.Vector2(0.86, 0.51).normalize() },
      uWindStrength: { value: 0.38 },
      uWindSpeed: { value: 1.45 },
      uWindScale: { value: 0.28 },
      uGust: { value: 0.60 },
    };

    const grassMat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        ...this.windUniforms,
        uCoverage: { value: 0.86 },
        uMaskScale: { value: 0.14 },
        uMaskEdge: { value: 0.24 },
        uMaskSeed: { value: new THREE.Vector2(3.7, 9.1) },
        uCurl: { value: 1.08 },
        uHeight: { value: 0.96 },
        uWidth: { value: 0.062 },
        uColorBase: { value: new THREE.Color('#182b1c') },
        uColorTip: { value: new THREE.Color('#88ae56') },
        uColorVarAmt: { value: 0.34 },
        uTranslucency: { value: 0.52 },
      },
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        precision highp float;
        attribute vec2  iPos;
        attribute float iYaw;
        attribute float iHeight;
        attribute float iWidth;
        attribute float iPhase;
        attribute float iCurlVar;
        attribute float iColorVar;

        uniform float uTime;
        uniform float uBlend;
        uniform float uCoverage;
        uniform float uMaskScale;
        uniform float uMaskEdge;
        uniform vec2  uMaskSeed;
        uniform float uCurl;
        uniform float uHeight;
        uniform float uWidth;
        uniform vec2  uWindDir;
        uniform float uWindStrength;
        uniform float uWindSpeed;
        uniform float uWindScale;
        uniform float uGust;

        varying float vT;
        varying float vColorVar;
        varying vec3  vWorldPos;
        varying vec3  vNormal;

        ${GRASS_NOISE_GLSL}
        ${GRASS_HEIGHT_GLSL}

        float grassMaskAt(vec2 worldXZ) {
          vec2 p = worldXZ * uMaskScale + uMaskSeed;
          float n = fbm(p) * 0.5 + 0.5;
          float threshold = mix(1.0 + uMaskEdge, -uMaskEdge, uCoverage);
          return smoothstep(threshold - uMaskEdge, threshold + uMaskEdge, n);
        }

        void main() {
          float t = position.y;
          float side = position.x;

          float mask = grassMaskAt(iPos);
          float h = uHeight * iHeight * mix(0.32, 1.0, mask) * smoothstep(0.0, 0.7, uBlend);
          float w = uWidth * iWidth * (1.0 - t) * (0.72 + 0.28 * (1.0 - t));

          // Resting curl as circular arc (exact formula from GrassSystemThreeJS/src/grass.js)
          float A = uCurl * iCurlVar;
          float yA, zA, Tc, Ts;
          if (abs(A) > 0.001) {
            yA = h * sin(A * t) / A;
            zA = h * (1.0 - cos(A * t)) / A;
            Tc = cos(A * t);
            Ts = sin(A * t);
          } else {
            yA = h * t;
            zA = 0.0;
            Tc = 1.0;
            Ts = 0.0;
          }
          vec3 pLocal = vec3(side * w, yA, zA);
          vec3 nLocal = vec3(0.0, -Ts, Tc);

          float cy = cos(iYaw), sy = sin(iYaw);
          vec3 pR = vec3(pLocal.x * cy + pLocal.z * sy, pLocal.y,
                        -pLocal.x * sy + pLocal.z * cy);
          vec3 nR = vec3(nLocal.x * cy + nLocal.z * sy, nLocal.y,
                        -nLocal.x * sy + nLocal.z * cy);

          // Travelling gust wave + fine per-blade flutter
          float gph = dot(iPos, uWindDir) * uWindScale + uTime * uWindSpeed + iPhase;
          float gust = sin(gph) * 0.62 + sin(gph * 0.48 + 1.7) * 0.38;
          float flutter = sin(uTime * 6.5 + iPhase * 3.0) * 0.14 * uGust;
          float sway = (gust + flutter) * uWindStrength;
          vec2 windOff = uWindDir * sway * (t * t);

          float gy = groundHeightAt(iPos) - 0.14;
          vec3 wp = vec3(iPos.x + pR.x + windOff.x, gy + pR.y, iPos.y + pR.z + windOff.y);

          vT = t;
          vColorVar = iColorVar;
          vWorldPos = wp;
          vNormal = normalize(nR);

          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uBlend;
        uniform float uAudioEnergy;
        uniform vec3  uColorBase;
        uniform vec3  uColorTip;
        uniform float uColorVarAmt;
        uniform float uTranslucency;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uMistColor;
        uniform sampler2D uEnvMap;
        uniform float uHasEnvMap;

        varying float vT;
        varying float vColorVar;
        varying vec3  vWorldPos;
        varying vec3  vNormal;

        vec3 sampleHorizonSky(vec3 rd) {
          vec3 d = normalize(rd);
          d.y = max(0.012, abs(d.y));
          if (uHasEnvMap > 0.5) {
            float az = atan(d.x, -d.z);
            float elev = asin(clamp(d.y, -1.0, 1.0));
            float u = 0.5 + az / 4.5;
            float uMir = 1.0 - abs(mod(u, 2.0) - 1.0);
            float v = clamp(0.5 + (elev - 0.02) / 1.55, 0.015, 0.985);
            return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), v)).rgb * 0.90;
          }
          return uMistColor;
        }

        void main() {
          if (uBlend <= 0.002) discard;

          vec3 N = gl_FrontFacing ? normalize(vNormal) : -normalize(vNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float radialDist = length(vWorldPos.xz);

          vec3 gcol = mix(uColorBase, uColorTip, vT);
          gcol *= mix(1.0 - uColorVarAmt, 1.0 + uColorVarAmt, vColorVar);
          gcol *= mix(0.45, 1.0, smoothstep(0.0, 0.38, vT)); // root occlusion

          // Soft wrap lighting + warm golden Kyoto backlit blade translucency
          float wrap = max((dot(N, L) + 0.55) / 1.55, 0.0);
          vec3 col = gcol * (0.34 + 0.66 * wrap) * mix(vec3(0.84, 0.95, 0.88), uSunColor, 0.36);

          float back = pow(clamp(dot(-V, L), 0.0, 1.0), 2.0);
          col += mix(uColorTip, uSunColor, 0.45) * back * uTranslucency * (0.75 + uAudioEnergy * 0.16) * vT;

          // Seamless horizon mist blend so blades dissolve smoothly into the Arashiyama morning fog
          float fogAmt = smoothstep(14.0, 32.0, radialDist);
          vec3 horizonSky = sampleHorizonSky(vec3(-V.x, 0.035, -V.z));
          col = mix(col, horizonSky, fogAmt * 0.96);

          float alpha = smoothstep(35.0, 21.0, radialDist) * uBlend;
          gl_FragColor = vec4(min(col, vec3(0.84)), alpha);
        }
      `,
    });

    this.grassMesh = new THREE.Mesh(grassGeo, grassMat);
    this.grassMesh.frustumCulled = false;
    this.grassMesh.renderOrder = 0;
    this.group.add(this.grassMesh);
  }

  public setEnvironmentTexture(tex: THREE.Texture | null): void {
    this.shared.uEnvMap.value = tex;
    this.shared.uHasEnvMap.value = tex ? 1.0 : 0.0;
  }

  public update(elapsed: number, blend: number, audioEnergy: number, qualityScale: number): void {
    this.shared.uTime.value = elapsed;
    this.shared.uBlend.value = blend;
    this.shared.uAudioEnergy.value = audioEnergy;
    const geo = this.grassMesh.geometry as THREE.InstancedBufferGeometry;
    geo.instanceCount = Math.min(this.maxBlades, qualityScale > 0.7 ? 42000 : 20000);
  }

  public dispose(): void {
    this.disposed = true;
  }
}

interface CloudVolumeLayerOptions {
  position: [number, number, number];
  scale: [number, number, number];
  density: number;
  coverage: number;
  heightFalloff: number;
  noiseScale: number;
  detail: number;
  windSpeed: number;
  sunStrength: number;
  ambient: number;
  fogColor: string;
  sunColor: string;
  opacityCap: number;
}

/**
 * Scene-space Volumetric Raymarched Dawn Mist & Clouds ported from `GrassSystemThreeJS/src/clouds.js`.
 * Renders inside self-contained BackSide box volumes so VinylFM's EffectComposer pipeline stays untouched.
 */
export class KyotoVolumetricClouds {
  public readonly group = new THREE.Group();
  private readonly layers: Array<{
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    invMat: THREE.Matrix4;
  }> = [];

  constructor(sunDir: THREE.Vector3) {
    this.group.name = 'kyoto-volumetric-clouds';
    const sunN = sunDir.clone().normalize();

    const configs: CloudVolumeLayerOptions[] = [
      // Low rolling morning mist hovering strictly behind the stone plinth across the meadow
      {
        position: [0, 1.7, -20.5],
        scale: [64, 3.0, 28],
        density: 0.95,
        coverage: 0.56,
        heightFalloff: 0.82,
        noiseScale: 0.085,
        detail: 0.42,
        windSpeed: 0.08,
        sunStrength: 1.55,
        ambient: 0.34,
        fogColor: '#9eb8aa',
        sunColor: '#ffe7ba',
        opacityCap: 0.28,
      },
      // High sunlit dawn cloud deck floating above the distant bamboo canopy
      {
        position: [0, 13.8, -32.0],
        scale: [84, 6.0, 34],
        density: 1.15,
        coverage: 0.56,
        heightFalloff: 0.72,
        noiseScale: 0.055,
        detail: 0.38,
        windSpeed: 0.045,
        sunStrength: 1.85,
        ambient: 0.38,
        fogColor: '#b7c8bc',
        sunColor: '#ffebc2',
        opacityCap: 0.42,
      },
    ];

    const sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);

    for (const cfg of configs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSteps: { value: 20 },
          uLightSteps: { value: 3 },
          uLightStepSize: { value: 0.14 },
          uModelInv: { value: new THREE.Matrix4() },
          uSunDir: { value: sunN.clone() },
          uFogColor: { value: new THREE.Color(cfg.fogColor) },
          uSunColor: { value: new THREE.Color(cfg.sunColor) },
          uDensity: { value: cfg.density },
          uCoverage: { value: cfg.coverage },
          uCoverageEdge: { value: 0.22 },
          uHeightFalloff: { value: cfg.heightFalloff },
          uNoiseScale: { value: cfg.noiseScale },
          uDetail: { value: cfg.detail },
          uWindDir: { value: new THREE.Vector2(0.92, 0.38).normalize() },
          uWindSpeed: { value: cfg.windSpeed },
          uAniso: { value: 0.58 },
          uAmbient: { value: cfg.ambient },
          uSunStrength: { value: cfg.sunStrength },
          uOpacityCap: { value: cfg.opacityCap },
          uBoxScale: { value: new THREE.Vector3(...cfg.scale) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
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
          uniform float uTime;
          uniform float uBlend;
          uniform float uSteps;
          uniform float uLightSteps;
          uniform float uLightStepSize;
          uniform mat4  uModelInv;
          uniform vec3  uSunDir;
          uniform vec3  uFogColor;
          uniform vec3  uSunColor;
          uniform float uDensity;
          uniform float uCoverage;
          uniform float uCoverageEdge;
          uniform float uHeightFalloff;
          uniform float uNoiseScale;
          uniform float uDetail;
          uniform vec2  uWindDir;
          uniform float uWindSpeed;
          uniform float uAniso;
          uniform float uAmbient;
          uniform float uSunStrength;
          uniform float uOpacityCap;
          uniform vec3  uBoxScale;

          varying vec3 vWorldPos;

          float hash13(vec3 p) {
            p = fract(p * 0.3183099 + 0.1);
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }
          float vnoise3(vec3 x) {
            vec3 i = floor(x), f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(mix(hash13(i + vec3(0,0,0)), hash13(i + vec3(1,0,0)), f.x),
                  mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
              mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
                  mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
          }
          float fbm3(vec3 p) {
            float v = 0.0, a = 0.5;
            mat3 m = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
            for (int i = 0; i < 4; i++) {
              v += a * vnoise3(p);
              p = m * p * 2.02;
              a *= 0.5;
            }
            return v;
          }

          float densityAt(vec3 lp) {
            // Soft feathering inside local unit box [-0.5, 0.5] so box walls never appear
            vec3 e = 0.5 - abs(lp);
            float wall = smoothstep(0.0, 0.18, min(e.x, e.z));
            if (wall <= 0.001) return 0.0;

            float yl = lp.y + 0.5;
            if (yl <= 0.0 || yl >= 1.0) return 0.0;
            float floorFade = smoothstep(0.0, 0.16, yl);
            float ceilFade = smoothstep(1.0, 0.78, yl);

            vec3 worldOffset = lp * uBoxScale;
            vec3 drift = vec3(uWindDir.x, 0.10, uWindDir.y) * (uTime * uWindSpeed);
            vec3 q = worldOffset * uNoiseScale + drift;
            float n = fbm3(q);

            float cov = uCoverage * (1.0 - uHeightFalloff * yl);
            float th = 1.0 - cov;
            float d = smoothstep(th - uCoverageEdge, th + uCoverageEdge, n);

            if (d > 0.001 && uDetail > 0.0) {
              float hi = fbm3(q * 3.1 + drift * 1.8 + 19.0);
              d = clamp(d - (1.0 - d) * hi * uDetail, 0.0, 1.0);
            }
            return d * wall * floorFade * ceilFade * uDensity;
          }

          float lightTransmit(vec3 lp, vec3 sunLocal) {
            float dsum = 0.0;
            for (int j = 0; j < 4; j++) {
              if (float(j) >= uLightSteps) break;
              dsum += densityAt(lp + sunLocal * (float(j) + 0.5) * uLightStepSize);
            }
            return exp(-dsum * 1.25);
          }

          float hg(float cosT, float g) {
            float g2 = g * g;
            return (1.0 - g2) / (12.5663706 * pow(1.0 + g2 - 2.0 * g * cosT, 1.5));
          }

          vec2 intersectBox(vec3 ro, vec3 rd) {
            vec3 inv = 1.0 / rd;
            vec3 t0 = (vec3(-0.5) - ro) * inv;
            vec3 t1 = (vec3(0.5) - ro) * inv;
            vec3 tmin = min(t0, t1), tmax = max(t0, t1);
            return vec2(max(max(tmin.x, tmin.y), tmin.z),
                        min(min(tmax.x, tmax.y), tmax.z));
          }

          void main() {
            if (uBlend <= 0.002) discard;

            vec3 ro = (uModelInv * vec4(cameraPosition, 1.0)).xyz;
            vec3 hitPos = (uModelInv * vec4(vWorldPos, 1.0)).xyz;
            vec3 rd = normalize(hitPos - ro);
            vec3 sunLocal = normalize((uModelInv * vec4(uSunDir, 0.0)).xyz);

            vec2 hit = intersectBox(ro, rd);
            float tN = max(hit.x, 0.0);
            float tF = hit.y;
            if (tF <= tN) discard;

            float span = tF - tN;
            float stepLen = span / uSteps;
            float cosT = dot(rd, sunLocal);
            float phase = mix(hg(cosT, uAniso), 0.28, 0.55);

            float dither = hash13(vec3(gl_FragCoord.xy, fract(uTime * 0.5)));
            float t = tN + stepLen * dither;
            float transmittance = 1.0;
            vec3 scatter = vec3(0.0);

            for (int i = 0; i < 24; i++) {
              if (float(i) >= uSteps || t > tF) break;
              vec3 lp = ro + rd * t;
              float dens = densityAt(lp);
              if (dens > 0.002) {
                float lt = lightTransmit(lp, sunLocal);
                vec3 lum = uSunColor * (uSunStrength * phase * lt) + uFogColor * uAmbient;
                float ai = 1.0 - exp(-dens * stepLen * 1.45);
                scatter += transmittance * ai * lum;
                transmittance *= (1.0 - ai);
                if (transmittance < 0.08) break;
              }
              t += stepLen;
            }

            float alpha = clamp((1.0 - transmittance) * uBlend, 0.0, uOpacityCap);
            if (alpha <= 0.003) discard;
            vec3 outCol = min(scatter / max(1.0 - transmittance, 0.001), vec3(0.82));
            gl_FragColor = vec4(outCol, alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(sharedBoxGeo, mat);
      mesh.position.set(...cfg.position);
      mesh.scale.set(...cfg.scale);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.updateMatrixWorld(true);
      const invMat = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
      mat.uniforms.uModelInv.value.copy(invMat);

      this.layers.push({ mesh, mat, invMat });
      this.group.add(mesh);
    }
  }

  public update(elapsed: number, blend: number, qualityScale: number): void {
    const steps = qualityScale > 0.7 ? 20 : 13;
    for (const layer of this.layers) {
      layer.mesh.updateMatrixWorld(false);
      layer.invMat.copy(layer.mesh.matrixWorld).invert();
      layer.mat.uniforms.uModelInv.value.copy(layer.invMat);
      layer.mat.uniforms.uTime.value = elapsed;
      layer.mat.uniforms.uBlend.value = blend;
      layer.mat.uniforms.uSteps.value = steps;
    }
  }
}
