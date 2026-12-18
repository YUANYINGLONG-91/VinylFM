import * as THREE from 'three';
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
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import {
  attachFoliageWindSway,
  createSafeHdrReflector,
  loadNormalizedTripoGlb,
} from './TripoAssetLoader';

const MALIBU_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MALIBU_SKY_FRAG = /* glsl */ `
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

    // Hazy dreamcore Malibu rose-peach-lavender twilight sky (zero flat photos!)
    vec3 horizonHaze = vec3(0.76, 0.44, 0.36);
    vec3 roseMid = vec3(0.45, 0.24, 0.34);
    vec3 violetUpper = vec3(0.17, 0.12, 0.26);
    vec3 deepZenith = vec3(0.08, 0.07, 0.16);

    vec3 col = mix(horizonHaze, roseMid, smoothstep(-0.02, 0.24, h));
    col = mix(col, violetUpper, smoothstep(0.18, 0.52, h));
    col = mix(col, deepZenith, smoothstep(0.46, 0.92, h));

    // Soft diffused molten-peach setting sun veiled by coastal sea mist
    vec3 sunDir = normalize(vec3(0.22, 0.105, -0.97));
    float sunDot = max(0.0, dot(dir, sunDir));
    float sunCore = smoothstep(0.9972, 0.9993, sunDot);
    float sunHaze = pow(sunDot, 5.0) * 0.30 + pow(sunDot, 22.0) * 0.34;
    col += vec3(0.98, 0.64, 0.38) * sunHaze * (0.92 + uAudioEnergy * 0.12);
    col += vec3(1.0, 0.88, 0.72) * sunCore * 0.55;

    // Soft dreamcore sea-mist clouds drifting gently across the twilight dome
    if (dir.y > 0.0) {
      vec2 cloudUv = dir.xz / (dir.y + 0.22) * 0.68;
      float c1 = fbm(cloudUv * 1.1 + vec2(uTime * 0.012, -uTime * 0.006));
      float c2 = fbm(cloudUv * 2.3 - vec2(uTime * 0.018, uTime * 0.005));
      float cloudDensity = smoothstep(0.42, 0.78, c1 * 0.7 + c2 * 0.34)
                         * smoothstep(0.0, 0.16, dir.y)
                         * smoothstep(0.86, 0.24, dir.y);
      vec3 cloudShadow = vec3(0.24, 0.15, 0.27);
      vec3 cloudLit = mix(vec3(0.88, 0.52, 0.44), vec3(0.96, 0.74, 0.50), pow(sunDot, 3.0));
      vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.32, 0.80, c2));
      col = mix(col, cloudCol, cloudDensity * 0.64);
    }

    // Thick misty horizon veil melting distant palms & reefs into dreamcore haze
    float mist = fbm(vec2(az * 2.8 - uTime * 0.018, h * 5.2 + 1.2));
    float horizonBand = exp(-pow((h - 0.04) / 0.18, 2.0));
    col += vec3(0.48, 0.28, 0.34) * horizonBand * (0.22 + mist * 0.20);

    // Subtle twilight stars high in the violet zenith
    if (dir.y > 0.28) {
      vec2 starGrid = floor((dir.xz / (dir.y + 0.1)) * 92.0);
      float sr = hash(starGrid);
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.0 + sr * 40.0);
      float star = step(0.994, sr) * smoothstep(0.28, 0.72, dir.y) * twinkle;
      col += vec3(1.0, 0.94, 0.88) * star * 0.52;
    }

    col = min(col, vec3(0.86));
    gl_FragColor = vec4(col, uBlend);
  }
`;

