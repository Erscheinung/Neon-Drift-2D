// ============================================================
// SKYLINE: procedural neon-city backdrop, pure 2D canvas.
// ------------------------------------------------------------
// Renders a crisp animated cyberpunk skyline onto #skyline-canvas: a deep
// indigo sky with moon, clouds and stars; three parallax building layers
// (far / mid / near) of procedurally generated skyscrapers with lit window
// grids and neon roof edges (static parts cached per layer); a rippling water reflection along the bottom;
// and a readability overlay dimming the vertical gameplay band. Self-contained:
// owns its canvas, its rAF loop, and all geometry (generated once, redrawn
// cheaply each frame). No three.js. Ambient — never reads game state.
// ============================================================

import {
  createAmbientState,
  updateCrows, drawCrows,
  updateWind, drawWind,
} from './ambient.js';
import {
  createMood, setMoodTarget, updateMood, rgbCss,
  decorateBuilding, drawSign,
  createCityLife, updateCityLife, pulseBoost,
  drawSearchlights, drawSkyTraffic, drawMaglev,
} from './city-life.js';

// --- Neon palette -------------------------------------------------------
const NEON = {
  cyan: '#00e5ff',
  magenta: '#ff2bd6',
  pink: '#ff4d8d',
  purple: '#9945ff',
  teal: '#00ffcc',
  amber: '#ffb020',
};

// Sky stops + horizon glow now come from the active mood (city-life.js MOODS).

// Backdrop frame cap, and the margin that keeps edge glow inside a layer cache.
const FRAME_MS = 1000 / 60;
const CACHE_PAD = 12;

// Water occupies the bottom fraction of the viewport.
const WATER_FRACTION = 0.22;

// Layer configs, back-to-front. Each biases toward 1-2 hues so the city reads
// cohesive rather than rainbow. Nearer = taller, brighter, faster, more detail.
const LAYERS = [
  {
    name: 'far',
    speed: 6,           // px/sec scroll
    baseTop: 0.34,      // building tops start around this fraction of skyHeight
    heightRange: [0.18, 0.42],
    widthRange: [40, 90],
    gap: [6, 18],
    alpha: 0.42,
    saturation: 0.55,
    accents: [NEON.purple, NEON.magenta],
    windowChance: 0.42,
    windowSize: 3,
    detail: 0,
  },
  {
    name: 'mid',
    speed: 14,
    baseTop: 0.42,
    heightRange: [0.28, 0.58],
    widthRange: [55, 120],
    gap: [10, 26],
    alpha: 0.62,
    saturation: 0.8,
    accents: [NEON.cyan, NEON.purple],
    windowChance: 0.5,
    windowSize: 4,
    detail: 1,
  },
  {
    name: 'near',
    speed: 30,
    baseTop: 0.5,
    heightRange: [0.4, 0.78],
    widthRange: [80, 170],
    gap: [16, 40],
    alpha: 0.9,
    saturation: 1,
    accents: [NEON.cyan, NEON.magenta, NEON.amber],
    windowChance: 0.6,
    windowSize: 5,
    detail: 2,
  },
];

