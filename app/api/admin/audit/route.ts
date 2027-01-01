/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/admin/audit — see lib/admin-projects/http.ts (handleAdminAuditList). */
import { handleAdminAuditList } from "@/lib/admin-projects/http";

export async function GET(request: Request) {
  return handleAdminAuditList(request);
}
