# Deck Atlas

Spin a 3D globe, pick a country, and hear its DJ sets, electronic music and live radio.

Sets are found through Mixcloud's public search and always play through Mixcloud's own embedded player, so nothing is re-hosted.

## Run it

```bash
npm install
npm run dev        # open the address it prints
npm run build      # production build in dist/
```

## How the catalogue works

- `src/scenes.js` is a hand-written map of countries, their cities and their local genres.
- `ELECTRONIC` in the same file lists the electronic genres (house, techno, trance and so on) searched in every country.
- `npm run catalogue` searches Mixcloud for each city and genre and writes `public/catalogue.json` (takes over an hour for all countries; no API key needed).
- `npm run catalogue -- IN ZA` rebuilds only the listed countries.

Search results are matched by words in the title, uploader and tags, so a few sets will sit under the wrong country. Fix those by tightening the genres or cities in `src/scenes.js` and rebuilding.

## Features

- Satellite globe with one clickable dot per set, country labels and city pins, and a pulse on the set that is playing
- Filter a country by city or genre, or open one electronic genre across every country
- Live mode: music radio stations from any country, with shuffle, from the open Radio Browser directory (fetched as you browse, nothing to build)
- Search across countries, cities, genres and DJs (press `/`)
- "Drop me somewhere" plays a random set from a random country
- Saved sets, stored only in the browser
- Shareable links to a country or a specific set
- Works with a keyboard and on phones; falls back to the list if 3D is unavailable

## Credits

- Sets and playback: Mixcloud
- Live radio stations: Radio Browser (radio-browser.info), a community-run open directory
- Globe imagery: Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0. The credit line on the globe must stay.
