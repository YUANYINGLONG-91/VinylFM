import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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

const TOKYO_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TOKYO_SKY_FRAG = /* glsl */ `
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
    float h = clamp(dir.y, -0.2, 1.0);
    float az = atan(dir.x, -dir.z);

    // Deep rainy midnight Tokyo slate-indigo overcast cloud deck
    vec3 cityMist = vec3(0.070, 0.108, 0.185);
    vec3 rainCloud = vec3(0.032, 0.052, 0.105);
    vec3 nightZenith = vec3(0.012, 0.022, 0.048);

    vec3 col = mix(cityMist, rainCloud, smoothstep(-0.06, 0.28, h));
    col = mix(col, nightZenith, smoothstep(0.24, 0.86, h));

    // Rolling storm clouds illuminated from below by Shinjuku/Minato metropolitan haze
    vec2 cUv = dir.xz / (abs(dir.y) + 0.26) * 1.05;
    float clouds = fbm(cUv + vec2(uTime * 0.016, -uTime * 0.009));
    col += vec3(0.075, 0.115, 0.195) * clouds * smoothstep(-0.04, 0.36, h) * smoothstep(0.84, 0.16, h);

    // Warm hazy amber-orange atmospheric halo rising behind Tokyo Tower on the right skyline!
    vec3 towerDir = normalize(vec3(0.32, 0.14, -0.94));
    float tDot = max(0.0, dot(dir, towerDir));
    float towerGlow = pow(tDot, 5.5) * 0.42 + pow(tDot, 18.0) * 0.36;
    col += vec3(1.0, 0.48, 0.18) * towerGlow * (0.76 + clouds * 0.36 + uAudioEnergy * 0.12);

    // Subtle cool rain-blue metropolitan bounce on the left skyline
    vec3 leftCityDir = normalize(vec3(-0.42, 0.08, -0.90));
    float lDot = max(0.0, dot(dir, leftCityDir));
    col += vec3(0.20, 0.44, 0.84) * pow(lDot, 5.0) * 0.22;

    // Thick low-altitude rain haze band blurring the lower skyline abyss seamlessly
    float lowMist = fbm(vec2(az * 3.0 + uTime * 0.02, h * 5.0 + 2.1));
    float horizonBand = exp(-pow((h - 0.01) / 0.20, 2.0));
    col += vec3(0.095, 0.15, 0.25) * horizonBand * (0.28 + lowMist * 0.24);

    col = min(col, vec3(0.84));
    gl_FragColor = vec4(col, uBlend);
  }
`;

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
        float ring = exp(-pow((d - radius) / 0.030, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.12, life);
        acc += ring;
      }
    }
    return clamp(acc, 0.0, 1.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Architectural dark wet slate penthouse slabs
    vec2 tileUv = p * 0.85;
    vec2 grid = abs(fract(tileUv - 0.5) - 0.5) / 0.022;
    float grout = 1.0 - clamp(min(grid.x, grid.y), 0.0, 1.0);

    float puddleNoise = noise(p * 0.45 + 2.1) * 0.65 + noise(p * 1.15) * 0.35;
    float wetness = smoothstep(0.30, 0.68, puddleNoise);

    float ripples = rainRipples(p * 1.38, uTime) * wetness;
    vec3 N = normalize(vec3(
      (noise(p * 4.5 + uTime * 0.2) - 0.5) * 0.08 + ripples * 0.15,
      1.0,
      (noise(p * 4.5 - uTime * 0.2 + 9.0) - 0.5) * 0.08 + ripples * 0.15
    ));

    float ndv = max(0.0, dot(N, V));
    float fresnel = mix(0.14, 0.74, wetness) * pow(1.0 - ndv, 2.5) + wetness * 0.2;

    vec3 slate = vec3(0.026, 0.032, 0.048) * (1.0 - grout * 0.45);
    float towerRefl = exp(-pow((p.x - 2.9) / 3.8, 2.0)) * smoothstep(5.0, -4.5, p.y);
    float blueRefl = exp(-pow((p.x + 2.6) / 4.2, 2.0)) * smoothstep(5.0, -4.5, p.y);
    vec3 skyRefl = vec3(0.055, 0.10, 0.19)
                 + vec3(0.95, 0.45, 0.16) * towerRefl * (0.44 + uAudioEnergy * 0.12)
                 + vec3(0.24, 0.48, 0.88) * blueRefl * 0.32;

    vec3 col = mix(slate, skyRefl, clamp(fresnel, 0.0, 0.86));
    col += mix(vec3(0.55, 0.74, 1.0), vec3(1.0, 0.66, 0.34), towerRefl) * ripples * 0.30;

    // Warm grounding shadow under credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.3, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.42, underShelf);

    float alpha = mix(0.92, 0.54, wetness * 0.82) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.78)), alpha);
  }
