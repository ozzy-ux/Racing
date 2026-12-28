import { memo, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createProceduralTextures } from './textures';
import { buildRaceTrack } from './trackBuilder';
import { buildCanyonTrack } from './canyonTrackBuilder';
import { createCanyonSky, CanyonSkyRig } from './canyonSky';
import { buildCanyonWorld, CanyonWorldResult } from './canyonWorldBuilder';
import { buildGraniteTrack } from './graniteTrackBuilder';
import { createGraniteSky, GraniteSkyRig } from './graniteSky';
import { buildGraniteWorld, GraniteWorldResult } from './graniteWorldBuilder';
import { createStratifiedGranitePBR } from './granitePbrMaps';
import { buildSanctumTrack } from './sanctumTrackBuilder';
import { createSanctumSky, SanctumSkyRig } from './sanctumSky';
import { buildSanctumWorld, SanctumWorldResult } from './sanctumWorldBuilder';
import { buildWorldEnvironment, WorldBuildResult } from './worldBuilder';
import { createSkyAndLighting, DAYLIGHT } from './skyAndLighting';
import {
  ArenaId,
  getLateralBounds,
  getTrackMetadata,
  getTrackSplitProfileAt,
  getTrackSurfaceOffsetAt,
  isInTrackGap,
  sampleTrackAt,
  setActiveArena,
  WORLD_SCALE,
} from './trackMath';
import { createInitialDriveState, DRIVE_CONSTANTS, DriveInput, stepDrivePhysics } from './drivePhysics';
import {
  createAnyKartRig,
  DRIFT_VEHICLES,
  ExtendedKartRig,
  getVehicleHalfExtents,
  getVehicleHandling,
  getVehicleShieldScale,
  getRacerMeta,
  hexStringToNumber,
} from './driftVehicles';
import { createKartEffects } from './kartEffects';
import { createRaceAudio } from './raceAudio';
import {
  ActiveProjectile,
  addPickupToInventory,
  AI_FALL_DURATION,
  AI_RESPAWN_DROP_DURATION,
  AiRacerState,
  BargeWave,
  consumeSelectedPowerUp,
  createAiRacers,
  createInitialPickups,
  cycleInventorySlot,
  ensureInventoryCharges,
  getPlayerPositionOrdinal,
  getSlotCharges,
  MAX_RACER_HP,
  PICKUP_RESPAWN_SECONDS,
  POWER_UPS,
  PowerUpInventory,
  PowerUpType,
  RaceRacerSnapshot,
  sortRaceStandings,
  stepAiRacer,
  TOTAL_LAPS,
  trackSpaceDistance,
  wrappedDeltaT,
} from './raceSystem';
import {
  createBargeWaveMesh,
  createBumperPowerUpRack,
  createItemActivationEffect,
  createLockOnReticle,
  createPickupVisualSet,
  createProjectileVisual,
  createShieldDome,
} from './pickupVisuals';

export type CameraMode = 'drive' | 'overview' | 'flythrough' | 'overpass' | 'arch' | 'waterfall' | 'orbit';

export interface RivalMinimapPoint {
  id: string;
  t: number;
  primaryColor: number;
  name: string;
}

export interface PowerUpActions {
  fire: () => void;
  cycle: (dir?: 1 | -1) => void;
}

export interface RaceStandingRow {
  id: string;
  name: string;
  primaryColor: number;
  isPlayer: boolean;
  position: number;
  lap: number;
}

export interface DriveTelemetry {
  speedKmh: number;
  lap: number;
  totalLaps: number;
  raceFinished: boolean;
  totalRaceTimeMs: number;
  driftCharge: number;
  boosting: boolean;
  drifting: boolean;
  t: number;
  distanceMeters: number;
  lapTimeMs: number;
  bestLapTimeMs: number | null;
  lastLapTimeMs: number | null;
  lapDeltaMs: number | null;
  position: number;
  totalRacers: number;
  hp: number;
  maxHp: number;
  shieldActive: boolean;
  inventory: PowerUpType[];
  inventoryCharges: number[];
  selectedSlot: number;
  eventToast: string | null;
  countdownStep: 3 | 2 | 1 | 0 | null;
  screenFlash: 'damage' | 'shield' | 'boost' | 'overtake' | null;
  flashId: number;
  shuntLocked: boolean;
  rivals: RivalMinimapPoint[];
  standings: RaceStandingRow[];
}

export interface SkyTrackViewportProps {
  arenaId: ArenaId;
  cameraMode: CameraMode;
  driverId: string;
  paintColor?: string;
  garageOpen?: boolean;
  isPlaying: boolean;
  scrubTarget: number | null;
  touchInputRef: MutableRefObject<DriveInput>;
  powerUpActionRef?: MutableRefObject<PowerUpActions | null>;
  resetCounter: number;
  muted?: boolean;
  onUserOrbit: () => void;
  onProgress: (t: number, distanceMeters: number) => void;
  onDriveTelemetry: (telemetry: DriveTelemetry) => void;
  onScrubConsumed: () => void;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectMobileGpu(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touch = (navigator.maxTouchPoints ?? 0) > 0;
  return coarse || touch || Math.min(window.innerWidth, window.innerHeight) < 600;
}

function triggerHaptic(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported vibration errors
  }
}

