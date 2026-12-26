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
  /** Optional equirectangular cinema panorama texture for live PMREM physical environment reflections */
  getEnvironmentTexture?(): THREE.Texture | null;
  getMood(customTintHex?: string): DreamworldMood;
  update(ctx: DreamworldUpdateContext): void;
  dispose(): void;
}

export const DREAMWORLD_MOODS: Record<Exclude<RoomAmbianceMode, 'custom'>, DreamworldMood> = {
  'kyoto-sunny': {
    fogColor: '#162c22',
    fogNear: 14.0,
    fogFar: 58,
    exposure: 0.99,
    envIntensity: 0.72,
    keyPos: [5.2, 8.0, -2.0],
    hemiSky: '#c6edd4',
    hemiGround: '#102218',
    hemiIntensity: 0.48,
    keyColor: '#ffe8b8',
    keyIntensity: 1.85,
    rimColor: '#88e0b0',
    rimIntensity: 1.05,
    stageColor: '#ffe4b8',
    stageIntensity: 1.48,
    bloomStrength: 0.24,
    backdropVeilTint: '#0e2018',
    backdropVeilStrength: 0.36,
  },
  'malibu-sunset': {
    fogColor: '#251828',
    fogNear: 16.0,
    fogFar: 66,
    exposure: 0.98,
    envIntensity: 0.76,
    keyPos: [4.8, 3.8, -7.2],
    hemiSky: '#f4b08e',
    hemiGround: '#18101c',
    hemiIntensity: 0.44,
    keyColor: '#ffbc78',
    keyIntensity: 1.82,
    rimColor: '#e084b8',
    rimIntensity: 1.15,
    stageColor: '#ffd9aa',
    stageIntensity: 1.52,
    bloomStrength: 0.26,
    backdropVeilTint: '#1b1120',
    backdropVeilStrength: 0.34,
  },
  'tokyo-rain': {
    fogColor: '#091322',
    fogNear: 14.0,
    fogFar: 56,
    exposure: 0.98,
    envIntensity: 0.66,
    keyPos: [4.6, 7.2, -4.0],
    hemiSky: '#5882c8',
    hemiGround: '#0a0f1b',
    hemiIntensity: 0.38,
    keyColor: '#90b6f8',
    keyIntensity: 1.25,
    rimColor: '#ff8240',
    rimIntensity: 1.38,
    stageColor: '#ffd29a',
    stageIntensity: 1.62,
    bloomStrength: 0.27,
    backdropVeilTint: '#070f1d',
    backdropVeilStrength: 0.34,
  },
  'nordic-cabin': {
    fogColor: '#081828',
    fogNear: 14.0,
    fogFar: 56,
    exposure: 0.98,
    envIntensity: 0.68,
    keyPos: [2.2, 8.6, -4.0],
    hemiSky: '#66e2bc',
    hemiGround: '#0d192a',
    hemiIntensity: 0.42,
    keyColor: '#b8dcff',
    keyIntensity: 1.28,
    rimColor: '#42e8b4',
    rimIntensity: 1.35,
    stageColor: '#ffc688',
    stageIntensity: 1.60,
    bloomStrength: 0.26,
    backdropVeilTint: '#071422',
    backdropVeilStrength: 0.34,
  },
  'neon-bar': {
    fogColor: '#0f081e',
    fogNear: 12.0,
    fogFar: 50,
    exposure: 0.98,
    envIntensity: 0.62,
    keyPos: [-4.2, 6.0, -3.5],
    hemiSky: '#b478f6',
    hemiGround: '#080e1e',
    hemiIntensity: 0.34,
    keyColor: '#e4a6ff',
    keyIntensity: 1.18,
    rimColor: '#22d8f2',
    rimIntensity: 1.72,
    stageColor: '#f6ccff',
    stageIntensity: 1.62,
    bloomStrength: 0.26,
    backdropVeilTint: '#0b0618',
    backdropVeilStrength: 0.34,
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
