import { useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import { ChevronLeft, ChevronRight, Flame, RotateCcw, Users } from 'lucide-react';
import { DriveTelemetry } from '../scene/SkyTrackViewport';
import { DriveInput } from '../scene/drivePhysics';
import { VOXEL_ANIMALS } from '../scene/voxelCharacters';

interface DriveHudProps {
  telemetry: DriveTelemetry;
  driverId: string;
  touchInputRef: MutableRefObject<DriveInput>;
  onSelectDriver: (id: string) => void;
  onReset: () => void;
}

const hexColor = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export function DriveHud({
  telemetry,
  driverId,
  touchInputRef,
  onSelectDriver,
  onReset,
}: DriveHudProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [held, setHeld] = useState({ left: false, right: false, gas: false, brakeDrift: false });

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    const check = () => setIsTouchDevice(Boolean(mq?.matches) || navigator.maxTouchPoints > 0);
    check();
    mq?.addEventListener?.('change', check);
    return () => mq?.removeEventListener?.('change', check);
  }, []);

  const currentDriver = VOXEL_ANIMALS.find((a) => a.id === driverId) ?? VOXEL_ANIMALS[0];

  const syncTouch = (next: typeof held) => {
    setHeld(next);
    touchInputRef.current.steer = (next.right ? 1 : 0) - (next.left ? 1 : 0);
    touchInputRef.current.throttle = next.gas ? 1 : 0;
    touchInputRef.current.brake = 0;
    touchInputRef.current.drift = false;
    touchInputRef.current.brakeOrDrift = next.brakeDrift;
  };

  const makePadHandlers = (key: keyof typeof held) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      syncTouch({ ...held, [key]: true });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      syncTouch({ ...held, [key]: false });
    },
    onPointerCancel: () => {
      syncTouch({ ...held, [key]: false });
    },
    onLostPointerCapture: () => {
      syncTouch({ ...held, [key]: false });
    },
  });

  // Clear touch input if component unmounts
  useEffect(() => {
    const ref = touchInputRef;
    return () => {
      ref.current.throttle = 0;
      ref.current.brake = 0;
      ref.current.steer = 0;
      ref.current.drift = false;
      ref.current.brakeOrDrift = false;
    };
  }, [touchInputRef]);

  const chargePct = Math.round(telemetry.driftCharge * 100);
  const chargeReady = telemetry.driftCharge >= 0.45;

  return (
    <>
      {/* Top-Right Compact Driver Switcher + Reset */}
      <div className="pointer-events-auto fixed right-4 top-4 z-20 flex items-center gap-2 sm:right-6 sm:top-5">
        <div className="relative">
          <button
            type="button"
            onClick={() => setPickerOpen((p) => !p)}
            aria-expanded={pickerOpen}
            aria-label="Choose driver character"
            className="flex items-center gap-2 rounded-lg border border-white/14 bg-[#0b1224]/90 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#13203d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            <span
              className="h-3 w-3 rounded-sm border border-white/25"
              style={{ backgroundColor: hexColor(currentDriver.primaryColor) }}
              aria-hidden="true"
            />
            <span>{currentDriver.name}</span>
            <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          </button>

          {pickerOpen && (
            <div
              role="listbox"
              aria-label="Voxel Zoo drivers"
              className="absolute right-0 top-full mt-2 grid w-[240px] grid-cols-2 gap-1 rounded-xl border border-white/14 bg-[#0b1224]/95 p-2 shadow-2xl shadow-black/60"
            >
              {VOXEL_ANIMALS.map((animal) => {
                const active = animal.id === driverId;
                return (
                  <button
                    key={animal.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelectDriver(animal.id);
                      setPickerOpen(false);
                    }}
                    className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-cyan-400 text-[#071022]'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-sm border border-black/25"
                      style={{ backgroundColor: hexColor(animal.primaryColor) }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{animal.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onReset}
          title="Reset to start line (R)"
          aria-label="Reset kart to start line"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/14 bg-[#0b1224]/90 text-slate-200 transition-colors hover:bg-[#13203d] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Compact Speedometer & Boost Bar (sits cleanly beside/above dock) */}
      <div
        className={`pointer-events-none fixed z-10 flex flex-col items-end ${
          isTouchDevice ? 'bottom-32 right-5' : 'bottom-20 right-5 sm:bottom-20 sm:right-6'
        }`}
      >
        <div className="flex flex-col items-end rounded-xl border border-white/14 bg-[#0b1224]/90 px-3.5 py-2 shadow-xl shadow-black/40">
          <div className="flex items-baseline gap-1.5">
            <span
              className={`font-mono-tabular text-3xl font-semibold leading-none tracking-tight sm:text-4xl ${
                telemetry.boosting ? 'text-cyan-300' : 'text-white'
              }`}
            >
              {telemetry.speedKmh}
            </span>
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              km/h
            </span>
          </div>

          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono-tabular text-[10px] font-semibold tracking-wider text-cyan-300/90">
              LAP {telemetry.lap}
            </span>
            {(telemetry.drifting || telemetry.boosting || chargePct > 0) && (
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/15">
                <div
                  className={`h-full transition-[width] duration-75 ${
                    telemetry.boosting
                      ? 'bg-cyan-300'
                      : chargeReady
                        ? 'bg-amber-400'
                        : 'bg-orange-400'
                  }`}
                  style={{ width: `${telemetry.boosting ? 100 : chargePct}%` }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Subtle desktop key hint */}
      {!isTouchDevice && (
        <p className="hud-text-shadow pointer-events-none fixed bottom-24 left-6 z-10 hidden text-[11px] font-medium text-slate-100/90 md:block">
          WASD / Arrows to drive · Space to drift-boost · R to reset
        </p>
      )}

      {/* Touch Driving Controls (auto-shown on coarse/touch screens) */}
      {isTouchDevice && (
        <>
          <div className="pointer-events-auto fixed bottom-5 left-4 z-20 flex items-center gap-2.5 pl-[env(safe-area-inset-left,0px)]">
            <button
              type="button"
              aria-label="Steer left"
              {...makePadHandlers('left')}
              className={`flex h-16 w-16 touch-none select-none items-center justify-center rounded-2xl border border-white/20 transition-colors ${
                held.left ? 'bg-cyan-400/90 text-[#071022]' : 'bg-[#0b1224]/82 text-white'
              }`}
            >
              <ChevronLeft className="h-8 w-8" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Steer right"
              {...makePadHandlers('right')}
              className={`flex h-16 w-16 touch-none select-none items-center justify-center rounded-2xl border border-white/20 transition-colors ${
                held.right ? 'bg-cyan-400/90 text-[#071022]' : 'bg-[#0b1224]/82 text-white'
              }`}
            >
              <ChevronRight className="h-8 w-8" aria-hidden="true" />
            </button>
          </div>

          <div className="pointer-events-auto fixed bottom-5 right-4 z-20 flex items-end gap-3 pr-[env(safe-area-inset-right,0px)]">
            <button
              type="button"
              aria-label="Brake or drift"
              {...makePadHandlers('brakeDrift')}
              className={`flex h-20 w-24 touch-none select-none flex-col items-center justify-center rounded-2xl border transition-colors ${
                held.brakeDrift
                  ? telemetry.drifting
                    ? 'border-amber-300 bg-amber-400 text-[#071022]'
                    : 'border-rose-400 bg-rose-500 text-white'
                  : 'border-amber-300/35 bg-[#0b1224]/86 text-amber-200'
              }`}
            >
              <Flame className="mb-0.5 h-5 w-5" aria-hidden="true" />
              <span className="text-[11px] font-bold uppercase tracking-wide leading-tight">
                Brake / Drift
              </span>
            </button>
            <button
              type="button"
              aria-label="Accelerate"
              {...makePadHandlers('gas')}
              className={`flex h-24 w-24 touch-none select-none flex-col items-center justify-center rounded-2xl border transition-colors ${
                held.gas
                  ? 'border-cyan-200 bg-cyan-400 text-[#071022]'
                  : 'border-cyan-300/40 bg-[#0b1224]/88 text-cyan-300'
              }`}
            >
              <span className="text-base font-bold uppercase tracking-wider">Gas</span>
            </button>
          </div>
        </>
      )}
    </>
  );
}
