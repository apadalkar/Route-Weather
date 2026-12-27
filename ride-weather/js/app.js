import * as core from "./core.js";
import { findPlaces, getForecasts, getRoute, locatePlace, suggestGap, suggestPlaces } from "./api.js";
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
let note = "";        // shown with the next ride
let arriveBy = null;  // unix seconds, for the next ride
let leaveNow = true;  // until a time is picked
let myPoint = null;   // last known location
const ends = { from: null, to: null }; // { text, name, label, point }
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

  $("demo-note").textContent = ride.demo ? "Sample ride with invented weather" : ride.note ?? "";
  $("demo-note").hidden = !$("demo-note").textContent;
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

// Suggestions for the field being typed in: { which, text, places, active }
let list = null;
const typing = { from: 0, to: 0, timer: 0, sent: 0 };

/** Rank places near the trip first: the other end, then you, then the map. */
function searchNear(which) {
  return ends[which === "from" ? "to" : "from"]?.point ?? myPoint ??
    (map.getZoom() >= 8 ? [map.getCenter().lat, map.getCenter().wrap().lng] : null);
}

function closeList() {
  clearTimeout(typing.timer);
  list = null;
  drawList();
}

function drawList() {
  $("places").hidden = !list?.places.length;
  $("places").replaceChildren(...(list?.places ?? []).map((p, i) => {
    const li = el("li", "", el("span", "name", p.name), el("span", "sub", p.detail ?? ""));
    li.id = `place-${i}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === list.active));
    li.onmousedown = (e) => e.preventDefault(); // keep the field focused until the click lands
    li.onclick = () => choose(p);
    return li;
  }));
  for (const which of ["from", "to"]) {
    const open = list?.which === which && list.places.length > 0;
    $(which).setAttribute("aria-expanded", String(open));
    if (open && list.active >= 0) $(which).setAttribute("aria-activedescendant", `place-${list.active}`);
    else $(which).removeAttribute("aria-activedescendant");
  }
  if (sheet.at === "mid") sheet.snap();
}

function setEnd(which, place) {
  lookups[which]++;
  ends[which] = { ...place, text: place.label };
  $(which).value = place.label;
  return ends[which];
}

/** Fill in the coordinates of a chosen place. */
async function pinDown(which, end) {
  if (end.point) return end;
  const found = { ...end, point: await locatePlace(end) };
  if (ends[which] === end) ends[which] = found;
  return found;
}

function choose(place) {
  const { which } = list;
  pinDown(which, setEnd(which, place)).catch(() => {}); // get a head start; submitting retries and reports
  closeList();
  say("");
  if (which === "from" && !$("to").value.trim()) $("to").focus();
}

function suggest(which) {
  clearTimeout(typing.timer);
  const text = $(which).value.trim();
  if (text.length < 2) return closeList();
  if (list?.which !== which) { list = null; drawList(); }
  const id = lookups[which];
  // Ask while typing, not just after a pause: at once, then every `suggestGap` ms.
  typing.timer = setTimeout(async () => {
    typing.sent = Date.now();
    const places = await suggestPlaces(text, searchNear(which)).catch(() => null);
    // Show answers as they arrive, even mid-word, but never one older than what's
    // on screen or one for a field that has since been filled in or left.
    if (!places || id < typing[which] || ends[which] || document.activeElement !== $(which)) return;
    if ($(which).value.trim().length < 2) return;
    typing[which] = id;
    list = { which, text, places, active: -1 };
    drawList();
  }, Math.max(0, typing.sent + suggestGap() - Date.now()));
}

async function resolve(which) {
  const text = $(which).value.trim();
  if (!text) throw new Error(which === "from" ? "Enter where you're starting." : "Enter where you're going.");
  if (ends[which]?.text === text) return pinDown(which, ends[which]);
  const id = ++lookups[which];
  let places = list?.which === which && list.text === text ? list.places : null;
  const near = searchNear(which);
  if (!places?.length) places = await suggestPlaces(text, near).catch(() => []);
  if (!places.length) places = await findPlaces(text, near);
  if (!places.length) throw new Error(`Couldn't find “${text}”. Try adding a city or state.`);
  // Show the full match in the field, so a wrong guess is easy to spot.
  if (id === lookups[which] && $(which).value.trim() === text) return pinDown(which, setEnd(which, places[0]));
  return pinDown(which, { ...places[0], text: places[0].label });
}

for (const which of ["from", "to"]) {
  $(which).addEventListener("input", () => {
    if (openGoogleMaps($(which).value, which)) return;
    ends[which] = null; lookups[which]++; suggest(which);
  });
  $(which).addEventListener("change", () => { if ($(which).value.trim()) resolve(which).catch((e) => say(e.message, true)); });
  $(which).addEventListener("focus", () => { if (list && list.which !== which) closeList(); });
  $(which).addEventListener("keydown", (e) => {
    if (e.isComposing || list?.which !== which || !list.places.length) return;
    const n = list.places.length;
    if (e.key === "ArrowDown") list.active = (list.active + 1) % n;
    else if (e.key === "ArrowUp") list.active = list.active <= 0 ? n - 1 : list.active - 1;
    else if (e.key === "Enter" && list.active >= 0) { e.preventDefault(); return choose(list.places[list.active]); }
    else if (e.key === "Escape") { e.preventDefault(); return closeList(); }
    else return;
    e.preventDefault();
    drawList();
  });
}
// Closing on click rather than blur keeps buttons from moving out from under a press.
document.addEventListener("click", (e) => {
  if (list && !e.target.closest("#places, .boxes")) closeList();
});
$("form").addEventListener("focusin", (e) => {
  if (list && e.target.matches(":focus-visible") && !e.target.closest(".boxes")) closeList();
});

$("swap").onclick = () => {
  lookups.from++; lookups.to++;
  [$("from").value, $("to").value] = [$("to").value, $("from").value];
  [ends.from, ends.to] = [ends.to, ends.from];
  closeList();
};

function findMe(done) {
  if (!navigator.geolocation) return say("This browser can't share your location.", true);
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const point = [coords.latitude, coords.longitude];
      myPoint = point;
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
  setEnd(which, { name: text, label: text, point });
  closeList();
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
  const notes = [note];
  const arrive = arriveBy;
  note = "";
  arriveBy = null;
  if (leaveNow) $("when").value = localInput(new Date());
  $("go").disabled = true;
  try {
    // Take the top suggestion for the field being typed in before the list closes.
    if (list?.places.length && list.text === $(list.which).value.trim() && !ends[list.which]) setEnd(list.which, list.places[0]);
    document.activeElement?.blur();
    closeList();
    let depart = Math.floor(new Date($("when").value).getTime() / 1000);
    const now = Date.now() / 1000;
    if (!Number.isFinite(depart)) throw new Error("Choose when you're leaving.");
    if (depart < now - 900) throw new Error("That time has passed. Choose a later one.");
    if (Math.max(depart, arrive ?? 0) > now + 14 * 86400) throw new Error("Forecasts only reach about two weeks ahead.");
    say("Finding places…");
    const from = await resolve("from");
    const to = await resolve("to");
    say("Planning the route…");
    const route = await getRoute(from.point, to.point, mode);
    const samples = core.sampleRoute(route);
    if (arrive) {
      const latest = Math.floor((arrive - route.duration) / 60) * 60;
      if (latest >= now - 60) depart = latest;
      else notes.push(`It's too late to arrive by ${clock(arrive)}, so this is for leaving now.`);
    }
    say("Checking the weather along it…");
    const until = depart + route.duration + 9 * core.HOUR;
    const midnight = Math.floor(now / 86400) * 86400; // forecasts start at 00:00 GMT today
    const days = Math.min(16, Math.floor((until - midnight) / 86400) + 1);
    const hourlies = await getForecasts(samples.map((s) => s.point), days);
    if (hourlies.length !== samples.length) throw new Error("The weather service sent an incomplete answer. Try again.");
    if (id !== runId) return;
    if (arrive) {
      $("when").value = localInput(new Date(depart * 1000));
      leaveNow = notes.length > 1; // too late, so keep following the clock
    }
    ride = { route, samples, hourlies, depart, from: from.point, to: to.point, mode, note: notes.filter(Boolean).join(" "),
      names: [from.name ?? from.text, to.name ?? to.text], options: core.compareDepartures(samples, hourlies, depart) };
    // ArcGIS doesn't allow saving its coordinates, so those are looked up again next time.
    const keep = ({ point, magicKey, query, ...end }) => (magicKey || !point || end.lookup ? { ...end, lookup: true } : { ...end, point });
    store.set("trip", { from: keep(from), to: keep(to) });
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

/** Fill the form from a Google Maps link, and check the ride if it's a whole trip.
 *  Returns false if the text has no such link. */
function openGoogleMaps(text, which) {
  const link = core.parseGoogleMaps(text);
  if (!link) return false;
  closeList();
  const fill = (side, end) => {
    // Google's names are complete, so ones without coordinates get an exact lookup.
    if (end) return setEnd(side, end);
    lookups[side]++;
    ends[side] = null;
    $(side).value = "";
  };
  if (link.short) {
    if (which) fill(which, null);
    say("Short Google Maps links can't be read here. Open it in your browser, then copy the full link from the address bar.", true);
    return true;
  }
  if (link.place) { fill(which ?? "to", link.place); say(""); return true; }
  fill("from", link.from);
  fill("to", link.to);
  $("form").elements.mode.value = link.mode;
  const go = () => {
    note = link.skipped ? "This Google Maps trip has stops along the way. The forecast covers the direct route from start to finish." : "";
    const at = link.time && new Date(link.time.at).getTime() / 1000;
    if (at && at < Date.now() / 1000 - 900) {
      leaveNow = true;
      note = `${note} The time set in Google Maps has passed, so this is for leaving now.`.trim();
    } else if (at && link.time.arrive) {
      leaveNow = true; // replaced once the travel time is known
      arriveBy = at;
    } else if (at) {
      leaveNow = false;
      $("when").value = link.time.at;
    }
    $("form").requestSubmit();
  };
  if (link.from) go();
  else {
    say("Finding your location…");
    const id = lookups.from;
    findMe((point) => { if (id === lookups.from) { setPoint("from", "My location", point); go(); } });
  }
  return true;
}

function readLinkBox() {
  const text = $("gmaps-link").value.trim();
  if (!text) return;
  if (openGoogleMaps(text)) $("gmaps-link").value = "";
  else say("That isn't a Google Maps trip or place link.", true);
}
$("gmaps-link").addEventListener("input", (e) => {
  // Wait for Enter if it's being typed or edited; a pasted link is complete.
  if (!/^(insertText|insertCompositionText|delete|history)/.test(e.inputType ?? "")) readLinkBox();
});
$("gmaps-link").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); readLinkBox(); }
});

/* ---------- start ---------- */
// If location is already allowed, use it to rank nearby places first. Never prompts.
navigator.permissions?.query({ name: "geolocation" }).then((p) => {
  if (p.state === "granted") navigator.geolocation.getCurrentPosition(({ coords }) => { myPoint ??= [coords.latitude, coords.longitude]; }, () => {}, { maximumAge: 600000 });
}).catch(() => {});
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
  if (trip?.from?.text && trip?.to?.text) {
    for (const which of ["from", "to"]) {
      if (trip[which].text === "My location") continue; // you may have moved
      ends[which] = trip[which];
      $(which).value = trip[which].text;
    }
  }
  // ?gmaps=<link> opens a Google Maps trip; the browser extension uses it.
  const link = new URLSearchParams(location.search).get("gmaps");
  if (link) {
    history.replaceState(null, "", location.pathname);
    if (!openGoogleMaps(link)) say("That Google Maps link doesn't have a trip in it.", true);
  }
}
sheet.snap("mid");
document.fonts?.ready.then(() => sheet.snap());
