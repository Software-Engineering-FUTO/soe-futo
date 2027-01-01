/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/events/propose — see lib/admin-projects/http.ts (handlePortalEventPropose). */
import { handlePortalEventPropose } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalEventPropose(request);
}
