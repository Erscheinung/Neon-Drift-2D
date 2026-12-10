// ============================================================
// CITY LIFE: small, bounded details that make the skyline feel inhabited.
// ------------------------------------------------------------
// Pure helpers used by skyline.js. Everything here is decorative: it never
// reads game state and stays dimmer than gameplay surfaces. Every system has a
// fixed cap so cost cannot grow over a long run.
//
//   1. Moods      - per-zone sky/horizon palettes, eased over a few seconds.
//   2. Neon signs - vertical blade signs with a realistic flicker model.
//   3. Windows    - apartments switching on/off one at a time.
//   4. Searchlights, sky traffic, an elevated maglev and a rare "grid pulse".
//
// TODO(you): add a 4th mood, or tune MOOD_EASE_SECONDS to taste.
// TODO(you): give signs short text glyphs (e.g. katakana-like strokes).
// TODO(you): try a rain mood for STORMLINE (cap droplets at ~60).
// ============================================================

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Cheap stable hash -> [0,1). Used for flicker so the same frame time always
// yields the same value (the water reflection redraws signs at the same t).
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ── 1. Moods ────────────────────────────────────────────────────────────────
// Index matches COLOR_PHASES in game.js. Mood 0 is the original palette.
// Colors are [r, g, b]; `beam` tints the searchlights.
export const MOODS = [
  { name: 'PRECISION SKYLINE', top: [10, 4, 32], mid: [42, 10, 58], horizon: [58, 16, 80], glow: [192, 32, 138], beam: [150, 190, 255] },
  { name: 'STORMLINE TRANSIT', top: [4, 14, 34], mid: [14, 40, 62], horizon: [26, 66, 88], glow: [30, 170, 190], beam: [110, 255, 230] },
  { name: 'REACTOR CANOPY',    top: [18, 4, 28], mid: [56, 14, 58], horizon: [90, 26, 66], glow: [230, 80, 120], beam: [255, 170, 110] },
];
const MOOD_EASE_SECONDS = 4;

const MOOD_KEYS = ['top', 'mid', 'horizon', 'glow', 'beam'];

export function createMood() {
  return { to: 0, k: 1, fromColors: mix(MOODS[0], MOODS[0], 0), colors: mix(MOODS[0], MOODS[0], 0) };
}

export function setMoodTarget(mood, index) {
  const next = Math.max(0, Math.min(MOODS.length - 1, Math.floor(Number(index) || 0)));
  if (next === mood.to) return;
  // Blend from whatever is on screen now, so a mid-blend change never snaps.
  mood.fromColors = mood.colors;
  mood.to = next;
  mood.k = 0;
}

export function updateMood(mood, dt) {
  mood.k = clamp01(mood.k + dt / MOOD_EASE_SECONDS);
  const eased = mood.k * mood.k * (3 - 2 * mood.k); // smoothstep
  mood.colors = mix(mood.fromColors, MOODS[mood.to], eased);
  return mood.colors;
}

function mix(A, B, t) {
  const out = {};
  for (const key of MOOD_KEYS) out[key] = A[key].map((v, i) => Math.round(v + (B[key][i] - v) * t));
  return out;
}

export const rgbCss = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// ── 2. Neon blade signs ─────────────────────────────────────────────────────
const SIGN_COLORS = ['#ff2bd6', '#00e5ff', '#ff4d8d', '#00ffcc', '#9945ff'];
const SIGN_CHANCE = 0.4;

// Called once per building at generation time (mid/near layers only).
export function decorateBuilding(b, cfg) {
  if (cfg.detail < 1 || b.w < 50 || b.h < 120 || Math.random() > SIGN_CHANCE) return;
  const w = cfg.detail >= 2 ? rand(11, 16) : rand(8, 11);
  const h = Math.min(b.h * 0.45, rand(44, 96));
  b.sign = {
    dx: Math.random() < 0.5 ? 4 : b.w - w - 4,
    dy: rand(14, Math.max(16, b.h * 0.3)),
    w, h,
    color: pick(SIGN_COLORS),
    bars: 3 + Math.floor(Math.random() * 4),
    seed: Math.random() * 1000,
    dying: Math.random() < 0.12,          // a tube that never fully lights
    nextGlitch: rand(2, 15),
    glitchUntil: 0,
  };
}

