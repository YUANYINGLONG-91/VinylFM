import * as THREE from 'three';
import { createContactShadowDisk } from './CinematicBokehDome';

export interface MinimalistSanctuaryPlinthOptions {
  stoneColor: string;
  stoneRoughness?: number;
  stoneMetalness?: number;
  capColor: string;
  capRoughness?: number;
  rimColor: string;
  rimRoughness?: number;
  rimMetalness?: number;
  shadowOpacity?: number;
}

/**
 * Shared minimalist circular floating sanctuary plinth matching MalibuMirrorSeaWorld's
 * exact architectural metrics (r = 4.55, top flush at y = 0 with credenza legs).
 */
export function createMinimalistSanctuaryPlinth(
  opts: MinimalistSanctuaryPlinthOptions
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'minimalist-sanctuary-plinth';

  const stoneMat = new THREE.MeshStandardMaterial({
    color: opts.stoneColor,
    roughness: opts.stoneRoughness ?? 0.36,
    metalness: opts.stoneMetalness ?? 0.16,
    envMapIntensity: 0.85,
  });

  const capMat = new THREE.MeshStandardMaterial({
    color: opts.capColor,
    roughness: opts.capRoughness ?? 0.42,
    metalness: 0.10,
    envMapIntensity: 0.78,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: opts.rimColor,
    roughness: opts.rimRoughness ?? 0.28,
    metalness: opts.rimMetalness ?? 0.88,
    envMapIntensity: 1.0,
  });

  // Tapered circular stone plinth anchored cleanly into ground / lake / ocean
  const baseStone = new THREE.Mesh(
    new THREE.CylinderGeometry(4.55, 5.05, 0.76, 64),
    stoneMat
  );
  baseStone.position.set(0, -0.39, 0.05);
  baseStone.receiveShadow = true;
  group.add(baseStone);

  // Honed inset top stone cap flush right beneath the walnut credenza & speaker stands
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(4.44, 4.46, 0.024, 64),
    capMat
  );
  topCap.position.set(0, -0.015, 0.05);
  topCap.receiveShadow = true;
  group.add(topCap);

  // Razor-clean metallic inlay ring framing the sanctuary perimeter
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.50, 0.020, 12, 72),
    rimMat
  );
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.set(0, -0.010, 0.05);
  group.add(rimRing);

  // Soft contact AO grounding shadow right beneath the credenza & monitor speakers
  const shadow = createContactShadowDisk(8.2, 3.3, opts.shadowOpacity ?? 0.70);
  shadow.position.set(0, 0.002, 0.05);
  group.add(shadow);

  return group;
}
