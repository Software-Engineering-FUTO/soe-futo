/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/content/delete — see lib/admin-projects/http.ts (handleAdminContentDelete). */
import { handleAdminContentDelete } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminContentDelete(request);
}