export const SkyTrackViewport = memo(function SkyTrackViewport({
  arenaId,
  cameraMode,
  driverId,
  paintColor,
  garageOpen = false,
  isPlaying,
  scrubTarget,
  touchInputRef,
  powerUpActionRef,
  resetCounter,
  muted = false,
  onUserOrbit,
  onProgress,
  onDriveTelemetry,
  onScrubConsumed,
}: SkyTrackViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Store reactive props & callbacks in refs so the WebGL scene mounts once and never tears down
  const stateRef = useRef({
    cameraMode,
    driverId,
    paintColor,
    garageOpen,
    isPlaying,
    scrubTarget,
    resetCounter,
    muted,
    onUserOrbit,
    onProgress,
    onDriveTelemetry,
    onScrubConsumed,
  });

  stateRef.current.cameraMode = cameraMode;
  stateRef.current.driverId = driverId;
  stateRef.current.paintColor = paintColor;
  stateRef.current.garageOpen = garageOpen;
  stateRef.current.isPlaying = isPlaying;
  stateRef.current.scrubTarget = scrubTarget;
  stateRef.current.resetCounter = resetCounter;
  stateRef.current.muted = muted;
  stateRef.current.onUserOrbit = onUserOrbit;
  stateRef.current.onProgress = onProgress;
  stateRef.current.onDriveTelemetry = onDriveTelemetry;
  stateRef.current.onScrubConsumed = onScrubConsumed;

  // Trigger camera transition when cameraMode changes
  const appliedRef = useRef({
    cameraMode,
    driverId,
    paintColor,
    resetCounter,
    needsPresetMove: true,
    transitionActive: false,
    swapDriverFn: null as null | ((id: string, paintHex?: string) => void),
    setPaintFn: null as null | ((hex: string) => void),
    resetDriveFn: null as null | (() => void),
  });

  useEffect(() => {
    appliedRef.current.cameraMode = cameraMode;
    if (cameraMode !== 'orbit') {
      appliedRef.current.needsPresetMove = true;
      appliedRef.current.transitionActive = cameraMode !== 'flythrough' && cameraMode !== 'drive';
    }
  }, [cameraMode]);

  useEffect(() => {
    if (appliedRef.current.driverId !== driverId) {
      appliedRef.current.driverId = driverId;
      appliedRef.current.paintColor = paintColor;
      appliedRef.current.swapDriverFn?.(driverId, paintColor);
    } else if (appliedRef.current.paintColor !== paintColor && paintColor) {
      appliedRef.current.paintColor = paintColor;
      appliedRef.current.setPaintFn?.(paintColor);
    }
  }, [driverId, paintColor]);

  useEffect(() => {
    if (appliedRef.current.resetCounter !== resetCounter) {
      appliedRef.current.resetCounter = resetCounter;
      appliedRef.current.resetDriveFn?.();
    }
  }, [resetCounter]);

  const setMutedFnRef = useRef<null | ((m: boolean) => void)>(null);
  useEffect(() => {
    setMutedFnRef.current?.(muted);
  }, [muted]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setActiveArena(arenaId);
    const isCanyon = arenaId === 'canyon';
    const isGranite = arenaId === 'granite';
    const isSanctum = arenaId === 'sanctum';

    const isSoftwareGl = detectSoftwareGl();
    const isMobile = detectMobileGpu();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const targetDpr = isSoftwareGl
      ? 1
      : isMobile
        ? Math.min(window.devicePixelRatio || 1, 1.5)
        : Math.min(window.devicePixelRatio || 1, 1.75);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = DAYLIGHT.exposure;
    renderer.setPixelRatio(targetDpr);
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    renderer.domElement.setAttribute('data-testid', 'sky-track-canvas');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.8, isCanyon || isGranite || isSanctum ? 14500 : 4200);
    // Establishing hero shot framing the full circuit (and horizon planet/moons on Space Canyon, Half Dome on Granite Pass, or turquoise lagoon on Sunstone Sanctum)
    const overviewCamPos = isCanyon
      ? new THREE.Vector3(200, 215, 785)
      : isGranite
        ? new THREE.Vector3(-420, 240, 740)
        : isSanctum
          ? new THREE.Vector3(60, 235, 620)
          : new THREE.Vector3(245 * WORLD_SCALE, 228 * WORLD_SCALE, 388 * WORLD_SCALE);
    const overviewTarget = isCanyon
      ? new THREE.Vector3(40, 56, 60)
      : isGranite
        ? new THREE.Vector3(-20, 32, -40)
        : isSanctum
          ? new THREE.Vector3(10, 10, 20)
          : new THREE.Vector3(-12 * WORLD_SCALE, 18 * WORLD_SCALE, -22 * WORLD_SCALE);
    camera.position.copy(overviewCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 22;
    controls.maxDistance = 1550;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.target.copy(overviewTarget);
    controls.update();

    const onControlStart = () => {
      appliedRef.current.transitionActive = false;
      appliedRef.current.needsPresetMove = false;
      if (stateRef.current.cameraMode !== 'orbit') {
        stateRef.current.onUserOrbit();
      }
    };
    controls.addEventListener('start', onControlStart);

    // Build sky, lighting, procedural textures, active arena track, and world (Aether only; Canyon pass 1 uses full cosmic sky + planet + moons + asteroids)
    const skyRig = createSkyAndLighting(scene, renderer, isSoftwareGl, isCanyon || isGranite || isSanctum);
    let canyonSky: CanyonSkyRig | null = null;
    let graniteSky: GraniteSkyRig | null = null;
    let sanctumSky: SanctumSkyRig | null = null;
    if (isCanyon) {
      skyRig.skyMesh.visible = false;
      canyonSky = createCanyonSky(renderer, isMobile);
      scene.add(canyonSky.group);
      scene.fog = canyonSky.fog;
      scene.background = canyonSky.backgroundColor;
      if (canyonSky.environment) {
        scene.environment = canyonSky.environment;
        scene.environmentIntensity = 0.78;
      }
      skyRig.keyLight.color.setHex(0xeef6ff);
      skyRig.keyLight.intensity = 2.5;
      skyRig.keyLight.position.set(520, 580, -320);
      skyRig.hemiLight.color.setHex(0x88beff);
      skyRig.hemiLight.groundColor.setHex(0x7c3e52);
      skyRig.hemiLight.intensity = 1.56;
      skyRig.rimLight.color.setHex(0xffb478);
      skyRig.rimLight.intensity = 0.94;
      skyRig.rimLight.position.set(-420, 220, 480);
      renderer.toneMappingExposure = 1.1;
    } else if (isGranite) {
      skyRig.skyMesh.visible = false;
      graniteSky = createGraniteSky(renderer.capabilities.getMaxAnisotropy(), renderer);
      scene.add(graniteSky.group);
      scene.fog = graniteSky.fog;
      scene.background = graniteSky.backgroundColor;
      if (graniteSky.environment) {
        scene.environment = graniteSky.environment;
        scene.environmentIntensity = 0.65;
      }
      // Warm golden-hour alpine key sun shining from upper-right past Half Dome
      skyRig.keyLight.color.setHex(0xffe0b2);
      skyRig.keyLight.intensity = 2.65;
      skyRig.keyLight.position.set(520, 390, -1420);
      skyRig.hemiLight.color.setHex(0xa8c4e0);
      skyRig.hemiLight.groundColor.setHex(0x7a6554);
      skyRig.hemiLight.intensity = 1.42;
      skyRig.rimLight.color.setHex(0xffc988);
      skyRig.rimLight.intensity = 0.9;
      skyRig.rimLight.position.set(-480, 260, 620);
      renderer.toneMappingExposure = 1.08;
    } else if (isSanctum) {
      skyRig.skyMesh.visible = false;
      sanctumSky = createSanctumSky(renderer, isMobile);
      scene.add(sanctumSky.group);
      scene.fog = sanctumSky.fog;
      scene.background = sanctumSky.backgroundColor;
      if (sanctumSky.environment) {
        scene.environment = sanctumSky.environment;
        scene.environmentIntensity = 0.62;
      }
      // Bright sunlit temple key light with cool violet-blue sky fill for rich storybook shadows
      skyRig.keyLight.color.setHex(0xffecc4);
      skyRig.keyLight.intensity = 2.75;
      skyRig.keyLight.position.set(420, 560, -710);
      skyRig.hemiLight.color.setHex(0x9ecfff);
      skyRig.hemiLight.groundColor.setHex(0x635f8a);
      skyRig.hemiLight.intensity = 1.44;
      skyRig.rimLight.color.setHex(0xffcfa0);
      skyRig.rimLight.intensity = 0.84;
      skyRig.rimLight.position.set(-460, 280, 540);
      renderer.toneMappingExposure = 1.08;
    }

    // Tight texel-snapped directional road shadows on Granite Pass & Sunstone Sanctum (desktop hardware WebGL only)
    const enableGraniteShadows = (isGranite || isSanctum) && !isMobile && !isSoftwareGl;
    const graniteSunDir = isSanctum
      ? new THREE.Vector3(420, 560, -710).normalize()
      : new THREE.Vector3(520, 390, -1420).normalize();
    const SHADOW_EXTENT = 68;
    const SHADOW_MAP_SIZE = 1024;
    const SHADOW_TEXEL_SIZE = (SHADOW_EXTENT * 2) / SHADOW_MAP_SIZE;
    const _shadowFocus = new THREE.Vector3();
    const setShadowCasting = (obj: THREE.Object3D, enabled: boolean) => {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const isTransparent = Boolean(mat && 'transparent' in mat && mat.transparent);
          const isBasic = Boolean(mat && mat.type === 'MeshBasicMaterial');
          if (!isTransparent && !isBasic) {
            mesh.castShadow = enabled;
          }
        }
      });
    };
    if (enableGraniteShadows) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      skyRig.keyLight.castShadow = true;
      skyRig.keyLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
      skyRig.keyLight.shadow.camera.left = -SHADOW_EXTENT;
      skyRig.keyLight.shadow.camera.right = SHADOW_EXTENT;
      skyRig.keyLight.shadow.camera.top = SHADOW_EXTENT;
      skyRig.keyLight.shadow.camera.bottom = -SHADOW_EXTENT;
      skyRig.keyLight.shadow.camera.near = 10;
      skyRig.keyLight.shadow.camera.far = 360;
      skyRig.keyLight.shadow.bias = -0.0006;
      skyRig.keyLight.shadow.normalBias = 0.045;
      scene.add(skyRig.keyLight.target);
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = !isCanyon && !isGranite && !isSanctum ? createProceduralTextures(renderer) : null;
    const sharedGraniteRockPbr = isGranite ? createStratifiedGranitePBR(maxAniso, 2, 2, 4427) : undefined;
    const graniteTunnelFocus = { x: 0, y: 0, z: 0 };
    const track = isCanyon
      ? buildCanyonTrack(maxAniso)
      : isGranite
        ? buildGraniteTrack(maxAniso, sharedGraniteRockPbr, isMobile, graniteTunnelFocus)
        : isSanctum
          ? buildSanctumTrack(maxAniso, isMobile)
          : buildRaceTrack(textures!);
    const world: WorldBuildResult | null = isCanyon || isGranite || isSanctum ? null : buildWorldEnvironment({ isMobile });
    const canyonWorld: CanyonWorldResult | null = isCanyon ? buildCanyonWorld(maxAniso, isMobile) : null;
    const graniteWorld: GraniteWorldResult | null = isGranite
      ? buildGraniteWorld(maxAniso, sharedGraniteRockPbr, isMobile)
      : null;
    const sanctumWorld: SanctumWorldResult | null = isSanctum ? buildSanctumWorld(isMobile, maxAniso) : null;

    scene.add(track.group);
    if (world) {
      scene.add(world.group);
    }
    if (canyonWorld) {
      scene.add(canyonWorld.group);
    }
    if (graniteWorld) {
      scene.add(graniteWorld.group);
    }
    if (sanctumWorld) {
      scene.add(sanctumWorld.group);
    }

    const trackMeta = getTrackMetadata(arenaId);
    const totalLen = trackMeta.totalLengthMeters;

    const disposeObject3D = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        const renderable = child as THREE.Mesh | THREE.LineSegments;
        if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
          if (!renderable.geometry?.userData?.shared) {
            renderable.geometry?.dispose();
          }
          if (Array.isArray(renderable.material)) {
            renderable.material.forEach((mt) => {
              if (!mt?.userData?.shared) mt.dispose();
            });
          } else if (renderable.material && !renderable.material.userData?.shared) {
            renderable.material.dispose();
          }
        }
      });
    };

    // Mount active Drift Vehicle (or Classic Voxel Kart), shield dome, VFX rig, and procedural audio engine
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
    let kartRig: ExtendedKartRig = createAnyKartRig(stateRef.current.driverId, {
      paintHex: stateRef.current.paintColor,
      maxAnisotropy,
    });
    let playerShieldDome = createShieldDome();
    playerShieldDome.scale.setScalar(getVehicleShieldScale(stateRef.current.driverId));
    const bumperRack = createBumperPowerUpRack();
    const anchorBumperRack = (rig: ExtendedKartRig) => {
      rig.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(rig.group);
      const rearZ = Number.isFinite(box.min.z) ? box.min.z : -2.0;
      const topY = Number.isFinite(box.max.y) ? box.max.y : 1.5;
      // Tuck cleanly just behind the rear bumper/spoiler at chase-camera eye height
      bumperRack.setAnchor(rearZ - 0.52, Math.max(1.48, Math.min(2.15, topY * 0.72 + 0.58)));
    };
    anchorBumperRack(kartRig);
    kartRig.group.add(playerShieldDome);
    kartRig.group.add(bumperRack.group);
    const kartEffects = createKartEffects();
    const audio = createRaceAudio(stateRef.current.muted);
    setMutedFnRef.current = (m: boolean) => audio.setMuted(m);
    const lockOnReticle = createLockOnReticle();
    if (enableGraniteShadows) setShadowCasting(kartRig.group, true);
    scene.add(kartRig.group);
    scene.add(kartEffects.group);
    scene.add(lockOnReticle);

    // Mount all 8 Blur-style sculptural pickups across 14 strategic 3-lane rows (42 nodes)
    const pickups = createInitialPickups()
      .filter((pk) => !isInTrackGap(pk.t))
      .map((pk) => {
        const sp = getTrackSplitProfileAt(pk.t);
        if (sp?.medianActive && Math.abs(pk.lateral) < sp.medianHalfWidth + 1.8) {
          return { ...pk, lateral: pk.id.charCodeAt(pk.id.length - 1) % 2 === 0 ? 9.2 : -9.2 };
        }
        return pk;
      });
    const pickupSpawns = pickups.map((pk) => {
      const f = sampleTrackAt(pk.t);
      const lift = getTrackSurfaceOffsetAt(pk.t, pk.lateral);
      return {
        id: pk.id,
        type: pk.type,
        position: new THREE.Vector3(
          f.position.x + f.binormal.x * pk.lateral + f.normal.x * lift,
          f.position.y + f.binormal.y * pk.lateral + f.normal.y * lift,
          f.position.z + f.binormal.z * pk.lateral + f.normal.z * lift
        ),
        normal: new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z).normalize(),
      };
    });
    const pickupVisuals = createPickupVisualSet(pickupSpawns);
    scene.add(pickupVisuals.group);

    // Mount 5 AI rival drift vehicles (ordered with the 6 default track racers first, never duplicating player)
    const aiRoster = DRIFT_VEHICLES.map((v) => ({
      driverId: v.id,
      name: v.name,
      primaryColor: hexStringToNumber(v.defaultPaintHex),
    }));
    interface AiEntity {
      state: AiRacerState;
      rig: ExtendedKartRig;
      shieldDome: THREE.Mesh;
      spinTimer: number;
      spinDuration: number;
      spinDir: number;
      rebootSpin: boolean;
      smokeAccum: number;
      fallInitialized: boolean;
      fallPos: THREE.Vector3;
      fallVel: THREE.Vector3;
      fallRollSign: number;
      fallPitchRate: number;
      fallRollRate: number;
      fallYawRate: number;
      fallTrailAccum: number;
      bumpRoll: number;
      bumpPitch: number;
      bumpSquash: number;
      lastHopY: number;
    }
    let aiEntities: AiEntity[] = [];

    const clearAiEntities = () => {
      for (const ent of aiEntities) {
        scene.remove(ent.rig.group);
        disposeObject3D(ent.shieldDome);
        ent.rig.dispose();
      }
      aiEntities = [];
    };

    const buildAiEntities = (playerDriverId: string) => {
      clearAiEntities();
      const states = createAiRacers(aiRoster, playerDriverId);
      aiEntities = states.map((st) => {
        const rig = createAnyKartRig(st.driverId, { maxAnisotropy });
        const shieldDome = createShieldDome();
        shieldDome.scale.setScalar(getVehicleShieldScale(st.driverId));
        if (enableGraniteShadows) setShadowCasting(rig.group, true);
        rig.group.add(shieldDome);
        scene.add(rig.group);
        return {
          state: st,
          rig,
          shieldDome,
          spinTimer: 0,
          spinDuration: 0.78,
          spinDir: 1,
          rebootSpin: false,
          smokeAccum: 0,
          fallInitialized: false,
          fallPos: new THREE.Vector3(),
          fallVel: new THREE.Vector3(),
          fallRollSign: 1,
          fallPitchRate: 2.6,
          fallRollRate: 3.8,
          fallYawRate: 1.5,
          fallTrailAccum: 0,
          bumpRoll: 0,
          bumpPitch: 0,
          bumpSquash: 0,
          lastHopY: 0,
        };
      });
    };

    buildAiEntities(stateRef.current.driverId);

    // Live combat projectiles & barge shockwaves
    let nextCombatId = 1;
    interface LiveProjectile {
      data: ActiveProjectile;
      mesh: THREE.Group;
      nearMissed?: boolean;
    }
    interface LiveBargeWave {
      data: BargeWave;
      mesh: THREE.Group;
      hitIds: Set<string>;
    }
    interface LiveItemEffect {
      kind: 'nitro' | 'repair' | 'bolt';
      ownerId: string;
      mesh: THREE.Group;
      life: number;
      maxLife: number;
    }
    let liveProjectiles: LiveProjectile[] = [];
    let liveWaves: LiveBargeWave[] = [];
    let liveItemEffects: LiveItemEffect[] = [];
    const _activeMines: ActiveProjectile[] = [];
    const combatGroup = new THREE.Group();
    combatGroup.name = 'CombatFX';
    scene.add(combatGroup);

    const spawnItemEffect = (ownerId: string, kind: 'nitro' | 'repair' | 'bolt', duration: number) => {
      const mesh = createItemActivationEffect(kind);
      combatGroup.add(mesh);
      liveItemEffects.push({
        kind,
        ownerId,
        mesh,
        life: duration,
        maxLife: duration,
      });
    };

    const clearCombat = () => {
      for (const lp of liveProjectiles) {
        combatGroup.remove(lp.mesh);
        disposeObject3D(lp.mesh);
      }
      liveProjectiles = [];
      for (const lw of liveWaves) {
        combatGroup.remove(lw.mesh);
        disposeObject3D(lw.mesh);
      }
      liveWaves = [];
      for (const fx of liveItemEffects) {
        combatGroup.remove(fx.mesh);
        disposeObject3D(fx.mesh);
      }
      liveItemEffects = [];
    };

    // Player state
    let driveState = createInitialDriveState(0.015);
    let playerHp = MAX_RACER_HP;
    let playerShieldTimer = 0;
    let playerStunTimer = 0;
    let playerBlinkTimer = 0;
    let playerSpinTimer = 0;
    let playerSpinDuration = 0.78;
    let playerSpinDir = 1;
    let playerRebootSpin = false;
    const FALL_DURATION = 1.55;
    const RESPAWN_DROP_DURATION = 0.58;
    let fallTimer = 0;
    let fallRollSign = 1;
    let fallTrailAccum = 0;
    let respawnDropTimer = 0;
    let respawnTouchdownDone = false;
    let playerSpinTrailAccum = 0;
    let playerSmokeAccum = 0;
    let playerGravelAccum = 0;
    let playerBlinkDelay = 0;
    const fallPos = new THREE.Vector3();
    const fallVel = new THREE.Vector3();
    const fallCamPos = new THREE.Vector3();
    let hitstopTimer = 0;
    let hitShakeTimer = 0;
    let hitFovKick = 0;
    let hitRollKick = 0;
    let camPunchDip = 0;
    let camDriftSway = 0;
    let camTunnelBlend = 0;
    let prevPlayerPos = 8;
    let screenFlash: DriveTelemetry['screenFlash'] = null;
    let flashTimer = 0;
    let flashId = 0;
    let lastLockedId: string | null = null;
    let shuntLocked = false;
    let victoryAngle = 0.5;
    let confettiTimer = 0;
    let confettiWavesLeft = 0;
    let playerInventory: PowerUpInventory = { slots: [], selectedIndex: 0 };
    let eventToast: string | null = null;
    let eventToastTimer = 0;
    let toastVersion = 0;
    let countdownTimer = stateRef.current.cameraMode === 'drive' ? 3.0 : 0;
    let goFlashTimer = 0;
    let lastAnnouncedStep: 3 | 2 | 1 | 0 | null = null;
    let prevMode: CameraMode = stateRef.current.cameraMode;
    const startCountdown = () => {
      countdownTimer = 3.0;
      goFlashTimer = 0;
      lastAnnouncedStep = null;
    };
    const triggerFlash = (kind: NonNullable<DriveTelemetry['screenFlash']>, duration = 0.5) => {
      screenFlash = kind;
      flashTimer = duration;
      flashId += 1;
    };
    let lastPadHitCounter = 0;
    let lastTurboReleaseCounter = 0;
    let lastJumpLaunchCounter = 0;
    let lastJumpLandCounter = 0;
    let bumpCooldown = 0;
    let playerBumpLatVel = 0;
    let playerBumpHeading = 0;
    let playerBumpRoll = 0;
    let playerBumpPitch = 0;
    let playerBumpSquash = 0;
    let lastPlayerHopY = 0;
    let playerFallPitchRate = 2.6;
    let playerFallRollRate = 3.8;
    let playerFallYawRate = 1.4;
    const getVehicleMass = (id: string): number => getVehicleHandling(id).mass;
    let prevBoosting = false;
    let lastLap = driveState.lap;
    let lapTimerActive = false;
    let lapTimeMs = 0;
    let totalRaceTimeMs = 0;
    let raceFinished = false;
    let finalStandings: RaceStandingRow[] = [];
    let lastLapTimeMs: number | null = null;
    let lapDeltaMs: number | null = null;
    let bestLapTimeMs: number | null = null;
    try {
      const saved = window.localStorage.getItem('aether_circuit_best_lap_ms');
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 1000) bestLapTimeMs = parsed;
      }
    } catch {
      // Ignore storage errors
    }

    const pushToast = (msg: string, duration = 2.0) => {
      eventToast = msg;
      eventToastTimer = duration;
      toastVersion += 1;
    };

    const getSnapshots = (): RaceRacerSnapshot[] => {
      const playerMeta = getRacerMeta(stateRef.current.driverId, stateRef.current.paintColor);
      const snaps: RaceRacerSnapshot[] = [
        {
          id: 'player',
          isPlayer: true,
          t: driveState.t,
          lateral: driveState.lateral,
          lapProgress: driveState.lapProgress,
          speed: driveState.speed,
          hp: playerHp,
          shieldTimer: playerShieldTimer,
          primaryColor: playerMeta.primaryColor,
          name: playerMeta.name,
        },
      ];
      for (const ent of aiEntities) {
        snaps.push({
          id: ent.state.id,
          isPlayer: false,
          t: ent.state.t,
          lateral: ent.state.lateral,
          lapProgress: ent.state.lapProgress,
          speed: ent.state.speed,
          hp: ent.state.hp,
          shieldTimer: ent.state.shieldTimer,
          primaryColor: ent.state.primaryColor,
          name: ent.state.name,
        });
      }
      return snaps;
    };

    const spawnProjectile = (data: Omit<ActiveProjectile, 'id'>) => {
      const full: ActiveProjectile = { ...data, id: nextCombatId++ };
      const mesh = createProjectileVisual(data.kind);
      combatGroup.add(mesh);
      liveProjectiles.push({ data: full, mesh });
    };

    const _burstPos = new THREE.Vector3();

    const applyHitToPlayer = (label: string, dmg: number, knockLat = 0) => {
      if (fallTimer > 0 || respawnDropTimer > 0) return;
      if (playerShieldTimer > 0) {
        playerShieldTimer = 0;
        kartEffects.burstAt(_kartPos, 0x67e8f9, 22, 10);
        triggerFlash('shield', 0.45);
        triggerHaptic(25);
        audio.playHit(true);
        pushToast('SHIELD BLOCK', 1.7);
        return;
      }
      playerHp = Math.max(0, playerHp - dmg);
      playerStunTimer = 0.92;
      hitstopTimer = 0.085;
      hitShakeTimer = 0.78;
      const dir = knockLat !== 0 ? (knockLat > 0 ? 1 : -1) : Math.random() > 0.5 ? 1 : -1;
      const kick = knockLat !== 0 ? knockLat : dir * (3.1 + Math.random() * 1.6);
      playerSpinDir = dir;
      hitFovKick = playerHp <= 0 ? 13.5 : 9.5;
      hitRollKick = (playerHp <= 0 ? 0.28 : 0.2) * dir;
      camPunchDip = playerHp <= 0 ? 0.95 : 0.65;
      playerSpinTrailAccum = 0;
      // Smooth velocity-based knockback scaled by vehicle weight/stability (no instant lateral teleport)
      const pHandling = getVehicleHandling(stateRef.current.driverId);
      const scaledKick = kick * pHandling.knockbackTakenScale;
      const hitBounds = getLateralBounds(sampleTrackAt(driveState.t).width);
      playerBumpLatVel = Math.max(-24, Math.min(24, playerBumpLatVel + scaledKick * 3.8));
      playerBumpRoll = Math.max(-0.32, Math.min(0.32, playerBumpRoll - dir * 0.22 * Math.min(1.25, pHandling.knockbackTakenScale)));
      playerBumpSquash = -0.28;
      const nudgeLat = Math.max(
        -hitBounds.fallOffLateral + 0.2,
        Math.min(hitBounds.fallOffLateral - 0.2, driveState.lateral + scaledKick * 0.18)
      );
      const playerHitSpeedKeep = Math.max(0.38, Math.min(0.72, 0.46 * pHandling.hitSlowRetention));
      driveState = {
        ...driveState,
        speed: driveState.speed * playerHitSpeedKeep,
        lateral: nudgeLat,
        wallHitTimer: 0.55,
      };
      triggerFlash('damage', 0.62);
      triggerHaptic([40, 25, 80]);
      audio.playSpinOut();
      const playerPaintHex = getRacerMeta(stateRef.current.driverId, stateRef.current.paintColor).primaryColor;
      if (playerHp <= 0) {
        playerSpinDuration = 1.28;
        playerSpinTimer = 1.28;
        playerRebootSpin = true;
        playerStunTimer = 1.35;
        playerHp = MAX_RACER_HP;
        playerShieldTimer = 1.45;
        playerBlinkDelay = 0.58;
        playerBlinkTimer = 1.25;
        kartEffects.burstAt(_kartPos, 0xf97316, 48, 20);
        kartEffects.burstAt(_kartPos, playerPaintHex, 20, 17);
        kartEffects.burstAt(_kartPos, 0xfef08a, 18, 15);
        kartEffects.burstSmokeAt(_kartPos, 16, true);
        pushToast('HULL REBOOTED', 2.2);
      } else {
        playerSpinDuration = 0.95;
        playerSpinTimer = 0.95;
        playerRebootSpin = false;
        kartEffects.burstAt(_kartPos, 0xff4d6d, 28, 16);
        kartEffects.burstAt(_kartPos, playerPaintHex, 16, 14);
        kartEffects.burstAt(_kartPos, 0xfbbf24, 14, 12);
        kartEffects.burstSmokeAt(_kartPos, 8, false);
        pushToast(label, 1.8);
      }
    };

    const applyHitToAi = (
      ent: AiEntity,
      dmg: number,
      pushLat = 0,
      attackerId?: string
    ): 'hit' | 'shield' | 'reboot' => {
      const ai = ent.state;
      if ((ai.fallTimer ?? 0) > 0 || (ai.respawnDropTimer ?? 0) > 0) return 'hit';
      const af = sampleTrackAt(ai.t);
      _burstPos.set(
        af.position.x + af.binormal.x * ai.lateral + af.normal.x * 0.5,
        af.position.y + af.binormal.y * ai.lateral + af.normal.y * 0.5,
        af.position.z + af.binormal.z * ai.lateral + af.normal.z * 0.5
      );
      if (ai.shieldTimer > 0) {
        ai.shieldTimer = 0;
        kartEffects.burstAt(_burstPos, 0x67e8f9, 18, 10);
        return 'shield';
      }
      const aiHandling = getVehicleHandling(ai.driverId);
      ai.hp = Math.max(0, ai.hp - dmg);
      ai.stunTimer = 0.78;
      ai.speed *= Math.max(0.45, Math.min(0.78, 0.58 * aiHandling.hitSlowRetention));
      ai.wallHitTimer = 0.36;
      if (attackerId) {
        ai.lastHitBy = attackerId;
        ai.lastHitTimer = 2.6;
      }
      const kick = (pushLat !== 0 ? pushLat : (Math.random() > 0.5 ? 1 : -1) * 2.4) * aiHandling.knockbackTakenScale;
      const hitDir = kick >= 0 ? 1 : -1;
      // Smooth velocity knockback scaled by AI vehicle stability (heavy shoves >= 3.2 can blast rivals off open edges)
      ai.bumpLatVel = Math.max(-24, Math.min(24, (ai.bumpLatVel ?? 0) + kick * (Math.abs(pushLat) >= 3.2 ? 3.5 : 2.6)));
      ai.bumpRecoveryTimer = Math.max(ai.bumpRecoveryTimer ?? 0, Math.abs(pushLat) >= 3.2 ? 0.55 : 0.36);
      ent.bumpRoll = Math.max(-0.32, Math.min(0.32, ent.bumpRoll - hitDir * 0.22 * Math.min(1.25, aiHandling.knockbackTakenScale)));
      ent.bumpSquash = -0.28;
      ent.spinDir = hitDir;
      if (ai.hp <= 0) {
        ai.hp = MAX_RACER_HP;
        ai.stunTimer = 1.25;
        ent.spinDuration = 1.28;
        ent.spinTimer = 1.28;
        ent.rebootSpin = true;
        kartEffects.burstAt(_burstPos, 0xf97316, 40, 19);
        kartEffects.burstAt(_burstPos, ai.primaryColor, 18, 16);
        kartEffects.burstAt(_burstPos, 0xfef08a, 16, 14);
        kartEffects.burstSmokeAt(_burstPos, 14, true);
        return 'reboot';
      }
      ent.spinDuration = 0.95;
      ent.spinTimer = 0.95;
      ent.rebootSpin = false;
      kartEffects.burstAt(_burstPos, 0xff4d6d, 22, 15);
      kartEffects.burstAt(_burstPos, ai.primaryColor, 14, 13);
      kartEffects.burstSmokeAt(_burstPos, 7, false);
      return 'hit';
    };

    const activatePowerUp = (
      ownerId: string,
      kind: PowerUpType,
      originT: number,
      originLat: number,
      originSpeed: number,
      remainingCharges = 0
    ) => {
      const isPlayer = ownerId === 'player';
      const ownerEnt = isPlayer ? null : aiEntities.find((e) => e.state.id === ownerId) ?? null;

      if (isPlayer) {
        audio.playFire(kind);
        if (kind === 'bolt' && remainingCharges > 0) {
          pushToast(`BOLT ×${remainingCharges}`, 1.1);
        } else {
          pushToast(POWER_UPS[kind].label.toUpperCase(), 1.4);
        }
      } else if (ownerEnt && Math.abs(wrappedDeltaT(driveState.t, originT)) * totalLen < 120) {
        audio.playFire(kind);
      }

      switch (kind) {
        case 'nitro':
          if (isPlayer) {
            driveState = {
              ...driveState,
              boostTimer: Math.max(driveState.boostTimer, 1.85),
              speed: Math.max(driveState.speed, 62),
            };
          } else if (ownerEnt) {
            ownerEnt.state.boostTimer = Math.max(ownerEnt.state.boostTimer, 1.7);
            ownerEnt.state.speed = Math.max(ownerEnt.state.speed, 58);
          }
          spawnItemEffect(ownerId, 'nitro', 0.56);
          break;
        case 'shield':
          if (isPlayer) {
            playerShieldTimer = 6.0;
          } else if (ownerEnt) {
            ownerEnt.state.shieldTimer = 5.5;
          }
          break;
        case 'repair':
          if (isPlayer) {
            playerHp = Math.min(MAX_RACER_HP, playerHp + 2);
            driveState = {
              ...driveState,
              boostTimer: Math.max(driveState.boostTimer, 0.65),
            };
            pushToast('REPAIRED +2', 1.6);
          } else if (ownerEnt) {
            ownerEnt.state.hp = Math.min(MAX_RACER_HP, ownerEnt.state.hp + 2);
            ownerEnt.state.boostTimer = Math.max(ownerEnt.state.boostTimer, 0.55);
          }
          spawnItemEffect(ownerId, 'repair', 0.85);
          break;
        case 'shunt': {
          // Lock onto nearest rival ahead within 240 m
          const snaps = getSnapshots();
          let bestTarget: string | null = null;
          let bestAhead = 240;
          for (const s of snaps) {
            if (s.id === ownerId) continue;
            const dAhead = wrappedDeltaT(originT, s.t) * totalLen;
            if (dAhead > 2 && dAhead < bestAhead) {
              bestAhead = dAhead;
              bestTarget = s.id;
            }
          }
          spawnProjectile({
            kind: 'shunt',
            ownerId,
            t: ((originT + 3.4 / totalLen) % 1 + 1) % 1,
            lateral: originLat,
            speed: Math.max(90, originSpeed + 36),
            latSpeed: 0,
            targetId: bestTarget,
            life: 4.5,
            maxLife: 4.5,
            radiusMeters: 2.8,
          });
          break;
        }
        case 'bolt': {
          // Blur-style: each press fires one single high-velocity Bolt shot
          spawnProjectile({
            kind: 'bolt',
            ownerId,
            t: ((originT + 3.3 / totalLen) % 1 + 1) % 1,
            lateral: originLat,
            speed: Math.max(112, originSpeed + 54),
            latSpeed: 0,
            targetId: null,
            life: 2.4,
            maxLife: 2.4,
            radiusMeters: 2.3,
          });
          spawnItemEffect(ownerId, 'bolt', 0.24);
          break;
        }
        case 'mine': {
          spawnProjectile({
            kind: 'mine',
            ownerId,
            t: ((originT - 3.8 / totalLen) % 1 + 1) % 1,
            lateral: originLat,
            speed: 0,
            latSpeed: 0,
            targetId: null,
            life: 22.0,
            maxLife: 22.0,
            radiusMeters: 2.6,
          });
          break;
        }
        case 'barge': {
          const waveMesh = createBargeWaveMesh();
          combatGroup.add(waveMesh);
          liveWaves.push({
            data: {
              id: nextCombatId++,
              ownerId,
              t: originT,
              lateral: originLat,
              life: 0.65,
              maxLife: 0.65,
              radiusMeters: 16,
            },
            mesh: waveMesh,
            hitIds: new Set<string>(),
          });
          break;
        }
        case 'shock': {
          const sorted = sortRaceStandings(getSnapshots());
          const leader = sorted[0];
          const leaderT = leader ? leader.t : originT;
          const baseLat = leader ? leader.lateral : 0;
          const laneChoices = [baseLat, baseLat >= 0 ? -4.5 : 4.5, 0];
          for (let i = 0; i < 3; i++) {
            spawnProjectile({
              kind: 'shock',
              ownerId,
              t: ((leaderT + (24 + i * 22) / totalLen) % 1 + 1) % 1,
              lateral: laneChoices[i],
              speed: 0,
              latSpeed: 0,
              targetId: null,
              life: 9.0,
              maxLife: 9.0,
              radiusMeters: 3.6,
            });
          }
          if (!isPlayer && leader?.isPlayer) {
            pushToast('SHOCK INCOMING', 2.0);
          }
          break;
        }
      }
    };

    const firePlayerPowerUp = () => {
      if (stateRef.current.cameraMode !== 'drive' || fallTimer > 0) return;
      const preIdx = Math.max(0, Math.min(playerInventory.slots.length - 1, playerInventory.selectedIndex));
      const preCharges = getSlotCharges(playerInventory, preIdx);
      const used = consumeSelectedPowerUp(playerInventory);
      if (!used) return;
      const remaining = preCharges > 1 ? preCharges - 1 : 0;
      activatePowerUp('player', used, driveState.t, driveState.lateral, driveState.speed, remaining);
    };

    const cyclePlayerPowerUp = (dir: 1 | -1 = 1) => {
      cycleInventorySlot(playerInventory, dir);
    };

    if (powerUpActionRef) {
      powerUpActionRef.current = {
        fire: firePlayerPowerUp,
        cycle: cyclePlayerPowerUp,
      };
    }

    const swapDriver = (nextId: string, paintHex?: string) => {
      scene.remove(kartRig.group);
      kartRig.group.remove(bumperRack.group);
      disposeObject3D(playerShieldDome);
      kartRig.dispose();
      kartRig = createAnyKartRig(nextId, { paintHex, maxAnisotropy });
      anchorBumperRack(kartRig);
      playerShieldDome = createShieldDome();
      playerShieldDome.scale.setScalar(getVehicleShieldScale(nextId));
      kartRig.group.add(playerShieldDome);
      kartRig.group.add(bumperRack.group);
      if (enableGraniteShadows) setShadowCasting(kartRig.group, true);
      scene.add(kartRig.group);
      // Avoid duplicating player's chosen vehicle among AI rivals
      if (aiEntities.some((e) => e.state.driverId === nextId)) {
        buildAiEntities(nextId);
      }
    };
    appliedRef.current.swapDriverFn = swapDriver;
    appliedRef.current.setPaintFn = (hex: string) => {
      kartRig.setPaintColor?.(hex);
    };

    const resetDrive = () => {
      driveState = createInitialDriveState(0.015);
      playerHp = MAX_RACER_HP;
      playerShieldTimer = 0;
      playerStunTimer = 0;
      playerBlinkTimer = 0;
      playerBlinkDelay = 0;
      playerSpinTimer = 0;
      playerSpinDuration = 0.95;
      playerSpinDir = 1;
      playerRebootSpin = false;
      playerSpinTrailAccum = 0;
      playerSmokeAccum = 0;
      playerGravelAccum = 0;
      fallTimer = 0;
      fallTrailAccum = 0;
      respawnDropTimer = 0;
      respawnTouchdownDone = false;
      hitstopTimer = 0;
      hitShakeTimer = 0;
      hitFovKick = 0;
      hitRollKick = 0;
      camPunchDip = 0;
      camDriftSway = 0;
      camTunnelBlend = 0;
      prevPlayerPos = 8;
      screenFlash = null;
      flashTimer = 0;
      lastLockedId = null;
      shuntLocked = false;
      lockOnReticle.visible = false;
      victoryAngle = 0.5;
      confettiTimer = 0;
      confettiWavesLeft = 0;
      kartRig.group.visible = true;
      playerInventory = { slots: [], selectedIndex: 0 };
      eventToast = null;
      eventToastTimer = 0;
      lastPadHitCounter = 0;
      lastTurboReleaseCounter = 0;
      lastJumpLaunchCounter = 0;
      lastJumpLandCounter = 0;
      bumpCooldown = 0;
      playerBumpLatVel = 0;
      playerBumpHeading = 0;
      playerBumpRoll = 0;
      playerBumpPitch = 0;
      playerBumpSquash = 0;
      lastPlayerHopY = 0;
      prevBoosting = false;
      lastLap = driveState.lap;
      lapTimerActive = false;
      lapTimeMs = 0;
      totalRaceTimeMs = 0;
      raceFinished = false;
      finalStandings = [];
      lastLapTimeMs = null;
      lapDeltaMs = null;
      for (const pk of pickups) pk.respawnTimer = 0;
      clearCombat();
      buildAiEntities(stateRef.current.driverId);
      kartEffects.reset();
      startCountdown();
      appliedRef.current.needsPresetMove = true;
    };
    appliedRef.current.resetDriveFn = resetDrive;

    // Pre-compile shaders once on GPU (skip on software WebGL to avoid stall)
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Camera preset targets derived from actual scene landmarks
    const makeCanyonCam = (tPos: number, backMeters: number, liftMeters: number, sideMeters: number, lookAheadT: number) => {
      const f = sampleTrackAt(tPos);
      const tgt = sampleTrackAt(lookAheadT);
      return {
        pos: new THREE.Vector3(
          f.position.x - f.tangent.x * backMeters + f.binormal.x * sideMeters + f.normal.x * liftMeters,
          f.position.y - f.tangent.y * backMeters + f.binormal.y * sideMeters + f.normal.y * liftMeters,
          f.position.z - f.tangent.z * backMeters + f.binormal.z * sideMeters + f.normal.z * liftMeters
        ),
        target: new THREE.Vector3(
          tgt.position.x + tgt.normal.x * 3.5,
          tgt.position.y + tgt.normal.y * 3.5,
          tgt.position.z + tgt.normal.z * 3.5
        ),
      };
    };

    const presets: Record<Exclude<CameraMode, 'drive' | 'flythrough' | 'orbit'>, { pos: THREE.Vector3; target: THREE.Vector3 }> =
      world !== null
        ? {
            overview: { pos: overviewCamPos, target: overviewTarget },
            overpass: { pos: world.anchors.overpassCamPos, target: world.anchors.overpassTarget },
            arch: {
              pos: world.anchors.archCamPos,
              target: world.anchors.archTarget,
            },
            waterfall: { pos: world.anchors.waterfallCamPos, target: world.anchors.waterfallTarget },
          }
        : isGranite
          ? {
              overview: { pos: overviewCamPos, target: overviewTarget },
              // Split Fork (rock tunnel left vs. elevated cliff boost deck right!)
              overpass: makeCanyonCam(0.422, 34, 15, 0, 0.495),
              // Uphill Switchbacks (tight mountain hairpins!)
              arch: makeCanyonCam(0.185, 34, 18, -14, 0.275),
              // Summit Plunge (dramatic downhill valley sweep!)
              waterfall: makeCanyonCam(0.615, 36, 18, -10, 0.695),
            }
        : isSanctum
          ? {
              overview: { pos: overviewCamPos, target: overviewTarget },
              // Aqueduct Curves with turquoise water channel
              overpass: makeCanyonCam(0.18, 28, 12, -10, 0.25),
              // Canopy Ridge sweepers
              arch: makeCanyonCam(0.41, 34, 15, -12, 0.48),
              // Lagoon Causeway & waterfall ramp jump
              waterfall: makeCanyonCam(0.625, 34, 16, -12, 0.688),
            }
          : {
              overview: { pos: overviewCamPos, target: overviewTarget },
              // Helix (360° descending see-through glass corkscrew!)
              overpass: makeCanyonCam(0.185, 32, 18, -14, 0.255),
              // Switchbacks (balanced LEFT/RIGHT canyon cliff whips!)
              arch: makeCanyonCam(0.665, 34, 16, -12, 0.725),
              // Hairpin (tight climbing slingshot back onto launch straight!)
              waterfall: makeCanyonCam(0.848, 30, 15, -12, 0.905),
            };

    // Place camera immediately on the initial preset (drive handles its own snap on first tick)
    if (
      stateRef.current.cameraMode !== 'drive' &&
      stateRef.current.cameraMode !== 'flythrough' &&
      stateRef.current.cameraMode !== 'orbit'
    ) {
      const initPreset = presets[stateRef.current.cameraMode];
      camera.position.copy(initPreset.pos);
      controls.target.copy(initPreset.target);
      controls.update();
    }

    // Track flythrough progress
    let trackT = 0.015; // Start right approaching the Grand Start/Finish Citadel Gate!
    let lastReportTime = 0;
    let lastDriveReportTime = 0;
    let lastTelemetrySig = '';

    // Pre-allocated scratch vectors & matrix (zero GC in loop)
    const _desiredPos = new THREE.Vector3();
    const _desiredTarget = new THREE.Vector3();
    const _upVec = new THREE.Vector3(0, 1, 0);
    const _worldUp = new THREE.Vector3(0, 1, 0);
    const _camLookDir = new THREE.Vector3();
    const _camRight = new THREE.Vector3();
    const _kartPos = new THREE.Vector3();
    const _kartFwd = new THREE.Vector3();
    const _kartRight = new THREE.Vector3();
    const _visualFwd = new THREE.Vector3();
    const _visualRight = new THREE.Vector3();
    const _kartLeft = new THREE.Vector3();
    const _kartUp = new THREE.Vector3();
    const _basisMat = new THREE.Matrix4();

    let maxDpr = targetDpr;
    let activeDpr = targetDpr;
    let perfWindowTime = 0;
    let perfWindowFrames = 0;
    let dprCooldown = 2.0;

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      maxDpr = isSoftwareGl
        ? 1
        : isMobile
          ? Math.min(window.devicePixelRatio || 1, 1.5)
          : Math.min(window.devicePixelRatio || 1, 1.75);
      activeDpr = Math.min(activeDpr, maxDpr);
      renderer.setPixelRatio(activeDpr);
    };
    window.addEventListener('resize', handleResize);

    // Subtle WASD/Arrow free-camera glide support when orbiting
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (stateRef.current.garageOpen) return;
      const key = e.key.toLowerCase();
      if (stateRef.current.cameraMode === 'drive') {
        if (key === ' ' || key.startsWith('arrow')) {
          e.preventDefault();
        }
        if (!e.repeat && (key === 'e' || key === 'f')) {
          firePlayerPowerUp();
        } else if (!e.repeat && key === 'q') {
          cyclePlayerPowerUp(1);
        }
      }
      keys.add(key);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    const onUnlockAudio = () => audio.unlock();
    window.addEventListener('pointerdown', onUnlockAudio, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onUnlockAudio, { passive: true });
    window.addEventListener('keyup', onKeyUp);

    let disposed = false;
    let frameId = 0;
    let lastPerf = performance.now();
    let simTime = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 90);
      }
    };

    const _fwd = new THREE.Vector3();
    const _right = new THREE.Vector3();

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = Math.max(0.001, (now - lastPerf) / 1000);
      const dt = Math.min(0.08, rawDt);
      lastPerf = now;
      simTime += dt;

      // Adaptive resolution scaling under sustained GPU load (hardware WebGL only)
      if (!isSoftwareGl && rawDt < 0.15) {
        if (dprCooldown > 0) {
          dprCooldown -= rawDt;
        } else {
          perfWindowTime += rawDt;
          perfWindowFrames += 1;
          if (perfWindowTime >= 0.75) {
            const fps = perfWindowFrames / perfWindowTime;
            perfWindowTime = 0;
            perfWindowFrames = 0;
            if (fps < 47 && activeDpr > 1.0) {
              activeDpr = Math.max(1.0, activeDpr - 0.15);
              renderer.setPixelRatio(activeDpr);
              dprCooldown = 1.2;
            } else if (fps > 57 && activeDpr < maxDpr) {
              activeDpr = Math.min(maxDpr, activeDpr + 0.1);
              renderer.setPixelRatio(activeDpr);
              dprCooldown = 2.0;
            }
          }
        }
      }

      const mode = stateRef.current.cameraMode;
      const playing = stateRef.current.isPlaying;

      // Consume scrub slider jumps immediately
      if (stateRef.current.scrubTarget !== null) {
        trackT = ((stateRef.current.scrubTarget % 1) + 1) % 1;
        stateRef.current.onScrubConsumed();
        stateRef.current.onProgress(trackT, trackT * totalLen);
        appliedRef.current.needsPresetMove = true;
      }

      // Advance animated sky, waterfalls, floating spires, cloud drift, boost pads, rails, chevrons & pickups
      skyRig.update(simTime);
      canyonSky?.update(simTime);
      graniteSky?.update(simTime);
      sanctumSky?.update(simTime);
      world?.update(simTime);
      canyonWorld?.update(simTime);
      graniteWorld?.update(simTime);
      sanctumWorld?.update(simTime);
      if (isGranite && !isMobile) {
        const focusSrc = mode === 'drive' ? _kartPos : controls.target;
        graniteTunnelFocus.x = focusSrc.x;
        graniteTunnelFocus.y = focusSrc.y;
        graniteTunnelFocus.z = focusSrc.z;
      }
      track.update(simTime);

      // Keep Granite Pass's tight shadow frustum centered on the car (drive) or view target, snapped to texels
      if (enableGraniteShadows) {
        const focusSrc = mode === 'drive' ? _kartPos : controls.target;
        _shadowFocus.set(
          Math.round(focusSrc.x / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE,
          Math.round(focusSrc.y / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE,
          Math.round(focusSrc.z / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE
        );
        skyRig.keyLight.target.position.copy(_shadowFocus);
        skyRig.keyLight.position.copy(_shadowFocus).addScaledVector(graniteSunDir, 155);
      }

      // Update pickup respawn timers and animations across ALL camera views
      for (let i = 0; i < pickups.length; i++) {
        if (pickups[i].respawnTimer > 0) {
          pickups[i].respawnTimer = Math.max(0, pickups[i].respawnTimer - dt);
        }
      }
      pickupVisuals.update(simTime, pickups);

      // Update player combat & juice timers
      if (playerShieldTimer > 0) playerShieldTimer = Math.max(0, playerShieldTimer - dt);
      if (playerStunTimer > 0) playerStunTimer = Math.max(0, playerStunTimer - dt);
      if (playerBlinkDelay > 0) {
        playerBlinkDelay = Math.max(0, playerBlinkDelay - dt);
      } else if (playerBlinkTimer > 0) {
        playerBlinkTimer = Math.max(0, playerBlinkTimer - dt);
      }
      if (respawnDropTimer > 0) respawnDropTimer = Math.max(0, respawnDropTimer - dt);
      if (hitShakeTimer > 0) hitShakeTimer = Math.max(0, hitShakeTimer - dt);
      if (hitFovKick > 0) hitFovKick = Math.max(0, hitFovKick - dt * 18.0);
      if (Math.abs(hitRollKick) > 0.001) hitRollKick *= Math.exp(-5.2 * dt);
      else hitRollKick = 0;
      if (camPunchDip > 0) camPunchDip = Math.max(0, camPunchDip - dt * 2.1);
      if (flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - dt);
        if (flashTimer === 0) screenFlash = null;
      }
      if (eventToastTimer > 0) {
        eventToastTimer = Math.max(0, eventToastTimer - dt);
        if (eventToastTimer === 0) {
          eventToast = null;
          toastVersion += 1;
        }
      }

      // Trigger countdown cleanly whenever entering Drive mode from another view
      if (mode === 'drive' && prevMode !== 'drive') {
        startCountdown();
      } else if (mode !== 'drive') {
        goFlashTimer = 0;
      }
      prevMode = mode;

      // Compute combined keyboard + touch driving input when in drive mode
      const kThrottle = keys.has('w') || keys.has('arrowup') ? 1 : 0;
      const kBrake = keys.has('s') || keys.has('arrowdown') ? 1 : 0;
      const kLeft = keys.has('a') || keys.has('arrowleft') ? 1 : 0;
      const kRight = keys.has('d') || keys.has('arrowright') ? 1 : 0;
      const kDrift = keys.has(' ') || keys.has('shift');
      const touch = touchInputRef.current;

      const garagePaused = stateRef.current.garageOpen;
      const rawThrottle = garagePaused ? 0 : Math.max(kThrottle, touch.throttle);
      let countdownStep: 3 | 2 | 1 | 0 | null = null;
      if (mode === 'drive' && !garagePaused) {
        if (countdownTimer > 0) {
          const stepNow = Math.min(3, Math.ceil(countdownTimer)) as 3 | 2 | 1;
          countdownStep = stepNow;
          if (stepNow !== lastAnnouncedStep) {
            lastAnnouncedStep = stepNow;
            audio.playCountdownTick(stepNow);
            triggerHaptic(15);
          }
          countdownTimer = Math.max(0, countdownTimer - dt);
          if (countdownTimer === 0) {
            goFlashTimer = 0.72;
            lastAnnouncedStep = 0;
            countdownStep = 0;
            audio.playCountdownTick(0);
            triggerHaptic([30, 20, 55]);
          }
        } else if (goFlashTimer > 0) {
          goFlashTimer = Math.max(0, goFlashTimer - dt);
          countdownStep = goFlashTimer > 0 ? 0 : null;
        }
      }
      const countdownHold = mode === 'drive' && (countdownTimer > 0 || garagePaused);

      const driveInput: DriveInput =
        mode === 'drive' && !countdownHold && !raceFinished
          ? {
              throttle: rawThrottle,
              brake: Math.max(kBrake, touch.brake),
              steer: Math.max(-1, Math.min(1, kRight - kLeft + touch.steer)),
              drift: kDrift || touch.drift,
              brakeOrDrift: touch.brakeOrDrift,
            }
          : { throttle: 0, brake: 0, steer: 0, drift: false, brakeOrDrift: false };

      // Brief micro hitstop freeze on heavy impact for extra crunch
      const frozenByHitstop = hitstopTimer > 0;
      if (frozenByHitstop) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
      }

      const isFallingNow = mode === 'drive' && fallTimer > 0;
      if (mode === 'drive' && !countdownHold && !frozenByHitstop && !raceFinished) {
        // Keep player spin-out synced with hitstop freeze just like AI spinTimer
        if (playerSpinTimer > 0) playerSpinTimer = Math.max(0, playerSpinTimer - dt);
        if (fallTimer > 0) {
          fallTimer += dt;
          // Brief natural wheel-drop beat at the lip before steady gravity plunge
          const gravity = fallTimer < 0.14 ? 22 : 54;
          fallVel.y -= gravity * dt;
          fallPos.addScaledVector(fallVel, dt);
          fallTrailAccum += dt;
          if (fallTrailAccum >= 0.085) {
            fallTrailAccum = 0;
            kartEffects.burstAt(fallPos, fallTimer < 0.35 ? 0xfde68a : 0xe2e8f0, 7, 4);
          }
          if (fallTimer >= FALL_DURATION) {
            fallTimer = 0;
            fallTrailAccum = 0;
            lastPlayerHopY = 0;
            const respawnFrame = sampleTrackAt(driveState.t);
            driveState = {
              ...driveState,
              lateral: 0,
              headingOffset: 0,
              speed: 18,
              steerAngle: 0,
              driftDir: 0,
              driftCharge: 0,
              boostTimer: 0,
              wallHitTimer: 0,
              fellOff: false,
              airHeight: 0,
              airVelY: 0,
              airborne: false,
            };
            respawnDropTimer = RESPAWN_DROP_DURATION;
            respawnTouchdownDone = false;
            playerBlinkDelay = 0.28;
            playerBlinkTimer = 1.45;
            playerShieldTimer = Math.max(playerShieldTimer, 1.45);
            playerSpinTimer = 0;
            playerStunTimer = 0;
            playerBumpLatVel = 0;
            playerBumpHeading = 0;
            playerBumpRoll = 0;
            playerBumpPitch = 0;
            playerBumpSquash = 0;
            // Match spawn burst height (11m) to actual respawn drop start height
            _burstPos.set(
              respawnFrame.position.x + respawnFrame.normal.x * 11.0,
              respawnFrame.position.y + respawnFrame.normal.y * 11.0,
              respawnFrame.position.z + respawnFrame.normal.z * 11.0
            );
            kartEffects.burstAt(_burstPos, 0x38e8ff, 34, 12);
            audio.playRespawn();
            triggerFlash('shield', 0.38);
            pushToast('RESPAWNED', 1.15);
            appliedRef.current.needsPresetMove = true;
          }
        } else {
          const playerHandling = getVehicleHandling(stateRef.current.driverId);
          driveState = stepDrivePhysics(driveState, driveInput, dt, totalLen, playerHandling);
          // Apply brief EMP/hit stun speed cap cleanly without altering core physics tests
          if (playerStunTimer > 0 && driveState.speed > 31) {
            driveState = {
              ...driveState,
              speed: driveState.speed + (28 - driveState.speed) * Math.min(1, dt * 6),
            };
          }
          const curBounds = getLateralBounds(sampleTrackAt(driveState.t).width);
          if (driveState.fellOff || (!driveState.airborne && !isInTrackGap(driveState.t) && Math.abs(driveState.lateral) > curBounds.fallOffLateral)) {
            const ff = sampleTrackAt(driveState.t);
            // Preserve airborne/hit-hop altitude so mid-spin knockoffs never snap down to deck height
            const dropAirY = Math.max(0, driveState.airHeight ?? 0, lastPlayerHopY);
            const fellInGap = isInTrackGap(driveState.t);
            fallTimer = 0.001;
            fallTrailAccum = 0;
            fallRollSign = driveState.lateral >= 0 ? 1 : -1;
            fallPos.set(
              ff.position.x + ff.binormal.x * driveState.lateral + ff.normal.x * (0.04 + dropAirY),
              ff.position.y + ff.binormal.y * driveState.lateral + ff.normal.y * (0.04 + dropAirY),
              ff.position.z + ff.binormal.z * driveState.lateral + ff.normal.z * (0.04 + dropAirY)
            );
            const fwdSpeed = Math.max(14, Math.abs(driveState.speed) * 0.72);
            const outSpeed = fellInGap ? 0 : Math.max(4.5, Math.min(11.5, Math.abs(playerBumpLatVel) * 0.55 + 4.8)) * fallRollSign;
            // Target angles (radians): natural side tip + gentle yaw drift (no washing-machine spinning!)
            const shoveFactor = Math.min(1, Math.abs(playerBumpLatVel) / 14);
            playerFallPitchRate = 0; // pitch is driven directly by ballistic dive trajectory
            playerFallRollRate = (fellInGap ? 0.08 : 0.58 + shoveFactor * 0.34) * fallRollSign;
            playerFallYawRate = (fellInGap ? 0.06 : 0.22 + shoveFactor * 0.2) * fallRollSign;
            const lipLift = fellInGap ? 0.4 : 1.4;
            fallVel.set(
              ff.tangent.x * fwdSpeed + ff.binormal.x * outSpeed + ff.normal.x * lipLift,
              ff.tangent.y * fwdSpeed + ff.binormal.y * outSpeed + ff.normal.y * lipLift + (fellInGap ? -1.2 : 0),
              ff.tangent.z * fwdSpeed + ff.binormal.z * outSpeed + ff.normal.z * lipLift
            );
            fallCamPos.copy(camera.position);
            hitShakeTimer = Math.max(hitShakeTimer, 0.42);
            hitFovKick = 9.5;
            hitRollKick = 0.16 * fallRollSign;
            kartEffects.burstAt(fallPos, 0xfbbf24, 24, 10);
            kartEffects.burstAt(fallPos, 0xfef08a, 12, 7);
            driveState = {
              ...driveState,
              driftDir: 0,
              driftCharge: 0,
              boostTimer: 0,
              fellOff: true,
              airborne: false,
              airHeight: 0,
              airVelY: 0,
            };
            audio.playFall();
            triggerFlash('damage', 0.5);
            triggerHaptic([35, 40, 80]);
            pushToast(isInTrackGap(driveState.t) ? 'FELL SHORT!' : 'OFF TRACK!', 1.45);
          }
        }
      }

      // Step AI rival racers & combat simulation (held cleanly on grid during 3-2-1 countdown)
      const racingActive = mode === 'drive' && !countdownHold && !raceFinished && !frozenByHitstop;
      _activeMines.length = 0;
      for (let i = 0; i < liveProjectiles.length; i++) {
        if (liveProjectiles[i].data.kind === 'mine') {
          _activeMines.push(liveProjectiles[i].data);
        }
      }

      const rivalSnaps = racingActive ? getSnapshots() : undefined;
      for (let i = 0; i < aiEntities.length; i++) {
        const ent = aiEntities[i];
        const prevFallCount = ent.state.fallOutCounter ?? 0;
        const prevDropTimer = ent.state.respawnDropTimer ?? 0;
        if (!frozenByHitstop && ent.spinTimer > 0) {
          ent.spinTimer = Math.max(0, ent.spinTimer - dt);
        }
        stepAiRacer(
          ent.state,
          driveState.lapProgress,
          _activeMines,
          pickups,
          dt,
          totalLen,
          racingActive,
          rivalSnaps,
          getVehicleHandling(ent.state.driverId)
        );

        // Celebrate player-earned open-edge knockoffs ("RING OUT!")
        if ((ent.state.fallOutCounter ?? 0) > prevFallCount && ent.state.lastHitBy === 'player') {
          const rf = sampleTrackAt(ent.state.t);
          _burstPos.set(
            rf.position.x + rf.binormal.x * ent.state.lateral + rf.normal.x * 0.8,
            rf.position.y + rf.binormal.y * ent.state.lateral + rf.normal.y * 0.8,
            rf.position.z + rf.binormal.z * ent.state.lateral + rf.normal.z * 0.8
          );
          kartEffects.burstAt(_burstPos, 0xfbbf24, 28, 14);
          kartEffects.burstAt(_burstPos, 0x38e8ff, 18, 10);
          audio.playHit(false);
          triggerHaptic([24, 18, 42]);
          pushToast(`RING OUT! ${ent.state.name.toUpperCase()}`, 1.9);
        }
        // Subtle landing puff when a respawned bot slams back onto the track
        if (prevDropTimer > 0.3 && (ent.state.respawnDropTimer ?? 0) <= 0.3) {
          const lf = sampleTrackAt(ent.state.t);
          _burstPos.set(
            lf.position.x + lf.binormal.x * ent.state.lateral + lf.normal.x * 0.2,
            lf.position.y + lf.binormal.y * ent.state.lateral + lf.normal.y * 0.2,
            lf.position.z + lf.binormal.z * ent.state.lateral + lf.normal.z * 0.2
          );
          kartEffects.burstAt(_burstPos, 0x38e8ff, 14, 7);
        }

        // Smarter tactical AI power-up selection & faster firing cadence
        const aiActiveOnRoad = (ent.state.fallTimer ?? 0) <= 0 && (ent.state.respawnDropTimer ?? 0) <= 0;
        if (racingActive && aiActiveOnRoad && ent.state.fireCooldown <= 0 && ent.state.inventory.slots.length > 0) {
          const slots = ent.state.inventory.slots;
          const aiAheadOfPlayer = ent.state.lapProgress > driveState.lapProgress;
          const distToPlayer = trackSpaceDistance(
            ent.state.t,
            ent.state.lateral,
            driveState.t,
            driveState.lateral,
            totalLen
          );
          const dsToPlayer = wrappedDeltaT(ent.state.t, driveState.t) * totalLen;
          let pickIdx = 0;
          if (ent.state.hp <= 2 && slots.includes('repair')) {
            pickIdx = slots.indexOf('repair');
          } else if (distToPlayer < 12 && slots.includes('barge')) {
            pickIdx = slots.indexOf('barge');
          } else if (dsToPlayer > 4 && dsToPlayer < 46 && Math.abs(driveState.lateral - ent.state.lateral) < 8 && slots.includes('bolt')) {
            pickIdx = slots.indexOf('bolt');
          } else if (aiAheadOfPlayer && slots.includes('mine')) {
            pickIdx = slots.indexOf('mine');
          } else if (aiAheadOfPlayer && slots.includes('shield')) {
            pickIdx = slots.indexOf('shield');
          } else if (!aiAheadOfPlayer && slots.includes('nitro')) {
            pickIdx = slots.indexOf('nitro');
          } else if (!aiAheadOfPlayer && slots.includes('shunt')) {
            pickIdx = slots.indexOf('shunt');
          }
          ent.state.inventory.selectedIndex = pickIdx;
          const preCharges = getSlotCharges(ent.state.inventory, pickIdx);
          const used = consumeSelectedPowerUp(ent.state.inventory);
          if (used) {
            const remaining = preCharges > 1 ? preCharges - 1 : 0;
            activatePowerUp(ent.state.id, used, ent.state.t, ent.state.lateral, ent.state.speed, remaining);
            ent.state.fireCooldown =
              used === 'bolt' && remaining > 0
                ? 0.48 + Math.random() * 0.28
                : 1.5 + Math.random() * 1.4;
          }
        }
      }

      // Pickup collection checks (player + AIs)
      if (racingActive) {
        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          if (pk.respawnTimer > 0) continue;

          if (fallTimer === 0) {
            const pDistS = Math.abs(wrappedDeltaT(driveState.t, pk.t)) * totalLen;
            if (pDistS <= 5.2 && Math.abs(driveState.lateral - pk.lateral) <= 2.65) {
              const added = addPickupToInventory(playerInventory, pk.type);
              if (added) {
                audio.playPickup(pk.type);
                pushToast(`+${POWER_UPS[pk.type].label.toUpperCase()}`, 1.4);
                pk.respawnTimer = PICKUP_RESPAWN_SECONDS;
              } else {
                pushToast('SLOTS FULL', 1.1);
              }
              continue;
            }
          }

          for (let j = 0; j < aiEntities.length; j++) {
            const ai = aiEntities[j].state;
            if ((ai.fallTimer ?? 0) > 0 || (ai.respawnDropTimer ?? 0) > 0) continue;
            const aDistS = Math.abs(wrappedDeltaT(ai.t, pk.t)) * totalLen;
            if (aDistS <= 5.0 && Math.abs(ai.lateral - pk.lateral) <= 2.6) {
              addPickupToInventory(ai.inventory, pk.type);
              pk.respawnTimer = PICKUP_RESPAWN_SECONDS;
              break;
            }
          }
        }

        // Apply & smoothly damp residual player lateral knockback, heading wobble & bump body reactions
        if (fallTimer === 0) {
          if (Math.abs(playerBumpLatVel) > 0.02) {
            const pBoundsNow = getLateralBounds(sampleTrackAt(driveState.t).width);
            // Allow heavy projectile/slam knockbacks to push the player past the open edge
            const canFallPush = Math.abs(playerBumpLatVel) > 10 || playerSpinTimer > 0;
            const latClamp = canFallPush ? pBoundsNow.fallOffLateral + 0.8 : pBoundsNow.fallOffLateral - 0.15;
            const nextLat = Math.max(-latClamp, Math.min(latClamp, driveState.lateral + playerBumpLatVel * dt));
            driveState = { ...driveState, lateral: nextLat };
            playerBumpLatVel *= Math.exp(-6.2 * dt);
            if (Math.abs(playerBumpLatVel) < 0.05) playerBumpLatVel = 0;
          } else {
            playerBumpLatVel = 0;
          }
          if (Math.abs(playerBumpHeading) > 0.001) {
            playerBumpHeading *= Math.exp(-7.2 * dt);
          } else {
            playerBumpHeading = 0;
          }
          if (Math.abs(playerBumpRoll) > 0.001) playerBumpRoll *= Math.exp(-8.5 * dt);
          else playerBumpRoll = 0;
          if (Math.abs(playerBumpPitch) > 0.001) playerBumpPitch *= Math.exp(-8.5 * dt);
          else playerBumpPitch = 0;
          if (Math.abs(playerBumpSquash) > 0.001) playerBumpSquash *= Math.exp(-10.5 * dt);
          else playerBumpSquash = 0;
        }

        // Blur-style rectangular car-to-car collision & momentum impulse transfer (player vs AIs, AI vs AI)
        if (bumpCooldown > 0) bumpCooldown = Math.max(0, bumpCooldown - dt);
        const pExt = getVehicleHalfExtents(stateRef.current.driverId);
        const CAR_CLEARANCE_Y = 2.25;
        const pMass = getVehicleMass(stateRef.current.driverId);
        const pY = driveState.airHeight ?? 0;
        const pLatVelEst =
          playerBumpLatVel +
          Math.sin(driveState.headingOffset) * driveState.speed * 0.65 +
          driveInput.steer * (Math.abs(driveState.speed) > 12 ? 3.5 : 0);

        for (let i = 0; i < aiEntities.length; i++) {
          const ai = aiEntities[i].state;
          if ((ai.fallTimer ?? 0) > 0 || (ai.respawnDropTimer ?? 0) > 0) continue;
          const aiMass = getVehicleMass(ai.driverId);
          const aiExt = getVehicleHalfExtents(ai.driverId);
          const ds = wrappedDeltaT(driveState.t, ai.t) * totalLen; // >0 means AI is ahead of player
          const dl = ai.lateral - driveState.lateral; // >0 means AI is right of player
          const dy = Math.abs((ai.airHeight ?? 0) - pY);

          const overlapS = pExt.halfL + aiExt.halfL - Math.abs(ds);
          const overlapL = pExt.halfW + aiExt.halfW - Math.abs(dl);
          if (fallTimer === 0 && overlapS > 0 && overlapL > 0 && dy < CAR_CLEARANCE_Y) {
            const invSum = 1 / (pMass + aiMass);
            const pShare = aiMass * invSum; // lighter player moves more when hitting heavy rival
            const aiShare = pMass * invSum;
            const pBounds = getLateralBounds(sampleTrackAt(driveState.t).width);
            const aiBounds = getLateralBounds(sampleTrackAt(ai.t).width);
            const aiMaxLat = aiBounds.maxLateral;
            const pBoost = driveState.boostTimer > 0;
            const aiBoost = ai.boostTimer > 0;
            let impactMag = 0;
            let rollSign = 0;

            if (overlapS < overlapL) {
              // Longitudinal bumper-to-bumper collision (rear-ending / brake-checking)
              const dirS = ds >= 0 ? 1 : -1; // +1 = AI is ahead
              const sep = overlapS + 0.04;
              const pDT = (-dirS * sep * pShare) / totalLen;
              const aiDT = (dirS * sep * aiShare) / totalLen;
              driveState = {
                ...driveState,
                t: ((driveState.t + pDT) % 1 + 1) % 1,
                wallHitTimer: Math.max(driveState.wallHitTimer, 0.14),
              };
              ai.t = ((ai.t + aiDT) % 1 + 1) % 1;
              ai.wallHitTimer = Math.max(ai.wallHitTimer, 0.18);

              // Relative closing speed along track tangent (>0 means cars are crashing together)
              const closingS = dirS > 0 ? driveState.speed - ai.speed : ai.speed - driveState.speed;
              const boostBonus = (dirS > 0 && pBoost ? 9.0 : 0) + (dirS < 0 && aiBoost ? 9.0 : 0);
              const impulseS = Math.max(0, closingS * 0.72 + boostBonus);
              impactMag = Math.min(28, impulseS + 3.5);

              const bumpStrength = Math.min(1, impactMag / 22);
              if (impulseS > 0.2) {
                const nextPSpeed = driveState.speed - dirS * impulseS * pShare * 0.78;
                driveState = {
                  ...driveState,
                  speed: Math.max(-10, Math.min(92, nextPSpeed)),
                };
                ai.speed = Math.max(6, Math.min(90, ai.speed + dirS * impulseS * aiShare * 1.12));
                // Rear-end chassis pitch (rear car dives +, front car squats -) & impact squash
                playerBumpPitch = Math.max(-0.2, Math.min(0.2, playerBumpPitch + dirS * 0.14 * bumpStrength * pShare * 2));
                aiEntities[i].bumpPitch = Math.max(-0.2, Math.min(0.2, aiEntities[i].bumpPitch - dirS * 0.14 * bumpStrength * aiShare * 2));
                playerBumpSquash = Math.min(playerBumpSquash, -0.18 * bumpStrength);
                aiEntities[i].bumpSquash = Math.min(aiEntities[i].bumpSquash, -0.18 * bumpStrength);
              } else {
                // Gentle bumper push keeps momentum snappy without sticking
                driveState = { ...driveState, speed: driveState.speed * 0.99 };
              }

              // Slight off-center rear tap kicks the front car sideways like a PIT maneuver
              if (Math.abs(dl) > 0.35 && impulseS > 4.0) {
                const pitSign = dl >= 0 ? 1 : -1;
                const pitKick = Math.min(9.5, impulseS * 0.38);
                if (dirS > 0) {
                  ai.bumpLatVel = (ai.bumpLatVel ?? 0) + pitSign * pitKick * aiShare;
                  ai.headingKick = (ai.headingKick ?? 0) - pitSign * Math.min(0.24, impulseS * 0.011);
                  ai.bumpRecoveryTimer = Math.max(ai.bumpRecoveryTimer ?? 0, 0.36);
                  ai.lastHitBy = 'player';
                  ai.lastHitTimer = 2.6;
                  aiEntities[i].bumpRoll = Math.max(-0.28, Math.min(0.28, aiEntities[i].bumpRoll - pitSign * 0.16 * bumpStrength));
                } else {
                  playerBumpLatVel -= pitSign * pitKick * pShare;
                  playerBumpHeading += pitSign * Math.min(0.16, impulseS * 0.008);
                  playerBumpRoll = Math.max(-0.28, Math.min(0.28, playerBumpRoll + pitSign * 0.16 * bumpStrength));
                  rollSign = -pitSign;
                }
              }
            } else {
              // Side-to-side door slam / paint trading
              const dirL = dl >= 0 ? 1 : -1; // +1 = AI is to player's right
              const sep = overlapL + 0.03;
              const nextPLat = Math.max(
                -pBounds.fallOffLateral + 0.2,
                Math.min(pBounds.fallOffLateral - 0.2, driveState.lateral - dirL * sep * pShare)
              );

              const aiLatVelEst = ai.bumpLatVel ?? 0;
              const closingL = Math.max(0, dirL > 0 ? pLatVelEst - aiLatVelEst : aiLatVelEst - pLatVelEst);
              const boostShove = (pBoost ? 5.5 : 0) + (aiBoost ? 4.5 : 0);
              const latImpulse = Math.max(4.8, Math.min(20.5, closingL * 0.98 + 4.4 + boostShove));
              impactMag = Math.min(28, latImpulse * 1.15);
              rollSign = -dirL;

              // Hard side slams let you actually shove rivals past the shoulder toward the open drop-off!
              const aiLimit = impactMag > 11.0 ? aiBounds.fallOffLateral + 0.6 : aiMaxLat;
              ai.lateral = Math.max(-aiLimit, Math.min(aiLimit, ai.lateral + dirL * sep * aiShare));

              // Transfer real lateral knockback velocity + brief steering stagger, yaw wobble & body lean/squash
              const slamStrength = Math.min(1, latImpulse / 16);
              playerBumpLatVel -= dirL * latImpulse * pShare * 0.85;
              ai.bumpLatVel = (ai.bumpLatVel ?? 0) + dirL * latImpulse * aiShare * 1.48;
              ai.bumpRecoveryTimer = Math.max(ai.bumpRecoveryTimer ?? 0, 0.3 + Math.min(0.36, latImpulse * 0.022));
              ai.headingKick = (ai.headingKick ?? 0) + dirL * Math.min(0.24, latImpulse * 0.013);
              playerBumpHeading -= dirL * Math.min(0.14, latImpulse * 0.008);
              playerBumpRoll = Math.max(-0.28, Math.min(0.28, playerBumpRoll + dirL * 0.22 * slamStrength * Math.min(1.4, pShare * 2)));
              aiEntities[i].bumpRoll = Math.max(-0.28, Math.min(0.28, aiEntities[i].bumpRoll - dirL * 0.22 * slamStrength * Math.min(1.4, aiShare * 2)));
              playerBumpSquash = Math.min(playerBumpSquash, -0.22 * slamStrength);
              aiEntities[i].bumpSquash = Math.min(aiEntities[i].bumpSquash, -0.22 * slamStrength);
              ai.lastHitBy = 'player';
              ai.lastHitTimer = 2.6;

              // Subtle friction speed scrub proportional to hit hardness (never kills arcade flow)
              const scrub = Math.max(0.955, 1 - latImpulse * 0.0018);
              driveState = {
                ...driveState,
                lateral: nextPLat,
                speed: driveState.speed * scrub,
                wallHitTimer: Math.max(driveState.wallHitTimer, 0.14),
              };
              ai.speed *= scrub;
              ai.wallHitTimer = Math.max(ai.wallHitTimer, 0.2);
            }

            // Directional spark burst at the exact contact edge between the two cars + juicy camera kick
            if (bumpCooldown <= 0 && (Math.abs(driveState.speed) > 8 || impactMag > 6)) {
              bumpCooldown = impactMag > 14 ? 0.14 : 0.22;
              const contactT = ((driveState.t + (ds * 0.5) / totalLen) % 1 + 1) % 1;
              const contactLat = (driveState.lateral + ai.lateral) * 0.5;
              const bf = sampleTrackAt(contactT);
              _desiredTarget.set(
                bf.position.x + bf.binormal.x * contactLat + bf.normal.x * (0.78 + pY),
                bf.position.y + bf.binormal.y * contactLat + bf.normal.y * (0.78 + pY),
                bf.position.z + bf.binormal.z * contactLat + bf.normal.z * (0.78 + pY)
              );
              const sparkCount = impactMag > 15 ? 18 : impactMag > 9 ? 12 : 7;
              kartEffects.burstAt(_desiredTarget, impactMag > 15 ? 0xf97316 : 0xfbbf24, sparkCount, 6 + impactMag * 0.2);
              hitShakeTimer = Math.max(hitShakeTimer, Math.min(0.36, 0.09 + impactMag * 0.011));
              if (rollSign !== 0) {
                hitRollKick += rollSign * Math.min(0.11, impactMag * 0.0042);
              }
              if (impactMag > 14) {
                hitFovKick = Math.max(hitFovKick, 3.8);
                camPunchDip = Math.max(camPunchDip, 0.26);
                triggerHaptic([18, 12, 24]);
              } else {
                triggerHaptic(12);
              }
              audio.playWallScrape();
            }
          }

          // AI vs AI rectangular collisions so rivals visibly elbow & trade paint in the pack
          for (let j = i + 1; j < aiEntities.length; j++) {
            const b = aiEntities[j].state;
            if ((b.fallTimer ?? 0) > 0 || (b.respawnDropTimer ?? 0) > 0) continue;
            const dy2 = Math.abs((b.airHeight ?? 0) - (ai.airHeight ?? 0));
            if (dy2 >= CAR_CLEARANCE_Y) continue;
            const bExt = getVehicleHalfExtents(b.driverId);
            const ds2 = wrappedDeltaT(ai.t, b.t) * totalLen;
            const dl2 = b.lateral - ai.lateral;
            const ovS2 = aiExt.halfL + bExt.halfL - Math.abs(ds2);
            const ovL2 = aiExt.halfW + bExt.halfW - Math.abs(dl2);
            if (ovS2 > 0 && ovL2 > 0) {
              const bMass = getVehicleMass(b.driverId);
              const invSum2 = 1 / (aiMass + bMass);
              const aShare2 = bMass * invSum2;
              const bShare2 = aiMass * invSum2;
              if (ovS2 < ovL2) {
                const dirS2 = ds2 >= 0 ? 1 : -1;
                ai.t = ((ai.t - (dirS2 * (ovS2 + 0.03) * aShare2) / totalLen) % 1 + 1) % 1;
                b.t = ((b.t + (dirS2 * (ovS2 + 0.03) * bShare2) / totalLen) % 1 + 1) % 1;
                const closeS2 = dirS2 > 0 ? ai.speed - b.speed : b.speed - ai.speed;
                if (closeS2 > 0.2) {
                  ai.speed = Math.max(8, ai.speed - dirS2 * closeS2 * 0.65 * aShare2);
                  b.speed = Math.min(90, b.speed + dirS2 * closeS2 * 0.9 * bShare2);
                  aiEntities[i].bumpPitch = Math.max(-0.18, Math.min(0.18, aiEntities[i].bumpPitch + dirS2 * 0.09));
                  aiEntities[j].bumpPitch = Math.max(-0.18, Math.min(0.18, aiEntities[j].bumpPitch - dirS2 * 0.09));
                  aiEntities[i].bumpSquash = Math.min(aiEntities[i].bumpSquash, -0.14);
                  aiEntities[j].bumpSquash = Math.min(aiEntities[j].bumpSquash, -0.14);
                }
              } else {
                const dirL2 = dl2 >= 0 ? 1 : -1;
                const aMax = Math.max(2.5, sampleTrackAt(ai.t).width * 0.5 - 1.9);
                const bMax = Math.max(2.5, sampleTrackAt(b.t).width * 0.5 - 1.9);
                ai.lateral = Math.max(-aMax, Math.min(aMax, ai.lateral - dirL2 * (ovL2 + 0.02) * aShare2));
                b.lateral = Math.max(-bMax, Math.min(bMax, b.lateral + dirL2 * (ovL2 + 0.02) * bShare2));
                ai.bumpLatVel = (ai.bumpLatVel ?? 0) - dirL2 * 6.2 * aShare2;
                b.bumpLatVel = (b.bumpLatVel ?? 0) + dirL2 * 6.2 * bShare2;
                ai.bumpRecoveryTimer = Math.max(ai.bumpRecoveryTimer ?? 0, 0.24);
                b.bumpRecoveryTimer = Math.max(b.bumpRecoveryTimer ?? 0, 0.24);
                ai.headingKick = (ai.headingKick ?? 0) - dirL2 * 0.1;
                b.headingKick = (b.headingKick ?? 0) + dirL2 * 0.1;
                aiEntities[i].bumpRoll = Math.max(-0.24, Math.min(0.24, aiEntities[i].bumpRoll + dirL2 * 0.14));
                aiEntities[j].bumpRoll = Math.max(-0.24, Math.min(0.24, aiEntities[j].bumpRoll - dirL2 * 0.14));
                aiEntities[i].bumpSquash = Math.min(aiEntities[i].bumpSquash, -0.16);
                aiEntities[j].bumpSquash = Math.min(aiEntities[j].bumpSquash, -0.16);
                ai.lastHitBy = b.id;
                ai.lastHitTimer = 1.6;
                b.lastHitBy = ai.id;
                b.lastHitTimer = 1.6;
              }
            }
          }
        }

        // Step active projectiles & hazards
        for (let i = liveProjectiles.length - 1; i >= 0; i--) {
          const lp = liveProjectiles[i];
          const p = lp.data;
          p.life -= dt;

          if (p.kind === 'shunt' && p.targetId) {
            let tgtT: number | null = null;
            let tgtLat = 0;
            if (p.targetId === 'player') {
              tgtT = driveState.t;
              tgtLat = driveState.lateral;
            } else {
              const targetEnt = aiEntities.find((e) => e.state.id === p.targetId);
              if (targetEnt) {
                tgtT = targetEnt.state.t;
                tgtLat = targetEnt.state.lateral;
              }
            }
            if (tgtT !== null) {
              const latDiff = tgtLat - p.lateral;
              p.latSpeed = Math.max(-22, Math.min(22, latDiff * 6.0));
            }
          }

          p.t = ((p.t + (p.speed * dt) / totalLen) % 1 + 1) % 1;
          const projMaxLat = Math.max(2.5, sampleTrackAt(p.t).width * 0.5 - 1.6);
          p.lateral = Math.max(-projMaxLat, Math.min(projMaxLat, p.lateral + p.latSpeed * dt));

          // Check armed collisions (mines arm after 0.65s so owner never self-hits)
          let hit = false;
          const armed = p.kind !== 'mine' || p.maxLife - p.life > 0.65;
          if (armed) {
            const projSurfaceY = getTrackSurfaceOffsetAt(p.t, p.lateral);
            const projAirY = projSurfaceY + (p.kind === 'mine' || p.kind === 'shock' ? 0.08 : 1.15);
            const verticalHitRange = p.kind === 'mine' || p.kind === 'shock' ? 2.6 : 3.4;
            if (p.ownerId !== 'player' && fallTimer === 0 && respawnDropTimer <= 0) {
              const dPlayer = trackSpaceDistance(p.t, p.lateral, driveState.t, driveState.lateral, totalLen);
              const playerVertDiff = Math.abs((driveState.airHeight ?? 0) - projAirY);
              if (dPlayer <= p.radiusMeters && playerVertDiff <= verticalHitRange) {
                const label =
                  p.kind === 'shunt'
                    ? 'SHUNT HIT'
                    : p.kind === 'bolt'
                      ? 'BOLT HIT'
                      : p.kind === 'mine'
                        ? 'MINE HIT'
                        : 'SHOCK HIT';
                const knockDir = driveState.lateral >= p.lateral ? 1 : -1;
                applyHitToPlayer(label, p.kind === 'bolt' ? 1 : 2, knockDir * 3.1);
                hit = true;
              } else if (
                !lp.nearMissed &&
                driveState.speed > 25 &&
                (p.kind === 'shunt' || p.kind === 'bolt' || p.kind === 'mine') &&
                dPlayer > p.radiusMeters &&
                dPlayer <= 6.5 &&
                playerVertDiff <= verticalHitRange + 1.2
              ) {
                lp.nearMissed = true;
                driveState = {
                  ...driveState,
                  boostTimer: Math.max(driveState.boostTimer, 0.25),
                };
                kartEffects.burstAt(_kartPos, 0xfef08a, 10, 6);
                audio.playNearMiss();
                triggerHaptic(12);
                pushToast('NEAR MISS!', 1.0);
              }
            }
            if (!hit) {
              for (let j = 0; j < aiEntities.length; j++) {
                const ent = aiEntities[j];
                if (
                  ent.state.id === p.ownerId ||
                  (ent.state.fallTimer ?? 0) > 0 ||
                  (ent.state.respawnDropTimer ?? 0) > 0
                ) {
                  continue;
                }
                const dAi = trackSpaceDistance(p.t, p.lateral, ent.state.t, ent.state.lateral, totalLen);
                const aiVertDiff = Math.abs((ent.state.airHeight ?? 0) - projAirY);
                if (dAi <= p.radiusMeters && aiVertDiff <= verticalHitRange) {
                  const outcome = applyHitToAi(ent, p.kind === 'bolt' ? 1 : 2, 0, p.ownerId);
                  if (p.ownerId === 'player') {
                    audio.playHit(outcome === 'shield');
                    pushToast(
                      outcome === 'shield'
                        ? `${ent.state.name.toUpperCase()} SHIELDED`
                        : outcome === 'reboot'
                          ? `${ent.state.name.toUpperCase()} WRECKED!`
                          : `HIT ${ent.state.name.toUpperCase()}`,
                      1.4
                    );
                  }
                  hit = true;
                  break;
                }
              }
            }
          }

          if (hit || p.life <= 0) {
            combatGroup.remove(lp.mesh);
            disposeObject3D(lp.mesh);
            liveProjectiles.splice(i, 1);
            continue;
          }

          // Place projectile mesh on spline surface (accounting for split & ramp height)
          const pf = sampleTrackAt(p.t);
          const pLift =
            getTrackSurfaceOffsetAt(p.t, p.lateral) + (p.kind === 'mine' || p.kind === 'shock' ? 0.08 : 1.15);
          lp.mesh.position.set(
            pf.position.x + pf.binormal.x * p.lateral + pf.normal.x * pLift,
            pf.position.y + pf.binormal.y * p.lateral + pf.normal.y * pLift,
            pf.position.z + pf.binormal.z * p.lateral + pf.normal.z * pLift
          );
          _kartUp.set(pf.normal.x, pf.normal.y, pf.normal.z).normalize();
          _kartFwd.set(pf.tangent.x, pf.tangent.y, pf.tangent.z).normalize();
          _kartLeft.crossVectors(_kartUp, _kartFwd).normalize();
          _basisMat.makeBasis(_kartLeft, _kartUp, _kartFwd);
          lp.mesh.quaternion.setFromRotationMatrix(_basisMat);
          if (p.kind === 'shunt') {
            const ring = lp.mesh.getObjectByName('shuntRing');
            if (ring) ring.rotation.z = simTime * 7.5 + p.id;
            const flame = lp.mesh.getObjectByName('shuntFlame');
            if (flame) {
              const flicker = 0.85 + Math.sin(simTime * 42 + p.id * 3) * 0.22;
              flame.scale.set(0.95 + (flicker - 0.85) * 0.3, 0.95 + (flicker - 0.85) * 0.3, flicker);
            }
          } else if (p.kind === 'bolt') {
            const arcs = lp.mesh.getObjectByName('boltArcs');
            if (arcs) {
              arcs.rotation.z = simTime * 16.0 + p.id * 1.3;
              if (arcs.children[0]) arcs.children[0].rotation.y = simTime * 9.0;
              if (arcs.children[1]) arcs.children[1].rotation.x = -simTime * 11.0;
            }
            const wake = lp.mesh.getObjectByName('boltWake');
            if (wake) {
              const wf = 0.88 + Math.sin(simTime * 48 + p.id) * 0.18;
              wake.scale.set(wf, wf, 1.0 + Math.sin(simTime * 36) * 0.16);
            }
          } else if (p.kind === 'mine') {
            const hull = lp.mesh.getObjectByName('mineHull');
            if (hull) {
              hull.rotation.y = simTime * (armed ? 1.15 : 2.2) + p.id;
            }
            const beacon = lp.mesh.getObjectByName('mineBeacon');
            const innerRing = lp.mesh.getObjectByName('mineRing');
            const outerRing = lp.mesh.getObjectByName('mineOuterRing');
            const blinkSpeed = armed ? 12.5 : 5.0;
            const pulse = 1 + Math.sin(simTime * blinkSpeed + p.id) * (armed ? 0.22 : 0.1);
            beacon?.scale.setScalar(pulse);
            innerRing?.scale.setScalar(0.96 + Math.sin(simTime * 6.5 + p.id) * 0.08);
            if (outerRing) {
              const wave = (simTime * 1.4 + p.id * 0.3) % 1;
              const s = 0.82 + wave * 0.34;
              outerRing.scale.set(s, s, s);
            }
          } else if (p.kind === 'shock') {
            const orb = lp.mesh.getObjectByName('shockOrb');
            if (orb) {
              orb.rotation.y = simTime * 4.2 + p.id;
              orb.rotation.x = Math.sin(simTime * 2.8) * 0.25;
              orb.position.y = 2.65 + Math.sin(simTime * 5.2 + p.id) * 0.14;
            }
            const pulseRing = lp.mesh.getObjectByName('shockPulseRing');
            if (pulseRing) {
              const sweep = (simTime * 1.65 + p.id * 0.37) % 1;
              pulseRing.position.y = 0.28 + sweep * 2.15;
              const rs = 0.65 + sweep * 2.35;
              pulseRing.scale.set(rs, 1, rs);
            }
          }
        }

        // Step expanding Barge shockwaves
        for (let i = liveWaves.length - 1; i >= 0; i--) {
          const lw = liveWaves[i];
          const w = lw.data;
          const prevFrac = 1 - w.life / w.maxLife;
          w.life -= dt;
          const frac = Math.min(1, 1 - w.life / w.maxLife);
          const curRadius = Math.max(1.2, frac * w.radiusMeters);
          const prevRadius = Math.max(0.5, prevFrac * w.radiusMeters);

          // Push & damage rivals caught by wave front (at most once per target)
          const waveSurfaceY = getTrackSurfaceOffsetAt(w.t, w.lateral);
          if (w.ownerId !== 'player' && !lw.hitIds.has('player') && fallTimer === 0 && respawnDropTimer <= 0) {
            const dP = trackSpaceDistance(w.t, w.lateral, driveState.t, driveState.lateral, totalLen);
            if (dP >= prevRadius - 1.8 && dP <= curRadius + 1.8 && Math.abs((driveState.airHeight ?? 0) - waveSurfaceY) <= 3.6) {
              lw.hitIds.add('player');
              const knockSign = driveState.lateral >= w.lateral ? 1 : -1;
              applyHitToPlayer('BARGE HIT', 1, knockSign * 3.8);
            }
          }
          for (let j = 0; j < aiEntities.length; j++) {
            const ent = aiEntities[j];
            if (
              ent.state.id === w.ownerId ||
              (ent.state.fallTimer ?? 0) > 0 ||
              (ent.state.respawnDropTimer ?? 0) > 0 ||
              lw.hitIds.has(ent.state.id)
            ) {
              continue;
            }
            const dA = trackSpaceDistance(w.t, w.lateral, ent.state.t, ent.state.lateral, totalLen);
            if (dA >= prevRadius - 1.8 && dA <= curRadius + 1.8 && Math.abs((ent.state.airHeight ?? 0) - waveSurfaceY) <= 3.6) {
              lw.hitIds.add(ent.state.id);
              const pushSign = ent.state.lateral >= w.lateral ? 1 : -1;
              const outcome = applyHitToAi(ent, 1, pushSign * 4.2, w.ownerId);
              if (w.ownerId === 'player') {
                audio.playHit(outcome === 'shield');
                pushToast(
                  outcome === 'shield'
                    ? `${ent.state.name.toUpperCase()} SHIELDED`
                    : `BARGED ${ent.state.name.toUpperCase()}`,
                  1.4
                );
              }
            }
          }

          // Clear enemy projectiles intercepted by the Barge wave
          for (let j = liveProjectiles.length - 1; j >= 0; j--) {
            const lp = liveProjectiles[j];
            if (lp.data.ownerId === w.ownerId) continue;
            const dPr = trackSpaceDistance(w.t, w.lateral, lp.data.t, lp.data.lateral, totalLen);
            if (dPr <= curRadius + 1.5) {
              combatGroup.remove(lp.mesh);
              disposeObject3D(lp.mesh);
              liveProjectiles.splice(j, 1);
            }
          }

          if (w.life <= 0) {
            combatGroup.remove(lw.mesh);
            disposeObject3D(lw.mesh);
            liveWaves.splice(i, 1);
            continue;
          }

          const wf = sampleTrackAt(w.t);
          const wLift = getTrackSurfaceOffsetAt(w.t, w.lateral) + 1.15;
          lw.mesh.position.set(
            wf.position.x + wf.binormal.x * w.lateral + wf.normal.x * wLift,
            wf.position.y + wf.binormal.y * w.lateral + wf.normal.y * wLift,
            wf.position.z + wf.binormal.z * w.lateral + wf.normal.z * wLift
          );
          _kartUp.set(wf.normal.x, wf.normal.y, wf.normal.z).normalize();
          _kartFwd.set(wf.tangent.x, wf.tangent.y, wf.tangent.z).normalize();
          _kartLeft.crossVectors(_kartUp, _kartFwd).normalize();
          _basisMat.makeBasis(_kartLeft, _kartUp, _kartFwd);
          lw.mesh.quaternion.setFromRotationMatrix(_basisMat);
          lw.mesh.scale.set(curRadius, Math.max(0.45, 1.0 - frac * 0.52) * curRadius * 0.14 + 0.85, curRadius);
          const fade = Math.max(0, 1 - frac);
          lw.mesh.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
              if (mat && typeof mat.opacity === 'number') {
                mat.opacity = child === lw.mesh.children[lw.mesh.children.length - 1]
                  ? fade * 0.26
                  : fade * 0.92;
              }
            }
          });
        }

        // Step short-lived Nitro, Repair & Bolt muzzle activation bursts
        for (let i = liveItemEffects.length - 1; i >= 0; i--) {
          const fx = liveItemEffects[i];
          fx.life -= dt;
          if (fx.life <= 0) {
            combatGroup.remove(fx.mesh);
            disposeObject3D(fx.mesh);
            liveItemEffects.splice(i, 1);
            continue;
          }
          const frac = Math.min(1, 1 - fx.life / fx.maxLife);
          const fade = Math.max(0, 1 - frac);

          if (fx.ownerId === 'player') {
            fx.mesh.position.copy(kartRig.group.position);
            fx.mesh.quaternion.copy(kartRig.group.quaternion);
          } else {
            const ownerEnt = aiEntities.find((e) => e.state.id === fx.ownerId);
            if (ownerEnt) {
              fx.mesh.position.copy(ownerEnt.rig.group.position);
              fx.mesh.quaternion.copy(ownerEnt.rig.group.quaternion);
            }
          }

          if (fx.kind === 'nitro') {
            const r1 = fx.mesh.getObjectByName('fxRing1') as THREE.Mesh | undefined;
            const r2 = fx.mesh.getObjectByName('fxRing2') as THREE.Mesh | undefined;
            const cone = fx.mesh.getObjectByName('fxCone') as THREE.Mesh | undefined;
            if (r1) {
              const s = 0.8 + frac * 3.1;
              r1.scale.set(s, s, 1);
              r1.position.z = -1.6 - frac * 3.4;
              (r1.material as THREE.MeshBasicMaterial).opacity = fade * 0.9;
            }
            if (r2) {
              const s2 = 0.5 + frac * 2.2;
              r2.scale.set(s2, s2, 1);
              r2.position.z = -1.9 - frac * 1.8;
              (r2.material as THREE.MeshBasicMaterial).opacity = fade * 0.85;
            }
            if (cone) {
              const cs = 0.75 + frac * 1.6;
              cone.scale.set(cs, cs, 0.9 + frac * 1.3);
              cone.position.z = -2.3 - frac * 1.2;
            }
          } else if (fx.kind === 'repair') {
            const ring = fx.mesh.getObjectByName('fxHealRing') as THREE.Mesh | undefined;
            const crosses = fx.mesh.getObjectByName('fxHealCrosses');
            if (ring) {
              const rs = 1.1 + frac * 2.1;
              ring.scale.set(rs, rs, 1);
              ring.position.y = 0.25 + frac * 2.6;
              (ring.material as THREE.MeshBasicMaterial).opacity = fade * 0.92;
            }
            if (crosses) {
              crosses.rotation.y = simTime * 4.8;
              crosses.position.y = frac * 1.65;
              const sc = Math.max(0.01, Math.sin(frac * Math.PI) * 1.15);
              for (const child of crosses.children) {
                child.scale.setScalar(sc);
                child.rotation.y = -crosses.rotation.y;
              }
            }
          } else {
            const mr = fx.mesh.getObjectByName('fxMuzzleRing') as THREE.Mesh | undefined;
            const mc = fx.mesh.getObjectByName('fxMuzzleCore') as THREE.Mesh | undefined;
            if (mr) {
              const s = 0.45 + frac * 1.85;
              mr.scale.set(s, s, 1);
              mr.position.z = 2.25 + frac * 1.1;
              (mr.material as THREE.MeshBasicMaterial).opacity = fade * 0.95;
            }
            if (mc) {
              const s2 = 0.35 + frac * 0.95;
              mc.scale.set(s2, s2, 1);
              mc.position.z = 2.35 + frac * 0.65;
              (mc.material as THREE.MeshBasicMaterial).opacity = fade * 0.95;
            }
          }
        }
      }

      // Helper: smooth C1-continuous launch arc + secondary bounce + squash/stretch + eased spin-out
      // Squash convention matches both rigs: positive = vertical stretch, negative = flat squash
      const computeHitPose = (progress: number, isReboot: boolean, dir: number) => {
        const clamped = Math.max(0, Math.min(1, progress));
        const easedSpin = 1 - Math.pow(1 - clamped, 3); // Fast violent whip into smooth settle
        const yaw = easedSpin * Math.PI * (isReboot ? 6 : 4) * dir; // 720° normal, 1080° wreck!
        let hopY = 0;
        let squash = 0;
        let pitch = 0;
        let roll = 0;
        if (clamped < 0.72) {
          const arc = clamped / 0.72;
          const arcSin = Math.sin(arc * Math.PI);
          hopY = arcSin * (isReboot ? 6.8 : 4.6);
          pitch = arcSin * (isReboot ? -0.62 : -0.42);
          roll = isReboot
            ? easedSpin * Math.PI * 2 * dir
            : Math.sin(arc * Math.PI * 2.0) * 0.42 * dir;
          // Smooth launch stretch -> slight apex settle -> touchdown compression (-0.42 at arc=1)
          const impactT = Math.max(0, (arc - 0.72) / 0.28);
          const impactEase = impactT * impactT * (3 - 2 * impactT);
          const airStretch = Math.sin(Math.min(1, arc / 0.78) * Math.PI) * 0.34;
          squash = airStretch - impactEase * 0.42;
        } else {
          const b = (clamped - 0.72) / 0.28;
          const bSin = Math.sin(b * Math.PI);
          hopY = bSin * (isReboot ? 1.55 : 0.92);
          pitch = bSin * -0.18;
          roll = bSin * 0.2 * dir;
          // Smoothly rebounds from -0.42 compression -> +0.16 stretch -> 0.0 settle
          squash = -0.42 * Math.pow(1 - b, 2.2) + Math.sin(b * Math.PI) * 0.16 * b;
        }
        return { yaw, hopY, squash, pitch, roll, hitIntensity: 1 - Math.pow(clamped, 2.2) };
      };

      // Position & animate all AI rival karts + their Fresnel shield domes
      for (let i = 0; i < aiEntities.length; i++) {
        const ent = aiEntities[i];
        const ai = ent.state;
        const af = sampleTrackAt(ai.t);
        const aiSlip = ai.driftSlip ?? 0;
        const aiSpinProgress = ent.spinTimer > 0 ? 1 - ent.spinTimer / Math.max(0.01, ent.spinDuration) : -1;
        const aiHit = aiSpinProgress >= 0 ? computeHitPose(aiSpinProgress, ent.rebootSpin, ent.spinDir) : null;
        const aiYaw = ai.headingOffset + aiSlip;
        const cA = Math.cos(aiYaw);
        const sA = Math.sin(aiYaw);
        const aiAirY = ai.airHeight ?? 0;
        let aiHopY = aiAirY + (aiHit ? aiHit.hopY : 0);
        let aiSquash = (aiHit ? aiHit.squash : 0) + ent.bumpSquash;
        const aiDropTimer = ai.respawnDropTimer ?? 0;
        if (aiDropTimer > 0) {
          const dropFrac = 1 - aiDropTimer / AI_RESPAWN_DROP_DURATION;
          if (dropFrac < 0.56) {
            const d = dropFrac / 0.56;
            aiHopY = (1 - d * d) * 10.5;
            aiSquash = 0.28 * d + 0.08;
          } else {
            const b = (dropFrac - 0.56) / 0.44;
            aiHopY = Math.sin(b * Math.PI) * 1.25;
            aiSquash = -0.44 * Math.pow(1 - b, 2.2) + Math.sin(b * Math.PI) * 0.14 * b;
          }
        }

        // Decay AI bump body reactions cleanly
        if (!frozenByHitstop) {
          if (Math.abs(ent.bumpRoll) > 0.001) ent.bumpRoll *= Math.exp(-8.5 * dt);
          else ent.bumpRoll = 0;
          if (Math.abs(ent.bumpPitch) > 0.001) ent.bumpPitch *= Math.exp(-8.5 * dt);
          else ent.bumpPitch = 0;
          if (Math.abs(ent.bumpSquash) > 0.001) ent.bumpSquash *= Math.exp(-10.5 * dt);
          else ent.bumpSquash = 0;
        }

        _kartFwd
          .set(
            af.tangent.x * cA + af.binormal.x * sA,
            af.tangent.y * cA + af.binormal.y * sA,
            af.tangent.z * cA + af.binormal.z * sA
          )
          .normalize();
        _kartRight
          .set(
            af.binormal.x * cA - af.tangent.x * sA,
            af.binormal.y * cA - af.tangent.y * sA,
            af.binormal.z * cA - af.tangent.z * sA
          )
          .normalize();
        _kartUp.set(af.normal.x, af.normal.y, af.normal.z).normalize();
        _kartLeft.copy(_kartRight).negate();
        _basisMat.makeBasis(_kartLeft, _kartUp, _kartFwd);

        const aiFalling = (ai.fallTimer ?? 0) > 0;
        let aiFallProgress = 0;
        let aiTumbleYaw = 0;
        let aiTumblePitch = 0;
        let aiTumbleRoll = 0;

        if (aiFalling) {
          if (!ent.fallInitialized) {
            ent.fallInitialized = true;
            ent.fallTrailAccum = 0;
            ent.fallRollSign = ai.lateral >= 0 ? 1 : -1;
            const dropY = Math.max(0, ent.lastHopY);
            ent.fallPos.set(
              af.position.x + af.binormal.x * ai.lateral + af.normal.x * (0.04 + dropY),
              af.position.y + af.binormal.y * ai.lateral + af.normal.y * (0.04 + dropY),
              af.position.z + af.binormal.z * ai.lateral + af.normal.z * (0.04 + dropY)
            );
            const fwdSpd = Math.max(13, Math.abs(ai.speed) * 0.68);
            const outSpd = Math.max(4.5, Math.min(10.5, Math.abs(ai.bumpLatVel ?? 0) * 0.5 + 4.5)) * ent.fallRollSign;
            ent.fallVel.set(
              af.tangent.x * fwdSpd + af.binormal.x * outSpd + af.normal.x * 1.4,
              af.tangent.y * fwdSpd + af.binormal.y * outSpd + af.normal.y * 1.4,
              af.tangent.z * fwdSpd + af.binormal.z * outSpd + af.normal.z * 1.4
            );
            // Target angles (radians): natural side tip + gentle yaw drift matching ballistic dive
            const shoveFactor = Math.min(1, Math.abs(ai.bumpLatVel ?? 0) / 14);
            ent.fallPitchRate = 0;
            ent.fallRollRate = (0.56 + shoveFactor * 0.34) * ent.fallRollSign;
            ent.fallYawRate = (0.22 + shoveFactor * 0.2) * ent.fallRollSign;
          }
          aiFallProgress = Math.max(0, Math.min(1, 1 - (ai.fallTimer ?? 0) / AI_FALL_DURATION));
          const aiFallElapsed = aiFallProgress * AI_FALL_DURATION;
          if (!frozenByHitstop) {
            const g = aiFallElapsed < 0.14 ? 22 : 52;
            ent.fallVel.y -= g * dt;
            ent.fallPos.addScaledVector(ent.fallVel, dt);
            ent.fallTrailAccum += dt;
            if (ent.fallTrailAccum >= 0.11) {
              ent.fallTrailAccum = 0;
              kartEffects.burstAt(ent.fallPos, aiFallElapsed < 0.3 ? 0xfde68a : 0xe2e8f0, 5, 3);
            }
          }
          ent.rig.group.position.copy(ent.fallPos);
          ent.rig.group.quaternion.setFromRotationMatrix(_basisMat);
          const aiEase = 1 - Math.pow(1 - Math.min(1, aiFallProgress * 1.35), 2.2);
          const aiHorizSpd = Math.hypot(ent.fallVel.x, ent.fallVel.z);
          const aiDivePitch = THREE.MathUtils.clamp(
            Math.atan2(-ent.fallVel.y, Math.max(8, aiHorizSpd)),
            -0.16,
            1.05
          );
          aiTumbleYaw = aiEase * ent.fallYawRate;
          aiTumblePitch = aiDivePitch;
          aiTumbleRoll = aiEase * ent.fallRollRate;
          // Subtle natural drop stretch (no extreme cartoon elongation)
          aiSquash = -0.06 * Math.max(0, 1 - aiFallProgress * 5) + 0.12 * Math.min(1, aiFallProgress * 1.6);
        } else {
          ent.fallInitialized = false;
          ent.lastHopY = aiHopY;
          ent.rig.group.position.set(
            af.position.x + af.binormal.x * ai.lateral + af.normal.x * (0.04 + aiHopY),
            af.position.y + af.binormal.y * ai.lateral + af.normal.y * (0.04 + aiHopY),
            af.position.z + af.binormal.z * ai.lateral + af.normal.z * (0.04 + aiHopY)
          );
          ent.rig.group.quaternion.setFromRotationMatrix(_basisMat);
          if (aiHit) {
            aiTumbleYaw = aiHit.yaw;
            aiTumblePitch = aiHit.pitch;
            aiTumbleRoll = aiHit.roll;
          } else if ((ai.bodyRoll ?? 0) !== 0) {
            ent.rig.group.rotateZ(ai.bodyRoll ?? 0);
          }
        }

        const aiDamageLevel =
          ai.hp >= 4 ? 0 : ai.hp === 3 ? 0.34 : ai.hp === 2 ? 0.67 : 1.0;

        ent.rig.update({
          wheelSpin: ai.wheelSpin,
          steerAngle: ai.steerAngle,
          speedRatio: aiFalling ? 0 : ai.speed / 62,
          drifting: !aiFalling && ai.driftDir !== 0,
          driftCharge: !aiFalling && ai.driftDir !== 0 ? 0.55 : 0,
          driftSlip: aiSlip,
          boosting: !aiFalling && (ai.boostTimer > 0 || Boolean(ai.drafting)),
          braking: false,
          wallHit: !aiFalling && ai.wallHitTimer > 0,
          hitIntensity: aiHit ? aiHit.hitIntensity : 0,
          damageLevel: aiDamageLevel,
          falling: aiFalling,
          fallProgress: aiFallProgress,
          airHeight: aiFalling ? 0 : aiHopY,
          squash: aiSquash,
          tumbleYaw: aiTumbleYaw,
          tumblePitch: aiTumblePitch,
          tumbleRoll: aiTumbleRoll,
          bumpRoll: ent.bumpRoll,
          bumpPitch: ent.bumpPitch,
          time: simTime + i * 0.7,
          dt,
        });

        // Progressive low-poly engine smoke & critical hood sparks on damaged AI rivals
        if (aiDamageLevel > 0 && !aiFalling && !garagePaused) {
          const smokeRate = aiDamageLevel >= 0.85 ? 12.5 : aiDamageLevel >= 0.55 ? 7.2 : 3.2;
          ent.smokeAccum += dt * smokeRate;
          if (ent.smokeAccum >= 1) {
            ent.smokeAccum -= Math.floor(ent.smokeAccum);
            const withSpark = aiDamageLevel >= 0.85 && Math.random() < 0.42;
            kartEffects.emitDamageSmoke(
              ent.rig.group.position,
              _kartFwd,
              _kartRight,
              _kartUp,
              ai.speed,
              aiDamageLevel,
              withSpark
            );
          }
        } else {
          ent.smokeAccum = 0;
        }

        ent.shieldDome.visible = ai.shieldTimer > 0;
        if (ent.shieldDome.visible) {
          (ent.shieldDome.material as THREE.ShaderMaterial).uniforms.uTime.value = simTime;
          const cage = ent.shieldDome.getObjectByName('shieldCage');
          if (cage) cage.rotation.y = simTime * 1.3;
        }
      }

      // Place and orient the Voxel Kart strictly on the spline surface (visible in ALL views!)
      const kartFrame = sampleTrackAt(driveState.t);
      const visualSlip = driveState.driftSlip ?? 0;
      const pSpinProgress =
        playerSpinTimer > 0 ? 1 - playerSpinTimer / Math.max(0.01, playerSpinDuration) : -1;
      const pHit =
        pSpinProgress >= 0 ? computeHitPose(pSpinProgress, playerRebootSpin, playerSpinDir) : null;
      const pAirY = driveState.airHeight ?? 0;
      let pHopY = pAirY + (pHit ? pHit.hopY : 0);
      let pSquash = (pHit ? pHit.squash : 0) + playerBumpSquash;

      // Crisp arcade hop (+ stretch) + landing squash (- flatten) when initiating a drift
      const driftHopTimer = driveState.driftHopTimer ?? 0;
      if (!pHit && fallTimer === 0 && respawnDropTimer === 0 && !driveState.airborne && driftHopTimer > 0) {
        const hopFrac = 1 - driftHopTimer / DRIVE_CONSTANTS.DRIFT_HOP_DURATION;
        pHopY += Math.sin(hopFrac * Math.PI) * 0.56;
        pSquash +=
          hopFrac < 0.72
            ? Math.sin((hopFrac / 0.72) * Math.PI) * 0.18
            : -Math.sin(((hopFrac - 0.72) / 0.28) * Math.PI) * 0.26;
      }

      // Anchor _kartPos BEFORE respawn touchdown bursts so VFX spawn at the exact current position
      const surfaceOffsetY = getTrackSurfaceOffsetAt(driveState.t, driveState.lateral);
      const deckBaseY = 0.04 + surfaceOffsetY;
      _kartPos.set(
        kartFrame.position.x + kartFrame.binormal.x * driveState.lateral + kartFrame.normal.x * deckBaseY,
        kartFrame.position.y + kartFrame.binormal.y * driveState.lateral + kartFrame.normal.y * deckBaseY,
        kartFrame.position.z + kartFrame.binormal.z * driveState.lateral + kartFrame.normal.z * deckBaseY
      );

      // Sky respawn drop-in with gravity slam & smooth squash/rebound bounce
      if (respawnDropTimer > 0) {
        const dropFrac = 1 - respawnDropTimer / RESPAWN_DROP_DURATION;
        if (dropFrac < 0.56) {
          const d = dropFrac / 0.56;
          pHopY = (1 - d * d) * 11.0;
          pSquash = 0.34 * d + 0.08;
        } else {
          if (!respawnTouchdownDone) {
            respawnTouchdownDone = true;
            camPunchDip = 0.85;
            hitShakeTimer = Math.max(hitShakeTimer, 0.26);
            kartEffects.burstAt(_kartPos, 0x38e8ff, 26, 9);
            kartEffects.burstAt(_kartPos, 0xfef08a, 14, 7);
          }
          const b = (dropFrac - 0.56) / 0.44;
          pHopY = Math.sin(b * Math.PI) * 1.45;
          pSquash = -0.5 * Math.pow(1 - b, 2.2) + Math.sin(b * Math.PI) * 0.16 * b;
        }
      }

      // Keep _kartFwd / _kartRight on the true travel heading so the chase camera trails smoothly
      // while the kart chassis visibly kicks its tail out by visualSlip!
      const travelYaw = driveState.headingOffset;
      const cosT = Math.cos(travelYaw);
      const sinT = Math.sin(travelYaw);
      const chassisYaw = travelYaw + visualSlip + playerBumpHeading;
      const cosV = Math.cos(chassisYaw);
      const sinV = Math.sin(chassisYaw);

      _kartFwd
        .set(
          kartFrame.tangent.x * cosT + kartFrame.binormal.x * sinT,
          kartFrame.tangent.y * cosT + kartFrame.binormal.y * sinT,
          kartFrame.tangent.z * cosT + kartFrame.binormal.z * sinT
        )
        .normalize();
      _kartRight
        .set(
          kartFrame.binormal.x * cosT - kartFrame.tangent.x * sinT,
          kartFrame.binormal.y * cosT - kartFrame.tangent.y * sinT,
          kartFrame.binormal.z * cosT - kartFrame.tangent.z * sinT
        )
        .normalize();
      _visualFwd
        .set(
          kartFrame.tangent.x * cosV + kartFrame.binormal.x * sinV,
          kartFrame.tangent.y * cosV + kartFrame.binormal.y * sinV,
          kartFrame.tangent.z * cosV + kartFrame.binormal.z * sinV
        )
        .normalize();
      _visualRight
        .set(
          kartFrame.binormal.x * cosV - kartFrame.tangent.x * sinV,
          kartFrame.binormal.y * cosV - kartFrame.tangent.y * sinV,
          kartFrame.binormal.z * cosV - kartFrame.tangent.z * sinV
        )
        .normalize();
      _kartUp.set(kartFrame.normal.x, kartFrame.normal.y, kartFrame.normal.z).normalize();
      // Local kart coords: +X = left (-right), +Y = up, +Z = forward
      _kartLeft.copy(_visualRight).negate();
      _basisMat.makeBasis(_kartLeft, _kartUp, _visualFwd);

      let pTumbleYaw = 0;
      let pTumblePitch = 0;
      let pTumbleRoll = 0;
      let pFallSquash = pSquash;

      if (fallTimer > 0) {
        kartRig.group.position.copy(fallPos);
        kartRig.group.quaternion.setFromRotationMatrix(_basisMat);
        const fProgress = Math.min(1, fallTimer / FALL_DURATION);
        // Natural cliff tip-over: yaw drifts slightly outward, side dips toward drop, nose follows fall arc
        const fEase = 1 - Math.pow(1 - Math.min(1, fProgress * 1.35), 2.2);
        const horizSpd = Math.hypot(fallVel.x, fallVel.z);
        const divePitch = THREE.MathUtils.clamp(
          Math.atan2(-fallVel.y, Math.max(8, horizSpd)),
          -0.18,
          1.08
        );
        pTumbleYaw = fEase * playerFallYawRate;
        pTumblePitch = divePitch;
        pTumbleRoll = fEase * playerFallRollRate;
        // Subtle weight settle into gentle vertical plunge stretch
        pFallSquash = -0.08 * Math.max(0, 1 - fProgress * 5.2) + 0.14 * Math.min(1, fProgress * 1.5);
      } else {
        lastPlayerHopY = pHopY;
        kartRig.group.position.copy(_kartPos).addScaledVector(_kartUp, pHopY - surfaceOffsetY);
        kartRig.group.quaternion.setFromRotationMatrix(_basisMat);
        // Subtle inward banking roll proportional to chassis drift slip
        if (Math.abs(visualSlip) > 0.002) {
          kartRig.group.rotateZ(visualSlip * 0.24);
        }
        // Dynamic pitch tilt while flying off the skybridge jump ramp
        if (driveState.airborne) {
          const airPitch = THREE.MathUtils.clamp(-(driveState.airVelY ?? 0) * 0.032, -0.34, 0.24);
          kartRig.group.rotateX(airPitch);
        }
        if (pHit) {
          pTumbleYaw = pHit.yaw;
          pTumblePitch = pHit.pitch;
          pTumbleRoll = pHit.roll;
          playerSpinTrailAccum += dt;
          if (playerSpinTrailAccum >= 0.08 && pHopY > 0.3) {
            playerSpinTrailAccum = 0;
            kartEffects.burstAt(
              kartRig.group.position,
              playerRebootSpin ? 0xf97316 : 0xfbbf24,
              6,
              5
            );
          }
        }
      }
      kartRig.group.visible =
        playerBlinkDelay <= 0 && playerBlinkTimer > 0 ? Math.floor(simTime * 12) % 2 === 0 : true;
      playerShieldDome.visible = playerShieldTimer > 0;
      if (playerShieldDome.visible) {
        (playerShieldDome.material as THREE.ShaderMaterial).uniforms.uTime.value = simTime;
        const cage = playerShieldDome.getObjectByName('shieldCage');
        if (cage) cage.rotation.y = simTime * 1.3;
      }
      bumperRack.update(
        simTime,
        dt,
        playerInventory.slots,
        ensureInventoryCharges(playerInventory),
        playerInventory.selectedIndex,
        shuntLocked,
        mode === 'drive' && !raceFinished && fallTimer === 0
      );

      // Shunt Lock-On Reticle targeting nearest rival ahead within 240 m
      const activeItem = playerInventory.slots[playerInventory.selectedIndex] ?? null;
      if (mode === 'drive' && !raceFinished && activeItem === 'shunt') {
        let bestTarget: AiEntity | null = null;
        let bestAhead = 240;
        for (let i = 0; i < aiEntities.length; i++) {
          const ent = aiEntities[i];
          const dAhead = wrappedDeltaT(driveState.t, ent.state.t) * totalLen;
          if (dAhead > 2 && dAhead < bestAhead) {
            bestAhead = dAhead;
            bestTarget = ent;
          }
        }
        if (bestTarget) {
          const tf = sampleTrackAt(bestTarget.state.t);
          lockOnReticle.position.set(
            tf.position.x + tf.binormal.x * bestTarget.state.lateral + tf.normal.x * 2.55,
            tf.position.y + tf.binormal.y * bestTarget.state.lateral + tf.normal.y * 2.55,
            tf.position.z + tf.binormal.z * bestTarget.state.lateral + tf.normal.z * 2.55
          );
          const pulse = 5.0 + Math.sin(simTime * 11) * 0.45;
          lockOnReticle.scale.set(pulse, pulse, 1);
          (lockOnReticle.material as THREE.SpriteMaterial).rotation = Math.sin(simTime * 4) * 0.18;
          lockOnReticle.visible = true;
          shuntLocked = true;
          if (bestTarget.state.id !== lastLockedId) {
            lastLockedId = bestTarget.state.id;
            audio.playLockOn();
          }
        } else {
          lockOnReticle.visible = false;
          shuntLocked = false;
          lastLockedId = null;
        }
      } else {
        lockOnReticle.visible = false;
        shuntLocked = false;
        lastLockedId = null;
      }

      const padHits = driveState.padHitCounter ?? 0;
      const padTriggered = padHits > lastPadHitCounter;
      lastPadHitCounter = padHits;
      const isBoostingNow = driveState.boostTimer > 0;
      const isDriftingNow = driveState.driftDir !== 0;

      if (mode === 'drive') {
        if (!raceFinished && !lapTimerActive && Math.abs(driveState.speed) > 1.5) {
          lapTimerActive = true;
        }
        if (lapTimerActive && !raceFinished) {
          lapTimeMs += dt * 1000;
          totalRaceTimeMs += dt * 1000;
        }
        if (!raceFinished && driveState.lap > lastLap) {
          lastLap = driveState.lap;
          if (lapTimeMs > 8000) {
            const prevBest = bestLapTimeMs;
            const isNewBest = prevBest === null || lapTimeMs < prevBest;
            lastLapTimeMs = lapTimeMs;
            lapDeltaMs = prevBest !== null ? lapTimeMs - prevBest : null;
            if (isNewBest) {
              bestLapTimeMs = lapTimeMs;
              try {
                window.localStorage.setItem('aether_circuit_best_lap_ms', String(Math.round(lapTimeMs)));
              } catch {
                // Ignore storage errors
              }
            }
            if (driveState.lap > TOTAL_LAPS) {
              raceFinished = true;
              const sortedFinal = sortRaceStandings(getSnapshots());
              finalStandings = sortedFinal.map((s, idx) => {
                const aiMatch = aiEntities.find((e) => e.state.id === s.id);
                return {
                  id: s.id,
                  name: s.name,
                  primaryColor: s.primaryColor,
                  isPlayer: s.isPlayer,
                  position: idx + 1,
                  lap: Math.min(TOTAL_LAPS, s.isPlayer ? TOTAL_LAPS : (aiMatch?.state.lap ?? 1)),
                };
              });
              const playerRank = Math.max(1, sortedFinal.findIndex((s) => s.isPlayer) + 1);
              kartEffects.celebrateAt(_kartPos, _kartUp);
              confettiWavesLeft = 3;
              confettiTimer = 1.1;
              victoryAngle = 0.5;
              triggerHaptic([40, 30, 80]);
              audio.playLapComplete(playerRank === 1 || isNewBest);
              pushToast(playerRank === 1 ? 'VICTORY!' : 'FINISH!', 2.5);
            } else {
              audio.playLapComplete(isNewBest);
              pushToast(driveState.lap === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${driveState.lap} / ${TOTAL_LAPS}`, 2.0);
            }
          }
          lapTimeMs = 0;
        }

        // Multi-wave finish-line confetti fireworks while Race Results overlay is up
        if (raceFinished && confettiWavesLeft > 0) {
          confettiTimer -= dt;
          if (confettiTimer <= 0) {
            kartEffects.celebrateAt(_kartPos, _kartUp);
            confettiWavesLeft -= 1;
            confettiTimer = 1.1;
          }
        }

        // Overtake callout when improving rank during active race
        if (racingActive) {
          const liveOrder = sortRaceStandings(getSnapshots());
          const curRank = Math.max(1, liveOrder.findIndex((s) => s.isPlayer) + 1);
          if (curRank < prevPlayerPos) {
            audio.playOvertake();
            triggerFlash('overtake', 0.42);
            triggerHaptic(18);
            pushToast(`${getPlayerPositionOrdinal(curRank)}! ↑`, 1.3);
          }
          prevPlayerPos = curRank;
        }

        const turboReleases = driveState.turboReleaseCounter ?? 0;
        const turboReleased = turboReleases > lastTurboReleaseCounter;
        lastTurboReleaseCounter = turboReleases;
        const boostTier = driveState.lastBoostTier ?? 0;

        if (padTriggered) {
          audio.playBoostPad();
          triggerFlash('boost', 0.4);
          triggerHaptic(22);
          camPunchDip = 0.72;
        } else if (turboReleased && boostTier === 2) {
          audio.playMiniTurbo(2);
          triggerFlash('boost', 0.46);
          triggerHaptic([20, 15, 35]);
          camPunchDip = 0.78;
        } else if (turboReleased && boostTier === 1) {
          audio.playMiniTurbo(1);
          triggerHaptic(18);
          camPunchDip = 0.46;
        } else if (isBoostingNow && !prevBoosting) {
          audio.playMiniTurbo(1);
          camPunchDip = 0.45;
        }
        const jumpLaunches = driveState.jumpLaunchCounter ?? 0;
        if (jumpLaunches > lastJumpLaunchCounter) {
          lastJumpLaunchCounter = jumpLaunches;
          audio.playMiniTurbo(2);
          triggerFlash('boost', 0.42);
          triggerHaptic([24, 18, 28]);
          hitFovKick = Math.max(hitFovKick, 8.5);
          kartEffects.burstAt(kartRig.group.position, 0x38e8ff, 26, 13);
          pushToast('BIG AIR!', 1.35);
        }
        const jumpLands = driveState.jumpLandCounter ?? 0;
        if (jumpLands > lastJumpLandCounter) {
          lastJumpLandCounter = jumpLands;
          camPunchDip = 0.85;
          hitShakeTimer = Math.max(hitShakeTimer, 0.22);
          triggerHaptic(22);
          kartEffects.burstAt(kartRig.group.position, 0xfbbf24, 20, 9);
          kartEffects.burstAt(kartRig.group.position, 0xe2e8f0, 12, 6);
        }
        if (driveState.wallHitTimer > 0.2) {
          audio.playWallScrape();
        }
      }
      prevBoosting = isBoostingNow;

      audio.update({
        active: mode === 'drive' && !isFallingNow && !garagePaused,
        speedRatio: countdownHold ? rawThrottle * 0.42 : driveState.speed / 62,
        drifting: isDriftingNow && !isFallingNow,
        driftCharge: driveState.driftCharge,
        boosting: isBoostingNow && !isFallingNow,
        throttle: rawThrottle,
      });

      const playerDamageLevel =
        playerHp >= 4 ? 0 : playerHp === 3 ? 0.34 : playerHp === 2 ? 0.67 : 1.0;

      kartRig.update({
        wheelSpin: driveState.wheelSpin,
        steerAngle: driveState.steerAngle,
        speedRatio: isFallingNow ? 0 : driveState.speed / 62,
        drifting: isDriftingNow && !isFallingNow,
        driftCharge: driveState.driftCharge,
        driftSlip: visualSlip,
        boosting: isBoostingNow && !isFallingNow,
        braking: !isFallingNow && driveInput.brake > 0.1 && driveState.speed > 1.5,
        wallHit: !isFallingNow && driveState.wallHitTimer > 0,
        hitIntensity: pHit ? pHit.hitIntensity : 0,
        damageLevel: playerDamageLevel,
        falling: isFallingNow,
        fallProgress: isFallingNow ? Math.min(1, fallTimer / FALL_DURATION) : 0,
        airHeight: isFallingNow ? 0 : pHopY,
        squash: isFallingNow ? pFallSquash : pSquash,
        tumbleYaw: pTumbleYaw,
        tumblePitch: pTumblePitch,
        tumbleRoll: pTumbleRoll,
        bumpRoll: playerBumpRoll,
        bumpPitch: playerBumpPitch,
        time: simTime,
        dt,
      });

      // Progressive low-poly engine smoke & critical hood sparks on damaged player car
      if (playerDamageLevel > 0 && !isFallingNow && !garagePaused) {
        const smokeRate = playerDamageLevel >= 0.85 ? 13.0 : playerDamageLevel >= 0.55 ? 7.5 : 3.4;
        playerSmokeAccum += dt * smokeRate;
        if (playerSmokeAccum >= 1) {
          playerSmokeAccum -= Math.floor(playerSmokeAccum);
          const withSpark = playerDamageLevel >= 0.85 && Math.random() < 0.48;
          kartEffects.emitDamageSmoke(
            _kartPos,
            _visualFwd,
            _visualRight,
            _kartUp,
            driveState.speed,
            playerDamageLevel,
            withSpark
          );
        }
      } else {
        playerSmokeAccum = 0;
      }

      // Warm sandy gravel dust puffs when riding Granite Pass's outer dirt shoulders
      if (driveState.onGravel && !isFallingNow && !garagePaused && Math.abs(driveState.speed) > 12) {
        playerGravelAccum += dt * (12 + Math.min(14, Math.abs(driveState.speed) * 0.22));
        if (playerGravelAccum >= 1) {
          playerGravelAccum -= Math.floor(playerGravelAccum);
          kartEffects.emitGravelDust(_kartPos, _visualFwd, _visualRight, _kartUp, driveState.speed);
        }
      } else {
        playerGravelAccum = 0;
      }

      kartEffects.update({
        pos: _kartPos,
        fwd: _visualFwd,
        right: _visualRight,
        up: _kartUp,
        speed: isFallingNow ? 0 : driveState.speed,
        drifting: isDriftingNow && !isFallingNow,
        driftDir: driveState.driftDir,
        driftCharge: driveState.driftCharge,
        boosting: isBoostingNow && !isFallingNow,
        boostTier: driveState.lastBoostTier ?? 0,
        wallHit: !isFallingNow && driveState.wallHitTimer > 0,
        padTriggered,
        grounded: !isFallingNow && pHopY < 0.14,
        dt,
      });

      controls.enabled = mode !== 'drive';
      if (mode === 'drive') {
        if (isFallingNow) {
          // Hover dramatically above the cliff edge with vertigo FOV & Dutch tilt as the kart plunges
          fallCamPos.y += 3.8 * dt;
          const shakeAmt = hitShakeTimer * 1.1;
          const shX = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
          const shY = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
          _desiredPos.set(fallCamPos.x + shX, fallCamPos.y + shY, fallCamPos.z);
          camera.position.lerp(_desiredPos, 1 - Math.exp(-5.0 * dt));
          controls.target.lerp(fallPos, 1 - Math.exp(-10.0 * dt));
          // Screen-space Dutch tilt using camera's local right vector so roll works at any compass heading
          const tiltAngle = Math.min(0.18, (fallTimer / FALL_DURATION) * 0.18) * fallRollSign;
          _camLookDir.subVectors(fallPos, camera.position).normalize();
          _camRight.crossVectors(_camLookDir, _worldUp);
          if (_camRight.lengthSq() > 0.0001) {
            _camRight.normalize();
          } else {
            _camRight.set(1, 0, 0);
          }
          _upVec
            .set(0, Math.cos(tiltAngle), 0)
            .addScaledVector(_camRight, Math.sin(tiltAngle))
            .normalize();
          camera.up.lerp(_upVec, 1 - Math.exp(-6.0 * dt)).normalize();
          const fallTargetFov = 54 + Math.min(18, (fallTimer / FALL_DURATION) * 18 + hitFovKick * 0.5);
          if (Math.abs(camera.fov - fallTargetFov) > 0.05) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, fallTargetFov, 1 - Math.exp(-5.0 * dt));
            camera.updateProjectionMatrix();
          }
          camera.lookAt(controls.target);
        } else if (raceFinished) {
          // Soaring 360-degree victory orbit around the player's kart
          victoryAngle += dt * 0.55;
          const orbitRadius = 13.5;
          _desiredPos.set(
            _kartPos.x + Math.cos(victoryAngle) * orbitRadius,
            _kartPos.y + 5.5,
            _kartPos.z + Math.sin(victoryAngle) * orbitRadius
          );
          _desiredTarget.set(_kartPos.x, _kartPos.y + 1.5, _kartPos.z);
          const posK = 1 - Math.exp(-3.2 * dt);
          const tgtK = 1 - Math.exp(-4.0 * dt);
          camera.position.lerp(_desiredPos, posK);
          controls.target.lerp(_desiredTarget, tgtK);
          camera.up.lerp(_upVec.set(0, 1, 0), 1 - Math.exp(-4.0 * dt)).normalize();
          if (Math.abs(camera.fov - 52) > 0.05) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, 52, 1 - Math.exp(-3.0 * dt));
            camera.updateProjectionMatrix();
          }
          camera.lookAt(controls.target);
        } else {
          // Dynamic arcade chase camera positioned behind & slightly above the kart
          const shakeAmt =
            (driveState.boostTimer > 0 ? 0.18 : 0) +
            (driveState.wallHitTimer > 0 ? 0.36 : 0) +
            hitShakeTimer * 1.45;
          const shakeX = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
          const shakeY = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;

          // Smoothly lower, tuck, and center chase cam inside Granite Pass's carved left split tunnel
          const activeSplit = isGranite ? getTrackSplitProfileAt(driveState.t) : null;
          const inTunnelTarget =
            activeSplit && driveState.lateral < 0
              ? activeSplit.medianActive
                ? 1
                : THREE.MathUtils.clamp((activeSplit.blend - 0.3) / 0.7, 0, 1)
              : 0;
          camTunnelBlend = THREE.MathUtils.lerp(camTunnelBlend, inTunnelTarget, 1 - Math.exp(-7.0 * dt));
          const tunnelLaneCenter =
            activeSplit && driveState.lateral < 0
              ? -(kartFrame.width * 0.5 + activeSplit.medianHalfWidth) * 0.5
              : driveState.lateral;
          const tunnelCenterBias = (tunnelLaneCenter - driveState.lateral) * 0.42 * camTunnelBlend;

          // Smoothly swing chase cam slightly outside the drift slip (damped inside the tunnel vault)
          const targetSway =
            THREE.MathUtils.clamp(visualSlip * 3.1, -1.25, 1.25) * (1 - camTunnelBlend * 0.65);
          camDriftSway = THREE.MathUtils.lerp(camDriftSway, targetSway, 1 - Math.exp(-6.5 * dt));

          // Blur-style close chase camera with gentler speed/boost stretch and clear sightline over rivals
          const chaseBack =
            6.9 -
            camTunnelBlend * 0.55 +
            (driveState.boostTimer > 0 ? 0.55 : 0) +
            Math.max(0, driveState.speed) * 0.008 +
            camPunchDip * 0.35;
          const chaseUp = 3.85 - camTunnelBlend * 0.9 - camPunchDip * 0.45;
          const lookAhead = 17.0;
          const targetLift = 1.6 - camTunnelBlend * 0.35;
          const camAirLift = driveState.airborne ? Math.max(0, (pAirY - surfaceOffsetY) * 0.85) : 0;

          _desiredPos.set(
            _kartPos.x -
              _kartFwd.x * chaseBack +
              _kartUp.x * (chaseUp + camAirLift) +
              _kartRight.x * (shakeX + camDriftSway) +
              kartFrame.binormal.x * tunnelCenterBias,
            _kartPos.y -
              _kartFwd.y * chaseBack +
              _kartUp.y * (chaseUp + camAirLift) +
              _kartUp.y * shakeY +
              kartFrame.binormal.y * tunnelCenterBias,
            _kartPos.z -
              _kartFwd.z * chaseBack +
              _kartUp.z * (chaseUp + camAirLift) +
              _kartRight.z * (shakeX + camDriftSway) +
              kartFrame.binormal.z * tunnelCenterBias
          );
          _desiredTarget.set(
            _kartPos.x + _kartFwd.x * lookAhead + _kartUp.x * (targetLift + camAirLift),
            _kartPos.y + _kartFwd.y * lookAhead + _kartUp.y * (targetLift + camAirLift),
            _kartPos.z + _kartFwd.z * lookAhead + _kartUp.z * (targetLift + camAirLift)
          );

          if (appliedRef.current.needsPresetMove) {
            camera.position.copy(_desiredPos);
            controls.target.copy(_desiredTarget);
            appliedRef.current.needsPresetMove = false;
          } else {
            const posK = 1 - Math.exp(-10.5 * dt);
            const tgtK = 1 - Math.exp(-14.0 * dt);
            camera.position.lerp(_desiredPos, posK);
            controls.target.lerp(_desiredTarget, tgtK);
          }

          // Smooth horizon roll following track banking (~42%) + dramatic hit Dutch-tilt kick
          _upVec
            .set(
              THREE.MathUtils.lerp(0, _kartUp.x, 0.42) + _kartRight.x * hitRollKick,
              THREE.MathUtils.lerp(1, _kartUp.y, 0.42) + _kartRight.y * hitRollKick,
              THREE.MathUtils.lerp(0, _kartUp.z, 0.42) + _kartRight.z * hitRollKick
            )
            .normalize();
          camera.up.lerp(_upVec, 1 - Math.exp(-7.0 * dt)).normalize();

          // Speed-reactive wide Blur-style FOV kick (moderated so car stays readable)
          const baseFov = 62;
          const speedBonus = Math.min(6.0, Math.max(0, driveState.speed / 62) * 6.0);
          const boostBonus = driveState.boostTimer > 0 ? 5.5 : 0;
          const airFovBonus = driveState.airborne ? 4.0 : 0;
          const targetFov = baseFov + speedBonus + boostBonus + airFovBonus + camPunchDip * 2.5 + hitFovKick;
          if (Math.abs(camera.fov - targetFov) > 0.05) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-7.0 * dt));
            camera.updateProjectionMatrix();
          }
          // Keep OrbitControls silent while chasing (do not fire onUserOrbit)
          camera.lookAt(controls.target);
        }

        if (now - lastDriveReportTime > 85) {
          lastDriveReportTime = now;
          const speedKmh = Math.round(Math.abs(driveState.speed) * 3.6);
          const boosting = driveState.boostTimer > 0;
          const drifting = driveState.driftDir !== 0;
          const chargeStep = Math.round(driveState.driftCharge * 20);
          const timeStep = Math.floor(lapTimeMs / 50);
          const tStep = Math.round(driveState.t * 400);
          const liveStandings = sortRaceStandings(getSnapshots());
          const standingsRows: RaceStandingRow[] = raceFinished
            ? finalStandings
            : liveStandings.map((s, idx) => {
                const aiMatch = aiEntities.find((e) => e.state.id === s.id);
                return {
                  id: s.id,
                  name: s.name,
                  primaryColor: s.primaryColor,
                  isPlayer: s.isPlayer,
                  position: idx + 1,
                  lap: Math.min(TOTAL_LAPS, s.isPlayer ? driveState.lap : (aiMatch?.state.lap ?? 1)),
                };
              });
          const position = raceFinished
            ? Math.max(1, finalStandings.find((r) => r.isPlayer)?.position ?? 1)
            : Math.max(1, liveStandings.findIndex((s) => s.isPlayer) + 1);
          const invCharges = ensureInventoryCharges(playerInventory);
          const invSig = `${playerInventory.slots.map((s, idx) => `${s}:${invCharges[idx] ?? 1}`).join(',')}:${playerInventory.selectedIndex}`;
          const rivalSig = aiEntities.map((e) => Math.round(e.state.t * 250)).join(',');
          const shieldActive = playerShieldTimer > 0;
          const sig = `${speedKmh}|${driveState.lap}|${raceFinished ? 1 : 0}|${boosting ? 1 : 0}|${drifting ? 1 : 0}|${chargeStep}|${timeStep}|${tStep}|${position}|${playerHp}|${shieldActive ? 1 : 0}|${invSig}|${toastVersion}|${rivalSig}|${countdownStep ?? 'n'}|${screenFlash ?? 'n'}|${flashId}|${shuntLocked ? 1 : 0}`;
          if (sig !== lastTelemetrySig) {
            lastTelemetrySig = sig;
            stateRef.current.onDriveTelemetry({
              speedKmh,
              lap: Math.min(TOTAL_LAPS, driveState.lap),
              totalLaps: TOTAL_LAPS,
              raceFinished,
              totalRaceTimeMs,
              driftCharge: driveState.driftCharge,
              boosting,
              drifting,
              t: driveState.t,
              distanceMeters: driveState.distanceDriven,
              lapTimeMs,
              bestLapTimeMs,
              lastLapTimeMs,
              lapDeltaMs,
              position,
              totalRacers: standingsRows.length,
              hp: playerHp,
              maxHp: MAX_RACER_HP,
              shieldActive,
              inventory: [...playerInventory.slots],
              inventoryCharges: [...invCharges],
              selectedSlot: playerInventory.selectedIndex,
              eventToast,
              countdownStep,
              screenFlash,
              flashId,
              shuntLocked,
              rivals: aiEntities.map((e) => ({
                id: e.state.id,
                t: e.state.t,
                primaryColor: e.state.primaryColor,
                name: e.state.name,
              })),
              standings: standingsRows,
            });
          }
        }
      } else if (mode === 'flythrough') {
        if (playing) {
          // Comfortable scenic glide (~58 m/s -> full 3.5 km circuit in ~60 seconds)
          const speedMetersPerSec = 58;
          trackT = (trackT + (speedMetersPerSec * dt) / totalLen) % 1;
        }
        const fCam = sampleTrackAt(trackT);
        const fLook = sampleTrackAt((trackT + 0.011) % 1);

        _desiredPos.set(
          fCam.position.x + fCam.normal.x * 8.2,
          fCam.position.y + fCam.normal.y * 8.2,
          fCam.position.z + fCam.normal.z * 8.2
        );
        _desiredTarget.set(
          fLook.position.x + fLook.normal.x * 3.8,
          fLook.position.y + fLook.normal.y * 3.8,
          fLook.position.z + fLook.normal.z * 3.8
        );

        if (appliedRef.current.needsPresetMove) {
          // Snap straight into flythrough pose when mode button or scrub jumps
          camera.position.copy(_desiredPos);
          controls.target.copy(_desiredTarget);
          appliedRef.current.needsPresetMove = false;
        } else {
          const k = 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(_desiredPos, k);
          controls.target.lerp(_desiredTarget, k);
        }

        // Gentle tilted horizon matching banking (subtle, comfortable, cinematic)
        _upVec.set(
          THREE.MathUtils.lerp(0, fCam.normal.x, 0.35),
          THREE.MathUtils.lerp(1, fCam.normal.y, 0.35),
          THREE.MathUtils.lerp(0, fCam.normal.z, 0.35)
        ).normalize();
        camera.up.lerp(_upVec, 1 - Math.exp(-5.0 * dt)).normalize();
        const targetFov = playing ? 54 : 50;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-3.2 * dt));
          camera.updateProjectionMatrix();
        }
        controls.update();

        // Throttled HUD progress callback (~6Hz)
        if (now - lastReportTime > 160) {
          lastReportTime = now;
          stateRef.current.onProgress(trackT, trackT * totalLen);
        }
      } else {
        // Restore level world up vector and base FOV smoothly outside flythrough
        camera.up.lerp(_upVec.set(0, 1, 0), 1 - Math.exp(-6.0 * dt)).normalize();
        if (Math.abs(camera.fov - 50) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, 50, 1 - Math.exp(-4.0 * dt));
          camera.updateProjectionMatrix();
        }

        if (mode !== 'orbit' && appliedRef.current.transitionActive) {
          const targetPreset = presets[mode];
          const k = isSoftwareGl && appliedRef.current.needsPresetMove ? 1 : 1 - Math.exp(-4.2 * dt);
          camera.position.lerp(targetPreset.pos, k);
          controls.target.lerp(targetPreset.target, k);
          appliedRef.current.needsPresetMove = false;
          if (
            camera.position.distanceTo(targetPreset.pos) < 0.8 &&
            controls.target.distanceTo(targetPreset.target) < 0.8
          ) {
            appliedRef.current.transitionActive = false;
          }
        }

        // Subtle keyboard pan in orbit/preset views
        if (keys.size > 0) {
          const panSpeed = 120 * dt;
          camera.getWorldDirection(_fwd);
          _fwd.y = 0;
          if (_fwd.lengthSq() > 0.001) _fwd.normalize();
          _right.crossVectors(_fwd, THREE.Object3D.DEFAULT_UP).normalize();
          let moved = false;
          if (keys.has('w') || keys.has('arrowup')) {
            camera.position.addScaledVector(_fwd, panSpeed);
            controls.target.addScaledVector(_fwd, panSpeed);
            moved = true;
          }
          if (keys.has('s') || keys.has('arrowdown')) {
            camera.position.addScaledVector(_fwd, -panSpeed);
            controls.target.addScaledVector(_fwd, -panSpeed);
            moved = true;
          }
          if (keys.has('d') || keys.has('arrowright')) {
            camera.position.addScaledVector(_right, panSpeed);
            controls.target.addScaledVector(_right, panSpeed);
            moved = true;
          }
          if (keys.has('a') || keys.has('arrowleft')) {
            camera.position.addScaledVector(_right, -panSpeed);
            controls.target.addScaledVector(_right, -panSpeed);
            moved = true;
          }
          if (moved) {
            appliedRef.current.transitionActive = false;
            if (mode !== 'orbit') stateRef.current.onUserOrbit();
          }
        }

        controls.update();
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    // Kick off first frame cleanly
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointerdown', onUnlockAudio);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onUnlockAudio);
      window.removeEventListener('keyup', onKeyUp);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      setMutedFnRef.current = null;
      if (powerUpActionRef) powerUpActionRef.current = null;
      clearCombat();
      clearAiEntities();
      pickupVisuals.dispose();
      const reticleMat = lockOnReticle.material as THREE.SpriteMaterial;
      reticleMat.map?.dispose();
      reticleMat.dispose();
      disposeObject3D(playerShieldDome);
      bumperRack.dispose();
      audio.dispose();
      track.dispose();
      world?.dispose();
      canyonWorld?.dispose();
      graniteWorld?.dispose();
      sanctumWorld?.dispose();
      sharedGraniteRockPbr?.dispose();
      canyonSky?.dispose();
      graniteSky?.dispose();
      sanctumSky?.dispose();
      kartRig.dispose();
      kartEffects.dispose();
      skyRig.dispose();
      textures?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [arenaId]);

  if (contextLost) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#090d1e] text-slate-200">
        <div className="text-center">
          <p className="font-display text-xl font-semibold">Graphics context paused</p>
          <p className="mt-1 text-sm text-slate-400">Reload the page to restore the 3D scene.</p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />;
});
