/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/projects/submit — see lib/admin-projects/http.ts (handlePortalProjectSubmit). */
import { handlePortalProjectSubmit } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalProjectSubmit(request);
}
