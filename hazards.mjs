// Does a tilted beam touch the rider's box? The beam pivots at its centre and leans the way it is
// drawn: a positive angle turns anticlockwise, so its top goes left.
export function beamHits(beam, box) {
  const half = Math.cos(beam.angle) * beam.length / 2;
  const low = Math.max(box.bottom, beam.y - half), high = Math.min(box.top, beam.y + half);
  if (low > high) return false;
  const slope = Math.tan(beam.angle), a = beam.x - slope * (low - beam.y), b = beam.x - slope * (high - beam.y);
  const thick = beam.width / 2 / Math.cos(beam.angle);
  return box.right > Math.min(a, b) - thick && box.left < Math.max(a, b) + thick;
}

// A hazard is answered by flying over its whole roof, from the roof before to the roof after. So it
// needs two clear roofs since the last one, and a span one good flight can cover with air to spare.
// If the beam is close, the rider must leave the roof before a little early to be high enough in time.
export const HAZARD_TOP = 2.35, CLEAR_ROOFS = 2, FLIGHT = .95, BEAM_REACH = 1.25;
// The hazard stands towards the far edge, which buys the rider time to climb.
export const hazardAt = (width) => Math.max(width / 2, width - 1.2);
export function earlyBy(gapBefore, width, speed, rise = 0) {
  const climb = (HAZARD_TOP + Math.max(0, rise)) / 10.6;
  return Math.max(0, climb * (speed + 4.5) + BEAM_REACH - gapBefore - hazardAt(width));
}
export function canPlaceHazard(clearRoofs, gapBefore, width, gapAfter, speed, rise = 0, takeOff = 2.4) {
  const early = earlyBy(gapBefore, width, speed, rise);
  return clearRoofs >= CLEAR_ROOFS && early <= takeOff - .7 && early + gapBefore + width + gapAfter + 1 <= speed * FLIGHT;
}
