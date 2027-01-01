/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/projects — see lib/admin-projects/http.ts (handlePortalProjectsList). */
import { handlePortalProjectsList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handlePortalProjectsList(request);
}
