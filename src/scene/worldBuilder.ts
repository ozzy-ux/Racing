import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom, fbm2D, pick, range } from './seededRandom';
import { sampleTrackArray, sampleTrackAt, minClearanceFromTrack, TrackFrame, WORLD_SCALE } from './trackMath';
import { LIGHTING_MOODS, LightingMood } from './skyAndLighting';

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
  applyMood: (mood: LightingMood) => void;
  update: (time: number) => void;
  dispose: () => void;
}

const CRYSTAL_PALETTES = [
  { name: 'cyan', base: 0x0e7490, mid: 0x22d3ee, tip: 0xcffafe },
  { name: 'amethyst', base: 0x6b21a8, mid: 0xa855f7, tip: 0xf3e8ff },
  { name: 'crimson', base: 0x9f1239, mid: 0xf43f5e, tip: 0xffe4e6 },
  { name: 'amber', base: 0xb45309, mid: 0xf59e0b, tip: 0xfef3c7 },
  { name: 'emerald', base: 0x065f46, mid: 0x10b981, tip: 0xd1fae5 },
] as const;

// Cohesive alpine-slate & muted botanical low-poly palette matching the dark slate road & drift cars
const GRASS_TOP_COLORS = [0x4c7e5d, 0x578c66, 0x437054, 0x5e966c] as const;
const TURF_RIM_COLORS = [0x6d5a4b, 0x7a6554, 0x5f4e42] as const;
const ROCK_UPPER_COLORS = [0x6b7482, 0x788291, 0x5e6775] as const;
const ROCK_LOWER_COLORS = [0x3d4554, 0x485161, 0x343b48] as const;
const PINE_COLORS = [0x2a5746, 0x346b54, 0x224a3c, 0x3f7a5e] as const;
const BLOSSOM_COLORS = [0xf29f91, 0xf7b8a8, 0xe88374, 0xfcd5c8] as const;
const BIRCH_COLORS = [0xd99b43, 0xe3b359, 0xc78432] as const;
const STONE_ARCH_COLORS = [0xdce2eb, 0xc5cdd9, 0xe9edf3] as const;

interface IslandSpec {
  x: number;
  y: number;
  z: number;
  radius: number; // abstract grid radius (multiplied by voxelSize to get world radius)
  depth: number; // underside depth factor
  voxelSize: number; // preserved scale factor so island footprints remain consistent
  seed: number;
  hasWaterfall?: boolean;
  waterfallAngle?: number;
  waterfallDrop?: number;
  waterfallWidth?: number;
  hasRuins?: boolean;
  hasGiantCrystal?: boolean;
  crystalPaletteIdx?: number;
  treeCount?: number;
  tier: 'hero' | 'mid' | 'horizon';
}

const WATERFALL_VERT = `
  varying vec2 vUv;
  varying float vYNorm;
  void main() {
    vUv = uv;
    vYNorm = uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATERFALL_FRAG = `
  uniform float uTime;
  uniform float uGlow;
  uniform vec3 uDeepColor;
  uniform vec3 uBrightColor;
  uniform vec3 uFoamColor;
  varying vec2 vUv;
  varying float vYNorm;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash11(i.x + i.y * 57.0);
    float b = hash11(i.x + 1.0 + i.y * 57.0);
    float c = hash11(i.x + (i.y + 1.0) * 57.0);
    float d = hash11(i.x + 1.0 + (i.y + 1.0) * 57.0);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Smooth silky flowing water curtains (no chunky voxel grid)
    float s1 = noise2(vec2(vUv.x * 11.0, vUv.y * 4.5 + uTime * 1.45));
    float s2 = noise2(vec2(vUv.x * 22.0 + 3.7, vUv.y * 8.0 + uTime * 2.15));
    float ribbon = smoothstep(0.28, 0.85, s1 * 0.65 + s2 * 0.35);

    // Subtle crisp vertical specular streaks
    float shimmer = pow(max(0.0, sin(vUv.x * 26.0 + s1 * 2.2)), 4.0) * smoothstep(0.3, 0.9, s2);

    float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float topFoam = smoothstep(0.84, 0.99, vYNorm) * (0.72 + 0.28 * s2);
    float bottomFade = smoothstep(0.0, 0.30, vYNorm);

    vec3 col = mix(uDeepColor, uBrightColor, ribbon * 0.78 + s1 * 0.22);
    col = mix(col, uFoamColor, topFoam * 0.9 + shimmer * 0.52);
    col *= (0.86 + 0.14 * sin(vYNorm * 8.0 + uTime * 2.4)) * uGlow;

    float alpha = (0.68 + ribbon * 0.28 + shimmer * 0.14) * edgeFade * bottomFade;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// --- Low-Poly BufferGeometry Utilities (non-indexed position/normal/color for guaranteed clean merging) ---

const _tmpColor = new THREE.Color();
const _tmpColorB = new THREE.Color();

function makeFlatColoredGeom(
  positions: number[],
  colors: number[]
): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

function pushTri(
  posOut: number[],
  colOut: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  cA: THREE.Color,
  cB: THREE.Color = cA,
  cC: THREE.Color = cA
): void {
  posOut.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  colOut.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b);
}

/**
 * Converts any Three.js BufferGeometry into a non-indexed geometry carrying ONLY
 * position, normal, and linear vertex color so mergeGeometries() always succeeds cleanly.
 */
function normalizeLowPolyGeom(
  src: THREE.BufferGeometry,
  colorHex: number,
  topColorHex?: number,
  matrix?: THREE.Matrix4,
  jitter = 0.03,
  rng?: () => number
): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  if (g.getAttribute('tangent')) g.deleteAttribute('tangent');
  if (matrix) g.applyMatrix4(matrix);
  g.computeVertexNormals();
  g.computeBoundingBox();

  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const colArr = new Float32Array(count * 3);
  _tmpColor.setHex(colorHex);
  const useGrad = topColorHex !== undefined && g.boundingBox !== null;
  if (useGrad && g.boundingBox) _tmpColorB.setHex(topColorHex);
  const minY = g.boundingBox ? g.boundingBox.min.y : 0;
  const spanY = g.boundingBox ? Math.max(0.001, g.boundingBox.max.y - g.boundingBox.min.y) : 1;

  for (let i = 0; i < count; i += 3) {
    const faceShift = jitter > 0 && rng ? (rng() - 0.5) * jitter : 0;
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      let r = _tmpColor.r;
      let gr = _tmpColor.g;
      let b = _tmpColor.b;
      if (useGrad) {
        const t = Math.max(0, Math.min(1, (pos.getY(idx) - minY) / spanY));
        r = THREE.MathUtils.lerp(r, _tmpColorB.r, t);
        gr = THREE.MathUtils.lerp(gr, _tmpColorB.g, t);
        b = THREE.MathUtils.lerp(b, _tmpColorB.b, t);
      }
      colArr[idx * 3] = Math.max(0, Math.min(1, r + faceShift));
      colArr[idx * 3 + 1] = Math.max(0, Math.min(1, gr + faceShift));
      colArr[idx * 3 + 2] = Math.max(0, Math.min(1, b + faceShift));
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  return g;
}

function appendNormalizedMesh(
  targetPos: number[],
  targetCol: number[],
  src: THREE.BufferGeometry,
  colorHex: number,
  topColorHex: number | undefined,
  matrix: THREE.Matrix4 | undefined,
  rng: () => number,
  jitter = 0.03
): void {
  const g = normalizeLowPolyGeom(src, colorHex, topColorHex, matrix, jitter, rng);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const c = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    targetPos.push(p.getX(i), p.getY(i), p.getZ(i));
    targetCol.push(c.getX(i), c.getY(i), c.getZ(i));
  }
  g.dispose();
}

/**
 * Stamps a sharp hexagonal faceted low-poly crystal spire (prism shaft + tapered pyramid tip)
 * anchored flush at `basePos` along `dir`.
 */
function appendCrystalShard(
  posOut: number[],
  colOut: number[],
  basePos: THREE.Vector3,
  dir: THREE.Vector3,
  radius: number,
  shaftLen: number,
  tipLen: number,
  sides: number,
  baseHex: number,
  midHex: number,
  tipHex: number,
  spinAngle: number
): void {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const cBase = new THREE.Color(baseHex);
  const cMid = new THREE.Color(midHex);
  const cTip = new THREE.Color(tipHex);

  const ring0: THREE.Vector3[] = [];
  const ring1: THREE.Vector3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = spinAngle + (i / sides) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const taper = 0.86;
    ring0.push(new THREE.Vector3(ca * radius, 0, sa * radius).applyQuaternion(q).add(basePos));
    ring1.push(new THREE.Vector3(ca * radius * taper, shaftLen, sa * radius * taper).applyQuaternion(q).add(basePos));
  }
  const tipPt = new THREE.Vector3(0, shaftLen + tipLen, 0).applyQuaternion(q).add(basePos);
  const botCenter = basePos.clone();

  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    // Slight per-facet hue shimmer for crisp faceted gemstone sparkle
    const shade = i % 2 === 0 ? 1.0 : 0.88;
    const fBase = cBase.clone().multiplyScalar(shade);
    const fMid = cMid.clone().multiplyScalar(shade);
    const fTip = cTip.clone().multiplyScalar(i % 2 === 0 ? 1.05 : 0.94);

    // Outward winding when theta increases from +X toward +Z: (b0, t0, b1) & (b1, t0, t1)
    pushTri(posOut, colOut, ring0[i], ring1[i], ring0[ni], fBase, fMid, fBase);
    pushTri(posOut, colOut, ring0[ni], ring1[i], ring1[ni], fBase, fMid, fMid);
    // Pyramid tip cap: (t0, tip, t1) points outward
    pushTri(posOut, colOut, ring1[i], tipPt, ring1[ni], fMid, fTip, fMid);
    // Base cap facing downward (-Y)
    pushTri(posOut, colOut, botCenter, ring0[i], ring0[ni], cBase, cBase, cBase);
  }
}

/**
 * Stamps a multi-shard low-poly crystal formation grounded in a faceted dark-slate rock collar.
 */