// Flicker model: steady hum, occasional sputter bursts, rare dying tubes.
export function signLevel(sign, t) {
  if (sign.dying) return hash(Math.floor(t * 12) + sign.seed) > 0.72 ? 0.65 : 0.25;
  if (t >= sign.nextGlitch && t >= sign.glitchUntil) {
    sign.glitchUntil = t + rand(0.2, 0.8);
    sign.nextGlitch = sign.glitchUntil + rand(6, 20);
  }
  if (t < sign.glitchUntil) return hash(Math.floor(t * 20) + sign.seed) > 0.45 ? 1 : 0.12;
  return 0.95;
}

export function drawSign(ctx, b, x, cfg, t, boost = 0) {
  const s = b.sign;
  const level = Math.min(1, signLevel(s, t) + boost);
  const sx = x + s.dx, sy = b.top + s.dy;
  const a = Math.min(1, (cfg.alpha + 0.2) * level);
  // Cheap glow: two widening translucent plates instead of shadowBlur.
  ctx.fillStyle = s.color;
  ctx.globalAlpha = 0.08 * a;
  ctx.fillRect(sx - 9, sy - 9, s.w + 18, s.h + 18);
  ctx.globalAlpha = 0.16 * a;
  ctx.fillRect(sx - 4, sy - 4, s.w + 8, s.h + 8);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#07020f';
  ctx.fillRect(sx, sy, s.w, s.h);
  ctx.globalAlpha = a;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = 1;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(sx + 0.75, sy + 0.75, s.w - 1.5, s.h - 1.5);
  // Glyph bars: alternating widths read as stacked characters.
  const step = s.h / (s.bars + 1);
  for (let i = 1; i <= s.bars; i++) {
    const bw = (i % 2 ? 0.62 : 0.38) * s.w;
    ctx.fillRect(sx + (s.w - bw) / 2, sy + i * step - 1.5, bw, 3);
  }
  ctx.globalAlpha = 1;
}

// ── 3 + 4. Ambient city systems ─────────────────────────────────────────────
const MAX_CRAFT = 3;
const WINDOW_TOGGLE_EVERY = 0.4; // seconds

export function createCityLife(viewW, viewH, skyHeight) {
  return {
    windowTimer: 0,
    beams: [
      { base: 0.22, speed: 0.17, phase: rand(0, 6), spread: 0.05 },
      { base: 0.71, speed: 0.13, phase: rand(0, 6), spread: 0.06 },
    ],
    craft: [],
    nextCraftAt: rand(2, 6),
    rail: { y: skyHeight * 0.5, offset: 0, pylonGap: 150 },
    train: null,
    nextTrainAt: rand(6, 14),
    pulse: { x: -1, nextAt: rand(35, 60) },
    viewW, viewH, skyHeight,
  };
}

export function updateCityLife(life, dt, t, layers) {
  // Windows: flip one random lit window per tick in mid/near layers. Returns
  // the flipped window so the renderer can repaint its cache.
  let toggled = null;
  life.windowTimer += dt;
  if (life.windowTimer >= WINDOW_TOGGLE_EVERY) {
    life.windowTimer = 0;
    const layer = layers[1 + Math.floor(Math.random() * (layers.length - 1))];
    const b = layer && pick(layer.buildings);
    if (b && b.windows.length) {
      const win = pick(b.windows);
      win.off = !win.off;
      toggled = { layer, b, win };
    }
  }

  // Sky traffic: spawn up to MAX_CRAFT, cull once off-screen.
  if (t >= life.nextCraftAt && life.craft.length < MAX_CRAFT) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    life.craft.push({
      x: dir > 0 ? -30 : life.viewW + 30,
      y: rand(0.07, 0.3) * life.viewH,
      vx: dir * rand(35, 85),
      size: rand(0.7, 1.3),
      phase: Math.random() * 6,
    });
    life.nextCraftAt = t + rand(4, 11);
  }
  for (let i = life.craft.length - 1; i >= 0; i--) {
    const c = life.craft[i];
    c.x += c.vx * dt;
    if (c.x < -60 || c.x > life.viewW + 60) life.craft.splice(i, 1);
  }

  // Maglev: rail scrolls with the far/mid parallax; a train passes now and then.
  life.rail.offset = (life.rail.offset + 10 * dt) % life.rail.pylonGap;
  if (!life.train && t >= life.nextTrainAt) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const len = rand(160, 240);
    life.train = { x: dir > 0 ? -len : life.viewW, len, vx: dir * rand(120, 170), cars: 4 + Math.floor(Math.random() * 3) };
  }
  if (life.train) {
    const tr = life.train;
    tr.x += tr.vx * dt;
    if (tr.x > life.viewW + 20 || tr.x + tr.len < -20) {
      life.train = null;
      life.nextTrainAt = t + rand(20, 35);
    }
  }

  // Grid pulse: a rare brightness wave sweeping left to right across signs.
  if (life.pulse.x < 0 && t >= life.pulse.nextAt) life.pulse.x = 0;
  if (life.pulse.x >= 0) {
    life.pulse.x += 700 * dt;
    if (life.pulse.x > life.viewW + 200) { life.pulse.x = -1; life.pulse.nextAt = t + rand(40, 70); }
  }
  return toggled;
}

