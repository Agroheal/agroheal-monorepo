// env exports into index.ts in config folder
export const supabaseURL =
  (import.meta.env.VITE_SUPABASE_URL as string) ||
  (import.meta.env.MODE === "production"
    ? "https://ptowfacejneezksyhntk.supabase.co"
    : "https://exzomqrswbcuqeipatfo.supabase.co");
export const supabaseANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Canonical production domain — used for links (referrals, etc.) that are
// meant to be shared with other people, so they still resolve correctly
// even when generated from a dev server or a preview deployment.
export const SITE_URL = "https://agroheal.solutions";

// importing Payment secret keys
export const PAYSTACK_KEY =
  import.meta.env.VITE_PAYSTACK_PUBLIC_KEYS ||
  import.meta.env.VITE_PAYSTACK_KEYS;
export const FLUTTERWAVE_KEYS = import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY;

// Express Server API URLs (Render)
// Production: https://agroheal-server.onrender.com
// Dev / Staging: https://agroheal-server-dev.up.railway.app
export const SERVER_API_URL =
  (import.meta.env.VITE_API_URL as string) ||
  (import.meta.env.MODE === "production"
    ? "https://agroheal-server.onrender.com"
    : "https://agroheal-server-dev.up.railway.app");

// API v1 Base URL — all Express routes use the /api/v1 prefix
export const API_BASE_URL = `${SERVER_API_URL.replace(/\/+$/, "")}/api/v1`;

// Nomba payment rail switch. Paused (see git history) — the server-side Nomba
// checkout was hanging (no checkoutUrl returned), leaving users on an endless
// spinner. Flip to true to re-enable the Nomba option everywhere at once.
export const NOMBA_ENABLED = false;

