import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom, fbm2D, hash2D, range } from './seededRandom';
import { DAYLIGHT } from './skyAndLighting';
import { buildNormalMapCanvas } from './granitePbrMaps';
import {
  sampleTrackArray,
  sampleTrackAt,
  minClearanceFromTrack,
  getTrackMetadata,
  TrackFrame,
  WORLD_SCALE,
} from './trackMath';

export interface ScenicAnchors {
  sanctumPos: THREE.Vector3;
  waterfallCamPos: THREE.Vector3;
  waterfallTarget: THREE.Vector3;
  overpassCamPos: THREE.Vector3;
  overpassTarget: THREE.Vector3;
  archCamPos: THREE.Vector3;
  archTarget: THREE.Vector3;
}

export interface WorldBuildResult {
  group: THREE.Group;
  anchors: ScenicAnchors;
  update: (time: number) => void;
  dispose: () => void;
}

interface IslandSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  depth: number;
  seed: number;
  hasWaterfall?: boolean;
  waterfallAngle?: number;
  waterfallDrop?: number;
  waterfallWidth?: number;
  treeCount?: number;
  rockCount?: number;
  landmark?: 'grove' | 'bare' | 'boulders';
  tier: 'hero' | 'mid' | 'horizon';
}

const GRASS = new THREE.Color(0xa8c56a);
const GRASS_DARK = new THREE.Color(0x86a84e);
const GRASS_RIM = new THREE.Color(0x93b45a);
const DIRT_RIM = new THREE.Color(0x7c6852);
const ROCK_LIT = new THREE.Color(0xb8bcc2);
const ROCK = new THREE.Color(0x9198a3);
const ROCK_MID = new THREE.Color(0x727b88);
const ROCK_DARK = new THREE.Color(0x556070);
const ROCK_DEEP = new THREE.Color(0x3e4959);
const TRUNK = 0x8a6240;
const BARE = 0x9a7350;
const CANOPY = [0xf0c14a, 0xe3923a, 0xd4653c, 0xe8b24a, 0xc9843a];
const BOULDER = new THREE.Color(0xc4c0b6);
const BOULDER_DARK = new THREE.Color(0x9a968c);
const CLOUD = 0xf7fbff;
const WATER_DEEP = 0x2f7eaa;
const WATER_BRIGHT = 0x7ec4de;
const FOAM = 0xf4fbff;

const WATERFALL_VERT = `
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const WATERFALL_FRAG = `
  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uBrightColor;
  uniform vec3 uFoamColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    float f1 = fract(vUv.y * 4.4 + uTime * 0.62);
    float f2 = fract(vUv.y * 7.8 + uTime * 0.96 + sin(vUv.x * 16.0) * 0.14);
    float streakA = smoothstep(0.12, 0.45, f1) * (1.0 - smoothstep(0.68, 0.98, f1));
    float streakB = smoothstep(0.22, 0.52, f2) * (1.0 - smoothstep(0.75, 0.98, f2));
    float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float topFoam = smoothstep(0.84, 1.0, vUv.y);
    float bottomFade = smoothstep(0.0, 0.24, vUv.y);
    float centerHighlight = exp(-pow((vUv.x - 0.5) / 0.34, 2.0));
    vec3 col = mix(uDeepColor, uBrightColor, streakA * 0.45 + streakB * 0.35 + centerHighlight * 0.25);
    col = mix(col, uFoamColor, topFoam * 0.78 + streakB * centerHighlight * 0.32);
    float alpha = edge * bottomFade * (0.72 + streakA * 0.18 + topFoam * 0.12);
    // Match scene FogExp2 seamlessly
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(alpha * (1.0 - fogFactor * 0.45), 0.0, 0.96));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CLOUD_SEA_VERT = `
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vDist;
  void main() {
    vUv = uv;
    vDist = length(position.xz);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const CLOUD_SEA_FRAG = `
  uniform float uTime;
  uniform vec3 uLitColor;
  uniform vec3 uShadowColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uMaxRadius;
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vDist;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv1 = vUv * 8.5 + vec2(uTime * 0.008, uTime * 0.003);
    vec2 uv2 = vUv * 15.0 - vec2(uTime * 0.005, -uTime * 0.004);
    float c1 = fbm(uv1);
    float c2 = fbm(uv2 + c1 * 0.45);
    float cloud = smoothstep(0.32, 0.78, c1 * 0.68 + c2 * 0.32);

    vec3 col = mix(uShadowColor, uLitColor, smoothstep(0.28, 0.82, cloud));
    float radialFade = 1.0 - smoothstep(uMaxRadius * 0.52, uMaxRadius * 0.98, vDist);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor * 0.9, 0.0, 1.0));

    float alpha = (0.36 + cloud * 0.48) * radialFade * (1.0 - fogFactor * 0.65);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createSoftRadialTexture(warmTint = false): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 2, s * 0.5, s * 0.5, s * 0.5);
  if (warmTint) {
    g.addColorStop(0.0, 'rgba(255,250,232,1.0)');
    g.addColorStop(0.3, 'rgba(255,244,210,0.68)');
    g.addColorStop(0.65, 'rgba(255,232,188,0.18)');
    g.addColorStop(1.0, 'rgba(255,232,188,0.0)');
  } else {
    g.addColorStop(0.0, 'rgba(248,252,255,0.92)');
    g.addColorStop(0.35, 'rgba(230,245,255,0.52)');
    g.addColorStop(0.7, 'rgba(212,238,252,0.16)');
    g.addColorStop(1.0, 'rgba(212,238,252,0.0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates seamless weathered limestone & meadow micro-detail normal + roughness maps for Aether islands.
 */
function createIslandDetailPBR(): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const rng = createSeededRandom(5102);
  const hc = document.createElement('canvas');
  hc.width = size;
  hc.height = size;
  const hctx = hc.getContext('2d')!;
  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext('2d')!;

  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(228,228,228)';
  rctx.fillRect(0, 0, size, size);

  // Subtle horizontal bedding ledges + wrapped rocky blotches
  for (let i = 0; i < 42; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 18 + rng() * 44;
    const ry = 6 + rng() * 16;
    const hv = Math.round(92 + rng() * 84);
    const rv = Math.round(196 + rng() * 52);
    for (let ox = -1; ox <= 1; ox++) {
      const tx = cx + ox * size;
      if (tx + rx < 0 || tx - rx > size) continue;
      for (let oy = -1; oy <= 1; oy++) {
        const ty = cy + oy * size;
        if (ty + ry < 0 || ty - ry > size) continue;
        hctx.fillStyle = `rgba(${hv},${hv},${hv},0.3)`;
        hctx.beginPath();
        hctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI * 2);
        hctx.fill();
        rctx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
        rctx.beginPath();
        rctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI * 2);
        rctx.fill();
      }
    }
  }
  // Fine tactile stone/soil grit
  for (let i = 0; i < 4800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const sz = rng() < 0.78 ? 1.5 : 2.5;
    hctx.fillStyle = rng() < 0.5 ? 'rgba(204,204,204,0.3)' : 'rgba(62,62,62,0.3)';
    hctx.fillRect(x, y, sz, sz);
  }

  const normalCanvas = buildNormalMapCanvas(hc, 1.85);
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 2;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Dilates RGB from opaque neighbors into zero-alpha pixels so alphaTest mipmaps never show dark borders.
 */
function bleedAlphaEdges(canvas: HTMLCanvasElement, passes = 4): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const next = new Uint8ClampedArray(src);
  for (let p = 0; p < passes; p++) {
    next.set(src);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (src[idx + 3] > 20) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= h) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            if (nx < 0 || nx >= w || (ox === 0 && oy === 0)) continue;
            const nIdx = (ny * w + nx) * 4;
            if (src[nIdx + 3] > 20) {
              r += src[nIdx];
              g += src[nIdx + 1];
              b += src[nIdx + 2];
              count++;
            }
          }
        }
        if (count > 0) {
          next[idx] = Math.round(r / count);
          next[idx + 1] = Math.round(g / count);
          next[idx + 2] = Math.round(b / count);
          // Keep alpha at 0 so cutout stays crisp while mip filtering averages warm leaf RGB
        }
      }
    }
    src.set(next);
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates seamless furrowed broadleaf oak/maple bark PBR maps (albedo, Sobel normal, roughness).
 */
