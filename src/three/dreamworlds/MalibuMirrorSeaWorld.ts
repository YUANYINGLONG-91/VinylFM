import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DREAMWORLD_MOODS,
  type DreamworldMood,
  type DreamworldUpdateContext,
  type IDreamworldScene,
} from './DreamworldTypes';
import { attachDreamcoreAtmosphere } from './DreamcoreAtmosphere';
import {
  createMistCloudTexture,
  createSeededRandom,
  createSoftGlowSpriteTexture,
  disposeSubtree,
  smoothstep01,
} from './DreamworldUtils';
import { loadNormalizedTripoGlb } from './TripoAssetLoader';
import { WaterThreeJSOcean } from './water/WaterThreeJSOcean';

/**
 * Malibu Sunset Dreamworld (v6.2 — Powered by achrefelouafi/WaterThreeJS MIT):
 * - Real 3D Spectral Gerstner Ocean Waves + 3-cascade detail normals + Beer-Lambert refraction
 *   + backlit wave-crest Subsurface Scattering + GGX molten sunset glints + dynamic layered foam!
 * - Matching WaterThreeJS analytic sunset atmosphere with drifting golden-rimmed cumulus clouds & cirrus.
 * - Minimalist dark-basalt & weathered-teak floating listening sanctuary dock lapped by tidal foam.
 * - Asymmetric cinematic framing: weathered wooden pier lanterns on the left foreground, hazy
 *   backlit headland reef & coastal palms pushed far right so 80% of the horizon showcases living 3D waves!
 */
export class MalibuMirrorSeaWorld implements IDreamworldScene {
  public readonly id = 'malibu-sunset' as const;
  public readonly root = new THREE.Group();

  private ocean: WaterThreeJSOcean;
  private dockGroup = new THREE.Group();
  private tripoHeroGroup = new THREE.Group();
  private tripoHeadlandGroup = new THREE.Group();

  private windUniform = { value: 0 };
  private lanternLights: THREE.PointLight[] = [];
  private lanternFlameMats: THREE.MeshStandardMaterial[] = [];
  private pierGroups: Array<{ group: THREE.Group; baseX: number; baseZ: number; baseY: number }> = [];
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
  private totalEmberCount = 120;

  private assetsReady = false;
  private disposed = false;

