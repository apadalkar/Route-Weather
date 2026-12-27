// Sample ride for ?demo: a real Seattle to Redmond bike route with INVENTED weather.
import { buildRoute, HOUR } from "./core.js";

const LINE = String.raw`ylqaHtstiVlFoJiSuo@hCmCo|@clCwsBiE_[lBwGlIAwHaIoCbDebC` + "`" +
  String.raw`q@ylH?ef@{\wz@sJij@Pqd@cDyIcz@jPoF_PAka@ekA?dAc\aQuTg@oN_RUmPwJk@ghExDmPwAweArHyXsGgg@nDa` + "`@";

export function decodePolyline(str) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let shift = 0, value = 0, b;
    do { b = str.charCodeAt(i++) - 63; value |= (b & 31) << shift; shift += 5; } while (b >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < str.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); }
  return out;
}

export const demoRoute = () => buildRoute(decodePolyline(LINE), 5809.2, 23730.9);

/** A cold front crossing from west to east: rain, then snow, then clearing. */
export function demoForecasts(samples, depart) {
  const start = Math.floor(depart / HOUR) * HOUR - HOUR;
  return samples.map((s, k) => {
    const east = k / (samples.length - 1);
    const h = { time: [], temperature_2m: [], precipitation_probability: [], precipitation: [],
      snowfall: [], weather_code: [], wind_gusts_10m: [] };
    for (let i = 0; i < 16; i++) {
      const bell = Math.exp(-(((i - 2.4 - east * 1.3) / 1.5) ** 2));
      const temp = 4.5 - east * 3.6 - i * 0.25;
      const mm = bell > 0.25 ? Math.round(bell * 22) / 10 : 0;
      const snow = mm > 0 && temp < 1.3;
      h.time.push(start + i * HOUR);
      h.temperature_2m.push(temp);
      h.precipitation_probability.push(Math.round(8 + bell * 80));
      h.precipitation.push(mm);
      h.snowfall.push(snow ? mm * 0.7 : 0);
      h.weather_code.push(mm ? (snow ? 73 : 61) : 3);
      h.wind_gusts_10m.push(18 + bell * 22);
    }
    return h;
  });
}
