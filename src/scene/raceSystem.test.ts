import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPickupToInventory,
  BOLT_MAX_CHARGES,
  consumeSelectedPowerUp,
  createAiRacers,
  createInitialPickups,
  cycleInventorySlot,
  getSlotCharges,
  MAX_INVENTORY_SLOTS,
  POWER_UP_ORDER,
  POWER_UPS,
  sortRaceStandings,
  stepAiRacer,
} from './raceSystem';
import { getTrackMetadata, TRACK_WIDTH } from './trackMath';

const TOTAL_LEN = getTrackMetadata().totalLengthMeters;

test('all 8 Blur-style power-ups exist and spawn cleanly across the 3.5 km circuit', () => {
  assert.equal(POWER_UP_ORDER.length, 8);
  const pickups = createInitialPickups();
  assert.ok(pickups.length >= 36, `expected rich pickup coverage, got ${pickups.length}`);
  const seen = new Set(pickups.map((p) => p.type));
  for (const type of POWER_UP_ORDER) {
    assert.ok(POWER_UPS[type], `missing metadata for ${type}`);
    assert.ok(seen.has(type), `power-up ${type} should spawn on track`);
  }
  for (const pk of pickups) {
    assert.ok(pk.t >= 0 && pk.t < 1, `pickup t out of range: ${pk.t}`);
    assert.ok(Math.abs(pk.lateral) < TRACK_WIDTH * 0.5 - 1.0, `pickup too close to wall: ${pk.lateral}`);
  }
});

test('3-slot Blur power-up inventory adds, cycles, caps at 3, and consumes cleanly', () => {
  const inv = { slots: [], selectedIndex: 0 };
  assert.equal(addPickupToInventory(inv, 'nitro'), true);
  assert.equal(addPickupToInventory(inv, 'shunt'), true);
  assert.equal(addPickupToInventory(inv, 'shield'), true);
  assert.equal(addPickupToInventory(inv, 'bolt'), false, 'inventory must cap at 3 slots');
  assert.equal(inv.slots.length, MAX_INVENTORY_SLOTS);

  cycleInventorySlot(inv, 1);
  assert.equal(inv.selectedIndex, 1);
  assert.equal(consumeSelectedPowerUp(inv), 'shunt');
  assert.equal(inv.slots.length, 2);
  assert.deepEqual(inv.slots, ['nitro', 'shield']);
});

test('Bolt holds 3 separate charges and retains remaining count across slot cycling', () => {
  const inv = { slots: [], selectedIndex: 0 };
  assert.equal(addPickupToInventory(inv, 'bolt'), true);
  assert.equal(addPickupToInventory(inv, 'nitro'), true);
  assert.equal(getSlotCharges(inv, 0), BOLT_MAX_CHARGES);
  assert.equal(getSlotCharges(inv, 1), 1);

  // Fire first Bolt charge -> 2 left in slot 0
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(inv.slots[0], 'bolt');
  assert.equal(getSlotCharges(inv, 0), 2);

  // Cycle to Nitro, fire it, verify Bolt still has 2 charges
  cycleInventorySlot(inv, 1);
  assert.equal(consumeSelectedPowerUp(inv), 'nitro');
  assert.equal(inv.slots.length, 1);
  assert.equal(inv.slots[0], 'bolt');
  assert.equal(getSlotCharges(inv, 0), 2);

  // Fire remaining 2 Bolt shots -> slot clears on final shot
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(getSlotCharges(inv, 0), 1);
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(inv.slots.length, 0);
});

