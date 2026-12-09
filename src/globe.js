import Globe from 'globe.gl';
import { feature } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
import { SCENES, flag } from './scenes.js';

const ACCENT = '#ff6a3d';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLY_MS = reducedMotion ? 0 : 1100;

const byN3 = new Map(SCENES.map((s) => [s.n3, s]));

/**
 * Creates the globe inside `el`.
 * `counts` maps country code -> number of sets; `onPick(code, cityName?)` fires on click.
 * Returns null when WebGL is unavailable so the caller can fall back to the list.
 */
export function createGlobe(el, { counts, onPick }) {
  let globe;
  try {
    globe = new Globe(el, { animateIn: !reducedMotion, rendererConfig: { antialias: true, alpha: true } });
  } catch (err) {
    console.warn('Globe failed to start', err);
    return null;
  }

  const state = { selected: null, hovered: null, playing: null };
  const countries = feature(world, world.objects.countries).features.filter((f) => f.properties.name !== 'Antarctica');
  const sceneOf = (f) => byN3.get(String(f.id));
  const hasSets = (scene) => scene && (counts[scene.code] ?? 0) > 0;

  const capColor = (f) => {
    const scene = sceneOf(f);
    if (!hasSets(scene)) return 'rgba(38, 42, 56, 0.92)';
    if (scene.code === state.selected) return ACCENT;
    if (scene.code === state.hovered) return 'rgba(255, 138, 92, 0.95)';
    if (scene.code === state.playing) return 'rgba(214, 96, 58, 0.95)';
    return 'rgba(122, 66, 52, 0.95)';
  };
  const altitude = (f) => {
    const scene = sceneOf(f);
    if (!hasSets(scene)) return 0.005;
    if (scene.code === state.selected) return 0.03;
    if (scene.code === state.hovered) return 0.014;
    return 0.008;
  };

  const cities = SCENES.filter(hasSets).flatMap((s) => s.cities.map((city) => ({ ...city, code: s.code, country: s.name })));

  globe
    .backgroundColor('rgba(0,0,0,0)')
    .showAtmosphere(true)
    .atmosphereColor('#ff8a5c')
    .atmosphereAltitude(0.16)
    .polygonsData(countries)
    .polygonCapColor(capColor)
    .polygonSideColor(() => 'rgba(10, 11, 15, 0.6)')
    .polygonStrokeColor(() => 'rgba(10, 11, 15, 0.9)')
    .polygonAltitude(altitude)
    .polygonsTransitionDuration(reducedMotion ? 0 : 220)
    .polygonLabel((f) => {
      const scene = sceneOf(f);
      if (!hasSets(scene)) return `<div class="tip tip-muted">${f.properties.name}<small>No sets yet</small></div>`;
      return `<div class="tip">${flag(scene.code)} ${scene.name}<small>${counts[scene.code]} sets</small></div>`;
    })
    .onPolygonHover((f) => {
      const scene = f && sceneOf(f);
      state.hovered = hasSets(scene) ? scene.code : null;
      el.style.cursor = state.hovered ? 'pointer' : 'grab';
      refresh();
    })
    .onPolygonClick((f) => {
      const scene = sceneOf(f);
      if (hasSets(scene)) onPick(scene.code);
    })
    .pointsData(cities)
    .pointLat('lat')
    .pointLng('lng')
    .pointAltitude(0.02)
    .pointRadius(0.28)
    .pointResolution(10)
    .pointColor(() => '#ffe3d1')
    .pointsMerge(false)
    .pointLabel((d) => `<div class="tip">${d.name}<small>${d.country}</small></div>`)
    .onPointHover((d) => {
      el.style.cursor = d ? 'pointer' : 'grab';
    })
    .onPointClick((d) => onPick(d.code, d.name))
    .ringsData([])
    .ringLat('lat')
    .ringLng('lng')
    .ringAltitude(0.034)
    .ringColor(() => (t) => `rgba(255, 190, 150, ${Math.max(0, 1 - t)})`)
    .ringMaxRadius(5)
    .ringPropagationSpeed(2.4)
    .ringRepeatPeriod(reducedMotion ? 0 : 1000)
    .htmlElementsData([])
    .htmlLat('lat')
    .htmlLng('lng')
    .htmlAltitude(0.05)
    .htmlElement((d) => {
      const b = document.createElement('button');
      b.className = 'city-pin';
      b.textContent = d.name;
      b.style.pointerEvents = 'auto';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onPick(d.code, d.name);
      });
      return b;
    });

  const material = globe.globeMaterial();
  material.color.set('#0e1119');
  material.emissive.set('#0a0d16');
  material.emissiveIntensity = 0.6;
  material.shininess = 6;

  const controls = globe.controls();
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.45;
  controls.enableDamping = true;
  controls.minDistance = 150;
  controls.maxDistance = 520;
  // Stop the idle spin as soon as the person takes over.
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
  });

  globe.pointOfView({ lat: 18, lng: 30, altitude: 2.3 }, 0);

  function refresh() {
    globe.polygonCapColor(globe.polygonCapColor()).polygonAltitude(globe.polygonAltitude());
  }

  const resize = () => globe.width(el.clientWidth).height(el.clientHeight);
  new ResizeObserver(resize).observe(el);
  resize();

  return {
    /** Highlights a country, labels its cities, and flies to it (or to one of its cities). */
    select(code, cityName) {
      state.selected = code;
      const scene = SCENES.find((s) => s.code === code);
      controls.autoRotate = false;
      if (!scene) {
        globe.htmlElementsData([]);
        refresh();
        return;
      }
      globe.htmlElementsData(scene.cities.map((city) => ({ ...city, code })));
      const target = scene.cities.find((x) => x.name === cityName) ?? centre(scene.cities);
      const spread = Math.max(...scene.cities.map((x) => Math.hypot(x.lat - target.lat, x.lng - target.lng)));
      const alt = cityName ? 0.9 : Math.min(2, Math.max(1.05, 0.9 + spread / 28));
      globe.pointOfView({ lat: target.lat, lng: target.lng, altitude: alt }, FLY_MS);
      refresh();
    },
    clear() {
      state.selected = null;
      globe.htmlElementsData([]);
      globe.pointOfView({ altitude: 2.3 }, FLY_MS);
      refresh();
    },
    /** Pulses rings on the city (or country) that the current set belongs to. */
    setPlaying(code, cityName) {
      state.playing = code;
      const scene = SCENES.find((s) => s.code === code);
      const at = scene && (scene.cities.find((x) => x.name === cityName) ?? scene.cities[0]);
      globe.ringsData(at ? [at] : []);
      refresh();
    },
  };
}

function centre(cities) {
  const lat = cities.reduce((n, x) => n + x.lat, 0) / cities.length;
  const lng = cities.reduce((n, x) => n + x.lng, 0) / cities.length;
  return { lat, lng };
}
