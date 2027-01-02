/**
 * Nordic Aurora Frozen Lake Dreamworld (v8.1 — achrefelouafi/SnowSystemThreeJS MIT Port)
 * - Background: Crisp-misty Norwegian fjord & aurora borealis panorama (`env-nordic-bokeh.jpg`)
 *   powering live PMREM reflections across walnut, brass & spinning vinyl AND direct Fresnel
 *   ice reflections across the lake!
 * - Lake & Snow: Faithful TypeScript port of `achrefelouafi/SnowSystemThreeJS` (MIT) — carved
 *   irregular snowdrift basin, translucent cracked frozen ice with parallax trapped air bubbles,
 *   shoreline frost rime, and infinite GPU-instanced figure-8 swaying snowflakes.
 * - Foreground: Minimalist circular dark-slate & frosted-pewter floating plinth (ZERO `.glb` props).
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

export class NordicAuroraWorld implements IDreamworldScene {
  public readonly id = 'nordic-cabin' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private lakeSystem: NordicFrozenLakeSystem;
  private snowParticles: SnowSystemParticles;
  private plinthGroup: THREE.Group;
  private envBoundToLake = false;

  constructor() {
    this.root.name = 'dreamworld-nordic-snow-system-v81';
    this.root.visible = false;

    // 1. Crisp-misty Norwegian aurora fjord dome (low blur keeps aurora curtains & peaks luminous)
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-nordic-bokeh.jpg',
      blurRadius: 0.0032,
      exposure: 0.96,
      horizonShift: -0.025,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#050e1c',
      mistColor: '#0b1e30',
      mistStrength: 0.16,
      accentGlow: '#3ae8b2',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Ported SnowSystemThreeJS carved snowbank basin + cracked translucent frozen lake
    this.lakeSystem = new NordicFrozenLakeSystem();
    this.root.add(this.lakeSystem.group);

    // 3. Minimalist circular sanctuary plinth matching Malibu metrics (r = 4.55)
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
    this.root.add(this.plinthGroup);

    // 4. Ported SnowSystemThreeJS GPU-instanced infinite figure-8 swaying snowfall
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
    this.lakeSystem.update(elapsed, ease, e);
    this.lakeSystem.group.position.y = THREE.MathUtils.lerp(-0.14, 0.0, ease);

    this.plinthGroup.position.y = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.visible = ease > 0.04;

    this.snowParticles.update(elapsed, ease, qualityScale);
  }

  public dispose(): void {
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
