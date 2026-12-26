import * as THREE from 'three';

export interface DreamcoreAtmosphereOptions {
  /** Base exponential aerial-perspective mist color */
  fogColor: string;
  /** World-space exponential distance mist density (0.015 .. 0.055) */
  fogDensity?: number;
  /** Altitude below which velvety low-lying ground/sea mist accumulates */
  heightFogY?: number;
  /** Strength of height-based ground mist (0 .. 0.85) */
  heightFogStrength?: number;
  /** Directional light/sun/moon vector for Mie aerial haze & backlit rim */
  sunDir?: [number, number, number];
  /** Warm/tinted Mie aerial glow & rim color */
  sunGlowColor?: string;
  /** Mie atmospheric in-scattering intensity (0 .. 0.8) */
  sunGlowStrength?: number;
  /** Soft Fresnel silhouette rim color (helps separate 3D forms from fog) */
  rimColor?: string;
  /** Rim strength (0 .. 0.8) */
  rimStrength?: number;
  /** Optional backlit subsurface scattering (e.g. emerald sunlit bamboo leaves!) */
  sssColor?: string;
  sssStrength?: number;
  /** Optional wet noir darkening multiplier (e.g. 0.42 for cyber brutalist rain concrete) */
  albedoScale?: number;
  /** Optional glowing procedural vertical neon window slits (cyber buildings) */
  cyberWindows?: boolean;
  /** Optional animated foliage GPU wind sway uniform */
  windTimeUniform?: { value: number };
  windAmp?: number;
  /** Optional Tokyo Tower landmark warm orange-white illumination bands */
  tokyoTowerBands?: boolean;
}

/**
 * Unified Dreamcore Atmospheric & Material Enhancement Hook:
 * Safely injects exponential aerial perspective, world-space low-altitude height mist,
 * directional Mie scattering, backlit SSS, Fresnel rim separation, wet noir concrete toning,
 * and optional GPU foliage wind sway into any Three.js MeshStandardMaterial in a single
 * `onBeforeCompile` pass (guaranteeing hooks never overwrite each other).
 */
