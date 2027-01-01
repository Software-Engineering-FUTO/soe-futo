/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { MetadataRoute } from "next";
import { PRIVATE_ROUTE_PREFIXES, appOrigin } from "@/lib/site-metadata";

/**
 * Crawlers may read the public site; the portal, admin, API and auth
 * surfaces stay out of search. This is an indexing hint, not access
 * control — the Phase 0/2 server-side gate is what protects them.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = appOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [...PRIVATE_ROUTE_PREFIXES],
    },
    ...(origin
      ? { sitemap: new URL("/sitemap.xml", origin).toString() }
      : {}),
  };
}
