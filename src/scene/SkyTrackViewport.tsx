import { memo, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createProceduralTextures } from './textures';
import { buildRaceTrack } from './trackBuilder';
import { buildWorldEnvironment } from './worldBuilder';
import { createSkyAndLighting, LIGHTING_MOODS, LightingMood } from './skyAndLighting';
import { getTrackMetadata, sampleTrackAt } from './trackMath';
import { createInitialDriveState, DriveInput, stepDrivePhysics } from './drivePhysics';
import { createVoxelKartRig, VoxelKartRig } from './voxelCharacters';

export type CameraMode = 'drive' | 'overview' | 'flythrough' | 'overpass' | 'arch' | 'waterfall' | 'orbit';

export interface DriveTelemetry {
  speedKmh: number;
  lap: number;
  driftCharge: number;
  boosting: boolean;
  drifting: boolean;
  t: number;
  distanceMeters: number;
}

export interface SkyTrackViewportProps {
  cameraMode: CameraMode;
  lightingMood: LightingMood;
  driverId: string;
  isPlaying: boolean;
  scrubTarget: number | null;
  touchInputRef: MutableRefObject<DriveInput>;
  resetCounter: number;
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

export const SkyTrackViewport = memo(function SkyTrackViewport({
  cameraMode,
  lightingMood,
  driverId,
  isPlaying,
  scrubTarget,
  touchInputRef,
  resetCounter,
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
    lightingMood,
    driverId,
    isPlaying,
    scrubTarget,
    resetCounter,
    onUserOrbit,
    onProgress,
    onDriveTelemetry,
    onScrubConsumed,
  });

  stateRef.current.cameraMode = cameraMode;
  stateRef.current.lightingMood = lightingMood;
  stateRef.current.driverId = driverId;
  stateRef.current.isPlaying = isPlaying;
  stateRef.current.scrubTarget = scrubTarget;
  stateRef.current.resetCounter = resetCounter;
  stateRef.current.onUserOrbit = onUserOrbit;
  stateRef.current.onProgress = onProgress;
  stateRef.current.onDriveTelemetry = onDriveTelemetry;
  stateRef.current.onScrubConsumed = onScrubConsumed;

  // Trigger camera transition when cameraMode or lightingMood changes
  const appliedRef = useRef({
    cameraMode,
    lightingMood,
    driverId,
    resetCounter,
    needsPresetMove: true,
    transitionActive: false,
    applyMoodFn: null as null | ((m: LightingMood) => void),
    swapDriverFn: null as null | ((id: string) => void),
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
    appliedRef.current.lightingMood = lightingMood;
    appliedRef.current.applyMoodFn?.(lightingMood);
  }, [lightingMood]);

  useEffect(() => {
    if (appliedRef.current.driverId !== driverId) {
      appliedRef.current.driverId = driverId;
      appliedRef.current.swapDriverFn?.(driverId);
    }
  }, [driverId]);

  useEffect(() => {
    if (appliedRef.current.resetCounter !== resetCounter) {
      appliedRef.current.resetCounter = resetCounter;
      appliedRef.current.resetDriveFn?.();
    }
  }, [resetCounter]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const isMobile = detectMobileGpu();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const maxDpr = isSoftwareGl || isMobile ? 1 : Math.min(window.devicePixelRatio, 1.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && !isMobile,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHTING_MOODS[stateRef.current.lightingMood].exposure;
    renderer.setPixelRatio(maxDpr);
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
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.8, 2200);
    // Establishing hero shot framing full figure-8 circuit, Start Gate, central Crystal Sanctum, and glowing waterfalls
    const overviewCamPos = new THREE.Vector3(245, 228, 388);
    const overviewTarget = new THREE.Vector3(-12, 18, -22);
    camera.position.copy(overviewCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 22;
    controls.maxDistance = 900;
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

    // Build sky, lighting, procedural textures, 2.2 km voxel track, and archipelago world
    const skyRig = createSkyAndLighting(scene, renderer, isSoftwareGl, stateRef.current.lightingMood);
    const textures = createProceduralTextures(renderer);
    const track = buildRaceTrack(textures);
    const world = buildWorldEnvironment({ isMobile });

    scene.add(track.group);
    scene.add(world.group);

    // Mount active Voxel Zoo kart driver on the circuit
    let kartRig: VoxelKartRig = createVoxelKartRig(stateRef.current.driverId);
    scene.add(kartRig.group);
    let driveState = createInitialDriveState(0.015);

    const swapDriver = (nextId: string) => {
      scene.remove(kartRig.group);
      kartRig.dispose();
      kartRig = createVoxelKartRig(nextId);
      scene.add(kartRig.group);
    };
    appliedRef.current.swapDriverFn = swapDriver;

    const resetDrive = () => {
      driveState = createInitialDriveState(0.015);
      appliedRef.current.needsPresetMove = true;
    };
    appliedRef.current.resetDriveFn = resetDrive;

    const applyMoodAll = (m: LightingMood) => {
      skyRig.applyMood(m, renderer);
      world.applyMood(m);
      const glow = LIGHTING_MOODS[m].crystalEmissive;
      for (const mat of track.emissiveMaterials) {
        if (mat.userData?.glowIntensity) {
          mat.userData.glowIntensity.value = glow;
        } else if (mat.color.getHex() === 0xffffff) {
          mat.emissiveIntensity = mat.map ? 0.35 : glow;
        } else {
          mat.emissiveIntensity = Math.min(1.5, glow * 1.4);
        }
      }
    };
    appliedRef.current.applyMoodFn = applyMoodAll;
    applyMoodAll(stateRef.current.lightingMood);

    // Pre-compile shaders once on GPU (skip on software WebGL to avoid stall)
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const trackMeta = getTrackMetadata();
    const totalLen = trackMeta.totalLengthMeters;

    // Camera preset targets derived from actual scene landmarks
    const presets: Record<Exclude<CameraMode, 'drive' | 'flythrough' | 'orbit'>, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
      overview: { pos: overviewCamPos, target: overviewTarget },
      overpass: { pos: world.anchors.overpassCamPos, target: world.anchors.overpassTarget },
      arch: {
        pos: world.anchors.archCamPos,
        target: world.anchors.archTarget,
      },
      waterfall: { pos: world.anchors.waterfallCamPos, target: world.anchors.waterfallTarget },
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
    const _kartPos = new THREE.Vector3();
    const _kartFwd = new THREE.Vector3();
    const _kartRight = new THREE.Vector3();
    const _kartLeft = new THREE.Vector3();
    const _kartUp = new THREE.Vector3();
    const _basisMat = new THREE.Matrix4();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(
        isSoftwareGl || detectMobileGpu() ? 1 : Math.min(window.devicePixelRatio, 1.5)
      );
    };
    window.addEventListener('resize', handleResize);

    // Subtle WASD/Arrow free-camera glide support when orbiting
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (
        stateRef.current.cameraMode === 'drive' &&
        (key === ' ' || key.startsWith('arrow'))
      ) {
        e.preventDefault();
      }
      keys.add(key);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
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
      const dt = Math.min(0.08, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;
      simTime += dt;

      const mode = stateRef.current.cameraMode;
      const playing = stateRef.current.isPlaying;

      // Consume scrub slider jumps immediately
      if (stateRef.current.scrubTarget !== null) {
        trackT = ((stateRef.current.scrubTarget % 1) + 1) % 1;
        stateRef.current.onScrubConsumed();
        stateRef.current.onProgress(trackT, trackT * totalLen);
        appliedRef.current.needsPresetMove = true;
      }

      // Advance animated sky, waterfalls, floating spires, cloud drift & crystal motes
      skyRig.update(simTime);
      world.update(simTime);

      // Gentle vertical pulse on anchor crystal spikes beneath track
      for (let i = 0; i < track.animatedCrystals.length; i++) {
        const obj = track.animatedCrystals[i];
        obj.position.y = Math.sin(simTime * 1.4 + i * 0.9) * 0.45;
      }

      // Compute combined keyboard + touch driving input when in drive mode
      const kThrottle = keys.has('w') || keys.has('arrowup') ? 1 : 0;
      const kBrake = keys.has('s') || keys.has('arrowdown') ? 1 : 0;
      const kLeft = keys.has('a') || keys.has('arrowleft') ? 1 : 0;
      const kRight = keys.has('d') || keys.has('arrowright') ? 1 : 0;
      const kDrift = keys.has(' ') || keys.has('shift');
      const touch = touchInputRef.current;

      const driveInput: DriveInput =
        mode === 'drive'
          ? {
              throttle: Math.max(kThrottle, touch.throttle),
              brake: Math.max(kBrake, touch.brake),
              steer: Math.max(-1, Math.min(1, kRight - kLeft + touch.steer)),
              drift: kDrift || touch.drift,
              brakeOrDrift: touch.brakeOrDrift,
            }
          : { throttle: 0, brake: 0, steer: 0, drift: false, brakeOrDrift: false };

      if (mode === 'drive') {
        driveState = stepDrivePhysics(driveState, driveInput, dt, totalLen);
      }

      // Place and orient the Voxel Kart strictly on the spline surface (visible in ALL views!)
      const kartFrame = sampleTrackAt(driveState.t);
      const visualSlip = driveState.driftDir !== 0 ? driveState.driftDir * 0.24 : 0;
      const totalYaw = driveState.headingOffset + visualSlip;
      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);

      _kartPos.set(
        kartFrame.position.x + kartFrame.binormal.x * driveState.lateral + kartFrame.normal.x * 0.04,
        kartFrame.position.y + kartFrame.binormal.y * driveState.lateral + kartFrame.normal.y * 0.04,
        kartFrame.position.z + kartFrame.binormal.z * driveState.lateral + kartFrame.normal.z * 0.04
      );
      _kartFwd
        .set(
          kartFrame.tangent.x * cosY + kartFrame.binormal.x * sinY,
          kartFrame.tangent.y * cosY + kartFrame.binormal.y * sinY,
          kartFrame.tangent.z * cosY + kartFrame.binormal.z * sinY
        )
        .normalize();
      _kartRight
        .set(
          kartFrame.binormal.x * cosY - kartFrame.tangent.x * sinY,
          kartFrame.binormal.y * cosY - kartFrame.tangent.y * sinY,
          kartFrame.binormal.z * cosY - kartFrame.tangent.z * sinY
        )
        .normalize();
      _kartUp.set(kartFrame.normal.x, kartFrame.normal.y, kartFrame.normal.z).normalize();
      // Local kart coords: +X = left (-right), +Y = up, +Z = forward
      _kartLeft.copy(_kartRight).negate();
      _basisMat.makeBasis(_kartLeft, _kartUp, _kartFwd);
      kartRig.group.position.copy(_kartPos);
      kartRig.group.quaternion.setFromRotationMatrix(_basisMat);

      kartRig.update({
        wheelSpin: driveState.wheelSpin,
        steerAngle: driveState.steerAngle,
        speedRatio: driveState.speed / 62,
        drifting: driveState.driftDir !== 0,
        boosting: driveState.boostTimer > 0,
        braking: driveInput.brake > 0.1 && driveState.speed > 1.5,
        wallHit: driveState.wallHitTimer > 0,
        time: simTime,
        dt,
      });

      controls.enabled = mode !== 'drive';
      if (mode === 'drive') {
        // Dynamic arcade chase camera positioned behind & slightly above the Fox kart
        const shakeAmt =
          (driveState.boostTimer > 0 ? 0.18 : 0) + (driveState.wallHitTimer > 0 ? 0.42 : 0);
        const shakeX = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
        const shakeY = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;

        const chaseBack = 10.2 + (driveState.boostTimer > 0 ? 1.4 : 0) + Math.max(0, driveState.speed) * 0.025;
        const chaseUp = 4.6;
        const lookAhead = 15.0;

        _desiredPos.set(
          _kartPos.x - _kartFwd.x * chaseBack + _kartUp.x * chaseUp + _kartRight.x * shakeX,
          _kartPos.y - _kartFwd.y * chaseBack + _kartUp.y * chaseUp + _kartUp.y * shakeY,
          _kartPos.z - _kartFwd.z * chaseBack + _kartUp.z * chaseUp + _kartRight.z * shakeX
        );
        _desiredTarget.set(
          _kartPos.x + _kartFwd.x * lookAhead + _kartUp.x * 1.9,
          _kartPos.y + _kartFwd.y * lookAhead + _kartUp.y * 1.9,
          _kartPos.z + _kartFwd.z * lookAhead + _kartUp.z * 1.9
        );

        if (appliedRef.current.needsPresetMove) {
          camera.position.copy(_desiredPos);
          controls.target.copy(_desiredTarget);
          appliedRef.current.needsPresetMove = false;
        } else {
          const posK = 1 - Math.exp(-8.5 * dt);
          const tgtK = 1 - Math.exp(-12.0 * dt);
          camera.position.lerp(_desiredPos, posK);
          controls.target.lerp(_desiredTarget, tgtK);
        }

        // Smooth horizon roll following track banking (~38%) for exhilaration without nausea
        _upVec
          .set(
            THREE.MathUtils.lerp(0, _kartUp.x, 0.38),
            THREE.MathUtils.lerp(1, _kartUp.y, 0.38),
            THREE.MathUtils.lerp(0, _kartUp.z, 0.38)
          )
          .normalize();
        camera.up.lerp(_upVec, 1 - Math.exp(-6.0 * dt)).normalize();

        // Speed-reactive FOV kick
        const baseFov = 54;
        const speedBonus = Math.min(8, Math.max(0, driveState.speed / 62) * 8);
        const boostBonus = driveState.boostTimer > 0 ? 6 : 0;
        const targetFov = baseFov + speedBonus + boostBonus;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-5.0 * dt));
          camera.updateProjectionMatrix();
        }
        // Keep OrbitControls silent while chasing (do not fire onUserOrbit)
        camera.lookAt(controls.target);

