import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';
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
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const LAGOON_FRAG = `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;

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
    vec2 p = vWorldPos.xz * 0.038;
    float n1 = noise(p + vec2(uTime * 0.12, -uTime * 0.08));
    float n2 = noise(p * 2.15 + vec2(-uTime * 0.16, uTime * 0.11));
    float n3 = noise(p * 4.2 + vec2(uTime * 0.09, uTime * 0.14));
    float wave = n1 * 0.5 + n2 * 0.34 + n3 * 0.16;

    float shimmer = smoothstep(0.64, 0.86, wave);
    float sparkle = smoothstep(0.76, 0.9, n2 * 0.55 + n3 * 0.45);
    float dist = length(vWorldPos.xz) / 460.0;
    float shoreFoam = smoothstep(0.74, 0.92, dist + (n1 - 0.5) * 0.14);

    vec3 deepTeal = vec3(0.05, 0.48, 0.74);
    vec3 centerAqua = vec3(0.14, 0.78, 0.88);
    vec3 shallowMint = vec3(0.28, 0.88, 0.92);

    vec3 col = mix(centerAqua, deepTeal, smoothstep(0.08, 0.82, dist));
    col = mix(col, shallowMint, shimmer * 0.42);
    col = mix(col, vec3(0.92, 0.99, 1.0), max(sparkle * 0.24, shoreFoam * 0.38));

    gl_FragColor = vec4(col, 0.94);
  }
`;

