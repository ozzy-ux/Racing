/**
 * Pure 3D closed floating race track spline math (zero DOM/WebGL dependencies).
 * Scale: 1 world unit = 1 meter. Target circuit length ~3,500 m (full Blur-style circuit).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackFrame {
  t: number; // normalized [0, 1) arc-length parameter
  distance: number; // meters from start line
  position: Vec3;
  tangent: Vec3; // forward unit vector
  normal: Vec3; // banked up unit vector
  binormal: Vec3; // right unit vector (pointing outward to right edge)
  bankAngle: number; // radians, positive tilts right side down
  curvature: number; // signed horizontal curvature (rad/m)
  width: number; // local road width (meters), varies smoothly around circuit
}

export interface TrackLandmark {
  id: string;
  label: string;
  t: number;
}

export interface TrackMetadata {
  totalLengthMeters: number;
  trackWidthMeters: number;
  minTrackWidthMeters: number;
  maxTrackWidthMeters: number;
  minY: number;
  maxY: number;
  elevationSpanMeters: number;
  maxBankDegrees: number;
  cumulativeTurnDegrees: number;
  bounds: { min: Vec3; max: Vec3; center: Vec3 };
  landmarks: TrackLandmark[];
}

export type ArenaId = 'aether' | 'canyon' | 'granite' | 'sanctum';

export interface TrackGapDef {
  rampStartT: number;
  gapStartT: number;
  gapEndT: number;
  landEndT: number;
  rampHeightMeters: number;
}

export interface TrackSplitDef {
  startT: number;
  medianStartT: number;
  medianEndT: number;
  endT: number;
  medianHalfWidth: number;
  lowerDropMeters: number;
  upperRiseMeters: number;
}

export const TRACK_WIDTH = 22; // Nominal reference road width (meters)
export const TRACK_DECK_THICKNESS = 4.6;

/**
 * Skybridge Gap Jump definition (shared by geometry builder, drive physics, and AI).
 * Leading boost pad launches racers off a rising lip straight over the lower underpass chasm.
 */
export const TRACK_GAP_JUMP: TrackGapDef = {
  rampStartT: 0.739,
  gapStartT: 0.7445,
  gapEndT: 0.755,
  landEndT: 0.7605,
  rampHeightMeters: 2.6,
} as const;

/**
 * Variable hybrid width waypoints around the closed loop (cosine-blended).
 * Wide straights for 6-kart starts & overtaking; narrow tunnel/overpass for adrenaline & speed sensation.
 */
const WIDTH_PROFILE: readonly { t: number; width: number }[] = [
  { t: 0.0, width: 25.0 },   // Grand Start/Finish Citadel Straight
  { t: 0.085, width: 24.5 }, // Start straight exit
  { t: 0.145, width: 21.5 }, // Turn 1 / Waterfall Sweep entry
  { t: 0.24, width: 21.5 },  // Sweeping drift zone
  { t: 0.305, width: 17.5 }, // Fast S-curves tightening
  { t: 0.345, width: 17.0 }, // Lower Underpass pinch
  { t: 0.405, width: 20.5 }, // Canyon hairpin opening for drifts
  { t: 0.505, width: 21.0 }, // West Spiral Climb
  { t: 0.555, width: 15.8 }, // Entering Crystal Tunnel
  { t: 0.62, width: 15.0 },  // Narrow Crystal Arch Tunnel!
  { t: 0.68, width: 15.4 },  // Crystal Tunnel exit
  { t: 0.725, width: 15.0 }, // Skybridge Overpass approach
  { t: 0.765, width: 17.8 }, // Skybridge Gap Jump landing deck (generous touchdown zone!)
  { t: 0.815, width: 20.5 }, // Downhill return arc opens up
  { t: 0.89, width: 22.0 },  // Final sunset hairpin drift slingshot
  { t: 0.945, width: 24.8 }, // Back onto Start/Finish straight
];

/**
 * Space Canyon Blind Crest Jump & Landing Drop (Mesa Ridge apex).
 * Leading boost pad launches racers ~40-58m across a ~30m open chasm onto the downhill chute.
 */
export const CANYON_GAP_JUMP: TrackGapDef = {
  rampStartT: 0.78,
  gapStartT: 0.7865,
  gapEndT: 0.796,
  landEndT: 0.804,
  rampHeightMeters: 2.8,
};

const CANYON_WIDTH_PROFILE: readonly { t: number; width: number }[] = [
  { t: 0.0, width: 22.5 },   // Elevated Launch Straight (compact 6-kart grid)
  { t: 0.1, width: 21.5 },   // Entering 360° Descending Glass Helix
  { t: 0.22, width: 18.8 },  // Upper corkscrew spiral (tight banking!)
  { t: 0.34, width: 17.6 },  // Deep helix plunging over lower deck
  { t: 0.45, width: 18.0 },  // Exiting corkscrew into valley
  { t: 0.56, width: 20.5 },  // Fast bottom sweep before hairpins
  { t: 0.66, width: 16.8 },  // South Cliff Switchback 1 (tight right-to-left whip!)
  { t: 0.78, width: 16.5 },  // Canyon Wall Switchback 2 (sharp counter-turn!)
  { t: 0.89, width: 19.5 },  // Final climbing hairpin slingshot
  { t: 0.96, width: 22.5 },  // Back onto elevated Launch Straight
];

function evalWidthProfile(profile: readonly { t: number; width: number }[], tInput: number): number {
  const t = wrapMod(tInput, 1);
  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % n];
    const bT = i + 1 === n ? b.t + 1 : b.t;
    const tAdj = i + 1 === n && t < a.t ? t + 1 : t;
    if (tAdj >= a.t && tAdj <= bT) {
      const span = Math.max(1e-6, bT - a.t);
      const u = (tAdj - a.t) / span;
      const s = 0.5 - 0.5 * Math.cos(u * Math.PI);
      return a.width + (b.width - a.width) * s;
    }
  }
  return TRACK_WIDTH;
}

export function getTrackWidthAt(tInput: number): number {
  return evalWidthProfile(getActiveSpec().widthProfile, tInput);
}

