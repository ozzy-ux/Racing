import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { sampleTrackArray } from './trackMath';

export interface CanyonWorldResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const FLOOR_BASE_Y = -114;

/**
 * Deterministic sculpted canyon floor elevation.
 * Keeps the central circuit basin deep & flat-ish for clear sightlines and Pass 3 outpost tower,
 * then gently rises into windswept foothills and outer canyon rim terraces fading into fog.
 */
function canyonFloorHeightAt(x: number, z: number): number {
  const cx = x - 35;
  const cz = z - 95;
  const r = Math.hypot(cx, cz);

  // Subtle multi-octave dune/wash undulation
  const undul =
    Math.sin(x * 0.0042 + z * 0.0028) * 6.5 +
    Math.cos(x * 0.0091 - z * 0.0074) * 3.8 +
    Math.sin((x + z) * 0.0019) * 9.0;

  // Recessed dry canyon wash meandering south-to-north straight toward the giant horizon planet
  const washCenterX = 115 + Math.sin(z * 0.0032) * 145;
  const washDist = Math.abs(x - washCenterX);
  const washDip = -9.5 * Math.exp(-(washDist * washDist) / (150 * 150));

  // Keep inner racing basin nicely recessed beneath the lowest helix road (y ≈ -70)
  const basinBlend = smoothstep(420, 1450, r);
  const rimLift = basinBlend * basinBlend * 92;

  // Slight extra valley drop straight north so the planet horizon stays wide open
  const northFactor = smoothstep(-250, -1400, z) * Math.exp(-(Math.pow(x - 180, 2) / (950 * 950)));
  const northCut = northFactor * -48;

  // Lower south corridor where the Overview camera sits so terrain never clips/blocks it
  const southFactor = smoothstep(380, 950, z) * Math.exp(-(Math.pow(x - 180, 2) / (680 * 680)));
  const southCut = southFactor * -36;

  return FLOOR_BASE_Y + undul * (0.45 + 0.55 * basinBlend) + washDip + rimLift + northCut + southCut;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface MesaTextures {
  strataMap: THREE.CanvasTexture;
  strataBump: THREE.CanvasTexture;
  floorMap: THREE.CanvasTexture;
  dispose: () => void;
}

function createMesaTextures(): MesaTextures {
  const rand = createSeededRandom(8842);

  // 1. Stratified red-rock cliff face albedo (512x512 crisp bands) + bump (256x256 for fast startup/memory)
  const w = 512;
  const h = 512;
  const mc = document.createElement('canvas');
  mc.width = w;
  mc.height = h;
  const ctx = mc.getContext('2d')!;

  const bw = 256;
  const bh = 256;
  const bc = document.createElement('canvas');
  bc.width = bw;
  bc.height = bh;
  const bctx = bc.getContext('2d')!;

  const strataPalette = [
    '#7c3128', // deep iron-oxide rust
    '#a6462e', // burnt sienna
    '#c8623d', // vibrant terracotta
    '#d9814c', // sunlit canyon orange
    '#8e382e', // crimson-plum shadow rock
    '#e09e66', // pale sandstone vein
    '#b55336', // classic desert red-rock
    '#662b30', // dusky mauve base rock
    '#cf7344', // warm ochre ledge
    '#9a4236', // weathered rust
  ];

  let y = 0;
  while (y < h) {
    const bandH = Math.floor(8 + rand() * 34);
    const col = strataPalette[Math.floor(rand() * strataPalette.length)];
    ctx.fillStyle = col;
    ctx.fillRect(0, y, w, bandH + 2);

    // Subtle wavy sedimentary line across the stratum (scaled 0.5x into 256x256 bump map)
    const bv = Math.floor(78 + rand() * 145);
    const by = y * 0.5;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, by, bw, bandH * 0.5 + 1);

    // Dark recessed bedding groove between rock layers
    ctx.fillStyle = `rgba(42, 16, 26, ${(0.28 + rand() * 0.36).toFixed(2)})`;
    ctx.fillRect(0, y, w, 2 + Math.floor(rand() * 3));
    bctx.fillStyle = 'rgb(28,28,28)';
    bctx.fillRect(0, by, bw, 2);

    // Sunlit pale dust highlight sitting on top edge of ledge
    ctx.fillStyle = `rgba(255, 214, 170, ${(0.12 + rand() * 0.18).toFixed(2)})`;
    ctx.fillRect(0, y + 3, w, 2);

    y += bandH;
  }

  // Fine vertical erosion fissures & desert varnish streaks
  for (let i = 0; i < 420; i++) {
    const fx = rand() * w;
    const fy = rand() * h;
    const fh = 18 + rand() * 72;
    ctx.fillStyle =
      rand() > 0.45
        ? `rgba(48, 20, 32, ${(0.08 + rand() * 0.14).toFixed(2)})`
        : `rgba(248, 198, 148, ${(0.05 + rand() * 0.08).toFixed(2)})`;
    ctx.fillRect(fx, fy, 1 + rand() * 2.5, fh);
    bctx.fillStyle = 'rgba(52,52,52,0.35)';
    bctx.fillRect(fx * 0.5, fy * 0.5, 1, fh * 0.5);
  }

  const strataMap = new THREE.CanvasTexture(mc);
  strataMap.colorSpace = THREE.SRGBColorSpace;
  strataMap.wrapS = THREE.RepeatWrapping;
  strataMap.wrapT = THREE.RepeatWrapping;
  strataMap.anisotropy = 4;

  const strataBump = new THREE.CanvasTexture(bc);
  strataBump.wrapS = THREE.RepeatWrapping;
  strataBump.wrapT = THREE.RepeatWrapping;
  strataBump.anisotropy = 2;

  // 2. Subtle sandy canyon floor detail tile (256x256, multiplied with vertex colors)
  const fs = 256;
  const fc = document.createElement('canvas');
  fc.width = fs;
  fc.height = fs;
  const fctx = fc.getContext('2d')!;
  fctx.fillStyle = '#d4d0d8';
  fctx.fillRect(0, 0, fs, fs);
  for (let i = 0; i < 110; i++) {
    const ry = rand() * fs;
    fctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,230,0.08)' : 'rgba(90,62,88,0.09)';
    fctx.fillRect(0, ry, fs, 1 + rand() * 4);
  }
  for (let i = 0; i < 1600; i++) {
    fctx.fillStyle = rand() > 0.5 ? 'rgba(255,235,215,0.08)' : 'rgba(62,40,68,0.11)';
    fctx.fillRect(rand() * fs, rand() * fs, 1.5, 1.5);
  }
  const floorMap = new THREE.CanvasTexture(fc);
  floorMap.colorSpace = THREE.SRGBColorSpace;
  floorMap.wrapS = THREE.RepeatWrapping;
  floorMap.wrapT = THREE.RepeatWrapping;
  floorMap.repeat.set(16, 16);
  floorMap.anisotropy = 4;

  return {
    strataMap,
    strataBump,
    floorMap,
    dispose: () => {
      strataMap.dispose();
      strataBump.dispose();
      floorMap.dispose();
    },
  };
}

