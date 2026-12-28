import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCourse,
  simulateJump,
  PHRASES,
  PLATFORM_Y_MIN,
  PLATFORM_Y_MAX,
  PLATFORM_W_MIN,
  PLATFORM_W_MAX,
  GAP_MIN,
  GAP_MAX,
} from '../phrases.mjs';

const FINISH_SPAN = 48;
const COURSE_ROOFS = 8;

function startFor(seed) {
  return (seed * 53) % 701; // samples 0..700 m, including both motion ramps
}

function speedFor(distance, cap = false) {
  return cap ? 30 : 8 + 4 * Math.min(1, distance / 650);
}

// Build a contiguous route. `gap` belongs to the roof just emitted, so the
// next call's distance is advanced by width + gap exactly like spawnPlatform.
function buildRoute(seed, { cap = false, extra = 8 } = {}) {
  const course = createCourse(seed);
  const startDistance = startFor(seed);
  const startSpeed = speedFor(startDistance, cap);
  const roofs = [];
  let distance = startDistance;
  let lastY = 1;
  const finish = startDistance + FINISH_SPAN;

  for (let i = 0; i < 20; i++) {
    const roof = course.next({ distance, speed: startSpeed, lastY });
    roofs.push({ ...roof, distance });
    distance += roof.width + roof.gap;
    lastY = roof.y;
    if (distance >= finish && roofs.length >= COURSE_ROOFS && roof.boundary === 'finish') break;
  }

  // A failed final landing is resolved only by appending real generated
  // lookahead, never by declaring an imaginary finish at a bad roof.
  for (let i = 0; i < extra; i++) {
    const result = simulateJump({ course: roofs, fromY: 1, sourceWidth: 5, sourceGap: 3, speed: startSpeed, distance: startDistance });
    if (result.survivable) break;
    const roof = course.next({ distance, speed: startSpeed, lastY });
    roofs.push({ ...roof, distance });
    distance += roof.width + roof.gap;
    lastY = roof.y;
  }
  return { roofs, startDistance, startSpeed, distance, result: simulateJump({ course: roofs, fromY: 1, sourceWidth: 5, sourceGap: 3, speed: startSpeed, distance: startDistance }) };
}

function collectRoofs(seed, count = 36) {
  const course = createCourse(seed);
  const roofs = [];
  let distance = startFor(seed);
  let lastY = 1;
  const speed = speedFor(distance);
  for (let i = 0; i < count; i++) {
    const roof = course.next({ distance, speed, lastY });
    roofs.push({ ...roof, distance });
    distance += roof.width + roof.gap;
    lastY = roof.y;
  }
  return roofs;
}

test('seeded course is deterministic, bounded, contiguous, and exposes all named phrases', () => {
  const a = buildRoute('violet courier');
  const b = buildRoute('violet courier');
  assert.deepEqual(a.roofs, b.roofs);
  assert.ok(a.roofs.length >= COURSE_ROOFS);
  const allNames = new Set();
  for (let seed = 0; seed < 100; seed++) for (const roof of collectRoofs(seed, 24)) allNames.add(roof.phrase);
  assert.deepEqual(allNames, new Set(PHRASES));
  for (let i = 0; i < a.roofs.length; i++) {
    const roof = a.roofs[i];
    assert.ok(roof.width >= PLATFORM_W_MIN && roof.width <= PLATFORM_W_MAX);
    assert.ok(roof.gap >= GAP_MIN && roof.gap <= GAP_MAX);
    assert.ok(roof.y >= PLATFORM_Y_MIN && roof.y <= PLATFORM_Y_MAX);
    assert.ok(['start', 'middle', 'finish'].includes(roof.boundary));
    if (i > 0) assert.equal(roof.distance, a.roofs[i - 1].distance + a.roofs[i - 1].width + a.roofs[i - 1].gap);
  }
});

test('phrase instances are stable motifs with exactly two recovery roofs', () => {
  const roofs = collectRoofs(42, 60);
  for (let i = 0; i < roofs.length;) {
    const start = roofs[i];
    const instance = roofs.filter(roof => roof.instance === start.instance);
    assert.ok(instance.length >= 2, `${start.phrase} should be a mini-sequence`);
    assert.ok(instance.every(roof => roof.phrase === start.phrase));
    assert.equal(instance[0].boundary, 'start');
    assert.equal(instance.at(-1).boundary, 'finish');
    if (start.role === 'demanding') {
      if (i + instance.length + 2 > roofs.length) break; // incomplete trailing lookahead
      const recovery = roofs.slice(i + instance.length, i + instance.length + 2);
      assert.equal(recovery.length, 2);
      assert.ok(recovery.every(roof => roof.phrase === 'rest' && roof.role === 'recovery' && roof.forgiving && !roof.allowHazard));
    }
    i += instance.length;
  }
  const demandContours = roofs.filter(roof => roof.phrase === 'terrace climb').map(roof => roof.y);
  assert.ok(demandContours.length >= 2);
  assert.ok(new Set(demandContours.map(y => y.toFixed(3))).size > 1, 'terrace instances should vary');
});

