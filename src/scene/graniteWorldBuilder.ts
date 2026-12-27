import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { sampleTrackArray } from './trackMath';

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

function buildPineTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Cedar trunk
  const trunk = new THREE.CylinderGeometry(0.32, 0.55, 3.6, 5);
  trunk.translate(0, 1.8, 0);
  const tCount = trunk.attributes.position.count;
  const tCols = new Float32Array(tCount * 3);
  const cTrunk = new THREE.Color(0x523a29);
  for (let i = 0; i < tCount; i++) {
    tCols[i * 3] = cTrunk.r;
    tCols[i * 3 + 1] = cTrunk.g;
    tCols[i * 3 + 2] = cTrunk.b;
  }
  trunk.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
  parts.push(trunk.toNonIndexed());

  // 3 layered evergreen conifer tiers
  const tiers = [
    { r: 3.1, h: 6.0, y: 5.4, hex: 0x264431 },
    { r: 2.45, h: 5.6, y: 8.6, hex: 0x2f5439 },
    { r: 1.75, h: 5.0, y: 11.4, hex: 0x3b6743 },
  ];
  for (const t of tiers) {
    const cone = new THREE.ConeGeometry(t.r, t.h, 6);
    cone.translate(0, t.y, 0);
    const nonIdx = cone.toNonIndexed();
    const nCount = nonIdx.attributes.position.count;
    const cols = new Float32Array(nCount * 3);
    const c = new THREE.Color(t.hex);
    for (let i = 0; i < nCount; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(nonIdx);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  trunk.dispose();
  if (!merged) {
    throw new Error('Failed to merge pine tree geometry');
  }
  merged.computeVertexNormals();
  return merged;
}

export function buildGraniteWorld(): GraniteWorldResult {
  const group = new THREE.Group();
  group.name = 'GranitePassWorld';
  const disposables: Array<{ dispose: () => void }> = [];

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
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });
  const terrainMesh = new THREE.Mesh(tGeom, tMat);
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
    if (i < rSegs) {
      const a = i * 2;
      rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const rGeom = new THREE.BufferGeometry();
  rGeom.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
  rGeom.setIndex(rIdx);
  rGeom.computeVertexNormals();
  const rMat = new THREE.MeshStandardMaterial({
    color: 0x7ba0b8,
    roughness: 0.24,
    metalness: 0.42,
    emissive: 0x3b4e63,
    emissiveIntensity: 0.28,
  });
  const riverMesh = new THREE.Mesh(rGeom, rMat);
  group.add(riverMesh);
  disposables.push(rGeom, rMat);

  // --- 3. Solid Granite Viaduct Piers Anchoring the Road Down into the Valley ---
  const pierGeom = new THREE.CylinderGeometry(2.6, 4.4, 1, 6);
  const pierMat = new THREE.MeshStandardMaterial({
    color: 0x787066,
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true,
  });
  const pierMatrices: THREE.Matrix4[] = [];
  const _m4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scl = new THREE.Vector3();

  for (let i = 0; i < trackFrames.length; i += 6) {
    const f = trackFrames[i];
    // Anchor under the solid box girder deck (offset slightly below lower tunnel lane when inside split)
    const inSplit = f.t >= 0.415 && f.t <= 0.585;
    const deckUnderY = f.position.y - (inSplit ? 7.6 : 4.4);
    const groundY = sampleMeshY(f.position.x, f.position.z) - 8;
    const height = deckUnderY - groundY;
    if (height < 4) continue;

    _pos.set(f.position.x, groundY + height * 0.5, f.position.z);
    _quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.t * 10);
    _scl.set(inSplit ? 1.45 : 1.05, height, inSplit ? 1.35 : 1.05);
    _m4.compose(_pos, _quat, _scl);
    pierMatrices.push(_m4.clone());
  }

  const pierInst = new THREE.InstancedMesh(pierGeom, pierMat, pierMatrices.length);
  pierMatrices.forEach((m, idx) => pierInst.setMatrixAt(idx, m));
  pierInst.instanceMatrix.needsUpdate = true;
  pierInst.computeBoundingSphere();
  group.add(pierInst);
  disposables.push(pierGeom, pierMat);

  // --- 4. Instanced Tiered Low-Poly Pine Groves (framing Vista Straight, Switchbacks & Valley) ---
  const pineGeom = buildPineTreeGeometry();
  const pineMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: true,
  });

  const maxPines = 420;
  const pineMatrices: THREE.Matrix4[] = [];
  const pineColors: THREE.Color[] = [];
  const _up = new THREE.Vector3(0, 1, 0);

  // Helper to place a pine only if clear of roadbed AND outside the central Half Dome sightline cone
  const tryAddPine = (px: number, pz: number, pyOverride: number | null, scaleMin: number, scaleMax: number) => {
    if (pineMatrices.length >= maxPines) return;
    const info = closestRoadInfo(px, pz);
    if (info.dist < info.roadHalfW + 10.5) return;

    // Keep Vista Straight central cone unobstructed toward Half Dome
    if (pz < 40 && pz > -1050 && Math.abs(px + 268) < 28) return;

    const py = pyOverride !== null ? pyOverride : sampleMeshY(px, pz) - 1.8;
    const sc = scaleMin + rand() * (scaleMax - scaleMin);
    _pos.set(px, py, pz);
    _quat.setFromAxisAngle(_up, rand() * Math.PI * 2);
    _scl.set(sc * (0.9 + rand() * 0.22), sc * (0.95 + rand() * 0.35), sc * (0.9 + rand() * 0.22));
    _m4.compose(_pos, _quat, _scl);
    pineMatrices.push(_m4.clone());

    const tint = new THREE.Color(1, 1, 1);
    tint.offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
    pineColors.push(tint);
  };

  // 4a. Roadside framing evergreens flanking the Vista Straight, Switchbacks & Summit Plunge (Picture 2 feel!)
  for (let i = 0; i < trackFrames.length; i += 2) {
    const f = trackFrames[i];
    // Skip trees inside the split fork tunnel walls
    if (f.t >= 0.415 && f.t <= 0.585) continue;
    // Plant alternating flanking trees close enough to silhouette dramatically past the car!
    const side = i % 4 === 0 ? -1 : 1;
    const offset = f.width * 0.5 + 9.0 + rand() * 14.0;
    const px = f.position.x + f.binormal.x * side * offset;
    const pz = f.position.z + f.binormal.z * side * offset;
    // Guarantee road clearance from ALL nearby segments (never clip another hairpin!)
    const info = closestRoadInfo(px, pz);
    if (info.dist < info.roadHalfW + 7.5) continue;
    // Keep Vista Straight central cone wide open toward Half Dome
    if (pz < 40 && pz > -1050 && Math.abs(px + 268) < 26) continue;
    // Seat firmly into the exact rendered embankment triangle so zero trunks ever float
    const ty = sampleMeshY(px, pz);
    const py = ty - 2.2;
    const sc = 1.25 + rand() * 1.15;
    _pos.set(px, py, pz);
    _quat.setFromAxisAngle(_up, rand() * Math.PI * 2);
    _scl.set(sc * (0.9 + rand() * 0.22), sc * (1.05 + rand() * 0.4), sc * (0.9 + rand() * 0.22));
    _m4.compose(_pos, _quat, _scl);
    pineMatrices.push(_m4.clone());
    const tint = new THREE.Color(1, 1, 1);
    tint.offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
    pineColors.push(tint);
  }

  // 4b. Dense alpine valley forest carpet (avoiding river channel)
  for (let k = 0; k < 680 && pineMatrices.length < maxPines; k++) {
    const px = (rand() - 0.5) * 2050 - 30;
    const pz = (rand() - 0.5) * 2050 - 60;
    const riverX = -155 + Math.sin(pz * 0.0029 + 0.4) * 185;
    if (Math.abs(px - riverX) < 62) continue;
    const ty = sampleMeshY(px, pz);
    if (ty > 42) continue; // keep highest bare granite peaks treeless above treeline!
    tryAddPine(px, pz, ty - 1.6, 1.45, 2.95);
  }

  const pineInst = new THREE.InstancedMesh(pineGeom, pineMat, pineMatrices.length);
  pineMatrices.forEach((m, idx) => {
    pineInst.setMatrixAt(idx, m);
    pineInst.setColorAt(idx, pineColors[idx]);
  });
  pineInst.instanceMatrix.needsUpdate = true;
  if (pineInst.instanceColor) pineInst.instanceColor.needsUpdate = true;
  pineInst.computeBoundingSphere();
  group.add(pineInst);
  disposables.push(pineGeom, pineMat);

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
    color: 0xa2988c,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });

  const boulderCount = 175;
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
  group.add(bInst);
  disposables.push(boulderGeom, boulderMat);

  // --- 6. Drifting Golden-Hour Alpine Pollen / Sunlight Dust Motes ---
  const moteCount = 240;
  const mPos = new Float32Array(moteCount * 3);
  const mBaseY = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = (rand() - 0.5) * 1150 - 40;
    const y = -80 + rand() * 235;
    mPos[i * 3 + 1] = y;
    mBaseY[i] = y;
    mPos[i * 3 + 2] = (rand() - 0.5) * 1100;
  }
  const mGeom = new THREE.BufferGeometry();
  const mPosAttr = new THREE.BufferAttribute(mPos, 3);
  mGeom.setAttribute('position', mPosAttr);
  const mMat = new THREE.PointsMaterial({
    color: 0xffebb8,
    size: 2.2,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const motes = new THREE.Points(mGeom, mMat);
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
    color: 0x8f8578,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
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
      wctx.fillStyle = '#c8e4f5';
      wctx.fillRect(0, 0, 128, 256);
      const wfRand = createSeededRandom(8842);
      for (let i = 0; i < 64; i++) {
        const sx = wfRand() * 128;
        const sy = wfRand() * 256;
        const sw = 2 + wfRand() * 7;
        const sh = 26 + wfRand() * 72;
        wctx.fillStyle = wfRand() < 0.65 ? 'rgba(255, 255, 255, 0.72)' : 'rgba(130, 185, 220, 0.52)';
        wctx.fillRect(sx, sy, sw, sh);
        if (sy + sh > 256) wctx.fillRect(sx, sy - 256, sw, sh);
      }
      wfTex = new THREE.CanvasTexture(wc);
      wfTex.wrapS = THREE.RepeatWrapping;
      wfTex.wrapT = THREE.RepeatWrapping;
      wfTex.repeat.set(1, 2.2);
      disposables.push(wfTex);
    }
  }
  const wfGeom = new THREE.PlaneGeometry(42, wfHeight, 1, 8);
  const wfMat = new THREE.MeshBasicMaterial({
    color: 0xe6f6ff,
    map: wfTex ?? undefined,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });
  const wfMesh = new THREE.Mesh(wfGeom, wfMat);
  wfMesh.position.set(wfX + 20, wfBaseY + wfHeight * 0.5, wfZ + 12);
  // Angle slightly toward the Vista Straight & Overview camera
  wfMesh.rotation.y = Math.PI * 0.34;
  waterfallGroup.add(wfMesh);
  disposables.push(wfGeom, wfMat);

  // Low-poly rising mist clouds at the plunge pool base
  const mistGeom = new THREE.IcosahedronGeometry(18, 0);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xf7e9d7,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const mistPuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  for (let i = 0; i < 6; i++) {
    const pm = new THREE.Mesh(mistGeom, mistMat);
    const angle = (i / 6) * Math.PI * 2;
    const bx = wfX + 34 + Math.cos(angle) * 24;
    const by = wfBaseY + 12 + (i % 2) * 10;
    const bz = wfZ + 16 + Math.sin(angle) * 22;
    pm.position.set(bx, by, bz);
    waterfallGroup.add(pm);
    mistPuffs.push({ mesh: pm, baseX: bx, baseY: by, baseZ: bz, phase: i * 1.1 });
  }
  disposables.push(mistGeom, mistMat);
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
      color: 0x8d8376,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    const spire = new THREE.Mesh(spireGeom, spireMat);
    spire.position.set(towerX, towerTopY - spireH * 0.5, towerZ);
    towerGroup.add(spire);
    disposables.push(spireGeom, spireMat);

    const cedarMat = new THREE.MeshStandardMaterial({
      color: 0x6f4a2e,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    const darkRoofMat = new THREE.MeshStandardMaterial({
      color: 0x3f2d21,
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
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
  const wingGeom = new THREE.BoxGeometry(2.6, 0.12, 0.72);
  wingGeom.translate(1.3, 0, 0);
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x2d241e });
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
    const leftW = new THREE.Mesh(wingGeom, birdMat);
    const rightW = new THREE.Mesh(wingGeom, birdMat);
    leftW.rotation.y = Math.PI;
    root.add(leftW, rightW);
    const sc = 1.0 + rand() * 0.75;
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
      flapFreq: 2.2 + rand() * 1.4,
    });
  }
  disposables.push(wingGeom, birdMat);

  return {
    group,
    update: (time: number) => {
      // Gentle golden-hour shimmer / vertical drift on sunlit pollen motes
      const arr = mPosAttr.array as Float32Array;
      for (let i = 0; i < moteCount; i++) {
        arr[i * 3 + 1] = mBaseY[i] + Math.sin(time * 0.45 + i * 0.7) * 5.2;
      }
      mPosAttr.needsUpdate = true;

      // Animate cascading waterfall texture scroll & rising plunge-pool mist
      if (wfTex) {
        wfTex.offset.y = (time * 0.42) % 1;
      }
      for (let i = 0; i < mistPuffs.length; i++) {
        const mp = mistPuffs[i];
        const wave = Math.sin(time * 0.8 + mp.phase);
        mp.mesh.position.y = mp.baseY + wave * 6.0;
        const s = 0.85 + 0.25 * (wave * 0.5 + 0.5);
        mp.mesh.scale.setScalar(s);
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
        const flap = Math.sin(time * b.flapFreq + b.phase) * 0.26;
        b.leftW.rotation.z = flap;
        b.rightW.rotation.z = flap;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
