/**
 * GPU-Instanced Moso Bamboo Grove (竹林) for Kyoto Bamboo Dreamworld (v7.1)
 *
 * Adapted & ported to TypeScript from:
 *   `jbang2004/long-wind` (`src/world/bamboo.js` & `dilateAlpha` from `src/world/foliage.js`) — MIT License
 *   https://github.com/jbang2004/long-wind
 *
 * Renders a lush, towering multi-layered Arashiyama Moso bamboo cathedral in ONLY 2 GPU draw calls:
 *   1. Instanced tapering arching culms with procedural internodes, chalky powder bands,
 *      age-varied jade/olive bark, breeze sway & aerial perspective dawn mist.
 *   2. Instanced botanical lanceolate bamboo leaf sprays generated onto a 2×2 alpha-dilated canvas
 *      atlas with golden-emerald backlit sun translucency & gentle wind flutter.
 */
import * as THREE from 'three';

const T0 = 0.45; // crown branches start around 45% culm height

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (r: number, g: number, b: number, a = 1) =>
  `rgba(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))},${a})`;

/** Alpha dilation from Long-Wind `foliage.js` so mipmapped alpha-cutout leaf cards never get dark halos */
function dilateAlpha(ctx: CanvasRenderingContext2D, w: number, h: number, passes = 6): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const alpha = new Uint8Array(w * h);
  const filled = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    alpha[i] = d[i * 4 + 3];
    filled[i] = alpha[i] > 8 ? 1 : 0;
  }
  const next = new Uint8Array(w * h);
  for (let p = 0; p < passes; p++) {
    next.set(filled);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (filled[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        if (x > 0 && filled[i - 1]) { r += d[(i - 1) * 4]; g += d[(i - 1) * 4 + 1]; b += d[(i - 1) * 4 + 2]; n++; }
        if (x < w - 1 && filled[i + 1]) { r += d[(i + 1) * 4]; g += d[(i + 1) * 4 + 1]; b += d[(i + 1) * 4 + 2]; n++; }
        if (y > 0 && filled[i - w]) { r += d[(i - w) * 4]; g += d[(i - w) * 4 + 1]; b += d[(i - w) * 4 + 2]; n++; }
        if (y < h - 1 && filled[i + w]) { r += d[(i + w) * 4]; g += d[(i + w) * 4 + 1]; b += d[(i + w) * 4 + 2]; n++; }
        if (n) {
          d[i * 4] = r / n;
          d[i * 4 + 1] = g / n;
          d[i * 4 + 2] = b / n;
          next[i] = 1;
        }
      }
    }
    filled.set(next);
  }
  let ar = 0, ag = 0, ab = 0, an = 0;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] > 8) { ar += d[i * 4]; ag += d[i * 4 + 1]; ab += d[i * 4 + 2]; an++; }
  }
  if (an) { ar /= an; ag /= an; ab /= an; }
  for (let i = 0; i < w * h; i++) {
    if (!filled[i]) { d[i * 4] = ar; d[i * 4 + 1] = ag; d[i * 4 + 2] = ab; }
    d[i * 4 + 3] = alpha[i];
  }
  ctx.putImageData(img, 0, 0);
}

const LEAF_PAL: Array<[number, number, number]> = [
  [54, 92, 34],
  [68, 108, 40],
  [82, 122, 46],
  [96, 134, 52],
  [62, 100, 44],
  [114, 140, 56],
  [76, 106, 38],
];

/** Lanceolate bamboo leaf with subtle sideways curve, bright midrib & occasional sunlit golden tip */
function drawLeaf(
  ctx: CanvasRenderingContext2D,
  L: number,
  W: number,
  col: [number, number, number],
  rng: () => number
): void {
  const [r, g, b] = col;
  const bend = (rng() - 0.5) * W * 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  const N = 10;
  const pts: Array<[number, number, number]> = [];
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const w =
      W *
      Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, t * 1.25), 0.75)), 1.1) *
      (1 - 0.35 * t) *
      (t > 0.95 ? 0.3 : 1);
    pts.push([w * 0.5, t * L, bend * t * t]);
  }
  for (const [w, y, o] of pts) ctx.lineTo(o + w, y);
  for (let i = pts.length - 1; i >= 0; i--) {
    const [w, y, o] = pts[i];
    ctx.lineTo(o - w, y);
  }
  ctx.closePath();
  const gr = ctx.createLinearGradient(-W, 0, W, L);
  gr.addColorStop(0, rgb(r * 0.8, g * 0.82, b * 0.8));
  gr.addColorStop(0.5, rgb(r, g, b));
  gr.addColorStop(1, rgb(r * 1.14, g * 1.12, b * 0.95));
  ctx.fillStyle = gr;
  ctx.fill();

  ctx.strokeStyle = rgb(r * 1.25, g * 1.22, b * 1.05, 0.55);
  ctx.lineWidth = Math.max(0.7, W * 0.09);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(bend * 0.25, L * 0.5, bend * 0.9, L * 0.93);
  ctx.stroke();

  if (rng() < 0.20) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = rgb(156, 138, 66, 0.52);
    ctx.fillRect(-W * 2, L * (0.7 + rng() * 0.2), W * 4, L);
    ctx.restore();
  }
}

