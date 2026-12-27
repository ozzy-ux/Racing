import * as THREE from 'three';
import {
  getActiveBoostPads,
  getActiveTrackSplit,
  getInnerWallSideAt,
  getTrackMetadata,
  getTrackSplitProfileAt,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
  TrackFrame,
} from './trackMath';
import { TrackBuildResult } from './trackBuilder';
import { createSeededRandom } from './seededRandom';
import { createFoliageClusterNormalMap, type PBRMapSet } from './granitePbrMaps';

function frameToMatrix(frame: TrackFrame, yOffset = 0, out = new THREE.Matrix4()): THREE.Matrix4 {
  const right = new THREE.Vector3(frame.binormal.x, frame.binormal.y, frame.binormal.z);
  const up = new THREE.Vector3(frame.normal.x, frame.normal.y, frame.normal.z);
  const back = new THREE.Vector3(-frame.tangent.x, -frame.tangent.y, -frame.tangent.z);
  out.makeBasis(right, up, back);
  out.setPosition(
    frame.position.x + frame.normal.x * yOffset,
    frame.position.y + frame.normal.y * yOffset,
    frame.position.z + frame.normal.z * yOffset
  );
  return out;
}

const GRANITE_BOOST_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GRANITE_BOOST_FRAG = `
  uniform float uTime;
  uniform float uGlow;
  varying vec2 vUv;

  void main() {
    vec2 q = vec2(floor(vUv.x * 26.0) / 26.0, floor(vUv.y * 44.0) / 44.0);
    float distCenter = abs(q.x - 0.5) * 2.0;

    float scroll = fract(q.y * 3.6 - uTime * 3.1 + distCenter * 0.58);
    float chev = smoothstep(0.08, 0.22, scroll) * (1.0 - smoothstep(0.54, 0.66, scroll));
    float chevCore = smoothstep(0.24, 0.34, scroll) * (1.0 - smoothstep(0.44, 0.54, scroll));

    float border = smoothstep(0.84, 0.91, distCenter) * (1.0 - smoothstep(0.96, 1.0, distCenter));
    float innerMask = 1.0 - smoothstep(0.92, 1.0, distCenter);
    float endFade = smoothstep(0.0, 0.11, vUv.y) * smoothstep(1.0, 0.89, vUv.y);

    vec3 baseCol = vec3(0.14, 0.18, 0.22);
    vec3 amberCol = vec3(1.0, 0.68, 0.18);
    vec3 cyanCol = vec3(0.24, 0.92, 1.0);
    float pulse = 0.88 + 0.12 * sin(uTime * 7.0 - vUv.y * 10.5);

    vec3 col = mix(baseCol, amberCol, chev * 0.92);
    col = mix(col, cyanCol, chevCore * 0.82);
    col = mix(col, vec3(1.0, 0.97, 0.9), border * 0.9 + chevCore * 0.28);
    col *= pulse * uGlow;

    float alpha = (0.44 * innerMask + chev * 0.56 * innerMask + border * 0.9) * endFade;
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface GraniteRoadTextures {
  roadMap: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
  roadNormal: THREE.CanvasTexture;
  laneMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneNormal: THREE.CanvasTexture;
  stoneRoughness: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  timberMap: THREE.CanvasTexture;
  timberNormal: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates a tileable tangent-space normal map canvas from a grayscale height canvas using a Sobel filter.
 */
function buildNormalMapCanvas(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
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

function drawAsphaltBase(
  ctx: CanvasRenderingContext2D,
  rctx: CanvasRenderingContext2D | null,
  bctx: CanvasRenderingContext2D | null,
  size: number,
  rand: () => number,
  includeCenterLine: boolean
) {
  // Warm mountain asphalt with sandy-ochre gravel shoulders & dust bleed on both edges
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#8f7250');
  grad.addColorStop(0.085, '#ad906c');
  grad.addColorStop(0.115, '#7e6f5c');
  grad.addColorStop(0.138, '#555250');
  grad.addColorStop(0.5, '#3b3d42');
  grad.addColorStop(0.862, '#555250');
  grad.addColorStop(0.885, '#7e6f5c');
  grad.addColorStop(0.915, '#ad906c');
  grad.addColorStop(1.0, '#8f7250');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Stronger roughness contrast: chalky matte gravel (~0.96) vs weathered asphalt (~0.82) vs sun-catching tire ruts (~0.48)
  if (rctx) {
    const rGrad = rctx.createLinearGradient(0, 0, size, 0);
    rGrad.addColorStop(0.0, 'rgb(248,248,248)');
    rGrad.addColorStop(0.11, 'rgb(240,240,240)');
    rGrad.addColorStop(0.135, 'rgb(218,218,218)');
    rGrad.addColorStop(0.5, 'rgb(202,202,202)');
    rGrad.addColorStop(0.865, 'rgb(218,218,218)');
    rGrad.addColorStop(0.89, 'rgb(240,240,240)');
    rGrad.addColorStop(1.0, 'rgb(248,248,248)');
    rctx.fillStyle = rGrad;
    rctx.fillRect(0, 0, size, size);
  }

  if (bctx) {
    bctx.fillStyle = 'rgb(128,128,128)';
    bctx.fillRect(0, 0, size, size);
  }

  // Subtle longitudinal asphalt repair patches (lived-in mountain highway detail)
  for (let p = 0; p < 5; p++) {
    const px = size * (0.16 + rand() * 0.52);
    const py = rand() * size;
    const pw = size * (0.06 + rand() * 0.12);
    const ph = size * (0.09 + rand() * 0.18);
    ctx.fillStyle = rand() < 0.5 ? 'rgba(26, 27, 30, 0.22)' : 'rgba(92, 88, 84, 0.16)';
    ctx.fillRect(px, py, pw, ph);
    if (rctx) {
      rctx.fillStyle = 'rgba(170,170,170,0.3)';
      rctx.fillRect(px, py, pw, ph);
    }
    if (bctx) {
      bctx.fillStyle = 'rgba(142,142,142,0.35)';
      bctx.fillRect(px, py, pw, ph);
    }
  }

  // Sun-catching rubbered racing tire tracks with worn-in smoothness
  for (const bandX of [size * 0.295, size * 0.705]) {
    const laneG = ctx.createLinearGradient(bandX - size * 0.1, 0, bandX + size * 0.1, 0);
    laneG.addColorStop(0.0, 'rgba(16, 16, 20, 0)');
    laneG.addColorStop(0.28, 'rgba(16, 16, 20, 0.36)');
    laneG.addColorStop(0.72, 'rgba(16, 16, 20, 0.36)');
    laneG.addColorStop(1.0, 'rgba(16, 16, 20, 0)');
    ctx.fillStyle = laneG;
    ctx.fillRect(bandX - size * 0.1, 0, size * 0.2, size);

    if (rctx) {
      const rrG = rctx.createLinearGradient(bandX - size * 0.08, 0, bandX + size * 0.08, 0);
      rrG.addColorStop(0.0, 'rgba(122, 122, 122, 0)');
      rrG.addColorStop(0.35, 'rgba(118, 118, 118, 0.85)');
      rrG.addColorStop(0.65, 'rgba(118, 118, 118, 0.85)');
      rrG.addColorStop(1.0, 'rgba(122, 122, 122, 0)');
      rctx.fillStyle = rrG;
      rctx.fillRect(bandX - size * 0.08, 0, size * 0.16, size);
    }
  }

  // Asphalt micro-aggregate & tactile gravel shoulder pebbles
  const speckCount = Math.round(24000 * (size / 1024));
  for (let i = 0; i < speckCount; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const onGravel = x < size * 0.115 || x > size * 0.885;
    const s = onGravel ? (rand() < 0.55 ? 3 : rand() < 0.8 ? 4 : 5) : rand() < 0.78 ? 1 : 2;
    const light = rand() > 0.45;
    if (onGravel) {
      ctx.fillStyle = light ? 'rgba(224, 202, 168, 0.28)' : 'rgba(84, 62, 40, 0.34)';
      if (bctx) bctx.fillStyle = light ? 'rgba(220,220,220,0.72)' : 'rgba(54,54,54,0.68)';
    } else {
      ctx.fillStyle = light ? 'rgba(202, 196, 188, 0.065)' : 'rgba(14, 15, 18, 0.095)';
      if (bctx) bctx.fillStyle = light ? 'rgba(162,162,162,0.42)' : 'rgba(92,92,92,0.42)';
    }
    ctx.fillRect(x, y, s, s);
    if (bctx) bctx.fillRect(x, y, s, s);
  }

  // Crisp painted tar-sealed mountain highway cracks (tile-friendly fade)
  ctx.lineWidth = Math.max(1.5, size * 0.0022);
  if (bctx) bctx.lineWidth = ctx.lineWidth * 1.4;
  if (rctx) rctx.lineWidth = ctx.lineWidth * 1.8;
  for (let c = 0; c < 14; c++) {
    let cx = size * (0.14 + rand() * 0.72);
    let cy = rand() * size;
    const steps = 8 + Math.floor(rand() * 14);
    ctx.strokeStyle = 'rgba(20, 20, 24, 0.48)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    if (bctx) {
      bctx.strokeStyle = 'rgba(58, 58, 58, 0.55)';
      bctx.beginPath();
      bctx.moveTo(cx, cy);
    }
    if (rctx) {
      rctx.strokeStyle = 'rgba(104, 104, 104, 0.55)'; // glossy dark tar seal!
      rctx.beginPath();
      rctx.moveTo(cx, cy);
    }
    for (let s = 0; s < steps; s++) {
      cx += (rand() - 0.5) * size * 0.025;
      cy += (rand() - 0.25) * size * 0.032;
      ctx.lineTo(cx, cy);
      if (bctx) bctx.lineTo(cx, cy);
      if (rctx) rctx.lineTo(cx, cy);
    }
    ctx.stroke();
    if (bctx) bctx.stroke();
    if (rctx) rctx.stroke();
  }

  // Weathered painted white mountain shoulder lines inside the gravel strip
  const lineW = Math.round(size * 0.017);
  ctx.fillStyle = '#efe9dc';
  ctx.fillRect(Math.round(size * 0.12), 0, lineW, size);
  ctx.fillRect(Math.round(size * 0.88) - lineW, 0, lineW, size);
  if (rctx) {
    rctx.fillStyle = 'rgb(168,168,168)';
    rctx.fillRect(Math.round(size * 0.12), 0, lineW, size);
    rctx.fillRect(Math.round(size * 0.88) - lineW, 0, lineW, size);
  }
  if (bctx) {
    bctx.fillStyle = 'rgb(154,154,154)';
    bctx.fillRect(Math.round(size * 0.12), 0, lineW, size);
    bctx.fillRect(Math.round(size * 0.88) - lineW, 0, lineW, size);
  }

  if (includeCenterLine) {
    // Classic golden-amber dashed highway centerline
    const dashW = Math.round(size * 0.019);
    const dashStep = Math.round(size * 0.25);
    ctx.fillStyle = '#eab308';
    if (rctx) rctx.fillStyle = 'rgb(166,166,166)';
    const cx = Math.round(size * 0.5) - Math.round(dashW * 0.5);
    for (let y = 0; y < size; y += dashStep) {
      ctx.fillRect(cx, y + Math.round(dashStep * 0.14), dashW, Math.round(dashStep * 0.58));
      if (rctx) rctx.fillRect(cx, y + Math.round(dashStep * 0.14), dashW, Math.round(dashStep * 0.58));
    }
  } else {
    // Subtle single-lane guide dashes inside the split fork decks
    const dashW = Math.round(size * 0.011);
    const dashStep = Math.round(size * 0.25);
    ctx.fillStyle = 'rgba(243, 238, 228, 0.44)';
    const cx = Math.round(size * 0.5) - Math.round(dashW * 0.5);
    for (let y = 0; y < size; y += dashStep) {
      ctx.fillRect(cx, y + Math.round(dashStep * 0.25), dashW, Math.round(dashStep * 0.38));
    }
  }

  // Light scuff/dust wear flecks over painted lines for realism
  for (let i = 0; i < Math.round(size * 1.1); i++) {
    const onLeft = rand() < 0.42;
    const onRight = !onLeft && rand() < 0.72;
    const x = onLeft
      ? size * 0.118 + rand() * lineW * 1.2
      : onRight
        ? size * 0.88 - lineW * 1.15 + rand() * lineW * 1.2
        : size * 0.48 + rand() * size * 0.04;
    const y = rand() * size;
    ctx.fillStyle = 'rgba(92, 82, 68, 0.22)';
    ctx.fillRect(x, y, 3, 2);
  }
}

function createDryStonePBR(size: number, rand: () => number) {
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

  // Dark mortar base
  ctx.fillStyle = '#4e4840';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(42,42,42)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(245,245,245)';
  rctx.fillRect(0, 0, size, size);

  const rows = 6;
  const rowH = size / rows;
  for (let row = 0; row < rows; row++) {
    const cols = 3 + (row % 2);
    const colW = size / cols;
    const xOff = (row % 2) * (colW * 0.45);
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + xOff + 3;
      const by = row * rowH + 3;
      const bw = colW - 6;
      const bh = rowH - 6;
      const v = Math.round(126 + (rand() - 0.5) * 44);
      const warm = Math.round((rand() - 0.4) * 18);
      ctx.fillStyle = `rgb(${v + warm}, ${v + Math.round(warm * 0.5)}, ${v - 6})`;
      ctx.fillRect(bx, by, bw, bh);
      const hv = Math.round(188 + (rand() - 0.5) * 42);
      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hctx.fillRect(bx, by, bw, bh);
      const rv = Math.round(212 + (rand() - 0.5) * 28);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(bx, by, bw, bh);
    }
  }
  // Fine granite grain speckle
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,245,230,0.08)' : 'rgba(28,24,20,0.12)';
    hctx.fillStyle = rand() < 0.5 ? 'rgba(235,235,235,0.2)' : 'rgba(90,90,90,0.2)';
    ctx.fillRect(x, y, 2, 2);
    hctx.fillRect(x, y, 2, 2);
  }
  return { color: c, rough: r, normal: buildNormalMapCanvas(h, 3.2) };
}

function createGraniteRockPBR(size: number, rand: () => number) {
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

  ctx.fillStyle = '#756e66';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(224,224,224)';
  rctx.fillRect(0, 0, size, size);

  // Periodic seamless horizontal stratified granite bands
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y += 2) {
    const wy = (y / size) * twoPi;
    const tone = Math.round(
      108 +
        Math.sin(wy * 3.0) * 14 +
        Math.cos(wy * 7.0 + 0.6) * 8 +
        (rand() - 0.5) * 12
    );
    ctx.fillStyle = `rgba(${tone + 8}, ${tone + 3}, ${tone - 4}, 0.42)`;
    ctx.fillRect(0, y, size, 2);
    const hv = Math.round(128 + Math.sin(wy * 4.0) * 26 + Math.cos(wy * 9.0) * 14 + (rand() - 0.5) * 16);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hctx.fillRect(0, y, size, 2);
  }
  // Toroidally wrapped fractured rock crevices
  for (let k = 0; k < 18; k++) {
    const pts: Array<[number, number]> = [];
    let x = rand() * size;
    let y = rand() * size;
    pts.push([x, y]);
    for (let s = 0; s < 6; s++) {
      x += (rand() - 0.25) * 34;
      y += (rand() - 0.5) * 20;
      pts.push([x, y]);
    }
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.strokeStyle = 'rgba(38, 34, 30, 0.35)';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0] + ox, pts[s][1] + oy);
        ctx.stroke();

        hctx.strokeStyle = 'rgba(40, 40, 40, 0.65)';
        hctx.lineWidth = 2.5;
        hctx.lineCap = 'round';
        hctx.beginPath();
        hctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (let s = 1; s < pts.length; s++) hctx.lineTo(pts[s][0] + ox, pts[s][1] + oy);
        hctx.stroke();
      }
    }
  }
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(240,232,216,0.08)' : 'rgba(22,20,18,0.12)';
    hctx.fillStyle = rand() < 0.5 ? 'rgba(220,220,220,0.22)' : 'rgba(72,72,72,0.22)';
    ctx.fillRect(x, y, 2, 2);
    hctx.fillRect(x, y, 2, 2);
  }
  return { color: c, rough: r, normal: buildNormalMapCanvas(h, 3.6) };
}

function createTimberGrainPBR(size: number, rand: () => number) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hctx = h.getContext('2d')!;

  ctx.fillStyle = '#735035';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 2) {
    const wave = Math.sin(x * 0.17) * 10 + (rand() - 0.5) * 18;
    const r = Math.round(115 + wave);
    const g = Math.round(80 + wave * 0.72);
    const b = Math.round(52 + wave * 0.45);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, 0, 2, size);
    const hv = Math.round(128 + wave * 2.1);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, 0, 2, size);
  }
  return { color: c, normal: buildNormalMapCanvas(h, 2.4) };
}

function createGraniteRoadTextures(maxAnisotropy: number, sharedRockPbr?: PBRMapSet): GraniteRoadTextures {
  const size = 1024;
  const rand = createSeededRandom(8842);

  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext('2d')!;

  const rgc = document.createElement('canvas');
  rgc.width = size;
  rgc.height = size;
  const rgctx = rgc.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;

  drawAsphaltBase(rctx, rgctx, bctx, size, rand, true);

  // Downsample height & roughness maps to 512px before Sobel filtering (4× faster load, 4× less VRAM)
  const mapHalf = 512;
  const rgSmall = document.createElement('canvas');
  rgSmall.width = mapHalf;
  rgSmall.height = mapHalf;
  rgSmall.getContext('2d')!.drawImage(rgc, 0, 0, mapHalf, mapHalf);

  const bSmall = document.createElement('canvas');
  bSmall.width = mapHalf;
  bSmall.height = mapHalf;
  bSmall.getContext('2d')!.drawImage(bc, 0, 0, mapHalf, mapHalf);
  const roadNormalCanvas = buildNormalMapCanvas(bSmall, 2.8);

  // Narrow single-lane asphalt texture for split-fork tunnel & cliff decks (reuses main road normal/roughness)
  const lc = document.createElement('canvas');
  lc.width = size;
  lc.height = size;
  const lctx = lc.getContext('2d')!;
  drawAsphaltBase(lctx, null, null, size, createSeededRandom(9117), false);

  const stonePbr = createDryStonePBR(256, createSeededRandom(3105));
  const hasSharedRock = Boolean(sharedRockPbr?.map && sharedRockPbr?.normalMap && sharedRockPbr?.roughnessMap);
  const rockPbr = hasSharedRock ? null : createGraniteRockPBR(256, createSeededRandom(4427));
  const timberPbr = createTimberGrainPBR(256, createSeededRandom(5519));

  // Crisp Start/Finish checkered line
  const cc = document.createElement('canvas');
  cc.width = 512;
  cc.height = 128;
  const cctx = cc.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = cc.width / cols;
  const ch = cc.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cctx.fillStyle = (r + c) % 2 === 0 ? '#f2ede2' : '#1b1d22';
      cctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }

  const setup = (
    canvas: HTMLCanvasElement,
    isColor: boolean,
    wrapX: THREE.Wrapping = THREE.ClampToEdgeWrapping,
    repeatX = 1,
    repeatY = 1
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = wrapX;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const roadMap = setup(rc, true);
  const roadRoughness = setup(rgSmall, false);
  const roadNormal = setup(roadNormalCanvas, false);
  const laneMap = setup(lc, true);

  const stoneMap = setup(stonePbr.color, true, THREE.RepeatWrapping, 2, 1);
  const stoneNormal = setup(stonePbr.normal, false, THREE.RepeatWrapping, 2, 1);
  const stoneRoughness = setup(stonePbr.rough, false, THREE.RepeatWrapping, 2, 1);

  const rockMap = hasSharedRock ? sharedRockPbr!.map! : setup(rockPbr!.color, true, THREE.RepeatWrapping, 2, 2);
  const rockNormal = hasSharedRock ? sharedRockPbr!.normalMap! : setup(rockPbr!.normal, false, THREE.RepeatWrapping, 2, 2);
  const rockRoughness = hasSharedRock
    ? sharedRockPbr!.roughnessMap!
    : setup(rockPbr!.rough, false, THREE.RepeatWrapping, 2, 2);

  const timberMap = setup(timberPbr.color, true, THREE.RepeatWrapping, 1, 2);
  const timberNormal = setup(timberPbr.normal, false, THREE.RepeatWrapping, 1, 2);

  const checker = setup(cc, true);
  checker.wrapT = THREE.ClampToEdgeWrapping;

  return {
    roadMap,
    roadRoughness,
    roadNormal,
    laneMap,
    stoneMap,
    stoneNormal,
    stoneRoughness,
    rockMap,
    rockNormal,
    rockRoughness,
    timberMap,
    timberNormal,
    checker,
    dispose: () => {
      roadMap.dispose();
      roadRoughness.dispose();
      roadNormal.dispose();
      laneMap.dispose();
      stoneMap.dispose();
      stoneNormal.dispose();
      stoneRoughness.dispose();
      if (!hasSharedRock) {
        rockMap.dispose();
        rockNormal.dispose();
        rockRoughness.dispose();
      }
      timberMap.dispose();
      timberNormal.dispose();
      checker.dispose();
    },
  };
}

function createChevronSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#f5b31a';
  ctx.beginPath();
  ctx.moveTo(22, 10);
  ctx.lineTo(66, 10);
  ctx.lineTo(114, 64);
  ctx.lineTo(66, 118);
  ctx.lineTo(22, 118);
  ctx.lineTo(70, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#f5b31a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 122);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSplitSignTexture(side: 'left' | 'right'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 144;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, c.width, c.height);

  const isLeft = side === 'left';
  const accent = isLeft ? '#f59e0b' : '#38e8ff';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, c.width - 10, c.height - 10);

  ctx.fillStyle = accent;
  ctx.font = 'bold 52px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isLeft ? '◄  TUNNEL' : 'CLIFF  ►', c.width * 0.5, 54);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 30px sans-serif';
  ctx.fillText(isLeft ? 'SAFE ROUTE' : '3× BOOST DECK', c.width * 0.5, 106);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Helper to append one ribbon segment (top road face + solid thick deck underside/skirts).
 */
function buildSolidDeckStrip(
  frames: TrackFrame[],
  startIdx: number,
  endIdx: number,
  latLeftFn: (f: TrackFrame) => number,
  latRightFn: (f: TrackFrame) => number,
  yOffsetFn: (f: TrackFrame, side: 'L' | 'R') => number,
  totalLength: number,
  deckThickness: number,
  closedLoop: boolean
): { topGeom: THREE.BufferGeometry; hullGeom: THREE.BufferGeometry } {
  const count = closedLoop ? frames.length : endIdx - startIdx + 1;
  const vertCount = closedLoop ? count + 1 : count;

  const topPos = new Float32Array(vertCount * 2 * 3);
  const topUv = new Float32Array(vertCount * 2 * 2);
  const topIdx: number[] = [];

  // Hull: left wall (2 verts/row), right wall (2 verts/row), bottom face (2 verts/row) = 6 verts/row
  const hullPos = new Float32Array(vertCount * 6 * 3);
  const hullUv = new Float32Array(vertCount * 6 * 2);
  const hullIdx: number[] = [];

  let distAcc = 0;
  let prevX = 0;
  let prevY = 0;
  let prevZ = 0;

  for (let i = 0; i < vertCount; i++) {
    const fIdx = closedLoop ? i % frames.length : startIdx + i;
    const f = frames[fIdx];
    const lLat = latLeftFn(f);
    const rLat = latRightFn(f);
    const yL = yOffsetFn(f, 'L');
    const yR = yOffsetFn(f, 'R');

    if (i > 0) {
      distAcc += Math.hypot(f.position.x - prevX, f.position.y - prevY, f.position.z - prevZ);
    }
    prevX = f.position.x;
    prevY = f.position.y;
    prevZ = f.position.z;

    const lx = f.position.x + f.binormal.x * lLat + f.normal.x * yL;
    const ly = f.position.y + f.binormal.y * lLat + f.normal.y * yL;
    const lz = f.position.z + f.binormal.z * lLat + f.normal.z * yL;

    const rx = f.position.x + f.binormal.x * rLat + f.normal.x * yR;
    const ry = f.position.y + f.binormal.y * rLat + f.normal.y * yR;
    const rz = f.position.z + f.binormal.z * rLat + f.normal.z * yR;

    const vTop = i * 2;
    topPos[vTop * 3] = lx;
    topPos[vTop * 3 + 1] = ly;
    topPos[vTop * 3 + 2] = lz;
    topPos[(vTop + 1) * 3] = rx;
    topPos[(vTop + 1) * 3 + 1] = ry;
    topPos[(vTop + 1) * 3 + 2] = rz;

    const vCoord = closedLoop ? (i / frames.length) * (totalLength / 26) : distAcc / 26;
    topUv[vTop * 2] = 0;
    topUv[vTop * 2 + 1] = vCoord;
    topUv[(vTop + 1) * 2] = 1;
    topUv[(vTop + 1) * 2 + 1] = vCoord;

    // Slight taper inward underneath so highway fascia catches golden rim light cleanly
    const blx = lx - f.normal.x * deckThickness + f.binormal.x * 1.1;
    const bly = ly - f.normal.y * deckThickness + f.binormal.y * 1.1;
    const blz = lz - f.normal.z * deckThickness + f.binormal.z * 1.1;

    const brx = rx - f.normal.x * deckThickness - f.binormal.x * 1.1;
    const bry = ry - f.normal.y * deckThickness - f.binormal.y * 1.1;
    const brz = rz - f.normal.z * deckThickness - f.binormal.z * 1.1;

    const hBase = i * 6 * 3;
    // Left side wall (0: topL, 1: botL)
    hullPos[hBase] = lx;
    hullPos[hBase + 1] = ly;
    hullPos[hBase + 2] = lz;
    hullPos[hBase + 3] = blx;
    hullPos[hBase + 4] = bly;
    hullPos[hBase + 5] = blz;
    // Right side wall (2: topR, 3: botR)
    hullPos[hBase + 6] = rx;
    hullPos[hBase + 7] = ry;
    hullPos[hBase + 8] = rz;
    hullPos[hBase + 9] = brx;
    hullPos[hBase + 10] = bry;
    hullPos[hBase + 11] = brz;
    // Bottom soffit (4: botL, 5: botR)
    hullPos[hBase + 12] = blx;
    hullPos[hBase + 13] = bly;
    hullPos[hBase + 14] = blz;
    hullPos[hBase + 15] = brx;
    hullPos[hBase + 16] = bry;
    hullPos[hBase + 17] = brz;

    // World-scaled UVs so stratified granite bands wrap smoothly without stretching
    const hV = closedLoop ? (i / frames.length) * (totalLength / 20) : distAcc / 20;
    const wallU = Math.max(0.25, deckThickness / 10);
    const soffitU = Math.max(0.5, Math.abs(rLat - lLat) / 14);
    const uBase = i * 6 * 2;
    // Left side wall (topL -> botL)
    hullUv[uBase] = 0;
    hullUv[uBase + 1] = hV;
    hullUv[uBase + 2] = wallU;
    hullUv[uBase + 3] = hV;
    // Right side wall (topR -> botR)
    hullUv[uBase + 4] = 0;
    hullUv[uBase + 5] = hV;
    hullUv[uBase + 6] = wallU;
    hullUv[uBase + 7] = hV;
    // Bottom soffit (botL -> botR)
    hullUv[uBase + 8] = 0;
    hullUv[uBase + 9] = hV;
    hullUv[uBase + 10] = soffitU;
    hullUv[uBase + 11] = hV;

    if (i < vertCount - 1) {
      const a = vTop;
      const b = vTop + 1;
      const c = vTop + 2;
      const d = vTop + 3;
      topIdx.push(a, b, c, b, d, c);

      const h0 = i * 6;
      const h1 = (i + 1) * 6;
      // Left wall facing outward (-binormal)
      hullIdx.push(h0, h1, h0 + 1, h1, h1 + 1, h0 + 1);
      // Right wall facing outward (+binormal)
      hullIdx.push(h0 + 2, h0 + 3, h1 + 2, h1 + 2, h0 + 3, h1 + 3);
      // Bottom soffit facing down (-normal)
      hullIdx.push(h0 + 4, h1 + 4, h0 + 5, h1 + 4, h1 + 5, h0 + 5);
    }
  }

  const topGeom = new THREE.BufferGeometry();
  topGeom.setAttribute('position', new THREE.BufferAttribute(topPos, 3));
  topGeom.setAttribute('uv', new THREE.BufferAttribute(topUv, 2));
  topGeom.setIndex(topIdx);
  topGeom.computeVertexNormals();

  const hullGeom = new THREE.BufferGeometry();
  hullGeom.setAttribute('position', new THREE.BufferAttribute(hullPos, 3));
  hullGeom.setAttribute('uv', new THREE.BufferAttribute(hullUv, 2));
  hullGeom.setIndex(hullIdx);
  hullGeom.computeVertexNormals();

  return { topGeom, hullGeom };
}

export function buildGraniteTrack(
  maxAnisotropy = 4,
  sharedRockPbr?: PBRMapSet,
  isMobile = false,
  tunnelFocus?: { x: number; y: number; z: number }
): TrackBuildResult {
  const group = new THREE.Group();
  group.name = 'GranitePassTrack';

  const meta = getTrackMetadata('granite');
  const totalLen = meta.totalLengthMeters;
  const split = getActiveTrackSplit()!;
  const SEGMENTS = 480;
  const frames = sampleTrackArray(SEGMENTS);

  const tex = createGraniteRoadTextures(maxAnisotropy, sharedRockPbr);
  const disposables: Array<{ dispose: () => void }> = [tex];

  const roadMat = new THREE.MeshStandardMaterial({
    map: tex.roadMap,
    roughnessMap: tex.roadRoughness,
    normalMap: tex.roadNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.94,
    metalness: 0.05,
  });
  const splitLaneMat = new THREE.MeshStandardMaterial({
    map: tex.laneMap,
    roughnessMap: tex.roadRoughness,
    normalMap: tex.roadNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.92,
    metalness: 0.05,
  });
  const graniteFasciaMat = new THREE.MeshStandardMaterial({
    color: 0xbeb5a8,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: tex.rockRoughness,
    roughness: 0.94,
    metalness: 0.03,
  });
  const stoneWallMat = new THREE.MeshStandardMaterial({
    color: 0xc8bfb2,
    map: tex.stoneMap,
    normalMap: tex.stoneNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: tex.stoneRoughness,
    roughness: 0.95,
    metalness: 0.02,
  });
  const tunnelRockMat = new THREE.MeshStandardMaterial({
    color: 0x9c948b,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: tex.rockRoughness,
    roughness: 0.96,
    metalness: 0.03,
    side: THREE.FrontSide,
  });
  // Dark carved cavern liner inside the tunnel (low envMapIntensity creates dramatic sunlight contrast)
  const tunnelInnerMat = new THREE.MeshStandardMaterial({
    color: 0x3b3733,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughnessMap: tex.rockRoughness,
    roughness: 0.97,
    metalness: 0.04,
    envMapIntensity: 0.14,
    side: THREE.BackSide,
  });
  const lampHousingMat = new THREE.MeshStandardMaterial({
    color: 0x26262a,
    roughness: 0.65,
    metalness: 0.5,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0xc9b49c,
    map: tex.timberMap,
    normalMap: tex.timberNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.88,
    metalness: 0.02,
  });
  const lampMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
  });
  const reflectorMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
  });
  disposables.push(
    roadMat,
    splitLaneMat,
    graniteFasciaMat,
    stoneWallMat,
    tunnelRockMat,
    tunnelInnerMat,
    lampHousingMat,
    timberMat,
    lampMat,
    reflectorMat
  );

  // 1. Main single-deck road strips outside the split zone
  //    (wrapped seamlessly across t = 0: [splitEndIdx .. SEGMENTS-1, 0 .. splitStartIdx])
  const splitStartIdx = Math.floor(split.startT * SEGMENTS);
  const splitEndIdx = Math.ceil(split.endT * SEGMENTS);

  const mainFrames: TrackFrame[] = [];
  for (let i = splitEndIdx; i <= SEGMENTS + splitStartIdx; i++) {
    mainFrames.push(frames[i % SEGMENTS]);
  }
  const mainStrip = buildSolidDeckStrip(
    mainFrames,
    0,
    mainFrames.length - 1,
    (f) => -f.width * 0.5,
    (f) => f.width * 0.5,
    () => 0,
    totalLen,
    TRACK_DECK_THICKNESS,
    false
  );
  const mainRoadMesh = new THREE.Mesh(mainStrip.topGeom, roadMat);
  const mainHullMesh = new THREE.Mesh(mainStrip.hullGeom, graniteFasciaMat);
  mainRoadMesh.receiveShadow = true;
  mainHullMesh.castShadow = true;
  mainHullMesh.receiveShadow = true;
  group.add(mainRoadMesh, mainHullMesh);
  disposables.push(mainStrip.topGeom, mainStrip.hullGeom);

  // 2. Dual-deck split fork: Left (lower carved tunnel) & Right (upper open cliff boost overlook)
  const splitFrames: TrackFrame[] = [];
  for (let i = splitStartIdx; i <= splitEndIdx; i++) {
    splitFrames.push(frames[i % SEGMENTS]);
  }

  const leftStrip = buildSolidDeckStrip(
    splitFrames,
    0,
    splitFrames.length - 1,
    (f) => -f.width * 0.5,
    (f) => {
      const sp = getTrackSplitProfileAt(f.t);
      return sp ? -sp.medianHalfWidth * sp.blend : 0;
    },
    (f) => getTrackSplitProfileAt(f.t)?.lowerY ?? 0,
    totalLen,
    TRACK_DECK_THICKNESS,
    false
  );
  const rightStrip = buildSolidDeckStrip(
    splitFrames,
    0,
    splitFrames.length - 1,
    (f) => {
      const sp = getTrackSplitProfileAt(f.t);
      return sp ? sp.medianHalfWidth * sp.blend : 0;
    },
    (f) => f.width * 0.5,
    (f) => getTrackSplitProfileAt(f.t)?.upperY ?? 0,
    totalLen,
    TRACK_DECK_THICKNESS,
    false
  );
  const leftRoadMesh = new THREE.Mesh(leftStrip.topGeom, splitLaneMat);
  const leftHullMesh = new THREE.Mesh(leftStrip.hullGeom, graniteFasciaMat);
  const rightRoadMesh = new THREE.Mesh(rightStrip.topGeom, splitLaneMat);
  const rightHullMesh = new THREE.Mesh(rightStrip.hullGeom, graniteFasciaMat);
  leftRoadMesh.receiveShadow = true;
  rightRoadMesh.receiveShadow = true;
  leftHullMesh.castShadow = true;
  leftHullMesh.receiveShadow = true;
  rightHullMesh.castShadow = true;
  rightHullMesh.receiveShadow = true;
  group.add(leftRoadMesh, leftHullMesh, rightRoadMesh, rightHullMesh);
  disposables.push(leftStrip.topGeom, leftStrip.hullGeom, rightStrip.topGeom, rightStrip.hullGeom);

  // 3. Carved Granite Rock Tunnel arching cleanly over the LEFT (lower safe) split lane!
  const tunnelStartT = split.medianStartT;
  const tunnelEndT = split.medianEndT;
  const tunnelSamples = 36;
  const tunnelArcGeom = new THREE.CylinderGeometry(7.2, 7.6, 12.2, 9, 1, true, 0, Math.PI);
  tunnelArcGeom.rotateZ(Math.PI * 0.5);
  tunnelArcGeom.rotateY(Math.PI * 0.5);
  const tunnelArchMesh = new THREE.InstancedMesh(tunnelArcGeom, tunnelRockMat, tunnelSamples);
  const tunnelInnerGeom = new THREE.CylinderGeometry(7.02, 7.42, 12.26, 9, 1, true, 0, Math.PI);
  tunnelInnerGeom.rotateZ(Math.PI * 0.5);
  tunnelInnerGeom.rotateY(Math.PI * 0.5);
  const tunnelInnerMesh = new THREE.InstancedMesh(tunnelInnerGeom, tunnelInnerMat, tunnelSamples);

  const lampHousingGeom = new THREE.BoxGeometry(0.92, 0.24, 4.7);
  const lampHousingMesh = new THREE.InstancedMesh(lampHousingGeom, lampHousingMat, tunnelSamples);
  const tunnelLampGeom = new THREE.BoxGeometry(0.55, 0.16, 4.2);
  const tunnelLampMesh = new THREE.InstancedMesh(tunnelLampGeom, lampMat, tunnelSamples);

  // Soft warm amber light-pool texture projected onto the tunnel asphalt under every light fixture
  const lightPoolCanvas = document.createElement('canvas');
  lightPoolCanvas.width = 128;
  lightPoolCanvas.height = 128;
  const lpCtx = lightPoolCanvas.getContext('2d')!;
  const lpGrad = lpCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  lpGrad.addColorStop(0.0, 'rgba(255, 198, 108, 0.42)');
  lpGrad.addColorStop(0.42, 'rgba(255, 168, 72, 0.18)');
  lpGrad.addColorStop(1.0, 'rgba(255, 140, 48, 0.0)');
  lpCtx.fillStyle = lpGrad;
  lpCtx.fillRect(0, 0, 128, 128);
  const lightPoolTex = new THREE.CanvasTexture(lightPoolCanvas);
  lightPoolTex.colorSpace = THREE.SRGBColorSpace;
  const lightPoolGeom = new THREE.PlaneGeometry(11.5, 12.5);
  lightPoolGeom.rotateX(-Math.PI * 0.5);
  const lightPoolMat = new THREE.MeshBasicMaterial({
    map: lightPoolTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const poolIndices = [2, 6, 10, 14, 18, 22, 26, 30, 33];
  const tunnelPoolMesh = new THREE.InstancedMesh(lightPoolGeom, lightPoolMat, poolIndices.length);

  // Subtle dark ambient shadow strip grounding the tunnel lane in contrast with the sunlit cliff deck
  const shadePoolGeom = new THREE.PlaneGeometry(13.8, 12.4);
  shadePoolGeom.rotateX(-Math.PI * 0.5);
  const shadePoolMat = new THREE.MeshBasicMaterial({
    color: 0x090b10,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const tunnelShadeMesh = new THREE.InstancedMesh(shadePoolGeom, shadePoolMat, tunnelSamples);

  const portalCollarGeom = new THREE.TorusGeometry(6.8, 1.35, 6, 10, Math.PI);
  const portalMeshA = new THREE.Mesh(portalCollarGeom, stoneWallMat);
  const portalMeshB = new THREE.Mesh(portalCollarGeom, stoneWallMat);

  const _m4 = new THREE.Matrix4();
  const _vPos = new THREE.Vector3();
  const _vRight = new THREE.Vector3();
  const _vUp = new THREE.Vector3();
  const _vBack = new THREE.Vector3();
  const _localY = new THREE.Vector3(0, 1, 0);
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();

  // Mobile skips dynamic PointLights entirely (uses additive amber road pools + glowing lamps).
  // Desktop uses 1 single dynamic PointLight that snaps to whichever tunnel lamp is closest to the player/camera.
  const pointLightSlots = new Set([4, 11, 18, 25, 31]);
  const tunnelLampPositions: THREE.Vector3[] = [];
  const dynamicTunnelLight = isMobile ? null : new THREE.PointLight(0xffb45c, 46, 42, 1.7);
  if (dynamicTunnelLight) {
    group.add(dynamicTunnelLight);
  }
  let poolWriteIdx = 0;

  for (let i = 0; i < tunnelSamples; i++) {
    const u = i / (tunnelSamples - 1);
    const t = tunnelStartT + (tunnelEndT - tunnelStartT) * u;
    const f = sampleTrackAt(t);
    const sp = getTrackSplitProfileAt(t)!;
    const laneCenter = -(f.width * 0.5 + sp.medianHalfWidth) * 0.5;
    const baseLift = sp.lowerY - 0.1;

    _vRight.set(f.binormal.x, f.binormal.y, f.binormal.z);
    _vUp.set(f.normal.x, f.normal.y, f.normal.z);
    _vBack.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    _m4.makeBasis(_vRight, _vUp, _vBack);
    _vPos.set(
      f.position.x + f.binormal.x * laneCenter + f.normal.x * baseLift,
      f.position.y + f.binormal.y * laneCenter + f.normal.y * baseLift,
      f.position.z + f.binormal.z * laneCenter + f.normal.z * baseLift
    );
    _m4.setPosition(_vPos);
    tunnelArchMesh.setMatrixAt(i, _m4);
    tunnelInnerMesh.setMatrixAt(i, _m4);

    // Dark interior road tint strip slightly above the asphalt inside the cavern
    _vPos.set(
      f.position.x + f.binormal.x * laneCenter + f.normal.x * (sp.lowerY + 0.05),
      f.position.y + f.binormal.y * laneCenter + f.normal.y * (sp.lowerY + 0.05),
      f.position.z + f.binormal.z * laneCenter + f.normal.z * (sp.lowerY + 0.05)
    );
    _m4.setPosition(_vPos);
    tunnelShadeMesh.setMatrixAt(i, _m4);

    if (poolIndices.includes(i) && poolWriteIdx < poolIndices.length) {
      _vPos.addScaledVector(_vUp, 0.03);
      _m4.setPosition(_vPos);
      tunnelPoolMesh.setMatrixAt(poolWriteIdx++, _m4);
    }

    // Recessed overhead fixture housing + warm amber diffuser strip at vaulted ceiling apex
    _vPos.set(
      f.position.x + f.binormal.x * laneCenter + f.normal.x * (baseLift + 6.42),
      f.position.y + f.binormal.y * laneCenter + f.normal.y * (baseLift + 6.42),
      f.position.z + f.binormal.z * laneCenter + f.normal.z * (baseLift + 6.42)
    );
    _m4.setPosition(_vPos);
    lampHousingMesh.setMatrixAt(i, _m4);

    _vPos.addScaledVector(_vUp, -0.11);
    _m4.setPosition(_vPos);
    tunnelLampMesh.setMatrixAt(i, _m4);

    if (pointLightSlots.has(i)) {
      const lp = _vPos.clone().addScaledVector(_vUp, -1.35);
      tunnelLampPositions.push(lp);
      if (dynamicTunnelLight && tunnelLampPositions.length === 3) {
        dynamicTunnelLight.position.copy(lp);
      }
    }

    if (i === 0 || i === tunnelSamples - 1) {
      const target = i === 0 ? portalMeshA : portalMeshB;
      _vPos.set(
        f.position.x + f.binormal.x * laneCenter + f.normal.x * baseLift,
        f.position.y + f.binormal.y * laneCenter + f.normal.y * baseLift,
        f.position.z + f.binormal.z * laneCenter + f.normal.z * baseLift
      );
      target.position.copy(_vPos);
      _m4.makeBasis(_vRight, _vUp, _vBack);
      target.quaternion.setFromRotationMatrix(_m4);
    }
  }
  tunnelArchMesh.instanceMatrix.needsUpdate = true;
  tunnelInnerMesh.instanceMatrix.needsUpdate = true;
  lampHousingMesh.instanceMatrix.needsUpdate = true;
  tunnelLampMesh.instanceMatrix.needsUpdate = true;
  tunnelShadeMesh.instanceMatrix.needsUpdate = true;
  tunnelPoolMesh.instanceMatrix.needsUpdate = true;
  tunnelArchMesh.computeBoundingSphere();
  tunnelInnerMesh.computeBoundingSphere();
  lampHousingMesh.computeBoundingSphere();
  tunnelLampMesh.computeBoundingSphere();
  tunnelShadeMesh.computeBoundingSphere();
  tunnelPoolMesh.computeBoundingSphere();
  tunnelArchMesh.castShadow = true;
  tunnelArchMesh.receiveShadow = true;
  tunnelInnerMesh.receiveShadow = true;
  portalMeshA.castShadow = true;
  portalMeshA.receiveShadow = true;
  portalMeshB.castShadow = true;
  portalMeshB.receiveShadow = true;
  group.add(
    tunnelArchMesh,
    tunnelInnerMesh,
    lampHousingMesh,
    tunnelLampMesh,
    tunnelShadeMesh,
    tunnelPoolMesh,
    portalMeshA,
    portalMeshB
  );
  disposables.push(
    tunnelArcGeom,
    tunnelInnerGeom,
    lampHousingGeom,
    tunnelLampGeom,
    lightPoolTex,
    lightPoolGeom,
    lightPoolMat,
    shadePoolGeom,
    shadePoolMat,
    portalCollarGeom
  );

  // 4. Sturdy Split Median Retaining Wall separating tunnel & elevated cliff overlook
  const medianSegs = 28;
  const medianBoxGeom = new THREE.BoxGeometry(split.medianHalfWidth * 1.9, 6.2, 16.5);
  const medianMesh = new THREE.InstancedMesh(medianBoxGeom, stoneWallMat, medianSegs);
  for (let i = 0; i < medianSegs; i++) {
    const u = i / (medianSegs - 1);
    const t = split.medianStartT + (split.medianEndT - split.medianStartT) * u;
    const f = sampleTrackAt(t);
    const sp = getTrackSplitProfileAt(t)!;
    const midY = (sp.lowerY + sp.upperY) * 0.5 + 1.8;
    frameToMatrix(f, midY, _m4);
    medianMesh.setMatrixAt(i, _m4);
  }
  medianMesh.instanceMatrix.needsUpdate = true;
  medianMesh.computeBoundingSphere();
  medianMesh.castShadow = true;
  medianMesh.receiveShadow = true;
  group.add(medianMesh);
  disposables.push(medianBoxGeom);

  // Glowing amber fork-entry beacon sign directly above the gore nose
  const forkFrame = sampleTrackAt(split.medianStartT - 0.003);
  const forkSignGeom = new THREE.OctahedronGeometry(1.45, 0);
  const forkSignMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const forkSign = new THREE.Mesh(forkSignGeom, forkSignMat);
  forkSign.position.set(
    forkFrame.position.x + forkFrame.normal.x * 5.2,
    forkFrame.position.y + forkFrame.normal.y * 5.2,
    forkFrame.position.z + forkFrame.normal.z * 5.2
  );
  group.add(forkSign);
  disposables.push(forkSignGeom, forkSignMat);

  // Overhead Split-Fork Sign Gantry approaching the fork (TUNNEL SAFE ◄ | ► CLIFF 3× BOOST)
  const signFrame = sampleTrackAt(split.startT - 0.009);
  const splitGantry = new THREE.Group();
  splitGantry.applyMatrix4(frameToMatrix(signFrame, 0, new THREE.Matrix4()));
  const sHalfW = signFrame.width * 0.5 + 1.1;
  const sPillarGeom = new THREE.BoxGeometry(1.1, 11.2, 1.2);
  const sPL = new THREE.Mesh(sPillarGeom, timberMat);
  const sPR = new THREE.Mesh(sPillarGeom, timberMat);
  sPL.position.set(-sHalfW, 5.6, 0);
  sPR.position.set(sHalfW, 5.6, 0);
  const sBeamGeom = new THREE.BoxGeometry(sHalfW * 2 + 2.2, 1.1, 1.1);
  const sBeam = new THREE.Mesh(sBeamGeom, stoneWallMat);
  sBeam.position.set(0, 10.6, 0);
  sPL.castShadow = true;
  sPR.castShadow = true;
  sBeam.castShadow = true;
  sPL.receiveShadow = true;
  sPR.receiveShadow = true;
  sBeam.receiveShadow = true;

  const leftSignTex = createSplitSignTexture('left');
  const rightSignTex = createSplitSignTexture('right');
  const signBoardGeom = new THREE.PlaneGeometry(8.8, 2.5);
  const leftBoardMat = new THREE.MeshBasicMaterial({ map: leftSignTex, side: THREE.DoubleSide });
  const rightBoardMat = new THREE.MeshBasicMaterial({ map: rightSignTex, side: THREE.DoubleSide });
  const leftBoard = new THREE.Mesh(signBoardGeom, leftBoardMat);
  const rightBoard = new THREE.Mesh(signBoardGeom, rightBoardMat);
  leftBoard.position.set(-5.2, 9.2, 0.72);
  rightBoard.position.set(5.2, 9.2, 0.72);
  splitGantry.add(sPL, sPR, sBeam, leftBoard, rightBoard);
  group.add(splitGantry);
  disposables.push(sPillarGeom, sBeamGeom, leftSignTex, rightSignTex, signBoardGeom, leftBoardMat, rightBoardMat);

  // 5. Asymmetric Touge Road Edges: inner dry-stone retaining parapet + outer reflector posts + curve chevrons
  const wallMatrices: THREE.Matrix4[] = [];
  const postMatrices: THREE.Matrix4[] = [];
  const reflectorMatrices: THREE.Matrix4[] = [];
  const chevronMatrices: THREE.Matrix4[] = [];

  for (let i = 0; i < SEGMENTS; i += 2) {
    const f = frames[i];
    const inSplit = f.t >= split.startT && f.t <= split.endT;
    if (inSplit) {
      // Only subtle low curb reflectors on the elevated outer cliff overlook (feels exposed & dramatic!)
      if (i % 4 === 0) {
        const sp = getTrackSplitProfileAt(f.t);
        const edgeLat = f.width * 0.5 - 0.5;
        const yOff = (sp?.upperY ?? 0) + 0.38;
        const m = new THREE.Matrix4();
        frameToMatrix(f, yOff, m);
        _vPos.set(
          f.position.x + f.binormal.x * edgeLat + f.normal.x * yOff,
          f.position.y + f.binormal.y * edgeLat + f.normal.y * yOff,
          f.position.z + f.binormal.z * edgeLat + f.normal.z * yOff
        );
        m.setPosition(_vPos);
        reflectorMatrices.push(m);
      }
      continue;
    }

    const absCurv = Math.abs(f.curvature);
    const innerWall = getInnerWallSideAt(f.t);
    const innerSign = innerWall !== 0 ? innerWall : -1;
    const outerSign = -innerSign;

    // Low faceted dry-stone retaining parapet on the inside curve side
    const innerLat = innerSign * (f.width * 0.5 + 0.15);
    const wm = new THREE.Matrix4();
    _vRight.set(f.binormal.x, f.binormal.y, f.binormal.z);
    _vUp.set(f.normal.x, f.normal.y, f.normal.z);
    _vBack.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    wm.makeBasis(_vRight, _vUp, _vBack);
    wm.setPosition(
      f.position.x + f.binormal.x * innerLat + f.normal.x * 0.65,
      f.position.y + f.binormal.y * innerLat + f.normal.y * 0.65,
      f.position.z + f.binormal.z * innerLat + f.normal.z * 0.65
    );
    wallMatrices.push(wm);

    // Timber alpine guide posts + reflectors on outer edge
    if (i % 4 === 0) {
      const outerLat = outerSign * (f.width * 0.5 - 0.3);
      const pm = new THREE.Matrix4();
      pm.makeBasis(_vRight, _vUp, _vBack);
      pm.setPosition(
        f.position.x + f.binormal.x * outerLat + f.normal.x * 0.72,
        f.position.y + f.binormal.y * outerLat + f.normal.y * 0.72,
        f.position.z + f.binormal.z * outerLat + f.normal.z * 0.72
      );
      postMatrices.push(pm);

      const rm = new THREE.Matrix4();
      rm.makeBasis(_vRight, _vUp, _vBack);
      rm.setPosition(
        f.position.x + f.binormal.x * outerLat + f.normal.x * 1.24,
        f.position.y + f.binormal.y * outerLat + f.normal.y * 1.24,
        f.position.z + f.binormal.z * outerLat + f.normal.z * 1.24
      );
      reflectorMatrices.push(rm);
    }

    // High-contrast golden-amber corner chevron signs along sharp switchbacks & hairpins
    if (absCurv > 0.0088 && i % 6 === 0) {
      const outerLat = outerSign * (f.width * 0.5 + 0.9);
      const cm = new THREE.Matrix4();
      // Face oncoming driver & point toward turn direction
      cm.makeBasis(_vRight, _vUp, _vBack);
      cm.setPosition(
        f.position.x + f.binormal.x * outerLat + f.normal.x * 2.15,
        f.position.y + f.binormal.y * outerLat + f.normal.y * 2.15,
        f.position.z + f.binormal.z * outerLat + f.normal.z * 2.15
      );
      if (f.curvature < 0) {
        _q.setFromAxisAngle(_localY, Math.PI);
        _m4.makeRotationFromQuaternion(_q);
        cm.multiply(_m4);
      }
      chevronMatrices.push(cm);
    }
  }

  const wallGeom = new THREE.BoxGeometry(1.15, 1.45, (totalLen / SEGMENTS) * 2.15);
  const wallInst = new THREE.InstancedMesh(wallGeom, stoneWallMat, wallMatrices.length);
  wallMatrices.forEach((m, idx) => wallInst.setMatrixAt(idx, m));
  wallInst.instanceMatrix.needsUpdate = true;
  wallInst.computeBoundingSphere();

  const postGeom = new THREE.BoxGeometry(0.28, 1.45, 0.28);
  const postInst = new THREE.InstancedMesh(postGeom, timberMat, postMatrices.length);
  postMatrices.forEach((m, idx) => postInst.setMatrixAt(idx, m));
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();

  const refGeom = new THREE.BoxGeometry(0.32, 0.22, 0.32);
  const refInst = new THREE.InstancedMesh(refGeom, reflectorMat, reflectorMatrices.length);
  reflectorMatrices.forEach((m, idx) => refInst.setMatrixAt(idx, m));
  refInst.instanceMatrix.needsUpdate = true;
  refInst.computeBoundingSphere();

  const chevTex = createChevronSignTexture();
  const chevGeom = new THREE.BoxGeometry(2.2, 2.2, 0.16);
  const chevMat = new THREE.MeshBasicMaterial({ map: chevTex });
  const chevInst = new THREE.InstancedMesh(chevGeom, chevMat, chevronMatrices.length);
  chevronMatrices.forEach((m, idx) => chevInst.setMatrixAt(idx, m));
  chevInst.instanceMatrix.needsUpdate = true;
  chevInst.computeBoundingSphere();

  wallInst.castShadow = true;
  wallInst.receiveShadow = true;
  postInst.castShadow = true;
  chevInst.castShadow = true;
  group.add(wallInst, postInst, refInst, chevInst);
  disposables.push(wallGeom, postGeom, refGeom, chevTex, chevGeom, chevMat);

  // 5b. Low-poly Yosemite-style alpine shrubs & small granite shoulder stones hugging the road edges
  //     (strictly outside f.width * 0.5 + 1.1m so asphalt & gravel shoulders stay 100% clear)
  const shoulderRand = createSeededRandom(7321);
  const shrubGeom = new THREE.DodecahedronGeometry(1.0, 0);
  const sPos = shrubGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sPos.count; i++) {
    const sx = sPos.getX(i);
    const sy = sPos.getY(i);
    const sz = sPos.getZ(i);
    const n = 0.88 + Math.abs(Math.sin(sx * 3.1 + sz * 2.7)) * 0.28;
    sPos.setXYZ(i, sx * n * 1.18, sy * n * 0.62, sz * n);
  }
  shrubGeom.computeVertexNormals();
  const shrubNormal = createFoliageClusterNormalMap(maxAnisotropy);
  if (shrubNormal) disposables.push(shrubNormal);
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: shrubNormal ?? undefined,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.9,
    metalness: 0.0,
  });

  const sRockGeom = new THREE.DodecahedronGeometry(1.0, 0);
  const srPos = sRockGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < srPos.count; i++) {
    const rx = srPos.getX(i);
    const ry = srPos.getY(i);
    const rz = srPos.getZ(i);
    const n = 0.85 + Math.abs(Math.sin(rx * 4.7 - rz * 3.4 + ry * 2.1)) * 0.3;
    srPos.setXYZ(i, rx * n * 1.12, ry * n * 0.68, rz * n);
  }
  sRockGeom.computeVertexNormals();
  const sRockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: tex.rockRoughness,
    roughness: 0.94,
    metalness: 0.02,
  });

  const shrubMats: THREE.Matrix4[] = [];
  const shrubCols: THREE.Color[] = [];
  const rockMats: THREE.Matrix4[] = [];
  const rockCols: THREE.Color[] = [];
  const shrubPalette = [0x4f6638, 0x62753b, 0x7a803e, 0x455c37, 0x877b42];
  const rockPalette = [0xb3a390, 0x9c8e7c, 0xc0b09a, 0x8a7e70];

  for (let i = 0; i < SEGMENTS; i += 2) {
    const f = frames[i];
    // Keep split fork decks, tunnel portals, and start/finish gantry clean
    if (f.t >= split.startT - 0.015 && f.t <= split.endT + 0.015) continue;
    if (Math.abs(f.t - 0.04) < 0.015) continue;

    const innerWall = getInnerWallSideAt(f.t);
    const innerSign = innerWall !== 0 ? innerWall : -1;
    const outerSign = -innerSign;
    const halfW = f.width * 0.5;

    // Cluster alpine shrubs flush along the dry-stone wall & timber-post gravel lip (zero cliff overhang!)
    if (shoulderRand() < 0.68) {
      const side = shoulderRand() < 0.52 ? innerSign : outerSign;
      const sc = side === innerSign ? 0.68 + shoulderRand() * 0.72 : 0.42 + shoulderRand() * 0.42;
      const lat =
        side === innerSign
          ? innerSign * (halfW + 0.55 + shoulderRand() * 0.38)
          : outerSign * (halfW - 0.12 - shoulderRand() * 0.25);
      const sm = new THREE.Matrix4();
      _vRight.set(f.binormal.x, f.binormal.y, f.binormal.z);
      _vUp.set(f.normal.x, f.normal.y, f.normal.z);
      _vBack.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      sm.makeBasis(_vRight, _vUp, _vBack);
      sm.setPosition(
        f.position.x + f.binormal.x * lat + f.normal.x * (side === innerSign ? 0.62 : sc * 0.22),
        f.position.y + f.binormal.y * lat + f.normal.y * (side === innerSign ? 0.62 : sc * 0.22),
        f.position.z + f.binormal.z * lat + f.normal.z * (side === innerSign ? 0.62 : sc * 0.22)
      );
      _q.setFromAxisAngle(_localY, shoulderRand() * Math.PI * 2);
      _s.set(sc * (0.9 + shoulderRand() * 0.3), sc * (0.78 + shoulderRand() * 0.32), sc * (0.9 + shoulderRand() * 0.3));
      _m4.compose(new THREE.Vector3(), _q, _s);
      sm.multiply(_m4);
      shrubMats.push(sm);
      const col = new THREE.Color(shrubPalette[Math.floor(shoulderRand() * shrubPalette.length)]);
      col.offsetHSL((shoulderRand() - 0.5) * 0.03, (shoulderRand() - 0.5) * 0.06, (shoulderRand() - 0.5) * 0.08);
      shrubCols.push(col);
    }

    // Small warm golden-lit granite shoulder stones resting strictly on the asphalt/gravel edge & wall cap
    if (shoulderRand() < 0.62) {
      const side = shoulderRand() < 0.58 ? innerSign : outerSign;
      const sc = side === innerSign ? 0.42 + shoulderRand() * 0.45 : 0.32 + shoulderRand() * 0.28;
      const lat =
        side === innerSign
          ? innerSign * (halfW - 0.25 + shoulderRand() * 0.45)
          : outerSign * (halfW - 0.18 - shoulderRand() * 0.22);
      const rm = new THREE.Matrix4();
      _vRight.set(f.binormal.x, f.binormal.y, f.binormal.z);
      _vUp.set(f.normal.x, f.normal.y, f.normal.z);
      _vBack.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      rm.makeBasis(_vRight, _vUp, _vBack);
      rm.setPosition(
        f.position.x + f.binormal.x * lat + f.normal.x * (sc * 0.24),
        f.position.y + f.binormal.y * lat + f.normal.y * (sc * 0.24),
        f.position.z + f.binormal.z * lat + f.normal.z * (sc * 0.24)
      );
      _q.setFromEuler(new THREE.Euler(shoulderRand() * 0.35, shoulderRand() * Math.PI * 2, shoulderRand() * 0.35));
      _s.set(sc * (0.85 + shoulderRand() * 0.4), sc * (0.65 + shoulderRand() * 0.35), sc * (0.85 + shoulderRand() * 0.38));
      _m4.compose(new THREE.Vector3(), _q, _s);
      rm.multiply(_m4);
      rockMats.push(rm);
      const col = new THREE.Color(rockPalette[Math.floor(shoulderRand() * rockPalette.length)]);
      col.offsetHSL(0, 0, (shoulderRand() - 0.5) * 0.08);
      rockCols.push(col);
    }
  }

  const shrubInst = new THREE.InstancedMesh(shrubGeom, shrubMat, shrubMats.length);
  shrubMats.forEach((m, idx) => {
    shrubInst.setMatrixAt(idx, m);
    shrubInst.setColorAt(idx, shrubCols[idx]);
  });
  shrubInst.instanceMatrix.needsUpdate = true;
  if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
  shrubInst.computeBoundingSphere();

  const sRockInst = new THREE.InstancedMesh(sRockGeom, sRockMat, rockMats.length);
  rockMats.forEach((m, idx) => {
    sRockInst.setMatrixAt(idx, m);
    sRockInst.setColorAt(idx, rockCols[idx]);
  });
  sRockInst.instanceMatrix.needsUpdate = true;
  if (sRockInst.instanceColor) sRockInst.instanceColor.needsUpdate = true;
  sRockInst.computeBoundingSphere();

  // Tiny ground-hugging shrubs & shoulder stones receive shadows without adding shadow-pass draw work
  shrubInst.castShadow = false;
  shrubInst.receiveShadow = true;
  sRockInst.castShadow = false;
  sRockInst.receiveShadow = true;
  group.add(shrubInst, sRockInst);
  disposables.push(shrubGeom, shrubMat, sRockGeom, sRockMat);

  // 6. Start / Finish Timber-and-Steel Alpine Vista Gantry (aligned to FINISH_T = 0.04)
  const sf = sampleTrackAt(0.04);
  const gantry = new THREE.Group();
  const sfMat = frameToMatrix(sf, 0, new THREE.Matrix4());
  gantry.applyMatrix4(sfMat);

  const halfW = sf.width * 0.5 + 1.2;
  const pillarGeom = new THREE.BoxGeometry(1.8, 13.5, 2.2);
  const pL = new THREE.Mesh(pillarGeom, timberMat);
  const pR = new THREE.Mesh(pillarGeom, timberMat);
  pL.position.set(-halfW, 6.75, 0);
  pR.position.set(halfW, 6.75, 0);

  const beamGeom = new THREE.BoxGeometry(halfW * 2 + 3.2, 1.9, 1.8);
  const beam = new THREE.Mesh(beamGeom, stoneWallMat);
  beam.position.set(0, 12.6, 0);

  const trimGeom = new THREE.BoxGeometry(halfW * 2 + 0.6, 0.36, 2.05);
  const trim = new THREE.Mesh(trimGeom, lampMat);
  trim.position.set(0, 11.7, 0);

  const checkerGeom = new THREE.PlaneGeometry(sf.width * 0.86, 4.4);
  checkerGeom.rotateX(-Math.PI * 0.5);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: tex.checker,
    roughness: 0.78,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const checkerMesh = new THREE.Mesh(checkerGeom, checkerMat);
  checkerMesh.position.set(0, 0.06, 0);
  checkerMesh.receiveShadow = true;
  pL.castShadow = true;
  pR.castShadow = true;
  beam.castShadow = true;
  pL.receiveShadow = true;
  pR.receiveShadow = true;
  beam.receiveShadow = true;

  gantry.add(pL, pR, beam, trim, checkerMesh);
  group.add(gantry);
  disposables.push(pillarGeom, beamGeom, trimGeom, checkerGeom, checkerMat);

  // 7. Animated Glowing Amber-Cyan Boost Pads (including chained cliff-overlook pads!)
  const boostShaderMat = new THREE.ShaderMaterial({
    vertexShader: GRANITE_BOOST_VERT,
    fragmentShader: GRANITE_BOOST_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.15 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  disposables.push(boostShaderMat);

  const activePads = getActiveBoostPads();
  for (const pad of activePads) {
    const pf = sampleTrackAt(pad.t);
    const sp = getTrackSplitProfileAt(pad.t);
    const padY = sp ? (pad.lateralCenter >= 0 ? sp.upperY : sp.lowerY) : 0;
    const padGeom = new THREE.PlaneGeometry(pad.widthMeters, pad.lengthMeters, 1, 8);
    padGeom.rotateX(-Math.PI * 0.5);
    const pm = new THREE.Mesh(padGeom, boostShaderMat);
    const m = frameToMatrix(pf, padY + 0.1, new THREE.Matrix4());
    _s.set(1, 1, 1);
    pm.position.set(
      pf.position.x + pf.binormal.x * pad.lateralCenter + pf.normal.x * (padY + 0.1),
      pf.position.y + pf.binormal.y * pad.lateralCenter + pf.normal.y * (padY + 0.1),
      pf.position.z + pf.binormal.z * pad.lateralCenter + pf.normal.z * (padY + 0.1)
    );
    _m4.copy(m);
    _q.setFromRotationMatrix(_m4);
    pm.quaternion.copy(_q);
    pm.renderOrder = 2;
    group.add(pm);
    disposables.push(padGeom);
  }

  return {
    group,
    emissiveMaterials: [],
    animatedCrystals: [],
    update: (time: number) => {
      boostShaderMat.uniforms.uTime.value = time;
      forkSign.rotation.y = time * 1.4;
      forkSign.position.y =
        forkFrame.position.y + forkFrame.normal.y * (5.2 + Math.sin(time * 2.4) * 0.35);
      if (dynamicTunnelLight && tunnelFocus && tunnelLampPositions.length > 0) {
        let bestIdx = 0;
        let bestD2 = Infinity;
        for (let i = 0; i < tunnelLampPositions.length; i++) {
          const lp = tunnelLampPositions[i];
          const dx = lp.x - tunnelFocus.x;
          const dy = lp.y - tunnelFocus.y;
          const dz = lp.z - tunnelFocus.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = i;
          }
        }
        dynamicTunnelLight.position.copy(tunnelLampPositions[bestIdx]);
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
