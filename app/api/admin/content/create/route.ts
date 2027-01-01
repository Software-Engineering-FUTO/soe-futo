/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/content/create — see lib/admin-projects/http.ts (handleAdminContentCreate). */
import { handleAdminContentCreate } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminContentCreate(request);
}
