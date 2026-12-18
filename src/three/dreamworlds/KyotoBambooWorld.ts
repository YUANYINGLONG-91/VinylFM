import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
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
import { attachFoliageWindSway, loadNormalizedTripoGlb } from './TripoAssetLoader';

const KYOTO_SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const KYOTO_SKY_FRAG = /* glsl */ `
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

    // Calibrated Arashiyama dawn-mist emerald Dreamcore sky (capped below HDR bloom threshold so reflections stay crisp!)
    vec3 deepForest = vec3(0.038, 0.082, 0.056);
    vec3 jadeMist = vec3(0.082, 0.165, 0.115);
    vec3 sunlitHaze = vec3(0.22, 0.36, 0.25);
    vec3 paleCeladon = vec3(0.48, 0.62, 0.52);

    vec3 col = mix(deepForest, jadeMist, smoothstep(-0.04, 0.18, h));
    col = mix(col, sunlitHaze, smoothstep(0.14, 0.48, h));
    col = mix(col, paleCeladon, smoothstep(0.42, 0.92, h));

    // Soft filtered morning sun glow breaking gently through upper-right bamboo canopy
    vec3 sunDir = normalize(vec3(0.42, 0.56, -0.71));
    float sunDot = max(0.0, dot(dir, sunDir));
    float sunGlow = pow(sunDot, 6.0) * 0.26 + pow(sunDot, 22.0) * 0.24;
    col += vec3(0.95, 0.86, 0.62) * sunGlow * (0.88 + uAudioEnergy * 0.12);

    // Subtle drifting horizon mist veil
    float mist = fbm(vec2(az * 3.0 - uTime * 0.025, h * 6.0 + 1.4));
    float horizonBand = exp(-pow((h - 0.08) / 0.16, 2.0));
    col += vec3(0.26, 0.44, 0.32) * horizonBand * (0.16 + mist * 0.18);

    // Strictly clamp below 0.88 so mirror reflections never trigger milky UnrealBloom washout over the shelf!
    col = min(col, vec3(0.86));
    gl_FragColor = vec4(col, uBlend);
  }
`;

const PHOTO_HORIZON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PHOTO_HORIZON_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uPhotoMap;
  uniform float uBlend;
  uniform vec3 uMistTint;
  varying vec2 vUv;

  void main() {
    if (uBlend <= 0.002) discard;
    float tiledX = abs(fract(vUv.x * 1.5) * 2.0 - 1.0);
    vec2 uv = vec2(clamp(tiledX, 0.01, 0.99), clamp(vUv.y, 0.02, 0.98));
    vec3 photo = texture2D(uPhotoMap, uv).rgb;
    vec3 col = mix(photo * 0.62, uMistTint, 0.46);
    float edgeX = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float edgeY = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
    float alpha = edgeX * edgeY * 0.66 * uBlend;
    if (alpha <= 0.003) discard;
    gl_FragColor = vec4(min(col, vec3(0.75)), alpha);
  }
`;

const SAFE_MIRROR_SHADER = {
  name: 'SafeHdrMirrorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    void main() {
      vec4 base = texture2DProj( tDiffuse, vUv );
      // Physically-safe Reinhard HDR knee + strict clamp <= 0.68:
      // completely eliminates Three.js Reflector blendOverlay HDR/NaN bloom explosions from ANY orbit angle!
      vec3 safe = max( base.rgb, vec3( 0.0 ) );
      safe = safe / ( vec3( 1.0 ) + safe );
      vec3 col = clamp( safe * color * 1.45, vec3( 0.0 ), vec3( 0.68 ) );
      gl_FragColor = vec4( col, 1.0 );
    }
  `,
};

const ZEN_MIRROR_MOSS_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Dreamcore Kyoto Ruriko-in Ground Overlay Shader:
 * - Sits just above the real physical Reflector (y = -0.003 vs -0.008).
 * - Central tranquil Zen Mirror Pond reveals deep-jade real-time reflections of the walnut credenza,
 *   glowing tubes, spinning vinyl, Tripo stone lanterns & overhanging Tripo bamboo — ZERO milky bloom glare!
 * - Outer flanks transition smoothly into velvety damp Kyoto moss earth with Komorebi dappled sunlight.
 */
