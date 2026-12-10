import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/inter';
import './style.css';
import { SCENES, ELECTRONIC, flag, slug } from './scenes.js';
import iso from './iso.json';
import * as liveApi from './live.js';
import { createPlayer } from './player.js';

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const dock = $('#dock');
const SAVED_KEY = 'deck-atlas.saved.v1';

const sceneByCode = new Map(SCENES.map((s) => [s.code, s]));
const state = {
  tab: 'explore', // 'explore' (DJ sets), 'live' (radio) or 'saved'
  genre: null, // an electronic genre opened across all countries
  liveCountry: null,
  liveStations: null, // stations of the open live country; null while loading
  liveCounts: null, // country code -> number of stations
  liveError: false,
  liveQuery: '',
  liveNow: null, // the station in the player
  liveState: 'paused', // 'loading' | 'playing' | 'paused'
  liveQueue: [],
  country: null, // country code or null for the home list
  filter: null, // { type: 'city' | 'genre', value } inside a country
  query: '',
  current: null, // id of the set in the player
  playing: false,
  queue: [], // ids, in the order they were on screen when play was pressed
  visible: [], // ids currently listed
};

let catalogue = {}; // code -> sets
const index = new Map(); // id -> { set, code }
const saved = loadSaved(); // id -> { set, code }
let globe = null;
let failures = 0;
let liveFailures = 0;
const countryName = (code) => iso.names[code] ?? code;

const idOf = (code, set) => `${code}|${set.k}`;
const entry = (id) => index.get(id) ?? saved.get(id);

// ---------- helpers ----------

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function duration(sec) {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

const cover = (set, size = 120) => (set.p ? `https://thumbnailer.mixcloud.com/unsafe/${size}x${size}/${set.p}` : '');

function loadSaved() {
  try {
    return new Map(JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]'));
  } catch {
    return new Map();
  }
}

function persistSaved() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...saved]));
  } catch {}
  $('#saved-count').textContent = saved.size || '';
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const count = (code) => catalogue[code]?.length ?? 0;
const liveScenes = () => SCENES.filter((s) => count(s.code) > 0);

// ---------- rendering ----------

function setRow(id, { showPlace = false } = {}) {
  const { set, code } = entry(id);
  const scene = sceneByCode.get(code);
  const isCurrent = id === state.current;
  const isSaved = saved.has(id);
  const meta = [set.u, duration(set.l), set.y].filter(Boolean).map(esc).join(' · ');
  const place = showPlace ? `<span class="set-place">${flag(code)} ${esc(set.c ?? scene.name)}</span>` : '';
  const tag = !showPlace && (set.g || set.c) ? `<span class="set-place">${esc(set.g ?? set.c)}</span>` : '';
  const img = cover(set);
  return `
    <li class="set${isCurrent ? ' is-current' : ''}${isCurrent && state.playing ? ' is-playing' : ''}" data-id="${esc(id)}">
      <button class="set-play" data-play="${esc(id)}" aria-label="Play ${esc(set.n)} by ${esc(set.u)}">
        <span class="cover">
          ${img ? `<img src="${esc(img)}" alt="" loading="lazy" width="56" height="56" />` : ''}
          <span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </span>
        <span class="set-text">
          <span class="set-title">${esc(set.n)}</span>
          <span class="set-meta">${meta}</span>
          ${place}${tag}
        </span>
      </button>
      <button class="save" data-save="${esc(id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? 'Remove from saved' : 'Save this set'}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>
      </button>
    </li>`;
}

function setList(ids, opts) {
  state.visible = ids;
  return `<ul class="sets">${ids.map((id) => setRow(id, opts)).join('')}</ul>`;
}

function sceneRow(scene) {
  return `
    <li>
      <button class="scene" data-country="${scene.code}">
        <span class="scene-flag" aria-hidden="true">${flag(scene.code)}</span>
        <span class="scene-text">
          <span class="scene-name">${esc(scene.name)}</span>
          <span class="scene-cities">${scene.cities.map((x) => esc(x.name)).join(' · ')}</span>
        </span>
        <span class="scene-count">${count(scene.code)}<span class="sr"> sets</span></span>
      </button>
    </li>`;
}

