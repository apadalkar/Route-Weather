import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../js/core.js";
import { demoForecasts, demoRoute } from "../js/demo.js";

const T0 = 1_800_000_000 - (1_800_000_000 % 3600);
const hourly = (over = {}) => ({
  time: [0, 1, 2, 3].map((h) => T0 + h * 3600),
  temperature_2m: [10, 8, 6, 4], precipitation_probability: [0, 0, 80, 0], precipitation: [0, 0, 1, 0],
  snowfall: [0, 0, 0, 0], weather_code: [3, 3, 61, 3], wind_gusts_10m: [10, 10, 30, 10], ...over,
});

test("rain in the 1:00-2:00 hour is read from the 2:00 row", () => {
  assert.equal(c.forecastAt(hourly(), T0 + 3600 + 1200).mm, 1);
  assert.equal(c.forecastAt(hourly(), T0 + 3600 - 60).mm, 0);
  assert.equal(c.forecastAt(hourly(), T0 + 2 * 3600 + 60).mm, 0);
});
test("temperature is interpolated", () => assert.equal(c.forecastAt(hourly(), T0 + 1800).temp, 9));
test("times past the forecast are unknown, not dry", () => {
  assert.equal(c.forecastAt(hourly(), T0 + 9 * 3600), null);
  assert.equal(c.classify(null).status, "unknown");
});
test("classification", () => {
  const f = (o) => c.classify({ temp: 5, prob: 80, mm: 1, snowCm: 0, code: 61, ...o });
  assert.deepEqual(f({}), { status: "likely", type: "rain" });
  assert.deepEqual(f({ prob: 40 }), { status: "possible", type: "rain" });
  assert.deepEqual(f({ prob: 10, mm: 0 }), { status: "dry", type: "dry" });
  assert.equal(f({ snowCm: 0.5 }).type, "snow");
  assert.equal(f({ code: 66 }).type, "ice");
  assert.equal(f({ code: 95 }).type, "storm");
  assert.equal(f({ prob: null }).status, "likely");
});
test("route follows the router's segment times", () => {
  const r = c.buildRoute([[0, 0], [0, 1], [0, 2]], 400, 200, [100, 300], [100, 100]);
  assert.deepEqual(c.pointAt(r, 100).point, [0, 1]);
  assert.equal(c.pointAt(r, 250).metres, 150);
  assert.deepEqual(c.sliceRoute(r, 50, 250), [[0, 0.5], [0, 1], [0, 1.5]]);
});
test("mismatched segment times fall back to distance", () => {
  const r = c.buildRoute([[0, 0], [0, 1], [0, 2]], 400, 200, [1], [1]);
  assert.ok(Math.abs(r.cumS[1] - 200) < 1e-6);
});
test("checkpoints cover the whole ride", () => {
  for (const d of [120, 5400, 90000]) {
    const s = c.sampleRoute(c.buildRoute([[0, 0], [0, 1]], d, 1000));
    assert.ok(s.length >= 3 && s.length <= 24);
    assert.equal(s[0].sec, 0);
    assert.equal(s.at(-1).sec, d);
  }
});
test("a drier departure is suggested only when it is wet now", () => {
  const samples = [{ sec: 0 }, { sec: 60 }];
  const opts = c.compareDepartures(samples, [hourly(), hourly()], T0 + 3700, 3);
  assert.equal(opts[0].status, "likely");
  assert.equal(c.betterDeparture(opts).depart, T0 + 3700 + 3600);
  assert.equal(c.betterDeparture(opts.slice(1)), null);
});
test("search results become short labels", () => {
  const f = (properties) => c.placeFromPhoton({ properties, geometry: { coordinates: [-122.3, 47.6] } });
  const us = { state: "Washington", postcode: "98109", country: "United States", countrycode: "US", city: "Seattle" };
  assert.deepEqual(f({ ...us, name: "Space Needle", housenumber: "400", street: "Broad Street" }), {
    name: "Space Needle", detail: "400 Broad Street, Seattle, Washington 98109",
    label: "Space Needle, 400 Broad Street, Seattle, Washington 98109", point: [47.6, -122.3],
  });
  assert.equal(f({ ...us, housenumber: "400", street: "Broad Street" }).label, "400 Broad Street, Seattle, Washington 98109");
  assert.equal(f({ name: "Paris", city: "Paris", country: "France", countrycode: "FR" }).label, "Paris, France");
});
test("ArcGIS suggestions become short labels", () => {
  const f = (text) => c.placeFromEsri({ text, magicKey: "k" });
  assert.deepEqual(f("5420 Arezzo Dr, San Jose, CA, 95138, USA"), {
    name: "5420 Arezzo Dr", detail: "San Jose, CA 95138", label: "5420 Arezzo Dr, San Jose, CA 95138",
    query: "5420 Arezzo Dr, San Jose, CA, 95138, USA", magicKey: "k",
  });
  assert.equal(f("San Jose, San José, CRI").label, "San Jose, San José, CRI");
});
test("a town outranks businesses named after it, and the best foreign match is kept", () => {
  const p = (text) => c.placeFromEsri({ text });
  const labels = (...a) => c.rankPlaces(...a).map((x) => x.label);
  const local = ["Santa Cruz Genetics, 92 Pullman Way, San Jose, CA, 95111, USA", "Santa Cruz, Dominican Dr, Santa Clara, CA, 95051, USA",
    "Santa Cruz County, CA, USA", "Santa Cruz, CA, USA", "Santa Cruz, CA, USA (Santa Cruz County)"].map(p);
  const got = labels("santa cruz", local, [p("Santa Cruz de la Sierra, BOL")], 4);
  assert.deepEqual([got[0], got[1], got[3]], ["Santa Cruz, CA", "Santa Cruz County, CA", "Santa Cruz de la Sierra, BOL"]);
  assert.equal(labels("tijuana", [p("Tijuana Tacos, 1 Main St, San Diego, CA, 92101, USA")], [p("Tijuana, Baja California, MEX")])[0], "Tijuana, Baja California, MEX");
  assert.equal(labels("5420 arezzo", [p("5420 Arezzo Dr, San Jose, CA, 95138, USA")], [])[0], "5420 Arezzo Dr, San Jose, CA 95138");
  assert.deepEqual(labels("zzz", [], []), []);
});
test("state names are shortened only after a comma", () => {
  assert.equal(c.shortenState("Monterey, California"), "Monterey, CA");
  assert.equal(c.shortenState("new york, new york"), "new york, NY");
  for (const x of ["new york", "lake washington", "Paris, France", "Monterey, Cal"]) assert.equal(c.shortenState(x), x);
});
test("Google Maps links", () => {
  const g = c.parseGoogleMaps, M = "https://www.google.com/maps";
  const two = g(`${M}/dir/San+Jose+Diridon+Station,+65+Cahill+St/Santa+Cruz,+CA/@37.1,-122.1,11z/data=!3m1!4b1!4m14!4m13!1m5!1m1!1s0x1:0x2!2m2!1d-121.9025!2d37.3299!1m5!1m1!1s0x3:0x4!2m2!1d-122.0166!2d36.9645!3e0?entry=ttu`);
  assert.deepEqual(two, { from: { label: "San Jose Diridon Station, 65 Cahill St", name: "San Jose Diridon Station", point: [37.3299, -121.9025] },
    to: { label: "Santa Cruz, CA", name: "Santa Cruz", point: [36.9645, -122.0166] }, mode: "car", skipped: false, time: null });
  const bike = g(`${M}/dir/37.3,-121.9/Santa+Cruz/@37.1,-122.1,11z/data=!4m9!4m8!1m0!1m5!1m1!1s0x1:0x2!2m2!1d-122.02!2d36.97!3e1`);
  assert.deepEqual([bike.from.point, bike.to.point, bike.mode], [[37.3, -121.9], [36.97, -122.02], "bike"]);
  const timed = (s) => g(`${M}/dir/A/B/data=!4m18!4m17${s}!3e0?entry=ttu`).time;
  assert.deepEqual(timed("!2m3!6e0!7e2!8j1798320600"), { at: "2026-12-26T21:30", arrive: false });
  assert.deepEqual(timed("!2m3!6e1!7e2!8j1798320600"), { at: "2026-12-26T21:30", arrive: true });
  assert.equal(timed(""), null);
  const stops = g(`${M}/dir/A/B/C/data=!2m2!1d1!2d2!2m2!1d3!2d4!2m2!1d5!2d6`);
  assert.deepEqual([stops.from.point, stops.to.point, stops.skipped], [[2, 1], [6, 5], true]);
  assert.equal(g(`${M}/dir/A/B/C/data=!2m2!1d1!2d2`).to.point, undefined); // never guess
  assert.equal(g(`${M}/dir//Santa+Cruz/`).from, null);
  assert.equal(g(`${M}/dir/`), null);
  const api = g(c.googleMapsUrl([37.3, -121.9], [36.9, -122], "bike"));
  assert.deepEqual([api.from.point, api.to.point, api.mode], [[37.3, -121.9], [36.9, -122], "bike"]);
  assert.deepEqual(g(`${M}/place/Boardwalk/@1,2,17z/data=!8m2!3d36.96!4d-122.01`).place.point, [36.96, -122.01]);
  assert.deepEqual(g("Boardwalk https://maps.app.goo.gl/abc"), { short: true });
  for (const x of ["santa cruz", "https://evil.com/maps/dir/A/B", "https://google.com.evil.com/maps/dir/A/B", "https://www.google.com/search?q=x"]) assert.equal(g(x), null);
});
test("demo route ends in Redmond and meets rain, then snow", () => {
  const r = demoRoute();
  const [lat, lon] = r.points.at(-1);
  assert.ok(Math.abs(lat - 47.674) < 0.001 && Math.abs(lon + 122.1215) < 0.001, `${lat},${lon}`);
  const s = c.sampleRoute(r);
  const stops = c.rideForecast(s, demoForecasts(s, T0), T0);
  assert.deepEqual([...new Set(stops.filter((x) => x.type !== "dry").map((x) => x.type))], ["rain", "snow"]);
});
