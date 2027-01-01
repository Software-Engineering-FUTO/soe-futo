/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET+POST /api/portal/timetable/drafts — see lib/portal-data/http.ts (handlePortalTimetableDraftsList/Create). */
import { handlePortalTimetableDraftsList, handlePortalTimetableDraftCreate } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalTimetableDraftsList(request);
}

export async function POST(request: Request) {
  return handlePortalTimetableDraftCreate(request);
}
