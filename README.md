# Ride Weather

See the weather along your route, timed to when you'll reach each point.

**Try it:** https://route-weather-ten.vercel.app

![Forecast for a drive from Seattle to Snoqualmie Pass, with rain turning to snow near the pass](ride-weather/docs/forecast.jpg)

## What it does

- Colors your route by the weather you'll meet
- Shows the chance of rain or snow, temperature and wind along the way
- Compares leaving now with leaving later
- Works for driving and cycling
- Opens trips from a pasted Google Maps link, including the departure or arrival time

## Run it

```sh
cd ride-weather
python3 -m http.server 8000
```

Then open http://localhost:8000.

## License

[MIT](ride-weather/LICENSE)