test('simulator follows live scroll/physics, checks opposite deck motion, and allows cap skips', () => {
  const early = simulateJump({ fromY: 1, toY: 1, sourceWidth: 5, targetWidth: 5, gap: 3, speed: 8, moving: false });
  assert.equal(early.survivable, true);
  assert.equal(early.frames, 40);
  assert.ok(Math.abs(early.worldDistance - 7.775277777777767) < 1e-9);

  const moving = simulateJump({ fromY: 1, toY: 1, sourceWidth: 5, targetWidth: 5, gap: 3, speed: 8, distance: 650 });
  assert.equal(moving.survivable, true);
  assert.deepEqual(moving.motionCasesChecked, [
    { source: -1, target: 1 },
    { source: 1, target: -1 },
    { source: -1, target: -1 },
    { source: 1, target: 1 },
  ]);
  assert.ok(moving.motionCasesChecked.some(pair => pair.source < 0 && pair.target > 0));
  assert.ok(moving.motionCasesChecked.some(pair => pair.source > 0 && pair.target < 0));

  const cap = buildRoute(17, { cap: true });
  assert.equal(cap.result.survivable, true, cap.result.reason);
  assert.equal(cap.startSpeed, 30);
  assert.ok(cap.result.skipped >= 1, 'cap route should exercise downstream skips');
  for (const step of cap.result.trace) assert.ok(step.worldDistance > 30 * step.time && step.worldDistance < 34.5 * step.time, 'every jump covers scroll plus a fading kick');
});

test('10,000 contiguous routes survive with distance-derived starts, motif and geometry variety, under 20s', () => {
  const started = performance.now();
  const phraseNames = new Set();
  const motifKeys = new Set();
  const geometryKeys = new Set();
  const lengths = [];
  let capSamples = 0;
  for (let seed = 0; seed < 10_000; seed++) {
    const route = buildRoute(seed, { cap: seed % 10 === 0 });
    assert.equal(route.result.survivable, true, `seed ${seed} @ ${route.startDistance}m: ${route.result.reason ?? 'unsurvivable'}`);
    assert.ok(route.roofs.length >= COURSE_ROOFS, `seed ${seed} route too short`);
    lengths.push(route.roofs.length);
    if (route.startSpeed === 30) capSamples++;
    for (const roof of route.roofs) {
      phraseNames.add(roof.phrase);
      geometryKeys.add(`${roof.width.toFixed(3)}:${roof.gap.toFixed(3)}:${roof.y.toFixed(3)}`);
    }
    for (let i = 0; i < route.roofs.length;) {
      const start = route.roofs[i];
      const instance = route.roofs.filter(roof => roof.instance === start.instance);
      motifKeys.add(`${start.phrase}:${instance.length}:${instance.map(roof => Math.round(roof.y * 100)).join(',')}`);
      i += instance.length;
    }
  }
  assert.deepEqual(new Set(PHRASES), phraseNames);
  assert.ok(motifKeys.size > 9_000, `only ${motifKeys.size} motif routes varied`);
  assert.ok(geometryKeys.size > 50_000, `only ${geometryKeys.size} geometry tuples varied`);
  assert.ok(Math.min(...lengths) >= COURSE_ROOFS && Math.max(...lengths) <= COURSE_ROOFS + 8);
  assert.equal(capSamples, 1_000);
  assert.ok(performance.now() - started < 20_000, 'route search exceeded 20s');
});

// The director can send the hardest terrain to a strong rider who is still slow.
test('full difficulty still has a route at opening speeds', () => {
  for (const speed of [9, 12, 15, 20]) for (let seed = 0; seed < 250; seed++) {
    const course = createCourse(seed * 7 + speed), roofs = []; let distance = 700, lastY = 1;
    for (let i = 0; i < 16; i++) { const roof = course.next({ distance, speed, lastY }); roofs.push({ ...roof, distance }); distance += roof.width + roof.gap; lastY = roof.y; }
    let result; for (let end = 8; end <= 16; end++) { result = simulateJump({ course: roofs.slice(0, end), fromY: 1, sourceWidth: 5, sourceGap: 3, speed, distance: 700 }); if (result.survivable) break; }
    assert.equal(result.survivable, true, `seed ${seed} at ${speed}: ${result.reason}`);
  }
});
