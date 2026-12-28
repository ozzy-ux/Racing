import * as THREE from 'three';
import {
  BuiltDriftVehicle,
  get3DDefaultPaint,
  get3DModelBuilder,
} from './driftModelsCore.js';
import {
  createVoxelKartRig,
  KartAnimState,
  VOXEL_ANIMALS,
  VoxelKartRig,
} from './voxelCharacters';

export type VehicleClass = 'compact' | 'medium' | 'heavy';

export interface DriftVehicleMeta {
  id: string;
  name: string;
  nameFa: string;
  vehicleClass: VehicleClass;
  classLabel: string;
  defaultPaintHex: string;
  onTrackDefault: boolean;
  stats: {
    speed: number;
    drift: number;
    weight: number;
  };
}

export interface PaintSwatch {
  hex: string;
  label: string;
}

export interface RacerMeta {
  id: string;
  name: string;
  primaryColor: number;
  isDriftVehicle: boolean;
  vehicleClass?: VehicleClass;
}

export interface ExtendedKartRig extends VoxelKartRig {
  isDriftVehicle: boolean;
  setPaintColor?: (hex: string) => void;
}

export const DRIFT_VEHICLES: DriftVehicleMeta[] = [
  // Default 6 on-track racers (sporty, iconic drift silhouette mix)
  {
    id: 'compact-hatch',
    name: 'Compact Hatch',
    nameFa: 'هاچ‌بک شهری',
    vehicleClass: 'compact',
    classLabel: 'Compact',
    defaultPaintHex: '#3ba4e6',
    onTrackDefault: true,
    stats: { speed: 80, drift: 92, weight: 50 },
  },
  {
    id: 'rally-coupe',
    name: 'Rally Coupe',
    nameFa: 'کوپه‌ی رالی',
    vehicleClass: 'compact',
    classLabel: 'Compact',
    defaultPaintHex: '#eaecef',
    onTrackDefault: true,
    stats: { speed: 94, drift: 90, weight: 58 },
  },
  {
    id: 'street-kart',
    name: 'Street Kart',
    nameFa: 'کارت خیابانی',
    vehicleClass: 'compact',
    classLabel: 'Compact',
    defaultPaintHex: '#f28c38',
    onTrackDefault: true,
    stats: { speed: 86, drift: 98, weight: 36 },
  },
  {
    id: 'beach-buggy',
    name: 'Beach Buggy',
    nameFa: 'باگی ساحلی',
    vehicleClass: 'compact',
    classLabel: 'Compact',
    defaultPaintHex: '#35c4b8',
    onTrackDefault: true,
    stats: { speed: 84, drift: 88, weight: 42 },
  },
  {
    id: 'police-sedan',
    name: 'Police Sedan',
    nameFa: 'پلیس رهگیر',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#383d46',
    onTrackDefault: true,
    stats: { speed: 92, drift: 82, weight: 74 },
  },
  {
    id: 'taxi-sedan',
    name: 'Taxi Sedan',
    nameFa: 'تاکسی دریفت',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#eea544',
    onTrackDefault: true,
    stats: { speed: 82, drift: 84, weight: 68 },
  },

  // Stored in Garage (10 additional drift vehicles ready to equip & race)
  {
    id: 'micro-kei',
    name: 'Micro Kei',
    nameFa: 'کوچولوی ژاپنی',
    vehicleClass: 'compact',
    classLabel: 'Compact',
    defaultPaintHex: '#8cc248',
    onTrackDefault: false,
    stats: { speed: 74, drift: 95, weight: 38 },
  },
  {
    id: 'pink-lowrider',
    name: 'Pink Lowrider',
    nameFa: 'لورایدر صورتی',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#e85f9d',
    onTrackDefault: false,
    stats: { speed: 84, drift: 86, weight: 70 },
  },
  {
    id: 'pizza-pickup',
    name: 'Pizza Pickup',
    nameFa: 'وانت پیک پیتزا',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#df4d36',
    onTrackDefault: false,
    stats: { speed: 78, drift: 76, weight: 76 },
  },
  {
    id: 'surfer-van',
    name: 'Surfer Van',
    nameFa: 'ون موج‌سوار',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#3b849b',
    onTrackDefault: false,
    stats: { speed: 72, drift: 70, weight: 82 },
  },
  {
    id: 'taco-van',
    name: 'Taco Truck',
    nameFa: 'فودتراک تاکو',
    vehicleClass: 'medium',
    classLabel: 'Medium',
    defaultPaintHex: '#eba144',
    onTrackDefault: false,
    stats: { speed: 68, drift: 66, weight: 86 },
  },
  {
    id: 'short-school-bus',
    name: 'School Bus',
    nameFa: 'مینی‌اتوبوس مدرسه',
    vehicleClass: 'heavy',
    classLabel: 'Heavy',
    defaultPaintHex: '#f2c138',
    onTrackDefault: false,
    stats: { speed: 66, drift: 60, weight: 98 },
  },
  {
    id: 'mini-firetruck',
    name: 'Mini Firetruck',
    nameFa: 'آتش‌نشانی کوچولو',
    vehicleClass: 'heavy',
    classLabel: 'Heavy',
    defaultPaintHex: '#cf2438',
    onTrackDefault: false,
    stats: { speed: 76, drift: 64, weight: 96 },
  },
  {
    id: 'ice-cream-truck',
    name: 'Ice Cream Truck',
    nameFa: 'ون بستنی‌فروشی',
    vehicleClass: 'heavy',
    classLabel: 'Heavy',
    defaultPaintHex: '#8fe0c6',
    onTrackDefault: false,
    stats: { speed: 68, drift: 68, weight: 90 },
  },
  {
    id: 'mini-ambulance',
    name: 'Mini Ambulance',
    nameFa: 'آمبولانس شهری',
    vehicleClass: 'heavy',
    classLabel: 'Heavy',
    defaultPaintHex: '#edf0f4',
    onTrackDefault: false,
    stats: { speed: 80, drift: 66, weight: 92 },
  },
  {
    id: 'mini-tractor',
    name: 'Mini Tractor',
    nameFa: 'تراکتور دریفت',
    vehicleClass: 'heavy',
    classLabel: 'Heavy',
    defaultPaintHex: '#f0bd32',
    onTrackDefault: false,
    stats: { speed: 62, drift: 78, weight: 100 },
  },
];

