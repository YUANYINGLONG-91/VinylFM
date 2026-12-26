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
import {
  createMistCloudTexture,
  createSeededRandom,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector, loadNormalizedTripoGlb } from './TripoAssetLoader';

const WET_ROOFTOP_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WET_ROOFTOP_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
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

  float rainRipples(vec2 uv, float t) {
    vec2 cell = floor(uv);
    vec2 gv = fract(uv) - 0.5;
    float acc = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 id = cell + o;
        float h1 = hash(id);
        float h2 = hash(id + 19.3);
        float life = fract(t * (0.55 + h1 * 0.45) + h2);
        vec2 center = o + (vec2(h1, h2) - 0.5) * 0.65;
        float d = length(gv - center);
        float radius = life * 0.48;
        float ring = exp(-pow((d - radius) / 0.028, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.12, life);
        acc += ring;
      }
    }
    return clamp(acc, 0.0, 1.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Honed dark architectural granite penthouse slabs
    vec2 tileUv = p * 0.78;
    vec2 grid = abs(fract(tileUv - 0.5) - 0.5) / 0.018;
    float grout = 1.0 - clamp(min(grid.x, grid.y), 0.0, 1.0);

    float puddleNoise = noise(p * 0.44 + 2.1) * 0.65 + noise(p * 1.18) * 0.35;
    float wetness = smoothstep(0.28, 0.66, puddleNoise);

    float ripples = rainRipples(p * 1.38, uTime) * wetness;
    vec3 N = normalize(vec3(
      (noise(p * 4.5 + uTime * 0.2) - 0.5) * 0.07 + ripples * 0.14,
      1.0,
      (noise(p * 4.5 - uTime * 0.2 + 9.0) - 0.5) * 0.07 + ripples * 0.14
    ));

    float ndv = max(0.0, dot(N, V));
    float fresnel = mix(0.14, 0.72, wetness) * pow(1.0 - ndv, 2.5) + wetness * 0.18;

    vec3 slate = vec3(0.022, 0.026, 0.038) * (1.0 - grout * 0.45);
    float towerRefl = exp(-pow((p.x - 2.6) / 4.0, 2.0)) * smoothstep(5.0, -5.0, p.y);
    float blueRefl = exp(-pow((p.x + 2.6) / 4.4, 2.0)) * smoothstep(5.0, -5.0, p.y);
    vec3 skyRefl = vec3(0.048, 0.088, 0.17)
                 + vec3(0.95, 0.45, 0.16) * towerRefl * (0.44 + uAudioEnergy * 0.12)
                 + vec3(0.22, 0.46, 0.86) * blueRefl * 0.30;

    vec3 col = mix(slate, skyRefl, clamp(fresnel, 0.0, 0.86));
    col += mix(vec3(0.55, 0.74, 1.0), vec3(1.0, 0.66, 0.34), towerRefl) * ripples * 0.28;

    // Translucent puddle mirror reveals real-time HDR-safe Reflector beneath!
    float alpha = mix(0.90, 0.46, wetness * 0.86) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.76)), alpha);
  }
`;

const RAIN_STREAK_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aOffset;
  attribute float aSpeed;
  varying float vAlpha;
  void main() {
    vec3 pos = position;
    pos.x += pos.y * 0.08;
    float fallY = mod(aOffset.y - uTime * aSpeed, 17.0) - 2.0;
    vec3 worldCenter = vec3(aOffset.x + (15.0 - fallY) * 0.04, fallY, aOffset.z);
    vec4 mvPos = viewMatrix * modelMatrix * vec4(worldCenter, 1.0);
    mvPos.xy += pos.xy;
    vAlpha = smoothstep(-1.5, 1.2, fallY) * smoothstep(15.0, 11.5, fallY);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RAIN_STREAK_FRAG = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying float vAlpha;
  void main() {
    if (uBlend <= 0.002) discard;
    gl_FragColor = vec4(0.78, 0.88, 1.0, vAlpha * 0.18 * uBlend);
  }
`;

/**
 * Tokyo Rain Rooftop Spatial Atelier (v7.0 — A+B Fusion):
 * - Background: Park Hyatt Tokyo 50mm f/1.4 creamy anamorphic midnight bokeh panorama
 *   (`env-tokyo-bokeh.jpg`) with softly glowing Tokyo Tower & real midnight PMREM reflections!
 * - Foreground Luxury: Zero blocky buildings — sleek rain-slicked honed granite penthouse terrace
 *   with HDR-safe puddle reflections, frameless tempered glass infinity balustrade with warm champagne
 *   under-rail LED cove lighting, 2 matte-bronze architectural bollard lanterns, slanting silver rain
 *   and gentle misty air wisps drifting past the balcony edge!
 */
