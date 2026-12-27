import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { sampleTrackArray } from './trackMath';
import {
  createCedarWoodPBR,
  createFarPineSilhouetteTexture,
  createPierConcretePBR,
  createPineBarkPBR,
  createPineBoughCardPBR,
  createRiverRippleNormalMap,
  createShingleRoofPBR,
  createStratifiedGranitePBR,
  createTerrainDetailPBR,
  type PBRMapSet,
} from './granitePbrMaps';

export interface GraniteWorldResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const VALLEY_BASE_Y = -126;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic alpine valley elevation before track-clearance clamping.
 * Keeps the Yosemite-style valley deep under the pass, carves a winding river meadow,
 * lowers the northern sightline toward Half Dome, and lifts outer granite mountain rims.
 */
function baseAlpineHeightAt(x: number, z: number): number {
  const r = Math.hypot(x - 10, z - 20);

  const undul =
    Math.sin(x * 0.0044 + z * 0.0031) * 14.0 +
    Math.cos(x * 0.0086 - z * 0.0072) * 7.5 +
    Math.sin((x - z) * 0.0022) * 16.0;

  // Meandering sunlit alpine river channel sweeping roughly south-to-north toward Half Dome
  const riverX = -155 + Math.sin(z * 0.0029 + 0.4) * 185;
  const riverDist = Math.abs(x - riverX);
  const riverDip = -16 * Math.exp(-(riverDist * riverDist) / (115 * 115));

  // Outer Sierra mountain walls rising gradually into golden mist beyond the road loop
  const rimBlend = smoothstep(520, 1480, r);
  const crag =
    Math.abs(Math.sin(x * 0.0062 + 1.1) * Math.cos(z * 0.0056 - 0.7)) * 130 +
    Math.max(0, Math.sin(x * 0.0033 - z * 0.0027)) * 85;
  const rimLift = rimBlend * rimBlend * (215 + crag);

  // Open northern glacial valley corridor straight ahead of Vista Straight (-Z) for Half Dome framing
  const northCorr =
    smoothstep(-220, -1100, z) * Math.exp(-Math.pow(x + 265, 2) / (580 * 580));
  const northCut = -northCorr * 165;

  // Lower south-west corridor behind Overview camera so terrain never blocks establishing view
  const southCorr =
    smoothstep(420, 980, z) * Math.exp(-Math.pow(x + 260, 2) / (680 * 680));
  const southCut = -southCorr * 120;

  return VALLEY_BASE_Y + undul * (0.55 + 0.45 * rimBlend) + riverDip + rimLift + northCut + southCut;
}

function buildPineTrunkGeometry(): THREE.BufferGeometry {
  const height = 15.2;
  const trunk = new THREE.CylinderGeometry(0.14, 0.54, height, 6, 4);
  trunk.translate(0, height * 0.5, 0);
  const pos = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hFrac = Math.max(0, Math.min(1, y / height));
    // Subtle natural root flare near ground and slight alpine trunk curve
    const flare = hFrac < 0.2 ? 1 + Math.pow(1 - hFrac / 0.2, 2) * 0.34 : 1;
    const swayX = Math.sin(hFrac * Math.PI) * 0.14;
    const swayZ = Math.cos(hFrac * Math.PI * 1.2) * 0.08 - 0.08;
    pos.setXYZ(i, x * flare + swayX, y, z * flare + swayZ);
  }
  trunk.computeVertexNormals();
  return trunk;
}

/**
 * Builds a single-mesh conifer canopy from 25 curved, drooping radial 2D branch cards
 * plus 2 crossed vertical spire cards at the crown, with bent outward normals for soft
 * volumetric sunlight wrapping and vertex-color ambient occlusion.
 */
function buildPineCanopyCardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = createSeededRandom(5107);

  const makeCurvedCard = (
    width: number,
    length: number,
    vFold: number,
    archDrop: number,
    aoInner: number,
    aoOuter: number
  ): THREE.BufferGeometry => {
    const uSegs = 2;
    const vSegs = 1;
    const verts: number[] = [];
    const uvs: number[] = [];
    const cols: number[] = [];
    const indices: number[] = [];

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const x = (u - 0.5) * width;
        const z = v * length;
        // Center-ridge tent fold prevents edge-on cards from disappearing
        const ridge = (1 - Math.abs(u - 0.5) * 2) * vFold;
        const y = ridge - v * v * archDrop;
        verts.push(x, y, z);
        uvs.push(u, v);
        const shade = aoInner + (aoOuter - aoInner) * v;
        cols.push(shade, shade, shade);
      }
    }

    const stride = uSegs + 1;
    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(indices);
    return g;
  };

  // Layered drooping bough whorls matching original pine silhouette height & clearance
  const tiers = [
    { y: 3.1, count: 4, w: 4.5, l: 4.4, pitch: 0.44, arch: 0.68, vFold: 0.48, yawOff: 0.15 },
    { y: 4.8, count: 4, w: 4.1, l: 3.95, pitch: 0.39, arch: 0.58, vFold: 0.44, yawOff: 0.92 },
    { y: 6.45, count: 4, w: 3.65, l: 3.5, pitch: 0.34, arch: 0.48, vFold: 0.38, yawOff: 0.48 },
    { y: 8.05, count: 4, w: 3.2, l: 3.05, pitch: 0.28, arch: 0.4, vFold: 0.34, yawOff: 1.24 },
    { y: 9.65, count: 3, w: 2.8, l: 2.65, pitch: 0.22, arch: 0.32, vFold: 0.3, yawOff: 0.28 },
    { y: 11.2, count: 3, w: 2.35, l: 2.25, pitch: 0.14, arch: 0.24, vFold: 0.24, yawOff: 1.38 },
    { y: 12.6, count: 3, w: 1.85, l: 1.72, pitch: 0.05, arch: 0.16, vFold: 0.18, yawOff: 0.72 },
  ];

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _t = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);

  for (const tier of tiers) {
    const hFrac = tier.y / 14.0;
    const aoInner = 0.64 + hFrac * 0.18;
    const aoOuter = 0.88 + hFrac * 0.12;
    for (let i = 0; i < tier.count; i++) {
      const yaw = tier.yawOff + (i / tier.count) * Math.PI * 2 + (rand() - 0.5) * 0.28;
      const pitch = tier.pitch + (rand() - 0.5) * 0.09;
      const roll = (rand() - 0.5) * 0.16;
      const card = makeCurvedCard(
        tier.w * (0.94 + rand() * 0.16),
        tier.l * (0.94 + rand() * 0.16),
        tier.vFold,
        tier.arch,
        aoInner,
        aoOuter
      );
      _e.set(pitch, yaw, roll, 'YXZ');
      _q.setFromEuler(_e);
      // Slight inward embed so branch stems meet the bark trunk cleanly
      _t.set(Math.sin(yaw) * -0.1, tier.y + (rand() - 0.5) * 0.35, Math.cos(yaw) * -0.1);
      _m.compose(_t, _q, _s);
      card.applyMatrix4(_m);
      parts.push(card);
    }
  }

  // Two crossed vertical crown spire cards so top-down overview & closeups have a crisp leader tip
  for (let i = 0; i < 2; i++) {
    const spireCard = makeCurvedCard(2.45, 4.1, 0.22, 0.0, 0.82, 1.0);
    _e.set(-Math.PI * 0.5, i * Math.PI * 0.5 + 0.35, 0, 'YXZ');
    _q.setFromEuler(_e);
    _t.set(0, 12.2, 0);
    _m.compose(_t, _q, _s);
    spireCard.applyMatrix4(_m);
    parts.push(spireCard);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge pine canopy card geometry');
  }

  // Bent outward/upward foliage normals for smooth volumetric lighting across flat cards
  const pos = merged.attributes.position as THREE.BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = px * 0.85;
    const ny = Math.max(0.2, py - 2.4) * 0.38 + 1.15;
    const nz = pz * 0.85;
    const len = Math.hypot(nx, ny, nz) || 1;
    normals[i * 3] = nx / len;
    normals[i * 3 + 1] = ny / len;
    normals[i * 3 + 2] = nz / len;
  }
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return merged;
}

