import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import {
  createMistCloudTexture,
  createSeededRandom,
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

    // Hazy rainy midnight Tokyo slate-indigo overcast mist sky
    vec3 cityMist = vec3(0.085, 0.125, 0.21);
    vec3 rainCloud = vec3(0.042, 0.068, 0.125);
    vec3 nightZenith = vec3(0.018, 0.030, 0.062);

    vec3 col = mix(cityMist, rainCloud, smoothstep(-0.05, 0.28, h));
    col = mix(col, nightZenith, smoothstep(0.24, 0.85, h));

    // Soft overcast cloud veil illuminated from below by hazy Tokyo city glow
    vec2 cUv = dir.xz / (abs(dir.y) + 0.28) * 1.05;
    float clouds = fbm(cUv + vec2(uTime * 0.016, -uTime * 0.009));
    col += vec3(0.09, 0.135, 0.22) * clouds * smoothstep(-0.04, 0.36, h) * smoothstep(0.84, 0.16, h);

    // Warm hazy amber-orange Tokyo Tower atmospheric halo rising through rain mist on right skyline
    vec3 towerDir = normalize(vec3(0.36, 0.16, -0.92));
    float tDot = max(0.0, dot(dir, towerDir));
    float towerGlow = pow(tDot, 5.5) * 0.38 + pow(tDot, 18.0) * 0.30;
    col += vec3(0.96, 0.48, 0.20) * towerGlow * (0.76 + clouds * 0.36 + uAudioEnergy * 0.12);

    // Cool hazy rain-blue metropolitan mist glow on left skyline
    vec3 leftCityDir = normalize(vec3(-0.42, 0.09, -0.90));
    float lDot = max(0.0, dot(dir, leftCityDir));
    col += vec3(0.24, 0.48, 0.86) * pow(lDot, 5.0) * 0.24;

    // Thick low-altitude rain haze band blurring the distant skyline seamlessly
    float lowMist = fbm(vec2(az * 3.0 + uTime * 0.02, h * 5.0 + 2.1));
    float horizonBand = exp(-pow((h - 0.02) / 0.22, 2.0));
    col += vec3(0.11, 0.17, 0.28) * horizonBand * (0.28 + lowMist * 0.22);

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
        float ring = exp(-pow((d - radius) / 0.032, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.12, life);
        acc += ring;
      }
    }
    return clamp(acc, 0.0, 1.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Architectural dark wet slate paving slabs
    vec2 tileUv = p * 0.85;
    vec2 grid = abs(fract(tileUv - 0.5) - 0.5) / 0.024;
    float grout = 1.0 - clamp(min(grid.x, grid.y), 0.0, 1.0);

    float puddleNoise = noise(p * 0.45 + 2.1) * 0.65 + noise(p * 1.15) * 0.35;
    float wetness = smoothstep(0.32, 0.68, puddleNoise);

    float ripples = rainRipples(p * 1.35, uTime) * wetness;
    vec3 N = normalize(vec3(
      (noise(p * 4.5 + uTime * 0.2) - 0.5) * 0.08 + ripples * 0.15,
      1.0,
      (noise(p * 4.5 - uTime * 0.2 + 9.0) - 0.5) * 0.08 + ripples * 0.15
    ));

    float ndv = max(0.0, dot(N, V));
    float fresnel = mix(0.14, 0.72, wetness) * pow(1.0 - ndv, 2.5) + wetness * 0.2;

    vec3 slate = vec3(0.030, 0.036, 0.052) * (1.0 - grout * 0.42);
    float towerRefl = exp(-pow((p.x - 2.9) / 3.8, 2.0)) * smoothstep(5.0, -4.5, p.y);
    float blueRefl = exp(-pow((p.x + 2.6) / 4.2, 2.0)) * smoothstep(5.0, -4.5, p.y);
    vec3 skyRefl = vec3(0.06, 0.11, 0.21)
                 + vec3(0.92, 0.44, 0.16) * towerRefl * (0.42 + uAudioEnergy * 0.12)
                 + vec3(0.24, 0.48, 0.88) * blueRefl * 0.32;

    vec3 col = mix(slate, skyRefl, clamp(fresnel, 0.0, 0.86));
    col += mix(vec3(0.55, 0.72, 1.0), vec3(1.0, 0.64, 0.34), towerRefl) * ripples * 0.30;

    // Warm grounding shadow under credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.3, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.45, underShelf);

    // Puddle regions become semi-translucent to reveal the real-time HDR-safe Reflector beneath!
    float alpha = mix(0.92, 0.56, wetness * 0.82) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.78)), alpha);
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
    gl_FragColor = vec4(0.76, 0.88, 1.0, vAlpha * 0.16 * uBlend);
  }
