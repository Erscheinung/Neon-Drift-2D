import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import audio from './audio.js';
import { showLeaderboard, closeLeaderboard, isLeaderboardOpen, fetchGlobalBest, submitRun, setLeaderboardPlayAgainHandler, getPlayerName } from './highscore.js';
import { createRun, tickRun, recordLanding } from './progression.mjs';
import { motionProfile, motionLevel, motionSpan, platformOffset } from './platform-motion.mjs';
import { createMarquee } from './marquee.js';
import { beamHits, canPlaceHazard, hazardAt } from './hazards.mjs';
import { createCourse } from './phrases.mjs';
import { createFlow, land as landFlow, nearMiss as flowNearMiss, tick as tickFlow } from './flow.mjs';
import { runHour, localHour, isNight, NIGHT_AT, SUNRISE_AT } from './daytime.mjs';
import { createCity, loadTexture } from './city.js';
import { createDecks } from './decks.js';
import { createProps } from './props.js';
import { createCourier } from './courier.js';
import { createTrail } from './trail.js';
import { createSpin, resetSpin, stepSpin, chooseTrick, trickName } from './spin.mjs';
import { createWonders, koiWave } from './wonders.js';
import { createDirector, judge, remember, pace as drivePace, reach, tension, stretch, breather, offer, SPEED_START, SPEED_TOP } from './director.mjs';
let run = createRun();
let riderRecord = 0;
try { riderRecord = Number(localStorage.getItem('neondrift_rider_seconds')) || 0; } catch {}

// ============================================================
// SECTION 1: CONSTANTS & CONFIG
// ============================================================

const BIKE_SCREEN_X    = -3;
const GRAVITY          = -32;
const BOOST_IMPULSE    = 12.5;
const BOOST_FORWARD    = 4.5;   // forward kick added to scroll on boost
const BOOST_FUEL_COST  = 0.34;  // fuel drained per boost (>=3 boosts on a full tank)
const BOOST_FUEL_LAND  = 0.34;  // fuel refilled on a clean landing
const BOOST_FUEL_REGEN = 0.12;  // passive fuel/sec while grounded
const GLIDE_GRAVITY    = -8.5;  // reduced gravity while holding (glide/lift)
const DIVE_GRAVITY     = -58;   // extra pull when diving (released after apex, falling)
const MAX_FALL_SPEED   = -32;
const MAX_RISE_SPEED   = 17;
const COYOTE_TIME      = 0.11;  // grace window to boost after leaving ground
const INITIAL_SCROLL   = SPEED_START;   // director.mjs sets the pace from here to SPEED_TOP
const SCROLL_MAX       = SPEED_TOP;
const LIFT_FULL        = 0.42;  // seconds of full glide in one flight
const LIFT_GONE        = 0.66;  // by now the pads have no lift left
const TAP_BUFFER       = 0.12;  // a tap this early still counts
const LANTERN_IMPULSE  = 11.5;
const HOP_IMPULSE      = 10.5;
const FORWARD_DECAY    = 2.5;   // how fast the boost-forward bonus bleeds off
const PLATFORM_Y_MIN   = -1;
const PLATFORM_Y_MAX   = 2.5;
const GAP_MIN          = 1.8;
const GAP_MAX          = 5.5;
const PLATFORM_W_MIN   = 2.4;
const PLATFORM_W_MAX   = 8;
const POOL_SIZE        = 24;
const BIKE_HW          = 0.5;
const BIKE_HH          = 0.3;
const MIN_DEATH_Y      = -3.4;  // just out of reach of the lowest roof, while you are still in frame
const BASE_FOV         = 72;
const CAMERA_LAG       = 6;
// The scooter always turns in the air. Gliding steadies it and letting go spins
// it faster, so how long you hold decides whether you touch down level.

const SHARD_POOL_SIZE  = 10;
const SHARD_VALUE      = 250;   // base points per shard, scaled by score.multiplier
const SHARD_HW         = 0.55;  // half-extents for pickup AABB
const SHARD_HH         = 0.55;
const SHARD_SPIN       = 2.4;   // rad/s
const SHARD_BOB_AMP    = 0.18;
const SHARD_BOB_SPEED  = 2.2;

const DRONE_W          = 0.7;
const DRONE_H          = 0.5;
const LASER_W          = 0.15;
const LASER_H          = 2.2;
const TRACK_CLAMP      = 0.9;   // max +/- Y a tracking drone drifts from its base
const TRACK_EASE       = 1.8;   // ease rate toward bike Y
const TRACK_RANGE      = 6;     // only tracks when this close to bike in X
const SWEEP_ARC        = 0.7;   // radians of half-swing for a sweeping laser

const BLINK_WARN       = 0.18;  // seconds an electric gate crackles before it closes

// ============================================================
// SECTION 2: RENDERER, ART & CAMERA
// ============================================================

const params   = new URLSearchParams(location.search);
const calm     = matchMedia('(prefers-reduced-motion: reduce)');
const canvas   = document.getElementById('game-canvas');
const elCta    = document.getElementById('start-cta');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // art is graded in display space
renderer.autoClear = false;                             // town first, then the ride over it
let pixelRatio = Math.min(window.devicePixelRatio, 1.75);

const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 100);
const cameraBase = { x: 0, y: 3, z: 10, height: 13 };

let city, decks, props, trail, trickSheet, wonders;
try {
  city = await createCity();
  [decks, props, trickSheet] = await Promise.all([createDecks(city.atlas), createProps(scene), loadTexture('./assets/city/tricks.webp')]);
} catch (error) {
  elCta.textContent = 'The town could not load. Check your connection and reload.';
  throw error;
}

const shipCell = city.atlas.ship.cells;
const courier = createCourier({
  scene, screenX: BIKE_SCREEN_X,
  atlas: {
    texture: props.ship, worldWidth: 2.08, worldHeight: 2.08,
    cells: Object.fromEntries(Object.entries(shipCell).map(([name, [col, row]]) => [name, { u0: col / 4, v0: 1 - row / 2, u1: (col + 1) / 4, v1: 1 - (row + 1) / 2 }])),
    tricks: { texture: trickSheet, cells: Object.fromEntries(['roll', 'whirl'].flatMap((name, half) => Array.from({ length: 8 }, (_, i) => [name + i, { u0: i % 4 / 4, v0: 1 - (half * 2 + (i >> 2)) / 4, u1: (i % 4 + 1) / 4, v1: 1 - (half * 2 + (i >> 2) + 1) / 4 }]))) },
    scarfAnchor: [-0.05, 0.76], exhaustAnchor: [-0.72, 0.06], headlight: [0.62, 0.08], pads: [[-0.5, -0.27], [0.48, -0.27]],
  },
});
courier.group.children[0].position.y = 0.561;           // every pose stands on its hover pads
for (const part of courier.group.children) if (part.renderOrder <= 0) part.position.y = 0.561;
scene.traverse((o) => { if (o.isMesh) o.renderOrder += 40; });
[trail, wonders] = await Promise.all([createTrail(scene), createWonders(scene, city.atlas)]);
const marquee = await createMarquee(scene);
wonders.useLetters(props.sheet);

// Frame the same amount of road ahead on every screen; phones step back.
function layout() {
  const w = window.innerWidth, h = window.innerHeight, aspect = w / h;
  const width = Math.max(11.5, Math.min(24, 13 * aspect)), lead = aspect < 1 ? 0.28 : 0.25;
  cameraBase.height = width / aspect;
  cameraBase.x = BIKE_SCREEN_X + width * (0.5 - lead);
  cameraBase.z = cameraBase.height / (2 * Math.tan(BASE_FOV * Math.PI / 360));
  camera.aspect = aspect;
  camera.position.x = cameraBase.x; camera.position.z = cameraBase.z;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  city.resize(w, h);
}
layout();
window.addEventListener('resize', layout);
const riderLine = () => cameraBase.height * 0.083;      // rider sits a little below centre

const toScreen = new THREE.Vector3();
function screenOf(x, y) { toScreen.set(x, y, 0).project(camera); return toScreen; }

function buildPlatform() { return decks.build(); }
// Rail and collision box always share one width.
function resizePlatform(group, width) { decks.resize(group, width, platformSerial); }

// ============================================================
// SECTION 5: WORLD STATE & OBJECT POOLS
// ============================================================

const worldGroup = new THREE.Group();
scene.add(worldGroup);

// Platform pool
const platformPool   = [];
const activePlatforms = [];
let   spawnCursorX   = 8;
let   lastPlatformY  = 1;
let   scrollSpeed    = INITIAL_SCROLL;
let   totalDistance  = 0;
let platformSerial = 0;
let standingPlatform = null;
let course = createCourse((Math.random() * 2 ** 32) >>> 0);

for (let i = 0; i < POOL_SIZE; i++) {
  const plat = {
    group: buildPlatform(5),
    x: 0, y: 0, width: 5,
    active: false,
    surfaceY: 0,
  };
  plat.group.visible = false;
  worldGroup.add(plat.group);
  platformPool.push(plat);
}

