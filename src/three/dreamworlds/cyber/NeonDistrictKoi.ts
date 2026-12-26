/**
 * Holographic Glowing Swimming Koi for Cyber Neon Alley (v7.1)
 *
 * Adapted & ported to TypeScript from:
 *   `iamtechartist/threejs-neon-street` (`src/koi.js`) — MIT License
 *   https://github.com/iamtechartist/threejs-neon-street
 *
 * Each fish is a single procedural mesh laid along +X (head at +0.5, unit length) that the vertex
 * shader bends smoothly along the spline history its own head has swum, adding a swimming wave
 * growing toward the tail and fluttering fin veils. Rendered as luminous light: glowing scale rims,
 * translucent shimmering fins, and trailing sparks drifting down into the neon rain.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const NS = 24;
const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Polyline {
  len: number;
  pts: THREE.Vector3[];
  at(s: number, out?: THREE.Vector3): THREE.Vector3;
  project(p: THREE.Vector3, s0: number, fwd?: number): number;
}

function createClosedPolyline(points: THREE.Vector3[], step = 0.22): Polyline {
  const curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
  const len = curve.getLength();
  const n = Math.max(12, Math.round(len / step));
  const pts = curve.getSpacedPoints(n);
  const ab = new THREE.Vector3();
  const ap = new THREE.Vector3();
  const idx = (i: number) => ((i % n) + n) % n;

  return {
    len,
    pts,
    at(s: number, out = new THREE.Vector3()): THREE.Vector3 {
      const f = ((((s % len) + len) % len) / len) * n;
      const i = Math.min(n - 1, Math.floor(f));
      return out.lerpVectors(pts[i], pts[i + 1], f - i);
    },
    project(p: THREE.Vector3, s0: number, fwd = 3.2): number {
      const i0 = Math.floor((s0 / len) * n);
      const i1 = i0 + Math.ceil((fwd / len) * n) + 1;
      let best = s0;
      let bd = 1e9;
      for (let i = i0; i < i1; i++) {
        const a = pts[idx(i)];
        const b = pts[idx(i) + 1 > n ? 0 : idx(i) + 1];
        ab.subVectors(b, a);
        ap.subVectors(p, a);
        const t = clamp(ap.dot(ab) / Math.max(ab.lengthSq(), 1e-9), 0, 1);
        const d = ap.addScaledVector(ab, -t).lengthSq();
        if (d < bd) {
          bd = d;
          best = ((i + t) / n) * len;
        }
      }
      return Math.max(s0, best);
    },
  };
}

function createProceduralKoiGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = (i / 24) * 0.84;
    const r = 0.088 * Math.pow(Math.sin(Math.PI * Math.pow(u / 0.84, 0.62)), 0.75) + 0.004;
    prof.push(new THREE.Vector2(r, u));
  }
  const body = new THREE.LatheGeometry(prof, 20);
  body.rotateZ(Math.PI / 2);
  body.translate(0.5, 0, 0);
  body.scale(1, 1.25, 0.8);
  parts.push(body);

  const fan = (pts: Array<[number, number, number]>): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const v: number[] = [];
    const idx: number[] = [];
    for (const p of pts) v.push(p[0], p[1], p[2]);
    for (let i = 1; i + 1 < pts.length; i++) idx.push(0, i, i + 1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        pts.flatMap((p) => [0.5 - p[0], 0.5]),
        2
      )
    );
    return g;
  };

  parts.push(
    // Tail fan
    fan([
      [-0.3, 0, 0],
      [-0.5, 0.17, 0],
      [-0.46, 0.06, 0],
      [-0.5, 0, 0],
      [-0.46, -0.06, 0],
      [-0.5, -0.17, 0],
    ]),
    // Dorsal fin
    fan([
      [0.18, 0.09, 0],
      [0.0, 0.21, 0],
      [-0.12, 0.2, 0],
      [-0.16, 0.07, 0],
    ]),
    // Pectoral fins
    fan([
      [0.22, -0.05, 0.05],
      [0.1, -0.16, 0.16],
      [0.02, -0.1, 0.12],
      [0.12, -0.04, 0.05],
    ]),
    fan([
      [0.22, -0.05, -0.05],
      [0.1, -0.16, -0.16],
      [0.02, -0.1, -0.12],
      [0.12, -0.04, -0.05],
    ]),
    // Anal fin
    fan([
      [-0.08, -0.07, 0],
      [-0.16, -0.17, 0],
      [-0.24, -0.12, 0],
      [-0.2, -0.05, 0],
    ])
  );

  const nonIndexed = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') {
        n.deleteAttribute(k);
      }
    }
    return n;
  });
  const merged = mergeGeometries(nonIndexed, false);
  for (const g of parts) g.dispose();
  for (const g of nonIndexed) g.dispose();
  if (!merged) {
    throw new Error('[NeonDistrictKoi] Failed to merge koi geometry');
  }
  return merged;
}

function createKoiSkinTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const R = seededRng(seed * 997 + 17);
  g.fillStyle = '#fff4ea';
  g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = R() < 0.6 ? '#ff5a2a' : '#e02a3a';
    g.beginPath();
    g.ellipse(R() * 256, R() * 128, 14 + R() * 36, 8 + R() * 22, R() * 3, 0, TAU);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function computeFinFactor(geo: THREE.BufferGeometry, tailAt = 0.74): Float32Array {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const n = p.count;
  const B = 48;
  const rs: number[][] = Array.from({ length: B }, () => []);
  const cy = new Float32Array(B);
  const cz = new Float32Array(B);
  const cn = new Float32Array(B);

  for (let i = 0; i < n; i++) {
    const b = clamp(Math.floor((0.5 - p.getX(i)) * B), 0, B - 1);
    cy[b] += p.getY(i);
    cz[b] += p.getZ(i);
    cn[b]++;
  }
  for (let b = 0; b < B; b++) {
    cy[b] /= cn[b] || 1;
    cz[b] /= cn[b] || 1;
  }
  for (let i = 0; i < n; i++) {
    const b = clamp(Math.floor((0.5 - p.getX(i)) * B), 0, B - 1);
    rs[b].push(Math.hypot((p.getY(i) - cy[b]) * 0.8, (p.getZ(i) - cz[b]) * 1.25));
  }
  const med = rs.map((a) => {
    if (!a.length) return 0.02;
    a.sort((x, y) => x - y);
    return a[Math.floor(a.length * 0.3)];
  });
  const sm = med.map((_, b) => {
    const w = [-2, -1, 0, 1, 2].map((d) => med[clamp(b + d, 0, B - 1)]).sort((x, y) => x - y);
    return (w[0] + w[1] + w[2]) / 3;
  });

  const fin = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = 0.5 - p.getX(i);
    const b = clamp(Math.floor(u * B), 0, B - 1);
    const r = Math.hypot((p.getY(i) - cy[b]) * 0.8, (p.getZ(i) - cz[b]) * 1.25);
    const body = Math.max(sm[b], 0.012);
    const f = clamp((r - body * 1.25) / (body * 0.9 + 0.01), 0, 1);
    const tail = clamp((u - tailAt) / 0.08, 0, 1);
    fin[i] = Math.max(f, tail);
  }
  return fin;
}

const KOI_VERT = /* glsl */ `
  uniform vec3 uP[${NS}];
  uniform vec3 uS[${NS}];
  uniform float uLen, uT, uBeat, uPhase, uSwim, uTail;
  attribute float aFin;
  varying vec3 vN, vW, vR;
  varying vec2 vUv;
  varying float vFin;

  vec3 cm(vec3 a, vec3 b, vec3 c, vec3 d, float t) {
    return 0.5 * ((2.0 * b) + (-a + c) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (-a + 3.0 * b - 3.0 * c + d) * t * t * t);
  }
  vec3 cd(vec3 a, vec3 b, vec3 c, vec3 d, float t) {
    return 0.5 * ((-a + c) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * t + 3.0 * (-a + 3.0 * b - 3.0 * c + d) * t * t);
  }

  void main() {
    float u = clamp(0.5 - position.x, 0.0, 1.0);
    float f = u * ${(NS - 1).toFixed(1)};
    int i = int(min(floor(f), ${(NS - 2).toFixed(1)}));
    float t = f - float(i);
    vec3 p0 = uP[max(i - 1, 0)];
    vec3 p1 = uP[i];
    vec3 p2 = uP[i + 1];
    vec3 p3 = uP[min(i + 2, ${NS - 1})];
    vec3 c = cm(p0, p1, p2, p3, t);
    vec3 T = normalize(cd(p0, p1, p2, p3, t));
    vec3 S = normalize(mix(uS[i], uS[i + 1], t));
    vec3 Y = normalize(cross(S, -T));

    float ph = uT * uBeat * 6.2832 - u * 5.6 + uPhase;
    float amp = 0.01 + 0.07 * u * u;
    float w = amp * sin(ph) * uSwim;
    float slope = (0.14 * u * sin(ph) - amp * 5.6 * cos(ph)) * uSwim;
    T = normalize(T + S * slope);
    S = normalize(cross(-T, Y));

    float out_ = length(position.yz);
    float fl = aFin * (0.012 + 0.16 * out_) * sin(ph * 1.35 - out_ * 16.0 - u * 3.0) + aFin * out_ * 0.22 * slope;
    vec3 wp = c + (S * (w + position.z + fl * (0.6 + 0.4 * step(uTail, u))) + Y * position.y) * uLen;

    vW = wp;
    vR = position;
    vUv = uv;
    vFin = aFin;
    vN = normalize(-T * normal.x + Y * normal.y + S * normal.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const KOI_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uTint, uEye;
  uniform float uT, uGlow, uBlend, uFinPass, uTail, uSeed;
  varying vec3 vN, vW, vR;
  varying vec2 vUv;
  varying float vFin;

  float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  vec4 scaleCell(vec2 p) {
    float r0 = floor(p.x) - 1.0;
    for (int j = 0; j < 3; j++) {
      float r = r0 + float(j);
      float off = 0.5 * mod(r, 2.0);
      float c = floor(p.y - off + 0.5) + off;
      vec2 d = (p - vec2(r, c)) / vec2(1.62, 0.57);
      float l = length(d);
      if (l < 1.0) return vec4(1.0 - l, r, c, d.x);
    }
    return vec4(0.5, r0, floor(p.y), 0.0);
  }

  void main() {
    if (uBlend <= 0.002) discard;

    vec3 V = normalize(cameraPosition - vW);
    vec3 N = normalize(vN);
    float nv = abs(dot(N, V));
    float fr = pow(1.0 - nv, 2.6);
    float u = 0.5 - vR.x;
    float bodyU = u / uTail;

    vec3 skin = texture2D(uMap, vUv).rgb;
    vec3 soft = texture2D(uMap, vUv, 3.5).rgb;
    float lum = dot(skin, vec3(0.3, 0.5, 0.2));
    float fine = clamp((lum - dot(soft, vec3(0.3, 0.5, 0.2))) * 7.0, 0.0, 1.0);

    float v = clamp(vR.y / 0.05, -1.0, 1.0);
    float k1 = smoothstep(0.22, 0.42, bodyU);
    float k2 = smoothstep(0.62, 1.0, bodyU);
    vec3 top = mix(mix(vec3(1.0, 0.04, 0.24), vec3(1.0, 0.08, 0.54), k1), vec3(0.75, 0.10, 0.95), k2);
    vec3 mid = mix(mix(vec3(1.0, 0.14, 0.18), vec3(1.0, 0.36, 0.08), k1), vec3(0.62, 0.16, 1.0), k2);
    vec3 low = mix(mix(vec3(1.0, 0.28, 0.20), vec3(1.0, 0.18, 0.54), k1), vec3(0.22, 0.28, 1.0), k2);
    vec3 base = v > 0.0 ? mix(mid, top, smoothstep(0.0, 0.8, v)) : mix(mid, low, smoothstep(0.0, 0.8, -v));

    vec2 gc = vR.xy * 330.0;
    vec2 gi = floor(gc);
    float glint = step(0.988, h1(gi + floor(vR.z * 90.0)))
      * (1.0 - smoothstep(0.1, 0.45, length(gc - gi - 0.5)))
      * (0.5 + 0.5 * sin(uT * (3.0 + 5.0 * h1(gi)) + vR.x * 80.0));

    // Gentle distance rain-haze attenuation so koi sits naturally inside the cyber alley
    float dist = length(cameraPosition - vW);
    float haze = smoothstep(42.0, 12.0, dist);

    if (uFinPass < 0.5) {
      float ang = atan(vR.z, vR.y + 0.004);
      vec4 sc = scaleCell(vec2(u * 36.0, ang * 2.25));
      float on = smoothstep(0.27, 0.34, bodyU) * (1.0 - smoothstep(0.93, 1.03, bodyU)) * (1.0 - vFin);
      float line = (1.0 - smoothstep(0.0, 0.075, sc.x)) * smoothstep(-0.1, 0.25, sc.w);
      float pane = 0.34 + 0.7 * smoothstep(0.5, 0.0, sc.x) * smoothstep(-0.1, 0.7, sc.w);
      float rnd = 0.72 + 0.56 * h1(sc.yz + uSeed);
      vec3 flank = base * pane * rnd * 0.8 + (base + vec3(1.0, 0.6, 0.3) * 0.7) * line;
      vec3 head = base * (0.5 + 0.36 * nv) * (0.9 + 0.4 * fine) + vec3(1.0, 0.35, 0.05) * smoothstep(-0.1, -1.0, v) * 0.3 * (1.0 - k1);
      vec3 col = mix(head, flank, on) + vec3(1.0, 0.22, 0.5) * fr * 0.95 + vec3(1.0, 0.8, 0.9) * glint * 0.6;

      vec2 e = (vR.xy - uEye.xy) / uEye.z;
      float de = length(e);
      float side = smoothstep(0.012, 0.028, abs(vR.z));
      if (de < 1.25) {
        vec3 eye = de < 0.7 ? vec3(0.03, 0.0, 0.06) : (de < 0.98 ? vec3(1.0, 0.62, 0.6) : vec3(0.6, 0.03, 0.2));
        eye += vec3(1.3) * (1.0 - smoothstep(0.1, 0.22, length(e - vec2(0.2, 0.22))));
        col = mix(col, eye, side * (1.0 - smoothstep(1.1, 1.25, de)));
      }

      float fk = smoothstep(0.06, 0.4, vFin);
      col = mix(col, mix(vec3(1.0, 0.08, 0.6), vec3(0.5, 0.14, 1.0), smoothstep(0.2, 0.62, u)) * (0.5 + 0.5 * fine), fk);
      vec3 outCol = clamp(col * uTint * uGlow * (0.65 + 0.35 * haze), vec3(0.0), vec3(1.65));
      gl_FragColor = vec4(outCol, mix(0.92, 0.45, fk) * uBlend);
    } else {
      float out_ = length(vR.yz);
      float tailK = smoothstep(uTail - 0.02, uTail + 0.08, u);
      float tip = smoothstep(0.03, 0.2, out_ + 0.3 * smoothstep(uTail, 1.0, u));
      float warm = 1.0 - smoothstep(0.2, 0.62, u);
      float rays = fine * fine + 0.55 * fine;
      vec3 root = mix(vec3(0.5, 0.14, 1.0), vec3(1.0, 0.08, 0.6), warm);
      vec3 end = mix(vec3(0.08, 0.45, 1.0), vec3(0.5, 0.2, 1.0), warm);
      vec3 c = mix(root, end, tip);
      c = mix(c, mix(vec3(1.0, 0.08, 0.62), vec3(0.3, 0.2, 1.0), smoothstep(uTail, 1.0, u)), tailK);
      float flame = tailK * (0.5 + 0.5 * sin(u * 40.0 - uT * 1.3 + vR.y * 30.0)) * rays;
      vec3 col = c * (0.34 + 1.0 * rays)
        + vec3(1.0, 0.45, 0.85) * rays * 0.12
        + vec3(1.0, 0.3, 0.12) * flame * 0.8
        + mix(c, vec3(0.5, 0.35, 1.0), 0.35) * fr * 1.1
        + vec3(1.0, 0.8, 1.0) * glint * 0.7;
      float a = clamp(0.3 + 0.5 * rays + 0.75 * fr + glint, 0.0, 1.0) * (1.0 - 0.3 * tip * (1.0 - fr));
      vec3 outCol = clamp(col * uTint * uGlow * a * (0.65 + 0.35 * haze), vec3(0.0), vec3(1.45));
      gl_FragColor = vec4(outCol * uBlend, a * 0.78 * uBlend);
    }
  }
`;

