/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/resources/approve — see lib/portal-data/http.ts (handlePortalResourceApprove). */
import { handlePortalResourceApprove } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalResourceApprove(request);
}
