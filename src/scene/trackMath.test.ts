import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTrackMetadata,
  sampleTrackAt,
  sampleTrackArray,
  TRACK_WIDTH,
} from './trackMath';

test('track length is approximately one full Blur circuit (~3.5 km)', () => {
  const meta = getTrackMetadata();
  assert.ok(
    meta.totalLengthMeters >= 3300 && meta.totalLengthMeters <= 3700,
    `Expected track length between 3300m and 3700m, got ${meta.totalLengthMeters.toFixed(1)}m`
  );
  assert.ok(TRACK_WIDTH >= 18 && TRACK_WIDTH <= 26, 'Wide Blur-style racing road width');
});

test('track forms a seamless closed loop in position and tangent', () => {
  const start = sampleTrackAt(0);
  const justBeforeEnd = sampleTrackAt(0.9999);

  const posGap = Math.hypot(
    start.position.x - justBeforeEnd.position.x,
    start.position.y - justBeforeEnd.position.y,
    start.position.z - justBeforeEnd.position.z
  );
  assert.ok(posGap < 1.5, `Expected closed loop seam < 1.5m, got ${posGap.toFixed(3)}m`);

  const tanDot =
    start.tangent.x * justBeforeEnd.tangent.x +
    start.tangent.y * justBeforeEnd.tangent.y +
    start.tangent.z * justBeforeEnd.tangent.z;
  assert.ok(tanDot > 0.99, `Expected tangent continuity dot > 0.99, got ${tanDot.toFixed(4)}`);
});

test('track has dramatic elevation range, twists, and smooth bounded banking', () => {
  const meta = getTrackMetadata();
  assert.ok(
    meta.elevationSpanMeters >= 75,
    `Expected elevation span >= 75m, got ${meta.elevationSpanMeters.toFixed(1)}m`
  );
  assert.ok(
    meta.cumulativeTurnDegrees >= 900,
    `Expected rich twists & turns (>= 900 deg total), got ${meta.cumulativeTurnDegrees.toFixed(1)} deg`
  );
  assert.ok(
    meta.maxBankDegrees >= 32 && meta.maxBankDegrees <= 42,
    `Expected steep arcade max bank between 32 and 42 deg, got ${meta.maxBankDegrees.toFixed(1)} deg`
  );
  assert.ok(
    meta.minTrackWidthMeters <= 15.5 && meta.maxTrackWidthMeters >= 24.5,
    `Expected hybrid variable track width (~15m to ~25m), got ${meta.minTrackWidthMeters.toFixed(1)}m..${meta.maxTrackWidthMeters.toFixed(1)}m`
  );
});

test('sampled track frames are orthonormal everywhere', () => {
  const frames = sampleTrackArray(120);
  for (const f of frames) {
    const tLen = Math.hypot(f.tangent.x, f.tangent.y, f.tangent.z);
    const nLen = Math.hypot(f.normal.x, f.normal.y, f.normal.z);
    const bLen = Math.hypot(f.binormal.x, f.binormal.y, f.binormal.z);
    assert.ok(Math.abs(tLen - 1) < 1e-4);
    assert.ok(Math.abs(nLen - 1) < 1e-4);
    assert.ok(Math.abs(bLen - 1) < 1e-4);

    const tn = f.tangent.x * f.normal.x + f.tangent.y * f.normal.y + f.tangent.z * f.normal.z;
    const tb = f.tangent.x * f.binormal.x + f.tangent.y * f.binormal.y + f.tangent.z * f.binormal.z;
    const nb = f.normal.x * f.binormal.x + f.normal.y * f.binormal.y + f.normal.z * f.binormal.z;
    assert.ok(Math.abs(tn) < 1e-4, `tangent·normal = ${tn}`);
    assert.ok(Math.abs(tb) < 1e-4, `tangent·binormal = ${tb}`);
    assert.ok(Math.abs(nb) < 1e-4, `normal·binormal = ${nb}`);
  }
});

