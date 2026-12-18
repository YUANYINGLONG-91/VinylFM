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

const AURORA_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_SKY_FRAG = /* glsl */ `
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

  float auroraCurtain(vec2 p, float t, float offset) {
    float wave = sin(p.x * 1.4 + t * 0.24 + offset) * 0.45
               + sin(p.x * 2.9 - t * 0.19 + offset * 2.1) * 0.22
               + noise(vec2(p.x * 2.0 + t * 0.12, offset)) * 0.35;
    float dist = abs(p.y - wave);
    float band = exp(-dist * 3.6);
    float rays = 0.58 + 0.42 * sin(p.x * 16.0 + t * 0.7 + noise(vec2(p.x * 4.5, t * 0.2)) * 3.8);
    return band * rays;
  }

  void main() {
    if (uBlend <= 0.002) discard;
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.15, 1.0);
    float az = atan(dir.x, -dir.z);

    // Hazy dreamcore Arctic midnight sky dome
    vec3 horizonHaze = vec3(0.065, 0.165, 0.235);
    vec3 midSky = vec3(0.032, 0.072, 0.145);
    vec3 zenith = vec3(0.014, 0.026, 0.064);

    vec3 col = mix(horizonHaze, midSky, smoothstep(-0.04, 0.32, h));
    col = mix(col, zenith, smoothstep(0.28, 0.90, h));

    // Soft twinkling Arctic starfield veiled by polar haze
    if (dir.y > 0.04) {
      vec2 sUv = dir.xz / (dir.y + 0.22);
      vec2 grid1 = floor(sUv * 115.0);
      vec2 gv1 = fract(sUv * 115.0) - 0.5;
      float r1 = hash(grid1);
      if (r1 > 0.987) {
        float tw = 0.65 + 0.35 * sin(uTime * (2.0 + r1 * 3.8) + r1 * 80.0);
        float star = smoothstep(0.24, 0.02, length(gv1)) * tw * smoothstep(0.04, 0.26, dir.y);
        col += mix(vec3(0.76, 0.90, 1.0), vec3(1.0, 0.96, 0.88), fract(r1 * 37.0)) * star * 0.85;
      }

      // Softly diffused undulating Aurora Borealis silk curtains
      vec2 aUv = vec2(az * 1.4, dir.y * 3.6 - 0.9);
      float cur1 = auroraCurtain(aUv, uTime, 0.0);
      float cur2 = auroraCurtain(aUv * vec2(1.22, 1.05) + vec2(0.8, -0.35), uTime * 0.82, 2.7);
      float cur3 = auroraCurtain(aUv * vec2(0.92, 1.18) + vec2(-0.6, 0.45), uTime * 0.65, 5.1);

      float heightMask = smoothstep(0.04, 0.22, dir.y) * smoothstep(0.86, 0.26, dir.y);
      vec3 emerald = vec3(0.14, 0.88, 0.58);
      vec3 cyan = vec3(0.14, 0.72, 0.90);
      vec3 violet = vec3(0.54, 0.28, 0.88);

      vec3 aCol1 = mix(emerald, cyan, smoothstep(0.16, 0.44, dir.y));
      aCol1 = mix(aCol1, violet, smoothstep(0.40, 0.70, dir.y) * 0.74);
      vec3 aCol2 = mix(cyan, emerald, 0.6);

      float energyLift = 0.92 + uAudioEnergy * 0.26;
      col += aCol1 * cur1 * heightMask * 0.62 * energyLift;
      col += aCol2 * cur2 * heightMask * 0.36 * energyLift;
      col += violet * cur3 * heightMask * 0.22 * energyLift;
    }

    // Dreamy polar snow-mist horizon band blurring distant spruce silhouettes seamlessly
    float mist = fbm(vec2(az * 2.8 - uTime * 0.016, h * 5.2 + 1.5));
    float horizonBand = exp(-pow((h - 0.04) / 0.20, 2.0));
    col += vec3(0.14, 0.34, 0.38) * horizonBand * (0.24 + mist * 0.22);

    col = min(col, vec3(0.84));
    gl_FragColor = vec4(col, uBlend);
  }
`;