// Sets of one electronic genre from every country, dealt out one country at a time so the
// list travels instead of playing fifty sets from the same place.
const genreCache = new Map();
function genreIds(genre) {
  if (!genreCache.has(genre)) {
    const piles = liveScenes()
      .map((s) => catalogue[s.code].filter((x) => x.g === genre).map((x) => idOf(s.code, x)))
      .filter((l) => l.length);
    const ids = [];
    for (let i = 0; ids.length < 240 && piles.some((l) => l[i]); i++) for (const l of piles) if (l[i] && ids.length < 240) ids.push(l[i]);
    genreCache.set(genre, { ids, countries: piles.length });
  }
  return genreCache.get(genre);
}

// Genres that belong to one country only make the best doorways into a scene.
function localSounds() {
  const owners = new Map();
  for (const s of liveScenes()) for (const g of s.genres) owners.set(g, [...(owners.get(g) ?? []), s.code]);
  const chips = [];
  for (const [genre, codes] of owners) {
    if (codes.length !== 1) continue;
    const n = catalogue[codes[0]].filter((x) => x.g === genre).length;
    if (n >= 3) chips.push({ genre, code: codes[0] });
  }
  // A different handful each day, stable within the day.
  const day = Math.floor(Date.now() / 864e5);
  return chips
    .map((chip, i) => ({ chip, order: (i * 7919 + day * 104729) % 9973 }))
    .sort((a, b) => a.order - b.order)
    .slice(0, 14)
    .map((x) => x.chip);
}

function renderHome() {
  const total = Object.values(catalogue).reduce((n, l) => n + l.length, 0);
  view.innerHTML = `
    <section class="hero">
      <h1>Every country has a dancefloor.</h1>
      <p class="lede">Spin the globe, land somewhere, press play. Hear what Berlin, Lagos, Mumbai and São Paulo are dancing to, from house, techno and trance to sounds you only find there.</p>
      <p class="lede lede-small">${total.toLocaleString()} sets from ${liveScenes().length} countries, streamed from Mixcloud.</p>
      <label class="search">
        <span class="sr">Search countries, cities, genres or DJs</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <input id="q" type="search" placeholder="Search a country, city, genre or DJ" autocomplete="off" value="${esc(state.query)}" />
      </label>
    </section>
    <div id="results"></div>`;
  renderResults();
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const q = state.query.trim().toLowerCase();

  if (!q) {
    const sounds = localSounds();
    const electronic = ELECTRONIC.filter((g) => genreIds(g).ids.length >= 8);
    state.visible = [];
    box.innerHTML = `
      ${
        electronic.length
          ? `<section>
              <h2>Electronic, worldwide</h2>
              <div class="chips wrap">
                ${electronic.map((g) => `<button class="chip" data-genre-all="${esc(g)}">${esc(g)}</button>`).join('')}
              </div>
            </section>`
          : ''
      }
      ${
        sounds.length
          ? `<section>
              <h2>Local sounds</h2>
              <div class="chips wrap">
                ${sounds.map((s) => `<button class="chip" data-country="${s.code}" data-genre="${esc(s.genre)}">${flag(s.code)} ${esc(s.genre)}</button>`).join('')}
              </div>
            </section>`
          : ''
      }
      <section>
        <h2>All scenes</h2>
        <ul class="scenes">${liveScenes()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(sceneRow)
          .join('')}</ul>
      </section>`;
    return;
  }

  const scenes = liveScenes().filter((s) =>
    [s.name, ...s.cities.map((x) => x.name), ...s.genres].some((x) => x.toLowerCase().includes(q)),
  );
  const ids = [];
  for (const [id, { set }] of index) {
    if (ids.length >= 40) break;
    if (`${set.n} ${set.u} ${set.t?.join(' ') ?? ''}`.toLowerCase().includes(q)) ids.push(id);
  }
  if (!scenes.length && !ids.length) {
    state.visible = [];
    box.innerHTML = `<p class="empty">Nothing matches “${esc(state.query)}”. Try a city like Lagos or a sound like amapiano.</p>`;
    return;
  }
  box.innerHTML = `
    ${scenes.length ? `<section><h2>Scenes</h2><ul class="scenes">${scenes.map(sceneRow).join('')}</ul></section>` : ''}
    ${ids.length ? `<section><h2>Sets</h2>${setList(ids, { showPlace: true })}</section>` : ''}`;
  if (!ids.length) state.visible = [];
}

