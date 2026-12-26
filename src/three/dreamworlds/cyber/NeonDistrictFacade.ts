/**
 * NEON//DISTRICT Procedural Cyberpunk Alley Facades, 3D Parallax Interior Windows & Kanji Signage (v7.1)
 *
 * Adapted & ported to VinylFM from:
 *   `achrefelouafi/CyberPunkProceduralBuildingsThreeJS` (NEON//DISTRICT) — MIT License
 *   https://github.com/achrefelouafi/CyberPunkProceduralBuildingsThreeJS
 *   Modules adapted: `materials.ts` (procedural wet concrete/panel/grime + 3D raymarched interior
 *   room windows `cpInterior` + neon flicker), `signs.ts` (Kanji blade signs, acrylic lightboxes,
 *   scrolling LED tickers, animated glitch ad screens, wall light spill), `hive.ts` (Kowloon megablock
 *   cantilevered modules, shop awnings, AC units, pipes, overhead power cables).
 */
import * as THREE from 'three';

const CJK_FONT = '"Yu Gothic", "Meiryo", "Microsoft YaHei", "Noto Sans JP", sans-serif';
const LAT_FONT = '"Segoe UI", "Orbitron", "Arial Black", sans-serif';
const FOG_HEX = '#130b24';

const CYBER_PALETTE = [
  'ff2a6d', // hot neon magenta-rose
  '05d9e8', // electric cyber cyan
  'ff6ec7', // synth pink
  'b967ff', // neon amethyst
  'ff9e3d', // warm izakaya amber
  '01cdfe', // blade runner ice-cyan
] as const;

const KANJI_SIGNS = [
  '電脳', '夢幻', '夜市', '酒場', '九龍', '極楽', 'ネオン', '東京',
  '新世界', '夜光', '喫茶', '音響', '未来', '満月', 'サイバー', '音楽',
];

const LAT_SIGNS = ['VINYL', 'HI-FI', '24H', 'SYNTH', 'NEON', 'BAR', 'DREAM', 'NIGHT'];

function isCJK(s: string): boolean {
  return /[\u3000-\u9fff\uff00-\uffef]/.test(s);
}

class SeededRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return a + Math.floor(this.next() * (b - a + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

// ---------------------------------------------------------------- Shared GLSL chunks from NEON//DISTRICT

const GLSL_NOISE = /* glsl */ `
  float cpHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float cpNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(cpHash(i), cpHash(i + vec3(1,0,0)), f.x), mix(cpHash(i + vec3(0,1,0)), cpHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(cpHash(i + vec3(0,0,1)), cpHash(i + vec3(1,0,1)), f.x), mix(cpHash(i + vec3(0,1,1)), cpHash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }
  float cpFbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) {
      s += a * cpNoise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return s;
  }
`;

const GLSL_FLICKER = /* glsl */ `
  float cpFlicker(float ch, float t) {
    if (ch < 0.5) return 1.0;
    float s = ch * 17.31;
    float n = fract(sin(floor(t * 22.0 + s) * 12.9898 + s) * 43758.5453);
    if (ch > 4.5) {
      float b = step(0.55, fract(sin(floor(t * 3.0 + s) * 78.233) * 43758.5453));
      return mix(0.15, step(0.3, n), b);
    }
    float burst = step(0.88, fract(sin(floor(t * 0.85 + s) * 78.233 + s) * 43758.5453));
    return mix(1.0, step(0.4, n) * 0.88 + 0.12, burst);
  }
`;

/** Exact 3D raymarched interior-room parallax shader ported from NEON//DISTRICT `materials.ts` */
const GLSL_INTERIOR = /* glsl */ `
  uniform float uTime;
  uniform float uLit;
  uniform float uRoomBright;
  vec3 cpH3(float n) {
    return fract(sin(vec3(n, n + 1.7, n + 3.1)) * vec3(43758.5453, 22578.1459, 19642.3490));
  }

  vec3 cpRoomLight(float seed, float style) {
    vec3 h = cpH3(seed * 7.13 + 1.0);
    vec3 c;
    if (style > 1.5 && style < 2.5) {
      c = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.92, 0.8), step(0.7, h.x));
      if (h.y > 0.86) c = vec3(0.25, 0.85, 1.0);
    } else if (style > 0.5 && style < 1.5) {
      c = h.x < 0.45 ? vec3(1.0, 0.88, 0.72) : (h.x < 0.75 ? vec3(0.28, 0.90, 1.0) : vec3(1.0, 0.42, 0.76));
    } else {
      if (h.x < 0.36) c = vec3(1.0, 0.62, 0.32);
      else if (h.x < 0.56) c = vec3(0.76, 0.92, 1.0);
      else if (h.x < 0.72) c = vec3(1.0, 0.25, 0.76);
      else if (h.x < 0.86) c = vec3(0.18, 0.86, 1.0);
      else if (h.x < 0.94) c = vec3(0.58, 0.36, 1.0);
      else c = vec3(1.0, 0.82, 0.55);
    }
    return c;
  }

  vec3 cpInterior(vec2 uv, vec4 win, vec3 Vw, vec3 Nw) {
    // Round interpolated vertex attribute to exact integer seed so barycentric FP jitter NEVER flickers cpH3 per pixel!
    float seed = floor(win.x + 0.5);
    float W = win.y;
    float H = win.z;
    float style = floor(win.w + 0.5);
    vec3 h = cpH3(seed * 91.7);
    vec3 h2 = cpH3(seed * 13.3 + 7.0);
    vec3 h3 = cpH3(seed * 3.71 + 2.0);
    float litP = style > 1.5 && style < 2.5 ? uLit * 1.15 : (style > 0.5 && style < 1.5 ? 0.92 : uLit);
    float lit = step(h.x, litP);
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), Nw));
    vec3 B = vec3(0.0, 1.0, 0.0);
    vec3 d = vec3(dot(Vw, T), dot(Vw, B), dot(Vw, Nw));
    d.z = min(d.z, -0.02);
    d = normalize(d);
    vec3 p = vec3(uv.x * W, uv.y * H, 0.0);
    float depth = style > 1.5 && style < 2.5 ? 6.5 + h.y * 5.0 : 2.6 + h.y * 2.8;
    vec3 bmin, bmax;
    if (style > 1.5 && style < 2.5) {
      bmin = vec3(-8.0, -0.02, -depth);
      bmax = vec3(W + 8.0, H + 0.02, 0.0);
    } else if (style > 0.5 && style < 1.5) {
      bmin = vec3(-1.0 - h2.x, -0.05, -depth);
      bmax = vec3(W + 1.0 + h2.y, H + 0.3, 0.0);
    } else {
      bmin = vec3(-0.5 - h2.x * 1.6, -0.95, -depth);
      bmax = vec3(W + 0.5 + h2.y * 1.6, H + 0.35, 0.0);
    }
    vec3 dd = d + vec3(1e-5);
    vec3 t1 = (bmin - p) / dd;
    vec3 t2 = (bmax - p) / dd;
    vec3 tf = max(t1, t2);
    float t = min(min(tf.x, tf.y), tf.z);
    vec3 hit = p + d * t;

    vec3 L = cpRoomLight(seed, style);
    vec3 wallC = mix(vec3(0.55, 0.52, 0.48), vec3(0.35, 0.40, 0.45), h3.x);
    if (h3.y > 0.78) wallC = mix(wallC, vec3(0.52, 0.20, 0.34), 0.6);
    vec3 col;
    float roomH = bmax.y - bmin.y;
    vec2 lampP = vec2(mix(bmin.x, bmax.x, 0.3 + 0.4 * h3.z), mix(bmin.z, 0.0, 0.45));

    if (t == tf.z) {
      col = wallC * 0.75;
      vec2 q = hit.xy;
      float poster = step(abs(q.x - (bmin.x + (bmax.x - bmin.x) * h2.z)), 0.35)
        * step(abs(q.y - (bmin.y + roomH * 0.62)), 0.45);
      col = mix(col, cpH3(seed * 2.0) * 0.9, poster * step(0.4, h3.x));
    } else if (t == tf.y) {
      if (d.y > 0.0) {
        col = wallC * 0.9;
        float lamp = 1.0 - smoothstep(0.1, 0.24, length(hit.xz - lampP));
        col += lamp * 5.0;
      } else {
        col = mix(vec3(0.24, 0.20, 0.17), vec3(0.18, 0.20, 0.24), h3.z) * 0.6;
      }
    } else {
      col = wallC * 0.55;
    }

    float dist = length(vec2(hit.x, hit.z) - lampP);
    col *= 0.35 + 0.9 / (1.0 + dist * dist * 0.25);
    col *= mix(1.0, 0.65, smoothstep(0.0, depth, -hit.z));

    // Furniture / human silhouette plane
    float zs = 0.9 + h2.x * 1.5;
    float ts = zs / -d.z;
    if (ts < t) {
      vec3 q = p + d * ts;
      float floorY = bmin.y;
      float sil = 0.0;
      float cx = mix(bmin.x + 0.4, bmax.x - 0.4, h3.x);
      sil = max(sil, step(abs(q.x - cx), 0.5 + h.z * 0.55) * step(q.y, floorY + 0.78 + h2.y * 0.24));
      if (h3.y < 0.48) {
        float px = mix(bmin.x + 0.6, bmax.x - 0.6, h.z);
        float head = 1.0 - step(0.12, length(q.xy - vec2(px, floorY + 1.62)));
        float body = step(abs(q.x - px), 0.22 - max(0.0, q.y - floorY - 1.25) * 0.4) * step(q.y, floorY + 1.45);
        sil = max(sil, max(head, body));
      }
      col = mix(col, col * 0.08, sil);
    }

    float tv = step(0.76, h2.z) * step(style, 0.5);
    float fl = 0.75 + 0.25 * sin(uTime * 11.0 + seed) * sin(uTime * 3.7 + seed * 2.0);
    vec3 lightC = mix(L, vec3(0.45, 0.65, 1.0) * fl, tv);
    vec3 room = col * lightC * lit;

    float cover = h3.x < 0.35 ? 0.0 : (h3.x < 0.7 ? h2.y : 1.0);
    if (style > 0.5 && style < 1.5) cover *= 0.15;
    float blindsOn = step(1.0 - cover, uv.y) * step(0.58, h.y + 0.18);
    float slat = 0.65 + 0.35 * smoothstep(0.18, 0.48, abs(fract(uv.y * H * 5.2) - 0.5));
    vec3 blinds = lightC * (lit * 0.58 + 0.05) * slat;
    room = mix(room, blinds, blindsOn);

    room += (1.0 - lit) * col * vec3(0.08, 0.05, 0.14);
    return min(room * uRoomBright * (style > 0.5 && style < 1.5 ? 1.20 : 1.0), vec3(1.35));
  }
`;

// ---------------------------------------------------------------- Material builders

function createWetFacadeMaterial(
  colorHex: number,
  roughness: number,
  metalness: number,
  pattern: number,
  cellScale: number,
  grime: number
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness,
    metalness,
    envMapIntensity: 0.72,
  });
  const fogCol = new THREE.Color(FOG_HEX);
  mat.customProgramCacheKey = () => `nd-surf-${pattern}-${cellScale}-${grime}-${colorHex}`;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNdFogColor = { value: fogCol };
    s.uniforms.uNdCell = { value: cellScale };
    s.uniforms.uNdGrime = { value: grime };

    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNdWPos;\nvarying vec3 vNdWNrm;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvNdWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNdWNrm = normalize(mat3(modelMatrix) * objectNormal);'
      );

    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNdWPos;
        varying vec3 vNdWNrm;
        uniform vec3 uNdFogColor;
        uniform float uNdCell;
        uniform float uNdGrime;
        ${GLSL_NOISE}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 cpP = vNdWPos;
        vec3 cpN = normalize(vNdWNrm);
        float cpVert = 1.0 - smoothstep(0.55, 0.8, abs(cpN.y));
        vec2 cpF = abs(cpN.y) > 0.7 ? cpP.xz : vec2(dot(cpP, normalize(cross(vec3(0.0, 1.0, 0.0), cpN))), cpP.y);
        float cpAlb = mix(0.84, 1.16, cpFbm(cpP * 0.75));
        float cpPat = ${pattern.toFixed(1)};
        if (cpPat > 0.5 && cpPat < 1.5) {
          // Brutalist concrete seams
          float form = smoothstep(0.016, 0.0, abs(fract(cpF.y / 0.85) - 0.5) * 0.85 - 0.40);
          cpAlb *= 1.0 - form * 0.16;
        } else if (cpPat > 1.5 && cpPat < 2.5) {
          // Kowloon ceramic wall tiles
          vec2 cpC = cpF / uNdCell;
          vec2 cpG = abs(fract(cpC) - 0.5);
          float cpLine = smoothstep(0.41, 0.48, max(cpG.x, cpG.y));
          cpAlb *= mix(0.84 + 0.24 * cpHash(vec3(floor(cpC), 3.1)), 0.46, cpLine);
        } else if (cpPat > 2.5) {
          // Ribbed industrial metal panels
          vec2 cpCell = vec2(uNdCell, uNdCell * 0.52);
          vec2 cpC = cpF / cpCell;
          vec2 cpG = abs(fract(cpC) - 0.5) * cpCell;
          float cpLine = clamp(smoothstep(cpCell.y * 0.48, cpCell.y * 0.495, cpG.y) + smoothstep(cpCell.x * 0.48, cpCell.x * 0.495, cpG.x), 0.0, 1.0);
          cpAlb *= mix(0.88 + 0.20 * cpHash(vec3(floor(cpC), 7.7)), 0.42, cpLine);
        }
        float cpStreak = cpFbm(vec3(cpF.x * 1.8, cpP.y * 0.22, 4.0));
        float cpGround = 1.0 - smoothstep(0.0, 2.8, cpP.y);
        float cpGrimeA = clamp((smoothstep(0.40, 0.84, cpStreak) * cpVert + cpGround * 0.48) * uNdGrime, 0.0, 0.85);
        diffuseColor.rgb *= cpAlb * (1.0 - cpGrimeA * 0.58) * 0.62;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetStreak = smoothstep(0.38, 0.78, cpFbm(vec3(vNdWPos.xz * 0.8, vNdWPos.y * 0.28)));
        roughnessFactor = mix(roughnessFactor, 0.16, 0.35 + 0.45 * wetStreak);`
      )
      .replace(
        '#include <fog_fragment>',
        `{
          float ndDist = length(cameraPosition - vNdWPos);
          float ndFog = 1.0 - exp(-pow(max(0.0, ndDist - 9.0) * 0.032, 1.38));
          float hFog = exp(-max(0.0, vNdWPos.y - 0.2) / 3.4) * smoothstep(10.0, 24.0, ndDist) * 0.42;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uNdFogColor, clamp(ndFog + hFog, 0.0, 0.94));
        }`
      );
  };
  return mat;
}

function createParallaxWindowMaterial(uTime: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x05060b,
    roughness: 0.08,
    metalness: 0.14,
    envMapIntensity: 1.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const fogCol = new THREE.Color(FOG_HEX);
  mat.customProgramCacheKey = () => 'nd-parallax-win-v2';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.uniforms.uLit = { value: 0.72 };
    s.uniforms.uRoomBright = { value: 1.15 };
    s.uniforms.uNdFogColor = { value: fogCol };

    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aWin;\nvarying vec4 vWin;\nvarying vec2 vWinUv;\nvarying vec3 vNdWPos;\nvarying vec3 vNdWNrm;'
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWin = aWin;\nvWinUv = uv;\nvNdWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNdWNrm = normalize(mat3(modelMatrix) * objectNormal);'
      );

    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vWin;
        varying vec2 vWinUv;
        varying vec3 vNdWPos;
        varying vec3 vNdWNrm;
        uniform vec3 uNdFogColor;
        ${GLSL_INTERIOR}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 cpV = normalize(vNdWPos - cameraPosition);
        vec3 cpNw = normalize(vNdWNrm);
        totalEmissiveRadiance += cpInterior(vWinUv, vWin, cpV, cpNw);`
      )
      .replace(
        '#include <fog_fragment>',
        `{
          float ndDist = length(cameraPosition - vNdWPos);
          float ndFog = 1.0 - exp(-pow(max(0.0, ndDist - 9.0) * 0.030, 1.35));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uNdFogColor, clamp(ndFog, 0.0, 0.90));
        }`
      );
  };
  return mat;
}

