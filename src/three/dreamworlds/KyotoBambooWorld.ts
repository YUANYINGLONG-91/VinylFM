import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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

const RURIKOIN_MIRROR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Ruriko-in Minimalist Black-Jade Mirror Pond Shader (TeamLab × Japanese Zen Atelier):
 * - Ultra-pure shallow mirror water reflecting the walnut credenza, glowing vacuum tubes,
 *   spinning vinyl & f/1.4 dawn mist sky dome via HDR-safe physical Reflector beneath!
 * - Projects organic swaying Komorebi bamboo-leaf dappled sunlight & delicate ripples across the pond.
 */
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

    // Subtle organic swaying bamboo-frond shadow & Komorebi dappled golden light projections!
    vec2 swayUv = xz * 0.34 + vec2(sin(uTime * 0.42 + xz.y * 0.25) * 0.22, cos(uTime * 0.35 + xz.x * 0.2) * 0.16);
    float canopy = fbm(swayUv * 1.9 + vec2(uTime * 0.03, -uTime * 0.02));
    float leafSpeck = fbm(swayUv * 4.4 - vec2(uTime * 0.05, uTime * 0.03));
    float sunDapple = smoothstep(0.56, 0.84, canopy * 0.72 + leafSpeck * 0.34) * smoothstep(24.0, 2.5, dist);

    // Subtle tranquil concentric Zen pond ripples radiating gently from the listening stone plinth
    float ringDist = length(xz - vec2(0.0, 0.05));
    float ripple = sin(ringDist * 4.6 - uTime * 1.15 + fbm(xz * 1.1) * 2.0) * 0.5 + 0.5;
    float plinthRing = exp(-pow((ringDist - 4.35) / 0.18, 2.0));

    // Deep lacquered Ruriko-in obsidian-jade water tint
    vec3 col = vec3(0.022, 0.052, 0.042);
    col += vec3(0.08, 0.16, 0.12) * ripple * 0.08;
    col += vec3(0.42, 0.54, 0.30) * sunDapple * (0.28 + uAudioEnergy * 0.08);
    col += vec3(0.58, 0.78, 0.62) * plinthRing * (0.14 + uAudioEnergy * 0.06);

    // Warm candlelight reflection pool beneath the single sculpted Kasuga stone lantern (5.05, -2.75)
    float l1 = exp(-dot(xz - vec2(5.05, -2.75), xz - vec2(5.05, -2.75)) * 0.16);
    col += vec3(0.95, 0.58, 0.22) * l1 * 0.34;

    // Seamless mist horizon melt into the creamy f/1.4 Kyoto dawn mist dome
    float fogAmt = smoothstep(11.0, 38.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.94);

    // Ultra-translucent near center so the real-time HDR-safe Reflector mirrors the shelf & dawn sky crisply!
    float alpha = mix(0.36, 0.92, smoothstep(6.0, 22.0, dist)) * smoothstep(48.0, 34.0, dist) * uBlend;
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
    float alpha = across * vertFade * shimmer * (0.095 + uAudioEnergy * 0.03) * uBlend;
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

/**
 * Kyoto Bamboo Spatial Atelier (v7.0 — A+B Fusion):
 * - Retires bulky plastic bamboo walls in favor of a pure Hasselblad f/1.4 Kyoto dawn mist
 *   360° bokeh dome + real PMREM emerald-gold reflections on walnut & brass!
 * - Foreground: Ultra-pure Ruriko-in black-jade physical mirror water projecting animated swaying
 *   Komorebi bamboo shadows, dark-slate minimalist stepping-stone sanctuary plinth, 70 spiraling 3D
 *   falling bamboo leaves, golden Tyndall sunbeams, and ONE museum-curated wet-stone Kasuga lantern!
 */
export class KyotoBambooWorld implements IDreamworldScene {
  public readonly id = 'kyoto-sunny' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;
  private plinthGroup = new THREE.Group();
  private heroGroup = new THREE.Group();

  private sunbeamMats: THREE.ShaderMaterial[] = [];
  private lanternLight: THREE.PointLight | null = null;
  private lanternFlameMat: THREE.MeshStandardMaterial | null = null;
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

  private lanternReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-kyoto-spatial-atelier-v70';
    this.root.visible = false;

    const rnd = createSeededRandom(20261218);

    // 1. Hasselblad 50mm f/1.4 Kyoto Arashiyama Morning Mist Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-kyoto-bokeh.jpg',
      blurRadius: 0.010,
      exposure: 0.86,
      horizonShift: -0.015,
      hemiSpan: 2.85,
      vertSpan: 1.55,
      zenithColor: '#223b34',
      mistColor: '#254236',
      mistStrength: 0.22,
      accentGlow: '#f6dfa4',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Real-Time HDR-Safe Ruriko-in Mirror Pond Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(new THREE.CircleGeometry(24, 48), 0x5d8270, [], 512);
    this.root.add(this.mirrorReflector);

