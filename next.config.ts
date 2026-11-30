import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Exposes Cloudflare bindings (from wrangler.jsonc) during `next dev`.
void initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  /* config options here */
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