// Extra sign brightness near the travelling pulse front (0 when idle).
export function pulseBoost(life, x) {
  if (life.pulse.x < 0) return 0;
  const d = Math.abs(x - life.pulse.x);
  return d > 120 ? 0 : 0.6 * (1 - d / 120);
}

export function drawSearchlights(ctx, life, mood, t) {
  const len = life.skyHeight * 1.15;
  for (const beam of life.beams) {
    const bx = beam.base * life.viewW;
    const by = life.skyHeight;
    const a = -Math.PI / 2 + Math.sin(t * beam.speed + beam.phase) * 0.55;
    const g = ctx.createLinearGradient(bx, by, bx + Math.cos(a) * len, by + Math.sin(a) * len);
    g.addColorStop(0, rgbCss(mood.beam, 0.11));
    g.addColorStop(1, rgbCss(mood.beam, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a - beam.spread) * len, by + Math.sin(a - beam.spread) * len);
    ctx.lineTo(bx + Math.cos(a + beam.spread) * len, by + Math.sin(a + beam.spread) * len);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawSkyTraffic(ctx, life, t) {
  for (const c of life.craft) {
    const dir = Math.sign(c.vx);
    const w = 7 * c.size;
    // Faint light trail behind the craft.
    ctx.fillStyle = 'rgba(160,140,255,0.12)';
    ctx.fillRect(dir > 0 ? c.x - 26 * c.size : c.x + w, c.y + 1, 26 * c.size, 1);
    ctx.fillStyle = '#140a26';
    ctx.fillRect(c.x, c.y, w, 2.2 * c.size);
    // Nav lights: steady red tail, white strobe every ~1.2 s.
    ctx.fillStyle = 'rgba(255,60,90,0.85)';
    ctx.fillRect(dir > 0 ? c.x - 1 : c.x + w, c.y, 1.5, 1.5);
    if ((t + c.phase) % 1.2 < 0.08) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fillRect(dir > 0 ? c.x + w : c.x - 1.5, c.y - 0.5, 2, 2);
    }
  }
}

// Drawn between the far and mid layers so mid/near buildings occlude it.
export function drawMaglev(ctx, life, mood) {
  const { y, offset, pylonGap } = life.rail;
  ctx.fillStyle = '#0c0618';
  ctx.fillRect(0, y, life.viewW, 4);
  ctx.fillStyle = rgbCss(mood.glow, 0.28);
  ctx.fillRect(0, y, life.viewW, 1);
  ctx.fillStyle = '#0c0618';
  for (let x = -offset; x < life.viewW + pylonGap; x += pylonGap) {
    ctx.fillRect(x, y + 4, 3, life.skyHeight - y - 4);
  }
  const tr = life.train;
  if (!tr) return;
  ctx.fillStyle = '#150b2a';
  ctx.fillRect(tr.x, y - 7, tr.len, 7);
  const carLen = tr.len / tr.cars;
  ctx.fillStyle = 'rgba(110,235,255,0.55)';
  for (let i = 0; i < tr.cars; i++) {
    ctx.fillRect(tr.x + i * carLen + 3, y - 5, carLen - 6, 2);
  }
  // Headlight on the leading end.
  ctx.fillStyle = 'rgba(255,240,220,0.8)';
  ctx.fillRect(tr.vx > 0 ? tr.x + tr.len - 2 : tr.x, y - 6, 2, 3);
}