/**
 * Ultra-lightweight 4-triangle crossed-plane conifer impostor for distant valley slopes.
 */
function buildFarPineCrossGeometry(): THREE.BufferGeometry {
  const halfW = 5.1;
  const height = 16.0;
  const verts: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < 2; i++) {
    const base = i * 4;
    const cos = i === 0 ? 1 : 0;
    const sin = i === 0 ? 0 : 1;
    // Bottom-left, bottom-right, top-left, top-right
    verts.push(
      -halfW * cos, 0, -halfW * sin,
      halfW * cos, 0, halfW * sin,
      -halfW * cos, height, -halfW * sin,
      halfW * cos, height, halfW * sin
    );
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    for (let k = 0; k < 4; k++) {
      const vx = verts[(base + k) * 3];
      const vz = verts[(base + k) * 3 + 2];
      const nx = vx * 0.45;
      const ny = 3.8;
      const nz = vz * 0.45;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  return g;
}

export function buildGraniteWorld(
  maxAnisotropy = 4,
  sharedRockPbr?: PBRMapSet,
  isMobile = false
): GraniteWorldResult {
  const group = new THREE.Group();
  group.name = 'GranitePassWorld';
  const disposables: Array<{ dispose: () => void }> = [];

  const terrainPbr = createTerrainDetailPBR(maxAnisotropy);
  const ownsRockPbr = !sharedRockPbr;
  const boulderPbr = sharedRockPbr ?? createStratifiedGranitePBR(maxAnisotropy, 2, 2, 4427);
  const pierPbr = createPierConcretePBR(maxAnisotropy);
  const riverNormal = createRiverRippleNormalMap(maxAnisotropy);
  const cedarPbr = createCedarWoodPBR(maxAnisotropy);
  const shinglePbr = createShingleRoofPBR(maxAnisotropy);
  const pineBarkPbr = createPineBarkPBR(maxAnisotropy);
  const pineBoughPbr = createPineBoughCardPBR(maxAnisotropy);
  const farPineTex = createFarPineSilhouetteTexture(maxAnisotropy);
  disposables.push(terrainPbr, pierPbr, cedarPbr, shinglePbr, pineBarkPbr, pineBoughPbr);
  if (ownsRockPbr) disposables.push(boulderPbr);
  if (riverNormal) disposables.push(riverNormal);
  if (farPineTex) disposables.push(farPineTex);

  const trackFrames = sampleTrackArray(240);
  const rand = createSeededRandom(4409);

  // Fast closest-point helper against sampled Granite Pass spine
  const closestRoadInfo = (x: number, z: number) => {
    let minDistSq = Infinity;
    let roadY = VALLEY_BASE_Y + 120;
    let roadHalfW = 12;
    let bestIdx = 0;
    for (let i = 0; i < trackFrames.length; i++) {
      const f = trackFrames[i];
      const dx = x - f.position.x;
      const dz = z - f.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        roadY = f.position.y;
        roadHalfW = f.width * 0.5;
        bestIdx = i;
      }
    }
    return { dist: Math.sqrt(minDistSq), roadY, roadHalfW, idx: bestIdx };
  };

  // Safe sculpted height: stays cleanly below banked road decks while smoothly cradling the highway into the valley
  const terrainHeightAt = (x: number, z: number): number => {
    const raw = baseAlpineHeightAt(x, z);
    const info = closestRoadInfo(x, z);
    const f = trackFrames[info.idx];
    const inSplit = f.t >= 0.415 && f.t <= 0.585;
    // Account for banking drop across half-width + box girder thickness (4.6m) + lower split tunnel drop (3.2m) + safety margin
    const bankDrop = Math.abs(f.binormal.y) * info.roadHalfW * 1.12;
    const underDrop = bankDrop + (inSplit ? 12.0 : 8.6);
    const shelfY = info.roadY - underDrop;
    const innerR = info.roadHalfW + 12;
    const outerR = 185;
    if (info.dist <= innerR) {
      // Directly under/adjacent to asphalt: always safely below deck fascia (and never rising above shelfY)
      return shelfY;
    }
    if (info.dist < outerR) {
      // Smooth C1 blend from the highway embankment down into the surrounding alpine valley floor (no cliff step!)
      const slopeT = smoothstep(innerR, outerR, info.dist);
      const embankmentY = shelfY - slopeT * 30;
      const blended = embankmentY * (1 - slopeT) + raw * slopeT;
      // Keep the northern Vista Straight valley sightline from rising above the road shelf
      return Math.max(raw, Math.min(blended, shelfY - slopeT * 6));
    }
    return raw;
  };

  // --- 1. Sculpted Flat-Shaded Alpine Valley & Surrounding Mountain Rim ---
  const size = 2900;
  const segs = 108;
  const tGeom = new THREE.PlaneGeometry(size, size, segs, segs);
  tGeom.rotateX(-Math.PI * 0.5);
  const pos = tGeom.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const colRiverbed = new THREE.Color(0x526470);
  const colValleyPine = new THREE.Color(0x4b5f47);
  const colGraniteLow = new THREE.Color(0x7c766d);
  const colGraniteWarm = new THREE.Color(0xb6a48e);
  const colGranitePeak = new THREE.Color(0xd2c4b0);
  const tmpC = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeightAt(x, z);
    pos.setY(i, y);

    if (y < -130) {
      tmpC.copy(colRiverbed);
    } else if (y < -95) {
      tmpC.copy(colRiverbed).lerp(colValleyPine, smoothstep(-130, -95, y));
    } else if (y < -18) {
      tmpC.copy(colValleyPine).lerp(colGraniteLow, smoothstep(-95, -18, y));
    } else if (y < 95) {
      tmpC.copy(colGraniteLow).lerp(colGraniteWarm, smoothstep(-18, 95, y));
    } else {
      tmpC.copy(colGraniteWarm).lerp(colGranitePeak, smoothstep(95, 220, y));
    }
    // Subtle organic facet tint jitter
    const jitter = (rand() - 0.5) * 0.04;
    tmpC.offsetHSL(0, 0, jitter);
    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }

  tGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeom.computeVertexNormals();

  const tMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: terrainPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: terrainPbr.roughnessMap,
    roughness: 0.95,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(tGeom, tMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(tGeom, tMat);

  // Exact O(1) barycentric height lookup against the rendered PlaneGeometry triangles
  // so placed pines, boulders, and piers never float above or sink through coarse facets.
  const halfSize = size * 0.5;
  const cellSize = size / segs;
  const rowStride = segs + 1;
  const sampleMeshY = (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(segs - 1e-4, (x + halfSize) / cellSize));
    const gz = Math.max(0, Math.min(segs - 1e-4, (z + halfSize) / cellSize));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const iA = iz * rowStride + ix;
    const iB = iA + 1;
    const iC = iA + rowStride;
    const iD = iC + 1;
    const yA = pos.getY(iA);
    const yB = pos.getY(iB);
    const yC = pos.getY(iC);
    const yD = pos.getY(iD);
    // PlaneGeometry splits each quad along diagonal (B -> C): (fx + fz <= 1) uses (A, B, C)
    if (fx + fz <= 1) {
      return yA + fx * (yB - yA) + fz * (yC - yA);
    }
    return yD + (1 - fx) * (yC - yD) + (1 - fz) * (yB - yD);
  };

  // --- 2. Sunlit Alpine River Ribbon Reflecting Golden-Hour Sky ---
  const riverPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 26; i++) {
    const z = -1400 + (i / 26) * 2800;
    const x = -155 + Math.sin(z * 0.0029 + 0.4) * 185;
    riverPts.push(new THREE.Vector3(x, -133.5, z));
  }
  const riverCurve = new THREE.CatmullRomCurve3(riverPts);
  const rVerts: number[] = [];
  const rUvs: number[] = [];
  const rIdx: number[] = [];
  const rSegs = 60;
  const rHalfW = 48;
  for (let i = 0; i <= rSegs; i++) {
    const u = i / rSegs;
    const p = riverCurve.getPoint(u);
    const tg = riverCurve.getTangent(u);
    const rx = -tg.z;
    const rz = tg.x;
    const rl = Math.hypot(rx, rz) || 1;
    const nx = (rx / rl) * rHalfW;
    const nz = (rz / rl) * rHalfW;
    rVerts.push(p.x - nx, p.y, p.z - nz, p.x + nx, p.y, p.z + nz);
    rUvs.push(0, u * 16, 1, u * 16);
    if (i < rSegs) {
      const a = i * 2;
      rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const rGeom = new THREE.BufferGeometry();
  rGeom.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
  rGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
  rGeom.setIndex(rIdx);
  rGeom.computeVertexNormals();
  const riverUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.32, 0.24, -0.92).normalize() },
    uDeepColor: { value: new THREE.Color(0x1f4354) },
    uShallowColor: { value: new THREE.Color(0x4b747a) },
    uSkyZenith: { value: new THREE.Color(0x4c73a8) },
    uSkyHorizon: { value: new THREE.Color(0xe8caa4) },
    uSunColor: { value: new THREE.Color(0xffdfa6) },
    uFoamColor: { value: new THREE.Color(0xf2ebe0) },
    uFogColor: { value: new THREE.Color(0xe8caa4) },
    uFogDensity: { value: 0.00027 },
    uHasNormalMap: { value: riverNormal ? 1.0 : 0.0 },
    uNormalMap: { value: riverNormal },
  };
  const rMat = new THREE.ShaderMaterial({
    uniforms: riverUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uFoamColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uHasNormalMap;
      uniform sampler2D uNormalMap;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // Dual-layer scrolling ripples so water motion feels organic without visible tiling
        vec2 uv1 = vUv * vec2(1.6, 2.2) + vec2(uTime * 0.025, -uTime * 0.14);
        vec2 uv2 = vUv * vec2(2.7, 3.4) + vec2(-uTime * 0.032, -uTime * 0.09);

        vec3 n1 = vec3(0.0, 1.0, 0.0);
        if (uHasNormalMap > 0.5) {
          vec3 m1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
          vec3 m2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
          vec2 perturb = (m1.xy + m2.xy) * 0.19;
          n1 = normalize(vec3(perturb.x, 1.0, perturb.y));
        } else {
          float w = (noise2(uv1 * 8.0) - 0.5) * 0.18 + (noise2(uv2 * 11.0) - 0.5) * 0.12;
          n1 = normalize(vec3(w, 1.0, w * 0.8));
        }

        vec3 viewVec = cameraPosition - vWorldPos;
        float viewDist = length(viewVec);
        vec3 V = viewVec / max(viewDist, 0.001);
        vec3 N = n1;

        // Bank proximity (0 at shore edge, 1 at deep river center)
        float bankDist = min(vUv.x, 1.0 - vUv.x) * 2.0;
        float depthT = smoothstep(0.0, 0.55, bankDist);
        vec3 waterBase = mix(uShallowColor, uDeepColor, depthT);

        // Schlick Fresnel sky reflection blending slate zenith into warm golden horizon
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.06 + 0.94 * pow(1.0 - ndotv, 3.8);
        vec3 R = reflect(-V, N);
        float rElev = clamp(R.y, 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.58, rElev));
        vec3 col = mix(waterBase, skyRefl, clamp(fresnel * 0.88, 0.0, 0.92));

        // Golden-hour solar shimmer & tight specular sparkle across ripples
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float ndoth = max(dot(N, H), 0.0);
        float broadGlint = pow(ndoth, 28.0) * 0.42;
        float tightGlint = pow(ndoth, 220.0) * 2.1;
        col += uSunColor * (broadGlint + tightGlint);

        // Subtle wispy white foam lines hugging both riverbanks
        float foamNoise = noise2(vec2(vUv.x * 14.0, vUv.y * 5.0 - uTime * 0.55)) * 0.65
                        + noise2(vec2(vUv.x * 26.0, vUv.y * 10.0 - uTime * 0.85)) * 0.35;
        float shoreMask = 1.0 - smoothstep(0.02, 0.24, bankDist);
        float foam = smoothstep(0.42, 0.72, foamNoise * 0.85 + shoreMask * 0.72) * shoreMask;
        // Faint drifting current streaks in mid-channel
        float streak = smoothstep(0.76, 0.92, noise2(vec2(vUv.x * 20.0, vUv.y * 2.4 - uTime * 0.42))) * 0.14 * depthT;
        col = mix(col, uFoamColor, clamp(foam * 0.78 + streak, 0.0, 0.85));

        // Soft FogExp2 matched exactly to the arena atmosphere
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const riverMesh = new THREE.Mesh(rGeom, rMat);
  group.add(riverMesh);
  disposables.push(rGeom, rMat);

  // --- 3. Solid Granite Viaduct Piers Anchoring the Road Down into the Valley ---
  const pierGeom = new THREE.CylinderGeometry(2.35, 3.85, 1, 8);
  const pierCapGeom = new THREE.BoxGeometry(14.0, 2.35, 4.8);
  const pierFootGeom = new THREE.CylinderGeometry(4.9, 6.6, 10.5, 8);
  const pierMat = new THREE.MeshStandardMaterial({
    color: 0xd0c8bc,
    map: pierPbr.map,
    normalMap: pierPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.92,
    metalness: 0.03,
  });
  const pierMatrices: THREE.Matrix4[] = [];
  const pierCapMatrices: THREE.Matrix4[] = [];
  const pierFootMatrices: THREE.Matrix4[] = [];
  const _m4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scl = new THREE.Vector3();
  const _upAxis = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < trackFrames.length; i += 6) {
    const f = trackFrames[i];
    // Anchor under the solid box girder deck (offset slightly below lower tunnel lane when inside split)
    const inSplit = f.t >= 0.415 && f.t <= 0.585;
    const deckUnderY = f.position.y - (inSplit ? 7.6 : 4.4);
    const terrainY = sampleMeshY(f.position.x, f.position.z);
    const groundY = terrainY - 8;
    const height = deckUnderY - groundY;
    if (height < 4) continue;

    const roadYaw = Math.atan2(f.tangent.x, f.tangent.z);
    _quat.setFromAxisAngle(_upAxis, roadYaw);

    _pos.set(f.position.x, groundY + height * 0.5, f.position.z);
    _scl.set(inSplit ? 1.45 : 1.05, height, inSplit ? 1.35 : 1.05);
    _m4.compose(_pos, _quat, _scl);
    pierMatrices.push(_m4.clone());

    // Engineered flared crosshead cap carrying the highway box girder
    _pos.set(f.position.x, deckUnderY - 0.7, f.position.z);
    _scl.set(inSplit ? 1.42 : 1.08, 1.0, inSplit ? 1.25 : 1.0);
    _m4.compose(_pos, _quat, _scl);
    pierCapMatrices.push(_m4.clone());

    // Stepped concrete foundation footing seated into the valley slope
    _pos.set(f.position.x, terrainY - 2.2, f.position.z);
    _scl.set(inSplit ? 1.38 : 1.05, 1.0, inSplit ? 1.38 : 1.05);
    _m4.compose(_pos, _quat, _scl);
    pierFootMatrices.push(_m4.clone());
  }

  const pierInst = new THREE.InstancedMesh(pierGeom, pierMat, pierMatrices.length);
  const pierCapInst = new THREE.InstancedMesh(pierCapGeom, pierMat, pierCapMatrices.length);
  const pierFootInst = new THREE.InstancedMesh(pierFootGeom, pierMat, pierFootMatrices.length);
  pierMatrices.forEach((m, idx) => pierInst.setMatrixAt(idx, m));
  pierCapMatrices.forEach((m, idx) => pierCapInst.setMatrixAt(idx, m));
  pierFootMatrices.forEach((m, idx) => pierFootInst.setMatrixAt(idx, m));
  pierInst.instanceMatrix.needsUpdate = true;
  pierCapInst.instanceMatrix.needsUpdate = true;
  pierFootInst.instanceMatrix.needsUpdate = true;
  pierInst.computeBoundingSphere();
  pierCapInst.computeBoundingSphere();
  pierFootInst.computeBoundingSphere();
  pierInst.castShadow = false;
  pierInst.receiveShadow = true;
  pierCapInst.castShadow = false;
  pierCapInst.receiveShadow = true;
  pierFootInst.castShadow = false;
  pierFootInst.receiveShadow = true;
  group.add(pierInst, pierCapInst, pierFootInst);
  disposables.push(pierGeom, pierCapGeom, pierFootGeom, pierMat);

  // --- 4. Instanced Pine Groves (Near: 3D bark trunks + V-fold branch cards; Far: 4-tri crossed impostors) ---
  const pineTrunkGeom = buildPineTrunkGeometry();
  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(pineBarkPbr.map ? { map: pineBarkPbr.map } : {}),
    ...(pineBarkPbr.normalMap ? { normalMap: pineBarkPbr.normalMap, normalScale: new THREE.Vector2(1.15, 1.15) } : {}),
    roughness: 0.94,
    metalness: 0.0,
  });

  const pineCanopyGeom = buildPineCanopyCardGeometry();
  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(pineBoughPbr.map ? { map: pineBoughPbr.map } : {}),
    ...(pineBoughPbr.normalMap ? { normalMap: pineBoughPbr.normalMap, normalScale: new THREE.Vector2(1.0, 1.0) } : {}),
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
  });

  const farPineGeom = buildFarPineCrossGeometry();
  const farPineMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    ...(farPineTex ? { map: farPineTex } : {}),
    alphaTest: 0.34,
    side: THREE.DoubleSide,
  });

  const maxPines = isMobile ? 240 : 420;
  const nearPineMatrices: THREE.Matrix4[] = [];
  const nearPineColors: THREE.Color[] = [];
  const farPineMatrices: THREE.Matrix4[] = [];
  const farPineColors: THREE.Color[] = [];
  const _up = new THREE.Vector3(0, 1, 0);

  // Helper to place a distant valley pine only if clear of roadbed AND Half Dome sightline cone
  const tryAddFarPine = (px: number, pz: number, pyOverride: number | null, scaleMin: number, scaleMax: number) => {
    if (nearPineMatrices.length + farPineMatrices.length >= maxPines) return;
    if (pz < 40 && pz > -1050 && Math.abs(px + 268) < 28) return;

    const sc = scaleMin + rand() * (scaleMax - scaleMin);
    const sx = sc * (0.9 + rand() * 0.22);
    const sy = sc * (0.95 + rand() * 0.35);
    const sz = sc * (0.9 + rand() * 0.22);
    const maxCanopyR = Math.max(sx, sz) * 4.25;
    const info = closestRoadInfo(px, pz);
    if (info.dist < info.roadHalfW + Math.max(9.5, maxCanopyR + 0.8)) return;

    const py = pyOverride !== null ? pyOverride : sampleMeshY(px, pz) - 1.8;
    _pos.set(px, py, pz);
    _quat.setFromAxisAngle(_up, rand() * Math.PI * 2);
    _scl.set(sx, sy, sz);
    _m4.compose(_pos, _quat, _scl);

    const tint = new THREE.Color(1, 1, 1);
    tint.offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
    farPineMatrices.push(_m4.clone());
    farPineColors.push(tint);
  };

  // 4a. Roadside framing evergreens (detailed 3D bark + V-fold branch cards)
  const nearPineStep = isMobile ? 4 : 2;
  for (let i = 0; i < trackFrames.length; i += nearPineStep) {
    const f = trackFrames[i];
    if (f.t >= 0.415 && f.t <= 0.585) continue;
    const side = i % 4 === 0 ? -1 : 1;
    const sc = 1.25 + rand() * 1.15;
    const sx = sc * (0.9 + rand() * 0.22);
    const sy = sc * (1.05 + rand() * 0.4);
    const sz = sc * (0.9 + rand() * 0.22);
    const maxCanopyR = Math.max(sx, sz) * 4.25;
    const offset = f.width * 0.5 + Math.max(10.0, maxCanopyR + 1.2) + rand() * 12.0;
    const px = f.position.x + f.binormal.x * side * offset;
    const pz = f.position.z + f.binormal.z * side * offset;
    const info = closestRoadInfo(px, pz);
    if (info.dist < info.roadHalfW + maxCanopyR + 0.8) continue;
    if (pz < 40 && pz > -1050 && Math.abs(px + 268) < 26) continue;
    const ty = sampleMeshY(px, pz);
    const py = ty - 2.2;
    _pos.set(px, py, pz);
    _quat.setFromAxisAngle(_up, rand() * Math.PI * 2);
    _scl.set(sx, sy, sz);
    _m4.compose(_pos, _quat, _scl);
    nearPineMatrices.push(_m4.clone());
    const tint = new THREE.Color(1, 1, 1);
    tint.offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
    nearPineColors.push(tint);
  }

  // 4b. Dense alpine valley forest carpet (ultra-lightweight 4-tri crossed impostors, no shadow casting)
  for (let k = 0; k < 680 && nearPineMatrices.length + farPineMatrices.length < maxPines; k++) {
    const px = (rand() - 0.5) * 2050 - 30;
    const pz = (rand() - 0.5) * 2050 - 60;
    const riverX = -155 + Math.sin(pz * 0.0029 + 0.4) * 185;
    if (Math.abs(px - riverX) < 62) continue;
    const ty = sampleMeshY(px, pz);
    if (ty > 42) continue;
    tryAddFarPine(px, pz, ty - 1.6, 1.45, 2.95);
  }

  const pineTrunkInst = new THREE.InstancedMesh(pineTrunkGeom, pineTrunkMat, nearPineMatrices.length);
  pineTrunkInst.name = 'GranitePineTrunks';
  const pineCanopyInst = new THREE.InstancedMesh(pineCanopyGeom, pineCanopyMat, nearPineMatrices.length);
  pineCanopyInst.name = 'GranitePineCanopies';
  const barkTint = new THREE.Color();
  nearPineMatrices.forEach((m, idx) => {
    pineTrunkInst.setMatrixAt(idx, m);
    barkTint.setScalar(0.9 + ((idx * 37) % 19) * 0.012);
    pineTrunkInst.setColorAt(idx, barkTint);
    pineCanopyInst.setMatrixAt(idx, m);
    pineCanopyInst.setColorAt(idx, nearPineColors[idx]);
  });
  pineTrunkInst.instanceMatrix.needsUpdate = true;
  if (pineTrunkInst.instanceColor) pineTrunkInst.instanceColor.needsUpdate = true;
  pineTrunkInst.computeBoundingSphere();
  pineTrunkInst.castShadow = true;
  pineTrunkInst.receiveShadow = true;

  pineCanopyInst.instanceMatrix.needsUpdate = true;
  if (pineCanopyInst.instanceColor) pineCanopyInst.instanceColor.needsUpdate = true;
  pineCanopyInst.computeBoundingSphere();
  pineCanopyInst.castShadow = false;
  pineCanopyInst.receiveShadow = true;

  const farPineInst = new THREE.InstancedMesh(farPineGeom, farPineMat, farPineMatrices.length);
  farPineInst.name = 'GraniteFarPines';
  farPineMatrices.forEach((m, idx) => {
    farPineInst.setMatrixAt(idx, m);
    farPineInst.setColorAt(idx, farPineColors[idx]);
  });
  farPineInst.instanceMatrix.needsUpdate = true;
  if (farPineInst.instanceColor) farPineInst.instanceColor.needsUpdate = true;
  farPineInst.computeBoundingSphere();
  farPineInst.castShadow = false;
  farPineInst.receiveShadow = false;

  group.add(pineTrunkInst, pineCanopyInst, farPineInst);
  disposables.push(pineTrunkGeom, pineTrunkMat, pineCanopyGeom, pineCanopyMat, farPineGeom, farPineMat);

  // --- 5. Faceted Granite Valley Boulders ---
  const boulderGeom = new THREE.DodecahedronGeometry(1, 0);
  const bPos = boulderGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const nx = bPos.getX(i);
    const ny = bPos.getY(i);
    const nz = bPos.getZ(i);
    const f = 0.85 + Math.abs(Math.sin(nx * 4.3 + nz * 3.1 + ny * 2.7)) * 0.34;
    bPos.setXYZ(i, nx * f * 1.15, ny * f * 0.78, nz * f);
  }
  boulderGeom.computeVertexNormals();
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xd0c6b8,
    map: boulderPbr.map,
    normalMap: boulderPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: boulderPbr.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
  });

  const boulderCount = isMobile ? 110 : 175;
  const bInst = new THREE.InstancedMesh(boulderGeom, boulderMat, boulderCount);
  let bPlaced = 0;
  // 5a. Dramatic granite cliff outcrops hugging the outer flank of the carved split tunnel (so it looks blasted through rock!)
  for (let i = 0; i < trackFrames.length && bPlaced < 26; i++) {
    const f = trackFrames[i];
    if (f.t < 0.442 || f.t > 0.558) continue;
    if (i % 2 !== 0) continue;
    const sc = 7.5 + rand() * 5.0;
    const sx = sc * 1.1;
    const sy = sc * 1.45;
    const sz = sc * 1.25;
    // Account for dodecahedron vertex noise (<=1.19x) & x-stretch (1.15x) so inner face kisses the tunnel outer wall without intruding
    const maxHorizR = Math.max(sx * 1.15, sz) * 1.19;
    const offset = f.width * 0.5 + maxHorizR + 1.4;
    const bx = f.position.x - f.binormal.x * offset;
    const bz = f.position.z - f.binormal.z * offset;
    const info = closestRoadInfo(bx, bz);
    if (info.dist - maxHorizR < info.roadHalfW + 0.8) continue;
    const by = f.position.y + 1.8 + rand() * 6.5;
    _pos.set(bx, by, bz);
    _quat.setFromEuler(new THREE.Euler(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25));
    _scl.set(sx, sy, sz);
    _m4.compose(_pos, _quat, _scl);
    bInst.setMatrixAt(bPlaced, _m4);
    const col = new THREE.Color(0x7c756c);
    col.offsetHSL(0, 0, (rand() - 0.5) * 0.12);
    bInst.setColorAt(bPlaced, col);
    bPlaced++;
  }
  // 5b. Scattered valley & embankment boulders
  for (let k = 0; k < 380 && bPlaced < boulderCount; k++) {
    const bx = (rand() - 0.5) * 1850 - 30;
    const bz = (rand() - 0.5) * 1850 - 60;
    // Keep Half Dome sightline clean on Vista Straight
    if (bz < 40 && bz > -1050 && Math.abs(bx + 268) < 28) continue;
    const sc = 4.2 + rand() * 14.5;
    const sx = sc * (0.9 + rand() * 0.5);
    const sy = sc * (0.65 + rand() * 0.5);
    const sz = sc * (0.9 + rand() * 0.45);
    const maxHorizR = Math.max(sx * 1.15, sz) * 1.19;
    const info = closestRoadInfo(bx, bz);
    if (info.dist - maxHorizR < info.roadHalfW + 3.2) continue;
    const by = sampleMeshY(bx, bz);
    _pos.set(bx, by + sy * 0.15, bz);
    _quat.setFromEuler(new THREE.Euler(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4));
    _scl.set(sx, sy, sz);
    _m4.compose(_pos, _quat, _scl);
    bInst.setMatrixAt(bPlaced, _m4);
    const col = new THREE.Color(0x9a9085);
    col.offsetHSL(0, 0, (rand() - 0.5) * 0.14);
    bInst.setColorAt(bPlaced, col);
    bPlaced++;
  }
  bInst.count = bPlaced;
  bInst.instanceMatrix.needsUpdate = true;
  if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
  bInst.computeBoundingSphere();
  bInst.castShadow = false;
  bInst.receiveShadow = true;
  group.add(bInst);
  disposables.push(boulderGeom, boulderMat);

  // --- 6. Drifting Golden-Hour Alpine Pollen / Sunlight Dust Motes (100% GPU vertex shader) ---
  const moteCount = isMobile ? 120 : 240;
  const mPos = new Float32Array(moteCount * 3);
  const mPhase = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = (rand() - 0.5) * 1150 - 40;
    mPos[i * 3 + 1] = -80 + rand() * 235;
    mPos[i * 3 + 2] = (rand() - 0.5) * 1100;
    mPhase[i] = i * 0.7;
  }
  const mGeom = new THREE.BufferGeometry();
  mGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  mGeom.setAttribute('aPhase', new THREE.BufferAttribute(mPhase, 1));
  const moteUniforms = {
    uTime: { value: 0 },
  };
  const mMat = new THREE.ShaderMaterial({
    uniforms: moteUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      void main() {
        vec3 p = position;
        p.y += sin(uTime * 0.45 + aPhase) * 5.2;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(420.0 / max(-mvPosition.z, 20.0), 1.6, 4.8);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float alpha = (1.0 - d * 2.0) * 0.55;
        gl_FragColor = vec4(1.0, 0.922, 0.722, alpha);
      }
    `,
  });
  const motes = new THREE.Points(mGeom, mMat);
  motes.frustumCulled = false;
  group.add(motes);
  disposables.push(mGeom, mMat);

  // --- 7. Cascading Alpine Waterfall & Rising Valley Mist (west granite wall framing Half Dome) ---
  const waterfallGroup = new THREE.Group();
  waterfallGroup.name = 'GraniteWaterfall';
  const wfX = -610;
  const wfZ = -960;
  const wfBaseY = -134;
  const wfTopY = 104;
  const wfHeight = wfTopY - wfBaseY;

  // Sculpted granite cliff buttress backing the falls
  const cliffGeom = new THREE.CylinderGeometry(72, 138, wfHeight + 48, 7, 3);
  const cPos = cliffGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const cx = cPos.getX(i);
    const cy = cPos.getY(i);
    const cz = cPos.getZ(i);
    const jit = 0.88 + Math.abs(Math.sin(cx * 0.05 + cy * 0.04 + cz * 0.06)) * 0.24;
    cPos.setXYZ(i, cx * jit, cy, cz * jit);
  }
  cliffGeom.computeVertexNormals();
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xbbb0a0,
    map: boulderPbr.map,
    normalMap: boulderPbr.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: boulderPbr.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
  });
  const cliffMesh = new THREE.Mesh(cliffGeom, cliffMat);
  cliffMesh.position.set(wfX - 68, wfBaseY + wfHeight * 0.5 + 8, wfZ - 14);
  cliffMesh.rotation.y = 0.35;
  waterfallGroup.add(cliffMesh);
  disposables.push(cliffGeom, cliffMat);

  // Scrolling foam ribbon texture (deterministic, works cleanly in Node test env too)
  let wfTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const wc = document.createElement('canvas');
    wc.width = 128;
    wc.height = 256;
    const wctx = wc.getContext('2d');
    if (wctx) {
      wctx.fillStyle = '#9fc5de';
      wctx.fillRect(0, 0, 128, 256);
      const wfRand = createSeededRandom(8842);
      for (let i = 0; i < 84; i++) {
        const sx = wfRand() * 128;
        const sy = wfRand() * 256;
        const sw = 2 + wfRand() * 8;
        const sh = 28 + wfRand() * 86;
        wctx.fillStyle = wfRand() < 0.62 ? 'rgba(255, 252, 246, 0.78)' : 'rgba(112, 168, 206, 0.48)';
        wctx.fillRect(sx, sy, sw, sh);
        if (sy + sh > 256) wctx.fillRect(sx, sy - 256, sw, sh);
      }
      wfTex = new THREE.CanvasTexture(wc);
      wfTex.wrapS = THREE.RepeatWrapping;
      wfTex.wrapT = THREE.RepeatWrapping;
      wfTex.colorSpace = THREE.SRGBColorSpace;
      disposables.push(wfTex);
    }
  }

  // Gently arched falling-water curtain (widens subtly near the plunge pool & spills outward from cliff lip)
  const wfGeom = new THREE.PlaneGeometry(46, wfHeight, 6, 16);
  const wfPos = wfGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < wfPos.count; i++) {
    const px = wfPos.getX(i);
    const py = wfPos.getY(i);
    const v = (py + wfHeight * 0.5) / wfHeight; // 0 = base, 1 = top lip
    const widen = 1.0 + (1.0 - v) * 0.34;
    const spillArc = Math.sin(v * Math.PI * 0.72) * 10.5 + (1.0 - v) * 14.0;
    const rippleZ = Math.cos((px / 23) * Math.PI * 0.5) * 3.8;
    wfPos.setXYZ(i, px * widen, py, spillArc + rippleZ);
  }
  wfGeom.computeVertexNormals();

  const waterfallUniforms = {
    uTime: { value: 0 },
    uHasTex: { value: wfTex ? 1.0 : 0.0 },
    uTex: { value: wfTex },
    uWaterColor: { value: new THREE.Color(0x9bc3dc) },
    uFoamColor: { value: new THREE.Color(0xf7eee2) },
    uSunTint: { value: new THREE.Color(0xffdfa8) },
    uFogColor: { value: new THREE.Color(0xe8caa4) },
    uFogDensity: { value: 0.00027 },
  };
  const wfMat = new THREE.ShaderMaterial({
    uniforms: waterfallUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vViewDist;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHasTex;
      uniform sampler2D uTex;
      uniform vec3 uWaterColor;
      uniform vec3 uFoamColor;
      uniform vec3 uSunTint;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying float vViewDist;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // Dual scrolling foam layers (fast bright foreground streaks + slower deep veil)
        float layerA = uHasTex > 0.5
          ? texture2D(uTex, vec2(vUv.x * 1.15, vUv.y * 2.1 + uTime * 0.48)).r
          : noise2(vec2(vUv.x * 14.0, vUv.y * 8.0 + uTime * 2.1));
        float layerB = uHasTex > 0.5
          ? texture2D(uTex, vec2(vUv.x * 1.85 + 0.37, vUv.y * 3.1 + uTime * 0.28)).r
          : noise2(vec2(vUv.x * 22.0, vUv.y * 12.0 + uTime * 1.4));
        float streaks = clamp(layerA * 0.65 + layerB * 0.55, 0.0, 1.0);

        // Feathered organic edges so the curtain dissolves into cliff rock & rising mist
        float edgeJitter = (noise2(vec2(vUv.x * 6.0, vUv.y * 9.0 + uTime * 0.6)) - 0.5) * 0.14;
        float sideFade = smoothstep(0.0, 0.22, vUv.x + edgeJitter) * smoothstep(1.0, 0.78, vUv.x + edgeJitter);
        float topFade = smoothstep(1.0, 0.9, vUv.y);
        float bottomFade = smoothstep(0.0, 0.2, vUv.y);

        float foamMask = smoothstep(0.32, 0.86, streaks);
        // More sunlit aerated white spray near the plunging bottom & sunlit right side
        float sprayBoost = (1.0 - smoothstep(0.0, 0.42, vUv.y)) * 0.45 + smoothstep(0.35, 0.95, vUv.x) * 0.18;
        vec3 col = mix(uWaterColor, uFoamColor, clamp(foamMask + sprayBoost, 0.0, 1.0));
        col = mix(col, uSunTint, 0.18 + smoothstep(0.4, 1.0, vUv.x) * 0.18);

        float alpha = sideFade * topFade * bottomFade * (0.48 + 0.48 * foamMask);
        if (alpha < 0.02) discard;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vViewDist * vViewDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const wfMesh = new THREE.Mesh(wfGeom, wfMat);
  wfMesh.position.set(wfX + 20, wfBaseY + wfHeight * 0.5, wfZ + 12);
  // Angle slightly toward the Vista Straight & Overview camera
  wfMesh.rotation.y = Math.PI * 0.34;
  waterfallGroup.add(wfMesh);
  disposables.push(wfGeom, wfMat);

  // Soft radial mist puff texture for billowing plunge-pool sprites & surface foam glow
  let mistSpriteTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const mc = document.createElement('canvas');
    mc.width = 128;
    mc.height = 128;
    const mctx = mc.getContext('2d');
    if (mctx) {
      const mRand = createSeededRandom(3197);
      mctx.clearRect(0, 0, 128, 128);
      for (let i = 0; i < 7; i++) {
        const cx = 64 + (mRand() - 0.5) * 34;
        const cy = 64 + (mRand() - 0.5) * 28;
        const rad = 28 + mRand() * 26;
        const grad = mctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0.0, 'rgba(255, 242, 224, 0.34)');
        grad.addColorStop(0.45, 'rgba(246, 226, 200, 0.16)');
        grad.addColorStop(1.0, 'rgba(238, 210, 178, 0.0)');
        mctx.fillStyle = grad;
        mctx.beginPath();
        mctx.arc(cx, cy, rad, 0, Math.PI * 2);
        mctx.fill();
      }
      mistSpriteTex = new THREE.CanvasTexture(mc);
      mistSpriteTex.colorSpace = THREE.SRGBColorSpace;
      disposables.push(mistSpriteTex);
    }
  }

  // Sunlit foam ring / glow at the plunge-pool base
  const poolGeom = new THREE.CircleGeometry(62, 24);
  poolGeom.rotateX(-Math.PI * 0.5);
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xf7e7d0,
    map: mistSpriteTex ?? undefined,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const poolMesh = new THREE.Mesh(poolGeom, poolMat);
  poolMesh.position.set(wfX + 38, wfBaseY + 1.2, wfZ + 20);
  waterfallGroup.add(poolMesh);
  disposables.push(poolGeom, poolMat);

  // Billowing soft radial mist sprites rising & dispersing at the waterfall base
  const mistPuffs: Array<{
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    baseX: number;
    baseY: number;
    baseZ: number;
    baseScale: number;
    phase: number;
    speed: number;
  }> = [];
  const mistRand = createSeededRandom(5921);
  const mistCount = isMobile ? 8 : 14;
  for (let i = 0; i < mistCount; i++) {
    const sMat = new THREE.SpriteMaterial({
      color: i % 3 === 0 ? 0xffe8cb : 0xf4e4d0,
      map: mistSpriteTex ?? undefined,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(sMat);
    const angle = (i / mistCount) * Math.PI * 2 + mistRand() * 0.4;
    const spread = 14 + mistRand() * 34;
    const bx = wfX + 38 + Math.cos(angle) * spread;
    const by = wfBaseY + 8 + mistRand() * 14;
    const bz = wfZ + 20 + Math.sin(angle) * spread;
    const baseScale = 44 + mistRand() * 38;
    sprite.position.set(bx, by, bz);
    sprite.scale.set(baseScale * 1.15, baseScale * 0.85, 1);
    waterfallGroup.add(sprite);
    mistPuffs.push({
      sprite,
      mat: sMat,
      baseX: bx,
      baseY: by,
      baseZ: bz,
      baseScale,
      phase: mistRand(),
      speed: 0.08 + mistRand() * 0.06,
    });
    disposables.push(sMat);
  }
  group.add(waterfallGroup);

  // --- 8. Summit Timber Fire Lookout Tower perched on a Granite Bluff overlooking Half Dome ---
  const summitRef = trackFrames[Math.round(0.36 * (trackFrames.length - 1))];
  const towerX = summitRef.position.x - summitRef.binormal.x * 58;
  const towerZ = summitRef.position.z - summitRef.binormal.z * 58;
  const towerTerrainY = sampleMeshY(towerX, towerZ);
  const towerTopY = summitRef.position.y + 4;

  if (closestRoadInfo(towerX, towerZ).dist > 38) {
    const towerGroup = new THREE.Group();
    towerGroup.name = 'FireLookoutTower';

    // Rocky bluff spire rooting the lookout cleanly into the alpine valley slope
    const spireH = Math.max(24, towerTopY - towerTerrainY + 16);
    const spireGeom = new THREE.CylinderGeometry(11.5, 22.0, spireH, 7);
    const spireMat = new THREE.MeshStandardMaterial({
      color: 0xc2b8aa,
      map: boulderPbr.map,
      normalMap: boulderPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: boulderPbr.roughnessMap,
      roughness: 0.94,
      metalness: 0.02,
    });
    const spire = new THREE.Mesh(spireGeom, spireMat);
    spire.position.set(towerX, towerTopY - spireH * 0.5, towerZ);
    spire.receiveShadow = true;
    towerGroup.add(spire);
    disposables.push(spireGeom, spireMat);

    const cedarMat = new THREE.MeshStandardMaterial({
      color: 0xd9c2aa,
      map: cedarPbr.map,
      normalMap: cedarPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.88,
      metalness: 0.02,
    });
    const darkRoofMat = new THREE.MeshStandardMaterial({
      color: 0xc6b4a4,
      map: shinglePbr.map,
      normalMap: shinglePbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.9,
      metalness: 0.02,
    });
    const cabinGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    disposables.push(cedarMat, darkRoofMat, cabinGlowMat);

    const tStruct = new THREE.Group();
    tStruct.position.set(towerX, towerTopY, towerZ);
    tStruct.rotation.y = Math.atan2(-250 - towerX, -1620 - towerZ);

    const legGeom = new THREE.BoxGeometry(0.95, 16.5, 0.95);
    const legOffsets = [
      [-3.8, -3.8],
      [3.8, -3.8],
      [-3.8, 3.8],
      [3.8, 3.8],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(legGeom, cedarMat);
      leg.position.set(lx * 0.85, 8.25, lz * 0.85);
      leg.rotation.z = lx > 0 ? 0.09 : -0.09;
      leg.rotation.x = lz > 0 ? -0.09 : 0.09;
      tStruct.add(leg);
    }
    const braceGeom = new THREE.BoxGeometry(7.2, 0.55, 0.55);
    for (const by of [5.5, 11.2]) {
      const b1 = new THREE.Mesh(braceGeom, cedarMat);
      b1.position.set(0, by, 3.1);
      const b2 = new THREE.Mesh(braceGeom, cedarMat);
      b2.position.set(0, by, -3.1);
      const b3 = new THREE.Mesh(braceGeom, cedarMat);
      b3.position.set(3.1, by, 0);
      b3.rotation.y = Math.PI * 0.5;
      const b4 = new THREE.Mesh(braceGeom, cedarMat);
      b4.position.set(-3.1, by, 0);
      b4.rotation.y = Math.PI * 0.5;
      tStruct.add(b1, b2, b3, b4);
    }
    // Wraparound observation deck + glass lantern cabin + pitched cedar roof
    const deckGeom = new THREE.BoxGeometry(9.6, 0.8, 9.6);
    const deck = new THREE.Mesh(deckGeom, cedarMat);
    deck.position.y = 16.2;
    const cabinBaseGeom = new THREE.BoxGeometry(6.2, 2.0, 6.2);
    const cabinBase = new THREE.Mesh(cabinBaseGeom, cedarMat);
    cabinBase.position.y = 17.6;
    const winGeom = new THREE.BoxGeometry(5.8, 2.2, 5.8);
    const win = new THREE.Mesh(winGeom, cabinGlowMat);
    win.position.y = 19.6;
    const roofGeom = new THREE.ConeGeometry(6.4, 3.6, 4);
    roofGeom.rotateY(Math.PI * 0.25);
    const roof = new THREE.Mesh(roofGeom, darkRoofMat);
    roof.position.y = 22.4;
    const mastGeom = new THREE.CylinderGeometry(0.14, 0.14, 4.2, 4);
    const mast = new THREE.Mesh(mastGeom, darkRoofMat);
    mast.position.y = 25.4;

    tStruct.add(deck, cabinBase, win, roof, mast);
    towerGroup.add(tStruct);
    group.add(towerGroup);
    disposables.push(legGeom, braceGeom, deckGeom, cabinBaseGeom, winGeom, roofGeom, mastGeom);
  }

  // --- 9. Soaring Golden-Hour Hawks / Eagles circling the Alpine Valley toward Half Dome ---
  const birdCount = 8;
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.55);
  wingShape.quadraticCurveTo(1.2, 0.72, 2.35, 0.28);
  wingShape.quadraticCurveTo(3.05, -0.05, 3.25, -0.42);
  wingShape.quadraticCurveTo(2.45, -0.46, 1.55, -0.35);
  wingShape.quadraticCurveTo(0.75, -0.52, 0, -0.46);
  wingShape.closePath();
  const wingGeom = new THREE.ShapeGeometry(wingShape, 8);
  wingGeom.rotateX(Math.PI * 0.5);
  // Subtle natural soaring arch (gentle upward lift along mid-wing, slight droop at feather tip)
  const wPos = wingGeom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i);
    const wy = wPos.getY(i);
    const wz = wPos.getZ(i);
    const span = Math.max(0, Math.min(1, wx / 3.25));
    const arch = Math.sin(span * Math.PI * 0.85) * 0.24 - Math.pow(span, 2.2) * 0.08;
    wPos.setXYZ(i, wx, wy + arch, wz);
  }
  wingGeom.computeVertexNormals();

  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(0, 1.05);
  bodyShape.quadraticCurveTo(0.24, 0.55, 0.22, -0.35);
  bodyShape.lineTo(0.56, -1.22);
  bodyShape.quadraticCurveTo(0, -1.42, -0.56, -1.22);
  bodyShape.lineTo(-0.22, -0.35);
  bodyShape.quadraticCurveTo(-0.24, 0.55, 0, 1.05);
  const bodyGeom = new THREE.ShapeGeometry(bodyShape, 6);
  bodyGeom.rotateX(Math.PI * 0.5);

  const birdMat = new THREE.MeshBasicMaterial({ color: 0x2b221c, side: THREE.DoubleSide });
  const birds: Array<{
    root: THREE.Group;
    leftW: THREE.Mesh;
    rightW: THREE.Mesh;
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    rz: number;
    speed: number;
    phase: number;
    flapFreq: number;
  }> = [];
  for (let i = 0; i < birdCount; i++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(bodyGeom, birdMat);
    const rightW = new THREE.Mesh(wingGeom, birdMat);
    const leftW = new THREE.Mesh(wingGeom, birdMat);
    leftW.scale.x = -1;
    root.add(body, leftW, rightW);
    const sc = 1.0 + rand() * 0.72;
    root.scale.setScalar(sc);
    group.add(root);
    birds.push({
      root,
      leftW,
      rightW,
      cx: -235 + (rand() - 0.5) * 320,
      cy: 68 + rand() * 95,
      cz: -580 - rand() * 380,
      rx: 65 + rand() * 95,
      rz: 55 + rand() * 85,
      speed: (0.14 + rand() * 0.12) * (i % 2 === 0 ? 1 : -1),
      phase: rand() * Math.PI * 2,
      flapFreq: 1.9 + rand() * 1.2,
    });
  }
  disposables.push(wingGeom, bodyGeom, birdMat);

  return {
    group,
    update: (time: number) => {
      // Zero-CPU GPU pollen mote drift uniform update
      moteUniforms.uTime.value = time;

      // Animate Fresnel river ripples, feathered waterfall cascade & billowing mist sprites
      riverUniforms.uTime.value = time;
      waterfallUniforms.uTime.value = time;
      for (let i = 0; i < mistPuffs.length; i++) {
        const mp = mistPuffs[i];
        const life = (mp.phase + time * mp.speed) % 1;
        const fade = Math.sin(life * Math.PI);
        mp.sprite.position.set(
          mp.baseX + Math.sin(time * 0.28 + mp.phase * 6.28) * 6.0,
          mp.baseY + life * 34.0,
          mp.baseZ + Math.cos(time * 0.24 + mp.phase * 6.28) * 5.0
        );
        const s = mp.baseScale * (0.78 + life * 0.65);
        mp.sprite.scale.set(s * 1.15, s * 0.85, 1);
        mp.mat.opacity = fade * 0.36;
      }

      // Lazy circling thermals for valley hawks (zero per-frame allocations)
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const ang = b.phase + time * b.speed;
        const px = b.cx + Math.cos(ang) * b.rx;
        const pz = b.cz + Math.sin(ang) * b.rz;
        const py = b.cy + Math.sin(time * 0.55 + b.phase) * 7.5;
        b.root.position.set(px, py, pz);
        // Orient heading tangent to ellipse
        const vx = -Math.sin(ang) * b.rx * b.speed;
        const vz = Math.cos(ang) * b.rz * b.speed;
        b.root.rotation.y = Math.atan2(vx, vz);
        b.root.rotation.z = b.speed > 0 ? -0.22 : 0.22;
        // Glide steadily on thermals with occasional slow wingbeats (symmetrical via leftW.scale.x = -1)
        const glideMask = Math.max(0, Math.sin(time * 0.42 + b.phase) - 0.45) / 0.55;
        const flap = 0.08 + Math.sin(time * b.flapFreq + b.phase) * (0.06 + glideMask * 0.24);
        b.rightW.rotation.z = flap;
        b.leftW.rotation.z = -flap;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
