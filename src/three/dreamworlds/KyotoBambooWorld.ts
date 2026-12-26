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

const KYOTO_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const KYOTO_SKY_FRAG = /* glsl */ `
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
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBlend <= 0.002) discard;
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.15, 1.0);
    float az = atan(dir.x, -dir.z);

    // Pure ethereal Arashiyama morning-mist sky dome (zero flat background photos!)
    vec3 deepForest = vec3(0.062, 0.138, 0.098);
    vec3 jadeMist = vec3(0.155, 0.285, 0.210);
    vec3 sunlitHaze = vec3(0.35, 0.50, 0.39);
    vec3 paleCeladon = vec3(0.58, 0.72, 0.62);

    vec3 col = mix(deepForest, jadeMist, smoothstep(-0.06, 0.16, h));
    col = mix(col, sunlitHaze, smoothstep(0.12, 0.44, h));
    col = mix(col, paleCeladon, smoothstep(0.38, 0.90, h));

    // Soft diffused morning golden sun filtering through upper-right bamboo mist
    vec3 sunDir = normalize(vec3(0.42, 0.48, -0.77));
    float sunDot = max(0.0, dot(dir, sunDir));
    float sunGlow = pow(sunDot, 4.0) * 0.30 + pow(sunDot, 16.0) * 0.26;
    col += vec3(0.98, 0.89, 0.66) * sunGlow * (0.92 + uAudioEnergy * 0.12);

    // Silky low-lying morning mist veil blurring distant bamboo groves effortlessly
    float mist1 = fbm(vec2(az * 2.6 - uTime * 0.020, h * 5.2 + 1.4));
    float mist2 = fbm(vec2(az * 5.4 + uTime * 0.014, h * 8.0 + 3.7));
    float horizonBand = exp(-pow((h - 0.05) / 0.21, 2.0));
    col += vec3(0.36, 0.54, 0.43) * horizonBand * (0.28 + mist1 * 0.24 + mist2 * 0.10);

    col = min(col, vec3(0.84));
    gl_FragColor = vec4(col, uBlend);
  }
`;

