// Turns the directory's raw rows into the short station list the app uses.
// Shared by the site and by scripts/build-live.mjs.

// The Live mode is for music, so stations that describe themselves as talk are left out.
const NOT_MUSIC = /\b(news|talk|sports?|noticias|nachrichten|info|politic\w*|relig\w*|christ\w*|gospel|islam\w*|quran|bible|catholic|sermon|podcast)\b/i;

export const STATION_QUERY = (code) =>
  `stations/search?countrycode=${code}&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=150`;

/** Up to 90 working music stations, most listened first. */
export function toStations(rows, code) {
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
}