        if (now - lastDriveReportTime > 90) {
          lastDriveReportTime = now;
          const speedKmh = Math.round(Math.abs(driveState.speed) * 3.6);
          const boosting = driveState.boostTimer > 0;
          const drifting = driveState.driftDir !== 0;
          const chargeStep = Math.round(driveState.driftCharge * 20);
          const sig = `${speedKmh}|${driveState.lap}|${boosting ? 1 : 0}|${drifting ? 1 : 0}|${chargeStep}`;
          if (sig !== lastTelemetrySig) {
            lastTelemetrySig = sig;
            stateRef.current.onDriveTelemetry({
              speedKmh,
              lap: driveState.lap,
              driftCharge: driveState.driftCharge,
              boosting,
              drifting,
              t: driveState.t,
              distanceMeters: driveState.distanceDriven,
            });
          }
        }
      } else if (mode === 'flythrough') {
        if (playing) {
          // Comfortable scenic glide (~44 m/s -> full 2.2 km circuit in ~50 seconds)
          const speedMetersPerSec = 44;
          trackT = (trackT + (speedMetersPerSec * dt) / totalLen) % 1;
        }
        const fCam = sampleTrackAt(trackT);
        const fLook = sampleTrackAt((trackT + 0.017) % 1);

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
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      track.dispose();
      world.dispose();
      kartRig.dispose();
      skyRig.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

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