const ZEN_MIRROR_MOSS_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ZEN_MIRROR_MOSS_FRAG = /* glsl */ `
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
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 xz = vWorldPos.xz;
    float dist = length(xz);

    // Wide serene Ruriko-in mirror pond winding far back into the bamboo morning mist!
    float shoreNoise = (fbm(xz * 0.25 + 3.1) - 0.5) * 2.2;
    float islandPool = smoothstep(7.2 + shoreNoise, 4.0 + shoreNoise * 0.5, dist);
    float rearStream = smoothstep(6.2 + shoreNoise * 0.9, 2.8, abs(xz.x - sin(xz.y * 0.14) * 1.4))
                     * smoothstep(1.5, -3.0, xz.y)
                     * smoothstep(-28.0, -12.0, xz.y);
    float waterMask = clamp(max(islandPool, rearStream), 0.0, 1.0);

    // Velvety damp Kyoto garden moss carpet outside the mirror stream
    float m1 = fbm(xz * 0.35);
    float m2 = fbm(xz * 1.55 + 4.7);
    float micro = noise(xz * 10.5);

    vec3 deepSoil = vec3(0.042, 0.060, 0.036);
    vec3 velvetMoss = vec3(0.095, 0.185, 0.078);
    vec3 sunlitMoss = vec3(0.20, 0.33, 0.12);
    vec3 mossCol = mix(deepSoil, velvetMoss, smoothstep(0.22, 0.72, m1));
    mossCol = mix(mossCol, sunlitMoss, smoothstep(0.55, 0.88, m2) * 0.62);
    mossCol *= 0.86 + micro * 0.26;

    // Animated Komorebi dappled sunlight patches across moss & mirror water
    vec2 sunUv = xz * 0.24 + vec2(sin(uTime * 0.32) * 0.12, cos(uTime * 0.25) * 0.10);
    float dapple = fbm(sunUv * 2.0 + vec2(uTime * 0.035, -uTime * 0.028));
    float sunSpots = smoothstep(0.54, 0.82, dapple) * smoothstep(28.0, 3.5, dist);
    mossCol += vec3(0.45, 0.56, 0.24) * sunSpots * (0.30 + uAudioEnergy * 0.06);

    // Shallow Ruriko-in mirror-pond deep jade water tint + gentle concentric Zen ripples
    float ripple1 = sin(dist * 4.8 - uTime * 1.3 + fbm(xz * 1.2) * 2.4) * 0.5 + 0.5;
    float shoreEdge = exp(-pow((waterMask - 0.34) / 0.14, 2.0)) * (0.4 + 0.6 * m2);
    vec3 waterTint = vec3(0.032, 0.072, 0.054) + vec3(0.12, 0.22, 0.14) * ripple1 * 0.08;
    waterTint += vec3(0.36, 0.48, 0.28) * sunSpots * 0.18;

    float credenzaRing = exp(-pow((dist - 4.0) / 0.22, 2.0)) * waterMask;
    waterTint += vec3(0.56, 0.74, 0.56) * credenzaRing * (0.12 + uAudioEnergy * 0.06);

    vec3 col = mix(mossCol, waterTint, waterMask);
    col += vec3(0.24, 0.38, 0.22) * shoreEdge * 0.20;

    // Warm golden candlelight bounce on moss & water around the 3 Tripo Kasuga stone lanterns
    float l1 = exp(-dot(xz - vec2(4.95, -2.65), xz - vec2(4.95, -2.65)) * 0.15);
    float l2 = exp(-dot(xz - vec2(-5.55, -5.85), xz - vec2(-5.55, -5.85)) * 0.14);
    float l3 = exp(-dot(xz - vec2(4.2, -13.6), xz - vec2(4.2, -13.6)) * 0.12);
    col += vec3(0.95, 0.56, 0.20) * (l1 * 0.42 + l2 * 0.30 + l3 * 0.22);

    // Soft grounding shadow directly under the walnut credenza
    vec2 sd = abs(xz - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.35, sd.x) * smoothstep(1.05, 0.42, sd.y);
    col *= mix(1.0, 0.45, underShelf);

    // Deep ethereal morning-mist fade blending ground cleanly into the hazy jade sky!
    float fogFactor = 1.0 - exp(-pow(max(0.0, dist - 7.5) * 0.050, 1.25));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.96));

    float alpha = mix(0.97, 0.44, waterMask * 0.90) * smoothstep(46.0, 32.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.82)), alpha);
  }
`;

const SUNBEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUNBEAM_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uSeed;
  uniform float uAudioEnergy;
  varying vec2 vUv;

  void main() {
    if (uBlend <= 0.002) discard;
    float across = pow(max(0.0, sin(vUv.x * 3.14159265)), 2.6);
    float vertFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.50, vUv.y);
    float shimmer = 0.80 + 0.20 * sin(uTime * 0.52 + uSeed * 6.2831 + vUv.x * 4.2);
    float alpha = across * vertFade * shimmer * (0.115 + uAudioEnergy * 0.035) * uBlend;
    vec3 col = mix(vec3(0.82, 0.96, 0.72), vec3(1.0, 0.90, 0.62), vUv.y);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface FallingLeafState {
  x: number;
  y: number;
  z: number;
  fallSpeed: number;
  driftPhase: number;
  spinSpeed: number;
  scale: number;
}

/**
 * Kyoto Bamboo Dreamworld (v6.2 — Arashiyama Misty Sanctuary Depth Overhaul):
 * - Opens up a tranquil, receding misty bamboo clearing ("near sparse, mid lush, far dissolved in mist")
 *   breaking the flat foreground green wall while preserving all 4 sculpted Tripo Kyoto models!
 * - Backlit Subsurface Scattering (SSS) + exponential height-mist on bamboo foliage so sunlit emerald
 *   light genuinely filters through the grove!
 * - Adds 65 spiraling 3D falling bamboo leaves drifting across golden Tyndall sunbeams + HDR-safe mirror pond!
 */
export class KyotoBambooWorld implements IDreamworldScene {
  public readonly id = 'kyoto-sunny' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group();
  private tripoForestGroup = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;

  private sunbeamMats: THREE.ShaderMaterial[] = [];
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

