/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/content/decide — see lib/admin-projects/http.ts (handleAdminContentDecide). */
import { handleAdminContentDecide } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminContentDecide(request);
}