function createBroadleafBarkPBR(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const rng = createSeededRandom(8421);
  const ac = document.createElement('canvas');
  ac.width = size;
  ac.height = size;
  const actx = ac.getContext('2d')!;
  const hc = document.createElement('canvas');
  hc.width = size;
  hc.height = size;
  const hctx = hc.getContext('2d')!;
  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext('2d')!;

  actx.fillStyle = 'rgb(168,154,140)';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(228,228,228)';
  rctx.fillRect(0, 0, size, size);

  // Interlacing vertical braided bark ridges (periodic horizontally & vertically)
  for (let i = 0; i < 64; i++) {
    const baseX = (i / 64) * size + (rng() - 0.5) * 6;
    const width = 2.6 + rng() * 5.2;
    const isDark = rng() < 0.45;
    const av = Math.round(isDark ? 98 + rng() * 34 : 178 + rng() * 42);
    const hv = Math.round(isDark ? 42 + rng() * 44 : 168 + rng() * 58);
    const rv = Math.round(isDark ? 242 : 206 + rng() * 24);
    const freq1 = Math.round(1 + rng() * 2);
    const freq2 = Math.round(2 + rng() * 3);
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;
    const amp = 2 + rng() * 4.5;

    for (const ox of [-size, 0, size]) {
      actx.strokeStyle = `rgba(${av},${Math.round(av * 0.93)},${Math.round(av * 0.86)},0.46)`;
      hctx.strokeStyle = `rgba(${hv},${hv},${hv},0.52)`;
      rctx.strokeStyle = `rgba(${rv},${rv},${rv},0.4)`;
      actx.lineWidth = width;
      hctx.lineWidth = width;
      rctx.lineWidth = width;
      actx.beginPath();
      hctx.beginPath();
      rctx.beginPath();
      for (let y = 0; y <= size; y += 8) {
        const t = (y / size) * Math.PI * 2;
        const px = baseX + ox + Math.sin(t * freq1 + ph1) * amp + Math.cos(t * freq2 + ph2) * amp * 0.45;
        if (y === 0) {
          actx.moveTo(px, y);
          hctx.moveTo(px, y);
          rctx.moveTo(px, y);
        } else {
          actx.lineTo(px, y);
          hctx.lineTo(px, y);
          rctx.lineTo(px, y);
        }
      }
      actx.stroke();
      hctx.stroke();
      rctx.stroke();
    }
  }

  // Subtle horizontal bark lenticels & lichen flecks
  for (let i = 0; i < 42; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 5 + rng() * 14;
    const ry = 2 + rng() * 4;
    const isMoss = rng() < 0.35;
    for (const ox of [-size, 0, size]) {
      if (x + ox + rx < 0 || x + ox - rx > size) continue;
      actx.fillStyle = isMoss ? 'rgba(138,162,102,0.22)' : 'rgba(202,196,184,0.24)';
      actx.beginPath();
      actx.ellipse(x + ox, y, rx, ry, 0, 0, Math.PI * 2);
      actx.fill();
    }
  }

  const normalCanvas = buildNormalMapCanvas(hc, 2.2);
  const map = new THREE.CanvasTexture(ac);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 2;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Draws a single painted broadleaf silhouette in neutral warm luminance so material.color tints each species cleanly.
 */
function drawLeafShape(
  ctx: CanvasRenderingContext2D,
  len: number,
  wid: number,
  variant: 'oak' | 'ginkgo',
  shade: number
): void {
  const baseR = Math.round(Math.min(255, shade * 255));
  const baseG = Math.round(Math.min(255, shade * 246));
  const baseB = Math.round(Math.min(255, shade * 224));
  const tipR = Math.round(Math.min(255, shade * 268));
  const tipG = Math.round(Math.min(255, shade * 254));
  const tipB = Math.round(Math.min(255, shade * 218));
  const grad = ctx.createLinearGradient(0, 0, 0, -len);
  grad.addColorStop(0, `rgb(${Math.round(baseR * 0.8)},${Math.round(baseG * 0.78)},${Math.round(baseB * 0.74)})`);
  grad.addColorStop(0.55, `rgb(${baseR},${baseG},${baseB})`);
  grad.addColorStop(1, `rgb(${tipR},${tipG},${tipB})`);

  ctx.fillStyle = grad;
  ctx.beginPath();
  if (variant === 'ginkgo') {
    // Iconic scalloped fan-shaped ginkgo leaf with subtle center notch
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-wid * 0.72, -len * 0.35, -wid * 0.92, -len * 0.82);
    ctx.quadraticCurveTo(-wid * 0.45, -len * 1.08, -wid * 0.08, -len * 0.9);
    ctx.quadraticCurveTo(0, -len * 0.76, wid * 0.08, -len * 0.9);
    ctx.quadraticCurveTo(wid * 0.45, -len * 1.08, wid * 0.92, -len * 0.82);
    ctx.quadraticCurveTo(wid * 0.72, -len * 0.35, 0, 0);
  } else {
    // Lobed sunlit oak/maple spray leaf with crisp organic taper
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-wid * 0.65, -len * 0.14, -wid * 0.95, -len * 0.38, -wid * 0.56, -len * 0.52);
    ctx.bezierCurveTo(-wid * 0.92, -len * 0.64, -wid * 0.68, -len * 0.84, -wid * 0.3, -len * 0.84);
    ctx.quadraticCurveTo(-wid * 0.12, -len * 0.98, 0, -len * 1.06);
    ctx.quadraticCurveTo(wid * 0.12, -len * 0.98, wid * 0.3, -len * 0.84);
    ctx.bezierCurveTo(wid * 0.68, -len * 0.84, wid * 0.92, -len * 0.64, wid * 0.56, -len * 0.52);
    ctx.bezierCurveTo(wid * 0.95, -len * 0.38, wid * 0.65, -len * 0.14, 0, 0);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle sunlit center vein for close-up botanical fidelity
  ctx.strokeStyle = `rgba(${Math.round(baseR * 0.68)},${Math.round(baseG * 0.64)},${Math.round(baseB * 0.56)},0.52)`;
  ctx.lineWidth = Math.max(1, wid * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.06);
  ctx.lineTo(0, -len * 0.78);
  ctx.stroke();
}

/**
 * Generates an alpha-tested painted spray of overlapping broadleaf leaves radiating from fine twigs.
 */
function createLeafClusterTexture(variant: 'oak' | 'ginkgo', seed: number): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = createSeededRandom(seed);

  // Delicate forked inner woody twig tying the spray visually to the branch
  ctx.strokeStyle = 'rgb(112,86,62)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.92);
  ctx.quadraticCurveTo(s * 0.48, s * 0.62, s * 0.5, s * 0.36);
  ctx.stroke();
  ctx.lineWidth = 2.6;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.68);
    ctx.quadraticCurveTo(s * (0.5 + dir * 0.16), s * 0.56, s * (0.5 + dir * 0.28), s * 0.44);
    ctx.stroke();
  }

  // Two overlapping depth passes: darker shadowed inner leaves first, bright sunlit outer leaves on top
  const passes = [
    { count: 22, shadeMin: 0.62, shadeMax: 0.78, lenMin: 34, lenMax: 48, spread: 0.36 },
    { count: 24, shadeMin: 0.84, shadeMax: 1.0, lenMin: 26, lenMax: 42, spread: 0.34 },
  ];
  for (const p of passes) {
    for (let i = 0; i < p.count; i++) {
      const ang = (i / p.count) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const dist = s * (0.04 + Math.pow(rng(), 0.78) * p.spread);
      const px = s * 0.5 + Math.cos(ang) * dist * 1.08;
      const py = s * 0.52 + Math.sin(ang) * dist * 0.94;
      const len = p.lenMin + rng() * (p.lenMax - p.lenMin);
      const wid = len * (variant === 'ginkgo' ? 0.58 + rng() * 0.16 : 0.46 + rng() * 0.14);
      const rot = Math.atan2(py - s * 0.56, px - s * 0.5) + Math.PI * 0.5 + (rng() - 0.5) * 0.75;
      const shade = p.shadeMin + rng() * (p.shadeMax - p.shadeMin);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      drawLeafShape(ctx, len, wid, variant, shade);
      ctx.restore();
    }
  }

  bleedAlphaEdges(c, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates delicate arching meadow grass blades with occasional sunlit cream/amber wildflower blooms.
 */
function createGrassTuftTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = createSeededRandom(3319);

  for (let i = 0; i < 18; i++) {
    const bx = s * (0.2 + rng() * 0.6);
    const lean = (bx - s * 0.5) * 0.95 + (rng() - 0.5) * 28;
    const h = s * (0.42 + rng() * 0.46);
    const w = 3.2 + rng() * 3.0;
    const g = ctx.createLinearGradient(bx, s, bx + lean, s - h);
    g.addColorStop(0, 'rgb(92,118,52)');
    g.addColorStop(0.55, 'rgb(142,174,82)');
    g.addColorStop(1, 'rgb(198,214,122)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, s);
    ctx.quadraticCurveTo(bx + lean * 0.35 - w * 0.25, s - h * 0.55, bx + lean, s - h);
    ctx.quadraticCurveTo(bx + lean * 0.35 + w * 0.35, s - h * 0.55, bx + w * 0.5, s);
    ctx.closePath();
    ctx.fill();

    // Subtle cream or golden wildflower dot at the tip of a few blades
    if (i % 5 === 0) {
      ctx.fillStyle = i % 10 === 0 ? 'rgb(252,244,210)' : 'rgb(246,204,96)';
      ctx.beginPath();
      ctx.arc(bx + lean, s - h + 3, 4.2 + rng() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  bleedAlphaEdges(c, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

/**
 * Builds a smoothly curved, tapering woody limb or root along a CatmullRomCurve3 with clean cylindrical UVs.
 */
function createTaperedLimbGeometry(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  radialSegs: number,
  tubularSegs: number,
  flareRoot = 0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const totalLen = Math.max(0.1, curve.getLength());
  const pos: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const prevNormal = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const p = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tangent).normalize();
    if (i === 0) {
      const ref = Math.abs(tangent.x) < 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      binormal.crossVectors(tangent, ref).normalize();
      normal.crossVectors(binormal, tangent).normalize();
    } else {
      binormal.crossVectors(tangent, prevNormal);
      if (binormal.lengthSq() < 1e-6) {
        binormal.crossVectors(tangent, new THREE.Vector3(0, 0, 1));
      }
      binormal.normalize();
      normal.crossVectors(binormal, tangent).normalize();
    }
    prevNormal.copy(normal);

    const rootBoost = flareRoot > 0 ? Math.pow(Math.max(0, 1 - t * 3.8), 2) * flareRoot : 0;
    const rad = THREE.MathUtils.lerp(rStart, rEnd, t) + rootBoost;
    const vCoord = t * totalLen * 0.14;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const a = u * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const vx = p.x + (normal.x * cos + binormal.x * sin) * rad;
      const vy = p.y + (normal.y * cos + binormal.y * sin) * rad;
      const vz = p.z + (normal.z * cos + binormal.z * sin) * rad;
      pos.push(vx, vy, vz);
      uv.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  // Cap limb tip cleanly
  if (rEnd > 0.01) {
    const tipCenterIdx = pos.length / 3;
    const tipPt = curve.getPointAt(1);
    pos.push(tipPt.x, tipPt.y, tipPt.z);
    uv.push(0.5, totalLen * 0.14);
    const lastRing = tubularSegs * stride;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(lastRing + j, lastRing + j + 1, tipCenterIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gently cupped & arched botanical foliage card so leaf pads catch sunlight across curved planes.
 */
function createCuppedCardGeometry(width: number, height: number, segs: number, bow: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segs, segs);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / Math.max(0.1, width * 0.5);
    const ny = y / Math.max(0.1, height * 0.5);
    const arch = (1 - nx * nx * 0.55 - ny * ny * 0.45) * bow;
    pos.setZ(i, arch);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates clean triplanar-style box UVs so limestone normal maps wrap evenly across cliffs & meadows.
 */
function assignBoxUVs(geo: THREE.BufferGeometry, uvScale = 0.032): void {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i));
    const ay = Math.abs(nrm.getY(i));
    const az = Math.abs(nrm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * uvScale;
      uv[i * 2 + 1] = z * uvScale;
    } else if (ax >= az) {
      uv[i * 2] = z * uvScale;
      uv[i * 2 + 1] = y * uvScale;
    } else {
      uv[i * 2] = x * uvScale;
      uv[i * 2 + 1] = y * uvScale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function createArchedWaterfallGeometry(width: number, drop: number): THREE.BufferGeometry {
  const segX = 5;
  const segY = 14;
  const geom = new THREE.PlaneGeometry(width, drop, segX, segY);
  const pos = geom.getAttribute('position');
  const outBow = Math.min(width * 1.45, drop * 0.14);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // +drop/2 at top lip -> -drop/2 at bottom
    const t = Math.max(0, Math.min(1, 0.5 - y / Math.max(1, drop))); // 0 at lip, 1 at bottom
    const uNorm = x / Math.max(0.5, width * 0.5); // -1..1
    // Gentle outward parabolic arch + slight convex curtain bulge across width
    const archZ = (1 - Math.pow(1 - t, 1.85)) * outBow + (1 - uNorm * uNorm) * width * 0.14;
    // Slight fanning expansion as water falls into mist
    const fanX = x * (1 + t * 0.24);
    pos.setXYZ(i, fanX, y, archZ);
  }
  geom.computeVertexNormals();
  return geom;
}

function paintVertexGradient(
  geo: THREE.BufferGeometry,
  colorAt: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => THREE.Color
): void {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(colorAt(pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i)));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function toFlat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) geo.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Normalizes attributes and merges BufferGeometries into one draw call, disposing inputs. */
function mergeNormalized(
  geoms: THREE.BufferGeometry[],
  keepColor: boolean,
  keepUv = false
): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null;
  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < geoms.length; i++) {
    const raw = geoms[i];
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (keepUv) {
      if (!g.getAttribute('uv')) assignBoxUVs(g, 0.032);
    } else if (g.getAttribute('uv')) {
      g.deleteAttribute('uv');
    }
    if (keepColor) {
      if (!g.getAttribute('color')) {
        const count = g.getAttribute('position').count;
        const arr = new Float32Array(count * 3);
        arr.fill(1);
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
    } else if (g.getAttribute('color')) {
      g.deleteAttribute('color');
    }
    prepared.push(g);
  }
  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i++) prepared[i].dispose();
  if (merged) merged.computeBoundingSphere();
  return merged;
}

/** Extracts all child Mesh geometries baked into `root` local/world space grouped by material. */
function collectBakedGeoms(
  root: THREE.Object3D,
  buckets: Map<THREE.Material, THREE.BufferGeometry[]>
): void {
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat) return;
    const g = obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(g);
    obj.geometry.dispose();
  });
}

function paintFaces(
  geo: THREE.BufferGeometry,
  colorAt: (cx: number, cy: number, cz: number, nx: number, ny: number, nz: number) => THREE.Color
): void {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const nx = (nrm.getX(i) + nrm.getX(i + 1) + nrm.getX(i + 2)) / 3;
    const ny = (nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2)) / 3;
    const nz = (nrm.getZ(i) + nrm.getZ(i + 1) + nrm.getZ(i + 2)) / 3;
    color.copy(colorAt(cx, cy, cz, nx, ny, nz));
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = color.r;
      colors[(i + k) * 3 + 1] = color.g;
      colors[(i + k) * 3 + 2] = color.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function pushTri(
  positions: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3
): void {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
}

function pushBand(
  positions: number[],
  upper: THREE.Vector3[],
  lower: THREE.Vector3[]
): void {
  const segments = upper.length;
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    pushTri(positions, upper[i], upper[j], lower[i]);
    pushTri(positions, upper[j], lower[j], lower[i]);
  }
}

