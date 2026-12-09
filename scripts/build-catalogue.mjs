// Builds public/catalogue.json by asking Mixcloud's public search for DJ sets
// from each city and local genre listed in src/scenes.js.
//
//   npm run catalogue            rebuild everything
//   npm run catalogue -- IN ZA   rebuild only these countries (others are kept)
//
// No API key is needed. Requests are spaced out to stay polite.

import { readFile, writeFile } from 'node:fs/promises';
import { SCENES, ELECTRONIC } from '../src/scenes.js';

const OUT = new URL('../public/catalogue.json', import.meta.url);
const MIN_SECONDS = 20 * 60; // shorter uploads are usually single tracks or jingles
const PER_QUERY = 14;
const PER_GENRE = 10;
const PER_COUNTRY = 200;
const DELAY_MS = 350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function search(q, tries = 3) {
  const url = `https://api.mixcloud.com/search/?type=cloudcast&limit=30&q=${encodeURIComponent(q)}`;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status >= 500) {
        await sleep(4000 * (i + 1));
        continue;
      }
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    } catch {
      await sleep(2000 * (i + 1));
    }
  }
  console.warn(`  ! gave up on "${q}"`);
  return [];
}

// Words that mark an upload as something other than a DJ set.
const NOT_A_SET = /\b(podcast episode|interview|sermon|audiobook|talk show|news)\b/i;

function mentions(item, words) {
  const hay = `${item.name} ${item.user?.name ?? ''} ${(item.tags ?? []).map((t) => t.name).join(' ')}`.toLowerCase();
  return [words].flat().some((w) => hay.includes(w.toLowerCase()));
}

function shape(item, city, genre) {
  // Keep only the part of the cover URL after the size, so the app can ask for any size.
  const pic = item.pictures?.large?.split('/unsafe/300x300/')[1] ?? '';
  return {
    k: item.key,
    n: item.name.trim(),
    u: item.user?.name?.trim() ?? '',
    l: item.audio_length,
    p: pic,
    t: (item.tags ?? []).map((t) => t.name.replace(/^#/, '').trim()).filter((t) => t && t.length < 24).slice(0, 2),
    y: Number(item.created_time?.slice(0, 4)) || undefined,
    c: city ?? undefined,
    g: genre ?? undefined,
  };
}

async function buildCountry(scene) {
  const seen = new Map();
  const add = (items, city, genre, mustMention, limit = PER_QUERY) => {
    let kept = 0;
    for (const item of items) {
      if (kept >= limit) break;
      if (!item.key || seen.has(item.key)) continue;
      if (item.is_exclusive) continue; // subscriber-only, will not play in the embed
      if ((item.audio_length ?? 0) < MIN_SECONDS) continue;
      if (NOT_A_SET.test(item.name)) continue;
      if (mustMention && !mentions(item, mustMention)) continue;
      seen.set(item.key, shape(item, city, genre));
      kept++;
    }
    return kept;
  };

  for (const city of scene.cities) {
    let got = add(await search(`${city.name} dj set`), city.name, null, city.name);
    await sleep(DELAY_MS);
    if (got < 6) {
      got += add(await search(`live from ${city.name}`), city.name, null, city.name);
      await sleep(DELAY_MS);
    }
    process.stdout.write(`  ${city.name}: ${got}\n`);
  }

  const anchor = scene.cities[0].name;
  for (const genre of scene.genres) {
    // Genre searches are tied to the country or its main city so results stay local.
    let got = add(await search(`${genre} ${anchor}`), anchor, genre, null);
    await sleep(DELAY_MS);
    if (got < 4) {
      got += add(await search(`${genre} ${scene.name}`), null, genre, null);
      await sleep(DELAY_MS);
    }
    process.stdout.write(`  ${genre}: ${got}\n`);
  }

  // The electronic genres are searched in every country. A result only counts if it names
  // the country or one of its cities, otherwise "techno" would return the same sets everywhere.
  const places = [scene.name, ...scene.cities.map((x) => x.name)];
  for (const genre of ELECTRONIC) {
    if (scene.genres.includes(genre)) continue;
    let got = add(await search(`${genre} ${anchor}`), anchor, genre, places, PER_GENRE);
    await sleep(DELAY_MS);
    if (got < 3) {
      got += add(await search(`${genre} ${scene.name}`), null, genre, places, PER_GENRE - got);
      await sleep(DELAY_MS);
    }
    process.stdout.write(`  ${genre}: ${got}\n`);
  }

  // Interleave cities and genres so one big city does not crowd out the rest.
  const groups = new Map();
  for (const s of seen.values()) {
    const key = s.g ? `g:${s.g}` : `c:${s.c}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const lists = [...groups.values()];
  const out = [];
  for (let i = 0; out.length < PER_COUNTRY && lists.some((l) => l[i]); i++) {
    for (const l of lists) if (l[i] && out.length < PER_COUNTRY) out.push(l[i]);
  }
  return out;
}

const only = process.argv.slice(2).map((s) => s.toUpperCase());
let catalogue = { builtAt: '', countries: {} };
if (only.length) {
  try {
    catalogue = JSON.parse(await readFile(OUT, 'utf8'));
  } catch {}
}

for (const scene of SCENES) {
  if (only.length && !only.includes(scene.code)) continue;
  console.log(`${scene.name}`);
  catalogue.countries[scene.code] = await buildCountry(scene);
  console.log(`  = ${catalogue.countries[scene.code].length} sets`);
}

catalogue.builtAt = new Date().toISOString().slice(0, 10);
await writeFile(OUT, JSON.stringify(catalogue));
const total = Object.values(catalogue.countries).reduce((n, l) => n + l.length, 0);
console.log(`\nWrote ${total} sets across ${Object.keys(catalogue.countries).length} countries.`);