test('AI racers never duplicate player driver, stay inside road bounds, and rank accurately', () => {
  const roster = [
    { driverId: 'fox', name: 'Fox', primaryColor: 0xff6b1a },
    { driverId: 'penguin', name: 'Penguin', primaryColor: 0x1f2f6b },
    { driverId: 'duck', name: 'Duck', primaryColor: 0xffd23f },
    { driverId: 'elephant', name: 'Elephant', primaryColor: 0x8c7cf0 },
    { driverId: 'frog', name: 'Frog', primaryColor: 0x43c65e },
    { driverId: 'lion', name: 'Lion', primaryColor: 0xf4a236 },
    { driverId: 'rabbit', name: 'Rabbit', primaryColor: 0xe85f9d },
    { driverId: 'bear', name: 'Bear', primaryColor: 0x3b849b },
  ];
  const ais = createAiRacers(roster, 'fox');
  assert.equal(ais.length, 7);
  assert.ok(ais.every((a) => a.driverId !== 'fox'));
  assert.equal(new Set(ais.map((a) => a.driverId)).size, 7);

  const pickups = createInitialPickups();
  for (let i = 0; i < 120; i++) {
    for (const ai of ais) {
      stepAiRacer(ai, 0.05, [], pickups, 1 / 60, TOTAL_LEN, true);
      assert.ok(Math.abs(ai.lateral) <= TRACK_WIDTH * 0.5, `AI escaped road: ${ai.lateral}`);
    }
  }
  assert.ok(ais[0].speed > 20, 'AI should accelerate smoothly onto circuit');

  const sorted = sortRaceStandings(
    ais.map((a) => ({
      id: a.id,
      isPlayer: false,
      t: a.t,
      lateral: a.lateral,
      lapProgress: a.lapProgress,
      speed: a.speed,
      hp: a.hp,
      shieldTimer: a.shieldTimer,
      primaryColor: a.primaryColor,
      name: a.name,
    }))
  );
  assert.ok(sorted[0].lapProgress >= sorted[sorted.length - 1].lapProgress);
});

test('AI personalities assign deterministically and support drafting, blocking, and open-edge knockoffs', () => {
  const roster = [
    { driverId: 'elephant', name: 'Elephant', primaryColor: 0x8c7cf0 },
    { driverId: 'penguin', name: 'Penguin', primaryColor: 0x1f2f6b },
    { driverId: 'fox', name: 'Fox', primaryColor: 0xff6b1a },
    { driverId: 'duck', name: 'Duck', primaryColor: 0xffd23f },
    { driverId: 'lion', name: 'Lion', primaryColor: 0xf4a236 },
    { driverId: 'frog', name: 'Frog', primaryColor: 0x43c65e },
  ];
  const ais = createAiRacers(roster, 'frog');
  assert.equal(ais[0].personality, 'brawler');
  assert.equal(ais[1].personality, 'blocker');
  assert.equal(ais[2].personality, 'hunter');
  assert.equal(ais[3].personality, 'apex');

  // Drafting: hunter tucked behind player gets drafting flag
  const hunter = ais[2];
  hunter.t = 0.2;
  hunter.lateral = 1.0;
  hunter.speed = 55;
  hunter.laneTimer = 5;
  const playerAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.2 + 16 / TOTAL_LEN,
      lateral: 2.0,
      lapProgress: 0.2,
      speed: 60,
      hp: 5,
      shieldTimer: 0,
      primaryColor: 0x43c65e,
      name: 'Frog',
    },
  ];
  stepAiRacer(hunter, 0.2, [], [], 1 / 60, TOTAL_LEN, true, playerAhead);
  assert.equal(hunter.drafting, true, 'hunter should engage slipstream when directly behind a rival');

  // Blocking: blocker ahead gently defends against a fast-closing player behind
  const blocker = ais[1];
  blocker.t = 0.3;
  blocker.lateral = 0;
  blocker.speed = 54;
  blocker.laneTimer = 5;
  blocker.targetLateral = 0;
  const playerBehind = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.3 - 14 / TOTAL_LEN,
      lateral: 5.5,
      lapProgress: 0.29,
      speed: 62,
      hp: 5,
      shieldTimer: 0,
      primaryColor: 0x43c65e,
      name: 'Frog',
    },
  ];
  stepAiRacer(blocker, 0.29, [], [], 1 / 60, TOTAL_LEN, true, playerBehind);
  assert.ok(blocker.targetLateral > 1.8 && blocker.targetLateral < 4.5, `blocker should gently defend line, got ${blocker.targetLateral}`);

  // Clean overtake: bot pulls out to pass a car closely ahead instead of rear-ending
  const apex = ais[3];
  apex.t = 0.35;
  apex.lateral = 0;
  apex.speed = 60;
  apex.laneTimer = 5;
  apex.targetLateral = 0;
  apex.attackCooldown = 0;
  const slowAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.35 + 8 / TOTAL_LEN,
      lateral: 0.5,
      lapProgress: 0.35,
      speed: 45,
      hp: 5,
      shieldTimer: 0,
      primaryColor: 0x43c65e,
      name: 'Frog',
    },
  ];
  stepAiRacer(apex, 0.35, [], [], 1 / 60, TOTAL_LEN, true, slowAhead);
  assert.ok(Math.abs(apex.targetLateral) > 2.5, `bot should pull out cleanly to overtake, got ${apex.targetLateral}`);

  // Non-brawler bots do not start unprovoked side-swipes
  apex.t = 0.36;
  apex.lateral = 0;
  apex.attackCooldown = 0;
  apex.lastHitBy = null;
  apex.lastHitTimer = 0;
  const sideBySide = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.36,
      lateral: 3.0,
      lapProgress: 0.36,
      speed: 60,
      hp: 5,
      shieldTimer: 0,
      primaryColor: 0x43c65e,
      name: 'Frog',
    },
  ];
  for (let i = 0; i < 30; i++) {
    stepAiRacer(apex, 0.36, [], [], 1 / 60, TOTAL_LEN, true, sideBySide);
  }
  assert.equal(apex.swerveTimer ?? 0, 0, 'apex bot should never start unprovoked side-swipes');

  // Open-edge knockoff & respawn cycle: hard slam shoves bot over edge, then respawns cleanly
  const brawler = ais[0];
  brawler.t = 0.4;
  brawler.lateral = TRACK_WIDTH * 0.5 - 1.2;
  brawler.bumpLatVel = 18;
  brawler.bumpRecoveryTimer = 0.5;
  brawler.lastHitBy = 'player';
  brawler.lastHitTimer = 2.0;
  for (let i = 0; i < 30; i++) {
    stepAiRacer(brawler, 0.4, [], [], 1 / 60, TOTAL_LEN, true);
    if ((brawler.fallTimer ?? 0) > 0) break;
  }
  assert.ok((brawler.fallTimer ?? 0) > 0, 'hard slam near open edge should knock bot off');
  assert.equal(brawler.fallOutCounter, 1);

  for (let i = 0; i < 120; i++) {
    stepAiRacer(brawler, 0.4, [], [], 1 / 60, TOTAL_LEN, true);
    if ((brawler.fallTimer ?? 0) === 0) break;
  }
  assert.equal(brawler.fallTimer, 0, 'falling bot should respawn back on track');
  assert.equal(brawler.lateral, 0, 'respawned bot should reset to center lane');
  assert.ok((brawler.respawnDropTimer ?? 0) > 0, 'respawned bot should animate sky drop-in');
  assert.ok(brawler.shieldTimer > 0, 'respawned bot should receive brief spawn shield');
});

