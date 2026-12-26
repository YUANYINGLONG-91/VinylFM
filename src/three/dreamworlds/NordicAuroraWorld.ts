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
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector } from './TripoAssetLoader';

const AURORA_RIBBON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float sway = sin(uv.x * 6.2 + uTime * 0.36 + uSeed) * 1.35
               + cos(uv.x * 11.5 - uTime * 0.24 + uSeed * 2.1) * 0.50;
    pos.z += sway * (0.35 + 0.65 * uv.y);
    pos.y += sin(uv.x * 4.2 - uTime * 0.20 + uSeed) * 0.55 * uv.y;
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

    float ray1 = noise(vec2(vUv.x * 26.0 + uTime * 0.24 + uSeed, vUv.y * 1.6 - uTime * 0.08));
    float ray2 = noise(vec2(vUv.x * 56.0 - uTime * 0.32 + uSeed * 1.7, vUv.y * 2.4));
    float rays = pow(clamp(ray1 * 0.68 + ray2 * 0.42, 0.0, 1.0), 1.65);

    float vertProfile = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.75);
    float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);

    vec3 emerald = vec3(0.10, 0.96, 0.58);
    vec3 cyan    = vec3(0.10, 0.74, 0.94);
    vec3 violet  = vec3(0.60, 0.24, 0.94);
    vec3 col = mix(emerald, cyan, smoothstep(0.14, 0.52, vUv.y));
    col = mix(col, violet, smoothstep(0.46, 0.88, vUv.y));

    float energy = 0.85 + uAudioEnergy * 0.32;
    float alpha = vertProfile * edgeFade * (0.24 + rays * 0.76) * 0.36 * energy * uBlend;
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(col * (1.0 + rays * 0.35), alpha);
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
 * Minimalist Glacial Obsidian Mirror Ice Shader:
 * - Mirror-smooth dark frozen fjord reflecting both the real 3D Aurora ribbons & starry bokeh dome
 *   through the HDR-safe physical Reflector underneath!
 * - Subtle hair-thin translucent glacial ice veins, frost-crystalline rim shimmer & warm hearth reflection pools.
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

    // Tiny crystalline ice glints catching moonlight
    vec2 glintCell = floor(p * 14.0);
    float gRnd = hash(glintCell);
    float glint = step(0.978, gRnd) * pow(max(0.0, sin(gRnd * 40.0 + dot(V.xz, vec2(16.0, 12.0)) + uTime * 0.9)), 10.0);

    // Deep obsidian-emerald polar ice body reflecting subtle aurora waves
    float auroraWave = 0.5 + 0.5 * sin(p.x * 0.35 + uTime * 0.32 + n1 * 2.5);
    vec3 col = vec3(0.018, 0.044, 0.075);
    col += mix(vec3(0.08, 0.44, 0.34), vec3(0.14, 0.32, 0.62), auroraWave) * (0.24 + frost * 0.35 + uAudioEnergy * 0.10);
    col += vec3(0.58, 0.82, 0.94) * vein * 0.24;
    col += vec3(0.88, 0.96, 1.0) * glint * smoothstep(18.0, 2.5, dist) * 0.65;

    // Warm golden hearth-fire reflection pools from our flanking Scandinavian fire-bowls (±4.75, -1.95)
    float l1 = exp(-dot(p - vec2(-4.75, -1.95), p - vec2(-4.75, -1.95)) * 0.18);
    float l2 = exp(-dot(p - vec2(4.75, -1.95), p - vec2(4.75, -1.95)) * 0.18);
    col += vec3(1.0, 0.50, 0.16) * (l1 + l2) * 0.40;

    // Seamless polar mist horizon melt into the f/1.4 Norwegian fjord aurora dome
    float fogAmt = smoothstep(12.0, 40.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.94);

    // Translucent ice mirror reveals real-time HDR-safe Reflector beneath!
    float alpha = mix(0.36, 0.92, smoothstep(7.0, 24.0, dist)) * smoothstep(50.0, 34.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.78)), alpha);
  }
