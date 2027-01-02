import * as THREE from 'three';

export function resolveDreamworldAssetUrl(fileName: string): string {
  const baseUrl =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return `${baseUrl}dreamworlds/${fileName}`;
}

const sharedTextureLoader = new THREE.TextureLoader();
const envTexCache = new Map<string, Promise<THREE.Texture>>();

/**
 * Loads and caches a cinematic panoramic environment texture (`public/dreamworlds/<fileName>`),
 * used simultaneously by the 50mm f/1.4 Optical Bokeh Sky Dome AND real-time PMREM IBL reflections!
 */
export function loadDreamworldEnvTexture(fileName: string): Promise<THREE.Texture> {
  const cached = envTexCache.get(fileName);
  if (cached) return cached;

  const task = new Promise<THREE.Texture>((resolve, reject) => {
    const url = resolveDreamworldAssetUrl(fileName);
    sharedTextureLoader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });

  envTexCache.set(fileName, task);
  return task;
}

const BOKEH_DOME_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 50mm f/1.4 Cinema Optical Bokeh Environment Dome:
 * - Projects our bespoke 16:9 fine-art cinema panorama at natural 1:1 proportions across the full
 *   front 220° viewing hemisphere (matching OrbitControls ±86° sweep with zero distortion or seams!).
 * - Runs a 13-tap Golden-Angle Spiral Optical Bokeh Blur (`uBlurRadius`) with specular highlight
 *   weighting so distant lights, sun specks & mist bloom into genuine creamy cinema bokeh orbs!
 * - Smoothly melts horizon & lower reflection hemisphere into volumetric atmospheric haze.
 */
const BOKEH_DOME_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uEnvMap;
  uniform float uHasMap;
  uniform float uTime;
  uniform float uBlend;
  uniform float uAudioEnergy;
  uniform float uBlurRadius;
  uniform float uExposure;
  uniform float uHorizonShift;
  uniform float uHemiSpan;
  uniform float uVertSpan;
  uniform vec3  uZenithColor;
  uniform vec3  uMistColor;
  uniform float uMistStrength;
  uniform vec3  uAccentGlow;
  uniform float uRearVeilStrength;
  varying vec3  vWorldDir;

  vec3 samplePano(vec2 uv) {
    // Mirrored horizontal wrap keeps rear blind spot continuous if user orbits deeply
    float uMir = 1.0 - abs(mod(uv.x, 2.0) - 1.0);
    float vClamp = clamp(uv.y, 0.015, 0.985);
    return texture2D(uEnvMap, vec2(clamp(uMir, 0.008, 0.992), vClamp)).rgb;
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec3 dir = normalize(vWorldDir);
    // Subtle organic cinema camera breathing drift
    float driftAz = sin(uTime * 0.085) * 0.010;
    float az = atan(dir.x, -dir.z) + driftAz;
    float elev = asin(clamp(dir.y, -1.0, 1.0));

    // Natural 1:1 cinema projection across front viewing hemisphere (hero center = u 0.5, horizon = v 0.5)
    float u = 0.5 + az / uHemiSpan;
    float v = 0.5 + (elev - uHorizonShift) / uVertSpan;
    vec3 skyFallback = mix(uMistColor, uZenithColor, smoothstep(0.0, 0.65, max(0.0, dir.y)));

    vec3 col;
    if (uHasMap > 0.5) {
      vec2 baseUv = vec2(u, v);
      vec3 sumCol = vec3(0.0);
      float sumW = 0.0;
      vec2 aspect = vec2(0.5625, 1.0); // 16:9 optical circular bokeh disc aspect

      // Soften extreme rear seam if orbit ever approaches the panorama wrap boundary (|u - 0.5| > 0.45)
      float edgeDist = abs(u - 0.5);
      float edgeBlurBoost = 1.0 + smoothstep(0.42, 0.52, edgeDist) * 1.4 * clamp(uRearVeilStrength / 0.72, 0.0, 1.0);
      float effBlur = uBlurRadius * edgeBlurBoost;

      vec3 c0 = samplePano(baseUv);
      sumCol += c0 * 1.1;
      sumW += 1.1;

      // 12 Fibonacci Golden-Angle Spiral Disc Bokeh taps (specular bokeh orb emphasis!)
      const float GOLDEN = 2.39996323;
      for (int i = 1; i <= 12; i++) {
        float fi = float(i);
        float rad = sqrt(fi / 12.0) * effBlur;
        float ang = fi * GOLDEN;
        vec2 off = vec2(cos(ang), sin(ang)) * rad * aspect;
        vec3 s = samplePano(baseUv + off);
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        float w = 1.0 + smoothstep(0.42, 0.92, lum) * 1.15;
        sumCol += s * w;
        sumW += w;
      }
      col = (sumCol / max(sumW, 0.001)) * uExposure;

      // Dissolve extreme rear mirror-wrap seam into velvety sky twilight so no V-crease ever appears
      float rearVeil = smoothstep(0.46, 0.56, edgeDist);
      col = mix(col, skyFallback, rearVeil * uRearVeilStrength);

      // Smoothly blend top pole into deep natural zenith color so zenith never pinches
      float topFade = smoothstep(0.84, 1.04, v);
      col = mix(col, uZenithColor, topFade);
    } else {
      col = skyFallback;
    }

    // Velvety atmospheric horizon mist veil seamlessly uniting 3D water/mirror ground & sky!
    float horizonBand = exp(-pow((dir.y - 0.015) / 0.14, 2.0));
    col = mix(col, uMistColor, horizonBand * uMistStrength);

    // Ground reflection depth below horizon
    col *= mix(0.48, 1.0, smoothstep(-0.26, 0.03, dir.y));

    // Subtle audio-reactive luminous horizon pulse
    col += uAccentGlow * horizonBand * (0.035 + uAudioEnergy * 0.055);

    // Strictly capped below 0.88 so real-time Reflector mirrors stay velvety & glare-free!
    col = min(col, vec3(0.88));
    gl_FragColor = vec4(col, uBlend);
  }