test('AI steering, heading, and drift slip interpolate smoothly without single-frame snaps', () => {
  const roster = [
    { driverId: 'duck', name: 'Duck', primaryColor: 0xffd23f },
    { driverId: 'fox', name: 'Fox', primaryColor: 0xff6b1a },
  ];
  const [ai] = createAiRacers(roster, 'fox');
  ai.t = 0.05;
  ai.lateral = -5.0;
  ai.targetLateral = 6.0;
  ai.laneTimer = 10;
  ai.speed = 55;
  ai.steerLatVel = 0;
  ai.headingOffset = 0;
  ai.driftSlip = 0;

  stepAiRacer(ai, 0.05, [], [], 1 / 60, TOTAL_LEN, true);
  assert.ok(
    Math.abs(ai.steerLatVel ?? 0) > 0 && Math.abs(ai.steerLatVel ?? 0) < 2.5,
    `lateral velocity should ramp smoothly on frame 1 instead of snapping, got ${ai.steerLatVel}`
  );
  assert.ok(
    Math.abs(ai.headingOffset) < 0.03,
    `nose heading should ease in smoothly instead of flicking, got ${ai.headingOffset}`
  );
  assert.ok(
    Math.abs(ai.driftSlip ?? 0) < 0.05,
    `drift slip should ramp smoothly instead of popping to 0.2, got ${ai.driftSlip}`
  );

  // Over several frames, lateral velocity builds smoothly toward the new lane
  for (let i = 0; i < 20; i++) {
    stepAiRacer(ai, 0.05, [], [], 1 / 60, TOTAL_LEN, true);
  }
  assert.ok(ai.lateral > -3.0, `bot should smoothly glide toward target lane, got ${ai.lateral}`);
});
