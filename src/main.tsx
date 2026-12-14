import { createRoot } from "react-dom/client";
import { setBaseUrl, setAuthTokenGetter } from "@/api-client";
import App from "./App";
import "./index.css";

// Only set when calling a separately-hosted API without a shared custom
// domain (e.g. testing against the *.workers.dev URL before you have a
// domain). Leave VITE_API_URL unset once frontend + backend share a domain
// and the /api route handles routing — relative "/api" calls are simpler
// and let cookies stay sameSite=lax.
const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
if (apiUrl) {
  setBaseUrl(apiUrl);
}
setAuthTokenGetter(() => {
  return localStorage.getItem("auth_token");
});

createRoot(document.getElementById("root")!).render(<App />);
