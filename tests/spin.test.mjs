import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpin, stepSpin, turnRate, resetSpin, chooseTrick, SPIN_FREE, SPIN_HELD, SPIN_START } from '../spin.mjs';

const ride = (spin, held, seconds, dt = 1 / 120) => { for (let t = 0; t < seconds - 1e-9; t += dt) stepSpin(spin, held, dt); return spin; };

test('spin builds and fades with momentum instead of snapping', () => {
  const s = createSpin(); stepSpin(s, false, 1 / 60);
  assert.ok(s.rate > SPIN_START && s.rate < SPIN_FREE * 0.5);
  ride(s, false, 0.6); assert.ok(s.rate > SPIN_FREE * 0.95);
  stepSpin(s, true, 1 / 60); assert.ok(s.rate > SPIN_FREE * 0.85, 'opening up does not stop it dead');
  ride(s, true, 0.8); assert.ok(Math.abs(s.rate - SPIN_HELD) < 0.2);
});

test('it hangs near level and whips past upside down', () => {
  assert.ok(turnRate({ rate: 5, angle: Math.PI }) > turnRate({ rate: 5, angle: 0 }) * 1.5);
});

test('turns count up and barely depend on frame rate', () => {
  const a = ride(createSpin(), false, 1.2, 1 / 50), b = ride(createSpin(), false, 1.2, 1 / 200);
  assert.ok(a.turns >= 1);
  assert.ok(Math.abs(a.turns * Math.PI * 2 + a.angle - b.turns * Math.PI * 2 - b.angle) < 0.25);
  resetSpin(a); assert.deepEqual(a, createSpin());
});

test('the road decides the trick', () => {
  assert.equal(chooseTrick(1, 3), 'back'); assert.equal(chooseTrick(-1, 0), 'front');
  assert.deepEqual([0, 1, 2, 3].map(n => chooseTrick(0, n)), ['roll', 'back', 'whirl', 'front']);
});
