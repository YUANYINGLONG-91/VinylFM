/**
 * Procedural 3D Spiral Galaxy, Volumetric Nebulae & Dust Lanes Engine for VinylFM v8.1
 * Ported from `achrefelouafi/MilkyWayThreeJS` (https://github.com/achrefelouafi/MilkyWayThreeJS)
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Pure Three.js TypeScript port of all 5 visual layers:
 * - GalaxyParticles (`src/shaders/galaxy.ts`, `src/components/GalaxyParticles.tsx`)
 * - GalacticCore (`src/components/GalacticCore.tsx`) — soft radial glow sprites instead of hard spheres
 * - NebulaeClouds (`src/shaders/galaxy.ts`, `src/components/NebulaeClouds.tsx`)
 * - DustLanes (`src/shaders/dustLane.ts`, `src/components/DustLanes.tsx`)
 * - BackgroundStars (`src/components/BackgroundStars.tsx`) — upper sky hemisphere dome
 * Enhanced with horizon dissolve, `uBlend` morphing, clamped gl_PointSize, and HDR cap (<= 0.85).
 */
import * as THREE from 'three';
import { createSoftGlowSpriteTexture } from '../DreamworldUtils';

const GALAXY_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uBrightness;

  attribute float aScale;
  attribute float aRandomness;
  attribute vec3  aColor;
  attribute float aAngle;
  attribute float aRadius;
  attribute float aSpeed;

  varying vec3  vColor;
  varying float vAlpha;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0))
      + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  void main() {
    float time = uTime * aSpeed;
    float angle = aAngle + time * (1.0 / (aRadius + 0.6));

    float spiralFactor = 0.4;
    float radius = aRadius;

    float x = cos(angle + spiralFactor * log(radius + 1.0)) * radius;
    float z = sin(angle + spiralFactor * log(radius + 1.0)) * radius;

    float verticalScale = mix(0.24, 0.04, smoothstep(0.0, 1.0, radius / 8.0));
    float y = aRandomness * verticalScale;

    float noiseScale = 0.3;
    vec3 noisePos = vec3(x * noiseScale, y * noiseScale, z * noiseScale + uTime * 0.04);
    float noise = snoise(noisePos) * 0.16 * (1.0 - smoothstep(0.0, 3.0, radius));
    x += noise;
    z += noise;
    y += noise * 0.3;

    vec4 modelPosition = modelMatrix * vec4(x, y, z, 1.0);
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;

    float sizeAtten = 1.0 / max(-viewPosition.z, 1.0);
    gl_PointSize = clamp(uSize * aScale * sizeAtten * 240.0, 1.0, 36.0);

    float distNorm = radius / 8.0;
    float edgeFade = 1.0 - smoothstep(0.68, 1.0, distNorm);
    float centerBright = smoothstep(0.0, 0.28, distNorm);
    float horizonFade = smoothstep(-0.5, 3.2, modelPosition.y);

    vColor = aColor;
    vAlpha = mix(0.62, 1.0, centerBright) * edgeFade * horizonFade * uBrightness;
    vAlpha *= mix(0.55, 1.0, min(aScale, 1.5));
  }
`;

const GALAXY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    if (uBlend <= 0.002) discard;
    float dist = length(gl_PointCoord - vec2(0.5));
    float core = 1.0 - smoothstep(0.0, 0.16, dist);
    float glow = pow(1.0 - smoothstep(0.0, 0.5, dist), 3.0);
    float halo = pow(1.0 - smoothstep(0.0, 0.5, dist), 6.0) * 0.45;
    float alpha = (core + glow * 0.5 + halo * 0.28) * vAlpha * uBlend;
    if (alpha < 0.004) discard;

    vec3 col = mix(vColor, vec3(1.0, 0.96, 0.92), core * 0.62);
    gl_FragColor = vec4(min(col, vec3(0.85)), min(alpha, 0.85));
  }
`;

