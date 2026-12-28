// Composed, deterministic terrain for Midnight Paper City.
//
// `createCourse(seed).next({ distance, speed, lastY })` returns one roof.  The
// returned `gap` is the distance *after that roof*, exactly like game.js:
//
//   spawnCursorX += width + gap;
//
// This module deliberately has no clock, DOM, three.js, or Math.random usage.
// The simulator below mirrors the small set of live-game rules that decide
// whether a jump can land.  It is a planning/search aid, not a replacement for
// the game loop: obstacles, fuel, camera, and the player's arbitrary input are
// outside its contract.

import { motionLevel, motionProfile, motionSpan } from './platform-motion.mjs';

export const PLATFORM_Y_MIN = -1;
export const PLATFORM_Y_MAX = 2.5;
export const PLATFORM_W_MIN = 2.4;
export const PLATFORM_W_MAX = 8;
export const GAP_MIN = 1.8;
export const GAP_MAX = 5.5;

export const PHRASES = Object.freeze([
  'terrace climb',
  'long dive',
  'double hop',
  'courtyard skip',
  'rolling roofs',
  'tower leap',
  'rest',
]);

const DEMANDING = Object.freeze([
  'terrace climb',
  'long dive',
  'double hop',
  'courtyard skip',
  'rolling roofs',
  'tower leap',
]);

const BIKE_X = -3;
const BIKE_HW = 0.5;
const BIKE_HH = 0.3;
const GRAVITY = -32;
const BOOST_IMPULSE = 12.5;
const BOOST_FORWARD = 4.5;
const FORWARD_DECAY = 2.5;
const GLIDE_GRAVITY = -8.5;
const DIVE_GRAVITY = -58;
const MAX_FALL_SPEED = -32;
const MAX_RISE_SPEED = 17;
const SCROLL_ACCEL = 0.05;   // a jump is too short for the live pace to matter more than this
const DT = 1 / 60;
const MAX_FRAMES = 120;

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const finite = (n, fallback) => Number.isFinite(n) ? n : fallback;
const lerp = (a, b, t) => a + (b - a) * t;

// Mulberry32 is compact, fast, and stable across engines.  String seeds are
// hashed without relying on implementation-specific string coercion in a PRNG.
function seedToUint(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0);
  const text = String(seed ?? 'midnight-paper-city');
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function difficultyAt(distance) {
  return clamp(finite(distance, 0) / 650, 0, 1);
}

function pickDifferent(random, values, previous) {
  if (values.length < 2) return values[0];
  let choice = values[Math.floor(random() * values.length)];
  for (let i = 0; i < values.length && choice === previous; i++) {
    choice = values[Math.floor(random() * values.length)];
  }
  if (choice === previous) return values[(values.indexOf(previous) + 1) % values.length];
  return choice;
}

function range(random, min, max) {
  return min + random() * (max - min);
}

// A phrase is a small composed motif, not a label attached to one random
// roof. `offsets` are relative to the phrase's anchor roof; the instance
// scale/jitter in createCourse() gives every instance a distinct contour.
const PHRASE_PATTERNS = Object.freeze({
  'terrace climb': { offsets: [0.18, 0.42, 0.68], width: [5.5, 3.0], gap: [2.1, 3.8] },
  'long dive': { offsets: [0.16, -0.58], width: [4.9, 2.8], gap: [2.7, 5.0] },
  'double hop': { offsets: [0.26, -0.18], width: [5.1, 3.1], gap: [2.25, 4.1] },
  'courtyard skip': { offsets: [0.02, 0.18, -0.14], width: [5.0, 2.7], gap: [2.45, 4.8] },
  'rolling roofs': { offsets: [-0.24, 0.24, -0.2, 0.28], width: [4.7, 2.6], gap: [2.4, 4.45] },
  'tower leap': { offsets: [0.62, 0.12], width: [4.5, 2.5], gap: [2.8, 5.15] },
  rest: { offsets: [0.02, -0.02], width: [6.5, 4.1], gap: [1.9, 2.6] },
});

function phrasePattern(name, distance) {
  const pattern = PHRASE_PATTERNS[name] ?? PHRASE_PATTERNS.rest;
  const d = difficultyAt(distance);
  return {
    ...pattern,
    widthBase: lerp(pattern.width[0], pattern.width[1], d),
    gapBase: lerp(pattern.gap[0], pattern.gap[1], d),
  };
}

