import * as THREE from 'three';
import { createSeededRandom, fbm2D, range } from './seededRandom';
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
const ROCK_LIT = new THREE.Color(0xe0b06a);
const ROCK = new THREE.Color(0xc99252);
const ROCK_MID = new THREE.Color(0xb07a42);
const ROCK_DARK = new THREE.Color(0x8a5a32);
const TRUNK = 0x8a6240;
const BARE = 0x9a7350;
const CANOPY = [0xf0c14a, 0xe3923a, 0xd4653c, 0xe8b24a, 0xc9843a];
const BOULDER = new THREE.Color(0xc4c0b6);
const BOULDER_DARK = new THREE.Color(0x9a968c);
const CLOUD = 0xf7fbff;
const WATER_DEEP = 0x2f7eaa;
const WATER_BRIGHT = 0x7ec4de;
const FOAM = 0xf4fbff;

const WATERFALL_LIP = 0.9;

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

function ringPoint(angle: number, radius: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

function buildIslandGeometry(radius: number, depth: number, segments: number, seed: number): THREE.BufferGeometry {
  const grassRim: THREE.Vector3[] = [];
  const lip: THREE.Vector3[] = [];
  const shoulder: THREE.Vector3[] = [];
  const waist: THREE.Vector3[] = [];
  const belly: THREE.Vector3[] = [];
  const topCenter = new THREE.Vector3(0, radius * 0.04, 0);
  const tip = new THREE.Vector3(
    (fbm2D(0.4, 1.1, 2, seed + 7) - 0.5) * radius * 0.28,
    -depth,
    (fbm2D(1.3, 0.2, 2, seed + 11) - 0.5) * radius * 0.28
  );
  const lipDrop = radius * 0.055;

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const rimNoise = 0.72 + fbm2D(Math.cos(a) * 1.9, Math.sin(a) * 1.9, 3, seed) * 0.42;
    const r = radius * rimNoise;
    const topY = (fbm2D(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 2, seed + 19) - 0.4) * radius * 0.09;
    grassRim.push(ringPoint(a, r * 1.04, topY));
    lip.push(ringPoint(a, r * 0.96, topY - lipDrop));

    const shoulderNoise = 0.7 + fbm2D(Math.cos(a) * 2.4, Math.sin(a) * 2.4, 2, seed + 31) * 0.2;
    shoulder.push(ringPoint(a, radius * shoulderNoise, -depth * 0.22));

    const waistNoise = 0.46 + fbm2D(Math.cos(a) * 2.6, Math.sin(a) * 2.6, 2, seed + 39) * 0.22;
    waist.push(ringPoint(a, radius * waistNoise, -depth * 0.46));

    const bellyNoise = 0.24 + fbm2D(Math.cos(a) * 2.8, Math.sin(a) * 2.8, 2, seed + 47) * 0.18;
    belly.push(ringPoint(a, radius * bellyNoise, -depth * 0.68));
  }

  const positions: number[] = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    // Angle increases toward +Z, which is clockwise from above, so reverse the grass cap winding.
    pushTri(positions, topCenter, grassRim[j], grassRim[i]);
  }
  pushBand(positions, grassRim, lip);
  pushBand(positions, lip, shoulder);
  pushBand(positions, shoulder, waist);
  pushBand(positions, waist, belly);
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    pushTri(positions, belly[i], belly[j], tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const flat = toFlat(geo);
  const scratch = new THREE.Color();
  paintFaces(flat, (x, y, z, nx, ny, nz) => {
    const jitter = fbm2D(x * 0.05, z * 0.05 + y * 0.03, 2, seed + 3);
    if (ny > 0.42 && y > -radius * 0.02) {
      scratch.copy(jitter > 0.55 ? GRASS : GRASS_DARK);
      return scratch;
    }
    if (y > -lipDrop * 1.35) {
      scratch.copy(jitter > 0.5 ? GRASS_RIM : GRASS);
      return scratch;
    }
    const light = nx * 0.42 + ny * 0.28 + nz * -0.62;
    const shade = THREE.MathUtils.clamp(0.58 + light * 0.28 + (jitter - 0.5) * 0.22, 0.32, 1);
    scratch.copy(ROCK_MID).lerp(ROCK_LIT, shade);
    if (ny < -0.35) scratch.lerp(ROCK_DARK, 0.28);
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

function createBoulder(size: number, rng: () => number, boulderMat: THREE.Material): THREE.Mesh {
  const geo = toFlat(new THREE.DodecahedronGeometry(size, 0));
  geo.scale(1.05, 0.72 + rng() * 0.22, 0.9 + rng() * 0.18);
  paintFaces(geo, () => (rng() > 0.45 ? BOULDER : BOULDER_DARK));
  return new THREE.Mesh(geo, boulderMat);
}

function createCloud(width: number, rng: () => number, cloudMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const puffs = 6 + Math.floor(rng() * 3);
  for (let i = 0; i < puffs; i++) {
    const s = width * range(rng, 0.22, 0.4);
    const mesh = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(s, 1)), cloudMat);
    mesh.position.set(
      range(rng, -width * 0.42, width * 0.42),
      range(rng, -s * 0.08, s * 0.16),
      range(rng, -width * 0.24, width * 0.24)
    );
    mesh.scale.set(1.15, 0.7, 1);
    g.add(mesh);
  }
  return g;
}

function placeOnGrass(
  islandGroup: THREE.Group,
  spec: IslandSpec,
  rng: () => number,
  minR: number,
  maxR: number
): THREE.Vector3 {
  const a = rng() * Math.PI * 2;
  const rad = range(rng, spec.radius * minR, spec.radius * maxR);
  return new THREE.Vector3(Math.cos(a) * rad, spec.radius * 0.03, Math.sin(a) * rad);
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
  disposables: { geoms: THREE.BufferGeometry[]; mats: THREE.Material[] }
): { group: THREE.Group; waterfallLipWorld?: THREE.Vector3 } {
  const rng = createSeededRandom(spec.seed);
  const islandGroup = new THREE.Group();
  islandGroup.position.set(spec.x, spec.y, spec.z);

  const segments = spec.tier === 'horizon' ? 7 : spec.tier === 'hero' ? 8 : 7;
  const geom = buildIslandGeometry(spec.radius, spec.depth, segments, spec.seed);
  disposables.geoms.push(geom);
  islandGroup.add(new THREE.Mesh(geom, islandMat));

  const cliffRocks = spec.tier === 'horizon' ? 2 : spec.tier === 'hero' ? 5 : 3;
  for (let i = 0; i < cliffRocks; i++) {
    const a = rng() * Math.PI * 2;
    const drop = range(rng, 0.18, 0.5);
    const y = -spec.depth * drop;
    const surface = spec.radius * (0.74 - drop * 0.34);
    const rock = createBoulder(range(rng, spec.radius * 0.04, spec.radius * 0.07), rng, boulderMat);
    rock.position.set(Math.cos(a) * surface, y, Math.sin(a) * surface);
    rock.rotation.set(rng(), rng() * Math.PI, rng());
    islandGroup.add(rock);
  }

  const treeCount = spec.treeCount ?? 0;
  for (let i = 0; i < treeCount; i++) {
    const treeH = range(rng, spec.radius * 0.34, spec.radius * 0.56);
    const tree = createRoundTree(treeH, rng, trunkMat, canopyMats);
    tree.position.copy(placeOnGrass(islandGroup, spec, rng, 0.08, 0.52));
    tree.rotation.y = rng() * Math.PI * 2;
    islandGroup.add(tree);
  }

  if (spec.landmark === 'bare' || spec.tier === 'hero') {
    const bare = createBareTree(spec.radius * range(rng, 0.62, 0.82), rng, bareMat);
    const edge = placeOnGrass(islandGroup, spec, rng, 0.42, 0.62);
    bare.position.copy(edge);
    bare.rotation.y = rng() * Math.PI;
    islandGroup.add(bare);
  }

  const rockCount = spec.rockCount ?? (spec.tier === 'hero' ? 5 : 2);
  const boulderBoost = spec.landmark === 'boulders' ? 3 : 0;
  for (let i = 0; i < rockCount + boulderBoost; i++) {
    const rock = createBoulder(range(rng, spec.radius * 0.055, spec.radius * 0.11), rng, boulderMat);
    rock.position.copy(placeOnGrass(islandGroup, spec, rng, 0.16, 0.62));
    rock.position.y = spec.radius * 0.015;
    rock.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.3);
    islandGroup.add(rock);
  }

  let waterfallLipWorld: THREE.Vector3 | undefined;
  if (spec.hasWaterfall) {
    const drop = spec.waterfallDrop ?? spec.depth * 1.7;
    const width = spec.waterfallWidth ?? spec.radius * 0.16;
    const angle = spec.waterfallAngle ?? 0;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const lx = dirX * spec.radius * WATERFALL_LIP;
    const lz = dirZ * spec.radius * WATERFALL_LIP;
    const yaw = Math.atan2(dirX, dirZ);
    const topY = -spec.radius * 0.05;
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

    const lipRock = createBoulder(width * 0.42, rng, boulderMat);
    lipRock.position.set(lx - dirX * width * 0.35, -spec.radius * 0.02, lz - dirZ * width * 0.35);
    islandGroup.add(lipRock);

    const splashCount = spec.tier === 'horizon' ? 2 : 4;
    for (let i = 0; i < splashCount; i++) {
      const puff = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(width * range(rng, 0.28, 0.48), 0)), foamMat);
      puff.position.set(
        lx + dirX * range(rng, 0.4, 1.6) + range(rng, -width * 0.35, width * 0.35),
        topY - drop + range(rng, 0.6, 2.4),
        lz + dirZ * range(rng, 0.4, 1.6) + range(rng, -width * 0.35, width * 0.35)
      );
      puff.scale.y = 0.5;
      islandGroup.add(puff);
    }

    waterfallLipWorld = new THREE.Vector3(spec.x + lx, spec.y, spec.z + lz);
  }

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
  const cloudMat = new THREE.MeshStandardMaterial({
    color: CLOUD,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    color: FOAM,
    roughness: 0.7,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.88,
  });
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
      buildFloatingIsland(spec, islandMat, waterfallMat, foamMat, trunkMat, bareMat, canopyMats, boulderMat, disposables)
        .group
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
        disposables
      ).group
    );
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
  const wfLipX = wfIsland.x + wfDirX * wfIsland.radius * WATERFALL_LIP;
  const wfLipZ = wfIsland.z + wfDirZ * wfIsland.radius * WATERFALL_LIP;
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
