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
  createCyberSignTexture,
  createMistCloudTexture,
  createSeededRandom,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector, loadNormalizedTripoGlb } from './TripoAssetLoader';

const CYBER_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CYBER_SKY_FRAG = /* glsl */ `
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

    // Deep Blade Runner 2049 wet noir indigo-violet canyon smog sky
    vec3 smogHorizon = vec3(0.115, 0.058, 0.205);
    vec3 midIndigo = vec3(0.038, 0.026, 0.095);
    vec3 deepZenith = vec3(0.010, 0.008, 0.030);

    vec3 col = mix(smogHorizon, midIndigo, smoothstep(-0.04, 0.34, h));
    col = mix(col, deepZenith, smoothstep(0.28, 0.88, h));

    float mist = fbm(vec2(az * 2.8 + uTime * 0.022, h * 5.0 + 1.1));
    float canyonGlow = exp(-pow(dir.x * 2.2, 2.0)) * smoothstep(0.58, 0.0, h) * step(dir.z, 0.15);
    vec3 neonHaze = mix(
      vec3(0.74, 0.18, 0.88),
      vec3(0.10, 0.76, 0.94),
      0.5 + 0.5 * sin(uTime * 0.32 + dir.x * 2.8)
    );
    col += neonHaze * canyonGlow * (0.24 + mist * 0.18 + uAudioEnergy * 0.14);

    // Thick glowing neon smog veil blurring the distant rain canyon seamlessly
    float horizonBand = exp(-pow((h - 0.04) / 0.22, 2.0));
    col += vec3(0.20, 0.095, 0.32) * horizonBand * (0.26 + mist * 0.22);

    col = min(col, vec3(0.84));
    gl_FragColor = vec4(col, uBlend);
  }
`;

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
        float life = fract(t * (0.6 + h1 * 0.4) + h2);
        vec2 c = o + (vec2(h1, h2) - 0.5) * 0.6;
        float d = length(gv - c);
        acc += exp(-pow((d - life * 0.45) / 0.030, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.1, life);
      }
    }
    return clamp(acc, 0.0, 1.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    float dist = length(p);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float wet = smoothstep(0.26, 0.64, noise(p * 0.44) * 0.6 + noise(p * 1.4) * 0.4);
    float rip = rainRipples(p * 1.28, uTime) * wet;

    vec3 N = normalize(vec3(
      (noise(p * 5.0 + uTime * 0.24) - 0.5) * 0.09 + rip * 0.16,
      1.0,
      (noise(p * 5.0 - uTime * 0.24 + 6.0) - 0.5) * 0.09 + rip * 0.16
    ));
    float fresnel = mix(0.18, 0.82, wet) * pow(1.0 - max(0.0, dot(N, V)), 2.5) + wet * 0.24;

    vec3 asphalt = vec3(0.018, 0.016, 0.032);
    vec2 tile = abs(fract(p * 0.65) - 0.5) / 0.02;
    float seam = 1.0 - clamp(min(tile.x, tile.y), 0.0, 1.0);
    asphalt *= 1.0 - seam * 0.42;

    float leftMagenta = exp(-pow((p.x + 5.2) / 3.0, 2.0));
    float rightCyan = exp(-pow((p.x - 5.2) / 3.0, 2.0));
    float streakNoise = 0.65 + 0.35 * sin(p.y * 0.85 + noise(p * 2.1) * 4.2);

    vec3 refl = vec3(0.04, 0.025, 0.09);
    refl += vec3(0.94, 0.18, 0.86) * leftMagenta * streakNoise * (0.58 + uAudioEnergy * 0.18);
    refl += vec3(0.10, 0.84, 0.98) * rightCyan * streakNoise * (0.58 + uAudioEnergy * 0.18);

    vec3 col = mix(asphalt, refl, clamp(fresnel, 0.0, 0.88));

    // Recessed subtle neon guide rails flanking the wet cyberpunk street
    float curbLine = exp(-pow((abs(p.x) - 5.5) / 0.075, 2.0)) * smoothstep(8.0, -24.0, p.y);
    col += mix(vec3(0.92, 0.24, 0.86), vec3(0.14, 0.86, 0.96), step(0.0, p.x)) * curbLine * 0.72;
    col += mix(vec3(0.95, 0.38, 0.95), vec3(0.28, 0.90, 1.0), step(0.0, p.x)) * rip * 0.32;

    // Grounding shadow under walnut credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.3, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.40, underShelf);

    float fogFactor = smoothstep(9.0, 32.0, dist);
    col = mix(col, uFogColor, fogFactor * 0.92);

    float mirrorWindow = smoothstep(15.0, 4.5, dist) * wet;
    float alpha = mix(0.94, 0.46, mirrorWindow * 0.88) * smoothstep(48.0, 34.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.82)), alpha);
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
    float across = pow(max(0.0, sin(vUv.x * 3.14159265)), 2.4);
    float along = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
    float alpha = across * along * (0.14 + uAudioEnergy * 0.06) * uBlend;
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
    vec3 c = mix(vec3(0.34, 0.90, 1.0), vec3(0.96, 0.42, 0.94), vHue);
    gl_FragColor = vec4(c, vAlpha * 0.17 * uBlend);
  }
