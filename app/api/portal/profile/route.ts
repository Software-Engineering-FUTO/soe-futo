/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET+POST /api/portal/profile — see lib/portal-data/http.ts (handlePortalProfileGet/Update). */
import { handlePortalProfileGet, handlePortalProfileUpdate } from "@/lib/portal-data/http";

export async function GET(request: Request) {
  return handlePortalProfileGet(request);
}

export async function POST(request: Request) {
  return handlePortalProfileUpdate(request);
}
