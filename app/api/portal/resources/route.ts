/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/resources — see lib/portal-data/http.ts (handlePortalResourcesList). */
import { handlePortalResourcesList } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalResourcesList(request);
}
