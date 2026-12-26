import * as THREE from 'three';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import { attachDreamcoreAtmosphere } from './DreamcoreAtmosphere';
import {
  createMistCloudTexture,
  createSeededRandom,
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector, loadNormalizedTripoGlb } from './TripoAssetLoader';

const AURORA_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_SKY_FRAG = /* glsl */ `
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
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBlend <= 0.002) discard;
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.15, 1.0);
    float az = atan(dir.x, -dir.z);

    // Deep starry Arctic midnight sky dome (3D volumetric aurora ribbons float in front of this!)
    vec3 horizonHaze = vec3(0.048, 0.145, 0.215);
    vec3 midSky = vec3(0.020, 0.052, 0.115);
    vec3 zenith = vec3(0.008, 0.016, 0.042);

    vec3 col = mix(horizonHaze, midSky, smoothstep(-0.04, 0.30, h));
    col = mix(col, zenith, smoothstep(0.26, 0.88, h));

    // Crisp multi-magnitude twinkling Arctic starfield
    if (dir.y > 0.04) {
      vec2 sUv = dir.xz / (dir.y + 0.22);
      vec2 grid1 = floor(sUv * 125.0);
      vec2 gv1 = fract(sUv * 125.0) - 0.5;
      float r1 = hash(grid1);
      if (r1 > 0.985) {
        float tw = 0.62 + 0.38 * sin(uTime * (2.0 + r1 * 4.0) + r1 * 80.0);
        float star = smoothstep(0.24, 0.02, length(gv1)) * tw * smoothstep(0.04, 0.24, dir.y);
        col += mix(vec3(0.76, 0.90, 1.0), vec3(1.0, 0.96, 0.88), fract(r1 * 37.0)) * star * 0.95;
      }
    }

    // Soft emerald-teal polar horizon mist melting distant spruces seamlessly
    float mist = fbm(vec2(az * 2.8 - uTime * 0.016, h * 5.2 + 1.5));
    float horizonBand = exp(-pow((h - 0.04) / 0.20, 2.0));
    col += vec3(0.11, 0.34, 0.36) * horizonBand * (0.28 + mist * 0.24 + uAudioEnergy * 0.08);

    col = min(col, vec3(0.84));
    gl_FragColor = vec4(col, uBlend);
  }
`;

/**
 * True 3D Volumetric Flowing Aurora Borealis Silk Curtain Ribbon Shader!
 * Sweeps physically across the Arctic sky above the frozen fjord & reflects vividly in the ice!
 */
const AURORA_RIBBON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    // Undulating magnetic-field ribbon wave drifting across the Arctic sky
    float sway = sin(uv.x * 6.5 + uTime * 0.38 + uSeed) * 1.45
               + cos(uv.x * 12.0 - uTime * 0.26 + uSeed * 2.1) * 0.55;
    pos.z += sway * (0.35 + 0.65 * uv.y);
    pos.y += sin(uv.x * 4.5 - uTime * 0.22 + uSeed) * 0.65 * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const AURORA_RIBBON_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  uniform float uSeed;
  varying vec2 vUv;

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

  void main() {
    if (uBlend <= 0.002) discard;

    // Fine vertical shimmering geomagnetic plasma rays dancing along the 3D curtain
    float ray1 = noise(vec2(vUv.x * 26.0 + uTime * 0.24 + uSeed, vUv.y * 1.6 - uTime * 0.08));
    float ray2 = noise(vec2(vUv.x * 58.0 - uTime * 0.32 + uSeed * 1.7, vUv.y * 2.4));
    float rays = pow(clamp(ray1 * 0.68 + ray2 * 0.42, 0.0, 1.0), 1.65);

    // Sharp luminous lower emission edge tapering gracefully upward into starry violet mist
    float vertProfile = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.65);
    float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);

    // Authentic Aurora Borealis vertical atomic-oxygen/nitrogen spectral gradient:
    // Vivid emerald green base -> luminous arctic cyan -> dreamy violet-magenta upper fringe!
    vec3 emerald = vec3(0.12, 1.0, 0.56);
    vec3 cyan    = vec3(0.10, 0.78, 0.96);
    vec3 violet  = vec3(0.64, 0.26, 0.96);
    vec3 col = mix(emerald, cyan, smoothstep(0.12, 0.52, vUv.y));
    col = mix(col, violet, smoothstep(0.46, 0.88, vUv.y));

    float energy = 0.88 + uAudioEnergy * 0.34;
    float alpha = vertProfile * edgeFade * (0.28 + rays * 0.82) * 0.54 * energy * uBlend;
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(col * (1.05 + rays * 0.45), alpha);
  }
