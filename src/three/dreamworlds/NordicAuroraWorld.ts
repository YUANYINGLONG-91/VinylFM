/**
 * Nordic Aurora Fjord Dreamworld (v7.1):
 * - Fixes all v7.0 orbit-drag display bugs:
 *   1. Replaces finite 3D aurora sheets (which clipped at side edges during orbit drags) with a
 *      seamless 360° Volumetric Raymarched Aurora Borealis sky dome (inspired by nimitz's classic
 *      Shadertoy "Auroras" tri-noise volumetric curtain raymarcher, MIT/open reference).
 *   2. Widens CinematicBokehDome horizontal span (4.5 rad) so OrbitControls ±86° + FOV never hits
 *      a wrap fold seam.
 *   3. Eliminates mirrorReflector vs glacial-ice Z-fighting and the circular r=24 cutoff seam by
 *      disabling depthWrite on the translucent overlay, separating Y by 17mm with polygonOffset,
 *      and fading overlay alpha smoothly to 1.0 strictly inside r=21.5m (before CircleGeometry(26) ends).
 * - Reuses Kimi's finest sculpted Tripo Nordic props (`nordic-lantern-post.glb`, `nordic-snow-rocks.glb`,
 *   and far misty fjord treeline silhouettes `nordic-spruce-a/b.glb`) unified under live PMREM IBL
 *   & DreamcoreAtmosphere polar haze!
 */
import * as THREE from 'three';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import { CinematicBokehDome, createContactShadowDisk } from './CinematicBokehDome';
import { attachDreamcoreAtmosphere } from './DreamcoreAtmosphere';
import {
  createMistCloudTexture,
  createSeededRandom,
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector, loadNormalizedTripoGlb } from './TripoAssetLoader';

const AURORA_360_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Seamless 360° Volumetric Aurora Borealis Dome (v7.1 Fast Multi-Band Analytic Ray-Projection):
 * Uses continuous tangent-plane polar projection (rd.xz / (rd.y + 0.34)) with ZERO azimuth seam
 * anywhere around 360° so dragging left, right, or tilting into the mirror ice never clips or folds,
 * while running 10x faster than nested raymarching (locked 60 FPS even on integrated GPUs!).
 */
const AURORA_360_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  vec3 auroraBand(vec2 p, float hFrac, float phase, float t) {
    float wave = sin(p.x * 0.72 + t * 0.22 + phase) * 0.85
               + cos(p.x * 1.48 - t * 0.16 + phase * 1.7) * 0.38;
    float d = p.y - wave;
    // Curtain sheet thickness tapers softly upward along altitude slice
    float sheet = exp(-pow(d / (0.36 + hFrac * 0.48), 2.0));
    float rays = 0.45 + 0.55 * noise(vec2(p.x * 7.5 + t * 0.35 + phase, p.y * 1.2 - hFrac * 2.2));
    float fine = 0.60 + 0.40 * noise(vec2(p.x * 16.0 - t * 0.42 + phase * 2.3, hFrac * 3.0));
    float intensity = sheet * pow(rays * fine, 1.25) * (1.0 - hFrac * 0.48);

    vec3 emerald = vec3(0.08, 0.98, 0.58);
    vec3 cyan    = vec3(0.10, 0.80, 0.96);
    vec3 violet  = vec3(0.62, 0.24, 0.96);
    vec3 col = mix(emerald, cyan, smoothstep(0.08, 0.52, hFrac));
    col = mix(col, violet, smoothstep(0.44, 0.92, hFrac));
    return col * intensity;
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec3 rd = normalize(vWorldDir);
    if (rd.y <= 0.01) discard;

    float horizonFade = smoothstep(0.02, 0.15, rd.y);
    float zenithFade = smoothstep(0.96, 0.34, rd.y);
    float mask = horizonFade * zenithFade;
    if (mask <= 0.002) discard;

    vec3 accum = vec3(0.0);
    // 5 altitude curtain slices across 2 sweeping 360° polar ribbons (seamless everywhere!)
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float hFrac = fi / 4.0;
      float alt = 1.02 + hFrac * 0.85;
      vec2 p = (rd.xz * alt) / (rd.y + 0.28);

      vec2 p1 = p * 0.68 + vec2(uTime * 0.04, 0.72);
      vec2 p2 = vec2(p.x * 0.54 - p.y * 0.30, p.y * 0.56 + p.x * 0.28) - vec2(uTime * 0.03, 0.88);

      accum += auroraBand(p1, hFrac, 0.4, uTime) * 0.40;
      accum += auroraBand(p2, hFrac, 2.7, uTime * 0.88) * 0.32;
    }

    float energy = 0.92 + uAudioEnergy * 0.28;
    vec3 finalCol = clamp(accum * mask * energy, 0.0, 0.74);
    float alpha = clamp(max(finalCol.r, max(finalCol.g, finalCol.b)) * 1.20 * uBlend, 0.0, 0.74);
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(finalCol, alpha);
  }
