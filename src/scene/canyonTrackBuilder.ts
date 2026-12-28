import * as THREE from 'three';
import {
  getActiveBoostPads,
  getActiveTrackGap,
  getTrackMetadata,
  getTrackRampOffsetAt,
  isInTrackGap,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
  TrackFrame,
} from './trackMath';
import { TrackBuildResult } from './trackBuilder';
import { createSeededRandom } from './seededRandom';
import { buildNormalMapCanvas } from './granitePbrMaps';

function frameToMatrix(frame: TrackFrame, out = new THREE.Matrix4()): THREE.Matrix4 {
  const right = new THREE.Vector3(frame.binormal.x, frame.binormal.y, frame.binormal.z);
  const up = new THREE.Vector3(frame.normal.x, frame.normal.y, frame.normal.z);
  const back = new THREE.Vector3(-frame.tangent.x, -frame.tangent.y, -frame.tangent.z);
  out.makeBasis(right, up, back);
  out.setPosition(frame.position.x, frame.position.y, frame.position.z);
  return out;
}

const CANYON_BOOST_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CANYON_BOOST_FRAG = `
  uniform float uTime;
  uniform float uGlow;
  varying vec2 vUv;

  void main() {
    vec2 q = vec2(floor(vUv.x * 28.0) / 28.0, floor(vUv.y * 48.0) / 48.0);
    float distCenter = abs(q.x - 0.5) * 2.0;

    float scroll = fract(q.y * 3.8 - uTime * 3.1 + distCenter * 0.62);
    float chev = smoothstep(0.08, 0.22, scroll) * (1.0 - smoothstep(0.54, 0.66, scroll));
    float chevCore = smoothstep(0.24, 0.34, scroll) * (1.0 - smoothstep(0.44, 0.54, scroll));

    float border = smoothstep(0.84, 0.91, distCenter) * (1.0 - smoothstep(0.96, 1.0, distCenter));
    float innerMask = 1.0 - smoothstep(0.92, 1.0, distCenter);
    float endFade = smoothstep(0.0, 0.11, vUv.y) * smoothstep(1.0, 0.89, vUv.y);

    vec3 baseCol = vec3(0.08, 0.18, 0.38);
    vec3 cyanCol = vec3(0.18, 0.88, 1.0);
    vec3 goldCol = vec3(1.0, 0.8, 0.26);
    float pulse = 0.88 + 0.12 * sin(uTime * 7.2 - vUv.y * 11.0);

    vec3 col = mix(baseCol, cyanCol, chev * 0.95);
    col = mix(col, goldCol, chevCore * 0.72);
    col = mix(col, vec3(0.95, 0.99, 1.0), border * 0.9 + chevCore * 0.32);
    col *= pulse * uGlow;

    float alpha = (0.48 * innerMask + chev * 0.52 * innerMask + border * 0.9) * endFade;
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface CanyonDeckTextures {
  roadMap: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
  roadNormal: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  dispose: () => void;
}

function createCanyonDeckTextures(maxAnisotropy = 4): CanyonDeckTextures {
  const size = 1024;
  const vSize = 512;
  const scale = size / vSize;
  const rand = createSeededRandom(5521);
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Opaque high-contrast brushed slate-composite road texture (cars & pickups pop cleanly!)
  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const ctx = rc.getContext('2d')!;

  // Roughness map (linear: bright = matte asphalt grit, darker = satin steel shoulders/seams)
  const rgc = document.createElement('canvas');
  rgc.width = size;
  rgc.height = size;
  const rctx = rgc.getContext('2d')!;

  // Bump map (linear: recessed expansion seams, raised rivets, fine grit relief)
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;

  // Scale contexts to virtual 512-space so all vector seams, rivets, and striping render crisply at 1024px
  ctx.save();
  rctx.save();
  bctx.save();
  ctx.scale(scale, scale);
  rctx.scale(scale, scale);
  bctx.scale(scale, scale);

  // Base horizontal gradient: satin steel-blue shoulders -> matte cool slate-graphite driving deck
  const grad = ctx.createLinearGradient(0, 0, vSize, 0);
  grad.addColorStop(0.0, '#2a3856');
  grad.addColorStop(0.08, '#4e6894');
  grad.addColorStop(0.16, '#3b4d6e');
  grad.addColorStop(0.5, '#34425e');
  grad.addColorStop(0.84, '#3b4d6e');
  grad.addColorStop(0.92, '#4e6894');
  grad.addColorStop(1.0, '#2a3856');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, vSize, vSize);

  // Base roughness: matte driving deck (~215 / 0.84), slightly sleeker steel shoulders (~135 / 0.53)
  const rGrad = rctx.createLinearGradient(0, 0, vSize, 0);
  rGrad.addColorStop(0.0, 'rgb(138,138,138)');
  rGrad.addColorStop(0.14, 'rgb(155,155,155)');
  rGrad.addColorStop(0.2, 'rgb(218,218,218)');
  rGrad.addColorStop(0.5, 'rgb(210,210,210)');
  rGrad.addColorStop(0.8, 'rgb(218,218,218)');
  rGrad.addColorStop(0.86, 'rgb(155,155,155)');
  rGrad.addColorStop(1.0, 'rgb(138,138,138)');
  rctx.fillStyle = rGrad;
  rctx.fillRect(0, 0, vSize, vSize);

  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, vSize, vSize);

  // Subtle darker rubbered racing tire tracks so cars feel planted and centered
  for (const bandX of [vSize * 0.29, vSize * 0.71]) {
    const laneG = ctx.createLinearGradient(bandX - 52, 0, bandX + 52, 0);
    laneG.addColorStop(0.0, 'rgba(20, 28, 44, 0.0)');
    laneG.addColorStop(0.25, 'rgba(22, 30, 48, 0.36)');
    laneG.addColorStop(0.75, 'rgba(22, 30, 48, 0.36)');
    laneG.addColorStop(1.0, 'rgba(20, 28, 44, 0.0)');
    ctx.fillStyle = laneG;
    ctx.fillRect(bandX - 52, 0, 104, vSize);

    // Subtle sheen on rubbered tire tracks
    rctx.fillStyle = 'rgba(182, 182, 182, 0.45)';
    rctx.fillRect(bandX - 38, 0, 76, vSize);
  }

  // Paint fine micro-grain & brushed steel streaks at native 1024px resolution for crisp grit
  ctx.restore();
  bctx.restore();
  const grainCount = Math.round(6500 * scale * scale * 0.65);
  for (let i = 0; i < grainCount; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const s = rand() < 0.8 ? 1 : 2;
    const isLight = rand() > 0.48;
    ctx.fillStyle = isLight
      ? `rgba(170, 198, 232, ${(0.03 + rand() * 0.055).toFixed(3)})`
      : `rgba(14, 20, 36, ${(0.04 + rand() * 0.08).toFixed(3)})`;
    ctx.fillRect(x, y, s, s * (rand() < 0.4 ? 2 : 1));

    const bv = isLight ? 142 : 112;
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    bctx.fillRect(x, y, s, s);
  }

  // Delicate forward brushed streaks along shoulder plates
  for (const sx of [size * 0.08, size * 0.92]) {
    for (let k = 0; k < Math.round(48 * scale); k++) {
      const ox = sx + (rand() - 0.5) * 44 * scale;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(190, 220, 255, 0.08)' : 'rgba(20, 32, 56, 0.14)';
      ctx.fillRect(ox, rand() * size, 1.5, (22 + rand() * 48) * scale);
    }
  }

  // Resume virtual 512-space for crisp vector seams, rivets, chevrons, hazard strips, and center line
  ctx.save();
  bctx.save();
  ctx.scale(scale, scale);
  bctx.scale(scale, scale);

  // Modular steel bridge expansion joints across the deck (4 panels per tile)
  for (let p = 0; p < 4; p++) {
    const y = p * (vSize / 4);
    // Dark recessed joint groove
    ctx.fillStyle = 'rgba(14, 22, 42, 0.82)';
    ctx.fillRect(0, y, vSize, 6);
    // Subtle sunlit chamfer lip along panel leading edge
    ctx.fillStyle = 'rgba(165, 205, 245, 0.34)';
    ctx.fillRect(0, y + 6, vSize, 2);

    rctx.fillStyle = 'rgb(240,240,240)';
    rctx.fillRect(0, y, vSize, 6);
    rctx.fillStyle = 'rgb(112,112,112)';
    rctx.fillRect(0, y + 6, vSize, 3);

    bctx.fillStyle = 'rgb(42,42,42)';
    bctx.fillRect(0, y, vSize, 6);
    bctx.fillStyle = 'rgb(178,178,178)';
    bctx.fillRect(0, y + 6, vSize, 2);

    // Subtle recessed anchor rivets beside each steel seam on outer shoulders
    for (const rx of [38, 62, vSize - 62, vSize - 38]) {
      for (const ry of [y + 18, y + vSize / 4 - 14]) {
        ctx.fillStyle = 'rgba(18, 28, 48, 0.72)';
        ctx.beginPath();
        ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(180, 215, 250, 0.42)';
        ctx.beginPath();
        ctx.arc(rx - 0.8, ry - 0.8, 1.1, 0, Math.PI * 2);
        ctx.fill();

        bctx.fillStyle = 'rgb(195,195,195)';
        bctx.beginPath();
        bctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  // Subtle longitudinal steel plate seams separating center lane from shoulders
  for (const sx of [vSize * 0.165, vSize * 0.835]) {
    ctx.fillStyle = 'rgba(14, 22, 42, 0.76)';
    ctx.fillRect(sx - 2, 0, 4, vSize);
    ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
    ctx.fillRect(sx + (sx < vSize * 0.5 ? 2 : -5), 0, 3, vSize);

    bctx.fillStyle = 'rgb(55,55,55)';
    bctx.fillRect(sx - 2, 0, 4, vSize);
  }

  // Subtle forward directional chevron ticks painted onto outer shoulder plates
  ctx.fillStyle = 'rgba(186, 230, 253, 0.36)';
  for (let p = 0; p < 2; p++) {
    const cy = p * (vSize / 2) + vSize / 4;
    for (const sx of [vSize * 0.115, vSize * 0.885]) {
      ctx.beginPath();
      ctx.moveTo(sx, cy - 16);
      ctx.lineTo(sx + 10, cy + 4);
      ctx.lineTo(sx + 10, cy + 12);
      ctx.lineTo(sx, cy - 8);
      ctx.lineTo(sx - 10, cy + 12);
      ctx.lineTo(sx - 10, cy + 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Unmistakable flush open-edge amber-gold hazard strips + crisp white-cyan pinstripe (NO fence!)
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, 14, vSize);
  ctx.fillRect(vSize - 14, 0, 14, vSize);
  ctx.fillStyle = '#0f1d38';
  for (let y = 0; y < vSize; y += 64) {
    ctx.fillRect(0, y, 14, 22);
    ctx.fillRect(vSize - 14, y, 14, 22);
  }
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(16, 0, 6, vSize);
  ctx.fillRect(vSize - 22, 0, 6, vSize);

  rctx.fillStyle = 'rgb(142,142,142)';
  rctx.fillRect(0, 0, 22, vSize);
  rctx.fillRect(vSize - 22, 0, 22, vSize);

  // Crisp center guide line with golden-amber dashes
  ctx.fillStyle = 'rgba(200, 236, 255, 0.72)';
  ctx.fillRect(vSize * 0.5 - 3, 0, 6, vSize);
  ctx.fillStyle = '#fde68a';
  for (let y = 16; y < vSize; y += 64) {
    ctx.fillRect(vSize * 0.5 - 2.5, y, 5, 28);
  }

  ctx.restore();
  rctx.restore();
  bctx.restore();

  const roadMap = new THREE.CanvasTexture(rc);
  roadMap.colorSpace = THREE.SRGBColorSpace;
  roadMap.wrapS = THREE.ClampToEdgeWrapping;
  roadMap.wrapT = THREE.RepeatWrapping;
  roadMap.anisotropy = aniso;

  const roadRoughness = new THREE.CanvasTexture(rgc);
  roadRoughness.wrapS = THREE.ClampToEdgeWrapping;
  roadRoughness.wrapT = THREE.RepeatWrapping;
  roadRoughness.anisotropy = Math.min(4, aniso);

  const normalCanvas = buildNormalMapCanvas(bc, 1.9);
  const roadNormal = new THREE.CanvasTexture(normalCanvas);
  roadNormal.wrapS = THREE.ClampToEdgeWrapping;
  roadNormal.wrapT = THREE.RepeatWrapping;
  roadNormal.anisotropy = Math.min(4, aniso);

  // 3. Sci-fi cyan/white checkered finish strip
  const chk = document.createElement('canvas');
  chk.width = 512;
  chk.height = 128;
  const cc = chk.getContext('2d')!;
  const cellsX = 16;
  const cellsY = 4;
  const cw = chk.width / cellsX;
  const ch = chk.height / cellsY;
  for (let y = 0; y < cellsY; y++) {
    for (let x = 0; x < cellsX; x++) {
      cc.fillStyle = (x + y) % 2 === 0 ? '#eef8ff' : '#0f2149';
      cc.fillRect(x * cw, y * ch, cw, ch);
    }
  }
  cc.fillStyle = '#38bdf8';
  cc.fillRect(0, 0, chk.width, 8);
  cc.fillRect(0, chk.height - 8, chk.width, 8);
  const checker = new THREE.CanvasTexture(chk);
  checker.colorSpace = THREE.SRGBColorSpace;
  checker.anisotropy = Math.min(4, aniso);

  return {
    roadMap,
    roadRoughness,
    roadNormal,
    checker,
    dispose: () => {
      roadMap.dispose();
      roadRoughness.dispose();
      roadNormal.dispose();
      checker.dispose();
    },
  };
}

/**
 * Helper to build a sleek longitudinal beam ribbon tucked beneath the glass deck.
 */
function buildBeamRibbon(
  frames: readonly TrackFrame[],
  segCount: number,
  latFn: (f: TrackFrame) => number,
  halfWidth: number,
  topY: number,
  bottomY: number,
  isGapSeg: (i: number) => boolean
): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const profile: Array<[number, number]> = [
    [-halfWidth, topY],
    [halfWidth, topY],
    [halfWidth * 0.72, bottomY],
    [-halfWidth * 0.72, bottomY],
  ];
  const pCount = 4;

  for (let i = 0; i <= segCount; i++) {
    const f = frames[i % segCount];
    const baseLat = latFn(f);
    const rampY = getTrackRampOffsetAt(f.t);
    for (let k = 0; k < pCount; k++) {
      const lat = baseLat + profile[k][0];
      const up = rampY + profile[k][1];
      pos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * up,
        f.position.y + f.binormal.y * lat + f.normal.y * up,
        f.position.z + f.binormal.z * lat + f.normal.z * up
      );
    }
    if (i < segCount && !isGapSeg(i)) {
      const rA = i * pCount;
      const rB = (i + 1) * pCount;
      // Wrap all 4 sides cleanly (top, right, bottom, left)
      for (let k = 0; k < pCount; k++) {
        const kn = (k + 1) % pCount;
        idx.push(rA + k, rA + kn, rB + k);
        idx.push(rA + kn, rB + kn, rB + k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds Arena #2 ("Space Canyon") road geometry:
 * - Opaque brushed slate-composite road deck with paired albedo, roughness & bump maps for crisp car/prop contrast
 * - ZERO raised edge fences/rails — completely honest flush-lit open-edge drop-offs
 * - Open skeleton structural steel girders & glowing cyan keel spine underneath the deck
 * - Spaced purple-and-yellow chevron warning boards set well outside sharp curves
 * - Futuristic Start/Finish gantry, 4 lit Ring Portal Gates, and animated boost pads
 */
export function buildCanyonTrack(maxAnisotropy = 4): TrackBuildResult {
  const group = new THREE.Group();
  group.name = 'SpaceCanyonTrack';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const emissiveMaterials: THREE.MeshLambertMaterial[] = [];
  const animatedCrystals: THREE.Object3D[] = [];
  const tex = createCanyonDeckTextures(maxAnisotropy);

  const meta = getTrackMetadata('canyon');
  const gap = getActiveTrackGap();
  const SEGMENTS = 640;
  const CROSS_SEGS = 4;
  const frames = sampleTrackArray(SEGMENTS);
  const uvTileLength = 24;
  const totalV = meta.totalLengthMeters / uvTileLength;
  const beamDepth = TRACK_DECK_THICKNESS * 0.52;

  const isGapSeg = (i: number): boolean => isInTrackGap((i + 0.5) / SEGMENTS);

  // Materials
  const roadDeckMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.roadMap,
    roughnessMap: tex.roadRoughness,
    normalMap: tex.roadNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0, // scaled per-pixel by roadRoughness (0.53 steel shoulders, 0.84 matte lanes)
    metalness: 0.24,
    side: THREE.DoubleSide,
  });
  const frameSteelMat = new THREE.MeshStandardMaterial({
    color: 0x263859,
    roughness: 0.4,
    metalness: 0.72,
  });
  const silverArmorMat = new THREE.MeshStandardMaterial({
    color: 0xc8d8ee,
    roughness: 0.3,
    metalness: 0.68,
  });
  const slateTrimMat = new THREE.MeshStandardMaterial({
    color: 0x33476b,
    roughness: 0.42,
    metalness: 0.65,
  });
  const amberGlowMat = new THREE.MeshLambertMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.96,
  });
  const cyanGlowMat = new THREE.MeshLambertMaterial({
    color: 0x7dd3fc,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.94,
  });
  materials.push(roadDeckMat, frameSteelMat, silverArmorMat, slateTrimMat, amberGlowMat, cyanGlowMat);
  emissiveMaterials.push(amberGlowMat, cyanGlowMat);

  // --- 1. Solid Opaque Brushed Slate-Composite Road Deck Ribbon ---
  const roadPos: number[] = [];
  const roadUV: number[] = [];
  const roadIdx: number[] = [];
  const cols = CROSS_SEGS + 1;

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const v = (i / SEGMENTS) * totalV;
    const rampY = getTrackRampOffsetAt(f.t);

    for (let c = 0; c <= CROSS_SEGS; c++) {
      const u = c / CROSS_SEGS;
      const lat = (u - 0.5) * f.width;
      roadPos.push(
        f.position.x + f.binormal.x * lat + f.normal.x * rampY,
        f.position.y + f.binormal.y * lat + f.normal.y * rampY,
        f.position.z + f.binormal.z * lat + f.normal.z * rampY
      );
      roadUV.push(u, v);
    }

    if (i < SEGMENTS && !isGapSeg(i)) {
      const rowA = i * cols;
      const rowB = (i + 1) * cols;
      for (let c = 0; c < CROSS_SEGS; c++) {
        roadIdx.push(rowA + c, rowA + c + 1, rowB + c);
        roadIdx.push(rowA + c + 1, rowB + c + 1, rowB + c);
      }
    }
  }

  const roadGeom = new THREE.BufferGeometry();
  roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(roadUV, 2));
  roadGeom.setIndex(roadIdx);
  roadGeom.computeVertexNormals();
  geometries.push(roadGeom);

  const roadMesh = new THREE.Mesh(roadGeom, roadDeckMat);
  roadMesh.name = 'CanyonRoadSurface';
  group.add(roadMesh);

  // --- 2. Flush Edge LED Warning Strips (NO raised fence — clearly shows open drop-off!) ---
  for (const side of [-1, 1] as const) {
    const edgeGlowGeom = buildBeamRibbon(
      frames,
      SEGMENTS,
      (f) => side * (f.width * 0.5 + 0.08),
      0.22,
      0.04, // flush with deck top — zero barrier!
      -0.18,
      isGapSeg
    );
    geometries.push(edgeGlowGeom);
    const eg = new THREE.Mesh(edgeGlowGeom, amberGlowMat);
    eg.name = `CanyonFlushEdgeGlow_${side > 0 ? 'R' : 'L'}`;
    group.add(eg);

    // Outer steel stringer beam tucked strictly underneath the glass border
    const stringerGeom = buildBeamRibbon(
      frames,
      SEGMENTS,
      (f) => side * (f.width * 0.5 - 0.15),
      0.52,
      -0.18,
      -beamDepth,
      isGapSeg
    );
    geometries.push(stringerGeom);
    group.add(new THREE.Mesh(stringerGeom, frameSteelMat));
  }

  // --- 3. Open Under-Glass Skeleton Truss (twin lane girders + central glowing spine + cross-ribs!) ---
  for (const frac of [-0.28, 0.28] as const) {
    const girderGeom = buildBeamRibbon(
      frames,
      SEGMENTS,
      (f) => f.width * frac,
      0.34,
      -0.14,
      -beamDepth * 0.72,
      isGapSeg
    );
    geometries.push(girderGeom);
    group.add(new THREE.Mesh(girderGeom, slateTrimMat));
  }
  const keelGeom = buildBeamRibbon(
    frames,
    SEGMENTS,
    () => 0,
    0.42,
    -0.22,
    -beamDepth * 0.92,
    isGapSeg
  );
  geometries.push(keelGeom);
  group.add(new THREE.Mesh(keelGeom, cyanGlowMat));

  // Transverse structural cross-ribs directly visible through the glass panels (InstancedMesh)
  const ribGeom = new THREE.BoxGeometry(1, 0.42, 0.62);
  geometries.push(ribGeom);
  const ribStep = 3; // ~11.9m between crisp under-deck cross ribs
  const maxRibs = Math.ceil(SEGMENTS / ribStep);
  const ribInst = new THREE.InstancedMesh(ribGeom, frameSteelMat, maxRibs);
  ribInst.name = 'CanyonGlassCrossRibs';
  const tmpM = new THREE.Matrix4();
  const tmpOut = new THREE.Matrix4();
  const tmpOff = new THREE.Matrix4();
  const tmpScale = new THREE.Matrix4();
  let rIdx = 0;
  for (let i = 0; i < SEGMENTS; i += ribStep) {
    if (isGapSeg(i)) continue;
    const f = frames[i];
    const rampY = getTrackRampOffsetAt(f.t);
    frameToMatrix(f, tmpM);
    tmpOff.makeTranslation(0, rampY - 0.28, 0);
    tmpScale.makeScale(f.width + 0.2, 1, 1);
    tmpOut.multiplyMatrices(tmpM, tmpOff).multiply(tmpScale);
    ribInst.setMatrixAt(rIdx++, tmpOut);
  }
  ribInst.count = rIdx;
  ribInst.instanceMatrix.needsUpdate = true;
  group.add(ribInst);

  // --- 4. Blind Crest Jump Launch Lip & Landing Gate ---
  if (gap) {
    const lipFrame = sampleTrackAt(gap.gapStartT);
    const lipHolder = new THREE.Group();
    lipHolder.name = 'CanyonJumpLaunchLip';
    lipHolder.matrixAutoUpdate = false;
    lipHolder.matrix.copy(frameToMatrix(lipFrame));
    const lipLift = getTrackRampOffsetAt(gap.gapStartT);

    const lipBarGeom = new THREE.BoxGeometry(lipFrame.width + 1.0, 0.55, 1.4);
    geometries.push(lipBarGeom);
    const lipBar = new THREE.Mesh(lipBarGeom, amberGlowMat);
    lipBar.position.set(0, lipLift + 0.08, 0);
    lipHolder.add(lipBar);

    const beaconGeom = new THREE.BoxGeometry(1.0, 9.2, 1.2);
    const beaconGlowGeom = new THREE.BoxGeometry(0.42, 7.2, 1.45);
    geometries.push(beaconGeom, beaconGlowGeom);
    for (const side of [-1, 1]) {
      const x = side * (lipFrame.width * 0.5 + 2.4);
      const b = new THREE.Mesh(beaconGeom, slateTrimMat);
      b.position.set(x, lipLift + 4.2, 0);
      lipHolder.add(b);
      const bg = new THREE.Mesh(beaconGlowGeom, amberGlowMat);
      bg.position.set(x - side * 0.45, lipLift + 4.3, 0);
      lipHolder.add(bg);
    }
    group.add(lipHolder);

    const landFrame = sampleTrackAt(gap.gapEndT);
    const landHolder = new THREE.Group();
    landHolder.name = 'CanyonJumpLandingGate';
    landHolder.matrixAutoUpdate = false;
    landHolder.matrix.copy(frameToMatrix(landFrame));
    const landStrip = new THREE.Mesh(lipBarGeom, cyanGlowMat);
    landStrip.scale.set(landFrame.width / Math.max(1, lipFrame.width), 0.7, 1.2);
    landStrip.position.set(0, 0.06, 0);
    landHolder.add(landStrip);
    for (const side of [-1, 1]) {
      const x = side * (landFrame.width * 0.5 + 2.4);
      const bg = new THREE.Mesh(beaconGlowGeom, cyanGlowMat);
      bg.scale.set(1.2, 0.72, 1.2);
      bg.position.set(x, 2.8, 0);
      landHolder.add(bg);
    }
    group.add(landHolder);
  }

  // --- 5. Bold Instanced Floating Neon Chevrons (3 draw calls total, GPU bobbing & wave, parallel to road tangent) ---
  const chevVert = `
    attribute float aPhase;
    attribute float aBobPhase;
    attribute float aBobScale;
    uniform float uTime;
    varying vec2 vUv;
    varying float vPhase;
    void main() {
      vUv = uv;
      vPhase = aPhase;
      vec3 pos = position;
      pos.y += sin(uTime * 2.4 + aBobPhase) * aBobScale;
      vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mvPosition;
    }
  `;
  const chevFrag = `
    uniform float uTime;
    uniform float uIsEcho;
    varying vec2 vUv;
    varying float vPhase;
    void main() {
      // Bold opaque scrolling energy wave from tail to tip (zero faint transparency washout!)
      float flow = fract((vUv.x + 2.0) * 0.34 - uTime * 2.0 + vPhase);
      float band = smoothstep(0.0, 0.25, flow) * (1.0 - smoothstep(0.45, 0.85, flow));

      vec3 amber = vec3(1.0, 0.44, 0.04);
      vec3 brightGold = vec3(1.0, 0.86, 0.08);
      vec3 violet = vec3(0.48, 0.14, 0.96);
      vec3 hotCyan = vec3(0.06, 0.82, 1.0);

      float wing = clamp(abs(vUv.y) / 1.8, 0.0, 1.0);
      vec3 mainCol = mix(brightGold, amber, smoothstep(0.15, 0.95, wing));
      mainCol = mix(mainCol, vec3(1.0, 0.96, 0.55), band * 0.42);

      vec3 echoCol = mix(hotCyan, violet, smoothstep(0.15, 0.95, wing));
      echoCol = mix(echoCol, vec3(0.75, 0.96, 1.0), band * 0.35);

      vec3 col = mix(mainCol, echoCol, uIsEcho);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }
  `;
  const chevBorderFrag = `
    uniform vec3 uColor;
    void main() {
      gl_FragColor = vec4(uColor, 1.0);
      #include <colorspace_fragment>
    }
  `;

  // Sculpted chunky 3D floating chevron arrow pointing along +X
  const chevShape = new THREE.Shape();
  chevShape.moveTo(-2.0, -1.9);
  chevShape.lineTo(-0.35, -1.9);
  chevShape.lineTo(2.1, 0.0);
  chevShape.lineTo(-0.35, 1.9);
  chevShape.lineTo(-2.0, 1.9);
  chevShape.lineTo(0.45, 0.0);
  chevShape.closePath();

  const baseChevGeom = new THREE.ExtrudeGeometry(chevShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  baseChevGeom.translate(0, 0, -0.22);
  const leadChevGeom = baseChevGeom;
  const echoChevGeom = baseChevGeom.clone();
  const borderChevGeom = baseChevGeom.clone();
  geometries.push(leadChevGeom, echoChevGeom, borderChevGeom);

  const chevMainMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIsEcho: { value: 0.0 },
    },
    vertexShader: chevVert,
    fragmentShader: chevFrag,
    transparent: false,
    depthWrite: true,
  });
  const chevEchoMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIsEcho: { value: 1.0 },
    },
    vertexShader: chevVert,
    fragmentShader: chevFrag,
    transparent: false,
    depthWrite: true,
  });
  const chevBorderMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x2a1258) },
    },
    vertexShader: chevVert,
    fragmentShader: chevBorderFrag,
    transparent: false,
    depthWrite: true,
  });
  materials.push(chevMainMat, chevEchoMat, chevBorderMat);

  // Collect chevron curve placements first so InstancedMeshes are sized exactly
  const chevStep = 8;
  const chevPlacements: Array<{ frame: TrackFrame; outsideSign: number; rampY: number; phase: number; bobPhase: number }> = [];
  for (let i = 0; i < SEGMENTS; i += chevStep) {
    if (isGapSeg(i)) continue;
    const f = frames[i];
    if (Math.abs(f.t - 0.04) < 0.025) continue;
    if (Math.abs(f.curvature) < 0.0036) continue;
    const idx = chevPlacements.length;
    chevPlacements.push({
      frame: f,
      outsideSign: f.curvature > 0 ? -1 : 1,
      rampY: getTrackRampOffsetAt(f.t),
      phase: (idx * 0.22) % 1,
      bobPhase: idx * 0.65,
    });
  }

  const chevronGroup = new THREE.Group();
  chevronGroup.name = 'CanyonFloatingLightChevrons';
  const chevCount = chevPlacements.length;

  if (chevCount > 0) {
    const leadPhases = new Float32Array(chevCount);
    const leadBobPhases = new Float32Array(chevCount);
    const leadBobScales = new Float32Array(chevCount);

    const echoPhases = new Float32Array(chevCount);
    const echoBobPhases = new Float32Array(chevCount);
    const echoBobScales = new Float32Array(chevCount);

    const borderPhases = new Float32Array(chevCount * 2);
    const borderBobPhases = new Float32Array(chevCount * 2);
    const borderBobScales = new Float32Array(chevCount * 2);

    const leadInst = new THREE.InstancedMesh(leadChevGeom, chevMainMat, chevCount);
    leadInst.name = 'CanyonChevronsLead';
    const echoInst = new THREE.InstancedMesh(echoChevGeom, chevEchoMat, chevCount);
    echoInst.name = 'CanyonChevronsEcho';
    const borderInst = new THREE.InstancedMesh(borderChevGeom, chevBorderMat, chevCount * 2);
    borderInst.name = 'CanyonChevronsBorder';

    const pairBaseMat = new THREE.Matrix4();
    const rotY = new THREE.Matrix4().makeRotationY(Math.PI * 0.5);
    const pairScale = new THREE.Matrix4().makeScale(1.18, 1.18, 1.18);
    const frameBackLocal = new THREE.Matrix4().makeScale(1.14, 1.14, 0.72);
    const echoOffset = new THREE.Matrix4().makeTranslation(-3.1, 0, 0);
    const echoBackScale = new THREE.Matrix4().makeScale(0.9, 0.9, 0.7);
    const echoBladeScale = new THREE.Matrix4().makeScale(0.79, 0.79, 0.95);
    const echoBackLocal = echoOffset.clone().multiply(echoBackScale);
    const echoBladeLocal = echoOffset.clone().multiply(echoBladeScale);
    const workMat = new THREE.Matrix4();

    // Scale bob amplitude inversely by each mesh's Y scale so frame/blade/echo move identically in world space
    const baseBob = 0.38;
    const leadBobS = baseBob / 1.18;
    const echoBobS = baseBob / (1.18 * 0.79);
    const frameBackBobS = baseBob / (1.18 * 1.14);
    const echoBackBobS = baseBob / (1.18 * 0.9);

    for (let i = 0; i < chevCount; i++) {
      const cp = chevPlacements[i];
      frameToMatrix(cp.frame, tmpM);
      // Floating boldly 3.6m outside open edge, strictly parallel to road forward tangent (-Z)
      tmpOff.makeTranslation(cp.outsideSign * (cp.frame.width * 0.5 + 3.6), cp.rampY + 2.8, 0);
      pairBaseMat.multiplyMatrices(tmpM, tmpOff).multiply(rotY).multiply(pairScale);

      leadInst.setMatrixAt(i, pairBaseMat);
      leadPhases[i] = cp.phase;
      leadBobPhases[i] = cp.bobPhase;
      leadBobScales[i] = leadBobS;

      workMat.multiplyMatrices(pairBaseMat, echoBladeLocal);
      echoInst.setMatrixAt(i, workMat);
      echoPhases[i] = (cp.phase + 0.35) % 1;
      echoBobPhases[i] = cp.bobPhase;
      echoBobScales[i] = echoBobS;

      const bi = i * 2;
      workMat.multiplyMatrices(pairBaseMat, frameBackLocal);
      borderInst.setMatrixAt(bi, workMat);
      borderPhases[bi] = 0;
      borderBobPhases[bi] = cp.bobPhase;
      borderBobScales[bi] = frameBackBobS;

      workMat.multiplyMatrices(pairBaseMat, echoBackLocal);
      borderInst.setMatrixAt(bi + 1, workMat);
      borderPhases[bi + 1] = 0;
      borderBobPhases[bi + 1] = cp.bobPhase;
      borderBobScales[bi + 1] = echoBackBobS;
    }

    leadChevGeom.setAttribute('aPhase', new THREE.InstancedBufferAttribute(leadPhases, 1));
    leadChevGeom.setAttribute('aBobPhase', new THREE.InstancedBufferAttribute(leadBobPhases, 1));
    leadChevGeom.setAttribute('aBobScale', new THREE.InstancedBufferAttribute(leadBobScales, 1));

    echoChevGeom.setAttribute('aPhase', new THREE.InstancedBufferAttribute(echoPhases, 1));
    echoChevGeom.setAttribute('aBobPhase', new THREE.InstancedBufferAttribute(echoBobPhases, 1));
    echoChevGeom.setAttribute('aBobScale', new THREE.InstancedBufferAttribute(echoBobScales, 1));

    borderChevGeom.setAttribute('aPhase', new THREE.InstancedBufferAttribute(borderPhases, 1));
    borderChevGeom.setAttribute('aBobPhase', new THREE.InstancedBufferAttribute(borderBobPhases, 1));
    borderChevGeom.setAttribute('aBobScale', new THREE.InstancedBufferAttribute(borderBobScales, 1));

    leadInst.instanceMatrix.needsUpdate = true;
    echoInst.instanceMatrix.needsUpdate = true;
    borderInst.instanceMatrix.needsUpdate = true;
    leadInst.computeBoundingSphere();
    echoInst.computeBoundingSphere();
    borderInst.computeBoundingSphere();

    chevronGroup.add(borderInst, leadInst, echoInst);
  }
  group.add(chevronGroup);

  // --- 6. Start / Finish Checkered Strip & Sleek Sci-Fi Gantry (t = 0.04) ---
  const finishFrame = sampleTrackAt(0.04);
  const finishHolder = new THREE.Group();
  finishHolder.name = 'CanyonStartFinishGantry';
  finishHolder.matrixAutoUpdate = false;
  finishHolder.matrix.copy(frameToMatrix(finishFrame));

  const checkerGeom = new THREE.PlaneGeometry(finishFrame.width * 0.96, 5.2);
  checkerGeom.rotateX(-Math.PI / 2);
  geometries.push(checkerGeom);
  const checkerMat = new THREE.MeshBasicMaterial({
    map: tex.checker,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  materials.push(checkerMat);
  const checkerMesh = new THREE.Mesh(checkerGeom, checkerMat);
  checkerMesh.position.y = 0.05;
  checkerMesh.renderOrder = 3;
  finishHolder.add(checkerMesh);

  const spanW = finishFrame.width + 3.6;
  const archHalf = spanW * 0.5;
  const pillarGeom = new THREE.BoxGeometry(2.4, 13.5, 4.4);
  const headerGeom = new THREE.BoxGeometry(spanW + 3.2, 2.7, 4.2);
  const headerGlowGeom = new THREE.BoxGeometry(spanW - 1.2, 0.55, 4.48);
  const pillarGlowGeom = new THREE.BoxGeometry(0.45, 11.4, 4.65);
  geometries.push(pillarGeom, headerGeom, headerGlowGeom, pillarGlowGeom);

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeom, silverArmorMat);
    pillar.position.set(side * (archHalf + 0.6), 6.2, 0);
    pillar.rotation.z = side * 0.08;
    finishHolder.add(pillar);

    const pAccent = new THREE.Mesh(pillarGlowGeom, cyanGlowMat);
    pAccent.position.set(side * (archHalf - 0.52), 6.0, 0);
    pAccent.rotation.z = side * 0.08;
    finishHolder.add(pAccent);

    const baseFoot = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.2, 5.4), slateTrimMat);
    geometries.push(baseFoot.geometry);
    baseFoot.position.set(side * (archHalf + 0.9), -0.6, 0);
    finishHolder.add(baseFoot);
  }
  const header = new THREE.Mesh(headerGeom, silverArmorMat);
  header.position.set(0, 12.9, 0);
  finishHolder.add(header);
  const headerCyan = new THREE.Mesh(headerGlowGeom, cyanGlowMat);
  headerCyan.position.set(0, 12.05, 0);
  finishHolder.add(headerCyan);
  const headerGold = new THREE.Mesh(headerGlowGeom, amberGlowMat);
  headerGold.scale.set(0.92, 0.72, 1.01);
  headerGold.position.set(0, 13.55, 0);
  finishHolder.add(headerGold);
  group.add(finishHolder);

  // --- 7. Four Lit Sci-Fi Ring Portal Gates ---
  const gatePositions = [
    { t: 0.21, label: 'HelixEntryGate' },
    { t: 0.37, label: 'HelixBottomGate' },
    { t: 0.635, label: 'SwitchbackGate' },
    { t: 0.825, label: 'HairpinClimbGate' },
  ];

  const gateGroup = new THREE.Group();
  gateGroup.name = 'CanyonRingPortalGates';

  for (const gp of gatePositions) {
    const f = sampleTrackAt(gp.t);
    const holder = new THREE.Group();
    holder.name = gp.label;
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(frameToMatrix(f));

    const innerRadius = Math.max(11.6, f.width * 0.5 + 2.6);
    const ringCenterY = Math.max(4.6, innerRadius * 0.36);

    const outerGeom = new THREE.TorusGeometry(innerRadius + 2.1, 2.35, 14, 40);
    geometries.push(outerGeom);
    const outerMesh = new THREE.Mesh(outerGeom, silverArmorMat);
    outerMesh.position.y = ringCenterY;
    outerMesh.scale.set(1.04, 1.0, 1.55);
    holder.add(outerMesh);

    const crownGeom = new THREE.TorusGeometry(innerRadius + 2.15, 1.05, 8, 20, Math.PI * 0.34);
    geometries.push(crownGeom);
    const crownMesh = new THREE.Mesh(crownGeom, slateTrimMat);
    crownMesh.position.set(0, ringCenterY + 1.05, 0);
    crownMesh.rotation.z = Math.PI * 0.33;
    crownMesh.scale.set(1.0, 1.0, 3.6);
    holder.add(crownMesh);

    const innerAmberGeom = new THREE.TorusGeometry(innerRadius - 0.1, 0.42, 10, 44);
    geometries.push(innerAmberGeom);
    const innerAmber = new THREE.Mesh(innerAmberGeom, amberGlowMat);
    innerAmber.position.y = ringCenterY;
    innerAmber.scale.set(1.04, 1.0, 1.75);
    holder.add(innerAmber);

    for (const side of [-1, 1]) {
      const cyanArcGeom = new THREE.TorusGeometry(innerRadius - 0.42, 0.34, 8, 18, Math.PI * 0.42);
      geometries.push(cyanArcGeom);
      const cyanArc = new THREE.Mesh(cyanArcGeom, cyanGlowMat);
      cyanArc.position.y = ringCenterY;
      cyanArc.rotation.z = side > 0 ? -Math.PI * 0.1 : Math.PI * 0.68;
      cyanArc.scale.set(1.04, 1.0, 1.9);
      holder.add(cyanArc);

      const podGeom = new THREE.BoxGeometry(2.6, 5.2, 6.2);
      geometries.push(podGeom);
      const pod = new THREE.Mesh(podGeom, slateTrimMat);
      pod.position.set(side * (f.width * 0.5 + 2.2), 1.4, 0);
      holder.add(pod);

      const podGlowGeom = new THREE.BoxGeometry(0.45, 3.4, 3.8);
      geometries.push(podGlowGeom);
      const podGlow = new THREE.Mesh(podGlowGeom, cyanGlowMat);
      podGlow.position.set(side * (f.width * 0.5 + 0.95), 1.6, 0);
      holder.add(podGlow);
    }

    const cradleGeom = new THREE.BoxGeometry(f.width + 7.2, 2.2, 5.4);
    geometries.push(cradleGeom);
    const cradle = new THREE.Mesh(cradleGeom, slateTrimMat);
    cradle.position.set(0, -beamDepth * 0.95, 0);
    holder.add(cradle);

    animatedCrystals.push(innerAmber);
    gateGroup.add(holder);
  }
  group.add(gateGroup);

  // --- 8. Animated Cyan-and-Gold Boost Pads ---
  const boostShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.08 },
    },
    vertexShader: CANYON_BOOST_VERT,
    fragmentShader: CANYON_BOOST_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  materials.push(boostShaderMat);

  const padsGroup = new THREE.Group();
  padsGroup.name = 'CanyonBoostPads';

  for (const pad of getActiveBoostPads()) {
    const padSegs = 12;
    const pPos: number[] = [];
    const pUV: number[] = [];
    const pIdx: number[] = [];
    const halfLenT = (pad.lengthMeters * 0.5) / Math.max(1, meta.totalLengthMeters);
    const halfW = pad.widthMeters * 0.5;

    for (let s = 0; s <= padSegs; s++) {
      const frac = s / padSegs;
      const tCur = pad.t - halfLenT + frac * (halfLenT * 2);
      const f = sampleTrackAt(tCur);
      const rampY = getTrackRampOffsetAt(tCur);
      for (const side of [-1, 1]) {
        const lat = pad.lateralCenter + side * halfW;
        const lift = rampY + 0.08;
        pPos.push(
          f.position.x + f.binormal.x * lat + f.normal.x * lift,
          f.position.y + f.binormal.y * lat + f.normal.y * lift,
          f.position.z + f.binormal.z * lat + f.normal.z * lift
        );
        pUV.push(side < 0 ? 0 : 1, frac);
      }
      if (s < padSegs) {
        const a = s * 2;
        const b = a + 1;
        const d0 = a + 2;
        const d1 = a + 3;
        pIdx.push(a, b, d0, b, d1, d0);
      }
    }

    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(pUV, 2));
    pg.setIndex(pIdx);
    pg.computeVertexNormals();
    geometries.push(pg);

    const mesh = new THREE.Mesh(pg, boostShaderMat);
    mesh.name = `BoostPad_${pad.id}`;
    mesh.renderOrder = 4;
    padsGroup.add(mesh);
  }
  group.add(padsGroup);

  return {
    group,
    emissiveMaterials,
    animatedCrystals,
    update: (time: number) => {
      boostShaderMat.uniforms.uTime.value = time;
      amberGlowMat.emissiveIntensity = 0.84 + 0.16 * Math.sin(time * 2.8);
      cyanGlowMat.emissiveIntensity = 0.88 + 0.14 * Math.sin(time * 3.4 + 1.1);
      chevMainMat.uniforms.uTime.value = time;
      chevEchoMat.uniforms.uTime.value = time;
      chevBorderMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      tex.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

export interface CanyonSkyPreviewRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  update: (time: number) => void;
  dispose: () => void;
}

const CANYON_SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CANYON_SKY_FRAG = `
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;

    vec3 zenith = vec3(0.03, 0.055, 0.19);
    vec3 midSky = vec3(0.075, 0.145, 0.42);
    vec3 horizon = vec3(0.24, 0.28, 0.56);
    vec3 nadir = vec3(0.11, 0.12, 0.28);

    vec3 col;
    if (y >= 0.0) {
      col = mix(horizon, midSky, smoothstep(0.0, 0.34, y));
      col = mix(col, zenith, smoothstep(0.26, 0.88, y));
    } else {
      col = mix(horizon, nadir, smoothstep(0.0, -0.45, y));
    }

    vec3 glowDir = normalize(vec3(0.22, 0.16, -0.96));
    float gd = max(0.0, dot(d, glowDir));
    col += vec3(0.28, 0.55, 0.95) * pow(gd, 5.0) * 0.28;
    col += vec3(0.62, 0.38, 0.85) * pow(max(0.0, dot(d, normalize(vec3(-0.72, 0.22, -0.58)))), 4.0) * 0.16;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createCanyonSkyPreview(): CanyonSkyPreviewRig {
  const group = new THREE.Group();
  group.name = 'CanyonSkyPreview';

  const domeGeom = new THREE.SphereGeometry(4200, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: CANYON_SKY_VERT,
    fragmentShader: CANYON_SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const domeMesh = new THREE.Mesh(domeGeom, domeMat);
  group.add(domeMesh);

  const starCount = 1100;
  const starPos = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const rand = createSeededRandom(7331);
  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const r = 3400 + rand() * 500;
    const y = Math.cos(phi) * r;
    const clampedY = y < -400 ? Math.abs(y) : y;
    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = clampedY;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;

    const tint = rand();
    const bright = 0.6 + rand() * 0.4;
    if (tint < 0.25) {
      starColors[i * 3] = 0.65 * bright;
      starColors[i * 3 + 1] = 0.88 * bright;
      starColors[i * 3 + 2] = 1.0 * bright;
    } else if (tint < 0.4) {
      starColors[i * 3] = 1.0 * bright;
      starColors[i * 3 + 1] = 0.9 * bright;
      starColors[i * 3 + 2] = 0.72 * bright;
    } else {
      starColors[i * 3] = 0.92 * bright;
      starColors[i * 3 + 1] = 0.95 * bright;
      starColors[i * 3 + 2] = 1.0 * bright;
    }
  }
  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeom.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 11,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeom, starMat);
  group.add(stars);

  const fog = new THREE.FogExp2(0x28326a, 0.00022);

  return {
    group,
    fog,
    update: (time: number) => {
      stars.rotation.y = time * 0.0025;
    },
    dispose: () => {
      domeGeom.dispose();
      domeMat.dispose();
      starGeom.dispose();
      starMat.dispose();
    },
  };
}
