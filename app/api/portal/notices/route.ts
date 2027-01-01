/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/notices — see lib/portal-data/http.ts (handlePortalNotices). */
import { handlePortalNotices } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalNotices(request);
}