`;

/**
 * Razor-Sharp Architectural Tokyo Glass-Curtain-Wall Skyscraper Shader:
 * Replaces blobby unlit AI cubes with crisp midnight glass towers featuring multi-depth
 * glowing office suites, fine metallic mullions, wet skylight reflections & deep rain mist!
 */
const GLASS_TOWER_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying float vSeed;
  void main() {
    #ifdef USE_INSTANCING
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
      vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    #else
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vNormalW = normalize(mat3(modelMatrix) * normal);
      vSeed = 0.5;
    #endif
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GLASS_TOWER_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  uniform vec3  uFogColor;
  varying vec3  vWorldPos;
  varying vec3  vNormalW;
  varying float vSeed;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec3 n = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float isRoof = step(0.65, n.y);

    // Deep sleek midnight steel & wet reflective curtain-wall glass base
    float fres = pow(1.0 - max(0.0, dot(n, V)), 3.2);
    vec3 glassDark = mix(vec3(0.012, 0.020, 0.038), vec3(0.010, 0.015, 0.026), isRoof);
    vec3 skyBounce = mix(vec3(0.045, 0.085, 0.165), vec3(0.18, 0.09, 0.05), smoothstep(-8.0, 14.0, vWorldPos.x));
    vec3 col = glassDark + skyBounce * (0.28 + fres * 0.72);

    if (isRoof < 0.5) {
      float wallCoord = abs(n.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
      // Sleek architectural panoramic office grid with subtle interior parallax depth!
      vec2 parallax = vec2(V.x * (abs(n.x) > 0.5 ? 0.0 : 0.12) + V.z * (abs(n.x) > 0.5 ? 0.12 : 0.0), V.y * 0.08);
      vec2 gridUv = vec2(wallCoord * 2.55, vWorldPos.y * 1.95);
      vec2 cell = floor(gridUv);
      vec2 f = fract(gridUv);

      // Fine vertical steel mullions + horizontal spandrel floor slabs
      float mullionX = smoothstep(0.06, 0.12, f.x) * smoothstep(0.94, 0.88, f.x);
      float spandrelY = smoothstep(0.22, 0.29, f.y) * smoothstep(0.84, 0.77, f.y);
      float pane = mullionX * spandrelY;

      // Subtle glass reflection sheen on dark unlit windows
      col += vec3(0.024, 0.044, 0.082) * pane * (0.4 + fres * 0.6);

      // Realistic Minato/Shinjuku late-night lit office clusters + individual overtime desks
      float floorSeed = hash(vec2(cell.y, floor(vSeed * 120.0)));
      float suiteId = floor(cell.x * 0.34);
      float suiteLit = hash(vec2(suiteId, cell.y) + floor(vSeed * 190.0));
      float paneRnd = hash(cell + floor(vSeed * 85.0));

      float isLit = step(0.66, suiteLit * 0.68 + floorSeed * 0.42) * step(0.18, paneRnd) * pane;

      // Interior ceiling lamp brightness gradient + parallax depth shading inside each office room
      float roomGrad = smoothstep(0.22, 0.82, f.y + parallax.y) * (0.55 + 0.45 * paneRnd);
      float blinds = 0.82 + 0.18 * sin((f.x + parallax.x) * 18.0);

      vec3 warmOffice = vec3(1.0, 0.82, 0.54);
      vec3 coolOffice = vec3(0.62, 0.84, 1.0);
      vec3 amberLounge = vec3(1.0, 0.56, 0.24);
      vec3 wCol = mix(coolOffice, warmOffice, step(0.36, hash(vec2(suiteId, cell.y) + 17.3)));
      wCol = mix(wCol, amberLounge, step(0.84, hash(cell + 53.1)));

      col += wCol * isLit * roomGrad * blinds * 0.88;

      // Occasional crisp architectural crown light line along top mechanical penthouse
      float crownLine = smoothstep(0.92, 0.99, fract(vWorldPos.y * 0.08 + vSeed)) * 0.12;
      col += vec3(0.45, 0.72, 1.0) * crownLine * (1.0 - isRoof);
    }

    // Thick rainy metropolitan height mist rising from the abyss below + exponential aerial haze!
    float dist = length(vWorldPos.xz);
    float distFog = 1.0 - exp(-pow(max(0.0, dist - 9.0) * 0.036, 1.25));
    float lowAbyssMist = smoothstep(2.5, -10.5, vWorldPos.y) * 0.88;
    float totalFog = clamp(distFog + lowAbyssMist * (1.0 - distFog * 0.5), 0.0, 0.94);

    // Subtle warm Tokyo Tower mist scatter tint on right side of skyline
    vec3 mistCol = mix(uFogColor, vec3(0.24, 0.15, 0.16), smoothstep(0.0, 18.0, vWorldPos.x) * 0.35);
    col = mix(col, mistCol, totalFog);

    gl_FragColor = vec4(col, uBlend);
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
    gl_FragColor = vec4(0.76, 0.88, 1.0, vAlpha * 0.17 * uBlend);
  }
`;