function renderCountry() {
  const scene = sceneByCode.get(state.country);
  const sets = catalogue[scene.code] ?? [];
  const f = state.filter;
  const shown = sets.filter((s) => !f || (f.type === 'city' ? s.c === f.value && !s.g : s.g === f.value));
  const cities = scene.cities.filter((x) => sets.some((s) => s.c === x.name && !s.g));
  const genres = [...new Set([...scene.genres, ...ELECTRONIC])].filter((g) => sets.some((s) => s.g === g));
  const chip = (type, value) =>
    `<button class="chip" data-filter="${type}" data-value="${esc(value)}" aria-pressed="${f?.type === type && f.value === value}">${esc(value)}</button>`;

  view.innerHTML = `
    <section class="country-head">
      <button class="back" data-home>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>
        All scenes
      </button>
      <div class="country-title">
        <span class="country-flag" aria-hidden="true">${flag(scene.code)}</span>
        <div>
          <h1>${esc(scene.name)}</h1>
          <p class="lede">${sets.length} sets · ${scene.cities.length} ${scene.cities.length === 1 ? 'city' : 'cities'}</p>
        </div>
        <button class="btn btn-primary play-all" data-play-all aria-label="Play sets from ${esc(scene.name)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>
          Play
        </button>
      </div>
      <div class="chips" role="group" aria-label="Filter sets">
        <button class="chip" data-filter="all" aria-pressed="${!f}">All</button>
        ${cities.map((x) => chip('city', x.name)).join('')}
        ${genres.map((g) => chip('genre', g)).join('')}
      </div>
    </section>
    ${shown.length ? setList(shown.map((s) => idOf(scene.code, s))) : '<p class="empty">No sets under this filter yet.</p>'}`;
  if (!shown.length) state.visible = [];
}

function renderGenre() {
  const { ids, countries } = genreIds(state.genre);
  view.innerHTML = `
    <section class="country-head">
      <button class="back" data-home>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>
        All scenes
      </button>
      <div class="country-title">
        <div>
          <h1 class="cap">${esc(state.genre)}</h1>
          <p class="lede">${ids.length} sets from ${countries} countries</p>
        </div>
        <button class="btn btn-primary play-all" data-play-all aria-label="Play ${esc(state.genre)} sets">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>
          Play
        </button>
      </div>
    </section>
    ${setList(ids, { showPlace: true })}`;
}

const SHUFFLE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h4l8 16h4M4 20h4l2.2-4.4M20 4h-4l-2.2 4.4M18 2l3 2-3 2M18 18l3 2-3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const RADIO_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9a9 9 0 0 1 14 0M8 12a5 5 0 0 1 8 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="16" r="2" fill="currentColor"/></svg>';

function renderLiveHome() {
  state.visible = [];
  view.innerHTML = `
    <section class="hero">
      <h1>Live radio, right now.</h1>
      <p class="lede">Tap any country to hear what its music stations are playing this minute. Stations come from the open Radio Browser directory.</p>
      <button class="btn btn-live" data-live-shuffle>${SHUFFLE_ICON} Shuffle the world</button>
      <label class="search">
        <span class="sr">Search countries</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <input id="lq" type="search" placeholder="Search a country" autocomplete="off" value="${esc(state.liveQuery)}" />
      </label>
    </section>
    <div id="live-results"></div>`;
  renderLiveResults();
  if (!state.liveCounts && !state.liveError) loadLiveCounts();
}

function renderLiveResults() {
  const box = $('#live-results');
  if (!box) return;
  if (state.liveError) {
    box.innerHTML = '<p class="empty">The radio directory is not answering right now. <button class="link" data-live-retry>Try again</button></p>';
    return;
  }
  if (!state.liveCounts) {
    box.innerHTML = '<p class="empty">Finding stations…</p>';
    return;
  }
  const q = state.liveQuery.trim().toLowerCase();
  const rows = Object.entries(state.liveCounts)
    .filter(([code, n]) => n > 0 && iso.names[code] && countryName(code).toLowerCase().includes(q))
    .sort((a, b) => countryName(a[0]).localeCompare(countryName(b[0])));
  if (!rows.length) {
    box.innerHTML = `<p class="empty">No country matches “${esc(state.liveQuery)}”.</p>`;
    return;
  }
  box.innerHTML = `
    <section>
      <h2>${rows.length} countries on air</h2>
      <ul class="scenes">${rows
        .map(
          ([code, n]) => `
          <li>
            <button class="scene" data-live-country="${code}">
              <span class="scene-flag" aria-hidden="true">${flag(code)}</span>
              <span class="scene-text"><span class="scene-name">${esc(countryName(code))}</span></span>
              <span class="scene-count">${n.toLocaleString()}<span class="sr"> stations</span></span>
            </button>
          </li>`,
        )
        .join('')}</ul>
    </section>`;
}