`;

const SNOW_FJORD_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SNOW_FJORD_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  uniform vec3 uFogColor;
  varying vec3 vWorldPos;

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

    // Wide tranquil frozen mirror fjord winding from around the credenza out beneath the 3D Aurora!
    float shoreNoise = (fbm(p * 0.24 + 2.3) - 0.5) * 2.4;
    float islandIce = smoothstep(7.0 + shoreNoise, 4.0 + shoreNoise * 0.5, dist);
    float rearFjord = smoothstep(6.6 + shoreNoise * 0.9, 2.8, abs(p.x + sin(p.y * 0.12) * 1.4))
                    * smoothstep(1.2, -2.8, p.y)
                    * smoothstep(-28.0, -10.0, p.y);
    float iceMask = clamp(max(islandIce, rearFjord), 0.0, 1.0);

    // Deep moonlit Arctic powder snow (rich cool twilight contrast, NOT harsh flat white!)
    float drift1 = fbm(p * 0.34);
    float drift2 = noise(p * 1.5 + 3.1);
    vec3 snowShadow = vec3(0.075, 0.145, 0.24);
    vec3 snowLit = vec3(0.36, 0.52, 0.66);
    vec3 snowCol = mix(snowShadow, snowLit, smoothstep(0.22, 0.78, drift1 * 0.75 + drift2 * 0.25));
    snowCol += vec3(0.06, 0.28, 0.22) * (0.48 + 0.32 * sin(uTime * 0.38 + p.x * 0.14));

    // Delicate crystalline snow glints
    vec2 glintCell = floor(p * 13.0);
    float gRnd = hash(glintCell);
    float glint = step(0.976, gRnd) * pow(max(0.0, sin(gRnd * 40.0 + dot(V.xz, vec2(16.0, 12.0)) + uTime * 1.0)), 10.0);
    snowCol += vec3(0.86, 0.96, 1.0) * glint * smoothstep(20.0, 3.0, dist) * 0.72;

    // Dark mirror ice fjord reflecting vibrant emerald/cyan Aurora shimmer
    float iceRip = noise(p * 1.8 + vec2(uTime * 0.06, 0.0));
    float auroraWave = 0.5 + 0.5 * sin(p.x * 0.38 + uTime * 0.34 + iceRip * 2.2);
    vec3 iceCol = vec3(0.022, 0.056, 0.095)
                + mix(vec3(0.08, 0.52, 0.38), vec3(0.14, 0.36, 0.64), auroraWave) * (0.34 + uAudioEnergy * 0.12);

    vec3 col = mix(snowCol, iceCol, iceMask);

    // Warm crackling hearth-lantern spill onto snow & ice around the 3 Tripo Nordic trail lanterns
    float l1 = exp(-dot(p - vec2(-5.25, -2.75), p - vec2(-5.25, -2.75)) * 0.15);
    float l2 = exp(-dot(p - vec2(5.25, -2.75), p - vec2(5.25, -2.75)) * 0.15);
    float l3 = exp(-dot(p - vec2(-5.4, -12.0), p - vec2(-5.4, -12.0)) * 0.12);
    col += vec3(1.0, 0.52, 0.18) * (l1 * 0.44 + l2 * 0.44 + l3 * 0.24);

    // Grounding shadow directly under walnut credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.3, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.46, underShelf);

    float fogFactor = 1.0 - exp(-pow(max(0.0, dist - 8.5) * 0.044, 1.25));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.95));

    float alpha = mix(0.97, 0.42, iceMask * 0.90) * smoothstep(48.0, 34.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.82)), alpha);
  }
`;

