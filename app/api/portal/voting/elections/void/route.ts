/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/elections/void — see lib/dues-voting/http.ts (handleElectionVoid). */
import { handleElectionVoid } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionVoid(request);
}
