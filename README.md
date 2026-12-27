# Ride Weather

A Chrome extension that adds a weather check to Google Maps. Open any trip, click **Check ride weather**, and see the forecast along your route, timed to when you'll reach each point.

![Google Maps directions from Seattle to Snoqualmie Pass with the Check ride weather button](ride-weather/docs/google-maps.jpg)

One click opens the forecast for that trip:

![The same trip in Ride Weather, with rain turning to snow near the pass](ride-weather/docs/forecast.jpg)

## Add it to Chrome

1. Download this repository (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `ride-weather/extension` folder.
4. Open directions in Google Maps and click **Check ride weather**.

## What you get

- Your route colored by the weather you'll meet
- The chance of rain or snow, temperature and wind along the way
- The forecast for the departure or arrival time you set in Google Maps
- A comparison of leaving now with leaving later
- Driving and cycling routes

## Use it without the extension

Go to https://route-weather-ten.vercel.app and enter a trip or paste a Google Maps link.

To run it yourself:

```sh
cd ride-weather
python3 -m http.server 8000
```

Then open http://localhost:8000.

## License

[MIT](ride-weather/LICENSE)
