import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { buildNormalMapCanvas } from './granitePbrMaps';
import { SANCTUM_FOG_COLOR, SANCTUM_FOG_DENSITY } from './sanctumSky';
import { SANCTUM_AQUEDUCT_T_END, SANCTUM_AQUEDUCT_T_START } from './sanctumTrackBuilder';
import {
  isInTrackGap,
  isSanctumLagoonCausewayAt,
  SANCTUM_LAGOON_WATER_Y,
  sampleTrackArray,
  sampleTrackAt,
  TrackFrame,
} from './trackMath';

export interface SanctumWorldResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const LAGOON_VERT = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const LAGOON_FRAG = `
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 p = vWorldPos.xz * 0.036;
    float n1 = noise(p + vec2(uTime * 0.12, -uTime * 0.08));
    float n2 = noise(p * 2.15 + vec2(-uTime * 0.16, uTime * 0.11));
    float n3 = noise(p * 4.4 + vec2(uTime * 0.09, uTime * 0.14));
    float wave = n1 * 0.5 + n2 * 0.34 + n3 * 0.16;

    float shimmer = smoothstep(0.62, 0.85, wave);
    float sparkle = smoothstep(0.75, 0.90, n2 * 0.55 + n3 * 0.45);
    float dist = length(vWorldPos.xz) / 485.0;
    float shoreFoam = smoothstep(0.73, 0.91, dist + (n1 - 0.5) * 0.14);

    // Linear-space calibrated tropical turquoise water for ACES tone mapping
    vec3 deepTeal = vec3(0.012, 0.24, 0.52);
    vec3 centerAqua = vec3(0.035, 0.58, 0.74);
    vec3 shallowMint = vec3(0.10, 0.76, 0.82);

    vec3 col = mix(centerAqua, deepTeal, smoothstep(0.06, 0.84, dist));
    col = mix(col, shallowMint, shimmer * 0.44);
    col = mix(col, vec3(1.05, 1.12, 1.18), max(sparkle * 0.28, shoreFoam * 0.42));

    // Match exponential horizon fog seamlessly
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.95);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const WATERFALL_VERT = `
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const WATERFALL_FRAG = `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uAlpha;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vFogDepth;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    float s1 = noise(vec2(vUv.x * 7.0, vUv.y * 5.2 + uTime * uSpeed));
    float s2 = noise(vec2(vUv.x * 16.0 + 3.1, vUv.y * 9.5 + uTime * (uSpeed * 1.55)));
    float streak = smoothstep(0.52, 0.85, s1 * 0.58 + s2 * 0.42);
    float topFoam = smoothstep(0.84, 1.0, vUv.y);
    float botFoam = smoothstep(0.24, 0.0, vUv.y);
    float sideFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

    vec3 aqua = vec3(0.05, 0.56, 0.84);
    vec3 white = vec3(1.02, 1.12, 1.22);
    vec3 col = mix(aqua, white, max(streak * 0.72, max(topFoam * 0.85, botFoam * 0.94)));

    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, sideFade * (uAlpha + botFoam * 0.2));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const POLLEN_VERT = `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vTwinkle;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.42 + aPhase * 1.7) * 5.2;
    p.y += sin(uTime * 0.65 + aPhase * 2.3) * 3.1;
    p.z += cos(uTime * 0.38 + aPhase * 1.3) * 5.2;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float dist = max(12.0, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 260.0) / dist, 1.5, 11.0);
    vTwinkle = 0.45 + 0.55 * sin(uTime * 1.9 + aPhase * 4.1);
  }
`;

const POLLEN_FRAG = `
  varying float vTwinkle;
  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    float soft = smoothstep(0.5, 0.08, d);
    if (soft <= 0.01) discard;
    vec3 col = mix(vec3(1.15, 0.84, 0.26), vec3(1.25, 1.16, 0.78), soft);
    gl_FragColor = vec4(col, soft * vTwinkle * 0.68);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function terrainHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const shoreWarp =
    Math.sin(Math.atan2(z, x) * 3.0) * 38 + Math.cos(Math.atan2(z, x) * 5.0 + 1.1) * 24;
  const effR = r + shoreWarp;
  const bedToBank = smoothstep(285, 510, effR);
  const outerHills = smoothstep(450, 1100, effR);
  const ridgeWave =
    Math.sin(x * 0.0075) * Math.cos(z * 0.0068) * 32 +
    Math.sin(effR * 0.0115 + 0.5) * 18 +
    Math.cos((x + z) * 0.0048) * 14;
  return (
    SANCTUM_LAGOON_WATER_Y -
    14 +
    bedToBank * 24 +
    outerHills * outerHills * 255 +
    ridgeWave * smoothstep(420, 700, effR)
  );
}

function frameBasis(f: TrackFrame): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const xAxis = new THREE.Vector3(f.binormal.x, f.binormal.y, f.binormal.z);
  const yAxis = new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z);
  const zAxis = new THREE.Vector3(-f.tangent.x, -f.tangent.y, -f.tangent.z);
  m.makeBasis(xAxis, yAxis, zAxis);
  return m;
}

/**
 * Generates subtle organic grain normal & roughness maps so faceted terrain stays rich close-up.
 */
function createTerrainGrainMaps() {
  const size = 256;
  const rand = createSeededRandom(3187);
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, size, size);

  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = 'rgb(225,225,225)';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4800; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = Math.round(92 + rand() * 72);
    const s = rand() < 0.65 ? 2 : 4;
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(x, y, s, s);
    const rv = Math.round(198 + rand() * 48);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, s, s);
  }

  const normalMap = new THREE.CanvasTexture(buildNormalMapCanvas(bc, 1.5));
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(22, 22);
  normalMap.needsUpdate = true;

  const roughMap = new THREE.CanvasTexture(rc);
  roughMap.wrapS = THREE.RepeatWrapping;
  roughMap.wrapT = THREE.RepeatWrapping;
  roughMap.repeat.set(22, 22);
  roughMap.needsUpdate = true;

  return { normalMap, roughMap };
}

