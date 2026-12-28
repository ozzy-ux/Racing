import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SkyTrackViewport, DriveTelemetry, PowerUpActions, CameraMode } from './scene/SkyTrackViewport';
import { ArenaId, getArenaDisplayName, getTrackMetadata, setActiveArena } from './scene/trackMath';
import { DriveInput } from './scene/drivePhysics';
import { ControlDock } from './components/ControlDock';
import { DriveHud } from './components/DriveHud';
import { GarageModal } from './components/GarageModal';
import { LandscapeGuard } from './components/LandscapeGuard';
import { DEFAULT_PLAYER_VEHICLE_ID, isValidRacerId } from './scene/driftVehicles';

function readInitialArena(): ArenaId {
  if (typeof window === 'undefined') return 'aether';
  const param = new URLSearchParams(window.location.search).get('arena');
  if (param === 'canyon' || param === 'aether' || param === 'granite' || param === 'sanctum') return param;
  try {
    const stored = window.localStorage.getItem('aether_circuit_arena_id');
    if (stored === 'canyon' || stored === 'aether' || stored === 'granite' || stored === 'sanctum') return stored;
  } catch {
    // Ignore storage errors
  }
  return 'aether';
}

function readInitialCamera(): CameraMode {
  if (typeof window === 'undefined') return 'drive';
  const param = new URLSearchParams(window.location.search).get('camera');
  if (
    param === 'drive' ||
    param === 'overview' ||
    param === 'flythrough' ||
    param === 'overpass' ||
    param === 'arch' ||
    param === 'waterfall'
  ) {
    return param;
  }
  return 'drive';
}

