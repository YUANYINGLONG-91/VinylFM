/**
 * Tokyo Rain Night Dreamworld (v8.1 — achrefelouafi/RainSystemThreeJS MIT Port)
 * - Background: Crisp-misty midnight Tokyo Tower skyline panorama (`env-tokyo-bokeh.jpg`)
 *   powering live PMREM reflections AND direct puddle Fresnel reflections.
 * - Ground & Rain: Faithful TypeScript port of `achrefelouafi/RainSystemThreeJS` (MIT) —
 *   1K PBR Asphalt025C surface with FBM puddles, concentric multi-cycle raindrop ripples,
 *   and infinite velocity-stretched GPU rain streaks with near-camera fade.
 * - Foreground: Minimalist circular wet-basalt & satin champagne-gunmetal plinth (ZERO `.glb` props).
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
  private envBoundToGround = false;

  constructor() {
    this.root.name = 'dreamworld-tokyo-rain-system-v81';
    this.root.visible = false;

    // 1. Clear-misty Tokyo Tower midnight skyline panorama
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-tokyo-bokeh.jpg',
      blurRadius: 0.0018,
      exposure: 0.95,
      horizonShift: 0.085,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#070f1e',
      mistColor: '#0f1b30',
      mistStrength: 0.14,
      accentGlow: '#ff7e3a',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Ported RainSystemThreeJS wet 1K PBR asphalt with FBM puddles & raindrop ripples
    this.ground = new TokyoWetAsphaltGround();
    this.root.add(this.ground.mesh);

    // 3. Minimalist circular wet-basalt & champagne-gunmetal sanctuary plinth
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
    this.root.add(this.plinthGroup);

    // 4. Ported RainSystemThreeJS velocity-stretched GPU rain streaks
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

    this.rain.update(elapsed, ease, qualityScale);
  }

  public dispose(): void {
    this.ground.dispose();
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