// --- Small deterministic-ish RNG helpers (used only at generation time) ---
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// Desaturate toward the sky tone so far layers recede.
function desaturate(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const gray = 0.3 * r + 0.59 * g + 0.11 * b;
  const mix = (c) => Math.round(c + (gray - c) * (1 - amount));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// ========================================================================
// Building generation. All randomness lives here so per-frame draw is stable.
// ========================================================================
function makeBuilding(cfg, x, skyHeight) {
  const w = randInt(cfg.widthRange[0], cfg.widthRange[1]);
  const h = skyHeight * rand(cfg.heightRange[0], cfg.heightRange[1]);
  const top = skyHeight - h;
  const accent = pick(cfg.accents);

  // Top shape: flat, stepped (a smaller box set on top), or antenna beacon.
  const shapeRoll = Math.random();
  const shape = shapeRoll < 0.5 ? 'flat' : shapeRoll < 0.8 ? 'stepped' : 'antenna';

  // Precompute the window grid once. Windows are a padded lattice of small
  // lit rects; each stores whether it's lit and a phase for occasional flicker.
  const winSize = cfg.windowSize;
  const gapPx = Math.max(2, Math.round(winSize * 0.8));
  const padX = Math.max(3, Math.round(w * 0.1));
  const padTop = Math.max(6, Math.round(winSize * 2));
  const cols = Math.max(0, Math.floor((w - padX * 2 + gapPx) / (winSize + gapPx)));
  const rows = Math.max(0, Math.floor((h - padTop + gapPx) / (winSize + gapPx)));
  const windows = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (Math.random() > cfg.windowChance) continue;
      windows.push({
        dx: padX + c * (winSize + gapPx),
        dy: padTop + r * (winSize + gapPx),
        color: Math.random() < 0.7 ? accent : pick(cfg.accents),
        // ~12% of windows flicker; store a random phase + speed.
        flicker: Math.random() < 0.12,
        phase: Math.random() * Math.PI * 2,
        speed: rand(0.6, 2.2),
      });
    }
  }

  // Stepped roof: a narrower box stacked on top.
  let step = null;
  if (shape === 'stepped') {
    const sw = w * rand(0.4, 0.7);
    const sh = h * rand(0.12, 0.22);
    step = { w: sw, h: sh, dx: (w - sw) / 2 };
  }

  // Antenna: a thin mast with a beacon that pulses.
  let antenna = null;
  if (shape === 'antenna') {
    antenna = {
      dx: w * rand(0.4, 0.6),
      height: h * rand(0.12, 0.3),
      phase: Math.random() * Math.PI * 2,
    };
  }

  const flickering = windows.filter((win) => win.flicker);
  const building = { x, w, h, top, accent, shape, step, antenna, windows, flickering, winSize };
  decorateBuilding(building, cfg); // optional neon blade sign (city-life.js)
  return building;
}

// Fill an infinite strip so it comfortably overflows the viewport (for wrap).
function generateLayer(cfg, viewW, skyHeight) {
  const buildings = [];
  let x = 0;
  const overflow = viewW + cfg.widthRange[1] * 2;
  while (x < overflow) {
    const b = makeBuilding(cfg, x, skyHeight);
    buildings.push(b);
    x += b.w + randInt(cfg.gap[0], cfg.gap[1]);
  }
  return { cfg, buildings, offset: 0, stripWidth: x };
}

// ========================================================================
// Sky elements (moon, clouds, stars) — generated once per resize.
// ========================================================================
function generateSky(viewW, viewH) {
  const stars = [];
  const starCount = Math.round((viewW * viewH) / 14000);
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: Math.random() * viewW,
      y: Math.random() * viewH * 0.5,
      r: rand(0.4, 1.3),
      phase: Math.random() * Math.PI * 2,
      speed: rand(0.4, 1.6),
    });
  }

  const clouds = [];
  const cloudCount = 4;
  for (let i = 0; i < cloudCount; i++) {
    clouds.push({
      x: Math.random() * viewW,
      y: rand(viewH * 0.06, viewH * 0.24),   // upper sky only — never over the play zone
      w: rand(viewW * 0.3, viewW * 0.7),
      h: rand(viewH * 0.035, viewH * 0.08),
      alpha: rand(0.03, 0.06),               // fainter so it never obscures gameplay
      color: Math.random() < 0.5 ? NEON.magenta : NEON.purple,
      speed: rand(2, 6),
    });
  }

  const moon = {
    x: viewW * rand(0.62, 0.82),
    y: viewH * rand(0.14, 0.26),
    r: Math.min(viewW, viewH) * rand(0.05, 0.08),
    drift: 0,
  };

  return { stars, clouds, moon };
}