export const DEFAULT_PLAYER_VEHICLE_ID = 'rally-coupe';

export const DEFAULT_RACE_VEHICLE_IDS = DRIFT_VEHICLES.filter((v) => v.onTrackDefault).map((v) => v.id);

export const BASE_PAINT_SWATCHES: PaintSwatch[] = [
  { hex: '#3ba4e6', label: 'Azure' },
  { hex: '#8cc248', label: 'Lime' },
  { hex: '#35c4b8', label: 'Teal' },
  { hex: '#f28c38', label: 'Orange' },
  { hex: '#e63946', label: 'Rally Red' },
  { hex: '#f2b705', label: 'Drift Gold' },
  { hex: '#e85f9d', label: 'Pink' },
  { hex: '#eaecef', label: 'White' },
  { hex: '#383d46', label: 'Graphite' },
];

export function getSwatchesForVehicle(defaultHex: string): PaintSwatch[] {
  const lower = defaultHex.toLowerCase();
  const primary = BASE_PAINT_SWATCHES.find((s) => s.hex.toLowerCase() === lower);
  const rest = BASE_PAINT_SWATCHES.filter((s) => s.hex.toLowerCase() !== lower);
  return [
    { hex: defaultHex, label: primary ? `${primary.label} (Default)` : 'Default' },
    ...rest,
  ];
}

export function hexStringToNumber(hex: string): number {
  const cleaned = hex.replace('#', '').trim();
  const num = Number.parseInt(cleaned, 16);
  return Number.isFinite(num) ? num : 0x3ba4e6;
}

export function isDriftVehicleId(id: string): boolean {
  return DRIFT_VEHICLES.some((v) => v.id === id);
}

export function isValidRacerId(id: string): boolean {
  return isDriftVehicleId(id) || VOXEL_ANIMALS.some((a) => a.id === id);
}

export function getDriftVehicleMeta(id: string): DriftVehicleMeta | undefined {
  return DRIFT_VEHICLES.find((v) => v.id === id);
}

/**
 * Class-based collision half-extents (meters) matching the normalized visual footprint.
 */
export function getVehicleHalfExtents(id: string): { halfW: number; halfL: number } {
  const cls = getDriftVehicleMeta(id)?.vehicleClass ?? 'compact';
  if (cls === 'heavy') return { halfW: 1.28, halfL: 2.75 };
  if (cls === 'medium') return { halfW: 1.12, halfL: 2.32 };
  return { halfW: 1.0, halfL: 2.04 };
}

/**
 * Shield dome scale multiplier so larger trucks/buses stay cleanly enclosed inside the bubble.
 */