function pushFacetBand(
  positions: number[],
  upper: THREE.Vector3[],
  lower: THREE.Vector3[],
  radius: number,
  depth: number,
  seed: number,
  bandIndex: number
): void {
  const segments = upper.length;
  const center = new THREE.Vector3();
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    const a = upper[i];
    const b = upper[j];
    const c = lower[i];
    const d = lower[j];
    center.copy(a).add(b).add(c).add(d).multiplyScalar(0.25);
    const radial = Math.hypot(center.x, center.z) || 1;
    const push = (hash2D(i, bandIndex, seed + 61) - 0.44) * radius * 0.11;
    const shelfBias = bandIndex % 2 === 1 ? radius * 0.028 : -radius * 0.018;
    const lift = (hash2D(i + 3, bandIndex, seed + 73) - 0.5) * depth * 0.055;
    center.x += (center.x / radial) * (push + shelfBias);
    center.z += (center.z / radial) * (push + shelfBias);
    center.y += lift;
    // Asymmetric split avoids uniform accordion diamonds while preserving crisp outward facets
    if (hash2D(i + 7, bandIndex, seed + 109) > 0.42) {
      pushTri(positions, a, b, center);
      pushTri(positions, b, d, center);
      pushTri(positions, d, c, center);
      pushTri(positions, c, a, center);
    } else if (hash2D(i, bandIndex + 5, seed + 131) > 0.5) {
      pushTri(positions, a, b, d);
      pushTri(positions, a, d, c);
    } else {
      pushTri(positions, a, b, c);
      pushTri(positions, b, d, c);
    }
  }
}

function angleDistance(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

function buttressMask(angle: number, seed: number): number {
  let mask = 0;
  for (let k = 0; k < 3; k++) {
    const center = hash2D(k, 5, seed + 80) * Math.PI * 2;
    const width = 0.42 + hash2D(k, 8, seed + 91) * 0.26;
    const lobe = Math.max(0, 1 - angleDistance(angle, center) / width);
    mask = Math.max(mask, lobe * lobe);
  }
  return mask;
}

function outlineNoise(angle: number, seed: number, frequency: number, salt: number): number {
  return fbm2D(Math.cos(angle) * frequency, Math.sin(angle) * frequency, 3, seed + salt);
}

/** Grass-rim radius at an angle, used to hang the waterfall on the lip. */
function islandLipRadius(radius: number, seed: number, angle: number): number {
  const lobe = outlineNoise(angle, seed, 1.55, 20);
  const rimScale = 0.96 + (lobe - 0.5) * 0.24;
  return radius * rimScale * 1.02;
}

/** Shared undulating grassy top elevation so terrain vertices, props, and waterfalls sit flush. */
function islandTopHeight(radius: number, seed: number, x: number, z: number): number {
  const nx = x / Math.max(1, radius);
  const nz = z / Math.max(1, radius);
  const distSq = Math.min(1.4, nx * nx + nz * nz);
  // Gently off-center rounded crown so islands feel sculpted rather than flat discs
  const cx = (hash2D(2, 1, seed) - 0.5) * 0.42;
  const cz = (hash2D(4, 3, seed) - 0.5) * 0.42;
  const peakDist = Math.hypot(nx - cx, nz - cz);
  const dome = Math.max(0, 1 - peakDist * 0.92);
  const mound = dome * dome * radius * 0.16;
  // Secondary subtle ridge / terrace roll across the meadow
  const roll = (fbm2D(nx * 1.45 + 3.1, nz * 1.45 - 1.7, 2, seed + 23) - 0.5) * radius * 0.11;
  // Taper edge slightly downward toward the lip without dipping below 0
  const edgeDrop = THREE.MathUtils.smoothstep(distSq, 0.55, 1.15) * radius * 0.04;
  return radius * 0.02 + mound + roll - edgeDrop;
}

function cliffRadiusScale(depthT: number): number {
  const keys = [
    [0, 0.93],
    [0.14, 0.94],
    [0.28, 0.84],
    [0.44, 0.79],
    [0.6, 0.55],
    [0.77, 0.4],
    [0.9, 0.21],
    [1, 0.06],
  ];
  const t = THREE.MathUtils.clamp(depthT, 0, 1);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const span = keys[i][0] - keys[i - 1][0];
      const u = span <= 0 ? 0 : (t - keys[i - 1][0]) / span;
      return THREE.MathUtils.lerp(keys[i - 1][1], keys[i][1], u);
    }
  }
  return 0.06;
}

function buildCliffRing(
  segments: number,
  radius: number,
  seed: number,
  ringIndex: number,
  yBase: number,
  radiusScale: number,
  radialJitter: number,
  heightJitter: number,
  buttress: number
): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const twist = (hash2D(i, ringIndex, seed + 17) - 0.5) * step * 0.55;
    const angle = (i / segments) * Math.PI * 2 + twist;
    const lobe = outlineNoise(angle, seed, 1.65 + ringIndex * 0.18, 20 + ringIndex * 13);
    const chip = hash2D(i, ringIndex + 4, seed + 29);
    // Occasional sharp fracture notch instead of a repeating alternating accordion pattern
    const notch = hash2D(i, ringIndex + 9, seed + 53) > 0.78 ? 0.88 : 1.0;
    const scale = Math.max(
      0.06,
      radiusScale + (lobe - 0.5) * radialJitter + (chip - 0.5) * radialJitter * 0.55 + buttressMask(angle, seed) * buttress
    );
    const r = radius * scale * notch;
    const y =
      yBase +
      (outlineNoise(angle, seed, 2.15, 40 + ringIndex * 7) - 0.5) * heightJitter +
      (hash2D(i, ringIndex + 11, seed + 5) - 0.5) * heightJitter * 0.45;
    points.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  return points;
}

