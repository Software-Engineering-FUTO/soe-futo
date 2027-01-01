/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/submissions — see lib/admin-projects/http.ts (handlePortalSubmissionsList). */
import { handlePortalSubmissionsList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handlePortalSubmissionsList(request);
}
