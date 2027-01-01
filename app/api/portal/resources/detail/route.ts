/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/resources/detail?id= — see lib/portal-data/http.ts (handlePortalResourceGet). */
import { handlePortalResourceGet } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalResourceGet(request);
}
