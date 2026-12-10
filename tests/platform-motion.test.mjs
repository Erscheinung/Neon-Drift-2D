import test from 'node:test';
import assert from 'node:assert/strict';
import { motionProfile, motionLevel, platformOffset, MOTION_START_M, MOTION_FULL_M, MAX_AMPLITUDE, MAX_SPEED } from '../platform-motion.mjs';

const Y_MIN = -1, Y_MAX = 2.5;

test('no platform moves before the motion start distance', () => {
  assert.equal(motionLevel(0), 0);
  assert.equal(motionLevel(MOTION_START_M), 0);
  assert.equal(motionLevel(NaN), 0);
  for (let i = 0; i < 200; i++) {
    const p = motionProfile(i, motionLevel(MOTION_START_M - 1));
    assert.equal(p.enabled, false);
    assert.equal(platformOffset(12.3, p, 1, Y_MIN, Y_MAX), 0);
  }
});

test('share of moving platforms ramps from ~30% to ~70% with distance', () => {
  const share = level => {
    let n = 0;
    for (let i = 0; i < 1000; i++) n += motionProfile(i, level).enabled ? 1 : 0;
    return n / 1000;
  };
  const early = share(motionLevel(MOTION_START_M + 1));
  const late = share(motionLevel(MOTION_FULL_M));
  assert.ok(early > 0.2 && early < 0.4, `early share ${early}`);
  assert.ok(late > 0.6 && late < 0.8, `late share ${late}`);
  assert.equal(motionLevel(MOTION_FULL_M * 3), 1);
});

test('motion stays inside the height band, amplitude cap and a riding-safe speed', () => {
  for (const level of [0.05, 0.5, 1]) {
    for (let i = 0; i < 150; i++) {
      const p = motionProfile(i, level);
      assert.ok(p.amplitude <= MAX_AMPLITUDE + 1e-9 && p.speed <= MAX_SPEED + 1e-9);
      for (const base of [-1, -0.8, 0, 1, 2.3, 2.5]) {
        let previous = platformOffset(0, p, base, Y_MIN, Y_MAX);
        for (let t = 1 / 60; t < 60; t += 1 / 60) {
          const offset = platformOffset(t, p, base, Y_MIN, Y_MAX);
          assert.ok(Math.abs(offset) <= MAX_AMPLITUDE + 1e-9);
          assert.ok(base + offset >= Y_MIN - 1e-9 && base + offset <= Y_MAX + 1e-9);
          // Max vertical deck speed amplitude*speed = 0.66 u/s; allow float slack.
          assert.ok(Math.abs(offset - previous) * 60 <= MAX_AMPLITUDE * MAX_SPEED + 1e-6, 'deck moves too fast to ride');
          previous = offset;
        }
      }
    }
  }
});

test('late-game motion is clearly visible, not a barely-there wobble', () => {
  let big = 0;
  for (let i = 0; i < 500; i++) {
    const p = motionProfile(i, 1);
    if (p.enabled && p.amplitude >= 0.4) big++;
  }
  assert.ok(big > 100, `only ${big} large movers`);
});

test('profiles are deterministic and never consume terrain randomness', () => {
  const original = Math.random;
  Math.random = () => { throw new Error('terrain RNG consumed'); };
  try {
    assert.deepEqual(motionProfile(42, 0.7), motionProfile(42, 0.7));
  } finally {
    Math.random = original;
  }
});