export interface NeonKoiConfig {
  length: number;
  route: THREE.Vector3[];
  speed: number;
  beat?: number;
  look?: number;
  rmin?: number;
  tint: [number, number, number];
  seed: number;
  startDist?: number;
  sparkCount?: number;
}

export class NeonDistrictKoi {
  public readonly group = new THREE.Group();

  private readonly path: Polyline;
  private readonly L: number;
  private readonly speed: number;
  private readonly look: number;
  private readonly rmin: number;

  private readonly P: THREE.Vector3[];
  private readonly Sd: THREE.Vector3[];
  private readonly hist: THREE.Vector3[] = [];
  private readonly HSTEP = 0.07;

  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3(0, 0, -1);
  private readonly carrot = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  private sR = 0;
  private vy = 0;

  private readonly bodyMat: THREE.ShaderMaterial;
  private readonly finMat: THREE.ShaderMaterial;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sPos: Float32Array;
  private readonly sBirth: Float32Array;
  private readonly skinTex: THREE.CanvasTexture;
  private spIdx = 0;
  private spAcc = 0;
  private readonly sparkCount: number;

  constructor(cfg: NeonKoiConfig) {
    this.group.name = `neon-koi-${cfg.seed}`;
    this.path = createClosedPolyline(cfg.route, 0.22);
    this.L = cfg.length;
    this.speed = cfg.speed;
    this.look = cfg.look ?? 1.6;
    this.rmin = cfg.rmin ?? 1.9;
    this.sparkCount = cfg.sparkCount ?? 260;

    this.P = Array.from({ length: NS }, () => new THREE.Vector3());
    this.Sd = Array.from({ length: NS }, () => new THREE.Vector3(0, 0, 1));
    this.skinTex = createKoiSkinTexture(cfg.seed);

    const sharedUni = {
      uT: { value: 0 },
      uP: { value: this.P },
      uS: { value: this.Sd },
      uLen: { value: this.L },
      uBeat: { value: cfg.beat ?? 0.58 },
      uPhase: { value: cfg.seed * 1.7 },
      uMap: { value: this.skinTex },
      uTint: { value: new THREE.Vector3(...cfg.tint) },
      uGlow: { value: 1.05 },
      uBlend: { value: 0 },
      uSwim: { value: 1.0 },
      uTail: { value: 0.74 },
      uEye: { value: new THREE.Vector3(0.44, 0.0, 0.016) },
      uSeed: { value: cfg.seed * 3.1 },
    };

    this.bodyMat = new THREE.ShaderMaterial({
      uniforms: { ...sharedUni, uFinPass: { value: 0 } },
      vertexShader: KOI_VERT,
      fragmentShader: KOI_FRAG,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    this.finMat = new THREE.ShaderMaterial({
      uniforms: { ...sharedUni, uFinPass: { value: 1 } },
      vertexShader: KOI_VERT,
      fragmentShader: KOI_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });

    const rawGeo = createProceduralKoiGeometry();
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    const fin = computeFinFactor(g, 0.74);
    const p = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const tri = p.count / 3;

    const split = {
      b: [[], [], [], []] as [number[], number[], number[], number[]],
      f: [[], [], [], []] as [number[], number[], number[], number[]],
    };
    for (let k = 0; k < tri; k++) {
      const i = k * 3;
      const m = (fin[i] + fin[i + 1] + fin[i + 2]) / 3;
      const o = m > 0.5 ? split.f : split.b;
      for (let j = i; j < i + 3; j++) {
        o[0].push(p.getX(j), p.getY(j), p.getZ(j));
        o[1].push(nrm.getX(j), nrm.getY(j), nrm.getZ(j));
        o[2].push(uv ? uv.getX(j) : 0, uv ? uv.getY(j) : 0);
        o[3].push(fin[j]);
      }
    }
    rawGeo.dispose();

    const buildPart = (o: [number[], number[], number[], number[]]) => {
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.Float32BufferAttribute(o[0], 3));
      b.setAttribute('normal', new THREE.Float32BufferAttribute(o[1], 3));
      b.setAttribute('uv', new THREE.Float32BufferAttribute(o[2], 2));
      b.setAttribute('aFin', new THREE.Float32BufferAttribute(o[3], 1));
      return b;
    };

    const bodyMesh = new THREE.Mesh(buildPart(split.b), this.bodyMat);
    const finMesh = new THREE.Mesh(buildPart(split.f), this.finMat);
    bodyMesh.frustumCulled = false;
    finMesh.frustumCulled = false;
    bodyMesh.renderOrder = 4;
    finMesh.renderOrder = 5;
    this.group.add(bodyMesh, finMesh);

    // Trailing holographic fin sparks
    const rng = seededRng(cfg.seed * 4129 + 3);
    this.sPos = new Float32Array(this.sparkCount * 3);
    this.sBirth = new Float32Array(this.sparkCount).fill(-99);
    const sSeed = new Float32Array(this.sparkCount);
    for (let i = 0; i < this.sparkCount; i++) sSeed[i] = rng();

    this.sparkGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.sPos, 3);
    const birthAttr = new THREE.BufferAttribute(this.sBirth, 1);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    birthAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkGeo.setAttribute('position', posAttr);
    this.sparkGeo.setAttribute('aB', birthAttr);
    this.sparkGeo.setAttribute('aS', new THREE.BufferAttribute(sSeed, 1));

    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: {
        uT: { value: 0 },
        uBlend: { value: 0 },
        uPx: { value: 780 },
        uTint: { value: new THREE.Vector3(...cfg.tint) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uT, uPx, uBlend;
        attribute float aB, aS;
        varying vec3 vC;
        void main() {
          float age = uT - aB;
          float life = 1.6 + 2.4 * aS;
          float k = clamp(age / life, 0.0, 1.0);
          vec3 p = position + vec3(
            0.14 * sin(age * 1.7 + aS * 40.0),
            -0.14 * age - 0.04 * age * age,
            0.14 * cos(age * 1.3 + aS * 70.0)
          );
          vec4 v = viewMatrix * modelMatrix * vec4(p, 1.0);
          float tw = 0.55 + 0.45 * sin(age * (5.0 + 9.0 * aS) + aS * 90.0);
          vC = mix(
            vec3(1.0, 0.35, 0.78),
            mix(vec3(0.45, 0.82, 1.0), vec3(1.0, 0.76, 0.48), step(0.6, fract(aS * 7.3))),
            step(0.45, fract(aS * 3.1))
          ) * tw * (1.0 - k) * (1.0 - k) * step(age, life) * smoothstep(0.0, 0.08, age) * 1.35 * uBlend;
          gl_PointSize = clamp((0.022 + 0.032 * fract(aS * 13.7)) * uPx / max(-v.z, 0.3), 1.0, 18.0);
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uTint;
        varying vec3 vC;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          if (r > 1.0) discard;
          float a = exp(-r * r * 5.0) + 0.55 * exp(-r * r * 36.0);
          gl_FragColor = vec4(vC * uTint * a, 1.0);
        }
      `,
    });

    const sparkPts = new THREE.Points(this.sparkGeo, this.sparkMat);
    sparkPts.frustumCulled = false;
    sparkPts.renderOrder = 6;
    this.group.add(sparkPts);

    this.placeAt(cfg.startDist ?? 0);
  }

  private placeAt(s: number): void {
    this.sR = s - this.L - 2.0;
    this.path.at(this.sR, this.pos);
    this.path.at(this.sR + 0.3, this.tmp);
    this.dir.subVectors(this.tmp, this.pos).normalize();
    this.hist.length = 0;
    this.hist.push(this.pos.clone());
    for (let i = 0; i < 4000 && this.sR < s; i++) {
      this.step(1 / 60);
    }
    this.settle();
  }

  private step(dt: number): void {
    this.sR = this.path.project(this.pos, this.sR);
    this.path.at(this.sR + this.look, this.carrot);
    this.want.subVectors(this.carrot, this.pos);
    const vyT = clamp((this.want.y * this.speed) / this.look, -0.5 * this.speed, 0.5 * this.speed);
    this.want.y = 0;
    if (this.want.lengthSq() > 1e-6) this.want.normalize();

    this.tmp.set(this.dir.x, 0, this.dir.z).normalize();
    const ang = Math.acos(clamp(this.tmp.dot(this.want), -1, 1));
    const mx = (this.speed / this.rmin) * dt;
    if (ang > 1e-5) {
      const sign = Math.sign(this.tmp.z * this.want.x - this.tmp.x * this.want.z || 1);
      this.tmp.applyAxisAngle(UP, sign * Math.min(ang, mx));
    }

    this.vy += (vyT - this.vy) * Math.min(1, 5 * dt);
    const hs = Math.sqrt(Math.max(this.speed * this.speed - this.vy * this.vy, 0.36 * this.speed * this.speed));
    this.pos.x += this.tmp.x * hs * dt;
    this.pos.z += this.tmp.z * hs * dt;
    this.pos.y += this.vy * dt;
    this.dir.set(this.tmp.x * hs, this.vy, this.tmp.z * hs).normalize();

    const last = this.hist[this.hist.length - 1];
    if (this.pos.distanceTo(last) >= this.HSTEP) {
      this.hist.push(this.pos.clone());
      if (this.hist.length > (this.L * 1.25) / this.HSTEP + 8) {
        this.hist.shift();
      }
    }
  }

  private settle(): void {
    let j = this.hist.length - 1;
    let acc = 0;
    let prev = this.pos;
    let segLen = this.pos.distanceTo(this.hist[j]);
    const ds = this.L / (NS - 1);

    for (let i = 0; i < NS; i++) {
      const target = i * ds;
      while (j > 0 && acc + segLen < target) {
        acc += segLen;
        prev = this.hist[j];
        j--;
        segLen = prev.distanceTo(this.hist[j]);
      }
      const t = segLen > 1e-6 ? clamp((target - acc) / segLen, 0, 1) : 0;
      if (j === 0 && acc + segLen < target) {
        this.tmp.subVectors(this.hist[0], this.hist[Math.min(1, this.hist.length - 1)]).normalize();
        this.P[i].copy(this.hist[0]).addScaledVector(this.tmp, target - acc - segLen);
      } else {
        this.P[i].lerpVectors(prev, this.hist[j], t);
      }
    }

    for (let i = 0; i < NS; i++) {
      this.fwd.subVectors(this.P[Math.max(0, i - 1)], this.P[Math.min(NS - 1, i + 1)]).normalize();
      this.Sd[i].crossVectors(this.fwd, UP).normalize();
      if (i > 0 && i < NS - 1) {
        this.tmp.subVectors(this.P[i - 1], this.P[i]).normalize();
        this.tmp2.subVectors(this.P[i], this.P[i + 1]).normalize();
        this.Sd[i].applyAxisAngle(this.fwd, clamp(this.tmp2.cross(this.tmp).y * 2.4, -0.4, 0.4));
      }
    }
    this.Sd[0].copy(this.Sd[1]);
    this.Sd[NS - 1].copy(this.Sd[NS - 2]);
  }

  public update(elapsed: number, dt: number, blend: number, audioEnergy: number): void {
    const stepDt = Math.min(dt, 0.05);
    if (stepDt > 0) {
      const sub = Math.max(1, Math.ceil(stepDt / 0.02));
      for (let i = 0; i < sub; i++) this.step(stepDt / sub);
    }
    this.settle();

    this.bodyMat.uniforms.uT.value = elapsed;
    this.bodyMat.uniforms.uBlend.value = blend;
    this.bodyMat.uniforms.uGlow.value = 0.96 + audioEnergy * 0.24;

    this.finMat.uniforms.uT.value = elapsed;
    this.finMat.uniforms.uBlend.value = blend;
    this.finMat.uniforms.uGlow.value = 1.02 + audioEnergy * 0.26;

    this.sparkMat.uniforms.uT.value = elapsed;
    this.sparkMat.uniforms.uBlend.value = blend;

    // Shed trailing holographic sparks from fins & tail
    this.spAcc += stepDt * (this.sparkCount / 2.8);
    let wrote = 0;
    while (this.spAcc >= 1) {
      this.spAcc -= 1;
      const u = 0.3 + 0.7 * Math.pow(Math.random(), 0.7);
      const i = Math.min(NS - 2, Math.floor(u * (NS - 1)));
      const a = Math.random() * TAU;
      const rr = (0.03 + 0.16 * Math.random() * u) * this.L;
      this.tmp
        .copy(this.P[i])
        .addScaledVector(this.Sd[i], Math.cos(a) * rr * 0.6)
        .addScaledVector(UP, Math.sin(a) * rr);
      this.sPos[this.spIdx * 3] = this.tmp.x;
      this.sPos[this.spIdx * 3 + 1] = this.tmp.y;
      this.sPos[this.spIdx * 3 + 2] = this.tmp.z;
      this.sBirth[this.spIdx] = elapsed;
      this.spIdx = (this.spIdx + 1) % this.sparkCount;
      wrote++;
    }
    if (wrote > 0) {
      (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkGeo.attributes.aB as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose(): void {
    this.skinTex.dispose();
    this.bodyMat.dispose();
    this.finMat.dispose();
    this.sparkMat.dispose();
    this.sparkGeo.dispose();
  }
}