`;

export class TokyoRainRooftopWorld implements IDreamworldScene {
  public readonly id = 'tokyo-rain' as const;
  public readonly root = new THREE.Group();

  private terraceGroup = new THREE.Group();
  private tripoHeroGroup = new THREE.Group();
  private tripoSkylineGroup = new THREE.Group();

  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private rooftopMat: THREE.ShaderMaterial;
  private rooftopMesh: THREE.Mesh;
  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 280;

  private lampLights: THREE.PointLight[] = [];
  private lampCoreMats: THREE.MeshStandardMaterial[] = [];
  private towerBeaconLight: THREE.PointLight | null = null;
  private towerBeaconMat: THREE.MeshStandardMaterial | null = null;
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
    this.root.name = 'dreamworld-tokyo-rain-rooftop-tripo';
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
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time HDR-Safe Wet Rooftop Puddle Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.PlaneGeometry(13.2, 13.2),
      0x4e6486,
      [this.tripoSkylineGroup],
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

    // 4. Minimalist Japanese Penthouse Glass & Brushed-Metal Safety Balustrade
    this.buildRooftopBalustrade();
    this.root.add(this.terraceGroup);

    this.tripoHeroGroup.name = 'tripo-tokyo-rooftop-lamps';
    this.tripoSkylineGroup.name = 'tripo-tokyo-skyline';
    this.root.add(this.tripoHeroGroup, this.tripoSkylineGroup);

    // 5. Layered Hazy Rain-Mist Ribbons drifting between rooftop & skyline
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 14; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 3 === 0 ? '#5c7ca8' : i % 3 === 1 ? '#7d6264' : '#3c5274',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 14.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 40.0;
      mPlane.position.set(mx, -0.8 + rnd() * 5.6, -8.5 - rnd() * 20.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.14 + rnd() * 0.16,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.16 + rnd() * 0.1,
      });
      this.root.add(mPlane);
    }

    // 6. Slanted GPU Midnight Rain Streaks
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

    // 7. Load Kimi's 4 Tripo PBR Tokyo Assets
    void this.populateTripoAssets();
  }

  private buildRooftopBalustrade(): void {
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#1b202b',
      roughness: 0.36,
      metalness: 0.84,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#88a8cc',
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    // Subtle rooftop concrete parapet curb around perimeter
    const curbBack = new THREE.Mesh(new RoundedBoxGeometry(13.8, 0.24, 0.32, 3, 0.04), metalMat);
    curbBack.position.set(0, 0.1, -6.75);
    this.terraceGroup.add(curbBack);

    const curbLeft = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.24, 13.8, 3, 0.04), metalMat);
    curbLeft.position.set(-6.75, 0.1, 0);
    this.terraceGroup.add(curbLeft);

    const curbRight = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.24, 13.8, 3, 0.04), metalMat);
    curbRight.position.set(6.75, 0.1, 0);
    this.terraceGroup.add(curbRight);

    // Tempered glass safety railing panels along rear & side edges
    const railH = 0.96;
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(13.2, railH, 0.03), glassMat);
    rearGlass.position.set(0, 0.22 + railH * 0.5, -6.75);
    this.terraceGroup.add(rearGlass);

    const rearTopRail = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.045, 0.07), metalMat);
    rearTopRail.position.set(0, 0.22 + railH, -6.75);
    this.terraceGroup.add(rearTopRail);

    for (const side of [-1, 1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, railH, 11.4), glassMat);
      sideGlass.position.set(side * 6.75, 0.22 + railH * 0.5, -1.05);
      this.terraceGroup.add(sideGlass);

      const sideTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 11.6), metalMat);
      sideTopRail.position.set(side * 6.75, 0.22 + railH, -1.05);
      this.terraceGroup.add(sideTopRail);
    }
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [tokyoTower, skyA, skyB, roofLamp] = await Promise.all([
        loadNormalizedTripoGlb('tokyo-tower.glb'),
        loadNormalizedTripoGlb('tokyo-skyscraper-a.glb'),
        loadNormalizedTripoGlb('tokyo-skyscraper-b.glb'),
        loadNormalizedTripoGlb('tokyo-rooftop-lamp.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 4 Minimalist Luxury Penthouse Rooftop Bollard Lamps ---
      const lampMat = roofLamp.material.clone();
      lampMat.roughness = 0.42;
      lampMat.metalness = 0.55;
      lampMat.envMapIntensity = 0.85;

      const lampSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: -5.1, z: -2.2, h: 1.24, rotY: 0.35, lightPower: 2.2 },
        { x: 5.1, z: -2.2, h: 1.24, rotY: -0.35, lightPower: 2.2 },
        { x: -5.3, z: -5.6, h: 1.18, rotY: 0.55, lightPower: 1.75 },
        { x: 5.3, z: -5.6, h: 1.18, rotY: -0.55, lightPower: 1.75 },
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

        // Warm jazz-amber lamp core seated inside the top hollow frame
        const bulbY = spec.h * 0.78;
        const coreMat = new THREE.MeshStandardMaterial({
          color: '#fff0d0',
          emissive: '#ff9c38',
          emissiveIntensity: 2.4,
          roughness: 0.22,
        });
        this.lampCoreMats.push(coreMat);
        const bulb = new THREE.Mesh(bulbGeo, coreMat);
        bulb.scale.set(0.85, 1.25, 0.85);
        bulb.position.set(0, bulbY, 0);
        lGroup.add(bulb);

        const light = new THREE.PointLight('#ffa048', 0, 9.5, 1.45);
        light.position.set(0, bulbY + 0.04, 0.04);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lampLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Hero Tripo Tokyo Tower soaring through the Right Rain Mist ---
      const towerMat = tokyoTower.material.clone();
      towerMat.roughness = 0.52;
      towerMat.metalness = 0.35;
      towerMat.emissive = new THREE.Color('#ff5a1c');
      towerMat.emissiveIntensity = 0.24;
      towerMat.envMapIntensity = 0.75;

      const towerGroup = new THREE.Group();
      const towerH = 23.8;
      towerGroup.position.set(7.6, -11.4, -24.5);
      towerGroup.rotation.y = -0.32;

      const towerMesh = new THREE.Mesh(tokyoTower.geometry, towerMat);
      towerMesh.scale.setScalar(towerH);
      towerGroup.add(towerMesh);

      // Iconic Tokyo Tower pulsing red-orange aviation warning beacon at the spire tip
      this.towerBeaconMat = new THREE.MeshStandardMaterial({
        color: '#ffd0b0',
        emissive: '#ff3818',
        emissiveIntensity: 3.2,
        roughness: 0.2,
      });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), this.towerBeaconMat);
      beacon.position.set(0, towerH * 0.99, 0);
      towerGroup.add(beacon);

      this.towerBeaconLight = new THREE.PointLight('#ff6a28', 0, 22.0, 1.3);
      this.towerBeaconLight.position.set(0, towerH * 0.52, 2.2);
      towerGroup.add(this.towerBeaconLight);

      this.tripoSkylineGroup.add(towerGroup);

      // --- C. Hazy Midnight Tokyo Skyscrapers A & B (sinking B's square plinth cleanly into misty abyss!) ---
      const skyAMat = skyA.material.clone();
      skyAMat.roughness = 0.44;
      skyAMat.metalness = 0.32;
      skyAMat.envMapIntensity = 0.72;

      const skyBMat = skyB.material.clone();
      skyBMat.roughness = 0.46;
      skyBMat.metalness = 0.3;
      skyBMat.envMapIntensity = 0.72;

      // [x, yBase, z, height, rotY] — strictly framing left & right skyline, keeping center vinyl/lyrics clear
      const skyAPlacements: Array<[number, number, number, number, number]> = [
        [-11.8, -11.5, -14.5, 19.5, 0.2],
        [-16.2, -12.8, -19.5, 24.0, 1.1],
        [-8.6, -13.2, -23.0, 21.5, -0.3],
        [-14.0, -13.5, -28.5, 26.0, 0.6],
        [-18.8, -12.0, -12.0, 20.5, 1.5],
        [13.8, -12.2, -16.2, 21.0, -0.4],
        [17.8, -13.0, -21.8, 25.0, 0.8],
        [13.2, -13.8, -29.5, 26.5, -0.9],
        [19.5, -11.8, -11.5, 19.5, -1.2],
        [-2.2, -15.5, -32.0, 22.5, 0.15],
      ];

      const skyAInst = new THREE.InstancedMesh(skyA.geometry, skyAMat, skyAPlacements.length);
      skyAPlacements.forEach(([x, y, z, h, rotY], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        skyAInst.setMatrixAt(i, dummy.matrix);
      });
      skyAInst.instanceMatrix.needsUpdate = true;
      this.tripoSkylineGroup.add(skyAInst);

      const skyBPlacements: Array<[number, number, number, number, number]> = [
        [-10.4, -12.8, -18.5, 20.5, 0.7],
        [-15.2, -13.4, -14.0, 22.0, -0.5],
        [-11.6, -14.2, -26.5, 24.5, 1.4],
        [-18.2, -13.6, -24.5, 25.5, 2.2],
        [11.6, -13.0, -19.5, 19.8, -0.6],
        [15.8, -12.6, -13.5, 21.5, 0.3],
        [16.8, -14.0, -27.5, 25.5, -1.5],
        [3.6, -15.8, -33.5, 23.0, 0.4],
      ];

      const skyBInst = new THREE.InstancedMesh(skyB.geometry, skyBMat, skyBPlacements.length);
      skyBPlacements.forEach(([x, y, z, h, rotY], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        skyBInst.setMatrixAt(i, dummy.matrix);
      });
      skyBInst.instanceMatrix.needsUpdate = true;
      this.tripoSkylineGroup.add(skyBInst);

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

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.terraceGroup.position.y = riseY;
    this.terraceGroup.visible = ease > 0.05;
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoSkylineGroup.position.y = riseY;
    this.tripoSkylineGroup.visible = ease > 0.05;

    this.lampLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.0;
      light.intensity = base * ease * (0.95 + Math.sin(elapsed * 2.2 + i) * 0.05);
    });
    this.lampCoreMats.forEach((mat) => {
      mat.emissiveIntensity = (2.3 + e * 0.35) * ease;
    });

    if (this.towerBeaconMat && this.towerBeaconLight) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 2.6);
      this.towerBeaconMat.emissiveIntensity = (1.6 + pulse * 2.4) * ease;
      this.towerBeaconLight.intensity = (6.5 + e * 2.2) * ease;
    }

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