function buildIslandGeometry(radius: number, depth: number, segments: number, seed: number): THREE.BufferGeometry {
  const grassRim: THREE.Vector3[] = [];
  const lip: THREE.Vector3[] = [];
  const lipUnder: THREE.Vector3[] = [];
  const innerMid: THREE.Vector3[] = [];
  const innerCore: THREE.Vector3[] = [];

  const centerX = (hash2D(2, 1, seed) - 0.5) * radius * 0.14;
  const centerZ = (hash2D(4, 3, seed) - 0.5) * radius * 0.14;
  const topCenter = new THREE.Vector3(centerX, islandTopHeight(radius, seed, centerX, centerZ), centerZ);
  const step = (Math.PI * 2) / segments;

  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const lobe = outlineNoise(angle, seed, 1.55, 20);
    const chip = hash2D(i, 1, seed + 9);
    const rimScale = 0.96 + (lobe - 0.5) * 0.24 + (chip - 0.5) * 0.06;
    const rimR = radius * rimScale * 1.035; // Chunky turf cap overhangs the rock brow underneath

    const rx = Math.cos(angle) * rimR;
    const rz = Math.sin(angle) * rimR;
    const topY = islandTopHeight(radius, seed, rx, rz);
    // Scalloped hanging grass skirt varying naturally around the perimeter
    const scallop = 0.085 + outlineNoise(angle, seed, 2.7, 51) * 0.07 + hash2D(i, 3, seed + 14) * 0.025;
    const drop = radius * scallop;

    grassRim.push(new THREE.Vector3(rx, topY, rz));
    lip.push(new THREE.Vector3(rx * 1.01, topY - drop, rz * 1.01));
    lipUnder.push(new THREE.Vector3(rx * 0.89, topY - drop * 0.92, rz * 0.89));

    // Slightly jittered inner meadow rings break up rigid radial pie slices
    const aMid = angle + (hash2D(i, 5, seed + 33) - 0.5) * step * 0.28;
    const rMid = rimR * (0.64 + (hash2D(i, 7, seed + 39) - 0.5) * 0.1);
    const mx = Math.cos(aMid) * rMid;
    const mz = Math.sin(aMid) * rMid;
    innerMid.push(new THREE.Vector3(mx, islandTopHeight(radius, seed, mx, mz), mz));

    const aCore = angle + (hash2D(i, 8, seed + 41) - 0.5) * step * 0.34;
    const rCore = rimR * (0.31 + (hash2D(i, 9, seed + 47) - 0.5) * 0.08);
    const cx = centerX * 0.45 + Math.cos(aCore) * rCore;
    const cz = centerZ * 0.45 + Math.sin(aCore) * rCore;
    innerCore.push(new THREE.Vector3(cx, islandTopHeight(radius, seed, cx, cz), cz));
  }

  // Rock brow tucks cleanly beneath the overhanging grass/root skirt with stepped sedimentary shelves below
  const brow = buildCliffRing(segments, radius, seed, 2, -depth * 0.14, 0.93, 0.17, depth * 0.042, 0.075);
  const shelf = buildCliffRing(segments, radius, seed, 3, -depth * 0.28, 0.84, 0.17, depth * 0.05, 0.065);
  const waist = buildCliffRing(segments, radius, seed, 4, -depth * 0.44, 0.79, 0.16, depth * 0.045, 0.05);
  const haunch = buildCliffRing(segments, radius, seed, 5, -depth * 0.6, 0.55, 0.15, depth * 0.04, 0.035);
  const belly = buildCliffRing(segments, radius, seed, 6, -depth * 0.77, 0.4, 0.13, depth * 0.035, 0.025);
  const toe = buildCliffRing(segments, radius, seed, 7, -depth * 0.9, 0.21, 0.09, depth * 0.03, 0);
  const tip = new THREE.Vector3(
    (fbm2D(0.4, 1.1, 2, seed + 7) - 0.5) * radius * 0.34,
    -depth * (0.94 + hash2D(1, 7, seed) * 0.16),
    (fbm2D(1.3, 0.2, 2, seed + 11) - 0.5) * radius * 0.34
  );

  const positions: number[] = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    // Angle increases toward +Z, which is clockwise from above, so reverse the grass cap winding.
    pushTri(positions, topCenter, innerCore[j], innerCore[i]);
  }
  pushBand(positions, innerCore, innerMid);
  pushBand(positions, innerMid, grassRim);
  pushBand(positions, grassRim, lip);
  pushBand(positions, lip, lipUnder);
  pushFacetBand(positions, lipUnder, brow, radius, depth, seed, 1);
  pushFacetBand(positions, brow, shelf, radius, depth, seed, 2);
  pushFacetBand(positions, shelf, waist, radius, depth, seed, 3);
  pushFacetBand(positions, waist, haunch, radius, depth, seed, 4);
  pushFacetBand(positions, haunch, belly, radius, depth, seed, 5);
  pushFacetBand(positions, belly, toe, radius, depth, seed, 6);
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    pushTri(positions, toe[i], toe[j], tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  paintVertexGradient(geo, (x, y, z, _nx, ny, _nz) => {
    const jitter = fbm2D(x * 0.075, z * 0.075 + y * 0.05, 2, seed + 3);
    // Upward-facing rolling meadow cap
    if (ny > 0.52 && y > -radius * 0.04) {
      const crest = THREE.MathUtils.clamp((y - radius * 0.02) / (radius * 0.16), 0, 1);
      scratch.copy(GRASS_DARK).lerp(GRASS, 0.35 + crest * 0.5 + (jitter - 0.5) * 0.28);
      if (crest > 0.65) scratch.offsetHSL(-0.015, 0.03, 0.04);
      return scratch;
    }
    // Overhanging scalloped turf skirt (side of the grass cap)
    if (y > -radius * 0.16 && ny > -0.25) {
      scratch.copy(GRASS_RIM).lerp(GRASS_DARK, THREE.MathUtils.clamp(-y / (radius * 0.14), 0, 0.72));
      if (jitter > 0.6) scratch.lerp(GRASS, 0.22);
      return scratch;
    }
    // Shadowed earth/root tuck right underneath the turf overhang
    if (y > -depth * 0.16 && ny <= -0.15) {
      scratch.copy(DIRT_RIM).lerp(ROCK_DARK, 0.42 + (jitter - 0.5) * 0.2);
      return scratch;
    }
    // Thin warm earth/root collar transitioning from turf skirt into cool limestone/slate
    if (y > -depth * 0.15) {
      scratch.copy(DIRT_RIM).lerp(ROCK_LIT, THREE.MathUtils.clamp((-y - radius * 0.08) / (depth * 0.085), 0, 1));
      if (jitter > 0.55) scratch.lerp(ROCK, 0.25);
      return scratch;
    }

    // Horizontal rock strata bands + subtle ambient occlusion on downward-facing undersides
    const depthFrac = THREE.MathUtils.clamp(-y / Math.max(1, depth), 0, 1);
    const strataWave = Math.sin(depthFrac * Math.PI * 5.5 + jitter * 1.4) * 0.5 + 0.5;
    if (depthFrac < 0.28) {
      scratch.copy(ROCK).lerp(ROCK_LIT, 0.35 + strataWave * 0.45);
    } else if (depthFrac < 0.6) {
      scratch.copy(ROCK_MID).lerp(ROCK, strataWave * 0.72);
    } else {
      scratch.copy(ROCK_DEEP).lerp(ROCK_DARK, strataWave * 0.65);
    }
    if (ny > 0.28) {
      scratch.lerp(ROCK_LIT, 0.32);
    } else if (ny < -0.32) {
      scratch.lerp(ROCK_DEEP, 0.38);
    }
    scratch.offsetHSL(0, (jitter - 0.5) * 0.02, (jitter - 0.5) * 0.06);
    return scratch;
  });
  assignBoxUVs(geo, 0.032);
  geo.computeBoundingSphere();
  return geo;
}

function createRoundTree(
  height: number,
  rng: () => number,
  trunkMat: THREE.Material,
  canopyMats: THREE.Material[],
  tier: 'hero' | 'mid' | 'horizon',
  isMobile: boolean
): THREE.Group {
  const g = new THREE.Group();
  const rBase = height * range(rng, 0.056, 0.072);
  const leanX = range(rng, -height * 0.14, height * 0.14);
  const leanZ = range(rng, -height * 0.14, height * 0.14);
  const trunkTopY = height * range(rng, 0.52, 0.62);
  const radSegs = tier === 'hero' ? 8 : 6;
  const tubSegs = tier === 'hero' ? 7 : 5;

  // Curved wind-swept trunk with flared base settling firmly into the meadow
  const trunkPts = [
    new THREE.Vector3(0, -height * 0.06, 0),
    new THREE.Vector3(leanX * 0.25, trunkTopY * 0.34, leanZ * 0.25),
    new THREE.Vector3(leanX * 0.72 + range(rng, -height * 0.04, height * 0.04), trunkTopY * 0.72, leanZ * 0.68),
    new THREE.Vector3(leanX, trunkTopY, leanZ),
  ];
  const trunkGeo = createTaperedLimbGeometry(trunkPts, rBase, rBase * 0.42, radSegs, tubSegs, rBase * 0.48);
  g.add(new THREE.Mesh(trunkGeo, trunkMat));

  // Flared surface roots anchoring hero & mid trees onto rolling hills
  const rootCount = tier === 'hero' ? 4 : tier === 'mid' ? 2 : 0;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + rng() * 0.5;
    const reach = rBase * range(rng, 2.2, 3.3);
    const rootPts = [
      new THREE.Vector3(Math.cos(a) * rBase * 0.35, height * 0.045, Math.sin(a) * rBase * 0.35),
      new THREE.Vector3(Math.cos(a) * reach * 0.55, -height * 0.015, Math.sin(a) * reach * 0.55),
      new THREE.Vector3(Math.cos(a) * reach, -height * 0.09, Math.sin(a) * reach),
    ];
    g.add(new THREE.Mesh(createTaperedLimbGeometry(rootPts, rBase * 0.52, rBase * 0.12, 5, 3), trunkMat));
  }

  // Spreading gnarled broadleaf boughs forming a layered airy crown
  const boughCount = tier === 'horizon' ? 3 : isMobile ? 4 : 5;
  const canopyMat = canopyMats[Math.floor(rng() * canopyMats.length)];
  const padCenters: Array<{ pos: THREE.Vector3; radius: number }> = [];
  const crownCenter = new THREE.Vector3(leanX, height * 0.68, leanZ);
  let canopyMaxR = height * 0.35;

  for (let i = 0; i < boughCount; i++) {
    const yaw = (i / boughCount) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const forkT = range(rng, 0.46, 0.88);
    const startX = leanX * forkT;
    const startY = trunkTopY * forkT;
    const startZ = leanZ * forkT;
    const reach = height * range(rng, 0.28, 0.46);
    const lift = height * range(rng, 0.16, 0.34);

    const mid = new THREE.Vector3(
      startX + Math.cos(yaw) * reach * 0.52,
      startY + lift * 0.45 + range(rng, -height * 0.04, height * 0.04),
      startZ + Math.sin(yaw) * reach * 0.52
    );
    const end = new THREE.Vector3(
      startX + Math.cos(yaw) * reach,
      startY + lift,
      startZ + Math.sin(yaw) * reach
    );
    const bR = rBase * range(rng, 0.36, 0.48) * (1.15 - forkT * 0.35);
    g.add(
      new THREE.Mesh(
        createTaperedLimbGeometry([new THREE.Vector3(startX, startY, startZ), mid, end], bR, bR * 0.22, tier === 'hero' ? 6 : 5, 4),
        trunkMat
      )
    );
    padCenters.push({ pos: end, radius: height * range(rng, 0.24, 0.34) });
    canopyMaxR = Math.max(canopyMaxR, end.distanceTo(crownCenter) + height * 0.2);

    // Secondary forked sub-twig for hero trees on desktop
    if (tier === 'hero' && !isMobile) {
      const subYaw = yaw + (i % 2 === 0 ? 0.62 : -0.62);
      const subEnd = new THREE.Vector3(
        mid.x + Math.cos(subYaw) * reach * 0.52,
        mid.y + lift * 0.54,
        mid.z + Math.sin(subYaw) * reach * 0.52
      );
      g.add(
        new THREE.Mesh(
          createTaperedLimbGeometry([mid.clone(), subEnd], bR * 0.48, bR * 0.14, 4, 2),
          trunkMat
        )
      );
      padCenters.push({ pos: subEnd, radius: height * range(rng, 0.18, 0.25) });
    }
  }

  // Crown apex leader bough & foliage pad
  const apexEnd = new THREE.Vector3(
    leanX + range(rng, -height * 0.08, height * 0.08),
    height * range(rng, 0.78, 0.9),
    leanZ + range(rng, -height * 0.08, height * 0.08)
  );
  g.add(
    new THREE.Mesh(
      createTaperedLimbGeometry([new THREE.Vector3(leanX, trunkTopY * 0.9, leanZ), apexEnd], rBase * 0.42, rBase * 0.14, 5, 3),
      trunkMat
    )
  );
  padCenters.push({ pos: apexEnd, radius: height * range(rng, 0.3, 0.4) });

  // Layered cupped alpha-tested broadleaf cluster cards with sunlit-top to warm-shadowed-underside AO
  const cardSegs = tier === 'hero' && !isMobile ? 2 : 1;
  const cardsPerPad = tier === 'horizon' ? 2 : isMobile ? 3 : 4;
  const tmpCol = new THREE.Color();
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const unitScale = new THREE.Vector3(1, 1, 1);

  for (const pad of padCenters) {
    for (let k = 0; k < cardsPerPad; k++) {
      const sz = pad.radius * range(rng, 1.55, 2.15);
      const card = createCuppedCardGeometry(sz, sz * range(rng, 0.85, 1.08), cardSegs, sz * 0.18);
      // Fan cards across varied horizontal/tilted orientations so canopy feels lush from every angle
      const yaw = (k / cardsPerPad) * Math.PI * 2 + rng() * 0.65;
      const pitch = k === 0 ? -Math.PI * 0.44 + range(rng, -0.22, 0.22) : range(rng, -0.95, 0.72);
      euler.set(pitch, yaw, range(rng, -0.45, 0.45));
      quat.setFromEuler(euler);
      const offset = new THREE.Vector3(
        range(rng, -pad.radius * 0.32, pad.radius * 0.32),
        range(rng, -pad.radius * 0.12, pad.radius * 0.28),
        range(rng, -pad.radius * 0.32, pad.radius * 0.32)
      );
      mat4.compose(pad.pos.clone().add(offset), quat, unitScale);
      card.applyMatrix4(mat4);
      card.computeVertexNormals();

      // Baked crown sunlight + inner-bough occlusion gradient
      paintVertexGradient(card, (x, y, z) => {
        const hT = THREE.MathUtils.clamp((y - trunkTopY * 0.65) / Math.max(0.1, height * 0.55), 0, 1);
        const radT = THREE.MathUtils.clamp(Math.hypot(x - crownCenter.x, y - crownCenter.y, z - crownCenter.z) / Math.max(0.1, canopyMaxR), 0, 1);
        const lit = THREE.MathUtils.clamp(hT * 0.68 + radT * 0.42, 0, 1);
        tmpCol.setRGB(0.56 + lit * 0.58, 0.48 + lit * 0.58, 0.42 + lit * 0.52);
        return tmpCol;
      });
      g.add(new THREE.Mesh(card, canopyMat));
    }
  }
  return g;
}