function sprayCell(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  S: number,
  rng: () => number,
  dense: boolean
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, S, S);
  ctx.clip();
  ctx.translate(ox + S / 2, oy + S);
  ctx.scale(1, -1);

  const leaves: Array<{ x: number; y: number; a: number; L: number; W: number; col: [number, number, number]; k: number }> = [];
  const stroke = (pts: Array<[number, number]>, w0: number, w1: number, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      ctx.lineWidth = w0 + (w1 - w0) * (i / pts.length);
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  };
  const fan = (x: number, y: number, a: number, n: number, spread: number, lk: number) => {
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0;
      const la = a + u * spread + (rng() - 0.5) * 0.25;
      const L = S * (0.16 + rng() * 0.08) * lk;
      leaves.push({
        x,
        y,
        a: la,
        L,
        W: L * (0.13 + rng() * 0.05),
        col: LEAF_PAL[Math.floor(rng() * LEAF_PAL.length)],
        k: 0.84 + rng() * 0.34,
      });
    }
  };
  const twig = (a0: number, len: number, w: number) => {
    const pts: Array<[number, number]> = [[0, 0]];
    let x = 0, y = 0, a = a0;
    const segs = 14;
    const curl = (rng() - 0.5) * 0.05;
    const nodes: Array<[number, number, number]> = [];
    for (let i = 1; i <= segs; i++) {
      a += curl + (rng() - 0.5) * 0.05;
      x += (Math.sin(a) * len) / segs;
      y += (Math.cos(a) * len) / segs;
      pts.push([x, y]);
      if (y > S * 0.1 && i < segs) nodes.push([x, y, a]);
    }
    stroke(pts, w, w * 0.35, rgb(92, 102, 50));
    let side = rng() < 0.5 ? -1 : 1;
    for (const [nx, ny, na] of nodes) {
      if (rng() > (dense ? 0.95 : 0.90)) continue;
      side = -side;
      const t = ny / (S * 0.9);
      const ba = na + side * (0.55 + rng() * 0.45);
      const bl = S * (0.10 + rng() * 0.13) * (1.2 - 0.55 * t);
      const ex = nx + Math.sin(ba) * bl;
      const ey = ny + Math.cos(ba) * bl;
      stroke([[nx, ny], [ex, ey]], w * 0.45, w * 0.25, rgb(98, 108, 54));
      fan(ex, ey, ba + side * 0.25, (dense ? 4 : 3) + Math.floor(rng() * 3), 1.5 + rng() * 0.7, 1);
    }
    fan(x, y, a, 5 + Math.floor(rng() * 3), 1.9, 1.05);
  };

  if (dense) {
    twig(-0.28 + (rng() - 0.5) * 0.1, S * 0.90, S * 0.011);
    twig(0.30 + (rng() - 0.5) * 0.1, S * 0.82, S * 0.009);
    twig((rng() - 0.5) * 0.1, S * 0.62, S * 0.008);
  } else {
    twig((rng() - 0.5) * 0.2, S * 0.90, S * 0.012);
  }

  leaves.sort((p, q) => p.L - q.L);
  for (const l of leaves) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(-l.a);
    drawLeaf(ctx, l.L, l.W, [l.col[0] * l.k, l.col[1] * l.k, l.col[2] * l.k], rng);
    ctx.restore();
  }
  ctx.restore();
}

