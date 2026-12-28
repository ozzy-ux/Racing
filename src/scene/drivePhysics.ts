import {
  getActiveBoostPads,
  getActiveTrackGap,
  getInnerWallSideAt,
  getLateralBounds,
  getTrackSplitProfileAt,
  getTrackSurfaceOffsetAt,
  isGravelShoulderAt,
  isInTrackGap,
  isSanctumGuardedWallAt,
  sampleTrackAt,
  TRACK_WIDTH,
} from './trackMath';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  drift: boolean;
  brakeOrDrift?: boolean; // smart single pedal: drifts when steering at speed, otherwise brakes/reverses
}

export interface DriveState {
  t: number; // normalized [0, 1) around closed loop
  lateral: number; // signed offset across road deck (m), + = right (+binormal)
  headingOffset: number; // yaw relative to track tangent (rad), + = turned right
  speed: number; // forward speed (m/s), negative = reverse
  steerAngle: number; // smoothed visual front wheel steer angle (rad)
  driftDir: -1 | 0 | 1; // active drift direction
  driftCharge: number; // 0..1 charge meter (Tier 1 >= 0.45, Tier 2 >= 0.85)
  boostTimer: number; // seconds of active boost remaining
  wallHitTimer: number; // seconds of wall-scrape feedback remaining
  wheelSpin: number; // accumulated wheel rotation angle (rad)
  distanceDriven: number; // total meters traveled forward
  lap: number; // current lap (1-indexed)
  lapProgress: number; // total continuous laps since spawn
  boostPadCooldown?: number; // seconds before another pad trigger can fire
  padHitCounter?: number; // increments each time kart hits a boost pad (for VFX pulse)
  fellOff?: boolean; // true once kart drives past the open road edge
  driftSlip?: number; // smoothed chassis slip angle (rad), kicks tail out during drift
  driftHopTimer?: number; // seconds remaining on drift entry hop animation
  turboReleaseCounter?: number; // increments on drift mini/super-turbo release
  lastBoostTier?: 0 | 1 | 2; // 1 = mini-turbo, 2 = super-turbo
  airHeight?: number; // vertical height above track surface (m)
  airVelY?: number; // vertical velocity relative to track normal (m/s)
  airborne?: boolean; // true while flying off the skybridge jump
  jumpLaunchCounter?: number; // increments each time kart launches off ramp
  jumpLandCounter?: number; // increments each time kart touches down from flight
  onGravel?: boolean; // true while grounded tires ride Granite Pass's sandy gravel shoulder
}

export const DRIVE_CONSTANTS = {
  START_T: 0.015,
  FINISH_T: 0.04, // aligned with Start/Finish Citadel Gate & checkered line decal
  MAX_LATERAL: TRACK_WIDTH * 0.5 - 1.75, // nominal reference (~9.25 m); actual limit uses local frame.width
  FALL_OFF_LATERAL: TRACK_WIDTH * 0.5 + 0.85, // nominal reference (~11.85 m); actual limit uses local frame.width
  MAX_SPEED: 62, // ~223 km/h arcade cruise
  BOOST_MAX_SPEED: 82, // ~295 km/h mini-turbo
  SUPER_BOOST_MAX_SPEED: 88, // ~317 km/h super-turbo (Tier 2 drift release)
  MAX_REVERSE_SPEED: -18,
  ACCEL: 34,
  BRAKE_DECEL: 52,
  REVERSE_ACCEL: 22,
  COAST_DRAG: 12,
  MAX_STEER_ANGLE: 0.46,
  HEADING_LIMIT: 0.92, // keeps kart pointing down track without awkward backwards spins
  WHEEL_RADIUS: 0.3625, // KART_SCALE (0.145) * tire radius (2.5)
  DRIFT_TIER1_CHARGE: 0.45,
  DRIFT_TIER2_CHARGE: 0.85,
  DRIFT_TIER1_BOOST: 0.95,
  DRIFT_TIER2_BOOST: 1.65,
  DRIFT_HOP_DURATION: 0.22,
  JUMP_GRAVITY: 52,
} as const;