function readInitialDriver(): string {
  if (typeof window === 'undefined') return DEFAULT_PLAYER_VEHICLE_ID;
  const param = new URLSearchParams(window.location.search).get('driver');
  if (param && isValidRacerId(param)) return param;
  try {
    const stored = window.localStorage.getItem('aether_circuit_driver_id');
    if (stored && isValidRacerId(stored)) return stored;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PLAYER_VEHICLE_ID;
}

function readInitialPaints(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem('aether_circuit_vehicle_paints');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

const TOUR_ORDER: CameraMode[] = ['overview', 'overpass', 'arch', 'waterfall', 'flythrough'];

const INITIAL_TELEMETRY: DriveTelemetry = {
  speedKmh: 0,
  lap: 1,
  totalLaps: 3,
  raceFinished: false,
  totalRaceTimeMs: 0,
  driftCharge: 0,
  boosting: false,
  drifting: false,
  t: 0.015,
  distanceMeters: 0,
  lapTimeMs: 0,
  bestLapTimeMs: null,
  lastLapTimeMs: null,
  lapDeltaMs: null,
  position: 8,
  totalRacers: 8,
  hp: 5,
  maxHp: 5,
  shieldActive: false,
  inventory: [],
  inventoryCharges: [],
  selectedSlot: 0,
  eventToast: null,
  countdownStep: null,
  screenFlash: null,
  flashId: 0,
  shuntLocked: false,
  rivals: [],
  standings: [],
};

export default function App() {
  const [arenaId, setArenaId] = useState<ArenaId>(() => {
    const initial = readInitialArena();
    setActiveArena(initial);
    return initial;
  });
  setActiveArena(arenaId);
  const trackMeta = useMemo(() => getTrackMetadata(arenaId), [arenaId]);
  const [cameraMode, setCameraMode] = useState<CameraMode>(readInitialCamera);
  const [driverId, setDriverId] = useState<string>(readInitialDriver);
  const [paintByVehicle, setPaintByVehicle] = useState<Record<string, string>>(readInitialPaints);
  const [garageOpen, setGarageOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoTour, setAutoTour] = useState(false);
  const [progressT, setProgressT] = useState(0.015);
  const [distanceMeters, setDistanceMeters] = useState(0.015 * trackMeta.totalLengthMeters);
  const [scrubTarget, setScrubTarget] = useState<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerHeight < 520
  );
  const [resetCounter, setResetCounter] = useState(0);
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('aether_circuit_muted') === '1';
    } catch {
      return false;
    }
  });
  const [telemetry, setTelemetry] = useState<DriveTelemetry>(INITIAL_TELEMETRY);

  const handleSelectArena = useCallback((nextArena: ArenaId) => {
    setActiveArena(nextArena);
    setArenaId(nextArena);
    setTelemetry(INITIAL_TELEMETRY);
    setProgressT(0.015);
    setDistanceMeters(0.015 * getTrackMetadata(nextArena).totalLengthMeters);
    setScrubTarget(null);
    try {
      window.localStorage.setItem('aether_circuit_arena_id', nextArena);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleSelectDriver = useCallback((id: string) => {
    setDriverId(id);
    try {
      window.localStorage.setItem('aether_circuit_driver_id', id);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleChangePaint = useCallback((vehicleId: string, hex: string) => {
    setPaintByVehicle((prev) => {
      const next = { ...prev, [vehicleId]: hex };
      try {
        window.localStorage.setItem('aether_circuit_vehicle_paints', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleOpenGarage = useCallback(() => setGarageOpen(true), []);
  const handleCloseGarage = useCallback(() => setGarageOpen(false), []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aether_circuit_muted', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // Keep short mobile landscape viewports clear by auto-collapsing the dock on resize
  useEffect(() => {
    const onResize = () => {
      if (window.innerHeight < 520) {
        setDockCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const touchInputRef = useRef<DriveInput>({
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
  });
  const powerUpActionRef = useRef<PowerUpActions | null>(null);

  // Sync key state attributes to body for accessible/automated state checks
  useEffect(() => {
    document.body.dataset.arena = arenaId;
    document.body.dataset.cameraMode = cameraMode;
    document.body.dataset.driver = driverId;
    document.body.dataset.trackLength = String(Math.round(trackMeta.totalLengthMeters));
  }, [arenaId, cameraMode, driverId, trackMeta.totalLengthMeters]);

  const handleReset = useCallback(() => {
    setResetCounter((c) => c + 1);
  }, []);

  // Keyboard shortcuts: 'G' garage, 'H' hide HUD, 'R' reset kart in Drive mode, 'Space' pause in flythrough
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === 'g') {
        setGarageOpen((prev) => !prev);
      } else if (garageOpen) {
        return;
      } else if (key === 'h') {
        setDockCollapsed((prev) => !prev);
      } else if (key === 'r' && cameraMode === 'drive') {
        handleReset();
      } else if (key === ' ' && cameraMode === 'flythrough') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cameraMode, garageOpen, handleReset]);

  // Auto Tour scenic cycling (~7.5s per vista, 11s for flythrough)
  useEffect(() => {
    if (!autoTour) return;
    const delayMs = cameraMode === 'flythrough' ? 11000 : 7500;
    const timer = window.setTimeout(() => {
      setCameraMode((current) => {
        const idx = TOUR_ORDER.indexOf(current);
        const next = TOUR_ORDER[(idx + 1) % TOUR_ORDER.length];
        if (next === 'flythrough') {
          setIsPlaying(true);
        }
        return next;
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoTour, cameraMode]);

  const handleUserOrbit = useCallback(() => {
    setAutoTour(false);
    setCameraMode('orbit');
  }, []);

  const handleProgress = useCallback((t: number, meters: number) => {
    setProgressT(t);
    setDistanceMeters(meters);
  }, []);

  const handleScrub = useCallback(
    (t: number) => {
      setProgressT(t);
      setDistanceMeters(t * trackMeta.totalLengthMeters);
      setScrubTarget(t);
    },
    [trackMeta.totalLengthMeters]
  );

  const handleScrubConsumed = useCallback(() => {
    setScrubTarget(null);
  }, []);

  const handleCameraModeChange = useCallback((mode: CameraMode) => {
    setAutoTour(false);
    setCameraMode(mode);
    if (mode === 'flythrough') {
      setIsPlaying(true);
    }
  }, []);

  const handleToggleAutoTour = useCallback(() => {
    setAutoTour((prev) => {
      const next = !prev;
      if (next) {
        setIsPlaying(true);
      }
      return next;
    });
  }, []);

  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);
  const handleToggleCollapsed = useCallback(() => setDockCollapsed((c) => !c), []);

  const kmLabel = (trackMeta.totalLengthMeters / 1000).toFixed(2);
  const elevLabel = Math.round(trackMeta.elevationSpanMeters);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090d1e]">
      {/* Isolated Full-Viewport 3D WebGL Canvas */}
      <SkyTrackViewport
        arenaId={arenaId}
        cameraMode={cameraMode}
        driverId={driverId}
        paintColor={paintByVehicle[driverId]}
        garageOpen={garageOpen}
        isPlaying={isPlaying}
        scrubTarget={scrubTarget}
        touchInputRef={touchInputRef}
        powerUpActionRef={powerUpActionRef}
        resetCounter={resetCounter}
        muted={muted}
        onUserOrbit={handleUserOrbit}
        onProgress={handleProgress}
        onDriveTelemetry={setTelemetry}
        onScrubConsumed={handleScrubConsumed}
      />

      {/* Minimal Top-Left Display Title & Unboxed Track Specs */}
      <header className="pointer-events-none fixed left-4 top-4 z-10 max-w-sm pl-[env(safe-area-inset-left,0px)] sm:left-6 sm:top-5">
        <h1 className="hud-text-shadow font-display text-xl font-bold tracking-wide text-white sm:text-3xl">
          {getArenaDisplayName(arenaId)}
        </h1>
        <p className="hud-text-shadow mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-100/95 sm:gap-2 sm:text-xs">
          <span className="font-mono-tabular">{kmLabel} km</span>
          <span aria-hidden="true">·</span>
          <span>
            {arenaId === 'canyon'
              ? 'Road Preview'
              : arenaId === 'granite'
                ? 'Golden-Hour Mountain Pass'
                : arenaId === 'sanctum'
                  ? 'Sunlit Temple Sanctuary'
                  : 'Low-Poly Sky Circuit'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{elevLabel}m elevation</span>
        </p>
      </header>

      {/* Subtle top-right orbit hint when in scenic views */}
      {cameraMode !== 'drive' && (
        <p className="hud-text-shadow pointer-events-none fixed right-6 top-6 z-10 hidden text-[11px] font-medium text-slate-100/85 sm:block">
          Drag to orbit · Scroll to zoom · G garage · H to hide HUD
        </p>
      )}

      {/* Driving HUD (Speedometer, Garage Button, Touch Controls, Reset) */}
      {cameraMode === 'drive' && (
        <DriveHud
          arenaId={arenaId}
          telemetry={telemetry}
          driverId={driverId}
          paintColor={paintByVehicle[driverId]}
          muted={muted}
          touchInputRef={touchInputRef}
          powerUpActionRef={powerUpActionRef}
          onOpenGarage={handleOpenGarage}
          onToggleMute={handleToggleMute}
          onReset={handleReset}
        />
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        arenaId={arenaId}
        cameraMode={cameraMode}
        isPlaying={isPlaying}
        autoTour={autoTour}
        progressT={progressT}
        distanceMeters={distanceMeters}
        totalLengthMeters={trackMeta.totalLengthMeters}
        collapsed={dockCollapsed}
        onArenaChange={handleSelectArena}
        onCameraModeChange={handleCameraModeChange}
        onTogglePlay={handleTogglePlay}
        onToggleAutoTour={handleToggleAutoTour}
        onOpenGarage={handleOpenGarage}
        onScrub={handleScrub}
        onToggleCollapsed={handleToggleCollapsed}
      />

      {/* Interactive 3D Vehicle Garage (all 16 drift cars + 10 classic voxel karts) */}
      {garageOpen && (
        <GarageModal
          equippedId={driverId}
          paintByVehicle={paintByVehicle}
          onChangePaint={handleChangePaint}
          onEquip={handleSelectDriver}
          onClose={handleCloseGarage}
        />
      )}

      {/* Landscape orientation auto-lock + rotate-phone fallback */}
      <LandscapeGuard />
    </main>
  );
}
