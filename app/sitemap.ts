/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { MetadataRoute } from "next";
import { PUBLIC_ROUTES, appOrigin } from "@/lib/site-metadata";

/**
 * Sitemap for the public routes only. Sample announcement/course detail
 * pages are deliberately excluded until real content replaces the demo
 * data. Absolute URLs need a domain, which is still an open decision
 * (docs/DECISIONS_NEEDED.md section 1.1): until APP_ORIGIN is set this
 * returns an empty sitemap rather than inventing a host.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = appOrigin();
  if (!origin) return [];
  return PUBLIC_ROUTES.map((route) => ({
    url: new URL(route.path, origin).toString(),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