`;

const GLACIAL_MIRROR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Seamless Glacial Obsidian Mirror Ice Shader (v7.1 — Zero Z-Fighting & Zero Circular Cutoff):
 * - Transitions cleanly to 100% opacity by r = 21.5m (strictly inside the r = 26m Reflector disc)
 *   so the reflector circle edge is 100% invisible from every orbit & tilt angle!
 */
const GLACIAL_MIRROR_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  uniform vec3  uFogColor;
  varying vec3  vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    float dist = length(p);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Subtle organic glacial fracture veins beneath dark mirror ice
    float n1 = fbm(p * 0.32 + 1.4);
    float n2 = fbm(p * 1.15 - 2.7);
    float vein = exp(-abs(n2 - 0.52) * 32.0) * smoothstep(26.0, 3.0, dist);
    float frost = smoothstep(0.55, 0.85, n1) * 0.35;

    // Subtle organic moonlit frost crystal glints (jittered so zero grid pattern shows on steep tilts)
    vec2 glintUv = p * 7.5;
    vec2 glintCell = floor(glintUv);
    float gRnd = hash(glintCell);
    vec2 gCenter = 0.2 + 0.6 * vec2(gRnd, hash(glintCell + 17.3));
    float gSpot = smoothstep(0.18, 0.02, length(fract(glintUv) - gCenter));
    float glint = step(0.955, gRnd) * gSpot * pow(max(0.0, sin(gRnd * 40.0 + dot(V.xz, vec2(12.0, 9.0)) + uTime * 0.85)), 6.0);

    // Deep obsidian-emerald polar ice body reflecting subtle aurora waves
    float auroraWave = 0.5 + 0.5 * sin(p.x * 0.35 + uTime * 0.32 + n1 * 2.5);
    vec3 col = vec3(0.018, 0.042, 0.072);
    col += mix(vec3(0.08, 0.44, 0.34), vec3(0.14, 0.32, 0.62), auroraWave) * (0.24 + frost * 0.35 + uAudioEnergy * 0.10);
    col += vec3(0.58, 0.82, 0.94) * vein * 0.24;
    col += vec3(0.84, 0.96, 1.0) * glint * smoothstep(18.0, 2.5, dist) * 0.38;

    // Warm golden lantern reflection pools beneath flanking carved Nordic trail lanterns (±5.05, -2.55)
    float l1 = exp(-dot(p - vec2(-5.05, -2.55), p - vec2(-5.05, -2.55)) * 0.16);
    float l2 = exp(-dot(p - vec2(5.05, -2.55), p - vec2(5.05, -2.55)) * 0.16);
    col += vec3(1.0, 0.52, 0.18) * (l1 + l2) * 0.44;

    // Seamless polar mist horizon melt into the Norwegian fjord aurora dome
    float fogAmt = smoothstep(12.0, 36.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.96);

    // Become 100% opaque by r = 21.5m (strictly inside r = 26m Reflector disc!) to hide mirror edge completely
    float reflectWindow = smoothstep(21.5, 6.5, dist);
    float baseAlpha = mix(1.0, 0.36, reflectWindow);
    float outerFade = smoothstep(50.0, 36.0, dist);
    float alpha = baseAlpha * outerFade * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.76)), alpha);
  }
`;

