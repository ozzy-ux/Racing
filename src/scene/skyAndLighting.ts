import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WORLD_SCALE } from './trackMath';

export type LightingMood = 'twilight' | 'daybreak' | 'starlight' | 'rainforest';

interface MoodConfig {
  label: string;
  zenithColor: number;
  midSkyColor: number;
  horizonColor: number;
  nadirColor: number;
  sunColor: number;
  sunDir: [number, number, number];
  sunSize: number;
  starIntensity: number;
  fogColor: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  exposure: number;
  cloudTint: number;
  crystalEmissive: number;
  waterfallGlow: number;
}

export const LIGHTING_MOODS: Record<LightingMood, MoodConfig> = {
  twilight: {
    label: 'Twilight',
    zenithColor: 0x13204a,
    midSkyColor: 0x383e78,
    horizonColor: 0xdc9fb2,
    nadirColor: 0x243059,
    sunColor: 0xffdab5,
    sunDir: [-0.58, 0.28, -0.77],
    sunSize: 0.048,
    starIntensity: 0.65,
    fogColor: 0x6f6896,
    fogDensity: 0.00078 / WORLD_SCALE,
    keyColor: 0xffd5ad,
    keyIntensity: 2.85,
    hemiSky: 0xccdcff,
    hemiGround: 0x6c6591,
    hemiIntensity: 2.35,
    rimColor: 0x7ce8ff,
    rimIntensity: 1.4,
    exposure: 1.2,
    cloudTint: 0xf4dde8,
    crystalEmissive: 0.85,
    waterfallGlow: 1.05,
  },
  daybreak: {
    label: 'Daybreak',
    zenithColor: 0x1552a8,
    midSkyColor: 0x4b9fe3,
    horizonColor: 0xffd8ab,
    nadirColor: 0x7eb8dc,
    sunColor: 0xfff2cc,
    sunDir: [0.55, 0.36, -0.75],
    sunSize: 0.046,
    starIntensity: 0.0,
    fogColor: 0xb2d8ef,
    fogDensity: 0.00072 / WORLD_SCALE,
    keyColor: 0xfff1cc,
    keyIntensity: 3.15,
    hemiSky: 0xd8eeff,
    hemiGround: 0x8eaac4,
    hemiIntensity: 2.25,
    rimColor: 0x8be9ff,
    rimIntensity: 1.05,
    exposure: 1.12,
    cloudTint: 0xf2f7fd,
    crystalEmissive: 0.7,
    waterfallGlow: 0.92,
  },
  starlight: {
    label: 'Starlight',
    zenithColor: 0x060f24,
    midSkyColor: 0x10244d,
    horizonColor: 0x265980,
    nadirColor: 0x0b1a33,
    sunColor: 0xd4f0ff,
    sunDir: [-0.48, 0.46, -0.74],
    sunSize: 0.04,
    starIntensity: 1.0,
    fogColor: 0x183454,
    fogDensity: 0.00086 / WORLD_SCALE,
    keyColor: 0xb4dcff,
    keyIntensity: 2.05,
    hemiSky: 0x8cb4f0,
    hemiGround: 0x3b537a,
    hemiIntensity: 2.15,
    rimColor: 0x4beeff,
    rimIntensity: 1.5,
    exposure: 1.24,
    cloudTint: 0x6b89b5,
    crystalEmissive: 1.12,
    waterfallGlow: 1.24,
  },
  rainforest: {
    label: 'Alpine Mist',
    zenithColor: 0x163454,
    midSkyColor: 0x356480,
    horizonColor: 0xa6c4cc,
    nadirColor: 0x1e384d,
    sunColor: 0xf0f7ff,
    sunDir: [-0.42, 0.44, -0.79],
    sunSize: 0.052,
    starIntensity: 0.0,
    fogColor: 0x7394a6,
    fogDensity: 0.00082 / WORLD_SCALE,
    keyColor: 0xf2f7ff,
    keyIntensity: 2.75,
    hemiSky: 0xc2e2f2,
    hemiGround: 0x455869,
    hemiIntensity: 2.35,
    rimColor: 0x80e0ff,
    rimIntensity: 1.35,
    exposure: 1.16,
    cloudTint: 0xd8e4ed,
    crystalEmissive: 0.92,
    waterfallGlow: 1.12,
  },
};

export interface SkyAndLightingRig {
  skyMesh: THREE.Mesh;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  fog: THREE.FogExp2;
  applyMood: (mood: LightingMood, renderer: THREE.WebGLRenderer) => void;
  update: (time: number) => void;
  dispose: () => void;
}

const SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uNadir;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uSunSize;
  uniform float uStars;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 d = normalize(vWorldDir);
    float y = d.y;

    // Smooth multi-stop atmospheric sky gradient
    vec3 col;
    if (y >= 0.0) {
      float tMid = smoothstep(0.0, 0.28, y);
      float tZen = smoothstep(0.22, 0.88, y);
      col = mix(uHorizon, uMid, tMid);
      col = mix(col, uZenith, tZen);
    } else {
      float tNad = smoothstep(0.0, -0.45, y);
      col = mix(uHorizon, uNadir, tNad);
    }

    // Soft atmospheric horizon glow halo around the sun azimuth
    vec3 sd = normalize(uSunDir);
    float sunDot = max(0.0, dot(d, sd));
    float halo = pow(sunDot, 9.0) * 0.36 + pow(sunDot, 56.0) * 0.34;
    col += uSunColor * halo;

    // Crisp smooth solar / lunar disc with gentle corona edge
    float discDist = length(d - sd);
    float disc = 1.0 - smoothstep(uSunSize * 0.82, uSunSize * 1.06, discDist);
    float corona = exp(-discDist * 16.0) * 0.32;
    col += uSunColor * corona;
    col = mix(col, uSunColor * 1.38, disc);

    // Delicate round pinpoint stars in upper sky (twilight & starlight)
    if (uStars > 0.01 && y > 0.04) {
      vec3 scaled = d * 145.0;
      vec3 cell = floor(scaled);
      vec3 f = fract(scaled) - 0.5;
      float rnd = hash31(cell);
      if (rnd > 0.991) {
        float starDist = length(f);
        float spot = 1.0 - smoothstep(0.08, 0.32, starDist);
        float twinkle = 0.72 + 0.28 * sin(uTime * 2.1 + rnd * 120.0);
        float horizonFade = smoothstep(0.04, 0.32, y);
        col += vec3(0.92, 0.96, 1.0) * spot * uStars * horizonFade * twinkle * 0.95;
      }
    }

    // Subtle aurora ribbon hint at high night elevation
    if (uStars > 0.8 && y > 0.08 && y < 0.55) {
      float wave = sin(d.x * 5.0 + uTime * 0.12) * 0.12 + sin(d.z * 7.0 - uTime * 0.08) * 0.08;
      float band = smoothstep(0.18, 0.0, abs(y - 0.30 + wave));
      col += mix(vec3(0.06, 0.65, 0.72), vec3(0.45, 0.25, 0.82), 0.5 + 0.5 * sin(d.x * 3.0)) * band * 0.2;
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSkyAndLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  _isSoftwareGl: boolean,
  initialMood: LightingMood
): SkyAndLightingRig {
  const m = LIGHTING_MOODS[initialMood];

  const skyGeo = new THREE.SphereGeometry(2800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(m.zenithColor) },
      uMid: { value: new THREE.Color(m.midSkyColor) },
      uHorizon: { value: new THREE.Color(m.horizonColor) },
      uNadir: { value: new THREE.Color(m.nadirColor) },
      uSunColor: { value: new THREE.Color(m.sunColor) },
      uSunDir: { value: new THREE.Vector3(...m.sunDir).normalize() },
      uSunSize: { value: m.sunSize },
      uStars: { value: m.starIntensity },
      uTime: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  scene.add(skyMesh);

  const fog = new THREE.FogExp2(m.fogColor, m.fogDensity);
  scene.fog = fog;
  scene.background = new THREE.Color(m.fogColor);

  // Warm/cool 3-point sky lighting rig
  const hemiLight = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiIntensity);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(m.keyColor, m.keyIntensity);
  keyLight.position.set(m.sunDir[0] * 450, m.sunDir[1] * 450 + 180, m.sunDir[2] * 450);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(m.rimColor, m.rimIntensity);
  rimLight.position.set(-m.sunDir[0] * 360, 140, -m.sunDir[2] * 360);
  scene.add(rimLight);

  // Lightweight procedural studio IBL so metallic rims, trim, steel rails, and glossy paint pop crisply
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.62;
  roomEnv.dispose();
  pmremGenerator.dispose();

  const applyMood = (mood: LightingMood, r: THREE.WebGLRenderer) => {
    const cfg = LIGHTING_MOODS[mood];
    skyMat.uniforms.uZenith.value.setHex(cfg.zenithColor);
    skyMat.uniforms.uMid.value.setHex(cfg.midSkyColor);
    skyMat.uniforms.uHorizon.value.setHex(cfg.horizonColor);
    skyMat.uniforms.uNadir.value.setHex(cfg.nadirColor);
    skyMat.uniforms.uSunColor.value.setHex(cfg.sunColor);
    skyMat.uniforms.uSunDir.value.set(...cfg.sunDir).normalize();
    skyMat.uniforms.uSunSize.value = cfg.sunSize;
    skyMat.uniforms.uStars.value = cfg.starIntensity;

    fog.color.setHex(cfg.fogColor);
    fog.density = cfg.fogDensity;
    scene.background = new THREE.Color(cfg.fogColor);

    keyLight.color.setHex(cfg.keyColor);
    keyLight.intensity = cfg.keyIntensity;
    keyLight.position.set(cfg.sunDir[0] * 450, cfg.sunDir[1] * 450 + 180, cfg.sunDir[2] * 450);

    hemiLight.color.setHex(cfg.hemiSky);
    hemiLight.groundColor.setHex(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    rimLight.color.setHex(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity;
    rimLight.position.set(-cfg.sunDir[0] * 360, 140, -cfg.sunDir[2] * 360);

    r.toneMappingExposure = cfg.exposure;
  };

  applyMood(initialMood, renderer);

  return {
    skyMesh,
    keyLight,
    hemiLight,
    rimLight,
    fog,
    applyMood,
    update: (time: number) => {
      skyMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      scene.environment = null;
      envTarget.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}
