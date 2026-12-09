// Writes src/iso.json: map-shape ids -> two-letter country codes, plus English country names.
// Only needs re-running if the map data changes:  node scripts/build-iso.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const countries = require('i18n-iso-countries');
const world = JSON.parse(readFileSync(new URL('../node_modules/world-atlas/countries-110m.json', import.meta.url)));

const n3 = {};
for (const g of world.objects.countries.geometries) {
  const code = g.id && countries.numericToAlpha2(String(g.id));
  if (code) n3[g.id] = code;
}
const names = countries.getNames('en', { select: 'official' });
// Friendlier short forms where the official name is a mouthful.
Object.assign(names, { US: 'United States', GB: 'United Kingdom', RU: 'Russia', KR: 'South Korea', KP: 'North Korea', IR: 'Iran', SY: 'Syria', VN: 'Vietnam', LA: 'Laos', BO: 'Bolivia', VE: 'Venezuela', TZ: 'Tanzania', MD: 'Moldova', CZ: 'Czechia', TR: 'Turkey', TW: 'Taiwan', BN: 'Brunei', CD: 'DR Congo', CG: 'Congo', PS: 'Palestine', FM: 'Micronesia', NL: 'Netherlands' });
writeFileSync(new URL('../src/iso.json', import.meta.url), JSON.stringify({ n3, names }));
console.log(Object.keys(n3).length, 'map shapes,', Object.keys(names).length, 'names', names.IN, names.DE, names.AE, names.BR);