// ========================================================================
// Main entry point.
// ========================================================================
export function initSkyline() {
  const canvas = document.getElementById('skyline-canvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let dpr = 1;
  let viewW = 0;
  let viewH = 0;
  let skyHeight = 0;
  let waterTop = 0;
  let layers = [];
  let sky = null;
  let ambient = null;
  let life = null;
  let beacons = [];
  const surfaces = []; // one cached strip per layer
  const mood = createMood();
  let moodColors = mood.colors;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    waterTop = viewH * (1 - WATER_FRACTION);
    skyHeight = waterTop; // buildings stand on the waterline
    layers = LAYERS.map((cfg) => generateLayer(cfg, viewW, skyHeight));
    layers.forEach(buildCache);
    beacons = [makeBeacon(1.5, 0), makeBeacon(2.5, 6)];
    sky = generateSky(viewW, viewH);
    ambient = createAmbientState(viewW, viewH);
    life = createCityLife(viewW, viewH, skyHeight);
  }

  // --- Drawing routines -------------------------------------------------

  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, skyHeight);
    g.addColorStop(0, rgbCss(moodColors.top));
    g.addColorStop(0.55, rgbCss(moodColors.mid));
    g.addColorStop(1, rgbCss(moodColors.horizon));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewW, skyHeight);

    // Magenta horizon glow band just above the waterline.
    const bandH = skyHeight * 0.28;
    const hg = ctx.createLinearGradient(0, skyHeight - bandH, 0, skyHeight);
    hg.addColorStop(0, rgbCss(moodColors.glow, 0));
    hg.addColorStop(1, rgbCss(moodColors.glow, 0.5));
    ctx.fillStyle = hg;
    ctx.fillRect(0, skyHeight - bandH, viewW, bandH);
  }

  function drawStars(t) {
    for (const s of sky.stars) {
      const tw = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase);
      ctx.globalAlpha = 0.2 + tw * 0.6;
      ctx.fillStyle = '#dfe8ff';
      ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
  }

  function drawMoon() {
    const m = sky.moon;
    const x = (m.x + m.drift) % (viewW + m.r * 2);
    const grd = ctx.createRadialGradient(x, m.y, 0, x, m.y, m.r * 2.4);
    grd.addColorStop(0, 'rgba(255,240,220,0.95)');
    grd.addColorStop(0.35, 'rgba(255,180,220,0.55)');
    grd.addColorStop(1, 'rgba(255,120,200,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, m.y, m.r * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,245,235,0.95)';
    ctx.beginPath();
    ctx.arc(x, m.y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawClouds() {
    for (const c of sky.clouds) {
      const x = c.x % (viewW + c.w) - c.w * 0.5;
      const grd = ctx.createRadialGradient(x, c.y, 0, x, c.y, c.w * 0.5);
      grd.addColorStop(0, rgba(c.color, c.alpha));
      grd.addColorStop(1, rgba(c.color, 0));
      ctx.fillStyle = grd;
      ctx.save();
      ctx.translate(x, c.y);
      ctx.scale(1, c.h / (c.w * 0.5));
      ctx.beginPath();
      ctx.arc(0, 0, c.w * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --- Layer caches -----------------------------------------------------
  // Everything that never changes (silhouettes, glowing roof edges, steady
  // windows, antenna masts) is painted once per resize into one strip canvas
  // per layer. Frames then blit the strip and draw only the animated parts, so
  // the costly shadowBlur never runs inside the frame loop.

  function bodyColor(cfg) {
    return desaturate('#0d0518', cfg.saturation < 1 ? 0.6 : 0.85);
  }

  function paintStatic(c, b, x, cfg) {
    // Silhouette body.
    c.fillStyle = bodyColor(cfg);
    c.fillRect(x, b.top, b.w, b.h);

    // Stepped roof box.
    if (b.step) {
      c.fillRect(x + b.step.dx, b.top - b.step.h, b.step.w, b.step.h);
    }

    // Neon roof edge (top) + one side edge in the accent color.
    c.strokeStyle = rgba(b.accent, cfg.alpha);
    c.lineWidth = cfg.detail >= 1 ? 2 : 1;
    c.shadowColor = desaturate(b.accent, cfg.saturation);
    c.shadowBlur = cfg.detail >= 1 ? 8 : 3;
    c.beginPath();
    c.moveTo(x, b.top + b.h);
    c.lineTo(x, b.top);
    c.lineTo(x + b.w, b.top);
    c.stroke();
    c.shadowBlur = 0;

    // Steady windows (flickering ones are drawn live).
    c.globalAlpha = cfg.alpha;
    for (const win of b.windows) {
      if (win.off || win.flicker) continue;
      c.fillStyle = win.color;
      c.fillRect(x + win.dx, b.top + win.dy, b.winSize, b.winSize);
    }
    c.globalAlpha = 1;

    // Antenna mast.
    if (b.antenna) {
      const ax = x + b.antenna.dx;
      c.strokeStyle = rgba(b.accent, cfg.alpha * 0.8);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(ax, b.top);
      c.lineTo(ax, b.top - b.antenna.height);
      c.stroke();
    }
  }

  function buildCache(layer, index) {
    const { cfg, buildings, stripWidth } = layer;
    let top = skyHeight;
    for (const b of buildings) {
      const roof = Math.max(b.step ? b.step.h : 0, b.antenna ? b.antenna.height : 0);
      top = Math.min(top, b.top - roof);
    }
    top = Math.floor(top - CACHE_PAD);
    // Reuse canvases across resizes (mobile browsers are slow to free them).
    const surface = surfaces[index] || (surfaces[index] = document.createElement('canvas'));
    surface.width = Math.ceil((stripWidth + CACHE_PAD * 2) * dpr);
    surface.height = Math.ceil((skyHeight - top) * dpr);
    const c = surface.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, CACHE_PAD * dpr, -top * dpr);
    for (const b of buildings) paintStatic(c, b, b.x, cfg);
    layer.cache = { surface, c, top, w: surface.width / dpr, h: surface.height / dpr };
  }

  // A steady window was switched on or off: repaint just that square.
  function repaintWindow({ layer, b, win }) {
    if (win.flicker) return;
    const { c } = layer.cache;
    const x = b.x + win.dx, y = b.top + win.dy;
    c.fillStyle = bodyColor(layer.cfg);
    c.fillRect(x, y, b.winSize, b.winSize);
    if (win.off) return;
    c.globalAlpha = layer.cfg.alpha;
    c.fillStyle = win.color;
    c.fillRect(x, y, b.winSize, b.winSize);
    c.globalAlpha = 1;
  }

  // Pre-rendered antenna beacon (dot plus glow), faded by the pulse each frame.
  function makeBeacon(radius, blur) {
    const half = radius + blur + 2;
    const surface = document.createElement('canvas');
    surface.width = surface.height = Math.ceil(half * 2 * dpr);
    const c = surface.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = NEON.pink;
    c.shadowColor = NEON.pink;
    c.shadowBlur = blur;
    c.beginPath();
    c.arc(half, half, radius, 0, Math.PI * 2);
    c.fill();
    return { surface, half };
  }

  // Animated parts of one building: flickering windows, beacon and sign.
  function drawLive(b, x, cfg, t) {
    for (const win of b.flickering) {
      if (win.off) continue; // switched off by city-life window toggling
      const f = Math.sin(t * win.speed + win.phase);
      if (f < -0.3) continue; // occasionally off
      ctx.globalAlpha = Math.max(0, Math.min(1, cfg.alpha * (0.55 + 0.45 * f)));
      ctx.fillStyle = win.color;
      ctx.fillRect(x + win.dx, b.top + win.dy, b.winSize, b.winSize);
    }

    if (b.antenna) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + b.antenna.phase);
      const { surface, half } = beacons[cfg.detail >= 1 ? 1 : 0];
      ctx.globalAlpha = cfg.alpha * pulse;
      ctx.drawImage(surface, x + b.antenna.dx - half, b.top - b.antenna.height - half, half * 2, half * 2);
    }
    ctx.globalAlpha = 1;

    if (b.sign) drawSign(ctx, b, x, cfg, t, pulseBoost(life, x));
  }

  // Draw a full parallax layer: two copies of the strip cover the wrap.
  function drawLayer(layer, t) {
    const { cfg, buildings, stripWidth, cache } = layer;
    ctx.globalAlpha = 1;
    for (let dx = -layer.offset; dx < viewW; dx += stripWidth) {
      ctx.drawImage(cache.surface, dx - CACHE_PAD, cache.top, cache.w, cache.h);
    }
    for (const b of buildings) {
      // Wrap: shift by whole strip widths so x lands in the visible range.
      let x = b.x - layer.offset;
      x = ((x % stripWidth) + stripWidth) % stripWidth;
      if (x > viewW) x -= stripWidth; // allow buildings straddling left edge
      if (x + b.w < 0 || x > viewW) continue;
      drawLive(b, x, cfg, t);
    }
  }

  // Water + reflection: mirror the near layer downward with wobble + scanlines.
  function drawWater(t) {
    // Base water gradient.
    const g = ctx.createLinearGradient(0, waterTop, 0, viewH);
    g.addColorStop(0, '#1a0630');
    g.addColorStop(1, '#050010');
    ctx.fillStyle = g;
    ctx.fillRect(0, waterTop, viewW, viewH * WATER_FRACTION);

    // Mirror the near layer into the water with a horizontal wobble.
    const near = layers[layers.length - 1];
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterTop, viewW, viewH - waterTop);
    ctx.clip();
    // Flip vertically about the waterline.
    ctx.translate(0, waterTop * 2);
    ctx.scale(1, -1);
    const wobble = Math.sin(t * 1.5) * 3;
    ctx.translate(wobble, 0);
    drawLayer(near, t);
    ctx.restore();

    // Horizontal scanline breaks over the reflection to sell the ripple.
    ctx.globalAlpha = 1;
    const lineGap = 4;
    ctx.fillStyle = 'rgba(5,0,16,0.35)';
    for (let y = waterTop; y < viewH; y += lineGap) {
      const off = Math.sin((y + t * 30) * 0.15) * 1;
      ctx.fillRect(0, y + off, viewW, 1.5);
    }

    // Magenta sheen along the waterline.
    const sheen = ctx.createLinearGradient(0, waterTop - 4, 0, waterTop + 10);
    sheen.addColorStop(0, rgbCss(moodColors.glow, 0.4));
    sheen.addColorStop(1, rgbCss(moodColors.glow, 0));
    ctx.fillStyle = sheen;
    ctx.fillRect(0, waterTop - 4, viewW, 14);
  }

  // Readability overlay: darken the vertical middle band where the bike flies,
  // and apply an overall dim so neon foreground pops.
  function drawOverlay() {
    const g = ctx.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, 'rgba(5,0,16,0.28)');
    g.addColorStop(0.35, 'rgba(5,0,16,0.5)');
    g.addColorStop(0.65, 'rgba(5,0,16,0.5)');
    g.addColorStop(1, 'rgba(5,0,16,0.32)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  // --- Animation loop ---------------------------------------------------
  let last = performance.now();
  let due = last;

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    // Render at up to 60 fps. The 2 ms tolerance matters: comparing the gap
    // since the last render with an exact frame time skips on timer jitter and
    // lands well below the target rate.
    if (now < due - 2) return;
    due = Math.max(due + FRAME_MS, now);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1; // clamp after tab-switch / stalls
    const t = now / 1000;

    // Advance scroll + drift.
    for (const layer of layers) {
      layer.offset = (layer.offset + layer.cfg.speed * dt) % layer.stripWidth;
    }
    sky.moon.drift += dt * 1.5;
    for (const c of sky.clouds) c.x += c.speed * dt;
    updateCrows(ambient, dt, t, viewW, viewH);
    updateWind(ambient, dt, t, viewW, viewH);
    moodColors = updateMood(mood, dt);
    const toggled = updateCityLife(life, dt, t, layers);
    if (toggled) repaintWindow(toggled);

    ctx.clearRect(0, 0, viewW, viewH);
    drawSky();
    drawStars(t);
    drawMoon();
    drawSearchlights(ctx, life, moodColors, t);
    drawClouds();
    drawSkyTraffic(ctx, life, t);
    drawWind(ctx, ambient);
    drawCrows(ctx, ambient, t);
    // Far layer, then the maglev, so mid/near buildings occlude the rail.
    drawLayer(layers[0], t);
    drawMaglev(ctx, life, moodColors);
    for (let i = 1; i < layers.length; i++) drawLayer(layers[i], t);
    drawWater(t);
    drawOverlay();

  }

  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
  // Handle for the game: ease the sky toward a zone's mood (index into MOODS).
  return { setMood: (index) => setMoodTarget(mood, index) };
}
