import * as THREE from 'three';
import type { RoomAmbianceMode } from '../../types/album';

export type StageEnvironmentMode = 'dreamworld' | 'obsidian';

export interface DreamworldMood {
  fogColor: string;
  fogNear: number;
  fogFar: number;
  exposure: number;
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
    fogColor: '#1d3627',
    fogNear: 9.5,
    fogFar: 36,
    exposure: 1.0,
    hemiSky: '#c7edd0',
    hemiGround: '#1a2c1d',
    hemiIntensity: 0.64,
    keyColor: '#ffebb8',
    keyIntensity: 2.0,
    rimColor: '#76dca6',
    rimIntensity: 1.05,
    stageColor: '#ffe4b5',
    stageIntensity: 1.38,
    bloomStrength: 0.26,
    backdropVeilTint: '#11241a',
    backdropVeilStrength: 0.42,
  },
  'malibu-sunset': {
    fogColor: '#3d2232',
    fogNear: 11.5,
    fogFar: 42,
    exposure: 0.98,
    hemiSky: '#ffc299',
    hemiGround: '#291726',
    hemiIntensity: 0.62,
    keyColor: '#ffc47e',
    keyIntensity: 1.92,
    rimColor: '#e28cc2',
    rimIntensity: 1.15,
    stageColor: '#ffd7a6',
    stageIntensity: 1.36,
    bloomStrength: 0.27,
    backdropVeilTint: '#251424',
    backdropVeilStrength: 0.4,
  },
  'tokyo-rain': {
    fogColor: '#0c182c',
    fogNear: 10.5,
    fogFar: 40,
    exposure: 0.99,
    hemiSky: '#6e96d4',
    hemiGround: '#101828',
    hemiIntensity: 0.5,
    keyColor: '#98befa',
    keyIntensity: 1.36,
    rimColor: '#ff8240',
    rimIntensity: 1.4,
    stageColor: '#ffca88',
    stageIntensity: 1.48,
    bloomStrength: 0.3,
    backdropVeilTint: '#091224',
    backdropVeilStrength: 0.38,
  },
  'nordic-cabin': {
    fogColor: '#0c2032',
    fogNear: 10.5,
    fogFar: 38,
    exposure: 0.99,
    hemiSky: '#74ecc6',
    hemiGround: '#162538',
    hemiIntensity: 0.56,
    keyColor: '#c4e2ff',
    keyIntensity: 1.44,
    rimColor: '#44ebb2',
    rimIntensity: 1.3,
    stageColor: '#ffbc78',
    stageIntensity: 1.54,
    bloomStrength: 0.28,
    backdropVeilTint: '#081726',
    backdropVeilStrength: 0.38,
  },
  'neon-bar': {
    fogColor: '#160a28',
    fogNear: 9.5,
    fogFar: 36,
    exposure: 0.98,
    hemiSky: '#cc90ff',
    hemiGround: '#0d162c',
    hemiIntensity: 0.52,
    keyColor: '#f4b8ff',
    keyIntensity: 1.42,
    rimColor: '#24d8f2',
    rimIntensity: 1.85,
    stageColor: '#f3beff',
    stageIntensity: 1.46,
    bloomStrength: 0.26,
    backdropVeilTint: '#0f0720',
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