const MIRROR_SEA_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIRROR_SEA_FRAG = /* glsl */ `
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

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 p = vWorldPos.xz;
    float dist = length(p);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float t = uTime;
    float w1 = noise(p * 0.36 + vec2(t * 0.16, -t * 0.28));
    float w2 = noise(p * 1.05 + vec2(-t * 0.22, -t * 0.38));
    float w3 = noise(p * 2.55 + vec2(t * 0.42, -t * 0.58));

    float calmFactor = smoothstep(2.8, 12.0, dist);
    float eps = 0.09;
    float hC = w1 * 0.55 + w2 * 0.30 + w3 * 0.15;
    float hX = noise((p + vec2(eps, 0.0)) * 0.36 + vec2(t * 0.16, -t * 0.28)) * 0.55
             + noise((p + vec2(eps, 0.0)) * 1.05 + vec2(-t * 0.22, -t * 0.38)) * 0.30
             + noise((p + vec2(eps, 0.0)) * 2.55 + vec2(t * 0.42, -t * 0.58)) * 0.15;
    float hZ = noise((p + vec2(0.0, eps)) * 0.36 + vec2(t * 0.16, -t * 0.28)) * 0.55
             + noise((p + vec2(0.0, eps)) * 1.05 + vec2(-t * 0.22, -t * 0.38)) * 0.30
             + noise((p + vec2(0.0, eps)) * 2.55 + vec2(t * 0.42, -t * 0.58)) * 0.15;

    float waveAmp = mix(0.06, 0.22, calmFactor);
    vec3 N = normalize(vec3((hC - hX) * waveAmp / eps, 1.0, (hC - hZ) * waveAmp / eps));

    // Gentle concentric ripples around the listening island
    float ringDist = length(p - vec2(0.0, 0.05));
    float ringEnv = smoothstep(11.0, 3.8, ringDist) * smoothstep(2.5, 3.7, ringDist);
    float ringWave = sin(ringDist * 4.2 - t * 1.45) * ringEnv * (0.025 + uAudioEnergy * 0.015);
    vec2 radialDir = normalize(p + vec2(0.0001));
    N = normalize(N + vec3(radialDir.x * ringWave, 0.0, radialDir.y * ringWave));

    float ndv = max(0.0, dot(N, V));
    float fresnel = 0.22 + 0.78 * pow(1.0 - ndv, 3.0);

    vec3 deepTwilight = vec3(0.09, 0.055, 0.11);
    vec3 sunsetTint = mix(vec3(0.54, 0.26, 0.34), vec3(0.86, 0.48, 0.32), smoothstep(0.1, 0.9, w1));
    vec3 col = mix(deepTwilight, sunsetTint * 0.72, fresnel * 0.75);

    // Molten golden Pacific sun glitter path shimmering on ripples
    vec3 sunDir = normalize(vec3(0.22, 0.11, -0.97));
    vec3 H = normalize(sunDir + V);
    float spec = pow(max(0.0, dot(N, H)), 96.0);
    float broadSpec = pow(max(0.0, dot(N, H)), 18.0);
    col += vec3(1.0, 0.84, 0.56) * spec * (0.68 + smoothstep(0.35, 0.75, w3) * 0.48);
    col += vec3(0.95, 0.52, 0.30) * broadSpec * 0.24;

    // Warm golden reflection pool around the flanking Tripo pier lanterns
    float l1 = exp(-dot(p - vec2(-4.95, -2.55), p - vec2(-4.95, -2.55)) * 0.15);
    float l2 = exp(-dot(p - vec2(5.15, -2.85), p - vec2(5.15, -2.85)) * 0.15);
    col += vec3(0.98, 0.58, 0.24) * (l1 + l2) * 0.34;

    // Delicate luminous shoreline ripple ring around credenza
    float foamRing = exp(-pow((ringDist - 3.75) / 0.22, 2.0)) * (0.45 + 0.55 * w2);
    col += vec3(1.0, 0.82, 0.66) * foamRing * 0.12;

    // Soft grounding shadow directly under walnut credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.15, 2.3, sd.x) * smoothstep(1.0, 0.45, sd.y);
    col *= mix(1.0, 0.52, underShelf);

    // Hazy sunset sea-mist fade into horizon
    float fogFactor = smoothstep(9.5, 34.0, dist);
    col = mix(col, uFogColor, fogFactor * 0.90);

    // Semi-translucent near the island so the real-time HDR-safe Reflector mirror shines crisply through!
    float mirrorWindow = smoothstep(14.5, 4.5, dist);
    float alpha = mix(0.92, 0.44, mirrorWindow) * smoothstep(54.0, 38.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.84)), alpha);
  }
`;

export class MalibuMirrorSeaWorld implements IDreamworldScene {
  public readonly id = 'malibu-sunset' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group();
  private tripoBackdropGroup = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private waterMat: THREE.ShaderMaterial;
  private waterMesh: THREE.Mesh;