  private leafInst: THREE.InstancedMesh;
  private leafMat: THREE.MeshStandardMaterial;
  private leafStates: FallingLeafState[] = [];
  private leafDummy = new THREE.Object3D();

  private sporePoints: THREE.Points;
  private sporeMat: THREE.PointsMaterial;
  private sporeBasePos: Float32Array;
  private totalSporeCount = 150;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-kyoto-bamboo-v62';
    this.root.visible = false;

    const rnd = createSeededRandom(20261218);

    // 1. 360° Ethereal Arashiyama Morning-Mist Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: KYOTO_SKY_VERT,
      fragmentShader: KYOTO_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time Physical HDR-Safe Ruriko-in Zen Mirror Pond Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(22, 40),
      0x5a8268,
      [this.tripoForestGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Translucent Rippling Mirror-Water & Velvet Moss Garden Ground Overlay (y = -0.003)
    const groundGeo = new THREE.PlaneGeometry(92, 92, 32, 32);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color('#234232') },
      },
      vertexShader: ZEN_MIRROR_MOSS_VERT,
      fragmentShader: ZEN_MIRROR_MOSS_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    this.tripoHeroGroup.name = 'tripo-kyoto-hero-props';
    this.tripoForestGroup.name = 'tripo-kyoto-bamboo-forest';
    this.root.add(this.tripoHeroGroup, this.tripoForestGroup);

    // 4. Volumetric Golden Tyndall Sunbeams slanting softly across the open bamboo clearing
    const beamSpecs: Array<[number, number, number, number, number, number]> = [
      [-6.8, 6.4, -7.2, 2.8, 13.5, -0.34],
      [-3.4, 6.8, -13.0, 3.2, 14.5, -0.32],
      [4.8, 6.5, -7.8, 2.8, 13.5, -0.36],
      [8.2, 6.8, -11.5, 3.4, 14.5, -0.35],
      [0.8, 7.6, -18.0, 4.0, 15.5, -0.33],
    ];
    beamSpecs.forEach(([bx, by, bz, bw, bh, rotZ], idx) => {
      const bMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSeed: { value: idx * 0.27 },
          uAudioEnergy: { value: 0 },
        },
        vertexShader: SUNBEAM_VERT,
        fragmentShader: SUNBEAM_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), bMat);
      beam.position.set(bx, by, bz);
      beam.rotation.set(0.14, 0.1, rotZ);
      this.sunbeamMats.push(bMat);
      this.root.add(beam);
    });

    // 5. Layered Silky Celadon Morning-Mist Ribbons drifting between near, mid & far bamboo tiers
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 14; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#8ac4a0' : '#c0e4cc',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 12.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 34.0;
      mPlane.position.set(mx, 1.3 + rnd() * 4.0, -8.5 - rnd() * 18.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.10 + rnd() * 0.15,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.14 + rnd() * 0.09,
      });
      this.root.add(mPlane);
    }

    // 6. 65 Spiraling 3D Falling Bamboo Leaves fluttering gently through sunlit beams!
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.045, 0.11, 0, 0.26);
    leafShape.quadraticCurveTo(-0.045, 0.11, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 5);
    this.leafMat = new THREE.MeshStandardMaterial({
      color: '#76b858',
      emissive: '#3c6e26',
      emissiveIntensity: 0.35,
      roughness: 0.48,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const leafCount = 65;
    this.leafInst = new THREE.InstancedMesh(leafGeo, this.leafMat, leafCount);
    for (let i = 0; i < leafCount; i++) {
      this.leafStates.push({
        x: (rnd() - 0.5) * 20.0,
        y: 0.5 + rnd() * 10.5,
        z: -16.0 + rnd() * 18.0,
        fallSpeed: 0.38 + rnd() * 0.42,
        driftPhase: rnd() * Math.PI * 2,
        spinSpeed: 1.1 + rnd() * 1.4,
        scale: 0.65 + rnd() * 0.65,
      });
    }
    this.root.add(this.leafInst);

    // 7. Floating Sunlit Forest Fireflies & Golden Pollen Spores
    const sporePos = new Float32Array(this.totalSporeCount * 3);
    this.sporeBasePos = new Float32Array(this.totalSporeCount * 3);
    for (let i = 0; i < this.totalSporeCount; i++) {
      const sx = (rnd() - 0.5) * 22.0;
      const sy = 0.65 + rnd() * 7.8;
      const sz = -16.0 + rnd() * 19.0;
      sporePos[i * 3] = sx;
      sporePos[i * 3 + 1] = sy;
      sporePos[i * 3 + 2] = sz;
      this.sporeBasePos[i * 3] = sx;
      this.sporeBasePos[i * 3 + 1] = sy;
      this.sporeBasePos[i * 3 + 2] = sz;
    }
    const sporeGeo = new THREE.BufferGeometry();
    sporeGeo.setAttribute('position', new THREE.BufferAttribute(sporePos, 3));
    this.sporeMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 254, 224, 1.0)',
        'rgba(210, 245, 148, 0.60)',
        'rgba(165, 225, 120, 0.0)'
      ),
      size: 0.095,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sporePoints = new THREE.Points(sporeGeo, this.sporeMat);
    this.root.add(this.sporePoints);

    // 8. Stage Kimi's 4 Tripo Kyoto Models with Layered Misty Depth & Backlit SSS
    void this.populateTripoAssets(rnd);
  }

  private async populateTripoAssets(rnd: () => number): Promise<void> {
    try {
      const [lanternAsset, bambooA, bambooB, mossRocks] = await Promise.all([
        loadNormalizedTripoGlb('kyoto-lantern.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-a.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-b.glb'),
        loadNormalizedTripoGlb('kyoto-moss-rocks.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 3 Hero Sculpted Tripo Kasuga Stone Lanterns ---
      const lanternMat = lanternAsset.material.clone();
      lanternMat.roughness = 0.86;
      lanternMat.envMapIntensity = 0.42;
      attachDreamcoreAtmosphere(lanternMat, {
        fogColor: '#224030',
        fogDensity: 0.028,
        heightFogY: 2.2,
        heightFogStrength: 0.40,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#ffdfa0',
        sunGlowStrength: 0.36,
        rimColor: '#c2f0c8',
        rimStrength: 0.24,
      });

      const lanternSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: 4.95, z: -2.65, h: 2.58, rotY: -0.34, lightPower: 2.7 },
        { x: -5.55, z: -5.85, h: 2.42, rotY: 0.42, lightPower: 2.2 },
        { x: 4.2, z: -13.6, h: 2.28, rotY: -0.25, lightPower: 1.75 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.08, 14, 12);
      for (const spec of lanternSpecs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, 0.0, spec.z);
        lGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(lanternAsset.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        const flameY = spec.h * 0.625;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff4d4',
          emissive: '#ff9628',
          emissiveIntensity: 2.5,
          roughness: 0.25,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.35, 0.85);
        flame.position.set(0, flameY, 0);
        lGroup.add(flame);

        const light = new THREE.PointLight('#ff9d3b', 0, 11.0, 1.44);
        light.position.set(0, flameY + 0.04, 0.05);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lanternLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Backlit Subsurface Bamboo Groves A & B (Near Sparse, Mid Cathedral, Far Dissolved in Mist!) ---
      const bambooAMat = bambooA.material.clone();
      bambooAMat.roughness = 0.54;
      bambooAMat.envMapIntensity = 0.36;
      attachDreamcoreAtmosphere(bambooAMat, {
        fogColor: '#254635',
        fogDensity: 0.036,
        heightFogY: 3.6,
        heightFogStrength: 0.56,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#f5e2a4',
        sunGlowStrength: 0.55,
        rimColor: '#98ea8c',
        rimStrength: 0.28,
        sssColor: '#8cf058',
        sssStrength: 0.42,
        windTimeUniform: this.windUniform,
        windAmp: 0.022,
      });

      const bambooBMat = bambooB.material.clone();
      bambooBMat.roughness = 0.54;
      bambooBMat.envMapIntensity = 0.36;
      attachDreamcoreAtmosphere(bambooBMat, {
        fogColor: '#254635',
        fogDensity: 0.036,
        heightFogY: 3.6,
        heightFogStrength: 0.56,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#f5e2a4',
        sunGlowStrength: 0.55,
        rimColor: '#98ea8c',
        rimStrength: 0.28,
        sssColor: '#8cf058',
        sssStrength: 0.42,
        windTimeUniform: this.windUniform,
        windAmp: 0.026,
      });

      const bambooTints = [
        new THREE.Color('#edf7e2'),
        new THREE.Color('#daecd0'),
        new THREE.Color('#f4f2da'),
        new THREE.Color('#cee4c6'),
      ];

      // Opened-up Arashiyama clearing: pushes inner foreground bamboo outward so misty depth shines!
      const bambooAPlacements: Array<[number, number, number, number]> = [
        // Left receding misty tiers
        [-7.4, -2.4, 11.4, 0.4],
        [-9.2, -6.2, 12.6, 1.9],
        [-7.6, -11.4, 12.2, 2.8],
        [-12.2, -9.8, 13.4, 0.9],
        [-14.2, -3.8, 12.2, 3.6],
        [-12.8, -16.8, 14.0, 1.3],
        [-16.2, -13.2, 13.6, 2.1],
        [-8.6, -20.5, 13.8, 4.1],
        // Right receding misty tiers (generous open air around foreground stone lantern)
        [7.8, -3.0, 11.6, 1.2],
        [9.8, -7.2, 12.8, 3.1],
        [7.6, -12.6, 12.4, 0.5],
        [12.6, -10.8, 13.6, 2.5],
        [14.6, -4.4, 12.2, 4.4],
        [13.4, -17.6, 14.2, 1.7],
        [16.8, -13.8, 13.8, 3.8],
        [9.0, -21.5, 13.8, 0.8],
        // Far misty sanctuary backdrop (dissolving gently into celadon morning haze!)
        [-4.2, -24.5, 14.5, 2.2],
        [4.6, -25.2, 14.5, 1.1],
      ];

      const bambooAInst = new THREE.InstancedMesh(
        bambooA.geometry,
        bambooAMat,
        bambooAPlacements.length
      );
      bambooAPlacements.forEach(([x, z, h, rotY], i) => {
        const wScale = h * (0.9 + rnd() * 0.16);
        dummy.position.set(x, -0.08, z);
        dummy.rotation.set((rnd() - 0.5) * 0.04, rotY, (rnd() - 0.5) * 0.05);
        dummy.scale.set(wScale, h, wScale);
        dummy.updateMatrix();
        bambooAInst.setMatrixAt(i, dummy.matrix);
        bambooAInst.setColorAt(i, bambooTints[i % bambooTints.length]);
      });
      bambooAInst.instanceMatrix.needsUpdate = true;
      if (bambooAInst.instanceColor) bambooAInst.instanceColor.needsUpdate = true;
      this.tripoForestGroup.add(bambooAInst);

      const bambooBPlacements: Array<[number, number, number, number]> = [
        [-10.6, -3.4, 11.2, 0.7],
        [-8.4, -8.8, 11.8, 2.4],
        [-11.4, -14.2, 13.0, 3.9],
        [-15.2, -7.8, 12.6, 1.5],
        [-6.6, -17.6, 13.2, 4.8],
        [11.0, -4.2, 11.4, 1.8],
        [8.8, -9.6, 12.0, 3.5],
        [11.8, -15.0, 13.2, 0.4],
        [15.6, -8.4, 12.8, 2.7],
        [6.8, -18.4, 13.4, 5.1],
      ];

      const bambooBInst = new THREE.InstancedMesh(
        bambooB.geometry,
        bambooBMat,
        bambooBPlacements.length
      );
      bambooBPlacements.forEach(([x, z, h, rotY], i) => {
        const wScale = h * (0.92 + rnd() * 0.18);
        dummy.position.set(x, -0.08, z);
        dummy.rotation.set((rnd() - 0.5) * 0.04, rotY, (rnd() - 0.5) * 0.05);
        dummy.scale.set(wScale, h, wScale);
        dummy.updateMatrix();
        bambooBInst.setMatrixAt(i, dummy.matrix);
        bambooBInst.setColorAt(i, bambooTints[(i + 1) % bambooTints.length]);
      });
      bambooBInst.instanceMatrix.needsUpdate = true;
      if (bambooBInst.instanceColor) bambooBInst.instanceColor.needsUpdate = true;
      this.tripoForestGroup.add(bambooBInst);

      // --- C. Sculpted Damp Mossy Kyoto Boulders & Ferns ---
      const rockMat = mossRocks.material.clone();
      rockMat.roughness = 0.84;
      rockMat.envMapIntensity = 0.36;
      attachDreamcoreAtmosphere(rockMat, {
        fogColor: '#224030',
        fogDensity: 0.030,
        heightFogY: 1.8,
        heightFogStrength: 0.44,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#f2e0a2',
        sunGlowStrength: 0.35,
        rimColor: '#a2dc9e',
        rimStrength: 0.22,
      });

      const rockPlacements: Array<[number, number, number, number]> = [
        [6.0, -3.5, 1.38, 0.5],
        [5.2, -0.9, 1.15, 2.1],
        [-5.8, -2.5, 1.34, 1.2],
        [-6.9, -4.6, 1.56, 3.4],
        [7.4, -7.8, 1.65, 2.6],
        [-7.6, -9.2, 1.72, 0.8],
        [5.0, -11.4, 1.48, 4.1],
        [-5.2, -13.2, 1.56, 1.9],
        [9.4, -2.8, 1.82, 3.8],
        [-9.6, -2.0, 1.78, 5.2],
      ];

      const rockInst = new THREE.InstancedMesh(mossRocks.geometry, rockMat, rockPlacements.length);
      rockPlacements.forEach(([x, z, scale, rotY], i) => {
        dummy.position.set(x, -0.05, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(scale * 1.15, scale * 0.84, scale * 1.1);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      rockInst.receiveShadow = true;
      this.tripoHeroGroup.add(rockInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[KyotoBambooWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['kyoto-sunny'];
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

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.55, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoForestGroup.position.y = riseY;
    this.tripoForestGroup.visible = ease > 0.05;

    this.windUniform.value = elapsed;

    for (const bm of this.sunbeamMats) {
      bm.uniforms.uTime.value = elapsed;
      bm.uniforms.uBlend.value = ease;
      bm.uniforms.uAudioEnergy.value = e;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.4;
      const flicker =
        1.0 + Math.sin(elapsed * 6.2 + i * 2.1) * 0.08 + Math.cos(elapsed * 11.4 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.5 + Math.sin(elapsed * 5.6 + i) * 0.25) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.4;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    // Animate 65 gently spiraling 3D falling bamboo leaves!
    const stepDt = Math.min(dt, 0.05);
    this.leafMat.opacity = 0.88 * ease;
    this.leafInst.visible = ease > 0.06;
    const leafActive = Math.floor(this.leafStates.length * Math.max(0.5, qualityScale));
    this.leafInst.count = leafActive;
    for (let i = 0; i < leafActive; i++) {
      const lf = this.leafStates[i];
      lf.y -= lf.fallSpeed * stepDt;
      if (lf.y < 0.05) lf.y = 10.6;
      const px = lf.x + Math.sin(elapsed * 0.72 + lf.driftPhase) * 1.15;
      const pz = lf.z + Math.cos(elapsed * 0.56 + lf.driftPhase) * 0.85;
      this.leafDummy.position.set(px, lf.y, pz);
      this.leafDummy.rotation.set(
        elapsed * lf.spinSpeed * 0.6 + lf.driftPhase,
        elapsed * lf.spinSpeed,
        Math.sin(elapsed * 1.4 + lf.driftPhase) * 0.9
      );
      this.leafDummy.scale.setScalar(lf.scale);
      this.leafDummy.updateMatrix();
      this.leafInst.setMatrixAt(i, this.leafDummy.matrix);
    }
    this.leafInst.instanceMatrix.needsUpdate = true;

    this.sporeMat.opacity = (0.48 + e * 0.2) * ease;
    const activeCount = Math.floor(this.totalSporeCount * Math.max(0.45, qualityScale));
    this.sporePoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.sporePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.sporeBasePos[i * 3];
      const by = this.sporeBasePos[i * 3 + 1];
      const bz = this.sporeBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.31 + i * 0.91) * 0.52,
        by + Math.cos(elapsed * 0.26 + i * 1.13) * 0.3,
        bz + Math.sin(elapsed * 0.22 + i * 0.67) * 0.4
      );
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