`;

/**
 * Cyber Midnight Vinyl Bar Dreamworld (v6.2 — Wet Noir Blade Runner 2049 Overhaul):
 * - Eliminates pale gray clay look by darkening & pushing Tripo brutalist hulls deeper into
 *   violet-cyan volumetric rain mist with procedural glowing micro-windows & razor-sharp rim sheen!
 * - Adds overhead industrial skybridge trusses, draped wet power cables, sweeping cyan/magenta
 *   volumetric searchlight beams, and crisp holographic bilingual neon signs!
 * - Calibrated foreground street kiosks (`cyber-street-props.glb`) with dark wet gunmetal finish
 *   and zero album cover glare!
 */
export class CyberNeonAlleyWorld implements IDreamworldScene {
  public readonly id = 'neon-bar' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group();
  private tripoCanyonGroup = new THREE.Group();
  private architectureGroup = new THREE.Group();
  private signsGroup = new THREE.Group();

  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private streetMat: THREE.ShaderMaterial;
  private streetMesh: THREE.Mesh;
  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 280;

  private searchlights: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; baseRotZ: number; phase: number }> = [];
  private signMats: Array<{
    mat: THREE.MeshStandardMaterial;
    baseIntensity: number;
    phase: number;
  }> = [];
  private neonLights: THREE.PointLight[] = [];
  private steamPlanes: Array<{
    mesh: THREE.Mesh;
    baseY: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-cyber-neon-alley-v62';
    this.root.visible = false;

    const rnd = createSeededRandom(2049);

    // 1. Deep Noir Violet-Cyan Cyberpunk Smog Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: CYBER_SKY_VERT,
      fragmentShader: CYBER_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time Physical HDR-Safe Wet Neon Street Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(24, 40),
      0x5a4282,
      [this.tripoCanyonGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Rain-Slicked Basalt Neon Avenue Overlay (y = -0.003)
    const streetGeo = new THREE.PlaneGeometry(94, 94, 1, 1);
    streetGeo.rotateX(-Math.PI / 2);
    this.streetMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['neon-bar'].fogColor) },
      },
      vertexShader: NEON_STREET_VERT,
      fragmentShader: NEON_STREET_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.streetMesh = new THREE.Mesh(streetGeo, this.streetMat);
    this.streetMesh.position.y = -0.003;
    this.root.add(this.streetMesh);

    this.tripoHeroGroup.name = 'tripo-cyber-street-props';
    this.tripoCanyonGroup.name = 'tripo-cyber-canyon-buildings';
    this.root.add(
      this.tripoHeroGroup,
      this.tripoCanyonGroup,
      this.architectureGroup,
      this.signsGroup
    );

    // 4. Overhead Dark-Steel Skybridges, Draped Cables & Sweeping Volumetric Searchlights
    this.buildOverheadArchitectureAndSearchlights();

    // 5. Curated Holographic Neon Kanji/English Signs framing the misty canyon
    this.buildNeonSigns();

    // 6. Layered Hazy Neon Smog Mist Ribbons + Rising Street Steam Plumes
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 14; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#9846c8' : '#269cc4',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 13.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 32.0;
      mPlane.position.set(mx, 1.6 + rnd() * 4.6, -9.0 - rnd() * 20.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.12 + rnd() * 0.15,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.15 + rnd() * 0.08,
      });
      this.root.add(mPlane);
    }

    for (let i = 0; i < 8; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#c860e8' : '#36ccf2',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 4.6), sMat);
      const side = i % 2 === 0 ? -1 : 1;
      const sx = side * (5.6 + rnd() * 2.4);
      const sy = 1.6 + rnd() * 1.4;
      const sz = -4.6 - rnd() * 14.0;
      sPlane.position.set(sx, sy, sz);
      this.steamPlanes.push({
        mesh: sPlane,
        baseY: sy,
        speed: 0.30 + rnd() * 0.22,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.11 + rnd() * 0.06,
      });
      this.root.add(sPlane);
    }

    // 7. Magenta & Cyan Cyberpunk Rain Streaks
    const baseStreak = new THREE.PlaneGeometry(0.015, 0.72);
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

    // 8. Load Kimi's 3 Tripo PBR Cyberpunk Assets
    void this.populateTripoAssets();
  }

  private buildOverheadArchitectureAndSearchlights(): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#11101b',
      roughness: 0.42,
      metalness: 0.82,
      envMapIntensity: 0.35,
    });
    const stripCyan = new THREE.MeshStandardMaterial({
      color: '#aaf6ff',
      emissive: '#18e0ff',
      emissiveIntensity: 1.9,
      roughness: 0.25,
    });
    const stripMagenta = new THREE.MeshStandardMaterial({
      color: '#ffc6fa',
      emissive: '#ff34dc',
      emissiveIntensity: 1.9,
      roughness: 0.25,
    });

    // High dark-steel industrial skybridges receding in the upper canyon mist (well above giant vinyl!)
    const bridgeSpecs: Array<{ y: number; z: number; span: number; stripMat: THREE.MeshStandardMaterial }> = [
      { y: 11.2, z: -15.5, span: 23.0, stripMat: stripCyan },
      { y: 12.6, z: -23.5, span: 25.0, stripMat: stripMagenta },
    ];
    for (const b of bridgeSpecs) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(b.span, 0.72, 1.4), steelMat);
      girder.position.set(0, b.y, b.z);
      this.architectureGroup.add(girder);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(b.span * 0.84, 0.06, 0.08), b.stripMat);
      strip.position.set(0, b.y - 0.38, b.z + 0.68);
      this.architectureGroup.add(strip);
    }

    // Draped catenary wet cyberpunk street cables framing the upper left/right corners
    const cableMat = new THREE.MeshBasicMaterial({ color: '#0c0b16' });
    const cableZList = [-9.5, -13.5, -18.5];
    cableZList.forEach((cz, idx) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-12.5, 9.8 + idx * 0.6, cz),
        new THREE.Vector3(-4.0, 8.8 + idx * 0.55, cz + 0.3),
        new THREE.Vector3(4.0, 9.1 + idx * 0.5, cz - 0.2),
        new THREE.Vector3(12.5, 10.2 + idx * 0.6, cz),
      ]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.032, 6, false), cableMat);
      this.architectureGroup.add(tube);
    });

    // 2 Sweeping Blade Runner Volumetric Searchlight Cones cutting slowly through the distant smog sky!
    const beamSpecs: Array<{ x: number; z: number; color: string; baseRotZ: number; phase: number }> = [
      { x: -6.2, z: -24.0, color: '#24e0ff', baseRotZ: -0.32, phase: 0.0 },
      { x: 6.4, z: -26.0, color: '#f444e2', baseRotZ: 0.28, phase: 2.1 },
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
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 24.0), bMat);
      beam.position.set(bs.x, 10.5, bs.z);
      beam.rotation.z = bs.baseRotZ;
      this.searchlights.push({ mesh: beam, mat: bMat, baseRotZ: bs.baseRotZ, phase: bs.phase });
      this.architectureGroup.add(beam);
    }
  }

  private buildNeonSigns(): void {
      const signSpecs: Array<{
      x: number;
      y: number;
      z: number;
      w: number;
      h: number;
      rotY: number;
      primary: string;
      secondary: string;
      color: string;
      vertical: boolean;
      lightColor: string;
    }> = [
      {
        x: -7.1,
        y: 5.2,
        z: -6.4,
        w: 1.55,
        h: 3.55,
        rotY: 0.44,
        primary: '深夜黑胶',
        secondary: 'HI-FI',
        color: '#ff42dc',
        vertical: true,
        lightColor: '#f43cd0',
      },
      {
        x: 7.2,
        y: 5.5,
        z: -7.4,
        w: 1.55,
        h: 3.55,
        rotY: -0.44,
        primary: '电音唱片',
        secondary: '24H',
        color: '#22e8ff',
        vertical: true,
        lightColor: '#1ed8f2',
      },
      {
        x: -7.4,
        y: 7.2,
        z: -13.6,
        w: 3.5,
        h: 1.35,
        rotY: 0.34,
        primary: 'VINYL FM',
        secondary: 'ANALOG',
        color: '#ff9038',
        vertical: false,
        lightColor: '#ff8a30',
      },
      {
        x: 7.5,
        y: 7.4,
        z: -14.8,
        w: 3.3,
        h: 1.32,
        rotY: -0.34,
        primary: '音律梦境',
        secondary: 'CLUB',
        color: '#c458ff',
        vertical: false,
        lightColor: '#b850ff',
      },
    ];

    const frameMat = new THREE.MeshStandardMaterial({
      color: '#11101d',
      roughness: 0.42,
      metalness: 0.82,
    });

    signSpecs.forEach((spec, idx) => {
      const tex = createCyberSignTexture(
        [spec.primary, spec.secondary],
        spec.color,
        spec.lightColor,
        spec.vertical
      );
      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 1.5,
        roughness: 0.24,
        metalness: 0.1,
      });
      this.signMats.push({ mat: faceMat, baseIntensity: 1.5, phase: idx * 1.7 });

      const group = new THREE.Group();
      group.position.set(spec.x, spec.y, spec.z);
      group.rotation.y = spec.rotY;

      const box = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, 0.14), [
        frameMat,
        frameMat,
        frameMat,
        frameMat,
        faceMat,
        faceMat,
      ]);
      group.add(box);

      const light = new THREE.PointLight(spec.lightColor, 0, 13.0, 1.5);
      light.position.set(spec.x > 0 ? -0.9 : 0.9, -0.3, 0.7);
      light.userData.baseIntensity = idx < 2 ? 2.4 : 1.7;
      group.add(light);
      this.neonLights.push(light);

      this.signsGroup.add(group);
    });
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [buildingA, buildingB, streetProps] = await Promise.all([
        loadNormalizedTripoGlb('cyber-building-a.glb'),
        loadNormalizedTripoGlb('cyber-building-b.glb'),
        loadNormalizedTripoGlb('cyber-street-props.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 3 Dark Wet Gunmetal Street Vinyl Kiosks (pushed slightly further out, ZERO album cover glare!) ---
      const propMat = streetProps.material.clone();
      propMat.roughness = 0.36;
      propMat.metalness = 0.58;
      propMat.envMapIntensity = 0.38;
      attachDreamcoreAtmosphere(propMat, {
        fogColor: '#140826',
        fogDensity: 0.026,
        heightFogY: 2.2,
        heightFogStrength: 0.30,
        sunDir: [-0.45, 0.45, -0.78],
        sunGlowColor: '#b842e8',
        sunGlowStrength: 0.38,
        rimColor: '#2ce4ff',
        rimStrength: 0.42,
        albedoScale: 0.52,
      });

      const propSpecs: Array<{ x: number; z: number; h: number; rotY: number; glowHex: string }> = [
        { x: -6.15, z: -3.85, h: 2.45, rotY: 0.62, glowHex: '#ff44d8' },
        { x: 6.25, z: -4.2, h: 2.5, rotY: -0.66, glowHex: '#24e4ff' },
        { x: -6.5, z: -11.4, h: 2.38, rotY: 0.44, glowHex: '#b854ff' },
      ];

      for (const spec of propSpecs) {
        const pGroup = new THREE.Group();
        pGroup.position.set(spec.x, 0.0, spec.z);
        pGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(streetProps.geometry, propMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        pGroup.add(mesh);

        const light = new THREE.PointLight(spec.glowHex, 0, 7.8, 1.65);
        light.position.set(0, spec.h * 0.72, -0.2);
        light.userData.baseIntensity = 1.1;
        pGroup.add(light);
        this.neonLights.push(light);

        this.tripoHeroGroup.add(pGroup);
      }

      // --- B. Dark Wet Noir Brutalist Cyber Canyon Buildings A & B (clean wet concrete + rim sheen, ZERO confetti squares!) ---
      const bAMat = buildingA.material.clone();
      bAMat.roughness = 0.36;
      bAMat.metalness = 0.46;
      bAMat.envMapIntensity = 0.26;
      attachDreamcoreAtmosphere(bAMat, {
        fogColor: '#130726',
        fogDensity: 0.032,
        heightFogY: 3.4,
        heightFogStrength: 0.48,
        sunDir: [0.0, 0.25, -0.96],
        sunGlowColor: '#a844e6',
        sunGlowStrength: 0.54,
        rimColor: '#26e2ff',
        rimStrength: 0.50,
        albedoScale: 0.32,
      });

      const bBMat = buildingB.material.clone();
      bBMat.roughness = 0.36;
      bBMat.metalness = 0.46;
      bBMat.envMapIntensity = 0.26;
      attachDreamcoreAtmosphere(bBMat, {
        fogColor: '#130726',
        fogDensity: 0.032,
        heightFogY: 3.4,
        heightFogStrength: 0.48,
        sunDir: [0.0, 0.25, -0.96],
        sunGlowColor: '#22c8ec',
        sunGlowStrength: 0.54,
        rimColor: '#f642dc',
        rimStrength: 0.50,
        albedoScale: 0.32,
      });

      // Pushed slightly wider (x = ±13.6..±16) so the glowing bilingual holographic neon billboards float cleanly in front!
      const buildingAPlacements: Array<[number, number, number, number]> = [
        [-13.4, -3.8, 18.5, Math.PI * 0.5],
        [-13.8, -12.2, 22.0, Math.PI * 0.5],
        [-14.2, -20.8, 25.0, Math.PI * 0.48],
        [-15.4, -28.8, 26.5, Math.PI * 0.42],
        [13.4, -4.4, 19.0, -Math.PI * 0.5],
        [13.8, -13.0, 22.5, -Math.PI * 0.5],
        [14.4, -21.4, 25.0, -Math.PI * 0.48],
        [15.6, -29.2, 26.5, -Math.PI * 0.42],
      ];

      const bAInst = new THREE.InstancedMesh(
        buildingA.geometry,
        bAMat,
        buildingAPlacements.length
      );
      buildingAPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.2, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        bAInst.setMatrixAt(i, dummy.matrix);
      });
      bAInst.instanceMatrix.needsUpdate = true;
      this.tripoCanyonGroup.add(bAInst);

      const buildingBPlacements: Array<[number, number, number, number]> = [
        [-13.8, -8.0, 20.2, Math.PI * 0.5],
        [-14.2, -16.6, 23.6, Math.PI * 0.5],
        [-14.8, -25.0, 25.8, Math.PI * 0.45],
        [-17.2, 1.8, 17.5, Math.PI * 0.5],
        [13.8, -8.6, 20.4, -Math.PI * 0.5],
        [14.2, -17.2, 23.8, -Math.PI * 0.5],
        [15.0, -25.4, 25.8, -Math.PI * 0.45],
        [17.2, 1.6, 17.6, -Math.PI * 0.5],
      ];

      const bBInst = new THREE.InstancedMesh(
        buildingB.geometry,
        bBMat,
        buildingBPlacements.length
      );
      buildingBPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.2, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        bBInst.setMatrixAt(i, dummy.matrix);
      });
      bBInst.instanceMatrix.needsUpdate = true;
      this.tripoCanyonGroup.add(bBInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[CyberNeonAlleyWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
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

    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uBlend.value = ease;
    this.skyMat.uniforms.uAudioEnergy.value = e;

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.streetMat.uniforms.uTime.value = elapsed;
    this.streetMat.uniforms.uBlend.value = ease;
    this.streetMat.uniforms.uAudioEnergy.value = e;
    this.streetMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoCanyonGroup.position.y = riseY;
    this.tripoCanyonGroup.visible = ease > 0.05;
    this.architectureGroup.position.y = riseY;
    this.architectureGroup.visible = ease > 0.05;
    this.signsGroup.position.y = riseY;
    this.signsGroup.visible = ease > 0.05;

    for (const sl of this.searchlights) {
      sl.mesh.rotation.z = sl.baseRotZ + Math.sin(elapsed * 0.42 + sl.phase) * 0.24;
      sl.mat.uniforms.uBlend.value = ease;
      sl.mat.uniforms.uAudioEnergy.value = e;
    }

    for (const s of this.signMats) {
      const hum = 0.92 + Math.sin(elapsed * 3.8 + s.phase) * 0.08 + e * 0.22;
      s.mat.emissiveIntensity = s.baseIntensity * ease * hum;
    }

    this.neonLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 1.8;
      light.intensity = base * ease * (0.92 + Math.sin(elapsed * 2.8 + i * 1.4) * 0.08 + e * 0.14);
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.6;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    for (const st of this.steamPlanes) {
      const cycle = (elapsed * st.speed + st.phase) % 1.0;
      st.mesh.position.y = st.baseY + cycle * 2.4;
      const env = Math.sin(cycle * Math.PI);
      (st.mesh.material as THREE.MeshBasicMaterial).opacity = st.baseOpacity * env * ease;
    }

    this.rainMat.uniforms.uTime.value = elapsed;
    this.rainMat.uniforms.uBlend.value = ease;
    const instGeo = this.rainMesh.geometry as THREE.InstancedBufferGeometry;
    instGeo.instanceCount = Math.floor(this.rainTotal * Math.max(0.45, qualityScale));
  }

  public dispose(): void {
    this.disposed = true;
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