async function loadLiveCounts() {
  state.liveError = false;
  try {
    state.liveCounts = await liveApi.stationCounts();
    globe?.setLiveCounts(state.liveCounts);
  } catch (err) {
    console.warn(err);
    state.liveError = true;
  }
  renderLiveResults();
}

function stationRow(st) {
  const id = `live|${st.id}`;
  const isCurrent = state.liveNow?.id === st.id;
  const meta = [...st.tags, st.place].filter(Boolean).map(esc).join(' · ') || 'Music';
  return `
    <li class="set station${isCurrent ? ' is-current' : ''}${isCurrent && state.liveState === 'playing' ? ' is-playing' : ''}" data-id="${esc(id)}">
      <button class="set-play" data-station="${esc(st.id)}" aria-label="Play ${esc(st.name)}, live">
        <span class="cover cover-live">${RADIO_ICON}<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <span class="set-text">
          <span class="set-title">${esc(st.name)}</span>
          <span class="set-meta cap">${meta}</span>
        </span>
      </button>
    </li>`;
}

function renderLiveCountry() {
  const code = state.liveCountry;
  const list = state.liveStations;
  state.visible = [];
  const body = state.liveError
    ? '<p class="empty">The radio directory is not answering right now. <button class="link" data-live-retry>Try again</button></p>'
    : !list
      ? '<p class="empty">Tuning in…</p>'
      : list.length
        ? `<ul class="sets">${list.map(stationRow).join('')}</ul>`
        : '<p class="empty">No working music stations are listed for this country.</p>';
  view.innerHTML = `
    <section class="country-head">
      <button class="back" data-live-home>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>
        All countries
      </button>
      <div class="country-title">
        <span class="country-flag" aria-hidden="true">${flag(code)}</span>
        <div>
          <h1>${esc(countryName(code))}</h1>
          <p class="lede"><span class="live-badge">Live</span> ${list ? `${list.length} music stations` : 'radio'}</p>
        </div>
        <button class="btn btn-live" data-live-shuffle-country ${list?.length ? '' : 'disabled'}>${SHUFFLE_ICON} Shuffle</button>
      </div>
    </section>
    ${body}`;
}

function renderSaved() {
  const ids = [...saved.keys()].reverse();
  view.innerHTML = `
    <section class="hero">
      <h1>Saved sets</h1>
      <p class="lede">Kept in this browser only. Nothing is uploaded.</p>
    </section>
    ${
      ids.length
        ? setList(ids, { showPlace: true })
        : '<p class="empty">Tap the heart on any set to keep it here for later.</p>'
    }`;
  if (!ids.length) state.visible = [];
}

function render() {
  for (const tab of ['explore', 'live', 'saved']) $(`#tab-${tab}`).setAttribute('aria-pressed', state.tab === tab);
  $('#surprise-label').textContent = state.tab === 'live' ? 'Shuffle the world' : 'Drop me somewhere';
  $('#surprise-btn').classList.toggle('btn-live', state.tab === 'live');
  $('#surprise-btn').classList.toggle('btn-primary', state.tab !== 'live');
  if (state.tab === 'saved') renderSaved();
  else if (state.tab === 'live') state.liveCountry ? renderLiveCountry() : renderLiveHome();
  else if (state.genre) renderGenre();
  else if (state.country) renderCountry();
  else renderHome();
}

