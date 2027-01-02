/**
 * Kyoto Sunny Morning Meadow Dreamworld (v8.1 — achrefelouafi/GrassSystemThreeJS MIT Port)
 * - Background: Misty Arashiyama bamboo lake panorama (`env-kyoto-bokeh.jpg`) powering live
 *   PMREM physical reflections across walnut, brass & spinning vinyl.
 * - Meadow & Mist: Faithful TypeScript port of `achrefelouafi/GrassSystemThreeJS` (MIT) —
 *   1K PBR soil & moss height-field terrain, single-draw-call GPU-instanced wind-swept grass
 *   with golden backlit blade translucency, and scene-space volumetric raymarched dawn clouds.
 * - Foreground: Minimalist circular Kyoto moss-granite & aged-bronze plinth (ZERO `.glb` props).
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
  KyotoGrassMeadowSystem,
  KyotoVolumetricClouds,
} from './grass/GrassSystemThreeJS';

export class KyotoBambooWorld implements IDreamworldScene {
  public readonly id = 'kyoto-sunny' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private meadow: KyotoGrassMeadowSystem;
  private clouds: KyotoVolumetricClouds;
  private plinthGroup: THREE.Group;
  private envBoundToMeadow = false;

  constructor() {
    this.root.name = 'dreamworld-kyoto-grass-system-v81';
    this.root.visible = false;

    const sunDir = new THREE.Vector3(0.46, 0.26, -0.85).normalize();

    // 1. Soft-misty Arashiyama dawn panorama dome
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-kyoto-bokeh.jpg',
      blurRadius: 0.0028,
      exposure: 0.92,
      horizonShift: 0.02,
      hemiSpan: 4.5,
      vertSpan: 1.55,
      zenithColor: '#1d362d',
      mistColor: '#567262',
      mistStrength: 0.15,
      accentGlow: '#ffe09e',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. Ported GrassSystemThreeJS moss/soil terrain + 42k GPU-instanced wind-swept grass
    this.meadow = new KyotoGrassMeadowSystem(sunDir, 48000);
    this.root.add(this.meadow.group);

    // 3. Ported GrassSystemThreeJS volumetric raymarched dawn mist & high clouds
    this.clouds = new KyotoVolumetricClouds(sunDir);
    this.root.add(this.clouds.group);

    // 4. Minimalist circular Kyoto moss-granite & aged-bronze sanctuary plinth
    this.plinthGroup = createMinimalistSanctuaryPlinth({
      stoneColor: '#18201b',
      stoneRoughness: 0.42,
      stoneMetalness: 0.12,
      capColor: '#212b24',
      capRoughness: 0.46,
      rimColor: '#b89458',
      rimRoughness: 0.30,
      rimMetalness: 0.85,
      shadowOpacity: 0.68,
    });
    this.root.add(this.plinthGroup);
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded && this.meadow.isLoaded;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['kyoto-sunny'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    if (!this.envBoundToMeadow && this.bokehDome.envTexture) {
      this.meadow.setEnvironmentTexture(this.bokehDome.envTexture);
      this.envBoundToMeadow = true;
    }

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.bokehDome.update(elapsed, ease, e);
    this.meadow.update(elapsed, ease, e, qualityScale);
    this.meadow.group.position.y = THREE.MathUtils.lerp(-0.18, 0.0, ease);

    this.clouds.update(elapsed, ease, qualityScale);

    this.plinthGroup.position.y = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.plinthGroup.visible = ease > 0.04;
  }

  public dispose(): void {
    this.meadow.dispose();
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
