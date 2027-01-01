/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/candidates/add — see lib/dues-voting/http.ts (handleElectionCandidateAdd). */
import { handleElectionCandidateAdd } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionCandidateAdd(request);
}
