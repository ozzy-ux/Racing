import * as THREE from 'three';
import { getDriftTier, type DriftTier } from './drivePhysics';

export interface KartEffectsUpdateInput {
  pos: THREE.Vector3;
  fwd: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  speed: number;
  drifting: boolean;
  driftDir: -1 | 0 | 1;
  driftCharge: number;
  boosting: boolean;
  boostTier?: DriftTier;
  wallHit: boolean;
  padTriggered: boolean;
  grounded?: boolean;
  dt: number;
}

export interface KartEffectsRig {
  group: THREE.Group;
  update: (input: KartEffectsUpdateInput) => void;
  burstAt: (pos: THREE.Vector3, colorHex: number, count?: number, upwardSpeed?: number) => void;
  burstSmokeAt: (pos: THREE.Vector3, count?: number, isWreck?: boolean) => void;
  emitDamageSmoke: (
    pos: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    carSpeed: number,
    damageLevel: number,
    withSpark: boolean
  ) => void;
  emitGravelDust: (
    pos: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    carSpeed: number
  ) => void;
  celebrateAt: (pos: THREE.Vector3, up: THREE.Vector3) => void;
  reset: () => void;
  dispose: () => void;
}

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  color: THREE.Color;
}

function createSkidRibbonTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    // Soft organic longitudinal scrub variation along the tire path
    const longNoise =
      0.86 +
      0.1 * Math.sin(v * Math.PI * 2 * 2) +
      0.04 * Math.sin(v * Math.PI * 2 * 5 + 1.3);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1); // 0..1 across tire width
      const edgeFade = Math.sin(Math.min(1, u / 0.18) * Math.PI * 0.5) *
        Math.sin(Math.min(1, (1 - u) / 0.18) * Math.PI * 0.5);
      // Realistic rubber contact profile: dual denser outer shoulders + softer inner tread
      const shoulderL = Math.exp(-Math.pow((u - 0.28) / 0.16, 2));
      const shoulderR = Math.exp(-Math.pow((u - 0.72) / 0.16, 2));
      const centerTread = Math.exp(-Math.pow((u - 0.5) / 0.28, 2)) * 0.42;
      const treadGroove = 0.88 + 0.12 * Math.sin(u * Math.PI * 10);
      const alpha = Math.max(0, Math.min(1, edgeFade * (0.35 + (shoulderL + shoulderR) * 0.55 + centerTread) * treadGroove * longNoise));

      const idx = (y * w + x) * 4;
      d[idx] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Zero-GC voxel VFX rig mounted to the scene:
 * - Rear-wheel drift sparks (cyan -> amber -> gold when mini-turbo ready)
 * - Guardrail scrape spark burst
 * - Twin exhaust boost streaks
 * - Boost-pad / turbo shockwave ring flush with the road deck
 * - Continuous painted tire skid & boost trail ribbons
 */
