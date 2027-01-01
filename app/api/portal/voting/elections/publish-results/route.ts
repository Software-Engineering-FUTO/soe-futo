/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/elections/publish-results — see lib/dues-voting/http.ts (handleElectionPublishResults). */
import { handleElectionPublishResults } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionPublishResults(request);
}
