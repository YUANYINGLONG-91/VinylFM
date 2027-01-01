import React, { useMemo } from 'react';

/**
 * Apple-inspired Liquid Glass optical refraction SVG filters.
 *
 * Snell-Descartes convex squircle displacement-map math adapted from open-source MIT references:
 * - kube.io ("Liquid Glass in the Browser: Refraction with CSS and SVG")
 * - rdev/liquid-glass-react (MIT)
 * - shuding/liquid-glass (MIT)
 *
 * Maps are generated once at startup onto offscreen 2D canvases (zero per-frame JS overhead,
 * zero extra WebGL contexts competing with Three.js) and wired into CSS `backdrop-filter: url(#...)`.
 * CRITICAL: Every <filter> uses `colorInterpolationFilters="sRGB"` so neutral gray (128, 128)
 * maps cleanly to zero displacement without linearRGB gamma offset.
 */

interface DisplacementSpec {
  id: string;
  width: number;
  height: number;
  cornerRadius: number;
  bezelWidth: number;
  scale: number;
  ior?: number;
}

function sdRoundedRect(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number
): number {
  const r = Math.min(radius, halfW, halfH);
  const qx = Math.abs(px) - (halfW - r);
  const qy = Math.abs(py) - (halfH - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Generates an RG displacement PNG data URL representing a flat optical center
 * surrounded by a convex squircle bezel that bends background rays via Snell's Law.
 */
function generateLiquidDisplacementMap(
  width: number,
  height: number,
  cornerRadius: number,
  bezelWidth: number,
  ior = 1.5
): string {
  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(width, height);
  const data = img.data;

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const invIor = 1.0 / ior;
  const eps = 1.0;

  // Convex squircle height profile: f(t) = (1 - (1 - t)^4)^(1/4), t in [0..1] (0 = outer edge, 1 = flat top)
  const heightProfile = (t: number): number => {
    const u = Math.max(0, Math.min(1, 1 - t));
    return Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.25);
  };

  // Precompute max deflection magnitude across bezel for crisp normalized RG encoding
  const deflections = new Float32Array(width * height * 2);
  let maxMag = 1e-4;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const dist = sdRoundedRect(px, py, halfW, halfH, cornerRadius);

      // Inside flat center or outside border: zero displacement (keeps center UI razor-sharp)
      if (dist < -bezelWidth || dist > 0.5) continue;

      const t = Math.max(0.015, Math.min(0.999, 1 + dist / bezelWidth));
      const dt = 0.008;
      const h1 = heightProfile(Math.max(0, t - dt));
      const h2 = heightProfile(Math.min(1, t + dt));
      const slope = (h2 - h1) / (2 * dt); // dz/dt >= 0 rising inward

      // Smooth outward unit normal via finite differences on rounded-rect SDF
      const dxDist =
        sdRoundedRect(px + eps, py, halfW, halfH, cornerRadius) -
        sdRoundedRect(px - eps, py, halfW, halfH, cornerRadius);
      const dyDist =
        sdRoundedRect(px, py + eps, halfW, halfH, cornerRadius) -
        sdRoundedRect(px, py - eps, halfW, halfH, cornerRadius);
      const nLen = Math.hypot(dxDist, dyDist);
      if (nLen < 1e-5) continue;

      const nx = dxDist / nLen;
      const ny = dyDist / nLen;

      // Snell's Law bending angle for a ray entering orthogonally (0, 0, -1) into glass
      const thetaI = Math.atan(slope * 0.42);
      const sinT = Math.max(-0.99, Math.min(0.99, Math.sin(thetaI) * invIor));
      const thetaT = Math.asin(sinT);
      const bend = Math.sin(thetaI - thetaT);

      // Smoothly feather deflection down to 0 at both outer lip and inner flat transition
      const innerFade = Math.min(1, (1 - t) * 4.5);
      const outerFade = Math.min(1, t * 5.0);
      const mag = bend * innerFade * outerFade;

      const idx = (y * width + x) * 2;
      deflections[idx] = -nx * mag;
      deflections[idx + 1] = -ny * mag;

      const absMag = Math.hypot(deflections[idx], deflections[idx + 1]);
      if (absMag > maxMag) maxMag = absMag;
    }
  }

  for (let i = 0; i < width * height; i++) {
    const dx = deflections[i * 2] / maxMag;
    const dy = deflections[i * 2 + 1] / maxMag;
    const o = i * 4;
    data[o] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
    data[o + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
    data[o + 2] = 128;
    data[o + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

const FILTER_SPECS: DisplacementSpec[] = [
  { id: 'lg-pill-refract', width: 224, height: 56, cornerRadius: 28, bezelWidth: 16, scale: 15, ior: 1.52 },
  { id: 'lg-bar-refract', width: 420, height: 64, cornerRadius: 32, bezelWidth: 16, scale: 14, ior: 1.52 },
  { id: 'lg-panel-refract', width: 256, height: 256, cornerRadius: 24, bezelWidth: 15, scale: 8, ior: 1.46 },
];

export const LiquidGlassFilters: React.FC = () => {
  const maps = useMemo(() => {
    return FILTER_SPECS.map((spec) => ({
      ...spec,
      href: generateLiquidDisplacementMap(
        spec.width,
        spec.height,
        spec.cornerRadius,
        spec.bezelWidth,
        spec.ior
      ),
    }));
  }, []);

  if (!maps.some((m) => Boolean(m.href))) return null;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      style={{
        position: 'fixed',
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        opacity: 0,
      }}
    >
      <defs>
        {maps.map((m) => (
          <filter
            key={m.id}
            id={m.id}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            filterUnits="objectBoundingBox"
            colorInterpolationFilters="sRGB"
          >
            <feImage
              href={m.href}
              x="0"
              y="0"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="dispMap"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="dispMap"
              scale={m.scale}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        ))}
      </defs>
    </svg>
  );
};
