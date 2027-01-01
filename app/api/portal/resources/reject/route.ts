/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/resources/reject — see lib/portal-data/http.ts (handlePortalResourceReject). */
import { handlePortalResourceReject } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalResourceReject(request);
}