export interface VehicleHandlingProfile {
  /** Multiplier on cruise max speed */
  maxSpeedScale: number;
  /** Multiplier on boost and super-boost top speed */
  boostSpeedScale: number;
  /** Multiplier on initial launch acceleration */
  accelScale: number;
  /** Pull curve shape: negative = snappy launch that tapers early; positive = heavy start that builds steam at speed */
  topEndPull: number;
  /** Multiplier on braking deceleration */
  brakeScale: number;
  /** Multiplier on steering turn authority */
  turnRateScale: number;
  /** Multiplier on drift charge speed toward mini/super-turbo */
  driftChargeScale: number;
  /** Multiplier on chassis drift slip angle (how wide the tail swings) */
  driftSlipScale: number;
  /** Multiplier on speed scrub while drifting (lower = holds speed better sideways) */
  driftDragScale: number;
  /** Multiplier on gravel shoulder speed scrub (lower = handles dirt better) */
  gravelDragScale: number;
  /** Bump mass used in car-to-car collisions */
  mass: number;
  /** Multiplier on knockback velocity received from weapons and Barge shockwaves */
  knockbackTakenScale: number;
  /** Fraction of speed retained when hit by a weapon (baseline ~0.46 player / 0.58 AI) */
  hitSlowRetention: number;
  /** Short UI archetype label describing how the vehicle drives */
  archetype: string;
}

export const DEFAULT_HANDLING_PROFILE: VehicleHandlingProfile = {
  maxSpeedScale: 1.0,
  boostSpeedScale: 1.0,
  accelScale: 1.0,
  topEndPull: 0,
  brakeScale: 1.0,
  turnRateScale: 1.0,
  driftChargeScale: 1.0,
  driftSlipScale: 1.0,
  driftDragScale: 1.0,
  gravelDragScale: 1.0,
  mass: 1.0,
  knockbackTakenScale: 1.0,
  hitSlowRetention: 1.0,
  archetype: 'Balanced',
};

export type DriftTier = 0 | 1 | 2;

export function getDriftTier(driftCharge: number): DriftTier {
  if (driftCharge >= DRIVE_CONSTANTS.DRIFT_TIER2_CHARGE) return 2;
  if (driftCharge >= DRIVE_CONSTANTS.DRIFT_TIER1_CHARGE) return 1;
  return 0;
}

export function createInitialDriveState(startT: number = DRIVE_CONSTANTS.START_T): DriveState {
  return {
    t: ((startT % 1) + 1) % 1,
    lateral: 0,
    headingOffset: 0,
    speed: 0,
    steerAngle: 0,
    driftDir: 0,
    driftCharge: 0,
    boostTimer: 0,
    wallHitTimer: 0,
    wheelSpin: 0,
    distanceDriven: 0,
    lap: 1,
    lapProgress: 0,
    boostPadCooldown: 0,
    padHitCounter: 0,
    fellOff: false,
    driftSlip: 0,
    driftHopTimer: 0,
    turboReleaseCounter: 0,
    lastBoostTier: 0,
    airHeight: 0,
    airVelY: 0,
    airborne: false,
    jumpLaunchCounter: 0,
    jumpLandCounter: 0,
    onGravel: false,
  };
}

