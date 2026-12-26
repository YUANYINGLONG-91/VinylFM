/**
 * Cyber Neon Alley Dreamworld (v7.1 — NEON//DISTRICT × Holographic Koi × Tripo Props):
 * - Retires v7.0's stark rectangular black light portals completely!
 * - Integrates MIT open-source GitHub architecture & shaders:
 *   1. `achrefelouafi/CyberPunkProceduralBuildingsThreeJS` (NEON//DISTRICT): flanking Kowloon
 *      cyberpunk megablock walls with real 3D raymarched interior parallax windows, authentic
 *      Kanji blade signs, scrolling matrix LED tickers, glitching holographic ad screens & cables.
 *   2. `iamtechartist/threejs-neon-street`: 2 luminous holographic swimming Koi with glowing
 *      scale rims, translucent fluttering fin veils & drifting sparks framing left & right alley air!
 * - Reuses Kimi's wet dark-gunmetal Tripo street kiosks (`cyber-street-props.glb`) flanking the
 *   wet basalt curb channels, unified under real PMREM IBL & fixed zero-Z-fighting mirror street!
 */
import * as THREE from 'three';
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
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { createSafeHdrReflector, loadNormalizedTripoGlb } from './TripoAssetLoader';
import { NeonDistrictFacade } from './cyber/NeonDistrictFacade';
import { NeonDistrictKoi } from './cyber/NeonDistrictKoi';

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

    // Rain-slicked wet obsidian street pavers
    vec3 asphalt = vec3(0.015, 0.013, 0.025);
    vec2 tile = abs(fract(p * 0.55) - 0.5) / 0.016;
    float seam = 1.0 - clamp(min(tile.x, tile.y), 0.0, 1.0);
    asphalt *= 1.0 - seam * 0.42;

    float leftMagenta = exp(-pow((p.x + 6.4) / 3.6, 2.0));
    float rightCyan = exp(-pow((p.x - 6.4) / 3.6, 2.0));
    float streakNoise = 0.65 + 0.35 * sin(p.y * 0.85 + noise(p * 2.1) * 4.2);

    vec3 refl = vec3(0.032, 0.020, 0.072);
    refl += vec3(0.95, 0.20, 0.62) * leftMagenta * streakNoise * (0.48 + uAudioEnergy * 0.16);
    refl += vec3(0.08, 0.84, 0.98) * rightCyan * streakNoise * (0.48 + uAudioEnergy * 0.16);

    vec3 col = mix(asphalt, refl, clamp(fresnel, 0.0, 0.86));

    // Sleek recessed street-edge neon drain lines flanking the listening sanctuary
    float curbLine = exp(-pow((abs(p.x) - 6.6) / 0.048, 2.0)) * smoothstep(8.0, -30.0, p.y);
    col += mix(vec3(0.98, 0.22, 0.68), vec3(0.10, 0.88, 0.98), step(0.0, p.x)) * curbLine * 0.82;
    col += mix(vec3(0.96, 0.36, 0.88), vec3(0.26, 0.90, 1.0), step(0.0, p.x)) * rip * 0.30;

    float fogAmt = smoothstep(12.0, 36.0, dist);
    col = mix(col, uFogColor, fogAmt * 0.96);

    // Become 100% opaque by r = 21.5m (strictly inside r = 26m Reflector disc!) so zero circular seam shows
    float mirrorWindow = smoothstep(21.5, 5.5, dist) * (0.45 + 0.55 * wet);
    float baseAlpha = mix(1.0, 0.38, mirrorWindow * 0.92);
    float outerFade = smoothstep(50.0, 36.0, dist);
    float alpha = baseAlpha * outerFade * uBlend;
    gl_FragColor = vec4(min(col, vec3(0.78)), alpha);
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
    float alpha = across * along * (0.11 + uAudioEnergy * 0.04) * uBlend;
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
    vec3 c = mix(vec3(0.32, 0.90, 1.0), vec3(0.98, 0.36, 0.82), vHue);
    gl_FragColor = vec4(c, vAlpha * 0.16 * uBlend);
  }
