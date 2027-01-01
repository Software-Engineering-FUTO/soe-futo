/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/admin/overview — see lib/admin-projects/http.ts (handleAdminOverview). */
import { handleAdminOverview } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handleAdminOverview(request);
}
