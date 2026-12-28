// Pure landing flow state for the Midnight Paper City run.
//
// Contracts:
// - judgeLanding() is side-effect free. It accepts the current, normalised
//   rotation angle (0..2PI), the number of turns already completed, airborne
//   time and an informational impact value. Impact is intentionally not a
//   quality gate: collision safety is owned by the caller.
// - land() accepts either the raw judgeLanding metrics or a pre-judged
//   { kind, error } result with `flips` alongside it. It mutates the flow and
//   awards one result per touchdown. A short (< 0.3s) hop changes nothing.
// - `flips` in land()'s return value is the number of completed turns scored
//   for this touchdown. A final turn that is just short of 2PI is credited only
//   when it is inside PERFECT_WINDOW_RAD.
// - nearMiss() is deliberately not debounced. The hazard caller owns the
//   once-per-hazard rule and calls it once for each qualifying hazard.
// - tick() only eases energy toward the chain signal; it never awards points
//   or changes chain/stat counters.

export const TAU = Math.PI * 2;
export const PERFECT_MIN_AIR_TIME = 0.3;

// The turn itself lives in spin.mjs; judgment here is angle-based only.
export const TIMING_JITTER_STD_MS = 45;
// Tuned on real courses with the spin in spin.mjs: about a third of quick taps and
// most short holds can land a Perfect, while long floats need a well-timed release.
export const PERFECT_WINDOW_RAD = 0.32;
export const PERFECT_WINDOW_DEG = PERFECT_WINDOW_RAD * 180 / Math.PI;

export const MAX_LINKS = 9;
export const ENERGY_CHAIN_CAP = 9;
export const ENERGY_PULSE = 0.12;
export const ENERGY_EASE_SECONDS = 0.35;

const EPSILON = 1e-12;
const TIERS = Object.freeze([
  { at: 9, multiplier: 5 },
  { at: 5, multiplier: 3 },
  { at: 2, multiplier: 2 },
  { at: 0, multiplier: 1 },
]);

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normaliseAngle(angle) {
  const value = finiteOr(Number(angle), 0);
  const wrapped = value % TAU;
  return wrapped < 0 ? wrapped + TAU : wrapped;
}

function absoluteLevelError(flipAngle) {
  const angle = normaliseAngle(flipAngle);
  return Math.min(angle, TAU - angle);
}

function safeFlips(flips) {
  return Math.max(0, Math.floor(finiteOr(Number(flips), 0)));
}

function tierForChain(chain) {
  const value = Math.max(0, Math.floor(finiteOr(Number(chain), 0)));
  return TIERS.find(tier => value >= tier.at).multiplier;
}

function chainEnergy(chain) {
  return clamp(finiteOr(Number(chain), 0) / ENERGY_CHAIN_CAP, 0, 1);
}

function isEarlyTurn(angle, flips, error) {
  const raw = finiteOr(Number(angle), 0);
  const completed = safeFlips(flips);
  // At exactly 2PI a caller normally increments flips and resets the angle to
  // zero. Credit that endpoint only when it is the first reported turn; this
  // avoids double-counting a completed turn while still handling raw samples
  // that land exactly on the boundary.
  const beforeEndpoint = raw >= TAU - PERFECT_WINDOW_RAD - EPSILON && raw < TAU;
  const exactFirstEndpoint = completed === 0 && Math.abs(raw - TAU) <= EPSILON;
  return error <= PERFECT_WINDOW_RAD + EPSILON && (beforeEndpoint || exactFirstEndpoint);
}

function judgedLanding(landing) {
  const value = landing && typeof landing === 'object' ? landing : {};
  const hasMetrics = 'airTime' in value || 'flipAngle' in value;
  if (hasMetrics) return judgeLanding(value);
  if (value.kind === 'perfect' || value.kind === 'clean' || value.kind === 'hop') {
    return { kind: value.kind, error: finiteOr(Number(value.error), 0) };
  }
  return judgeLanding(value);
}

/**
 * Classify one safe touchdown by rotation quality.
 *
 * `error` is the absolute wrapped distance to level (0 radians). A touchdown
 * with no completed turn can still be Perfect when it is just before 2PI; the
 * final turn is credited by land() under the same window. Short hops are
 * intentionally classified before rotation quality and are always `hop`.
 */