`;

export class CyberNeonAlleyWorld implements IDreamworldScene {
  public readonly id = 'neon-bar' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private mirrorReflector: Reflector;
  private streetMat: THREE.ShaderMaterial;
  private streetMesh: THREE.Mesh;
  private districtFacade: NeonDistrictFacade;
  private kois: NeonDistrictKoi[] = [];
  private streetPropsGroup = new THREE.Group();
  private atmosphereGroup = new THREE.Group();

  private rainMat: THREE.ShaderMaterial;
  private rainMesh: THREE.Mesh;
  private rainTotal = 260;

  private neonLights: THREE.PointLight[] = [];
  private searchlights: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; baseRotZ: number; phase: number }> = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];

  private propsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-cyber-neon-district-v71';
    this.root.visible = false;

    const rnd = createSeededRandom(2049);

    // 1. Wide-Span Roger Deakins Rain-Smog Megalopolis Bokeh Dome + Live PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-cyber-bokeh.jpg',
      blurRadius: 0.012,
      exposure: 0.92,
      horizonShift: -0.025,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#090916',
      mistColor: '#130b24',
      mistStrength: 0.28,
      accentGlow: '#a844e8',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Real-Time HDR-Safe Wet Obsidian Mirror Street Reflector (hides high-poly Tripo kiosks in mirror sub-pass for 60 FPS!)
    this.mirrorReflector = createSafeHdrReflector(
      new THREE.CircleGeometry(26, 56),
      0x5c4684,
      [this.streetPropsGroup],
      384
    );
    this.root.add(this.mirrorReflector);

    // 3. Rain-Rippled Obsidian Mirror Street Overlay (y = -0.001, depthWrite = false, polygonOffset)
    const streetGeo = new THREE.PlaneGeometry(108, 108, 1, 1);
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
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.streetMesh = new THREE.Mesh(streetGeo, this.streetMat);
    this.streetMesh.position.y = -0.001;
    this.streetMesh.renderOrder = -3;
    this.root.add(this.streetMesh);

    // 4. NEON//DISTRICT Procedural Kowloon Alley Facades (3D Parallax Windows + Kanji Blade Signs + LED Tickers)
    this.districtFacade = new NeonDistrictFacade();
    this.root.add(this.districtFacade.group);

    // 5. Two Holographic Glowing Swimming Koi (iamtechartist/threejs-neon-street MIT)
    //    Gliding gracefully along left & right flanking alley corridors — strictly clear of vinyl & lyrics!
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const koiLeft = new NeonDistrictKoi({
      length: 3.05,
      route: [
        V(-7.6, 5.2, -5.8),
        V(-5.1, 6.2, -8.2),
        V(-5.4, 7.3, -13.2),
        V(-8.2, 6.8, -15.6),
        V(-8.8, 5.0, -11.4),
        V(-8.4, 4.3, -7.4),
      ],
      speed: 1.55,
      beat: 0.56,
      tint: [1.18, 0.92, 1.06], // luminous magenta-rose & warm amber scales
      seed: 1,
      startDist: 3.5,
      sparkCount: 240,
    });
    const koiRight = new NeonDistrictKoi({
      length: 2.68,
      route: [
        V(7.4, 5.8, -6.4),
        V(5.1, 4.9, -9.2),
        V(5.6, 6.9, -14.0),
        V(8.3, 7.5, -15.8),
        V(8.7, 5.8, -11.2),
        V(8.2, 5.1, -7.4),
      ],
      speed: 1.42,
      beat: 0.62,
      tint: [0.46, 0.96, 1.32], // electric cyan-indigo holographic koi
      seed: 2,
      startDist: 8.0,
      sparkCount: 220,
    });
    this.kois.push(koiLeft, koiRight);
    this.root.add(koiLeft.group, koiRight.group);

    // 6. Street-Level Contact Shadow, Neon Accent Lights, Sweeping Searchlights & Tripo Kiosks
    this.buildStreetAtmosphere();
    this.root.add(this.atmosphereGroup, this.streetPropsGroup);
    void this.loadCyberStreetProps();

    // 7. Layered Backlit Violet-Cyan Rain Mist drifting softly through the cyber alley
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 9; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#9444c8' : '#2498c0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 14.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.36), mMat);
      const mx = (rnd() - 0.5) * 30.0;
      mPlane.position.set(mx, 1.1 + rnd() * 3.8, -11.0 - rnd() * 20.0);
      mPlane.renderOrder = -2;
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.10 + rnd() * 0.14,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.08 + rnd() * 0.05,
      });
      this.root.add(mPlane);
    }

    // 8. Dual-Tone Magenta & Cyan Cyberpunk Rain Streaks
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
    this.rainMesh.renderOrder = 7;
    this.root.add(this.rainMesh);
  }

  private buildStreetAtmosphere(): void {
    // Contact shadow anchoring the walnut credenza & speakers cleanly onto the wet street
    this.atmosphereGroup.add(createContactShadowDisk(8.2, 3.3, 0.72));

    // Left magenta & right cyan alley street-bounce PointLights illuminating flanking kiosks & wet pavers
    const lLight = new THREE.PointLight('#ff3488', 0, 14.0, 1.5);
    lLight.position.set(-7.6, 4.2, -5.8);
    lLight.userData.baseIntensity = 2.4;
    this.atmosphereGroup.add(lLight);

    const rLight = new THREE.PointLight('#14dcff', 0, 14.0, 1.5);
    rLight.position.set(7.6, 4.2, -5.8);
    rLight.userData.baseIntensity = 2.4;
    this.atmosphereGroup.add(rLight);
    this.neonLights.push(lLight, rLight);

    // 2 Slow Sweeping Volumetric Searchlight Beams cutting through the distant rain smog
    const beamSpecs: Array<{ x: number; z: number; color: string; baseRotZ: number; phase: number }> = [
      { x: -5.8, z: -29.0, color: '#24e0ff', baseRotZ: -0.28, phase: 0.0 },
      { x: 6.0, z: -31.0, color: '#ff3498', baseRotZ: 0.24, phase: 2.2 },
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
      beam.renderOrder = -2;
      this.searchlights.push({ mesh: beam, mat: bMat, baseRotZ: bs.baseRotZ, phase: bs.phase });
      this.atmosphereGroup.add(beam);
    }
  }

  /**
   * Reuses Kimi's sculpted Tripo street kiosks (`cyber-street-props.glb`) toned as dark wet-gunmetal
   * street-corner record/vending booths along the left & right neon sidewalks!
   */
  private async loadCyberStreetProps(): Promise<void> {
    try {
      const propAsset = await loadNormalizedTripoGlb('cyber-street-props.glb');
      if (this.disposed) return;

      const leftMat = propAsset.material.clone();
      leftMat.roughness = 0.36;
      leftMat.metalness = 0.45;
      leftMat.envMapIntensity = 0.90;
      attachDreamcoreAtmosphere(leftMat, {
        fogColor: '#130b24',
        fogDensity: 0.026,
        heightFogY: 1.6,
        heightFogStrength: 0.28,
        sunDir: [-0.6, 0.5, -0.6],
        sunGlowColor: '#ff3898',
        sunGlowStrength: 0.36,
        rimColor: '#ff48b0',
        rimStrength: 0.42,
        albedoScale: 0.54,
      });

      const rightMat = propAsset.material.clone();
      rightMat.roughness = 0.36;
      rightMat.metalness = 0.45;
      rightMat.envMapIntensity = 0.90;
      attachDreamcoreAtmosphere(rightMat, {
        fogColor: '#130b24',
        fogDensity: 0.026,
        heightFogY: 1.6,
        heightFogStrength: 0.28,
        sunDir: [0.6, 0.5, -0.6],
        sunGlowColor: '#1ae0ff',
        sunGlowStrength: 0.36,
        rimColor: '#22e4ff',
        rimStrength: 0.42,
        albedoScale: 0.54,
      });

      const specs: Array<{ x: number; z: number; h: number; rotY: number; mat: THREE.MeshStandardMaterial }> = [
        { x: -7.55, z: -4.4, h: 2.55, rotY: 0.62, mat: leftMat },
        { x: 7.55, z: -4.8, h: 2.55, rotY: -0.68, mat: rightMat },
      ];
      for (const s of specs) {
        const m = new THREE.Mesh(propAsset.geometry, s.mat);
        m.position.set(s.x, -0.02, s.z);
        m.scale.setScalar(s.h);
        m.rotation.y = s.rotY;
        m.castShadow = false;
        m.receiveShadow = true;
        this.streetPropsGroup.add(m);
      }

      this.propsReady = true;
    } catch (err) {
      console.error('[CyberNeonAlleyWorld] Failed to load cyber-street-props.glb:', err);
      this.propsReady = true;
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.propsReady;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['neon-bar'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { dt, elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.mirrorReflector.visible = qualityScale > 0.7 && ease > 0.30;

    this.streetMat.uniforms.uTime.value = elapsed;
    this.streetMat.uniforms.uBlend.value = ease;
    this.streetMat.uniforms.uAudioEnergy.value = e;
    this.streetMesh.position.y = THREE.MathUtils.lerp(-0.016, -0.001, ease);

    const riseY = THREE.MathUtils.lerp(-0.55, 0.0, ease);
    this.districtFacade.group.position.y = riseY;
    this.districtFacade.group.visible = ease > 0.04;
    this.districtFacade.update(elapsed, ease, e);

    this.streetPropsGroup.position.y = riseY;
    this.streetPropsGroup.visible = ease > 0.05;
    this.atmosphereGroup.position.y = riseY;
    this.atmosphereGroup.visible = ease > 0.04;

    for (const koi of this.kois) {
      koi.group.visible = ease > 0.06;
      koi.update(elapsed, dt, ease, e);
    }

    for (const sl of this.searchlights) {
      sl.mesh.rotation.z = sl.baseRotZ + Math.sin(elapsed * 0.38 + sl.phase) * 0.24;
      sl.mat.uniforms.uBlend.value = ease;
      sl.mat.uniforms.uAudioEnergy.value = e;
    }

    this.neonLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.2;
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
    this.disposed = true;
    this.bokehDome.dispose();
    this.mirrorReflector.dispose();
    this.districtFacade.dispose();
    for (const koi of this.kois) koi.dispose();
    disposeSubtree(this.root);
  }
}
