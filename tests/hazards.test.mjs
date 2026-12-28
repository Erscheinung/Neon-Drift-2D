import test from 'node:test';
import assert from 'node:assert/strict';
import { beamHits, canPlaceHazard, earlyBy, CLEAR_ROOFS, BEAM_REACH, HAZARD_TOP, hazardAt } from '../hazards.mjs';

const at = (x, y) => ({ left: x - .5, right: x + .5, bottom: y - .3, top: y + .3 });
const beam = angle => ({ x: 0, y: 0, angle, length: 3, width: .15 });

test('a leaning beam hits where it is drawn, not in its mirror image', () => {
  // three.js: a positive rotation carries the top of the beam to the left
  const angle = .7, tip = { x: -Math.sin(angle) * 1.4, y: Math.cos(angle) * 1.4 };
  assert.equal(beamHits(beam(angle), at(tip.x, tip.y)), true);
  assert.equal(beamHits(beam(angle), at(-tip.x, tip.y)), false);
  assert.equal(beamHits(beam(-angle), at(-tip.x, tip.y)), true);
});

test('an upright beam has no invisible padding and nothing beyond its ends', () => {
  assert.equal(beamHits(beam(0), at(.56, 0)), true);
  assert.equal(beamHits(beam(0), at(.60, 0)), false);
  assert.equal(beamHits(beam(0), at(0, 1.79)), true);
  assert.equal(beamHits(beam(0), at(0, 1.81)), false);
});

// The live flight: boost 12.5, glide that fades between .42 s and .66 s, then a dive.
function flight(hold, drop, speed) {
  let y = 0, vy = 12.5, x = 0, bonus = 4.5, glide = 0; const path = [], dt = 1 / 60;
  for (let t = 0; t < 3 && !(vy < 0 && y <= drop); t += dt) {
    let g = vy < 0 ? -58 : -32;
    if (t < hold && glide < .66) { glide += dt; let k = Math.max(0, Math.min(1, (glide - .42) / .24)); k = k * k * (3 - 2 * k); g = -8.5 - 23.5 * k; }
    vy = Math.max(-32, vy + g * dt); y += vy * dt; bonus = Math.max(0, bonus - 2.5 * dt); x += (speed + bonus) * dt; path.push([x, y]);
  }
  return { x, path };
}

test('any roof that may carry a hazard can be flown over from the roof before it', () => {
  let placed = 0;
  for (let speed = 9; speed <= 20; speed++) for (const drop of [-1, 0, 1]) for (const rise of [-1, 0, 1]) for (const before of [1.9, 3, 4, 5.2]) for (const width of [2.4, 3.5, 5]) for (const after of [1.9, 3, 5.2]) for (const takeOff of [2.4, 4]) {
    if (!canPlaceHazard(CLEAR_ROOFS, before, width, after, speed, rise, takeOff)) continue;
    placed++;
    const early = earlyBy(before, width, speed, rise), far = flight(1, drop, speed), beam = early + before + hazardAt(width), name = `speed ${speed} step ${drop} ${before}/${width}/${after}`;
    assert.ok(early <= takeOff - .7, `${name}: must leave before the roof begins`);
    assert.ok(far.x >= early + before + width + after + .5, `${name}: falls short`);
    const over = far.path.filter(([x]) => Math.abs(x - beam) < BEAM_REACH);
    assert.ok(over.every(([, y]) => y > HAZARD_TOP + rise), `${name}: too low over the beam`);
  }
  assert.ok(placed > 100, `only ${placed} layouts allowed`);
});

test('hazards never stand on neighbouring roofs', () => {
  assert.equal(canPlaceHazard(CLEAR_ROOFS - 1, 4, 3, 3, 13), false);
  assert.equal(canPlaceHazard(CLEAR_ROOFS, 4, 3, 3, 13), true);
  assert.equal(canPlaceHazard(CLEAR_ROOFS, 5, 5, 5, 9), false);
});
