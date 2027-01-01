/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/resources/download-link — see lib/portal-data/http.ts (handlePortalResourceDownloadLink). */
import { handlePortalResourceDownloadLink } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalResourceDownloadLink(request);
}
