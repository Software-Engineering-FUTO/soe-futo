/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/voting/election — see lib/dues-voting/http.ts (handleElectionGet). */
import { handleElectionGet } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleElectionGet(request);
}