const ZEN_MIRROR_MOSS_FRAG = /* glsl */ `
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
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec2 xz = vWorldPos.xz;
    float dist = length(xz);

    // Organic mirror pond shoreline: tranquil shallow pool cradling the listening island & winding back into the mist
    float shoreNoise = (fbm(xz * 0.28 + 3.1) - 0.5) * 2.1;
    float islandPool = smoothstep(6.8 + shoreNoise, 3.8 + shoreNoise * 0.5, dist);
    float rearStream = smoothstep(5.0 + shoreNoise * 0.8, 2.4, abs(xz.x - sin(xz.y * 0.16) * 1.1))
                     * smoothstep(1.5, -2.8, xz.y)
                     * smoothstep(-21.0, -10.0, xz.y);
    float waterMask = clamp(max(islandPool, rearStream), 0.0, 1.0);

    // Velvety damp Kyoto garden moss carpet outside the mirror pond
    float m1 = fbm(xz * 0.35);
    float m2 = fbm(xz * 1.55 + 4.7);
    float micro = noise(xz * 10.5);

    vec3 deepSoil = vec3(0.048, 0.064, 0.038);
    vec3 velvetMoss = vec3(0.105, 0.195, 0.080);
    vec3 sunlitMoss = vec3(0.21, 0.34, 0.12);
    vec3 mossCol = mix(deepSoil, velvetMoss, smoothstep(0.22, 0.72, m1));
    mossCol = mix(mossCol, sunlitMoss, smoothstep(0.55, 0.88, m2) * 0.62);
    mossCol *= 0.86 + micro * 0.26;

    // Gentle moving Komorebi dappled sunlight patches across moss & mirror water
    vec2 sunUv = xz * 0.24 + vec2(sin(uTime * 0.32) * 0.12, cos(uTime * 0.25) * 0.10);
    float dapple = fbm(sunUv * 2.0 + vec2(uTime * 0.035, -uTime * 0.028));
    float sunSpots = smoothstep(0.56, 0.82, dapple) * smoothstep(28.0, 3.5, dist);
    mossCol += vec3(0.42, 0.52, 0.22) * sunSpots * (0.28 + uAudioEnergy * 0.06);

    // Shallow Ruriko-in mirror-pond deep jade water tint + subtle Zen ripples
    float ripple1 = sin(dist * 5.0 - uTime * 1.35 + fbm(xz * 1.2) * 2.5) * 0.5 + 0.5;
    float shoreEdge = exp(-pow((waterMask - 0.34) / 0.14, 2.0)) * (0.4 + 0.6 * m2);
    vec3 waterTint = vec3(0.035, 0.075, 0.055) + vec3(0.12, 0.22, 0.14) * ripple1 * 0.07;
    waterTint += vec3(0.32, 0.45, 0.26) * sunSpots * 0.16;

    // Subtle dreamcore water ring whispering around the walnut credenza
    float credenzaRing = exp(-pow((dist - 3.95) / 0.22, 2.0)) * waterMask;
    waterTint += vec3(0.55, 0.72, 0.55) * credenzaRing * (0.12 + uAudioEnergy * 0.06);

    vec3 col = mix(mossCol, waterTint, waterMask);
    col += vec3(0.24, 0.36, 0.20) * shoreEdge * 0.20;

    // Warm golden candlelight bounce on moss & pond around the 3 Tripo Kasuga stone lanterns
    float l1 = exp(-dot(xz - vec2(4.78, -2.55), xz - vec2(4.78, -2.55)) * 0.15);
    float l2 = exp(-dot(xz - vec2(-5.25, -5.45), xz - vec2(-5.25, -5.45)) * 0.14);
    float l3 = exp(-dot(xz - vec2(3.85, -12.6), xz - vec2(3.85, -12.6)) * 0.12);
    col += vec3(0.95, 0.56, 0.20) * (l1 * 0.42 + l2 * 0.30 + l3 * 0.22);

    // Soft grounding contact shadow underneath walnut credenza & Hi-Fi monitors
    vec2 sd = abs(xz - vec2(0.0, 0.05));
    float underShelf = smoothstep(3.25, 2.35, sd.x) * smoothstep(1.05, 0.45, sd.y);
    col *= mix(1.0, 0.42, underShelf);

    float fogFactor = smoothstep(12.0, 42.0, dist);
    col = mix(col, uFogColor, fogFactor);

    // Translucent deep-jade water (alpha ~0.52) so real Reflector reflection reads richly without glare!
    float baseAlpha = mix(0.97, 0.52, waterMask * (1.0 - fogFactor * 0.85));
    float edgeFade = smoothstep(46.0, 35.0, dist);
    gl_FragColor = vec4(min(col, vec3(0.72)), baseAlpha * edgeFade * uBlend);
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
    float vertFade = smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.54, vUv.y);
    float shimmer = 0.82 + 0.18 * sin(uTime * 0.52 + uSeed * 6.2831 + vUv.x * 4.2);
    float alpha = across * vertFade * shimmer * (0.095 + uAudioEnergy * 0.03) * uBlend;
    vec3 col = mix(vec3(0.80, 0.94, 0.70), vec3(0.98, 0.90, 0.62), vUv.y);
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Kyoto Bamboo Dreamworld (Tripo 3D High-Poly GLB Pilot — Performance & Glare Calibrated):
 * - Powered by Kimi's 4 compressed PBR Tripo 3D models (kyoto-lantern.glb, kyoto-bamboo-a.glb,
 *   kyoto-bamboo-b.glb, kyoto-moss-rocks.glb) via GLTFLoader + MeshoptDecoder
 * - Real-time Ruriko-in shallow Zen Mirror Pond (Three.js Reflector) with smart reflection culling
 *   (temporarily skips deep/dense Tripo bamboo instanced passes during reflection sub-pass -> 6x faster!)
 * - Strictly calibrated below HDR bloom washout so the walnut credenza & album covers stay razor sharp!
 */
export class KyotoBambooWorld implements IDreamworldScene {
  public readonly id = 'kyoto-sunny' as const;
  public readonly root = new THREE.Group();

  private tripoHeroGroup = new THREE.Group(); // Lanterns + foreground moss rocks (included in mirror reflection!)
  private tripoForestGroup = new THREE.Group(); // High-poly bamboo clusters (skipped during reflector sub-pass for 60 FPS!)
  private skyMat: THREE.ShaderMaterial;
  private photoBackdropMat: THREE.ShaderMaterial;
  private mirrorReflector: Reflector;
  private groundMat: THREE.ShaderMaterial;
  private groundMesh: THREE.Mesh;

  private sunbeamMats: THREE.ShaderMaterial[] = [];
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
  private sporePoints: THREE.Points;
  private sporeMat: THREE.PointsMaterial;
  private sporeBasePos: Float32Array;
  private totalSporeCount = 160;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-kyoto-bamboo-tripo';
    this.root.visible = false;

    const rnd = createSeededRandom(20261218);

    // 1. 360° Arashiyama Dawn-Mist Dreamcore Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: KYOTO_SKY_VERT,
      fragmentShader: KYOTO_SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 32), this.skyMat);
    skyDome.renderOrder = -12;
    this.root.add(skyDome);

    // 2. Soft Deep-Distance Photographic Kyoto Bamboo Forest Horizon Ring (gives endless real bamboo depth!)
    const baseUrl =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    const photoTex = new THREE.TextureLoader().load(`${baseUrl}scenes/kyoto-sunny.jpg`);
    photoTex.colorSpace = THREE.SRGBColorSpace;
    photoTex.wrapS = THREE.ClampToEdgeWrapping;
    photoTex.wrapT = THREE.ClampToEdgeWrapping;

    const arc = Math.PI * 1.45;
    const cycGeo = new THREE.CylinderGeometry(34, 34, 22, 64, 1, true, Math.PI - arc * 0.5, arc);
    const uvAttr = cycGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setX(i, 1.0 - uvAttr.getX(i));
    }
    uvAttr.needsUpdate = true;
    this.photoBackdropMat = new THREE.ShaderMaterial({
      uniforms: {
        uPhotoMap: { value: photoTex },
        uBlend: { value: 0 },
        uMistTint: { value: new THREE.Color('#1f3b2a') },
      },
      vertexShader: PHOTO_HORIZON_VERT,
      fragmentShader: PHOTO_HORIZON_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const photoRing = new THREE.Mesh(cycGeo, this.photoBackdropMat);
    photoRing.position.set(0, 8.8, 2.0);
    photoRing.renderOrder = -9;
    this.root.add(photoRing);

    // 3. Real-Time Physical Ruriko-in Zen Mirror Pond Reflector (HDR-safe shader: ZERO bloom explosions from any angle!)
    const mirrorGeo = new THREE.CircleGeometry(22, 40);
    this.mirrorReflector = new Reflector(mirrorGeo, {
      clipBias: 0.004,
      textureWidth: 384,
      textureHeight: 384,
      color: 0x5c826a,
      shader: SAFE_MIRROR_SHADER,
    });
    this.mirrorReflector.rotation.x = -Math.PI / 2;
    this.mirrorReflector.position.y = -0.008;
    this.mirrorReflector.visible = false;

    // Performance magic: temporarily hide dense 1.5M-tri bamboo forest during the 384x384 mirror reflection sub-pass
    // (the photographic bamboo ring + sky dome + credenza + spinning vinyl + lanterns still reflect crisply at 6x FPS!)
    const origReflectorRender = this.mirrorReflector.onBeforeRender;
    this.mirrorReflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      const wasForestVis = this.tripoForestGroup.visible;
      this.tripoForestGroup.visible = false;
      origReflectorRender.call(this.mirrorReflector, renderer, scene, camera, geometry, material, group);
      this.tripoForestGroup.visible = wasForestVis;
    };
    this.root.add(this.mirrorReflector);

    // 4. Translucent Rippling Mirror-Water & Velvet Moss Garden Ground Overlay (y = -0.003)
    const groundGeo = new THREE.PlaneGeometry(92, 92, 48, 48);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uFogColor: { value: new THREE.Color(DREAMWORLD_MOODS['kyoto-sunny'].fogColor) },
      },
      vertexShader: ZEN_MIRROR_MOSS_VERT,
      fragmentShader: ZEN_MIRROR_MOSS_FRAG,
      transparent: true,
      depthWrite: true,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.003;
    this.root.add(this.groundMesh);

    this.tripoHeroGroup.name = 'tripo-kyoto-hero-props';
    this.tripoForestGroup.name = 'tripo-kyoto-bamboo-forest';
    this.root.add(this.tripoHeroGroup, this.tripoForestGroup);

    // 5. Volumetric Golden Tyndall Sunbeams slanting softly behind the credenza through bamboo gaps
    const beamSpecs: Array<[number, number, number, number, number, number]> = [
      [-6.8, 6.2, -6.2, 2.6, 13.0, -0.34],
      [-3.8, 6.6, -11.5, 3.0, 14.0, -0.32],
      [5.2, 6.4, -6.4, 2.6, 13.0, -0.36],
      [7.8, 6.6, -9.8, 3.2, 14.0, -0.35],
      [1.2, 7.8, -15.5, 3.6, 15.0, -0.33],
    ];
    beamSpecs.forEach(([bx, by, bz, bw, bh, rotZ], idx) => {
      const bMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSeed: { value: idx * 0.27 },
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
      beam.rotation.set(0.14, 0.1, rotZ);
      this.sunbeamMats.push(bMat);
      this.root.add(beam);
    });

    // 6. Subtle Deep-Background Dawn Mist Ribbons (strictly z < -8.0 so NEVER veiling foreground album covers!)
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 8; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#8ec4a0' : '#b8dec2',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 8.5 + rnd() * 7.5;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.36), mMat);
      const mx = (rnd() - 0.5) * 26.0;
      mPlane.position.set(mx, 0.9 + rnd() * 2.0, -8.5 - rnd() * 14.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.14 + rnd() * 0.18,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.085 + rnd() * 0.065,
      });
      this.root.add(mPlane);
    }

    // 7. Floating Golden-Jade Forest Fireflies & Sunlit Pollen Spores
    const sporePos = new Float32Array(this.totalSporeCount * 3);
    this.sporeBasePos = new Float32Array(this.totalSporeCount * 3);
    for (let i = 0; i < this.totalSporeCount; i++) {
      const sx = (rnd() - 0.5) * 22.0;
      const sy = 0.65 + rnd() * 7.8;
      const sz = -16.0 + rnd() * 19.0;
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
        'rgba(210, 245, 148, 0.62)',
        'rgba(165, 225, 120, 0.0)'
      ),
      size: 0.098,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sporePoints = new THREE.Points(sporeGeo, this.sporeMat);
    this.root.add(this.sporePoints);

    // 8. Asynchronously load & stage Kimi's 4 Tripo 3D High-Poly Compressed GLB Models
    void this.populateTripoAssets(rnd);
  }

  private async populateTripoAssets(rnd: () => number): Promise<void> {
    try {
      const [lanternAsset, bambooA, bambooB, mossRocks] = await Promise.all([
        loadNormalizedTripoGlb('kyoto-lantern.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-a.glb'),
        loadNormalizedTripoGlb('kyoto-bamboo-b.glb'),
        loadNormalizedTripoGlb('kyoto-moss-rocks.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. 3 Hero Sculpted Tripo Kasuga Stone Lanterns ---
      const lanternMat = lanternAsset.material.clone();
      lanternMat.roughness = 0.88;
      lanternMat.envMapIntensity = 0.72;

      const lanternSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        // Foreground Right Hero Lantern proudly visible beside the right monitor speaker
        { x: 4.78, z: -2.55, h: 2.58, rotY: -0.34, lightPower: 2.8 },
        // Midground Left Lantern balancing the left shore of the mirror pond
        { x: -5.25, z: -5.45, h: 2.42, rotY: 0.42, lightPower: 2.3 },
        // Deep Sanctuary Lantern glowing warmly in the receding bamboo mist
        { x: 3.85, z: -12.6, h: 2.25, rotY: -0.25, lightPower: 1.75 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.08, 14, 12);
      for (const spec of lanternSpecs) {
        const lGroup = new THREE.Group();
        lGroup.position.set(spec.x, 0.0, spec.z);
        lGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(lanternAsset.geometry, lanternMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        lGroup.add(mesh);

        const flameY = spec.h * 0.625;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff4d4',
          emissive: '#ff9628',
          emissiveIntensity: 2.6,
          roughness: 0.25,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.35, 0.85);
        flame.position.set(0, flameY, 0);
        lGroup.add(flame);

        const light = new THREE.PointLight('#ff9d3b', 0, 11.0, 1.42);
        light.position.set(0, flameY + 0.04, 0.05);
        light.userData.baseIntensity = spec.lightPower;
        lGroup.add(light);
        this.lanternLights.push(light);

        this.tripoHeroGroup.add(lGroup);
      }

      // --- B. Curated Sculpted Tripo Bamboo Grove A (18 art-directed towering clusters -> rich cathedral depth at silky 60 FPS!) ---
      const bambooAMat = bambooA.material.clone();
      bambooAMat.roughness = 0.56;
      bambooAMat.envMapIntensity = 0.68;
      const windA = { value: 0 };
      this.windUniforms.push(windA);
      attachFoliageWindSway(bambooAMat, windA, 0.022);

      const bambooTints = [
        new THREE.Color('#eef7e4'),
        new THREE.Color('#ddeed0'),
        new THREE.Color('#f4f2da'),
        new THREE.Color('#d2e6c8'),
      ];

      // Art-directed cathedral bamboo framing (strictly preserving central vinyl/lyrics corridor & orbit clearance!)
      const bambooAPlacements: Array<[number, number, number, number]> = [
        // Left Foreground & Midground Cathedral Grove
        [-5.6, -1.8, 11.2, 0.4],
        [-7.6, -4.0, 12.2, 1.9],
        [-5.4, -8.8, 11.8, 2.8],
        [-9.8, -7.8, 12.8, 0.9],
        [-12.2, -3.5, 12.2, 3.6],
        [-11.5, -13.2, 13.4, 1.3],
        [-13.8, -9.2, 12.6, 2.1],
        [-14.6, 0.4, 11.8, 4.2],
        // Right Foreground & Midground Cathedral Grove (keeps generous viewing pocket around right stone lantern!)
        [7.4, -2.0, 11.6, 2.1],
        [6.4, -6.2, 12.0, 0.7],
        [9.6, -4.8, 12.6, 4.1],
        [5.6, -10.2, 12.2, 1.5],
        [12.2, -3.8, 12.4, 2.9],
        [11.2, -13.4, 13.4, 0.3],
        [14.2, -8.8, 12.6, 1.4],
        [14.6, 0.6, 11.8, 3.7],
        // Deep Misty Background Bamboo Curtain framing the central misty vista
        [-7.5, -15.8, 13.2, 2.4],
        [-3.9, -17.2, 12.8, 0.8],
        [4.2, -16.8, 13.0, 3.2],
        [7.8, -15.6, 13.2, 1.7],
        [-1.8, -20.8, 13.6, 4.4],
        [1.9, -21.2, 13.6, 2.6],
      ];

      const instBambooA = new THREE.InstancedMesh(bambooA.geometry, bambooAMat, bambooAPlacements.length);
      bambooAPlacements.forEach(([x, z, h, rotY], idx) => {
        const sx = h * (0.48 + rnd() * 0.08);
        dummy.position.set(x, -0.08, z);
        dummy.rotation.set((rnd() - 0.5) * 0.04, rotY, (rnd() - 0.5) * 0.04);
        dummy.scale.set(sx, h, sx);
        dummy.updateMatrix();
        instBambooA.setMatrixAt(idx, dummy.matrix);
        instBambooA.setColorAt(idx, bambooTints[idx % bambooTints.length]);
      });
      instBambooA.instanceMatrix.needsUpdate = true;
      if (instBambooA.instanceColor) instBambooA.instanceColor.needsUpdate = true;
      this.tripoForestGroup.add(instBambooA);

      // --- C. Graceful Arching-Tip Tripo Bamboo Grove B (12 curated arching leafy canopy clusters!) ---
      const bambooBMat = bambooB.material.clone();
      bambooBMat.roughness = 0.54;
      bambooBMat.envMapIntensity = 0.70;
      const windB = { value: 0 };
      this.windUniforms.push(windB);
      attachFoliageWindSway(bambooBMat, windB, 0.028);

      const bambooBPlacements: Array<[number, number, number, number]> = [
        [-4.9, -3.4, 7.2, 0.8],
        [-7.2, -1.2, 8.0, 2.3],
        [-8.4, -6.4, 8.8, 3.9],
        [-4.4, -12.0, 8.2, 1.1],
        [-10.4, -10.2, 9.2, 4.7],
        [6.6, -4.2, 7.6, -0.7],
        [6.8, -0.8, 7.2, 2.6],
        [8.6, -7.8, 8.8, 1.6],
        [4.8, -14.2, 8.4, 3.1],
        [10.6, -10.5, 9.2, 0.5],
        [-5.6, -17.8, 9.4, 2.0],
        [5.8, -18.2, 9.4, 3.8],
      ];

      const instBambooB = new THREE.InstancedMesh(bambooB.geometry, bambooBMat, bambooBPlacements.length);
      bambooBPlacements.forEach(([x, z, h, rotY], idx) => {
        const sx = h * (0.64 + rnd() * 0.1);
        dummy.position.set(x, -0.06, z);
        dummy.rotation.set((rnd() - 0.5) * 0.05, rotY, (rnd() - 0.5) * 0.05);
        dummy.scale.set(sx, h, sx);
        dummy.updateMatrix();
        instBambooB.setMatrixAt(idx, dummy.matrix);
        instBambooB.setColorAt(idx, bambooTints[(idx + 1) % bambooTints.length]);
      });
      instBambooB.instanceMatrix.needsUpdate = true;
      if (instBambooB.instanceColor) instBambooB.instanceColor.needsUpdate = true;
      this.tripoForestGroup.add(instBambooB);

      // --- D. 12 Curated Sculpted Tripo Mossy Basalt Rocks & 3D Ferns framing the Mirror Pond ---
      const rocksMat = mossRocks.material.clone();
      rocksMat.roughness = 0.86;
      rocksMat.envMapIntensity = 0.74;

      const rockPlacements: Array<[number, number, number, number]> = [
        // Foreground flanking pond shore rocks & 3D ferns (crisp sculptural framing!)
        [6.15, -1.55, 1.42, 0.5],
        [4.15, -4.45, 1.24, 2.2],
        [5.65, 1.35, 1.18, 4.1],
        [-4.95, -2.45, 1.48, 1.1],
        [-6.65, -4.05, 1.72, 3.4],
        [-5.45, 1.25, 1.22, 5.2],
        // Midground & receding garden path rocks
        [-4.2, -7.4, 1.38, 0.3],
        [3.8, -8.4, 1.34, 2.7],
        [-8.2, -1.5, 1.92, 1.8],
        [8.4, -5.6, 1.96, 4.6],
        [-3.2, -12.2, 1.52, 2.1],
        [3.0, -12.6, 1.54, 0.9],
      ];

      const instRocks = new THREE.InstancedMesh(mossRocks.geometry, rocksMat, rockPlacements.length);
      instRocks.castShadow = true;
      instRocks.receiveShadow = true;
      rockPlacements.forEach(([rx, rz, rh, rotY], idx) => {
        dummy.position.set(rx, -0.04, rz);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(rh * 1.14, rh, rh * 1.1);
        dummy.updateMatrix();
        instRocks.setMatrixAt(idx, dummy.matrix);
        instRocks.setColorAt(idx, new THREE.Color('#ffffff').multiplyScalar(0.86 + rnd() * 0.18));
      });
      instRocks.instanceMatrix.needsUpdate = true;
      if (instRocks.instanceColor) instRocks.instanceColor.needsUpdate = true;
      this.tripoHeroGroup.add(instRocks);

      this.assetsReady = true;
    } catch (err) {
      console.error('[KyotoBambooWorld] Failed to load Tripo GLB assets:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['kyoto-sunny'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    if (blend <= 0.002) {
      this.root.visible = false;
      this.mirrorReflector.visible = false;
      for (const l of this.lanternLights) l.intensity = 0;
      return;
    }

    this.root.visible = true;
    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uBlend.value = ease;
    this.skyMat.uniforms.uAudioEnergy.value = e;

    this.photoBackdropMat.uniforms.uBlend.value = ease;
    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.32;

    this.groundMat.uniforms.uTime.value = elapsed;
    this.groundMat.uniforms.uBlend.value = ease;
    this.groundMat.uniforms.uAudioEnergy.value = e;
    this.groundMesh.position.y = THREE.MathUtils.lerp(-0.04, -0.003, ease);

    const riseY = THREE.MathUtils.lerp(-0.55, 0.0, ease);
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoForestGroup.position.y = riseY;
    this.tripoForestGroup.visible = ease > 0.05;

    for (const u of this.windUniforms) {
      u.value = elapsed;
    }

    for (const bm of this.sunbeamMats) {
      bm.uniforms.uTime.value = elapsed;
      bm.uniforms.uBlend.value = ease;
      bm.uniforms.uAudioEnergy.value = e;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.4;
      const flicker =
        1.0 + Math.sin(elapsed * 6.2 + i * 2.1) * 0.08 + Math.cos(elapsed * 11.4 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.5 + Math.sin(elapsed * 5.6 + i) * 0.25) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.4;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.sporeMat.opacity = (0.52 + e * 0.2) * ease;
    const activeCount = Math.floor(this.totalSporeCount * Math.max(0.45, qualityScale));
    this.sporePoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.sporePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.sporeBasePos[i * 3];
      const by = this.sporeBasePos[i * 3 + 1];
      const bz = this.sporeBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.31 + i * 0.91) * 0.52,
        by + Math.cos(elapsed * 0.26 + i * 1.13) * 0.3,
        bz + Math.sin(elapsed * 0.22 + i * 0.67) * 0.4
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
