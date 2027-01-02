/**
 * Nordic Aurora Frozen Lake Dreamworld (v8.1.1 — achrefelouafi/SnowSystemThreeJS MIT Port)
 * - Background: Crisp full-width Norwegian fjord & twin aurora borealis arches (`env-nordic-bokeh.jpg`)
 *   paired with an ultra-subtle living volumetric aurora shimmer veil for organic breathing light.
 * - Lake & Snow: Upgraded Lake Baikal-grade black-sapphire glassy mirror ice with 2-layer parallax
 *   glacial fractures, 3-layer stacked frozen methane bubbles, wind-swept snow patches, open fjord
 *   horizon, and infinite GPU-instanced figure-8 swaying snowfall.
 * - Foreground: Minimalist circular dark-slate & frosted-pewter floating plinth with warm Scandinavian
 *   amber recessed under-rim glow (ZERO `.glb` props).
 */
import * as THREE from 'three';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import { CinematicBokehDome } from './CinematicBokehDome';
import { createMinimalistSanctuaryPlinth } from './MinimalistSanctuaryPlinth';
import { disposeSubtree, smoothstep01 } from './DreamworldUtils';
import {
  NordicFrozenLakeSystem,
  SnowSystemParticles,
} from './snow/SnowSystemThreeJS';

const AURORA_SHIMMER_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_SHIMMER_FRAG = /* glsl */ `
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

  void main() {
    if (uBlend <= 0.002) discard;

    vec3 rd = normalize(vWorldDir);
    if (rd.y <= 0.07 || rd.y >= 0.70) discard;

    float mask = smoothstep(0.08, 0.22, rd.y) * smoothstep(0.68, 0.34, rd.y);
    // Seamless 360° tangent-plane projection (zero azimuth seam anywhere)
    vec2 p = rd.xz / (rd.y + 0.30);

    float w1 = sin(p.x * 1.15 + uTime * 0.18 + 0.4) * 0.55 + cos(p.x * 2.1 - uTime * 0.12) * 0.25;
    float band1 = exp(-pow((p.y + 0.55 - w1 * 0.45) / 0.42, 2.0));
    float rays1 = 0.45 + 0.55 * noise(vec2(p.x * 5.2 + uTime * 0.24, p.y * 0.9));

    float w2 = cos(p.x * 0.92 - uTime * 0.15 + 1.8) * 0.48;
    float band2 = exp(-pow((p.y + 0.25 - w2 * 0.42) / 0.50, 2.0));
    float rays2 = 0.42 + 0.58 * noise(vec2(p.x * 6.8 - uTime * 0.28 + 5.1, p.y * 1.1));

    vec3 emerald = vec3(0.08, 0.94, 0.62);
    vec3 cyan    = vec3(0.14, 0.78, 0.96);
    vec3 violet  = vec3(0.58, 0.24, 0.92);

    vec3 c1 = mix(emerald, cyan, smoothstep(0.14, 0.44, rd.y)) * band1 * rays1;
    vec3 c2 = mix(cyan, violet, smoothstep(0.20, 0.56, rd.y)) * band2 * rays2 * 0.65;

    float pulse = 0.85 + 0.15 * sin(uTime * 0.65) + uAudioEnergy * 0.22;
    vec3 col = min((c1 + c2) * mask * pulse * 0.24, vec3(0.24));
    float alpha = clamp(max(col.r, max(col.g, col.b)) * 1.1 * uBlend, 0.0, 0.24);
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private auroraMat: THREE.ShaderMaterial;
  private lakeSystem: NordicFrozenLakeSystem;
  private snowParticles: SnowSystemParticles;
  private plinthGroup: THREE.Group;
  private rimGlowMat: THREE.MeshBasicMaterial;
  private warmLights: THREE.PointLight[] = [];
  private envBoundToLake = false;

  constructor() {
    this.root.name = 'dreamworld-nordic-snow-system-v81-elevated';
    this.root.visible = false;

    // 1. Crisp wide-angle Norwegian aurora fjord dome (2x sharper native detail, seamless mirrored wrap)
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-nordic-bokeh.jpg',
      blurRadius: 0.0012,
      exposure: 1.02,
      horizonShift: -0.04,
      hemiSpan: 2.25,
      vertSpan: 1.08,
      rearVeilStrength: 0.0,
      zenithColor: '#040b18',
      mistColor: '#0a1c2e',
      mistStrength: 0.12,
      accentGlow: '#44f0be',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Ultra-subtle living volumetric aurora shimmer veil
    this.auroraMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: AURORA_SHIMMER_VERT,
      fragmentShader: AURORA_SHIMMER_FRAG,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auroraVeil = new THREE.Mesh(new THREE.SphereGeometry(71, 48, 24), this.auroraMat);
    auroraVeil.renderOrder = -13;
    this.root.add(auroraVeil);

    // 3. Ported SnowSystemThreeJS open-horizon mirror frozen lake with parallax fractures & bubbles
    this.lakeSystem = new NordicFrozenLakeSystem();
    this.root.add(this.lakeSystem.group);

    // 4. Minimalist circular sanctuary plinth + warm Scandinavian amber recessed under-rim glow
    this.plinthGroup = createMinimalistSanctuaryPlinth({
      stoneColor: '#131922',
      stoneRoughness: 0.34,
      stoneMetalness: 0.18,
      capColor: '#18202c',
      capRoughness: 0.38,
      rimColor: '#8ca6be',
      rimRoughness: 0.26,
      rimMetalness: 0.86,
      shadowOpacity: 0.70,
    });

    this.rimGlowMat = new THREE.MeshBasicMaterial({
      color: '#ffad5c',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const underRim = new THREE.Mesh(new THREE.TorusGeometry(4.56, 0.014, 10, 72), this.rimGlowMat);
    underRim.rotation.x = Math.PI / 2;
    underRim.position.set(0, -0.032, 0.05);
    this.plinthGroup.add(underRim);

    const warmPos: Array<[number, number, number]> = [
      [-3.8, 0.12, -1.6],
      [3.8, 0.12, -1.6],
    ];
    for (const [lx, ly, lz] of warmPos) {
      const light = new THREE.PointLight('#ff9e4a', 0, 6.0, 1.8);
      light.position.set(lx, ly, lz);
      this.plinthGroup.add(light);
      this.warmLights.push(light);
    }
    this.root.add(this.plinthGroup);

    // 5. Ported SnowSystemThreeJS GPU-instanced infinite figure-8 swaying snowfall
    this.snowParticles = new SnowSystemParticles(4200);
    this.root.add(this.snowParticles.mesh);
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
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    if (!this.envBoundToLake && this.bokehDome.envTexture) {
      this.lakeSystem.setEnvironmentTexture(this.bokehDome.envTexture);
      this.envBoundToLake = true;
    }

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.auroraMat.uniforms.uTime.value = elapsed;
    this.auroraMat.uniforms.uBlend.value = ease;
    this.auroraMat.uniforms.uAudioEnergy.value = e;

    this.lakeSystem.update(elapsed, ease, e);
    this.lakeSystem.group.position.y = THREE.MathUtils.lerp(-0.14, 0.0, ease);

    this.plinthGroup.position.y = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.visible = ease > 0.04;

    this.rimGlowMat.opacity = 0.45 * ease;
    for (let i = 0; i < this.warmLights.length; i++) {
      const flicker = 0.94 + Math.sin(elapsed * 2.1 + i * 1.9) * 0.06;
      this.warmLights[i].intensity = 0.65 * ease * flicker;
    }

    this.snowParticles.update(elapsed, ease, qualityScale);
  }

  public dispose(): void {
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
