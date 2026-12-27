// Three free services, none needing a key. Swap a provider by editing one function.
import { buildRoute } from "./core.js";

async function getJson(url, what) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20000) });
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

// Nominatim asks for at most one request a second and no search-as-you-type,
// so lookups run one at a time and only once a field is finished.
let queue = Promise.resolve();
const cache = new Map();
export function findPlaces(query) {
  const key = query.trim().toLowerCase();
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  const run = queue.then(async () => {
    if (cache.has(key)) return cache.get(key);
    const q = new URLSearchParams({ q: query.trim(), format: "jsonv2", limit: "5" });
    const rows = await getJson(`https://nominatim.openstreetmap.org/search?${q}`, "place search");
    const places = rows.map((r) => ({ label: r.display_name, point: [Number(r.lat), Number(r.lon)] }));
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
