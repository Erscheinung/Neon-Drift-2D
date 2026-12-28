import test from 'node:test';
import assert from 'node:assert/strict';
import { turnRate, SPIN_FREE } from '../spin.mjs';
import {
  TAU,
  ENERGY_CHAIN_CAP,
  ENERGY_EASE_SECONDS,
  ENERGY_PULSE,
  PERFECT_MIN_AIR_TIME,
  PERFECT_WINDOW_DEG,
  PERFECT_WINDOW_RAD,
  TIMING_JITTER_STD_MS,
  createFlow,
  judgeLanding,
  land,
  nearMiss,
  tick,
} from '../flow.mjs';

const airTime = PERFECT_MIN_AIR_TIME + 0.2;

test('level error wraps symmetrically at both endpoints of the Perfect window', () => {
  const lower = judgeLanding({ flipAngle: PERFECT_WINDOW_RAD, flips: 1, airTime, impact: 0 });
  const upper = judgeLanding({ flipAngle: TAU - PERFECT_WINDOW_RAD, flips: 1, airTime, impact: -999 });
  assert.equal(lower.kind, 'perfect');
  assert.equal(upper.kind, 'perfect');
  assert.ok(Math.abs(lower.error - upper.error) < 1e-12);

  const outsideLower = judgeLanding({ flipAngle: PERFECT_WINDOW_RAD + 0.01, flips: 1, airTime });
  const outsideUpper = judgeLanding({ flipAngle: TAU - PERFECT_WINDOW_RAD - 0.01, flips: 1, airTime });
  assert.equal(outsideLower.kind, 'clean');
  assert.equal(outsideUpper.kind, 'clean');
  assert.ok(Math.abs(outsideLower.error - outsideUpper.error) < 1e-12);
});

test('a short hop changes no flow state, including stats', () => {
  const flow = createFlow();
  const before = structuredClone(flow);
  const result = land(flow, { flipAngle: 0, flips: 3, airTime: PERFECT_MIN_AIR_TIME - 0.001, impact: -40 });
  assert.equal(result.kind, 'hop');
  assert.equal(result.points, 0);
  assert.equal(result.flips, 0);
  assert.deepEqual(flow, before);
});

test('a turn just before 2PI is credited only inside the Perfect window', () => {
  const flow = createFlow();
  const result = land(flow, {
    flipAngle: TAU - PERFECT_WINDOW_RAD * 0.5,
    flips: 0,
    airTime,
    impact: 0,
  });
  assert.equal(result.kind, 'perfect');
  assert.equal(result.flips, 1);
  assert.equal(result.points, 250); // 100 flip + 150 Perfect bonus, post-land x1
  assert.equal(flow.chain, 1);

  const outside = judgeLanding({
    flipAngle: TAU - PERFECT_WINDOW_RAD - 0.01,
    flips: 0,
    airTime,
  });
  assert.equal(outside.kind, 'clean');
});

test('multi-turn score uses the post-landing tier and clean drops one chain step', () => {
  const flow = createFlow();
  const first = land(flow, { kind: 'perfect', error: 0, flips: 1 });
  assert.deepEqual(first, { kind: 'perfect', tierBefore: 1, tierAfter: 1, points: 250, flips: 1, energy: 0 });

  const second = land(flow, { kind: 'perfect', error: 0, flips: 2 });
  assert.deepEqual(second, { kind: 'perfect', tierBefore: 1, tierAfter: 2, points: 700, flips: 2, energy: 0 });
  assert.equal(flow.chain, 2);

  const clean = land(flow, { kind: 'clean', error: 1, flips: 3 });
  assert.deepEqual(clean, { kind: 'clean', tierBefore: 2, tierAfter: 1, points: 300, flips: 3, energy: 0 });
  assert.equal(flow.chain, 1);
  assert.equal(flow.points, 1250);
  assert.deepEqual(flow.stats, { perfects: 2, landings: 3, bestChain: 2 });
});

test('stats track perfect landings and best chain, while near misses add no score or chain', () => {
  const flow = createFlow();
  const stats = flow.stats;
  land(flow, { kind: 'perfect', error: 0, flips: 1 });
  land(flow, { kind: 'perfect', error: 0, flips: 1 });
  const points = flow.points;
  const chain = flow.chain;
  const pulse = nearMiss(flow);
  assert.equal(flow.points, points);
  assert.equal(flow.chain, chain);
  assert.strictEqual(flow.stats, stats, 'stats remain the single mutable source of counters');
  assert.deepEqual(flow.stats, { perfects: 2, landings: 2, bestChain: 2 });
  assert.ok(pulse >= ENERGY_PULSE && pulse <= 1);
});