const NEBULA_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  attribute float aScale;
  attribute vec3  aColor;
  attribute float aOpacity;
  attribute float aRadius;
  attribute float aAngle;

  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    float time = uTime * 0.028;
    float angle = aAngle + time * (1.0 / (aRadius + 2.0));
    float spiralFactor = 0.4;
    float x = cos(angle + spiralFactor * log(aRadius + 1.0)) * aRadius;
    float z = sin(angle + spiralFactor * log(aRadius + 1.0)) * aRadius;
    float y = sin(aAngle * 3.0 + time) * 0.14;

    vec4 modelPosition = modelMatrix * vec4(x, y, z, 1.0);
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;

    float sizeAtten = 1.0 / max(-viewPosition.z, 1.0);
    gl_PointSize = clamp(aScale * sizeAtten * 980.0, 4.0, 125.0);

    float horizonFade = smoothstep(-0.5, 3.2, modelPosition.y);
    vColor = aColor;
    vAlpha = aOpacity * (1.0 - smoothstep(0.45, 1.0, aRadius / 8.0)) * horizonFade;
  }
`;

const NEBULA_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    if (uBlend <= 0.002) discard;
    float dist = length(gl_PointCoord - vec2(0.5));
    float alpha = pow(1.0 - smoothstep(0.0, 0.5, dist), 2.4) * vAlpha * uBlend;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(min(vColor, vec3(0.80)), alpha * 0.13);
  }
`;

const DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  attribute float aScale;
  attribute float aOpacity;
  attribute float aRadius;
  attribute float aAngle;
  attribute float aRandomness;

  varying float vAlpha;
  varying float vDist;

  void main() {
    float time = uTime * 0.02;
    float angle = aAngle + time * (1.0 / (aRadius + 1.5));
    float spiralFactor = 0.4;
    float x = cos(angle + spiralFactor * log(aRadius + 1.0)) * aRadius;
    float z = sin(angle + spiralFactor * log(aRadius + 1.0)) * aRadius;
    float y = aRandomness * 0.08;

    vec4 modelPosition = modelMatrix * vec4(x, y, z, 1.0);
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;

    float sizeAtten = 1.0 / max(-viewPosition.z, 1.0);
    gl_PointSize = clamp(aScale * sizeAtten * 720.0, 3.0, 110.0);

    float horizonFade = smoothstep(-0.5, 3.0, modelPosition.y);
    vAlpha = aOpacity * (1.0 - smoothstep(0.32, 0.92, aRadius / 7.0)) * horizonFade;
    vDist = aRadius / 7.0;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying float vAlpha;
  varying float vDist;

  void main() {
    if (uBlend <= 0.002) discard;
    float dist = length(gl_PointCoord - vec2(0.5));
    float alpha = pow(1.0 - smoothstep(0.0, 0.5, dist), 2.0) * vAlpha * uBlend;
    if (alpha < 0.003) discard;

    vec3 dustColor = mix(vec3(0.06, 0.025, 0.05), vec3(0.12, 0.045, 0.09), vDist);
    gl_FragColor = vec4(dustColor, alpha * 0.14);
  }
`;

const CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  attribute float aScale;
  attribute vec3  aColor;
  attribute float aSpeed;

  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    float angle = position.x * 6.2831853 + uTime * aSpeed;
    float r = position.y;
    float height = position.z;

    vec4 modelPosition = modelMatrix * vec4(cos(angle) * r, height, sin(angle) * r, 1.0);
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;

    float sizeAtten = 1.0 / max(-viewPosition.z, 1.0);
    gl_PointSize = clamp(uSize * aScale * sizeAtten * 240.0, 1.0, 32.0);

    float horizonFade = smoothstep(-0.5, 3.2, modelPosition.y);
    vColor = aColor;
    vAlpha = pow(1.0 - smoothstep(0.0, 1.0, r / 0.9), 0.55) * horizonFade;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uBlend;
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    if (uBlend <= 0.002) discard;
    float dist = length(gl_PointCoord - vec2(0.5));
    float core = 1.0 - smoothstep(0.0, 0.12, dist);
    float glow = pow(1.0 - smoothstep(0.0, 0.5, dist), 2.6);
    float alpha = (core + glow * 0.55) * vAlpha * uBlend;
    if (alpha < 0.004) discard;

    vec3 col = mix(vColor, vec3(1.0, 0.95, 0.85), core * 0.82);
    gl_FragColor = vec4(min(col, vec3(0.85)), min(alpha, 0.85));
  }
`;

const BG_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aBrightness;
  attribute vec3  aColor;

  varying float vBrightness;
  varying vec3  vColor;
  varying float vHorizonFade;

  void main() {
    vec4 modelPosition = modelMatrix * vec4(position, 1.0);
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;

    float sizeAtten = 1.0 / max(-viewPosition.z, 1.0);
    gl_PointSize = clamp(aSize * sizeAtten * 180.0, 1.0, 14.0);

    vBrightness = aBrightness;
    vColor = aColor;
    vHorizonFade = smoothstep(0.5, 9.5, modelPosition.y);
  }
`;

const BG_STAR_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBlend;
  varying float vBrightness;
  varying vec3  vColor;
  varying float vHorizonFade;

  void main() {
    if (uBlend <= 0.002 || vHorizonFade <= 0.002) discard;
    float dist = length(gl_PointCoord - vec2(0.5));
    float core = 1.0 - smoothstep(0.0, 0.14, dist);
    float glow = pow(1.0 - smoothstep(0.0, 0.5, dist), 4.0);
    float twinkle = sin(uTime * 1.9 + vBrightness * 100.0) * 0.16 + 0.84;
    float alpha = (core + glow * 0.4) * vBrightness * twinkle * vHorizonFade * uBlend;
    if (alpha < 0.004) discard;

    vec3 col = mix(vColor, vec3(1.0), core * 0.72);
    gl_FragColor = vec4(min(col, vec3(0.84)), min(alpha, 0.85));
  }
`;

export class MilkyWayThreeJS {
  public readonly root = new THREE.Group();
  public readonly galaxyGroup = new THREE.Group();

  private readonly galaxyMat: THREE.ShaderMaterial;
  private readonly nebulaMat: THREE.ShaderMaterial;
  private readonly dustMat: THREE.ShaderMaterial;
  private readonly coreMat: THREE.ShaderMaterial;
  private readonly bgStarMat: THREE.ShaderMaterial;
  private readonly coreGlowSprite: THREE.Sprite;
  private readonly coreHaloSprite: THREE.Sprite;

  private readonly galaxyGeo: THREE.BufferGeometry;
  private readonly maxStars = 26000;

  constructor() {
    this.root.name = 'milky-way-threejs-v81';
    this.galaxyGroup.name = 'milky-way-spiral-disk';

    // Framed diagonally soaring above the cyberpunk horizon, wide enough to stay visible on orbit drags
    this.galaxyGroup.position.set(0, 11.2, -34.0);
    this.galaxyGroup.scale.setScalar(2.45);
    this.galaxyGroup.rotation.set(0.72, 0.25, -0.22);
    this.root.add(this.galaxyGroup);

    let seed = 88017;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const arms = 4;
    const spin = 0.8;
    const radius = 8.0;
    const armWidth = 1.0;
    const coreSize = 0.15;
    const rotationSpeed = 0.24;

    // 1. Spiral Galaxy Particles
    {
      const positions = new Float32Array(this.maxStars * 3);
      const colors = new Float32Array(this.maxStars * 3);
      const scales = new Float32Array(this.maxStars);
      const randomness = new Float32Array(this.maxStars);
      const angles = new Float32Array(this.maxStars);
      const radii = new Float32Array(this.maxStars);
      const speeds = new Float32Array(this.maxStars);

      const innerColor = new THREE.Color('#ffe8d6');
      const outerColor = new THREE.Color('#4d8cff');
      const accentColor = new THREE.Color('#ff5ca8');
      const mixColor = new THREE.Color();
      const warmWhite = new THREE.Color('#fff8e7');

      for (let i = 0; i < this.maxStars; i++) {
        const i3 = i * 3;
        const isCore = rnd() < coreSize;
        const r = isCore ? Math.pow(rnd(), 2) * radius * 0.25 : Math.pow(rnd(), 0.72) * radius;
        const armIndex = Math.floor(rnd() * arms);
        const armAngle = (armIndex / arms) * Math.PI * 2;
        const spiralAngle = armAngle + spin * r;
        const spreadAmount = armWidth * (1 + r * 0.1);
        const angle = spiralAngle + (rnd() - 0.5) * spreadAmount;
        const verticalRandom = (rnd() + rnd() + rnd() - 1.5) * 2;

        positions[i3] = 0;
        positions[i3 + 1] = 0;
        positions[i3 + 2] = 0;
        angles[i] = angle;
        radii[i] = r;
        randomness[i] = verticalRandom;
        speeds[i] = rotationSpeed * (0.8 + rnd() * 0.4);

        const sizeFactor = rnd();
        if (sizeFactor > 0.996) {
          scales[i] = 2.6 + rnd() * 3.0;
        } else if (sizeFactor > 0.975) {
          scales[i] = 1.4 + rnd() * 1.6;
        } else {
          scales[i] = 0.45 + rnd() * 0.95;
        }

        const normR = r / radius;
        if (isCore && normR < 0.16) {
          mixColor.lerpColors(innerColor, warmWhite, rnd() * 0.5);
        } else if (rnd() < 0.08) {
          mixColor.copy(accentColor);
          scales[i] *= 1.35;
        } else {
          mixColor.lerpColors(innerColor, outerColor, normR);
          mixColor.r = THREE.MathUtils.clamp(mixColor.r + (rnd() - 0.5) * 0.08, 0, 1);
          mixColor.g = THREE.MathUtils.clamp(mixColor.g + (rnd() - 0.5) * 0.06, 0, 1);
          mixColor.b = THREE.MathUtils.clamp(mixColor.b + (rnd() - 0.5) * 0.06, 0, 1);
        }

        colors[i3] = mixColor.r;
        colors[i3 + 1] = mixColor.g;
        colors[i3 + 2] = mixColor.b;
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geom.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
      geom.setAttribute('aRandomness', new THREE.BufferAttribute(randomness, 1));
      geom.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
      geom.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
      geom.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
      this.galaxyGeo = geom;

      this.galaxyMat = new THREE.ShaderMaterial({
        vertexShader: GALAXY_VERTEX_SHADER,
        fragmentShader: GALAXY_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSize: { value: 0.65 },
          uBrightness: { value: 0.92 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const points = new THREE.Points(geom, this.galaxyMat);
      points.frustumCulled = false;
      points.renderOrder = -10;
      this.galaxyGroup.add(points);
    }

    // 2. Galactic Core (4,000 orbiting warm-gold stars + soft radial glow sprites)
    {
      const count = 4000;
      const positions = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const colors = new Float32Array(count * 3);
      const speeds = new Float32Array(count);
      const coreColors = [
        new THREE.Color('#fff8e1'),
        new THREE.Color('#ffecb3'),
        new THREE.Color('#ffd54f'),
        new THREE.Color('#ffc478'),
      ];

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const r = Math.pow(rnd(), 1.45) * 0.9;
        positions[i3] = rnd();
        positions[i3 + 1] = r;
        positions[i3 + 2] = (rnd() - 0.5) * 0.22 * (1 - r / 0.95);
        scales[i] = 0.6 + rnd() * 1.8;
        speeds[i] = (0.3 + rnd() * 0.7) * (1.0 / (r + 0.14)) * 0.04;
        const c = coreColors[Math.floor(rnd() * coreColors.length)];
        colors[i3] = c.r;
        colors[i3 + 1] = c.g;
        colors[i3 + 2] = c.b;
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
      geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geom.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

      this.coreMat = new THREE.ShaderMaterial({
        vertexShader: CORE_VERTEX_SHADER,
        fragmentShader: CORE_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
          uSize: { value: 0.78 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const corePoints = new THREE.Points(geom, this.coreMat);
      corePoints.frustumCulled = false;
      corePoints.renderOrder = -9;
      this.galaxyGroup.add(corePoints);

      const coreTex = createSoftGlowSpriteTexture(
        'rgba(255, 240, 210, 0.92)',
        'rgba(255, 175, 128, 0.42)',
        'rgba(180, 92, 230, 0.0)'
      );
      this.coreGlowSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: coreTex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.coreGlowSprite.scale.set(2.1, 2.1, 1);
      this.coreGlowSprite.renderOrder = -9;
      this.galaxyGroup.add(this.coreGlowSprite);

      const haloTex = createSoftGlowSpriteTexture(
        'rgba(220, 150, 255, 0.55)',
        'rgba(102, 118, 255, 0.24)',
        'rgba(32, 24, 96, 0.0)'
      );
      this.coreHaloSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: haloTex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.coreHaloSprite.scale.set(5.4, 5.4, 1);
      this.coreHaloSprite.renderOrder = -11;
      this.galaxyGroup.add(this.coreHaloSprite);
    }

    // 3. Volumetric Nebulae Clouds
    {
      const count = 1200;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const opacities = new Float32Array(count);
      const radii = new Float32Array(count);
      const angles = new Float32Array(count);
      const palette = [
        new THREE.Color('#d946ef'),
        new THREE.Color('#38bdf8'),
        new THREE.Color('#6366f1'),
      ];
      const mixC = new THREE.Color();

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const r = Math.pow(rnd(), 0.52) * radius * 0.85;
        const armIndex = Math.floor(rnd() * arms);
        const armAngle = (armIndex / arms) * Math.PI * 2;
        angles[i] = armAngle + spin * r + (rnd() - 0.5) * 0.55;
        radii[i] = r;
        scales[i] = 0.75 + rnd() * 2.1;
        opacities[i] = 0.35 + rnd() * 0.65;
        mixC.copy(palette[Math.floor(rnd() * palette.length)]);
        colors[i3] = THREE.MathUtils.clamp(mixC.r + (rnd() - 0.5) * 0.12, 0, 1);
        colors[i3 + 1] = THREE.MathUtils.clamp(mixC.g + (rnd() - 0.5) * 0.12, 0, 1);
        colors[i3 + 2] = THREE.MathUtils.clamp(mixC.b + (rnd() - 0.5) * 0.12, 0, 1);
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geom.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
      geom.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));
      geom.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
      geom.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));

      this.nebulaMat = new THREE.ShaderMaterial({
        vertexShader: NEBULA_VERTEX_SHADER,
        fragmentShader: NEBULA_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const nebulae = new THREE.Points(geom, this.nebulaMat);
      nebulae.frustumCulled = false;
      nebulae.renderOrder = -11;
      this.galaxyGroup.add(nebulae);
    }

    // 4. Cosmic Dust Lanes
    {
      const count = 1200;
      const positions = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const opacities = new Float32Array(count);
      const radii = new Float32Array(count);
      const angles = new Float32Array(count);
      const randomness = new Float32Array(count);

      for (let i = 0; i < count; i++) {
        const r = 0.5 + Math.pow(rnd(), 0.6) * radius * 0.72;
        const armIndex = Math.floor(rnd() * arms);
        const armAngle = (armIndex / arms) * Math.PI * 2;
        const offsetAngle = (0.5 / arms) * Math.PI * 2;
        angles[i] = armAngle + offsetAngle + spin * r + (rnd() - 0.5) * 0.42;
        radii[i] = r;
        scales[i] = 1.1 + rnd() * 2.6;
        opacities[i] = 0.35 + rnd() * 0.65;
        randomness[i] = (rnd() - 0.5) * 2;
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
      geom.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));
      geom.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
      geom.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
      geom.setAttribute('aRandomness', new THREE.BufferAttribute(randomness, 1));

      this.dustMat = new THREE.ShaderMaterial({
        vertexShader: DUST_VERTEX_SHADER,
        fragmentShader: DUST_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });

      const dust = new THREE.Points(geom, this.dustMat);
      dust.frustumCulled = false;
      dust.renderOrder = -12;
      this.galaxyGroup.add(dust);
    }

    // 5. Background Deep Stars (upper hemisphere strictly inside r = 76 dome)
    {
      const count = 2400;
      const positions = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const brightness = new Float32Array(count);
      const colors = new Float32Array(count * 3);
      const starColors = [
        new THREE.Color('#ffffff'),
        new THREE.Color('#ffe4b5'),
        new THREE.Color('#b0c4de'),
        new THREE.Color('#9bd8ff'),
        new THREE.Color('#dda0dd'),
      ];

      let placed = 0;
      let guard = 0;
      while (placed < count && guard < count * 4) {
        guard += 1;
        const theta = rnd() * Math.PI * 2;
        const cosPhi = 0.04 + rnd() * 0.96; // upper hemisphere only
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
        const r = 46 + rnd() * 22;
        const y = r * cosPhi;
        if (y <= 1.5) continue;

        const i3 = placed * 3;
        positions[i3] = r * sinPhi * Math.cos(theta);
        positions[i3 + 1] = y;
        positions[i3 + 2] = r * sinPhi * Math.sin(theta);

        const sizeFactor = rnd();
        if (sizeFactor > 0.992) {
          sizes[placed] = 2.1 + rnd() * 2.1;
          brightness[placed] = 0.72 + rnd() * 0.22;
        } else if (sizeFactor > 0.94) {
          sizes[placed] = 1.0 + rnd() * 1.2;
          brightness[placed] = 0.45 + rnd() * 0.28;
        } else {
          sizes[placed] = 0.45 + rnd() * 0.65;
          brightness[placed] = 0.22 + rnd() * 0.28;
        }

        const c = starColors[Math.floor(rnd() * starColors.length)];
        colors[i3] = c.r;
        colors[i3 + 1] = c.g;
        colors[i3 + 2] = c.b;
        placed += 1;
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geom.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1));
      geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

      this.bgStarMat = new THREE.ShaderMaterial({
        vertexShader: BG_STAR_VERTEX_SHADER,
        fragmentShader: BG_STAR_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uBlend: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const bgStars = new THREE.Points(geom, this.bgStarMat);
      bgStars.frustumCulled = false;
      bgStars.renderOrder = -13;
      this.root.add(bgStars);
    }
  }

  public update(elapsed: number, blend: number, audioEnergy: number, qualityScale: number): void {
    const activeStars = qualityScale > 0.7 ? this.maxStars : 14000;
    this.galaxyGeo.setDrawRange(0, activeStars);

    this.galaxyMat.uniforms.uTime.value = elapsed;
    this.galaxyMat.uniforms.uBlend.value = blend;
    this.galaxyMat.uniforms.uBrightness.value = 0.88 + audioEnergy * 0.12;

    this.nebulaMat.uniforms.uTime.value = elapsed;
    this.nebulaMat.uniforms.uBlend.value = blend;

    this.dustMat.uniforms.uTime.value = elapsed;
    this.dustMat.uniforms.uBlend.value = blend;

    this.coreMat.uniforms.uTime.value = elapsed;
    this.coreMat.uniforms.uBlend.value = blend;

    this.bgStarMat.uniforms.uTime.value = elapsed;
    this.bgStarMat.uniforms.uBlend.value = blend;

    this.coreGlowSprite.material.opacity = Math.min(0.32, (0.28 + audioEnergy * 0.04)) * blend;
    this.coreHaloSprite.material.opacity = Math.min(0.24, (0.20 + audioEnergy * 0.04)) * blend;
  }
}
