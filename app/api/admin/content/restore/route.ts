/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/content/restore — see lib/admin-projects/http.ts (handleAdminContentRestore). */
import { handleAdminContentRestore } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminContentRestore(request);
}
