import * as THREE from 'three';
import { createSeededRandom, fbm2D, range } from '../scene/seededRandom';
import { minClearanceFromTrack, sampleTrackArray, sampleTrackAt, WORLD_SCALE } from '../scene/trackMath';
import { LIGHTING_MOODS, type LightingMood } from '../scene/skyAndLighting';
import type { ScenicAnchors, WorldBuildResult } from '../scene/worldBuilder';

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
  hasRuins?: boolean;
  hasGiantCrystal?: boolean;
  crystalPaletteIdx?: number;
  treeCount?: number;
  tier: 'hero' | 'mid' | 'horizon';
}

const CRYSTAL_COLORS = [0x22d3ee, 0xa855f7, 0xf43f5e, 0xf59e0b, 0x10b981];
const GRASS = new THREE.Color(0x5fbf4a);
const GRASS_DARK = new THREE.Color(0x3f9a38);
const DIRT = new THREE.Color(0xb07a4a);
const ROCK = new THREE.Color(0x8d7a66);
const ROCK_DARK = new THREE.Color(0x6a5a4c);

const WATERFALL_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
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
  void main() {
    float flow = fract(vUv.y * 3.4 - uTime * 0.85);
    float streak = smoothstep(0.15, 0.55, flow) * (1.0 - smoothstep(0.7, 0.98, flow));
    float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
    vec3 col = mix(uDeepColor, uBrightColor, streak);
    col = mix(col, uFoamColor, smoothstep(0.82, 1.0, vUv.y) * 0.65);
    float alpha = edge * (0.55 + streak * 0.35) * uGlow;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
  }