// Obstacle pool. Four variants across two base types: patrol/tracking drones
// and blink/sweep lasers. Dimensions come from pooled consts (former known
// debt: w/h were hardcoded here and re-set again in spawnObstacle).
// Everything that is not a roof: wires and the koi share the landing rules, lanterns do not.
const KOI_RIDE = 7.6, LANTERN_REACH = 1.55;
let director = createDirector(savedForm()), theme = 'rest', owned = {}, turns = 0, choice = null, links = [];
function savedForm() { try { return Number(localStorage.getItem('neondrift_form')) || 0; } catch { return 0; } }
const thing = (group, kind) => { group.visible = false; worldGroup.add(group); return { group, kind }; };
const extras = { wire: [0, 1].map(() => thing(wonders.wire(), 'wire')), koi: [thing(wonders.koi(KOI_RIDE), 'koi')] };
const lanternPool = Array.from({ length: 12 }, (_, i) => ({ ...thing(wonders.lantern(), 'lantern'), phase: i * 1.7 })), activeLanterns = [];
const badges = [wonders.badge(), wonders.badge()];

const obstaclePool   = [];
const activeObstacles = [];

// [type, variant] mix: 2 patrol drones, 2 tracking drones, 2 blink lasers, 2 sweep lasers.
const OBSTACLE_KINDS = [
  ['drone', 'patrol'], ['drone', 'patrol'],
  ['drone', 'track'],  ['drone', 'track'],
  ['laser', 'blink'],  ['laser', 'blink'],
  ['laser', 'sweep'],  ['laser', 'sweep'],
];

for (const [type, variant] of OBSTACLE_KINDS) {
  const isDrone = type === 'drone';
  const obj = {
    group:    isDrone ? props.drone() : props.gate(LASER_H, variant === 'sweep'),
    type,
    variant,
    x: 0, y: 0,
    w: isDrone ? DRONE_W : LASER_W,
    h: isDrone ? DRONE_H : LASER_H,
    active:   false,
    baseY:    0,
    phaseOffset: Math.random() * Math.PI * 2,
    blinkTimer:  0,
    blinkOn:     true,
    sweepAngle:  0,
  };
  obj.group.visible = false;
  worldGroup.add(obj.group);
  obstaclePool.push(obj);
}

// Letters drifting over the gaps
const shardPool   = [];
const activeShards = [];

for (let i = 0; i < SHARD_POOL_SIZE; i++) {
  const shard = {
    group: props.letter(),
    x: 0, y: 0,
    baseY: 0,
    phaseOffset: Math.random() * Math.PI * 2,
    active: false,
  };
  shard.group.visible = false;
  worldGroup.add(shard.group);
  shardPool.push(shard);
}

// ============================================================
// SECTION 7: PHYSICS & INPUT
// ============================================================

const physics = {
  y: 1.5,
  vy: 0,
  prevY: 1.5,         // Y at start of frame; used for swept landing (anti-tunnel)
  isGrounded: false,
  coyote: 0,          // time since left ground; boost allowed while < COYOTE_TIME
  airTime: 0,         // time spent airborne this jump
  spin: createSpin(),
  trick: 'back', tricks: 0,
  forwardBonus: 0,    // decaying horizontal speed kick from a boost
  glide: 0,           // seconds of lift used this flight
  buffer: 0,          // seconds left in which an early tap still counts
  hops: 0,            // mid-air hops left (Second wind)
  carry: 0,           // seconds the paper crane still holds you
  boostFuel: 1,       // 0..1 stamina; boost gated on > 0, refills on clean landing
  _landedThisFrame: false,
  _landImpact: 0,
};

const input = {
  held: false,
  justPressed: false,
  justReleased: false,
};

window.addEventListener('keydown', e => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) pressGameControl(e); // start audio inside the user gesture
  }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') {
    input.held = false;
    input.justReleased = true;
  }
});

