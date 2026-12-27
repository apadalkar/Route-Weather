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
test("demo route ends in Redmond and meets rain, then snow", () => {
  const r = demoRoute();
  const [lat, lon] = r.points.at(-1);
  assert.ok(Math.abs(lat - 47.674) < 0.001 && Math.abs(lon + 122.1215) < 0.001, `${lat},${lon}`);
  const s = c.sampleRoute(r);
  const stops = c.rideForecast(s, demoForecasts(s, T0), T0);
  assert.deepEqual([...new Set(stops.filter((x) => x.type !== "dry").map((x) => x.type))], ["rain", "snow"]);
});
