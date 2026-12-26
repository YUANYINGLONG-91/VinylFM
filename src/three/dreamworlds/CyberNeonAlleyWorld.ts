import * as THREE from 'three';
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
import { createSafeHdrReflector } from './TripoAssetLoader';

const NEON_STREET_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const NEON_STREET_FRAG = /* glsl */ `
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

  float rainRipples(vec2 uv, float t) {
    vec2 cell = floor(uv);
    vec2 gv = fract(uv) - 0.5;
    float acc = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 id = cell + o;
        float h1 = hash(id);
        float h2 = hash(id + 23.7);
        float life = fract(t * (0.58 + h1 * 0.42) + h2);
        vec2 c = o + (vec2(h1, h2) - 0.5) * 0.6;
        float d = length(gv - c);
        acc += exp(-pow((d - life * 0.45) / 0.028, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.1, life);
      }
    }
    return clamp(acc, 0.0, 1.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    float dist = length(p);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float wet = smoothstep(0.24, 0.62, noise(p * 0.42) * 0.6 + noise(p * 1.4) * 0.4);
    float rip = rainRipples(p * 1.30, uTime) * wet;

    vec3 N = normalize(vec3(
      (noise(p * 4.8 + uTime * 0.22) - 0.5) * 0.08 + rip * 0.14,
      1.0,
      (noise(p * 4.8 - uTime * 0.22 + 6.0) - 0.5) * 0.08 + rip * 0.14
    ));
    float fresnel = mix(0.18, 0.80, wet) * pow(1.0 - max(0.0, dot(N, V)), 2.5) + wet * 0.22;

    // Honed obsidian basalt wet gallery floor
    vec3 asphalt = vec3(0.014, 0.012, 0.024);
    vec2 tile = abs(fract(p * 0.55) - 0.5) / 0.016;
    float seam = 1.0 - clamp(min(tile.x, tile.y), 0.0, 1.0);
    asphalt *= 1.0 - seam * 0.42;

    float leftMagenta = exp(-pow((p.x + 5.6) / 3.2, 2.0));
    float rightCyan = exp(-pow((p.x - 5.6) / 3.2, 2.0));
    float streakNoise = 0.65 + 0.35 * sin(p.y * 0.85 + noise(p * 2.1) * 4.2);

    vec3 refl = vec3(0.032, 0.020, 0.072);
    refl += vec3(0.92, 0.20, 0.86) * leftMagenta * streakNoise * (0.48 + uAudioEnergy * 0.18);
    refl += vec3(0.10, 0.84, 0.98) * rightCyan * streakNoise * (0.48 + uAudioEnergy * 0.18);

    vec3 col = mix(asphalt, refl, clamp(fresnel, 0.0, 0.86));

    // Ultra-sleek recessed hairline architectural neon floor channels flanking the listening sanctuary
    float curbLine = exp(-pow((abs(p.x) - 5.8) / 0.045, 2.0)) * smoothstep(8.0, -28.0, p.y);
    col += mix(vec3(0.96, 0.24, 0.88), vec3(0.12, 0.88, 0.98), step(0.0, p.x)) * curbLine * 0.85;
    col += mix(vec3(0.95, 0.38, 0.95), vec3(0.28, 0.90, 1.0), step(0.0, p.x)) * rip * 0.30;

    float fogAmt = smoothstep(11.0, 38.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.94);

    // Translucent mirror street reveals real-time HDR-safe Reflector beneath!
    float mirrorWindow = smoothstep(18.0, 4.5, dist) * (0.45 + 0.55 * wet);
    float alpha = mix(0.92, 0.40, mirrorWindow * 0.90) * smoothstep(50.0, 34.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.80)), alpha);
  }
`;

