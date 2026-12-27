// Pure logic: no DOM, no network. Everything here is covered by test/core.test.js.

export const HOUR = 3600;
const RANK = { unknown: 0, dry: 1, possible: 2, likely: 3 };
const TYPE_SEVERITY = { dry: 0, rain: 1, storm: 2, snow: 3, ice: 4 };

const toRad = (d) => (d * Math.PI) / 180;
export function haversine([lat1, lon1], [lat2, lon2]) {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Build a route with cumulative seconds and metres at every point.
 *  Uses the router's per-segment times when they line up with the geometry,
 *  otherwise spreads the total duration by distance. */
export function buildRoute(points, duration, distance, segSeconds, segMetres) {
  const n = points.length - 1;
  const useAnnotations = segSeconds?.length === n && segMetres?.length === n;
  const metres = useAnnotations ? segMetres : points.slice(1).map((p, i) => haversine(points[i], p));
  const totalM = metres.reduce((a, b) => a + b, 0) || 1;
  const seconds = useAnnotations ? segSeconds : metres.map((m) => m / totalM);
  const totalS = seconds.reduce((a, b) => a + b, 0) || 1;
  const cumS = [0], cumM = [0];
  for (let i = 0; i < n; i++) {
    // Scale so the ends match the router's totals (turn penalties are not in segment times).
    cumS.push(cumS[i] + (seconds[i] / totalS) * duration);
    cumM.push(cumM[i] + (metres[i] / totalM) * distance);
  }
  return { points, cumS, cumM, duration, distance };
}

/** Position and distance travelled after `sec` seconds. */
export function pointAt(route, sec) {
  const { points, cumS, cumM } = route;
  const last = points.length - 1;
  if (sec <= 0) return { point: points[0], metres: 0, index: 0 };
  if (sec >= cumS[last]) return { point: points[last], metres: cumM[last], index: last };
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumS[mid] <= sec) lo = mid; else hi = mid;
  }
  const f = (sec - cumS[lo]) / (cumS[hi] - cumS[lo] || 1);
  const mix = (a, b) => a + (b - a) * f;
  return {
    point: [mix(points[lo][0], points[hi][0]), mix(points[lo][1], points[hi][1])],
    metres: mix(cumM[lo], cumM[hi]),
    index: lo,
  };
}

/** Polyline between two times. */
export function sliceRoute(route, from, to) {
  const a = pointAt(route, from), b = pointAt(route, to);
  return [a.point, ...route.points.slice(a.index + 1, b.index + 1), b.point];
}

/** Checkpoints about every 15 minutes, between 3 and 24 of them. */
export function sampleRoute(route) {
  const n = Math.min(24, Math.max(3, Math.ceil(route.duration / 900) + 1));
  return Array.from({ length: n }, (_, i) => {
    const sec = (route.duration * i) / (n - 1);
    const { point, metres } = pointAt(route, sec);
    return { sec, point, metres };
  });
}

/** Forecast for one place at one moment.
 *  Open-Meteo precipitation covers the hour BEFORE its timestamp, so 5:20 PM
 *  belongs to the 6 PM row. Temperature is instantaneous, so interpolate. */
export function forecastAt(hourly, unix) {
  const t = hourly.time;
  const i = t.findIndex((x) => x >= unix);
  if (i < 0 || unix < t[0] - HOUR) return null;
  const prev = Math.max(0, i - 1);
  const f = i === prev ? 0 : (unix - t[prev]) / (t[i] - t[prev]);
  const T = hourly.temperature_2m;
  const temp = T[prev] == null || T[i] == null ? T[i] ?? null : T[prev] + (T[i] - T[prev]) * f;
  return {
    temp,
    prob: hourly.precipitation_probability?.[i] ?? null,
    mm: hourly.precipitation[i] ?? null,
    snowCm: hourly.snowfall[i] ?? 0,
    code: hourly.weather_code[i] ?? null,
    gust: hourly.wind_gusts_10m?.[i] ?? null,
  };
}

const ICE = new Set([56, 57, 66, 67]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);

export function classify(fc) {
  if (!fc || (fc.mm == null && fc.prob == null)) return { status: "unknown", type: "dry" };
  const mm = fc.mm ?? 0;
  const status =
    fc.prob == null ? (mm >= 0.1 ? "likely" : "dry")
    : fc.prob >= 60 ? "likely"
    : fc.prob >= 30 || mm >= 0.1 ? "possible"
    : "dry";
  if (status === "dry") return { status, type: "dry" };
  const type =
    ICE.has(fc.code) ? "ice"
    : fc.snowCm > 0 || SNOW.has(fc.code) ? "snow"
    : fc.code >= 95 ? "storm"
    : mm < 0.1 && fc.temp != null && fc.temp <= 0.5 ? "snow"
    : "rain";
  return { status, type };
}

/** Weather met at each checkpoint when leaving at `depart` (unix seconds). */
export function rideForecast(samples, hourlies, depart) {
  return samples.map((s, i) => {
    const eta = depart + s.sec;
    const fc = forecastAt(hourlies[i], eta);
    return { ...s, eta, ...(fc ?? {}), ...classify(fc) };
  });
}

export function summarize(stops) {
  const status = stops.reduce((w, s) => (RANK[s.status] > RANK[w] ? s.status : w), "unknown");
  const wet = stops.filter((s) => s.status === "likely" || s.status === "possible");
  const lead = wet.filter((s) => s.status === status);
  const types = [...new Set(lead.map((s) => s.type))]
    .sort((a, b) => TYPE_SEVERITY[b] - TYPE_SEVERITY[a]);
  const probs = wet.map((s) => s.prob).filter((p) => p != null);
  const slick = wet.some((s) => s.type === "ice" || s.type === "snow" || (s.temp != null && s.temp <= 2));
  return {
    status,
    type: types[0] ?? "dry",
    types,
    first: lead[0] ?? null,
    maxProb: probs.length ? Math.max(...probs) : null,
    missing: stops.some((s) => s.status === "unknown"),
    slick,
  };
}

/** The same ride for each hour from `depart` on. */
export function compareDepartures(samples, hourlies, depart, count = 9) {
  return Array.from({ length: count }, (_, i) => {
    const at = depart + i * HOUR;
    return { depart: at, ...summarize(rideForecast(samples, hourlies, at)) };
  });
}

/** First later dry departure, or failing that the first with a better outlook. */
export function betterDeparture(options) {
  const [now, ...later] = options;
  if (!now || RANK[now.status] < RANK.possible) return null;
  const known = later.filter((o) => !o.missing);
  return known.find((o) => o.status === "dry") ??
    known.find((o) => RANK[o.status] < RANK[now.status]) ?? null;
}

export function googleMapsUrl(from, to, mode) {
  const q = new URLSearchParams({
    api: "1",
    origin: from.join(","),
    destination: to.join(","),
    travelmode: mode === "bike" ? "bicycling" : "driving",
  });
  return `https://www.google.com/maps/dir/?${q}`;
}
