/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/resources/create — see lib/portal-data/http.ts (handlePortalResourceCreate). */
import { handlePortalResourceCreate } from "@/lib/portal-data/http";

export async function POST(request: Request) {
  return handlePortalResourceCreate(request);
}
