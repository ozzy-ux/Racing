import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export const SANCTUM_FOG_COLOR = '#b9def7';
export const SANCTUM_FOG_DENSITY = 0.00038;

export interface SanctumSkyRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
  environment: THREE.Texture | null;
  update: (time: number) => void;
  dispose: () => void;
}

const SANCTUM_SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SANCTUM_SKY_FRAG = `
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBelowColor;
  uniform float uTime;
  varying vec3 vWorldDir;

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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    vec3 col;
    if (y >= 0.0) {
      float tLow = smoothstep(0.0, 0.28, y);
      float tHigh = smoothstep(0.20, 0.82, y);
      col = mix(uHorizonColor, uMidSkyColor, tLow);
      col = mix(col, uZenithColor, tHigh);
    } else {
      col = mix(uHorizonColor, uBelowColor, smoothstep(0.0, -0.35, y));
    }

    // Warm horizon Mie band + sunlit golden solar disc (linear space for ACES)
    vec3 sunD = normalize(uSunDir);
    float sunDot = max(0.0, dot(dir, sunD));
    float horizonBand = exp(-abs(y) * 9.5);
    col += mix(vec3(0.14, 0.22, 0.28), vec3(0.42, 0.30, 0.14), pow(sunDot, 2.0)) * horizonBand * 0.55;
    col += vec3(1.0, 0.82, 0.52) * pow(sunDot, 7.0) * 0.28;
    col += vec3(1.0, 0.90, 0.68) * pow(sunDot, 34.0) * 0.62;
    col += vec3(1.6, 1.48, 1.18) * smoothstep(0.9968, 0.9990, sunDot) * 1.45;

    // Gentle sunlit drifting high cirrus & warm cumulus wisps
    if (y > 0.03) {
      vec2 uv = dir.xz / (y + 0.24) * 1.55;
      float c = fbm(uv + vec2(uTime * 0.006, -uTime * 0.003));
      float puff = smoothstep(0.48, 0.78, c) * smoothstep(0.03, 0.20, y) * (1.0 - smoothstep(0.58, 0.94, y));
      vec3 shadowCol = vec3(0.56, 0.68, 0.86);
      vec3 litCol = vec3(1.12, 1.06, 0.96);
      vec3 cloudCol = mix(shadowCol, litCol, smoothstep(0.48, 0.82, c + sunDot * 0.22));
      col = mix(col, cloudCol, puff * 0.68);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface RidgeRingOptions {
  radius: number;
  radialWidth: number;
  baseY: number;
  minHeight: number;
  maxHeight: number;
  angularSegs: number;
  seed: number;
  baseColor: number;
  midColor: number;
  peakColor: number;
  snowColor: number;
  snowThreshold: number;
  roughness: number;
}

/**
 * Builds a seamless 360° sculpted low-poly alpine ridge ring with inward-facing sunlit faces
 * and vertex-colored elevation bands (misty valley base -> slate ridges -> sunlit snow caps).
 */
function buildSculptedMountainRing(opts: RidgeRingOptions): THREE.Mesh {
  const rand = createSeededRandom(opts.seed);
  const segs = opts.angularSegs;
  const rows = 3; // inner base, mid ridge buttress, crest ridge, outer drop
  const stride = segs + 1;

  const ridgeHeights: number[] = [];
  const ridgeRadii: number[] = [];
  const midOffsets: number[] = [];

  // Multi-harmonic natural skyline with distinct jagged alpine peaks
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;

  for (let i = 0; i <= segs; i++) {
    const a = ((i % segs) / segs) * Math.PI * 2;
    const hWave =
      Math.sin(a * 5 + p1) * 0.28 +
      Math.sin(a * 9 + p2) * 0.22 +
      Math.cos(a * 17 + p3) * 0.16 +
      Math.abs(Math.sin(a * 13 + p4)) * 0.34;
    const normH = Math.max(0.08, Math.min(1.0, 0.42 + hWave * 0.56));
    const h = opts.minHeight + normH * (opts.maxHeight - opts.minHeight);
    ridgeHeights.push(h);
    ridgeRadii.push(opts.radius + Math.sin(a * 6 + p2) * opts.radialWidth * 0.24 + (i === segs ? 0 : (rand() - 0.5) * 42));
    midOffsets.push((i === segs ? 0 : (rand() - 0.5) * 28));
  }
  // Ensure closed loop seam continuity
  ridgeHeights[segs] = ridgeHeights[0];
  ridgeRadii[segs] = ridgeRadii[0];
  midOffsets[segs] = midOffsets[0];

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const cBase = new THREE.Color(opts.baseColor);
  const cMid = new THREE.Color(opts.midColor);
  const cPeak = new THREE.Color(opts.peakColor);
  const cSnow = new THREE.Color(opts.snowColor);
  const tmpC = new THREE.Color();

  for (let r = 0; r <= rows; r++) {
    for (let i = 0; i <= segs; i++) {
      const a = ((i % segs) / segs) * Math.PI * 2;
      const peakH = ridgeHeights[i];
      const crestR = ridgeRadii[i];

      let rad = crestR;
      let y = opts.baseY;
      if (r === 0) {
        // Inner foothill apron sweeping smoothly below lagoon horizon
        rad = crestR - opts.radialWidth * 0.62;
        y = opts.baseY;
      } else if (r === 1) {
        // Sculpted rocky inner buttress shoulder
        rad = crestR - opts.radialWidth * 0.24 + midOffsets[i];
        y = opts.baseY + peakH * (0.44 + Math.sin(a * 11 + p3) * 0.08);
      } else if (r === 2) {
        // Main jagged alpine skyline crest
        rad = crestR;
        y = opts.baseY + peakH;
      } else {
        // Outer back-slope dropping softly behind the ridge
        rad = crestR + opts.radialWidth * 0.55;
        y = opts.baseY - 40;
      }

      positions.push(Math.cos(a) * rad, y, Math.sin(a) * rad);

      const hFrac = Math.max(0, Math.min(1, (y - opts.baseY) / opts.maxHeight));
      if (r === 0) {
        tmpC.copy(cBase);
      } else if (hFrac < 0.36) {
        tmpC.copy(cBase).lerp(cMid, hFrac / 0.36);
      } else if (hFrac < opts.snowThreshold) {
        tmpC.copy(cMid).lerp(cPeak, (hFrac - 0.36) / Math.max(0.05, opts.snowThreshold - 0.36));
      } else {
        const snowT = Math.min(1, (hFrac - opts.snowThreshold) / 0.14);
        tmpC.copy(cPeak).lerp(cSnow, snowT);
      }
      colors.push(tmpC.r, tmpC.g, tmpC.b);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < segs; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Inner-facing winding toward origin so key sunlight lights the dramatic ridge facets
      indices.push(a, c, b, b, c, d);
    }
  }

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  indexed.setIndex(indices);

  // Crisp low-poly faceted mountain shading matching Granite Pass / Aether aesthetic
  const faceted = indexed.toNonIndexed();
  indexed.dispose();
  faceted.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness,
    metalness: 0.02,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(faceted, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Builds sculpted faceted cloud clusters with warm cream sunlit tops and cool periwinkle undersides.
 */
function buildSculptedCloudClusters(isMobile: boolean, seed: number): {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
} {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const baseGeo = new THREE.IcosahedronGeometry(1, 1);
  const pos = baseGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color('#fffaf0');
  const cMid = new THREE.Color('#eef4fc');
  const cUnder = new THREE.Color('#b6cce8');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Flatten underside slightly for classic storybook cumulus puffs
    if (y < -0.15) {
      pos.setY(i, -0.15 + (y + 0.15) * 0.42);
    }
    const ny = Math.max(0, Math.min(1, (pos.getY(i) + 0.55) / 1.55));
    if (ny < 0.45) {
      tmp.copy(cUnder).lerp(cMid, ny / 0.45);
    } else {
      tmp.copy(cMid).lerp(cTop, (ny - 0.45) / 0.55);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  baseGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const cloudGeo = baseGeo.toNonIndexed();
  baseGeo.dispose();
  cloudGeo.computeVertexNormals();

  const cloudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: new THREE.Color('#d9ecff'),
    emissiveIntensity: 0.24,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
    fog: false,
  });

  const clusterCount = isMobile ? 16 : 26;
  const totalPuffs = clusterCount * 4;
  const puffInst = new THREE.InstancedMesh(cloudGeo, cloudMat, totalPuffs);
  const dummy = new THREE.Object3D();
  let idx = 0;

  for (let i = 0; i < clusterCount; i++) {
    const angle = (i / clusterCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const dist = 780 + rand() * 820;
    const baseY = 235 + rand() * 210;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const yaw = angle + Math.PI * 0.5 + (rand() - 0.5) * 0.6;
    const clusterScale = 0.85 + rand() * 0.55;

    for (let p = 0; p < 4; p++) {
      const along = (p - 1.5) * 38 * clusterScale;
      const side = (rand() - 0.5) * 20 * clusterScale;
      const ox = Math.cos(yaw) * along - Math.sin(yaw) * side;
      const oz = Math.sin(yaw) * along + Math.cos(yaw) * side;
      const archLift = p === 1 || p === 2 ? 14 * clusterScale : 0;
      const s = (p === 1 || p === 2 ? 36 + rand() * 24 : 24 + rand() * 18) * clusterScale;

      dummy.position.set(cx + ox, baseY + archLift + (rand() - 0.5) * 10, cz + oz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s * 1.48, s * 0.68, s * 1.05);
      dummy.updateMatrix();
      puffInst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  puffInst.instanceMatrix.needsUpdate = true;
  puffInst.computeBoundingSphere();
  group.add(puffInst);
  disposables.push(cloudGeo, cloudMat);

  return { group, disposables };
}

/**
 * Adds a few distant sunlit floating stone shrine spires in the high clouds for vertical parallax.
 */
function buildDistantFloatingIslets(seed: number): {
  group: THREE.Group;
  islets: Array<{ root: THREE.Group; baseY: number; phase: number; bobAmp: number }>;
  disposables: Array<{ dispose: () => void }>;
} {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();
  const islets: Array<{ root: THREE.Group; baseY: number; phase: number; bobAmp: number }> = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const rockGeo = new THREE.ConeGeometry(1, 1.85, 6);
  rockGeo.rotateX(Math.PI);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8ea6be, roughness: 0.9, flatShading: true });
  const grassGeo = new THREE.CylinderGeometry(1.06, 0.96, 0.24, 6);
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x76b872, roughness: 0.88, flatShading: true });
  const spireGeo = new THREE.BoxGeometry(0.18, 1.05, 0.18);
  const spireMat = new THREE.MeshStandardMaterial({ color: 0xe6cfa8, roughness: 0.82, flatShading: true });
  const gemGeo = new THREE.OctahedronGeometry(0.16, 0);
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0x5eead4,
    emissive: 0x2dd4bf,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    flatShading: true,
  });

  const placements = [
    { ang: -0.95, dist: 920, y: 205, s: 28 },
    { ang: -2.05, dist: 1020, y: 240, s: 36 },
    { ang: 0.42, dist: 980, y: 195, s: 24 },
    { ang: 2.35, dist: 1080, y: 220, s: 32 },
  ];

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const root = new THREE.Group();
    root.position.set(Math.cos(p.ang) * p.dist, p.y, Math.sin(p.ang) * p.dist);
    root.rotation.y = rand() * Math.PI * 2;
    root.scale.setScalar(p.s);

    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.y = -0.92;
    const cap = new THREE.Mesh(grassGeo, grassMat);
    cap.position.y = 0.08;
    const spire = new THREE.Mesh(spireGeo, spireMat);
    spire.position.y = 0.65;
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.y = 1.42;

    root.add(rock, cap, spire, gem);
    group.add(root);
    islets.push({ root, baseY: p.y, phase: i * 1.65, bobAmp: 4.5 + rand() * 3.5 });
  }

  disposables.push(rockGeo, rockMat, grassGeo, grassMat, spireGeo, spireMat, gemGeo, gemMat);
  return { group, islets, disposables };
}

export function createSanctumSky(renderer?: THREE.WebGLRenderer, isMobile = false): SanctumSkyRig {
  const group = new THREE.Group();
  group.name = 'SunstoneSanctumSky';

  const disposables: Array<{ dispose: () => void }> = [];
  const sunDir = new THREE.Vector3(0.42, 0.56, -0.71).normalize();

  const skyGeo = new THREE.SphereGeometry(5200, 36, 22);
  const skyUniforms = {
    uSunDir: { value: sunDir },
    uZenithColor: { value: new THREE.Color('#1a56c4') },
    uMidSkyColor: { value: new THREE.Color('#539eed') },
    uHorizonColor: { value: new THREE.Color('#c8e6f8') },
    uBelowColor: { value: new THREE.Color('#4c7ba8') },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SANCTUM_SKY_VERT,
    fragmentShader: SANCTUM_SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // Two seamless sculpted low-poly alpine mountain ridge rings framing the lagoon valley
  const innerRing = buildSculptedMountainRing({
    radius: 1320,
    radialWidth: 380,
    baseY: -65,
    minHeight: 165,
    maxHeight: 410,
    angularSegs: isMobile ? 64 : 96,
    seed: 7321,
    baseColor: 0x5c8b78,
    midColor: 0x5d829f,
    peakColor: 0x7a9cb8,
    snowColor: 0xedf6ff,
    snowThreshold: 0.72,
    roughness: 0.92,
  });
  const outerRing = buildSculptedMountainRing({
    radius: 1960,
    radialWidth: 520,
    baseY: -90,
    minHeight: 280,
    maxHeight: 680,
    angularSegs: isMobile ? 72 : 108,
    seed: 8819,
    baseColor: 0x7fa4c8,
    midColor: 0x7c9ec4,
    peakColor: 0xa5c0dc,
    snowColor: 0xf7fbff,
    snowThreshold: 0.62,
    roughness: 0.95,
  });
  group.add(innerRing, outerRing);
  disposables.push(innerRing.geometry, innerRing.material as THREE.Material, outerRing.geometry, outerRing.material as THREE.Material);

  // Sculpted two-tone drifting sunlit cumulus cloud banks
  const clouds = buildSculptedCloudClusters(isMobile, 5147);
  group.add(clouds.group);
  disposables.push(...clouds.disposables);

  // Distant floating shrine islets for high-altitude fantasy depth
  const floating = buildDistantFloatingIslets(6283);
  group.add(floating.group);
  disposables.push(...floating.disposables);

  // PMREM environment derived from sky dome for clean sunlit car, gold, and water reflections
  let environment: THREE.Texture | null = null;
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envDome = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 10), skyMat);
      envScene.add(envDome);
      environment = pmrem.fromScene(envScene, 0.04).texture;
      envDome.geometry.dispose();
      pmrem.dispose();
    } catch {
      environment = null;
    }
  }

  const backgroundColor = new THREE.Color('#8bc4f4');
  const fog = new THREE.FogExp2(SANCTUM_FOG_COLOR, SANCTUM_FOG_DENSITY);

  return {
    group,
    fog,
    backgroundColor,
    environment,
    update: (time: number) => {
      skyUniforms.uTime.value = time;
      clouds.group.rotation.y = time * 0.0038;
      for (let i = 0; i < floating.islets.length; i++) {
        const isl = floating.islets[i];
        isl.root.position.y = isl.baseY + Math.sin(time * 0.45 + isl.phase) * isl.bobAmp;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      environment?.dispose();
    },
  };
}
