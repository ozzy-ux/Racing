import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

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
      float tHigh = smoothstep(0.22, 0.85, y);
      col = mix(uHorizonColor, uMidSkyColor, tLow);
      col = mix(col, uZenithColor, tHigh);
    } else {
      col = mix(uHorizonColor, uBelowColor, smoothstep(0.0, -0.35, y));
    }

    // Soft bright sun disc + golden-peach atmospheric bloom
    float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
    col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 10.0) * 0.28;
    col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9965, 0.9992, sunDot) * 1.1;

    // Gentle sunlit drifting high wisps / clouds
    if (y > 0.04) {
      vec2 uv = dir.xz / (y + 0.24) * 1.65;
      float c = fbm(uv + vec2(uTime * 0.008, -uTime * 0.004));
      float puff = smoothstep(0.49, 0.78, c) * smoothstep(0.04, 0.22, y) * (1.0 - smoothstep(0.62, 0.95, y));
      vec3 cloudCol = mix(vec3(0.84, 0.9, 0.98), vec3(1.0, 0.99, 0.95), smoothstep(0.5, 0.8, c + sunDot * 0.2));
      col = mix(col, cloudCol, puff * 0.72);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSanctumSky(renderer?: THREE.WebGLRenderer, isMobile = false): SanctumSkyRig {
  const group = new THREE.Group();
  group.name = 'SunstoneSanctumSky';

  const disposables: Array<{ dispose: () => void }> = [];
  const sunDir = new THREE.Vector3(0.42, 0.56, -0.71).normalize();

  const skyGeo = new THREE.SphereGeometry(5200, 32, 20);
  const skyUniforms = {
    uSunDir: { value: sunDir },
    uZenithColor: { value: new THREE.Color('#286fe0') },
    uMidSkyColor: { value: new THREE.Color('#6db4f5') },
    uHorizonColor: { value: new THREE.Color('#d8eef9') },
    uBelowColor: { value: new THREE.Color('#5a86b8') },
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

  // Layered distant misty snow-capped alpine mountain ring matching the concept art horizon
  const rand = createSeededRandom(7321);
  const ringSpecs = [
    { radius: 1380, count: 28, baseY: -120, minH: 230, maxH: 430, color: 0x6f99c9, snow: 0xeaf4fc, snowStart: 0.56 },
    { radius: 1920, count: 34, baseY: -140, minH: 340, maxH: 620, color: 0x89b2de, snow: 0xf4f9ff, snowStart: 0.5 },
  ];

  for (const spec of ringSpecs) {
    const peakGeo = new THREE.ConeGeometry(1, 1, 6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: spec.snow,
      roughness: 0.85,
      metalness: 0.0,
      flatShading: true,
    });
    const bodyInst = new THREE.InstancedMesh(peakGeo, bodyMat, spec.count);
    const snowInst = new THREE.InstancedMesh(peakGeo, snowMat, spec.count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < spec.count; i++) {
      const a = (i / spec.count) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const rad = spec.radius + (rand() - 0.5) * 180;
      const h = spec.minH + rand() * (spec.maxH - spec.minH);
      const w = 190 + rand() * 190;
      dummy.position.set(Math.cos(a) * rad, spec.baseY + h * 0.5, Math.sin(a) * rad);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(w, h, w * (0.78 + rand() * 0.36));
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);

      const capH = h * (1 - spec.snowStart);
      const capW = w * (1 - spec.snowStart) * 1.03;
      dummy.position.y = spec.baseY + h - capH * 0.5 + 1.2;
      dummy.scale.set(capW, capH, capW * 0.9);
      dummy.updateMatrix();
      snowInst.setMatrixAt(i, dummy.matrix);
    }
    bodyInst.instanceMatrix.needsUpdate = true;
    snowInst.instanceMatrix.needsUpdate = true;
    group.add(bodyInst, snowInst);
    disposables.push(peakGeo, bodyMat, snowMat);
  }

  // Stylized drifting sunlit cumulus cloud puffs circling high above the valley
  const cloudGroup = new THREE.Group();
  const cloudGeo = new THREE.DodecahedronGeometry(1, 1);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdbeeff,
    emissiveIntensity: 0.28,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
    fog: false,
  });
  const cloudCount = isMobile ? 14 : 24;
  for (let i = 0; i < cloudCount; i++) {
    const cluster = new THREE.Group();
    const angle = (i / cloudCount) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const dist = 760 + rand() * 720;
    const y = 210 + rand() * 190;
    cluster.position.set(Math.cos(angle) * dist, y, Math.sin(angle) * dist);
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const s = 26 + rand() * 34;
      m.scale.set(s * 1.45, s * 0.68, s * 1.05);
      m.position.set((p - (puffs - 1) * 0.5) * 32, (rand() - 0.5) * 14, (rand() - 0.5) * 20);
      cluster.add(m);
    }
    cloudGroup.add(cluster);
  }
  group.add(cloudGroup);
  disposables.push(cloudGeo, cloudMat);

  // Subtle PMREM environment from sky dome for clean sunlit car & water reflections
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
  const fog = new THREE.FogExp2('#b6daf6', 0.00042);

  return {
    group,
    fog,
    backgroundColor,
    environment,
    update: (time: number) => {
      skyUniforms.uTime.value = time;
      cloudGroup.rotation.y = time * 0.004;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      environment?.dispose();
    },
  };
}
