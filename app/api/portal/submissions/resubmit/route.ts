/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/submissions/resubmit — see lib/admin-projects/http.ts (handlePortalSubmissionResubmit). */
import { handlePortalSubmissionResubmit } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalSubmissionResubmit(request);
}
