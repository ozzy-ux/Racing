import * as THREE from 'three';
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
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.04;
      a *= 0.5;
    }
    return v;
  }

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
    float halo = pow(sunDot, 7.0) * 0.28 + pow(sunDot, 42.0) * 0.42;
    col += uSunColor * halo;

    float discDist = length(d - sd);
    float disc = 1.0 - smoothstep(uSunSize * 0.78, uSunSize * 1.12, discDist);
    col = mix(col, uSunColor * 1.35, disc);

    // Subtle sunlit high-altitude cirrus wisps + drifting horizon cumulus bank
    if (y > 0.015) {
      vec2 cirrusUv = d.xz / (y + 0.24) * 1.55 + vec2(uTime * 0.0045, -uTime * 0.002);
      float cirrus = fbm(cirrusUv * vec2(1.4, 2.2));
      float cirrusMask = smoothstep(0.46, 0.82, cirrus) * smoothstep(0.04, 0.22, y) * (1.0 - smoothstep(0.58, 0.94, y));
      vec3 cirrusCol = mix(vec3(0.92, 0.96, 1.0), uSunColor * 1.08, pow(sunDot, 3.0) * 0.65);
      col = mix(col, cirrusCol, cirrusMask * 0.34);

      // Soft horizon cumulus band framing the distant archipelago
      float az = atan(d.x, d.z);
      vec2 cumUv = vec2(az * 2.8 + uTime * 0.003, y * 11.5);
      float cum = fbm(cumUv + vec2(1.7, 0.4));
      float cumBand = smoothstep(0.48, 0.78, cum) * smoothstep(0.01, 0.06, y) * (1.0 - smoothstep(0.11, 0.24, y));
      vec3 cumShadow = mix(vec3(0.68, 0.83, 0.94), vec3(0.84, 0.91, 0.97), 0.5);
      vec3 cumLit = mix(vec3(0.98, 0.99, 1.0), uSunColor * 1.06, pow(sunDot, 2.4) * 0.55);
      vec3 cumCol = mix(cumShadow, cumLit, smoothstep(0.04, 0.14, y));
      col = mix(col, cumCol, cumBand * 0.52);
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

  const hemiLight = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiIntensity);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(m.keyColor, m.keyIntensity);
  keyLight.position.set(m.sunDir[0] * 450, m.sunDir[1] * 450 + 180, m.sunDir[2] * 450);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(m.rimColor, m.rimIntensity);
  rimLight.position.set(-m.sunDir[0] * 360, 140, -m.sunDir[2] * 360);
  scene.add(rimLight);

  // Bake sunlit sky-dome PMREM reflections directly (replaces indoor RoomEnvironment)
  let envTarget: THREE.WebGLRenderTarget | null = null;
  if (!skipEnvironment) {
    const envScene = new THREE.Scene();
    const envSphereGeom = new THREE.SphereGeometry(50, 32, 20);
    const envSphere = new THREE.Mesh(envSphereGeom, skyMat);
    envScene.add(envSphere);

    // Subtle warm sunlit meadow/timber bounce from below so underside metals stay lively
    const groundBounceGeom = new THREE.CircleGeometry(42, 20);
    groundBounceGeom.rotateX(-Math.PI * 0.5);
    const groundBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xcab490).multiplyScalar(0.55),
    });
    const groundBounce = new THREE.Mesh(groundBounceGeom, groundBounceMat);
    groundBounce.position.y = -24;
    envScene.add(groundBounce);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    envTarget = pmremGenerator.fromScene(envScene, 0.025);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.62;
    pmremGenerator.dispose();
    envSphereGeom.dispose();
    groundBounceGeom.dispose();
    groundBounceMat.dispose();
  }

  renderer.toneMappingExposure = m.exposure;

  return {
    skyMesh,
    keyLight,
    hemiLight,
    rimLight,
    fog,
    update: (time: number) => {
      skyMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      scene.environment = null;
      envTarget?.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}