/**
 * Wind-sculpted bare deadwood oak snag with gnarled curved trunk and forked tapering limbs.
 */
function createBareTree(
  height: number,
  rng: () => number,
  bareMat: THREE.Material,
  tier: 'hero' | 'mid' | 'horizon'
): THREE.Group {
  const g = new THREE.Group();
  const rBase = height * 0.044;
  const leanX = range(rng, -height * 0.2, height * 0.2);
  const leanZ = range(rng, -height * 0.2, height * 0.2);
  const trunkPts = [
    new THREE.Vector3(0, -height * 0.05, 0),
    new THREE.Vector3(leanX * 0.32, height * 0.28, leanZ * 0.24),
    new THREE.Vector3(leanX * 0.78, height * 0.62, leanZ * 0.85),
    new THREE.Vector3(leanX * 1.05, height * 0.92, leanZ * 0.96),
  ];
  g.add(new THREE.Mesh(createTaperedLimbGeometry(trunkPts, rBase, rBase * 0.14, tier === 'hero' ? 7 : 5, 6, rBase * 0.42), bareMat));

  const branches = tier === 'horizon' ? 3 : 5;
  for (let i = 0; i < branches; i++) {
    const t = range(rng, 0.38, 0.84);
    const sx = leanX * t;
    const sy = height * t * 0.9;
    const sz = leanZ * t;
    const yaw = (i / branches) * Math.PI * 2 + rng() * 0.5;
    const reach = height * range(rng, 0.22, 0.38);
    const rise = height * range(rng, 0.14, 0.32);
    const mid = new THREE.Vector3(
      sx + Math.cos(yaw) * reach * 0.56,
      sy + rise * 0.38 + range(rng, -height * 0.05, height * 0.05),
      sz + Math.sin(yaw) * reach * 0.56
    );
    const end = new THREE.Vector3(sx + Math.cos(yaw) * reach, sy + rise, sz + Math.sin(yaw) * reach);
    const br = rBase * range(rng, 0.32, 0.46) * (1.2 - t * 0.5);
    g.add(new THREE.Mesh(createTaperedLimbGeometry([new THREE.Vector3(sx, sy, sz), mid, end], br, br * 0.12, 5, 4), bareMat));

    if (tier !== 'horizon') {
      const fYaw = yaw + (i % 2 === 0 ? 0.58 : -0.58);
      const fEnd = new THREE.Vector3(
        mid.x + Math.cos(fYaw) * reach * 0.48,
        mid.y + rise * 0.65,
        mid.z + Math.sin(fYaw) * reach * 0.48
      );
      g.add(new THREE.Mesh(createTaperedLimbGeometry([mid.clone(), fEnd], br * 0.45, br * 0.1, 4, 2), bareMat));
    }
  }
  return g;
}

/**
 * Crossed botanical meadow grass-blade & wildflower tuft card placed near tree roots and boulders.
 */
function createGrassTuft(size: number, rng: () => number, grassMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const c = new THREE.Color();
  const shade = range(rng, 0.88, 1.08);
  for (let i = 0; i < 2; i++) {
    const geo = new THREE.PlaneGeometry(size, size * 0.72, 1, 1);
    geo.translate(0, size * 0.32, 0);
    geo.rotateY(i * Math.PI * 0.5 + range(rng, -0.22, 0.22));
    paintVertexGradient(geo, (_x, y) => {
      const t = THREE.MathUtils.clamp(y / Math.max(0.1, size * 0.72), 0, 1);
      c.setRGB((0.68 + t * 0.38) * shade, (0.72 + t * 0.34) * shade, (0.58 + t * 0.36) * shade);
      return c;
    });
    g.add(new THREE.Mesh(geo, grassMat));
  }
  return g;
}

/** Perturbs matching vertex coordinates identically so flat-shaded polyhedra stay watertight. */
function cleavePolyhedron(
  geo: THREE.BufferGeometry,
  seed: number,
  amp: number,
  flattenTop = false
): void {
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Bucket by rounded normalized direction so shared corners stay welded across unindexed faces
    const len = Math.hypot(x, y, z) || 1;
    const kx = Math.round((x / len) * 100);
    const ky = Math.round((y / len) * 100);
    const kz = Math.round((z / len) * 100);
    const h = hash2D(kx * 0.13 + kz * 0.31, ky * 0.27, seed) - 0.5;
    const s = 1 + h * amp;
    let ny = y * s;
    if (flattenTop && ny > 0.35 * len) ny = 0.35 * len + (ny - 0.35 * len) * 0.35;
    pos.setXYZ(i, x * s, ny, z * s);
  }
  geo.computeVertexNormals();
}

function createBoulder(size: number, rng: () => number, boulderMat: THREE.Material): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(size, 1);
  cleavePolyhedron(geo, Math.floor(rng() * 9999), 0.32, true);
  geo.scale(1.08 + rng() * 0.18, 0.64 + rng() * 0.22, 0.88 + rng() * 0.22);
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  const moss = new THREE.Color(0x88a458);
  paintVertexGradient(geo, (_x, _y, _z, _nx, ny) => {
    if (ny > 0.55) scratch.copy(BOULDER).lerp(moss, THREE.MathUtils.clamp((ny - 0.55) * 1.15, 0, 0.48));
    else if (ny > 0.25) scratch.copy(BOULDER).offsetHSL(0, 0, 0.03);
    else if (ny < -0.25) scratch.copy(BOULDER_DARK).offsetHSL(0, 0, -0.05);
    else scratch.copy(BOULDER_DARK).lerp(BOULDER, 0.42 + ny * 0.22);
    return scratch;
  });
  assignBoxUVs(geo, 0.055);
  return new THREE.Mesh(geo, boulderMat);
}

function createCliffChunk(size: number, rng: () => number, chunkMat: THREE.Material): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(size, 1);
  cleavePolyhedron(geo, Math.floor(rng() * 9999), 0.38, true);
  geo.scale(1.22 + rng() * 0.28, 0.62 + rng() * 0.42, 0.78 + rng() * 0.32);
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  paintVertexGradient(geo, (_x, _y, _z, _nx, ny) => {
    if (ny > 0.25) scratch.copy(ROCK).lerp(ROCK_LIT, 0.42);
    else if (ny < -0.25) scratch.copy(ROCK_DEEP).lerp(ROCK_DARK, 0.35);
    else scratch.copy(ROCK_MID).lerp(ROCK, 0.35 + ny * 0.25);
    return scratch;
  });
  assignBoxUVs(geo, 0.038);
  return new THREE.Mesh(geo, chunkMat);
}

/** Two-tier sculpted smooth rock fang matching the stepped slate cliff silhouette. */
function createHangingSpire(
  radius: number,
  height: number,
  rng: () => number,
  mat: THREE.Material
): THREE.Mesh {
  const seed = Math.floor(rng() * 9999);
  const segs = 10;
  const ringTop: THREE.Vector3[] = [];
  const ringMid: THREE.Vector3[] = [];
  const ringLow: THREE.Vector3[] = [];
  const step = (Math.PI * 2) / segs;

  for (let i = 0; i < segs; i++) {
    const a = i * step + (hash2D(i, 1, seed) - 0.5) * step * 0.34;
    const notch = hash2D(i, 2, seed) > 0.74 ? 0.8 : 1.0;
    const rTop = radius * (0.86 + hash2D(i, 3, seed) * 0.32) * notch;
    ringTop.push(new THREE.Vector3(Math.cos(a) * rTop, height * 0.5, Math.sin(a) * rTop));

    const aMid = a + (hash2D(i, 4, seed) - 0.5) * step * 0.28;
    const rMid = radius * (0.58 + hash2D(i, 5, seed) * 0.32) * (i % 3 === 0 ? 0.86 : 1.0);
    const yMid = height * (0.04 + (hash2D(i, 6, seed) - 0.5) * 0.12);
    ringMid.push(new THREE.Vector3(Math.cos(aMid) * rMid, yMid, Math.sin(aMid) * rMid));

    const aLow = aMid + (hash2D(i, 7, seed) - 0.5) * step * 0.24;
    const rLow = radius * (0.24 + hash2D(i, 8, seed) * 0.18);
    const yLow = height * (-0.28 + (hash2D(i, 9, seed) - 0.5) * 0.1);
    ringLow.push(new THREE.Vector3(Math.cos(aLow) * rLow, yLow, Math.sin(aLow) * rLow));
  }
  const topCap = new THREE.Vector3(0, height * 0.54, 0);
  const tip = new THREE.Vector3(
    (rng() - 0.5) * radius * 0.42,
    -height * 0.52,
    (rng() - 0.5) * radius * 0.42
  );

  const positions: number[] = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    pushTri(positions, topCap, ringTop[j], ringTop[i]);
  }
  pushBand(positions, ringTop, ringMid);
  pushBand(positions, ringMid, ringLow);
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    pushTri(positions, ringLow[i], ringLow[j], tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  paintVertexGradient(geo, (_x, y, _z, _nx, ny) => {
    const f = THREE.MathUtils.clamp((height * 0.5 - y) / height, 0, 1);
    scratch.copy(ROCK_MID).lerp(ROCK_DEEP, f * 0.85);
    if (ny > 0.22) scratch.lerp(ROCK_LIT, 0.28);
    else if (ny < -0.3) scratch.lerp(ROCK_DEEP, 0.25);
    return scratch;
  });
  assignBoxUVs(geo, 0.036);
  return new THREE.Mesh(geo, mat);
}

