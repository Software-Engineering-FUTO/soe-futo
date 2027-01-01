/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/home — see lib/portal-data/http.ts (handlePortalHome). */
import { handlePortalHome } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalHome(request);
}