export class TokyoRainRooftopWorld implements IDreamworldScene {
  public readonly id = 'tokyo-rain' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private mirrorReflector: Reflector;
  private rooftopMat: THREE.ShaderMaterial;
  private rooftopMesh: THREE.Mesh;
  private terraceGroup = new THREE.Group();
  private heroGroup = new THREE.Group();

  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 300;

  private lampLights: THREE.PointLight[] = [];
  private lampCoreMats: THREE.MeshStandardMaterial[] = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];

  private lampReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-tokyo-spatial-atelier-v70';
    this.root.visible = false;

    const rnd = createSeededRandom(1050011);

    // 1. 50mm f/1.4 Creamy Anamorphic Midnight Tokyo Skyline Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-tokyo-bokeh.jpg',
      blurRadius: 0.017,
      exposure: 0.90,
      horizonShift: -0.055,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#0a1426',
      mistColor: '#121d30',
      mistStrength: 0.22,
      accentGlow: '#ff7e3a',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Real-Time HDR-Safe Wet Rooftop Puddle Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.PlaneGeometry(13.6, 13.6),
      0x4f6688,
      [],
      512
    );
    this.root.add(this.mirrorReflector);

    // 3. Rain-Slicked Honed Granite Penthouse Deck (y = -0.003)
    const deckGeo = new THREE.PlaneGeometry(14.0, 14.0, 1, 1);
    deckGeo.rotateX(-Math.PI / 2);
    this.rooftopMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: WET_ROOFTOP_VERT,
      fragmentShader: WET_ROOFTOP_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.rooftopMesh = new THREE.Mesh(deckGeo, this.rooftopMat);
    this.rooftopMesh.position.y = -0.001;
    this.rooftopMesh.renderOrder = -3;
    this.root.add(this.rooftopMesh);

    // 4. Minimalist Luxury Penthouse Glass Infinity Balustrade + Contact Shadow
    this.buildRooftopBalustrade();
    this.root.add(this.terraceGroup, this.heroGroup);

    // 5. Delicate Rain-Mist Wisps drifting quietly beyond the infinity glass edge
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 8; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#4e6e9c' : '#74585c',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 15.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.34), mMat);
      const mx = (rnd() - 0.5) * 38.0;
      mPlane.position.set(mx, 0.2 + rnd() * 3.6, -10.5 - rnd() * 18.0);
      mPlane.renderOrder = -2;
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.11 + rnd() * 0.14,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.09 + rnd() * 0.06,
      });
      this.root.add(mPlane);
    }

    // 6. Slanted GPU Midnight Silver Rain Streaks
    const baseStreak = new THREE.PlaneGeometry(0.014, 0.72);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseStreak.index;
    instGeo.attributes.position = baseStreak.attributes.position;
    const offsets = new Float32Array(this.rainTotal * 3);
    const speeds = new Float32Array(this.rainTotal);
    for (let i = 0; i < this.rainTotal; i++) {
      offsets[i * 3] = (rnd() - 0.5) * 24.0;
      offsets[i * 3 + 1] = rnd() * 17.0;
      offsets[i * 3 + 2] = -16.0 + rnd() * 22.0;
      speeds[i] = 11.5 + rnd() * 5.2;
    }
    instGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    instGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
    instGeo.instanceCount = this.rainTotal;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
      },
      vertexShader: RAIN_STREAK_VERT,
      fragmentShader: RAIN_STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainMesh = new THREE.Mesh(instGeo, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.root.add(this.rainMesh);

    // 7. Load Two Curated Dark Bronze Rooftop Architectural Bollard Lamps
    void this.loadHeroLamps();
  }

  private buildRooftopBalustrade(): void {
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#141720',
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 0.9,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#88aed4',
      roughness: 0.08,
      metalness: 0.06,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const warmLedMat = new THREE.MeshStandardMaterial({
      color: '#ffe6c4',
      emissive: '#ff9e44',
      emissiveIntensity: 1.55,
      roughness: 0.28,
    });

    const curbBack = new THREE.Mesh(new RoundedBoxGeometry(14.0, 0.20, 0.30, 3, 0.03), metalMat);
    curbBack.position.set(0, 0.08, -6.85);
    this.terraceGroup.add(curbBack);

    const curbLeft = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.20, 14.0, 3, 0.03), metalMat);
    curbLeft.position.set(-6.85, 0.08, 0);
    this.terraceGroup.add(curbLeft);

    const curbRight = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.20, 14.0, 3, 0.03), metalMat);
    curbRight.position.set(6.85, 0.08, 0);
    this.terraceGroup.add(curbRight);

    // Subtle warm recessed cove LED light washing the wet granite edge
    const ledBack = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.022, 0.022), warmLedMat);
    ledBack.position.set(0, 0.03, -6.68);
    this.terraceGroup.add(ledBack);

    const railH = 0.96;
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(13.4, railH, 0.026), glassMat);
    rearGlass.position.set(0, 0.18 + railH * 0.5, -6.85);
    this.terraceGroup.add(rearGlass);

    const rearTopRail = new THREE.Mesh(new THREE.BoxGeometry(13.7, 0.036, 0.056), metalMat);
    rearTopRail.position.set(0, 0.18 + railH, -6.85);
    this.terraceGroup.add(rearTopRail);

    for (const side of [-1, 1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.026, railH, 11.6), glassMat);
      sideGlass.position.set(side * 6.85, 0.18 + railH * 0.5, -1.05);
      this.terraceGroup.add(sideGlass);

      const sideTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.036, 11.8), metalMat);
      sideTopRail.position.set(side * 6.85, 0.18 + railH, -1.05);
      this.terraceGroup.add(sideTopRail);
    }

    this.terraceGroup.add(createContactShadowDisk(8.2, 3.3, 0.68));
  }

  private async loadHeroLamps(): Promise<void> {
    try {
      const roofLamp = await loadNormalizedTripoGlb('tokyo-rooftop-lamp.glb');
      if (this.disposed) return;

      const lampMat = roofLamp.material.clone();
      lampMat.color.set('#3a3e48');
      lampMat.roughness = 0.30;
      lampMat.metalness = 0.72;
      lampMat.envMapIntensity = 0.85;

      const specs: Array<{ x: number; z: number; h: number; rotY: number }> = [
        { x: -5.3, z: -2.4, h: 1.18, rotY: 0.36 },
        { x: 5.3, z: -2.4, h: 1.18, rotY: -0.36 },
      ];

      const bulbGeo = new THREE.SphereGeometry(0.06, 12, 10);
      for (const spec of specs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, 0.0, spec.z);
        lGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(roofLamp.geometry, lampMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        const bulbY = spec.h * 0.78;
        const coreMat = new THREE.MeshStandardMaterial({
          color: '#fff0d0',
          emissive: '#ff9c38',
          emissiveIntensity: 2.2,
          roughness: 0.22,
        });
        this.lampCoreMats.push(coreMat);
        const bulb = new THREE.Mesh(bulbGeo, coreMat);
        bulb.scale.set(0.85, 1.25, 0.85);
        bulb.position.set(0, bulbY, 0);
        lGroup.add(bulb);

        const light = new THREE.PointLight('#ffa048', 0, 8.5, 1.55);
        light.position.set(0, bulbY + 0.04, 0.04);
        light.userData.baseIntensity = 1.9;
        lGroup.add(light);
        this.lampLights.push(light);

        this.heroGroup.add(lGroup);
      }
      this.lampReady = true;
    } catch (err) {
      console.error('[TokyoRainRooftopWorld] Failed to load rooftop lamps:', err);
      this.lampReady = true;
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.lampReady;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['tokyo-rain'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.rooftopMat.uniforms.uTime.value = elapsed;
    this.rooftopMat.uniforms.uBlend.value = ease;
    this.rooftopMat.uniforms.uAudioEnergy.value = e;
    this.rooftopMesh.position.y = THREE.MathUtils.lerp(-0.016, -0.001, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.terraceGroup.position.y = riseY;
    this.terraceGroup.visible = ease > 0.04;
    this.heroGroup.position.y = riseY;
    this.heroGroup.visible = ease > 0.05;

    this.lampLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 1.8;
      light.intensity = base * ease * (0.95 + Math.sin(elapsed * 2.2 + i) * 0.05);
    });
    this.lampCoreMats.forEach((mat) => {
      mat.emissiveIntensity = (2.15 + e * 0.28) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.8;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.rainMat.uniforms.uTime.value = elapsed;
    this.rainMat.uniforms.uBlend.value = ease;
    const instGeo = this.rainMesh.geometry as THREE.InstancedBufferGeometry;
    instGeo.instanceCount = Math.floor(this.rainTotal * Math.max(0.45, qualityScale));
  }

  public dispose(): void {
    this.disposed = true;
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