export function judgeLanding({ flipAngle = 0, flips = 0, airTime = 0 } = {}) {
  const error = absoluteLevelError(flipAngle);
  const airborne = finiteOr(Number(airTime), 0);
  if (airborne < PERFECT_MIN_AIR_TIME) return { kind: 'hop', error };

  const completed = safeFlips(flips);
  const hasTurn = completed > 0 || isEarlyTurn(flipAngle, completed, error);
  const kind = error <= PERFECT_WINDOW_RAD + EPSILON && hasTurn ? 'perfect' : 'clean';
  return { kind, error };
}

/** Create an independent, empty run flow. */
export function createFlow() {
  return {
    chain: 0,
    points: 0,
    energy: 0,
    stats: {
      perfects: 0,
      landings: 0,
      bestChain: 0,
    },
  };
}

/**
 * Apply a touchdown result in place.
 *
 * With raw metrics, `landing` should contain flipAngle, flips, airTime and
 * impact. A pre-judged object may instead contain kind/error and flips. The
 * returned tier values are numeric multipliers (1, 2, 3 or 5), and `energy`
 * is the flow's current bounded value; call tick() to ease it after a chain
 * change.
 */
export function land(flow, landing = {}) {
  if (!flow || typeof flow !== 'object') throw new TypeError('land() requires a flow object');
  const result = judgedLanding(landing);
  const beforeChain = Math.max(0, Math.floor(finiteOr(Number(flow.chain), 0)));
  const tierBefore = tierForChain(beforeChain);

  if (!flow.stats || typeof flow.stats !== 'object') {
    flow.stats = { perfects: 0, landings: 0, bestChain: beforeChain };
  }
  flow.stats.perfects = Math.max(0, Math.floor(finiteOr(Number(flow.stats.perfects), 0)));
  flow.stats.landings = Math.max(0, Math.floor(finiteOr(Number(flow.stats.landings), 0)));
  flow.stats.bestChain = Math.max(beforeChain, Math.floor(finiteOr(Number(flow.stats.bestChain), 0)));
  flow.points = finiteOr(Number(flow.points), 0);
  flow.energy = clamp(finiteOr(Number(flow.energy), 0), 0, 1);

  // Lanterns, wires and rides since the last roof each multiply this landing.
  const links = Math.min(MAX_LINKS, safeFlips(landing.links));
  let scoredFlips = result.kind === 'hop' ? 0 : safeFlips(landing.flips);
  if (result.kind === 'perfect' && isEarlyTurn(landing.flipAngle, scoredFlips, result.error)) {
    scoredFlips++;
  }

  if (result.kind === 'perfect') {
    flow.chain = beforeChain + 1;
    flow.stats.perfects++;
    flow.stats.landings++;
  } else if (result.kind === 'clean') {
    flow.chain = Math.max(0, beforeChain - 1);
    flow.stats.landings++;
  } else {
    flow.chain = beforeChain;
  }

  const tierAfter = tierForChain(flow.chain);
  const points = result.kind === 'hop'
    ? 0
    : (scoredFlips * 100 + (result.kind === 'perfect' ? 150 : 0)) * tierAfter * (1 + links);
  flow.points += points;
  flow.stats.bestChain = Math.max(flow.stats.bestChain, flow.chain);

  return {
    kind: result.kind,
    tierBefore,
    tierAfter,
    points,
    flips: scoredFlips,
    energy: flow.energy,
  };
}

/** Pulse energy for one caller-confirmed hazard near miss. */
export function nearMiss(flow) {
  if (!flow || typeof flow !== 'object') throw new TypeError('nearMiss() requires a flow object');
  flow.energy = clamp(finiteOr(Number(flow.energy), 0), 0, 1);
  flow.energy = clamp(Math.max(flow.energy, chainEnergy(flow.chain)) + ENERGY_PULSE, 0, 1);
  return flow.energy;
}

/** Ease energy toward the current chain signal without changing score state. */
export function tick(flow, dt) {
  if (!flow || typeof flow !== 'object') throw new TypeError('tick() requires a flow object');
  flow.energy = clamp(finiteOr(Number(flow.energy), 0), 0, 1);
  const seconds = finiteOr(Number(dt), 0);
  if (seconds <= 0) return flow.energy;
  const alpha = 1 - Math.exp(-seconds / ENERGY_EASE_SECONDS);
  flow.energy += (chainEnergy(flow.chain) - flow.energy) * alpha;
  flow.energy = clamp(flow.energy, 0, 1);
  return flow.energy;
}

