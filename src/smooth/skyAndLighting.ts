import * as THREE from 'three';
import { LIGHTING_MOODS, type LightingMood, type SkyAndLightingRig } from '../scene/skyAndLighting';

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

    vec3 col;
    if (y >= 0.0) {
      float tMid = smoothstep(0.0, 0.32, y);
      float tZen = smoothstep(0.18, 0.92, y);
      col = mix(uHorizon, uMid, tMid);
      col = mix(col, uZenith, tZen);
    } else {
      float tNad = smoothstep(0.0, -0.5, y);
      col = mix(uHorizon, uNadir, tNad);
    }

    vec3 sd = normalize(uSunDir);
    float sunDot = max(0.0, dot(d, sd));
    float halo = pow(sunDot, 8.0) * 0.38 + pow(sunDot, 48.0) * 0.42;
    col += uSunColor * halo;

    float discDist = length(d - sd);
    float disc = 1.0 - smoothstep(uSunSize * 0.72, uSunSize * 1.08, discDist);
    col = mix(col, uSunColor * 1.45, disc);

    if (uStars > 0.01 && y > 0.04) {
      vec3 cell = floor(d * 220.0);
      float rnd = hash31(cell);
      if (rnd > 0.994) {
        float twinkle = 0.7 + 0.3 * sin(uTime * 2.1 + rnd * 120.0);
        float horizonFade = smoothstep(0.04, 0.35, y);
        col += vec3(0.92, 0.96, 1.0) * uStars * horizonFade * twinkle * 0.7;
      }
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Smooth cartoon sky with a round sun, used only by the smooth-style preview. */
export function createSmoothSkyAndLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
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
      uSunSize: { value: m.sunSize * 1.15 },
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
  skyMesh.name = 'SmoothSkyDome';
  scene.add(skyMesh);

  const fog = new THREE.FogExp2(m.fogColor, m.fogDensity * 0.82);
  scene.fog = fog;
  scene.background = new THREE.Color(m.fogColor);

  const hemiLight = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiIntensity * 1.05);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(m.keyColor, m.keyIntensity);
  keyLight.position.set(m.sunDir[0] * 450, m.sunDir[1] * 450 + 180, m.sunDir[2] * 450);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 1600;
  keyLight.shadow.camera.left = -780;
  keyLight.shadow.camera.right = 780;
  keyLight.shadow.camera.top = 780;
  keyLight.shadow.camera.bottom = -780;
  keyLight.shadow.bias = -0.0008;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight(m.rimColor, m.rimIntensity * 0.72);
  rimLight.position.set(-m.sunDir[0] * 360, 140, -m.sunDir[2] * 360);
  scene.add(rimLight);

  const applyMood = (mood: LightingMood, r: THREE.WebGLRenderer) => {
    const cfg = LIGHTING_MOODS[mood];
    skyMat.uniforms.uZenith.value.setHex(cfg.zenithColor);
    skyMat.uniforms.uMid.value.setHex(cfg.midSkyColor);
    skyMat.uniforms.uHorizon.value.setHex(cfg.horizonColor);
    skyMat.uniforms.uNadir.value.setHex(cfg.nadirColor);
    skyMat.uniforms.uSunColor.value.setHex(cfg.sunColor);
    skyMat.uniforms.uSunDir.value.set(...cfg.sunDir).normalize();
    skyMat.uniforms.uSunSize.value = cfg.sunSize * 1.15;
    skyMat.uniforms.uStars.value = cfg.starIntensity;

    fog.color.setHex(cfg.fogColor);
    fog.density = cfg.fogDensity * 0.82;
    scene.background = new THREE.Color(cfg.fogColor);

    keyLight.color.setHex(cfg.keyColor);
    keyLight.intensity = cfg.keyIntensity;
    keyLight.position.set(cfg.sunDir[0] * 450, cfg.sunDir[1] * 450 + 180, cfg.sunDir[2] * 450);

    hemiLight.color.setHex(cfg.hemiSky);
    hemiLight.groundColor.setHex(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity * 1.05;

    rimLight.color.setHex(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity * 0.72;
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
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}
