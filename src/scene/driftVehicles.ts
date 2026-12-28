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
import type { VehicleHandlingProfile } from './drivePhysics';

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
 * Distinct Blur-inspired handling & combat personalities per vehicle.
 * Compact cars launch fast and drift sharp but get shoved easier;
 * Heavy vehicles start deliberate, build big rolling top-end momentum, and shrug off hits & gravel.
 */
const VEHICLE_HANDLING_PROFILES: Record<string, VehicleHandlingProfile> = {
  // --- On-track default 6 ---
  'street-kart': {
    maxSpeedScale: 0.985,
    boostSpeedScale: 1.0,
    accelScale: 1.26,
    topEndPull: -0.18,
    brakeScale: 1.14,
    turnRateScale: 1.13,
    driftChargeScale: 1.18,
    driftSlipScale: 1.06,
    driftDragScale: 0.72,
    gravelDragScale: 1.2,
    mass: 0.8,
    knockbackTakenScale: 1.22,
    hitSlowRetention: 0.88,
    archetype: 'Pocket Rocket',
  },
  'compact-hatch': {
    maxSpeedScale: 0.995,
    boostSpeedScale: 1.0,
    accelScale: 1.16,
    topEndPull: -0.06,
    brakeScale: 1.08,
    turnRateScale: 1.08,
    driftChargeScale: 1.1,
    driftSlipScale: 1.08,
    driftDragScale: 0.82,
    gravelDragScale: 0.95,
    mass: 0.88,
    knockbackTakenScale: 1.12,
    hitSlowRetention: 0.94,
    archetype: 'Agile Drifter',
  },
  'rally-coupe': {
    maxSpeedScale: 1.04,
    boostSpeedScale: 1.025,
    accelScale: 1.08,
    topEndPull: 0.14,
    brakeScale: 1.06,
    turnRateScale: 1.05,
    driftChargeScale: 1.08,
    driftSlipScale: 1.06,
    driftDragScale: 0.78,
    gravelDragScale: 0.55,
    mass: 0.96,
    knockbackTakenScale: 1.02,
    hitSlowRetention: 1.0,
    archetype: 'Apex Drifter',
  },
  'beach-buggy': {
    maxSpeedScale: 0.995,
    boostSpeedScale: 1.01,
    accelScale: 1.19,
    topEndPull: -0.08,
    brakeScale: 1.04,
    turnRateScale: 1.1,
    driftChargeScale: 1.05,
    driftSlipScale: 1.12,
    driftDragScale: 0.88,
    gravelDragScale: 0.28,
    mass: 0.84,
    knockbackTakenScale: 1.16,
    hitSlowRetention: 0.92,
    archetype: 'Dune Runner',
  },
  'police-sedan': {
    maxSpeedScale: 1.05,
    boostSpeedScale: 1.03,
    accelScale: 0.94,
    topEndPull: 0.26,
    brakeScale: 1.04,
    turnRateScale: 0.99,
    driftChargeScale: 0.98,
    driftSlipScale: 1.0,
    driftDragScale: 0.92,
    gravelDragScale: 0.85,
    mass: 1.12,
    knockbackTakenScale: 0.86,
    hitSlowRetention: 1.08,
    archetype: 'Interceptor',
  },
  'taxi-sedan': {
    maxSpeedScale: 1.015,
    boostSpeedScale: 1.005,
    accelScale: 1.01,
    topEndPull: 0.08,
    brakeScale: 1.0,
    turnRateScale: 1.02,
    driftChargeScale: 1.04,
    driftSlipScale: 1.04,
    driftDragScale: 0.88,
    gravelDragScale: 0.92,
    mass: 1.04,
    knockbackTakenScale: 0.94,
    hitSlowRetention: 1.02,
    archetype: 'Balanced',
  },

  // --- Garage vehicles (10) ---
  'micro-kei': {
    maxSpeedScale: 0.965,
    boostSpeedScale: 0.995,
    accelScale: 1.28,
    topEndPull: -0.22,
    brakeScale: 1.16,
    turnRateScale: 1.15,
    driftChargeScale: 1.16,
    driftSlipScale: 1.05,
    driftDragScale: 0.74,
    gravelDragScale: 1.15,
    mass: 0.78,
    knockbackTakenScale: 1.24,
    hitSlowRetention: 0.86,
    archetype: 'Quick Launch',
  },
  'pink-lowrider': {
    maxSpeedScale: 1.02,
    boostSpeedScale: 1.01,
    accelScale: 0.96,
    topEndPull: 0.16,
    brakeScale: 0.98,
    turnRateScale: 1.01,
    driftChargeScale: 1.06,
    driftSlipScale: 1.16,
    driftDragScale: 0.84,
    gravelDragScale: 1.05,
    mass: 1.08,
    knockbackTakenScale: 0.9,
    hitSlowRetention: 1.04,
    archetype: 'Smooth Slider',
  },
  'pizza-pickup': {
    maxSpeedScale: 1.01,
    boostSpeedScale: 1.0,
    accelScale: 0.97,
    topEndPull: 0.14,
    brakeScale: 0.98,
    turnRateScale: 0.98,
    driftChargeScale: 0.96,
    driftSlipScale: 1.02,
    driftDragScale: 0.96,
    gravelDragScale: 0.52,
    mass: 1.14,
    knockbackTakenScale: 0.84,
    hitSlowRetention: 1.1,
    archetype: 'Street Hauler',
  },
  'surfer-van': {
    maxSpeedScale: 1.015,
    boostSpeedScale: 1.0,
    accelScale: 0.88,
    topEndPull: 0.24,
    brakeScale: 0.92,
    turnRateScale: 0.94,
    driftChargeScale: 0.94,
    driftSlipScale: 1.0,
    driftDragScale: 1.02,
    gravelDragScale: 0.65,
    mass: 1.22,
    knockbackTakenScale: 0.78,
    hitSlowRetention: 1.14,
    archetype: 'Cruiser',
  },
  'taco-van': {
    maxSpeedScale: 1.02,
    boostSpeedScale: 1.0,
    accelScale: 0.82,
    topEndPull: 0.3,
    brakeScale: 0.9,
    turnRateScale: 0.91,
    driftChargeScale: 0.9,
    driftSlipScale: 0.98,
    driftDragScale: 1.06,
    gravelDragScale: 0.68,
    mass: 1.28,
    knockbackTakenScale: 0.74,
    hitSlowRetention: 1.18,
    archetype: 'Heavy Cruiser',
  },
  'short-school-bus': {
    maxSpeedScale: 1.035,
    boostSpeedScale: 1.015,
    accelScale: 0.74,
    topEndPull: 0.38,
    brakeScale: 0.84,
    turnRateScale: 0.87,
    driftChargeScale: 0.88,
    driftSlipScale: 0.96,
    driftDragScale: 1.08,
    gravelDragScale: 0.58,
    mass: 1.44,
    knockbackTakenScale: 0.62,
    hitSlowRetention: 1.26,
    archetype: 'Freight Train',
  },
  'mini-firetruck': {
    maxSpeedScale: 1.05,
    boostSpeedScale: 1.03,
    accelScale: 0.78,
    topEndPull: 0.36,
    brakeScale: 0.88,
    turnRateScale: 0.9,
    driftChargeScale: 0.9,
    driftSlipScale: 0.96,
    driftDragScale: 1.02,
    gravelDragScale: 0.52,
    mass: 1.4,
    knockbackTakenScale: 0.64,
    hitSlowRetention: 1.25,
    archetype: 'Heavy Charger',
  },
  'ice-cream-truck': {
    maxSpeedScale: 1.015,
    boostSpeedScale: 1.0,
    accelScale: 0.82,
    topEndPull: 0.28,
    brakeScale: 0.9,
    turnRateScale: 0.92,
    driftChargeScale: 0.95,
    driftSlipScale: 1.08,
    driftDragScale: 1.0,
    gravelDragScale: 0.66,
    mass: 1.32,
    knockbackTakenScale: 0.7,
    hitSlowRetention: 1.2,
    archetype: 'Steady Tank',
  },
  'mini-ambulance': {
    maxSpeedScale: 1.055,
    boostSpeedScale: 1.025,
    accelScale: 0.83,
    topEndPull: 0.34,
    brakeScale: 0.92,
    turnRateScale: 0.93,
    driftChargeScale: 0.92,
    driftSlipScale: 0.98,
    driftDragScale: 1.0,
    gravelDragScale: 0.6,
    mass: 1.36,
    knockbackTakenScale: 0.66,
    hitSlowRetention: 1.22,
    archetype: 'Momentum Rig',
  },
  'mini-tractor': {
    maxSpeedScale: 0.975,
    boostSpeedScale: 0.995,
    accelScale: 0.84,
    topEndPull: 0.22,
    brakeScale: 0.92,
    turnRateScale: 0.96,
    driftChargeScale: 1.06,
    driftSlipScale: 1.14,
    driftDragScale: 0.86,
    gravelDragScale: 0.2,
    mass: 1.46,
    knockbackTakenScale: 0.58,
    hitSlowRetention: 1.28,
    archetype: 'Gravel Tank',
  },
};

