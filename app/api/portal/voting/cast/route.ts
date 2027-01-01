/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/cast — see lib/dues-voting/http.ts (handleBallotCast). */
import { handleBallotCast } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleBallotCast(request);
}
