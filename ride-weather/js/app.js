import * as core from "./core.js";
import { findPlaces, getForecasts, getRoute } from "./api.js";
import { demoForecasts, demoRoute } from "./demo.js";
import { createSheet } from "./sheet.js";

const $ = (id) => document.getElementById(id);
const L = window.L;
const ICONS = {
  dry: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z",
  rain: "M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z",
  snow: "M10.8 2h2.4v7.9l6.9-4 1.2 2.1-6.9 4 6.9 4-1.2 2.1-6.9-4V22h-2.4v-7.9l-6.9 4L2.700 16l6.900-4-6.900-4 1.200-2.100 6.900 4z",
  ice: "M12 2l8 10-8 10-8-10z",
  storm: "M13 2L5 14h5l-2 8 10-13h-6z",
  unknown: "M6 10.500h12v3H6z",
};
const NAMES = { rain: "rain", snow: "snow", ice: "freezing rain", storm: "thunderstorms" };

const sheet = createSheet({
  sheet: $("sheet"), handle: $("handle"), grabber: $("grabber"), body: $("body"),
  // The form gets the height it needs; results share the screen with the map.
  midHeight: () => ($("ride").hidden ? $("form").offsetTop + $("form").offsetHeight + 16 : innerHeight * 0.5),
});

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(`rw-${k}`)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(`rw-${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

let imperial = store.get("imperial") ?? /-US$/i.test(navigator.language);
let ride = null;      // { route, samples, hourlies, options, depart, from, to, mode, demo }
let runId = 0;
let leaveNow = true;  // until a time is picked
const ends = { from: null, to: null }; // { text, label, point }
const lookups = { from: 0, to: 0 };

/* ---------- formatting ---------- */
const clock = (unix) => new Date(unix * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (unix) => new Date(unix * 1000).toLocaleDateString([], { weekday: "short" });
const miles = (m) => {
  const v = imperial ? m / 1609.344 : m / 1000;
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${imperial ? "mi" : "km"}`;
};
const temp = (c) => (c == null ? "" : `${Math.round(imperial ? c * 1.8 + 32 : c)}°`);
const wind = (k) => (imperial ? `${Math.round(k / 1.609)} mph` : `${Math.round(k)} km/h`);
const span = (s) => {
  const min = Math.max(1, Math.round(s / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} hr ${min % 60 ? `${min % 60} min` : ""}`.trim();
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const kind = (s) => (s.status === "unknown" ? "unknown" : s.type);
const localInput = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function el(tag, cls, ...children) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...children);
  return n;
}
const iconSvg = (type) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[type]}"/></svg>`;
function icon(type) {
  const t = document.createElement("template");
  t.innerHTML = iconSvg(type);
  return t.content.firstChild;
}

/* ---------- map ---------- */
const map = L.map("map", { zoomControl: false }).setView([39.5, -98], 4);
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const layer = L.layerGroup().addTo(map);
const meLayer = L.layerGroup().addTo(map);

/** Center on a point within the part of the map the panel leaves visible. */
function focusMap(point, zoom) {
  const { left, bottom } = sheet.covered();
  const p = map.project(point, zoom).add([-left / 2, bottom / 2]);
  map.setView(map.unproject(p, zoom), zoom);
}

// The route has a white outline, so it uses one palette in light and dark.
const LINE = { dry: "#2e7d5b", rain: "#1565c0", snow: "#7b4bc4", ice: "#b3185e", storm: "#b45309", unknown: "#6b7a83" };

function describe(s) {
  if (s.status === "unknown") return "No forecast";
  if (s.status === "dry") return "Dry";
  return `${cap(NAMES[s.type])} ${s.status}`;
}

function drawMap(stops, fit) {
  layer.clearLayers();
  const { route } = ride;
  L.polyline(route.points, { color: "#fff", weight: 11, opacity: 0.95, interactive: false }).addTo(layer);
  stops.forEach((s, i) => {
    const a = i ? (stops[i - 1].sec + s.sec) / 2 : 0;
    const b = i < stops.length - 1 ? (s.sec + stops[i + 1].sec) / 2 : route.duration;
    L.polyline(core.sliceRoute(route, a, b), {
      color: LINE[kind(s)], weight: 6, dashArray: s.status === "possible" ? "2 10" : null,
    }).addTo(layer);
    const changed = !i || i === stops.length - 1 || kind(s) !== kind(stops[i - 1]);
    if (!changed) return;
    const type = kind(s);
    const html = `<span class="pin map-pin" style="background:${LINE[type]}">${iconSvg(type)}</span>`;
    L.marker(s.point, {
      icon: L.divIcon({ html, className: "", iconSize: [28, 28] }),
      title: `${clock(s.eta)}: ${describe(s)}`,
    }).bindPopup(`${clock(s.eta)}: ${describe(s)}`).addTo(layer);
  });
  if (fit) {
    const { left, bottom } = sheet.covered();
    map.fitBounds(L.latLngBounds(route.points), {
      paddingTopLeft: [left + 36, 48], paddingBottomRight: [64, bottom + 36],
    });
  }
}

/* ---------- results ---------- */
function headline(sum) {
  if (sum.status === "unknown") return "No forecast for that time yet";
  if (sum.status === "dry") return sum.missing ? "Dry as far as the forecast goes" : "Your ride looks dry";
  return `${cap(sum.types.map((t) => NAMES[t]).join(" and "))} ${sum.status} on your ride`;
}

function render(fit = false) {
  if (!ride) return;
  const { route, samples, hourlies, options, depart } = ride;
  const stops = core.rideForecast(samples, hourlies, depart);
  const sum = core.summarize(stops);

  $("demo-note").hidden = !ride.demo;
  $("ride-head").dataset.type = kind(sum);
  $("route-name").textContent = `${ride.names[0]} to ${ride.names[1]}`;
  $("arrive").textContent = clock(depart + route.duration);
  $("length").textContent = span(route.duration);
  $("distance").textContent = miles(route.distance);
  $("headline").textContent = headline(sum);

  const parts = [];
  if (sum.first) {
    const where = sum.first.metres < 100 ? "right at the start" : `${miles(sum.first.metres)} in`;
    parts.push(`You'd meet it around ${clock(sum.first.eta)}, ${where}${sum.maxProb == null ? "" : `, with the chance peaking at ${sum.maxProb}%`}.`);
    const from = options.findIndex((o) => o.depart === depart);
    const better = from < 0 ? null : core.betterDeparture(options.slice(from));
    if (better) parts.push(better.status === "dry" ? `Leaving at ${clock(better.depart)} looks dry.` : `Leaving at ${clock(better.depart)} looks better.`);
  }
  if (sum.slick) parts.push("It's cold enough that roads could be slick.");
  $("detail").textContent = parts.join(" ");
  $("detail").hidden = !parts.length;

  $("departures").replaceChildren(...options.map((o) => {
    const time = el("time", "", clock(o.depart));
    const odds = el("span", "odds", o.status === "unknown" ? "No data" : o.status === "dry" ? "Dry" : o.maxProb == null ? cap(o.status) : `${o.maxProb}%`);
    const b = el("button", "", el("span", "day", day(o.depart)), time, icon(kind(o)), odds);
    b.type = "button";
    b.dataset.type = kind(o);
    b.setAttribute("aria-pressed", String(o.depart === depart));
    b.setAttribute("aria-label", `Leave ${day(o.depart)} ${clock(o.depart)}: ${headline(o)}`);
    b.onclick = () => {
      ride.depart = o.depart;
      leaveNow = false;
      $("when").value = localInput(new Date(o.depart * 1000));
      const x = $("departures").scrollLeft;
      render();
      $("departures").scrollLeft = x;
      $("departures").querySelector("[aria-pressed=true]").focus({ preventScroll: true });
    };
    return b;
  }));

  $("stops").replaceChildren(...stops.map((s) => {
    const facts = [];
    if (s.prob != null) facts.push(`${s.prob}% chance`);
    if (s.gust != null) facts.push(`gusts ${wind(s.gust)}`);
    const text = el("span", "text", el("span", "what", describe(s)), el("span", "sub", facts.join(" · ")));
    const side = el("span", "side", el("time", "what", clock(s.eta)), el("span", "sub", [miles(s.metres), temp(s.temp)].filter(Boolean).join(" · ")));
    const b = el("button", "", el("span", "pin", icon(kind(s))), text, side);
    b.type = "button";
    b.dataset.type = kind(s);
    b.onclick = () => {
      sheet.snap("mid");
      focusMap(s.point, Math.max(map.getZoom(), 13));
      L.popup({ autoPan: false }).setLatLng(s.point).setContent(`${clock(s.eta)}: ${describe(s)}`).openOn(map);
    };
    return el("li", "", b);
  }));

  $("gmaps").href = core.googleMapsUrl(ride.from, ride.to, ride.mode);
  drawMap(stops, fit);
}

/* ---------- switching between the form and a ride ---------- */
function setView(view) {
  const riding = view === "ride";
  $("form").hidden = $("plan-head").hidden = riding;
  $("ride").hidden = $("ride-head").hidden = !riding;
  $("body").scrollTop = 0;
  if (!riding) { ride = null; layer.clearLayers(); map.closePopup(); }
  sheet.snap("mid");
}
$("close").onclick = () => setView("plan");
$("back").onclick = () => { setView("plan"); $("swap").click(); };

/* ---------- form ---------- */
function say(text, error = false) {
  $("message").textContent = text;
  $("message").classList.toggle("error", error);
}

function showMatches(which) {
  const pick = $(`${which}-pick`);
  const places = ends[which]?.places;
  pick.hidden = !places?.length;
  pick.replaceChildren(...(places ?? []).map((p, i) => new Option(p.label, i)));
  if (places) pick.value = Math.max(0, places.findIndex((p) => p.label === ends[which].label));
  pick.onchange = () => { ends[which] = { ...ends[which], ...places[pick.value] }; };
}

async function resolve(which) {
  const text = $(which).value.trim();
  if (!text) throw new Error(which === "from" ? "Enter where you're starting." : "Enter where you're going.");
  if (ends[which]?.text === text) return ends[which];
  const id = ++lookups[which];
  const places = await findPlaces(text);
  if (!places.length) throw new Error(`Couldn't find “${text}”. Try adding a city or state.`);
  const end = { text, places, ...places[0] };
  if (id === lookups[which] && $(which).value.trim() === text) {
    ends[which] = end;
    showMatches(which);
    if (sheet.at === "mid") sheet.snap();
  }
  return end;
}

for (const which of ["from", "to"]) {
  $(which).addEventListener("input", () => { ends[which] = null; lookups[which]++; showMatches(which); });
  $(which).addEventListener("change", () => { if ($(which).value.trim()) resolve(which).catch((e) => say(e.message, true)); });
}

$("swap").onclick = () => {
  lookups.from++; lookups.to++;
  [$("from").value, $("to").value] = [$("to").value, $("from").value];
  [ends.from, ends.to] = [ends.to, ends.from];
  showMatches("from");
  showMatches("to");
};

function findMe(done) {
  if (!navigator.geolocation) return say("This browser can't share your location.", true);
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const point = [coords.latitude, coords.longitude];
      meLayer.clearLayers();
      L.marker(point, { icon: L.divIcon({ html: '<div class="me"></div>', className: "", iconSize: [18, 18] }), title: "You are here", interactive: false }).addTo(meLayer);
      done(point);
    },
    () => {
      if (ride) setView("plan");
      say("Couldn't get your location. Type a starting place instead.", true);
      sheet.snap("mid");
    },
    { timeout: 15000, maximumAge: 60000 },
  );
}
$("center").onclick = () => findMe((point) => focusMap(point, Math.max(map.getZoom(), 14)));

