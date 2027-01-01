/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/voting/offices/add — see lib/dues-voting/http.ts (handleElectionOfficeAdd). */
import { handleElectionOfficeAdd } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleElectionOfficeAdd(request);
}