`;

function hashNoise(x: number, z: number, seed: number): number {
  return fbm2D(x, z, 3, seed);
}

function buildIslandGeometry(radius: number, depth: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 28, 18);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n = hashNoise(x * 1.7 + seed * 0.01, z * 1.7, seed);
    const radial = 0.86 + n * 0.22;

    if (y >= 0) {
      y = y * 0.34 + 0.06 + n * 0.06;
      x *= radial;
      z *= radial;
      const grassMix = THREE.MathUtils.clamp((y - 0.04) * 3.2, 0, 1);
      color.copy(GRASS_DARK).lerp(GRASS, grassMix);
    } else {
      const t = -y;
      y = -t * (depth / radius) * (0.85 + n * 0.4);
      const taper = 1.0 - t * 0.48;
      x *= radial * taper;
      z *= radial * taper;
      color.copy(ROCK).lerp(ROCK_DARK, t);
      if (t < 0.28) color.lerp(DIRT, 1 - t / 0.28);
    }

    pos.setXYZ(i, x * radius, y * radius, z * radius);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function addTree(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  blossom: boolean,
  scale: number,
  trunkMat: THREE.Material,
  leafMat: THREE.Material,
  geos: THREE.BufferGeometry[]
) {
  const tree = new THREE.Group();
  const trunkH = (blossom ? 5.2 : 6.4) * scale;
  const trunkGeo = new THREE.CylinderGeometry(0.42 * scale, 0.62 * scale, trunkH, 8);
  geos.push(trunkGeo);
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = trunkH * 0.5;
  trunk.castShadow = true;
  tree.add(trunk);

  if (blossom) {
    const canopyGeo = new THREE.SphereGeometry(2.8 * scale, 12, 10);
    geos.push(canopyGeo);
    const canopy = new THREE.Mesh(canopyGeo, leafMat);
    canopy.position.y = trunkH + 0.7 * scale;
    canopy.castShadow = true;
    tree.add(canopy);
  } else {
    for (let t = 0; t < 3; t++) {
      const coneGeo = new THREE.ConeGeometry((3.4 - t * 0.7) * scale, 3.6 * scale, 10);
      geos.push(coneGeo);
      const cone = new THREE.Mesh(coneGeo, leafMat);
      cone.position.y = trunkH * 0.62 + t * 2.05 * scale;
      cone.castShadow = true;
      tree.add(cone);
    }
  }

  tree.position.set(x, y, z);
  group.add(tree);
}

function addCrystal(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  height: number,
  color: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[]
) {
  const geo = new THREE.OctahedronGeometry(height * 0.38, 0);
  geo.scale(0.7, 1.55, 0.7);
  geos.push(geo);
  const mat = new THREE.MeshLambertMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.55,
  });
  mats.push(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y + height * 0.45, z);
  mesh.castShadow = true;
  group.add(mesh);
}

function addRuin(
  group: THREE.Group,
  stoneMat: THREE.Material,
  geos: THREE.BufferGeometry[]
) {
  const pillarGeo = new THREE.CylinderGeometry(0.7, 0.85, 7.2, 10);
  const lintelGeo = new THREE.BoxGeometry(8.4, 0.9, 1.4);
  geos.push(pillarGeo, lintelGeo);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, stoneMat);
    pillar.position.set(side * 3.1, 3.6, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);
  }
  const lintel = new THREE.Mesh(lintelGeo, stoneMat);
  lintel.position.set(0, 7.4, 0);
  lintel.castShadow = true;
  group.add(lintel);
}

/**
 * Smooth stylized sky world for the Mario-like preview.
 * Same island layout and scenic cameras as the voxel original.
 */
export function buildSmoothWorldEnvironment(options?: { isMobile?: boolean }): WorldBuildResult {
  const isMobile = Boolean(options?.isMobile);
  const S = WORLD_SCALE;
  const group = new THREE.Group();
  group.name = 'SmoothWorld';
  const rng = createSeededRandom(2026);
  const geos: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackSamples = sampleTrackArray(320);

  const islandMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a4e32 });
  const pineMat = new THREE.MeshLambertMaterial({ color: 0x2f8a3a });
  const blossomMat = new THREE.MeshLambertMaterial({ color: 0xf4a0b8 });
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0xe6d3b0 });
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xf7fbff });
  const seaMat = new THREE.MeshLambertMaterial({ color: 0xeaf3ff });
  materials.push(islandMat, trunkMat, pineMat, blossomMat, stoneMat, cloudMat, seaMat);

  const waterfallShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.05 },
      uDeepColor: { value: new THREE.Color(0x1d8fd6) },
      uBrightColor: { value: new THREE.Color(0x7ae7ff) },
      uFoamColor: { value: new THREE.Color(0xf4fdff) },
    },
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  materials.push(waterfallShaderMat);

  const waterfallLips: Array<{ pos: THREE.Vector3; width: number; drop: number }> = [];
  const cloudEntries: Array<{ mesh: THREE.Object3D; baseX: number; speed: number }> = [];

  const placeIsland = (spec: IslandSpec) => {
    const island = new THREE.Group();
    island.position.set(spec.x, spec.y, spec.z);
    const radius = spec.radius * (spec.tier === 'horizon' ? 5.4 : 3.5) * S * 0.72;
    const depth = spec.depth * (spec.tier === 'horizon' ? 4.6 : 3.1) * S * 0.55;
    const geo = buildIslandGeometry(radius, depth, spec.seed);
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, islandMat);
    mesh.castShadow = spec.tier !== 'horizon';
    mesh.receiveShadow = true;
    island.add(mesh);

    const topY = radius * 0.28;
    const treeCount = (spec.treeCount ?? 0) + (spec.tier === 'hero' ? 4 : 1);
    for (let t = 0; t < treeCount; t++) {
      const a = rng() * Math.PI * 2;
      const rad = range(rng, radius * 0.16, radius * 0.58);
      const blossom = rng() < 0.34;
      addTree(
        island,
        Math.cos(a) * rad,
        topY,
        Math.sin(a) * rad,
        blossom,
        spec.tier === 'horizon' ? 2.1 : spec.tier === 'hero' ? 1.7 : 1.35,
        trunkMat,
        blossom ? blossomMat : pineMat,
        geos
      );
    }

    if (spec.hasRuins) addRuin(island, stoneMat, geos);

    if (spec.hasGiantCrystal) {
      const pal = CRYSTAL_COLORS[spec.crystalPaletteIdx ?? 0];
      addCrystal(island, -radius * 0.18, topY, radius * 0.08, spec.tier === 'hero' ? 16 : 10, pal, geos, materials);
    }

    if (spec.hasWaterfall) {
      const drop = spec.waterfallDrop ?? 140 * S;
      const width = spec.waterfallWidth ?? 14;
      const angle = spec.waterfallAngle ?? 0;
      const lx = Math.cos(angle) * radius * 1.02;
      const lz = Math.sin(angle) * radius * 1.02;
      const lipY = topY * 0.15;
      const wfGeom = new THREE.PlaneGeometry(width, drop, 1, 8);
      geos.push(wfGeom);
      const wf = new THREE.Mesh(wfGeom, waterfallShaderMat);
      wf.position.set(lx, lipY - drop * 0.5, lz);
      wf.rotation.y = Math.atan2(Math.cos(angle), Math.sin(angle));
      const wfCross = new THREE.Mesh(wfGeom, waterfallShaderMat);
      wfCross.position.copy(wf.position);
      wfCross.rotation.y = wf.rotation.y + Math.PI * 0.5;
      wfCross.scale.x = 0.72;
      island.add(wf, wfCross);
      waterfallLips.push({
        pos: new THREE.Vector3(spec.x + lx, spec.y + lipY, spec.z + lz),
        width,
        drop,
      });
    }

    group.add(island);
  };

  const heroSpecs: IslandSpec[] = [
    { x: -55 * S, y: 78 * S, z: -62 * S, radius: 13, depth: 18, seed: 101, hasWaterfall: true, waterfallAngle: Math.PI * 0.25, waterfallDrop: 175 * S, waterfallWidth: 16, hasRuins: true, hasGiantCrystal: true, crystalPaletteIdx: 1, treeCount: 8, tier: 'hero' },
    { x: 188 * S, y: 68 * S, z: -18 * S, radius: 12, depth: 15, seed: 202, hasWaterfall: true, waterfallAngle: Math.PI * 1.05, waterfallDrop: 175 * S, waterfallWidth: 15, hasGiantCrystal: true, crystalPaletteIdx: 0, treeCount: 7, tier: 'hero' },
    { x: 165 * S, y: 62 * S, z: 196 * S, radius: 11, depth: 14, seed: 303, hasWaterfall: true, waterfallAngle: -Math.PI * 0.65, waterfallDrop: 160 * S, waterfallWidth: 13, hasRuins: true, hasGiantCrystal: true, crystalPaletteIdx: 2, treeCount: 6, tier: 'hero' },
    { x: -115 * S, y: 96 * S, z: -305 * S, radius: 14, depth: 20, seed: 404, hasWaterfall: true, waterfallAngle: Math.PI * 0.45, waterfallDrop: 195 * S, waterfallWidth: 17, hasGiantCrystal: true, crystalPaletteIdx: 4, treeCount: 8, tier: 'hero' },
    { x: -332 * S, y: 66 * S, z: 68 * S, radius: 12, depth: 16, seed: 505, hasWaterfall: true, waterfallAngle: -Math.PI * 0.15, waterfallDrop: 165 * S, waterfallWidth: 14, hasRuins: true, hasGiantCrystal: true, crystalPaletteIdx: 3, treeCount: 7, tier: 'hero' },
    { x: 92 * S, y: -52 * S, z: 158 * S, radius: 12, depth: 13, seed: 606, hasWaterfall: true, waterfallAngle: Math.PI * 0.52, waterfallDrop: 95 * S, waterfallWidth: 13, hasGiantCrystal: true, crystalPaletteIdx: 0, treeCount: 5, tier: 'hero' },
  ];
  for (const spec of heroSpecs) placeIsland(spec);

  let midPlaced = 0;
  let attempts = 0;
  while (midPlaced < 18 && attempts < 280) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const rad = range(rng, 100 * S, 345 * S);
    const ix = Math.cos(angle) * rad;
    const iz = Math.sin(angle) * rad - 25 * S;
    const iy = range(rng, -55 * S, 88 * S);
    const radius = range(rng, 6, 9);
    const worldRadius = radius * 3.5 * S * 0.72;
    if (minClearanceFromTrack(ix, iy, iz, trackSamples) < worldRadius + 30) continue;
    const tooCloseHero = heroSpecs.some(
      (h) => Math.hypot(h.x - ix, h.z - iz) < 48 * S && Math.abs(h.y - iy) < 55 * S
    );
    if (tooCloseHero) continue;
    placeIsland({
      x: ix,
      y: iy,
      z: iz,
      radius,
      depth: range(rng, 8, 13),
      seed: 700 + midPlaced * 37,
      hasWaterfall: midPlaced < 6,
      waterfallAngle: Math.atan2(-iz, -ix),
      waterfallDrop: range(rng, 90, 140) * S,
      waterfallWidth: range(rng, 8, 12),
      hasGiantCrystal: midPlaced % 2 === 0,
      crystalPaletteIdx: midPlaced % CRYSTAL_COLORS.length,
      treeCount: Math.round(range(rng, 2, 5)),
      tier: 'mid',
    });
    midPlaced++;
  }

  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + range(rng, -0.14, 0.14);
    const dist = range(rng, 440 * S, 740 * S);
    placeIsland({
      x: Math.cos(angle) * dist,
      y: range(rng, -70 * S, 115 * S),
      z: Math.sin(angle) * dist - 25 * S,
      radius: range(rng, 8, 13),
      depth: range(rng, 10, 16),
      seed: 1500 + i * 53,
      hasWaterfall: i % 4 === 0,
      waterfallAngle: angle + Math.PI,
      waterfallDrop: range(rng, 130, 210) * S,
      waterfallWidth: 16,
      hasGiantCrystal: i % 3 === 0,
      crystalPaletteIdx: i % CRYSTAL_COLORS.length,
      treeCount: 3,
      tier: 'horizon',
    });
  }

  // Central rounded sanctum on the hero island
  const sanctum = new THREE.Group();
  sanctum.position.set(-55 * S, 78 * S + 8, -62 * S);
  const pedestalGeo = new THREE.CylinderGeometry(7.5, 10, 8, 16);
  const spireGeo = new THREE.ConeGeometry(3.2, 22, 10);
  geos.push(pedestalGeo, spireGeo);
  const pedestal = new THREE.Mesh(pedestalGeo, stoneMat);
  pedestal.position.y = 4;
  pedestal.castShadow = true;
  const spireMat = new THREE.MeshLambertMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.7 });
  materials.push(spireMat);
  const spire = new THREE.Mesh(spireGeo, spireMat);
  spire.position.y = 20;
  sanctum.add(pedestal, spire);
  const ringGeo = new THREE.TorusGeometry(12, 0.45, 8, 28);
  geos.push(ringGeo);
  const ringMat = new THREE.MeshLambertMaterial({ color: 0xfde68a, emissive: 0xfbbf24, emissiveIntensity: 0.45 });
  materials.push(ringMat);
  const ringA = new THREE.Mesh(ringGeo, ringMat);
  ringA.position.y = 18;
  ringA.rotation.x = 0.4;
  const ringB = new THREE.Mesh(ringGeo, ringMat);
  ringB.position.y = 18;
  ringB.rotation.z = -0.35;
  ringB.scale.setScalar(1.25);
  sanctum.add(ringA, ringB);
  group.add(sanctum);

  // Soft cloud sea
  const seaGeo = new THREE.SphereGeometry(920 * S, 28, 16);
  geos.push(seaGeo);
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.scale.set(1, 0.045, 1);
  sea.position.set(0, -168 * S, -20 * S);
  sea.name = 'SmoothCloudSea';
  group.add(sea);

  const puffGeo = new THREE.SphereGeometry(1, 12, 10);
  geos.push(puffGeo);
  for (let i = 0; i < (isMobile ? 18 : 32); i++) {
    const puff = new THREE.Group();
    const blobs = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < blobs; b++) {
      const blob = new THREE.Mesh(puffGeo, cloudMat);
      const s = range(rng, 10, 22) * S * 0.55;
      blob.scale.set(s * 1.3, s * 0.7, s);
      blob.position.set(range(rng, -16, 16) * S, range(rng, -3, 4) * S, range(rng, -10, 10) * S);
      puff.add(blob);
    }
    const lower = i < 20;
    const angle = rng() * Math.PI * 2;
    const dist = lower ? range(rng, 40 * S, 640 * S) : range(rng, 300 * S, 740 * S);
    const cx = Math.cos(angle) * dist;
    puff.position.set(cx, lower ? range(rng, -120 * S, -78 * S) : range(rng, 70 * S, 155 * S), Math.sin(angle) * dist - 20 * S);
    group.add(puff);
    cloudEntries.push({ mesh: puff, baseX: cx, speed: range(rng, 1.0, 2.6) });
  }

  const splashGeo = new THREE.SphereGeometry(1.1, 8, 6);
  geos.push(splashGeo);
  const splashMat = new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.75 });
  materials.push(splashMat);
  const splashCount = Math.max(1, waterfallLips.length * 10);
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashMesh.frustumCulled = false;
  if (waterfallLips.length > 0) group.add(splashMesh);

  const splashParticles = waterfallLips.flatMap((wf) =>
    Array.from({ length: 10 }, () => ({
      lip: wf.pos,
      width: wf.width,
      drop: wf.drop,
      lateral: range(rng, -0.4, 0.4) * wf.width,
      phase: rng(),
      speed: range(rng, 0.24, 0.46),
      scale: range(rng, 0.7, 1.4),
    }))
  );

  const _mat4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();

  const update = (time: number) => {
    waterfallShaderMat.uniforms.uTime.value = time;
    ringA.rotation.y = time * 0.24;
    ringB.rotation.y = -time * 0.18;
    for (let i = 0; i < cloudEntries.length; i++) {
      const c = cloudEntries[i];
      c.mesh.position.x = c.baseX + Math.sin(time * 0.045 * c.speed + i * 2.1) * 28;
    }
    for (let i = 0; i < splashParticles.length; i++) {
      const p = splashParticles[i];
      const t = (p.phase + time * p.speed) % 1;
      _pos.set(p.lip.x + p.lateral, p.lip.y - t * p.drop, p.lip.z);
      const s = p.scale * (1 - t * 0.45);
      _scale.set(s, s, s);
      _quat.identity();
      _mat4.compose(_pos, _quat, _scale);
      splashMesh.setMatrixAt(i, _mat4);
    }
    if (splashParticles.length > 0) splashMesh.instanceMatrix.needsUpdate = true;
  };

  const applyMood = (mood: LightingMood) => {
    const cfg = LIGHTING_MOODS[mood];
    cloudMat.color.setHex(cfg.cloudTint);
    seaMat.color.setHex(cfg.cloudTint).multiplyScalar(mood === 'daybreak' ? 0.96 : 0.88);
    waterfallShaderMat.uniforms.uGlow.value = cfg.waterfallGlow;
  };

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
      geos.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