/**
 * Tokyo Rain Rooftop Dreamworld (v6.2 — Hybrid Architectural Cinema Overhaul):
 * - Retires blobby unlit AI skyscraper meshes in favor of razor-sharp architectural glass
 *   curtain-wall high-rises with 3D parallax lit midnight offices & blinking red aviation beacons!
 * - Keeps & elevates Kimi's iconic `tokyo-tower.glb` with authentic Landmark Light illumination bands
 *   + full spire aviation beacon framed cleanly in the rainy twilight mist!
 * - Luxury dark-slate wet penthouse deck with HDR-safe puddle reflections, tempered glass railing
 *   with warm architectural under-rail LED strip, `tokyo-rooftop-lamp.glb`, and soft distant city bokeh!
 */
export class TokyoRainRooftopWorld implements IDreamworldScene {
  public readonly id = 'tokyo-rain' as const;
  public readonly root = new THREE.Group();

  private terraceGroup = new THREE.Group();
  private skylineGroup = new THREE.Group();
  private tripoHeroGroup = new THREE.Group();

  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private rooftopMat: THREE.ShaderMaterial;
  private rooftopMesh: THREE.Mesh;
  private towerGlassMat: THREE.ShaderMaterial;
  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 300;

  private lampLights: THREE.PointLight[] = [];
  private lampCoreMats: THREE.MeshStandardMaterial[] = [];
  private aviationBeacons: THREE.MeshStandardMaterial[] = [];
  private towerBeaconLight: THREE.PointLight | null = null;
  private towerBeaconMat: THREE.MeshStandardMaterial | null = null;
  private bokehPoints: THREE.Points;
  private bokehMat: THREE.PointsMaterial;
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
    this.root.name = 'dreamworld-tokyo-rain-rooftop-v62';
    this.root.visible = false;

    const rnd = createSeededRandom(1050011);