/** Updates highlight and heart state in place, without rebuilding the list. */
function refreshRows() {
  const currentId = state.liveNow ? `live|${state.liveNow.id}` : state.current;
  const isPlaying = state.liveNow ? state.liveState === 'playing' : state.playing;
  for (const li of view.querySelectorAll('.set')) {
    const id = li.dataset.id;
    li.classList.toggle('is-current', id === currentId);
    li.classList.toggle('is-playing', id === currentId && isPlaying);
    const btn = li.querySelector('.save');
    if (!btn) continue;
    const on = saved.has(id);
    btn.setAttribute('aria-pressed', on);
    btn.setAttribute('aria-label', on ? 'Remove from saved' : 'Save this set');
  }
  const on = state.current && saved.has(state.current);
  $('#np-save').setAttribute('aria-pressed', Boolean(on));
  $('#np-save').setAttribute('aria-label', on ? 'Remove from saved' : 'Save this set');
}

// ---------- navigation ----------

function writeUrl(push = true) {
  let hash = state.country ? `#/${state.country.toLowerCase()}` : '#/';
  if (state.country && state.filter) hash += `/${slug(state.filter.value)}`;
  if (state.tab === 'live') hash = state.liveCountry ? `#/live/${state.liveCountry.toLowerCase()}` : '#/live';
  else if (state.genre) hash = `#/sound/${slug(state.genre)}`;
  if (state.current && state.tab !== 'live') hash += `?set=${encodeURIComponent(state.current)}`;
  if (hash === location.hash) return;
  history[push ? 'pushState' : 'replaceState'](null, '', hash);
}

function openCountry(code, { city, genre, push = true, scroll = true, fly = true } = {}) {
  if (!count(code)) return;
  state.tab = 'explore';
  state.genre = null;
  state.country = code;
  state.filter = genre ? { type: 'genre', value: genre } : city ? { type: 'city', value: city } : null;
  // A city with no sets of its own still flies the globe there, but shows everything.
  if (state.filter?.type === 'city' && !catalogue[code].some((s) => s.c === city && !s.g)) state.filter = null;
  render();
  globe?.setMode('sets');
  globe?.select(code, city, fly);
  writeUrl(push);
  if (scroll) view.scrollTo({ top: 0 });
  document.title = `${sceneByCode.get(code).name} DJ sets — Atlas`;
}

function goHome({ push = true } = {}) {
  state.tab = 'explore';
  state.genre = null;
  state.country = null;
  state.filter = null;
  render();
  globe?.setMode('sets');
  globe?.clear();
  writeUrl(push);
  view.scrollTo({ top: 0 });
  document.title = 'Atlas — DJ sets from every corner of the globe';
}

function openGenre(genre, { push = true } = {}) {
  state.tab = 'explore';
  state.genre = genre;
  state.country = null;
  state.filter = null;
  render();
  globe?.setMode('sets');
  globe?.clear();
  writeUrl(push);
  view.scrollTo({ top: 0 });
  document.title = `${genre[0].toUpperCase()}${genre.slice(1)} sets worldwide — Atlas`;
}

function liveHome({ push = true } = {}) {
  state.tab = 'live';
  state.liveCountry = null;
  state.liveStations = null;
  render();
  globe?.setMode('live');
  globe?.clear();
  writeUrl(push);
  view.scrollTo({ top: 0 });
  document.title = 'Live radio from every country — Atlas';
}

/** Opens a country in Live mode and resolves with its stations (empty if they could not be loaded). */
async function openLive(code, { push = true } = {}) {
  state.tab = 'live';
  state.liveCountry = code;
  state.liveStations = null;
  state.liveError = false;
  render();
  globe?.setMode('live');
  globe?.select(code);
  writeUrl(push);
  view.scrollTo({ top: 0 });
  document.title = `Live radio from ${countryName(code)} — Atlas`;
  if (!state.liveCounts) loadLiveCounts();
  let list = [];
  try {
    list = await liveApi.stations(code);
  } catch (err) {
    console.warn(err);
    if (state.liveCountry === code && state.tab === 'live') {
      state.liveError = true;
      render();
    }
    return [];
  }
  if (state.liveCountry !== code || state.tab !== 'live') return list;
  state.liveStations = list;
  render();
  globe?.setStations(list);
  if (state.liveNow) globe?.setPlaying(`live|${state.liveNow.id}`);
  return list;
}

