/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/notices/read — see lib/portal-data/http.ts (handlePortalNoticeRead). */
import { handlePortalNoticeRead } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalNoticeRead(request);
}
