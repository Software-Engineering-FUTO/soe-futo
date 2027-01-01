/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/timetable/approve — see lib/portal-data/http.ts (handlePortalTimetableApprove). */
import { handlePortalTimetableApprove } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalTimetableApprove(request);
}
