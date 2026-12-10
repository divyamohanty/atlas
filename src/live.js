// Live radio, from the open Radio Browser directory (radio-browser.info).
// Stations are fetched per country when asked for and played with a plain audio element.

import { STATION_QUERY, toStations } from './stations.js';

const HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];

// The directory's mirrors vary a lot in speed from one minute to the next,
// so every request goes to all of them and the first full answer wins.
async function api(path) {
  const controllers = HOSTS.map(() => new AbortController());
  const attempts = HOSTS.map(async (host, i) => {
    const signal = AbortSignal.any([controllers[i].signal, AbortSignal.timeout(20000)]);
    const res = await fetch(`https://${host}/json/${path}`, { signal });
    if (!res.ok) throw new Error(`${host} answered ${res.status}`);
    const data = await res.json();
    controllers.forEach((c, j) => j !== i && c.abort());
    return data;
  });
  try {
    return await Promise.any(attempts);
  } catch (err) {
    throw err.errors?.[0] ?? err;
  }
}

// Answers are kept on the device for a while so a return visit does not wait on the directory.
const STORE = 'atlas.live.v1.';
function remembered(key, maxAgeMs) {
  try {
    const hit = JSON.parse(localStorage.getItem(STORE + key));
    if (hit && Date.now() - hit.at < maxAgeMs) return hit.data;
  } catch {}
  return null;
}
function remember(key, data) {
  try {
    localStorage.setItem(STORE + key, JSON.stringify({ at: Date.now(), data }));
  } catch {}
}
const HOUR = 3600e3;

// Atlas ships its own copy of the station lists (public/live, built by scripts/build-live.mjs),
// so the Live tab does not wait on the directory. The directory is only asked when a copy is missing.
async function shipped(name) {
  const res = await fetch(`${import.meta.env.BASE_URL}live/${name}.json`);
  if (!res.ok) throw new Error(`no shipped copy of ${name}`);
  return res.json(); // throws if the host answered with a page instead of JSON
}

let countsPromise;
/** Country code -> number of music stations. */
export function stationCounts() {
  countsPromise ??= shipped('index')
    .then((index) => index.counts)
    .catch(() => {
      const saved = remembered('counts', 24 * HOUR);
      if (saved) return saved;
      return api('countries').then((rows) => {
        const counts = Object.fromEntries(rows.map((r) => [r.iso_3166_1.toUpperCase(), r.stationcount]));
        remember('counts', counts);
        return counts;
      });
    })
    .catch((err) => {
      countsPromise = undefined;
      throw err;
    });
  return countsPromise;
}

const cache = new Map();
/** Up to 90 working music stations for a country, most listened first. */
export function stations(code) {
  if (!cache.has(code)) {
    cache.set(
      code,
      shipped(code.toLowerCase())
        .catch(() => {
          const saved = remembered(`stations.${code}`, 6 * HOUR);
          if (saved) return saved;
          return api(STATION_QUERY(code)).then((rows) => {
            const out = toStations(rows, code);
            if (out.length) remember(`stations.${code}`, out);
            return out;
          });
        })
        .catch((err) => {
          cache.delete(code);
          throw err;
        }),
    );
  }
  return cache.get(code);
}

/** Tells the directory a station was played, which is how it ranks stations. */
export function countClick(id) {
  api(`url/${id}`).catch(() => {});
}

export function createRadio({ onState, onError }) {
  const audio = new Audio();
  audio.preload = 'none';
  let stallTimer;

  const clearStall = () => clearTimeout(stallTimer);
  audio.addEventListener('playing', () => {
    clearStall();
    onState('playing');
  });
  audio.addEventListener('pause', () => onState('paused'));
  audio.addEventListener('waiting', () => onState('loading'));
  audio.addEventListener('error', () => {
    clearStall();
    if (audio.getAttribute('src')) onError();
  });

  return {
    play(url) {
      clearStall();
      audio.src = url;
      onState('loading');
      audio.play().catch((err) => {
        // NotAllowedError means the browser wants a tap first; anything else is a dead stream.
        if (err.name === 'NotAllowedError') onState('paused');
      });
      // Some dead streams never raise an error, they just hang.
      stallTimer = setTimeout(() => audio.readyState < 3 && audio.paused === false && onError(), 12000);
    },
    toggle() {
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    },
    stop() {
      clearStall();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
  };
}
