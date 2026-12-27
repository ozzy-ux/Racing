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

interface CanyonGlassTextures {
  glassMap: THREE.CanvasTexture;
  glassAlpha: THREE.CanvasTexture;
  chevronLeft: THREE.CanvasTexture;
  chevronRight: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  dispose: () => void;
}

function createCanyonGlassTextures(): CanyonGlassTextures {
  const size = 512;

  // 1. Translucent sky-blue tempered glass panel texture (color + etched framing lines + lane guides)
  const gc = document.createElement('canvas');
  gc.width = size;
  gc.height = size;
  const ctx = gc.getContext('2d')!;

  // Soft icy blue-cyan glass gradient across road width
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#1e3a6e');
  grad.addColorStop(0.06, '#38bdf8');
  grad.addColorStop(0.22, '#7dd3fc');
  grad.addColorStop(0.5, '#bae6fd');
  grad.addColorStop(0.78, '#7dd3fc');
  grad.addColorStop(0.94, '#38bdf8');
  grad.addColorStop(1.0, '#1e3a6e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle diagonal glass specular sheen bands so panels read glossy & transparent at speed
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(size, 20);
  ctx.lineTo(size, 75);
  ctx.lineTo(0, 175);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 390);
  ctx.lineTo(size, 290);
  ctx.lineTo(size, 330);
  ctx.lineTo(0, 430);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Frosted subtle lane grip tracks so steering lines remain crisp & easy to read
  for (const bandX of [size * 0.27, size * 0.73]) {
    ctx.fillStyle = 'rgba(22, 62, 118, 0.28)';
    ctx.fillRect(bandX - 28, 0, 56, size);
    ctx.fillStyle = 'rgba(224, 246, 255, 0.28)';
    ctx.fillRect(bandX - 28, 0, 3, size);
    ctx.fillRect(bandX + 25, 0, 3, size);
  }

  // Etched modular glass panel cross-seams
  for (let p = 0; p < 4; p++) {
    const y = p * (size / 4);
    ctx.fillStyle = 'rgba(14, 38, 78, 0.72)';
    ctx.fillRect(0, y, size, 6);
    ctx.fillStyle = 'rgba(224, 246, 255, 0.65)';
    ctx.fillRect(0, y + 6, size, 2);
  }

  // Longitudinal glass mullion seams
  for (const sx of [size * 0.16, size * 0.38, size * 0.62, size * 0.84]) {
    ctx.fillStyle = 'rgba(18, 48, 92, 0.58)';
    ctx.fillRect(sx - 2, 0, 4, size);
    ctx.fillStyle = 'rgba(224, 248, 255, 0.45)';
    ctx.fillRect(sx + 2, 0, 2, size);
  }

  // Subtle etched corner ticks inside each glass pane
  ctx.fillStyle = 'rgba(240, 250, 255, 0.42)';
  for (let p = 0; p < 4; p++) {
    const y = p * (size / 4) + 12;
    for (const sx of [size * 0.16, size * 0.84]) {
      ctx.fillRect(sx - 5, y, 10, 2);
      ctx.fillRect(sx - 1, y - 4, 2, 10);
    }
  }

  // Flush open-edge warning stripes (amber-gold outer border + bright cyan edge line — NO fence!)
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, 12, size);
  ctx.fillRect(size - 12, 0, 12, size);
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(14, 0, 6, size);
  ctx.fillRect(size - 20, 0, 6, size);

  // Crisp center guide line & golden dashed ticks
  ctx.fillStyle = 'rgba(186, 236, 255, 0.82)';
  ctx.fillRect(size * 0.5 - 3, 0, 6, size);
  ctx.fillStyle = '#fde68a';
  for (let y = 16; y < size; y += 64) {
    ctx.fillRect(size * 0.5 - 2, y, 4, 26);
  }

  const glassMap = new THREE.CanvasTexture(gc);
  glassMap.colorSpace = THREE.SRGBColorSpace;
  glassMap.wrapS = THREE.ClampToEdgeWrapping;
  glassMap.wrapT = THREE.RepeatWrapping;
  glassMap.anisotropy = 8;

  // 2. Alpha map: clearly see-through glass panes (~38% opaque), crisp opaque seams, edges & lane guides!
  const ac = document.createElement('canvas');
  ac.width = size;
  ac.height = size;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = 'rgb(96,96,96)'; // ~38% translucent clear blue glass panes
  actx.fillRect(0, 0, size, size);

  // Slightly frostier tire tracks (~56% opacity) so cars feel planted
  for (const bandX of [size * 0.27, size * 0.73]) {
    actx.fillStyle = 'rgb(142,142,142)';
    actx.fillRect(bandX - 28, 0, 56, size);
  }

  // Opaque structural cross-seams & mullions (~88–100% opacity)
  actx.fillStyle = 'rgb(225,225,225)';
  for (let p = 0; p < 4; p++) {
    actx.fillRect(0, p * (size / 4), size, 7);
  }
  for (const sx of [size * 0.16, size * 0.38, size * 0.62, size * 0.84]) {
    actx.fillRect(sx - 2, 0, 5, size);
  }

  // Solid opaque amber edge warning strips & center line so drop-off border is unmistakable!
  actx.fillStyle = 'rgb(255,255,255)';
  actx.fillRect(0, 0, 20, size);
  actx.fillRect(size - 20, 0, 20, size);
  actx.fillRect(size * 0.5 - 3, 0, 6, size);

  const glassAlpha = new THREE.CanvasTexture(ac);
  glassAlpha.wrapS = THREE.ClampToEdgeWrapping;
  glassAlpha.wrapT = THREE.RepeatWrapping;
  glassAlpha.anisotropy = 4;

  // 3. Purple-and-yellow chevron turn boards (kept spaced outside the deck as warning signs)
  const makeChevronTex = (pointLeft: boolean): THREE.CanvasTexture => {
    const w = 512;
    const h = 128;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d')!;

    cx.fillStyle = '#d6e3ff';
    cx.fillRect(0, 0, w, h);

    const g = cx.createLinearGradient(0, 6, 0, h - 6);
    g.addColorStop(0, '#7e48f5');
    g.addColorStop(0.5, '#6830df');
    g.addColorStop(1, '#4f20b8');
    cx.fillStyle = g;
    cx.fillRect(8, 8, w - 16, h - 16);

    cx.strokeStyle = 'rgba(230,222,255,0.65)';
    cx.lineWidth = 3;
    cx.strokeRect(11, 11, w - 22, h - 22);

    const count = 6;
    const spacing = (w - 40) / count;
    for (let i = 0; i < count; i++) {
      const centerX = 20 + spacing * (i + 0.5);
      const midY = h * 0.5;
      const tipX = pointLeft ? centerX - 24 : centerX + 24;
      const tailX = pointLeft ? centerX + 12 : centerX - 12;
      const outerTailX = pointLeft ? tailX + 18 : tailX - 18;
      const outerTipX = pointLeft ? tipX + 18 : tipX - 18;

      cx.beginPath();
      cx.moveTo(tailX, 20);
      cx.lineTo(tipX, midY);
      cx.lineTo(tailX, h - 20);
      cx.lineTo(outerTailX, h - 20);
      cx.lineTo(outerTipX, midY);
      cx.lineTo(outerTailX, 20);
      cx.closePath();

      cx.fillStyle = '#fde047';
      cx.fill();
      cx.strokeStyle = '#ffffff';
      cx.lineWidth = 2.5;
      cx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  const chevronLeft = makeChevronTex(true);
  const chevronRight = makeChevronTex(false);

  // 4. Sci-fi cyan/white checkered finish strip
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
  checker.anisotropy = 4;

  return {
    glassMap,
    glassAlpha,
    chevronLeft,
    chevronRight,
    checker,
    dispose: () => {
      glassMap.dispose();
      glassAlpha.dispose();
      chevronLeft.dispose();
      chevronRight.dispose();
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
 * - See-through tinted sky-glass road deck with etched seams & flush warning borders
 * - ZERO raised edge fences/rails — completely honest open-edge drop-offs!
 * - Open skeleton structural steel girders & cross-ribs visible straight through the glass
 * - Red-Rock Gorge tight RIGHT-LEFT-RIGHT chicane + Blind Crest Jump chasm cutout
 * - Flush amber-gold & cyan deck-edge glow strips
 * - Spaced purple-and-yellow chevron warning boards set well outside sharp curves
 * - Futuristic Start/Finish gantry, 4 lit Ring Portal Gates, and animated boost pads
 */
export function buildCanyonTrack(): TrackBuildResult {
  const group = new THREE.Group();
  group.name = 'SpaceCanyonGlassTrack';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const emissiveMaterials: THREE.MeshLambertMaterial[] = [];
  const animatedCrystals: THREE.Object3D[] = [];
  const tex = createCanyonGlassTextures();

  const meta = getTrackMetadata('canyon');
  const gap = getActiveTrackGap();
  const SEGMENTS = 1080;
  const CROSS_SEGS = 6;
  const frames = sampleTrackArray(SEGMENTS);
  const uvTileLength = 24;
  const totalV = meta.totalLengthMeters / uvTileLength;
  const beamDepth = TRACK_DECK_THICKNESS * 0.52;

  const isGapSeg = (i: number): boolean => isInTrackGap((i + 0.5) / SEGMENTS);

  // Materials
  const glassRoadMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff4ff,
    map: tex.glassMap,
    alphaMap: tex.glassAlpha,
    transparent: true,
    opacity: 0.96, // driven precisely by alphaMap (panes ~0.38, seams ~0.88, edges 1.0)
    roughness: 0.14,
    metalness: 0.14,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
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
  materials.push(glassRoadMat, frameSteelMat, silverArmorMat, slateTrimMat, amberGlowMat, cyanGlowMat);
  emissiveMaterials.push(amberGlowMat, cyanGlowMat);

  // --- 1. See-Through Glass Road Deck Ribbon ---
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

  const roadMesh = new THREE.Mesh(roadGeom, glassRoadMat);
  roadMesh.name = 'CanyonGlassRoadSurface';
  roadMesh.renderOrder = 2;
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
  const ribStep = 4; // ~11.6m between crisp glass support ribs
  const maxRibs = Math.ceil(SEGMENTS / ribStep);
  const ribInst = new THREE.InstancedMesh(ribGeom, frameSteelMat, maxRibs);
  ribInst.name = 'CanyonGlassCrossRibs';
  const tmpM = new THREE.Matrix4();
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
    ribInst.setMatrixAt(rIdx++, tmpM.clone().multiply(tmpOff).multiply(tmpScale));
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

  // --- 5. Spaced Floating Chevron Warning Boards (set outside deck edge — NOT a fence!) ---
  const boardGeom = new THREE.BoxGeometry(0.42, 2.25, 8.8);
  const boardSupportGeom = new THREE.BoxGeometry(0.28, 1.6, 0.28);
  geometries.push(boardGeom, boardSupportGeom);

  const boardFrameMat = new THREE.MeshStandardMaterial({
    color: 0x2a3553,
    roughness: 0.38,
    metalness: 0.6,
  });
  const boardLeftFaceMat = new THREE.MeshBasicMaterial({ map: tex.chevronLeft });
  const boardRightFaceMat = new THREE.MeshBasicMaterial({ map: tex.chevronRight });
  materials.push(boardFrameMat, boardLeftFaceMat, boardRightFaceMat);

  const chevRightTurnMats = [
    boardRightFaceMat,
    boardFrameMat,
    boardFrameMat,
    boardFrameMat,
    boardFrameMat,
    boardFrameMat,
  ];
  const chevLeftTurnMats = [
    boardFrameMat,
    boardLeftFaceMat,
    boardFrameMat,
    boardFrameMat,
    boardFrameMat,
    boardFrameMat,
  ];

  const chevronGroup = new THREE.Group();
  chevronGroup.name = 'CanyonChevronWarningSigns';
  for (let i = 0; i < SEGMENTS; i += 14) {
    if (isGapSeg(i)) continue;
    const f = frames[i];
    if (Math.abs(f.t - 0.04) < 0.025) continue;
    if (Math.abs(f.curvature) < 0.0038) continue;

    const outsideSign = f.curvature > 0 ? -1 : 1;
    const rampY = getTrackRampOffsetAt(f.t);
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(frameToMatrix(f));

    // Set 3.4m OUTSIDE the open deck edge so drivers see clear empty space past the glass edge
    const signX = outsideSign * (f.width * 0.5 + 3.4);
    const bMesh = new THREE.Mesh(
      boardGeom,
      f.curvature > 0 ? chevRightTurnMats : chevLeftTurnMats
    );
    bMesh.position.set(signX, rampY + 2.4, 0);
    holder.add(bMesh);

    const strut = new THREE.Mesh(boardSupportGeom, frameSteelMat);
    strut.position.set(signX, rampY + 0.55, 0);
    holder.add(strut);
    chevronGroup.add(holder);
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
