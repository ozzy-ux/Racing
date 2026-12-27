import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WORLD_SCALE } from './trackMath';

export interface DaylightConfig {
  zenithColor: number;
  midSkyColor: number;
  horizonColor: number;
  nadirColor: number;
  sunColor: number;
  sunDir: [number, number, number];
  sunSize: number;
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
}

/** One locked daylight look, tuned so flat-shaded cars stay readable. */
export const DAYLIGHT: DaylightConfig = {
  zenithColor: 0x1574bc,
  midSkyColor: 0x3498cc,
  horizonColor: 0xa9d6ea,
  nadirColor: 0x8fc4dc,
  sunColor: 0xfff4d2,
  sunDir: [0.48, 0.52, -0.7],
  sunSize: 0.046,
  fogColor: 0xb7d8ea,
  fogDensity: 0.00028 / WORLD_SCALE,
  keyColor: 0xfff1d0,
  keyIntensity: 2.5,
  hemiSky: 0xd7eeff,
  hemiGround: 0xc4a078,
  hemiIntensity: 1.62,
  rimColor: 0xb9dcff,
  rimIntensity: 0.62,
  exposure: 1.05,
};

export interface SkyAndLightingRig {
  skyMesh: THREE.Mesh;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  fog: THREE.FogExp2;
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

  varying vec3 vWorldDir;

  void main() {
    vec3 d = normalize(vWorldDir);
    float y = d.y;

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

    vec3 sd = normalize(uSunDir);
    float sunDot = max(0.0, dot(d, sd));
    float halo = pow(sunDot, 12.0) * 0.28 + pow(sunDot, 72.0) * 0.32;
    col += uSunColor * halo;

    float discDist = length(d - sd);
    float disc = 1.0 - smoothstep(uSunSize * 0.82, uSunSize * 1.08, discDist);
    col = mix(col, uSunColor * 1.2, disc);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSkyAndLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  _isSoftwareGl: boolean,
  skipEnvironment = false
): SkyAndLightingRig {
  const m = DAYLIGHT;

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

  const hemiLight = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiIntensity);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(m.keyColor, m.keyIntensity);
  keyLight.position.set(m.sunDir[0] * 450, m.sunDir[1] * 450 + 180, m.sunDir[2] * 450);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(m.rimColor, m.rimIntensity);
  rimLight.position.set(-m.sunDir[0] * 360, 140, -m.sunDir[2] * 360);
  scene.add(rimLight);

  let envTarget: THREE.WebGLRenderTarget | null = null;
  if (!skipEnvironment) {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.48;
    roomEnv.dispose();
    pmremGenerator.dispose();
  }

  renderer.toneMappingExposure = m.exposure;

  return {
    skyMesh,
    keyLight,
    hemiLight,
    rimLight,
    fog,
    update: () => {},
    dispose: () => {
      scene.environment = null;
      envTarget?.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}
