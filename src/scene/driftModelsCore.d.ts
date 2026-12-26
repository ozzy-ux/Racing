import type * as THREE from 'three';

export interface DriftVehicleBuildOptions {
  paintHex?: string;
  maxAnisotropy?: number;
}

export interface DriftVehicleStats {
  meshes: number;
  triangles: number;
  materials: number;
  drawParts?: number;
  originalMeshes?: number;
  originalMaterials?: number;
}

export interface BuiltDriftVehicle {
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  frontWheels: THREE.Group[];
  rearWheels: THREE.Group[];
  allWheelSpinGroups: THREE.Group[];
  explodeParts: THREE.Object3D[];
  headlightMaterials: THREE.Material[];
  taillightMaterials: THREE.Material[];
  markerMaterials: THREE.Material[];
  stats: DriftVehicleStats;
  setLightsEnabled: (enabled: boolean) => void;
  setPaintColor: (hex: string) => void;
  dispose: () => void;
}

export type DriftVehicleBuilder = (options?: DriftVehicleBuildOptions) => BuiltDriftVehicle;

export const VEHICLE_MODEL_REGISTRY: Record<
  string,
  {
    builder: DriftVehicleBuilder;
    defaultPaintHex: string;
  }
>;

export function get3DModelBuilder(vehicleId: string): DriftVehicleBuilder | null;
export function get3DDefaultPaint(vehicleId: string): string;
export function getReady3DModelIds(): string[];
export function optimizeVehicle(
  built: BuiltDriftVehicle,
  options?: { maxAnisotropy?: number; vehicleId?: string }
): BuiltDriftVehicle;
