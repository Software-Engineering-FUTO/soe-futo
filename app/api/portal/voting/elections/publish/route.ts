/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/elections/publish — see lib/dues-voting/http.ts (handleElectionPublish). */
import { handleElectionPublish } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionPublish(request);
}