function appendCrystalCluster(
  rockPos: number[],
  rockCol: number[],
  crysPos: number[],
  crysCol: number[],
  center: THREE.Vector3,
  paletteIdx: number,
  worldHeight: number,
  spireCount: number,
  rng: () => number,
  inverted = false
): void {
  const pal = CRYSTAL_PALETTES[paletteIdx % CRYSTAL_PALETTES.length];
  const signY = inverted ? -1 : 1;

  // Faceted slate mineral collar seating the crystal cluster solidly into rock/grass
  const collarGeom = new THREE.CylinderGeometry(worldHeight * 0.24, worldHeight * 0.36, worldHeight * 0.14, 7);
  const collarMat = new THREE.Matrix4().compose(
    center.clone().add(new THREE.Vector3(0, signY * worldHeight * 0.03, 0)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * Math.PI, 0)),
    new THREE.Vector3(1, 1, 1)
  );
  appendNormalizedMesh(rockPos, rockCol, collarGeom, pick(rng, ROCK_LOWER_COLORS), pick(rng, ROCK_UPPER_COLORS), collarMat, rng, 0.04);
  collarGeom.dispose();

  for (let s = 0; s < spireCount; s++) {
    const isMain = s === 0;
    const h = worldHeight * (isMain ? 1.0 : range(rng, 0.44, 0.78));
    const r = h * (isMain ? 0.17 : range(rng, 0.14, 0.19));
    const angle = (s / spireCount) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const lean = isMain ? range(rng, 0.04, 0.12) : range(rng, 0.26, 0.56);
    const offDist = isMain ? 0 : worldHeight * range(rng, 0.1, 0.24);

    const shardBase = new THREE.Vector3(
      center.x + Math.cos(angle) * offDist,
      center.y - signY * h * 0.06,
      center.z + Math.sin(angle) * offDist
    );
    const shardDir = new THREE.Vector3(Math.cos(angle) * lean, signY, Math.sin(angle) * lean).normalize();

    appendCrystalShard(
      crysPos,
      crysCol,
      shardBase,
      shardDir,
      r,
      h * 0.62,
      h * 0.38,
      6,
      pal.base,
      pal.mid,
      pal.tip,
      rng() * Math.PI * 2
    );
  }
}

/**
 * Stamps a crisp faceted low-poly alpine pine OR broadleaf/blossom tree seated flush at `basePos`.
 */
function appendLowPolyTree(
  solidPos: number[],
  solidCol: number[],
  basePos: THREE.Vector3,
  scale: number,
  style: 'pine' | 'blossom' | 'birch',
  rng: () => number
): void {
  const yaw = rng() * Math.PI * 2;
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();

  if (style === 'pine') {
    const trunkH = 3.2 * scale;
    const trunkG = new THREE.CylinderGeometry(0.32 * scale, 0.52 * scale, trunkH, 5);
    _q.setFromEuler(_e.set(range(rng, -0.04, 0.04), yaw, range(rng, -0.04, 0.04)));
    _m.compose(new THREE.Vector3(basePos.x, basePos.y + trunkH * 0.42, basePos.z), _q, _s.set(1, 1, 1));
    appendNormalizedMesh(solidPos, solidCol, trunkG, 0x45352c, 0x5c473b, _m, rng, 0.025);
    trunkG.dispose();

    // 3–4 stacked rotated low-poly conifer tiers
    const tiers = rng() > 0.45 ? 4 : 3;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const tierR = THREE.MathUtils.lerp(2.75, 1.05, f) * scale * range(rng, 0.92, 1.08);
      const tierH = THREE.MathUtils.lerp(3.4, 2.7, f) * scale;
      const tierY = basePos.y + trunkH * 0.72 + t * 2.15 * scale;
      const coneG = new THREE.ConeGeometry(tierR, tierH, 6, 1);
      _q.setFromEuler(_e.set(range(rng, -0.05, 0.05), yaw + t * 0.58, range(rng, -0.05, 0.05)));
      _m.compose(new THREE.Vector3(basePos.x, tierY + tierH * 0.45, basePos.z), _q, _s.set(1, 1, 1));
      const baseHex = pick(rng, PINE_COLORS);
      appendNormalizedMesh(solidPos, solidCol, coneG, baseHex, t === tiers - 1 ? 0x5ca174 : undefined, _m, rng, 0.035);
      coneG.dispose();
    }
  } else {
    const palette = style === 'blossom' ? BLOSSOM_COLORS : BIRCH_COLORS;
    const trunkH = 3.8 * scale;
    const leanX = range(rng, -0.14, 0.14);
    const leanZ = range(rng, -0.14, 0.14);
    const trunkG = new THREE.CylinderGeometry(0.26 * scale, 0.5 * scale, trunkH, 5);
    _q.setFromEuler(_e.set(leanX, yaw, leanZ));
    _m.compose(new THREE.Vector3(basePos.x, basePos.y + trunkH * 0.44, basePos.z), _q, _s.set(1, 1, 1));
    appendNormalizedMesh(
      solidPos,
      solidCol,
      trunkG,
      style === 'birch' ? 0xcfd4dc : 0x523b38,
      style === 'birch' ? 0xeef1f5 : 0x6b4f4a,
      _m,
      rng,
      0.02
    );
    trunkG.dispose();

    // Overlapping sculpted faceted icosahedral canopy clusters
    const topCenter = new THREE.Vector3(
      basePos.x + Math.sin(leanZ) * -trunkH * 0.42,
      basePos.y + trunkH * 0.94,
      basePos.z + Math.sin(leanX) * trunkH * 0.42
    );
    const puffOffsets = [
      { ox: 0, oy: 0.9, oz: 0, r: 2.35 },
      { ox: 1.45, oy: 0.15, oz: 0.7, r: 1.65 },
      { ox: -1.35, oy: 0.2, oz: -0.6, r: 1.75 },
      { ox: 0.2, oy: 0.0, oz: -1.35, r: 1.45 },
    ];
    for (const pf of puffOffsets) {
      const puffG = new THREE.IcosahedronGeometry(pf.r * scale, 0);
      _q.setFromEuler(_e.set(rng() * 0.8, rng() * Math.PI, rng() * 0.8));
      _m.compose(
        new THREE.Vector3(topCenter.x + pf.ox * scale, topCenter.y + pf.oy * scale, topCenter.z + pf.oz * scale),
        _q,
        _s.set(range(rng, 0.92, 1.15), range(rng, 0.72, 0.92), range(rng, 0.92, 1.15))
      );
      appendNormalizedMesh(solidPos, solidCol, puffG, pick(rng, palette), undefined, _m, rng, 0.04);
      puffG.dispose();
    }
  }
}

/**
 * Stamps a sleek low-poly twin-column limestone arch pavilion & glowing diamond beacon on hero islands.
 */