function applyRoute() {
  const liveRoute = location.hash.match(/^#\/live(?:\/([a-z]{2}))?/i);
  if (liveRoute) {
    const liveCode = liveRoute[1]?.toUpperCase();
    if (liveCode && iso.names[liveCode]) openLive(liveCode, { push: false });
    else liveHome({ push: false });
    return;
  }
  const m = location.hash.match(/^#\/([a-z]{2})?(?:\/([a-z0-9-]+))?(?:\?set=(.+))?$/i);
  const code = m?.[1]?.toUpperCase();
  const setParam = location.hash.match(/\?set=(.+)$/)?.[1];
  const setId = setParam ? decodeURIComponent(setParam) : null;
  const sound = location.hash.match(/^#\/sound\/([a-z0-9-]+)/i)?.[1];
  const worldGenre = sound && ELECTRONIC.find((g) => slug(g) === sound);
  if (worldGenre) {
    openGenre(worldGenre, { push: false });
  } else if (code && count(code)) {
    const scene = sceneByCode.get(code);
    const city = scene.cities.find((x) => slug(x.name) === m[2])?.name;
    const genre = [...scene.genres, ...ELECTRONIC].find((g) => slug(g) === m[2]);
    openCountry(code, { city, genre, push: false });
  } else {
    goHome({ push: false });
  }
  // A shared link cues the set up; the browser needs a tap before sound can start.
  if (setId && entry(setId) && setId !== state.current) play(setId, { autoplay: false, queue: state.visible });
}

// ---------- playback ----------

const player = createPlayer($('#player-slot'), {
  onEnded: () => step(1),
  onError: () => {
    if (++failures > 3) return toast('Mixcloud is not responding right now. Try again in a moment.');
    toast('That set would not play, skipping to the next one.');
    step(1);
  },
  onPlayState: (on) => {
    if (on) failures = 0;
    state.playing = on;
    refreshRows();
  },
});

const radio = liveApi.createRadio({
  onState: (liveState) => {
    if (!state.liveNow) return;
    if (liveState === 'playing') liveFailures = 0;
    state.liveState = liveState;
    const btn = $('#live-toggle');
    if (btn) {
      btn.dataset.state = liveState;
      btn.setAttribute('aria-label', liveState === 'paused' ? 'Play' : 'Pause');
    }
    refreshRows();
  },
  onError: () => {
    if (!state.liveNow) return;
    if (++liveFailures > 4) {
      liveFailures = 0;
      radio.stop();
      return toast('Several stations in a row would not start. Try another country.');
    }
    toast(`${state.liveNow.name} is not answering, trying the next station.`);
    step(1);
  },
});

function playStation(st, queue) {
  if (!st) return;
  state.liveNow = st;
  state.liveState = 'loading';
  state.liveQueue = queue?.length ? queue : [st];
  state.current = null;
  state.playing = false;

  dock.hidden = false;
  dock.dataset.kind = 'live';
  document.body.classList.add('has-dock');
  $('#np-where').innerHTML = `
    <span class="np-flag" aria-hidden="true">${flag(st.code)}</span>
    <span class="np-text"><span class="np-label">Live from</span><span class="np-place">${esc(st.place ? `${st.place}, ${countryName(st.code)}` : countryName(st.code))}</span></span>`;
  $('#np-where').dataset.country = st.code;
  $('#np-where').dataset.city = '';

  player.clear();
  $('#player-slot').innerHTML = `
    <div class="live-bar">
      <button id="live-toggle" class="live-toggle" data-state="loading" aria-label="Pause">
        <svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>
        <svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>
        <span class="spinner" aria-hidden="true"></span>
      </button>
      <div class="live-text">
        <span class="live-name">${esc(st.name)}</span>
        <span class="live-sub cap">${esc(st.tags.join(' · ') || 'Music radio')}</span>
      </div>
      <span class="live-badge">Live</span>
    </div>`;

  radio.play(st.url);
  liveApi.countClick(st.id);
  globe?.setPlaying(`live|${st.id}`);
  refreshRows();

  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: st.name, artist: `Live from ${countryName(st.code)}`, album: 'Atlas' });
  }
}