function setPoint(which, text, point) {
  lookups[which]++;
  $(which).value = text;
  ends[which] = { text, label: text, point };
  showMatches(which);
}
$("locate").onclick = () => {
  say("Finding your location…");
  const id = ++lookups.from;
  findMe((point) => {
    if (id !== lookups.from) return;
    setPoint("from", "My location", point);
    focusMap(point, Math.max(map.getZoom(), 13));
    say("");
  });
};

// Touch and hold (or right-click) drops a destination.
map.on("contextmenu", ({ latlng }) => {
  if (ride) return;
  layer.clearLayers();
  L.marker(latlng, { icon: L.divIcon({ html: '<span class="pin map-pin" style="background:#c4213a"></span>', className: "", iconSize: [28, 28] }), title: "Destination" }).addTo(layer);
  const { lat, lng } = latlng.wrap();
  setPoint("to", "Dropped pin", [lat, lng]);
  sheet.snap("mid");
});
$("when").addEventListener("input", () => { leaveNow = false; });

$("units").onclick = () => { imperial = !imperial; store.set("imperial", imperial); labelUnits(); render(); };
const labelUnits = () => { $("units").textContent = imperial ? "°F" : "°C";
  $("units").setAttribute("aria-label", imperial ? "Using miles and Fahrenheit. Switch to metric" : "Using kilometers and Celsius. Switch to miles"); };