export function stepDrivePhysics(
  state: DriveState,
  input: DriveInput,
  dtRaw: number,
  totalLengthMeters: number,
  handling: VehicleHandlingProfile = DEFAULT_HANDLING_PROFILE
): DriveState {
  const dt = Math.min(0.05, Math.max(0.001, dtRaw));
  const frame = sampleTrackAt(state.t);

  const throttle = Math.max(0, Math.min(1, input.throttle));
  const steer = Math.max(-1, Math.min(1, input.steer));
  const dualActive = Boolean(input.brakeOrDrift);
  const canStartDrift = state.speed > 20 && Math.abs(steer) > 0.15;
  const dualWantsDrift = dualActive && (state.driftDir !== 0 || canStartDrift);
  const wantDrift = input.drift || dualWantsDrift;
  const brake = Math.max(
    0,
    Math.min(1, Math.max(input.brake, dualActive && !dualWantsDrift ? 1 : 0))
  );

  let {
    t,
    lateral,
    headingOffset,
    speed,
    steerAngle,
    driftDir,
    driftCharge,
    boostTimer,
    wallHitTimer,
    wheelSpin,
    distanceDriven,
    lap,
    lapProgress,
  } = state;

  let boostPadCooldown = state.boostPadCooldown ?? 0;
  let padHitCounter = state.padHitCounter ?? 0;
  let driftSlip = state.driftSlip ?? 0;
  let driftHopTimer = state.driftHopTimer ?? 0;
  let turboReleaseCounter = state.turboReleaseCounter ?? 0;
  let lastBoostTier: DriftTier = state.lastBoostTier ?? 0;
  let airHeight = state.airHeight ?? 0;
  let airVelY = state.airVelY ?? 0;
  let airborne = state.airborne ?? false;
  let jumpLaunchCounter = state.jumpLaunchCounter ?? 0;
  let jumpLandCounter = state.jumpLandCounter ?? 0;

  // Timers
  if (boostTimer > 0) {
    boostTimer = Math.max(0, boostTimer - dt);
    if (boostTimer === 0) lastBoostTier = 0;
  }
  if (wallHitTimer > 0) wallHitTimer = Math.max(0, wallHitTimer - dt);
  if (boostPadCooldown > 0) boostPadCooldown = Math.max(0, boostPadCooldown - dt);
  if (driftHopTimer > 0) driftHopTimer = Math.max(0, driftHopTimer - dt);

  // Per-vehicle speed ceiling & launch-to-top-end acceleration personality
  const maxCruiseSpeed = DRIVE_CONSTANTS.MAX_SPEED * handling.maxSpeedScale;
  const maxBoostSpeed = DRIVE_CONSTANTS.BOOST_MAX_SPEED * handling.boostSpeedScale;
  const maxSuperBoostSpeed = DRIVE_CONSTANTS.SUPER_BOOST_MAX_SPEED * handling.boostSpeedScale;

  // Subtle slope resistance / downhill gravity bonus
  const slopeAccel = -frame.tangent.y * 9.5;
  const targetMaxSpeed =
    boostTimer > 0
      ? lastBoostTier === 2
        ? maxSuperBoostSpeed
        : maxBoostSpeed
      : maxCruiseSpeed;

  if (boostTimer > 0) {
    // Turbo boost punches toward boost speed
    const punchRate = (lastBoostTier === 2 ? 5.6 : 4.5) * (0.9 + handling.accelScale * 0.1);
    speed += (targetMaxSpeed - speed) * Math.min(1, dt * punchRate);
  } else if (brake > 0.01 && !wantDrift) {
    // Braking/reversing takes priority over gas when not actively drifting
    if (speed > 1.5) {
      speed -= DRIVE_CONSTANTS.BRAKE_DECEL * handling.brakeScale * brake * dt;
    } else {
      speed -= DRIVE_CONSTANTS.REVERSE_ACCEL * handling.brakeScale * brake * dt;
    }
  } else if (throttle > 0.01) {
    const r = Math.max(0, Math.min(1, speed / Math.max(1, maxCruiseSpeed)));
    const pull = handling.topEndPull;
    // Snappy cars (pull <= 0) jump off the line and taper sooner; heavy/momentum cars (pull > 0) build steam into top speed
    const linearDrop = Math.max(0.04, 0.32 - pull * 0.58);
    const accelShape = Math.max(0.45, 1 - r * linearDrop + r * r * pull * 0.42);
    speed += (DRIVE_CONSTANTS.ACCEL * handling.accelScale * throttle * accelShape + slopeAccel) * dt;
  } else {
    // Gentle coast drag (heavier vehicles roll slightly further off-throttle)
    const coastScale = 1 / Math.max(0.8, Math.min(1.25, handling.mass * 0.85 + 0.15));
    const drag = DRIVE_CONSTANTS.COAST_DRAG * coastScale * dt;
    if (Math.abs(speed) <= drag) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * drag;
    }
    speed += slopeAccel * 0.35 * dt;
  }

  // Clamp speed smoothly
  if (speed > targetMaxSpeed) {
    speed += (targetMaxSpeed - speed) * Math.min(1, dt * 3.0);
  }
  if (speed < DRIVE_CONSTANTS.MAX_REVERSE_SPEED) {
    speed = DRIVE_CONSTANTS.MAX_REVERSE_SPEED;
  }

  // Drift engagement, entry hop, sweeping slip & tiered mini/super-turbo charge
  const canDrift = speed > 20 && Math.abs(steer) > 0.15;
  if (wantDrift && (driftDir !== 0 || canDrift) && speed > 18) {
    if (driftDir === 0) {
      driftDir = steer >= 0 ? 1 : -1;
      driftHopTimer = DRIVE_CONSTANTS.DRIFT_HOP_DURATION;
    }
    // Steering into the drift charges fastest; neutral sweeps steadily; counter-steering holds line & slowly builds
    const alignedSteer = steer * driftDir; // -1 (counter) .. +1 (tighten)
    const chargeRate =
      alignedSteer > 0.05
        ? 0.68 + alignedSteer * 0.34
        : alignedSteer < -0.05
          ? Math.max(0.22, 0.44 + alignedSteer * 0.22)
          : 0.48;
    driftCharge = Math.min(1, driftCharge + chargeRate * handling.driftChargeScale * dt);

    // Light cornering drag so drifting keeps high-speed arcade momentum (drift specialists scrub less!)
    if (boostTimer <= 0) {
      const floorSpeed = throttle > 0.2 ? 22 : 18;
      speed = Math.max(floorSpeed, speed - 2.4 * handling.driftDragScale * dt);
    }
  } else {
    if (driftDir !== 0) {
      const tier = getDriftTier(driftCharge);
      if (tier === 2) {
        // Super-Turbo release!
        boostTimer = Math.max(boostTimer, DRIVE_CONSTANTS.DRIFT_TIER2_BOOST);
        speed = Math.max(speed, maxCruiseSpeed * 1.08);
        lastBoostTier = 2;
        turboReleaseCounter += 1;
      } else if (tier === 1) {
        // Mini-Turbo release!
        boostTimer = Math.max(boostTimer, DRIVE_CONSTANTS.DRIFT_TIER1_BOOST);
        speed = Math.max(speed, maxCruiseSpeed * 1.01);
        lastBoostTier = 1;
        turboReleaseCounter += 1;
      }
    }
    driftDir = 0;
    driftCharge = Math.max(0, driftCharge - dt * 2.8);
  }

  // Spring-smooth chassis slip angle so tail kicks out smoothly & settles cleanly on exit
  const alignedForSlip = driftDir !== 0 ? steer * driftDir : 0;
  const speedSlipScale = Math.min(1, Math.abs(speed) / 36);
  const targetSlip =
    driftDir !== 0
      ? driftDir * Math.max(0.14, 0.25 + alignedForSlip * 0.1) * speedSlipScale * handling.driftSlipScale
      : 0;
  const slipResponse = driftDir !== 0 ? 9.5 : 11.5;
  driftSlip += (targetSlip - driftSlip) * (1 - Math.exp(-slipResponse * dt));
  if (Math.abs(driftSlip) < 0.001 && driftDir === 0) driftSlip = 0;

  // Smooth visual wheel steer angle (counter-steered feel on drift look handled by chassis slip)
  const targetSteerAngle = steer * DRIVE_CONSTANTS.MAX_STEER_ANGLE;
  steerAngle += (targetSteerAngle - steerAngle) * Math.min(1, dt * 11);

  // Speed-sensitive steering (planted & composed at 220-317 km/h, sharper in tight bends & drifts)
  // Stays 100% manual — no auto-alignment when hands are off the wheel.
  const speedSign = speed >= -0.1 ? 1 : -1;
  const speedSteerFactor = Math.min(1, Math.abs(speed) / 14);
  const highSpeedRatio = Math.max(
    0,
    Math.min(1, (Math.abs(speed) - 18) / (DRIVE_CONSTANTS.SUPER_BOOST_MAX_SPEED - 18))
  );
  // Subtle exponential curve gives clean micro-corrections on straights while full lock still bites
  const curvedSteer = Math.sign(steer) * Math.pow(Math.abs(steer), 1.18);
  let turnInput = curvedSteer;
  let speedAuthority = 1 - highSpeedRatio * 0.36; // 1.0 low speed -> 0.64 at 317 km/h
  if (driftDir !== 0) {
    // Lower fixed bias + responsive steer lets you carve tight or feather wide near open sky edges
    turnInput = driftDir * 0.34 + curvedSteer * 1.06;
    // Drifting keeps higher cornering authority at top speed — rewarding skilled slides in fast bends
    speedAuthority = 1 - highSpeedRatio * 0.14;
  }

  // Lateral control reduced slightly in mid-air so jumps feel weighty & thrilling
  const steerAirScale = airborne ? 0.35 : 1.0;
  const turnRate =
    (driftDir !== 0 ? 1.54 : 1.32) *
    handling.turnRateScale *
    turnInput *
    speedSteerFactor *
    speedAuthority *
    speedSign *
    steerAirScale;
  headingOffset += turnRate * dt;

  // 100% manual steering: no auto-alignment toward the track tangent.
  // Track curvature naturally rotates the road under the kart, so going hands-off
  // on a curve carries you straight toward the outside edge (softened while airborne over the jump).
  headingOffset -= frame.curvature * speed * dt * (airborne ? 0.28 : 1.0);

  headingOffset = Math.max(
    -DRIVE_CONSTANTS.HEADING_LIMIT,
    Math.min(DRIVE_CONSTANTS.HEADING_LIMIT, headingOffset)
  );

  // Project motion onto track forward (ds) and lateral right (dl)
  const ds = Math.cos(headingOffset) * speed * dt;
  let dl = Math.sin(headingOffset) * speed * dt;

  // Smooth outward slide momentum coupled to chassis slip angle (no binary snap)
  if (!airborne && Math.abs(driftSlip) > 0.001) {
    dl -= driftSlip * Math.abs(speed) * 0.31 * dt;
  }

  const prevLateral = lateral;
  lateral += dl;

  // Advance arc-length position around closed circuit
  const dT = ds / Math.max(1, totalLengthMeters);
  const prevT = t;
  t = ((t + dT) % 1 + 1) % 1;
  lapProgress += dT;

  // --- Skybridge / Mesa Ridge Gap Jump Ramp Launch & Ballistic Airtime ---
  const nextFrame = sampleTrackAt(t);
  const splitProfile = getTrackSplitProfileAt(t);
  if (splitProfile && splitProfile.medianActive && !airborne) {
    const laneLimit = splitProfile.medianHalfWidth + 1.05;
    if (Math.abs(lateral) < laneLimit) {
      const committedSide = prevLateral >= 0 ? 1 : -1;
      lateral = committedSide * laneLimit;
      if (Math.abs(speed) > 12) {
        speed *= 1 - Math.min(0.18, dt * 0.65);
        wallHitTimer = Math.max(wallHitTimer, 0.14);
      }
    }
  }

  const activeGap = getActiveTrackGap();
  const crossingGapStart =
    activeGap !== null &&
    prevT <= activeGap.gapStartT &&
    t > activeGap.gapStartT &&
    dT > 0;

  if (!airborne && crossingGapStart && activeGap) {
    airborne = true;
    airHeight = getTrackSurfaceOffsetAt(activeGap.gapStartT, lateral);
    airVelY = Math.max(5.0, Math.min(15.2, speed * 0.16 + 1.6));
    driftDir = 0;
    driftCharge = 0;
    driftHopTimer = 0;
    jumpLaunchCounter += 1;
  } else if (!airborne && isInTrackGap(t)) {
    // Reversing/creeping slowly onto the open chasm drops straight in
    airborne = true;
    airHeight = Math.max(0, getTrackSurfaceOffsetAt(prevT, lateral));
    airVelY = Math.max(0, speed * 0.12);
  }

  let fellOff = state.fellOff ?? false;
  if (airborne) {
    airVelY -= DRIVE_CONSTANTS.JUMP_GRAVITY * dt;
    airHeight += airVelY * dt;
    const overGap = isInTrackGap(t);
    if (overGap) {
      if (airHeight < -0.55) {
        fellOff = true;
        airborne = false;
        driftDir = 0;
        driftCharge = 0;
        driftSlip = 0;
        boostTimer = 0;
        lastBoostTier = 0;
      }
    } else {
      const groundH = getTrackSurfaceOffsetAt(t, lateral);
      if (airHeight <= groundH) {
        airHeight = groundH;
        airVelY = 0;
        airborne = false;
        jumpLandCounter += 1;
      }
    }
  } else {
    airHeight = getTrackSurfaceOffsetAt(t, lateral);
  }

  // Dynamic edge handling: solid inner stone wall on Granite Pass, open drop-off on outer cliff/other tracks
  const { maxLateral, fallOffLateral } = getLateralBounds(nextFrame.width);
  const innerWallSide = getInnerWallSideAt(t);
  let onGravel = false;

  if (!fellOff && !airborne) {
    // Solid temple ruin walls guard both sides of Sunstone Sanctum outside the open Lagoon Causeway
    if (isSanctumGuardedWallAt(t) && Math.abs(lateral) > maxLateral) {
      const wallSide = lateral >= 0 ? 1 : -1;
      lateral = wallSide * maxLateral;
      if (Math.abs(headingOffset) > 0.08 && Math.sign(headingOffset) === wallSide) {
        headingOffset *= 0.35;
      }
      if (Math.abs(speed) > 10) {
        speed *= 1 - Math.min(0.12, dt * 0.72);
        wallHitTimer = Math.max(wallHitTimer, 0.14);
      }
    } else if (innerWallSide !== 0 && Math.sign(lateral) === innerWallSide && Math.abs(lateral) > maxLateral) {
      lateral = innerWallSide * maxLateral;
      if (Math.abs(headingOffset) > 0.08 && Math.sign(headingOffset) === innerWallSide) {
        headingOffset *= 0.35;
      }
      if (Math.abs(speed) > 10) {
        speed *= 1 - Math.min(0.14, dt * 0.85);
        wallHitTimer = Math.max(wallHitTimer, 0.16);
      }
    } else if (Math.abs(lateral) > fallOffLateral) {
      fellOff = true;
      driftDir = 0;
      driftCharge = 0;
      driftSlip = 0;
      driftHopTimer = 0;
      boostTimer = 0;
      lastBoostTier = 0;
    } else if (Math.abs(lateral) > maxLateral) {
      const edgeSpan = Math.max(0.1, fallOffLateral - maxLateral);
      const edgeDepth = Math.min(1, (Math.abs(lateral) - maxLateral) / edgeSpan);
      if (speed > 18) {
        // Progressive rumble & scrub so riding the limit feels tense and readable
        speed *= 1 - Math.min(0.22, dt * (0.28 + edgeDepth * edgeDepth * 0.95));
        wallHitTimer = Math.max(wallHitTimer, 0.08 + edgeDepth * 0.16);
      }
    }

    // Gravel shoulder scrub on Granite Pass (heavy trucks & buggies bite dirt much better!)
    if (!fellOff && isGravelShoulderAt(t, lateral)) {
      onGravel = true;
      if (speed > 26 && boostTimer <= 0) {
        speed *= 1 - Math.min(0.12, dt * 0.28 * handling.gravelDragScale);
      }
    }
  } else if (!fellOff && airborne && !isInTrackGap(t) && Math.abs(lateral) > fallOffLateral + 1.0) {
    fellOff = true;
    airborne = false;
    boostTimer = 0;
    lastBoostTier = 0;
  }

  // Count lap crossings when passing the Start/Finish gate forward (skip initial spawn roll-through)
  const finishT = DRIVE_CONSTANTS.FINISH_T;
  if (prevT < finishT && t >= finishT && dT > 0 && lapProgress >= 0.5) {
    lap += 1;
  }

  if (ds > 0) {
    distanceDriven += ds;
  }

  // Check overlap with glowing track boost pads
  if (boostPadCooldown <= 0 && speed > 4) {
    const kartHalfW = 1.15;
    const activePads = getActiveBoostPads();
    for (let i = 0; i < activePads.length; i++) {
      const pad = activePads[i];
      let dtPad = Math.abs(t - pad.t);
      if (dtPad > 0.5) dtPad = 1 - dtPad;
      const halfLenT = (pad.lengthMeters * 0.5 + 1.8) / Math.max(1, totalLengthMeters);
      if (dtPad <= halfLenT && Math.abs(lateral - pad.lateralCenter) <= pad.widthMeters * 0.5 + kartHalfW) {
        boostTimer = Math.max(boostTimer, 1.55);
        speed = Math.max(speed, DRIVE_CONSTANTS.MAX_SPEED * 0.98);
        boostPadCooldown = 0.65;
        padHitCounter += 1;
        break;
      }
    }
  }

  // Wheel rotation
  wheelSpin += (speed * dt) / DRIVE_CONSTANTS.WHEEL_RADIUS;

  return {
    t,
    lateral,
    headingOffset,
    speed,
    steerAngle,
    driftDir,
    driftCharge,
    boostTimer,
    wallHitTimer,
    wheelSpin,
    distanceDriven,
    lap,
    lapProgress,
    boostPadCooldown,
    padHitCounter,
    fellOff,
    driftSlip,
    driftHopTimer,
    turboReleaseCounter,
    lastBoostTier,
    airHeight,
    airVelY,
    airborne,
    jumpLaunchCounter,
    jumpLandCounter,
    onGravel,
  };
}
