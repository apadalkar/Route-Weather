# Ride Weather

Will it rain or snow on your drive? Enter a trip to see the forecast along the route, timed to when you'll reach each point.

**Try it:** https://route-weather-ten.vercel.app

![Sample ride with rain turning to snow](ride-weather/docs/screenshot.png)

## What it does

- Colors your route by the weather you'll meet
- Compares leaving now with leaving later
- Works for driving and cycling
- Opens trips from a Google Maps link

## Run it

```sh
cd ride-weather
python3 -m http.server 8000
```

Then open http://localhost:8000, or http://localhost:8000/?demo for a sample ride.

## Chrome extension

Adds a **Check ride weather** button to Google Maps directions. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `ride-weather/extension`.

## License

[MIT](ride-weather/LICENSE)
