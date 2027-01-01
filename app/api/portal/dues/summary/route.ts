/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/summary — see lib/dues-voting/http.ts (handleDuesSummary). */
import { handleDuesSummary } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesSummary(request);
}