  constructor() {
    this.root.name = 'dreamworld-malibu-watertjs';
    this.root.visible = false;

    const rnd = createSeededRandom(90265);
    // Low golden Pacific sunset tucked cleanly right of the giant vinyl & lyrics!
    const sunDir = new THREE.Vector3(0.35, 0.082, -0.933).normalize();

    // 1. WaterThreeJS Analytic Sunset Sky Dome + Real 3D Spectral Gerstner Ocean
    this.ocean = new WaterThreeJSOcean(sunDir);
    this.ocean.setContactBodies([
      { x: -5.35, z: -2.85, radius: 0.72, strength: 1.05 },
      { x: -8.1, z: -9.8, radius: 0.82, strength: 0.95 },
      { x: 15.2, z: -18.5, radius: 4.8, strength: 0.9 },
      { x: -16.8, z: -22.0, radius: 3.6, strength: 0.8 },
    ]);
    this.root.add(this.ocean.skyMesh, this.ocean.oceanMesh);

    // 2. Sculpted Floating Coastal Timber & Wet Basalt Listening Sanctuary Dock under the credenza
    this.buildListeningSanctuaryDock();
    this.root.add(this.dockGroup);

    this.tripoHeroGroup.name = 'tripo-malibu-hero-piers';
    this.tripoHeadlandGroup.name = 'tripo-malibu-distant-headland';
    this.root.add(this.tripoHeroGroup, this.tripoHeadlandGroup);

    // 3. Soft low peach-rose sea-spray mist veils hovering far over distant wave troughs
    const mistTex = createMistCloudTexture();
    for (let i = 0; i < 8; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: i % 2 === 0 ? '#f0a07c' : '#c880a2',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const w = 15.0 + rnd() * 14.0;
      const mPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.34), mMat);
      const mx = (rnd() - 0.5) * 42.0;
      mPlane.position.set(mx, 0.9 + rnd() * 2.4, -14.0 - rnd() * 22.0);
      this.mistPlanes.push({
        mesh: mPlane,
        baseX: mx,
        speed: 0.08 + rnd() * 0.12,
        phase: rnd() * Math.PI * 2,
        baseOpacity: 0.10 + rnd() * 0.07,
      });
      this.root.add(mPlane);
    }

    // 4. Delicate Golden-Peach Sea-Spray Twilight Embers
    const emberPos = new Float32Array(this.totalEmberCount * 3);
    this.emberBasePos = new Float32Array(this.totalEmberCount * 3);
    for (let i = 0; i < this.totalEmberCount; i++) {
      const ex = (rnd() - 0.5) * 26.0;
      const ey = 0.65 + rnd() * 6.8;
      const ez = -18.0 + rnd() * 20.0;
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
        'rgba(255, 246, 224, 1.0)',
        'rgba(255, 174, 114, 0.54)',
        'rgba(225, 116, 136, 0.0)'
      ),
      size: 0.088,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.root.add(this.emberPoints);

    // 5. Stage Curated Asymmetric Tripo Coastal Assets
    void this.populateTripoAssets();
  }

  private buildListeningSanctuaryDock(): void {
    // Low architectural weathered-teak & wet dark-basalt circular pier sanctuary (flush at y = -0.004)
    const basaltMat = new THREE.MeshStandardMaterial({
      color: '#1b1820',
      roughness: 0.42,
      metalness: 0.12,
      envMapIntensity: 0.45,
    });
    const teakMat = new THREE.MeshStandardMaterial({
      color: '#34231a',
      roughness: 0.58,
      metalness: 0.06,
      envMapIntensity: 0.42,
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: '#9e7442',
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.65,
    });

    // Outer stepped dark wet basalt seawall ring dipping cleanly beneath the animated Gerstner waves
    const baseStone = new THREE.Mesh(new THREE.CylinderGeometry(4.55, 5.05, 0.72, 48), basaltMat);
    baseStone.position.set(0, -0.372, 0.05);
    baseStone.receiveShadow = true;
    this.dockGroup.add(baseStone);

    // Subtle weathered coastal teak plank terrace right under the credenza & monitor speakers
    const plankCount = 13;
    const plankW = 0.64;
    for (let i = 0; i < plankCount; i++) {
      const px = (i - (plankCount - 1) / 2) * (plankW + 0.025);
      const halfChord = Math.sqrt(Math.max(0.2, 4.18 * 4.18 - px * px));
      const plankLen = Math.min(3.4, halfChord * 1.9);
      const plank = new THREE.Mesh(
        new RoundedBoxGeometry(plankW, 0.055, plankLen, 2, 0.012),
        teakMat
      );
      plank.position.set(px, -0.032, 0.05);
      plank.receiveShadow = true;
      this.dockGroup.add(plank);
    }

    // Subtle sunken warm amber brass edge trim hugging the floating pier perimeter
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(4.48, 0.028, 12, 64), brassTrimMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.set(0, -0.015, 0.05);
    this.dockGroup.add(rimRing);
  }

  private async populateTripoAssets(): Promise<void> {
    try {
      const [pierLantern, coastalRocks, coastalPalm] = await Promise.all([
        loadNormalizedTripoGlb('malibu-pier-lantern.glb'),
        loadNormalizedTripoGlb('malibu-coastal-rocks.glb'),
        loadNormalizedTripoGlb('malibu-coastal-palm.glb'),
      ]);

      if (this.disposed) return;

      const dummy = new THREE.Object3D();

      // --- A. Asymmetric Weathered Wooden Pier Pilings with Hollow Brass Marine Lanterns (Left Flank Only!) ---
      const pierMat = pierLantern.material.clone();
      pierMat.roughness = 0.78;
      pierMat.envMapIntensity = 0.45;
      attachDreamcoreAtmosphere(pierMat, {
        fogColor: '#5c3342',
        fogDensity: 0.024,
        heightFogY: 1.8,
        heightFogStrength: 0.34,
        sunDir: [0.24, 0.12, -0.96],
        sunGlowColor: '#ffaa64',
        sunGlowStrength: 0.48,
        rimColor: '#ffb878',
        rimStrength: 0.28,
      });

      const pierSpecs: Array<{ x: number; z: number; h: number; rotY: number; lightPower: number }> = [
        // Hero weathered pier piling emerging right from foaming swells off the left corner of our sanctuary dock
        { x: -5.35, z: -2.85, h: 2.82, rotY: 0.48, lightPower: 2.6 },
        // Secondary receding pier piling tracing an old broken seaside pier out into the sunset haze
        { x: -8.1, z: -9.8, h: 2.62, rotY: 0.92, lightPower: 1.65 },
      ];

      const flameGeo = new THREE.SphereGeometry(0.075, 14, 12);
      for (const spec of pierSpecs) {
        const pGroup = new THREE.Group();
        pGroup.position.set(spec.x, -0.22, spec.z);
        pGroup.rotation.y = spec.rotY;

        const mesh = new THREE.Mesh(pierLantern.geometry, pierMat);
        mesh.scale.setScalar(spec.h);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        pGroup.add(mesh);

        const flameY = spec.h * 0.835;
        const flameMat = new THREE.MeshStandardMaterial({
          color: '#fff4da',
          emissive: '#ff9632',
          emissiveIntensity: 2.6,
          roughness: 0.24,
        });
        this.lanternFlameMats.push(flameMat);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.scale.set(0.85, 1.35, 0.85);
        flame.position.set(0, flameY, 0);
        pGroup.add(flame);

        const light = new THREE.PointLight('#ffa040', 0, 12.0, 1.42);
        light.position.set(0, flameY + 0.03, 0.05);
        light.userData.baseIntensity = spec.lightPower;
        pGroup.add(light);
        this.lanternLights.push(light);

        this.pierGroups.push({ group: pGroup, baseX: spec.x, baseZ: spec.z, baseY: -0.22 });
        this.tripoHeroGroup.add(pGroup);
      }

      // --- B. Distant Backlit Coastal Basalt Headland (Asymmetric Right Promontory + 1 Far Left Sea Stack!) ---
      const rockMat = coastalRocks.material.clone();
      rockMat.roughness = 0.72;
      rockMat.envMapIntensity = 0.22;
      attachDreamcoreAtmosphere(rockMat, {
        fogColor: '#3a2030',
        fogDensity: 0.028,
        heightFogY: 2.0,
        heightFogStrength: 0.45,
        sunDir: [0.35, 0.082, -0.933],
        sunGlowColor: '#ff8e4c',
        sunGlowStrength: 0.56,
        rimColor: '#ffa664',
        rimStrength: 0.34,
        albedoScale: 0.32,
      });

      // Pushed far back into dreamy sea mist so only dramatic natural silhouettes emerge!
      const rockPlacements: Array<[number, number, number, number, number]> = [
        // Asymmetric right hazy Malibu headland promontory
        [15.2, -18.5, 6.2, 0.44, -0.6],
        [19.4, -22.2, 8.0, 0.50, -1.7],
        [12.4, -23.8, 5.2, 0.38, 1.2],
        [23.5, -17.0, 7.2, 0.46, 2.5],
        // One distant misty basalt sea stack far left to balance the horizon without symmetry
        [-16.8, -22.0, 5.8, 0.44, 0.8],
        [-21.2, -26.5, 6.8, 0.48, 2.1],
      ];

      const rockInst = new THREE.InstancedMesh(
        coastalRocks.geometry,
        rockMat,
        rockPlacements.length
      );
      rockPlacements.forEach(([x, z, w, yRatio, rotY], i) => {
        dummy.position.set(x, -0.45, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(w, w * yRatio, w * 0.86);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      this.tripoHeadlandGroup.add(rockInst);

      // --- C. Backlit Silhouetted California Coastal Palms on the Distant Right Headland ---
      const palmMat = coastalPalm.material.clone();
      palmMat.roughness = 0.76;
      palmMat.envMapIntensity = 0.20;
      attachDreamcoreAtmosphere(palmMat, {
        fogColor: '#3a2030',
        fogDensity: 0.028,
        heightFogY: 2.6,
        heightFogStrength: 0.42,
        sunDir: [0.35, 0.082, -0.933],
        sunGlowColor: '#ff9652',
        sunGlowStrength: 0.58,
        rimColor: '#ffb874',
        rimStrength: 0.38,
        albedoScale: 0.26,
        windTimeUniform: this.windUniform,
        windAmp: 0.03,
      });

      // Only 4 palms clustered organically on the distant right headland — leaving the vast 3D ocean open!
      const palmPlacements: Array<[number, number, number, number]> = [
        [15.8, -19.2, 11.4, -0.8],
        [18.8, -21.8, 12.6, -2.1],
        [13.8, -23.4, 10.2, 1.3],
        [21.5, -18.5, 11.0, -1.5],
      ];

      const palmInst = new THREE.InstancedMesh(
        coastalPalm.geometry,
        palmMat,
        palmPlacements.length
      );
      palmPlacements.forEach(([x, z, h, rotY], i) => {
        dummy.position.set(x, 0.4, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(h, h, h);
        dummy.updateMatrix();
        palmInst.setMatrixAt(i, dummy.matrix);
      });
      palmInst.instanceMatrix.needsUpdate = true;
      this.tripoHeadlandGroup.add(palmInst);

      this.assetsReady = true;
    } catch (err) {
      console.error('[MalibuMirrorSeaWorld] Failed to load Tripo GLB models:', err);
    }
  }

  public isReady(): boolean {
    return this.assetsReady;
  }

  public getMood(): DreamworldMood {
    return DREAMWORLD_MOODS['malibu-sunset'];
  }

  public update(ctx: DreamworldUpdateContext): void {
    const { elapsed, blend, audioEnergy, qualityScale } = ctx;
    this.root.visible = blend > 0.004;
    if (!this.root.visible) return;

    const ease = smoothstep01(blend);
    const e = Math.max(0, Math.min(1, audioEnergy));

    this.ocean.update(elapsed, ease, e, qualityScale);
    this.ocean.oceanMesh.position.y = THREE.MathUtils.lerp(-0.18, 0.0, ease);

    const riseY = THREE.MathUtils.lerp(-0.6, 0.0, ease);
    this.dockGroup.position.y = riseY;
    this.dockGroup.visible = ease > 0.04;
    this.tripoHeroGroup.position.y = riseY;
    this.tripoHeroGroup.visible = ease > 0.05;
    this.tripoHeadlandGroup.position.y = riseY;
    this.tripoHeadlandGroup.visible = ease > 0.05;

    this.windUniform.value = elapsed;

    // Gentle ocean-wave micro-sway on the wooden pier lanterns synced with WaterThreeJS wave height!
    for (const p of this.pierGroups) {
      const waveH = this.ocean.sampleWaveHeight(p.baseX, p.baseZ, elapsed);
      p.group.rotation.z = waveH * 0.045;
      p.group.rotation.x = Math.sin(elapsed * 0.9 + p.baseX) * 0.012;
    }

    this.lanternLights.forEach((light, i) => {
      const base = (light.userData.baseIntensity as number) || 2.4;
      const flicker =
        1.0 + Math.sin(elapsed * 5.6 + i * 2.3) * 0.07 + Math.cos(elapsed * 10.4 + i) * 0.05;
      light.intensity = base * ease * flicker;
    });
    this.lanternFlameMats.forEach((mat, i) => {
      mat.emissiveIntensity = (2.5 + Math.sin(elapsed * 5.2 + i) * 0.24) * ease;
    });

    for (const m of this.mistPlanes) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 3.0;
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = m.baseOpacity * ease;
    }

    this.emberMat.opacity = (0.42 + e * 0.2) * ease;
    const activeCount = Math.floor(this.totalEmberCount * Math.max(0.45, qualityScale));
    this.emberPoints.geometry.setDrawRange(0, activeCount);
    const posAttr = this.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < activeCount; i++) {
      const bx = this.emberBasePos[i * 3];
      const by = this.emberBasePos[i * 3 + 1];
      const bz = this.emberBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.34 + i * 0.85) * 0.55,
        by + Math.cos(elapsed * 0.28 + i * 1.1) * 0.32,
        bz + Math.sin(elapsed * 0.24 + i * 0.65) * 0.42
      );
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    disposeSubtree(this.root);
  }
}
