import * as THREE from 'three';
import { createHalfDomeCliffPBR } from './granitePbrMaps';

export interface GraniteSkyRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
  environment: THREE.Texture | null;
  update: (time: number) => void;
  dispose: () => void;
}

const GRANITE_SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GRANITE_SKY_FRAG = `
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

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = dir.y;

    vec3 col;
    if (elev >= 0.0) {
      float t1 = smoothstep(0.0, 0.24, elev);
      float t2 = smoothstep(0.18, 0.76, elev);
      col = mix(uHorizonColor, uMidSkyColor, t1);
      col = mix(col, uZenithColor, t2);
    } else {
      float tb = smoothstep(0.0, -0.35, elev);
      col = mix(uHorizonColor * 0.88, uBelowColor, tb);
    }

    // Soft golden Mie scattering & crisp low-angle alpine solar disc (linear space for ACES)
    vec3 sunD = normalize(uSunDir);
    float sunDot = max(dot(dir, sunD), 0.0);
    float wideHalo = pow(sunDot, 5.0) * 0.36;
    float tightGlow = pow(sunDot, 36.0) * 0.78;
    float sunDisc = smoothstep(0.9965, 0.9986, sunDot) * 2.4;
    col += vec3(1.0, 0.65, 0.28) * wideHalo;
    col += vec3(1.0, 0.80, 0.48) * tightGlow;
    col += vec3(1.0, 0.94, 0.76) * sunDisc;

    // Subtle wispy high-altitude golden cirrus streaks
    if (elev > 0.03) {
      vec2 cloudUv = dir.xz / (elev + 0.22) * 1.45 + vec2(uTime * 0.004, -uTime * 0.002);
      float c = noise(cloudUv * 1.9) * 0.6 + noise(cloudUv * 4.1 + 3.2) * 0.4;
      float band = smoothstep(0.56, 0.84, c) * smoothstep(0.03, 0.18, elev) * (1.0 - smoothstep(0.55, 0.9, elev));
      vec3 cloudCol = mix(vec3(0.95, 0.83, 0.68), vec3(1.0, 0.76, 0.44), pow(sunDot, 3.0));
      col = mix(col, cloudCol, band * 0.26);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds the iconic Yosemite Half Dome-inspired faceted granite monolith
 * rising far behind the Vista Straight (-Z). Strictly a horizon landmark —
 * no ground terrain sits beneath the track.
 */
function buildHalfDomeMonolith(maxAnisotropy = 4): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
  const disposables: Array<{ dispose: () => void }> = [];
  const group = new THREE.Group();
  group.name = 'HalfDomeMonolith';

  // Sculpted Half Dome profile via deformed high-facet sphere slice
  const geom = new THREE.IcosahedronGeometry(1, 4);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const colArr = new Float32Array(pos.count * 3);
  const tmpColor = new THREE.Color();

  const colLightGranite = new THREE.Color(0xdad2c7);
  const colSummitGranite = new THREE.Color(0xe6dfd4);
  const colLowerHaze = new THREE.Color(0xa6aeb8);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Flatten the bottom into a wide mountain base Skirt
    if (y < -0.15) {
      const skirt = 1 + Math.abs(y + 0.15) * 0.9;
      x *= skirt;
      z *= skirt;
    }

    // Iconic vertical shear face on the left-front side (-X slightly facing camera)
    if (x < -0.18 && y > -0.35) {
      const shearPull = Math.min(1, (-x - 0.18) / 0.82);
      x = -0.18 - shearPull * 0.16;
      // Subtle granite brow overhang at the very top of the sheer cliff
      if (y > 0.62) {
        x -= (y - 0.62) * 0.22;
      }
    }

    // Sweeping rounded granite dome slope on the right (+X)
    if (x >= -0.18 && y > -0.1) {
      y *= 1.04 - Math.max(0, x) * 0.12;
      x *= 1.18;
    }

    // Crisp horizontal stretching + subtle procedural crag facets
    const crag =
      Math.sin(x * 7.3 + z * 5.1) * 0.032 +
      Math.cos(y * 9.2 - x * 4.4) * 0.025;
    x = x * 520 + crag * 280;
    y = (y + 0.35) * 560 + crag * 120;
    z = z * 340 + crag * 180;

    pos.setXYZ(i, x, y, z);

    // Pure elevation-based valley mist -> clean Sierra granite tint so real directional light sculpts the face
    const hNorm = Math.max(0, Math.min(1, y / 760));
    if (hNorm < 0.55) {
      tmpColor.copy(colLowerHaze).lerp(colLightGranite, hNorm / 0.55);
    } else {
      tmpColor.copy(colLightGranite).lerp(colSummitGranite, (hNorm - 0.55) / 0.45);
    }
    // Tiny subtle rock variation without faking shadow direction
    const mineralJit = (Math.sin(x * 0.017 + y * 0.023 + z * 0.019) * 0.5) * 0.04;
    tmpColor.offsetHSL(0, 0, mineralJit);
    colArr[i * 3] = tmpColor.r;
    colArr[i * 3 + 1] = tmpColor.g;
    colArr[i * 3 + 2] = tmpColor.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geom.computeVertexNormals();

  const domePbr = createHalfDomeCliffPBR(maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: domePbr.map,
    normalMap: domePbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.92,
    metalness: 0.02,
  });

  const dome = new THREE.Mesh(geom, mat);
  dome.position.set(-250, -185, -1620);
  dome.rotation.y = 0.28;
  group.add(dome);
  disposables.push(geom, mat, domePbr);

  // Two concentric sculpted Sierra ridge rings replacing low-poly cone peaks
  const buildRidgeRing = (opts: {
    radius: number;
    baseY: number;
    minHeight: number;
    maxHeight: number;
    radialNoise: number;
    segs: number;
    rows: number;
    seedOffset: number;
    colBase: number;
    colMid: number;
    colPeak: number;
    colSun: number;
    dipDirX: number;
    dipDirZ: number;
    dipStrength: number;
    dipSpread: number;
    roughness: number;
  }) => {
    const {
      radius,
      baseY,
      minHeight,
      maxHeight,
      radialNoise,
      segs,
      rows,
      seedOffset,
      dipDirX,
      dipDirZ,
      dipStrength,
      dipSpread,
    } = opts;

    const vertsPerRing = segs + 1;
    const totalVerts = vertsPerRing * (rows + 1);
    const positions = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const indices: number[] = [];

    const cBase = new THREE.Color(opts.colBase);
    const cMid = new THREE.Color(opts.colMid);
    const cPeak = new THREE.Color(opts.colPeak);
    const cSun = new THREE.Color(opts.colSun);
    const workCol = new THREE.Color();

    const sunDirX = 0.32;
    const sunDirZ = -0.92;
    const sunLen = Math.hypot(sunDirX, sunDirZ);
    const sdx = sunDirX / sunLen;
    const sdz = sunDirZ / sunLen;

    const dLen = Math.hypot(dipDirX, dipDirZ) || 1;
    const ndx = dipDirX / dLen;
    const ndz = dipDirZ / dLen;

    // Periodic integer-harmonic ridged multifractal height along theta (guaranteed seamless 360°)
    const ridgeHeightAt = (theta: number): number => {
      const s1 = 1 - Math.abs(Math.sin(theta * 3.0 + 0.6 + seedOffset));
      const s2 = 1 - Math.abs(Math.sin(theta * 7.0 - 1.3 + seedOffset * 1.7));
      const s3 = 1 - Math.abs(Math.cos(theta * 13.0 + 2.4 - seedOffset * 0.9));
      const s4 = 1 - Math.abs(Math.sin(theta * 23.0 + 0.9 + seedOffset * 2.3));
      const s5 = 0.5 + 0.5 * Math.sin(theta * 5.0 - 0.8 + seedOffset * 0.6);
      const shaped =
        Math.pow(s1, 1.55) * 0.34 +
        Math.pow(s2, 1.85) * 0.27 +
        Math.pow(s3, 2.0) * 0.17 +
        Math.pow(s4, 1.8) * 0.08 +
        s5 * 0.14;

      // Gently frame the northern corridor behind Half Dome so it stands proud as the focal landmark
      const dirX = Math.cos(theta);
      const dirZ = Math.sin(theta);
      const align = Math.max(0, dirX * ndx + dirZ * ndz);
      const dip = 1 - Math.pow(align, dipSpread) * dipStrength;

      return (minHeight + shaped * (maxHeight - minHeight)) * dip;
    };

    const ridgeRadiusAt = (theta: number, v: number): number => {
      const rWave =
        Math.sin(theta * 4.0 + seedOffset) * 0.45 +
        Math.cos(theta * 9.0 - seedOffset * 1.4) * 0.35 +
        Math.sin(theta * 17.0 + seedOffset * 0.7) * 0.2;
      // Gentle foothill apron pulling closer to the valley at the base
      const apron = (1 - v) * (1 - v) * radialNoise * 1.45;
      return radius + rWave * radialNoise - apron;
    };

    for (let r = 0; r <= rows; r++) {
      const v = r / rows; // 0 = valley floor, 1 = ridge crest
      const vCurve = Math.pow(v, 0.92);
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const hCrest = ridgeHeightAt(theta);
        // Add subtle cliff buttress ribs halfway down the mountain face
        const rib =
          Math.sin(theta * 19.0 + v * 3.1 + seedOffset) *
          Math.sin(v * Math.PI) *
          (maxHeight - minHeight) *
          0.055;
        const y = baseY + hCrest * vCurve + rib;
        const rad = ridgeRadiusAt(theta, v);
        const px = Math.cos(theta) * rad;
        const pz = Math.sin(theta) * rad;

        const idx = r * vertsPerRing + s;
        positions[idx * 3] = px;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = pz;

        // Elevation gradient + warm golden-hour rim bias near the solar azimuth
        if (v < 0.48) {
          workCol.copy(cBase).lerp(cMid, v / 0.48);
        } else {
          workCol.copy(cMid).lerp(cPeak, (v - 0.48) / 0.52);
        }
        const sunFacing = Math.max(0, Math.cos(theta) * sdx + Math.sin(theta) * sdz);
        const rimAmt = Math.pow(sunFacing, 2.2) * (0.18 + 0.42 * v);
        workCol.lerp(cSun, rimAmt);

        colors[idx * 3] = workCol.r;
        colors[idx * 3 + 1] = workCol.g;
        colors[idx * 3 + 2] = workCol.b;
      }
    }

    // Winding chosen so normals point inward toward the valley center (tangent_theta × tangent_y = (-cos θ, 0, -sin θ))
    for (let r = 0; r < rows; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * vertsPerRing + s;
        const b = (r + 1) * vertsPerRing + s;
        const c = r * vertsPerRing + (s + 1);
        const d = (r + 1) * vertsPerRing + (s + 1);
        indices.push(a, c, b, c, d, b);
      }
    }

    const rGeom = new THREE.BufferGeometry();
    rGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    rGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    rGeom.setIndex(indices);
    rGeom.computeVertexNormals();

    const rMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: opts.roughness,
      metalness: 0.0,
      flatShading: false,
    });

    const mesh = new THREE.Mesh(rGeom, rMat);
    group.add(mesh);
    disposables.push(rGeom, rMat);
  };

  // Mid-distant Sierra granite wall wrapping the entire valley (dipped behind Half Dome)
  buildRidgeRing({
    radius: 2150,
    baseY: -440,
    minHeight: 360,
    maxHeight: 820,
    radialNoise: 165,
    segs: 160,
    rows: 10,
    seedOffset: 0.4,
    colBase: 0x7b8696,
    colMid: 0x8f949e,
    colPeak: 0xbcb6ac,
    colSun: 0xdcc3a2,
    dipDirX: -250,
    dipDirZ: -1620,
    dipStrength: 0.38,
    dipSpread: 12,
    roughness: 0.96,
  });

  // Far hazy alpine skyline behind the mid range for layered atmospheric depth
  buildRidgeRing({
    radius: 3180,
    baseY: -490,
    minHeight: 540,
    maxHeight: 1120,
    radialNoise: 240,
    segs: 144,
    rows: 6,
    seedOffset: 2.8,
    colBase: 0x99a3b3,
    colMid: 0xa6aab5,
    colPeak: 0xc9c4be,
    colSun: 0xe6ccb0,
    dipDirX: -250,
    dipDirZ: -1620,
    dipStrength: 0.16,
    dipSpread: 10,
    roughness: 0.98,
  });

  return { group, disposables };
}

export function createGraniteSky(maxAnisotropy = 4, renderer?: THREE.WebGLRenderer): GraniteSkyRig {
  const group = new THREE.Group();
  group.name = 'GraniteSkyRig';

  const sunDir = new THREE.Vector3(0.32, 0.24, -0.92).normalize();
  const horizonHex = 0xe8caa4;
  const zenithColor = new THREE.Color(0x4c73a8);
  const midSkyColor = new THREE.Color(0xadbdcc);
  const horizonColor = new THREE.Color(horizonHex);
  const belowColor = new THREE.Color(0x8a95a6);

  const skyGeom = new THREE.SphereGeometry(8200, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: GRANITE_SKY_VERT,
    fragmentShader: GRANITE_SKY_FRAG,
    uniforms: {
      uSunDir: { value: sunDir },
      uZenithColor: { value: zenithColor },
      uMidSkyColor: { value: midSkyColor },
      uHorizonColor: { value: horizonColor },
      uBelowColor: { value: belowColor },
      uTime: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeom, skyMat);
  skyMesh.renderOrder = -10;
  group.add(skyMesh);

  // Bake an outdoor golden-hour PMREM environment map directly from the sky dome
  // (using a radius-50 sphere so it sits cleanly within PMREMGenerator's default near/far bounds).
  let envTarget: THREE.WebGLRenderTarget | null = null;
  if (renderer) {
    const envScene = new THREE.Scene();
    const envSphereGeom = new THREE.SphereGeometry(50, 32, 20);
    const envSphere = new THREE.Mesh(envSphereGeom, skyMat);
    envScene.add(envSphere);
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTarget = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    envSphereGeom.dispose();
  }

  const monolith = buildHalfDomeMonolith(maxAnisotropy);
  group.add(monolith.group);

  const backgroundColor = new THREE.Color(horizonHex);
  const fog = new THREE.FogExp2(horizonHex, 0.00027);

  return {
    group,
    fog,
    backgroundColor,
    environment: envTarget?.texture ?? null,
    update: (time: number) => {
      skyMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      envTarget?.dispose();
      skyGeom.dispose();
      skyMat.dispose();
      monolith.disposables.forEach((d) => d.dispose());
    },
  };
}