function buildBambooLeafAtlas(seed: number): THREE.CanvasTexture {
  const S = 384;
  const c = document.createElement('canvas');
  c.width = S * 2;
  c.height = S * 2;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(seed);
  for (let cell = 0; cell < 4; cell++) {
    sprayCell(ctx, (cell % 2) * S, Math.floor(cell / 2) * S, S, rng, cell === 3);
  }
  dilateAlpha(ctx, S * 2, S * 2, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

function buildCulmBaseGeo(radial = 8, rings = 16): THREE.BufferGeometry {
  const P: number[] = [];
  const N: number[] = [];
  const UV: number[] = [];
  const I: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const t = Math.pow(j / rings, 1.22);
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      P.push(cs, t, sn);
      N.push(cs, 0, sn);
      UV.push(i / radial, t);
    }
  }
  const row = radial + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      I.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  return g;
}

function buildCrownBaseGeo(rng: () => number, sprays = 18): THREE.BufferGeometry {
  const P: number[] = [];
  const N: number[] = [];
  const UV: number[] = [];
  const A: number[] = [];
  const I: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const out = new THREE.Vector3();
  const d = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  const base = new THREE.Vector3();
  const q = new THREE.Vector3();

  const quad = (
    t: number,
    o: THREE.Vector3,
    dir: THREE.Vector3,
    across: THREE.Vector3,
    L: number,
    W: number,
    cell: number,
    phase: number,
    nrm: THREE.Vector3
  ) => {
    const i0 = P.length / 3;
    const cu = (cell % 2) * 0.5;
    const cv = 0.5 - Math.floor(cell / 2) * 0.5;
    const flip = rng() < 0.5;
    for (let k = 0; k < 4; k++) {
      const u = k === 0 || k === 3 ? 0 : 1;
      const v = k < 2 ? 0 : 1;
      q.copy(o)
        .addScaledVector(dir, v * L)
        .addScaledVector(across, (u - 0.5) * W * (0.35 + 0.65 * v));
      q.y -= v * v * L * 0.14;
      P.push(q.x, q.y, q.z);
      N.push(nrm.x, nrm.y, nrm.z);
      UV.push(cu + (0.18 + (flip ? 1 - u : u) * 0.64) * 0.5, cv + v * 0.5);
      A.push(t, v, phase, 0);
    }
    I.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };

  const GA = Math.PI * (3 - Math.sqrt(5));
  let az = rng() * Math.PI * 2;
  for (let s = 0; s < sprays; s++) {
    const f = (s + 0.3 + rng() * 0.4) / sprays;
    const t = T0 + (0.98 - T0) * Math.pow(f, 0.75);
    az += GA + (rng() - 0.5) * 0.5;
    out.set(Math.cos(az), 0, Math.sin(az));
    const prof = 0.52 + 0.48 * Math.sin(Math.PI * Math.min(1, 0.1 + f * 0.9));
    const L = (0.95 + rng() * 0.72) * prof * (1 - 0.42 * f * f);
    const W = (0.85 + rng() * 0.55) * (0.8 + 0.2 * prof) * 0.78;
    const pitch = -0.38 + 0.48 * f - 1.0 * Math.max(0, f - 0.72) + (rng() - 0.5) * 0.28;
    d.copy(out).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)).normalize();
    a.crossVectors(up, d).normalize();
    b.crossVectors(d, a).normalize();
    base.copy(out).multiplyScalar(0.03);
    const phase = rng() * 6.283;
    const cell = Math.floor(rng() * 4);
    n.copy(out).multiplyScalar(0.55).addScaledVector(up, 0.5).addScaledVector(b, 0.3).normalize();
    const roll = (rng() - 0.5) * 1.25;
    const acr = a.clone().multiplyScalar(Math.cos(roll)).addScaledVector(b, Math.sin(roll));
    quad(t, base, d, acr, L, W, cell, phase, n);
    if (f <= 0.72 && rng() < 0.75) {
      const rr = (rng() < 0.5 ? -1 : 1) * (0.62 + rng() * 0.24);
      const acr2 = a.clone().multiplyScalar(Math.cos(rr)).addScaledVector(b, Math.sin(rr)).normalize();
      quad(t, base, d, acr2, L * 0.90, W * 0.82, Math.floor(rng() * 4), phase + 0.4, n);
    }
  }

  // Top arching bamboo leaf tuft
  for (let k = 0; k < 2; k++) {
    const ang = rng() * Math.PI;
    out.set(Math.cos(ang), 0, Math.sin(ang));
    d.set(out.x * 0.35, 1, out.z * 0.35).normalize();
    a.crossVectors(up, out).normalize();
    n.set(0, 1, 0).addScaledVector(out, 0.3).normalize();
    quad(0.97, base.set(0, 0, 0), d, a, 0.92, 0.95, 0, rng() * 6.283, n);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I);
  return g;
}