function appendLowPolyRuins(
  solidPos: number[],
  solidCol: number[],
  crysPos: number[],
  crysCol: number[],
  center: THREE.Vector3,
  scale: number,
  rng: () => number
): void {
  const yaw = rng() * Math.PI * 2;
  const rootM = new THREE.Matrix4().compose(center, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
  const _m = new THREE.Matrix4();
  const _loc = new THREE.Matrix4();

  // Grounded octagonal stone plinth
  const plinthG = new THREE.CylinderGeometry(6.4 * scale, 7.2 * scale, 1.5 * scale, 8);
  _loc.makeTranslation(0, 0.25 * scale, 0);
  _m.multiplyMatrices(rootM, _loc);
  appendNormalizedMesh(solidPos, solidCol, plinthG, 0x475569, 0x64748b, _m, rng, 0.02);
  plinthG.dispose();

  // Twin sleek tapered white columns + crimson motorsport-accent collars
  const colH = 8.4 * scale;
  const colG = new THREE.CylinderGeometry(0.68 * scale, 0.95 * scale, colH, 6);
  const capG = new THREE.BoxGeometry(2.1 * scale, 0.65 * scale, 2.1 * scale);
  const trimG = new THREE.CylinderGeometry(0.88 * scale, 0.98 * scale, 0.48 * scale, 6);
  for (const s of [-1, 1]) {
    _loc.makeTranslation(s * 3.8 * scale, 0.85 * scale + colH * 0.5, 0);
    _m.multiplyMatrices(rootM, _loc);
    appendNormalizedMesh(solidPos, solidCol, colG, pick(rng, STONE_ARCH_COLORS), 0xf1f5f9, _m, rng, 0.015);

    _loc.makeTranslation(s * 3.8 * scale, 1.25 * scale, 0);
    _m.multiplyMatrices(rootM, _loc);
    appendNormalizedMesh(solidPos, solidCol, trimG, 0xdf3a43, undefined, _m, rng, 0.01);

    _loc.makeTranslation(s * 3.8 * scale, 0.95 * scale + colH, 0);
    _m.multiplyMatrices(rootM, _loc);
    appendNormalizedMesh(solidPos, solidCol, capG, 0x262d3b, 0x3b4456, _m, rng, 0.015);
  }
  colG.dispose();
  capG.dispose();
  trimG.dispose();

  // Sleek cantilevered overhead lintel beam
  const lintelG = new THREE.BoxGeometry(10.8 * scale, 1.35 * scale, 2.4 * scale);
  _loc.makeTranslation(0, 1.9 * scale + colH, 0);
  _m.multiplyMatrices(rootM, _loc);
  appendNormalizedMesh(solidPos, solidCol, lintelG, 0xeef2f6, 0xffffff, _m, rng, 0.01);
  lintelG.dispose();

  const stripeG = new THREE.BoxGeometry(11.1 * scale, 0.34 * scale, 2.55 * scale);
  _loc.makeTranslation(0, 2.62 * scale + colH, 0);
  _m.multiplyMatrices(rootM, _loc);
  appendNormalizedMesh(solidPos, solidCol, stripeG, 0xdf3a43, undefined, _m, rng, 0.01);
  stripeG.dispose();

  // Floating glowing golden octahedral beacon diamond inside the monument arch
  const gemG = new THREE.OctahedronGeometry(1.4 * scale, 0);
  _loc.makeTranslation(0, 5.2 * scale, 0);
  _m.multiplyMatrices(rootM, _loc);
  appendNormalizedMesh(crysPos, crysCol, gemG, 0xf59e0b, 0xfef08a, _m, rng, 0.02);
  gemG.dispose();
}

/**
 * Builds one faceted low-poly floating island with sculpted rock cone, terraced grass plateau,
 * trees, crystal formations, optional ruins, and silky flowing waterfall.
 */
function buildFloatingIsland(
  spec: IslandSpec,
  solidMat: THREE.Material,
  crystalMat: THREE.Material,
  waterPoolMat: THREE.Material,
  waterfallShaderMat: THREE.ShaderMaterial,
  glowVeilMat: THREE.Material,
  disposables: { geoms: THREE.BufferGeometry[] }
): { group: THREE.Group; waterfallLipWorld?: THREE.Vector3; waterfallWidth?: number; waterfallDrop?: number } {
  const rng = createSeededRandom(spec.seed);
  const islandGroup = new THREE.Group();
  islandGroup.position.set(spec.x, spec.y, spec.z);

  const solidPos: number[] = [];
  const solidCol: number[] = [];
  const crysPos: number[] = [];
  const crysCol: number[] = [];
  const waterPos: number[] = [];
  const waterCol: number[] = [];

  const worldR = spec.radius * spec.voxelSize;
  const worldDepth = spec.depth * spec.voxelSize;
  const segs = spec.tier === 'hero' ? 16 : spec.tier === 'mid' ? 12 : 10;
  const depthRings = spec.tier === 'hero' ? 5 : 4;

  const wfAngle = spec.waterfallAngle ?? 0;
  const wfDirX = Math.cos(wfAngle);
  const wfDirZ = Math.sin(wfAngle);

  // Build organic radial rim contour
  const rimPts: Array<{ x: number; z: number; y: number; r: number; a: number }> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const nEdge = fbm2D(Math.cos(a) * 1.9 + spec.seed * 0.17, Math.sin(a) * 1.9 + spec.seed * 0.31, 3, spec.seed);
    const localR = worldR * (0.86 + nEdge * 0.34);
    const x = Math.cos(a) * localR;
    const z = Math.sin(a) * localR;
    const hN = fbm2D(x * 0.03, z * 0.03, 2, spec.seed + 71);
    let y = (hN - 0.5) * (spec.tier === 'hero' ? 3.2 : 1.9);
    // Keep lip level near waterfall channel
    if (spec.hasWaterfall) {
      const dAng = Math.abs(Math.atan2(Math.sin(a - wfAngle), Math.cos(a - wfAngle)));
      if (dAng < 0.48) y = THREE.MathUtils.lerp(-0.4, y, dAng / 0.48);
    }
    rimPts.push({ x, z, y, r: localR, a });
  }

  // Helper to sample contoured plateau height at any local (x, z)
  const sampleTopY = (x: number, z: number): number => {
    const hN = fbm2D(x * 0.03, z * 0.03, 2, spec.seed + 71);
    const distNorm = Math.min(1, Math.hypot(x, z) / worldR);
    return (hN - 0.5) * (spec.tier === 'hero' ? 3.2 : 1.9) + (1 - distNorm * distNorm) * (spec.tier === 'hero' ? 2.8 : 1.5);
  };

  // --- Top Grass Plateau (outer ring + mid terrace ring + raised center) ---
  const centerY = sampleTopY(0, 0);
  const centerPt = new THREE.Vector3(0, centerY, 0);
  const midTopRing: THREE.Vector3[] = [];
  const topRimRing: THREE.Vector3[] = [];
  const turfBotRing: THREE.Vector3[] = [];

  for (let i = 0; i < segs; i++) {
    const rp = rimPts[i];
    const mx = rp.x * 0.54;
    const mz = rp.z * 0.54;
    midTopRing.push(new THREE.Vector3(mx, sampleTopY(mx, mz), mz));
    topRimRing.push(new THREE.Vector3(rp.x, rp.y, rp.z));
    // Slightly overhanging turf lip curving under the grass edge
    turfBotRing.push(new THREE.Vector3(rp.x * 0.96, rp.y - (spec.tier === 'hero' ? 2.8 : 2.1), rp.z * 0.96));
  }

  const grassCenterCol = new THREE.Color(pick(rng, GRASS_TOP_COLORS));
  for (let i = 0; i < segs; i++) {
    const ni = (i + 1) % segs;
    const cInner = new THREE.Color(pick(rng, GRASS_TOP_COLORS));
    const cOuter = new THREE.Color(pick(rng, GRASS_TOP_COLORS));
    const cTurf = new THREE.Color(pick(rng, TURF_RIM_COLORS));

    // Top faces pointing UP (+Y): winding (inner, outer_next, outer_curr)
    pushTri(solidPos, solidCol, centerPt, midTopRing[ni], midTopRing[i], grassCenterCol, cInner, cInner);
    pushTri(solidPos, solidCol, midTopRing[i], midTopRing[ni], topRimRing[ni], cInner, cInner, cOuter);
    pushTri(solidPos, solidCol, midTopRing[i], topRimRing[ni], topRimRing[i], cInner, cOuter, cOuter);

    // Beveled soil/turf overhang skirt pointing OUTWARD: (u0, u1, d0) & (u1, d1, d0)
    pushTri(solidPos, solidCol, topRimRing[i], topRimRing[ni], turfBotRing[i], cTurf, cTurf, cTurf);
    pushTri(solidPos, solidCol, topRimRing[ni], turfBotRing[ni], turfBotRing[i], cTurf, cTurf, cTurf);
  }

  // --- Sculpted Faceted Underside Rock Cone (organic multi-ring crags down to jagged spike) ---
  const rockRings: THREE.Vector3[][] = [turfBotRing];
  for (let d = 1; d < depthRings; d++) {
    const f = d / depthRings;
    // Slight inward belly curve then sharp taper near bottom tip
    const shrink = Math.pow(1 - f, 0.88) * 0.92;
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const rp = rimPts[i];
      const crag = fbm2D(rp.x * 0.045 + d * 1.7, rp.z * 0.045 + d * 2.3, 2, spec.seed + 313 + d * 19);
      const rad = rp.r * shrink * (0.72 + crag * 0.56);
      const drop = worldDepth * Math.pow(f, 1.12) * (0.78 + crag * 0.42);
      ring.push(new THREE.Vector3(Math.cos(rp.a) * rad, -drop, Math.sin(rp.a) * rad));
    }
    rockRings.push(ring);
  }

  const tipPt = new THREE.Vector3(
    range(rng, -worldR * 0.08, worldR * 0.08),
    -worldDepth * range(rng, 1.0, 1.16),
    range(rng, -worldR * 0.08, worldR * 0.08)
  );

  for (let d = 0; d < rockRings.length - 1; d++) {
    const rA = rockRings[d];
    const rB = rockRings[d + 1];
    const f = d / Math.max(1, rockRings.length - 1);
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      const cA = new THREE.Color(pick(rng, f < 0.5 ? ROCK_UPPER_COLORS : ROCK_LOWER_COLORS));
      const cB = new THREE.Color(pick(rng, f < 0.35 ? ROCK_UPPER_COLORS : ROCK_LOWER_COLORS));
      // Outward winding for descending ring: (u0, u1, d0) & (u1, d1, d0)
      pushTri(solidPos, solidCol, rA[i], rA[ni], rB[i], cA, cA, cB);
      pushTri(solidPos, solidCol, rA[ni], rB[ni], rB[i], cA, cB, cB);
    }
  }

  // Closing underside tip cone
  const lastRing = rockRings[rockRings.length - 1];
  const tipCol = new THREE.Color(ROCK_LOWER_COLORS[2]);
  for (let i = 0; i < segs; i++) {
    const ni = (i + 1) % segs;
    const cTop = new THREE.Color(pick(rng, ROCK_LOWER_COLORS));
    pushTri(solidPos, solidCol, lastRing[i], lastRing[ni], tipPt, cTop, cTop, tipCol);
  }

  // Secondary craggy hanging rock buttresses around hero/mid islands for dramatic silhouette
  const shardCount = spec.tier === 'hero' ? 4 : spec.tier === 'mid' ? 2 : 0;
  for (let k = 0; k < shardCount; k++) {
    const a = rng() * Math.PI * 2;
    const dist = worldR * range(rng, 0.38, 0.65);
    const sH = worldDepth * range(rng, 0.25, 0.45);
    const sR = worldR * range(rng, 0.14, 0.24);
    const sG = new THREE.ConeGeometry(sR, sH, 5);
    const _m = new THREE.Matrix4().compose(
      new THREE.Vector3(Math.cos(a) * dist, -worldDepth * range(rng, 0.24, 0.42) - sH * 0.25, Math.sin(a) * dist),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI + range(rng, -0.18, 0.18), rng() * Math.PI, range(rng, -0.18, 0.18))),
      new THREE.Vector3(1, 1, 1)
    );
    appendNormalizedMesh(solidPos, solidCol, sG, ROCK_LOWER_COLORS[k % ROCK_LOWER_COLORS.length], ROCK_UPPER_COLORS[0], _m, rng, 0.04);
    sG.dispose();
  }

  // --- Optional Spring Pool & Stream leading flush to the Waterfall Lip ---
  let waterfallLipWorld: THREE.Vector3 | undefined;
  const wfWidth = spec.waterfallWidth ?? (spec.tier === 'hero' ? 14 : 9);
  if (spec.hasWaterfall) {
    // Evaluate the exact outer rim radius along wfAngle so the waterfall pours cleanly off the cliff edge
    const wfEdgeNoise = fbm2D(
      wfDirX * 1.9 + spec.seed * 0.17,
      wfDirZ * 1.9 + spec.seed * 0.31,
      3,
      spec.seed
    );
    const wfRimR = worldR * (0.86 + wfEdgeNoise * 0.34);

    const poolR = Math.min(wfRimR * 0.4, wfWidth * 0.85);
    const poolCenterX = wfDirX * (wfRimR * 0.3);
    const poolCenterZ = wfDirZ * (wfRimR * 0.3);
    const poolY = Math.max(0.25, sampleTopY(poolCenterX, poolCenterZ) * 0.52 + 0.35);
    const poolG = new THREE.CylinderGeometry(poolR, poolR * 0.92, 0.65, 8);
    const poolM = new THREE.Matrix4().makeTranslation(poolCenterX, poolY, poolCenterZ);
    appendNormalizedMesh(waterPos, waterCol, poolG, 0x0ea5e9, 0x67e8f9, poolM, rng, 0.02);
    poolG.dispose();

    const lipDist = wfRimR * 1.01;
    const lx = wfDirX * lipDist;
    const lz = wfDirZ * lipDist;
    const ly = -0.25;
    const streamLen = Math.max(2, lipDist - wfRimR * 0.25);
    const streamG = new THREE.BoxGeometry(wfWidth * 0.72, 0.55, streamLen);
    const streamQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(wfDirX, wfDirZ), 0));
    const streamM = new THREE.Matrix4().compose(
      new THREE.Vector3(wfDirX * (lipDist - streamLen * 0.49), poolY - 0.15, wfDirZ * (lipDist - streamLen * 0.49)),
      streamQ,
      new THREE.Vector3(1, 1, 1)
    );
    appendNormalizedMesh(waterPos, waterCol, streamG, 0x0284c7, 0x7dd3fc, streamM, rng, 0.02);
    streamG.dispose();

    // Silky volumetric falling water curtains + feathered aura veil
    const drop = spec.waterfallDrop ?? 115;
    const wfGeom = new THREE.PlaneGeometry(wfWidth, drop, 1, 1);
    disposables.geoms.push(wfGeom);
    const wfMeshA = new THREE.Mesh(wfGeom, waterfallShaderMat);
    wfMeshA.position.set(lx, ly - drop * 0.5, lz);
    wfMeshA.rotation.y = Math.atan2(wfDirX, wfDirZ);
    wfMeshA.renderOrder = 3;

    const wfMeshB = new THREE.Mesh(wfGeom, waterfallShaderMat);
    wfMeshB.position.set(lx, ly - drop * 0.5, lz);
    wfMeshB.rotation.y = Math.atan2(wfDirX, wfDirZ) + Math.PI * 0.14;
    wfMeshB.scale.set(0.75, 1.0, 1.0);
    wfMeshB.renderOrder = 3;

    const veilGeom = new THREE.PlaneGeometry(wfWidth * 1.48, drop * 0.96, 1, 1);
    disposables.geoms.push(veilGeom);
    const veilMesh = new THREE.Mesh(veilGeom, glowVeilMat);
    veilMesh.position.set(lx - wfDirX * 0.6, ly - drop * 0.48, lz - wfDirZ * 0.6);
    veilMesh.rotation.y = Math.atan2(wfDirX, wfDirZ);
    veilMesh.renderOrder = 2;

    islandGroup.add(veilMesh, wfMeshA, wfMeshB);
    waterfallLipWorld = new THREE.Vector3(spec.x + lx, spec.y + ly, spec.z + lz);
  }

  // --- Architectural Low-Poly Ruin Arch on Hero Islands ---
  if (spec.hasRuins) {
    const rx = -wfDirX * worldR * 0.16;
    const rz = -wfDirZ * worldR * 0.16;
    const ry = sampleTopY(rx, rz);
    appendLowPolyRuins(solidPos, solidCol, crysPos, crysCol, new THREE.Vector3(rx, ry, rz), spec.voxelSize * 0.36, rng);
  }

  // --- Heroic Faceted Low-Poly Crystal Formation (+ inverted underside core spire!) ---
  if (spec.hasGiantCrystal) {
    const palIdx = spec.crystalPaletteIdx ?? 0;
    const cx = -wfDirX * worldR * (spec.hasRuins ? 0.45 : 0.2);
    const cz = -wfDirZ * worldR * (spec.hasRuins ? 0.45 : 0.2);
    const cy = sampleTopY(cx, cz);
    const hWorld = (spec.tier === 'hero' ? 11.5 : 6.8) * spec.voxelSize * 0.65;
    appendCrystalCluster(solidPos, solidCol, crysPos, crysCol, new THREE.Vector3(cx, cy - 0.6, cz), palIdx, hWorld, 5, rng, false);

    // Inverted crystal core spike glowing dramatically underneath the floating island
    appendCrystalCluster(
      solidPos,
      solidCol,
      crysPos,
      crysCol,
      tipPt.clone().add(new THREE.Vector3(0, worldDepth * 0.16, 0)),
      (palIdx + 1) % CRYSTAL_PALETTES.length,
      hWorld * 0.62,
      3,
      rng,
      true
    );
  }

  // --- Secondary Small Faceted Crystal Clusters & Accent Boulders ---
  const smallClusterCount = spec.tier === 'hero' ? 4 : spec.tier === 'mid' ? 2 : 1;
  for (let c = 0; c < smallClusterCount; c++) {
    const a = rng() * Math.PI * 2;
    const dist = worldR * range(rng, 0.32, 0.72);
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    if (spec.hasWaterfall && cx * wfDirX + cz * wfDirZ > worldR * 0.18) {
      const perp = Math.abs(-cx * wfDirZ + cz * wfDirX);
      if (perp < wfWidth * 0.72) continue;
    }
    const cy = sampleTopY(cx, cz);
    appendCrystalCluster(
      solidPos,
      solidCol,
      crysPos,
      crysCol,
      new THREE.Vector3(cx, cy - 0.4, cz),
      Math.floor(rng() * CRYSTAL_PALETTES.length),
      range(rng, 3.2, 5.8) * spec.voxelSize * 0.6,
      3,
      rng,
      false
    );
  }

  // Accent faceted granite boulders resting solidly on the plateau
  const boulderCount = spec.tier === 'hero' ? 5 : spec.tier === 'mid' ? 2 : 0;
  for (let b = 0; b < boulderCount; b++) {
    const a = rng() * Math.PI * 2;
    const dist = worldR * range(rng, 0.28, 0.78);
    const bx = Math.cos(a) * dist;
    const bz = Math.sin(a) * dist;
    const by = sampleTopY(bx, bz);
    const br = range(rng, 1.4, 3.2) * spec.voxelSize * 0.45;
    const bG = new THREE.DodecahedronGeometry(br, 0);
    const _m = new THREE.Matrix4().compose(
      new THREE.Vector3(bx, by + br * 0.22, bz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rng(), rng() * Math.PI, rng())),
      new THREE.Vector3(range(rng, 0.9, 1.35), range(rng, 0.55, 0.9), range(rng, 0.9, 1.3))
    );
    appendNormalizedMesh(solidPos, solidCol, bG, pick(rng, ROCK_LOWER_COLORS), pick(rng, ROCK_UPPER_COLORS), _m, rng, 0.04);
    bG.dispose();
  }

  // --- Low-Poly Alpine Pines, Sakura Blossoms & Golden Birch Trees ---
  const treeCount = spec.treeCount ?? 0;
  for (let t = 0; t < treeCount; t++) {
    const a = rng() * Math.PI * 2;
    const dist = worldR * range(rng, 0.24, 0.76);
    const tx = Math.cos(a) * dist;
    const tz = Math.sin(a) * dist;
    // Keep clear of waterfall river channel & central ruins
    if (spec.hasWaterfall && tx * wfDirX + tz * wfDirZ > worldR * 0.14) {
      const perp = Math.abs(-tx * wfDirZ + tz * wfDirX);
      if (perp < wfWidth * 0.65) continue;
    }
    if (spec.hasRuins && Math.hypot(tx + wfDirX * worldR * 0.16, tz + wfDirZ * worldR * 0.16) < 12) continue;

    const ty = sampleTopY(tx, tz);
    const rPick = rng();
    const style: 'pine' | 'blossom' | 'birch' = rPick < 0.58 ? 'pine' : rPick < 0.82 ? 'blossom' : 'birch';
    const treeScale = spec.voxelSize * range(rng, 0.34, 0.52);
    appendLowPolyTree(solidPos, solidCol, new THREE.Vector3(tx, ty - 0.35, tz), treeScale, style, rng);
  }

  // Finalize flat-shaded low-poly BufferGeometries
  const solidGeom = makeFlatColoredGeom(solidPos, solidCol);
  solidGeom.computeBoundingSphere();
  disposables.geoms.push(solidGeom);
  const solidMesh = new THREE.Mesh(solidGeom, solidMat);
  solidMesh.castShadow = spec.tier !== 'horizon';
  solidMesh.receiveShadow = spec.tier !== 'horizon';
  islandGroup.add(solidMesh);

  if (crysPos.length > 0) {
    const crysGeom = makeFlatColoredGeom(crysPos, crysCol);
    crysGeom.computeBoundingSphere();
    disposables.geoms.push(crysGeom);
    islandGroup.add(new THREE.Mesh(crysGeom, crystalMat));
  }

  if (waterPos.length > 0) {
    const wGeom = makeFlatColoredGeom(waterPos, waterCol);
    wGeom.computeBoundingSphere();
    disposables.geoms.push(wGeom);
    islandGroup.add(new THREE.Mesh(wGeom, waterPoolMat));
  }

  return {
    group: islandGroup,
    waterfallLipWorld,
    waterfallWidth: wfWidth,
    waterfallDrop: spec.waterfallDrop ?? 115,
  };
}