$("form").onsubmit = async (e) => {
  e.preventDefault();
  const id = ++runId;
  const mode = $("form").elements.mode.value;
  if (leaveNow) $("when").value = localInput(new Date());
  document.activeElement?.blur();
  $("go").disabled = true;
  try {
    const depart = Math.floor(new Date($("when").value).getTime() / 1000);
    const now = Date.now() / 1000;
    if (!Number.isFinite(depart)) throw new Error("Choose when you're leaving.");
    if (depart < now - 900) throw new Error("That time has passed. Choose a later one.");
    if (depart > now + 14 * 86400) throw new Error("Forecasts only reach about two weeks ahead.");
    say("Finding places…");
    const from = await resolve("from");
    const to = await resolve("to");
    say("Planning the route…");
    const route = await getRoute(from.point, to.point, mode);
    const samples = core.sampleRoute(route);
    say("Checking the weather along it…");
    const until = depart + route.duration + 9 * core.HOUR;
    const midnight = Math.floor(now / 86400) * 86400; // forecasts start at 00:00 GMT today
    const days = Math.min(16, Math.floor((until - midnight) / 86400) + 1);
    const hourlies = await getForecasts(samples.map((s) => s.point), days);
    if (hourlies.length !== samples.length) throw new Error("The weather service sent an incomplete answer. Try again.");
    if (id !== runId) return;
    ride = { route, samples, hourlies, depart, from: from.point, to: to.point, mode,
      names: [from.text, to.text], options: core.compareDepartures(samples, hourlies, depart) };
    store.set("trip", { from, to, mode });
    say("");
    setView("ride");
    render(true);
    sheet.snap("mid");
  } catch (err) {
    if (id === runId) say(err.message, true);
  } finally {
    if (id === runId) $("go").disabled = false;
  }
};