// iOS Safari has had different Pointer Events support across versions and
// embedded browsers.  Bind one input path per browser, with a touch fallback,
// rather than relying on pointer events alone.  `touch-action: none` in CSS
// also makes this a game gesture instead of a browser zoom/scroll gesture.
function pressGameControl(event) {
  event.preventDefault();
  // Only capture on the canvas: launch overlays are hidden during this press.
  if (event.pointerId != null && event.currentTarget === canvas) {
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  input.justPressed = true;
  input.held = true;

  // The launch screens sit above the canvas, so their press must be able to
  // start a game immediately instead of waiting for a later synthetic event.
  if (gamePhase === 'IDLE' || (gamePhase === 'DEAD' && deathLockout <= 0)) {
    startGame();
  }
}

function releaseGameControl(event) {
  input.held = false;
  input.justReleased = true;
}

function bindGameControls(element) {
  element.addEventListener('contextmenu', event => {
    if (event.target.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
  });
  if (window.PointerEvent) {
    element.addEventListener('pointerdown', pressGameControl, { passive: false });
    element.addEventListener('pointerup', releaseGameControl, { passive: false });
    element.addEventListener('pointercancel', releaseGameControl, { passive: false });
  } else {
    element.addEventListener('touchstart', pressGameControl, { passive: false });
    element.addEventListener('touchend', releaseGameControl, { passive: false });
    element.addEventListener('touchcancel', releaseGameControl, { passive: false });
    element.addEventListener('mousedown', pressGameControl);
    window.addEventListener('mouseup', releaseGameControl);
  }
}

bindGameControls(canvas);

// Releases can land outside the canvas or on an overlay that was just hidden.
window.addEventListener('pointerup', releaseGameControl);
window.addEventListener('pointercancel', releaseGameControl);
window.addEventListener('touchend', releaseGameControl, { passive: false });
window.addEventListener('touchcancel', releaseGameControl, { passive: false });
canvas.addEventListener('lostpointercapture', releaseGameControl);
window.addEventListener('blur', () => {
  input.held = false;
  consumeInput();
});

function consumeInput() {
  input.justPressed  = false;
  input.justReleased = false;
}

function updatePhysics(delta) {
  physics.prevY = physics.y; // remember pre-integration Y for swept landing test
  // Choose gravity by input state: hold = glide (float), otherwise gravity;
  // once past apex with no hold, dive harder for tight-gap control.
  let g;
  if (physics.isGrounded) {
    g = GRAVITY;
    // Slow passive regen keeps the meter topped up between hops.
    if (physics.boostFuel < 1) {
      physics.boostFuel = Math.min(1, physics.boostFuel + BOOST_FUEL_REGEN * delta);
    }
  } else if (input.held && physics.glide < LIFT_GONE) {
    // Lift is strong at first, then fades: long flights are earned with lanterns and hops.
    physics.glide += delta;
    const k = Math.max(0, Math.min(1, (physics.glide - LIFT_FULL) / (LIFT_GONE - LIFT_FULL)));
    g = GLIDE_GRAVITY + (GRAVITY - GLIDE_GRAVITY) * k * k * (3 - 2 * k);
  } else if (physics.vy < 0) {
    g = DIVE_GRAVITY;
  } else {
    g = GRAVITY;
  }

  physics.buffer = Math.max(0, physics.buffer - delta);
  if (physics.carry > 0) {                       // held by the crane: rise to roof height, then let go gently
    physics.carry -= delta; physics.vy = physics.carry > 0 ? Math.max(-6, Math.min(15, (4.6 - physics.y) * 7)) : 5; g = 0; physics.glide = 0;
  }
  physics.vy += g * delta;
  physics.vy = Math.max(physics.vy, MAX_FALL_SPEED);
  physics.vy = Math.min(physics.vy, MAX_RISE_SPEED);
  physics.y += physics.vy * delta;

  // Forward boost bonus decays back toward 0
  if (physics.forwardBonus > 0) {
    physics.forwardBonus = Math.max(0, physics.forwardBonus - FORWARD_DECAY * delta);
  }

  if (!physics.isGrounded) {
    physics.coyote += delta;
    physics.airTime += delta;
    // Flip only meaningfully when actually tumbling through air time
    if (physics.carry <= 0) stepSpin(physics.spin, input.held, delta, 1 + .2 * (owned.spin || 0));
  }
}

// ============================================================
// SECTION 8: PROCEDURAL GENERATION
// ============================================================

function acquirePlatform() {
  const p = platformPool.pop();
  if (!p) return null;
  activePlatforms.push(p);
  p.active = true;
  p.hasObstacle = false;
  p.motion = motionProfile(platformSerial++, motionLevel(reach(director, totalDistance, run.seconds)));
  p.kind = 'roof'; p.sink = 0; p.sinking = false; p.sinks = false;
  p.group.visible = true;
  return p;
}

function releasePlatform(p) {
  p.active = false;
  p.group.visible = false;
  (p.kind === 'roof' ? platformPool : extras[p.kind]).push(p);
}

// 0 at the start, 1 near 650 m of effective road: real distance plus how well you ride.
function difficulty() {
  return Math.min(1, Math.max(0, reach(director, totalDistance, run.seconds)) / 650);
}

let clearRoofs = 0, lastGap = 9, lastTop = 0, lastWidth = 2.4;
function spawnPlatform() {
  const d = difficulty();
  // Where the rider will be when this roof arrives decides how hard it is.
  const ahead = Math.max(0, reach(director, totalDistance + spawnCursorX - BIKE_SCREEN_X, run.seconds));
  const roof = course.next({ distance: ahead, speed: scrollSpeed, lastY: lastPlatformY });
  const p = acquirePlatform();
  if (!p) return;
  lastPlatformY = roof.y;
  resizePlatform(p.group, roof.width);
  p.width    = roof.width;
  p.x        = spawnCursorX;
  p.y        = roof.y;
  p.baseY    = roof.y;
  p.surfaceY = roof.y + 0.2;
  p.group.position.set(p.x + p.width / 2, p.y, 0);
  spawnCursorX += roof.width + roof.gap;
  if (roof.boundary === 'start') theme = roof.role === 'recovery' ? breather(director) : stretch(director, Math.random);
  p.offset = platformOffset(run.seconds, p.motion, p.baseY, PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  furnish(p, roof);

  // Letters trace the arc of a good jump: over the gap, or above a wide roof.
  if (Math.random() < 0.35 + 0.4 * d && shardPool.length > 0) {
    if (Math.random() < 0.65) spawnShard(p.x + p.width + roof.gap * (0.3 + Math.random() * 0.4), p.y + 1.4 + Math.random() * 1.2);
    else spawnShard(p.x + p.width * (0.3 + Math.random() * 0.4), p.surfaceY + 1 + Math.random());
  }
  // Only demanding roofs carry a hazard, and the two after them never do.
  // Nothing electric in the first seconds, however good the last run was.
  const fits = canPlaceHazard(clearRoofs, lastGap, roof.width, roof.gap, scrollSpeed, p.baseY + .2 - lastTop, lastWidth) && clearOfExtras(p); lastGap = roof.gap; lastWidth = roof.width; clearRoofs++;
  const span = p.motion.enabled ? motionSpan(p.motion, p.baseY, PLATFORM_Y_MIN, PLATFORM_Y_MAX) : { travel: 0, shift: 0 };
  lastTop = p.baseY + .2 + (p.sinks ? -.95 : span.shift - span.travel);
  if (roof.allowHazard && fits && totalDistance > 60 && theme !== 'wire' && theme !== 'lift' && !p.sinks && obstaclePool.length > 0 && Math.random() < (theme === 'gates' ? 1 : (0.22 + 0.6 * d) * (.55 + tension(run.seconds) * .7))) { spawnObstacle(p); if (p.hasObstacle) { clearRoofs = 0; lastTop = p.baseY + .2; } }
}

// Nothing that asks for a tap or a landing may hang over a hazard.
function clearOfExtras(p) {
  const mid = p.x + hazardAt(p.width);
  return !activePlatforms.some((q) => (q.kind === 'wire' || q.kind === 'koi') && q.x < p.x + p.width + 2 && q.x + q.width > p.x - 2) && !activeLanterns.some((l) => Math.abs(l.x - mid) < 3);
}

// What a stretch adds on top of its roofs. Roofs stay reachable without any of it.
function furnish(p, roof) {
  const end = p.x + p.width, v = scrollSpeed + 3.6;
  if (theme === 'lantern' && roof.boundary === 'start') {
    const n = Math.min(6, 3 + Math.floor(director.skill * 3.5)), high = p.surfaceY + 2.5;
    for (let i = 0; i < n; i++) spawnLantern(end + v * (.34 + i * .58), Math.min(5.6, high + i * .30 + (i % 2) * .25));
    for (let i = 1; i < n; i++) spawnShard(end + v * (.05 + i * .58), Math.min(6.4, high + i * .3 + 1.5));
  } else if (theme !== 'wire' && theme !== 'koi' && theme !== 'choice' && roof.role !== 'recovery' && !(theme === 'gates') && platformSerial % 3 === 0 && !activeObstacles.some((o) => Math.abs(o.group.position.x - end) < 6)) {
    spawnLantern(end + roof.gap * .5 + v * .06, p.surfaceY + 2.5);
  }
  if (theme === 'lift') Object.assign(p.motion, { enabled: true, amplitude: Math.max(p.motion.amplitude, .75), speed: Math.max(p.motion.speed, 1.0) });
  if (theme === 'gates') p.motion.enabled = false;
  if (theme === 'sink') { p.sinks = true; p.motion.enabled = false; }
  if (theme === 'wire' && roof.boundary === 'start') spawnWire(end - .4, p.surfaceY + 1.35, v * (1.15 + director.skill * .5));
  if (theme === 'koi' && roof.boundary === 'start') spawnKoi(p.x + 1.2);
  if (theme === 'choice') {
    p.motion.enabled = false;
    if (roof.boundary === 'start') { const pair = offer(owned, turns); if (pair) { turns++; choice = { roof: p, at: p.width * .72, pair, done: 0, t: 0 }; choice.pair.forEach((u, i) => { wonders.setBadge(badges[i], u.badge); badges[i].visible = true; }); showChoice(); } }
  }
}

function spawnLantern(x, y) {
  const l = lanternPool.pop(); if (!l) return;
  Object.assign(l, { x, y, baseY: y, used: false }); l.group.visible = true; l.group.position.set(x, y, 0); activeLanterns.push(l);
}
function releaseLantern(l) { l.group.visible = false; lanternPool.push(l); }
function spawnWire(x, y, length) {
  const w = extras.wire.pop(); if (!w) return; const sag = .35 + length * .03;
  Object.assign(w, { active: true, kind: 'wire', x, width: length, y, baseY: y, sag, surfaceY: y, prevSurfaceY: y, offset: 0, hasObstacle: false }); wonders.fitWire(w.group, length, sag);
  w.group.visible = true; w.group.position.set(x + length / 2, y, 0); activePlatforms.push(w);
}
function spawnKoi(x) {
  const k = extras.koi.pop(); if (!k) return;
  Object.assign(k, { active: true, kind: 'koi', x, width: KOI_RIDE, y: -9, baseY: 1.6, surfaceY: -9, prevSurfaceY: -9, offset: 0, hasObstacle: false, ridden: 0, left: false, heard: false }); k.group.visible = true; activePlatforms.push(k);
}

// Long safe runway under the bike so the player starts grounded, not falling.
function spawnStarter() {
  const w = 12;
  const p = acquirePlatform();
  if (!p) return 1;

  const startY = 1;
  p.width    = w;
  p.x        = BIKE_SCREEN_X - 3; // extends behind and ahead of the bike
  p.y        = startY;
  p.baseY    = startY;
  p.motion.enabled = false;
  p.surfaceY = startY + 0.2;
  p.group.position.set(p.x + w / 2, p.y, 0);

  lastPlatformY = startY;
  spawnCursorX  = p.x + w + GAP_MIN;
  decks.resize(p.group, w, 1);
  return p.surfaceY;
}

// Pick a pooled obstacle. Difficulty biases toward the harder variants (tracking
// drones, sweeping lasers) as d rises, but keeps simple types available.
function pickObstacle(d) {
  const hardWeight = 0.15 + 0.75 * d;   // 0.15 -> 0.9 chance of the harder variant
  const wantHard   = Math.random() < hardWeight;
  const wantDrone  = Math.random() < 0.5;
  const type    = wantDrone ? 'drone' : 'laser';
  const variant = wantDrone ? (wantHard ? 'track' : 'patrol')
                            : (wantHard ? 'sweep' : 'blink');
  // Retire only the red patrol box; leave its slot empty rather than increasing other hazards.
  if (variant === 'patrol') return null;
  // Try exact match first, then any of the same base type, then anything left.
  let idx = obstaclePool.findIndex(o => o.type === type && o.variant === variant);
  if (idx < 0) idx = obstaclePool.findIndex(o => o.type === type && o.variant !== 'patrol');
  if (idx < 0) idx = obstaclePool.findIndex(o => o.variant !== 'patrol');
  if (idx < 0) return null;
  return obstaclePool.splice(idx, 1)[0];
}

function spawnObstacle(platform) {
  const obs = pickObstacle(difficulty());
  if (!obs) return;

  const useDrone = obs.type === 'drone';
  platform.hasObstacle = true;
  platform.surfaceY = platform.baseY + .2;   // hazard roofs hold still at their base height
  const spot = hazardAt(platform.width);
  obs.active = true;
  obs.group.visible = true;
  obs.group.rotation.z = 0;
  obs.sweepAngle = 0;
  obs.passed = false; obs.out = false;

  if (useDrone) {
    const ox = platform.x + spot;
    const oy = platform.surfaceY + 1.2;
    obs.x = ox - 0.35;
    obs.y = oy - 0.25;
    obs.baseY = oy;
    obs.w = DRONE_W;
    obs.h = DRONE_H;
    obs.group.position.set(ox, oy, 0);
  } else {
    const ox = platform.x + spot;
    const oy = platform.surfaceY + LASER_H / 2;
    obs.x = ox - LASER_W / 2;
    obs.y = oy - LASER_H / 2;
    obs.baseY = oy;
    obs.w = LASER_W;
    obs.h = LASER_H;
    obs.blinkTimer = 0;
    obs.blinkOn = true;
    obs.group.position.set(ox, oy, 0);
  }
  activeObstacles.push(obs);
}

function releaseObstacle(obs) {
  obs.active = false;
  obs.group.visible = false;
  obstaclePool.push(obs);
}

function spawnShard(x, y) {
  const shard = shardPool.pop();
  if (!shard) return;
  shard.active = true;
  shard.group.visible = true;
  shard.x = x;
  shard.y = y;
  shard.baseY = y;
  shard.group.position.set(x, y, 0);
  activeShards.push(shard);
}

function releaseShard(shard) {
  shard.active = false;
  shard.group.visible = false;
  shardPool.push(shard);
}

function updateWorld(delta) {
  scrollSpeed = drivePace(director, scrollSpeed, run.seconds, delta);
  const effSpeed = scrollSpeed + physics.forwardBonus;
  const move = effSpeed * delta;
  totalDistance += move;
  spawnCursorX -= move; // cursor rides the world so spawn-ahead keeps firing

  // Move platforms
  for (let i = activePlatforms.length - 1; i >= 0; i--) {
    const p = activePlatforms[i];
    p.prevSurfaceY = p.surfaceY;
    const riding = standingPlatform === p && physics.isGrounded;
    let offset = 0, own = move;
    if (p.kind === 'wire') {
      const u = Math.max(0, Math.min(1, (BIKE_SCREEN_X - p.x) / p.width));
      p.surfaceY = p.y - p.sag * 4 * u * (1 - u);
    } else if (p.kind === 'koi') {
      // It breaches from the cloud, carries whoever lands on it above the town, then dives.
      if (riding) { p.ridden += delta; own = move * .24; }
      if (p.ridden && !riding && physics.airTime > .12) p.left = true;
      const near = p.x < BIKE_SCREEN_X + scrollSpeed * 1.5, goal = p.left || p.x + p.width < BIKE_SCREEN_X - 1 ? -11 : p.ridden ? 3.5 + Math.sin(p.ridden * 1.6) * .35 : near ? p.baseY : -9;
      if (near && !p.heard) { p.heard = true; audio.wonder(); }
      p.y += (goal - p.y) * (1 - Math.exp(-(p.ridden && !p.left ? 2.6 : goal < -5 ? 1.5 : 4.2) * delta));
      p.surfaceY = p.y + koiWave(BIKE_SCREEN_X - p.x - p.width / 2, city.time());
    } else {
      offset = p.hasObstacle ? 0 : platformOffset(run.seconds, p.motion, p.baseY, PLATFORM_Y_MIN, PLATFORM_Y_MAX);
      if (p.sinking) p.sink = Math.min(.95, p.sink + delta * 1.05);
      p.y = p.baseY + offset - p.sink;
      p.surfaceY = p.y + .2;
    }
    const rise = p.surfaceY - p.prevSurfaceY;
    if (standingPlatform === p && physics.isGrounded) {
      physics.y += rise;
      physics.prevY += rise;
    }
    p.group.position.y = p.y;
    p.offset = offset;
    p.x -= own;
    p.group.position.x = p.x + p.width / 2;
    if (p.x + p.width < -15) {
      activePlatforms.splice(i, 1);
      releasePlatform(p);
    }
  }

  // Move obstacles
  for (let i = activeObstacles.length - 1; i >= 0; i--) {
    const obs = activeObstacles[i];
    obs.x -= move;
    obs.group.position.x -= move;

    if (obs.type === 'drone') {
      const bob = obs.baseY + Math.sin(run.seconds * 2 + obs.phaseOffset) * 0.3;
      if (obs.variant === 'track' && Math.abs(obs.group.position.x - BIKE_SCREEN_X) < TRACK_RANGE) {
        // Ease toward the bike's Y but clamp the drift around the bob height so
        // it stays menacing yet always dodgeable.
        const target = Math.max(bob - TRACK_CLAMP, Math.min(bob + TRACK_CLAMP, physics.y));
        obs.group.position.y += (target - obs.group.position.y) * TRACK_EASE * delta;
      } else {
        obs.group.position.y = bob;
      }
      obs.y = obs.group.position.y - DRONE_H / 2;
    } else if (obs.variant === 'sweep') {
      // Sweeping laser rotates through the gap instead of blinking.
      obs.sweepAngle = Math.sin(run.seconds * 1.6 + obs.phaseOffset) * SWEEP_ARC;
      obs.group.rotation.z = obs.sweepAngle;
    } else {
      obs.blinkTimer += delta;
      if (obs.blinkTimer > 0.5) {
        obs.blinkTimer = 0;
        obs.blinkOn = !obs.blinkOn;
        obs.active = obs.blinkOn && !obs.out;
      }
    }

    if (obs.group.position.x < -15) {
      activeObstacles.splice(i, 1);
      releaseObstacle(obs);
    }
  }

  // Move shards (ride the world, gentle bob + spin, recycle behind camera)
  for (let i = activeShards.length - 1; i >= 0; i--) {
    const shard = activeShards[i];
    shard.x -= move;
    shard.group.position.x = shard.x;
    shard.group.position.y = shard.baseY + Math.sin(run.seconds * SHARD_BOB_SPEED + shard.phaseOffset) * SHARD_BOB_AMP;
    shard.y = shard.group.position.y;
    if (shard.x < -15) {
      activeShards.splice(i, 1);
      releaseShard(shard);
    }
  }

  const pull = owned.magnet ? 2.6 + owned.magnet * 1.6 : 0;
  if (pull) for (const s of activeShards) {
    const dx = BIKE_SCREEN_X - s.x, dy = physics.y - s.y, d = Math.hypot(dx, dy);
    if (d < pull) { const k = Math.min(1, delta * 9); s.x += dx * k; s.baseY += dy * k; }
  }
  for (let i = activeLanterns.length - 1; i >= 0; i--) {
    const l = activeLanterns[i]; l.x -= move; l.y = l.baseY + Math.sin(run.seconds * 1.5 + l.phase) * .12; l.group.position.set(l.x, l.y, 0);
    if (l.x < -15 || l.used) { activeLanterns.splice(i, 1); releaseLantern(l); }
  }
  if (choice) updateChoice(delta);

  // Spawn new platforms as needed
  while (spawnCursorX < 30) {
    spawnPlatform();
  }
}

// Everything the eye needs from the road, kept apart from the rules above.
function driftWorld(move) {
  for (const list of [activePlatforms, activeLanterns, activeShards]) for (const o of list) { o.x -= move; o.group.position.x -= move; }
  for (const o of activeObstacles) o.group.position.x -= move;
}

function drawWorld(delta) {
  for (const p of activePlatforms) {
    const riding = standingPlatform === p && physics.isGrounded;
    if (p.kind === 'wire') { wonders.drawWire(p.group, delta, run.seconds, riding, BIKE_SCREEN_X - p.x); continue; }
    if (p.kind === 'koi') { wonders.drawKoi(p.group, delta, riding); continue; }
    if (p.sinks) p.group.position.x += p.sinking ? Math.sin(run.seconds * 46) * .035 * (1 - p.sink) : Math.sin(run.seconds * 21 + p.baseY * 9) * .012;
    const u = p.group.userData, moving = !p.hasObstacle && !!p.motion?.enabled && p.motion.amplitude > 0;
    const amp = moving ? p.motion.amplitude : 1, offset = p.offset || 0;
    u.track.visible = moving;
    if (moving) { u.track.scale.y = amp + 0.2; u.track.position.y = -offset; }
    decks.update(p.group, delta, { moving, lift: 0.5 + 0.5 * offset / amp });
  }
  for (const obs of activeObstacles) {
    if (obs.out) continue;
    if (obs.type === 'drone') props.drawDrone(obs.group, run.seconds, obs.phaseOffset, Math.abs(obs.group.position.x - BIKE_SCREEN_X) < TRACK_RANGE);
    else props.drawGate(obs.group, run.seconds, obs.variant === 'sweep' || obs.blinkOn ? 1 : obs.blinkTimer > 0.5 - BLINK_WARN ? 0.35 : 0);
  }
  for (const l of activeLanterns) { const eta = (l.x - BIKE_SCREEN_X) / (scrollSpeed + physics.forwardBonus); wonders.drawLantern(l.group, run.seconds, l.phase, eta, !physics.isGrounded && inReach(l)); }
  for (const s of activeShards) props.drawLetter(s.group, run.seconds, s.phaseOffset);
}

// Initial terrain fill
spawnStarter();
while (spawnCursorX < 30) spawnPlatform();

// ============================================================
// SECTION 9: COLLISION DETECTION
// ============================================================

let touchdown = null;   // set once, on the frame the scooter meets a roof

function checkCollisions() {
  const bikeLeft   = BIKE_SCREEN_X - BIKE_HW;
  const bikeRight  = BIKE_SCREEN_X + BIKE_HW;
  const bikeBottom = physics.y - BIKE_HH;
  const bikeTop    = physics.y + BIKE_HH;

  const wasGrounded = physics.isGrounded;
  touchdown = null;
  physics.isGrounded = false;
  standingPlatform = null;
  for (const p of activePlatforms) {
    const platLeft  = p.x;
    const platRight = p.x + p.width;
    const platTop   = p.surfaceY;

    if (bikeRight > platLeft && bikeLeft < platRight) {
      // Swept landing test (anti-tunnel): at high fall speed a single frame can
      // move the bike from above the deck to well below it, skipping a narrow
      // static window. Land if descending and the bottom edge crossed platTop
      // this frame, or is resting within a small tolerance above it.
      const prevBottom = physics.prevY - BIKE_HH;
      const crossed    = prevBottom >= (p.prevSurfaceY ?? platTop) - 0.05 && bikeBottom <= platTop + 0.1;
      const resting    = bikeBottom <= platTop + 0.1 && bikeBottom >= platTop - 0.6;
      // Wires and the koi catch only what falls onto them, never what brushes past.
      if (physics.vy <= 0 && physics.carry <= 0 && (crossed || (resting && p.kind === 'roof'))) {
        physics.y         = platTop + BIKE_HH;
        if (!wasGrounded) {
          touchdown = { platform: p, impact: physics.vy, flipAngle: physics.spin.angle, flips: physics.spin.turns, airTime: physics.airTime };
        }
        physics.vy         = 0;
        physics.isGrounded = true;
        standingPlatform   = p;
        physics.coyote     = 0;
        physics.airTime    = 0;
        physics.glide      = 0;
        physics.hops       = owned.wing || 0;
        if (p.sinks) p.sinking = true;
        resetSpin(physics.spin);
      }
    }
  }

  // Obstacle collision
  for (const obs of activeObstacles) {
    const ox = obs.group.position.x;
    // Slipping past close by feels great, so say so. Once per hazard.
    if (!obs.passed && ox < bikeLeft - 0.1) {
      obs.passed = true;
      const dy = Math.abs(physics.y - obs.group.position.y) - obs.h / 2;
      if (dy < 0.75) onNearMiss();
    }
    if (!obs.active || obs.out || physics.carry > 0) continue;
    if (obs.variant === 'sweep') {
      if (beamHits({ x: ox, y: obs.group.position.y, angle: obs.sweepAngle, length: obs.h, width: obs.w },
        { left: bikeLeft, right: bikeRight, bottom: bikeBottom, top: bikeTop })) {
        triggerDeath();
        return;
      }
    } else if (bikeRight > ox - obs.w / 2 && bikeLeft < ox + obs.w / 2 &&
        bikeTop > obs.y && bikeBottom < obs.y + obs.h) {
      triggerDeath();
      return;
    }
  }

  // Shard pickup (AABB overlap vs bike)
  for (let i = activeShards.length - 1; i >= 0; i--) {
    const shard = activeShards[i];
    if (!shard.active) continue;
    if (bikeRight > shard.x - SHARD_HW && bikeLeft < shard.x + SHARD_HW &&
        bikeTop > shard.y - SHARD_HH && bikeBottom < shard.y + SHARD_HH) {
      const worth = SHARD_VALUE * score.multiplier;
      score.points += worth;
      refillBoostFuel(BOOST_FUEL_LAND);
      audio.pickup();
      letters++;
      if (!links.length) say(`Letter +${worth.toLocaleString()}`, 'letter');
      courier.nearMiss();
      activeShards.splice(i, 1);
      releaseShard(shard);
    }
  }

  // Fell off world
  if (physics.y < MIN_DEATH_Y && physics.carry <= 0) {
    if (owned.crane) rescue(); else triggerDeath();
  }
}

// ============================================================
// SECTION 10: FLOW & SCORE
// ============================================================

const score = { points: 0, distance: 0, multiplier: 1, best: 0 };
score.best = parseInt(localStorage.getItem('neondrift_best')) || 0;
let flow = createFlow(), letters = 0, bestTier = 1;

function refillBoostFuel(amount) { physics.boostFuel = Math.min(1, physics.boostFuel + amount); }

// One roof, one judgement: this is the only place a landing pays out.
function onTouchdown(t) {
  const result = landFlow(flow, { ...t, links: links.length }), perfect = result.kind === 'perfect', p = t.platform, roof = p.kind === 'roof', strung = links.length;
  score.multiplier = result.tierAfter;
  score.points += result.points;
  refillBoostFuel(perfect ? 1 : BOOST_FUEL_LAND);
  if (roof) decks.hit(p.group, BIKE_SCREEN_X - (p.x + p.width / 2), perfect);
  else { links.push(p.kind === 'koi' ? 'Koi' : 'Wire'); learn(p.kind); if (p.kind === 'koi') { say('Koi ride', 'letter'); trail.bloom(score.multiplier); } if (owned.spark && p.kind === 'wire') physics.hops = owned.wing || 0; }
  if (roof) { judge(director, result.kind, strung); links = []; }
  if (result.kind === 'hop') { audio.land(t.impact * 0.4); courier.land('clean', 2); return; }

  recordLanding(run, result.flips);
  courier.land(result.kind, t.impact);
  audio.land(t.impact);
  if (perfect) {
    const at = screenOf(BIKE_SCREEN_X, p.surfaceY), power = Math.min(1, 0.3 + flow.chain * 0.08);
    city.wave(at.x, at.y, power);
    audio.perfect(flow.chain);
    trail.perfect(flow.chain);
    say(`${trickName(physics.trick, result.flips)}${strung ? `, ${strung + 1} links` : ''} +${result.points.toLocaleString()}`, 'perfect');
    if (roof) { props.startle(p.x + p.width, p.surfaceY); trail.grow(BIKE_SCREEN_X, p.surfaceY, p.x + p.width - BIKE_SCREEN_X); }
    if (owned.bell) ringBell();
    dipCamera(0.10);
    if (!calm.matches) hitStop = 0.045;
    perfectsEver++;
  } else {
    if (result.points && strung) say(`${strung + 1} links +${result.points.toLocaleString()}`, 'perfect');
    dipCamera(Math.min(0.32, Math.abs(t.impact) * 0.012));
  }
  if (result.tierAfter > result.tierBefore) {
    bestTier = Math.max(bestTier, result.tierAfter);
    courier.chain(result.tierAfter, false); trail.bloom(result.tierAfter); audio.combo(result.tierAfter); bumpTier();
    if (result.tierAfter === 5) city.shoot();
  } else if (result.tierAfter < result.tierBefore) {
    courier.chain(result.tierAfter, true); audio.drop(); city.dim();
  }
}

function onNearMiss() {
  if (gamePhase !== 'PLAYING') return;
  flowNearMiss(flow);
  score.points += 50 * score.multiplier;
  courier.nearMiss(); audio.nearMiss(); say('Close!', 'letter');
}

// Perfects with the Bell knock out every hazard on screen ahead.
function ringBell() {
  let hit = 0;
  for (const o of activeObstacles) if (!o.out && o.group.position.x > BIKE_SCREEN_X && o.group.position.x < 13) { o.out = true; o.active = false; o.group.visible = false; wonders.burst(o.group.position.x, o.group.position.y); hit++; }
  if (hit) { score.points += 150 * hit * score.multiplier; say(`Bell +${(150 * hit * score.multiplier).toLocaleString()}`, 'letter'); }
}

const inReach = (l) => { const wide = owned.magnet ? 1.35 : 1, t = Math.max(LANTERN_REACH, (scrollSpeed + physics.forwardBonus) * .12) * wide; return !l.used && Math.abs(l.x - BIKE_SCREEN_X) < t && Math.abs(l.y - physics.y) < 1.9 * wide; };
// Off a lantern, or off thin air with Second wind. The flip keeps turning through it.
function rebound(name, impulse) {
  physics.vy = impulse; physics.forwardBonus = BOOST_FORWARD; physics.glide = 0; physics.buffer = 0;
  links.push(name); courier.bounce(); trail.boost();
}
function tapAir() {
  const l = activeLanterns.find(inReach);
  if (l) {
    l.used = true; rebound('Lantern', LANTERN_IMPULSE); physics.hops = Math.max(physics.hops, owned.wing || 0);
    wonders.burst(l.x, l.y); audio.lantern(links.length - 1); learn('lantern');
    const worth = 100 * score.multiplier; score.points += worth; say(links.length > 1 ? `Lantern, ${links.length} links` : 'Lantern', 'letter');
    if (!calm.matches) hitStop = 0.03; return true;
  }
  if (physics.hops > 0) { physics.hops--; rebound('Hop', HOP_IMPULSE); audio.boost(); learn('hop'); return true; }
  return false;
}
function rescue() {
  owned.crane = 0; showOwned(); physics.carry = 1.0; physics.vy = 8; physics.airTime = 0; resetSpin(physics.spin); links = [];
  audio.wonder(); say('Caught!', 'perfect'); trail.bloom(score.multiplier); if (!calm.matches) hitStop = 0.08;
}
let scrape = 0;
function grindWire(delta) {
  const p = standingPlatform; if (!p || !physics.isGrounded || p.kind === 'roof') return;
  score.points += (p.kind === 'wire' ? 260 * (owned.spark ? 2 : 1) : 180) * score.multiplier * delta;
  if ((scrape += delta) > .075) { scrape = 0; if (p.kind === 'wire') { courier.spark(); audio.grind(Math.floor(run.seconds * 13)); } }
}

// ---- Choosing an upgrade: ride under one badge, or jump through the other. ----
const elChoice = document.getElementById('choice'), elOwned = document.getElementById('owned');
function showChoice() {
  choice.pair.forEach((u, i) => { const c = elChoice.children[i]; c.className = 'pick'; c.querySelector('img').src = `./assets/city/badge-${u.badge}.webp`; c.querySelector('b').textContent = u.name; c.querySelector('.what').textContent = u.text; });
  elChoice.hidden = false; elBanner.classList.remove('show'); bannerTime = 0;
}
function updateChoice(delta) {
  const c = choice, x = c.roof.x + c.at, top = c.roof.surfaceY; c.t += delta;
  badges[0].position.set(x, top + 3.1, 0); badges[1].position.set(x, top + .75, 0);
  if (!c.done && x <= BIKE_SCREEN_X + .2) {
    const i = physics.y - top > 1.25 ? 0 : 1, u = c.pair[i]; c.done = .001; c.took = i; owned[u.id] = (owned[u.id] || 0) + 1; if (u.id === 'wing') physics.hops++;
    elChoice.children[i].classList.add('yes'); elChoice.children[1 - i].classList.add('no'); audio.wonder(); trail.bloom(score.multiplier); showOwned(); learn('choice');
  }
  if (c.done && (c.done += delta) > 1.5) endChoice();
}
function endChoice() { choice = null; elChoice.hidden = true; for (const b of badges) b.visible = false; }
function showOwned() { elOwned.replaceChildren(...Object.entries(owned).filter(([, n]) => n).flatMap(([id, n]) => Array.from({ length: n }, () => { const i = new Image(24, 24); i.src = `./assets/city/badge-${{ wing: 0, magnet: 1, bell: 2, crane: 3, spin: 4, spark: 5 }[id]}.webp`; i.alt = ''; return i; }))); }

function updateScore(delta) {
  score.distance += scrollSpeed * delta;
  score.points   += scrollSpeed * delta * 10;
}

// ============================================================
// SECTION 11: CAMERA FEEL
// ============================================================

const shake = { intensity: 0 };
let dip = 0, dipV = 0, hitStop = 0, follow = physics.y;
function triggerShake(amount) { if (!calm.matches) shake.intensity = Math.max(shake.intensity, amount); }
function dipCamera(amount) { if (!calm.matches) dipV -= amount * 14; }

function updateCamera(delta) {
  // The view opens gently with speed and never snaps; landings press it down.
  const speedNorm = Math.min(1, (scrollSpeed + physics.forwardBonus - INITIAL_SCROLL) / (SCROLL_MAX + BOOST_FORWARD - INITIAL_SCROLL));
  const playing = gamePhase === 'PLAYING', ease = (rate) => 1 - Math.exp(-rate * delta);
  const fov = BASE_FOV + (playing && !calm.matches ? speedNorm * 9 : 0);
  const z = cameraBase.z * (gamePhase === 'IDLE' ? 0.86 : 1 + (playing ? speedNorm * 0.12 : 0));
  camera.fov += (fov - camera.fov) * ease(2.5);
  camera.position.z += (z - camera.position.z) * ease(2);
  camera.updateProjectionMatrix();
  // Follow the rider, but never lift so far that the roofs to land on leave the frame.
  let ground = Infinity;
  for (const p of activePlatforms) if (p.kind === 'roof' && p.x + p.width > BIKE_SCREEN_X - 1 && p.x < BIKE_SCREEN_X + cameraBase.height * 0.9) ground = Math.min(ground, p.surfaceY);
  if (gamePhase === 'DEAD') {                       // follow the parasol down; the score takes the other side
    const tall = window.innerWidth < window.innerHeight; follow += (physics.y - (tall ? cameraBase.height * .30 : cameraBase.height * .02) - follow) * ease(deathClock > .5 ? 3 : 1.2);
  }
  const high = Math.max(-1.5, physics.y), rider = Math.max(high + 1.2 - cameraBase.height * 0.58, Math.min(high, ground + cameraBase.height * 0.32));
  if (gamePhase !== 'DEAD') follow += ((gamePhase === 'IDLE' ? ground + BIKE_HH : rider) - follow) * ease(CAMERA_LAG);   // the menu's view holds still
  dipV += (-dip * 220 - dipV * 22) * Math.min(delta, 1 / 30); dip += dipV * Math.min(delta, 1 / 30);
  cameraBase.y = follow + riderLine() + dip;
  const s = shake.intensity; shake.intensity = Math.max(0, s - 2.6 * delta * Math.max(s, 0.2));
  camera.position.x = cameraBase.x + (Math.random() - 0.5) * s;
  camera.position.y = cameraBase.y + (Math.random() - 0.5) * s;
}

// ============================================================
// SECTION 12: HUD
// ============================================================

const $ = (id) => document.getElementById(id);
const elHud = $('ui-overlay'), elScore = $('score-value'), elDist = $('dist-value'), elMult = $('mult-value'), elPips = $('chain-pips');
const elFuel = $('fuel-bar'), elBanner = $('milestone-banner'), elHint = $('hint'), elSay = [...document.querySelectorAll('.say')], elSound = $('sound');
const TIER_AT = [0, 2, 5, 9];

function setText(el, text) { if (el.textContent !== text) el.textContent = text; }
// Perfects are stamped on the roof just left behind; everything else floats
// above the rider. Neither place is ever covered by the scooter.
function say(text, kind) {
  const stamp = kind === 'perfect', el = elSay[stamp ? 0 : 1];     // one line each, newest wins, so words never pile up
  const at = screenOf(BIKE_SCREEN_X, stamp && standingPlatform ? standingPlatform.surfaceY - 1.8 : physics.y + 2.9);
  el.textContent = text; el.className = 'say';
  const half = el.offsetWidth / 2 + 12, x = Math.max(half, Math.min(window.innerWidth - half, (at.x + 1) / 2 * window.innerWidth));
  el.style.left = `${x}px`; el.style.top = `${Math.max(window.innerHeight > 480 ? 176 : 120, (1 - at.y) / 2 * window.innerHeight)}px`;
  void el.offsetWidth; el.className = `say show ${kind}`;
}
function bumpTier() { elMult.classList.remove('bump'); void elMult.offsetWidth; elMult.classList.add('bump'); }

let bannerTime = 0;
function banner(text, seconds = 2.2) { elBanner.textContent = text; elBanner.classList.add('show'); bannerTime = seconds; }

let hudClock = 0;
function updateUI(delta, force) {
  if (bannerTime > 0 && (bannerTime -= delta) <= 0) elBanner.classList.remove('show');
  hudClock += delta; if (!force && hudClock < 0.08) return; hudClock = 0;
  setText(elScore, Math.floor(score.points).toLocaleString());
  setText(elDist, `${Math.floor(score.distance)} m`);
  setText(elMult, `×${score.multiplier}`);
  elHud.dataset.tier = score.multiplier;
  // Pips count Perfects towards the next multiplier.
  let i = 0; while (i < 3 && flow.chain >= TIER_AT[i + 1]) i++;
  const need = i === 3 ? 4 : TIER_AT[i + 1] - TIER_AT[i], have = i === 3 ? 4 : flow.chain - TIER_AT[i];
  for (let k = 0; k < 4; k++) { elPips.children[k].hidden = k >= need; elPips.children[k].classList.toggle('on', k < have); }
  elFuel.style.setProperty('--fuel', physics.boostFuel.toFixed(3));
  elFuel.classList.toggle('low', physics.boostFuel < BOOST_FUEL_COST);
}

// Three short lessons, each shown until it has been done.
let perfectsEver = 0, lesson = '', lessonId = '';
try { perfectsEver = Number(localStorage.getItem('neondrift_perfects')) || 0; } catch {}
function teach() {
  let text = '';
  // Short screens show hints and milestones in the same place, one at a time.
  if (perfectsEver < 3 && !(bannerTime > 0 && window.innerHeight <= 480)) {
    if (!jumped) text = 'Tap to hop the gap';
    else if (flow.stats.landings < 2) text = 'Hold to glide and steady the scooter. Let go to spin.';
    else text = 'Touch down level to light the town';
  }
  if (!text && !(bannerTime > 0 && window.innerHeight <= 480)) text = nextLesson();
  if (text !== lesson) { if (lessonId) { learned['seen ' + lessonId] = (learned['seen ' + lessonId] || 0) + 1; saveLessons(); } lessonId = LESSONS[text] || ''; lesson = text; if (text) elHint.textContent = text; elHint.classList.toggle('show', !!text); }
}

// Each new thing explains itself the first two times it is close, then never again.
let learned = {}; try { learned = JSON.parse(localStorage.getItem('neondrift_learned')) || {}; } catch {}
function learn(id) { if ((learned[id] || 0) >= 2) return; learned[id] = (learned[id] || 0) + 1; saveLessons(); }
function saveLessons() { try { localStorage.setItem('neondrift_learned', JSON.stringify(learned)); } catch {} }
const fresh = (id) => (learned[id] || 0) < 2 && (learned['seen ' + id] || 0) < 4;   // used twice or seen four times is enough
const LESSONS = { 'In the air, tap beside a lantern to bounce': 'lantern', 'Drop onto the wire to grind it': 'wire', 'Land on the koi for a ride': 'koi', 'Tap again in the air to hop': 'hop' };
function nextLesson() {
  if (choice) return '';
  if (fresh('lantern') && activeLanterns.some((l) => l.x > BIKE_SCREEN_X - 1 && l.x < BIKE_SCREEN_X + scrollSpeed * 1.3)) return 'In the air, tap beside a lantern to bounce';
  for (const p of activePlatforms) {
    if (p.x > BIKE_SCREEN_X + scrollSpeed * 1.4 || p.x + p.width < BIKE_SCREEN_X) continue;
    if (p.kind === 'wire' && fresh('wire')) return 'Drop onto the wire to grind it';
    if (p.kind === 'koi' && fresh('koi')) return 'Land on the koi for a ride';
  }
  return physics.hops > 0 && fresh('hop') && !physics.isGrounded ? 'Tap again in the air to hop' : '';
}

function renderBest() { $('start-best-label').textContent = score.best ? score.best.toLocaleString() : ''; $('start-best-label').setAttribute('aria-label', score.best ? `Your best, ${score.best}` : ''); }
renderBest();
async function refreshGlobalBest() {
  const top = await fetchGlobalBest();
  const text = top ? `Town record ${top.score.toLocaleString()} by ${top.name}` : '';
  $('death-global-label').textContent = text;
}
refreshGlobalBest();

function toggleSound() {
  const off = audio.setMuted(!audio.isMuted());
  elSound.setAttribute('aria-pressed', String(!off)); elSound.setAttribute('aria-label', off ? 'Sound off' : 'Sound on'); elSound.classList.toggle('off', off);
  try { localStorage.setItem('neondrift_muted', off ? '1' : ''); } catch {}
}
try { if (localStorage.getItem('neondrift_muted')) toggleSound(); } catch {}
elSound.addEventListener('click', toggleSound);

// ============================================================
// SECTION 13: GAME STATE
// ============================================================

let gamePhase = 'IDLE';
let deathLockout = 0;      // seconds before a tap may start the next run
let momentum = 0, parasol = false;
let deathClock = 0, deathShown = false, tumble = 0;
let jumped = false, startHour = 18, hour = 18, wasNight = false, sunriseSeen = false, scenery = 0;
const askedHour = params.has('hour') ? Number(params.get('hour')) : NaN;   // ?hour=6.5 previews a time of day
const nowHour = () => Number.isFinite(askedHour) ? askedHour : localHour();

const startScreen = $('start-screen'), deathScreen = $('death-screen');
for (const el of [startScreen, deathScreen]) bindGameControls(el);
// Buttons on those screens are buttons, not boosts.
for (const el of document.querySelectorAll('button:not(#start-key)')) for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'mousedown', 'keydown']) el.addEventListener(ev, (e) => e.stopPropagation());
const openScores = () => showLeaderboard(gamePhase === 'DEAD' ? Math.floor(score.points) : 0);
$('start-key').addEventListener('click', () => { if (gamePhase === 'IDLE') startGame(); });
$('start-scores').addEventListener('click', openScores);
$('death-scores').addEventListener('click', openScores);
$('death-retry').addEventListener('click', () => startGame());

function openTown(first) {
  startHour = hour = nowHour(); wasNight = isNight(hour); sunriseSeen = false;
  if (!first) scenery = 0;
  city.reset(hour);
}

function startGame() {
  closeLeaderboard();
  audio.unlock();
  audio.playMusic();
  const again = gamePhase === 'DEAD';
  startScreen.hidden = true;
  deathScreen.hidden = true;
  elHud.hidden = false; elHud.classList.remove('over');
  gamePhase = 'PLAYING';
  paused = document.hidden;
  if (again) { resetWorld(); openTown(false); }
  score.points = 0; score.distance = 0; score.multiplier = 1;
  flow = createFlow(); run = createRun(); links = []; letters = 0; bestTier = 1; jumped = false; hitStop = 0;
  deathLockout = 0;
  elBanner.classList.remove('show'); bannerTime = 0;
  updateUI(0, true);
  consumeInput();
  lastTime = performance.now();
}
setLeaderboardPlayAgainHandler(startGame);

function triggerDeath() {
  if (gamePhase !== 'PLAYING') return;
  gamePhase = 'DEAD';
  audio.pauseMusic();
  audio.crash();
  physics.y = Math.max(physics.y, -2.2); parasol = false; if (choice) endChoice();
  try { localStorage.setItem('neondrift_form', remember(savedForm(), director.skill).toFixed(3)); } catch {}
  triggerShake(0.35);
  courier.crash();
  props.startle(BIKE_SCREEN_X, physics.y);
  input.held = false;
  deathLockout = 0.45; deathClock = 0; deathShown = false; tumble = physics.spin.angle;
  physics.vy = 9; momentum = scrollSpeed; wonders.startFall(BIKE_SCREEN_X, physics.y, letters); courier.group.visible = false; city.dim(); city.dim();
  elHint.classList.remove('show'); lesson = '';
  elHud.classList.add('over');

  const final = Math.floor(score.points), record = final > score.best;
  score.best = Math.max(score.best, final);
  try { localStorage.setItem('neondrift_best', score.best); localStorage.setItem('neondrift_perfects', perfectsEver); } catch {}
  renderBest();
  submitRun(final);                          // saved here once; opening the board never re-sends it
  $('death-title').textContent = record && final > 0 ? 'New personal best' : ['Lost in the post', 'Return to sender', 'Undelivered, this time'][final % 3];
  $('death-score').textContent = final.toLocaleString();
  $('best-score-label').textContent = record ? '' : `Your best ${score.best.toLocaleString()}`;
  $('stat-distance').textContent = `${Math.floor(score.distance)} m`;
  $('stat-perfects').textContent = flow.stats.perfects;
  $('stat-chain').textContent = flow.stats.bestChain;
  $('stat-letters').textContent = letters;
  $('death-goal').textContent = nextGoal();
  refreshGlobalBest();
}

// One reachable reason to go again.
function nextGoal() {
  const s = run.seconds, chain = flow.stats.bestChain;
  if (flow.stats.perfects === 0) return 'Next run: land one Perfect. Release a glide just before you touch down level.';
  if (!isNight(startHour) && s < NIGHT_AT) return `Night falls in ${Math.ceil(NIGHT_AT - s)} more seconds.`;
  if (s < SUNRISE_AT) { if (chain < 9 && s < SUNRISE_AT - 60) return `${(chain < 2 ? 2 : chain < 5 ? 5 : 9) - chain} more in a row reaches ×${chain < 2 ? 2 : chain < 5 ? 3 : 5}.`; return s > SUNRISE_AT - 60 ? `Sunrise was only ${Math.ceil(SUNRISE_AT - s)} seconds away.` : `Sunrise comes at ${SUNRISE_AT} seconds. You rode ${Math.floor(s)}.`; }
  return 'You rode until sunrise.';
}

function resetWorld() {
  standingPlatform = null; platformSerial = 0;
  for (const p of activePlatforms) releasePlatform(p); activePlatforms.length = 0;
  for (const o of activeObstacles) releaseObstacle(o); activeObstacles.length = 0;
  for (const s of activeShards) releaseShard(s); activeShards.length = 0;
  for (const l of activeLanterns) releaseLantern(l); activeLanterns.length = 0;
  director = createDirector(savedForm()); theme = 'rest'; owned = {}; turns = 0; links = []; if (choice) endChoice(); showOwned(); wonders.reset(); courier.group.visible = true; run = createRun();
  scrollSpeed = INITIAL_SCROLL + director.skill * 2; totalDistance = 0;
  course = createCourse((Math.random() * 2 ** 32) >>> 0);
  physics.y = physics.prevY = spawnStarter() + BIKE_HH;
  while (spawnCursorX < 30) spawnPlatform();
  Object.assign(physics, { vy: 0, isGrounded: true, coyote: 0, airTime: 0, tricks: 0, trick: 'back', forwardBonus: 0, boostFuel: 1, glide: 0, buffer: 0, hops: 0, carry: 0 }); resetSpin(physics.spin);
  follow = physics.y; dip = dipV = 0; shake.intensity = 0; camera.fov = BASE_FOV; camera.position.z = cameraBase.z;
  courier.reset(); trail.reset(); props.reset();
}

// ============================================================
// SECTION 14: MAIN LOOP
// ============================================================

let lastTime = 0;
let paused   = document.hidden;
function syncPause() {
  paused = document.hidden || !document.hasFocus();
  input.held = false; consumeInput();
  lastTime = performance.now();
  if (paused) audio.pauseMusic();
  else if (gamePhase === 'PLAYING') audio.playMusic();
}
window.addEventListener('blur', syncPause);
window.addEventListener('focus', syncPause);
document.addEventListener('visibilitychange', syncPause);

// Look at the roof this jump is headed for and let the climb or drop pick the trick.
function pickTrick() {
  let next = null;
  for (const p of activePlatforms) if (p !== standingPlatform && p.x > BIKE_SCREEN_X && (!next || p.x < next.x)) next = p;
  return chooseTrick(next && standingPlatform ? next.surfaceY - standingPlatform.surfaceY : 0, physics.tricks++);
}

function step(delta) {
  if (input.justPressed) physics.buffer = TAP_BUFFER;
  const ready = physics.isGrounded || physics.coyote < COYOTE_TIME;
  if (physics.buffer > 0 && !ready && physics.carry <= 0 && (input.justPressed || activeLanterns.some(inReach))) tapAir();
  if (physics.buffer > 0 && ready && physics.boostFuel > 0) {
    physics.buffer = 0; physics.glide = 0;
    physics.boostFuel    = Math.max(0, physics.boostFuel - BOOST_FUEL_COST);
    physics.vy           = BOOST_IMPULSE;
    physics.forwardBonus = BOOST_FORWARD;
    physics.isGrounded   = false;
    physics.coyote       = COYOTE_TIME; // consume grace
    jumped = true;
    if (standingPlatform && standingPlatform.kind === 'koi') physics.vy += 2;   // it flicks you on your way
    physics.trick = pickTrick();
    resetSpin(physics.spin);
    courier.boost(physics.trick); trail.boost();
    audio.boost();
  }
  consumeInput();
  updatePhysics(delta);
  updateWorld(delta);
  checkCollisions();
  if (gamePhase !== 'PLAYING') return;
  if (touchdown) onTouchdown(touchdown);
  grindWire(delta);
  const reached = tickRun(run, delta, !paused);
  if (reached) {
    audio.milestone();
    if (bannerTime <= 0) banner(reached > riderRecord ? `${reached} seconds. Your longest yet` : `${reached} seconds`);
    riderRecord = Math.max(riderRecord, reached);
    try { localStorage.setItem('neondrift_rider_seconds', String(riderRecord)); } catch {}
  }
  updateScore(delta);
}

// The menu plays itself: the key goes down, the courier flips and lands, over and over.
let demoClock = 0, demoHeld = false;
function demo(delta) {
  if (calm.matches || isLeaderboardOpen()) return;
  demoClock += delta; const t = demoClock % 3.4, down = demoClock > 3 && t < .17;
  if (down !== demoHeld) {
    demoHeld = down; if (down) marquee.flare();
    if (down && physics.isGrounded) { Object.assign(physics, { vy: BOOST_IMPULSE, isGrounded: false, airTime: 0, glide: 0 }); resetSpin(physics.spin); physics.trick = chooseTrick(0, physics.tricks++); courier.boost(physics.trick); trail.boost(); }
  }
  if (physics.isGrounded) return;
  const deck = activePlatforms[0].surfaceY + BIKE_HH; input.held = down; updatePhysics(Math.min(delta, .033)); input.held = false;
  if (physics.vy < 0 && physics.y <= deck) { physics.y = physics.prevY = deck; physics.isGrounded = true; physics.vy = 0; courier.land('perfect', -10); marquee.kick(.55); trail.perfect(2); decks.hit(activePlatforms[0].group, BIKE_SCREEN_X - activePlatforms[0].x - activePlatforms[0].width / 2, true); resetSpin(physics.spin); }
}
const elTitle = document.getElementById('title');
const titleBottom = () => elTitle.getBoundingClientRect().bottom / window.innerHeight;
const rider = { y: 0, vy: 0, grounded: true, held: false, flipAngle: 0, speed: 8, forwardBonus: 0, airTime: 0, tier: 1, energy: 0, night: 0, time: 0 };
function update(delta) {
  let moved = 0.8 * delta;                    // the town drifts by even while you read the menu
  if (gamePhase === 'PLAYING') {
    let left = delta;
    if (hitStop > 0) { left = delta * 0.25; hitStop -= delta; }
    const before = totalDistance, n = Math.max(1, Math.ceil(left / 0.02));
    for (let i = 0; i < n && gamePhase === 'PLAYING'; i++) step(left / n);
    moved = totalDistance - before;
    hour = runHour(startHour, run.seconds);
    if (!wasNight && isNight(hour)) { wasNight = true; banner('Nightfall. Light the town.'); }
    if (wasNight && !sunriseSeen && run.seconds >= SUNRISE_AT) { sunriseSeen = true; banner('You reached sunrise', 3); audio.milestone(); }
    if (gamePhase === 'PLAYING') teach();
  } else if (gamePhase === 'DEAD') {
    deathLockout = Math.max(0, deathLockout - delta);
    if (input.justPressed && deathLockout <= 0 && !isLeaderboardOpen()) { startGame(); return; }
    consumeInput();
    deathClock += delta;
    // A startled hop, a drop, and then the parasol opens and the wind takes over.
    const open = deathClock > 0.62; if (open && !parasol) { parasol = true; audio.parasol(); }
    const still_ = deathClock < 0.09 ? 0.08 : 1, dt = delta * still_;
    physics.vy += (open ? (-1.15 - physics.vy) * Math.min(1, dt * 7) / Math.max(dt, 1e-4) : -30) * dt; physics.y += physics.vy * dt;
    momentum += (1.6 - momentum) * Math.min(1, dt * 3.2); moved = momentum * dt; driftWorld(moved);
    wonders.drawFall(dt, BIKE_SCREEN_X + Math.min(.8, deathClock * .5), physics.y, moved);
    if (!deathShown && deathClock > 1.25) { deathShown = true; deathScreen.hidden = false; }
  } else {
    if (input.justPressed && !isLeaderboardOpen()) startGame();
    consumeInput();
    hour = nowHour();
    if (gamePhase === 'IDLE') demo(delta);
  }
  scenery += moved;
  tickFlow(flow, delta);
  drawWorld(delta);
  updateCamera(delta);
  rider.y = physics.y; rider.vy = physics.vy; rider.grounded = physics.isGrounded && gamePhase !== 'DEAD'; rider.held = input.held;
  rider.flipAngle = gamePhase === 'DEAD' ? tumble % (Math.PI * 2) : physics.spin.angle;
  rider.speed = gamePhase === 'PLAYING' ? scrollSpeed : 2; rider.forwardBonus = physics.forwardBonus; rider.airTime = physics.airTime;
  rider.tier = score.multiplier; rider.energy = flow.energy;
  city.update(delta, { distance: scenery, hour, energy: flow.energy, cameraY: camera.position.y - riderLine() - 1.5 });
  rider.night = city.night();
  courier.update(rider, delta);
  // On the menu the ribbon still streams, as if the evening wind had hold of it.
  const wind = gamePhase === 'PLAYING' ? moved + physics.forwardBonus * delta : 5 * delta;
  trail.update(delta, { x: BIKE_SCREEN_X - 0.25, y: physics.y + 0.36, moved: wind, multiplier: score.multiplier || 1, night: rider.night, speed: gamePhase === 'PLAYING' ? scrollSpeed : 4, grounded: rider.grounded, angle: physics.spin.angle, fade: gamePhase === 'DEAD' ? Math.min(1, deathClock * .9) : 0 });
  props.update(delta, moved); wonders.update(delta, moved);
  wonders.showCrane(gamePhase === 'PLAYING' && physics.carry > 0, BIKE_SCREEN_X, physics.y, run.seconds);
  badges.forEach((b, i) => { if (b.visible) wonders.drawBadge(b, delta, run.seconds, choice && choice.done ? (choice.took === i ? 'yes' : 'no') : ''); });
  const porch = activePlatforms[0], view = cameraBase.height * .86, frame = Math.min(view * camera.aspect * .74, view * .70);
  if (porch) marquee.update(delta, { on: gamePhase === 'IDLE', x: gamePhase === 'IDLE' ? cameraBase.x : cameraBase.x - totalDistance, y: porch.surfaceY - .25, width: frame, drop: view * (camera.aspect < 1 ? .27 : .235) });
  document.documentElement.classList.toggle('day', city.night() < .45);
  city.clearTitle(gamePhase === 'IDLE' ? titleBottom() : null, delta);
  updateUI(delta);
}

// Slow devices get fewer pixels before they get fewer effects.
const pace = { sum: 0, n: 0, quality: 2 };
function watchPace(ms) {
  if (gamePhase !== 'PLAYING' || ms > 200) return;
  pace.sum += ms; if (++pace.n < 120) return;
  const mean = pace.sum / pace.n; pace.sum = pace.n = 0;
  if (mean < 21) return;
  if (pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.35); layout(); }
  else if (pace.quality > 0) { courier.setQuality(--pace.quality); trail.setQuality(pace.quality); }
}

function draw() {
  city.prepare(renderer);
  renderer.clear();
  renderer.render(city.scene, city.camera);
  renderer.render(scene, camera);
}

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);
  if (paused) { lastTime = timestamp; return; }
  const raw = timestamp - lastTime;
  lastTime = timestamp;
  watchPace(raw);
  update(Math.max(0, Math.min(raw / 1000, 0.1)));
  draw();
}

resetWorld();
openTown(true);
elHud.hidden = true;

startScreen.classList.add('ready');
requestAnimationFrame(gameLoop);