export function attachDreamcoreAtmosphere(
  material: THREE.MeshStandardMaterial,
  opts: DreamcoreAtmosphereOptions
): void {
  const fogCol = new THREE.Color(opts.fogColor);
  const sunCol = new THREE.Color(opts.sunGlowColor ?? opts.fogColor);
  const rimCol = new THREE.Color(opts.rimColor ?? '#ffffff');
  const sssCol = new THREE.Color(opts.sssColor ?? '#44cc66');
  const sunVec = new THREE.Vector3(...(opts.sunDir ?? [0.35, 0.32, -0.88])).normalize();

  const fogDensity = opts.fogDensity ?? 0.028;
  const heightFogY = opts.heightFogY ?? 2.6;
  const heightFogStrength = opts.heightFogStrength ?? 0.36;
  const sunGlowStrength = opts.sunGlowStrength ?? 0.34;
  const rimStrength = opts.rimStrength ?? 0.22;
  const sssStrength = opts.sssStrength ?? 0.0;
  const albedoScale = opts.albedoScale ?? 1.0;
  const useWind = Boolean(opts.windTimeUniform);
  const windAmp = opts.windAmp ?? 0.025;
  const useCyberWindows = Boolean(opts.cyberWindows);
  const useTokyoBands = Boolean(opts.tokyoTowerBands);

  const cacheKey = [
    'dream-atmo-v2',
    fogCol.getHexString(),
    fogDensity.toFixed(3),
    heightFogStrength.toFixed(2),
    sssStrength.toFixed(2),
    albedoScale.toFixed(2),
    useWind ? 'W' : '',
    useCyberWindows ? 'C' : '',
    useTokyoBands ? 'T' : '',
  ].join('-');

  material.customProgramCacheKey = () => cacheKey;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAtmoFogColor = { value: fogCol };
    shader.uniforms.uAtmoFogDensity = { value: fogDensity };
    shader.uniforms.uAtmoHeightFogY = { value: heightFogY };
    shader.uniforms.uAtmoHeightFogStrength = { value: heightFogStrength };
    shader.uniforms.uAtmoSunDir = { value: sunVec };
    shader.uniforms.uAtmoSunColor = { value: sunCol };
    shader.uniforms.uAtmoSunGlow = { value: sunGlowStrength };
    shader.uniforms.uAtmoRimColor = { value: rimCol };
    shader.uniforms.uAtmoRimStrength = { value: rimStrength };
    shader.uniforms.uAtmoSssColor = { value: sssCol };
    shader.uniforms.uAtmoSssStrength = { value: sssStrength };
    shader.uniforms.uAtmoAlbedoScale = { value: albedoScale };
    if (opts.windTimeUniform) {
      shader.uniforms.uWindTime = opts.windTimeUniform;
      shader.uniforms.uWindAmp = { value: windAmp };
    }

    // --- Vertex Shader: pass world position, world normal & optional GPU wind sway ---
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vAtmoWorldPos;
      varying vec3 vAtmoWorldNormal;
      varying float vAtmoLocalY;
      ${useWind ? 'uniform float uWindTime;\nuniform float uWindAmp;' : ''}`
    );

    if (useWind) {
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
    }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vAtmoLocalY = position.y;
      #ifdef USE_INSTANCING
        vec4 atmoWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vAtmoWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
      #else
        vec4 atmoWp = modelMatrix * vec4(transformed, 1.0);
        vAtmoWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
      #endif
      vAtmoWorldPos = atmoWp.xyz;`
    );

    // --- Fragment Shader: albedo calibration, SSS, cyber windows / tower bands, height fog & Mie haze ---
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vAtmoWorldPos;
      varying vec3 vAtmoWorldNormal;
      varying float vAtmoLocalY;
      uniform vec3 uAtmoFogColor;
      uniform float uAtmoFogDensity;
      uniform float uAtmoHeightFogY;
      uniform float uAtmoHeightFogStrength;
      uniform vec3 uAtmoSunDir;
      uniform vec3 uAtmoSunColor;
      uniform float uAtmoSunGlow;
      uniform vec3 uAtmoRimColor;
      uniform float uAtmoRimStrength;
      uniform vec3 uAtmoSssColor;
      uniform float uAtmoSssStrength;
      uniform float uAtmoAlbedoScale;
      float atmoHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }`
    );

    if (albedoScale !== 1.0) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        diffuseColor.rgb *= uAtmoAlbedoScale;`
      );
    }

    const extraEmissiveCode = [
      useCyberWindows
        ? `
        // Wet noir brutalist glowing micro-window slits & cyan/magenta architectural neon strips
        {
          vec3 wn = normalize(vAtmoWorldNormal);
          if (abs(wn.y) < 0.65) {
            float wallU = abs(wn.x) > 0.5 ? vAtmoWorldPos.z : vAtmoWorldPos.x;
            vec2 g = vec2(wallU * 2.2, vAtmoWorldPos.y * 1.85);
            vec2 cid = floor(g);
            vec2 cf = fract(g);
            float slit = step(0.18, cf.x) * step(cf.x, 0.82) * step(0.36, cf.y) * step(cf.y, 0.64);
            float r1 = atmoHash(cid);
            float r2 = atmoHash(cid + 31.7);
            float lit = step(0.76, r1) * slit * smoothstep(0.6, 2.8, vAtmoWorldPos.y);
            vec3 winCol = mix(vec3(0.16, 0.88, 1.0), vec3(1.0, 0.28, 0.86), step(0.52, r2));
            winCol = mix(winCol, vec3(1.0, 0.72, 0.34), step(0.84, r2));
            gl_FragColor.rgb += winCol * lit * 0.72;
          }
        }`
        : '',
      useTokyoBands
        ? `
        // Iconic Tokyo Tower warm Landmark Light illumination bands (observation decks + vertical amber truss glow)
        {
          float h = clamp(vAtmoLocalY, 0.0, 1.0);
          float mainDeck = exp(-pow((h - 0.45) / 0.055, 2.0));
          float topDeck = exp(-pow((h - 0.74) / 0.038, 2.0));
          float spireGlow = smoothstep(0.76, 0.96, h) * 0.48;
          float trussUplight = smoothstep(0.10, 0.48, h) * (1.0 - smoothstep(0.52, 0.86, h)) * 0.42;
          vec3 landmarkAmber = vec3(1.0, 0.46, 0.14);
          vec3 deckWhite = vec3(1.0, 0.84, 0.62);
          gl_FragColor.rgb += landmarkAmber * (trussUplight + spireGlow) + deckWhite * (mainDeck * 0.95 + topDeck * 1.1);
        }`
        : '',
    ].join('\n');

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `{
        vec3 atmoV = normalize(cameraPosition - vAtmoWorldPos);
        vec3 atmoN = normalize(vAtmoWorldNormal);
        float atmoDist = length(cameraPosition - vAtmoWorldPos);

        // 1. Backlit subsurface scattering (e.g. sunlight glowing through emerald bamboo leaves)
        if (uAtmoSssStrength > 0.001) {
          float backDot = pow(clamp(dot(atmoV, -uAtmoSunDir), 0.0, 1.0), 3.0);
          float wrap = clamp(0.35 + 0.65 * (1.0 - abs(dot(atmoN, atmoV))), 0.0, 1.0);
          gl_FragColor.rgb += uAtmoSssColor * (backDot * 0.75 + wrap * 0.35) * uAtmoSssStrength;
        }

        // 2. Subtle atmospheric Fresnel rim light to sculpt 3D silhouettes cleanly out of mist
        if (uAtmoRimStrength > 0.001) {
          float fres = pow(1.0 - clamp(abs(dot(atmoN, atmoV)), 0.0, 1.0), 3.0);
          float sunSide = 0.45 + 0.55 * clamp(dot(atmoN, uAtmoSunDir) * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor.rgb += uAtmoRimColor * fres * sunSide * uAtmoRimStrength;
        }

        ${extraEmissiveCode}

        // 3. Exponential aerial perspective + low-lying height mist + directional Mie sun haze
        float distAmt = 1.0 - exp(-pow(max(0.0, atmoDist - 5.2) * uAtmoFogDensity, 1.32));
        float hMist = exp(-max(0.0, vAtmoWorldPos.y - 0.1) / max(0.4, uAtmoHeightFogY))
                    * smoothstep(5.0, 15.0, atmoDist) * uAtmoHeightFogStrength;
        float totalFog = clamp(distAmt + hMist * (1.0 - distAmt * 0.65), 0.0, 0.94);

        float mieDot = pow(clamp(dot(-atmoV, uAtmoSunDir), 0.0, 1.0), 4.2);
        vec3 mistTarget = mix(uAtmoFogColor, uAtmoSunColor, clamp(mieDot * uAtmoSunGlow, 0.0, 0.72));

        gl_FragColor.rgb = mix(gl_FragColor.rgb, mistTarget, totalFog);
      }`
    );
  };

  material.needsUpdate = true;
}