/**
 * Builds a sleek free-floating faceted crystal cluster spire anchored in a low-poly slate rock shard.
 */
function buildFloatingCrystalSpire(
  paletteIdx: number,
  height: number,
  voxelSize: number,
  seed: number,
  solidMat: THREE.Material,
  crystalMat: THREE.Material,
  disposables: { geoms: THREE.BufferGeometry[] }
): THREE.Group {
  const rng = createSeededRandom(seed);
  const g = new THREE.Group();
  const rockPos: number[] = [];
  const rockCol: number[] = [];
  const crysPos: number[] = [];
  const crysCol: number[] = [];

  const hWorld = height * voxelSize * 0.72;
  const rockR = hWorld * 0.34;
  const rockG = new THREE.DodecahedronGeometry(rockR, 0);
  const rockM = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -rockR * 0.35, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rng(), rng() * Math.PI, rng())),
    new THREE.Vector3(1.1, 0.75, 1.05)
  );
  appendNormalizedMesh(rockPos, rockCol, rockG, ROCK_LOWER_COLORS[0], ROCK_UPPER_COLORS[0], rockM, rng, 0.04);
  rockG.dispose();

  appendCrystalCluster(rockPos, rockCol, crysPos, crysCol, new THREE.Vector3(0, -0.4, 0), paletteIdx, hWorld, 4, rng, false);
  appendCrystalCluster(
    rockPos,
    rockCol,
    crysPos,
    crysCol,
    new THREE.Vector3(0, -rockR * 0.65, 0),
    (paletteIdx + 2) % CRYSTAL_PALETTES.length,
    hWorld * 0.56,
    2,
    rng,
    true
  );

  const rGeom = makeFlatColoredGeom(rockPos, rockCol);
  const cGeom = makeFlatColoredGeom(crysPos, crysCol);
  rGeom.computeBoundingSphere();
  cGeom.computeBoundingSphere();
  disposables.geoms.push(rGeom, cGeom);

  g.add(new THREE.Mesh(rGeom, solidMat), new THREE.Mesh(cGeom, crystalMat));
  return g;
}

/**
 * Builds puffy, flat-bottomed faceted low-poly clouds using organically clustered icosahedrons.
 */
function buildLowPolyCloud(
  widthWorld: number,
  depthWorld: number,
  heightWorld: number,
  seed: number,
  cloudMat: THREE.Material,
  disposables: { geoms: THREE.BufferGeometry[] }
): THREE.Mesh {
  const rng = createSeededRandom(seed);
  const posOut: number[] = [];
  const colOut: number[] = [];
  const puffCount = 5 + Math.floor(rng() * 4);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();

  for (let i = 0; i < puffCount; i++) {
    const isCore = i < 2;
    const ox = isCore ? range(rng, -widthWorld * 0.22, widthWorld * 0.22) : range(rng, -widthWorld * 0.52, widthWorld * 0.52);
    const oz = isCore ? range(rng, -depthWorld * 0.16, depthWorld * 0.16) : range(rng, -depthWorld * 0.36, depthWorld * 0.36);
    const rx = isCore ? heightWorld * range(rng, 1.05, 1.4) : heightWorld * range(rng, 0.72, 1.15);
    const ry = rx * range(rng, 0.56, 0.78);
    const oy = isCore ? ry * 0.55 : ry * 0.32;

    const g = new THREE.IcosahedronGeometry(1, 1);
    const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < pAttr.count; v++) {
      let x = pAttr.getX(v) * rx;
      let y = pAttr.getY(v) * ry;
      let z = pAttr.getZ(v) * rx * range(rng, 0.9, 1.08);
      // Softly flatten underside of each billow for classic stylized sky-cloud silhouette
      if (y < 0) y *= 0.35;
      pAttr.setXYZ(v, x, y, z);
    }
    pAttr.needsUpdate = true;
    _q.setFromEuler(new THREE.Euler(0, rng() * Math.PI * 2, 0));
    _m.compose(new THREE.Vector3(ox, oy, oz), _q, new THREE.Vector3(1, 1, 1));
    appendNormalizedMesh(posOut, colOut, g, 0xbecbe0, 0xf8fbff, _m, rng, 0.015);
    g.dispose();
  }

  const geom = makeFlatColoredGeom(posOut, colOut);
  geom.computeBoundingSphere();
  disposables.geoms.push(geom);
  return new THREE.Mesh(geom, cloudMat);
}

/**
 * Builds a sweeping undulating faceted low-poly cloud ocean disc (replacing the blocky voxel grid sea).
 */
