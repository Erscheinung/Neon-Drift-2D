// ============================================================
// PLATFORM MOTION: asynchronous vertical bobbing that ramps with distance.
// ------------------------------------------------------------
// Pure functions (no three.js, no Math.random) so they are unit-testable and
// never consume the terrain RNG.
//
//   0 m .. MOTION_START_M        every platform is static (learn the basics)
//   MOTION_START_M .. FULL       share of moving platforms, amplitude and
//                                speed all ramp up with motionLevel()
//   >= MOTION_FULL_M             ~70% move, up to ±0.6 units at <=1.1 rad/s
//
// Offsets are clamped to the game's PLATFORM_Y_MIN..MAX band, so a moving deck
// never creates a jump taller than the existing worst case.
//
// TODO(you): try a "step" profile (hold, quick move, hold) for late game.
// TODO(you): split levels into explicit bands (roadmap #9) if this feels linear.
// ============================================================

export const MOTION_START_M = 120;
export const MOTION_FULL_M = 650;
export const MAX_AMPLITUDE = 0.6;
export const MAX_SPEED = 1.1; // rad/s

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
    amplitude: 0.2 + hash(index) * (MAX_AMPLITUDE - 0.2) * (0.25 + 0.75 * lv), // 0.2 -> 0.6
    speed: 0.5 + hash(index + 19) * (MAX_SPEED - 0.5) * (0.5 + 0.5 * lv),      // 0.5 -> 1.1
    phase: hash(index + 47) * Math.PI * 2,
  };
}

// Vertical offset at time `seconds`, kept inside [minY, maxY] around baseY.
export function platformOffset(seconds, profile, baseY, minY, maxY) {
  if (!profile || !profile.enabled) return 0;
  const amplitude = Math.min(profile.amplitude, Math.max(0, baseY - minY), Math.max(0, maxY - baseY));
  return Math.sin(seconds * profile.speed + profile.phase) * amplitude;
}
