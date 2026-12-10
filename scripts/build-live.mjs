// Builds public/live: one short station list per country plus an index of counts,
// from the open Radio Browser directory. Run with `npm run live` (add country codes to redo only those).
// The directory is slow and uneven, so every request races its mirrors and is retried.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { STATION_QUERY, toStations } from '../src/stations.js';

const HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];
const OUT = new URL('../public/live/', import.meta.url);
const iso = JSON.parse(await readFile(new URL('../src/iso.json', import.meta.url)));
const only = process.argv.slice(2).map((c) => c.toUpperCase());

async function api(path, tries = 6) {
  for (let n = 1; ; n++) {
    const controllers = HOSTS.map(() => new AbortController());
    try {
      return await Promise.any(
        HOSTS.map(async (host, i) => {
          const signal = AbortSignal.any([controllers[i].signal, AbortSignal.timeout(90000)]);
          const res = await fetch(`https://${host}/json/${path}`, { signal, headers: { 'User-Agent': 'atlas-station-list/1.0' } });
          if (!res.ok) throw new Error(`${host} answered ${res.status}`);
          const data = await res.json();
          controllers.forEach((c, j) => j !== i && c.abort());
          return data;
        }),
      );
    } catch (err) {
      if (n >= tries) throw err.errors?.[0] ?? err;
      await new Promise((r) => setTimeout(r, 2000 * n));
    }
  }
}

await mkdir(OUT, { recursive: true });
const listed = (await api('countries'))
  .map((r) => r.iso_3166_1.toUpperCase())
  .filter((code) => iso.names[code] && (!only.length || only.includes(code)));

const failed = [];
let next = 0;
async function worker() {
  while (next < listed.length) {
    const code = listed[next++];
    const file = new URL(`${code.toLowerCase()}.json`, OUT);
    if (!only.length && existsSync(file)) continue; // lets an interrupted run pick up where it stopped
    try {
      const list = toStations(await api(STATION_QUERY(code)), code);
      await writeFile(file, JSON.stringify(list));
      console.log(code, list.length);
    } catch (err) {
      failed.push(code);
      console.warn(code, 'failed:', err.message);
    }
  }
}
await Promise.all([worker(), worker(), worker()]);

const counts = {};
for (const code of Object.keys(iso.names)) {
  const file = new URL(`${code.toLowerCase()}.json`, OUT);
  if (!existsSync(file)) continue;
  const n = JSON.parse(await readFile(file)).length;
  if (n) counts[code] = n;
}
await writeFile(new URL('index.json', OUT), JSON.stringify({ builtAt: new Date().toISOString().slice(0, 10), counts }));
console.log(`${Object.keys(counts).length} countries with stations.`, failed.length ? `Failed: ${failed.join(' ')}` : 'No failures.');