function buildLowPolyCloudSea(outerRadius: number, seed: number): THREE.BufferGeometry {
  const rings = 20;
  const segs = 36;
  const posOut: number[] = [];
  const colOut: number[] = [];

  const sampleSea = (r: number, a: number): THREE.Vector3 => {
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const n = fbm2D(x * 0.0022, z * 0.0022, 3, seed);
    const billow = (n - 0.35) * 95 * WORLD_SCALE;
    return new THREE.Vector3(x, billow, z);
  };

  const cTrough = new THREE.Color(0x9cb1cb);
  const cMid = new THREE.Color(0xd2ddec);
  const cCrest = new THREE.Color(0xf4f8ff);

  const seaColor = (y: number): THREE.Color => {
    const t = Math.max(0, Math.min(1, (y + 28 * WORLD_SCALE) / (86 * WORLD_SCALE)));
    return t < 0.5 ? cTrough.clone().lerp(cMid, t * 2) : cMid.clone().lerp(cCrest, (t - 0.5) * 2);
  };

  const pts: THREE.Vector3[][] = [];
  for (let rIdx = 1; rIdx <= rings; rIdx++) {
    const rr = (rIdx / rings) * outerRadius;
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      ring.push(sampleSea(rr, a));
    }
    pts.push(ring);
  }

  const centerPt = sampleSea(0, 0);
  const centerCol = seaColor(centerPt.y);

  // Inner fan facing UP (+Y): (center, next, curr)
  for (let s = 0; s < segs; s++) {
    const ns = (s + 1) % segs;
    pushTri(posOut, colOut, centerPt, pts[0][ns], pts[0][s], centerCol, seaColor(pts[0][ns].y), seaColor(pts[0][s].y));
  }

  // Concentric faceted rings facing UP (+Y)
  for (let rIdx = 0; rIdx < rings - 1; rIdx++) {
    const inner = pts[rIdx];
    const outer = pts[rIdx + 1];
    for (let s = 0; s < segs; s++) {
      const ns = (s + 1) % segs;
      pushTri(posOut, colOut, inner[s], outer[ns], outer[s], seaColor(inner[s].y), seaColor(outer[ns].y), seaColor(outer[s].y));
      pushTri(posOut, colOut, inner[s], inner[ns], outer[ns], seaColor(inner[s].y), seaColor(inner[ns].y), seaColor(outer[ns].y));
    }
  }

  const geom = makeFlatColoredGeom(posOut, colOut);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds the complete faceted low-poly PBR sky archipelago around the 3.5 km race circuit.
 */