type SignStyle = 'neon' | 'lightbox' | 'lightboxDark' | 'outline';

function createSignCanvasTexture(
  text: string,
  style: SignStyle,
  color: string,
  vertical: boolean,
  accent = 'ffffff'
): { tex: THREE.CanvasTexture; aspect: number } {
  const chars = [...text];
  const cjk = isCJK(text);
  const cell = 128;
  const pad = 22;
  let W: number;
  let H: number;

  if (vertical) {
    W = cell + pad * 2;
    H = chars.length * cell * (cjk ? 1.0 : 0.90) + pad * 2;
  } else {
    const tmpCtx = document.createElement('canvas').getContext('2d')!;
    tmpCtx.font = cjk ? `900 ${cell * 0.78}px ${CJK_FONT}` : `900 ${cell * 0.66}px ${LAT_FONT}`;
    W = Math.ceil(tmpCtx.measureText(text).width + pad * 4);
    H = cell + pad * 2;
  }

  const c = document.createElement('canvas');
  c.width = Math.min(1024, Math.ceil(W));
  c.height = Math.min(1024, Math.ceil(H));
  const g = c.getContext('2d')!;
  g.scale(c.width / W, c.height / H);

  const col = '#' + color;
  const acc = '#' + accent;

  if (style === 'lightbox' || style === 'lightboxDark') {
    const grad = g.createLinearGradient(0, 0, W, 0);
    const base = new THREE.Color(col);
    const light = style === 'lightbox';
    const bg = light ? base.clone().lerp(new THREE.Color(1, 1, 1), 0.12) : new THREE.Color(0.03, 0.025, 0.05);
    grad.addColorStop(0, '#' + bg.clone().multiplyScalar(0.68).getHexString());
    grad.addColorStop(0.5, '#' + bg.getHexString());
    grad.addColorStop(1, '#' + bg.clone().multiplyScalar(0.68).getHexString());
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = light ? 'rgba(255,255,255,0.82)' : col;
    g.lineWidth = 7;
    g.strokeRect(10, 10, W - 20, H - 20);
  } else {
    g.fillStyle = '#06050b';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 2;
    for (let y = 0; y < H; y += 32) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    if (style === 'outline') {
      g.shadowColor = acc;
      g.shadowBlur = 16;
      g.strokeStyle = acc;
      g.lineWidth = 6;
      g.strokeRect(14, 14, W - 28, H - 28);
      g.shadowBlur = 0;
    }
  }

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fontPx = cjk ? cell * 0.78 : cell * 0.65;
  g.font = cjk ? `900 ${fontPx}px ${CJK_FONT}` : `900 ${fontPx}px ${LAT_FONT}`;

  const drawText = (fn: (t: string, x: number, y: number) => void) => {
    if (vertical) {
      const step = cell * (cjk ? 1.0 : 0.90);
      chars.forEach((ch, i) => fn(ch, W / 2, pad + step * (i + 0.5) + 3));
    } else {
      fn(text, W / 2, H / 2 + 4);
    }
  };

  if (style === 'lightbox') {
    g.fillStyle = acc;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 5;
    drawText((t, x, y) => {
      g.strokeText(t, x, y);
      g.fillText(t, x, y);
    });
  } else {
    g.shadowColor = col;
    g.shadowBlur = 24;
    g.strokeStyle = col;
    g.lineWidth = 10;
    drawText((t, x, y) => g.strokeText(t, x, y));
    g.shadowBlur = 8;
    g.lineWidth = 5;
    drawText((t, x, y) => g.strokeText(t, x, y));
    g.shadowBlur = 0;
    g.strokeStyle = '#' + new THREE.Color(col).lerp(new THREE.Color(1, 1, 1), 0.65).getHexString();
    g.lineWidth = 2.2;
    drawText((t, x, y) => g.strokeText(t, x, y));
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 6;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, aspect: W / H };
}