function play(id, { autoplay = true, queue } = {}) {
  const item = entry(id);
  if (!item) return;
  radio.stop();
  state.liveNow = null;
  dock.dataset.kind = 'set';
  const scene = sceneByCode.get(item.code);
  state.current = id;
  state.playing = false;
  if (queue?.length) state.queue = [...queue];
  if (!state.queue.includes(id)) state.queue = [id];

  dock.hidden = false;
  document.body.classList.add('has-dock');
  $('#np-where').innerHTML = `
    <span class="np-flag" aria-hidden="true">${flag(item.code)}</span>
    <span class="np-text"><span class="np-label">Playing from</span><span class="np-place">${esc(item.set.c ? `${item.set.c}, ${scene.name}` : scene.name)}</span></span>`;
  $('#np-where').dataset.country = item.code;
  $('#np-where').dataset.city = item.set.c ?? '';

  player.load(item.set.k, item.set.n, autoplay);
  globe?.setPlaying(id, item.code);
  refreshRows();
  writeUrl(false);

  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.set.n,
      artist: item.set.u,
      album: `Atlas · ${scene.name}`,
      artwork: item.set.p ? [{ src: cover(item.set, 300), sizes: '300x300' }] : [],
    });
  }
}

function step(dir) {
  if (state.liveNow) {
    const lq = state.liveQueue;
    const at = lq.findIndex((st) => st.id === state.liveNow.id);
    if (lq.length > 1) playStation(lq[(at + dir + lq.length) % lq.length], lq);
    return;
  }
  const q = state.queue;
  if (!q.length) return;
  const i = q.indexOf(state.current);
  play(q[(i + dir + q.length) % q.length]);
}

function toggleSave(id) {
  const item = entry(id);
  if (!item) return;
  if (saved.has(id)) {
    saved.delete(id);
    toast('Removed from saved');
  } else {
    saved.set(id, item);
    toast('Saved');
  }
  persistSaved();
  if (state.tab === 'saved') render();
  refreshRows();
}

async function shuffleWorld() {
  try {
    state.liveCounts ??= await liveApi.stationCounts();
    globe?.setLiveCounts(state.liveCounts);
  } catch {
    return toast('The radio directory is not answering right now.');
  }
  const codes = Object.keys(state.liveCounts).filter((code) => state.liveCounts[code] >= 8 && iso.names[code]);
  for (let tries = 0; tries < 3; tries++) {
    const list = await openLive(pick(codes));
    if (list.length) return playStation(pick(list.slice(0, 40)), list);
  }
  toast('Could not find a station just now. Try again.');
}

function surprise() {
  if (state.tab === 'live') return shuffleWorld();
  const scene = pick(liveScenes());
  const set = pick(catalogue[scene.code]);
  openCountry(scene.code, { city: set.g ? undefined : set.c });
  play(idOf(scene.code, set), { queue: state.visible });
  const row = view.querySelector('.set.is-current');
  row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ---------- events ----------

view.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.play) return play(t.dataset.play, { queue: state.visible });
  if (t.dataset.station) return playStation(state.liveStations?.find((st) => st.id === t.dataset.station), state.liveStations);
  if (t.dataset.genreAll) return openGenre(t.dataset.genreAll);
  if (t.dataset.liveCountry) return openLive(t.dataset.liveCountry);
  if ('liveHome' in t.dataset) return liveHome();
  if ('liveShuffle' in t.dataset) return shuffleWorld();
  if ('liveShuffleCountry' in t.dataset) return playStation(pick(state.liveStations ?? []), state.liveStations);
  if ('liveRetry' in t.dataset) return state.liveCountry ? openLive(state.liveCountry, { push: false }) : (loadLiveCounts(), renderLiveResults());
  if (t.dataset.save) return toggleSave(t.dataset.save);
  if (t.dataset.country) return openCountry(t.dataset.country, { genre: t.dataset.genre });
  if ('home' in t.dataset) return goHome();
  if ('playAll' in t.dataset) return state.visible.length && play(state.visible[0], { queue: state.visible });
  if (t.dataset.filter) {
    const type = t.dataset.filter;
    if (type === 'all') openCountry(state.country, { scroll: false });
    else openCountry(state.country, { [type]: t.dataset.value, scroll: false });
  }
});

view.addEventListener('input', (e) => {
  if (e.target.id === 'lq') {
    state.liveQuery = e.target.value;
    renderLiveResults();
  }
  if (e.target.id !== 'q') return;
  state.query = e.target.value;
  renderResults();
});

