// ============================================================
// DIRECTOR: reads how well you ride and sets the pace, the road ahead and what
// turns up on it. Pure rules: no DOM, no three.js, no Math.random, no storage.
// ============================================================
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const SPEED_START = 9, SPEED_TOP = 20;

// `saved` is the form you ended recent runs in, so a good rider never restarts at a crawl.
export const createDirector = (saved = 0) => ({ skill: clamp(Number(saved) || 0) * .6, phrases: 0, rests: 0 });

// Good landings raise it, untidy ones lower it, and it never jumps.
export function judge(d, kind, links = 0) {
  if (kind === 'perfect') d.skill += .035 + .012 * Math.min(4, links);
  else if (kind === 'clean') d.skill -= .022;
  return d.skill = clamp(d.skill);
}
export const remember = (saved, skill) => clamp((Number(saved) || 0) * .5 + clamp(skill) * .5);

// Push for a while, then a breath. 0 calm, 1 pressing.
export const tension = (seconds) => .5 - .5 * Math.cos(seconds * Math.PI * 2 / 26);
export function targetSpeed(d, seconds) { return clamp(SPEED_START + Math.min(4.4, seconds * .10) + d.skill * 6 * clamp(seconds / 25) + tension(seconds) * .8, SPEED_START, SPEED_TOP); }
// Speed gathers gently and eases off sooner than it builds.
export function pace(d, speed, seconds, dt) { const to = targetSpeed(d, seconds); return speed + clamp(to - speed, -.7 * dt, .34 * dt); }
// Terrain, hazards and moving roofs all read this one number of metres.
export const reach = (d, distance, seconds = 0) => distance + d.skill * 380 + (tension(seconds) - .5) * 60;

// What a stretch of road is about. The first few teach one thing each; after that
// a shuffled bag means nothing repeats back to back and nothing goes missing.
const OPENING = ['lantern', 'lift', 'wire', 'lantern', 'sink'], BAG = ['lantern', 'lift', 'wire', 'gates', 'sink', 'lantern', 'wire', 'rush'];
export function stretch(d, random) {
  const n = d.phrases++;
  if (n < OPENING.length) return d.last = OPENING[n];
  if (!d.bag || !d.bag.length) { d.bag = [...BAG]; for (let i = d.bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [d.bag[i], d.bag[j]] = [d.bag[j], d.bag[i]]; } }
  let i = d.bag.findIndex((f) => f !== d.last); if (i < 0) i = 0;
  return d.last = d.bag.splice(i, 1)[0];
}
// Every third breather is a choice of upgrade or the koi, turn about.
export function breather(d) { const n = ++d.rests; return n % 6 === 3 ? 'choice' : n % 6 === 0 ? 'koi' : 'rest'; }

// Upgrades last for one run. They are offered in a fixed order, two at a time.
export const UPGRADES = [
  { id: 'wing', badge: 0, max: 2, name: 'Second wind', text: 'Tap in mid-air to hop again' },
  { id: 'magnet', badge: 1, max: 2, name: 'Magnet scarf', text: 'Letters fly to you, lanterns reach further' },
  { id: 'crane', badge: 3, max: 1, name: 'Paper crane', text: 'Catches you once if you fall' },
  { id: 'spin', badge: 4, max: 2, name: 'Pinwheel', text: 'Spin faster for doubles and triples' },
  { id: 'bell', badge: 2, max: 1, name: 'Bell landing', text: 'Perfects knock out hazards ahead' },
  { id: 'spark', badge: 5, max: 1, name: 'Live wire', text: 'Wires pay double and restore your hop' },
];
export function offer(owned, turn) {
  const open = UPGRADES.filter((u) => (owned[u.id] || 0) < u.max); if (open.length < 2) return null;
  const a = (turn * 2) % open.length; return [open[a], open[(a + 1) % open.length]];
}
