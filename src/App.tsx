import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkyTrackViewport, CameraMode } from './scene/SkyTrackViewport';
import { LightingMood } from './scene/skyAndLighting';
import { getTrackMetadata } from './scene/trackMath';
import { ControlDock } from './components/ControlDock';

function readInitialCamera(): CameraMode {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('camera');
  if (
    param === 'overview' ||
    param === 'flythrough' ||
    param === 'overpass' ||
    param === 'arch' ||
    param === 'waterfall'
  ) {
    return param;
  }
  return 'overview';
}

function readInitialMood(): LightingMood {
  if (typeof window === 'undefined') return 'twilight';
  const param = new URLSearchParams(window.location.search).get('mood');
  if (param === 'twilight' || param === 'daybreak' || param === 'starlight') {
    return param;
  }
  return 'twilight';
}

const TOUR_ORDER: CameraMode[] = ['overview', 'overpass', 'arch', 'waterfall', 'flythrough'];

export default function App() {
  const trackMeta = useMemo(() => getTrackMetadata(), []);
  const [cameraMode, setCameraMode] = useState<CameraMode>(readInitialCamera);
  const [lightingMood, setLightingMood] = useState<LightingMood>(readInitialMood);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoTour, setAutoTour] = useState(false);
  const [progressT, setProgressT] = useState(0.015);
  const [distanceMeters, setDistanceMeters] = useState(0.015 * trackMeta.totalLengthMeters);
  const [scrubTarget, setScrubTarget] = useState<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  // Sync key state attributes to body for accessible/automated state checks
  useEffect(() => {
    document.body.dataset.cameraMode = cameraMode;
    document.body.dataset.lighting = lightingMood;
    document.body.dataset.trackLength = String(Math.round(trackMeta.totalLengthMeters));
  }, [cameraMode, lightingMood, trackMeta.totalLengthMeters]);

  // Keyboard shortcut 'H' to hide/show controls (Cinema Mode)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === ' ' && cameraMode === 'flythrough') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cameraMode]);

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

  const handleScrub = useCallback((t: number) => {
    setProgressT(t);
    setDistanceMeters(t * trackMeta.totalLengthMeters);
    setScrubTarget(t);
  }, [trackMeta.totalLengthMeters]);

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

  const kmLabel = (trackMeta.totalLengthMeters / 1000).toFixed(2);
  const elevLabel = Math.round(trackMeta.elevationSpanMeters);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090d1e]">
      {/* Isolated Full-Viewport 3D WebGL Canvas */}
      <SkyTrackViewport
        cameraMode={cameraMode}
        lightingMood={lightingMood}
        isPlaying={isPlaying}
        scrubTarget={scrubTarget}
        onUserOrbit={handleUserOrbit}
        onProgress={handleProgress}
        onScrubConsumed={handleScrubConsumed}
      />

      {/* Minimal Top-Left Display Title & Unboxed Track Specs */}
      <header className="pointer-events-none fixed left-6 top-5 z-10 max-w-sm">
        <h1 className="hud-text-shadow font-display text-2xl font-bold tracking-wide text-white sm:text-3xl">
          Aether Circuit
        </h1>
        <p className="hud-text-shadow mt-0.5 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-100/95">
          <span className="font-mono-tabular">{kmLabel} km</span>
          <span aria-hidden="true">·</span>
          <span>Voxel Sky Track</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{elevLabel}m elevation</span>
        </p>
      </header>

      {/* Subtle top-right orbit hint (desktop only, unobtrusive plain text) */}
      <p className="hud-text-shadow pointer-events-none fixed right-6 top-6 z-10 hidden text-[11px] font-medium text-slate-100/85 sm:block">
        Drag to orbit · Scroll to zoom · H to hide HUD
      </p>

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        cameraMode={cameraMode}
        lightingMood={lightingMood}
        isPlaying={isPlaying}
        autoTour={autoTour}
        progressT={progressT}
        distanceMeters={distanceMeters}
        totalLengthMeters={trackMeta.totalLengthMeters}
        collapsed={dockCollapsed}
        onCameraModeChange={handleCameraModeChange}
        onLightingMoodChange={setLightingMood}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onToggleAutoTour={handleToggleAutoTour}
        onScrub={handleScrub}
        onToggleCollapsed={() => setDockCollapsed((c) => !c)}
      />
    </main>
  );
}