    // 1. Hazy Rainy Midnight Tokyo Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: TOKYO_SKY_VERT,
      fragmentShader: TOKYO_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(74, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time HDR-Safe Wet Rooftop Puddle Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.PlaneGeometry(13.2, 13.2),
      0x4e6486,
      [this.skylineGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Rain-Slicked Slate Penthouse Rooftop Deck (y = -0.003)
    const deckGeo = new THREE.PlaneGeometry(13.8, 13.8, 1, 1);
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
      depthWrite: true,
    });
    this.rooftopMesh = new THREE.Mesh(deckGeo, this.rooftopMat);
    this.rooftopMesh.position.y = -0.003;
    this.root.add(this.rooftopMesh);

    // 4. Luxury Japanese Penthouse Glass & Brushed-Metal Balustrade + Subtle Warm Cove LED
    this.buildRooftopBalustrade();
    this.root.add(this.terraceGroup);

    // 5. Razor-Sharp Architectural Tokyo Glass-Curtain-Wall Skyscraper Skyline + Rooftop Aviation Beacons
    this.towerGlassMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['tokyo-rain'].fogColor) },
      },
      vertexShader: GLASS_TOWER_VERT,
      fragmentShader: GLASS_TOWER_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.buildArchitecturalTokyoSkyline(rnd);
    this.root.add(this.skylineGroup);

    this.tripoHeroGroup.name = 'tripo-tokyo-hero-landmarks';
    this.root.add(this.tripoHeroGroup);

    // 6. Soft Distant Rain-City Bokeh Light Orbs shimmering down in the misty Tokyo canyon
    const bokehCount = 90;
    const bokehPos = new Float32Array(bokehCount * 3);
    const bokehColors = new Float32Array(bokehCount * 3);
    const palette = [
      new THREE.Color('#ff9a42'),
      new THREE.Color('#5ca8ff'),
      new THREE.Color('#ffd48c'),
      new THREE.Color('#ff5e3a'),
    ];
    for (let i = 0; i < bokehCount; i++) {
      const side = rnd() > 0.5 ? 1 : -1;
      bokehPos[i * 3] = side * (6.0 + rnd() * 28.0) + (rnd() - 0.5) * 8.0;
      bokehPos[i * 3 + 1] = -6.5 + rnd() * 14.5;
      bokehPos[i * 3 + 2] = -14.0 - rnd() * 26.0;
      const c = palette[Math.floor(rnd() * palette.length)];
      bokehColors[i * 3] = c.r;
      bokehColors[i * 3 + 1] = c.g;
      bokehColors[i * 3 + 2] = c.b;
    }
    const bokehGeo = new THREE.BufferGeometry();
    bokehGeo.setAttribute('position', new THREE.BufferAttribute(bokehPos, 3));
    bokehGeo.setAttribute('color', new THREE.BufferAttribute(bokehColors, 3));
    this.bokehMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 255, 255, 0.95)',
        'rgba(255, 230, 195, 0.42)',
        'rgba(255, 200, 150, 0.0)'
      ),
      size: 0.72,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.bokehPoints = new THREE.Points(bokehGeo, this.bokehMat);
    this.root.add(this.bokehPoints);

    // 7. Layered Hazy Rain-Mist Ribbons drifting between rooftop & skyline
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 14; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 3 === 0 ? '#4e72a4' : i % 3 === 1 ? '#785a5c' : '#30486c',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 15.0 + rnd() * 15.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 44.0;
      mPlane.position.set(mx, -1.2 + rnd() * 6.2, -9.5 - rnd() * 22.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.13 + rnd() * 0.16,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.15 + rnd() * 0.09,
      });
      this.root.add(mPlane);
    }

    // 8. Slanted GPU Midnight Rain Streaks
    const baseStreak = new THREE.PlaneGeometry(0.015, 0.72);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseStreak.index;
    instGeo.attributes.position = baseStreak.attributes.position;
    const offsets = new Float32Array(this.rainTotal * 3);
    const speeds = new Float32Array(this.rainTotal);
    for (let i = 0; i < this.rainTotal; i++) {
      offsets[i * 3] = (rnd() - 0.5) * 26.0;
      offsets[i * 3 + 1] = rnd() * 17.0;
      offsets[i * 3 + 2] = -18.0 + rnd() * 24.0;
      speeds[i] = 11.5 + rnd() * 5.5;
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

    // 9. Load Kimi's Hero Tripo Tokyo Tower + Penthouse Rooftop Lamps
    void this.populateTripoAssets();
  }

  private buildRooftopBalustrade(): void {
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#171b24',
      roughness: 0.34,
      metalness: 0.86,
      envMapIntensity: 0.55,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#7da2cc',
      roughness: 0.1,
      metalness: 0.06,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    const warmLedMat = new THREE.MeshStandardMaterial({
      color: '#ffe2ba',
      emissive: '#ff9c42',
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });

    const curbBack = new THREE.Mesh(new RoundedBoxGeometry(13.8, 0.24, 0.34, 3, 0.04), metalMat);
    curbBack.position.set(0, 0.1, -6.75);
    this.terraceGroup.add(curbBack);

    const curbLeft = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.24, 13.8, 3, 0.04), metalMat);
    curbLeft.position.set(-6.75, 0.1, 0);
    this.terraceGroup.add(curbLeft);

    const curbRight = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.24, 13.8, 3, 0.04), metalMat);
    curbRight.position.set(6.75, 0.1, 0);
    this.terraceGroup.add(curbRight);

    // Subtle warm architectural hotel cove LED strip glowing softly along the inner parapet toe-kick
    const ledBack = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.025, 0.025), warmLedMat);
    ledBack.position.set(0, 0.04, -6.56);
    this.terraceGroup.add(ledBack);

    const railH = 0.96;
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(13.2, railH, 0.03), glassMat);
    rearGlass.position.set(0, 0.22 + railH * 0.5, -6.75);
    this.terraceGroup.add(rearGlass);

    const rearTopRail = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.045, 0.07), metalMat);
    rearTopRail.position.set(0, 0.22 + railH, -6.75);
    this.terraceGroup.add(rearTopRail);

    // Brushed steel mullions along rear glass railing
    for (const mx of [-6.6, -3.3, 0, 3.3, 6.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, railH + 0.02, 0.065), metalMat);
      post.position.set(mx, 0.22 + railH * 0.5, -6.75);
      this.terraceGroup.add(post);
    }

    for (const side of [-1, 1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, railH, 11.4), glassMat);
      sideGlass.position.set(side * 6.75, 0.22 + railH * 0.5, -1.05);
      this.terraceGroup.add(sideGlass);

      const sideTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 11.6), metalMat);
      sideTopRail.position.set(side * 6.75, 0.22 + railH, -1.05);
      this.terraceGroup.add(sideTopRail);
    }
  }

  private buildArchitecturalTokyoSkyline(rnd: () => number): void {
    // [x, z, w, h, d, rotY] — Art-directed Shinjuku/Minato stepped skyscrapers framing left & right
    // while keeping the central vinyl/lyrics view & Tokyo Tower silhouette majestically clear!
    const towerSpecs: Array<[number, number, number, number, number, number]> = [
      // Left skyline cluster (deep misty architectural canyon)
      [-13.5, -16.5, 4.4, 24.0, 4.2, 0.08],
      [-18.8, -19.5, 5.2, 31.0, 4.8, -0.05],
      [-10.2, -23.5, 4.2, 26.5, 4.0, 0.12],
      [-15.6, -27.5, 5.6, 34.0, 5.2, -0.08],
      [-23.2, -14.5, 5.0, 27.0, 4.6, 0.16],
      [-21.8, -28.0, 5.8, 36.0, 5.4, 0.04],
      [-6.8, -31.5, 4.6, 25.5, 4.4, -0.10],
      // Right skyline cluster flanking Tokyo Tower (tower stands at x=7.6, z=-24.2)
      [15.4, -17.5, 4.6, 26.0, 4.4, -0.06],
      [20.2, -21.8, 5.4, 33.0, 5.0, 0.10],
      [13.4, -30.5, 5.2, 31.5, 4.8, -0.12],
      [23.6, -14.2, 4.8, 25.0, 4.6, -0.15],
      [19.0, -31.0, 5.8, 35.0, 5.2, 0.06],
      // Distant recessed central misty horizon towers (low enough never to compete with giant vinyl)
      [-2.2, -37.5, 4.8, 21.0, 4.4, 0.05],
      [3.4, -39.0, 5.0, 22.5, 4.6, -0.04],
    ];

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();

    // Main tower shafts + stepped architectural crown setbacks
    const totalBoxes = towerSpecs.length * 2;
    const inst = new THREE.InstancedMesh(boxGeo, this.towerGlassMat, totalBoxes);
    const beaconGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const spireMat = new THREE.MeshStandardMaterial({ color: '#1b2436', roughness: 0.4, metalness: 0.7 });

    towerSpecs.forEach(([x, z, w, h, d, rotY], idx) => {
      const baseY = -14.8;
      // Primary glass shaft
      dummy.position.set(x, baseY + h * 0.5, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      inst.setMatrixAt(idx * 2, dummy.matrix);

      // Stepped upper mechanical penthouse / crown setback (classic Tokyo skyscraper silhouette!)
      const crownH = 2.0 + rnd() * 2.6;
      const crownScale = 0.62 + rnd() * 0.18;
      dummy.position.set(x, baseY + h + crownH * 0.5, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w * crownScale, crownH, d * crownScale);
      dummy.updateMatrix();
      inst.setMatrixAt(idx * 2 + 1, dummy.matrix);

      // Slim rooftop communication antenna + pulsing red aircraft warning beacon on taller towers
      if (h > 25.0) {
        const topY = baseY + h + crownH;
        const antH = 1.6 + rnd() * 1.4;
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, antH, 6), spireMat);
        ant.position.set(x, topY + antH * 0.5, z);
        this.skylineGroup.add(ant);

        const bMat = new THREE.MeshStandardMaterial({
          color: '#ff9080',
          emissive: '#ff2818',
          emissiveIntensity: 2.2,
          roughness: 0.2,
        });
        this.aviationBeacons.push(bMat);
        const beacon = new THREE.Mesh(beaconGeo, bMat);
        beacon.position.set(x, topY + antH + 0.05, z);
        this.skylineGroup.add(beacon);
      }
    });

    inst.instanceMatrix.needsUpdate = true;
    this.skylineGroup.add(inst);
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [tokyoTower, roofLamp] = await Promise.all([
        loadNormalizedTripoGlb('tokyo-tower.glb'),
        loadNormalizedTripoGlb('tokyo-rooftop-lamp.glb'),
      ]);

      if (this.disposed) return;

      // --- A. 4 Minimalist Luxury Penthouse Rooftop Bollard Lamps ---
      const lampMat = roofLamp.material.clone();
      lampMat.roughness = 0.36;
      lampMat.metalness = 0.62;
      lampMat.envMapIntensity = 0.45;
      attachDreamcoreAtmosphere(lampMat, {
        fogColor: '#0b1628',
        fogDensity: 0.022,
        heightFogY: 1.5,
        heightFogStrength: 0.16,
        sunDir: [0.32, 0.14, -0.94],
        sunGlowColor: '#ff8a42',
        sunGlowStrength: 0.25,
        rimColor: '#7eb2ff',
        rimStrength: 0.22,
      });

      const lampSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: -5.2, z: -2.2, h: 1.22, rotY: 0.35, lightPower: 2.1 },
        { x: 5.2, z: -2.2, h: 1.22, rotY: -0.35, lightPower: 2.1 },
        { x: -5.45, z: -5.8, h: 1.16, rotY: 0.55, lightPower: 1.65 },
        { x: 5.45, z: -5.8, h: 1.16, rotY: -0.55, lightPower: 1.65 },
      ];

      const bulbGeo = new THREE.SphereGeometry(0.065, 12, 10);
      for (const spec of lampSpecs) {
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
          emissiveIntensity: 2.3,
          roughness: 0.22,
        });
        this.lampCoreMats.push(coreMat);
        const bulb = new THREE.Mesh(bulbGeo, coreMat);
        bulb.scale.set(0.85, 1.25, 0.85);
        bulb.position.set(0, bulbY, 0);
        lGroup.add(bulb);

        const light = new THREE.PointLight('#ffa048', 0, 9.0, 1.5);
        light.position.set(0, bulbY + 0.04, 0.04);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lampLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Hero Tripo Tokyo Tower with Authentic Landmark Light Bands & Rain Mist Glow ---
      const towerMat = tokyoTower.material.clone();
      towerMat.roughness = 0.52;
      towerMat.metalness = 0.35;
      towerMat.envMapIntensity = 0.32;
      attachDreamcoreAtmosphere(towerMat, {
        fogColor: '#0e1b30',
        fogDensity: 0.025,
        heightFogY: 4.0,
        heightFogStrength: 0.45,
        sunDir: [0.32, 0.14, -0.94],
        sunGlowColor: '#ff7a32',
        sunGlowStrength: 0.55,
        rimColor: '#ff9648',
        rimStrength: 0.35,
        albedoScale: 0.72,
        tokyoTowerBands: true,
      });

      const towerGroup = new THREE.Group();
      const towerH = 23.6;
      towerGroup.position.set(7.6, -11.4, -24.5);
      towerGroup.rotation.y = -0.32;

      const towerMesh = new THREE.Mesh(tokyoTower.geometry, towerMat);
      towerMesh.scale.setScalar(towerH);
      towerGroup.add(towerMesh);

      this.towerBeaconMat = new THREE.MeshStandardMaterial({
        color: '#ffd6ba',
        emissive: '#ff3416',
        emissiveIntensity: 3.0,
        roughness: 0.2,
      });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), this.towerBeaconMat);
      beacon.position.set(0, towerH * 0.99, 0);
      towerGroup.add(beacon);

      this.towerBeaconLight = new THREE.PointLight('#ff6a28', 0, 22.0, 1.35);
      this.towerBeaconLight.position.set(0, towerH * 0.52, 2.2);
      towerGroup.add(this.towerBeaconLight);

      this.skylineGroup.add(towerGroup);
      this.assetsReady = true;
    } catch (err) {
      console.error('[TokyoRainRooftopWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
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

    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uBlend.value = ease;
    this.skyMat.uniforms.uAudioEnergy.value = e;

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.rooftopMat.uniforms.uTime.value = elapsed;
    this.rooftopMat.uniforms.uBlend.value = ease;
    this.rooftopMat.uniforms.uAudioEnergy.value = e;
    this.rooftopMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    this.towerGlassMat.uniforms.uTime.value = elapsed;
    this.towerGlassMat.uniforms.uBlend.value = ease;
    this.towerGlassMat.uniforms.uAudioEnergy.value = e;

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.terraceGroup.position.y = riseY;
    this.terraceGroup.visible = ease > 0.05;
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.skylineGroup.position.y = riseY;
    this.skylineGroup.visible = ease > 0.05;

    this.lampLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.0;
      light.intensity = base * ease * (0.95 + Math.sin(elapsed * 2.2 + i) * 0.05);
    });
    this.lampCoreMats.forEach((mat) => {
      mat.emissiveIntensity = (2.25 + e * 0.32) * ease;
    });

    this.aviationBeacons.forEach((mat, i) => {
      const blink = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(elapsed * 2.1 + i * 1.3)), 4.0);
      mat.emissiveIntensity = blink * 3.0 * ease;
    });

    if (this.towerBeaconMat && this.towerBeaconLight) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 2.6);
      this.towerBeaconMat.emissiveIntensity = (1.6 + pulse * 2.2) * ease;
      this.towerBeaconLight.intensity = (6.0 + e * 2.0) * ease;
    }

    this.bokehMat.opacity = (0.42 + e * 0.14) * ease;

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 3.0;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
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
