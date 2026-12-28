// Static build: the leaderboard is disabled until a server-side API is configured.
// Never put Airtable credentials or other private keys in browser code.
const LEADERBOARD_API = '';


// ── Player name ──────────────────────────────────────────────────────────────
const NAME_KEY = 'neondrift_player';

// Most recent leaderboard rows, kept so the board can render instantly on death
// while a fresh fetch happens in the background.
let lastRows = [];

export function getPlayerName() {
  return localStorage.getItem(NAME_KEY) || '';
}

export function setPlayerName(name) {
  localStorage.setItem(NAME_KEY, name.trim().slice(0, 20));
}

export function hasPlayerName() {
  return getPlayerName().length > 0;
}

// ── Leaderboard helpers ───────────────────────────────────────────────────────
async function fetchTop10() {
  if (!LEADERBOARD_API) return [];
  try {
    const params = new URLSearchParams({
      'sort[0][field]': 'Score',
      'sort[0][direction]': 'desc',
      maxRecords: 10,
    });
    params.append('fields[]', 'Name');
    params.append('fields[]', 'Score');
    const res = await fetch(`${LEADERBOARD_API}?${params}`);
    if (!res.ok) {
      console.error('Leaderboard fetch error', res.status);
      return [];
    }
    const data = await res.json();
    lastRows = Array.isArray(data.records)
      ? data.records.map(r => ({ name: r.name, score: r.score }))
      : [];
    return lastRows;
  } catch (e) {
    console.error('Leaderboard fetch exception', e);
    return [];
  }
}

async function submitScore(name, score) {
  if (!LEADERBOARD_API) return false;
  try {
    const res = await fetch(LEADERBOARD_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, score }),
    });
    return res.ok;
  } catch {
    // silent — leaderboard is optional
    return false;
  }
}

// Build a leaderboard shown immediately, with the player's own row spliced into
// the correct rank. Used to render the board without waiting on the network.
function optimisticRows(rows, name, score) {
  const merged = rows.filter(r => !(r.name === name && r.score === score));
  merged.push({ name, score });
  merged.sort((a, b) => b.score - a.score);
  return merged.slice(0, 10);
}

// ── Saving ───────────────────────────────────────────────────────────────────
// A run is sent once, when it ends. Opening the board only shows it.
let lastRun = { score: 0, saved: true };

export function submitRun(score) {
  lastRun = { score, saved: score <= 0 };
  if (score > 0 && hasPlayerName()) sendRun();
}

function sendRun() {
  if (lastRun.saved) return Promise.resolve();
  lastRun.saved = true;
  return submitScore(getPlayerName(), lastRun.score);
}

// ── UI ────────────────────────────────────────────────────────────────────────
let playAgainHandler = null;
let openToken = 0;        // a slow refresh may only touch the board it was started for
let returnFocus = null;

export function setLeaderboardPlayAgainHandler(handler) { playAgainHandler = handler; }
export function isLeaderboardOpen() { return !!document.getElementById('hs-modal')?.open; }

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function build() {
  let el = document.getElementById('hs-modal');
  if (el) return el;
  el = document.createElement('dialog');
  el.id = 'hs-modal';
  el.setAttribute('aria-labelledby', 'hs-title');
  el.innerHTML = `
    <h2 id="hs-title">Town record book</h2>
    <ol id="hs-list"></ol>
    <form id="hs-form">
      <label for="hs-name-input" id="hs-label"></label>
      <div class="row">
        <input id="hs-name-input" type="text" maxlength="20" autocomplete="nickname" spellcheck="false">
        <button type="submit" class="btn">Save</button>
      </div>
      <p id="hs-status" role="status"></p>
    </form>
    <div class="row"><button type="button" class="btn quiet" id="hs-close">Close</button><button type="button" class="btn" id="hs-play-again">Ride</button></div>`;
  document.body.appendChild(el);
  for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchstart', 'mousedown']) el.addEventListener(ev, e => e.stopPropagation());
  el.addEventListener('click', e => { if (e.target === el) closeLeaderboard(); });
  // Space must mean "ride" again once the book is shut, not reopen the book.
  el.addEventListener('close', () => {
    const ride = document.getElementById('death-retry');
    if (ride?.offsetParent) ride.focus({ preventScroll: true }); else returnFocus?.blur?.();
  });
  el.querySelector('#hs-close').addEventListener('click', closeLeaderboard);
  el.querySelector('#hs-play-again').addEventListener('click', () => { closeLeaderboard(); playAgainHandler?.(); });
  el.querySelector('#hs-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = el.querySelector('#hs-name-input').value.trim();
    if (!name) { el.querySelector('#hs-name-input').focus(); return; }
    setPlayerName(name);
    const pending = !lastRun.saved, token = openToken;
    paint(el, lastRun.score);
    if (pending) { await sendRun(); await refresh(el, token); }
  });
  return el;
}

function paint(el, score) {
  const name = getPlayerName(), pending = !lastRun.saved && score > 0;
  const rows = LEADERBOARD_API && score > 0 && name ? optimisticRows(lastRows, name, score) : lastRows;
  el.querySelector('#hs-list').innerHTML = rows.length
    ? rows.map((r, i) => `<li${score > 0 && r.score === score && r.name === name ? ' class="you"' : ''}><span>${i + 1}</span><b>${escHtml(r.name)}</b><span>${Number(r.score).toLocaleString()}</span></li>`).join('')
    : `<li class="empty">${LEADERBOARD_API ? 'No records yet. The first page is yours.' : 'This copy of the town keeps no shared book. Your best run is saved on this device.'}</li>`;
  el.querySelector('#hs-form').hidden = !LEADERBOARD_API;
  el.querySelector('#hs-label').textContent = pending ? `Sign your run of ${score.toLocaleString()}` : 'Your name in the book';
  el.querySelector('#hs-name-input').value = name;
  el.querySelector('#hs-status').textContent = score > 0 && !pending ? `Your run of ${score.toLocaleString()} is in the book.` : '';
}

async function refresh(el, token) {
  const rows = await fetchTop10();
  if (token === openToken && rows.length && el.open) paint(el, lastRun.score);
}

// ── Public API ────────────────────────────────────────────────────────────────
export function closeLeaderboard() { const el = document.getElementById('hs-modal'); if (el?.open) el.close(); }

export async function fetchGlobalBest() {
  const rows = await fetchTop10();
  return rows.length ? rows[0] : null;
}

export function showLeaderboard(score = 0) {
  const el = build(), token = ++openToken;
  returnFocus = document.activeElement;
  paint(el, score);
  if (!el.open) el.showModal();
  return refresh(el, token);
}