function createTurnSignTexture(dir: 'left' | 'right'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  const frameColors = ['#ef5f4a', '#29b6d1', '#f4c145', '#d95d94', '#3988e0'];
  const tile = 32;
  for (let y = 0; y < c.height; y += tile) {
    for (let x = 0; x < c.width; x += tile) {
      const idx = (x / tile + y / tile) % frameColors.length;
      ctx.fillStyle = frameColors[idx];
      ctx.fillRect(x, y, tile, tile);
    }
  }

  ctx.fillStyle = '#3b2a24';
  ctx.fillRect(22, 22, c.width - 44, c.height - 44);

  ctx.save();
  ctx.translate(c.width * 0.5, c.height * 0.5);
  if (dir === 'right') ctx.scale(-1, 1);
  ctx.strokeStyle = '#fff2c2';
  ctx.fillStyle = '#fff2c2';
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(46, 46);
  ctx.lineTo(46, -12);
  ctx.lineTo(-26, -12);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-60, -12);
  ctx.lineTo(-14, -46);
  ctx.lineTo(-14, 22);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createReliefPanelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#e7d0a8';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.fillStyle = '#c59e72';
  ctx.fillRect(0, 0, c.width, 22);
  ctx.fillRect(0, c.height - 26, c.width, 26);
  ctx.fillRect(0, 0, 22, c.height);
  ctx.fillRect(c.width - 22, 0, 22, c.height);

  ctx.fillStyle = '#dd6c52';
  ctx.fillRect(0, c.height - 24, c.width, 24);
  for (let x = 16; x < c.width - 16; x += 48) {
    ctx.fillStyle = (x / 48) % 2 === 0 ? '#29b6d1' : '#f4c145';
    ctx.fillRect(x, c.height - 19, 28, 12);
  }

  ctx.fillStyle = '#dfd0b3';
  ctx.fillRect(36, 36, c.width - 72, c.height - 74);

  ctx.strokeStyle = '#9a7854';
  ctx.fillStyle = 'rgba(138, 102, 68, 0.24)';
  ctx.lineWidth = 8;

  const cx = c.width * 0.5;
  const cy = c.height * 0.46;
  ctx.strokeRect(cx - 88, cy - 52, 176, 104);
  ctx.fillRect(cx - 56, cy - 30, 36, 30);
  ctx.fillRect(cx + 20, cy - 30, 36, 30);
  ctx.fillRect(cx - 48, cy + 16, 96, 16);
  ctx.strokeRect(cx - 48, cy + 16, 96, 16);

  for (const sx of [96, c.width - 96]) {
    ctx.strokeRect(sx - 44, cy - 42, 88, 84);
    ctx.strokeRect(sx - 26, cy - 24, 52, 48);
    ctx.fillRect(sx - 10, cy - 8, 20, 16);
  }

  ctx.fillStyle = 'rgba(255, 250, 232, 0.32)';
  ctx.fillRect(24, 24, c.width - 48, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createFlameHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255, 244, 184, 0.95)');
  grad.addColorStop(0.36, 'rgba(255, 166, 48, 0.45)');
  grad.addColorStop(1.0, 'rgba(255, 118, 24, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMistTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(240, 253, 255, 0.65)');
  grad.addColorStop(0.45, 'rgba(196, 245, 255, 0.34)');
  grad.addColorStop(1.0, 'rgba(180, 238, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildTikiGuardianStatue(scale: number, disposables: Array<{ dispose: () => void }>): THREE.Group {
  const g = new THREE.Group();
  const matTeal = new THREE.MeshStandardMaterial({ color: 0x26b6c8, roughness: 0.58, flatShading: true });
  const matCoral = new THREE.MeshStandardMaterial({ color: 0xe6534b, roughness: 0.62, flatShading: true });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.34, metalness: 0.4, flatShading: true });
  const matStone = new THREE.MeshStandardMaterial({ color: 0xd9b88c, roughness: 0.85, flatShading: true });
  const matLime = new THREE.MeshStandardMaterial({ color: 0x89d143, roughness: 0.62, flatShading: true });
  const matTeeth = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.4, flatShading: true });
  const matEye = new THREE.MeshStandardMaterial({
    color: 0xfff2a6,
    emissive: 0xffd04d,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    flatShading: true,
  });
  const matWood = new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.84, flatShading: true });
  disposables.push(matTeal, matCoral, matGold, matStone, matLime, matTeeth, matEye, matWood);

  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rz = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    disposables.push(geo);
    return mesh;
  };

  addBox(18, 3.2, 16, 0, 1.6, 0, matStone);
  addBox(14.5, 2.2, 13, 0, 4.3, 0, matCoral);
  addBox(12.2, 1.4, 11, 0, 6.1, 0, matGold);

  addBox(3.4, 2.2, 4.6, -3.1, 7.9, 0.5, matTeal);
  addBox(3.4, 2.2, 4.6, 3.1, 7.9, 0.5, matTeal);
  addBox(9.8, 7.6, 7.2, 0, 12.6, 0, matTeal);
  addBox(10.3, 2.1, 7.7, 0, 9.8, 0, matGold);
  addBox(3.2, 3.4, 0.8, 0, 9.6, 3.8, matCoral);

  addBox(2.8, 6.4, 3.2, -6.2, 12.5, 0.4, matTeal, 0.14);
  addBox(3.2, 1.5, 3.5, -6.6, 10.6, 0.6, matGold);
  addBox(2.8, 6.4, 3.2, 6.2, 12.5, 0.8, matTeal, -0.18);
  addBox(3.2, 1.5, 3.5, 6.7, 10.8, 1.0, matGold);

  addBox(10.6, 7.4, 7.8, 0, 20.1, 0.2, matTeal);
  addBox(2.2, 5.8, 6.4, -6.1, 19.8, 0.2, matCoral);
  addBox(2.2, 5.8, 6.4, 6.1, 19.8, 0.2, matCoral);
  addBox(2.5, 2.1, 0.8, -2.5, 21.0, 4.1, matEye);
  addBox(2.5, 2.1, 0.8, 2.5, 21.0, 4.1, matEye);
  addBox(9.2, 1.1, 1.5, 0, 22.6, 4.0, matGold);
  addBox(7.2, 2.2, 0.9, 0, 17.9, 4.0, matTeeth);
  addBox(7.8, 0.55, 1.1, 0, 18.8, 4.1, matCoral);
  addBox(7.8, 0.55, 1.1, 0, 17.0, 4.1, matCoral);

  addBox(8.6, 2.8, 6.2, 0, 25.0, 0.2, matGold);
  addBox(3.8, 3.6, 3.6, 0, 28.0, 0.2, matLime);
  addBox(2.0, 5.2, 1.4, -5.8, 26.8, 0.4, matLime, 0.42);
  addBox(2.0, 5.2, 1.4, 5.8, 26.8, 0.4, matLime, -0.42);
  addBox(1.8, 4.6, 1.4, -3.6, 28.8, 0.6, matCoral, 0.22);
  addBox(1.8, 4.6, 1.4, 3.6, 28.8, 0.6, matCoral, -0.22);

  const spear = new THREE.Group();
  spear.position.set(-7.4, 15.2, 2.2);
  spear.rotation.z = 0.22;
  const shaftGeo = new THREE.CylinderGeometry(0.42, 0.48, 24, 6);
  const shaft = new THREE.Mesh(shaftGeo, matWood);
  shaft.castShadow = true;
  spear.add(shaft);
  const tipGeo = new THREE.ConeGeometry(1.5, 4.4, 5);
  const tip = new THREE.Mesh(tipGeo, matGold);
  tip.position.y = 13.5;
  spear.add(tip);
  const f1Geo = new THREE.BoxGeometry(1.2, 3.4, 0.5);
  const f1 = new THREE.Mesh(f1Geo, matCoral);
  f1.position.set(-1.3, 10.6, 0);
  f1.rotation.z = 0.55;
  const f2 = new THREE.Mesh(f1Geo, matTeal);
  f2.position.set(1.3, 10.2, 0);
  f2.rotation.z = -0.5;
  const f3 = new THREE.Mesh(f1Geo, matLime);
  f3.position.set(0.2, 11.4, 0.6);
  f3.rotation.z = 0.15;
  spear.add(f1, f2, f3);
  g.add(spear);
  disposables.push(shaftGeo, tipGeo, f1Geo);

  g.scale.setScalar(scale);
  return g;
}

/**
 * Builds a multi-tiered sculpted mossy rock islet ringed with boulders to ground Guardian statues.
 */
function buildTerracedGuardianIslet(
  radius: number,
  height: number,
  seed: number,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const rand = createSeededRandom(seed);
  const g = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x877768, roughness: 0.94, flatShading: true });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x5ca44b, roughness: 0.9, flatShading: true });
  const coralBandMat = new THREE.MeshStandardMaterial({ color: 0xd96e54, roughness: 0.78, flatShading: true });

  const baseGeo = new THREE.DodecahedronGeometry(radius, 1);
  const bPos = baseGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const warp = 0.88 + Math.sin(x * 0.12 + seed) * 0.08 + Math.cos(z * 0.11 - seed) * 0.08;
    bPos.setXYZ(i, x * warp, y > 0 ? y * 0.36 : y * 0.92, z * warp);
  }
  const baseRockGeo = baseGeo.toNonIndexed();
  baseGeo.dispose();
  baseRockGeo.computeVertexNormals();
  const baseRock = new THREE.Mesh(baseRockGeo, rockMat);
  baseRock.position.y = -height * 0.36;
  baseRock.receiveShadow = true;
  baseRock.castShadow = true;
  g.add(baseRock);

  const terraceGeo = new THREE.CylinderGeometry(radius * 0.64, radius * 0.82, height * 0.42, 9);
  const terrace = new THREE.Mesh(terraceGeo, grassMat);
  terrace.position.y = height * 0.02;
  terrace.receiveShadow = true;
  terrace.castShadow = true;
  g.add(terrace);

  const trimGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.6, height * 0.12, 9);
  const trim = new THREE.Mesh(trimGeo, coralBandMat);
  trim.position.y = height * 0.24;
  g.add(trim);

  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    const dist = radius * (0.76 + rand() * 0.2);
    const bm = new THREE.Mesh(boulderGeo, rockMat);
    const s = radius * (0.14 + rand() * 0.1);
    bm.scale.set(s * 1.25, s * 0.82, s * 1.05);
    bm.position.set(Math.cos(ang) * dist, -height * 0.22 + (rand() - 0.5) * 2.5, Math.sin(ang) * dist);
    bm.rotation.set(rand(), rand(), rand());
    bm.receiveShadow = true;
    g.add(bm);
  }

  disposables.push(baseRockGeo, terraceGeo, trimGeo, boulderGeo, rockMat, grassMat, coralBandMat);
  return g;
}

/**
 * Creates a bowed parabolic waterfall curtain geometry so water pours naturally over cliff ledges.
 */
function createCurvedWaterfallGeometry(width: number, height: number, bowDepth: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 6, 12);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const yNorm = Math.max(0, Math.min(1, (pos.getY(i) + height * 0.5) / height)); // 0 = bottom, 1 = top lip
    // Parabolic drop curving smoothly forward (+Z) as water leaves the spillway lip
    const dropFrac = 1 - yNorm;
    const forward = bowDepth * (1 - Math.pow(yNorm, 1.85));
    const widthFlare = 1 + dropFrac * 0.16;
    pos.setX(i, pos.getX(i) * widthFlare);
    pos.setZ(i, forward);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dilates RGB from opaque pixels into transparent neighbors so alphaTest mipmaps never show dark borders.
 */
function bleedAlphaEdges(ctx: CanvasRenderingContext2D, size: number, passes = 5): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const copy = new Uint8ClampedArray(d);
  for (let pass = 0; pass < passes; pass++) {
    copy.set(d);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        if (copy[idx + 3] > 20) continue;
        let r = 0, g = 0, b = 0, count = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= size) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            if (nx < 0 || nx >= size) continue;
            const nIdx = (ny * size + nx) * 4;
            if (copy[nIdx + 3] > 20) {
              r += copy[nIdx];
              g += copy[nIdx + 1];
              b += copy[nIdx + 2];
              count++;
            }
          }
        }
        if (count > 0) {
          d[idx] = r / count;
          d[idx + 1] = g / count;
          d[idx + 2] = b / count;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates seamless furrowed tropical banyan/rain-tree bark PBR maps (albedo, Sobel normal, roughness).
 */
function createTropicalBarkPBR(maxAnisotropy: number) {
  const size = 256;
  const rand = createSeededRandom(5519);

  const ac = document.createElement('canvas');
  ac.width = size; ac.height = size;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#6c4d39';
  actx.fillRect(0, 0, size, size);

  const hc = document.createElement('canvas');
  hc.width = size; hc.height = size;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, size, size);

  const rc = document.createElement('canvas');
  rc.width = size; rc.height = size;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = 'rgb(228,228,228)';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 64; i++) {
    const x = rand() * size;
    const w = 4 + rand() * 8;
    const dark = rand() < 0.45;
    actx.strokeStyle = dark ? `rgba(54, 34, 24, ${(0.35 + rand() * 0.3).toFixed(2)})` : `rgba(136, 102, 74, ${(0.25 + rand() * 0.25).toFixed(2)})`;
    actx.lineWidth = w;
    hctx.strokeStyle = dark ? 'rgba(62,62,62,0.55)' : 'rgba(202,202,202,0.5)';
    hctx.lineWidth = w;
    rctx.strokeStyle = dark ? 'rgba(246,246,246,0.6)' : 'rgba(198,198,198,0.5)';
    rctx.lineWidth = w;

    for (const shift of [-size, 0, size]) {
      actx.beginPath(); hctx.beginPath(); rctx.beginPath();
      actx.moveTo(x + shift, 0); hctx.moveTo(x + shift, 0); rctx.moveTo(x + shift, 0);
      const sway = (rand() - 0.5) * 26;
      actx.bezierCurveTo(x + shift + sway, size * 0.35, x + shift - sway, size * 0.65, x + shift, size);
      hctx.bezierCurveTo(x + shift + sway, size * 0.35, x + shift - sway, size * 0.65, x + shift, size);
      rctx.bezierCurveTo(x + shift + sway, size * 0.35, x + shift - sway, size * 0.65, x + shift, size);
      actx.stroke(); hctx.stroke(); rctx.stroke();
    }
  }
  // Subtle mossy patches clinging to bark furrows
  for (let i = 0; i < 24; i++) {
    const mx = rand() * size;
    const my = rand() * size;
    const rad = 8 + rand() * 14;
    const grad = actx.createRadialGradient(mx, my, 1, mx, my, rad);
    grad.addColorStop(0, 'rgba(92, 148, 58, 0.35)');
    grad.addColorStop(1, 'rgba(92, 148, 58, 0)');
    actx.fillStyle = grad;
    actx.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
  }

  const aniso = Math.max(1, Math.min(16, maxAnisotropy));
  const map = new THREE.CanvasTexture(ac);
  map.wrapS = THREE.RepeatWrapping; map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;

  const normalMap = new THREE.CanvasTexture(buildNormalMapCanvas(hc, 2.2));
  normalMap.wrapS = THREE.RepeatWrapping; normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = aniso;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping; roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = aniso;

  return { map, normalMap, roughnessMap };
}

