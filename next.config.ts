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
  // Gzip/Brotli for text assets; images below keep slow connections light.
  compress: true,
  images: {
    // Modern formats first; the optimizer falls back to the original
    // file on Cloudflare until an IMAGES binding exists (OpenNext), so
    // this is safe to ship before that binding is provisioned.
    formats: ["image/avif", "image/webp"],
    // This site has no full-bleed photography yet: cap generated widths
    // at the 1200px content column instead of shipping 3840px variants.
    deviceSizes: [360, 640, 768, 1024, 1200, 1600],
    imageSizes: [28, 32, 64, 80, 96, 160, 256],
    minimumCacheTTL: 86400,
  },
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
