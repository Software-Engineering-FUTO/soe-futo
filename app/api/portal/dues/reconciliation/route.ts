/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/reconciliation — see lib/dues-voting/http.ts (handleDuesReconciliation). */
import { handleDuesReconciliation } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesReconciliation(request);
}
