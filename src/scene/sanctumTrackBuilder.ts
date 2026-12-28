import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';
import { buildNormalMapCanvas } from './granitePbrMaps';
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

    float scroll = fract(gUv.y * 3.0 - uTime * 2.5 - cx * 0.56);
    float band = smoothstep(0.18, 0.34, scroll) * smoothstep(0.84, 0.62, scroll);
    float trail = smoothstep(0.0, 0.65, scroll) * 0.35;

    vec3 deepTeal = vec3(0.04, 0.28, 0.36);
    vec3 aqua = vec3(0.16, 0.88, 0.9);
    vec3 gold = vec3(1.0, 0.82, 0.24);
    vec3 col = mix(deepTeal, mix(aqua, gold, band * 0.72), max(trail, band));

    float rim = smoothstep(0.76, 0.94, cx);
    col = mix(col, vec3(1.0, 0.94, 0.62), rim * 0.85);
    gl_FragColor = vec4(col, edge * 0.96);
  }
`;

const CANAL_WATER_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CANAL_WATER_FRAG = `
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    float ripple1 = sin(vUv.y * 18.0 - uTime * 3.6 + sin(vUv.x * 8.0) * 1.2) * 0.5 + 0.5;
    float ripple2 = sin(vUv.y * 31.0 - uTime * 4.8 + vUv.x * 10.0) * 0.5 + 0.5;
    float streak = smoothstep(0.72, 0.95, ripple1 * 0.6 + ripple2 * 0.4);
    float edgeFoam = smoothstep(0.18, 0.0, abs(vUv.x - 0.5) - 0.34);
    vec3 deep = vec3(0.08, 0.58, 0.86);
    vec3 shallow = vec3(0.24, 0.84, 0.96);
    vec3 col = mix(deep, shallow, ripple1 * 0.5 + 0.25);
    col = mix(col, vec3(0.92, 0.98, 1.0), max(streak * 0.48, edgeFoam * 0.45));
    gl_FragColor = vec4(col, 0.94);
  }