const SNOW_FJORD_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SNOW_FJORD_FRAG = /* glsl */ `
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

    // Organic frozen mirror fjord pond cradling the listening island & winding back into the aurora mist
    float shoreNoise = (fbm(p * 0.26 + 2.3) - 0.5) * 2.2;
    float islandIce = smoothstep(6.6 + shoreNoise, 3.8 + shoreNoise * 0.5, dist);
    float rearFjord = smoothstep(5.4 + shoreNoise * 0.8, 2.5, abs(p.x + sin(p.y * 0.14) * 1.2))
                    * smoothstep(1.2, -2.6, p.y)
                    * smoothstep(-22.0, -10.0, p.y);
    float iceMask = clamp(max(islandIce, rearFjord), 0.0, 1.0);

    // Velvety moonlit powder snowfield outside the frozen mirror ice
    float drift1 = fbm(p * 0.34);
    float drift2 = noise(p * 1.5 + 3.1);
    vec3 snowShadow = vec3(0.11, 0.20, 0.31);
    vec3 snowLit = vec3(0.46, 0.62, 0.74);
    vec3 snowCol = mix(snowShadow, snowLit, smoothstep(0.22, 0.78, drift1 * 0.75 + drift2 * 0.25));
    snowCol += vec3(0.06, 0.24, 0.20) * (0.45 + 0.35 * sin(uTime * 0.38 + p.x * 0.14));

    // Subtle crystalline ice sparkle glints across foreground snow
    vec2 glintCell = floor(p * 13.0);
    float gRnd = hash(glintCell);
    float glint = step(0.976, gRnd) * pow(max(0.0, sin(gRnd * 40.0 + dot(V.xz, vec2(16.0, 12.0)) + uTime * 1.0)), 10.0);
    snowCol += vec3(0.86, 0.96, 1.0) * glint * smoothstep(20.0, 3.0, dist) * 0.75;

    // Dark mirror ice tint reflecting emerald aurora shimmer
    float iceRip = noise(p * 1.8 + vec2(uTime * 0.06, 0.0));
    float auroraWave = 0.5 + 0.5 * sin(p.x * 0.42 + uTime * 0.34 + iceRip * 2.0);
    vec3 iceCol = vec3(0.028, 0.065, 0.105)
                + mix(vec3(0.08, 0.44, 0.34), vec3(0.10, 0.32, 0.56), auroraWave) * (0.28 + uAudioEnergy * 0.10);

    vec3 col = mix(snowCol, iceCol, iceMask);

    // Warm golden hearth-lantern spill onto snow & ice around the 3 Tripo Nordic lantern posts
    float l1 = exp(-dot(p - vec2(-4.95, -2.55), p - vec2(-4.95, -2.55)) * 0.14);
    float l2 = exp(-dot(p - vec2(4.95, -2.55), p - vec2(4.95, -2.55)) * 0.14);
    float l3 = exp(-dot(p - vec2(-4.4, -10.8), p - vec2(-4.4, -10.8)) * 0.12);
    col += vec3(0.98, 0.54, 0.20) * (l1 * 0.42 + l2 * 0.42 + l3 * 0.24);

    // Grounding shadow directly under walnut credenza
    vec2 sd = abs(p - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.2, 2.3, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.48, underShelf);

    // Hazy Arctic mist horizon melt
    float fogFactor = smoothstep(9.0, 31.0, dist);
    col = mix(col, uFogColor, fogFactor * 0.92);

    // Semi-translucent on mirror ice so real-time HDR-safe Reflector shines cleanly through!
    float alpha = mix(0.97, 0.46, iceMask * 0.90) * smoothstep(46.0, 32.0, dist) * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.82)), alpha);
  }
`;

