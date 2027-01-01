/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/events — see lib/admin-projects/http.ts (handlePortalEventsList). */
import { handlePortalEventsList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handlePortalEventsList(request);
}
