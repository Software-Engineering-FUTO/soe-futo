/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/timetable/revert — see lib/portal-data/http.ts (handlePortalTimetableRevert). */
import { handlePortalTimetableRevert } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalTimetableRevert(request);
}
