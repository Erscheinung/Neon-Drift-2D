// ============================================================
// DAYTIME: which hour the sky shows. Pure functions, no DOM.
// A run opens at the player's own local hour, travels into night, and a
// rider who lasts long enough reaches sunrise.
// ============================================================
export const NIGHT_AT = 40;       // seconds into a daytime run when night has fallen
export const SUNRISE_AT = 150;    // seconds of riding that reach sunrise
const NIGHT_HOUR = 22, SUNRISE_HOUR = 30.4;      // 30.4 = 06:24 the next morning
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (h) => ((h % 24) + 24) % 24;

export function localHour(date = new Date()) { return date.getHours() + date.getMinutes() / 60; }
export const isNight = (hour) => { const h = wrap(hour); return h >= 20.6 || h < 4.8; };

// Hour (may pass 24) shown `seconds` into a run that began at `start`.
export function runHour(start, seconds) {
  const s = Math.max(0, seconds), h = wrap(start), dark = isNight(h);
  const from = dark ? (h < 12 ? h + 24 : h) : h;
  const night = dark ? Math.min(from, 28.2) : NIGHT_HOUR;
  if (s < NIGHT_AT) return dark ? night : from + (night - from) * smooth(0, NIGHT_AT, s);
  if (s < SUNRISE_AT - 25) return night + (Math.max(night, 28.4) - night) * ((s - NIGHT_AT) / (SUNRISE_AT - 25 - NIGHT_AT));
  if (s < SUNRISE_AT + 10) return 28.4 + (SUNRISE_HOUR + .4 - 28.4) * ((s - SUNRISE_AT + 25) / 35);
  // After sunrise the whole day turns over again, slowly.
  return 30.8 + ((s - SUNRISE_AT - 10) * .1) % 24;
}

// 0 in daylight, 1 at night.
export function nightAmount(hour) { const h = wrap(hour); return h > 12 ? smooth(18.7, 20.6, h) : 1 - smooth(4.9, 6.3, h); }

// 0 new, .5 full, 1 new again. Mean lunar cycle, good to about half a day.
export function moonPhase(date = new Date()) { const d = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853; return d - Math.floor(d); }

export function greeting(hour) { const h = wrap(hour); return h < 4.8 ? 'The small hours' : h < 8 ? 'Early post' : h < 12 ? 'Morning round' : h < 16.5 ? 'Afternoon round' : h < 20.6 ? 'Evening post' : 'Night post'; }
