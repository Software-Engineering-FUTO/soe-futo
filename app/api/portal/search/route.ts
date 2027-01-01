/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/search — see lib/portal-data/http.ts (handlePortalSearch). */
import { handlePortalSearch } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalSearch(request);
}