    // 3. Translucent Ruriko-in Black-Jade Water Overlay with Projected Swaying Bamboo Komorebi Light
    const groundGeo = new THREE.PlaneGeometry(96, 96, 1, 1);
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
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    // 4. Minimalist Honed Black-Slate Zen Sanctuary Plinth cradling the walnut credenza
    this.buildZenStonePlinth();
    this.root.add(this.plinthGroup, this.heroGroup);

    // 5. Delicate Golden Diagonal Komorebi Tyndall Sunbeams slanting from upper right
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
      this.sunbeamMats.push(bMat);
      this.root.add(beam);
    });

    // 6. Soft Low Celadon Water-Mist Ribbons drifting gently above the far mirror pond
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
      const mx = (rnd() - 0.5) * 34.0;
      mPlane.position.set(mx, 0.8 + rnd() * 2.4, -12.0 - rnd() * 18.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.08 + rnd() * 0.12,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.10 + rnd() * 0.06,
      });
      this.root.add(mPlane);
    }

    // 7. 70 Spiraling 3D Falling Bamboo Leaves fluttering gently across the golden beams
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

    // 8. Delicate Golden Forest Fireflies & Sunlit Pollen Motes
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
    this.root.add(this.sporePoints);

    // 9. Stage ONE Museum-Curated Dark Wet-Stone Kasuga Lantern beside the right edge of the pond
    void this.loadHeroLantern();
  }

  private buildZenStonePlinth(): void {
    const slateMat = new THREE.MeshStandardMaterial({
      color: '#171c19',
      roughness: 0.36,
      metalness: 0.14,
      envMapIntensity: 0.85,
    });
    const slab = new THREE.Mesh(new RoundedBoxGeometry(8.5, 0.09, 3.1, 3, 0.03), slateMat);
    slab.position.set(0, -0.048, 0.05);
    slab.receiveShadow = true;
    this.plinthGroup.add(slab);

    this.plinthGroup.add(createContactShadowDisk(8.2, 3.1, 0.64));
  }

  private async loadHeroLantern(): Promise<void> {
    try {
      const lanternAsset = await loadNormalizedTripoGlb('kyoto-lantern.glb');
      if (this.disposed) return;

      const lanternMat = lanternAsset.material.clone();
      lanternMat.roughness = 0.72;
      lanternMat.envMapIntensity = 0.55;
      attachDreamcoreAtmosphere(lanternMat, {
        fogColor: '#224034',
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

      const lGroup = new THREE.Group();
      const h = 2.38;
      lGroup.position.set(5.05, -0.04, -2.75);
      lGroup.rotation.y = -0.38;

      // Dark wet basalt stepping-stone pedestal beneath the lantern
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.78, 0.16, 32),
        new THREE.MeshStandardMaterial({ color: '#171d1a', roughness: 0.45, metalness: 0.12 })
      );
      ped.position.y = 0.02;
      lGroup.add(ped);

      const mesh = new THREE.Mesh(lanternAsset.geometry, lanternMat);
      mesh.scale.setScalar(h);
      mesh.position.y = 0.06;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      lGroup.add(mesh);

      const flameY = h * 0.625 + 0.06;
      this.lanternFlameMat = new THREE.MeshStandardMaterial({
        color: '#fff4d4',
        emissive: '#ff9628',
        emissiveIntensity: 2.5,
        roughness: 0.24,
      });
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), this.lanternFlameMat);
      flame.scale.set(0.85, 1.35, 0.85);
      flame.position.set(0, flameY, 0);
      lGroup.add(flame);

      this.lanternLight = new THREE.PointLight('#ff9d3b', 0, 10.0, 1.5);
      this.lanternLight.position.set(0, flameY + 0.03, 0.05);
      lGroup.add(this.lanternLight);

      this.heroGroup.add(lGroup);
      this.lanternReady = true;
    } catch (err) {
      console.error('[KyotoBambooWorld] Failed to load hero lantern:', err);
      this.lanternReady = true;
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.lanternReady;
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
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.position.y = riseY;
    this.plinthGroup.visible = ease > 0.04;
    this.heroGroup.position.y = riseY;
    this.heroGroup.visible = ease > 0.05;

    for (const bm of this.sunbeamMats) {
      bm.uniforms.uTime.value = elapsed;
      bm.uniforms.uBlend.value = ease;
      bm.uniforms.uAudioEnergy.value = e;
    }

    if (this.lanternLight && this.lanternFlameMat) {
      const flicker = 1.0 + Math.sin(elapsed * 5.8) * 0.07 + Math.cos(elapsed * 10.6) * 0.05;
      this.lanternLight.intensity = 2.4 * ease * flicker;
      this.lanternFlameMat.emissiveIntensity = (2.4 + Math.sin(elapsed * 5.2) * 0.22) * ease;
    }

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
    disposeSubtree(this.root);
  }
}
