// Free services, none needing a key. Swap a provider by editing one function.
import { buildRoute, placeFromEsri, placeFromPhoton, rankPlaces, shortenState } from "./core.js";

async function getJson(url, what, timeout = 20000) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new Error(`Couldn't reach the ${what} service. Check your connection and try again.`);
  }
  if (res.status === 429) throw new Error(`The ${what} service is limiting requests. Try again later.`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    const err = new Error(`The ${what} service had a problem (${res.status}). Try again shortly.`);
    err.body = body;
    throw err;
  }
  return body;
}

// Search-as-you-type. ArcGIS is fast and knows street addresses, but only gives
// coordinates for the place that gets picked (see locatePlace). Photon is the backup.
const ESRI = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer";
const ESRI_KEY = ""; // optional ArcGIS API key

async function esri(path, params) {
  const q = new URLSearchParams({ f: "json", ...params, ...(ESRI_KEY && { token: ESRI_KEY }) });
  const data = await getJson(`${ESRI}/${path}?${q}`, "place search", 5000);
  if (data.error) throw new Error("The place search service had a problem. Try again shortly."); // sent with status 200
  return data;
}

const inNorthAmerica = (near) => /-(US|CA)$/i.test(navigator.language) &&
  (!near || (near[0] > 18 && near[1] > -180 && near[1] < -52));

// `gap` is the least time between requests, in ms. Photon blocks heavier use.
const sources = [
  { gap: 250, downUntil: 0, async search(typedText, near) {
    const text = shortenState(typedText);
    const ask = async (extra) => {
      const data = await esri("suggest", { text, maxSuggestions: "15", ...(near && { location: `${near[1].toFixed(1)},${near[0].toFixed(1)}` }), ...extra });
      // Collections are categories like "Coffee Shop", not places.
      return (data.suggestions ?? []).filter((s) => !s.isCollection).map(placeFromEsri);
    };
    // Worldwide results alone put Santa Cruz, Bolivia ahead of Santa Cruz, CA.
    if (!inNorthAmerica(near)) return rankPlaces(text, await ask());
    return rankPlaces(text, ...await Promise.all([ask({ countryCode: "USA,CAN" }), ask()]));
  } },
  { gap: 1000, downUntil: 0, async search(text, near) {
    const q = new URLSearchParams({ q: text, limit: "5" });
    if (near) { q.set("lat", near[0].toFixed(1)); q.set("lon", near[1].toFixed(1)); q.set("zoom", "10"); }
    const data = await getJson(`https://photon.komoot.io/api/?${q}`, "place search", 5000);
    return (data.features ?? []).map(placeFromPhoton);
  } },
];
const working = () => sources.filter((s) => s.downUntil <= Date.now());
export const suggestGap = () => working()[0]?.gap ?? 1000;

async function search(text, near) {
  for (const source of working()) {
    try {
      const seen = new Set();
      return (await source.search(text, near))
        .filter((p) => p.label && !seen.has(p.label) && seen.add(p.label)).slice(0, 5);
    } catch {
      source.downUntil = Date.now() + 30000; // leave it alone for a while
    }
  }
  throw new Error("Couldn't reach the place search service.");
}

/** Places matching unfinished text. `near` is an optional [lat, lon] to rank closer places first. */
const typed = new Map();
export function suggestPlaces(query, near) {
  const text = query.trim();
  const key = `${text.toLowerCase()}|${near?.map((x) => x.toFixed(1)) ?? ""}`;
  if (!typed.has(key)) {
    // Keep the promise, so asking twice at once sends one request.
    const found = search(text, near);
    typed.set(key, found);
    found.catch(() => typed.delete(key));
  }
  return typed.get(key);
}

/** Coordinates for a suggestion that came without them. */
const located = new Map();
export function locatePlace(place) {
  if (place.point) return Promise.resolve(place.point);
  const key = place.magicKey ?? place.label;
  if (!located.has(key)) {
    const found = esri("findAddressCandidates", {
      SingleLine: place.query ?? place.label, maxLocations: "1", ...(place.magicKey && { magicKey: place.magicKey }),
    }).then((d) => d.candidates?.[0], () => null).then(async (c) => {
      const point = c ? [c.location.y, c.location.x] : (await findPlaces(place.label))[0]?.point;
      if (!point) throw new Error(`Couldn't find “${place.label}” on the map. Try another place.`);
      return point;
    });
    located.set(key, found);
    found.catch(() => located.delete(key));
  }
  return located.get(key);
}

// The fallback for finished text with no suggestions. Nominatim asks for at most one request a second and no search-as-you-type,
// so lookups run one at a time and only once a field is finished.
let queue = Promise.resolve();
const cache = new Map();
export function findPlaces(query, near) {
  const key = `${query.trim().toLowerCase()}|${near?.map((x) => x.toFixed(1)) ?? ""}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  const run = queue.then(async () => {
    if (cache.has(key)) return cache.get(key);
    const q = new URLSearchParams({ q: query.trim(), format: "jsonv2", limit: "5" });
    // Prefers this area without ruling out the rest of the world.
    if (near) q.set("viewbox", [near[1] - 1.5, near[0] - 1.5, near[1] + 1.5, near[0] + 1.5].map((x) => x.toFixed(1)).join(","));
    const rows = await getJson(`https://nominatim.openstreetmap.org/search?${q}`, "place search");
    const places = rows.map((r) => ({ name: r.name || r.display_name.split(",")[0], label: r.display_name, point: [Number(r.lat), Number(r.lon)] }));
    cache.set(key, places);
    return places;
  });
  queue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1100)));
  return run;
}

export async function getRoute(from, to, mode) {
  const at = ([lat, lon]) => `${lon.toFixed(6)},${lat.toFixed(6)}`;
  const url = `https://routing.openstreetmap.de/routed-${mode}/route/v1/driving/${at(from)};${at(to)}` +
    "?overview=full&geometries=geojson&annotations=duration,distance";
  const none = "No route found between those places.";
  let data;
  try {
    data = await getJson(url, "routing");
  } catch (e) {
    throw e.body?.code === "NoRoute" || e.body?.code === "NoSegment" ? new Error(none) : e;
  }
  const r = data.routes?.[0];
  if (!r || r.geometry.coordinates.length < 2 || !r.duration) throw new Error(none);
  const ann = r.legs[0]?.annotation;
  return buildRoute(r.geometry.coordinates.map(([lon, lat]) => [lat, lon]),
    r.duration, r.distance, ann?.duration, ann?.distance);
}

export async function getForecasts(points, days) {
  const q = new URLSearchParams({
    latitude: points.map((p) => p[0].toFixed(3)).join(","),
    longitude: points.map((p) => p[1].toFixed(3)).join(","),
    hourly: "temperature_2m,precipitation_probability,precipitation,snowfall,weather_code,wind_gusts_10m",
    timeformat: "unixtime",
    timezone: "GMT",
    forecast_days: String(days),
  });
  const data = await getJson(`https://api.open-meteo.com/v1/forecast?${q}`, "weather");
  return (Array.isArray(data) ? data : [data]).map((d) => d.hourly);
}
