/**
 * Supabase auth storage backed by cookies scoped to the whole site domain,
 * so ONE sign-in is shared across every subdomain
 * (agroheal.solutions, my.agroheal.solutions, admin.agroheal.solutions, …).
 *
 * A Supabase session is often larger than one cookie allows, so each value is
 * split into numbered chunk cookies and a small "<key>.n" cookie records how
 * many chunks there are.
 *
 * On any host that is NOT the real domain (localhost, preview builds) no
 * `Domain` attribute is set, which is exactly what local development needs.
 *
 * Safe to import anywhere: every browser access is guarded, so it is a no-op
 * where there is no `document`.
 */

const CHUNK_SIZE = 2000; // characters per chunk cookie
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function sharedDomain(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const host = window.location.hostname;
  if (host === "agroheal.solutions" || host.endsWith(".agroheal.solutions")) {
    return ".agroheal.solutions";
  }
  return undefined;
}

function escapeForRegex(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(
    new RegExp("(?:^|; )" + escapeForRegex(name) + "=([^;]*)")
  );
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, value: string, maxAge: number): void {
  if (typeof document === "undefined") return;
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "path=/",
    `max-age=${maxAge}`,
    "SameSite=Lax",
  ];
  const domain = sharedDomain();
  if (domain) parts.push(`domain=${domain}`);
  if (typeof window !== "undefined" && window.location.protocol === "https:") {
    parts.push("Secure");
  }
  document.cookie = parts.join("; ");
}

function deleteCookie(name: string): void {
  writeCookie(name, "", 0);
}

function readChunkCount(name: string): number {
  const raw = readCookie(`${name}.n`);
  if (!raw) return 0;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function removeValue(name: string): void {
  const n = readChunkCount(name);
  for (let i = 0; i < n; i++) deleteCookie(`${name}.${i}`);
  deleteCookie(`${name}.n`);
  deleteCookie(name);
}

export function createSharedCookieStorage() {
  return {
    getItem(name: string): string | null {
      const n = readChunkCount(name);
      if (n === 0) {
        // Stored as a single (unchunked) cookie, or not stored at all.
        return readCookie(name);
      }
      let value = "";
      for (let i = 0; i < n; i++) {
        const chunk = readCookie(`${name}.${i}`);
        if (chunk === null) return null; // half-written value → treat as absent
        value += chunk;
      }
      return value;
    },
    setItem(name: string, value: string): void {
      removeValue(name);
      if (value.length <= CHUNK_SIZE) {
        writeCookie(name, value, MAX_AGE_SECONDS);
        return;
      }
      const chunks = value.match(new RegExp(`[\\s\\S]{1,${CHUNK_SIZE}}`, "g")) || [];
      chunks.forEach((chunk, i) => writeCookie(`${name}.${i}`, chunk, MAX_AGE_SECONDS));
      writeCookie(`${name}.n`, String(chunks.length), MAX_AGE_SECONDS);
    },
    removeItem(name: string): void {
      removeValue(name);
    },
  };
}
