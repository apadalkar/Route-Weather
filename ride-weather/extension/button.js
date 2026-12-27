// Where Ride Weather runs. Use "http://localhost:8000/" to test local changes.
const APP = "https://route-weather-ten.vercel.app/";

const button = document.createElement("button");
button.id = "ride-weather-button";
button.type = "button";
button.textContent = "Check ride weather";
button.style.cssText = "position:fixed;z-index:2147483647;left:calc(50% + 230px);bottom:48px;transform:translateX(-50%);" +
  "height:44px;padding:0 22px;border:0;border-radius:22px;background:#0d5561;color:#fff;" +
  "font:600 15px system-ui,sans-serif;box-shadow:0 2px 10px rgb(0 0 0 / .35);cursor:pointer";
button.hidden = true;
button.onclick = () => window.open(`${APP}?gmaps=${encodeURIComponent(location.href)}`, "_blank", "noopener");
document.documentElement.append(button);

// Google Maps changes the address without reloading, so keep checking it.
function update() {
  const [, , page, , destination] = location.pathname.split("/");
  const show = page === "dir" && Boolean(destination) && !destination.startsWith("@") && !destination.startsWith("data=");
  button.hidden = !show;
}
update();
setInterval(update, 700);
