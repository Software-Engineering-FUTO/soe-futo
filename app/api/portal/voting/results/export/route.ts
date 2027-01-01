/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/voting/results/export — see lib/dues-voting/http.ts (handleElectionResultsExport). */
import { handleElectionResultsExport } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleElectionResultsExport(request);
}