test('non-adjacent track segments never collide (overpass has safe vertical clearance)', () => {
  const N = 400;
  const frames = sampleTrackArray(N);
  const minSafeHoriz = TRACK_WIDTH * 1.1; // decks overlap horizontally below this
  const minSafeVert = 14; // generous vertical clearance for deck thickness + headroom

  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const idxDiff = Math.min(j - i, N - (j - i));
      if (idxDiff < 20) continue; // skip adjacent segments along same turn

      const a = frames[i].position;
      const b = frames[j].position;
      const hDist = Math.hypot(a.x - b.x, a.z - b.z);
      const vDist = Math.abs(a.y - b.y);

      if (hDist < minSafeHoriz) {
        assert.ok(
          vDist >= minSafeVert,
          `Track clearance violation between i=${i} (${a.x.toFixed(0)},${a.y.toFixed(0)},${a.z.toFixed(0)}) and j=${j} (${b.x.toFixed(0)},${b.y.toFixed(0)},${b.z.toFixed(0)}): h=${hDist.toFixed(1)}m v=${vDist.toFixed(1)}m`
        );
      }
    }
  }
});

test('turns have generous radius with zero pinched or folded inner shoulders', () => {
  const N = 720;
  const frames = sampleTrackArray(N);
  const meta = getTrackMetadata();
  const segLen = meta.totalLengthMeters / N;
  const outerShoulder = TRACK_WIDTH * 0.5 + 1.4;

  let minShoulderAlong = Infinity;
  let maxBankStepPer5m = 0;

  for (let i = 0; i < N; i++) {
    const f = frames[i];
    const next = frames[(i + 1) % N];
    const dBankDeg = Math.abs(next.bankAngle - f.bankAngle) * (180 / Math.PI);
    const per5m = dBankDeg * (5 / segLen);
    if (per5m > maxBankStepPer5m) maxBankStepPer5m = per5m;

    for (const side of [-1, 1]) {
      const dx =
        next.position.x + next.binormal.x * side * outerShoulder - (f.position.x + f.binormal.x * side * outerShoulder);
      const dy =
        next.position.y + next.binormal.y * side * outerShoulder - (f.position.y + f.binormal.y * side * outerShoulder);
      const dz =
        next.position.z + next.binormal.z * side * outerShoulder - (f.position.z + f.binormal.z * side * outerShoulder);
      const along = dx * f.tangent.x + dy * f.tangent.y + dz * f.tangent.z;
      if (along < minShoulderAlong) minShoulderAlong = along;
    }
  }

  assert.ok(
    minShoulderAlong > 1.0,
    `Expected smooth forward shoulder progression > 1.0m per segment, got ${minShoulderAlong.toFixed(2)}m`
  );
  assert.ok(
    maxBankStepPer5m <= 2.2,
    `Expected silky bank rate <= 2.2 deg per 5m, got ${maxBankStepPer5m.toFixed(2)} deg`
  );
});