  private windUniforms: Array<{ value: number }> = [];
  private lanternLights: THREE.PointLight[] = [];
  private lanternFlameMats: THREE.MeshStandardMaterial[] = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];
  private emberPoints: THREE.Points;
  private emberMat: THREE.PointsMaterial;
  private emberBasePos: Float32Array;
  private totalEmberCount = 150;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-malibu-mirror-sea-tripo';
    this.root.visible = false;

    const rnd = createSeededRandom(90265);

    // 1. 360° Hazy Dreamcore Malibu Sunset Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: MALIBU_SKY_VERT,
      fragmentShader: MALIBU_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time Physical HDR-Safe Mirror Sea Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(24, 40),
      0x8b6070,
      [this.tripoBackdropGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Translucent Rippling Sunset Sea Overlay (y = -0.003)
    const waterGeo = new THREE.PlaneGeometry(116, 116, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['malibu-sunset'].fogColor) },
      },
      vertexShader: MIRROR_SEA_VERT,
      fragmentShader: MIRROR_SEA_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.y = -0.003;
    this.root.add(this.waterMesh);

    this.tripoHeroGroup.name = 'tripo-malibu-hero-piers';
    this.tripoBackdropGroup.name = 'tripo-malibu-coastal-backdrop';
    this.root.add(this.tripoHeroGroup, this.tripoBackdropGroup);

    // 4. Layered Peach-Rose-Lavender Dreamcore Sea Mist Veils (behind z < -7.5)
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 14; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 3 === 0 ? '#f4a27e' : i % 3 === 1 ? '#d48ab2' : '#c892a8',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 13.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.4), mMat);
      const mx = (rnd() - 0.5) * 38.0;
      mPlane.position.set(mx, 1.0 + rnd() * 3.8, -8.5 - rnd() * 19.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.1 + rnd() * 0.14,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.14 + rnd() * 0.09,
      });
      this.root.add(mPlane);
    }

    // 5. Floating Warm Golden Sea-Spray Twilight Embers
    const emberPos = new Float32Array(this.totalEmberCount * 3);
    this.emberBasePos = new Float32Array(this.totalEmberCount * 3);
    for (let i = 0; i < this.totalEmberCount; i++) {
      const ex = (rnd() - 0.5) * 24.0;
      const ey = 0.55 + rnd() * 7.2;
      const ez = -18.0 + rnd() * 21.0;
      emberPos[i * 3] = ex;
      emberPos[i * 3 + 1] = ey;
      emberPos[i * 3 + 2] = ez;
      this.emberBasePos[i * 3] = ex;
      this.emberBasePos[i * 3 + 1] = ey;
      this.emberBasePos[i * 3 + 2] = ez;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    this.emberMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 246, 224, 1.0)',
        'rgba(255, 178, 120, 0.58)',
        'rgba(230, 120, 140, 0.0)'
      ),
      size: 0.095,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.root.add(this.emberPoints);

    // 6. Load Kimi's 3 Tripo PBR Malibu Assets
    void this.populateTripoAssets();
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [pierLantern, coastalRocks, coastalPalm] = await Promise.all([
        loadNormalizedTripoGlb('malibu-pier-lantern.glb'),
        loadNormalizedTripoGlb('malibu-coastal-rocks.glb'),
        loadNormalizedTripoGlb('malibu-coastal-palm.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 4 Sculpted Weathered Sea-Pier Pilings with Hollow Brass Marine Lanterns ---
      const pierMat = pierLantern.material.clone();
      pierMat.roughness = 0.82;
      pierMat.envMapIntensity = 0.78;

      const pierSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: -4.95, z: -2.55, h: 2.75, rotY: 0.42, lightPower: 2.6 },
        { x: 5.15, z: -2.85, h: 2.82, rotY: -0.38, lightPower: 2.7 },
        { x: -7.5, z: -9.4, h: 2.55, rotY: 0.85, lightPower: 1.75 },
        { x: 7.7, z: -10.2, h: 2.6, rotY: -0.75, lightPower: 1.75 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.075, 14, 12);
      for (const spec of pierSpecs) {
        const pGroup = new THREE.Group();
        pGroup.position.set(spec.x, -0.08, spec.z);
        pGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(pierLantern.geometry, pierMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        pGroup.add(mesh);

        // Warm marine lantern flame seated inside the top brass lantern cage
        const flameY = spec.h * 0.835;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff4da',
          emissive: '#ff9632',
          emissiveIntensity: 2.5,
          roughness: 0.25,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.35, 0.85);
        flame.position.set(0, flameY, 0);
        pGroup.add(flame);

        const light = new THREE.PointLight('#ffa040', 0, 12.0, 1.4);
        light.position.set(0, flameY + 0.03, 0.05);
        light.userData.baseIntensity = spec.lightPower;
        pGroup.add(light);
        this.lanternLights.push(light);

        this.tripoHeroGroup.add(pGroup);
      }

      // --- B. Sculpted Low Coastal Basalt Reefs (Y-squashed per Kimi's note for low dreamy reefs!) ---
      const rockMat = coastalRocks.material.clone();
      rockMat.roughness = 0.62;
      rockMat.envMapIntensity = 0.85;

      // [x, z, widthScale, heightRatio, rotY]
      const rockPlacements: Array<[number, number, number, number, number]> = [
        // Left misty headland reef chain
        [-9.8, -5.8, 3.8, 0.44, 0.4],
        [-12.6, -10.5, 5.2, 0.48, 1.5],
        [-15.4, -15.8, 6.6, 0.52, 2.7],
        [-8.4, -15.5, 4.4, 0.42, 0.9],
        [-17.2, -7.2, 5.6, 0.46, 3.8],
        // Right distant reef chain framing the sunset glow
        [10.2, -6.5, 3.6, 0.42, -0.6],
        [13.4, -11.8, 5.0, 0.48, -1.8],
        [16.2, -17.2, 6.2, 0.50, -2.9],
        [9.6, -18.5, 4.6, 0.40, 2.1],
        [17.5, -6.4, 5.2, 0.44, 4.3],
      ];

      const rockInst = new THREE.InstancedMesh(
        coastalRocks.geometry,
        rockMat,
        rockPlacements.length
      );
      rockPlacements.forEach(([x, z, w, yRatio, rotY], i) => {
        dummy.position.set(x, -0.22, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(w, w * yRatio, w * 0.88);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      rockInst.receiveShadow = true;
      this.tripoBackdropGroup.add(rockInst);

      // --- C. Graceful Backlit California Coastal Palms dissolving into Sunset Mist ---
      const palmMat = coastalPalm.material.clone();
      palmMat.roughness = 0.66;
      palmMat.envMapIntensity = 0.72;
      const windUniform = { value: 0 };
      this.windUniforms.push(windUniform);
      attachFoliageWindSway(palmMat, windUniform, 0.028);

      // [x, z, height, rotY] — strictly outside central vinyl/lyrics sightline
      const palmPlacements: Array<[number, number, number, number]> = [
        [-11.8, -10.8, 10.6, 0.6],
        [-14.8, -15.4, 11.8, 2.1],
        [-10.4, -17.2, 9.8, 4.2],
        [-16.2, -8.2, 10.2, 1.4],
        [12.4, -11.6, 10.8, -0.8],
        [15.4, -16.8, 12.0, -2.4],
        [11.2, -19.2, 9.6, 3.1],
        [16.6, -8.0, 9.8, -1.7],
      ];

      const palmInst = new THREE.InstancedMesh(
        coastalPalm.geometry,
        palmMat,
        palmPlacements.length
      );
      palmPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.1, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        palmInst.setMatrixAt(i, dummy.matrix);
      });
      palmInst.instanceMatrix.needsUpdate = true;
      this.tripoBackdropGroup.add(palmInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[MalibuMirrorSeaWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['malibu-sunset'];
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

    this.waterMat.uniforms.uTime.value = elapsed;
    this.waterMat.uniforms.uBlend.value = ease;
    this.waterMat.uniforms.uAudioEnergy.value = e;
    this.waterMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoBackdropGroup.position.y = riseY;
    this.tripoBackdropGroup.visible = ease > 0.05;

    for (const u of this.windUniforms) {
      u.value = elapsed;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.4;
      const flicker =
        1.0 + Math.sin(elapsed * 5.8 + i * 2.3) * 0.07 + Math.cos(elapsed * 10.6 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.4 + Math.sin(elapsed * 5.2 + i) * 0.24) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.8;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.emberMat.opacity = (0.48 + e * 0.22) * ease;
    const activeCount = Math.floor(this.totalEmberCount * Math.max(0.45, qualityScale));
    this.emberPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.emberBasePos[i * 3];
      const by = this.emberBasePos[i * 3 + 1];
      const bz = this.emberBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.34 + i * 0.85) * 0.55,
        by + Math.cos(elapsed * 0.28 + i * 1.1) * 0.32,
        bz + Math.sin(elapsed * 0.24 + i * 0.65) * 0.42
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
