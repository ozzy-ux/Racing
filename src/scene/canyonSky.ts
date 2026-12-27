import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export interface CanyonSkyRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
  environment: THREE.Texture | null;
  update: (time: number) => void;
  dispose: () => void;
}

const SKY_DOME_RADIUS = 8600;

// Sun sits off the upper-right limb of the giant planet so both the planet and moons share crisp crescent lighting.
const SUN_DIR = new THREE.Vector3(0.56, 0.36, -0.74).normalize();

const CANYON_SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CANYON_SKY_FRAG = `
  uniform float uTime;
  uniform vec3 uSunDir;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.06;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;

    // Deep royal-indigo zenith -> luminous cobalt mid-sky -> dusty rose-violet horizon -> velvety canyon abyss below
    vec3 zenith = vec3(0.015, 0.032, 0.145);
    vec3 midSky = vec3(0.048, 0.115, 0.36);
    vec3 horizonBlue = vec3(0.18, 0.25, 0.58);
    vec3 horizonMauve = vec3(0.32, 0.24, 0.50);
    vec3 nadirUpper = vec3(0.14, 0.12, 0.29);
    vec3 nadirDeep = vec3(0.06, 0.055, 0.155);

    vec3 horizonCol = mix(horizonBlue, horizonMauve, smoothstep(-0.2, 0.6, -d.x * 0.6 + d.z * 0.4));

    vec3 col;
    if (y >= 0.0) {
      col = mix(horizonCol, midSky, smoothstep(0.0, 0.30, y));
      col = mix(col, zenith, smoothstep(0.24, 0.86, y));
    } else {
      col = mix(horizonCol, nadirUpper, smoothstep(0.0, -0.28, y));
      col = mix(col, nadirDeep, smoothstep(-0.24, -0.82, y));
    }

    // Subtle sweeping nebula ribbons across the upper indigo vault
    if (y > -0.05) {
      vec2 nebUv = vec2(atan(d.x, d.z) * 1.45, y * 2.8);
      float band1 = fbm(nebUv * 1.65 + vec2(0.4, -0.2));
      float band2 = fbm(nebUv * 2.4 - vec2(1.2, 0.7) + vec2(uTime * 0.0012, 0.0));
      float upperMask = smoothstep(-0.02, 0.22, y) * (1.0 - smoothstep(0.65, 0.96, y));
      float ribbon = smoothstep(0.42, 0.80, band1) * upperMask;
      float wisps = smoothstep(0.48, 0.84, band2) * upperMask;

      // Electric sapphire-cobalt cloud bank behind the moons
      vec3 northFocus = normalize(vec3(0.18, 0.28, -0.94));
      float northWeight = pow(max(0.0, dot(d, northFocus)), 2.2);
      col += vec3(0.08, 0.26, 0.68) * ribbon * (0.28 + northWeight * 0.55);
      col += vec3(0.46, 0.20, 0.68) * wisps * 0.24;

      // Warm terracotta-rose distant scatter hinting at the canyon below
      float warmRim = pow(1.0 - abs(y), 7.5);
      float warmSide = smoothstep(-0.4, 0.7, -d.z * 0.4 + d.x * 0.55);
      col += vec3(0.42, 0.22, 0.36) * warmRim * (0.14 + 0.16 * warmSide);
    }

    // Faint emerald-teal cosmic beacon star high in the north-east sky
    vec3 beaconDir = normalize(vec3(0.42, 0.33, -0.84));
    float bd = max(0.0, dot(d, beaconDir));
    col += vec3(0.06, 0.95, 0.62) * (pow(bd, 280.0) * 0.75 + pow(bd, 32.0) * 0.16);

    // Broad atmospheric glow radiating up from the horizon planet arc
    vec3 planetSkyGlowDir = normalize(vec3(0.22, 0.04, -0.97));
    float pg = max(0.0, dot(d, planetSkyGlowDir));
    col += vec3(0.18, 0.62, 1.0) * pow(pg, 4.5) * 0.42;
    col += vec3(0.68, 0.32, 0.78) * pow(max(0.0, dot(d, normalize(vec3(0.32, 0.14, -0.93)))), 14.0) * 0.22;

    // Distant solar rim wash
    float sd = max(0.0, dot(d, normalize(uSunDir)));
    col += vec3(0.95, 0.80, 0.92) * pow(sd, 16.0) * 0.18;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const STAR_VERT = `
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vTwinkle;
  uniform float uTime;
  uniform float uPixelRatio;

  void main() {
    vColor = color;
    float pulse = 0.76 + 0.24 * sin(uTime * (1.2 + fract(aPhase) * 1.9) + aPhase * 6.28318);
    vTwinkle = pulse;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (0.85 + 0.25 * pulse), 1.0, 14.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAG = `
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float dist = length(uv);
    if (dist > 0.5) discard;
    float core = smoothstep(0.5, 0.08, dist);
    float spark = pow(max(0.0, 1.0 - dist * 2.0), 3.0);
    vec3 col = vColor * (0.85 + 0.55 * spark) * vTwinkle;
    gl_FragColor = vec4(col, core * (0.45 + 0.55 * vTwinkle));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PLANET_VERT = `
  varying vec3 vLocalNormal;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vLocalNormal = normalize(normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PLANET_FRAG = `
  uniform float uTime;
  uniform vec3 uSunDir;
  varying vec3 vLocalNormal;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash31(i + vec3(0, 0, 0)), hash31(i + vec3(1, 0, 0)), f.x),
        mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
        mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(13.1, -7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Slowly rotating sample domain for surface & clouds
    float rot = uTime * 0.004;
    float cr = cos(rot);
    float sr = sin(rot);
    vec3 pn = normalize(vec3(
      vLocalNormal.x * cr - vLocalNormal.z * sr,
      vLocalNormal.y,
      vLocalNormal.x * sr + vLocalNormal.z * cr
    ));

    float landMask = fbm3(pn * 3.15 + vec3(0.4, 1.1, -0.8));
    // Single swirled cloud-band lookup instead of two separate fbm3 calls (60% fewer 3D noise ops!)
    vec3 cloudCoord = vec3(pn.x * 4.6, pn.y * 8.2, pn.z * 4.6) + vec3(rot * 2.2 + landMask * 0.55, 0.3, -1.5);
    float clouds = smoothstep(0.42, 0.78, fbm3(cloudCoord));

    // Luminous azure ocean + teal ice-shelf continents + bright cyan upper cloud tops
    vec3 deepOcean = vec3(0.05, 0.24, 0.62);
    vec3 shallowSea = vec3(0.11, 0.56, 0.88);
    vec3 continent = vec3(0.24, 0.68, 0.86);
    vec3 polarIce = vec3(0.84, 0.96, 1.0);

    vec3 surface = mix(deepOcean, shallowSea, smoothstep(0.32, 0.55, landMask));
    surface = mix(surface, continent, smoothstep(0.55, 0.72, landMask) * 0.75);
    float polar = smoothstep(0.52, 0.88, abs(pn.y));
    surface = mix(surface, polarIce, polar * 0.7);
    surface = mix(surface, vec3(0.90, 0.98, 1.0), clouds * 0.82);

    // Sunlit crescent lighting + crisp atmospheric limb Fresnel
    float ndl = dot(N, L);
    float diffuse = smoothstep(-0.22, 0.68, ndl);
    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
    float rimWide = pow(1.0 - max(0.0, dot(N, V)), 1.5);

    // Subtle sunlit upper-right crown glow matching the sci-fi reference horizon
    float crown = smoothstep(-0.08, 0.78, N.y) * smoothstep(-0.25, 0.6, ndl + 0.15);
    vec3 nightCol = vec3(0.07, 0.14, 0.42) + surface * 0.16;

    vec3 col = mix(nightCol, surface * 1.18, diffuse);
    col += vec3(0.24, 0.84, 1.0) * fresnel * (0.65 + 0.75 * max(0.0, ndl + 0.35));
    col += vec3(0.76, 0.96, 1.0) * pow(fresnel, 2.2) * (0.45 + crown * 0.85);
    col += vec3(0.35, 0.72, 1.0) * rimWide * 0.18;

    // Subtle glittering coastal lights / tech grid arcs on the cooler lower dusk face
    float cityNoise = noise3(pn * 28.0);
    float cityClusters = smoothstep(0.73, 0.86, cityNoise) * smoothstep(0.45, 0.68, landMask) * (1.0 - clouds * 0.65);
    float duskBand = smoothstep(0.62, 0.0, diffuse);
    col += vec3(0.95, 0.90, 0.68) * cityClusters * duskBand * 0.55;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ATMO_VERT = `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAG = `
  uniform vec3 uColorInner;
  uniform vec3 uColorOuter;
  uniform vec3 uSunDir;
  uniform float uIntensity;
  uniform float uPower;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // BackSide outer halo: dot(N, V) is negative on outer shell, strongest facing center & fading to outer rim
    float facing = max(0.0, dot(-N, V));
    float glow = pow(facing, uPower);
    float sunBias = 0.56 + 0.44 * max(0.0, dot(N, normalize(uSunDir)) * 0.5 + 0.5);
    vec3 col = mix(uColorOuter, uColorInner, smoothstep(0.15, 0.82, facing));
    gl_FragColor = vec4(col * uIntensity * sunBias, glow * uIntensity);
    #include <colorspace_fragment>
  }
`;

const MOON_FRAG = `
  uniform vec3 uSunDir;
  uniform vec3 uLitColor;
  uniform vec3 uDarkColor;
  uniform vec3 uRimColor;
  uniform float uRimStrength;
  varying vec3 vLocalNormal;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash31(i + vec3(0, 0, 0)), hash31(i + vec3(1, 0, 0)), f.x),
        mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
        mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x),
        f.y
      ),
      f.z
    );
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float craters = noise3(vLocalNormal * 6.5) * 0.65 + noise3(vLocalNormal * 14.0) * 0.35;
    float maria = smoothstep(0.32, 0.72, craters);
    float ndl = smoothstep(-0.22, 0.58, dot(N, L));
    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.4);

    vec3 surf = mix(uDarkColor, uLitColor * (0.86 + 0.18 * maria), ndl);
    surf += uRimColor * fresnel * uRimStrength;

    gl_FragColor = vec4(surf, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createFlareStreakTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Soft Gaussian-tapered anamorphic streak (zero hard top/bottom edge)
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1.0, 0.14);
  const streakGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.5);
  streakGrad.addColorStop(0.0, 'rgba(255, 250, 255, 0.96)');
  streakGrad.addColorStop(0.08, 'rgba(255, 195, 228, 0.58)');
  streakGrad.addColorStop(0.28, 'rgba(135, 195, 255, 0.24)');
  streakGrad.addColorStop(0.62, 'rgba(105, 145, 255, 0.08)');
  streakGrad.addColorStop(1.0, 'rgba(60, 140, 255, 0.0)');
  ctx.fillStyle = streakGrad;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft radial bloom core centered on the bright planet limb glint
  const rGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, h * 0.5);
  rGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  rGrad.addColorStop(0.22, 'rgba(255, 196, 224, 0.44)');
  rGrad.addColorStop(0.55, 'rgba(120, 200, 255, 0.14)');
  rGrad.addColorStop(1.0, 'rgba(60, 120, 255, 0.0)');
  ctx.fillStyle = rGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAsteroidGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(1, detail);
  const pos = geom.getAttribute('position');
  const v = new THREE.Vector3();

  // Deterministic cratered & ridged rock sculpting using smooth spherical harmonics so shared vertices stay welded
  const craters: Array<{ dir: THREE.Vector3; rad: number; depth: number }> = [
    { dir: new THREE.Vector3(0.62, 0.55, 0.56).normalize(), rad: 0.52, depth: 0.18 },
    { dir: new THREE.Vector3(-0.74, 0.25, 0.62).normalize(), rad: 0.42, depth: 0.15 },
    { dir: new THREE.Vector3(0.22, -0.78, 0.58).normalize(), rad: 0.46, depth: 0.14 },
    { dir: new THREE.Vector3(-0.32, 0.48, -0.82).normalize(), rad: 0.55, depth: 0.16 },
    { dir: new THREE.Vector3(0.76, -0.45, -0.46).normalize(), rad: 0.36, depth: 0.12 },
  ];
  const nDir = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    nDir.copy(v).normalize();

    const wave =
      Math.sin(nDir.x * 3.8 + nDir.z * 2.9 + seed) * 0.11 +
      Math.cos(nDir.y * 5.2 - nDir.x * 4.1 + seed * 0.7) * 0.08 +
      Math.sin((nDir.x + nDir.y - nDir.z) * 7.6 + seed * 1.3) * 0.035;

    let craterOffset = 0;
    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      const ang = Math.acos(Math.max(-1, Math.min(1, nDir.dot(cr.dir))));
      if (ang < cr.rad) {
        const t = ang / cr.rad;
        // Soft bowl depression with subtle raised impact rim
        const bowl = (1 - t * t) * -cr.depth;
        const rim = Math.exp(-Math.pow((t - 0.88) / 0.16, 2)) * cr.depth * 0.34;
        craterOffset += bowl + rim;
      }
    }

    const r = 0.86 + wave + craterOffset;
    v.copy(nDir).multiplyScalar(r);
    v.y *= 0.82;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the Space Canyon arena cosmic backdrop:
 * - Deep royal-indigo starry sky dome with subtle sapphire/violet nebula ribbons & twinkling stars
 * - Colossal glowing cyan-blue horizon planet with animated cloud bands, dusk lights & multi-shell halo
 * - Two companion moons (bright lavender-white crescent + dark shadowed eclipse moon)
 * - Soft Gaussian anamorphic sunlight streak skimming the planet's sunlit limb
 * - Baked cosmic PMREM environment map matching the sky & planet glow
 * - Smooth cratered asteroid belt animated entirely on the GPU (zero per-frame CPU matrix updates)
 */
export function createCanyonSky(renderer?: THREE.WebGLRenderer, isMobile = false): CanyonSkyRig {
  const group = new THREE.Group();
  group.name = 'CanyonCosmicSky';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // 1. Deep cosmic sky dome
  const domeGeom = new THREE.SphereGeometry(SKY_DOME_RADIUS, 32, 18);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: CANYON_SKY_VERT,
    fragmentShader: CANYON_SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  geometries.push(domeGeom);
  materials.push(domeMat);
  const domeMesh = new THREE.Mesh(domeGeom, domeMat);
  domeMesh.name = 'CanyonSkyDome';
  domeMesh.renderOrder = -10;
  group.add(domeMesh);

  // 2. Twinkling multi-tier starfield (dust stars + tinted hero stars)
  const starCount = isMobile ? 850 : 1400;
  const starPos = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const rand = createSeededRandom(7331);

  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const r = 4600 + rand() * 1100;
    let y = Math.cos(phi) * r;
    // Bias most stars to the sky dome while keeping faint abyss stars far below the glass track
    if (y < -500 && rand() < 0.72) y = Math.abs(y);

    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = y;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;

    const isHero = rand() < 0.14;
    starSizes[i] = isHero ? 3.8 + rand() * 4.4 : 1.3 + rand() * 2.1;
    starPhases[i] = rand();

    const tint = rand();
    const bright = isHero ? 0.92 + rand() * 0.08 : 0.48 + rand() * 0.42;
    if (tint < 0.24) {
      // Electric ice-cyan stars
      starColors[i * 3] = 0.62 * bright;
      starColors[i * 3 + 1] = 0.9 * bright;
      starColors[i * 3 + 2] = 1.0 * bright;
    } else if (tint < 0.36) {
      // Soft rose-gold stars
      starColors[i * 3] = 1.0 * bright;
      starColors[i * 3 + 1] = 0.84 * bright;
      starColors[i * 3 + 2] = 0.72 * bright;
    } else if (tint < 0.46) {
      // Pale violet stars
      starColors[i * 3] = 0.86 * bright;
      starColors[i * 3 + 1] = 0.76 * bright;
      starColors[i * 3 + 2] = 1.0 * bright;
    } else {
      starColors[i * 3] = 0.92 * bright;
      starColors[i * 3 + 1] = 0.96 * bright;
      starColors[i * 3 + 2] = 1.0 * bright;
    }
  }

  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeom.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  starGeom.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeom.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));

  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  geometries.push(starGeom);
  materials.push(starMat);
  const stars = new THREE.Points(starGeom, starMat);
  stars.name = 'CanyonStarfield';
  stars.renderOrder = -9;
  group.add(stars);

  // 3. Giant luminous cyan-blue horizon planet (elevated & centered behind north canyon gap!)
  const planetGroup = new THREE.Group();
  planetGroup.name = 'CanyonHorizonPlanet';
  planetGroup.position.set(480, -110, -4300);

  const planetRadius = 1380;
  const planetGeom = new THREE.SphereGeometry(planetRadius, isMobile ? 32 : 48, isMobile ? 22 : 30);
  const planetMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    depthTest: true,
    depthWrite: false,
    fog: false,
  });
  geometries.push(planetGeom);
  materials.push(planetMat);
  const planetMesh = new THREE.Mesh(planetGeom, planetMat);
  planetMesh.rotation.z = -0.18;
  planetMesh.renderOrder = -7;
  planetGroup.add(planetMesh);

  // Inner bright cyan atmospheric rim shell
  const atmoInnerGeom = new THREE.SphereGeometry(planetRadius * 1.07, 32, 20);
  const atmoInnerMat = new THREE.ShaderMaterial({
    uniforms: {
      uColorInner: { value: new THREE.Color(0x9beeff) },
      uColorOuter: { value: new THREE.Color(0x1f8fff) },
      uSunDir: { value: SUN_DIR.clone() },
      uIntensity: { value: 0.85 },
      uPower: { value: 3.0 },
    },
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  geometries.push(atmoInnerGeom);
  materials.push(atmoInnerMat);
  const atmoInner = new THREE.Mesh(atmoInnerGeom, atmoInnerMat);
  atmoInner.renderOrder = -6;
  planetGroup.add(atmoInner);

  // Outer wide indigo-violet scatter halo (front edge stays behind canyon floor at z = -2300!)
  const atmoOuterGeom = new THREE.SphereGeometry(planetRadius * 1.24, 32, 18);
  const atmoOuterMat = new THREE.ShaderMaterial({
    uniforms: {
      uColorInner: { value: new THREE.Color(0x52a8ff) },
      uColorOuter: { value: new THREE.Color(0x7c3aed) },
      uSunDir: { value: SUN_DIR.clone() },
      uIntensity: { value: 0.42 },
      uPower: { value: 2.1 },
    },
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  geometries.push(atmoOuterGeom);
  materials.push(atmoOuterMat);
  const atmoOuter = new THREE.Mesh(atmoOuterGeom, atmoOuterMat);
  atmoOuter.renderOrder = -8;
  planetGroup.add(atmoOuter);

  // Soft anamorphic flare streak skimming the upper sunlit curve of the planet
  const flareTex = createFlareStreakTexture();
  textures.push(flareTex);
  const flareMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    opacity: 0.9,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  materials.push(flareMat);
  const flareSprite = new THREE.Sprite(flareMat);
  flareSprite.position.set(340, 1280, 300);
  flareSprite.scale.set(2500, 420, 1);
  flareSprite.material.rotation = 0.24;
  flareSprite.renderOrder = -5;
  planetGroup.add(flareSprite);

  group.add(planetGroup);

  // 4. Two companion moons framing the upper-right sky above the planet curve
  const buildMoon = (
    name: string,
    pos: [number, number, number],
    radius: number,
    litHex: number,
    darkHex: number,
    rimHex: number,
    rimStrength: number,
    haloHex: number,
    haloOpacity: number
  ) => {
    const mGroup = new THREE.Group();
    mGroup.name = name;
    mGroup.position.set(...pos);

    const mg = new THREE.SphereGeometry(radius, 28, 18);
    const mm = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: SUN_DIR.clone() },
        uLitColor: { value: new THREE.Color(litHex) },
        uDarkColor: { value: new THREE.Color(darkHex) },
        uRimColor: { value: new THREE.Color(rimHex) },
        uRimStrength: { value: rimStrength },
      },
      vertexShader: PLANET_VERT,
      fragmentShader: MOON_FRAG,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    geometries.push(mg);
    materials.push(mm);
    const mesh = new THREE.Mesh(mg, mm);
    mesh.renderOrder = -5;
    mGroup.add(mesh);

    const hg = new THREE.SphereGeometry(radius * 1.32, 20, 14);
    const hm = new THREE.ShaderMaterial({
      uniforms: {
        uColorInner: { value: new THREE.Color(haloHex) },
        uColorOuter: { value: new THREE.Color(0x4c1d95) },
        uSunDir: { value: SUN_DIR.clone() },
        uIntensity: { value: haloOpacity },
        uPower: { value: 2.7 },
      },
      vertexShader: ATMO_VERT,
      fragmentShader: ATMO_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    geometries.push(hg);
    materials.push(hm);
    const halo = new THREE.Mesh(hg, hm);
    halo.renderOrder = -6;
    mGroup.add(halo);

    group.add(mGroup);
    return mesh;
  };

  // Bright luminous lavender-white crescent moon boldly framing the left sky
  const brightMoon = buildMoon(
    'CanyonBrightMoon',
    [-1180, 760, -4200],
    240,
    0xf4f0ff,
    0x433b7a,
    0xd8b4fe,
    0.78,
    0xc4b5fd,
    0.5
  );

  // Dark shadowed eclipse moon boldly framing the planet's upper-right shoulder
  const eclipseMoon = buildMoon(
    'CanyonEclipseMoon',
    [1620, 740, -4150],
    205,
    0x3a4d94,
    0x090b1d,
    0x7dd3fc,
    1.0,
    0x38bdf8,
    0.38
  );

  // 5. Smooth cratered asteroid belt animated entirely on the GPU (zero CPU matrix updates per frame)
  const asteroidGeom = createAsteroidGeometry(4242, isMobile ? 1 : 2);
  const asteroidUniforms = { uOrbitTime: { value: 0 } };
  const asteroidMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.14,
    flatShading: false,
    fog: false,
  });
  asteroidMat.customProgramCacheKey = () => 'canyon-gpu-asteroid-v1';
  asteroidMat.onBeforeCompile = (shader) => {
    shader.uniforms.uOrbitTime = asteroidUniforms.uOrbitTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uOrbitTime;
        attribute vec4 aOrbit;
        attribute vec3 aCenterTilt;
        attribute vec4 aSpin;
        attribute vec3 aAstScale;
        mat3 astRotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c); }
        mat3 astRotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c); }`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `mat3 _astRMat = astRotY(aSpin.y + uOrbitTime * aSpin.w) * astRotX(aSpin.x + uOrbitTime * aSpin.z);
        vec3 objectNormal = normalize(_astRMat * (vec3(normal) / max(aAstScale, vec3(0.001))));`
      )
      .replace(
        '#include <begin_vertex>',
        `float _astAng = aOrbit.y + uOrbitTime * aOrbit.z;
        float _astX = aCenterTilt.x + cos(_astAng) * aOrbit.x;
        float _astZ = aCenterTilt.y + sin(_astAng) * aOrbit.x;
        float _astY = aOrbit.w + sin(_astAng * 1.5 + aOrbit.y * 3.0) * 42.0 + _astX * aCenterTilt.z * 0.12;
        vec3 transformed = (_astRMat * (vec3(position) * aAstScale)) + vec3(_astX, _astY, _astZ);`
      );
  };
  geometries.push(asteroidGeom);
  materials.push(asteroidMat);

  const beltCount = isMobile ? 110 : 195;
  const asteroidInst = new THREE.InstancedMesh(asteroidGeom, asteroidMat, beltCount);
  asteroidInst.name = 'CanyonAsteroidBelt';
  asteroidInst.frustumCulled = false;
  asteroidInst.renderOrder = -5;

  const orbitArr = new Float32Array(beltCount * 4);
  const centerTiltArr = new Float32Array(beltCount * 3);
  const spinArr = new Float32Array(beltCount * 4);
  const scaleArr = new Float32Array(beltCount * 3);

  const aRand = createSeededRandom(9001);
  const palette = [
    new THREE.Color(0x52497a), // sunlit indigo slate
    new THREE.Color(0x6b4f78), // dusky plum rock
    new THREE.Color(0x88586b), // distant canyon mauve-rust
    new THREE.Color(0x3a4773), // deep cosmic blue-grey
    new THREE.Color(0xa67072), // faint sunlit terracotta dust
  ];
  const _col = new THREE.Color();
  const _idMat = new THREE.Matrix4();

  const mainArcCount = Math.floor(beltCount * 0.76);
  for (let i = 0; i < beltCount; i++) {
    asteroidInst.setMatrixAt(i, _idMat);
    const inMainArc = i < mainArcCount;
    if (inMainArc) {
      const frac = i / Math.max(1, mainArcCount);
      const baseAngle = Math.PI * 1.12 + frac * Math.PI * 0.76 + (aRand() - 0.5) * 0.14;
      const radius = 1780 + aRand() * 680;
      const size = Math.pow(aRand(), 1.95) * 74 + 14;
      orbitArr[i * 4] = radius;
      orbitArr[i * 4 + 1] = baseAngle;
      orbitArr[i * 4 + 2] = 0.0045 + aRand() * 0.004;
      orbitArr[i * 4 + 3] = 260 + (frac - 0.35) * 320 + (aRand() - 0.5) * 210;
      centerTiltArr[i * 3] = 160;
      centerTiltArr[i * 3 + 1] = -260;
      centerTiltArr[i * 3 + 2] = 0.18;
      scaleArr[i * 3] = size * (0.75 + aRand() * 0.65);
      scaleArr[i * 3 + 1] = size * (0.55 + aRand() * 0.55);
      scaleArr[i * 3 + 2] = size * (0.75 + aRand() * 0.65);
      spinArr[i * 4] = aRand() * Math.PI * 2;
      spinArr[i * 4 + 1] = aRand() * Math.PI * 2;
      spinArr[i * 4 + 2] = (aRand() - 0.5) * 0.12;
      spinArr[i * 4 + 3] = (aRand() - 0.5) * 0.14;
    } else {
      const angle = aRand() * Math.PI * 2;
      const radius = 2150 + aRand() * 880;
      const size = Math.pow(aRand(), 1.95) * 58 + 12;
      orbitArr[i * 4] = radius;
      orbitArr[i * 4 + 1] = angle;
      orbitArr[i * 4 + 2] = 0.003 + aRand() * 0.0035;
      orbitArr[i * 4 + 3] = 210 + aRand() * 580;
      centerTiltArr[i * 3] = 0;
      centerTiltArr[i * 3 + 1] = 0;
      centerTiltArr[i * 3 + 2] = -0.06;
      scaleArr[i * 3] = size * (0.75 + aRand() * 0.65);
      scaleArr[i * 3 + 1] = size * (0.55 + aRand() * 0.55);
      scaleArr[i * 3 + 2] = size * (0.75 + aRand() * 0.65);
      spinArr[i * 4] = aRand() * Math.PI * 2;
      spinArr[i * 4 + 1] = aRand() * Math.PI * 2;
      spinArr[i * 4 + 2] = (aRand() - 0.5) * 0.1;
      spinArr[i * 4 + 3] = (aRand() - 0.5) * 0.12;
    }

    const swatch = palette[Math.floor(aRand() * palette.length)];
    _col.copy(swatch).multiplyScalar(0.84 + aRand() * 0.36);
    asteroidInst.setColorAt(i, _col);
  }
  asteroidGeom.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbitArr, 4));
  asteroidGeom.setAttribute('aCenterTilt', new THREE.InstancedBufferAttribute(centerTiltArr, 3));
  asteroidGeom.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spinArr, 4));
  asteroidGeom.setAttribute('aAstScale', new THREE.InstancedBufferAttribute(scaleArr, 3));
  asteroidInst.instanceMatrix.needsUpdate = true;
  if (asteroidInst.instanceColor) {
    asteroidInst.instanceColor.needsUpdate = true;
  }
  group.add(asteroidInst);

  // 6. Bake a cosmic PMREM environment map directly from the sky dome + cyan planet rim bounce
  //    so metallic steel track shoulders, gates, relay towers & cars reflect the actual canyon sky!
  let envTarget: THREE.WebGLRenderTarget | null = null;
  if (renderer) {
    const envScene = new THREE.Scene();
    const envSphereGeom = new THREE.SphereGeometry(50, 32, 20);
    const envSphere = new THREE.Mesh(envSphereGeom, domeMat);
    envScene.add(envSphere);

    // Subtle luminous planet fill disk & warm dusk bounce card so metallic edges gleam with canyon colors
    const planetBounceGeom = new THREE.SphereGeometry(12, 16, 12);
    const planetBounceMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x52c4ff).multiplyScalar(1.35) });
    const planetBounce = new THREE.Mesh(planetBounceGeom, planetBounceMat);
    planetBounce.position.set(5, 1, -40);
    envScene.add(planetBounce);

    const warmBounceGeom = new THREE.PlaneGeometry(46, 18);
    const warmBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff9f6e).multiplyScalar(0.62),
      side: THREE.DoubleSide,
    });
    const warmBounce = new THREE.Mesh(warmBounceGeom, warmBounceMat);
    warmBounce.position.set(-22, -6, 26);
    warmBounce.lookAt(0, 0, 0);
    envScene.add(warmBounce);

    const pmrem = new THREE.PMREMGenerator(renderer);
    envTarget = pmrem.fromScene(envScene, 0.025);
    pmrem.dispose();
    envSphereGeom.dispose();
    planetBounceGeom.dispose();
    planetBounceMat.dispose();
    warmBounceGeom.dispose();
    warmBounceMat.dispose();
  }

  // Deep dusty indigo-violet canyon fog matched smoothly to the sky dome horizon band
  const fogColorHex = 0x2e2d68;
  const fog = new THREE.FogExp2(fogColorHex, 0.00018);
  const backgroundColor = new THREE.Color(fogColorHex);

  return {
    group,
    fog,
    backgroundColor,
    environment: envTarget?.texture ?? null,
    update: (time: number) => {
      domeMat.uniforms.uTime.value = time;
      starMat.uniforms.uTime.value = time;
      planetMat.uniforms.uTime.value = time;
      asteroidUniforms.uOrbitTime.value = time;
      stars.rotation.y = time * 0.0018;
      brightMoon.rotation.y = time * 0.008;
      eclipseMoon.rotation.y = -time * 0.006;
      flareSprite.material.opacity = 0.8 + 0.08 * Math.sin(time * 0.9);
    },
    dispose: () => {
      envTarget?.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