const SEARCHLIGHT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SEARCHLIGHT_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3  uColor;
  uniform float uBlend;
  uniform float uAudioEnergy;
  varying vec2  vUv;
  void main() {
    if (uBlend <= 0.002) discard;
    float across = pow(max(0.0, sin(vUv.x * 3.14159265)), 2.6);
    float along = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.20, vUv.y);
    float alpha = across * along * (0.12 + uAudioEnergy * 0.05) * uBlend;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const CYBER_RAIN_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aOffset;
  attribute float aSpeed;
  attribute float aHue;
  varying float vAlpha;
  varying float vHue;
  void main() {
    vec3 pos = position;
    float fallY = mod(aOffset.y - uTime * aSpeed, 16.0) - 1.0;
    vec3 wc = vec3(aOffset.x, fallY, aOffset.z);
    vec4 mv = viewMatrix * modelMatrix * vec4(wc, 1.0);
    mv.xy += pos.xy;
    vAlpha = smoothstep(-0.5, 1.4, fallY) * smoothstep(14.5, 11.0, fallY);
    vHue = aHue;
    gl_Position = projectionMatrix * mv;
  }
`;

const CYBER_RAIN_FRAG = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying float vAlpha;
  varying float vHue;
  void main() {
    if (uBlend <= 0.002) discard;
    vec3 c = mix(vec3(0.32, 0.90, 1.0), vec3(0.96, 0.40, 0.94), vHue);
    gl_FragColor = vec4(c, vAlpha * 0.17 * uBlend);
  }
`;

/**
 * Cyber Midnight Spatial Atelier (v7.0 — A+B Fusion: TeamLab × Blade Runner 2049):
 * - Background: Roger Deakins neo-noir rainy megalopolis f/1.4 bokeh panorama (`env-cyber-bokeh.jpg`)
 *   powering live PMREM cyan-magenta-indigo physical reflections across black vinyl & brushed steel!
 * - Foreground Luxury Architecture (ZERO lumpy AI clay walls!): 3 receding minimalist matte-black
 *   monolithic steel light portals inlaid with razor-thin electric-cyan & magenta architectural light
 *   tubes, real-time HDR-safe wet obsidian mirror street with raindrop ripples, sweeping volumetric
 *   searchlight beams, backlit rain mist, and dual-tone cyber rain!
 */
export class CyberNeonAlleyWorld implements IDreamworldScene {
  public readonly id = 'neon-bar' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private mirrorReflector: Reflector;
  private streetMat: THREE.ShaderMaterial;
  private streetMesh: THREE.Mesh;
  private portalGroup = new THREE.Group();

  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 260;

