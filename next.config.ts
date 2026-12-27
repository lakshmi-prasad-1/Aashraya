import type { NextConfig } from "next";

// Browser security headers for every page. (A strict Content-Security-Policy needs per-request nonces; the rest are safe defaults.)
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // A test build can go to its own folder (NEXT_DIST_DIR=.next-test), so it never disturbs a running server. Normally .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker must always be re-checked, or a fixed version would never reach installed apps.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Content-Type", value: "text/javascript; charset=utf-8" }] },
    ];
  },
  // Cache Components is intentionally OFF: this app is per-user, permission-scoped and financial,
  // so every page renders dynamically and nothing is cached across users.
  experimental: {
    // Pages you opened a moment ago open again at once from the browser's memory instead of being fetched again.
    // Saving anything clears this, so a changed number is never shown stale; only changes made by someone else
    // in the last half minute can be missed, and a refresh shows them.
    staleTimes: { dynamic: 30 },
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