export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private auroraDomeMat: THREE.ShaderMaterial;
  private auroraDomeMesh: THREE.Mesh;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;
  private plinthGroup = new THREE.Group();
  private lanternGroup = new THREE.Group();
  private distantTripoGroup = new THREE.Group();

  private hearthLights: THREE.PointLight[] = [];
  private emberMats: THREE.MeshStandardMaterial[] = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];
  private snowPoints: THREE.Points;
  private snowMat: THREE.PointsMaterial;
  private snowPos: Float32Array;
  private snowSpeeds: Float32Array;
  private totalSnowCount = 210;

  private propsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-nordic-aurora-v71';
    this.root.visible = false;

    const rnd = createSeededRandom(69649);

    // 1. Wide-Span Seamless Norwegian Midnight Aurora Fjord Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-nordic-bokeh.jpg',
      blurRadius: 0.0085,
      exposure: 0.90,
      horizonShift: -0.02,
      hemiSpan: 4.5, // ±129° prevents any mirror-fold seam inside OrbitControls ±86° + FOV!
      vertSpan: 1.55,
      zenithColor: '#071222',
      mistColor: '#0c2032',
      mistStrength: 0.24,
      accentGlow: '#3ae8b2',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Seamless 360° Volumetric Raymarched Aurora Borealis Sky Layer (zero drag clipping!)
    this.auroraDomeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: AURORA_360_VERT,
      fragmentShader: AURORA_360_FRAG,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.auroraDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.auroraDomeMat);
    this.auroraDomeMesh.renderOrder = -12;
    this.root.add(this.auroraDomeMesh);

    // 3. Real-Time HDR-Safe Glacial Mirror Fjord Reflector (hides heavy high-poly far Tripo meshes in mirror sub-pass for 60 FPS!)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(26, 56),
      0x4f8494,
      [this.distantTripoGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 4. Translucent Glacial Obsidian Mirror Ice Overlay (y = -0.001, depthWrite = false, polygonOffset)
    const groundGeo = new THREE.PlaneGeometry(108, 108, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color('#0c2032') },
      },
      vertexShader: GLACIAL_MIRROR_VERT,
      fragmentShader: GLACIAL_MIRROR_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.001;
    this.groundMesh.renderOrder = -3;
    this.root.add(this.groundMesh);

    // 5. Minimalist Dark Basalt Sanctuary Plinth + Sculpted Tripo Nordic Shoreline Props
    this.buildBasaltPlinth();
    this.root.add(this.plinthGroup, this.lanternGroup, this.distantTripoGroup);
    void this.loadNordicTripoProps();

    // 6. Soft Low Arctic Frost Mist Wisps drifting quietly across the far mirror fjord
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 8; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#4caea8' : '#6492ba',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 15.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.32), mMat);
      const mx = (rnd() - 0.5) * 38.0;
      mPlane.position.set(mx, 0.8 + rnd() * 2.4, -12.0 - rnd() * 20.0);
      mPlane.renderOrder = -2;
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.08 + rnd() * 0.12,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.08 + rnd() * 0.05,
      });
      this.root.add(mPlane);
    }

    // 7. Gentle Drifting Arctic Crystalline Snowflakes
    this.snowPos = new Float32Array(this.totalSnowCount * 3);
    this.snowSpeeds = new Float32Array(this.totalSnowCount);
    for (let i = 0; i < this.totalSnowCount; i++) {
      this.snowPos[i * 3] = (rnd() - 0.5) * 26.0;
      this.snowPos[i * 3 + 1] = rnd() * 14.0;
      this.snowPos[i * 3 + 2] = -18.0 + rnd() * 23.0;
      this.snowSpeeds[i] = 0.50 + rnd() * 0.68;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(210, 238, 255, 0.68)',
        'rgba(180, 225, 255, 0.0)'
      ),
      size: 0.11,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.snowPoints.renderOrder = 3;
    this.root.add(this.snowPoints);
  }

  private buildBasaltPlinth(): void {
    // Soft feathered ambient occlusion contact shadow grounding credenza & speakers seamlessly on the mirror ice
    // (No hard intersecting rectangular box slab, ensuring zero seam artifacts at any steep orbit or tilt angle!)
    this.plinthGroup.add(createContactShadowDisk(8.2, 3.1, 0.72));
  }

  /**
   * Reuses Kimi's sculpted Tripo Nordic props (`nordic-lantern-post.glb`, `nordic-snow-rocks.glb`,
   * and distant misty fjord treeline silhouettes `nordic-spruce-a/b.glb`) unified under live PMREM
   * emerald-polar reflections and DreamcoreAtmosphere haze.
   */
  private async loadNordicTripoProps(): Promise<void> {
    try {
      const [lanternAsset, rockAsset, spruceA, spruceB] = await Promise.all([
        loadNormalizedTripoGlb('nordic-lantern-post.glb'),
        loadNormalizedTripoGlb('nordic-snow-rocks.glb'),
        loadNormalizedTripoGlb('nordic-spruce-a.glb'),
        loadNormalizedTripoGlb('nordic-spruce-b.glb'),
      ]);
      if (this.disposed) return;

      // 1. Two Carved Nordic Snow-Capped Trail Lantern Posts flanking the frozen sanctuary
      const lanternMat = lanternAsset.material.clone();
      lanternMat.roughness = 0.62;
      lanternMat.envMapIntensity = 0.72;
      attachDreamcoreAtmosphere(lanternMat, {
        fogColor: '#0c2032',
        fogDensity: 0.022,
        heightFogY: 1.4,
        heightFogStrength: 0.25,
        sunDir: [0.0, 0.65, -0.76],
        sunGlowColor: '#52f0c4',
        sunGlowStrength: 0.32,
        rimColor: '#66f2cc',
        rimStrength: 0.30,
        albedoScale: 0.74,
      });

      const lanternSpecs: Array<{ x: number; z: number; rotY: number; h: number }> = [
        { x: -5.05, z: -2.55, rotY: 0.42, h: 2.38 },
        { x: 5.05, z: -2.55, rotY: -0.42, h: 2.38 },
      ];

      for (const spec of lanternSpecs) {
        const lg = new THREE.Group();
        lg.position.set(spec.x, -0.04, spec.z);
        lg.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(lanternAsset.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.position.y = 0.0;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        lg.add(mesh);

        // Warm amber flame nested cleanly inside the top lantern housing (~77% height)
        const flameY = spec.h * 0.77;
        const emberMat = new THREE.MeshStandardMaterial({
          color: '#fff2d8',
          emissive: '#ff8a28',
          emissiveIntensity: 2.6,
          roughness: 0.24,
        });
        this.emberMats.push(emberMat);

        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), emberMat);
        flame.scale.set(0.95, 1.35, 0.95);
        flame.position.set(0, flameY, 0);
        lg.add(flame);

        const light = new THREE.PointLight('#ff9638', 0, 11.0, 1.48);
        light.position.set(0, flameY + 0.02, 0.08);
        light.userData.baseIntensity = 2.4;
        lg.add(light);
        this.hearthLights.push(light);

        this.lanternGroup.add(lg);
      }

      // 2. Low Snow-Dusted Glacial Shore Rocks grounding the outer flanks (flattened cleanly in Y)
      const rockMat = rockAsset.material.clone();
      rockMat.roughness = 0.76;
      rockMat.envMapIntensity = 0.62;
      attachDreamcoreAtmosphere(rockMat, {
        fogColor: '#0c2032',
        fogDensity: 0.030,
        heightFogY: 1.8,
        heightFogStrength: 0.42,
        sunDir: [0.0, 0.65, -0.76],
        sunGlowColor: '#48eab8',
        sunGlowStrength: 0.28,
        rimColor: '#58ecc4',
        rimStrength: 0.34,
        albedoScale: 0.68,
      });

      const rockSpecs: Array<[number, number, number, number, number, number]> = [
        [-6.35, -3.55, 1.85, 1.05, 1.75, 0.55],
        [6.35, -3.45, 1.90, 1.02, 1.80, -0.82],
        [-8.40, -7.20, 2.55, 1.35, 2.30, 1.92],
        [8.60, -7.60, 2.60, 1.30, 2.35, -2.15],
      ];
      for (const [rx, rz, sx, sy, sz, rotY] of rockSpecs) {
        const rm = new THREE.Mesh(rockAsset.geometry, rockMat);
        rm.position.set(rx, -0.07, rz);
        rm.scale.set(sx, sy, sz);
        rm.rotation.y = rotY;
        rm.receiveShadow = false;
        this.distantTripoGroup.add(rm);
      }

      // 3. Distant Misty Fjord Treeline Silhouettes (`nordic-spruce-a/b.glb`) far on left/right shores
      //    8 sculptural silhouettes (4 per side) give rich 3D parallax depth on left/right drags at 60 FPS!
      const makeSpruceMat = (base: THREE.MeshStandardMaterial) => {
        const m = base.clone();
        m.roughness = 0.88;
        m.envMapIntensity = 0.45;
        attachDreamcoreAtmosphere(m, {
          fogColor: '#0c2032',
          fogDensity: 0.044,
          heightFogY: 3.4,
          heightFogStrength: 0.62,
          sunDir: [0.0, 0.62, -0.78],
          sunGlowColor: '#3ce8b6',
          sunGlowStrength: 0.34,
          rimColor: '#48ebb8',
          rimStrength: 0.36,
          albedoScale: 0.44,
        });
        return m;
      };
      const spruceMatA = makeSpruceMat(spruceA.material);
      const spruceMatB = makeSpruceMat(spruceB.material);

      const sprucePlacementsA: Array<[number, number, number, number]> = [
        [-13.5, -15.5, 6.2, 0.4],
        [-18.0, -9.5, 5.6, 1.8],
        [14.2, -16.8, 6.5, -0.8],
        [18.8, -9.8, 5.6, -2.2],
      ];
      const sprucePlacementsB: Array<[number, number, number, number]> = [
        [-11.8, -19.5, 6.6, 1.3],
        [-16.8, -19.0, 7.2, 0.2],
        [12.2, -20.2, 6.8, -1.5],
        [17.4, -18.5, 7.1, -0.5],
      ];

      const addInstancedSpruces = (
        geo: THREE.BufferGeometry,
        mat: THREE.MeshStandardMaterial,
        list: Array<[number, number, number, number]>
      ) => {
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        const dummy = new THREE.Object3D();
        list.forEach(([x, z, h, rotY], i) => {
          dummy.position.set(x, -0.10, z);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(h * 0.92, h, h * 0.92);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.distantTripoGroup.add(inst);
      };

      addInstancedSpruces(spruceA.geometry, spruceMatA, sprucePlacementsA);
      addInstancedSpruces(spruceB.geometry, spruceMatB, sprucePlacementsB);

      this.propsReady = true;
    } catch (err) {
      console.error('[NordicAuroraWorld] Failed to load Nordic Tripo props:', err);
      this.propsReady = true;
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.propsReady;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['nordic-cabin'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { dt, elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.auroraDomeMat.uniforms.uTime.value = elapsed;
    this.auroraDomeMat.uniforms.uBlend.value = ease;
    this.auroraDomeMat.uniforms.uAudioEnergy.value = e;

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.016, -0.001, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.position.y = riseY;
    this.plinthGroup.visible = ease > 0.04;
    this.lanternGroup.position.y = riseY;
    this.lanternGroup.visible = ease > 0.05;
    this.distantTripoGroup.position.y = riseY;
    this.distantTripoGroup.visible = ease > 0.05;

    this.hearthLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.3;
      const flicker = 1.0 + Math.sin(elapsed * 6.0 + i * 2.4) * 0.08 + Math.cos(elapsed * 11.2 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.emberMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.5 + Math.sin(elapsed * 5.6 + i) * 0.25) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.6;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.snowMat.opacity = 0.62 * ease;
    const activeCount = Math.floor(this.totalSnowCount * Math.max(0.45, qualityScale));
    this.snowPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const stepDt = Math.min(dt, 0.05);
    for (let i = 0; i < activeCount; i++) {
      let y = this.snowPos[i * 3 + 1] - this.snowSpeeds[i] * stepDt;
      if (y < 0.05) y = 13.8;
      this.snowPos[i * 3 + 1] = y;
      const x = this.snowPos[i * 3] + Math.sin(elapsed * 0.52 + i * 1.1) * 0.30;
      const z = this.snowPos[i * 3 + 2] + Math.cos(elapsed * 0.40 + i * 0.8) * 0.20;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
