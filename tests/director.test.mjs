import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirector, judge, remember, targetSpeed, pace, reach, stretch, breather, offer, UPGRADES, SPEED_START, SPEED_TOP } from '../director.mjs';

const run = (kind, seconds = 90) => { const d = createDirector(); let v = SPEED_START; for (let t = 0; t < seconds; t += .1) { v = pace(d, v, t, .1); if (Math.round(t * 10) % 9 === 0) judge(d, kind, 1); } return { d, v }; };

test('good riders meet a faster, harder road than untidy ones', () => {
  const good = run('perfect'), poor = run('clean');
  assert.ok(good.v > poor.v + 3, `${good.v} vs ${poor.v}`);
  assert.ok(reach(good.d, 300) > reach(poor.d, 300) + 200);
  assert.ok(good.v <= SPEED_TOP + 1e-9 && poor.v >= SPEED_START);
});
test('pressure eases when riding gets untidy, and never lurches', () => {
  const { d, v } = run('perfect'); const before = targetSpeed(d, 90); for (let i = 0; i < 12; i++) judge(d, 'clean');
  assert.ok(targetSpeed(d, 90) < before - 1);
  assert.ok(Math.abs(pace(d, v, 90, 1 / 60) - v) <= .7 / 60 + 1e-9);
});
test('form carries over in part and stays in range', () => {
  assert.equal(createDirector('junk').skill, 0); assert.ok(createDirector(1).skill < .7);
  assert.ok(remember(0, 1) === .5 && remember(1, 1) === 1 && remember(NaN, .4) === .2);
});
test('every kind of stretch turns up and none repeats back to back', () => {
  const d = createDirector(); let seed = 1; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, seen = Array.from({ length: 80 }, () => stretch(d, random));
  assert.deepEqual(seen.slice(0, 3), ['lantern', 'lift', 'wire']); assert.equal(new Set(seen).size, 6);
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]);
});
test('breathers alternate a choice and the koi', () => {
  const d = createDirector(), seen = Array.from({ length: 12 }, () => breather(d)).filter((x) => x !== 'rest'); assert.deepEqual(seen, ['choice', 'koi', 'choice', 'koi']);
});
test('upgrade offers are two different ones, never maxed, and repeatable', () => {
  const owned = {}; let turn = 0;
  for (let pair; (pair = offer(owned, turn)); turn++) { assert.notEqual(pair[0].id, pair[1].id); assert.deepEqual(pair, offer(owned, turn)); for (const u of pair) assert.ok((owned[u.id] || 0) < u.max); owned[pair[turn % 2].id] = (owned[pair[turn % 2].id] || 0) + 1; assert.ok(turn < 20); }
  assert.ok(UPGRADES.every((u) => u.name && u.text));
});