/**
 * Generates an alpha-tested botanical tropical leaf-cluster spray card with Sobel normal map
 * and RGB edge bleeding to eliminate dark mipmap borders.
 */
function createTropicalLeafCardPBR(maxAnisotropy: number) {
  const size = 256;
  const rand = createSeededRandom(7741);

  const ac = document.createElement('canvas');
  ac.width = size; ac.height = size;
  const ctx = ac.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const hc = document.createElement('canvas');
  hc.width = size; hc.height = size;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = 'rgb(120,120,120)';
  hctx.fillRect(0, 0, size, size);

  // Subtle branching twig stems radiating outward from base
  ctx.strokeStyle = '#5c412c';
  ctx.lineCap = 'round';
  for (let s = 0; s < 5; s++) {
    const ang = -Math.PI * 0.5 + (s - 2) * 0.34;
    ctx.lineWidth = 4 - Math.abs(s - 2) * 0.6;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.62);
    ctx.lineTo(size * 0.5 + Math.cos(ang) * size * 0.32, size * 0.52 + Math.sin(ang) * size * 0.32);
    ctx.stroke();
  }

  // Layered lush broad tropical leaves (deep teal-green shaded inner -> golden-lime sunlit tips)
  const leafPalette = ['#2d6b52', '#3d864e', '#58a846', '#7ac442', '#a8d644'];
  const drawLeaf = (cx: number, cy: number, ang: number, len: number, wid: number, color: string, hVal: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-len * 0.4, 0);
    ctx.quadraticCurveTo(0, -wid, len * 0.6, 0);
    ctx.quadraticCurveTo(0, wid, -len * 0.4, 0);
    ctx.closePath();
    ctx.fill();
    // Crisp central leaf vein highlight
    ctx.strokeStyle = 'rgba(255, 250, 200, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-len * 0.3, 0);
    ctx.lineTo(len * 0.48, 0);
    ctx.stroke();
    ctx.restore();

    hctx.save();
    hctx.translate(cx, cy);
    hctx.rotate(ang);
    hctx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
    hctx.beginPath();
    hctx.moveTo(-len * 0.4, 0);
    hctx.quadraticCurveTo(0, -wid, len * 0.6, 0);
    hctx.quadraticCurveTo(0, wid, -len * 0.4, 0);
    hctx.closePath();
    hctx.fill();
    hctx.restore();
  };

  for (let layer = 0; layer < 3; layer++) {
    const count = layer === 0 ? 22 : layer === 1 ? 26 : 18;
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const dist = (layer === 0 ? 0.12 : layer === 1 ? 0.2 : 0.08) * size + rand() * size * 0.24;
      const lx = size * 0.5 + Math.cos(a) * dist * 1.04;
      const ly = size * 0.5 + Math.sin(a) * dist * 0.94;
      if (lx < 18 || lx > size - 18 || ly < 18 || ly > size - 18) continue;
      const len = 30 + rand() * 24 - layer * 3;
      const wid = len * (0.34 + rand() * 0.12);
      const col = leafPalette[Math.min(leafPalette.length - 1, layer + Math.floor(rand() * 3))];
      drawLeaf(lx, ly, a + (rand() - 0.5) * 0.7, len, wid, col, 140 + layer * 34 + Math.floor(rand() * 22));
    }
  }

  bleedAlphaEdges(ctx, size, 5);

  const aniso = Math.max(1, Math.min(16, maxAnisotropy));
  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;

  const normalMap = new THREE.CanvasTexture(buildNormalMapCanvas(hc, 1.5));
  normalMap.anisotropy = aniso;

  return { map, normalMap };
}

/**
 * Generates an alpha-tested botanical grass & tropical wildflower tuft card texture.
 */
function createGrassTuftCardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const rand = createSeededRandom(8231);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const bladeColors = ['#3d8540', '#5aa844', '#7cc442', '#a8da4a'];
  for (let i = 0; i < 20; i++) {
    const bx = size * (0.18 + rand() * 0.64);
    const lean = (bx - size * 0.5) * 0.72 + (rand() - 0.5) * 26;
    const h = size * (0.48 + rand() * 0.42);
    const w = 5 + rand() * 5;
    ctx.fillStyle = bladeColors[Math.floor(rand() * bladeColors.length)];
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, size);
    ctx.quadraticCurveTo(bx + lean * 0.45, size - h * 0.55, bx + lean, size - h);
    ctx.quadraticCurveTo(bx + lean * 0.45 + w * 0.45, size - h * 0.55, bx + w * 0.5, size);
    ctx.closePath();
    ctx.fill();
  }

  // Cheerful tiny tropical blossom heads nestled at blade tips
  const blooms = ['#ff6f61', '#f472b6', '#ffd147', '#ff9ec2'];
  for (let f = 0; f < 5; f++) {
    const fx = size * (0.24 + rand() * 0.52);
    const fy = size * (0.22 + rand() * 0.36);
    const r = 5 + rand() * 3.5;
    ctx.fillStyle = blooms[f % blooms.length];
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(pa) * r * 0.7, fy + Math.sin(pa) * r * 0.7, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(fx, fy, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  bleedAlphaEdges(ctx, size, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  return tex;
}

/**
 * Builds a curved, tapered botanical limb/trunk geometry along a 3D Catmull-Rom curve.
 */
function buildTaperedBranchGeometry(
  pts: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  radSegs: number,
  tubSegs: number,
  flare = 0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(tubSegs, false);
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= tubSegs; i++) {
    const t = i / tubSegs;
    const p = curve.getPointAt(t);
    const rootFlare = flare * Math.pow(Math.max(0, 1 - t * 3.8), 2.0);
    const r = rStart + (rEnd - rStart) * t + rootFlare;
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radSegs; j++) {
      const v = j / radSegs;
      const a = v * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pos.push(
        p.x + r * (ca * N.x + sa * B.x),
        p.y + r * (ca * N.y + sa * B.y),
        p.z + r * (ca * N.z + sa * B.z)
      );
      uvs.push(v, t * 2.2);
    }
  }
  const stride = radSegs + 1;
  for (let i = 0; i < tubSegs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single merged BufferGeometry for a curved, root-flared tropical trunk + 4 surface roots + 5 forked boughs.
 * Matches Aether Circuit's organic branching silhouette and Granite Pass's 1-draw-call InstancedMesh efficiency.
 */
function buildTropicalTreeAssets(): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
  farCrossGeo: THREE.BufferGeometry;
} {
  const rng = createSeededRandom(6101);
  const trunkParts: THREE.BufferGeometry[] = [];
  const trunkTopY = 9.4;

  // Gently sweeping main trunk with organic root flare
  const leanX = 0.85;
  const leanZ = -0.55;
  const mainPts = [
    new THREE.Vector3(0, -0.8, 0),
    new THREE.Vector3(leanX * 0.25, trunkTopY * 0.34, leanZ * 0.22),
    new THREE.Vector3(leanX * 0.7, trunkTopY * 0.7, leanZ * 0.75),
    new THREE.Vector3(leanX, trunkTopY, leanZ),
  ];
  trunkParts.push(buildTaperedBranchGeometry(mainPts, 1.32, 0.56, 7, 7, 0.55));

  // Flared surface roots anchoring tree firmly into hillside slopes
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.35;
    trunkParts.push(
      buildTaperedBranchGeometry(
        [
          new THREE.Vector3(Math.cos(ang) * 0.5, 1.8, Math.sin(ang) * 0.5),
          new THREE.Vector3(Math.cos(ang) * 1.45, 0.55, Math.sin(ang) * 1.45),
          new THREE.Vector3(Math.cos(ang) * 2.55, -0.7, Math.sin(ang) * 2.55),
        ],
        0.58,
        0.16,
        5,
        3
      )
    );
  }

  // 5 spreading forked canopy boughs + anchor points for arched leaf-cluster cards
  const limbTips: THREE.Vector3[] = [];
  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const startY = trunkTopY * (0.68 + rng() * 0.2);
    const reach = 4.6 + rng() * 2.1;
    const endY = trunkTopY + 1.8 + rng() * 2.2;
    const start = new THREE.Vector3(leanX * (startY / trunkTopY), startY, leanZ * (startY / trunkTopY));
    const mid = new THREE.Vector3(
      start.x + Math.cos(ang) * reach * 0.55,
      startY + (endY - startY) * 0.62,
      start.z + Math.sin(ang) * reach * 0.55
    );
    const end = new THREE.Vector3(
      start.x + Math.cos(ang) * reach,
      endY,
      start.z + Math.sin(ang) * reach
    );
    trunkParts.push(buildTaperedBranchGeometry([start, mid, end], 0.5, 0.16, 5, 4));
    limbTips.push(end);
  }
  const apexEnd = new THREE.Vector3(leanX + 0.3, trunkTopY + 4.4, leanZ - 0.2);
  trunkParts.push(
    buildTaperedBranchGeometry([new THREE.Vector3(leanX, trunkTopY * 0.9, leanZ), apexEnd], 0.48, 0.16, 5, 3)
  );
  limbTips.push(apexEnd);

  const trunkGeo = mergeGeometries(trunkParts, false);
  for (const p of trunkParts) p.dispose();
  if (!trunkGeo) throw new Error('Failed to merge Sanctum tree trunk geometry');
  trunkGeo.computeVertexNormals();

  // Gently cupped & arched botanical foliage cards distributed across bough tips
  const makeCuppedCard = (w: number, h: number, cup: number, arch: number): THREE.BufferGeometry => {
    const g = new THREE.PlaneGeometry(w, h, 2, 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ux = pos.getX(i) / (w * 0.5);
      const uy = pos.getY(i) / (h * 0.5);
      pos.setZ(i, -(ux * ux) * cup - (uy * uy) * arch);
    }
    g.computeVertexNormals();
    return g;
  };

  const crownCenter = new THREE.Vector3(leanX, trunkTopY + 2.6, leanZ);
  const cShade = new THREE.Color('#427476'); // cool teal-violet shaded canopy belly
  const cMid = new THREE.Color('#6db846');
  const cSun = new THREE.Color('#d8e24a');
  const tmpC = new THREE.Color();
  const cardParts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scaleV = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < limbTips.length; i++) {
    const tip = limbTips[i];
    const cardsHere = i === limbTips.length - 1 ? 6 : 4;
    for (let k = 0; k < cardsHere; k++) {
      const w = 6.2 + rng() * 2.8;
      const h = 5.4 + rng() * 2.4;
      const card = makeCuppedCard(w, h, 0.85, 0.65);

      const ox = (rng() - 0.5) * 3.1;
      const oy = (k === 0 ? 0.6 : (rng() - 0.35) * 2.4);
      const oz = (rng() - 0.5) * 3.1;
      const yaw = rng() * Math.PI * 2;
      const pitch = k % 2 === 0 ? -Math.PI * 0.38 + (rng() - 0.5) * 0.35 : -0.35 + (rng() - 0.5) * 0.55;
      const roll = (rng() - 0.5) * 0.55;
      euler.set(pitch, yaw, roll);
      quat.setFromEuler(euler);
      mat4.compose(new THREE.Vector3(tip.x + ox, tip.y + oy, tip.z + oz), quat, scaleV);
      card.applyMatrix4(mat4);

      const pos = card.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(pos.count * 3);
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const hT = Math.max(0, Math.min(1, (vy - (trunkTopY - 0.6)) / 8.2));
        const radT = Math.max(0, Math.min(1, Math.hypot(vx - crownCenter.x, vz - crownCenter.z) / 8.5));
        const sunMix = Math.max(0, Math.min(1, hT * 0.78 + (1 - radT) * 0.22));
        if (sunMix < 0.48) {
          tmpC.copy(cShade).lerp(cMid, sunMix / 0.48);
        } else {
          tmpC.copy(cMid).lerp(cSun, (sunMix - 0.48) / 0.52);
        }
        cols[v * 3] = tmpC.r;
        cols[v * 3 + 1] = tmpC.g;
        cols[v * 3 + 2] = tmpC.b;
      }
      card.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      cardParts.push(card);
    }
  }

  const canopyGeo = mergeGeometries(cardParts, false);
  for (const p of cardParts) p.dispose();
  if (!canopyGeo) throw new Error('Failed to merge Sanctum tree canopy geometry');

  // Lightweight 3-plane crossed botanical impostor for distant caldera hillside forest carpet
  const crossParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(13.5, 11.5);
    p.translate(0, 10.6, 0);
    p.rotateY((i / 3) * Math.PI);
    const pos = p.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const hT = pos.getY(v) > 10.6 ? 0.85 : 0.18;
      tmpC.copy(cShade).lerp(cSun, hT);
      cols[v * 3] = tmpC.r;
      cols[v * 3 + 1] = tmpC.g;
      cols[v * 3 + 2] = tmpC.b;
    }
    p.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    crossParts.push(p);
  }
  const farCrossGeo = mergeGeometries(crossParts, false);
  for (const p of crossParts) p.dispose();
  if (!farCrossGeo) throw new Error('Failed to merge Sanctum far tree cross geometry');

  return { trunkGeo, canopyGeo, farCrossGeo };
}

