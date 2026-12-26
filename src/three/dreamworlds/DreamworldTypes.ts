import * as THREE from 'three';
import type { RoomAmbianceMode } from '../../types/album';

export type StageEnvironmentMode = 'dreamworld' | 'obsidian';

export interface DreamworldMood {
  fogColor: string;
  fogNear: number;
  fogFar: number;
  exposure: number;
  envIntensity?: number;
  keyPos?: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;
  stageColor: string;
  stageIntensity: number;
  bloomStrength: number;
  backdropVeilTint: string;
  backdropVeilStrength: number;
}

export interface CustomMediaFeed {
  texA: THREE.Texture;
  texB: THREE.Texture;
  deckBlend: number;
  isVideo: boolean;
  tintHex: string;
  rainOverlay: boolean;
}

export interface DreamworldUpdateContext {
  dt: number;
  elapsed: number;
  blend: number; // 0..1 smooth visibility & morph factor
  audioEnergy: number; // 0..1 live audio energy
  qualityScale: number; // 1.0 = ultra, 0.55 = balanced
  customMedia?: CustomMediaFeed | null;
}

export interface IDreamworldScene {
  readonly id: RoomAmbianceMode;
  readonly root: THREE.Group;
  isReady?(): boolean;
  getMood(customTintHex?: string): DreamworldMood;
  update(ctx: DreamworldUpdateContext): void;
  dispose(): void;
}

export const DREAMWORLD_MOODS: Record<Exclude<RoomAmbianceMode, 'custom'>, DreamworldMood> = {
  'kyoto-sunny': {
    fogColor: '#1a3326',
    fogNear: 10.5,
    fogFar: 42,
    exposure: 1.0,
    envIntensity: 0.34,
    keyPos: [5.4, 8.2, -2.5],
    hemiSky: '#c6edd0',
    hemiGround: '#16281a',
    hemiIntensity: 0.56,
    keyColor: '#ffebb6',
    keyIntensity: 2.1,
    rimColor: '#76dca6',
    rimIntensity: 1.15,
    stageColor: '#ffe4b5',
    stageIntensity: 1.55,
    bloomStrength: 0.26,
    backdropVeilTint: '#11241a',
    backdropVeilStrength: 0.42,
  },
  'malibu-sunset': {
    fogColor: '#3a2232',
    fogNear: 16.0,
    fogFar: 62,
    exposure: 1.0,
    envIntensity: 0.34,
    keyPos: [4.6, 3.6, -7.8],
    hemiSky: '#ffbe94',
    hemiGround: '#1e1320',
    hemiIntensity: 0.52,
    keyColor: '#ffc278',
    keyIntensity: 2.05,
    rimColor: '#e688be',
    rimIntensity: 1.25,
    stageColor: '#ffd9aa',
    stageIntensity: 1.62,
    bloomStrength: 0.28,
    backdropVeilTint: '#251424',
    backdropVeilStrength: 0.36,
  },
  'tokyo-rain': {
    fogColor: '#091426',
    fogNear: 12.5,
    fogFar: 52,
    exposure: 0.99,
    envIntensity: 0.16,
    keyPos: [4.8, 7.6, -4.5],
    hemiSky: '#5680c4',
    hemiGround: '#0a101c',
    hemiIntensity: 0.38,
    keyColor: '#8eb6fa',
    keyIntensity: 1.22,
    rimColor: '#ff7e3a',
    rimIntensity: 1.5,
    stageColor: '#ffd096',
    stageIntensity: 1.78,
    bloomStrength: 0.3,
    backdropVeilTint: '#081020',
    backdropVeilStrength: 0.38,
  },
  'nordic-cabin': {
    fogColor: '#091b2c',
    fogNear: 11.5,
    fogFar: 46,
    exposure: 0.99,
    envIntensity: 0.18,
    keyPos: [2.4, 8.8, -4.2],
    hemiSky: '#68e4be',
    hemiGround: '#0e1b2c',
    hemiIntensity: 0.44,
    keyColor: '#b8dcff',
    keyIntensity: 1.32,
    rimColor: '#3eeab2',
    rimIntensity: 1.45,
    stageColor: '#ffc282',
    stageIntensity: 1.76,
    bloomStrength: 0.29,
    backdropVeilTint: '#071422',
    backdropVeilStrength: 0.36,
  },
  'neon-bar': {
    fogColor: '#110720',
    fogNear: 10.5,
    fogFar: 42,
    exposure: 0.99,
    envIntensity: 0.14,
    keyPos: [-4.4, 6.2, -3.5],
    hemiSky: '#b87cf8',
    hemiGround: '#081022',
    hemiIntensity: 0.36,
    keyColor: '#e8a8ff',
    keyIntensity: 1.18,
    rimColor: '#22d8f2',
    rimIntensity: 1.95,
    stageColor: '#f6c8ff',
    stageIntensity: 1.82,
    bloomStrength: 0.28,
    backdropVeilTint: '#0d061c',
    backdropVeilStrength: 0.38,
  },
};

export function buildCustomDreamworldMood(tintHex = '#d4a373'): DreamworldMood {
  const tint = new THREE.Color(tintHex || '#d4a373');
  const darkFog = tint.clone().multiplyScalar(0.14).add(new THREE.Color('#09080c'));
  const veil = darkFog.clone().multiplyScalar(0.75);
  const sky = tint.clone().lerp(new THREE.Color('#fff1dc'), 0.45);
  const rim = tint.clone().lerp(new THREE.Color('#9ec5ff'), 0.3);

  return {
    fogColor: `#${darkFog.getHexString()}`,
    fogNear: 18,
    fogFar: 66,
    exposure: 0.98,
    hemiSky: `#${sky.getHexString()}`,
    hemiGround: '#141115',
    hemiIntensity: 0.5,
    keyColor: '#ffebd4',
    keyIntensity: 1.55,
    rimColor: `#${rim.getHexString()}`,
    rimIntensity: 1.15,
    stageColor: '#ffe2be',
    stageIntensity: 1.42,
    bloomStrength: 0.28,
    backdropVeilTint: `#${veil.getHexString()}`,
    backdropVeilStrength: 0.36,
  };
}
