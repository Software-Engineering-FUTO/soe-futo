/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/content/update — see lib/admin-projects/http.ts (handleAdminContentUpdate). */
import { handleAdminContentUpdate } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminContentUpdate(request);
}