export const CLASSIC_KART_HANDLING: VehicleHandlingProfile = {
  maxSpeedScale: 0.995,
  boostSpeedScale: 1.005,
  accelScale: 1.14,
  topEndPull: -0.08,
  brakeScale: 1.08,
  turnRateScale: 1.06,
  driftChargeScale: 1.08,
  driftSlipScale: 1.04,
  driftDragScale: 0.84,
  gravelDragScale: 0.92,
  mass: 0.88,
  knockbackTakenScale: 1.1,
  hitSlowRetention: 0.95,
  archetype: 'Classic Kart',
};

export function getVehicleHandling(id: string): VehicleHandlingProfile {
  return VEHICLE_HANDLING_PROFILES[id] ?? CLASSIC_KART_HANDLING;
}

/** Normalized 0..100 launch acceleration rating derived directly from the physics profile. */
export function getVehicleLaunchRating(id: string): number {
  const h = getVehicleHandling(id);
  return Math.max(30, Math.min(100, Math.round(50 + (h.accelScale - 0.92) * 125)));
}

/** Normalized 0..100 top speed rating derived directly from the physics profile. */
export function getVehicleSpeedRating(id: string): number {
  const h = getVehicleHandling(id);
  return Math.max(40, Math.min(100, Math.round(62 + (h.maxSpeedScale - 0.96) * 380)));
}

/** Normalized 0..100 drift rating derived directly from the physics profile. */
export function getVehicleDriftRating(id: string): number {
  const h = getVehicleHandling(id);
  return Math.max(40, Math.min(100, Math.round(70 + (h.driftChargeScale - 1.0) * 115 + (1 - h.driftDragScale) * 28)));
}

/** Normalized 0..100 weight/stability rating derived directly from the physics profile. */
export function getVehicleWeightRating(id: string): number {
  const h = getVehicleHandling(id);
  return Math.max(30, Math.min(100, Math.round(((h.mass - 0.65) / 0.82) * 100)));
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
