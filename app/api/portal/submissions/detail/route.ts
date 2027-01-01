/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/submissions/detail — see lib/admin-projects/http.ts (handlePortalSubmissionDetail). */
import { handlePortalSubmissionDetail } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handlePortalSubmissionDetail(request);
}