const BAMBOO_COMMON_GLSL = /* glsl */ `
  attribute vec4 aI0; // base xyz, yaw
  attribute vec4 aI1; // height, radius, lean x, lean z
  attribute vec4 aI2; // phase, age, node spacing, floor = first-branch % + fract = crown scale / 2
  uniform float uTime;

  vec3 bbRotY(vec3 p, float c, float s) {
    return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  }

  vec3 bbWind(vec3 p, float phase) {
    float t = uTime * 0.85;
    float gust = 0.65 + 0.35 * sin(t * 0.55 + p.x * 0.14 + p.z * 0.11);
    float wx = sin(t * 1.15 + phase + p.z * 0.18) * 0.24 + cos(t * 0.68 + p.x * 0.22) * 0.12;
    float wz = cos(t * 0.96 + phase * 1.3 + p.x * 0.16) * 0.18;
    return vec3(wx, 0.0, wz) * gust;
  }

  vec3 bbAxis(float t, float H, out vec3 sw) {
    sw = bbWind(aI0.xyz + vec3(0.0, H * 0.65, 0.0), aI2.x) * (0.28 + 0.022 * H);
    float bk = t * (0.3 + 0.7 * t);
    vec2 ld = vec2(aI1.z, aI1.w);
    float ll = length(ld);
    vec2 dd = ll > 1e-3 ? ld / ll : vec2(cos(aI2.x), sin(aI2.x));
    float tip = smoothstep(0.55, 1.0, t);
    float droop = (0.45 + 0.16 * H) * (0.35 + 0.65 * fract(aI2.x * 3.31)) * tip * tip;
    return vec3(aI1.z, 0.0, aI1.w) * bk + vec3(dd.x, -0.45 * tip, dd.y) * droop + sw * (t * t);
  }
`;

const BAMBOO_NOISE_GLSL = /* glsl */ `
  float bbHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bbVNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(bbHash(i), bbHash(i + vec2(1.0, 0.0)), f.x),
      mix(bbHash(i + vec2(0.0, 1.0)), bbHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
`;

interface CulmSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  h: number;
  r: number;
  lx: number;
  lz: number;
  phase: number;
  age: number;
  sp: number;
  ts: number;
  ck: number;
}

/**
 * Complete GPU-instanced Arashiyama Moso Bamboo Grove with organic multi-stem clumps framing
 * the left & right Rurikō-in mirror pond banks + far misty dawn backdrop!
 */
export class LongWindBambooGrove {
  public readonly group = new THREE.Group();
  public readonly uTime = { value: 0 };

  private readonly culmMat: THREE.MeshStandardMaterial;
  private readonly crownMat: THREE.MeshStandardMaterial;
  private readonly leafTex: THREE.CanvasTexture;
  private readonly culmGeo: THREE.InstancedBufferGeometry;
  private readonly crownGeo: THREE.InstancedBufferGeometry;

