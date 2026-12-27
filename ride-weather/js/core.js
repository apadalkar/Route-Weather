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

/** An ArcGIS suggestion as { name, detail, label, query, magicKey }, with no point yet. */
export function placeFromEsri({ text, magicKey }) {
  const label = text.replace(/, USA( \(.*\))?$/, "").replace(/, ([A-Z]{2}), (\d{5})$/, ", $1 $2");
  const [name, ...rest] = label.split(", ");
  return { name, detail: rest.join(", "), label, query: text, magicKey };
}

const STATES = Object.fromEntries(("Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE," +
  "Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD," +
  "Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ," +
  "New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI," +
  "South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV," +
  "Wisconsin WI,Wyoming WY").split(",").map((s) => [s.slice(0, -3).toLowerCase(), s.slice(-2)]));

/** "Monterey, California" to "Monterey, CA", which ArcGIS matches far better. */
export const shortenState = (text) =>
  text.replace(/,\s*([a-z ]+?)\s*$/i, (all, s) => (STATES[s.toLowerCase()] ? `, ${STATES[s.toLowerCase()]}` : all));

/** Order suggestions for what was typed: a town of that name, then other nearby
 *  areas starting with it, then everything else as the service ranked it.
 *  `abroad` holds worldwide matches; the best one always gets a place. */
export function rankPlaces(text, local, abroad = [], count = 5) {
  const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s,]+/g, " ").trim();
  const want = plain(text);
  const seen = new Set();
  const score = (p, far) => {
    const parts = p.label.split(", ").length;
    if (/\d/.test(p.label) || parts > (far ? 3 : 2)) return 0;
    if (plain(p.name) === want || plain(p.label) === want) return 2;
    return !far && plain(p.label).startsWith(want) ? 1 : 0;
  };
  const rows = [...local.map((p) => [p, false]), ...abroad.map((p) => [p, true])]
    .filter(([p]) => p.label && !seen.has(p.label) && seen.add(p.label))
    .map(([p, far]) => ({ p, far, score: score(p, far) }))
    .sort((a, b) => b.score - a.score);
  const top = rows.slice(0, count);
  const best = rows.find((r) => r.far);
  if (best && local.length && !top.includes(best)) top[top.length - 1] = best;
  return top.map((r) => r.p);
}

/** A Photon search result as { name, detail, label, point }. */
export function placeFromPhoton({ properties: p, geometry }) {
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const name = p.name || street || p.city || p.state || p.country || "";
  const region = [p.state, p.postcode].filter(Boolean).join(" ");
  const detail = [...new Set([street, p.city || p.county, region, p.countrycode === "US" ? "" : p.country])]
    .filter((x) => x && x !== name).join(", ");
  const [lon, lat] = geometry.coordinates;
  return { name, detail, label: [name, detail].filter(Boolean).join(", "), point: [lat, lon] };
}

/** Read a trip or place from text containing a Google Maps link.
 *  Returns null if there's no such link, { short: true } for a share link that
 *  only Google can expand, { place }, or { from, to, mode, skipped, time }. `time`
 *  is null or { at: "2026-12-26T21:30", arrive }, as set in Google Maps. Ends are
 *  { label, name, point? }, or null for "your location". */
export function parseGoogleMaps(text) {
  let url;
  try { url = new URL(text.match(/https?:\/\/\S+/i)[0]); } catch { return null; }
  if (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(url.hostname)) return { short: true };
  if (!/^(www\.|maps\.)?google\.(com|[a-z]{2,3})(\.[a-z]{2})?$/.test(url.hostname)) return null;
  if (!url.hostname.startsWith("maps.") && !/^\/maps(\/|$)/.test(url.pathname)) return null;

  const end = (raw, point) => {
    const label = raw?.trim();
    if (!label || /^(your|my|current) location$/i.test(label)) return null;
    const at = label.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
    if (at) return { label, name: "Dropped pin", point: [Number(at[1]), Number(at[2])] };
    return { label, name: label.split(",")[0], ...(point && { point }) };
  };
  const q = url.searchParams;
  const to = q.get("destination") ?? q.get("daddr");
  if (to) {
    return { from: end(q.get("origin") ?? q.get("saddr")), to: end(to),
      mode: q.get("travelmode") === "bicycling" ? "bike" : "car", skipped: Boolean(q.get("waypoints")), time: null };
  }

  const decode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
  const parts = url.pathname.split("/").slice(url.pathname.startsWith("/maps") ? 2 : 1);
  const data = parts.find((s) => s.startsWith("data=")) ?? "";
  if (parts[0] === "place" && parts[1]) {
    const at = data.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/);
    const place = end(decode(parts[1]), at && [Number(at[1]), Number(at[2])]);
    return place && { place };
  }
  if (parts[0] !== "dir") return null;
  const stop = parts.findIndex((s) => s.startsWith("@") || s.startsWith("data="));
  const names = parts.slice(1, stop < 0 ? undefined : stop).map(decode);
  while (names.length > 2 && !names.at(-1)) names.pop(); // trailing slash
  if (names.length < 2) return null;
  // Named stops have coordinates in `data`, in order. Use them only if they all line up.
  const points = [...data.matchAll(/!2m2!1d(-?[\d.]+)!2d(-?[\d.]+)/g)].map((m) => [Number(m[2]), Number(m[1])]);
  const plain = names.map((n) => end(n));
  const named = plain.filter((e) => e && !e.point).length;
  const aligned = points.length === named;
  const ends = names.map((n, i) => end(n, aligned && plain[i] && !plain[i].point ? points.shift() : null));
  if (!ends.at(-1)) return null;
  // !6e0 is "Depart at" and !6e1 "Arrive by". !8j is the clock time written as if it were UTC.
  const set = data.match(/!6e([01])(?:!7e\d+)?!8j(\d{9,10})(?!\d)/);
  const time = set && { at: new Date(set[2] * 1000).toISOString().slice(0, 16), arrive: set[1] === "1" };
  return { from: ends[0], to: ends.at(-1), mode: /!3e1(?!\d)/.test(data) ? "bike" : "car", skipped: ends.length > 2, time };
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
