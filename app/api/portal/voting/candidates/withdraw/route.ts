/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/candidates/withdraw — see lib/dues-voting/http.ts (handleElectionCandidateWithdraw). */
import { handleElectionCandidateWithdraw } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionCandidateWithdraw(request);
}