`;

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
    const colW = (size - 168) / cols; // leave clean shoulders for painted curbs & moss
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
      const topHi = `rgba(255, 246, 224, 0.34)`;

      drawRoundedSlab(ctx, sx, sy, sw, sh, 16);
      ctx.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      ctx.fill();

      // Subtle top bevel highlight
      ctx.strokeStyle = topHi;
      ctx.lineWidth = 4;
      ctx.stroke();

      // Roughness per flagstone (smooth warm limestone with gentle sheen in center)
      const rv = Math.round(176 + (rand() - 0.5) * 24);
      drawRoundedSlab(rctx, sx, sy, sw, sh, 16);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fill();

      // Raised slab height with subtle variance
      const bv = Math.round(184 + (rand() - 0.5) * 26);
      drawRoundedSlab(bctx, sx, sy, sw, sh, 16);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fill();

      // Occasional carved ancient glyph / temple stamp matching the concept art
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

  // Subtle fine stone grit speckles for tactile 1024px close-up sharpness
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

  // Colorful painted coral / turquoise / gold / plum temple edge curbs (exact visual signature!)
  const curbColors = ['#ef5f4a', '#29b6d1', '#f4c145', '#d95d94'];
  const curbSegs = 8;
  const curbSegH = size / curbSegs;
  const curbW = 46;
  for (let i = 0; i < curbSegs; i++) {
    ctx.fillStyle = curbColors[i % curbColors.length];
    ctx.fillRect(0, i * curbSegH, curbW, curbSegH);
    ctx.fillStyle = curbColors[(i + 2) % curbColors.length];
    ctx.fillRect(size - curbW, i * curbSegH, curbW, curbSegH);

    // Subtle curb block seam & top highlight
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

  // Soft worn golden-cream dashed center guide for clean racing sightlines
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

  // Carved wooden chevron sign texture (warm cream arrows on dark espresso wood)
  const chevC = document.createElement('canvas');
  chevC.width = 512;
  chevC.height = 128;
  const vctx = chevC.getContext('2d')!;
  vctx.fillStyle = '#472c21';
  vctx.fillRect(0, 0, 512, 128);
  vctx.strokeStyle = '#d4a35d';
  vctx.lineWidth = 10;
  vctx.strokeRect(5, 5, 502, 118);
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
    chevron: setupTex(chevC, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
  };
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
  disposables.push(tex.roadMap, tex.roadRoughness, tex.roadNormal, tex.checker, tex.chevron);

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
        // (b - a) = +binormal, (d - a) = +tangent, binormal × tangent = +normal (faces UP)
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
    normalScale: new THREE.Vector2(1.05, 1.05),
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
  const hullIdx: number[] = [];
  const deckDepth = 3.2;
  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const halfW = f.width * 0.5 + 0.55;
    const surfOff = getTrackSurfaceOffsetAt(f.t, 0);
    // 4 vertices per ring: top-L, bot-L, bot-R, top-R
    const ring: Array<[number, number]> = [
      [-halfW, surfOff],
      [-halfW * 0.94, surfOff - deckDepth],
      [halfW * 0.94, surfOff - deckDepth],
      [halfW, surfOff],
    ];
    for (const [lat, up] of ring) {
      hullPos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * up,
        f.position.y + f.binormal.y * lat + f.normal.y * up,
        f.position.z + f.binormal.z * lat + f.normal.z * up
      );
    }
    if (i < SEGMENTS && !isGapSeg(i)) {
      const a = i * 4;
      const b = (i + 1) * 4;
      // Left wall (outward -binormal)
      hullIdx.push(a, b, a + 1, a + 1, b, b + 1);
      // Bottom slab (outward -normal)
      hullIdx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      // Right wall (outward +binormal)
      hullIdx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
    }
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.setIndex(hullIdx);
  hullGeo.computeVertexNormals();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xb78b62,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);
  disposables.push(hullGeo, hullMat);

  // --- Guarded low mossy temple parapet walls (stop cleanly at open Lagoon Causeway!) ---
  const wallGeo = new THREE.BoxGeometry(1.15, 1.35, 1.0);
  const wallCapGeo = new THREE.BoxGeometry(1.36, 0.34, 1.0);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xc29e78,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x6ab44a,
    roughness: 0.88,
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
    // Right-handed basis: right × up = back (-tangent)
    _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);

    for (const side of [-1, 1] as const) {
      const lat = side * (halfW + 0.52);
      dummy.position.set(
        f.position.x + f.binormal.x * lat + f.normal.x * 0.68,
        f.position.y + f.binormal.y * lat + f.normal.y * 0.68,
        f.position.z + f.binormal.z * lat + f.normal.z * 0.68
      );
      dummy.quaternion.setFromRotationMatrix(_basis);
      dummy.scale.set(1, 1, segLen * 1.08);
      dummy.updateMatrix();
      wallMatrices.push(dummy.matrix.clone());

      dummy.position.addScaledVector(_yAxis, 0.78);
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

  // --- Turquoise Aqueduct Water Channel hugging the right outer curb in Sector 2 ---
  const canalPos: number[] = [];
  const canalUvs: number[] = [];
  const canalIdx: number[] = [];
  let canalCount = 0;
  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    if (f.t < 0.11 || f.t > 0.36) continue;
    const innerLat = f.width * 0.5 + 1.15;
    const outerLat = f.width * 0.5 + 3.45;
    const up = 0.25;
    canalPos.push(
      f.position.x + f.binormal.x * innerLat + f.normal.x * up,
      f.position.y + f.binormal.y * innerLat + f.normal.y * up,
      f.position.z + f.binormal.z * innerLat + f.normal.z * up,
      f.position.x + f.binormal.x * outerLat + f.normal.x * up,
      f.position.y + f.binormal.y * outerLat + f.normal.y * up,
      f.position.z + f.binormal.z * outerLat + f.normal.z * up
    );
    canalUvs.push(0, canalCount * 0.35, 1, canalCount * 0.35);
    if (canalCount > 0) {
      const a = (canalCount - 1) * 2;
      canalIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    canalCount++;
  }
  const canalUniforms = { uTime: { value: 0 } };
  const canalMat = new THREE.ShaderMaterial({
    vertexShader: CANAL_WATER_VERT,
    fragmentShader: CANAL_WATER_FRAG,
    uniforms: canalUniforms,
    transparent: true,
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
    disposables.push(canalGeo);
  }
  disposables.push(canalMat);

  // --- Chunky carved wooden chevron corner boards on high-curvature turns ---
  const chevGeo = new THREE.BoxGeometry(6.8, 2.35, 0.45);
  const chevPostGeo = new THREE.BoxGeometry(0.55, 3.6, 0.55);
  const chevMat = new THREE.MeshStandardMaterial({
    map: tex.chevron,
    roughness: 0.72,
    metalness: 0.04,
  });
  const chevPostMat = new THREE.MeshStandardMaterial({
    color: 0xd4a35d,
    roughness: 0.8,
    metalness: 0.02,
    flatShading: true,
  });
  const chevList: Array<{ f: TrackFrame; side: -1 | 1 }> = [];
  for (let i = 0; i < SEGMENTS; i += 14) {
    const f = frames[i];
    if (isSanctumLagoonCausewayAt(f.t) || Math.abs(f.curvature) < 0.008) continue;
    // Place on the outside edge of each sweeping curve facing oncoming racers
    const side: -1 | 1 = f.curvature > 0 ? -1 : 1;
    chevList.push({ f, side });
  }
  if (chevList.length > 0) {
    const chevInst = new THREE.InstancedMesh(chevGeo, chevMat, chevList.length);
    const postInst = new THREE.InstancedMesh(chevPostGeo, chevPostMat, chevList.length * 2);
    for (let i = 0; i < chevList.length; i++) {
      const { f, side } = chevList[i];
      const lat = side * (f.width * 0.5 + 1.55);
      _xAxis.set(f.binormal.x, f.binormal.y, f.binormal.z);
      _yAxis.set(f.normal.x, f.normal.y, f.normal.z);
      _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);

      dummy.position.set(
        f.position.x + f.binormal.x * lat + f.normal.x * 2.5,
        f.position.y + f.binormal.y * lat + f.normal.y * 2.5,
        f.position.z + f.binormal.z * lat + f.normal.z * 2.5
      );
      dummy.quaternion.setFromRotationMatrix(_basis);
      dummy.rotateY(side > 0 ? Math.PI * 0.42 : -Math.PI * 0.42);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevInst.setMatrixAt(i, dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const px = p === 0 ? -3.1 : 3.1;
        dummy.translateX(px);
        dummy.translateY(-0.55);
        dummy.updateMatrix();
        postInst.setMatrixAt(i * 2 + p, dummy.matrix);
        dummy.translateY(0.55);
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
  }
  disposables.push(chevGeo, chevPostGeo, chevMat, chevPostMat);

  // --- Start / Finish Sun Gate Arch + checkered strip ---
  const finF = sampleTrackAt(0.04);
  const gateGroup = new THREE.Group();
  _xAxis.set(finF.binormal.x, finF.binormal.y, finF.binormal.z);
  _yAxis.set(finF.normal.x, finF.normal.y, finF.normal.z);
  _zAxis.set(-finF.tangent.x, -finF.tangent.y, -finF.tangent.z);
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  gateGroup.position.set(finF.position.x, finF.position.y, finF.position.z);
  gateGroup.quaternion.setFromRotationMatrix(_basis);

  const gateSpan = finF.width * 0.5 + 1.4;
  const pillarGeo = new THREE.BoxGeometry(2.8, 12.6, 2.8);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xdfb98a, roughness: 0.85, flatShading: true });
  const beamGeo = new THREE.BoxGeometry(gateSpan * 2 + 4.8, 2.6, 3.2);
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.65, flatShading: true });
  const coralMat = new THREE.MeshStandardMaterial({ color: 0xef5f4a, roughness: 0.68, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.55, metalness: 0.15, flatShading: true });

  const pL = new THREE.Mesh(pillarGeo, pillarMat);
  pL.position.set(-gateSpan, 6.2, 0);
  const pR = new THREE.Mesh(pillarGeo, pillarMat);
  pR.position.set(gateSpan, 6.2, 0);
  const beam = new THREE.Mesh(beamGeo, coralMat);
  beam.position.set(0, 12.4, 0);
  const crestGeo = new THREE.BoxGeometry(gateSpan * 1.45, 1.8, 3.6);
  const crest = new THREE.Mesh(crestGeo, tealMat);
  crest.position.set(0, 14.3, 0);
  const crownGeo = new THREE.OctahedronGeometry(2.2, 0);
  const crown = new THREE.Mesh(crownGeo, goldMat);
  crown.position.set(0, 16.4, 0);
  pL.castShadow = true;
  pR.castShadow = true;
  beam.castShadow = true;
  crest.castShadow = true;
  gateGroup.add(pL, pR, beam, crest, crown);

  const checkerGeo = new THREE.PlaneGeometry(finF.width * 0.92, 5.2);
  const checkerMat = new THREE.MeshStandardMaterial({ map: tex.checker, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1 });
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);
  checkerMesh.rotation.x = -Math.PI * 0.5;
  checkerMesh.position.y = 0.08;
  checkerMesh.receiveShadow = true;
  gateGroup.add(checkerMesh);
  group.add(gateGroup);
  disposables.push(pillarGeo, pillarMat, beamGeo, tealMat, coralMat, goldMat, crestGeo, crownGeo, checkerGeo, checkerMat);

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

  // --- Carved lip marker posts at the Waterfall Lagoon Jump (with animated flame & halo glow) ---
  const gap = getActiveTrackGap();
  const torchFlames: Array<{ mesh: THREE.Mesh; halo: THREE.Sprite; baseY: number; phase: number }> = [];
  if (gap) {
    const jf = sampleTrackAt(gap.gapStartT);
    const jSurf = getTrackSurfaceOffsetAt(gap.gapStartT, 0);
    const torchGeo = new THREE.CylinderGeometry(0.65, 0.95, 5.2, 7);
    const flameGeo = new THREE.OctahedronGeometry(1.1, 0);
    const flameMat = new THREE.MeshStandardMaterial({
      color: 0xffd359,
      emissive: 0xff8b1f,
      emissiveIntensity: 1.25,
      roughness: 0.35,
      flatShading: true,
    });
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
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.82,
    });

    for (const side of [-1, 1] as const) {
      const lat = side * (jf.width * 0.5 - 0.35);
      const tMesh = new THREE.Mesh(torchGeo, pillarMat);
      tMesh.position.set(
        jf.position.x + jf.binormal.x * lat + jf.normal.x * (jSurf + 2.4),
        jf.position.y + jf.binormal.y * lat + jf.normal.y * (jSurf + 2.4),
        jf.position.z + jf.binormal.z * lat + jf.normal.z * (jSurf + 2.4)
      );
      tMesh.castShadow = true;
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(tMesh.position.x, tMesh.position.y + 3.3, tMesh.position.z);
      const halo = new THREE.Sprite(haloMat);
      halo.position.copy(fl.position);
      halo.scale.set(5.4, 5.4, 1);
      group.add(tMesh, fl, halo);
      torchFlames.push({ mesh: fl, halo, baseY: fl.position.y, phase: side > 0 ? 1.4 : 0.0 });
    }
    disposables.push(torchGeo, flameGeo, flameMat, haloTex, haloMat);
  }

  const crownBaseY = crown.position.y;

  return {
    group,
    update: (time: number) => {
      boostUniforms.uTime.value = time;
      canalUniforms.uTime.value = time;
      crown.position.y = crownBaseY + Math.sin(time * 2.1) * 0.48;
      crown.rotation.y = time * 0.9;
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
