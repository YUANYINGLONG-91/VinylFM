/**
 * Kyoto Bamboo Dreamworld (v7.1 — Long-Wind Moso Bamboo Grove × Rurikō-in Mirror Pond × All 4 Tripo Assets):
 * - Fixes v7.0's "竹林太空了" feedback by surrounding the tranquil Rurikō-in black-jade mirror pond
 *   with a towering, swaying GPU-instanced Arashiyama Moso bamboo cathedral ported from
 *   `jbang2004/long-wind` (MIT) + ALL 4 of Kimi's Kyoto Tripo sculpted models:
 *     - `kyoto-lantern.glb` (2 wet-stone Kasuga garden lanterns with warm flickering flames)
 *     - `kyoto-moss-rocks.glb` (6 sculpted mossy embankments anchoring the pond shoreline)
 *     - `kyoto-bamboo-a.glb` & `kyoto-bamboo-b.glb` (4 mid-story sunlit emerald bamboo clusters)
 * - Keeps v7.0's Hasselblad f/1.4 dawn mist bokeh dome (widened to 4.5 rad for seamless orbits),
 *   live PMREM emerald-gold reflections, fixed zero-Z-fighting mirror pond with Komorebi dappled
 *   light, golden diagonal Tyndall sunbeams, 70 spiraling 3D falling bamboo leaves & forest fireflies!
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
import { LongWindBambooGrove } from './kyoto/LongWindBambooGrove';

const RURIKOIN_MIRROR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const RURIKOIN_MIRROR_FRAG = /* glsl */ `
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

    vec2 xz = vWorldPos.xz;
    float dist = length(xz);

    // Subtle organic swaying bamboo-frond shadow & Komorebi dappled golden light projections
    vec2 swayUv = xz * 0.34 + vec2(sin(uTime * 0.42 + xz.y * 0.25) * 0.22, cos(uTime * 0.35 + xz.x * 0.2) * 0.16);
    float canopy = fbm(swayUv * 1.9 + vec2(uTime * 0.03, -uTime * 0.02));
    float leafSpeck = fbm(swayUv * 4.4 - vec2(uTime * 0.05, uTime * 0.03));
    float sunDapple = smoothstep(0.56, 0.84, canopy * 0.72 + leafSpeck * 0.34) * smoothstep(24.0, 2.5, dist);

    // Subtle tranquil concentric Zen pond ripples radiating gently from the listening stone plinth
    float ringDist = length(xz - vec2(0.0, 0.05));
    float ripple = sin(ringDist * 4.6 - uTime * 1.15 + fbm(xz * 1.1) * 2.0) * 0.5 + 0.5;
    float plinthRing = exp(-pow((ringDist - 4.35) / 0.18, 2.0));

    // Deep lacquered Rurikō-in obsidian-jade water tint
    vec3 col = vec3(0.022, 0.052, 0.042);
    col += vec3(0.08, 0.16, 0.12) * ripple * 0.08;
    col += vec3(0.42, 0.54, 0.30) * sunDapple * (0.28 + uAudioEnergy * 0.08);
    col += vec3(0.58, 0.78, 0.62) * plinthRing * (0.14 + uAudioEnergy * 0.06);

    // Warm candlelight reflection pools beneath both sculpted Kasuga stone lanterns
    float l1 = exp(-dot(xz - vec2(5.05, -2.75), xz - vec2(5.05, -2.75)) * 0.16);
    float l2 = exp(-dot(xz - vec2(-5.55, -5.45), xz - vec2(-5.55, -5.45)) * 0.16);
    col += vec3(0.95, 0.58, 0.22) * (l1 + l2 * 0.85) * 0.36;

    // Seamless mist horizon melt into the creamy f/1.4 Kyoto dawn mist dome
    float fogAmt = smoothstep(12.0, 36.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.96);

    // Become 100% opaque by r = 21.5m (strictly inside r = 26m Reflector disc!) so zero circular seam shows
    float reflectWindow = smoothstep(21.5, 6.2, dist);
    float baseAlpha = mix(1.0, 0.36, reflectWindow);
    float outerFade = smoothstep(50.0, 36.0, dist);
    float alpha = baseAlpha * outerFade * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.76)), alpha);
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
    float across = pow(max(0.0, sin(vUv.x * 3.14159265)), 2.8);
    float vertFade = smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.48, vUv.y);
    float shimmer = 0.80 + 0.20 * sin(uTime * 0.48 + uSeed * 6.2831 + vUv.x * 4.0);
    float alpha = across * vertFade * shimmer * (0.105 + uAudioEnergy * 0.03) * uBlend;
    vec3 col = mix(vec3(0.84, 0.96, 0.74), vec3(1.0, 0.90, 0.64), vUv.y);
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

export class KyotoBambooWorld implements IDreamworldScene {
  public readonly id = 'kyoto-sunny' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;
  private bambooGrove: LongWindBambooGrove;
  private plinthGroup = new THREE.Group();
  private lanternGroup = new THREE.Group();
  private foliageTripoGroup = new THREE.Group();

  private windTimeUniform = { value: 0 };
  private sunbeamMats: THREE.ShaderMaterial[] = [];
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
  private totalSporeCount = 110;

  private tripoReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-kyoto-bamboo-v71';
    this.root.visible = false;

    const rnd = createSeededRandom(20261218);

    // 1. Wide-Span Hasselblad 50mm f/1.4 Kyoto Arashiyama Morning Mist Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-kyoto-bokeh.jpg',
      blurRadius: 0.0085,
      exposure: 0.88,
      horizonShift: -0.045,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#223b34',
      mistColor: '#254236',
      mistStrength: 0.24,
      accentGlow: '#f6dfa4',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Real-Time HDR-Safe Rurikō-in Mirror Pond Reflector (skips heavy Tripo foliage in mirror sub-pass for 60 FPS!)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(26, 56),
      0x5d8270,
      [this.foliageTripoGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Translucent Rurikō-in Black-Jade Water Overlay (y = -0.001, depthWrite = false, polygonOffset)
    const groundGeo = new THREE.PlaneGeometry(108, 108, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color('#254236') },
      },
      vertexShader: RURIKOIN_MIRROR_VERT,
      fragmentShader: RURIKOIN_MIRROR_FRAG,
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

    // 4. GPU-Instanced Towering Swaying Moso Bamboo Cathedral (Long-Wind MIT port)
    this.bambooGrove = new LongWindBambooGrove();
    this.root.add(this.bambooGrove.group);

    // 5. Minimalist Honed Black-Slate Zen Sanctuary Plinth + All 4 Curated Tripo Kyoto Assets
    this.buildZenStonePlinth();
    this.root.add(this.plinthGroup, this.lanternGroup, this.foliageTripoGroup);

    // 6. Delicate Golden Diagonal Komorebi Tyndall Sunbeams slanting through the bamboo canopy
    const beamSpecs: Array<[number, number, number, number, number, number]> = [
      [5.4, 6.8, -8.5, 2.8, 14.5, -0.36],
      [2.2, 7.2, -14.0, 3.4, 15.5, -0.34],
      [-4.2, 6.6, -12.5, 2.8, 14.0, -0.33],
    ];
    beamSpecs.forEach(([bx, by, bz, bw, bh, rotZ], idx) => {
      const bMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSeed: { value: idx * 0.33 },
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
      beam.rotation.set(0.12, 0.08, rotZ);
      beam.renderOrder = -1;
      this.sunbeamMats.push(bMat);
      this.root.add(beam);
    });

    // 7. Soft Low Celadon Water-Mist Ribbons drifting gently above the far mirror pond
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 8; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#8ac4a6' : '#c0e2d0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 14.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.34), mMat);
      const mx = (rnd() - 0.5) * 32.0;
      mPlane.position.set(mx, 0.8 + rnd() * 2.4, -12.0 - rnd() * 18.0);
      mPlane.renderOrder = -2;
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.08 + rnd() * 0.12,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.09 + rnd() * 0.05,
      });
      this.root.add(mPlane);
    }

    // 8. 70 Spiraling 3D Falling Bamboo Leaves fluttering gently across the golden beams
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.042, 0.11, 0, 0.25);
    leafShape.quadraticCurveTo(-0.042, 0.11, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 5);
    this.leafMat = new THREE.MeshStandardMaterial({
      color: '#6eb45c',
      emissive: '#356028',
      emissiveIntensity: 0.32,
      roughness: 0.45,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const leafCount = 70;
    this.leafInst = new THREE.InstancedMesh(leafGeo, this.leafMat, leafCount);
    for (let i = 0; i < leafCount; i++) {
      this.leafStates.push({
        x: (rnd() - 0.5) * 20.0,
        y: 0.5 + rnd() * 10.5,
        z: -15.0 + rnd() * 17.0,
        fallSpeed: 0.34 + rnd() * 0.38,
        driftPhase: rnd() * Math.PI * 2,
        spinSpeed: 1.0 + rnd() * 1.3,
        scale: 0.60 + rnd() * 0.60,
      });
    }
    this.root.add(this.leafInst);

    // 9. Delicate Golden Forest Fireflies & Sunlit Pollen Motes
    const sporePos = new Float32Array(this.totalSporeCount * 3);
    this.sporeBasePos = new Float32Array(this.totalSporeCount * 3);
    for (let i = 0; i < this.totalSporeCount; i++) {
      const sx = (rnd() - 0.5) * 20.0;
      const sy = 0.7 + rnd() * 7.2;
      const sz = -15.0 + rnd() * 17.0;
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
        'rgba(210, 245, 160, 0.55)',
        'rgba(165, 225, 130, 0.0)'
      ),
      size: 0.085,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sporePoints = new THREE.Points(sporeGeo, this.sporeMat);
    this.sporePoints.renderOrder = 3;
    this.root.add(this.sporePoints);

    // 10. Reuse ALL 4 Curated Tripo Kyoto Assets (Lanterns + Moss Embankments + Mid-Story Bamboo Clusters)
    void this.loadKyotoTripoEnsemble();
  }

  private buildZenStonePlinth(): void {
    // Soft feathered contact shadow grounding credenza & speakers seamlessly over the Rurikō-in mirror pond
    this.plinthGroup.add(createContactShadowDisk(8.2, 3.1, 0.70));
  }

  private async loadKyotoTripoEnsemble(): Promise<void> {
    try {
      const [lanternAsset, mossAsset, bambooA, bambooB] = await Promise.all([
        loadNormalizedTripoGlb('kyoto-lantern.glb'),
        loadNormalizedTripoGlb('kyoto-moss-rocks.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-a.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-b.glb'),
      ]);
      if (this.disposed) return;

      // 1. Two Sculpted Wet-Stone Kasuga Lanterns framing the mirror pond asymmetrically
      const lanternMat = lanternAsset.material.clone();
      lanternMat.roughness = 0.72;
      lanternMat.envMapIntensity = 0.55;
      attachDreamcoreAtmosphere(lanternMat, {
        fogColor: '#254236',
        fogDensity: 0.024,
        heightFogY: 1.8,
        heightFogStrength: 0.34,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#ffdfa0',
        sunGlowStrength: 0.38,
        rimColor: '#c2f0d0',
        rimStrength: 0.28,
        albedoScale: 0.76,
      });

      const pedMat = new THREE.MeshStandardMaterial({
        color: '#171d1a',
        roughness: 0.45,
        metalness: 0.12,
      });
      const lanternSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: 5.05, z: -2.75, h: 2.38, rotY: -0.38, lightPower: 2.4 },
        { x: -5.55, z: -5.45, h: 2.24, rotY: 0.52, lightPower: 2.0 },
      ];

      for (const spec of lanternSpecs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, -0.04, spec.z);
        lGroup.rotation.y = spec.rotY;

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.76, 0.16, 28), pedMat);
        ped.position.y = 0.02;
        lGroup.add(ped);

        const mesh = new THREE.Mesh(lanternAsset.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.position.y = 0.06;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        const flameY = spec.h * 0.625 + 0.06;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff4d4',
          emissive: '#ff9628',
          emissiveIntensity: 2.5,
          roughness: 0.24,
        });
        this.lanternFlameMats.push(flameMat);

        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), flameMat);
        flame.scale.set(0.85, 1.35, 0.85);
        flame.position.set(0, flameY, 0);
        lGroup.add(flame);

        const light = new THREE.PointLight('#ff9d3b', 0, 10.5, 1.5);
        light.position.set(0, flameY + 0.03, 0.05);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lanternLights.push(light);

        this.lanternGroup.add(lGroup);
      }

      // 2. Sculpted Mossy Stones & Ferns (`kyoto-moss-rocks.glb`) grounding left & right pond shorelines
      const mossMat = mossAsset.material.clone();
      mossMat.roughness = 0.82;
      mossMat.envMapIntensity = 0.50;
      attachDreamcoreAtmosphere(mossMat, {
        fogColor: '#254236',
        fogDensity: 0.028,
        heightFogY: 1.6,
        heightFogStrength: 0.36,
        sunDir: [0.42, 0.48, -0.77],
        sunGlowColor: '#ffe4a8',
        sunGlowStrength: 0.34,
        rimColor: '#9ce6a6',
        rimStrength: 0.24,
        sssColor: '#76d868',
        sssStrength: 0.18,
        albedoScale: 0.78,
      });

      const mossSpecs: Array<[number, number, number, number, number, number]> = [
        [-6.10, -2.35, 2.25, 1.25, 2.10, 0.42],
        [6.15, -3.45, 2.30, 1.20, 2.15, -0.68],
        [-6.95, -7.25, 2.65, 1.45, 2.40, 1.55],
        [6.85, -7.65, 2.70, 1.40, 2.45, -1.82],
      ];
      for (const [mx, mz, sx, sy, sz, rotY] of mossSpecs) {
        const rm = new THREE.Mesh(mossAsset.geometry, mossMat);
        rm.position.set(mx, -0.07, mz);
        rm.scale.set(sx, sy, sz);
        rm.rotation.y = rotY;
        this.foliageTripoGroup.add(rm);
      }

      // 3. Lower/Mid-Story Sculpted Tripo Bamboo Clusters (`kyoto-bamboo-a/b.glb`) nestled inside the mossy banks
      //    Adds rich sculptural foliage base beneath the towering Long-Wind bamboo cathedral!
      const makeTripoBambooMat = (base: THREE.MeshStandardMaterial) => {
        const m = base.clone();
        m.roughness = 0.62;
        m.envMapIntensity = 0.52;
        attachDreamcoreAtmosphere(m, {
          fogColor: '#254236',
          fogDensity: 0.029,
          heightFogY: 2.2,
          heightFogStrength: 0.40,
          sunDir: [0.42, 0.48, -0.77],
          sunGlowColor: '#ffe4a8',
          sunGlowStrength: 0.36,
          rimColor: '#a8f29e',
          rimStrength: 0.28,
          sssColor: '#88ee74',
          sssStrength: 0.32,
          albedoScale: 0.72,
          windTimeUniform: this.windTimeUniform,
          windAmp: 0.022,
        });
        return m;
      };
      const bamMatA = makeTripoBambooMat(bambooA.material);
      const bamMatB = makeTripoBambooMat(bambooB.material);

      const bamSpecsA: Array<[number, number, number, number]> = [
        [-7.85, -4.65, 6.8, 0.48],
        [8.15, -5.20, 7.1, -0.72],
      ];
      const bamSpecsB: Array<[number, number, number, number]> = [
        [-8.65, -1.65, 6.2, -0.95],
        [7.75, -9.80, 7.5, 1.24],
      ];

      for (const [bx, bz, h, rotY] of bamSpecsA) {
        const m = new THREE.Mesh(bambooA.geometry, bamMatA);
        m.position.set(bx, -0.08, bz);
        m.scale.set(h * 0.92, h, h * 0.92);
        m.rotation.y = rotY;
        this.foliageTripoGroup.add(m);
      }
      for (const [bx, bz, h, rotY] of bamSpecsB) {
        const m = new THREE.Mesh(bambooB.geometry, bamMatB);
        m.position.set(bx, -0.08, bz);
        m.scale.set(h * 0.92, h, h * 0.92);
        m.rotation.y = rotY;
        this.foliageTripoGroup.add(m);
      }

      this.tripoReady = true;
    } catch (err) {
      console.error('[KyotoBambooWorld] Failed to load Kyoto Tripo ensemble:', err);
      this.tripoReady = true;
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.tripoReady;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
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

    this.bokehDome.update(elapsed, ease, e);
    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.016, -0.001, ease);

    const riseY = THREE.MathUtils.lerp(-0.55, 0.0, ease);
    this.bambooGrove.group.position.y = riseY;
    this.bambooGrove.group.visible = ease > 0.04;
    this.bambooGrove.update(elapsed);

    this.windTimeUniform.value = elapsed;
    this.plinthGroup.position.y = riseY;
    this.plinthGroup.visible = ease > 0.04;
    this.lanternGroup.position.y = riseY;
    this.lanternGroup.visible = ease > 0.05;
    this.foliageTripoGroup.position.y = riseY;
    this.foliageTripoGroup.visible = ease > 0.05;

    for (const bm of this.sunbeamMats) {
      bm.uniforms.uTime.value = elapsed;
      bm.uniforms.uBlend.value = ease;
      bm.uniforms.uAudioEnergy.value = e;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.2;
      const flicker = 1.0 + Math.sin(elapsed * 5.8 + i * 2.1) * 0.07 + Math.cos(elapsed * 10.6 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.4 + Math.sin(elapsed * 5.2 + i * 1.9) * 0.22) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.4;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    const stepDt = Math.min(dt, 0.05);
    this.leafMat.opacity = 0.86 * ease;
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

    this.sporeMat.opacity = (0.42 + e * 0.18) * ease;
    const activeCount = Math.floor(this.totalSporeCount * Math.max(0.45, qualityScale));
    this.sporePoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.sporePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.sporeBasePos[i * 3];
      const by = this.sporeBasePos[i * 3 + 1];
      const bz = this.sporeBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.30 + i * 0.91) * 0.48,
        by + Math.cos(elapsed * 0.25 + i * 1.13) * 0.28,
        bz + Math.sin(elapsed * 0.22 + i * 0.67) * 0.36
      );
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    this.bambooGrove.dispose();
    disposeSubtree(this.root);
  }
}