/**
 * Nordic Aurora Dreamworld (v6.2 — True 3D Volumetric Aurora Ribbons + Misty Snow Fjord):
 * - 4 sweeping 3D undulating Aurora Borealis silk-curtain meshes floating high over the fjord
 *   and reflecting vividly onto the real-time HDR-safe frozen ice mirror!
 * - Pushes snow-laden Tripo spruces & snow rocks deeper into layered polar mist (`x = ±8.6..±22`)
 *   with cool aurora-teal rim light so silhouettes feel majestic & dreamy instead of chunky close-up clay!
 * - Warm hearth-orange `nordic-lantern-post.glb` trail lanterns provide dramatic Nordic warm-vs-cold cinema!
 */
export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group();
  private tripoForestGroup = new THREE.Group();
  private auroraGroup = new THREE.Group();

  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;

  private auroraMats: THREE.ShaderMaterial[] = [];
  private windUniform = { value: 0 };
  private lanternLights: THREE.PointLight[] = [];
  private lanternFlameMats: THREE.MeshStandardMaterial[] = [];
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
  private totalSnowCount = 240;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-nordic-aurora-v62';
    this.root.visible = false;

    const rnd = createSeededRandom(69649);

    // 1. Starry Deep-Arctic Midnight Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: AURORA_SKY_VERT,
      fragmentShader: AURORA_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(74, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. 4 True 3D Volumetric Flowing Aurora Borealis Silk Curtain Meshes (reflected in the fjord!)
    this.buildVolumetricAuroraRibbons();
    this.root.add(this.auroraGroup);

    // 3. Real-Time Physical HDR-Safe Frozen Mirror Fjord Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(24, 40),
      0x4e8694,
      [this.tripoForestGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 4. Crystalline Powder Snow & Mirror Fjord Overlay (y = -0.003)
    const groundGeo = new THREE.PlaneGeometry(94, 94, 32, 32);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['nordic-cabin'].fogColor) },
      },
      vertexShader: SNOW_FJORD_VERT,
      fragmentShader: SNOW_FJORD_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    this.tripoHeroGroup.name = 'tripo-nordic-hero-props';
    this.tripoForestGroup.name = 'tripo-nordic-spruce-forest';
    this.root.add(this.tripoHeroGroup, this.tripoForestGroup);

    // 5. Layered Hazy Arctic Polar Snow-Mist Ribbons behind z < -9.0
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 12; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#50b0ac' : '#6492ba',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 13.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 36.0;
      mPlane.position.set(mx, 1.3 + rnd() * 3.8, -9.5 - rnd() * 18.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.1 + rnd() * 0.14,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.14 + rnd() * 0.08,
      });
      this.root.add(mPlane);
    }

    // 6. Gentle Drifting Arctic Snowflakes
    this.snowPos = new Float32Array(this.totalSnowCount * 3);
    this.snowSpeeds = new Float32Array(this.totalSnowCount);
    for (let i = 0; i < this.totalSnowCount; i++) {
      this.snowPos[i * 3] = (rnd() - 0.5) * 26.0;
      this.snowPos[i * 3 + 1] = rnd() * 14.0;
      this.snowPos[i * 3 + 2] = -18.0 + rnd() * 23.0;
      this.snowSpeeds[i] = 0.55 + rnd() * 0.72;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(210, 238, 255, 0.70)',
        'rgba(180, 225, 255, 0.0)'
      ),
      size: 0.12,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.root.add(this.snowPoints);

    // 7. Load Kimi's 4 Tripo PBR Nordic Assets
    void this.populateTripoAssets();
  }

  private buildVolumetricAuroraRibbons(): void {
    const ribbonSpecs: Array<{
      points: THREE.Vector3[];
      height: number;
      seed: number;
    }> = [
      // Sweeping main emerald-violet silk curtain arching dramatically across the upper fjord sky!
      {
        points: [
          new THREE.Vector3(-28, 7.6, -24),
          new THREE.Vector3(-12, 8.8, -28),
          new THREE.Vector3(3, 8.0, -25),
          new THREE.Vector3(18, 9.2, -29),
          new THREE.Vector3(32, 7.8, -24),
        ],
        height: 11.5,
        seed: 0.4,
      },
      // Secondary high curtain weaving slightly behind for rich 3D parallax depth
      {
        points: [
          new THREE.Vector3(-32, 9.4, -34),
          new THREE.Vector3(-10, 10.6, -30),
          new THREE.Vector3(8, 9.8, -35),
          new THREE.Vector3(28, 10.8, -31),
        ],
        height: 13.0,
        seed: 2.3,
      },
      // Subtle angled side aurora veil curving overhead left
      {
        points: [
          new THREE.Vector3(-24, 9.0, -14),
          new THREE.Vector3(-14, 10.2, -21),
          new THREE.Vector3(-2, 10.8, -27),
          new THREE.Vector3(12, 10.0, -32),
        ],
        height: 10.5,
        seed: 4.5,
      },
    ];

    for (const spec of ribbonSpecs) {
      const curve = new THREE.CatmullRomCurve3(spec.points);
      const segU = 64;
      const segV = 8;
      const positions = new Float32Array((segU + 1) * (segV + 1) * 3);
      const uvs = new Float32Array((segU + 1) * (segV + 1) * 2);
      const indices: number[] = [];

      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const basePt = curve.getPoint(u);
        for (let iv = 0; iv <= segV; iv++) {
          const v = iv / segV;
          const idx = iu * (segV + 1) + iv;
          positions[idx * 3] = basePt.x;
          positions[idx * 3 + 1] = basePt.y + v * spec.height;
          positions[idx * 3 + 2] = basePt.z - v * 2.2;
          uvs[idx * 2] = u;
          uvs[idx * 2 + 1] = v;
        }
      }
      for (let iu = 0; iu < segU; iu++) {
        for (let iv = 0; iv < segV; iv++) {
          const a = iu * (segV + 1) + iv;
          const b = (iu + 1) * (segV + 1) + iv;
          const c = (iu + 1) * (segV + 1) + (iv + 1);
          const d = iu * (segV + 1) + (iv + 1);
          indices.push(a, b, d, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(indices);

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uAudioEnergy: { value: 0 },
          uSeed: { value: spec.seed },
        },
        vertexShader: AURORA_RIBBON_VERT,
        fragmentShader: AURORA_RIBBON_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.auroraMats.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = -6;
      this.auroraGroup.add(mesh);
    }
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [spruceA, spruceB, lanternPost, snowRocks] = await Promise.all([
        loadNormalizedTripoGlb('nordic-spruce-a.glb'),
        loadNormalizedTripoGlb('nordic-spruce-b.glb'),
        loadNormalizedTripoGlb('nordic-lantern-post.glb'),
        loadNormalizedTripoGlb('nordic-snow-rocks.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 3 Dark Timber Snow-Capped Nordic Trail Lantern Posts ---
      const lanternMat = lanternPost.material.clone();
      lanternMat.roughness = 0.78;
      lanternMat.envMapIntensity = 0.34;
      attachDreamcoreAtmosphere(lanternMat, {
        fogColor: '#0b2234',
        fogDensity: 0.026,
        heightFogY: 2.0,
        heightFogStrength: 0.34,
        sunDir: [0.15, 0.65, -0.74],
        sunGlowColor: '#48eab8',
        sunGlowStrength: 0.32,
        rimColor: '#66f0c8',
        rimStrength: 0.28,
        albedoScale: 0.84,
      });

      const lanternSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: -5.25, z: -2.75, h: 2.72, rotY: 0.38, lightPower: 2.9 },
        { x: 5.25, z: -2.75, h: 2.72, rotY: -0.38, lightPower: 2.9 },
        { x: -5.4, z: -12.0, h: 2.45, rotY: 0.52, lightPower: 1.9 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.075, 14, 12);
      for (const spec of lanternSpecs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, -0.04, spec.z);
        lGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(lanternPost.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        const flameY = spec.h * 0.79;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff2d2',
          emissive: '#ff8a24',
          emissiveIntensity: 2.7,
          roughness: 0.24,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.32, 0.85);
        flame.position.set(0, flameY, 0);
        lGroup.add(flame);

        const light = new THREE.PointLight('#ff9234', 0, 12.5, 1.38);
        light.position.set(0, flameY + 0.03, 0.06);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lanternLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Snow-Blanketed Nordic Granite Boulders lining the misty fjord shores ---
      const rockMat = snowRocks.material.clone();
      rockMat.roughness = 0.84;
      rockMat.envMapIntensity = 0.28;
      attachDreamcoreAtmosphere(rockMat, {
        fogColor: '#0c2436',
        fogDensity: 0.030,
        heightFogY: 2.2,
        heightFogStrength: 0.48,
        sunDir: [0.15, 0.65, -0.74],
        sunGlowColor: '#40e6b6',
        sunGlowStrength: 0.44,
        rimColor: '#66f2cc',
        rimStrength: 0.36,
        albedoScale: 0.72,
      });

      const rockPlacements: Array<[number, number, number, number]> = [
        [-6.4, -4.8, 1.5, 0.5],
        [-8.2, -1.8, 1.72, 1.8],
        [-7.4, -9.2, 1.95, 3.1],
        [-9.8, -14.0, 2.35, 0.9],
        [-5.6, -16.8, 1.85, 2.4],
        [6.4, -4.6, 1.52, -0.7],
        [8.4, -2.0, 1.68, -2.0],
        [7.6, -9.6, 1.95, 1.4],
        [10.0, -14.6, 2.4, 3.6],
        [5.8, -17.4, 1.8, -1.2],
      ];

      const rockInst = new THREE.InstancedMesh(snowRocks.geometry, rockMat, rockPlacements.length);
      rockPlacements.forEach(([x, z, s, rotY], i) => {
        dummy.position.set(x, -0.1, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(s * 1.15, s * 0.80, s * 1.1);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      rockInst.receiveShadow = true;
      this.tripoHeroGroup.add(rockInst);

      // --- C. Layered Misty Nordic Spruce Valley A & B (pushed wider into polar haze for majestic silhouettes!) ---
      const spruceAMat = spruceA.material.clone();
      spruceAMat.roughness = 0.80;
      spruceAMat.envMapIntensity = 0.24;
      attachDreamcoreAtmosphere(spruceAMat, {
        fogColor: '#0c2436',
        fogDensity: 0.034,
        heightFogY: 3.0,
        heightFogStrength: 0.56,
        sunDir: [0.12, 0.65, -0.75],
        sunGlowColor: '#3ce4b2',
        sunGlowStrength: 0.50,
        rimColor: '#56f2c8',
        rimStrength: 0.42,
        albedoScale: 0.68,
        windTimeUniform: this.windUniform,
        windAmp: 0.016,
      });

      const spruceBMat = spruceB.material.clone();
      spruceBMat.roughness = 0.80;
      spruceBMat.envMapIntensity = 0.24;
      attachDreamcoreAtmosphere(spruceBMat, {
        fogColor: '#0c2436',
        fogDensity: 0.034,
        heightFogY: 3.0,
        heightFogStrength: 0.56,
        sunDir: [0.12, 0.65, -0.75],
        sunGlowColor: '#3ce4b2',
        sunGlowStrength: 0.50,
        rimColor: '#56f2c8',
        rimStrength: 0.42,
        albedoScale: 0.68,
        windTimeUniform: this.windUniform,
        windAmp: 0.018,
      });

      // Pushed back to x = ±8.6..±20 so the glowing 3D Aurora & mirror fjord dominate the horizon!
      const spruceAPlacements: Array<[number, number, number, number]> = [
        [-8.6, -3.2, 8.4, 0.4],
        [-10.8, -6.8, 9.8, 1.7],
        [-8.8, -11.4, 9.2, 2.9],
        [-13.4, -10.2, 11.0, 0.8],
        [-15.2, -4.4, 9.8, 3.5],
        [-14.2, -16.4, 11.8, 1.2],
        [-10.4, -19.2, 10.6, 4.1],
        [-17.4, -11.8, 11.4, 2.3],
        [8.8, -3.4, 8.6, -0.5],
        [11.0, -7.2, 10.0, -1.8],
        [9.0, -11.8, 9.4, -2.7],
        [13.6, -10.6, 11.2, -0.9],
        [15.4, -4.6, 10.0, -3.4],
        [14.4, -16.8, 12.0, -1.4],
        [10.6, -19.8, 10.4, -4.0],
        [17.6, -12.2, 11.4, -2.2],
      ];

      const spruceAInst = new THREE.InstancedMesh(
        spruceA.geometry,
        spruceAMat,
        spruceAPlacements.length
      );
      spruceAPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.1, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        spruceAInst.setMatrixAt(i, dummy.matrix);
      });
      spruceAInst.instanceMatrix.needsUpdate = true;
      this.tripoForestGroup.add(spruceAInst);

      const spruceBPlacements: Array<[number, number, number, number]> = [
        [-9.8, -8.4, 8.8, 1.1],
        [-12.2, -3.2, 9.2, 2.4],
        [-11.8, -14.2, 10.4, 3.8],
        [-16.4, -16.8, 11.6, 0.5],
        [-7.6, -21.8, 10.2, 1.9],
        [-18.6, -7.2, 10.4, 4.5],
        [10.0, -8.8, 9.0, -1.2],
        [12.4, -3.4, 9.4, -2.5],
        [12.0, -14.6, 10.4, -3.6],
        [16.6, -17.2, 11.8, -0.6],
        [7.8, -22.2, 10.0, -2.0],
        [18.8, -7.4, 10.4, -4.4],
      ];

      const spruceBInst = new THREE.InstancedMesh(
        spruceB.geometry,
        spruceBMat,
        spruceBPlacements.length
      );
      spruceBPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.08, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        spruceBInst.setMatrixAt(i, dummy.matrix);
      });
      spruceBInst.instanceMatrix.needsUpdate = true;
      this.tripoForestGroup.add(spruceBInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[NordicAuroraWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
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

    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uBlend.value = ease;
    this.skyMat.uniforms.uAudioEnergy.value = e;

    for (const am of this.auroraMats) {
      am.uniforms.uTime.value = elapsed;
      am.uniforms.uBlend.value = ease;
      am.uniforms.uAudioEnergy.value = e;
    }

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoForestGroup.position.y = riseY;
    this.tripoForestGroup.visible = ease > 0.05;

    this.windUniform.value = elapsed;

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.6;
      const flicker =
        1.0 + Math.sin(elapsed * 5.8 + i * 2.4) * 0.08 + Math.cos(elapsed * 10.8 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.6 + Math.sin(elapsed * 5.4 + i) * 0.25) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.6;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.snowMat.opacity = 0.66 * ease;
    const activeCount = Math.floor(this.totalSnowCount * Math.max(0.45, qualityScale));
    this.snowPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const stepDt = Math.min(dt, 0.05);
    for (let i = 0; i < activeCount; i++) {
      let y = this.snowPos[i * 3 + 1] - this.snowSpeeds[i] * stepDt;
      if (y < 0.05) y = 13.8;
      this.snowPos[i * 3 + 1] = y;
      const x = this.snowPos[i * 3] + Math.sin(elapsed * 0.55 + i * 1.1) * 0.32;
      const z = this.snowPos[i * 3 + 2] + Math.cos(elapsed * 0.42 + i * 0.8) * 0.22;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
