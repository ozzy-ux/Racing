import * as THREE from 'three';
import { createSeededRandom, fbm2D, range } from './seededRandom';
import { sampleTrackArray, sampleTrackAt, minClearanceFromTrack, TrackFrame, WORLD_SCALE } from './trackMath';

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
  tier: 'hero' | 'mid' | 'horizon';
}

const GRASS = new THREE.Color(0x5cb84a);
const GRASS_DARK = new THREE.Color(0x3f9438);
const DIRT = new THREE.Color(0xb07a4a);
const ROCK = new THREE.Color(0x8a7764);
const ROCK_DARK = new THREE.Color(0x655646);
const TRUNK = 0x6b4a32;
const PINE = 0x2f7a3c;
const PINE_DARK = 0x246433;
const CLOUD = 0xf4f7fb;
const WATER_DEEP = 0x14648f;
const WATER_BRIGHT = 0x2f97c0;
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
    float flow = fract(vUv.y * 4.2 - uTime * 0.72);
    float streak = smoothstep(0.12, 0.48, flow) * (1.0 - smoothstep(0.68, 0.98, flow));
    float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float topFoam = smoothstep(0.86, 1.0, vUv.y);
    float bottomFade = smoothstep(0.0, 0.1, vUv.y);
    vec3 col = mix(uDeepColor, uBrightColor, streak * 0.85 + 0.15);
    col = mix(col, uFoamColor, topFoam * 0.8);
    float alpha = edge * bottomFade * (0.92 + streak * 0.08);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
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
  colorAt: (cx: number, cy: number, cz: number, ny: number) => THREE.Color
): void {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const ny = (nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2)) / 3;
    color.copy(colorAt(cx, cy, cz, ny));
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

function buildIslandGeometry(radius: number, depth: number, segments: number, seed: number): THREE.BufferGeometry {
  const rim: THREE.Vector3[] = [];
  const lower: THREE.Vector3[] = [];
  const topCenter = new THREE.Vector3(0, radius * 0.08, 0);
  const tip = new THREE.Vector3(0, -depth, 0);

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const n = 0.84 + fbm2D(Math.cos(a) * 1.8, Math.sin(a) * 1.8, 3, seed) * 0.26;
    const r = radius * n;
    const topY = (fbm2D(Math.cos(a) * 2.4, Math.sin(a) * 2.4, 2, seed + 19) - 0.45) * radius * 0.08;
    rim.push(new THREE.Vector3(Math.cos(a) * r, topY, Math.sin(a) * r));
    const lowerN = 0.42 + fbm2D(Math.cos(a) * 2.1, Math.sin(a) * 2.1, 2, seed + 41) * 0.16;
    lower.push(
      new THREE.Vector3(Math.cos(a) * radius * lowerN, -depth * 0.42, Math.sin(a) * radius * lowerN)
    );
  }

  const positions: number[] = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    // Angle increases toward +Z, which is clockwise from above, so reverse the grass cap winding.
    pushTri(positions, topCenter, rim[j], rim[i]);
    pushTri(positions, rim[i], lower[i], rim[j]);
    pushTri(positions, rim[j], lower[i], lower[j]);
    pushTri(positions, lower[i], tip, lower[j]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const flat = toFlat(geo);
  paintFaces(flat, (_x, y, _z, ny) => {
    if (ny > 0.45 && y > -radius * 0.04) {
      return y > radius * 0.03 ? GRASS : GRASS_DARK;
    }
    if (y > -depth * 0.18) return DIRT;
    return ny < -0.15 ? ROCK_DARK : ROCK;
  });
  flat.computeBoundingSphere();
  return flat;
}

function createPine(
  height: number,
  rng: () => number,
  trunkMat: THREE.Material,
  pineMat: THREE.Material,
  pineDarkMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const trunkH = height * 0.34;
  const trunk = new THREE.Mesh(toFlat(new THREE.CylinderGeometry(height * 0.06, height * 0.09, trunkH, 5)), trunkMat);
  trunk.position.y = trunkH * 0.5;
  g.add(trunk);

  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const coneH = height * (0.38 - t * 0.08);
    const coneR = height * (0.28 - t * 0.07);
    const cone = new THREE.Mesh(toFlat(new THREE.ConeGeometry(coneR, coneH, 6)), i === 1 ? pineDarkMat : pineMat);
    cone.position.y = trunkH + i * coneH * 0.42 + coneH * 0.35;
    cone.rotation.y = rng() * Math.PI;
    g.add(cone);
  }
  return g;
}

