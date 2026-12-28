import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Warehouse,
  Wind,
  X,
} from 'lucide-react';
import {
  createAnyKartRig,
  DRIFT_VEHICLES,
  ExtendedKartRig,
  getDriftVehicleMeta,
  getSwatchesForVehicle,
  getVehicleDriftRating,
  getVehicleHandling,
  getVehicleLaunchRating,
  getVehicleSpeedRating,
  getVehicleWeightRating,
  isDriftVehicleId,
} from '../scene/driftVehicles';
import { VOXEL_ANIMALS } from '../scene/voxelCharacters';

type GarageTab = 'all' | 'track' | 'garage' | 'classic';

interface GarageModalProps {
  equippedId: string;
  paintByVehicle: Record<string, string>;
  onChangePaint: (vehicleId: string, hex: string) => void;
  onEquip: (vehicleId: string) => void;
  onClose: () => void;
}

interface GarageListItem {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  archetype: string;
  colorHex: string;
  isDrift: boolean;
  onTrackDefault: boolean;
  stats: { speed: number; launch: number; drift: number; weight: number };
}

const CAMERA_ANGLES: Array<{
  key: string;
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}> = [
  { key: 'hero', label: 'Hero', pos: [6.2, 3.2, 6.8], target: [0, 0.9, 0] },
  { key: 'rear', label: 'Rear', pos: [-5.8, 2.9, -6.5], target: [0, 0.9, 0] },
  { key: 'side', label: 'Side', pos: [8.4, 1.85, 0], target: [0, 0.9, 0] },
  { key: 'front', label: 'Front', pos: [0, 1.8, 8.0], target: [0, 0.85, 0] },
  { key: 'top', label: 'Top', pos: [0.05, 9.8, 1.2], target: [0, 0.6, 0] },
];

const hexColor = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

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

function createShowroomFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
    g.addColorStop(0, '#1c2a44');
    g.addColorStop(0.55, '#121b2e');
    g.addColorStop(1, '#090e1c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric turntable rings
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.14)';
    ctx.lineWidth = 2;
    for (const r of [90, 145, 200]) {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle cross-hair grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function GarageModal({
  equippedId,
  paintByVehicle,
  onChangePaint,
  onEquip,
  onClose,
}: GarageModalProps) {
  const [activeTab, setActiveTab] = useState<GarageTab>('all');
  const [selectedId, setSelectedId] = useState<string>(equippedId);
  const [autoSpin, setAutoSpin] = useState(true);
  const [driftPose, setDriftPose] = useState(true);
  const [activeAngle, setActiveAngle] = useState<string>('hero');

  const mountRef = useRef<HTMLDivElement | null>(null);
  const previewApiRef = useRef<{
    loadVehicle: (id: string, paintHex?: string) => void;
    setPaint: (hex: string) => void;
    setCameraPreset: (key: string) => void;
  } | null>(null);
  const stateRef = useRef({
    selectedId,
    paintHex: undefined as string | undefined,
    autoSpin,
    driftPose,
  });

  const selectedDriftMeta = getDriftVehicleMeta(selectedId);
  const currentPaintHex = selectedDriftMeta
    ? paintByVehicle[selectedDriftMeta.id] || selectedDriftMeta.defaultPaintHex
    : undefined;

  stateRef.current.selectedId = selectedId;
  stateRef.current.paintHex = currentPaintHex;
  stateRef.current.autoSpin = autoSpin;
  stateRef.current.driftPose = driftPose;

  const items: GarageListItem[] = useMemo(() => {
    const buildRealStats = (id: string) => ({
      speed: getVehicleSpeedRating(id),
      launch: getVehicleLaunchRating(id),
      drift: getVehicleDriftRating(id),
      weight: getVehicleWeightRating(id),
    });

    const driftItems: GarageListItem[] = DRIFT_VEHICLES.map((v) => ({
      id: v.id,
      name: v.name,
      subtitle: v.nameFa,
      badge: v.classLabel,
      archetype: getVehicleHandling(v.id).archetype,
      colorHex: paintByVehicle[v.id] || v.defaultPaintHex,
      isDrift: true,
      onTrackDefault: v.onTrackDefault,
      stats: buildRealStats(v.id),
    }));

    if (activeTab === 'track') {
      return driftItems.filter((v) => v.onTrackDefault);
    }
    if (activeTab === 'garage') {
      return driftItems.filter((v) => !v.onTrackDefault);
    }
    if (activeTab === 'classic') {
      return VOXEL_ANIMALS.map((a) => ({
        id: a.id,
        name: a.name,
        subtitle: 'Classic Voxel Kart',
        badge: 'Classic',
        archetype: getVehicleHandling(a.id).archetype,
        colorHex: hexColor(a.primaryColor),
        isDrift: false,
        onTrackDefault: false,
        stats: buildRealStats(a.id),
      }));
    }
    return driftItems;
  }, [activeTab, paintByVehicle]);

  const activeItem =
    items.find((i) => i.id === selectedId) ??
    (selectedDriftMeta
      ? {
          id: selectedDriftMeta.id,
          name: selectedDriftMeta.name,
          subtitle: selectedDriftMeta.nameFa,
          badge: selectedDriftMeta.classLabel,
          archetype: getVehicleHandling(selectedDriftMeta.id).archetype,
          colorHex: currentPaintHex || selectedDriftMeta.defaultPaintHex,
          isDrift: true,
          onTrackDefault: selectedDriftMeta.onTrackDefault,
          stats: {
            speed: getVehicleSpeedRating(selectedDriftMeta.id),
            launch: getVehicleLaunchRating(selectedDriftMeta.id),
            drift: getVehicleDriftRating(selectedDriftMeta.id),
            weight: getVehicleWeightRating(selectedDriftMeta.id),
          },
        }
      : {
          id: selectedId,
          name: VOXEL_ANIMALS.find((a) => a.id === selectedId)?.name ?? 'Racer',
          subtitle: 'Classic Voxel Kart',
          badge: 'Classic',
          archetype: getVehicleHandling(selectedId).archetype,
          colorHex: hexColor(VOXEL_ANIMALS.find((a) => a.id === selectedId)?.primaryColor ?? 0x3ba4e6),
          isDrift: false,
          onTrackDefault: false,
          stats: {
            speed: getVehicleSpeedRating(selectedId),
            launch: getVehicleLaunchRating(selectedId),
            drift: getVehicleDriftRating(selectedId),
            weight: getVehicleWeightRating(selectedId),
          },
        });

  const swatches = useMemo(
    () => (selectedDriftMeta ? getSwatchesForVehicle(selectedDriftMeta.defaultPaintHex) : []),
    [selectedDriftMeta]
  );

  // Keyboard navigation: Escape closes, Left/Right steps vehicles in the current list
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && items.length > 0) {
        const idx = items.findIndex((it) => it.id === selectedId);
        const next = items[(idx + 1) % items.length];
        setSelectedId(next.id);
      } else if (e.key === 'ArrowLeft' && items.length > 0) {
        const idx = items.findIndex((it) => it.id === selectedId);
        const prev = items[(idx - 1 + items.length) % items.length];
        setSelectedId(prev.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selectedId, onClose]);

  // Mount isolated 3D showroom renderer once while Garage is open
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 220);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1224);
    scene.fog = new THREE.Fog(0x0b1224, 18, 42);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.62;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 80);
    camera.position.set(...CAMERA_ANGLES[0].pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_ANGLES[0].target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.1;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 16;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.update();

    const hemi = new THREE.HemisphereLight(0xb8d4ff, 0x1b2438, 0.9);
    const key = new THREE.DirectionalLight(0xfff1d8, 2.0);
    key.position.set(7, 10, 6);
    const rim = new THREE.DirectionalLight(0x67e8f9, 1.15);
    rim.position.set(-7, 5, -7);
    const fill = new THREE.DirectionalLight(0xbfd4f5, 0.55);
    fill.position.set(-6, 3, 5);
    scene.add(hemi, key, rim, fill);

    const floorTex = createShowroomFloorTexture();
    floorTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
    const floorGeo = new THREE.CircleGeometry(14, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.42,
      metalness: 0.25,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    scene.add(floorMesh);

    const turntable = new THREE.Group();
    scene.add(turntable);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
    let activeRig: ExtendedKartRig | null = null;
    let activeLoadedId: string | null = null;
    let wheelSpin = 0;

    const loadVehicle = (id: string, paintHex?: string) => {
      if (activeLoadedId === id && activeRig) {
        if (paintHex) activeRig.setPaintColor?.(paintHex);
        return;
      }
      if (activeRig) {
        turntable.remove(activeRig.group);
        activeRig.dispose();
        activeRig = null;
      }
      const next = createAnyKartRig(id, { paintHex, maxAnisotropy });
      turntable.add(next.group);
      activeRig = next;
      activeLoadedId = id;
    };

    loadVehicle(stateRef.current.selectedId, stateRef.current.paintHex);

    const targetCamPos = new THREE.Vector3(...CAMERA_ANGLES[0].pos);
    const targetCamLook = new THREE.Vector3(...CAMERA_ANGLES[0].target);
    let camTransition = false;

    const onControlStart = () => {
      camTransition = false;
    };
    controls.addEventListener('start', onControlStart);

    previewApiRef.current = {
      loadVehicle,
      setPaint: (hex: string) => {
        activeRig?.setPaintColor?.(hex);
      },
      setCameraPreset: (keyName: string) => {
        const preset = CAMERA_ANGLES.find((a) => a.key === keyName) ?? CAMERA_ANGLES[0];
        targetCamPos.set(...preset.pos);
        targetCamLook.set(...preset.target);
        camTransition = true;
      },
    };

    let disposed = false;
    let resizeRaf = 0;
    let lastW = width;
    let lastH = height;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (disposed) return;
        const w = Math.max(container.clientWidth, 1);
        const h = Math.max(container.clientHeight, 1);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
    });
    ro.observe(container);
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
          const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (st === gl.UNSIGNALED) {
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

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;
      simTime += dt;

      if (stateRef.current.autoSpin && !isSoftwareGl) {
        turntable.rotation.y += dt * 0.42;
      }

      if (camTransition) {
        const k = isSoftwareGl ? 1 : 1 - Math.exp(-8 * dt);
        camera.position.lerp(targetCamPos, k);
        controls.target.lerp(targetCamLook, k);
        if (camera.position.distanceTo(targetCamPos) < 0.04) {
          camTransition = false;
        }
      }

      if (activeRig) {
        if (stateRef.current.driftPose) {
          wheelSpin += dt * 8.5;
        }
        activeRig.update({
          wheelSpin,
          steerAngle: stateRef.current.driftPose ? 0.36 : 0,
          speedRatio: stateRef.current.driftPose ? 0.72 : 0,
          drifting: stateRef.current.driftPose,
          driftCharge: stateRef.current.driftPose ? 0.3 : 0,
          driftSlip: stateRef.current.driftPose ? 0.24 : 0,
          boosting: false,
          braking: false,
          wallHit: false,
          time: simTime,
          dt,
        });
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      previewApiRef.current = null;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(resizeRaf);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      if (activeRig) {
        turntable.remove(activeRig.group);
        activeRig.dispose();
      }
      scene.environment = null;
      envTarget.dispose();
      floorTex.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Swap showroom vehicle when selection changes
  useEffect(() => {
    previewApiRef.current?.loadVehicle(selectedId, currentPaintHex);
  }, [selectedId]);

  // Repaint live without rebuilding when paint swatch changes
  useEffect(() => {
    if (currentPaintHex) {
      previewApiRef.current?.setPaint(currentPaintHex);
    }
  }, [currentPaintHex]);

  const handleStep = (dir: -1 | 1) => {
    if (items.length === 0) return;
    const idx = items.findIndex((it) => it.id === selectedId);
    const nextIdx = (idx + dir + items.length) % items.length;
    setSelectedId(items[nextIdx].id);
  };

  const isEquipped = selectedId === equippedId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vehicle Garage"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#060b18]/84 p-2 sm:p-5"
    >
      <div className="flex h-full max-h-[680px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/16 bg-[#0b1224] shadow-2xl shadow-black/75">
        {/* Header Bar */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-400/15 text-cyan-300">
              <Warehouse className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold leading-none text-white sm:text-lg">
                Garage
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                16 drift vehicles · 6 racing on track · 10 classic karts
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close garage"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/14 bg-white/5 text-slate-300 transition-colors hover:bg-white/12 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Main Split Layout */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left: Interactive 3D Showroom */}
          <div className="relative flex min-h-[240px] flex-1 flex-col bg-[#090f1f]">
            <div ref={mountRef} className="min-h-0 flex-1 cursor-grab active:cursor-grabbing" />

            {/* Vehicle Title Overlay */}
            <div className="pointer-events-none absolute left-4 top-3 flex flex-col">
              <div className="flex items-center gap-2">
                <span className="hud-text-shadow font-display text-lg font-bold text-white sm:text-xl">
                  {activeItem.name}
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                  {activeItem.badge}
                </span>
                {activeItem.onTrackDefault && (
                  <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    On Track
                  </span>
                )}
              </div>
              <span className="hud-text-shadow text-xs text-slate-300/90" dir="auto">
                {activeItem.subtitle}
              </span>
            </div>

            {/* Prev / Next quick arrows */}
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Previous vehicle"
              className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/14 bg-[#0b1224]/85 text-slate-200 transition-colors hover:bg-[#172647] hover:text-white"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Next vehicle"
              className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/14 bg-[#0b1224]/85 text-slate-200 transition-colors hover:bg-[#172647] hover:text-white"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* Showroom Controls Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0b1224]/92 px-3 py-2">
              <div className="flex items-center gap-1">
                {CAMERA_ANGLES.map((cam) => (
                  <button
                    key={cam.key}
                    type="button"
                    onClick={() => {
                      setActiveAngle(cam.key);
                      previewApiRef.current?.setCameraPreset(cam.key);
                    }}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      activeAngle === cam.key
                        ? 'bg-cyan-400 text-[#071022]'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={driftPose}
                  onClick={() => setDriftPose((p) => !p)}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    driftPose
                      ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                      : 'border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Wind className="h-3 w-3" aria-hidden="true" />
                  <span>Drift</span>
                </button>
                <button
                  type="button"
                  aria-pressed={autoSpin}
                  onClick={() => setAutoSpin((p) => !p)}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    autoSpin
                      ? 'border-cyan-300/60 bg-cyan-400/20 text-cyan-200'
                      : 'border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>Spin</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Catalog, Paint Swatches, Stats & Equip */}
          <div className="flex w-full shrink-0 flex-col border-t border-white/10 bg-[#0d152a] md:w-[340px] md:border-l md:border-t-0">
            {/* Filter Tabs */}
            <div className="grid grid-cols-4 gap-1 border-b border-white/10 p-2.5">
              {(
                [
                  { id: 'all', label: 'All 16' },
                  { id: 'track', label: 'Track 6' },
                  { id: 'garage', label: 'Stored 10' },
                  { id: 'classic', label: 'Classic' },
                ] as Array<{ id: GarageTab; label: string }>
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-cyan-400 text-[#071022]'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Vehicle Grid */}
            <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-1.5 overflow-y-auto p-2.5">
              {items.map((item) => {
                const isSelected = item.id === selectedId;
                const isRowEquipped = item.id === equippedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`relative flex flex-col gap-1 rounded-lg border p-2 text-left transition-colors ${
                      isSelected
                        ? 'border-cyan-300 bg-cyan-400/15'
                        : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25"
                        style={{ backgroundColor: item.colorHex }}
                        aria-hidden="true"
                      />
                      <span className="font-mono-tabular text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        {isRowEquipped ? 'ACTIVE' : item.onTrackDefault ? 'RACE' : item.badge}
                      </span>
                    </div>
                    <span className="truncate text-xs font-semibold text-white">{item.name}</span>
                    <span className="truncate text-[10px] text-slate-400" dir="auto">
                      {item.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Vehicle Paint & Stats Footer */}
            <div className="flex flex-col gap-2.5 border-t border-white/10 bg-[#0b1224] p-3">
              {/* Archetype label + real physics-derived Spec Bars */}
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-medium uppercase tracking-wider text-slate-400">
                  {activeItem.badge}
                </span>
                <span className="font-semibold tracking-wide text-cyan-300">
                  {activeItem.archetype}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]">
                {(
                  [
                    { label: 'Speed', val: activeItem.stats.speed, color: 'bg-cyan-400' },
                    { label: 'Launch', val: activeItem.stats.launch, color: 'bg-rose-400' },
                    { label: 'Drift', val: activeItem.stats.drift, color: 'bg-amber-400' },
                    { label: 'Weight', val: activeItem.stats.weight, color: 'bg-emerald-400' },
                  ] as const
                ).map((s) => (
                  <div key={s.label} className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>{s.label}</span>
                      <span className="font-mono-tabular text-slate-200">{s.val}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className={`h-full ${s.color}`} style={{ width: `${s.val}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Paint Swatches (Drift vehicles only) */}
              {isDriftVehicleId(selectedId) && swatches.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400">Paint</span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {swatches.map((sw) => {
                      const active =
                        (currentPaintHex || '').toLowerCase() === sw.hex.toLowerCase();
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.label}
                          aria-label={`Paint ${sw.label}`}
                          onClick={() => onChangePaint(selectedId, sw.hex)}
                          className={`h-5 w-5 rounded-full border transition-transform ${
                            active
                              ? 'scale-115 border-white ring-2 ring-cyan-300/70'
                              : 'border-white/30 hover:scale-110'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Equip CTA */}
              <button
                type="button"
                onClick={() => {
                  onEquip(selectedId);
                  onClose();
                }}
                className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 font-display text-sm font-bold uppercase tracking-wider transition-colors ${
                  isEquipped
                    ? 'bg-emerald-400 text-[#06131c] hover:bg-emerald-300'
                    : 'bg-cyan-400 text-[#071022] hover:bg-cyan-300'
                }`}
              >
                {isEquipped && <Check className="h-4 w-4" aria-hidden="true" />}
                <span>{isEquipped ? 'Back to Track' : 'Equip & Race'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
