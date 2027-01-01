/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/timetable — see lib/portal-data/http.ts (handlePortalTimetableList). */
import { handlePortalTimetableList } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalTimetableList(request);
}
