/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/dues/items/update — see lib/dues-voting/http.ts (handleDuesItemUpdate). */
import { handleDuesItemUpdate } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleDuesItemUpdate(request);
}
