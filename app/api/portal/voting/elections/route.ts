/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/voting/elections — see lib/dues-voting/http.ts (handleElectionsList). */
import { handleElectionsList } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleElectionsList(request);
}
