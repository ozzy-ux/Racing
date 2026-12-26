import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom, fbm2D, hash2D, range } from './seededRandom';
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
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATERFALL_FRAG = `
  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uBrightColor;
  uniform vec3 uFoamColor;
  varying vec2 vUv;
  void main() {
    float flow = fract(vUv.y * 5.2 - uTime * 0.7);
    float streak = smoothstep(0.15, 0.5, flow) * (1.0 - smoothstep(0.7, 0.98, flow));
    float edge = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
    float topFoam = smoothstep(0.9, 1.0, vUv.y);
    float bottomFade = smoothstep(0.0, 0.12, vUv.y);
    vec3 col = mix(uDeepColor, uBrightColor, streak * 0.38 + 0.42);
    col = mix(col, uFoamColor, topFoam * 0.7);
    float alpha = edge * bottomFade * 0.94;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function toFlat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) geo.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Normalizes attributes and merges non-indexed BufferGeometries into one draw call, disposing inputs. */
function mergeNormalized(
  geoms: THREE.BufferGeometry[],
  keepColor: boolean
): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null;
  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < geoms.length; i++) {
    const raw = geoms[i];
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (g.getAttribute('uv')) g.deleteAttribute('uv');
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
  const flat = toFlat(geo);
  const scratch = new THREE.Color();
  paintFaces(flat, (x, y, z, _nx, ny, _nz) => {
    const jitter = fbm2D(x * 0.075, z * 0.075 + y * 0.05, 2, seed + 3);
    // Upward-facing rolling meadow cap
    if (ny > 0.55 && y > -radius * 0.04) {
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
    // Subtle sunlit flat ledge top accent vs cool darkened overhang crease
    if (ny > 0.28) {
      scratch.lerp(ROCK_LIT, 0.32);
    } else if (ny < -0.32) {
      scratch.lerp(ROCK_DEEP, 0.38);
    }
    // Subtle per-facet stone variation so every triangle stays distinct under real lighting
    scratch.offsetHSL(0, (jitter - 0.5) * 0.02, (jitter - 0.5) * 0.08);
    return scratch;
  });
  flat.computeBoundingSphere();
  return flat;
}

function createRoundTree(
  height: number,
  rng: () => number,
  trunkMat: THREE.Material,
  canopyMats: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();
  const trunkH = height * 0.34;
  const trunk = new THREE.Mesh(toFlat(new THREE.CylinderGeometry(height * 0.04, height * 0.062, trunkH, 5)), trunkMat);
  trunk.position.y = trunkH * 0.5;
  g.add(trunk);

  const canopyMat = canopyMats[Math.floor(rng() * canopyMats.length)];
  const blobs = 3;
  for (let i = 0; i < blobs; i++) {
    const s = height * range(rng, 0.26, 0.36) * (i === 0 ? 1.12 : 0.86);
    const canopy = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(s, 0)), canopyMat);
    canopy.position.set(
      range(rng, -height * 0.12, height * 0.14),
      trunkH + height * range(rng, 0.16, 0.34),
      range(rng, -height * 0.12, height * 0.12)
    );
    canopy.scale.set(range(rng, 1.0, 1.28), range(rng, 0.82, 1.08), range(rng, 0.96, 1.2));
    canopy.rotation.set(rng() * 0.6, rng() * Math.PI, rng() * 0.4);
    g.add(canopy);
  }
  return g;
}

function createBareTree(height: number, rng: () => number, bareMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const trunkH = height * 0.72;
  const trunk = new THREE.Mesh(toFlat(new THREE.CylinderGeometry(height * 0.025, height * 0.045, trunkH, 5)), bareMat);
  trunk.position.y = trunkH * 0.5;
  g.add(trunk);

  const branches = 5;
  for (let i = 0; i < branches; i++) {
    const len = height * range(rng, 0.22, 0.38);
    const branch = new THREE.Mesh(toFlat(new THREE.CylinderGeometry(height * 0.012, height * 0.02, len, 4)), bareMat);
    const yaw = (i / branches) * Math.PI * 2 + rng() * 0.4;
    const tilt = range(rng, 0.45, 0.95);
    branch.position.set(Math.cos(yaw) * len * 0.28, trunkH * range(rng, 0.62, 0.92), Math.sin(yaw) * len * 0.28);
    branch.rotation.set(Math.sin(yaw) * tilt, 0, -Math.cos(yaw) * tilt);
    g.add(branch);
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
  const geo = toFlat(new THREE.DodecahedronGeometry(size, 0));
  cleavePolyhedron(geo, Math.floor(rng() * 9999), 0.36, true);
  geo.scale(1.08 + rng() * 0.18, 0.66 + rng() * 0.24, 0.88 + rng() * 0.22);
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  paintFaces(geo, (_x, _y, _z, _nx, ny) => {
    // Natural normal-based shading instead of alternating checkerboard light/dark triangles
    if (ny > 0.35) scratch.copy(BOULDER).offsetHSL(0, 0, 0.03);
    else if (ny < -0.25) scratch.copy(BOULDER_DARK).offsetHSL(0, 0, -0.05);
    else scratch.copy(BOULDER_DARK).lerp(BOULDER, 0.38 + rng() * 0.28);
    scratch.offsetHSL(0, (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.05);
    return scratch;
  });
  return new THREE.Mesh(geo, boulderMat);
}

function createCliffChunk(size: number, rng: () => number, chunkMat: THREE.Material): THREE.Mesh {
  const geo = toFlat(new THREE.DodecahedronGeometry(size, 0));
  cleavePolyhedron(geo, Math.floor(rng() * 9999), 0.44, true);
  geo.scale(1.22 + rng() * 0.28, 0.62 + rng() * 0.42, 0.78 + rng() * 0.32);
  geo.computeVertexNormals();
  const scratch = new THREE.Color();
  paintFaces(geo, (_x, _y, _z, _nx, ny) => {
    // Cool slate/limestone strata shading with subtle bottom AO (real lights handle facet direction)
    if (ny > 0.25) scratch.copy(ROCK).lerp(ROCK_LIT, 0.45);
    else if (ny < -0.25) scratch.copy(ROCK_DEEP).lerp(ROCK_DARK, 0.35);
    else scratch.copy(ROCK_MID).lerp(ROCK, rng() * 0.6);
    scratch.offsetHSL(0, 0, (rng() - 0.5) * 0.06);
    return scratch;
  });
  return new THREE.Mesh(geo, chunkMat);
}

/** Two-tier sculpted faceted rock fang matching the stepped slate cliff silhouette. */
function createHangingSpire(
  radius: number,
  height: number,
  rng: () => number,
  mat: THREE.Material
): THREE.Mesh {
  const seed = Math.floor(rng() * 9999);
  const segs = 7;
  const ringTop: THREE.Vector3[] = [];
  const ringMid: THREE.Vector3[] = [];
  const ringLow: THREE.Vector3[] = [];
  const step = (Math.PI * 2) / segs;

  for (let i = 0; i < segs; i++) {
    const a = i * step + (hash2D(i, 1, seed) - 0.5) * step * 0.38;
    const notch = hash2D(i, 2, seed) > 0.72 ? 0.78 : 1.0;
    const rTop = radius * (0.86 + hash2D(i, 3, seed) * 0.32) * notch;
    ringTop.push(new THREE.Vector3(Math.cos(a) * rTop, height * 0.5, Math.sin(a) * rTop));

    const aMid = a + (hash2D(i, 4, seed) - 0.5) * step * 0.32;
    const rMid = radius * (0.58 + hash2D(i, 5, seed) * 0.34) * (i % 3 === 0 ? 0.85 : 1.0);
    const yMid = height * (0.04 + (hash2D(i, 6, seed) - 0.5) * 0.14);
    ringMid.push(new THREE.Vector3(Math.cos(aMid) * rMid, yMid, Math.sin(aMid) * rMid));

    const aLow = aMid + (hash2D(i, 7, seed) - 0.5) * step * 0.28;
    const rLow = radius * (0.24 + hash2D(i, 8, seed) * 0.2);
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

  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const geo = toFlat(raw);
  const scratch = new THREE.Color();
  paintFaces(geo, (_x, y, _z, _nx, ny) => {
    const f = THREE.MathUtils.clamp((height * 0.5 - y) / height, 0, 1);
    scratch.copy(ROCK_MID).lerp(ROCK_DEEP, f * 0.85);
    if (ny > 0.22) scratch.lerp(ROCK_LIT, 0.28);
    else if (ny < -0.3) scratch.lerp(ROCK_DEEP, 0.25);
    scratch.offsetHSL(0, 0, (rng() - 0.5) * 0.06);
    return scratch;
  });
  return new THREE.Mesh(geo, mat);
}

function createCloud(width: number, rng: () => number, cloudMat: THREE.Material): THREE.Mesh {
  const puffs = 6 + Math.floor(rng() * 3);
  const parts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  for (let i = 0; i < puffs; i++) {
    const s = width * range(rng, 0.22, 0.4);
    const g = toFlat(new THREE.IcosahedronGeometry(s, 1));
    pos.set(
      range(rng, -width * 0.42, width * 0.42),
      range(rng, -s * 0.08, s * 0.16),
      range(rng, -width * 0.24, width * 0.24)
    );
    scale.set(1.15, 0.7, 1);
    mat4.compose(pos, quat, scale);
    g.applyMatrix4(mat4);
    parts.push(g);
  }
  const merged = mergeNormalized(parts, false) ?? new THREE.IcosahedronGeometry(width * 0.3, 1);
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
  foamMat: THREE.Material,
  trunkMat: THREE.Material,
  bareMat: THREE.Material,
  canopyMats: THREE.Material[],
  boulderMat: THREE.Material,
  propBuckets: Map<THREE.Material, THREE.BufferGeometry[]>,
  disposables: { geoms: THREE.BufferGeometry[]; mats: THREE.Material[] }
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

  const segments = spec.tier === 'horizon' ? 11 : spec.tier === 'hero' ? 16 : 13;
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

  // Merge the entire island body + cliff slabs + hanging spires + floating shards into 1 frustum-cullable draw call
  const mergedIsland = mergeNormalized(rockParts, true);
  if (mergedIsland) {
    disposables.geoms.push(mergedIsland);
    islandGroup.add(new THREE.Mesh(mergedIsland, islandMat));
  }

  const propGroup = new THREE.Group();
  propGroup.position.set(spec.x, spec.y, spec.z);

  const treeCount = spec.treeCount ?? 0;
  for (let i = 0; i < treeCount; i++) {
    const treeH = range(rng, spec.radius * 0.34, spec.radius * 0.56);
    const tree = createRoundTree(treeH, rng, trunkMat, canopyMats);
    const tPos = placeOnGrass(islandGroup, spec, rng, 0.08, 0.52);
    tree.position.set(tPos.x, tPos.y - treeH * 0.04, tPos.z);
    tree.rotation.y = rng() * Math.PI * 2;
    propGroup.add(tree);
  }

  if (spec.landmark === 'bare' || spec.tier === 'hero') {
    const bareH = spec.radius * range(rng, 0.62, 0.82);
    const bare = createBareTree(bareH, rng, bareMat);
    const edge = placeOnGrass(islandGroup, spec, rng, 0.42, 0.62);
    bare.position.set(edge.x, edge.y - bareH * 0.03, edge.z);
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

  let waterfallLipWorld: THREE.Vector3 | undefined;
  if (spec.hasWaterfall) {
    const drop = spec.waterfallDrop ?? spec.depth * 1.7;
    const width = spec.waterfallWidth ?? spec.radius * 0.16;
    const angle = spec.waterfallAngle ?? 0;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const lipR = islandLipRadius(spec.radius, spec.seed, angle) * 1.045;
    const lx = dirX * lipR;
    const lz = dirZ * lipR;
    const yaw = Math.atan2(dirX, dirZ);
    const topY = islandTopHeight(spec.radius, spec.seed, lx, lz) - spec.radius * 0.02;
    const wfGeom = new THREE.PlaneGeometry(width, drop, 1, 1);
    disposables.geoms.push(wfGeom);

    const wfA = new THREE.Mesh(wfGeom, waterfallMat);
    wfA.position.set(lx, topY - drop * 0.5, lz);
    wfA.rotation.y = yaw;
    wfA.renderOrder = 3;

    const wfB = new THREE.Mesh(wfGeom, waterfallMat);
    wfB.position.set(lx, topY - drop * 0.5, lz);
    wfB.rotation.y = yaw + Math.PI * 0.5;
    wfB.scale.x = 0.55;
    wfB.renderOrder = 3;
    islandGroup.add(wfA, wfB);

    const lipRockX = lx - dirX * width * 0.85;
    const lipRockZ = lz - dirZ * width * 0.85;
    const lipRock = createBoulder(width * 0.42, rng, boulderMat);
    lipRock.position.set(lipRockX, islandTopHeight(spec.radius, spec.seed, lipRockX, lipRockZ) + width * 0.06, lipRockZ);
    propGroup.add(lipRock);

    const splashCount = spec.tier === 'horizon' ? 2 : 4;
    for (let i = 0; i < splashCount; i++) {
      const puff = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(width * range(rng, 0.28, 0.48), 0)), foamMat);
      puff.position.set(
        lx + dirX * range(rng, 0.4, 1.6) + range(rng, -width * 0.35, width * 0.35),
        topY - drop + range(rng, 0.6, 2.4),
        lz + dirZ * range(rng, 0.4, 1.6) + range(rng, -width * 0.35, width * 0.35)
      );
      puff.scale.y = 0.5;
      propGroup.add(puff);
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

  const islandMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });
  const waterfallMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(WATER_DEEP) },
      uBrightColor: { value: new THREE.Color(WATER_BRIGHT) },
      uFoamColor: { value: new THREE.Color(0xf4fbff) },
    },
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: TRUNK, roughness: 0.88, metalness: 0.02, flatShading: true });
  const bareMat = new THREE.MeshStandardMaterial({ color: BARE, roughness: 0.9, metalness: 0.02, flatShading: true });
  const canopyMats = CANOPY.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.84, metalness: 0.02, flatShading: true })
  );
  const boulderMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const cloudMat = new THREE.MeshLambertMaterial({
    color: CLOUD,
    flatShading: true,
  });
  const foamMat = new THREE.MeshLambertMaterial({
    color: FOAM,
    flatShading: true,
    transparent: true,
    opacity: 0.88,
  });
  const propBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  disposables.mats.push(islandMat, waterfallMat, trunkMat, bareMat, ...canopyMats, boulderMat, cloudMat, foamMat);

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
        foamMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        propBuckets,
        disposables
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
        foamMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        propBuckets,
        disposables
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
        foamMat,
        trunkMat,
        bareMat,
        canopyMats,
        boulderMat,
        propBuckets,
        disposables
      ).group
    );
  }

  // Emit one merged draw call per shared prop material (trees, canopies, bare branches, boulders, foam)
  for (const [mat, parts] of propBuckets.entries()) {
    const needsColor = mat === boulderMat || mat === islandMat;
    const merged = mergeNormalized(parts, needsColor);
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
    const cloud = createCloud(range(rng, band === 2 ? 42 : 26, band === 2 ? 70 : 48) * S, rng, cloudMat);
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

  const seaGeo = toFlat(new THREE.CircleGeometry(980 * S, 28));
  seaGeo.rotateX(-Math.PI / 2);
  const seaPos = seaGeo.getAttribute('position');
  for (let i = 0; i < seaPos.count; i++) {
    const x = seaPos.getX(i);
    const z = seaPos.getZ(i);
    seaPos.setY(i, fbm2D(x * 0.004, z * 0.004, 3, 9101) * 22 * S);
  }
  seaGeo.computeVertexNormals();
  disposables.geoms.push(seaGeo);
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0xc5deec,
    roughness: 0.98,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.42,
  });
  disposables.mats.push(seaMat);
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.set(0, -196 * S, -20 * S);
  seaMesh.name = 'CloudSeaFloor';
  group.add(seaMesh);

  const update = (time: number) => {
    waterfallMat.uniforms.uTime.value = time;
    for (let i = 0; i < cloudEntries.length; i++) {
      const c = cloudEntries[i];
      c.obj.position.x = c.baseX + Math.sin(time * 0.045 * c.speed + i * 1.7) * 22;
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
