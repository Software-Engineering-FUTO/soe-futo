/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/submissions/review — see lib/admin-projects/http.ts (handlePortalSubmissionReview). */
import { handlePortalSubmissionReview } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handlePortalSubmissionReview(request);
}
