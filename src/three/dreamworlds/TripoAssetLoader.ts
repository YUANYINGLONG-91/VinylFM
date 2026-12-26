import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export const SAFE_HDR_MIRROR_SHADER = {
  name: 'SafeHdrMirrorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    void main() {
      vec4 base = texture2DProj( tDiffuse, vUv );
      vec3 safe = max( base.rgb, vec3( 0.0 ) );
      safe = safe / ( vec3( 1.0 ) + safe );
      vec3 col = clamp( safe * color * 1.45, vec3( 0.0 ), vec3( 0.68 ) );
      gl_FragColor = vec4( col, 1.0 );
    }
  `,
};

/**
 * Creates an HDR-safe physical mirror Reflector that never triggers UnrealBloomPass white washout
 * and optionally hides heavy background instanced groups during the reflection sub-pass for 60 FPS.
 */
export function createSafeHdrReflector(
  geometry: THREE.BufferGeometry,
  colorHex: number,
  hiddenDuringReflection: THREE.Object3D[] = [],
  resolution = 384
): Reflector {
  const reflector = new Reflector(geometry, {
    clipBias: 0.004,
    textureWidth: resolution,
    textureHeight: resolution,
    color: colorHex,
    shader: SAFE_HDR_MIRROR_SHADER,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = -0.018;
  reflector.renderOrder = -4;
  reflector.visible = false;

  if (hiddenDuringReflection.length > 0) {
    const origBeforeRender = reflector.onBeforeRender;
    reflector.onBeforeRender = (renderer, scene, camera, geo, mat, group) => {
      const prevVis = hiddenDuringReflection.map((obj) => obj.visible);
      for (const obj of hiddenDuringReflection) {
        obj.visible = false;
      }
      origBeforeRender.call(reflector, renderer, scene, camera, geo, mat, group);
      hiddenDuringReflection.forEach((obj, idx) => {
        obj.visible = prevVis[idx];
      });
    };
  }

  return reflector;
}

export interface NormalizedTripoAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** Width/Height ratio along X after height normalization to 1.0 */
  aspectX: number;
  /** Depth/Height ratio along Z after height normalization to 1.0 */
  aspectZ: number;
  /** Original unscaled world dimensions from the GLB */
  rawSize: THREE.Vector3;
}

let sharedLoader: GLTFLoader | null = null;
const assetCache = new Map<string, Promise<NormalizedTripoAsset>>();

async function getLoader(): Promise<GLTFLoader> {
  if (!sharedLoader) {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    sharedLoader = loader;
  }
  return sharedLoader;
}

export function resolveDreamworldAssetUrl(fileName: string): string {
  const baseUrl =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return `${baseUrl}dreamworlds/${fileName}`;
}

/**
 * Loads a Tripo-generated compressed GLB (Meshopt + WebP + Quantization), bakes node transforms,
 * centers X/Z around 0, snaps bottom strictly to y = 0.0, and normalizes total height to 1.0 unit.
 * Cached by filename so switching scenes never re-downloads or re-decodes the binary mesh.
 */
export function loadNormalizedTripoGlb(fileName: string): Promise<NormalizedTripoAsset> {
  const existing = assetCache.get(fileName);
  if (existing) return existing;

  const task = (async (): Promise<NormalizedTripoAsset> => {
    const loader = await getLoader();
    const url = resolveDreamworldAssetUrl(fileName);
    const gltf = await loader.loadAsync(url);

    gltf.scene.updateMatrixWorld(true);

    let targetMesh: THREE.Mesh | null = null;
    gltf.scene.traverse((obj) => {
      if (!targetMesh && (obj as THREE.Mesh).isMesh) {
        targetMesh = obj as THREE.Mesh;
      }
    });

    if (!targetMesh) {
      throw new Error(`[TripoAssetLoader] No mesh found inside ${fileName}`);
    }

    const mesh = targetMesh as THREE.Mesh;
    const bakedGeo = mesh.geometry.clone();
    bakedGeo.applyMatrix4(mesh.matrixWorld);
    bakedGeo.computeBoundingBox();

    const bbox = bakedGeo.boundingBox!;
    const rawSize = new THREE.Vector3();
    const center = new THREE.Vector3();
    bbox.getSize(rawSize);
    bbox.getCenter(center);

    const safeHeight = Math.max(0.0001, rawSize.y);
    const invH = 1.0 / safeHeight;

    // Center XZ at origin and snap base strictly to y = 0.0, then normalize height to 1.0 meter
    bakedGeo.translate(-center.x, -bbox.min.y, -center.z);
    bakedGeo.scale(invH, invH, invH);
    bakedGeo.computeBoundingBox();
    bakedGeo.computeBoundingSphere();

    // Clone & calibrate Tripo PBR material for ACES Filmic + PMREM listening-room lighting
    const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let material: THREE.MeshStandardMaterial;
    if (rawMat instanceof THREE.MeshStandardMaterial) {
      material = rawMat.clone();
    } else {
      material = new THREE.MeshStandardMaterial({ color: '#8a9486', roughness: 0.78, metalness: 0.02 });
    }

    if (material.map) {
      material.map.colorSpace = THREE.SRGBColorSpace;
      material.map.anisotropy = 8;
      material.map.needsUpdate = true;
    }
    if (material.normalMap) {
      material.normalMap.anisotropy = 8;
    }
    if (material.roughnessMap) {
      material.roughnessMap.anisotropy = 4;
    }
    material.envMapIntensity = 0.85;
    material.needsUpdate = true;

    return {
      geometry: bakedGeo,
      material,
      aspectX: rawSize.x / safeHeight,
      aspectZ: rawSize.z / safeHeight,
      rawSize,
    };
  })();

  assetCache.set(fileName, task);
  return task;
}

/**
 * Injects gentle organic GPU breeze sway into any height-normalized (y in [0..1]) Tripo foliage material.
 */
export function attachFoliageWindSway(
  material: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  swayStrength = 0.032
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uWindAmp = { value: swayStrength };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>\nuniform float uWindTime;\nuniform float uWindAmp;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float hFrac = clamp(position.y, 0.0, 1.0);
      #ifdef USE_INSTANCING
        vec2 seedXZ = instanceMatrix[3].xz;
      #else
        vec2 seedXZ = vec2(0.0);
      #endif
      float wPhase = uWindTime * 0.92 + seedXZ.x * 0.31 + seedXZ.y * 0.24;
      transformed.x += sin(wPhase) * uWindAmp * hFrac * hFrac;
      transformed.z += cos(wPhase * 0.78 + 1.4) * uWindAmp * 0.62 * hFrac * hFrac;`
    );
  };
  material.needsUpdate = true;
}