/* ---------- start ---------- */
labelUnits();
$("when").value = localInput(new Date());
if (new URLSearchParams(location.search).has("demo")) {
  const route = demoRoute();
  const samples = core.sampleRoute(route);
  const depart = Math.floor(Date.now() / 1000 / core.HOUR) * core.HOUR + core.HOUR;
  const hourlies = demoForecasts(samples, depart);
  $("from").value = "Downtown Seattle";
  $("to").value = "Redmond, WA";
  ends.from = { text: "Downtown Seattle", label: "Downtown Seattle", point: route.points[0] };
  ends.to = { text: "Redmond, WA", label: "Redmond, WA", point: route.points.at(-1) };
  $("when").value = localInput(new Date(depart * 1000));
  ride = { route, samples, hourlies, depart, from: route.points[0], to: route.points.at(-1), mode: "bike",
    names: ["Downtown Seattle", "Redmond"], options: core.compareDepartures(samples, hourlies, depart), demo: true };
  leaveNow = false;
  setView("ride");
  render(true);
} else {
  const trip = store.get("trip");
  if (trip?.from?.point && trip?.to?.point) {
    for (const which of ["from", "to"]) {
      if (trip[which].text === "My location") continue; // you may have moved
      ends[which] = trip[which];
      $(which).value = trip[which].text;
      showMatches(which);
    }
    $("form").elements.mode.value = trip.mode;
  }
}
sheet.snap("mid");
document.fonts?.ready.then(() => sheet.snap());
