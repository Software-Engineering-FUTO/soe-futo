/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/elections/create — see lib/dues-voting/http.ts (handleElectionCreate). */
import { handleElectionCreate } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionCreate(request);
}
