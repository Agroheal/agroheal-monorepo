import * as Sentry from "@sentry/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import { appRouter } from "./routes/appRouter";
import { AutoUpdateWatcher } from "./components/common/AutoUpdateWatcher";
import { apiClient } from "./lib/apiClient";
import "./index.css";

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/service-worker.js").catch((error) => {
    console.error("[AgroHeal] Service worker registration failed:", error);
  });
}

// Warm up the Express backend on boot (fire-and-forget). The backend sleeps on
// idle (Render free tier), so the first user request otherwise pays a ~30s cold
// start. Pinging /health here wakes it while the user is still reading the page.
void apiClient.health.check().catch(() => {
  // Best-effort warm-up only — never surface errors to the user.
});

// Auto-recover from stale chunks after new deployments
window.addEventListener("vite:preloadError", (event) => {
  console.warn("[AgroHeal] Preload error detected. Reloading page to fetch latest deployment...", event);
  window.location.reload();
});

Sentry.init({
  dsn: "https://b74e0d2a3ed4c6b73902514350956ee3@o4511001958416384.ingest.de.sentry.io/4511001967722576",
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  release: "agroheal@0.0.0",
  tracePropagationTargets: ["localhost", /^https:\/\/agroheal\.solutions/],
  tracesSampleRate: 1.0,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  sendDefaultPii: true,
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AutoUpdateWatcher />
    <RouterProvider router={appRouter} />
    <Analytics />
  </StrictMode>,
);
