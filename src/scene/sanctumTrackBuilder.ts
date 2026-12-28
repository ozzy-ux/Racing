import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';
import { buildNormalMapCanvas } from './granitePbrMaps';
import { SANCTUM_FOG_COLOR, SANCTUM_FOG_DENSITY } from './sanctumSky';
import {
  getActiveBoostPads,
  getActiveTrackGap,
  getTrackMetadata,
  getTrackSurfaceOffsetAt,
  isInTrackGap,
  isSanctumGuardedWallAt,
  isSanctumLagoonCausewayAt,
  sampleTrackArray,
  sampleTrackAt,
  TrackFrame,
} from './trackMath';

export const SANCTUM_AQUEDUCT_T_START = 0.11;
export const SANCTUM_AQUEDUCT_T_END = 0.36;

export interface SanctumTrackResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const BOOST_PAD_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BOOST_PAD_FRAG = `
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 gUv = vec2(floor(vUv.x * 26.0) / 26.0, floor(vUv.y * 44.0) / 44.0);
    float cx = abs(gUv.x - 0.5) * 2.0;
    float edge = smoothstep(0.98, 0.84, cx);
    float endFade = smoothstep(0.0, 0.11, vUv.y) * smoothstep(1.0, 0.89, vUv.y);

    // +cx pushes center peak ahead (+v) so chevrons form forward-pointing '^' arrows
    float scroll = fract(gUv.y * 3.5 - uTime * 2.9 + cx * 0.58);
    float band = smoothstep(0.16, 0.34, scroll) * smoothstep(0.84, 0.60, scroll);
    float trail = smoothstep(0.0, 0.65, scroll) * 0.32;
    float pulse = 0.88 + 0.12 * sin(uTime * 6.8 - vUv.y * 10.5);

    // Linear-space tuned turquoise/gold glow for ACES tone mapping parity
    vec3 deepTeal = vec3(0.015, 0.14, 0.22);
    vec3 aqua = vec3(0.06, 0.78, 0.92);
    vec3 gold = vec3(1.55, 1.02, 0.14);
    vec3 col = mix(deepTeal, mix(aqua, gold, band * 0.74), max(trail, band)) * pulse;

    float rim = smoothstep(0.76, 0.94, cx);
    col = mix(col, vec3(1.65, 1.38, 0.62), rim * 0.85);
    gl_FragColor = vec4(col, edge * endFade * 0.96);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CANAL_WATER_VERT = `
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CANAL_WATER_FRAG = `
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vFogDepth;

  void main() {
    float ripple1 = sin(vUv.y * 18.0 - uTime * 3.6 + sin(vUv.x * 8.0) * 1.2) * 0.5 + 0.5;
    float ripple2 = sin(vUv.y * 31.0 - uTime * 4.8 + vUv.x * 10.0) * 0.5 + 0.5;
    float streak = smoothstep(0.72, 0.95, ripple1 * 0.6 + ripple2 * 0.4);
    float edgeFoam = smoothstep(0.18, 0.0, abs(vUv.x - 0.5) - 0.34);

    // Linear-space turquoise matching the caldera lagoon
    vec3 deep = vec3(0.02, 0.32, 0.62);
    vec3 shallow = vec3(0.08, 0.66, 0.84);
    vec3 col = mix(deep, shallow, ripple1 * 0.5 + 0.25);
    col = mix(col, vec3(0.95, 1.02, 1.08), max(streak * 0.45, edgeFoam * 0.42));

    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.94);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createChevronTexture(direction: 'left' | 'right'): HTMLCanvasElement {
  const chevC = document.createElement('canvas');
  chevC.width = 512;
  chevC.height = 128;
  const vctx = chevC.getContext('2d')!;
  vctx.fillStyle = '#472c21';
  vctx.fillRect(0, 0, 512, 128);

  // Subtle wood grain streaks
  vctx.fillStyle = 'rgba(255, 224, 178, 0.06)';
  for (let y = 14; y < 120; y += 16) {
    vctx.fillRect(10, y, 492, 4);
  }

  vctx.strokeStyle = '#d4a35d';
  vctx.lineWidth = 10;
  vctx.strokeRect(5, 5, 502, 118);

  // Coral & teal accent corner rivets
  const rivets: Array<[number, number, string]> = [
    [18, 18, '#29b6d1'],
    [494, 18, '#29b6d1'],
    [18, 110, '#ef5f4a'],
    [494, 110, '#ef5f4a'],
  ];
  for (const [rx, ry, rcol] of rivets) {
    vctx.fillStyle = rcol;
    vctx.fillRect(rx - 6, ry - 6, 12, 12);
  }

  vctx.save();
  if (direction === 'right') {
    vctx.translate(512, 0);
    vctx.scale(-1, 1);
  }
  vctx.fillStyle = '#fff1c9';
  for (let k = 0; k < 5; k++) {
    const cx = 64 + k * 88;
    vctx.beginPath();
    vctx.moveTo(cx + 32, 24);
    vctx.lineTo(cx, 64);
    vctx.lineTo(cx + 32, 104);
    vctx.lineTo(cx + 60, 104);
    vctx.lineTo(cx + 28, 64);
    vctx.lineTo(cx + 60, 24);
    vctx.closePath();
    vctx.fill();
  }
  vctx.restore();
  return chevC;
}

function createSanctumRoadTextures(maxAnisotropy: number) {
  const size = 1024;
  const rand = createSeededRandom(4091);

  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const ctx = rc.getContext('2d')!;

  const rgc = document.createElement('canvas');
  rgc.width = size;
  rgc.height = size;
  const rctx = rgc.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;

  // Base mortar bed (warm sunlit sandstone-taupe grout)
  ctx.fillStyle = '#92795e';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(236,236,236)';
  rctx.fillRect(0, 0, size, size);
  bctx.fillStyle = 'rgb(70,70,70)';
  bctx.fillRect(0, 0, size, size);

  // Sunlit sandstone flagstones arranged in staggered rows (clean speed rhythm + low visual noise)
  const rows = 8;
  const rowH = size / rows;
  const pad = 7;

  const drawRoundedSlab = (
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    rad: number
  ) => {
    const r = Math.min(rad, w * 0.22, h * 0.22);
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  };

  for (let row = 0; row < rows; row++) {
    const cols = 4;
    const colW = (size - 168) / cols;
    const offset = row % 2 === 0 ? 0 : colW * 0.45;
    for (let col = -1; col <= cols; col++) {
      const sx = 84 + col * colW + offset + pad;
      const sy = row * rowH + pad;
      const sw = colW - pad * 2 + (rand() - 0.5) * 6;
      const sh = rowH - pad * 2;
      if (sx + sw < 64 || sx > size - 64) continue;

      const warmShift = (rand() - 0.5) * 18;
      const rCol = Math.min(255, Math.round(234 + warmShift));
      const gCol = Math.min(255, Math.round(209 + warmShift * 0.85));
      const bCol = Math.min(255, Math.round(166 + warmShift * 0.65));

      drawRoundedSlab(ctx, sx, sy, sw, sh, 16);
      ctx.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 246, 224, 0.34)';
      ctx.lineWidth = 4;
      ctx.stroke();

      const rv = Math.round(174 + (rand() - 0.5) * 26);
      drawRoundedSlab(rctx, sx, sy, sw, sh, 16);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fill();

      const bv = Math.round(184 + (rand() - 0.5) * 26);
      drawRoundedSlab(bctx, sx, sy, sw, sh, 16);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fill();

      if ((row + col + 4) % 5 === 0 && sx > 140 && sx + sw < size - 140) {
        const gx = sx + sw * 0.5;
        const gy = sy + sh * 0.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(138, 102, 62, 0.55)';
        ctx.fillStyle = 'rgba(138, 102, 62, 0.25)';
        ctx.lineWidth = 5;
        ctx.strokeRect(gx - 34, gy - 20, 68, 40);
        ctx.fillRect(gx - 18, gy - 10, 12, 12);
        ctx.fillRect(gx + 6, gy - 10, 12, 12);
        ctx.fillRect(gx - 22, gy + 8, 44, 6);
        ctx.restore();

        bctx.save();
        bctx.strokeStyle = 'rgb(112,112,112)';
        bctx.lineWidth = 5;
        bctx.strokeRect(gx - 34, gy - 20, 68, 40);
        bctx.restore();
      }
    }
  }

  for (let i = 0; i < 16000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const light = rand() > 0.45;
    ctx.fillStyle = light
      ? `rgba(255, 248, 228, ${(0.05 + rand() * 0.08).toFixed(3)})`
      : `rgba(116, 86, 56, ${(0.04 + rand() * 0.08).toFixed(3)})`;
    const s = rand() < 0.7 ? 2 : 3;
    ctx.fillRect(x, y, s, s);
  }

  // Soft mossy grass strips creeping gently over outer stone shoulders
  const leftGrass = ctx.createLinearGradient(0, 0, 148, 0);
  leftGrass.addColorStop(0.0, 'rgba(98, 166, 62, 0.92)');
  leftGrass.addColorStop(0.55, 'rgba(132, 188, 72, 0.65)');
  leftGrass.addColorStop(1.0, 'rgba(132, 188, 72, 0.0)');
  ctx.fillStyle = leftGrass;
  ctx.fillRect(0, 0, 148, size);

  const rightGrass = ctx.createLinearGradient(size, 0, size - 148, 0);
  rightGrass.addColorStop(0.0, 'rgba(98, 166, 62, 0.92)');
  rightGrass.addColorStop(0.55, 'rgba(132, 188, 72, 0.65)');
  rightGrass.addColorStop(1.0, 'rgba(132, 188, 72, 0.0)');
  ctx.fillStyle = rightGrass;
  ctx.fillRect(size - 148, 0, 148, size);

  // Colorful painted coral / turquoise / gold / plum temple edge curbs
  const curbColors = ['#ef5f4a', '#29b6d1', '#f4c145', '#d95d94'];
  const curbSegs = 8;
  const curbSegH = size / curbSegs;
  const curbW = 46;
  for (let i = 0; i < curbSegs; i++) {
    ctx.fillStyle = curbColors[i % curbColors.length];
    ctx.fillRect(0, i * curbSegH, curbW, curbSegH);
    ctx.fillStyle = curbColors[(i + 2) % curbColors.length];
    ctx.fillRect(size - curbW, i * curbSegH, curbW, curbSegH);

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(curbW - 8, i * curbSegH, 6, curbSegH);
    ctx.fillRect(size - curbW + 2, i * curbSegH, 6, curbSegH);
    ctx.fillStyle = 'rgba(40,28,20,0.3)';
    ctx.fillRect(0, i * curbSegH, curbW, 4);
    ctx.fillRect(size - curbW, i * curbSegH, curbW, 4);

    bctx.fillStyle = 'rgb(220,220,220)';
    bctx.fillRect(0, i * curbSegH + 3, curbW, curbSegH - 6);
    bctx.fillRect(size - curbW, i * curbSegH + 3, curbW, curbSegH - 6);
  }

  // Soft worn golden-cream dashed center guide
  ctx.fillStyle = 'rgba(255, 245, 214, 0.56)';
  for (let y = 32; y < size; y += 256) {
    ctx.fillRect(size * 0.5 - 10, y, 20, 128);
  }

  // Checkered Start/Finish temple strip
  const cc = document.createElement('canvas');
  cc.width = 512;
  cc.height = 128;
  const cctx = cc.getContext('2d')!;
  const cols = 16;
  const cRows = 4;
  const cw = cc.width / cols;
  const ch = cc.height / cRows;
  for (let r = 0; r < cRows; r++) {
    for (let c = 0; c < cols; c++) {
      cctx.fillStyle = (r + c) % 2 === 0 ? '#fff5df' : '#2d2438';
      cctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  cctx.fillStyle = '#29b6d1';
  cctx.fillRect(0, 0, cc.width, 8);
  cctx.fillRect(0, cc.height - 8, cc.width, 8);

  // Carved sandstone block texture for deck underside & parapet walls
  const wc = document.createElement('canvas');
  wc.width = 512;
  wc.height = 256;
  const wctx = wc.getContext('2d')!;
  wctx.fillStyle = '#b98f66';
  wctx.fillRect(0, 0, 512, 256);
  for (let r = 0; r < 4; r++) {
    const off = (r % 2) * 64;
    for (let c = -1; c < 5; c++) {
      const bx = c * 128 + off;
      const by = r * 64;
      const shade = Math.round((rand() - 0.5) * 18);
      wctx.fillStyle = `rgb(${205 + shade}, ${166 + shade}, ${124 + shade})`;
      wctx.fillRect(bx + 4, by + 4, 120, 56);
      wctx.fillStyle = 'rgba(255, 245, 222, 0.2)';
      wctx.fillRect(bx + 4, by + 4, 120, 6);
      wctx.fillStyle = 'rgba(65, 42, 28, 0.25)';
      wctx.fillRect(bx + 4, by + 54, 120, 6);
    }
  }
  // Subtle turquoise carved mosaic frieze stripe along middle of wall
  wctx.fillStyle = '#27a9c2';
  wctx.fillRect(0, 118, 512, 20);
  wctx.fillStyle = '#f4c145';
  for (let x = 8; x < 512; x += 48) {
    wctx.fillRect(x, 122, 22, 12);
  }

  // Carved temple frieze banner texture for Sun Gate header
  const fc = document.createElement('canvas');
  fc.width = 512;
  fc.height = 128;
  const fctx = fc.getContext('2d')!;
  fctx.fillStyle = '#e6cda2';
  fctx.fillRect(0, 0, 512, 128);
  fctx.fillStyle = '#ef5f4a';
  fctx.fillRect(0, 0, 512, 20);
  fctx.fillRect(0, 108, 512, 20);
  fctx.fillStyle = '#26b5ce';
  for (let x = 12; x < 512; x += 38) {
    fctx.fillRect(x, 28, 22, 72);
    fctx.fillStyle = '#f4c145';
    fctx.fillRect(x + 6, 48, 10, 32);
    fctx.fillStyle = '#26b5ce';
  }
  // Center sun emblem medallion
  fctx.fillStyle = '#3b2820';
  fctx.fillRect(204, 24, 104, 80);
  fctx.fillStyle = '#f4c145';
  fctx.beginPath();
  fctx.arc(256, 64, 28, 0, Math.PI * 2);
  fctx.fill();
  fctx.fillStyle = '#fff5cf';
  fctx.beginPath();
  fctx.arc(256, 64, 16, 0, Math.PI * 2);
  fctx.fill();

  const aniso = Math.max(1, Math.min(16, maxAnisotropy));
  const setupTex = (canvas: HTMLCanvasElement, isColor: boolean, wrapS: THREE.Wrapping, wrapT: THREE.Wrapping) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = wrapS;
    tex.wrapT = wrapT;
    tex.anisotropy = aniso;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    roadMap: setupTex(rc, true, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    roadRoughness: setupTex(rgc, false, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    roadNormal: setupTex(buildNormalMapCanvas(bc, 2.4), false, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    checker: setupTex(cc, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
    chevronLeft: setupTex(createChevronTexture('left'), true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
    chevronRight: setupTex(createChevronTexture('right'), true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
    wallAshlar: setupTex(wc, true, THREE.RepeatWrapping, THREE.RepeatWrapping),
    frieze: setupTex(fc, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
  };
}

function createHaloSpriteTexture(): THREE.CanvasTexture {
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 64;
  haloCanvas.height = 64;
  const hctx = haloCanvas.getContext('2d')!;
  const hgrad = hctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  hgrad.addColorStop(0.0, 'rgba(255, 240, 170, 0.95)');
  hgrad.addColorStop(0.35, 'rgba(255, 168, 52, 0.48)');
  hgrad.addColorStop(1.0, 'rgba(255, 120, 20, 0.0)');
  hctx.fillStyle = hgrad;
  hctx.fillRect(0, 0, 64, 64);
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

export function buildSanctumTrack(maxAnisotropy: number, isMobile = false): SanctumTrackResult {
  const group = new THREE.Group();
  group.name = 'SunstoneSanctumTrack';
  const disposables: Array<{ dispose: () => void }> = [];

  const meta = getTrackMetadata('sanctum');
  const SEGMENTS = isMobile ? 520 : 760;
  const CROSS_SEGS = isMobile ? 4 : 6;
  const frames = sampleTrackArray(SEGMENTS);
  const tex = createSanctumRoadTextures(maxAnisotropy);
  disposables.push(
    tex.roadMap,
    tex.roadRoughness,
    tex.roadNormal,
    tex.checker,
    tex.chevronLeft,
    tex.chevronRight,
    tex.wallAshlar,
    tex.frieze
  );

  const isGapSeg = (i: number): boolean => isInTrackGap((i + 0.5) / SEGMENTS);
  const tileLenMeters = 24;
  const totalV = meta.totalLengthMeters / tileLenMeters;

  // --- Main carved sandstone flagstone deck ---
  const roadPos: number[] = [];
  const roadUvs: number[] = [];
  const roadIdx: number[] = [];
  const cols = CROSS_SEGS + 1;

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const v = (i / SEGMENTS) * totalV;
    const halfW = f.width * 0.5;
    const surfOff = getTrackSurfaceOffsetAt(f.t, 0);
    for (let c = 0; c <= CROSS_SEGS; c++) {
      const u = c / CROSS_SEGS;
      const lat = (u - 0.5) * 2 * halfW;
      roadPos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * surfOff,
        f.position.y + f.binormal.y * lat + f.normal.y * surfOff,
        f.position.z + f.binormal.z * lat + f.normal.z * surfOff
      );
      roadUvs.push(u, v);
    }
    if (i < SEGMENTS && !isGapSeg(i)) {
      const base = i * cols;
      for (let c = 0; c < CROSS_SEGS; c++) {
        const a = base + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        roadIdx.push(a, b, d, b, e, d);
      }
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const roadMat = new THREE.MeshStandardMaterial({
    map: tex.roadMap,
    normalMap: tex.roadNormal,
    normalScale: new THREE.Vector2(1.08, 1.08),
    roughnessMap: tex.roadRoughness,
    roughness: 0.96,
    metalness: 0.04,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // --- Thick carved sandstone underside deck hull ---
  const hullPos: number[] = [];
  const hullUvs: number[] = [];
  const hullIdx: number[] = [];
  const deckDepth = 3.4;
  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const halfW = f.width * 0.5 + 0.55;
    const surfOff = getTrackSurfaceOffsetAt(f.t, 0);
    const vU = (i / SEGMENTS) * (meta.totalLengthMeters / 16);
    const ring: Array<[number, number, number]> = [
      [-halfW, surfOff, 1],
      [-halfW * 0.94, surfOff - deckDepth, 0],
      [halfW * 0.94, surfOff - deckDepth, 0],
      [halfW, surfOff, 1],
    ];
    for (const [lat, up, uvY] of ring) {
      hullPos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * up,
        f.position.y + f.binormal.y * lat + f.normal.y * up,
        f.position.z + f.binormal.z * lat + f.normal.z * up
      );
      hullUvs.push(vU, uvY);
    }
    if (i < SEGMENTS && !isGapSeg(i)) {
      const a = i * 4;
      const b = (i + 1) * 4;
      hullIdx.push(a, b, a + 1, a + 1, b, b + 1);
      hullIdx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      hullIdx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
    }
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hullUvs, 2));
  hullGeo.setIndex(hullIdx);
  hullGeo.computeVertexNormals();
  const hullMat = new THREE.MeshStandardMaterial({
    map: tex.wallAshlar,
    color: 0xe6d4be,
    roughness: 0.9,
    metalness: 0.02,
  });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);
  disposables.push(hullGeo, hullMat);

  // --- Guarded low mossy temple parapet walls (ashlar textured + coping caps) ---
  const wallGeo = new THREE.BoxGeometry(1.18, 1.38, 1.0);
  const wallCapGeo = new THREE.BoxGeometry(1.42, 0.36, 1.0);
  const wallMat = new THREE.MeshStandardMaterial({
    map: tex.wallAshlar,
    roughness: 0.88,
    metalness: 0.02,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x6ab44a,
    roughness: 0.86,
    metalness: 0.0,
    flatShading: true,
  });

  const wallMatrices: THREE.Matrix4[] = [];
  const capMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const _basis = new THREE.Matrix4();
  const _xAxis = new THREE.Vector3();
  const _yAxis = new THREE.Vector3();
  const _zAxis = new THREE.Vector3();

  const wallStride = isMobile ? 3 : 2;
  for (let i = 0; i < SEGMENTS; i += wallStride) {
    const f = frames[i];
    if (!isSanctumGuardedWallAt(f.t)) continue;
    const fNext = frames[(i + wallStride) % SEGMENTS];
    const segLen = Math.hypot(
      fNext.position.x - f.position.x,
      fNext.position.y - f.position.y,
      fNext.position.z - f.position.z
    );
    const halfW = f.width * 0.5;
    _xAxis.set(f.binormal.x, f.binormal.y, f.binormal.z);
    _yAxis.set(f.normal.x, f.normal.y, f.normal.z);
    _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);

    for (const side of [-1, 1] as const) {
      const lat = side * (halfW + 0.54);
      dummy.position.set(
        f.position.x + f.binormal.x * lat + f.normal.x * 0.69,
        f.position.y + f.binormal.y * lat + f.normal.y * 0.69,
        f.position.z + f.binormal.z * lat + f.normal.z * 0.69
      );
      dummy.quaternion.setFromRotationMatrix(_basis);
      dummy.scale.set(1, 1, segLen * 1.08);
      dummy.updateMatrix();
      wallMatrices.push(dummy.matrix.clone());

      dummy.position.addScaledVector(_yAxis, 0.8);
      dummy.updateMatrix();
      capMatrices.push(dummy.matrix.clone());
    }
  }

  if (wallMatrices.length > 0) {
    const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, wallMatrices.length);
    const capInst = new THREE.InstancedMesh(wallCapGeo, capMat, capMatrices.length);
    for (let i = 0; i < wallMatrices.length; i++) {
      wallInst.setMatrixAt(i, wallMatrices[i]);
      capInst.setMatrixAt(i, capMatrices[i]);
    }
    wallInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    wallInst.computeBoundingSphere();
    capInst.computeBoundingSphere();
    wallInst.castShadow = true;
    wallInst.receiveShadow = true;
    capInst.receiveShadow = true;
    group.add(wallInst, capInst);
  }
  disposables.push(wallGeo, wallCapGeo, wallMat, capMat);

  // --- Carved Stone Aqueduct Trough + Turquoise Flowing Water Channel (Sector 2) ---
  const canalPos: number[] = [];
  const canalUvs: number[] = [];
  const canalIdx: number[] = [];
  const troughPos: number[] = [];
  const troughIdx: number[] = [];
  const buttressFrames: TrackFrame[] = [];
  let canalCount = 0;

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    if (f.t < SANCTUM_AQUEDUCT_T_START || f.t > SANCTUM_AQUEDUCT_T_END) continue;

    const innerLat = f.width * 0.5 + 1.1;
    const outerLat = f.width * 0.5 + 3.65;
    const waterY = 0.28;
    canalPos.push(
      f.position.x + f.binormal.x * innerLat + f.normal.x * waterY,
      f.position.y + f.binormal.y * innerLat + f.normal.y * waterY,
      f.position.z + f.binormal.z * innerLat + f.normal.z * waterY,
      f.position.x + f.binormal.x * outerLat + f.normal.x * waterY,
      f.position.y + f.binormal.y * outerLat + f.normal.y * waterY,
      f.position.z + f.binormal.z * outerLat + f.normal.z * waterY
    );
    canalUvs.push(0, canalCount * 0.35, 1, canalCount * 0.35);

    // 6-point cross section for carved stone trough bed + outer lip wall + underside
    const outerWallEdge = outerLat + 0.85;
    const bedY = -0.78;
    const underY = -3.4;
    const topLipY = 1.08;
    const sec: Array<[number, number]> = [
      [innerLat - 0.15, underY],
      [outerWallEdge - 0.15, underY],
      [outerWallEdge, topLipY],
      [outerLat - 0.05, topLipY],
      [outerLat - 0.05, bedY],
      [innerLat - 0.15, bedY],
    ];
    for (const [lat, up] of sec) {
      troughPos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * up,
        f.position.y + f.binormal.y * lat + f.normal.y * up,
        f.position.z + f.binormal.z * lat + f.normal.z * up
      );
    }

    if (canalCount > 0) {
      const a = (canalCount - 1) * 2;
      canalIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);

      const ta = (canalCount - 1) * 6;
      const tb = canalCount * 6;
      for (let s = 0; s < 5; s++) {
        troughIdx.push(ta + s, tb + s, ta + s + 1, ta + s + 1, tb + s, tb + s + 1);
      }
      // Close inner underside wall back to road deck hull
      troughIdx.push(ta + 5, tb + 5, ta, ta, tb + 5, tb);
    }
    if (canalCount % 10 === 0) buttressFrames.push(f);
    canalCount++;
  }

  const canalUniforms = {
    uTime: { value: 0 },
    uFogColor: { value: new THREE.Color(SANCTUM_FOG_COLOR) },
    uFogDensity: { value: SANCTUM_FOG_DENSITY },
  };
  const canalMat = new THREE.ShaderMaterial({
    vertexShader: CANAL_WATER_VERT,
    fragmentShader: CANAL_WATER_FRAG,
    uniforms: canalUniforms,
    transparent: true,
    side: THREE.DoubleSide,
  });
  const troughMat = new THREE.MeshStandardMaterial({
    color: 0xc9a882,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  if (canalIdx.length > 0) {
    const canalGeo = new THREE.BufferGeometry();
    canalGeo.setAttribute('position', new THREE.Float32BufferAttribute(canalPos, 3));
    canalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(canalUvs, 2));
    canalGeo.setIndex(canalIdx);
    canalGeo.computeVertexNormals();
    const canalMesh = new THREE.Mesh(canalGeo, canalMat);
    group.add(canalMesh);

    const troughGeo = new THREE.BufferGeometry();
    troughGeo.setAttribute('position', new THREE.Float32BufferAttribute(troughPos, 3));
    troughGeo.setIndex(troughIdx);
    troughGeo.computeVertexNormals();
    const troughMesh = new THREE.Mesh(troughGeo, troughMat);
    troughMesh.castShadow = true;
    troughMesh.receiveShadow = true;
    group.add(troughMesh);
    disposables.push(canalGeo, troughGeo);
  }
  disposables.push(canalMat, troughMat);

  // Carved stone buttress corbels & mossy coping finials along outer aqueduct edge
  if (buttressFrames.length > 0) {
    const buttressGeo = new THREE.BoxGeometry(1.15, 2.2, 1.35);
    const buttressMat = new THREE.MeshStandardMaterial({ color: 0xb58d64, roughness: 0.88, flatShading: true });
    const buttressInst = new THREE.InstancedMesh(buttressGeo, buttressMat, buttressFrames.length);
    const copingGeo = new THREE.BoxGeometry(1.28, 0.45, 1.48);
    const copingInst = new THREE.InstancedMesh(copingGeo, capMat, buttressFrames.length);
    for (let i = 0; i < buttressFrames.length; i++) {
      const f = buttressFrames[i];
      const lat = f.width * 0.5 + 4.35;
      _xAxis.set(f.binormal.x, f.binormal.y, f.binormal.z);
      _yAxis.set(f.normal.x, f.normal.y, f.normal.z);
      _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);

      dummy.position.set(
        f.position.x + f.binormal.x * lat + f.normal.x * -0.95,
        f.position.y + f.binormal.y * lat + f.normal.y * -0.95,
        f.position.z + f.binormal.z * lat + f.normal.z * -0.95
      );
      dummy.quaternion.setFromRotationMatrix(_basis);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      buttressInst.setMatrixAt(i, dummy.matrix);

      dummy.position.addScaledVector(_yAxis, 2.15);
      dummy.updateMatrix();
      copingInst.setMatrixAt(i, dummy.matrix);
    }
    buttressInst.instanceMatrix.needsUpdate = true;
    copingInst.instanceMatrix.needsUpdate = true;
    buttressInst.computeBoundingSphere();
    copingInst.computeBoundingSphere();
    buttressInst.castShadow = true;
    group.add(buttressInst, copingInst);
    disposables.push(buttressGeo, buttressMat, copingGeo);
  }

  // --- Direction-accurate carved wooden chevron corner boards on high-curvature turns ---
  const chevGeo = new THREE.BoxGeometry(6.8, 2.35, 0.45);
  const chevPostGeo = new THREE.BoxGeometry(0.55, 3.8, 0.55);
  const chevLeftMat = new THREE.MeshStandardMaterial({
    map: tex.chevronLeft,
    roughness: 0.72,
    metalness: 0.04,
  });
  const chevRightMat = new THREE.MeshStandardMaterial({
    map: tex.chevronRight,
    roughness: 0.72,
    metalness: 0.04,
  });
  const chevPostMat = new THREE.MeshStandardMaterial({
    color: 0xd4a35d,
    roughness: 0.8,
    metalness: 0.02,
    flatShading: true,
  });
  const chevLeftList: Array<{ f: TrackFrame; side: -1 | 1 }> = [];
  const chevRightList: Array<{ f: TrackFrame; side: -1 | 1 }> = [];
  for (let i = 0; i < SEGMENTS; i += 14) {
    const f = frames[i];
    if (isSanctumLagoonCausewayAt(f.t) || Math.abs(f.curvature) < 0.008) continue;
    const isRightTurn = f.curvature > 0;
    const outerSide: -1 | 1 = isRightTurn ? -1 : 1;
    // Skip right outer edge where aqueduct canal sits so boards stay clear of water trough
    if (outerSide === 1 && f.t >= SANCTUM_AQUEDUCT_T_START && f.t <= SANCTUM_AQUEDUCT_T_END) continue;
    if (isRightTurn) {
      chevRightList.push({ f, side: outerSide });
    } else {
      chevLeftList.push({ f, side: outerSide });
    }
  }

  const buildChevronBatch = (
    list: Array<{ f: TrackFrame; side: -1 | 1 }>,
    mat: THREE.MeshStandardMaterial
  ) => {
    if (list.length === 0) return;
    const chevInst = new THREE.InstancedMesh(chevGeo, mat, list.length);
    const postInst = new THREE.InstancedMesh(chevPostGeo, chevPostMat, list.length * 2);
    for (let i = 0; i < list.length; i++) {
      const { f, side } = list[i];
      const lat = side * (f.width * 0.5 + 1.55);
      _xAxis.set(f.binormal.x, f.binormal.y, f.binormal.z);
      _yAxis.set(f.normal.x, f.normal.y, f.normal.z);
      _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);

      dummy.position.set(
        f.position.x + f.binormal.x * lat + f.normal.x * 2.55,
        f.position.y + f.binormal.y * lat + f.normal.y * 2.55,
        f.position.z + f.binormal.z * lat + f.normal.z * 2.55
      );
      dummy.quaternion.setFromRotationMatrix(_basis);
      dummy.rotateY(side > 0 ? -Math.PI * 0.36 : Math.PI * 0.36);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevInst.setMatrixAt(i, dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const px = p === 0 ? -3.05 : 3.05;
        dummy.translateX(px);
        dummy.translateY(-0.65);
        dummy.updateMatrix();
        postInst.setMatrixAt(i * 2 + p, dummy.matrix);
        dummy.translateY(0.65);
        dummy.translateX(-px);
      }
    }
    chevInst.instanceMatrix.needsUpdate = true;
    postInst.instanceMatrix.needsUpdate = true;
    chevInst.computeBoundingSphere();
    postInst.computeBoundingSphere();
    chevInst.castShadow = true;
    postInst.castShadow = true;
    group.add(chevInst, postInst);
  };

  buildChevronBatch(chevLeftList, chevLeftMat);
  buildChevronBatch(chevRightList, chevRightMat);
  disposables.push(chevGeo, chevPostGeo, chevLeftMat, chevRightMat, chevPostMat);

  // --- Composite Multi-Part Start / Finish Sun Gate Arch + checkered strip ---
  const finF = sampleTrackAt(0.04);
  const gateGroup = new THREE.Group();
  _xAxis.set(finF.binormal.x, finF.binormal.y, finF.binormal.z);
  _yAxis.set(finF.normal.x, finF.normal.y, finF.normal.z);
  _zAxis.set(-finF.tangent.x, -finF.tangent.y, -finF.tangent.z);
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  gateGroup.position.set(finF.position.x, finF.position.y, finF.position.z);
  gateGroup.quaternion.setFromRotationMatrix(_basis);

  const gateSpan = finF.width * 0.5 + 1.65;
  const plinthGeo = new THREE.BoxGeometry(4.4, 2.2, 4.4);
  const plinthTopGeo = new THREE.BoxGeometry(3.5, 1.0, 3.5);
  const pillarGeo = new THREE.BoxGeometry(2.8, 11.4, 2.8);
  const collarGeo = new THREE.BoxGeometry(3.45, 0.9, 3.45);
  const pilasterGeo = new THREE.BoxGeometry(3.1, 7.6, 0.85);
  const beamGeo = new THREE.BoxGeometry(gateSpan * 2 + 6.4, 2.8, 3.6);
  const friezeGeo = new THREE.BoxGeometry(gateSpan * 2 + 2.2, 2.35, 3.9);
  const roofLowerGeo = new THREE.BoxGeometry(gateSpan * 2 + 9.2, 1.15, 5.2);
  const roofUpperGeo = new THREE.BoxGeometry(gateSpan * 1.48, 1.65, 4.6);
  const mossCapGeo = new THREE.BoxGeometry(gateSpan * 1.32, 0.75, 4.9);
  const finialGeo = new THREE.ConeGeometry(1.15, 3.2, 4);
  const ringGeo = new THREE.TorusGeometry(2.85, 0.34, 6, 12);
  const crownGeo = new THREE.OctahedronGeometry(1.85, 0);
  const lanternCordGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 4);
  const lanternBodyGeo = new THREE.OctahedronGeometry(0.85, 0);

  const stoneMat = new THREE.MeshStandardMaterial({ map: tex.wallAshlar, color: 0xecd9bf, roughness: 0.86 });
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.58, flatShading: true });
  const coralMat = new THREE.MeshStandardMaterial({ color: 0xef5f4a, roughness: 0.62, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.35, metalness: 0.42, flatShading: true });
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x6db946, roughness: 0.88, flatShading: true });
  const friezeMat = new THREE.MeshStandardMaterial({ map: tex.frieze, roughness: 0.76, metalness: 0.05 });
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe48a,
    emissive: 0xff9a24,
    emissiveIntensity: 1.35,
    roughness: 0.3,
    flatShading: true,
  });

  const haloTex = createHaloSpriteTexture();
  const haloMat = new THREE.SpriteMaterial({
    map: haloTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.82,
  });

  const gateLanterns: Array<{ halo: THREE.Sprite; phase: number }> = [];
  for (const side of [-1, 1] as const) {
    const px = side * gateSpan;
    const plinth = new THREE.Mesh(plinthGeo, stoneMat);
    plinth.position.set(px, 1.1, 0);
    const plinthTop = new THREE.Mesh(plinthTopGeo, coralMat);
    plinthTop.position.set(px, 2.7, 0);
    const pillar = new THREE.Mesh(pillarGeo, stoneMat);
    pillar.position.set(px, 8.6, 0);
    const collarLow = new THREE.Mesh(collarGeo, tealMat);
    collarLow.position.set(px, 4.4, 0);
    const collarMid = new THREE.Mesh(collarGeo, goldMat);
    collarMid.position.set(px, 8.6, 0);
    const collarHigh = new THREE.Mesh(collarGeo, tealMat);
    collarHigh.position.set(px, 12.8, 0);
    const pilaster = new THREE.Mesh(pilasterGeo, coralMat);
    pilaster.position.set(px, 8.6, 1.32);
    const pilasterBack = new THREE.Mesh(pilasterGeo, coralMat);
    pilasterBack.position.set(px, 8.6, -1.32);
    const roofFinial = new THREE.Mesh(finialGeo, goldMat);
    roofFinial.position.set(px * 1.16, 17.6, 0);
    roofFinial.rotation.y = Math.PI * 0.25;

    // Hanging temple lanterns framing inner roadway arch
    const lCord = new THREE.Mesh(lanternCordGeo, goldMat);
    lCord.position.set(side * (gateSpan - 3.6), 12.0, 0);
    const lBody = new THREE.Mesh(lanternBodyGeo, lanternGlowMat);
    lBody.position.set(side * (gateSpan - 3.6), 10.6, 0);
    const lHalo = new THREE.Sprite(haloMat);
    lHalo.position.copy(lBody.position);
    lHalo.scale.set(5.2, 5.2, 1);
    gateLanterns.push({ halo: lHalo, phase: side > 0 ? 1.5 : 0 });

    for (const part of [plinth, plinthTop, pillar, collarLow, collarMid, collarHigh, pilaster, pilasterBack, roofFinial]) {
      part.castShadow = true;
      part.receiveShadow = true;
    }
    gateGroup.add(plinth, plinthTop, pillar, collarLow, collarMid, collarHigh, pilaster, pilasterBack, roofFinial, lCord, lBody, lHalo);
  }

  const beam = new THREE.Mesh(beamGeo, coralMat);
  beam.position.set(0, 14.2, 0);
  const frieze = new THREE.Mesh(friezeGeo, friezeMat);
  frieze.position.set(0, 14.2, 0);
  const roofLower = new THREE.Mesh(roofLowerGeo, tealMat);
  roofLower.position.set(0, 16.05, 0);
  const roofUpper = new THREE.Mesh(roofUpperGeo, coralMat);
  roofUpper.position.set(0, 17.4, 0);
  const mossCap = new THREE.Mesh(mossCapGeo, mossMat);
  mossCap.position.set(0, 18.45, 0);

  const sunRing = new THREE.Mesh(ringGeo, goldMat);
  sunRing.position.set(0, 21.6, 0);
  const crown = new THREE.Mesh(crownGeo, lanternGlowMat);
  crown.position.set(0, 21.6, 0);
  const crownHalo = new THREE.Sprite(haloMat);
  crownHalo.position.copy(crown.position);
  crownHalo.scale.set(9.5, 9.5, 1);

  for (const part of [beam, frieze, roofLower, roofUpper, mossCap, sunRing]) {
    part.castShadow = true;
    part.receiveShadow = true;
  }
  gateGroup.add(beam, frieze, roofLower, roofUpper, mossCap, sunRing, crown, crownHalo);

  const checkerGeo = new THREE.PlaneGeometry(finF.width * 0.92, 5.2);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: tex.checker,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);
  checkerMesh.rotation.x = -Math.PI * 0.5;
  checkerMesh.position.y = 0.08;
  checkerMesh.receiveShadow = true;
  gateGroup.add(checkerMesh);
  group.add(gateGroup);
  disposables.push(
    plinthGeo, plinthTopGeo, pillarGeo, collarGeo, pilasterGeo, beamGeo, friezeGeo,
    roofLowerGeo, roofUpperGeo, mossCapGeo, finialGeo, ringGeo, crownGeo,
    lanternCordGeo, lanternBodyGeo, stoneMat, tealMat, coralMat, goldMat,
    mossMat, friezeMat, lanternGlowMat, checkerGeo, checkerMat
  );

  // --- Animated turquoise/gold Boost Pads ---
  const boostUniforms = { uTime: { value: 0 } };
  const boostMat = new THREE.ShaderMaterial({
    vertexShader: BOOST_PAD_VERT,
    fragmentShader: BOOST_PAD_FRAG,
    uniforms: boostUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const pads = getActiveBoostPads();
  for (const pad of pads) {
    const pf = sampleTrackAt(pad.t);
    const surfOff = getTrackSurfaceOffsetAt(pad.t, pad.lateralCenter);
    const padGeo = new THREE.PlaneGeometry(pad.widthMeters, pad.lengthMeters);
    const padMesh = new THREE.Mesh(padGeo, boostMat);
    _xAxis.set(pf.binormal.x, pf.binormal.y, pf.binormal.z);
    _yAxis.set(pf.normal.x, pf.normal.y, pf.normal.z);
    _zAxis.set(-pf.tangent.x, -pf.tangent.y, -pf.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);
    padMesh.position.set(
      pf.position.x + pf.binormal.x * pad.lateralCenter + pf.normal.x * (surfOff + 0.12),
      pf.position.y + pf.binormal.y * pad.lateralCenter + pf.normal.y * (surfOff + 0.12),
      pf.position.z + pf.binormal.z * pad.lateralCenter + pf.normal.z * (surfOff + 0.12)
    );
    padMesh.quaternion.setFromRotationMatrix(_basis);
    padMesh.rotateX(-Math.PI * 0.5);
    group.add(padMesh);
    disposables.push(padGeo);
  }
  disposables.push(boostMat);

  // --- Carved stone launch & landing marker pylons at the Waterfall Lagoon Jump ---
  const gap = getActiveTrackGap();
  const torchFlames: Array<{ mesh: THREE.Mesh; halo: THREE.Sprite; baseY: number; phase: number }> = [];
  if (gap) {
    const torchBaseGeo = new THREE.BoxGeometry(1.7, 1.4, 1.7);
    const torchShaftGeo = new THREE.CylinderGeometry(0.65, 0.92, 4.6, 7);
    const torchBowlGeo = new THREE.CylinderGeometry(1.18, 0.72, 0.9, 7);
    const flameGeo = new THREE.OctahedronGeometry(1.05, 0);
    const lipGeo = new THREE.BoxGeometry(1, 0.45, 1.6);

    const flameMat = new THREE.MeshStandardMaterial({
      color: 0xffd359,
      emissive: 0xff8b1f,
      emissiveIntensity: 1.3,
      roughness: 0.35,
      flatShading: true,
    });
    const landFlameMat = new THREE.MeshStandardMaterial({
      color: 0x7ef2ff,
      emissive: 0x19b9d6,
      emissiveIntensity: 1.15,
      roughness: 0.3,
      flatShading: true,
    });

    const addJumpMarkers = (tPos: number, isLaunch: boolean) => {
      const jf = sampleTrackAt(tPos);
      const jSurf = getTrackSurfaceOffsetAt(tPos, 0);
      // Glowing edge coping threshold bar
      const lip = new THREE.Mesh(lipGeo, isLaunch ? coralMat : tealMat);
      lip.scale.x = jf.width * 0.94;
      _xAxis.set(jf.binormal.x, jf.binormal.y, jf.binormal.z);
      _yAxis.set(jf.normal.x, jf.normal.y, jf.normal.z);
      _zAxis.set(-jf.tangent.x, -jf.tangent.y, -jf.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);
      lip.position.set(
        jf.position.x + jf.normal.x * (jSurf + 0.04),
        jf.position.y + jf.normal.y * (jSurf + 0.04),
        jf.position.z + jf.normal.z * (jSurf + 0.04)
      );
      lip.quaternion.setFromRotationMatrix(_basis);
      group.add(lip);

      for (const side of [-1, 1] as const) {
        const lat = side * (jf.width * 0.5 + 0.45);
        const pylon = new THREE.Group();
        pylon.position.set(
          jf.position.x + jf.binormal.x * lat + jf.normal.x * jSurf,
          jf.position.y + jf.binormal.y * lat + jf.normal.y * jSurf,
          jf.position.z + jf.binormal.z * lat + jf.normal.z * jSurf
        );
        const base = new THREE.Mesh(torchBaseGeo, stoneMat);
        base.position.y = 0.7;
        const shaft = new THREE.Mesh(torchShaftGeo, stoneMat);
        shaft.position.y = 3.5;
        const bowl = new THREE.Mesh(torchBowlGeo, isLaunch ? coralMat : tealMat);
        bowl.position.y = 6.0;
        base.castShadow = true;
        shaft.castShadow = true;
        bowl.castShadow = true;
        pylon.add(base, shaft, bowl);
        group.add(pylon);

        const fl = new THREE.Mesh(flameGeo, isLaunch ? flameMat : landFlameMat);
        fl.position.set(pylon.position.x, pylon.position.y + 7.2, pylon.position.z);
        const halo = new THREE.Sprite(haloMat);
        halo.position.copy(fl.position);
        halo.scale.set(isLaunch ? 5.8 : 4.6, isLaunch ? 5.8 : 4.6, 1);
        group.add(fl, halo);
        torchFlames.push({
          mesh: fl,
          halo,
          baseY: fl.position.y,
          phase: (side > 0 ? 1.4 : 0) + (isLaunch ? 0 : 2.3),
        });
      }
    };

    addJumpMarkers(gap.gapStartT, true);
    addJumpMarkers(gap.gapEndT, false);
    disposables.push(torchBaseGeo, torchShaftGeo, torchBowlGeo, flameGeo, lipGeo, flameMat, landFlameMat);
  }
  disposables.push(haloTex, haloMat);

  const crownBaseY = crown.position.y;

  return {
    group,
    update: (time: number) => {
      boostUniforms.uTime.value = time;
      canalUniforms.uTime.value = time;
      crown.position.y = crownBaseY + Math.sin(time * 2.1) * 0.42;
      crown.rotation.y = time * 1.1;
      sunRing.position.y = crown.position.y;
      sunRing.rotation.y = -time * 0.55;
      sunRing.rotation.z = Math.sin(time * 0.9) * 0.14;
      crownHalo.position.y = crown.position.y;

      for (let i = 0; i < gateLanterns.length; i++) {
        const gl = gateLanterns[i];
        const s = 5.0 + Math.sin(time * 7.5 + gl.phase) * 0.45;
        gl.halo.scale.set(s, s, 1);
      }
      for (let i = 0; i < torchFlames.length; i++) {
        const tf = torchFlames[i];
        const flick = 0.9 + Math.sin(time * 11.5 + tf.phase) * 0.12 + Math.sin(time * 19.3 + tf.phase * 2.1) * 0.07;
        tf.mesh.scale.set(flick * 0.92, 1.05 + (flick - 0.9) * 1.4, flick * 0.92);
        tf.mesh.position.y = tf.baseY + (flick - 0.95) * 0.4;
        tf.mesh.rotation.y = time * 2.4 + tf.phase;
        const hs = 5.2 * flick;
        tf.halo.scale.set(hs, hs, 1);
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