test('energy pulses are bounded and ease toward chain energy without changing stats', () => {
  const flow = createFlow();
  nearMiss(flow);
  const afterPulse = flow.energy;
  const first = tick(flow, ENERGY_EASE_SECONDS);
  const second = tick(flow, ENERGY_EASE_SECONDS);
  assert.ok(afterPulse <= 1 && afterPulse > 0);
  assert.ok(first < afterPulse && first > 0);
  assert.ok(second < first && second >= 0);

  flow.chain = ENERGY_CHAIN_CAP;
  const beforeRise = flow.energy;
  const risen = tick(flow, ENERGY_EASE_SECONDS);
  assert.ok(risen > beforeRise && risen < 1);
  assert.ok(flow.energy >= 0 && flow.energy <= 1);
});

// A rider aiming within 45ms of level should land most, not all, of their Perfects.
// A rider aiming within 45ms of level should land most, not all, of their Perfects.
test('deterministic 45ms timing jitter stays tuned for the released spin rate', () => {
  // LCG + Box-Muller keeps this diagnostic reproducible across test runs.
  let seed = 0x5eed1234;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed + 1) / 0x100000001;
  };
  const samples = 10000;
  const frameSeconds = 1 / 60;
  const rates = [turnRate({ rate: SPIN_FREE, angle: 0 })];   // speed as it swings through level
  const diagnostics = [];
  for (const spin of rates) {
    const oneTurnSeconds = TAU / spin;
    let hits = 0;
    let snappedHits = 0;
    for (let i = 0; i < samples; i++) {
      const u1 = random();
      const u2 = random();
      const normal = Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * u2);
      const timingSeconds = normal * TIMING_JITTER_STD_MS / 1000;
      // Derive live completed turns and wrapped angle from total airtime
      // around one full turn, rather than forcing flips to one.
      const totalAirTime = oneTurnSeconds + timingSeconds;
      const turns = totalAirTime / oneTurnSeconds;
      const flips = Math.floor(turns);
      const angle = (turns * TAU) % TAU;
      if (judgeLanding({ flipAngle: angle, flips, airTime: totalAirTime }).kind === 'perfect') hits++;

      // Quantise total airtime to a 60Hz frame, then derive the live state
      // from the snapped turn count (37.5 frames for the original spin).
      const snappedAirTime = Math.round(totalAirTime / frameSeconds) * frameSeconds;
      const snappedTurns = snappedAirTime / oneTurnSeconds;
      const snappedFlips = Math.floor(snappedTurns);
      const snappedAngle = (snappedTurns * TAU) % TAU;
      if (judgeLanding({ flipAngle: snappedAngle, flips: snappedFlips, airTime: snappedAirTime }).kind === 'perfect') snappedHits++;
    }
    const rate = hits / samples;
    const snappedRate = snappedHits / samples;
    diagnostics.push({ spin, hits, rate, snappedHits, snappedRate });
    assert.ok(rate >= 0.55 && rate <= 0.75, `${spin} hit rate ${rate} outside 55..75%`);
    assert.ok(snappedRate >= 0.55 && snappedRate <= 0.75, `${spin} 60Hz hit rate ${snappedRate} outside 55..75%`);
  }
  console.log(`perfect jitter diagnostic: window=${PERFECT_WINDOW_RAD.toFixed(4)}rad (${PERFECT_WINDOW_DEG.toFixed(1)}deg) ${diagnostics.map(({ spin, hits, rate, snappedHits, snappedRate }) => `${spin.toFixed(3)}rad/s=${hits}/${samples} (${rate.toFixed(3)}), snapped60Hz=${snappedHits}/${samples} (${snappedRate.toFixed(3)})`).join(' ; ')}`);
});



test('links since the last roof multiply a landing, up to a cap', () => {
  const pay = (links) => land(createFlow(), { flipAngle: 0, flips: 1, airTime: 1, links }).points;
  assert.equal(pay(2), pay(0) * 3); assert.equal(pay(undefined), pay(0)); assert.equal(pay(50), pay(9)); assert.equal(pay(-3), pay(0));
});
