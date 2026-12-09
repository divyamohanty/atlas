// Live radio, from the open Radio Browser directory (radio-browser.info).
// Stations are fetched per country when asked for and played with a plain audio element.

const HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];
let preferred = Math.floor(Math.random() * HOSTS.length);

async function api(path) {
  let lastError;
  for (let i = 0; i < HOSTS.length; i++) {
    const host = HOSTS[(preferred + i) % HOSTS.length];
    try {
      const res = await fetch(`https://${host}/json/${path}`, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`${host} answered ${res.status}`);
      preferred = (preferred + i) % HOSTS.length;
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

let countsPromise;
/** Country code -> number of stations listed. */
export function stationCounts() {
  countsPromise ??= api('countries')
    .then((rows) => Object.fromEntries(rows.map((r) => [r.iso_3166_1.toUpperCase(), r.stationcount])))
    .catch((err) => {
      countsPromise = undefined;
      throw err;
    });
  return countsPromise;
}

// The Live mode is for music, so stations that describe themselves as talk are left out.
const NOT_MUSIC = /\b(news|talk|sports?|noticias|nachrichten|info|politic\w*|relig\w*|christ\w*|gospel|islam\w*|quran|bible|catholic|sermon|podcast)\b/i;

const cache = new Map();
/** Up to 90 working music stations for a country, most listened first. */
export function stations(code) {
  if (!cache.has(code)) {
    const query = `stations/search?countrycode=${code}&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=220`;
    cache.set(
      code,
      api(query)
        .then((rows) => {
          const seen = new Set();
          const out = [];
          for (const r of rows) {
            const name = r.name?.trim();
            const url = r.url_resolved || r.url;
            if (!name || !url?.startsWith('https://')) continue;
            if (r.hls) continue; // needs an extra player library in most browsers
            if (NOT_MUSIC.test(`${name} ${r.tags}`)) continue;
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
              id: r.stationuuid,
              code,
              name,
              url,
              tags: (r.tags ?? '').split(',').map((t) => t.trim()).filter((t) => t && t.length < 22).slice(0, 3),
              place: r.state?.trim() || '',
              lat: r.geo_lat,
              lng: r.geo_long,
              bitrate: r.bitrate || 0,
            });
            if (out.length >= 90) break;
          }
          return out;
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
