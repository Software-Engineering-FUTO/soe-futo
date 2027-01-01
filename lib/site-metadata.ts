/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { Metadata } from "next";

/**
 * Shared SEO metadata for the public site (Phase 3 hardening).
 *
 * The production domain is still an open decision
 * (docs/DECISIONS_NEEDED.md section 1.1), so nothing here invents one:
 * canonical/OG URLs are relative paths, resolved against `metadataBase`
 * only when APP_ORIGIN is configured (see .env.example). Titles keep the
 * honest "(demo)" marker while public content is sample data.
 */

export const SITE_NAME = "MyASES — Software Engineering, FUTO";
export const SITE_DESCRIPTION =
  "Notices, timetables, courses, projects and staff contacts for the Department of Software Engineering, Federal University of Technology Owerri.";

/** Public routes that belong in the sitemap once a domain exists. */
export const PUBLIC_ROUTES = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/announcements", changeFrequency: "weekly", priority: 0.8 },
  { path: "/timetable", changeFrequency: "weekly", priority: 0.8 },
  { path: "/courses", changeFrequency: "monthly", priority: 0.7 },
  { path: "/projects", changeFrequency: "monthly", priority: 0.6 },
  { path: "/staff", changeFrequency: "monthly", priority: 0.6 },
  { path: "/events", changeFrequency: "weekly", priority: 0.6 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
] as const;

/** Routes crawlers must never index: gated, auth and API surfaces. */
export const PRIVATE_ROUTE_PREFIXES = [
  "/portal",
  "/admin",
  "/api",
  "/login",
  "/signup",
  "/verify-email",
] as const;

/**
 * Canonical origin from APP_ORIGIN, or null when unset/invalid.
 * Only the origin is kept; any path in the value is dropped.
 */
export function appOrigin(
  value: string | undefined = process.env.APP_ORIGIN,
): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return new URL(url.origin);
  } catch {
    return null;
  }
}

export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: SITE_NAME,
      locale: "en_NG",
      type: "website",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

/** Auth and gated pages: reachable by people, absent from search. */
export const NOINDEX_METADATA: Metadata = {
  robots: { index: false, follow: false },
};