/**
 * Generates a stepped, flat-topped stratified red-rock mesa geometry anchored at bottom-center (y = 0).
 * Each mesa combines a wide sloped talus apron, 2-4 sheer angular cliff tiers, and a weathered flat cap.
 */
function buildStratifiedMesaGeometry(
  seed: number,
  baseRadius: number,
  height: number,
  sides: number,
  aspectX = 1.0,
  aspectZ = 1.0,
  tierCount = 3
): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);

  // Per-angle radial irregularity so silhouettes feel carved & asymmetric rather than geometric cylinders
  const angleOffsets: number[] = [];
  const radialScale: number[] = [];
  for (let s = 0; s < sides; s++) {
    angleOffsets.push((rand() - 0.5) * (Math.PI * 0.22 / sides));
    radialScale.push(0.76 + rand() * 0.42);
  }

  // Build stacked [yFrac, radiusFrac] profile from wide talus base to flat mesa plateau
  const profile: Array<[number, number]> = [[0, 1.18]];
  profile.push([0.16 + rand() * 0.05, 0.92 + rand() * 0.06]); // sloped talus shoulder

  let curY = 0.19;
  let curR = 0.9;
  const stepH = (0.98 - curY) / Math.max(1, tierCount);
  for (let t = 0; t < tierCount; t++) {
    const wallTop = Math.min(0.98, curY + stepH * (0.76 + rand() * 0.12));
    // Nearly vertical sheer sandstone cliff wall
    profile.push([wallTop, curR * (0.93 + rand() * 0.05)]);
    if (t < tierCount - 1) {
      // Crisp horizontal eroded ledge step
      curR *= 0.72 + rand() * 0.12;
      profile.push([Math.min(0.99, wallTop + stepH * 0.16), curR]);
      curY = wallTop + stepH * 0.16;
    } else {
      // Final flat plateau bevel
      curR *= 0.88;
      profile.push([1.0, curR]);
      curY = 1.0;
    }
  }

  const rings = profile.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];

  const colTalus = new THREE.Color(0x8e6078); // cooler violet-rust shadow tint near canyon floor
  const colCliff = new THREE.Color(0xffc7a6); // lets warm strata map shine crisply
  const colCap = new THREE.Color(0xf6cfa4); // sunlit dusty sandstone plateau
  const _c = new THREE.Color();

  // Ring vertices
  for (let r = 0; r < rings; r++) {
    const [yf, rf] = profile[r];
    const y = yf * height;
    const rad = rf * baseRadius;

    // Subtle vertex color grade from base to cap
    if (yf < 0.22) _c.copy(colTalus).lerp(colCliff, yf / 0.22);
    else if (yf > 0.94) _c.copy(colCliff).lerp(colCap, (yf - 0.94) / 0.06);
    else _c.copy(colCliff);

    for (let s = 0; s <= sides; s++) {
      const si = s % sides;
      const a = (si / sides) * Math.PI * 2 + angleOffsets[si];
      const noiseR = radialScale[si] * (0.94 + Math.sin(r * 2.1 + si * 1.7 + seed) * 0.06);
      const px = Math.cos(a) * rad * noiseR * aspectX;
      const pz = Math.sin(a) * rad * noiseR * aspectZ;
      pos.push(px, y, pz);
      uv.push((s / sides) * 2.2, (y / 120) * 1.0);
      colors.push(_c.r, _c.g, _c.b);
    }
  }

  const stride = sides + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      // Outward CCW winding
      idx.push(a, c, b);
      idx.push(b, c, d);
    }
  }

  // Flat plateau top cap
  const topCenterIdx = pos.length / 3;
  pos.push(0, height + (rand() - 0.3) * 3.5, 0);
  uv.push(0.5, 0.5);
  colors.push(colCap.r, colCap.g, colCap.b);
  const topRingStart = (rings - 1) * stride;
  for (let s = 0; s < sides; s++) {
    idx.push(topCenterIdx, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(idx);

  // Convert to non-indexed so flatShading produces crisp faceted low-poly rock cliffs!
  const flatGeom = geom.toNonIndexed();
  geom.dispose();
  flatGeom.computeVertexNormals();
  return flatGeom;
}

function buildBoulderGeometry(seed: number): THREE.BufferGeometry {
  const geom = new THREE.DodecahedronGeometry(1, 0);
  const pos = geom.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = Math.round(v.x * 100) * 73856093 ^ Math.round(v.y * 100) * 19349663 ^ Math.round(v.z * 100) * 83492791;
    const h = Math.sin(key * 0.0001 + seed) * 43758.5453;
    const frac = h - Math.floor(h);
    v.multiplyScalar(0.76 + frac * 0.42);
    v.y *= 0.68;
    // Shift so base sits nicely embedded at y = 0
    pos.setXYZ(i, v.x, v.y + 0.35, v.z);
  }
  geom.computeVertexNormals();
  return geom;
}

