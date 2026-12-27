# Ride Weather

Will it rain or snow on the ride home? Ride Weather plans a route, works out when you'll reach each point along it, and shows the forecast for **that place at that time**.

![Sample ride with rain turning to snow](ride-weather/docs/screenshot.png)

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

There's nothing to install and no API key. ArcGIS answers without one today, but its documentation asks for one; if you put this online, add yours as `ESRI_KEY` in `ride-weather/js/api.js` and restrict it to your site.

```sh
cd ride-weather
python3 -m http.server 8000
```

Then open http://localhost:8000, or http://localhost:8000/?demo for the sample ride. Opening `index.html` directly won't work, because browsers block JavaScript modules on `file://` pages.

## Open trips from Google Maps

- **Paste a link:** copy the address of a Google Maps trip and paste it into **Or paste a Google Maps link**. Short `maps.app.goo.gl` links can't be read; open them first and copy the full address.
- **Use the button:** in Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `ride-weather/extension` folder. Google Maps trips then get a **Check ride weather** button. It opens http://localhost:8000; change `APP` in `ride-weather/extension/button.js` if the app is somewhere else.
- **Link to a trip:** add `?gmaps=` and the URL-encoded Google Maps link to the app's address.

Trips with stops use the direct route from start to finish.

## Put it online

In the GitHub repository, go to **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. The app will be at `/ride-weather/` under the address GitHub gives you.

## How it works

1. [ArcGIS](https://developers.arcgis.com/rest/geocode/) suggests places as you type. [Photon](https://photon.komoot.io/) takes over if it stops answering, and [Nominatim](https://nominatim.org/) looks up finished text that neither can match.
2. [OSRM](https://routing.openstreetmap.de/about.html) returns the route with a travel time for each segment.
3. The app picks 3 to 24 checkpoints and calculates an arrival time for each.
4. [Open-Meteo](https://open-meteo.com/) returns hourly forecasts for all checkpoints in one request.
5. Each arrival time is matched to its forecast hour. Open-Meteo's precipitation covers the hour *before* each timestamp, so 5:20 PM uses the 6 PM row.

"Likely" means a 60% chance or more. "Possible" means 30 to 59%, or measurable precipitation in the forecast at a lower chance.

These are in the `ride-weather` folder:

| File | Purpose |
| --- | --- |
| `js/core.js` | Timing, forecast matching and classification, with no browser code |
| `js/api.js` | The outside services |
| `js/app.js` | Form, map and results |
| `js/sheet.js` | Draggable panel |
| `js/demo.js` | Sample ride |
| `extension/` | Chrome button for Google Maps |
| `test/` | Unit tests: `npm test` (Node 22) |

## Limits

- Travel times are estimates without live traffic or your own pace.
- Google Maps may choose a different route from the one shown here.
- Forecasts are hourly and get less certain further ahead. Don't rely on this app alone in dangerous weather.
- The services are free, shared and rate-limited. Open-Meteo's free tier is for non-commercial use.
- What you type in the place fields is sent to ArcGIS (or Photon) as you type, along with a rough location (the other end of the trip, you, or the map) to rank nearby places first. The places you choose are sent to the other services. Your last trip is saved only in your browser.

## Credits

Weather by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Place search powered by [Esri](https://www.esri.com/), with [Photon](https://photon.komoot.io/), hosted by komoot, as backup. Routing hosted by FOSSGIS. Map display by [Leaflet](https://leafletjs.com/). Inter typeface under the SIL Open Font License, used where Apple's system font isn't available.

Code is under the [MIT License](ride-weather/LICENSE).
