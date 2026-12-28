// How the scooter turns in the air. The angle here is the one landings are judged on.
const TAU = Math.PI * 2;
export const SPIN_FREE = 3.1 * Math.PI;    // rad/s it winds up to when curled
export const SPIN_HELD = 0.7 * Math.PI;    // rad/s it coasts down to when held open
export const SPIN_START = 0.6 * Math.PI;   // turn already in the frame as it leaves a roof
const WIND_UP = 0.13, WIND_DOWN = 0.16;    // seconds: momentum builds and fades, never snaps
const SWING = 0.25;                        // heavy side down: whips past upside down, hangs near level

export const createSpin = () => ({ angle: 0, turns: 0, rate: SPIN_START });
export function resetSpin(spin) { spin.angle = 0; spin.turns = 0; spin.rate = SPIN_START; }
export const turnRate = (spin) => spin.rate * (1 - SWING * Math.cos(spin.angle));

// `gain` comes from the Pinwheel upgrade. Holding always brakes to the same steady rate.
export function stepSpin(spin, held, dt, gain = 1) {
  spin.rate += ((held ? SPIN_HELD : SPIN_FREE * gain) - spin.rate) * (1 - Math.exp(-dt / (held ? WIND_DOWN : WIND_UP)));
  spin.angle += turnRate(spin) * dt;
  while (spin.angle >= TAU) { spin.angle -= TAU; spin.turns++; }
}

// The road picks the trick: climb and you flip back, drop and you dive over the
// front, stay level and you roll or whirl. Nothing random, so riders learn it.
const LEVEL = ['roll', 'back', 'whirl', 'front'];
export function chooseTrick(rise, count) { return rise > 0.45 ? 'back' : rise < -0.45 ? 'front' : LEVEL[count % LEVEL.length]; }
const TIMES = ['', '', 'Double ', 'Triple ', 'Quadruple '];
export const trickName = (trick, turns) => { const n = TIMES[Math.min(4, turns)] || ''; return n ? n + TRICK_NAMES[trick].toLowerCase() : TRICK_NAMES[trick]; };
export const TRICK_NAMES = { back: 'Backflip', front: 'Front flip', roll: 'Barrel roll', whirl: 'Whirl' };