`;

export interface CinematicBokehDomeOptions {
  envFileName: string;
  /** Optical f/1.4 bokeh disc blur radius (0.008 = soft atmospheric, 0.022 = creamy city bokeh orbs) */
  blurRadius?: number;
  exposure?: number;
  horizonShift?: number;
  hemiSpan?: number;
  vertSpan?: number;
  zenithColor: string;
  mistColor: string;
  mistStrength?: number;
  accentGlow: string;
  /** Optional strength of the rear mirror-wrap twilight fade (default 0.72; set 0 for full crisp mirrored wrap) */
  rearVeilStrength?: number;
}

/**
 * Reusable 50mm f/1.4 Cinema Optical Bokeh Environment Dome + Live PMREM Texture Source.
 */
export class CinematicBokehDome {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  public isLoaded = false;
  public envTexture: THREE.Texture | null = null;
  private disposed = false;

  constructor(opts: CinematicBokehDomeOptions) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uEnvMap: { value: null },
        uHasMap: { value: 0 },
        uTime: { value: 0 },
        uBlend: { value: 0 },
        uAudioEnergy: { value: 0 },
        uBlurRadius: { value: opts.blurRadius ?? 0.014 },
        uExposure: { value: opts.exposure ?? 0.88 },
        uHorizonShift: { value: opts.horizonShift ?? -0.02 },
        uHemiSpan: { value: opts.hemiSpan ?? 2.85 },
        uVertSpan: { value: opts.vertSpan ?? 1.55 },
        uZenithColor: { value: new THREE.Color(opts.zenithColor) },
        uMistColor: { value: new THREE.Color(opts.mistColor) },
        uMistStrength: { value: opts.mistStrength ?? 0.30 },
        uAccentGlow: { value: new THREE.Color(opts.accentGlow) },
        uRearVeilStrength: { value: opts.rearVeilStrength ?? 0.72 },
      },
      vertexShader: BOKEH_DOME_VERT,
      fragmentShader: BOKEH_DOME_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(76, 56, 36), this.material);
    this.mesh.renderOrder = -15;

    void loadDreamworldEnvTexture(opts.envFileName)
      .then((tex) => {
        if (this.disposed) return;
        this.envTexture = tex;
        this.material.uniforms.uEnvMap.value = tex;
        this.material.uniforms.uHasMap.value = 1.0;
        this.isLoaded = true;
      })
      .catch((err) => {
        console.error(`[CinematicBokehDome] Failed to load ${opts.envFileName}:`, err);
        this.isLoaded = true;
      });
  }

  public update(elapsed: number, blend: number, audioEnergy: number): void {
    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uBlend.value = blend;
    this.material.uniforms.uAudioEnergy.value = audioEnergy;
  }

  public dispose(): void {
    this.disposed = true;
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Generates a soft physical radial Contact Ambient Occlusion shadow plane
 * to anchor the walnut credenza & speaker stands heavily onto mirror water / stone sanctuary decks.
 */
export function createContactShadowDisk(width = 8.4, depth = 3.4, opacity = 0.68): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  const mainGrad = ctx.createRadialGradient(256, 128, 18, 256, 128, 210);
  mainGrad.addColorStop(0, `rgba(0, 0, 0, ${opacity})`);
  mainGrad.addColorStop(0.55, `rgba(0, 0, 0, ${opacity * 0.56})`);
  mainGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = mainGrad;
  ctx.fillRect(0, 0, 512, 256);

  // Flanking left & right monitor speaker stand contact pools
  for (const sx of [56, 456]) {
    const spkGrad = ctx.createRadialGradient(sx, 128, 6, sx, 128, 44);
    spkGrad.addColorStop(0, `rgba(0, 0, 0, ${opacity * 0.85})`);
    spkGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spkGrad;
    ctx.fillRect(sx - 48, 80, 96, 96);
  }

  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 1,
  });
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0.002, 0.05);
  mesh.renderOrder = 2;
  return mesh;
}
