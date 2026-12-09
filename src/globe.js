import Globe from 'globe.gl';
import { ShaderMaterial } from 'three';
import { feature } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
import { SCENES, flag } from './scenes.js';
// Finer outlines of Greenland and Antarctica, used to repaint their ice sheets as terrain (see landMaterial).
import ice from './ice.json';

const DOT = '#7dffa8';
// Countries whose names stay visible when zoomed all the way out; the rest appear as you zoom in.
const MAJOR = new Set('GB DE FR ES IT RU TR EG NG ZA KE IN CN JP ID AU US CA MX BR AR CO'.split(' '));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLY_MS = reducedMotion ? 0 : 1100;

const byN3 = new Map(SCENES.map((s) => [s.n3, s]));

/**
 * Creates the globe inside `el`.
 * `counts` maps country code -> number of sets and `catalogue` maps it to the sets themselves.
 * `onPick(code, cityName?)` fires for countries and cities, `onPickSet(id)` for a single dot.
 * Returns null when WebGL is unavailable so the caller can fall back to the list.
 */
export function createGlobe(el, { counts, catalogue, onPick, onPickSet }) {
  let globe;
  try {
    globe = new Globe(el, { animateIn: !reducedMotion, rendererConfig: { antialias: true, alpha: true } });
  } catch (err) {
    console.warn('Globe failed to start', err);
    return null;
  }

  const state = { selected: null, hovered: null, playing: null, playingId: null };
  const countries = [
    ...feature(world, world.objects.countries).features.filter((f) => !['Antarctica', 'Greenland'].includes(f.properties.name)),
    ...ice,
  ];
  const sceneOf = (f) => byN3.get(String(f.id));
  const hasSets = (scene) => scene && (counts[scene.code] ?? 0) > 0;
  const live = SCENES.filter(hasSets);

  // Country shapes are see-through so the satellite imagery shows; they only tint on hover and selection.
  const capColor = (f) => {
    const scene = sceneOf(f);
    if (!hasSets(scene)) return 'rgba(0, 0, 0, 0)';
    return 'rgba(0, 0, 0, 0)';
  };

  // One dot per set, scattered around its city so busy scenes read as dense clusters.
  const dots = live.flatMap((scene) =>
    (catalogue[scene.code] ?? []).map((set) => {
      const base = scene.cities.find((x) => x.name === set.c) ?? centre(scene.cities);
      const h = hash(set.k);
      const angle = ((h % 3600) / 3600) * Math.PI * 2;
      const dist = Math.sqrt(((h >>> 12) % 1000) / 1000) * (set.c ? 2.2 : 3.4);
      return {
        id: `${scene.code}|${set.k}`,
        lat: base.lat + Math.sin(angle) * dist,
        lng: base.lng + (Math.cos(angle) * dist) / Math.max(0.35, Math.cos((base.lat * Math.PI) / 180)),
        title: set.n,
        by: set.u,
        place: set.c ? `${set.c}, ${scene.name}` : scene.name,
      };
    }),
  );

  const countryLabels = live.map((scene) => ({ ...centre(scene.cities), kind: 'country', code: scene.code, name: scene.name }));
  const labelsFor = (code) => {
    const scene = SCENES.find((s) => s.code === code);
    const pins = scene ? scene.cities.map((city) => ({ ...city, kind: 'city', code })) : [];
    return [...countryLabels.filter((l) => l.code !== code), ...pins];
  };

  globe
    .backgroundColor('rgba(0,0,0,0)')
    .globeTileEngineUrl((x, y, l) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${l}/${y}/${x}.jpg`)
    .globeTileEngineMaxLevel(11)
    .showAtmosphere(true)
    .atmosphereColor('#8fc4ff')
    .atmosphereAltitude(0.14)
    .polygonsData(countries)
    .polygonCapColor(capColor)
    .polygonCapMaterial((f) => (f.properties.ice ? landMaterial : undefined))
    .polygonSideColor(() => 'rgba(0, 0, 0, 0)')
    .polygonStrokeColor((f) => {
      if (f.properties.ice) return 'rgba(0, 0, 0, 0)';
      const code = sceneOf(f)?.code;
      if (code && code === state.selected) return '#ffb38f';
      if (code && code === state.hovered) return '#ffffff';
      return 'rgba(255, 255, 255, 0.4)';
    })
    .polygonAltitude((f) => (f.properties.ice ? 0.004 : 0.0015))
    .polygonCapCurvatureResolution((f) => (f.properties.ice ? 1.5 : 5)) // large caps need finer curvature to hug the sphere
    .polygonsTransitionDuration(0)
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
    .pointsData(dots)
    .pointLat('lat')
    .pointLng('lng')
    .pointAltitude((d) => (d.id === state.playingId ? 0.005 : 0.003))
    .pointRadius((d) => (d.id === state.playingId ? 0.5 : 0.25))
    .pointResolution(12)
    .pointColor((d) => (d.id === state.playingId ? '#ffffff' : DOT))
    .pointsMerge(false)
    .pointsTransitionDuration(0)
    .pointLabel((d) => `<div class="tip">${escapeHtml(d.title)}<small>${escapeHtml(d.by)} · ${escapeHtml(d.place)}</small></div>`)
    .onPointHover((d) => {
      el.style.cursor = d ? 'pointer' : 'grab';
    })
    .onPointClick((d) => onPickSet(d.id))
    .ringsData([])
    .ringLat('lat')
    .ringLng('lng')
    .ringAltitude(0.006)
    .ringColor(() => (t) => `rgba(255, 255, 255, ${Math.max(0, 1 - t)})`)
    .ringMaxRadius(4)
    .ringPropagationSpeed(2.2)
    .ringRepeatPeriod(reducedMotion ? 0 : 1000)
    .htmlElementsData(countryLabels)
    .htmlLat('lat')
    .htmlLng('lng')
    .htmlAltitude((d) => (d.kind === 'city' ? 0.03 : 0.012))
    .htmlElement((d) => {
      const b = document.createElement('button');
      b.className = d.kind === 'city' ? 'city-pin' : `country-label${MAJOR.has(d.code) ? '' : ' minor'}`;
      b.textContent = d.name;
      b.style.pointerEvents = 'auto';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onPick(d.code, d.kind === 'city' ? d.name : undefined);
      });
      return b;
    });

  const material = globe.globeMaterial();
  material.color?.set('#0b1b2e'); // deep sea blue shows while the imagery streams in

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

  const declutter = () => el.classList.toggle('far', globe.pointOfView().altitude > 1.15);
  controls.addEventListener('change', declutter);

  if (import.meta.env.DEV) window.__globe = globe; // handy for poking at the camera while developing

  globe.pointOfView({ lat: 18, lng: 30, altitude: 2.3 }, 0);
  declutter();

  function refresh() {
    globe.polygonStrokeColor(globe.polygonStrokeColor()).polygonCapColor(globe.polygonCapColor());
  }

  const resize = () => globe.width(el.clientWidth).height(el.clientHeight);
  new ResizeObserver(resize).observe(el);
  resize();

  return {
    /** Highlights a country, labels its cities, and flies to it (or to one of its cities). */
    select(code, cityName, fly = true) {
      state.selected = code;
      const scene = SCENES.find((s) => s.code === code);
      controls.autoRotate = false;
      globe.htmlElementsData(labelsFor(code));
      if (!scene) return refresh();
      const target = scene.cities.find((x) => x.name === cityName) ?? centre(scene.cities);
      const spread = Math.max(...scene.cities.map((x) => Math.hypot(x.lat - target.lat, x.lng - target.lng)));
      const alt = cityName ? 0.9 : Math.min(2, Math.max(1.05, 0.9 + spread / 28));
      if (fly) globe.pointOfView({ lat: target.lat, lng: target.lng, altitude: alt }, FLY_MS);
      refresh();
    },
    clear() {
      state.selected = null;
      globe.htmlElementsData(countryLabels);
      globe.pointOfView({ altitude: 2.3 }, FLY_MS);
      refresh();
    },
    /** Pulses rings on the city (or country) that the current set belongs to. */
    setPlaying(id) {
      state.playingId = id;
      const dot = dots.find((d) => d.id === id);
      globe.ringsData(dot ? [dot] : []);
      globe.pointColor(globe.pointColor()).pointRadius(globe.pointRadius()).pointAltitude(globe.pointAltitude());
    },
  };
}

// The ice sheets are pure white in the imagery and read as blank holes. This paints them as
// rocky tundra instead: layered noise in the browns and greys of the real polar coastlines.
const landMaterial = new ShaderMaterial({
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec3 vDir;
    float hash(vec3 p) {
      p = fract(p * 0.3183099 + 0.1);
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float noise(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
    }
    float fbm(vec3 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 6; i++) {
        v += a * noise(p);
        p = p * 2.03 + 11.7;
        a *= 0.5;
      }
      return v;
    }
    void main() {
      float broad = fbm(vDir * 9.0);
      float ridges = 1.0 - abs(2.0 * fbm(vDir * 34.0 + 4.0) - 1.0);
      float grain = fbm(vDir * 160.0);
      vec3 dark = vec3(0.30, 0.27, 0.22);
      vec3 mid = vec3(0.50, 0.45, 0.36);
      vec3 pale = vec3(0.68, 0.63, 0.53);
      vec3 col = mix(dark, mid, smoothstep(0.25, 0.6, broad));
      col = mix(col, pale, smoothstep(0.55, 0.85, broad) * 0.8);
      col *= 0.82 + 0.3 * ridges * ridges;
      col *= 0.92 + 0.16 * grain;
      gl_FragColor = vec4(col, 1.0);
    }`,
});

function centre(cities) {
  const lat = cities.reduce((n, x) => n + x.lat, 0) / cities.length;
  const lng = cities.reduce((n, x) => n + x.lng, 0) / cities.length;
  return { lat, lng };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