`;

/**
 * Nordic Aurora Spatial Atelier (v7.0 — A+B Fusion):
 * - Background: National Geographic / Apple Vision Pro Norwegian midnight aurora fjord bokeh dome
 *   (`env-nordic-bokeh.jpg`) + live PMREM emerald-indigo polar reflections!
 * - Sky Sculpture: 3 sweeping real 3D undulating Aurora Borealis silk-curtain ribbons glowing in harmony
 *   and reflecting vividly onto the real-time HDR-safe glacial obsidian mirror ice!
 * - Foreground Luxury: Zero chunky AI snow trees — sleek dark basalt sanctuary plinth flanked by
 *   2 Scandinavian minimalist matte-black steel & glass warm hearth fire-bowls + drifting snowflakes!
 */
export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private auroraGroup = new THREE.Group();
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;
  private plinthGroup = new THREE.Group();

  private auroraMats: THREE.ShaderMaterial[] = [];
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

  constructor() {
    this.root.name = 'dreamworld-nordic-spatial-atelier-v70';
    this.root.visible = false;

    const rnd = createSeededRandom(69649);

    // 1. Fine-Art Norwegian Midnight Aurora Fjord Bokeh Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-nordic-bokeh.jpg',
      blurRadius: 0.0085,
      exposure: 0.90,
      horizonShift: -0.02,
      hemiSpan: 2.85,
      vertSpan: 1.55,
      zenithColor: '#071222',
      mistColor: '#0c2032',
      mistStrength: 0.22,
      accentGlow: '#3ae8b2',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. 3 Sweeping Real 3D Undulating Aurora Silk-Curtain Meshes (vividly reflected in the ice!)
    this.buildVolumetricAuroraRibbons();
    this.root.add(this.auroraGroup);

    // 3. Real-Time HDR-Safe Glacial Mirror Fjord Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(new THREE.CircleGeometry(24, 48), 0x4f8494, [], 512);
    this.root.add(this.mirrorReflector);

    // 4. Translucent Glacial Obsidian Mirror Ice Overlay (y = -0.003)
    const groundGeo = new THREE.PlaneGeometry(96, 96, 1, 1);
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
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    // 5. Minimalist Dark Basalt Sanctuary Plinth + 2 Scandinavian Architectural Hearth Fire-Bowls
    this.buildScandinavianSanctuary();
    this.root.add(this.plinthGroup);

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
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.08 + rnd() * 0.12,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.09 + rnd() * 0.06,
      });
      this.root.add(mPlane);
    }

    // 7. Gentle Drifting Arctic Crystalline Snowflakes
    this.snowPos = new Float32Array(this.totalSnowCount * 3);
    this.snowSpeeds = new Float32Array(this.totalSnowCount);
    for (let i = 0; i < this.totalSnowCount; i++) {
      this.snowPos[i * 3] = (rnd() - 0.5) * 24.0;
      this.snowPos[i * 3 + 1] = rnd() * 14.0;
      this.snowPos[i * 3 + 2] = -16.0 + rnd() * 21.0;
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
    this.root.add(this.snowPoints);
  }

  private buildScandinavianSanctuary(): void {
    const basaltMat = new THREE.MeshStandardMaterial({
      color: '#131820',
      roughness: 0.34,
      metalness: 0.18,
      envMapIntensity: 0.85,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#171a20',
      roughness: 0.28,
      metalness: 0.86,
      envMapIntensity: 0.95,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#ffe0c0',
      roughness: 0.10,
      metalness: 0.04,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    // Low dark basalt plinth floating smoothly over the frozen mirror fjord
    const plinth = new THREE.Mesh(new RoundedBoxGeometry(8.5, 0.09, 3.1, 3, 0.03), basaltMat);
    plinth.position.set(0, -0.048, 0.05);
    plinth.receiveShadow = true;
    this.plinthGroup.add(plinth);
    this.plinthGroup.add(createContactShadowDisk(8.2, 3.1, 0.66));

    // Two sleek Scandinavian architectural black-steel & glass warm hearth fire-bowls flanking left & right!
    for (const side of [-1, 1]) {
      const hg = new THREE.Group();
      hg.position.set(side * 4.75, -0.02, -1.95);

      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.44, 32), basaltMat);
      ped.position.y = 0.22;
      ped.castShadow = true;
      hg.add(ped);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.30, 0.14, 32), steelMat);
      bowl.position.y = 0.50;
      hg.add(bowl);

      // Tempered glass wind-guard ring around glowing hearth embers
      const windGuard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.34, 32, 1, true),
        glassMat
      );
      windGuard.position.y = 0.72;
      hg.add(windGuard);

      const emberMat = new THREE.MeshStandardMaterial({
        color: '#ffebd0',
        emissive: '#ff7a20',
        emissiveIntensity: 2.6,
        roughness: 0.3,
      });
      this.emberMats.push(emberMat);

      const emberCore = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), emberMat);
      emberCore.scale.set(1.3, 0.65, 1.3);
      emberCore.position.y = 0.58;
      hg.add(emberCore);

      const flameTip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 12), emberMat);
      flameTip.scale.set(0.85, 1.6, 0.85);
      flameTip.position.y = 0.70;
      hg.add(flameTip);

      const light = new THREE.PointLight('#ff8c30', 0, 10.5, 1.48);
      light.position.set(0, 0.78, 0);
      light.userData.baseIntensity = 2.4;
      hg.add(light);
      this.hearthLights.push(light);

      this.plinthGroup.add(hg);
    }
  }

  private buildVolumetricAuroraRibbons(): void {
    const ribbonSpecs: Array<{ points: THREE.Vector3[]; height: number; seed: number }> = [
      {
        points: [
          new THREE.Vector3(-28, 8.2, -24),
          new THREE.Vector3(-12, 9.4, -28),
          new THREE.Vector3(3, 8.6, -25),
          new THREE.Vector3(18, 9.6, -29),
          new THREE.Vector3(32, 8.4, -24),
        ],
        height: 11.0,
        seed: 0.4,
      },
      {
        points: [
          new THREE.Vector3(-32, 10.0, -34),
          new THREE.Vector3(-10, 11.2, -30),
          new THREE.Vector3(8, 10.4, -35),
          new THREE.Vector3(28, 11.4, -31),
        ],
        height: 12.5,
        seed: 2.3,
      },
    ];

    for (const spec of ribbonSpecs) {
      const curve = new THREE.CatmullRomCurve3(spec.points);
      const segU = 56;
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

  public isReady(): boolean {
    return this.bokehDome.isLoaded;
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
    for (const am of this.auroraMats) {
      am.uniforms.uTime.value = elapsed;
      am.uniforms.uBlend.value = ease;
      am.uniforms.uAudioEnergy.value = e;
    }

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.position.y = riseY;
    this.plinthGroup.visible = ease > 0.04;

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
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