export function getVehicleShieldScale(id: string): number {
  const cls = getDriftVehicleMeta(id)?.vehicleClass ?? 'compact';
  if (cls === 'heavy') return 1.18;
  if (cls === 'medium') return 1.0;
  return 0.9;
}

export function getRacerMeta(id: string, paintHex?: string): RacerMeta {
  const drift = getDriftVehicleMeta(id);
  if (drift) {
    const activeHex = paintHex || drift.defaultPaintHex;
    return {
      id: drift.id,
      name: drift.name,
      primaryColor: hexStringToNumber(activeHex),
      isDriftVehicle: true,
      vehicleClass: drift.vehicleClass,
    };
  }
  const animal = VOXEL_ANIMALS.find((a) => a.id === id) ?? VOXEL_ANIMALS[0];
  return {
    id: animal.id,
    name: animal.name,
    primaryColor: animal.primaryColor,
    isDriftVehicle: false,
  };
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
    g.addColorStop(0, 'rgba(6, 10, 22, 0.56)');
    g.addColorStop(0.55, 'rgba(6, 10, 22, 0.24)');
    g.addColorStop(1, 'rgba(6, 10, 22, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDriftKartRig(
  vehicleId: string,
  options?: { paintHex?: string; maxAnisotropy?: number }
): ExtendedKartRig {
  const meta = getDriftVehicleMeta(vehicleId) ?? DRIFT_VEHICLES[0];
  const resolvedId = meta.id;
  const builder = get3DModelBuilder(resolvedId);
  if (!builder) {
    const fallback = createVoxelKartRig('fox');
    return { ...fallback, isDriftVehicle: false };
  }

  const paintHex = options?.paintHex || get3DDefaultPaint(resolvedId);
  const built: BuiltDriftVehicle = builder({
    paintHex,
    maxAnisotropy: options?.maxAnisotropy ?? 4,
  });

  const group = new THREE.Group();
  group.name = `DriftVehicle_${resolvedId}`;

  // Authentic class-based size separation: compact cars stay nimble, heavy trucks/buses feel chunky
  const baseScale =
    meta.vehicleClass === 'heavy' ? 1.54 : meta.vehicleClass === 'medium' ? 1.38 : 1.28;

  // Measure bounds so tires sit flush at y = 0, rear FX align to bumper, and tumble pivots at COM
  built.root.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(built.root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bbox.getSize(size);
  bbox.getCenter(center);

  const comY = Math.max(0.45, size.y * 0.48) * baseScale;
  const tumblePivot = new THREE.Group();
  tumblePivot.name = 'DriftTumblePivot';
  tumblePivot.rotation.order = 'YXZ';
  tumblePivot.position.y = comY;
  group.add(tumblePivot);

  const squashPivot = new THREE.Group();
  squashPivot.scale.setScalar(baseScale);
  squashPivot.position.y = -comY;
  tumblePivot.add(squashPivot);

  built.root.position.y = -bbox.min.y;
  squashPivot.add(built.root);

  // Soft radial contact shadow flush with the road deck (mounted on group so flips never tilt it)
  const shadowTex = createSoftShadowTexture();
  const shadowW = Math.max(2.1, size.x * 1.28);
  const shadowL = Math.max(2.8, size.z * 1.24);
  const shadowGeom = new THREE.PlaneGeometry(shadowW, shadowL);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const blobShadow = new THREE.Mesh(shadowGeom, shadowMat);
  blobShadow.scale.setScalar(baseScale);
  blobShadow.position.set(0, 0.03, center.z * 0.15 * baseScale);
  blobShadow.renderOrder = 1;
  group.add(blobShadow);

  // Lightweight arcade boost flames + brake glow bars (since optimizeVehicle bakes atlas emissives)
  const rearZ = bbox.min.z - 0.02;
  const tailY = Math.max(0.42, size.y * 0.36);
  const flameGeom = new THREE.ConeGeometry(0.11, 0.56, 7);
  flameGeom.rotateX(-Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameOffsetX = Math.max(0.28, size.x * 0.22);
  const flameL = new THREE.Mesh(flameGeom, flameMat);
  const flameR = new THREE.Mesh(flameGeom, flameMat);
  flameL.position.set(flameOffsetX, 0.28, rearZ - 0.26);
  flameR.position.set(-flameOffsetX, 0.28, rearZ - 0.26);
  flameL.visible = false;
  flameR.visible = false;
  built.bodyTiltGroup.add(flameL, flameR);

  const brakeGeom = new THREE.BoxGeometry(Math.max(0.24, size.x * 0.18), 0.1, 0.06);
  const brakeMat = new THREE.MeshBasicMaterial({
    color: 0xff2b45,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const brakeOffsetX = Math.max(0.42, size.x * 0.33);
  const brakeL = new THREE.Mesh(brakeGeom, brakeMat);
  const brakeR = new THREE.Mesh(brakeGeom, brakeMat);
  brakeL.position.set(brakeOffsetX, tailY, rearZ - 0.01);
  brakeR.position.set(-brakeOffsetX, tailY, rearZ - 0.01);
  brakeL.visible = false;
  brakeR.visible = false;
  built.bodyTiltGroup.add(brakeL, brakeR);

  // Critical-damage hood ember glow (only visible at 1 HP, flickers like a struggling engine)
  const frontZ = bbox.max.z;
  const emberGeom = new THREE.BoxGeometry(Math.max(0.36, size.x * 0.34), 0.12, Math.max(0.24, size.z * 0.12));
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hoodEmber = new THREE.Mesh(emberGeom, emberMat);
  hoodEmber.position.set(0, Math.max(0.42, size.y * 0.44), frontZ - Math.max(0.34, size.z * 0.22));
  hoodEmber.visible = false;
  built.bodyTiltGroup.add(hoodEmber);

  const baseBodyY = built.bodyTiltGroup.position.y;
  const baseBodyRotX = built.bodyTiltGroup.rotation.x;
  const baseBodyRotZ = built.bodyTiltGroup.rotation.z;

  const update = (s: KartAnimState) => {
    const absSpeed = Math.min(1.5, Math.abs(s.speedRatio));
    const isFalling = Boolean(s.falling);
    const hitAmt = s.hitIntensity ?? 0;
    const panic = isFalling ? 1 : hitAmt;
    const sq = Math.max(-0.65, Math.min(0.65, s.squash ?? 0));
    const airH = s.airHeight ?? 0;

    // Volume-preserving squash & stretch matching voxelCharacters.ts (+ = vertical stretch, - = flat squash)
    const sx = baseScale * (1 - sq * 0.24);
    const sy = baseScale * Math.max(0.68, 1 + sq * 0.28);
    const sz = baseScale * (1 - sq * 0.16);
    squashPivot.scale.set(sx, sy, sz);

    // Center-of-mass tumble rotation (hit spin-outs, flips, and off-track plunges)
    tumblePivot.rotation.set(s.tumblePitch ?? 0, s.tumbleYaw ?? 0, s.tumbleRoll ?? 0);

    // Wheel spin & steering (local +Z = forward, +X = left, right turn = +steerAngle -> negative Y)
    for (let i = 0; i < built.allWheelSpinGroups.length; i++) {
      built.allWheelSpinGroups[i].rotation.x = s.wheelSpin;
    }
    const wheelSteer = isFalling
      ? Math.sin(s.time * 16) * 0.12
      : panic > 0.1
        ? Math.sin(s.time * 24) * 0.22 * panic - s.steerAngle * 0.35
        : -s.steerAngle * 0.85;
    for (let i = 0; i < built.frontWheels.length; i++) {
      built.frontWheels[i].rotation.y = wheelSteer;
    }

    // Dynamic chassis body roll, squat/dive, bump jolts, and engine rumble
    // (Suppresses competing big panic pitch/roll when tumblePivot is already rotating!)
    const kBody = 1 - Math.exp(-12 * Math.max(0.001, s.dt));
    const driftSlip = s.driftSlip ?? 0;
    const driftCharge = s.driftCharge ?? 0;
    const bumpRoll = s.bumpRoll ?? 0;
    const bumpPitch = s.bumpPitch ?? 0;
    const damageLevel = s.damageLevel ?? 0;
    const misfire =
      damageLevel >= 0.6 && panic <= 0.05
        ? Math.sin(s.time * 41) * 0.018 * damageLevel + Math.sin(s.time * 17) * 0.008 * damageLevel
        : 0;
    const vib =
      panic > 0.05
        ? Math.sin(s.time * 34) * 0.022 * panic
        : absSpeed > 0.04
          ? Math.sin(s.wheelSpin * 0.65) * 0.012 * absSpeed + misfire
          : Math.sin(s.time * 2.4) * 0.008 + misfire;

    built.bodyTiltGroup.position.y = baseBodyY + vib;
    const hasTumble =
      isFalling || Math.abs(s.tumblePitch ?? 0) > 0.01 || Math.abs(s.tumbleRoll ?? 0) > 0.01;
    const targetRollZ = hasTumble
      ? Math.sin(s.time * 22) * 0.04 * panic
      : -s.steerAngle * 0.14 + driftSlip * 0.22 + bumpRoll;
    const targetPitchX = hasTumble
      ? 0
      : (s.boosting ? -0.055 : s.braking ? 0.048 : s.drifting ? -0.025 : 0) + bumpPitch;

    built.bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(
      built.bodyTiltGroup.rotation.z,
      baseBodyRotZ + targetRollZ,
      kBody
    );
    built.bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(
      built.bodyTiltGroup.rotation.x,
      baseBodyRotX + targetPitchX,
      kBody
    );

    // Contact shadow stays flat on the road surface and fades with altitude
    if (isFalling) {
      blobShadow.visible = false;
    } else {
      blobShadow.visible = true;
      const shScale = baseScale / (1 + airH * 0.14);
      blobShadow.scale.set(shScale, 1, shScale);
      blobShadow.position.y = 0.03 - airH;
      shadowMat.opacity = Math.max(0.14, 0.92 - airH * 0.13);
    }

    // Turbo flames & drift charge glow feedback
    const showFlames = s.boosting || (s.drifting && driftCharge > 0.12);
    flameL.visible = showFlames;
    flameR.visible = showFlames;
    if (showFlames) {
      const flicker = 0.85 + Math.sin(s.time * 48) * 0.25;
      if (s.boosting) {
        flameMat.color.setHex(0x38e8ff);
        flameMat.opacity = 0.88;
        flameL.scale.set(1.15, 1.15, (1.55 + absSpeed * 0.4) * flicker);
        flameR.scale.set(1.15, 1.15, (1.55 + absSpeed * 0.4) * flicker);
      } else {
        flameMat.color.setHex(driftCharge >= 0.85 ? 0xe0f7ff : driftCharge >= 0.45 ? 0xfbbf24 : 0x38e8ff);
        flameMat.opacity = 0.65;
        const sc = 0.65 + driftCharge * 0.55;
        flameL.scale.set(sc, sc, sc * 1.1 * flicker);
        flameR.scale.set(sc, sc, sc * 1.1 * flicker);
      }
    }

    // Brake light glow bars (with subtle electrical sputter flicker when heavily damaged)
    const flickerCut = damageLevel >= 0.6 && Math.sin(s.time * 39 + 1.1) > 0.62;
    const showBrake = Boolean(s.braking && !isFalling && !flickerCut);
    const critHazardFlash =
      damageLevel >= 0.85 && !isFalling && !s.braking && Math.sin(s.time * 14) > 0.55;
    brakeL.visible = showBrake || critHazardFlash;
    brakeR.visible = showBrake || critHazardFlash;
    if (showBrake) {
      brakeMat.opacity = 0.88;
    } else if (critHazardFlash) {
      brakeMat.opacity = 0.52;
    }

    // Critical under-hood engine ember flicker (only at 1 HP)
    const showEmber = damageLevel >= 0.85 && !isFalling;
    hoodEmber.visible = showEmber;
    if (showEmber) {
      const pulse = 0.5 + 0.5 * Math.sin(s.time * 26 + Math.sin(s.time * 9) * 2.1);
      emberMat.opacity = 0.25 + pulse * 0.58;
      emberMat.color.setHex(pulse > 0.72 ? 0xfbbf24 : 0xff4d1a);
      hoodEmber.scale.set(0.9 + pulse * 0.24, 0.85 + pulse * 0.3, 0.9 + pulse * 0.22);
    }
  };

  const dispose = () => {
    built.dispose();
    shadowTex.dispose();
    shadowGeom.dispose();
    shadowMat.dispose();
    flameGeom.dispose();
    flameMat.dispose();
    brakeGeom.dispose();
    brakeMat.dispose();
    emberGeom.dispose();
    emberMat.dispose();
  };

  return {
    group,
    animalId: resolvedId,
    isDriftVehicle: true,
    update,
    setExpression: () => {
      // Drift vehicles do not use animal facial expressions
    },
    setPaintColor: (hex: string) => {
      built.setPaintColor(hex);
    },
    dispose,
  };
}

export function createAnyKartRig(
  id: string,
  options?: { paintHex?: string; maxAnisotropy?: number }
): ExtendedKartRig {
  if (isDriftVehicleId(id)) {
    return createDriftKartRig(id, options);
  }
  const rig = createVoxelKartRig(id);
  return { ...rig, isDriftVehicle: false };
}