/**
 * Builds a crossed 2-plane alpha-tested botanical grass & wildflower tuft geometry.
 */
function buildGrassTuftCrossGeometry(): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(2.4, 2.2);
  p1.translate(0, 1.0, 0);
  const p2 = new THREE.PlaneGeometry(2.4, 2.2);
  p2.rotateY(Math.PI * 0.5);
  p2.translate(0, 1.0, 0);
  const merged = mergeGeometries([p1, p2], false);
  p1.dispose();
  p2.dispose();
  if (!merged) throw new Error('Failed to merge Sanctum grass tuft geometry');
  return merged;
}

export function buildSanctumWorld(isMobile = false, maxAnisotropy = 4): SanctumWorldResult {
  const group = new THREE.Group();
  group.name = 'SunstoneSanctumWorld';
  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(9427);
  const frames = sampleTrackArray(240);

  const fogColor = new THREE.Color(SANCTUM_FOG_COLOR);

  const minDistToTrack = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < frames.length; i++) {
      const p = frames[i].position;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < best) best = d;
    }
    return best;
  };

  // --- 1. Faceted low-poly caldera basin harmonized with PBR grain ---
  const segs = isMobile ? 64 : 88;
  const terrIndexed = new THREE.PlaneGeometry(2450, 2450, segs, segs);
  terrIndexed.rotateX(-Math.PI * 0.5);
  const pos = terrIndexed.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeightAt(x, z);
    pos.setY(i, y);

    const tint = (Math.sin(x * 0.025 + z * 0.019) * 0.5 + 0.5) * 0.08 - 0.04;
    if (y < SANCTUM_LAGOON_WATER_Y - 1.5) {
      tmpColor.set('#288d87');
    } else if (y < SANCTUM_LAGOON_WATER_Y + 3.5) {
      tmpColor.set('#d8c48d');
    } else if (y < 32) {
      tmpColor.set('#6ab650');
    } else if (y < 128) {
      tmpColor.set('#4b9248');
    } else {
      tmpColor.set('#4e7a8f');
    }
    tmpColor.offsetHSL(0, 0, tint);
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
  }
  terrIndexed.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const terrGeo = terrIndexed.toNonIndexed();
  terrIndexed.dispose();
  terrGeo.computeVertexNormals();

  const grain = createTerrainGrainMaps();
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: grain.roughMap,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  group.add(terrMesh);
  disposables.push(terrGeo, terrMat, grain.normalMap, grain.roughMap);

  // --- 2. Organic shimmering turquoise caldera lagoon (ACES + fog matched) ---
  const lagoonGeo = new THREE.CircleGeometry(590, isMobile ? 48 : 72);
  lagoonGeo.rotateX(-Math.PI * 0.5);
  const lagoonUniforms = {
    uTime: { value: 0 },
    uFogColor: { value: fogColor.clone() },
    uFogDensity: { value: SANCTUM_FOG_DENSITY },
  };
  const lagoonMat = new THREE.ShaderMaterial({
    vertexShader: LAGOON_VERT,
    fragmentShader: LAGOON_FRAG,
    uniforms: lagoonUniforms,
    transparent: true,
  });
  const lagoonMesh = new THREE.Mesh(lagoonGeo, lagoonMat);
  lagoonMesh.position.y = SANCTUM_LAGOON_WATER_Y;
  group.add(lagoonMesh);
  disposables.push(lagoonGeo, lagoonMat);

  // --- 3. Thick carved stone support piers grounding elevated track & lagoon causeway ---
  const pierGeo = new THREE.CylinderGeometry(3.2, 4.5, 1.0, 6);
  const pierCapGeo = new THREE.BoxGeometry(10.8, 2.8, 5.4);
  const pierMat = new THREE.MeshStandardMaterial({ color: 0xb9926b, roughness: 0.88, flatShading: true });
  const pierBandMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.62, flatShading: true });

  const pierMats: THREE.Matrix4[] = [];
  const capMats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < frames.length; i += 8) {
    const f = frames[i];
    if (isInTrackGap(f.t)) continue;
    const topY = f.position.y - 2.6;
    const groundY = Math.min(terrainHeightAt(f.position.x, f.position.z) - 4, SANCTUM_LAGOON_WATER_Y - 12);
    const height = topY - groundY;
    if (height < 2.5) continue;

    const isOpen = isSanctumLagoonCausewayAt(f.t);
    const pierHalf = Math.min(6.5, f.width * 0.34);
    const offsets = isOpen ? [-pierHalf, pierHalf] : [0];
    const pierScale = isOpen ? 0.58 : 1.05;
    for (const lat of offsets) {
      const px = f.position.x + f.binormal.x * lat;
      const pz = f.position.z + f.binormal.z * lat;
      dummy.position.set(px, groundY + height * 0.5, pz);
      dummy.rotation.set(0, Math.atan2(f.tangent.x, f.tangent.z), 0);
      dummy.scale.set(pierScale, height, pierScale);
      dummy.updateMatrix();
      pierMats.push(dummy.matrix.clone());
    }
    dummy.position.set(f.position.x, topY - 0.6, f.position.z);
    dummy.rotation.set(0, Math.atan2(f.tangent.x, f.tangent.z), 0);
    dummy.scale.set(f.width / 11.5, 1, 1);
    dummy.updateMatrix();
    capMats.push(dummy.matrix.clone());
  }

  if (pierMats.length > 0) {
    const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, pierMats.length);
    for (let i = 0; i < pierMats.length; i++) pierInst.setMatrixAt(i, pierMats[i]);
    pierInst.instanceMatrix.needsUpdate = true;
    pierInst.computeBoundingSphere();
    pierInst.receiveShadow = true;
    group.add(pierInst);
  }
  if (capMats.length > 0) {
    const capInst = new THREE.InstancedMesh(pierCapGeo, pierBandMat, capMats.length);
    for (let i = 0; i < capMats.length; i++) capInst.setMatrixAt(i, capMats[i]);
    capInst.instanceMatrix.needsUpdate = true;
    capInst.computeBoundingSphere();
    group.add(capInst);
  }
  disposables.push(pierGeo, pierCapGeo, pierMat, pierBandMat);

  // --- 4. Iconic Tiki Guardian Statues grounded on sculpted terraced rock islets ---
  const aqFrame = sampleTrackAt(0.22);
  const heroGuardian = buildTikiGuardianStatue(1.65, disposables);
  const gDist = 48;
  const gx = aqFrame.position.x - aqFrame.binormal.x * gDist;
  const gz = aqFrame.position.z - aqFrame.binormal.z * gDist;
  const heroBaseY = Math.max(SANCTUM_LAGOON_WATER_Y + 8, aqFrame.position.y - 38);
  heroGuardian.position.set(gx, heroBaseY, gz);
  heroGuardian.lookAt(aqFrame.position.x, aqFrame.position.y + 8, aqFrame.position.z);
  group.add(heroGuardian);

  const heroIslet = buildTerracedGuardianIslet(38, 36, 4011, disposables);
  heroIslet.position.set(gx, heroBaseY - 9, gz);
  group.add(heroIslet);

  const swFrame = sampleTrackAt(0.84);
  const sideGuardian = buildTikiGuardianStatue(1.08, disposables);
  const sx = swFrame.position.x + swFrame.binormal.x * 38;
  const sz = swFrame.position.z + swFrame.binormal.z * 38;
  const sideBaseY = Math.max(SANCTUM_LAGOON_WATER_Y + 6, swFrame.position.y - 16);
  sideGuardian.position.set(sx, sideBaseY, sz);
  sideGuardian.lookAt(swFrame.position.x, swFrame.position.y + 4, swFrame.position.z);
  group.add(sideGuardian);

  const sideIslet = buildTerracedGuardianIslet(26, 26, 4029, disposables);
  sideIslet.position.set(sx, sideBaseY - 6.5, sz);
  group.add(sideIslet);

  // --- 5. Twin Sculpted Cliff Gorge Waterfalls with Curved Multi-Layer Cascades ---
  const wfUniformsMain = {
    uTime: { value: 0 },
    uSpeed: { value: 2.15 },
    uAlpha: { value: 0.84 },
    uFogColor: { value: fogColor.clone() },
    uFogDensity: { value: SANCTUM_FOG_DENSITY },
  };
  const wfUniformsSpray = {
    uTime: { value: 0 },
    uSpeed: { value: 3.15 },
    uAlpha: { value: 0.42 },
    uFogColor: { value: fogColor.clone() },
    uFogDensity: { value: SANCTUM_FOG_DENSITY },
  };
  const wfMatMain = new THREE.ShaderMaterial({
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    uniforms: wfUniformsMain,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wfMatSpray = new THREE.ShaderMaterial({
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    uniforms: wfUniformsSpray,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const foamRingGeo = new THREE.RingGeometry(10, 28, 24);
  foamRingGeo.rotateX(-Math.PI * 0.5);
  const foamRingMat = new THREE.MeshBasicMaterial({
    color: 0xeefbff,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const foamRings: THREE.Mesh[] = [];

  const rockMatDark = new THREE.MeshStandardMaterial({ color: 0x6f6764, roughness: 0.96, flatShading: true });
  const rockMatMoss = new THREE.MeshStandardMaterial({ color: 0x5ca44b, roughness: 0.9, flatShading: true });
  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);

  const wfSpecs = [
    { x: -102, z: -182, h: 98, w: 34, rotY: 0.25 },
    { x: 162, z: -135, h: 112, w: 38, rotY: -0.78 },
  ];
  for (let wIdx = 0; wIdx < wfSpecs.length; wIdx++) {
    const wf = wfSpecs[wIdx];
    const wfGroup = new THREE.Group();
    wfGroup.position.set(wf.x, SANCTUM_LAGOON_WATER_Y, wf.z);
    wfGroup.rotation.y = wf.rotY;

    // Multi-buttress sculpted cliff gorge flanking the cascade
    const flankOffsets: Array<[number, number, number, number, number]> = [
      [0, wf.h * 0.48, -22, wf.w * 0.95, wf.h * 1.12],
      [-wf.w * 0.68, wf.h * 0.44, -10, wf.w * 0.58, wf.h * 0.98],
      [wf.w * 0.68, wf.h * 0.42, -10, wf.w * 0.56, wf.h * 0.94],
    ];
    for (let f = 0; f < flankOffsets.length; f++) {
      const [fx, fy, fz, fr, fh] = flankOffsets[f];
      const cragGeo = new THREE.DodecahedronGeometry(1, 1);
      const cp = cragGeo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < cp.count; k++) {
        const vx = cp.getX(k);
        const vy = cp.getY(k);
        const vz = cp.getZ(k);
        const jagged = 0.85 + Math.sin(vx * 3.1 + f + wIdx) * 0.14 + Math.cos(vz * 2.8 - f) * 0.1;
        cp.setXYZ(k, vx * jagged, vy, vz * jagged);
      }
      const crag = cragGeo.toNonIndexed();
      cragGeo.dispose();
      crag.computeVertexNormals();
      const mesh = new THREE.Mesh(crag, rockMatDark);
      mesh.position.set(fx, fy - 4, fz);
      mesh.scale.set(fr * 0.72, fh * 0.62, 22);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      wfGroup.add(mesh);

      const cap = new THREE.Mesh(boulderGeo, rockMatMoss);
      cap.position.set(fx, fy + fh * 0.52 - 4, fz);
      cap.scale.set(fr * 0.58, 7.5, 16);
      wfGroup.add(cap);
      disposables.push(crag);
    }

    // Curved bowing primary cascade curtain + outer spray veil
    const sheetGeo = createCurvedWaterfallGeometry(wf.w, wf.h, 14);
    const sheet = new THREE.Mesh(sheetGeo, wfMatMain);
    sheet.position.set(0, wf.h * 0.5, -2);
    wfGroup.add(sheet);

    const sprayGeo = createCurvedWaterfallGeometry(wf.w * 0.92, wf.h * 0.96, 17.5);
    const spray = new THREE.Mesh(sprayGeo, wfMatSpray);
    spray.position.set(0, wf.h * 0.48, -1.2);
    wfGroup.add(spray);
    disposables.push(sheetGeo, sprayGeo);

    // Shoreline splash boulders grounding the waterfall foot in the lagoon
    for (let b = 0; b < 6; b++) {
      const bm = new THREE.Mesh(boulderGeo, rockMatDark);
      const bx = (b / 5 - 0.5) * wf.w * 1.45;
      const bz = 9 + (b % 2 === 0 ? 5 : 2);
      const bs = 4.2 + rand() * 3.8;
      bm.scale.set(bs * 1.3, bs * 0.72, bs);
      bm.position.set(bx, 1.0, bz);
      bm.rotation.set(rand(), rand(), rand());
      wfGroup.add(bm);
    }

    // Two concentric pulsing foam rings on the lagoon surface
    const ring = new THREE.Mesh(foamRingGeo, foamRingMat);
    ring.position.set(0, 0.35, 12);
    wfGroup.add(ring);
    foamRings.push(ring);

    const ringOuter = new THREE.Mesh(foamRingGeo, foamRingMat);
    ringOuter.position.set(0, 0.28, 12);
    ringOuter.scale.setScalar(1.38);
    wfGroup.add(ringOuter);
    foamRings.push(ringOuter);

    group.add(wfGroup);
  }
  disposables.push(wfMatMain, wfMatSpray, foamRingGeo, foamRingMat, rockMatDark, rockMatMoss, boulderGeo);

  // --- 6. Botanical Branching Trees (PBR bark + cupped alphaTest leaf cards + far forest LOD carpet) ---
  const barkPbr = createTropicalBarkPBR(maxAnisotropy);
  const leafPbr = createTropicalLeafCardPBR(maxAnisotropy);
  const treeAssets = buildTropicalTreeAssets();
  disposables.push(
    barkPbr.map, barkPbr.normalMap, barkPbr.roughnessMap,
    leafPbr.map, leafPbr.normalMap,
    treeAssets.trunkGeo, treeAssets.canopyGeo, treeAssets.farCrossGeo
  );

  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 0.94,
    metalness: 0.0,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    map: leafPbr.map,
    normalMap: leafPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  });
  const farCanopyMat = new THREE.MeshStandardMaterial({
    map: leafPbr.map,
    vertexColors: true,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });

  const treeSpots: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];

  // Roadside framing hero trees strictly grounded on terrain below roadbed
  for (let i = 0; i < frames.length; i += 6) {
    const f = frames[i];
    if (isSanctumLagoonCausewayAt(f.t)) continue;
    for (const side of [-1, 1] as const) {
      if (rand() > 0.65) continue;
      const dist = f.width * 0.5 + 16 + rand() * 20;
      const tx = f.position.x + f.binormal.x * side * dist;
      const tz = f.position.z + f.binormal.z * side * dist;
      if (minDistToTrack(tx, tz) < f.width * 0.5 + 12) continue;
      const ty = terrainHeightAt(tx, tz);
      if (ty < SANCTUM_LAGOON_WATER_Y + 0.8 || ty > f.position.y - 3.5) continue;
      treeSpots.push({ x: tx, y: ty - 0.5, z: tz, s: 0.9 + rand() * 0.62, rot: rand() * Math.PI * 2, tint: 0.9 + rand() * 0.22 });
    }
  }

  // Midground forested caldera rim (detailed branching + leaf cards)
  const midTreeTarget = isMobile ? 64 : 118;
  for (let attempt = 0; attempt < midTreeTarget * 3 && treeSpots.length < midTreeTarget + 28; attempt++) {
    const a = rand() * Math.PI * 2;
    const rad = 385 + rand() * 270;
    const tx = Math.cos(a) * rad;
    const tz = Math.sin(a) * rad;
    const ty = terrainHeightAt(tx, tz);
    if (ty < SANCTUM_LAGOON_WATER_Y + 3.2 || minDistToTrack(tx, tz) < 30) continue;
    treeSpots.push({ x: tx, y: ty - 0.9, z: tz, s: 1.1 + rand() * 0.95, rot: rand() * Math.PI * 2, tint: 0.86 + rand() * 0.26 });
  }

  // Hero trees framing the primary Tiki Guardian islet
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2 + 0.25;
    treeSpots.push({
      x: gx + Math.cos(ang) * 21,
      y: heroBaseY - 1.5,
      z: gz + Math.sin(ang) * 21,
      s: 1.15 + rand() * 0.45,
      rot: ang,
      tint: 0.94 + rand() * 0.16,
    });
  }

  const tc = treeSpots.length;
  const trunkInst = new THREE.InstancedMesh(treeAssets.trunkGeo, trunkMat, tc);
  const canopyInst = new THREE.InstancedMesh(treeAssets.canopyGeo, canopyMat, tc);
  const instTint = new THREE.Color();

  for (let i = 0; i < tc; i++) {
    const t = treeSpots[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set((rand() - 0.5) * 0.06, t.rot, (rand() - 0.5) * 0.06);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    canopyInst.setMatrixAt(i, dummy.matrix);

    instTint.setScalar(0.9 + ((i * 29) % 17) * 0.014);
    trunkInst.setColorAt(i, instTint);
    instTint.setRGB(t.tint, t.tint * 1.02, t.tint * 0.94);
    canopyInst.setColorAt(i, instTint);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (trunkInst.instanceColor) trunkInst.instanceColor.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  canopyInst.castShadow = false;
  canopyInst.receiveShadow = true;
  group.add(trunkInst, canopyInst);

  // Far hillside forest carpet (lightweight 3-plane crossed impostors matching Granite Pass LOD method)
  const farSpots: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
  const farTarget = isMobile ? 120 : 260;
  for (let attempt = 0; attempt < farTarget * 3 && farSpots.length < farTarget; attempt++) {
    const a = rand() * Math.PI * 2;
    const rad = 520 + rand() * 440;
    const tx = Math.cos(a) * rad;
    const tz = Math.sin(a) * rad;
    const ty = terrainHeightAt(tx, tz);
    if (ty < SANCTUM_LAGOON_WATER_Y + 6 || minDistToTrack(tx, tz) < 36) continue;
    farSpots.push({ x: tx, y: ty - 2.0, z: tz, s: 1.2 + rand() * 1.15, rot: rand() * Math.PI * 2, tint: 0.78 + rand() * 0.28 });
  }
  if (farSpots.length > 0) {
    const farInst = new THREE.InstancedMesh(treeAssets.farCrossGeo, farCanopyMat, farSpots.length);
    for (let i = 0; i < farSpots.length; i++) {
      const sp = farSpots[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, sp.rot, 0);
      dummy.scale.setScalar(sp.s);
      dummy.updateMatrix();
      farInst.setMatrixAt(i, dummy.matrix);
      instTint.setRGB(sp.tint * 0.96, sp.tint * 1.02, sp.tint * 0.98);
      farInst.setColorAt(i, instTint);
    }
    farInst.instanceMatrix.needsUpdate = true;
    if (farInst.instanceColor) farInst.instanceColor.needsUpdate = true;
    farInst.computeBoundingSphere();
    farInst.receiveShadow = false;
    farInst.castShadow = false;
    group.add(farInst);
  }
  disposables.push(trunkMat, canopyMat, farCanopyMat);

  // --- 7. Multi-Part Stepped Temple Archways marking Canopy Ridge & Final Plaza dive ---
  const reliefTex = createReliefPanelTexture();
  const reliefMat = new THREE.MeshStandardMaterial({
    map: reliefTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const archStoneMat = new THREE.MeshStandardMaterial({ color: 0xd9b68a, roughness: 0.86, flatShading: true });
  const archTealMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.62, flatShading: true });
  const archCoralMat = new THREE.MeshStandardMaterial({ color: 0xef5f4a, roughness: 0.66, flatShading: true });
  const archGoldMat = new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.36, metalness: 0.38, flatShading: true });
  const archMossMat = new THREE.MeshStandardMaterial({ color: 0x72b94c, roughness: 0.88, flatShading: true });
  const flameHaloTex = createFlameHaloTexture();
  const flameHaloMat = new THREE.SpriteMaterial({
    map: flameHaloTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.78,
  });
  const brazierFlameGeo = new THREE.OctahedronGeometry(0.62, 0);
  const brazierFlameMat = new THREE.MeshStandardMaterial({
    color: 0xffd359,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.25,
    roughness: 0.35,
    flatShading: true,
  });
  const brazierFlames: Array<{ mesh: THREE.Mesh; halo: THREE.Sprite; baseY: number; phase: number }> = [];
  let brazierIdx = 0;

  disposables.push(reliefTex, reliefMat, archStoneMat, archTealMat, archCoralMat, archGoldMat, archMossMat, flameHaloTex, flameHaloMat, brazierFlameGeo, brazierFlameMat);

  for (const archT of [0.36, 0.89]) {
    const af = sampleTrackAt(archT);
    const ag = new THREE.Group();
    ag.position.set(af.position.x, af.position.y, af.position.z);
    ag.quaternion.setFromRotationMatrix(frameBasis(af));

    const span = af.width * 0.5 + 1.85;
    const isTeal = archT < 0.5;
    const accentMat = isTeal ? archTealMat : archCoralMat;
    const trimMat = isTeal ? archCoralMat : archTealMat;

    const plinthGeo = new THREE.BoxGeometry(3.8, 1.9, 4.0);
    const colGeo = new THREE.BoxGeometry(2.5, 11.4, 2.8);
    const bandGeo = new THREE.BoxGeometry(3.15, 0.85, 3.35);
    const lintelGeo = new THREE.BoxGeometry(span * 2 + 6.2, 2.75, 3.6);
    const reliefBandGeo = new THREE.BoxGeometry(span * 2 + 1.4, 2.1, 3.85);
    const eaveGeo = new THREE.BoxGeometry(span * 2 + 8.6, 1.05, 4.9);
    const capGeo = new THREE.BoxGeometry(span * 1.45, 1.2, 4.4);
    const finialGeo = new THREE.ConeGeometry(0.95, 2.6, 4);

    for (const side of [-1, 1] as const) {
      const px = side * span;
      const plinth = new THREE.Mesh(plinthGeo, archStoneMat);
      plinth.position.set(px, 0.95, 0);
      const col = new THREE.Mesh(colGeo, archStoneMat);
      col.position.set(px, 7.6, 0);
      const bandLow = new THREE.Mesh(bandGeo, accentMat);
      bandLow.position.set(px, 4.2, 0);
      const bandTop = new THREE.Mesh(bandGeo, archGoldMat);
      bandTop.position.set(px, 11.6, 0);
      const finial = new THREE.Mesh(finialGeo, archGoldMat);
      finial.position.set(px * 1.12, 16.5, 0);
      finial.rotation.y = Math.PI * 0.25;
      plinth.castShadow = true;
      col.castShadow = true;
      finial.castShadow = true;
      ag.add(plinth, col, bandLow, bandTop, finial);
    }

    const lintel = new THREE.Mesh(lintelGeo, accentMat);
    lintel.position.set(0, 13.6, 0);
    const rBand = new THREE.Mesh(reliefBandGeo, reliefMat);
    rBand.position.set(0, 13.6, 0);
    const eave = new THREE.Mesh(eaveGeo, trimMat);
    eave.position.set(0, 15.35, 0);
    const moss = new THREE.Mesh(capGeo, archMossMat);
    moss.position.set(0, 16.4, 0);
    lintel.castShadow = true;
    eave.castShadow = true;
    ag.add(lintel, rBand, eave, moss);
    group.add(ag);
    disposables.push(plinthGeo, colGeo, bandGeo, lintelGeo, reliefBandGeo, eaveGeo, capGeo, finialGeo);
  }

  // --- 8. Colorful Diamond-Patterned Corner Arrow Signs before major turns ---
  const leftSignTex = createTurnSignTexture('left');
  const rightSignTex = createTurnSignTexture('right');
  const leftSignMat = new THREE.MeshStandardMaterial({ map: leftSignTex, roughness: 0.55 });
  const rightSignMat = new THREE.MeshStandardMaterial({ map: rightSignTex, roughness: 0.55 });
  const signBackMat = new THREE.MeshStandardMaterial({ color: 0x5c3c29, roughness: 0.85, flatShading: true });
  const signGeo = new THREE.BoxGeometry(4.8, 3.6, 0.55);
  const signPostGeo = new THREE.BoxGeometry(0.65, 3.8, 0.65);

  const turnSignTs = [0.15, 0.28, 0.405, 0.53, 0.78, 0.86];
  for (const st of turnSignTs) {
    const sf = sampleTrackAt(st);
    const turnRight = sf.curvature > 0;
    const outerSide: -1 | 1 = turnRight ? -1 : 1;
    const signG = new THREE.Group();
    const lat = outerSide * (sf.width * 0.5 + 2.8);
    signG.position.set(
      sf.position.x + sf.binormal.x * lat + sf.normal.x * 3.8,
      sf.position.y + sf.binormal.y * lat + sf.normal.y * 3.8,
      sf.position.z + sf.binormal.z * lat + sf.normal.z * 3.8
    );
    signG.quaternion.setFromRotationMatrix(frameBasis(sf));
    signG.rotateY(outerSide > 0 ? -0.35 : 0.35);

    const board = new THREE.Mesh(signGeo, [
      signBackMat,
      signBackMat,
      signBackMat,
      signBackMat,
      turnRight ? rightSignMat : leftSignMat,
      signBackMat,
    ]);
    board.castShadow = true;
    const post = new THREE.Mesh(signPostGeo, signBackMat);
    post.position.y = -2.8;
    post.castShadow = true;
    signG.add(board, post);
    group.add(signG);
  }
  disposables.push(leftSignTex, rightSignTex, leftSignMat, rightSignMat, signBackMat, signGeo, signPostGeo);

  // --- 9. Swaying Festival Banners flanking Sun Gate Plaza ---
  const bannerGeo = new THREE.PlaneGeometry(1.6, 5.4, 1, 4);
  const bannerMats = [
    new THREE.MeshStandardMaterial({ color: 0xef5f4a, roughness: 0.7, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0x29b6d1, roughness: 0.7, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.7, side: THREE.DoubleSide }),
  ];
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.24, 9.2, 5);
  const banners: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  for (let b = 0; b < 6; b++) {
    const bt = 0.015 + b * 0.013;
    if (Math.abs(bt - 0.04) < 0.008) continue;
    const bf = sampleTrackAt(bt);
    for (const side of [-1, 1] as const) {
      const lat = side * (bf.width * 0.5 + 1.8);
      const pole = new THREE.Mesh(poleGeo, signBackMat);
      pole.position.set(
        bf.position.x + bf.binormal.x * lat + bf.normal.x * 4.4,
        bf.position.y + bf.binormal.y * lat + bf.normal.y * 4.4,
        bf.position.z + bf.binormal.z * lat + bf.normal.z * 4.4
      );
      group.add(pole);
      const bm = new THREE.Mesh(bannerGeo, bannerMats[(b + (side > 0 ? 1 : 0)) % bannerMats.length]);
      bm.position.set(pole.position.x, pole.position.y + 1.5, pole.position.z);
      group.add(bm);
      banners.push({ mesh: bm, phase: b * 0.9 + side });
    }
  }
  disposables.push(bannerGeo, poleGeo, ...bannerMats);

  // --- 10. Giant Floating Lily Pads & Blooming Lotus Flowers on the lagoon ---
  const padGeo = new THREE.CircleGeometry(1, 10, 0.25, Math.PI * 1.86);
  padGeo.rotateX(-Math.PI * 0.5);
  const padMat = new THREE.MeshStandardMaterial({ color: 0x4ca94c, roughness: 0.76, flatShading: true });
  const lotusGeo = new THREE.DodecahedronGeometry(1, 0);
  const lotusMat = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.5, flatShading: true });

  const padSpots: Array<{ x: number; z: number; s: number; rot: number; hasLotus: boolean }> = [];
  for (let i = 0; i < (isMobile ? 24 : 42); i++) {
    const ang = rand() * Math.PI * 2;
    const rad = 40 + rand() * 225;
    const lx = Math.cos(ang) * rad;
    const lz = Math.sin(ang) * rad;
    if (minDistToTrack(lx, lz) < 24) continue;
    padSpots.push({ x: lx, z: lz, s: 4.5 + rand() * 6.5, rot: rand() * Math.PI * 2, hasLotus: rand() > 0.55 });
  }
  if (padSpots.length > 0) {
    const padInst = new THREE.InstancedMesh(padGeo, padMat, padSpots.length);
    const lotusSpots = padSpots.filter((p) => p.hasLotus);
    const lotusInst = new THREE.InstancedMesh(lotusGeo, lotusMat, Math.max(1, lotusSpots.length));
    for (let i = 0; i < padSpots.length; i++) {
      const p = padSpots[i];
      dummy.position.set(p.x, SANCTUM_LAGOON_WATER_Y + 0.22, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      padInst.setMatrixAt(i, dummy.matrix);
    }
    for (let i = 0; i < lotusSpots.length; i++) {
      const p = lotusSpots[i];
      dummy.position.set(p.x, SANCTUM_LAGOON_WATER_Y + 1.05, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.s * 0.28, p.s * 0.18, p.s * 0.28);
      dummy.updateMatrix();
      lotusInst.setMatrixAt(i, dummy.matrix);
    }
    padInst.instanceMatrix.needsUpdate = true;
    lotusInst.instanceMatrix.needsUpdate = true;
    padInst.computeBoundingSphere();
    lotusInst.computeBoundingSphere();
    group.add(padInst);
    if (lotusSpots.length > 0) group.add(lotusInst);
  }
  disposables.push(padGeo, padMat, lotusGeo, lotusMat);

  // --- 11. Warm Glowing Stone Lantern Braziers lining Lagoon Causeway edges ---
  const brazierBaseGeo = new THREE.BoxGeometry(1.4, 2.2, 1.4);
  const brazierSpans: Array<[number, number, number]> = [
    [0.425, 0.485, 0.02],
    [0.565, 0.755, 0.032],
  ];
  for (const [bStart, bEnd, bStep] of brazierSpans) {
    for (let t = bStart; t <= bEnd; t += bStep) {
      if (isInTrackGap(t)) continue;
      const lf = sampleTrackAt(t);
      for (const side of [-1, 1] as const) {
        const lat = side * (lf.width * 0.5 + 0.65);
        const base = new THREE.Mesh(brazierBaseGeo, archStoneMat);
        base.position.set(
          lf.position.x + lf.binormal.x * lat + lf.normal.x * 1.1,
          lf.position.y + lf.binormal.y * lat + lf.normal.y * 1.1,
          lf.position.z + lf.binormal.z * lat + lf.normal.z * 1.1
        );
        base.castShadow = true;
        base.receiveShadow = true;
        const fl = new THREE.Mesh(brazierFlameGeo, brazierFlameMat);
        fl.position.set(base.position.x, base.position.y + 1.55, base.position.z);
        const halo = new THREE.Sprite(flameHaloMat);
        halo.position.copy(fl.position);
        halo.scale.set(3.8, 3.8, 1);
        group.add(base, fl, halo);
        brazierFlames.push({ mesh: fl, halo, baseY: fl.position.y, phase: brazierIdx * 1.15 });
        brazierIdx++;
      }
    }
  }
  disposables.push(brazierBaseGeo);

  // --- 12. Carved-Relief Temple Ruin Walls with Overhanging Grass ---
  const ruinGrassMat = new THREE.MeshStandardMaterial({
    color: 0x7ec943,
    roughness: 0.84,
    flatShading: true,
  });
  const ruinTrimMat = new THREE.MeshStandardMaterial({
    color: 0x26b5ce,
    roughness: 0.66,
    flatShading: true,
  });
  const ruinBodyGeo = new THREE.BoxGeometry(2.6, 5.4, 15.5);
  const ruinBaseGeo = new THREE.BoxGeometry(3.2, 1.0, 16.0);
  const ruinCapGeo = new THREE.BoxGeometry(3.4, 1.05, 16.2);
  const ruinLipGeo = new THREE.BoxGeometry(3.8, 0.55, 15.6);

  const ruinSpans: Array<{ start: number; end: number; step: number; side: -1 | 1 }> = [
    { start: 0.11, end: 0.19, step: 0.025, side: -1 },
    { start: 0.25, end: 0.34, step: 0.026, side: -1 },
    { start: 0.365, end: 0.405, step: 0.02, side: -1 },
    { start: 0.80, end: 0.88, step: 0.026, side: -1 },
  ];
  for (const span of ruinSpans) {
    for (let rt = span.start; rt <= span.end; rt += span.step) {
      const rf = sampleTrackAt(rt);
      const lat = span.side * (rf.width * 0.5 + 5.8);
      const rx = rf.position.x + rf.binormal.x * lat;
      const ry = rf.position.y + rf.binormal.y * lat;
      const rz = rf.position.z + rf.binormal.z * lat;
      let tooClose = false;
      for (let i = 0; i < frames.length; i += 2) {
        const dt = Math.min(Math.abs(frames[i].t - rt), 1 - Math.abs(frames[i].t - rt));
        if (dt < 0.04) continue;
        const p = frames[i].position;
        if (Math.hypot(rx - p.x, rz - p.z) < rf.width * 0.72) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const rg = new THREE.Group();
      rg.position.set(rx, ry - 0.3, rz);
      rg.quaternion.setFromRotationMatrix(frameBasis(rf));

      const base = new THREE.Mesh(ruinBaseGeo, ruinTrimMat);
      base.position.y = 0.5;
      base.receiveShadow = true;
      const body = new THREE.Mesh(ruinBodyGeo, reliefMat);
      body.position.y = 3.2;
      body.castShadow = true;
      body.receiveShadow = true;
      const cap = new THREE.Mesh(ruinCapGeo, ruinGrassMat);
      cap.position.y = 6.2;
      cap.castShadow = true;
      cap.receiveShadow = true;
      const overhang = new THREE.Mesh(ruinLipGeo, ruinGrassMat);
      overhang.position.set(-span.side * 0.42, 5.75, 0);
      overhang.rotation.z = span.side * 0.14;
      rg.add(base, body, cap, overhang);
      group.add(rg);
    }
  }
  disposables.push(ruinGrassMat, ruinTrimMat, ruinBodyGeo, ruinBaseGeo, ruinCapGeo, ruinLipGeo);

  // --- 13. Crossed Botanical Grass & Wildflower Tuft Cards (skipping aqueduct trough!) ---
  const grassTuftTex = createGrassTuftCardTexture(maxAnisotropy);
  const grassTuftGeo = buildGrassTuftCrossGeometry();
  const grassTuftMat = new THREE.MeshStandardMaterial({
    map: grassTuftTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
  });

  const tuftSpots: Array<{ x: number; y: number; z: number; s: number; rot: number; tilt: number; tint: number }> = [];
  const floraStride = isMobile ? 4 : 2;

  for (let i = 0; i < frames.length; i += floraStride) {
    const f = frames[i];
    if (isInTrackGap(f.t) || isSanctumLagoonCausewayAt(f.t)) continue;
    for (const side of [-1, 1] as const) {
      // Never spawn grass or flowers inside the Sector 2 right-hand stone aqueduct trough
      if (side === 1 && f.t >= SANCTUM_AQUEDUCT_T_START - 0.005 && f.t <= SANCTUM_AQUEDUCT_T_END + 0.005) {
        continue;
      }
      if (rand() > 0.68) continue;
      const lat = side * (f.width * 0.5 + 1.45 + rand() * 1.15);
      const gxPos = f.position.x + f.binormal.x * lat + f.normal.x * 0.25;
      const gyPos = f.position.y + f.binormal.y * lat + f.normal.y * 0.25;
      const gzPos = f.position.z + f.binormal.z * lat + f.normal.z * 0.25;
      tuftSpots.push({
        x: gxPos,
        y: gyPos,
        z: gzPos,
        s: 0.82 + rand() * 0.58,
        rot: rand() * Math.PI * 2,
        tilt: (rand() - 0.5) * 0.14,
        tint: 0.9 + rand() * 0.22,
      });
    }
  }
  if (tuftSpots.length > 0) {
    const tuftInst = new THREE.InstancedMesh(grassTuftGeo, grassTuftMat, tuftSpots.length);
    for (let i = 0; i < tuftSpots.length; i++) {
      const sp = tuftSpots[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(sp.tilt, sp.rot, sp.tilt * 0.6);
      dummy.scale.set(sp.s, sp.s * 1.08, sp.s);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setRGB(sp.tint * 0.98, sp.tint * 1.02, sp.tint * 0.94);
      tuftInst.setColorAt(i, tmpColor);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
    tuftInst.computeBoundingSphere();
    group.add(tuftInst);
  }
  disposables.push(grassTuftTex, grassTuftGeo, grassTuftMat);

  // --- 14. Rising Waterfall Splash Mist Plumes ---
  const mistTex = createMistTexture();
  const mistPlumes: Array<{
    sprite: THREE.Sprite;
    baseX: number;
    baseY: number;
    baseZ: number;
    phase: number;
    baseScale: number;
    mat: THREE.SpriteMaterial;
  }> = [];
  for (let w = 0; w < wfSpecs.length; w++) {
    const wf = wfSpecs[w];
    const count = isMobile ? 4 : 6;
    for (let p = 0; p < count; p++) {
      const mat = new THREE.SpriteMaterial({
        map: mistTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.44,
      });
      const sprite = new THREE.Sprite(mat);
      const spread = (p / Math.max(1, count - 1) - 0.5) * wf.w * 0.9;
      const baseX = wf.x + Math.cos(wf.rotY) * spread + Math.sin(wf.rotY) * (10 + rand() * 9);
      const baseZ = wf.z - Math.sin(wf.rotY) * spread + Math.cos(wf.rotY) * (10 + rand() * 9);
      const baseY = SANCTUM_LAGOON_WATER_Y + 5;
      const baseScale = 24 + rand() * 16;
      sprite.position.set(baseX, baseY, baseZ);
      sprite.scale.set(baseScale, baseScale * 0.72, 1);
      group.add(sprite);
      mistPlumes.push({ sprite, baseX, baseY, baseZ, phase: rand() * Math.PI * 2, baseScale, mat });
      disposables.push(mat);
    }
  }
  disposables.push(mistTex);

  // --- 15. Circling Stylized Tropical Birds ---
  const wingGeo = new THREE.BoxGeometry(3.2, 0.22, 1.15);
  wingGeo.translate(1.5, 0, 0);
  const birdMat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    roughness: 0.5,
    flatShading: true,
  });
  const birdCount = isMobile ? 8 : 13;
  const birds: Array<{
    root: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    cx: number;
    cz: number;
    rx: number;
    rz: number;
    y: number;
    speed: number;
    phase: number;
    flapSpeed: number;
  }> = [];
  for (let i = 0; i < birdCount; i++) {
    const root = new THREE.Group();
    const lw = new THREE.Mesh(wingGeo, birdMat);
    const rw = new THREE.Mesh(wingGeo, birdMat);
    rw.rotation.y = Math.PI;
    root.add(lw, rw);
    const s = 0.75 + rand() * 0.65;
    root.scale.setScalar(s);
    group.add(root);

    const aroundGuardian = i < 5;
    birds.push({
      root,
      leftWing: lw,
      rightWing: rw,
      cx: aroundGuardian ? gx : (rand() - 0.5) * 140,
      cz: aroundGuardian ? gz : (rand() - 0.5) * 140,
      rx: aroundGuardian ? 42 + rand() * 34 : 95 + rand() * 140,
      rz: aroundGuardian ? 36 + rand() * 32 : 85 + rand() * 125,
      y: aroundGuardian ? heroBaseY + 62 + rand() * 28 : 58 + rand() * 58,
      speed: (0.14 + rand() * 0.14) * (i % 2 === 0 ? 1 : -1),
      phase: rand() * Math.PI * 2,
      flapSpeed: 4.5 + rand() * 3.0,
    });
  }
  disposables.push(wingGeo, birdMat);

  // --- 16. Drifting Sunlit Golden Pollen Motes ---
  const pollenCount = isMobile ? 110 : 220;
  const pollenPos = new Float32Array(pollenCount * 3);
  const pollenPhase = new Float32Array(pollenCount);
  const pollenSize = new Float32Array(pollenCount);
  for (let i = 0; i < pollenCount; i++) {
    if (i < pollenCount * 0.65) {
      const pf = frames[Math.floor(rand() * frames.length)];
      const lat = (rand() - 0.5) * (pf.width + 44);
      pollenPos[i * 3] = pf.position.x + pf.binormal.x * lat;
      pollenPos[i * 3 + 1] = pf.position.y + 2 + rand() * 22;
      pollenPos[i * 3 + 2] = pf.position.z + pf.binormal.z * lat;
    } else {
      const ang = rand() * Math.PI * 2;
      const rad = 30 + rand() * 260;
      pollenPos[i * 3] = Math.cos(ang) * rad;
      pollenPos[i * 3 + 1] = SANCTUM_LAGOON_WATER_Y + 6 + rand() * 68;
      pollenPos[i * 3 + 2] = Math.sin(ang) * rad;
    }
    pollenPhase[i] = rand() * Math.PI * 2;
    pollenSize[i] = 1.6 + rand() * 2.2;
  }
  const pollenGeo = new THREE.BufferGeometry();
  pollenGeo.setAttribute('position', new THREE.BufferAttribute(pollenPos, 3));
  pollenGeo.setAttribute('aPhase', new THREE.BufferAttribute(pollenPhase, 1));
  pollenGeo.setAttribute('aSize', new THREE.BufferAttribute(pollenSize, 1));
  const pollenUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2) },
  };
  const pollenMat = new THREE.ShaderMaterial({
    vertexShader: POLLEN_VERT,
    fragmentShader: POLLEN_FRAG,
    uniforms: pollenUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pollenPoints = new THREE.Points(pollenGeo, pollenMat);
  pollenPoints.frustumCulled = false;
  group.add(pollenPoints);
  disposables.push(pollenGeo, pollenMat);

  return {
    group,
    update: (time: number) => {
      lagoonUniforms.uTime.value = time;
      wfUniformsMain.uTime.value = time;
      wfUniformsSpray.uTime.value = time;
      pollenUniforms.uTime.value = time;

      for (let i = 0; i < foamRings.length; i++) {
        const baseScale = i % 2 === 0 ? 1.0 : 1.38;
        const pulse = baseScale * (1 + Math.sin(time * 2.2 + i * 1.4) * 0.09);
        foamRings[i].scale.set(pulse, 1, pulse);
      }
      for (let i = 0; i < banners.length; i++) {
        banners[i].mesh.rotation.y = Math.sin(time * 2.6 + banners[i].phase) * 0.22;
      }
      for (let i = 0; i < brazierFlames.length; i++) {
        const bf = brazierFlames[i];
        const flick = 0.88 + Math.sin(time * 10.5 + bf.phase) * 0.13 + Math.sin(time * 18.2 + bf.phase * 1.9) * 0.07;
        bf.mesh.scale.set(flick * 0.94, 1.0 + (flick - 0.88) * 1.4, flick * 0.94);
        bf.mesh.position.y = bf.baseY + (flick - 0.95) * 0.25;
        bf.mesh.rotation.y = time * 2.2 + bf.phase;
        const hs = 3.8 * flick;
        bf.halo.scale.set(hs, hs, 1);
      }
      for (let i = 0; i < mistPlumes.length; i++) {
        const mp = mistPlumes[i];
        const cycle = (time * 0.24 + mp.phase / (Math.PI * 2)) % 1;
        mp.sprite.position.set(
          mp.baseX + Math.sin(time * 0.7 + mp.phase) * 3.5,
          mp.baseY + cycle * 28,
          mp.baseZ + Math.cos(time * 0.6 + mp.phase) * 3.5
        );
        const s = mp.baseScale * (0.72 + cycle * 0.78);
        mp.sprite.scale.set(s, s * 0.72, 1);
        mp.mat.opacity = Math.sin(cycle * Math.PI) * 0.44;
      }
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const ang = b.phase + time * b.speed;
        const nextAng = ang + (b.speed > 0 ? 0.05 : -0.05);
        const bx = b.cx + Math.cos(ang) * b.rx;
        const bz = b.cz + Math.sin(ang) * b.rz;
        const by = b.y + Math.sin(time * 0.9 + b.phase * 2) * 3.4;
        b.root.position.set(bx, by, bz);
        const nx = b.cx + Math.cos(nextAng) * b.rx;
        const nz = b.cz + Math.sin(nextAng) * b.rz;
        b.root.rotation.set(0, Math.atan2(nx - bx, nz - bz), Math.sin(time * 1.1 + b.phase) * 0.16);
        const flap = Math.sin(time * b.flapSpeed + b.phase * 3) * 0.52;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = flap;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