function createSignShaderMaterial(
  tex: THREE.Texture,
  intensity: number,
  ch: number,
  uTime: { value: number },
  uNeon: { value: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      uIntensity: { value: intensity },
      uCh: { value: ch },
      uTime,
      uNeon,
      uFogColor: { value: new THREE.Color(FOG_HEX) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D map;
      uniform float uIntensity, uCh, uTime, uNeon;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying vec3 vWPos;
      ${GLSL_FLICKER}
      void main() {
        vec3 c = texture2D(map, vUv).rgb;
        float f = cpFlicker(uCh, uTime);
        float l = max(c.r, max(c.g, c.b));
        vec3 col = c * mix(0.45, uIntensity, smoothstep(0.08, 0.58, l)) * mix(1.0, f, smoothstep(0.1, 0.4, l)) * uNeon;
        float d = length(cameraPosition - vWPos);
        float fog = 1.0 - exp(-pow(max(0.0, d - 11.0) * 0.026, 1.35));
        col = mix(col, uFogColor, clamp(fog, 0.0, 0.85));
        gl_FragColor = vec4(min(col, vec3(1.55)), 1.0);
      }
    `,
  });
}

function createAdScreenTexture(rng: SeededRng, brand: string): THREE.CanvasTexture {
  const fw = 512;
  const fh = 768;
  const c = document.createElement('canvas');
  c.width = fw;
  c.height = fh * 4;
  const g = c.getContext('2d')!;
  const words = ['電脳音響', '夢幻夜市', '極楽空間', '新世界'];
  for (let f = 0; f < 4; f++) {
    g.save();
    g.translate(0, f * fh);
    const c1 = '#' + CYBER_PALETTE[(f * 2) % CYBER_PALETTE.length];
    const c2 = '#' + CYBER_PALETTE[(f * 2 + 1) % CYBER_PALETTE.length];
    const bg = g.createLinearGradient(0, 0, fw, fh);
    bg.addColorStop(0, f === 2 ? '#050412' : c1);
    bg.addColorStop(1, f === 2 ? '#180828' : c2);
    g.fillStyle = bg;
    g.fillRect(0, 0, fw, fh);
    g.fillStyle = 'rgba(6,4,14,0.42)';
    g.fillRect(0, 0, fw, fh);

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (f === 0) {
      const chars = [...words[rng.int(0, words.length - 1)]];
      g.fillStyle = '#ffffff';
      g.font = `900 112px ${CJK_FONT}`;
      chars.forEach((ch, idx) => g.fillText(ch, fw / 2, 130 + idx * 140));
      g.font = `700 32px ${LAT_FONT}`;
      g.fillText('ANALOG DREAMS // 24H', fw / 2, fh - 54);
    } else if (f === 1) {
      for (let i = 7; i > 0; i--) {
        g.beginPath();
        g.arc(fw / 2, fh * 0.44, (fw * 0.42 * i) / 7, 0, Math.PI * 2);
        g.fillStyle = i % 2 ? c2 : '#0a0616';
        g.fill();
      }
      g.beginPath();
      g.arc(fw / 2, fh * 0.44, 34, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.font = `900 52px ${LAT_FONT}`;
      g.fillStyle = '#ffffff';
      g.fillText(brand, fw / 2, fh * 0.86);
    } else if (f === 2) {
      g.fillStyle = c1;
      for (let y = 0; y < fh; y += 7) {
        const t = y / fh;
        const w = Math.sin(Math.min(1, t * 1.4) * Math.PI) * fw * 0.30 * (t > 0.62 ? 0.74 : 1);
        g.fillRect(fw / 2 - w, y, w * 2, 3);
      }
      g.fillStyle = c2;
      g.fillRect(fw * 0.35, fh * 0.36, fw * 0.10, 10);
      g.fillRect(fw * 0.55, fh * 0.36, fw * 0.10, 10);
      g.font = `900 44px ${LAT_FONT}`;
      g.fillStyle = '#ffffff';
      g.fillText('SYNTHESIS', fw / 2, fh * 0.90);
    } else {
      for (let i = 0; i < 12; i++) {
        g.fillStyle = i % 2 ? c1 : c2;
        g.globalAlpha = 0.45;
        g.fillRect(0, (i * fh) / 12, fw, fh / 24);
      }
      g.globalAlpha = 1;
      g.font = `900 72px ${LAT_FONT}`;
      g.fillStyle = '#ffffff';
      g.fillText(brand, fw / 2, fh * 0.46);
      g.font = `700 34px ${CJK_FONT}`;
      g.fillText('深夜放送 // 営業中', fw / 2, fh * 0.60);
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createAdScreenMaterial(
  tex: THREE.Texture,
  w: number,
  h: number,
  seed: number,
  uTime: { value: number },
  uNeon: { value: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      uTime,
      uNeon,
      uSeed: { value: seed },
      uIntensity: { value: 1.25 },
      uPx: { value: new THREE.Vector2(w * 20, h * 20) },
      uFogColor: { value: new THREE.Color(FOG_HEX) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D map;
      uniform float uTime, uSeed, uNeon, uIntensity;
      uniform vec2 uPx;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying vec3 vWPos;
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float period = 7.5;
        float tt = uTime + uSeed * 13.0;
        float k = floor(tt / period);
        float ph = fract(tt / period);
        float frame = mod(k, 4.0);
        vec2 uv = (vUv - 0.5) * (1.0 - ph * 0.05) + 0.5;
        float g = smoothstep(0.96, 1.0, ph) + (1.0 - smoothstep(0.0, 0.04, ph));
        uv.x += g * (h1(floor(uv.y * 22.0) + k * 7.0) - 0.5) * 0.14;
        float ca = 0.004 + g * 0.018;
        vec2 base = vec2(uv.x, (uv.y + 3.0 - frame) / 4.0);
        base.y = clamp(base.y, (3.0 - frame) / 4.0 + 0.001, (4.0 - frame) / 4.0 - 0.001);
        vec3 c;
        c.r = texture2D(map, base + vec2(ca, 0.0)).r;
        c.g = texture2D(map, base).g;
        c.b = texture2D(map, base - vec2(ca, 0.0)).b;
        vec2 px = vUv * uPx;
        float scan = 0.78 + 0.22 * sin(px.y * 6.2831);
        float roll = 0.92 + 0.08 * sin(vUv.y * 3.0 - uTime * 2.0);
        vec3 col = c * scan * roll * uIntensity * (1.0 + g * 1.1) * uNeon;
        float d = length(cameraPosition - vWPos);
        float fog = 1.0 - exp(-pow(max(0.0, d - 11.0) * 0.025, 1.35));
        col = mix(col, uFogColor, clamp(fog, 0.0, 0.84));
        gl_FragColor = vec4(min(col, vec3(1.35)), 1.0);
      }
    `,
  });
}

