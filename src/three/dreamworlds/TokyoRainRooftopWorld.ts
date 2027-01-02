/**
 * Tokyo Rain Night Dreamworld (v8.1.1 — achrefelouafi/RainSystemThreeJS MIT Port)
 * - Background: Razor-crisp Park Hyatt midnight Tokyo Tower skyline (`env-tokyo-bokeh.jpg`,
 *   2x higher effective pixel density with seamless mirrored 360° wrap) + delicate far rain-mist veils.
 * - Ground & Rain: Upgraded wet obsidian-charcoal 1K PBR Asphalt025C with 5-tap vertical anisotropic
 *   liquid-neon city reflection streaks, organic multi-scale puddles, pure optical raindrop refraction
 *   ripples, and azimuth-tinted city-lit cinema rain streaks (with near-camera fade).
 * - Foreground: Minimalist circular wet-basalt & satin champagne-gunmetal plinth with subtle warm
 *   amber under-rim glow echoing Tokyo Tower (ZERO `.glb` props).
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
import {
  createMistCloudTexture,
  createSeededRandom,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import {
  RainSystemStreaks,
  TokyoWetAsphaltGround,
} from './rain/RainSystemThreeJS';

export class TokyoRainRooftopWorld implements IDreamworldScene {
  public readonly id = 'tokyo-rain' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private ground: TokyoWetAsphaltGround;
  private rain: RainSystemStreaks;
  private plinthGroup: THREE.Group;
  private rimGlowMat: THREE.MeshBasicMaterial;
  private warmLights: THREE.PointLight[] = [];
  private mistPlanes: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    speed: number;
    phase: number;
    baseOpacity: number;
  }> = [];
  private envBoundToGround = false;

  constructor() {
    this.root.name = 'dreamworld-tokyo-rain-system-v81-elevated';
    this.root.visible = false;

    const rnd = createSeededRandom(105081);

    // 1. Razor-crisp midnight Tokyo Tower & skyscraper skyline panorama (natural 16:9 ratio, 2x sharper)
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-tokyo-bokeh.jpg',
      blurRadius: 0.0006,
      exposure: 1.04,
      horizonShift: 0.145,
      hemiSpan: 2.35,
      vertSpan: 1.05,
      rearVeilStrength: 0.42,
      zenithColor: '#060c1a',
      mistColor: '#0f192c',
      mistStrength: 0.10,
      accentGlow: '#ff7e3a',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Upgraded RainSystemThreeJS wet obsidian asphalt with 5-tap anisotropic neon reflections
    this.ground = new TokyoWetAsphaltGround();
    this.root.add(this.ground.mesh);

    // 3. Minimalist circular wet-basalt plinth + warm amber recessed under-rim glow
    this.plinthGroup = createMinimalistSanctuaryPlinth({
      stoneColor: '#11141c',
      stoneRoughness: 0.28,
      stoneMetalness: 0.20,
      capColor: '#161a24',
      capRoughness: 0.34,
      rimColor: '#b69b78',
      rimRoughness: 0.28,
      rimMetalness: 0.88,
      shadowOpacity: 0.72,
    });

    this.rimGlowMat = new THREE.MeshBasicMaterial({
      color: '#ff9848',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const underRim = new THREE.Mesh(new THREE.TorusGeometry(4.56, 0.014, 10, 72), this.rimGlowMat);
    underRim.rotation.x = Math.PI / 2;
    underRim.position.set(0, -0.032, 0.05);
    this.plinthGroup.add(underRim);

    const warmPos: Array<[number, number, number]> = [
      [-3.8, 0.14, -1.6],
      [3.8, 0.14, -1.6],
    ];
    for (const [lx, ly, lz] of warmPos) {
      const light = new THREE.PointLight('#ff9640', 0, 6.5, 1.8);
      light.position.set(lx, ly, lz);
      this.plinthGroup.add(light);
      this.warmLights.push(light);
    }
    this.root.add(this.plinthGroup);

    // 4. Five delicate distant rain-mist veils adding spatial depth near the skyline edge
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 5; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#445878' : '#6e4e44',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 18.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.28), mMat);
      const mx = (rnd() - 0.5) * 44.0;
      mPlane.position.set(mx, 1.2 + rnd() * 2.4, -20.0 - rnd() * 14.0);
      mPlane.renderOrder = -2;
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.09 + rnd() * 0.08,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.045 + rnd() * 0.02,
      });
      this.root.add(mPlane);
    }

    // 5. Upgraded city-lit velocity-stretched GPU rain streaks
    this.rain = new RainSystemStreaks(5200);
    this.root.add(this.rain.mesh);
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.ground.isLoaded;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['tokyo-rain'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    if (!this.envBoundToGround && this.bokehDome.envTexture) {
      this.ground.setEnvironmentTexture(this.bokehDome.envTexture);
      this.envBoundToGround = true;
    }

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.ground.update(elapsed, ease, e);
    this.ground.mesh.position.y = THREE.MathUtils.lerp(-0.16, -0.04, ease);

    this.plinthGroup.position.y = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.visible = ease > 0.04;

    this.rimGlowMat.opacity = 0.42 * ease;
    for (let i = 0; i < this.warmLights.length; i++) {
      const pulse = 0.94 + Math.sin(elapsed * 2.3 + i * 1.7) * 0.06;
      this.warmLights[i].intensity = 0.72 * ease * pulse;
    }

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 3.0;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.rain.update(elapsed, ease, qualityScale);
  }

  public dispose(): void {
    this.ground.dispose();
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