export function createKartEffects(): KartEffectsRig {
  const group = new THREE.Group();
  group.name = 'KartEffects';

  const SPARK_COUNT = 96;
  const STREAK_COUNT = 72;
  const MAX_RIBBON_QUADS = 960; // shared ring buffer for both rear wheels (~480 segs each)
  const RIBBON_HOLD_SEC = 8.5;
  const RIBBON_FADE_SEC = 4.5;
  const RIBBON_MAX_SEC = RIBBON_HOLD_SEC + RIBBON_FADE_SEC;
  const RIBBON_SEG_LEN = 0.72; // meters per committed quad (smooth arcs on tight drifts)

  // --- 1. Drift & Wall-Scrape Sparks ---
  const sparkGeom = new THREE.BoxGeometry(0.16, 0.16, 0.52);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeom, sparkMat, SPARK_COUNT);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 4;

  const sparks: ParticleSlot[] = Array.from({ length: SPARK_COUNT }, () => ({
    active: false,
    life: 0,
    maxLife: 0.3,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    scale: 1,
    color: new THREE.Color(0x38e8ff),
  }));
  let sparkCursor = 0;

  // --- 2. Boost Exhaust Streaks ---
  const streakGeom = new THREE.BoxGeometry(0.18, 0.14, 1.35);
  const streakMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const streakMesh = new THREE.InstancedMesh(streakGeom, streakMat, STREAK_COUNT);
  streakMesh.frustumCulled = false;
  streakMesh.renderOrder = 4;

  const streaks: ParticleSlot[] = Array.from({ length: STREAK_COUNT }, () => ({
    active: false,
    life: 0,
    maxLife: 0.25,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    scale: 1,
    color: new THREE.Color(0x38e8ff),
  }));
  let streakCursor = 0;

  // --- 3. Continuous Painted Tire Skid & Boost Trail Ribbon ---
  const skidTex = createSkidRibbonTexture();
  const vertCount = MAX_RIBBON_QUADS * 4;
  const idxCount = MAX_RIBBON_QUADS * 6;
  const ribbonPositions = new Float32Array(vertCount * 3);
  const ribbonColors = new Float32Array(vertCount * 4); // RGBA per vertex
  const ribbonUVs = new Float32Array(vertCount * 2);
  const ribbonIndices = new Uint16Array(idxCount);
  for (let q = 0; q < MAX_RIBBON_QUADS; q++) {
    const vBase = q * 4;
    const iBase = q * 6;
    ribbonIndices[iBase] = vBase;
    ribbonIndices[iBase + 1] = vBase + 1;
    ribbonIndices[iBase + 2] = vBase + 2;
    ribbonIndices[iBase + 3] = vBase + 1;
    ribbonIndices[iBase + 4] = vBase + 3;
    ribbonIndices[iBase + 5] = vBase + 2;
  }

  const ribbonGeom = new THREE.BufferGeometry();
  const ribbonPosAttr = new THREE.BufferAttribute(ribbonPositions, 3);
  const ribbonColAttr = new THREE.BufferAttribute(ribbonColors, 4);
  const ribbonUvAttr = new THREE.BufferAttribute(ribbonUVs, 2);
  ribbonPosAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonColAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonUvAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonGeom.setAttribute('position', ribbonPosAttr);
  ribbonGeom.setAttribute('color', ribbonColAttr);
  ribbonGeom.setAttribute('uv', ribbonUvAttr);
  ribbonGeom.setIndex(new THREE.BufferAttribute(ribbonIndices, 1));

  const ribbonMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: skidTex,
    vertexColors: true,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeom, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 2;

  const quadAges = new Float32Array(MAX_RIBBON_QUADS);
  const quadActive = new Uint8Array(MAX_RIBBON_QUADS);
  const quadBaseAlphaA = new Float32Array(MAX_RIBBON_QUADS);
  const quadBaseAlphaB = new Float32Array(MAX_RIBBON_QUADS);
  let ribbonCursor = 0;
  let activeRibbonQuads = 0;

  interface WheelTrailState {
    hasPrev: boolean;
    liveQuad: number;
    prevPos: THREE.Vector3;
    prevLeft: THREE.Vector3;
    prevRight: THREE.Vector3;
    prevColor: THREE.Color;
    prevAlpha: number;
    prevV: number;
    paintRamp: number;
  }
  const wheelTrails: [WheelTrailState, WheelTrailState] = [
    {
      hasPrev: false,
      liveQuad: -1,
      prevPos: new THREE.Vector3(),
      prevLeft: new THREE.Vector3(),
      prevRight: new THREE.Vector3(),
      prevColor: new THREE.Color(0x1e150e),
      prevAlpha: 0,
      prevV: 0,
      paintRamp: 0,
    },
    {
      hasPrev: false,
      liveQuad: -1,
      prevPos: new THREE.Vector3(),
      prevLeft: new THREE.Vector3(),
      prevRight: new THREE.Vector3(),
      prevColor: new THREE.Color(0x1e150e),
      prevAlpha: 0,
      prevV: 0,
      paintRamp: 0,
    },
  ];

  // --- 4. Expanding Shockwave Ring (boost pad / mini-turbo burst) ---
  const ringGeom = new THREE.RingGeometry(1.4, 2.2, 24);
  ringGeom.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shockRing = new THREE.Mesh(ringGeom, ringMat);
  shockRing.visible = false;
  shockRing.renderOrder = 5;
  let ringLife = 0;
  const RING_MAX_LIFE = 0.42;

  // --- 5. Spinning Voxel Debris & Victory Confetti Burst Pool ---
  const DEBRIS_COUNT = 180;
  const debrisGeom = new THREE.BoxGeometry(0.36, 0.36, 0.36);
  const debrisMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeom, debrisMat, DEBRIS_COUNT);
  debrisMesh.frustumCulled = false;
  debrisMesh.renderOrder = 5;

  const debris: ParticleSlot[] = Array.from({ length: DEBRIS_COUNT }, () => ({
    active: false,
    life: 0,
    maxLife: 0.85,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    scale: 1,
    color: new THREE.Color(0xff4d6d),
  }));
  const debrisRot = new Float32Array(DEBRIS_COUNT * 3);
  const debrisSpin = new Float32Array(DEBRIS_COUNT * 3);
  const debrisGravity = new Float32Array(DEBRIS_COUNT);
  let debrisCursor = 0;

  // --- 6. Low-Poly Engine Damage Smoke Puffs (flat-shaded faceted clouds) ---
  const SMOKE_COUNT = 128;
  const smokeGeom = new THREE.DodecahedronGeometry(0.32, 0);
  const smokeMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    flatShading: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeom, smokeMat, SMOKE_COUNT);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 3;

  const smoke: ParticleSlot[] = Array.from({ length: SMOKE_COUNT }, () => ({
    active: false,
    life: 0,
    maxLife: 0.9,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    scale: 1,
    color: new THREE.Color(0x94a3b8),
  }));
  const smokeEndScale = new Float32Array(SMOKE_COUNT);
  const smokeRot = new Float32Array(SMOKE_COUNT * 3);
  const smokeSpin = new Float32Array(SMOKE_COUNT * 3);
  let smokeCursor = 0;

  group.add(sparkMesh, streakMesh, ribbonMesh, shockRing, debrisMesh, smokeMesh);

  // Pre-allocated scratch helpers (zero GC per frame)
  const _mat4 = new THREE.Matrix4();
  const _zeroMat4 = new THREE.Matrix4().makeScale(0, 0, 0);
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _pos = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _upY = new THREE.Vector3(0, 1, 0);
  const _wheelPos = new THREE.Vector3();
  const _moveDir = new THREE.Vector3();
  const _sideAxis = new THREE.Vector3();
  const _currLeft = new THREE.Vector3();
  const _currRight = new THREE.Vector3();
  const _colCyan = new THREE.Color(0x38e8ff);
  const _colGold = new THREE.Color(0xfbbf24);
  const _colWhite = new THREE.Color(0xf8fafc);
  const _colCoral = new THREE.Color(0xff6b4a);
  const _colSkid = new THREE.Color(0x1f140d);
  const _colSmokeLight = new THREE.Color(0xe2e8f0);
  const _colSmokeMid = new THREE.Color(0x64748b);
  const _colSmokeDark = new THREE.Color(0x1f2937);
  const _colEmber = new THREE.Color(0xff6b1a);
  const _colGravelDust = new THREE.Color(0xc9ab82);
  const _tmpColor = new THREE.Color();
  const _markCol = new THREE.Color();

  // Initialize hidden matrices so nothing flashes at world origin
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkMesh.setMatrixAt(i, _zeroMat4);
    sparkMesh.setColorAt(i, _colCyan);
  }
  for (let i = 0; i < STREAK_COUNT; i++) {
    streakMesh.setMatrixAt(i, _zeroMat4);
    streakMesh.setColorAt(i, _colCyan);
  }
  for (let i = 0; i < DEBRIS_COUNT; i++) {
    debrisMesh.setMatrixAt(i, _zeroMat4);
    debrisMesh.setColorAt(i, _colGold);
  }
  for (let i = 0; i < SMOKE_COUNT; i++) {
    smokeMesh.setMatrixAt(i, _zeroMat4);
    smokeMesh.setColorAt(i, _colSmokeMid);
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  streakMesh.instanceMatrix.needsUpdate = true;
  debrisMesh.instanceMatrix.needsUpdate = true;
  smokeMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  if (streakMesh.instanceColor) streakMesh.instanceColor.needsUpdate = true;
  if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
  if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;

  let prevBoosting = false;
  let sparkAccum = 0;
  let streakAccum = 0;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const spawnSpark = (
    origin: THREE.Vector3,
    vel: THREE.Vector3,
    color: THREE.Color,
    maxLife: number,
    scale: number
  ) => {
    const slot = sparks[sparkCursor];
    sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.pos.copy(origin);
    slot.vel.copy(vel);
    slot.scale = scale;
    slot.color.copy(color);
  };

  const spawnStreak = (
    origin: THREE.Vector3,
    vel: THREE.Vector3,
    color: THREE.Color,
    maxLife: number,
    scale: number
  ) => {
    const slot = streaks[streakCursor];
    streakCursor = (streakCursor + 1) % STREAK_COUNT;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.pos.copy(origin);
    slot.vel.copy(vel);
    slot.scale = scale;
    slot.color.copy(color);
  };

  const triggerRing = (pos: THREE.Vector3, up: THREE.Vector3, color: THREE.Color) => {
    shockRing.position.copy(pos).addScaledVector(up, 0.25);
    shockRing.quaternion.setFromUnitVectors(_upY, up);
    shockRing.scale.setScalar(1);
    ringMat.color.copy(color);
    ringMat.opacity = 0.92;
    shockRing.visible = true;
    ringLife = RING_MAX_LIFE;
  };

  const _euler = new THREE.Euler();
  const _debrisCol = new THREE.Color();
  const _confettiPalette = [0xfbbf24, 0x38e8ff, 0xff4d6d, 0xc084fc, 0x34d399, 0xf8fafc];

  const burstAt = (pos: THREE.Vector3, colorHex: number, count = 26, upwardSpeed = 12) => {
    _debrisCol.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const idx = debrisCursor;
      debrisCursor = (debrisCursor + 1) % DEBRIS_COUNT;
      const slot = debris[idx];
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.55 + rand() * 0.55;
      slot.pos.copy(pos);
      slot.pos.y += 0.6 + rand() * 0.8;
      const angle = rand() * Math.PI * 2;
      const spd = 6 + rand() * 16;
      slot.vel.set(Math.cos(angle) * spd, upwardSpeed * (0.45 + rand() * 0.9), Math.sin(angle) * spd);
      slot.scale = 0.75 + rand() * 1.15;
      slot.color.copy(rand() > 0.25 ? _debrisCol : _colWhite);
      debrisRot[idx * 3] = rand() * 6.28;
      debrisRot[idx * 3 + 1] = rand() * 6.28;
      debrisRot[idx * 3 + 2] = rand() * 6.28;
      debrisSpin[idx * 3] = (rand() - 0.5) * 14;
      debrisSpin[idx * 3 + 1] = (rand() - 0.5) * 14;
      debrisSpin[idx * 3 + 2] = (rand() - 0.5) * 14;
      debrisGravity[idx] = 26;
    }
  };

  const spawnSmoke = (
    origin: THREE.Vector3,
    vel: THREE.Vector3,
    color: THREE.Color,
    maxLife: number,
    startScale: number,
    endScale: number
  ) => {
    const idx = smokeCursor;
    smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
    const slot = smoke[idx];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.pos.copy(origin);
    slot.vel.copy(vel);
    slot.scale = startScale;
    slot.color.copy(color);
    smokeEndScale[idx] = endScale;
    smokeRot[idx * 3] = rand() * 6.28;
    smokeRot[idx * 3 + 1] = rand() * 6.28;
    smokeRot[idx * 3 + 2] = rand() * 6.28;
    smokeSpin[idx * 3] = (rand() - 0.5) * 3.2;
    smokeSpin[idx * 3 + 1] = (rand() - 0.5) * 3.2;
    smokeSpin[idx * 3 + 2] = (rand() - 0.5) * 3.2;
  };

  const burstSmokeAt = (pos: THREE.Vector3, count = 10, isWreck = false) => {
    for (let k = 0; k < count; k++) {
      _pos.copy(pos);
      _pos.x += (rand() - 0.5) * 1.4;
      _pos.y += 0.55 + rand() * 0.85;
      _pos.z += (rand() - 0.5) * 1.4;
      const angle = rand() * Math.PI * 2;
      const spd = isWreck ? 3.5 + rand() * 9.5 : 2.0 + rand() * 5.8;
      _dir.set(Math.cos(angle) * spd, (isWreck ? 5.5 : 3.2) + rand() * (isWreck ? 6.5 : 3.5), Math.sin(angle) * spd);
      const col = isWreck && rand() > 0.68 ? _colEmber : rand() > 0.45 ? _colSmokeDark : _colSmokeMid;
      spawnSmoke(
        _pos,
        _dir,
        col,
        (isWreck ? 0.85 : 0.6) + rand() * 0.45,
        isWreck ? 0.95 + rand() * 0.45 : 0.68 + rand() * 0.3,
        isWreck ? 2.45 + rand() * 0.75 : 1.75 + rand() * 0.45
      );
    }
  };

  const emitDamageSmoke = (
    pos: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    carSpeed: number,
    damageLevel: number,
    withSpark: boolean
  ) => {
    if (damageLevel <= 0.1) return;
    // Anchor at front hood seam so smoke streams naturally back across the car
    _pos
      .copy(pos)
      .addScaledVector(fwd, 1.35 + (rand() - 0.5) * 0.35)
      .addScaledVector(right, (rand() - 0.5) * 0.65)
      .addScaledVector(up, 1.12 + rand() * 0.18);

    const trailSpeed = Math.min(20, Math.abs(carSpeed) * 0.28);
    _dir
      .set(0, 0, 0)
      .addScaledVector(fwd, -trailSpeed - (rand() - 0.3) * 2.4)
      .addScaledVector(right, (rand() - 0.5) * 2.2)
      .addScaledVector(up, 3.0 + damageLevel * 2.4 + rand() * 1.6);

    if (damageLevel >= 0.85) {
      // Critical (1 HP): thick dark charcoal smoke + occasional ember puff
      const col = rand() > 0.86 ? _colEmber : rand() > 0.28 ? _colSmokeDark : _colSmokeMid;
      spawnSmoke(_pos, _dir, col, 0.62 + rand() * 0.34, 0.66 + rand() * 0.22, 1.75 + rand() * 0.55);
    } else if (damageLevel >= 0.55) {
      // Heavy (2 HP): dense mid-grey smoke
      const col = rand() > 0.38 ? _colSmokeMid : _colSmokeDark;
      spawnSmoke(_pos, _dir, col, 0.56 + rand() * 0.28, 0.52 + rand() * 0.18, 1.38 + rand() * 0.4);
    } else {
      // Worn (3 HP): light thin white-grey wisps
      spawnSmoke(_pos, _dir, _colSmokeLight, 0.48 + rand() * 0.24, 0.36 + rand() * 0.14, 0.96 + rand() * 0.28);
    }

    if (withSpark && damageLevel >= 0.85) {
      for (let k = 0; k < 2; k++) {
        _dir
          .set(0, 0, 0)
          .addScaledVector(right, (rand() - 0.5) * 6.5)
          .addScaledVector(up, 4.2 + rand() * 4.5)
          .addScaledVector(fwd, -trailSpeed * 0.8 - 2.0 + (rand() - 0.5) * 3.0);
        spawnSpark(_pos, _dir, rand() > 0.45 ? _colEmber : _colGold, 0.22 + rand() * 0.16, 1.15);
      }
    }
  };

  const emitGravelDust = (
    pos: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    carSpeed: number
  ) => {
    const absSpd = Math.abs(carSpeed);
    if (absSpd < 10) return;
    const side = rand() > 0.5 ? 1 : -1;
    _pos
      .copy(pos)
      .addScaledVector(fwd, -1.35 + (rand() - 0.5) * 0.4)
      .addScaledVector(right, side * (0.95 + rand() * 0.25))
      .addScaledVector(up, 0.22 + rand() * 0.12);
    _dir
      .set(0, 0, 0)
      .addScaledVector(fwd, -Math.min(12, absSpd * 0.2) - rand() * 2.5)
      .addScaledVector(right, side * (1.8 + rand() * 2.2))
      .addScaledVector(up, 1.8 + rand() * 2.2);
    spawnSmoke(_pos, _dir, _colGravelDust, 0.42 + rand() * 0.26, 0.34 + rand() * 0.14, 1.15 + rand() * 0.35);
  };

  const celebrateAt = (pos: THREE.Vector3, up: THREE.Vector3) => {
    for (let k = 0; k < 56; k++) {
      const idx = debrisCursor;
      debrisCursor = (debrisCursor + 1) % DEBRIS_COUNT;
      const slot = debris[idx];
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 1.8 + rand() * 1.4;
      slot.pos.copy(pos).addScaledVector(up, 2.5 + rand() * 3.5);
      slot.pos.x += (rand() - 0.5) * 12;
      slot.pos.z += (rand() - 0.5) * 12;
      const angle = rand() * Math.PI * 2;
      const spd = 4 + rand() * 12;
      slot.vel.set(Math.cos(angle) * spd, 12 + rand() * 16, Math.sin(angle) * spd);
      slot.scale = 0.7 + rand() * 0.9;
      slot.color.setHex(_confettiPalette[k % _confettiPalette.length]);
      debrisRot[idx * 3] = rand() * 6.28;
      debrisRot[idx * 3 + 1] = rand() * 6.28;
      debrisRot[idx * 3 + 2] = rand() * 6.28;
      debrisSpin[idx * 3] = (rand() - 0.5) * 12;
      debrisSpin[idx * 3 + 1] = (rand() - 0.5) * 12;
      debrisSpin[idx * 3 + 2] = (rand() - 0.5) * 12;
      debrisGravity[idx] = 10.5;
    }
  };

  const writeQuad = (
    q: number,
    aL: THREE.Vector3,
    aR: THREE.Vector3,
    bL: THREE.Vector3,
    bR: THREE.Vector3,
    r0: number,
    g0: number,
    b0: number,
    a0: number,
    r1: number,
    g1: number,
    b1: number,
    a1: number,
    v0: number,
    v1: number
  ) => {
    const vBase = q * 4;
    const pOff = vBase * 3;
    ribbonPositions[pOff] = aL.x;
    ribbonPositions[pOff + 1] = aL.y;
    ribbonPositions[pOff + 2] = aL.z;
    ribbonPositions[pOff + 3] = aR.x;
    ribbonPositions[pOff + 4] = aR.y;
    ribbonPositions[pOff + 5] = aR.z;
    ribbonPositions[pOff + 6] = bL.x;
    ribbonPositions[pOff + 7] = bL.y;
    ribbonPositions[pOff + 8] = bL.z;
    ribbonPositions[pOff + 9] = bR.x;
    ribbonPositions[pOff + 10] = bR.y;
    ribbonPositions[pOff + 11] = bR.z;

    const cOff = vBase * 4;
    ribbonColors[cOff] = r0;
    ribbonColors[cOff + 1] = g0;
    ribbonColors[cOff + 2] = b0;
    ribbonColors[cOff + 3] = a0;
    ribbonColors[cOff + 4] = r0;
    ribbonColors[cOff + 5] = g0;
    ribbonColors[cOff + 6] = b0;
    ribbonColors[cOff + 7] = a0;
    ribbonColors[cOff + 8] = r1;
    ribbonColors[cOff + 9] = g1;
    ribbonColors[cOff + 10] = b1;
    ribbonColors[cOff + 11] = a1;
    ribbonColors[cOff + 12] = r1;
    ribbonColors[cOff + 13] = g1;
    ribbonColors[cOff + 14] = b1;
    ribbonColors[cOff + 15] = a1;

    const uOff = vBase * 2;
    ribbonUVs[uOff] = 0;
    ribbonUVs[uOff + 1] = v0;
    ribbonUVs[uOff + 2] = 1;
    ribbonUVs[uOff + 3] = v0;
    ribbonUVs[uOff + 4] = 0;
    ribbonUVs[uOff + 5] = v1;
    ribbonUVs[uOff + 6] = 1;
    ribbonUVs[uOff + 7] = v1;
  };

  const reset = () => {
    ringLife = 0;
    shockRing.visible = false;
    prevBoosting = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparks[i].active = false;
      sparkMesh.setMatrixAt(i, _zeroMat4);
    }
    for (let i = 0; i < STREAK_COUNT; i++) {
      streaks[i].active = false;
      streakMesh.setMatrixAt(i, _zeroMat4);
    }
    for (let q = 0; q < MAX_RIBBON_QUADS; q++) {
      quadActive[q] = 0;
      quadAges[q] = 0;
      quadBaseAlphaA[q] = 0;
      quadBaseAlphaB[q] = 0;
      const cOff = q * 16;
      ribbonColors[cOff + 3] = 0;
      ribbonColors[cOff + 7] = 0;
      ribbonColors[cOff + 11] = 0;
      ribbonColors[cOff + 15] = 0;
    }
    for (const wt of wheelTrails) {
      wt.hasPrev = false;
      wt.liveQuad = -1;
      wt.prevAlpha = 0;
      wt.paintRamp = 0;
      wt.prevV = 0;
    }
    activeRibbonQuads = 0;
    for (let i = 0; i < DEBRIS_COUNT; i++) {
      debris[i].active = false;
      debrisMesh.setMatrixAt(i, _zeroMat4);
    }
    for (let i = 0; i < SMOKE_COUNT; i++) {
      smoke[i].active = false;
      smokeMesh.setMatrixAt(i, _zeroMat4);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    streakMesh.instanceMatrix.needsUpdate = true;
    ribbonColAttr.clearUpdateRanges();
    ribbonColAttr.needsUpdate = true;
    debrisMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
  };

  const update = (input: KartEffectsUpdateInput) => {
    const {
      pos,
      fwd,
      right,
      up,
      speed,
      drifting,
      driftCharge,
      boosting,
      boostTier = 0,
      wallHit,
      padTriggered,
      grounded = true,
      dt,
    } = input;
    const absSpeed = Math.abs(speed);

    // Trigger expanding shockwave on boost pad or fresh mini/super-turbo
    if (padTriggered || (boosting && !prevBoosting)) {
      const ringColor = padTriggered ? _colGold : boostTier === 2 ? _colWhite : _colCyan;
      triggerRing(pos, up, ringColor);
    }
    prevBoosting = boosting;

    // Emit rear-wheel drift sparks using unified Tier 0/1/2 thresholds
    if (drifting && absSpeed > 16) {
      const tier = getDriftTier(driftCharge);
      sparkAccum += dt * (tier === 2 ? 138 : tier === 1 ? 108 : 72);
      const sparkScale = tier === 2 ? 1.52 : tier === 1 ? 1.28 : 0.95;
      while (sparkAccum >= 1) {
        sparkAccum -= 1;
        const side = rand() > 0.5 ? 1 : -1;
        const sparkColor =
          tier === 2
            ? rand() > 0.35
              ? _colWhite
              : _colCyan
            : tier === 1
              ? _colGold
              : _colCyan;
        _pos
          .copy(pos)
          .addScaledVector(fwd, -1.25)
          .addScaledVector(right, side * 1.15)
          .addScaledVector(up, 0.22);
        const spreadR = (rand() - 0.5) * 6 + side * (2.5 + rand() * 3.5);
        const spreadU = 2.8 + rand() * 4.5;
        const spreadB = -6 - absSpeed * 0.22 - rand() * 4;
        _dir
          .set(0, 0, 0)
          .addScaledVector(right, spreadR)
          .addScaledVector(up, spreadU)
          .addScaledVector(fwd, spreadB);
        spawnSpark(_pos, _dir, sparkColor, 0.18 + rand() * 0.16, sparkScale);
      }
    } else {
      sparkAccum = 0;
    }

    // Emit guardrail scrape sparks
    if (wallHit && absSpeed > 10) {
      for (let k = 0; k < 4; k++) {
        const side = rand() > 0.5 ? 1 : -1;
        _pos
          .copy(pos)
          .addScaledVector(fwd, (rand() - 0.5) * 1.4)
          .addScaledVector(right, side * 1.35)
          .addScaledVector(up, 0.55);
        _dir
          .set(0, 0, 0)
          .addScaledVector(right, -side * (2 + rand() * 4))
          .addScaledVector(up, 3.5 + rand() * 5)
          .addScaledVector(fwd, -4 - rand() * 6);
        spawnSpark(_pos, _dir, rand() > 0.4 ? _colCoral : _colGold, 0.22 + rand() * 0.18, 1.35);
      }
    }

    // Emit twin exhaust boost streaks
    if (boosting) {
      streakAccum += dt * 78;
      while (streakAccum >= 1) {
        streakAccum -= 1;
        const side = rand() > 0.5 ? 1 : -1;
        _pos
          .copy(pos)
          .addScaledVector(fwd, -1.9)
          .addScaledVector(right, side * (0.48 + rand() * 0.18))
          .addScaledVector(up, 0.52 + (rand() - 0.5) * 0.14);
        _dir
          .set(0, 0, 0)
          .addScaledVector(fwd, -26 - rand() * 14)
          .addScaledVector(right, (rand() - 0.5) * 2.5)
          .addScaledVector(up, (rand() - 0.5) * 1.8);
        _tmpColor.copy(rand() > 0.35 ? _colCyan : rand() > 0.4 ? _colGold : _colWhite);
        spawnStreak(_pos, _dir, _tmpColor, 0.14 + rand() * 0.11, 0.9 + rand() * 0.65);
      }
    } else {
      streakAccum = 0;
    }

    // Continuous painted tire skid & boost trail ribbons glued to both rear wheels
    const shouldPaint = grounded && (drifting || boosting) && absSpeed > 14;
    let ribbonPosDirty = false;
    let ribbonColDirty = false;
    let ribbonUvDirty = false;
    let posMinQ = MAX_RIBBON_QUADS;
    let posMaxQ = -1;
    let colMinQ = MAX_RIBBON_QUADS;
    let colMaxQ = -1;
    const markPosQuad = (q: number) => {
      if (q < posMinQ) posMinQ = q;
      if (q > posMaxQ) posMaxQ = q;
      ribbonPosDirty = true;
      ribbonUvDirty = true;
    };
    const markColQuad = (q: number) => {
      if (q < colMinQ) colMinQ = q;
      if (q > colMaxQ) colMaxQ = q;
      ribbonColDirty = true;
    };

    const chargeRatio = Math.min(1, driftCharge / 1.8);
    // Warm dark charcoal-brown rubber on oak planks during drift; aqua glow ribbon when boosting
    if (boosting && !drifting) {
      _markCol.copy(_colCyan);
    } else if (boosting && drifting) {
      _markCol.copy(_colSkid).lerp(_colCyan, 0.52);
    } else {
      _markCol.copy(_colSkid);
    }
    const targetAlpha = boosting && !drifting ? 0.48 : 0.64 + chargeRatio * 0.2;
    const halfWidth = boosting && !drifting ? 0.26 : 0.27 + chargeRatio * 0.08;

    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const wt = wheelTrails[s];
      _wheelPos
        .copy(pos)
        .addScaledVector(fwd, -1.25)
        .addScaledVector(right, side * 1.04)
        .addScaledVector(up, 0.055);

      if (!shouldPaint) {
        if (wt.hasPrev) {
          // Softly taper off the final live quad's tail edge to alpha 0 before ending the strip
          if (wt.liveQuad >= 0) {
            const q = wt.liveQuad;
            quadBaseAlphaB[q] = 0;
            const cOff = q * 16;
            ribbonColors[cOff + 11] = 0;
            ribbonColors[cOff + 15] = 0;
            markColQuad(q);
          }
          wt.hasPrev = false;
          wt.liveQuad = -1;
          wt.prevAlpha = 0;
          wt.paintRamp = 0;
        }
        continue;
      }

      if (!wt.hasPrev || _wheelPos.distanceToSquared(wt.prevPos) > 56) {
        // Begin a new continuous strip cleanly anchored at the rear wheel (with soft feathered start)
        wt.hasPrev = true;
        wt.liveQuad = -1;
        wt.paintRamp = 0;
        wt.prevPos.copy(_wheelPos);
        wt.prevLeft.copy(_wheelPos).addScaledVector(right, -halfWidth);
        wt.prevRight.copy(_wheelPos).addScaledVector(right, halfWidth);
        wt.prevColor.copy(_markCol);
        wt.prevAlpha = 0;
        wt.prevV = 0;
        continue;
      }

      _moveDir.subVectors(_wheelPos, wt.prevPos);
      const dist = _moveDir.length();
      if (dist < 0.08) continue;

      _moveDir.multiplyScalar(1 / dist);
      _sideAxis.crossVectors(_moveDir, up);
      if (_sideAxis.lengthSq() < 0.001) {
        _sideAxis.copy(right);
      } else {
        _sideAxis.normalize();
      }
      // Subtle blend with tire body right-axis so hard drifts smear slightly wider
      _currLeft.copy(_wheelPos).addScaledVector(_sideAxis, -halfWidth);
      _currRight.copy(_wheelPos).addScaledVector(_sideAxis, halfWidth);

      wt.paintRamp = Math.min(1, wt.paintRamp + dist * 0.95);
      const currAlpha = targetAlpha * wt.paintRamp;
      const currV = wt.prevV + dist * 0.35;

      // Allocate a fresh live quad connected directly to the previous committed edge
      if (wt.liveQuad < 0) {
        wt.liveQuad = ribbonCursor;
        ribbonCursor = (ribbonCursor + 1) % MAX_RIBBON_QUADS;
      }
      const q = wt.liveQuad;
      writeQuad(
        q,
        wt.prevLeft,
        wt.prevRight,
        _currLeft,
        _currRight,
        wt.prevColor.r,
        wt.prevColor.g,
        wt.prevColor.b,
        wt.prevAlpha,
        _markCol.r,
        _markCol.g,
        _markCol.b,
        currAlpha,
        wt.prevV,
        currV
      );
      if (!quadActive[q]) {
        quadActive[q] = 1;
        activeRibbonQuads++;
      }
      quadAges[q] = 0;
      quadBaseAlphaA[q] = wt.prevAlpha;
      quadBaseAlphaB[q] = currAlpha;
      markPosQuad(q);
      markColQuad(q);

      // Commit the quad once it reaches target segment length so arcs follow tight hairpins smoothly
      if (dist >= RIBBON_SEG_LEN) {
        wt.prevPos.copy(_wheelPos);
        wt.prevLeft.copy(_currLeft);
        wt.prevRight.copy(_currRight);
        wt.prevColor.copy(_markCol);
        wt.prevAlpha = currAlpha;
        wt.prevV = currV;
        wt.liveQuad = -1;
      }
    }

    // Advance sparks
    let sparkDirty = false;
    let sparkColorDirty = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const p = sparks[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        sparkMesh.setMatrixAt(i, _zeroMat4);
        sparkDirty = true;
        continue;
      }
      p.vel.y -= 18 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const s = p.scale * (1 - t * 0.72);
      _dir.copy(p.vel).normalize();
      _quat.setFromUnitVectors(_zAxis, _dir);
      _scale.set(s, s, s * (1.2 + (1 - t) * 0.8));
      _mat4.compose(p.pos, _quat, _scale);
      sparkMesh.setMatrixAt(i, _mat4);
      sparkMesh.setColorAt(i, p.color);
      sparkDirty = true;
      sparkColorDirty = true;
    }
    if (sparkDirty) sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkColorDirty && sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

    // Advance exhaust streaks
    let streakDirty = false;
    let streakColorDirty = false;
    for (let i = 0; i < STREAK_COUNT; i++) {
      const p = streaks[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        streakMesh.setMatrixAt(i, _zeroMat4);
        streakDirty = true;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const s = p.scale * (1 - t * 0.85);
      _dir.copy(p.vel).normalize();
      _quat.setFromUnitVectors(_zAxis, _dir);
      _scale.set(s, s, s * (1.3 + t * 1.1));
      _mat4.compose(p.pos, _quat, _scale);
      streakMesh.setMatrixAt(i, _mat4);
      streakMesh.setColorAt(i, p.color);
      streakDirty = true;
      streakColorDirty = true;
    }
    if (streakDirty) streakMesh.instanceMatrix.needsUpdate = true;
    if (streakColorDirty && streakMesh.instanceColor) streakMesh.instanceColor.needsUpdate = true;

    // Gradually fade aging tire-mark ribbon quads smoothly to zero (skipping loop when idle)
    if (activeRibbonQuads > 0) {
      for (let q = 0; q < MAX_RIBBON_QUADS; q++) {
        if (!quadActive[q]) continue;
        // Keep the currently stretching live quads fresh until committed
        if (q === wheelTrails[0].liveQuad || q === wheelTrails[1].liveQuad) continue;
        quadAges[q] += dt;
        const age = quadAges[q];
        if (age >= RIBBON_MAX_SEC) {
          quadActive[q] = 0;
          activeRibbonQuads--;
          const cOff = q * 16;
          ribbonColors[cOff + 3] = 0;
          ribbonColors[cOff + 7] = 0;
          ribbonColors[cOff + 11] = 0;
          ribbonColors[cOff + 15] = 0;
          markColQuad(q);
        } else if (age > RIBBON_HOLD_SEC) {
          const fade = 1 - (age - RIBBON_HOLD_SEC) / RIBBON_FADE_SEC;
          const a0 = quadBaseAlphaA[q] * fade;
          const a1 = quadBaseAlphaB[q] * fade;
          const cOff = q * 16;
          ribbonColors[cOff + 3] = a0;
          ribbonColors[cOff + 7] = a0;
          ribbonColors[cOff + 11] = a1;
          ribbonColors[cOff + 15] = a1;
          markColQuad(q);
        }
      }
    }
    if (ribbonPosDirty && posMaxQ >= posMinQ) {
      const span = posMaxQ - posMinQ + 1;
      ribbonPosAttr.clearUpdateRanges();
      ribbonPosAttr.addUpdateRange(posMinQ * 12, span * 12);
      ribbonPosAttr.needsUpdate = true;
    }
    if (ribbonColDirty && colMaxQ >= colMinQ) {
      const span = colMaxQ - colMinQ + 1;
      ribbonColAttr.clearUpdateRanges();
      ribbonColAttr.addUpdateRange(colMinQ * 16, span * 16);
      ribbonColAttr.needsUpdate = true;
    }
    if (ribbonUvDirty && posMaxQ >= posMinQ) {
      const span = posMaxQ - posMinQ + 1;
      ribbonUvAttr.clearUpdateRanges();
      ribbonUvAttr.addUpdateRange(posMinQ * 8, span * 8);
      ribbonUvAttr.needsUpdate = true;
    }

    // Animate shockwave ring
    if (ringLife > 0) {
      ringLife = Math.max(0, ringLife - dt);
      const progress = 1 - ringLife / RING_MAX_LIFE;
      const ringScale = 1 + progress * 6.5;
      shockRing.scale.setScalar(ringScale);
      ringMat.opacity = (1 - progress) * 0.85;
      if (ringLife <= 0) {
        shockRing.visible = false;
      }
    }
    // Advance spinning debris & victory confetti
    let debrisDirty = false;
    let debrisColorDirty = false;
    for (let i = 0; i < DEBRIS_COUNT; i++) {
      const p = debris[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        debrisMesh.setMatrixAt(i, _zeroMat4);
        debrisDirty = true;
        continue;
      }
      p.vel.y -= debrisGravity[i] * dt;
      p.vel.multiplyScalar(1 - Math.min(0.9, dt * (debrisGravity[i] < 15 ? 0.65 : 0.25)));
      p.pos.addScaledVector(p.vel, dt);
      debrisRot[i * 3] += debrisSpin[i * 3] * dt;
      debrisRot[i * 3 + 1] += debrisSpin[i * 3 + 1] * dt;
      debrisRot[i * 3 + 2] += debrisSpin[i * 3 + 2] * dt;
      _euler.set(debrisRot[i * 3], debrisRot[i * 3 + 1], debrisRot[i * 3 + 2]);
      _quat.setFromEuler(_euler);
      const t = p.life / p.maxLife;
      const s = p.scale * (1 - t * 0.7);
      _scale.set(s, s * 0.65, s);
      _mat4.compose(p.pos, _quat, _scale);
      debrisMesh.setMatrixAt(i, _mat4);
      debrisMesh.setColorAt(i, p.color);
      debrisDirty = true;
      debrisColorDirty = true;
    }
    if (debrisDirty) debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisColorDirty && debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;

    // Advance low-poly damage smoke puffs (billow upward, expand, then softly shrink out)
    let smokeDirty = false;
    let smokeColorDirty = false;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const p = smoke[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        smokeMesh.setMatrixAt(i, _zeroMat4);
        smokeDirty = true;
        continue;
      }
      // Buoyancy + light air drag so puffs hang briefly then drift upward
      p.vel.y += 2.6 * dt;
      p.vel.multiplyScalar(1 - Math.min(0.85, dt * 1.45));
      p.pos.addScaledVector(p.vel, dt);
      smokeRot[i * 3] += smokeSpin[i * 3] * dt;
      smokeRot[i * 3 + 1] += smokeSpin[i * 3 + 1] * dt;
      smokeRot[i * 3 + 2] += smokeSpin[i * 3 + 2] * dt;
      _euler.set(smokeRot[i * 3], smokeRot[i * 3 + 1], smokeRot[i * 3 + 2]);
      _quat.setFromEuler(_euler);
      const t = p.life / p.maxLife;
      const grown = p.scale + (smokeEndScale[i] - p.scale) * Math.min(1, t * 1.35);
      // Taper cleanly to 0 over the final 35% of life so puffs never pop off
      const fadeScale = t > 0.65 ? Math.max(0.01, (1 - t) / 0.35) : 1;
      const s = grown * fadeScale;
      _scale.set(s, s * 0.88, s);
      _mat4.compose(p.pos, _quat, _scale);
      smokeMesh.setMatrixAt(i, _mat4);
      smokeMesh.setColorAt(i, p.color);
      smokeDirty = true;
      smokeColorDirty = true;
    }
    if (smokeDirty) smokeMesh.instanceMatrix.needsUpdate = true;
    if (smokeColorDirty && smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
  };

  return {
    group,
    update,
    burstAt,
    burstSmokeAt,
    emitDamageSmoke,
    emitGravelDust,
    celebrateAt,
    reset,
    dispose: () => {
      sparkGeom.dispose();
      sparkMat.dispose();
      streakGeom.dispose();
      streakMat.dispose();
      skidTex.dispose();
      ribbonGeom.dispose();
      ribbonMat.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      debrisGeom.dispose();
      debrisMat.dispose();
      smokeGeom.dispose();
      smokeMat.dispose();
    },
  };
}