const WATERFALL_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATERFALL_FRAG = `
  uniform float uTime;
  varying vec2 vUv;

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
    float s1 = noise(vec2(vUv.x * 7.0, vUv.y * 5.0 + uTime * 2.2));
    float s2 = noise(vec2(vUv.x * 15.0 + 3.1, vUv.y * 9.0 + uTime * 3.4));
    float foam = smoothstep(0.55, 0.86, s1 * 0.6 + s2 * 0.4);
    float topFoam = smoothstep(0.84, 1.0, vUv.y);
    float botFoam = smoothstep(0.22, 0.0, vUv.y);
    float sideFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

    vec3 aqua = vec3(0.16, 0.78, 0.94);
    vec3 white = vec3(0.95, 0.99, 1.0);
    vec3 col = mix(aqua, white, max(foam * 0.68, max(topFoam * 0.82, botFoam * 0.9)));
    gl_FragColor = vec4(col, sideFade * (0.8 + botFoam * 0.18));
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
    vec3 col = mix(vec3(1.0, 0.88, 0.48), vec3(1.0, 0.99, 0.86), soft);
    gl_FragColor = vec4(col, soft * vTwinkle * 0.72);
  }
`;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function terrainHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const shoreWarp =
    Math.sin(Math.atan2(z, x) * 3.0) * 38 + Math.cos(Math.atan2(z, x) * 5.0 + 1.1) * 22;
  const effR = r + shoreWarp;
  const bedToBank = smoothstep(260, 490, effR);
  const outerHills = smoothstep(430, 1080, effR);
  const ridgeWave =
    Math.sin(x * 0.0075) * Math.cos(z * 0.0068) * 28 + Math.sin(effR * 0.011 + 0.5) * 16;
  return (
    SANCTUM_LAGOON_WATER_Y -
    14 +
    bedToBank * 20 +
    outerHills * outerHills * 225 +
    ridgeWave * smoothstep(400, 680, effR)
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
 * Generates a colorful diamond-striped corner arrow sign canvas matching the concept art.
 */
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

  // Dark espresso inner screen
  ctx.fillStyle = '#3b2a24';
  ctx.fillRect(22, 22, c.width - 44, c.height - 44);

  // Crisp glowing cream bent turn arrow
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

/**
 * Generates a stylized carved sandstone temple relief panel matching the reference art's outer walls.
 */
function createReliefPanelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Sun-bleached limestone slab base
  ctx.fillStyle = '#e7d0a8';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle carved border frame
  ctx.fillStyle = '#c59e72';
  ctx.fillRect(0, 0, c.width, 22);
  ctx.fillRect(0, c.height - 26, c.width, 26);
  ctx.fillRect(0, 0, 22, c.height);
  ctx.fillRect(c.width - 22, 0, 22, c.height);

  // Coral terracotta bottom band + turquoise accent dashes
  ctx.fillStyle = '#dd6c52';
  ctx.fillRect(0, c.height - 24, c.width, 24);
  for (let x = 16; x < c.width - 16; x += 48) {
    ctx.fillStyle = (x / 48) % 2 === 0 ? '#29b6d1' : '#f4c145';
    ctx.fillRect(x, c.height - 19, 28, 12);
  }

  // Recessed cream inner relief field
  ctx.fillStyle = '#dfd0b3';
  ctx.fillRect(36, 36, c.width - 72, c.height - 74);

  // Geometric Mayan/tiki relief carvings
  ctx.strokeStyle = '#9a7854';
  ctx.fillStyle = 'rgba(138, 102, 68, 0.24)';
  ctx.lineWidth = 8;

  // Center stylized sun-mask emblem
  const cx = c.width * 0.5;
  const cy = c.height * 0.46;
  ctx.strokeRect(cx - 88, cy - 52, 176, 104);
  ctx.fillRect(cx - 56, cy - 30, 36, 30);
  ctx.fillRect(cx + 20, cy - 30, 36, 30);
  ctx.fillRect(cx - 48, cy + 16, 96, 16);
  ctx.strokeRect(cx - 48, cy + 16, 96, 16);

  // Side stepped spiral scrolls
  for (const sx of [96, c.width - 96]) {
    ctx.strokeRect(sx - 44, cy - 42, 88, 84);
    ctx.strokeRect(sx - 26, cy - 24, 52, 48);
    ctx.fillRect(sx - 10, cy - 8, 20, 16);
  }

  // Gentle sunlit top highlight
  ctx.fillStyle = 'rgba(255, 250, 232, 0.32)';
  ctx.fillRect(24, 24, c.width - 48, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft warm radial halo sprite for torch and lantern flames.
 */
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

/**
 * Generates a soft billowing mist puff texture for waterfall splash plumes.
 */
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

/**
 * Builds the iconic stylized Tiki Guardian Statue overlooking the track & lagoon.
 */
function buildTikiGuardianStatue(scale: number, disposables: Array<{ dispose: () => void }>): THREE.Group {
  const g = new THREE.Group();
  const matTeal = new THREE.MeshStandardMaterial({ color: 0x26b6c8, roughness: 0.58, flatShading: true });
  const matCoral = new THREE.MeshStandardMaterial({ color: 0xe6534b, roughness: 0.62, flatShading: true });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xf4c145, roughness: 0.45, metalness: 0.16, flatShading: true });
  const matStone = new THREE.MeshStandardMaterial({ color: 0xd9b88c, roughness: 0.85, flatShading: true });
  const matLime = new THREE.MeshStandardMaterial({ color: 0x89d143, roughness: 0.62, flatShading: true });
  const matTeeth = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.4, flatShading: true });
  const matEye = new THREE.MeshStandardMaterial({
    color: 0xfff2a6,
    emissive: 0xffd04d,
    emissiveIntensity: 0.75,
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

  // Tiered stepped stone pedestal
  addBox(18, 3.2, 16, 0, 1.6, 0, matStone);
  addBox(14.5, 2.2, 13, 0, 4.3, 0, matCoral);
  addBox(12.2, 1.4, 11, 0, 6.1, 0, matGold);

  // Feet & chunky turquoise torso
  addBox(3.4, 2.2, 4.6, -3.1, 7.9, 0.5, matTeal);
  addBox(3.4, 2.2, 4.6, 3.1, 7.9, 0.5, matTeal);
  addBox(9.8, 7.6, 7.2, 0, 12.6, 0, matTeal);
  // Gold belly belt & coral trim
  addBox(10.3, 2.1, 7.7, 0, 9.8, 0, matGold);
  addBox(3.2, 3.4, 0.8, 0, 9.6, 3.8, matCoral);

  // Arms & golden wristbands
  addBox(2.8, 6.4, 3.2, -6.2, 12.5, 0.4, matTeal, 0.14);
  addBox(3.2, 1.5, 3.5, -6.6, 10.6, 0.6, matGold);
  addBox(2.8, 6.4, 3.2, 6.2, 12.5, 0.8, matTeal, -0.18);
  addBox(3.2, 1.5, 3.5, 6.7, 10.8, 1.0, matGold);

  // Oversized expressive carved head
  addBox(10.6, 7.4, 7.8, 0, 20.1, 0.2, matTeal);
  // Coral side ear-shields / hair blocks
  addBox(2.2, 5.8, 6.4, -6.1, 19.8, 0.2, matCoral);
  addBox(2.2, 5.8, 6.4, 6.1, 19.8, 0.2, matCoral);
  // Glowing eyes + bold brow
  addBox(2.5, 2.1, 0.8, -2.5, 21.0, 4.1, matEye);
  addBox(2.5, 2.1, 0.8, 2.5, 21.0, 4.1, matEye);
  addBox(9.2, 1.1, 1.5, 0, 22.6, 4.0, matGold);
  // Big cheerful grinning mouth
  addBox(7.2, 2.2, 0.9, 0, 17.9, 4.0, matTeeth);
  addBox(7.8, 0.55, 1.1, 0, 18.8, 4.1, matCoral);
  addBox(7.8, 0.55, 1.1, 0, 17.0, 4.1, matCoral);

  // Iconic ornate headdress (gold crest + lime & coral feathers)
  addBox(8.6, 2.8, 6.2, 0, 25.0, 0.2, matGold);
  addBox(3.8, 3.6, 3.6, 0, 28.0, 0.2, matLime);
  addBox(2.0, 5.2, 1.4, -5.8, 26.8, 0.4, matLime, 0.42);
  addBox(2.0, 5.2, 1.4, 5.8, 26.8, 0.4, matLime, -0.42);
  addBox(1.8, 4.6, 1.4, -3.6, 28.8, 0.6, matCoral, 0.22);
  addBox(1.8, 4.6, 1.4, 3.6, 28.8, 0.6, matCoral, -0.22);

  // Colorful ceremonial feathered spear held diagonally across the left hand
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
 * Step 3 polished sunlit temple sanctuary world for Sunstone Sanctum:
 * - Smooth grassy caldera terrain + organic turquoise lagoon
 * - Colossal Tiki Guardian Statue hero landmark + secondary shrine statue
 * - Carved stone support piers grounding elevated track & lagoon causeway
 * - Lush golden-green canopy trees with cool violet-blue shadow undersides
 * - Twin animated lagoon waterfalls with foam rings & rising mist plumes
 * - Mossy carved-relief ruin walls, overhanging grass, temple archways & signs
 * - Curbside grass & tropical flowers, swaying banners, lily pads & lotus blooms
 * - Flickering lagoon lantern braziers, circling birds & drifting sunlit pollen motes
 */
export function buildSanctumWorld(isMobile = false): SanctumWorldResult {
  const group = new THREE.Group();
  group.name = 'SunstoneSanctumWorld';
  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(9427);
  const frames = sampleTrackArray(240);

  // Helper: check minimum XZ distance to track centerline so props never clip the road!
  const minDistToTrack = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < frames.length; i++) {
      const p = frames[i].position;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < best) best = d;
    }
    return best;
  };

  // --- 1. Smooth rolling highland caldera basin ---
  const segs = isMobile ? 72 : 104;
  const terrGeo = new THREE.PlaneGeometry(2400, 2400, segs, segs);
  terrGeo.rotateX(-Math.PI * 0.5);
  const pos = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeightAt(x, z);
    pos.setY(i, y);

    if (y < SANCTUM_LAGOON_WATER_Y - 1.5) {
      tmpColor.set('#2b938d');
    } else if (y < SANCTUM_LAGOON_WATER_Y + 3.2) {
      tmpColor.set('#d9c793');
    } else if (y < 28) {
      tmpColor.set('#6db852');
    } else if (y < 115) {
      tmpColor.set('#4c9449');
    } else {
      tmpColor.set('#4e7a90');
    }
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
  }
  terrGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();

  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: false,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  group.add(terrMesh);
  disposables.push(terrGeo, terrMat);

  // --- 2. Organic shimmering turquoise caldera lagoon ---
  const lagoonGeo = new THREE.CircleGeometry(560, isMobile ? 48 : 72);
  lagoonGeo.rotateX(-Math.PI * 0.5);
  const lagoonUniforms = { uTime: { value: 0 } };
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
  const pierGeo = new THREE.CylinderGeometry(3.2, 4.4, 1.0, 6);
  const pierCapGeo = new THREE.BoxGeometry(10.5, 2.6, 5.2);
  const pierMat = new THREE.MeshStandardMaterial({ color: 0xb9926b, roughness: 0.88, flatShading: true });
  const pierBandMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.65, flatShading: true });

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

    // Twin piers tucked neatly underneath narrow unfenced bridges, single sturdy column elsewhere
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

  // --- 4. Iconic Tiki Guardian Statue overlooking Aqueduct Curves + secondary Shrine Statue ---
  const aqFrame = sampleTrackAt(0.22);
  const heroGuardian = buildTikiGuardianStatue(1.55, disposables);
  const gDist = 42;
  const gx = aqFrame.position.x - aqFrame.binormal.x * gDist;
  const gz = aqFrame.position.z - aqFrame.binormal.z * gDist;
  heroGuardian.position.set(gx, aqFrame.position.y - 24, gz);
  heroGuardian.lookAt(aqFrame.position.x, aqFrame.position.y + 8, aqFrame.position.z);
  group.add(heroGuardian);

  // Raise a clean rocky grassy island pedestal under the Hero Guardian so it rises heroically from the lagoon
  const islGeo = new THREE.CylinderGeometry(28, 46, 26, 9);
  const islMat = new THREE.MeshStandardMaterial({ color: 0x5ca44b, roughness: 0.92, flatShading: true });
  const islMesh = new THREE.Mesh(islGeo, islMat);
  islMesh.position.set(gx, aqFrame.position.y - 34, gz);
  islMesh.receiveShadow = true;
  group.add(islMesh);

  // Secondary smaller Guardian overlooking the Totem Switchbacks
  const swFrame = sampleTrackAt(0.84);
  const sideGuardian = buildTikiGuardianStatue(1.05, disposables);
  const sx = swFrame.position.x + swFrame.binormal.x * 36;
  const sz = swFrame.position.z + swFrame.binormal.z * 36;
  sideGuardian.position.set(sx, swFrame.position.y - 12, sz);
  sideGuardian.lookAt(swFrame.position.x, swFrame.position.y + 4, swFrame.position.z);
  group.add(sideGuardian);

  const isl2Mesh = new THREE.Mesh(islGeo, islMat);
  isl2Mesh.scale.set(0.68, 0.95, 0.68);
  isl2Mesh.position.set(sx, swFrame.position.y - 21, sz);
  group.add(isl2Mesh);
  disposables.push(islGeo, islMat);

  // --- 5. Twin Animated Waterfalls cascading into the turquoise lagoon ---
  const wfUniforms = { uTime: { value: 0 } };
  const wfMat = new THREE.ShaderMaterial({
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    uniforms: wfUniforms,
    transparent: true,
    side: THREE.DoubleSide,
  });
  const foamRingGeo = new THREE.RingGeometry(10, 26, 20);
  foamRingGeo.rotateX(-Math.PI * 0.5);
  const foamRingMat = new THREE.MeshBasicMaterial({
    color: 0xeefbff,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const foamRings: THREE.Mesh[] = [];

  const cliffGeo = new THREE.CylinderGeometry(28, 42, 92, 7);
  const cliffMat = new THREE.MeshStandardMaterial({ color: 0x8e7d73, roughness: 0.95, flatShading: true });
  const wfSpecs = [
    { x: -102, z: -182, h: 78, w: 30, rotY: 0.25 },
    { x: 162, z: -135, h: 86, w: 34, rotY: -0.78 },
  ];
  for (const wf of wfSpecs) {
    const cliff = new THREE.Mesh(cliffGeo, cliffMat);
    cliff.position.set(wf.x - Math.sin(wf.rotY) * 26, SANCTUM_LAGOON_WATER_Y + wf.h * 0.5 - 10, wf.z - Math.cos(wf.rotY) * 26);
    cliff.receiveShadow = true;
    cliff.castShadow = true;
    group.add(cliff);

    const sheetGeo = new THREE.PlaneGeometry(wf.w, wf.h);
    const sheet = new THREE.Mesh(sheetGeo, wfMat);
    sheet.position.set(wf.x, SANCTUM_LAGOON_WATER_Y + wf.h * 0.5, wf.z);
    sheet.rotation.y = wf.rotY;
    group.add(sheet);
    disposables.push(sheetGeo);

    const ring = new THREE.Mesh(foamRingGeo, foamRingMat);
    ring.position.set(wf.x + Math.sin(wf.rotY) * 8, SANCTUM_LAGOON_WATER_Y + 0.35, wf.z + Math.cos(wf.rotY) * 8);
    group.add(ring);
    foamRings.push(ring);
  }
  disposables.push(wfMat, foamRingGeo, foamRingMat, cliffGeo, cliffMat);

  // --- 6. Lush sunlit golden-green canopy trees (cool violet shadows underneath!) ---
  const trunkGeo = new THREE.CylinderGeometry(0.95, 1.55, 11.5, 6);
  const canopyGeo = new THREE.DodecahedronGeometry(1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f4a32, roughness: 0.9, flatShading: true });
  const shadeLeafMat = new THREE.MeshStandardMaterial({ color: 0x456e6e, roughness: 0.88, flatShading: true });
  const midLeafMat = new THREE.MeshStandardMaterial({ color: 0x6eb848, roughness: 0.82, flatShading: true });
  const sunLeafMat = new THREE.MeshStandardMaterial({ color: 0xd0d846, roughness: 0.78, flatShading: true });

  const treeSpots: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];

  // Curated hero trees framing the Aqueduct Curves & Guardian Statue
  for (let i = 0; i < frames.length; i += 6) {
    const f = frames[i];
    if (isSanctumLagoonCausewayAt(f.t)) continue;
    for (const side of [-1, 1] as const) {
      if (rand() > 0.62) continue;
      const dist = f.width * 0.5 + 16 + rand() * 20;
      const tx = f.position.x + f.binormal.x * side * dist;
      const tz = f.position.z + f.binormal.z * side * dist;
      if (minDistToTrack(tx, tz) < f.width * 0.5 + 12) continue;
      const ty = Math.min(f.position.y - 6, terrainHeightAt(tx, tz));
      if (ty < SANCTUM_LAGOON_WATER_Y + 0.5) continue;
      treeSpots.push({ x: tx, y: ty, z: tz, s: 0.9 + rand() * 0.7, rot: rand() * Math.PI * 2 });
    }
  }

  // Rolling hillside forest ring around the caldera slopes
  const outerTreeTarget = isMobile ? 65 : 120;
  for (let attempt = 0; attempt < outerTreeTarget * 3 && treeSpots.length < outerTreeTarget + 28; attempt++) {
    const a = rand() * Math.PI * 2;
    const rad = 370 + rand() * 390;
    const tx = Math.cos(a) * rad;
    const tz = Math.sin(a) * rad;
    const ty = terrainHeightAt(tx, tz);
    if (ty < SANCTUM_LAGOON_WATER_Y + 3.5 || minDistToTrack(tx, tz) < 28) continue;
    treeSpots.push({ x: tx, y: ty - 1.2, z: tz, s: 1.15 + rand() * 1.15, rot: rand() * Math.PI * 2 });
  }

  // Hero golden canopy clusters right behind the Tiki Guardian Statue
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2;
    treeSpots.push({
      x: gx + Math.cos(ang) * 18,
      y: aqFrame.position.y - 22,
      z: gz + Math.sin(ang) * 18,
      s: 1.3 + rand() * 0.55,
      rot: ang,
    });
  }

  const tc = treeSpots.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, tc);
  const shadeInst = new THREE.InstancedMesh(canopyGeo, shadeLeafMat, tc);
  const midInst = new THREE.InstancedMesh(canopyGeo, midLeafMat, tc);
  const sunInst = new THREE.InstancedMesh(canopyGeo, sunLeafMat, tc);

  for (let i = 0; i < tc; i++) {
    const t = treeSpots[i];
    dummy.position.set(t.x, t.y + 5.2 * t.s, t.z);
    dummy.rotation.set(0, t.rot, (rand() - 0.5) * 0.08);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // Cool teal-violet shaded underside
    dummy.position.set(t.x - 1.4 * t.s, t.y + 10.6 * t.s, t.z + 1.0 * t.s);
    dummy.scale.set(7.4 * t.s, 3.8 * t.s, 6.8 * t.s);
    dummy.updateMatrix();
    shadeInst.setMatrixAt(i, dummy.matrix);

    // Vibrant emerald mid canopy
    dummy.position.set(t.x + 1.2 * t.s, t.y + 12.8 * t.s, t.z - 0.8 * t.s);
    dummy.scale.set(6.8 * t.s, 4.4 * t.s, 6.4 * t.s);
    dummy.updateMatrix();
    midInst.setMatrixAt(i, dummy.matrix);

    // Warm golden-chartreuse sunlit top puffs
    dummy.position.set(t.x + 2.0 * t.s, t.y + 15.6 * t.s, t.z - 1.4 * t.s);
    dummy.scale.set(4.8 * t.s, 3.2 * t.s, 4.6 * t.s);
    dummy.updateMatrix();
    sunInst.setMatrixAt(i, dummy.matrix);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  shadeInst.instanceMatrix.needsUpdate = true;
  midInst.instanceMatrix.needsUpdate = true;
  sunInst.instanceMatrix.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  shadeInst.computeBoundingSphere();
  midInst.computeBoundingSphere();
  sunInst.computeBoundingSphere();
  trunkInst.castShadow = true;
  midInst.castShadow = true;
  sunInst.castShadow = true;
  group.add(trunkInst, shadeInst, midInst, sunInst);
  disposables.push(trunkGeo, canopyGeo, trunkMat, shadeLeafMat, midLeafMat, sunLeafMat);

  // --- 7. Mossy Carved Temple Archways marking Canopy Ridge entry & Final Plaza dive ---
  const archStoneMat = new THREE.MeshStandardMaterial({ color: 0xd9b68a, roughness: 0.86, flatShading: true });
  const archTealMat = new THREE.MeshStandardMaterial({ color: 0x26b5ce, roughness: 0.65, flatShading: true });
  const archCoralMat = new THREE.MeshStandardMaterial({ color: 0xef5f4a, roughness: 0.68, flatShading: true });
  const archMossMat = new THREE.MeshStandardMaterial({ color: 0x72b94c, roughness: 0.88, flatShading: true });
  disposables.push(archStoneMat, archTealMat, archCoralMat, archMossMat);

  for (const archT of [0.36, 0.89]) {
    const af = sampleTrackAt(archT);
    const ag = new THREE.Group();
    ag.position.set(af.position.x, af.position.y, af.position.z);
    ag.quaternion.setFromRotationMatrix(frameBasis(af));

    const span = af.width * 0.5 + 1.8;
    const colGeo = new THREE.BoxGeometry(2.6, 13.5, 2.8);
    const lintelGeo = new THREE.BoxGeometry(span * 2 + 5.2, 2.8, 3.6);
    const capGeo = new THREE.BoxGeometry(span * 1.5, 1.5, 4.0);
    const lCol = new THREE.Mesh(colGeo, archStoneMat);
    lCol.position.set(-span, 6.6, 0);
    const rCol = new THREE.Mesh(colGeo, archStoneMat);
    rCol.position.set(span, 6.6, 0);
    const lintel = new THREE.Mesh(lintelGeo, archT < 0.5 ? archTealMat : archCoralMat);
    lintel.position.set(0, 13.4, 0);
    const moss = new THREE.Mesh(capGeo, archMossMat);
    moss.position.set(0, 15.1, 0);
    lCol.castShadow = true;
    rCol.castShadow = true;
    lintel.castShadow = true;
    ag.add(lCol, rCol, lintel, moss);
    group.add(ag);
    disposables.push(colGeo, lintelGeo, capGeo);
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
    const lat = outerSide * (sf.width * 0.5 + 2.6);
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
  for (let i = 0; i < (isMobile ? 22 : 38); i++) {
    const ang = rand() * Math.PI * 2;
    const rad = 40 + rand() * 210;
    const lx = Math.cos(ang) * rad;
    const lz = Math.sin(ang) * rad;
    if (minDistToTrack(lx, lz) < 22) continue;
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

  // --- 11. Warm Glowing Stone Lantern Braziers lining Lagoon Causeway edges (animated flames + halos) ---
  const brazierBaseGeo = new THREE.BoxGeometry(1.4, 2.2, 1.4);
  const brazierFlameGeo = new THREE.OctahedronGeometry(0.62, 0);
  const brazierFlameMat = new THREE.MeshStandardMaterial({
    color: 0xffd359,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.2,
    roughness: 0.35,
    flatShading: true,
  });
  const flameHaloTex = createFlameHaloTexture();
  const flameHaloMat = new THREE.SpriteMaterial({
    map: flameHaloTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.78,
  });
  const brazierFlames: Array<{ mesh: THREE.Mesh; halo: THREE.Sprite; baseY: number; phase: number }> = [];
  let brazierIdx = 0;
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
  disposables.push(brazierBaseGeo, brazierFlameGeo, brazierFlameMat, flameHaloTex, flameHaloMat);

  // --- 12. Carved-Relief Temple Ruin Walls with Overhanging Grass (signature concept-art silhouette!) ---
  const reliefTex = createReliefPanelTexture();
  const reliefMat = new THREE.MeshStandardMaterial({
    map: reliefTex,
    roughness: 0.86,
    metalness: 0.02,
  });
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
    { start: 0.25, end: 0.34, step: 0.026, side: 1 },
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
      // Avoid clipping adjacent track arcs on tight switchbacks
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
  disposables.push(
    reliefTex,
    reliefMat,
    ruinGrassMat,
    ruinTrimMat,
    ruinBodyGeo,
    ruinBaseGeo,
    ruinCapGeo,
    ruinLipGeo
  );

  // --- 13. Lush Curbside Grass Tufts & Colorful Tropical Flower Clusters ---
  const grassGeo = new THREE.ConeGeometry(0.55, 1.45, 4);
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x76c443, roughness: 0.86, flatShading: true });
  const flowerGeo = new THREE.DodecahedronGeometry(0.42, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, flatShading: true });
  const flowerPalette = [0xff6f61, 0xf472b6, 0xffd147, 0xff9ec2, 0x38d6e8];

  const grassSpots: Array<{ x: number; y: number; z: number; s: number; rot: number; tilt: number }> = [];
  const flowerSpots: Array<{ x: number; y: number; z: number; s: number; color: number }> = [];
  const floraStride = isMobile ? 4 : 2;

  for (let i = 0; i < frames.length; i += floraStride) {
    const f = frames[i];
    if (isInTrackGap(f.t) || isSanctumLagoonCausewayAt(f.t)) continue;
    for (const side of [-1, 1] as const) {
      if (rand() > 0.72) continue;
      const lat = side * (f.width * 0.5 + 1.45 + rand() * 1.1);
      const gxPos = f.position.x + f.binormal.x * lat + f.normal.x * 0.45;
      const gyPos = f.position.y + f.binormal.y * lat + f.normal.y * 0.45;
      const gzPos = f.position.z + f.binormal.z * lat + f.normal.z * 0.45;
      const s = 0.8 + rand() * 0.65;
      grassSpots.push({ x: gxPos, y: gyPos, z: gzPos, s, rot: rand() * Math.PI * 2, tilt: (rand() - 0.5) * 0.25 });
      if (rand() > 0.45) {
        flowerSpots.push({
          x: gxPos + (rand() - 0.5) * 0.9,
          y: gyPos + 0.55 * s,
          z: gzPos + (rand() - 0.5) * 0.9,
          s: 0.75 + rand() * 0.55,
          color: flowerPalette[Math.floor(rand() * flowerPalette.length)],
        });
      }
    }
  }
  if (grassSpots.length > 0) {
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
    for (let i = 0; i < grassSpots.length; i++) {
      const sp = grassSpots[i];
      dummy.position.set(sp.x, sp.y + 0.4 * sp.s, sp.z);
      dummy.rotation.set(sp.tilt, sp.rot, sp.tilt * 0.6);
      dummy.scale.set(sp.s, sp.s * 1.15, sp.s);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(i % 3 === 0 ? 0xa6dc46 : 0x6cb848);
      grassInst.setColorAt(i, tmpColor);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    group.add(grassInst);
  }
  if (flowerSpots.length > 0) {
    const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerSpots.length);
    for (let i = 0; i < flowerSpots.length; i++) {
      const sp = flowerSpots[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(rand(), rand(), 0);
      dummy.scale.set(sp.s, sp.s * 0.72, sp.s);
      dummy.updateMatrix();
      flowerInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(sp.color);
      flowerInst.setColorAt(i, tmpColor);
    }
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    flowerInst.computeBoundingSphere();
    group.add(flowerInst);
  }
  disposables.push(grassGeo, grassMat, flowerGeo, flowerMat);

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
        opacity: 0.42,
      });
      const sprite = new THREE.Sprite(mat);
      const spread = (p / Math.max(1, count - 1) - 0.5) * wf.w * 0.85;
      const baseX = wf.x + Math.cos(wf.rotY) * spread + Math.sin(wf.rotY) * (7 + rand() * 8);
      const baseZ = wf.z - Math.sin(wf.rotY) * spread + Math.cos(wf.rotY) * (7 + rand() * 8);
      const baseY = SANCTUM_LAGOON_WATER_Y + 5;
      const baseScale = 22 + rand() * 14;
      sprite.position.set(baseX, baseY, baseZ);
      sprite.scale.set(baseScale, baseScale * 0.72, 1);
      group.add(sprite);
      mistPlumes.push({ sprite, baseX, baseY, baseZ, phase: rand() * Math.PI * 2, baseScale, mat });
      disposables.push(mat);
    }
  }
  disposables.push(mistTex);

  // --- 15. Circling Stylized Tropical/Sea Birds soaring over Lagoon & Tiki Guardian ---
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
      y: aroundGuardian ? aqFrame.position.y + 42 + rand() * 28 : 48 + rand() * 52,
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
      // Hover softly along the track loop corridor
      const pf = frames[Math.floor(rand() * frames.length)];
      const lat = (rand() - 0.5) * (pf.width + 44);
      pollenPos[i * 3] = pf.position.x + pf.binormal.x * lat;
      pollenPos[i * 3 + 1] = pf.position.y + 2 + rand() * 22;
      pollenPos[i * 3 + 2] = pf.position.z + pf.binormal.z * lat;
    } else {
      // Float warmly across the turquoise lagoon & waterfalls
      const ang = rand() * Math.PI * 2;
      const rad = 30 + rand() * 260;
      pollenPos[i * 3] = Math.cos(ang) * rad;
      pollenPos[i * 3 + 1] = SANCTUM_LAGOON_WATER_Y + 6 + rand() * 55;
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
      wfUniforms.uTime.value = time;
      pollenUniforms.uTime.value = time;

      for (let i = 0; i < foamRings.length; i++) {
        const pulse = 1 + Math.sin(time * 2.4 + i * 1.7) * 0.08;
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
          mp.baseY + cycle * 24,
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
