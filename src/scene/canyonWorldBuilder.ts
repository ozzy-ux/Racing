import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { sampleTrackArray } from './trackMath';
import { buildNormalMapCanvas } from './granitePbrMaps';

export interface CanyonWorldResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const FLOOR_BASE_Y = -114;

/**
 * Deterministic sculpted canyon floor elevation.
 * Keeps the central circuit basin deep & flat-ish for clear sightlines and the helix hollow,
 * then gently rises into windswept foothills and outer canyon rim terraces fading into fog.
 */
function canyonFloorHeightAt(x: number, z: number): number {
  const cx = x - 35;
  const cz = z - 95;
  const r = Math.hypot(cx, cz);

  // Subtle multi-octave dune/wash undulation
  const undul =
    Math.sin(x * 0.0042 + z * 0.0028) * 6.5 +
    Math.cos(x * 0.0091 - z * 0.0074) * 3.8 +
    Math.sin((x + z) * 0.0019) * 9.0;

  // Recessed dry canyon wash meandering south-to-north straight toward the giant horizon planet
  const washCenterX = 115 + Math.sin(z * 0.0032) * 145;
  const washDist = Math.abs(x - washCenterX);
  const washDip = -9.5 * Math.exp(-(washDist * washDist) / (150 * 150));

  // Keep inner racing basin nicely recessed beneath the lowest helix road (y ≈ -70)
  const basinBlend = smoothstep(420, 1450, r);
  const rimLift = basinBlend * basinBlend * 92;

  // Slight extra valley drop straight north so the planet horizon stays wide open
  const northFactor = smoothstep(-250, -1400, z) * Math.exp(-(Math.pow(x - 180, 2) / (950 * 950)));
  const northCut = northFactor * -48;

  // Lower south corridor where the Overview camera sits so terrain never clips/blocks it
  const southFactor = smoothstep(380, 950, z) * Math.exp(-(Math.pow(x - 180, 2) / (680 * 680)));
  const southCut = southFactor * -36;

  return FLOOR_BASE_Y + undul * (0.45 + 0.55 * basinBlend) + washDip + rimLift + northCut + southCut;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface MesaTextures {
  strataMap: THREE.CanvasTexture;
  strataNormal: THREE.CanvasTexture;
  strataRoughness: THREE.CanvasTexture;
  floorMap: THREE.CanvasTexture;
  floorNormal: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  dispose: () => void;
}

function createSoftMoteTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 1, s * 0.5, s * 0.5, s * 0.5);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.68)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMesaTextures(maxAnisotropy = 4): MesaTextures {
  const rand = createSeededRandom(8842);
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // --- 1. Seamless Stratified Red-Rock Sandstone PBR (512x512 albedo/normal + 256x256 roughness) ---
  const w = 512;
  const h = 512;
  const mc = document.createElement('canvas');
  mc.width = w;
  mc.height = h;
  const ctx = mc.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = w;
  hc.height = h;
  const hctx = hc.getContext('2d')!;

  const rs = 256;
  const rc = document.createElement('canvas');
  rc.width = rs;
  rc.height = rs;
  const rctx = rc.getContext('2d')!;

  // Base iron-oxide sandstone & high matte roughness
  ctx.fillStyle = '#9c4333';
  ctx.fillRect(0, 0, w, h);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, w, h);
  rctx.fillStyle = 'rgb(226,226,226)';
  rctx.fillRect(0, 0, rs, rs);

  const strataPalette: Array<[number, number, number]> = [
    [122, 49, 42],  // deep iron-oxide rust
    [166, 72, 48],  // burnt sienna
    [200, 99, 62],  // vibrant terracotta
    [217, 130, 76], // sunlit canyon orange
    [138, 56, 48],  // crimson-plum shadow rock
    [224, 160, 108],// pale sandstone vein
    [182, 84, 56],  // classic desert red-rock
    [104, 44, 52],  // dusky mauve mineral band
    [206, 114, 68], // warm ochre ledge
    [152, 66, 54],  // weathered rust
  ];

  // Periodic wavy sedimentary bedding bands (seamlessly wrap across X and Y!)
  const bandSteps = 26;
  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const baseYs: number[] = [];
  let acc = 0;
  for (let i = 0; i < bandSteps; i++) {
    baseYs.push(acc);
    acc += 12 + rand() * 22;
  }
  const normScale = h / acc;
  for (let i = 0; i < bandSteps; i++) {
    baseYs[i] *= normScale;
  }

  for (let bi = 0; bi < bandSteps; bi++) {
    const y0 = baseYs[bi];
    const y1 = bi === bandSteps - 1 ? h : baseYs[bi + 1];
    const bandH = y1 - y0;
    const [cr, cg, cb] = strataPalette[Math.floor(rand() * strataPalette.length)];
    const hv = Math.round(92 + rand() * 116);
    const rv = Math.round(196 + rand() * 48);
    const pLocal = rand() * Math.PI * 2;
    const amp1 = 2.5 + rand() * 4.5;
    const amp2 = 1.2 + rand() * 2.5;
    const freq1 = 1 + Math.floor(rand() * 2); // integer harmonics guarantee seamless horizontal tiling
    const freq2 = 3 + Math.floor(rand() * 3);

    const drawBandShape = (targetCtx: CanvasRenderingContext2D, sx: number, sy: number, yShift: number) => {
      targetCtx.beginPath();
      const segs = 32;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const x = u * w * sx;
        const wave =
          Math.sin(u * Math.PI * 2 * freq1 + pLocal + phaseA) * amp1 +
          Math.sin(u * Math.PI * 2 * freq2 + phaseB) * amp2;
        const py = (y0 + yShift + wave) * sy;
        if (s === 0) targetCtx.moveTo(x, py);
        else targetCtx.lineTo(x, py);
      }
      for (let s = segs; s >= 0; s--) {
        const u = s / segs;
        const x = u * w * sx;
        const wave =
          Math.sin(u * Math.PI * 2 * freq1 + pLocal + phaseA) * amp1 +
          Math.sin(u * Math.PI * 2 * freq2 + phaseB) * amp2;
        const py = (y0 + bandH + 2.5 + yShift + wave) * sy;
        targetCtx.lineTo(x, py);
      }
      targetCtx.closePath();
      targetCtx.fill();
    };

    const yShifts = [0];
    if (y0 < 18) yShifts.push(h);
    if (y0 + bandH > h - 18) yShifts.push(-h);

    for (const ys of yShifts) {
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      drawBandShape(ctx, 1, 1, ys);

      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      drawBandShape(hctx, 1, 1, ys);

      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      drawBandShape(rctx, rs / w, rs / h, ys);

      // Soft bedding crevice shadow & mineral highlight along each seam
      const drawCrevice = (targetCtx: CanvasRenderingContext2D, sx: number, sy: number, lw: number) => {
        targetCtx.beginPath();
        const segs = 32;
        for (let s = 0; s <= segs; s++) {
          const u = s / segs;
          const x = u * w * sx;
          const wave =
            Math.sin(u * Math.PI * 2 * freq1 + pLocal + phaseA) * amp1 +
            Math.sin(u * Math.PI * 2 * freq2 + phaseB) * amp2;
          const py = (y0 + ys + wave) * sy;
          if (s === 0) targetCtx.moveTo(x, py);
          else targetCtx.lineTo(x, py);
        }
        targetCtx.lineWidth = lw;
        targetCtx.stroke();
      };

      ctx.strokeStyle = `rgba(42, 16, 26, ${(0.28 + rand() * 0.3).toFixed(2)})`;
      drawCrevice(ctx, 1, 1, 1.8 + rand() * 2.4);
      ctx.strokeStyle = `rgba(255, 214, 172, ${(0.09 + rand() * 0.14).toFixed(2)})`;
      ctx.save();
      ctx.translate(0, 2.2);
      drawCrevice(ctx, 1, 1, 1.4);
      ctx.restore();

      hctx.strokeStyle = 'rgb(34,34,34)';
      drawCrevice(hctx, 1, 1, 2.6);
    }
  }

  // Wrapped mineral mottling & desert patina ellipses (bounding-box culled)
  for (let i = 0; i < 65; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const rx = 22 + rand() * 68;
    const ry = 8 + rand() * 24;
    const warm = rand() > 0.45;
    const fill = warm
      ? `rgba(232, 152, 98, ${(0.05 + rand() * 0.08).toFixed(2)})`
      : `rgba(56, 22, 34, ${(0.06 + rand() * 0.1).toFixed(2)})`;
    const hFill = warm ? 'rgba(175,175,175,0.12)' : 'rgba(84,84,84,0.12)';
    const pad = Math.max(rx, ry);
    for (let ox = -1; ox <= 1; ox++) {
      const tx = cx + ox * w;
      if (tx + pad < 0 || tx - pad > w) continue;
      for (let oy = -1; oy <= 1; oy++) {
        const ty = cy + oy * h;
        if (ty + pad < 0 || ty - pad > h) continue;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        hctx.fillStyle = hFill;
        hctx.beginPath();
        hctx.ellipse(tx, ty, rx, ry, 0, 0, Math.PI * 2);
        hctx.fill();
      }
    }
  }

  // Toroidally wrapped vertical erosion fissures & desert varnish streaks
  for (let i = 0; i < 95; i++) {
    const startX = rand() * w;
    const startY = rand() * h;
    const segs = 6 + Math.floor(rand() * 5);
    const pts: Array<[number, number]> = [[startX, startY]];
    let px = startX;
    let py = startY;
    let minX = px;
    let maxX = px;
    let minY = py;
    let maxY = py;
    for (let s = 0; s < segs; s++) {
      px += (rand() - 0.5) * 9;
      py += 10 + rand() * 20;
      pts.push([px, py]);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const dark = rand() > 0.28;
    const lw = 0.8 + rand() * 1.9;
    const cStyle = dark
      ? `rgba(42, 18, 28, ${(0.18 + rand() * 0.22).toFixed(2)})`
      : `rgba(248, 204, 158, ${(0.08 + rand() * 0.09).toFixed(2)})`;
    const hStyle = dark ? 'rgba(32,32,32,0.46)' : 'rgba(195,195,195,0.22)';

    for (let ox = -1; ox <= 1; ox++) {
      if (maxX + ox * w < -4 || minX + ox * w > w + 4) continue;
      for (let oy = -1; oy <= 1; oy++) {
        if (maxY + oy * h < -4 || minY + oy * h > h + 4) continue;
        ctx.beginPath();
        hctx.beginPath();
        for (let k = 0; k < pts.length; k++) {
          const xk = pts[k][0] + ox * w;
          const yk = pts[k][1] + oy * h;
          if (k === 0) {
            ctx.moveTo(xk, yk);
            hctx.moveTo(xk, yk);
          } else {
            ctx.lineTo(xk, yk);
            hctx.lineTo(xk, yk);
          }
        }
        ctx.strokeStyle = cStyle;
        ctx.lineWidth = lw;
        ctx.stroke();
        hctx.strokeStyle = hStyle;
        hctx.lineWidth = lw * 1.3;
        hctx.stroke();
      }
    }
  }

  // Fine sandstone micro-grain across height/albedo
  for (let i = 0; i < 6500; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    const sz = rand() < 0.78 ? 1.5 : 2.5;
    const light = rand() > 0.48;
    ctx.fillStyle = light ? 'rgba(255,220,185,0.06)' : 'rgba(42,18,28,0.09)';
    ctx.fillRect(gx, gy, sz, sz);
    hctx.fillStyle = light ? 'rgba(195,195,195,0.18)' : 'rgba(65,65,65,0.18)';
    hctx.fillRect(gx, gy, sz, sz);
  }

  const strataNormalCanvas = buildNormalMapCanvas(hc, 2.2);

  const strataMap = new THREE.CanvasTexture(mc);
  strataMap.colorSpace = THREE.SRGBColorSpace;
  strataMap.wrapS = THREE.RepeatWrapping;
  strataMap.wrapT = THREE.RepeatWrapping;
  strataMap.anisotropy = aniso;

  const strataNormal = new THREE.CanvasTexture(strataNormalCanvas);
  strataNormal.wrapS = THREE.RepeatWrapping;
  strataNormal.wrapT = THREE.RepeatWrapping;
  strataNormal.anisotropy = Math.min(4, aniso);

  const strataRoughness = new THREE.CanvasTexture(rc);
  strataRoughness.wrapS = THREE.RepeatWrapping;
  strataRoughness.wrapT = THREE.RepeatWrapping;
  strataRoughness.anisotropy = 2;

  // --- 2. Seamless Wind-Rippled Canyon Floor Sand & Silt PBR (512 albedo + 256 normal/roughness) ---
  const fs = 512;
  const fc = document.createElement('canvas');
  fc.width = fs;
  fc.height = fs;
  const fctx = fc.getContext('2d')!;

  const fhs = 256;
  const fhc = document.createElement('canvas');
  fhc.width = fhs;
  fhc.height = fhs;
  const fhctx = fhc.getContext('2d')!;

  const frc = document.createElement('canvas');
  frc.width = fhs;
  frc.height = fhs;
  const frctx = frc.getContext('2d')!;

  fctx.fillStyle = '#d8cfd6';
  fctx.fillRect(0, 0, fs, fs);
  fhctx.fillStyle = 'rgb(128,128,128)';
  fhctx.fillRect(0, 0, fhs, fhs);
  frctx.fillStyle = 'rgb(232,232,232)';
  frctx.fillRect(0, 0, fhs, fhs);

  // Periodic wind-blown dune ripples (seamless in X and Y!)
  const rippleCount = 24;
  for (let i = 0; i < rippleCount; i++) {
    const baseY = (i / rippleCount) * fs;
    const p1 = rand() * Math.PI * 2;
    const amp = 4 + rand() * 5;
    const freq = 2 + (i % 2);
    const drawRipple = (targetCtx: CanvasRenderingContext2D, scale: number, lw: number, style: string) => {
      targetCtx.beginPath();
      for (let s = 0; s <= 32; s++) {
        const u = s / 32;
        const x = u * fs * scale;
        const y = (baseY + Math.sin(u * Math.PI * 2 * freq + p1) * amp) * scale;
        if (s === 0) targetCtx.moveTo(x, y);
        else targetCtx.lineTo(x, y);
      }
      targetCtx.strokeStyle = style;
      targetCtx.lineWidth = lw;
      targetCtx.stroke();
    };
    drawRipple(fctx, 1, 5.5, 'rgba(255,244,234,0.09)');
    drawRipple(fhctx, fhs / fs, 3.2, 'rgba(182,182,182,0.42)');
    drawRipple(frctx, fhs / fs, 3.0, 'rgba(202,202,202,0.35)');
  }

  // Scattered gravel pebbles & dust grain
  for (let i = 0; i < 4800; i++) {
    const x = rand() * fs;
    const y = rand() * fs;
    const sz = rand() < 0.85 ? 1.5 : 2.8;
    const light = rand() > 0.5;
    fctx.fillStyle = light ? 'rgba(255,242,226,0.09)' : 'rgba(64,42,68,0.12)';
    fctx.fillRect(x, y, sz, sz);
    fhctx.fillStyle = light ? 'rgba(188,188,188,0.28)' : 'rgba(72,72,72,0.28)';
    fhctx.fillRect(x * (fhs / fs), y * (fhs / fs), sz * 0.55, sz * 0.55);
  }

  const floorNormalCanvas = buildNormalMapCanvas(fhc, 1.85);

  const floorMap = new THREE.CanvasTexture(fc);
  floorMap.colorSpace = THREE.SRGBColorSpace;
  floorMap.wrapS = THREE.RepeatWrapping;
  floorMap.wrapT = THREE.RepeatWrapping;
  floorMap.repeat.set(14, 14);
  floorMap.anisotropy = aniso;

  const floorNormal = new THREE.CanvasTexture(floorNormalCanvas);
  floorNormal.wrapS = THREE.RepeatWrapping;
  floorNormal.wrapT = THREE.RepeatWrapping;
  floorNormal.repeat.set(14, 14);
  floorNormal.anisotropy = Math.min(4, aniso);

  const floorRoughness = new THREE.CanvasTexture(frc);
  floorRoughness.wrapS = THREE.RepeatWrapping;
  floorRoughness.wrapT = THREE.RepeatWrapping;
  floorRoughness.repeat.set(14, 14);
  floorRoughness.anisotropy = 2;

  return {
    strataMap,
    strataNormal,
    strataRoughness,
    floorMap,
    floorNormal,
    floorRoughness,
    dispose: () => {
      strataMap.dispose();
      strataNormal.dispose();
      strataRoughness.dispose();
      floorMap.dispose();
      floorNormal.dispose();
      floorRoughness.dispose();
    },
  };
}

