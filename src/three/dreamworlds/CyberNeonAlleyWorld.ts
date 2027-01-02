/**
 * Cyber Midnight Cosmic Ocean Dreamworld (v8.1 — achrefelouafi/MilkyWayThreeJS + WaterThreeJS MIT)
 * - Sky: Faithful TypeScript port of `achrefelouafi/MilkyWayThreeJS` (MIT) — 3D spiral galaxy,
 *   orbiting golden core glow, volumetric magenta/cyan/indigo nebulae, dust lanes & twinkling stars
 *   soaring above the atmospheric Blade Runner horizon (`env-cyber-bokeh.jpg`).
 * - Sea: Unmodified `WaterThreeJSOcean` tuned cleanly via public uniforms to a serene dark
 *   purple-indigo cosmic sea catching the twilight skyline & galaxy core glint.
 * - Foreground: Minimalist circular obsidian-violet & brushed chrome-violet plinth (ZERO `.glb` props).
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
import { WaterThreeJSOcean } from './water/WaterThreeJSOcean';
import { MilkyWayThreeJS } from './galaxy/MilkyWayThreeJS';

export class CyberNeonAlleyWorld implements IDreamworldScene {
  public readonly id = 'neon-bar' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private ocean: WaterThreeJSOcean;
  private milkyWay: MilkyWayThreeJS;
  private plinthGroup: THREE.Group;
  private envBoundToOcean = false;

  constructor() {
    this.root.name = 'dreamworld-cyber-milkyway-v81';
    this.root.visible = false;

    // 1. Deep nocturnal cyberpunk horizon dome powering live PMREM reflections
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-cyber-bokeh.jpg',
      blurRadius: 0.0042,
      exposure: 0.88,
      horizonShift: 0.04,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#04020c',
      mistColor: '#160d28',
      mistStrength: 0.18,
      accentGlow: '#c05cff',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Ported MilkyWayThreeJS spiral galaxy, nebulae, dust lanes & upper-hemisphere starfield
    this.milkyWay = new MilkyWayThreeJS();
    this.root.add(this.milkyWay.root);

    // 3. Unmodified WaterThreeJSOcean tuned via public uniforms for serene dark-violet cosmic swells
    const coreDir = new THREE.Vector3(0.0, 0.055, -0.998).normalize();
    this.ocean = new WaterThreeJSOcean(coreDir);
    this.ocean.oceanUniforms.uDeepColor.value.setRGB(0.010, 0.008, 0.032);
    this.ocean.oceanUniforms.uShallowColor.value.setRGB(0.052, 0.028, 0.125);
    this.ocean.oceanUniforms.uSSSColor.value.setRGB(0.30, 0.14, 0.56);
    this.ocean.oceanUniforms.uFoamColor.value.setRGB(0.68, 0.58, 0.92);
    this.ocean.oceanUniforms.uHorizonColor.value.set('#160d28');
    this.ocean.oceanUniforms.uAmplitude.value = 0.10;
    this.ocean.oceanUniforms.uChoppy.value = 0.36;
    this.ocean.oceanUniforms.uSpeed.value = 0.44;
    this.ocean.oceanUniforms.uFoamOpacity.value = 0.15;
    this.ocean.oceanUniforms.uCrestFoamStart.value = 0.42;
    this.ocean.oceanUniforms.uRoughness.value = 0.064;
    this.root.add(this.ocean.oceanMesh);

    // 4. Minimalist circular obsidian-violet & brushed chrome-violet sanctuary plinth
    this.plinthGroup = createMinimalistSanctuaryPlinth({
      stoneColor: '#110f1a',
      stoneRoughness: 0.32,
      stoneMetalness: 0.22,
      capColor: '#171326',
      capRoughness: 0.38,
      rimColor: '#8c7cc4',
      rimRoughness: 0.26,
      rimMetalness: 0.88,
      shadowOpacity: 0.72,
    });
    this.root.add(this.plinthGroup);
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['neon-bar'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    if (!this.envBoundToOcean && this.bokehDome.envTexture) {
      this.ocean.setEnvironmentTexture(this.bokehDome.envTexture);
      this.envBoundToOcean = true;
    }

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.milkyWay.update(elapsed, ease, e, qualityScale);
    this.ocean.update(elapsed, ease, e, qualityScale);
    this.ocean.oceanMesh.position.y = THREE.MathUtils.lerp(-0.16, 0.0, ease);

    this.plinthGroup.position.y = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.visible = ease > 0.04;
  }

  public dispose(): void {
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