test('space canyon arena satisfies distinct compact corkscrew & switchback invariants', async () => {
  const { setActiveArena, getActiveTrackGap, getActiveTrackSplit, getActiveBoostPads } = await import('./trackMath');
  try {
    setActiveArena('canyon');
    const meta = getTrackMetadata('canyon');
    assert.ok(
      meta.totalLengthMeters >= 2300 && meta.totalLengthMeters <= 2800,
      `Expected compact Space Canyon ~2545m, got ${meta.totalLengthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.minTrackWidthMeters >= 16.0 && meta.maxTrackWidthMeters <= 23.0,
      `Expected taut technical width 16.5-22.5m, got ${meta.minTrackWidthMeters.toFixed(1)}..${meta.maxTrackWidthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.elevationSpanMeters >= 115,
      `Expected dramatic corkscrew elevation >= 115m, got ${meta.elevationSpanMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.cumulativeTurnDegrees >= 800,
      `Expected high turn density >= 800 deg, got ${meta.cumulativeTurnDegrees.toFixed(1)} deg`
    );
    assert.equal(getActiveTrackGap(), null, 'Space Canyon must not duplicate Aether chasm jump');
    assert.equal(getActiveTrackSplit(), null, 'Space Canyon split path removed');
    assert.ok(getActiveBoostPads().length >= 5, 'Space Canyon should include boost pads');

    const start = sampleTrackAt(0);
    const end = sampleTrackAt(0.9999);
    const posGap = Math.hypot(
      start.position.x - end.position.x,
      start.position.y - end.position.y,
      start.position.z - end.position.z
    );
    assert.ok(posGap < 1.5, `Expected closed loop seam < 1.5m, got ${posGap.toFixed(3)}m`);

    const N = 360;
    const frames = sampleTrackArray(N);
    let leftTurns = 0;
    let rightTurns = 0;
    for (let i = 0; i < N; i++) {
      if (frames[i].curvature < -0.003) leftTurns++;
      else if (frames[i].curvature > 0.003) rightTurns++;
      for (let j = i + 25; j < N; j++) {
        if (N - (j - i) < 25) continue;
        const a = frames[i].position;
        const b = frames[j].position;
        const hDist = Math.hypot(a.x - b.x, a.z - b.z);
        const vDist = Math.abs(a.y - b.y);
        if (hDist < 28) {
          assert.ok(
            vDist >= 24,
            `Helix clearance violation h=${hDist.toFixed(1)}m v=${vDist.toFixed(1)}m between ${i} and ${j}`
          );
        }
      }
    }
    assert.ok(leftTurns >= N * 0.3 && rightTurns >= N * 0.3, `Expected balanced L/R turns, got L=${leftTurns} R=${rightTurns}`);
  } finally {
    setActiveArena('aether');
  }
});

test('granite pass arena satisfies mountain pass, split-fork, and inner-wall invariants', async () => {
  const {
    setActiveArena,
    getActiveTrackGap,
    getActiveTrackSplit,
    getActiveBoostPads,
    getInnerWallSideAt,
    getTrackSplitProfileAt,
    isGravelShoulderAt,
  } = await import('./trackMath');
  try {
    setActiveArena('granite');
    const meta = getTrackMetadata('granite');
    assert.ok(
      meta.totalLengthMeters >= 2850 && meta.totalLengthMeters <= 3300,
      `Expected Granite Pass ~3070m, got ${meta.totalLengthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.minTrackWidthMeters >= 15.0 && meta.maxTrackWidthMeters <= 26.0,
      `Expected breathing touge width 15.6..24.8m, got ${meta.minTrackWidthMeters.toFixed(1)}..${meta.maxTrackWidthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.elevationSpanMeters >= 140,
      `Expected steep mountain elevation >= 140m, got ${meta.elevationSpanMeters.toFixed(1)}m`
    );
    assert.equal(getActiveTrackGap(), null, 'Granite Pass should stay continuous with no gap jump');
    const split = getActiveTrackSplit();
    assert.ok(split !== null, 'Granite Pass must enable split-route fork');
    const midSplit = getTrackSplitProfileAt((split.medianStartT + split.medianEndT) * 0.5);
    assert.ok(midSplit?.medianActive && midSplit.upperY > 3 && midSplit.lowerY < -2);
    assert.equal(getInnerWallSideAt((split.medianStartT + split.medianEndT) * 0.5), 0);
    assert.notEqual(getInnerWallSideAt(0.04), 0, 'Non-split sections should have an inner stone wall');
    assert.equal(isGravelShoulderAt(0.04, 0), false);
    assert.equal(isGravelShoulderAt(0.04, 11.2), true);
    assert.ok(
      getActiveBoostPads().filter((p) => p.lateralCenter > 4).length >= 3,
      'Cliff overlook split lane should carry chained boost pads'
    );

    const N = 360;
    const frames = sampleTrackArray(N);
    for (let i = 0; i < N; i++) {
      assert.ok(
        Math.abs(frames[i].curvature) <= 0.032,
        `Curvature spike ${frames[i].curvature.toFixed(4)} at t=${frames[i].t.toFixed(3)}`
      );
      for (let j = i + 25; j < N; j++) {
        if (N - (j - i) < 25) continue;
        const a = frames[i].position;
        const b = frames[j].position;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        assert.ok(d >= 40, `Granite Pass clearance violation ${d.toFixed(1)}m between ${i} and ${j}`);
      }
    }
  } finally {
    setActiveArena('aether');
  }
});

test('sunstone sanctum arena satisfies lagoon jump, guarded wall, and clearance invariants', async () => {
  const {
    setActiveArena,
    getActiveTrackGap,
    getActiveBoostPads,
    isSanctumGuardedWallAt,
    isSanctumLagoonCausewayAt,
  } = await import('./trackMath');
  try {
    setActiveArena('sanctum');
    const meta = getTrackMetadata('sanctum');
    assert.ok(
      meta.totalLengthMeters >= 2400 && meta.totalLengthMeters <= 3200,
      `Expected Sunstone Sanctum ~2.7km, got ${meta.totalLengthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.minTrackWidthMeters >= 11.5 && meta.minTrackWidthMeters <= 14.5 && meta.maxTrackWidthMeters >= 22.0 && meta.maxTrackWidthMeters <= 26.0,
      `Expected narrow unfenced ledges (11.5-14.5m) and wide guarded plazas (22-26m), got ${meta.minTrackWidthMeters.toFixed(1)}..${meta.maxTrackWidthMeters.toFixed(1)}m`
    );
    assert.ok(
      meta.elevationSpanMeters >= 50,
      `Expected rolling valley elevation >= 50m, got ${meta.elevationSpanMeters.toFixed(1)}m`
    );

    const gap = getActiveTrackGap();
    assert.ok(gap !== null, 'Sunstone Sanctum must include the waterfall lagoon jump');
    assert.equal(isSanctumLagoonCausewayAt(0.455), true, 'Canopy Ridge bridge must be open-edge');
    assert.equal(isSanctumGuardedWallAt(0.455), false, 'Canopy Ridge bridge must remain unfenced');
    assert.equal(isSanctumLagoonCausewayAt(0.665), true, 'Jump ramp must sit on open Lagoon Causeway');
    assert.equal(isSanctumGuardedWallAt(0.665), false, 'Lagoon Causeway must remain open-edge');
    assert.equal(isSanctumGuardedWallAt(0.22), true, 'Aqueduct Curves must have guarded temple walls');
    assert.ok(
      sampleTrackAt(0.455).width <= 14.0 && sampleTrackAt(0.665).width <= 14.0 && sampleTrackAt(0.22).width >= 20.0,
      'Unfenced open-edge sections must be significantly narrower than guarded sections'
    );
    assert.ok(getActiveBoostPads().length >= 5, 'Sunstone Sanctum should include boost pads');

    const start = sampleTrackAt(0);
    const end = sampleTrackAt(0.9999);
    const posGap = Math.hypot(
      start.position.x - end.position.x,
      start.position.y - end.position.y,
      start.position.z - end.position.z
    );
    assert.ok(posGap < 1.5, `Expected closed loop seam < 1.5m, got ${posGap.toFixed(3)}m`);

    const N = 360;
    const frames = sampleTrackArray(N);
    for (let i = 0; i < N; i++) {
      assert.ok(
        Math.abs(frames[i].curvature) <= 0.036,
        `Curvature spike ${frames[i].curvature.toFixed(4)} at t=${frames[i].t.toFixed(3)}`
      );
      for (let j = i + 25; j < N; j++) {
        if (N - (j - i) < 25) continue;
        const a = frames[i].position;
        const b = frames[j].position;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        assert.ok(d >= 45, `Sanctum clearance violation ${d.toFixed(1)}m between ${i} and ${j}`);
      }
    }
  } finally {
    setActiveArena('aether');
  }
});