/**
 * Returns whether normalized parameter `t` lies inside an open deck gap on the active arena.
 */
export function isInTrackGap(tInput: number): boolean {
  const gap = getActiveSpec().gapJump;
  if (!gap) return false;
  const t = wrapMod(tInput, 1);
  return t > gap.gapStartT && t < gap.gapEndT;
}

/**
 * Returns the vertical ramp offset (in meters along track normal) for the active arena's jump launch lip.
 */
export function getTrackRampOffsetAt(tInput: number): number {
  const gap = getActiveSpec().gapJump;
  if (!gap) return 0;
  const t = wrapMod(tInput, 1);
  const { rampStartT, gapStartT, rampHeightMeters } = gap;
  if (t < rampStartT || t > gapStartT) return 0;
  const u = (t - rampStartT) / (gapStartT - rampStartT);
  return rampHeightMeters * (u * u * (1.35 - 0.35 * u));
}

export interface TrackSplitProfile {
  blend: number; // 0 outside split .. 1 full vertical/horizontal split
  lowerY: number;
  upperY: number;
  medianActive: boolean;
  medianHalfWidth: number;
}

function smoothstep01(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

/**
 * Returns the active split-deck profile at parameter `t`, or null when outside a split sector.
 */
export function getTrackSplitProfileAt(tInput: number): TrackSplitProfile | null {
  const split = getActiveSpec().splitPath;
  if (!split) return null;
  const t = wrapMod(tInput, 1);
  if (t < split.startT || t > split.endT) return null;

  let blend = 1;
  if (t < split.medianStartT) {
    blend = smoothstep01((t - split.startT) / Math.max(1e-5, split.medianStartT - split.startT));
  } else if (t > split.medianEndT) {
    blend = smoothstep01((split.endT - t) / Math.max(1e-5, split.endT - split.medianEndT));
  }

  return {
    blend,
    lowerY: split.lowerDropMeters * blend,
    upperY: split.upperRiseMeters * blend,
    medianActive: t >= split.medianStartT && t <= split.medianEndT,
    medianHalfWidth: split.medianHalfWidth,
  };
}

/**
 * Returns the vertical deck split offset (m along track normal) for a given (t, lateral).
 * Left side (lateral < 0) rides the Lower Safe Deck; right side (lateral > 0) climbs the Upper Boost Deck.
 */
export function getTrackSplitOffsetAt(tInput: number, lateral: number): number {
  const profile = getTrackSplitProfileAt(tInput);
  if (!profile) return 0;
  if (profile.medianActive) {
    return lateral >= 0 ? profile.upperY : profile.lowerY;
  }
  // Smooth fork entry/rejoin cross-slope transition between centerline and committed lane
  const laneSign = Math.max(-1, Math.min(1, lateral / 3.2));
  const w = laneSign * 0.5 + 0.5;
  return profile.lowerY + (profile.upperY - profile.lowerY) * w;
}

/**
 * Combined vertical road surface offset (ramp jump lip + high/low split deck elevation).
 */
export function getTrackSurfaceOffsetAt(tInput: number, lateral: number): number {
  return getTrackRampOffsetAt(tInput) + getTrackSplitOffsetAt(tInput, lateral);
}

export function getLateralBounds(width: number): { halfWidth: number; maxLateral: number; fallOffLateral: number } {
  const halfWidth = width * 0.5;
  return {
    halfWidth,
    maxLateral: halfWidth - 1.75,
    fallOffLateral: halfWidth + 0.85,
  };
}

/**
 * Returns which edge has a solid stone retaining wall (-1 left, +1 right, 0 none).
 * Only Granite Pass uses asymmetric carved mountain inner walls (outside the split fork).
 */
export function getInnerWallSideAt(tInput: number): -1 | 0 | 1 {
  if (activeArena !== 'granite') return 0;
  const t = wrapMod(tInput, 1);
  const split = getActiveSpec().splitPath;
  if (split && t >= split.startT && t <= split.endT) return 0;
  const f = sampleTrackAt(t);
  return Math.abs(f.curvature) > 0.004 ? (f.curvature > 0 ? 1 : -1) : -1;
}

/**
 * Returns true when a kart's tires ride on Granite Pass's sandy-ochre gravel shoulder
 * outside the painted white edge lines (|lateral| > ~76% of road half-width).
 */
export function isGravelShoulderAt(tInput: number, lateral: number): boolean {
  if (activeArena !== 'granite') return false;
  const f = sampleTrackAt(tInput);
  const halfW = f.width * 0.5;
  return Math.abs(lateral) > halfW * 0.76;
}

/**
 * Returns true on Sunstone Sanctum's narrow unfenced open-edge sections
 * (Canopy Ridge sky-bridge and Lagoon Causeway), where ring-out drops are active.
 */
export function isSanctumLagoonCausewayAt(tInput: number): boolean {
  if (activeArena !== 'sanctum') return false;
  const t = wrapMod(tInput, 1);
  return (t >= 0.42 && t <= 0.49) || (t >= 0.56 && t <= 0.76);
}

/**
 * Returns true on Sunstone Sanctum sections guarded on both sides by temple ruin walls
 * and painted stone curbs (everything outside the open Lagoon Causeway & gap jump).
 */
export function isSanctumGuardedWallAt(tInput: number): boolean {
  if (activeArena !== 'sanctum') return false;
  const t = wrapMod(tInput, 1);
  if (isInTrackGap(t)) return false;
  return !isSanctumLagoonCausewayAt(t);
}

export interface BoostPadDef {
  id: string;
  t: number; // center arc-length parameter [0, 1)
  lengthMeters: number;
  lateralCenter: number; // offset from centerline (m), + = right
  widthMeters: number;
}

/**
 * Strategic arcade boost pads shared by physics collision and 3D ribbon rendering.
 */
export const BOOST_PADS: readonly BoostPadDef[] = [
  { id: 'pad_underpass', t: 0.34, lengthMeters: 24, lateralCenter: 0, widthMeters: 7.4 },
  { id: 'pad_spiral_exit', t: 0.515, lengthMeters: 22, lateralCenter: 3.0, widthMeters: 6.8 },
  { id: 'pad_tunnel_out', t: 0.655, lengthMeters: 22, lateralCenter: 0, widthMeters: 6.6 },
  { id: 'pad_overpass', t: 0.734, lengthMeters: 24, lateralCenter: 0, widthMeters: 7.6 },
  { id: 'pad_final', t: 0.962, lengthMeters: 24, lateralCenter: 0, widthMeters: 7.8 },
];

/**
 * Hand-crafted control loop forming a scenic figure-8 sky circuit with sweeping
 * S-curves, banked hairpins, dramatic elevation drops, and a high-clearance overpass.
 * Coordinates in meters. Scaled uniformly via WORLD_SCALE to total ~3,500 m.
 */
const CONTROL_POINTS: readonly Vec3[] = [
  // Start / Finish Citadel Straight (heading +X along Z = 130)
  { x: -120, y: 26, z: 145 },
  { x: 0, y: 26, z: 145 },
  { x: 130, y: 24, z: 142 },

  // Turn 1: Wide sweeping right-hand descent past East Waterfall Island
  { x: 255, y: 12, z: 112 },
  { x: 325, y: -4, z: 22 },
  { x: 295, y: -14, z: -88 },

  // Sector 1: Fast rhythmic S-curves weaving between spire islands
  { x: 200, y: -18, z: -158 },
  { x: 105, y: -12, z: -115 },
  { x: 38, y: -4, z: -18 }, // LOWER PASS under the skybridge overpass!

  // Plunging canyon hairpin behind the central crystal sanctum
  { x: -20, y: -6, z: 68 },
  { x: -95, y: -16, z: 45 },
  { x: -190, y: -22, z: -28 },
  { x: -285, y: -12, z: -115 },

  // West Spiral Climb toward Crystal Arch Ridge
  { x: -335, y: 12, z: -215 },
  { x: -255, y: 40, z: -290 },
  { x: -130, y: 62, z: -275 },

  // High Ridge Crystal Tunnel Bend
  { x: -15, y: 74, z: -210 },
  { x: 52, y: 70, z: -118 },
  { x: 40, y: 50, z: -18 }, // UPPER SKYBRIDGE OVERPASS (+54m above lower deck!)

  // Dramatic downhill sweeping left return arc
  { x: -18, y: 38, z: 72 },
  { x: -118, y: 34, z: 10 },
  { x: -220, y: 42, z: 68 },

  // Final sunset hairpin slingshot back onto the Start/Finish straight (widened to prevent inner-edge pinch)
  { x: -316, y: 40, z: 168 },
  { x: -268, y: 32, z: 226 },
  { x: -202, y: 28, z: 182 },
];

export const CANYON_BOOST_PADS: readonly BoostPadDef[] = [
  { id: 'canyon_pad_launch', t: 0.088, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.4 },
  { id: 'canyon_pad_helix_mid', t: 0.265, lengthMeters: 20, lateralCenter: 2.5, widthMeters: 6.8 },
  { id: 'canyon_pad_helix_exit', t: 0.47, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.2 },
  { id: 'canyon_pad_switch_mid', t: 0.68, lengthMeters: 18, lateralCenter: 0, widthMeters: 6.4 },
  { id: 'canyon_pad_final', t: 0.942, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.4 },
];

/**
 * Arena #2 ("Space Canyon"): Tight Technical Corkscrew & Switchback Glass Canyon (~2.5 km).
 * Completely distinct driving skill from Aether Circuit (no figure-8, no chasm jump):
 * - Elevated launch straight -> true 360° descending glass helix corkscrew (stacked 100m+ vertically!)
 * - Balanced LEFT/RIGHT alpine switchback hairpins demanding late braking & Tier-1/Tier-2 drift chains
 * - See-through tinted glass road with flush open edges (zero fake fences)
 */
const CANYON_CONTROL_POINTS: readonly Vec3[] = [
  // Launch straight (+X along z=130, y=54)
  { x: -85, y: 54, z: 130 },
  { x: 0, y: 54, z: 130 },
  { x: 95, y: 54, z: 130 },

  // 360° Descending Glass Helix Corkscrew (LEFT-handed plunging spiral, zero collision!)
  { x: 200, y: 46, z: 85 },
  { x: 235, y: 26, z: -8 },
  { x: 188, y: 4, z: -92 },
  { x: 96, y: -18, z: -92 },
  { x: 54, y: -38, z: -8 },
  { x: 95, y: -54, z: 76 },

  // Bottom exit whipping RIGHT into balanced South Cliff Switchbacks!
  { x: 215, y: -58, z: 95 },
  { x: 314, y: -58, z: 162 },
  { x: 280, y: -52, z: 258 },
  { x: 155, y: -42, z: 274 },
  { x: 32, y: -26, z: 218 },
  { x: -85, y: -10, z: 270 },
  { x: -212, y: 6, z: 222 },
  { x: -264, y: 28, z: 145 },
  { x: -232, y: 46, z: 108 },
  { x: -162, y: 52, z: 124 },
];

// Uniform world scale multiplier relative to the base ~2.12 km layout (~3.50 km target circuit)
export const WORLD_SCALE = 1.65;

// Scale factor tuned so the closed circuit length lands right around 3,500 m (Blur length)
const SCALE_XZ = 0.78 * WORLD_SCALE;
const SCALE_Y = 0.92 * WORLD_SCALE;

// Scale factor tuned so Space Canyon lands right around ~2,500 m (compact technical corkscrew!)
const CANYON_SCALE_XZ = 1.31;
const CANYON_SCALE_Y = 1.20;

/**
 * Granite Pass Split-Route Fork (Outer Cliff Overlook vs. Inner Rock Tunnel):
 * - Left lane (lateral < 0) dips gently (-3.2 m) through a safe carved granite tunnel.
 * - Right lane (lateral > 0) climbs (+4.8 m) onto an open cliff overlook lined with chained boost pads.
 */
export const GRANITE_SPLIT_PATH: TrackSplitDef = {
  startT: 0.415,
  medianStartT: 0.438,
  medianEndT: 0.562,
  endT: 0.585,
  medianHalfWidth: 1.55,
  lowerDropMeters: -3.2,
  upperRiseMeters: 4.8,
};

const GRANITE_WIDTH_PROFILE: readonly { t: number; width: number }[] = [
  { t: 0.0, width: 24.0 },    // Vista Straight (6-kart launch grid staring straight at Half Dome)
  { t: 0.09, width: 23.0 },   // End of Vista Straight
  { t: 0.145, width: 17.5 },  // Entering uphill switchbacks
  { t: 0.21, width: 15.6 },   // Tight Switchback 1
  { t: 0.285, width: 16.0 },  // Tight Switchback 2
  { t: 0.355, width: 16.8 },  // Switchback 3 cresting toward fork
  { t: 0.41, width: 23.2 },   // Widening for clean Split Fork entry
  { t: 0.445, width: 24.8 },  // Split Fork dual deck (~10.8 m per lane!)
  { t: 0.555, width: 24.8 },  // Split Fork exit
  { t: 0.59, width: 22.8 },   // Rejoin apron before plunge
  { t: 0.65, width: 18.6 },   // Summit Plunge downhill sweeper
  { t: 0.74, width: 17.8 },   // Fast downhill valley carve
  { t: 0.815, width: 16.4 },  // Lower Hairpin 1
  { t: 0.895, width: 19.6 },  // Final Hairpin drift slingshot
  { t: 0.955, width: 23.8 },  // Opening back onto Vista Straight
];

const GRANITE_BOOST_PADS: readonly BoostPadDef[] = [
  { id: 'granite_pad_vista', t: 0.072, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.4 },
  { id: 'granite_pad_sw_exit', t: 0.335, lengthMeters: 18, lateralCenter: 0, widthMeters: 6.2 },
  // Chained high-risk / high-reward boost pads on the RIGHT (elevated open cliff overlook!)
  { id: 'granite_pad_cliff_1', t: 0.468, lengthMeters: 20, lateralCenter: 7.4, widthMeters: 5.8 },
  { id: 'granite_pad_cliff_2', t: 0.512, lengthMeters: 20, lateralCenter: 7.4, widthMeters: 5.8 },
  { id: 'granite_pad_cliff_3', t: 0.548, lengthMeters: 18, lateralCenter: 7.4, widthMeters: 5.6 },
  { id: 'granite_pad_plunge', t: 0.675, lengthMeters: 22, lateralCenter: 0, widthMeters: 6.8 },
  { id: 'granite_pad_final', t: 0.938, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.4 },
];

/**
 * Arena #3 ("Granite Pass"): Golden-hour alpine mountain pass (~3.0 km).
 * - Vista Straight aimed directly toward a giant faceted Half Dome monolith (-Z).
 * - Tight climbing pine switchbacks -> Split Fork (carved rock tunnel vs. elevated cliff boost deck).
 * - Steep ~150 m Summit Plunge downhill -> double hairpin slingshot back onto the vista.
 */
const GRANITE_CONTROL_POINTS: readonly Vec3[] = [
  // Sector 1: Vista Straight heading straight North (-Z) toward Half Dome
  { x: -240, y: 24, z: 165 },
  { x: -240, y: 24, z: 10 },
  { x: -240, y: 26, z: -155 },

  // Sector 2: Uphill Switchbacks (climbing left-right touge hairpins)
  { x: -195, y: 36, z: -285 },
  { x: -85, y: 50, z: -265 },
  { x: -62, y: 60, z: -145 },
  { x: 52, y: 72, z: -120 },
  { x: 88, y: 84, z: -260 },
  { x: 215, y: 94, z: -295 },

  // Sector 3: High Ridge Split Fork (long sweeping straight-ish ridge along +Z)
  { x: 305, y: 96, z: -190 },
  { x: 315, y: 96, z: -30 },
  { x: 302, y: 94, z: 135 },

  // Sector 4: Summit Plunge (dramatic downhill sweepers dropping ~146 m!)
  { x: 255, y: 74, z: 270 },
  { x: 130, y: 32, z: 330 },
  { x: -10, y: -16, z: 295 },
  { x: -105, y: -46, z: 195 },

  // Sector 5: Final Sweeping Hairpin climbing cleanly back onto Vista Straight
  { x: -225, y: -48, z: 295 },
  { x: -355, y: -22, z: 365 },
  { x: -410, y: 6, z: 285 },
  { x: -355, y: 20, z: 205 },
  { x: -268, y: 24, z: 210 },
];

const GRANITE_SCALE_XZ = 1.12;
const GRANITE_SCALE_Y = 1.08;

/**
 * Sunstone Sanctum — lush sunlit ancient temple circuit wrapping a central turquoise lagoon:
 * wide guarded Sun Gate Plaza -> Aqueduct Curves -> Canopy Ridge -> Open Lagoon Causeway
 * with waterfall stone-ramp jump -> Totem Switchbacks & downhill dive to finish.
 */
const SANCTUM_CONTROL_POINTS: readonly Vec3[] = [
  // Sector 1: Wide Sun Gate Plaza start straight (south bank of lagoon, heading +X)
  { x: -135, y: 12, z: 272 },
  { x: 0, y: 6, z: 272 },
  { x: 148, y: 10, z: 262 },
  // Sector 2: Aqueduct Curves climbing dramatically along mossy east cliff walls
  { x: 278, y: 32, z: 205 },
  { x: 342, y: 58, z: 92 },
  { x: 305, y: 78, z: -32 },
  { x: 344, y: 92, z: -158 },
  // Sector 3: High Temple Canopy Ridge cresting far above the turquoise lagoon
  { x: 248, y: 100, z: -278 },
  { x: 98, y: 96, z: -312 },
  { x: -50, y: 74, z: -268 },
  { x: -195, y: 42, z: -275 },
  // Sector 4: Sweeping plunge into the open Lagoon Causeway + waterfall gap jump
  { x: -265, y: 6, z: -162 },
  { x: -178, y: -12, z: -52 },
  { x: -52, y: -14, z: -18 },
  { x: 74, y: -14, z: 18 },
  { x: 162, y: -8, z: 88 },
  // Sector 5: Wide-flowing Totem Switchbacks climbing back to Sun Gate Plaza
  { x: 84, y: 10, z: 166 },
  { x: -96, y: 30, z: 132 },
  { x: -262, y: 44, z: 168 },
  { x: -245, y: 26, z: 252 },
];

const SANCTUM_SCALE_XZ = 1.05;
const SANCTUM_SCALE_Y = 1.0;

const SANCTUM_WIDTH_PROFILE: readonly { t: number; width: number }[] = [
  { t: 0.0, width: 25.0 },
  { t: 0.1, width: 24.0 },
  { t: 0.22, width: 21.8 },
  { t: 0.36, width: 20.6 },
  { t: 0.4, width: 19.6 },
  // Open-edge Canopy Ridge bridge (no fences — thrilling high-altitude line!)
  { t: 0.425, width: 13.8 },
  { t: 0.455, width: 13.6 },
  { t: 0.485, width: 13.8 },
  { t: 0.51, width: 19.8 },
  { t: 0.54, width: 19.4 },
  // Open-edge Lagoon Causeway & Waterfall Jump (no fences — tight yet readable!)
  { t: 0.575, width: 13.8 },
  { t: 0.645, width: 13.4 },
  { t: 0.676, width: 13.6 },
  { t: 0.7, width: 14.6 },
  { t: 0.74, width: 13.8 },
  { t: 0.775, width: 19.4 },
  { t: 0.88, width: 21.8 },
  { t: 1.0, width: 25.0 },
];

const SANCTUM_GAP_JUMP: TrackGapDef = {
  rampStartT: 0.654,
  gapStartT: 0.676,
  gapEndT: 0.686,
  landEndT: 0.706,
  rampHeightMeters: 3.4,
};

const SANCTUM_BOOST_PADS: readonly BoostPadDef[] = [
  { id: 'sanctum_pad_launch', t: 0.072, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.4 },
  { id: 'sanctum_pad_aqueduct', t: 0.24, lengthMeters: 20, lateralCenter: -2.2, widthMeters: 6.8 },
  { id: 'sanctum_pad_ridge', t: 0.452, lengthMeters: 20, lateralCenter: 0, widthMeters: 5.4 },
  { id: 'sanctum_pad_jump_prep', t: 0.642, lengthMeters: 24, lateralCenter: 0, widthMeters: 5.8 },
  { id: 'sanctum_pad_totem', t: 0.835, lengthMeters: 20, lateralCenter: 0, widthMeters: 6.8 },
  { id: 'sanctum_pad_final', t: 0.948, lengthMeters: 22, lateralCenter: 0, widthMeters: 7.6 },
];

export const SANCTUM_LAGOON_WATER_Y = -20;

interface ArenaTrackSpec {
  id: ArenaId;
  name: string;
  scaledPoints: readonly Vec3[];
  widthProfile: readonly { t: number; width: number }[];
  boostPads: readonly BoostPadDef[];
  gapJump: TrackGapDef | null;
  splitPath: TrackSplitDef | null;
  maxBankDeg: number;
  bankScale: number;
  relaxPasses: number;
  buildLandmarks: (findClosestT: (target: Vec3) => number) => TrackLandmark[];
}

const ARENA_SPECS: Record<ArenaId, ArenaTrackSpec> = {
  aether: {
    id: 'aether',
    name: 'Aether Circuit',
    scaledPoints: CONTROL_POINTS.map((p) => ({
      x: p.x * SCALE_XZ,
      y: p.y * SCALE_Y,
      z: p.z * SCALE_XZ,
    })),
    widthProfile: WIDTH_PROFILE,
    boostPads: BOOST_PADS,
    gapJump: TRACK_GAP_JUMP,
    splitPath: null,
    maxBankDeg: 38,
    bankScale: 40 * WORLD_SCALE,
    relaxPasses: 260,
    buildLandmarks: (findClosestT) => [
      { id: 'start', label: 'Start Gate', t: 0.04 },
      { id: 'falls', label: 'Waterfall Sweep', t: findClosestT({ x: 325 * SCALE_XZ, y: -4 * SCALE_Y, z: 22 * SCALE_XZ }) },
      { id: 'overpass_low', label: 'Lower Underpass', t: findClosestT({ x: 38 * SCALE_XZ, y: -4 * SCALE_Y, z: -18 * SCALE_XZ }) },
      { id: 'crystal_arch', label: 'Crystal Arch', t: findClosestT({ x: -130 * SCALE_XZ, y: 62 * SCALE_Y, z: -275 * SCALE_XZ }) },
      { id: 'overpass_high', label: 'Skybridge Overpass', t: findClosestT({ x: 40 * SCALE_XZ, y: 50 * SCALE_Y, z: -18 * SCALE_XZ }) },
    ],
  },
  canyon: {
    id: 'canyon',
    name: 'Space Canyon',
    scaledPoints: CANYON_CONTROL_POINTS.map((p) => ({
      x: p.x * CANYON_SCALE_XZ,
      y: p.y * CANYON_SCALE_Y,
      z: p.z * CANYON_SCALE_XZ,
    })),
    widthProfile: CANYON_WIDTH_PROFILE,
    boostPads: CANYON_BOOST_PADS,
    gapJump: null,
    splitPath: null,
    maxBankDeg: 40,
    bankScale: 48 * WORLD_SCALE,
    relaxPasses: 145,
    buildLandmarks: (findClosestT) => [
      { id: 'start', label: 'Launch Straight', t: 0.04 },
      { id: 'helix', label: 'Glass Corkscrew', t: findClosestT({ x: 188 * CANYON_SCALE_XZ, y: 4 * CANYON_SCALE_Y, z: -92 * CANYON_SCALE_XZ }) },
      { id: 'valley', label: 'Helix Exit', t: findClosestT({ x: 314 * CANYON_SCALE_XZ, y: -58 * CANYON_SCALE_Y, z: 162 * CANYON_SCALE_XZ }) },
      { id: 'switchback', label: 'Switchbacks', t: findClosestT({ x: 32 * CANYON_SCALE_XZ, y: -26 * CANYON_SCALE_Y, z: 218 * CANYON_SCALE_XZ }) },
      { id: 'hairpin', label: 'Final Hairpin', t: findClosestT({ x: -264 * CANYON_SCALE_XZ, y: 28 * CANYON_SCALE_Y, z: 145 * CANYON_SCALE_XZ }) },
    ],
  },
  granite: {
    id: 'granite',
    name: 'Granite Pass',
    scaledPoints: GRANITE_CONTROL_POINTS.map((p) => ({
      x: p.x * GRANITE_SCALE_XZ,
      y: p.y * GRANITE_SCALE_Y,
      z: p.z * GRANITE_SCALE_XZ,
    })),
    widthProfile: GRANITE_WIDTH_PROFILE,
    boostPads: GRANITE_BOOST_PADS,
    gapJump: null,
    splitPath: GRANITE_SPLIT_PATH,
    maxBankDeg: 30,
    bankScale: 42 * WORLD_SCALE,
    relaxPasses: 140,
    buildLandmarks: (findClosestT) => [
      { id: 'start', label: 'Vista Straight', t: 0.04 },
      { id: 'switchback', label: 'Switchbacks', t: findClosestT({ x: -62 * GRANITE_SCALE_XZ, y: 60 * GRANITE_SCALE_Y, z: -145 * GRANITE_SCALE_XZ }) },
      { id: 'split', label: 'Split Ridge', t: findClosestT({ x: 315 * GRANITE_SCALE_XZ, y: 96 * GRANITE_SCALE_Y, z: -30 * GRANITE_SCALE_XZ }) },
      { id: 'plunge', label: 'Summit Plunge', t: findClosestT({ x: 130 * GRANITE_SCALE_XZ, y: 32 * GRANITE_SCALE_Y, z: 330 * GRANITE_SCALE_XZ }) },
      { id: 'hairpin', label: 'Final Hairpin', t: findClosestT({ x: -345 * GRANITE_SCALE_XZ, y: -32 * GRANITE_SCALE_Y, z: 305 * GRANITE_SCALE_XZ }) },
    ],
  },
  sanctum: {
    id: 'sanctum',
    name: 'Sunstone Sanctum',
    scaledPoints: SANCTUM_CONTROL_POINTS.map((p) => ({
      x: p.x * SANCTUM_SCALE_XZ,
      y: p.y * SANCTUM_SCALE_Y,
      z: p.z * SANCTUM_SCALE_XZ,
    })),
    widthProfile: SANCTUM_WIDTH_PROFILE,
    boostPads: SANCTUM_BOOST_PADS,
    gapJump: SANCTUM_GAP_JUMP,
    splitPath: null,
    maxBankDeg: 33,
    bankScale: 42 * WORLD_SCALE,
    relaxPasses: 150,
    buildLandmarks: (findClosestT) => [
      { id: 'start', label: 'Sun Gate', t: 0.04 },
      { id: 'aqueduct', label: 'Aqueduct', t: findClosestT({ x: 342 * SANCTUM_SCALE_XZ, y: 58 * SANCTUM_SCALE_Y, z: 92 * SANCTUM_SCALE_XZ }) },
      { id: 'ridge', label: 'Canopy Ridge', t: findClosestT({ x: 98 * SANCTUM_SCALE_XZ, y: 96 * SANCTUM_SCALE_Y, z: -312 * SANCTUM_SCALE_XZ }) },
      { id: 'lagoon', label: 'Lagoon Jump', t: 0.665 },
      { id: 'switchback', label: 'Totem Turns', t: findClosestT({ x: -120 * SANCTUM_SCALE_XZ, y: 32 * SANCTUM_SCALE_Y, z: 138 * SANCTUM_SCALE_XZ }) },
    ],
  },
};

let activeArena: ArenaId = 'aether';

function getActiveSpec(): ArenaTrackSpec {
  return ARENA_SPECS[activeArena];
}

export function getActiveArena(): ArenaId {
  return activeArena;
}

export function setActiveArena(id: ArenaId): void {
  activeArena = id;
}

export function getActiveBoostPads(): readonly BoostPadDef[] {
  return getActiveSpec().boostPads;
}

export function getActiveTrackGap(): TrackGapDef | null {
  return getActiveSpec().gapJump;
}

export function getActiveTrackSplit(): TrackSplitDef | null {
  return getActiveSpec().splitPath;
}

export function getArenaDisplayName(id: ArenaId = activeArena): string {
  return ARENA_SPECS[id].name;
}

function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vScale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vLen(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

function vNorm(a: Vec3): Vec3 {
  const len = vLen(a);
  if (len < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

function vDist(a: Vec3, b: Vec3): number {
  return vLen(vSub(a, b));
}

function wrapMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * True centripetal Catmull-Rom evaluation (alpha = 0.5).
 * Prevents cusps, loops, and bulges when control points are unevenly spaced.
 */
function centripetalCatmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, u: number): Vec3 {
  const tj = (ti: number, a: Vec3, b: Vec3) => ti + Math.pow(Math.max(vDist(a, b), 1e-4), 0.5);
  const t0 = 0;
  const t1 = tj(t0, p0, p1);
  const t2 = tj(t1, p1, p2);
  const t3 = tj(t2, p2, p3);
  const t = t1 + (t2 - t1) * u;

  const lerpP = (a: Vec3, b: Vec3, ta: number, tb: number): Vec3 => {
    const span = tb - ta;
    const w = Math.abs(span) < 1e-6 ? 0 : (t - ta) / span;
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
      z: a.z + (b.z - a.z) * w,
    };
  };

  const A1 = lerpP(p0, p1, t0, t1);
  const A2 = lerpP(p1, p2, t1, t2);
  const A3 = lerpP(p2, p3, t2, t3);
  const B1 = lerpP(A1, A2, t0, t2);
  const B2 = lerpP(A2, A3, t1, t3);
  return lerpP(B1, B2, t1, t2);
}

function evalControlCurve(pts: readonly Vec3[], u: number): Vec3 {
  const n = pts.length;
  const wrapped = wrapMod(u, 1) * n;
  const seg = Math.floor(wrapped) % n;
  const localT = wrapped - Math.floor(wrapped);
  const p0 = pts[wrapMod(seg - 1, n)];
  const p1 = pts[seg];
  const p2 = pts[wrapMod(seg + 1, n)];
  const p3 = pts[wrapMod(seg + 2, n)];
  return centripetalCatmullRom(p0, p1, p2, p3, localT);
}

const SMOOTH_RING_SAMPLES = 720;
const ARC_SAMPLES = 2880;

function evalSmoothedRing(ring: readonly Vec3[], u: number): Vec3 {
  const n = ring.length;
  const wrapped = wrapMod(u, 1) * n;
  const seg = Math.floor(wrapped) % n;
  const localT = wrapped - Math.floor(wrapped);
  return centripetalCatmullRom(
    ring[wrapMod(seg - 1, n)],
    ring[seg],
    ring[wrapMod(seg + 1, n)],
    ring[wrapMod(seg + 2, n)],
    localT
  );
}

interface TrackCache {
  smoothedRing: Vec3[];
  arcLengths: number[];
  totalLength: number;
  bankAngles: number[];
  curvatures: number[];
  metadata: TrackMetadata;
}

const cachedTracks: Partial<Record<ArenaId, TrackCache>> = {};

function buildTrackCache(spec: ArenaTrackSpec): TrackCache {
  // Sample closed centripetal spline and apply gentle closed Laplacian relaxation
  // so tight corners open cleanly with zero cusps, bumps, or folded shoulders.
  let ring: Vec3[] = Array.from({ length: SMOOTH_RING_SAMPLES }, (_, i) =>
    evalControlCurve(spec.scaledPoints, i / SMOOTH_RING_SAMPLES)
  );
  for (let pass = 0; pass < spec.relaxPasses; pass++) {
    const next: Vec3[] = new Array(SMOOTH_RING_SAMPLES);
    for (let i = 0; i < SMOOTH_RING_SAMPLES; i++) {
      const p = ring[wrapMod(i - 1, SMOOTH_RING_SAMPLES)];
      const c = ring[i];
      const q = ring[wrapMod(i + 1, SMOOTH_RING_SAMPLES)];
      next[i] = {
        x: c.x * 0.5 + (p.x + q.x) * 0.25,
        y: c.y * 0.5 + (p.y + q.y) * 0.25,
        z: c.z * 0.5 + (p.z + q.z) * 0.25,
      };
    }
    ring = next;
  }

  const arcLengths: number[] = new Array(ARC_SAMPLES + 1);
  arcLengths[0] = 0;
  let prevPt = evalSmoothedRing(ring, 0);
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const p = evalSmoothedRing(ring, i / ARC_SAMPLES);
    arcLengths[i] = arcLengths[i - 1] + vDist(prevPt, p);
    prevPt = p;
  }

  const totalLength = arcLengths[ARC_SAMPLES];

  // Sample evenly by arc length for silky curvature & banking computation
  const N = 720;
  const evenPts: Vec3[] = [];
  for (let i = 0; i < N; i++) {
    const targetDist = (i / N) * totalLength;
    const u = distToRawU(targetDist, arcLengths);
    evenPts.push(evalSmoothedRing(ring, u));
  }

  const rawCurvature = new Array<number>(N).fill(0);
  let cumulativeTurnRad = 0;

  for (let i = 0; i < N; i++) {
    const prev = evenPts[wrapMod(i - 3, N)];
    const curr = evenPts[i];
    const next = evenPts[wrapMod(i + 3, N)];

    const d1x = curr.x - prev.x;
    const d1z = curr.z - prev.z;
    const d2x = next.x - curr.x;
    const d2z = next.z - curr.z;
    const l1 = Math.hypot(d1x, d1z) || 1;
    const l2 = Math.hypot(d2x, d2z) || 1;
    const n1x = d1x / l1;
    const n1z = d1z / l1;
    const n2x = d2x / l2;
    const n2z = d2z / l2;

    const crossY = n1x * n2z - n1z * n2x; // >0 turns right (+Z from +X)
    const dot = Math.max(-1, Math.min(1, n1x * n2x + n1z * n2z));
    const angle = Math.atan2(crossY, dot);
    const ds = (l1 + l2) * 0.5;
    rawCurvature[i] = angle / Math.max(ds, 1e-4);

    // Count cumulative turn using single-step angle
    const pA = evenPts[wrapMod(i - 1, N)];
    const pB = curr;
    const pC = evenPts[wrapMod(i + 1, N)];
    const a1 = Math.atan2(pB.z - pA.z, pB.x - pA.x);
    const a2 = Math.atan2(pC.z - pB.z, pC.x - pB.x);
    let da = a2 - a1;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    cumulativeTurnRad += Math.abs(da);
  }

  // Wide dual-pass curvature smoothing -> silky steep arcade banking
  const MAX_BANK_RAD = (spec.maxBankDeg * Math.PI) / 180;
  const smoothBank = new Array<number>(N).fill(0);
  const windowA = 20;
  for (let i = 0; i < N; i++) {
    let sum = 0;
    for (let k = -windowA; k <= windowA; k++) {
      sum += rawCurvature[wrapMod(i + k, N)];
    }
    const avgK = sum / (windowA * 2 + 1);
    smoothBank[i] = Math.max(-MAX_BANK_RAD, Math.min(MAX_BANK_RAD, avgK * spec.bankScale));
  }

  const bankAngles = new Array<number>(N).fill(0);
  const windowB = 18;
  for (let i = 0; i < N; i++) {
    let sum = 0;
    for (let k = -windowB; k <= windowB; k++) {
      sum += smoothBank[wrapMod(i + k, N)];
    }
    bankAngles[i] = sum / (windowB * 2 + 1);
  }

  // Compute bounds and stats
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  let maxAbsBank = 0;

  for (let i = 0; i < N; i++) {
    const p = evenPts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (p.z > maxZ) maxZ = p.z;
    maxAbsBank = Math.max(maxAbsBank, Math.abs(bankAngles[i]));
  }

  // Find landmark t values based on proximity to signature points
  const findClosestT = (target: Vec3): number => {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < N; i++) {
      const d = vDist(evenPts[i], target);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    return bestI / N;
  };

  let minW = Infinity;
  let maxW = -Infinity;
  for (let i = 0; i < N; i++) {
    const w = evalWidthProfile(spec.widthProfile, i / N);
    if (w < minW) minW = w;
    if (w > maxW) maxW = w;
  }

  const metadata: TrackMetadata = {
    totalLengthMeters: totalLength,
    trackWidthMeters: TRACK_WIDTH,
    minTrackWidthMeters: minW,
    maxTrackWidthMeters: maxW,
    minY,
    maxY,
    elevationSpanMeters: maxY - minY,
    maxBankDegrees: (maxAbsBank * 180) / Math.PI,
    cumulativeTurnDegrees: (cumulativeTurnRad * 180) / Math.PI,
    bounds: {
      min: { x: minX, y: minY, z: minZ },
      max: { x: maxX, y: maxY, z: maxZ },
      center: {
        x: (minX + maxX) * 0.5,
        y: (minY + maxY) * 0.5,
        z: (minZ + maxZ) * 0.5,
      },
    },
    landmarks: spec.buildLandmarks(findClosestT),
  };

  return {
    smoothedRing: ring,
    arcLengths,
    totalLength,
    bankAngles,
    curvatures: rawCurvature,
    metadata,
  };
}

function distToRawU(targetDist: number, arcLengths: number[]): number {
  const total = arcLengths[ARC_SAMPLES];
  const d = wrapMod(targetDist, total);
  let lo = 0;
  let hi = ARC_SAMPLES;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arcLengths[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  const idx = Math.max(1, lo);
  const d0 = arcLengths[idx - 1];
  const d1 = arcLengths[idx];
  const f = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
  return (idx - 1 + f) / ARC_SAMPLES;
}

export function getTrackCache(id: ArenaId = activeArena): TrackCache {
  let cache = cachedTracks[id];
  if (!cache) {
    cache = buildTrackCache(ARENA_SPECS[id]);
    cachedTracks[id] = cache;
  }
  return cache;
}

export function getTrackMetadata(id: ArenaId = activeArena): TrackMetadata {
  return getTrackCache(id).metadata;
}

export function sampleTrackAt(tInput: number): TrackFrame {
  const cache = getTrackCache();
  const t = wrapMod(tInput, 1);
  const distance = t * cache.totalLength;
  const u = distToRawU(distance, cache.arcLengths);
  const position = evalSmoothedRing(cache.smoothedRing, u);

  const eps = 1 / 1440;
  const pPrev = evalSmoothedRing(cache.smoothedRing, u - eps);
  const pNext = evalSmoothedRing(cache.smoothedRing, u + eps);
  const tangent = vNorm(vSub(pNext, pPrev));

  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const flatRight = vNorm(vCross(tangent, worldUp));
  const flatUp = vNorm(vCross(flatRight, tangent));

  // Interpolate precomputed smooth bank & curvature
  const N = cache.bankAngles.length;
  const fIdx = t * N;
  const i0 = Math.floor(fIdx) % N;
  const i1 = (i0 + 1) % N;
  const frac = fIdx - Math.floor(fIdx);
  const bankAngle = cache.bankAngles[i0] * (1 - frac) + cache.bankAngles[i1] * frac;
  const curvature = cache.curvatures[i0] * (1 - frac) + cache.curvatures[i1] * frac;

  // Apply banking roll around forward tangent
  const cosB = Math.cos(bankAngle);
  const sinB = Math.sin(bankAngle);
  const binormal = vNorm(vAdd(vScale(flatRight, cosB), vScale(flatUp, -sinB)));
  const normal = vNorm(vAdd(vScale(flatUp, cosB), vScale(flatRight, sinB)));

  const width = getTrackWidthAt(t);

  return {
    t,
    distance,
    position,
    tangent,
    normal,
    binormal,
    bankAngle,
    curvature,
    width,
  };
}

export function sampleTrackArray(count: number): TrackFrame[] {
  const frames: TrackFrame[] = new Array(count);
  for (let i = 0; i < count; i++) {
    frames[i] = sampleTrackAt(i / count);
  }
  return frames;
}

/**
 * Returns minimum 3D distance from a point to the sampled track centerline.
 * Used to keep floating islands, crystal spires, and trees from clipping the road deck!
 */
export function distanceToTrackCenterline(
  point: Vec3,
  samples?: readonly TrackFrame[]
): { distance: number; horizDistance: number; verticalDiff: number; nearest: TrackFrame } {
  const list = samples ?? sampleTrackArray(320);
  let best = list[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < list.length; i++) {
    const p = list[i].position;
    const dx = point.x - p.x;
    const dy = point.y - p.y;
    const dz = point.z - p.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = list[i];
    }
  }
  const dx = point.x - best.position.x;
  const dy = point.y - best.position.y;
  const dz = point.z - best.position.z;
  return {
    distance: Math.sqrt(bestDistSq),
    horizDistance: Math.hypot(dx, dz),
    verticalDiff: dy,
    nearest: best,
  };
}

/**
 * Checks whether a point inside a cylinder/sphere around an island would intrude on ANY track segment.
 */
export function minClearanceFromTrack(
  x: number,
  y: number,
  z: number,
  samples: readonly TrackFrame[]
): number {
  let minD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i].position;
    const dx = x - p.x;
    const dy = (y - p.y) * 1.1; // slightly stricter vertical clearance for archways/undersides
    const dz = z - p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < minD) minD = d;
  }
  return minD;
}
