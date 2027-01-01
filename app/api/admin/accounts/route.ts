/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/admin/accounts — see lib/admin-projects/http.ts (handleAdminAccountsList). */
import { handleAdminAccountsList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handleAdminAccountsList(request);
}
