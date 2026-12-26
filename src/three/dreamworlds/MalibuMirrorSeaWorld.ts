import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import { CinematicBokehDome, createContactShadowDisk } from './CinematicBokehDome';
import {
  createMistCloudTexture,
  createSeededRandom,
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { WaterThreeJSOcean } from './water/WaterThreeJSOcean';

/**
 * Malibu Sunset Spatial Atelier (v7.0 — A+B Fusion):
 * - Background: Hasselblad 65mm f/1.4 seamless twilight Pacific bokeh horizon (`env-malibu-bokeh.jpg`)
 *   powering real-time PMREM physical sunset reflections across walnut, brass & spinning vinyl!
 * - Ocean: Ported GitHub `achrefelouafi/WaterThreeJS` (MIT) real 3D Spectral Gerstner Waves sampling
 *   the exact twilight sky panorama with molten gold GGX glints, wave-crest SSS & fine tidal foam!
 * - Foreground Luxury: Sculpted matte dark-basalt & warm brushed-brass circular floating sanctuary dock
 *   with two sleek architectural glass coastal lanterns (ZERO plastic AI trees/rocks!).
 */
export class MalibuMirrorSeaWorld implements IDreamworldScene {
  public readonly id = 'malibu-sunset' as const;
  public readonly root = new THREE.Group();

  private bokehDome: CinematicBokehDome;
  private ocean: WaterThreeJSOcean;
  private dockGroup = new THREE.Group();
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
  private totalEmberCount = 95;
  private envBoundToOcean = false;

  constructor() {
    this.root.name = 'dreamworld-malibu-spatial-atelier-v70';
    this.root.visible = false;

    const rnd = createSeededRandom(90265);
    const sunDir = new THREE.Vector3(0.28, 0.082, -0.956).normalize();

    // 1. 50mm f/1.4 Cinema Twilight Bokeh Environment Dome + PMREM Source
    this.bokehDome = new CinematicBokehDome({
      envFileName: 'env-malibu-bokeh.jpg',
      blurRadius: 0.0085,
      exposure: 0.90,
      horizonShift: -0.02,
      hemiSpan: 2.85,
      vertSpan: 1.55,
      zenithColor: '#101222',
      mistColor: '#3a2434',
      mistStrength: 0.24,
      accentGlow: '#ff9658',
    });
    this.root.add(this.bokehDome.mesh);

    // 2. WaterThreeJS Real 3D Spectral Gerstner Twilight Ocean Waves
    this.ocean = new WaterThreeJSOcean(sunDir);
    this.root.add(this.ocean.oceanMesh);

    // 3. Minimalist Matte Dark-Basalt & Brushed-Brass Floating Sanctuary Dock + Architectural Lanterns
    this.buildMinimalistSanctuaryDock();
    this.root.add(this.dockGroup);

    // 4. Delicate Peach-Rose Sea Mist Veils floating softly near the far wave horizon
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 6; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#e69878' : '#b27898',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 16.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.30), mMat);
      const mx = (rnd() - 0.5) * 40.0;
      mPlane.position.set(mx, 0.7 + rnd() * 2.0, -16.0 - rnd() * 22.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.07 + rnd() * 0.10,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.08 + rnd() * 0.05,
      });
      this.root.add(mPlane);
    }

    // 5. Ultra-Subtle Golden Sea-Air Bokeh Dust Motes
    const emberPos = new Float32Array(this.totalEmberCount * 3);
    this.emberBasePos = new Float32Array(this.totalEmberCount * 3);
    for (let i = 0; i < this.totalEmberCount; i++) {
      const ex = (rnd() - 0.5) * 24.0;
      const ey = 0.7 + rnd() * 6.5;
      const ez = -16.0 + rnd() * 18.0;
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
        'rgba(255, 244, 220, 1.0)',
        'rgba(255, 174, 118, 0.50)',
        'rgba(215, 110, 130, 0.0)'
      ),
      size: 0.078,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.root.add(this.emberPoints);
  }

  private buildMinimalistSanctuaryDock(): void {
    const basaltMat = new THREE.MeshStandardMaterial({
      color: '#16141a',
      roughness: 0.34,
      metalness: 0.16,
      envMapIntensity: 0.85,
    });
    const darkWalnutDeckMat = new THREE.MeshStandardMaterial({
      color: '#241a15',
      roughness: 0.44,
      metalness: 0.08,
      envMapIntensity: 0.72,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#c29658',
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.0,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#ffe6ca',
      roughness: 0.12,
      metalness: 0.04,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    // Sculpted wet dark-basalt circular plinth kissing the rolling WaterThreeJS waves
    const baseStone = new THREE.Mesh(new THREE.CylinderGeometry(4.55, 5.05, 0.76, 64), basaltMat);
    baseStone.position.set(0, -0.39, 0.05);
    baseStone.receiveShadow = true;
    this.dockGroup.add(baseStone);

    // Subtle inset matte dark architectural timber slats flush with credenza legs
    const plankCount = 13;
    const plankW = 0.64;
    for (let i = 0; i < plankCount; i++) {
      const px = (i - (plankCount - 1) / 2) * (plankW + 0.022);
      const halfChord = Math.sqrt(Math.max(0.2, 4.18 * 4.18 - px * px));
      const plankLen = Math.min(3.4, halfChord * 1.9);
      const plank = new THREE.Mesh(
        new RoundedBoxGeometry(plankW, 0.05, plankLen, 2, 0.01),
        darkWalnutDeckMat
      );
      plank.position.set(px, -0.028, 0.05);
      plank.receiveShadow = true;
      this.dockGroup.add(plank);
    }

    // Razor-clean brushed brass architectural inlay ring along the plinth edge
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(4.50, 0.022, 12, 72), brassMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.set(0, -0.012, 0.05);
    this.dockGroup.add(rimRing);

    // Heavy soft contact AO grounding shadow right under the walnut credenza & speakers
    this.dockGroup.add(createContactShadowDisk(8.2, 3.3, 0.66));

    // Two ultra-minimalist Aman-resort style architectural bronze & glass low lanterns at rear dock corners
    const lanternPositions: Array<[number, number]> = [
      [-4.12, -1.68],
      [4.12, -1.68],
    ];
    for (const [lx, lz] of lanternPositions) {
      const lg = new THREE.Group();
      lg.position.set(lx, -0.01, lz);

      const ped = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.12, 0.32, 2, 0.02), basaltMat);
      ped.position.y = 0.06;
      lg.add(ped);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.42, 16), basaltMat);
      post.position.y = 0.32;
      lg.add(post);

      const cageBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.03, 24), brassMat);
      cageBase.position.y = 0.54;
      lg.add(cageBase);

      const glassCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.24, 24), glassMat);
      glassCyl.position.y = 0.67;
      lg.add(glassCyl);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.025, 24), brassMat);
      cap.position.y = 0.80;
      lg.add(cap);

      const flameMat = new THREE.MeshStandardMaterial({
        color: '#fff4dc',
        emissive: '#ff9638',
        emissiveIntensity: 2.3,
        roughness: 0.22,
      });
      this.lanternFlameMats.push(flameMat);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), flameMat);
      flame.scale.set(0.85, 1.45, 0.85);
      flame.position.y = 0.64;
      lg.add(flame);

      const light = new THREE.PointLight('#ffa048', 0, 7.5, 1.6);
      light.position.set(0, 0.68, 0);
      light.userData.baseIntensity = 1.45;
      lg.add(light);
      this.lanternLights.push(light);

      this.dockGroup.add(lg);
    }
  }

  public isReady(): boolean {
    return this.bokehDome.isLoaded;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.bokehDome.envTexture;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['malibu-sunset'];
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
    this.ocean.update(elapsed, ease, e, qualityScale);
    this.ocean.oceanMesh.position.y = THREE.MathUtils.lerp(-0.16, 0.0, ease);

    const riseY = THREE.MathUtils.lerp(-0.5, 0.0, ease);
    this.dockGroup.position.y = riseY;
    this.dockGroup.visible = ease > 0.04;

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 1.4;
      const flicker = 1.0 + Math.sin(elapsed * 5.2 + i * 2.1) * 0.06 + Math.cos(elapsed * 9.8 + i) * 0.04;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.2 + Math.sin(elapsed * 4.8 + i) * 0.2) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 2.8;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.emberMat.opacity = (0.36 + e * 0.16) * ease;
    const activeCount = Math.floor(this.totalEmberCount * Math.max(0.45, qualityScale));
    this.emberPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.emberBasePos[i * 3];
      const by = this.emberBasePos[i * 3 + 1];
      const bz = this.emberBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.30 + i * 0.85) * 0.45,
        by + Math.cos(elapsed * 0.24 + i * 1.1) * 0.28,
        bz + Math.sin(elapsed * 0.22 + i * 0.65) * 0.36
      );
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.bokehDome.dispose();
    disposeSubtree(this.root);
  }
}
