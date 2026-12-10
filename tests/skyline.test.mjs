import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Headless harness: a Proxy-backed fake 2D context that records calls and
// asserts every numeric argument is finite (NaN coordinates silently blank a
// canvas in browsers, so catch them here).
function loadSkyline({ width = 800, height = 600 } = {}) {
  let scheduled = null;
  let canvases = 0;
  const calls = {};
  const gradient = { addColorStop(_, color) { assert.ok(!/NaN|undefined/.test(color), `bad color ${color}`); } };
  function makeCanvas() {
    canvases++;
    const context = new Proxy({}, {
      get(target, key) {
        if (key in target) return target[key];
        return (...args) => {
          for (const arg of args) if (typeof arg === 'number') assert.ok(Number.isFinite(arg), `${String(key)} got ${arg}`);
          calls[key] = (calls[key] || 0) + 1;
          if (String(key).includes('Gradient')) return gradient;
          return undefined;
        };
      },
      set(target, key, value) {
        if (typeof value === 'string') assert.ok(!/NaN|undefined/.test(value), `${String(key)} = ${value}`);
        target[key] = value;
        return true;
      },
    });
    return { style: {}, getContext: () => context };
  }
  const output = makeCanvas();
  let now = 0;
  const sandbox = {
    Math,
    performance: { now: () => now },
    window: { innerWidth: width, innerHeight: height, devicePixelRatio: 1, addEventListener() {} },
    document: { hidden: false, getElementById: () => output, createElement: makeCanvas },
    requestAnimationFrame: fn => { scheduled = fn; },
    createAmbientState: () => ({}), updateCrows() {}, drawCrows() {}, updateWind() {}, drawWind() {},
  };
  // Mirror ES-module scoping: city-life.js runs in its own function scope and
  // only its exported names are visible to skyline.js.
  const strip = src => src.replace(/import[\s\S]*?from '\.\/[\w-]+\.js';/g, '');
  const unexport = src => src.replace(/export (function|const) /g, '$1 ');
  const cityLife = readFileSync(new URL('../city-life.js', import.meta.url), 'utf8');
  const exported = [...cityLife.matchAll(/export (?:function|const) (\w+)/g)].map(m => m[1]);
  const source = `const { ${exported.join(', ')} } = (() => { ${unexport(cityLife)}\n return { ${exported.join(', ')} }; })();\n`
    + unexport(strip(readFileSync(new URL('../skyline.js', import.meta.url), 'utf8')));
  vm.runInNewContext(`${source}\nglobalThis.handle = initSkyline();`, sandbox);
  return {
    handle: sandbox.handle,
    calls,
    canvasCount: () => canvases,
    // Simulate display refreshes with +/-0.4 ms of timer jitter.
    tick(ms, frames) {
      const start = now;
      for (let i = 1; i <= frames; i++) { now = start + i * ms + (i % 2 ? 0.4 : -0.4); scheduled(now); }
    },
    // Advance in 40 ms steps (slower than the 60 fps cap, so every step renders).
    run(seconds) {
      const end = now + seconds * 1000;
      while (now < end) { now += 40; scheduled(now); }
    },
  };
}

test('skyline renders minutes of frames with finite geometry and no per-frame canvases', () => {
  for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const sky = loadSkyline(size);
    const initial = sky.canvasCount();
    sky.run(180);
    assert.equal(sky.canvasCount(), initial, 'frames must not allocate canvases');
    assert.ok(sky.calls.fillRect > 1000);
  }
});

test('backdrop keeps pace with the display and caps high refresh rates', () => {
  for (const [hz, expected] of [[60, 60], [90, 60], [120, 60]]) {
    const sky = loadSkyline();
    const before = sky.calls.clearRect || 0;
    sky.tick(1000 / hz, hz * 5);
    const fps = (sky.calls.clearRect - before) / 5;
    assert.ok(Math.abs(fps - expected) <= 1.5, `${hz} Hz display rendered ${fps} fps`);
  }
});

test('mood changes are accepted at any time and keep rendering valid', () => {
  const sky = loadSkyline();
  for (let i = 0; i < 9; i++) {
    sky.handle.setMood(i % 3);
    sky.run(2.5);
  }
  sky.handle.setMood(99); // out of range must clamp, not throw
  sky.run(1);
});
