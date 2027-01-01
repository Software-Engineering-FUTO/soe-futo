/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/timetable/drafts/update — see lib/portal-data/http.ts (handlePortalTimetableDraftUpdate). */
import { handlePortalTimetableDraftUpdate } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalTimetableDraftUpdate(request);
}
