# Ride Weather

Will it rain or snow on the ride home? Ride Weather plans a route, works out when you'll reach each point along it, and shows the forecast for **that place at that time**.

![Sample ride with rain turning to snow](docs/screenshot.png)

*The built-in sample ride (`?demo`), with invented weather.*

## What it does

- Colors the route by rain, snow, freezing rain, thunderstorms or dry
- Lists the time, chance, temperature and wind gusts about every 15 minutes along the way
- Compares leaving now with leaving up to 8 hours later
- Swaps the trip for the ride back
- Puts the map first, with a panel you drag between three heights on a phone and a side panel on larger screens
- Follows light and dark mode
- Opens the same trip in Google Maps for navigation

## Run it

There's nothing to install and no API key.

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000, or http://localhost:8000/?demo for the sample ride. Opening `index.html` directly won't work, because browsers block JavaScript modules on `file://` pages.

## Put it online

In the GitHub repository, go to **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.

## How it works

1. [Nominatim](https://nominatim.org/) turns the two places into coordinates.
2. [OSRM](https://routing.openstreetmap.de/about.html) returns the route with a travel time for each segment.
3. The app picks 3 to 24 checkpoints and calculates an arrival time for each.
4. [Open-Meteo](https://open-meteo.com/) returns hourly forecasts for all checkpoints in one request.
5. Each arrival time is matched to its forecast hour. Open-Meteo's precipitation covers the hour *before* each timestamp, so 5:20 PM uses the 6 PM row.

"Likely" means a 60% chance or more. "Possible" means 30 to 59%, or measurable precipitation in the forecast at a lower chance.

| File | Purpose |
| --- | --- |
| `js/core.js` | Timing, forecast matching and classification, with no browser code |
| `js/api.js` | The three services |
| `js/app.js` | Form, map and results |
| `js/sheet.js` | Draggable panel |
| `js/demo.js` | Sample ride |
| `test/` | Unit tests: `npm test` (Node 22) |

## Limits

- Travel times are estimates without live traffic or your own pace.
- Google Maps may choose a different route from the one shown here.
- Forecasts are hourly and get less certain further ahead. Don't rely on this app alone in dangerous weather.
- The services are free, shared and rate-limited. Open-Meteo's free tier is for non-commercial use.
- Places you enter are sent to these services. Your last trip is saved only in your browser.

## Credits

Weather by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Routing hosted by FOSSGIS. Map display by [Leaflet](https://leafletjs.com/). Inter typeface under the SIL Open Font License, used where Apple's system font isn't available.

Code is under the [MIT License](LICENSE).
