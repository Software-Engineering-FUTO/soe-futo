/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/submissions/create — see lib/admin-projects/http.ts (handlePortalSubmissionCreate). */
import { handlePortalSubmissionCreate } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalSubmissionCreate(request);
}