export function buildWorldEnvironment(options?: { isMobile?: boolean }): WorldBuildResult {
  const isMobile = Boolean(options?.isMobile);
  const S = WORLD_SCALE;
  const VS = 1.42;
  const group = new THREE.Group();
  group.name = 'LowPolyWorld';
  const rng = createSeededRandom(2026);
  const disposables = { geoms: [] as THREE.BufferGeometry[] };
  const materials: THREE.Material[] = [];

  const trackSamples: TrackFrame[] = sampleTrackArray(320);

  // Shared flat-shaded low-poly PBR materials (catch warm key light, cool sky fill & RoomEnvironment IBL)
  const solidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.04,
  });

  const crystalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.18,
    metalness: 0.28,
  });
  const crystalGlowUniform = { value: 0.72 };
  crystalMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowIntensity = crystalGlowUniform;
    shader.fragmentShader =
      'uniform float uGlowIntensity;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uGlowIntensity * 0.72;`
      );
  };

  const waterPoolMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.14,
    metalness: 0.2,
  });
  const waterGlowUniform = { value: 0.5 };
  waterPoolMat.onBeforeCompile = (shader) => {
    shader.uniforms.uPoolGlow = waterGlowUniform;
    shader.fragmentShader =
      'uniform float uPoolGlow;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uPoolGlow * 0.55;`
      );
  };

  const cloudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
  });

  const waterfallShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.05 },
      uDeepColor: { value: new THREE.Color(0x0284c7) },
      uBrightColor: { value: new THREE.Color(0x38bdf8) },
      uFoamColor: { value: new THREE.Color(0xf0f9ff) },
    },
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const glowVeilMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x38bdf8) },
      uOpacity: { value: 0.2 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float xFade = pow(sin(vUv.x * 3.14159265), 2.2);
        float yTop = smoothstep(1.0, 0.85, vUv.y);
        float yBot = smoothstep(0.0, 0.34, vUv.y);
        float a = xFade * yTop * yBot * uOpacity;
        gl_FragColor = vec4(uColor, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  materials.push(solidMat, crystalMat, waterPoolMat, cloudMat, waterfallShaderMat, glowVeilMat);

  // --- 1. Hero Floating Islands (framed vistas around the 3.5 km circuit) ---
  const heroSpecs: IslandSpec[] = [
    {
      x: -55 * S,
      y: 78 * S,
      z: -62 * S,
      radius: 13,
      depth: 18,
      voxelSize: 2.6 * VS,
      seed: 101,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.25,
      waterfallDrop: 175 * S,
      waterfallWidth: 16 * VS,
      hasRuins: true,
      hasGiantCrystal: true,
      crystalPaletteIdx: 1,
      treeCount: 11,
      tier: 'hero',
    },
    {
      x: 188 * S,
      y: 68 * S,
      z: -18 * S,
      radius: 12,
      depth: 15,
      voxelSize: 2.5 * VS,
      seed: 202,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 1.05,
      waterfallDrop: 175 * S,
      waterfallWidth: 15 * VS,
      hasGiantCrystal: true,
      crystalPaletteIdx: 0,
      treeCount: 10,
      tier: 'hero',
    },
    {
      x: 165 * S,
      y: 62 * S,
      z: 196 * S,
      radius: 11,
      depth: 14,
      voxelSize: 2.4 * VS,
      seed: 303,
      hasWaterfall: true,
      waterfallAngle: -Math.PI * 0.65,
      waterfallDrop: 160 * S,
      waterfallWidth: 13 * VS,
      hasRuins: true,
      hasGiantCrystal: true,
      crystalPaletteIdx: 2,
      treeCount: 9,
      tier: 'hero',
    },
    {
      x: -115 * S,
      y: 96 * S,
      z: -305 * S,
      radius: 14,
      depth: 20,
      voxelSize: 2.7 * VS,
      seed: 404,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.45,
      waterfallDrop: 195 * S,
      waterfallWidth: 17 * VS,
      hasGiantCrystal: true,
      crystalPaletteIdx: 4,
      treeCount: 12,
      tier: 'hero',
    },
    {
      x: -332 * S,
      y: 66 * S,
      z: 68 * S,
      radius: 12,
      depth: 16,
      voxelSize: 2.5 * VS,
      seed: 505,
      hasWaterfall: true,
      waterfallAngle: -Math.PI * 0.15,
      waterfallDrop: 165 * S,
      waterfallWidth: 14 * VS,
      hasRuins: true,
      hasGiantCrystal: true,
      crystalPaletteIdx: 3,
      treeCount: 10,
      tier: 'hero',
    },
    {
      x: 92 * S,
      y: -52 * S,
      z: 158 * S,
      radius: 12,
      depth: 13,
      voxelSize: 2.5 * VS,
      seed: 606,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.52,
      waterfallDrop: 95 * S,
      waterfallWidth: 13 * VS,
      hasGiantCrystal: true,
      crystalPaletteIdx: 0,
      treeCount: 8,
      tier: 'hero',
    },
  ];

  const waterfallLips: Array<{ pos: THREE.Vector3; width: number; drop: number }> = [];

  for (const spec of heroSpecs) {
    const built = buildFloatingIsland(
      spec,
      solidMat,
      crystalMat,
      waterPoolMat,
      waterfallShaderMat,
      glowVeilMat,
      disposables
    );
    group.add(built.group);
    if (built.waterfallLipWorld) {
      waterfallLips.push({
        pos: built.waterfallLipWorld,
        width: built.waterfallWidth ?? 12,
        drop: built.waterfallDrop ?? 130,
      });
    }
  }

  // --- 2. Mid-Ground Trackside Floating Islands (procedural with track clearance check) ---
  const midTargetCount = 20;
  let midPlaced = 0;
  let attempts = 0;
  while (midPlaced < midTargetCount && attempts < 280) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const rad = range(rng, 100 * S, 345 * S);
    const ix = Math.cos(angle) * rad;
    const iz = Math.sin(angle) * rad - 25 * S;
    const iy = range(rng, -55 * S, 88 * S);
    const voxelSize = range(rng, 1.9, 2.5) * VS;
    const iRadius = Math.round(range(rng, 6, 9));
    const worldRadius = iRadius * voxelSize;

    const clearance = minClearanceFromTrack(ix, iy, iz, trackSamples);
    if (clearance < worldRadius + 30) continue;

    const tooCloseHero = heroSpecs.some(
      (h) => Math.hypot(h.x - ix, h.z - iz) < h.radius * h.voxelSize + worldRadius + 24 * S && Math.abs(h.y - iy) < 55 * S
    );
    if (tooCloseHero) continue;

    const wfAngle = Math.atan2(-iz, -ix) + range(rng, -0.5, 0.5);
    const lipX = ix + Math.cos(wfAngle) * iRadius * 0.82 * voxelSize;
    const lipZ = iz + Math.sin(wfAngle) * iRadius * 0.82 * voxelSize;
    let wfClear = true;
    for (let k = 0; k < trackSamples.length; k++) {
      const tp = trackSamples[k].position;
      if (tp.y < iy + 6 && Math.hypot(lipX - tp.x, lipZ - tp.z) < 30) {
        wfClear = false;
        break;
      }
    }
    const hasWf = midPlaced < 7 && wfClear;
    const built = buildFloatingIsland(
      {
        x: ix,
        y: iy,
        z: iz,
        radius: iRadius,
        depth: Math.round(range(rng, 8, 13)),
        voxelSize,
        seed: 700 + midPlaced * 37,
        hasWaterfall: hasWf,
        waterfallAngle: wfAngle,
        waterfallDrop: range(rng, 90, 140) * S,
        waterfallWidth: range(rng, 7, 10) * VS,
        hasGiantCrystal: midPlaced % 2 === 0,
        crystalPaletteIdx: midPlaced % CRYSTAL_PALETTES.length,
        treeCount: Math.round(range(rng, 3, 7)),
        tier: 'mid',
      },
      solidMat,
      crystalMat,
      waterPoolMat,
      waterfallShaderMat,
      glowVeilMat,
      disposables
    );
    group.add(built.group);
    if (built.waterfallLipWorld) {
      waterfallLips.push({
        pos: built.waterfallLipWorld,
        width: built.waterfallWidth ?? 8,
        drop: built.waterfallDrop ?? 110,
      });
    }
    midPlaced++;
  }

  // --- 3. Distant Horizon Archipelago ---
  const horizonCount = 20;
  for (let i = 0; i < horizonCount; i++) {
    const angle = (i / horizonCount) * Math.PI * 2 + range(rng, -0.14, 0.14);
    const dist = range(rng, 440 * S, 740 * S);
    const ix = Math.cos(angle) * dist;
    const iz = Math.sin(angle) * dist - 25 * S;
    const iy = range(rng, -70 * S, 115 * S);
    const built = buildFloatingIsland(
      {
        x: ix,
        y: iy,
        z: iz,
        radius: Math.round(range(rng, 8, 13)),
        depth: Math.round(range(rng, 10, 16)),
        voxelSize: range(rng, 3.6, 5.2) * VS,
        seed: 1500 + i * 53,
        hasWaterfall: i % 4 === 0,
        waterfallAngle: angle + Math.PI,
        waterfallDrop: range(rng, 130, 210) * S,
        waterfallWidth: 16 * VS,
        hasGiantCrystal: i % 3 === 0,
        crystalPaletteIdx: i % CRYSTAL_PALETTES.length,
        treeCount: 4,
        tier: 'horizon',
      },
      solidMat,
      crystalMat,
      waterPoolMat,
      waterfallShaderMat,
      glowVeilMat,
      disposables
    );
    group.add(built.group);
  }

  // --- 4. Free-Floating Faceted Crystal Spires ---
  const animatedSpires: Array<{ obj: THREE.Object3D; baseY: number; phase: number; speed: number; spin: number }> = [];
  let spireCount = 0;
  let spireAttempts = 0;
  while (spireCount < 36 && spireAttempts < 420) {
    spireAttempts++;
    const angle = rng() * Math.PI * 2;
    const rad = range(rng, 55 * S, 390 * S);
    const sx = Math.cos(angle) * rad;
    const sz = Math.sin(angle) * rad - 25 * S;
    const sy = range(rng, -38 * S, 112 * S);

    const clearance = minClearanceFromTrack(sx, sy, sz, trackSamples);
    if (clearance < 34) continue;

    const palIdx = spireCount % CRYSTAL_PALETTES.length;
    const h = Math.round(range(rng, 6, 12));
    const vs = range(rng, 1.5, 2.3) * VS;
    const spire = buildFloatingCrystalSpire(palIdx, h, vs, 3000 + spireCount * 19, solidMat, crystalMat, disposables);
    spire.position.set(sx, sy, sz);
    spire.rotation.y = rng() * Math.PI * 2;
    group.add(spire);
    animatedSpires.push({
      obj: spire,
      baseY: sy,
      phase: rng() * Math.PI * 2,
      speed: range(rng, 0.5, 1.1),
      spin: range(rng, -0.18, 0.18),
    });
    spireCount++;
  }

  // --- 4b. Iconic Central Low-Poly Sky-Circuit Sanctum Monument & Rotating Halo Rings ---
  const sanctumGroup = new THREE.Group();
  sanctumGroup.name = 'SkySanctumMonument';
  sanctumGroup.position.set(-55 * S, 78 * S + 4, -62 * S);
  sanctumGroup.scale.setScalar(VS);

  const sanSolidPos: number[] = [];
  const sanSolidCol: number[] = [];
  const sanCrysPos: number[] = [];
  const sanCrysCol: number[] = [];
  const _tm = new THREE.Matrix4();

  // Multi-tiered architectural octagonal steel/white/crimson pedestal
  const tiers: Array<{ rTop: number; rBot: number; h: number; y: number; col: number; topCol?: number }> = [
    { rTop: 9.8, rBot: 11.4, h: 4.5, y: 1.5, col: 0x333c4c, topCol: 0x4b5568 },
    { rTop: 10.2, rBot: 10.2, h: 0.9, y: 4.2, col: 0xdf3a43 },
    { rTop: 7.4, rBot: 8.8, h: 7.8, y: 8.5, col: 0xe2e8f0, topCol: 0xffffff },
    { rTop: 6.4, rBot: 7.6, h: 1.1, y: 12.9, col: 0x262d3b },
    { rTop: 4.4, rBot: 5.8, h: 11.2, y: 19.0, col: 0xeef2f7, topCol: 0xffffff },
    { rTop: 4.9, rBot: 4.9, h: 0.95, y: 24.8, col: 0xdf3a43 },
    { rTop: 2.2, rBot: 3.6, h: 6.4, y: 28.4, col: 0x262d3b, topCol: 0x475569 },
  ];
  for (const t of tiers) {
    const g = new THREE.CylinderGeometry(t.rTop, t.rBot, t.h, 8);
    _tm.makeTranslation(0, t.y, 0);
    appendNormalizedMesh(sanSolidPos, sanSolidCol, g, t.col, t.topCol, _tm, rng, 0.01);
    g.dispose();
  }

  // Soaring faceted glowing octahedral obelisk core hovering cleanly above pedestal
  const upperSpireG = new THREE.ConeGeometry(4.8, 22, 6);
  _tm.makeTranslation(0, 62, 0);
  appendNormalizedMesh(sanCrysPos, sanCrysCol, upperSpireG, 0xf59e0b, 0x67e8f9, _tm, rng, 0.02);
  upperSpireG.dispose();

  const lowerSpireG = new THREE.ConeGeometry(4.8, 12, 6);
  _tm.compose(
    new THREE.Vector3(0, 45, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)),
    new THREE.Vector3(1, 1, 1)
  );
  appendNormalizedMesh(sanCrysPos, sanCrysCol, lowerSpireG, 0xb45309, 0xfbbf24, _tm, rng, 0.02);
  lowerSpireG.dispose();

  // Accent vertical glowing strips on pedestal
  const accentStripG = new THREE.BoxGeometry(0.9, 10.2, 0.9);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    _tm.makeTranslation(Math.cos(a) * 5.2, 19.0, Math.sin(a) * 5.2);
    appendNormalizedMesh(sanCrysPos, sanCrysCol, accentStripG, 0x38bdf8, 0xfbbf24, _tm, rng, 0.01);
  }
  accentStripG.dispose();

  const sanSolidGeom = makeFlatColoredGeom(sanSolidPos, sanSolidCol);
  const sanCrysGeom = makeFlatColoredGeom(sanCrysPos, sanCrysCol);
  sanSolidGeom.computeBoundingSphere();
  sanCrysGeom.computeBoundingSphere();
  disposables.geoms.push(sanSolidGeom, sanCrysGeom);
  sanctumGroup.add(new THREE.Mesh(sanSolidGeom, solidMat), new THREE.Mesh(sanCrysGeom, crystalMat));

  // Counter-rotating sleek faceted torus halo rings encircling the floating obelisk
  const haloRingAGeom = normalizeLowPolyGeom(new THREE.TorusGeometry(20.5, 1.35, 6, 28), 0x262d3b, 0xdf3a43, undefined, 0.015, rng);
  const haloRingBGeom = normalizeLowPolyGeom(new THREE.TorusGeometry(26.2, 0.95, 6, 32), 0xf59e0b, 0xfef3c7, undefined, 0.015, rng);
  disposables.geoms.push(haloRingAGeom, haloRingBGeom);

  const haloRingA = new THREE.Mesh(haloRingAGeom, solidMat);
  haloRingA.position.y = 53;
  haloRingA.rotation.x = Math.PI * 0.42;
  const haloRingB = new THREE.Mesh(haloRingBGeom, crystalMat);
  haloRingB.position.y = 53;
  haloRingB.rotation.x = Math.PI * 0.56;
  haloRingB.rotation.z = -0.32;
  sanctumGroup.add(haloRingA, haloRingB);
  group.add(sanctumGroup);

  // --- 4c. Sleek Broken Low-Poly Viaduct Bridges ---
  const aqueductPairs: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(-115 * S, 92 * S, -305 * S), new THREE.Vector3(-255 * S, 86 * S, -240 * S)],
    [new THREE.Vector3(165 * S, 58 * S, 196 * S), new THREE.Vector3(92 * S, 48 * S, 178 * S)],
  ];
  for (const [pA, pB] of aqueductPairs) {
    const aqPos: number[] = [];
    const aqCol: number[] = [];
    const dir = pB.clone().sub(pA);
    const dist = dir.length();
    const segCount = 12;
    const segLen = dist / segCount;

    for (let i = 0; i < segCount; i++) {
      const f = (i + 0.5) / segCount;
      // Clean intentional broken gap at midpoint
      if (f > 0.41 && f < 0.59) continue;
      const archY = Math.sin(f * Math.PI) * 9 * S;
      const segDeck = new THREE.BoxGeometry(segLen * 0.94, 2.2 * S, 4.6 * S);
      _tm.makeTranslation((i + 0.5) * segLen, archY, 0);
      appendNormalizedMesh(aqPos, aqCol, segDeck, 0xd8dee9, 0xf1f5f9, _tm, rng, 0.015);
      segDeck.dispose();

      // Crimson racing rail trim accent
      const trimG = new THREE.BoxGeometry(segLen * 0.96, 0.45 * S, 5.0 * S);
      _tm.makeTranslation((i + 0.5) * segLen, archY + 1.2 * S, 0);
      appendNormalizedMesh(aqPos, aqCol, trimG, 0x3b4456, undefined, _tm, rng, 0.01);
      trimG.dispose();

      if (i % 2 === 0) {
        const pierH = 14 * S;
        const pierG = new THREE.CylinderGeometry(0.95 * S, 1.35 * S, pierH, 6);
        _tm.makeTranslation((i + 0.5) * segLen, archY - pierH * 0.5 - 0.8 * S, 0);
        appendNormalizedMesh(aqPos, aqCol, pierG, 0x475569, 0x64748b, _tm, rng, 0.02);
        pierG.dispose();
      }
    }
    const aqGeom = makeFlatColoredGeom(aqPos, aqCol);
    aqGeom.computeBoundingSphere();
    disposables.geoms.push(aqGeom);
    const aqMesh = new THREE.Mesh(aqGeom, solidMat);
    aqMesh.position.copy(pA);
    aqMesh.rotation.y = Math.atan2(-dir.z, dir.x);
    group.add(aqMesh);
  }

  // --- 4d. Localized Colored Point Lights (desktop only) ---
  const ptDefs: Array<{ x: number; y: number; z: number; color: number; intensity: number; dist: number }> = [
    { x: -55 * S, y: 122 * S, z: -62 * S, color: 0xfbbf24, intensity: 1600 * S * S, dist: 230 * S },
    { x: 165 * S, y: 48 * S, z: -22 * S, color: 0x38bdf8, intensity: 1250 * S * S, dist: 195 * S },
    { x: -102 * S, y: 68 * S, z: -210 * S, color: 0xf59e0b, intensity: 1050 * S * S, dist: 180 * S },
  ];
  const pointLights: THREE.PointLight[] = [];
  if (!isMobile) {
    for (const pd of ptDefs) {
      const pl = new THREE.PointLight(pd.color, pd.intensity, pd.dist, 2);
      pl.position.set(pd.x, pd.y, pd.z);
      group.add(pl);
      pointLights.push(pl);
    }
  }

  // --- 5. Sweeping Low-Poly Cloud Sea Ocean + Puffy Low-Poly Sky Clouds ---
  const cloudEntries: Array<{ mesh: THREE.Mesh; baseX: number; speed: number }> = [];
  const seaMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
  });
  materials.push(seaMat);

  const seaGeom = buildLowPolyCloudSea(1680 * S, 9101);
  disposables.geoms.push(seaGeom);
  const seaMesh = new THREE.Mesh(seaGeom, seaMat);
  seaMesh.position.set(0, -158 * S, -20 * S);
  seaMesh.name = 'CloudSeaFloor';
  group.add(seaMesh);

  for (let i = 0; i < 40; i++) {
    const isLowerSea = i < 22;
    const angle = rng() * Math.PI * 2;
    const dist = isLowerSea ? range(rng, 45 * S, 680 * S) : range(rng, 320 * S, 760 * S);
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist - 20 * S;
    const cy = isLowerSea ? range(rng, -118 * S, -74 * S) : range(rng, 68 * S, 165 * S);
    const cw = (isLowerSea ? range(rng, 70, 120) : range(rng, 36, 68)) * S;
    const cd = cw * range(rng, 0.58, 0.85);
    const ch = (isLowerSea ? range(rng, 18, 28) : range(rng, 11, 18)) * S;

    const cloud = buildLowPolyCloud(cw, cd, ch, 5000 + i * 29, cloudMat, disposables);
    cloud.position.set(cx, cy, cz);
    cloud.rotation.y = rng() * Math.PI * 2;
    group.add(cloud);
    cloudEntries.push({ mesh: cloud, baseX: cx, speed: range(rng, 1.0, 2.4) });
  }

  // --- 5b. Subtle Feathered Volumetric Diagonal Sunbeams ---
  const beamMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xffe1c4) },
      uOpacity: { value: 0.075 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float xFade = pow(sin(vUv.x * 3.14159265), 2.0);
        float yFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        gl_FragColor = vec4(uColor, xFade * yFade * uOpacity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materials.push(beamMat);
  const beamDefs = [
    { x: -30 * S, y: 115 * S, z: -85 * S, w: 68 * S, h: 320 * S },
    { x: 145 * S, y: 95 * S, z: -45 * S, w: 56 * S, h: 290 * S },
    { x: 40 * S, y: 125 * S, z: 95 * S, w: 52 * S, h: 280 * S },
  ];
  for (const bd of beamDefs) {
    const bg = new THREE.PlaneGeometry(bd.w, bd.h);
    disposables.geoms.push(bg);
    const bm = new THREE.Mesh(bg, beamMat);
    bm.position.set(bd.x, bd.y, bd.z);
    bm.rotation.set(0.18, 0.55, -0.42);
    bm.renderOrder = 1;
    group.add(bm);
  }

  // --- 6. Animated Low-Poly Waterfall Splash Droplets + Puffy Mist Billows ---
  const splashPerFall = 14;
  const splashCount = waterfallLips.length * splashPerFall;
  const splashGeom = new THREE.OctahedronGeometry(1.15, 0);
  disposables.geoms.push(splashGeom);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xe6fcff,
    transparent: true,
    opacity: 0.78,
  });
  materials.push(splashMat);
  const splashMesh = new THREE.InstancedMesh(splashGeom, splashMat, Math.max(1, splashCount));
  splashMesh.frustumCulled = false;

  const mistPerFall = 6;
  const mistCount = waterfallLips.length * mistPerFall;
  const mistGeom = new THREE.IcosahedronGeometry(4.6, 0);
  disposables.geoms.push(mistGeom);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xe8f7ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  materials.push(mistMat);
  const mistMesh = new THREE.InstancedMesh(mistGeom, mistMat, Math.max(1, mistCount));
  mistMesh.frustumCulled = false;

  interface SplashParticle {
    lip: THREE.Vector3;
    width: number;
    drop: number;
    lateral: number;
    phase: number;
    speed: number;
    outward: number;
    scale: number;
  }
  const splashParticles: SplashParticle[] = [];
  const mistData: Array<{ base: THREE.Vector3; ox: number; oz: number; phase: number; scale: number }> = [];
  for (const wf of waterfallLips) {
    for (let k = 0; k < splashPerFall; k++) {
      splashParticles.push({
        lip: wf.pos,
        width: wf.width,
        drop: wf.drop,
        lateral: range(rng, -0.46, 0.46) * wf.width,
        phase: rng(),
        speed: range(rng, 0.24, 0.46),
        outward: range(rng, -2.5, 2.5),
        scale: range(rng, 0.65, 1.5),
      });
    }
    const baseY = Math.max(-135 * S, wf.pos.y - wf.drop + 4);
    for (let m = 0; m < mistPerFall; m++) {
      const a = (m / mistPerFall) * Math.PI * 2;
      mistData.push({
        base: new THREE.Vector3(wf.pos.x, baseY, wf.pos.z),
        ox: Math.cos(a) * wf.width * 0.45,
        oz: Math.sin(a) * wf.width * 0.45,
        phase: rng() * Math.PI * 2,
        scale: range(rng, 0.9, 1.6),
      });
    }
  }
  if (splashCount > 0) {
    group.add(splashMesh, mistMesh);
  }

  // --- 6b. Flocks of Sleek Tapered Low-Poly Sky-Birds ---
  const birdCount = 24;
  const birdWingGeom = new THREE.ConeGeometry(0.95, 3.1, 4);
  birdWingGeom.rotateZ(-Math.PI * 0.5);
  birdWingGeom.scale(1, 0.24, 0.65);
  disposables.geoms.push(birdWingGeom);
  const birdMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  materials.push(birdMat);
  const birdMesh = new THREE.InstancedMesh(birdWingGeom, birdMat, birdCount * 2);
  birdMesh.frustumCulled = false;
  const birds = Array.from({ length: birdCount }, (_, i) => ({
    cx: (i < 12 ? -55 : 165) * S,
    cy: (i < 12 ? range(rng, 118, 168) : range(rng, 72, 128)) * S,
    cz: (i < 12 ? -62 : -22) * S,
    radius: range(rng, 42, 92) * S,
    speed: range(rng, 0.22, 0.38) * (i % 2 === 0 ? 1 : -1),
    phase: rng() * Math.PI * 2,
    flapSpeed: range(rng, 5.5, 8.2),
  }));
  group.add(birdMesh);

  // --- 7. Sparkling Diamond Motes + Hexagonal Drifting Sky Lanterns ---
  const moteCount = 200;
  const moteGeom = new THREE.OctahedronGeometry(0.65, 0);
  disposables.geoms.push(moteGeom);
  const moteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  materials.push(moteMat);
  const moteMesh = new THREE.InstancedMesh(moteGeom, moteMat, moteCount);
  moteMesh.frustumCulled = false;

  const lanternCount = 42;
  const lanternGeom = new THREE.CylinderGeometry(0.66, 0.42, 1.38, 6);
  disposables.geoms.push(lanternGeom);
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffdca0 });
  materials.push(lanternMat);
  const lanternMesh = new THREE.InstancedMesh(lanternGeom, lanternMat, lanternCount);
  lanternMesh.frustumCulled = false;
  const camAvoid = [
    new THREE.Vector3(148 * S, 52 * S, 54 * S),
    new THREE.Vector3(78 * S, 38 * S, 62 * S),
  ];
  const lanterns: Array<{ x: number; baseY: number; z: number; speed: number; phase: number }> = [];
  for (let tries = 0; tries < 240 && lanterns.length < lanternCount; tries++) {
    const a = rng() * Math.PI * 2;
    const r = range(rng, 55 * S, 290 * S);
    const lx = Math.cos(a) * r;
    const lz = Math.sin(a) * r - 15 * S;
    const ly = range(rng, 32 * S, 140 * S);
    let tooClose = false;
    for (const cp of camAvoid) {
      if (Math.hypot(lx - cp.x, ly - cp.y, lz - cp.z) < 58 * S) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    lanterns.push({
      x: lx,
      baseY: ly,
      z: lz,
      speed: range(rng, 0.4, 0.85),
      phase: rng() * Math.PI * 2,
    });
  }
  lanternMesh.count = lanterns.length;
  group.add(lanternMesh);

  interface MoteData {
    cx: number;
    cy: number;
    cz: number;
    radius: number;
    speed: number;
    phase: number;
    scale: number;
  }
  const motes: MoteData[] = [];
  const moteColor = new THREE.Color();
  for (let i = 0; i < moteCount; i++) {
    const pal = CRYSTAL_PALETTES[i % CRYSTAL_PALETTES.length];
    moteColor.setHex(pal.mid);
    moteMesh.setColorAt(i, moteColor);
    const a = rng() * Math.PI * 2;
    const r = range(rng, 25 * S, 340 * S);
    motes.push({
      cx: Math.cos(a) * r,
      cy: range(rng, -35 * S, 115 * S),
      cz: Math.sin(a) * r - 25 * S,
      radius: range(rng, 4, 14) * S,
      speed: range(rng, 0.35, 0.95),
      phase: rng() * Math.PI * 2,
      scale: range(rng, 0.55, 1.45),
    });
  }
  if (moteMesh.instanceColor) moteMesh.instanceColor.needsUpdate = true;
  group.add(moteMesh);

  // Pre-allocated scratch helpers (zero GC in render loop)
  const _mat4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _euler = new THREE.Euler();

  const update = (time: number) => {
    waterfallShaderMat.uniforms.uTime.value = time;

    haloRingA.rotation.y = time * 0.24;
    haloRingB.rotation.y = -time * 0.18;
    haloRingB.rotation.x = Math.PI * 0.56 + Math.sin(time * 0.2) * 0.12;

    for (let i = 0; i < animatedSpires.length; i++) {
      const s = animatedSpires[i];
      s.obj.position.y = s.baseY + Math.sin(time * s.speed + s.phase) * 2.2;
    }

    for (let i = 0; i < cloudEntries.length; i++) {
      const c = cloudEntries[i];
      c.mesh.position.x = Math.sin(time * 0.045 * c.speed + i * 2.1) * 28;
    }

    if (splashParticles.length > 0) {
      for (let i = 0; i < splashParticles.length; i++) {
        const p = splashParticles[i];
        const t = (p.phase + time * p.speed) % 1;
        _pos.set(
          p.lip.x + p.lateral + Math.sin(time * 2 + i) * 0.7,
          p.lip.y - t * p.drop,
          p.lip.z + p.outward + t * 2.5
        );
        const s = p.scale * (1 - t * 0.5);
        _scale.set(s, s * 1.4, s);
        _quat.identity();
        _mat4.compose(_pos, _quat, _scale);
        splashMesh.setMatrixAt(i, _mat4);
      }
      splashMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < mistData.length; i++) {
        const md = mistData[i];
        const bob = Math.sin(time * 1.1 + md.phase);
        _pos.set(md.base.x + md.ox, md.base.y + bob * 2.8, md.base.z + md.oz);
        const s = md.scale * (0.9 + 0.16 * bob);
        _scale.set(s * 1.15, s * 0.65, s * 1.15);
        _quat.identity();
        _mat4.compose(_pos, _quat, _scale);
        mistMesh.setMatrixAt(i, _mat4);
      }
      mistMesh.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const angle = b.phase + time * b.speed;
      const bx = b.cx + Math.cos(angle) * b.radius;
      const bz = b.cz + Math.sin(angle) * b.radius;
      const by = b.cy + Math.sin(time * 1.2 + b.phase) * 4;
      const heading = angle + (b.speed > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const flap = Math.sin(time * b.flapSpeed + b.phase) * 0.55;

      for (let w = 0; w < 2; w++) {
        const side = w === 0 ? -1 : 1;
        _euler.set(0, -heading + (side > 0 ? 0 : Math.PI), side * flap, 'YXZ');
        _quat.setFromEuler(_euler);
        _pos.set(bx + Math.cos(heading) * side * 1.1, by, bz + Math.sin(heading) * side * 1.1);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        birdMesh.setMatrixAt(i * 2 + w, _mat4);
      }
    }
    birdMesh.instanceMatrix.needsUpdate = true;

    _quat.identity();
    for (let i = 0; i < lanterns.length; i++) {
      const ln = lanterns[i];
      const swayX = Math.sin(time * 0.6 + ln.phase) * 3.0;
      const swayY = Math.sin(time * ln.speed + ln.phase) * 5.0;
      _pos.set(ln.x + swayX, ln.baseY + swayY, ln.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      lanternMesh.setMatrixAt(i, _mat4);
    }
    lanternMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      _pos.set(
        m.cx + Math.cos(time * m.speed + m.phase) * m.radius,
        m.cy + Math.sin(time * m.speed * 1.4 + m.phase) * 4.5,
        m.cz + Math.sin(time * m.speed + m.phase) * m.radius
      );
      const pulse = 0.72 + 0.32 * Math.sin(time * 2.5 + m.phase);
      const s = m.scale * pulse;
      _scale.set(s, s, s);
      _mat4.compose(_pos, _quat, _scale);
      moteMesh.setMatrixAt(i, _mat4);
    }
    moteMesh.instanceMatrix.needsUpdate = true;
  };

  const applyMood = (mood: LightingMood) => {
    const cfg = LIGHTING_MOODS[mood];
    const isMist = mood === 'rainforest';
    cloudMat.color.setHex(cfg.cloudTint);
    seaMat.color.setHex(cfg.cloudTint).multiplyScalar(mood === 'daybreak' ? 0.96 : isMist ? 0.88 : 0.84);
    crystalGlowUniform.value = cfg.crystalEmissive;
    waterfallShaderMat.uniforms.uGlow.value = cfg.waterfallGlow;
    glowVeilMat.uniforms.uOpacity.value =
      mood === 'daybreak' ? 0.14 : mood === 'starlight' ? 0.32 : isMist ? 0.2 : 0.22;
    waterGlowUniform.value = cfg.waterfallGlow * (isMist ? 0.46 : 0.54);
    beamMat.uniforms.uColor.value.setHex(
      mood === 'daybreak'
        ? 0xfff0d0
        : mood === 'starlight'
          ? 0x4cc9ff
          : isMist
            ? 0xd6ebff
            : 0xffccb0
    );
    beamMat.uniforms.uOpacity.value =
      mood === 'daybreak' ? 0.06 : mood === 'starlight' ? 0.075 : isMist ? 0.07 : 0.085;
    lanternMat.color.setHex(mood === 'daybreak' ? 0xffe0a8 : isMist ? 0xffe3b3 : 0xffca68);
    birdMat.color.setHex(mood === 'starlight' ? 0xc2e6ff : 0xf8fafc);
    const ptMul = mood === 'daybreak' ? 0.45 : mood === 'starlight' ? 1.35 : isMist ? 0.85 : 1.0;
    for (let i = 0; i < pointLights.length; i++) {
      pointLights[i].intensity = ptDefs[i].intensity * ptMul;
    }
  };

  // --- 8. Merge Static Meshes into Quadrant Batches (fast culling & minimal draw calls) ---
  const skipSet = new Set<THREE.Object3D>([haloRingA, haloRingB, seaMesh]);
  for (const s of animatedSpires) {
    s.obj.traverse((child) => skipSet.add(child));
  }
  for (const c of cloudEntries) {
    skipSet.add(c.mesh);
  }
  group.updateMatrixWorld(true);

  const _centerTmp = new THREE.Vector3();
  const _boxTmp = new THREE.Box3();

  const batchStaticByMat = (
    name: string,
    mat: THREE.Material,
    quadrantSplit: boolean
  ) => {
    const buckets: Array<{ geoms: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }> = quadrantSplit
      ? [
          { geoms: [], meshes: [] },
          { geoms: [], meshes: [] },
          { geoms: [], meshes: [] },
          { geoms: [], meshes: [] },
        ]
      : [{ geoms: [], meshes: [] }];

    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
      if (skipSet.has(obj) || obj.material !== mat) return;
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      let bIdx = 0;
      if (quadrantSplit) {
        g.computeBoundingBox();
        if (g.boundingBox) {
          _boxTmp.copy(g.boundingBox);
          _boxTmp.getCenter(_centerTmp);
          bIdx = (_centerTmp.x >= 0 ? 1 : 0) + (_centerTmp.z >= 0 ? 2 : 0);
        }
      }
      buckets[bIdx].geoms.push(g);
      buckets[bIdx].meshes.push(obj);
    });

    for (let q = 0; q < buckets.length; q++) {
      const bucket = buckets[q];
      if (bucket.geoms.length === 0) continue;
      if (bucket.geoms.length === 1) {
        bucket.geoms[0].dispose();
        continue;
      }
      const merged = mergeGeometries(bucket.geoms, false);
      bucket.geoms.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      disposables.geoms.push(merged);
      for (const m of bucket.meshes) {
        m.parent?.remove(m);
      }
      const batchMesh = new THREE.Mesh(merged, mat);
      batchMesh.name = quadrantSplit ? `${name}_Q${q}` : name;
      group.add(batchMesh);
    }
  };

  batchStaticByMat('WorldSolidBatch', solidMat, true);
  batchStaticByMat('WorldCrystalsBatch', crystalMat, true);
  batchStaticByMat('WorldWaterPoolsBatch', waterPoolMat, true);
  batchStaticByMat('WorldWaterfallsBatch', waterfallShaderMat, false);
  batchStaticByMat('WorldWaterfallVeilsBatch', glowVeilMat, false);

  // Batch 40 clouds into 3 gentle drift bands
  const cloudBands: Array<{ geoms: THREE.BufferGeometry[]; meshes: THREE.Mesh[]; speed: number }> = [
    { geoms: [], meshes: [], speed: 1.15 },
    { geoms: [], meshes: [], speed: 1.8 },
    { geoms: [], meshes: [], speed: 2.55 },
  ];
  cloudEntries.forEach((entry, idx) => {
    const band = cloudBands[idx % 3];
    const g = entry.mesh.geometry.clone();
    g.applyMatrix4(entry.mesh.matrixWorld);
    band.geoms.push(g);
    band.meshes.push(entry.mesh);
  });
  cloudEntries.length = 0;
  for (let b = 0; b < cloudBands.length; b++) {
    const band = cloudBands[b];
    if (band.geoms.length === 0) continue;
    const merged = mergeGeometries(band.geoms, false);
    band.geoms.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    disposables.geoms.push(merged);
    for (const m of band.meshes) m.parent?.remove(m);
    const mesh = new THREE.Mesh(merged, cloudMat);
    mesh.name = `CloudBand_${b}`;
    group.add(mesh);
    cloudEntries.push({ mesh, baseX: 0, speed: band.speed });
  }

  // Batch floating crystal spires into 3 gentle levitation groups
  const spireBands: Array<{
    rockGeoms: THREE.BufferGeometry[];
    crysGeoms: THREE.BufferGeometry[];
    objs: THREE.Object3D[];
    phase: number;
    speed: number;
  }> = [
    { rockGeoms: [], crysGeoms: [], objs: [], phase: 0.0, speed: 0.65 },
    { rockGeoms: [], crysGeoms: [], objs: [], phase: 2.1, speed: 0.85 },
    { rockGeoms: [], crysGeoms: [], objs: [], phase: 4.2, speed: 1.05 },
  ];
  animatedSpires.forEach((s, idx) => {
    const band = spireBands[idx % 3];
    band.objs.push(s.obj);
    s.obj.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const g = child.geometry.clone();
      g.applyMatrix4(child.matrixWorld);
      if (child.material === crystalMat) band.crysGeoms.push(g);
      else band.rockGeoms.push(g);
    });
  });
  animatedSpires.length = 0;
  for (let b = 0; b < spireBands.length; b++) {
    const band = spireBands[b];
    for (const o of band.objs) o.parent?.remove(o);
    const bGroup = new THREE.Group();
    bGroup.name = `FloatingSpiresBand_${b}`;
    if (band.rockGeoms.length > 0) {
      const m = mergeGeometries(band.rockGeoms, false);
      band.rockGeoms.forEach((g) => g.dispose());
      if (m) {
        m.computeBoundingSphere();
        disposables.geoms.push(m);
        bGroup.add(new THREE.Mesh(m, solidMat));
      }
    }
    if (band.crysGeoms.length > 0) {
      const m = mergeGeometries(band.crysGeoms, false);
      band.crysGeoms.forEach((g) => g.dispose());
      if (m) {
        m.computeBoundingSphere();
        disposables.geoms.push(m);
        bGroup.add(new THREE.Mesh(m, crystalMat));
      }
    }
    group.add(bGroup);
    animatedSpires.push({ obj: bGroup, baseY: 0, phase: band.phase, speed: band.speed, spin: 0 });
  }

  update(0);

  const archEntry = sampleTrackAt(0.546);
  const archMid = sampleTrackAt(0.584);

  const anchors: ScenicAnchors = {
    sanctumPos: new THREE.Vector3(-55 * S, 78 * S, -62 * S),
    waterfallCamPos: new THREE.Vector3(78 * S, 38 * S, 62 * S),
    waterfallTarget: new THREE.Vector3(176 * S, 22 * S, -20 * S),
    overpassCamPos: new THREE.Vector3(148 * S, 52 * S, 54 * S),
    overpassTarget: new THREE.Vector3(22 * S, 20 * S, -18 * S),
    archCamPos: new THREE.Vector3(
      archEntry.position.x + archEntry.normal.x * 7.8,
      archEntry.position.y + archEntry.normal.y * 7.8,
      archEntry.position.z + archEntry.normal.z * 7.8
    ),
    archTarget: new THREE.Vector3(
      archMid.position.x + archMid.normal.x * 6.8,
      archMid.position.y + archMid.normal.y * 6.8,
      archMid.position.z + archMid.normal.z * 6.8
    ),
  };

  return {
    group,
    anchors,
    applyMood,
    update,
    dispose: () => {
      disposables.geoms.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
