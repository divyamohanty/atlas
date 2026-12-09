# Deck Atlas

Spin a 3D globe, pick a country, and hear DJ sets from its cities and local scenes.

Sets are found through Mixcloud's public search and always play through Mixcloud's own embedded player, so nothing is re-hosted.

## Run it

```bash
npm install
npm run dev        # open the address it prints
npm run build      # production build in dist/
```

## How the catalogue works

- `src/scenes.js` is a hand-written map of countries, their cities and their local genres.
- `npm run catalogue` searches Mixcloud for each city and genre and writes `public/catalogue.json` (takes about ten minutes; no API key needed).
- `npm run catalogue -- IN ZA` rebuilds only the listed countries.

Search results are matched by words in the title, uploader and tags, so a few sets will sit under the wrong country. Fix those by tightening the genres or cities in `src/scenes.js` and rebuilding.

## Features

- Clickable countries and city pins on the globe, with a pulse on the city that is playing
- Filter a country by city or local genre
- Search across countries, cities, genres and DJs (press `/`)
- "Drop me somewhere" plays a random set from a random country
- Saved sets, stored only in the browser
- Shareable links to a country or a specific set
- Works with a keyboard and on phones; falls back to the list if 3D is unavailable
