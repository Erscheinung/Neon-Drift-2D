import test from 'node:test';
import assert from 'node:assert/strict';
import { runHour, nightAmount, moonPhase, NIGHT_AT, SUNRISE_AT } from '../daytime.mjs';

test('a run opens at the local hour, is dark by NIGHT_AT and light at sunrise', () => {
  for (let h = 0; h < 24; h += .25) {
    const at0 = runHour(h, 0);
    assert.ok(Math.abs(nightAmount(at0) - nightAmount(h)) < .15, `start ${h} shows ${at0}`);
    assert.ok(nightAmount(runHour(h, NIGHT_AT)) > .95, `night for ${h}`);
    assert.ok(nightAmount(runHour(h, SUNRISE_AT + 10)) < .1, `sunrise for ${h}`);
  }
});
test('the sky never jumps or runs backwards', () => {
  for (let h = 0; h < 24; h += .5) {
    let last = runHour(h, 0);
    for (let s = .1; s < 400; s += .1) {
      const now = runHour(h, s); if (now < last && last - now > 23) { last = now; continue; }
      assert.ok(now >= last - 1e-9 && now - last < .2, `${h} at ${s.toFixed(1)}: ${last} -> ${now}`); last = now;
    }
  }
});
test('moon phase matches known new and full moons', () => {
  const near = (d, p) => { const v = Math.abs(moonPhase(new Date(d)) - p); return Math.min(v, 1 - v) < .03; };
  assert.ok(near('2024-04-08T18:21Z', 0)); assert.ok(near('2024-09-18T02:34Z', .5));
});
