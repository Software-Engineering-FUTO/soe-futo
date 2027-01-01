/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { securityHeaders } from "./lib/security/headers";

// Exposes Cloudflare bindings (from wrangler.jsonc) during `next dev`.
void initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  // Security headers on every route, including static assets
  // (lib/security/headers.ts). Auth gating lives in proxy.ts + layouts.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders(process.env.NODE_ENV === "production"),
      },
    ];
  },
  experimental: {
    agentFeedback: true,
  },
  // cacheComponents/partialPrefetching disabled: not yet supported on
  // Cloudflare Workers (opennextjs-cloudflare#1318) — hangs workerd. No
  // `use cache` directives are used, so nothing is lost.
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