function createRoundTree(
  height: number,
  rng: () => number,
  trunkMat: THREE.Material,
  pineMat: THREE.Material,
  pineDarkMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const trunkH = height * 0.42;
  const trunk = new THREE.Mesh(toFlat(new THREE.CylinderGeometry(height * 0.055, height * 0.08, trunkH, 5)), trunkMat);
  trunk.position.y = trunkH * 0.5;
  g.add(trunk);

  const canopy = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(height * 0.32, 0)), pineMat);
  canopy.position.y = trunkH + height * 0.22;
  canopy.scale.set(1.05, 0.88, 1.0);
  canopy.rotation.y = rng() * Math.PI;
  g.add(canopy);

  const crown = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(height * 0.2, 0)), pineDarkMat);
  crown.position.set(height * 0.08, trunkH + height * 0.38, -height * 0.04);
  crown.rotation.set(rng(), rng() * Math.PI, rng());
  g.add(crown);
  return g;
}

function createRock(size: number, rng: () => number, rockMat: THREE.Material): THREE.Mesh {
  const geo = toFlat(new THREE.DodecahedronGeometry(size, 0));
  geo.scale(1, 0.62 + rng() * 0.25, 0.85 + rng() * 0.2);
  paintFaces(geo, () => (rng() > 0.5 ? ROCK : ROCK_DARK));
  return new THREE.Mesh(geo, rockMat);
}

function createCloud(width: number, rng: () => number, cloudMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const puffs = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < puffs; i++) {
    const s = width * range(rng, 0.28, 0.52);
    const mesh = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(s, 0)), cloudMat);
    mesh.position.set(range(rng, -width * 0.45, width * 0.45), range(rng, -s * 0.15, s * 0.2), range(rng, -width * 0.28, width * 0.28));
    mesh.scale.y = 0.62;
    g.add(mesh);
  }
  return g;
}