$('#home-btn').addEventListener('click', () => goHome());
$('#tab-explore').addEventListener('click', () => {
  if (state.genre) openGenre(state.genre);
  else if (state.country) openCountry(state.country, { city: state.filter?.type === 'city' ? state.filter.value : undefined, genre: state.filter?.type === 'genre' ? state.filter.value : undefined });
  else goHome();
  if (state.current) globe?.setPlaying(state.current, entry(state.current)?.code);
});
$('#tab-live').addEventListener('click', () => (state.liveCountry ? openLive(state.liveCountry) : liveHome()));
$('#player-slot').addEventListener('click', (e) => {
  if (e.target.closest('#live-toggle')) radio.toggle();
});
$('#tab-saved').addEventListener('click', () => {
  state.tab = 'saved';
  render();
  view.scrollTo({ top: 0 });
});
$('#surprise-btn').addEventListener('click', surprise);
$('#about-btn').addEventListener('click', () => $('#about').showModal());
$('#prev-btn').addEventListener('click', () => step(-1));
$('#next-btn').addEventListener('click', () => step(1));
$('#np-save').addEventListener('click', () => state.current && toggleSave(state.current));
$('#np-where').addEventListener('click', (e) => {
  const { country, city } = e.currentTarget.dataset;
  if (state.liveNow) openLive(country);
  else openCountry(country, { city: city || undefined });
});
$('#share-btn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Link copied');
  } catch {
    toast('Copy the address from your browser bar to share');
  }
});

window.addEventListener('popstate', applyRoute);
window.addEventListener('keydown', (e) => {
  const typing = /^(input|textarea)$/i.test(e.target.tagName);
  if (e.key === 'Escape' && state.tab === 'explore' && (state.country || state.genre)) goHome();
  if (e.key === 'Escape' && state.tab === 'live' && state.liveCountry) liveHome();
  if (e.key === '/' && !typing && $('#q')) {
    e.preventDefault();
    $('#q').focus();
  }
});

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
  navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
}

// ---------- start ----------

async function start() {
  view.innerHTML = '<p class="empty">Loading the atlas…</p>';
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}catalogue.json`);
    if (!res.ok) throw new Error(res.status);
    catalogue = (await res.json()).countries ?? {};
  } catch (err) {
    console.error(err);
    view.innerHTML =
      '<p class="empty">The set catalogue could not be loaded. Check your connection and reload the page.</p>';
    return;
  }
  for (const [code, sets] of Object.entries(catalogue)) {
    if (!sceneByCode.has(code)) continue;
    for (const set of sets) index.set(idOf(code, set), { set, code });
  }

  const counts = Object.fromEntries(SCENES.map((s) => [s.code, count(s.code)]));
  persistSaved();
  applyRoute(); // the list is usable straight away; the 3D globe arrives a moment later

  try {
    const { createGlobe } = await import('./globe.js');
    globe = createGlobe($('#globe'), {
      counts,
      catalogue,
      onPick: (code, city) => (state.tab === 'live' ? openLive(code) : openCountry(code, { city })),
      onPickStation: (id) => playStation(state.liveStations?.find((st) => `live|${st.id}` === id), state.liveStations),
      onPickSet: (id) => {
        const item = entry(id);
        if (!item) return;
        if (state.country !== item.code || state.tab !== 'explore' || state.filter) openCountry(item.code, { fly: false });
        play(id, { queue: state.visible });
        view.querySelector('.set.is-current')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      },
    });
  } catch (err) {
    console.warn('Globe failed to load', err);
  }
  if (!globe) {
    $('#globe-fallback').hidden = false;
    return;
  }
  if (state.liveCounts) globe.setLiveCounts(state.liveCounts);
  if (state.tab === 'live') {
    globe.setMode('live');
    if (state.liveCountry) globe.select(state.liveCountry);
    if (state.liveStations) globe.setStations(state.liveStations);
  } else if (state.country) {
    globe.select(state.country, state.filter?.type === 'city' ? state.filter.value : undefined);
  }
  const now = state.current && entry(state.current);
  if (now) globe.setPlaying(state.current, now.code);
}

start();

// Fetch the Live tab's country list quietly once the page has settled, so the tab opens without a wait.
setTimeout(() => liveApi.stationCounts().catch(() => {}), 2500);