function profileOffset(baseY, profile, seconds, sign = 0) {
  if (!profile || !profile.enabled) return 0;
  const { travel, shift } = motionSpan(profile, baseY, PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  return shift + (sign > 0 ? travel : sign < 0 ? -travel : Math.sin(seconds * profile.speed + profile.phase) * travel);
}

function normaliseJumpOptions(input = {}) {
  const options = input && typeof input === 'object' ? input : {};
  const sourceWidth = clamp(finite(options.sourceWidth ?? options.fromWidth, 5), PLATFORM_W_MIN, PLATFORM_W_MAX);
  const targetWidth = clamp(finite(options.targetWidth ?? options.toWidth ?? options.width, 5), PLATFORM_W_MIN, PLATFORM_W_MAX);
  const fromY = clamp(finite(options.fromY ?? options.startY ?? options.currentY ?? options.lastY, 1), PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  const toY = clamp(finite(options.toY ?? options.endY ?? options.targetY ?? options.y, fromY), PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  // A public roof gap is bounded by GAP_MAX. The connected-course search
  // intentionally passes a cumulative gap for a downstream skip, so do not
  // clamp that internal launch distance here.
  const gap = Math.max(GAP_MIN, finite(options.gap, 3));
  const speed = clamp(finite(options.speed, 8), 0, 30);
  const distance = Math.max(0, finite(options.distance, 0));
  const sourceLeft = finite(options.sourceLeft ?? options.fromX, BIKE_X - BIKE_HW);
  return { ...options, sourceWidth, targetWidth, fromY, toY, gap, speed, distance, sourceLeft };
}

function controlsForSearch(options) {
  const controls = [];
  if (options.fast) {
    // Course construction asks only for a cheap static preflight. The public
    // simulateJump() path keeps the fuller delay/hold search below.
    return [
      { launchDelay: 0, holdFrames: 0 },
      { launchDelay: 0, holdFrames: 8 },
      { launchDelay: 0, holdFrames: 16 },
      { launchDelay: 0, holdFrames: 24 },
      { launchDelay: 4, holdFrames: 16 },
    ];
  }
  if (options.delayed) {
    return [
      { launchDelay: 4, holdFrames: 0 },
      { launchDelay: 4, holdFrames: 8 },
      { launchDelay: 8, holdFrames: 8 },
      { launchDelay: 12, holdFrames: 16 },
    ];
  }
  const delay = Number.isInteger(options.launchDelay) ? clamp(options.launchDelay, 0, 36) : null;
  const hold = Number.isInteger(options.holdFrames) ? clamp(options.holdFrames, 0, 90) : null;
  if (delay != null && hold != null) return [{ launchDelay: delay, holdFrames: hold }];

  // Keep the search bounded.  The live control is boost on one frame, then
  // held glide until release; these candidates cover immediate and late
  // boosts, short hops, and the long-glide recovery used at high speed.
  const delays = delay == null ? [0] : [delay];
  const holds = hold == null ? [0, 8, 16, 24] : [hold];
  for (const d of delays) for (const h of holds) controls.push({ launchDelay: d, holdFrames: h });
  return controls;
}

function simulateSingle(options, targetIndex = 1, target = null, motionCase = 0) {
  const o = normaliseJumpOptions(options);
  const sourceWidth = o.sourceWidth;
  const targetWidth = target?.width == null ? o.targetWidth : clamp(target.width, PLATFORM_W_MIN, PLATFORM_W_MAX);
  const fromY = target?.fromY == null ? o.fromY : clamp(target.fromY, PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  const toY = target?.y == null ? o.toY : clamp(target.y, PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  const gap = target?.launchGap == null
    ? (target?.gap == null ? o.gap : clamp(target.gap, GAP_MIN, GAP_MAX))
    : Math.max(GAP_MIN, target.launchGap);
  const targetDistance = target?.distance == null ? o.distance : Math.max(0, target.distance);
  const targetProfileIndex = target?.index == null ? targetIndex : target.index;
  const sourceMotionSign = typeof motionCase === 'object' ? motionCase.source : (Number.isInteger(o.sourceMotionSign) ? o.sourceMotionSign : 0);
  const targetMotionSign = typeof motionCase === 'object' ? motionCase.target : (Number.isInteger(o.motionSign) ? o.motionSign : 0);
  const motionLv = motionLevel(targetDistance);
  const sourceProfile = motionProfile(Math.max(0, targetProfileIndex - 1), motionLv);
  const targetProfile = motionProfile(targetProfileIndex, motionLv);
  const targetX0 = o.sourceLeft + sourceWidth + gap;
  const sourceTop = fromY + 0.2;
  const bikeLeft = BIKE_X - BIKE_HW;
  const bikeRight = BIKE_X + BIKE_HW;

  let y = sourceTop + BIKE_HH;
  let prevY = y;
  let vy = 0;
  let grounded = true;
  let forwardBonus = 0;
  let scrollSpeed = o.speed;
  let targetX = targetX0;
  let sourceX = o.sourceLeft;
  let launchFrame = -1;
  let worldDistance = 0;
  let previousSourceOffset = profileOffset(fromY, sourceProfile, 0, sourceMotionSign);
  y += previousSourceOffset;
  prevY = y;

  const launchDelay = clamp(finite(o.launchDelay, 0), 0, 36);
  const holdFrames = clamp(finite(o.holdFrames, 0), 0, 120);
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    if (frame === launchDelay && grounded) {
      vy = BOOST_IMPULSE;
      forwardBonus = BOOST_FORWARD;
      grounded = false;
      launchFrame = frame;
    }

    prevY = y;
    let gravity;
    if (grounded) gravity = GRAVITY;
    else if (frame - launchFrame >= 0 && frame - launchFrame < holdFrames) gravity = GLIDE_GRAVITY;
    else if (vy < 0) gravity = DIVE_GRAVITY;
    else gravity = GRAVITY;
    vy = clamp(vy + gravity * DT, MAX_FALL_SPEED, MAX_RISE_SPEED);
    y += vy * DT;
    forwardBonus = Math.max(0, forwardBonus - FORWARD_DECAY * DT);
    scrollSpeed = Math.min(30, scrollSpeed + SCROLL_ACCEL * DT);
    const move = (scrollSpeed + forwardBonus) * DT;
    worldDistance += move;
    sourceX -= move;
    targetX -= move;

    const currentSeconds = frame * DT;
    const liveOffset = profileOffset(toY, targetProfile, currentSeconds, targetMotionSign);
    if (grounded) {
      // game.js carries a grounded rider with the standing platform after the
      // world-move step. Preserve that exact order for launch delays.
      const sourceOffset = profileOffset(fromY, sourceProfile, currentSeconds, sourceMotionSign);
      const rise = sourceOffset - previousSourceOffset;
      y += rise;
      prevY += rise;
      previousSourceOffset = sourceOffset;
      // checkCollisions() restores a grounded rider to the standing surface
      // after updateWorld() has moved that deck. This also makes launchDelay
      // represent real grounded travel instead of a free-fall timer.
      y = fromY + sourceOffset + 0.2 + BIKE_HH;
      prevY = y;
      vy = 0;
    }
    const targetTop = toY + liveOffset + 0.2;
    const bikeBottom = y - BIKE_HH;
    const prevBottom = prevY - BIKE_HH;
    const targetOverlap = bikeRight > targetX && bikeLeft < targetX + targetWidth;
    const crossed = prevBottom >= targetTop - 0.05 && bikeBottom <= targetTop + 0.1;
    const resting = bikeBottom <= targetTop + 0.1 && bikeBottom >= targetTop - 0.6;
    if (!grounded && targetOverlap && vy <= 0 && (crossed || resting)) {
      y = targetTop + BIKE_HH;
      grounded = true;
      return {
        survivable: true,
        landed: true,
        targetIndex,
        skipCount: Math.max(0, targetIndex - 1),
        launchFrame,
        landingFrame: frame,
        frames: frame + 1,
        time: (frame + 1) * DT,
        landingX: BIKE_X,
        landingY: y,
        worldDistance,
        scrollSpeed,
        holdFrames,
        motionSign: targetMotionSign,
        sourceMotionSign,
        sourceX,
        targetX,
      };
    }

    // The live collision loop would still allow the launch platform to carry
    // the bike while grounded.  Once it is left behind, a non-launched rider
    // cannot recover this jump, so terminate this candidate early.
    const sourceOverlap = bikeRight > sourceX && bikeLeft < sourceX + sourceWidth;
    if (grounded && !sourceOverlap) break;
    if (y < -5 || (targetX + targetWidth < bikeLeft - 1 && vy < 0)) break;
  }
  return {
    survivable: false,
    landed: false,
    targetIndex,
    skipCount: Math.max(0, targetIndex - 1),
    launchFrame,
    holdFrames,
    motionSign: targetMotionSign,
    sourceMotionSign,
    reason: launchFrame < 0 ? 'launch platform left before launch' : 'no swept landing overlap',
  };
}

function searchSingleJump(options, targetIndex = 1, target = null) {
  const o = normaliseJumpOptions(options);
  const motionCases = o.fast ? [0]
    : (o.moving === false ? [0]
      : (Number.isInteger(o.motionSign) && o.motionSign >= -1 && o.motionSign <= 1
        ? [{ source: Number.isInteger(o.sourceMotionSign) ? o.sourceMotionSign : o.motionSign, target: o.motionSign }]
        : (motionLevel(o.distance) > 0
          ? [
            { source: -1, target: 1 }, // downhill source -> uphill target
            { source: 1, target: -1 }, // uphill source -> downhill target
            { source: -1, target: -1 },
            { source: 1, target: 1 },
          ]
          : [0])));
  let worst = null;
  const checkedCases = [];
  for (const motionSign of motionCases) {
    checkedCases.push(typeof motionSign === 'object' ? { source: motionSign.source, target: motionSign.target } : { source: 0, target: motionSign });
    let found = null;
    const controlSets = o.allowDelayed === false ? [controlsForSearch(o)] : [controlsForSearch(o), controlsForSearch({ ...o, delayed: true })];
    for (const controlSet of controlSets) {
      for (const control of controlSet) {
        const result = simulateSingle({ ...o, ...control }, targetIndex, target, motionSign);
        if (result.survivable) {
          found = result;
          break;
        }
      }
      if (found) break;
    }
    if (!found) return null;
    // A route is accepted only if every requested motion extreme lands. Carry
    // the slowest valid case as the conservative connected-route state.
    if (!worst || found.frames > worst.frames) worst = found;
  }
  if (worst) worst.motionCasesChecked = checkedCases;
  return worst;
}

function asRoof(value, index, distance) {
  if (!value || typeof value !== 'object') return null;
  return {
    width: clamp(finite(value.width, 5), PLATFORM_W_MIN, PLATFORM_W_MAX),
    gap: clamp(finite(value.gap, 3), GAP_MIN, GAP_MAX),
    y: clamp(finite(value.y, 1), PLATFORM_Y_MIN, PLATFORM_Y_MAX),
    distance: Math.max(0, finite(value.distance, distance)),
    index,
  };
}

function searchConnectedCourse(roofs, options = {}) {
  const list = roofs.map((roof, i) => asRoof(roof, i + 1, options.distance ?? 0)).filter(Boolean);
  if (!list.length) return { survivable: true, landed: false, frames: 0, landings: 0, skipped: 0, trace: [] };
  let currentY = clamp(finite(options.fromY ?? options.lastY, list[0].y), PLATFORM_Y_MIN, PLATFORM_Y_MAX);
  let currentWidth = clamp(finite(options.sourceWidth, 5), PLATFORM_W_MIN, PLATFORM_W_MAX);
  let currentLeft = finite(options.sourceLeft ?? options.fromX, BIKE_X - BIKE_HW);
  let sourceGap = clamp(finite(options.sourceGap ?? options.gap, 3), GAP_MIN, GAP_MAX);
  let speed = clamp(finite(options.speed, 8), 0, 30);
  let distance = Math.max(0, finite(options.distance, 0));
  let totalFrames = 0;
  let skipped = 0;
  const trace = [];
  let start = 0;

  while (start < list.length) {
    // Search a short downstream window. At 30 m/s the immediate deck can pass
    // before a same-height arc descends; a connected course must be allowed to
    // land on a later deck, exactly as a player would skip it.
    let landed = null;
    for (let look = 0; look < 6 && start + look < list.length; look++) {
      const candidate = list[start + look];
      let gapFromCurrent;
      gapFromCurrent = sourceGap;
      for (let j = start; j < start + look; j++) {
        // Each intermediate roof contributes its own width and the gap after
        // it.  The candidate's gap is deliberately not included: it is the
        // space after the candidate, per spawnPlatform's contract.
        gapFromCurrent += list[j].width + list[j].gap;
      }
      const sourcePositions = [currentLeft];
      // A touchdown may occur anywhere during the horizontal overlap window.
      // If the previous deck was very wide, also test its two legal overlap
      // edges; this is still a real platform position, not a teleport.
      for (const edge of [BIKE_X - BIKE_HW, BIKE_X + BIKE_HW - currentWidth]) {
        if (Math.abs(edge - currentLeft) > 1e-6) sourcePositions.push(edge);
      }
      for (const sourceLeft of sourcePositions) {
        const result = searchSingleJump({
          ...options,
          sourceWidth: currentWidth,
          sourceLeft,
          fromY: currentY,
          toY: candidate.y,
          targetWidth: candidate.width,
          gap: gapFromCurrent,
          speed,
          distance: candidate.distance || distance,
        }, look + 1, { ...candidate, launchGap: gapFromCurrent });
        if (result) {
          landed = { result, candidate, look };
          break;
        }
      }
      if (landed) break;
    }
    if (!landed) {
      return { survivable: false, landed: false, frames: totalFrames, time: totalFrames * DT, landings: trace.length, skipped, trace, reason: `no route from roof ${start}` };
    }
    totalFrames += landed.result.frames;
    skipped += landed.look;
    trace.push({ ...landed.result, roof: start + landed.look, phrase: roofs[start + landed.look]?.phrase });
    // Carry the actual touchdown surface, including any moving-deck offset,
    // into the next launch rather than snapping back to the deck's baseY.
    currentY = landed.result.landingY - BIKE_HH - 0.2;
    currentWidth = landed.candidate.width;
    currentLeft = landed.result.targetX ?? (BIKE_X - BIKE_HW);
    sourceGap = landed.candidate.gap;
    speed = landed.result.scrollSpeed ?? Math.min(30, speed + SCROLL_ACCEL * landed.result.time);
    distance += landed.result.worldDistance ?? speed * landed.result.time;
    start += landed.look + 1;
  }
  return { survivable: true, landed: true, frames: totalFrames, time: totalFrames * DT, landings: trace.length, skipped, trace };
}

/**
 * Search contract:
 *
 *   simulateJump({ fromY, toY, sourceWidth, targetWidth, gap, speed, distance })
 *
 * returns the shortest deterministic boost/glide candidate that lands on the
 * target while applying live update order (boost, gravity/integration, scroll,
 * swept collision).  Set `moving:false` for static terrain.  By default a
 * moving target is checked at both legal motion extremes and at its live sine
 * profile; `motionSign:-1|1` can be used to inspect one extreme.  Pass
 * `course` or `roofs` as an array to search a connected route with up to two
 * downstream skips per launch.  The search excludes obstacle collision, fuel
 * depletion, coyote edge cases and arbitrary mid-air re-boosts.  It proves a
 * candidate input schedule under the terrain model; it is not a difficulty
 * guarantee for every player.
 */
export function simulateJump(input = {}, extraOptions = {}) {
  const options = Array.isArray(input)
    ? { ...(extraOptions && typeof extraOptions === 'object' ? extraOptions : {}), course: input }
    : (input && typeof input === 'object' ? input : {});
  const roofs = Array.isArray(options.course) ? options.course : (Array.isArray(options.roofs) ? options.roofs : null);
  if (roofs) return searchConnectedCourse(roofs, options);
  return searchSingleJump(options, finite(options.targetIndex, 1), options.target ?? null) ?? {
    survivable: false,
    landed: false,
    targetIndex: finite(options.targetIndex, 1),
    frames: MAX_FRAMES,
    time: MAX_FRAMES * DT,
    reason: 'no boost/glide schedule reaches the target',
  };
}

// A constant-time construction preflight. The exported simulator remains the
// authoritative swept 60 Hz search; this inexpensive estimate prevents course
// generation from spending that search budget on every roof in a 10,000-run
// metrics pass. It uses the same boost forward kick and a conservative landing
// time band from the live gravity constants.
function quickPreflight({ sourceLeft, sourceWidth, sourceGap, fromY, toY, targetWidth, speed }) {
  const fallBias = clamp((fromY - toY) * 0.025, -0.08, 0.08);
  const time = clamp(0.67 + fallBias + (speed > 18 ? -0.08 : 0), 0.48, 0.86);
  const move = (speed + BOOST_FORWARD) * time;
  const targetX = sourceLeft + sourceWidth + sourceGap - move;
  const overlap = targetX < BIKE_X + BIKE_HW && targetX + targetWidth > BIKE_X - BIKE_HW;
  return { survivable: overlap, targetX, time };
}

/** Create a stateful seeded course stream. */
export function createCourse(seed = 0) {
  const random = mulberry32(seedToUint(seed));
  let previousInstancePhrase = '';
  let lastDemandPhrase = '';
  let recoveryRemaining = 0;
  let roofIndex = 0;
  let previousWidth = 5;
  let previousGap = 3;
  let previousY = 1;
  let previousLeft = BIKE_X - BIKE_HW;
  let instanceSerial = 0;
  let instance = null;

  function beginInstance(phrase, role, forgiving, allowHazard, distance, anchorY) {
    const pattern = phrasePattern(phrase, distance);
    const length = pattern.offsets.length;
    const scale = range(random, 0.82, 1.18);
    const offsets = pattern.offsets.map(offset => offset * scale + range(random, -0.06, 0.06));
    instance = {
      phrase,
      role,
      forgiving,
      allowHazard,
      pattern,
      length,
      index: 0,
      anchorY: anchorY,
      widthScale: range(random, 0.94, 1.06),
      gapScale: range(random, 0.92, 1.08),
      offsets,
      serial: ++instanceSerial,
    };
    previousInstancePhrase = phrase;
  }

  function next(input = {}) {
    const distance = Math.max(0, finite(input.distance, roofIndex ? roofIndex * 20 : 0));
    const speed = clamp(finite(input.speed, 8 + Math.min(22, distance * 0.05)), 0, 30);
    const lastY = clamp(finite(input.lastY, previousY), PLATFORM_Y_MIN, PLATFORM_Y_MAX);
    const d = difficultyAt(distance);
    if (!instance || instance.index >= instance.length) {
      if (recoveryRemaining > 0) {
        beginInstance('rest', 'recovery', true, false, distance, lastY);
        recoveryRemaining = 0;
      } else {
        const phrase = pickDifferent(random, DEMANDING, lastDemandPhrase || previousInstancePhrase);
        lastDemandPhrase = phrase;
        beginInstance(phrase, 'demanding', false, d > 0.12, distance, lastY);
      }
    }

    const patternIndex = instance.index;
    const variation = range(random, -1, 1);
    const speedD = clamp((speed - 8) / 22, 0, 1);
    let width = instance.pattern.widthBase * instance.widthScale + variation * (instance.forgiving ? 0.35 : 0.28);
    let gap = instance.pattern.gapBase * instance.gapScale + range(random, -0.22, 0.22);
    if (instance.forgiving) {
      width += 0.55 + (1 - d) * 0.35;
      gap = Math.max(GAP_MIN, gap - 0.2 * (1 - d) - 0.1 * speedD);
    }
    width = clamp(width, PLATFORM_W_MIN, PLATFORM_W_MAX);
    gap = clamp(gap, GAP_MIN, GAP_MAX);
    const motifOffset = instance.offsets[patternIndex] ?? 0;
    let y = clamp(instance.anchorY + motifOffset + range(random, -0.08, 0.08) * (0.7 + d * 0.5), PLATFORM_Y_MIN, PLATFORM_Y_MAX);

    // Preflight is a bounded construction hint only. It influences a small
    // geometry retry, never the phrase identity or its motif order.
    let check = quickPreflight({ sourceLeft: previousLeft, sourceWidth: previousWidth, sourceGap: previousGap, fromY: lastY, toY: y, targetWidth: width, speed });
    if (!check.survivable && instance.forgiving) {
      width = clamp(width + 0.45, PLATFORM_W_MIN, PLATFORM_W_MAX);
      y = clamp(lerp(y, lastY, 0.5), PLATFORM_Y_MIN, PLATFORM_Y_MAX);
      check = quickPreflight({ sourceLeft: previousLeft, sourceWidth: previousWidth, sourceGap: previousGap, fromY: lastY, toY: y, targetWidth: width, speed });
    }

    const result = {
      width,
      gap,
      y,
      phrase: instance.phrase,
      role: instance.role,
      forgiving: instance.forgiving,
      allowHazard: instance.allowHazard,
      boundary: patternIndex === 0 ? 'start' : (patternIndex === instance.length - 1 ? 'finish' : 'middle'),
      instance: instance.serial,
    };
    previousWidth = result.width;
    previousGap = result.gap;
    previousY = result.y;
    if (check?.survivable) previousLeft = check.targetX;
    else previousLeft = BIKE_X - BIKE_HW;
    roofIndex++;
    instance.index++;
    if (instance.index >= instance.length && instance.role === 'demanding') recoveryRemaining = 2;
    return result;
  }

  return Object.freeze({ next });
}

export default createCourse;