/**
 * Generates a sculpted, stratified red-rock mesa anchored at bottom-center (y = 0).
 * Uses smooth curved vertical erosion flutes with duplicated ring vertices at ledge lips
 * so horizontal bedding shelves stay razor-sharp while cylindrical sides shade smoothly!
 */
function buildStratifiedMesaGeometry(
  seed: number,
  baseRadius: number,
  height: number,
  sides: number,
  aspectX = 1.0,
  aspectZ = 1.0,
  tierCount = 3
): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);

  // Smooth periodic harmonic radial profile for natural canyon buttresses & erosion alcoves
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const flutePhase = rand() * Math.PI * 2;

  const radialShapeAt = (angle: number, yf: number): number => {
    const macro =
      1.0 +
      Math.sin(angle * 2.0 + p1) * 0.14 +
      Math.cos(angle * 3.0 + p2) * 0.1 +
      Math.sin(angle * 5.0 + p3) * 0.055;
    // Vertical erosion ribs stronger on sheer cliff walls than flat talus apron
    const cliffWeight = smoothstep(0.12, 0.35, yf) * (1 - smoothstep(0.92, 1.0, yf) * 0.45);
    const flute = Math.pow(Math.abs(Math.sin(angle * 7.0 + flutePhase + yf * 0.85)), 0.7) * 0.07 - 0.035;
    return Math.max(0.58, macro + flute * cliffWeight);
  };

  // Build stacked [yFrac, radiusFrac] profile from wide sloped talus apron to sheer cliffs and flat cap
  const profile: Array<[number, number]> = [[0, 1.24]];
  profile.push([0.14 + rand() * 0.04, 0.96 + rand() * 0.04]);

  let curY = 0.18;
  let curR = 0.92;
  const stepH = (0.98 - curY) / Math.max(1, tierCount);
  for (let t = 0; t < tierCount; t++) {
    const wallTop = Math.min(0.98, curY + stepH * (0.76 + rand() * 0.1));
    profile.push([wallTop, curR * (0.92 + rand() * 0.05)]);
    if (t < tierCount - 1) {
      curR *= 0.72 + rand() * 0.11;
      profile.push([Math.min(0.99, wallTop + stepH * 0.16), curR]);
      curY = wallTop + stepH * 0.16;
    } else {
      curR *= 0.88;
      profile.push([1.0, curR]);
      curY = 1.0;
    }
  }

  const pos: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];

  const colTalus = new THREE.Color(0x885c75); // cool dusty shadow grounding near canyon floor
  const colCliff = new THREE.Color(0xffd0b2); // warm sandstone base tint multiplied by strata albedo
  const colCap = new THREE.Color(0xf6d4b2);   // sunlit sandstone plateau cap
  const _c = new THREE.Color();

  const colorAtY = (yf: number) => {
    if (yf < 0.2) _c.copy(colTalus).lerp(colCliff, yf / 0.2);
    else if (yf > 0.94) _c.copy(colCliff).lerp(colCap, (yf - 0.94) / 0.06);
    else _c.copy(colCliff);
  };

  // Emit each profile band as an independent smooth-ring pair so horizontal ledge creases stay crisp
  let vBase = 0;
  for (let r = 0; r < profile.length - 1; r++) {
    const [yf0, rf0] = profile[r];
    const [yf1, rf1] = profile[r + 1];

    for (let row = 0; row <= 1; row++) {
      const yf = row === 0 ? yf0 : yf1;
      const rf = row === 0 ? rf0 : rf1;
      const y = yf * height;
      const rad = rf * baseRadius;
      colorAtY(yf);

      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const shaped = radialShapeAt(a, yf);
        const px = Math.cos(a) * rad * shaped * aspectX;
        const pz = Math.sin(a) * rad * shaped * aspectZ;
        pos.push(px, y, pz);
        uv.push((s / sides) * 2.4, y / 115);
        colors.push(_c.r, _c.g, _c.b);
      }
    }

    const stride = sides + 1;
    for (let s = 0; s < sides; s++) {
      const a = vBase + s;
      const b = a + 1;
      const c = vBase + stride + s;
      const d = c + 1;
      // Outward CCW winding
      idx.push(a, c, b);
      idx.push(b, c, d);
    }
    vBase += stride * 2;
  }

  // Flat weathered plateau top cap (separate vertex loop so rim stays sharp)
  const [topYf, topRf] = profile[profile.length - 1];
  const topY = topYf * height;
  const topRad = topRf * baseRadius;
  colorAtY(1.0);
  const topCenterIdx = pos.length / 3;
  pos.push(0, topY + (rand() - 0.3) * 3.8, 0);
  uv.push(0.5, 0.5);
  colors.push(_c.r, _c.g, _c.b);

  const ringStart = pos.length / 3;
  for (let s = 0; s <= sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    const shaped = radialShapeAt(a, topYf);
    const px = Math.cos(a) * topRad * shaped * aspectX;
    const pz = Math.sin(a) * topRad * shaped * aspectZ;
    pos.push(px, topY, pz);
    uv.push(0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45);
    colors.push(_c.r, _c.g, _c.b);
  }
  for (let s = 0; s < sides; s++) {
    idx.push(topCenterIdx, ringStart + s + 1, ringStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a seamless 360° distant red-rock canyon rim ridge ring facing INWARD toward the valley center,
 * dipping wide open behind the giant horizon planet corridor so the vista stays dramatic.
 */
function buildHorizonRimRidge(isMobile: boolean): THREE.BufferGeometry {
  const segs = isMobile ? 128 : 176;
  const rows = 7;
  const radius = 2320;
  const baseY = -165;
  const minH = 210;
  const maxH = 540;

  const vertsPerRing = segs + 1;
  const positions = new Float32Array(vertsPerRing * (rows + 1) * 3);
  const uvs = new Float32Array(vertsPerRing * (rows + 1) * 2);
  const colors = new Float32Array(vertsPerRing * (rows + 1) * 3);
  const indices: number[] = [];

  const cBase = new THREE.Color(0x3a2d62); // dissolves into canyon floor fog
  const cMid = new THREE.Color(0x6e4362);  // dusty mauve canyon wall
  const cPeak = new THREE.Color(0x9b5a68); // faint rose-terracotta crest
  const workCol = new THREE.Color();

  const ridgeH = (theta: number): number => {
    const s1 = 1 - Math.abs(Math.sin(theta * 3.0 + 0.5));
    const s2 = 1 - Math.abs(Math.sin(theta * 7.0 - 1.1));
    const s3 = 1 - Math.abs(Math.cos(theta * 13.0 + 2.2));
    const s4 = 0.5 + 0.5 * Math.sin(theta * 5.0 - 0.7);
    const shaped =
      Math.pow(s1, 1.4) * 0.35 +
      Math.pow(s2, 1.7) * 0.28 +
      Math.pow(s3, 1.9) * 0.17 +
      s4 * 0.2;

    // Wide open canyon mouth toward North-Northeast giant planet (480, -300)
    const mx = Math.cos(theta) * radius;
    const mz = Math.sin(theta) * radius;
    const planetAng = Math.abs(Math.atan2(mx - 480, -(mz + 300)));
    const isNorth = mz < -200 ? 1 : 0;
    const mouthDip = isNorth * Math.exp(-planetAng * planetAng * 8.5) * 0.76;

    // Keep immediate overview camera corridor south open too
    const camDip = mz > 500 && mx > -180 && mx < 560 ? 0.55 : 0;

    return minH + (maxH - minH) * shaped * (1 - Math.max(mouthDip, camDip));
  };

  for (let r = 0; r <= rows; r++) {
    const vFrac = r / rows;
    for (let s = 0; s <= segs; s++) {
      const uFrac = s / segs;
      const theta = uFrac * Math.PI * 2;
      const totalH = ridgeH(theta);
      // Slight inward terrace slope from base to flat mesa-like rim crest
      const radNoise =
        Math.sin(theta * 6.0 + 0.9) * 140 +
        Math.cos(theta * 11.0 - 0.4) * 85;
      const slopePull = (1 - vFrac) * 180;
      const rad = radius + radNoise - slopePull;
      const y = baseY + totalH * Math.pow(vFrac, 0.88);
      const px = Math.cos(theta) * rad;
      const pz = Math.sin(theta) * rad;

      const idx = r * vertsPerRing + s;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = pz;
      uvs[idx * 2] = uFrac * 24;
      uvs[idx * 2 + 1] = vFrac * 2.4;

      if (vFrac < 0.55) {
        workCol.copy(cBase).lerp(cMid, vFrac / 0.55);
      } else {
        workCol.copy(cMid).lerp(cPeak, (vFrac - 0.55) / 0.45);
      }
      colors[idx * 3] = workCol.r;
      colors[idx * 3 + 1] = workCol.g;
      colors[idx * 3 + 2] = workCol.b;
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * vertsPerRing + s;
      const b = a + 1;
      const c = a + vertsPerRing;
      const d = c + 1;
      // Verified INWARD-facing winding toward (0,0,0):
      // (b - a) x (c - a) = (-sin t, 0, cos t) x (0, 1, 0) = (-cos t, 0, -sin t) = inward!
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildBoulderGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(1, detail);
  const pos = geom.getAttribute('position');
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.copy(v).normalize();
    const swell =
      Math.sin(n.x * 3.2 + n.z * 2.6 + seed) * 0.16 +
      Math.cos(n.y * 4.5 - n.x * 3.7 + seed * 0.6) * 0.11;
    // Stratified horizontal bedding step characteristic of desert sandstone boulders
    const strataStep = Math.sin(n.y * 7.5 + seed * 1.1) * 0.045;
    const scale = 0.88 + swell + strataStep;
    v.copy(n).multiplyScalar(scale);
    v.y *= 0.62;
    // Slightly flatten bottom so boulders embed firmly
    if (v.y < -0.35) v.y = -0.35 + (v.y + 0.35) * 0.3;
    pos.setXYZ(i, v.x, v.y + 0.28, v.z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a sleek composite sci-fi Canyon Relay Skiff oriented nose-first along +Z (matches Object3D.lookAt).
 */
function buildRelaySkiff(
  silverMat: THREE.Material,
  slateMat: THREE.Material,
  canopyMat: THREE.Material,
  cyanGlowMat: THREE.Material,
  trailMat: THREE.Material,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const skiff = new THREE.Group();

  // 1. Sleek sculpted delta fuselage core
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(0, 7.6);     // sharp nose (+Y maps to +Z after rotateX)
  bodyShape.lineTo(1.75, 2.2);
  bodyShape.lineTo(2.35, -3.4);
  bodyShape.lineTo(1.65, -6.2);
  bodyShape.lineTo(-1.65, -6.2);
  bodyShape.lineTo(-2.35, -3.4);
  bodyShape.lineTo(-1.75, 2.2);
  bodyShape.closePath();
  const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.35,
    bevelEnabled: true,
    bevelThickness: 0.42,
    bevelSize: 0.28,
    bevelSegments: 2,
  });
  bodyGeom.center();
  bodyGeom.rotateX(Math.PI * 0.5); // Nose points toward +Z
  geometries.push(bodyGeom);
  skiff.add(new THREE.Mesh(bodyGeom, silverMat));

  // 2. Swept forward-delta main wings (separate positive-winding geometries so neither wing back-face culls)
  const rightWingShape = new THREE.Shape();
  rightWingShape.moveTo(1.4, 1.4);
  rightWingShape.lineTo(8.8, -3.4);
  rightWingShape.lineTo(8.2, -5.2);
  rightWingShape.lineTo(1.8, -4.6);
  rightWingShape.closePath();
  const rightWingGeom = new THREE.ExtrudeGeometry(rightWingShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  rightWingGeom.rotateX(Math.PI * 0.5);

  const leftWingShape = new THREE.Shape();
  leftWingShape.moveTo(-1.4, 1.4);
  leftWingShape.lineTo(-1.8, -4.6);
  leftWingShape.lineTo(-8.2, -5.2);
  leftWingShape.lineTo(-8.8, -3.4);
  leftWingShape.closePath();
  const leftWingGeom = new THREE.ExtrudeGeometry(leftWingShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  leftWingGeom.rotateX(Math.PI * 0.5);
  geometries.push(rightWingGeom, leftWingGeom);

  const rightWing = new THREE.Mesh(rightWingGeom, slateMat);
  rightWing.position.set(0, -0.1, 0);
  skiff.add(rightWing);

  const leftWing = new THREE.Mesh(leftWingGeom, slateMat);
  leftWing.position.set(0, -0.1, 0);
  skiff.add(leftWing);

  // 3. Glossy dark tinted cockpit canopy (strong roughness contrast vs hull)
  const canopyGeom = new THREE.SphereGeometry(1.15, 14, 10);
  canopyGeom.scale(0.9, 0.55, 2.35);
  geometries.push(canopyGeom);
  const canopy = new THREE.Mesh(canopyGeom, canopyMat);
  canopy.position.set(0, 0.92, 1.45);
  skiff.add(canopy);

  // 4. Canted twin vertical stabilizer fins + under-wing thruster nacelles
  const finGeom = new THREE.BoxGeometry(0.28, 2.1, 2.6);
  const podGeom = new THREE.CylinderGeometry(0.52, 0.64, 3.8, 10);
  podGeom.rotateX(Math.PI * 0.5);
  const coreGeom = new THREE.SphereGeometry(0.46, 10, 8);
  const trailGeom = new THREE.PlaneGeometry(0.75, 13.5);
  trailGeom.rotateX(-Math.PI * 0.5);
  trailGeom.translate(0, 0, -6.75);
  geometries.push(finGeom, podGeom, coreGeom, trailGeom);

  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(finGeom, silverMat);
    fin.position.set(side * 2.1, 1.25, -4.3);
    fin.rotation.z = -side * 0.36;
    skiff.add(fin);

    const pod = new THREE.Mesh(podGeom, slateMat);
    pod.position.set(side * 2.9, -0.35, -3.7);
    skiff.add(pod);

    const core = new THREE.Mesh(coreGeom, cyanGlowMat);
    core.position.set(side * 2.9, -0.35, -5.65);
    skiff.add(core);

    const trail = new THREE.Mesh(trailGeom, trailMat);
    trail.position.set(side * 2.9, -0.35, -5.85);
    skiff.add(trail);
  }

  return skiff;
}

/**
 * Builds a grounded composite Sci-Fi Relay Beacon Tower for flanking hero mesas.
 */
function buildRelayBeacon(
  darkBaseMat: THREE.Material,
  slateSteelMat: THREE.Material,
  silverArmorMat: THREE.Material,
  glowMat: THREE.Material,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const beacon = new THREE.Group();

  // Wide octagonal foundation pad embedded slightly beneath plateau top
  const padGeom = new THREE.CylinderGeometry(11.5, 14.5, 8, 8);
  const plinthGeom = new THREE.CylinderGeometry(6.8, 9.2, 6, 8);
  const mastGeom = new THREE.CylinderGeometry(1.15, 2.9, 54, 10);
  const collarGeom = new THREE.CylinderGeometry(3.8, 4.2, 2.6, 8);
  const vaneGeom = new THREE.BoxGeometry(18, 0.55, 3.6);
  const dishGeom = new THREE.ConeGeometry(4.2, 2.4, 12);
  dishGeom.rotateX(Math.PI * 0.5);
  const orbGeom = new THREE.SphereGeometry(3.1, 14, 10);
  const ringGeom = new THREE.TorusGeometry(4.4, 0.36, 8, 20);
  ringGeom.rotateX(Math.PI * 0.5);
  geometries.push(padGeom, plinthGeom, mastGeom, collarGeom, vaneGeom, dishGeom, orbGeom, ringGeom);

  const pad = new THREE.Mesh(padGeom, darkBaseMat);
  pad.position.y = 2;
  beacon.add(pad);

  const plinth = new THREE.Mesh(plinthGeom, slateSteelMat);
  plinth.position.y = 8;
  beacon.add(plinth);

  const mast = new THREE.Mesh(mastGeom, silverArmorMat);
  mast.position.y = 34;
  beacon.add(mast);

  const collarLow = new THREE.Mesh(collarGeom, slateSteelMat);
  collarLow.position.y = 26;
  beacon.add(collarLow);

  const collarHigh = new THREE.Mesh(collarGeom, darkBaseMat);
  collarHigh.scale.set(0.76, 0.85, 0.76);
  collarHigh.position.y = 48;
  beacon.add(collarHigh);

  const vaneA = new THREE.Mesh(vaneGeom, slateSteelMat);
  vaneA.position.y = 42;
  beacon.add(vaneA);

  const vaneB = new THREE.Mesh(vaneGeom, slateSteelMat);
  vaneB.position.y = 42;
  vaneB.rotation.y = Math.PI * 0.5;
  vaneB.scale.set(0.72, 1, 0.85);
  beacon.add(vaneB);

  const dish = new THREE.Mesh(dishGeom, silverArmorMat);
  dish.position.set(0, 32, 3.6);
  beacon.add(dish);

  const glowRing = new THREE.Mesh(ringGeom, glowMat);
  glowRing.position.y = 60.5;
  beacon.add(glowRing);

  const orb = new THREE.Mesh(orbGeom, glowMat);
  orb.position.y = 62.5;
  beacon.add(orb);

  return beacon;
}

interface MesaPlacement {
  x: number;
  z: number;
  radius: number;
  height: number;
  sides: number;
  aspectX?: number;
  aspectZ?: number;
  tiers?: number;
  rotY: number;
  seed: number;
  tintHex?: number;
}

/**
 * Builds the Space Canyon world environment:
 * - Sculpted canyon floor with seamless wind-rippled sandstone normal/roughness PBR
 * - Smooth-fluted stratified red-rock mesas with crisp horizontal bedding ledges
 * - 360° distant canyon rim ridge ring framing the open northern planet corridor
 * - Weathered sandstone boulders sharing the strata PBR maps
 * - Composite sci-fi mesa relay beacons & swept-wing orbiting canyon skiffs
 * - Soft radial floating desert dust motes (scaled cleanly for mobile)
 */
export function buildCanyonWorld(maxAnisotropy = 4, isMobile = false): CanyonWorldResult {
  const group = new THREE.Group();
  group.name = 'SpaceCanyonWorld';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const tex = createMesaTextures(maxAnisotropy);
  const moteTex = createSoftMoteTexture();

  // Sample track centerline once so NO mesa/spire/boulder ever touches or crowds the road!
  const trackFrames = sampleTrackArray(240);
  const minTrackClearance = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < trackFrames.length; i++) {
      const f = trackFrames[i];
      const d = Math.hypot(x - f.position.x, z - f.position.z) - f.width * 0.5;
      if (d < best) best = d;
    }
    return best;
  };

  const HELIX_CENTER_X = 188;
  const HELIX_CENTER_Z = -10;
  const distFromHelixTower = (x: number, z: number): number =>
    Math.hypot(x - HELIX_CENTER_X, z - HELIX_CENTER_Z);

  // --- 1. Sweeping Canyon Floor Terrain (smooth shading + sand ripple normal/roughness!) ---
  const floorSize = 4600;
  const floorSegs = isMobile ? 64 : 84;
  const floorGeom = new THREE.PlaneGeometry(floorSize, floorSize, floorSegs, floorSegs);
  floorGeom.rotateX(-Math.PI / 2);

  const fPos = floorGeom.getAttribute('position');
  const fCols = new Float32Array(fPos.count * 3);
  const colWash = new THREE.Color(0x564470);     // cool dusky lavender-slate dry river wash
  const colBasin = new THREE.Color(0x8e525c);    // warm terracotta-mauve canyon floor
  const colFoothill = new THREE.Color(0xb26248); // desert rust foothills
  const colOuterFog = new THREE.Color(0x3a2d62); // seamlessly dissolves into horizon fog
  const _fc = new THREE.Color();

  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const z = fPos.getZ(i);
    const y = canyonFloorHeightAt(x, z);
    fPos.setY(i, y);

    const washCenterX = 115 + Math.sin(z * 0.0032) * 145;
    const washBlend = Math.exp(-Math.pow(x - washCenterX, 2) / (155 * 155));
    const r = Math.hypot(x - 35, z - 95);
    const liftT = smoothstep(-105, -25, y);
    const farFade = smoothstep(1250, 2250, r);

    _fc.copy(colBasin).lerp(colFoothill, liftT);
    _fc.lerp(colWash, washBlend * 0.72);
    _fc.lerp(colOuterFog, farFade * 0.88);
    fCols[i * 3] = _fc.r;
    fCols[i * 3 + 1] = _fc.g;
    fCols[i * 3 + 2] = _fc.b;
  }
  floorGeom.setAttribute('color', new THREE.BufferAttribute(fCols, 3));
  floorGeom.computeVertexNormals();
  geometries.push(floorGeom);

  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.floorMap,
    normalMap: tex.floorNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: tex.floorRoughness,
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.03,
    flatShading: false,
  });
  materials.push(floorMat);
  const floorMesh = new THREE.Mesh(floorGeom, floorMat);
  floorMesh.name = 'CanyonFloor';
  group.add(floorMesh);

  // --- 2. Shared Smooth Red-Rock Strata PBR Materials ---
  const mesaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.strataMap,
    normalMap: tex.strataNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: tex.strataRoughness,
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.03,
    flatShading: false,
  });
  const mesaWarmMat = mesaMat.clone();
  mesaWarmMat.color.setHex(0xffe1c6);
  const mesaCoolMat = mesaMat.clone();
  mesaCoolMat.color.setHex(0xc8a4c0);
  materials.push(mesaMat, mesaWarmMat, mesaCoolMat);

  // --- 2b. Sweeping 360° Distant Canyon Rim Ridge Ring ---
  const rimGeom = buildHorizonRimRidge(isMobile);
  geometries.push(rimGeom);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.strataMap,
    normalMap: tex.strataNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.02,
    flatShading: false,
  });
  materials.push(rimMat);
  const rimMesh = new THREE.Mesh(rimGeom, rimMat);
  rimMesh.name = 'CanyonHorizonRimRidge';
  group.add(rimMesh);

  // --- 3. Curated Hero & Flanking Red-Rock Mesas (Strict Sightline & Planet Framing!) ---
  const mesasGroup = new THREE.Group();
  mesasGroup.name = 'CanyonRedRockMesas';

  const heroSegs = isMobile ? 14 : 18;
  const sideSegs = isMobile ? 12 : 16;

  const heroMesas: MesaPlacement[] = [
    // Iconic Twin Sentinel Mesas framing the North canyon vista straight toward the giant glowing planet!
    { x: -500, z: -480, radius: 195, height: 315, sides: heroSegs, aspectX: 1.25, aspectZ: 0.9, tiers: 4, rotY: 0.4, seed: 101 },
    { x: 810, z: -460, radius: 215, height: 300, sides: heroSegs, aspectX: 1.18, aspectZ: 0.95, tiers: 4, rotY: -0.5, seed: 102 },

    // Dramatic West Canyon Wall framing the Final Hairpin climb
    { x: -640, z: 65, radius: 178, height: 285, sides: sideSegs, aspectX: 0.92, aspectZ: 1.32, tiers: 3, rotY: 0.25, seed: 103 },
    { x: -575, z: 430, radius: 155, height: 225, sides: sideSegs, aspectX: 1.1, aspectZ: 0.95, tiers: 3, rotY: 1.2, seed: 104 },
    { x: -820, z: -260, radius: 235, height: 365, sides: heroSegs, aspectX: 1.2, aspectZ: 1.0, tiers: 4, rotY: -0.8, seed: 105 },

    // Dramatic East Canyon Wall framing the descending 360° Helix & Switchbacks
    { x: 715, z: 120, radius: 195, height: 295, sides: heroSegs, aspectX: 0.95, aspectZ: 1.26, tiers: 4, rotY: -0.35, seed: 106 },
    { x: 635, z: 465, radius: 165, height: 220, sides: sideSegs, aspectX: 1.15, aspectZ: 0.88, tiers: 3, rotY: 0.85, seed: 107 },
    { x: 960, z: -220, radius: 245, height: 385, sides: heroSegs, aspectX: 1.18, aspectZ: 1.05, tiers: 4, rotY: 1.6, seed: 108 },

    // Sculpted Mid-Field Framing Buttes tucked cleanly behind South Switchbacks
    { x: -245, z: -235, radius: 88, height: 195, sides: sideSegs, aspectX: 1.12, aspectZ: 0.88, tiers: 3, rotY: 0.7, seed: 109 },
    { x: -32, z: -275, radius: 72, height: 168, sides: 12, aspectX: 0.96, aspectZ: 1.08, tiers: 3, rotY: -0.4, seed: 110 },
    { x: 470, z: -260, radius: 78, height: 176, sides: 12, aspectX: 1.05, aspectZ: 0.92, tiers: 3, rotY: 1.1, seed: 111 },

    // Rear/South canyon walls far behind Overview camera (seamless 360° orbit backdrop!)
    { x: -420, z: 980, radius: 240, height: 270, sides: sideSegs, aspectX: 1.25, aspectZ: 0.9, tiers: 3, rotY: 0.3, seed: 112 },
    { x: 680, z: 990, radius: 235, height: 265, sides: sideSegs, aspectX: 1.18, aspectZ: 0.95, tiers: 3, rotY: -0.7, seed: 113 },
    { x: 160, z: 1240, radius: 265, height: 255, sides: sideSegs, aspectX: 1.35, aspectZ: 0.85, tiers: 3, rotY: 0.1, seed: 114 },
  ];

  // Outer ring of layered atmospheric mesas around the entire 360° horizon
  const ringRand = createSeededRandom(31337);
  const ringCount = isMobile ? 20 : 26;
  for (let i = 0; i < ringCount; i++) {
    const angle = (i / ringCount) * Math.PI * 2 + (ringRand() - 0.5) * 0.14;
    const dist = 1220 + ringRand() * 640;
    const mx = 40 + Math.cos(angle) * dist;
    const mz = 95 + Math.sin(angle) * dist;

    const toPlanetDist = Math.abs(Math.atan2(mx - 480, -(mz + 300)));
    const isPlanetCorridor = mz < -260 && toPlanetDist < 0.44;
    const baseHeight = isPlanetCorridor ? 90 + ringRand() * 60 : 210 + ringRand() * 240;

    const isOverviewCamZone = mz > 520 && mz < 1020 && mx > -80 && mx < 480;
    if (isOverviewCamZone) continue;

    heroMesas.push({
      x: mx,
      z: mz,
      radius: (isPlanetCorridor ? 130 : 175) + ringRand() * 155,
      height: baseHeight,
      sides: isMobile ? 10 : 12 + Math.floor(ringRand() * 3),
      aspectX: 0.85 + ringRand() * 0.55,
      aspectZ: 0.85 + ringRand() * 0.55,
      tiers: 3 + Math.floor(ringRand() * 2),
      rotY: ringRand() * Math.PI * 2,
      seed: 200 + i * 17,
      tintHex: dist > 1650 ? 0xb58db0 : undefined,
    });
  }

  // Bucket static mesa & spire geometries by material and merge into 3 draw calls total!
  const mesaBaseBucket: THREE.BufferGeometry[] = [];
  const mesaWarmBucket: THREE.BufferGeometry[] = [];
  const mesaCoolBucket: THREE.BufferGeometry[] = [];
  const bakeMat = new THREE.Matrix4();
  const bakeRotY = new THREE.Matrix4();
  const bakePos = new THREE.Matrix4();

  for (const m of heroMesas) {
    const footprint = m.radius * Math.max(m.aspectX ?? 1, m.aspectZ ?? 1) * 1.05;
    if (footprint + 18 > minTrackClearance(m.x, m.z)) {
      continue;
    }
    const mg = buildStratifiedMesaGeometry(
      m.seed,
      m.radius,
      m.height,
      m.sides,
      m.aspectX ?? 1,
      m.aspectZ ?? 1,
      m.tiers ?? 3
    );
    const groundY = canyonFloorHeightAt(m.x, m.z);
    bakePos.makeTranslation(m.x, groundY - 12, m.z);
    bakeRotY.makeRotationY(m.rotY);
    bakeMat.multiplyMatrices(bakePos, bakeRotY);
    mg.applyMatrix4(bakeMat);

    if (m.tintHex !== undefined) {
      mesaCoolBucket.push(mg);
    } else if (m.seed % 3 === 0) {
      mesaWarmBucket.push(mg);
    } else {
      mesaBaseBucket.push(mg);
    }
  }

  // --- 4. Slender Inner-Valley Rock Spires & Hoodoos (verified safe clearance!) ---
  const spireCandidates: Array<{ x: number; z: number; r: number; h: number; seed: number }> = [
    { x: -115, z: 34, r: 22, h: 112, seed: 501 },
    { x: -158, z: 62, r: 16, h: 86, seed: 502 },
    { x: -50, z: -32, r: 24, h: 108, seed: 503 },
    { x: 185, z: 245, r: 20, h: 68, seed: 504 },
    { x: 52, z: 465, r: 30, h: 128, seed: 505 },
    { x: 248, z: 495, r: 26, h: 104, seed: 506 },
    { x: -345, z: 425, r: 34, h: 142, seed: 507 },
    { x: 485, z: 295, r: 28, h: 118, seed: 508 },
    { x: 465, z: -42, r: 25, h: 124, seed: 509 },
  ];

  for (const sp of spireCandidates) {
    if (sp.r * 1.25 + 16 > minTrackClearance(sp.x, sp.z)) continue;
    if (distFromHelixTower(sp.x, sp.z) < 75) continue;
    const sg = buildStratifiedMesaGeometry(sp.seed, sp.r, sp.h, isMobile ? 10 : 12, 0.92, 1.08, 3);
    bakePos.makeTranslation(sp.x, canyonFloorHeightAt(sp.x, sp.z) - 6, sp.z);
    bakeRotY.makeRotationY(sp.seed * 0.7);
    bakeMat.multiplyMatrices(bakePos, bakeRotY);
    sg.applyMatrix4(bakeMat);

    if (sp.seed % 2 === 0) mesaWarmBucket.push(sg);
    else mesaBaseBucket.push(sg);
  }

  const mergeBucket = (bucket: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (bucket.length === 0) return;
    const merged = mergeGeometries(bucket, false);
    for (const src of bucket) src.dispose();
    if (!merged) return;
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesasGroup.add(mesh);
  };

  mergeBucket(mesaBaseBucket, mesaMat, 'CanyonMesasBase');
  mergeBucket(mesaWarmBucket, mesaWarmMat, 'CanyonMesasWarm');
  mergeBucket(mesaCoolBucket, mesaCoolMat, 'CanyonMesasCool');
  group.add(mesasGroup);

  // --- 5. Instanced Smooth Stratified Sandstone Boulders ---
  const boulderGeom = buildBoulderGeometry(6161, isMobile ? 1 : 2);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: tex.strataNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: tex.strataRoughness,
    roughness: 1.0,
    metalness: 0.03,
    flatShading: false,
  });
  geometries.push(boulderGeom);
  materials.push(boulderMat);

  const bRand = createSeededRandom(4409);
  const maxBoulders = isMobile ? 105 : 185;
  const boulderInst = new THREE.InstancedMesh(boulderGeom, boulderMat, maxBoulders);
  boulderInst.name = 'CanyonFloorBoulders';

  const bPalette = [
    new THREE.Color(0x9e4c3a),
    new THREE.Color(0x7c3a44),
    new THREE.Color(0xb86644),
    new THREE.Color(0x63364e),
    new THREE.Color(0xca7f52),
  ];
  const _mat = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _euler = new THREE.Euler();
  const _scale = new THREE.Vector3();
  const _bCol = new THREE.Color();

  let bIdx = 0;
  let tries = 0;
  while (bIdx < maxBoulders && tries < 600) {
    tries++;
    const angle = bRand() * Math.PI * 2;
    const dist = 120 + Math.pow(bRand(), 0.78) * 1450;
    const bx = 35 + Math.cos(angle) * dist;
    const bz = 95 + Math.sin(angle) * dist;
    if (distFromHelixTower(bx, bz) < 55) continue;

    const s = 4.5 + Math.pow(bRand(), 2.0) * 18.0;
    const gy = canyonFloorHeightAt(bx, bz);
    _pos.set(bx, gy - s * 0.16, bz);
    _euler.set((bRand() - 0.5) * 0.35, bRand() * Math.PI * 2, (bRand() - 0.5) * 0.35);
    _quat.setFromEuler(_euler);
    _scale.set(s * (0.85 + bRand() * 0.5), s * (0.65 + bRand() * 0.55), s * (0.85 + bRand() * 0.5));
    _mat.compose(_pos, _quat, _scale);
    boulderInst.setMatrixAt(bIdx, _mat);

    _bCol.copy(bPalette[Math.floor(bRand() * bPalette.length)]).multiplyScalar(0.84 + bRand() * 0.32);
    boulderInst.setColorAt(bIdx, _bCol);
    bIdx++;
  }
  boulderInst.count = bIdx;
  boulderInst.instanceMatrix.needsUpdate = true;
  if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
  boulderInst.computeBoundingSphere();
  group.add(boulderInst);

  // --- 6. Composite Sci-Fi Mesa Relay Beacons & Sculpted Orbiting Canyon Skiffs ---
  const landmarksGroup = new THREE.Group();
  landmarksGroup.name = 'CanyonSciFiLandmarks';

  const silverArmorMat = new THREE.MeshStandardMaterial({
    color: 0xd0ddef,
    roughness: 0.24,
    metalness: 0.78,
  });
  const slateSteelMat = new THREE.MeshStandardMaterial({
    color: 0x33476b,
    roughness: 0.44,
    metalness: 0.7,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x0b1630,
    roughness: 0.12,
    metalness: 0.88,
  });
  const darkBaseMat = new THREE.MeshStandardMaterial({
    color: 0x1e2940,
    roughness: 0.78,
    metalness: 0.24,
  });
  const cyanGlowMat = new THREE.MeshLambertMaterial({
    color: 0x7dd3fc,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.96,
  });
  const amberGlowMat = new THREE.MeshLambertMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.92,
  });
  const trailMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(silverArmorMat, slateSteelMat, canopyMat, darkBaseMat, cyanGlowMat, amberGlowMat, trailMat);

  // Distant Composite Mesa Relay Beacon Towers perched cleanly on flanking hero mesas
  const beaconTargets = [
    { x: -500, z: -480, topH: 315 },
    { x: 810, z: -460, topH: 300 },
    { x: -640, z: 65, topH: 285 },
  ];
  for (let i = 0; i < beaconTargets.length; i++) {
    const bt = beaconTargets[i];
    const mesaTopY = canyonFloorHeightAt(bt.x, bt.z) - 12 + bt.topH;
    const beacon = buildRelayBeacon(
      darkBaseMat,
      slateSteelMat,
      silverArmorMat,
      i === 1 ? amberGlowMat : cyanGlowMat,
      geometries
    );
    beacon.position.set(bt.x, mesaTopY - 2.5, bt.z);
    beacon.rotation.y = i * 1.1;
    landmarksGroup.add(beacon);
  }

  // Sculpted Swept-Wing Orbiting Canyon Relay Skiffs adding cinematic sci-fi scale
  interface OrbitSkiff {
    group: THREE.Group;
    angle: number;
    speed: number;
    radiusX: number;
    radiusZ: number;
    baseY: number;
    centerX: number;
    centerZ: number;
  }
  const skiffs: OrbitSkiff[] = [];
  const skiffSpecs = [
    { angle: 0.4, speed: 0.14, rx: 320, rz: 240, y: 158, cx: 185, cz: -20 },
    { angle: 3.4, speed: -0.11, rx: 410, rz: 280, y: 186, cx: 130, cz: -95 },
  ];
  for (const ss of skiffSpecs) {
    const sg = buildRelaySkiff(silverArmorMat, slateSteelMat, canopyMat, cyanGlowMat, trailMat, geometries);
    sg.scale.setScalar(1.08);
    landmarksGroup.add(sg);
    skiffs.push({
      group: sg,
      angle: ss.angle,
      speed: ss.speed,
      radiusX: ss.rx,
      radiusZ: ss.rz,
      baseY: ss.y,
      centerX: ss.cx,
      centerZ: ss.cz,
    });
  }
  group.add(landmarksGroup);

  // --- 7. Soft Circular Floating Canyon Dust Motes ---
  const moteCount = isMobile ? 115 : 240;
  const mPos = new Float32Array(moteCount * 3);
  const mCol = new Float32Array(moteCount * 3);
  const mRand = createSeededRandom(2026);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = (mRand() - 0.5) * 1150 + 40;
    mPos[i * 3 + 1] = -95 + mRand() * 210;
    mPos[i * 3 + 2] = (mRand() - 0.5) * 1050 + 95;

    const warm = mRand() < 0.65;
    mCol[i * 3] = warm ? 1.0 : 0.72;
    mCol[i * 3 + 1] = warm ? 0.78 : 0.68;
    mCol[i * 3 + 2] = warm ? 0.62 : 1.0;
  }
  const moteGeom = new THREE.BufferGeometry();
  moteGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
  geometries.push(moteGeom);

  const moteMat = new THREE.PointsMaterial({
    size: 6.5,
    map: moteTex,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(moteMat);
  const dustMotes = new THREE.Points(moteGeom, moteMat);
  dustMotes.name = 'CanyonDustMotes';
  group.add(dustMotes);

  return {
    group,
    update: (time: number) => {
      dustMotes.rotation.y = time * 0.008;
      dustMotes.position.y = Math.sin(time * 0.35) * 6;
      cyanGlowMat.emissiveIntensity = 0.85 + 0.18 * Math.sin(time * 2.8);
      amberGlowMat.emissiveIntensity = 0.82 + 0.16 * Math.sin(time * 2.3 + 0.9);
      for (let i = 0; i < skiffs.length; i++) {
        const s = skiffs[i];
        const a = s.angle + time * s.speed;
        const x = s.centerX + Math.cos(a) * s.radiusX;
        const z = s.centerZ + Math.sin(a) * s.radiusZ;
        const nx = s.centerX + Math.cos(a + Math.sign(s.speed) * 0.05) * s.radiusX;
        const nz = s.centerZ + Math.sin(a + Math.sign(s.speed) * 0.05) * s.radiusZ;
        const y = s.baseY + Math.sin(time * 0.65 + i * 2.1) * 8;
        const ny = s.baseY + Math.sin((time + 0.1) * 0.65 + i * 2.1) * 8;
        s.group.position.set(x, y, z);
        s.group.lookAt(nx, ny, nz);
        // Subtle cinematic banking into the turn
        s.group.rotateZ(Math.sign(s.speed) * -0.26);
      }
    },
    dispose: () => {
      tex.dispose();
      moteTex.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
