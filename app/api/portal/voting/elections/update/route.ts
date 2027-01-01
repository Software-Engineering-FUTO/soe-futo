/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/elections/update — see lib/dues-voting/http.ts (handleElectionUpdate). */
import { handleElectionUpdate } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionUpdate(request);
}
