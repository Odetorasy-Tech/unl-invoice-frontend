import { createRoot } from "react-dom/client";
import { setBaseUrl, setAuthTokenGetter } from "@/api-client";
import App from "./App";
import "./index.css";
import { startPwa } from "@/lib/pwa";
import { startSpotlight } from "@/lib/motion";

// Only set when calling a separately-hosted API without a shared custom
// domain (e.g. testing against the *.workers.dev URL before you have a
// domain). Leave VITE_API_URL unset once frontend + backend share a domain
// and the /api route handles routing — relative "/api" calls are simpler
// and let cookies stay sameSite=lax.
const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
if (apiUrl) {
  setBaseUrl(apiUrl);
}
// The login lives only in the HttpOnly "sid" cookie, which page scripts cannot read.
// Remove the copy older versions kept in browser storage.
try {
  localStorage.removeItem("auth_token");
} catch {
  /* storage blocked: nothing to remove */
}
setAuthTokenGetter(() => null);

// Install button + service worker (push notifications). A tapped notification opens its page here.
startPwa((path) => {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
});

startSpotlight(); // soft light under the mouse on key-figure cards (data-spotlight)

createRoot(document.getElementById("root")!).render(<App />);
