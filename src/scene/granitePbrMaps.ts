import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

/**
 * Generates a tileable tangent-space normal map canvas from a grayscale height canvas using a Sobel filter.
 */
export function buildNormalMapCanvas(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hctx = heightCanvas.getContext('2d')!;
  const src = hctx.getImageData(0, 0, w, h).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d')!;
  const dst = octx.createImageData(w, h);
  const d = dst.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  octx.putImageData(dst, 0, 0);
  return outCanvas;
}

function makeTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface PBRMapSet {
  map?: THREE.CanvasTexture;
  normalMap?: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
  dispose: () => void;
}

function emptySet(): PBRMapSet {
  return { dispose: () => {} };
}

/**
 * Alpine valley soil/granite/meadow micro-detail normal & roughness maps (tints via vertexColors).
 */
export function createTerrainDetailPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(6109);

  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;
  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rctx = r.getContext('2d')!;

  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(228,228,228)';
  rctx.fillRect(0, 0, size, size);

  // Soft strata ridges
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 14 + rand() * 34;
    const hv = Math.round(100 + rand() * 72);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.28)`;
    hctx.beginPath();
    hctx.ellipse(x, y, rad * 1.4, rad * 0.7, rand() * Math.PI, 0, Math.PI * 2);
    hctx.fill();
  }
  // Fine grit
  for (let i = 0; i < 5400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = rand() < 0.75 ? 2 : 3;
    const hv = rand() < 0.5 ? 'rgba(205,205,205,0.34)' : 'rgba(65,65,65,0.34)';
    hctx.fillStyle = hv;
    hctx.fillRect(x, y, s, s);
    rctx.fillStyle = rand() < 0.5 ? 'rgba(246,246,246,0.28)' : 'rgba(186,186,186,0.28)';
    rctx.fillRect(x, y, s, s);
  }

  const normalMap = makeTex(buildNormalMapCanvas(h, 2.8), false, 26, 26, maxAnisotropy);
  const roughnessMap = makeTex(r, false, 26, 26, maxAnisotropy);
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
 * Stratified, fractured Yosemite granite texture set for boulders, cliff outcrops, and spires.
 */
export function createStratifiedGranitePBR(
  maxAnisotropy = 4,
  repeatX = 2,
  repeatY = 2,
  seed = 4427
): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(seed);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;
  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rctx = r.getContext('2d')!;

  ctx.fillStyle = '#9c9285';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(220,220,220)';
  rctx.fillRect(0, 0, size, size);

  // Periodic seamless horizontal granite strata (integer harmonics wrap cleanly at y = 0 / size)
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y += 2) {
    const wy = (y / size) * twoPi;
    const tone = Math.round(
      148 +
        Math.sin(wy * 3.0) * 14 +
        Math.cos(wy * 7.0 + 0.8) * 9 +
        Math.sin(wy * 13.0 - 0.5) * 6 +
        (rand() - 0.5) * 10
    );
    ctx.fillStyle = `rgba(${tone + 6}, ${tone + 1}, ${tone - 8}, 0.42)`;
    ctx.fillRect(0, y, size, 2);
    const hv = Math.round(
      128 +
        Math.sin(wy * 4.0) * 26 +
        Math.cos(wy * 9.0 + 1.1) * 16 +
        (rand() - 0.5) * 14
    );
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hctx.fillRect(0, y, size, 2);
  }

  // Subtle seamless mineral mottling blobs wrapped across tile edges
  const drawWrappedEllipse = (
    target: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number
  ) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px + rx < 0 || px - rx > size || py + ry < 0 || py - ry > size) continue;
        target.beginPath();
        target.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
        target.fill();
      }
    }
  };
  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 14 + rand() * 30;
    const ry = 6 + rand() * 14;
    const rot = (rand() - 0.5) * 0.45;
    const warm = rand() < 0.5;
    ctx.fillStyle = warm ? 'rgba(202, 186, 162, 0.14)' : 'rgba(66, 60, 54, 0.14)';
    drawWrappedEllipse(ctx, x, y, rx, ry, rot);
    hctx.fillStyle = warm ? 'rgba(168,168,168,0.22)' : 'rgba(92,92,92,0.22)';
    drawWrappedEllipse(hctx, x, y, rx, ry, rot);
    rctx.fillStyle = warm ? 'rgba(238,238,238,0.2)' : 'rgba(188,188,188,0.2)';
    drawWrappedEllipse(rctx, x, y, rx, ry, rot);
  }

  // Toroidally wrapped fractured rock crevices (zero seam clipping across tile boundaries)
  for (let k = 0; k < 20; k++) {
    const pts: Array<[number, number]> = [];
    let x = rand() * size;
    let y = rand() * size;
    pts.push([x, y]);
    for (let s = 0; s < 7; s++) {
      x += (rand() - 0.28) * 34;
      y += (rand() - 0.5) * 18;
      pts.push([x, y]);
    }
    let minX = pts[0][0];
    let maxX = pts[0][0];
    let minY = pts[0][1];
    let maxY = pts[0][1];
    for (let s = 1; s < pts.length; s++) {
      if (pts[s][0] < minX) minX = pts[s][0];
      if (pts[s][0] > maxX) maxX = pts[s][0];
      if (pts[s][1] < minY) minY = pts[s][1];
      if (pts[s][1] > maxY) maxY = pts[s][1];
    }
    const strokeWrapped = (
      target: CanvasRenderingContext2D,
      style: string,
      width: number,
      shiftY = 0
    ) => {
      target.strokeStyle = style;
      target.lineWidth = width;
      target.lineCap = 'round';
      target.lineJoin = 'round';
      const pad = width + 2;
      for (const ox of [-size, 0, size]) {
        if (maxX + ox < -pad || minX + ox > size + pad) continue;
        for (const oy of [-size, 0, size]) {
          if (maxY + oy + shiftY < -pad || minY + oy + shiftY > size + pad) continue;
          target.beginPath();
          target.moveTo(pts[0][0] + ox, pts[0][1] + oy + shiftY);
          for (let s = 1; s < pts.length; s++) {
            target.lineTo(pts[s][0] + ox, pts[s][1] + oy + shiftY);
          }
          target.stroke();
        }
      }
    };
    // Subtle sunlit ridge highlight along upper edge of crack
    strokeWrapped(ctx, 'rgba(232, 220, 200, 0.16)', 2.2, -1.6);
    strokeWrapped(hctx, 'rgba(196, 196, 196, 0.32)', 2.2, -1.6);
    // Deep crevice groove
    strokeWrapped(ctx, 'rgba(38, 32, 27, 0.38)', 1.8);
    strokeWrapped(hctx, 'rgba(30, 30, 30, 0.7)', 2.5);
  }
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(245,235,218,0.09)' : 'rgba(28,24,20,0.13)';
    hctx.fillStyle = rand() < 0.5 ? 'rgba(224,224,224,0.22)' : 'rgba(72,72,72,0.22)';
    rctx.fillStyle = rand() < 0.5 ? 'rgba(242,242,242,0.24)' : 'rgba(176,176,176,0.24)';
    ctx.fillRect(x, y, 2, 2);
    hctx.fillRect(x, y, 2, 2);
    rctx.fillRect(x, y, 2, 2);
  }

  const map = makeTex(c, true, repeatX, repeatY, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 3.6), false, repeatX, repeatY, maxAnisotropy);
  const roughnessMap = makeTex(r, false, repeatX, repeatY, maxAnisotropy);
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
 * Weathered poured-concrete / dressed-stone formwork texture for viaduct piers.
 */
export function createPierConcretePBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(2917);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#90887e';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(142,142,142)';
  hctx.fillRect(0, 0, size, size);

  // Horizontal formwork seams & mineral water streaks
  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = 'rgba(42, 38, 34, 0.34)';
    ctx.fillRect(0, y, size, 2);
    hctx.fillStyle = 'rgb(62,62,62)';
    hctx.fillRect(0, y, size, 3);
  }
  for (let i = 0; i < 42; i++) {
    const sx = rand() * size;
    const sw = 3 + rand() * 9;
    ctx.fillStyle = rand() < 0.6 ? 'rgba(54, 48, 42, 0.14)' : 'rgba(218, 210, 196, 0.08)';
    ctx.fillRect(sx, 0, sw, size);
  }
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(240,234,224,0.06)' : 'rgba(30,28,26,0.09)';
    hctx.fillStyle = rand() < 0.5 ? 'rgba(182,182,182,0.28)' : 'rgba(96,96,96,0.28)';
    ctx.fillRect(x, y, 2, 2);
    hctx.fillRect(x, y, 2, 2);
  }

  const map = makeTex(c, true, 1, 3, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 2.8), false, 1, 3, maxAnisotropy);
  return {
    map,
    normalMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Seamless animated water-ripple normal map for the sunlit alpine valley river.
 */
export function createRiverRippleNormalMap(maxAnisotropy = 4): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;
  const img = hctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 4 + Math.cos(v * 3) * 1.4) * 0.35 +
        Math.sin(v * 8 - u * 2) * 0.25 +
        Math.sin(u * 9 + v * 6) * 0.2 +
        Math.cos(v * 14 + u * 5) * 0.12;
      const val = Math.round(128 + wave * 64);
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  hctx.putImageData(img, 0, 0);
  return makeTex(buildNormalMapCanvas(h, 2.2), false, 2, 1, maxAnisotropy);
}

/**
 * Vertical granite exfoliation striations & glacial streaks for Half Dome monolith.
 */
export function createHalfDomeCliffPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(9013);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#dcd5cc';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);

  // Iconic Yosemite vertical dark water-stain streaks & fracture ribs
  for (let x = 0; x < size; x += 2) {
    const rib = Math.sin(x * 0.16) * 18 + Math.cos(x * 0.41) * 12 + (rand() - 0.5) * 16;
    const stain = rand() < 0.16 ? 26 : 0;
    const col = Math.max(85, Math.min(242, Math.round(212 + rib - stain)));
    ctx.fillStyle = `rgb(${col}, ${col - 4}, ${col - 9})`;
    ctx.fillRect(x, 0, 2, size);
    const hv = Math.max(30, Math.min(230, Math.round(128 + rib * 2.2)));
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, 0, 2, size);
  }
  // Subtle horizontal ledge joints
  for (let y = 0; y < size; y += 36) {
    ctx.fillStyle = 'rgba(72, 68, 66, 0.16)';
    ctx.fillRect(0, y + Math.floor(rand() * 8), size, 2);
    hctx.fillStyle = 'rgba(58, 58, 58, 0.45)';
    hctx.fillRect(0, y + Math.floor(rand() * 8), size, 3);
  }

  const map = makeTex(c, true, 3, 2, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 2.8), false, 3, 2, maxAnisotropy);
  return {
    map,
    normalMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Cedar wood plank grain PBR for the Fire Lookout Tower structure.
 */
export function createCedarWoodPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(5519);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#8b5e3c';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 2) {
    const wave = Math.sin(x * 0.19) * 12 + (rand() - 0.5) * 18;
    ctx.fillStyle = `rgb(${Math.round(138 + wave)}, ${Math.round(94 + wave * 0.72)}, ${Math.round(60 + wave * 0.48)})`;
    ctx.fillRect(x, 0, 2, size);
    const hv = Math.round(128 + wave * 2.2);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, 0, 2, size);
  }
  const map = makeTex(c, true, 1, 2, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 2.6), false, 1, 2, maxAnisotropy);
  return {
    map,
    normalMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Overlapping cedar roof shingle PBR for the Fire Lookout Tower roof.
 */
export function createShingleRoofPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(7123);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#3b291e';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(48,48,48)';
  hctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  for (let row = 0; row < rows; row++) {
    const cols = 8;
    const colW = size / cols;
    const off = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const v = Math.round(62 + (rand() - 0.5) * 24);
      ctx.fillStyle = `rgb(${v + 16}, ${v + 2}, ${v - 8})`;
      ctx.fillRect(col * colW + off + 1, row * rowH + 1, colW - 2, rowH - 2);
      hctx.fillStyle = `rgb(${Math.round(165 + (rand() - 0.5) * 40)},165,165)`;
      hctx.fillRect(col * colW + off + 1, row * rowH + 1, colW - 2, rowH - 2);
    }
  }
  const map = makeTex(c, true, 2, 2, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 3.0), false, 2, 2, maxAnisotropy);
  return {
    map,
    normalMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Tactile leaf-cluster normal map for roadside alpine shrubs (NOT trees).
 */
export function createFoliageClusterNormalMap(maxAnisotropy = 4): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const rand = createSeededRandom(6681);
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;
  hctx.fillStyle = 'rgb(88,88,88)';
  hctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 680; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 4 + rand() * 10;
    const hv = Math.round(135 + rand() * 105);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.beginPath();
    hctx.arc(x, y, rad, 0, Math.PI * 2);
    hctx.fill();
  }
  return makeTex(buildNormalMapCanvas(h, 3.0), false, 2, 2, maxAnisotropy);
}

/**
 * Vertically fissured Sierra cedar / Ponderosa pine bark PBR maps for 3D tree trunks.
 */
export function createPineBarkPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 256;
  const rand = createSeededRandom(3187);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#4f3525';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(64,64,64)';
  hctx.fillRect(0, 0, size, size);

  // Organic vertical Ponderosa / Sierra cedar ridges with tapered ends & sinuous fissures
  const drawOrganicRidge = (
    target: CanvasRenderingContext2D,
    px: number,
    py: number,
    pw: number,
    ph: number,
    curve: number,
    fillStyle: string,
    strokeStyle: string,
    lineWidth: number
  ) => {
    const steps = 6;
    const leftPts: Array<[number, number]> = [];
    const rightPts: Array<[number, number]> = [];
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const y = py + f * ph;
      // Taper cleanly at top & bottom tips so plates interlock organically instead of forming bricks
      const taper = Math.pow(Math.sin(f * Math.PI), 0.55);
      const halfW = pw * 0.5 * (0.28 + 0.72 * taper);
      const wave = Math.sin(f * Math.PI * 1.4 + curve) * 3.8;
      leftPts.push([px + wave - halfW, y]);
      rightPts.push([px + wave + halfW, y]);
    }
    const pad = pw * 0.5 + lineWidth + 6;
    const minX = px - pad;
    const maxX = px + pad;
    const minY = py - lineWidth;
    const maxY = py + ph + lineWidth;
    for (const ox of [-size, 0, size]) {
      if (maxX + ox < 0 || minX + ox > size) continue;
      for (const oy of [-size, 0, size]) {
        if (maxY + oy < 0 || minY + oy > size) continue;
        target.beginPath();
        target.moveTo(leftPts[0][0] + ox, leftPts[0][1] + oy);
        for (let s = 1; s <= steps; s++) {
          target.lineTo(leftPts[s][0] + ox, leftPts[s][1] + oy);
        }
        for (let s = steps; s >= 0; s--) {
          target.lineTo(rightPts[s][0] + ox, rightPts[s][1] + oy);
        }
        target.closePath();
        target.fillStyle = fillStyle;
        target.fill();
        target.strokeStyle = strokeStyle;
        target.lineWidth = lineWidth;
        target.lineJoin = 'round';
        target.stroke();
      }
    }
  };

  for (let i = 0; i < 72; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const pw = 10 + rand() * 18;
    const ph = 42 + rand() * 88;
    const curve = rand() * Math.PI * 2;
    const shade = Math.round(78 + rand() * 48);
    // Warm cinnamon-russet variation characteristic of Yosemite Ponderosa pine bark
    const warm = rand() < 0.35 ? 14 : 0;
    const fillCol = `rgb(${Math.min(180, shade + 24 + warm)}, ${Math.round(shade * 0.72 + warm * 0.4)}, ${Math.round(shade * 0.49)})`;
    const hv = Math.round(142 + rand() * 88);

    drawOrganicRidge(ctx, px, py, pw, ph, curve, fillCol, 'rgba(24, 14, 9, 0.72)', 2.4);
    drawOrganicRidge(hctx, px, py, pw, ph, curve, `rgb(${hv},${hv},${hv})`, 'rgb(26,26,26)', 3.0);
  }

  // Deep sinuous vertical bark cracks cutting seamlessly across the plates
  for (let k = 0; k < 22; k++) {
    const pts: Array<[number, number]> = [];
    let x = rand() * size;
    let y = rand() * size;
    pts.push([x, y]);
    for (let s = 0; s < 8; s++) {
      x += (rand() - 0.5) * 9;
      y += 14 + rand() * 18;
      pts.push([x, y]);
    }
    let cMinX = pts[0][0];
    let cMaxX = pts[0][0];
    let cMinY = pts[0][1];
    let cMaxY = pts[0][1];
    for (let s = 1; s < pts.length; s++) {
      if (pts[s][0] < cMinX) cMinX = pts[s][0];
      if (pts[s][0] > cMaxX) cMaxX = pts[s][0];
      if (pts[s][1] < cMinY) cMinY = pts[s][1];
      if (pts[s][1] > cMaxY) cMaxY = pts[s][1];
    }
    for (const ox of [-size, 0, size]) {
      if (cMaxX + ox < -4 || cMinX + ox > size + 4) continue;
      for (const oy of [-size, 0, size]) {
        if (cMaxY + oy < -4 || cMinY + oy > size + 4) continue;
        ctx.strokeStyle = 'rgba(20, 12, 8, 0.58)';
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0] + ox, pts[s][1] + oy);
        ctx.stroke();

        hctx.strokeStyle = 'rgb(18,18,18)';
        hctx.lineWidth = 2.8;
        hctx.lineCap = 'round';
        hctx.beginPath();
        hctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let s = 1; s < pts.length; s++) hctx.lineTo(pts[s][0] + ox, pts[s][1] + oy);
        hctx.stroke();
      }
    }
  }

  // Fine vertical fibrous grain
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 8;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(164,116,78,0.14)' : 'rgba(24,14,8,0.22)';
    ctx.fillRect(x, y, 1.5, len);
    hctx.fillStyle = rand() < 0.5 ? 'rgba(212,212,212,0.2)' : 'rgba(42,42,42,0.2)';
    hctx.fillRect(x, y, 1.5, len);
  }

  const map = makeTex(c, true, 1, 3, maxAnisotropy);
  const normalMap = makeTex(buildNormalMapCanvas(h, 3.4), false, 1, 3, maxAnisotropy);
  return {
    map,
    normalMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Alpha-cutout 2D pine bough branch-card PBR set (RGBA map + matching needle-cluster normal map).
 * Stem originates at bottom-center (v=0) and fans upward toward outer needle tips (v=1).
 * Transparent pixel RGB values are color-bled to dark pine green to prevent dark mipmap halos.
 */
export function createPineBoughCardPBR(maxAnisotropy = 4): PBRMapSet {
  if (typeof document === 'undefined') return emptySet();
  const size = 512;
  const rand = createSeededRandom(8231);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(76,76,76)';
  hctx.fillRect(0, 0, size, size);

  // Helper to paint a dense, airy radial fan of pine needles at a twig node
  const drawNeedleTuft = (
    tx: number,
    ty: number,
    baseAngle: number,
    needleLen: number,
    spread: number,
    count: number,
    sunBias: number
  ) => {
    for (let i = 0; i < count; i++) {
      const f = count > 1 ? i / (count - 1) - 0.5 : 0;
      const ang = baseAngle + f * spread + (rand() - 0.5) * 0.24;
      const len = needleLen * (0.68 + rand() * 0.44);
      const ex = tx + Math.cos(ang) * len;
      const ey = ty + Math.sin(ang) * len;

      const tipGlow = Math.max(0, Math.min(1, sunBias + (rand() - 0.35) * 0.45));
      const r = Math.round(34 + tipGlow * 54);
      const g = Math.round(62 + tipGlow * 78);
      const b = Math.round(36 + tipGlow * 32);

      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = 3.2 + rand() * 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const hv = Math.round(132 + tipGlow * 108);
      hctx.strokeStyle = `rgb(${hv},${hv},${hv})`;
      hctx.lineWidth = 3.6;
      hctx.lineCap = 'round';
      hctx.beginPath();
      hctx.moveTo(tx, ty);
      hctx.lineTo(ex, ey);
      hctx.stroke();
    }
  };

  // Helper to draw a woody side twig with layered pine-needle tufts along its length
  const drawSideBranch = (
    sx: number,
    sy: number,
    angle: number,
    length: number,
    thickness: number,
    depth: number,
    sunBase: number
  ) => {
    const ex = sx + Math.cos(angle) * length;
    const ey = sy + Math.sin(angle) * length;

    // Slight natural curve
    const mx = (sx + ex) * 0.5 + Math.cos(angle + Math.PI * 0.5) * (rand() - 0.5) * length * 0.14;
    const my = (sy + ey) * 0.5 + Math.sin(angle + Math.PI * 0.5) * (rand() - 0.5) * length * 0.14;

    ctx.strokeStyle = '#503928';
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    const steps = depth === 0 ? 11 : 7;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const omt = 1 - t;
      const bx = omt * omt * sx + 2 * omt * t * mx + t * t * ex;
      const by = omt * omt * sy + 2 * omt * t * my + t * t * ey;
      const sun = Math.min(1, sunBase + t * 0.35);

      // Under-layer darker foliage mass for full volume & reliable mipmap alpha
      drawNeedleTuft(
        bx,
        by,
        angle + (s % 2 === 0 ? 0.58 : -0.58),
        (depth === 0 ? 48 : 34) * (1.05 - t * 0.38),
        1.42,
        depth === 0 ? 12 : 9,
        sun - 0.25
      );

      // Top-layer crisp sunlit needle fans
      drawNeedleTuft(
        bx,
        by,
        angle,
        (depth === 0 ? 44 : 30) * (1.08 - t * 0.32),
        1.65,
        depth === 0 ? 13 : 9,
        sun + 0.12
      );

      // Recursive secondary sub-twigs near lower/middle of main lateral shoots
      if (depth === 0 && s >= 2 && s <= steps - 2 && s % 2 === 0) {
        const subSide = s % 4 === 0 ? 1 : -1;
        drawSideBranch(
          bx,
          by,
          angle + subSide * (0.48 + rand() * 0.22),
          length * (0.42 - t * 0.12),
          thickness * 0.55,
          1,
          sun + 0.08
        );
      }
    }
    // Terminal fan at twig tip
    drawNeedleTuft(ex, ey, angle, depth === 0 ? 38 : 26, 1.45, 11, Math.min(1, sunBase + 0.52));
  };

  // Main woody spine originating at bottom-center (v=0) rising toward tip (v=1)
  const rootX = size * 0.5;
  const rootY = size * 0.96;
  const tipY = size * 0.07;

  // Back-fill main shadowed inner needle bed first
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const cy = rootY - t * (rootY - tipY) * 0.92;
    const cx = rootX + Math.sin(t * Math.PI * 2.1) * 5;
    const wFactor = Math.pow(1 - t, 0.72);
    const sideLen = 62 + wFactor * 155;
    if (i >= 1 && i <= 13) {
      const side = i % 2 === 0 ? 1 : -1;
      const bAngle = -Math.PI * 0.5 + side * (0.72 + (1 - t) * 0.42) + (rand() - 0.5) * 0.1;
      drawSideBranch(cx, cy, bAngle, sideLen * (0.85 + rand() * 0.24), 5.5 + (1 - t) * 4.5, 0, t * 0.45);
      // Mirror smaller opposing shoot for rich bilateral silhouette
      if (i % 3 === 0) {
        const oppAngle = -Math.PI * 0.5 - side * (0.68 + (1 - t) * 0.36);
        drawSideBranch(cx, cy, oppAngle, sideLen * 0.68, 4.5 + (1 - t) * 3.5, 0, t * 0.4);
      }
    }
  }

  // Draw crisp foreground central stem & crowning needles
  ctx.strokeStyle = '#5c412c';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rootX, rootY);
  ctx.quadraticCurveTo(rootX + 4, size * 0.52, rootX, tipY + 12);
  ctx.stroke();
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const cy = rootY - 22 - t * (rootY - tipY - 34);
    drawNeedleTuft(rootX, cy, -Math.PI * 0.5, 36 + (1 - t) * 28, 2.05, 13, 0.25 + t * 0.55);
  }
  drawNeedleTuft(rootX, tipY + 10, -Math.PI * 0.5, 38, 1.5, 14, 0.82);

  // Bleed dark pine RGB into fully-transparent pixels so mipmaps never create black halos
  const img = ctx.getImageData(0, 0, size, size);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 16) {
      px[i] = 44;
      px[i + 1] = 74;
      px[i + 2] = 42;
      px[i + 3] = 0;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  map.needsUpdate = true;

  const normalTex = new THREE.CanvasTexture(buildNormalMapCanvas(h, 2.8));
  normalTex.wrapS = THREE.ClampToEdgeWrapping;
  normalTex.wrapT = THREE.ClampToEdgeWrapping;
  normalTex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  normalTex.needsUpdate = true;

  return {
    map,
    normalMap: normalTex,
    dispose: () => {
      map.dispose();
      normalTex.dispose();
    },
  };
}

/**
 * Full-silhouette 2D pine tree RGBA texture for distant valley crossed-plane impostors.
 * Drawn with dark pine RGB bleed into transparent pixels to prevent mipmap halos.
 */
export function createFarPineSilhouetteTexture(maxAnisotropy = 4): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 384;
  const rand = createSeededRandom(9413);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5;
  // Tall tapering cedar/pine trunk
  ctx.fillStyle = '#533827';
  ctx.beginPath();
  ctx.moveTo(cx - 10, h);
  ctx.lineTo(cx + 10, h);
  ctx.lineTo(cx + 2, 26);
  ctx.lineTo(cx - 2, 26);
  ctx.closePath();
  ctx.fill();

  const drawTuft = (
    tx: number,
    ty: number,
    angle: number,
    len: number,
    spread: number,
    count: number,
    sun: number
  ) => {
    for (let i = 0; i < count; i++) {
      const f = count > 1 ? i / (count - 1) - 0.5 : 0;
      const ang = angle + f * spread + (rand() - 0.5) * 0.24;
      const l = len * (0.68 + rand() * 0.44);
      const tip = Math.max(0, Math.min(1, sun + (rand() - 0.35) * 0.4));
      ctx.strokeStyle = `rgb(${Math.round(32 + tip * 52)},${Math.round(58 + tip * 74)},${Math.round(34 + tip * 30)})`;
      ctx.lineWidth = 3.6 + rand() * 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.cos(ang) * l, ty + Math.sin(ang) * l);
      ctx.stroke();
    }
  };

  // 11 tiered drooping evergreen whorls widest at base, tapering sharply to leader tip
  const tiers = 11;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1); // 0 = bottom, 1 = top
    const ty = h * (0.78 - t * 0.67);
    const halfSpan = (1 - Math.pow(t, 0.85)) * 96 + 18;
    const sunBase = 0.14 + t * 0.64;

    // Dark center backing for silhouette solidity at distance
    drawTuft(cx, ty, Math.PI * 0.5, 22 + (1 - t) * 14, 2.3, 12, sunBase - 0.22);

    // Left & right drooping boughs
    for (const side of [-1, 1]) {
      const segs = 3;
      for (let s = 1; s <= segs; s++) {
        const sf = s / segs;
        const bx = cx + side * halfSpan * sf * (0.86 + rand() * 0.18);
        const by = ty + sf * (18 - t * 12) + (rand() - 0.5) * 6;
        const bAngle = side > 0 ? 0.36 - t * 0.24 : Math.PI - (0.36 - t * 0.24);
        drawTuft(bx, by, bAngle, 26 * (1.05 - sf * 0.25) * (1 - t * 0.35), 1.65, 10, sunBase + sf * 0.18 - 0.08);
      }
    }
    // Sunlit crown upper tuft on each tier
    drawTuft(cx, ty - 6, -Math.PI * 0.5, 24 + (1 - t) * 14, 1.9, 10, sunBase + 0.14);
  }
  // Sharp evergreen spire apex
  drawTuft(cx, 38, -Math.PI * 0.5, 30, 1.15, 12, 0.86);

  // Bleed pine green RGB into transparent background to eliminate dark mipmap fringes
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 16) {
      px[i] = 44;
      px[i + 1] = 74;
      px[i + 2] = 42;
      px[i + 3] = 0;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}