export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group();
  private tripoForestGroup = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;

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
  private snowPoints: THREE.Points;
  private snowMat: THREE.PointsMaterial;
  private snowPos: Float32Array;
  private snowSpeeds: Float32Array;
  private totalSnowCount = 240;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-nordic-aurora-tripo';
    this.root.visible = false;

    const rnd = createSeededRandom(69649);

    // 1. Hazy Arctic Aurora Borealis + Starfield Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: AURORA_SKY_VERT,
      fragmentShader: AURORA_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Real-Time Physical HDR-Safe Frozen Mirror Fjord Reflector (y = -0.008)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(22, 40),
      0x4e7c8a,
      [this.tripoForestGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Crystalline Powder Snow & Mirror Fjord Overlay (y = -0.003)
    const groundGeo = new THREE.PlaneGeometry(94, 94, 32, 32);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['nordic-cabin'].fogColor) },
      },
      vertexShader: SNOW_FJORD_VERT,
      fragmentShader: SNOW_FJORD_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    this.tripoHeroGroup.name = 'tripo-nordic-hero-props';
    this.tripoForestGroup.name = 'tripo-nordic-spruce-forest';
    this.root.add(this.tripoHeroGroup, this.tripoForestGroup);

    // 4. Layered Hazy Arctic Polar Snow-Mist Ribbons behind z < -8.0
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 12; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#68b8b4' : '#7ea8cc',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 12.0 + rnd() * 12.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.42), mMat);
      const mx = (rnd() - 0.5) * 34.0;
      mPlane.position.set(mx, 1.2 + rnd() * 3.8, -8.8 - rnd() * 17.5);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.1 + rnd() * 0.15,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.14 + rnd() * 0.09,
      });
      this.root.add(mPlane);
    }

    // 5. Gentle Drifting Arctic Snowflakes
    this.snowPos = new Float32Array(this.totalSnowCount * 3);
    this.snowSpeeds = new Float32Array(this.totalSnowCount);
    for (let i = 0; i < this.totalSnowCount; i++) {
      this.snowPos[i * 3] = (rnd() - 0.5) * 26.0;
      this.snowPos[i * 3 + 1] = rnd() * 14.0;
      this.snowPos[i * 3 + 2] = -18.0 + rnd() * 23.0;
      this.snowSpeeds[i] = 0.55 + rnd() * 0.75;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({
      map: createSoftGlowSpriteTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(210, 238, 255, 0.72)',
        'rgba(180, 225, 255, 0.0)'
      ),
      size: 0.125,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.root.add(this.snowPoints);

    // 6. Load Kimi's 4 Tripo PBR Nordic Assets
    void this.populateTripoAssets();
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [spruceA, spruceB, lanternPost, snowRocks] = await Promise.all([
        loadNormalizedTripoGlb('nordic-spruce-a.glb'),
        loadNormalizedTripoGlb('nordic-spruce-b.glb'),
        loadNormalizedTripoGlb('nordic-lantern-post.glb'),
        loadNormalizedTripoGlb('nordic-snow-rocks.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 3 Dark Timber Snow-Capped Nordic Trail Lantern Posts ---
      const lanternMat = lanternPost.material.clone();
      lanternMat.roughness = 0.78;
      lanternMat.envMapIntensity = 0.78;

      const lanternSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        { x: -4.95, z: -2.55, h: 2.72, rotY: 0.36, lightPower: 2.8 },
        { x: 4.95, z: -2.55, h: 2.72, rotY: -0.36, lightPower: 2.8 },
        { x: -4.4, z: -10.8, h: 2.45, rotY: 0.52, lightPower: 1.85 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.075, 14, 12);
      for (const spec of lanternSpecs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, -0.04, spec.z);
        lGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(lanternPost.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        // Warm fireplace-orange flame inside the top wrought-iron lantern box
        const flameY = spec.h * 0.79;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff2d2',
          emissive: '#ff8a24',
          emissiveIntensity: 2.7,
          roughness: 0.24,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.32, 0.85);
        flame.position.set(0, flameY, 0);
        lGroup.add(flame);

        const light = new THREE.PointLight('#ff9234', 0, 12.0, 1.38);
        light.position.set(0, flameY + 0.03, 0.06);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lanternLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Snow-Blanketed Nordic Granite Boulders (sunk -0.09 so natural snow mound seats cleanly!) ---
      const rockMat = snowRocks.material.clone();
      rockMat.roughness = 0.82;
      rockMat.envMapIntensity = 0.74;

      const rockPlacements: Array<[number, number, number, number]> = [
        [-5.6, -4.4, 1.45, 0.5],
        [-7.2, -1.6, 1.65, 1.8],
        [-6.6, -8.2, 1.85, 3.1],
        [-8.8, -12.4, 2.2, 0.9],
        [-4.2, -14.8, 1.75, 2.4],
        [5.6, -4.2, 1.48, -0.7],
        [7.4, -1.8, 1.62, -2.0],
        [6.8, -8.6, 1.9, 1.4],
        [9.0, -13.2, 2.25, 3.6],
        [4.5, -15.4, 1.7, -1.2],
      ];

      const rockInst = new THREE.InstancedMesh(snowRocks.geometry, rockMat, rockPlacements.length);
      rockPlacements.forEach(([x, z, s, rotY], i) => {
        dummy.position.set(x, -0.09, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(s * 1.15, s * 0.82, s * 1.1);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      rockInst.receiveShadow = true;
      this.tripoHeroGroup.add(rockInst);

      // --- C. Snow-Laden Nordic Spruce Forest A & B (sinking A's natural snow mound cleanly into snowfield!) ---
      const spruceAMat = spruceA.material.clone();
      spruceAMat.roughness = 0.76;
      spruceAMat.envMapIntensity = 0.72;
      const windA = { value: 0 };
      this.windUniforms.push(windA);
      attachFoliageWindSway(spruceAMat, windA, 0.018);

      const spruceBMat = spruceB.material.clone();
      spruceBMat.roughness = 0.76;
      spruceBMat.envMapIntensity = 0.72;
      const windB = { value: 0 };
      this.windUniforms.push(windB);
      attachFoliageWindSway(spruceBMat, windB, 0.02);

      // [x, z, height, rotY] — strictly framing left & right snowy shores, keeping center aurora & vinyl clear
      const spruceAPlacements: Array<[number, number, number, number]> = [
        [-6.4, -2.0, 7.6, 0.4],
        [-8.6, -4.8, 9.2, 1.7],
        [-6.6, -9.2, 8.6, 2.9],
        [-11.0, -8.0, 10.4, 0.8],
        [-13.4, -3.2, 9.4, 3.5],
        [-12.2, -13.8, 11.2, 1.2],
        [-8.8, -16.2, 10.2, 4.1],
        [-15.2, -9.6, 10.8, 2.3],
        [6.6, -2.2, 7.8, -0.5],
        [8.8, -5.2, 9.4, -1.8],
        [6.8, -9.6, 8.8, -2.7],
        [11.2, -8.4, 10.6, -0.9],
        [13.6, -3.4, 9.6, -3.4],
        [12.4, -14.2, 11.4, -1.4],
        [9.0, -16.8, 10.0, -4.0],
        [15.4, -10.0, 10.8, -2.2],
      ];

      const spruceAInst = new THREE.InstancedMesh(
        spruceA.geometry,
        spruceAMat,
        spruceAPlacements.length
      );
      spruceAPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.1, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        spruceAInst.setMatrixAt(i, dummy.matrix);
      });
      spruceAInst.instanceMatrix.needsUpdate = true;
      this.tripoForestGroup.add(spruceAInst);

      const spruceBPlacements: Array<[number, number, number, number]> = [
        [-7.6, -6.6, 8.2, 1.1],
        [-10.2, -2.4, 8.8, 2.4],
        [-9.6, -12.0, 9.8, 3.8],
        [-14.2, -14.4, 11.0, 0.5],
        [-5.8, -18.5, 9.6, 1.9],
        [-16.4, -5.8, 9.8, 4.5],
        [7.8, -6.8, 8.4, -1.2],
        [10.4, -2.6, 8.9, -2.5],
        [9.8, -12.4, 9.8, -3.6],
        [14.4, -14.8, 11.2, -0.6],
        [6.0, -19.0, 9.4, -2.0],
        [16.6, -6.0, 9.8, -4.4],
      ];

      const spruceBInst = new THREE.InstancedMesh(
        spruceB.geometry,
        spruceBMat,
        spruceBPlacements.length
      );
      spruceBPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, -0.08, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        spruceBInst.setMatrixAt(i, dummy.matrix);
      });
      spruceBInst.instanceMatrix.needsUpdate = true;
      this.tripoForestGroup.add(spruceBInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[NordicAuroraWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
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

    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uBlend.value = ease;
    this.skyMat.uniforms.uAudioEnergy.value = e;

    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoForestGroup.position.y = riseY;
    this.tripoForestGroup.visible = ease > 0.05;

    for (const u of this.windUniforms) {
      u.value = elapsed;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.6;
      const flicker =
        1.0 + Math.sin(elapsed * 5.8 + i * 2.4) * 0.08 + Math.cos(elapsed * 10.8 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.6 + Math.sin(elapsed * 5.4 + i) * 0.25) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.6;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    // Gentle drifting snow
    this.snowMat.opacity = 0.68 * ease;
    const activeCount = Math.floor(this.totalSnowCount * Math.max(0.45, qualityScale));
    this.snowPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const stepDt = Math.min(dt, 0.05);
    for (let i = 0; i < activeCount; i++) {
      let y = this.snowPos[i * 3 + 1] - this.snowSpeeds[i] * stepDt;
      if (y < 0.05) y = 13.8;
      this.snowPos[i * 3 + 1] = y;
      const x = this.snowPos[i * 3] + Math.sin(elapsed * 0.55 + i * 1.1) * 0.32;
      const z = this.snowPos[i * 3 + 2] + Math.cos(elapsed * 0.42 + i * 0.8) * 0.22;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.mirrorReflector.dispose();
    disposeSubtree(this.root);
  }
}
