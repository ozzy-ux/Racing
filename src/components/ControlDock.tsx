import { memo } from 'react';
import { ChevronDown, ChevronUp, Compass, Pause, Play, Warehouse } from 'lucide-react';
import { CameraMode } from '../scene/SkyTrackViewport';
import { ArenaId } from '../scene/trackMath';

interface ControlDockProps {
  arenaId: ArenaId;
  cameraMode: CameraMode;
  isPlaying: boolean;
  autoTour: boolean;
  progressT: number;
  distanceMeters: number;
  totalLengthMeters: number;
  collapsed: boolean;
  onArenaChange: (arena: ArenaId) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onTogglePlay: () => void;
  onToggleAutoTour: () => void;
  onOpenGarage: () => void;
  onScrub: (t: number) => void;
  onToggleCollapsed: () => void;
}

function getCameraItems(arenaId: ArenaId): Array<{ id: CameraMode; label: string }> {
  return [
    { id: 'drive', label: 'Drive' },
    { id: 'overview', label: 'Overview' },
    { id: 'flythrough', label: 'Flythrough' },
    { id: 'overpass', label: arenaId === 'canyon' ? 'Helix' : arenaId === 'granite' ? 'Split' : arenaId === 'sanctum' ? 'Aqueduct' : 'Overpass' },
    { id: 'arch', label: arenaId === 'canyon' ? 'Switch' : arenaId === 'granite' ? 'Switch' : arenaId === 'sanctum' ? 'Ridge' : 'Arch' },
    { id: 'waterfall', label: arenaId === 'canyon' ? 'Hairpin' : arenaId === 'granite' ? 'Plunge' : arenaId === 'sanctum' ? 'Lagoon' : 'Waterfall' },
  ];
}

export const ControlDock = memo(function ControlDock({
  arenaId,
  cameraMode,
  isPlaying,
  autoTour,
  progressT,
  distanceMeters,
  totalLengthMeters,
  collapsed,
  onArenaChange,
  onCameraModeChange,
  onTogglePlay,
  onToggleAutoTour,
  onOpenGarage,
  onScrub,
  onToggleCollapsed,
}: ControlDockProps) {
  const showScrubber = cameraMode === 'flythrough';
  const cameraItems = getCameraItems(arenaId);

  return (
    <div
      className={`pointer-events-none fixed left-1/2 z-20 flex w-full max-w-[min(980px,95vw)] -translate-x-1/2 flex-col items-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        collapsed ? 'bottom-0 translate-y-[calc(100%-30px)]' : 'bottom-4 translate-y-0'
      }`}
    >
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Show controls' : 'Hide controls'}
        className="pointer-events-auto flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/14 bg-[#0b1224]/90 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#13203d] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 whitespace-nowrap shrink-0"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      <div
        role="toolbar"
        aria-label="Scene camera controls"
        className="pointer-events-auto flex w-full flex-col gap-2.5 rounded-xl border border-white/14 bg-[#0b1224]/90 px-3.5 py-2.5 shadow-2xl shadow-black/50"
      >
        <div className="flex flex-nowrap items-center justify-between gap-x-3 overflow-x-auto">
          <div
            role="group"
            aria-label="Camera views"
            className="flex shrink-0 items-center gap-1"
          >
            {cameraItems.map((item) => {
              const active = cameraMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onCameraModeChange(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                    active
                      ? 'bg-cyan-400 text-[#071022]'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Track arena"
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-white/12 bg-white/[0.04] p-0.5"
          >
            {(['aether', 'canyon', 'granite', 'sanctum'] as const).map((id) => {
              const active = arenaId === id;
              const activeCls =
                id === 'canyon'
                  ? 'bg-amber-400 text-[#071022]'
                  : id === 'granite'
                    ? 'bg-orange-400 text-[#071022]'
                    : id === 'sanctum'
                      ? 'bg-teal-400 text-[#071022]'
                      : 'bg-cyan-400 text-[#071022]';
              const label =
                id === 'canyon' ? 'Canyon' : id === 'granite' ? 'Pass' : id === 'sanctum' ? 'Sanctum' : 'Aether';
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onArenaChange(id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${
                    active ? activeCls : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={autoTour}
              onClick={onToggleAutoTour}
              title="Cycle scenic camera views automatically"
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                autoTour
                  ? 'bg-amber-400 text-[#071022]'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tour</span>
            </button>

            <button
              type="button"
              onClick={onOpenGarage}
              title="Open Vehicle Garage (G)"
              className="flex items-center gap-1.5 rounded-md border border-cyan-400/35 bg-cyan-400/12 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-400/22 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              <Warehouse className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Garage</span>
            </button>
          </div>
        </div>

        {showScrubber && (
          <div className="flex items-center gap-3 border-t border-white/10 pt-2">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause flythrough' : 'Play flythrough'}
              aria-pressed={isPlaying}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-slate-100 transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 shrink-0"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <input
              type="range"
              aria-label="Track position"
              min={0}
              max={1}
              step={0.001}
              value={progressT}
              onChange={(e) => onScrub(parseFloat(e.target.value))}
              className="track-scrubber flex-1"
            />

            <span className="font-mono-tabular text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              {Math.round(distanceMeters).toLocaleString()} m / {Math.round(totalLengthMeters).toLocaleString()} m
            </span>
          </div>
        )}
      </div>
    </div>
  );
});
