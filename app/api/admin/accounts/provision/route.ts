/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/admin/accounts/provision — see lib/admin-projects/http.ts (handleAdminAccountProvision). */
import { handleAdminAccountProvision } from "@/lib/admin-projects/http";

export async function POST(request: Request) {
  return handleAdminAccountProvision(request);
}