/** Smooth billowing cumulus cloud with sunlit cream top & cool sky-blue underside shading. */
function createCloud(width: number, rng: () => number, cloudMat: THREE.Material, isMobile: boolean): THREE.Mesh {
  const puffs = (isMobile ? 5 : 7) + Math.floor(rng() * 3);
  const parts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const cTop = new THREE.Color(0xffffff);
  const cMid = new THREE.Color(0xeef6fc);
  const cBot = new THREE.Color(0xbcd8ee);
  const tmpC = new THREE.Color();

  for (let i = 0; i < puffs; i++) {
    const s = width * range(rng, 0.22, 0.42);
    const g = new THREE.IcosahedronGeometry(s, isMobile ? 1 : 2);
    const px = range(rng, -width * 0.42, width * 0.42);
    const py = range(rng, -s * 0.06, s * 0.24);
    const pz = range(rng, -width * 0.24, width * 0.24);
    pos.set(px, py, pz);
    scale.set(1.18, 0.66, 1.04);
    mat4.compose(pos, quat, scale);
    g.applyMatrix4(mat4);
    g.computeVertexNormals();
    paintVertexGradient(g, (_x, y, _z, _nx, ny) => {
      const t = THREE.MathUtils.clamp((ny * 0.6 + (y / Math.max(1, width * 0.3)) * 0.4) * 0.5 + 0.5, 0, 1);
      if (t < 0.45) tmpC.copy(cBot).lerp(cMid, t / 0.45);
      else tmpC.copy(cMid).lerp(cTop, (t - 0.45) / 0.55);
      return tmpC;
    });
    parts.push(g);
  }
  const merged = mergeNormalized(parts, true, false) ?? new THREE.IcosahedronGeometry(width * 0.3, 1);
  return new THREE.Mesh(merged, cloudMat);
}

function placeOnGrass(
  _islandGroup: THREE.Group,
  spec: IslandSpec,
  rng: () => number,
  minR: number,
  maxR: number
): THREE.Vector3 {
  const a = rng() * Math.PI * 2;
  const rad = range(rng, spec.radius * minR, spec.radius * maxR);
  const x = Math.cos(a) * rad;
  const z = Math.sin(a) * rad;
  return new THREE.Vector3(x, islandTopHeight(spec.radius, spec.seed, x, z), z);
}

function buildFloatingIsland(
  spec: IslandSpec,
  islandMat: THREE.Material,
  waterfallMat: THREE.ShaderMaterial,
  mistSpriteMat: THREE.SpriteMaterial,
  trunkMat: THREE.Material,
  bareMat: THREE.Material,
  canopyMats: THREE.Material[],
  boulderMat: THREE.Material,
  grassMat: THREE.Material,
  propBuckets: Map<THREE.Material, THREE.BufferGeometry[]>,
  disposables: { geoms: THREE.BufferGeometry[]; mats: THREE.Material[] },
  isMobile: boolean
): { group: THREE.Group; waterfallLipWorld?: THREE.Vector3 } {
  const rng = createSeededRandom(spec.seed);
  const islandGroup = new THREE.Group();
  islandGroup.position.set(spec.x, spec.y, spec.z);

  const rockParts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const posV = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const unitScale = new THREE.Vector3(1, 1, 1);

  const segments = spec.tier === 'horizon' ? 14 : spec.tier === 'hero' ? 22 : 18;
  rockParts.push(buildIslandGeometry(spec.radius, spec.depth, segments, spec.seed));

  const cliffRocks = spec.tier === 'horizon' ? 3 : spec.tier === 'hero' ? 8 : 5;
  for (let i = 0; i < cliffRocks; i++) {
    const a = rng() * Math.PI * 2;
    const drop = range(rng, 0.16, 0.64);
    const y = -spec.depth * drop;
    const surface = spec.radius * cliffRadiusScale(drop) * range(rng, 0.96, 1.04);
    const rock = createCliffChunk(range(rng, spec.radius * 0.05, spec.radius * 0.095), rng, islandMat);
    posV.set(Math.cos(a) * surface, y, Math.sin(a) * surface);
    euler.set(rng(), rng() * Math.PI, rng());
    quat.setFromEuler(euler);
    mat4.compose(posV, quat, unitScale);
    rock.geometry.applyMatrix4(mat4);
    rockParts.push(rock.geometry);
  }

  // Secondary asymmetric hanging rock fangs breaking up the single-cone bottom silhouette
  const spireCount = spec.tier === 'horizon' ? 1 : spec.tier === 'hero' ? 3 : 2;
  for (let i = 0; i < spireCount; i++) {
    const a = (i / spireCount) * Math.PI * 2 + range(rng, -0.45, 0.45);
    const drop = range(rng, 0.46, 0.68);
    const spireR = spec.radius * range(rng, 0.13, 0.22);
    const spireH = spec.depth * range(rng, 0.34, 0.52);
    const spire = createHangingSpire(spireR, spireH, rng, islandMat);
    const radial = spec.radius * cliffRadiusScale(drop) * range(rng, 0.58, 0.88);
    posV.set(Math.cos(a) * radial, -spec.depth * drop - spireH * 0.25, Math.sin(a) * radial);
    euler.set(range(rng, -0.1, 0.1), rng() * Math.PI * 2, range(rng, -0.1, 0.1));
    quat.setFromEuler(euler);
    mat4.compose(posV, quat, unitScale);
    spire.geometry.applyMatrix4(mat4);
    rockParts.push(spire.geometry);
  }

  // Detached floating satellite rock shards hanging in midair beneath hero & mid islands
  const shardCount = spec.tier === 'horizon' ? 2 : spec.tier === 'hero' ? 6 : 3;
  for (let i = 0; i < shardCount; i++) {
    const a = rng() * Math.PI * 2;
    const isUnderTip = i < 2;
    const dist = isUnderTip
      ? spec.radius * range(rng, 0.12, 0.42)
      : spec.radius * range(rng, 0.45, 0.92);
    const y = isUnderTip
      ? -spec.depth * range(rng, 1.05, 1.38)
      : -spec.depth * range(rng, 0.62, 1.08);
    const shard = createCliffChunk(range(rng, spec.radius * 0.04, spec.radius * 0.088), rng, islandMat);
    posV.set(Math.cos(a) * dist, y, Math.sin(a) * dist);
    euler.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    quat.setFromEuler(euler);
    mat4.compose(posV, quat, unitScale);
    shard.geometry.applyMatrix4(mat4);
    rockParts.push(shard.geometry);
  }

  // Merge the entire island body + cliff slabs + hanging spires + floating shards into 1 frustum-cullable draw call (preserving box UVs for normal/roughness!)
  const mergedIsland = mergeNormalized(rockParts, true, true);
  if (mergedIsland) {
    disposables.geoms.push(mergedIsland);
    islandGroup.add(new THREE.Mesh(mergedIsland, islandMat));
  }

  const propGroup = new THREE.Group();
  propGroup.position.set(spec.x, spec.y, spec.z);

  const treeCount = spec.treeCount ?? 0;
  for (let i = 0; i < treeCount; i++) {
    const treeH = range(rng, spec.radius * 0.36, spec.radius * 0.58);
    const tree = createRoundTree(treeH, rng, trunkMat, canopyMats, spec.tier, isMobile);
    const tPos = placeOnGrass(islandGroup, spec, rng, 0.08, 0.54);
    tree.position.set(tPos.x, tPos.y - treeH * 0.02, tPos.z);
    tree.rotation.y = rng() * Math.PI * 2;
    propGroup.add(tree);

    // Subtle grass tuft nestled around hero & mid tree roots
    if (spec.tier !== 'horizon' && (spec.tier === 'hero' || i % 2 === 0)) {
      const tuft = createGrassTuft(spec.radius * range(rng, 0.09, 0.14), rng, grassMat);
      tuft.position.set(tPos.x + range(rng, -2.5, 2.5), tPos.y - 0.15, tPos.z + range(rng, -2.5, 2.5));
      propGroup.add(tuft);
    }
  }

  if (spec.landmark === 'bare' || spec.tier === 'hero') {
    const bareH = spec.radius * range(rng, 0.6, 0.8);
    const bare = createBareTree(bareH, rng, bareMat, spec.tier);
    const edge = placeOnGrass(islandGroup, spec, rng, 0.42, 0.62);
    bare.position.set(edge.x, edge.y - bareH * 0.02, edge.z);
    bare.rotation.y = rng() * Math.PI;
    propGroup.add(bare);
  }

  const rockCount = spec.rockCount ?? (spec.tier === 'hero' ? 5 : 2);
  const boulderBoost = spec.landmark === 'boulders' ? 3 : 0;
  for (let i = 0; i < rockCount + boulderBoost; i++) {
    const size = range(rng, spec.radius * 0.055, spec.radius * 0.11);
    const rock = createBoulder(size, rng, boulderMat);
    const pos = placeOnGrass(islandGroup, spec, rng, 0.16, 0.66);
    rock.position.set(pos.x, pos.y + size * 0.16, pos.z);
    rock.rotation.set(rng() * 0.35, rng() * Math.PI, rng() * 0.28);
    propGroup.add(rock);
  }

  const meadowTufts = spec.tier === 'hero' ? (isMobile ? 7 : 12) : spec.tier === 'mid' ? 4 : 0;
  for (let i = 0; i < meadowTufts; i++) {
    const tuft = createGrassTuft(spec.radius * range(rng, 0.08, 0.13), rng, grassMat);
    const pos = placeOnGrass(islandGroup, spec, rng, 0.1, 0.72);
    tuft.position.set(pos.x, pos.y - 0.18, pos.z);
    tuft.rotation.y = rng() * Math.PI;
    propGroup.add(tuft);
  }

  let waterfallLipWorld: THREE.Vector3 | undefined;
  if (spec.hasWaterfall) {
    const drop = spec.waterfallDrop ?? spec.depth * 1.7;
    const width = spec.waterfallWidth ?? spec.radius * 0.16;
    const angle = spec.waterfallAngle ?? 0;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const lipR = islandLipRadius(spec.radius, spec.seed, angle) * 1.02;
    const lx = dirX * lipR;
    const lz = dirZ * lipR;
    const yaw = Math.atan2(dirX, dirZ);
    const topY = islandTopHeight(spec.radius, spec.seed, lx, lz) - spec.radius * 0.015;
    const wfGeom = createArchedWaterfallGeometry(width, drop);
    disposables.geoms.push(wfGeom);

    const wfMain = new THREE.Mesh(wfGeom, waterfallMat);
    wfMain.position.set(lx, topY - drop * 0.5, lz);
    wfMain.rotation.y = yaw;
    wfMain.renderOrder = 3;
    islandGroup.add(wfMain);

    const wfInner = new THREE.Mesh(wfGeom, waterfallMat);
    wfInner.position.set(lx + dirX * 0.45, topY - drop * 0.48, lz + dirZ * 0.45);
    wfInner.rotation.y = yaw;
    wfInner.scale.set(0.62, 0.94, 0.86);
    wfInner.renderOrder = 3;
    islandGroup.add(wfInner);

    const lipRockX = lx - dirX * width * 0.85;
    const lipRockZ = lz - dirZ * width * 0.85;
    const lipRock = createBoulder(width * 0.42, rng, boulderMat);
    lipRock.position.set(lipRockX, islandTopHeight(spec.radius, spec.seed, lipRockX, lipRockZ) + width * 0.06, lipRockZ);
    propGroup.add(lipRock);

    // Soft radial mist puffs billowing below the plunge lip (replaces faceted foam balls)
    const mistCount = spec.tier === 'horizon' ? 2 : isMobile ? 3 : 5;
    for (let i = 0; i < mistCount; i++) {
      const sprite = new THREE.Sprite(mistSpriteMat);
      const ms = width * range(rng, 1.35, 2.35);
      sprite.scale.set(ms, ms * range(rng, 0.72, 1.05), 1);
      sprite.position.set(
        lx + dirX * width * range(rng, 0.8, 1.7) + range(rng, -width * 0.5, width * 0.5),
        topY - drop * range(rng, 0.86, 1.04),
        lz + dirZ * width * range(rng, 0.8, 1.7) + range(rng, -width * 0.5, width * 0.5)
      );
      sprite.renderOrder = 4;
      islandGroup.add(sprite);
    }

    waterfallLipWorld = new THREE.Vector3(spec.x + lx, spec.y, spec.z + lz);
  }

  collectBakedGeoms(propGroup, propBuckets);
  return { group: islandGroup, waterfallLipWorld };
}

