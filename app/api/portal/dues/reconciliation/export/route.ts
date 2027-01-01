/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/reconciliation/export — see lib/dues-voting/http.ts (handleDuesReconciliationExport). */
import { handleDuesReconciliationExport } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesReconciliationExport(request);
}
