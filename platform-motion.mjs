// ============================================================
// PLATFORM MOTION: roofs that rise and fall, more of them and further as you go.
// Pure functions (no three.js, no Math.random), so they never touch the terrain RNG.
//
//   0 m .. MOTION_START_M        every roof is still (learn the basics)
//   MOTION_START_M .. FULL       share, travel and speed all ramp with motionLevel()
//
// A roof travels its whole amplitude: one that sits near the edge of the height
// band is moved inward first, so the band and the tallest jump never grow.
// ============================================================

export const MOTION_START_M = 70;
export const MOTION_FULL_M = 560;
export const MAX_AMPLITUDE = 1.0;
export const MAX_SPEED = 1.5; // rad/s

const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// 0 before MOTION_START_M, rising linearly to 1 at MOTION_FULL_M.
export function motionLevel(distance) {
  if (!Number.isFinite(distance)) return 0;
  return Math.max(0, Math.min(1, (distance - MOTION_START_M) / (MOTION_FULL_M - MOTION_START_M)));
}

// Deterministic per-platform profile, sampled once when the platform spawns.
export function motionProfile(index, level = 0) {
  const lv = Math.max(0, Math.min(1, level));
  const share = 0.3 + 0.4 * lv;                                  // 30% -> 70% moving
  return {
    enabled: lv > 0 && hash(index + 83) < share,
    amplitude: 0.3 + (.25 + .75 * hash(index)) * (MAX_AMPLITUDE - 0.3) * (0.3 + 0.7 * lv),
    speed: 0.7 + hash(index + 19) * (MAX_SPEED - 0.7) * (0.5 + 0.5 * lv),
    phase: hash(index + 47) * Math.PI * 2,
  };
}

// How far a roof travels each way, and how far its middle moves to make room.
export function motionSpan(profile, baseY, minY, maxY) {
  const travel = Math.min(profile.amplitude, (maxY - minY) / 2);
  return { travel, shift: Math.max(minY + travel, Math.min(maxY - travel, baseY)) - baseY };
}

// Vertical offset at time `seconds`, kept inside [minY, maxY] around baseY.
export function platformOffset(seconds, profile, baseY, minY, maxY) {
  if (!profile || !profile.enabled) return 0;
  const { travel, shift } = motionSpan(profile, baseY, minY, maxY);
  return shift + Math.sin(seconds * profile.speed + profile.phase) * travel;
}