/**
 * Builds a stylized low-poly floating archipelago around the sky race track.
 */
export function buildWorldEnvironment(options?: { isMobile?: boolean }): WorldBuildResult {
  const isMobile = Boolean(options?.isMobile);
  const S = WORLD_SCALE;
  const group = new THREE.Group();
  group.name = 'LowPolyWorld';
  const rng = createSeededRandom(2026);
  const disposables = { geoms: [] as THREE.BufferGeometry[], mats: [] as THREE.Material[] };
  const trackSamples: TrackFrame[] = sampleTrackArray(320);

  const islandPbr = createIslandDetailPBR();
  const barkPbr = createBroadleafBarkPBR();
  const leafTexOak = createLeafClusterTexture('oak', 9012);
  const leafTexGinkgo = createLeafClusterTexture('ginkgo', 9487);
  const grassTex = createGrassTuftTexture();
  const mistTex = createSoftRadialTexture(false);
  const pollenTex = createSoftRadialTexture(true);

  const islandMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: islandPbr.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: islandPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    flatShading: false,
  });
  const waterfallMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(WATER_DEEP) },
      uBrightColor: { value: new THREE.Color(WATER_BRIGHT) },
      uFoamColor: { value: new THREE.Color(FOAM) },
      uFogColor: { value: new THREE.Color(DAYLIGHT.fogColor) },
      uFogDensity: { value: DAYLIGHT.fogDensity },
    },
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mistSpriteMat = new THREE.SpriteMaterial({
    map: mistTex,
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TRUNK).lerp(new THREE.Color(0xffffff), 0.35),
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    flatShading: false,
  });
  const bareMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(BARE).lerp(new THREE.Color(0xd2cfc7), 0.45),
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    flatShading: false,
  });
  const canopyMats = CANOPY.map(
    (color, idx) =>
      new THREE.MeshStandardMaterial({
        color,
        map: idx % 2 === 0 ? leafTexGinkgo : leafTexOak,
        vertexColors: true,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.72,
        metalness: 0.02,
        flatShading: false,
      })
  );
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    vertexColors: true,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
    flatShading: false,
  });
  const boulderMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: islandPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: islandPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    flatShading: false,
  });
  const cloudMat = new THREE.MeshLambertMaterial({
    color: CLOUD,
    vertexColors: true,
    flatShading: false,
  });
  const propBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  disposables.mats.push(islandMat, waterfallMat, mistSpriteMat, trunkMat, bareMat, ...canopyMats, grassMat, boulderMat, cloudMat);

  const heroSpecs: IslandSpec[] = [
    {
      x: -55 * S,
      y: 78 * S,
      z: -62 * S,
      radius: 42 * S,
      depth: 48 * S,
      seed: 101,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(-62, -55),
      waterfallDrop: 78 * S,
      waterfallWidth: 7.2 * S,
      treeCount: 8,
      rockCount: 5,
      landmark: 'grove',
      tier: 'hero',
    },
    {
      x: 188 * S,
      y: 68 * S,
      z: -18 * S,
      radius: 38 * S,
      depth: 44 * S,
      seed: 202,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(-18, 188),
      waterfallDrop: 74 * S,
      waterfallWidth: 6.6 * S,
      treeCount: 7,
      rockCount: 4,
      landmark: 'bare',
      tier: 'hero',
    },
    {
      x: 165 * S,
      y: 62 * S,
      z: 196 * S,
      radius: 36 * S,
      depth: 42 * S,
      seed: 303,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(196, 165),
      waterfallDrop: 70 * S,
      waterfallWidth: 6.2 * S,
      treeCount: 6,
      rockCount: 6,
      landmark: 'boulders',
      tier: 'hero',
    },
    {
      x: -115 * S,
      y: 96 * S,
      z: -305 * S,
      radius: 44 * S,
      depth: 52 * S,
      seed: 404,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(-305, -115),
      waterfallDrop: 84 * S,
      waterfallWidth: 7.4 * S,
      treeCount: 9,
      rockCount: 5,
      landmark: 'grove',
      tier: 'hero',
    },
    {
      x: -332 * S,
      y: 66 * S,
      z: 68 * S,
      radius: 38 * S,
      depth: 46 * S,
      seed: 505,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(68, -332),
      waterfallDrop: 72 * S,
      waterfallWidth: 6.4 * S,
      treeCount: 7,
      rockCount: 4,
      landmark: 'bare',
      tier: 'hero',
    },
    {
      x: 92 * S,
      y: -52 * S,
      z: 158 * S,
      radius: 34 * S,
      depth: 40 * S,
      seed: 606,
      hasWaterfall: true,
      waterfallAngle: Math.atan2(158, 92),
      waterfallDrop: 58 * S,
      waterfallWidth: 6.0 * S,
      treeCount: 6,
      rockCount: 4,
      landmark: 'boulders',
      tier: 'hero',
    },
  ];

  for (const spec of heroSpecs) {
    group.add(
      buildFloatingIsland(
        spec,
        islandMat,
        waterfallMat,
        mistSpriteMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        grassMat,
        propBuckets,
        disposables,
        isMobile
      ).group
    );
  }

  const midTargetCount = isMobile ? 7 : 10;
  let midPlaced = 0;
  let attempts = 0;
  while (midPlaced < midTargetCount && attempts < 280) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const rad = range(rng, 120 * S, 350 * S);
    const ix = Math.cos(angle) * rad;
    const iz = Math.sin(angle) * rad - 25 * S;
    const iy = range(rng, -48 * S, 86 * S);
    const radius = range(rng, 18, 28) * S;
    const clearance = minClearanceFromTrack(ix, iy, iz, trackSamples);
    if (clearance < radius + 34) continue;
    const tooCloseHero = heroSpecs.some(
      (h) => Math.hypot(h.x - ix, h.z - iz) < h.radius + radius + 28 * S && Math.abs(h.y - iy) < 60 * S
    );
    if (tooCloseHero) continue;

    const wfAngle = Math.atan2(iz, ix) + range(rng, -0.35, 0.35);
    group.add(
      buildFloatingIsland(
        {
          x: ix,
          y: iy,
          z: iz,
          radius,
          depth: range(rng, 22, 34) * S,
          seed: 700 + midPlaced * 37,
          hasWaterfall: midPlaced < 4,
          waterfallAngle: wfAngle,
          waterfallDrop: range(rng, 42, 68) * S,
          waterfallWidth: range(rng, 4.4, 5.8) * S,
          treeCount: Math.round(range(rng, 3, 6)),
          rockCount: 3,
          landmark: midPlaced % 3 === 0 ? 'bare' : undefined,
          tier: 'mid',
        },
        islandMat,
        waterfallMat,
        mistSpriteMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        grassMat,
        propBuckets,
        disposables,
        isMobile
      ).group
    );
    midPlaced++;
  }

  const horizonCount = isMobile ? 7 : 10;
  for (let i = 0; i < horizonCount; i++) {
    const angle = (i / horizonCount) * Math.PI * 2 + range(rng, -0.14, 0.14);
    const dist = range(rng, 480 * S, 760 * S);
    group.add(
      buildFloatingIsland(
        {
          x: Math.cos(angle) * dist,
          y: range(rng, -64 * S, 110 * S),
          z: Math.sin(angle) * dist - 25 * S,
          radius: range(rng, 34, 52) * S,
          depth: range(rng, 36, 54) * S,
          seed: 1500 + i * 53,
          hasWaterfall: i % 3 === 0,
          waterfallAngle: angle + Math.PI,
          waterfallDrop: range(rng, 64, 96) * S,
          waterfallWidth: 5.8 * S,
          treeCount: 4,
          rockCount: 3,
          tier: 'horizon',
        },
        islandMat,
        waterfallMat,
        mistSpriteMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        grassMat,
        propBuckets,
        disposables,
        isMobile
      ).group
    );
  }

  // Emit one merged draw call per shared prop material (bark, ginkgo/oak canopies, grass tufts, boulders)
  for (const [mat, parts] of propBuckets.entries()) {
    const isCanopy = canopyMats.includes(mat as THREE.MeshStandardMaterial);
    const needsColor = mat === boulderMat || mat === islandMat || mat === grassMat || isCanopy;
    const needsUv = mat === boulderMat || mat === islandMat || mat === trunkMat || mat === bareMat || mat === grassMat || isCanopy;
    const merged = mergeNormalized(parts, needsColor, needsUv);
    if (!merged) continue;
    disposables.geoms.push(merged);
    const batchMesh = new THREE.Mesh(merged, mat);
    batchMesh.name = 'WorldPropsBatch';
    group.add(batchMesh);
  }

  const cloudEntries: Array<{ obj: THREE.Object3D; baseX: number; speed: number }> = [];
  const cloudCount = isMobile ? 16 : 24;
  const trackBounds = getTrackMetadata().bounds;
  for (let i = 0; i < cloudCount; i++) {
    const band = i % 3;
    const angle = rng() * Math.PI * 2;
    const dist = band === 0 ? range(rng, 80 * S, 640 * S) : band === 1 ? range(rng, 220 * S, 780 * S) : range(rng, 120 * S, 560 * S);
    const cloud = createCloud(range(rng, band === 2 ? 42 : 26, band === 2 ? 70 : 48) * S, rng, cloudMat, isMobile);
    let cx = Math.cos(angle) * dist;
    let cz = Math.sin(angle) * dist - 20 * S;
    const cy = band === 0 ? range(rng, -150 * S, -96 * S) : band === 1 ? range(rng, 96 * S, 176 * S) : range(rng, -188 * S, -158 * S);
    const dx = cx - trackBounds.center.x;
    const dz = cz - trackBounds.center.z;
    const radial = Math.hypot(dx, dz);
    if (radial < 480 * S) {
      const len = radial || 1;
      cx = trackBounds.center.x + (dx / len) * 520 * S;
      cz = trackBounds.center.z + (dz / len) * 520 * S;
    }
    cloud.position.set(cx, cy, cz);
    cloud.rotation.y = rng() * Math.PI * 2;
    group.add(cloud);
    cloudEntries.push({ obj: cloud, baseX: cx, speed: range(rng, 0.8, 2.2) });
  }

  // Seamless animated billowing fBM cloud sea plane (replaces sharp-edged faceted circle)
  const seaRadius = 1120 * S;
  const seaGeo = new THREE.PlaneGeometry(seaRadius * 2, seaRadius * 2, 1, 1);
  seaGeo.rotateX(-Math.PI / 2);
  disposables.geoms.push(seaGeo);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLitColor: { value: new THREE.Color(0xf8fcff) },
      uShadowColor: { value: new THREE.Color(0x9bc4df) },
      uFogColor: { value: new THREE.Color(DAYLIGHT.fogColor) },
      uFogDensity: { value: DAYLIGHT.fogDensity },
      uMaxRadius: { value: seaRadius },
    },
    vertexShader: CLOUD_SEA_VERT,
    fragmentShader: CLOUD_SEA_FRAG,
    transparent: true,
    depthWrite: false,
  });
  disposables.mats.push(seaMat);
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.set(0, -182 * S, -20 * S);
  seaMesh.name = 'CloudSeaFloor';
  group.add(seaMesh);

  // Delicate soaring white sky birds lazily gliding around the hero floating islands (nose-first +Z)
  const birdMat = new THREE.MeshStandardMaterial({
    color: 0xf7fbff,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const birdBodyGeom = new THREE.ConeGeometry(0.42, 2.4, 6);
  birdBodyGeom.rotateX(Math.PI * 0.5);
  const rWingShape = new THREE.Shape();
  rWingShape.moveTo(0, 0.55);
  rWingShape.quadraticCurveTo(1.8, 0.78, 3.6, -0.35);
  rWingShape.quadraticCurveTo(1.9, -0.55, 0, -0.62);
  rWingShape.closePath();
  const rWingGeom = new THREE.ShapeGeometry(rWingShape, 6);
  rWingGeom.rotateX(Math.PI * 0.5);
  const lWingShape = new THREE.Shape();
  lWingShape.moveTo(0, 0.55);
  lWingShape.quadraticCurveTo(-1.8, 0.78, -3.6, -0.35);
  lWingShape.quadraticCurveTo(-1.9, -0.55, 0, -0.62);
  lWingShape.closePath();
  const lWingGeom = new THREE.ShapeGeometry(lWingShape, 6);
  lWingGeom.rotateX(Math.PI * 0.5);
  disposables.geoms.push(birdBodyGeom, rWingGeom, lWingGeom);
  disposables.mats.push(birdMat);

  interface SkyBird {
    root: THREE.Group;
    leftW: THREE.Mesh;
    rightW: THREE.Mesh;
    centerX: number;
    centerZ: number;
    baseY: number;
    rad: number;
    speed: number;
    phase: number;
    flapFreq: number;
  }
  const birds: SkyBird[] = [];
  const birdCount = isMobile ? 8 : 14;
  for (let i = 0; i < birdCount; i++) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(birdBodyGeom, birdMat));
    const rightW = new THREE.Mesh(rWingGeom, birdMat);
    const leftW = new THREE.Mesh(lWingGeom, birdMat);
    root.add(rightW, leftW);
    const sc = range(rng, 1.35, 2.35);
    root.scale.setScalar(sc);
    const anchor = heroSpecs[i % 3];
    group.add(root);
    birds.push({
      root,
      leftW,
      rightW,
      centerX: anchor.x + range(rng, -40, 40),
      centerZ: anchor.z + range(rng, -40, 40),
      baseY: anchor.y + range(rng, 42, 118) * S,
      rad: range(rng, 58, 138) * S,
      speed: range(rng, 0.14, 0.26) * (i % 2 === 0 ? 1 : -1),
      phase: rng() * Math.PI * 2,
      flapFreq: range(rng, 2.2, 3.4),
    });
  }

  // Soft sunlit floating pollen/mist motes
  const moteCount = isMobile ? 110 : 210;
  const mPos = new Float32Array(moteCount * 3);
  const mRand = createSeededRandom(7731);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = (mRand() - 0.5) * 620 * S;
    mPos[i * 3 + 1] = -40 * S + mRand() * 175 * S;
    mPos[i * 3 + 2] = (mRand() - 0.5) * 620 * S - 20 * S;
  }
  const moteGeom = new THREE.BufferGeometry();
  moteGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  const moteMat = new THREE.PointsMaterial({
    size: 4.8 * S,
    map: pollenTex,
    color: 0xfff8dc,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.geoms.push(moteGeom);
  disposables.mats.push(moteMat);
  const pollenMotes = new THREE.Points(moteGeom, moteMat);
  pollenMotes.name = 'AetherPollenMotes';
  group.add(pollenMotes);

  const update = (time: number) => {
    waterfallMat.uniforms.uTime.value = time;
    seaMat.uniforms.uTime.value = time;
    pollenMotes.rotation.y = time * 0.009;
    pollenMotes.position.y = Math.sin(time * 0.35) * 5;
    for (let i = 0; i < cloudEntries.length; i++) {
      const c = cloudEntries[i];
      c.obj.position.x = c.baseX + Math.sin(time * 0.045 * c.speed + i * 1.7) * 22;
    }
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const ang = b.phase + time * b.speed;
      const x = b.centerX + Math.cos(ang) * b.rad;
      const z = b.centerZ + Math.sin(ang) * b.rad;
      const y = b.baseY + Math.sin(time * 0.55 + b.phase) * 9;
      const vx = -Math.sin(ang) * b.speed;
      const vz = Math.cos(ang) * b.speed;
      b.root.position.set(x, y, z);
      b.root.rotation.set(0, Math.atan2(vx, vz), Math.sign(b.speed) * 0.18);
      // Graceful slow gliding with occasional gentle wingbeats
      const glideCycle = Math.sin(time * 0.35 + b.phase);
      const flapAmp = glideCycle > 0.25 ? 0.36 : 0.06;
      const flap = Math.sin(time * b.flapFreq + b.phase) * flapAmp + 0.08;
      b.rightW.rotation.z = flap;
      b.leftW.rotation.z = -flap;
    }
  };

  const archCamFrame = sampleTrackAt(0.548);
  const archLook = sampleTrackAt(0.612);
  const wfIsland = heroSpecs[1];
  const wfAngle = wfIsland.waterfallAngle ?? 0;
  const wfDirX = Math.cos(wfAngle);
  const wfDirZ = Math.sin(wfAngle);
  const wfLipR = islandLipRadius(wfIsland.radius, wfIsland.seed, wfAngle);
  const wfLipX = wfIsland.x + wfDirX * wfLipR;
  const wfLipZ = wfIsland.z + wfDirZ * wfLipR;
  const anchors: ScenicAnchors = {
    sanctumPos: new THREE.Vector3(-55 * S, 78 * S, -62 * S),
    waterfallCamPos: new THREE.Vector3(
      wfLipX + wfDirX * 92 * S - wfDirZ * 38 * S,
      wfIsland.y + 22 * S,
      wfLipZ + wfDirZ * 92 * S + wfDirX * 38 * S
    ),
    waterfallTarget: new THREE.Vector3(wfIsland.x, wfIsland.y - 8 * S, wfIsland.z),
    overpassCamPos: new THREE.Vector3(148 * S, 52 * S, 54 * S),
    overpassTarget: new THREE.Vector3(22 * S, 20 * S, -18 * S),
    archCamPos: new THREE.Vector3(
      archCamFrame.position.x - archCamFrame.tangent.x * 22 + archCamFrame.normal.x * 9 + archCamFrame.binormal.x * 5,
      archCamFrame.position.y - archCamFrame.tangent.y * 22 + archCamFrame.normal.y * 9 + archCamFrame.binormal.y * 5,
      archCamFrame.position.z - archCamFrame.tangent.z * 22 + archCamFrame.normal.z * 9 + archCamFrame.binormal.z * 5
    ),
    archTarget: new THREE.Vector3(
      archLook.position.x + archLook.normal.x * 5.5,
      archLook.position.y + archLook.normal.y * 5.5,
      archLook.position.z + archLook.normal.z * 5.5
    ),
  };

  update(0);

  return {
    group,
    anchors,
    update,
    dispose: () => {
      islandPbr.dispose();
      barkPbr.dispose();
      leafTexOak.dispose();
      leafTexGinkgo.dispose();
      grassTex.dispose();
      mistTex.dispose();
      pollenTex.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat && !disposables.mats.includes(mat)) mat.dispose();
          }
        }
      });
      disposables.geoms.forEach((g) => g.dispose());
      disposables.mats.forEach((m) => m.dispose());
    },
  };
}
