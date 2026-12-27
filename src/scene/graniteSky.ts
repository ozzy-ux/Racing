import * as THREE from 'three';
import { createHalfDomeCliffPBR } from './granitePbrMaps';

export interface GraniteSkyRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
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

    // Golden-hour alpine palette inspired by Yosemite Half Dome sunset haze
    vec3 zenithCol = vec3(0.30, 0.45, 0.66);      // crisp pale alpine slate blue
    vec3 midSkyCol = vec3(0.68, 0.74, 0.80);      // hazy warm-cool sky transition
    vec3 horizonCol = vec3(0.95, 0.81, 0.63);     // sunlit golden-apricot mist
    vec3 belowCol = vec3(0.56, 0.60, 0.67);       // calm distant valley blue-grey

    vec3 col;
    if (elev >= 0.0) {
      float t1 = smoothstep(0.0, 0.24, elev);
      float t2 = smoothstep(0.18, 0.76, elev);
      col = mix(horizonCol, midSkyCol, t1);
      col = mix(col, zenithCol, t2);
    } else {
      float tb = smoothstep(0.0, -0.35, elev);
      col = mix(horizonCol * 0.88, belowCol, tb);
    }

    // Soft golden Mie scattering & crisp low-angle alpine solar disc
    vec3 sunD = normalize(uSunDir);
    float sunDot = max(dot(dir, sunD), 0.0);
    float wideHalo = pow(sunDot, 5.0) * 0.34;
    float tightGlow = pow(sunDot, 36.0) * 0.55;
    float sunDisc = smoothstep(0.9965, 0.9986, sunDot) * 1.15;
    col += vec3(1.0, 0.83, 0.56) * wideHalo;
    col += vec3(1.0, 0.91, 0.72) * tightGlow;
    col += vec3(1.0, 0.97, 0.88) * sunDisc;

    // Subtle wispy high-altitude golden cirrus streaks
    if (elev > 0.03) {
      vec2 cloudUv = dir.xz / (elev + 0.22) * 1.45 + vec2(uTime * 0.004, -uTime * 0.002);
      float c = noise(cloudUv * 1.9) * 0.6 + noise(cloudUv * 4.1 + 3.2) * 0.4;
      float band = smoothstep(0.56, 0.84, c) * smoothstep(0.03, 0.18, elev) * (1.0 - smoothstep(0.55, 0.9, elev));
      vec3 cloudCol = mix(vec3(0.98, 0.92, 0.84), vec3(1.0, 0.88, 0.68), pow(sunDot, 3.0));
      col = mix(col, cloudCol, band * 0.26);
    }

    gl_FragColor = vec4(col, 1.0);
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

  const colLightGranite = new THREE.Color(0xcfc7bc);
  const colWarmGranite = new THREE.Color(0xdcc9ae);
  const colShadowSlate = new THREE.Color(0x6e7b8e);
  const colLowerHaze = new THREE.Color(0x989fa8);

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

    // Painted golden-hour valley-to-summit granite vertex tint
    const hNorm = Math.max(0, Math.min(1, y / 760));
    if (x < -120 && hNorm > 0.25) {
      tmpColor.copy(colShadowSlate).lerp(colLightGranite, hNorm * 0.55);
    } else if (x > 60 && hNorm > 0.35) {
      tmpColor.copy(colLightGranite).lerp(colWarmGranite, 0.72);
    } else {
      tmpColor.copy(colLowerHaze).lerp(colLightGranite, hNorm);
    }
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

  // Subtle flanking distant shoulder peaks far in the misty horizon
  const ridgeConfigs = [
    { x: -1350, y: -260, z: -1850, sx: 680, sy: 440, sz: 420, rot: -0.25, col: 0x8b95a6 },
    { x: 960, y: -240, z: -1780, sx: 760, sy: 470, sz: 460, rot: 0.32, col: 0x9fa3aa },
    { x: 1850, y: -280, z: -680, sx: 640, sy: 410, sz: 450, rot: 1.12, col: 0x8c96a7 },
    { x: -1820, y: -290, z: -260, sx: 620, sy: 380, sz: 420, rot: -1.1, col: 0x8f99a8 },
    { x: 240, y: -320, z: 1920, sx: 920, sy: 390, sz: 480, rot: 0.14, col: 0x989aa5 },
  ];

  const peakGeom = new THREE.ConeGeometry(1, 1, 7);
  peakGeom.translate(0, 0.5, 0);
  disposables.push(peakGeom);

  ridgeConfigs.forEach((rc, i) => {
    const pMat = new THREE.MeshStandardMaterial({
      color: rc.col,
      roughness: 0.96,
      metalness: 0.0,
      flatShading: true,
    });
    const m = new THREE.Mesh(peakGeom, pMat);
    m.position.set(rc.x, rc.y, rc.z);
    m.scale.set(rc.sx, rc.sy, rc.sz);
    m.rotation.y = rc.rot + i * 0.4;
    group.add(m);
    disposables.push(pMat);
  });

  return { group, disposables };
}

export function createGraniteSky(maxAnisotropy = 4): GraniteSkyRig {
  const group = new THREE.Group();
  group.name = 'GraniteSkyRig';

  const sunDir = new THREE.Vector3(0.32, 0.24, -0.92).normalize();
  const skyGeom = new THREE.SphereGeometry(8200, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: GRANITE_SKY_VERT,
    fragmentShader: GRANITE_SKY_FRAG,
    uniforms: {
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeom, skyMat);
  skyMesh.renderOrder = -10;
  group.add(skyMesh);

  const monolith = buildHalfDomeMonolith(maxAnisotropy);
  group.add(monolith.group);

  const backgroundColor = new THREE.Color(0xdcc2a6);
  const fog = new THREE.FogExp2(0xdcc2a6, 0.00027);

  return {
    group,
    fog,
    backgroundColor,
    update: (time: number) => {
      skyMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      skyGeom.dispose();
      skyMat.dispose();
      monolith.disposables.forEach((d) => d.dispose());
    },
  };
}