interface MesaPlacement {
  x: number;
  z: number;
  radius: number;
  height: number;
  sides: number;
  aspectX?: number;
  aspectZ?: number;
  tiers?: number;
  rotY: number;
  seed: number;
  tintHex?: number;
}

/**
 * Builds Pass 2 of the Space Canyon world environment:
 * - Sculpted dusty canyon floor basin with meandering dry wash receding into indigo haze
 * - Layered flat-topped red-rock mesas & stepped canyon rim walls framing the giant planet vista
 * - Slender inner-valley rock spires kept strictly clear of the track and Pass 3 helix outpost pocket
 * - Instanced desert boulders grounded across the canyon floor & mesa talus skirts
 * - Subtle drifting golden-rose canyon dust motes for atmospheric depth
 */
export function buildCanyonWorld(): CanyonWorldResult {
  const group = new THREE.Group();
  group.name = 'SpaceCanyonWorld';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const tex = createMesaTextures();

  // Sample track centerline once so NO mesa/spire/boulder ever touches or crowds the road!
  const trackFrames = sampleTrackArray(240);
  const minTrackClearance = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < trackFrames.length; i++) {
      const f = trackFrames[i];
      const d = Math.hypot(x - f.position.x, z - f.position.z) - f.width * 0.5;
      if (d < best) best = d;
    }
    return best;
  };

  // Keep central helix hollow clear for Pass 3's domed outpost tower!
  const HELIX_CENTER_X = 188;
  const HELIX_CENTER_Z = -10;
  const distFromHelixTower = (x: number, z: number): number =>
    Math.hypot(x - HELIX_CENTER_X, z - HELIX_CENTER_Z);

  // --- 1. Sweeping Canyon Floor Terrain (bounded inside ±2300m so horizon planet sits cleanly behind!) ---
  const floorSize = 4600;
  const floorSegs = 56;
  const floorGeom = new THREE.PlaneGeometry(floorSize, floorSize, floorSegs, floorSegs);
  floorGeom.rotateX(-Math.PI / 2);

  const fPos = floorGeom.getAttribute('position');
  const fCols = new Float32Array(fPos.count * 3);
  const colWash = new THREE.Color(0x523f6b); // cool dusky lavender-slate dry river wash
  const colBasin = new THREE.Color(0x884c56); // warm terracotta-mauve canyon floor
  const colFoothill = new THREE.Color(0xab5c44); // desert rust foothills
  const colOuterFog = new THREE.Color(0x3a2d62); // seamlessly dissolves into horizon fog
  const _fc = new THREE.Color();

  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const z = fPos.getZ(i);
    const y = canyonFloorHeightAt(x, z);
    fPos.setY(i, y);

    const washCenterX = 115 + Math.sin(z * 0.0032) * 145;
    const washBlend = Math.exp(-Math.pow(x - washCenterX, 2) / (155 * 155));
    const r = Math.hypot(x - 35, z - 95);
    const liftT = smoothstep(-105, -25, y);
    const farFade = smoothstep(1250, 2250, r);

    _fc.copy(colBasin).lerp(colFoothill, liftT);
    _fc.lerp(colWash, washBlend * 0.72);
    _fc.lerp(colOuterFog, farFade * 0.85);
    fCols[i * 3] = _fc.r;
    fCols[i * 3 + 1] = _fc.g;
    fCols[i * 3 + 2] = _fc.b;
  }
  floorGeom.setAttribute('color', new THREE.BufferAttribute(fCols, 3));
  floorGeom.computeVertexNormals();
  geometries.push(floorGeom);

  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.floorMap,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  materials.push(floorMat);
  const floorMesh = new THREE.Mesh(floorGeom, floorMat);
  floorMesh.name = 'CanyonFloor';
  group.add(floorMesh);

  // --- 2. Shared Red-Rock Strata PBR Materials ---
  const mesaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.strataMap,
    bumpMap: tex.strataBump,
    bumpScale: 0.72,
    vertexColors: true,
    roughness: 0.89,
    metalness: 0.04,
    flatShading: true,
  });
  const mesaWarmMat = mesaMat.clone();
  mesaWarmMat.color.setHex(0xffdfc2);
  const mesaCoolMat = mesaMat.clone();
  mesaCoolMat.color.setHex(0xcda4bd); // dusky lavender atmospheric shadow variation
  materials.push(mesaMat, mesaWarmMat, mesaCoolMat);

  // --- 3. Curated Hero & Flanking Red-Rock Mesas (Strict Sightline & Planet Framing!) ---
  const mesasGroup = new THREE.Group();
  mesasGroup.name = 'CanyonRedRockMesas';

  const heroMesas: MesaPlacement[] = [
    // Iconic Twin Sentinel Mesas framing the North canyon vista straight toward the giant glowing planet!
    { x: -500, z: -480, radius: 195, height: 315, sides: 8, aspectX: 1.25, aspectZ: 0.9, tiers: 4, rotY: 0.4, seed: 101 },
    { x: 810, z: -460, radius: 215, height: 300, sides: 8, aspectX: 1.18, aspectZ: 0.95, tiers: 4, rotY: -0.5, seed: 102 },

    // Dramatic West Canyon Wall framing the Final Hairpin climb (left flank in Overview)
    { x: -640, z: 65, radius: 178, height: 285, sides: 7, aspectX: 0.92, aspectZ: 1.32, tiers: 3, rotY: 0.25, seed: 103 },
    { x: -575, z: 430, radius: 155, height: 225, sides: 7, aspectX: 1.1, aspectZ: 0.95, tiers: 3, rotY: 1.2, seed: 104 },
    { x: -820, z: -260, radius: 235, height: 365, sides: 8, aspectX: 1.2, aspectZ: 1.0, tiers: 4, rotY: -0.8, seed: 105 },

    // Dramatic East Canyon Wall framing the descending 360° Helix & Switchbacks (right flank in Overview)
    { x: 715, z: 120, radius: 195, height: 295, sides: 8, aspectX: 0.95, aspectZ: 1.26, tiers: 4, rotY: -0.35, seed: 106 },
    { x: 635, z: 465, radius: 165, height: 220, sides: 7, aspectX: 1.15, aspectZ: 0.88, tiers: 3, rotY: 0.85, seed: 107 },
    { x: 960, z: -220, radius: 245, height: 385, sides: 8, aspectX: 1.18, aspectZ: 1.05, tiers: 4, rotY: 1.6, seed: 108 },

    // Sculpted Mid-Field Framing Buttes tucked cleanly behind South Switchbacks (staying clear of road!)
    { x: -245, z: -235, radius: 88, height: 195, sides: 7, aspectX: 1.12, aspectZ: 0.88, tiers: 3, rotY: 0.7, seed: 109 },
    { x: -32, z: -275, radius: 72, height: 168, sides: 6, aspectX: 0.96, aspectZ: 1.08, tiers: 3, rotY: -0.4, seed: 110 },
    { x: 470, z: -260, radius: 78, height: 176, sides: 6, aspectX: 1.05, aspectZ: 0.92, tiers: 3, rotY: 1.1, seed: 111 },

    // Rear/South canyon walls far behind Overview camera (seamless 360° orbit backdrop!)
    { x: -420, z: 980, radius: 240, height: 270, sides: 8, aspectX: 1.25, aspectZ: 0.9, tiers: 3, rotY: 0.3, seed: 112 },
    { x: 680, z: 990, radius: 235, height: 265, sides: 8, aspectX: 1.18, aspectZ: 0.95, tiers: 3, rotY: -0.7, seed: 113 },
    { x: 160, z: 1240, radius: 265, height: 255, sides: 8, aspectX: 1.35, aspectZ: 0.85, tiers: 3, rotY: 0.1, seed: 114 },
  ];

  // Add outer ring of layered atmospheric mesas around the entire 360° horizon
  const ringRand = createSeededRandom(31337);
  const ringCount = 26;
  for (let i = 0; i < ringCount; i++) {
    const angle = (i / ringCount) * Math.PI * 2 + (ringRand() - 0.5) * 0.14;
    const dist = 1220 + ringRand() * 640;
    const mx = 40 + Math.cos(angle) * dist;
    const mz = 95 + Math.sin(angle) * dist;

    // Leave a grand open canyon mouth toward the North-Northeast giant planet!
    const toPlanetDist = Math.abs(Math.atan2(mx - 480, -(mz + 300)));
    const isPlanetCorridor = mz < -260 && toPlanetDist < 0.44;
    const baseHeight = isPlanetCorridor ? 90 + ringRand() * 60 : 210 + ringRand() * 240;

    // Keep the immediate Overview camera line-of-sight south-east completely unobstructed
    const isOverviewCamZone = mz > 520 && mz < 1020 && mx > -80 && mx < 480;
    if (isOverviewCamZone) continue;

    heroMesas.push({
      x: mx,
      z: mz,
      radius: (isPlanetCorridor ? 130 : 175) + ringRand() * 155,
      height: baseHeight,
      sides: 6 + Math.floor(ringRand() * 3),
      aspectX: 0.85 + ringRand() * 0.55,
      aspectZ: 0.85 + ringRand() * 0.55,
      tiers: 3 + Math.floor(ringRand() * 2),
      rotY: ringRand() * Math.PI * 2,
      seed: 200 + i * 17,
      tintHex: dist > 1650 ? 0xb58db0 : undefined,
    });
  }

  // Bucket static mesa & spire geometries by material and merge into 3 draw calls total!
  const mesaBaseBucket: THREE.BufferGeometry[] = [];
  const mesaWarmBucket: THREE.BufferGeometry[] = [];
  const mesaCoolBucket: THREE.BufferGeometry[] = [];
  const bakeMat = new THREE.Matrix4();
  const bakeRotY = new THREE.Matrix4();
  const bakePos = new THREE.Matrix4();

  for (const m of heroMesas) {
    // Guarantee zero track overlap on inner/mid mesas
    const footprint = m.radius * Math.max(m.aspectX ?? 1, m.aspectZ ?? 1) * 1.05;
    if (footprint + 18 > minTrackClearance(m.x, m.z)) {
      continue;
    }
    const mg = buildStratifiedMesaGeometry(
      m.seed,
      m.radius,
      m.height,
      m.sides,
      m.aspectX ?? 1,
      m.aspectZ ?? 1,
      m.tiers ?? 3
    );
    const groundY = canyonFloorHeightAt(m.x, m.z);
    // Embed base slightly (-10m) so talus skirts always meet sloped terrain seamlessly with zero floating gap!
    bakePos.makeTranslation(m.x, groundY - 10, m.z);
    bakeRotY.makeRotationY(m.rotY);
    bakeMat.multiplyMatrices(bakePos, bakeRotY);
    mg.applyMatrix4(bakeMat);

    if (m.tintHex !== undefined) {
      mesaCoolBucket.push(mg);
    } else if (m.seed % 3 === 0) {
      mesaWarmBucket.push(mg);
    } else {
      mesaBaseBucket.push(mg);
    }
  }

  // --- 4. Slender Inner-Valley Rock Spires & Hoodoos (verified safe clearance!) ---
  const spireCandidates: Array<{ x: number; z: number; r: number; h: number; seed: number }> = [
    { x: -115, z: 34, r: 22, h: 112, seed: 501 },
    { x: -158, z: 62, r: 16, h: 86, seed: 502 },
    { x: -50, z: -32, r: 24, h: 108, seed: 503 },
    { x: 185, z: 245, r: 20, h: 68, seed: 504 },
    { x: 52, z: 465, r: 30, h: 128, seed: 505 },
    { x: 248, z: 495, r: 26, h: 104, seed: 506 },
    { x: -345, z: 425, r: 34, h: 142, seed: 507 },
    { x: 485, z: 295, r: 28, h: 118, seed: 508 },
    { x: 465, z: -42, r: 25, h: 124, seed: 509 },
  ];

  for (const sp of spireCandidates) {
    if (sp.r * 1.25 + 16 > minTrackClearance(sp.x, sp.z)) continue;
    if (distFromHelixTower(sp.x, sp.z) < 75) continue;
    const sg = buildStratifiedMesaGeometry(sp.seed, sp.r, sp.h, 6, 0.92, 1.08, 3);
    bakePos.makeTranslation(sp.x, canyonFloorHeightAt(sp.x, sp.z) - 6, sp.z);
    bakeRotY.makeRotationY(sp.seed * 0.7);
    bakeMat.multiplyMatrices(bakePos, bakeRotY);
    sg.applyMatrix4(bakeMat);

    if (sp.seed % 2 === 0) mesaWarmBucket.push(sg);
    else mesaBaseBucket.push(sg);
  }

  const mergeBucket = (bucket: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (bucket.length === 0) return;
    const merged = mergeGeometries(bucket, false);
    for (const src of bucket) src.dispose();
    if (!merged) return;
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesasGroup.add(mesh);
  };

  mergeBucket(mesaBaseBucket, mesaMat, 'CanyonMesasBase');
  mergeBucket(mesaWarmBucket, mesaWarmMat, 'CanyonMesasWarm');
  mergeBucket(mesaCoolBucket, mesaCoolMat, 'CanyonMesasCool');
  group.add(mesasGroup);

  // --- 5. Instanced Red-Rock Talus Boulders Scattered Along Canyon Floor ---
  const boulderGeom = buildBoulderGeometry(6161);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  geometries.push(boulderGeom);
  materials.push(boulderMat);

  const bRand = createSeededRandom(4409);
  const maxBoulders = 180;
  const boulderInst = new THREE.InstancedMesh(boulderGeom, boulderMat, maxBoulders);
  boulderInst.name = 'CanyonFloorBoulders';

  const bPalette = [
    new THREE.Color(0x9e4c3a),
    new THREE.Color(0x7c3a44),
    new THREE.Color(0xb86644),
    new THREE.Color(0x63364e),
    new THREE.Color(0xca7f52),
  ];
  const _mat = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _euler = new THREE.Euler();
  const _scale = new THREE.Vector3();
  const _bCol = new THREE.Color();

  let bIdx = 0;
  let tries = 0;
  while (bIdx < maxBoulders && tries < 600) {
    tries++;
    const angle = bRand() * Math.PI * 2;
    const dist = 120 + Math.pow(bRand(), 0.78) * 1450;
    const bx = 35 + Math.cos(angle) * dist;
    const bz = 95 + Math.sin(angle) * dist;
    if (distFromHelixTower(bx, bz) < 55) continue;

    const s = 4.5 + Math.pow(bRand(), 2.0) * 18.0;
    const gy = canyonFloorHeightAt(bx, bz);
    _pos.set(bx, gy - s * 0.14, bz);
    _euler.set((bRand() - 0.5) * 0.35, bRand() * Math.PI * 2, (bRand() - 0.5) * 0.35);
    _quat.setFromEuler(_euler);
    _scale.set(s * (0.85 + bRand() * 0.5), s * (0.65 + bRand() * 0.55), s * (0.85 + bRand() * 0.5));
    _mat.compose(_pos, _quat, _scale);
    boulderInst.setMatrixAt(bIdx, _mat);

    _bCol.copy(bPalette[Math.floor(bRand() * bPalette.length)]).multiplyScalar(0.84 + bRand() * 0.32);
    boulderInst.setColorAt(bIdx, _bCol);
    bIdx++;
  }
  boulderInst.count = bIdx;
  boulderInst.instanceMatrix.needsUpdate = true;
  if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
  boulderInst.computeBoundingSphere();
  group.add(boulderInst);

  // --- 6. Distant Sci-Fi Mesa Relay Beacons & Orbiting Canyon Skiffs ---
  const landmarksGroup = new THREE.Group();
  landmarksGroup.name = 'CanyonSciFiLandmarks';

  const silverArmorMat = new THREE.MeshStandardMaterial({
    color: 0xcbd9ed,
    roughness: 0.28,
    metalness: 0.72,
  });
  const slateSteelMat = new THREE.MeshStandardMaterial({
    color: 0x33476b,
    roughness: 0.46,
    metalness: 0.68,
  });
  const darkBaseMat = new THREE.MeshStandardMaterial({
    color: 0x1e2940,
    roughness: 0.78,
    metalness: 0.24,
  });
  const cyanGlowMat = new THREE.MeshLambertMaterial({
    color: 0x7dd3fc,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.96,
  });
  const amberGlowMat = new THREE.MeshLambertMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.92,
  });
  materials.push(silverArmorMat, slateSteelMat, darkBaseMat, cyanGlowMat, amberGlowMat);

  // Distant Mesa Relay Beacon Towers perched cleanly on flanking hero mesas
  const beaconTargets = [
    { x: -500, z: -480, topH: 315 },
    { x: 810, z: -460, topH: 300 },
    { x: -640, z: 65, topH: 285 },
  ];
  const relayPoleGeom = new THREE.CylinderGeometry(1.1, 2.8, 56, 6);
  const relayBaseGeom = new THREE.BoxGeometry(16, 12, 16);
  const relayOrbGeom = new THREE.SphereGeometry(3.2, 10, 8);
  geometries.push(relayPoleGeom, relayBaseGeom, relayOrbGeom);

  for (let i = 0; i < beaconTargets.length; i++) {
    const bt = beaconTargets[i];
    const mesaTopY = canyonFloorHeightAt(bt.x, bt.z) - 10 + bt.topH;
    const beacon = new THREE.Group();
    beacon.position.set(bt.x, mesaTopY - 2, bt.z);
    beacon.add(new THREE.Mesh(relayBaseGeom, darkBaseMat));
    const pole = new THREE.Mesh(relayPoleGeom, slateSteelMat);
    pole.position.y = 32;
    beacon.add(pole);
    const orb = new THREE.Mesh(relayOrbGeom, i === 1 ? amberGlowMat : cyanGlowMat);
    orb.position.y = 61;
    beacon.add(orb);
    landmarksGroup.add(beacon);
  }

  // 6d. Two Distant Orbiting Canyon Relay Skiffs adding live sci-fi scale to the skyline
  interface OrbitSkiff {
    group: THREE.Group;
    angle: number;
    speed: number;
    radiusX: number;
    radiusZ: number;
    baseY: number;
    centerX: number;
    centerZ: number;
  }
  const skiffs: OrbitSkiff[] = [];
  const hullGeom = new THREE.ConeGeometry(2.6, 11.5, 4);
  hullGeom.rotateX(Math.PI / 2);
  const wingGeom = new THREE.BoxGeometry(14, 0.7, 3.2);
  const engineGlowGeom = new THREE.SphereGeometry(1.4, 8, 6);
  geometries.push(hullGeom, wingGeom, engineGlowGeom);

  const skiffSpecs = [
    { angle: 0.4, speed: 0.14, rx: 320, rz: 240, y: 158, cx: 185, cz: -20 },
    { angle: 3.4, speed: -0.11, rx: 410, rz: 280, y: 186, cx: 130, cz: -95 },
  ];
  for (const ss of skiffSpecs) {
    const sg = new THREE.Group();
    sg.add(new THREE.Mesh(hullGeom, silverArmorMat));
    const wing = new THREE.Mesh(wingGeom, slateSteelMat);
    wing.position.set(0, 0, -1.8);
    sg.add(wing);
    const eng = new THREE.Mesh(engineGlowGeom, cyanGlowMat);
    eng.position.set(0, 0, -5.8);
    sg.add(eng);
    landmarksGroup.add(sg);
    skiffs.push({
      group: sg,
      angle: ss.angle,
      speed: ss.speed,
      radiusX: ss.rx,
      radiusZ: ss.rz,
      baseY: ss.y,
      centerX: ss.cx,
      centerZ: ss.cz,
    });
  }

  group.add(landmarksGroup);

  // --- 7. Subtle Floating Canyon Dust Motes in the Warm-Lit Basin ---
  const moteCount = 260;
  const mPos = new Float32Array(moteCount * 3);
  const mCol = new Float32Array(moteCount * 3);
  const mRand = createSeededRandom(2026);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = (mRand() - 0.5) * 1150 + 40;
    mPos[i * 3 + 1] = -95 + mRand() * 210;
    mPos[i * 3 + 2] = (mRand() - 0.5) * 1050 + 95;

    const warm = mRand() < 0.65;
    mCol[i * 3] = warm ? 1.0 : 0.72;
    mCol[i * 3 + 1] = warm ? 0.78 : 0.68;
    mCol[i * 3 + 2] = warm ? 0.62 : 1.0;
  }
  const moteGeom = new THREE.BufferGeometry();
  moteGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
  geometries.push(moteGeom);

  const moteMat = new THREE.PointsMaterial({
    size: 4.5,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(moteMat);
  const dustMotes = new THREE.Points(moteGeom, moteMat);
  dustMotes.name = 'CanyonDustMotes';
  group.add(dustMotes);

  return {
    group,
    update: (time: number) => {
      dustMotes.rotation.y = time * 0.008;
      dustMotes.position.y = Math.sin(time * 0.35) * 6;
      cyanGlowMat.emissiveIntensity = 0.85 + 0.18 * Math.sin(time * 2.8);
      amberGlowMat.emissiveIntensity = 0.82 + 0.16 * Math.sin(time * 2.3 + 0.9);
      for (let i = 0; i < skiffs.length; i++) {
        const s = skiffs[i];
        const a = s.angle + time * s.speed;
        const x = s.centerX + Math.cos(a) * s.radiusX;
        const z = s.centerZ + Math.sin(a) * s.radiusZ;
        const nx = s.centerX + Math.cos(a + Math.sign(s.speed) * 0.05) * s.radiusX;
        const nz = s.centerZ + Math.sin(a + Math.sign(s.speed) * 0.05) * s.radiusZ;
        s.group.position.set(x, s.baseY + Math.sin(time * 0.65 + i * 2.1) * 8, z);
        s.group.lookAt(nx, s.baseY + Math.sin((time + 0.1) * 0.65 + i * 2.1) * 8, nz);
      }
    },
    dispose: () => {
      tex.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