function buildFloatingIsland(
  spec: IslandSpec,
  islandMat: THREE.Material,
  waterfallMat: THREE.ShaderMaterial,
  foamMat: THREE.Material,
  trunkMat: THREE.Material,
  pineMat: THREE.Material,
  pineDarkMat: THREE.Material,
  rockMat: THREE.Material,
  disposables: { geoms: THREE.BufferGeometry[]; mats: THREE.Material[] }
): { group: THREE.Group; waterfallLipWorld?: THREE.Vector3 } {
  const rng = createSeededRandom(spec.seed);
  const islandGroup = new THREE.Group();
  islandGroup.position.set(spec.x, spec.y, spec.z);

  const segments = spec.tier === 'horizon' ? 8 : spec.tier === 'hero' ? 11 : 9;
  const geom = buildIslandGeometry(spec.radius, spec.depth, segments, spec.seed);
  disposables.geoms.push(geom);
  const mesh = new THREE.Mesh(geom, islandMat);
  islandGroup.add(mesh);

  const treeCount = spec.treeCount ?? 0;
  for (let i = 0; i < treeCount; i++) {
    const a = rng() * Math.PI * 2;
    const rad = range(rng, spec.radius * 0.12, spec.radius * 0.58);
    const treeH = range(rng, spec.radius * 0.28, spec.radius * 0.48);
    const tree =
      rng() > 0.38
        ? createPine(treeH, rng, trunkMat, pineMat, pineDarkMat)
        : createRoundTree(treeH * 0.92, rng, trunkMat, pineMat, pineDarkMat);
    tree.position.set(Math.cos(a) * rad, spec.radius * 0.04, Math.sin(a) * rad);
    tree.rotation.y = rng() * Math.PI * 2;
    islandGroup.add(tree);
  }

  const rockCount = spec.rockCount ?? (spec.tier === 'hero' ? 4 : 2);
  for (let i = 0; i < rockCount; i++) {
    const a = rng() * Math.PI * 2;
    const rad = range(rng, spec.radius * 0.2, spec.radius * 0.7);
    const rock = createRock(range(rng, spec.radius * 0.06, spec.radius * 0.12), rng, rockMat);
    rock.position.set(Math.cos(a) * rad, spec.radius * 0.02, Math.sin(a) * rad);
    rock.rotation.set(rng(), rng() * Math.PI, rng());
    islandGroup.add(rock);
  }

  let waterfallLipWorld: THREE.Vector3 | undefined;
  if (spec.hasWaterfall) {
    const drop = spec.waterfallDrop ?? 120;
    const width = spec.waterfallWidth ?? spec.radius * 0.42;
    const angle = spec.waterfallAngle ?? 0;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const lx = dirX * spec.radius * 0.78;
    const lz = dirZ * spec.radius * 0.78;
    const yaw = Math.atan2(dirX, dirZ);
    const wfGeom = new THREE.PlaneGeometry(width, drop, 1, 1);
    disposables.geoms.push(wfGeom);

    const wfA = new THREE.Mesh(wfGeom, waterfallMat);
    wfA.position.set(lx, -drop * 0.5, lz);
    wfA.rotation.y = yaw;
    wfA.renderOrder = 3;

    const wfB = new THREE.Mesh(wfGeom, waterfallMat);
    wfB.position.set(lx, -drop * 0.5, lz);
    wfB.rotation.y = yaw + 0.2;
    wfB.scale.x = 0.62;
    wfB.renderOrder = 3;
    islandGroup.add(wfA, wfB);

    const lipRock = createRock(width * 0.16, rng, rockMat);
    lipRock.position.set(lx - dirX * width * 0.08, 0.4, lz - dirZ * width * 0.08);
    islandGroup.add(lipRock);

    const splashCount = spec.tier === 'horizon' ? 3 : 5;
    for (let i = 0; i < splashCount; i++) {
      const puff = new THREE.Mesh(toFlat(new THREE.IcosahedronGeometry(width * range(rng, 0.12, 0.22), 0)), foamMat);
      puff.position.set(
        lx + dirX * range(rng, 1.2, 4.5) + range(rng, -width * 0.28, width * 0.28),
        -drop + range(rng, 1.5, 5.5),
        lz + dirZ * range(rng, 1.2, 4.5) + range(rng, -width * 0.28, width * 0.28)
      );
      puff.scale.y = 0.55;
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
    roughness: 0.88,
    metalness: 0.03,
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
  const trunkMat = new THREE.MeshStandardMaterial({ color: TRUNK, roughness: 0.86, metalness: 0.04, flatShading: true });
  const pineMat = new THREE.MeshStandardMaterial({ color: PINE, roughness: 0.82, metalness: 0.02, flatShading: true });
  const pineDarkMat = new THREE.MeshStandardMaterial({ color: PINE_DARK, roughness: 0.82, metalness: 0.02, flatShading: true });
  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });
  const cloudMat = new THREE.MeshStandardMaterial({
    color: CLOUD,
    roughness: 0.95,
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
  disposables.mats.push(islandMat, waterfallMat, trunkMat, pineMat, pineDarkMat, rockMat, cloudMat, foamMat);

  const heroSpecs: IslandSpec[] = [
    {
      x: -55 * S,
      y: 78 * S,
      z: -62 * S,
      radius: 34 * S,
      depth: 42 * S,
      seed: 101,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.25,
      waterfallDrop: 150 * S,
      waterfallWidth: 12 * S,
      treeCount: 9,
      rockCount: 5,
      tier: 'hero',
    },
    {
      x: 188 * S,
      y: 68 * S,
      z: -18 * S,
      radius: 30 * S,
      depth: 36 * S,
      seed: 202,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 1.05,
      waterfallDrop: 148 * S,
      waterfallWidth: 11 * S,
      treeCount: 8,
      tier: 'hero',
    },
    {
      x: 165 * S,
      y: 62 * S,
      z: 196 * S,
      radius: 28 * S,
      depth: 34 * S,
      seed: 303,
      hasWaterfall: true,
      waterfallAngle: -Math.PI * 0.65,
      waterfallDrop: 140 * S,
      waterfallWidth: 10 * S,
      treeCount: 7,
      tier: 'hero',
    },
    {
      x: -115 * S,
      y: 96 * S,
      z: -305 * S,
      radius: 36 * S,
      depth: 46 * S,
      seed: 404,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.45,
      waterfallDrop: 165 * S,
      waterfallWidth: 12 * S,
      treeCount: 10,
      tier: 'hero',
    },
    {
      x: -332 * S,
      y: 66 * S,
      z: 68 * S,
      radius: 30 * S,
      depth: 38 * S,
      seed: 505,
      hasWaterfall: true,
      waterfallAngle: -Math.PI * 0.15,
      waterfallDrop: 145 * S,
      waterfallWidth: 10 * S,
      treeCount: 8,
      tier: 'hero',
    },
    {
      x: 92 * S,
      y: -52 * S,
      z: 158 * S,
      radius: 28 * S,
      depth: 32 * S,
      seed: 606,
      hasWaterfall: true,
      waterfallAngle: Math.PI * 0.52,
      waterfallDrop: 90 * S,
      waterfallWidth: 10 * S,
      treeCount: 6,
      tier: 'hero',
    },
  ];

  for (const spec of heroSpecs) {
    group.add(
      buildFloatingIsland(spec, islandMat, waterfallMat, foamMat, trunkMat, pineMat, pineDarkMat, rockMat, disposables)
        .group
    );
  }

  const midTargetCount = isMobile ? 12 : 18;
  let midPlaced = 0;
  let attempts = 0;
  while (midPlaced < midTargetCount && attempts < 280) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const rad = range(rng, 110 * S, 345 * S);
    const ix = Math.cos(angle) * rad;
    const iz = Math.sin(angle) * rad - 25 * S;
    const iy = range(rng, -55 * S, 88 * S);
    const radius = range(rng, 14, 22) * S;
    const clearance = minClearanceFromTrack(ix, iy, iz, trackSamples);
    if (clearance < radius + 30) continue;
    const tooCloseHero = heroSpecs.some(
      (h) => Math.hypot(h.x - ix, h.z - iz) < h.radius + radius + 24 * S && Math.abs(h.y - iy) < 55 * S
    );
    if (tooCloseHero) continue;

    const wfAngle = Math.atan2(-iz, -ix) + range(rng, -0.5, 0.5);
    group.add(
      buildFloatingIsland(
        {
          x: ix,
          y: iy,
          z: iz,
          radius,
          depth: range(rng, 18, 30) * S,
          seed: 700 + midPlaced * 37,
          hasWaterfall: midPlaced < 6,
          waterfallAngle: wfAngle,
          waterfallDrop: range(rng, 80, 130) * S,
          waterfallWidth: range(rng, 8, 12) * S,
          treeCount: Math.round(range(rng, 2, 5)),
          rockCount: 2,
          tier: 'mid',
        },
        islandMat,
        waterfallMat,
        foamMat,
        trunkMat,
        pineMat,
        pineDarkMat,
        rockMat,
        disposables
      ).group
    );
    midPlaced++;
  }

  const horizonCount = isMobile ? 12 : 18;
  for (let i = 0; i < horizonCount; i++) {
    const angle = (i / horizonCount) * Math.PI * 2 + range(rng, -0.14, 0.14);
    const dist = range(rng, 460 * S, 740 * S);
    group.add(
      buildFloatingIsland(
        {
          x: Math.cos(angle) * dist,
          y: range(rng, -70 * S, 115 * S),
          z: Math.sin(angle) * dist - 25 * S,
          radius: range(rng, 28, 46) * S,
          depth: range(rng, 30, 48) * S,
          seed: 1500 + i * 53,
          hasWaterfall: i % 4 === 0,
          waterfallAngle: angle + Math.PI,
          waterfallDrop: range(rng, 120, 190) * S,
          waterfallWidth: 11 * S,
          treeCount: 3,
          rockCount: 2,
          tier: 'horizon',
        },
        islandMat,
        waterfallMat,
        foamMat,
        trunkMat,
        pineMat,
        pineDarkMat,
        rockMat,
        disposables
      ).group
    );
  }

  const cloudEntries: Array<{ obj: THREE.Object3D; baseX: number; speed: number }> = [];
  const cloudCount = isMobile ? 28 : 42;
  for (let i = 0; i < cloudCount; i++) {
    const band = i % 3;
    const angle = rng() * Math.PI * 2;
    const dist = band === 0 ? range(rng, 40 * S, 680 * S) : band === 1 ? range(rng, 180 * S, 760 * S) : range(rng, 80 * S, 520 * S);
    const cloud = createCloud(range(rng, band === 2 ? 36 : 22, band === 2 ? 64 : 46) * S, rng, cloudMat);
    const cx = Math.cos(angle) * dist;
    const cy = band === 0 ? range(rng, -128 * S, -78 * S) : band === 1 ? range(rng, 70 * S, 160 * S) : range(rng, -168 * S, -142 * S);
    cloud.position.set(cx, cy, Math.sin(angle) * dist - 20 * S);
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
    seaPos.setY(i, fbm2D(x * 0.004, z * 0.004, 3, 9101) * 28 * S);
  }
  seaGeo.computeVertexNormals();
  disposables.geoms.push(seaGeo);
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0xc3d7e8,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });
  disposables.mats.push(seaMat);
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.set(0, -168 * S, -20 * S);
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
  const wfLipX = wfIsland.x + wfDirX * wfIsland.radius * 0.78;
  const wfLipZ = wfIsland.z + wfDirZ * wfIsland.radius * 0.78;
  const anchors: ScenicAnchors = {
    sanctumPos: new THREE.Vector3(-55 * S, 78 * S, -62 * S),
    waterfallCamPos: new THREE.Vector3(
      wfLipX + wfDirX * 128 * S - wfDirZ * 46 * S,
      wfIsland.y + 16 * S,
      wfLipZ + wfDirZ * 128 * S + wfDirX * 46 * S
    ),
    waterfallTarget: new THREE.Vector3(wfLipX - wfDirX * 6 * S, wfIsland.y - 18 * S, wfLipZ - wfDirZ * 6 * S),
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
