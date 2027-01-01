/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/admin/content — see lib/admin-projects/http.ts (handleAdminContentList). */
import { handleAdminContentList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handleAdminContentList(request);
}