  private portalTubeMats: Array<{ mat: THREE.MeshStandardMaterial; base: number; phase: number }> = [];
  private neonLights: THREE.PointLight[] = [];
  private searchlights: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; baseRotZ: number; phase: number }> = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];

  constructor() {
    this.root.name = 'dreamworld-cyber-spatial-atelier-v70';
    this.root.visible = false;

    const rnd = createSeededRandom(2049);

    // 1. Roger Deakins Blade Runner 2049 Rain-Smog Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-cyber-bokeh.jpg',
      blurRadius: 0.012,
      exposure: 0.96,
      horizonShift: -0.025,
      hemiSpan: 2.85,
      vertSpan: 1.55,
      zenithColor: '#090916',
      mistColor: '#130b24',
      mistStrength: 0.24,
      accentGlow: '#a844e8',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Real-Time HDR-Safe Wet Obsidian Mirror Street Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(new THREE.CircleGeometry(24, 48), 0x5c4684, [], 512);
    this.root.add(this.mirrorReflector);

    // 3. Rain-Rippled Obsidian Basalt Mirror Overlay (y = -0.003)
    const streetGeo = new THREE.PlaneGeometry(96, 96, 1, 1);
    streetGeo.rotateX(-Math.PI / 2);
    this.streetMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color('#130b24') },
      },
      vertexShader: NEON_STREET_VERT,
      fragmentShader: NEON_STREET_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.streetMesh = new THREE.Mesh(streetGeo, this.streetMat);
    this.streetMesh.position.y = -0.003;
    this.root.add(this.streetMesh);

    // 4. Minimalist James-Turrell / TeamLab Monolithic Architectural Light Portals + Contact Shadow
    this.buildMonolithicLightPortals();
    this.root.add(this.portalGroup);

    // 5. Layered Backlit Violet-Cyan Rain Mist drifting softly through the receding portals
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 10; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#9444c8' : '#2498c0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 14.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.36), mMat);
      const mx = (rnd() - 0.5) * 34.0;
      mPlane.position.set(mx, 1.1 + rnd() * 3.8, -10.0 - rnd() * 20.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.10 + rnd() * 0.14,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.10 + rnd() * 0.06,
      });
      this.root.add(mPlane);
    }

    // 6. Dual-Tone Magenta & Cyan Cyberpunk Rain Streaks
    const baseStreak = new THREE.PlaneGeometry(0.014, 0.72);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseStreak.index;
    instGeo.attributes.position = baseStreak.attributes.position;
    const offsets = new Float32Array(this.rainTotal * 3);
    const speeds = new Float32Array(this.rainTotal);
    const hues = new Float32Array(this.rainTotal);
    for (let i = 0; i < this.rainTotal; i++) {
      offsets[i * 3] = (rnd() - 0.5) * 24.0;
      offsets[i * 3 + 1] = rnd() * 16.0;
      offsets[i * 3 + 2] = -18.0 + rnd() * 22.0;
      speeds[i] = 11.0 + rnd() * 5.0;
      hues[i] = rnd();
    }
    instGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    instGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
    instGeo.setAttribute('aHue', new THREE.InstancedBufferAttribute(hues, 1));
    instGeo.instanceCount = this.rainTotal;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
      },
      vertexShader: CYBER_RAIN_VERT,
      fragmentShader: CYBER_RAIN_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainMesh = new THREE.Mesh(instGeo, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.root.add(this.rainMesh);
  }

  private buildMonolithicLightPortals(): void {
    const monolithMat = new THREE.MeshStandardMaterial({
      color: '#10101a',
      roughness: 0.28,
      metalness: 0.82,
      envMapIntensity: 0.95,
    });

    // 3 Receding High-Fashion Architectural Steel & Neon Light Portals (strictly framing, NEVER blocking vinyl/lyrics!)
    const portalSpecs: Array<{
      z: number;
      halfW: number;
      height: number;
      leftHex: string;
      rightHex: string;
      topHex: string;
    }> = [
      { z: -7.6, halfW: 6.8, height: 10.6, leftHex: '#ff34dc', rightHex: '#18e2ff', topHex: '#9a58ff' },
      { z: -15.4, halfW: 7.4, height: 11.6, leftHex: '#b448ff', rightHex: '#20d8f8', topHex: '#ff6e40' },
      { z: -24.0, halfW: 8.2, height: 12.6, leftHex: '#20d8f8', rightHex: '#ff34dc', topHex: '#884cff' },
    ];

    portalSpecs.forEach((ps, idx) => {
      const g = new THREE.Group();
      g.position.set(0, 0, ps.z);

      const colW = 0.42;
      const colD = 0.62;
      const leftCol = new THREE.Mesh(new THREE.BoxGeometry(colW, ps.height, colD), monolithMat);
      leftCol.position.set(-ps.halfW, ps.height * 0.5, 0);
      g.add(leftCol);

      const rightCol = new THREE.Mesh(new THREE.BoxGeometry(colW, ps.height, colD), monolithMat);
      rightCol.position.set(ps.halfW, ps.height * 0.5, 0);
      g.add(rightCol);

      const beam = new THREE.Mesh(new THREE.BoxGeometry(ps.halfW * 2 + colW, 0.44, colD), monolithMat);
      beam.position.set(0, ps.height, 0);
      g.add(beam);

      // Razor-thin inner glowing architectural light tubes (James Turrell / TeamLab precision!)
      const lTubeMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: new THREE.Color(ps.leftHex),
        emissiveIntensity: 1.9,
        roughness: 0.2,
      });
      const rTubeMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: new THREE.Color(ps.rightHex),
        emissiveIntensity: 1.9,
        roughness: 0.2,
      });
      const tTubeMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: new THREE.Color(ps.topHex),
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      this.portalTubeMats.push(
        { mat: lTubeMat, base: 1.9, phase: idx * 1.4 },
        { mat: rTubeMat, base: 1.9, phase: idx * 1.4 + 0.8 },
        { mat: tTubeMat, base: 1.5, phase: idx * 1.4 + 1.6 }
      );

      const lTube = new THREE.Mesh(new THREE.BoxGeometry(0.055, ps.height - 0.5, 0.055), lTubeMat);
      lTube.position.set(-ps.halfW + colW * 0.52, ps.height * 0.5, colD * 0.42);
      g.add(lTube);

      const rTube = new THREE.Mesh(new THREE.BoxGeometry(0.055, ps.height - 0.5, 0.055), rTubeMat);
      rTube.position.set(ps.halfW - colW * 0.52, ps.height * 0.5, colD * 0.42);
      g.add(rTube);

      const tTube = new THREE.Mesh(new THREE.BoxGeometry(ps.halfW * 2 - 0.4, 0.055, 0.055), tTubeMat);
      tTube.position.set(0, ps.height - 0.24, colD * 0.42);
      g.add(tTube);

      if (idx === 0) {
        const lLight = new THREE.PointLight(ps.leftHex, 0, 12.0, 1.55);
        lLight.position.set(-ps.halfW + 0.8, 3.6, 0.8);
        lLight.userData.baseIntensity = 2.0;
        g.add(lLight);

        const rLight = new THREE.PointLight(ps.rightHex, 0, 12.0, 1.55);
        rLight.position.set(ps.halfW - 0.8, 3.6, 0.8);
        rLight.userData.baseIntensity = 2.0;
        g.add(rLight);

        this.neonLights.push(lLight, rLight);
      }

      this.portalGroup.add(g);
    });

    // 2 Slow Sweeping Volumetric Searchlight Beams cutting through the distant neo-noir rain smog
    const beamSpecs: Array<{ x: number; z: number; color: string; baseRotZ: number; phase: number }> = [
      { x: -6.4, z: -26.0, color: '#24e0ff', baseRotZ: -0.30, phase: 0.0 },
      { x: 6.6, z: -28.0, color: '#f444e2', baseRotZ: 0.26, phase: 2.2 },
    ];
    for (const bs of beamSpecs) {
      const bMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(bs.color) },
          uBlend: { value: 0 },
          uAudioEnergy: { value: 0 },
        },
        vertexShader: SEARCHLIGHT_VERT,
        fragmentShader: SEARCHLIGHT_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 24.0), bMat);
      beam.position.set(bs.x, 10.5, bs.z);
      beam.rotation.z = bs.baseRotZ;
      this.searchlights.push({ mesh: beam, mat: bMat, baseRotZ: bs.baseRotZ, phase: bs.phase });
      this.portalGroup.add(beam);
    }

    this.portalGroup.add(createContactShadowDisk(8.2, 3.3, 0.70));
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['neon-bar'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.streetMat.uniforms.uTime.value = elapsed;
    this.streetMat.uniforms.uBlend.value = ease;
    this.streetMat.uniforms.uAudioEnergy.value = e;
    this.streetMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.portalGroup.position.y = riseY;
    this.portalGroup.visible = ease > 0.05;

    for (const pt of this.portalTubeMats) {
      const pulse = 0.90 + Math.sin(elapsed * 2.6 + pt.phase) * 0.10 + e * 0.30;
      pt.mat.emissiveIntensity = pt.base * ease * pulse;
    }

    for (const sl of this.searchlights) {
      sl.mesh.rotation.z = sl.baseRotZ + Math.sin(elapsed * 0.38 + sl.phase) * 0.24;
      sl.mat.uniforms.uBlend.value = ease;
      sl.mat.uniforms.uAudioEnergy.value = e;
    }

    this.neonLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 1.9;
      light.intensity = base * ease * (0.92 + Math.sin(elapsed * 2.4 + i * 1.4) * 0.08 + e * 0.14);
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.6;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.rainMat.uniforms.uTime.value = elapsed;
    this.rainMat.uniforms.uBlend.value = ease;
    const instGeo = this.rainMesh.geometry as THREE.InstancedBufferGeometry;
    instGeo.instanceCount = Math.floor(this.rainTotal * Math.max(0.45, qualityScale));
  }

  public dispose(): void {
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