function createTickerMaterial(
  text: string,
  colorHex: string,
  w: number,
  h: number,
  uTime: { value: number },
  uNeon: { value: number }
): THREE.ShaderMaterial {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.font = `700 24px ${CJK_FONT}`;
  g.textBaseline = 'middle';
  g.fillText(`   ${text}   ${text}   `, 8, 17);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;

  const rows = 14;
  const cols = Math.round((w / h) * rows);
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      uColor: { value: new THREE.Color('#' + colorHex) },
      uCells: { value: new THREE.Vector2(cols, rows) },
      uSpeed: { value: 0.055 },
      uSpan: { value: Math.min(1, cols / 480) },
      uTime,
      uNeon,
      uFogColor: { value: new THREE.Color(FOG_HEX) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D map;
      uniform vec3 uColor, uFogColor;
      uniform vec2 uCells;
      uniform float uSpeed, uTime, uNeon, uSpan;
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vec2 c = floor(vUv * uCells);
        vec2 f = fract(vUv * uCells);
        float u = fract((c.x + 0.5) / uCells.x * uSpan + uTime * uSpeed);
        float v = (c.y + 0.5) / uCells.y;
        float on = texture2D(map, vec2(u, v)).r;
        float dotMask = 1.0 - smoothstep(0.28, 0.46, length(f - 0.5));
        vec3 col = uColor * (on * 2.4 + 0.05) * dotMask * uNeon;
        float d = length(cameraPosition - vWPos);
        float fog = 1.0 - exp(-pow(max(0.0, d - 10.0) * 0.028, 1.35));
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 0.85)), 1.0);
      }
    `,
  });
}

function createWallGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * Builds the full left & right NEON//DISTRICT cyberpunk alley facades with parallax windows,
 * cantilevered Kowloon modules, Kanji blade signs, LED tickers, glitch ad screens, AC units,
 * drain pipes, and high overhead catenary cables.
 * Central corridor `|x| < 8.6` remains completely clear for the credenza, giant vinyl & lyrics!
 */
export class NeonDistrictFacade {
  public readonly group = new THREE.Group();
  public readonly uTime = { value: 0 };
  public readonly uNeon = { value: 1 };

  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor() {
    this.group.name = 'neon-district-alley-facades';
    const rng = new SeededRng(2049071);

    const concreteDark = createWetFacadeMaterial(0x1f202a, 0.78, 0.12, 1, 1.0, 0.95);
    const tileSlate = createWetFacadeMaterial(0x3a4a56, 0.48, 0.10, 2, 0.18, 0.90);
    const tileRust = createWetFacadeMaterial(0x4c3c44, 0.52, 0.10, 2, 0.18, 0.95);
    const metalPanel = createWetFacadeMaterial(0x282c36, 0.36, 0.72, 3, 1.35, 0.55);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x111218,
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.8,
    });
    const acMat = new THREE.MeshStandardMaterial({
      color: 0x3b3e46,
      roughness: 0.55,
      metalness: 0.32,
    });
    const awningRed = new THREE.MeshStandardMaterial({
      color: 0x5c1222,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const awningTeal = new THREE.MeshStandardMaterial({
      color: 0x0e3d48,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const windowMat = createParallaxWindowMaterial(this.uTime);
    const glowTex = createWallGlowTexture();

    this.disposables.push(
      concreteDark,
      tileSlate,
      tileRust,
      metalPanel,
      frameMat,
      acMat,
      awningRed,
      awningTeal,
      windowMat,
      glowTex
    );

    const tileChoices = [tileSlate, tileRust, metalPanel, concreteDark];

    // Helper to build a single parallax-window quad with `aWin` attribute
    const addParallaxWindow = (
      parent: THREE.Object3D,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      seed: number,
      style: number
    ) => {
      const geo = new THREE.PlaneGeometry(w, h);
      const aWin = new Float32Array(4 * 4);
      const intSeed = Math.floor(seed);
      for (let i = 0; i < 4; i++) {
        aWin[i * 4] = intSeed;
        aWin[i * 4 + 1] = w;
        aWin[i * 4 + 2] = h;
        aWin[i * 4 + 3] = style;
      }
      geo.setAttribute('aWin', new THREE.BufferAttribute(aWin, 4));
      const m = new THREE.Mesh(geo, windowMat);
      m.position.set(x, y, z + 0.05);
      parent.add(m);
      this.disposables.push(geo);

      // Dark metallic window mullion frame set cleanly behind the glass (6cm clearance — zero Z-fighting!)
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.06), frameMat);
      frame.position.set(x, y, z - 0.04);
      parent.add(frame);
      this.disposables.push(frame.geometry);
    };

    // Build Left (side = -1, faces +X) and Right (side = +1, faces -X) Kowloon cyberpunk street walls
    for (const side of [-1, 1]) {
      const wallGroup = new THREE.Group();
      // Wall inner face lies around |x| = 10.6; local +Z points INWARD toward the alley center (x = 0)
      wallGroup.position.set(side * 11.4, 0, -14.0);
      wallGroup.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;

      // 4 distinct megablocks along the alley length (local x in [-19 .. +17], covering world z in [-33 .. +3])
      const blockSpecs = [
        { x0: -18.5, len: 8.6, floors: 6, depth: 5.5, style: 0 },
        { x0: -9.6, len: 9.2, floors: 7, depth: 6.2, style: 1 },
        { x0: -0.1, len: 8.8, floors: 5, depth: 5.6, style: 0 },
        { x0: 9.0, len: 8.2, floors: 6, depth: 5.2, style: 2 },
      ];

      const GH = 4.2;
      const FH = 2.85;

      for (const blk of blockSpecs) {
        const totalH = GH + blk.floors * FH;
        const cx = blk.x0 + blk.len * 0.5;
        const baseMat = rng.pick(tileChoices);

        // Main concrete core mass
        const coreGeo = new THREE.BoxGeometry(blk.len, totalH, blk.depth);
        const core = new THREE.Mesh(coreGeo, concreteDark);
        core.position.set(cx, totalH * 0.5, -blk.depth * 0.5);
        wallGroup.add(core);
        this.disposables.push(coreGeo);

        // Ground floor fascia slab
        const slabGeo = new THREE.BoxGeometry(blk.len + 0.2, 0.24, 0.55);
        const slab = new THREE.Mesh(slabGeo, concreteDark);
        slab.position.set(cx, GH, 0.2);
        wallGroup.add(slab);
        this.disposables.push(slabGeo);

        // Bays along this block
        const bayW = 2.95;
        const nb = Math.max(2, Math.floor(blk.len / bayW));
        const actualBayW = blk.len / nb;

        for (let bIdx = 0; bIdx < nb; bIdx++) {
          const bx = blk.x0 + (bIdx + 0.5) * actualBayW;

          // Ground-floor illuminated shopfront window + slanted fabric awning
          addParallaxWindow(wallGroup, bx, 1.95, 0.06, actualBayW - 0.55, 3.1, rng.next() * 997, 1);
          if (rng.chance(0.58)) {
            const awnGeo = new THREE.BoxGeometry(actualBayW - 0.25, 0.07, 1.25);
            const awn = new THREE.Mesh(awnGeo, rng.chance(0.5) ? awningRed : awningTeal);
            awn.position.set(bx, GH - 0.65, 0.60);
            awn.rotation.x = 0.24;
            wallGroup.add(awn);
            this.disposables.push(awnGeo);
          }

          // Upper floors: cantilevered Kowloon module stacks + 3D parallax windows + AC boxes
          const colMat = rng.chance(0.45) ? rng.pick(tileChoices) : baseMat;
          for (let f = 0; f < blk.floors; f++) {
            const fy = GH + f * FH;
            const cant = rng.pick([0.0, 0.0, 0.35, 0.68]);
            const modGeo = new THREE.BoxGeometry(actualBayW - 0.14, FH - 0.08, Math.max(0.18, cant));
            const mod = new THREE.Mesh(modGeo, colMat);
            mod.position.set(bx, fy + FH * 0.5, cant * 0.5);
            wallGroup.add(mod);
            this.disposables.push(modGeo);

            // Parallax 3D room window
            const winW = rng.range(1.45, Math.min(2.15, actualBayW - 0.55));
            const winH = rng.range(1.22, 1.55);
            addParallaxWindow(
              wallGroup,
              bx + rng.range(-0.14, 0.14),
              fy + 1.48,
              cant + 0.08,
              winW,
              winH,
              rng.next() * 997,
              blk.style
            );

            // External AC condenser unit
            if (rng.chance(0.48)) {
              const acGeo = new THREE.BoxGeometry(0.76, 0.52, 0.34);
              const ac = new THREE.Mesh(acGeo, acMat);
              ac.position.set(bx + (rng.chance(0.5) ? 0.72 : -0.72), fy + 0.45, cant + 0.20);
              wallGroup.add(ac);
              this.disposables.push(acGeo);
            }
          }

          // Vertical industrial steel drain pipe between bays
          if (bIdx > 0 && rng.chance(0.62)) {
            const pipeGeo = new THREE.CylinderGeometry(0.055, 0.055, totalH, 6);
            const pipe = new THREE.Mesh(pipeGeo, frameMat);
            pipe.position.set(blk.x0 + bIdx * actualBayW, totalH * 0.5, 0.22);
            wallGroup.add(pipe);
            this.disposables.push(pipeGeo);
          }
        }
      }

      // ---- Curated Vertical Japanese Kanji Blade Signs & Neon Lightboxes projecting over the alley ----
      const bladePlacements: Array<{ lx: number; y: number; w: number; text: string; style: SignStyle; col: string }> =
        side === -1
          ? [
              { lx: 8.2, y: 5.4, w: 0.92, text: '電脳', style: 'neon', col: 'ff2a6d' },
              { lx: 5.0, y: 8.6, w: 1.04, text: '夢幻夜市', style: 'lightboxDark', col: '05d9e8' },
              { lx: 1.8, y: 5.2, w: 0.94, text: '酒場', style: 'outline', col: 'ff9e3d' },
              { lx: -2.4, y: 9.8, w: 1.08, text: '九龍音響', style: 'lightbox', col: 'ff2a6d' },
              { lx: -5.8, y: 5.8, w: 0.95, text: 'ネオン', style: 'neon', col: 'b967ff' },
              { lx: -10.2, y: 8.4, w: 1.02, text: '新世界', style: 'lightboxDark', col: '01cdfe' },
              { lx: -14.0, y: 6.2, w: 0.96, text: '夜光', style: 'neon', col: 'ff6ec7' },
            ]
          : [
              { lx: -8.6, y: 5.6, w: 0.94, text: '音響', style: 'neon', col: '05d9e8' },
              { lx: -5.2, y: 9.0, w: 1.04, text: '極楽東京', style: 'lightboxDark', col: 'ff2a6d' },
              { lx: -1.4, y: 5.0, w: 0.92, text: '喫茶', style: 'outline', col: '01cdfe' },
              { lx: 2.6, y: 9.6, w: 1.06, text: 'サイバー', style: 'lightbox', col: '05d9e8' },
              { lx: 6.2, y: 6.0, w: 0.94, text: '未来', style: 'neon', col: 'ff9e3d' },
              { lx: 10.5, y: 8.8, w: 1.02, text: '満月酒場', style: 'lightboxDark', col: 'b967ff' },
              { lx: 14.2, y: 6.0, w: 0.96, text: '音楽', style: 'neon', col: 'ff2a6d' },
            ];

      bladePlacements.forEach((bp, idx) => {
        const accent = bp.style === 'lightbox' ? '120c1a' : rng.pick(CYBER_PALETTE);
        const { tex, aspect } = createSignCanvasTexture(bp.text, bp.style, bp.col, true, accent);
        this.disposables.push(tex);
        const sh = Math.min(4.6, bp.w / aspect);
        const zOut = 1.48;
        const ch = idx % 3 === 1 ? (idx % 4) + 1 : 0;
        const mat = createSignShaderMaterial(tex, bp.style === 'lightbox' ? 1.35 : 2.35, ch, this.uTime, this.uNeon);
        this.disposables.push(mat);

        const casingGeo = new THREE.BoxGeometry(0.18, sh + 0.08, bp.w + 0.08);
        const casing = new THREE.Mesh(casingGeo, frameMat);
        casing.position.set(bp.lx, bp.y, zOut);
        wallGroup.add(casing);
        this.disposables.push(casingGeo);

        // Two-sided blade sign faces (visible from front camera AND during orbit drag!)
        const faceGeo = new THREE.PlaneGeometry(bp.w, sh);
        this.disposables.push(faceGeo);
        const faceA = new THREE.Mesh(faceGeo, mat);
        faceA.position.set(bp.lx + 0.095, bp.y, zOut);
        faceA.rotation.y = Math.PI / 2;
        wallGroup.add(faceA);

        const faceB = new THREE.Mesh(faceGeo, mat);
        faceB.position.set(bp.lx - 0.095, bp.y, zOut);
        faceB.rotation.y = -Math.PI / 2;
        wallGroup.add(faceB);

        // Mounting steel brackets connecting sign back to facade
        const armGeo = new THREE.BoxGeometry(0.06, 0.06, zOut);
        this.disposables.push(armGeo);
        for (const dy of [-sh * 0.36, sh * 0.36]) {
          const arm = new THREE.Mesh(armGeo, frameMat);
          arm.position.set(bp.lx, bp.y + dy, zOut * 0.5);
          wallGroup.add(arm);
        }

        // Soft additive light spill halo onto adjacent wet facade wall
        const spillMat = new THREE.MeshBasicMaterial({
          map: glowTex,
          color: new THREE.Color('#' + bp.col).multiplyScalar(0.32),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const spillGeo = new THREE.PlaneGeometry(bp.w * 4.4, sh * 1.9);
        const spill = new THREE.Mesh(spillGeo, spillMat);
        spill.position.set(bp.lx, bp.y, 0.85);
        wallGroup.add(spill);
        this.disposables.push(spillMat, spillGeo);
      });

      // ---- Horizontal Shopfront Neon Signs along the ground-floor fascia ----
      const fasciaSigns = side === -1 ? ['VINYL', '電脳喫茶', '24H', 'SYNTH'] : ['HI-FI', '深夜酒場', 'NEON', 'NIGHT'];
      fasciaSigns.forEach((word, i) => {
        const col = CYBER_PALETTE[(i * 2 + (side === -1 ? 0 : 1)) % CYBER_PALETTE.length];
        const style: SignStyle = i % 2 === 0 ? 'neon' : 'lightboxDark';
        const { tex, aspect } = createSignCanvasTexture(word, style, col, false, 'ffffff');
        this.disposables.push(tex);
        const sh = 0.72;
        const sw = Math.min(3.0, sh * aspect);
        const lx = -12.0 + i * 7.8;
        const mat = createSignShaderMaterial(tex, 2.0, i === 2 ? 2 : 0, this.uTime, this.uNeon);
        this.disposables.push(mat);

        const boxGeo = new THREE.BoxGeometry(sw + 0.08, sh + 0.08, 0.16);
        const box = new THREE.Mesh(boxGeo, frameMat);
        box.position.set(lx, GH - 0.12, 0.52);
        wallGroup.add(box);
        this.disposables.push(boxGeo);

        const fGeo = new THREE.PlaneGeometry(sw, sh);
        const fMesh = new THREE.Mesh(fGeo, mat);
        fMesh.position.set(lx, GH - 0.12, 0.61);
        wallGroup.add(fMesh);
        this.disposables.push(fGeo);
      });

      // ---- Scrolling Matrix LED Ticker along ground fascia ----
      const tickerW = 8.4;
      const tickerH = 0.36;
      const tickerMat = createTickerMaterial(
        side === -1 ? 'VINYL FM  電脳音響  OPEN 24H  MIDNIGHT SESSION' : 'NEON DISTRICT  九龍深夜  ANALOG SYNTH  LIVE',
        side === -1 ? 'ff4a7e' : '05d9e8',
        tickerW,
        tickerH,
        this.uTime,
        this.uNeon
      );
      const tickerGeo = new THREE.PlaneGeometry(tickerW, tickerH);
      const ticker = new THREE.Mesh(tickerGeo, tickerMat);
      ticker.position.set(side === -1 ? 4.4 : -4.4, GH + 0.48, 0.56);
      wallGroup.add(ticker);
      this.disposables.push(tickerMat, tickerGeo);

      // ---- Large Animated Glitching Holographic Ad Screen mounted high mid-alley ----
      const adTex = createAdScreenTexture(rng, side === -1 ? 'KAIROS' : 'MIRAI');
      const adW = 3.2;
      const adH = 4.8;
      const adMat = createAdScreenMaterial(adTex, adW, adH, side === -1 ? 1.3 : 4.7, this.uTime, this.uNeon);
      const adFrameGeo = new THREE.BoxGeometry(adW + 0.24, adH + 0.24, 0.22);
      const adFrame = new THREE.Mesh(adFrameGeo, frameMat);
      const adLx = side === -1 ? -1.8 : 4.8;
      const adY = side === -1 ? 8.8 : 9.4;
      adFrame.position.set(adLx, adY, 0.84);
      wallGroup.add(adFrame);

      const adGeo = new THREE.PlaneGeometry(adW, adH);
      const adMesh = new THREE.Mesh(adGeo, adMat);
      adMesh.position.set(adLx, adY, 0.96);
      wallGroup.add(adMesh);
      this.disposables.push(adTex, adMat, adFrameGeo, adGeo);

      // ---- Subtle vertical architectural neon corner accent tubes ----
      const tubeCol = side === -1 ? 0xff2a6d : 0x05d9e8;
      const tubeMat = new THREE.MeshBasicMaterial({ color: tubeCol });
      this.disposables.push(tubeMat);
      for (const tx of [-9.5, 0.0, 9.0]) {
        const tGeo = new THREE.CylinderGeometry(0.032, 0.032, 11.5, 6);
        const tube = new THREE.Mesh(tGeo, tubeMat);
        tube.position.set(tx, 10.2, 0.62);
        wallGroup.add(tube);
        this.disposables.push(tGeo);
      }

      this.group.add(wallGroup);
    }

    // ---- Overhead Catenary Power Cables draped high across the misty cyberpunk alley ----
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x090810 });
    this.disposables.push(cableMat);
    const cableConfigs: Array<[number, number, number, number]> = [
      [-6.5, 11.6, 12.2, 1.15],
      [-11.0, 12.8, 12.0, 1.35],
      [-15.8, 13.4, 13.8, 1.45],
      [-21.2, 12.2, 13.0, 1.25],
      [-26.5, 14.0, 13.2, 1.50],
    ];
    for (const [cz, yL, yR, sag] of cableConfigs) {
      for (let sub = 0; sub < 2; sub++) {
        const zOff = cz + sub * 0.42;
        const pts: THREE.Vector3[] = [];
        const segs = 14;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const x = THREE.MathUtils.lerp(-10.8, 10.8, t);
          const y = THREE.MathUtils.lerp(yL, yR, t) - 4.0 * sag * t * (1.0 - t) - sub * 0.28;
          pts.push(new THREE.Vector3(x, y, zOff));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const cGeo = new THREE.TubeGeometry(curve, 16, 0.024, 4, false);
        const cMesh = new THREE.Mesh(cGeo, cableMat);
        this.group.add(cMesh);
        this.disposables.push(cGeo);
      }
    }

    // Keep unused helper arrays cleanly referenced
    void KANJI_SIGNS;
    void LAT_SIGNS;
  }

  public update(elapsed: number, blend: number, audioEnergy: number): void {
    this.uTime.value = elapsed;
    this.uNeon.value = (0.94 + audioEnergy * 0.16) * blend;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