  constructor() {
    this.group.name = 'long-wind-moso-bamboo-grove';
    const rng = mulberry32(2026071);
    const TAU = Math.PI * 2;
    const fogCol = new THREE.Color('#254236');
    const sunCol = new THREE.Color('#ffdfa0');
    const sunDir = new THREE.Vector3(0.42, 0.48, -0.77).normalize();

    // Generate organic Arashiyama bamboo clumps around the central Rurikō-in mirror sanctuary
    // Strict clearance keeps central credenza + giant vinyl + lyrics vista 100% open & serene!
    const clumps: Array<{ x: number; z: number; n: number; spread: number; hRange: [number, number]; archIn: number }> = [
      // Near-mid LEFT mossy embankment cathedral clumps (rich lush framing!)
      { x: -6.8, z: -2.6, n: 6, spread: 0.72, hRange: [10.5, 13.8], archIn: 1.45 },
      { x: -8.6, z: -0.4, n: 5, spread: 0.80, hRange: [10.0, 13.0], archIn: 1.15 },
      { x: -6.6, z: -7.2, n: 7, spread: 0.78, hRange: [11.5, 15.0], archIn: 1.60 },
      { x: -9.8, z: -5.4, n: 7, spread: 0.95, hRange: [11.5, 15.5], archIn: 1.10 },
      { x: -7.2, z: -12.4, n: 8, spread: 0.90, hRange: [12.0, 16.2], archIn: 1.55 },
      { x: -11.4, z: -10.8, n: 7, spread: 1.05, hRange: [12.5, 16.8], archIn: 0.90 },
      { x: -13.5, z: -4.2, n: 6, spread: 1.10, hRange: [11.0, 15.2], archIn: 0.80 },
      { x: -10.2, z: 2.8, n: 5, spread: 0.85, hRange: [9.8, 13.2], archIn: 0.85 },

      // Near-mid RIGHT mossy embankment cathedral clumps (asymmetric organic Zen balance!)
      { x: 7.2, z: -3.2, n: 6, spread: 0.74, hRange: [10.5, 14.0], archIn: 1.45 },
      { x: 9.0, z: -0.6, n: 5, spread: 0.82, hRange: [10.2, 13.2], archIn: 1.10 },
      { x: 6.8, z: -8.0, n: 7, spread: 0.80, hRange: [11.8, 15.4], archIn: 1.65 },
      { x: 10.2, z: -5.8, n: 7, spread: 0.95, hRange: [11.8, 15.8], archIn: 1.05 },
      { x: 7.6, z: -13.2, n: 8, spread: 0.92, hRange: [12.2, 16.5], archIn: 1.55 },
      { x: 11.8, z: -11.4, n: 7, spread: 1.08, hRange: [12.5, 17.0], archIn: 0.85 },
      { x: 13.8, z: -4.8, n: 6, spread: 1.12, hRange: [11.2, 15.4], archIn: 0.80 },
      { x: 10.4, z: 2.6, n: 5, spread: 0.88, hRange: [9.8, 13.4], archIn: 0.80 },

      // Deep misty mid-far corridor groves framing the golden dawn mist aisle
      { x: -6.2, z: -17.8, n: 7, spread: 0.95, hRange: [12.5, 17.0], archIn: 1.25 },
      { x: -10.6, z: -18.5, n: 7, spread: 1.15, hRange: [13.0, 17.5], archIn: 0.70 },
      { x: -15.2, z: -15.2, n: 6, spread: 1.20, hRange: [12.5, 16.8], archIn: 0.55 },
      { x: 6.4, z: -18.2, n: 7, spread: 0.95, hRange: [12.5, 17.2], archIn: 1.25 },
      { x: 10.8, z: -19.0, n: 7, spread: 1.15, hRange: [13.0, 17.5], archIn: 0.70 },
      { x: 15.5, z: -15.8, n: 6, spread: 1.20, hRange: [12.5, 16.8], archIn: 0.55 },

      // Distant ethereal mist-shrouded backdrop groves (leaves serene central dawn corridor at |x| < 3.6!)
      { x: -4.8, z: -24.5, n: 6, spread: 1.10, hRange: [13.5, 18.2], archIn: 0.75 },
      { x: 5.0, z: -25.0, n: 6, spread: 1.10, hRange: [13.5, 18.2], archIn: 0.75 },
      { x: -9.8, z: -25.8, n: 6, spread: 1.30, hRange: [14.0, 18.5], archIn: 0.45 },
      { x: 10.2, z: -26.2, n: 6, spread: 1.30, hRange: [14.0, 18.5], archIn: 0.45 },
    ];

    const culms: CulmSpec[] = [];
    for (const cl of clumps) {
      const pts: Array<[number, number]> = [];
      for (let k = 0, tries = 0; k < cl.n && tries < cl.n * 8; tries++) {
        const a = rng() * TAU;
        const rr = cl.spread * Math.sqrt(rng());
        const cx = cl.x + Math.cos(a) * rr;
        const cz = cl.z + Math.sin(a) * rr;
        // Strict sanctuary & vinyl corridor clearance
        if (Math.hypot(cx, cz) < 5.7) continue;
        if (cz > -16.5 && Math.abs(cx) < 5.4) continue;
        if (cz > -24.5 && Math.abs(cx) < 3.8) continue;
        if (pts.some((p) => (p[0] - cx) ** 2 + (p[1] - cz) ** 2 < 0.24 * 0.24)) continue;
        pts.push([cx, cz]);
        k++;
      }

      const inwardX = cl.x < 0 ? 1 : -1;
      for (const [cx, cz] of pts) {
        const h = cl.hRange[0] + (cl.hRange[1] - cl.hRange[0]) * Math.pow(rng(), 0.82);
        const age = rng() < 0.24 ? 0.62 + rng() * 0.36 : rng() * 0.62;
        const r = 0.044 + 0.028 * THREE.MathUtils.clamp((h - 9) / 9, 0, 1) + (rng() - 0.5) * 0.010;
        const ox = cx - cl.x;
        const oz = cz - cl.z;
        const ol = Math.hypot(ox, oz) || 1;
        const splay = 0.32 + rng() * 0.72;
        const ra = rng() * TAU;
        const lx = (ox / ol) * splay + Math.cos(ra) * 0.42 + inwardX * cl.archIn * (0.45 + rng() * 0.75);
        const lz = (oz / ol) * splay + Math.sin(ra) * 0.42;

        // First branches at 34–54% height so lush feathery foliage frames the lower-mid canopy nicely
        const ts = Math.round(100 * (0.34 + 0.20 * rng()));
        const ck = Math.min(1.88, Math.pow(h / 11.5, 0.58) * (0.95 + rng() * 0.35));

        culms.push({
          x: cx,
          y: -0.06,
          z: cz,
          yaw: rng() * TAU,
          h,
          r,
          lx: (lx * h) / 12,
          lz: (lz * h) / 12,
          phase: rng() * 40,
          age,
          sp: 0.34 + rng() * 0.14,
          ts,
          ck,
        });
      }
    }

    // Pack shared interleaved instance buffer (12 floats per culm = 3 vec4 attributes)
    const STRIDE = 12;
    const data = new Float32Array(culms.length * STRIDE);
    culms.forEach((c, i) => {
      const o = i * STRIDE;
      data[o + 0] = c.x;
      data[o + 1] = c.y;
      data[o + 2] = c.z;
      data[o + 3] = c.yaw;
      data[o + 4] = c.h;
      data[o + 5] = c.r;
      data[o + 6] = c.lx;
      data[o + 7] = c.lz;
      data[o + 8] = c.phase;
      data[o + 9] = c.age;
      data[o + 10] = c.sp;
      data[o + 11] = c.ts + Math.min(0.99, c.ck * 0.5);
    });
    const ibuf = new THREE.InstancedInterleavedBuffer(data, STRIDE);

    const makeInstGeo = (base: THREE.BufferGeometry): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const k in base.attributes) {
        g.setAttribute(k, base.attributes[k]);
      }
      g.setAttribute('aI0', new THREE.InterleavedBufferAttribute(ibuf, 4, 0));
      g.setAttribute('aI1', new THREE.InterleavedBufferAttribute(ibuf, 4, 4));
      g.setAttribute('aI2', new THREE.InterleavedBufferAttribute(ibuf, 4, 8));
      g.instanceCount = culms.length;
      return g;
    };

    const culmBase = buildCulmBaseGeo(8, 16);
    const crownBase = buildCrownBaseGeo(rng, 18);
    this.culmGeo = makeInstGeo(culmBase);
    this.crownGeo = makeInstGeo(crownBase);
    this.leafTex = buildBambooLeafAtlas(71042);

    // ---- 1. Instanced Moso Bamboo Culm Material (Long-Wind procedural nodes + powder + morning mist) ----
    this.culmMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.0,
      envMapIntensity: 0.75,
    });
    this.culmMat.customProgramCacheKey = () => 'lw-bamboo-culm-v1';
    this.culmMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uBbFogColor = { value: fogCol };
      sh.uniforms.uBbSunColor = { value: sunCol };
      sh.uniforms.uBbSunDir = { value: sunDir };

      sh.vertexShader = sh.vertexShader
        .replace(
          'void main() {',
          `${BAMBOO_COMMON_GLSL}
          varying vec4 vBB;
          varying vec2 vBB2;
          varying vec3 vBbWPos;
          void bbCulm(out vec3 P, out vec3 Nn) {
            float t = position.y, H = aI1.x, R = aI1.y;
            float along = t * H;
            float r = R * (1.0 - 0.60 * pow(t, 1.5)) * (1.0 + 0.28 * exp(-along * 5.0)) * (1.0 - 0.72 * smoothstep(0.86, 1.0, t));
            float c = cos(aI0.w), s = sin(aI0.w);
            vec3 sw;
            vec3 ax = bbAxis(t, H, sw);
            vec3 ring = bbRotY(vec3(position.x * r, 0.0, position.z * r), c, s);
            P = aI0.xyz + vec3(0.0, along, 0.0) + ax + ring;
            vec3 slope = (vec3(aI1.z, 0.0, aI1.w) * (0.3 + 1.4 * t) + sw * 2.0 * t) / H;
            vec3 n = bbRotY(vec3(position.x, 0.0, position.z), c, s);
            Nn = normalize(n - vec3(0.0, dot(n, slope), 0.0));
          }
          void main() {`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 bbP, objectNormal;
          bbCulm(bbP, objectNormal);
          vBB = vec4(position.y * aI1.x, uv.x, aI2.y, aI2.z);
          vBB2 = vec2(fract(aI2.x * 0.1591), position.y);`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = bbP;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvBbWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      sh.fragmentShader = sh.fragmentShader
        .replace(
          'void main() {',
          `${BAMBOO_NOISE_GLSL}
          uniform vec3 uBbFogColor;
          uniform vec3 uBbSunColor;
          uniform vec3 uBbSunDir;
          varying vec4 vBB;
          varying vec2 vBB2;
          varying vec3 vBbWPos;
          float bbNodeDn;
          float bbAA;
          float bbAge;
          void main() {`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            float along = vBB.x, around = vBB.y, age = vBB.z, sp = vBB.w, seed = vBB2.x * 97.0;
            bbAge = age;
            vec3 cY = vec3(0.085, 0.210, 0.065), cM = vec3(0.145, 0.225, 0.075), cO = vec3(0.24, 0.23, 0.12);
            vec3 c = age < 0.5 ? mix(cY, cM, age * 2.0) : mix(cM, cO, age * 2.0 - 1.0);
            float n1 = bbVNoise(vec2(around * 22.0, along * 0.9 + seed));
            float n2 = bbVNoise(vec2(around * 7.0 + seed, along * 3.1));
            c *= 0.84 + 0.26 * n1 + 0.10 * n2;
            float spx = sp * mix(0.55, 1.0, smoothstep(0.0, 2.5, along));
            float f = fract(along / spx);
            float dn = (f < 0.5 ? f : f - 1.0) * spx;
            bbNodeDn = dn;
            bbAA = clamp(1.0 - fwidth(along) * 18.0, 0.0, 1.0);
            float line = exp(-pow(dn / 0.0055, 2.0));
            float ridge = exp(-pow((dn - 0.012) / 0.009, 2.0));
            float powder = smoothstep(-0.058, -0.030, dn) * (1.0 - smoothstep(-0.012, -0.004, dn));
            c = mix(c, vec3(0.46, 0.50, 0.44), powder * 0.60 * (1.0 - age) * bbAA);
            c *= 1.0 - 0.58 * line * bbAA;
            c *= 1.0 + 0.24 * ridge * bbAA;
            c = mix(vec3(0.10, 0.09, 0.06), c, smoothstep(0.05, 0.6, along));
            c *= mix(0.68, 1.0, smoothstep(0.0, 0.45, vBB2.y));
            diffuseColor.rgb = c;
          }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.28, 0.68, bbAge) + 0.22 * exp(-pow(bbNodeDn / 0.01, 2.0));'
        )
        .replace(
          '#include <fog_fragment>',
          `{
            vec3 atmoV = normalize(cameraPosition - vBbWPos);
            float d = length(cameraPosition - vBbWPos);
            float distAmt = 1.0 - exp(-pow(max(0.0, d - 6.0) * 0.026, 1.32));
            float hMist = exp(-max(0.0, vBbWPos.y - 0.1) / 2.6) * smoothstep(6.0, 16.0, d) * 0.44;
            float mie = pow(clamp(dot(-atmoV, uBbSunDir), 0.0, 1.0), 4.0) * 0.42;
            vec3 mistC = mix(uBbFogColor, uBbSunColor, mie);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mistC, clamp(distAmt + hMist * (1.0 - distAmt * 0.6), 0.0, 0.92));
          }`
        );
    };

    // ---- 2. Instanced Botanical Bamboo Leaf Spray Crown Material (Backlit SSS + Breeze Flutter + Mist) ----
    this.crownMat = new THREE.MeshStandardMaterial({
      map: this.leafTex,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.45,
    });
    this.crownMat.customProgramCacheKey = () => 'lw-bamboo-crown-v1';
    this.crownMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uBbFogColor = { value: fogCol };
      sh.uniforms.uBbSunColor = { value: sunCol };
      sh.uniforms.uBbSunDir = { value: sunDir };

      sh.vertexShader = sh.vertexShader
        .replace(
          'void main() {',
          `${BAMBOO_COMMON_GLSL}
          attribute vec4 aLeaf;
          varying float vLeafAO;
          varying vec3 vBBTint;
          varying vec3 vBbWPos;
          void bbCrown(out vec3 P, out vec3 Nn) {
            float H = aI1.x;
            float tS = floor(aI2.w) * 0.01;
            float t = tS + (1.0 - tS) * (aLeaf.x - ${T0.toFixed(3)}) / ${(1 - T0).toFixed(3)};
            float c = cos(aI0.w), s = sin(aI0.w);
            vec3 sw;
            vec3 ax = bbAxis(t, H, sw);
            float k = fract(aI2.w) * 2.0;
            vec3 lp = bbRotY(position * k, c, s);
            Nn = bbRotY(normal, c, s);
            float ph = aLeaf.z + aI2.x;
            vec3 fl = vec3(
              sin(uTime * 3.8 + ph * 7.0),
              0.7 * sin(uTime * 3.1 + ph * 5.0),
              sin(uTime * 4.4 + ph * 3.0)
            ) * (0.045 * aLeaf.y);
            P = aI0.xyz + vec3(0.0, t * H, 0.0) + ax + lp + fl + sw * (0.28 * aLeaf.y * length(position.xz) * k);
            vLeafAO = mix(0.62, 1.0, smoothstep(tS - 0.05, 1.0, t)) * (0.82 + 0.18 * aLeaf.y);
          }
          void main() {`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 bbP, objectNormal;
          bbCrown(bbP, objectNormal);
          vBBTint = mix(vec3(1.0), vec3(1.16, 1.12, 0.74), smoothstep(0.55, 1.0, aI2.y) * 0.75) * (0.85 + 0.30 * fract(aI2.x * 3.71));`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = bbP;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvBbWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      sh.fragmentShader = sh.fragmentShader
        .replace(
          'void main() {',
          `uniform vec3 uBbFogColor;
          uniform vec3 uBbSunColor;
          uniform vec3 uBbSunDir;
          varying float vLeafAO;
          varying vec3 vBBTint;
          varying vec3 vBbWPos;
          void main() {`
        )
        .replace(
          '#include <alphatest_fragment>',
          `#ifdef USE_MAP
            vec2 bbDx = dFdx(vMapUv * 768.0), bbDy = dFdy(vMapUv * 768.0);
            float bbLod = 0.5 * log2(max(max(dot(bbDx, bbDx), dot(bbDy, bbDy)), 1e-6));
            diffuseColor.a *= 1.0 + max(bbLod, 0.0) * 0.16;
          #endif
          {
            vec3 fN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
            diffuseColor.a *= smoothstep(0.05, 0.28, abs(dot(fN, normalize(vViewPosition))));
          }
          #include <alphatest_fragment>`
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= vBBTint * vLeafAO;'
        )
        .replace(
          '#include <fog_fragment>',
          `{
            vec3 atmoV = normalize(cameraPosition - vBbWPos);
            float d = length(cameraPosition - vBbWPos);
            // Warm backlit emerald leaf translucency against the Kyoto morning sun!
            float backSun = pow(clamp(dot(atmoV, -uBbSunDir), 0.0, 1.0), 3.0);
            gl_FragColor.rgb += diffuseColor.rgb * vec3(1.15, 1.25, 0.72) * (0.20 + backSun * 0.65);

            float distAmt = 1.0 - exp(-pow(max(0.0, d - 6.0) * 0.026, 1.32));
            float hMist = exp(-max(0.0, vBbWPos.y - 0.1) / 2.8) * smoothstep(6.0, 16.0, d) * 0.40;
            float mie = pow(clamp(dot(-atmoV, uBbSunDir), 0.0, 1.0), 4.0) * 0.44;
            vec3 mistC = mix(uBbFogColor, uBbSunColor, mie);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mistC, clamp(distAmt + hMist * (1.0 - distAmt * 0.6), 0.0, 0.92));
          }`
        );
    };

    const culmMesh = new THREE.Mesh(this.culmGeo, this.culmMat);
    culmMesh.frustumCulled = false;
    const crownMesh = new THREE.Mesh(this.crownGeo, this.crownMat);
    crownMesh.frustumCulled = false;
    this.group.add(culmMesh, crownMesh);
  }

  public update(elapsed: number): void {
    this.uTime.value = elapsed;
  }

  public dispose(): void {
    this.culmGeo.dispose();
    this.crownGeo.dispose();
    this.culmMat.dispose();
    this.crownMat.dispose();
    this.leafTex.dispose();
  }
}
