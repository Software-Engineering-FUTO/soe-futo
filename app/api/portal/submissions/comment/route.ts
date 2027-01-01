/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/submissions/comment — see lib/admin-projects/http.ts (handlePortalSubmissionComment). */
import { handlePortalSubmissionComment } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalSubmissionComment(request);
}
